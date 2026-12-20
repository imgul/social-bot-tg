"""Shared ingestion path: normalized post dict → DB row → pipeline run."""

from __future__ import annotations

import asyncio
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Channel, Post, utcnow

log = logging.getLogger("ingest")


async def ingest_normalized_post(db: Session, data: dict) -> int:
    """Persist a normalized post and kick off the pipeline in the background.

    `data` shape (see telegram_ingest.extract_post):
      {chat_id, chat_title, username, message_id, text, media, url, description?}
    """
    # -- channel upsert ----------------------------------------------------
    chat_id = str(data["chat_id"])
    channel = db.execute(select(Channel).where(Channel.chat_id == chat_id)).scalar_one_or_none()
    if channel is None:
        channel = Channel(
            chat_id=chat_id,
            username=data.get("username"),
            title=data.get("chat_title") or data.get("username") or "Unknown",
            description=data.get("description"),
        )
        db.add(channel)
        db.flush()
    else:
        if data.get("username") and not channel.username:
            channel.username = data["username"]
        if data.get("description") and not channel.description:
            channel.description = data["description"]

    # -- dedupe ------------------------------------------------------------
    msg_id = int(data.get("message_id") or 0)
    existing = db.execute(
        select(Post).where(Post.channel_id == channel.id, Post.telegram_message_id == msg_id)
    ).scalar_one_or_none()
    if existing is not None:
        return existing.id

    post = Post(
        channel_id=channel.id,
        telegram_message_id=msg_id,
        telegram_url=data.get("url"),
        raw_text=data.get("text") or "",
        media=data.get("media"),
        created_at=utcnow(),
    )
    db.add(post)
    db.commit()
    post_id = post.id
    log.info("ingested post %s from %s", post_id, channel.title)

    # -- run pipeline off the request path ---------------------------------
    asyncio.create_task(_run(post_id))
    return post_id


async def _run(post_id: int) -> None:
    from app.db import SessionLocal
    from app.pipeline.runner import run_pipeline

    db = SessionLocal()
    try:
        await run_pipeline(db, post_id)
    except Exception:  # noqa: BLE001
        log.exception("pipeline crashed for post %s", post_id)
    finally:
        db.close()
