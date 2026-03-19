# HistoPLUS Tile Inference Integration

## Overview

HistoPLUS (CellViT-based) runs as **tile-based inference** only: no full WSI pipeline. The backend exposes `POST /api/infer_tile` for a single RGB tile and returns cells + optional mask.

## Backend

- **xformers bypass**: `backend/histoplus/helpers/nn/ops.py` provides a CPU-safe `SwiGLU` fallback when xformers is not available (macOS/Apple Silicon).
- **Model**: Loaded once (singleton) via `app.model.loader.get_segmentor()`. CPU only.
- **Tile inference**: `app.model.inference.run_inference_on_tile(pil_image)` → `{ cells, mask, error }`.
- **Cache**: `app.services.tile_inference` caches results by `(slide_id, tile_x, tile_y, zoom)` (max 500 entries).

## API

### POST /api/infer_tile

**Input (multipart or form)**:

- `image`: file upload (PNG/JPEG), or
- `image_b64`: base64-encoded tile string
- Optional (for cache): `slide_id`, `tile_x`, `tile_y`, `zoom`

**Output**:

```json
{
  "cells": [
    { "x": 120, "y": 230, "type": "tumor", "confidence": 0.94 },
    { "x": 80, "y": 140, "type": "lymphocyte", "confidence": 0.88 }
  ],
  "mask": "base64_encoded_png_or_null"
}
```

## Frontend integration (WSI viewer)

1. **On tile load** (or on demand): when the viewer needs overlay for a tile, send the tile image to `POST /api/infer_tile` (e.g. as base64 or FormData with `slide_id`, `tile_x`, `tile_y`, `zoom`).
2. **Receive**: `cells` (centroids + type + confidence), optional `mask`.
3. **Render**: Draw points or polygons on an overlay canvas for that tile; use `type` for color/legend.

Example client (pseudo):

```ts
// POST /api/infer_tile
const form = new FormData();
form.set('image_b64', tileBase64);
form.set('slide_id', slideId);
form.set('tile_x', String(tileX));
form.set('tile_y', String(tileY));
form.set('zoom', String(zoom));
const res = await fetch('/api/infer_tile', { method: 'POST', body: form });
const { cells, mask } = await res.json();
```

## Running locally (without Docker)

1. **Python 3.10 or 3.11** (not 3.14).
2. **Install CPU PyTorch**:
   ```bash
   pip install torch --index-url https://download.pytorch.org/whl/cpu
   ```
3. **Install HistoPLUS and patch** (from repo root):
   ```bash
   cd backend
   bash scripts/install_histoplus.sh
   ```
   Or manually: `pip install timm==1.0.8` and install histoplus from git, then copy `backend/histoplus/helpers/nn/ops.py` over the installed package’s `histoplus/helpers/nn/ops.py`.
4. **Install rest of NGP backend**: `pip install -r requirements.txt` (and requirements-ai.txt if needed).
5. **Start**: `uvicorn app.main:app --reload --port 8000`.

## Docker

Use a multi-stage or single-stage Dockerfile that:

- Uses `python:3.10-slim` or `3.11-slim`.
- Installs CPU torch, timm==1.0.8, openslide, then histoplus from git.
- Copies `backend/histoplus/helpers/nn/ops.py` over the installed `histoplus/helpers/nn/ops.py`.
- Does **not** install xformers.

See `backend/Dockerfile.histoplus` (optional) or extend the main Dockerfile with a HistoPLUS stage.

## Validation

1. **Sample tile**: Save a 512×512 or 784×784 crop from an H&E slide, then:
   ```bash
   curl -X POST http://localhost:8000/api/infer_tile \
     -F "image=@tile.png" \
     -F "slide_id=test" -F "tile_x=0" -F "tile_y=0" -F "zoom=0"
   ```
2. **WSI viewer**: In the NGP viewer, add a “HistoPLUS overlay” toggle that requests tiles via `/api/infer_tile` and draws cells on the overlay layer.
