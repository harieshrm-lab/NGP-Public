"""Wand tool request/response schemas."""

from pydantic import BaseModel, Field


class WandSegmentRequest(BaseModel):
    """Request for wand region growing."""

    slide_id: str = Field(..., description="Slide UUID or user-facing slide_id")
    x: int = Field(..., ge=0, description="Click X in level-0 pixel space")
    y: int = Field(..., ge=0, description="Click Y in level-0 pixel space")
    tau: float = Field(0.12, ge=0.01, le=1.0, description="Coverage ruler (0.05–0.25 typical for H&E)")
    channel: str | None = Field(
        None,
        description="hematoxylin | eosin | mean_od (default from stain)",
    )


class WandSegmentResponse(BaseModel):
    """GeoJSON Feature with polygon from wand."""

    type: str = "Feature"
    geometry: dict
    properties: dict = Field(default_factory=dict)


class WandMergeRequest(BaseModel):
    """Merge (union or difference) a new wand polygon with an existing annotation."""

    annotation_id: str = Field(..., description="Existing annotation UUID to modify")
    slide_id: str = Field(..., description="Slide UUID or user-facing slide_id")
    x: int = Field(..., ge=0, description="Click X in level-0 pixel space")
    y: int = Field(..., ge=0, description="Click Y in level-0 pixel space")
    tau: float = Field(0.12, ge=0.01, le=1.0)
    channel: str | None = None
    operation: str = Field("union", description="'union' (Shift+click) or 'difference' (Alt+click)")
