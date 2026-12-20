import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLlmSelections, providerById, resolveLlmSelection } from "../lib/llm-providers";

test("provider selections resolve supported endpoint presets and default models", () => {
  assert.deepEqual(resolveLlmSelection({ provider: "groq" }), {
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
  });
  assert.deepEqual(resolveLlmSelection({ provider: "gemini", model: "gemini-2.0-flash" }), {
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.0-flash",
  });
});

test("custom provider URL is normalized and can use an arbitrary model id", () => {
  assert.deepEqual(resolveLlmSelection({ provider: "custom", base_url: "https://llm.example/v1///", model: "company/model-v2" }), {
    baseUrl: "https://llm.example/v1",
    model: "company/model-v2",
  });
  assert.equal(providerById("not-a-provider"), undefined);
});

test("model-only selection inherits the configured app endpoint", () => {
  assert.deepEqual(resolveLlmSelection({ model: "gpt-custom" }), { model: "gpt-custom" });
});

test("node selections override workflow defaults and switch model defaults with provider", () => {
  assert.deepEqual(
    mergeLlmSelections({ provider: "openai", model: "gpt-4o" }, { provider: "groq" }),
    { provider: "groq", model: "", base_url: "" },
  );
  assert.deepEqual(
    mergeLlmSelections({ provider: "openai", model: "gpt-4o" }, { model: "gpt-4.1-mini" }),
    { provider: "openai", model: "gpt-4.1-mini", base_url: "" },
  );
  assert.deepEqual(
    mergeLlmSelections({ provider: "custom", model: "workflow-model", base_url: "https://llm.example/v1" }, { model: "node-model" }),
    { provider: "custom", model: "node-model", base_url: "https://llm.example/v1" },
  );
  assert.equal(mergeLlmSelections({}, {}), null);
});
