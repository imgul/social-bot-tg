"""LLM client — OpenAI-compatible chat completions with heuristic fallback.

If no API key is configured, every call degrades to a deterministic
heuristic so the whole pipeline (and the demo) still works offline.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from app.config import settings

log = logging.getLogger("llm")


class LLMClient:
    def __init__(self) -> None:
        self.base_url = settings.llm_base_url
        self.api_key = settings.llm_api_key
        self.model = settings.llm_model

    @property
    def available(self) -> bool:
        return bool(self.api_key)

    async def chat(
        self,
        prompt: str,
        *,
        system: str | None = None,
        json_mode: bool = False,
        temperature: float = 0.4,
        max_tokens: int = 2000,
    ) -> str | None:
        """Return the model text or None when the LLM is unavailable."""
        if not self.available:
            return None
        messages: list[dict[str, str]] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        try:
            async with httpx.AsyncClient(timeout=90) as client:
                resp = await client.post(
                    f"{self.base_url}/chat/completions",
                    json=payload,
                    headers={"Authorization": f"Bearer {self.api_key}"},
                )
                resp.raise_for_status()
                data = resp.json()
                return data["choices"][0]["message"]["content"]
        except Exception as exc:  # network / quota / shape errors
            log.warning("LLM call failed: %s", exc)
            return None

    async def chat_json(self, prompt: str, *, system: str | None = None) -> dict | None:
        """Ask for a JSON object and parse it; returns None on failure."""
        raw = await self.chat(prompt, system=system, json_mode=True, temperature=0.2)
        if raw is None:
            return None
        return _parse_json(raw)


def _parse_json(raw: str) -> dict | None:
    raw = raw.strip()
    # strip ```json fences if the model added them anyway
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-zA-Z]*\n?|\n?```$", "", raw)
    try:
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", raw, re.S)
        if m:
            try:
                obj = json.loads(m.group(0))
                return obj if isinstance(obj, dict) else None
            except json.JSONDecodeError:
                return None
    return None


llm = LLMClient()
