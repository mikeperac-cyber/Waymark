import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Wrench, Plus } from "lucide-react";
import { useStore } from "@/lib/store";
import { TOOL_STATUSES } from "@/lib/types";
import { pageHead } from "@/lib/page-head";
import { PageHeader, Button, EmptyState, Toolbar, inputCls, Tag, useDebounced } from "@/components/common";
import { cn } from "@/lib/utils";
import { ToolDialog } from "@/components/dialogs";
import { BulkEditBar, SelectAll } from "@/components/bulk-edit-bar";
import { PeekButton } from "@/components/item-peek";

export function ToolsPage() {
  const data = useStore((s) => s.data);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounced(query);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const tools = useMemo(() => {
    const q = debouncedQuery.toLowerCase();
    return data.tools.filter(
      (t) =>
        !t.archivedAt &&
        (!q || `${t.name} ${t.category} ${t.tags.join(" ")}`.toLowerCase().includes(q)),
    );
  }, [data.tools, debouncedQuery]);

  return (
    <>
      <PageHeader
        title="Tools"
        count={tools.length}
        description="Everything you are evaluating, adopting, or relying on — grouped by how far it has got."
        actions={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus size={16} />
            Add tool
          </Button>
        }
      />
      <Toolbar>
        <input
          aria-label="Search tools"
          className={cn(inputCls, "max-w-xs")}
          placeholder="Search tools…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="ml-auto flex items-center">
          <SelectAll ids={tools.map((t) => t.id)} selected={selected} onChange={setSelected} />
        </div>
      </Toolbar>
      <BulkEditBar type="tool" ids={[...selected]} onClear={() => setSelected(new Set())} />
      {!tools.length ? (
        <EmptyState
          icon={<Wrench />}
          title="Your toolkit starts here"
          body="Track tools you are evaluating, adopting, or using every day."
          actionLabel="Add a tool"
          onAction={() => setOpen(true)}
          hue="capture"
        />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-3">
          {TOOL_STATUSES.map((status) => {
            const colTools = tools.filter((t) => t.status === status.value);
            if (!colTools.length) return null;
            return (
              <section key={status.value}>
                <h2 className="eyebrow mb-3">
                  {status.label} · {colTools.length}
                </h2>
                <div className="space-y-3">
                  {colTools.map((t) => (
                    <div key={t.id} className="surface surface-interactive relative">
                      <PeekButton type="tool" id={t.id} className="absolute right-2 top-2" />
                      <Link
                        to="/tools/$toolId"
                        params={{ toolId: t.id }}
                        className="flex flex-col p-4"
                      >
                        <div className="flex items-start gap-2 pr-8">
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4 shrink-0 accent-[var(--signal)]"
                            aria-label={`Select ${t.name}`}
                            checked={selected.has(t.id)}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) => {
                              const next = new Set(selected);
                              if (event.target.checked) next.add(t.id);
                              else next.delete(t.id);
                              setSelected(next);
                            }}
                          />
                          <h3 className="font-display text-base font-semibold leading-snug tracking-[-0.01em] hover:text-primary">
                            {t.name}
                          </h3>
                        </div>
                        {t.description && (
                          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
                            {t.description}
                          </p>
                        )}
                        {(t.category || t.cost) && (
                          <p className="my-2 text-xs text-muted-foreground">
                            {t.category}
                            {t.cost && (t.category ? ` · ${t.cost}` : t.cost)}
                          </p>
                        )}
                        {t.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {t.tags.map((tag) => (
                              <Tag key={tag}>{tag}</Tag>
                            ))}
                          </div>
                        )}
                        {t.steps.length > 0 && (
                          <p className="mt-3 text-xs text-muted-foreground">
                            {t.steps.filter((s) => s.done).length}/{t.steps.length} steps complete
                          </p>
                        )}
                      </Link>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
      <ToolDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

export const toolsHead = () =>
  pageHead("Tools", "Evaluate, adopt and manage your personal toolkit.");
