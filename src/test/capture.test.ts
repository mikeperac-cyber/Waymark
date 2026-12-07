import { describe, expect, it } from "vitest";
import { captureTarget } from "../lib/capture";

describe("captureTarget", () => {
  it("prefers the url and falls back to the title", () => {
    expect(captureTarget({ url: "https://example.com/post" })).toEqual({
      url: "https://example.com/post",
      title: "https://example.com/post",
    });
    expect(captureTarget({ url: "https://example.com/post", title: "Read later" })).toEqual({
      url: "https://example.com/post",
      title: "Read later",
    });
  });

  it("uses shared text when no url is present", () => {
    expect(captureTarget({ text: "https://example.com/shared" })).toEqual({
      url: "https://example.com/shared",
      title: "https://example.com/shared",
    });
  });

  it("falls back from a malformed url to valid text", () => {
    expect(captureTarget({ url: "not a url", text: "https://example.com/ok" })?.url).toBe(
      "https://example.com/ok",
    );
  });

  it("rejects anything that is not http(s)", () => {
    expect(captureTarget({ url: "javascript:alert(1)" })).toBeNull();
    expect(captureTarget({ text: "just some notes" })).toBeNull();
    expect(captureTarget({})).toBeNull();
  });
});
