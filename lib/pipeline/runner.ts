/** Pipeline runner: executes workflow stages against a post row.
 *
 * Two execution modes:
 *  - default — the stages of the `default` workflow, in position order
 *    (exactly the historical behavior when no automation matches)
 *  - automation — routing workflows (automations table) select an ordered
 *    stage queue + content platforms + instructions for the post
 *
 * Filter and categorize run in a pre-phase on the raw text (they read the
 * original regardless of queue position) because the category is needed to
 * match automations; stages already run are skipped in the main loop.
 */

import { getSetting, nowIso, parseJson, q, q1 } from "../db";
import { detectLanguage } from "../lang";
import { runFilter } from "./filter";
import { runCategorize } from "./categorize";
import { runTranslate } from "./translate";
import { runRewrite } from "./rewrite";
import { runGenerate } from "./generate";
import { channelMatches, mergePlans, selectAutomations, type Automation } from "./plan";

export async function runPipeline(postId: number): Promise<void> {
  await q("UPDATE posts SET status = 'processing', error = NULL, updated_at = ? WHERE id = ?", [
    nowIso(), postId,
  ]);

  try {
    await runStages(postId);
  } catch (err: any) {
    console.error(`pipeline failed for post ${postId}`, err);
    await q("UPDATE posts SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", [
      String(err?.message || err).slice(0, 2000), nowIso(), postId,
    ]);
  }
}

async function loadAutomations(): Promise<Automation[]> {
  let rows: any[] = [];
  try {
    rows = await q("SELECT * FROM automations");
  } catch {
    rows = []; // table missing mid-deploy — fall back to default pipeline
  }
  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    enabled: Number(r.enabled) === 1,
    priority: Number(r.priority) || 0,
    channel_ids: parseJson<number[]>(r.channel_ids, []),
    category_ids: parseJson<number[]>(r.category_ids, []),
    stages: parseJson<string[]>(r.stages, []),
    platforms: parseJson<string[]>(r.platforms, []),
    instructions: r.instructions || "",
  }));
}

async function runStages(postId: number): Promise<void> {
  const post = await q1("SELECT * FROM posts WHERE id = ?", [postId]);
  if (!post) throw new Error(`post ${postId} not found`);

  const stages = await q(
    "SELECT * FROM stages WHERE workflow_id = (SELECT id FROM workflows WHERE key = 'default') ORDER BY position"
  );
  const byKey: Record<string, any> = {};
  for (const s of stages) byKey[s.key] = s;
  const workflowOn = stages.length > 0 && stages.some((s) => Number(s.enabled));
  const defaultKeys = workflowOn
    ? stages.filter((s) => Number(s.enabled)).map((s) => s.key)
    : [];

  let text: string = post.raw_text || post.html_text || "";
  if (!text.trim() && post.media) {
    const media = parseJson<any[]>(post.media, []);
    text = media.map((m) => m?.caption || "").filter(Boolean).join(" ");
  }

  const channel = await q1("SELECT * FROM channels WHERE id = ?", [post.channel_id]);
  const channelDesc = [channel?.title || "", channel?.description || ""].filter(Boolean).join(" ");

  const catRows = await q("SELECT name FROM categories WHERE enabled = 1 ORDER BY id");
  const categories = catRows.map((r) => r.name);

  const wfSettings = await getSetting<{ auto_approve?: boolean; target_language?: string }>(
    "workflow_settings", {}
  );
  const targetLang =
    channel?.default_language && channel.default_language !== "auto"
      ? channel.default_language
      : wfSettings.target_language || "en";

  const gConfig = parseJson<any>(byKey.generate?.config, {});
  const defaultPlatforms: string[] = Array.isArray(gConfig.platforms) ? gConfig.platforms : [];

  // ---- resolve execution plan --------------------------------------------
  const autos = await loadAutomations();
  const chMatches = channelMatches(autos, Number(post.channel_id));
  const autoMode = chMatches.length > 0;
  const done = new Set<string>();
  let plan: { stages: string[]; platforms: string[] | null; instructions: string };

  if (!autoMode) {
    plan = { stages: [...defaultKeys], platforms: null, instructions: "" };
  } else {
    // pre-phase on raw text: filter if any channel-scope match wants it;
    // categorize if any wants it or filters by category (category unknown yet)
    const wantFilter = chMatches.some((a) => a.stages.includes("filter"));
    const wantCategorize = chMatches.some(
      (a) => a.stages.includes("categorize") || a.category_ids.length > 0
    );

    if (wantFilter) {
      const stage = byKey.filter;
      const verdict = await runFilter(text, channelDesc, { prompt: stage?.prompt });
      await q("UPDATE posts SET filter_verdict = ?, updated_at = ? WHERE id = ?", [
        JSON.stringify(verdict), nowIso(), postId,
      ]);
      done.add("filter");
      if (!verdict.keep) {
        await q("UPDATE posts SET status = 'filtered', updated_at = ? WHERE id = ?", [nowIso(), postId]);
        return;
      }
    }
    if (wantCategorize) {
      const stage = byKey.categorize;
      const res = await runCategorize(text, categories, { prompt: stage?.prompt });
      await q(
        "UPDATE posts SET category = ?, category_confidence = ?, tags = ?, updated_at = ? WHERE id = ?",
        [res.category, res.confidence, JSON.stringify(res.tags), nowIso(), postId]
      );
      done.add("categorize");
    }

    let categoryId: number | null = null;
    if (post.category) {
      const row = await q1("SELECT id FROM categories WHERE name = ?", [post.category]);
      categoryId = row ? Number(row.id) : null;
    }
    const matched = selectAutomations(chMatches, Number(post.channel_id), categoryId);
    if (matched.length > 0) {
      const merged = mergePlans(matched, defaultPlatforms);
      plan = {
        stages: merged.stages.filter((k) => !done.has(k)),
        platforms: merged.platforms,
        instructions: merged.instructions,
      };
    } else {
      // channel matched but category didn't → default remainder
      plan = {
        stages: defaultKeys.filter((k) => !done.has(k)),
        platforms: null,
        instructions: "",
      };
    }
  }

  const toRun = new Set(plan.stages);
  const promptFor = (stagePrompt: any) =>
    [stagePrompt || null, plan.instructions || null].filter(Boolean).join("\n\n") || null;

  let text0 = text;
  const sourceLang = detectLanguage(text0);
  await q("UPDATE posts SET source_language = ?, updated_at = ? WHERE id = ?", [
    sourceLang, nowIso(), postId,
  ]);

  let working = text0;
  let title: string | undefined;
  let summary: string | undefined;
  let body: string | undefined;

  const finishDefaults = async () => {
    if (!done.has("filter")) {
      await q("UPDATE posts SET filter_verdict = ?, updated_at = ? WHERE id = ?", [
        JSON.stringify({ keep: true, reason: "Filter stage disabled", score: 1, engine: "skip" }),
        nowIso(), postId,
      ]);
    }
    if (!done.has("categorize")) {
      await q(
        "UPDATE posts SET category = COALESCE(category, 'Other'), tags = COALESCE(tags, '[]'), updated_at = ? WHERE id = ?",
        [nowIso(), postId]
      );
    }
    if (!done.has("translate")) {
      await q("UPDATE posts SET translated_text = ?, target_language = ?, updated_at = ? WHERE id = ?", [
        text0, targetLang, nowIso(), postId,
      ]);
    }
    if (!done.has("rewrite")) {
      title = working.split("\n")[0].slice(0, 100);
      summary = working.slice(0, 300);
      body = working;
      await q(
        "UPDATE posts SET title = ?, summary = ?, rewritten_text = ?, updated_at = ? WHERE id = ?",
        [title, summary, body, nowIso(), postId]
      );
    }
    if (!done.has("generate")) {
      await q("UPDATE posts SET generated = NULL, updated_at = ? WHERE id = ?", [nowIso(), postId]);
    }
  };

  // ---- main loop (plan order) --------------------------------------------
  for (const key of plan.stages) {
    if (done.has(key)) continue;

    if (key === "filter") {
      const verdict = await runFilter(text0, channelDesc, { prompt: promptFor(byKey.filter?.prompt) });
      await q("UPDATE posts SET filter_verdict = ?, updated_at = ? WHERE id = ?", [
        JSON.stringify(verdict), nowIso(), postId,
      ]);
      done.add("filter");
      if (!verdict.keep) {
        await q("UPDATE posts SET status = 'filtered', updated_at = ? WHERE id = ?", [nowIso(), postId]);
        return;
      }
    } else if (key === "categorize") {
      const res = await runCategorize(text0, categories, { prompt: promptFor(byKey.categorize?.prompt) });
      await q(
        "UPDATE posts SET category = ?, category_confidence = ?, tags = ?, updated_at = ? WHERE id = ?",
        [res.category, res.confidence, JSON.stringify(res.tags), nowIso(), postId]
      );
      done.add("categorize");
    } else if (key === "translate") {
      const stage = byKey.translate;
      const stageTarget = stage?.config ? parseJson<any>(stage.config, {}).target_language : null;
      const res = await runTranslate(working, stageTarget || targetLang, sourceLang, {
        prompt: promptFor(stage?.prompt),
      });
      working = res.text;
      await q("UPDATE posts SET translated_text = ?, target_language = ?, updated_at = ? WHERE id = ?", [
        res.text, res.target, nowIso(), postId,
      ]);
      done.add("translate");
    } else if (key === "rewrite") {
      const res = await runRewrite(working, { prompt: promptFor(byKey.rewrite?.prompt) });
      title = res.title;
      summary = res.summary;
      body = res.body;
      working = res.body;
      await q(
        "UPDATE posts SET title = ?, summary = ?, rewritten_text = ?, updated_at = ? WHERE id = ?",
        [title, summary, body, nowIso(), postId]
      );
      done.add("rewrite");
    } else if (key === "generate") {
      const freshTags = await q1("SELECT tags FROM posts WHERE id = ?", [postId]);
      const tags = parseJson<string[]>(freshTags?.tags, []);
      const genTitle = title || working.split("\n")[0].slice(0, 100);
      const genSummary = summary || working.slice(0, 300);
      const genBody = body || working;
      const platforms =
        plan.platforms && plan.platforms.length > 0 ? plan.platforms : defaultPlatforms;
      const generated = await runGenerate(genTitle, genSummary, genBody, {
        tags,
        url: post.telegram_url,
        platforms: platforms.length ? platforms : undefined,
        prompt: promptFor(byKey.generate?.prompt),
      });
      await q("UPDATE posts SET generated = ?, updated_at = ? WHERE id = ?", [
        JSON.stringify(generated), nowIso(), postId,
      ]);
      done.add("generate");
    }
  }

  await finishDefaults();

  // ---- done --------------------------------------------------------------
  const approved = Boolean(wfSettings.auto_approve);
  await q("UPDATE posts SET status = ?, updated_at = ? WHERE id = ?", [
    approved ? "approved" : "ready", nowIso(), postId,
  ]);
}
