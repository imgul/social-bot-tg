"""Language detection + lightweight translation helpers (no external deps)."""

from __future__ import annotations

import re

# Common stopword sets used to guess the language of a text.
_STOPWORDS = {
    "en": {"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "will", "you", "your", "not", "but", "can", "all", "its", "our"},
    "fa": {"و", "در", "به", "از", "که", "این", "را", "برای", "است", "با", "کرد", "نیست", "تا", "یک", "ما", "شود", "هم"},
    "ru": {"и", "в", "на", "что", "не", "с", "по", "для", "как", "это", "от", "до", "из", "за", "он", "но"},
    "es": {"que", "los", "las", "una", "un", "del", "por", "con", "para", "está", "más", "este", "como", "pero"},
    "de": {"der", "die", "das", "und", "ist", "nicht", "mit", "auf", "für", "ein", "eine", "werden", "auch"},
    "zh": {"的", "和", "是", "在", "有", "不", "这", "个", "为", "与", "对", "等", "也"},
    "ar": {"في", "من", "على", "أن", "إلى", "عن", "هذا", "التي", "هو", "هي", "مع", "كل"},
    "hi": {"के", "में", "और", "की", "है", "से", "पर", "को", "एक", "यह", "हैं", "था"},
}

_SCRIPT_RANGES = [
    ("ar", re.compile(r"[\u0600-\u06FF\u0750-\u077F]")),
    ("he", re.compile(r"[\u0590-\u05FF]")),
    ("fa", re.compile(r"[\u0600-\u06FF]")),  # refined by stopwords
    ("zh", re.compile(r"[\u4E00-\u9FFF]")),
    ("ja", re.compile(r"[\u3040-\u30FF]")),
    ("ko", re.compile(r"[\uAC00-\uD7AF]")),
    ("hi", re.compile(r"[\u0900-\u097F]")),
    ("ru", re.compile(r"[\u0400-\u04FF]")),
]


def detect_language(text: str) -> str:
    """Best-effort language detection: script analysis + stopwords."""
    if not text or not text.strip():
        return "en"
    sample = text[:4000]

    # Arabic-script languages need disambiguation before plain script matching
    arabic_hits = len(_SCRIPT_RANGES[0][1].findall(sample))  # range index 0 = "ar" pattern
    if arabic_hits >= 5:
        if _score(sample, "fa") >= _score(sample, "ar"):
            return "fa"
        return "ar"

    for lang, rx in _SCRIPT_RANGES:
        if lang in ("ar", "fa"):
            continue  # handled above
        hits = len(rx.findall(sample))
        if hits >= 5:
            return lang

    words = re.findall(r"[a-zA-Z\u00C0-\u024F']+", sample.lower())
    if not words:
        return "en"
    best, best_score = "en", 0.0
    for lang, stops in _STOPWORDS.items():
        if lang in {"zh", "ar", "hi"}:
            continue
        score = sum(1 for w in words if w in stops) / max(len(words), 1)
        if score > best_score:
            best, best_score = lang, score
    return best


def _score(text: str, lang: str) -> int:
    words = re.findall(r"[\u0600-\u06FF]+", text.lower())
    return sum(1 for w in words if w in _STOPWORDS.get(lang, set()))


# Very small phrase table used only when the LLM is unavailable.
_PHRASES = {
    "fa": {
        "سلام": "Hello",
        "جهان": "world",
        "خبر": "news",
        "جدید": "new",
        "استارتاپ": "startup",
        "فناوری": "technology",
    },
}


def quick_gloss(text: str, source: str, target: str) -> str | None:
    """Naive dictionary gloss — a placeholder so demos show *some* change.

    Returns None when we have nothing meaningful; the pipeline then keeps
    the original text and notes that translation needs an LLM.
    """
    table = _PHRASES.get(source, {})
    if not table:
        return None
    out = text
    changed = False
    for src, dst in table.items():
        if src in out:
            out = out.replace(src, dst)
            changed = True
    return out if changed else None
