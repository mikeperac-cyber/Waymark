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

function archiveLinks(data: WorkspaceData, ids: string[], now: Date): WorkspaceData {
  const idSet = new Set(ids);
  return {
    ...data,
    links: data.links.map((link) =>
      idSet.has(link.id) ? { ...link, archivedAt: now.toISOString() } : link,
    ),
  };
}

function tagLinks(data: WorkspaceData, ids: string[], tag: string): WorkspaceData {
  const idSet = new Set(ids);
  return {
    ...data,
    links: data.links.map((link) =>
      idSet.has(link.id) && !link.tags.includes(tag)
        ? { ...link, tags: [...link.tags, tag] }
        : link,
    ),
  };
}

function tagTasks(data: WorkspaceData, ids: string[], tag: string): WorkspaceData {
  const idSet = new Set(ids);
  return {
    ...data,
    tasks: data.tasks.map((task) =>
      idSet.has(task.id) && !task.tags.includes(tag) ? { ...task, tags: [...task.tags, tag] } : task,
    ),
  };
}

function archiveTasks(data: WorkspaceData, ids: string[], now: Date): WorkspaceData {
  const idSet = new Set(ids);
  return {
    ...data,
    tasks: data.tasks.map((task) =>
      idSet.has(task.id) ? { ...task, archivedAt: now.toISOString() } : task,
    ),
  };
}

export function runAutomationRules(data: WorkspaceData, now = new Date()): AutomationResult {
  let next = { ...data };
  const applied: AutomationResult["applied"] = [];
  const todayStr = today();

  for (const rule of next.settings.automationRules ?? []) {
    if (!rule.enabled) continue;
    let ids: string[] = [];

    if (rule.condition === "stale_inbox_links") {
      const cutoff = now.getTime() - (rule.thresholdDays ?? 30) * 86_400_000;
      ids = next.links
        .filter((link) => !link.archivedAt && link.status === "inbox" && Date.parse(link.createdAt) < cutoff)
        .map((link) => link.id);
      next = rule.action === "archive" ? archiveLinks(next, ids, now) : tagLinks(next, ids, rule.value ?? "stale");
    }

    if (rule.condition === "overdue_tasks" && rule.action === "tag") {
      ids = next.tasks
        .filter((task) => !task.archivedAt && task.status !== "done" && Boolean(task.dueDate) && task.dueDate! < todayStr)
        .map((task) => task.id);
      next = tagTasks(next, ids, rule.value || "stale");
    }

    if (rule.condition === "done_tasks" && rule.action === "archive") {
      const cutoff = now.getTime() - (rule.thresholdDays ?? 14) * 86_400_000;
      ids = next.tasks
        .filter((task) => !task.archivedAt && task.status === "done" && task.completedAt && Date.parse(task.completedAt) < cutoff)
        .map((task) => task.id);
      next = archiveTasks(next, ids, now);
    }

    if (rule.condition === "domain_tag" && rule.action === "tag") {
      const domain = (rule.value ?? "").toLowerCase();
      ids = next.links
        .filter((link) => !link.archivedAt && (!domain || domainOf(link.url) === domain))
        .map((link) => link.id);
      const tag =
        rule.value && !domain
          ? rule.value
          : ids.map((id) => domainOf(next.links.find((link) => link.id === id)!.url)).find(Boolean) ?? "domain";
      next = tagLinks(next, ids, tag);
    }

    if (ids.length > 0) applied.push({ ruleId: rule.id, count: ids.length });
  }

  return { data: next, applied };
}