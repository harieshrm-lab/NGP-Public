# Prompt to Give the Next Agent — Make HistoPLUS Work in NGP

**Copy the text below (between the quotes) and paste it as your first message to the next Cursor agent.**

---

## Copy from here ▼

**Goal:** Make HistoPLUS (CellViT) work in NGP so users can run it on an annotation from the viewer.

**What is already implemented (do not remove):**
- **Backend:** HistoPLUS runs on a **selected annotation region** (same flow as Ki67). When the user picks "HistoPLUS (CellViT)" in the Annotation Panel and clicks Run → Start, the backend crops the annotation bbox, runs tile inference, and returns cells with types (tumor, lymphocyte, etc.) as GeoJSON.
- **Code locations:**  
  - `backend/app/services/inference.py` — `run_histoplus(file_path, x, y, w, h, region_geojson)` (crop → PIL → `run_inference_on_tile` → GeoJSON).  
  - `backend/app/api/predictions.py` — branch for `model_id == "histoplus"`; `histoplus` in `supported_fallback`.  
  - `backend/app/model/loader.py` — singleton `get_segmentor()`, `get_segmentor_load_error()` (surfaces load failure to UI).  
  - `backend/app/model/inference.py` — `run_inference_on_tile(pil_image)` → `{ cells, mask, error }`.  
  - `backend/app/api/histoplus_tile.py` — `POST /api/infer_tile` (image or base64).  
  - `frontend/src/components/viewer/AnnotationPanel.tsx` — HistoPLUS is in `ALGORITHM_OPTIONS`; same create prediction + start flow.

**Why it often fails:** The error "HistoPLUS segmentor not loaded" (or the detailed message from `get_segmentor_load_error()`) means the CellViT model is not loading. That usually happens when:
1. The backend is run **locally** (e.g. `uvicorn` on the host) **without** installing HistoPLUS and its deps (torch CPU, timm==1.0.8, histoplus from git, and the xformers bypass patch).

**What you must do:**
1. **Run the backend in Docker** so HistoPLUS is available. From project root `ngp/`:
   ```bash
   docker-compose build backend
   docker-compose up -d
   ```
   The backend Dockerfile already installs: CPU torch, timm==1.0.8, `pip install "git+https://github.com/owkin/histoplus.git" --no-deps`, then copies `backend/histoplus/helpers/nn/ops.py` over the installed package (xformers bypass). Build context must include `backend/histoplus/` and `backend/requirements-histoplus.txt` if present.

2. **If the user must run the backend locally (no Docker):** Install the same stack as in the Dockerfile:  
   `pip install torch --index-url https://download.pytorch.org/whl/cpu`  
   `pip install timm==1.0.8 huggingface-hub loguru shapely`  
   `pip install "git+https://github.com/owkin/histoplus.git" --no-deps`  
   `pip install numpy scikit-image opencv-python-headless pandas tqdm typer`  
   Then copy `backend/histoplus/helpers/nn/ops.py` into the installed histoplus package:  
   `cp backend/histoplus/helpers/nn/ops.py $(python -c "import histoplus; print(histoplus.__path__[0])")/helpers/nn/ops.py`

3. **First request after startup can take 30–60+ seconds** (model download). The UI should show "Running" until the prediction completes or fails; if it fails, the modal shows `result_summary.error` (e.g. from `get_segmentor_load_error()`).

4. **Read these files for full context:**  
   - `docs/context_snapshot.md` §10 (Phase 4, HistoPLUS row and built-in IDs).  
   - `docs/HISTOPLUS_RUN_METHODOLOGY.md` (how to run stack, verify, and run on annotation).  
   - `backend/Dockerfile` (exact HistoPLUS install and patch steps).

Do not remove the "run on annotation" flow or the HistoPLUS algorithm option. Fix loading (Docker vs local install + patch) and any bugs so that when the user selects an annotation, chooses HistoPLUS, and clicks Run → Start, the backend loads the segmentor, runs inference on the cropped region, and returns cells; the frontend already displays the result in the AI Analysis tab and prediction overlay.

---

## Copy until here ▲
