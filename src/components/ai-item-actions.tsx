import { useState } from "react";
import { AlertTriangle, Loader2, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { ItemType, Task } from "@/lib/types";
import { bridge } from "@/lib/platform";
import { chat, chatJson } from "@/lib/ai/client";
import { applyBreakdown, applyEnrich, itemText, saveAIResult, undoableToast } from "@/lib/ai/apply";
import { inlineActionsFor } from "@/lib/ai/features";
import * as P from "@/lib/ai/prompts";
import { Button, Modal } from "@/components/common";
import { cn } from "@/lib/utils";

type Outcome =
  | { kind: "enrich"; summary: string; tags: string[] }
  | { kind: "breakdown"; subtasks: { title: string; details: string }[] }
  | { kind: "related"; matches: { id: string; why: string; title: string; type: string }[] }
  | { kind: "write"; text: string };

/**
 * Inline AI entry point for a single item.
 *
 * Mounted on the item cards themselves (through RelatedItems), so the features
 * live where the work is instead of behind a separate page. Every structured
 * result is applied through lib/ai/apply, which commits once and can be undone.
 */
export function AIItemActions({
  type,
  id,
  title,
  tags,
  className,
}: {
  type: ItemType;
  id: string;
  title: string;
  tags: string[];
  className?: string;
}) {
  const ai = useStore((s) => s.data.settings.ai);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const actions = inlineActionsFor(type);
  const available = ai.enabled && Boolean(bridge()?.aiChat) && actions.length > 0;
  if (!available) return null;

  const run = async (actionId: string) => {
    setBusy(actionId);
    setError(null);
    setOutcome(null);
    const data = useStore.getState().data;
    const text = itemText(data, type, id);
    try {
      if (actionId === "enrich") {
        const result = await chatJson<P.EnrichResult>({
          feature: "enrich",
          messages: P.buildEnrichPrompt({ type: type as "link" | "tool" | "note" | "doc", id, title, text, tags }),
          temperature: 0.3,
          maxTokens: 500,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setOutcome({
          kind: "enrich",
          summary: P.asText(result.value.summary),
          tags: P.asTags(result.value.tags, 5),
        });
        return;
      }

      if (actionId === "breakdown") {
        const task = data.tasks.find((t) => t.id === id) as Task | undefined;
        if (!task) {
          setError("That task is no longer in the workspace.");
          return;
        }
        const knownTags = [...new Set([...data.notes, ...data.links, ...data.tools].flatMap((i) => i.tags))].slice(0, 20);
        const result = await chatJson<P.BreakdownResult>({
          feature: "breakdown",
          messages: P.buildBreakdownPrompt(task, knownTags),
          temperature: 0.4,
          maxTokens: 700,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        const subtasks = Array.isArray(result.value.subtasks)
          ? result.value.subtasks
              .map((s) => ({ title: P.asText(s?.title), details: P.asText(s?.details) }))
              .filter((s) => s.title)
              .slice(0, 8)
          : [];
        if (!subtasks.length) {
          setError("The model did not return any subtasks. Try again.");
          return;
        }
        setOutcome({ kind: "breakdown", subtasks });
        return;
      }

      if (actionId === "related") {
        const candidates = P.relatedCandidates(data, { type: type as "link" | "tool" | "task" | "note" | "doc", id });
        if (!candidates.length) {
          setError("Nothing in the workspace shares enough words with this yet.");
          return;
        }
        const result = await chatJson<P.RelatedResult>({
          feature: "related",
          messages: P.buildRelatedPrompt({ type, title, text }, candidates),
          temperature: 0.2,
          maxTokens: 600,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        const byId = new Map(candidates.map((c) => [c.id, c]));
        const matches = (Array.isArray(result.value.matches) ? result.value.matches : [])
          .filter((m) => m && typeof m.id === "string" && byId.has(m.id))
          .slice(0, 5)
          .map((m) => ({
            id: m.id,
            why: P.asText(m.why),
            title: byId.get(m.id)?.title ?? "Unknown item",
            type: byId.get(m.id)?.type ?? "item",
          }));
        if (!matches.length) {
          setError("The model found no strong connection. An empty result is a real answer here.");
          return;
        }
        setOutcome({ kind: "related", matches });
        return;
      }

      if (actionId === "write") {
        const result = await chat({
          feature: "write",
          messages: P.buildWritingPrompt("rewrite", text || title),
          temperature: 0.4,
          maxTokens: 1200,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setOutcome({ kind: "write", text: result.text });
      }
    } finally {
      setBusy(null);
    }
  };

  const apply = () => {
    if (!outcome) return;
    if (outcome.kind === "enrich") {
      applyEnrich({ type: type as "link" | "tool" | "note" | "doc", id, tags }, outcome.summary, outcome.tags);
    } else if (outcome.kind === "breakdown") {
      applyBreakdown(id, outcome.subtasks);
    } else if (outcome.kind === "write") {
      const store = useStore.getState();
      store.addNote({ title: `Rewrite — ${title}`, body: outcome.text, tags: ["ai", "writing"] });
      undoableToast("Saved the rewrite as a note");
    }
    setOutcome(null);
    setOpen(false);
  };

  const body =
    outcome?.kind === "enrich"
      ? `${outcome.summary}\n\nTags: ${outcome.tags.join(", ") || "none"}`
      : outcome?.kind === "breakdown"
        ? outcome.subtasks.map((s) => `- ${s.title}${s.details ? ` — ${s.details}` : ""}`).join("\n")
        : outcome?.kind === "related"
          ? outcome.matches.map((m) => `${m.type} · ${m.title}\n  ${m.why}`).join("\n\n")
          : outcome?.kind === "write"
            ? outcome.text
            : "";

  return (
    <>
      <button
        type="button"
        className={cn(
          "inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground",
          className,
        )}
        title="Run an AI action on this item"
        onClick={() => {
          setOutcome(null);
          setError(null);
          setOpen(true);
        }}
      >
        <Sparkles className="h-3 w-3" /> AI
      </button>

      <Modal open={open} onOpenChange={setOpen} title={`AI — ${title}`}>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <Button key={action.id} onClick={() => void run(action.id)} disabled={busy !== null}>
                {busy === action.id ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {action.label}
              </Button>
            ))}
          </div>

          {error && (
            <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </p>
          )}

          {outcome && (
            <div className="rounded-lg border border-border bg-muted/40 p-3">
              <p className="whitespace-pre-wrap text-sm leading-relaxed">{body}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {outcome.kind !== "related" && (
                  <Button variant="primary" onClick={apply}>
                    <Save size={14} />
                    {outcome.kind === "enrich"
                      ? `Apply to ${type}`
                      : outcome.kind === "breakdown"
                        ? `Add ${outcome.subtasks.length} subtasks`
                        : "Save as note"}
                  </Button>
                )}
                <Button
                  onClick={() => {
                    saveAIResult(
                      outcome.kind === "enrich" ? "enrich" : outcome.kind === "breakdown" ? "breakdown" : outcome.kind === "related" ? "related" : "write",
                      `${title} — ${outcome.kind}`,
                      body,
                    );
                  }}
                >
                  <Save size={14} /> Save to history
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(body)
                      .then(() => toast.success("Copied to clipboard"))
                      .catch(() => toast.error("Could not copy"));
                  }}
                >
                  Copy
                </Button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
