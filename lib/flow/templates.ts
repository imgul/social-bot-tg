import type { FlowDefinition } from "./validate";
import { FLOW_NODE_MAP } from "./defs";

function node(id: string, type: string, x: number, y: number, config: Record<string, any> = {}) {
  return { id, type, position: { x, y }, config: { ...FLOW_NODE_MAP[type].defaultConfig, ...config } };
}
function edge(source: string, target: string, sourceHandle = "out") {
  return { id: `${source}-${sourceHandle}-${target}`, source, sourceHandle, target, targetHandle: "in" };
}

export type FlowTemplate = { id: string; name: string; description: string; definition: FlowDefinition };

export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "basic-telegram",
    name: "Basic Telegram Processing",
    description: "Telegram → Spam Filter → Categorize → Rewrite → Inbox review.",
    definition: {
      nodes: [
        node("telegram", "telegram_channel_trigger", 0, 140),
        node("filter", "spam_filter", 260, 140),
        node("categorize", "categorize", 520, 140),
        node("rewrite", "rewrite", 780, 140),
        node("review", "review_queue", 1040, 140),
      ],
      edges: [edge("telegram", "filter"), edge("filter", "categorize", "accepted"), edge("categorize", "rewrite"), edge("rewrite", "review")],
      viewport: { x: 0, y: 0, zoom: 0.8 },
    },
  },
  {
    id: "multilingual",
    name: "Multilingual Review Pipeline",
    description: "Filter → Categorize → Translate → Rewrite → Inbox review.",
    definition: {
      nodes: [
        node("telegram", "telegram_channel_trigger", 0, 140),
        node("filter", "spam_filter", 240, 140),
        node("categorize", "categorize", 480, 140),
        node("translate", "translate", 720, 140, { target_language: "en" }),
        node("rewrite", "rewrite", 960, 140),
        node("review", "review_queue", 1200, 140),
      ],
      edges: [edge("telegram", "filter"), edge("filter", "categorize", "accepted"), edge("categorize", "translate"), edge("translate", "rewrite"), edge("rewrite", "review")],
      viewport: { x: 0, y: 0, zoom: 0.7 },
    },
  },
  {
    id: "multi-platform-drafts",
    name: "Multi-Platform Drafts",
    description: "Rewrite → Generate selected platform drafts → Inbox review.",
    definition: {
      nodes: [
        node("telegram", "telegram_channel_trigger", 0, 140),
        node("filter", "spam_filter", 260, 140),
        node("rewrite", "rewrite", 520, 140),
        node("generate", "generate_content", 780, 140),
        node("review", "review_queue", 1040, 140),
      ],
      edges: [edge("telegram", "filter"), edge("filter", "rewrite", "accepted"), edge("rewrite", "generate"), edge("generate", "review")],
      viewport: { x: 0, y: 0, zoom: 0.8 },
    },
  },
  {
    id: "telegram-sheets-archive",
    name: "Telegram → Google Sheets Archive",
    description: "Filter and categorize Telegram posts, then append selected fields to a spreadsheet.",
    definition: {
      nodes: [
        node("telegram", "telegram_channel_trigger", 0, 140),
        node("filter", "spam_filter", 250, 140),
        node("categorize", "categorize", 500, 140),
        node("sheets", "google_sheets", 750, 140, {
          operation: "append",
          spreadsheet_id: "",
          range: "Posts!A:C",
          values_json: "[[\\\"{{channel_name}}\\\",\\\"{{text}}\\\",\\\"{{category}}\\\"]]",
        }),
      ],
      edges: [edge("telegram", "filter"), edge("filter", "categorize", "accepted"), edge("categorize", "sheets")],
      viewport: { x: 0, y: 0, zoom: 0.8 },
    },
  },
  {
    id: "category-switch-formats",
    name: "Category-Based Content Routing",
    description: "Categorize a Telegram post, route two configured category values, format each branch, and merge the result.",
    definition: {
      nodes: [
        node("telegram", "telegram_channel_trigger", 0, 180),
        node("categorize", "categorize", 240, 180),
        node("switch", "switch", 500, 180, { field_path: "category", case_1_value: "", case_2_value: "", case_3_value: "" }),
        node("format_a", "content_formatter", 780, 20, { platform: "linkedin" }),
        node("format_b", "content_formatter", 780, 180, { platform: "x" }),
        node("format_default", "content_formatter", 780, 340, { platform: "blog" }),
        node("merge", "merge", 1060, 180, { strategy: "prefer_first" }),
        node("final", "final_output", 1300, 180),
      ],
      edges: [
        edge("telegram", "categorize"),
        edge("categorize", "switch"),
        edge("switch", "format_a", "case_1"),
        edge("switch", "format_b", "case_2"),
        edge("switch", "format_default", "default"),
        { id: "format-a-merge", source: "format_a", sourceHandle: "out", target: "merge", targetHandle: "a" },
        { id: "format-b-merge", source: "format_b", sourceHandle: "out", target: "merge", targetHandle: "b" },
        { id: "format-default-merge", source: "format_default", sourceHandle: "out", target: "merge", targetHandle: "c" },
        edge("merge", "final"),
      ],
      viewport: { x: 0, y: 0, zoom: 0.65 },
    },
  },
  {
    id: "manual-test",
    name: "Manual Processing Test",
    description: "Try the graph against an existing post without waiting for a Telegram event.",
    definition: {
      nodes: [
        node("manual", "manual_trigger", 0, 140),
        node("filter", "spam_filter", 260, 140),
        node("rewrite", "rewrite", 520, 140),
        node("review", "review_queue", 780, 140),
      ],
      edges: [edge("manual", "filter"), edge("filter", "rewrite", "accepted"), edge("rewrite", "review")],
      viewport: { x: 0, y: 0, zoom: 0.8 },
    },
  },
];
