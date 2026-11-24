"use strict";

/**
 * Snapshot retention.
 *
 * Counting files is the wrong axis: a renderer stuck in a default/empty state
 * writes snapshots every 30 s, so "keep the newest 10" can erase months of
 * history within minutes. Retention is therefore layered:
 *
 *   - the newest RECENT_KEEP snapshots, always;
 *   - the newest snapshot of each UTC day, for DAILY_KEEP_DAYS days;
 *   - every "pre-wipe" quarantine snapshot for DAILY_KEEP_DAYS days.
 */

const RECENT_KEEP = 10;
const DAILY_KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
const PRE_WIPE_MARKER = "-pre-wipe-";

function isSnapshotName(name) {
  return typeof name === "string" && name.startsWith("workspace-") && name.endsWith(".json");
}

/** Unique snapshot filename for `stamp`, appending -2, -3… when it already exists. */
function backupFileName(stamp, exists) {
  let name = `workspace-${stamp}.json`;
  let suffix = 2;
  while (exists(name)) name = `workspace-${stamp}-${suffix++}.json`;
  return name;
}

function preWipeFileName(stamp, exists) {
  let name = `workspace-pre-wipe-${stamp}.json`;
  let suffix = 2;
  while (exists(name)) name = `workspace-pre-wipe-${stamp}-${suffix++}.json`;
  return name;
}

function utcDay(ms) {
  return Math.floor(ms / DAY_MS);
}

/**
 * Decide which snapshots to delete.
 * @param {{ name: string, mtime: number }[]} snapshots
 * @param {number} now
 * @param {{ recentKeep?: number, dailyKeepDays?: number }} [options]
 * @returns {{ name: string, mtime: number }[]} entries to unlink
 */
function selectBackupsToDelete(snapshots, now = Date.now(), options = {}) {
  const recentKeep = Number.isFinite(options.recentKeep) ? options.recentKeep : RECENT_KEEP;
  const dailyKeepDays = Number.isFinite(options.dailyKeepDays) ? options.dailyKeepDays : DAILY_KEEP_DAYS;
  const cutoff = now - dailyKeepDays * DAY_MS;

  const valid = (snapshots || [])
    .filter((s) => s && isSnapshotName(s.name) && Number.isFinite(s.mtime))
    .sort((a, b) => b.mtime - a.mtime);

  const keep = new Set();
  for (const snapshot of valid.slice(0, Math.max(0, recentKeep))) keep.add(snapshot.name);

  const seenDays = new Set();
  for (const snapshot of valid) {
    if (keep.has(snapshot.name)) continue;
    const isPreWipe = snapshot.name.includes(PRE_WIPE_MARKER);
    const day = utcDay(snapshot.mtime);
    const withinWindow = snapshot.mtime >= cutoff;
    if (isPreWipe && withinWindow) {
      keep.add(snapshot.name);
      continue;
    }
    if (withinWindow && !seenDays.has(day)) {
      seenDays.add(day);
      keep.add(snapshot.name);
    }
  }

  return valid.filter((s) => !keep.has(s.name));
}

module.exports = {
  RECENT_KEEP,
  DAILY_KEEP_DAYS,
  PRE_WIPE_MARKER,
  isSnapshotName,
  backupFileName,
  preWipeFileName,
  selectBackupsToDelete,
};
