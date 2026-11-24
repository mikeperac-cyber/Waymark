#!/usr/bin/env node
/**
 * Desktop smoke test.
 *
 * Launches a real Electron build against a throwaway profile, attaches over the
 * Chrome DevTools Protocol and asserts that the window actually rendered: title,
 * mounted root, the Electron bridge, no onboarding/recovery dialog surprises and
 * no renderer errors. Then it checks that nothing was written to waymark.log.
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
      check("welcome dialog shown on first run", state.dialogs > 0, `dialogs=${state.dialogs}`);
      check("no recovery error dialog", !/could not (read|save)/i.test(state.text));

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
