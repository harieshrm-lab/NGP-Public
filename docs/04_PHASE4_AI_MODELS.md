# NGP — PHASE 4: AI MODELS
## One-Shot Agent Context File

---

## Prerequisites
- Phases 1–3 complete
- Annotation system storing GeoJSON

## Current Implementation (last updated 2026-02-16)

- **No top-level "Run AI" button.** Run from: (1) **Annotation Panel** — each annotation has **Run** (Cellpose-SAM) and **⋯** (choose algorithm), or (2) **Right-click / double-click** on polygon in viewer → **Run Algos** menu → Cellpose-SAM, Watershed, or Voronoi.
- **No auto-start:** Creating a prediction leaves it **pending**. User clicks **Start** in the modal (or flow starts it explicitly). No automatic analysis on upload or on create.
- **Cancel:** User can **Stop** a running job; backend supports `POST /api/predictions/{id}/cancel`.

## What This Phase Adds to the UI

Progress modal (pending → Start/Cancel), running state with Stop, result modal. Prediction overlay (muted blue polygons). PredictionLayerControls (toggle layers, opacity). Algorithm selection via context menu or Annotation Panel ⋯ (improve with dropdown).

---

## Compute Strategy (implemented)

| Model ID | Execution | Notes |
|----------|-----------|-------|
| **cellpose-sam** | Local (Docker) | Default; cellpose library. |
| **watershed** | Local (Docker) | Otsu + distance transform + `skimage.segmentation.watershed` + `peak_local_max` markers. |
| **voronoi** | Local (Docker) | `skimage.feature.blob_log` → centroid circles; dedup + scale. Params tuned for histology; range reference: WSIBM. |
| **voronoi-cv** | Local (Docker) | OpenCV-only: Otsu → distance transform → local maxima (WSIBM venv-style: cv2, numpy). |
| **ki67** | Local (Docker) | H-DAB color deconvolution (Ruifrok) + nuclei watershed on H channel; mean DAB per nucleus → positive/negative. Outputs Ki67 proliferation index and class_counts. |
| **histoplus** | Local (Docker) | CellViT cell type classification (tumor, lymphocyte, etc.). Run on annotation region: crop → tile inference → GeoJSON with properties.class. Singleton in `app/model/loader.py`; optional `POST /api/infer_tile`. |
| **Tissue Classifier** | Local CPU | Placeholder (empty result). |

All inference runs in Docker — no cloud API keys.

---

## Model Interface Contract

Every model — Fal.ai, local, or external — returns the same format:

```json
{
  "type": "segmentation | detection | classification | counts",
  "results": {
    "type": "FeatureCollection",
    "features": [{
      "type": "Feature",
      "geometry": {"type": "Polygon", "coordinates": [...]},
      "properties": {
        "label": "cell",
        "class": "lymphocyte",
        "confidence": 0.95
      }
    }]
  },
  "summary": {
    "total_objects": 342,
    "class_counts": {"lymphocyte": 180, "tumor": 120, "stromal": 42},
    "processing_time_ms": 3200
  }
}
```

---

## Backend Endpoints (implemented)

```
GET    /api/models                        → List available models
GET    /api/models/{id}                   → Model details
POST   /api/predictions                   → Create prediction (status=pending; does NOT start)
POST   /api/predictions/{id}/start        → Start pending prediction
POST   /api/predictions/{id}/cancel       → Request cancellation
GET    /api/predictions/{id}              → Get job status + results
GET    /api/predictions?slide_id=         → List predictions for a slide
DELETE /api/predictions/{id}              → Delete prediction
```

Built-in model IDs (no registry entry required): `cellpose-sam`, `watershed`, `voronoi`, `voronoi-cv`, `ki67`, `histoplus`.

---

## Inference Pipeline

```python
async def run_inference(slide_id: str, model_id: str, 
                        region_geojson: dict = None, params: dict = None):
    """Run AI model on a slide region or full slide."""
    slide = await get_slide(slide_id)
    model = get_model(model_id)
    
    # Calculate tile grid
    if region_geojson:
        bounds = get_bounds(region_geojson)
    else:
        bounds = (0, 0, slide.width_pixels, slide.height_pixels)
    
    tiles = calculate_tile_grid(bounds, tile_size=1024, overlap=128)
    all_results = []
    
    for i, tile in enumerate(tiles):
        # Extract tile from WSI
        image = extract_tile(slide.file_path, tile)
        image_b64 = encode_base64(image)
        
        # Send to model
        if model.target == "local":
            result = await local_predict(model.docker_image, image_b64, params)
        elif model.target == "external":
            result = await external_predict(model.url, image_b64, params)
        
        # Transform tile-local coords → slide-global coords
        transform_coordinates(result, tile["x"], tile["y"])
        all_results.extend(result["features"])
        
        # Update progress
        await update_progress(prediction_id, (i + 1) / len(tiles))
    
    # Merge overlapping detections
    merged = merge_overlapping(all_results, iou_threshold=0.5)
    
    # Calculate summary
    summary = calculate_summary(merged)
    
    return {"results": merged, "summary": summary}
```

---

## Model Registry (SQLite)

```sql
CREATE TABLE model_registry (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    description TEXT,
    model_type TEXT,       -- segmentation, detection, classification
    target TEXT NOT NULL,   -- local, external
    endpoint TEXT,          -- Fal.ai endpoint or external URL
    parameters TEXT,        -- JSON: available parameters with defaults
    status TEXT DEFAULT 'active',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(name, version)
);
```

Pre-populate with built-in models on first startup.

---

## Frontend Components to Add

1. **RunAIButton.tsx** — toolbar button that opens model selector
2. **ModelSelector.tsx** — dropdown/panel listing available models with params
3. **PredictionProgress.tsx** — progress bar with percentage + ETA
4. **PredictionOverlay.tsx** — renders segmentation contours / heatmap / boxes on OSD
5. **LayerControls.tsx** — toggle layers on/off, opacity sliders
6. **PredictionSummary.tsx** — bar showing total counts and class breakdown
7. **ModelRegistryPage.tsx** — /models route showing all available models

### Results Overlay on OpenSeadragon

```typescript
// Segmentation: SVG overlay with polygons
function renderSegmentation(viewer, features) {
  const overlay = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  features.forEach(f => {
    const polygon = createSVGPolygon(f.geometry.coordinates, {
      fill: getClassColor(f.properties.class),
      fillOpacity: 0.3,
      stroke: getClassColor(f.properties.class),
      strokeWidth: 1
    });
    overlay.appendChild(polygon);
  });
  // Add as OSD overlay
}

// Heatmap: Canvas overlay with color gradient
function renderHeatmap(viewer, probabilities, opacity) {
  const canvas = document.createElement('canvas');
  // Draw probability grid as blue→red gradient
  // Overlay on OSD with adjustable opacity
}
```

---

## Critical Rules

- Inference runs **locally in Docker** (CPU/GPU on host)
- **Do not auto-start** predictions; user must explicitly Start after Create
- Results stored as **GeoJSON**; completed predictions can create child **Annotation** rows (annotation_type=prediction:cell, parent_id=source annotation or prediction id)
- Watershed: use `skimage.segmentation.watershed` (not `morphology.watershed`); markers via `peak_local_max` or fallback
- Voronoi: scale blob coordinates back to slide space (inv_scale); deduplicate to avoid huge overcounts
- Progress/cancellation: polling GET /api/predictions/{id}; POST cancel sets status to cancel_requested; task checks and sets cancelled
- AI predictions are **versioned** — re-running creates new record, never overwrites
