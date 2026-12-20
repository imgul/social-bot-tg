"""Tests for the pipeline stages (heuristic mode — no LLM required)."""

from __future__ import annotations

import asyncio

import pytest

from app.lang import detect_language
from app.pipeline.categorize import run_categorize
from app.pipeline.filter import run_filter
from app.pipeline.generate import run_generate
from app.pipeline.rewrite import run_rewrite
from app.pipeline.translate import run_translate


def run(coro):
    loop = asyncio.new_event_loop()
    try:
        return loop.run_until_complete(coro)
    finally:
        loop.close()


# --------------------------------------------------------------------------- #
# language detection
# --------------------------------------------------------------------------- #
def test_detect_english():
    assert detect_language("This is a normal English sentence about AI models.") == "en"


def test_detect_persian():
    fa = "اسپاتیفای پخش فایل‌های صوتی شخصی را در چند دستگاه ممکن میکند و کاربران می‌توانند استفاده کنند"
    assert detect_language(fa) == "fa"


def test_detect_chinese():
    assert detect_language("人工智能将修复问题，模型过于迎合用户") == "zh"


def test_detect_russian():
    assert detect_language("Это тестовый текст на русском языке про технологии") == "ru"


def test_detect_empty():
    assert detect_language("") == "en"


# --------------------------------------------------------------------------- #
# filter
# --------------------------------------------------------------------------- #
def test_filter_keeps_tech_content():
    text = "New GitHub repo: fastapi-boilerplate. Production-ready template with auth and Docker. 2.4k stars."
    verdict = run(run_filter(text, "GitHub trending repos"))
    assert verdict["keep"] is True
    assert verdict["promo"] is False


def test_filter_drops_promo():
    text = "🔥 LIMITED TIME OFFER! Get 80% OFF, use code SECRET80, link in bio, buy now!"
    verdict = run(run_filter(text, "AI news"))
    assert verdict["keep"] is False
    assert verdict["promo"] is True


def test_filter_drops_crypto_giveaway():
    text = "🚀 GIVEAWAY ALERT 🚀 Retweet + follow to win 5 ETH! Airdrop whitelist open NOW — DM for details"
    verdict = run(run_filter(text, "AI news"))
    assert verdict["keep"] is False


def test_filter_drops_persian_promo():
    text = "کد تخفیف ویژه فقط امروز! خرید با قیمت ویژه و ارسال رایگان، سفارش دهید"
    verdict = run(run_filter(text, "Tech news"))
    assert verdict["keep"] is False


# --------------------------------------------------------------------------- #
# categorize
# --------------------------------------------------------------------------- #
def test_categorize_ai():
    res = run(run_categorize("OpenAI releases new GPT-5 model with improved agent capabilities"))
    assert res["category"] == "AI / LLM"


def test_categorize_github():
    res = run(run_categorize("Check out this github repo with 5k stars, open source MIT license release"))
    assert res["category"] == "Open Source & GitHub"


def test_categorize_startup():
    res = run(run_categorize("Startup raises $40M Series A funding round led by top VC investors"))
    assert res["category"] == "Startups & VC"


# --------------------------------------------------------------------------- #
# translate
# --------------------------------------------------------------------------- #
def test_translate_skips_same_language():
    res = run(run_translate("Hello world, this is English.", "en"))
    assert res["translated"] is False
    assert res["engine"] == "skip"


def test_translate_detects_source():
    fa = "اسپاتیفای پخش فایل‌های صوتی شخصی را در چند دستگاه ممکن میکند و کاربران می‌توانند استفاده کنند"
    res = run(run_translate(fa, "en"))
    assert res["source"] == "fa"
    assert res["target"] == "en"


# --------------------------------------------------------------------------- #
# rewrite
# --------------------------------------------------------------------------- #
def test_rewrite_extracts_title():
    text = "Apple rumored to build Mac Neo\n\nApple is reportedly working on a budget desktop called Mac Neo, priced around $300."
    res = run(run_rewrite(text))
    assert res["title"] == "Apple rumored to build Mac Neo"
    assert res["summary"]
    assert res["body"]


# --------------------------------------------------------------------------- #
# generate
# --------------------------------------------------------------------------- #
def test_generate_all_platforms():
    res = run(run_generate(
        "FastAPI boilerplate hits 10k stars",
        "A popular FastAPI template reached 10k GitHub stars this week.",
        "The project provides auth, tests and Docker out of the box.\n\nIt supports PostgreSQL and Redis.",
        tags=["python", "fastapi"],
        url="https://github.com/example/repo",
    ))
    assert res["blog"]["content_md"].startswith("#")
    assert res["x"] and all(len(t) <= 280 for t in res["x"])
    assert "linkedin" in res and "whatsapp" in res and "instagram" in res and "facebook" in res
    assert "#python" in res["instagram"]


def test_generate_respects_platform_selection():
    res = run(run_generate("T", "S", "B", platforms=["x", "whatsapp"]))
    assert "x" in res and "whatsapp" in res
    assert "linkedin" not in res
    assert "facebook" not in res
