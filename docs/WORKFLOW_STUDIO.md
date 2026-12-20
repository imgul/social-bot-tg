# Workflow Studio — Architecture and Incremental Delivery

## Milestone 1 — repository assessment (completed)

| Existing area | Actual implementation | Integration decision |
|---|---|---|
| Legacy routing | `automations` rows contain channel/category scopes, priority, stage queue, stage config, output platforms; `lib/pipeline/plan.ts` matches and merges | Keep data and matching semantics unchanged. Graph workflows are additive; no automatic legacy conversion. |
| Legacy execution | `lib/pipeline/runner.ts` does filter/category pre-phase, selects/merges automations, runs ordered stages, fills defaults | Keep it separate. New graph execution is `lib/flow/execute.ts`; stage functions are reused by adapters. |
| Pipeline stages | `lib/pipeline/{filter,categorize,translate,rewrite,generate}.ts` are existing business logic and retain heuristic fallback | Reuse the actual functions; do not fork behavior. |
| Ingestion | Bot webhook, DM forwards, user-account import/sync and `/api/posts/run` funnel into `processPost(postId)` in `lib/telegram.ts` | One routing hook: first matching active graph by priority; if none matches, call legacy runner. No duplicate Telegram listener. |
| Deduplication | Existing posts unique on `(channel_id, telegram_message_id)`; ingestion dedup stays before processing | Unchanged. |
| Inbox/review | Existing `posts` records + Inbox routes + approve/reject/reprocess | `Review Queue` updates the same post to `ready`; no second review store. Approval is still the existing Inbox action (durable graph pause/resume is a later milestone). |
| Publishing | `lib/publish.ts` supports real API publishers x, LinkedIn, Instagram, Facebook, WhatsApp, Telegram; blog is content-only | No publishing node is advertised yet. Existing publisher behavior is not faked or modified. |
| LLM | `lib/llm.ts` global/provider config, environment overrides, JSON retry; legacy stages can heuristically fall back | Reused only through stages in this slice. Standalone LLM/Agent nodes are not shipped yet. |
| Database/auth | `lib/db.ts` supports Postgres + SQLite; `requireAuth` bearer session middleware protects APIs | New additive tables and existing auth only; no Prisma, second auth or service. |
| UI | Existing `/workflow` is the primary graph Studio and `/workflow/[id]` is its canvas editor. The former stages, prompts, model connection and queue automations are preserved at `/workflow/settings`. `/flows` remains an alias to the Studio list; no legacy record is rewritten. |

## Implemented foundation + vertical slice (current)

### Graph data and server
- Additive dual-dialect `flows`, `flow_executions`, and `flow_node_executions` tables. Schema upgrades run after `schemaReady` to avoid the existing `q() → ensureSchema()` self-deadlock.
- Draft `definition` is separate from `active_definition`; activating snapshots the graph and increments its version. Editing an active flow never silently changes its production graph. Each execution stores its own `definition_snapshot` and node inputs/outputs/status/duration.
- `lib/flow/defs.ts` is client-safe node metadata; `handlers.ts` contains server execution functions; `validate.ts` validates the graph; `execute.ts` runs DAGs and persists checkpoints. Tests enforce that every registered node has a handler.
- Authenticated REST: `/api/flows`, `/api/flows/:id`, `/activate`, `/execute`, `/api/flow-executions/:id` (inspect/resume). Graph limits: 100 nodes, 500 edges, 512 KB; execution input 64 KB.
- Telegram processing uses existing `processPost` as one routing hook. The highest-priority active graph matching the channel runs once (active priority is snapshotted on activation); no graph match falls through to the unchanged legacy plan. Rejected posts remain `filtered`; successful reviewed posts enter existing Inbox `ready`; failures are recorded on the post.
- Current node handlers: Manual Trigger, Telegram Channel Trigger, Spam Filter (accepted/rejected branch), Categorize, Translate, Rewrite, Generate Content, Content Summarizer, Content Evaluator, Content Formatter (draft-only), If / Else, Switch Router, Merge, Prompt Template, Set Variables, Telegram Notification, Google Sheets, Review Queue, Final Output. Stage handlers reuse existing services and global target language. No general-purpose agent, arbitrary code, arbitrary HTTP request or publishing node is claimed as implemented.
- Model selection is persisted in the flow definition: workflow-level provider/model defaults apply across AI nodes, with an inline per-node "Customize provider & model" override on the AI nodes that call an LLM. Supported OpenAI-compatible presets include OpenAI, OpenRouter, Groq, DeepSeek, Gemini, Ollama, and custom endpoints. Blank values inherit app/workflow defaults; node settings override workflow defaults. Provider credentials remain in Workflow Settings → Model connection and are never embedded in a graph or execution snapshot. A workflow's provider/model settings are included in the activated graph and each execution definition snapshot, so resumed executions keep their original selection.
- Google Sheets reads service-account JSON only from server env `GOOGLE_SERVICE_ACCOUNT_JSON`. Enable the Google Sheets API for the service-account project, then share each target spreadsheet with the JSON's `client_email`. Workflows store only spreadsheet ID, A1 range, operation and optional row values—never the private key or access token. Requests are fixed to Google's OAuth/Sheets hosts, time out, cap responses at 1 MB, and validate append rows/cells.
- Templates: Basic Telegram Processing, Multilingual Review Pipeline, Multi-Platform Drafts, Manual Processing Test (only shipped node types).
- Tests now cover registry/handler parity, graph validation, channel trigger routing and priority winner, single graph execution, persisted output, branch skipping, and draft/active snapshot isolation.

### Canvas UI
- `@xyflow/react` v12.12, integrated in the authenticated app shell.
- Searchable node library with category filters, drag/drop and click-to-add; custom typed nodes and named ports; grid, pan/zoom, minimap, fit controls, snap-to-grid, multi-select, connection checks, node context menu, delete/duplicate, keyboard undo/redo/copy/paste.
- Right-side per-node config panel; workflow priority setting; save/validate/test/activate controls; draft dirty indicator; execution history, per-node states, inputs/outputs/errors and resume action for queued executions.
- The app navigation rail can expand/minimize with its preference stored in localStorage. First-time Studio entry starts minimized. Studio routes bypass the shell's content max-width/padding so the editor fills the available viewport. Graph, node configuration, name/priority, viewport, and node-placement edits auto-save after a short debounce; dragging saves on release, and failed saves wait for the next edit/manual retry.
- Existing `/workflow` settings and legacy queue builder remain accessible, with a direct link to the Studio.

## Selection and compatibility rules

- Legacy automations still use the existing channel/category matching, priority merge, stage queue, first-wins stage config and platform union without conversion.
- A graph flow is a separate explicit active choice. On an incoming Telegram post, the highest-priority matching graph is selected **once**; if no graph matches, the legacy runner behaves as before. Deactivating a graph returns that channel to the legacy route.
- Graph trigger channel scope is currently supported. Category-based graph selection (which requires a category pre-phase before route selection) is not in this slice.

## Vercel/serverless behavior and known limits

- Graph execution stores node checkpoints and definition snapshots, checks budget between nodes, returns `queued`, and exposes an authenticated resume endpoint. The Studio offers manual Resume for queued runs. This is persisted resumability, not a background worker: no automatic durable queue/worker is claimed.
- Telegram-triggered graph execution is inline at the existing ingestion call site and shares its serverless duration constraints. Long-running active flows need an external job infrastructure decision; do not rely on a process surviving a Vercel invocation.
- Vercel Hobby cron remains daily-only. Schedule triggers, arbitrary-frequency scheduling, webhook triggers, SSE, cancellation, retry policies, approval-pause/resume, and external tool integrations are not implemented in this milestone.
- Human review uses the current Inbox `ready` record. The graph execution currently ends after queuing review; it does not stay in `waiting_for_approval` or resume after approve/reject.

## Remaining milestones

1. **AI nodes:** LLM, prompt template, structured output, evaluator, controlled agent/tool registry; missing model is a real error, not heuristic substitution.
2. **Logic/data:** If/Else, Switch, category/channel routers, merge semantics, set variables, stop; bounded loops only if their execution semantics can be made safe.
3. **Human-in-loop:** durable approval checkpoint linked idempotently to existing Inbox, resume after approve/reject.
4. **Outputs/publishing:** content drafts and platform nodes connected to actual available account integrations; honest unsupported states; duplicate-publish protection.
5. **Hardening/monitoring:** cancellation/retries/timeouts, richer audit, polling refresh, version history/rollback UI, authorization and Postgres integration tests, preview end-to-end with real Telegram ingestion.

## Verification for this increment

- TypeScript: `npx tsc --noEmit`
- Tests: `npm test` — 57 passing, including graph merge execution, router/formatter/evaluator utility coverage, and Google Sheets adapter tests.
- Production build: `npx next build`
- Local authenticated API smoke: create draft → save priority → test Manual Trigger → inspect persisted `succeeded` run.
