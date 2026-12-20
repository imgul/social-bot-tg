/** Pipeline runner: executes workflow stages against a post row. */

import { getSetting, nowIso, parseJson, q, q1 } from "../db";
import { detectLanguage } from "../lang";
import { runFilter } from "./filter";
import { runCategorize } from "./categorize";
import { runTranslate } from "./translate";
import { runRewrite } from "./rewrite";
import { runGenerate } from "./generate";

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

async function runStages(postId: number): Promise<void> {
  const post = await q1("SELECT * FROM posts WHERE id = ?", [postId]);
  if (!post) throw new Error(`post ${postId} not found`);

  const stages = await q("SELECT * FROM stages WHERE workflow_id = (SELECT id FROM workflows WHERE key = 'default') ORDER BY position");
  const byKey: Record<string, any> = {};
  for (const s of stages) byKey[s.key] = s;
  const enabledCount = stages.filter((s) => Number(s.enabled)).length;
  const workflowOn = stages.length > 0 && enabledCount > 0;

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

  // ---- 1. filter ----------------------------------------------------------
  const fStage = byKey.filter;
  if (workflowOn && fStage && Number(fStage.enabled)) {
    const verdict = await runFilter(text, channelDesc, { prompt: fStage.prompt });
    await q("UPDATE posts SET filter_verdict = ?, updated_at = ? WHERE id = ?", [
      JSON.stringify(verdict), nowIso(), postId,
    ]);
    if (!verdict.keep) {
      await q("UPDATE posts SET status = 'filtered', updated_at = ? WHERE id = ?", [nowIso(), postId]);
      return;
    }
  } else {
    await q("UPDATE posts SET filter_verdict = ?, updated_at = ? WHERE id = ?", [
      JSON.stringify({ keep: true, reason: "Filter stage disabled", score: 1, engine: "skip" }),
      nowIso(), postId,
    ]);
  }

  // ---- 2. categorize ------------------------------------------------------
  const cStage = byKey.categorize;
  if (workflowOn && cStage && Number(cStage.enabled)) {
    const res = await runCategorize(text, categories, { prompt: cStage.prompt });
    await q(
      "UPDATE posts SET category = ?, category_confidence = ?, tags = ?, updated_at = ? WHERE id = ?",
      [res.category, res.confidence, JSON.stringify(res.tags), nowIso(), postId]
    );
  } else {
    await q("UPDATE posts SET category = COALESCE(category, 'Other'), tags = COALESCE(tags, '[]'), updated_at = ? WHERE id = ?", [
      nowIso(), postId,
    ]);
  }

  // ---- 3. translate -------------------------------------------------------
  const tStage = byKey.translate;
  const sourceLang = detectLanguage(text);
  await q("UPDATE posts SET source_language = ?, updated_at = ? WHERE id = ?", [sourceLang, nowIso(), postId]);
  let working = text;
  if (workflowOn && tStage && Number(tStage.enabled)) {
    const stageTarget = tStage.config ? parseJson<any>(tStage.config, {}).target_language : null;
    const res = await runTranslate(text, stageTarget || targetLang, sourceLang, { prompt: tStage.prompt });
    working = res.text;
    await q(
      "UPDATE posts SET translated_text = ?, target_language = ?, updated_at = ? WHERE id = ?",
      [res.text, res.target, nowIso(), postId]
    );
  } else {
    await q("UPDATE posts SET translated_text = ?, target_language = ?, updated_at = ? WHERE id = ?", [
      text, targetLang, nowIso(), postId,
    ]);
  }

  // ---- 4. rewrite ---------------------------------------------------------
  const rStage = byKey.rewrite;
  let title: string, summary: string, rewritten: string;
  if (workflowOn && rStage && Number(rStage.enabled)) {
    const res = await runRewrite(working, { prompt: rStage.prompt });
    title = res.title;
    summary = res.summary;
    rewritten = res.body;
  } else {
    title = working.split("\n")[0].slice(0, 100);
    summary = working.slice(0, 300);
    rewritten = working;
  }
  await q(
    "UPDATE posts SET title = ?, summary = ?, rewritten_text = ?, updated_at = ? WHERE id = ?",
    [title, summary, rewritten, nowIso(), postId]
  );

  // ---- 5. generate --------------------------------------------------------
  const gStage = byKey.generate;
  const currentTags = parseJson<string[]>(post.tags, []);
  if (workflowOn && gStage && Number(gStage.enabled)) {
    const gConfig = parseJson<any>(gStage.config, {});
    const generated = await runGenerate(title, summary, rewritten, {
      tags: currentTags,
      url: post.telegram_url,
      platforms: gConfig.platforms,
      prompt: gStage.prompt,
    });
    await q("UPDATE posts SET generated = ?, updated_at = ? WHERE id = ?", [
      JSON.stringify(generated), nowIso(), postId,
    ]);
  } else {
    await q("UPDATE posts SET generated = NULL, updated_at = ? WHERE id = ?", [nowIso(), postId]);
  }

  // ---- done --------------------------------------------------------------
  const approved = Boolean(wfSettings.auto_approve);
  await q("UPDATE posts SET status = ?, updated_at = ? WHERE id = ?", [
    approved ? "approved" : "ready", nowIso(), postId,
  ]);
}
