import { describe, it, expect } from "vitest";
import { renderMarkdown } from "@/lib/markdown";

function countOpen(h: string, tag: string): number {
  return (h.match(new RegExp(`<${tag}[\\s>]`, "g")) ?? []).length;
}
function countClose(h: string, tag: string): number {
  return (h.match(new RegExp(`</${tag}>`, "g")) ?? []).length;
}

describe("renderMarkdown escaping", () => {
  it("escapes raw HTML in paragraphs", () => {
    const h = renderMarkdown("<script>alert(1)</script>");
    expect(h).not.toContain("<script>");
    expect(h).toContain("&lt;script&gt;");
  });

  it("escapes quotes and angle brackets inside code blocks", () => {
    const h = renderMarkdown("```\n<img src=x onerror=\"alert(1)\">\n```");
    expect(h).not.toContain("<img");
    expect(h).toContain("&lt;img");
  });

  it("escapes angle brackets inside headings", () => {
    const h = renderMarkdown("# <b>x</b>");
    expect(h).not.toContain("<b>x</b>");
  });
});

describe("renderMarkdown inline formatting", () => {
  it("renders bold, italic, and inline code", () => {
    expect(renderMarkdown("**bold**")).toContain("<strong>bold</strong>");
    expect(renderMarkdown("*it*")).toContain("<em>it</em>");
    expect(renderMarkdown("`code`")).toContain("<code");
  });

  it("renders links as anchors with the href", () => {
    const h = renderMarkdown("[x](https://example.com)");
    expect(h).toContain('href="https://example.com"');
    expect(h).toContain(">x</a>");
  });

  it("renders javascript:/data: link targets as escaped plain text, not anchors", () => {
    const js = renderMarkdown("[x](javascript:alert(1))");
    expect(js).not.toContain("<a");
    expect(js).toContain("[x](javascript:alert(1))");
    const data = renderMarkdown("[x](data:text/html,<script>alert(1)</script>)");
    expect(data).not.toContain("<a");
    // rejected markup must appear escaped, never as live markup
    expect(data).toContain("&lt;script&gt;");
    expect(data).not.toContain("<script");
  });

  it("keeps relative and anchor links", () => {
    expect(renderMarkdown("[x](/some/page)")).toContain('href="/some/page"');
    expect(renderMarkdown("[x](#section)")).toContain('href="#section"');
  });
});

describe("renderMarkdown block structure", () => {
  it("closes every list, blockquote, and heading exactly once", () => {
    const h = renderMarkdown(
      [
        "# Title",
        "- one",
        "- two",
        "1. first",
        "2. second",
        "> quoted",
        "paragraph text",
      ].join("\n"),
    );
    for (const tag of ["ul", "ol", "blockquote", "h1", "p"]) {
      expect(countOpen(h, tag), `open <${tag}>`).toBe(countClose(h, tag));
    }
  });

  it("closes an unterminated code fence at the end", () => {
    const h = renderMarkdown("```\nabc");
    expect(countOpen(h, "pre")).toBe(countClose(h, "pre"));
    expect(h).toContain("abc");
  });
});
