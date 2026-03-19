# NGP — Nex Gen Pathology Platform
## User Guide for Pathologists

This guide explains how to run and use the NGP (Nex Gen Pathology Platform) application for viewing whole slide images (WSIs), creating annotations, and exporting your work.

---

## 1. How to Run the Application

### Prerequisites

- **Docker** and **Docker Compose** installed on your computer
- A `.jp2` (JPEG2000) whole slide image file

### Running with Docker (Recommended)

1. Open a terminal and navigate to the NGP project folder:
   ```bash
   cd /path/to/ngp
   ```

2. Start the application:
   ```bash
   docker-compose up
   ```

3. Wait for both services to start. You will see messages indicating the backend and frontend are ready.

4. Open your web browser and go to:
   ```
   http://localhost:3000
   ```

5. To stop the application, press `Ctrl+C` in the terminal, or run:
   ```bash
   docker-compose down
   ```

### Running Without Docker (Development)

If you prefer to run the backend and frontend separately:

**Backend:**
```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

Then open `http://localhost:3000` in your browser.

---

## 2. Application Overview

### Main Pages

| Page | URL | Purpose |
|------|-----|---------|
| **Dashboard** | `/` | View all cases, upload new slides |
| **Case Detail** | `/cases/:id` | View case metadata, blocks, and slides |
| **Upload** | `/upload` | Upload new .jp2 slides with metadata |
| **Slide Viewer** | `/viewer/:slideId` | View and annotate a whole slide image |

---

## 3. Using the Slide Viewer

### Navigation

- **Zoom in / Zoom out:** Use the **+** and **−** buttons in the left toolbar.
- **Go home:** Click the **home** icon to return to the full-slide overview.
- **Full screen:** Click the **expand** icon to enter full-screen mode.
- **Pan:** Click and drag on the slide (when no annotation tool is active).
- **Zoom with scroll:** Use your mouse scroll wheel to zoom in and out.
- **Thumbnail navigator:** Use the small overview in the bottom-right corner to jump to different areas of the slide.

### Scale Bar

A scale bar in the bottom-left shows the current magnification in **micrometers (µm)**.

### Slide Info

Stain type, test name, and magnification are displayed on the slide.

---

## 4. Annotation Tools

The annotation toolbar appears on the **left side** of the viewer. Click a tool to activate it; click again to deactivate.

### Wand Tool (QuPath-Style AI Selection)

The wand works **exactly like QuPath's wand tool** — a single click selects a contiguous region of similar tissue, immediately saving it as an annotation.

- **Keyboard shortcut:** `W`
- **How to use:**
  1. Select the **Wand** tool (or press `W`).
  2. Adjust the **Sensitivity (τ)** slider — higher values select larger, less precise regions; lower values select smaller, tighter regions.
  3. **Zoom to the right magnification first** — like QuPath, the wand works best when you zoom to a level where the region of interest is clearly distinct from its surroundings.
  4. **Click** on the tissue to select a region. The annotation is created **instantly** — no separate save step.
  5. **Shift+Click** on nearby tissue to **add** to the last wand annotation (union — like QuPath).
  6. **Alt+Click** on a part of the annotation to **subtract/erase** from it (difference — like QuPath).
  7. Pan and scroll work normally while the wand is active. The wand only captures your clicks; you can still navigate the slide freely.

- **Tips (same as QuPath):**
  - The wand works best on **high-contrast regions** — areas of strong staining surrounded by lighter tissue.
  - If the wand selects too much, **decrease τ** or **zoom in** for finer control.
  - If the wand selects too little, **increase τ** or **zoom out**.
  - Use **Shift+click** to iteratively build up a complex annotation from multiple wand clicks.
  - Use **Alt+click** to trim away unwanted areas.

### Polygon Tool

- **Keyboard shortcut:** `P`
- **Use:** Draw a polygon by placing vertices.
- **How to use:**
  1. Select the **Polygon** tool (or press `P`).
  2. **Click** to add each vertex.
  3. **Double-click** to close the polygon and save the annotation.

### Rectangle Tool

- **Keyboard shortcut:** `R`
- **Use:** Draw a rectangular region (QuPath-style click-and-drag).
- **How to use:**
  1. Select the **Rectangle** tool (or press `R`).
  2. **Click and drag** from one corner to the opposite corner.
  3. Release to create the rectangle. The annotation is saved automatically.

### Brush / Freehand Tool

- **Keyboard shortcut:** `B`
- **Use:** Draw a freeform shape by hand (like QuPath's Brush tool).
- **How to use:**
  1. Select the **Brush** tool (or press `B`).
  2. **Click and drag** to draw.
  3. Release to close and save the annotation (must have at least 3 points).

### Measure Tool

- **Keyboard shortcut:** `M`
- **Use:** Measure the distance between two points in micrometers.
- **How to use:**
  1. Select the **Measure** tool (or press `M`).
  2. **Click** the first point.
  3. **Click** the second point.
  4. The distance is displayed **on top of the measurement line** (in µm or mm).
  5. The measurement is **automatically saved as an annotation** — it appears in the annotation panel and can be deleted like any other annotation.
  6. Click again to start a new measurement.

### Deselecting Tools

- Press **Escape** to deselect the current tool and return to pan/zoom mode.
- Or click the active tool button again to toggle it off.

---

## 5. Managing Annotations

### Annotation Panel

- The **annotation panel** on the right lists all annotations for the current slide.
- Use the **checkboxes** (colored squares) to show or hide individual annotations.
- Use **"Show all" / "Hide all"** to toggle visibility of all annotations on the slide.
- **If you don’t see red overlays on the slide:** Click **"Show all"** in the annotation panel — annotations may be hidden.
- **Click** an annotation in the list to zoom and pan to it on the slide.

### Export

- Click **Export** to download annotations in:
  - **QuPath** format
  - **DSA** (Digital Slide Archive) format
  - **GeoJSON** format

---

## 6. Hotspots

If AI-detected **hotspots** are available for the slide, they appear as markers. Click a hotspot to jump to that location and zoom in.

---

## 7. Workflow Summary

1. **Upload** a .jp2 slide via the Upload page (fill in Case ID, Block ID, Slide ID, test name, stain, organ system).
2. **Open** the slide from the Dashboard or Case Detail page.
3. **Navigate** using zoom, pan, and the thumbnail.
4. **Annotate** using the Wand, Polygon, Rectangle, Freehand, or Measure tools.
5. **Export** annotations when finished (e.g., to QuPath for further analysis).

---

## 8. Troubleshooting

| Issue | Solution |
|------|----------|
| Slide does not load | Ensure the backend is running and the slide file exists. Check the browser console for errors. |
| Wand tool does nothing | Wand uses local region growing — check backend is running. |
| Annotations not visible | Check the annotation panel and ensure the annotation is checked (visible). |
| Export fails | Ensure you have at least one annotation on the slide. |

---

## 9. Support

For technical issues or feature requests, refer to the project documentation in the `docs/` folder or contact your system administrator.
