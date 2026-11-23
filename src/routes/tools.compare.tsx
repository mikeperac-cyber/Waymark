import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Globe,
  Watch,
  DollarSign,
  Star,
  X,
  Check,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/store";
import type { Tool, ToolComparison } from "@/lib/types";
import {
  PageHeader,
  Panel,
  btnPrimary,
  btnSecondary,
  btnGhost,
  btnIcon,
  inputCls,
  Select,
} from "@/components/common";
import { cn } from "@/lib/utils";

const DEFAULT_CRITERIA = ["Cost", "Ease of use", "Features", "Performance", "Support"];

export function ToolsComparePage() {
  const navigate = useNavigate();
  const hash = typeof window !== "undefined" ? window.location.hash : "";
  const queryString = hash.includes("?") ? hash.split("?")[1] : window.location.search.replace(/^\?/, "");
  const search = new URLSearchParams(queryString);
  const data = useStore((s) => s.data);
  const tools = data.tools.filter((t) => !t.archivedAt);
  const addToolComparison = useStore((s) => s.addToolComparison);
  const updateToolComparison = useStore((s) => s.updateToolComparison);
  const deleteToolComparison = useStore((s) => s.deleteToolComparison);
  const toolComparisons = useStore((s) => s.data.toolComparisons);

  const compareId = search.get("id") ?? undefined;
  const [editing, setEditing] = useState(false);
  const [toolA, setToolA] = useState<string>(tools[0]?.id ?? "");
  const [toolB, setToolB] = useState<string>(tools[1]?.id ?? "");
  const [name, setName] = useState("");
  const [notes, setNotes] = useState("");
  const [criteria, setCriteria] = useState<string[]>([...DEFAULT_CRITERIA]);
  const [scores, setScores] = useState<Record<string, { a: number; b: number }>>({});

  const toolAObj = tools.find((t) => t.id === toolA);
  const toolBObj = tools.find((t) => t.id === toolB);

  // Load a saved comparison when the id param is present
  useEffect(() => {
    if (!compareId) return;
    const saved = toolComparisons.find((c) => c.id === compareId);
    if (!saved) return;
    setToolA(saved.toolA);
    setToolB(saved.toolB);
    setName(saved.name);
    setNotes(saved.notes);
    setCriteria(saved.criteria);
    setScores(saved.scores);
    setEditing(true);
  }, [compareId, toolComparisons]);

  // Ensure scores exist for all criteria (useEffect, not useMemo — setState in useMemo is an anti-pattern)
  useEffect(() => {
    setScores((prev) => {
      const next = { ...prev };
      for (const c of criteria) {
        if (!next[c]) next[c] = { a: 0, b: 0 };
      }
      return next;
    });
  }, [criteria]);

  const avgA = useMemo(() => {
    const vals = criteria.map((c) => scores[c]?.a ?? 0).filter((v) => v > 0);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  }, [criteria, scores]);
  const avgB = useMemo(() => {
    const vals = criteria.map((c) => scores[c]?.b ?? 0).filter((v) => v > 0);
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  }, [criteria, scores]);

  const winner = useMemo(() => {
    if (avgA > avgB) return "a";
    if (avgB > avgA) return "b";
    if (avgA > 0) return "tie";
    return null;
  }, [avgA, avgB]);

  const save = useCallback(() => {
    if (!toolA || !toolB || toolA === toolB) {
      toast("Pick two different tools", {
        description: "Select two distinct tools to compare.",
      });
      return;
    }
    const input: Parameters<typeof addToolComparison>[0] = {
      name: name || `${toolAObj?.name} vs ${toolBObj?.name}`,
      toolA,
      toolB,
      criteria,
      scores,
      notes,
      winner: avgA > avgB ? "a" : avgB > avgA ? "b" : avgA > 0 ? "tie" : null,
    };
    if (compareId) {
      updateToolComparison(compareId, input);
      toast.success("Comparison updated");
    } else {
      addToolComparison(input);
      toast.success("Comparison created");
    }
    setEditing(false);
  }, [toolA, toolB, toolAObj, toolBObj, name, criteria, scores, notes, avgA, avgB, compareId, updateToolComparison, addToolComparison]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tool Comparison"
        description="Side-by-side scoring to decide which tool to adopt."
        actions={
          <div className="flex items-center gap-2">
            <button className={btnSecondary} onClick={() => setEditing(true)}>
              <X className="h-4 w-4" /> {editing ? "Cancel" : "Edit"}
            </button>
            <button className={btnPrimary} onClick={save}>
              <Trophy className="h-4 w-4" /> Save comparison
            </button>
          </div>
        }
      />

      {/* Tool pickers */}
      <Panel title="Compare two tools" hue="capture" icon={<Globe className="h-4 w-4" />}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Tool A</label>
            <Select
              value={toolA}
              options={tools.map((t) => ({ value: t.id, label: t.name }))}
              onChange={setToolA}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Tool B</label>
            <Select
              value={toolB}
              options={tools.map((t) => ({ value: t.id, label: t.name }))}
              onChange={setToolB}
            />
          </div>
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Comparison name</label>
          <input
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Notion vs Obsidian"
          />
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Criteria</label>
          <div className="flex flex-wrap gap-2">
            {criteria.map((c, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  className={inputCls}
                  value={c}
                  onChange={(e) => {
                    const next = [...criteria];
                    next[i] = e.target.value;
                    setCriteria(next);
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = criteria.filter((_, ix) => ix !== i);
                    setCriteria(next);
                  }}
                  className={btnIcon}
                  title="Remove criterion"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setCriteria([...criteria, ""])}
              className={btnGhost}
            >
            Add criterion
            </button>
          </div>
        </div>
        <div className="mt-4">
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Notes</label>
          <textarea
            className={cn(inputCls, "min-h-[80px]")}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Pros, cons, verdict…"
          />
        </div>
      </Panel>

      {/* Scoring matrix */}
      {toolAObj && toolBObj && criteria.length > 0 ? (
        <Panel
          title="Scoring matrix"
          hue="plan"
          icon={<Watch className="h-4 w-4" />}
          bodyClassName="p-3"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left pb-3 text-xs font-medium text-muted-foreground w-24">Criterion</th>
                  <th className="text-left pb-3 text-xs font-medium text-muted-foreground pr-4">
                    {toolAObj.name}
                  </th>
                  <th className="text-left pb-3 text-xs font-medium text-muted-foreground pr-4">
                    {toolBObj.name}
                  </th>
                </tr>
              </thead>
              <tbody>
                {criteria.map((c) => (
                  <tr key={c} className="border-b border-border/50">
                    <td className="py-3 text-sm">{c}</td>
                    <td className="py-3 pr-4">
                      <input
                        type="number"
                        min={0}
                        max={10}
                        className="w-12 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring"
                        value={scores[c]?.a ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                          setScores((prev) => ({
                            ...prev,
                            [c]: { ...(prev[c] ?? { a: 0, b: 0 }), a: v },
                          }));
                        }}
                      />
                    </td>
                    <td className="py-3 pr-4">
                      <input
                        type="number"
                        min={0}
                        max={10}
                        className="w-12 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring"
                        value={scores[c]?.b ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(10, Number(e.target.value) || 0));
                          setScores((prev) => ({
                            ...prev,
                            [c]: { ...(prev[c] ?? { a: 0, b: 0 }), b: v },
                          }));
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Winner */}
          <div className={cn(
            "mt-6 p-4 rounded-xl flex items-center gap-3 border",
            avgA > avgB ? "border-success bg-success-soft/20" : avgB > avgA ? "border-warning bg-warning-soft/20" : "border-border",
          )}
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-card text-muted-foreground">
              {avgA > avgB ? (
                <Trophy className="h-5 w-5 text-warning" />
              ) : avgB > avgA ? (
                <Trophy className="h-5 w-5 text-warning" />
              ) : (
                <Check className="h-5 w-5" />
              )}
            </div>
            <div>
              <p className="font-medium">
                {avgA > avgB ? `${toolAObj.name} leads` : avgB > avgA ? `${toolBObj.name} leads` : "It's a tie"}
              </p>
              <p className="text-xs text-muted-foreground">
                {avgA.toFixed(1)} vs {avgB.toFixed(1)} average score
              </p>
            </div>
          </div>
        </Panel>
      ) : (
        <Panel title="Scoring matrix" hue="plan" icon={<Watch className="h-4 w-4" />} bodyClassName="p-3">
          <p className="text-sm text-muted-foreground">Select two tools and add criteria to start scoring.</p>
        </Panel>
      )}

      {/* Saved comparisons */}
      {toolComparisons.length > 0 && (
        <Panel title="Saved comparisons" hue="system" icon={<Trophy className="h-4 w-4" />} bodyClassName="p-3">
          <div className="space-y-2">
            {toolComparisons.map((c) => {
              const ta = tools.find((t) => t.id === c.toolA);
              const tb = tools.find((t) => t.id === c.toolB);
              return (
                <div key={c.id} className="row">
                  <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                    <Trophy className="h-3 w-3" />
                    {c.name}
                  </span>
                  <span className="flex-1 truncate text-sm text-muted-foreground">
                    {(ta?.name ?? "?")} vs {(tb?.name ?? "?")}
                  </span>
                  <button
                    className={btnGhost}
                    onClick={() => navigate({ to: "/tools/compare", search: { id: c.id } })}
                  >
                    Open
                  </button>
                  <button
                    className={cn(btnIcon, "text-destructive hover:text-destructive")}
                    onClick={() => {
                      deleteToolComparison(c.id);
                      toast.success("Deleted");
                    }}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </Panel>
      )}
    </div>
  );
}

ToolsComparePage.pageHead = () => ({
  title: "Tool Comparison",
  description: "Score two tools side by side to make better adoption decisions.",
});
