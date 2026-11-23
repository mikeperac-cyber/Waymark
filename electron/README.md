# Waymark for Windows

## Deliverables
- **`Waymark-Portable-x64.exe`** — Single-file standalone portable executable. Copy anywhere and double-click to run; no installation required.
- **`Waymark-Setup-x64.exe`** — Windows installer with Start Menu and Desktop shortcuts.
- **`release/win-unpacked/Waymark.exe`** — Unpacked instant-launch desktop folder (a root-level `Waymark-win32-x64/` folder is also accepted by `desktop:package`).

## Rebuilding from Source
1. Build the renderer: `bun run desktop:build`
2. Produce the unpacked app at `release/win-unpacked/`: `bun run desktop:dist` (a root-level `Waymark-win32-x64/` folder is also auto-detected by step 3)
3. Rebuild all `.exe` deliverables: `bun run desktop:package` (requires step 2)

## Data & Privacy
All data is stored offline in `workspace.json` inside Electron's Waymark user-data directory (`%APPDATA%\Waymark\workspace.json`). You can export or import a JSON backup anytime from **Settings**.

## Development & testing
- Isolate the profile/data directory: `WAYMARK_USER_DATA=C:\tmp\wm bun run desktop:dev`
- Attach a CDP debugger to an installed build: launch it with `--remote-debugging-port=9444`
