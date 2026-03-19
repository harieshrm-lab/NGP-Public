import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models import Base


class Block(Base):
    __tablename__ = "blocks"
    __table_args__ = (UniqueConstraint("block_id", "case_id", name="uq_block_case"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    block_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), nullable=False, index=True)
    block_image_paths: Mapped[str] = mapped_column(Text, default="[]")  # JSON array
    storage_location: Mapped[str | None] = mapped_column(String(256), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    case: Mapped["Case"] = relationship("Case", back_populates="blocks")
    slides: Mapped[list["Slide"]] = relationship("Slide", back_populates="block", cascade="all, delete-orphan")
