import type { WorkspaceData } from "./types";

export interface AutomationResult {
  data: WorkspaceData;
  applied: { ruleId: string; count: number }[];
}

export function runAutomationRules(data: WorkspaceData, now = new Date()): AutomationResult {
  let next = { ...data };
  const applied: AutomationResult["applied"] = [];

  for (const rule of next.settings.automationRules ?? []) {
    if (!rule.enabled) continue;
    const threshold = (rule.thresholdDays ?? 30) * 86_400_000;
    const cutoff = now.getTime() - threshold;
    const ids = next.links
      .filter((link) => !link.archivedAt && link.status === "inbox")
      .filter((link) => Date.parse(link.createdAt) < cutoff)
      .map((link) => link.id);
    if (!ids.length) continue;
    const idSet = new Set(ids);
    next = {
      ...next,
      links: next.links.map((link) =>
        idSet.has(link.id) ? { ...link, archivedAt: now.toISOString() } : link,
      ),
    };
    applied.push({ ruleId: rule.id, count: ids.length });
  }

  return { data: next, applied };
}