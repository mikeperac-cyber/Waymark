import type { Task } from "./types";
import { downloadTextFile } from "./backup";

function escapeICS(s: string): string {
  return (
    s
      // Normalize CRLF/CR before escaping so a pasted newline can never
      // terminate a content line (injection / malformed-file vector).
      .replace(/\r\n?/g, "\n")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\n/g, "\\n")
  );
}

const encoder = new TextEncoder();

/**
 * Fold per RFC 5545 §3.1: physical lines max 75 octets; continuation lines
 * start with a space. Folding is byte-aware and never splits a surrogate pair.
 */
function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  // First physical line: 75 octets; continuations: 74 content octets + leading space.
  let limit = 75;
  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    if (bytes + chBytes > limit) {
      out.push(current);
      current = ch;
      bytes = chBytes;
      limit = 74;
    } else {
      current += ch;
      bytes += chBytes;
    }
  }
  out.push(current);
  return out.join("\r\n ");
}

function toYmd(d: string): string {
  return d.replace(/[-:]/g, "").slice(0, 8);
}

function dayAfterYmd(ymd: string): string {
  const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T12:00:00`);
  d.setDate(d.getDate() + 1);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function flattenTasks(tasks: Task[]): Task[] {
  const out: Task[] = [];
  for (const t of tasks) {
    out.push(t);
    if (t.subtasks?.length) out.push(...flattenTasks(t.subtasks));
  }
  return out;
}

/** Generate a valid ICS calendar string from tasks with dueDate (subtasks included). */
export function tasksToICS(tasks: Task[], productName = "Waymark Tasks"): string {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waymark//Tasks//EN",
    foldLine(`X-WR-CALNAME:${escapeICS(productName)}`),
    "CALSCALE:GREGORIAN",
  ];

  const withDates = flattenTasks(tasks).filter((t) => t.dueDate && !t.archivedAt);

  for (const task of withDates) {
    const ymd = toYmd(task.dueDate!);
    const priorityMap: Record<string, number> = { urgent: 1, high: 3, medium: 5, low: 7 };
    const priority = priorityMap[task.priority] ?? 5;
    // RFC 5545 §3.8.1.11: VEVENT STATUS is only CONFIRMED/TENTATIVE/CANCELLED.
    // The Waymark workflow state rides on a non-standard X-WAYMARK-STATUS.
    const waymarkStatus = task.status === "done" ? "COMPLETED" : task.status === "doing" ? "IN-PROGRESS" : "NEEDS-ACTION";

    lines.push("BEGIN:VEVENT");
    lines.push(foldLine(`UID:${task.id}@waymark`));
    lines.push(`DTSTAMP:${now}`);
    lines.push(`DTSTART;VALUE=DATE:${ymd}`);
    // RFC 5545 §3.8.2.2: DTEND is exclusive and must be after DTSTART —
    // an all-day event spans dueDate .. dueDate+1.
    lines.push(`DTEND;VALUE=DATE:${dayAfterYmd(ymd)}`);
    lines.push("TRANSP:TRANSPARENT");
    lines.push(foldLine(`SUMMARY:${escapeICS(task.title)}`));
    if (task.details) lines.push(foldLine(`DESCRIPTION:${escapeICS(task.details)}`));
    lines.push(`PRIORITY:${priority}`);
    lines.push("STATUS:CONFIRMED");
    lines.push(`X-WAYMARK-STATUS:${waymarkStatus}`);
    if (task.tags.length) lines.push(foldLine(`CATEGORIES:${task.tags.map(escapeICS).join(",")}`));
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

/** Trigger a browser download of the ICS file. */
export function downloadICS(tasks: Task[], filename = "waymark-tasks.ics"): void {
  downloadTextFile(filename, tasksToICS(tasks), "text/calendar;charset=utf-8");
}
