/**
 * A throwaway OpenAI-compatible server for tests and manual checks.
 *
 *   node scripts/ai-stub-server.mjs          # prints the base URL and serves
 *   bun  scripts/ai-stub-server.mjs
 *
 * It implements the two endpoints the app actually calls:
 *   GET  /v1/models
 *   POST /v1/chat/completions   (JSON, or SSE when body.stream is true)
 *
 * Calls beginning /v1-slow answer a few hundred milliseconds apart so streaming
 * and cancellation can be tested deterministically. Requests are recorded and
 * exposed at GET /__requests so a test can assert the model and prompt that
 * crossed the wire.
 */
import http from "node:http";
import { pathToFileURL } from "node:url";

const MODELS = [
  { id: "stub-chat", object: "model", owned_by: "waymark-stub" },
  { id: "stub-enrich-model", object: "model", owned_by: "waymark-stub" },
];

const USAGE = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 };

const ENRICH_REPLY = JSON.stringify({
  summary: "Weekly planning notes kept in one place.",
  tags: ["stub", "link", "planning"],
});

const CAPTURE_REPLY = JSON.stringify({
  kind: "task",
  title: "Book the dentist",
  details: "Friday at 3pm",
  url: "",
  tags: ["health"],
  dueDate: "2026-12-04",
  priority: "high",
});

/** Canned answers keyed by what the final user message asks for. */
export function stubAnswer(messages) {
  const last = [...messages].reverse().find((m) => m && m.role === "user");
  const text = typeof last?.content === "string" ? last.content : "";
  if (/summarize and tag/i.test(text)) return ENRICH_REPLY;
  if (/one messy sentence|smart capture|turn this into/i.test(text)) return CAPTURE_REPLY;
  if (/json/i.test(text)) return JSON.stringify({ ok: true });
  return `stub reply: ${text.replace(/\s+/g, " ").slice(0, 60)}`;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => resolve(raw));
    req.on("error", reject);
  });
}

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, { "content-type": "application/json", "content-length": Buffer.byteLength(body) });
  res.end(body);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function splitForStream(text, pieces = 3) {
  const size = Math.max(1, Math.ceil(text.length / pieces));
  const out = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [""];
}

export async function startStubServer(options = {}) {
  const chunkDelayMs = Number.isFinite(options.chunkDelayMs) ? options.chunkDelayMs : 5;
  const slowChunkDelayMs = Number.isFinite(options.slowChunkDelayMs) ? options.slowChunkDelayMs : 250;
  const requests = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");

    if (req.method === "GET" && url.pathname === "/__requests") {
      sendJson(res, 200, requests);
      return;
    }
    if (req.method === "POST" && url.pathname === "/__reset") {
      requests.length = 0;
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === "GET" && url.pathname.endsWith("/models")) {
      sendJson(res, 200, { object: "list", data: MODELS });
      return;
    }
    if (req.method === "POST" && url.pathname.endsWith("/chat/completions")) {
      const slow = url.pathname.startsWith("/v1-slow");
      let payload = {};
      try {
        payload = JSON.parse((await readBody(req)) || "{}");
      } catch {
        sendJson(res, 400, { error: { message: "invalid JSON body" } });
        return;
      }
      const messages = Array.isArray(payload.messages) ? payload.messages : [];
      requests.push({
        path: url.pathname,
        model: typeof payload.model === "string" ? payload.model : "",
        stream: Boolean(payload.stream),
        messages,
      });

      const answer = stubAnswer(messages);
      const id = `stub-${requests.length}`;

      if (!payload.stream) {
        sendJson(res, 200, {
          id,
          object: "chat.completion",
          model: payload.model,
          choices: [{ index: 0, message: { role: "assistant", content: answer }, finish_reason: "stop" }],
          usage: USAGE,
        });
        return;
      }

      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });

      const pieces = splitForStream(answer);
      try {
        for (const piece of pieces) {
          if (res.destroyed || res.writableEnded) return;
          res.write(
            `data: ${JSON.stringify({
              id,
              object: "chat.completion.chunk",
              model: payload.model,
              choices: [{ index: 0, delta: { content: piece }, finish_reason: null }],
            })}\n\n`,
          );
          await wait(slow ? slowChunkDelayMs : chunkDelayMs);
        }
        if (res.destroyed || res.writableEnded) return;
        // Usage arrives in its own final chunk, like OpenAI's stream_options.
        res.write(`data: ${JSON.stringify({ id, choices: [], usage: USAGE })}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      } catch {
        // The client cancelled; the socket is already gone.
        try {
          res.destroy();
        } catch {}
      }
      return;
    }

    sendJson(res, 404, { error: { message: `no stub route for ${req.method} ${url.pathname}` } });
  });

  server.on("clientError", (_err, socket) => {
    try {
      socket.destroy();
    } catch {}
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const origin = `http://127.0.0.1:${port}`;

  return {
    origin,
    baseUrl: `${origin}/v1`,
    slowBaseUrl: `${origin}/v1-slow`,
    port,
    requests,
    reset() {
      requests.length = 0;
    },
    lastRequest() {
      return requests[requests.length - 1];
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const server = await startStubServer();
  console.log(`Waymark AI stub listening on ${server.origin}`);
  console.log(`  base URL: ${server.baseUrl}`);
  console.log(`  slow base URL (for cancel tests): ${server.slowBaseUrl}`);
  console.log("  Ctrl+C to stop.");
}
