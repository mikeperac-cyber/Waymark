/**
 * End-to-end AI tests with no provider, no key and no credits.
 *
 * A real HTTP server (scripts/ai-stub-server.mjs) speaks the OpenAI wire format,
 * including SSE. The Electron IPC boundary is the only thing replaced: this
 * harness forwards to the same `electron/lib/ai.cjs` transport the main process
 * calls, and the renderer uses the real client, prompts, store, ledger and
 * apply/undo modules. Nothing in the transport or the store is mocked.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  AIError,
  PROVIDERS as MAIN_PROVIDERS,
  buildRequest,
  cancel,
  chat as transportChat,
  listModels,
  normalizeRequest,
} from "../../electron/lib/ai.cjs";
import { startStubServer, type StubServer } from "../../scripts/ai-stub-server.mjs";
import { emptyWorkspace, useStore } from "@/lib/store";
import { chat, chatJson, modelForFeature } from "@/lib/ai/client";
import { applyEnrich } from "@/lib/ai/apply";
import { describeUsage, estimateCost, usageSummary } from "@/lib/ai/ledger";
import { AI_PROVIDERS, getProvider } from "@/lib/ai/providers";
import { contextPreview } from "@/lib/ai/prompts";
import * as P from "@/lib/ai/prompts";
import { DEFAULT_AI_SETTINGS, DEFAULT_SETTINGS, type AIUsageEntry, type WorkspaceData } from "@/lib/types";
import { today } from "@/lib/dates";

let server: StubServer;
const deltaListeners = new Set<(payload: { requestId: string; text: string }) => void>();

/**
 * Node's fetch (undici) validates `signal` by realm and rejects jsdom's
 * AbortController outright; the shipped transport always passes one signal.
 * Electron's main process needs no help, because its fetch and AbortController
 * share a realm, so the accommodation lives here in the harness: drop the
 * foreign signal and turn its abort into the AbortError the transport's single
 * abort path already understands. Installing it as the global fetch in beforeAll
 * stands in for Electron, where both live in one realm.
 */
const nativeFetch = globalThis.fetch.bind(globalThis);

function abortError(): Error {
  const error = new Error("The operation was aborted.");
  error.name = "AbortError";
  return error;
}

function abortableResponse(response: Response, signal: AbortSignal): Response {
  const body = response.body;
  if (!body) return response;
  let aborted = false;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let rejectRead: ((error: Error) => void) | null = null;
  signal.addEventListener(
    "abort",
    () => {
      aborted = true;
      rejectRead?.(abortError());
      void reader?.cancel().catch(() => {});
    },
    { once: true },
  );
  return {
    ok: response.ok,
    status: response.status,
    headers: response.headers,
    text: () => (aborted ? Promise.reject(abortError()) : response.text()),
    body: {
      getReader() {
        reader ??= body.getReader();
        const active = reader;
        return {
          read: () => {
            if (aborted) return Promise.reject(abortError());
            return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
              rejectRead = reject;
              active.read().then(
                (result) => {
                  rejectRead = null;
                  resolve(result);
                },
                (error) => {
                  rejectRead = null;
                  reject(error);
                },
              );
            });
          },
          cancel: (reason?: unknown) => active.cancel(reason),
        };
      },
    },
  } as unknown as Response;
}

async function harnessFetchImpl(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const { signal, ...rest } = init;
  const response = await nativeFetch(input, rest);
  if (!signal) return response;
  if (signal.aborted) throw abortError();
  return abortableResponse(response, signal);
}

const harnessFetch = harnessFetchImpl as unknown as typeof fetch;

/** The Electron IPC boundary, backed by the real transport. */
function installBridgeShim(): void {
  (window as unknown as { waymark: unknown }).waymark = {
    isElectron: true,
    platform: "win32",
    readWorkspace: () => ({ ok: true, value: null }),
    writeWorkspace: () => ({ ok: true }),
    writeWorkspaceAsync: async () => ({ ok: true }),
    onAiDelta: (cb: (payload: { requestId: string; text: string }) => void) => {
      deltaListeners.add(cb);
      return () => deltaListeners.delete(cb);
    },
    aiChat: async (request: {
      requestId?: string;
      providerId: string;
      model: string;
      baseUrl: string;
      temperature: number;
      maxTokens: number;
      messages: { role: "system" | "user" | "assistant"; content: string }[];
    }) => {
      const requestId = request.requestId;
      try {
        return await transportChat(request, "", {
          ...(requestId
            ? {
                requestId,
                onDelta: (text: string) =>
                  deltaListeners.forEach((listener) => listener({ requestId, text })),
              }
            : {}),
        });
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : "stub failed" };
      }
    },
    aiCancel: async (requestId: string) => cancel(requestId),
    aiModels: async (request: { providerId: string; baseUrl: string }) => {
      try {
        return await listModels(request, "");
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : "stub failed" };
      }
    },
  };
}

function stubSettings(overrides: Partial<typeof DEFAULT_AI_SETTINGS> = {}) {
  return {
    ...DEFAULT_AI_SETTINGS,
    enabled: true,
    providerId: "openai-compatible",
    model: "stub-chat",
    baseUrl: server.baseUrl,
    ...overrides,
  };
}

function seedWorkspace(): WorkspaceData {
  const link = {
    id: "link-1",
    url: "https://example.com/planning",
    title: "Weekly planning notes",
    description: "Saved for later.",
    tags: ["existing"],
    status: "inbox" as const,
    favorite: false,
    toolIds: [],
    visits: 0,
    lastVisitedAt: null,
    createdAt: "2026-11-28T09:00:00.000Z",
    updatedAt: "2026-11-28T09:00:00.000Z",
    archivedAt: null,
  };
  return { ...emptyWorkspace(), settings: { ...DEFAULT_SETTINGS }, links: [link] };
}

beforeAll(async () => {
  server = await startStubServer({ chunkDelayMs: 5, slowChunkDelayMs: 250 });
  // Every transport call in this suite — through the bridge shim or direct —
  // goes through the realm adapter.
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    writable: true,
    value: harnessFetch,
  });
  installBridgeShim();
});

afterAll(async () => {
  Object.defineProperty(globalThis, "fetch", {
    configurable: true,
    writable: true,
    value: nativeFetch,
  });
  await server.close();
});

beforeEach(() => {
  (globalThis as unknown as { localStorage: Storage }).localStorage.clear();
  server.reset();
  useStore.getState().replaceAll(seedWorkspace());
  useStore.setState({ undoStack: [], hydrated: true, loadError: null });
  useStore.getState().updateSettings({
    ai: stubSettings({ perFeatureModel: { enrich: "stub-enrich-model" } }),
  });
});

afterEach(() => {
  useStore.setState({ undoStack: [] });
});

describe("stub server contract", () => {
  it("serves a model catalogue over real HTTP", async () => {
    const result = await listModels({ providerId: "openai-compatible", baseUrl: server.baseUrl }, "");
    expect(result.models).toContain("stub-chat");
    expect(result.models).toContain("stub-enrich-model");
  });
});

describe("completion round-trip through the real transport", () => {
  it("returns parsed content and usage, and records it in the ledger", async () => {
    const direct = await transportChat(
      {
        providerId: "openai-compatible",
        model: "stub-chat",
        baseUrl: server.baseUrl,
        temperature: 0.2,
        maxTokens: 200,
        messages: [{ role: "user", content: "hello stub" }],
      },
      "",
    );
    expect(direct.ok).toBe(true);
    expect(direct.text).toBe("stub reply: hello stub");
    expect(direct.usage).toEqual({ inputTokens: 11, outputTokens: 7 });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]?.model).toBe("stub-chat");

    // The renderer path: real client → bridge shim → real transport → store.
    const viaClient = await chat({
      feature: "enrich",
      messages: [{ role: "user", content: "Summarize and tag this link please" }],
    });
    expect(viaClient.ok).toBe(true);
    if (!viaClient.ok) return;

    const usage = useStore.getState().data.aiUsage;
    expect(usage).toHaveLength(1);
    const entry = usage[0] as AIUsageEntry;
    expect(entry.feature).toBe("enrich");
    expect(entry.providerId).toBe("openai-compatible");
    expect(entry.model).toBe("stub-enrich-model");
    expect(entry.inputTokens).toBe(11);
    expect(entry.outputTokens).toBe(7);
    // A custom base URL has no list price: resolved to an explicit null, not
    // dropped and not NaN.
    expect(entry.costUsd).toBeNull();
    const summary = usageSummary(usage, today());
    expect(summary.calls).toBe(1);
    expect(summary.cost).toBeNull();
    expect(summary.unknownCostCalls).toBe(1);
    expect(describeUsage(summary)).toMatch(/cost unknown/i);
    // Known providers still resolve a number.
    expect(estimateCost("openai", 1_000_000, 0)).toBeCloseTo(0.15, 5);
  });

  it("honours the per-feature model override on the wire", async () => {
    const settings = stubSettings({ model: "stub-chat", perFeatureModel: { write: "stub-enrich-model" } });
    useStore.getState().updateSettings({ ai: settings });
    expect(modelForFeature(settings, "write")).toBe("stub-enrich-model");
    await chat({ feature: "write", messages: [{ role: "user", content: "rewrite this" }] });
    expect(server.lastRequest()?.model).toBe("stub-enrich-model");
  });
});

describe("streaming and cancellation", () => {
  it("delivers deltas incrementally and assembles the same text", async () => {
    // Slow chunks make it observable that text arrives before completion.
    useStore.getState().updateSettings({ ai: stubSettings({ baseUrl: server.slowBaseUrl }) });
    const started = Date.now();
    const deltas: string[] = [];
    let firstDeltaAt = 0;
    const result = await chat({
      feature: "copilot",
      messages: [{ role: "user", content: "tell me something" }],
      onDelta: (text) => {
        if (!firstDeltaAt) firstDeltaAt = Date.now();
        deltas.push(text);
      },
    });
    const finishedAt = Date.now();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join("")).toBe(result.text);
    expect(server.lastRequest()?.stream).toBe(true);
    // Proof of incrementality: the first delta landed well before the promise
    // resolved, rather than the whole body being buffered and split at the end.
    expect(firstDeltaAt).toBeGreaterThan(0);
    expect(finishedAt - firstDeltaAt).toBeGreaterThan(200);
    expect(firstDeltaAt - started).toBeLessThan(finishedAt - started);

    // Streamed usage (the final SSE chunk) still reaches the ledger.
    const entry = useStore.getState().data.aiUsage[0] as AIUsageEntry;
    expect(entry.inputTokens).toBe(11);
    expect(entry.outputTokens).toBe(7);
    expect(entry.costUsd).toBeNull();
  });

  it("stops a stream by request id without hanging", async () => {
    const deltas: string[] = [];
    const started = Date.now();
    const pending = transportChat(
      {
        providerId: "openai-compatible",
        model: "stub-chat",
        baseUrl: server.slowBaseUrl,
        temperature: 0.2,
        maxTokens: 400,
        messages: [{ role: "user", content: "stream slowly please" }],
      },
      "",
      {
        requestId: "e2e-cancel",
        onDelta: (text: string) => {
          deltas.push(text);
          if (deltas.length === 1) expect(cancel("e2e-cancel")).toBe(true);
        },
      },
    );

    await expect(pending).rejects.toThrow(/cancelled/i);
    expect(Date.now() - started).toBeLessThan(5_000);
    const seen = deltas.length;
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(deltas.length).toBe(seen);
    expect(cancel("e2e-cancel")).toBe(false);
  });
});

describe("a full feature action, applied and undone", () => {
  it("runs Summarize & Tag over the stub, applies in one commit, and one Undo reverses it", async () => {
    const data = useStore.getState().data;
    const target = P.enrichTargets(data).find((item) => item.id === "link-1");
    expect(target).toBeDefined();
    if (!target) return;

    // Privacy/context panel inputs are populated for this action.
    const preview = contextPreview("enrich", data);
    expect(preview.sendsWorkspace).toBe(true);
    expect(preview.lines.length).toBeGreaterThan(0);
    expect(getProvider("openai-compatible")?.local).toBe(false);

    const result = await chatJson<P.EnrichResult>({
      feature: "enrich",
      messages: P.buildEnrichPrompt(target),
      temperature: 0.3,
      maxTokens: 500,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.summary).toBe("Weekly planning notes kept in one place.");
    expect(result.value.tags).toContain("stub");
    expect(server.lastRequest()?.model).toBe("stub-enrich-model");

    const undoBefore = useStore.getState().undoStack.length;
    applyEnrich({ type: "link", id: "link-1", tags: target.tags }, result.value.summary, result.value.tags);

    const applied = useStore.getState().data.links[0];
    expect(applied?.description).toBe("Weekly planning notes kept in one place.");
    expect(applied?.tags).toEqual(expect.arrayContaining(["existing", "stub", "planning"]));
    // Exactly one commit, so exactly one Undo is enough.
    expect(useStore.getState().undoStack.length).toBe(undoBefore + 1);

    useStore.getState().undo();

    const reverted = useStore.getState().data.links[0];
    expect(reverted?.description).toBe("Saved for later.");
    expect(reverted?.tags).toEqual(["existing"]);
    expect(useStore.getState().undoStack.length).toBe(undoBefore);
  });
});

describe("provider catalogue", () => {
  it("contains at least 15 providers, including custom and OpenAI-compatible entries", () => {
    expect(AI_PROVIDERS.length).toBeGreaterThanOrEqual(15);
    const ids = AI_PROVIDERS.map((provider) => provider.id);
    expect(ids).toEqual(expect.arrayContaining(["openai", "anthropic", "google", "cohere", "ollama"]));
    expect(ids).toEqual(expect.arrayContaining(["openai-compatible", "custom", "azure-openai", "openrouter"]));
    // The renderer registry and the main-process registry must stay in sync.
    expect(Object.keys(MAIN_PROVIDERS).sort()).toEqual([...ids].sort());
  });

  it("dispatches each provider kind to the correct wire shape", async () => {
    const cases: {
      id: string;
      baseUrl?: string;
      model?: string;
      path: string;
      header: string;
    }[] = [
      { id: "openai", path: "/chat/completions", header: "authorization" },
      { id: "anthropic", path: "/v1/messages", header: "x-api-key" },
      { id: "google", path: ":generateContent", header: "content-type" },
      { id: "azure-openai", baseUrl: "https://res.openai.azure.com", model: "deploy", path: "/openai/deployments/deploy/chat/completions", header: "api-key" },
      { id: "cohere", path: "/v2/chat", header: "authorization" },
      { id: "ollama", path: "/chat/completions", header: "content-type" },
      { id: "lmstudio", path: "/chat/completions", header: "content-type" },
      { id: "vllm", path: "/chat/completions", header: "content-type" },
      { id: "openai-compatible", baseUrl: "https://gateway.example.test/team-a/v1", model: "stub-chat", path: "/team-a/v1/chat/completions", header: "content-type" },
      { id: "custom", baseUrl: "http://127.0.0.1:9999/anything/v1", model: "stub-chat", path: "/anything/v1/chat/completions", header: "content-type" },
    ];

    for (const entry of cases) {
      const provider = getProvider(entry.id);
      expect(provider, `${entry.id} missing from the renderer registry`).toBeDefined();
      const request = normalizeRequest({
        providerId: entry.id,
        model: entry.model || provider?.defaultModel || "stub-chat",
        baseUrl: entry.baseUrl ?? "",
        temperature: 0.2,
        maxTokens: 100,
        messages: [{ role: "user", content: "wire shape" }],
      });
      const built = buildRequest(request, "test-key");
      expect(built.url, `${entry.id} URL`).toContain(entry.path);
      expect(Object.keys(built.headers).map((h) => h.toLowerCase()), `${entry.id} headers`).toContain(entry.header);
    }

    // The OpenAI-compatible provider accepts an arbitrary base URL over loopback.
    const local = normalizeRequest({
      providerId: "openai-compatible",
      model: "stub-chat",
      baseUrl: server.baseUrl,
      temperature: 0.2,
      maxTokens: 100,
      messages: [{ role: "user", content: "hi" }],
    });
    expect(local.baseUrl).toBe(server.baseUrl);
    expect(() =>
      normalizeRequest({
        providerId: "custom",
        model: "stub-chat",
        baseUrl: "http://public.example.com/v1",
        messages: [{ role: "user", content: "hi" }],
      }),
    ).toThrow(AIError);
  });
});
