"""HistoPLUS tile inference API: POST /infer_tile."""

import logging

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.services.tile_inference import infer_tile
from app.utils.image import decode_tile_from_base64, decode_tile_from_bytes

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api", tags=["histoplus"])


@router.post("/infer_tile")
async def infer_tile_endpoint(
    image: UploadFile | None = File(None, description="Tile image file (PNG/JPEG)"),
    image_b64: str | None = Form(None, description="Tile image as base64 string"),
    slide_id: str | None = Form(None),
    tile_x: int | None = Form(None),
    tile_y: int | None = Form(None),
    zoom: int | None = Form(None),
):
    """
    Run HistoPLUS cell segmentation on a single tile.

    Provide either `image` (file upload) or `image_b64` (base64).
    Optional metadata (slide_id, tile_x, tile_y, zoom) for caching.

    Returns: { "cells": [{"x", "y", "type", "confidence"}], "mask": base64 or null }
    """
    tile_image = None
    if image and image.filename:
        try:
            data = await image.read()
            tile_image = decode_tile_from_bytes(data)
        except Exception as e:
            logger.warning("Failed to read uploaded image: %s", e)
    if tile_image is None and image_b64:
        tile_image = decode_tile_from_base64(image_b64)
    if tile_image is None:
        raise HTTPException(
            status_code=400,
            detail="Provide either 'image' (file) or 'image_b64' (base64)",
        )

    result = infer_tile(
        tile_image,
        slide_id=slide_id,
        tile_x=tile_x,
        tile_y=tile_y,
        zoom=zoom,
        use_cache=bool(slide_id is not None and tile_x is not None and tile_y is not None and zoom is not None),
    )
    if result.get("error") and not result.get("cells"):
        raise HTTPException(status_code=500, detail=result["error"])
    return {
        "cells": result["cells"],
        "mask": result.get("mask"),
    }
