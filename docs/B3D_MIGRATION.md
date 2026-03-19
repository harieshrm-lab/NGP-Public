# Viewing B3D models in NGP

## Where B3D keeps “files”

B3D does **not** store 3D models as files in its repo or on disk. It keeps everything in the **browser**:

- **IndexedDB** (`B3D-Database`) stores projects and their 3D model blobs.
- The “Reference” demo project uses a placeholder (not a real GLB).
- Any real models (e.g. computer mouse) you see in B3D were either generated there or uploaded in the app; they exist only as blobs in that browser’s IndexedDB.

So there are **no GLB/STL files inside the B3D project folder** to copy. To view those models in NGP, you export them from B3D first, then put them in NGP.

## How to view B3D models in NGP

1. **In B3D**  
   Open the project that has the model (e.g. mouse) → use **“Download GLB”** on the project page. Save the file (e.g. `mouse.glb`).

2. **In NGP**  
   Copy that file into:
   ```text
   ngp/frontend/public/models/
   ```
   e.g. `frontend/public/models/mouse.glb`.

3. **In the NGP UI**  
   Open any case → **3D Gross Specimen** section. If there’s no case model yet, use **“Load sample model (mouse.glb)”** (or the matching name for the file you added). The same 3D viewer will load and show that GLB.

You can add more than one GLB (e.g. `mouse.glb`, `specimen.glb`). Use the sample model buttons for each filename, or open the viewer and use a URL like `/models/yourfile.glb` if you add a picker later.

## What was migrated from B3D

- **Viewer behaviour**: error boundary around GLB load, shadows, and support for both API URLs and blob/public URLs (so NGP’s viewer behaves like B3D’s).
- **Place for models**: `frontend/public/models/` and the “Load sample model” flow so any GLB you put there (including exports from B3D) can be viewed in NGP.

No model **files** were migrated from B3D because none exist in the B3D repo; they only exist in the browser until you export them.
