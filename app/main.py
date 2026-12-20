"""FastAPI application: admin API + static admin panel + Telegram ingestor."""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api import router as api_router
from app.config import settings
from app.db import init_db

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
)
log = logging.getLogger("app")

STATIC_DIR = Path(__file__).parent / "static"

ingestor = None  # set in lifespan when a bot token exists


@asynccontextmanager
async def lifespan(app: FastAPI):
    global ingestor
    init_db()

    # seed default workflow / categories / demo posts
    from app.db import SessionLocal
    from app.seed import seed

    db = SessionLocal()
    try:
        seed(db)
        # run the pipeline over seeded demo posts so the panel opens with content
        from sqlalchemy import select
        from app.models import Post, POST_STATUS_READY, POST_STATUS_FILTERED

        pending = db.execute(
            select(Post.id).where(Post.generated.is_(None), Post.status == POST_STATUS_READY)
        ).scalars().all()
        for pid in pending:
            from app.pipeline.runner import run_pipeline
            await run_pipeline(db, pid)
        # also record filter verdicts for pre-filtered demo posts
        for p in db.execute(select(Post).where(Post.status == POST_STATUS_FILTERED)).scalars():
            if p.filter_verdict is None:
                p.filter_verdict = {"keep": False, "reason": "Rejected", "engine": "seed"}
        db.commit()
    finally:
        db.close()

    # Telegram ingestion (only when a token is configured)
    if settings.telegram_bot_token:
        from app.ingest import ingest_normalized_post
        from app.telegram_ingest import TelegramIngestor
        from app.db import SessionLocal as _SL

        async def on_post(data: dict) -> None:
            s = _SL()
            try:
                await ingest_normalized_post(s, data)
            finally:
                s.close()

        ingestor = TelegramIngestor(on_post)
        ingestor.start()
        log.info("Telegram ingestion started")
    else:
        log.info("TELEGRAM_BOT_TOKEN not set — running without live Telegram ingestion (demo mode: %s)", settings.demo_enabled)

    yield

    if ingestor is not None:
        await ingestor.stop()


app = FastAPI(title="social-bot-tg", lifespan=lifespan)
app.include_router(api_router)

app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/api/health")
def health():
    return {"ok": True}


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("unhandled error on %s", request.url.path)
    return JSONResponse(status_code=500, content={"detail": "internal error"})


@app.get("/")
def index():
    return FileResponse(STATIC_DIR / "index.html")
