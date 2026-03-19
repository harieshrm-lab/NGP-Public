from datetime import datetime

from pydantic import BaseModel, Field


class CaseCreate(BaseModel):
    case_id: str = Field(..., min_length=1, max_length=64)
    organ_system: str = Field(..., min_length=1, max_length=128)
    clinical_notes: str | None = None
    impression: str | None = None
    ca_type_classification: str | None = None
    tnm_staging: str | None = None


class CaseUpdate(BaseModel):
    organ_system: str | None = None
    clinical_notes: str | None = None
    impression: str | None = None
    ca_type_classification: str | None = None
    tnm_staging: str | None = None


class CaseResponse(BaseModel):
    id: str
    case_id: str
    organ_system: str
    clinical_notes: str | None
    impression: str | None
    ca_type_classification: str | None
    tnm_staging: str | None
    created_at: datetime
    updated_at: datetime
    block_count: int = 0
    slide_count: int = 0

    model_config = {"from_attributes": True}


class BlockWithSlides(BaseModel):
    id: str
    block_id: str
    storage_location: str | None
    slide_count: int
    slides: list["SlideSummary"]

    model_config = {"from_attributes": True}


class SlideSummary(BaseModel):
    id: str
    slide_id: str
    test_name: str
    stain: str
    annotation_count: int = 0

    model_config = {"from_attributes": True}


class CaseDetailResponse(CaseResponse):
    blocks: list[BlockWithSlides] = []
