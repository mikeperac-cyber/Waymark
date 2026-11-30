import { useRef, useState } from "react";
import { Download, Plus, X } from "lucide-react";
import type { Table } from "@/lib/types";
import {
  addColumn,
  addRow,
  evaluateFormula,
  parseCsv,
  removeColumn,
  removeRow,
  setCell,
  setHeader,
  sortTable,
  tableToCsv,
} from "@/lib/tables";
import { bridge } from "@/lib/platform";
import { cn } from "@/lib/utils";

const cellCls =
  "h-8 w-full min-w-24 border-b border-r border-border bg-transparent px-2 text-sm outline-none focus:bg-accent/40 focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const headCls =
  "h-9 w-full min-w-24 border-b border-r border-border bg-muted/50 px-2 text-left text-xs font-semibold text-foreground outline-none focus:bg-accent/40 focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const toolBtn =
  "flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Column index -> spreadsheet letter (0 -> A, 26 -> AA). */
function columnLetter(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || "A";
}

function safeFileName(name: string): string {
  return name.replace(/[<>:"\/\\|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/, "").trim() || "table";
}

/** Editable spreadsheet-like grid. Fully controlled by the parent doc state. */
export function TableEditor({
  value,
  onChange,
  fill,
  onSelectCell,
}: {
  value: Table;
  onChange: (next: Table) => void;
  /** Stretch the grid to the remaining height of its container (dialog fill mode). */
  fill?: boolean;
  /** Reports the focused cell so AI actions can target it. */
  onSelectCell?: (cell: { r: number; c: number } | null) => void;
}) {
  const [exportMsg, setExportMsg] = useState("");
  const [sortCol, setSortCol] = useState(0);
  const [sortAsc, setSortAsc] = useState(true);
  const [focus, setFocus] = useState<{ r: number; c: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Header edits or deletions can leave the remembered cell pointing at nothing.
  const active = focus && value.rows[focus.r]?.[focus.c] !== undefined ? focus : null;
  const activeValue = active ? (value.rows[active.r]?.[active.c] ?? "") : "";

  const exportCsv = async () => {
    const csv = tableToCsv(value);
    const b = bridge();
    if (b?.saveTextFile) {
      try {
        const result = await b.saveTextFile(`${safeFileName(value.name)}.csv`, csv, [
          { name: "CSV", extensions: ["csv"] },
        ]);
        if (result !== "cancelled") {
          setExportMsg(result === "saved" ? "CSV saved." : "Could not save CSV.");
          setTimeout(() => setExportMsg(""), 2500);
        }
      } catch {
        setExportMsg("Could not save CSV.");
        setTimeout(() => setExportMsg(""), 2500);
      }
      return;
    }
    // Browser fallback: trigger a download.
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeFileName(value.name)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const moveFocus = (r: number, c: number) => {
    const next = rootRef.current?.querySelector<HTMLInputElement>(`[data-cell="${r}:${c}"]`);
    next?.focus();
  };

  return (
    <div
      ref={rootRef}
      className={cn("flex flex-col overflow-hidden rounded-xl border border-border", fill && "min-h-0 flex-1")}
    >
      {fill && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border bg-muted/30 px-2 py-1">
          <span
            className="w-11 shrink-0 rounded border border-border bg-background px-1 py-0.5 text-center font-mono text-[11px] text-muted-foreground"
            aria-label="Selected cell"
          >
            {active ? `${columnLetter(active.c)}${active.r + 1}` : "—"}
          </span>
          <input
            className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-0.5 font-mono text-xs outline-none placeholder:text-muted-foreground/60 focus:border-primary disabled:opacity-60"
            value={activeValue}
            disabled={!active}
            placeholder="Select a cell to edit its value here — formulas like =SUM(A1:A3) work"
            aria-label="Selected cell value"
            onChange={(e) => active && onChange(setCell(value, active.r, active.c, e.target.value))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && active && active.r + 1 < value.rows.length) {
                e.preventDefault();
                moveFocus(active.r + 1, active.c);
              }
            }}
          />
        </div>
      )}
      <div className={cn("overflow-auto", fill && "min-h-0 flex-1")}>
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="w-8 border-b border-r border-border bg-muted/50" />
              {value.headers.map((_, c) => (
                <th key={c} className="border-b border-r border-border bg-muted/30 p-0">
                  <div className="flex h-6 items-center justify-center gap-1 px-1">
                    <span
                      className={cn(
                        "font-mono text-[10px]",
                        active?.c === c ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {columnLetter(c)}
                    </span>
                    {value.headers.length > 1 && (
                      <button
                        type="button"
                        className="text-muted-foreground/70 hover:text-destructive"
                        title={`Delete column ${columnLetter(c)}`}
                        aria-label={`Delete column ${columnLetter(c)}`}
                        onClick={() => {
                          onChange(removeColumn(value, c));
                          setFocus(null);
                          onSelectCell?.(null);
                        }}
                      >
                        <X size={10} />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="w-8 border-b border-border bg-muted/50" aria-label="actions" />
            </tr>
            <tr>
              <th className="w-8 border-b border-r border-border bg-muted/50 text-center text-xs text-muted-foreground">
                #
              </th>
              {value.headers.map((h, c) => (
                <th key={c} className="p-0">
                  <input
                    className={headCls}
                    value={h}
                    aria-label={`Column ${columnLetter(c)} name`}
                    onChange={(e) => onChange(setHeader(value, c, e.target.value))}
                  />
                </th>
              ))}
              <th className="w-8 border-b border-border bg-muted/50" aria-label="actions" />
            </tr>
          </thead>
          <tbody>
            {value.rows.map((row, r) => (
              <tr key={r}>
                <td
                  className={cn(
                    "w-8 border-b border-r border-border bg-muted/30 text-center text-xs",
                    active?.r === r ? "font-semibold text-foreground" : "text-muted-foreground",
                  )}
                >
                  {r + 1}
                </td>
                {row.map((cell, c) => (
                  <td key={c} className="p-0">
                    <input
                      data-cell={`${r}:${c}`}
                      className={cellCls}
                      value={cell}
                      title={cell.startsWith("=") ? evaluateFormula(value, cell) : undefined}
                      aria-label={`Row ${r + 1}, ${value.headers[c] || `column ${c + 1}`}`}
                      onFocus={() => {
                        setFocus({ r, c });
                        onSelectCell?.({ r, c });
                      }}
                      onChange={(e) => onChange(setCell(value, r, c, e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && r + 1 < value.rows.length) {
                          e.preventDefault();
                          moveFocus(r + 1, c);
                        }
                      }}
                    />
                  </td>
                ))}
                <td className="border-b border-border text-center">
                  <button
                    type="button"
                    title="Delete row"
                    aria-label={`Delete row ${r + 1}`}
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => {
                      onChange(removeRow(value, r));
                      setFocus(null);
                      onSelectCell?.(null);
                    }}
                  >
                    <X size={13} />
                  </button>
                </td>
              </tr>
            ))}
            {value.rows.length === 0 && (
              <tr>
                <td
                  colSpan={value.headers.length + 2}
                  className="border-b border-border px-3 py-6 text-center text-xs text-muted-foreground"
                >
                  No rows yet — add one below.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border p-2">
        <button className={toolBtn} onClick={() => onChange(addRow(value))}>
          <Plus size={12} /> Row
        </button>
        <button className={toolBtn} onClick={() => onChange(addColumn(value))}>
          <Plus size={12} /> Column
        </button>
        {value.headers.length > 1 && (
          <button
            className={cn(toolBtn, "text-muted-foreground")}
            onClick={() => {
              onChange(removeColumn(value, value.headers.length - 1));
              setFocus(null);
            }}
          >
            <X size={12} /> Last column
          </button>
        )}
        <button
          className={cn(toolBtn, "ml-auto")}
          onClick={exportCsv}
          title="Export as CSV"
        >
          <Download size={12} /> CSV
        </button>
        <button
          className={toolBtn}
          onClick={() => onChange(sortTable(value, sortCol, sortAsc))}
          title="Sort rows"
        >
          Sort
        </button>
        <select
          className="rounded-md border border-border px-1 py-1 text-xs"
          value={sortCol}
          onChange={(e) => setSortCol(Number(e.target.value))}
        >
          {value.headers.map((h, i) => (
            <option key={i} value={i}>
              {h || `Col ${i + 1}`}
            </option>
          ))}
        </select>
        <button type="button" className="rounded-md border border-border px-1 py-1 text-xs" onClick={() => setSortAsc((v) => !v)}>
          {sortAsc ? "↑" : "↓"}
        </button>
        <label className={cn(toolBtn, "cursor-pointer")}>
          Import CSV
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              const parsed = parseCsv(text);
              if (!parsed.headers.length) return;
              onChange({ ...value, headers: parsed.headers, rows: parsed.rows.length ? parsed.rows : [[]] });
              setFocus(null);
              e.target.value = "";
            }}
          />
        </label>
        {exportMsg && <span className="text-xs text-muted-foreground">{exportMsg}</span>}
      </div>
    </div>
  );
}
