import { test } from "node:test";
import assert from "node:assert/strict";
import { before } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const flowDbDir = fs.mkdtempSync(path.join(os.tmpdir(), "socialbot-flow-test-"));
process.env.DATA_DIR = flowDbDir;
delete process.env.DATABASE_URL;
import { ensureSchema, q, q1 } from "../lib/db";
import { createExecution, processPostViaFlows, runFlowExecution } from "../lib/flow/execute";
import { saveDraft, setFlowActive } from "../lib/flow/store";
import { FLOW_NODES, FLOW_NODE_MAP, FLOW_CATEGORIES, resolveConfig } from "../lib/flow/defs";
import { validateFlow, hasErrors } from "../lib/flow/validate";
import { HANDLERS } from "../lib/flow/handlers";

before(async () => { await ensureSchema(); });

const valid = {
  nodes: [
    { id: "trigger", type: "manual_trigger", position: { x: 0, y: 0 }, config: {} },
    { id: "rewrite", type: "rewrite", position: { x: 240, y: 0 }, config: {} },
    { id: "review", type: "review_queue", position: { x: 480, y: 0 }, config: {} },
  ],
  edges: [
    { id: "a", source: "trigger", sourceHandle: "out", target: "rewrite", targetHandle: "in" },
    { id: "b", source: "rewrite", sourceHandle: "out", target: "review", targetHandle: "in" },
  ],
};

test("flow registry has unique types, known categories, and an execution handler for each node", () => {
  assert.equal(new Set(FLOW_NODES.map((n) => n.type)).size, FLOW_NODES.length);
  for (const node of FLOW_NODES) {
    assert.ok(FLOW_NODE_MAP[node.type]);
    assert.ok(FLOW_CATEGORIES.some((c) => c.id === node.group), `unknown group for ${node.type}`);
    assert.equal(typeof HANDLERS[node.type], "function", `missing handler for ${node.type}`);
  }
});

test("valid DAG has no errors", () => {
  assert.equal(hasErrors(validateFlow(valid)), false);
});

test("graph requires exactly one trigger", () => {
  assert.ok(validateFlow({ nodes: [{ id: "x", type: "rewrite" }], edges: [] }).some((i) => i.message.includes("Missing trigger")));
  assert.ok(validateFlow({ nodes: [...valid.nodes, { id: "t2", type: "manual_trigger" }], edges: valid.edges }).some((i) => i.message.includes("triggers")));
});

test("graph rejects invalid node type, dangling edge, incompatible port, and cycle", () => {
  const unknown = validateFlow({ nodes: [{ id: "t", type: "manual_trigger" }, { id: "x", type: "no_such_node" }], edges: [] });
  assert.ok(unknown.some((i) => i.message.includes("Unknown node type")));

  const dangling = validateFlow({ nodes: valid.nodes, edges: [...valid.edges, { source: "missing", target: "review" }] });
  assert.ok(dangling.some((i) => i.message.includes("missing node")));

  const incompatible = validateFlow({
    nodes: [
      { id: "t", type: "manual_trigger" },
      { id: "r", type: "rewrite" },
      { id: "f", type: "final_output" },
    ],
    edges: [
      { source: "t", target: "r", sourceHandle: "out", targetHandle: "in" },
      { source: "r", target: "f", sourceHandle: "invalid", targetHandle: "in" },
    ],
  });
  assert.ok(incompatible.some((i) => i.message.includes("no output port")));

  const cycle = validateFlow({ nodes: valid.nodes, edges: [...valid.edges, { source: "review", target: "rewrite" }] });
  assert.ok(cycle.some((i) => i.message.includes("cycle")));
});

test("branch output ports and field defaults are defined", () => {
  assert.deepEqual(FLOW_NODE_MAP.spam_filter.outputs.map((p) => p.id), ["accepted", "rejected"]);
  assert.equal(resolveConfig("translate", { target_language: "fr" }).target_language, "fr");
  assert.equal(resolveConfig("translate", {}).prompt, "");
});

test("activating snapshots a version; later draft edits do not change active production graph", async () => {
  const definition = structuredClone(valid);
  const inserted = await q(
    "INSERT INTO flows (name, definition, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now')) RETURNING id",
    ["versioned-flow", JSON.stringify(definition)]
  );
  const id = Number(inserted[0].id);
  const activated = await setFlowActive(id, true);
  assert.equal(activated.status, 200);
  const original = await q1("SELECT version, definition, active_definition FROM flows WHERE id = ?", [id]);
  assert.equal(Number(original?.version), 2);
  const edited = structuredClone(definition);
  edited.nodes[1].position = { x: 900, y: 300 };
  const saved = await saveDraft(id, { name: "Versioned draft", priority: 12, definition: edited });
  assert.equal(saved.status, 200);
  const current = await q1("SELECT version, priority, active_priority, definition, active_definition FROM flows WHERE id = ?", [id]);
  assert.equal(Number(current?.version), 2);
  assert.equal(Number(current?.priority), 12);
  assert.equal(Number(current?.active_priority), 0);
  assert.deepEqual(JSON.parse(String(current?.active_definition)), definition);
  assert.deepEqual(JSON.parse(String(current?.definition)), edited);
});

test("Telegram ingestion routes to only the highest-priority matching active graph", async () => {
  const channel = await q("INSERT INTO channels (chat_id, title) VALUES (?, ?) RETURNING id", ["-100flowtest", "Flow test channel"]);
  const post = await q(
    "INSERT INTO posts (channel_id, telegram_message_id, raw_text, status, created_at, updated_at) VALUES (?, ?, ?, 'new', datetime('now'), datetime('now')) RETURNING id",
    [channel[0].id, 77, "A Telegram post about useful AI research."]
  );
  const graphFor = (prefix: string) => ({
    nodes: [
      { id: `${prefix}-trigger`, type: "telegram_channel_trigger", config: { channels: [Number(channel[0].id)] } },
      { id: `${prefix}-output`, type: "final_output", config: {} },
    ],
    edges: [{ source: `${prefix}-trigger`, sourceHandle: "out", target: `${prefix}-output`, targetHandle: "in" }],
  });
  const low = graphFor("low"), high = graphFor("high");
  const lowFlow = await q("INSERT INTO flows (name, status, enabled, priority, active_priority, definition, active_definition, activated_at, created_at, updated_at) VALUES ('low', 'active', 1, 1, 1, ?, ?, datetime('now'), datetime('now'), datetime('now')) RETURNING id", [JSON.stringify(low), JSON.stringify(low)]);
  const highFlow = await q("INSERT INTO flows (name, status, enabled, priority, active_priority, definition, active_definition, activated_at, created_at, updated_at) VALUES ('high', 'active', 1, 9, 9, ?, ?, datetime('now'), datetime('now'), datetime('now')) RETURNING id", [JSON.stringify(high), JSON.stringify(high)]);
  assert.equal(await processPostViaFlows(Number(post[0].id)), true);
  const executions = await q("SELECT flow_id FROM flow_executions WHERE flow_id IN (?, ?)", [lowFlow[0].id, highFlow[0].id]);
  assert.deepEqual(executions.map((x) => Number(x.flow_id)), [Number(highFlow[0].id)]);
  const updated = await q1("SELECT status FROM posts WHERE id = ?", [post[0].id]);
  assert.equal(updated?.status, "ready");
});

test("Telegram vertical slice reuses pipeline stages and creates the existing Inbox-ready post", async () => {
  const channel = await q("INSERT INTO channels (chat_id, title, description) VALUES (?, ?, ?) RETURNING id", ["-100vertical", "AI Research", "Technology and AI research"]);
  const post = await q(
    "INSERT INTO posts (channel_id, telegram_message_id, raw_text, status, created_at, updated_at) VALUES (?, ?, ?, 'new', datetime('now'), datetime('now')) RETURNING id",
    [channel[0].id, 88, "Researchers release an open source AI model with stronger reasoning and improved benchmark results for developers."]
  );
  const definition = {
    nodes: [
      { id: "trigger", type: "telegram_channel_trigger", config: { channels: [Number(channel[0].id)] } },
      { id: "filter", type: "spam_filter", config: {} },
      { id: "categorize", type: "categorize", config: {} },
      { id: "rewrite", type: "rewrite", config: {} },
      { id: "review", type: "review_queue", config: {} },
    ],
    edges: [
      { source: "trigger", sourceHandle: "out", target: "filter", targetHandle: "in" },
      { source: "filter", sourceHandle: "accepted", target: "categorize", targetHandle: "in" },
      { source: "categorize", sourceHandle: "out", target: "rewrite", targetHandle: "in" },
      { source: "rewrite", sourceHandle: "out", target: "review", targetHandle: "in" },
    ],
  };
  const flow = await q("INSERT INTO flows (name, status, enabled, active_priority, definition, active_definition, activated_at, created_at, updated_at) VALUES ('vertical-slice', 'active', 1, 4, ?, ?, datetime('now'), datetime('now'), datetime('now')) RETURNING id", [JSON.stringify(definition), JSON.stringify(definition)]);
  assert.equal(await processPostViaFlows(Number(post[0].id)), true);
  const updated = await q1("SELECT status, category, title, summary, rewritten_text FROM posts WHERE id = ?", [post[0].id]);
  assert.equal(updated?.status, "ready");
  assert.ok(updated?.category);
  assert.ok(updated?.title);
  assert.ok(updated?.rewritten_text);
  const exec = await q1("SELECT id, status FROM flow_executions WHERE flow_id = ?", [flow[0].id]);
  assert.equal(exec?.status, "succeeded");
  const nodeRuns = await q("SELECT node_id, status FROM flow_node_executions WHERE execution_id = ? ORDER BY id", [exec?.id]);
  assert.deepEqual(nodeRuns.map((r) => [r.node_id, r.status]), [
    ["trigger", "succeeded"], ["filter", "succeeded"], ["categorize", "succeeded"], ["rewrite", "succeeded"], ["review", "succeeded"],
  ]);
});

test("persisted graph execution runs nodes in order and stores inspectable outputs", async () => {
  const definition = {
    nodes: [
      { id: "manual", type: "manual_trigger", position: { x: 0, y: 0 }, config: {} },
      { id: "rewrite", type: "rewrite", position: { x: 200, y: 0 }, config: {} },
      { id: "final", type: "final_output", position: { x: 400, y: 0 }, config: {} },
    ],
    edges: [
      { source: "manual", sourceHandle: "out", target: "rewrite", targetHandle: "in" },
      { source: "rewrite", sourceHandle: "out", target: "final", targetHandle: "in" },
    ],
  };
  const inserted = await q(
    "INSERT INTO flows (name, definition, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now')) RETURNING id",
    ["execution-test", JSON.stringify(definition)]
  );
  const flowId = Number(inserted[0].id);
  const executionId = await createExecution(flowId, { type: "manual_trigger", test: true }, { input: { text: "Open source AI tools for developers are growing quickly." } }, definition as any);
  const result = await runFlowExecution(executionId);
  assert.equal(result.status, "succeeded");
  const execution = await q1("SELECT * FROM flow_executions WHERE id = ?", [executionId]);
  assert.equal(execution?.status, "succeeded");
  const runs = await q("SELECT node_id, status, output FROM flow_node_executions WHERE execution_id = ? ORDER BY id", [executionId]);
  assert.deepEqual(runs.map((r) => [r.node_id, r.status]), [["manual", "succeeded"], ["rewrite", "succeeded"], ["final", "succeeded"]]);
  assert.match(String(runs[1].output), /developers/);
});

test("workflow model defaults are preserved in each execution definition snapshot", async () => {
  const definition = {
    nodes: [{ id: "trigger", type: "manual_trigger", config: {} }],
    edges: [],
    settings: { llm: { provider: "groq", model: "llama-3.3-70b-versatile" } },
  };
  const inserted = await q("INSERT INTO flows (name, definition, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now')) RETURNING id", ["model-snapshot-test", JSON.stringify(definition)]);
  const executionId = await createExecution(Number(inserted[0].id), { type: "manual_trigger", test: true }, {}, definition as any);
  const execution = await q1("SELECT definition_snapshot FROM flow_executions WHERE id = ?", [executionId]);
  assert.deepEqual(JSON.parse(String(execution?.definition_snapshot)).settings, definition.settings);
});

test("Merge node joins only active branch values with configured text precedence", async () => {
  const definition = {
    nodes: [
      { id: "manual", type: "manual_trigger", config: {} },
      { id: "branch_a", type: "set_variables", config: { values_json: JSON.stringify({ text: "First branch", label: "A" }) } },
      { id: "branch_b", type: "set_variables", config: { values_json: JSON.stringify({ text: "Second branch", label: "B" }) } },
      { id: "merge", type: "merge", config: { strategy: "combine_text", separator: " | " } },
      { id: "final", type: "final_output", config: {} },
    ],
    edges: [
      { source: "manual", sourceHandle: "out", target: "branch_a", targetHandle: "in" },
      { source: "manual", sourceHandle: "out", target: "branch_b", targetHandle: "in" },
      { source: "branch_a", sourceHandle: "out", target: "merge", targetHandle: "a" },
      { source: "branch_b", sourceHandle: "out", target: "merge", targetHandle: "b" },
      { source: "merge", sourceHandle: "out", target: "final", targetHandle: "in" },
    ],
  };
  const inserted = await q("INSERT INTO flows (name, definition, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now')) RETURNING id", ["merge-exec-test", JSON.stringify(definition)]);
  const executionId = await createExecution(Number(inserted[0].id), { type: "manual_trigger", test: true }, { input: { text: "root" } }, definition as any);
  const result = await runFlowExecution(executionId);
  assert.equal(result.status, "succeeded", result.error);
  const mergeRun = await q1("SELECT output FROM flow_node_executions WHERE execution_id = ? AND node_id = 'merge'", [executionId]);
  const output = JSON.parse(String(mergeRun?.output));
  assert.equal(output.text, "First branch | Second branch");
  assert.deepEqual(output.merged_inputs, ["a", "b"]);
});

test("unselected spam branch is persisted as skipped", async () => {
  const definition = {
    nodes: [
      { id: "manual", type: "manual_trigger", config: {} },
      { id: "filter", type: "spam_filter", config: {} },
      { id: "rewrite", type: "rewrite", config: {} },
    ],
    edges: [
      { source: "manual", sourceHandle: "out", target: "filter", targetHandle: "in" },
      { source: "filter", sourceHandle: "accepted", target: "rewrite", targetHandle: "in" },
    ],
  };
  const inserted = await q(
    "INSERT INTO flows (name, definition, created_at, updated_at) VALUES (?, ?, datetime('now'), datetime('now')) RETURNING id",
    ["branch-test", JSON.stringify(definition)]
  );
  const executionId = await createExecution(Number(inserted[0].id), { type: "manual_trigger", test: true }, { input: { text: "LIMITED TIME OFFER! Use discount code SAVE50 and buy now!" } }, definition as any);
  const result = await runFlowExecution(executionId);
  assert.equal(result.status, "succeeded");
  const rewrite = await q1("SELECT status FROM flow_node_executions WHERE execution_id = ? AND node_id = 'rewrite'", [executionId]);
  assert.equal(rewrite?.status, "skipped");
});
