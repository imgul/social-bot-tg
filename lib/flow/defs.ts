/** Workflow Studio node registry — METADATA ONLY (client-safe).
 *
 * Definitions (ports, config schema, docs) live here so the canvas can
 * import them without pulling server code. Execution handlers live in
 * `lib/flow/handlers.ts` (server-only) and are keyed by the same `type`.
 * Keep the two maps in sync — `tests/flow.test.ts` enforces it.
 */

export const FLOW_CATEGORIES = [
  { id: "triggers", label: "Triggers" },
  { id: "telegram", label: "Telegram" },
  { id: "ai", label: "AI & Agents" },
  { id: "content", label: "Content Processing" },
  { id: "logic", label: "Logic & Routing" },
  { id: "data", label: "Data & Utilities" },
  { id: "review", label: "Review & Approval" },
  { id: "publishing", label: "Publishing" },
  { id: "integrations", label: "Integrations" },
  { id: "outputs", label: "Outputs" },
] as const;

export type FlowCategory = (typeof FLOW_CATEGORIES)[number]["id"];

export type PortDef = {
  id: string;
  label: string;
  /** data contract: "any" accepts everything; otherwise source must match or be "any" */
  data?: string;
};

export type FieldDef = {
  key: string;
  label: string;
  type:
    | "text"
    | "textarea"
    | "number"
    | "toggle"
    | "select"
    | "channels"
    | "categories"
    | "platforms"
    | "languages"
    | "prompt"
    | "json";
  default: any;
  required?: boolean;
  placeholder?: string;
  help?: string;
  options?: { value: string; label: string }[];
};

export type NodeCategory =
  | "trigger"
  | "telegram"
  | "ai"
  | "content"
  | "logic"
  | "data"
  | "review"
  | "publishing"
  | "integration"
  | "output";

export type FlowNodeDefinition = {
  type: string;
  label: string;
  category: NodeCategory;
  /** library category grouping (FLOW_CATEGORIES id) */
  group: FlowCategory;
  description: string;
  icon: string; // lucide icon name, resolved in the UI
  inputs: PortDef[];
  outputs: PortDef[];
  fields: FieldDef[];
  defaultConfig: Record<string, any>;
  /** true = workflow must contain exactly one of these */
  isTrigger?: boolean;
};

const promptField = (help?: string): FieldDef => ({
  key: "prompt",
  label: "Custom prompt (optional)",
  type: "prompt",
  default: "",
  placeholder: "Leave empty to use the default stage prompt",
  help,
});

export const FLOW_NODES: FlowNodeDefinition[] = [
  // ---------------------------------------------------------- triggers
  {
    type: "manual_trigger",
    label: "Manual Trigger",
    category: "trigger",
    group: "triggers",
    description: "Start the workflow manually — use Test workflow to run it against a real post.",
    icon: "Play",
    inputs: [],
    outputs: [{ id: "out", label: "Start", data: "any" }],
    fields: [],
    defaultConfig: {},
    isTrigger: true,
  },
  {
    type: "telegram_channel_trigger",
    label: "Telegram Channel Trigger",
    category: "trigger",
    group: "triggers",
    description:
      "Starts when a channel post is ingested (webhook, forward, or account import). Deduplicated by channel + message id.",
    icon: "MessageSquare",
    inputs: [],
    outputs: [{ id: "out", label: "Message", data: "message" }],
    fields: [
      {
        key: "channels",
        label: "Channels",
        type: "channels",
        default: [],
        help: "Empty = any channel",
      },
    ],
    defaultConfig: { channels: [] },
    isTrigger: true,
  },
  // ---------------------------------------------------------- content
  {
    type: "spam_filter",
    label: "Spam Filter",
    category: "content",
    group: "content",
    description:
      "Keeps relevant content, rejects promo/spam. Routes to the accepted or rejected port. Heuristic fallback when no model is connected.",
    icon: "ShieldCheck",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [
      { id: "accepted", label: "Accepted", data: "any" },
      { id: "rejected", label: "Rejected", data: "any" },
    ],
    fields: [promptField("Overrides the default filter prompt for this node.")],
    defaultConfig: { prompt: "" },
  },
  {
    type: "categorize",
    label: "Categorize Content",
    category: "content",
    group: "content",
    description:
      "Assigns a category from your Categories list (same definitions the legacy matching uses).",
    icon: "Tags",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [{ id: "out", label: "Content", data: "content" }],
    fields: [promptField()],
    defaultConfig: { prompt: "" },
  },
  {
    type: "translate",
    label: "Translate Content",
    category: "content",
    group: "content",
    description: "Translates to the target language (defaults to the workflow/legacy target).",
    icon: "Languages",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [{ id: "out", label: "Content", data: "content" }],
    fields: [
      { key: "target_language", label: "Target language", type: "languages", default: "", help: "Empty = workflow default" },
      promptField(),
    ],
    defaultConfig: { target_language: "", prompt: "" },
  },
  {
    type: "rewrite",
    label: "Rewrite Content",
    category: "content",
    group: "content",
    description: "Produces title, summary, and rewritten body from the incoming content.",
    icon: "PenLine",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [{ id: "out", label: "Content", data: "content" }],
    fields: [promptField("Appended to the default rewrite prompt.")],
    defaultConfig: { prompt: "" },
  },
  {
    type: "generate_content",
    label: "Generate Content",
    category: "content",
    group: "content",
    description: "Generates platform-specific posts (blog, X, LinkedIn, WhatsApp, Instagram, Facebook).",
    icon: "Sparkles",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [{ id: "out", label: "Content", data: "content" }],
    fields: [
      { key: "platforms", label: "Content to generate", type: "platforms", default: ["blog", "x"] },
      promptField(),
    ],
    defaultConfig: { platforms: ["blog", "x"], prompt: "" },
  },
  {
    type: "telegram_notification",
    label: "Telegram Notification",
    category: "telegram",
    group: "telegram",
    description: "Send a message using SocialBot's configured Telegram bot; the bot token is never stored in the workflow.",
    icon: "Send",
    inputs: [{ id: "in", label: "Message data", data: "any" }],
    outputs: [{ id: "out", label: "Delivery result", data: "any" }],
    fields: [
      { key: "chat_id", label: "Recipient chat ID", type: "text", default: "", required: true, placeholder: "Telegram user, group, or channel ID", help: "The configured bot must be able to message this recipient." },
      { key: "message_template", label: "Message", type: "textarea", default: "{{text}}", required: true, placeholder: "{{title}}\\n{{summary}}" },
    ],
    defaultConfig: { chat_id: "", message_template: "{{text}}" },
  },
  {
    type: "switch",
    label: "Switch Router",
    category: "logic",
    group: "logic",
    description: "Route by an exact text field match to one of three cases or the default branch; uses safe data paths.",
    icon: "Workflow",
    inputs: [{ id: "in", label: "Data", data: "any" }],
    outputs: [
      { id: "case_1", label: "Case 1", data: "any" },
      { id: "case_2", label: "Case 2", data: "any" },
      { id: "case_3", label: "Case 3", data: "any" },
      { id: "default", label: "Default", data: "any" },
    ],
    fields: [
      { key: "field_path", label: "Input field path", type: "text", default: "category", required: true, placeholder: "category, source_language, or channel_name" },
      { key: "case_1_value", label: "Case 1 exact value", type: "text", default: "", required: true, placeholder: "Enter a category or field value" },
      { key: "case_2_value", label: "Case 2 exact value", type: "text", default: "", required: true, placeholder: "Enter another value" },
      { key: "case_3_value", label: "Case 3 exact value (optional)", type: "text", default: "", placeholder: "Optional third match" },
    ],
    defaultConfig: { field_path: "category", case_1_value: "", case_2_value: "", case_3_value: "" },
  },
  {
    type: "merge",
    label: "Merge",
    category: "logic",
    group: "logic",
    description: "Join data from up to three active branches. Skipped inputs are ignored; conflict behavior is explicit.",
    icon: "Merge",
    inputs: [
      { id: "a", label: "Input A", data: "any" },
      { id: "b", label: "Input B", data: "any" },
      { id: "c", label: "Input C", data: "any" },
    ],
    outputs: [{ id: "out", label: "Merged data", data: "any" }],
    fields: [
      { key: "strategy", label: "Field conflict strategy", type: "select", default: "prefer_last", options: [
        { value: "prefer_last", label: "Later input wins" },
        { value: "prefer_first", label: "Earlier input wins" },
        { value: "combine_text", label: "Combine text fields" },
      ] },
      { key: "separator", label: "Text separator", type: "text", default: "\n\n", help: "Used by Combine text fields." },
    ],
    defaultConfig: { strategy: "prefer_last", separator: "\n\n" },
  },
  {
    type: "content_evaluator",
    label: "Content Evaluator",
    category: "ai",
    group: "ai",
    description: "Score factuality, relevance, clarity, and publication readiness with the configured LLM; routes ready/review/reject.",
    icon: "ListChecks",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [
      { id: "ready", label: "Ready", data: "any" },
      { id: "review", label: "Needs review", data: "any" },
      { id: "reject", label: "Reject", data: "any" },
    ],
    fields: [
      { key: "ready_score", label: "Ready threshold (0–100)", type: "number", default: 80 },
      { key: "reject_score", label: "Reject threshold (0–100)", type: "number", default: 40 },
      { key: "instructions", label: "Evaluation guidance", type: "textarea", default: "", placeholder: "Extra criteria or publication policy" },
    ],
    defaultConfig: { ready_score: 80, reject_score: 40, instructions: "" },
  },
  {
    type: "content_formatter",
    label: "Content Formatter",
    category: "content",
    group: "content",
    description: "Prepare an existing draft for a platform's common length/format needs. It formats; it does not publish.",
    icon: "AlignLeft",
    inputs: [{ id: "in", label: "Draft", data: "any" }],
    outputs: [{ id: "out", label: "Formatted draft", data: "content" }],
    fields: [
      { key: "platform", label: "Target format", type: "select", default: "linkedin", options: [
        { value: "blog", label: "Blog article" }, { value: "x", label: "X post (280 characters)" },
        { value: "linkedin", label: "LinkedIn post" }, { value: "whatsapp", label: "WhatsApp message" },
        { value: "instagram", label: "Instagram caption" }, { value: "facebook", label: "Facebook post" },
      ] },
      { key: "include_title", label: "Include title when available", type: "toggle", default: true },
    ],
    defaultConfig: { platform: "linkedin", include_title: true },
  },
  {
    type: "if_else",
    label: "If / Else",
    category: "logic",
    group: "logic",
    description: "Route to true or false using a safe field path and a structured comparison. Never evaluates JavaScript.",
    icon: "GitBranch",
    inputs: [{ id: "in", label: "Data", data: "any" }],
    outputs: [
      { id: "true", label: "True", data: "any" },
      { id: "false", label: "False", data: "any" },
    ],
    fields: [
      { key: "field_path", label: "Input field path", type: "text", default: "category", required: true, placeholder: "category or filter.keep", help: "Paths are read from the incoming object; prototype and constructor paths are blocked." },
      { key: "operator", label: "Operator", type: "select", default: "equals", options: [
        { value: "equals", label: "Equals" }, { value: "not_equals", label: "Does not equal" },
        { value: "contains", label: "Contains text" }, { value: "not_contains", label: "Does not contain text" },
        { value: "starts_with", label: "Starts with" }, { value: "ends_with", label: "Ends with" },
        { value: "greater_than", label: "Greater than" }, { value: "greater_or_equal", label: "Greater than or equal" },
        { value: "less_than", label: "Less than" }, { value: "less_or_equal", label: "Less than or equal" },
        { value: "is_true", label: "Is true" }, { value: "is_false", label: "Is false" }, { value: "is_empty", label: "Is empty" }, { value: "is_not_empty", label: "Is not empty" },
      ] },
      { key: "compare_value", label: "Compare value", type: "text", default: "", placeholder: "e.g. Technology" },
    ],
    defaultConfig: { field_path: "category", operator: "equals", compare_value: "" },
  },
  {
    type: "prompt_template",
    label: "Prompt Template",
    category: "data",
    group: "data",
    description: "Build text from upstream fields using safe {{path}} interpolation. Missing variables fail visibly.",
    icon: "Braces",
    inputs: [{ id: "in", label: "Variables", data: "any" }],
    outputs: [{ id: "out", label: "Rendered text", data: "content" }],
    fields: [{ key: "template", label: "Template", type: "textarea", default: "", required: true, placeholder: "Title: {{title}}\n\n{{text}}", help: "Use dot-separated paths from the incoming data object." }],
    defaultConfig: { template: "" },
  },
  {
    type: "set_variables",
    label: "Set Variables",
    category: "data",
    group: "data",
    description: "Add or replace fields for downstream nodes using a JSON object and safe variable interpolation.",
    icon: "TableProperties",
    inputs: [{ id: "in", label: "Data", data: "any" }],
    outputs: [{ id: "out", label: "Updated data", data: "any" }],
    fields: [{ key: "values_json", label: "Fields (JSON object)", type: "json", default: "{}", required: true, placeholder: "{\"source\": \"{{channel_name}}\"}", help: "Values may be strings, numbers, booleans, arrays, or objects. String values support {{path}}." }],
    defaultConfig: { values_json: "{}" },
  },
  {
    type: "content_summarizer",
    label: "Content Summarizer",
    category: "ai",
    group: "ai",
    description: "Create a concise summary using the configured LLM. Fails explicitly if the provider is unavailable.",
    icon: "AlignLeft",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [{ id: "out", label: "Summary", data: "content" }],
    fields: [
      { key: "max_length", label: "Approx. max words", type: "number", default: 80, help: "1–500 words." },
      { key: "prompt", label: "Additional instructions", type: "textarea", default: "", placeholder: "Optional style, audience, or emphasis" },
    ],
    defaultConfig: { max_length: 80, prompt: "" },
  },
  {
    type: "google_sheets",
    label: "Google Sheets",
    category: "integration",
    group: "integrations",
    description: "Read a range or append rows using a server-configured Google service account; no credentials are stored in the workflow.",
    icon: "Table2",
    inputs: [{ id: "in", label: "Data", data: "any" }],
    outputs: [{ id: "out", label: "Sheet result", data: "any" }],
    fields: [
      { key: "operation", label: "Operation", type: "select", default: "append", options: [{ value: "append", label: "Append rows" }, { value: "read", label: "Read range" }] },
      { key: "spreadsheet_id", label: "Spreadsheet ID", type: "text", default: "", required: true, placeholder: "ID from the spreadsheet URL", help: "Server setup: set GOOGLE_SERVICE_ACCOUNT_JSON, then share this spreadsheet with the service account's client_email." },
      { key: "range", label: "A1 range", type: "text", default: "Sheet1!A:Z", required: true, placeholder: "Posts!A1:D" },
      { key: "values_json", label: "Rows to append (JSON)", type: "json", default: "[[\"{{title}}\",\"{{summary}}\",\"{{text}}\"]]", placeholder: "[[\"{{title}}\",\"{{text}}\"]]", help: "Append mode only. Uses upstream fields; max 1,000 rows / 10,000 cells." },
    ],
    defaultConfig: { operation: "append", spreadsheet_id: "", range: "Sheet1!A:Z", values_json: "[[\"{{title}}\",\"{{summary}}\",\"{{text}}\"]]" },
  },
  // ---------------------------------------------------------- review
  {
    type: "review_queue",
    label: "Review Queue",
    category: "review",
    group: "review",
    description:
      "Sends the content to the existing Inbox for human review. Idempotent — re-running updates the same record.",
    icon: "Inbox",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [{ id: "out", label: "Queued", data: "any" }],
    fields: [],
    defaultConfig: {},
  },
  // ---------------------------------------------------------- outputs
  {
    type: "final_output",
    label: "Final Output",
    category: "output",
    group: "outputs",
    description: "Stores the incoming content as the workflow's execution result.",
    icon: "FileCheck2",
    inputs: [{ id: "in", label: "Content", data: "any" }],
    outputs: [],
    fields: [],
    defaultConfig: {},
  },
];

export const FLOW_NODE_MAP: Record<string, FlowNodeDefinition> = Object.fromEntries(
  FLOW_NODES.map((n) => [n.type, n])
);

/** Merge stored config over the definition defaults. */
export function resolveConfig(type: string, config: Record<string, any> | null | undefined) {
  const def = FLOW_NODE_MAP[type];
  return { ...(def?.defaultConfig || {}), ...(config || {}) };
}
