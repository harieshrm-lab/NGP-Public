# NGP — Agent Safety & Project Rules
## For Cursor, Claude Code, or any AI Coding Agent

---

## Project Identity

- **Name:** NGP (Nex Gen Pathology Platform)
- **Primary image format:** .jp2 (JPEG2000) — served directly, never converted
- **Architecture:** 2 Docker containers (backend + frontend), SQLite, local AI in Docker

---

## Technology Constraints — STRICTLY ENFORCED

### Backend
- **Framework:** FastAPI (NOT Flask, NOT Django)
- **Database:** SQLite + aiosqlite (NOT PostgreSQL, NOT MySQL)
- **Image processing:** libvips via pyvips (NOT PIL/Pillow for WSI, NOT tiatoolbox)
- **Tile protocol:** IIIF Image API 3.0 (NOT DZI)
- **Background tasks:** FastAPI BackgroundTasks (NOT Celery, NOT Redis)
- **3D compute:** Local (TripoSR) in Docker
- **AI compute:** Local (Cellpose-SAM, tissue classifier) in Docker
- **Validation:** Pydantic v2
- **Testing:** pytest + httpx

### Frontend
- **Build tool:** Vite (NOT Create React App, NOT webpack directly)
- **Framework:** React 18+ functional components ONLY (NO class components)
- **Language:** TypeScript strict mode (NO plain JavaScript)
- **Styling:** Tailwind CSS (NOT styled-components, NOT CSS modules, NOT Material UI)
- **WSI viewer:** OpenSeadragon with IIIF tile source
- **3D viewer:** React Three Fiber + drei
- **HTTP client:** axios
- **Table:** @tanstack/react-table

### Infrastructure
- **Docker containers:** 2 ONLY (backend + frontend). No PostgreSQL container. No Redis container.
- **Database:** SQLite file inside the data volume
- **Environment variables** for all configuration
- **No hardcoded paths, URLs, or credentials**

---

## Key Architectural Rules

1. **.jp2 files are NEVER converted** — tiles served directly via libvips region decode + file cache
2. **`access="sequential"`** on ALL pyvips file reads
3. **Original files ALWAYS preserved** — never modify or delete uploaded files
4. **All coordinates in slide pixel space** (level 0, full resolution)
5. **All annotations as GeoJSON** — compatible with QuPath, DSA
6. **Annotations and predictions are versioned** — never overwrite, always create new version
7. **IIIF Image API 3.0** for tile serving — OpenSeadragon connects via info.json
8. **Local AI in Docker** — Cellpose-SAM, tissue classifier, 3D reconstruction
9. **SQLite for data** — upgradeable to PostgreSQL via config change (not code change)
10. **Two containers** — backend + frontend. That's it.

---

## Project Directory Structure

```
ngp/
├── .cursorrules / CLAUDE.md
├── docker-compose.yml
├── .env.example
│
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   └── app/
│       ├── main.py
│       ├── config.py
│       ├── database.py
│       ├── models/
│       │   ├── __init__.py
│       │   ├── case.py
│       │   ├── block.py
│       │   ├── slide.py
│       │   ├── annotation.py
│       │   ├── prediction.py
│       │   └── gross_specimen.py
│       ├── schemas/
│       │   ├── case.py
│       │   ├── block.py
│       │   ├── slide.py
│       │   └── annotation.py
│       ├── api/
│       │   ├── cases.py
│       │   ├── blocks.py
│       │   ├── slides.py
│       │   ├── upload.py
│       │   ├── tiles.py          # IIIF tile serving
│       │   ├── annotations.py    # Phase 2
│       │   ├── gross.py          # Phase 3
│       │   ├── predictions.py    # Phase 4
│       │   ├── export.py         # Phase 5
│       │   ├── genomics.py       # Phase 6
│       │   └── auth.py           # Phase 6
│       ├── services/
│       │   ├── tile_engine.py    # libvips region decode + cache
│       │   ├── metadata.py       # Slide metadata extraction
│       │   ├── hotspot.py        # Phase 2: classical analysis
│       │   ├── inference.py     # Cellpose-SAM, tissue classifier
│       │   └── export.py         # QuPath/DSA/CSV formatters
│       └── utils/
│           ├── storage.py
│           └── geojson.py
│
├── frontend/
│   ├── Dockerfile
│   ├── package.json
│   ├── vite.config.ts
│   ├── tailwind.config.js
│   ├── tsconfig.json
│   └── src/
│       ├── App.tsx
│       ├── api/client.ts
│       ├── types/
│       ├── components/
│       │   ├── layout/Layout.tsx
│       │   ├── dashboard/CaseTable.tsx
│       │   ├── dashboard/CaseDetail.tsx
│       │   ├── upload/UploadForm.tsx
│       │   ├── viewer/WSIViewer.tsx
│       │   ├── viewer/AnnotationToolbar.tsx    # Phase 2
│       │   ├── viewer/AnnotationPanel.tsx      # Phase 2
│       │   ├── viewer/PredictionOverlay.tsx    # Phase 4
│       │   ├── threed/SpecimenViewer.tsx       # Phase 3
│       │   ├── export/ExportCenter.tsx         # Phase 5
│       │   ├── genomics/VariantTable.tsx       # Phase 6
│       │   └── auth/LoginPage.tsx              # Phase 6
│       └── hooks/
│
└── docs/
    ├── 00_NGP_MASTER_PLAN.md
    ├── 01_PHASE1_FOUNDATION.md
    ├── 02_PHASE2_ANNOTATIONS.md
    ├── 03_PHASE3_3D_VIEWER.md
    ├── 04_PHASE4_AI_MODELS.md
    ├── 05_PHASE5_INTEROP.md
    ├── 06_PHASE6_MULTIMODAL.md
    └── 07_AGENT_RULES.md
```

---

## Phase 4 (AI) — Current State

- Algorithms: Cellpose-SAM, Watershed (skimage.segmentation.watershed), Voronoi (blob_log + dedup). No auto-start; Start/Cancel via UI. Run from Annotation Panel or right-click on polygon. See `docs/context_snapshot.md` §10.

---

## Common Pitfalls to Avoid

| Pitfall | Prevention |
|---------|------------|
| Converting .jp2 to another format | NEVER convert — serve tiles directly |
| Using PostgreSQL | Use SQLite + aiosqlite |
| Using Celery + Redis | Use FastAPI BackgroundTasks |
| Using Create React App | Use Vite |
| Using DZI tile format | Use IIIF Image API 3.0 |
| Running 3D reconstruction in cloud | Use local (Docker) |
| Storing tiles in database | Tiles on filesystem cache only |
| Hardcoded file paths | Environment variables |
| Synchronous database access | Always async (aiosqlite) |
| Using PIL/Pillow for WSI tiles | Use pyvips |
| Class-based React components | Functional components only |
| Missing RGBA → RGB flattening | Always flatten before JPEG encode |
