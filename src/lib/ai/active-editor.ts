/**
 * The editor that currently has the keyboard focus, published so the command
 * palette can act on it without knowing which dialog is open.
 *
 * Editors register as a stack rather than a single slot: a dialog opens over a
 * page whose editor is still mounted, and closing it must hand control back to
 * the page instead of clearing the registry. Removal is explicit on unmount, so
 * a closed dialog can never leave a stale shortcut behind.
 */
import type { TextEditMode } from "./editor-actions";

export interface ActiveEditor {
  /** Human label for palette entries, e.g. "note body". */
  label: string;
  hasText: () => boolean;
  selectionLength: () => number;
  /** Put the caret back in the editor. */
  focus: () => void;
  /** Run an action through the same menu path (risk rules included). */
  run: (mode: TextEditMode) => void;
}

interface Entry {
  id: symbol;
  editor: ActiveEditor;
}

const stack: Entry[] = [];
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function registerActiveEditor(editor: ActiveEditor): () => void {
  const entry: Entry = { id: Symbol("active-editor"), editor };
  stack.push(entry);
  emit();
  return () => {
    const index = stack.findIndex((item) => item.id === entry.id);
    if (index !== -1) {
      stack.splice(index, 1);
      emit();
    }
  };
}

/** The most recently mounted editor that is still alive. */
export function getActiveEditor(): ActiveEditor | null {
  return stack.length ? stack[stack.length - 1]!.editor : null;
}

export function subscribeActiveEditor(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
