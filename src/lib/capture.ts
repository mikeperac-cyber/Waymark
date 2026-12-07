const WEB_URL_RE = /^https?:\/\/\S+$/i;

export type CaptureTarget = { url: string; title: string };

/** Resolve the link a capture URL wants to save (url, then shared text). */
export function captureTarget(search: {
  title?: string;
  url?: string;
  text?: string;
}): CaptureTarget | null {
  for (const raw of [search.url, search.text]) {
    const value = raw?.trim();
    if (value && WEB_URL_RE.test(value)) {
      return { url: value, title: search.title?.trim() || value };
    }
  }
  return null;
}