# NGP Phase 1 — Full Build Plan
**Plan Mode** — No code written until approved

---

## Executive Summary

Phase 1 delivers the foundation: upload .jp2 slides, manage cases/blocks/slides, and view whole-slide images with smooth zoom via IIIF tiles served directly from libvips. Two Docker containers (backend + frontend), SQLite database, no external API keys required.

---

## Prerequisites Check (Current Status)

| Requirement | Status | Notes |
|-------------|--------|-------|
| Docker | ✅ Installed (v29.2.0) | — |
| Docker Compose | ✅ Installed | — |
| Node.js | ✅ v25.2.1 | — |
| Python | ✅ v3.14.2 | Backend uses 3.11 in container |
| libvips | ✅ v8.18.0 | Required in backend container |
| pyvips (global) | ⚠️ Not installed | Not needed — installed in Docker |
| fastapi (global) | ⚠️ Not installed | Not needed — installed in Docker |

**Conclusion:** All necessary tools are available. Backend dependencies (pyvips, FastAPI, etc.) will be installed inside the Docker container via `requirements.txt`. No local Python package installation required for Phase 1.

---

## API Keys

**Phase 1 requires NO API keys.** Phases 2–4 use local inference in Docker — no cloud keys.

---

## Build Plan — 6 Chunks

### CHUNK 1 — Infrastructure

**Create:**
- `docker-compose.yml` — 2 services: backend (8000), frontend (3000), shared volume `app_data:/data`
- `backend/Dockerfile` — Python 3.11-slim + libvips-dev + libopenslide-dev + openslide-tools + libspatialite-dev
- `backend/requirements.txt` — fastapi[all], uvicorn[standard], pyvips, openslide-python, sqlalchemy[asyncio], aiosqlite, python-multipart, httpx, pydantic>=2.0, Pillow, python-dotenv
- `frontend/Dockerfile` — Node 20-alpine, Vite dev server
- `frontend/package.json` — Vite + React 18 + TypeScript + Tailwind + OpenSeadragon + @tanstack/react-table + axios + react-router-dom + react-dropzone
- `frontend/vite.config.ts` — proxy `/api` and `/iiif` to backend
- `.env.example` — NGP config (SQLite, not PostgreSQL)
- `backend/app/main.py` — FastAPI app with `/health` returning 200

**Verify:** `docker-compose up --build` starts both services. `curl http://localhost:8000/health` returns 200.

---

### CHUNK 2 — Database + Models

**Create:**
- `backend/app/config.py` — Pydantic BaseSettings (DB_PATH, SLIDE_STORAGE_PATH, ALLOWED_ORIGINS)
- `backend/app/database.py` — Async SQLite engine (aiosqlite), create_all on startup, WAL mode
- `backend/app/models/` — Case, Block, Slide, GrossSpecimen, Annotation, AIPrediction (TEXT UUIDs as PKs)
- `backend/app/schemas/` — Pydantic v2 create/response models for Case, Block, Slide
- `backend/app/api/cases.py` — GET list with counts, GET detail, POST, PUT
- `backend/app/api/blocks.py` — GET, POST with image
- `backend/app/api/slides.py` — GET list, GET by id
- Wire routers in `main.py`

**Verify:** POST /api/cases creates case. GET /api/cases returns it. Swagger at /docs works.

---

### CHUNK 3 — Tile Engine + Upload

**Create:**
- `backend/app/services/tile_engine.py` — TileEngine: get_slide_info, get_tile (file cache), get_iiif_info. Use `access="sequential"` on all pyvips reads.
- `backend/app/api/tiles.py` — GET /iiif/{slide_id}/info.json, GET /api/tiles/{slide_id}/{level}/{col}_{row}.jpeg
- `backend/app/api/upload.py` — POST /api/upload: validate 6 mandatory fields, auto-detect case, save .jp2, extract metadata, create slide with status='ready' IMMEDIATELY
- `backend/app/utils/storage.py` — file save/read abstraction

**Verify:** Upload a .jp2 → status='ready' in < 5 seconds. /iiif/{id}/info.json returns valid JSON. /api/tiles/{id}/0/0_0.jpeg returns a tile.

---

### CHUNK 4 — Frontend Scaffold + Dashboard

**Create:**
- Vite + React + TS + Tailwind setup (tailwind.config.js, postcss.config.js, tsconfig.json)
- `frontend/src/App.tsx` — routes: /, /cases/:id, /viewer/:id, /upload
- `frontend/src/api/client.ts` — typed axios functions
- `frontend/src/types/` — interfaces matching Pydantic schemas
- `frontend/src/components/layout/Layout.tsx` — nav header with NGP logo
- `frontend/src/components/dashboard/CaseTable.tsx` — sortable table with search
- `frontend/src/components/dashboard/CaseDetail.tsx` — metadata, blocks, slides
- `frontend/src/components/upload/UploadForm.tsx` — dropzone + 6 mandatory fields + validation + case auto-detect
- `frontend/src/components/blocks/BlockForm.tsx` — add block with image

**Verify:** Dashboard loads at localhost:3000. Upload form validates fields. Upload .jp2 → appears in dashboard. Case detail shows blocks and slides.

---

### CHUNK 5 — WSI Viewer

**Create:**
- `frontend/src/components/viewer/WSIViewer.tsx` — OpenSeadragon with IIIF source, thumbnail navigator, zoom/home/fullscreen controls, keyboard shortcuts, cleanup on unmount
- `frontend/src/components/viewer/ScaleBar.tsx` — using slide um_per_pixel
- `frontend/src/components/viewer/SlideInfo.tsx` — stain, test, magnification overlay
- `frontend/src/components/viewer/ViewerPage.tsx` — fetches slide data, renders viewer

**Verify:** Click slide → viewer opens. Zoom to max → no blur, no gaps. Click thumbnail → jumps. Scale bar visible.

---

### CHUNK 6 — Polish

**Add:**
- Empty states ("No cases yet" with upload CTA)
- Loading states (skeletons on dashboard, spinner on viewer)
- Error handling (upload fails, tile 404, API errors)
- Case auto-detection (same Case ID → links to existing case)
- Block management (add block with photo + storage location)
- Responsive layout

**Verify:** All items on Phase 1 visible deliverables checklist pass.

---

## File Structure After Phase 1

```
ngp/
├── .cursorrules
├── .env.example
├── docker-compose.yml
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── __init__.py
│       ├── main.py
│       ├── config.py
│       ├── database.py
│       ├── models/
│       │   ├── __init__.py
│       │   ├── case.py
│       │   ├── block.py
│       │   ├── slide.py
│       │   ├── gross_specimen.py
│       │   ├── annotation.py
│       │   └── prediction.py
│       ├── schemas/
│       │   ├── __init__.py
│       │   ├── case.py
│       │   ├── block.py
│       │   └── slide.py
│       ├── api/
│       │   ├── __init__.py
│       │   ├── cases.py
│       │   ├── blocks.py
│       │   ├── slides.py
│       │   ├── upload.py
│       │   └── tiles.py
│       ├── services/
│       │   ├── __init__.py
│       │   └── tile_engine.py
│       └── utils/
│           ├── __init__.py
│           └── storage.py
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── tsconfig.json
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── index.css
│       ├── api/
│       │   └── client.ts
│       ├── types/
│       │   └── index.ts
│       └── components/
│           ├── layout/
│           │   └── Layout.tsx
│           ├── dashboard/
│           │   ├── CaseTable.tsx
│           │   └── CaseDetail.tsx
│           ├── upload/
│           │   └── UploadForm.tsx
│           ├── blocks/
│           │   └── BlockForm.tsx
│           └── viewer/
│               ├── ViewerPage.tsx
│               ├── WSIViewer.tsx
│               ├── ScaleBar.tsx
│               └── SlideInfo.tsx
└── docs/
    ├── context_snapshot.md
    └── PHASE1_PLAN.md
```

---

## 6 Mandatory Upload Fields

1. **Case ID** — Text, unique per case
2. **Block ID** — Text, unique per block within case
3. **Slide ID** — Text, unique per slide within case
4. **Test Name** — Text (e.g., "H&E", "IHC")
5. **Stain** — Text (e.g., "H&E", "CD3")
6. **Organ System** — Text (e.g., "Lung", "Colon")

---

## OpenSeadragon Configuration (Key Settings)

- `tileSources`: `${API_URL}/iiif/${slideId}/info.json`
- `immediateRender: true`
- `imageLoaderLimit: 10`
- `maxZoomPixelRatio: 2`
- `showNavigator: true`, `navigatorPosition: 'BOTTOM_RIGHT'`, `navigatorSizeRatio: 0.15`
- `timeout: 60000`

---

## Risks & Mitigations

| Risk | Mitigation |
|------|-------------|
| .jp2 file not found for testing | Use public sample .jp2 or create minimal test file |
| libvips build fails in Docker | Use python:3.11-slim + apt-get libvips-dev |
| Vite proxy not reaching backend | Ensure backend host is `backend` in docker-compose network |
| OpenSeadragon IIIF CORS | Backend must set ALLOWED_ORIGINS for localhost:3000 |

---

## Questions for You

1. **Sample .jp2 file:** Do you have a .jp2 whole-slide image for testing? If not, we can use a placeholder or I can suggest where to obtain one.

2. **Port conflicts:** Are ports 3000 and 8000 free on your machine?

3. **Approval:** Does this plan look correct? Any changes before I start writing code?
