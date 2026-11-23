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

/** Column letter -> index (A=0). */
function colIndex(letter: string): number {
  let n = 0;
  for (const ch of letter.toUpperCase()) {
    if (ch < "A" || ch > "Z") return -1;
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

function parseCellRef(ref: string, table: Table): { r: number; c: number } | null {
  const m = ref.trim().match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  const c = colIndex(m[1]!);
  const r = Number(m[2]) - 1;
  if (c < 0 || r < 0 || r >= table.rows.length || c >= table.headers.length) return null;
  return { r, c };
}

function expandRange(part: string, table: Table): { r: number; c: number }[] {
  const trimmed = part.trim();
  if (trimmed.includes(":")) {
    const [a, b] = trimmed.split(":");
    const start = parseCellRef(a!, table);
    const end = parseCellRef(b!, table);
    if (!start || !end) return [];
    const out: { r: number; c: number }[] = [];
    const r0 = Math.min(start.r, end.r);
    const r1 = Math.max(start.r, end.r);
    const c0 = Math.min(start.c, end.c);
    const c1 = Math.max(start.c, end.c);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ r, c });
    return out;
  }
  const cell = parseCellRef(trimmed, table);
  return cell ? [cell] : [];
}

function numericValue(v: string): number | null {
  const n = Number(v.trim());
  return Number.isFinite(n) ? n : null;
}

/** Evaluate a simple formula cell. Supports =SUM, =AVG, =COUNT, =MIN, =MAX and =PRODUCT over ranges/cells. */
export function evaluateFormula(table: Table, value: string): string {
  const m = value.trim().match(/^=(SUM|AVG|COUNT|MIN|MAX|PRODUCT)\s*\(([^)]+)\)$/i);
  if (!m) return value;
  const fn = m[1]!.toUpperCase();
  const parts = m[2]!.split(",");
  const refs: { r: number; c: number }[] = [];
  for (const p of parts) refs.push(...expandRange(p, table));
  const nums = refs.map(({ r, c }) => numericValue(table.rows[r]?.[c] ?? "")).filter((n): n is number => n !== null);
  switch (fn) {
    case "SUM":
      return String(nums.reduce((a, b) => a + b, 0));
    case "AVG":
      return nums.length ? String(nums.reduce((a, b) => a + b, 0) / nums.length) : "0";
    case "COUNT":
      return String(nums.length);
    case "MIN":
      return nums.length ? String(Math.min(...nums)) : "0";
    case "MAX":
      return nums.length ? String(Math.max(...nums)) : "0";
    case "PRODUCT":
      return String(nums.reduce((a, b) => a * b, 1));
    default:
      return value;
  }
}

/** Sort table rows by a column. */
export function sortTable(table: Table, col: number, asc = true): Table {
  if (col < 0 || col >= table.headers.length) return table;
  const rows = [...table.rows].sort((a, b) => {
    const av = a[col] ?? "";
    const bv = b[col] ?? "";
    const an = numericValue(av);
    const bn = numericValue(bv);
    let cmp = 0;
    if (an !== null && bn !== null) cmp = an - bn;
    else cmp = String(av).localeCompare(String(bv));
    return asc ? cmp : -cmp;
  });
  return { ...table, rows };
}

/** Parse CSV text into headers + rows. */
export function parseCsv(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return { headers: [], rows: [] };
  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cur += ch;
      } else {
        if (ch === '"') inQuotes = true;
        else if (ch === ",") { out.push(cur); cur = ""; }
        else cur += ch;
      }
    }
    out.push(cur);
    return out;
  };
  const headers = parseLine(lines[0]!);
  const rows = lines.slice(1).map((l) => {
    const cells = parseLine(l);
    while (cells.length < headers.length) cells.push("");
    return cells.slice(0, headers.length);
  });
  return { headers, rows };
}

/** Serialize the table as comma-separated values with Windows-friendly line breaks. */
export function tableToCsv(t: Table): string {
  return [t.headers, ...t.rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}
