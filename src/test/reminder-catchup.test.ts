import { describe, expect, it } from "vitest";
import { catchUpDigest, dueReminders, firedReminderPatch } from "@/lib/reminders";
import type { Reminder } from "@/lib/types";

const NOW = new Date("2026-03-10T09:00:00.000Z").getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function reminder(over: Partial<Reminder> = {}): Reminder {
  return {
    id: "r1",
    title: "Reminder",
    message: "",
    remindAt: new Date(NOW - HOUR).toISOString(),
    repeat: "none",
    parent: null,
    done: false,
    lastFiredAt: null,
    firedCount: 0,
    createdAt: new Date(NOW - DAY).toISOString(),
    updatedAt: new Date(NOW - DAY).toISOString(),
    archivedAt: null,
    ...over,
  };
}

describe("reminder catch-up", () => {
  it("collects only reminders that are overdue and still open", () => {
    const list = [
      reminder({ id: "overdue" }),
      reminder({ id: "future", remindAt: new Date(NOW + HOUR).toISOString() }),
      reminder({ id: "done", done: true }),
      reminder({ id: "archived", archivedAt: new Date(NOW - HOUR).toISOString() }),
      reminder({ id: "broken", remindAt: "not a date" }),
    ];

    expect(dueReminders(list, NOW).map((r) => r.id)).toEqual(["overdue"]);
  });

  it("collapses many overdue reminders into a single message", () => {
    const digest = catchUpDigest([
      reminder({ id: "a", title: "Water plants" }),
      reminder({ id: "b", title: "Send invoice" }),
      reminder({ id: "c", title: "Call Sam" }),
    ]);

    expect(digest.title).toBe("3 reminders came due while Waymark was closed");
    expect(digest.body).toBe("Water plants · Send invoice · Call Sam");
  });

  it("keeps the singular wording for one reminder", () => {
    const digest = catchUpDigest([reminder({ title: "Water plants" })]);

    expect(digest.title).toBe("1 reminder came due while Waymark was closed");
    expect(digest.body).toBe("Water plants");
  });

  it("reschedules a daily reminder from now, not the missed anchor", () => {
    const overdue = reminder({
      remindAt: new Date(NOW - 10 * DAY).toISOString(),
      repeat: "daily",
    });

    const patch = firedReminderPatch(overdue, NOW);
    const next = new Date(patch.remindAt ?? "").getTime();

    expect(next).toBeGreaterThan(NOW);
    expect(next).toBeLessThan(NOW + 2 * DAY);
    expect(patch.done).toBeUndefined();
    expect(patch.firedCount).toBe(1);
    expect(patch.lastFiredAt).toBeTruthy();
  });

  it("reschedules a weekly reminder on its own weekday after now", () => {
    const anchor = new Date(NOW - 10 * DAY);
    const overdue = reminder({ remindAt: anchor.toISOString(), repeat: "weekly" });

    const patch = firedReminderPatch(overdue, NOW);
    const next = new Date(patch.remindAt ?? "");

    expect(next.getTime()).toBeGreaterThan(NOW);
    expect(next.getTime()).toBeLessThan(NOW + 8 * DAY);
    expect(next.getDay()).toBe(anchor.getDay());
  });

  it("completes a one-off reminder instead of rescheduling it", () => {
    const patch = firedReminderPatch(reminder(), NOW);

    expect(patch.done).toBe(true);
    expect(patch.remindAt).toBeUndefined();
    expect(patch.firedCount).toBe(1);
  });
});
