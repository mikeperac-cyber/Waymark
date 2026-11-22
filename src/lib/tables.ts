import type { Table } from "./types";
import { uid } from "./id";

/** Create a blank table with `columns` columns (and optional empty rows). */
export function emptyTable(name: string, columns: number, rows = 0): Table {
  const cols = Math.max(1, Math.min(50, Math.floor(columns)));
  const rowCount = Math.max(0, Math.floor(rows));
  return {
    id: uid(),
    name: name.trim() || "Untitled table",
    headers: Array.from({ length: cols }, (_, i) => `Column ${i + 1}`),
    rows: Array.from({ length: rowCount }, () => Array.from({ length: cols }, () => "")),
    activeCell: null,
    selection: null,
    editing: null,
  };
}

/** Append a column (and extend every existing row). */
export function addColumn(t: Table): Table {
  return {
    ...t,
    headers: [...t.headers, `Column ${t.headers.length + 1}`],
    rows: t.rows.map((r) => [...r, ""]),
  };
}

/** Append an empty row sized to the current header count. */
export function addRow(t: Table): Table {
  return {
    ...t,
    rows: [...t.rows, Array.from({ length: t.headers.length }, () => "")],
  };
}

/** Set a single cell value (ignores out-of-range indices). */
export function setCell(t: Table, row: number, col: number, value: string): Table {
  if (row < 0 || row >= t.rows.length || col < 0 || col >= t.headers.length) return t;
  const rows = t.rows.map((r, ri) => (ri === row ? r.map((c, ci) => (ci === col ? value : c)) : r));
  return { ...t, rows };
}

/** Rename a column header (ignores out-of-range index). */
export function setHeader(t: Table, col: number, value: string): Table {
  if (col < 0 || col >= t.headers.length) return t;
  return { ...t, headers: t.headers.map((h, i) => (i === col ? value : h)) };
}

/** Remove a column, keeping at least one column. */
export function removeColumn(t: Table, col: number): Table {
  if (t.headers.length <= 1 || col < 0 || col >= t.headers.length) return t;
  return {
    ...t,
    headers: t.headers.filter((_, i) => i !== col),
    rows: t.rows.map((r) => r.filter((_, i) => i !== col)),
  };
}

/** Remove a row by index (ignores out-of-range index). */
export function removeRow(t: Table, row: number): Table {
  if (row < 0 || row >= t.rows.length) return t;
  return { ...t, rows: t.rows.filter((_, i) => i !== row) };
}

function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Serialize the table as comma-separated values with Windows-friendly line breaks. */
export function tableToCsv(t: Table): string {
  return [t.headers, ...t.rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
