# NGP — PHASE 5: INTEROPERABILITY
## One-Shot Agent Context File

---

## Prerequisites
- Phases 1–4 complete
- IIIF tile serving already working (built in Phase 1)
- Annotation export already working for QuPath/DSA (built in Phase 2)

## What This Phase Adds to the UI

An Export Center page, IIIF sharing button on slides, import functionality, API documentation page, and CSV/Excel export for research data.

**Note:** Much of Phase 5 is already partially done from earlier phases. IIIF was built in Phase 1. QuPath/DSA export was built in Phase 2. This phase deepens and completes those integrations.

---

## New/Enhanced Features

### 1. IIIF Presentation API (adds to Phase 1's Image API)

Phase 1 built: `/iiif/{slide_id}/info.json` (Image API)
Phase 5 adds: `/iiif/manifest/{case_id}` (Presentation API)

```python
@router.get("/iiif/manifest/{case_id}")
async def iiif_manifest(case_id: str):
    """IIIF Presentation API 3.0 manifest for a case."""
    case = await get_case_with_slides(case_id)
    return {
        "@context": "http://iiif.io/api/presentation/3/context.json",
        "id": f"{BASE_URL}/iiif/manifest/{case_id}",
        "type": "Manifest",
        "label": {"en": [f"Case {case.case_id}"]},
        "items": [slide_to_canvas(s) for s in case.slides]
    }
```

### 2. Export Center Page

New route: `/export`

Features:
- Select cases (checkboxes in a table)
- Choose format: QuPath Project | DSA Annotations | GeoJSON | CSV | Full Archive (.ngp)
- Download

### 3. QuPath Round-Trip (Deep)

**Export:** Full QuPath project structure (not just annotations)
**Import:** Read QuPath GeoJSON → create annotations on correct slides

### 4. Bulk Archive (.ngp format)

A `.ngp` file is a ZIP:
```
case-export.ngp (ZIP)
├── manifest.json
├── case.json
├── blocks.json
├── slides/
│   ├── slide-001.json (metadata only — WSI files are large)
│   └── slide-002.json
├── annotations/
│   └── slide-001-annotations.geojson
├── predictions/
│   └── slide-001-cellpose.geojson
├── gross/
│   └── model.glb
└── cut_planes.json
```

Option to include WSI files (warning: can be very large).

### 5. CSV Export

```
Case ID, Slide ID, Block ID, Test, Stain, Organ, Staging, 
AI Model, Cell Count, Tumor Probability, Hotspot Score
```

### 6. API Documentation + Keys

FastAPI auto-generates Swagger at `/docs`. Add:
- API key generation (simple token in SQLite)
- Rate limiting middleware
- Usage examples in docs

---

## New Backend Endpoints

```
GET    /iiif/manifest/{case_id}          → IIIF Presentation manifest
GET    /api/export/qupath-project/{case_id} → Full QuPath project ZIP
POST   /api/import/qupath                 → Import QuPath annotations
GET    /api/export/archive/{case_id}      → Full .ngp archive
POST   /api/import/archive                → Import .ngp archive
GET    /api/export/csv?case_ids=          → CSV of metadata + AI results
POST   /api/keys                          → Generate API key
GET    /api/keys                          → List API keys
```

---

## Frontend Components to Add

1. **ExportCenter.tsx** — /export page with case selector + format chooser
2. **IIIFShareButton.tsx** — on viewer, copies IIIF manifest URL
3. **ImportPanel.tsx** — drag-drop import for QuPath annotations and .ngp archives
4. **APIDocsLink.tsx** — nav link to /docs (Swagger)

---

## Critical Rules

- IIIF Presentation API manifest must be valid and loadable in Mirador
- QuPath export must produce files that open correctly in QuPath 0.5+
- .ngp archive import must restore a complete case on a fresh NGP instance
- CSV export must be valid UTF-8 CSV that opens in Excel without encoding issues
- API keys stored hashed in SQLite (never plain text)
