import { describe, it, expect } from "vitest";
import { buildDependencyGraph } from "@/lib/dependency-graph";
import type { Task } from "@/lib/types";

function mkTask(id: string, opts: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    details: "",
    status: "todo",
    priority: "medium",
    dueDate: null,
    parent: null,
    completedAt: null,
    subtasks: [],
    dependencies: [],
    recurrence: "none",
    tags: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    archivedAt: null,
    ...opts,
  };
}

const dep = (id: string) => [{ type: "task" as const, id }];

describe("buildDependencyGraph", () => {
  it("orders chains and assigns depth", () => {
    const g = buildDependencyGraph([mkTask("c", { dependencies: dep("b") }), mkTask("b", { dependencies: dep("a") }), mkTask("a")]);
    expect(g.order).toEqual(["a", "b", "c"]);
    const byId = Object.fromEntries(g.nodes.map((n) => [n.id, n.depth]));
    expect(byId).toEqual({ a: 0, b: 1, c: 2 });
  });

  it("marks tasks blocked by incomplete dependencies", () => {
    const g = buildDependencyGraph([mkTask("a"), mkTask("b", { dependencies: dep("a") })]);
    expect(g.blocked.has("b")).toBe(true);
    expect(g.blocked.has("a")).toBe(false);
  });

  it("marks a task ready once all dependencies are done", () => {
    const g = buildDependencyGraph([
      mkTask("a", { status: "done" }),
      mkTask("b", { dependencies: dep("a") }),
      mkTask("c", { dependencies: dep("b") }),
    ]);
    expect(g.ready.has("b")).toBe(true);
    expect(g.ready.has("c")).toBe(false);
    expect(g.blocked.has("c")).toBe(true);
  });

  it("excludes archived tasks and drops edges to them", () => {
    const g = buildDependencyGraph([
      mkTask("a", { archivedAt: "2026-01-02T00:00:00.000Z" }),
      mkTask("b", { dependencies: dep("a") }),
    ]);
    expect(g.nodes.map((n) => n.id).sort()).toEqual(["b"]);
    expect(g.edges).toHaveLength(0);
    expect(g.blocked.has("b")).toBe(false);
  });

  it("current behavior: cyclic dependencies are dropped from the topological order but still reported blocked", () => {
    const g = buildDependencyGraph([
      mkTask("x", { dependencies: dep("y") }),
      mkTask("y", { dependencies: dep("x") }),
      mkTask("z"),
    ]);
    expect(g.order).toEqual(["z"]);
    expect(g.blocked.has("x")).toBe(true);
    expect(g.blocked.has("y")).toBe(true);
  });
});
