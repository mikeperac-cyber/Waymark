import { useEffect, useRef } from "react";
import { useStore } from "@/lib/store";
import { serializeWorkspace } from "@/lib/backup";
import { bridge, normalizeWriteResult } from "@/lib/platform";

const BACKUP_DEBOUNCE_MS = 30_000;
const BACKUP_MAX_WAIT_MS = 120_000;

/**
 * Writes a rolling snapshot of the workspace to the app-data backups folder
 * whenever data changes (debounced), when the setting is on. Desktop only.
 * Failed writes are retried; continuous edits cannot starve the snapshot
 * for more than BACKUP_MAX_WAIT_MS.
 */
export function useAutoBackup(): void {
  const data = useStore((s) => s.data);
  const enabled = useStore((s) => s.data.settings.autoBackup);
  const hydrated = useStore((s) => s.hydrated);
  const loadError = useStore((s) => s.loadError);
  const lastWritten = useRef<string>("");
  const firstDirtyAt = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!hydrated || !enabled || loadError) return;
    const b = bridge();
    const writeBackup = b?.writeBackup;
    if (!writeBackup) return;

    let cancelled = false;
    if (firstDirtyAt.current === null) firstDirtyAt.current = Date.now();

    const write = async () => {
      timer.current = null;
      const json = serializeWorkspace(useStore.getState().data);
      if (json === lastWritten.current) {
        firstDirtyAt.current = null;
        return;
      }
      const ok = normalizeWriteResult(await writeBackup(json)).ok;
      if (cancelled) return;
      if (ok) {
        lastWritten.current = json;
        firstDirtyAt.current = null;
      } else {
        firstDirtyAt.current = Date.now();
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void write(), BACKUP_DEBOUNCE_MS);
      }
    };

    if (timer.current) clearTimeout(timer.current);
    const elapsed = Date.now() - firstDirtyAt.current;
    const delay = Math.max(0, Math.min(BACKUP_DEBOUNCE_MS, BACKUP_MAX_WAIT_MS - elapsed));
    timer.current = setTimeout(() => void write(), delay);

    return () => {
      cancelled = true;
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [data, enabled, hydrated, loadError]);
}