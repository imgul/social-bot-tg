/** Lightweight language detection: script analysis + stopwords (no deps). */

const STOPWORDS: Record<string, Set<string>> = {
  en: new Set(["the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "will", "you", "your", "not", "but", "can", "all", "its", "our"]),
  fa: new Set(["و", "در", "به", "از", "که", "این", "را", "برای", "است", "با", "کرد", "نیست", "تا", "یک", "ما", "شود", "هم"]),
  ru: new Set(["и", "в", "на", "что", "не", "с", "по", "для", "как", "это", "от", "до", "из", "за", "он", "но"]),
  es: new Set(["que", "los", "las", "una", "un", "del", "por", "con", "para", "está", "más", "este", "como", "pero"]),
  de: new Set(["der", "die", "das", "und", "ist", "nicht", "mit", "auf", "für", "ein", "eine", "werden", "auch"]),
};

const SCRIPT_RANGES: Array<[string, RegExp]> = [
  ["ar", /[\u0600-\u06FF\u0750-\u077F]/g],
  ["he", /[\u0590-\u05FF]/g],
  ["zh", /[\u4E00-\u9FFF]/g],
  ["ja", /[\u3040-\u30FF]/g],
  ["ko", /[\uAC00-\uD7AF]/g],
  ["hi", /[\u0900-\u097F]/g],
  ["ru", /[\u0400-\u04FF]/g],
];

function scoreStopwords(text: string, lang: string): number {
  const stops = STOPWORDS[lang];
  if (!stops) return 0;
  const words = text.toLowerCase().match(/[a-zA-Z\u00C0-\u024F']+/g) || [];
  if (!words.length) return 0;
  return words.filter((w) => stops.has(w)).length / words.length;
}

function countArabicWords(text: string): number {
  return (text.match(/[\u0600-\u06FF]+/g) || []).length;
}

export function detectLanguage(text: string): string {
  if (!text || !text.trim()) return "en";
  const sample = text.slice(0, 4000);

  // Arabic-script disambiguation (Persian vs Arabic) via stopwords
  const arabicHits = (sample.match(/[\u0600-\u06FF\u0750-\u077F]/g) || []).length;
  if (arabicHits >= 5) {
    const fa = countStopwordHits(sample, "fa");
    const ar = countStopwordHits(sample, "ar");
    if (fa === 0 && ar === 0) return "ar";
    return fa >= ar ? "fa" : "ar";
  }

  for (const [lang, rx] of SCRIPT_RANGES) {
    if (lang === "ar") continue;
    if ((sample.match(rx) || []).length >= 5) return lang;
  }

  const words = sample.toLowerCase().match(/[a-zA-Z\u00C0-\u024F']+/g) || [];
  if (!words.length) return "en";
  let best = "en";
  let bestScore = 0;
  for (const lang of ["en", "es", "de", "ru"]) {
    const s = scoreStopwords(sample, lang);
    if (s > bestScore) {
      best = lang;
      bestScore = s;
    }
  }
  return best;
}

const FA_STOPS = STOPWORDS.fa;
const AR_STOPS = new Set(["في", "من", "على", "أن", "إلى", "عن", "هذا", "التي", "هو", "هي", "مع", "كل"]);

function countStopwordHits(text: string, lang: "fa" | "ar"): number {
  const stops = lang === "fa" ? FA_STOPS : AR_STOPS;
  const words = text.match(/[\u0600-\u06FF]+/g) || [];
  return words.filter((w) => stops.has(w)).length;
}

const LANG_NAMES: Record<string, string> = {
  en: "English", fa: "Persian (Farsi)", ru: "Russian", es: "Spanish",
  de: "German", zh: "Chinese", ar: "Arabic", hi: "Hindi",
  ja: "Japanese", ko: "Korean", he: "Hebrew",
};

export function langName(code: string): string {
  return LANG_NAMES[code] || code;
}

/** Naive gloss fallback when no LLM is available. */
const PHRASES: Record<string, Record<string, string>> = {
  fa: { سلام: "Hello", جهان: "world", خبر: "news", جدید: "new", استارتاپ: "startup", فناوری: "technology" },
};

export function quickGloss(text: string, source: string): string | null {
  const table = PHRASES[source];
  if (!table) return null;
  let out = text;
  let changed = false;
  for (const [src, dst] of Object.entries(table)) {
    if (out.includes(src)) {
      out = out.split(src).join(dst);
      changed = true;
    }
  }
  return changed ? out : null;
}
