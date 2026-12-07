import { useEffect } from "react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import { catchUpDigest, dueReminders, firedReminderPatch } from "@/lib/reminders";
import { desktopNotify } from "@/lib/platform";
import { nowIso } from "@/lib/id";
import type { Reminder } from "@/lib/types";

const TICK_MS = 15_000;

/**
 * Fires due reminders as desktop notifications, reschedules repeating ones,
 * and auto-archives long-finished tasks. Runs while the app is open.
 *
 * The first pass after launch is a catch-up: everything that came due while
 * the app was closed is rolled into one toast and one notification, so a long
 * absence cannot produce a burst of pings.
 */
export function useReminderScheduler(): void {
  const hydrated = useStore((s) => s.hydrated);

  useEffect(() => {
    if (!hydrated) return;

    const archived = useStore.getState().autoArchiveDoneTasks();
    if (archived > 0) {
      toast(`Archived ${archived} finished task${archived === 1 ? "" : "s"}`);
    }

    const tick = (catchUp: boolean) => {
      const { data, updateReminder } = useStore.getState();
      const now = Date.now();
      const due: Reminder[] = [];
      for (const reminder of dueReminders(data.reminders, now)) {
        // Re-read so updates during the loop don't fire the same reminder twice.
        const fresh = useStore.getState().data.reminders.find((r) => r.id === reminder.id);
        if (!fresh || fresh.done || fresh.lastFiredAt === nowIso()) continue;
        due.push(fresh);
      }
      if (!due.length) return;

      if (catchUp) {
        const digest = catchUpDigest(due);
        toast(digest.title, { description: digest.body });
        if (data.settings.notifications) desktopNotify(digest.title, digest.body);
      } else {
        for (const reminder of due) {
          if (data.settings.notifications) {
            desktopNotify(reminder.title, reminder.message || "Waymark reminder");
          }
          toast(reminder.title, { description: reminder.message || "Reminder" });
        }
      }

      for (const reminder of due) {
        updateReminder(reminder.id, firedReminderPatch(reminder, now));
      }
    };

    tick(true);
    const timer = setInterval(() => tick(false), TICK_MS);
    return () => clearInterval(timer);
  }, [hydrated]);
}
