"""Admin REST API + session auth."""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.models import (
    DELIVERY_FAILED,
    DELIVERY_SENT,
    Category,
    Channel,
    Delivery,
    Post,
    Setting,
    SocialAccount,
    Stage,
    Workflow,
    POST_STATUS_APPROVED,
    POST_STATUS_FILTERED,
    POST_STATUS_PUBLISHED,
    POST_STATUS_READY,
    POST_STATUS_FAILED,
)
from app.pipeline.runner import run_pipeline

log = logging.getLogger("api")

router = APIRouter(prefix="/api")

SESSION_COOKIE = "sb_session"
SESSION_TTL = 60 * 60 * 24 * 14  # 14 days


# --------------------------------------------------------------------------- #
# Auth helpers
# --------------------------------------------------------------------------- #
def _sign(payload: str) -> str:
    return hmac.new(settings.secret_key.encode(), payload.encode(), hashlib.sha256).hexdigest()


def issue_session() -> str:
    nonce = secrets.token_hex(8)
    exp = str(int(time.time()) + SESSION_TTL)
    return f"{exp}.{nonce}.{_sign(exp + '.' + nonce)}"


def valid_session(token: str | None) -> bool:
    if not token:
        return False
    parts = token.split(".")
    if len(parts) != 3:
        return False
    exp, nonce, sig = parts
    if not hmac.compare_digest(sig, _sign(exp + "." + nonce)):
        return False
    try:
        return int(exp) > time.time()
    except ValueError:
        return False


def _extract_token(request: Request) -> str | None:
    """Session token from the Authorization header, X-Session header, or cookie.

    Header-based auth is the primary path: previews embedded in an iframe are
    subject to third-party cookie blocking (Chrome/Safari), which silently
    drops Set-Cookie and would otherwise loop users back to the login page.
    """
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        tok = auth[7:].strip()
        if tok:
            return tok
    tok = request.headers.get("X-Session-Token", "")
    if tok:
        return tok
    return request.cookies.get(SESSION_COOKIE)


def require_auth(request: Request) -> None:
    if not valid_session(_extract_token(request)):
        raise HTTPException(status_code=401, detail="unauthorized")


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# --------------------------------------------------------------------------- #
# Schemas
# --------------------------------------------------------------------------- #
class LoginIn(BaseModel):
    password: str


class ChannelIn(BaseModel):
    chat_id: str
    username: str | None = None
    title: str = ""
    description: str | None = None
    default_language: str = "auto"
    enabled: bool = True


class StageIn(BaseModel):
    id: int
    enabled: bool | None = None
    prompt: str | None = None
    config: dict[str, Any] | None = None
    position: int | None = None


class WorkflowIn(BaseModel):
    stages: list[StageIn] = Field(default_factory=list)
    settings: dict[str, Any] | None = None


class PostPatchIn(BaseModel):
    title: str | None = None
    summary: str | None = None
    rewritten_text: str | None = None
    translated_text: str | None = None
    category: str | None = None
    tags: list[str] | None = None
    generated: dict[str, Any] | None = None


class CategoryIn(BaseModel):
    name: str
    description: str | None = None
    color: str = "#5b8def"
    enabled: bool = True


class SocialAccountIn(BaseModel):
    platform: str
    name: str = ""
    enabled: bool = True
    config: dict[str, Any] = Field(default_factory=dict)


class SimulateIn(BaseModel):
    channel: str = "Demo Channel"
    username: str = "demo_channel"
    text: str
    description: str | None = None


# --------------------------------------------------------------------------- #
# Auth
# --------------------------------------------------------------------------- #
@router.post("/login")
def login(body: LoginIn, response: Response):
    if not hmac.compare_digest(body.password, settings.admin_password):
        # constant-ish time, generic error
        raise HTTPException(status_code=401, detail="invalid password")
    token = issue_session()
    response.set_cookie(
        SESSION_COOKIE, token, max_age=SESSION_TTL,
        httponly=True, samesite="lax", path="/",
    )
    # token is also returned so the SPA can keep it in localStorage and send
    # it as a header (works even when cookies are blocked in embedded frames)
    return {"ok": True, "token": token}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie(SESSION_COOKIE, path="/")
    return {"ok": True}


@router.get("/me")
def me(request: Request):
    return {"authorized": valid_session(_extract_token(request))}


# --------------------------------------------------------------------------- #
# Dashboard
# --------------------------------------------------------------------------- #
@router.get("/stats")
def stats(db: Session = Depends(get_db), _: None = Depends(require_auth)):
    def count(status: str) -> int:
        return db.execute(select(func.count(Post.id)).where(Post.status == status)).scalar_one()

    total = db.execute(select(func.count(Post.id))).scalar_one()
    top_categories = [
        {"name": r[0], "count": r[1]}
        for r in db.execute(
            select(Post.category, func.count(Post.id))
            .where(Post.category.is_not(None), Post.status != POST_STATUS_FILTERED)
            .group_by(Post.category).order_by(func.count(Post.id).desc()).limit(6)
        ).all()
    ]
    recent = db.execute(
        select(Post).order_by(Post.created_at.desc()).limit(8)
    ).scalars().all()
    deliveries = db.execute(
        select(Delivery.status, func.count(Delivery.id)).group_by(Delivery.status)
    ).all()
    return {
        "total_posts": total,
        "ready": count(POST_STATUS_READY),
        "approved": count(POST_STATUS_APPROVED),
        "published": count(POST_STATUS_PUBLISHED),
        "filtered": count(POST_STATUS_FILTERED),
        "failed": count(POST_STATUS_FAILED),
        "channels": db.execute(select(func.count(Channel.id))).scalar_one(),
        "social_accounts": db.execute(select(func.count(SocialAccount.id))).scalar_one(),
        "deliveries": {s: c for s, c in deliveries},
        "top_categories": top_categories,
        "recent": [_post_brief(p) for p in recent],
        "llm_available": settings.llm_available,
        "telegram_connected": bool(settings.telegram_bot_token),
    }


def _post_brief(p: Post) -> dict:
    return {
        "id": p.id,
        "title": (p.title or (p.raw_text or "")[:80]).strip(),
        "channel": p.channel.title if p.channel else "?",
        "category": p.category,
        "status": p.status,
        "created_at": p.created_at.isoformat() if p.created_at else None,
    }


# --------------------------------------------------------------------------- #
# Channels
# --------------------------------------------------------------------------- #
@router.get("/channels")
def list_channels(db: Session = Depends(get_db), _: None = Depends(require_auth)):
    rows = db.execute(select(Channel).order_by(Channel.created_at.desc())).scalars().all()
    return [
        {
            "id": c.id, "chat_id": c.chat_id, "username": c.username, "title": c.title,
            "description": c.description, "default_language": c.default_language,
            "enabled": c.enabled, "created_at": c.created_at.isoformat() if c.created_at else None,
            "post_count": db.execute(select(func.count(Post.id)).where(Post.channel_id == c.id)).scalar_one(),
        }
        for c in rows
    ]


@router.post("/channels")
def create_channel(body: ChannelIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    existing = db.execute(select(Channel).where(Channel.chat_id == body.chat_id)).scalar_one_or_none()
    if existing:
        raise HTTPException(409, "channel already exists")
    ch = Channel(**body.model_dump())
    db.add(ch)
    db.commit()
    return {"id": ch.id}


@router.patch("/channels/{channel_id}")
def update_channel(channel_id: int, body: ChannelIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    ch = db.get(Channel, channel_id)
    if not ch:
        raise HTTPException(404, "not found")
    for k, v in body.model_dump().items():
        setattr(ch, k, v)
    db.commit()
    return {"ok": True}


@router.delete("/channels/{channel_id}")
def delete_channel(channel_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    ch = db.get(Channel, channel_id)
    if not ch:
        raise HTTPException(404, "not found")
    db.delete(ch)
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Posts
# --------------------------------------------------------------------------- #
@router.get("/posts")
def list_posts(
    status: str | None = None,
    category: str | None = None,
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
    db: Session = Depends(get_db),
    _: None = Depends(require_auth),
):
    stmt = select(Post)
    if status:
        stmt = stmt.where(Post.status == status)
    if category:
        stmt = stmt.where(Post.category == category)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(Post.raw_text.like(like) | Post.title.like(like))
    total = db.execute(stmt.with_only_columns(func.count(Post.id))).scalar_one()
    rows = db.execute(
        stmt.order_by(Post.created_at.desc()).limit(limit).offset(offset)
    ).scalars().all()
    return {"total": total, "items": [_post_brief(p) | {"tags": p.tags} for p in rows]}


@router.get("/posts/{post_id}")
def get_post(post_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    p = db.get(Post, post_id)
    if not p:
        raise HTTPException(404, "not found")
    deliveries = db.execute(select(Delivery).where(Delivery.post_id == p.id)).scalars().all()
    return {
        "id": p.id,
        "channel": {"id": p.channel.id, "title": p.channel.title, "username": p.channel.username}
        if p.channel else None,
        "telegram_message_id": p.telegram_message_id,
        "telegram_url": p.telegram_url,
        "raw_text": p.raw_text,
        "media": p.media,
        "status": p.status,
        "source_language": p.source_language,
        "target_language": p.target_language,
        "filter_verdict": p.filter_verdict,
        "category": p.category,
        "category_confidence": p.category_confidence,
        "tags": p.tags,
        "translated_text": p.translated_text,
        "rewritten_text": p.rewritten_text,
        "title": p.title,
        "summary": p.summary,
        "generated": p.generated,
        "error": p.error,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "deliveries": [
            {
                "id": d.id, "platform": d.platform, "status": d.status,
                "external_id": d.external_id, "error": d.error,
                "sent_at": d.sent_at.isoformat() if d.sent_at else None,
            }
            for d in deliveries
        ],
    }


@router.patch("/posts/{post_id}")
def update_post(post_id: int, body: PostPatchIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    p = db.get(Post, post_id)
    if not p:
        raise HTTPException(404, "not found")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(p, k, v)
    db.commit()
    return {"ok": True}


@router.post("/posts/{post_id}/approve")
def approve_post(post_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    p = db.get(Post, post_id)
    if not p:
        raise HTTPException(404, "not found")
    if p.status == POST_STATUS_FILTERED:
        raise HTTPException(400, "cannot approve a filtered post")
    p.status = POST_STATUS_APPROVED
    db.commit()
    return {"ok": True}


@router.post("/posts/{post_id}/reject")
def reject_post(post_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    p = db.get(Post, post_id)
    if not p:
        raise HTTPException(404, "not found")
    p.status = POST_STATUS_FILTERED
    p.filter_verdict = (p.filter_verdict or {}) | {"keep": False, "reason": "Rejected by admin"}
    db.commit()
    return {"ok": True}


@router.post("/posts/{post_id}/reprocess")
async def reprocess_post(post_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    p = db.get(Post, post_id)
    if not p:
        raise HTTPException(404, "not found")
    await run_pipeline(db, post_id)
    return {"ok": True, "status": p.status}


@router.post("/posts/{post_id}/publish")
async def publish_post(post_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    from app.publish import publish as do_publish
    import asyncio

    p = db.get(Post, post_id)
    if not p:
        raise HTTPException(404, "not found")
    if p.status == POST_STATUS_FILTERED:
        raise HTTPException(400, "cannot publish a filtered post")
    if not p.generated:
        raise HTTPException(400, "post has no generated content — run the pipeline first")

    accounts = db.execute(select(SocialAccount).where(SocialAccount.enabled.is_(True))).scalars().all()
    if not accounts:
        raise HTTPException(400, "no enabled social accounts configured")

    gen = p.generated
    results = []
    for acc in accounts:
        plat = acc.platform
        content = _content_for(gen, plat)
        if content is None:
            d = Delivery(post_id=p.id, social_account_id=acc.id, platform=plat,
                         status="skipped", payload={"reason": "no content for platform"})
            db.add(d)
            results.append({"platform": plat, "status": "skipped"})
            continue
        res = await do_publish(plat, content, acc.config or {})
        d = Delivery(
            post_id=p.id, social_account_id=acc.id, platform=plat,
            status=DELIVERY_SENT if res.ok else DELIVERY_FAILED,
            payload={"text": content[:2000], "dry_run": res.dry_run},
            external_id=res.external_id, error=res.error,
        )
        if res.ok:
            from app.models import utcnow
            d.sent_at = utcnow()
        db.add(d)
        results.append({"platform": plat, "status": d.status, "error": res.error, "dry_run": res.dry_run})

    sent = sum(1 for r in results if r["status"] == DELIVERY_SENT)
    if sent:
        p.status = POST_STATUS_PUBLISHED
    db.commit()
    return {"ok": True, "results": results}


def _content_for(gen: dict, platform: str) -> str | None:
    if platform == "blog":
        blog = gen.get("blog") or {}
        if isinstance(blog, dict) and blog.get("content_md"):
            return f"# {blog.get('title', '')}\n\n{blog.get('summary', '')}\n\n{blog['content_md']}"
        return None
    if platform == "x":
        x = gen.get("x")
        if isinstance(x, list) and x:
            return "\n\n".join(x)
        if isinstance(x, str) and x:
            return x
        return None
    val = gen.get(platform)
    return val if isinstance(val, str) and val.strip() else None


# --------------------------------------------------------------------------- #
# Workflow
# --------------------------------------------------------------------------- #
@router.get("/workflow")
def get_workflow(db: Session = Depends(get_db), _: None = Depends(require_auth)):
    wf = db.execute(select(Workflow).where(Workflow.key == "default")).scalar_one_or_none()
    if wf is None:
        raise HTTPException(404, "workflow not seeded")
    stages = db.execute(
        select(Stage).where(Stage.workflow_id == wf.id).order_by(Stage.position)
    ).scalars().all()
    s = db.get(Setting, "workflow_settings")
    return {
        "id": wf.id, "name": wf.name, "description": wf.description, "enabled": wf.enabled,
        "settings": s.value if s and isinstance(s.value, dict) else {},
        "stages": [
            {"id": st.id, "key": st.key, "name": st.name, "enabled": st.enabled,
             "position": st.position, "prompt": st.prompt, "config": st.config or {}}
            for st in stages
        ],
    }


@router.put("/workflow")
def update_workflow(body: WorkflowIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    for s in body.stages:
        st = db.get(Stage, s.id)
        if not st:
            continue
        if s.enabled is not None:
            st.enabled = s.enabled
        if s.prompt is not None:
            st.prompt = s.prompt
        if s.config is not None:
            st.config = s.config
        if s.position is not None:
            st.position = s.position
    if body.settings is not None:
        row = db.get(Setting, "workflow_settings")
        if row is None:
            row = Setting(key="workflow_settings", value=body.settings)
            db.add(row)
        else:
            row.value = body.settings
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Categories
# --------------------------------------------------------------------------- #
@router.get("/categories")
def list_categories(db: Session = Depends(get_db), _: None = Depends(require_auth)):
    rows = db.execute(select(Category).order_by(Category.id)).scalars().all()
    return [{"id": c.id, "name": c.name, "description": c.description,
             "color": c.color, "enabled": c.enabled} for c in rows]


@router.post("/categories")
def create_category(body: CategoryIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    if db.execute(select(Category).where(Category.name == body.name)).scalar_one_or_none():
        raise HTTPException(409, "category exists")
    c = Category(**body.model_dump())
    db.add(c)
    db.commit()
    return {"id": c.id}


@router.patch("/categories/{cat_id}")
def update_category(cat_id: int, body: CategoryIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    c = db.get(Category, cat_id)
    if not c:
        raise HTTPException(404, "not found")
    for k, v in body.model_dump().items():
        setattr(c, k, v)
    db.commit()
    return {"ok": True}


@router.delete("/categories/{cat_id}")
def delete_category(cat_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    c = db.get(Category, cat_id)
    if not c:
        raise HTTPException(404, "not found")
    db.delete(c)
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Social accounts
# --------------------------------------------------------------------------- #
@router.get("/social-accounts")
def list_social(db: Session = Depends(get_db), _: None = Depends(require_auth)):
    rows = db.execute(select(SocialAccount).order_by(SocialAccount.id)).scalars().all()
    return [{"id": a.id, "platform": a.platform, "name": a.name, "enabled": a.enabled,
             "has_credentials": bool(a.config), "config": _mask(a.config)} for a in rows]


def _mask(cfg: dict) -> dict:
    """Never return secrets to the browser."""
    out = {}
    for k, v in (cfg or {}).items():
        if isinstance(v, str) and any(s in k.lower() for s in ("token", "secret", "key", "password")):
            out[k] = v[:4] + "…" if len(v) > 4 else "****"
        else:
            out[k] = v
    return out


@router.post("/social-accounts")
def create_social(body: SocialAccountIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    a = SocialAccount(**body.model_dump())
    db.add(a)
    db.commit()
    return {"id": a.id}


@router.patch("/social-accounts/{acc_id}")
def update_social(acc_id: int, body: SocialAccountIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    a = db.get(SocialAccount, acc_id)
    if not a:
        raise HTTPException(404, "not found")
    data = body.model_dump()
    # merge config so masked values sent back by the UI don't wipe secrets
    if a.config:
        merged = dict(a.config)
        for k, v in (data.get("config") or {}).items():
            if isinstance(v, str) and v.endswith("…"):
                continue  # masked placeholder — keep existing secret
            merged[k] = v
        data["config"] = merged
    for k, v in data.items():
        setattr(a, k, v)
    db.commit()
    return {"ok": True}


@router.delete("/social-accounts/{acc_id}")
def delete_social(acc_id: int, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    a = db.get(SocialAccount, acc_id)
    if not a:
        raise HTTPException(404, "not found")
    db.delete(a)
    db.commit()
    return {"ok": True}


# --------------------------------------------------------------------------- #
# Simulated ingestion (demo / testing without Telegram)
# --------------------------------------------------------------------------- #
@router.post("/simulate")
async def simulate(body: SimulateIn, db: Session = Depends(get_db), _: None = Depends(require_auth)):
    from app.ingest import ingest_normalized_post

    post_id = await ingest_normalized_post(db, {
        "chat_id": f"-100demo{abs(hash(body.username)) % 10**10}",
        "chat_title": body.channel,
        "username": body.username,
        "message_id": int(time.time()) % 1_000_000,
        "text": body.text,
        "media": None,
        "url": None,
        "description": body.description,
    })
    p = db.get(Post, post_id)
    return {"id": post_id, "status": p.status if p else None}
