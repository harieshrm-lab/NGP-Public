"""Hotspots API."""

import json

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.database import async_session
from app.models import Slide

router = APIRouter(prefix="/api/hotspots", tags=["hotspots"])


async def _get_slide(slide_id: str) -> Slide | None:
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
    return slide


@router.get("/{slide_id}")
async def get_hotspots(slide_id: str):
    """Get auto-detected hotspot regions for a slide."""
    slide = await _get_slide(slide_id)
    if not slide:
        raise HTTPException(status_code=404, detail="Slide not found")
    if not slide.hotspots:
        return {"hotspots": []}
    try:
        regions = json.loads(slide.hotspots)
    except (json.JSONDecodeError, TypeError):
        return {"hotspots": []}
    return {"hotspots": regions}
