import { useState } from "react";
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

const cellCls =
  "h-8 w-full min-w-24 border-b border-r border-border bg-transparent px-2 text-sm outline-none focus:bg-accent/40 focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const headCls =
  "h-9 w-full min-w-24 border-b border-r border-border bg-muted/50 px-2 text-left text-xs font-semibold text-foreground outline-none focus:bg-accent/40 focus-visible:relative focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

function safeFileName(name: string): string {
  return name.replace(/[<>:"\/\\|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/, "").trim() || "table";
}

/** Editable spreadsheet-like grid. Fully controlled by the parent doc state. */
export function TableEditor({
  value,
  onChange,
}: {
  value: Table;
  onChange: (next: Table) => void;
}) {
  const [exportMsg, setExportMsg] = useState("");
  const [sortCol, setSortCol] = useState(0);
  const [sortAsc, setSortAsc] = useState(true);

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

  return (
    <div className="rounded-xl border border-border">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className="w-8 border-b border-r border-border bg-muted/50 text-center text-xs text-muted-foreground">
                #
              </th>
              {value.headers.map((h, c) => (
                <th key={c} className="p-0">
                  <input
                    className={headCls}
                    value={h}
                    aria-label={`Column ${c + 1} name`}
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
                <td className="border-b border-r border-border bg-muted/30 text-center text-xs text-muted-foreground">
                  {r + 1}
                </td>
                {row.map((cell, c) => (
                  <td key={c} className="p-0">
                    <input
                      className={cellCls}
                      value={cell}
                      title={cell.startsWith("=") ? evaluateFormula(value, cell) : undefined}
                      aria-label={`Row ${r + 1}, ${value.headers[c] || `column ${c + 1}`}`}
                      onChange={(e) => onChange(setCell(value, r, c, e.target.value))}
                    />
                  </td>
                ))}
                <td className="border-b border-border text-center">
                  <button
                    title="Delete row"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => onChange(removeRow(value, r))}
                  >
                    <X size={13} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border p-2">
        <button
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
          onClick={() => onChange(addRow(value))}
        >
          <Plus size={12} /> Row
        </button>
        <button
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
          onClick={() => onChange(addColumn(value))}
        >
          <Plus size={12} /> Column
        </button>
        {value.headers.length > 1 && (
          <button
            className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-muted-foreground hover:bg-muted"
            onClick={() => onChange(removeColumn(value, value.headers.length - 1))}
          >
            <X size={12} /> Last column
          </button>
        )}
        <button
          className="ml-auto flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
          onClick={exportCsv}
          title="Export as CSV"
        >
          <Download size={12} /> CSV
        </button>
        <button
          className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
          onClick={() => onChange(sortTable(value, sortCol, sortAsc))}
          title="Sort rows"
        >
          Sort
        </button>
        <select className="rounded-md border border-border px-1 py-1 text-xs" value={sortCol} onChange={(e) => setSortCol(Number(e.target.value))}>
          {value.headers.map((h, i) => <option key={i} value={i}>{h || `Col ${i + 1}`}</option>)}
        </select>
        <button className="rounded-md border border-border px-1 py-1 text-xs" onClick={() => setSortAsc((v) => !v)}>{sortAsc ? "↑" : "↓"}</button>
        <label className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted cursor-pointer">
          Import CSV
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            const parsed = parseCsv(text);
            if (!parsed.headers.length) return;
            onChange({ ...value, headers: parsed.headers, rows: parsed.rows.length ? parsed.rows : [[]] });
            e.target.value = "";
          }} />
        </label>
        {exportMsg && <span className="text-xs text-muted-foreground">{exportMsg}</span>}
      </div>
    </div>
  );
}
