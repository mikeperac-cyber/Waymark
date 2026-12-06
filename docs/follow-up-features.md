# Follow-up feature map

Waymark implements the 15 follow-up roadmap ideas with local-first data and documented fallbacks.

| # | Feature | Data/API | Route/UI | Tests |
|---|---|---|---|---|
| 1 | Command palette / quick capture | `src/lib/nlp.ts`, `src/lib/types.ts` | `src/components/shell.tsx`, `src/components/quick-capture-overlay.tsx` | `src/test/nlp.test.ts`, `src/test/search.test.ts` |
| 2 | Daily dashboard | `src/lib/health.ts` | `src/routes/index.tsx` | `src/test/followups.test.ts` |
| 3 | Browser capture fallback | `src/routes/capture.tsx` | `/capture`, settings capture guidance | `src/test/mission-followups.test.ts` |
| 4 | Recurring tasks/reminders | `src/lib/store.ts` | `/tasks`, `/reminders` | `src/test/workspace.test.ts` |
| 5 | Link health and duplicates | `src/lib/link-health.ts`, `src/lib/merge.ts` | `/links`, `/match` | `src/test/followups.test.ts` |
| 6 | Knowledge graph/backlinks | `src/lib/related.ts` | `src/components/related-items.tsx` | `src/test/followups.test.ts` |
| 7 | AI action extraction | `src/lib/ai/*` | `/ai`, item AI menus | `src/test/ai.test.ts` |
| 8 | Automation rules | `src/lib/automation.ts` | `/automation` | `src/test/mission-followups.test.ts` |
| 9 | Version history | `src/lib/version-history.ts` | `/history` | `src/test/mission-followups.test.ts` |
| 10 | App lock | `src/lib/app-lock.ts` | Settings security section | `src/test/mission-followups.test.ts` |
| 11 | Encrypted backup/optional sync | `src/lib/crypto.ts`, `src/lib/sync.ts` | Settings sync section | `src/test/followups.test.ts` |
| 12 | Rich import/export | `src/lib/backup.ts`, `src/lib/importers.ts` | Settings workspace section | `src/test/workspace.test.ts` |
| 13 | Focus mode/timeboxing | `src/lib/focus.ts` | `/focus` | `src/test/workspace.test.ts` |
| 14 | Mobile/PWA companion | `public/manifest.webmanifest`, `public/sw.js` | responsive shell | browser registration in `src/desktop.tsx` |
| 15 | Onboarding/empty states | `src/components/onboarding.tsx` | shell onboarding | `src/test/*` smoke coverage |

## Browser capture fallback

A full browser extension is not bundled. Use the in-app capture route:

- Open `#/capture?title=...&url=https://...` in Waymark.
- Or add a bookmarklet that navigates to `http://127.0.0.1:<port>/capture?url=` + `encodeURIComponent(location.href)`.

Optional sync stays local-first: exports and encrypted snapshots are available without a network service. If a hosted sync service is unavailable, use Settings → Sync & Snapshots export/import.