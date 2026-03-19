"""Gross specimen API: photo upload, 3D reconstruction, model serving, cut planes."""

import json
import shutil
import uuid
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select

from app.config import settings
from app.database import async_session
from app.models import Block, Case, CutPlane, GrossSpecimen
from app.schemas.gross import (
    CutPlaneCreate,
    CutPlaneResponse,
    CutPlaneUpdate,
    GrossSpecimenResponse,
    ReconstructionStatusResponse,
)

router = APIRouter(tags=["gross"])


def _gross_dir(case_id: str) -> Path:
    return Path(settings.slide_storage_path) / "gross" / case_id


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


async def _get_or_create_specimen(case_id: str) -> GrossSpecimen:
    async with async_session() as session:
        result = await session.execute(
            select(GrossSpecimen).where(GrossSpecimen.case_id == case_id)
        )
        specimen = result.scalar_one_or_none()
        if not specimen:
            specimen = GrossSpecimen(
                id=str(uuid.uuid4()),
                case_id=case_id,
                photos="[]",
                status="no_model",
            )
            session.add(specimen)
            await session.commit()
            await session.refresh(specimen)
    return specimen


def _specimen_response(s: GrossSpecimen) -> GrossSpecimenResponse:
    photos = json.loads(s.photos) if isinstance(s.photos, str) else s.photos
    return GrossSpecimenResponse(
        id=s.id,
        case_id=s.case_id,
        photos=photos,
        model_3d_path=s.model_3d_path,
        model_format=s.model_format,
        status=s.status,
        error_message=s.error_message,
        created_at=s.created_at.isoformat(),
        updated_at=s.updated_at.isoformat(),
    )


# ── Photos ──────────────────────────────────────────────────────────


@router.post("/api/gross/{case_id}/photos", response_model=GrossSpecimenResponse)
async def upload_photos(case_id: str, files: list[UploadFile] = File(...)):
    """Upload one or more gross specimen photos."""
    case = await _get_case(case_id)
    specimen = await _get_or_create_specimen(case.id)

    gross_dir = _gross_dir(case.id) / "photos"
    gross_dir.mkdir(parents=True, exist_ok=True)

    existing = json.loads(specimen.photos) if isinstance(specimen.photos, str) else []

    for f in files:
        ext = Path(f.filename or "photo.jpg").suffix.lower() or ".jpg"
        name = f"{uuid.uuid4().hex[:12]}{ext}"
        dest = gross_dir / name
        with open(dest, "wb") as out:
            shutil.copyfileobj(f.file, out)
        existing.append(str(dest.relative_to(Path(settings.slide_storage_path))))

    async with async_session() as session:
        result = await session.execute(
            select(GrossSpecimen).where(GrossSpecimen.id == specimen.id)
        )
        sp = result.scalar_one()
        sp.photos = json.dumps(existing)
        await session.commit()
        await session.refresh(sp)

    return _specimen_response(sp)


@router.get("/api/gross/{case_id}/photos/{filename}")
async def serve_photo(case_id: str, filename: str):
    """Serve a gross photo file."""
    case = await _get_case(case_id)
    photo_dir = _gross_dir(case.id) / "photos"
    path = photo_dir / filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="Photo not found")
    return FileResponse(path)


# ── 3D Reconstruction ───────────────────────────────────────────────


def _run_reconstruction(specimen_id: str, case_id: str, photos: list[str]):
    """Background task: run local 3D reconstruction."""
    import asyncio

    async def _do():
        try:
            from app.services.reconstruction import reconstruct_3d

            base = Path(settings.slide_storage_path)
            photo_paths = [str(base / p) for p in photos]
            output_dir = _gross_dir(case_id)
            output_dir.mkdir(parents=True, exist_ok=True)

            model_path = reconstruct_3d(photo_paths, str(output_dir / "model.glb"))

            async with async_session() as session:
                result = await session.execute(
                    select(GrossSpecimen).where(GrossSpecimen.id == specimen_id)
                )
                sp = result.scalar_one()
                sp.model_3d_path = str(
                    Path(model_path).relative_to(Path(settings.slide_storage_path))
                )
                sp.model_format = "glb"
                sp.status = "ready"
                sp.error_message = None
                await session.commit()
        except ImportError:
            async with async_session() as session:
                result = await session.execute(
                    select(GrossSpecimen).where(GrossSpecimen.id == specimen_id)
                )
                sp = result.scalar_one()
                sp.status = "error"
                sp.error_message = (
                    "3D reconstruction not available. Install optional deps: "
                    "pip install -r requirements-3d.txt"
                )
                await session.commit()
        except Exception as e:
            async with async_session() as session:
                result = await session.execute(
                    select(GrossSpecimen).where(GrossSpecimen.id == specimen_id)
                )
                sp = result.scalar_one()
                sp.status = "error"
                sp.error_message = str(e)[:500]
                await session.commit()

    loop = asyncio.new_event_loop()
    loop.run_until_complete(_do())
    loop.close()


@router.post("/api/gross/{case_id}/generate", response_model=ReconstructionStatusResponse)
async def generate_3d(case_id: str, background_tasks: BackgroundTasks):
    """Trigger local 3D reconstruction from uploaded photos."""
    case = await _get_case(case_id)
    specimen = await _get_or_create_specimen(case.id)
    photos = json.loads(specimen.photos) if isinstance(specimen.photos, str) else []

    if not photos:
        raise HTTPException(status_code=400, detail="No photos uploaded yet")

    async with async_session() as session:
        result = await session.execute(
            select(GrossSpecimen).where(GrossSpecimen.id == specimen.id)
        )
        sp = result.scalar_one()
        sp.status = "processing"
        sp.error_message = None
        await session.commit()

    background_tasks.add_task(_run_reconstruction, specimen.id, case.id, photos)

    return ReconstructionStatusResponse(status="processing")


@router.get("/api/gross/{case_id}/status", response_model=ReconstructionStatusResponse)
async def reconstruction_status(case_id: str):
    """Poll reconstruction status."""
    case = await _get_case(case_id)
    specimen = await _get_or_create_specimen(case.id)
    return ReconstructionStatusResponse(
        status=specimen.status,
        error_message=specimen.error_message,
        model_path=specimen.model_3d_path,
    )


# ── Model Serving & Upload ──────────────────────────────────────────


@router.get("/api/gross/{case_id}/model")
async def serve_model(case_id: str):
    """Serve the .glb 3D model file."""
    case = await _get_case(case_id)
    async with async_session() as session:
        result = await session.execute(
            select(GrossSpecimen).where(GrossSpecimen.case_id == case.id)
        )
        specimen = result.scalar_one_or_none()

    if not specimen or not specimen.model_3d_path:
        raise HTTPException(status_code=404, detail="No 3D model available")

    model_path = Path(settings.slide_storage_path) / specimen.model_3d_path
    if not model_path.exists():
        raise HTTPException(status_code=404, detail="Model file not found")

    return FileResponse(
        model_path,
        media_type="model/gltf-binary",
        headers={"Content-Disposition": f'inline; filename="model.glb"'},
    )


@router.post("/api/gross/{case_id}/upload-model", response_model=GrossSpecimenResponse)
async def upload_model(case_id: str, file: UploadFile = File(...)):
    """Upload a pre-built .glb/.obj/.stl 3D model directly."""
    case = await _get_case(case_id)
    specimen = await _get_or_create_specimen(case.id)

    ext = Path(file.filename or "model.glb").suffix.lower()
    if ext not in (".glb", ".gltf", ".obj", ".stl"):
        raise HTTPException(status_code=400, detail="Accepted formats: .glb, .gltf, .obj, .stl")

    output_dir = _gross_dir(case.id)
    output_dir.mkdir(parents=True, exist_ok=True)
    dest = output_dir / f"model{ext}"

    with open(dest, "wb") as out:
        shutil.copyfileobj(file.file, out)

    rel_path = str(dest.relative_to(Path(settings.slide_storage_path)))

    async with async_session() as session:
        result = await session.execute(
            select(GrossSpecimen).where(GrossSpecimen.id == specimen.id)
        )
        sp = result.scalar_one()
        sp.model_3d_path = rel_path
        sp.model_format = ext.lstrip(".")
        sp.status = "ready"
        sp.error_message = None
        await session.commit()
        await session.refresh(sp)

    return _specimen_response(sp)


@router.get("/api/gross/{case_id}", response_model=GrossSpecimenResponse)
async def get_specimen(case_id: str):
    """Get gross specimen info for a case."""
    case = await _get_case(case_id)
    specimen = await _get_or_create_specimen(case.id)
    return _specimen_response(specimen)


# ── Cut Planes ──────────────────────────────────────────────────────


@router.post("/api/cut-planes", response_model=CutPlaneResponse)
async def create_cut_plane(data: CutPlaneCreate):
    """Create a cut plane on the 3D model."""
    case = await _get_case(data.case_id)
    async with async_session() as session:
        cp = CutPlane(
            id=str(uuid.uuid4()),
            case_id=case.id,
            block_id=data.block_id,
            gross_specimen_id=data.gross_specimen_id,
            position=json.dumps(data.position),
            normal=json.dumps(data.normal),
            dimensions=json.dumps(data.dimensions) if data.dimensions else None,
            label=data.label,
            color=data.color,
        )
        session.add(cp)
        await session.commit()
        await session.refresh(cp)
    return _cut_plane_response(cp)


@router.get("/api/cut-planes", response_model=list[CutPlaneResponse])
async def list_cut_planes(case_id: str = Query(...)):
    """List cut planes for a case."""
    case = await _get_case(case_id)
    async with async_session() as session:
        result = await session.execute(
            select(CutPlane).where(CutPlane.case_id == case.id).order_by(CutPlane.created_at)
        )
        planes = result.scalars().all()
    return [_cut_plane_response(cp) for cp in planes]


@router.put("/api/cut-planes/{plane_id}", response_model=CutPlaneResponse)
async def update_cut_plane(plane_id: str, data: CutPlaneUpdate):
    """Update a cut plane."""
    async with async_session() as session:
        result = await session.execute(select(CutPlane).where(CutPlane.id == plane_id))
        cp = result.scalar_one_or_none()
        if not cp:
            raise HTTPException(status_code=404, detail="Cut plane not found")
        if data.block_id is not None:
            cp.block_id = data.block_id
        if data.position is not None:
            cp.position = json.dumps(data.position)
        if data.normal is not None:
            cp.normal = json.dumps(data.normal)
        if data.dimensions is not None:
            cp.dimensions = json.dumps(data.dimensions)
        if data.label is not None:
            cp.label = data.label
        if data.color is not None:
            cp.color = data.color
        await session.commit()
        await session.refresh(cp)
    return _cut_plane_response(cp)


@router.delete("/api/cut-planes/{plane_id}")
async def delete_cut_plane(plane_id: str):
    """Delete a cut plane."""
    async with async_session() as session:
        result = await session.execute(select(CutPlane).where(CutPlane.id == plane_id))
        cp = result.scalar_one_or_none()
        if not cp:
            raise HTTPException(status_code=404, detail="Cut plane not found")
        await session.delete(cp)
        await session.commit()
    return {"status": "deleted"}


def _cut_plane_response(cp: CutPlane) -> CutPlaneResponse:
    return CutPlaneResponse(
        id=cp.id,
        case_id=cp.case_id,
        block_id=cp.block_id,
        gross_specimen_id=cp.gross_specimen_id,
        position=json.loads(cp.position),
        normal=json.loads(cp.normal),
        dimensions=json.loads(cp.dimensions) if cp.dimensions else None,
        label=cp.label,
        color=cp.color,
        created_at=cp.created_at.isoformat(),
    )
