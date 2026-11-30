/**
 * What the AI can do inside the editors, and how risky each action is.
 *
 * The rule lives here rather than in the components: a change that can only
 * touch a selection or a single cell applies in place (with undo); anything that
 * rewrites or restructures the whole canvas must be shown for confirmation
 * first. Keeping it in one pure module is what stops the dialogs drifting apart
 * on that policy.
 *
 * This module also owns the token budget and the model tier for each action, so
 * a spellcheck never runs on the expensive model and a long rewrite never gets
 * cut off by a budget meant for one sentence.
 */

export type EditorKind = "note" | "doc";

/** Every editor surface that can host the writing menu. */
export type EditorSurface =
  | "note"
  | "doc"
  | "journal"
  | "task"
  | "link"
  | "tool"
  | "reminder";

export type TextEditMode =
  | "improve"
  | "shorten"
  | "expand"
  | "direct"
  | "warm"
  | "formal"
  | "spelling"
  | "continue"
  | "outline"
  /** Write a short title from the body. */
  | "title"
  /** Draft the body of a task (or other record) from its title. */
  | "details";

export interface TextEditAction {
  id: TextEditMode;
  label: string;
  group: "Rewrite" | "Length" | "Tone" | "Structure";
  hint: string;
}

export const TEXT_EDIT_ACTIONS: TextEditAction[] = [
  { id: "improve", label: "Improve writing", group: "Rewrite", hint: "Fix grammar and flow, keep the voice" },
  { id: "spelling", label: "Fix spelling & grammar", group: "Rewrite", hint: "Corrections only, no rewording" },
  { id: "shorten", label: "Shorten", group: "Length", hint: "About a third shorter, same facts" },
  { id: "expand", label: "Expand", group: "Length", hint: "Add substance, no padding" },
  { id: "direct", label: "More direct", group: "Tone", hint: "Shorter sentences, plainer words" },
  { id: "warm", label: "Warmer", group: "Tone", hint: "Friendlier, still professional" },
  { id: "formal", label: "More formal", group: "Tone", hint: "Professional register" },
  { id: "continue", label: "Continue writing", group: "Structure", hint: "1–3 paragraphs that follow on" },
  { id: "outline", label: "Turn into an outline", group: "Structure", hint: "Headings and bullets from the prose" },
];

/** Extra verbs that only make sense on a specific surface. */
export const TITLE_ACTION: TextEditAction = {
  id: "title",
  label: "Suggest a title",
  group: "Structure",
  hint: "A short name for this text",
};

export const DETAILS_ACTION: TextEditAction = {
  id: "details",
  label: "Draft the details",
  group: "Structure",
  hint: "Concrete notes from the title",
};

export type TableEditMode = "build" | "add-column" | "fill-column" | "clean-up" | "improve-cell";

export interface TableEditAction {
  id: TableEditMode;
  label: string;
  hint: string;
  /** The action needs a typed description before it can run. */
  needsDescription: boolean;
  /** False means the result applies to the grid in place. */
  preview: boolean;
}

export const TABLE_EDIT_ACTIONS: TableEditAction[] = [
  { id: "build", label: "Build the sheet", hint: "A header row and rows from a description", needsDescription: true, preview: true },
  { id: "add-column", label: "Add a column", hint: "Generate values from the other columns", needsDescription: true, preview: true },
  { id: "fill-column", label: "Fill a column", hint: "Regenerate one column from each row", needsDescription: false, preview: true },
  { id: "clean-up", label: "Clean up", hint: "Trim cells, normalise headers, drop duplicate rows", needsDescription: false, preview: true },
  { id: "improve-cell", label: "Improve this cell", hint: "Rewrite the selected cell in place", needsDescription: false, preview: false },
];

/** A selection at or under this length applies without a confirmation step. */
export const INLINE_SELECTION_LIMIT = 1500;

/** Hard cap on how much text is sent to a provider from an editor. */
export const MAX_EDITOR_CHARS = 12_000;

/** Rows sent in one table prompt. Sheets longer than this are windowed. */
export const TABLE_PROMPT_ROWS = 40;

/** Hard cap on a sheet the grid accepts back from a model. */
export const TABLE_MAX_ROWS = 200;

/** Ceiling on any single editor response, whatever the input. */
export const MAX_OUTPUT_TOKENS = 4096;

export type ModelTier = "fast" | "standard" | "deep";

/**
 * Cheap, deterministic work goes to the fast model; open-ended generation gets
 * the strong one. The choice is by action, not by surface, so "Fix spelling" in
 * a long document does not spend a deep-model call.
 */
export function textTier(mode: TextEditMode): ModelTier {
  if (mode === "spelling" || mode === "title") return "fast";
  if (mode === "expand" || mode === "outline" || mode === "details") return "deep";
  return "standard";
}

export function tableTier(mode: TableEditMode): ModelTier {
  return mode === "clean-up" || mode === "improve-cell" ? "fast" : "standard";
}

export function textEditRisk(selectionLength: number): "inline" | "preview" {
  return selectionLength > 0 && selectionLength <= INLINE_SELECTION_LIMIT ? "inline" : "preview";
}

/** Trim provider input to the cap and say whether anything was dropped. */
export function clampEditorText(text: string): { text: string; truncated: boolean } {
  if (text.length <= MAX_EDITOR_CHARS) return { text, truncated: false };
  return { text: text.slice(0, MAX_EDITOR_CHARS), truncated: true };
}

/**
 * Output budget for a text action, scaled to the input.
 *
 * ~4 characters per token, plus room for the answer to grow. "Expand" needs
 * more output than it receives, "spellcheck" needs barely any, and no action is
 * allowed to exceed MAX_OUTPUT_TOKENS. A budget that is too small is a silent
 * failure: the model stops mid-word and the result looks broken.
 */
export function outputBudget(mode: TextEditMode, inputChars: number): number {
  const inputTokens = Math.ceil(Math.max(0, inputChars) / 4);
  if (mode === "spelling" || mode === "title") {
    return Math.min(800, Math.max(200, Math.ceil(inputTokens * 1.15) + 120));
  }
  if (mode === "continue") return 1200;
  if (mode === "expand" || mode === "outline" || mode === "details") {
    return Math.min(MAX_OUTPUT_TOKENS, Math.max(700, Math.ceil(inputTokens * 1.6) + 300));
  }
  return Math.min(MAX_OUTPUT_TOKENS, Math.max(500, Math.ceil(inputTokens * 1.25) + 220));
}

/** Output budget for a whole-sheet answer, scaled to the cells involved. */
export function tableOutputBudget(rows: number, columns: number): number {
  const cells = Math.max(1, rows) * Math.max(1, columns);
  return Math.min(MAX_OUTPUT_TOKENS, Math.max(800, cells * 18 + 400));
}
