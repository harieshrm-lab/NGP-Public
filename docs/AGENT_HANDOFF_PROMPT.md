# Complete Handoff Prompt for Next Agent — NGP (Nex Gen Pathology Platform)

**Copy everything below the line into your first message to the next Cursor agent, or tell the agent: "Read docs/AGENT_HANDOFF_PROMPT.md and follow the instructions there."**  
Context docs (`context_snapshot.md`, `agentcontext.md`) are account-agnostic — safe to use after switching accounts.

---

## Instructions for the next agent

You are continuing development of **NGP (Nex Gen Pathology Platform)**, a digital pathology AI application. The project is in **Phase 4 — AI Models (IN PROGRESS)**. Your job is to absorb the context below, then proceed with the suggested next steps (or whatever the user asks).

**Before writing any code:**

1. Read **`.cursorrules`** (Cursor loads it automatically).
2. Read **`docs/00_NGP_MASTER_PLAN.md`** for the full 6-phase plan and architecture.
3. Read **`docs/context_snapshot.md`** in full — it is the single source of truth. Section 10 is the current Phase 4 state.
4. Read **`docs/04_PHASE4_AI_MODELS.md`** for Phase 4 spec and implemented behaviour.
5. Read **`docs/07_AGENT_RULES.md`** for technology constraints and pitfalls.

**Optional for depth:** `docs/agentcontext.md` (handoff context, API list, known issues), `docs/PHASE4_PLAN.md` (Phase 4 build plan and implemented summary).

---

## What NGP is

- **Digital pathology platform:** Upload whole-slide images (.jp2), view at full resolution, annotate regions, run AI (cell detection, etc.), export to QuPath/DSA.
- **Architecture:** 2 Docker containers (backend + frontend), SQLite, **all AI runs locally in Docker** — no cloud API keys.
- **Stack (ENFORCED):** Backend: FastAPI + aiosqlite + pyvips + libvips. Frontend: Vite + React 18 + TypeScript strict + Tailwind CSS + OpenSeadragon. IIIF Image API 3.0 for tiles (not DZI). Never use: Flask, Django, PostgreSQL, Celery, Redis, Create React App, webpack, PIL/Pillow for WSI, DZI, styled-components, class components.

---

## Current phase: Phase 4 — AI Models

### What is already implemented

- **Algorithms (backend):**
  - **cellpose-sam** — Cellpose-SAM for cell segmentation (default).
  - **watershed** — Classical: Otsu + distance transform + `skimage.segmentation.watershed` with `peak_local_max` markers.
  - **voronoi** — Blob detection (`skimage.feature.blob_log`) → centroid circles; dedup and scale to slide space.
  - **voronoi-cv** — OpenCV-only: Otsu → distance transform → local maxima → centroid circles.
  - **ki67** — H-DAB deconvolution + nuclei watershed; mean DAB → positive/negative; ki67_index and class_counts.
  - **histoplus** — CellViT cell type classification on annotation region (tumor, lymphocyte, etc.); tile inference via `app/model/loader.py` + `run_histoplus` in inference.py.
  - Tissue Classifier — placeholder (empty result).

- **API:**  
  `POST /api/predictions` creates a prediction with status **pending** (does NOT start).  
  `POST /api/predictions/{id}/start` starts it.  
  `POST /api/predictions/{id}/cancel` requests cancellation.  
  GET by id, GET list by slide_id, DELETE. Built-in model IDs: `cellpose-sam`, `watershed`, `voronoi`, `voronoi-cv`, `ki67`, `histoplus`.  
  `POST /api/infer_tile` — HistoPLUS tile-level inference (image/base64 → cells + mask).

- **No auto-start:** Predictions are never started automatically (no analysis on upload or on create). User must explicitly click **Start** in the pending modal (or equivalent).

- **How the user runs AI:**
  1. **Annotation Panel (right side):** Each annotation has a **Run** button (Cellpose-SAM) and a **⋯** algorithm dropdown (Cellpose-SAM, Watershed, Voronoi, Voronoi-CV, Ki67, HistoPLUS). Creating a prediction shows a **pending** modal with **Start** and **Cancel**.
  2. **Right-click (PC) or double-click (Mac) on a polygon** in the viewer → **Run Algos** context menu → same algorithms. Same pending → Start/Cancel flow. (Browser context menu may still appear; capture-phase listeners are used to reduce it.)

- **UI details:** There is **no top-level "Run AI" button** in the viewer. `RunAIPanel.tsx` exists but is not rendered in `ViewerPage.tsx`. Prediction overlay uses **muted blue** (#06b6d4). Legacy green pointer annotations and prediction-type annotations are **hidden** in the annotation overlay (so old green lines do not clutter the view). Annotation tools: **Polygon, Rectangle, Freehand, Measure** — **Wand tool was removed** per user request.

- **Backend files:**  
  `backend/app/services/inference.py` — `run_inference_cellpose`, `run_watershed_count`, `run_voronoi_count`, `run_voronoi_cv`, `run_ki67`, `run_histoplus`, `masks_to_geojson`, `_get_bbox_from_geojson`, `_filter_cells_inside_region`.  
  `backend/app/api/predictions.py` — create (pending), start, cancel, get, list, delete; model branches for all built-in IDs; on summary.error stores status=failed; creates `Annotation` rows per feature.  
  `backend/app/model/loader.py` — HistoPLUS CellViT singleton; `get_segmentor()`, `get_segmentor_load_error()`.  
  `backend/app/api/histoplus_tile.py` — `POST /api/infer_tile` for tile-level HistoPLUS.

---

## Known issues / technical debt

1. **Right-click** on an annotation may still open the **browser context menu** instead of the app’s "Run Algos" menu — fallback is to use the **Annotation Panel Run / ⋯**.
2. **Algorithm picker** in the panel uses `window.prompt` — should be replaced with a **dropdown** for better UX.
3. **Legacy green pointer / prediction annotations** are hidden in the overlay but still in the DB; user may want a **bulk-delete** option.
4. **Voronoi/Watershed** may need parameter tuning (thresholds, min_sigma, max_sigma, dedup radius) for accuracy.
5. **Cancellation** is cooperative (status flag); for instant stop, jobs would need to run in a subprocess and be killed (not yet done).
6. No user authentication (Phase 6). Annotations use hard delete. No WebSocket for cross-tab updates.

---

## How to run the project

```bash
cd ngp
docker-compose up
# Frontend: http://localhost:3000
# Backend:  http://localhost:8000
```

Without Docker:

```bash
# Backend
cd backend && pip install -r requirements.txt requirements-ai.txt && uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend && npm install && npm run dev
```

---

## What to do next (prioritized)

1. **Replace the algorithm picker** in the Annotation Panel with a **dropdown** (Cellpose-SAM, Watershed, Voronoi) instead of `window.prompt`.
2. **Improve right-click reliability** so the app’s "Run Algos" menu appears instead of the browser menu when the user right-clicks on an annotation polygon (e.g. ensure capture-phase handling and correct hit-testing).
3. **Optional:** Add a **bulk-delete** or **bulk-hide** for legacy prediction/pointer annotations (e.g. by `annotation_type` or color).
4. **Optional:** Expose **Voronoi/Watershed parameters** (e.g. min_sigma, max_sigma, threshold, min_area) in the UI or in the pending modal.
5. **Optional:** Stronger **cancellation** — run inference in a subprocess and kill it on cancel for immediate stop.

**Then:** Proceed with any specific request from the user (e.g. new feature, bug fix, or move toward Phase 5).

---

## Key file locations

| Area | Path |
|------|------|
| Project rules (auto-read) | `.cursorrules` |
| Phase 4 state & APIs | `docs/context_snapshot.md` §10 |
| Phase 4 spec | `docs/04_PHASE4_AI_MODELS.md` |
| Inference (Cellpose, Watershed, Voronoi) | `backend/app/services/inference.py` |
| Predictions API (create, start, cancel) | `backend/app/api/predictions.py` |
| Annotation overlay (context menu, Run Algos) | `frontend/src/components/viewer/AnnotationOverlay.tsx` |
| Annotation panel (Run, ⋯, modals) | `frontend/src/components/viewer/AnnotationPanel.tsx` |
| Prediction overlay (blue polygons) | `frontend/src/components/viewer/PredictionOverlay.tsx` |
| Viewer page (no RunAIPanel) | `frontend/src/components/viewer/ViewerPage.tsx` |
| API client (predictions create, start, cancel) | `frontend/src/api/client.ts` |

---

## One-sentence summary

NGP is a digital pathology app (FastAPI + React, SQLite, 2 containers) in Phase 4; Cellpose-SAM, Watershed, and Voronoi run locally with no auto-start; the user runs AI from the Annotation Panel (Run / ⋯) or right-click on a polygon (Run Algos), then clicks Start in the pending modal — your job is to continue from this state and do the "What to do next" items or whatever the user asks.
