from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


from app.models.annotation import Annotation
from app.models.block import Block
from app.models.case import Case
from app.models.gross_specimen import CutPlane, GrossSpecimen
from app.models.grossing_session import GrossingSession
from app.models.model_registry import ModelRegistry
from app.models.prediction import AIPrediction
from app.models.slide import Slide


__all__ = [
    "Base",
    "Case",
    "Block",
    "Slide",
    "GrossSpecimen",
    "CutPlane",
    "GrossingSession",
    "ModelRegistry",
    "Annotation",
    "AIPrediction",
]
