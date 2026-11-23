import { beforeEach, describe, expect, it } from "vitest";
import { emptyWorkspace, useStore } from "@/lib/store";

beforeEach(() => {
  (globalThis as any).localStorage.clear();
  useStore.setState({
    data: emptyWorkspace(),
    undoStack: [],
    hydrated: false,
    loadError: null,
    captureOpen: false,
  });
  useStore.getState().dismissLoadError();
});

describe("bulkTagLinks", () => {
  it("adds a tag to every selected link in one store commit", () => {
    const a = useStore.getState().addLink({ url: "https://a.example.com", tags: [] });
    const b = useStore.getState().addLink({ url: "https://b.example.com", tags: ["existing"] });
    const untouched = useStore.getState().addLink({ url: "https://c.example.com", tags: ["keep"] });
    const stackBefore = useStore.getState().undoStack.length;

    useStore.getState().bulkTagLinks([a.id, b.id], "Work");

    expect(useStore.getState().undoStack.length).toBe(stackBefore + 1);
    expect(useStore.getState().data.links.find((l) => l.id === a.id)?.tags).toEqual(["work"]);
    expect(useStore.getState().data.links.find((l) => l.id === b.id)?.tags).toEqual(["existing", "work"]);
    expect(useStore.getState().data.links.find((l) => l.id === untouched.id)?.tags).toEqual(["keep"]);
  });

  it("removes a tag from every selected link in one store commit", () => {
    const a = useStore.getState().addLink({ url: "https://a.example.com", tags: ["Work", "keep"] });
    const b = useStore.getState().addLink({ url: "https://b.example.com", tags: ["work"] });
    const stackBefore = useStore.getState().undoStack.length;

    useStore.getState().bulkTagLinks([a.id, b.id], undefined, "WORK");

    expect(useStore.getState().undoStack.length).toBe(stackBefore + 1);
    expect(useStore.getState().data.links.find((l) => l.id === a.id)?.tags).toEqual(["keep"]);
    expect(useStore.getState().data.links.find((l) => l.id === b.id)?.tags).toEqual([]);
  });

  it("avoids duplicate tags case-insensitively", () => {
    const link = useStore.getState().addLink({ url: "https://example.com", tags: ["Work"] });
    const stackBefore = useStore.getState().undoStack.length;

    useStore.getState().bulkTagLinks([link.id], "WORK");
    useStore.getState().bulkTagLinks([link.id], "work");

    expect(useStore.getState().data.links.find((l) => l.id === link.id)?.tags).toEqual(["Work"]);
    // Each non-empty bulk edit is its own commit; duplicate avoidance does not create extra state.
    expect(useStore.getState().undoStack.length).toBe(stackBefore + 2);
  });

  it("does nothing for an empty selection", () => {
    const stackBefore = useStore.getState().undoStack.length;
    useStore.getState().bulkTagLinks([]);
    expect(useStore.getState().undoStack.length).toBe(stackBefore);
  });
});