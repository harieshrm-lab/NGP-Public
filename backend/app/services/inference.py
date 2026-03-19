"""AI inference: Cellpose-SAM, tissue classifier, Watershed, Voronoi. Runs locally in Docker.

Voronoi and classical CV pipelines use parameter ranges suitable for histology;
WSIBM project (venv: cv2, numpy, torch) is used as range reference for Voronoi-style
centroid detection (e.g. voronoi-cv = OpenCV distance-transform + local maxima).
"""

import json
import os
from pathlib import Path

import numpy as np
import pyvips
from shapely.geometry import Point, Polygon, shape

# Cellpose optional - may not be installed
try:
    from cellpose import models as cellpose_models
    CELLPOSE_AVAILABLE = True
except ImportError:
    CELLPOSE_AVAILABLE = False

TILE_SIZE = 1024
MAX_DIM = 1024  # Downscale large regions for faster inference
MAX_DIM_CELLPOSE = 2048  # Prefer higher resolution for Cellpose-SAM nuclei


def extract_region(file_path: str, x: int, y: int, w: int, h: int) -> np.ndarray:
    """Extract RGB region from slide. Returns numpy array (H, W, 3) uint8."""
    img = pyvips.Image.new_from_file(file_path, access="sequential")
    region = img.crop(x, y, min(w, img.width - x), min(h, img.height - y))
    if region.bands == 4:
        region = region.flatten(background=[255, 255, 255])
    arr = np.ndarray(
        buffer=region.write_to_memory(),
        dtype=np.uint8,
        shape=[region.height, region.width, region.bands],
    )
    return arr


def extract_region_resized(
    file_path: str, x: int, y: int, w: int, h: int, max_dim: int | None = None
) -> tuple[np.ndarray, float]:
    """
    Extract region, resizing so max dimension is max_dim or MAX_DIM.
    Returns (array, scale) where scale = output_size / input_size.
    """
    arr = extract_region(file_path, x, y, w, h)
    h_in, w_in = arr.shape[:2]
    limit = max_dim if max_dim is not None else MAX_DIM
    scale = 1.0
    if max(h_in, w_in) > limit:
        scale = limit / max(h_in, w_in)
        new_w = max(1, int(w_in * scale))
        new_h = max(1, int(h_in * scale))
        try:
            import cv2
            arr = cv2.resize(arr, (new_w, new_h), interpolation=cv2.INTER_AREA)
        except ImportError:
            from scipy.ndimage import zoom
            arr = zoom(arr, (scale, scale, 1), order=1).astype(np.uint8)
    return arr, scale


def masks_to_geojson(masks: np.ndarray, offset_x: float = 0, offset_y: float = 0) -> dict:
    """Convert cellpose masks to GeoJSON FeatureCollection. Coordinates in slide pixel space."""
    try:
        import cv2
        use_cv2 = True
    except ImportError:
        use_cv2 = False

    features = []
    unique = np.unique(masks)
    unique = unique[unique > 0]

    for cell_id in unique:
        binary = (masks == cell_id).astype(np.uint8)
        if use_cv2:
            contours, _ = cv2.findContours(binary, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            for cnt in contours:
                if cv2.contourArea(cnt) < 10:
                    continue
                coords = [[float(pt[0][0]) + offset_x, float(pt[0][1]) + offset_y] for pt in cnt]
                coords.append(coords[0])
                features.append({
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [coords]},
                    "properties": {"label": "cell", "cell_id": int(cell_id)},
                })
        else:
            from skimage import measure
            contours = measure.find_contours(binary, 0.5)
            for cnt in contours:
                if len(cnt) < 3:
                    continue
                # cnt is (N, 2) with row, col order - convert to [x,y]
                coords = [[float(pt[1]) + offset_x, float(pt[0]) + offset_y] for pt in cnt]
                coords.append(coords[0])
                features.append({
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [coords]},
                    "properties": {"label": "cell", "cell_id": int(cell_id)},
                })

    return {"type": "FeatureCollection", "features": features}


def _prepare_cellpose_input(image: np.ndarray) -> tuple[np.ndarray, str]:
    """Prepare H&E histology image for Cellpose.

    Cellpose 'cyto' / 'nuclei' models expect bright objects on dark background.
    H&E slides have dark nuclei on light background, so we invert.
    Returns (prepared_image, method_note).
    """
    import cv2

    gray = cv2.cvtColor(image, cv2.COLOR_RGB2GRAY) if image.ndim == 3 else image
    inv = 255 - gray
    # CLAHE for contrast enhancement on H&E
    clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(inv)
    # Stack to 2-channel (Cellpose uses channels=[0,0] for grayscale)
    return enhanced, "inverted+CLAHE"


def run_cellpose_sam(
    image: np.ndarray,
    cell_diameter: float = 0,
    flow_threshold: float = 0.4,
    gpu: bool = False,
    model_type: str = "nuclei",
) -> np.ndarray:
    """Run Cellpose on image. Returns masks array.

    For H&E histology: use model_type='nuclei' with diameter=0 (auto-detect).
    """
    if not CELLPOSE_AVAILABLE:
        raise RuntimeError("Cellpose not installed. Add requirements-ai.txt to Dockerfile.")

    # Use 'nuclei' model which is best for nuclear segmentation on histology
    try:
        model = cellpose_models.Cellpose(model_type=model_type, gpu=gpu)
    except Exception:
        try:
            model = cellpose_models.CellposeModel(pretrained_model=model_type, gpu=gpu)
        except Exception:
            model = cellpose_models.CellposeModel(gpu=gpu)

    # diameter=0 means auto-detect size — critical for H&E where nuclei are small
    use_diameter = None if cell_diameter == 0 else cell_diameter

    try:
        res = model.eval(
            image,
            diameter=use_diameter,
            channels=[0, 0],
            flow_threshold=flow_threshold,
            cellprob_threshold=-2.0,
        )
    except TypeError:
        # Older API may not support cellprob_threshold
        try:
            res = model.eval(image, diameter=use_diameter, channels=[0, 0], flow_threshold=flow_threshold)
        except TypeError:
            res = model.eval(image, diameter=use_diameter, channels=[0, 0])

    masks = None
    if isinstance(res, (list, tuple)) and len(res) >= 1:
        masks_candidate = res[0]
        if isinstance(masks_candidate, list) or (
            hasattr(masks_candidate, "ndim") and masks_candidate.ndim == 3 and masks_candidate.shape[0] > 1
        ):
            masks = masks_candidate[0]
        else:
            masks = masks_candidate
    else:
        masks = res

    if masks is None:
        raise RuntimeError("Cellpose did not return masks")
    return np.asarray(masks)


def _get_bbox_from_geojson(geojson: dict) -> tuple[int, int, int, int] | None:
    """Extract (x, y, w, h) bounding box from GeoJSON geometry/feature.

    Handles Polygon, MultiPolygon, LineString by taking first ring/segment.
    Returns integer bbox or None on failure.
    """
    try:
        geom = geojson.get("geometry") if isinstance(geojson, dict) and geojson.get("type") == "Feature" else geojson
        if not geom or not isinstance(geom, dict):
            return None
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if gtype == "Polygon":
            # coords: [ [ [x,y], ... ], ... ]
            if not coords or not isinstance(coords, list):
                return None
            ring = coords[0] if len(coords) > 0 else None
        elif gtype == "MultiPolygon":
            # coords: [ [ [ [x,y],...] ], ... ]
            if not coords or not isinstance(coords, list):
                return None
            poly = coords[0] if len(coords) > 0 else None
            ring = poly[0] if poly and isinstance(poly, list) and len(poly) > 0 else None
        elif gtype == "LineString":
            ring = coords if isinstance(coords, list) else None
        else:
            return None

        if not ring or len(ring) < 2:
            return None
        # ensure numeric pairs and flatten
        xs = []
        ys = []
        for p in ring:
            if not (isinstance(p, (list, tuple)) and len(p) >= 2):
                continue
            try:
                x = float(p[0])
                y = float(p[1])
            except Exception:
                continue
            xs.append(x)
            ys.append(y)
        if not xs or not ys:
            return None
        x_min = int(min(xs))
        x_max = int(max(xs))
        y_min = int(min(ys))
        y_max = int(max(ys))
        w = max(1, x_max - x_min)
        h = max(1, y_max - y_min)
        return (x_min, y_min, w, h)
    except Exception:
        return None


def deconvolve_hed(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Ruifrok-style color deconvolution: separate Hematoxylin and DAB channels.

    RGB (H, W, 3) uint8 -> (H_channel, DAB_channel) float, same spatial shape.
    Reference: Ruifrok & Johnston, Anal Quant Cytol Histol 2001.
    """
    # Stain matrix columns: Hematoxylin, Eosin, DAB (OD vectors in RGB)
    # Standard Ruifrok values; normalize columns to unit norm
    stain_matrix = np.array(
        [
            [0.65, 0.07, 0.27],   # R
            [0.704, 0.99, 0.57],  # G
            [0.286, 0.11, 0.78],  # B
        ],
        dtype=np.float64,
    )
    norms = np.linalg.norm(stain_matrix, axis=0, keepdims=True)
    stain_matrix = stain_matrix / np.maximum(norms, 1e-10)
    inv_matrix = np.linalg.inv(stain_matrix)

    rgb = np.asarray(rgb, dtype=np.float64)
    # Avoid log(0): clip and add small epsilon
    rgb = np.clip(rgb, 1.0, None)
    od = -np.log(rgb / 255.0)

    original_shape = od.shape
    od_flat = od.reshape(-1, 3)
    c_flat = od_flat @ inv_matrix
    c = c_flat.reshape(original_shape)
    # c has shape (H, W, 3): H, E, DAB
    c = np.clip(c, 0, None)
    H_channel = c[:, :, 0]
    DAB_channel = c[:, :, 2]
    return H_channel, DAB_channel


def _filter_cells_inside_region(features: list, region_geojson: dict) -> list:
    """Keep only cells whose centroid is inside the region polygon."""
    try:
        geom = region_geojson.get("geometry") if region_geojson.get("type") == "Feature" else region_geojson
        if not geom:
            return features
        region = shape(geom)
        if not region.is_valid:
            region = region.buffer(0)
        filtered = []
        for f in features:
            g = f.get("geometry")
            if not g or g.get("type") != "Polygon":
                continue
            ring = (g.get("coordinates") or [[]])[0]
            if not ring:
                continue
            cx = sum(p[0] for p in ring) / len(ring)
            cy = sum(p[1] for p in ring) / len(ring)
            if region.contains(Point(cx, cy)):
                filtered.append(f)
        return filtered
    except Exception:
        return features


def run_inference_cellpose(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
) -> dict:
    """Run Cellpose on slide region with H&E-aware preprocessing pipeline.

    Pipeline:
    1. Extract region at high resolution (MAX_DIM_CELLPOSE = 2048)
    2. Invert + CLAHE (H&E has dark nuclei on light bg; Cellpose expects bright-on-dark)
    3. Run Cellpose 'nuclei' model with diameter=0 (auto-detect) and sensitive cellprob
    4. If 0 masks, retry with 'cyto' model and different flow thresholds
    5. Convert masks to GeoJSON, filter to annotation region

    Returns GeoJSON FeatureCollection + summary.
    """
    params = params or {}
    cell_diameter = float(params.get("cell_diameter", 0))  # 0 = auto-detect
    flow_threshold = float(params.get("flow_threshold", 0.4))
    gpu = os.environ.get("CELLPOSE_GPU", "0") == "1"

    img, scale = extract_region_resized(
        file_path, x, y, w, h, max_dim=MAX_DIM_CELLPOSE
    )

    # Preprocess: invert + CLAHE for H&E
    prepared, _note = _prepare_cellpose_input(img)

    # Strategy 1: 'nuclei' model with auto diameter on preprocessed image
    masks = run_cellpose_sam(
        prepared, cell_diameter=cell_diameter, flow_threshold=flow_threshold,
        gpu=gpu, model_type="nuclei",
    )

    # Strategy 2: if 0 masks, try on raw RGB with 'nuclei' model
    if np.max(masks) == 0:
        masks = run_cellpose_sam(
            img, cell_diameter=cell_diameter, flow_threshold=flow_threshold,
            gpu=gpu, model_type="nuclei",
        )

    # Strategy 3: try 'cyto' model (sometimes works better on certain stains)
    if np.max(masks) == 0:
        masks = run_cellpose_sam(
            prepared, cell_diameter=cell_diameter, flow_threshold=0.0,
            gpu=gpu, model_type="cyto",
        )

    # Strategy 4: try explicit small diameters on preprocessed (for small nuclei)
    if np.max(masks) == 0:
        for try_d in (10.0, 15.0, 20.0, 30.0):
            masks_retry = run_cellpose_sam(
                prepared, cell_diameter=try_d, flow_threshold=0.0,
                gpu=gpu, model_type="nuclei",
            )
            if np.max(masks_retry) > 0:
                masks = masks_retry
                break

    inv_scale = 1.0 / scale if scale > 0 else 1.0
    geojson = masks_to_geojson(masks, offset_x=0, offset_y=0)
    for f in geojson["features"]:
        coords = f["geometry"]["coordinates"][0]
        for c in coords:
            c[0] = x + c[0] * inv_scale
            c[1] = y + c[1] * inv_scale

    if region_geojson:
        geojson["features"] = _filter_cells_inside_region(geojson["features"], region_geojson)

    n_cells = len(geojson["features"])
    summary = {
        "total_objects": n_cells,
        "class_counts": {"cell": n_cells},
        "processing_time_ms": 0,
    }
    if n_cells == 0:
        summary["note"] = "No cells detected. The region may lack visible nuclei or the stain may not be compatible."
    return {"results": geojson, "summary": summary}


def run_watershed_count(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
) -> dict:
    """Simple watershed-based cell separation and counting.

    Returns GeoJSON FeatureCollection (polygons per watershed label) and summary.
    """
    params = params or {}
    min_area = float(params.get("min_area", 10))
    img, scale = extract_region_resized(file_path, x, y, w, h)
    try:
        import cv2
        import numpy as np
        from skimage import morphology, measure, feature, segmentation
    except Exception:
        raise RuntimeError("Required libraries for watershed (cv2, skimage) not available")

    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    blur = cv2.GaussianBlur(gray, (3, 3), 0)
    # Otsu threshold
    _, th = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # Distance transform
    dist = cv2.distanceTransform(255 - th, cv2.DIST_L2, 5)
    # Local maxima as markers (use peak_local_max)
    try:
        from skimage.feature import peak_local_max
        coords = peak_local_max(dist, indices=True, footprint=np.ones((3, 3)), labels=(255 - th) > 0)
        markers = np.zeros(dist.shape, dtype=np.int32)
        for i, c in enumerate(coords, start=1):
            markers[int(c[0]), int(c[1])] = i
    except Exception:
        # fallback: label connected components of thresholded distance map
        markers = measure.label(dist > 0)
    # watershed on inverted distance (use segmentation.watershed)
    labels = segmentation.watershed(-dist, markers, mask=(255 - th) > 0)

    # Convert labels to geojson polygons
    features = []
    unique = np.unique(labels)
    unique = unique[unique > 0]
    for label_id in unique:
        mask = (labels == label_id).astype("uint8")
        conts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for cnt in conts:
            if cv2.contourArea(cnt) < min_area:
                continue
            # convert coords back to slide pixel space using inv_scale
            inv_scale = 1.0 / scale if scale > 0 else 1.0
            coords = [[float(pt[0][0]) * inv_scale + x, float(pt[0][1]) * inv_scale + y] for pt in cnt]
            if len(coords) < 3:
                continue
            coords.append(coords[0])
            features.append(
                {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [coords]}, "properties": {"label": "cell", "method": "watershed", "id": int(label_id)}}
            )

    geojson = {"type": "FeatureCollection", "features": features}
    if region_geojson:
        geojson["features"] = _filter_cells_inside_region(geojson["features"], region_geojson)
    n_cells = len(geojson["features"])
    summary = {"total_objects": n_cells, "class_counts": {"cell": n_cells}, "processing_time_ms": 0}
    return {"results": geojson, "summary": summary}


def run_voronoi_count(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
) -> dict:
    """Voronoi-style centroid detection via Laplacian-of-Gaussian blobs (skimage).

    Parameter ranges can be tuned using WSIBM-style analysis as reference.
    Returns GeoJSON FeatureCollection (small circle polygons around centroids).
    """
    params = params or {}
    # Histology-friendly defaults; range reference: WSIBM project (cv2/numpy/torch venv)
    min_sigma = float(params.get("min_sigma", 1.2))
    max_sigma = float(params.get("max_sigma", 8.0))
    threshold = float(params.get("threshold", 0.03))
    dedup_px = float(params.get("dedup_px", 4.0))
    img, scale = extract_region_resized(file_path, x, y, w, h)
    try:
        import math
        import numpy as np
        from skimage.feature import blob_log
    except Exception:
        raise RuntimeError("Required libraries for blob detection (skimage) not available")

    gray = img.mean(axis=2).astype("float32")
    blobs = blob_log(gray, min_sigma=min_sigma, max_sigma=max_sigma, num_sigma=10, threshold=threshold)
    features = []
    inv_scale = 1.0 / scale if scale > 0 else 1.0
    seen: set[tuple[int, int]] = set()
    for i, b in enumerate(blobs):
        by, bx, br = float(b[0]), float(b[1]), float(b[2])
        cx = x + bx * inv_scale
        cy = y + by * inv_scale
        key = (int(cx / max(1, dedup_px)), int(cy / max(1, dedup_px)))
        if key in seen:
            continue
        seen.add(key)
        radius = max(2.0, br * 1.5) * inv_scale
        pts = []
        for t in range(12):
            ang = (t / 12.0) * 2 * math.pi
            pts.append([cx + math.cos(ang) * radius, cy + math.sin(ang) * radius])
        pts.append(pts[0])
        features.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [pts]}, "properties": {"label": "cell", "method": "voronoi", "id": i}})

    geojson = {"type": "FeatureCollection", "features": features}
    if region_geojson:
        geojson["features"] = _filter_cells_inside_region(geojson["features"], region_geojson)
    n_cells = len(geojson["features"])
    summary = {"total_objects": n_cells, "class_counts": {"cell": n_cells}, "processing_time_ms": 0}
    return {"results": geojson, "summary": summary}


def run_voronoi_cv(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
) -> dict:
    """Voronoi-style cell centroids using OpenCV + NumPy only (WSIBM venv-style pipeline).

    Uses distance transform + local maxima. No scikit-image dependency.
    Parameter ranges aligned with WSIBM project (cv2, numpy) for reference.
    """
    params = params or {}
    min_distance = int(params.get("min_distance", 5))
    min_radius_px = float(params.get("min_radius_px", 2.0))
    img, scale = extract_region_resized(file_path, x, y, w, h)
    try:
        import math
        import cv2
        import numpy as np
    except Exception:
        raise RuntimeError("Required libraries (cv2, numpy) not available")

    gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
    blur = cv2.GaussianBlur(gray, (5, 5), 0)
    _, th = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    dist = cv2.distanceTransform(th, cv2.DIST_L2, 5)
    # Local maxima: dilate and keep only points where dist == dilated value
    kernel = np.ones((min_distance * 2 + 1, min_distance * 2 + 1), dtype=np.uint8)
    dilated = cv2.dilate(dist, kernel)
    maxima_mask = (dist > 0) & (dist >= dilated - 1e-6)
    ys, xs = np.where(maxima_mask)
    inv_scale = 1.0 / scale if scale > 0 else 1.0
    features = []
    seen: set[tuple[int, int]] = set()
    for i, (py, px) in enumerate(zip(ys, xs)):
        r_local = max(min_radius_px, dist[py, px] * 0.8)
        cx = x + float(px) * inv_scale
        cy = y + float(py) * inv_scale
        key = (int(cx / max(1, min_distance)), int(cy / max(1, min_distance)))
        if key in seen:
            continue
        seen.add(key)
        radius = r_local * inv_scale
        pts = []
        for t in range(12):
            ang = (t / 12.0) * 2 * math.pi
            pts.append([cx + math.cos(ang) * radius, cy + math.sin(ang) * radius])
        pts.append(pts[0])
        features.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [pts]}, "properties": {"label": "cell", "method": "voronoi-cv", "id": i}})

    geojson = {"type": "FeatureCollection", "features": features}
    if region_geojson:
        geojson["features"] = _filter_cells_inside_region(geojson["features"], region_geojson)
    n_cells = len(geojson["features"])
    summary = {"total_objects": n_cells, "class_counts": {"cell": n_cells}, "processing_time_ms": 0}
    return {"results": geojson, "summary": summary}


def run_ki67(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
) -> dict:
    """Ki67 proliferation index: H-DAB deconvolution, nuclei watershed on H, classify by mean DAB.

    Returns GeoJSON FeatureCollection with properties.class = 'positive' | 'negative',
    and summary with total_objects, class_counts, ki67_index (0-100).
    """
    params = params or {}
    dab_threshold = float(params.get("dab_threshold", 0.2))
    min_area = float(params.get("min_area", 10))

    img, scale = extract_region_resized(file_path, x, y, w, h)
    H_chan, DAB_chan = deconvolve_hed(img)

    try:
        import cv2
        from skimage.feature import peak_local_max
        from skimage import segmentation
    except Exception:
        raise RuntimeError("Required libraries for Ki67 (cv2, skimage) not available")

    # Nuclei from hematoxylin: high H = nucleus. Use Otsu then pick the component with higher mean H
    # (nuclei have more hematoxylin than stroma/cytoplasm). Do NOT assume "nuclei = smaller component"
    # — in dense tissue nuclei can be the majority, which caused 0 cells when we flipped.
    H_u8 = np.clip(H_chan * 255.0 / (np.max(H_chan) + 1e-10), 0, 255).astype(np.uint8)
    _, th = cv2.threshold(H_u8, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    cand1 = (th > 0)
    cand2 = ~cand1
    mean1 = np.mean(H_chan[cand1]) if np.any(cand1) else 0.0
    mean2 = np.mean(H_chan[cand2]) if np.any(cand2) else 0.0
    nuclei_mask = (cand1.astype(np.uint8) if mean1 >= mean2 else cand2.astype(np.uint8))
    if np.sum(nuclei_mask) == 0:
        # No nuclei detected (e.g. empty or non-IHC image)
        geojson_empty = {"type": "FeatureCollection", "features": []}
        return {
            "results": geojson_empty,
            "summary": {
                "total_objects": 0,
                "class_counts": {"positive": 0, "negative": 0},
                "ki67_index": 0.0,
                "processing_time_ms": 0,
            },
        }
    def _run_watershed(nmask):
        dm = cv2.distanceTransform(nmask.astype(np.uint8), cv2.DIST_L2, 5)
        try:
            pm = peak_local_max(dm, indices=True, footprint=np.ones((3, 3)), labels=nmask > 0)
        except Exception:
            pm = np.array([]).reshape(0, 2)
        if pm.size == 0:
            return None, None, None
        mk = np.zeros(dm.shape, dtype=np.int32)
        for i, c in enumerate(pm, start=1):
            r, c_ = int(c[0]), int(c[1])
            if 0 <= r < mk.shape[0] and 0 <= c_ < mk.shape[1]:
                mk[r, c_] = i
        lab = segmentation.watershed(-dm, mk, mask=nmask > 0)
        return dm, mk, lab

    dist, markers, labels = None, None, None
    dist, markers, labels = _run_watershed(nuclei_mask)
    if labels is None:
        # Fallback: try inverted mask (other Otsu class) — handles wrong H convention or flat deconv
        nuclei_mask = 1 - nuclei_mask
        if np.sum(nuclei_mask) > 0:
            dist, markers, labels = _run_watershed(nuclei_mask)
    if labels is None:
        # Second fallback: use grayscale of image (no deconv) so we always get some nuclei on any tissue
        gray = cv2.cvtColor(img, cv2.COLOR_RGB2GRAY)
        _, thg = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        nuclei_mask = (thg > 0).astype(np.uint8)
        if np.sum(nuclei_mask) > 0:
            dist, markers, labels = _run_watershed(nuclei_mask)
    if labels is None:
        geojson_empty = {"type": "FeatureCollection", "features": []}
        return {
            "results": geojson_empty,
            "summary": {
                "total_objects": 0,
                "class_counts": {"positive": 0, "negative": 0},
                "ki67_index": 0.0,
                "processing_time_ms": 0,
            },
        }

    inv_scale = 1.0 / scale if scale > 0 else 1.0
    features = []
    unique = np.unique(labels)
    unique = unique[unique > 0]
    for label_id in unique:
        mask = (labels == label_id).astype(np.uint8)
        if cv2.countNonZero(mask) < min_area:
            continue
        mean_dab = float(np.mean(DAB_chan[labels == label_id]))
        cell_class = "positive" if mean_dab > dab_threshold else "negative"
        conts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for cnt in conts:
            if cv2.contourArea(cnt) < min_area:
                continue
            coords = [[float(pt[0][0]) * inv_scale + x, float(pt[0][1]) * inv_scale + y] for pt in cnt]
            if len(coords) < 3:
                continue
            coords.append(coords[0])
            features.append({
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [coords]},
                "properties": {"label": "cell", "class": cell_class},
            })

    geojson = {"type": "FeatureCollection", "features": features}
    if region_geojson:
        geojson["features"] = _filter_cells_inside_region(geojson["features"], region_geojson)
    n_total = len(geojson["features"])
    n_pos = sum(1 for f in geojson["features"] if f.get("properties", {}).get("class") == "positive")
    n_neg = n_total - n_pos
    ki67_index = round(100.0 * n_pos / n_total, 2) if n_total > 0 else 0.0
    summary = {
        "total_objects": n_total,
        "class_counts": {"positive": n_pos, "negative": n_neg},
        "ki67_index": ki67_index,
        "processing_time_ms": 0,
    }
    return {"results": geojson, "summary": summary}


def _is_tissue_tile(arr: np.ndarray, threshold: float = 0.08) -> bool:
    """Fast check: is this tile mostly tissue (not blank/white)?
    Returns True if tissue fraction exceeds threshold.
    """
    gray = np.mean(arr, axis=2) if arr.ndim == 3 else arr.astype(float)
    tissue_mask = gray < 220
    return float(np.sum(tissue_mask)) / max(1, tissue_mask.size) > threshold


def run_histoplus(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
) -> dict:
    """Run HistoPLUS (CellViT) on a slide region (WSI-safe)."""
    return run_histoplus_tiled(
        file_path=file_path,
        x=x,
        y=y,
        w=w,
        h=h,
        slide_um_per_pixel=None,
        params=params,
        region_geojson=region_geojson,
    )


def run_histoplus_tiled(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    slide_um_per_pixel: float | None = None,
    params: dict | None = None,
    region_geojson: dict | None = None,
    progress_cb: "Callable[[float], None] | None" = None,
    cancel_cb: "Callable[[], bool] | None" = None,
) -> dict:
    """Run HistoPLUS on a slide region by tiling. Speed-optimized.

    Key optimizations vs previous version:
    - Background tiles are SKIPPED (tissue fraction check)
    - Hard cap of 64 tiles max (larger tiles = faster, still accurate)
    - Edge-margin filtering removes border artifacts
    - Entire annotation region is tiled; max_tiles caps work per run.
    """
    import math
    import time as _time
    from collections.abc import Callable
    from PIL import Image
    from app.model.inference import run_inference_on_tile

    t0 = _time.monotonic()
    params = params or {}
    radius_slide_px = float(params.get("cell_radius_px", 5.0))
    dedup_dist_px = float(params.get("dedup_dist_px", max(6.0, radius_slide_px * 1.5)))
    max_tiles = int(params.get("max_tiles", 256))
    tissue_threshold = float(params.get("tissue_threshold", 0.08))
    edge_margin_frac = float(params.get("edge_margin_frac", 0.0))
    conf_threshold = float(params.get("confidence_threshold", 0.0))
    cluster_gap_px = float(params.get("cluster_gap_px", 40.0))
    cluster_min_cells = int(params.get("cluster_min_cells", 25))

    EMPTY = {
        "results": {"type": "FeatureCollection", "features": []},
        "summary": {"total_objects": 0, "class_counts": {}, "processing_time_ms": 0},
    }

    # No hard cap: process full region; max_tiles limits total tiles per run

    try:
        vimg = pyvips.Image.new_from_file(file_path, access="sequential")
    except Exception as e:
        return {**EMPTY, "summary": {**EMPTY["summary"], "error": str(e)}}

    x0, y0 = int(max(0, x)), int(max(0, y))
    x1, y1 = int(min(vimg.width, x0 + max(1, w))), int(min(vimg.height, y0 + max(1, h)))
    region_w = max(1, x1 - x0)
    region_h = max(1, y1 - y0)

    # Use large tiles (1024–2048) to minimize tile count; each tile is resized to 784 for model input.
    tile_src = 1024
    if region_w <= 2048 and region_h <= 2048:
        tile_src = max(region_w, region_h)
    overlap = int(max(32, min(128, tile_src * 0.08)))
    step = max(128, tile_src - overlap)

    tiles = []
    for ty in range(y0, y0 + region_h, step):
        for tx in range(x0, x0 + region_w, step):
            tw = min(tile_src, (x0 + region_w) - tx)
            th = min(tile_src, (y0 + region_h) - ty)
            if tw < 64 or th < 64:
                continue
            tiles.append((tx, ty, tw, th))
            if len(tiles) >= max_tiles:
                break
        if len(tiles) >= max_tiles:
            break

    if not tiles:
        return EMPTY

    bucket = max(4.0, dedup_dist_px)
    buckets: dict[tuple[int, int], list[dict]] = {}

    def _is_dup(px: float, py: float) -> dict | None:
        bx = int(px // bucket)
        by = int(py // bucket)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for item in buckets.get((bx + dx, by + dy), []):
                    if (item["x"] - px) ** 2 + (item["y"] - py) ** 2 <= dedup_dist_px ** 2:
                        return item
        return None

    total = len(tiles)
    cell_points: list[dict] = []
    skipped = 0
    edge_margin_px = int(784 * edge_margin_frac)

    for i, (tx, ty, tw, th) in enumerate(tiles):
        if cancel_cb and cancel_cb():
            return {**EMPTY, "summary": {**EMPTY["summary"], "error": "cancelled by user"}}

        try:
            tile = vimg.crop(tx, ty, tw, th)
            if tile.bands == 4:
                tile = tile.flatten(background=[255, 255, 255])
            arr = np.ndarray(buffer=tile.write_to_memory(), dtype=np.uint8, shape=[tile.height, tile.width, tile.bands])
        except Exception:
            skipped += 1
            continue

        if not _is_tissue_tile(arr, tissue_threshold):
            skipped += 1
            if progress_cb:
                try:
                    progress_cb((i + 1) / total)
                except Exception:
                    pass
            continue

        out = run_inference_on_tile(Image.fromarray(arr), slide_um_per_pixel)
        if out.get("error"):
            return {**EMPTY, "summary": {**EMPTY["summary"], "error": out["error"]}}

        for c in out.get("cells") or []:
            cx_raw = float(c.get("x", 0))
            cy_raw = float(c.get("y", 0))
            if edge_margin_px > 0 and (cx_raw < edge_margin_px or cy_raw < edge_margin_px or cx_raw > 784 - edge_margin_px or cy_raw > 784 - edge_margin_px):
                continue
            conf = float(c.get("confidence", 1.0))
            if conf < conf_threshold:
                continue
            cell_type = str(c.get("type") or "unknown")
            gx = float(tx) + cx_raw * (float(tw) / 784.0)
            gy = float(ty) + cy_raw * (float(th) / 784.0)
            existing = _is_dup(gx, gy)
            if existing is not None:
                if conf > existing.get("confidence", 0.0):
                    existing.update({"x": gx, "y": gy, "type": cell_type, "confidence": conf})
                continue
            item = {"x": gx, "y": gy, "type": cell_type, "confidence": conf}
            cell_points.append(item)
            bk = (int(gx // bucket), int(gy // bucket))
            buckets.setdefault(bk, []).append(item)

        if progress_cb:
            try:
                progress_cb((i + 1) / total)
            except Exception:
                pass

    features = []
    for pt in cell_points:
        gx, gy = float(pt["x"]), float(pt["y"])
        cell_type = str(pt.get("type", "unknown"))
        conf = float(pt.get("confidence", 1.0))
        pts = []
        for t in range(12):
            ang = (t / 12.0) * 2 * math.pi
            pts.append([gx + math.cos(ang) * radius_slide_px, gy + math.sin(ang) * radius_slide_px])
        pts.append(pts[0])
        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [pts]},
            "properties": {"label": "cell", "class": cell_type, "confidence": conf},
        })

    geojson: dict = {"type": "FeatureCollection", "features": features}
    if region_geojson:
        geojson["features"] = _filter_cells_inside_region(geojson["features"], region_geojson)

    # Cluster nearby cells of the same type into region polygons (Feature label='cluster')
    def _cluster_regions(fc: dict) -> list[dict]:
        try:
            from shapely.geometry import Point as _Point
            from shapely.ops import unary_union as _unary_union
        except Exception:
            return []
        by_class: dict[str, list[tuple[float, float]]] = {}
        for f in fc.get("features") or []:
            props = f.get("properties") or {}
            if str(props.get("label") or "").lower() != "cell":
                continue
            cls = str(props.get("class") or "unknown")
            ring = ((f.get("geometry") or {}).get("coordinates") or [[[]]])[0]
            if not ring:
                continue
            cx = sum(p[0] for p in ring) / len(ring)
            cy = sum(p[1] for p in ring) / len(ring)
            by_class.setdefault(cls, []).append((float(cx), float(cy)))

        out_feats: list[dict] = []
        for cls, pts in by_class.items():
            if len(pts) < cluster_min_cells:
                continue
            blobs = [_Point(x, y).buffer(cluster_gap_px) for (x, y) in pts]
            merged = _unary_union(blobs)
            geoms = list(merged.geoms) if hasattr(merged, "geoms") else [merged]
            for g in geoms:
                if g.is_empty:
                    continue
                # Count points in this merged blob; keep only sufficiently dense clusters
                n_in = 0
                for (x, y) in pts:
                    if g.contains(_Point(x, y)):
                        n_in += 1
                if n_in < cluster_min_cells:
                    continue
                poly = g.buffer(radius_slide_px)  # expand slightly to cover cell markers
                coords = [[float(x), float(y)] for (x, y) in list(poly.exterior.coords)]
                out_feats.append({
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [coords]},
                    "properties": {"label": "cluster", "class": cls, "n_cells": int(n_in)},
                })
        return out_feats

    cluster_features = _cluster_regions(geojson) if cluster_min_cells > 0 and cluster_gap_px > 0 else []
    if cluster_features:
        geojson["features"] = (geojson.get("features") or []) + cluster_features

    class_counts: dict[str, int] = {}
    for f in geojson["features"]:
        props = f.get("properties") or {}
        if str(props.get("label") or "").lower() != "cell":
            continue
        cls = (f.get("properties") or {}).get("class", "unknown")
        class_counts[cls] = class_counts.get(cls, 0) + 1

    elapsed_ms = int((_time.monotonic() - t0) * 1000)
    return {
        "results": geojson,
        "summary": {
            "total_objects": len(geojson["features"]),
            "class_counts": class_counts,
            "processing_time_ms": elapsed_ms,
            "tiles_total": total,
            "tiles_skipped_background": skipped,
            "tiles_processed": total - skipped,
        },
    }


def run_gigatime_tiled(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
    region_geojson: dict | None = None,
    output_dir: str | None = None,
    progress_cb: "Callable[[float], None] | None" = None,
    cancel_cb: "Callable[[], bool] | None" = None,
) -> dict:
    """Run GigaTIME on a slide region by tiling (any size).

    Model input: [B,3,256,256] (ImageNet-normalized).
    Model output: [B,23,256,256] logits → sigmoid → per-channel activation maps.
    Partial edge tiles are zero-padded to 256×256 then cropped back after inference.
    Heatmaps are saved as PNGs and region-aligned metadata is included for overlay.
    """
    import time as _time
    from collections.abc import Callable
    from PIL import Image
    import torch

    from app.model.gigatime_loader import CHANNEL_NAMES, get_gigatime_model

    t0 = _time.monotonic()
    params = params or {}
    TILE = 256
    max_tiles = int(params.get("max_tiles", 2048))
    tissue_threshold = float(params.get("tissue_threshold", 0.05))
    downsample = int(params.get("heatmap_downsample", 4))
    render_mode = str(params.get("render_mode", "mif")).lower()  # "mif" | "overlay"

    EMPTY: dict = {
        "results": {"type": "FeatureCollection", "features": []},
        "summary": {"total_objects": 0, "class_counts": {}, "processing_time_ms": 0},
    }

    if output_dir is None:
        output_dir = "/data/predictions/gigatime_tmp"
    os.makedirs(output_dir, exist_ok=True)

    try:
        vimg = pyvips.Image.new_from_file(file_path, access="sequential")
    except Exception as e:
        return {**EMPTY, "summary": {**EMPTY["summary"], "error": str(e)}}

    x0, y0 = int(max(0, x)), int(max(0, y))
    x1 = int(min(vimg.width, x0 + max(1, w)))
    y1 = int(min(vimg.height, y0 + max(1, h)))
    region_w = max(1, x1 - x0)
    region_h = max(1, y1 - y0)

    n_ch = len(CHANNEL_NAMES)
    ds = max(1, downsample)
    grid_w = int(np.ceil(region_w / ds))
    grid_h = int(np.ceil(region_h / ds))
    heat = np.zeros((n_ch, grid_h, grid_w), dtype=np.float32)
    weight = np.zeros((grid_h, grid_w), dtype=np.float32)

    model, channel_names = get_gigatime_model()
    device = next(model.parameters()).device

    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)

    # Build tile grid — 50% overlap to reduce tile boundary artifacts
    tile_stride = int(params.get("tile_stride", 128))  # 128 = 50% overlap
    tile_stride = max(64, min(tile_stride, TILE))
    tiles: list[tuple[int, int, int, int]] = []
    for ty in range(y0, y0 + region_h, tile_stride):
        for tx in range(x0, x0 + region_w, tile_stride):
            tw = min(TILE, x1 - tx)
            th = min(TILE, y1 - ty)
            if tw < 16 or th < 16:
                continue
            tiles.append((tx, ty, tw, th))
            if len(tiles) >= max_tiles:
                break
        if len(tiles) >= max_tiles:
            break
    if not tiles:
        return EMPTY

    total = len(tiles)
    skipped = 0
    processed = 0

    for i, (tx, ty, tw, th) in enumerate(tiles):
        if cancel_cb and cancel_cb():
            return {**EMPTY, "summary": {**EMPTY["summary"], "error": "cancelled by user"}}

        try:
            crop = vimg.crop(tx, ty, tw, th)
            if crop.bands == 4:
                crop = crop.flatten(background=[255, 255, 255])
            arr = np.ndarray(buffer=crop.write_to_memory(), dtype=np.uint8, shape=[crop.height, crop.width, crop.bands])
        except Exception:
            skipped += 1
            continue

        if not _is_tissue_tile(arr, tissue_threshold):
            skipped += 1
            if progress_cb:
                try: progress_cb((i + 1) / total)
                except Exception: pass
            continue

        # Pad to 256×256 if smaller (edge tiles)
        padded = np.full((TILE, TILE, 3), 255, dtype=np.uint8)
        padded[:th, :tw, :] = arr[:, :, :3]

        rgb = padded.astype(np.float32) / 255.0
        rgb = (rgb - mean[None, None, :]) / std[None, None, :]
        x_t = torch.from_numpy(rgb).permute(2, 0, 1).unsqueeze(0).to(device)

        with torch.no_grad():
            logits = model(x_t)
            probs = torch.sigmoid(logits).squeeze(0).float().cpu().numpy()  # [23,256,256]

        # Crop back to actual tile size before padding
        probs = probs[:, :th, :tw]

        # Downsample and accumulate
        actual_h, actual_w = probs.shape[1], probs.shape[2]
        if ds > 1 and actual_h >= ds and actual_w >= ds:
            crop_h = (actual_h // ds) * ds
            crop_w = (actual_w // ds) * ds
            probs_ds = probs[:, :crop_h, :crop_w].reshape(n_ch, crop_h // ds, ds, crop_w // ds, ds).mean(axis=(2, 4))
        else:
            probs_ds = probs

        gx0 = int((tx - x0) / ds)
        gy0 = int((ty - y0) / ds)
        gh, gw = probs_ds.shape[1], probs_ds.shape[2]
        # Clamp to grid bounds
        gh = min(gh, grid_h - gy0)
        gw = min(gw, grid_w - gx0)
        heat[:, gy0:gy0 + gh, gx0:gx0 + gw] += probs_ds[:, :gh, :gw]
        weight[gy0:gy0 + gh, gx0:gx0 + gw] += 1.0
        processed += 1

        if progress_cb:
            try: progress_cb((i + 1) / total)
            except Exception: pass

    weight_safe = np.maximum(weight, 1e-6)
    heat = heat / weight_safe[None, :, :]

    # Fluorescence-style: map each marker to primary R/G/B channel (no grayscale)
    # DAPI→blue, CD8/CD3/CD4→green, CK/Ki67→red, etc.
    FLUOR_PRIMARY: dict[str, int] = {  # 0=R, 1=G, 2=B
        "DAPI": 2,
        "TRITC": 0,
        "Cy5": 2,
        "CD3": 1,
        "CD4": 1,
        "CD8": 1,
        "CD20": 1,
        "CD68": 1,
        "PD-1": 0,
        "PD-L1": 0,
        "CK": 0,
        "Ki67": 0,
        "CD138": 0,
        "CD14": 0,
        "CD34": 2,
        "T-bet": 1,
        "CD16": 0,
        "CD11c": 1,
        "Tryptase": 0,
        "Actin-D": 0,
        "Caspase3-D": 0,
        "PHH3-B": 2,
        "Transgelin": 1,
    }

    try:
        import cv2
        HAS_CV2 = True
    except ImportError:
        HAS_CV2 = False

    GAMMA = 0.7  # <1 enhances bright signal, fluorescence-like falloff
    BLEND_ALPHA_MAX = 0.4  # overlay mode only
    DARK_BG_INTENSITY = 0.2  # mIF mode: dark microscopy-like background

    # Load H&E region; build base for mIF (dark) or overlay (H&E)
    base_rgb: np.ndarray | None = None
    if HAS_CV2:
        try:
            crop = vimg.crop(x0, y0, region_w, region_h)
            if crop.bands == 4:
                crop = crop.flatten(background=[255, 255, 255])
            crop_arr = np.ndarray(
                buffer=crop.write_to_memory(), dtype=np.uint8, shape=[crop.height, crop.width, crop.bands]
            )
            rgb = crop_arr[:, :, :3]
            if (grid_h, grid_w) != rgb.shape[:2]:
                rgb = cv2.resize(rgb, (grid_w, grid_h), interpolation=cv2.INTER_AREA)

            if render_mode == "mif":
                # Convert H&E to dark background: grayscale, invert, reduce intensity
                gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
                base = 1.0 - (gray.astype(np.float32) / 255.0)
                base = base * DARK_BG_INTENSITY
                base_rgb = np.stack([base, base, base], axis=-1)
                base_rgb = np.clip(base_rgb, 0, 1)
            else:
                # Overlay mode: keep H&E colors
                base_rgb = rgb.astype(np.float32) / 255.0
                base_rgb = np.clip(base_rgb, 0, 1)
        except Exception:
            base_rgb = None

    heatmap_files: dict[str, str] = {}
    channel_stats: dict[str, dict[str, float]] = {}
    roi_mask = (weight > 0.5).astype(np.float32)  # ROI: where we have data

    for ci, name in enumerate(channel_names):
        m = heat[ci].copy().astype(np.float32)

        # Stats (before normalization)
        channel_stats[name] = {
            "mean": round(float(np.mean(m)), 4),
            "p50": round(float(np.percentile(m, 50)), 4),
            "p95": round(float(np.percentile(m, 95)), 4),
            "min": round(float(np.min(m)), 4),
            "max": round(float(np.max(m)), 4),
        }

        # 1) Robust percentile normalization (no hard threshold)
        p_low = float(np.percentile(m, 2))
        p_high = float(np.percentile(m, 98))
        denom = p_high - p_low + 1e-8
        m = np.clip((m - p_low) / denom, 0.0, 1.0)

        # 2) Gaussian smoothing to remove tile boundary artifacts (21x21)
        if HAS_CV2 and min(m.shape) > 21:
            m = cv2.GaussianBlur(m, (21, 21), 0)
            m = np.clip(m, 0, 1)

        # 3) Gamma correction for fluorescence-like intensity falloff
        m = np.power(np.clip(m, 0, 1), GAMMA)

        # 4) Fluorescence-style: map to primary channel only (no grayscale)
        primary_idx = FLUOR_PRIMARY.get(name, 1)
        heatmap_signal = m * roi_mask  # intensity in primary channel, ROI only

        # 5) Glow effect: soft halos like real fluorescence
        glow = np.zeros_like(m)
        if HAS_CV2 and min(m.shape) > 31:
            glow = cv2.GaussianBlur(m, (31, 31), 0) * roi_mask

        if base_rgb is not None:
            if render_mode == "mif":
                # mIF mode: add fluorescence signal (no alpha blend); dark background
                final = base_rgb.copy()
                final[:, :, primary_idx] += heatmap_signal
                final[:, :, primary_idx] += glow * 0.5
                final = np.clip(final, 0, 1)
                rgb_out = (final * 255).astype(np.uint8)
            else:
                # Overlay mode: alpha blend with H&E
                heatmap_rgb = np.zeros((m.shape[0], m.shape[1], 3), dtype=np.float32)
                heatmap_rgb[:, :, primary_idx] = np.clip(m + 0.5 * glow, 0, 1)
                alpha = np.clip(m * BLEND_ALPHA_MAX, 0, 1) * roi_mask
                mask_3d = roi_mask[:, :, None] > 0.5
                blended = base_rgb * (1 - alpha[:, :, None]) + heatmap_rgb * alpha[:, :, None]
                final = np.where(mask_3d, blended, base_rgb)
                final = np.clip(final, 0, 1)
                rgb_out = (final * 255).astype(np.uint8)

            if (region_h, region_w) != rgb_out.shape[:2]:
                rgb_out = cv2.resize(rgb_out, (region_w, region_h), interpolation=cv2.INTER_LINEAR)
            img = Image.fromarray(rgb_out, mode="RGB")
        else:
            # Fallback: overlay with per-pixel alpha (frontend composites on H&E)
            heatmap_rgb = np.zeros((m.shape[0], m.shape[1], 3), dtype=np.float32)
            heatmap_rgb[:, :, primary_idx] = np.clip(m + 0.5 * glow, 0, 1)
            alpha = np.clip(m * BLEND_ALPHA_MAX, 0, 1) * roi_mask
            rgb_out = np.zeros((m.shape[0], m.shape[1], 4), dtype=np.uint8)
            rgb_out[:, :, 0] = (heatmap_rgb[:, :, 0] * 255).astype(np.uint8)
            rgb_out[:, :, 1] = (heatmap_rgb[:, :, 1] * 255).astype(np.uint8)
            rgb_out[:, :, 2] = (heatmap_rgb[:, :, 2] * 255).astype(np.uint8)
            rgb_out[:, :, 3] = (np.clip(alpha, 0, 1) * 255).astype(np.uint8)
            if HAS_CV2 and (region_h, region_w) != rgb_out.shape[:2]:
                rgb_out = cv2.resize(rgb_out, (region_w, region_h), interpolation=cv2.INTER_LINEAR)
            img = Image.fromarray(rgb_out, mode="RGBA")
        fn = f"{name.replace('/', '_').replace(' ', '_')}.png"
        out_path = os.path.join(output_dir, fn)
        img.save(out_path)
        heatmap_files[name] = out_path

    elapsed_ms = int((_time.monotonic() - t0) * 1000)

    summary: dict = {
        "total_objects": processed,
        "processing_time_ms": elapsed_ms,
        "tiles_total": total,
        "tiles_skipped_background": skipped,
        "tiles_processed": processed,
        "channels": channel_names,
        "stats": channel_stats,
        "heatmap_downsample": ds,
        "region": {"x": x0, "y": y0, "roi_x": x0, "roi_y": y0, "w": region_w, "h": region_h},
        "heatmaps": {k: os.path.basename(v) for k, v in heatmap_files.items()},
        "render_mode": render_mode,
    }
    return {"results": {"type": "FeatureCollection", "features": []}, "summary": summary}


def run_tissue_classifier_placeholder(
    file_path: str,
    x: int,
    y: int,
    w: int,
    h: int,
    params: dict | None = None,
) -> dict:
    """Placeholder for tissue classifier. Returns empty result until implemented."""
    return {
        "results": {"type": "FeatureCollection", "features": []},
        "summary": {"total_objects": 0, "class_counts": {}, "processing_time_ms": 0},
    }
