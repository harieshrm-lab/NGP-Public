"""Tile inference service: cache + async-friendly wrapper."""

import hashlib
import logging
from typing import Any

from PIL import Image

logger = logging.getLogger(__name__)

# In-memory cache: key -> result dict. Key = slide_id + tile_x + tile_y + zoom (or hash of tile).
_tile_cache: dict[str, dict[str, Any]] = {}
_CACHE_MAX = 500


def _cache_key(slide_id: str, tile_x: int, tile_y: int, zoom: int) -> str:
    return f"{slide_id}:{tile_x}:{tile_y}:{zoom}"


def infer_tile(
    image: Image.Image,
    slide_id: str | None = None,
    tile_x: int | None = None,
    tile_y: int | None = None,
    zoom: int | None = None,
    use_cache: bool = True,
) -> dict[str, Any]:
    """
    Run HistoPLUS on one tile. Optionally cache by (slide_id, tile_x, tile_y, zoom).
    """
    from app.model.inference import run_inference_on_tile

    key = None
    if use_cache and slide_id is not None and tile_x is not None and tile_y is not None and zoom is not None:
        key = _cache_key(slide_id, tile_x, tile_y, zoom)
        if key in _tile_cache:
            return _tile_cache[key]

    result = run_inference_on_tile(image)
    if key is not None and result.get("error") is None:
        if len(_tile_cache) >= _CACHE_MAX:
            # Evict oldest (simple: drop first)
            _tile_cache.pop(next(iter(_tile_cache)), None)
        _tile_cache[key] = result
    return result
