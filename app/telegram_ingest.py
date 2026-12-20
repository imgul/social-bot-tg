"""Telegram ingestion: long-polls the Bot API for channel posts.

Telegram does not allow bots to join channels as plain members — the bot
must be added as an ADMIN of each channel. Once added it receives every
`channel_post` update, which is what we hook into here.

Runs on asyncio inside the FastAPI lifespan; stops cleanly on shutdown.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Callable, Coroutine

import httpx

from app.config import settings

log = logging.getLogger("telegram")

API = "https://api.telegram.org"


class TelegramError(RuntimeError):
    pass


class TelegramClient:
    def __init__(self, token: str) -> None:
        self.token = token
        self._client = httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=15.0))

    @property
    def base(self) -> str:
        return f"{API}/bot{self.token}"

    async def call(self, method: str, **params: Any) -> Any:
        try:
            resp = await self._client.post(f"{self.base}/{method}", json=params)
        except httpx.HTTPError as exc:
            raise TelegramError(f"network error calling {method}: {exc}") from exc
        data = resp.json()
        if not data.get("ok"):
            raise TelegramError(f"{method} failed: {data.get('description', resp.text)}")
        return data["result"]

    async def get_updates(self, offset: int, timeout: int = 30) -> list[dict]:
        return await self.call("getUpdates", offset=offset, timeout=timeout, allowed_updates=["channel_post", "edited_channel_post"])

    async def send_message(self, chat_id: str, text: str, **kwargs: Any) -> dict:
        return await self.call("sendMessage", chat_id=chat_id, text=text, **kwargs)

    async def close(self) -> None:
        await self._client.aclose()


def extract_post(update: dict) -> dict | None:
    """Turn a channel_post update into a normalized dict for the DB."""
    msg = update.get("channel_post") or update.get("edited_channel_post")
    if not msg:
        return None
    chat = msg.get("chat", {})
    text = msg.get("text") or msg.get("caption") or ""
    entities = msg.get("entities") or msg.get("caption_entities") or []

    # Reconstruct text with links (simplified: use `text` + url entities)
    if entities and text:
        chars = list(text)
        for ent in sorted(entities, key=lambda e: e.get("offset", 0), reverse=True):
            if ent.get("type") != "url":
                continue
            off, ln = ent.get("offset", 0), ent.get("length", 0)
            url = text[off:off + ln]
            if url and not url.startswith("http"):
                chars[off:off + ln] = list(f"https://{url}")
        text = "".join(chars)

    media: list[dict] = []
    if msg.get("photo"):
        media.append({"type": "photo", "file_id": msg["photo"][-1]["file_id"], "caption": msg.get("caption", "")})
    for kind in ("video", "document", "animation", "audio", "voice", "sticker"):
        if msg.get(kind):
            item = msg[kind]
            media.append({"type": kind, "file_id": item.get("file_id"), "caption": msg.get("caption", "")})
    if msg.get("video_note"):
        media.append({"type": "video_note", "file_id": msg["video_note"].get("file_id"), "caption": ""})

    username = (chat.get("username") or "").lstrip("@") or None
    url = f"https://t.me/{username}/{msg['message_id']}" if username else None

    return {
        "chat_id": str(chat.get("id")),
        "chat_title": chat.get("title") or username or "Unknown channel",
        "username": username,
        "message_id": msg.get("message_id", 0),
        "text": text,
        "media": media or None,
        "url": url,
    }


class TelegramIngestor:
    """Long-poll loop that feeds normalized posts into `on_post`."""

    def __init__(self, on_post: Callable[[dict], Coroutine[Any, Any, None]]) -> None:
        self.client = TelegramClient(settings.telegram_bot_token)
        self.on_post = on_post
        self._task: asyncio.Task | None = None
        self._stopping = False

    async def _loop(self) -> None:
        offset = 0
        backoff = 1
        while not self._stopping:
            try:
                updates = await self.client.get_updates(offset, timeout=30)
                backoff = 1
                for upd in updates:
                    offset = upd["update_id"] + 1
                    parsed = extract_post(upd)
                    if parsed:
                        try:
                            await self.on_post(parsed)
                        except Exception:  # noqa: BLE001
                            log.exception("failed handling post")
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001
                log.warning("telegram poll error: %s — retry in %ss", exc, backoff)
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 60)

    def start(self) -> None:
        self._task = asyncio.get_event_loop().create_task(self._loop(), name="tg-ingest")

    async def stop(self) -> None:
        self._stopping = True
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
        await self.client.close()


async def send_telegram(channel_chat_id: str, text: str, token: str | None = None) -> dict:
    """Publish a message to a Telegram channel (bot must be admin there)."""
    client = TelegramClient(token or settings.telegram_bot_token)
    try:
        return await client.send_message(channel_chat_id, text)
    finally:
        await client.close()
