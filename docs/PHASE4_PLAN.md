# NGP Phase 4 — AI Models | Full Build Plan
**Plan Mode** — Approved. Building with local Cellpose-SAM.

---

## Implemented (as of 2026-02-23)

- **Algorithms:** Cellpose-SAM, Watershed (skimage.segmentation.watershed + peak_local_max), Voronoi (blob_log + dedup, scale to slide space). Tissue Classifier placeholder.
- **API:** Create prediction (pending only), Start, Cancel, Get, List, Delete. Built-in IDs: cellpose-sam, watershed, voronoi.
- **No auto-start:** User must click Start in pending modal. No automatic analysis on upload or create.
- **UI:** Run from Annotation Panel (Run + ⋯ per annotation) and from right-click/double-click on polygon (Run Algos menu). Prediction overlay muted blue; PredictionLayerControls. RunAIPanel not used in viewer.
- **Backend:** `backend/app/services/inference.py` — run_inference_cellpose, run_watershed_count, run_voronoi_count; `backend/app/api/predictions.py` — cancellation checks, annotation creation for results.

---

## Executive Summary

Phase 4 adds AI model inference to the WSI viewer: **Cellpose-SAM** (default, local) for cell segmentation, **Watershed** and **Voronoi** (classical/cv), and **Tissue Classifier** (local CPU placeholder). Results appear as overlays on the slide with layer controls. All inference runs **inside Docker** — no API keys.

---

## Compute Strategy

| Model ID | Execution | Notes |
|----------|-----------|-------|
| **cellpose-sam** | Local (Docker) | Default. CPU/GPU in container. ~1.2GB model, downloads on first run. |
| **watershed** | Local (Docker) | Classical: Otsu + distance transform + skimage.segmentation.watershed. |
| **voronoi** | Local (Docker) | Blob detection (blob_log) → centroid circles; dedup + scale. |
| **Tissue Classifier** | Local CPU | Placeholder. |

---

## Build Plan — 6 Chunks

### CHUNK 1 — Model Registry + Database

- `model_registry` table (SQLite migration)
- Pre-populate: Cellpose-SAM (local), Tissue Classifier (local)
- `backend/app/models/model_registry.py`
- `backend/app/schemas/model.py`

### CHUNK 2 — Inference Pipeline (Backend)

- `backend/app/services/inference.py`:
  - `extract_tile(slide_path, bounds)` — pyvips
  - `run_cellpose_sam(image, params)` — cellpose library
  - `run_tissue_classifier(image, params)` — placeholder or simple CNN
  - `masks_to_geojson(masks)` — convert to GeoJSON FeatureCollection
  - `transform_coordinates`, `merge_overlapping`, `calculate_summary`
- `requirements-ai.txt`: cellpose, torch (CPU for portability)

### CHUNK 3 — Predictions API

- `backend/app/api/predictions.py`:
  - GET /api/models, GET /api/models/{id}
  - POST /api/predictions (BackgroundTask)
  - GET /api/predictions/{id}, GET /api/predictions?slide_id=

### CHUNK 4 — Frontend: Run AI + Model Selector

- RunAIButton.tsx, ModelSelector.tsx
- Integrate into ViewerPage

### CHUNK 5 — Frontend: Progress + Overlay + Layer Controls

- PredictionProgress.tsx, PredictionOverlay.tsx, LayerControls.tsx, PredictionSummary.tsx

### CHUNK 6 — Model Registry Page + Polish

- ModelRegistryPage.tsx, /models route, persistence, export

---

## Cellpose-SAM Usage

```python
from cellpose import models

model = models.CellposeModel(gpu=False)  # gpu=True if CUDA available
masks, flows, styles, diams = model.eval(images, flow_threshold=0.4)
# masks: numpy array of cell IDs per pixel
# Convert to contours → GeoJSON polygons
```

Model downloads to `~/.cellpose/models/` on first run. In Docker, use `/data/.cellpose/models/` or similar for persistence.

---

## Portability

- **Torch:** CPU build by default (`--index-url https://download.pytorch.org/whl/cpu`) — works on Windows, Mac, Linux Docker
- **Cellpose:** Pure Python, works on all platforms
- **No FAL_KEY, no cloud** — ship anywhere
