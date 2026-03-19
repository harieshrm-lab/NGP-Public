import asyncio
import logging
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import select

from app.config import settings
from app.database import async_session
from app.models import Case, Slide
from app.schemas import SlideResponse
from app.services.see_only_cells import get_region_png, process_see_only_cells

router = APIRouter(prefix="/api/slides", tags=["slides"])


class SeeOnlyCellsBody(BaseModel):
    x: int  # level-0 image pixels
    y: int
    w: int
    h: int
    out_width: int
    out_height: int
    normalize_bg: bool = True
    normalize_bg_scale: float = 70.0
    pink_adjust: bool = True
    pink_scale: float = 0.0
    cells_only: float = 58.0  # 0=no stroma removal, 100=only strongest stain (nuclei)
    polygons: list[list[list[float]]] | None = None  # annotation ring(s) in image coords; filter only inside


class DownloadViewportBody(BaseModel):
    x: int
    y: int
    w: int
    h: int
    out_width: int
    out_height: int


@router.get("", response_model=list[SlideResponse])
async def list_slides(case_id: str | None = Query(None)):
    async with async_session() as session:
        query = select(Slide)
        if case_id:
            query = query.where(Slide.case_id == case_id)
        query = query.order_by(Slide.created_at.desc())
        result = await session.execute(query)
        slides = result.scalars().all()
        return [SlideResponse.model_validate(s) for s in slides]


@router.get("/{slide_id}", response_model=SlideResponse)
async def get_slide(slide_id: str):
    """Get slide by internal UUID or user-facing slide_id."""
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
        if not slide:
            raise HTTPException(status_code=404, detail="Slide not found")

        case_result = await session.execute(select(Case).where(Case.id == slide.case_id))
        case = case_result.scalar_one_or_none()
        case_case_id = case.case_id if case else None

        data = SlideResponse.model_validate(slide)
        return data.model_copy(update={"case_case_id": case_case_id})


async def _get_slide_by_id(slide_id: str) -> Slide | None:
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
    return slide


@router.post("/{slide_id}/see-only-cells", response_class=Response)
async def see_only_cells(slide_id: str, body: SeeOnlyCellsBody):
    """
    Return a PNG of the current viewport with See Only Cells filters applied.
    Avoids tainted canvas: backend fetches the region and applies filters.
    """
    slide = await _get_slide_by_id(slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Slide file not found")

    out_w = max(1, min(body.out_width, 2048))
    out_h = max(1, min(body.out_height, 2048))

    try:
        png_bytes = await asyncio.to_thread(
            process_see_only_cells,
            str(file_path),
            body.x,
            body.y,
            body.w,
            body.h,
            out_w,
            out_h,
            normalize_bg=body.normalize_bg,
            normalize_bg_scale=body.normalize_bg_scale,
            pink_adjust=body.pink_adjust,
            pink_scale=body.pink_scale,
            cells_only=body.cells_only,
            polygons=body.polygons,
        )
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Slide file not found")
    except Exception as e:
        logging.getLogger(__name__).exception("See only cells processing failed")
        msg = getattr(e, "message", str(e)) or "Processing failed"
        raise HTTPException(status_code=500, detail=msg)

    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={"Cache-Control": "no-store"},
    )


@router.post("/{slide_id}/download-viewport", response_class=Response)
async def download_viewport(slide_id: str, body: DownloadViewportBody):
    """Return PNG of the viewport region (no filters). For Download Slide button."""
    slide = await _get_slide_by_id(slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")
    file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Slide file not found")
    out_w = max(1, min(body.out_width, 2048))
    out_h = max(1, min(body.out_height, 2048))
    try:
        png_bytes = await asyncio.to_thread(
            get_region_png,
            str(file_path),
            body.x,
            body.y,
            body.w,
            body.h,
            out_w,
            out_h,
        )
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Slide file not found")
    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={
            "Content-Disposition": "attachment; filename=slide-viewport.png",
            "Cache-Control": "no-store",
        },
    )
