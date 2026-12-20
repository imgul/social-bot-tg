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
