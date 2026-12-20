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
    | "prompt";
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
