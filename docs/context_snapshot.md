# NGP — Complete Context Snapshot
**Last updated:** 2026-02-16  
**Current Phase:** Phase 4 — AI Models (IN PROGRESS)  
**Purpose:** Single reference for AI agents and developers building NGP. Account-agnostic — safe to use after switching accounts.

---

## 1. Project Identity

| Attribute | Value |
|-----------|-------|
| **Name** | NGP (Nex Gen Pathology Platform) |
| **Type** | Digital Pathology AI Platform |
| **Primary image format** | .jp2 (JPEG2000) — served directly, never converted |
| **Architecture** | 2 Docker containers (backend + frontend), SQLite, local AI in Docker |
| **Idle RAM target** | ~300MB |
| **Slide viewable after upload** | < 3 seconds |

---

## 2. Technology Stack (ENFORCED)

### Backend
| Component | Technology | Notes |
|-----------|------------|-------|
| Framework | FastAPI | Python 3.11 |
| Database | SQLite + aiosqlite | NOT PostgreSQL |
| Image processing | libvips via pyvips | NOT PIL/Pillow for WSI |
| Tile protocol | IIIF Image API 3.0 | NOT DZI |
| Background tasks | FastAPI BackgroundTasks | NOT Celery, NOT Redis |
| 3D compute | Local TripoSR | Runs in Docker |
| AI compute | Local (Cellpose-SAM, tissue classifier) | Runs in Docker |
| Validation | Pydantic v2 | — |

### Frontend
| Component | Technology | Notes |
|-----------|------------|-------|
| Build tool | Vite | NOT Create React App |
| Framework | React 18+ | Functional components ONLY |
| Language | TypeScript | Strict mode |
| Styling | Tailwind CSS | NOT styled-components |
| WSI viewer | OpenSeadragon | IIIF tile source |
| 3D viewer | React Three Fiber + drei | — |
| HTTP client | axios | — |
| Table | @tanstack/react-table | — |

### Infrastructure
| Component | Technology |
|-----------|------------|
| Containers | 2 ONLY (backend + frontend) |
| Database | SQLite file in data volume |
| Config | Environment variables |

---

## 3. NEVER Use

- Flask, Django, PostgreSQL, MySQL, Celery, Redis
- Create React App, webpack
- DZI tiles, PIL/Pillow for WSI, tiatoolbox
- styled-components, class components
- local COLMAP, format conversion for .jp2 files

---

## 4. Core Rules

1. **.jp2 files NEVER converted** — tiles served directly via libvips region decode + file cache
2. **`access="sequential"`** on ALL pyvips file reads
3. **Original files ALWAYS preserved** — never modify or delete uploaded files
4. **All coordinates in slide pixel space** (level 0, full resolution)
5. **All annotations as GeoJSON** — compatible with QuPath, DSA
6. **Annotations and predictions versioned** — never overwrite, always create new version
7. **IIIF Image API 3.0** for tile serving — OpenSeadragon connects via info.json
8. **Local AI in Docker** — Cellpose-SAM, tissue classifier, 3D reconstruction
9. **SQLite for data** — upgradeable to PostgreSQL via config change (not code change)
10. **Two containers** — backend + frontend. That's it.

---

## 5. Case Spine (Data Model)

```
Case (Case ID — mandatory, the universal key)
 ├── Grossing Sessions[] (Grossing Mode)
 │    ├── Gross Image
 │    ├── Block Assignments (boxes → cassette blocks)
 │    └── → Creates Blocks
 ├── Gross Specimen
 │    ├── Photos[]
 │    └── 3D Model (.glb)
 ├── Blocks[] (Block ID — mandatory)
 │    ├── Block Images[]
 │    ├── Storage Location
 │    └── Slides[] (Slide ID — mandatory)
 │         ├── WSI File (.jp2 or .svs, untouched)
 │         ├── Metadata (test, stain, organ, scanner info)
 │         ├── Annotations[] (versioned, GeoJSON)
 │         └── AI Predictions[] (versioned, GeoJSON)
 ├── Clinical Data (notes, impression, staging)
 └── Reports[]
```

---

## 6. Phase Overview

| Phase | Name | Status | Key Deliverables |
|-------|------|--------|------------------|
| **1** | Foundation | COMPLETE | Upload .jp2, manage cases, view WSIs with smooth zoom |
| **2** | Annotations & Hotspots | COMPLETE | Draw on slides, AI wand, hotspots, export to QuPath |
| **3** | 3D Gross Viewer | COMPLETE | Specimen photos → 3D model, Grossing Mode, block cuts |
| **4** | AI Models | IN PROGRESS | Cell detection, heatmaps, overlay on slides |
| **5** | Interoperability | Not started | IIIF, QuPath/DSA round-trip, bulk export |
| **6** | Multi-Modal & Maturity | Not started | Genomics, reports, user roles, cloud |

---

## 7. Phase 1 — Foundation (COMPLETE)

### What User Sees

1. **Dashboard** — Table of all cases, empty state with "Upload Your First Slide"
2. **Upload page** — Drag-drop .jp2, 6 mandatory fields, auto-detect case
3. **WSI Viewer** — Full resolution, smooth zoom, thumbnail navigator, scale bar
4. **Case Detail** — Metadata, blocks, slides, click to view
5. **Case auto-detection** — Same Case ID → links to existing case

### Architecture

```
Frontend (Vite + React) :3000
    │ /api/* proxied via Vite
    ▼
Backend (FastAPI + libvips) :8000
    ├── SQLite (ngp.db)
    └── /data/ (slides/, cache/, blocks/)
```

### File Storage Layout

```
/data/
├── ngp.db
├── slides/{case_id}/{slide_id}.jp2
├── cache/{slide_id}/{level}/{col}_{row}.jpg
├── blocks/{case_id}/{block_id}/
└── gross/{case_id}/  (Phase 3)
```

---

## 8. Phase 2 — Annotations & Hotspots (COMPLETE)

### Annotation Tools (ViewerPage)

| Tool | Shortcut | Interaction | Notes |
|------|----------|-------------|-------|
| **Polygon** | P | Click vertices → double-click to close | — |
| **Rectangle** | R | Press → drag → release | QuPath-style |
| **Freehand** | B | Press → drag → release | — |
| **Measure** | M | Click two points | Distance in µm |
| **Escape** | Esc | Deselect tool | — |

**Note:** Wand tool was removed per user request. Annotation Panel has **Run** / **⋯** for running AI on selected annotation (no separate Run AI button).

### API Endpoints (Phase 2)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | /api/wand/segment | Wand segmentation preview |
| POST | /api/wand/segment-and-save | Wand click → segment → auto-save |
| POST | /api/wand/merge | Shift/Alt+click → union or difference |
| GET | /api/annotations | List annotations by slide_id |
| POST | /api/annotations | Create annotation (GeoJSON) |
| GET | /api/hotspots/{slide_id} | AI-detected hotspots |
| GET | /api/export/{format}/{slide_id} | Export to QuPath, DSA, GeoJSON |

---

## 9. Phase 3 — 3D Gross Viewer + Grossing Mode (COMPLETE)

### 3D Reconstruction

- **Local:** TripoSR (PyTorch) — MPS (M4 Mac), CUDA, CPU fallback
- **Direct .glb upload:** Always available
- **Model format:** .glb (Three.js native)

### Grossing Mode (Manual Block Marking)

| Feature | Description |
|---------|-------------|
| **Draw mode** | Click empty area → drag to opposite corner. No accidental resize. |
| **Edit mode** | Move (center-drag), resize (corner-drag) |
| **Confirm block** | Right-click (Win) or double-click (Mac) → prompt for Block ID |
| **Customize ID** | Edit icon in sidebar for draft and confirmed boxes |
| **Save Blocks** | Creates Block records from confirmed assignments only |

### Backend Components

| File | Purpose |
|------|---------|
| `api/gross.py` | Photo upload, 3D generate, model serving, cut planes |
| `api/grossing.py` | Grossing sessions, block assignments, save blocks |
| `services/reconstruction.py` | Local 3D (TripoSR + depth-mesh fallback) |
| `models/grossing_session.py` | GrossingSession model |

### Frontend Components

| File | Purpose |
|------|---------|
| `threed/SpecimenViewer.tsx` | React Three Fiber 3D canvas |
| `threed/GrossSpecimenSection.tsx` | 3D section: photos, generate, viewer |
| `grossing/GrossingSection.tsx` | Grossing Mode: draw boxes, confirm, save |

### API Endpoints (Phase 3)

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | /api/gross/{case_id}/photos | Upload gross photos |
| POST | /api/gross/{case_id}/generate | Trigger 3D reconstruction |
| GET | /api/gross/{case_id}/status | Poll reconstruction status |
| GET | /api/gross/{case_id}/model | Serve .glb file |
| POST | /api/gross/{case_id}/upload-model | Direct .glb upload |
| POST | /api/grossing/{case_id}/upload | Upload gross image |
| GET | /api/grossing/{case_id}/sessions | List grossing sessions |
| GET | /api/grossing/sessions/{id} | Get session |
| PUT | /api/grossing/sessions/{id} | Update block_assignments |
| POST | /api/grossing/sessions/{id}/save-blocks | Create blocks from confirmed |
| POST | /api/cut-planes | Create cut plane |
| GET | /api/cut-planes?case_id= | List cut planes |

---

## 10. Phase 4 — AI Models (IN PROGRESS)

### Implemented Algorithms (local in Docker)

| Model ID | Execution | Notes |
|----------|-----------|-------|
| **cellpose-sam** | Local (Docker) | Default cell segmentation; cellpose library. |
| **watershed** | Local (Docker) | Classical: Otsu + distance transform + `skimage.segmentation.watershed` + peak_local_max markers. |
| **voronoi** | Local (Docker) | Blob detection: `skimage.feature.blob_log` → centroid circles; dedup + scale. Params tuned for histology; range reference: WSIBM. |
| **voronoi-cv** | Local (Docker) | OpenCV-only: Otsu → distance transform → local maxima → centroid circles (WSIBM venv-style: cv2, numpy). |
| **ki67** | Local (Docker) | H-DAB color deconvolution (Ruifrok) + nuclei watershed on H; mean DAB per nucleus → positive/negative. Summary includes ki67_index and class_counts. |
| **histoplus** | Local (Docker) | CellViT cell type classification (tumor, lymphocyte, etc.). Run on annotation region: crop → tile inference → GeoJSON cells with properties.class. Loader singleton in `app/model/loader.py`; tile API `POST /api/infer_tile`. |
| Tissue Classifier | Local CPU | Placeholder (returns empty). |

- **No auto-start:** Creating a prediction does NOT start it. User must click **Start** in the pending modal (or Start is triggered from UI flow).
- **Cancel:** `POST /api/predictions/{id}/cancel` marks job cancel_requested; task checks and sets status to cancelled.

### Model Interface Contract

Every model returns:
```json
{
  "results": { "type": "FeatureCollection", "features": [...] },
  "summary": { "total_objects": N, "class_counts": {...}, "processing_time_ms": N }
}
```

### Backend Endpoints (Phase 4 — implemented)

```
GET    /api/models                        → List registered models
GET    /api/models/{id}                   → Model details
POST   /api/predictions                   → Create prediction (status=pending; does NOT start)
POST   /api/predictions/{id}/start        → Start pending prediction (BackgroundTasks)
POST   /api/predictions/{id}/cancel       → Request cancellation (pending/running → cancel_requested/cancelled)
GET    /api/predictions/{id}              → Get status + result_geojson + result_summary
GET    /api/predictions?slide_id=          → List predictions for slide
DELETE /api/predictions/{id}              → Delete prediction
```

- Built-in model IDs allowed without registry: `cellpose-sam`, `watershed`, `voronoi`, `voronoi-cv`, `ki67`, `histoplus`.

### Frontend Components (Phase 4)

| File | Purpose |
|------|---------|
| **AnnotationPanel.tsx** | Per-annotation **Run** (Cellpose-SAM) + **⋯** algorithm picker (Cellpose-SAM, Watershed, Voronoi, Voronoi-CV, Ki67, HistoPLUS); pending modal with Start/Cancel; result modal; optional Stop while running. |
| **AnnotationOverlay.tsx** | Right-click (PC) / double-click (Mac) on polygon opens **Run Algos** menu (Cellpose-SAM, Watershed, Voronoi). Creates prediction → shows pending modal (Start/Cancel). Polling + result modal. Capture-phase listeners to reduce browser context menu. Hides prediction-type and legacy green (#22c55e) annotations from overlay. |
| **PredictionOverlay.tsx** | Renders completed prediction polygons. Ki67: positive = brown (#b45309), negative = blue (#3b82f6); others = muted cyan (#06b6d4). |
| **PredictionLayerControls.tsx** | Toggle prediction layers, opacity, delete. |
| **RunAIPanel.tsx** | Exists but is **not** used in ViewerPage — Run flow is via Annotation Panel + context menu only. |

### Key Implementation Details (Phase 4)

- **backend/app/services/inference.py:** `run_inference_cellpose`, `run_watershed_count`, `run_voronoi_count`, `run_voronoi_cv`, `run_ki67`, `run_histoplus` (crop region → HistoPLUS tile inference → GeoJSON cells by type), `masks_to_geojson`, `_get_bbox_from_geojson`, `_filter_cells_inside_region`. Region cropping via pyvips; coordinates in slide pixel space.
- **backend/app/api/predictions.py:** Create allows body.region_geojson, body.parent_annotation_id. Model branches: cellpose-sam, watershed, voronoi, voronoi-cv, ki67, histoplus. If summary.error, status stored as failed. After inference, creates Annotation rows per feature with annotation_type=`prediction:cell`, color=#06b6d4, parent_id=parent_annotation_id or prediction_id. Cancellation checks before/after heavy work.
- **backend/app/model/loader.py:** HistoPLUS CellViT singleton; `get_segmentor()`, `get_segmentor_load_error()` for user-facing load errors.
- **backend/app/api/histoplus_tile.py:** `POST /api/infer_tile` — image or base64 → cells + mask (optional tile-level inference).
- **Viewer:** No top-level "Run AI" button. Use: (1) Annotation Panel → select annotation → Run or ⋯, or (2) right-click/double-click on polygon → Run Algos → pick algorithm.

### Existing Infrastructure

- **ai_predictions** table — slide_id, model_name, model_version, region_geojson, result_geojson, result_summary, status (pending | running | completed | failed | cancel_requested | cancelled)
- **annotations** — prediction results can be stored as child annotations (parent_id = prediction id or source annotation id)
- **Tile/region extraction** — pyvips crop, extract_region_resized in inference.py

---

## 11. API Keys Required (by Phase)

| Phase | Service | Key | When |
|-------|---------|-----|------|
| 1–4 | — | None | All inference runs locally in Docker |

---

## 12. Project Directory Structure

```
ngp/
├── .cursorrules
├── docker-compose.yml
├── .env.example
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py
│       ├── config.py
│       ├── database.py
│       ├── models/
│       ├── schemas/
│       ├── api/
│       │   ├── annotations.py
│       │   ├── blocks.py
│       │   ├── cases.py
│       │   ├── export.py
│       │   ├── gross.py
│       │   ├── grossing.py
│       │   ├── histoplus_tile.py
│       │   ├── hotspots.py
│       │   ├── predictions.py
│       │   ├── slides.py
│       │   ├── tiles.py
│       │   ├── upload.py
│       │   └── wand.py
│       ├── model/
│       │   ├── loader.py
│       │   └── inference.py
│       ├── services/
│       │   ├── tile_engine.py
│       │   ├── reconstruction.py
│       │   └── ...
│       └── utils/
├── frontend/
│   └── src/
│       ├── components/
│       │   ├── dashboard/
│       │   ├── grossing/
│       │   ├── threed/
│       │   ├── upload/
│       │   └── viewer/
│       └── api/client.ts
└── docs/
```

---

## 13. Common Pitfalls to Avoid

| Pitfall | Prevention |
|---------|------------|
| Converting .jp2 to another format | NEVER convert — serve tiles directly |
| Using PostgreSQL | Use SQLite + aiosqlite |
| Using Celery + Redis | Use FastAPI BackgroundTasks |
| Using Create React App | Use Vite |
| Using DZI tile format | Use IIIF Image API 3.0 |
| Storing tiles in database | Tiles on filesystem cache only |
| Hardcoded file paths | Environment variables |
| Synchronous database access | Always async (aiosqlite) |
| Using PIL/Pillow for WSI tiles | Use pyvips |
| Class-based React components | Functional components only |
| Missing RGBA → RGB flattening | Always flatten before JPEG encode |
