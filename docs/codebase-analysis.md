# Waymark codebase analysis — bugs, improvements, next steps

## Summary judgment

Waymark is a mature, well-structured local-first desktop app (React 19 + Zustand + Electron) with unusually thorough data-safety engineering (normalization, merge, snapshots, quarantine). The biggest risks are (1) persistence race conditions around the debounced async write path, (2) unsafe casts/missing validation at IPC and merge boundaries, and (3) incomplete normalization for later collections/AI data. Security posture in the main process is mostly sound (no eval/exec) but IPC sender validation and path traversal hygiene are inconsistent.

## Bugs and issues found

### Persistence (src/lib/store.ts)
- Debounce race: `persist()` overwrites `pendingFlushData` and reschedules `flushTimer` (lines 300-329). Several actions bypass `commit` and call `persist(next)` directly (completeFocusSession, saveJournalEntry, addToolComparison, habits, updateToolComparison, etc.), so a pending debounced write can be clobbered; an in-flight `writeWorkspaceAsync` promise can resolve after a newer write is scheduled with no staleness check.
- `flushPendingPersistence` (273-293) calls sync `desktop.writeWorkspace`, which may be undefined when only the async API exists → throws into catch → false `reportSaveFailure`.
- `beforeunload`/`pagehide` listeners registered once at module load (295-298) with no teardown → leaks in HMR/tests.
- Module-level globals `pendingFlushData`/`flushTimer`/`saveRetryTimer` (42-47) never reset.
- `restoreFromBackup` (503-524) flips `persistenceBlocked` and calls `persist(data)` without clearing a pending timer/flush data first.
- Incomplete normalization: `focusSessions`, `journalEntries`, `toolComparisons`, `habits`, AI arrays only Array.isArray-checked (172-179); `tools.steps`, `docs.sheets/tables/attachments` not normalized. Many `as` casts (normalizeParent, normalizeTaskDeep) silence shape errors.
- `dismissLoadError` (526-535) resets to emptyWorkspace but keeps undo stack referencing blocked data.

### Migrations (src/lib/migrations.ts)
- `CORE_COLLECTIONS`/`LATER_COLLECTIONS` (13-26) cover only 10 collections; `aiUsage`, `aiOutputs`, `aiConversations`, `aiEdits` never ensured; `onboarded` not re-checked in v2.
- Shallow copy `{ ...raw }` (61) shares nested arrays/objects; migrations mutate in place.
- `data as unknown as WorkspaceData` (77) returned without validating collection element shapes.
- No per-step version bookkeeping; partial migration leaves object in inconsistent state.

### Merge (src/lib/merge.ts)
- `mergeCollection` assumes arrays (62,67,70); `local.map(...)` throws if either is undefined. `mergeWorkspaces` casts `local[key]`/`incoming[key]` without guards (96).
- Only 10 `COLLECTIONS` merged; AI history silently dropped (incoming loses to local spread).
- Duplicate local ids collapse in `indexById` (67) while `merged` keeps duplicates.
- `data.version = Math.max(...)` (106) can preserve an incoming version newer than this build.

### Backup (src/lib/backup.ts)
- `(raw as { data?: unknown })?.data ?? raw` (40) mishandles falsy `data`.
- `guardList` returns `list.filter(...) as T[]` (13-16) with no runtime proof of T.
- Post-migration array checks cover only 6 `COLLECTION_KEYS`; later collections/AI not shape-validated (44,51-68).
- Settings merge (83-91) spreads `w.settings` (may carry undefined); `ai`/`tagColors`/`appLock` not normalized here.
- `downloadTextFile` revokes object URL after fixed 5s (106) → accumulation under rapid exports.

### Platform (src/lib/platform.ts)
- `v as WriteResult` / `v as ReadWorkspaceResult` (28-44) without structural validation.
- `openUrl` calls `window.open` in non-Electron branch without checking `window` exists (146-150).

### Electron main process (electron/main.cjs, electron/lib/*.cjs)
- Missing sender validation on most IPC handlers (workspace:read/write/write-async, backup:*, diagnostics:*, ai:*, quick-capture:*, clipboard-poll:*, window:*, external:open, notification:show, settings:tray/login). Only dialog:open-file, file:open-document, file:save-text check sender.
- Path traversal: `isSnapshotName` (rotation.cjs:20) loose (`startsWith("workspace-") && endsWith(".json")`), no `..`/separator rejection; used by pruneBackups/diagnosticsInfo → deletion/stat traversal risk. backup:read uses stricter regex → inconsistency.
- `resolveUserData` (paths.cjs:15-28) accepts `WAYMARK_USER_DATA`/`PORTABLE_EXECUTABLE_DIR` verbatim with no normalization.
- `validateWorkspaceJson` (payload.cjs:33) has no JSON depth limit → DoS/stack overflow.
- `ai.cjs`: `clearKey` (802) does not validate providerId (unlike setKey); `keyStatus` (785) exposes all keys without provider validation.
- `normalizeBaseUrl` (ai.cjs:151-171) returns trimmed raw string; `buildRequest` (203-289) concatenates directly → query/fragment/userinfo injection.
- `chat` streaming path calls `readSSE` (389) without checking `response.ok` first → HTTP errors become "empty response".
- `readSSE` (596/622) never flushes the decoder → trailing partial multibyte chars dropped.
- Anthropic streaming token counts (562-564) only handle `message_delta`; `message_start` (input tokens) ignored → inputTokens recorded as 0.
- Retry timer shared across attempts (406-409, 426-452) → later retry can time out prematurely.
- `encryptWithKeychain` (735-749) returns null when async encryption unavailable instead of falling through to sync path; catch also returns null.
- `writeKeyFile` (723-728) mode 0o600 only applies on creation; existing file keeps old permissions.
- `loadWindowState` (295-307) does not bound x/y → off-screen placement from tampered state.
- Startup parse of workspace.json (718-720) without shape validation before reading `.settings`.
- `file:open-document` (674) no directory allow-list; `dialog:open-file` (648) accepts renderer-supplied filters unvalidated.
- `external:open` (816) coerces URL via `new URL` without explicit string type check.

### AI client (src/lib/ai/client.ts, providers.ts)
- Single global `activeRequestId` (70); `chat()` overwrites it (125) → concurrent streamed chats: `cancelCurrent()` (87) cancels only the last; first becomes uncancellable.
- `promptChars` (118) computed but never used.
- `ensureDeltaListener` (72) never unsubscribes; `listening` stays true.
- Partial output already emitted when a streamed request later fails → partial text + error both surface.
- `providerProblem` (providers.ts:355) never checks that a `requiresKey` provider actually has a key → "ready" reported for keyless cloud provider.
- Redaction: `aiFailure` (main.cjs:529-536) redacts `key=` only for non-AIError; regex covers only Google-style query keys.

## Improvements / optimizations

1. Persistence: make all writes go through `commit`; unify the debounce so async in-flight writes are tracked and awaited on `beforeunload`/`pagehide`; clear timers on restore; reset module globals on HMR. Add staleness tokens to async writes.
2. Normalization: extend `normalizeWorkspace` to normalize later collections and AI arrays; validate element shapes in migrations and backup parsing; replace `as` casts with runtime guards.
3. Merge: validate arrays, dedupe by id, merge AI collections (dedup by id/timestamp), clamp version to `WORKSPACE_VERSION`.
4. Electron security: add a shared `assertSender(event)` to every IPC handler; normalize/validate paths in rotation/paths; add JSON depth limit; validate providerId in clearKey; canonicalize base URLs; flush SSE decoder; merge Anthropic usage (message_start + message_delta); reset retry timer per attempt; fall through to sync encryption; chmod key file after write; bound window x/y; allow-list for file:open-document.
5. AI client: track active requests in a Map keyed by requestId so cancellation is per-request; check provider key in `providerProblem`; unsubscribe delta listener on cleanup.
6. Type safety: remove unsafe `as` casts; tighten platform bridge result types.
7. Performance: object URL revocation via `setTimeout` with proper cleanup; consider `URL.revokeObjectURL` on download completion.

## Next steps (recommended order)

1. Fix persistence race + beforeunload await (highest data-loss risk).
2. Add IPC sender validation + path traversal hardening (security).
3. Complete normalization + migration validation (data integrity).
4. Fix AI transport (SSE decoder flush, Anthropic usage, retry timer, keychain fallback).
5. Merge completeness (AI collections + dedup).
6. Type-safety cleanup (remove casts, runtime guards).
7. Performance/UX polish (object URLs, listener cleanup).

## Verification

- Run `bun run ci` (tsc + vitest) after each change.
- Add tests for: concurrent persist calls, flush on beforeunload, sender validation rejection, path traversal rejection, SSE decoder trailing bytes, Anthropic usage capture, merge of AI collections.
- Smoke-test packaged app: `bun run desktop:smoke`.
