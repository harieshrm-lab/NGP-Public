from pydantic import BaseModel, Field


class PredictionCreate(BaseModel):
    slide_id: str
    model_id: str
    region_geojson: dict | None = None  # If None, use full slide
    parent_annotation_id: str | None = None
    parameters: dict | None = None


class PredictionResponse(BaseModel):
    id: str
    slide_id: str
    model_name: str | None
    model_version: str | None
    status: str
    result_geojson: dict | None = None
    result_summary: dict | None = None
    progress: str | None = None
    logs: str | None = None
    created_at: str
