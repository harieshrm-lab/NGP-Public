# NGP — Agent Handoff Context
**Last updated:** 2026-02-16  
**Purpose:** Everything the next AI coding agent needs to continue building NGP. Account-agnostic — safe to use after switching accounts.

---

## What is NGP?

NGP (Nex Gen Pathology Platform) is a Digital Pathology AI Platform that lets pathologists upload whole-slide images (.jp2), view them at full resolution, annotate regions, detect hotspots, and export annotations to QuPath/DSA. It runs in 2 Docker containers (backend + frontend) with SQLite.

---

## Current Status

| Phase | Status | Notes |
|-------|--------|-------|
| **Phase 1 — Foundation** | COMPLETE | Upload, cases, blocks, WSI viewer, IIIF tiles, scale bar |
| **Phase 2 — Annotations & Hotspots** | COMPLETE | All annotation tools, wand, hotspots, export, measurements |
| **Phase 3 — 3D Gross Viewer** | COMPLETE | 3D model, Grossing Mode (draw/edit boxes, save blocks) |
| **Phase 4 — AI Models** | IN PROGRESS | Cell detection, heatmaps, overlay on slides |
| Phase 5 — Interoperability | Not started | |
| Phase 6 — Multi-Modal & Maturity | Not started | |

---

## How to Run

```bash
cd ngp
docker-compose up
# Frontend: http://localhost:3000
# Backend:  http://localhost:8000
```

Or without Docker:
```bash
# Backend
cd backend && pip install -r requirements.txt && uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend && npm install && npm run dev
```

---

## Files to Read First

1. **`.cursorrules`** — Cursor reads this automatically. Contains enforced stack rules.
2. **`docs/00_NGP_MASTER_PLAN.md`** — Full 6-phase plan, architecture, data model.
3. **`docs/context_snapshot.md`** — Complete technical snapshot; §10 = Phase 4 current state.
4. **`docs/04_PHASE4_AI_MODELS.md`** — Phase 4 spec and implemented behaviour (no auto-start, cancel, algorithms).
5. **`docs/07_AGENT_RULES.md`** — Safety rules for AI agents.
6. **`docs/ReadMe.md`** — User guide for pathologists (how to use the app).

---

## Technology Stack (ENFORCED — no exceptions)

| Layer | Technology |
|-------|-----------|
| Backend | FastAPI + Python 3.11 + aiosqlite + pyvips + libvips |
| Frontend | Vite + React 18 + TypeScript strict + Tailwind CSS + OpenSeadragon |
| Database | SQLite (NOT PostgreSQL) |
| Tile serving | IIIF Image API 3.0 from .jp2 directly via libvips (NOT DZI) |
| Containers | 2 only — backend + frontend |
| 3D/AI compute | Local in Docker (Cellpose-SAM, TripoSR) |
| Background tasks | FastAPI BackgroundTasks (NOT Celery) |
| Annotations | GeoJSON in SQLite, coordinates in level-0 pixel space |

### NEVER use
Flask, Django, PostgreSQL, MySQL, Celery, Redis, Create React App, webpack, DZI tiles, PIL/Pillow for WSI, tiatoolbox, styled-components, class components, local COLMAP, format conversion for .jp2 files.

---

## Complete Directory Structure

```
ngp/
├── .cursorrules                    # Cursor project rules (auto-read)
├── .env.example                    # Environment variable template
├── docker-compose.yml              # 2 containers: backend:8000, frontend:3000
├── backend/
│   ├── Dockerfile                  # Python 3.11-slim + libvips + OpenSlide
│   ├── requirements.txt            # FastAPI, pyvips, SQLAlchemy, numpy, scipy, shapely, scikit-image
│   └── app/
│       ├── main.py                 # FastAPI app entry, CORS, routers, health check
│       ├── config.py               # Pydantic settings (DB_PATH, SLIDE_STORAGE_PATH, etc.)
│       ├── database.py             # Async SQLite engine, WAL mode, table init
│       ├── api/
│       │   ├── annotations.py      # CRUD: POST/GET/PUT/DELETE /api/annotations
│       │   ├── blocks.py           # Block management with photo upload
│       │   ├── cases.py            # Case CRUD with search, pagination, counts
│       │   ├── export.py           # Export to QuPath, DSA, GeoJSON formats
│       │   ├── hotspots.py         # GET /api/hotspots/{slide_id}
│       │   ├── slides.py           # List and get slide metadata
│       │   ├── tiles.py            # IIIF Image API 3.0 tile serving + info.json
│       │   ├── upload.py           # Slide upload with metadata extraction
│       │   └── wand.py             # QuPath-style wand: segment, segment-and-save, merge
│       ├── models/                 # SQLAlchemy models
│       │   ├── annotation.py       # GeoJSON, versioning, color, creator
│       │   ├── block.py            # Block with case relationship
│       │   ├── case.py             # Case with clinical metadata
│       │   ├── gross_specimen.py   # Phase 3 ready
│       │   ├── prediction.py       # Phase 4 ready
│       │   └── slide.py            # WSI metadata, dimensions, hotspots
│       ├── schemas/                # Pydantic request/response schemas
│       │   ├── annotation.py       # AnnotationCreate, AnnotationResponse, AnnotationUpdate
│       │   ├── block.py            # BlockCreate, BlockResponse
│       │   ├── case.py             # CaseCreate, CaseDetail, SlideSummary
│       │   ├── slide.py            # SlideResponse
│       │   └── wand.py             # WandSegmentRequest, WandMergeRequest, WandSegmentResponse
│       ├── services/
│       │   ├── export_service.py   # QuPath, DSA, GeoJSON conversion
│       │   ├── hotspot.py          # Classical image processing hotspot detection
│       │   ├── tile_engine.py      # .jp2 region decode + disk cache + IIIF info
│       │   └── wand.py             # OD-space region growing with stain deconvolution
│       └── utils/
│           └── storage.py          # File storage utilities
├── frontend/
│   ├── Dockerfile                  # Node 20-alpine + Vite dev server
│   ├── package.json                # React 18, OpenSeadragon, TanStack Query/Table, axios
│   ├── vite.config.ts              # API proxy to backend:8000
│   ├── tsconfig.json               # TypeScript strict mode
│   ├── tailwind.config.js          # Tailwind config
│   └── src/
│       ├── App.tsx                 # React Router: /, /cases/:id, /upload, /viewer/:slideId
│       ├── main.tsx                # Entry point with QueryClient
│       ├── index.css               # Tailwind imports
│       ├── api/
│       │   └── client.ts           # Typed API client (cases, slides, annotations, wand, upload, export, hotspots)
│       └── components/
│           ├── blocks/
│           │   └── BlockForm.tsx    # Create block with photo
│           ├── dashboard/
│           │   ├── CaseDetail.tsx   # Case detail with blocks, slides, annotation counts
│           │   └── CaseTable.tsx    # Sortable table with search and pagination
│           ├── layout/
│           │   └── Layout.tsx       # Nav header (NGP, Dashboard, Upload)
│           ├── upload/
│           │   └── UploadForm.tsx   # Drag-drop .jp2 with 6 mandatory fields
│           └── viewer/
│               ├── AnnotationOverlay.tsx   # SVG overlay; right-click/dblclick → Run Algos; hides prediction/green pointers
│               ├── AnnotationPanel.tsx     # List, toggle, rename, color, opacity; Run + ⋯ per annotation (Phase 4)
│               ├── AnnotationToolbar.tsx   # Polygon, rect, freehand, measure (Wand removed)
│               ├── ExportButton.tsx       # Dropdown: QuPath, DSA, GeoJSON export
│               ├── HotspotMarkers.tsx     # Clickable hotspot list
│               ├── PredictionOverlay.tsx  # Phase 4: prediction polygons (muted blue)
│               ├── PredictionLayerControls.tsx # Phase 4: toggle layers, opacity
│               ├── RunAIPanel.tsx         # Exists but not used; Run via Panel + context menu
│               ├── ScaleBar.tsx          # Physical distance scale bar
│               ├── SlideInfo.tsx          # Stain, test, magnification badge
│               ├── ViewerControls.tsx     # Zoom +/-, home, fullscreen
│               ├── ViewerPage.tsx         # Main orchestrator for all viewer components
│               └── WSIViewer.tsx          # OpenSeadragon with IIIF tile source
└── docs/
    ├── 00_NGP_MASTER_PLAN.md       # Full 6-phase plan
    ├── 01_PHASE1_FOUNDATION.md     # Phase 1 spec (complete)
    ├── 02_PHASE2_ANNOTATIONS.md    # Phase 2 spec (complete)
    ├── 03_PHASE3_3D_VIEWER.md      # Phase 3 spec (NEXT)
    ├── 04_PHASE4_AI_MODELS.md      # Phase 4 spec
    ├── 05_PHASE5_INTEROP.md        # Phase 5 spec
    ├── 06_PHASE6_MULTIMODAL.md     # Phase 6 spec
    ├── 07_AGENT_RULES.md           # AI agent safety rules
    ├── ReadMe.md                   # User guide for pathologists
    ├── context_snapshot.md         # Technical context snapshot
    └── agentcontext.md             # THIS FILE — handoff context
```

---

## All API Endpoints (as of Phase 2 complete)

### Core
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/health` | Health check |

### Cases & Blocks
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/cases` | List cases (search, sort, page, limit) |
| GET | `/api/cases/{id}` | Case detail with blocks, slides, annotation counts |
| POST | `/api/cases` | Create case |
| PUT | `/api/cases/{id}` | Update case metadata |
| POST | `/api/blocks` | Create block with optional photo |

### Slides & Upload
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/slides` | List slides (optionally by case_id) |
| GET | `/api/slides/{id}` | Slide metadata |
| POST | `/api/upload` | Upload .jp2 with metadata (auto-creates case/block) |

### IIIF Tiles
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/iiif/{slide_id}/info.json` | IIIF Image API 3.0 info |
| GET | `/api/tiles/{slide_id}/{level}/{col}_{row}.jpeg` | Tile serving |

### Annotations
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/annotations?slide_id=` | List annotations for a slide |
| POST | `/api/annotations` | Create annotation (GeoJSON body) |
| PUT | `/api/annotations/{id}` | Update annotation (increments version) |
| DELETE | `/api/annotations/{id}` | Delete annotation |

### Wand Tool (QuPath-style)
| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/api/wand/segment` | Region grow → returns GeoJSON polygon (preview) |
| POST | `/api/wand/segment-and-save` | Region grow → auto-save as annotation |
| POST | `/api/wand/merge` | Union or difference with existing annotation |

### Hotspots & Export
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/hotspots/{slide_id}` | Auto-detected hotspot regions |
| GET | `/api/export/qupath/{slide_id}` | QuPath format export |
| GET | `/api/export/dsa/{slide_id}` | DSA format export |
| GET | `/api/export/geojson/{slide_id}` | GeoJSON format export |

### Phase 4 — Models & Predictions
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/models` | List registered models |
| GET | `/api/models/{id}` | Model details |
| POST | `/api/predictions` | Create prediction (pending; does not start) |
| POST | `/api/predictions/{id}/start` | Start pending prediction |
| POST | `/api/predictions/{id}/cancel` | Request cancellation |
| GET | `/api/predictions/{id}` | Get status + results |
| GET | `/api/predictions?slide_id=` | List predictions for slide |
| DELETE | `/api/predictions/{id}` | Delete prediction |
| POST | `/api/infer_tile` | HistoPLUS tile inference (image/base64 → cells + mask) |

---

## Frontend Routes

| Route | Component | Description |
|-------|-----------|-------------|
| `/` | CaseTable | Dashboard with sortable case table |
| `/cases/:caseId` | CaseDetail | Case metadata, blocks, slides |
| `/upload` | UploadForm | Drag-drop .jp2 upload |
| `/viewer/:slideId` | ViewerPage | Full WSI viewer with annotation tools |

---

## Annotation Tools (ViewerPage)

| Tool | Key | Interaction | Backend |
|------|-----|-------------|---------|
| **Polygon** | P | Click vertices, double-click to close | `/api/annotations` POST |
| **Rectangle** | R | Press → drag → release | `/api/annotations` POST |
| **Freehand** | B | Press → drag → release | `/api/annotations` POST |
| **Measure** | M | Click two points → auto-saved as LineString annotation | `/api/annotations` POST |
| **Deselect** | Esc | Deselect tool + deselect annotation | — |
| **Delete** | Del/Backspace | Delete selected annotation | `/api/annotations/{id}` DELETE |
| **Undo** | Ctrl+Z | Delete last created annotation | `/api/annotations/{id}` DELETE |

**Wand tool removed.** Run AI: use Annotation Panel **Run** / **⋯** on an annotation, or right-click/double-click on polygon → Run Algos menu. When ANY tool is active: drag-to-pan disabled, scroll-to-zoom works, click-to-zoom disabled.

---

## Annotation Panel Features

- **Collapsible** right panel (chevron toggle)
- **Type icons** per annotation (wand ✨, polygon ⬣, rectangle ▭, freehand ✍, measure ↔)
- **Inline rename** (double-click label)
- **Color picker** (9 preset colors)
- **Delete** with confirmation dialog
- **Selected state** — highlighted in panel + thicker stroke on overlay
- **Show/hide** individual or all annotations
- **Count badge** in header

---

## Viewer Layout

```
┌─────────────────────────────────────────────────────────┐
│  [Toolbar]                     [Export ▼] [Back to Case] │
│  [Wand W ]                                               │
│  [Poly P ]                     ┌─────────────────────┐  │
│  [Rect R ]                     │  ANNOTATIONS (5)     │  │
│  [Free B ]                     │  ✨ Wand selection    │  │
│  [Meas M ]                     │  ⬣ Tumor boundary    │  │
│  ─────────                     │  ↔ Measurement: 42µm │  │
│  [🔍+][🔍-]                    │  ...                 │  │
│  [🏠][⛶]                      └─────────────────────┘  │
│                                                          │
│              [WSI Viewer - OpenSeadragon]                 │
│              [SVG Annotation Overlay]                     │
│                                                          │
│  [ScaleBar]                            [H&E | Biopsy]    │
├──────────────────────────────────────────────────────────┤
│ 🔵 Wand | Click to select · Shift+click to add    Undo │
└──────────────────────────────────────────────────────────┘
```

---

## Data Model (Case Spine)

```
Case (case_id — universal key)
 ├── Gross Specimen (Phase 3)
 │    ├── Photos[]
 │    └── 3D Model (.glb)
 ├── Blocks[] (block_id)
 │    ├── Block Images[]
 │    ├── Storage Location
 │    └── Slides[] (slide_id)
 │         ├── WSI File (.jp2, untouched)
 │         ├── Metadata (test, stain, organ, magnification, um_per_pixel)
 │         ├── Annotations[] (versioned GeoJSON: Polygon, LineString)
 │         └── AI Predictions[] (Phase 4)
 ├── Clinical Data (notes, impression, TNM staging)
 └── Reports[] (Phase 6)
```

---

## Key Implementation Details

### Wand Tool (backend/app/services/wand.py)
- Region growing in optical density space with Ruifrok & Johnston stain deconvolution
- 1024×1024 crop around seed point (1536 near edges)
- Gaussian smoothing + gradient-based edge stopping
- Douglas-Peucker polygon simplification via Shapely
- Shift/Alt merge uses Shapely `unary_union` / `difference`

### Tile Engine (backend/app/services/tile_engine.py)
- `pyvips.Image.new_from_file(path, access="sequential")` — always sequential
- 256×256 tiles, JPEG quality 82
- Disk cache at `/data/cache/{slide_id}/{level}/{col}_{row}.jpg`
- IIIF Image API 3.0 `info.json` generated from libvips metadata

### Annotations
- Stored as JSON strings in SQLite `annotations` table
- GeoJSON `Feature` with `Polygon` or `LineString` geometry
- All coordinates in level-0 (full resolution) pixel space
- Versioned: PUT increments `version` field, never overwrites
- Measurements stored as `LineString` with `distance_um` in properties

### OpenSeadragon Config
- IIIF tile source: `{API_URL}/iiif/{slide_id}/info.json`
- Navigator: bottom-right, 15% size, auto-fade off
- Controls hidden (custom ViewerControls component)
- `gestureSettingsMouse.dragToPan` disabled when any tool active
- `gestureSettingsMouse.scrollToZoom` always enabled

---

## Phase 4 — AI Models (BUILT — current state)

**Read:** `docs/04_PHASE4_AI_MODELS.md`, `docs/PHASE4_PLAN.md`, `docs/context_snapshot.md` §10.

**Implemented:**
1. **Algorithms:** Cellpose-SAM (default), Watershed (skimage.segmentation.watershed + peak_local_max), Voronoi (blob_log + dedup), Voronoi-CV (OpenCV), Ki67 (H-DAB + nuclei → positive/negative), HistoPLUS (CellViT cell types on annotation region). Tissue Classifier placeholder.
2. **Predictions API:** POST create (pending only), POST start, POST cancel, GET by id, GET list by slide_id, DELETE. Built-in IDs: cellpose-sam, watershed, voronoi, voronoi-cv, ki67, histoplus.
3. **No auto-start:** User must click Start in pending modal (or equivalent). No automatic analysis on upload or on create.
4. **Run from UI:** (1) Annotation Panel — each annotation has **Run** (Cellpose-SAM) and **⋯** algorithm dropdown (Cellpose-SAM, Watershed, Voronoi, Voronoi-CV, Ki67, HistoPLUS); (2) Right-click or double-click on polygon in viewer → **Run Algos** menu → same algorithms. Browser context menu may still appear; capture-phase listeners used to reduce it.
5. **Prediction overlay:** Muted blue (#06b6d4). Legacy green pointer annotations hidden in AnnotationOverlay (prediction type + color #22c55e).
6. **PredictionLayerControls:** Toggle layers, opacity, delete. RunAIPanel exists but is not rendered in ViewerPage.

**Possible next improvements:** Dropdown for algorithm selection (replace prompt), further Voronoi/Watershed parameter tuning, bulk-delete legacy annotations, stronger cancellation (subprocess kill).

---

## Known Issues / Technical Debt

1. Frontend bundle is ~640KB (could benefit from code splitting)
2. **Wand tool removed** per user request; Run AI is via Annotation Panel + context menu only
3. Right-click on annotation may still show browser context menu (use Annotation Panel **Run** / **⋯** as fallback)
4. Algorithm picker in panel uses `window.prompt` — replace with dropdown for better UX
5. No user authentication yet (Phase 6)
6. Annotations use hard delete, not soft delete
7. No WebSocket for real-time updates between tabs
8. Legacy green pointer / prediction annotations: hidden in overlay; can bulk-delete from DB if desired

---

## Environment Variables

```env
DB_PATH=/data/ngp.db
SLIDE_STORAGE_PATH=/data
ALLOWED_ORIGINS=http://localhost:3000
VITE_API_URL=http://localhost:8000
# Phase 4: Cellpose-SAM runs locally in Docker — no keys needed
```
