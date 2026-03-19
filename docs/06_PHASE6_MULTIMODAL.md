# NGP — PHASE 6: MULTI-MODAL & MATURITY
## One-Shot Agent Context File

---

## Prerequisites
- Phases 1–5 complete

## What This Phase Adds to the UI

Genomics panel on case pages, multi-modal split-screen dashboard, report generation, user login/roles, and cloud deployment readiness.

---

## New Features

### 1. Genomics Integration

**Upload:** VCF files, gene panel CSVs, expression data
**Display:** Variant table on case page with gene, mutation, significance, allele frequency
**Linking:** Connect variants to slide annotations ("this region is KRAS+")

```sql
CREATE TABLE genomic_data (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES cases(id),
    data_type TEXT NOT NULL,  -- variant, expression, msi, tmb
    file_path TEXT,
    parsed_data TEXT,  -- JSON
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE gene_variants (
    id TEXT PRIMARY KEY,
    genomic_data_id TEXT REFERENCES genomic_data(id),
    gene TEXT NOT NULL,
    variant TEXT,
    chromosome TEXT,
    position INTEGER,
    variant_type TEXT,
    clinical_significance TEXT,
    allele_frequency REAL,
    annotation TEXT  -- JSON
);

CREATE TABLE annotation_genomic_links (
    id TEXT PRIMARY KEY,
    annotation_id TEXT REFERENCES annotations(id),
    gene_variant_id TEXT REFERENCES gene_variants(id),
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 2. Multi-Modal Dashboard

Split-screen layout:
```
┌──────────────────┬──────────────────┬──────────────────┐
│   WSI Viewer     │   3D Model       │  Genomic Panel   │
│   + AI overlays  │   + cut planes   │  + variant table │
│                  │                  │                  │
│   [Click anno]───┼──→[highlight]────┼──→[filter genes] │
└──────────────────┴──────────────────┴──────────────────┘
```

Synchronized interactions between all three panels.

### 3. Report Generation

HTML template → PDF via browser print or WeasyPrint:
- Case metadata
- Slide screenshots (captured from viewer)
- AI analysis summary
- Genomic findings
- Integrated diagnosis

### 4. User Management

```sql
CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL,  -- admin, pathologist, researcher, technician, viewer
    password_hash TEXT,
    is_active INTEGER DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE audit_log (
    id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(id),
    action TEXT NOT NULL,
    resource_type TEXT,
    resource_id TEXT,
    details TEXT,  -- JSON
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

JWT authentication. Role-based middleware on all endpoints.

### 5. Cloud & Scaling

**SQLite → PostgreSQL migration path:**
```python
# config.py
DB_TYPE = os.environ.get("DB_TYPE", "sqlite")
if DB_TYPE == "postgresql":
    DATABASE_URL = os.environ["DATABASE_URL"]
else:
    DATABASE_URL = f"sqlite+aiosqlite:////{DATA_PATH}/ngp.db"
```

**Storage abstraction:**
```python
class Storage:
    def put(self, path, data): ...
    def get(self, path): ...

class LocalStorage(Storage): ...
class S3Storage(Storage): ...

storage = S3Storage() if os.environ.get("STORAGE") == "s3" else LocalStorage()
```

Docker containers identical at every stage — only config changes.

---

## New Backend Endpoints

```
POST   /api/genomics/{case_id}/upload   → Upload VCF/CSV
GET    /api/genomics/{case_id}          → Get parsed genomic data
POST   /api/genomics/link               → Link variant to annotation
GET    /api/genomics/links?slide_id=    → Get links for a slide

POST   /api/reports/{case_id}/generate  → Generate PDF report
GET    /api/reports/{case_id}           → List reports for case
GET    /api/reports/{case_id}/{id}      → Download report PDF

POST   /api/auth/login                  → Login → JWT
POST   /api/auth/register               → Create user (admin only)
GET    /api/users                        → List users (admin only)
PUT    /api/users/{id}                   → Update user (admin only)
GET    /api/audit                        → Audit log (admin only)
```

---

## Frontend Components to Add

1. **GenomicUpload.tsx** — upload VCF/CSV for a case
2. **VariantTable.tsx** — sortable table of gene variants
3. **VariantLink.tsx** — UI to link a variant to an annotation
4. **MultiModalDashboard.tsx** — three-panel split-screen layout
5. **ReportGenerator.tsx** — configure + generate PDF report
6. **LoginPage.tsx** — email/password login
7. **UserManagement.tsx** — admin page for managing users
8. **AuditLog.tsx** — admin page showing activity history

---

## Critical Rules

- VCF parsing via Python (cyvcf2 or basic parsing — keep it simple)
- Multi-modal dashboard panels share state via React Context
- Reports generated as HTML → PDF (WeasyPrint or browser print)
- JWT tokens with expiry, stored in httpOnly cookies
- Password hashing via bcrypt
- Audit log captures every significant action
- SQLite → PostgreSQL is a **config change only**, not a code rewrite
- S3 storage is a **config change only**, not a code rewrite
