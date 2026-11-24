"use strict";

/**
 * Workspace payload validation and the destructive-wipe guard.
 *
 * The renderer is trusted, but a bug that hydrates an empty default workspace
 * (failed read, partial migration, broken import) will happily serialise it and
 * ask to save. Format checks alone cannot catch that: an empty workspace is a
 * perfectly valid payload. This module answers the second question the main
 * process needs to ask before it overwrites the file — "would this write throw
 * away every item we currently have on disk?" — so the caller can quarantine a
 * snapshot first.
 */

const MAX_PAYLOAD_BYTES = 50 * 1024 * 1024;

/** Collections the main process refuses to accept as anything but an array. */
const REQUIRED_COLLECTIONS = ["links", "tools", "tasks", "notes", "reminders", "docs"];

/** Every collection that counts towards "the user has data". */
const COUNTED_COLLECTIONS = [
  ...REQUIRED_COLLECTIONS,
  "focusSessions",
  "journalEntries",
  "toolComparisons",
  "habits",
];

function unwrap(parsed) {
  return parsed && typeof parsed === "object" && parsed.data ? parsed.data : parsed;
}

function validateWorkspaceJson(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_PAYLOAD_BYTES) {
    throw new Error("Invalid workspace payload");
  }
  const parsed = JSON.parse(value);
  const data = unwrap(parsed);
  if (!data || typeof data !== "object") throw new Error("Invalid workspace payload");
  for (const key of REQUIRED_COLLECTIONS) {
    if (!Array.isArray(data[key])) throw new Error("Invalid workspace payload");
  }
}

/**
 * Total number of persisted items. Returns null when the payload cannot be
 * counted (invalid JSON, wrong shape) so callers never treat "unparseable" as
 * "empty" and skip the guard.
 */
function countWorkspaceItems(value) {
  if (typeof value !== "string" || value.length === 0) return null;
  let data;
  try {
    data = unwrap(JSON.parse(value));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  let total = 0;
  for (const key of COUNTED_COLLECTIONS) {
    const list = data[key];
    if (Array.isArray(list)) total += list.length;
  }
  return total;
}

/**
 * True when a write would replace a non-empty workspace with one that has no
 * items at all. Only the unambiguous case is flagged: settings-only changes,
 * partial deletions and invalid payloads all return false.
 */
function isDestructiveWipe(previousValue, nextValue) {
  if (typeof previousValue !== "string" || previousValue.length === 0) return false;
  const before = countWorkspaceItems(previousValue);
  const after = countWorkspaceItems(nextValue);
  if (before === null || after === null) return false;
  return before > 0 && after === 0;
}

module.exports = {
  MAX_PAYLOAD_BYTES,
  REQUIRED_COLLECTIONS,
  COUNTED_COLLECTIONS,
  validateWorkspaceJson,
  countWorkspaceItems,
  isDestructiveWipe,
};
