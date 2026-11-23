# Waymark — Personal Offline Workspace (Windows x64)

Waymark is a fast, local-first Windows desktop workspace for organizing saved links, planning and evaluating tools, and tracking actionable steps, tasks, notes, and reminders.

## Setup

Requires [bun](https://bun.sh). Install dependencies with:

```bash
bun install
```

## Development

```bash
bun run desktop:dev   # build the renderer and launch the Electron app
bun run typecheck     # tsc --noEmit
bun run test          # vitest unit tests (test:watch / test:coverage also available)
bun run ci            # typecheck + tests
```

## Data location & privacy

All data is stored offline in `%APPDATA%\Waymark\workspace.json` (rolling snapshots under `%APPDATA%\Waymark\backups`). Nothing leaves the machine. Set `WAYMARK_USER_DATA=<dir>` to run against an isolated profile. See [electron/README.md](electron/README.md).

## Permanent `.exe` Deliverables

- **`Waymark-Portable-x64.exe`** — Standalone single-file portable Windows executable. Move or copy this single `.exe` anywhere and launch it without installing.
- **`Waymark-Setup-x64.exe`** — Permanent Windows installer (NSIS) that installs Waymark with Start Menu and Desktop shortcuts.
- **`release/win-unpacked/Waymark.exe`** — Unpacked instant-launch desktop executable folder (a root-level `Waymark-win32-x64/` folder is also recognized by `desktop:package`).

## Rebuilding from Source

```bash
# Run unit tests
bun run test

# Build optimized renderer bundle
bun run desktop:build

# Produce the unpacked app at release/win-unpacked/ (required before desktop:package)
bun run desktop:dist

# Rebuild app.asar, Waymark.exe, Waymark-Portable-x64.exe, and Waymark-Setup-x64.exe
# (auto-detects release/win-unpacked/ or Waymark-win32-x64/; fails if neither exists)
bun run desktop:package
```

When cutting a release, bump `version` in `package.json` **and** the version strings in `scripts/rebuild-exe.mjs` (`appPkg.version` and the rcedit `file-version`/`product-version`) so they stay in sync.

The root-level `_install.ps1`, `_run_installed.ps1`, `_start_build.ps1`, and `_pkg.cmd` scripts are machine-local packaging conveniences, not part of the official build.
