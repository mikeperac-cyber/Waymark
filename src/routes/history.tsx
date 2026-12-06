import { useState } from "react";
import { PageHeader, Button, EmptyState } from "@/components/common";
import { toast } from "sonner";
import { History as HistoryIcon } from "lucide-react";
import { useStore } from "@/lib/store";
import { COLLECTION } from "@/lib/types";
import type { VersionHistoryEntry } from "@/lib/types";

function collectionFor(data: ReturnType<typeof useStore.getState>["data"], type: VersionHistoryEntry["itemType"]) {
  return (data as unknown as Record<string, unknown>)[COLLECTION[type]] as { id: string }[];
}

export function HistoryPage() {
  const data = useStore((s) => s.data);
  const restore = useStore((s) => s.restoreVersionEntry);
  const entries = data.versionHistory ?? [];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = entries.find((entry) => entry.id === selectedId) ?? null;
  const current = selected ? collectionFor(data, selected.itemType).find((item) => item.id === selected.itemId) ?? null : null;
  let snapshot: Record<string, unknown> | null = null;
  if (selected) {
    try {
      snapshot = JSON.parse(selected.snapshot) as Record<string, unknown>;
    } catch {
      snapshot = null;
    }
  }
  const ignoredKeys = new Set(["id", "createdAt", "updatedAt"]);
  const diffKeys =
    selected && current && snapshot
      ? Array.from(new Set([...Object.keys(current as unknown as Record<string, unknown>), ...Object.keys(snapshot ?? {})])).filter(
          (key) =>
            !ignoredKeys.has(key) &&
            JSON.stringify((current as unknown as Record<string, unknown>)[key]) !==
              JSON.stringify((snapshot as Record<string, unknown> | null)?.[key]),
        )
      : [];

  return (
    <>
      <PageHeader title="Version history" description="Snapshots saved when items are edited." />
      {!entries.length ? (
        <EmptyState icon={<HistoryIcon className="h-5 w-5" />} title="No versions yet" body="Edit an item to create its first snapshot." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <div className="space-y-2">
            {entries.slice(0, 100).map((entry) => (
              <div key={entry.id} className="flex items-center gap-3 rounded-md border border-border p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{entry.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {entry.itemType} · {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" onClick={() => setSelectedId(entry.id)}>Diff</Button>
                  <Button variant="secondary" onClick={() => restore(entry.id) && toast.success("Version restored")}>
                    Restore
                  </Button>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-md border border-border p-3">
            {!selected ? (
              <p className="text-sm text-muted-foreground">Select a version to compare it with the current item.</p>
            ) : !current || !snapshot ? (
              <p className="text-sm text-muted-foreground">The original item or snapshot is no longer available.</p>
            ) : diffKeys.length === 0 ? (
              <p className="text-sm text-muted-foreground">No differences from the current item.</p>
            ) : (
              <div className="space-y-2">
                <p className="text-sm font-medium">{selected.title}</p>
                {diffKeys.map((key) => (
                  <div key={key} className="rounded border border-border p-2 text-xs">
                    <p className="font-medium">{key}</p>
                    <p className="text-muted-foreground">Before: {JSON.stringify((snapshot as Record<string, unknown> | null)?.[key])}</p>
                    <p className="text-muted-foreground">After: {JSON.stringify((current as unknown as Record<string, unknown>)[key])}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}