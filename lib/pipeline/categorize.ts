/** Stage 2 — Categorize: assign category + tags. */

import { chatJson } from "../llm";

const KEYWORD_MAP: Array<[string, string[]]> = [
  ["AI / LLM", ["llm", "gpt", "chatgpt", "claude", "openai", "anthropic", "gemini", "deepseek", "model", "agent", "agi", "neural", "transformer", "diffusion", "ai "]],
  ["Open Source & GitHub", ["github", "repo", "open source", "stars", "fork", "release", "mit license", "apache", "pull request"]],
  ["Programming & Dev", ["python", "javascript", "react", "rust", "golang", "docker", "kubernetes", "api", "framework", "compiler", "devops", "css", "sql"]],
  ["Startups & VC", ["startup", "funding", "seed", "series a", "raised", "valuation", "vc", "investor", "pitch", "accelerator"]],
  ["Science & Research", ["paper", "arxiv", "research", "study", "quantum", "biology", "physics", "breakthrough"]],
  ["Tech Industry News", ["apple", "google", "microsoft", "meta", "amazon", "acquisition", "ipo", "layoff", "earnings"]],
  ["Productivity & Tools", ["tool", "app", "extension", "workflow", "shortcut", "notion", "obsidian", "tips"]],
];

export interface CategoryResult {
  category: string;
  confidence: number;
  tags: string[];
  engine: string;
}

function heuristic(text: string, categories: string[]): CategoryResult {
  const lowered = text.toLowerCase();
  let bestCat = "Other";
  let bestHits = 0;
  for (const [cat, keys] of KEYWORD_MAP) {
    if (!categories.includes(cat)) continue;
    const hits = keys.filter((k) => lowered.includes(k)).length;
    if (hits > bestHits) {
      bestCat = cat;
      bestHits = hits;
    }
  }
  const tags = (text.match(/#[\w\u0600-\u06FF\u4E00-\u9FFF]+/g) || []).slice(0, 8);
  return { category: bestCat, confidence: bestHits ? 0.75 : 0.4, tags, engine: "heuristic" };
}

export async function runCategorize(
  text: string,
  categories: string[],
  opts: { prompt?: string | null; llm?: import("../llm-providers").LlmSelection | null } = {}
): Promise<CategoryResult> {
  const snippet = text.slice(0, 4000);
  const base = heuristic(snippet, categories);
  const sys = "You classify Telegram posts for a tech media network. Always answer JSON only.";
  const tmpl =
    opts.prompt ||
    `Categories: {cats}

Post:
"""
{text}
"""

Return JSON: {"category": "<one of the categories>", "confidence": 0.0-1.0, "tags": ["up to 6 short tags without #"]}`;

  const user = tmpl.replace("{cats}", categories.join(", ")).replace("{text}", snippet);
  const data = await chatJson(user, { system: sys, llm: opts.llm });
  if (!data) return base;

  let cat = String(data.category ?? base.category);
  if (!categories.includes(cat)) cat = base.category;
  let tags = base.tags;
  if (Array.isArray(data.tags)) tags = data.tags.map((t: any) => String(t).replace(/^#/, "").slice(0, 40)).slice(0, 6);
  let confidence = base.confidence;
  const c = Number(data.confidence);
  if (Number.isFinite(c)) confidence = Math.max(0, Math.min(1, c));
  return { category: cat, confidence, tags, engine: "llm" };
}
