# Follow-up feature map

Waymark tracks the 15 follow-up roadmap ideas below with local-first data and documented fallbacks. Every live row is implemented; rows marked removed stay listed so the reasoning is not lost. All live rows were exercised in the running desktop build, except the AI row, which needs a provider key before it will run any action.

| # | Feature | Data/API | Route/UI | Tests |
|---|---|---|---|---|
| 1 | Command palette / quick capture | `src/lib/nlp.ts`, `src/lib/types.ts` | `src/components/shell.tsx`, `src/components/quick-capture-overlay.tsx` | `src/test/nlp.test.ts`, `src/test/search.test.ts` |
| 2 | Daily dashboard | `src/lib/health.ts` | `src/routes/index.tsx` | `src/test/followups.test.ts` |
| 3 | Browser capture fallback | `src/lib/capture.ts`, `src/lib/protocol.ts` | `src/routes/capture.tsx`, Settings → Browser capture | `src/test/capture.test.ts`, `src/test/electron-main.test.ts` |
| 4 | Recurring tasks/reminders | `src/lib/store.ts` | `/tasks`, `/reminders` | `src/test/workspace.test.ts` |
| 5 | Link health and duplicates | `src/lib/link-health.ts`, `src/lib/merge.ts` | `/links`, `/match` | `src/test/followups.test.ts` |
| 6 | Knowledge graph/backlinks | `src/lib/relationships.ts` | `src/components/related-items.tsx` | `src/test/followups.test.ts` |
| 7 | AI action extraction | `src/lib/ai/*` | `/ai`, item AI menus | `src/test/ai.test.ts` |
| 8 | Automation rules | removed (bulk actions on lists cover this) | — | — |
| 9 | Version history | removed (undo stack + rolling backups + quarantine snapshots cover this) | — | — |
| 10 | App lock | `src/lib/app-lock.ts` | Settings security section | `src/test/mission-followups.test.ts` |
| 11 | Encrypted backup/optional sync | `src/lib/crypto.ts`, `src/lib/sync.ts` | Settings sync section | `src/test/followups.test.ts` |
| 12 | Rich import/export | `src/lib/backup.ts`, `src/lib/bookmarks.ts` | `src/components/export-import-panel.tsx` | `src/test/workspace.test.ts` |
| 13 | Focus mode/timeboxing | `src/lib/store.ts`, `src/lib/types.ts` | `src/routes/focus.tsx` | `src/test/workspace.test.ts` |
| 14 | Mobile/PWA companion | removed (desktop app: no manifest or service worker) | — | — |
| 15 | Onboarding/empty states | `src/components/shell.tsx` | shell onboarding tour and empty states | UI-only (empty states are rendered, not unit tested) |

## Status

Every row that is not marked removed is implemented and was exercised in the running app during the last pass:

- Command palette (Ctrl/Cmd+K filtering, Escape) and quick capture (link, task, note, reminder) open and save; a link field also accepts "Title https://…" and bare addresses.
- The dashboard renders health counts and opens its drag-to-reorder Customize mode.
- `/capture?url=…` saves the link and returns to the dashboard; Settings → Browser capture shows the bookmarklet and the `waymark:add` deep link.
- Recurring tasks roll forward on completion (a weekly task completed today schedules the next week); repeating reminders reschedule from now.
- Link health, duplicate detection and the merge dialog archive the copy instead of deleting it.
- Related items and the notes graph toggle; search operators and the quick-look lane are covered below.
- App lock hashes with PBKDF2, rejects a wrong password and unlocks with the right one.
- Backup export, encrypted export, bookmarks HTML import/export, ICS export and snapshot export are all available in Settings.
- Focus mode counts down, pauses and resumes; onboarding walks its four steps and records completion.
- AI actions (row 7) are implemented and covered by the AI test suite, but cannot run in a browser preview: they call the desktop bridge and need a provider key configured in Settings → AI.

## Search operators

`src/lib/search.ts` parses a few operators out of the same search box: `tag:work` (or `#work`) limits to a tag, `type:task` (or `is:task`) limits to a collection, `"exact phrase"` requires the phrase, and `-word` excludes matches. Filter-only queries such as `tag:work` return every tagged item.

## Quick-look lane

The peek drawer (`src/components/item-peek.tsx`) walks the current collection newest-first using `src/lib/peek.ts`: the ‹ › buttons and the left/right arrow keys move between live items, with archived items left out.

## Browser capture fallback

A full browser extension is not bundled. Use the in-app capture route:

- Open `#/capture?title=...&url=https://...` in Waymark.
- Or add a bookmarklet that navigates to `http://127.0.0.1:<port>/capture?url=` + `encodeURIComponent(location.href)`.

Optional sync stays local-first: exports and encrypted snapshots are available without a network service. If a hosted sync service is unavailable, use Settings → Sync & Snapshots export/import.
