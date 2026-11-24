"use strict";

const path = require("node:path");

/**
 * Where this process keeps its data.
 *
 * electron-builder's portable target sets PORTABLE_EXECUTABLE_DIR. A portable
 * copy that silently shares %APPDATA%\Waymark with an installed copy is not
 * portable: it reads and writes someone else's workspace, and because Electron
 * keys the single-instance lock on the user-data directory, launching it can
 * summon the installed window instead. Give the portable build its own folder
 * next to the executable.
 */
function resolveUserData(defaultDir, env = process.env) {
  const override = env.WAYMARK_USER_DATA;
  if (override && override.trim()) {
    return { dir: override, portable: false, overridden: true };
  }
  const portableDir = env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir && portableDir.trim()) {
    return {
      dir: path.join(portableDir, "Waymark Data"),
      portable: true,
      overridden: false,
    };
  }
  return { dir: defaultDir, portable: false, overridden: false };
}

module.exports = { resolveUserData };
