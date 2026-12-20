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
