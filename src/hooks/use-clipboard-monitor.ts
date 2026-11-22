import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { bridge } from "@/lib/platform";

/**
 * Clipboard monitor hook: when clipboardMonitor is enabled in settings,
 * starts the Electron clipboard poll. When new clipboard content arrives,
 * shows a toast with an "Capture" action that opens Quick Capture with
 * the clipboard text pre-filled.
 */
export function useClipboardMonitor() {
  const enabled = useStore((s) => s.data.settings.clipboardMonitor);
  const setCaptureOpen = useStore((s) => s.setCaptureOpen);
  const startedRef = useRef(false);
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const b = bridge();
    if (!b?.startClipboardPoll) return;

    if (enabled && !startedRef.current) {
      startedRef.current = true;
      void b.startClipboardPoll?.();
      unsubRef.current = b.onClipboardContent?.((text: string) => {
        // Don't show toast for content shorter than 4 chars
        if (text.length < 4) return;
        const isUrl = /^https?:\/\//i.test(text);
        toast.info(isUrl ? "URL copied to clipboard" : "Text copied to clipboard", {
          description: text.slice(0, 80) + (text.length > 80 ? "…" : ""),
          action: {
            label: "Capture",
            onClick: () => {
              // Pre-fill the capture text via a temporary store field
              setCaptureOpen(true);
              // The QuickCaptureOverlay can read clipboard text from clipboard API
              void navigator.clipboard.writeText(text).catch(() => {});
            },
          },
          duration: 6000,
        });
      }) ?? null;
    } else if (!enabled && startedRef.current) {
      startedRef.current = false;
      void b.stopClipboardPoll?.();
      unsubRef.current?.();
      unsubRef.current = null;
    }

    return () => {
      // Cleanup only on full unmount
    };
  }, [enabled, setCaptureOpen]);

  // Stop on unmount
  useEffect(() => {
    return () => {
      const b = bridge();
      if (startedRef.current) {
        void b?.stopClipboardPoll?.();
        startedRef.current = false;
      }
      unsubRef.current?.();
    };
  }, []);
}
