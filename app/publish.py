"""Social publishing adapters.

Each adapter knows how to publish one platform's content. Credentials come
from `SocialAccount.config` (or env fallbacks). When credentials are missing
the adapter runs in *dry-run* mode: it records exactly what would have been
posted without calling the network, so the whole workflow can be demoed.
"""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass, field
from typing import Any

import httpx

log = logging.getLogger("publish")


@dataclass
class PublishResult:
    ok: bool
    external_id: str | None = None
    error: str | None = None
    dry_run: bool = False
    detail: dict[str, Any] = field(default_factory=dict)


# --------------------------------------------------------------------------- #
# X (Twitter) — POST /2/tweets (OAuth2 user context bearer token)
# --------------------------------------------------------------------------- #
async def publish_x(text: str, cfg: dict) -> PublishResult:
    token = cfg.get("access_token") or os.getenv("X_ACCESS_TOKEN", "")
    if not token:
        return PublishResult(ok=True, dry_run=True, external_id="dry-run", detail={"would_post": text[:280]})
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            # a thread = chain of tweets via reply_in_reply_to_tweet_id
            tweet_id = None
            for i, chunk in enumerate(text.split("\n\n")):
                payload: dict[str, Any] = {"text": chunk[:280]}
                if tweet_id:
                    payload["reply"] = {"in_reply_to_tweet_id": tweet_id}
                r = await client.post(
                    "https://api.twitter.com/2/tweets",
                    json=payload,
                    headers={"Authorization": f"Bearer {token}"},
                )
                if r.status_code >= 400:
                    return PublishResult(ok=False, error=f"X API {r.status_code}: {r.text[:300]}")
                tweet_id = r.json().get("data", {}).get("id")
                if i == 0:
                    first_id = tweet_id
            return PublishResult(ok=True, external_id=str(first_id))
    except httpx.HTTPError as exc:
        return PublishResult(ok=False, error=str(exc))


# --------------------------------------------------------------------------- #
# LinkedIn — POST https://api.linkedin.com/rest/posts (ugcPosts v2)
# --------------------------------------------------------------------------- #
async def publish_linkedin(text: str, cfg: dict) -> PublishResult:
    token = cfg.get("access_token") or os.getenv("LINKEDIN_ACCESS_TOKEN", "")
    author = cfg.get("author_urn") or os.getenv("LINKEDIN_AUTHOR_URN", "")  # e.g. urn:li:person:xxxx
    if not token or not author:
        return PublishResult(ok=True, dry_run=True, external_id="dry-run", detail={"would_post": text[:500]})
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(
                "https://api.linkedin.com/rest/posts",
                json={
                    "author": author,
                    "commentary": text,
                    "visibility": "PUBLIC",
                    "distributionState": "DRAFT",
                    "lifecycleState": "PUBLISHED",
                    "isReshareDisabledByAuthor": False,
                },
                headers={
                    "Authorization": f"Bearer {token}",
                    "LinkedIn-Version": "202506",
                    "X-Restli-Protocol-Version": "2.0.0",
                },
            )
            if r.status_code >= 400:
                return PublishResult(ok=False, error=f"LinkedIn {r.status_code}: {r.text[:300]}")
            post_id = r.headers.get("x-restli-id") or "ok"
            return PublishResult(ok=True, external_id=post_id)
    except httpx.HTTPError as exc:
        return PublishResult(ok=False, error=str(exc))


# --------------------------------------------------------------------------- #
# Instagram Graph API — media container → publish (needs a public image URL)
# --------------------------------------------------------------------------- #
async def publish_instagram(text: str, cfg: dict) -> PublishResult:
    token = cfg.get("access_token") or os.getenv("INSTAGRAM_ACCESS_TOKEN", "")
    ig_user = cfg.get("user_id") or os.getenv("INSTAGRAM_USER_ID", "")
    image_url = cfg.get("image_url") or os.getenv("INSTAGRAM_IMAGE_URL", "")
    if not token or not ig_user:
        return PublishResult(ok=True, dry_run=True, external_id="dry-run", detail={"would_post": text[:500]})
    if not image_url:
        return PublishResult(ok=False, error="Instagram requires an image URL (set config.image_url)")
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            create = await client.post(
                f"https://graph.facebook.com/v19.0/{ig_user}/media",
                data={"image_url": image_url, "caption": text[:2200], "access_token": token},
            )
            if create.status_code >= 400:
                return PublishResult(ok=False, error=f"IG container {create.status_code}: {create.text[:300]}")
            container = create.json().get("id")
            publish = await client.post(
                f"https://graph.facebook.com/v19.0/{ig_user}/media_publish",
                data={"creation_id": container, "access_token": token},
            )
            if publish.status_code >= 400:
                return PublishResult(ok=False, error=f"IG publish {publish.status_code}: {publish.text[:300]}")
            return PublishResult(ok=True, external_id=publish.json().get("id", "ok"))
    except httpx.HTTPError as exc:
        return PublishResult(ok=False, error=str(exc))


# --------------------------------------------------------------------------- #
# Facebook Page feed — POST /{page-id}/feed
# --------------------------------------------------------------------------- #
async def publish_facebook(text: str, cfg: dict) -> PublishResult:
    token = cfg.get("page_access_token") or os.getenv("FACEBOOK_PAGE_TOKEN", "")
    page_id = cfg.get("page_id") or os.getenv("FACEBOOK_PAGE_ID", "")
    if not token or not page_id:
        return PublishResult(ok=True, dry_run=True, external_id="dry-run", detail={"would_post": text[:500]})
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(
                f"https://graph.facebook.com/v19.0/{page_id}/feed",
                data={"message": text, "access_token": token},
            )
            if r.status_code >= 400:
                return PublishResult(ok=False, error=f"FB {r.status_code}: {r.text[:300]}")
            return PublishResult(ok=True, external_id=r.json().get("id", "ok"))
    except httpx.HTTPError as exc:
        return PublishResult(ok=False, error=str(exc))


# --------------------------------------------------------------------------- #
# WhatsApp Channel — via WhatsApp Business Cloud API (template/broadcast) or
# a generic webhook. Channels don't accept arbitrary messages through the
# consumer app, so the common integration is a webhook/automation bridge.
# --------------------------------------------------------------------------- #
async def publish_whatsapp(text: str, cfg: dict) -> PublishResult:
    cfg = cfg if isinstance(cfg, dict) else {}
    webhook = cfg.get("webhook_url") or os.getenv("WHATSAPP_WEBHOOK_URL", "")
    if not webhook:
        return PublishResult(ok=True, dry_run=True, external_id="dry-run", detail={"would_post": text[:500]})
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            r = await client.post(webhook, json={"platform": "whatsapp", "text": text})
            if r.status_code >= 400:
                return PublishResult(ok=False, error=f"WA webhook {r.status_code}: {r.text[:300]}")
            return PublishResult(ok=True, external_id="webhook")
    except httpx.HTTPError as exc:
        return PublishResult(ok=False, error=str(exc))


# --------------------------------------------------------------------------- #
# Telegram channel cross-post (bot must be admin of the target channel)
# --------------------------------------------------------------------------- #
async def publish_telegram(text: str, cfg: dict) -> PublishResult:
    from app.telegram_ingest import send_telegram

    chat_id = cfg.get("chat_id") or os.getenv("TELEGRAM_TARGET_CHAT_ID", "")
    token = cfg.get("bot_token") or settings_token()
    if not chat_id or not token:
        return PublishResult(ok=True, dry_run=True, external_id="dry-run", detail={"would_post": text[:500]})
    try:
        res = await send_telegram(chat_id, text, token=token)
        return PublishResult(ok=True, external_id=str(res.get("message_id")))
    except Exception as exc:  # noqa: BLE001
        return PublishResult(ok=False, error=str(exc))


def settings_token() -> str:
    from app.config import settings

    return settings.telegram_bot_token


PUBLISHERS = {
    "x": publish_x,
    "linkedin": publish_linkedin,
    "instagram": publish_instagram,
    "facebook": publish_facebook,
    "whatsapp": publish_whatsapp,
    "telegram": publish_telegram,
}


async def publish(platform: str, text: str, cfg: dict | None = None) -> PublishResult:
    fn = PUBLISHERS.get(platform)
    if fn is None:
        return PublishResult(ok=False, error=f"unknown platform: {platform}")
    try:
        return await fn(text, cfg or {})
    except Exception as exc:  # noqa: BLE001
        log.exception("publish %s failed", platform)
        return PublishResult(ok=False, error=str(exc))
