"""QuPath-style wand tool: stain-aware region growing in optical density space."""

from collections import deque
from pathlib import Path

import numpy as np
import pyvips
from scipy.ndimage import gaussian_filter, sobel
from shapely.geometry import Polygon

# Optical density: natural log, eps = 1/255
EPS = 1.0 / 255.0

# Ruifrok & Johnston stain matrix (columns: H, E, DAB absorption vectors)
# OD = M @ c  =>  c = inv(M) @ OD
STAIN_MATRIX = np.array(
    [
        [0.65, 0.07, 0.27],  # R row
        [0.70, 0.99, 0.57],  # G row
        [0.29, 0.11, 0.78],  # B row
    ],
    dtype=np.float64,
)
STAIN_MATRIX_INV = np.linalg.inv(STAIN_MATRIX)

# Gradient stop: G(p) <= mu_G + k * sigma_G, k fixed
GRADIENT_K = 1.5

# Crop sizes (deterministic)
CROP_SIZE = 1024
CROP_SIZE_LARGE = 1536
EDGE_MARGIN = 256  # If seed within this of edge, use large crop

# Gaussian blur before region growing
GAUSSIAN_SIGMA = 1.5

# Douglas-Peucker simplification tolerance (pixels)
SIMPLIFY_TOLERANCE = 2.0

# 8-connectivity neighbors
NEIGHBORS = [
    (-1, -1), (-1, 0), (-1, 1),
    (0, -1),           (0, 1),
    (1, -1),  (1, 0),  (1, 1),
]


def _rgb_to_od(rgb: np.ndarray) -> np.ndarray:
    """Convert RGB to optical density using natural log."""
    rgb_float = np.clip(rgb.astype(np.float64) / 255.0, 0, 1)
    od = -np.log(np.clip(rgb_float + EPS, EPS, 1))
    return od


def _od_to_stain_channels(od: np.ndarray) -> np.ndarray:
    """Deconvolve OD into Hematoxylin, Eosin, DAB using Ruifrok matrix."""
    # od shape: (H, W, 3), OD per pixel is (3,)
    # c = inv(M) @ OD  =>  c.T = OD @ inv(M).T
    shape = od.shape
    od_flat = od.reshape(-1, 3)
    stain_flat = od_flat @ STAIN_MATRIX_INV.T
    stain_flat = np.clip(stain_flat, 0, None)
    return stain_flat.reshape(shape[0], shape[1], 3)


def _get_intensity_channel(
    rgb: np.ndarray,
    stain: str,
    channel: str,
) -> np.ndarray:
    """
    Get intensity for region growing.
    - channel 'hematoxylin' | 'eosin' | 'mean_od'
    - Uses OD space with natural log
    - For H&E: stain deconvolution, then selected channel
    - For non-H&E: mean OD across RGB
    """
    od = _rgb_to_od(rgb)

    if channel == "mean_od":
        return np.mean(od, axis=2).astype(np.float64)

    if _is_he_stain(stain):
        hed = _od_to_stain_channels(od)
        if channel == "hematoxylin":
            return hed[:, :, 0].astype(np.float64)
        if channel == "eosin":
            return hed[:, :, 1].astype(np.float64)

    return np.mean(od, axis=2).astype(np.float64)


def _is_he_stain(stain: str) -> bool:
    """Detect if slide is H&E stained."""
    s = (stain or "").lower().strip()
    return "he" in s or "h&e" in s or "hematoxylin" in s or "eosin" in s


def _extract_crop(file_path: Path, x: int, y: int, width: int, height: int) -> np.ndarray:
    """Extract RGB crop from slide using pyvips."""
    img = pyvips.Image.new_from_file(str(file_path), access="sequential")
    # Bounds check
    left = max(0, min(x, img.width - 1))
    top = max(0, min(y, img.height - 1))
    w = min(width, img.width - left)
    h = min(height, img.height - top)
    if w <= 0 or h <= 0:
        raise ValueError("Crop region out of bounds")
    region = img.crop(left, top, w, h)
    if region.bands == 4:
        region = region.flatten(background=[255, 255, 255])
    data = np.ndarray(
        buffer=region.write_to_memory(),
        dtype=np.uint8,
        shape=[region.height, region.width, region.bands],
    )
    return data


def _get_crop_params(x: int, y: int, slide_width: int, slide_height: int) -> tuple[int, int, int, int, int, int]:
    """
    Deterministic crop: 1024x1024 or 1536x1536 if seed near edge.
    Returns (left, top, width, height, seed_local_x, seed_local_y).
    """
    size = CROP_SIZE
    if (
        x < EDGE_MARGIN
        or y < EDGE_MARGIN
        or x >= slide_width - EDGE_MARGIN
        or y >= slide_height - EDGE_MARGIN
    ):
        size = CROP_SIZE_LARGE

    half = size // 2
    left = max(0, x - half)
    top = max(0, y - half)
    # Clamp to slide bounds
    width = min(size, slide_width - left)
    height = min(size, slide_height - top)
    left = max(0, min(left, slide_width - width))
    top = max(0, min(top, slide_height - height))

    seed_local_x = x - left
    seed_local_y = y - top

    return left, top, width, height, seed_local_x, seed_local_y


def _region_grow(
    intensity: np.ndarray,
    gradient_mag: np.ndarray,
    seed_y: int,
    seed_x: int,
    tau: float,
    gradient_threshold: float,
) -> np.ndarray:
    """
    Seeded region growing: |I(p) - mean_region| <= tau.
    Stop at edges: G(p) > gradient_threshold.
    """
    h, w = intensity.shape
    mask = np.zeros((h, w), dtype=bool)
    queue: deque[tuple[int, int]] = deque()

    seed_val = float(intensity[seed_y, seed_x])
    if gradient_mag[seed_y, seed_x] > gradient_threshold:
        return mask

    mask[seed_y, seed_x] = True
    queue.append((seed_y, seed_x))
    mean_val = seed_val
    n = 1

    while queue:
        cy, cx = queue.popleft()
        for dy, dx in NEIGHBORS:
            ny, nx = cy + dy, cx + dx
            if ny < 0 or ny >= h or nx < 0 or nx >= w:
                continue
            if mask[ny, nx]:
                continue
            if gradient_mag[ny, nx] > gradient_threshold:
                continue
            p_val = intensity[ny, nx]
            if abs(p_val - mean_val) <= tau:
                mask[ny, nx] = True
                mean_val = (mean_val * n + p_val) / (n + 1)
                n += 1
                queue.append((ny, nx))

    return mask


def _mask_to_polygon(mask: np.ndarray) -> list[tuple[float, float]]:
    """Extract contour from mask, simplify with Douglas-Peucker, return coordinates."""
    from skimage.measure import find_contours

    contours = find_contours(mask.astype(np.float64), level=0.5)
    if not contours:
        return []

    # find_contours returns (row, col) = (y, x); swap to (x, y) for Polygon
    def contour_area(c: np.ndarray) -> float:
        pts = [(c[i, 1], c[i, 0]) for i in range(len(c))]
        return Polygon(pts).area if len(pts) >= 3 else 0

    largest = max(contours, key=contour_area)
    # Convert (row, col) to (x, y)
    pts_xy = [(float(largest[i, 1]), float(largest[i, 0])) for i in range(len(largest))]
    if len(pts_xy) < 3:
        return []

    poly = Polygon(pts_xy)
    if poly.is_empty or not poly.is_valid:
        return []
    simplified = poly.simplify(SIMPLIFY_TOLERANCE, preserve_topology=True)
    if simplified.is_empty:
        return []

    # Get exterior coordinates, ensure closed
    if hasattr(simplified.exterior, "coords"):
        coords = list(simplified.exterior.coords)
    else:
        coords = list(simplified.exterior.coords)
    if len(coords) < 3:
        return []

    # Close polygon if not closed
    if coords[0] != coords[-1]:
        coords.append(coords[0])
    return [(float(x), float(y)) for x, y in coords]


def wand_segment(
    file_path: Path,
    x: int,
    y: int,
    stain: str,
    tau: float = 0.12,
    channel: str | None = None,
    slide_width: int = 100000,
    slide_height: int = 100000,
) -> list[tuple[float, float]]:
    """
    QuPath-style wand: region growing in OD space with single parameter τ.

    Returns polygon coordinates in level-0 pixel space.
    """
    left, top, width, height, seed_x, seed_y = _get_crop_params(x, y, slide_width, slide_height)

    rgb = _extract_crop(file_path, left, top, width, height)
    if rgb.size == 0:
        return []

    # Resolve channel
    if channel is None:
        channel = "hematoxylin" if _is_he_stain(stain) else "mean_od"

    intensity = _get_intensity_channel(rgb, stain, channel)
    intensity = gaussian_filter(intensity, sigma=GAUSSIAN_SIGMA)

    # Gradient: G(p) <= mu_G + k*sigma_G
    gx = sobel(intensity, axis=1)
    gy = sobel(intensity, axis=0)
    gradient_mag = np.hypot(gx, gy)
    mu_g = float(np.mean(gradient_mag))
    sigma_g = float(np.std(gradient_mag))
    if sigma_g < 1e-10:
        sigma_g = 1e-10
    gradient_threshold = mu_g + GRADIENT_K * sigma_g

    mask = _region_grow(intensity, gradient_mag, seed_y, seed_x, tau, gradient_threshold)
    coords = _mask_to_polygon(mask)
    if not coords:
        return []

    # Transform to level-0
    return [(px + left, py + top) for px, py in coords]
