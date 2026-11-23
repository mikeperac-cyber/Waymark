import { describe, it, expect } from "vitest";
import { parseQuickCapture } from "@/lib/nlp";

// Fixed Sunday anchor with hardcoded expectations — no date helpers from the
// modules under test, so a UTC/local timezone regression always fails here.
const REF = "2026-11-22";

describe("parseQuickCapture", () => {
  it("treats a URL as a link regardless of surrounding text", () => {
    const p = parseQuickCapture("check out https://example.com great read");
    expect(p.kind).toBe("link");
    expect(p.url).toBe("https://example.com");
    expect(p.title).toBe("check out great read");
  });

  it("parses note prefix", () => {
    const p = parseQuickCapture("note: buy milk");
    expect(p.kind).toBe("note");
    expect(p.title).toBe("buy milk");
  });

  it("parses reminder phrases", () => {
    const p = parseQuickCapture("remind me to call mom");
    expect(p.kind).toBe("reminder");
    expect(p.title).toContain("call mom");
  });

  it("extracts tags and priority", () => {
    const p = parseQuickCapture("build widget #fun !high");
    expect(p.kind).toBe("task");
    expect(p.tags).toContain("fun");
    expect(p.priority).toBe("high");
    expect(p.title).toBe("build widget");
  });

  it("parses repeat: weekly recurrence", () => {
    const p = parseQuickCapture("gym repeat: weekly");
    expect(p.recurrence).toBe("weekly");
    expect(p.title).toBe("gym");
  });

  it("resolves today / tomorrow / next week / in-N-days against the given reference date", () => {
    expect(parseQuickCapture("x today", REF).dueDate).toBe("2026-11-22");
    expect(parseQuickCapture("x tomorrow", REF).dueDate).toBe("2026-11-23");
    expect(parseQuickCapture("x next week", REF).dueDate).toBe("2026-11-29");
    expect(parseQuickCapture("x in 3 days", REF).dueDate).toBe("2026-11-25");
  });

  it("resolves weekday names to the next occurrence", () => {
    const p = parseQuickCapture("meeting on friday", REF);
    expect(p.dueDate).toBe("2026-11-27");
    expect(new Date(`${p.dueDate}T12:00:00`).getDay()).toBe(5);
  });

  it("falls back to Untitled when only markup tokens are provided", () => {
    const p = parseQuickCapture("#tag");
    expect(p.title).toBe("Untitled");
  });
});
