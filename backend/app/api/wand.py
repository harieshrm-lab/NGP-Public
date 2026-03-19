"""Wand tool API: QuPath-style region growing."""

import json
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException
from shapely.geometry import Polygon as ShapelyPolygon, mapping, shape
from shapely.ops import unary_union
from sqlalchemy import select

from app.config import settings
from app.database import async_session
from app.models import Annotation, Slide
from app.schemas.annotation import AnnotationResponse
from app.schemas.wand import WandMergeRequest, WandSegmentRequest, WandSegmentResponse
from app.services.wand import wand_segment

router = APIRouter(prefix="/api/wand", tags=["wand"])


async def _get_slide(slide_id: str) -> Slide | None:
    """Get slide by UUID or user-facing slide_id."""
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
    return slide


def _coords_to_shapely(coords: list[tuple[float, float]]) -> ShapelyPolygon | None:
    """Convert wand_segment output to a Shapely polygon."""
    if not coords or len(coords) < 3:
        return None
    if coords[0] != coords[-1]:
        coords = list(coords) + [coords[0]]
    poly = ShapelyPolygon(coords)
    if poly.is_empty or not poly.is_valid:
        poly = poly.buffer(0)
    return poly if not poly.is_empty else None


def _shapely_to_ring(poly) -> list[list[float]]:
    """Convert Shapely polygon to GeoJSON coordinate ring."""
    if hasattr(poly, 'geoms'):
        poly = max(poly.geoms, key=lambda g: g.area)
    exterior = list(poly.exterior.coords)
    return [[float(x), float(y)] for x, y in exterior]


async def _run_wand(slide: Slide, x: int, y: int, tau: float, channel: str | None):
    """Run wand segmentation and return Shapely polygon."""
    file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Slide file not found")

    width = slide.width_pixels or 100000
    height = slide.height_pixels or 100000

    if channel and channel not in ("hematoxylin", "eosin", "mean_od"):
        raise HTTPException(status_code=400, detail="channel must be hematoxylin, eosin, or mean_od")

    try:
        coords = wand_segment(
            file_path=file_path,
            x=x,
            y=y,
            stain=slide.stain,
            tau=tau,
            channel=channel,
            slide_width=width,
            slide_height=height,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    return _coords_to_shapely(coords), coords


@router.post("/segment", response_model=WandSegmentResponse)
async def segment(req: WandSegmentRequest):
    """
    QuPath-style wand: region growing in OD space.
    Single parameter τ controls coverage. Returns GeoJSON polygon.
    """
    slide = await _get_slide(req.slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    poly, raw_coords = await _run_wand(slide, req.x, req.y, req.tau, req.channel)

    if not poly:
        return WandSegmentResponse(
            geometry={"type": "Polygon", "coordinates": [[]]},
            properties={"tau": req.tau, "channel": req.channel or "auto"},
        )

    ring = _shapely_to_ring(poly)

    return WandSegmentResponse(
        geometry={"type": "Polygon", "coordinates": [ring]},
        properties={"tau": req.tau, "channel": req.channel or "auto"},
    )


@router.post("/segment-and-save", response_model=AnnotationResponse)
async def segment_and_save(req: WandSegmentRequest):
    """
    QuPath-style wand: click → region grow → immediately save as annotation.
    No separate save step.
    """
    slide = await _get_slide(req.slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    poly, _ = await _run_wand(slide, req.x, req.y, req.tau, req.channel)

    if not poly:
        raise HTTPException(status_code=422, detail="No region detected at this location")

    ring = _shapely_to_ring(poly)
    geojson_obj = {
        "type": "Feature",
        "geometry": {"type": "Polygon", "coordinates": [ring]},
        "properties": {"tau": req.tau, "channel": req.channel or "auto"},
    }

    async with async_session() as session:
        ann = Annotation(
            id=str(uuid.uuid4()),
            slide_id=slide.id,
            geojson=json.dumps(geojson_obj),
            label="Wand selection",
            annotation_type="wand",
            color="#ef4444",
        )
        session.add(ann)
        await session.commit()
        await session.refresh(ann)

    return AnnotationResponse(
        id=ann.id,
        slide_id=ann.slide_id,
        geojson=json.loads(ann.geojson),
        label=ann.label,
        description=ann.description,
        annotation_type=ann.annotation_type,
        color=ann.color,
        creator=ann.creator,
        version=ann.version,
        created_at=ann.created_at.isoformat(),
    )


@router.post("/merge", response_model=AnnotationResponse)
async def merge_wand(req: WandMergeRequest):
    """
    QuPath-style Shift+click (union) or Alt+click (difference).
    Runs wand at (x,y), then merges result with existing annotation.
    """
    if req.operation not in ("union", "difference"):
        raise HTTPException(status_code=400, detail="operation must be 'union' or 'difference'")

    slide = await _get_slide(req.slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    # Get existing annotation
    async with async_session() as session:
        result = await session.execute(
            select(Annotation).where(Annotation.id == req.annotation_id)
        )
        ann = result.scalar_one_or_none()
    if not ann:
        raise HTTPException(status_code=404, detail="Annotation not found")

    existing_geojson = json.loads(ann.geojson)
    existing_geom = existing_geojson.get("geometry") if existing_geojson.get("type") == "Feature" else existing_geojson
    existing_poly = shape(existing_geom)
    if existing_poly.is_empty or not existing_poly.is_valid:
        existing_poly = existing_poly.buffer(0)

    # Run wand
    new_poly, _ = await _run_wand(slide, req.x, req.y, req.tau, req.channel)
    if not new_poly:
        raise HTTPException(status_code=422, detail="No region detected at this location")

    # Merge
    if req.operation == "union":
        merged = unary_union([existing_poly, new_poly])
    else:
        merged = existing_poly.difference(new_poly)

    if merged.is_empty:
        raise HTTPException(status_code=422, detail="Result is empty after subtraction")

    # Extract the largest polygon if MultiPolygon
    if hasattr(merged, 'geoms'):
        merged = max(merged.geoms, key=lambda g: g.area)

    ring = _shapely_to_ring(merged)
    updated_geojson = {
        "type": "Feature",
        "geometry": {"type": "Polygon", "coordinates": [ring]},
        "properties": existing_geojson.get("properties", {}),
    }

    async with async_session() as session:
        result = await session.execute(
            select(Annotation).where(Annotation.id == req.annotation_id)
        )
        ann = result.scalar_one_or_none()
        ann.geojson = json.dumps(updated_geojson)
        ann.version += 1
        await session.commit()
        await session.refresh(ann)

    return AnnotationResponse(
        id=ann.id,
        slide_id=ann.slide_id,
        geojson=json.loads(ann.geojson),
        label=ann.label,
        description=ann.description,
        annotation_type=ann.annotation_type,
        color=ann.color,
        creator=ann.creator,
        version=ann.version,
        created_at=ann.created_at.isoformat(),
    )
