import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateCondition,
  interpolateJsonStrings,
  parseVariablesObject,
  renderTemplate,
  resolveVariablePath,
} from "../lib/flow/variables";
import { formatPlatformDraft, mergeBranchValues, normalizeEvaluation, selectSwitchBranch } from "../lib/flow/node-utils";

const data = {
  title: "New model released",
  filter: { keep: true, score: 0.92 },
  tags: ["AI", "Research"],
  channel: { name: "AI news" },
};

test("safe variable paths resolve own nested keys and block prototype paths", () => {
  assert.equal(resolveVariablePath(data, "filter.score"), 0.92);
  assert.equal(resolveVariablePath(data, "channel.name"), "AI news");
  assert.equal(resolveVariablePath(data, "__proto__.polluted"), undefined);
  assert.equal(resolveVariablePath(data, "constructor.name"), undefined);
  assert.equal(resolveVariablePath(data, "missing.value"), undefined);
});

test("prompt templates render strings, arrays, and JSON values; missing variables fail", () => {
  assert.equal(renderTemplate("{{title}} · {{filter.score}}", data), "New model released · 0.92");
  assert.equal(renderTemplate("{{tags}}", data), '["AI","Research"]');
  assert.throws(() => renderTemplate("{{not_a_real_field}}", data), /was not found/);
});

test("Set Variables parses safe JSON and interpolates nested string values", () => {
  const vars = parseVariablesObject('{"source":"{{channel.name}}","review":{"eligible":true},"score":3}');
  assert.deepEqual(interpolateJsonStrings(vars, data), { source: "AI news", review: { eligible: true }, score: 3 });
  assert.throws(() => parseVariablesObject('[1,2]'), /JSON object/);
  assert.throws(() => parseVariablesObject('{"__proto__":{"polluted":true}}'), /invalid/);
  assert.throws(() => interpolateJsonStrings({ text: "{{missing}}" }, data), /was not found/);
});

test("structured conditions cover safe text, boolean, empty, and numeric comparisons", () => {
  assert.equal(evaluateCondition("AI News", "contains", "news"), true);
  assert.equal(evaluateCondition("AI News", "starts_with", "ai"), true);
  assert.equal(evaluateCondition(0.92, "greater_or_equal", "0.9"), true);
  assert.equal(evaluateCondition(true, "is_true", ""), true);
  assert.equal(evaluateCondition([], "is_empty", ""), true);
  assert.equal(evaluateCondition("science", "equals", "AI"), false);
});

test("Switch Router selects a configured case or default without eval", () => {
  assert.equal(selectSwitchBranch({ category: "AI / LLM" }, { field_path: "category", case_1_value: "AI / LLM", case_2_value: "Science" }), "case_1");
  assert.equal(selectSwitchBranch({ category: "science" }, { field_path: "category", case_1_value: "AI / LLM", case_2_value: "Science" }), "case_2");
  assert.equal(selectSwitchBranch({ category: "Business" }, { field_path: "category", case_1_value: "AI / LLM", case_2_value: "Science" }), "default");
  assert.throws(() => selectSwitchBranch({}, { field_path: "missing" }), /could not find/);
});

test("Merge honors conflict strategies and combines branch text", () => {
  const inputs = { a: { title: "From A", text: "First paragraph", tag: "a" }, b: { title: "From B", text: "Second paragraph", extra: true } };
  assert.equal(mergeBranchValues(inputs, "prefer_first").title, "From A");
  assert.equal(mergeBranchValues(inputs, "prefer_last").title, "From B");
  const combined = mergeBranchValues(inputs, "combine_text", " / ");
  assert.equal(combined.text, "First paragraph / Second paragraph");
  assert.deepEqual(combined.merged_inputs, ["a", "b"]);
  assert.throws(() => mergeBranchValues({}, "prefer_last"), /at least one/);
});

test("Content Formatter uses generated platform drafts and applies safe caps", () => {
  const formatted = formatPlatformDraft({ title: "AI Update", generated: { x: ["One", "Two"] } }, "x", true);
  assert.match(formatted.text, /^AI Update/);
  assert.ok(formatted.char_count <= 280);
  const long = formatPlatformDraft({ text: "A".repeat(400), title: "" }, "x", false);
  assert.equal(long.truncated, true);
  assert.equal(long.char_count, 280);
  assert.throws(() => formatPlatformDraft({}, "unsupported"), /Unsupported/);
});

test("Content Evaluator validates score and routes using configured thresholds", () => {
  assert.equal(normalizeEvaluation({ score: 91, issues: [], assessment: "Strong" }, 80, 40).routing, "ready");
  assert.equal(normalizeEvaluation({ score: 60 }, 80, 40).routing, "review");
  assert.equal(normalizeEvaluation({ score: 20 }, 80, 40).routing, "reject");
  assert.throws(() => normalizeEvaluation({ score: 101 }, 80, 40), /0 to 100/);
  assert.throws(() => normalizeEvaluation({ score: 50 }, 40, 40), /reject threshold must be lower/);
});
