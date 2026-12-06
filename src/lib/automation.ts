import type { WorkspaceData } from "./types";
import { today } from "./dates";

export interface AutomationResult {
  data: WorkspaceData;
  applied: { ruleId: string; count: number }[];
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function runAutomationRules(data: WorkspaceData, now = new Date()): AutomationResult {
  let next = { ...data };
  const applied: AutomationResult["applied"] = [];
  const todayStr = today();

  for (const rule of next.settings.automationRules ?? []) {
    if (!rule.enabled) continue;
    let ids: string[] = [];

    if (rule.condition === "stale_inbox_links") {
      const threshold = (rule.thresholdDays ?? 30) * 86_400_000;
      const cutoff = now.getTime() - threshold;
      ids = next.links
        .filter((link) => !link.archivedAt && link.status === "inbox")
        .filter((link) => Date.parse(link.createdAt) < cutoff)
        .map((link) => link.id);
      if (rule.action === "archive" && ids.length) {
        const idSet = new Set(ids);
        next = {
          ...next,
          links: next.links.map((link) =>
            idSet.has(link.id) ? { ...link, archivedAt: now.toISOString() } : link,
          ),
        };
      }
      if (rule.action === "tag" && rule.value && ids.length) {
        const idSet = new Set(ids);
        next = {
          ...next,
          links: next.links.map((link) =>
            idSet.has(link.id) && !link.tags.includes(rule.value!)
              ? { ...link, tags: [...link.tags, rule.value!] }
              : link,
          ),
        };
      }
    }

    if (rule.condition === "overdue_tasks") {
      ids = next.tasks
        .filter((task) => !task.archivedAt && task.status !== "done" && task.dueDate && task.dueDate < todayStr)
        .map((task) => task.id);
      if (rule.action === "tag" && ids.length) {
        const tag = rule.value || "stale";
        const idSet = new Set(ids);
        next = {
          ...next,
          tasks: next.tasks.map((task) =>
            idSet.has(task.id) && !task.tags.includes(tag)
              ? { ...task, tags: [...task.tags, tag] }
              : task,
          ),
        };
      }
    }

    if (rule.condition === "done_tasks") {
      const days = rule.thresholdDays ?? 14;
      const cutoff = now.getTime() - days * 86_400_000;
      ids = next.tasks
        .filter((task) => !task.archivedAt && task.status === "done" && task.completedAt)
        .filter((task) => Date.parse(task.completedAt!) < cutoff)
        .map((task) => task.id);
      if (rule.action === "archive" && ids.length) {
        const idSet = new Set(ids);
        next = {
          ...next,
          tasks: next.tasks.map((task) =>
            idSet.has(task.id) ? { ...task, archivedAt: now.toISOString() } : task,
          ),
        };
      }
    }

    if (rule.condition === "domain_tag") {
      const domain = (rule.value ?? "").toLowerCase();
      ids = next.links
        .filter((link) => !link.archivedAt)
        .filter((link) => !domain || domainOf(link.url) === domain)
        .map((link) => link.id);
      if (rule.action === "tag" && ids.length) {
        const idSet = new Set(ids);
        next = {
          ...next,
          links: next.links.map((link) => {
            if (!idSet.has(link.id)) return link;
            const tag = rule.value ? rule.value : domainOf(link.url);
            if (!tag || link.tags.includes(tag)) return link;
            return { ...link, tags: [...link.tags, tag] };
          }),
        };
      }
    }

    if (ids.length > 0) applied.push({ ruleId: rule.id, count: ids.length });
  }

  return { data: next, applied };
}