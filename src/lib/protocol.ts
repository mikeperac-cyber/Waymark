/**
 * Deep links for capture: `waymark:add?url=<encoded>`, `waymark://add?url=…`.
 * The main process forwards either a plain http(s) URL (from the command line)
 * or a `waymark:` link, so both arrive on the same `url:open` channel.
 */

const WEB_URL_RE = /^https?:\/\/\S+$/i;

/** Returns the web URL a deep link asks to capture, or null for anything else. */
export function parseDeepLink(value: string): string | null {
  if (typeof value !== "string" || !/^waymark:/i.test(value)) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  // `waymark:add` parses with an empty hostname and pathname "add".
  const action = `${parsed.hostname}${parsed.pathname}`.replace(/^\/+/, "").toLowerCase();
  if (action !== "add") return null;
  const target = parsed.searchParams.get("url");
  return target && WEB_URL_RE.test(target) ? target : null;
}
