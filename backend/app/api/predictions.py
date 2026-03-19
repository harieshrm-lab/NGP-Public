"""Predictions API: run AI models on slides."""

import json
import time
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import select, update

from app.config import settings
from app.database import async_session
from app.models import AIPrediction, ModelRegistry, Slide
from app.schemas.prediction import PredictionCreate, PredictionResponse
from app.schemas.model import ModelRegistryResponse
from app.services.inference import run_inference_cellpose, run_tissue_classifier_placeholder

router = APIRouter(prefix="/api", tags=["predictions"])

@router.get("/predictions/{prediction_id}/gigatime/heatmaps/{filename}")
async def get_gigatime_heatmap(prediction_id: str, filename: str):
    """Serve saved GigaTIME heatmap PNGs for a prediction."""
    async with async_session() as db:
        result = await db.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
        pred = result.scalar_one_or_none()
        if not pred:
            raise HTTPException(status_code=404, detail="Prediction not found")
        try:
            summary = json.loads(pred.result_summary) if pred.result_summary else {}
        except Exception:
            summary = {}
        out_dir = summary.get("gigatime_output_dir")
        if not out_dir:
            raise HTTPException(status_code=404, detail="No GigaTIME outputs for this prediction")
        path = Path(out_dir) / filename
        if not path.exists() or path.suffix.lower() != ".png":
            raise HTTPException(status_code=404, detail="Heatmap not found")
        return FileResponse(str(path), media_type="image/png")


async def _run_prediction_task(prediction_id: str):
    """Background task: run inference and update prediction."""
    async with async_session() as db:
        result = await db.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
        pred = result.scalar_one_or_none()
        if not pred or pred.status != "pending":
            return

        await db.execute(update(AIPrediction).where(AIPrediction.id == prediction_id).values(status="running"))
        await db.commit()

        result = await db.execute(select(Slide).where(Slide.id == pred.slide_id))
        slide = result.scalar_one_or_none()

    if not slide or not slide.file_path:
        async with async_session() as db:
            await db.execute(
                update(AIPrediction)
                .where(AIPrediction.id == prediction_id)
                .values(status="failed", result_summary=json.dumps({"error": "Slide not found or no file path"}))
            )
            await db.commit()
        return

    try:
        file_path = Path(settings.slide_storage_path) / slide.file_path.lstrip("/")
        if not file_path.exists():
            file_path = Path(slide.file_path)
        if not file_path.exists():
            raise ValueError(f"Slide file not found: {file_path}")

        w = slide.width_pixels or 10000
        h = slide.height_pixels or 10000

        model_id = (pred.model_name or "cellpose-sam").lower()

        # Use the user-provided region (if any) to crop before running inference.
        region_geojson = json.loads(pred.region_geojson) if pred.region_geojson else None
        if region_geojson:
            from app.services.inference import _get_bbox_from_geojson

            bbox = _get_bbox_from_geojson(region_geojson)
            if bbox and hasattr(bbox, "__len__") and len(bbox) == 4:
                x, y, rw, rh = bbox
                # Tiled models: use full annotation region. Others: cap for speed.
                if model_id in ("histoplus", "gigatime"):
                    region_w = min(rw, w)
                    region_h = min(rh, h)
                else:
                    max_dim = 2048
                    region_w = min(rw, max_dim)
                    region_h = min(rh, max_dim)
                x = max(0, min(x, w - region_w))
                y = max(0, min(y, h - region_h))
            else:
                # Fallback to a reasonable crop if bbox extraction fails
                x, y = 0, 0
                max_dim = 2048
                region_w = min(w, max_dim)
                region_h = min(h, max_dim)
                region_geojson = None
        else:
            x, y = 0, 0
            # Tiled models: allow full-slide inference. Others: cap for speed.
            if model_id in ("histoplus", "gigatime"):
                region_w = w
                region_h = h
            else:
                max_dim = 2048
                region_w = min(w, max_dim)
                region_h = min(h, max_dim)

        # Check for cancellation before starting heavy work
        async with async_session() as sdb:
            r = await sdb.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
            curpred = r.scalar_one_or_none()
            if curpred and curpred.status == "cancel_requested":
                await sdb.execute(update(AIPrediction).where(AIPrediction.id == prediction_id).values(status="cancelled"))
                await sdb.commit()
                return

        if model_id in ("cellpose-sam", "cellpose-sam".lower()):
            start = time.time()
            out = run_inference_cellpose(
                str(file_path), x, y, region_w, region_h,
                params={},
                region_geojson=region_geojson,
            )
            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        elif model_id == "watershed":
            start = time.time()
            from app.services.inference import run_watershed_count

            out = run_watershed_count(str(file_path), x, y, region_w, region_h, params={}, region_geojson=region_geojson)
            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        elif model_id == "voronoi":
            start = time.time()
            from app.services.inference import run_voronoi_count

            out = run_voronoi_count(str(file_path), x, y, region_w, region_h, params={}, region_geojson=region_geojson)
            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        elif model_id == "voronoi-cv":
            start = time.time()
            from app.services.inference import run_voronoi_cv

            out = run_voronoi_cv(str(file_path), x, y, region_w, region_h, params={}, region_geojson=region_geojson)
            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        elif model_id == "ki67":
            start = time.time()
            from app.services.inference import run_ki67

            out = run_ki67(str(file_path), x, y, region_w, region_h, params={}, region_geojson=region_geojson)
            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        elif model_id == "histoplus":
            import asyncio
            import queue
            import threading

            start = time.time()
            from app.services.inference import run_histoplus_tiled

            # Update initial progress/logs
            async with async_session() as dbp:
                await dbp.execute(
                    update(AIPrediction)
                    .where(AIPrediction.id == prediction_id)
                    .values(progress="0", logs="Starting HistoPLUS…")
                )
                await dbp.commit()

            progress_q: "queue.Queue[float]" = queue.Queue()
            cancel_evt = threading.Event()

            def _progress_cb(p: float):
                try:
                    progress_q.put_nowait(float(p))
                except Exception:
                    pass

            def _cancel_cb() -> bool:
                return cancel_evt.is_set()

            async def _monitor():
                last_pct: int | None = None
                while True:
                    # cancellation: poll DB status
                    async with async_session() as sdb:
                        r = await sdb.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
                        curpred = r.scalar_one_or_none()
                        if curpred and curpred.status == "cancel_requested":
                            cancel_evt.set()

                    # progress: drain queue to latest
                    latest = None
                    try:
                        while True:
                            latest = progress_q.get_nowait()
                    except Exception:
                        pass
                    if latest is not None:
                        pct = int(max(0.0, min(1.0, float(latest))) * 100)
                        if last_pct is None or pct != last_pct:
                            last_pct = pct
                            async with async_session() as dbu:
                                await dbu.execute(
                                    update(AIPrediction)
                                    .where(AIPrediction.id == prediction_id)
                                    .values(progress=str(pct), logs=f"HistoPLUS progress {pct}%")
                                )
                                await dbu.commit()

                    await asyncio.sleep(0.5)

            monitor_task = asyncio.create_task(_monitor())
            try:
                # Whole-slide: use higher max_tiles so entire WSI is processed (not just top strip)
                histoplus_params = {}
                if region_geojson is None:
                    # step ~896; estimate tiles to cover full slide; cap at 8000 for runtime
                    step = 896
                    est_tiles = max(2000, min(8000, ((region_w + step - 1) // step) * ((region_h + step - 1) // step)))
                    histoplus_params["max_tiles"] = est_tiles
                out = await asyncio.to_thread(
                    run_histoplus_tiled,
                    str(file_path),
                    x,
                    y,
                    region_w,
                    region_h,
                    slide.um_per_pixel,
                    histoplus_params,
                    region_geojson,
                    _progress_cb,
                    _cancel_cb,
                )
            finally:
                monitor_task.cancel()

            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        elif model_id == "gigatime":
            import asyncio
            import queue
            import threading

            start = time.time()
            from app.services.inference import run_gigatime_tiled

            async with async_session() as dbp:
                await dbp.execute(
                    update(AIPrediction)
                    .where(AIPrediction.id == prediction_id)
                    .values(progress="0", logs="Starting GigaTIME…")
                )
                await dbp.commit()

            progress_q: "queue.Queue[float]" = queue.Queue()
            cancel_evt = threading.Event()

            def _progress_cb(p: float):
                try:
                    progress_q.put_nowait(float(p))
                except Exception:
                    pass

            def _cancel_cb() -> bool:
                return cancel_evt.is_set()

            async def _monitor():
                last_pct: int | None = None
                while True:
                    async with async_session() as sdb:
                        r = await sdb.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
                        curpred = r.scalar_one_or_none()
                        if curpred and curpred.status == "cancel_requested":
                            cancel_evt.set()

                    latest = None
                    try:
                        while True:
                            latest = progress_q.get_nowait()
                    except Exception:
                        pass
                    if latest is not None:
                        pct = int(max(0.0, min(1.0, float(latest))) * 100)
                        if last_pct is None or pct != last_pct:
                            last_pct = pct
                            async with async_session() as dbu:
                                await dbu.execute(
                                    update(AIPrediction)
                                    .where(AIPrediction.id == prediction_id)
                                    .values(progress=str(pct), logs=f"GigaTIME progress {pct}%")
                                )
                                await dbu.commit()
                    await asyncio.sleep(0.5)

            monitor_task = asyncio.create_task(_monitor())
            try:
                gigatime_params = {}
                if pred.parameters:
                    try:
                        gigatime_params = json.loads(pred.parameters) or {}
                    except Exception:
                        pass
                gigatime_params.setdefault("render_mode", "mif")
                gigatime_out_dir = Path(settings.slide_storage_path) / "predictions" / prediction_id / "gigatime"
                out = await asyncio.to_thread(
                    run_gigatime_tiled,
                    str(file_path),
                    x,
                    y,
                    region_w,
                    region_h,
                    gigatime_params,
                    region_geojson,
                    str(gigatime_out_dir),
                    _progress_cb,
                    _cancel_cb,
                )
                # Persist output dir for serving heatmaps
                out_summary = out.get("summary") or {}
                out_summary["gigatime_output_dir"] = str(gigatime_out_dir)
                out["summary"] = out_summary
            finally:
                monitor_task.cancel()

            out["summary"]["processing_time_ms"] = int((time.time() - start) * 1000)
        else:
            out = run_tissue_classifier_placeholder(str(file_path), x, y, region_w, region_h, params={})

        # Check for cancellation after heavy work and before persisting results
        async with async_session() as sdb:
            r = await sdb.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
            curpred = r.scalar_one_or_none()
            if curpred and curpred.status == "cancel_requested":
                await sdb.execute(update(AIPrediction).where(AIPrediction.id == prediction_id).values(status="cancelled", result_summary=json.dumps({"error": "cancelled by user"})))
                await sdb.commit()
                return

        # If model returned an error in summary (e.g. HistoPLUS not loaded), persist as failed
        if out.get("summary", {}).get("error"):
            async with async_session() as db:
                await db.execute(
                    update(AIPrediction)
                    .where(AIPrediction.id == prediction_id)
                    .values(
                        status="failed",
                        result_geojson=json.dumps(out.get("results", {"type": "FeatureCollection", "features": []})),
                        result_summary=json.dumps(out["summary"]),
                    )
                )
                await db.commit()
            return

        # Persist prediction results
        async with async_session() as db:
            await db.execute(
                update(AIPrediction)
                .where(AIPrediction.id == prediction_id)
                .values(
                    status="completed",
                    result_geojson=json.dumps(out["results"]),
                    result_summary=json.dumps(out["summary"]),
                )
            )
            await db.commit()

        # Create annotation records for each detected object so they appear in the viewer's annotation layer.
        try:
            from app.models import Annotation

            features = out.get("results", {}).get("features", []) or []
            async with async_session() as db:
                for feat in features:
                    # Ensure feature is a GeoJSON Feature
                    if feat.get("type") != "Feature":
                        geojson_obj = {"type": "Feature", "geometry": feat.get("geometry", feat), "properties": feat.get("properties", {})}
                    else:
                        geojson_obj = feat
                    # Validate feature geometry coordinates — ignore features with coordinates outside slide bounds
                    try:
                        geom = geojson_obj.get("geometry", {})
                        coords = []
                        if geom.get("type") == "Polygon":
                            coords = geom.get("coordinates", [[]])[0]
                        elif geom.get("type") == "MultiPolygon":
                            coords = geom.get("coordinates", [[[[]]]])[0][0]
                        # check coordinate sanity
                        bad = False
                        max_dim = max(w, h)
                        for (cx, cy) in coords:
                            if not isinstance(cx, (int, float)) or not isinstance(cy, (int, float)):
                                bad = True
                                break
                            if cx < -1 or cy < -1 or cx > w * 1.5 or cy > h * 1.5:
                                bad = True
                                break
                        if bad or len(coords) < 3:
                            # skip this feature (likely artifact / outlier)
                            continue
                    except Exception:
                        continue
                    # Use parent_annotation_id if provided (so detected cells are clustered under the source region)
                    parent_id = getattr(pred, "parent_annotation_id", None) or prediction_id
                    ann = Annotation(
                        slide_id=slide.id,
                        geojson=json.dumps(geojson_obj),
                        label="cell",
                        description=f"Detected by {pred.model_name}",
                        annotation_type="prediction:cell",
                        color="#06b6d4",
                        parent_id=parent_id,
                    )
                    db.add(ann)
                await db.commit()
        except Exception:
            # Do not fail the prediction if annotation creation fails; log is printed server-side.
            import traceback

            print("Failed to create annotations for prediction:", prediction_id)
            print(traceback.format_exc())
    except Exception as e:
        import traceback

        tb = traceback.format_exc()
        print(tb)
        async with async_session() as db:
            await db.execute(
                update(AIPrediction)
                .where(AIPrediction.id == prediction_id)
                .values(status="failed", result_summary=json.dumps({"error": str(e), "traceback": tb}))
            )
            await db.commit()


@router.post("/predictions/{prediction_id}/cancel")
async def cancel_prediction(prediction_id: str):
    """Request cancellation of a pending or running prediction."""
    async with async_session() as session:
        result = await session.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
        pred = result.scalar_one_or_none()
        if not pred:
            raise HTTPException(status_code=404, detail="Prediction not found")
        # If already finished, cannot cancel
        if pred.status in ("completed", "failed", "cancelled"):
            return {"status": "cannot_cancel", "current": pred.status}
        # Mark as cancelled request; background worker should check and stop early.
        await session.execute(update(AIPrediction).where(AIPrediction.id == prediction_id).values(status="cancel_requested"))
        await session.commit()
    return {"status": "cancel_requested", "prediction_id": prediction_id}


@router.get("/models", response_model=list[ModelRegistryResponse])
async def list_models():
    async with async_session() as session:
        result = await session.execute(select(ModelRegistry).where(ModelRegistry.status == "active"))
        models = result.scalars().all()
        return [ModelRegistryResponse.model_validate(m) for m in models]


@router.get("/models/{model_id}", response_model=ModelRegistryResponse)
async def get_model(model_id: str):
    async with async_session() as session:
        result = await session.execute(select(ModelRegistry).where(ModelRegistry.id == model_id))
        model = result.scalar_one_or_none()
        if not model:
            raise HTTPException(status_code=404, detail="Model not found")
        return ModelRegistryResponse.model_validate(model)


@router.post("/predictions", response_model=PredictionResponse)
async def create_prediction(body: PredictionCreate, background_tasks: BackgroundTasks):
    async with async_session() as session:
        result = await session.execute(select(Slide).where(Slide.id == body.slide_id))
        slide = result.scalar_one_or_none()
        if not slide:
            result = await session.execute(select(Slide).where(Slide.slide_id == body.slide_id))
            slide = result.scalar_one_or_none()
        if not slide:
            raise HTTPException(status_code=404, detail="Slide not found")

        result = await session.execute(select(ModelRegistry).where(ModelRegistry.id == body.model_id))
        model = result.scalar_one_or_none()
        # Allow special built-in model ids even if not present in registry
        supported_fallback = {'cellpose-sam', 'watershed', 'voronoi', 'voronoi-cv', 'ki67', 'histoplus', 'gigatime'}
        if not model and body.model_id not in supported_fallback:
            raise HTTPException(status_code=404, detail="Model not found")
        # proceed without attempting runtime schema changes

        model_name = model.name if model else body.model_id
        model_version = model.version if model else "builtin"
        pred = AIPrediction(
            slide_id=slide.id,
            model_name=model_name,
            model_version=model_version,
            region_geojson=json.dumps(body.region_geojson) if body.region_geojson else None,
            parameters=json.dumps(body.parameters) if body.parameters else None,
            status="pending",
        )
        session.add(pred)
        await session.flush()
        pred_id = pred.id
        await session.commit()

    # Do NOT start background inference automatically.
    # Predictions are recorded but will only run when explicitly started by the user.

    return PredictionResponse(
        id=pred_id,
        slide_id=slide.id,
        model_name=model_name,
        model_version=model_version,
        status="pending",
        result_geojson=None,
        result_summary=None,
        progress=getattr(pred, "progress", None),
        logs=getattr(pred, "logs", None),
        created_at=pred.created_at.isoformat() if pred.created_at else "",
    )


@router.post("/predictions/{prediction_id}/start")
async def start_prediction(prediction_id: str, background_tasks: BackgroundTasks):
    """Explicitly start a pending prediction (no automatic runs)."""
    async with async_session() as session:
        result = await session.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
        pred = result.scalar_one_or_none()
        if not pred:
            raise HTTPException(status_code=404, detail="Prediction not found")
        if pred.status not in ("pending", "failed"):
            raise HTTPException(status_code=400, detail="Prediction is already running or completed")
    background_tasks.add_task(_run_prediction_task, prediction_id)
    return {"status": "started", "prediction_id": prediction_id}


@router.get("/predictions/{prediction_id}", response_model=PredictionResponse)
async def get_prediction(prediction_id: str):
    async with async_session() as session:
        result = await session.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
        pred = result.scalar_one_or_none()
        if not pred:
            raise HTTPException(status_code=404, detail="Prediction not found")

        geojson = json.loads(pred.result_geojson) if pred.result_geojson else None
        summary = json.loads(pred.result_summary) if pred.result_summary else None

        return PredictionResponse(
            id=pred.id,
            slide_id=pred.slide_id,
            model_name=pred.model_name,
            model_version=pred.model_version,
            status=pred.status,
            result_geojson=geojson,
            result_summary=summary,
            progress=getattr(pred, "progress", None),
            logs=getattr(pred, "logs", None),
            created_at=pred.created_at.isoformat() if pred.created_at else "",
        )


@router.get("/predictions", response_model=list[PredictionResponse])
async def list_predictions(slide_id: str | None = Query(None)):
    async with async_session() as session:
        query = select(AIPrediction)
        if slide_id:
            # Resolve slide_id to internal id if needed
            slide_result = await session.execute(select(Slide).where(Slide.id == slide_id))
            slide = slide_result.scalar_one_or_none()
            if not slide:
                slide_result = await session.execute(select(Slide).where(Slide.slide_id == slide_id))
                slide = slide_result.scalar_one_or_none()
            if slide:
                query = query.where(AIPrediction.slide_id == slide.id)
        query = query.order_by(AIPrediction.created_at.desc())
        result = await session.execute(query)
        preds = result.scalars().all()
        return [
            PredictionResponse(
                id=p.id,
                slide_id=p.slide_id,
                model_name=p.model_name,
                model_version=p.model_version,
                status=p.status,
                result_geojson=json.loads(p.result_geojson) if p.result_geojson else None,
                result_summary=json.loads(p.result_summary) if p.result_summary else None,
                progress=getattr(p, "progress", None),
                logs=getattr(p, "logs", None),
                created_at=p.created_at.isoformat() if p.created_at else "",
            )
            for p in preds
        ]


@router.delete("/predictions/{prediction_id}")
async def delete_prediction(prediction_id: str):
    async with async_session() as session:
        result = await session.execute(select(AIPrediction).where(AIPrediction.id == prediction_id))
        pred = result.scalar_one_or_none()
        if not pred:
            raise HTTPException(status_code=404, detail="Prediction not found")
        await session.delete(pred)
        await session.commit()
    return {"status": "deleted"}
