"""Tile engine: serves tiles directly from .jp2 files using libvips region decode."""

import math
from pathlib import Path

import pyvips

TILE_SIZE = 256
JPEG_QUALITY = 82


class TileEngine:
    """
    Serves tiles directly from .jp2 files using libvips region decode.
    No format conversion. Cached to disk after first request.
    """

    def __init__(self, cache_dir: str):
        self.cache_dir = Path(cache_dir) / "cache"
        self.cache_dir.mkdir(parents=True, exist_ok=True)

    def get_slide_info(self, file_path: str) -> dict:
        """Extract slide dimensions and calculate zoom levels."""
        image = pyvips.Image.new_from_file(file_path, access="sequential")
        width = image.width
        height = image.height
        max_level = max(0, math.ceil(math.log2(max(width, height) / TILE_SIZE)))

        # Try to extract resolution from metadata
        um_per_pixel = None
        try:
            xres = image.get("xres")  # pixels per mm
            if xres and xres > 0:
                um_per_pixel = 1000.0 / xres
        except Exception:
            pass

        return {
            "width": width,
            "height": height,
            "max_level": max_level,
            "um_per_pixel": um_per_pixel,
            "tile_size": TILE_SIZE,
            "format": "jp2",
        }

    def get_tile(
        self,
        file_path: str,
        slide_id: str,
        level: int,
        col: int,
        row: int,
        max_level: int,
    ) -> bytes | None:
        """
        Get a tile. Check cache first. Generate from .jp2 if not cached.
        Returns JPEG bytes or None if out of bounds.
        """
        # 1. Check cache
        cache_path = self.cache_dir / slide_id / str(level) / f"{col}_{row}.jpg"
        if cache_path.exists():
            return cache_path.read_bytes()

        # 2. Open image
        image = pyvips.Image.new_from_file(file_path, access="sequential")

        # 3. Calculate scale for this zoom level
        scale = 2 ** (max_level - level)
        if scale > 1:
            scaled_width = max(1, image.width // scale)
            scaled_height = max(1, image.height // scale)
            image = image.thumbnail_image(scaled_width, height=scaled_height)

        # 4. Check bounds
        x = col * TILE_SIZE
        y = row * TILE_SIZE
        if x >= image.width or y >= image.height:
            return None

        # 5. Extract tile
        w = min(TILE_SIZE, image.width - x)
        h = min(TILE_SIZE, image.height - y)
        tile = image.crop(x, y, w, h)

        # 6. Handle RGBA → RGB
        if tile.bands == 4:
            tile = tile.flatten(background=[255, 255, 255])

        # 7. Encode as JPEG
        jpeg_bytes = tile.jpegsave_buffer(Q=JPEG_QUALITY)

        # 8. Cache
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_bytes(jpeg_bytes)

        return jpeg_bytes

    def get_iiif_info(
        self,
        slide_id: str,
        width: int,
        height: int,
        max_level: int,
        base_url: str,
    ) -> dict:
        """Generate IIIF Image API 3.0 info.json response."""
        scale_factors = [2**i for i in range(max_level + 1)]
        return {
            "@context": "http://iiif.io/api/image/3/context.json",
            "id": f"{base_url}/iiif/{slide_id}",
            "type": "ImageService3",
            "protocol": "http://iiif.io/api/image",
            "profile": "level2",
            "width": width,
            "height": height,
            "maxWidth": width,
            "maxHeight": height,
            "tiles": [
                {
                    "width": TILE_SIZE,
                    "height": TILE_SIZE,
                    "scaleFactors": scale_factors,
                }
            ],
        }
