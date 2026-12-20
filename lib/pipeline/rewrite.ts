/** Stage 4 — Rewrite: clean editorial copy + title + summary. */

import { chatJson } from "../llm";

const URL_RX = /https?:\/\/\S+/g;

function stripNoise(text: string): string {
  let t = text.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
  t = t
    .split("\n")
    .filter((line) => {
      const spammy = /(t\.me\/\w+|subscribe to)/i.test(line) && !/https?:\/\//i.test(line);
      return !spammy;
    })
    .join("\n");
  return t.trim();
}

function heuristic(text: string) {
  const cleaned = stripNoise(text);
  const lines = cleaned.split("\n").filter((l) => l.trim());
  let title = (lines[0] || cleaned.slice(0, 110)).trim();
  title = title.replace(URL_RX, "").replace(/^[-–—:\s]+|[-–—:\s]+$/g, "").slice(0, 110) || "Update";
  const sentences = cleaned.split(/(?<=[.!?؟])\s+/);
  const summary = sentences.slice(0, 2).join(" ").slice(0, 400);
  return { title, summary, body: cleaned, engine: "heuristic" };
}

export async function runRewrite(
  text: string,
  opts: { prompt?: string | null; llm?: import("../llm-providers").LlmSelection | null } = {}
): Promise<{ title: string; summary: string; body: string; engine: string }> {
  const snippet = text.slice(0, 6000);
  const base = heuristic(snippet);
  const sys =
    "You are an editor for a tech media brand. Rewrite Telegram posts into clear, factual, engaging copy. " +
    "No hype, no emoji spam, no clickbait. Keep links. Always answer JSON only.";

  const tmpl =
    opts.prompt ||
    `Rewrite this post.

"""
{text}
"""

Return JSON: {"title": "<=90 chars compelling headline", "summary": "2-3 sentence summary", "body": "full rewritten article-ready text, markdown, with links preserved"}`;

  const data = await chatJson(tmpl.replace("{text}", snippet), { system: sys, llm: opts.llm });
  if (!data) return base;

  return {
    title: String(data.title ?? base.title).trim().slice(0, 160),
    summary: String(data.summary ?? base.summary).trim(),
    body: String(data.body ?? base.body).trim(),
    engine: "llm",
  };
}
