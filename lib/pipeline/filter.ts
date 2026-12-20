/** Stage 1 — Filter: drop promotional / irrelevant posts. */

import { chatJson } from "../llm";

const PROMO_PATTERNS = [
  /\b(buy now|shop now|order now|50% off|discount code|promo code|use code\s+\w+|free trial|limited offer|click the link in bio|link in bio)\b/i,
  /\b(subscribe now|follow and (?:win|repost)|giveaway|airdrop|whitelist|mint now|dm for prices?)\b/i,
  /\b(سعر|خصم|عرض خاص|اشترِ|تخفیف|کد تخفیف)\b/,
  /(تخفیف|کد تخفیف|خرید|سفارش|قیمت ویژه)/,
  /(优惠|折扣|限时|秒杀|包邮|代购|加微)/,
  /(распродажа|скидка|купить|промокод)/,
  /(regalos?|descuento|comprar ahora|código de descuento)/,
];

const IRRELEVANT_PATTERNS = [
  /\b(weight loss|lose belly fat|crypto signals group|forex signals|porn|onlyfans)\b/i,
  /(لاغری|درمان|فال|طالع)/,
  /(减肥|丰胸|风水|算命)/,
];

const MAX_TEXT = 6000;

export interface Verdict {
  keep: boolean;
  promo: boolean;
  irrelevant: boolean;
  score: number;
  reason: string;
  engine: string;
}

function heuristicVerdict(text: string, channelDesc: string): Verdict {
  const promo = PROMO_PATTERNS.some((rx) => rx.test(text));
  const irrelevantHits = IRRELEVANT_PATTERNS.some((rx) => rx.test(text));
  const words = text.match(/\w+/g) || [];
  const linkOnly = words.length < 4 && /(http|t\.me\/)/i.test(text);
  const irrelevant = irrelevantHits || linkOnly;
  const keep = !(promo || irrelevant);

  const reason = promo
    ? "Promotional / spam content detected"
    : irrelevant
      ? "Off-topic or link-only post"
      : "Relevant content";

  let score = keep ? 0.9 : 0.15;
  if (keep && channelDesc) {
    const descWords = new Set((channelDesc.toLowerCase().match(/\w+/g) || []));
    const textWords = new Set((text.toLowerCase().match(/\w+/g) || []));
    let overlap = 0;
    for (const w of descWords) if (textWords.has(w)) overlap++;
    score = Math.min(1, 0.5 + overlap / Math.max(descWords.size, 1));
    score = Math.round(score * 100) / 100;
  }
  return { keep, promo, irrelevant, score, reason, engine: "heuristic" };
}

export async function runFilter(
  text: string,
  channelDesc: string,
  opts: { prompt?: string | null; llm?: import("../llm-providers").LlmSelection | null } = {}
): Promise<Verdict> {
  const snippet = text.slice(0, MAX_TEXT);
  const base = heuristicVerdict(snippet, channelDesc);
  if (!base.keep) return base;

  const sys =
    "You are a strict content moderator for a network of tech, AI, startup and developer Telegram channels. " +
    "Decide whether a post is worth republishing. Reject advertising, affiliate spam, scams, giveaways, " +
    "crypto pump content, and anything unrelated to technology, AI, programming, startups, science or developer tools.";

  const tmpl =
    opts.prompt ||
    `Channel context: {channel}

Post:
"""
{text}
"""

Answer with JSON only: {"keep": true/false, "promo": true/false, "irrelevant": true/false, "score": 0.0-1.0, "reason": "one sentence"}`;

  const user = tmpl.replace("{channel}", channelDesc || "unknown").replace("{text}", snippet);
  const data = await chatJson(user, { system: sys, llm: opts.llm });
  if (!data) return base;

  const keep = Boolean(data.keep ?? base.keep);
  return {
    keep,
    promo: Boolean(data.promo),
    irrelevant: Boolean(data.irrelevant),
    score: Number(data.score ?? base.score) || base.score,
    reason: String(data.reason ?? base.reason),
    engine: "llm",
  };
}
