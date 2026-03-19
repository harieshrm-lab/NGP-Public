import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base


class GrossSpecimen(Base):
    __tablename__ = "gross_specimens"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), nullable=False, index=True)
    photos: Mapped[str] = mapped_column(Text, default="[]")
    model_3d_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    model_format: Mapped[str | None] = mapped_column(String(16), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="no_model")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class CutPlane(Base):
    __tablename__ = "cut_planes"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), nullable=False, index=True)
    block_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("blocks.id"), nullable=True)
    gross_specimen_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("gross_specimens.id"), nullable=True)
    position: Mapped[str] = mapped_column(Text, nullable=False)
    normal: Mapped[str] = mapped_column(Text, nullable=False)
    dimensions: Mapped[str | None] = mapped_column(Text, nullable=True)
    label: Mapped[str | None] = mapped_column(String(255), nullable=True)
    color: Mapped[str] = mapped_column(String(16), default="#FF6600")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
