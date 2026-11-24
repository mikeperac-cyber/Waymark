"use strict";

/**
 * Diagnostics are built from counts and paths only. The report is meant to be
 * pasted into a bug report, so it must never contain item titles, URLs or note
 * text — only enough to answer "which build, which profile, how much data, can
 * it read and write it".
 */

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "unknown";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDiagnostics(info) {
  const lines = [
    "Waymark diagnostics",
    "-------------------",
    `Version: ${info.appVersion} (Electron ${info.electron}, Chromium ${info.chrome})`,
    `Platform: ${info.platform}${info.portable ? " — portable" : ""}${
      info.overridden ? " — custom WAYMARK_USER_DATA" : ""
    }`,
    `Data folder: ${info.userDataDir}`,
    `Workspace file: ${info.itemCount === null ? "unreadable" : `${info.itemCount} items`}${
      info.dataSize ? `, ${formatBytes(info.dataSize)}` : ""
    }${info.dataModifiedAt ? `, modified ${info.dataModifiedAt}` : ""}`,
    `Snapshots: ${info.snapshots} (${formatBytes(info.snapshotBytes)})${
      info.newestSnapshotAt ? `, newest ${info.newestSnapshotAt}` : ""
    }`,
    `Last successful write: ${info.lastWriteAt || "none this session"}`,
    "",
    "No workspace content is included in this report.",
  ];
  return lines.join("\n");
}

module.exports = { formatDiagnostics, formatBytes };
