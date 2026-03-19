"""Annotations CRUD API."""

import json
import uuid

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from sqlalchemy import select

from app.database import async_session
from app.models import Annotation, Slide
from app.schemas.annotation import AnnotationCreate, AnnotationResponse, AnnotationUpdate

router = APIRouter(prefix="/api/annotations", tags=["annotations"])


async def _get_slide(slide_id: str) -> Slide | None:
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
    return slide


def _validate_geojson(geojson: dict) -> None:
    """Ensure valid GeoJSON geometry."""
    if not isinstance(geojson, dict):
        raise HTTPException(status_code=400, detail="geojson must be an object")
    geom = geojson.get("geometry") if geojson.get("type") == "Feature" else geojson
    if not geom or geom.get("type") not in ("Polygon", "LineString", "Point"):
        raise HTTPException(status_code=400, detail="geometry must be Polygon, LineString, or Point")
    coords = geom.get("coordinates")
    if coords is None:
        raise HTTPException(status_code=400, detail="geometry must have coordinates")


@router.post("", response_model=AnnotationResponse)
async def create_annotation(data: AnnotationCreate):
    """Create annotation. GeoJSON coordinates in level-0 pixel space."""
    slide = await _get_slide(data.slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")

    geojson_obj = data.geojson
    if geojson_obj.get("type") == "Feature":
        geom = geojson_obj.get("geometry", {})
    else:
        geom = geojson_obj
        geojson_obj = {"type": "Feature", "geometry": geom, "properties": {}}

    _validate_geojson(geojson_obj)
    geojson_str = json.dumps(geojson_obj)

    async with async_session() as session:
        ann = Annotation(
            id=str(uuid.uuid4()),
            slide_id=slide.id,
            geojson=geojson_str,
            label=data.label,
            description=data.description,
            annotation_type=data.annotation_type or "polygon",
            color=data.color,
            opacity=getattr(data, "opacity", 1.0),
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
        opacity=getattr(ann, "opacity", 1.0),
        parent_id=getattr(ann, "parent_id", None),
        creator=ann.creator,
        version=ann.version,
        created_at=ann.created_at.isoformat(),
    )


@router.post("/import/{slide_id}", response_model=dict)
async def import_annotations(slide_id: str, file: UploadFile = File(...)):
    """Import annotations from a GeoJSON file (FeatureCollection or single Feature)."""
    slide = await _get_slide(slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")
    content = await file.read()
    try:
        data = json.loads(content.decode("utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError) as e:
        raise HTTPException(status_code=400, detail=f"Invalid JSON: {e!s}") from e

    features = []
    if isinstance(data, dict):
        if data.get("type") == "FeatureCollection":
            features = data.get("features") or []
        elif data.get("type") == "Feature":
            features = [data]
    elif isinstance(data, list):
        features = data

    created = 0
    async with async_session() as session:
        for feat in features:
            if not isinstance(feat, dict):
                continue
            geom = feat.get("geometry") if feat.get("type") == "Feature" else feat
            if not geom or geom.get("type") not in ("Polygon", "LineString", "Point"):
                continue
            geojson_obj = {"type": "Feature", "geometry": geom, "properties": feat.get("properties") or {}}
            try:
                _validate_geojson(geojson_obj)
            except HTTPException:
                continue
            props = feat.get("properties") or {}
            ann = Annotation(
                id=str(uuid.uuid4()),
                slide_id=slide.id,
                geojson=json.dumps(geojson_obj),
                label=props.get("label"),
                description=props.get("description"),
                annotation_type=props.get("annotation_type", "polygon"),
                color=props.get("color", "#FF0000"),
                opacity=float(props.get("opacity", 1.0)),
            )
            session.add(ann)
            created += 1
        await session.commit()
    return {"imported": created}


@router.get("", response_model=list[AnnotationResponse])
async def list_annotations(slide_id: str = Query(..., description="Slide UUID or slide_id")):
    """List annotations for a slide."""
    slide = await _get_slide(slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")

    async with async_session() as session:
        result = await session.execute(
            select(Annotation).where(Annotation.slide_id == slide.id).order_by(Annotation.created_at)
        )
        anns = result.scalars().all()

    return [
        AnnotationResponse(
            id=a.id,
            slide_id=a.slide_id,
            geojson=json.loads(a.geojson),
            label=a.label,
            description=a.description,
            annotation_type=a.annotation_type,
            color=a.color,
            opacity=getattr(a, "opacity", 1.0),
            parent_id=getattr(a, "parent_id", None),
            creator=a.creator,
            version=a.version,
            created_at=a.created_at.isoformat(),
        )
        for a in anns
    ]


@router.get("/{annotation_id}", response_model=AnnotationResponse)
async def get_annotation(annotation_id: str):
    """Get annotation by ID."""
    async with async_session() as session:
        result = await session.execute(select(Annotation).where(Annotation.id == annotation_id))
        ann = result.scalar_one_or_none()
    if not ann:
        raise HTTPException(status_code=404, detail="Annotation not found")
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


@router.put("/{annotation_id}", response_model=AnnotationResponse)
async def update_annotation(annotation_id: str, data: AnnotationUpdate):
    """Update annotation (creates new version, never overwrites)."""
    async with async_session() as session:
        result = await session.execute(select(Annotation).where(Annotation.id == annotation_id))
        ann = result.scalar_one_or_none()
        if not ann:
            raise HTTPException(status_code=404, detail="Annotation not found")

        if data.geojson is not None:
            _validate_geojson(data.geojson)
            ann.geojson = json.dumps(data.geojson)
        if data.label is not None:
            ann.label = data.label
        if data.description is not None:
            ann.description = data.description
        if data.color is not None:
            ann.color = data.color
    if getattr(data, "opacity", None) is not None:
        ann.opacity = float(data.opacity)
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
        opacity=getattr(ann, "opacity", 1.0),
        parent_id=getattr(ann, "parent_id", None),
        creator=ann.creator,
        version=ann.version,
        created_at=ann.created_at.isoformat(),
    )


@router.delete("/{annotation_id}")
async def delete_annotation(annotation_id: str):
    """Soft delete annotation (remove from slide)."""
    async with async_session() as session:
        result = await session.execute(select(Annotation).where(Annotation.id == annotation_id))
        ann = result.scalar_one_or_none()
        if not ann:
            raise HTTPException(status_code=404, detail="Annotation not found")
        await session.delete(ann)
        await session.commit()
    return {"status": "deleted"}
