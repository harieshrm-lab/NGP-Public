import uuid
from datetime import datetime

from sqlalchemy import DateTime, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base


class ModelRegistry(Base):
    __tablename__ = "model_registry"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    version: Mapped[str] = mapped_column(String(64), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    model_type: Mapped[str | None] = mapped_column(String(64), nullable=True)  # segmentation, detection, classification
    target: Mapped[str] = mapped_column(String(32), nullable=False)  # local, external
    endpoint: Mapped[str | None] = mapped_column(String(512), nullable=True)  # for external URLs
    parameters: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON: {param: default}
    status: Mapped[str] = mapped_column(String(32), default="active")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
