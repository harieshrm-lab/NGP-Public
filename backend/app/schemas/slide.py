from datetime import datetime

from pydantic import BaseModel


class LatestSlidePrefill(BaseModel):
    """Metadata from most recent slide for form pre-fill."""

    test_name: str
    stain: str
    organ_system: str
    clinical_notes: str | None
    impression: str | None
    ca_type_classification: str | None
    tnm_staging: str | None


class SlideResponse(BaseModel):
    id: str
    slide_id: str
    block_id: str
    case_id: str
    case_case_id: str | None = None  # User-facing case ID for navigation
    test_name: str
    stain: str
    file_path: str | None
    file_format: str | None
    width_pixels: int | None
    height_pixels: int | None
    magnification: float | None
    um_per_pixel: float | None
    max_zoom_level: int | None
    upload_status: str
    created_at: datetime

    model_config = {"from_attributes": True}
