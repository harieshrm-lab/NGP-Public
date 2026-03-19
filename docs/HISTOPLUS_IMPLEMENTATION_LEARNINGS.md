## HistoPLUS (CellViT) in NGP — Implementation Learnings (Draft)

This document captures **how HistoPLUS is implemented in NGP today**, what worked, what broke, and the reusable patterns to apply when integrating future Digital Pathology models (e.g. **GIGATime**).

---

## Goals & Constraints (NGP rules)

- **Never convert `.jp2`**. All regions are decoded directly from the original slide.
- Use **libvips via `pyvips`** for WSI reading (always `access="sequential"`).
- Run inference in **FastAPI BackgroundTasks**, not Celery/Redis.
- Store results as **GeoJSON**, coordinates always in **slide pixel space (level 0)**.
- Model runs must be robust:
  - Handle huge regions by **tiling**
  - Must provide **progress**
  - Must support **cancellation**
  - Must not lock the server event loop (CPU work runs via threads)

---

## Current Architecture (what runs where)

### Backend entrypoint (API orchestration)

- File: `backend/app/api/predictions.py`
- The prediction background task loads the prediction + slide, determines the crop region, then dispatches to the selected model.

Key patterns:
- **Model routing**: `model_id = (pred.model_name or "cellpose-sam").lower()`
- **Region selection**:
  - If `region_geojson` exists, compute its bounding box and run on that.
  - For **HistoPLUS**, do **not** hard-cap region size in the API; tiling handles it.
  - For other classical pipelines, cap region size to keep them fast.
- **Progress/cancel**:
  - A monitor loop persists `progress` and `logs` fields.
  - Cancel is “cooperative”: status `cancel_requested` → cancel flag → inference loop exits.

### Backend inference core (WSI-safe tiling)

- File: `backend/app/services/inference.py`
- Function: `run_histoplus_tiled(...)`

Key patterns:
- **Decode tiles from WSI** using `pyvips.Image.crop(...)` + `write_to_memory()` to NumPy.
- **Skip whitespace/background** quickly using `_is_tissue_tile(...)`.
- **Tiling strategy**:
  - Use a larger source tile size (1024–2048) and resize each tile to the model’s expected input size.
  - Maintain overlap to reduce seam artifacts, deduplicate points across tiles.
  - Use `max_tiles` as a practical “time budget” guardrail.
- **Always return slide-space coordinates**:
  - Convert tile-local model coordinates → slide coordinates using the tile’s `(tx, ty, tw, th)` mapping.
- **Polygon constraint**:
  - After inference, apply `_filter_cells_inside_region(...)` to keep only predictions inside the user polygon.

### Model loader and checkpoint selection (MPP aware)

- File: `backend/app/model/loader.py`

Key patterns:
- **Singleton loader** to avoid repeated costly init.
- **MPP-based checkpoint selection**:
  - Prefer 0.25 mpp vs 0.5 mpp depending on slide metadata.
- **Local weights first**:
  - Use `HISTOPLUS_WEIGHTS_DIR` mount to avoid external auth/network dependencies.
- **Error surfacing**:
  - Capture and expose the load error so UI can display actionable messages.

---

## What We Changed vs “Vanilla HistoPLUS”

### 1) Postprocessing pivot: “hybrid CV + NN”

Problem encountered:
- CPU/xformers-bypass degraded NP/HV map quality, leading to broken/biased centroids and very low counts.

Solution:
- Use classical CV for nuclei localization (robust on CPU) and the NN mostly for **typing**.

Result:
- Large improvements in speed and stability on CPU while producing usable counts.

### 2) WSI region scaling: “tiling or die”

WSI regions can be huge; naive “one crop” runs are not feasible.
We enforce:
- tile-by-tile inference
- background skipping
- deduplication
- progress updates

### 3) Removing “GIGO breakpoints”

Earlier behavior clipped large regions (e.g. 4096 cap), which made results misleading.
Now:
- For HistoPLUS, the **entire annotation region** (and optionally the entire slide) can be processed.
- Guardrails are implemented as **max_tiles**, not hard cropping.

---

## Output Formats (what the frontend consumes)

### GeoJSON conventions

- Prediction output is a `FeatureCollection`.
- Individual cells are polygons with:
  - `properties.label = "cell"`
  - `properties.class = <cell type>`
  - `properties.confidence = <float>`
- Cluster regions (optional) are polygons with:
  - `properties.label = "cluster"`
  - `properties.class = <cell type>`
  - `properties.n_cells = <int>`

Frontend should treat:
- `label="cell"` → render as markers/dots/squares
- `label="cluster"` → render as region overlays (not as markers)

---

## Frontend Integration Patterns

### Overlay rendering

- File: `frontend/src/components/viewer/PredictionOverlay.tsx`
- Convert slide coordinates to viewport coordinates using OpenSeadragon transforms.
- For performance:
  - Only compute markers within a small margin of the viewport.
  - Render markers as lightweight SVG primitives.

### “Counts must match what the user sees”

Important lesson:
- “Visible” counts must be computed from the **rendered set**, not from the full prediction summary.

We enforce:
- Legend breakdown is derived from the actual visible markers.

### Navigation

- When selecting an annotation or a run, pan/zoom to the corresponding region.

---

## Operational Learnings (what future agents must remember)

1. **WSI is not a normal image**
   - Always tile.
   - Always preserve slide pixel space coordinates.

2. **Avoid hard cropping**
   - Use a work budget (`max_tiles`, time budget) instead of clipping the region silently.

3. **Progress + cancellation are non-negotiable**
   - Users will run long jobs; they need feedback and control.

4. **Model assumptions matter**
   - Many vision models assume object polarity (bright-on-dark vs dark-on-bright), scale, normalization, etc.
   - Make preprocessing explicit and configurable.

5. **Do not block the event loop**
   - Heavy CPU work must run in threads (`asyncio.to_thread`).

6. **Make UI semantics match reality**
   - A label like “visible” must correspond to visible markers.
   - Counts shown for a region must be derived from that region.

---

## Checklist for integrating the next model (e.g. GIGATime)

- **I/O definition**
  - Inputs: region pixels (tile), slide metadata (MPP), region polygon, parameters
  - Outputs: GeoJSON in slide pixel space + summary counts
- **Tiling design**
  - Tile size, overlap, dedup, background skip
  - Memory limits for CPU
- **Preprocessing**
  - Color space assumptions
  - Normalization
  - Resolution requirements (MPP)
- **Postprocessing**
  - What constitutes one “object”
  - How to deduplicate across tiles
  - Optional: clusters/regions
- **API integration**
  - Create → start → monitor progress → cancel
- **Frontend**
  - Rendering primitives (fast)
  - Legend/summary consistency
  - Navigation + hover labels

