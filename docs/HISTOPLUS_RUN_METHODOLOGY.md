# HistoPLUS in NGP — Exact Methodology to Run

## 1. Run the stack (Docker)

From the **project root** (`ngp/`):

```bash
# Start backend + frontend
docker-compose up -d

# Or build first if you changed the backend (e.g. after adding HistoPLUS)
docker-compose build backend
docker-compose up -d
```

- **Backend**: http://localhost:8000  
- **Frontend**: http://localhost:3000  

The backend image already includes HistoPLUS (CPU, patched for no xformers). No extra install needed when using Docker.

---

## 2. Verify backend and HistoPLUS endpoint

```bash
# Health
curl -s http://localhost:8000/health
# Expected: {"status":"ok"}

# Infer-tile without image (should return 400)
curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:8000/api/infer_tile
# Expected: 400
```

---

## 3. Run HistoPLUS on a tile (curl)

You need one **RGB tile image** (e.g. PNG/JPEG, 512×512 or 784×784). Example: crop a region from an H&E slide and save as `tile.png`.

```bash
# From the directory where tile.png is
curl -X POST http://localhost:8000/api/infer_tile \
  -F "image=@tile.png" \
  -F "slide_id=my-slide" \
  -F "tile_x=0" \
  -F "tile_y=0" \
  -F "zoom=0"
```

- **Required**: either `image` (file) or `image_b64` (base64 string).  
- **Optional** (for caching): `slide_id`, `tile_x`, `tile_y`, `zoom`.  

**Example response:**

```json
{
  "cells": [
    { "x": 120, "y": 230, "type": "Tumor", "confidence": 0.94 },
    { "x": 80, "y": 140, "type": "Lymphocyte", "confidence": 0.88 }
  ],
  "mask": "iVBORw0KGgoAAAANSUhEUgAA..."
}
```

First request may take **30–60+ seconds** (model download + load). Later requests use the in-memory cache when you send the same `slide_id`, `tile_x`, `tile_y`, `zoom`.

---

## 4. Run from the NGP frontend (browser)

1. Open **http://localhost:3000** and go to a slide in the viewer.
2. The **HistoPLUS API** is available at `POST /api/infer_tile`.  
   To hook it to the viewer you need to:
   - Get a tile (e.g. from the IIIF/tile layer or a snapshot of the viewport).
   - Call the API (e.g. via `histoplusApi.inferTile(formData)` in `frontend/src/api/client.ts`).
   - Draw the returned `cells` (and optionally `mask`) on an overlay.

**Minimal frontend example** (e.g. in a button handler or tile callback):

```ts
import { histoplusApi } from '../api/client'

const formData = new FormData()
formData.set('image', tileBlob, 'tile.png')  // or formData.set('image_b64', base64String)
formData.set('slide_id', slideId)
formData.set('tile_x', String(tileX))
formData.set('tile_y', String(tileY))
formData.set('zoom', String(zoomLevel))

const { data } = await histoplusApi.inferTile(formData)
// data.cells = [{ x, y, type, confidence }, ...]
// data.mask = base64 PNG or null
// Draw data.cells (and optionally decode data.mask) on overlay
```

---

## 5. Run backend only (no Docker, local)

If you are **not** using Docker:

1. **Python 3.10 or 3.11** (not 3.14).

2. **From project root:**
   ```bash
   cd backend
   pip install torch --index-url https://download.pytorch.org/whl/cpu
   pip install -r requirements.txt -r requirements-3d.txt -r requirements-ai.txt
   pip install timm==1.0.8 huggingface-hub loguru shapely
   pip install "git+https://github.com/owkin/histoplus.git" --no-deps
   pip install numpy scikit-image opencv-python-headless pandas tqdm typer
   ```

3. **Apply xformers bypass** (replace HistoPLUS’s `ops.py` with NGP’s patched one):
   ```bash
   PKG=$(python -c "import histoplus; print(histoplus.__path__[0])")
   cp histoplus/helpers/nn/ops.py "$PKG/helpers/nn/ops.py"
   ```

4. **Start backend:**
   ```bash
   uvicorn app.main:app --reload --port 8000
   ```

5. Use the same **curl** or **frontend** steps as above (with `http://localhost:8000`).

---

## Summary checklist

| Step | Action |
|------|--------|
| 1 | `docker-compose up -d` (from `ngp/`) |
| 2 | `curl http://localhost:8000/health` → `{"status":"ok"}` |
| 3 | `curl -X POST http://localhost:8000/api/infer_tile -F "image=@tile.png" ...` with a real tile file |
| 4 | (Optional) In the viewer, call `histoplusApi.inferTile(formData)` and render `cells` (and `mask`) on an overlay |

Model runs on **CPU only** (no CUDA). First inference can be slow; later tile requests with the same cache keys are served from memory.
