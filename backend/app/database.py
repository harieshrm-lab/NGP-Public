from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.config import settings
from app.models import Base

engine = create_async_engine(
    settings.database_url,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
    echo=False,
)

async_session = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autocommit=False,
    autoflush=False,
)


async def init_db() -> None:
    """Create all tables and enable WAL mode."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(text("PRAGMA journal_mode=WAL"))
        # Migration: add hotspots column to slides if missing
        try:
            await conn.execute(text("ALTER TABLE slides ADD COLUMN hotspots TEXT"))
        except Exception:
            pass  # column already exists
        # Migration: Phase 3 gross_specimens columns
        for sql in [
            "ALTER TABLE gross_specimens ADD COLUMN model_format VARCHAR(16)",
            "ALTER TABLE gross_specimens ADD COLUMN status VARCHAR(32) DEFAULT 'no_model'",
            "ALTER TABLE gross_specimens ADD COLUMN error_message TEXT",
            "ALTER TABLE gross_specimens ADD COLUMN updated_at DATETIME",
        ]:
            try:
                await conn.execute(text(sql))
            except Exception:
                pass  # column already exists
        # Migration: add opacity to annotations
        try:
            await conn.execute(text("ALTER TABLE annotations ADD COLUMN opacity FLOAT DEFAULT 1.0"))
        except Exception:
            pass
    # Seed model_registry if empty (Phase 4)
    from app.models.model_registry import ModelRegistry

    async with async_session() as db:
        from sqlalchemy import select
        result = await db.execute(select(ModelRegistry).limit(1))
        if result.scalars().first() is None:
            db.add(
                ModelRegistry(
                    id="cellpose-sam",
                    name="Cellpose-SAM",
                    version="1.0",
                    description="Superhuman generalization for cellular segmentation. Combines Cellpose with SAM backbone.",
                    model_type="segmentation",
                    target="local",
                    parameters='{"cell_diameter": 30, "flow_threshold": 0.4}',
                )
            )
            db.add(
                ModelRegistry(
                    id="tissue-classifier",
                    name="Tissue Classifier",
                    version="1.0",
                    description="Classify tissue regions (normal, tumor, stromal). Lightweight CNN on CPU.",
                    model_type="classification",
                    target="local",
                    parameters='{"confidence_threshold": 0.5}',
                )
            )
            # legacy fallback model (older Cellpose) for robustness
            db.add(
                ModelRegistry(
                    id="cellpose",
                    name="Cellpose (legacy)",
                    version="3.0",
                    description="Legacy Cellpose model (fallback if Cellpose-SAM fails).",
                    model_type="segmentation",
                    target="local",
                    parameters='{}',
                )
            )
            db.add(
                ModelRegistry(
                    id="ki67",
                    name="Ki67 index",
                    version="1.0",
                    description="H-DAB color deconvolution + nuclei watershed; positive/negative classification. Outputs Ki67 proliferation index.",
                    model_type="segmentation",
                    target="local",
                    parameters='{"dab_threshold": 0.2, "min_area": 10}',
                )
            )
            await db.commit()
    # Ensure ai_predictions has progress/logs columns (best-effort ALTER)
    try:
        async with engine.begin() as conn:
            try:
                await conn.execute(text("ALTER TABLE ai_predictions ADD COLUMN progress VARCHAR(16) DEFAULT '0'"))
            except Exception:
                pass
            try:
                await conn.execute(text("ALTER TABLE ai_predictions ADD COLUMN logs TEXT"))
            except Exception:
                pass
            try:
                await conn.execute(text("ALTER TABLE ai_predictions ADD COLUMN parameters TEXT"))
            except Exception:
                pass
    except Exception:
        # best-effort; if this fails, prediction creation may error and we'll handle it when it happens
        pass
