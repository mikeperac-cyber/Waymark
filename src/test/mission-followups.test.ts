import { beforeEach, describe, expect, it } from "vitest";
import { emptyWorkspace, useStore } from "@/lib/store";
import { hashPassword, verifyPassword } from "@/lib/app-lock";

beforeEach(() => {
  (globalThis as any).localStorage.clear();
  useStore.setState({ data: emptyWorkspace(), undoStack: [], hydrated: false, loadError: null, captureOpen: false });
  useStore.getState().dismissLoadError();
});

describe("app lock", () => {
  it("hashes and verifies passwords", async () => {
    const hash = await hashPassword("secret");
    expect(await verifyPassword("secret", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
  });
});
