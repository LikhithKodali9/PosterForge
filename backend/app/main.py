"""
main.py - Creates the FastAPI application.

Run locally:   uvicorn app.main:app --reload --port 8000
API docs:      http://localhost:8000/docs   (generated automatically!)
On AWS Lambda: lambda_handler.py wraps this same app with Mangum.
"""
import logging
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import settings
from .renderer_client import RendererClient
from .repos import make_repo
from .routes import auth, gallery, live, posters
from .services import Services
from .storage import make_store

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


def create_app() -> FastAPI:
    app = FastAPI(
        title="PosterForge API",
        version="1.0.0",
        description="Auth, posters, gallery and live collaboration for PosterForge.",
    )
    app.state.services = Services(repo=make_repo(), store=make_store(), renderer=RendererClient())

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth.router)
    app.include_router(posters.router)
    app.include_router(gallery.router)
    app.include_router(live.router)

    @app.get("/api/health", tags=["meta"])
    async def health():
        return {
            "status": "ok",
            "mode": "server",
            "storage": settings.storage_backend,
            "renderer": "up" if await app.state.services.renderer.health() else "down",
        }

    # Local mode: serve thumbnails from ./data/files at /files
    if settings.storage_backend == "local":
        files_dir = os.path.join(settings.data_dir, "files")
        os.makedirs(files_dir, exist_ok=True)
        app.mount("/files", StaticFiles(directory=files_dir), name="files")

    return app


app = create_app()
