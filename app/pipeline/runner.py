"""Pipeline runner: executes workflow stages against a Post row."""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.lang import detect_language
from app.models import (
    POST_STATUS_APPROVED,
    POST_STATUS_FAILED,
    POST_STATUS_FILTERED,
    POST_STATUS_PUBLISHED,
    POST_STATUS_PROCESSING,
    POST_STATUS_READY,
    Category,
    Post,
    Stage,
    Workflow,
)
from app.pipeline import categorize as categorize_stage
from app.pipeline import filter as filter_stage
from app.pipeline import generate as generate_stage
from app.pipeline import rewrite as rewrite_stage
from app.pipeline import translate as translate_stage

log = logging.getLogger("pipeline")


def get_default_workflow(db: Session) -> Workflow | None:
    wf = db.execute(select(Workflow).where(Workflow.key == "default")).scalar_one_or_none()
    if wf is None:
        wf = db.execute(select(Workflow).order_by(Workflow.id)).scalars().first()
    return wf


def get_stage_map(db: Session, workflow: Workflow) -> dict[str, Stage]:
    stages = db.execute(select(Stage).where(Stage.workflow_id == workflow.id).order_by(Stage.position)).scalars()
    return {s.key: s for s in stages}


def _stage_kwargs(stage: Stage | None) -> dict[str, Any]:
    if stage is None:
        return {}
    return {"prompt": stage.prompt, "config": stage.config or {}}


async def run_pipeline(db: Session, post_id: int) -> Post:
    """Run all enabled workflow stages for a post. Mutates and returns the post."""
    post = db.get(Post, post_id)
    if post is None:
        raise ValueError(f"post {post_id} not found")

    post.status = POST_STATUS_PROCESSING
    post.error = None
    db.commit()

    try:
        wf = get_default_workflow(db)
        stages = get_stage_map(db, wf) if wf else {}
        enabled = wf is not None and any(s.enabled for s in stages.values())

        text = post.raw_text or post.html_text or ""
        if not text.strip() and post.media:
            # fall back to media captions
            text = " ".join((m.get("caption") or "") for m in post.media if isinstance(m, dict))

        channel = post.channel
        channel_desc = " ".join(filter(None, [channel.title if channel else "", channel.description if channel else ""]))

        categories = db.execute(select(Category.name).where(Category.enabled.is_(True))).scalars().all()
        categories = list(categories) or None

        target_lang = (channel.default_language if channel and channel.default_language not in (None, "auto") else None) or "en"

        # --- 1. filter -----------------------------------------------------
        f_stage = stages.get("filter")
        if enabled and f_stage is not None and f_stage.enabled:
            verdict = await filter_stage.run_filter(text, channel_desc, **_stage_kwargs(f_stage))
            post.filter_verdict = verdict
            if not verdict.get("keep", True):
                post.status = POST_STATUS_FILTERED
                db.commit()
                log.info("post %s filtered out: %s", post.id, verdict.get("reason"))
                return post
        else:
            post.filter_verdict = {"keep": True, "reason": "Filter stage disabled", "score": 1.0, "engine": "skip"}

        # --- 2. categorize -------------------------------------------------
        c_stage = stages.get("categorize")
        if enabled and c_stage is not None and c_stage.enabled:
            res = await categorize_stage.run_categorize(text, categories, **_stage_kwargs(c_stage))
            post.category = res["category"]
            post.category_confidence = res.get("confidence")
            post.tags = res.get("tags") or []
        else:
            post.category = post.category or "Other"
            post.tags = post.tags or []

        # --- 3. translate --------------------------------------------------
        t_stage = stages.get("translate")
        source_lang = detect_language(text)
        post.source_language = source_lang
        if enabled and t_stage is not None and t_stage.enabled:
            res = await translate_stage.run_translate(text, target_lang, source_lang, **_stage_kwargs(t_stage))
            post.translated_text = res["text"]
            post.target_language = res["target"]
        else:
            post.translated_text = text
            post.target_language = target_lang

        working = post.translated_text or text

        # --- 4. rewrite ----------------------------------------------------
        r_stage = stages.get("rewrite")
        if enabled and r_stage is not None and r_stage.enabled:
            res = await rewrite_stage.run_rewrite(working, **_stage_kwargs(r_stage))
            post.title = res["title"]
            post.summary = res["summary"]
            post.rewritten_text = res["body"]
        else:
            post.title = working[:100].split("\n")[0]
            post.summary = working[:300]
            post.rewritten_text = working

        # --- 5. generate ---------------------------------------------------
        g_stage = stages.get("generate")
        platforms = (g_stage.config or {}).get("platforms") if g_stage else None
        if enabled and g_stage is not None and g_stage.enabled:
            res = await generate_stage.run_generate(
                post.title or "Update",
                post.summary or "",
                post.rewritten_text or working,
                tags=post.tags or [],
                url=post.telegram_url,
                platforms=platforms,
                **_stage_kwargs(g_stage),
            )
            post.generated = res
        else:
            post.generated = None

        # --- done ----------------------------------------------------------
        # If auto-approve is enabled in workflow settings, skip the review queue.
        from app.models import Setting

        auto_approve = False
        s = db.get(Setting, "workflow_settings")
        if s is not None and isinstance(s.value, dict):
            auto_approve = bool(s.value.get("auto_approve", False))

        post.status = POST_STATUS_APPROVED if auto_approve else POST_STATUS_READY
        db.commit()
        log.info("post %s processed → %s (category=%s)", post.id, post.status, post.category)
        return post

    except Exception as exc:  # noqa: BLE001 — pipeline must never crash the bot
        log.exception("pipeline failed for post %s", post_id)
        db.rollback()
        post = db.get(Post, post_id)
        if post is not None:
            post.status = POST_STATUS_FAILED
            post.error = str(exc)[:2000]
            db.commit()
        return post
