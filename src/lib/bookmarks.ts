import { coerceUrl } from "./url";
import type { LinkItem } from "./types";
import { nowIso } from "./id";

export interface ImportedBookmark {
  url: string;
  title: string;
  addDate: string | null;
  folder: string[];
  /** Waymark-exported files carry tags losslessly in X-WAYMARK-TAGS. */
  tags: string[];
}

/**
 * Parses a Netscape-format bookmark export (Chrome, Edge, Firefox).
 * Works on the HTML string; no DOM needed so it runs in tests too.
 */
export function parseBookmarkFile(html: string): ImportedBookmark[] {
  const out: ImportedBookmark[] = [];
  const folderStack: string[] = [];

  const tagRe = /<(h3|a|\/dl)\b([^>]*)>([\s\S]*?)(?=<|$)/gi;
  let m: RegExpExecArray | null;
  const dlDepths: number[] = [];
  let depth = 0;

  while ((m = tagRe.exec(html)) !== null) {
    const tag = (m[1] ?? "").toLowerCase();
    const attrs = m[2] ?? "";
    const inner = (m[3] ?? "").replace(/<[^>]+>/g, "").trim();

    if (tag === "h3") {
      folderStack.push(decodeEntities(inner));
      continue;
    }
    if (tag === "/dl") {
      depth = Math.max(0, depth - 1);
      if (dlDepths.length > depth) dlDepths.length = depth;
      if (folderStack.length > depth) folderStack.length = depth;
      continue;
    }
    if (tag === "a") {
      const href = attr(attrs, "href");
      if (!href) continue;
      const url = coerceUrl(decodeEntities(href));
      if (!url) continue;
      const addDateRaw = attr(attrs, "add_date");
      let addDate: string | null = null;
      if (addDateRaw) {
        const secs = Number(addDateRaw);
        if (Number.isFinite(secs) && secs > 0) addDate = new Date(secs * 1000).toISOString();
      }
      const tags = parseWaymarkTags(attr(attrs, "x-waymark-tags"));
      out.push({
        url,
        title: cleanWaymarkTitle(decodeEntities(inner), tags) || url,
        addDate,
        folder: [...folderStack],
        tags,
      });
    }
  }
  return out;
}

function parseWaymarkTags(raw: string | null): string[] {
  if (!raw) return [];
  return decodeEntities(raw)
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Older Waymark exports appended tags into the anchor title
 * (`Title [a, b]`). Strip that suffix only when the X-WAYMARK-TAGS attribute
 * confirms the exact suffix, so genuine bracketed titles survive.
 */
function cleanWaymarkTitle(title: string, tags: string[]): string {
  if (!tags.length) return title;
  const suffix = ` [${tags.join(", ")}]`;
  return title.endsWith(suffix) ? title.slice(0, -suffix.length) : title;
}

function attr(attrs: string, name: string): string | null {
  const re = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i");
  const m = re.exec(attrs);
  return m ? (m[1] ?? null) : null;
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** Convert imported bookmarks into Waymark link items. */
export function bookmarksToLinks(bookmarks: ImportedBookmark[]): LinkItem[] {
  const now = nowIso();
  return bookmarks.map((b) => ({
    id: `bm-${crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)}`,
    url: b.url,
    title: b.title || b.url,
    description: b.folder.length ? `Folder: ${b.folder.join(" > ")}` : "",
    tags: b.tags.length ? [...new Set(b.tags)] : b.folder.filter(Boolean),
    status: "inbox",
    favorite: false,
    toolIds: [],
    visits: 0,
    lastVisitedAt: null,
    createdAt: b.addDate ?? now,
    updatedAt: now,
    archivedAt: null,
  }));
}

/** Export Waymark links as Netscape Bookmarks HTML (importable by Chrome, Edge, Firefox). */
export function exportBookmarksHtml(links: LinkItem[]): string {
  const active = links.filter((l) => !l.archivedAt);

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const epochOf = (iso: string | null | undefined): number => {
    const t = iso ? new Date(iso).getTime() : NaN;
    return Number.isFinite(t) ? Math.floor(t / 1000) : Math.floor(Date.now() / 1000);
  };

  const lines: string[] = [];
  lines.push("<!DOCTYPE NETSCAPE-Bookmark-file-1>");
  lines.push('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">');
  lines.push("<TITLE>Waymark Bookmarks</TITLE>");
  lines.push("<H1>Bookmarks</H1>");
  lines.push("<DL><p>");

  for (const l of active) {
    const addDate = epochOf(l.createdAt);
    const lastModified = epochOf(l.updatedAt ?? l.createdAt);
    const tagSuffix = l.tags.length ? ` [${l.tags.join(", ")}]` : "";
    const tagsAttr = l.tags.length ? ` X-WAYMARK-TAGS="${esc(l.tags.join(", "))}"` : "";
    lines.push(
      `    <DT><A HREF="${esc(l.url)}" ADD_DATE="${addDate}" LAST_MODIFIED="${lastModified}"${tagsAttr}>${esc(l.title + tagSuffix)}</A>`,
    );
    if (l.description) {
      lines.push(`    <DD>${esc(l.description)}`);
    }
  }

  lines.push("</DL><p>");
  return lines.join("\n");
}
