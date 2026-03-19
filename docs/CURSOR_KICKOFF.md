# NGP — Cursor Kickoff Prompt for Phase 1
## Attach docs/00_NGP_MASTER_PLAN.md + docs/01_PHASE1_FOUNDATION.md + docs/07_AGENT_RULES.md
## Then copy everything below this line into Cursor chat

---

Read the three attached docs completely before writing any code.

We are building NGP (Nex Gen Pathology Platform) — Phase 1: Foundation.
Architecture: 2 Docker containers, SQLite, IIIF tile serving directly from .jp2 files.

Build in this exact order. After each chunk, pause for me to verify.

CHUNK 1 — INFRASTRUCTURE
Create:
- docker-compose.yml (2 services: backend port 8000, frontend port 3000, shared volume app_data:/data)
- backend/Dockerfile (Python 3.11-slim + libvips-dev + libopenslide-dev + openslide-tools + libspatialite-dev)
- backend/requirements.txt (fastapi[all], uvicorn[standard], pyvips, openslide-python, sqlalchemy[asyncio], aiosqlite, python-multipart, httpx, pydantic>=2.0, Pillow, python-dotenv)
- frontend/Dockerfile (Node 20-alpine, Vite dev server)
- frontend/package.json (Vite + React 18 + TypeScript + Tailwind + OpenSeadragon + @tanstack/react-table + axios + react-router-dom + react-dropzone)
- frontend/vite.config.ts (proxy /api and /iiif to http://backend:8000)
- .env.example
- backend/app/main.py with /health returning 200
VERIFY: docker-compose up --build starts both services.

CHUNK 2 — DATABASE + MODELS
Create:
- backend/app/config.py (Settings via pydantic BaseSettings)
- backend/app/database.py (async SQLite engine, create_all on startup, WAL mode)
- backend/app/models/ (Case, Block, Slide, GrossSpecimen, Annotation, AIPrediction — all with TEXT UUIDs as PKs)
- backend/app/schemas/ (Pydantic v2 create/response models for Case, Block, Slide)
- backend/app/api/cases.py (GET list with counts, GET detail, POST, PUT)
- backend/app/api/blocks.py (GET, POST with image)
- backend/app/api/slides.py (GET list, GET by id)
- Wire routers in main.py
VERIFY: POST /api/cases creates case. GET /api/cases returns it. Swagger at /docs works.

CHUNK 3 — TILE ENGINE + UPLOAD
This is the most critical chunk. The tile engine must be fast.
Create:
- backend/app/services/tile_engine.py (TileEngine class: get_slide_info, get_tile with file cache, get_iiif_info — see Phase 1 doc for exact implementation)
- backend/app/api/tiles.py (GET /iiif/{slide_id}/info.json, GET /api/tiles/{slide_id}/{level}/{col}_{row}.jpeg)
- backend/app/api/upload.py (POST /api/upload: validate 6 mandatory fields, auto-detect case, save .jp2, extract metadata, create slide with status='ready' IMMEDIATELY)
- backend/app/utils/storage.py (file save/read abstraction)
VERIFY: Upload a .jp2 → status='ready' in < 5 seconds. /iiif/{id}/info.json returns valid JSON. /api/tiles/{id}/0/0_0.jpeg returns a tile.

CHUNK 4 — FRONTEND SCAFFOLD + DASHBOARD
Create:
- Vite + React + TS + Tailwind setup (tailwind.config.js, postcss.config.js, tsconfig.json)
- frontend/src/App.tsx with routes: / /cases/:id /viewer/:id /upload
- frontend/src/api/client.ts (typed axios functions)
- frontend/src/types/ (interfaces matching Pydantic schemas)
- frontend/src/components/layout/Layout.tsx (nav header with NGP logo/name)
- frontend/src/components/dashboard/CaseTable.tsx (sortable table with search)
- frontend/src/components/dashboard/CaseDetail.tsx (metadata, blocks, slides)
- frontend/src/components/upload/UploadForm.tsx (dropzone + 6 mandatory fields + validation + case auto-detect)
- frontend/src/components/blocks/BlockForm.tsx (add block with image)
VERIFY: Dashboard loads at localhost:3000. Upload form validates fields. Upload .jp2 → appears in dashboard. Case detail shows blocks and slides.

CHUNK 5 — WSI VIEWER
Create:
- frontend/src/components/viewer/WSIViewer.tsx (OpenSeadragon with IIIF source, thumbnail navigator, zoom/home/fullscreen controls, keyboard shortcuts, cleanup on unmount)
- frontend/src/components/viewer/ScaleBar.tsx (using slide um_per_pixel)
- frontend/src/components/viewer/SlideInfo.tsx (stain, test, magnification overlay)
- frontend/src/components/viewer/ViewerPage.tsx (fetches slide data, renders viewer)
VERIFY: Click slide → viewer opens. Zoom to max → no blur, no gaps. Click thumbnail → jumps. Scale bar visible.

CHUNK 6 — POLISH
- Empty states ("No cases yet" with upload CTA)
- Loading states (skeletons on dashboard, spinner on viewer)
- Error handling (upload fails, tile 404, API errors)
- Case auto-detection (same Case ID → links to existing case)
- Block management (add block with photo + storage location)
- Responsive layout (works on different screen sizes)
VERIFY: All items on the Phase 1 visible deliverables checklist pass.

RULES:
- .jp2 NEVER converted. Tiles served directly via libvips.
- IIIF Image API 3.0 (not DZI)
- SQLite via aiosqlite (not PostgreSQL)
- 2 Docker containers only
- No Celery, no Redis
- Vite, not CRA
- Functional React components, TypeScript strict, Tailwind only

Start with Chunk 1. Go.
