import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { GitBranch, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useStore } from "@/lib/store";
import { PageHeader, EmptyState } from "@/components/common";
import { buildDependencyGraph } from "@/lib/dependency-graph";
import { cn } from "@/lib/utils";

const NODE_W = 180;
const NODE_H = 52;
const H_GAP = 60;
const V_GAP = 20;

const STATUS_COLOR: Record<string, string> = {
  done: "fill-emerald-500",
  doing: "fill-sky-500",
  todo: "fill-slate-400",
};

const STATUS_STROKE: Record<string, string> = {
  done: "stroke-emerald-600",
  doing: "stroke-sky-600",
  todo: "stroke-slate-500",
};

export function DependencyGraphPage() {
  const tasks = useStore((s) => s.data.tasks);

  const graph = useMemo(() => buildDependencyGraph(tasks), [tasks]);

  const hasEdges = graph.edges.length > 0;

  // Layout: group nodes by depth, place in columns
  const { positioned, maxDepth } = useMemo(() => {
    const byDepth = new Map<number, typeof graph.nodes>();
    for (const n of graph.nodes) {
      const arr = byDepth.get(n.depth) ?? [];
      arr.push(n);
      byDepth.set(n.depth, arr);
    }
    const maxD = Math.max(0, ...Array.from(byDepth.keys()));
    const pos: { id: string; x: number; y: number; title: string; status: string }[] = [];
    for (let d = 0; d <= maxD; d++) {
      const nodesAtDepth = byDepth.get(d) ?? [];
      nodesAtDepth.forEach((n, i) => {
        pos.push({
          id: n.id,
          x: d * (NODE_W + H_GAP) + 20,
          y: i * (NODE_H + V_GAP) + 20,
          title: n.title,
          status: n.status,
        });
      });
    }
    return { positioned: pos, maxDepth: maxD };
  }, [graph]);

  const posMap = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    for (const p of positioned) m.set(p.id, { x: p.x, y: p.y });
    return m;
  }, [positioned]);

  const svgW = (maxDepth + 1) * (NODE_W + H_GAP) + 40;
  const maxNodesInCol = Math.max(1, ...positioned.reduce((acc, p) => {
    const col = Math.floor((p.x - 20) / (NODE_W + H_GAP));
    acc[col] = (acc[col] ?? 0) + 1;
    return acc;
  }, [] as number[]));
  const svgH = maxNodesInCol * (NODE_H + V_GAP) + 40;

  const blockedCount = graph.blocked.size;
  const readyCount = graph.ready.size;

  if (!hasEdges) {
    return (
      <>
        <PageHeader title="Task Dependency Graph" />
        <EmptyState
          icon={<GitBranch className="h-10 w-10 opacity-30" />}
          title="No dependencies yet"
          body="Add task dependencies in the task editor to visualise their order and blockers here."
          hue="plan"
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title="Task Dependency Graph" />
      <div className="mb-4 flex gap-4 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-emerald-500" /> Done
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-sky-500" /> In progress
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-slate-400" /> To do
        </span>
        {blockedCount > 0 && (
          <span className="flex items-center gap-1.5 text-amber-600">
            <AlertTriangle className="h-3.5 w-3.5" /> {blockedCount} blocked
          </span>
        )}
        {readyCount > 0 && (
          <span className="flex items-center gap-1.5 text-emerald-600">
            <CheckCircle2 className="h-3.5 w-3.5" /> {readyCount} ready to start
          </span>
        )}
      </div>

      <div className="overflow-auto rounded-xl border border-border bg-card p-2">
        <svg width={svgW} height={svgH} className="min-w-full">
          <defs>
            <marker id="arrowhead" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" className="fill-slate-400" />
            </marker>
          </defs>
          {/* Edges */}
          {graph.edges.map((e) => {
            const from = posMap.get(e.from);
            const to = posMap.get(e.to);
            if (!from || !to) return null;
            return (
              <line
                key={`${e.from}-${e.to}`}
                x1={from.x + NODE_W}
                y1={from.y + NODE_H / 2}
                x2={to.x}
                y2={to.y + NODE_H / 2}
                className="stroke-slate-400"
                strokeWidth={1.5}
                markerEnd="url(#arrowhead)"
              />
            );
          })}
          {/* Nodes */}
          {positioned.map((n) => {
            const blocked = graph.blocked.has(n.id);
            return (
              <g key={n.id}>
                <rect
                  x={n.x} y={n.y} width={NODE_W} height={NODE_H} rx={8}
                  className={cn(
                    "stroke-2",
                    blocked ? "stroke-amber-400" : STATUS_STROKE[n.status] ?? "stroke-slate-500",
                    blocked ? "fill-amber-50" : "fill-card",
                  )}
                />
                <text
                  x={n.x + 10} y={n.y + 20}
                  className="fill-foreground text-[11px] font-semibold"
                >
                  {n.title.length > 20 ? n.title.slice(0, 20) + "…" : n.title}
                </text>
                <text
                  x={n.x + 10} y={n.y + 36}
                  className="fill-muted-foreground text-[10px]"
                >
                  {blocked ? "⚠ Blocked" : n.status === "done" ? "✓ Done" : n.status === "doing" ? "▶ In progress" : "○ To do"}
                </text>
                <circle cx={n.x + NODE_W - 12} cy={n.y + NODE_H - 12} r={5}
                  className={STATUS_COLOR[n.status] ?? "fill-slate-400"}
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Blocked tasks list */}
      {blockedCount > 0 && (
        <div className="mt-4">
          <h2 className="mb-2 text-sm font-semibold text-amber-700">Blocked tasks</h2>
          <ul className="space-y-1 text-sm">
            {graph.nodes.filter((n) => graph.blocked.has(n.id)).map((n) => (
              <li key={n.id} className="flex items-center gap-2">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                <span>{n.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
