"""Hotspot detection: find most cellular regions in H&E slides."""

import json
from pathlib import Path

import numpy as np
import pyvips
from scipy.ndimage import label, uniform_filter


def detect_hotspots(slide_path: str | Path, top_n: int = 10) -> list[dict]:
    """
    Find the N most cellular regions in an H&E slide.
    Classical image processing — no GPU needed.
    """
    path = Path(slide_path)
    if not path.exists():
        return []

    image = pyvips.Image.new_from_file(str(path), access="sequential")
    scale = max(1, image.width // 2000)
    thumb = image.shrink(scale, scale)

    data = np.ndarray(
        buffer=thumb.write_to_memory(),
        dtype=np.uint8,
        shape=[thumb.height, thumb.width, thumb.bands],
    )
    if data.ndim == 3 and data.shape[2] == 4:
        data = data[:, :, :3]

    gray = np.mean(data, axis=2) if data.ndim == 3 else data
    tissue = gray < 220

    # Hematoxylin channel approximation (nuclei)
    if data.ndim == 3:
        hematoxylin = data[:, :, 2].astype(float) - data[:, :, 0].astype(float)
    else:
        hematoxylin = gray.astype(float)
    hematoxylin = np.clip(hematoxylin, 0, 255)
    hematoxylin[~tissue] = 0

    density = uniform_filter(hematoxylin, size=30)
    threshold = np.percentile(density[tissue], 95) if tissue.any() else 0
    hot = density > threshold
    labeled_arr, n = label(hot)

    regions = []
    for i in range(1, min(n + 1, top_n * 3)):
        coords = np.where(labeled_arr == i)
        if len(coords[0]) < 50:
            continue
        cy = int(np.mean(coords[0]) * scale)
        cx = int(np.mean(coords[1]) * scale)
        score = float(np.mean(density[labeled_arr == i]))
        regions.append({"x": cx, "y": cy, "score": score})

    regions.sort(key=lambda r: r["score"], reverse=True)
    return regions[:top_n]


def hotspots_to_json(regions: list[dict]) -> str:
    """Serialize hotspots for DB storage."""
    return json.dumps(regions)
