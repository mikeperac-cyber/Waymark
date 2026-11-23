/**
 * Lightweight markdown → HTML renderer.
 * Handles: headings, bold, italic, code blocks, inline code, links,
 * lists (ordered + unordered), blockquotes, horizontal rules, line breaks.
 */

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function safeHref(raw: string): string | null {
  const target = raw.trim();
  if (!target) return null;
  if (/^(?:https?:|mailto:|ftp:)/i.test(target)) return target;
  if (/^[#/.]/.test(target)) return target;
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return null; // unknown scheme (javascript:, data:, vbscript:…)
  return target; // relative URL without a scheme
}

function inlineMarkdown(s: string): string {
  return s
    // bold
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    // italic
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/_(.+?)_/g, "<em>$1</em>")
    // inline code
    .replace(/`([^`]+)`/g, '<code class="rounded bg-muted px-1 py-0.5 text-[0.85em]">$1</code>')
    // wiki links [[Note Title]]
    .replace(/\[\[([^\]]+)\]\]/g, '<span class="text-primary font-medium">[[$1]]</span>')
    // links (only web/mail/relative targets; anything else renders as plain text)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (whole, label: string, href: string) => {
      const safe = safeHref(href);
      if (safe === null) return whole;
      return `<a href="${safe}" class="text-primary underline" target="_blank" rel="noopener">${label}</a>`;
    })
    // line break
    .replace(/  $/gm, "<br/>");
}

export function renderMarkdown(md: string): string {
  const lines = md.split("\n");
  const out: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let inUL = false;
  let inOL = false;
  let inBlockquote = false;

  function closeLists() {
    if (inUL) { out.push("</ul>"); inUL = false; }
    if (inOL) { out.push("</ol>"); inOL = false; }
    if (inBlockquote) { out.push("</blockquote>"); inBlockquote = false; }
  }

  for (const raw of lines) {
    // Code fences
    if (raw.startsWith("```")) {
      if (inCodeBlock) {
        out.push(`<pre class="overflow-x-auto rounded-lg bg-muted p-3 text-sm"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCodeBlock = false;
      } else {
        closeLists();
        inCodeBlock = true;
      }
      continue;
    }
    if (inCodeBlock) {
      codeLines.push(raw);
      continue;
    }

    const trimmed = raw.trim();

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeLists();
      out.push('<hr class="my-4 border-border" />');
      continue;
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,6})\s+(.+)/);
    if (hMatch) {
      closeLists();
      const level = hMatch[1]!.length;
      out.push(`<h${level} class="font-display font-bold mt-4 mb-2">${inlineMarkdown(escapeHtml(hMatch[2]!))}</h${level}>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith("> ")) {
      if (!inBlockquote) { closeLists(); out.push('<blockquote class="my-2 border-l-2 border-primary pl-3 italic text-muted-foreground">'); inBlockquote = true; }
      out.push(`<p>${inlineMarkdown(escapeHtml(trimmed.slice(2)))}</p>`);
      continue;
    } else if (inBlockquote) {
      out.push("</blockquote>");
      inBlockquote = false;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      if (!inUL) { closeLists(); out.push('<ul class="my-2 list-disc pl-5 space-y-1">'); inUL = true; }
      out.push(`<li>${inlineMarkdown(escapeHtml(trimmed.replace(/^[-*+]\s+/, "")))}</li>`);
      continue;
    } else if (inUL) {
      out.push("</ul>");
      inUL = false;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      if (!inOL) { closeLists(); out.push('<ol class="my-2 list-decimal pl-5 space-y-1">'); inOL = true; }
      out.push(`<li>${inlineMarkdown(escapeHtml(trimmed.replace(/^\d+\.\s+/, "")))}</li>`);
      continue;
    } else if (inOL) {
      out.push("</ol>");
      inOL = false;
    }

    // Empty line
    if (trimmed === "") {
      continue;
    }

    // Paragraph
    closeLists();
    out.push(`<p class="my-2 leading-relaxed">${inlineMarkdown(escapeHtml(trimmed))}</p>`);
  }

  closeLists();
  if (inCodeBlock) {
    out.push(`<pre class="overflow-x-auto rounded-lg bg-muted p-3 text-sm"><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }

  return out.join("\n");
}
