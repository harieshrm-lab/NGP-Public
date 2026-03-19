from pydantic import BaseModel, ConfigDict


class ModelRegistryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    version: str
    description: str | None
    model_type: str | None
    target: str
    parameters: str | None  # JSON string
