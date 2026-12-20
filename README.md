# social-bot-tg 🤖

**An AI content pipeline for Telegram channels → curated, translated, rewritten blog & social posts.**

Next.js 15 (App Router) · shadcn/ui · Tailwind · SQLite (dev) / Postgres (prod)

Add the bot (as channel admin) to your Telegram channels. Every incoming post is automatically:

1. **Filtered** — promotional, spam, giveaway and off-topic posts are dropped
2. **Categorized** — assigned to a category (AI/LLM, Open Source, Startups, …) with tags
3. **Translated** — normalized into your target language (multi-language channels supported)
4. **Rewritten** — turned into clean editorial copy with a title + summary
5. **Generated** — expanded into a blog post + platform-native posts for **X, LinkedIn, WhatsApp Channel, Instagram, Facebook**
6. **Published** — pushed to your connected social accounts (or held for one-click review)

Everything is manageable from a **shadcn/ui admin panel**: edit workflow prompts, toggle stages, approve/reject posts, connect social accounts, add channels, and watch delivery logs.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
```

Log in with the admin password (`admin` by default — set `ADMIN_PASSWORD` in `.env`).

A fresh install starts **empty** — open **Telegram → Connect** to link your account (API id/hash + login code from Telegram) and import history from any channel you're in, follow channels for automatic new-post checks, and optionally connect a bot for instant webhook delivery from channels where it's admin.

```bash
npm test           # node:test suite (language detection, stages, DB)
npm run build      # production build
```

## Connecting real Telegram channels

1. Talk to **@BotFather** → `/newbot` → copy the token into `.env`:
   ```
   TELEGRAM_BOT_TOKEN=123456:ABC...
   ```
2. **Add the bot to each channel as an administrator** (Telegram does not allow bots to join channels as plain members).
3. Register the webhook (serverless-friendly, works on Vercel):
   ```bash
   curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
     -d "url=https://<your-domain>/api/telegram/webhook" \
     -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
   ```
4. Every new channel post flows through the pipeline automatically; channels self-register on first sight.

New posts are picked up three ways: instantly via the bot webhook, automatically for followed channels (every minute while the Telegram page is open, daily otherwise), or manually with **Check for new posts**.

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
| WhatsApp Channel | `webhook_url` | Bridge to WhatsApp Business API / automation |
| Telegram | `chat_id`, `bot_token` | Cross-post to another channel the bot admins |

**Without credentials, accounts run in dry-run mode** — publish records exactly what would have been sent without touching the network. Publishing can be **manual** (review → Approve → Publish) or **automatic** (Workflow settings → *Auto-approve* + *Auto-publish*).

## Storage

- **Local dev:** SQLite file in `./data/app.db` (node:sqlite, zero deps)
- **Production (Vercel):** set `DATABASE_URL` to a Postgres connection string (e.g. Supabase pooler). The schema auto-migrates and seeds on first request. Booleans are stored as 0/1 and JSON as TEXT so the same SQL runs on both engines.

## Admin panel

| Section | What you can do |
|---|---|
| 📊 Dashboard | Stats, category distribution, recent activity |
| 📥 Inbox | Review queue: original / filter verdict / translation / rewrite / all generated posts with one-click copy, Approve · Reject · Re-run · Publish, delivery log |
| 🚀 Published | Everything that's been pushed out |
| ⚙️ Workflow | Toggle stages, edit every LLM prompt, pick target language, enable auto-approve/auto-publish, choose output platforms |
| 📡 Channels | Add/edit/delete channels, set topic description (filtering context) & default language |
| 🏷️ Categories | Full taxonomy CRUD (colors, enable/disable) |
| 🔗 Social Accounts | Connect/disconnect platforms, JSON credentials with secret masking |

Auth uses stateless HMAC session tokens sent as an `Authorization: Bearer` header (primary, survives third-party cookie blocking) with a cookie fallback.

## Architecture

```
Telegram channels ──(bot admin → webhook)──▶ /api/telegram/webhook
        │                                           │
Telegram import/sync ─────────────────────▶ lib/pipeline/runner
                                                   │
        ┌─────────────┬──────────────┬─────────────┼─────────────┬──────────────┐
        ▼             ▼              ▼             ▼             ▼              ▼
     filter       categorize      translate      rewrite      generate       publish
   (spam/out)    (taxonomy)     (→ target      (title +    (blog, X,     (social APIs
   LLM+rules      LLM+rules      language)     summary)    LinkedIn,     or dry-run)
                                                   │        WA, IG, FB)       │
                                                   ▼                          ▼
                                          SQLite / Postgres ◀──────▶ Delivery log
                                                   │
                                        Next.js API routes ──▶ shadcn/ui admin panel
```

## Repository layout

```
app/
├── layout.tsx / page.tsx / globals.css   # root + redirect
├── login/                                # sign-in page
├── dashboard/                            # authed shell (sidebar) + dashboard
├── inbox/ published/ workflow/           # review queue, output, pipeline editor
├── channels/ categories/ accounts/       # management pages
└── api/
    ├── login/logout/me/health
    ├── stats posts[...actions] workflow
    ├── channels categories social-accounts posts/run
    └── telegram/{connect,channels,import,sync,webhook}  # account link + ingress
lib/
├── db.ts / seed-data.ts                  # dual-dialect data layer (SQLite/Postgres)
├── auth.ts / config.ts / client.ts       # sessions, env, browser API helper
├── llm.ts / lang.ts / publish.ts / telegram.ts
└── pipeline/                             # filter · categorize · translate · rewrite · generate · runner
components/ui/                            # shadcn/ui primitives (hand-vendored)
tests/                                    # node:test suite
```

## Configuration reference

See [`.env.example`](.env.example): `ADMIN_PASSWORD`, `SECRET_KEY`, `DATABASE_URL`, `TELEGRAM_BOT_TOKEN` (optional — a bot token can also be set from the Telegram page), `TELEGRAM_WEBHOOK_SECRET`, `CRON_SECRET`, `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`, `DATA_DIR`.
