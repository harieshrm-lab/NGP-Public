import json
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import async_session
from app.models import Block, Case, Slide
from app.schemas import BlockResponse
from app.utils.storage import ensure_dir, get_block_image_path

router = APIRouter(prefix="/api/blocks", tags=["blocks"])

ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


@router.get("/{block_id}", response_model=BlockResponse)
async def get_block(block_id: str):
    """Get block by internal UUID."""
    async with async_session() as session:
        result = await session.execute(select(Block).where(Block.id == block_id))
        block = result.scalar_one_or_none()
        if not block:
            raise HTTPException(status_code=404, detail="Block not found")

        from sqlalchemy import func

        cnt = await session.execute(
            select(func.count()).select_from(Slide).where(Slide.block_id == block.id)
        )
        count = cnt.scalar() or 0

        return BlockResponse(
            id=block.id,
            block_id=block.block_id,
            case_id=block.case_id,
            block_image_paths=block.block_image_paths,
            storage_location=block.storage_location,
            created_at=block.created_at,
            slide_count=count,
        )


@router.post("", response_model=BlockResponse, status_code=201)
async def create_block(
    block_id: str = Form(...),
    case_id: str = Form(...),
    storage_location: str | None = Form(None),
    photo: UploadFile | None = File(None),
):
    async with async_session() as session:
        # Resolve case_id - can be UUID or user-facing case_id
        case_result = await session.execute(
            select(Case).where(
                (Case.id == case_id) | (Case.case_id == case_id)
            )
        )
        case = case_result.scalar_one_or_none()
        if not case:
            raise HTTPException(status_code=404, detail="Case not found")

        # Check unique (block_id, case_id)
        existing = await session.execute(
            select(Block).where(
                and_(Block.block_id == block_id.strip(), Block.case_id == case.id)
            )
        )
        if existing.scalar_one_or_none():
            raise HTTPException(status_code=400, detail="Block ID already exists for this case")

        block_image_paths: list[str] = []

        if photo and photo.filename:
            ext = Path(photo.filename).suffix.lower()
            if ext not in ALLOWED_IMAGE_EXTENSIONS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Block photo must be one of: {', '.join(ALLOWED_IMAGE_EXTENSIONS)}",
                )
            case_id_clean = case.case_id.replace("/", "_").replace("..", "")
            block_id_clean = block_id.strip().replace("/", "_").replace("..", "")
            filename = f"photo{ext}"
            img_path = get_block_image_path(
                settings.slide_storage_path,
                case_id_clean,
                block_id_clean,
                filename,
            )
            ensure_dir(img_path.parent)
            content = await photo.read()
            img_path.write_bytes(content)
            rel_path = str(img_path.relative_to(settings.slide_storage_path))
            block_image_paths.append(rel_path)

        block = Block(
            block_id=block_id.strip(),
            case_id=case.id,
            storage_location=storage_location.strip() if storage_location else None,
            block_image_paths=json.dumps(block_image_paths),
        )
        session.add(block)
        await session.commit()
        await session.refresh(block)
        return BlockResponse(
            id=block.id,
            block_id=block.block_id,
            case_id=block.case_id,
            block_image_paths=block.block_image_paths,
            storage_location=block.storage_location,
            created_at=block.created_at,
            slide_count=0,
        )
