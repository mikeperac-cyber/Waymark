import type { Task } from "./types";

function escapeICS(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function foldLine(line: string): string {
  const MAX = 74;
  if (line.length <= MAX) return line;
  const parts: string[] = [];
  let remaining = line;
  parts.push(remaining.slice(0, MAX));
  remaining = remaining.slice(MAX);
  while (remaining.length > 0) {
    parts.push(" " + remaining.slice(0, MAX - 1));
    remaining = remaining.slice(MAX - 1);
  }
  return parts.join("\r\n");
}

function dateToICS(d: string): string {
  return d.replace(/[-:]/g, "").slice(0, 8) + "T000000";
}

/** Generate a valid ICS calendar string from tasks with dueDate. */
export function tasksToICS(tasks: Task[], productName = "Waymark Tasks"): string {
  const now = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waymark//Tasks//EN",
    foldLine(`X-WR-CALNAME:${escapeICS(productName)}`),
    "CALSCALE:GREGORIAN",
  ];

  const withDates = tasks.filter((t) => t.dueDate && !t.archivedAt);

  for (const task of withDates) {
    const icalDate = dateToICS(task.dueDate!);
    const priorityMap: Record<string, number> = { urgent: 1, high: 3, medium: 5, low: 7 };
    const priority = priorityMap[task.priority] ?? 5;
    const status = task.status === "done" ? "COMPLETED" : task.status === "doing" ? "IN-PROGRESS" : "NEEDS-ACTION";

    lines.push("BEGIN:VEVENT");
    lines.push(foldLine(`UID:${task.id}@waymark`));
    lines.push(`DTSTAMP:${now}`);
    lines.push(`DTSTART;VALUE=DATE:${icalDate.slice(0, 8)}`);
    lines.push(`DTEND;VALUE=DATE:${icalDate.slice(0, 8)}`);
    lines.push(foldLine(`SUMMARY:${escapeICS(task.title)}`));
    if (task.details) lines.push(foldLine(`DESCRIPTION:${escapeICS(task.details)}`));
    lines.push(`PRIORITY:${priority}`);
    lines.push(`STATUS:${status}`);
    if (task.tags.length) lines.push(foldLine(`CATEGORIES:${task.tags.map(escapeICS).join(",")}`));
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

/** Trigger a browser download of the ICS file. */
export function downloadICS(tasks: Task[], filename = "waymark-tasks.ics"): void {
  const ics = tasksToICS(tasks);
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}
