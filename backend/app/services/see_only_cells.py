"""See Only Cells: stain-based extraction of hematoxylin (blue) only; eosin and background removed."""

import logging
from pathlib import Path
from typing import Sequence

import numpy as np
import pyvips
from PIL import Image, ImageDraw

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Stain separation (image analysis approach)
# ---------------------------------------------------------------------------

def _rgb_to_od(r: np.ndarray, g: np.ndarray, b: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """RGB to optical density (Beer–Lambert). OD = -log10(I/I0), avoid log(0)."""
    eps = 1.0
    r = np.maximum(r.astype(float), eps)
    g = np.maximum(g.astype(float), eps)
    b = np.maximum(b.astype(float), eps)
    od_r = -np.log10(r / 255.0)
    od_g = -np.log10(g / 255.0)
    od_b = -np.log10(b / 255.0)
    return od_r, od_g, od_b


def _hematoxylin_channel(r: np.ndarray, g: np.ndarray, b: np.ndarray) -> np.ndarray:
    """
    Extract hematoxylin (blue/purple nuclear stain) signal.
    Uses OD space and a fixed H&E-like direction: hematoxylin absorbs more in red,
    so in OD space H is approximated by a combination that peaks for blue/purple stain.
    Ruifrok-style: H ≈ 0.65*OD_r + 0.70*OD_g + 0.29*OD_b (normalized).
    We use a simplified variant that emphasizes (B - R) in OD and suppresses eosin.
    """
    od_r, od_g, od_b = _rgb_to_od(r, g, b)
    # Hematoxylin in OD: typically positive in all channels, with specific ratio.
    # Standard matrix row for H (Ruifrok): [0.65, 0.70, 0.29] -> more weight on R,G absorption.
    # So H_intensity proportional to 0.65*od_r + 0.70*od_g + 0.29*od_b (stain amount).
    H_od = 0.65 * od_r + 0.70 * od_g + 0.29 * od_b
    # Eosin (pink) has different ratio: suppress it. E often ~ [0.07, 0.99, 0.11].
    # Subtract a bit of eosin direction to reduce pink bleed.
    E_od = 0.07 * od_r + 0.99 * od_g + 0.11 * od_b
    H_od = np.maximum(H_od - 0.3 * E_od, 0.0)
    # Normalize to 0–255 range (percentile clip to handle outliers)
    h_min, h_max = np.percentile(H_od, (1, 99))
    if h_max <= h_min:
        h_max = h_min + 1e-6
    H_norm = (H_od - h_min) / (h_max - h_min)
    return np.clip(H_norm * 255.0, 0, 255).astype(np.float64)


def _eosin_mask(r: np.ndarray, g: np.ndarray, b: np.ndarray) -> np.ndarray:
    """True where eosin (pink/red) dominates; used to zero out H in those pixels."""
    return (r > 120) & (r >= g) & (r >= b) & (r > b + 25)


def _background_mask(r: np.ndarray, g: np.ndarray, b: np.ndarray, lum_thresh: float = 0.92) -> np.ndarray:
    """True for white/empty background."""
    L = (0.299 * r + 0.587 * g + 0.114 * b).astype(float) / 255.0
    return L >= lum_thresh


def _see_just_blue(
    r: np.ndarray,
    g: np.ndarray,
    b: np.ndarray,
    normalize_bg_scale: float,
    cells_only_percentile: float = 58.0,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Extract hematoxylin only, then keep only cells (nuclei / strong stain); remove stroma (light blue).
    - Hematoxylin from OD-based separation; eosin and background zeroed.
    - Nuclei vs stroma: keep only pixels above stain-intensity percentile (nuclei = dense; stroma = light).
    - cells_only_percentile: 0 = keep all blue, 100 = keep only strongest (default 58 = keep top ~42%).
    """
    H = _hematoxylin_channel(r, g, b).copy()
    lum_thresh = 0.88 + 0.12 * (1 - normalize_bg_scale / 100.0)
    bg = _background_mask(r, g, b, lum_thresh=lum_thresh)
    eosin = _eosin_mask(r, g, b)
    H[bg] = 0
    H[eosin] = 0
    # Cells vs stroma: keep only pixels above percentile (strong stain = nuclei; below = stroma → white)
    if cells_only_percentile > 0 and np.any(H > 0):
        stained = H > 0
        pct = min(95, max(5, float(cells_only_percentile)))
        thresh = np.percentile(H[stained], pct)
        H[H < thresh] = 0
    # Display: blue on white
    k = 1.0
    R_out = np.clip(255 - k * H, 0, 255).astype(np.uint8)
    G_out = np.clip(255 - 0.85 * k * H, 0, 255).astype(np.uint8)
    B_out = np.full_like(R_out, 255, dtype=np.uint8)
    return R_out, G_out, B_out


def get_region_png(
    file_path: str | Path,
    x: int,
    y: int,
    w: int,
    h: int,
    out_w: int,
    out_h: int,
) -> bytes:
    """Return PNG bytes of the slide region (no filters). Used for Download Slide."""
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Slide file not found: {path}")
    image = pyvips.Image.new_from_file(str(path), access="sequential")
    x = max(0, min(x, image.width - 1))
    y = max(0, min(y, image.height - 1))
    w = max(1, min(w, image.width - x))
    h = max(1, min(h, image.height - y))
    tile = image.crop(x, y, w, h)
    if tile.bands == 4:
        tile = tile.flatten(background=[255, 255, 255])
    if out_w != w or out_h != h:
        tile = tile.resize(out_w / w, vscale=out_h / h)
    return tile.pngsave_buffer()


def _build_annotation_mask_scaled(
    polygons: Sequence[Sequence[Sequence[float]]],
    crop_x: int,
    crop_y: int,
    crop_w: int,
    crop_h: int,
    out_w: int,
    out_h: int,
) -> np.ndarray:
    """Binary mask (out_h, out_w): 1 inside any polygon. Polygon coords in image space. Accepts [x,y] or [x,y,z]."""
    mask_im = Image.new("L", (out_w, out_h), 0)
    draw = ImageDraw.Draw(mask_im)
    for ring in polygons:
        if not ring or len(ring) < 3:
            continue
        try:
            crop_ring = []
            for pt in ring:
                px = float(pt[0]) if len(pt) >= 1 else 0.0
                py = float(pt[1]) if len(pt) >= 2 else 0.0
                x_out = (px - crop_x) / crop_w * out_w
                y_out = (py - crop_y) / crop_h * out_h
                crop_ring.append((x_out, y_out))
            if len(crop_ring) < 3:
                continue
            draw.polygon(crop_ring, fill=1)
        except (IndexError, TypeError, ValueError) as e:
            logger.warning("Skip invalid polygon point: %s", e)
            continue
    return np.array(mask_im, dtype=np.uint8)


def process_see_only_cells(
    file_path: str | Path,
    x: int,
    y: int,
    w: int,
    h: int,
    out_w: int,
    out_h: int,
    *,
    normalize_bg: bool = True,
    normalize_bg_scale: float = 70.0,
    pink_adjust: bool = True,
    pink_scale: float = 0.0,
    cells_only: float = 58.0,
    polygons: Sequence[Sequence[Sequence[float]]] | None = None,
) -> bytes:
    """
    Extract region (x,y,w,h) from slide, resize to (out_w, out_h), apply filters, return PNG bytes.
    If polygons (list of rings in image coords) is given, apply filters only inside those polygons;
    outside stays original. So filtered result appears only under the annotation(s).
    """
    path = Path(file_path)
    if not path.exists():
        raise FileNotFoundError(f"Slide file not found: {path}")

    image = pyvips.Image.new_from_file(str(path), access="sequential")
    x = max(0, min(x, image.width - 1))
    y = max(0, min(y, image.height - 1))
    w = max(1, min(w, image.width - x))
    h = max(1, min(h, image.height - y))

    tile = image.crop(x, y, w, h)
    if tile.bands == 4:
        tile = tile.flatten(background=[255, 255, 255])
    if out_w != w or out_h != h:
        tile = tile.resize(out_w / w, vscale=out_h / h)

    buf = tile.write_to_memory()
    arr = np.frombuffer(buf, dtype=np.uint8).reshape(out_h, out_w, 3)
    r, g, b = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2]
    original = arr.copy()

    if pink_adjust:
        norm_scale = normalize_bg_scale if normalize_bg else 70.0
        r, g, b = _see_just_blue(r, g, b, norm_scale, cells_only_percentile=cells_only)
    elif normalize_bg and normalize_bg_scale > 0:
        lum_thresh = 0.88 + 0.12 * (1 - normalize_bg_scale / 100.0)
        bg = _background_mask(r, g, b, lum_thresh=lum_thresh)
        r = np.where(bg, 255, r)
        g = np.where(bg, 255, g)
        b = np.where(bg, 255, b)

    if polygons:
        mask = _build_annotation_mask_scaled(polygons, x, y, w, h, out_w, out_h)
        mask_bool = mask.astype(bool)  # (out_h, out_w) to match r, g, b
        r = np.where(mask_bool, r, original[:, :, 0])
        g = np.where(mask_bool, g, original[:, :, 1])
        b = np.where(mask_bool, b, original[:, :, 2])

    out = np.stack([r, g, b], axis=2)
    out_img = pyvips.Image.new_from_memory(out.tobytes(), out_w, out_h, bands=3, format="uchar")
    return out_img.pngsave_buffer()
