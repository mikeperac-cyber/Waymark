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

All data is stored offline in `%APPDATA%\Waymark\workspace.json` (rolling snapshots under `%APPDATA%\Waymark\backups`). Nothing leaves the machine. Diagnostic messages go to `%APPDATA%\Waymark\waymark.log`, which rotates to `waymark.log.1` at 512 KB and never contains workspace content.

- **Portable builds** keep their data in a `Waymark Data` folder next to the `.exe` instead of `%APPDATA%`, so a copy on a USB stick never reads or writes the installed profile.
- **Testing** can isolate a profile with `WAYMARK_USER_DATA=<dir>`.
- **Snapshots** keep the 10 most recent plus one per day for 30 days. A write that would empty the workspace is preceded by a `workspace-pre-wipe-*.json` quarantine snapshot, so "everything disappeared" is recoverable from Settings.
- **Importing** a backup or snapshot offers a merge (add items newer than yours, never delete) as the default action; replacing is a separate, explicit choice.

See [electron/README.md](electron/README.md) for the desktop-specific details.

## Permanent `.exe` Deliverables

- **`Waymark-Portable-x64.exe`** — Standalone single-file portable Windows executable. Move or copy this single `.exe` anywhere and launch it without installing.
- **`Waymark-Setup-x64.exe`** — Permanent Windows installer (NSIS) that installs Waymark with Start Menu and Desktop shortcuts.
- **`release/win-unpacked/Waymark.exe`** — Unpacked instant-launch desktop executable folder (a root-level `Waymark-win32-x64/` folder is also recognized by `desktop:package`).

## Rebuilding from Source

```bash
# Run unit tests and the type check
bun run ci

# Rebuild everything: renderer, app.asar, waymark.exe metadata, and both .exe deliverables
bun run desktop:package

# Smoke-test the packaged app (launches it against a throwaway profile over CDP)
bun run desktop:smoke
bun run desktop:smoke "release/win-unpacked/Waymark.exe"
```

`desktop:package` builds `release/win-unpacked/` itself when it is missing, so a clean checkout needs one command. `bun run desktop:dist` still produces just the unpacked app.

`version` in `package.json` is the single source of truth: `scripts/rebuild-exe.mjs` reads it for the bundled `app.asar` manifest and the `.exe` file/product version, so bumping `package.json` is the only release step.

## Testing and measurement

```bash
bun run desktop:smoke            # packaged build: title, mount, bridge, errors, crash log
bun run bench:workspace          # persistence cost for 20,000 items
bun run bench:workspace 50000    # …or another size
```

The benchmark currently measures ~36 ms of serialisation plus payload validation per save at 20,000 items (7.7 MB), which is inside the 80 ms save debounce; full-document writes are deliberate rather than accidental.

## Signing and updates

The build is unsigned, so Windows SmartScreen warns on first launch of both `.exe` files. electron-builder already honours the standard certificate variables — set `CSC_LINK` (path or base64 `.pfx`) and `CSC_KEY_PASSWORD` in the environment and `desktop:package` signs the executables without any config change.

Automatic updates are **not** implemented deliberately: an unsigned auto-updater is worse than none. Wiring `electron-updater` requires, in this order:

1. a code-signing certificate (removes SmartScreen and makes update signatures meaningful);
2. a publish channel in `build.publish` (GitHub Releases, S3 or a generic HTTPS host) that also emits `.blockmap`/`.zip` artifacts;
3. a signed, tested install-then-update round trip before enabling it for users.

## Repository housekeeping

The root-level `_install.ps1`, `_run_installed.ps1`, `_start_build.ps1`, and `_pkg.cmd` scripts are machine-local packaging conveniences, not part of the official build, and are ignored by git. So are session logs (`*.log`, `*.err`, `*.out`) and `package-lock.json` — the project uses `bun.lock`.
