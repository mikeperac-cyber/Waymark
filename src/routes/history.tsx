import { PageHeader, Button, EmptyState } from "@/components/common";
import { toast } from "sonner";
import { History as HistoryIcon } from "lucide-react";
import { useStore } from "@/lib/store";

export function HistoryPage() {
  const data = useStore((s) => s.data);
  const restore = useStore((s) => s.restoreVersionEntry);
  const entries = data.versionHistory ?? [];

  return (
    <>
      <PageHeader title="Version history" description="Snapshots saved when items are edited." />
      {!entries.length ? (
        <EmptyState icon={<HistoryIcon className="h-5 w-5" />} title="No versions yet" body="Edit an item to create its first snapshot." />
      ) : (
        <div className="space-y-2">
          {entries.slice(0, 100).map((entry) => (
            <div key={entry.id} className="flex items-center gap-3 rounded-md border border-border p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{entry.title}</p>
                <p className="text-xs text-muted-foreground">
                  {entry.itemType} · {new Date(entry.createdAt).toLocaleString()}
                </p>
              </div>
              <Button variant="secondary" onClick={() => restore(entry.id) && toast.success("Version restored")}>
                Restore
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
