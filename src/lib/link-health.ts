import type { LinkItem } from "./types";
import { coerceUrl, normalizeUrl } from "./url";

export type LinkHealthState = "ok" | "stale" | "invalid" | "duplicate";

export interface LinkHealth {
  state: LinkHealthState;
  reason: string;
}

const STALE_DAYS = 30;
const DAY_MS = 86_400_000;

export function getLinkHealth(link: LinkItem, links: LinkItem[], now = Date.now()): LinkHealth {
  if (!coerceUrl(link.url)) {
    return { state: "invalid", reason: "This address is not a valid web URL." };
  }

  const key = normalizeUrl(link.url);
  const duplicate = links.some(
    (other) =>
      other.id !== link.id &&
      !other.archivedAt &&
      normalizeUrl(other.url) === key,
  );
  if (duplicate) {
    return { state: "duplicate", reason: "Another active link points to the same page." };
  }

  if (link.status === "inbox") {
    const created = Date.parse(link.createdAt);
    if (Number.isFinite(created) && now - created > STALE_DAYS * DAY_MS) {
      return { state: "stale", reason: "Still in the inbox after 30 days." };
    }
  }

  return { state: "ok", reason: "" };
}

export function countLinksNeedingReview(links: LinkItem[], now = Date.now()): number {
  const active = links.filter((link) => !link.archivedAt);
  return active.filter((link) => getLinkHealth(link, active, now).state !== "ok").length;
}
