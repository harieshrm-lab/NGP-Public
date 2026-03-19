"""Annotation schemas."""

from pydantic import BaseModel, Field


class AnnotationCreate(BaseModel):
    """Create annotation with GeoJSON geometry."""

    slide_id: str
    geojson: dict = Field(..., description="GeoJSON Feature geometry")
    label: str | None = None
    description: str | None = None
    annotation_type: str | None = None
    color: str = "#FF0000"
    opacity: float = Field(default=1.0, ge=0.0, le=1.0)


class AnnotationUpdate(BaseModel):
    """Update annotation (creates new version)."""

    geojson: dict | None = None
    label: str | None = None
    description: str | None = None
    color: str | None = None
    opacity: float | None = Field(default=None, ge=0.0, le=1.0)


class AnnotationResponse(BaseModel):
    """Annotation response with full GeoJSON."""

    id: str
    slide_id: str
    geojson: dict
    label: str | None
    description: str | None
    annotation_type: str | None
    color: str
    opacity: float = 1.0
    parent_id: str | None = None
    creator: str | None
    version: int
    created_at: str

    model_config = {"from_attributes": True}
