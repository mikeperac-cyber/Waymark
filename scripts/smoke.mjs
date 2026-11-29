#!/usr/bin/env node
/**
 * Desktop smoke test.
 *
 * Launches a real Electron build against a throwaway profile, attaches over the
 * Chrome DevTools Protocol and asserts that the window actually rendered: title,
 * mounted root, the Electron bridge, no onboarding/recovery dialog surprises and
 * no renderer errors. Then it walks Settings → AI and AI Studio inside the
 * packaged binary: provider/model/base URL/key controls, the BYOK key round-trip
 * through preload → main, and that all ten AI features render. Finally it checks
 * that nothing was written to waymark.log.
 *
 * Usage:  bun scripts/smoke.mjs [path-to-exe]
 * Default: release/win-unpacked/Waymark.exe
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const exe = process.argv[2] ? path.resolve(process.argv[2]) : path.join(rootDir, "release", "win-unpacked", "Waymark.exe");
const port = 9400 + Math.floor(Math.random() * 300);
const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "waymark-smoke-"));

const failures = [];
function check(name, ok, detail = "") {
  if (ok) {
    console.log(`ok   ${name}`);
  } else {
    failures.push(detail ? `${name}: ${detail}` : name);
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findPage(timeoutMs = 25_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === "page" && !String(t.url).startsWith("devtools"));
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      /* the app is still starting */
    }
    await sleep(250);
  }
  return null;
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    let nextId = 1;
    const pending = new Map();
    const events = [];
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const { resolve: done, reject: fail } = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) fail(new Error(message.error.message));
        else done(message.result);
      } else if (message.method) {
        events.push(message);
      }
    });
    socket.addEventListener("error", () => reject(new Error("CDP socket error")));
    socket.addEventListener("open", () =>
      resolve({
        events,
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((done, fail) => {
            pending.set(id, { resolve: done, reject: fail });
            socket.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          socket.close();
        },
      }),
    );
  });
}

async function evaluate(client, expression) {
  const result = await client.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || "evaluation failed");
  }
  return result.result.value;
}

async function waitFor(client, expression, timeoutMs = 12_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const value = await evaluate(client, expression);
      if (value) return value;
    } catch {
      /* the renderer is still mounting */
    }
    await sleep(150);
  }
  return null;
}

const child = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`], {
  env: { ...process.env, WAYMARK_USER_DATA: profileDir, WAYMARK_SMOKE: "1" },
  stdio: "ignore",
  detached: false,
});

function stop() {
  try {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/F", "/T", "/PID", String(child.pid)], { stdio: "ignore" });
    } else {
      child.kill("SIGKILL");
    }
  } catch {
    /* already gone */
  }
}

try {
  if (!fs.existsSync(exe)) {
    check("build present", false, `${exe} not found — run bun run desktop:package`);
  } else {
    const page = await findPage();
    check("renderer target available", Boolean(page));
    if (page) {
      const client = await connect(page.webSocketDebuggerUrl);
      await client.send("Runtime.enable");
      await client.send("Log.enable");

      // Reload so startup errors are observed, not just the settled page.
      client.events.length = 0;
      await client.send("Page.enable");
      await client.send("Page.reload", { ignoreCache: true });
      await sleep(2500);

      const state = await evaluate(
        client,
        `(() => {
          const root = document.getElementById("root");
          const text = document.body ? document.body.innerText : "";
          return {
            title: document.title,
            rootChildren: root ? root.children.length : 0,
            bridge: Boolean(window.waymark && window.waymark.isElectron),
            dialogs: document.querySelectorAll('[role="dialog"]').length,
            text: text.slice(0, 600),
          };
        })()`,
      );

      check("window title", state.title === "Dashboard — Waymark", state.title);
      check("React root mounted", state.rootChildren > 0, `children=${state.rootChildren}`);
      check("preload bridge exposed", state.bridge === true);
      // The onboarding modal mounts after store hydration, so wait for it instead of
      // sampling at a fixed delay (which made this check flaky on slower launches).
      const welcome = await waitFor(
        client,
        `Boolean(document.querySelector('[role="dialog"]') && [...document.querySelectorAll("button")].some((b) => /get started/i.test(b.textContent || "")))`,
      );
      check("welcome dialog shown on first run", welcome === true, `dialogs=${state.dialogs}`);
      check("no recovery error dialog", !/could not (read|save)/i.test(state.text));

      // Dismiss onboarding only once it has actually mounted (it appears after hydration).
      const dismissed = await waitFor(
        client,
        `(() => {
          const btn = [...document.querySelectorAll("button")].find((b) => /get started/i.test(b.textContent || ""));
          if (!btn) return false;
          btn.click();
          return true;
        })()`,
      );
      check("onboarding can be dismissed", dismissed === true);
      await waitFor(client, `!document.querySelector('[role="dialog"]')`);

      // --- Settings → AI & providers, inside the packaged app ---
      await evaluate(client, `(async () => { location.hash = "#/settings"; return true; })()`);
      const settingsReady = await waitFor(
        client,
        `document.body.innerText.includes("AI & providers")`,
      );
      check("AI settings section reachable", settingsReady === true);

      const aiSettings = await evaluate(
        client,
        `(() => {
          const body = document.body.innerText;
          const labelled = (label) => {
            const field = [...document.querySelectorAll("label")].find((l) =>
              (l.textContent || "").trim().startsWith(label),
            );
            return field ? field.querySelector("input, select, textarea") : null;
          };
          const providerSelect = labelled("Provider");
          const options = providerSelect ? [...providerSelect.querySelectorAll("option")] : [];
          const ids = options.map((o) => o.value);
          const names = options.map((o) => (o.textContent || "").trim());
          return {
            heading: /AI & providers/i.test(body),
            providerCount: ids.length,
            providerIds: ids,
            providerNames: names,
            hasCustom: ids.includes("custom"),
            hasOpenAICompatible: ids.includes("openai-compatible"),
            model: Boolean(labelled("Model")),
            baseUrl: Boolean(labelled("Base URL")),
            keyInput: Boolean([...document.querySelectorAll('input[type="password"]')].length),
            temperature: Boolean([...document.querySelectorAll('input[type="range"]')].length),
            maxTokens: Boolean(labelled("Max response tokens")),
            testButton: [...document.querySelectorAll("button")].some((b) => /test connection/i.test(b.textContent || "")),
            studioLink: [...document.querySelectorAll("a")].some((a) => /open ai studio/i.test(a.textContent || "")),
            keyStatus: document.body.innerText.includes("No key saved for this provider."),
            aiOff: document.body.innerText.includes("Off by default"),
          };
        })()`,
      );

      check("settings shows AI & providers", aiSettings.heading === true);

      // BYOK breadth is a product promise, so assert it from the installed UI:
      // at least fifteen distinct providers, each with a display name, plus an
      // escape hatch for any OpenAI-compatible or custom endpoint.
      const providerIds = aiSettings.providerIds ?? [];
      const providerNames = aiSettings.providerNames ?? [];
      const distinctNames = [...new Set(providerNames)];
      console.log(`     providers (${providerIds.length}): ${providerNames.join(", ")}`);
      check(
        "at least fifteen AI providers selectable",
        providerIds.length >= 15,
        `count=${providerIds.length}`,
      );
      check(
        "every provider has a distinct display name",
        providerNames.length === providerIds.length && distinctNames.length === providerNames.length && providerNames.every((name) => name.length > 0),
        `ids=${providerIds.length} names=${providerNames.length} distinct=${distinctNames.length}`,
      );
      check("custom provider available", aiSettings.hasCustom === true);
      check("openai-compatible provider available", aiSettings.hasOpenAICompatible === true);
      check("model / base URL / key / temperature / token controls",
        aiSettings.model && aiSettings.baseUrl && aiSettings.keyInput && aiSettings.temperature && aiSettings.maxTokens);
      check("test connection and AI Studio entry point", aiSettings.testButton && aiSettings.studioLink);
      check("AI is off by default", aiSettings.aiOff === true);
      check("no key saved initially", aiSettings.keyStatus === true);

      // --- BYOK round-trip through preload → IPC → main, in the packaged app ---
      const beforeKey = await evaluate(client, `window.waymark.aiKeyStatus()`);
      check("bridge key status starts empty", beforeKey && typeof beforeKey === "object" && !beforeKey.openai);

      const saved = await evaluate(client, `window.waymark.aiSetKey("openai", "sk-smoke-dummy-key")`);
      check("bridge saves a key", saved === true);

      const afterSave = await evaluate(client, `window.waymark.aiKeyStatus()`);
      check("bridge reports the saved key", afterSave?.openai === true, JSON.stringify(afterSave));

      const cleared = await evaluate(client, `window.waymark.aiClearKey("openai")`);
      const afterClear = await evaluate(client, `window.waymark.aiKeyStatus()`);
      check("bridge clears the key", cleared === true && !afterClear?.openai, JSON.stringify(afterClear));

      // Leave and re-enter Settings so the saved status is read from main again.
      await evaluate(client, `(async () => { await window.waymark.aiSetKey("openai", "sk-smoke-dummy-key"); location.hash = "#/ai"; return true; })()`);
      await waitFor(client, `Boolean(document.querySelector('nav[aria-label="AI features"]'))`);
      await evaluate(client, `(async () => { location.hash = "#/settings"; return true; })()`);
      const keyStateUi = await waitFor(
        client,
        `document.body.innerText.includes("A key is saved for this provider.")`,
      );
      check("saved key is reflected in the UI", keyStateUi === true);

      const advanced = await evaluate(
        client,
        `(() => {
          const body = document.body.innerText;
          return {
            streaming: body.includes("Stream answers"),
            perFeature: body.includes("Model per feature"),
            spend: body.includes("Spend on this machine"),
            discover: /load models/i.test(body),
          };
        })()`,
      );
      check(
        "streaming, per-feature models and spend ledger",
        advanced.streaming === true && advanced.perFeature === true && advanced.spend === true,
      );
      check("model discovery available", advanced.discover === true);

      const keysFile = path.join(profileDir, "ai-keys.json");
      const rawKeys = fs.existsSync(keysFile) ? fs.readFileSync(keysFile, "utf8") : "";
      check("key stored in ai-keys.json outside the workspace", rawKeys.length > 0);
      check("key not stored in plaintext", rawKeys.length > 0 && !rawKeys.includes("sk-smoke-dummy-key"));

      await evaluate(client, `window.waymark.aiClearKey("openai")`);

      // --- AI Studio: all ten features render ---
      await evaluate(client, `(async () => { location.hash = "#/ai"; return true; })()`);
      const studioReady = await waitFor(client, `Boolean(document.querySelector('nav[aria-label="AI features"]'))`);
      check("AI Studio route ready", Boolean(studioReady));

      const footer = await evaluate(
        client,
        `(() => {
          const body = document.body.innerText;
          return {
            // These headings render uppercase via CSS, so match case-insensitively.
            spend: /tokens & spend/i.test(body),
            privacy: /what leaves this machine/i.test(body),
            history: /history/i.test(body),
            perFeature: body.includes("Model for this feature"),
            cloudBadge: body.includes("Cloud API") || body.includes("On this machine"),
          };
        })()`,
      );
      check(
        "spend, privacy and history panels",
        footer.spend === true && footer.privacy === true && footer.history === true,
      );
      check("per-feature model and privacy badge shown", footer.perFeature === true && footer.cloudBadge === true);

      const studio = await evaluate(
        client,
        `(async () => {
          const nav = document.querySelector('nav[aria-label="AI features"]');
          const buttons = nav ? [...nav.querySelectorAll("button")] : [];
          const titleOf = (button) => (button.querySelector("span.block")?.textContent || "").trim();
          const titles = buttons.map(titleOf);
          const rendered = [];
          for (const button of buttons) {
            button.click();
            await new Promise((r) => setTimeout(r, 120));
            const active = document.querySelector('nav[aria-label="AI features"] button[aria-current="true"]');
            const scope = nav ? nav.parentElement : document.body;
            const cardTitle = [...scope.querySelectorAll("h2.font-display, p.font-display")]
              .map((p) => (p.textContent || "").trim())
              .find((t) => t.length > 0);
            rendered.push({ title: active ? titleOf(active) : "", cardTitle });
          }
          return {
            heading: document.body.innerText.includes("AI Studio"),
            count: buttons.length,
            titles,
            rendered,
          };
        })()`,
      );

      const expected = [
        "Workspace Copilot",
        "Smart Capture",
        "Summarize & Tag",
        "Task Breakdown",
        "Tool Verdict",
        "Weekly Digest",
        "Related Items",
        "Journal Reflection",
        "Plan My Day",
        "Writing Studio",
      ];
      check("AI Studio route renders", studio.heading === true);
      check("ten AI features listed", studio.count === 10, `count=${studio.count}`);
      const missing = expected.filter((title) => !studio.titles.includes(title));
      check("all ten features present", missing.length === 0, `missing=${missing.join(", ")}`);
      const brokenPanels = studio.rendered
        .filter((entry, i) => !entry.cardTitle || entry.cardTitle !== studio.titles[i])
        .map((entry, i) => `${studio.titles[i]}→${entry.cardTitle || "none"}`);
      check("each feature opens its own panel", brokenPanels.length === 0, brokenPanels.join(", "));

      const errors = client.events.filter(
        (event) =>
          event.method === "Runtime.exceptionThrown" ||
          (event.method === "Runtime.consoleAPICalled" && event.params?.type === "error") ||
          (event.method === "Log.entryAdded" && event.params?.entry?.level === "error"),
      );
      check(
        "no renderer errors",
        errors.length === 0,
        errors
          .slice(0, 3)
          .map((event) => event.params?.entry?.text ?? event.params?.exceptionDetails?.text ?? event.method)
          .join(" | "),
      );

      client.close();
    }

    const logPath = path.join(profileDir, "waymark.log");
    check("no crash log written", !fs.existsSync(logPath), logPath);
  }
} catch (error) {
  check("smoke run", false, error instanceof Error ? error.message : String(error));
} finally {
  stop();
  await sleep(500);
  fs.rmSync(profileDir, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`\n${failures.length} smoke check(s) failed.`);
  process.exit(1);
}
console.log("\nAll smoke checks passed.");
