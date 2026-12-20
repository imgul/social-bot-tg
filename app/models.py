"""ORM models for the social-bot-tg pipeline."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# --------------------------------------------------------------------------- #
# Channels we receive posts from
# --------------------------------------------------------------------------- #
class Channel(Base):
    __tablename__ = "channels"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    chat_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    username: Mapped[str | None] = mapped_column(String(128), nullable=True)
    title: Mapped[str] = mapped_column(String(512), default="")
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    default_language: Mapped[str] = mapped_column(String(16), default="auto")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    posts: Mapped[list["Post"]] = relationship(back_populates="channel", cascade="all, delete-orphan")


# --------------------------------------------------------------------------- #
# Incoming Telegram posts
# --------------------------------------------------------------------------- #
POST_STATUS_NEW = "new"                 # just received
POST_STATUS_FILTERED = "filtered"       # removed by filter stage (promo/irrelevant)
POST_STATUS_PROCESSING = "processing"   # pipeline running
POST_STATUS_READY = "ready"             # processed, awaiting review (or auto-approved)
POST_STATUS_APPROVED = "approved"       # approved for publishing
POST_STATUS_PUBLISHED = "published"     # pushed to social channels
POST_STATUS_FAILED = "failed"           # pipeline or publish error


class Post(Base):
    __tablename__ = "posts"
    __table_args__ = (UniqueConstraint("channel_id", "telegram_message_id", name="uq_post_channel_msg"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    channel_id: Mapped[int] = mapped_column(ForeignKey("channels.id", ondelete="CASCADE"), index=True)
    telegram_message_id: Mapped[int] = mapped_column(Integer)
    telegram_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)

    raw_text: Mapped[str] = mapped_column(Text, default="")
    html_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    media: Mapped[list | None] = mapped_column(JSON, nullable=True)  # [{type, file_id, url, caption}]
    source_language: Mapped[str | None] = mapped_column(String(16), nullable=True)

    status: Mapped[str] = mapped_column(String(24), default=POST_STATUS_NEW, index=True)

    # stage outputs
    filter_verdict: Mapped[dict | None] = mapped_column(JSON, nullable=True)   # {keep, reason, promo, irrelevant, score}
    category: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    category_confidence: Mapped[float | None] = mapped_column(Float, nullable=True)
    tags: Mapped[list | None] = mapped_column(JSON, nullable=True)
    translated_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_language: Mapped[str | None] = mapped_column(String(16), nullable=True)
    rewritten_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    title: Mapped[str | None] = mapped_column(String(512), nullable=True)
    summary: Mapped[str | None] = mapped_column(Text, nullable=True)

    generated: Mapped[dict | None] = mapped_column(JSON, nullable=True)  # {blog:{...}, x:[...], ...}
    error: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    channel: Mapped[Channel] = relationship(back_populates="posts")
    deliveries: Mapped[list["Delivery"]] = relationship(back_populates="post", cascade="all, delete-orphan")


# --------------------------------------------------------------------------- #
# Workflow: ordered stages with editable prompts/config
# --------------------------------------------------------------------------- #
class Workflow(Base):
    __tablename__ = "workflows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    key: Mapped[str] = mapped_column(String(64), unique=True, index=True)   # e.g. "default"
    name: Mapped[str] = mapped_column(String(256), default="Default pipeline")
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    stages: Mapped[list["Stage"]] = relationship(
        back_populates="workflow", cascade="all, delete-orphan", order_by="Stage.position"
    )


class Stage(Base):
    """A single stage of a workflow (filter, categorize, translate, ...)."""

    __tablename__ = "stages"
    __table_args__ = (UniqueConstraint("workflow_id", "position", name="uq_stage_wf_pos"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    workflow_id: Mapped[int] = mapped_column(ForeignKey("workflows.id", ondelete="CASCADE"), index=True)
    key: Mapped[str] = mapped_column(String(64))          # filter | categorize | translate | rewrite | generate | publish
    name: Mapped[str] = mapped_column(String(256))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    position: Mapped[int] = mapped_column(Integer, default=0)
    prompt: Mapped[str | None] = mapped_column(Text, nullable=True)  # editable LLM prompt template
    config: Mapped[dict] = mapped_column(JSON, default=dict)         # stage-specific options

    workflow: Mapped[Workflow] = relationship(back_populates="stages")


# --------------------------------------------------------------------------- #
# Categories (taxonomy used by the categorize stage)
# --------------------------------------------------------------------------- #
class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    color: Mapped[str] = mapped_column(String(16), default="#5b8def")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)


# --------------------------------------------------------------------------- #
# Connected social accounts (where we publish)
# --------------------------------------------------------------------------- #
class SocialAccount(Base):
    __tablename__ = "social_accounts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    platform: Mapped[str] = mapped_column(String(32), index=True)  # x | linkedin | instagram | facebook | whatsapp | telegram
    name: Mapped[str] = mapped_column(String(256), default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    # credentials/tokens live here; secrets should preferably come from env vars
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


# --------------------------------------------------------------------------- #
# Publish log
# --------------------------------------------------------------------------- #
DELIVERY_PENDING = "pending"
DELIVERY_SENT = "sent"
DELIVERY_FAILED = "failed"
DELIVERY_SKIPPED = "skipped"


class Delivery(Base):
    __tablename__ = "deliveries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    post_id: Mapped[int] = mapped_column(ForeignKey("posts.id", ondelete="CASCADE"), index=True)
    social_account_id: Mapped[int | None] = mapped_column(
        ForeignKey("social_accounts.id", ondelete="SET NULL"), nullable=True
    )
    platform: Mapped[str] = mapped_column(String(32), index=True)
    status: Mapped[str] = mapped_column(String(16), default=DELIVERY_PENDING, index=True)
    payload: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(512), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    post: Mapped[Post] = relationship(back_populates="deliveries")
    social_account: Mapped[SocialAccount | None] = relationship()


# --------------------------------------------------------------------------- #
# Global settings (key/value, JSON values)
# --------------------------------------------------------------------------- #
class Setting(Base):
    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    value: Mapped[dict | str | list | None] = mapped_column(JSON, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
