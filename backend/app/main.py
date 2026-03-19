from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.api import annotations, blocks, cases, export, gross, grossing, histoplus_tile, hotspots, predictions, slides, tiles, upload, wand

@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


app = FastAPI(
    title="NGP",
    description="Nex Gen Pathology Platform",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(annotations.router)
app.include_router(cases.router)
app.include_router(blocks.router)
app.include_router(export.router)
app.include_router(gross.router)
app.include_router(grossing.router)
app.include_router(hotspots.router)
app.include_router(predictions.router)
app.include_router(slides.router)
app.include_router(tiles.router)
app.include_router(upload.router)
app.include_router(wand.router)
app.include_router(histoplus_tile.router)


@app.get("/health")
async def health():
    """Health check for Docker and load balancers."""
    return {"status": "ok"}
