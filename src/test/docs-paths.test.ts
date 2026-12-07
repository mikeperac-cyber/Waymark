import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Vitest runs from the repo root, which is also the path base used here.
const repoRoot = process.cwd();
const docPath = resolve(repoRoot, "docs/follow-up-features.md");

/** Inline code spans that name a repository path, e.g. `src/lib/nlp.ts`. */
function citedPaths(markdown: string): string[] {
  const paths = new Set<string>();
  for (const match of markdown.matchAll(/`([^`\s]+)`/g)) {
    const ref = match[1]!.trim();
    if (!/^(src|electron|docs|scripts|public)\//.test(ref)) continue;
    paths.add(ref);
  }
  return [...paths];
}

describe("follow-up feature map", () => {
  it("cites only repository paths that exist", () => {
    const cited = citedPaths(readFileSync(docPath, "utf8"));

    // Guard against a vacuous pass if the table format ever changes.
    expect(cited.length).toBeGreaterThan(10);

    // `src/lib/ai/*` names a module directory, not a file.
    const missing = cited.filter((ref) => !existsSync(resolve(repoRoot, ref.split("*")[0]!)));

    expect(missing).toEqual([]);
  });
});
