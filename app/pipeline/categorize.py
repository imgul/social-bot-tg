"""Stage 2 — Categorize: assign a category + tags to the post."""

from __future__ import annotations

import re
from typing import Any

from app.llm import llm

DEFAULT_CATEGORIES = [
    "AI / LLM",
    "Open Source & GitHub",
    "Programming & Dev",
    "Startups & VC",
    "Science & Research",
    "Tech Industry News",
    "Productivity & Tools",
    "Other",
]

# Keyword fallback mapping (used when no LLM is available).
_KEYWORD_MAP: list[tuple[str, list[str]]] = [
    ("AI / LLM", ["llm", "gpt", "chatgpt", "claude", "openai", "anthropic", "gemini", "deepseek", "model", "agent", "agi", "neural", "transformer", "diffusion", "ai "]),
    ("Open Source & GitHub", ["github", "repo", "open source", "stars", "fork", "release", "mit license", "apache", "pull request"]),
    ("Programming & Dev", ["python", "javascript", "react", "rust", "golang", "docker", "kubernetes", "api", "framework", "compiler", "devops", "css", "sql"]),
    ("Startups & VC", ["startup", "funding", "seed", "series a", "raised", "valuation", "vc", "investor", "pitch", "accelerator"]),
    ("Science & Research", ["paper", "arxiv", "research", "study", "quantum", "biology", "physics", "breakthrough"]),
    ("Tech Industry News", ["apple", "google", "microsoft", "meta", "amazon", "acquisition", "ipo", "layoff", "earnings"]),
    ("Productivity & Tools", ["tool", "app", "extension", "workflow", "shortcut", "notion", "obsidian", "tips"]),
]


def _heuristic(text: str, categories: list[str]) -> dict[str, Any]:
    lowered = text.lower()
    best_cat, best_hits = "Other", 0
    for cat, keys in _KEYWORD_MAP:
        if cat not in categories:
            continue
        hits = sum(1 for k in keys if k in lowered)
        if hits > best_hits:
            best_cat, best_hits = cat, hits
    tags = re.findall(r"#[\w\u0600-\u06FF\u4E00-\u9FFF]+", text)[:8]
    conf = 0.75 if best_hits else 0.4
    return {"category": best_cat, "confidence": conf, "tags": tags, "engine": "heuristic"}


async def run_categorize(
    text: str,
    categories: list[str] | None = None,
    *,
    prompt: str | None = None,
    config: dict | None = None,
) -> dict[str, Any]:
    cats = categories or DEFAULT_CATEGORIES
    snippet = text[:4000]
    base = _heuristic(snippet, cats)
    if not llm.available:
        return base

    sys = "You classify Telegram posts for a tech media network. Always answer JSON only."
    tmpl = prompt or (
        "Categories: {cats}\n\n"
        "Post:\n\"\"\"\n{text}\n\"\"\"\n\n"
        "Return JSON: {{\"category\": \"<one of the categories>\", "
        "\"confidence\": 0.0-1.0, \"tags\": [\"up to 6 short hashtags without #\"]}}"
    )
    user = tmpl.format(cats=", ".join(cats), text=snippet)
    data = await llm.chat_json(user, system=sys)
    if not data:
        return base

    cat = str(data.get("category", base["category"]))
    if cat not in cats:
        cat = base["category"]
    tags = data.get("tags") or base["tags"]
    if isinstance(tags, list):
        tags = [str(t).lstrip("#")[:40] for t in tags][:6]
    else:
        tags = base["tags"]
    try:
        conf = float(data.get("confidence", base["confidence"]))
    except (TypeError, ValueError):
        conf = base["confidence"]
    return {"category": cat, "confidence": conf, "tags": tags, "engine": "llm"}
