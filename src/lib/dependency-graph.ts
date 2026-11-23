import type { Task, ParentRef } from "./types";

export interface DepNode {
  id: string;
  title: string;
  status: "todo" | "doing" | "done";
  priority: string;
  depth: number;
}

export interface DepEdge {
  from: string;
  to: string;
}

export interface DependencyGraph {
  nodes: DepNode[];
  edges: DepEdge[];
  /** Topological order (tasks with no deps first) */
  order: string[];
  /** Tasks that are blocked by an incomplete dependency */
  blocked: Set<string>;
  /** Tasks ready to start (all deps done, not done themselves) */
  ready: Set<string>;
}

/** Build a dependency graph from a flat task list, traversing subtasks too. */
export function buildDependencyGraph(tasks: Task[]): DependencyGraph {
  // Collect all tasks including subtasks
  const allTasks: Task[] = [];
  function walk(list: Task[]) {
    for (const t of list) {
      if (!t.archivedAt) allTasks.push(t);
      walk(t.subtasks ?? []);
    }
  }
  walk(tasks);

  const byId = new Map<string, Task>();
  for (const t of allTasks) byId.set(t.id, t);

  const nodes: DepNode[] = [];
  const edges: DepEdge[] = [];
  const children = new Map<string, string[]>();

  for (const t of allTasks) {
    nodes.push({ id: t.id, title: t.title, status: t.status, priority: t.priority, depth: 0 });
    const deps = (t.dependencies ?? []).filter((d: ParentRef) => d.type === "task" && byId.has(d.id));
    for (const dep of deps) {
      edges.push({ from: dep.id, to: t.id });
      const arr = children.get(dep.id) ?? [];
      arr.push(t.id);
      children.set(dep.id, arr);
    }
  }

  // Topological sort (Kahn's algorithm)
  const inDegree = new Map<string, number>();
  for (const n of nodes) inDegree.set(n.id, 0);
  for (const e of edges) inDegree.set(e.to, (inDegree.get(e.to) ?? 0) + 1);

  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }

  const order: string[] = [];
  // Head index instead of queue.shift(): O(1) dequeue, no array re-indexing.
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    order.push(id);
    for (const child of children.get(id) ?? []) {
      const newDeg = (inDegree.get(child) ?? 1) - 1;
      inDegree.set(child, newDeg);
      if (newDeg === 0) queue.push(child);
    }
  }

  // Assign depth from topological order
  const depthMap = new Map<string, number>();
  for (const id of order) {
    let maxParentDepth = -1;
    for (const e of edges) {
      if (e.to === id) {
        maxParentDepth = Math.max(maxParentDepth, depthMap.get(e.from) ?? 0);
      }
    }
    depthMap.set(id, maxParentDepth + 1);
  }
  for (const n of nodes) n.depth = depthMap.get(n.id) ?? 0;

  // Blocked = has an incomplete dependency
  const blocked = new Set<string>();
  for (const e of edges) {
    const dep = byId.get(e.from);
    if (dep && dep.status !== "done") blocked.add(e.to);
  }

  // Ready = not done, has deps, all deps are done
  const ready = new Set<string>();
  for (const t of allTasks) {
    if (t.status === "done" || t.archivedAt) continue;
    const deps = (t.dependencies ?? []).filter((d: ParentRef) => d.type === "task" && byId.has(d.id));
    if (deps.length === 0) continue;
    const allDone = deps.every((d: ParentRef) => byId.get(d.id)?.status === "done");
    if (allDone) ready.add(t.id);
  }

  return { nodes, edges, order, blocked, ready };
}
