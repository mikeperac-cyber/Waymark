import type { WorkspaceData, AutomationRule } from "./types";
import { today } from "./dates";

export interface AutomationResult {
  data: WorkspaceData;
  applied: { ruleId: string; count: number }[];
}

export function runAutomationRules(data: WorkspaceData, now = new Date()): AutomationResult {
  let next = { ...data };
  const applied: AutomationResult["applied"] = [];
  const todayStr = today();
  const staleCutoff = now.getTime() - 30 * 86_400_000;

  for (const rule of next.settings.automationRules ?? []) {
    if (!rule.enabled) continue;
    let count = 0;

    if (rule.condition === "stale_inbox_links") {
      const threshold = (rule.thresholdDays ?? 30) * 86_400_000;
      const cutoff = now.getTime() - threshold;
      const ids = next.links
        .filter((link) => !link.archivedAt && link.status === "inbox")
        .filter((link) => Date.parse(link.createdAt) < cutoff)
        .map((link) => link.id);
      if (rule.action === "archive" && ids.length) {
        next = {
          ...next,
          links: next.links.map((link) =>
            ids.includes(link.id) ? { ...link, archivedAt: now.toISOString() } : link,
          ),
        };
        count = ids.length;
      }
      if (rule.action === "tag" && rule.value && ids.length) {
        next = {
          ...next,
          links: next.links.map((link) =>
            ids.includes(link.id) && !link.tags.includes(rule.value!)
              ? { ...link, tags: [...link.tags, rule.value!] }
              : link,
          ),
        };
        count = ids.length;
      }
    }

    if (rule.condition === "overdue_tasks") {
      const ids = next.tasks
        .filter((task) => !task.archivedAt && task.status !== "done" && task.dueDate && task.dueDate < todayStr)
        .map((task) => task.id);
      if (rule.action === "tag" && rule.value && ids.length) {
        next = {
          ...next,
          tasks: next.tasks.map((task) =>
            ids.includes(task.id) && !task.tags.includes(rule.value!)
              ? { ...task, tags: [...task.tags, rule.value!] }
              : task,
          ),
        };
        count = ids.length;
      }
    }

    if (rule.condition === "done_tasks") {
      const days = rule.thresholdDays ?? 14;
      const cutoff = now.getTime() - days * 86_400_000;
      const ids = next.tasks
        .filter((task) => !task.archivedAt && task.status === "done" && task.completedAt)
        .filter((task) => Date.parse(task.completedAt!) < cutoff)
        .map((task) => task.id);
      if (rule.action === "archive" && ids.length) {
        next = {
          ...next,
          tasks: next.tasks.map((task) =>
            ids.includes(task.id) ? { ...task, archivedAt: now.toISOString() } : task,
          ),
        };
        count = ids.length;
      }
    }

    if (count > 0) applied.push({ ruleId: rule.id, count });
  }

  return { data: next, applied };
}