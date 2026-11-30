# AI in the editors — design

Date: 2026-11-29
Status: awaiting approval
Scope: Note editor, document body, document tables, plus a brainstorming mode in each

## Intent

Waymark already has a serious AI layer — 22 providers, streaming, cancellation, a
spend ledger, ten features, and a single-commit apply layer with undo. But the
writing surfaces themselves are untouched: `AIItemActions` lives on item *cards*
and can only hand back a rewrite as a new note. Tables have no AI at all.

The goal is that AI is useful where the writing actually happens: inside
`NoteDialog`, inside `DocDialog`'s document body, and inside `TableEditor`. It may
change the content, but every change must be either undoable in one click or
explicitly confirmed first.

## Goals

- One AI menu in the note editor, the document body, and the table grid.
- In-place edits with a real Undo for small, low-blast-radius changes.
- A proposal step (diff or highlighted cells) for changes that could lose work.
- Table creation and improvement from a description, with the same confirm model.
- A brainstorming mode scoped to the open note, document, or sheet, whose replies
  can be inserted.

## Non-goals (this round)

- No autonomous or background edits; every call is a button press.
- No "improve everything in the workspace" batch.
- No new providers, models, or wire formats.
- No AI in the journal, habits, or settings surfaces beyond what already exists
  (Journal Reflection stays as it is). The note/document components are built so
  the journal can adopt them later.
- No new dependencies.

## Anti-goals

- An edit with no way back. Never.
- A confirmation dialog in front of every sentence — that trains people to click
  Apply without reading.
- Sending workspace text without saying, at the point of action, what is sent.

## Decision: hybrid by blast radius (C)

Chosen by the user over "always apply with undo" and "always preview".

| Change | Behaviour |
| --- | --- |
| Text action on a selection (1–1500 chars) | Replace the selection in the editor, show an Undo toast that restores the previous draft text. |
| Text action on a whole note / document body | Proposal dialog: word diff, **Apply** / **Keep as new…** / **Discard**. Apply replaces the draft text and leaves an Undo toast. In a note, *Keep as new…* creates a note; in a document, a document. |
| "Continue writing" | Proposal dialog (it appends a lot of new text). |
| Table: improve one cell | Replace the cell in place, Undo toast. |
| Table: build from a description, add column, fill column, clean up | Proposal dialog showing added rows / columns highlighted; **Apply** merges into the sheet, Undo toast restores the previous table. |
| Brainstorm reply | Never automatic; each reply has **Insert** (appends at the cursor/end of the body) and **Copy**. |

Rule of thumb implemented in one function, not scattered through components:
*selection or single cell → inline; canvas-wide or structural → preview.*

Undo inside a dialog restores that dialog's draft. The workspace store is only
written by the dialog's existing Save, and by "Insert as new note" / "Save to
history" which already use one-commit store actions.

## Surfaces and actions

### Text (note body, document body)

The same menu, mounted in both editors:

- Improve writing — polish grammar and flow, keep the author's voice and meaning.
- Shorten — cut by roughly a third without losing facts.
- Expand — add a sentence or two of substance, no padding.
- More direct / Warmer / More formal — tone shifts.
- Fix spelling & grammar — corrections only, no rewording.
- Continue writing — 1–3 paragraphs that continue the existing text.
- Turn into an outline — headings and bullets from the current prose.
- Brainstorm with me — opens the brainstorm panel.
- Create a table from this — document only: builds a table from the text and adds
  it to the same document (proposal dialog).

Selection semantics: if the textarea has a non-empty selection, every text action
acts on that selection only; otherwise on the whole body. The menu shows
"Selection · 214 characters" or "Whole note" so the target is never ambiguous.

### Tables (`TableEditor`)

A single "AI" control in the grid's footer strip:

- Build the sheet — a description ("a reading log with date, title, pages, rating")
  becomes a header row plus rows. With an empty sheet it replaces the blank
  3×3; with content it offers **Add as new rows** or **Replace sheet**.
- Add a column — name/description; values are generated from the other columns.
- Fill this column — regenerate the selected column from the rest of the row.
- Clean up — normalise header casing, trim cells, drop exact duplicate rows.
- Improve this cell — inline, uses the header and the row as context.

The model returns strict JSON: `{ name, headers: string[], rows: string[][] }`.
Cells stay strings; formulas are never generated. Numbers arrive as strings.

### Brainstorm

One panel, usable from note, document, and table:

- A short thread (question, answer, question, …) with streaming and a Stop button.
- Context is the open item only: title, tags, body text (capped), or table headers
  and up to 20 rows.
- Each assistant reply has **Insert** (append to the body, or add rows when the
  context is a table) and **Copy**.
- The thread is local to the open dialog; it is not saved unless the user copies
  or inserts. "Save to history" uses the existing `saveAIResult`.

## Where the code goes

New:

- `src/lib/ai/editor.ts` — action catalogue, risk classification, run functions.
  - `EDITOR_TEXT_ACTIONS`, `EDITOR_TABLE_ACTIONS`
  - `classifyRisk({ surface, selectionLength, action })`
  - `runTextAction({ mode, text, title, tags, context })` → `{ ok, text }`
  - `runTableAction({ mode, table, description, columnIndex })` → `{ ok, table }`
  - `brainstormTurn({ kind, title, text, table, history, question })`
- `src/lib/ai/text-diff.ts` — word-level diff into `{ kind: "same" | "add" | "remove", text }[]`.
  Pure and unit-tested.
- `src/lib/ai/table-merge.ts` — validate the model's table JSON, coerce to strings,
  cap rows/columns, and merge a proposal with `"append" | "replace"` modes. Pure.
- `src/components/ai/ai-menu.tsx` — the sparkle button and its list; closes on Esc,
  outside click, and route/dialog close.
- `src/components/ai/ai-text-proposal.tsx` — diff dialog: Apply, Insert as new note,
  Discard.
- `src/components/ai/ai-table-proposal.tsx` — table preview with added rows and
  columns highlighted, row counts, Apply / Discard.
- `src/components/ai/ai-brainstorm.tsx` — the thread panel.
- `src/components/ai/ai-draft-edit.ts` — tiny helper that applies a text/table edit
  to the dialog's draft state and raises the undo toast with the previous value.

Changed:

- `src/lib/ai/prompts.ts` — `buildTextActionPrompt`, `buildTablePrompt`,
  `buildBrainstormPrompt`, plus result parsers (`asTableResult`). Existing
  untrusted-data framing and JSON rule are reused.
- `src/lib/ai/features.ts` — the editor actions are *not* added to the ten-feature
  catalogue; that catalogue stays outcome-level. `AI_INLINE_ACTIONS` gains nothing.
  The `write` feature description is updated to say it also works in the editors.
- `src/components/dialogs.tsx` — `NoteDialog` toolbar gets `AIMenu`; `DocDialog`
  body section gets `AIMenu`; table section gets the grid-level AI control.
- `src/components/table-editor.tsx` — optional `ai?: { onRun: ... }`-style props, or
  simply render the menu when a prop `enableAI` is set and the doc context is
  passed. The grid keeps owning no AI logic beyond placement.
- `src/components/common.tsx` — only if a small shared `Menu` is needed; otherwise
  no change.
- `README.md` — one paragraph under "How the AI layer behaves" describing editor
  AI and the confirm/undo model.

## Behaviour details

- Availability: the control is rendered only when `settings.ai.enabled` and the
  desktop bridge exposes `aiChat`, matching `AIItemActions`. When it is hidden,
  nothing else in the editor changes.
- Target caption: the menu header states what will be sent ("Selection · 214
  characters", "Whole note · 1.2k characters", "This sheet · 4 columns, 18 rows").
- Text sent is capped at 12,000 characters; beyond that the menu says so and sends
  the selection or the first 12,000 characters.
- Every streaming call has Stop, wired to the existing `cancelCurrent()`.
- Errors surface inline in the menu/proposal, in the same style as `AIItemActions`
  (destructive soft panel), never in a toast alone.
- Markdown fences and stray prose around JSON are stripped by the existing JSON
  extraction, reused.
- Empty body: text actions disabled except Continue, Brainstorm and Create a table.
- While a call runs, the editor stays editable; the result applies to the text as
  it is when the response arrives only if the draft has not changed since the call
  started. If it has changed, the proposal opens instead of applying silently.
- Undo toasts keep the existing 5-second Sonner default and use `undoableToast`
  where a store commit happened; draft edits use a local equivalent.

## Files that must not regress

- `TableEditor` keyboard navigation, cell bar, CSV import/export, formulas.
- `NoteDialog` prefs persistence (`waymark.note.prefs`), Ctrl+Enter save, Esc.
- `DocDialog` fill/resize behaviour from the previous change.
- `AIItemActions` on cards — untouched.

## Testing

Unit (`src/test/ai-editor.test.ts`, `src/test/ai-tables.test.ts`):

- diff segmentation: insert, delete, replace, identical, empty inputs.
- table merge: append vs replace, ragged rows padded, row/column caps, invalid
  shapes rejected, formulas left as strings.
- risk classification: selection small → inline; selection >1500 or none → preview;
  single cell → inline; structural table actions → preview.
- prompt builders: include the untrusted-data wrapper, include the selection, cap
  long text.
- brainstorm history: alternating roles preserved, system prompt present.

Manual, against the packaged app with a provider configured:

1. Note: select a sentence → Improve → text replaced, Undo restores.
2. Note: whole-body Shorten → diff → Apply → Undo restores the whole body.
3. Document: Continue writing → preview → Insert as new note creates a separate note.
4. Table: Build the sheet from a description → Apply → Undo restores the blank grid.
5. Table: one cell Improve → inline → Undo.
6. Brainstorm: two turns, one Insert appends at the cursor.
7. No key configured: no AI control anywhere, nothing else changes.

## Calls made while writing this (check these)

- **"Keep as new…" follows the surface**: a note produces a note, a document
  produces a document, rather than always a note. The existing card-level action
  keeps its current "save as note" behaviour; only the editors change.
- **The grid edits the document's first table.** `DocDialog` currently renders one
  `TableEditor`; the AI control targets that table. If the dialog ever manages
  several tables, the AI control moves to the tab/table it belongs to.
- **Draft undo is local, store undo stays global.** An in-place AI edit inside a
  dialog is undone by restoring the previous draft text through the toast; the
  workspace is still only written by Save, which keeps the existing global undo.
- **Risk thresholds**: selection up to 1500 characters applies inline; anything
  larger, and every whole-body or structural table action, previews first.

## Left to the builder

- Exact menu styling and iconography, matched to the existing button language.
- Whether the diff is rendered inline (spans) or two panes; inline is assumed.
- Token budgets per action (start: 900 for text, 1200 for tables, 700 per
  brainstorm turn).

## Sizing

Project-sized: three lib modules, four new components, three surfaces, prompts,
tests. Estimated six files touched plus seven added.
