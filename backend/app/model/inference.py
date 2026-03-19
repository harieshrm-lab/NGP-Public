"""Tile-based inference: single RGB tile -> mask + cell list.

Hybrid approach:
 1. Classical CV (Otsu + distance transform + watershed) finds nuclei positions reliably.
 2. CellViT TP (type prediction) map assigns cell phenotypes to each detected nucleus.

This avoids the NP/HV map bias caused by the CPU xformers bypass.
"""

import logging
from typing import Any

import cv2
import numpy as np
import torch
from PIL import Image
from scipy.ndimage import label as scipy_label

logger = logging.getLogger(__name__)

INFERENCE_SIZE = 784
MIN_NUCLEUS_AREA = 5


def _detect_nuclei_classical(rgb: np.ndarray) -> list[tuple[int, int, int]]:
    """Detect nuclei centroids via classical CV on an RGB image.

    Returns list of (cx, cy, area) in pixel coordinates of the input image.
    """
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    _, binary = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    binary = cv2.morphologyEx(binary, cv2.MORPH_OPEN, kernel, iterations=1)
    binary = cv2.morphologyEx(binary, cv2.MORPH_CLOSE, kernel, iterations=1)

    dist = cv2.distanceTransform(binary, cv2.DIST_L2, 5)
    dist_norm = cv2.normalize(dist, None, 0, 1.0, cv2.NORM_MINMAX).astype(np.float32)

    sure_fg = (dist_norm > 0.2).astype(np.uint8)
    markers, n_markers = scipy_label(sure_fg)
    if n_markers == 0:
        return []

    markers = markers + 1
    markers[binary == 0] = 0
    markers_i32 = markers.astype(np.int32)
    binary_3ch = cv2.cvtColor(binary, cv2.COLOR_GRAY2BGR)
    cv2.watershed(binary_3ch, markers_i32)

    centroids = []
    for lid in range(2, n_markers + 2):
        mask = (markers_i32 == lid)
        area = int(np.sum(mask))
        if area < MIN_NUCLEUS_AREA:
            continue
        ys, xs = np.where(mask)
        cx = int(round(float(np.mean(xs))))
        cy = int(round(float(np.mean(ys))))
        centroids.append((cx, cy, area))

    return centroids


def run_inference_on_tile(image: Image.Image, slide_um_per_pixel: float | None = None) -> dict[str, Any]:
    """Run hybrid HistoPLUS inference on a single tile.

    1. Classical watershed finds nuclei centroids (robust, no NP bias).
    2. CellViT TP map assigns cell type to each nucleus.
    """
    from app.model.loader import get_segmentor, get_segmentor_load_error

    segmentor = get_segmentor(slide_um_per_pixel=slide_um_per_pixel)
    if segmentor is None:
        reason = get_segmentor_load_error() or "HistoPLUS segmentor not loaded"
        return {"cells": [], "mask": None, "error": reason}

    try:
        img = image.convert("RGB")
        img_784 = img.resize((INFERENCE_SIZE, INFERENCE_SIZE), Image.BILINEAR)
        rgb_arr = np.array(img_784)

        nuclei = _detect_nuclei_classical(rgb_arr)
        if not nuclei:
            return {"cells": [], "mask": None, "error": None}

        x_tensor = segmentor.transform(img_784).unsqueeze(0)
        with torch.no_grad():
            out = segmentor.forward(x_tensor)

        tp_map = out["tp"].cpu().numpy()[0]  # (784, 784) cell type per pixel
        np_map = out["np"].cpu().numpy()[0]  # (784, 784) nuclei probability
        class_mapping = getattr(segmentor, "class_mapping", {})

        cells = []
        for cx, cy, area in nuclei:
            cx_c = max(0, min(INFERENCE_SIZE - 1, cx))
            cy_c = max(0, min(INFERENCE_SIZE - 1, cy))

            r = max(2, int(round((area / 3.14159) ** 0.5)))
            y_lo = max(0, cy_c - r)
            y_hi = min(INFERENCE_SIZE, cy_c + r + 1)
            x_lo = max(0, cx_c - r)
            x_hi = min(INFERENCE_SIZE, cx_c + r + 1)

            patch_tp = tp_map[y_lo:y_hi, x_lo:x_hi].flatten().astype(int)
            if len(patch_tp) > 0:
                counts = np.bincount(patch_tp, minlength=max(15, int(patch_tp.max()) + 1))
                counts[0] = 0
                dominant_type = int(np.argmax(counts))
            else:
                dominant_type = 0

            type_name = class_mapping.get(dominant_type, "unknown")
            conf = float(np_map[cy_c, cx_c]) if np_map[cy_c, cx_c] > 0 else 0.5

            cells.append({
                "x": cx,
                "y": cy,
                "type": type_name,
                "confidence": round(max(0.0, min(1.0, conf)), 4),
            })

        return {"cells": cells, "mask": None, "error": None}
    except Exception as e:
        logger.exception("Tile inference failed: %s", e)
        return {"cells": [], "mask": None, "error": str(e)}
