# social-bot-tg 🤖

**An AI content pipeline for Telegram channels → curated, translated, rewritten blog & social posts.**

Add the bot (as channel admin) to your Telegram channels. Every incoming post is automatically:

1. **Filtered** — promotional, spam, giveaway and off-topic posts are dropped
2. **Categorized** — assigned to a category (AI/LLM, Open Source, Startups, …) with tags
3. **Translated** — normalized into your target language (multi-language channels supported)
4. **Rewritten** — turned into clean editorial copy with a title + summary
5. **Generated** — expanded into a blog post + platform-native posts for **X, LinkedIn, WhatsApp Channel, Instagram, Facebook**
6. **Published** — pushed to your connected social accounts (or held for one-click review)

Everything is manageable from a **dark-themed admin panel**: edit workflow prompts, toggle stages, approve/reject posts, connect social accounts, add channels, and watch delivery logs.

---

## Quick start

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env          # then edit (optional — works with zero config)
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Open **http://localhost:8000** and log in with the admin password (`admin` by default — set `ADMIN_PASSWORD` in `.env`).

With no configuration you get **demo mode**: 9 sample posts (modeled on real channels — Code Stars, Core Ai News, Startup360 in Persian, Chinese AI news, Kaggle, plus spam samples that get filtered) are seeded and run through the pipeline so you can explore everything immediately.

## Connecting real Telegram channels

1. Talk to **@BotFather** → `/newbot` → copy the token into `.env`:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC...
   ```
2. **Add the bot to each channel as an administrator** (Telegram does not allow bots to join channels as plain members — admin rights are required for the bot to see posts).
3. Restart the server. Every new channel post now flows through the pipeline automatically; channels register themselves on first sight.

Posts can also be simulated from **Dashboard → "Run through pipeline"** without Telegram.

## Enabling real AI (LLM)

The pipeline runs in **heuristic mode** out of the box (keyword filtering, template-based generation). For high-quality classification, translation and copy, point it at any OpenAI-compatible API:

```env
LLM_BASE_URL=https://api.openai.com/v1   # or OpenRouter, Groq, Ollama, vLLM…
LLM_API_KEY=sk-...
LLM_MODEL=gpt-4o-mini
```

Every stage prompt is editable in **Admin → Workflow**, so you can tune the voice, strictness, categories, etc.

## Publishing to social media

Connect accounts under **Admin → Social Accounts**. Each account takes a JSON config:

| Platform | Keys | Notes |
|---|---|---|
| 𝕏 X | `access_token` | OAuth2 user-context bearer token with `tweet.write` scope |
| LinkedIn | `access_token`, `author_urn` | `urn:li:person:xxxx` or org URN; posts created as draft |
| Instagram | `access_token`, `user_id`, `image_url` | Graph API two-step (container → publish); image required |
| Facebook | `page_access_token`, `page_id` | Page feed post |
| WhatsApp Channel | `webhook_url` | Bridge to WhatsApp Business API / automation (Channels have no public post API) |
| Telegram | `chat_id`, `bot_token` | Cross-post to another channel the bot admins |

**Without credentials, accounts run in dry-run mode** — publish records exactly what would have been sent without touching the network, so you can demo the full flow safely. Publishing can be **manual** (review → Approve → Publish) or **automatic** (Workflow settings → *Auto-approve* + *Auto-publish*).

Credentials stored via the admin panel are masked on read; you can also provide them as env vars (`X_ACCESS_TOKEN`, `LINKEDIN_ACCESS_TOKEN`, …).

## Admin panel

| Section | What you can do |
|---|---|
| 📊 Dashboard | Stats, category distribution, recent activity, simulate a post |
| 📥 Inbox | Review queue: original / filter verdict / translation / rewrite / all generated posts with one-click copy, Approve · Reject · Re-run · Publish, delivery log |
| 🚀 Published | Everything that's been pushed out |
| ⚙️ Workflow | Toggle stages, edit every LLM prompt, pick target language, enable auto-approve/auto-publish, choose output platforms |
| 📡 Channels | Add/edit/delete channels, set topic description (filtering context) & default language |
| 🏷️ Categories | Full taxonomy CRUD (colors, enable/disable) |
| 🔗 Social Accounts | Connect/disconnect platforms, JSON credentials with secret masking |

## Architecture

```
Telegram channels ──(bot as channel admin)──▶ telegram_ingest.py (long-poll)
        │                                          │
        │                                   ingest.py (dedupe, upsert)
        │                                          │
Dashboard "simulate" ─────────────────────▶ pipeline/runner.py
                                                  │
        ┌─────────────┬──────────────┬────────────┼─────────────┬──────────────┐
        ▼             ▼              ▼            ▼             ▼              ▼
     filter       categorize     translate     rewrite      generate       publish
   (spam/out)    (taxonomy)    (→ target     (title +    (blog, X,     (social APIs
   LLM+rules      LLM+rules      language)    summary)    LinkedIn,     or dry-run)
                                                  │        WA, IG, FB)       │
                                                  ▼                          ▼
                                             SQLite (posts, channels,   Delivery log
                                             workflow, categories,      per platform
                                             accounts, settings)
                                                  │
                                          FastAPI admin API ──▶ static SPA
```

- **Stack**: Python 3.11 · FastAPI · SQLAlchemy/SQLite · httpx · vanilla-JS SPA (no build step)
- **No heavy Telegram framework** — a thin Bot-API client (`telegram_ingest.py`) long-polls `getUpdates`
- **LLM optional** — every stage has a deterministic heuristic fallback
- **Workflows are data** — stages, prompts, order and settings live in the DB and are edited live from the admin panel (no redeploy)

## Tests

```bash
.venv/bin/python -m pytest tests/ -q
```

31 tests cover language detection, each pipeline stage, and the full API flow (login → simulate → pipeline → approve → dry-run publish).

## Configuration reference

See [`.env.example`](.env.example) for all environment variables: `ADMIN_PASSWORD`, `SECRET_KEY`, `TELEGRAM_BOT_TOKEN`, `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`, `DEMO_MODE` (`auto`/`on`/`off`), `DATA_DIR`.

## Repository layout

```
app/
├── main.py               # FastAPI app + lifespan (seed, Telegram poller)
├── api.py                # Admin REST API (auth, CRUD, publish, simulate)
├── config.py             # env settings
├── db.py / models.py     # SQLAlchemy setup + schema
├── seed.py               # default workflow, categories, demo posts
├── ingest.py             # shared ingestion path (Telegram or simulated)
├── telegram_ingest.py    # Bot API long-polling client
├── llm.py                # OpenAI-compatible client + JSON parsing
├── lang.py               # language detection (script + stopwords)
├── publish.py            # social platform adapters (real APIs / dry-run)
├── pipeline/
│   ├── runner.py         # orchestrates stages against a Post
│   ├── filter.py         # promo/spam/irrelevant detection
│   ├── categorize.py     # category + tags
│   ├── translate.py      # language normalization
│   ├── rewrite.py        # title, summary, editorial body
│   └── generate.py       # blog + per-platform social copy
└── static/               # admin SPA (index.html, app.js, style.css)
tests/                    # pytest suite
```
