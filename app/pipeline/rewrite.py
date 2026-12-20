"""Stage 4 — Rewrite: turn the (translated) post into clean, engaging copy
and extract a title + summary."""

from __future__ import annotations

import re

from app.llm import llm

URL_RX = re.compile(r"https?://\S+")


def _strip_noise(text: str) -> str:
    """Light cleanup used when no LLM is available."""
    t = text
    t = re.sub(r"[ \t]+", " ", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    # drop t.me join spam lines
    t = "\n".join(
        line for line in t.splitlines()
        if not re.search(r"(t\.me/\w+|join (our|the) channel|subscribe to)", line, re.I)
        or URL_RX.search(line) is None
    )
    return t.strip()


def _heuristic(text: str) -> dict:
    cleaned = _strip_noise(text)
    # title = first non-empty line, trimmed of URLs
    first_line = next((ln.strip() for ln in cleaned.splitlines() if ln.strip()), "")
    title = URL_RX.sub("", first_line).strip(" -–—:")[:110] or "Update"
    sentences = re.split(r"(?<=[.!?؟])\s+", cleaned)
    summary = " ".join(sentences[:2])[:400]
    body = cleaned
    return {"title": title, "summary": summary, "body": body, "engine": "heuristic"}


async def run_rewrite(text: str, *, prompt: str | None = None, config: dict | None = None) -> dict:
    """Return {title, summary, body}."""
    snippet = text[:6000]
    base = _heuristic(snippet)
    if not llm.available:
        return base

    sys = (
        "You are an editor for a tech media brand. Rewrite Telegram posts into "
        "clear, factual, engaging copy. No hype, no emojis spam, no clickbait. "
        "Keep links. Always answer JSON only."
    )
    tmpl = prompt or (
        "Rewrite this post.\n\n\"\"\"\n{text}\n\"\"\"\n\n"
        "Return JSON: {{\"title\": \"<=90 chars compelling headline\", "
        "\"summary\": \"2-3 sentence summary\", "
        "\"body\": \"full rewritten article-ready text, markdown, with links preserved\"}}"
    )
    data = await llm.chat_json(tmpl.format(text=snippet), system=sys)
    if not data:
        return base

    title = str(data.get("title") or base["title"]).strip()
    summary = str(data.get("summary") or base["summary"]).strip()
    body = str(data.get("body") or base["body"]).strip()
    return {"title": title[:160], "summary": summary, "body": body, "engine": "llm"}
