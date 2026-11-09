import { useEffect, useRef } from "react";
import { useStore } from "@/lib/store";
import { serializeWorkspace } from "@/lib/backup";
import { bridge } from "@/lib/platform";

const BACKUP_DEBOUNCE_MS = 30_000;

/**
 * Writes a rolling snapshot of the workspace to the app-data backups folder
 * whenever data changes (debounced), when the setting is on. Desktop only.
 */
export function useAutoBackup(): void {
  const data = useStore((s) => s.data);
  const enabled = useStore((s) => s.data.settings.autoBackup);
  const hydrated = useStore((s) => s.hydrated);
  const lastWritten = useRef<string>("");

  useEffect(() => {
    if (!hydrated || !enabled) return;
    const b = bridge();
    if (!b?.writeBackup) return;

    const json = serializeWorkspace(data);
    if (json === lastWritten.current) return;

    const t = setTimeout(() => {
      lastWritten.current = json;
      void b.writeBackup?.(json);
    }, BACKUP_DEBOUNCE_MS);

    return () => clearTimeout(t);
  }, [data, enabled, hydrated]);
}