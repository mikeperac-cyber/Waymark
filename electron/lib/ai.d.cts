export class AIError extends Error {
  status: number;
  constructor(message: string, status?: number);
}

export interface AIMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatPayload {
  providerId: string;
  model: string;
  baseUrl?: string;
  temperature?: number;
  maxTokens?: number;
  messages: AIMessage[];
}

export interface ChatUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatSuccess {
  ok: true;
  text: string;
  usage: ChatUsage | null;
  providerId: string;
  model: string;
  streamed?: boolean;
}

export interface ChatFailure {
  ok: false;
  error: string;
}

export interface ChatOptions {
  requestId?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  sleepImpl?: (ms: number) => Promise<void>;
  onDelta?: (text: string) => void;
}

export const PROVIDERS: Record<
  string,
  { kind: string; baseUrl: string; requiresKey?: boolean; label: string; openrouter?: boolean }
>;
export const DEFAULT_TIMEOUT_MS: number;
export const MAX_TOKENS_CAP: number;

export function chat(payload: ChatPayload, apiKey: string, options?: ChatOptions): Promise<ChatSuccess>;
export function cancel(requestId: string): boolean;
export function listModels(
  payload: { providerId: string; baseUrl?: string },
  apiKey: string,
  options?: { fetchImpl?: typeof fetch },
): Promise<{ ok: true; models: string[] }>;
export function normalizeRequest(payload: ChatPayload): any;
export function normalizeModelList(kind: string, json: unknown): string[];
export function buildRequest(request: any, apiKey: string, stream?: boolean): { url: string; headers: any; body: any };
export function parseResponse(kind: string, json: unknown): { text: string; usage: ChatUsage | null };
export function readSSE(
  response: Response,
  kind: string,
  onDelta: (text: string) => void,
): Promise<{ text: string; usage: ChatUsage | null }>;
export function streamDelta(kind: string, json: unknown): string;
export function streamUsage(kind: string, json: unknown): ChatUsage | null;
export function isPrivateHost(host: string): boolean;
export function fixedTemperature(model: string): boolean;
export function keysPath(userDataDir: string): string;
export function keyStatus(file: string): Record<string, boolean>;
export function setKey(file: string, safeStorage: unknown, providerId: string, key: string): Promise<boolean>;
export function clearKey(file: string, providerId: string): boolean;
export function getKey(file: string, safeStorage: unknown, providerId: string): Promise<string>;
