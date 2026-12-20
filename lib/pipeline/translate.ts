/** Stage 3 — Translate: normalize into the target language. */

import { detectLanguage, langName, quickGloss } from "../lang";
import { chat } from "../llm";

export interface TranslateResult {
  text: string;
  source: string;
  target: string;
  translated: boolean;
  engine: string;
}

export async function runTranslate(
  text: string,
  targetLanguage = "en",
  sourceLanguage?: string | null,
  opts: { prompt?: string | null; llm?: import("../llm-providers").LlmSelection | null } = {}
): Promise<TranslateResult> {
  const source = sourceLanguage || detectLanguage(text);
  const target = targetLanguage || "en";
  if (source === target) {
    return { text, source, target, translated: false, engine: "skip" };
  }

  const snippet = text.slice(0, 6000);
  const sys =
    `You are a professional translator. Translate the post into ${langName(target)}. ` +
    "Preserve meaning, markdown, links and hashtags. Keep hashtags in their original form. " +
    "Output ONLY the translation, no commentary.";

  const tmpl = opts.prompt || "Translate the following into {target}:\n\n\"\"\"\n{text}\n\"\"\"";
  const user = tmpl.replace(/\{target\}/g, langName(target)).replace("{text}", snippet);
  const out = await chat(user, { system: sys, temperature: 0.2, llm: opts.llm });
  if (out) {
    return { text: out.trim(), source, target, translated: true, engine: "llm" };
  }

  const glossed = quickGloss(snippet, source);
  if (glossed) return { text: glossed, source, target, translated: true, engine: "gloss" };
  return { text, source, target, translated: false, engine: "none" };
}
