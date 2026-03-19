"""Gross specimen and cut plane schemas."""

from pydantic import BaseModel, Field


class GrossSpecimenResponse(BaseModel):
    id: str
    case_id: str
    photos: list[str] = []
    model_3d_path: str | None = None
    model_format: str | None = None
    status: str = "no_model"
    error_message: str | None = None
    created_at: str
    updated_at: str


class ReconstructionStatusResponse(BaseModel):
    status: str
    error_message: str | None = None
    model_path: str | None = None


class CutPlaneCreate(BaseModel):
    case_id: str
    block_id: str | None = None
    gross_specimen_id: str | None = None
    position: list[float] = Field(..., min_length=3, max_length=3)
    normal: list[float] = Field(..., min_length=3, max_length=3)
    dimensions: dict | None = None
    label: str | None = None
    color: str = "#FF6600"


class CutPlaneUpdate(BaseModel):
    block_id: str | None = None
    position: list[float] | None = None
    normal: list[float] | None = None
    dimensions: dict | None = None
    label: str | None = None
    color: str | None = None


class CutPlaneResponse(BaseModel):
    id: str
    case_id: str
    block_id: str | None
    gross_specimen_id: str | None
    position: list[float]
    normal: list[float]
    dimensions: dict | None
    label: str | None
    color: str
    created_at: str
