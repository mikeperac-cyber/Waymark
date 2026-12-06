import { useState } from "react";
import { toast } from "sonner";
import { Zap } from "lucide-react";
import { PageHeader, Button, EmptyState, inputCls, Select } from "@/components/common";
import { useStore } from "@/lib/store";
import { runAutomationRules } from "@/lib/automation";
import { cn } from "@/lib/utils";
import { uid } from "@/lib/id";
import type { AutomationRule } from "@/lib/types";

const CONDITIONS: { value: AutomationRule["condition"]; label: string }[] = [
  { value: "stale_inbox_links", label: "Stale inbox links" },
  { value: "overdue_tasks", label: "Overdue tasks" },
  { value: "done_tasks", label: "Completed tasks" },
  { value: "domain_tag", label: "Links by domain" },
];

const ACTIONS: { value: AutomationRule["action"]; label: string }[] = [
  { value: "archive", label: "Archive" },
  { value: "tag", label: "Tag" },
];

export function AutomationPage() {
  const data = useStore((s) => s.data);
  const updateSettings = useStore((s) => s.updateSettings);
  const rules = data.settings.automationRules ?? [];
  const [name, setName] = useState("");
  const [condition, setCondition] = useState<AutomationRule["condition"]>("stale_inbox_links");
  const [action, setAction] = useState<AutomationRule["action"]>("archive");
  const [value, setValue] = useState("");
  const [days, setDays] = useState("30");

  const addRule = () => {
    if (!name.trim()) return;
    updateSettings({
      automationRules: [
        ...rules,
        {
          id: uid(),
          name: name.trim(),
          enabled: true,
          condition,
          action,
          ...(value.trim() ? { value: value.trim() } : {}),
          thresholdDays: Number(days) || 30,
        },
      ],
    });
    setName("");
    setValue("");
  };

  const runRules = () => {
    const result = runAutomationRules(useStore.getState().data);
    useStore.getState().replaceAll(result.data);
    if (result.applied.length === 0) toast("No automation changes");
    else toast.success(`Applied ${result.applied.length} rule${result.applied.length === 1 ? "" : "s"}`);
  };

  const toggle = (id: string) =>
    updateSettings({
      automationRules: rules.map((rule) => (rule.id === id ? { ...rule, enabled: !rule.enabled } : rule)),
    });

  const remove = (id: string) =>
    updateSettings({ automationRules: rules.filter((rule) => rule.id !== id) });

  return (
    <>
      <PageHeader title="Automation" description="Rules that keep the workspace tidy without manual cleanup." />
      <div className="max-w-3xl space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={cn(inputCls, "sm:col-span-2")} placeholder="New automation rule name" value={name} onChange={(e) => setName(e.target.value)} />
          <Select value={condition} onChange={(v) => setCondition(v as AutomationRule["condition"])} options={CONDITIONS} />
          <Select value={action} onChange={(v) => setAction(v as AutomationRule["action"])} options={ACTIONS} />
          <input className={inputCls} placeholder="Tag or domain (optional)" value={value} onChange={(e) => setValue(e.target.value)} />
          <input className={inputCls} placeholder="Days" value={days} onChange={(e) => setDays(e.target.value)} />
          <div className="flex gap-2 sm:col-span-2">
            <Button onClick={addRule}>Add rule</Button>
            <Button onClick={runRules}>Run now</Button>
          </div>
        </div>
        {!rules.length ? (
          <EmptyState icon={<Zap className="h-5 w-5" />} title="No automation rules" body="Add a rule to archive stale inbox links, tag by domain, or clean up completed tasks." />
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-center gap-3 rounded-md border border-border p-3">
                <input type="checkbox" checked={rule.enabled} onChange={() => toggle(rule.id)} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{rule.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {CONDITIONS.find((c) => c.value === rule.condition)?.label ?? rule.condition} · {ACTIONS.find((a) => a.value === rule.action)?.label ?? rule.action}
                    {rule.value ? ` · ${rule.value}` : ""}
                  </p>
                </div>
                <Button variant="ghost" onClick={() => remove(rule.id)}>Remove</Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}