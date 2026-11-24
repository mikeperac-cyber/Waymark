#!/usr/bin/env node
/**
 * Persistence benchmark.
 *
 * Every mutation serialises the whole workspace and the main process re-parses
 * it to validate the payload, so the JSON round-trip is the cost that decides
 * whether a large workspace feels slow. This measures that round-trip plus the
 * main-process payload checks at a few realistic sizes.
 *
 * Usage: bun scripts/bench-workspace.mjs [items]
 */
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const { validateWorkspaceJson, countWorkspaceItems } = require(path.join(rootDir, "electron", "lib", "payload.cjs"));

const TOTAL = Number(process.argv[2]) || 20_000;
const now = new Date().toISOString();

function makeLink(i) {
  return {
    id: `link-${i}`,
    url: `https://example.com/article/${i}?ref=benchmark`,
    title: `Benchmarked article number ${i}`,
    description: "A representative description of a saved link, with a sentence or two of text.",
    notes: "",
    tags: i % 3 === 0 ? ["research", "reading"] : ["inbox"],
    toolIds: [],
    status: "inbox",
    favorite: false,
    visits: 0,
    lastVisitedAt: null,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    preview: "",
  };
}

function makeTask(i) {
  return {
    id: `task-${i}`,
    title: `Task ${i} with a reasonably long title`,
    notes: "",
    status: i % 4 === 0 ? "done" : "todo",
    priority: "medium",
    dueDate: null,
    parent: null,
    tags: ["benchmark"],
    subtasks: [],
    dependencies: [],
    recurrence: "none",
    recurrenceGroupId: null,
    timeSpentMinutes: 0,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    completedAt: null,
  };
}

const half = Math.floor(TOTAL / 2);
const workspace = {
  version: 2,
  links: Array.from({ length: half }, (_, i) => makeLink(i)),
  tools: [],
  tasks: Array.from({ length: TOTAL - half }, (_, i) => makeTask(i)),
  notes: [],
  reminders: [],
  docs: [],
  focusSessions: [],
  journalEntries: [],
  toolComparisons: [],
  habits: [],
  settings: {},
  dismissedMatches: [],
  onboarded: true,
};

function time(label, fn, runs = 5) {
  fn(); // warm up
  const samples = [];
  for (let i = 0; i < runs; i += 1) {
    const started = performance.now();
    fn();
    samples.push(performance.now() - started);
  }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)];
  console.log(`${label.padEnd(34)} ${median.toFixed(1)} ms (median of ${runs})`);
  return median;
}

const payload = JSON.stringify(workspace);
const sizeMb = Buffer.byteLength(payload, "utf8") / (1024 * 1024);

console.log(`Items: ${TOTAL}  Payload: ${sizeMb.toFixed(2)} MB\n`);
const stringifyMs = time("renderer JSON.stringify", () => JSON.stringify(workspace));
const parseMs = time("main-process JSON.parse", () => JSON.parse(payload));
const validateMs = time("main-process validate", () => validateWorkspaceJson(payload));
const countMs = time("main-process item count", () => countWorkspaceItems(payload));

const perWrite = stringifyMs + validateMs + countMs;
console.log(`\nSerialisation + validation per write: ${perWrite.toFixed(1)} ms`);
console.log(
  parseMs + validateMs > 40
    ? "Verdict: heavy enough to consider per-collection writes before the workspace reaches this size."
    : "Verdict: comfortably under the 80 ms save debounce; full-document writes are fine at this size.",
);
