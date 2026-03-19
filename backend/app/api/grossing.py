"""Grossing Mode API: upload gross image, segment, assign blocks, create blocks."""

import json
import uuid
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select

from app.config import settings
from app.database import async_session
from app.models import Block, Case, GrossingSession
from app.schemas.grossing import (
    GrossingSessionResponse,
    GrossingSessionUpdate,
)

router = APIRouter(prefix="/api/grossing", tags=["grossing"])

ALLOWED_IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def _grossing_dir(case_id: str, session_id: str) -> Path:
    return Path(settings.slide_storage_path) / "gross" / case_id / "grossing" / session_id


async def _get_case(case_id: str) -> Case:
    async with async_session() as session:
        result = await session.execute(select(Case).where(Case.id == case_id))
        case = result.scalar_one_or_none()
        if not case:
            result = await session.execute(select(Case).where(Case.case_id == case_id))
            case = result.scalar_one_or_none()
    if not case:
        raise HTTPException(status_code=404, detail="Case not found")
    return case


async def _get_session(session_id: str) -> GrossingSession:
    async with async_session() as session:
        result = await session.execute(
            select(GrossingSession).where(GrossingSession.id == session_id)
        )
        s = result.scalar_one_or_none()
    if not s:
        raise HTTPException(status_code=404, detail="Grossing session not found")
    return s


def _session_response(s: GrossingSession) -> GrossingSessionResponse:
    return GrossingSessionResponse(
        id=s.id,
        case_id=s.case_id,
        image_path=s.image_path,
        mask_path=s.mask_path,
        fragment_data=json.loads(s.fragment_data) if s.fragment_data else [],
        features=json.loads(s.features) if s.features else {},
        specimen_details=json.loads(s.specimen_details) if s.specimen_details else {},
        block_assignments=json.loads(s.block_assignments) if s.block_assignments else [],
        tiny_fragment_mode=s.tiny_fragment_mode or False,
        created_at=s.created_at.isoformat(),
        updated_at=s.updated_at.isoformat(),
    )


@router.post("", response_model=GrossingSessionResponse, status_code=201)
async def upload_gross_image(case_id: str, file: UploadFile = File(...)):
    """Upload gross biopsy image. Creates session. Run segment next."""
    case = await _get_case(case_id)
    ext = Path(file.filename or "img.jpg").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXT:
        raise HTTPException(
            status_code=400,
            detail=f"Image must be one of: {', '.join(ALLOWED_IMAGE_EXT)}",
        )

    session_id = str(uuid.uuid4())
    grossing_dir = _grossing_dir(case.id, session_id)
    grossing_dir.mkdir(parents=True, exist_ok=True)
    img_path = grossing_dir / f"image{ext}"
    with open(img_path, "wb") as out:
        content = await file.read()
        out.write(content)

    rel_path = str(img_path.relative_to(Path(settings.slide_storage_path)))

    async with async_session() as db:
        gs = GrossingSession(
            id=session_id,
            case_id=case.id,
            image_path=rel_path,
        )
        db.add(gs)
        await db.commit()
        await db.refresh(gs)

    return _session_response(gs)


@router.get("/case/{case_id}", response_model=list[GrossingSessionResponse])
async def list_sessions(case_id: str):
    """List grossing sessions for a case."""
    case = await _get_case(case_id)
    async with async_session() as db:
        result = await db.execute(
            select(GrossingSession)
            .where(GrossingSession.case_id == case.id)
            .order_by(GrossingSession.created_at.desc())
        )
        sessions = result.scalars().all()
    return [_session_response(s) for s in sessions]


@router.get("/{session_id}", response_model=GrossingSessionResponse)
async def get_session(session_id: str):
    """Get grossing session."""
    gs = await _get_session(session_id)
    return _session_response(gs)


@router.patch("/{session_id}", response_model=GrossingSessionResponse)
async def update_session(session_id: str, body: GrossingSessionUpdate):
    """Update specimen details, block assignments, or tiny fragment mode."""
    gs = await _get_session(session_id)
    async with async_session() as db:
        result = await db.execute(
            select(GrossingSession).where(GrossingSession.id == session_id)
        )
        gs = result.scalar_one()
        if body.specimen_details is not None:
            gs.specimen_details = json.dumps(body.specimen_details)
        if body.block_assignments is not None:
            gs.block_assignments = json.dumps(body.block_assignments)
        if body.tiny_fragment_mode is not None:
            gs.tiny_fragment_mode = body.tiny_fragment_mode
        if body.pieces_count_override is not None:
            details = json.loads(gs.specimen_details) if gs.specimen_details else {}
            details["pieces_count"] = body.pieces_count_override
            gs.specimen_details = json.dumps(details)
        await db.commit()
        await db.refresh(gs)
    return _session_response(gs)


@router.get("/{session_id}/image")
async def serve_image(session_id: str):
    """Serve gross image."""
    gs = await _get_session(session_id)
    path = Path(settings.slide_storage_path) / gs.image_path.lstrip("/")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Image not found")
    return FileResponse(path)


@router.post("/{session_id}/save-blocks", status_code=201)
async def save_blocks(session_id: str):
    """
    Create Block records from block_assignments.
    Each box = one cassette block (section). Links to case.
    """
    gs = await _get_session(session_id)
    assignments = json.loads(gs.block_assignments) if gs.block_assignments else []
    if not assignments:
        raise HTTPException(
            status_code=400,
            detail="No block assignments. Draw boxes first.",
        )

    case = await _get_case(gs.case_id)
    base = Path(settings.slide_storage_path)
    img_rel = gs.image_path

    created = []
    async with async_session() as db:
        for a in assignments:
            block_id = (a.get("block_id") or "").strip()
            if not block_id or block_id == "_draft":
                continue
            # Check unique
            existing = await db.execute(
                select(Block).where(
                    Block.block_id == block_id.strip(),
                    Block.case_id == case.id,
                )
            )
            if existing.scalar_one_or_none():
                continue  # skip duplicate

            block = Block(
                block_id=block_id.strip(),
                case_id=case.id,
                block_image_paths=json.dumps([img_rel]),
                storage_location=None,
            )
            db.add(block)
            await db.flush()
            created.append(
                {"id": block.id, "block_id": block.block_id, "box": a.get("box", {})}
            )
        await db.commit()

    return {"created": created, "message": f"Created {len(created)} block(s)"}
