/** Stage 5 — Generate: blog post + per-platform social copy. */

import { chatJson } from "../llm";

export const PLATFORMS = ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"] as const;
export type Platform = (typeof PLATFORMS)[number];

const HASHTAG_RX = /#[\w\u0600-\u06FF\u4E00-\u9FFF]+/g;

function tagsFrom(text: string, extra: string[] = []): string[] {
  const tags = (text.match(HASHTAG_RX) || []).map((t) => t.slice(1));
  for (let t of extra) {
    t = t.trim().replace(/^#/, "");
    if (t && !tags.includes(t)) tags.push(t);
  }
  return tags.slice(0, 8);
}

function hashtagString(tags: string[], limit = 5): string {
  return tags
    .slice(0, limit)
    .map((t) => "#" + t.replace(/[^A-Za-z0-9_]/g, ""))
    .filter((t) => t.length > 1)
    .join(" ");
}

function heuristicGenerate(title: string, summary: string, body: string, tags: string[], url: string | null) {
  const t = tags.length ? tags : ["tech"];
  const tagStr = hashtagString(t);
  const linkLine = url ? `\n\nRead more: ${url}` : "";
  const firstPara = (summary || body).split("\n\n")[0].slice(0, 500);

  // X thread: ≤4 tweets, each ≤280 chars
  const xThread: string[] = [];
  let hook = title.slice(0, 240);
  if (url && hook.length + url.length + 8 < 280) hook += ` 🔗 ${url}`;
  xThread.push(hook);
  let rest = firstPara.replace(/\s+/g, " ").trim();
  while (rest && xThread.length < 4) {
    let piece = rest.slice(0, 250);
    const cut = piece.lastIndexOf(" ");
    if (cut > 100) {
      piece = piece.slice(0, cut).trim();
      rest = rest.slice(cut).trim();
    } else {
      rest = "";
    }
    if (piece) {
      if (xThread.length > 1 && piece.length + tagStr.length < 275) piece += ` ${tagStr}`;
      xThread.push(piece);
    }
  }

  const linkedin = `${title}\n\n${firstPara}${linkLine}\n\nWhat do you think? 👇\n\n${tagStr}`;
  const whatsapp = `📢 *${title}*\n\n${firstPara.slice(0, 600)}${linkLine}`;
  const instagram = `${title}\n\n${firstPara.slice(0, 900)}\n\n${tagStr}`.slice(0, 2200);
  const facebook = `${title}\n\n${firstPara}${linkLine}\n\n${tagStr}`;
  const blogBody = body.trim() || firstPara;
  const blogMd = `# ${title}\n\n*${summary}*\n\n${blogBody}\n\n---\n**Source:** ${url || "Telegram channel"}\n`;

  return {
    blog: { title, summary, content_md: blogMd },
    x: xThread,
    linkedin,
    whatsapp,
    instagram,
    facebook,
    engine: "heuristic",
  };
}

async function llmGenerate(
  title: string, summary: string, body: string, tags: string[], url: string | null,
  platforms: string[], prompt?: string | null, llm?: import("../llm-providers").LlmSelection | null
) {
  const sys =
    "You are a social media editor for a tech/AI media brand. Write platform-native copy: " +
    "no hashtags in WhatsApp, max 3 hashtags on X, 3-5 on LinkedIn/Instagram/Facebook. " +
    "X posts must be under 280 characters each. Instagram caption under 2000 chars. Always answer JSON only.";

  const tmpl =
    prompt ||
    `Create content for platforms: {platforms}.

Title: {title}
Summary: {summary}
Article:
"""
{body}
"""
Suggested tags: {tags}
Canonical URL: {url}

Return JSON: {"blog": {"title": str, "summary": str, "content_md": str}, "x": [str, ...], "linkedin": str, "whatsapp": str, "instagram": str, "facebook": str}`;

  const user = tmpl
    .replace("{platforms}", platforms.join(", "))
    .replace("{title}", title)
    .replace("{summary}", summary)
    .replace("{body}", body.slice(0, 4000))
    .replace("{tags}", tags.join(", ") || "-")
    .replace("{url}", url || "-");

  const data = await chatJson(user, { system: sys, llm });
  if (!data) return null;

  const out: Record<string, any> = { engine: "llm" };
  if (platforms.includes("blog")) {
    const blog = data.blog && typeof data.blog === "object" ? data.blog : {};
    out.blog = {
      title: String(blog.title || title),
      summary: String(blog.summary || summary),
      content_md: String(blog.content_md || ""),
    };
  }
  if (platforms.includes("x")) {
    let x = data.x;
    if (typeof x === "string") x = [x];
    if (Array.isArray(x)) out.x = x.map((t: any) => String(t).slice(0, 280)).slice(0, 6);
  }
  for (const p of ["linkedin", "whatsapp", "instagram", "facebook"] as const) {
    if (platforms.includes(p) && typeof data[p] === "string") out[p] = data[p];
  }
  return Object.keys(out).length > 1 ? out : null;
}

export async function runGenerate(
  title: string,
  summary: string,
  body: string,
  opts: {
    tags?: string[];
    url?: string | null;
    platforms?: string[];
    prompt?: string | null;
    llm?: import("../llm-providers").LlmSelection | null;
  } = {}
): Promise<Record<string, any>> {
  const platforms = (opts.platforms || [...PLATFORMS]).filter((p) => (PLATFORMS as readonly string[]).includes(p));
  const tags = opts.tags || [];
  const url = opts.url ?? null;

  let result: Record<string, any> | null = null;
  result = await llmGenerate(title, summary, body, tags, url, platforms, opts.prompt, opts.llm).catch(() => null);
  if (!result) result = heuristicGenerate(title, summary, body, tags, url);

  const filtered: Record<string, any> = {};
  for (const [k, v] of Object.entries(result)) {
    if (k === "engine" || k === "platforms" || platforms.includes(k)) filtered[k] = v;
  }
  filtered.platforms = platforms;
  return filtered;
}
