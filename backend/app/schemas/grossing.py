"""Pydantic schemas for Grossing Mode."""

from pydantic import BaseModel, Field


class FragmentData(BaseModel):
    id: str
    bbox: list[int]  # [x, y, w, h]
    centroid: list[float]
    area: int


class BlockAssignment(BaseModel):
    block_id: str  # A, B, C, ...
    box: dict  # {x, y, w, h} in image coords
    fragment_ids: list[str] = Field(default_factory=list)


class SpecimenDetails(BaseModel):
    pieces_count: int | None = None
    length_mm: float | None = None
    width_mm: float | None = None
    depth_mm: float | None = None


class GrossingSessionResponse(BaseModel):
    id: str
    case_id: str
    image_path: str
    mask_path: str | None
    fragment_data: list[dict]
    features: dict
    specimen_details: dict
    block_assignments: list[dict]
    tiny_fragment_mode: bool
    created_at: str
    updated_at: str


class GrossingSessionUpdate(BaseModel):
    specimen_details: dict | None = None
    block_assignments: list[dict] | None = None
    tiny_fragment_mode: bool | None = None
    pieces_count_override: int | None = None


class SaveBlocksRequest(BaseModel):
    """Create Block records from block_assignments. Each box = one cassette block."""

    pass  # Uses session's block_assignments
