from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import async_session
from app.models import Annotation, Block, Case, Slide
from app.schemas import (
    BlockWithSlides,
    CaseCreate,
    CaseDetailResponse,
    CaseResponse,
    CaseUpdate,
    SlideSummary,
)
from app.schemas.slide import LatestSlidePrefill

router = APIRouter(prefix="/api/cases", tags=["cases"])


async def get_case_by_id(session: AsyncSession, case_id: str) -> Case | None:
    """Get case by user-facing case_id string."""
    result = await session.execute(select(Case).where(Case.case_id == case_id))
    return result.scalar_one_or_none()


async def get_case_by_uuid(session: AsyncSession, id: str) -> Case | None:
    """Get case by internal UUID."""
    result = await session.execute(select(Case).where(Case.id == id))
    return result.scalar_one_or_none()


@router.get("", response_model=list[CaseResponse])
async def list_cases(
    search: str | None = Query(None, description="Search by case_id or organ_system"),
    sort: str = Query("created_at", description="Sort field"),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=100),
):
    async with async_session() as session:
        query = select(Case)
        if search:
            search_term = f"%{search}%"
            query = query.where(
                (Case.case_id.ilike(search_term)) | (Case.organ_system.ilike(search_term))
            )
        sort_col = getattr(Case, sort, None) or Case.created_at
        query = query.order_by(sort_col.desc()).offset((page - 1) * limit).limit(limit)

        result = await session.execute(query)
        cases = result.scalars().all()

        # Get block and slide counts per case
        response = []
        for case in cases:
            block_count = await session.execute(
                select(func.count()).select_from(Block).where(Block.case_id == case.id)
            )
            slide_count = await session.execute(
                select(func.count()).select_from(Slide).where(Slide.case_id == case.id)
            )
            response.append(
                CaseResponse(
                    id=case.id,
                    case_id=case.case_id,
                    organ_system=case.organ_system,
                    clinical_notes=case.clinical_notes,
                    impression=case.impression,
                    ca_type_classification=case.ca_type_classification,
                    tnm_staging=case.tnm_staging,
                    created_at=case.created_at,
                    updated_at=case.updated_at,
                    block_count=block_count.scalar() or 0,
                    slide_count=slide_count.scalar() or 0,
                )
            )
        return response


@router.get("/{case_id}/latest-slide", response_model=LatestSlidePrefill)
async def get_latest_slide_prefill(case_id: str):
    """Get most recent slide metadata for form pre-fill when Case ID matches."""
    async with async_session() as session:
        case = await get_case_by_id(session, case_id)
        if not case:
            raise HTTPException(status_code=404, detail="Case not found")

        result = await session.execute(
            select(Slide)
            .where(Slide.case_id == case.id)
            .order_by(Slide.created_at.desc())
            .limit(1)
        )
        slide = result.scalar_one_or_none()
        if not slide:
            raise HTTPException(status_code=404, detail="No slides in this case")

        return LatestSlidePrefill(
            test_name=slide.test_name,
            stain=slide.stain,
            organ_system=case.organ_system,
            clinical_notes=case.clinical_notes,
            impression=case.impression,
            ca_type_classification=case.ca_type_classification,
            tnm_staging=case.tnm_staging,
        )


@router.get("/{case_id}", response_model=CaseDetailResponse)
async def get_case(case_id: str):
    async with async_session() as session:
        case = await get_case_by_id(session, case_id)
        if not case:
            raise HTTPException(status_code=404, detail="Case not found")

        block_count = await session.execute(
            select(func.count()).select_from(Block).where(Block.case_id == case.id)
        )
        slide_count = await session.execute(
            select(func.count()).select_from(Slide).where(Slide.case_id == case.id)
        )

        # Load blocks with slides
        blocks_result = await session.execute(
            select(Block).where(Block.case_id == case.id).order_by(Block.block_id)
        )
        blocks = blocks_result.scalars().all()
        block_list = []
        for b in blocks:
            slides_result = await session.execute(
                select(Slide).where(Slide.block_id == b.id).order_by(Slide.slide_id)
            )
            slide_list = slides_result.scalars().all()
            slide_summaries = []
            for s in slide_list:
                ann_count_result = await session.execute(
                    select(func.count()).select_from(Annotation).where(Annotation.slide_id == s.id)
                )
                ann_count = ann_count_result.scalar() or 0
                slide_summaries.append(
                    SlideSummary(
                        id=s.id,
                        slide_id=s.slide_id,
                        test_name=s.test_name,
                        stain=s.stain,
                        annotation_count=ann_count,
                    )
                )
            block_list.append(
                BlockWithSlides(
                    id=b.id,
                    block_id=b.block_id,
                    storage_location=b.storage_location,
                    slide_count=len(slide_list),
                    slides=slide_summaries,
                )
            )

        return CaseDetailResponse(
            id=case.id,
            case_id=case.case_id,
            organ_system=case.organ_system,
            clinical_notes=case.clinical_notes,
            impression=case.impression,
            ca_type_classification=case.ca_type_classification,
            tnm_staging=case.tnm_staging,
            created_at=case.created_at,
            updated_at=case.updated_at,
            block_count=block_count.scalar() or 0,
            slide_count=slide_count.scalar() or 0,
            blocks=block_list,
        )


@router.post("", response_model=CaseResponse, status_code=201)
async def create_case(data: CaseCreate):
    async with async_session() as session:
        existing = await get_case_by_id(session, data.case_id)
        if existing:
            raise HTTPException(status_code=400, detail="Case ID already exists")

        case = Case(
            case_id=data.case_id,
            organ_system=data.organ_system,
            clinical_notes=data.clinical_notes,
            impression=data.impression,
            ca_type_classification=data.ca_type_classification,
            tnm_staging=data.tnm_staging,
        )
        session.add(case)
        await session.commit()
        await session.refresh(case)
        return CaseResponse(
            id=case.id,
            case_id=case.case_id,
            organ_system=case.organ_system,
            clinical_notes=case.clinical_notes,
            impression=case.impression,
            ca_type_classification=case.ca_type_classification,
            tnm_staging=case.tnm_staging,
            created_at=case.created_at,
            updated_at=case.updated_at,
            block_count=0,
            slide_count=0,
        )


@router.put("/{case_id}", response_model=CaseResponse)
async def update_case(case_id: str, data: CaseUpdate):
    async with async_session() as session:
        case = await get_case_by_id(session, case_id)
        if not case:
            raise HTTPException(status_code=404, detail="Case not found")

        update_data = data.model_dump(exclude_unset=True)
        for key, value in update_data.items():
            setattr(case, key, value)

        await session.commit()
        await session.refresh(case)

        block_count = await session.execute(
            select(func.count()).select_from(Block).where(Block.case_id == case.id)
        )
        slide_count = await session.execute(
            select(func.count()).select_from(Slide).where(Slide.case_id == case.id)
        )
        return CaseResponse(
            id=case.id,
            case_id=case.case_id,
            organ_system=case.organ_system,
            clinical_notes=case.clinical_notes,
            impression=case.impression,
            ca_type_classification=case.ca_type_classification,
            tnm_staging=case.tnm_staging,
            created_at=case.created_at,
            updated_at=case.updated_at,
            block_count=block_count.scalar() or 0,
            slide_count=slide_count.scalar() or 0,
        )
