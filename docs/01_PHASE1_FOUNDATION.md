# NGP — PHASE 1: FOUNDATION
## One-Shot Agent Context File

---

## What This Phase Delivers

A user opens localhost:3000 and can:
- See a case dashboard with a table of all cases
- Upload a .jp2 WSI file with metadata in under 5 seconds
- View the slide at full resolution with smooth zoom, no blur, no lag
- Navigate with a thumbnail click-to-jump
- Manage cases, blocks, and slides through the UI
- Upload multiple slides to the same case

---

## Architecture (2 Containers Only)

```
┌────────────────────────────────────────┐
│  Frontend (Vite + React + TS + TW)     │
│  Port 3000                              │
│  Routes: / /cases/:id /viewer/:id /upload│
└──────────────────┬─────────────────────┘
                   │ /api/* proxied via Vite
                   ▼
┌────────────────────────────────────────┐
│  Backend (FastAPI + libvips)            │
│  Port 8000                              │
│  ┌───────────┐ ┌───────────┐           │
│  │ SQLite DB │ │ /data/    │           │
│  │ pathvision│ │ slides/   │           │
│  │ .db       │ │ cache/    │           │
│  └───────────┘ │ blocks/   │           │
│                └───────────┘           │
└────────────────────────────────────────┘
```

---

## GitHub Repositories to Reference

| Repository | What to Learn | URL |
|-----------|---------------|-----|
| **libvips/pyvips** | .jp2 region decode, tiling | `https://github.com/libvips/pyvips` |
| **OpenSeadragon** | Viewer API, IIIF tile source | `https://github.com/openseadragon/openseadragon` |
| **IIIF Image API 3.0** | Tile serving specification | `https://iiif.io/api/image/3.0/` |
| **large_image** | Tile serving patterns | `https://github.com/girder/large_image` |

---

## File-by-File Build Specification

### Infrastructure Files

**docker-compose.yml**
```yaml
version: '3.8'
services:
  backend:
    build: ./backend
    ports:
      - "8000:8000"
    environment:
      - DB_PATH=/data/ngp.db
      - SLIDE_STORAGE_PATH=/data
      - ALLOWED_ORIGINS=http://localhost:3000
    volumes:
      - app_data:/data
      - ./backend/app:/app/app
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8000/health"]
      interval: 10s
      timeout: 5s
      retries: 3

  frontend:
    build: ./frontend
    ports:
      - "3000:3000"
    environment:
      - VITE_API_URL=http://localhost:8000
    volumes:
      - ./frontend/src:/app/src

volumes:
  app_data:
```

**backend/Dockerfile**
```dockerfile
FROM python:3.11-slim
RUN apt-get update && apt-get install -y \
    libvips-dev libopenslide-dev openslide-tools \
    libspatialite-dev curl build-essential \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]
```

**backend/requirements.txt**
```
fastapi[all]
uvicorn[standard]
pyvips
openslide-python
sqlalchemy[asyncio]
aiosqlite
python-multipart
httpx
pydantic>=2.0
Pillow
python-dotenv
```

**frontend/Dockerfile**
```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .
EXPOSE 3000
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "3000"]
```

**frontend/package.json** — dependencies:
```
react, react-dom, react-router-dom, typescript,
openseadragon, @tanstack/react-table, axios, react-dropzone,
tailwindcss, postcss, autoprefixer, @vitejs/plugin-react, vite
```

**frontend/vite.config.ts** — proxy `/api` and `/iiif` to `http://backend:8000`

---

### Database Schema

SQLite with aiosqlite. Tables created via SQLAlchemy `create_all` on startup.

```sql
-- Cases
CREATE TABLE cases (
    id TEXT PRIMARY KEY,  -- UUID as text
    case_id TEXT UNIQUE NOT NULL,
    organ_system TEXT NOT NULL,
    clinical_notes TEXT,
    impression TEXT,
    ca_type_classification TEXT,
    tnm_staging TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Blocks
CREATE TABLE blocks (
    id TEXT PRIMARY KEY,
    block_id TEXT NOT NULL,
    case_id TEXT NOT NULL REFERENCES cases(id),
    block_image_paths TEXT DEFAULT '[]',  -- JSON array
    storage_location TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(block_id, case_id)
);

-- Slides
CREATE TABLE slides (
    id TEXT PRIMARY KEY,
    slide_id TEXT NOT NULL,
    block_id TEXT NOT NULL REFERENCES blocks(id),
    case_id TEXT NOT NULL REFERENCES cases(id),
    test_name TEXT NOT NULL,
    stain TEXT NOT NULL,
    file_path TEXT,
    file_format TEXT,  -- jp2, svs, tiff, ndpi
    scanner_metadata TEXT DEFAULT '{}',  -- JSON
    width_pixels INTEGER,
    height_pixels INTEGER,
    magnification REAL,
    um_per_pixel REAL,
    max_zoom_level INTEGER,
    upload_status TEXT DEFAULT 'ready',
    error_message TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(slide_id, case_id)
);

-- Gross Specimens
CREATE TABLE gross_specimens (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id),
    photos TEXT DEFAULT '[]',  -- JSON array of paths
    model_3d_path TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Annotations (Phase 2 ready)
CREATE TABLE annotations (
    id TEXT PRIMARY KEY,
    slide_id TEXT NOT NULL REFERENCES slides(id),
    geojson TEXT NOT NULL,  -- Full GeoJSON
    label TEXT,
    description TEXT,
    annotation_type TEXT,
    color TEXT DEFAULT '#FF0000',
    creator TEXT,
    version INTEGER DEFAULT 1,
    parent_id TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- AI Predictions (Phase 4 ready)
CREATE TABLE ai_predictions (
    id TEXT PRIMARY KEY,
    slide_id TEXT NOT NULL REFERENCES slides(id),
    model_name TEXT,
    model_version TEXT,
    region_geojson TEXT,
    result_geojson TEXT,
    result_summary TEXT,  -- JSON
    status TEXT DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

---

### Tile Engine (The Performance Core)

**backend/app/services/tile_engine.py**

```python
import pyvips
from pathlib import Path
import math
import hashlib

TILE_SIZE = 256
JPEG_QUALITY = 82

class TileEngine:
    """
    Serves tiles directly from .jp2 files using libvips region decode.
    No format conversion. Cached to disk after first request.
    """
    
    def __init__(self, cache_dir: str):
        self.cache_dir = Path(cache_dir) / "cache"
        self.cache_dir.mkdir(parents=True, exist_ok=True)
    
    def get_slide_info(self, file_path: str) -> dict:
        """Extract slide dimensions and calculate zoom levels."""
        image = pyvips.Image.new_from_file(file_path, access="sequential")
        width = image.width
        height = image.height
        max_level = math.ceil(math.log2(max(width, height) / TILE_SIZE))
        
        # Try to extract resolution from metadata
        um_per_pixel = None
        try:
            xres = image.get("xres")  # pixels per mm
            if xres and xres > 0:
                um_per_pixel = 1000.0 / xres
        except Exception:
            pass
        
        return {
            "width": width,
            "height": height,
            "max_level": max_level,
            "um_per_pixel": um_per_pixel,
            "tile_size": TILE_SIZE,
            "format": "jp2"
        }
    
    def get_tile(self, file_path: str, slide_id: str,
                 level: int, col: int, row: int,
                 max_level: int) -> bytes | None:
        """
        Get a tile. Check cache first. Generate from .jp2 if not cached.
        Returns JPEG bytes or None if out of bounds.
        """
        # 1. Check cache
        cache_path = self.cache_dir / slide_id / str(level) / f"{col}_{row}.jpg"
        if cache_path.exists():
            return cache_path.read_bytes()
        
        # 2. Open image
        image = pyvips.Image.new_from_file(file_path, access="sequential")
        
        # 3. Calculate scale for this zoom level
        scale = 2 ** (max_level - level)
        if scale > 1:
            scaled_width = max(1, image.width // scale)
            scaled_height = max(1, image.height // scale)
            image = image.thumbnail_image(scaled_width, height=scaled_height)
        
        # 4. Check bounds
        x = col * TILE_SIZE
        y = row * TILE_SIZE
        if x >= image.width or y >= image.height:
            return None
        
        # 5. Extract tile
        w = min(TILE_SIZE, image.width - x)
        h = min(TILE_SIZE, image.height - y)
        tile = image.crop(x, y, w, h)
        
        # 6. Handle RGBA → RGB
        if tile.bands == 4:
            tile = tile.flatten(background=[255, 255, 255])
        
        # 7. Encode as JPEG
        jpeg_bytes = tile.jpegsave_buffer(Q=JPEG_QUALITY)
        
        # 8. Cache
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_bytes(jpeg_bytes)
        
        return jpeg_bytes
    
    def get_iiif_info(self, slide_id: str, width: int, height: int,
                      max_level: int, base_url: str) -> dict:
        """Generate IIIF Image API 3.0 info.json response."""
        scale_factors = [2**i for i in range(max_level + 1)]
        return {
            "@context": "http://iiif.io/api/image/3/context.json",
            "id": f"{base_url}/iiif/{slide_id}",
            "type": "ImageService3",
            "protocol": "http://iiif.io/api/image",
            "profile": "level2",
            "width": width,
            "height": height,
            "maxWidth": width,
            "maxHeight": height,
            "tiles": [{
                "width": TILE_SIZE,
                "height": TILE_SIZE,
                "scaleFactors": scale_factors
            }]
        }
    
    def clear_cache(self, slide_id: str = None):
        """Clear tile cache for a slide or all slides."""
        if slide_id:
            cache_path = self.cache_dir / slide_id
            if cache_path.exists():
                import shutil
                shutil.rmtree(cache_path)
        else:
            import shutil
            if self.cache_dir.exists():
                shutil.rmtree(self.cache_dir)
                self.cache_dir.mkdir(parents=True, exist_ok=True)
```

---

### API Endpoints

**Upload: POST /api/upload**
- Accepts: multipart form with file + metadata fields
- Validates 6 mandatory fields
- Auto-detects/creates case and block
- Saves .jp2 to `/data/slides/{case_id}/{slide_id}.jp2`
- Extracts metadata via tile_engine.get_slide_info()
- Creates slide record with `status='ready'` IMMEDIATELY
- Returns: `{slide_id, case_id, status: "ready"}`

**Tiles: GET /iiif/{slide_id}/info.json**
- Returns IIIF Image API 3.0 info document

**Tiles: GET /api/tiles/{slide_id}/{level}/{col}_{row}.jpeg**
- Returns cached or freshly-generated JPEG tile
- Response time: < 10ms cached, < 100ms uncached

**Cases: GET /api/cases**
- Returns list with block/slide counts per case
- Supports: `?search=`, `?sort=`, `?page=`, `?limit=`

**Cases: GET /api/cases/{case_id}**
- Returns case with all blocks and slides nested

**Cases: POST /api/cases**
- Creates new case

**Blocks: POST /api/blocks**
- Creates block with optional image upload

**Slides: GET /api/slides/{slide_id}**
- Returns slide metadata (used by viewer to configure OpenSeadragon)

---

### Frontend Pages

**Dashboard (/) — CaseTable.tsx**
- @tanstack/react-table with sortable columns
- Columns: Case ID, Organ System, Stains, Blocks, Slides, Date, Actions
- Search/filter bar
- Empty state: illustration + "Upload Your First Slide" CTA
- Click row → navigate to /cases/{id}

**Case Detail (/cases/:caseId) — CaseDetail.tsx**
- Case metadata card (organ, clinical notes, staging)
- Blocks section: cards with images, storage location, slide count
- Slides section per block: list with test name, stain, click to view
- "Upload Slide" button → /upload?caseId={id}
- "Add Block" button → inline form

**Upload (/upload) — UploadForm.tsx**
- File dropzone (accepts .jp2, .svs, .tiff, .ndpi)
- 6 mandatory fields with red asterisks and validation
- Case ID field: on blur, checks if case exists → pre-fills metadata
- Optional fields: clinical notes, impression, ca type, TNM staging
- Submit: shows progress → on success navigates to /viewer/{slideId}

**WSI Viewer (/viewer/:slideId) — ViewerPage.tsx + WSIViewer.tsx**
- OpenSeadragon initialized with IIIF tile source
- Thumbnail navigator (bottom-right, 15% of viewer size)
- Scale bar (bottom-left)
- Slide info overlay (top-left): stain, test, magnification
- Zoom controls (top-right)
- Home button (reset view)
- Fullscreen button
- Back to case button

---

### OpenSeadragon Configuration

```typescript
const viewer = OpenSeadragon({
  id: 'osd-viewer',
  tileSources: `${API_URL}/iiif/${slideId}/info.json`,
  
  // Performance — critical for smooth .jp2 viewing
  immediateRender: true,
  imageLoaderLimit: 10,
  maxZoomPixelRatio: 2,
  smoothTileEdgesMinZoom: Infinity,
  placeholderFillStyle: '#f8f9fa',
  timeout: 60000,
  
  // Navigator
  showNavigator: true,
  navigatorPosition: 'BOTTOM_RIGHT',
  navigatorSizeRatio: 0.15,
  navigatorAutoFade: false,
  navigatorBackground: '#1a1a2e',
  navigatorBorderColor: '#e2e8f0',
  
  // Controls
  showZoomControl: true,
  showHomeControl: true,
  showFullPageControl: true,
  showRotationControl: true,
  zoomInButton: 'zoom-in-btn',
  zoomOutButton: 'zoom-out-btn',
  homeButton: 'home-btn',
  fullPageButton: 'fullscreen-btn',
  
  // Animation
  animationTime: 0.3,
  springStiffness: 10,
  
  // Gestures
  gestureSettingsMouse: { scrollToZoom: true, clickToZoom: true },
  gestureSettingsTouch: { pinchToZoom: true },
});
```

---

### File Storage Layout

```
/data/
├── ngp.db                  # SQLite database
├── slides/                 # Original WSI files (never modified)
│   └── {case_id}/
│       └── {slide_id}.jp2
├── cache/                  # Generated tiles (disposable, regenerates)
│   └── {slide_id}/
│       └── {level}/
│           └── {col}_{row}.jpg
├── blocks/                 # Block/cassette images
│   └── {case_id}/
│       └── {block_id}/
│           └── photo.jpg
└── gross/                  # Gross photos + 3D models (Phase 3)
    └── {case_id}/
        ├── photos/
        └── model.glb
```

---

## Build Order for Cursor

Tell Cursor to build in this exact sequence:

1. **Infrastructure**: docker-compose.yml, Dockerfiles, requirements.txt, package.json, vite.config.ts, tailwind config
2. **Backend core**: main.py, config.py, database.py, SQLAlchemy models
3. **Backend API**: cases.py, blocks.py, slides.py CRUD endpoints
4. **Tile engine**: tile_engine.py service + tiles.py API endpoints (IIIF)
5. **Upload endpoint**: upload.py with validation and metadata extraction
6. **Frontend scaffold**: App.tsx routing, api/client.ts, types
7. **Dashboard**: CaseTable.tsx, CaseDetail.tsx
8. **Upload form**: UploadForm.tsx with validation
9. **WSI Viewer**: WSIViewer.tsx with OpenSeadragon + navigator + scale bar
10. **Integration**: wire everything, test full flow, add error/loading states

---

## Critical Rules

- .jp2 files are NEVER converted. Tiles served directly via libvips region decode.
- `access="sequential"` on ALL pyvips reads
- IIIF Image API 3.0 for tile protocol (not DZI)
- SQLite via aiosqlite (not PostgreSQL)
- 2 Docker containers only (not 5)
- No Celery, no Redis
- Original files ALWAYS preserved
- Environment variables for all config
- Vite for frontend (not Create React App)
- Functional React components only (no class components)
- TypeScript strict mode
- Tailwind CSS (no other CSS approach)
