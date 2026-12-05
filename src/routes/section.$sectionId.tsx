import { useParams, useNavigate } from "@tanstack/react-router";
import { PageHeader, EmptyState, Button } from "@/components/common";
import { SECTIONS, sectionForPath } from "@/lib/sections";
import { NAV_ICON } from "@/components/shell";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export function SectionPage() {
  const { sectionId } = useParams({ from: "/section/$sectionId" });
  const navigate = useNavigate();
  const section = SECTIONS.find((s) => s.id === sectionId);
  const data = useStore((s) => s.data);

  if (!section) {
    return (
      <div className="text-sm text-muted-foreground">Unknown section.</div>
    );
  }

  // Live counts per route, mirroring the sidebar.
  const counts: Record<string, number> = {};
  let archived = 0;
  let links = 0;
  let tools = 0;
  let tasks = 0;
  let reminders = 0;
  let notes = 0;
  let docs = 0;
  for (const l of data.links) (l.archivedAt ? archived++ : links++);
  for (const t of data.tools) (t.archivedAt ? archived++ : tools++);
  for (const t of data.tasks) {
    if (t.archivedAt) archived++;
    else if (t.status !== "done") tasks++;
  }
  for (const r of data.reminders) {
    if (r.archivedAt) archived++;
    else if (!r.done) reminders++;
  }
  for (const n of data.notes) (n.archivedAt ? archived++ : notes++);
  for (const d of data.docs) (d.archivedAt ? archived++ : docs++);
  const map: Record<string, number> = {
    "/links": links,
    "/tools": tools,
    "/tasks": tasks,
    "/board": tasks,
    "/eisenhower": tasks,
    "/dependencies": tasks,
    "/reminders": reminders,
    "/notes": notes,
    "/docs": docs,
    "/archive": archived,
  };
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