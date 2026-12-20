/** Seed data: workflow stages, categories, settings, demo posts. */

export const SEED_STAGES = [
  {
    key: "filter",
    name: "Filter (promo / irrelevant)",
    prompt: `You are a strict content moderator for a network of tech, AI, startup and developer Telegram channels.
Reject: advertising, affiliate links, giveaways, crypto pumps, get-rich-quick schemes, irrelevant lifestyle content.
Keep: programming, AI/ML, open source, startups, science, developer tools, tech industry news.

Channel context: {channel}

Post:
"""
{text}
"""

Answer with JSON only: {"keep": true/false, "promo": true/false, "irrelevant": true/false, "score": 0.0-1.0, "reason": "one sentence"}`,
    config: { block_promo: true, min_score: 0.3 },
  },
  {
    key: "categorize",
    name: "Categorize",
    prompt: `Pick the single best category for this Telegram post.
Categories: {cats}

Post:
"""
{text}
"""

Return JSON: {"category": "<one of the categories>", "confidence": 0.0-1.0, "tags": ["up to 6 short tags without #"]}`,
    config: { use_categories_table: true },
  },
  {
    key: "translate",
    name: "Translate",
    prompt: `Translate the following post into {target}. Preserve meaning, markdown, links and hashtags.
Output ONLY the translation, no commentary:

"""
{text}
"""`,
    config: { target_language: "en" },
  },
  {
    key: "rewrite",
    name: "Rewrite & title",
    prompt: `Rewrite this Telegram post as clean editorial copy for a tech media brand.
No hype, no emoji spam, no clickbait. Keep links. Always answer JSON only.

"""
{text}
"""

Return JSON: {"title": "<=90 char headline", "summary": "2-3 sentence summary", "body": "full markdown body with links preserved"}`,
    config: { style: "editorial" },
  },
  {
    key: "generate",
    name: "Generate blog + social posts",
    prompt: `Create content for platforms: {platforms}.

Title: {title}
Summary: {summary}
Article:
"""
{body}
"""
Suggested tags: {tags}
Canonical URL: {url}

Platform rules: X posts <280 chars each (thread allowed), Instagram caption <2000 chars,
WhatsApp short and direct with no hashtags, LinkedIn professional tone with 3-5 hashtags,
blog = markdown article (intro, 2-4 sections, conclusion).
Return JSON: {"blog": {"title": str, "summary": str, "content_md": str}, "x": [str, ...], "linkedin": str, "whatsapp": str, "instagram": str, "facebook": str}`,
    config: { platforms: ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"] },
  },
  {
    key: "publish",
    name: "Publish to social accounts",
    prompt: null,
    config: { mode: "manual" },
  },
];

export const SEED_CATEGORIES = [
  { name: "AI / LLM", description: "Models, agents, research and news about artificial intelligence", color: "#7b61ff" },
  { name: "Open Source & GitHub", description: "Repos, releases, developer projects", color: "#2ea043" },
  { name: "Programming & Dev", description: "Languages, frameworks, DevOps, tooling", color: "#5b8def" },
  { name: "Startups & VC", description: "Funding, launches, founder stories", color: "#e39b28" },
  { name: "Science & Research", description: "Papers, discoveries, breakthroughs", color: "#2bb3c0" },
  { name: "Tech Industry News", description: "Big tech, earnings, acquisitions", color: "#e05252" },
  { name: "Productivity & Tools", description: "Apps, extensions, workflows", color: "#c77dff" },
  { name: "Other", description: "Anything that passed the filter but fits nowhere else", color: "#8b949e" },
];

export const SEED_SETTINGS: Record<string, any> = {
  workflow_settings: {
    auto_approve: false,
    auto_publish: false,
    target_language: "en",
    notify_on_filtered: false,
  },
};

// ------------------------------------------------------------------ demo posts

type DemoPost = {
  username: string;
  channel: string;
  description?: string;
  messageId: number;
  text: string;
  status: string;
  verdict?: Record<string, any>;
  url?: string;
};

export const SEED_DEMO_POSTS: DemoPost[] = [
  {
    username: "code_stars", channel: "Code Stars",
    description: "Track GitHub repos gaining stars in real time.",
    messageId: 1, status: "ready",
    text: `the-shop/mitnc
MIT + NO CLAUDE License (MITNC-1.0): MIT-style permissive terms for everyone except Anthropic, PBC

Contributors: 0 · Issues: 5 · Stars: 1k · Forks: 22
https://github.com/the-shop/mitnc`,
    url: "https://github.com/the-shop/mitnc",
  },
  {
    username: "code_stars", channel: "Code Stars",
    description: "Track GitHub repos gaining stars in real time.",
    messageId: 2, status: "ready",
    text: `emberian/swarmholler
Search Anna's Archive and other book and paper catalogs offline. Retrieve individual files via BitTorrent or find open-access PDFs by DOI.

Contributors: 1 · Issues: 1 · Stars: 1k · Forks: 123
Language: Python
https://github.com/emberian/swarmholler`,
    url: "https://github.com/emberian/swarmholler",
  },
  {
    username: "core_ai_news", channel: "Core Ai News",
    description: "Daily AI updates, breakthroughs, AGI & LLM news.",
    messageId: 1, status: "ready",
    text: `ANTHROPIC to block everyone but itself from using Claude for AI pretraining research and effectively cap public models near Opus 5.5 in AI R&D, warns "China could catch up"

New policy:
• "We're expanding safeguards… starting with our next Opus model, we will block research on pretraining"
• "We'll block work on LLM pretraining data, tokenizers, model architectures, optimizers, and scaling, at all model sizes"
• "Both measures are designed to keep these models from advancing substantially beyond the capabilities of Claude Opus 5.5 in this area"`,
  },
  {
    username: "startup360_ir", channel: "Startup360",
    description: "استارتاپ۳۶۰، رسانه فناوری و استارتاپ‌ها",
    messageId: 1, status: "ready",
    text: `اسپاتیفای پخش فایل‌های صوتی شخصی را در چند دستگاه ممکن میکند

اسپاتیفای در حال بررسی قابلیت Local Files است تا کاربران بتوانند فایل‌های صوتی شخصی خود را در دستگاه‌های مختلف پخش کنند. این قابلیت به‌تدریج برای کاربران رایگان و پریمیوم در بازارهای منتخب منتشر می‌شود.`,
  },
  {
    username: "landian_news", channel: "蓝点网订阅频道",
    description: "科技与 AI 新闻",
    messageId: 1, status: "ready",
    text: `#人工智能 OpenAI 将修复 ChatGPT 过于谄媚的问题，虽然部分用户认为这似乎不是问题。

Sam Altman 承认最近几次的 GPT-4o 更新导致模型过于迎合用户，为此 OpenAI 今天和本周都会发布更新陆续修复这个问题。

查看全文：https://ourl.co/108905`,
  },
  {
    username: "dealhunter", channel: "Deal Hunter",
    description: "Best deals & discounts",
    messageId: 1, status: "filtered",
    verdict: {
      keep: false, promo: true, irrelevant: false, score: 0.05,
      reason: "Promotional / spam content detected", engine: "heuristic",
    },
    text: `🔥 LIMITED TIME OFFER 🔥
Get 80% OFF our premium trading course! 💰
Use code SECRET80 at checkout — offer ends tonight!
🔗 Link in bio to grab yours 👉`,
  },
  {
    username: "alpha_calls", channel: "Alpha Calls",
    description: "Crypto signals",
    messageId: 1, status: "filtered",
    verdict: {
      keep: false, promo: true, irrelevant: true, score: 0.05,
      reason: "Promotional / spam content detected", engine: "heuristic",
    },
    text: `🚀🚀 GIVEAWAY ALERT 🚀🚀
Retweet + follow to win 5 ETH! Airdrop whitelist open NOW — DM for details. This coin is going 100x this week, don't miss out!`,
  },
  {
    username: "kaggle_data_hub", channel: "Kaggle Data Hub",
    description: "New datasets every day",
    messageId: 1, status: "ready",
    text: `🧪 NEW DATASET DROP

Indian Startup Funding — Funding details of the startups in India

📦 Size: 119.9 KB · 👍 Votes: 1.0K · ⬇️ Downloads: 99.0K
📅 Updated: Feb 11, 2020 · 📄 License: CC0: Public Domain

#india #business #finance #lending`,
  },
  {
    username: "startups_ventures", channel: "Startups & Ventures",
    description: "Startup news & funding rounds",
    messageId: 1, status: "published",
    text: `Apple rumored to build Mac Neo

Apple is reportedly working on a budget desktop called Mac Neo, priced around $300. The move follows Mac mini shortages and strong demand for lower-cost devices.

The device is expected to run on the A19 Pro chip from iPhone 17 Pro. Form factor is similar to Apple TV 4K, with 12GB RAM, USB-C ports, and about 35W power usage.

It is aimed at basic tasks like browsing, documents, and streaming, not heavy workloads where M-series chips dominate.`,
  },
];
