import type { Priority, TaskRecurrence } from "./types";

export interface ParsedCapture {
  kind: "link" | "task" | "note" | "reminder";
  title: string;
  url?: string | undefined;
  dueDate?: string | undefined;
  priority?: Priority | undefined;
  tags: string[];
  recurrence?: TaskRecurrence | undefined;
  body?: string | undefined;
}

const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const WEEKDAYS = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
const PRIORITY_MAP: Record<string, Priority> = { low: "low", medium: "medium", med: "medium", high: "high", urgent: "urgent" };

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function nextWeekday(from: string, dayName: string): string {
  const target = WEEKDAYS.indexOf(dayName.toLowerCase());
  if (target === -1) return from;
  const d = new Date(from + "T00:00:00");
  const cur = d.getDay();
  const diff = (target - cur + 7) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

/**
 * Parse a natural-language capture string into a structured item.
 *
 * Supported syntax:
 *   !priority        → sets priority (urgent/high/medium/low)
 *   #tag1 #tag2      → adds tags
 *   today / tomorrow / next week / on <weekday> / in <N> days → due date
 *   repeat: daily / weekly / monthly / weekdays → recurrence
 *   http(s)://...    → forces link kind
 *   remind me / remind to → reminder kind
 *   note: / note that → note kind
 */
export function parseQuickCapture(input: string): ParsedCapture {
  let text = input.trim();
  const tags: string[] = [];
  let priority: Priority | undefined;
  let dueDate: string | undefined;
  let recurrence: TaskRecurrence | undefined;
  let kind: ParsedCapture["kind"] = "task";

  // Extract URL early — a URL in the string forces link kind
  const urlMatch = text.match(/https?:\/\/\S+/i);
  let url: string | undefined;
  if (urlMatch) {
    url = urlMatch[0];
    text = text.replace(urlMatch[0], "").trim();
    kind = "link";
  }

  // Extract #tags
  text = text.replace(/#(\w[\w-]*)/g, (_, t: string) => {
    tags.push(t.toLowerCase());
    return "";
  }).trim();

  // Extract !priority
  text = text.replace(/!(\w+)/g, (_, p: string) => {
    const lower = p.toLowerCase();
    if (PRIORITY_MAP[lower]) priority = PRIORITY_MAP[lower];
    return "";
  }).trim();

  // Extract repeat: <type>
  const repeatMatch = text.match(/\b(?:repeat|repeats|recurrence|recur)\s*[:=]?\s*(daily|weekly|monthly|weekdays)\b/i);
  if (repeatMatch) {
    recurrence = repeatMatch[1]!.toLowerCase() as TaskRecurrence;
    text = text.replace(repeatMatch[0], "").trim();
  }

  // Extract date expressions
  const today = todayStr();
  if (/\btoday\b/i.test(text)) {
    dueDate = today;
    text = text.replace(/\btoday\b/gi, "").trim();
  } else if (/\btomorrow\b/i.test(text)) {
    dueDate = addDays(today, 1);
    text = text.replace(/\btomorrow\b/gi, "").trim();
  } else if (/\bnext week\b/i.test(text)) {
    dueDate = addDays(today, 7);
    text = text.replace(/\bnext week\b/gi, "").trim();
  } else if (/\bin (\d+) days?\b/i.test(text)) {
    const m = text.match(/\bin (\d+) days?\b/i)!;
    dueDate = addDays(today, parseInt(m[1]!, 10));
    text = text.replace(m[0], "").trim();
  } else {
    for (const day of WEEKDAYS) {
      const re = new RegExp(`\\b(?:on\\s+)?${day}\\b`, "i");
      if (re.test(text)) {
        dueDate = nextWeekday(today, day);
        text = text.replace(re, "").trim();
        break;
      }
    }
  }

  // Detect kind from keywords
  if (/\bremind\s+(me\s+)?(to|about)\b/i.test(text)) {
    kind = "reminder";
    text = text.replace(/\bremind\s+me\s+/i, "").trim();
  } else if (/\b(?:note|idea|memo|jot)[:\s]/i.test(text)) {
    kind = "note";
    text = text.replace(/\b(?:note|idea|memo|jot)\s*[:]\s*/i, "").trim();
  }

  // If we got a URL, kind is always link (overrides keyword detection)
  if (url) kind = "link";

  // Clean up leftover whitespace
  const title = text.replace(/\s+/g, " ").trim();

  return { kind, title: title || "Untitled", url, dueDate, priority, tags, recurrence, body: kind === "note" ? text : undefined };
}
