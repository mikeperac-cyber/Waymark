# AI in the Editors — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (native, this session).

**Goal:** Add AI writing, table, and brainstorming assistance inside the note editor, document body, and table grid, with inline edits undoable and large changes confirmed first.

**Architecture:** Pure modules decide risk, diff text, and merge table proposals; one runner module wraps the existing `chat`/`chatJson` client; small React components own the menu, proposals, and brainstorm thread. Dialogs supply adapters over their local draft state, so the workspace is still only written on Save.

**Tech Stack:** React 18, TypeScript, TanStack Router, Zustand store, Tailwind v4, Vitest, Electron bridge (`aiChat`/`aiCancel`).

**Spec:** `docs/superpowers/specs/2026-11-29-ai-in-editors-design.md`

## Global Constraints

- No new dependencies.
- AI controls render only when `settings.ai.enabled` and `bridge()?.aiChat` exist (same as `AIItemActions`).
- Inline edits: selection 1–1500 chars, or one table cell. Everything else previews first.
- Text sent capped at 12,000 characters.
- Every AI mutation is reversible: draft undo toast for in-editor edits, existing store undo for "keep as new".
- Existing `AIItemActions`, table keyboard navigation, CSV, formulas, note prefs and fill/resize behaviour must not regress.
- Workspace is written only by the dialog's Save and by explicit "keep as new".

## Review Focus

1. A user with AI configured opens a note mid-sentence, selects nothing, and picks Shorten — they must not lose the body without seeing a diff.
2. A model returns a malformed or ragged table — the grid must stay valid (every row the header width, no crash).
3. A model wraps its answer in a markdown fence — applied text must not contain backticks.
4. The user edits the note while a rewrite streams — the apply must not silently overwrite the newer draft (proposal opens instead).
5. A very long document — only the first 12,000 characters go out, and the user is told.

---

### Task 1: Editor action catalogue and risk rules

**Files:** Create `src/lib/ai/editor-actions.ts`; Test `src/test/ai-editor.test.ts`

**Interfaces (produces):**
- `type EditorKind = "note" | "doc"`
- `type TextEditMode = "improve" | "shorten" | "expand" | "direct" | "warm" | "formal" | "spelling" | "continue" | "outline"`
- `type TableEditMode = "build" | "add-column" | "fill-column" | "clean-up" | "improve-cell"`
- `TEXT_EDIT_ACTIONS: { id: TextEditMode; label: string; group: "Rewrite" | "Length" | "Tone" | "Structure"; hint: string }[]`
- `TABLE_EDIT_ACTIONS: { id: TableEditMode; label: string; hint: string; needsDescription: boolean; preview: boolean }[]`
- `INLINE_SELECTION_LIMIT = 1500`
- `textEditRisk(selectionLength: number): "inline" | "preview"`

- [ ] Write failing tests: `textEditRisk(0) === "preview"`, `1500 → "inline"`, `1501 → "preview"`; every `TextEditMode` appears once in `TEXT_EDIT_ACTIONS`; only `improve-cell` has `preview: false`.
- [ ] Run `bunx vitest run src/test/ai-editor.test.ts` → FAIL (module missing).
- [ ] Implement the catalogue and functions.
- [ ] Re-run → PASS.

### Task 2: Word diff

**Files:** Create `src/lib/ai/text-diff.ts`; Test same test file

**Interfaces (produces):** `type DiffSegment = { kind: "same" | "add" | "remove"; text: string }`; `diffWords(before: string, after: string): DiffSegment[]`; `diffStats(segments: DiffSegment[]): { added: number; removed: number }`.

- [ ] Tests: identical → one `same` segment; inserted word → `add` segment present and recombined output equals `after`; removed word → recombined minus adds equals `before`; empty before → single `add`; inputs over 800 tokens fall back to `remove` + `add` without throwing.
- [ ] Implement LCS over whitespace-preserving tokens, joined segments merged by kind.
- [ ] Run tests → PASS.

### Task 3: Table proposal parsing and merge

**Files:** Create `src/lib/ai/table-merge.ts`; Test same file

**Interfaces (produces):** `type TableProposal = { name: string; headers: string[]; rows: string[][] }`; `parseTableProposal(raw: unknown, fallbackName: string): TableProposal | null`; `mergeTableProposal(base: Table, proposal: TableProposal, mode: "append" | "replace"): Table`; `newCells(base: Table, next: Table): { rows: number[]; columns: number[] }`.

- [ ] Tests: numbers/booleans coerced to strings; ragged rows padded to header width; >12 headers and >200 rows capped; empty headers rejected; append keeps base headers and grows rows; replace keeps `base.id`; `newCells` reports indices beyond the base.
- [ ] Implement with caps and padding; never emit a row shorter than headers.
- [ ] Run → PASS.

### Task 4: Prompts and runner

**Files:** Modify `src/lib/ai/prompts.ts`; Create `src/lib/ai/editor.ts`; Test same file

**Interfaces (produces):**
- `buildTextEditPrompt({ mode, text, selection, title, kind }): AIMessage[]`
- `buildTableEditPrompt({ mode, description, table, columnIndex }): AIMessage[]`
- `buildBrainstormPrompt({ kind, title, text, table, history, question }): AIMessage[]`
- `runTextEdit(...)`, `runTableEdit(...)`, `runBrainstorm(...)` returning `ChatResult`-shaped results (`runTableEdit` returns `{ ok: true; proposal }`).

- [ ] Tests: text prompt contains the untrusted-data framing and the selection; text over 12,000 chars is truncated; table prompt asks for JSON keys `name/headers/rows`; brainstorm prompt includes prior turns.
- [ ] Implement prompts reusing `systemMessage` and `JSON_RULE`; strip markdown fences from text results.
- [ ] Run → PASS.

### Task 5: Writing menu + proposal dialog

**Files:** Create `src/components/ai/ai-writing-menu.tsx`, `src/components/ai/ai-proposals.tsx`

**Interfaces (consumes Tasks 1–4):** `WritingAdapter { kind; title; getText(); getSelection(); replaceRange(range, text); replaceAll(text); append(text); keepAsNew(text); createTable?(text: string): void }`.

- [ ] Menu lists grouped actions; clicking runs with the selection when present.
- [ ] Inline result → `replaceRange` + Undo toast restoring the previous draft.
- [ ] Preview result → diff dialog with Apply / Keep as new… / Discard.
- [ ] Error shown inside the panel; Stop button while streaming.

### Task 6: Table menu + table proposal dialog

**Files:** Create `src/components/ai/ai-table-menu.tsx`

- [ ] Modal with the five actions; description input for build / add-column; column picker for fill-column.
- [ ] `improve-cell` applies to the focused cell in place with Undo.
- [ ] Others open the preview with added rows/columns highlighted; Apply merges and leaves Undo.

### Task 7: Brainstorm panel

**Files:** Create `src/components/ai/ai-brainstorm.tsx`

- [ ] Thread with streaming, Stop, per-reply Insert (append to body) and Copy.
- [ ] Empty state explains what is sent.

### Task 8: Wire the dialogs

**Files:** Modify `src/components/dialogs.tsx`, `src/components/table-editor.tsx`

- [ ] Note toolbar gains the writing menu; adapter edits `body` draft.
- [ ] Document body gains the writing menu above the textarea.
- [ ] Table section gains `AITableMenu` next to the "Grid" label; `TableEditor` reports the focused cell through a new optional `onSelectCell`.
- [ ] `bun run ci` → typecheck and all tests pass.
- [ ] Manual: packaged or dev build, one inline edit, one preview apply, one table build, one brainstorm insert.
