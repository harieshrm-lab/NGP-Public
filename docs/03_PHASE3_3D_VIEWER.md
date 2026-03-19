# NGP — PHASE 3: 3D GROSS SPECIMEN VIEWER
## One-Shot Agent Context File

---

## Prerequisites
- Phases 1–2 complete

## What This Phase Adds to the UI

The case detail page gets a 3D model viewer, gross photo upload, and block cut marking tools. The dashboard gets a "3D Model" column. The viewer navigation extends from 3D → block → slide.

---

## 3D Reconstruction (Local)

| Photos | Local Model | Approximate Time | Quality |
|--------|-------------|-------------------|---------|
| 1 photo | TripoSR | 10-20 seconds | Basic shape + texture |
| 2+ photos | Depth-mesh fallback | 30-60 seconds | Better geometry |

Runs in Docker on host (CPU/MPS/CUDA). Frontend polls for completion.

**Direct .glb upload** is always available for labs with their own 3D scanners.

---

## New Backend Endpoints

```
POST   /api/gross/{case_id}/photos    → Upload gross photos
POST   /api/gross/{case_id}/generate  → Trigger local 3D reconstruction
GET    /api/gross/{case_id}/status    → Check reconstruction progress
GET    /api/gross/{case_id}/model     → Serve .glb file
POST   /api/gross/{case_id}/upload-model → Direct .glb/.obj upload

POST   /api/cut-planes                → Create cut plane on 3D model
GET    /api/cut-planes?case_id=       → List cut planes for a case
PUT    /api/cut-planes/{id}           → Update cut plane
DELETE /api/cut-planes/{id}           → Delete cut plane
```

---

## Database Addition

```sql
CREATE TABLE cut_planes (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id),
    block_id TEXT REFERENCES blocks(id),
    gross_specimen_id TEXT REFERENCES gross_specimens(id),
    position TEXT NOT NULL,    -- JSON: [x, y, z]
    normal TEXT NOT NULL,      -- JSON: [nx, ny, nz]
    dimensions TEXT,           -- JSON: {width, height}
    label TEXT,
    color TEXT DEFAULT '#FF6600',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

---

## Frontend Components to Add

1. **GrossPhotoUpload.tsx** — drag-drop photos, preview grid, "Generate 3D" button
2. **SpecimenViewer.tsx** — React Three Fiber canvas loading .glb model
3. **CutPlaneTool.tsx** — draw cut planes on 3D model, assign to blocks
4. **ModelProgress.tsx** — progress indicator during 3D processing
5. **CutPlanePopup.tsx** — click cut plane → show block info → navigate to slides
6. **Upload3DModel.tsx** — direct .glb upload for labs with their own 3D scanners

### Three.js Viewer Setup

```tsx
import { Canvas } from '@react-three/fiber';
import { OrbitControls, useGLTF, Environment } from '@react-three/drei';

function SpecimenModel({ modelUrl }) {
  const { scene } = useGLTF(modelUrl);
  return <primitive object={scene} />;
}

function SpecimenViewer({ modelUrl, cutPlanes, onCutClick }) {
  return (
    <Canvas camera={{ position: [0, 0, 5], fov: 50 }}>
      <Environment preset="studio" />
      <ambientLight intensity={0.6} />
      <directionalLight position={[5, 5, 5]} />
      <SpecimenModel modelUrl={modelUrl} />
      {cutPlanes.map(cp => (
        <CutPlaneMarker key={cp.id} {...cp} onClick={() => onCutClick(cp)} />
      ))}
      <OrbitControls enablePan enableZoom enableRotate />
    </Canvas>
  );
}
```

---

## Navigation Flow

```
Case Detail Page
  └→ "3D Model" section shows embedded viewer
      └→ Click cut plane on 3D model
          └→ Popup: "Block B1 — 3 slides"
              └→ Click "Slide S001 — H&E"
                  └→ Opens WSI viewer at /viewer/slide-uuid
```

---

---

## Grossing Mode (Manual Block Marking)

Grossing Mode lets pathologists mark block cuts on a 2D gross specimen image before creating blocks. It runs alongside the 3D viewer on the case detail page.

### UX Flow

1. **Upload gross image** — Single image upload (JPEG/PNG)
2. **Draw boxes** — Manual box drawing on the image
3. **Draw mode (default)** — Click empty area → drag to opposite corner. No accidental resize when boxes are close.
4. **Edit mode** — Switch to move/resize existing boxes (center-drag = move, corner-drag = resize)
5. **Confirm block** — Right-click (Windows) or double-click (Mac) on box → prompt for Block ID
6. **Customize ID** — Edit icon in sidebar to set/change Block ID (works for draft and confirmed)
7. **Save Blocks** — Creates Block records from confirmed boxes

### Grossing API

```
POST   /api/grossing/{case_id}/upload     → Upload gross image
GET    /api/grossing/{case_id}/sessions   → List grossing sessions
GET    /api/grossing/sessions/{id}        → Get session with block_assignments
PUT    /api/grossing/sessions/{id}        → Update block_assignments
POST   /api/grossing/sessions/{id}/save-blocks → Create blocks from confirmed assignments
```

### Data Model

- **GrossingSession** — `image_path`, `block_assignments` (array of `{ block_id, box: { x, y, w, h } }`)
- **Draft boxes** — `block_id === "_draft"` until confirmed
- **Save Blocks** — Ignores drafts, creates Block records for confirmed assignments

---

## Critical Rules

- 3D reconstruction via **local** (TripoSR, depth-mesh) — runs in Docker
- Output format: **.glb** (Three.js native, includes textures)
- Three.js viewer runs on **browser GPU** (even integrated Intel/M1 GPUs handle this)
- Reconstruction is async — use BackgroundTask, poll for status
- Always allow **direct .glb upload** as alternative to reconstruction
- **Grossing Mode** — Manual only (no SAM segmentation). Draw/Edit mode toggle for UX.
