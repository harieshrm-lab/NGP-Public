import uuid
from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models import Base


class Slide(Base):
    __tablename__ = "slides"
    __table_args__ = (UniqueConstraint("slide_id", "case_id", name="uq_slide_case"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    slide_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    block_id: Mapped[str] = mapped_column(String(36), ForeignKey("blocks.id"), nullable=False, index=True)
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), nullable=False, index=True)
    test_name: Mapped[str] = mapped_column(String(128), nullable=False)
    stain: Mapped[str] = mapped_column(String(128), nullable=False)
    file_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    file_format: Mapped[str | None] = mapped_column(String(16), nullable=True)  # jp2, svs, tiff, ndpi
    scanner_metadata: Mapped[str] = mapped_column(Text, default="{}")  # JSON
    width_pixels: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height_pixels: Mapped[int | None] = mapped_column(Integer, nullable=True)
    magnification: Mapped[float | None] = mapped_column(Float, nullable=True)
    um_per_pixel: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_zoom_level: Mapped[int | None] = mapped_column(Integer, nullable=True)
    upload_status: Mapped[str] = mapped_column(String(32), default="ready")
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    hotspots: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON array of {x,y,score}
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    block: Mapped["Block"] = relationship("Block", back_populates="slides")
    case: Mapped["Case"] = relationship("Case", foreign_keys=[case_id])
