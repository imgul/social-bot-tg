"""Stage 1 — Filter: drop promotional / irrelevant posts.

Heuristic rules run always (cheap, no LLM needed); when an LLM is
available it gets the final say with a JSON verdict.
"""

from __future__ import annotations

import re
from typing import Any

from app.llm import llm

# Promo / spam signals across languages (channels come in many languages).
PROMO_PATTERNS = [
    r"\b(buy now|shop now|order now|50% off|discount code|promo code|use code\s+\w+|free trial|limited offer|click the link in bio|link in bio)\b",
    r"\b(subscribe now|follow and (?:win|repost)|giveaway|airdrop|whitelist|mint now|dm for prices?)\b",
    r"\b(سعر|خصم|عرض خاص|اشترِ|زیاد|تخفیف|کد تخفیف)\b",           # ar/fa promo words
    r"(تخفیف|کد تخفیف|خرید|سفارش|قیمت ویژه)",                       # fa
    r"(优惠|折扣|限时|秒杀|包邮|代购|加微)",                          # zh
    r"(распродажа|скидка|купить|промокод)",                           # ru
    r"(regalos?|descuento|comprar ahora|código de descuento)",       # es
    r"(giveaway|секрет|партнёрск)",                                   # ru spam-ish
]

# Irrelevant topics for a tech/startup/AI content network.
IRRELEVANT_PATTERNS = [
    r"\b(weight loss|lose belly fat|crypto signals group|forex signals|porn|onlyfans)\b",
    r"(لاغری|درمان|فال|طالع)",                                       # fa
    r"(减肥|丰胸|风水|算命)",                                          # zh
]

PROMO_RX = [re.compile(p, re.I) for p in PROMO_PATTERNS]
IRRELEVANT_RX = [re.compile(p, re.I) for p in IRRELEVANT_PATTERNS]

MAX_TEXT = 6000


def _heuristic_verdict(text: str, channel_desc: str) -> dict[str, Any]:
    lowered = text.lower()
    promo_hits = [rx.pattern for rx in PROMO_RX if rx.search(text)]
    irrel_hits = [rx.pattern for rx in IRRELEVANT_RX if rx.search(text)]

    # Very short posts that are nothing but links/emoji are usually junk.
    words = re.findall(r"\w+", text)
    link_only = len(words) < 4 and ("http" in lowered or "t.me/" in lowered)

    promo = bool(promo_hits)
    irrelevant = bool(irrel_hits) or link_only
    keep = not (promo or irrelevant)

    if promo:
        reason = "Promotional / spam content detected"
    elif irrelevant:
        reason = "Off-topic or link-only post"
    else:
        reason = "Relevant content"

    # Simple relevance signal: overlap with the channel description.
    score = 0.9 if keep else 0.15
    if keep and channel_desc:
        desc_words = set(re.findall(r"\w+", channel_desc.lower()))
        text_words = set(re.findall(r"\w+", lowered))
        overlap = len(desc_words & text_words) / max(len(desc_words), 1)
        score = round(min(1.0, 0.5 + overlap), 2)

    return {"keep": keep, "promo": promo, "irrelevant": irrelevant, "score": score, "reason": reason, "engine": "heuristic"}


async def run_filter(text: str, channel_desc: str, *, prompt: str | None = None, config: dict | None = None) -> dict[str, Any]:
    """Return {keep, reason, promo, irrelevant, score}."""
    snippet = text[:MAX_TEXT]

    base = _heuristic_verdict(snippet, channel_desc)
    if not llm.available:
        return base

    sys = (
        "You are a strict content moderator for a network of tech, AI, "
        "startup and developer Telegram channels. Decide whether a post is "
        "worth republishing. Reject advertising, affiliate spam, scams, "
        "giveaways, crypto pump content, and anything unrelated to "
        "technology, AI, programming, startups, science or developer tools."
    )
    tmpl = prompt or (
        "Channel context: {channel}\n\n"
        "Post:\n\"\"\"\n{text}\n\"\"\"\n\n"
        "Answer with JSON only: {{\"keep\": true/false, \"promo\": true/false, "
        "\"irrelevant\": true/false, \"score\": 0.0-1.0, \"reason\": \"one sentence\"}}"
    )
    user = tmpl.format(channel=channel_desc or "unknown", text=snippet)
    data = await llm.chat_json(user, system=sys)
    if not data:
        return base

    keep = bool(data.get("keep", base["keep"]))
    return {
        "keep": keep,
        "promo": bool(data.get("promo", False)),
        "irrelevant": bool(data.get("irrelevant", False)),
        "score": float(data.get("score", base["score"])),
        "reason": str(data.get("reason", base["reason"])),
        "engine": "llm",
    }
