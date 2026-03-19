# NGP (Nex Gen Pathology Platform) — Project Rules
# Cursor reads this file automatically every session.

## Read First
Before ANY code: read docs/00_NGP_MASTER_PLAN.md, then the current phase doc, then docs/07_AGENT_RULES.md

## Current Phase
PHASE 1 — Foundation (update this as you progress)

## Stack (ENFORCED — no exceptions)
- Backend: FastAPI + aiosqlite + pyvips + libvips
- Frontend: Vite + React 18 + TypeScript strict + Tailwind CSS + OpenSeadragon
- Database: SQLite (NOT PostgreSQL)
- Tile serving: IIIF Image API 3.0 from .jp2 directly via libvips (NOT DZI)
- Containers: 2 only — backend + frontend (NOT 5)
- 3D/AI compute: Local in Docker (Cellpose-SAM, TripoSR)
- Background tasks: FastAPI BackgroundTasks (NOT Celery)

## NEVER use
Flask, Django, PostgreSQL, MySQL, Celery, Redis, Create React App, webpack,
DZI tiles, PIL/Pillow for WSI, tiatoolbox, styled-components, class components,
local COLMAP, format conversion for .jp2 files

## Core Rules
- .jp2 tiles served directly via libvips region decode + file cache
- access="sequential" on all pyvips reads
- IIIF Image API 3.0 for tile protocol
- All annotations as GeoJSON
- All coordinates in slide pixel space (level 0)
- Environment variables for all config
- Original uploaded files never modified or deleted
- Annotations and predictions versioned (never overwrite)
