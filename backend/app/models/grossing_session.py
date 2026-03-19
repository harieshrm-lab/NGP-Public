"""Grossing session: gross image, SAM segmentation, fragment detection, block assignment."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models import Base


class GrossingSession(Base):
    """
    One grossing workflow: upload biopsy image → segment → assign blocks.
    Each box = one cassette block (section). Blocks created from this link to case.
    """

    __tablename__ = "grossing_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    case_id: Mapped[str] = mapped_column(String(36), ForeignKey("cases.id"), nullable=False, index=True)
    image_path: Mapped[str] = mapped_column(String(512), nullable=False)
    mask_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    fragment_data: Mapped[str] = mapped_column(Text, default="[]")  # JSON: [{id, bbox, centroid, area}]
    features: Mapped[str] = mapped_column(Text, default="{}")  # JSON: {avg_rgb, avg_hsv, contrast, entropy}
    specimen_details: Mapped[str] = mapped_column(Text, default="{}")  # JSON: {pieces_count, length_mm, width_mm, depth_mm}
    block_assignments: Mapped[str] = mapped_column(Text, default="[]")  # JSON: [{block_id, box: {x,y,w,h}, fragment_ids[]}]
    tiny_fragment_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
