/**
 * The ten premium AI features Waymark ships.
 *
 * The catalogue is shared by the AI Studio page, the command palette and the
 * dashboard so a feature can never exist in one surface and be missing from the
 * others. Each entry is an *outcome* ("a task becomes a plan"), not a prompt.
 */
import type { ItemType } from "../types";
export type AIFeatureId =
  | "copilot"
  | "capture"
  | "enrich"
  | "breakdown"
  | "verdict"
  | "digest"
  | "related"
  | "reflect"
  | "plan"
  | "write";

export interface AIFeature {
  id: AIFeatureId;
  title: string;
  /** Short verb phrase shown on the feature card. */
  tagline: string;
  /** What the feature actually produces, in one sentence. */
  description: string;
  /** Short label for the badge row. */
  outcome: string;
}

export const AI_FEATURES: AIFeature[] = [
  {
    id: "copilot",
    title: "Workspace Copilot",
    tagline: "Ask your workspace anything",
    description:
      "A chat that already knows your open tasks, links, notes and deadlines, so answers are about your work instead of generic advice.",
    outcome: "Answers with context",
  },
  {
    id: "capture",
    title: "Smart Capture",
    tagline: "One sentence in, a real item out",
    description:
      "Turn a messy thought into a task, note or link with tags, priority and due date filled in — then save it in one click.",
    outcome: "Structured items",
  },
  {
    id: "enrich",
    title: "Summarize & Tag",
    tagline: "Every link earns its keep",
    description:
      "Write the description you never wrote and add consistent tags to any link, tool, note or document.",
    outcome: "Cleaner library",
  },
  {
    id: "breakdown",
    title: "Task Breakdown",
    tagline: "Stop staring at a vague task",
    description:
      "Split any task into ordered, concrete subtasks that appear directly under it in your task list.",
    outcome: "Actionable subtasks",
  },
  {
    id: "verdict",
    title: "Tool Verdict",
    tagline: "Pick between two tools, with reasons",
    description:
      "Compare two tools in your library against the criteria that matter to you and get a recommendation you can save.",
    outcome: "Decisions, not tabs",
  },
  {
    id: "digest",
    title: "Weekly Digest",
    tagline: "The story behind the numbers",
    description:
      "Turn a week of completions, overdue items and captures into a short narrative with wins, risks and next actions.",
    outcome: "Review in minutes",
  },
  {
    id: "related",
    title: "Related Items",
    tagline: "Find the thread you forgot",
    description:
      "Pick anything and get the notes, links and tasks in your workspace that actually connect to it — with the reason for each.",
    outcome: "Connections surfaced",
  },
  {
    id: "reflect",
    title: "Journal Reflection",
    tagline: "Patterns across your entries",
    description:
      "Read the last weeks of journal entries together and get an honest reflection plus questions worth sitting with.",
    outcome: "Deeper self-review",
  },
  {
    id: "plan",
    title: "Plan My Day",
    tagline: "A realistic day, timeboxed",
    description:
      "Feed your open tasks and working hours in, get an ordered plan that respects priorities, deadlines and breaks.",
    outcome: "A day that fits",
  },
  {
    id: "write",
    title: "Writing Studio",
    tagline: "Rewrite without leaving the app",
    description:
      "Summarize, tighten, expand or change the tone of any text, then keep the result as a note without copying it anywhere.",
    outcome: "Better drafts",
  },
];

export function featureById(id: AIFeatureId): AIFeature {
  return AI_FEATURES.find((f) => f.id === id) ?? AI_FEATURES[0]!;
}

/**
 * Inline entry points. A feature that only exists on its own page is a demo;
 * these put the same outcomes on the item the user is already looking at.
 */
export interface AIInlineAction {
  id: AIFeatureId;
  label: string;
  itemTypes: ItemType[];
}

export const AI_INLINE_ACTIONS: AIInlineAction[] = [
  { id: "enrich", label: "Summarize & tag", itemTypes: ["link", "tool", "note", "doc"] },
  { id: "breakdown", label: "Break into subtasks", itemTypes: ["task"] },
  { id: "related", label: "Find connections", itemTypes: ["link", "tool", "task", "note", "doc"] },
  { id: "write", label: "Rewrite the text", itemTypes: ["note", "doc"] },
];

export function inlineActionsFor(type: ItemType): AIInlineAction[] {
  return AI_INLINE_ACTIONS.filter((action) => action.itemTypes.includes(type));
}

/** Verbs offered by the command palette (Ctrl+K). */
export const AI_PALETTE_VERBS: { id: AIFeatureId; label: string; hint: string }[] = AI_FEATURES.map((f) => ({
  id: f.id,
  label: `AI: ${f.title}`,
  hint: f.tagline,
}));
