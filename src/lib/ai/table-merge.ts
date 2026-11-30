/**
 * Turn a model's table JSON into a valid `Table`, and merge it into the sheet
 * the person is actually editing. A model can return ragged rows, extra columns
 * or a wall of rows; none of that is allowed to reach the grid, because the grid
 * assumes every row is the header width.
 */
import type { Table } from "../types";

export interface TableProposal {
  name: string;
  headers: string[];
  rows: string[][];
}

const MAX_HEADERS = 12;
const MAX_ROWS = 200;
const MAX_CELL_CHARS = 500;

function asCell(value: unknown): string {
  if (typeof value === "string") return value.slice(0, MAX_CELL_CHARS);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    try {
      return JSON.stringify(value).slice(0, MAX_CELL_CHARS);
    } catch {
      return "";
    }
  }
  return "";
}

/** Validate whatever the model sent. Returns null when there is no usable table. */
export function parseTableProposal(raw: unknown, fallbackName: string): TableProposal | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const rawHeaders = Array.isArray(record["headers"]) ? (record["headers"] as unknown[]) : [];
  const headers = rawHeaders
    .slice(0, MAX_HEADERS)
    .map((h, i) => asCell(h).trim() || `Column ${i + 1}`);
  if (!headers.length) return null;

  const rawRows = Array.isArray(record["rows"]) ? (record["rows"] as unknown[]) : [];
  const rows = rawRows
    .slice(0, MAX_ROWS)
    .map((row) => {
      const cells = Array.isArray(row) ? row : [];
      const out = headers.map((_, c) => asCell(cells[c]));
      return out;
    })
    .filter((row) => row.some((cell) => cell.trim()));

  const name = asCell(record["name"]).trim() || fallbackName;
  return { name, headers, rows };
}

/** Map proposal columns onto the base header order when the names line up. */
function alignRows(base: Table, proposal: TableProposal): string[][] {
  const baseNames = base.headers.map((h) => h.trim().toLowerCase());
  const proposalNames = proposal.headers.map((h) => h.trim().toLowerCase());
  const matches = baseNames.every((name, index) => proposalNames[index] === name);
  if (matches) return proposal.rows.map((row) => base.headers.map((_, c) => row[c] ?? ""));
  // Names differ (or an added column shifted them): match by name where possible.
  const indexByName = new Map(proposalNames.map((name, index) => [name, index]));
  return proposal.rows.map((row) =>
    baseNames.map((name, baseIndex) => {
      const source = indexByName.has(name) ? indexByName.get(name)! : baseIndex;
      return row[source] ?? "";
    }),
  );
}

export function mergeTableProposal(
  base: Table,
  proposal: TableProposal,
  mode: "append" | "replace",
): Table {
  if (mode === "replace") {
    return {
      ...base,
      name: proposal.name || base.name,
      headers: proposal.headers,
      rows: proposal.rows.length ? proposal.rows : base.rows,
      activeCell: null,
      selection: null,
      editing: null,
    };
  }
  const added = alignRows(base, proposal);
  return {
    ...base,
    name: proposal.name || base.name,
    rows: [...base.rows, ...added].slice(0, MAX_ROWS),
  };
}

/** Which row and column indices exist in `next` but not in `base`. */
export function newCells(base: Table, next: Table): { rows: number[]; columns: number[] } {
  const rows: number[] = [];
  const columns: number[] = [];
  for (let r = base.rows.length; r < next.rows.length; r++) rows.push(r);
  for (let c = base.headers.length; c < next.headers.length; c++) columns.push(c);
  return { rows, columns };
}
