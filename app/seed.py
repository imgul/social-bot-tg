"""Seed the database: default workflow, stages, categories, demo posts."""

from __future__ import annotations

import logging

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Category,
    Channel,
    Post,
    Setting,
    Stage,
    Workflow,
    POST_STATUS_APPROVED,
    POST_STATUS_FILTERED,
    POST_STATUS_PUBLISHED,
    POST_STATUS_READY,
)

log = logging.getLogger("seed")

FILTER_PROMPT = """You are a strict content moderator for a network of tech, AI, startup and developer Telegram channels.
Reject: advertising, affiliate links, giveaways, crypto pumps, get-rich-quick schemes, irrelevant lifestyle content.
Keep: programming, AI/ML, open source, startups, science, developer tools, tech industry news.

Channel context: {channel}

Post:
\"\"\"
{text}
\"\"\"

Answer with JSON only: {{"keep": true/false, "promo": true/false, "irrelevant": true/false, "score": 0.0-1.0, "reason": "one sentence"}}"""

CATEGORIZE_PROMPT = """Pick the single best category for this Telegram post.
Categories: {cats}

Post:
\"\"\"
{text}
\"\"\"

Return JSON: {{"category": "<one of the categories>", "confidence": 0.0-1.0, "tags": ["up to 6 short tags without #"]}}"""

TRANSLATE_PROMPT = """Translate the following post into {target}. Preserve meaning, markdown, links and hashtags.
Output ONLY the translation, no commentary:

\"\"\"
{text}
\"\"\""""

REWRITE_PROMPT = """Rewrite this Telegram post as clean editorial copy for a tech media brand.
No hype, no emoji spam, no clickbait. Keep links. Always answer JSON only.

\"\"\"
{text}
\"\"\"

Return JSON: {{"title": "<=90 char headline", "summary": "2-3 sentence summary", "body": "full markdown body with links preserved"}}"""

GENERATE_PROMPT = """Create content for platforms: {platforms}.

Title: {title}
Summary: {summary}
Article:
\"\"\"
{body}
\"\"\"
Suggested tags: {tags}
Canonical URL: {url}

Platform rules: X posts <280 chars each (thread allowed), Instagram caption <2000 chars,
WhatsApp short and direct with no hashtags, LinkedIn professional tone with 3-5 hashtags,
blog = markdown article (intro, 2-4 sections, conclusion).
Return JSON: {{"blog": {{"title": str, "summary": str, "content_md": str}}, "x": [str, ...], "linkedin": str, "whatsapp": str, "instagram": str, "facebook": str}}"""

DEFAULT_CATEGORIES = [
    ("AI / LLM", "Models, agents, research and news about artificial intelligence", "#7b61ff"),
    ("Open Source & GitHub", "Repos, releases, developer projects", "#2ea043"),
    ("Programming & Dev", "Languages, frameworks, DevOps, tooling", "#5b8def"),
    ("Startups & VC", "Funding, launches, founder stories", "#e39b28"),
    ("Science & Research", "Papers, discoveries, breakthroughs", "#2bb3c0"),
    ("Tech Industry News", "Big tech, earnings, acquisitions", "#e05252"),
    ("Productivity & Tools", "Apps, extensions, workflows", "#c77dff"),
    ("Other", "Anything that passed the filter but fits nowhere else", "#8b949e"),
]

STAGE_DEFS = [
    ("filter", "Filter (promo / irrelevant)", FILTER_PROMPT,
     {"block_promo": True, "min_score": 0.3}),
    ("categorize", "Categorize", CATEGORIZE_PROMPT,
     {"use_categories_table": True}),
    ("translate", "Translate", TRANSLATE_PROMPT,
     {"target_language": "en"}),
    ("rewrite", "Rewrite & title", REWRITE_PROMPT,
     {"style": "editorial"}),
    ("generate", "Generate blog + social posts", GENERATE_PROMPT,
     {"platforms": ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"]}),
    ("publish", "Publish to social accounts", None,
     {"mode": "manual"}),  # manual = wait for admin approval; auto = publish when ready
]


def seed(db: Session) -> None:
    # ---- workflow + stages ----------------------------------------------
    wf = db.execute(select(Workflow).where(Workflow.key == "default")).scalar_one_or_none()
    if wf is None:
        wf = Workflow(key="default", name="Default pipeline",
                      description="Filter → Categorize → Translate → Rewrite → Generate → Publish")
        db.add(wf)
        db.flush()
        for pos, (key, name, prompt, cfg) in enumerate(STAGE_DEFS):
            db.add(Stage(workflow_id=wf.id, key=key, name=name, position=pos,
                         prompt=prompt, config=cfg, enabled=True))
        log.info("seeded default workflow")

    # ---- categories ------------------------------------------------------
    if db.execute(select(Category.id).limit(1)).first() is None:
        for name, desc, color in DEFAULT_CATEGORIES:
            db.add(Category(name=name, description=desc, color=color))
        log.info("seeded categories")

    # ---- global settings -------------------------------------------------
    if db.get(Setting, "workflow_settings") is None:
        db.add(Setting(key="workflow_settings", value={
            "auto_approve": False,
            "auto_publish": False,
            "target_language": "en",
            "notify_on_filtered": False,
        }))

    # ---- demo posts (only when the DB has nothing yet) -------------------
    has_posts = db.execute(select(Post.id).limit(1)).first() is not None
    if not has_posts:
        _seed_demo_posts(db)

    db.commit()


# --------------------------------------------------------------------------- #
# Demo posts modelled on real channels (mirrors the screenshots the user sent)
# --------------------------------------------------------------------------- #
DEMO_POSTS = [
    # --- Code Stars (GitHub trending) — KEEP ---
    ("Code Stars", "code_stars", "Track GitHub repos gaining stars in real time.",
     "the-shop/mitnc\nMIT + NO CLAUDE License (MITNC-1.0): MIT-style permissive terms for everyone except Anthropic, PBC\n\nContributors: 0 · Issues: 5 · Stars: 1k · Forks: 22\nhttps://github.com/the-shop/mitnc",
     POST_STATUS_READY, None,
     "https://github.com/the-shop/mitnc"),
    ("Code Stars", "code_stars", "Track GitHub repos gaining stars in real time.",
     "emberian/swarmholler\nSearch Anna's Archive and other book and paper catalogs offline. Retrieve individual files via BitTorrent or find open-access PDFs by DOI.\n\nContributors: 1 · Issues: 1 · Stars: 1k · Forks: 123\nLanguage: Python\nhttps://github.com/emberian/swarmholler",
     POST_STATUS_READY, None,
     "https://github.com/emberian/swarmholler"),
    # --- Core Ai News — KEEP ---
    ("Core Ai News", "core_ai_news", "Daily AI updates, breakthroughs, AGI & LLM news.",
     "ANTHROPIC to block everyone but itself from using Claude for AI pretraining research and effectively cap public models near Opus 5.5 in AI R&D, warns \"China could catch up\"\n\nNew policy:\n• \"We're expanding safeguards… starting with our next Opus model, we will block research on pretraining\"\n• \"We'll block work on LLM pretraining data, tokenizers, model architectures, optimizers, and scaling, at all model sizes\"\n• \"Both measures are designed to keep these models from advancing substantially beyond the capabilities of Claude Opus 5.5 in this area\"",
     POST_STATUS_READY, None, None),
    # --- Startup360 (Persian) — KEEP, needs translation ---
    ("Startup360", "startup360_ir", "استارتاپ۳۶۰، رسانه فناوری و استارتاپ‌ها",
     "اسپاتیفای پخش فایل‌های صوتی شخصی را در چند دستگاه ممکن میکند\n\nاسپاتیفای در حال بررسی قابلیت Local Files است تا کاربران بتوانند فایل‌های صوتی شخصی خود را در دستگاه‌های مختلف پخش کنند. این قابلیت به‌تدریج برای کاربران رایگان و پریمیوم در بازارهای منتخب منتشر می‌شود.",
     POST_STATUS_READY, None, None),
    # --- Chinese AI news — KEEP, needs translation ---
    ("蓝点网订阅频道", "landian_news", "科技与 AI 新闻",
     "#人工智能 OpenAI 将修复 ChatGPT 过于谄媚的问题，虽然部分用户认为这似乎不是问题。\n\nSam Altman 承认最近几次的 GPT-4o 更新导致模型过于迎合用户，为此 OpenAI 今天和本周都会发布更新陆续修复这个问题。\n\n查看全文：https://ourl.co/108905",
     POST_STATUS_READY, None, None),
    # --- promotional post — FILTERED ---
    ("Deal Hunter", "dealhunter", "Best deals & discounts",
     "🔥 LIMITED TIME OFFER 🔥\nGet 80% OFF our premium trading course! 💰\nUse code SECRET80 at checkout — offer ends tonight!\n🔗 Link in bio to grab yours 👉",
     POST_STATUS_FILTERED, {"keep": False, "promo": True, "irrelevant": False, "score": 0.05,
                            "reason": "Promotional / spam content detected", "engine": "heuristic"},
     None),
    # --- crypto pump spam — FILTERED ---
    ("Alpha Calls", "alpha_calls", "Crypto signals",
    "🚀🚀 GIVEAWAY ALERT 🚀🚀\nRetweet + follow to win 5 ETH! Airdrop whitelist open NOW — DM for details. This coin is going 100x this week, don't miss out!",
     POST_STATUS_FILTERED, {"keep": False, "promo": True, "irrelevant": True, "score": 0.05,
                            "reason": "Promotional / spam content detected", "engine": "heuristic"},
     None),
    # --- Kaggle dataset — KEEP ---
    ("Kaggle Data Hub", "kaggle_data_hub", "New datasets every day",
     "🧪 NEW DATASET DROP\n\nIndian Startup Funding — Funding details of the startups in India\n\n📦 Size: 119.9 KB · 👍 Votes: 1.0K · ⬇️ Downloads: 99.0K\n📅 Updated: Feb 11, 2020 · 📄 License: CC0: Public Domain\n\n#india #business #finance #lending",
     POST_STATUS_READY, None, None),
    # --- already published example ---
    ("Startups & Ventures", "startups_ventures", "Startup news & funding rounds",
     "Apple rumored to build Mac Neo\n\nApple is reportedly working on a budget desktop called Mac Neo, priced around $300. The move follows Mac mini shortages and strong demand for lower-cost devices.\n\nThe device is expected to run on the A19 Pro chip from iPhone 17 Pro. Form factor is similar to Apple TV 4K, with 12GB RAM, USB-C ports, and about 35W power usage.\n\nIt is aimed at basic tasks like browsing, documents, and streaming, not heavy workloads where M-series chips dominate.",
     POST_STATUS_PUBLISHED, None, None),
]


def _seed_demo_posts(db: Session) -> None:
    channels: dict[str, Channel] = {}
    msg_counters: dict[str, int] = {}
    for title, username, desc, text, status, verdict, url in DEMO_POSTS:
        if username not in channels:
            ch = db.execute(select(Channel).where(Channel.username == username)).scalar_one_or_none()
            if ch is None:
                ch = Channel(chat_id=f"-100{abs(hash(username)) % 10**12}", username=username,
                             title=title, description=desc, default_language="auto")
                db.add(ch)
                db.flush()
            channels[username] = ch
            msg_counters[username] = 0
        ch = channels[username]
        msg_counters[username] += 1
        n = msg_counters[username]
        post = Post(
            channel_id=ch.id,
            telegram_message_id=n,
            telegram_url=url,
            raw_text=text,
            status=status,
            filter_verdict=verdict,
        )
        db.add(post)
    db.flush()
    log.info("seeded %d demo posts", len(DEMO_POSTS))
