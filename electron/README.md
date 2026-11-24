# Waymark for Windows

## Deliverables
- **`Waymark-Portable-x64.exe`** — Single-file standalone portable executable. Copy anywhere and double-click to run; no installation required.
- **`Waymark-Setup-x64.exe`** — Windows installer with Start Menu and Desktop shortcuts.
- **`release/win-unpacked/Waymark.exe`** — Unpacked instant-launch desktop folder (a root-level `Waymark-win32-x64/` folder is also accepted by `desktop:package`).

## Rebuilding from Source
1. `bun run desktop:package` — builds the renderer, the unpacked app (when missing), `app.asar`, the `.exe` icon/version metadata and both deliverables. `bun run desktop:dist` still exists if you only want `release/win-unpacked/`.
2. `bun run desktop:smoke` — launches the packaged app against a throwaway profile and asserts it renders without errors.

## Data & Privacy
All data is stored offline in `workspace.json` inside the Waymark user-data directory: `%APPDATA%\Waymark\workspace.json` for an installed build. Export or import a JSON backup anytime from **Settings**; imports default to a merge.

- A **portable** build writes to `Waymark Data` next to the `.exe`, keeping it separate from an installed copy (including the single-instance lock).
- `%APPDATA%\Waymark\backups` keeps the 10 newest snapshots plus one per day for 30 days, and a `workspace-pre-wipe-*.json` snapshot before any write that would empty the workspace.
- `%APPDATA%\Waymark\waymark.log` holds main-process and renderer errors (rotated at 512 KB, no workspace content). Settings → Troubleshooting can open the folder or copy a diagnostics report.

## Deep links
`waymark:add?url=<encoded https URL>` opens Waymark with the capture dialog prefilled. The `waymark` protocol is registered by the installer and on first run of the portable build. A plain `https://…` command-line argument does the same, and launching a second copy forwards its argument to the running window.

## Development & testing
- Isolate the profile/data directory: `WAYMARK_USER_DATA=C:\tmp\wm bun run desktop:dev`
- Attach a CDP debugger to an installed build: launch it with `--remote-debugging-port=9444`
- Main-process policy modules live in `electron/lib/` and are unit-tested from `src/test/electron-main.test.ts`.
