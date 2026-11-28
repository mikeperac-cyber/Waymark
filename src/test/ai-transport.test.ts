import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  AIError,
  MAX_TOKENS_CAP,
  buildRequest,
  cancel,
  chat,
  clearKey,
  fixedTemperature,
  getKey,
  isPrivateHost,
  keyStatus,
  keysPath,
  listModels,
  normalizeModelList,
  normalizeRequest,
  parseResponse,
  readSSE,
  setKey,
  streamDelta,
  streamUsage,
} from "../../electron/lib/ai.cjs";

const base = {
  providerId: "openai",
  model: "gpt-4o-mini",
  baseUrl: "",
  temperature: 0.4,
  maxTokens: 1200,
  messages: [{ role: "user" as const, content: "hello" }],
};

const tempDirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waymark-ai-"));
  tempDirs.push(dir);
  return dir;
}

function fakeSafeStorage(): {
  isAsyncEncryptionAvailable: () => Promise<boolean>;
  isEncryptionAvailable: () => boolean;
  encryptString: (value: string) => Buffer;
  decryptString: (buffer: Buffer) => string;
} {
  const prefix = "vault:";
  return {
    isAsyncEncryptionAvailable: async () => false,
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(`${prefix}${value}`, "utf8"),
    decryptString: (buffer: Buffer) => buffer.toString("utf8").replace(prefix, ""),
  };
}

/**
 * Await a request that must fail as a timeout: the timeout text (not a
 * cancellation), and no id left behind for `cancel` to find.
 */
async function expectTimedOut(pending: Promise<unknown>, requestId: string): Promise<void> {
  const error: unknown = await pending.catch((reason: unknown) => reason);
  if (!(error instanceof AIError)) throw new Error(`expected an AIError, got ${String(error)}`);
  expect(error.message).toMatch(/timed out after 1 s/i);
  expect(error.message).not.toMatch(/cancelled/i);
  expect(cancel(requestId)).toBe(false);
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("request building", () => {
  it("builds an OpenAI chat-completions request", () => {
    const request = normalizeRequest(base);
    const built = buildRequest(request, "sk-test");
    expect(built.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(built.headers.authorization).toBe("Bearer sk-test");
    expect(built.body).toMatchObject({ model: "gpt-4o-mini", temperature: 0.4, max_tokens: 1200, stream: false });
  });

  it("omits temperature and uses max_completion_tokens for reasoning models", () => {
    const request = normalizeRequest({ ...base, model: "o4-mini" });
    const built = buildRequest(request, "sk-test");
    expect(built.body).not.toHaveProperty("temperature");
    expect(built.body).toHaveProperty("max_completion_tokens", 1200);
    expect(fixedTemperature("o4-mini")).toBe(true);
    expect(fixedTemperature("gpt-4o-mini")).toBe(false);
  });

  it("asks for usage in the stream and switches the body to streaming", () => {
    const request = normalizeRequest(base);
    const built = buildRequest(request, "sk-test", true);
    expect(built.body.stream).toBe(true);
    expect(built.body.stream_options).toEqual({ include_usage: true });
  });

  it("folds system messages into the Anthropic system field", () => {
    const request = normalizeRequest({
      ...base,
      providerId: "anthropic",
      model: "claude-sonnet-4-5",
      messages: [
        { role: "system", content: "be brief" },
        { role: "user", content: "hello" },
      ],
    });
    const built = buildRequest(request, "sk-ant");
    expect(built.url).toBe("https://api.anthropic.com/v1/messages");
    expect(built.headers["x-api-key"]).toBe("sk-ant");
    expect(built.body.system).toBe("be brief");
    expect(built.body.messages).toEqual([{ role: "user", content: "hello" }]);
  });

  it("builds the Google endpoint and streams with alt=sse", () => {
    const request = normalizeRequest({ ...base, providerId: "google", model: "gemini-2.5-flash" });
    const plain = buildRequest(request, "goog-key");
    expect(plain.url).toContain(":generateContent?key=goog-key");
    const streamed = buildRequest(request, "goog-key", true);
    expect(streamed.url).toContain(":streamGenerateContent?alt=sse&key=goog-key");
  });

  it("builds the Azure deployment URL with an api-version", () => {
    const request = normalizeRequest({
      ...base,
      providerId: "azure-openai",
      baseUrl: "https://example.openai.azure.com",
      model: "my-deployment",
    });
    const built = buildRequest(request, "az-key");
    expect(built.url).toBe(
      "https://example.openai.azure.com/openai/deployments/my-deployment/chat/completions?api-version=2024-10-21",
    );
    expect(built.headers["api-key"]).toBe("az-key");
  });

  it("builds the Cohere v2 chat endpoint", () => {
    const request = normalizeRequest({ ...base, providerId: "cohere", model: "command-r-plus-08-2024" });
    const built = buildRequest(request, "co-key");
    expect(built.url).toBe("https://api.cohere.com/v2/chat");
  });
});

describe("request validation", () => {
  it("clamps maxTokens to the supported range", () => {
    expect(normalizeRequest({ ...base, maxTokens: 999_999 }).maxTokens).toBe(MAX_TOKENS_CAP);
    expect(normalizeRequest({ ...base, maxTokens: 1 }).maxTokens).toBe(64);
  });

  it("refuses plain http to a public host but allows loopback", () => {
    expect(() => normalizeRequest({ ...base, baseUrl: "http://example.com/v1" })).toThrow(AIError);
    expect(normalizeRequest({ ...base, providerId: "ollama", baseUrl: "http://127.0.0.1:11434/v1" }).baseUrl).toBe(
      "http://127.0.0.1:11434/v1",
    );
  });

  it("treats private hosts as local", () => {
    expect(isPrivateHost("localhost")).toBe(true);
    expect(isPrivateHost("192.168.1.20")).toBe(true);
    expect(isPrivateHost("172.20.0.4")).toBe(true);
    expect(isPrivateHost("10.1.2.3")).toBe(true);
    expect(isPrivateHost("api.openai.com")).toBe(false);
    expect(isPrivateHost("172.32.0.1")).toBe(false);
  });

  it("rejects unknown providers and empty conversations", () => {
    expect(() => normalizeRequest({ ...base, providerId: "nope" })).toThrow(/Unknown AI provider/);
    expect(() => normalizeRequest({ ...base, messages: [] })).toThrow(/Nothing to send/);
  });
});

describe("response parsing", () => {
  it("reads OpenAI-style content and usage", () => {
    const parsed = parseResponse("openai", {
      choices: [{ message: { content: "hi" } }],
      usage: { prompt_tokens: 4, completion_tokens: 2 },
    });
    expect(parsed.text).toBe("hi");
    expect(parsed.usage).toEqual({ inputTokens: 4, outputTokens: 2 });
  });

  it("reads Anthropic, Google and Cohere shapes", () => {
    expect(parseResponse("anthropic", { content: [{ type: "text", text: "a" }], usage: { input_tokens: 1, output_tokens: 2 } }).text).toBe("a");
    expect(
      parseResponse("google", {
        candidates: [{ content: { parts: [{ text: "b" }] } }],
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 5 },
      }).usage,
    ).toEqual({ inputTokens: 3, outputTokens: 5 });
    expect(parseResponse("cohere", { message: { content: [{ text: "c" }] } }).text).toBe("c");
  });
});

describe("streaming", () => {
  it("extracts per-provider deltas", () => {
    expect(streamDelta("openai", { choices: [{ delta: { content: "he" } }] })).toBe("he");
    expect(streamDelta("anthropic", { type: "content_block_delta", delta: { text: "llo" } })).toBe("llo");
    expect(streamDelta("google", { candidates: [{ content: { parts: [{ text: "!" }] } }] })).toBe("!");
    expect(streamUsage("anthropic", { type: "message_delta", usage: { input_tokens: 3, output_tokens: 4 } })).toEqual({
      inputTokens: 3,
      outputTokens: 4,
    });
  });

  it("parses a chunked SSE body split across reads", async () => {
    const encoder = new TextEncoder();
    const chunks = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo"}}],"usage":{"prompt_tokens":2,"completion_tokens":1}}\n\n',
      "data: [DONE]\n\n",
    ];
    let index = 0;
    const body = new ReadableStream({
      pull(controller) {
        if (index >= chunks.length) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(chunks[index]));
        index += 1;
      },
    });
    const seen: string[] = [];
    const result = await readSSE({ body } as unknown as Response, "openai", (text: string) => seen.push(text));
    expect(result.text).toBe("Hello");
    expect(result.usage).toEqual({ inputTokens: 2, outputTokens: 1 });
    expect(seen).toEqual(["Hel", "lo"]);
  });
});

describe("retries and cancellation", () => {
  it("retries a rate-limited request and then succeeds", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ok: false,
          status: 429,
          headers: { get: () => "0" },
          text: async () => JSON.stringify({ error: { message: "slow down" } }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify({ choices: [{ message: { content: "done" } }] }),
      } as unknown as Response;
    };
    const result = await chat(base, "sk", { fetchImpl, sleepImpl: async () => {} });
    expect(calls).toBe(2);
    expect(result.ok).toBe(true);
    expect(result.text).toBe("done");
  });

  it("cancels an in-flight request by id", async () => {
    const fetchImpl = (_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });
    const pending = chat(base, "sk", { requestId: "cancel-me", fetchImpl: fetchImpl as never, sleepImpl: async () => {} });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cancel("cancel-me")).toBe(true);
    await expect(pending).rejects.toThrow(/cancelled/i);
    expect(cancel("cancel-me")).toBe(false);
  });

  it("times out a stalled stream with the timeout message, not a cancellation", async () => {
    const encoder = new TextEncoder();
    const aborted = new Error("The operation was aborted.");
    aborted.name = "AbortError";
    // Sends one event, then never sends another byte. Aborting the signal errors
    // the body, which is what a real fetch does.
    const fetchImpl = async (_url: string, init: { signal: AbortSignal }) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n'));
          init.signal.addEventListener("abort", () => controller.error(aborted), { once: true });
        },
        pull: () => new Promise<void>(() => {}),
      });
      return { ok: true, status: 200, body } as unknown as Response;
    };

    const deltas: string[] = [];
    await expectTimedOut(
      chat(base, "sk", {
        requestId: "timeout-stream",
        timeoutMs: 1000,
        onDelta: (text: string) => deltas.push(text),
        fetchImpl: fetchImpl as never,
      }),
      "timeout-stream",
    );
    // Proof it was streaming: the delta that had already arrived is the whole
    // response, and nothing was emitted after the timeout.
    expect(deltas).toEqual(["partial"]);
  });

  it("times out while still waiting for response headers", async () => {
    const fetchImpl = (_url: string, init: { signal: AbortSignal }) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const error = new Error("aborted");
          error.name = "AbortError";
          reject(error);
        });
      });

    await expectTimedOut(
      chat(base, "sk", { requestId: "timeout-headers", timeoutMs: 1000, fetchImpl: fetchImpl as never }),
      "timeout-headers",
    );
  });
});

describe("model discovery", () => {
  it("normalises provider model lists", () => {
    expect(normalizeModelList("openai", { data: [{ id: "b" }, { id: "a" }] })).toEqual(["a", "b"]);
    expect(normalizeModelList("google", { models: [{ name: "models/gemini-2.5-flash" }] })).toEqual(["gemini-2.5-flash"]);
  });

  it("lists models through the provider endpoint", async () => {
    const result = await listModels(
      { providerId: "openai", baseUrl: "https://api.openai.com/v1" },
      "sk",
      {
        fetchImpl: async () =>
          ({
            ok: true,
            status: 200,
            text: async () => JSON.stringify({ data: [{ id: "gpt-4o-mini" }] }),
          }) as unknown as Response,
      },
    );
    expect(result).toEqual({ ok: true, models: ["gpt-4o-mini"] });
  });
});

describe("key store", () => {
  it("round-trips an encrypted key and never stores it in plain text", async () => {
    const dir = tempDir();
    const file = keysPath(dir);
    const safe = fakeSafeStorage();
    expect(await setKey(file, safe, "openai", "sk-secret-value")).toBe(true);
    expect(keyStatus(file)).toEqual({ openai: true });
    expect(await getKey(file, safe, "openai")).toBe("sk-secret-value");
    expect(fs.readFileSync(file, "utf8")).not.toContain("sk-secret-value");
    expect(clearKey(file, "openai")).toBe(true);
    expect(keyStatus(file)).toEqual({});
  });

  it("falls back to a readable raw format when no keychain exists", async () => {
    const dir = tempDir();
    const file = keysPath(dir);
    await setKey(file, null, "groq", "gsk-1");
    expect(fs.readFileSync(file, "utf8")).toContain("raw:");
    expect(await getKey(file, null, "groq")).toBe("gsk-1");
  });
});
