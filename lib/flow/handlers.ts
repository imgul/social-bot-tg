/** Workflow node execution handlers — SERVER ONLY (imports db/pipeline).
 *  Keyed by node type; `tests/flow.test.ts` asserts 1:1 with FLOW_NODES.
 *  Handlers are pure-ish: ctx in → structured output out; persistence of
 *  execution state belongs to the engine, post updates here mirror what
 *  the legacy stages write so the Inbox keeps working unchanged.
 */

import { getSetting, nowIso, parseJson, q, q1 } from "../db";
import { detectLanguage } from "../lang";
import { runFilter } from "../pipeline/filter";
import { runCategorize } from "../pipeline/categorize";
import { runTranslate } from "../pipeline/translate";
import { runRewrite } from "../pipeline/rewrite";
import { runGenerate } from "../pipeline/generate";
import { getBotToken } from "../tg";
import { sendTelegramMessage } from "../telegram";
import { chat, chatJson, getLlmConfig } from "../llm";
import { mergeLlmSelections, type LlmSelection } from "../llm-providers";
import { runGoogleSheetsOperation } from "./google-sheets";
import { evaluateCondition, interpolateJsonStrings, parseVariablesObject, renderTemplate, resolveVariablePath } from "./variables";
import { formatPlatformDraft, mergeBranchValues, normalizeEvaluation, selectSwitchBranch } from "./node-utils";

export type NodeHandlerResult = {
  output?: Record<string, any>;
  /** output port id selecting which outgoing branch continues */
  routing?: string | null;
  error?: string;
  status?: "succeeded" | "failed" | "skipped";
};

export type NodeHandlerCtx = {
  config: Record<string, any>;
  /** inputs merged by target port id (active incoming edges only) */
  input: Record<string, any>;
  /** execution context: { post_id, trigger } */
  context: Record<string, any>;
  flow: any;
  /** Model defaults snapshotted with this execution's graph definition. */
  flow_settings?: { llm?: LlmSelection };
  node: { id: string; type: string };
};

export type NodeHandler = (ctx: NodeHandlerCtx) => Promise<NodeHandlerResult>;

async function loadPost(ctx: NodeHandlerCtx) {
  const postId = Number(ctx.context?.post_id || 0);
  if (!postId) return { postId: 0, post: null as any, channel: null as any };
  const post = await q1("SELECT * FROM posts WHERE id = ?", [postId]);
  const channel = post ? await q1("SELECT * FROM channels WHERE id = ?", [post.channel_id]) : null;
  return { postId, post, channel };
}

function primaryText(input: any): string {
  const v = input?.in ?? input;
  return String(v?.text ?? v?.body ?? v?.translated_text ?? "").trim();
}

function llmSelectionForNode(ctx: NodeHandlerCtx) {
  return mergeLlmSelections(ctx.flow_settings?.llm, ctx.config?._llm);
}

export const HANDLERS: Record<string, NodeHandler> = {
  // ------------------------------------------------------------ triggers
  manual_trigger: async (ctx) => ({ output: { ...(ctx.context?.input || ctx.context?.trigger?.input || {}), started_at: nowIso() } }),

  telegram_channel_trigger: async (ctx) => {
    const { postId, post, channel } = await loadPost(ctx);
    if (!post) return { error: "Execution context has no post to process." };
    const channels: number[] = Array.isArray(ctx.config.channels)
      ? ctx.config.channels.map(Number)
      : [];
    if (channels.length > 0 && !channels.includes(Number(post.channel_id))) {
      return { status: "skipped", output: {} }; // trigger scope doesn't cover this channel
    }
    let text = post.raw_text || post.html_text || "";
    if (!text.trim() && post.media) {
      const media = parseJson<any[]>(post.media, []);
      text = media.map((m) => m?.caption || "").filter(Boolean).join(" ");
    }
    return {
      output: {
        post_id: postId,
        message_id: post.telegram_message_id,
        channel_id: post.channel_id,
        channel_name: channel?.title || "",
        channel_description: channel?.description || "",
        text,
        url: post.telegram_url || null,
        date: post.created_at,
        media: post.media ? parseJson<any[]>(post.media, []) : null,
      },
    };
  },

  // ------------------------------------------------------------ content
  spam_filter: async (ctx) => {
    const llm = llmSelectionForNode(ctx);
    if (llm && !(await getLlmConfig(llm))) return { error: "Selected provider/model is unavailable. Configure the API key in Workflow Settings → Model connection and check the provider URL." };
    const text = primaryText(ctx.input);
    const { post } = await loadPost(ctx);
    // channel context for the filter (same as the legacy runner)
    let desc = "";
    if (post) {
      const ch = await q1("SELECT title, description FROM channels WHERE id = ?", [post.channel_id]);
      desc = [ch?.title || "", ch?.description || ""].filter(Boolean).join(" ");
    }
    const verdict = await runFilter(text, desc, { prompt: ctx.config.prompt || null, llm });
    const { postId } = await loadPost(ctx);
    if (postId) {
      if (verdict.keep) {
        await q("UPDATE posts SET filter_verdict = ?, updated_at = ? WHERE id = ?", [JSON.stringify(verdict), nowIso(), postId]);
      } else {
        await q("UPDATE posts SET filter_verdict = ?, status = 'filtered', updated_at = ? WHERE id = ? AND status NOT IN ('approved', 'published')", [JSON.stringify(verdict), nowIso(), postId]);
      }
    }
    return {
      routing: verdict.keep ? "accepted" : "rejected",
      output: { ...(ctx.input.in || {}), text, filter: verdict },
    };
  },

  categorize: async (ctx) => {
    const llm = llmSelectionForNode(ctx);
    if (llm && !(await getLlmConfig(llm))) return { error: "Selected provider/model is unavailable. Configure the API key in Workflow Settings → Model connection and check the provider URL." };
    const text = primaryText(ctx.input);
    const catRows = await q("SELECT name FROM categories WHERE enabled = 1 ORDER BY id");
    const res = await runCategorize(
      text,
      catRows.map((r) => r.name),
      { prompt: ctx.config.prompt || null, llm }
    );
    const { postId } = await loadPost(ctx);
    if (postId) {
      await q(
        "UPDATE posts SET category = ?, category_confidence = ?, tags = ?, updated_at = ? WHERE id = ?",
        [res.category, res.confidence, JSON.stringify(res.tags), nowIso(), postId]
      );
    }
    return {
      output: {
        ...(ctx.input.in || {}),
        text,
        category: res.category,
        confidence: res.confidence,
        tags: res.tags,
      },
    };
  },

  translate: async (ctx) => {
    const llm = llmSelectionForNode(ctx);
    if (llm && !(await getLlmConfig(llm))) return { error: "Selected provider/model is unavailable. Configure the API key in Workflow Settings → Model connection and check the provider URL." };
    const { post, channel } = await loadPost(ctx);
    const text = primaryText(ctx.input);
    const sourceLang = detectLanguage(text);
    const workflowSettings = await getSetting<{ target_language?: string }>("workflow_settings", {});
    const legacyTarget =
      channel?.default_language && channel.default_language !== "auto"
        ? channel.default_language
        : workflowSettings.target_language || "en";
    const target = ctx.config.target_language || legacyTarget;
    const res = await runTranslate(text, target, sourceLang, {
      prompt: ctx.config.prompt || null,
      llm,
    });
    if (post) {
      await q(
        "UPDATE posts SET source_language = ?, translated_text = ?, target_language = ?, updated_at = ? WHERE id = ?",
        [sourceLang, res.text, res.target, nowIso(), post.id]
      );
    }
    return {
      output: { ...(ctx.input.in || {}), text: res.text, translated_text: res.text, target_language: res.target },
    };
  },

  rewrite: async (ctx) => {
    const llm = llmSelectionForNode(ctx);
    if (llm && !(await getLlmConfig(llm))) return { error: "Selected provider/model is unavailable. Configure the API key in Workflow Settings → Model connection and check the provider URL." };
    const working = primaryText(ctx.input);
    const res = await runRewrite(working, { prompt: ctx.config.prompt || null, llm });
    const { postId } = await loadPost(ctx);
    if (postId) {
      await q(
        "UPDATE posts SET title = ?, summary = ?, rewritten_text = ?, updated_at = ? WHERE id = ?",
        [res.title, res.summary, res.body, nowIso(), postId]
      );
    }
    return {
      output: {
        ...(ctx.input.in || {}),
        text: res.body,
        title: res.title,
        summary: res.summary,
        body: res.body,
      },
    };
  },

  generate_content: async (ctx) => {
    const llm = llmSelectionForNode(ctx);
    if (llm && !(await getLlmConfig(llm))) return { error: "Selected provider/model is unavailable. Configure the API key in Workflow Settings → Model connection and check the provider URL." };
    const incoming = ctx.input.in || {};
    const body = String(incoming.body || incoming.text || "");
    const title = incoming.title || body.split("\n")[0].slice(0, 100);
    const summary = incoming.summary || body.slice(0, 300);
    const platforms = Array.isArray(ctx.config.platforms) && ctx.config.platforms.length
      ? ctx.config.platforms
      : ["blog", "x"];
    const { post } = await loadPost(ctx);
    const generated = await runGenerate(title, summary, body, {
      tags: parseJson<string[]>(post?.tags, []),
      url: post?.telegram_url || incoming.url || null,
      platforms,
      prompt: ctx.config.prompt || null,
      llm,
    });
    if (post) {
      await q("UPDATE posts SET generated = ?, updated_at = ? WHERE id = ?", [
        JSON.stringify(generated), nowIso(), post.id,
      ]);
    }
    return { output: { ...incoming, generated } };
  },

  // ------------------------------------------------------------ AI & logic
  telegram_notification: async (ctx) => {
    const incoming = ctx.input.in || {};
    const chatId = String(ctx.config.chat_id || "").trim();
    if (!chatId || chatId.length > 128) return { error: "Telegram Notification needs a valid recipient chat ID." };
    let message: string;
    try { message = renderTemplate(String(ctx.config.message_template || ""), incoming).trim(); }
    catch (e: any) { return { error: String(e?.message || e) }; }
    if (!message) return { error: "Telegram Notification message is empty." };
    if (message.length > 4096) return { error: "Telegram messages are limited to 4,096 characters." };
    const token = await getBotToken();
    if (!token) return { error: "Telegram bot is not configured. Connect the bot in Telegram settings first." };
    try {
      const response = await sendTelegramMessage(chatId, message, token);
      if (!response?.ok) return { error: `Telegram rejected the notification: ${String(response?.description || "unknown Bot API error")}` };
      return { output: { chat_id: chatId, message_id: response.result?.message_id ?? null, sent: true } };
    } catch (e: any) {
      return { error: `Telegram notification failed: ${String(e?.message || e)}` };
    }
  },

  content_summarizer: async (ctx) => {
    const incoming = ctx.input.in || {};
    const text = primaryText(ctx.input);
    if (!text) return { error: "Content Summarizer received no text." };
    const llm = llmSelectionForNode(ctx);
    const status = await getLlmConfig(llm);
    if (!status) return { error: "Content Summarizer needs a connected LLM. Open Workflow Settings → Model connection and configure a provider." };
    const maxWords = Math.max(1, Math.min(500, Math.trunc(Number(ctx.config.max_length) || 80)));
    const extra = String(ctx.config.prompt || "").trim();
    const response = await chat(
      `Summarize the source in no more than ${maxWords} words. Preserve key facts and do not add claims. ${extra ? `Additional instructions: ${extra}\n\n` : ""}Source:\n${text.slice(0, 12000)}`,
      { system: "You summarize social-media source material accurately. Do not invent details or mention hidden reasoning.", maxTokens: 700, llm }
    );
    if (!response?.trim()) return { error: `The configured model (${status.model}) returned no summary or the request failed. Check provider status and retry.` };
    const summary = response.trim().slice(0, 6000);
    return { output: { ...incoming, summary, text: summary } };
  },

  content_evaluator: async (ctx) => {
    const incoming = ctx.input.in || {};
    const text = primaryText(ctx.input);
    if (!text) return { error: "Content Evaluator received no text." };
    const llm = llmSelectionForNode(ctx);
    const status = await getLlmConfig(llm);
    if (!status) return { error: "Content Evaluator needs a connected LLM. Open Workflow Settings → Model connection and configure a provider." };
    const readyThreshold = Math.max(0, Math.min(100, Math.round(Number(ctx.config.ready_score) || 80)));
    const rejectThreshold = Math.max(0, Math.min(100, Math.round(Number(ctx.config.reject_score) || 40)));
    if (rejectThreshold >= readyThreshold) return { error: "Content Evaluator thresholds are invalid: reject must be lower than ready." };
    const guidance = String(ctx.config.instructions || "").trim().slice(0, 2000);
    const evaluation = await chatJson(
      `Evaluate this draft for factual restraint, relevance, clarity, and publication readiness. Score from 0 to 100. Identify only actionable issues. Do not rewrite it. ${guidance ? `Additional policy: ${guidance}\n\n` : ""}Draft:\n${text.slice(0, 10000)}\n\nReturn JSON only: {"score": number, "issues": ["short actionable issue"], "assessment": "brief summary"}`,
      { system: "You are a strict editorial quality evaluator. Assess only the supplied text, do not invent facts, and never reveal private chain-of-thought. Return a concise operational assessment.", llm }
    );
    if (!evaluation) return { error: `The configured model (${status.model}) did not return valid structured evaluation data.` };
    try {
      const normalized = normalizeEvaluation(evaluation, readyThreshold, rejectThreshold);
      return {
        routing: normalized.routing,
        output: { ...incoming, quality: { score: normalized.score, issues: normalized.issues, assessment: normalized.assessment, route: normalized.routing } },
      };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  },

  content_formatter: async (ctx) => {
    const incoming = ctx.input.in || {};
    try {
      const formatted = formatPlatformDraft(
        incoming,
        String(ctx.config.platform || "linkedin"),
        ctx.config.include_title !== false
      );
      return { output: { ...incoming, text: formatted.text, formatted } };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  },

  if_else: async (ctx) => {
    const incoming = ctx.input.in || {};
    const fieldPath = String(ctx.config.field_path || "");
    const actual = resolveVariablePath(incoming, fieldPath);
    if (actual === undefined) return { error: `If / Else could not find input field "${fieldPath}".` };
    const operator = String(ctx.config.operator || "equals") as any;
    const validOperators = new Set(["equals", "not_equals", "contains", "not_contains", "starts_with", "ends_with", "greater_than", "greater_or_equal", "less_than", "less_or_equal", "is_true", "is_false", "is_empty", "is_not_empty"]);
    if (!validOperators.has(operator)) return { error: `Unsupported condition operator "${operator}".` };
    const matched = evaluateCondition(actual, operator, ctx.config.compare_value ?? "");
    return { routing: matched ? "true" : "false", output: { ...incoming, condition: { field: fieldPath, operator, matched } } };
  },

  switch: async (ctx) => {
    const incoming = ctx.input.in || {};
    try {
      const routing = selectSwitchBranch(incoming, ctx.config);
      return { routing, output: { ...incoming, switch: { field: ctx.config.field_path, selected: routing } } };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  },

  merge: async (ctx) => {
    try {
      const strategy = ["prefer_first", "prefer_last", "combine_text"].includes(ctx.config.strategy)
        ? ctx.config.strategy
        : "prefer_last";
      const output = mergeBranchValues(ctx.input, strategy, String(ctx.config.separator || "\n\n"));
      return { output };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  },

  prompt_template: async (ctx) => {
    const incoming = ctx.input.in || {};
    try {
      const text = renderTemplate(String(ctx.config.template || ""), incoming);
      return { output: { ...incoming, text, rendered_prompt: text } };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  },

  set_variables: async (ctx) => {
    const incoming = ctx.input.in || {};
    try {
      const vars = parseVariablesObject(ctx.config.values_json);
      const values = interpolateJsonStrings(vars, incoming);
      return { output: { ...incoming, ...values, variables: { ...(incoming.variables || {}), ...values } } };
    } catch (e: any) {
      return { error: String(e?.message || e) };
    }
  },

  google_sheets: async (ctx) => {
    const incoming = ctx.input.in || {};
    const operation = ctx.config.operation === "read" ? "read" : "append";
    let values: any;
    if (operation === "append") {
      try {
        const parsed = typeof ctx.config.values_json === "string" ? JSON.parse(ctx.config.values_json) : ctx.config.values_json;
        values = interpolateJsonStrings(parsed, incoming);
      } catch (e: any) {
        return { error: `Google Sheets row values: ${String(e?.message || e)}` };
      }
    }
    try {
      const result = await runGoogleSheetsOperation({
        operation,
        spreadsheet_id: String(ctx.config.spreadsheet_id || ""),
        range: String(ctx.config.range || ""),
        values,
      });
      return { output: { ...incoming, google_sheets: result, ...(operation === "read" ? { rows: result.values } : {}) } };
    } catch (e: any) {
      // Provider errors are sanitized by the adapter; do not include access tokens or keys.
      return { error: String(e?.message || "Google Sheets request failed.") };
    }
  },

  // ------------------------------------------------------------ review
  review_queue: async (ctx) => {
    const incoming = ctx.input.in || {};
    const postId = Number(incoming.post_id || ctx.context?.post_id || 0);
    if (!postId) return { error: "Review Queue needs a post — no post_id in context." };
    const post = await q1("SELECT id, status FROM posts WHERE id = ?", [postId]);
    if (!post) return { error: `Post ${postId} not found.` };
    // idempotent + never downgrade an approved/published post back to review
    if (!["approved", "published"].includes(String(post.status))) {
      await q(
        `UPDATE posts SET status = 'ready',
           title = COALESCE(?, title),
           summary = COALESCE(?, summary),
           rewritten_text = COALESCE(?, rewritten_text),
           category = COALESCE(?, category),
           updated_at = ?
         WHERE id = ? AND status NOT IN ('approved', 'published')`,
        [
          incoming.title || null,
          incoming.summary || null,
          incoming.body || null,
          incoming.category || null,
          nowIso(),
          postId,
        ]
      );
    }
    return { output: { ...incoming, post_id: postId, queued: true } };
  },

  // ------------------------------------------------------------ outputs
  final_output: async (ctx) => ({ output: ctx.input.in || {} }),
};
