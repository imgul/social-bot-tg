import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import os from "os";

// isolate the DB before any lib import touches it
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "socialbot-test-"));
process.env.DATA_DIR = tmp;
delete process.env.DATABASE_URL;
process.env.DEMO_MODE = "on";

import { ensureSchema, q, q1, parseJson, getSetting, setSetting } from "../lib/db";

before(async () => {
  await ensureSchema();
});

test("schema seeds workflow + stages", async () => {
  const wf = await q1("SELECT * FROM workflows WHERE key = 'default'");
  assert.ok(wf);
  const stages = await q("SELECT * FROM stages WHERE workflow_id = ? ORDER BY position", [wf!.id]);
  assert.equal(stages.length, 6);
  assert.deepEqual(
    stages.map((s) => s.key),
    ["filter", "categorize", "translate", "rewrite", "generate", "publish"]
  );
});

test("schema seeds categories and demo posts", async () => {
  const cats = await q("SELECT * FROM categories");
  assert.ok(cats.length >= 6);
  const posts = await q("SELECT * FROM posts");
  assert.ok(posts.length >= 8);
  const filtered = await q("SELECT * FROM posts WHERE status = 'filtered'");
  assert.ok(filtered.length >= 2, "spam demo posts should be pre-filtered");
});

test("json columns round-trip", async () => {
  const p = await q1("SELECT * FROM posts WHERE filter_verdict IS NOT NULL LIMIT 1");
  assert.ok(p);
  const v = parseJson<Record<string, any>>(p!.filter_verdict, {});
  assert.equal(v.keep, false);
});

test("settings get/set", async () => {
  await setSetting("test_key", { hello: "world" });
  const v = await getSetting("test_key", {});
  assert.deepEqual(v, { hello: "world" });
});

test("channel + post insert with dedupe", async () => {
  const ins = await q(
    "INSERT INTO channels (chat_id, username, title) VALUES (?, ?, ?) RETURNING id",
    ["-100test", "test_channel", "Test"]
  );
  const chId = ins[0].id;
  const p1 = await q(
    `INSERT INTO posts (channel_id, telegram_message_id, raw_text, status, created_at, updated_at)
     VALUES (?, ?, ?, 'new', datetime('now'), datetime('now')) RETURNING id`,
    [chId, 1, "hello"]
  );
  assert.ok(p1[0].id > 0);
  // duplicate must fail
  await assert.rejects(
    q(`INSERT INTO posts (channel_id, telegram_message_id, raw_text, status) VALUES (?, ?, ?, 'new')`, [
      chId, 1, "dup",
    ])
  );
  // cascade delete
  await q("DELETE FROM channels WHERE id = ?", [chId]);
  const gone = await q1("SELECT id FROM posts WHERE id = ?", [p1[0].id]);
  assert.equal(gone, undefined);
});
