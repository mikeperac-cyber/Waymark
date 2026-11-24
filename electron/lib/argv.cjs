"use strict";

/**
 * Command-line and deep-link parsing.
 *
 * A URL can arrive three ways: as the first launch argument, as the
 * `second-instance` argv when Waymark is already running, or through the
 * `waymark:` protocol. All three paths share this parser so they cannot drift.
 */

const WEB_URL_RE = /^https?:\/\/\S+$/i;

/** First http(s) URL in argv (skips the executable and any switches). */
function extractUrlArg(argv) {
  if (!Array.isArray(argv)) return null;
  for (const arg of argv.slice(1)) {
    if (typeof arg !== "string" || arg.startsWith("-")) continue;
    if (WEB_URL_RE.test(arg)) return arg;
  }
  return null;
}

/** First `waymark:` deep link in argv. */
function extractProtocolUrl(argv) {
  if (!Array.isArray(argv)) return null;
  for (const arg of argv) {
    if (typeof arg === "string" && /^waymark:/i.test(arg)) return arg;
  }
  return null;
}

/**
 * Turn a deep link into what the renderer should open.
 * Supported: waymark:add?url=<encoded>, waymark://add?url=<encoded>.
 * Anything else returns null so unknown links are ignored rather than guessed at.
 */
function parseDeepLink(link) {
  if (typeof link !== "string" || !/^waymark:/i.test(link)) return null;
  let parsed;
  try {
    parsed = new URL(link);
  } catch {
    return null;
  }
  // waymark:add?url=… parses with an empty host, so check pathname+hostname.
  const action = `${parsed.hostname}${parsed.pathname}`.replace(/^\/+/, "").toLowerCase();
  if (action !== "add") return null;
  const target = parsed.searchParams.get("url");
  if (!target || !WEB_URL_RE.test(target)) return null;
  return { action: "add", url: target };
}

module.exports = { extractUrlArg, extractProtocolUrl, parseDeepLink };
