import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, Copy, ListPlus, Loader2, Plus, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { Table } from "@/lib/types";
import { cancelCurrent } from "@/lib/ai/client";
import { runBrainstorm } from "@/lib/ai/editor";
import type { EditorSurface } from "@/lib/ai/editor-actions";
import { buildEditorContext, voiceBrief } from "@/lib/ai/editor-context";
import { Button, Modal } from "@/components/common";
import { cn } from "@/lib/utils";

type Turn = { role: "user" | "assistant"; content: string };

const DEFAULT_PROMPTS = [
  "What is the strongest angle here?",
  "What am I missing?",
  "Give me three different openings.",
  "Argue the opposite position.",
];

/**
 * A thinking partner for one item. The thread stays in this dialog: replies are
 * inserted, saved or turned into tasks deliberately, never written to the
 * workspace on their own.
 */
export function AIBrainstorm({
  open,
  onOpenChange,
  kind,
  title,
  getText,
  getSelection,
  table,
  suggestions,
  context,
  onInsert,
  onSaveAsNew,
  onAddAsTasks,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: EditorSurface | "table";
  title: string;
  getText: () => string;
  /** The selected passage, so the thread can focus on it. */
  getSelection?: () => string;
  table?: Table | null;
  suggestions?: string[];
  /** Extra context the host supplies, e.g. the week's journal entries. */
  context?: string;
  onInsert: (text: string) => void;
  onSaveAsNew?: (text: string) => void;
  onAddAsTasks?: (text: string) => void;
}) {
  const ai = useStore((s) => s.data.settings.ai);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setTurns([]);
    setInput("");
    setDraft("");
    setError(null);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, draft]);

  const send = async () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput("");
    setError(null);
    setDraft("");
    const prior = turns;
    setTurns([...prior, { role: "user", content: question }]);
    setBusy(true);
    try {
      const selection = getSelection?.() ?? "";
      const workspaceContext = buildEditorContext({
        data: useStore.getState().data,
        surface: kind === "table" ? "doc" : kind,
        title,
        text: getText(),
      });
      const result = await runBrainstorm({
        kind,
        title,
        text: getText(),
        table: table ?? null,
        history: prior,
        question,
        ...(selection ? { selection } : {}),
        context: [context, workspaceContext].filter(Boolean).join("\n\n"),
        voice: voiceBrief(ai),
        onDelta: (text) => setDraft((current) => current + text),
      });
      if (!result.ok) {
        setTurns(prior);
        setInput(question);
        setError(result.error);
        return;
      }
      setTurns([...prior, { role: "user", content: question }, { role: "assistant", content: result.text }]);
    } finally {
      setDraft("");
      setBusy(false);
    }
  };

  const prompts = suggestions?.length ? suggestions : DEFAULT_PROMPTS;

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`Brainstorm — ${title || "untitled"}`} wide>
      <div className="space-y-3">
        {turns.length === 0 && !busy ? (
          <div className="rounded-lg border border-dashed border-border p-4">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Sparkles className="h-3.5 w-3.5 text-signal" /> Think it through
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              This thread sees {kind === "table" ? "this sheet" : "this draft"}, its title, its tags
              and the notes or work it connects to — and nothing else leaves the machine until you
              ask. Select a passage and the answer focuses on it. Nothing is written back unless you
              press Insert on a reply.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {prompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="rounded-full border border-border px-2.5 py-1 text-xs hover:bg-muted"
                  onClick={() => setInput(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="max-h-[24rem] space-y-3 overflow-y-auto pr-1">
            {turns.map((turn, index) => (
              <div
                key={`${turn.role}-${index}`}
                className={cn(
                  "rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap",
                  turn.role === "user"
                    ? "ml-8 bg-primary/10 text-foreground"
                    : "mr-4 border border-border bg-card",
                )}
              >
                {turn.content}
                {turn.role === "assistant" && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button onClick={() => onInsert(turn.content)}>
                      <Plus size={13} /> Insert into draft
                    </Button>
                    {onSaveAsNew && (
                      <Button variant="ghost" onClick={() => onSaveAsNew(turn.content)}>
                        <Copy size={13} /> Keep as new
                      </Button>
                    )}
                    {onAddAsTasks && (
                      <Button variant="ghost" onClick={() => onAddAsTasks(turn.content)}>
                        <ListPlus size={13} /> Add as tasks
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(turn.content)
                          .then(() => toast.success("Copied"))
                          .catch(() => toast.error("Could not copy"))
                      }
                    >
                      <Copy size={13} /> Copy
                    </Button>
                  </div>
                )}
              </div>
            ))}
            {busy && (
              <div className="mr-4 rounded-lg border border-border bg-card px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap">
                {draft || <span className="text-muted-foreground">Thinking…</span>}
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}

        {error && (
          <p className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <div className="flex items-end gap-2">
          <textarea
            className="min-h-16 w-full resize-y rounded-md border border-input bg-transparent px-2.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
            placeholder="Ask about this draft — Enter sends, Shift+Enter adds a line"
            aria-label="Brainstorm question"
          />
          <Button variant="primary" onClick={() => void send()} disabled={busy || !input.trim()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            Ask
          </Button>
          {busy && (
            <Button variant="ghost" onClick={() => cancelCurrent()} title="Stop this answer">
              Stop
            </Button>
          )}
        </div>
        <p className="text-[11px] text-muted-foreground">
          {ai.providerId
            ? `Provider: ${ai.providerId} · model: ${ai.providerId ? ai.model || "not set" : "not set"}`
            : "No provider configured."}
          {getSelection?.() ? " · answering about your selection" : ""}
        </p>
      </div>
    </Modal>
  );
}
