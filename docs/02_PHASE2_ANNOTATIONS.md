# NGP — PHASE 2: ANNOTATIONS & HOTSPOTS
## One-Shot Agent Context File

---

## Prerequisites
- Phase 1 complete: dashboard, upload, tile engine, viewer all working

## What This Phase Adds to the UI

The WSI viewer gets an annotation toolbar, annotation panel, hotspot markers on the thumbnail, and an export button. The case detail page gets annotation counts per slide.

---

## GitHub Repositories to Reference

| Repository | What to Learn | URL |
|-----------|---------------|-----|
| **segment-anything-2** | SAM 2 model architecture | `https://github.com/facebookresearch/segment-anything-2` |
| **Annotorious** | OSD annotation plugin patterns | `https://github.com/annotorious/annotorious-openseadragon` |
| **QuPath** | GeoJSON annotation format | `https://github.com/qupath/qupath` |

---

## New Backend Endpoints

```
POST   /api/annotations              → Create annotation (GeoJSON body)
GET    /api/annotations?slide_id=    → List annotations for a slide
PUT    /api/annotations/{id}         → Update annotation (creates new version)
DELETE /api/annotations/{id}         → Soft delete

POST   /api/sam2/segment             → Send image crop + click point → get polygon back
GET    /api/hotspots/{slide_id}      → Get auto-detected hotspot regions

GET    /api/export/qupath/{slide_id} → Download QuPath-format annotations
GET    /api/export/dsa/{slide_id}    → Download DSA-format annotations
GET    /api/export/geojson/{slide_id}→ Download raw GeoJSON
```

---

## Wand Tool (Region Growing)

The wand uses local region growing in optical density space with stain deconvolution. No cloud API required.

**The wand workflow:**
1. User clicks on tissue in the viewer
2. Frontend captures a 1024×1024 crop around the click point
3. Crop + click coordinates sent to backend
4. Backend runs region growing (Shapely, scikit-image)
5. Polygon returned → sent to frontend
6. Frontend renders polygon as an editable annotation
7. User can adjust vertices, add label, save

---

## Hotspot Detection (Runs Locally on CPU)

Classical image processing — no GPU needed:

```python
import pyvips
import numpy as np
from scipy.ndimage import uniform_filter, label

def detect_hotspots(slide_path: str, top_n: int = 10) -> list:
    """Find the N most cellular regions in an H&E slide."""
    # 1. Load low-res overview (level near the bottom of the pyramid)
    image = pyvips.Image.new_from_file(slide_path, access="sequential")
    # Shrink to ~2000px wide for fast processing
    scale = max(1, image.width // 2000)
    thumb = image.shrink(scale, scale)
    
    # 2. Convert to numpy
    data = np.ndarray(
        buffer=thumb.write_to_memory(),
        dtype=np.uint8,
        shape=[thumb.height, thumb.width, thumb.bands]
    )
    if data.shape[2] == 4:
        data = data[:, :, :3]
    
    # 3. Tissue mask (exclude white background)
    gray = np.mean(data, axis=2)
    tissue = gray < 220
    
    # 4. Hematoxylin channel (highlights nuclei)
    # Simple color deconvolution approximation
    hematoxylin = data[:, :, 2].astype(float) - data[:, :, 0].astype(float)
    hematoxylin = np.clip(hematoxylin, 0, 255)
    hematoxylin[~tissue] = 0
    
    # 5. Density map
    density = uniform_filter(hematoxylin, size=30)
    
    # 6. Find hotspot regions
    threshold = np.percentile(density[tissue], 95) if tissue.any() else 0
    hot = density > threshold
    labeled, n = label(hot)
    
    regions = []
    for i in range(1, min(n + 1, top_n * 3)):
        coords = np.where(labeled == i)
        if len(coords[0]) < 50:
            continue
        cy = int(np.mean(coords[0]) * scale)
        cx = int(np.mean(coords[1]) * scale)
        score = float(np.mean(density[labeled == i]))
        regions.append({"x": cx, "y": cy, "score": score})
    
    regions.sort(key=lambda r: r["score"], reverse=True)
    return regions[:top_n]
```

Runs as a **BackgroundTask** after slide upload. Results stored in a `hotspots` JSON field on the slide record. Takes 5-15 seconds on CPU.

---

## Annotation GeoJSON Format

```json
{
  "type": "Feature",
  "geometry": {
    "type": "Polygon",
    "coordinates": [[[x1,y1],[x2,y2],[x3,y3],[x1,y1]]]
  },
  "properties": {
    "id": "uuid",
    "slide_id": "uuid",
    "label": "Tumor Nest",
    "description": "Well-differentiated adenocarcinoma",
    "type": "polygon",
    "color": "#FF0000",
    "creator": "user",
    "version": 1,
    "area_um2": 125000,
    "perimeter_um": 1450,
    "created_at": "2026-02-14T10:30:00Z"
  }
}
```

All coordinates in **slide pixel space (level 0)**.

---

## Export Formats

**QuPath:**
```json
[{
  "type": "Feature",
  "geometry": {"type": "Polygon", "coordinates": [...]},
  "properties": {
    "objectType": "annotation",
    "classification": {"name": "Tumor", "color": [255,0,0]},
    "isLocked": false
  }
}]
```

**DSA:**
```json
{
  "name": "NGP Export",
  "elements": [{
    "type": "polyline",
    "points": [[x1,y1,0],[x2,y2,0]],
    "closed": true,
    "fillColor": "rgba(255,0,0,0.3)",
    "lineColor": "rgb(255,0,0)",
    "label": {"value": "Tumor Nest"}
  }]
}
```

---

## Frontend Components to Add

1. **AnnotationToolbar.tsx** — tool buttons (wand, polygon, rect, freehand, measure)
2. **AnnotationPanel.tsx** — right sidebar listing annotations with toggles
3. **AnnotationOverlay.tsx** — SVG/canvas overlay on OpenSeadragon for drawing
4. **HotspotMarkers.tsx** — colored dots on the thumbnail navigator
5. **ExportButton.tsx** — dropdown with format choices, triggers download
6. **MeasurementDisplay.tsx** — shows distance in µm between two clicked points

---

## Critical Rules

- Wand uses **local region growing** (no cloud API).
- Hotspot detection is **classical image processing on CPU** (no deep learning)
- Annotations stored as **GeoJSON in SQLite** (not PostGIS — SpatiaLite optional)
- All coordinates in **slide pixel space (level 0, full resolution)**
- Annotations are **versioned** (update creates new version, never overwrites)
- GeoJSON polygons must be **closed** (first and last coordinate identical)
