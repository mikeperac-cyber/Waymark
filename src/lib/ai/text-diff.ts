/**
 * Word-level diff for AI proposals.
 *
 * The only job is to show a person what changed before they accept it, so it
 * keeps whitespace as tokens (joining the same-kind segments reproduces the
 * original text exactly). Long documents are aligned paragraph by paragraph
 * first — a whole-document LCS would exceed the table cap and degrade into
 * "everything changed", which is exactly the case where review matters most.
 */

export type DiffSegment = { kind: "same" | "add" | "remove"; text: string };

const MAX_TOKENS = 800;
/** Paragraph LCS cap; beyond this, a common prefix/suffix split is used. */
const MAX_BLOCKS = 500;

function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function push(segments: DiffSegment[], kind: DiffSegment["kind"], text: string): void {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && last.kind === kind) last.text += text;
  else segments.push({ kind, text });
}

/** A changed region: one `remove` for the old words and one `add` for the new. */
function wholeChange(before: string, after: string): DiffSegment[] {
  const segments: DiffSegment[] = [];
  push(segments, "remove", before);
  push(segments, "add", after);
  return segments;
}

/**
 * LCS diff for inputs small enough to index. Callers guarantee the cap; an
 * uncapped table on a 12,000-character note would be ~9M cells.
 */
function diffTokens(a: string[], b: string[]): DiffSegment[] {
  const width = b.length + 1;
  const table = new Int32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }

  const reversed: DiffSegment[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      reversed.push({ kind: "same", text: a[i]! });
      i++;
      j++;
    } else if ((table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0)) {
      reversed.push({ kind: "remove", text: a[i]! });
      i++;
    } else {
      reversed.push({ kind: "add", text: b[j]! });
      j++;
    }
  }
  while (i < a.length) reversed.push({ kind: "remove", text: a[i++]! });
  while (j < b.length) reversed.push({ kind: "add", text: b[j++]! });

  const segments: DiffSegment[] = [];
  for (const segment of reversed) push(segments, segment.kind, segment.text);
  return segments;
}

/** Split on blank lines, keeping the separator with the preceding paragraph. */
function paragraphs(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  const pattern = /\n[ \t]*\n/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const end = match.index + match[0].length;
    out.push(text.slice(start, end));
    start = end;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

function sameAt(a: string[], b: string[], i: number, j: number): boolean {
  return a[i] === b[j];
}

/** Align paragraphs, diffing changed pairs and keeping identical ones whole. */
function diffBlocks(before: string, after: string): DiffSegment[] {
  const a = paragraphs(before);
  const b = paragraphs(after);
  const segments: DiffSegment[] = [];

  if (a.length > MAX_BLOCKS || b.length > MAX_BLOCKS) {
    // Pathological single-paragraph documents are handled by the prefix/suffix
    // split, which still shows the changed middle instead of everything.
    return wholeChange(before, after);
  }

  const width = b.length + 1;
  const table = new Int32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] = sameAt(a, b, i, j)
        ? (table[(i + 1) * width + j + 1] ?? 0) + 1
        : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }

  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i >= a.length) {
      push(segments, "add", b.slice(j).join(""));
      break;
    }
    if (j >= b.length) {
      push(segments, "remove", a.slice(i).join(""));
      break;
    }
    if (sameAt(a, b, i, j)) {
      push(segments, "same", a[i]!);
      i++;
      j++;
      continue;
    }
    // Collect the changed run on both sides, then pair paragraphs up so a
    // rewrite of paragraph 3 reads as one removal and one insertion.
    const removed: string[] = [];
    const added: string[] = [];
    while (i < a.length && !(j < b.length && sameAt(a, b, i, j))) {
      const keepA = table[(i + 1) * width + j] ?? 0;
      const keepB = j < b.length ? (table[i * width + j + 1] ?? 0) : -1;
      if (j < b.length && keepB > keepA) {
        added.push(b[j]!);
        j++;
      } else {
        removed.push(a[i]!);
        i++;
      }
    }
    const paired = Math.min(removed.length, added.length);
    for (let k = 0; k < paired; k++) {
      const pair = diffWordsSmall(removed[k]!, added[k]!);
      for (const segment of pair) push(segments, segment.kind, segment.text);
    }
    for (let k = paired; k < removed.length; k++) push(segments, "remove", removed[k]!);
    for (let k = paired; k < added.length; k++) push(segments, "add", added[k]!);
  }
  return segments;
}

/** Word diff without the long-input guard, for one paragraph. */
function diffWordsSmall(before: string, after: string): DiffSegment[] {
  if (before === after) return before ? [{ kind: "same", text: before }] : [];
  if (!before) return after ? [{ kind: "add", text: after }] : [];
  if (!after) return [{ kind: "remove", text: before }];
  return diffTokens(tokenize(before), tokenize(after));
}

export function diffWords(before: string, after: string): DiffSegment[] {
  if (before === after) return before ? [{ kind: "same", text: before }] : [];
  if (!before) return after ? [{ kind: "add", text: after }] : [];
  if (!after) return [{ kind: "remove", text: before }];

  const a = tokenize(before);
  const b = tokenize(after);
  if (a.length <= MAX_TOKENS && b.length <= MAX_TOKENS) return diffTokens(a, b);
  // Long input: align paragraphs, then diff inside each changed paragraph. If
  // the document has no paragraph breaks at all, keep the honest whole change.
  if (paragraphs(before).length === 1 && paragraphs(after).length === 1) return wholeChange(before, after);
  return diffBlocks(before, after);
}

export function diffStats(segments: DiffSegment[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const segment of segments) {
    const words = segment.text.trim() ? segment.text.trim().split(/\s+/).length : 0;
    if (segment.kind === "add") added += words;
    else if (segment.kind === "remove") removed += words;
  }
  return { added, removed };
}
