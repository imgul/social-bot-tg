import { resolveVariablePath } from "./variables";

export type SwitchConfig = {
  field_path?: unknown;
  case_1_value?: unknown;
  case_2_value?: unknown;
  case_3_value?: unknown;
};

export function selectSwitchBranch(input: Record<string, any>, config: SwitchConfig) {
  const fieldPath = String(config.field_path || "").trim();
  const value = resolveVariablePath(input, fieldPath);
  if (value === undefined) throw new Error(`Switch Router could not find input field "${fieldPath}".`);
  const actual = String(value).trim().toLocaleLowerCase();
  for (const [port, candidate] of [
    ["case_1", config.case_1_value],
    ["case_2", config.case_2_value],
    ["case_3", config.case_3_value],
  ] as const) {
    const expected = String(candidate ?? "").trim();
    if (expected && actual === expected.toLocaleLowerCase()) return port;
  }
  return "default";
}

export function mergeBranchValues(
  inputs: Record<string, unknown>,
  strategy: "prefer_first" | "prefer_last" | "combine_text" = "prefer_last",
  separator = "\n\n"
): Record<string, any> {
  const order = ["a", "b", "c"].filter((port) => Object.prototype.hasOwnProperty.call(inputs, port));
  if (!order.length) throw new Error("Merge needs at least one active input branch.");
  const merged: Record<string, any> = {};
  const textValues = new Map<string, string[]>();
  for (const port of order) {
    const raw = inputs[port];
    const data = raw && typeof raw === "object" && !Array.isArray(raw)
      ? raw as Record<string, any>
      : { value: raw };
    for (const [key, value] of Object.entries(data)) {
      if (strategy === "prefer_first" && Object.prototype.hasOwnProperty.call(merged, key)) continue;
      if (strategy === "combine_text" && typeof value === "string" && ["text", "body", "summary"].includes(key)) {
        const values = textValues.get(key) || [];
        if (value.trim() && !values.includes(value.trim())) values.push(value.trim());
        textValues.set(key, values);
        continue;
      }
      merged[key] = value;
    }
  }
  if (strategy === "combine_text") {
    for (const [key, values] of textValues) merged[key] = values.join(separator.slice(0, 100));
    if (!Object.keys(merged).length) throw new Error("Merge has no content to combine.");
  }
  return { ...merged, merged_inputs: order };
}

const PLATFORM_LIMITS: Record<string, number> = { x: 280, instagram: 2200, whatsapp: 4096 };

export function formatPlatformDraft(
  input: Record<string, any>,
  platform: string,
  includeTitle = true
) {
  const allowed = new Set(["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"]);
  if (!allowed.has(platform)) throw new Error(`Unsupported content format "${platform}".`);
  const generatedValue = input.generated?.[platform] ?? input[platform];
  let text: string;
  if (platform === "x" && Array.isArray(generatedValue)) text = generatedValue.join("\n\n");
  else if (platform === "blog" && generatedValue && typeof generatedValue === "object") {
    text = String(generatedValue.content_md || generatedValue.body || input.body || input.text || "");
  } else if (typeof generatedValue === "string") text = generatedValue;
  else text = String(input.body || input.text || "");
  const title = String(input.title || (platform === "blog" && generatedValue?.title) || "").trim();
  if (includeTitle && title && !text.trimStart().toLocaleLowerCase().startsWith(title.toLocaleLowerCase())) {
    text = platform === "blog" ? `# ${title}\n\n${text}` : `${title}\n\n${text}`;
  }
  text = text.trim();
  const max = PLATFORM_LIMITS[platform];
  let truncated = false;
  if (max && Array.from(text).length > max) {
    text = Array.from(text).slice(0, Math.max(0, max - 1)).join("").trimEnd() + "…";
    truncated = true;
  }
  return {
    platform,
    text,
    char_count: Array.from(text).length,
    max_chars: max ?? null,
    truncated,
  };
}

export function normalizeEvaluation(
  value: unknown,
  readyThreshold: number,
  rejectThreshold: number
) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The model returned an invalid evaluation object.");
  const raw = value as Record<string, any>;
  const score = Number(raw.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error("The model evaluation score must be a number from 0 to 100.");
  const ready = Math.max(0, Math.min(100, Math.round(readyThreshold)));
  const reject = Math.max(0, Math.min(100, Math.round(rejectThreshold)));
  if (reject >= ready) throw new Error("Content Evaluator thresholds are invalid: reject threshold must be lower than ready threshold.");
  const issues = Array.isArray(raw.issues)
    ? raw.issues.slice(0, 20).map((item) => String(item).slice(0, 240))
    : [];
  const assessment = String(raw.assessment || "").slice(0, 800);
  return { score: Math.round(score), issues, assessment, routing: score >= ready ? "ready" : score <= reject ? "reject" : "review" };
}
