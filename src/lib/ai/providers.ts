/**
 * Bring-your-own-key provider registry.
 *
 * Every provider listed here is really one of five wire formats:
 *   - openai    : POST {base}/chat/completions with a Bearer key (most vendors)
 *   - anthropic : POST {base}/v1/messages with x-api-key
 *   - google    : POST {base}/models/{model}:generateContent?key=…
 *   - azure     : POST {base}/openai/deployments/{model}/chat/completions?api-version=…
 *   - cohere    : POST {base}/v2/chat with a Bearer key
 *
 * The transport itself lives in the Electron main process (electron/lib/ai.cjs)
 * so API keys never enter the renderer and CORS never applies. This module is
 * display metadata only, plus the small helpers the UI needs.
 */

export type AIProviderKind = "openai" | "anthropic" | "google" | "azure" | "cohere";

export interface AIProvider {
  id: string;
  label: string;
  kind: AIProviderKind;
  /** Default endpoint. Empty means the user must supply one. */
  baseUrl: string;
  defaultModel: string;
  /** Model suggestions shown in the picker; free text is always allowed. */
  models: string[];
  /** Some local runtimes accept requests without a key. */
  requiresKey: boolean;
  /** Runs on this machine or a LAN box — no cloud data transfer. */
  local: boolean;
  /** One line shown under the provider picker. */
  hint: string;
  /** Where to create a key, when there is a provider console. */
  docs?: string;
}

export const CUSTOM_PROVIDER_ID = "custom";

export const AI_PROVIDERS: AIProvider[] = [
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o4-mini"],
    requiresKey: true,
    local: false,
    hint: "GPT models. Fast and inexpensive at the mini tier.",
    docs: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    kind: "anthropic",
    baseUrl: "https://api.anthropic.com",
    defaultModel: "claude-sonnet-4-5",
    models: ["claude-sonnet-4-5", "claude-haiku-4-5", "claude-opus-4-1"],
    requiresKey: true,
    local: false,
    hint: "Claude models. Strong long-form writing and careful reasoning.",
    docs: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "google",
    label: "Google Gemini",
    kind: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    defaultModel: "gemini-2.5-flash",
    models: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    requiresKey: true,
    local: false,
    hint: "Gemini API keys from Google AI Studio.",
    docs: "https://aistudio.google.com/apikey",
  },
  {
    id: "azure-openai",
    label: "Azure OpenAI",
    kind: "azure",
    baseUrl: "",
    defaultModel: "gpt-4o-mini",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    requiresKey: true,
    local: false,
    hint: "Use your resource endpoint as the base URL; the model is the deployment name.",
    docs: "https://portal.azure.com",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    kind: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    models: [
      "openai/gpt-4o-mini",
      "anthropic/claude-sonnet-4.5",
      "google/gemini-2.5-flash",
      "meta-llama/llama-3.3-70b-instruct",
      "deepseek/deepseek-chat",
    ],
    requiresKey: true,
    local: false,
    hint: "One key, many models. Model ids carry the vendor prefix.",
    docs: "https://openrouter.ai/keys",
  },
  {
    id: "groq",
    label: "Groq",
    kind: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.3-70b-versatile",
    models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "qwen/qwen3-32b"],
    requiresKey: true,
    local: false,
    hint: "Very fast open-model inference.",
    docs: "https://console.groq.com/keys",
  },
  {
    id: "mistral",
    label: "Mistral AI",
    kind: "openai",
    baseUrl: "https://api.mistral.ai/v1",
    defaultModel: "mistral-small-latest",
    models: ["mistral-small-latest", "mistral-large-latest", "open-mistral-nemo"],
    requiresKey: true,
    local: false,
    hint: "European-hosted models with generous limits.",
    docs: "https://console.mistral.ai/api-keys",
  },
  {
    id: "cohere",
    label: "Cohere",
    kind: "cohere",
    baseUrl: "https://api.cohere.com",
    defaultModel: "command-r7b-12-2024",
    models: ["command-r7b-12-2024", "command-r-plus-08-2024", "command-a-03-2025"],
    requiresKey: true,
    local: false,
    hint: "Command models, tuned for retrieval and summaries.",
    docs: "https://dashboard.cohere.com/api-keys",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    kind: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: ["deepseek-chat", "deepseek-reasoner"],
    requiresKey: true,
    local: false,
    hint: "Low-cost general and reasoning models.",
    docs: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    kind: "openai",
    baseUrl: "https://api.x.ai/v1",
    defaultModel: "grok-3-mini",
    models: ["grok-3-mini", "grok-4", "grok-3"],
    requiresKey: true,
    local: false,
    hint: "Grok models through the OpenAI-compatible API.",
    docs: "https://console.x.ai",
  },
  {
    id: "together",
    label: "Together AI",
    kind: "openai",
    baseUrl: "https://api.together.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    models: [
      "meta-llama/Llama-3.3-70B-Instruct-Turbo",
      "Qwen/Qwen2.5-72B-Instruct-Turbo",
      "mistralai/Mixtral-8x7B-Instruct-v0.1",
    ],
    requiresKey: true,
    local: false,
    hint: "Hosted open-weight models with many sizes.",
    docs: "https://api.together.ai/settings/api-keys",
  },
  {
    id: "fireworks",
    label: "Fireworks AI",
    kind: "openai",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    defaultModel: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    models: [
      "accounts/fireworks/models/llama-v3p3-70b-instruct",
      "accounts/fireworks/models/qwen3-235b-a22b",
      "accounts/fireworks/models/deepseek-v3",
    ],
    requiresKey: true,
    local: false,
    hint: "Fast serverless open-model inference.",
    docs: "https://fireworks.ai/account/api-keys",
  },
  {
    id: "perplexity",
    label: "Perplexity",
    kind: "openai",
    baseUrl: "https://api.perplexity.ai",
    defaultModel: "sonar",
    models: ["sonar", "sonar-pro", "sonar-reasoning"],
    requiresKey: true,
    local: false,
    hint: "Sonar models answer with fresh web citations.",
    docs: "https://www.perplexity.ai/settings/api",
  },
  {
    id: "cerebras",
    label: "Cerebras",
    kind: "openai",
    baseUrl: "https://api.cerebras.ai/v1",
    defaultModel: "llama-3.3-70b",
    models: ["llama-3.3-70b", "llama3.1-8b", "qwen-3-32b"],
    requiresKey: true,
    local: false,
    hint: "Wafer-scale inference: very low latency.",
    docs: "https://cloud.cerebras.ai",
  },
  {
    id: "deepinfra",
    label: "DeepInfra",
    kind: "openai",
    baseUrl: "https://api.deepinfra.com/v1/openai",
    defaultModel: "meta-llama/Meta-Llama-3.1-70B-Instruct",
    models: [
      "meta-llama/Meta-Llama-3.1-70B-Instruct",
      "Qwen/Qwen2.5-72B-Instruct",
      "mistralai/Mistral-Nemo-Instruct-2407",
    ],
    requiresKey: true,
    local: false,
    hint: "Per-token pricing for open models.",
    docs: "https://deepinfra.com/dash/api_keys",
  },
  {
    id: "hyperbolic",
    label: "Hyperbolic",
    kind: "openai",
    baseUrl: "https://api.hyperbolic.xyz/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct",
    models: ["meta-llama/Llama-3.3-70B-Instruct", "Qwen/Qwen2.5-72B-Instruct"],
    requiresKey: true,
    local: false,
    hint: "Open-model inference with a free starter tier.",
    docs: "https://app.hyperbolic.xyz/settings",
  },
  {
    id: "nebius",
    label: "Nebius AI Studio",
    kind: "openai",
    baseUrl: "https://api.studio.nebius.ai/v1",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct",
    models: ["meta-llama/Llama-3.3-70B-Instruct", "Qwen/Qwen3-32B", "deepseek-ai/DeepSeek-V3"],
    requiresKey: true,
    local: false,
    hint: "EU-hosted open models.",
    docs: "https://studio.nebius.ai",
  },
  {
    id: "ollama",
    label: "Ollama",
    kind: "openai",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "llama3.2",
    models: ["llama3.2", "qwen2.5", "phi4", "mistral", "gemma3"],
    requiresKey: false,
    local: true,
    hint: "Fully local. Run `ollama serve` and pull a model first.",
    docs: "https://ollama.com/download",
  },
  {
    id: "lmstudio",
    label: "LM Studio",
    kind: "openai",
    baseUrl: "http://127.0.0.1:1234/v1",
    defaultModel: "local-model",
    models: ["local-model"],
    requiresKey: false,
    local: true,
    hint: "Start the local server in LM Studio's Developer tab.",
    docs: "https://lmstudio.ai",
  },
  {
    id: "vllm",
    label: "vLLM / llama.cpp server",
    kind: "openai",
    baseUrl: "http://127.0.0.1:8000/v1",
    defaultModel: "local-model",
    models: ["local-model"],
    requiresKey: false,
    local: true,
    hint: "Any local OpenAI-compatible server (vLLM, llama.cpp, LocalAI).",
  },
  {
    id: "openai-compatible",
    label: "OpenAI-compatible gateway",
    kind: "openai",
    baseUrl: "",
    defaultModel: "",
    models: [],
    requiresKey: false,
    local: false,
    hint: "LiteLLM, a corporate gateway, a proxy… point it at any /v1 endpoint.",
  },
  {
    id: CUSTOM_PROVIDER_ID,
    label: "Custom provider",
    kind: "openai",
    baseUrl: "",
    defaultModel: "",
    models: [],
    requiresKey: false,
    local: false,
    hint: "Any endpoint that speaks the OpenAI chat-completions API. Keys optional.",
  },
];

const BY_ID = new Map(AI_PROVIDERS.map((p) => [p.id, p]));

export function getProvider(id: string): AIProvider | undefined {
  return BY_ID.get(id);
}

/** Providers that run locally, listed first in pickers. */
export function localProviders(): AIProvider[] {
  return AI_PROVIDERS.filter((p) => p.local);
}

export function cloudProviders(): AIProvider[] {
  return AI_PROVIDERS.filter((p) => !p.local);
}

export function providerLabel(id: string): string {
  return getProvider(id)?.label ?? id;
}

/** Effective endpoint: the user's override, else the provider default. */
export function resolvedBaseUrl(providerId: string, baseUrl: string): string {
  const override = baseUrl.trim();
  return (override || getProvider(providerId)?.baseUrl || "").replace(/\/+$/, "");
}

export function modelSuggestions(providerId: string): string[] {
  return getProvider(providerId)?.models ?? [];
}

export function defaultModelFor(providerId: string): string {
  return getProvider(providerId)?.defaultModel ?? "";
}

/** Fail fast in the UI before a request leaves the machine. */
export function providerProblem(providerId: string, model: string, baseUrl: string): string | null {
  const provider = getProvider(providerId);
  if (!provider) return "Choose a provider.";
  if (!model.trim()) return provider.models.length ? `Choose a model (for example ${provider.models[0]}).` : "Enter a model name.";
  if (!resolvedBaseUrl(providerId, baseUrl)) return "This provider needs a base URL, for example https://host/v1.";
  return null;
}
