from datetime import datetime

from pydantic import BaseModel, Field


class BlockCreate(BaseModel):
    block_id: str = Field(..., min_length=1, max_length=64)
    case_id: str = Field(..., min_length=1)
    storage_location: str | None = None


class BlockResponse(BaseModel):
    id: str
    block_id: str
    case_id: str
    block_image_paths: str
    storage_location: str | None
    created_at: datetime
    slide_count: int = 0

    model_config = {"from_attributes": True}
