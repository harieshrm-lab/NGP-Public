"""Load HistoPLUS CellViT segmentor once (singleton). CPU-only, no xformers.

Supports auto-selecting 20× (mpp=0.5) or 40× (mpp=0.25) based on slide um_per_pixel.
"""

import logging
import os
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

_SEGMENTOR: Any = None
_LOAD_ERROR: str | None = None
_LOADED_MPP: float = 0.25
_INFERENCE_IMAGE_SIZE = 784
_DEFAULT_MPP = 0.25


def get_segmentor_load_error() -> str | None:
    return _LOAD_ERROR


def get_loaded_mpp() -> float:
    return _LOADED_MPP


def _pick_mpp(slide_um_per_pixel: float | None) -> float:
    """Choose best HistoPLUS checkpoint for a given slide resolution."""
    if slide_um_per_pixel is None or slide_um_per_pixel <= 0:
        return _DEFAULT_MPP
    if slide_um_per_pixel >= 0.375:
        return 0.5
    return 0.25


def get_segmentor(force_reload: bool = False, slide_um_per_pixel: float | None = None):
    """Get or create the global CellViTSegmentor. Load once, reuse."""
    global _SEGMENTOR, _LOAD_ERROR, _LOADED_MPP

    target_mpp = _pick_mpp(slide_um_per_pixel)
    if _SEGMENTOR is not None and not force_reload and _LOADED_MPP == target_mpp:
        return _SEGMENTOR
    _LOAD_ERROR = None

    try:
        from histoplus.helpers.segmentor import CellViTSegmentor
    except ImportError as e:
        _LOAD_ERROR = f"HistoPLUS not installed: {e}"
        logger.warning("histoplus not installed: %s", e)
        return None

    try:
        weights_dir = os.getenv("HISTOPLUS_WEIGHTS_DIR")
        weights_path: Path | None = None
        if weights_dir:
            candidate = Path(weights_dir)
            if candidate.exists():
                fname = "histoplus_cellvit_segmentor_40x.pt" if target_mpp <= 0.25 else "histoplus_cellvit_segmentor_20x.pt"
                wp = candidate / fname
                if wp.exists():
                    weights_path = wp

        if weights_path is not None:
            from histoplus.helpers.segmentor.cellvit import CellViTSegmentor as _CellViTSegmentor
            model_fn = _CellViTSegmentor._get_model_fn(target_mpp)
            _SEGMENTOR = CellViTSegmentor.from_weights_path(
                weights_path=str(weights_path),
                cell_type_mapping=model_fn.class_mapping,
                mpp=target_mpp,
                segmentor_name=model_fn.name,
                mean=model_fn.mean,
                std=model_fn.std,
                mixed_precision=False,
                output_layers=model_fn.output_layers,
                train_image_size=model_fn.train_image_size,
                inference_image_size=_INFERENCE_IMAGE_SIZE,
            )
            logger.info("HistoPLUS loaded from local weights: %s (mpp=%.2f)", weights_path, target_mpp)
        else:
            _SEGMENTOR = CellViTSegmentor.from_histoplus(
                mpp=target_mpp,
                mixed_precision=False,
                inference_image_size=_INFERENCE_IMAGE_SIZE,
            )
        if hasattr(_SEGMENTOR, "model"):
            _SEGMENTOR.model = _SEGMENTOR.model.cpu()
        _SEGMENTOR.model.eval()
        _LOADED_MPP = target_mpp
        logger.info("HistoPLUS segmentor ready (CPU, mpp=%.2f, size=%d)", target_mpp, _INFERENCE_IMAGE_SIZE)
    except Exception as e:
        _LOAD_ERROR = f"Failed to load HistoPLUS: {e}"
        logger.exception("Failed to load HistoPLUS: %s", e)
        _SEGMENTOR = None
        return None
    return _SEGMENTOR


def get_inference_image_size() -> int:
    return _INFERENCE_IMAGE_SIZE
