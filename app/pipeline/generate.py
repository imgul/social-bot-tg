"""Stage 5 — Generate: create a blog post + per-platform social copy.

Platforms: blog, x (Twitter), linkedin, whatsapp, instagram, facebook.
Each generator returns a platform-specific structure stored in post.generated.
"""

from __future__ import annotations

import re
from typing import Any

from app.llm import llm

PLATFORMS = ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"]

HASHTAG_RX = re.compile(r"#[\w\u0600-\u06FF\u4E00-\u9FFF]+")


def _tags_from(text: str, extra: list[str] | None = None) -> list[str]:
    tags = [t.lstrip("#") for t in HASHTAG_RX.findall(text)]
    for t in extra or []:
        t = t.strip().lstrip("#")
        if t and t not in tags:
            tags.append(t)
    return tags[:8]


def _hashtags(tags: list[str], limit: int = 5) -> str:
    return " ".join(f"#{re.sub(r'[^A-Za-z0-9_]', '', t)}" for t in tags[:limit] if re.sub(r"[^A-Za-z0-9_]", "", t))


# --------------------------------------------------------------------------- #
# Heuristic templates (no LLM)
# --------------------------------------------------------------------------- #
def _heuristic_generate(title: str, summary: str, body: str, tags: list[str], url: str | None) -> dict[str, Any]:
    tags = tags or ["tech"]
    tag_str = _hashtags(tags)
    link_line = f"\n\nRead more: {url}" if url else ""
    first_para = (summary or body).split("\n\n")[0][:500]

    # X: a short thread (max 4 tweets, each <= 280 chars)
    x_thread: list[str] = []
    hook = f"{title}"[:240]
    x_thread.append(hook + (f" 🔗 {url}" if url and len(hook) + len(url) + 8 < 280 else ""))
    rest = re.sub(r"\s+", " ", first_para).strip()
    while rest and len(x_thread) < 4:
        piece = rest[:250]
        cut = piece.rfind(" ")
        if cut > 100:
            piece, rest = piece[:cut].strip(), rest[cut:].strip()
        else:
            rest = ""
        if piece:
            x_thread.append(piece + (f" {tag_str}" if tag_str and len(x_thread) > 1 and len(piece) + len(tag_str) < 275 else ""))

    linkedin = (
        f"{title}\n\n{first_para}{link_line}\n\n"
        f"What do you think? 👇\n\n{tag_str}"
    )

    whatsapp = f"📢 *{title}*\n\n{first_para[:600]}{link_line}"

    ig_caption = f"{title}\n\n{first_para[:900]}\n\n{tag_str}"
    ig_caption = ig_caption[:2200]

    facebook = f"{title}\n\n{first_para}{link_line}\n\n{tag_str}"

    blog_body = body if body.strip() else first_para
    blog_md = (
        f"# {title}\n\n"
        f"*{summary}*\n\n"
        f"{blog_body}\n\n"
        f"---\n**Source:** {url if url else 'Telegram channel'}\n"
    )

    return {
        "blog": {"title": title, "summary": summary, "content_md": blog_md},
        "x": x_thread,
        "linkedin": linkedin,
        "whatsapp": whatsapp,
        "instagram": ig_caption,
        "facebook": facebook,
        "engine": "heuristic",
    }


# --------------------------------------------------------------------------- #
# LLM generation
# --------------------------------------------------------------------------- #
async def _llm_generate(title: str, summary: str, body: str, tags: list[str], url: str | None, platforms: list[str], prompt: str | None) -> dict | None:
    sys = (
        "You are a social media editor for a tech/AI media brand. "
        "Write platform-native copy: no hashtags in WhatsApp, max 3 hashtags "
        "on X, 3-5 on LinkedIn/Instagram/Facebook. X posts must be under 280 "
        "characters each. Instagram caption under 2000 chars. "
        "Always answer JSON only."
    )
    tmpl = prompt or (
        "Create content for platforms: {platforms}.\n\n"
        "Title: {title}\nSummary: {summary}\n"
        "Article:\n\"\"\"\n{body}\n\"\"\"\n"
        "Suggested tags: {tags}\nCanonical URL: {url}\n\n"
        "Return JSON: {{"
        '"blog": {{"title": str, "summary": str, "content_md": str}}, '
        '"x": [str, ...], "linkedin": str, "whatsapp": str, '
        '"instagram": str, "facebook": str}'
        "}}"
    )
    user = tmpl.format(
        platforms=", ".join(platforms),
        title=title, summary=summary, body=body[:4000],
        tags=", ".join(tags) or "-", url=url or "-",
    )
    data = await llm.chat_json(user, system=sys, )
    if not data:
        return None

    out: dict[str, Any] = {"engine": "llm"}
    if "blog" in platforms:
        blog = data.get("blog") if isinstance(data.get("blog"), dict) else {}
        out["blog"] = {
            "title": str(blog.get("title") or title),
            "summary": str(blog.get("summary") or summary),
            "content_md": str(blog.get("content_md") or ""),
        }
    if "x" in platforms:
        x = data.get("x")
        if isinstance(x, str):
            x = [x]
        if isinstance(x, list):
            out["x"] = [str(t)[:280] for t in x][:6]
    for p in ("linkedin", "whatsapp", "instagram", "facebook"):
        if p in platforms and isinstance(data.get(p), str):
            out[p] = data[p]
    return out if len(out) > 1 else None


async def run_generate(
    title: str,
    summary: str,
    body: str,
    tags: list[str] | None = None,
    url: str | None = None,
    platforms: list[str] | None = None,
    *,
    prompt: str | None = None,
    config: dict | None = None,
) -> dict[str, Any]:
    platforms = [p for p in (platforms or PLATFORMS) if p in PLATFORMS]
    tags = tags or []

    result = None
    if llm.available:
        result = await _llm_generate(title, summary, body, tags, url, platforms, prompt)
    if result is None:
        result = _heuristic_generate(title, summary, body, tags, url)

    # keep only requested platforms
    filtered = {k: v for k, v in result.items() if k in platforms or k == "engine"}
    filtered["platforms"] = platforms
    return filtered
