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

## AI features (bring your own key)

Waymark ships ten premium AI features. Every one is opt-in per action: nothing is sent anywhere until you press its button, and every result can be edited, discarded or kept as a note/document/task. Configure a provider in **Settings → AI** and open **AI Studio** (`/ai`).

| # | Feature | What it does |
| --- | --- | --- |
| 1 | Workspace Copilot | Chat that answers from a snapshot of your open tasks, deadlines, links, tools, notes and habits. |
| 2 | Smart Capture | Turns one messy sentence into a task, note or link with title, tags, priority and due date filled in. |
| 3 | Summarize & Tag | Writes the missing description and consistent tags for any link, tool, note or document. |
| 4 | Task Breakdown | Splits a task into 3–6 ordered subtasks and adds the ones you keep. |
| 5 | Tool Verdict | Compares two tools in your library against your criteria and recommends one. |
| 6 | Weekly Digest | Narrates a week of local counts (completed, overdue, focus time, moods) into wins, risks and next actions. |
| 7 | Related Items | Shortlists candidates locally, then explains which items genuinely connect to one you pick. |
| 8 | Journal Reflection | Reflects patterns across recent journal entries and appends the result to today's entry. |
| 9 | Plan My Day | Timeboxes open tasks into a realistic day between your working hours. |
| 10 | Writing Studio | Summarize, tighten, expand, re-tone or extract action items, then save as a note or document. |

### Providers

The BYOK layer supports 22 providers across five wire formats — OpenAI, Anthropic, Google Gemini, Azure OpenAI, OpenRouter, Groq, Mistral, Cohere, DeepSeek, xAI, Together, Fireworks, Perplexity, Cerebras, DeepInfra, Hyperbolic, Nebius, Ollama, LM Studio, vLLM, plus an **OpenAI-compatible gateway** and a free-form **custom provider** for any other `/v1` endpoint. Model ids are free text; the built-in lists are suggestions.

Requests are made by the Electron main process (`electron/lib/ai.cjs`), so the key never reaches page JavaScript and CORS never applies. Keys live in `%APPDATA%\Waymark\ai-keys.json`, encrypted with the Windows keychain through Electron `safeStorage` (falling back to base64 with a warning when no keychain is available) — never in `workspace.json`, so backups and exports cannot leak them. Plain `http` base URLs are refused except for loopback, `.local` and private LAN ranges, which keeps local runtimes usable without sending a key in clear text across the internet.

### How the AI layer behaves

- **Inline actions.** Every item card (links, tools, tasks, notes, documents) carries an **AI** button with the actions that fit that item — summarize and tag, break into subtasks, find connections, rewrite the text — and the command palette (`Ctrl+K`) lists all ten features. The `/ai` Studio is the place for whole-workspace work, not the only way in.
- **AI inside the editors.** Every long-text field carries the same **AI** menu: notes, documents, journal entries, task details, link notes, tool descriptions, tool steps and reminders. It can improve, shorten, expand, change tone, fix spelling, continue, outline, brainstorm, suggest a title, draft task details from a title, and build or reshape a sheet. A change to a short selection or a single cell applies in place with an **Undo**; anything that rewrites a whole body or reshapes a sheet opens a diff or sheet preview first. Accepted edits are recorded per item, so the original can be restored after the toast is gone, and the field is left alone if it changed by hand since.
- **Context, voice and cost.** Editor prompts include the item's tags, parent, cross-linked notes and nearby work, plus an optional description of how you write and short samples of text you kept. Actions run on three model tiers (fast for spelling and titles, standard for rewrites, deep for expand and brainstorm), configurable in Settings → AI. Long notes are diffed paragraph by paragraph, output budgets scale with the input, a sheet longer than 40 rows is edited in row windows, and an answer that hits the limit says so instead of being applied silently.
- **Apply, then undo.** Structured results (tags, subtasks, planned tasks) are written in a single store commit, so one **Undo** reverses the whole result. Nothing is applied without the button being pressed.
- **Streaming and cancellation.** OpenAI-compatible, Anthropic and Google responses stream token by token with a **Stop** button; Cohere falls back to a single response. Rate limits and 5xx responses are retried twice, honouring `Retry-After`.
- **Spend ledger.** Token counts reported by the provider (estimated at ~4 characters per token when omitted) are kept locally per call, with an estimated USD cost per provider. Local runtimes are costed at zero, and an unknown gateway says "cost unknown" instead of inventing a price.
- **Per-feature models.** Any feature can use a different model from the shared one, and editor actions can pick a model per tier, which is how you keep bulk tagging and spellcheck on a cheap model and writing on a strong one.
- **Batch actions.** Two or more selected notes can be combined or summarized into a note; a board column can be turned into a plan of real tasks; the archive can be reviewed for what is worth keeping, without deleting anything. Every batch result is a proposal until you save it.
- **History.** Copilot conversations and saved results live in the workspace, so leaving the Studio no longer discards them.
- **Privacy preview.** The Studio spells out what each feature sends, and labels the provider as *on this machine* or *cloud API*. Every editor menu can show the exact payload, with an option to mask links, emails and long numbers first. Workspace text is framed as untrusted data in every system prompt, so a hostile link title or note body cannot turn into instructions.

Reasoning models (`o1`/`o3`/`o4`/`gpt-5`) get `max_completion_tokens` and no `temperature`, because they reject anything else.

### Verifying the AI build

```bash
bun run ci                      # typecheck + tests, including the credential-free end-to-end AI suite
bun scripts/ai-stub-server.mjs  # optional: local OpenAI-compatible stub (models + SSE) for manual checks
bun run desktop:smoke           # packaged app: bridge, key file, every screen, no live spend
bun run desktop:verify          # package, install silently, hash-check and smoke the installed app
WAYMARK_AI_LIVE=ollama bun run ai:live   # optional: one real completion against a local model
```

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
