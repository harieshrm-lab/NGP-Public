# NGP — Nex Gen Pathology Platform
## Master Build Plan

---

## What Is NGP?

NGP is a Digital Pathology AI Platform that connects gross specimens, microscopic slides, AI analysis, and genomic data through a unified case-based system. It runs on any laptop, scales to cloud, and gives pathologists a complete digital workflow from specimen receipt to integrated diagnosis.

**Primary image format:** .jp2 (JPEG2000) — served directly, no conversion
**Secondary format (future):** .svs — served via OpenSlide on-demand
**3D reconstruction:** Local (TripoSR) or direct .glb upload
**AI inference:** Local (Cellpose-SAM, tissue classifier) — runs in Docker on any host

---

## Technology Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **Backend** | FastAPI (Python 3.11) | Lightweight, async, native to all ML libraries |
| **Frontend** | Vite + React 18 + TypeScript + Tailwind | Fast builds, tiny bundles, modern DX |
| **Database** | SQLite + aiosqlite | Zero config, ~2MB idle, file-portable, fast reads |
| **Image Engine** | libvips (+ OpenSlide loader for .svs) | Native JPEG2000 region decode, fast, low memory |
| **Tile Protocol** | IIIF Image API 3.0 | Open standard, OpenSeadragon native support |
| **WSI Viewer** | OpenSeadragon | Industry standard deep-zoom viewer |
| **3D Viewer** | Three.js + React Three Fiber | Web-native 3D |
| **3D Compute** | Local (TripoSR) | Runs in Docker on host |
| **AI Compute** | Local (Cellpose-SAM, tissue classifier) | Runs in Docker, portable |
| **Containers** | Docker Compose (2 containers) | Cross-platform portability |
| **Annotations** | GeoJSON in SQLite | Compatible with QuPath, DSA, spatial queries |

**Idle RAM: ~300MB | Containers: 2 | Slide viewable after upload: < 3 seconds**

---

## The Case Spine (Data Model)

Every feature in every phase reads and writes through this hierarchy:

```
Case (Case ID — mandatory, the universal key)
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

## Phase Overview

| Phase | Name | Weeks | What You Can SEE and USE When Done |
|-------|------|-------|-------------------------------------|
| **1** | Foundation | 1–3 | Upload .jp2 slides, manage cases, view WSIs with smooth zoom |
| **2** | Annotations & Hotspots | 4–6 | Draw on slides, AI wand selection, auto-detected hotspots, export to QuPath |
| **3** | 3D Gross Viewer | 7–9 | Upload specimen photos, get 3D model back, mark block cuts, navigate to slides |
| **4** | AI Models | 10–13 | Run cell detection, see heatmaps overlaid on slides, count cells |
| **5** | Interoperability | 14–16 | Open slides in external IIIF viewers, full QuPath/DSA round-trip, bulk export |
| **6** | Multi-Modal & Maturity | 17–22 | Genomics panel, integrated reports, user roles, cloud deployment |

---

## PHASE 1: FOUNDATION
### *Upload slides, manage cases, view WSIs*

### What You Will See When Done

When you open **localhost:3000** in your browser after `docker-compose up`:

1. **Dashboard page** — A clean table showing all your cases. Empty at first with a welcome message and "Upload Your First Slide" button.

2. **Upload page** — A form where you:
   - Drag and drop a .jp2 file
   - Fill in Case ID, Block ID, Slide ID, Test Name, Stain, Organ System
   - Click Upload
   - Within 3 seconds, you're redirected to the viewer

3. **WSI Viewer page** — Your .jp2 slide at full resolution:
   - Smooth zoom from overview to maximum magnification
   - No blurry tiles, no white gaps, no lag
   - Thumbnail navigator in bottom-right corner — click anywhere on it to jump
   - Scale bar showing real dimensions
   - Slide info overlay (stain, test, magnification)

4. **Case Detail page** — Click any case in the dashboard:
   - See all metadata (organ system, clinical notes, staging)
   - List of blocks with their images and storage locations
   - List of slides per block — click any slide to open in viewer
   - Buttons to "Add Block" and "Upload Slide"

5. **Case auto-detection** — Upload a second slide with the same Case ID:
   - System recognizes the case, pre-fills metadata
   - New slide appears under the same case

### Visible Deliverables Checklist — Phase 1

Open your browser and verify each:

```
□ localhost:3000 loads the dashboard
□ Dashboard shows "Upload Your First Slide" when empty
□ Upload page has a file dropzone and 6 mandatory fields
□ Submitting without mandatory fields shows validation errors
□ Uploading a .jp2 file completes in < 5 seconds
□ After upload, slide appears in dashboard table
□ Clicking the slide opens the WSI viewer
□ Viewer shows the full slide at overview zoom
□ Zooming to max shows individual cells (no blur, no gaps)
□ Thumbnail navigator is visible in bottom-right
□ Clicking on thumbnail jumps the main view to that location
□ Scale bar is visible and shows micron measurements
□ Slide info shows stain and test name
□ Case detail page shows blocks and slides
□ Uploading a second slide with same Case ID links to existing case
□ Adding a new block with a photo works
□ Block shows storage location
```

---

## PHASE 2: ANNOTATIONS & HOTSPOTS
### *Draw on slides, AI-assisted selection, automatic hotspot detection*

### What You Will See When Done

Open any slide in the viewer. You now see:

1. **Annotation Toolbar** (left side or top):
   - **Wand tool** — Click on a tissue structure. Within 2 seconds, an AI-generated boundary appears around it (region growing). You can accept, adjust, or reject it.
   - **Polygon tool** — Click to place vertices, double-click to close. Draw around any region.
   - **Rectangle tool** — Click and drag to draw a box.
   - **Freehand tool** — Draw with your mouse like a pen.
   - **Measurement tool** — Click two points, see distance in microns.

2. **Annotation Panel** (right side):
   - List of all annotations on this slide
   - Each has a label, description, color
   - Toggle visibility on/off per annotation
   - Toggle ALL annotations on/off
   - Click annotation in list → viewer zooms to it

3. **Hotspot Markers on Thumbnail**:
   - After upload, the system automatically finds the most cellular/active regions
   - Colored dots appear on the thumbnail navigator
   - Click a dot → viewer jumps to that hotspot
   - A "Hotspots" panel lists them with scores

4. **Export Button**:
   - Click Export → choose QuPath or DSA format
   - Downloads a file you can import directly into QuPath or DSA

### Visible Deliverables Checklist — Phase 2

```
□ Annotation toolbar is visible when viewing a slide
□ Wand tool: click on a gland/structure → boundary appears in < 3 seconds
□ Wand result can be edited (move vertices) before saving
□ Polygon tool: draw a polygon with 6+ vertices → saves correctly
□ Rectangle tool: drag to draw → saves correctly
□ Freehand tool: draw freehand → saves correctly
□ Measurement tool: click two points → shows distance in µm
□ Every annotation can have a label, description, and color
□ Annotations persist after page reload
□ Annotation panel shows all annotations for current slide
□ Clicking annotation in panel zooms viewer to it
□ Toggle individual annotation visibility works
□ Toggle all annotations on/off works
□ Hotspot markers appear on thumbnail for H&E slides
□ Clicking a hotspot marker jumps to a high-cellularity region
□ Export → QuPath: file downloads, opens correctly in QuPath
□ Export → DSA: file downloads, valid DSA JSON format
```

---

## PHASE 3: 3D GROSS SPECIMEN VIEWER
### *Upload photos, get a 3D model, mark where blocks were cut*

### What You Will See When Done

Navigate to any case. You now see:

1. **"Upload Gross Photos" button** on the case detail page

2. **After uploading photos and clicking "Generate 3D Model"**:
   - A progress indicator shows "Generating 3D model..."
   - Local 3D reconstruction (30-90 seconds depending on photo count)
   - When done, a 3D model appears embedded in the case page

3. **3D Viewer**:
   - Your specimen as a textured 3D model
   - Rotate by dragging, zoom with scroll, pan with right-click
   - Lighting looks natural

4. **Block Cut Marking**:
   - Click "Mark Cut" tool
   - Draw a cut plane on the 3D model
   - Assign it to a Block ID from a dropdown
   - Cut plane appears as a colored semi-transparent plane on the model

5. **3D → Slide Navigation**:
   - Click a cut plane on the 3D model
   - A popup shows the block and its slides
   - Click a slide → opens in WSI viewer
   - Complete path: 3D model → cut plane → block → slide → microscopic view

6. **Direct Upload**:
   - "Upload 3D Model" button accepts .glb/.obj/.stl files
   - For labs that have their own 3D scanning equipment

### Visible Deliverables Checklist — Phase 3

```
□ "Upload Gross Photos" button visible on case detail page
□ Can upload 1 photo → "Generate 3D" → model appears (single photo mode)
□ Can upload 8+ photos → "Generate 3D" → textured model appears
□ Progress indicator shows during 3D processing
□ 3D model is interactive: rotate, zoom, pan work smoothly
□ "Mark Cut" tool lets you draw a plane on the model
□ Cut plane can be assigned to a Block ID
□ Clicking a cut plane shows linked block and slides
□ Clicking a slide from the cut plane popup opens the WSI viewer
□ "Upload 3D Model" accepts .glb file and displays it
□ 3D model thumbnail appears on the case detail page
□ Dashboard table shows "3D Model: Available" for cases that have one
□ Measurement tool works on 3D model (click two points → distance)
```

---

## PHASE 4: AI MODELS
### *Run AI analysis on slides, see results overlaid*

**Current implementation (2026-02-23):** Run from **Annotation Panel** (Run / ⋯ per annotation) or **right-click/double-click** on a polygon → Run Algos menu (Cellpose-SAM, Watershed, Voronoi). No top-level Run AI button. Predictions are created as **pending** and only run when user clicks **Start**. Cancel via **Stop** in modal. See `docs/context_snapshot.md` §10 and `docs/04_PHASE4_AI_MODELS.md`.

### What You Will See When Done

Open any slide in the viewer. You now see:

2. **Annotation Panel** — each annotation has **Run** (Cellpose-SAM) and **⋯** (choose Watershed/Voronoi). Or **right-click/double-click** on polygon → **Run Algos** → Cellpose-SAM, Watershed, or Voronoi. Prediction is created **pending**; user clicks **Start** in modal (or **Cancel**).

3. **Progress / Result modal**:
   - "Analyzing... 23% complete (est. 2 min remaining)"
   - You can navigate away — job continues in background
   - Notification when complete

4. **Results Overlay**:
   - Cell detection: individual cell outlines appear as colored contours on the slide
   - Tissue classifier: semi-transparent heatmap overlay (blue = normal, red = tumor)
   - Click any detected cell → popup shows: cell type, confidence score
   - Summary bar: "342 cells detected (180 lymphocytes, 120 tumor, 42 stromal)"

5. **Layer Controls**:
   - Toggle each AI result layer on/off
   - Adjust opacity slider
   - Multiple models can run on the same slide — each gets its own layer

6. **Model Registry page** (accessible from main nav):
   - Lists all available models
   - "Add Custom Model" button with documentation link

### Visible Deliverables Checklist — Phase 4

```
□ Run available from Annotation Panel (Run / ⋯) or right-click on polygon (Run Algos)
□ At least Cellpose-SAM, Watershed, Voronoi selectable; prediction created pending, then Start
□ Selecting algorithm + Start runs the job (no auto-start)
□ Progress indicator shows percentage and estimated time
□ After completion, cell contours appear overlaid on the slide
□ Clicking a detected cell shows its type and confidence
□ Summary bar shows total cell count and breakdown
□ Tissue classifier produces a visible heatmap overlay
□ Heatmap opacity slider works
□ Multiple AI results can be toggled independently
□ Running full-slide analysis works (takes longer, shows progress)
□ Can navigate away during analysis and come back to see results
□ Model Registry page lists all models
□ AI results persist across page reloads
□ AI results are exportable as GeoJSON
```

---

## PHASE 5: INTEROPERABILITY
### *Connect with external tools, import/export everything*

### What You Will See When Done

1. **IIIF Badge** on every slide:
   - Click "IIIF" icon → copies IIIF manifest URL to clipboard
   - Paste into Mirador or Universal Viewer → your slide loads

2. **Export Center** (new page accessible from nav):
   - Select cases to export
   - Choose format: QuPath Project, DSA Annotations, GeoJSON, CSV, Full Archive (.ngp)
   - Download

3. **Import Button**:
   - Import QuPath annotations → appear on the correct slides
   - Import a .ngp archive → complete case restored with all data

4. **API Documentation**:
   - Visit localhost:8000/docs → full Swagger documentation
   - Every endpoint documented with examples
   - API key generation for external access

5. **CSV Export**:
   - Export case metadata + AI results as CSV
   - Open in Excel/Google Sheets — all fields present

### Visible Deliverables Checklist — Phase 5

```
□ IIIF icon visible on slide viewer
□ Clicking IIIF icon copies manifest URL
□ Pasting URL into Mirador viewer loads the slide
□ Export Center page accessible from navigation
□ QuPath export: download → open in QuPath → annotations appear correctly
□ DSA export: valid DSA JSON file downloads
□ CSV export: opens in Excel with case metadata + AI results
□ Full archive export (.ngp): downloads ZIP with all case data
□ Import QuPath annotations → appear on correct slides
□ Import .ngp archive → complete case restored
□ API docs at /docs show all endpoints
□ API key can be generated from settings
□ External tool can authenticate and fetch slide tiles via API
```

---

## PHASE 6: MULTI-MODAL & MATURITY
### *Genomics, reports, users, cloud*

### What You Will See When Done

1. **Genomics Panel** on case detail:
   - "Upload Genomic Data" button (accepts VCF, CSV)
   - Variant table showing gene, mutation, significance
   - Link variants to slide annotations ("this region is KRAS+")

2. **Multi-Modal Dashboard**:
   - Split-screen: WSI viewer + genomic data + 3D model
   - Click annotation on slide → highlights linked gene variants
   - Click gene in table → highlights linked slide annotations
   - Click cut plane on 3D model → filters to that block's slides

3. **Report Generation**:
   - "Generate Report" button on case page
   - Pulls: case metadata, slide screenshots, AI summaries, genomic findings
   - Downloads as PDF

4. **User Login**:
   - Login page with email/password
   - Roles: Admin, Pathologist, Researcher, Technician, Viewer
   - Admin can manage users

5. **Cloud Deployment**:
   - Same Docker containers run on AWS/Azure/GCP
   - /data/ stored on S3 or equivalent
   - SQLite upgradeable to PostgreSQL for multi-user

### Visible Deliverables Checklist — Phase 6

```
□ "Upload Genomic Data" button on case page
□ VCF file uploads and parses → variant table appears
□ Variants can be linked to slide annotations
□ Multi-modal dashboard shows WSI + genomics side by side
□ Click annotation → linked variants highlight in table
□ Click variant → linked annotations highlight on slide
□ If 3D model exists, three-panel view works (WSI + 3D + genomics)
□ "Generate Report" produces a PDF with all case data
□ PDF includes slide screenshots and AI result summaries
□ Login page works with email/password
□ Admin can create users with different roles
□ Roles restrict access correctly (viewer can't annotate)
□ Audit log shows who did what and when
□ Platform deployed to cloud and accessible via URL
□ Complete case journey: specimen → 3D → slides → annotate → AI → genomics → report
```

---

## The Complete Vision

After all 6 phases, NGP delivers:

```
PHASE 1 → "Our slides are digital and organized"
PHASE 2 → "We can annotate and the system finds important regions"
PHASE 3 → "We see specimens in 3D and trace every block to every slide"
PHASE 4 → "AI counts cells and classifies tissue for us"
PHASE 5 → "Our platform talks to QuPath, DSA, and any IIIF viewer"
PHASE 6 → "Morphology + molecules + AI in one unified view with reports"
```

**NGP is not just a viewer — it's the operating system for computational pathology.**
