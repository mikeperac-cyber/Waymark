/**
 * Run the editor AI actions.
 *
 * Thin on purpose: the risk decision, prompts and table validation live in their
 * own modules. What is here is the shape every caller can rely on — either text
 * came back, or a table proposal did, or there is an error to show in place.
 *
 * Two failure modes get explicit handling because they used to be silent:
 * an answer cut off by the output budget, and a sheet larger than one prompt.
 */
import type { Table } from "../types";
import { chat, chatJson, aiSettings, tierModel } from "./client";
import {
  buildBrainstormPrompt,
  buildCellEditPrompt,
  buildTableEditPrompt,
  buildTextEditPrompt,
  tableAsText,
} from "./editor-prompts";
import type {
  EditorSurface,
  ModelTier,
  TableEditMode,
  TextEditMode,
} from "./editor-actions";
import {
  TABLE_MAX_ROWS,
  TABLE_PROMPT_ROWS,
  outputBudget,
  tableOutputBudget,
  tableTier,
  textTier,
} from "./editor-actions";
import { looksTruncated, maskSecrets } from "./editor-context";
import { parseTableProposal, type TableProposal } from "./table-merge";

export type TextRun =
  | { ok: true; text: string; warning?: string }
  | { ok: false; error: string };
export type TableRun =
  | { ok: true; proposal: TableProposal; warning?: string }
  | { ok: false; error: string };

export interface PromptInfo {
  feature: string;
  model: string;
  tier: ModelTier;
  maxTokens: number;
}

/** Models sometimes wrap the answer in a fence even when told not to. */
export function stripFence(text: string): string {
  const trimmed = text.trim();
  const fenced = /^```[a-zA-Z]*\s*\n?([\s\S]*?)\n?```$/.exec(trimmed);
  return (fenced ? fenced[1]! : trimmed).trim();
}

function warningFor(text: string, maxTokens: number): string | null {
  return looksTruncated(text, maxTokens);
}

export async function runTextEdit({
  mode,
  text,
  title,
  kind,
  context,
  voice,
  onDelta,
}: {
  mode: TextEditMode;
  text: string;
  title: string;
  kind: EditorSurface;
  context?: string;
  voice?: string;
  onDelta?: (text: string) => void;
}): Promise<TextRun> {
  const tier = textTier(mode);
  const maxTokens = outputBudget(mode, text.length);
  const result = await chat({
    feature: "write",
    model: tierModel(aiSettings(), tier),
    messages: buildTextEditPrompt({ mode, text, title, kind, ...(context ? { context } : {}), ...(voice ? { voice } : {}) }),
    temperature: mode === "spelling" ? 0.1 : mode === "title" ? 0.3 : 0.5,
    maxTokens,
    ...(onDelta ? { onDelta } : {}),
  });
  if (!result.ok) return { ok: false, error: result.error };
  const cleaned = stripFence(result.text);
  if (!cleaned) return { ok: false, error: "The model returned nothing. Try again." };
  const warning = warningFor(cleaned, maxTokens);
  return { ok: true, text: cleaned, ...(warning ? { warning } : {}) };
}

function columnValues(proposal: TableProposal, columnIndex: number): string[] {
  return proposal.rows.map((row) => row[columnIndex] ?? "");
}

/**
 * Fill one column in row windows.
 *
 * A 180-row sheet used to send only its first 40 rows, so everything below that
 * was quietly left alone. Each window is a complete table for the model, and the
 * answers are stitched back into the original rows in order.
 */
async function fillColumnInWindows({
  table,
  description,
  columnIndex,
}: {
  table: Table;
  description: string;
  columnIndex: number;
}): Promise<TableRun> {
  const values: string[] = [];
  for (let start = 0; start < table.rows.length; start += TABLE_PROMPT_ROWS) {
    const rows = table.rows.slice(start, start + TABLE_PROMPT_ROWS);
    const chunk: Table = { ...table, rows, activeCell: null, selection: null, editing: null };
    const result = await chatJson<{ name?: unknown; headers?: unknown; rows?: unknown }>({
      feature: "write",
      model: tierModel(aiSettings(), "standard"),
      messages: buildTableEditPrompt({
        mode: "fill-column",
        table: chunk,
        description,
        columnIndex,
        maxRows: TABLE_PROMPT_ROWS,
      }),
      temperature: 0.3,
      maxTokens: tableOutputBudget(rows.length, table.headers.length),
    });
    if (!result.ok) return { ok: false, error: result.error };
    const proposal = parseTableProposal(result.value, table.name || "Untitled table");
    if (!proposal) return { ok: false, error: "The model did not return a usable table. Try again." };
    if (proposal.rows.length !== rows.length) {
      return {
        ok: false,
        error: `The model returned ${proposal.rows.length} rows for a window of ${rows.length}. Nothing was applied — try again.`,
      };
    }
    for (const row of proposal.rows) values.push(row[columnIndex] ?? "");
  }
  const rows = table.rows.map((row, index) => {
    const next = [...row];
    while (next.length < table.headers.length) next.push("");
    next[columnIndex] = values[index] ?? next[columnIndex] ?? "";
    return next;
  });
  return { ok: true, proposal: { name: table.name, headers: [...table.headers], rows } };
}

/** Add a column to a long sheet, one row window at a time. */
async function addColumnInWindows({
  table,
  description,
}: {
  table: Table;
  description: string;
}): Promise<TableRun> {
  const values: string[] = [];
  let header = "New column";
  for (let start = 0; start < table.rows.length; start += TABLE_PROMPT_ROWS) {
    const rows = table.rows.slice(start, start + TABLE_PROMPT_ROWS);
    const chunk: Table = { ...table, rows, activeCell: null, selection: null, editing: null };
    const result = await chatJson<{ name?: unknown; headers?: unknown; rows?: unknown }>({
      feature: "write",
      model: tierModel(aiSettings(), "standard"),
      messages: buildTableEditPrompt({
        mode: "add-column",
        table: chunk,
        description,
        maxRows: TABLE_PROMPT_ROWS,
      }),
      temperature: 0.3,
      maxTokens: tableOutputBudget(rows.length, table.headers.length + 1),
    });
    if (!result.ok) return { ok: false, error: result.error };
    const proposal = parseTableProposal(result.value, table.name || "Untitled table");
    if (!proposal) return { ok: false, error: "The model did not return a usable table. Try again." };
    if (proposal.rows.length !== rows.length || proposal.headers.length <= table.headers.length) {
      return { ok: false, error: "The model changed the sheet's shape while adding the column. Nothing was applied." };
    }
    header = proposal.headers[proposal.headers.length - 1] ?? header;
    for (const row of proposal.rows) values.push(row[proposal.headers.length - 1] ?? "");
  }
  const rows = table.rows.map((row, index) => [...row, values[index] ?? ""]);
  return { ok: true, proposal: { name: table.name, headers: [...table.headers, header], rows } };
}

export async function runTableEdit({
  mode,
  table,
  description,
  columnIndex = null,
  onDelta,
  redact = false,
}: {
  mode: Exclude<TableEditMode, "improve-cell">;
  table: Table;
  description?: string;
  columnIndex?: number | null;
  onDelta?: (text: string) => void;
  /** Mask links, emails and long numbers; restored in the returned sheet. */
  redact?: boolean;
}): Promise<TableRun> {
  const tier = tableTier(mode);
  const mask = redact ? maskSecrets(JSON.stringify({ name: table.name, headers: table.headers, rows: table.rows })) : null;
  const maskedTable: Table = mask
    ? (() => {
        const parsed = JSON.parse(mask.text) as { name: string; headers: string[]; rows: string[][] };
        return { ...table, name: parsed.name, headers: parsed.headers, rows: parsed.rows };
      })()
    : table;
  const maskedDescription = mask ? maskSecrets(description ?? "").text : description ?? "";
  const restoreProposal = (proposal: TableProposal): TableProposal =>
    mask
      ? {
          name: mask.restore(proposal.name),
          headers: proposal.headers.map(mask.restore),
          rows: proposal.rows.map((row) => row.map(mask.restore)),
        }
      : proposal;
  table = maskedTable;
  description = maskedDescription;
  if (mode === "fill-column" && columnIndex !== null && table.rows.length > TABLE_PROMPT_ROWS) {
    const result = await fillColumnInWindows({ table, description: description ?? "", columnIndex });
    return result.ok ? { ...result, proposal: restoreProposal(result.proposal) } : result;
  }
  if (mode === "add-column" && table.rows.length > TABLE_PROMPT_ROWS) {
    const result = await addColumnInWindows({ table, description: description ?? "" });
    return result.ok ? { ...result, proposal: restoreProposal(result.proposal) } : result;
  }
  if (mode === "clean-up" && table.rows.length > TABLE_PROMPT_ROWS * 1.5) {
    return {
      ok: false,
      error: `This sheet has ${table.rows.length} rows. Clean up runs on 60 rows at a time; split it, or use Fill a column for row-by-row work.`,
    };
  }

  const sent = Math.min(table.rows.length, TABLE_PROMPT_ROWS);
  const maxTokens = tableOutputBudget(sent, table.headers.length + (mode === "add-column" ? 1 : 0));
  const result = await chatJson<{ name?: unknown; headers?: unknown; rows?: unknown }>({
    feature: "write",
    model: tierModel(aiSettings(), tier),
    messages: buildTableEditPrompt({
      mode,
      table,
      ...(description ? { description } : {}),
      columnIndex,
      maxRows: TABLE_PROMPT_ROWS,
    }),
    temperature: 0.3,
    maxTokens,
    ...(onDelta ? { onDelta } : {}),
  });
  if (!result.ok) return { ok: false, error: result.error };
  const parsedProposal = parseTableProposal(result.value, table.name || "Untitled table");
  if (!parsedProposal) return { ok: false, error: "The model did not return a usable table. Try again." };
  const proposal = restoreProposal(parsedProposal);
  const warning =
    table.rows.length > TABLE_PROMPT_ROWS && (mode === "build" || mode === "clean-up")
      ? `Only the first ${TABLE_PROMPT_ROWS} rows were sent, so the preview may not include the rest.`
      : proposal.rows.length >= TABLE_MAX_ROWS
        ? `The sheet is capped at ${TABLE_MAX_ROWS} rows.`
        : undefined;
  return { ok: true, proposal, ...(warning ? { warning } : {}) };
}

export async function runCellEdit({
  header,
  row,
  value,
  context,
  voice,
  redact = false,
}: {
  header: string;
  row: string[];
  value: string;
  context?: string;
  voice?: string;
  redact?: boolean;
}): Promise<TextRun> {
  const maxTokens = 300;
  const mask = redact ? maskSecrets(value) : null;
  const rowMask = redact ? row.map((cell) => maskSecrets(cell).text) : row;
  const result = await chat({
    feature: "write",
    model: tierModel(aiSettings(), "fast"),
    messages: buildCellEditPrompt({
      header,
      row: rowMask,
      value: mask?.text ?? value,
      ...(context ? { context } : {}),
      ...(voice ? { voice } : {}),
    }),
    temperature: 0.3,
    maxTokens,
  });
  if (!result.ok) return { ok: false, error: result.error };
  const raw = stripFence(result.text).replace(/^["']|["']$/g, "");
  const cleaned = mask ? mask.restore(raw) : raw;
  if (!cleaned) return { ok: false, error: "The model returned nothing. Try again." };
  return { ok: true, text: cleaned };
}

export async function runBrainstorm({
  kind,
  title,
  text,
  table,
  history,
  question,
  onDelta,
  selection,
  context,
  voice,
}: {
  kind: EditorSurface | "table";
  title: string;
  text: string;
  table?: Table | null;
  history: { role: "user" | "assistant"; content: string }[];
  question: string;
  onDelta?: (text: string) => void;
  selection?: string;
  context?: string;
  voice?: string;
}): Promise<TextRun> {
  const result = await chat({
    feature: "write",
    model: tierModel(aiSettings(), "deep"),
    messages: buildBrainstormPrompt({
      kind,
      title,
      text,
      ...(table ? { table } : {}),
      history,
      question,
      ...(selection ? { selection } : {}),
      ...(context ? { context } : {}),
      ...(voice ? { voice } : {}),
    }),
    temperature: 0.6,
    maxTokens: 900,
    ...(onDelta ? { onDelta } : {}),
  });
  if (!result.ok) return { ok: false, error: result.error };
  const cleaned = stripFence(result.text);
  if (!cleaned) return { ok: false, error: "The model returned nothing. Try again." };
  const warning = warningFor(cleaned, 900);
  return { ok: true, text: cleaned, ...(warning ? { warning } : {}) };
}

/** Exposed for the payload inspector: exactly what the next call would send. */
export function previewTextPrompt(args: {
  mode: TextEditMode;
  text: string;
  title: string;
  kind: EditorSurface;
  context?: string;
  voice?: string;
}): string {
  return buildTextEditPrompt(args)
    .map((message) => `[${message.role}]\n${message.content}`)
    .join("\n\n");
}

/** Table prompt preview, used by the sheet payload inspector. */
export function previewTablePrompt(table: Table, mode: Exclude<TableEditMode, "improve-cell">, description: string): string {
  return buildTableEditPrompt({ mode, table, description, maxRows: TABLE_PROMPT_ROWS })
    .map((message) => `[${message.role}]\n${message.content}`)
    .join("\n\n");
}

export { tableAsText };
