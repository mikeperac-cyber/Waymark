import { useParams, useNavigate } from "@tanstack/react-router";
import { PageHeader, EmptyState, Button } from "@/components/common";
import { toast } from "sonner";
import { SECTIONS, sectionForPath } from "@/lib/sections";
import { NAV_ICON } from "@/components/shell";
import { useStore } from "@/lib/store";
import { workspaceCounts } from "@/lib/workspace-counts";
import { cn } from "@/lib/utils";

export function SectionPage() {
  const { sectionId } = useParams({ from: "/section/$sectionId" });
  const navigate = useNavigate();
  const section = SECTIONS.find((s) => s.id === sectionId);
  const data = useStore((s) => s.data);

  const resumePath = (() => {
    try {
      return localStorage.getItem(`waymark.sectionLast.${sectionId}`) ?? "";
    } catch {
      return "";
    }
  })();

  const todayStr = new Date().toISOString().slice(0, 10);
  const actionItems: { id: string; label: string; to: string }[] =
    section?.id === "capture"
      ? [
          ...data.links.filter((l) => !l.archivedAt && l.status === "inbox").slice(0, 5).map((l) => ({ id: l.id, label: l.title, to: "/links" })),
          ...data.tools.filter((t) => !t.archivedAt && t.status === "idea").slice(0, 5).map((t) => ({ id: t.id, label: t.name, to: "/tools" })),
        ].slice(0, 5)
      : section?.id === "plan"
        ? [
            ...data.tasks.filter((t) => !t.archivedAt && t.status !== "done" && !!t.dueDate && t.dueDate <= todayStr).slice(0, 5).map((t) => ({ id: t.id, label: t.title, to: "/tasks" })),
            ...data.reminders.filter((r) => !r.archivedAt && !r.done && r.remindAt.slice(0, 10) <= todayStr).slice(0, 5).map((r) => ({ id: r.id, label: r.title, to: "/reminders" })),
          ].slice(0, 5)
        : section?.id === "write"
          ? [...data.notes].filter((n) => !n.archivedAt).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5).map((n) => ({ id: n.id, label: n.title, to: "/notes" }))
          : [];

  // Stale items for a light maintenance cue.
  const staleCount =
    section?.id === "plan"
      ? data.tasks.filter((t) => !t.archivedAt && t.status !== "done" && !!t.dueDate && t.dueDate < todayStr).length
      : 0;

  if (!section) {
    return (
      <div className="text-sm text-muted-foreground">Unknown section.</div>
    );
  }

  // Live counts per route, mirroring the sidebar.
  const counts: Record<string, number> = {};
  const map = workspaceCounts(data);
  for (const r of section.routes) counts[r.to] = map[r.to] ?? 0;

  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: section.hue }} aria-hidden="true" />
        {section.label}
      </p>
      <PageHeader
        title={section.label}
        description={section.purpose}
        plain
      />
      <div className="mb-4 flex items-center gap-2">
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: section.hue }}
          aria-hidden="true"
        />
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          {section.hint}
        </span>
      </div>

      {resumePath && resumePath !== `/section/${section.id}` && (
        <div className="mb-4">
          <Button onClick={() => void navigate({ to: resumePath })}>Resume where you left off</Button>
        </div>
      )}

      {actionItems.length > 0 && (
        <div className="mb-4 rounded-lg border border-border p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Needs you</p>
          <ul className="space-y-1">
            {actionItems.map((it) => (
              <li key={it.id}>
                <button type="button" className="text-sm text-primary hover:underline" onClick={() => void navigate({ to: it.to })}>
                  {it.label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {staleCount > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
          <span>{staleCount} stale item{staleCount === 1 ? "" : "s"} in this section.</span>
          {section?.id === "plan" && (
            <Button
              variant="ghost"
              onClick={() => {
                const ids = data.tasks.filter((t) => !t.archivedAt && t.status !== "done" && !!t.dueDate && t.dueDate < todayStr).map((t) => t.id);
                if (ids.length) {
                  useStore.getState().archiveItems("task", ids);
                  toast("Archived overdue tasks", { action: { label: "Undo", onClick: () => useStore.getState().undo() } });
                }
              }}
            >
              Archive overdue
            </Button>
          )}
        </div>
      )}

      {section?.id === "capture" && data.links.filter((l) => !l.archivedAt && l.status === "inbox" && Date.now() - Date.parse(l.createdAt) > 7 * 86400000).length > 0 && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
          <span>Old inbox links need triage.</span>
          <Button
            variant="ghost"
            onClick={() => {
              const ids = data.links.filter((l) => !l.archivedAt && l.status === "inbox" && Date.now() - Date.parse(l.createdAt) > 7 * 86400000).map((l) => l.id);
              if (ids.length) {
                useStore.getState().updateLinks(ids, { status: "active" });
                toast("Activated old inbox links", { action: { label: "Undo", onClick: () => useStore.getState().undo() } });
              }
            }}
          >
            Activate old links
          </Button>
        </div>
      )}

      {Object.values(counts).every((c) => c === 0) && (
        <EmptyState
          icon={<span className="h-2 w-2 rounded-full" style={{ background: section.hue }} />}
          title={`Nothing in ${section.label} yet`}
          body={`Start with ${section.routes[0]?.label ?? "a page"} — it takes one click.`}
          actionLabel={`Open ${section.routes[0]?.label ?? "first page"}`}
          onAction={() => void navigate({ to: section.routes[0]?.to ?? "/" })}
          hue={
            (section.id === "capture" ? "capture" : section.id === "curate" ? "curate" : section.id === "plan" || section.id === "focus" ? "plan" : "write") as "capture" | "plan" | "write" | "curate" | "system"
          }
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {section.routes.map((route) => (
          <button
            key={route.to}
            type="button"
            onClick={() => void navigate({ to: route.to })}
            className="panel flex items-center gap-3 p-4 text-left transition-colors hover:bg-muted/40"
            style={{ "--nav-hue": section.railHue } as React.CSSProperties}
          >
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md"
              style={{ color: section.hue, background: `color-mix(in oklab, ${section.hue} 12%, var(--card))` }}
            >
              {NAV_ICON[route.to]}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-semibold">{route.label}</p>
              <p className="text-xs text-muted-foreground">{route.keywords.split(" ").slice(0, 4).join(" · ")}</p>
            </div>
            {counts[route.to] ? (
              <span className="tabular rounded-full bg-muted px-2 py-0.5 font-mono text-xs">{counts[route.to]}</span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}