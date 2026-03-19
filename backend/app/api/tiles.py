"""IIIF Image API 3.0 and tile serving."""

import re
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy import select

from app.config import settings
from app.database import async_session
from app.models import Slide
from app.services.tile_engine import TileEngine

router = APIRouter(tags=["tiles"])
tile_engine = TileEngine(settings.slide_storage_path)


def get_base_url(request: Request) -> str:
    """Get base URL for IIIF (without trailing slash). Use X-Forwarded-Host when behind proxy."""
    forwarded_host = request.headers.get("x-forwarded-host")
    forwarded_proto = request.headers.get("x-forwarded-proto", "http")
    if forwarded_host:
        return f"{forwarded_proto}://{forwarded_host}".rstrip("/")
    return str(request.base_url).rstrip("/")


async def get_slide_by_id(slide_id: str) -> Slide | None:
    """Get slide by UUID or user-facing slide_id."""
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
            slide = result.scalar_one_or_none()
    return slide


@router.get("/iiif/{slide_id}/info.json")
async def iiif_info(slide_id: str, request: Request):
    """IIIF Image API 3.0 info.json."""
    slide = await get_slide_by_id(slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Slide file not found")

    info = tile_engine.get_slide_info(str(file_path))
    base_url = get_base_url(request)
    return JSONResponse(
        tile_engine.get_iiif_info(
            slide_id=slide.id,
            width=info["width"],
            height=info["height"],
            max_level=info["max_level"],
            base_url=base_url,
        )
    )


@router.get("/api/tiles/{slide_id}/{level}/{col}_{row}.jpeg")
async def get_tile(slide_id: str, level: int, col: int, row: int):
    """Custom tile endpoint - returns JPEG tile."""
    slide = await get_slide_by_id(slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Slide file not found")

    max_level = slide.max_zoom_level
    if max_level is None:
        info = tile_engine.get_slide_info(str(file_path))
        max_level = info["max_level"]

    tile_bytes = tile_engine.get_tile(
        file_path=str(file_path),
        slide_id=slide.id,
        level=level,
        col=col,
        row=row,
        max_level=max_level,
    )
    if tile_bytes is None:
        raise HTTPException(status_code=404, detail="Tile out of bounds")

    return Response(
        content=tile_bytes,
        media_type="image/jpeg",
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "Vary": "Accept",
        },
    )


# IIIF Image API 3.0 request: /iiif/{id}/{region}/{size}/{rotation}/{quality}.{format}
_IIIF_PATH_RE = re.compile(
    r"^(?P<region>full|\d+,\d+,\d+,\d+|pct:[\d.]+,[\d.]+,[\d.]+,[\d.]+)/"
    r"(?P<size>max|full|\d+,|\d+,\d+|\d+,\d+!)/"
    r"(?P<rotation>\d+)/"
    r"(?P<quality>default|color|gray|bitonal)\.(?P<format>jpg|jpeg|png)$",
    re.IGNORECASE,
)


@router.get("/iiif/{slide_id}/{iiif_path:path}")
async def iiif_request(slide_id: str, iiif_path: str, request: Request):
    """IIIF Image API 3.0 request handler."""
    slide = await get_slide_by_id(slide_id)
    if not slide or not slide.file_path:
        raise HTTPException(status_code=404, detail="Slide not found")

    file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Slide file not found")

    info = tile_engine.get_slide_info(str(file_path))
    width = info["width"]
    height = info["height"]
    max_level = info["max_level"]

    # Parse IIIF path
    match = _IIIF_PATH_RE.match(iiif_path)
    if not match:
        raise HTTPException(status_code=400, detail="Invalid IIIF request format")

    region = match.group("region")
    size = match.group("size")
    format = match.group("format").lower()

    # Parse region
    if region == "full":
        x, y, w, h = 0, 0, width, height
    else:
        parts = region.split(",")
        if len(parts) == 4:
            x, y, w, h = int(parts[0]), int(parts[1]), int(parts[2]), int(parts[3])
        else:
            raise HTTPException(status_code=400, detail="Unsupported region format")

    # Clamp to image bounds
    x = max(0, min(x, width - 1))
    y = max(0, min(y, height - 1))
    w = min(w, width - x)
    h = min(h, height - y)
    if w <= 0 or h <= 0:
        raise HTTPException(status_code=404, detail="Region out of bounds")

    # Parse size
    if size in ("max", "full"):
        out_w, out_h = w, h
    elif size.endswith(","):
        out_w = int(size.rstrip(","))
        out_h = int(h * out_w / w) if w > 0 else 0
    elif "," in size:
        parts = size.split(",")
        out_w = int(parts[0])
        out_h = int(parts[1]) if len(parts) > 1 and parts[1] else int(h * out_w / w) if w > 0 else 0
    else:
        raise HTTPException(status_code=400, detail="Unsupported size format")

    out_w = max(1, out_w)
    out_h = max(1, out_h)

    # Map to our tile cache: compute level from scale
    scale = w / out_w if out_w > 0 else 1
    import math

    level = max(
        0,
        min(max_level, int(max_level - math.log2(scale)) if scale > 0 else max_level),
    )

    # For a single tile request (256x256), we can use get_tile directly
    # For arbitrary region/size we need to use pyvips to extract and scale
    tile_size = 256
    col = x // tile_size
    row = y // tile_size

    # If the request matches a single tile (256x256 region, 256x256 or smaller output)
    if w <= tile_size and h <= tile_size and out_w <= tile_size and out_h <= tile_size:
        tile_bytes = tile_engine.get_tile(
            str(file_path), slide.id, level, col, row, max_level
        )
        if tile_bytes:
            # Crop if needed
            if w < tile_size or h < tile_size:
                import pyvips

                img = pyvips.Image.new_from_buffer(tile_bytes, "")
                crop_x = x - col * tile_size
                crop_y = y - row * tile_size
                img = img.crop(crop_x, crop_y, w, h)
                if out_w != w or out_h != h:
                    img = img.resize(out_w / w, vscale=out_h / h)
                tile_bytes = img.jpegsave_buffer(Q=82)
            return Response(
                content=tile_bytes,
                media_type="image/jpeg",
                headers={"Cache-Control": "public, max-age=31536000, immutable"},
            )

    # Use pyvips for arbitrary region/size
    import pyvips

    image = pyvips.Image.new_from_file(str(file_path), access="sequential")
    tile = image.crop(x, y, w, h)
    if tile.bands == 4:
        tile = tile.flatten(background=[255, 255, 255])
    if out_w != w or out_h != h:
        tile = tile.resize(out_w / w, vscale=out_h / h)
    jpeg_bytes = tile.jpegsave_buffer(Q=82)
    return Response(
        content=jpeg_bytes,
        media_type="image/jpeg",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )
