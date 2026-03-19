"""Image utilities for tile inference."""

import base64
import io
from PIL import Image


def decode_tile_from_base64(b64: str) -> Image.Image | None:
    """Decode a base64-encoded image to PIL Image. Returns None on failure."""
    try:
        raw = base64.b64decode(b64, validate=True)
        return Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception:
        return None


def decode_tile_from_bytes(data: bytes) -> Image.Image | None:
    """Decode raw image bytes to PIL Image. Returns None on failure."""
    try:
        return Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        return None
