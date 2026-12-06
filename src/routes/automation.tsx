import { useState } from "react";
import { toast } from "sonner";
import { Zap, History } from "lucide-react";
import { PageHeader, Button, EmptyState, inputCls } from "@/components/common";
import { useStore } from "@/lib/store";
import { runAutomationRules } from "@/lib/automation";
import { cn } from "@/lib/utils";
import { uid } from "@/lib/id";

export function AutomationPage() {
  const data = useStore((s) => s.data);
  const updateSettings = useStore((s) => s.updateSettings);
  const rules = data.settings.automationRules ?? [];
  const [name, setName] = useState("");

  const addRule = () => {
    if (!name.trim()) return;
    updateSettings({
      automationRules: [
        ...rules,
        {
          id: uid(),
          name: name.trim(),
          enabled: true,
          condition: "stale_inbox_links",
          action: "archive",
          thresholdDays: 30,
        },
      ],
    });
    setName("");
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
        <div className="flex gap-2">
          <input
            className={cn(inputCls, "flex-1")}
            placeholder="New automation rule name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button onClick={addRule}>Add rule</Button>
          <Button onClick={runRules}>Run now</Button>
        </div>
        {!rules.length ? (
          <EmptyState icon={<Zap className="h-5 w-5" />} title="No automation rules" body="Add a rule to archive stale inbox links or completed tasks automatically." />
        ) : (
          <div className="space-y-2">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-center gap-3 rounded-md border border-border p-3">
                <input type="checkbox" checked={rule.enabled} onChange={() => toggle(rule.id)} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{rule.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {rule.condition.replace(/_/g, " ")} · {rule.action}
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