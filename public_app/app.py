import os
import queue
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pydantic import BaseModel

if __package__:
    from .pipeline import REPORT_VERSION, normalize_douban_id, run_pipeline
    from .storage import Storage
else:
    from pipeline import REPORT_VERSION, normalize_douban_id, run_pipeline
    from storage import Storage


BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("MOVIEGLOBE_DATA_DIR") or BASE_DIR / "data")
DB_PATH = DATA_DIR / "movieglobe.db"

storage = Storage(DB_PATH)
job_queue = queue.Queue()
worker_thread = None


def job_response(job):
    return {
        "job_id": job["id"],
        "douban_id": job["douban_id"],
        "status": job["status"],
        "progress": job["progress"],
        "message": job["message"],
        "error": job["error"],
        "report_url": f"/reports/{job['douban_id']}" if job["status"] == "ready" else None,
    }


def worker_loop():
    while True:
        job_id = job_queue.get()
        if job_id is None:
            break

        job = storage.get_job(job_id)
        if not job:
            job_queue.task_done()
            continue

        douban_id = job["douban_id"]

        def update_progress(percent, message):
            storage.update_job(job_id, status="processing", progress=percent, message=message, error=None)

        try:
            update_progress(1, "Preparing report workspace.")
            report = run_pipeline(douban_id, progress_callback=update_progress)
            storage.save_report(report)
            storage.update_job(
                job_id,
                status="ready",
                progress=100,
                message="Report completed successfully.",
                error=None,
            )
        except Exception as exc:
            storage.update_job(
                job_id,
                status="failed",
                progress=100,
                message="Report generation failed.",
                error=str(exc),
            )
        finally:
            job_queue.task_done()


@asynccontextmanager
async def lifespan(app):
    global worker_thread
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    storage.mark_processing_jobs_failed()
    worker_thread = threading.Thread(target=worker_loop, daemon=True)
    worker_thread.start()
    try:
        yield
    finally:
        job_queue.put(None)
        if worker_thread:
            worker_thread.join(timeout=2)


app = FastAPI(title="Movie Globe Public App", lifespan=lifespan)
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))


class CreateReportPayload(BaseModel):
    douban_id: str


@app.get("/healthz")
def healthcheck():
    return {"ok": True}


# Share the classic viewer's two assets without exposing project directories.
@app.get("/assets/legacy-globe.js")
def viewer_module():
    return FileResponse(BASE_DIR.parent / "frontend/src/legacy-globe.js", media_type="text/javascript")


@app.get("/assets/earth.webp")
def earth_texture():
    return FileResponse(BASE_DIR.parent / "web/assets/earth.webp", media_type="image/webp")


@app.get("/assets/globe.gl.min.js")
def globe_library():
    bundle = BASE_DIR.parent / "frontend/node_modules/globe.gl/dist/globe.gl.min.js"
    if bundle.is_file():
        return FileResponse(bundle, media_type="text/javascript")
    return RedirectResponse("https://cdn.jsdelivr.net/npm/globe.gl@2.45.0/dist/globe.gl.min.js")


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return templates.TemplateResponse(request=request, name="index.html")


@app.post("/api/reports")
def create_report(payload: CreateReportPayload):
    try:
        douban_id = normalize_douban_id(payload.douban_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    existing_report = storage.get_report(douban_id)
    if (
        existing_report
        and existing_report.get("movie_count", 0) > 0
        and existing_report.get("payload", {}).get("report_version") == REPORT_VERSION
    ):
        return {
            "status": "ready",
            "douban_id": douban_id,
            "report_url": f"/reports/{douban_id}",
        }

    active_job = storage.get_active_job(douban_id)
    if active_job:
        return job_response(active_job)

    job = storage.create_job(douban_id)
    job_queue.put(job["id"])
    return job_response(job)


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str):
    job = storage.get_job(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job_response(job)


@app.get("/api/reports/{douban_id}")
def get_report(douban_id: str):
    report = storage.get_report(douban_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found.")
    return JSONResponse(report["payload"])


@app.get("/reports/{douban_id}", response_class=HTMLResponse)
def report_page(request: Request, douban_id: str):
    report = storage.get_report(douban_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found.")

    return templates.TemplateResponse(
        request=request,
        name="report.html",
        context={
            "report_data": report["payload"],
            "report_title": report["payload"].get("title") or f"Movie Globe for {douban_id}",
        },
    )
