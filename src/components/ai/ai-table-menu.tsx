import { useState } from "react";
import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { bridge } from "@/lib/platform";
import type { Table } from "@/lib/types";
import { setCell } from "@/lib/tables";
import {
  TABLE_EDIT_ACTIONS,
  type TableEditMode,
} from "@/lib/ai/editor-actions";
import { previewTablePrompt, runCellEdit, runTableEdit } from "@/lib/ai/editor";
import { buildEditorContext, redactText, voiceBrief } from "@/lib/ai/editor-context";
import type { TableProposal } from "@/lib/ai/table-merge";
import { TableProposalDialog } from "./ai-proposals";
import { aiTriggerCls } from "./ai-trigger";
import { Button, Modal, inputCls } from "@/components/common";
import { cn } from "@/lib/utils";

/**
 * AI for one sheet. Single-cell edits apply in place with Undo; anything that
 * changes the shape of the sheet opens a preview first.
 */
export function AITableMenu({
  table,
  onChange,
  title,
  activeCell,
  className,
}: {
  table: Table;
  onChange: (next: Table) => void;
  title: string;
  activeCell: { r: number; c: number } | null;
  className?: string;
}) {
  const ai = useStore((s) => s.data.settings.ai);
  const available = ai.enabled && Boolean(bridge()?.aiChat);

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<TableEditMode>("build");
  const [description, setDescription] = useState("");
  const [columnIndex, setColumnIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<TableProposal | null>(null);
  const [snapshot, setSnapshot] = useState<Table | null>(null);
  const [proposalWarning, setProposalWarning] = useState<string | undefined>(undefined);
  const [showPayload, setShowPayload] = useState(false);

  if (!available) return null;

  const action = TABLE_EDIT_ACTIONS.find((entry) => entry.id === mode) ?? TABLE_EDIT_ACTIONS[0]!;

  const run = async () => {
    setError(null);
    if (action.id === "improve-cell") {
      if (!activeCell) {
        setError("Click a cell in the grid first.");
        return;
      }
      const header = table.headers[activeCell.c] ?? `Column ${activeCell.c + 1}`;
      const row = table.rows[activeCell.r] ?? [];
      const value = row[activeCell.c] ?? "";
      if (!value.trim()) {
        setError("That cell is empty — there is nothing to improve.");
        return;
      }
      setBusy(true);
      try {
        const data = useStore.getState().data;
        const result = await runCellEdit({
          header,
          row,
          value,
          context: buildEditorContext({
            data,
            surface: "doc",
            title: title || table.name,
            text: table.headers.join(" | "),
          }),
          voice: voiceBrief(data.settings.ai),
          redact: Boolean(data.settings.ai.redact),
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        const before = table;
        onChange(setCell(table, activeCell.r, activeCell.c, result.text));
        toast.success("Cell improved", {
          action: { label: "Undo", onClick: () => onChange(before) },
        });
        setOpen(false);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (action.needsDescription && !description.trim()) {
      setError("Describe what you want first.");
      return;
    }
    setBusy(true);
    try {
      const result = await runTableEdit({
        mode: action.id,
        table,
        description,
        columnIndex: action.id === "fill-column" ? columnIndex : null,
        redact: Boolean(useStore.getState().data.settings.ai.redact),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSnapshot(table);
      setProposal(result.proposal);
      setProposalWarning(result.warning);
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={cn(aiTriggerCls, className)}
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        title="AI actions for this sheet"
      >
        <Sparkles className="h-3 w-3" /> AI
      </button>

      <Modal open={open} onOpenChange={setOpen} title={`AI — ${title || table.name || "sheet"}`}>
        <div className="space-y-3">
          <div className="space-y-1">
            {TABLE_EDIT_ACTIONS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => {
                  setMode(entry.id);
                  setError(null);
                }}
                className={cn(
                  "w-full rounded-md px-2.5 py-2 text-left transition-colors",
                  mode === entry.id ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                )}
              >
                <span className="block text-sm font-medium">{entry.label}</span>
                <span className="block text-[11px] text-muted-foreground">{entry.hint}</span>
              </button>
            ))}
          </div>

          {action.id === "build" && (
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">
                Describe the sheet
              </span>
              <textarea
                className={cn(inputCls, "min-h-20")}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="e.g. a reading log with date, title, pages and rating"
                aria-label="Sheet description"
              />
            </label>
          )}

          {action.id === "add-column" && (
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">
                What should the new column contain?
              </span>
              <input
                className={inputCls}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="e.g. priority, inferred from the due date"
                aria-label="New column description"
              />
            </label>
          )}

          {action.id === "fill-column" && (
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Column</span>
              <select
                className={inputCls}
                value={columnIndex}
                onChange={(event) => setColumnIndex(Number(event.target.value))}
              >
                {table.headers.map((header, index) => (
                  <option key={index} value={index}>
                    {header || `Column ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>
          )}

          {error && (
            <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          <div className="rounded-md border border-border bg-muted/30 px-2.5 py-2">
            <button
              type="button"
              className="flex w-full items-center justify-between text-left text-[11px] text-muted-foreground hover:text-foreground"
              onClick={() => setShowPayload((value) => !value)}
              aria-expanded={showPayload}
            >
              <span>What will be sent?</span>
              <span>{showPayload ? "Hide" : "Show"}</span>
            </button>
            {showPayload && (
              <>
                <label className="mt-1.5 flex items-center gap-2 text-[11px]">
                  <input
                    type="checkbox"
                    checked={Boolean(ai.redact)}
                    onChange={(event) =>
                      useStore.getState().updateSettings({
                        ai: { ...useStore.getState().data.settings.ai, redact: event.target.checked },
                      })
                    }
                  />
                  Mask links, emails and long numbers
                </label>
                <pre className="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background p-2 font-mono text-[10px] leading-snug text-muted-foreground">
                  {(() => {
                    const prompt = previewTablePrompt(
                      table,
                      action.id === "improve-cell" ? "build" : action.id,
                      description,
                    );
                    return ai.redact ? redactText(prompt) : prompt;
                  })()}
                </pre>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  First 40 rows of this sheet are sent; longer sheets are edited in row windows for
                  Add a column and Fill a column.
                </p>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              {action.preview
                ? "You will see the sheet before anything changes."
                : "Applies to the selected cell, with Undo."}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => void run()} disabled={busy}>
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {busy ? "Working…" : action.label}
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <TableProposalDialog
        open={Boolean(proposal) && Boolean(snapshot)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setProposal(null);
            setSnapshot(null);
          }
        }}
        base={snapshot ?? table}
        proposal={proposal}
        warning={proposalWarning}
        onApply={(next) => {
          const before = snapshot ?? table;
          onChange(next);
          toast.success("Sheet updated", {
            action: { label: "Undo", onClick: () => onChange(before) },
          });
          setProposal(null);
          setSnapshot(null);
          setProposalWarning(undefined);
        }}
      />
    </>
  );
}
