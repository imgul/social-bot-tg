import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateCondition,
  interpolateJsonStrings,
  parseVariablesObject,
  renderTemplate,
  resolveVariablePath,
} from "../lib/flow/variables";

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
