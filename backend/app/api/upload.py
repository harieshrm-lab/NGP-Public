"""Slide upload endpoint."""

import json
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, UploadFile
from sqlalchemy import select, update

from app.config import settings
from app.database import async_session
from app.models import Block, Case, Slide
from app.services.tile_engine import TileEngine
from app.utils.storage import ensure_dir, get_slide_path

router = APIRouter(prefix="/api", tags=["upload"])
tile_engine = TileEngine(settings.slide_storage_path)

MANDATORY_FIELDS = ["case_id", "block_id", "slide_id", "test_name", "stain", "organ_system"]
ALLOWED_EXTENSIONS = {".jp2", ".svs", ".tiff", ".tif", ".ndpi"}


async def _run_hotspot_detection(slide_id: str, file_path: str) -> None:
    """Background task: detect hotspots and update slide."""
    from app.database import async_session
    from app.services.hotspot import detect_hotspots, hotspots_to_json

    try:
        full_path = Path(settings.slide_storage_path) / file_path.lstrip("/")
        regions = detect_hotspots(full_path, top_n=10)
        async with async_session() as session:
            await session.execute(
                update(Slide).where(Slide.id == slide_id).values(hotspots=hotspots_to_json(regions))
            )
            await session.commit()
    except Exception:
        pass


@router.post("/upload")
async def upload_slide(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    case_id: str = Form(...),
    block_id: str = Form(...),
    slide_id: str = Form(...),
    test_name: str = Form(...),
    stain: str = Form(...),
    organ_system: str = Form(...),
    clinical_notes: str | None = Form(None),
    impression: str | None = Form(None),
    ca_type_classification: str | None = Form(None),
    tnm_staging: str | None = Form(None),
):
    """Upload a .jp2 WSI file with metadata. Creates case/block if needed."""
    # Validate mandatory fields
    for field in MANDATORY_FIELDS:
        val = locals().get(field, "")
        if not val or not str(val).strip():
            raise HTTPException(status_code=400, detail=f"Field '{field}' is required")

    # Validate file extension
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"File type not allowed. Use: {', '.join(ALLOWED_EXTENSIONS)}",
        )

    async with async_session() as session:
        # Get or create case (by user-facing case_id)
        case_result = await session.execute(
            select(Case).where(Case.case_id == case_id.strip())
        )
        case = case_result.scalar_one_or_none()
        if not case:
            case = Case(
                case_id=case_id.strip(),
                organ_system=organ_system.strip(),
                clinical_notes=clinical_notes.strip() if clinical_notes else None,
                impression=impression.strip() if impression else None,
                ca_type_classification=ca_type_classification.strip() if ca_type_classification else None,
                tnm_staging=tnm_staging.strip() if tnm_staging else None,
            )
            session.add(case)
            await session.flush()

        # Get or create block
        block_result = await session.execute(
            select(Block).where(
                Block.block_id == block_id.strip(),
                Block.case_id == case.id,
            )
        )
        block = block_result.scalar_one_or_none()
        if not block:
            block = Block(
                block_id=block_id.strip(),
                case_id=case.id,
            )
            session.add(block)
            await session.flush()

        # Check slide doesn't already exist
        slide_result = await session.execute(
            select(Slide).where(
                Slide.slide_id == slide_id.strip(),
                Slide.case_id == case.id,
            )
        )
        if slide_result.scalar_one_or_none():
            raise HTTPException(
                status_code=400,
                detail="Slide ID already exists for this case",
            )

        # Save file
        case_id_clean = case.case_id.replace("/", "_").replace("..", "")
        slide_id_clean = slide_id.strip().replace("/", "_").replace("..", "")
        slide_path = get_slide_path(
            settings.slide_storage_path,
            case_id_clean,
            slide_id_clean,
            ext=ext.lstrip(".") or "jp2",
        )
        ensure_dir(slide_path.parent)
        content = await file.read()
        slide_path.write_bytes(content)

        # Relative path for DB (from storage root)
        file_path_rel = str(slide_path.relative_to(settings.slide_storage_path))

        # Extract metadata via tile engine
        try:
            info = tile_engine.get_slide_info(str(slide_path))
            width_pixels = info["width"]
            height_pixels = info["height"]
            max_zoom_level = info["max_level"]
            um_per_pixel = info.get("um_per_pixel")
        except Exception as e:
            width_pixels = height_pixels = max_zoom_level = um_per_pixel = None
            # Still create slide record, metadata extraction failed

        # Create slide record
        slide = Slide(
            slide_id=slide_id_clean,
            block_id=block.id,
            case_id=case.id,
            test_name=test_name.strip(),
            stain=stain.strip(),
            file_path=file_path_rel,
            file_format=ext.lstrip(".").lower(),
            width_pixels=width_pixels,
            height_pixels=height_pixels,
            max_zoom_level=max_zoom_level,
            um_per_pixel=um_per_pixel,
            upload_status="ready",
        )
        session.add(slide)
        await session.commit()
        await session.refresh(slide)

    if slide.file_path:
        # Hotspot detection (automatic analysis) has been disabled. Run manually via a dedicated endpoint if needed.
        pass

    return {
        "slide_id": slide.id,
        "case_id": case.case_id,
        "status": "ready",
    }
