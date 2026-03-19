import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base


class AIPrediction(Base):
    __tablename__ = "ai_predictions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    slide_id: Mapped[str] = mapped_column(String(36), ForeignKey("slides.id"), nullable=False, index=True)
    model_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    model_version: Mapped[str | None] = mapped_column(String(64), nullable=True)
    region_geojson: Mapped[str | None] = mapped_column(Text, nullable=True)
    result_geojson: Mapped[str | None] = mapped_column(Text, nullable=True)
    result_summary: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON
    parameters: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON: {render_mode: "mif"|"overlay"}
    status: Mapped[str] = mapped_column(String(32), default="pending")
    # Best-effort columns added by startup migration in database.py; safe to include here.
    progress: Mapped[str | None] = mapped_column(String(16), nullable=True, default="0")
    logs: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
