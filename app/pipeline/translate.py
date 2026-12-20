"""Stage 3 — Translate: normalize the post into the target language."""

from __future__ import annotations

from app.lang import detect_language, quick_gloss
from app.llm import llm

LANG_NAMES = {
    "en": "English", "fa": "Persian (Farsi)", "ru": "Russian", "es": "Spanish",
    "de": "German", "zh": "Chinese", "ar": "Arabic", "hi": "Hindi",
    "ja": "Japanese", "ko": "Korean", "he": "Hebrew",
}


async def run_translate(
    text: str,
    target_language: str = "en",
    source_language: str | None = None,
    *,
    prompt: str | None = None,
    config: dict | None = None,
) -> dict:
    """Return {text, source, target, translated, engine}."""
    source = source_language or detect_language(text)
    target = target_language or "en"
    if source == target:
        return {"text": text, "source": source, "target": target, "translated": False, "engine": "skip"}

    snippet = text[:6000]
    if llm.available:
        sys = (
            f"You are a professional translator. Translate the post into "
            f"{LANG_NAMES.get(target, target)}. Preserve meaning, markdown, "
            "links and hashtags. Keep hashtags in their original form. "
            "Output ONLY the translation, no commentary."
        )
        tmpl = prompt or "Translate the following into {target}:\n\n\"\"\"\n{text}\n\"\"\""
        out = await llm.chat(tmpl.format(target=LANG_NAMES.get(target, target), text=snippet), system=sys, temperature=0.2)
        if out:
            return {"text": out.strip(), "source": source, "target": target, "translated": True, "engine": "llm"}

    # Fallback: keep original but flag it so the UI can explain why.
    glossed = quick_gloss(snippet, source, target)
    if glossed:
        return {"text": glossed, "source": source, "target": target, "translated": True, "engine": "gloss"}
    return {"text": text, "source": source, "target": target, "translated": False, "engine": "none"}
