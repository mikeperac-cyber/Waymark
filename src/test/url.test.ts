import { describe, it, expect } from "vitest";
import {
  coerceUrl,
  normalizeUrl,
  urlPageKey,
  hostOf,
  rootDomain,
  displayUrl,
  guessTitle,
  extractUrls,
  splitCaptureLine,
} from "@/lib/url";

describe("coerceUrl", () => {
  it("accepts http/https and localhost", () => {
    expect(coerceUrl("https://example.com")).toBe("https://example.com/");
    expect(coerceUrl("localhost:3000")).toBe("https://localhost:3000/");
  });

  it("adds https to bare domains", () => {
    expect(coerceUrl("example.com")).toBe("https://example.com/");
  });

  it("keeps mailto unchanged", () => {
    expect(coerceUrl("mailto:a@b.com")).toBe("mailto:a@b.com");
  });

  it("rejects bare words without a dot", () => {
    expect(coerceUrl("foo")).toBeNull();
  });

  it("rejects javascript: URLs", () => {
    expect(coerceUrl("javascript:alert(1)")).toBeNull();
  });

  it("rejects empty input", () => {
    expect(coerceUrl("")).toBeNull();
    expect(coerceUrl("   ")).toBeNull();
  });
});

describe("normalizeUrl", () => {
  it("strips protocol, www, utm params, and sorts remaining query params", () => {
    expect(normalizeUrl("https://www.example.com/page?utm_source=x&b=2&a=1")).toBe(
      "example.com/page?a=1&b=2",
    );
  });

  it("collapses trailing slashes and strips index.html", () => {
    expect(normalizeUrl("https://example.com/page/")).toBe("example.com/page");
    expect(normalizeUrl("https://example.com/index.html")).toBe("example.com");
  });

  it("strips www2 and m. prefixes", () => {
    expect(normalizeUrl("https://www2.example.com/a")).toBe("example.com/a");
    expect(normalizeUrl("https://m.example.com/a")).toBe("example.com/a");
  });

  it("keeps non-default ports and drops default ones", () => {
    expect(normalizeUrl("http://example.com:8080/x")).toBe("example.com:8080/x");
    expect(normalizeUrl("https://example.com:443/x")).toBe("example.com/x");
  });

  it("drops common tracking params like fbclid", () => {
    expect(normalizeUrl("https://example.com/a?fbclid=abc")).toBe("example.com/a");
  });
});

describe("urlPageKey / hostOf / rootDomain", () => {
  it("ignores query params", () => {
    expect(urlPageKey("https://example.com/p?a=1")).toBe("example.com/p");
    expect(urlPageKey("https://example.com/p?a=2")).toBe(urlPageKey("https://example.com/p"));
  });

  it("returns the bare hostname", () => {
    expect(hostOf("https://www.Example.com/x")).toBe("example.com");
    expect(hostOf("not a url")).toBe("");
  });

  it("reduces hosts to the registrable domain", () => {
    expect(rootDomain("https://docs.github.com/x")).toBe("github.com");
    expect(rootDomain("https://www.bbc.co.uk/x")).toBe("bbc.co.uk");
    expect(rootDomain("https://example.com")).toBe("example.com");
  });
});

describe("displayUrl", () => {
  it("shows host and path without protocol", () => {
    expect(displayUrl("https://www.example.com/a/b")).toBe("example.com/a/b");
  });

  it("omits root path", () => {
    expect(displayUrl("https://example.com/")).toBe("example.com");
  });

  it("returns input when unparseable", () => {
    expect(displayUrl("not a url")).toBe("not a url");
  });
});

describe("guessTitle", () => {
  it("formats GitHub repos as owner/repo", () => {
    expect(guessTitle("https://github.com/owner/repo")).toBe("owner/repo · GitHub");
  });

  it("recognizes YouTube videos", () => {
    expect(guessTitle("https://www.youtube.com/watch?v=abc123")).toBe("YouTube video abc123");
  });

  it("title-cases a descriptive slug", () => {
    expect(guessTitle("https://example.com/hello-world-page")).toBe("Hello World Page · example.com");
  });

  it("falls back to the brand name", () => {
    expect(guessTitle("https://example.com")).toBe("Example");
  });
});

describe("extractUrls", () => {
  it("pulls embedded URLs out of prose", () => {
    const urls = extractUrls("check https://a.com/x and also https://b.com/y ok");
    expect(urls).toContain("https://a.com/x");
    expect(urls).toContain("https://b.com/y");
  });

  it("detects bare domains on their own line", () => {
    expect(extractUrls("example.com")).toEqual(["https://example.com/"]);
  });

  it("deduplicates the same URL", () => {
    expect(extractUrls("https://a.com https://a.com")).toHaveLength(1);
  });
});

describe("splitCaptureLine", () => {
  it("keeps the text before a pasted URL as the title", () => {
    expect(splitCaptureLine("Release notes https://example.com/notes")).toEqual({
      url: "https://example.com/notes",
      title: "Release notes",
    });
  });

  it("accepts a bare URL with no title", () => {
    expect(splitCaptureLine("https://example.com")).toEqual({
      url: "https://example.com/",
      title: "",
    });
  });

  it("returns null for text without a web address", () => {
    expect(splitCaptureLine("just some thoughts")).toBeNull();
    expect(splitCaptureLine("   ")).toBeNull();
  });
});
