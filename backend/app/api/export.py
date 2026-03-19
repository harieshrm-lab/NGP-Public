"""Export annotations to QuPath, DSA, GeoJSON."""

import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from sqlalchemy import select

from app.database import async_session
from app.models import Annotation, Slide
from app.services.export_service import to_dsa, to_geojson, to_qupath

router = APIRouter(prefix="/api/export", tags=["export"])


async def _get_slide(slide_id: str) -> Slide | None:
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
    return slide


async def _get_annotations(slide_id: str) -> list[dict]:
    slide = await _get_slide(slide_id)
    if not slide:
        return []
    async with async_session() as session:
        result = await session.execute(
            select(Annotation).where(Annotation.slide_id == slide.id).order_by(Annotation.created_at)
        )
        anns = result.scalars().all()
    return [
        {
            "id": a.id,
            "geojson": json.loads(a.geojson),
            "label": a.label,
            "description": a.description,
            "color": a.color,
        }
        for a in anns
    ]


@router.get("/qupath/{slide_id}")
async def export_qupath(slide_id: str):
    """Download annotations in QuPath format."""
    slide = await _get_slide(slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")
    annotations = await _get_annotations(slide_id)
    data = to_qupath(annotations)
    return Response(
        content=json.dumps(data, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="annotations-qupath.json"'},
    )


@router.get("/dsa/{slide_id}")
async def export_dsa(slide_id: str):
    """Download annotations in DSA format."""
    slide = await _get_slide(slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")
    annotations = await _get_annotations(slide_id)
    data = to_dsa(annotations)
    return Response(
        content=json.dumps(data, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="annotations-dsa.json"'},
    )


@router.get("/geojson/{slide_id}")
async def export_geojson(slide_id: str):
    """Download annotations as raw GeoJSON FeatureCollection."""
    slide = await _get_slide(slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")
    annotations = await _get_annotations(slide_id)
    data = to_geojson(annotations)
    return Response(
        content=json.dumps(data, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="annotations.geojson"'},
    )
