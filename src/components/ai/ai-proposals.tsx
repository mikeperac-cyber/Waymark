import { useEffect, useRef, useState } from "react";
import type { Table } from "@/lib/types";
import { mergeTableProposal, newCells, type TableProposal } from "@/lib/ai/table-merge";
import { diffStats, diffWords } from "@/lib/ai/text-diff";
import { Button, Modal } from "@/components/common";
import { cn } from "@/lib/utils";

/**
 * The confirmation step for a change that could lose work. Shows what will
 * differ, never edits anything itself: the caller applies on accept.
 *
 * Long documents are aligned paragraph by paragraph in `text-diff.ts`, so the
 * review stays readable instead of turning into one red block and one green one.
 * A streaming answer fills this same dialog, with Stop always in reach.
 */
export function TextProposalDialog({
  open,
  onOpenChange,
  label,
  before,
  after,
  keepAsNewLabel,
  busy = false,
  warning,
  onStop,
  onApply,
  onKeepAsNew,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  before: string;
  after: string;
  keepAsNewLabel?: string;
  /** True while the answer is still streaming in. */
  busy?: boolean;
  warning?: string | undefined;
  onStop?: () => void;
  onApply: () => void;
  onKeepAsNew?: () => void;
}) {
  const segments = diffWords(before, after);
  const stats = diffStats(segments);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Follow the stream so the newest words are visible without scrolling.
  useEffect(() => {
    if (!busy) return;
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [busy, after]);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`AI — ${label}`} wide expandable>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Review the change before it lands. Nothing is written until you apply it.
          {stats.added || stats.removed ? (
            <span className="ml-1">
              +{stats.added} / −{stats.removed} words.
            </span>
          ) : null}
        </p>
        {warning && (
          <p className="rounded-md border border-warning/40 bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
            {warning}
          </p>
        )}
        <div
          ref={bodyRef}
          className="max-h-[26rem] min-h-40 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3 text-sm leading-relaxed"
          aria-live={busy ? "polite" : undefined}
          aria-busy={busy || undefined}
        >
          <p className="whitespace-pre-wrap">
            {!after && busy ? (
              <span className="text-muted-foreground">The model is writing…</span>
            ) : (
              segments.map((segment, index) =>
                segment.kind === "same" ? (
                  <span key={index}>{segment.text}</span>
                ) : segment.kind === "add" ? (
                  <ins
                    key={index}
                    className="rounded-sm bg-success-soft px-0.5 text-foreground no-underline"
                  >
                    {segment.text}
                  </ins>
                ) : (
                  <del key={index} className="bg-danger-soft/60 text-destructive/80">
                    {segment.text}
                  </del>
                ),
              )
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {busy && onStop ? (
            <Button variant="ghost" onClick={onStop}>
              Stop
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              Discard
            </Button>
          )}
          {keepAsNewLabel && onKeepAsNew && !busy && (
            <Button
              onClick={() => {
                onKeepAsNew();
                onOpenChange(false);
              }}
            >
              {keepAsNewLabel}
            </Button>
          )}
          <Button
            variant="primary"
            disabled={busy || !after.trim()}
            onClick={() => {
              onApply();
              onOpenChange(false);
            }}
          >
            Apply change
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Confirm an AI-generated sheet: added rows and columns are tinted, never live. */
export function TableProposalDialog({
  open,
  onOpenChange,
  base,
  proposal,
  warning,
  onApply,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  base: Table;
  proposal: TableProposal | null;
  warning?: string | undefined;
  onApply: (next: Table) => void;
}) {
  const [mode, setMode] = useState<"append" | "replace">(base.rows.length ? "append" : "replace");

  useEffect(() => {
    if (!open || !proposal) return;
    setMode(base.rows.length ? "append" : "replace");
  }, [open, proposal, base.rows.length]);

  if (!proposal) return null;
  const next = mergeTableProposal(base, proposal, mode);
  const added = newCells(base, next);
  const replaced = mode === "replace";
  const previewRows = next.rows.slice(0, 60);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="AI — sheet preview" wide expandable>
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          {next.headers.length} columns · {next.rows.length} rows. Tinted cells are new or changed.
          Nothing is written until you apply it.
        </p>
        {warning && (
          <p className="rounded-md border border-warning/40 bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
            {warning}
          </p>
        )}
        {base.rows.length > 0 && (
          <div className="flex overflow-hidden rounded-md border border-border text-xs">
            {(
              [
                ["append", "Add rows"],
                ["replace", "Replace sheet"],
              ] as const
            ).map(([value, text]) => (
              <button
                key={value}
                type="button"
                className={cn(
                  "px-3 py-1.5 font-medium",
                  mode === value
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted",
                )}
                onClick={() => setMode(value)}
              >
                {text}
              </button>
            ))}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr>
                <th className="w-8 border-b border-r border-border bg-muted/50" />
                {next.headers.map((header, c) => (
                  <th
                    key={c}
                    className={cn(
                      "border-b border-r border-border bg-muted/50 px-2 py-1.5 text-left font-semibold",
                      added.columns.includes(c) && "bg-success-soft",
                    )}
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewRows.map((row, r) => (
                <tr key={r} className={cn(added.rows.includes(r) && "bg-success-soft/40")}>
                  <td className="border-b border-r border-border bg-muted/30 px-1 text-center text-muted-foreground">
                    {r + 1}
                  </td>
                  {next.headers.map((_, c) => {
                    const old = replaced ? undefined : base.rows[r]?.[c];
                    const changed = replaced ? true : old !== row[c];
                    return (
                      <td
                        key={c}
                        className={cn(
                          "border-b border-r border-border px-2 py-1",
                          changed && "bg-success-soft/60",
                        )}
                      >
                        {row[c] ?? ""}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {next.rows.length > previewRows.length && (
            <p className="px-2 py-1.5 text-[11px] text-muted-foreground">
              … {next.rows.length - previewRows.length} more rows
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Discard
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply(next);
              onOpenChange(false);
            }}
          >
            {mode === "append" ? `Add ${added.rows.length} rows` : "Replace sheet"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
