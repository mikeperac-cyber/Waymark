import { nextFire } from "./dates";
import { nowIso } from "./id";
import type { Reminder } from "./types";

/** Reminders that are due at `nowMs` and still worth firing. */
export function dueReminders(reminders: Reminder[], nowMs: number): Reminder[] {
  return reminders.filter((reminder) => {
    if (reminder.archivedAt || reminder.done) return false;
    const at = new Date(reminder.remindAt).getTime();
    return !Number.isNaN(at) && at <= nowMs;
  });
}

/**
 * One message covering everything that went overdue while the app was closed,
 * so a week away produces a single toast and a single notification instead of
 * a burst, one per missed reminder.
 */
export function catchUpDigest(reminders: Reminder[]): { title: string; body: string } {
  const count = reminders.length;
  return {
    title: `${count} reminder${count === 1 ? "" : "s"} came due while Waymark was closed`,
    body: reminders.map((reminder) => reminder.title).join(" · "),
  };
}

/**
 * Mark a reminder as fired. Repeating reminders continue from `nowMs` rather
 * than the missed anchor, so a long absence does not queue up every skipped
 * occurrence.
 */
export function firedReminderPatch(reminder: Reminder, nowMs: number): Partial<Reminder> {
  const firedAt = nowIso();
  const next = nextFire(reminder.remindAt, reminder.repeat, nowMs);
  return next
    ? { remindAt: next, lastFiredAt: firedAt, firedCount: reminder.firedCount + 1 }
    : { done: true, lastFiredAt: firedAt, firedCount: reminder.firedCount + 1 };
}
