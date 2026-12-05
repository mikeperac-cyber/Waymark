import { useStore } from "@/lib/store";
import { PageHeader, Button, EmptyState } from "@/components/common";
import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

export function InboxPage() {
  const data = useStore((s) => s.data);
  const updateLink = useStore((s) => s.updateLink);
  const updateTool = useStore((s) => s.updateTool);

  const inboxLinks = data.links.filter((l) => !l.archivedAt && l.status === "inbox");
  const ideaTools = data.tools.filter((t) => !t.archivedAt && t.status === "idea");
  const undatedTasks = data.tasks.filter((t) => !t.archivedAt && t.status !== "done" && !t.dueDate);

  const total = inboxLinks.length + ideaTools.length + undatedTasks.length;

  return (
    <div>
      <PageHeader title="Inbox & Triage" description="Everything captured but not yet sorted, in one place." />
      {total === 0 ? (
        <EmptyState icon={<span className="h-2 w-2 rounded-full bg-success" />} title="Inbox zero" body="Nothing needs sorting right now." hue="capture" />
      ) : (
        <div className="space-y-6">
          {inboxLinks.length > 0 && (
            <section>
              <h2 className="mb-2 font-display text-sm font-semibold">Inbox links ({inboxLinks.length})</h2>
              <ul className="divide-y divide-border">
                {inboxLinks.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-2 py-2">
                    <Link to="/links" className="truncate text-sm text-primary hover:underline">{l.title}</Link>
                    <Button variant="ghost" onClick={() => updateLink(l.id, { status: "active" })}>Activate</Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {ideaTools.length > 0 && (
            <section>
              <h2 className="mb-2 font-display text-sm font-semibold">Idea tools ({ideaTools.length})</h2>
              <ul className="divide-y divide-border">
                {ideaTools.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                    <Link to="/tools" className="truncate text-sm text-primary hover:underline">{t.name}</Link>
                    <Button variant="ghost" onClick={() => updateTool(t.id, { status: "evaluating" })}>Start evaluating</Button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {undatedTasks.length > 0 && (
            <section>
              <h2 className="mb-2 font-display text-sm font-semibold">Tasks without a date ({undatedTasks.length})</h2>
              <ul className="divide-y divide-border">
                {undatedTasks.map((t) => (
                  <li key={t.id} className="py-2 text-sm">{t.title}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}