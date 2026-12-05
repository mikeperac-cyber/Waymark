import { useMemo, useState } from "react";
import { GitMerge, Link2, X, Wrench, StickyNote } from "lucide-react";
import { useStore } from "@/lib/store";
import {
  findDuplicateLinks,
  findDuplicateTools,
  findDuplicateNotes,
  matchLinksToTools,
  mergeTools,
  repointParents,
  pairKey,
  type DuplicatePair,
  type ToolDuplicatePair,
  type NoteDuplicatePair,
} from "@/lib/matching";
import { PageHeader, Button, EmptyState, ConfirmDialog, undoToast } from "@/components/common";
import { MergeDialog } from "@/components/merge-dialog";

export function MatchPage() {
  const data = useStore((s) => s.data);
  const dismissMatch = useStore((s) => s.dismissMatch);
  const updateLink = useStore((s) => s.updateLink);
  const replaceAll = useStore((s) => s.replaceAll);
  const [pair, setPair] = useState<DuplicatePair | null>(null);
  const [toolPair, setToolPair] = useState<ToolDuplicatePair | null>(null);
  const [notePair, setNotePair] = useState<NoteDuplicatePair | null>(null);

  const duplicates = useMemo(
    () => findDuplicateLinks(data.links, data.dismissedMatches),
    [data.links, data.dismissedMatches],
  );

  const toolDupes = useMemo(
    () => findDuplicateTools(data.tools, data.dismissedMatches),
    [data.tools, data.dismissedMatches],
  );

  const noteDupes = useMemo(
    () => findDuplicateNotes(data.notes, data.dismissedMatches),
    [data.notes, data.dismissedMatches],
  );

  const matches = useMemo(() => {
    const dismissedSet = new Set(data.dismissedMatches);
    return matchLinksToTools(data.links, data.tools).filter(
      (m) => !dismissedSet.has(`lt:${pairKey(m.link.id, m.tool.id)}`),
    );
  }, [data.links, data.tools, data.dismissedMatches]);

  const total = duplicates.length + toolDupes.length + noteDupes.length + matches.length;

  /* Merge the older tool into the newer (kept = earlier createdAt wins visually; we keep `a`) */
  const doToolMerge = (p: ToolDuplicatePair) => {
    const merged = mergeTools(p.a, p.b);
    const current = useStore.getState().data;
    const withMerged = {
      ...current,
      tools: current.tools.map((t) => (t.id === p.a.id ? merged : t)),
      links: current.links.map((l) => ({
        ...l,
        toolIds: [...new Set(l.toolIds.map((id) => (id === p.b.id ? p.a.id : id)))],
      })),
    };
    const next = repointParents(withMerged, "tool", p.b.id, "tool", p.a.id);
    const archive = current.settings.mergeMode === "archive";
    replaceAll({
      ...next,
      tools: next.tools.flatMap((t) =>
        t.id === p.b.id ? (archive ? [{ ...t, archivedAt: new Date().toISOString() }] : []) : [t],
      ),
    });
    undoToast(`Merged tools into “${p.a.name}”`, () => useStore.getState().undo());
    setToolPair(null);
  };

  /* Note merge: keep `a`, union tags/body and re-point any children. */
  const doNoteMerge = (p: NoteDuplicatePair) => {
    const current = useStore.getState().data;
    const merged = {
      ...p.a,
      body: p.a.body === p.b.body ? p.a.body : [p.a.body, p.b.body].filter(Boolean).join("\n\n---\n\n"),
      tags: [...new Set([...p.a.tags, ...p.b.tags])],
      createdAt: p.a.createdAt < p.b.createdAt ? p.a.createdAt : p.b.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const withMerged = { ...current, notes: current.notes.map((n) => (n.id === p.a.id ? merged : n)) };
    const next = repointParents(withMerged, "note", p.b.id, "note", p.a.id);
    const archive = current.settings.mergeMode === "archive";
    replaceAll({
      ...next,
      notes: next.notes.flatMap((n) =>
        n.id === p.b.id ? (archive ? [{ ...n, archivedAt: new Date().toISOString() }] : []) : [n],
      ),
    });
    undoToast(`Merged notes into “${p.a.title}”`, () => useStore.getState().undo());
    setNotePair(null);
  };

  return (
    <>
      <PageHeader
        title="Match & Merge"
        count={total}
        description="Look-alike links, tools, and notes found on this machine. Keep the copy you trust and the other is archived, never deleted."
      />
      {!total && (
        <EmptyState icon={<GitMerge />} title="Everything is in order" body="" hue="system" />
      )}
      {duplicates.length > 0 && (
        <section className="mb-8">
          <h2 className="eyebrow mb-3">Duplicate links</h2>
          {duplicates.map((p) => (
            <div
              key={pairKey(p.a.id, p.b.id)}
              className="flex flex-wrap items-center gap-3 border-b border-border py-4"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words font-medium">
                  {p.a.title} / {p.b.title}
                </p>
                <p className="break-all font-mono text-xs text-muted-foreground">{p.a.url}</p>
                <p className="break-all font-mono text-xs text-muted-foreground">{p.b.url}</p>
                <p className="mt-1 text-xs text-primary">{p.reason}</p>
              </div>
              <Button onClick={() => setPair(p)}>
                <GitMerge size={14} />
                Review merge
              </Button>
              <Button
                variant="icon"
                title="Dismiss duplicate suggestion"
                onClick={() => dismissMatch(pairKey(p.a.id, p.b.id))}
              >
                <X size={14} />
              </Button>
            </div>
          ))}
        </section>
      )}
      {toolDupes.length > 0 && (
        <section className="mb-8">
          <h2 className="eyebrow mb-3">Potential duplicate tools</h2>
          {toolDupes.map((p) => (
            <div key={pairKey(p.a.id, p.b.id)} className="flex flex-wrap items-center gap-3 border-b border-border py-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.a.name} / {p.b.name}</p>
                <p className="text-xs text-muted-foreground">{p.a.url || "No address"} · {p.b.url || "No address"}</p>
                <p className="mt-1 text-xs text-primary">{p.reason}</p>
              </div>
              <Button onClick={() => setToolPair(p)}><Wrench size={14} /> Review merge</Button>
              <Button variant="icon" title="Dismiss suggestion" onClick={() => dismissMatch(`tool:${pairKey(p.a.id, p.b.id)}`)}>
                <X size={14} />
              </Button>
            </div>
          ))}
        </section>
      )}
      {noteDupes.length > 0 && (
        <section className="mb-8">
          <h2 className="eyebrow mb-3">Potential duplicate notes</h2>
          {noteDupes.map((p) => (
            <div key={pairKey(p.a.id, p.b.id)} className="flex flex-wrap items-center gap-3 border-b border-border py-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.a.title} / {p.b.title}</p>
                <p className="mt-1 text-xs text-primary">{p.reason}</p>
              </div>
              <Button onClick={() => setNotePair(p)}><StickyNote size={14} /> Review merge</Button>
              <Button variant="icon" title="Dismiss suggestion" onClick={() => dismissMatch(`note:${pairKey(p.a.id, p.b.id)}`)}>
                <X size={14} />
              </Button>
            </div>
          ))}
        </section>
      )}
      {matches.length > 0 && (
        <section>
          <h2 className="eyebrow mb-3">Link → tool matches</h2>
          {matches.map((m) => (
            <div
              key={pairKey(m.link.id, m.tool.id)}
              className="flex flex-wrap items-center gap-3 border-b border-border py-4"
            >
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {m.link.title} → {m.tool.name}
                </p>
                <p className="text-xs text-muted-foreground">{m.reasons.join(" · ")}</p>
              </div>
              <Button
                onClick={() => updateLink(m.link.id, { toolIds: [...m.link.toolIds, m.tool.id] })}
              >
                <Link2 size={14} />
                Connect
              </Button>
              <Button
                variant="icon"
                title="Dismiss tool suggestion"
                onClick={() => dismissMatch(`lt:${pairKey(m.link.id, m.tool.id)}`)}
              >
                <X size={14} />
              </Button>
            </div>
          ))}
        </section>
      )}
      {pair && <MergeDialog open onOpenChange={(o) => !o && setPair(null)} a={pair.a} b={pair.b} />}
      <ConfirmDialog
        open={Boolean(toolPair)}
        onOpenChange={(o) => !o && setToolPair(null)}
        title="Merge these tools?"
        body={toolPair ? `Keep “${toolPair.a.name}”, combine tags, steps and rating from “${toolPair.b.name}”, and move its attached tasks/notes/reminders and links to the kept tool.` : ""}
        confirmLabel="Merge tools"
        onConfirm={() => toolPair && doToolMerge(toolPair)}
      />
      <ConfirmDialog
        open={Boolean(notePair)}
        onOpenChange={(o) => !o && setNotePair(null)}
        title="Merge these notes?"
        body={notePair ? `Keep “${notePair.a.title}”, combine its body and tags with “${notePair.b.title}”, and remove or archive the duplicate according to your settings.` : ""}
        confirmLabel="Merge notes"
        onConfirm={() => notePair && doNoteMerge(notePair)}
      />
    </>
  );
}
