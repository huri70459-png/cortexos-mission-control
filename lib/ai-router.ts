import { GoogleGenAI, type Schema } from '@google/genai';
import type { CopilotActionSuggestion } from './cortex-types';

export const AI_PROVIDERS = ['gemini', 'openrouter', 'nvidia', 'ollama'] as const;
export type AIProvider = (typeof AI_PROVIDERS)[number];

export type AIProviderErrorCode =
  | 'unknown_provider'
  | 'missing_api_key'
  | 'invalid_config'
  | 'empty_response'
  | 'invalid_response'
  | 'upstream_error';

export class AIProviderError extends Error {
  readonly code: AIProviderErrorCode;

  constructor(code: AIProviderErrorCode, message: string) {
    super(message);
    this.name = 'AIProviderError';
    this.code = code;
  }
}

export interface AIProviderConfig {
  provider: AIProvider;
  label: string;
  model: string;
  apiKeyEnv: string | null;
  configured: boolean;
  missingEnv?: string;
}

export interface CopilotRouterInput {
  systemInstruction: string;
  userPrompt: string;
}

export interface CopilotRouterResult {
  analysis: unknown;
  provider: AIProvider;
  model: string;
}

interface GeminiInteractionClient {
  interactions: {
    create: (input: Record<string, unknown>) => Promise<{ output_text?: string }>;
  };
}

export interface CopilotRouterOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  createGeminiClient?: (apiKey: string) => GeminiInteractionClient;
}

const DEFAULT_MODELS: Record<AIProvider, string> = {
  gemini: 'gemini-3.5-flash-lite',
  openrouter: 'anthropic/claude-3.5-sonnet',
  nvidia: 'meta/llama-3.1-70b-instruct',
  ollama: 'llama3.1:70b',
};

const MODEL_ENV: Record<AIProvider, string> = {
  gemini: 'GEMINI_MODEL',
  openrouter: 'OPENROUTER_MODEL',
  nvidia: 'NVIDIA_MODEL',
  ollama: 'OLLAMA_MODEL',
};

const API_KEY_ENV: Record<AIProvider, string | null> = {
  gemini: 'GEMINI_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  ollama: null,
};

const PROVIDER_LABEL: Record<AIProvider, string> = {
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  nvidia: 'NVIDIA NIM',
  ollama: 'Ollama (local)',
};

const ACTION_TYPES = new Set<CopilotActionSuggestion['actionType']>([
  'optimize_all',
  'optimize_process',
  'clean_storage',
  'organize_desktop',
  'disable_startup',
]);

const REQUEST_TIMEOUT_MS = 20000;

function envValue(env: Record<string, string | undefined>, key: string): string | undefined {
  const value = env[key]?.trim();
  return value ? value : undefined;
}

export function getProviderConfig(
  env: Record<string, string | undefined> = process.env,
): AIProviderConfig {
  const raw = (envValue(env, 'AI_PROVIDER') ?? 'gemini').toLowerCase();
  if (!AI_PROVIDERS.includes(raw as AIProvider)) {
    throw new AIProviderError(
      'unknown_provider',
      `Unknown AI_PROVIDER "${raw}". Use one of: ${AI_PROVIDERS.join(', ')}.`,
    );
  }
  const provider = raw as AIProvider;
  const apiKeyEnv = API_KEY_ENV[provider];
  const missingEnv = apiKeyEnv && !envValue(env, apiKeyEnv) ? apiKeyEnv : undefined;
  return {
    provider,
    label: PROVIDER_LABEL[provider],
    model: envValue(env, MODEL_ENV[provider]) ?? DEFAULT_MODELS[provider],
    apiKeyEnv,
    configured: !missingEnv,
    ...(missingEnv ? { missingEnv } : {}),
  };
}

export function describeAIProvider(
  env: Record<string, string | undefined> = process.env,
): AIProviderConfig | { provider: string; label: string; model: string; apiKeyEnv: null; configured: false; missingEnv?: string; error: string } {
  try {
    return getProviderConfig(env);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Invalid AI provider configuration.';
    return {
      provider: envValue(env, 'AI_PROVIDER') ?? 'gemini',
      label: 'Invalid provider',
      model: '',
      apiKeyEnv: null,
      configured: false,
      error: message,
    };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(source: Record<string, unknown>, key: string, maxLength: number): string {
  const value = source[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new AIProviderError('invalid_response', `Model response field "${key}" is missing.`);
  }
  return value.trim().slice(0, maxLength);
}

export function parseJsonObject(raw: unknown): Record<string, unknown> {
  let value = raw;
  if (typeof value === 'string') {
    const withoutFence = value
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new AIProviderError('invalid_response', 'Model response did not contain a JSON object.');
    }
    try {
      value = JSON.parse(withoutFence.slice(start, end + 1));
    } catch {
      throw new AIProviderError('invalid_response', 'Model response was not valid JSON.');
    }
  }

  if (!isRecord(value)) {
    throw new AIProviderError('invalid_response', 'Model response was not a JSON object.');
  }
  return value;
}

export function parseCopilotAnalysis(raw: unknown): Record<string, unknown> {
  const value = parseJsonObject(raw);

  const confidence = value.confidencePct;
  if (typeof confidence !== 'number' || !Number.isFinite(confidence)) {
    throw new AIProviderError('invalid_response', 'Model response confidencePct is invalid.');
  }

  if (!Array.isArray(value.findings) || !Array.isArray(value.suggestedActions)) {
    throw new AIProviderError('invalid_response', 'Model response findings or actions are missing.');
  }

  const findings = value.findings.slice(0, 12).map((item) => {
    if (!isRecord(item)) {
      throw new AIProviderError('invalid_response', 'Model response contains an invalid finding.');
    }
    return {
      component: readString(item, 'component', 120),
      usage: readString(item, 'usage', 120),
      detail: readString(item, 'detail', 400),
    };
  });

  const suggestedActions = value.suggestedActions.slice(0, 6).map((item) => {
    if (!isRecord(item)) {
      throw new AIProviderError('invalid_response', 'Model response contains an invalid action.');
    }
    const actionType = item.actionType;
    if (typeof actionType !== 'string' || !ACTION_TYPES.has(actionType as CopilotActionSuggestion['actionType'])) {
      throw new AIProviderError('invalid_response', 'Model suggested an unsupported actionType.');
    }
    const targetId =
      typeof item.targetId === 'string' && item.targetId.trim()
        ? item.targetId.trim().slice(0, 80)
        : undefined;
    return {
      id: readString(item, 'id', 80),
      label: readString(item, 'label', 120),
      description: readString(item, 'description', 500),
      actionType: actionType as CopilotActionSuggestion['actionType'],
      ...(targetId ? { targetId } : {}),
      estimatedGain: readString(item, 'estimatedGain', 120),
    };
  });

  return {
    summary: readString(value, 'summary', 800),
    primaryCause: readString(value, 'primaryCause', 200),
    secondaryCause: readString(value, 'secondaryCause', 200),
    confidencePct: Math.max(0, Math.min(100, Math.round(confidence))),
    potentialImprovement: readString(value, 'potentialImprovement', 200),
    findings,
    suggestedActions,
  };
}

function withTimeout(outerSignal?: AbortSignal): {
  signal: AbortSignal;
  cleanup: () => void;
  timedOut: () => boolean;
} {
  const controller = new AbortController();
  let didTimeout = false;
  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, REQUEST_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  outerSignal?.addEventListener('abort', onAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      outerSignal?.removeEventListener('abort', onAbort);
    },
    timedOut: () => didTimeout,
  };
}

async function requestOpenAICompatible(
  config: AIProviderConfig,
  apiKey: string,
  input: CopilotRouterInput,
  schema: Schema,
  url: string,
  fetchImpl: typeof fetch,
  extraHeaders: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<string> {
  const timeout = withTimeout(signal);
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...extraHeaders,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: `${input.systemInstruction}\n\nRespond with a single JSON object matching this JSON Schema:\n${JSON.stringify(schema)}`,
            },
            { role: 'user', content: input.userPrompt },
          ],
        }),
        signal: timeout.signal,
      });
    } catch {
      throw new AIProviderError(
        'upstream_error',
        timeout.timedOut()
          ? `${config.label} timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`
          : `Could not reach ${config.label}.`,
      );
    }

    if (!response.ok) {
      throw new AIProviderError(
        'upstream_error',
        `${config.label} returned HTTP ${response.status}. Check the API key and model availability.`,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AIProviderError('upstream_error', `${config.label} returned a non-JSON HTTP response.`);
    }
    const choices = isRecord(payload) && Array.isArray(payload.choices) ? payload.choices : [];
    const first = choices[0];
    const content =
      isRecord(first) && isRecord(first.message) && typeof first.message.content === 'string'
        ? first.message.content
        : '';
    if (!content.trim()) {
      throw new AIProviderError('empty_response', 'Copilot returned an empty response. Please retry.');
    }
    return content;
  } finally {
    timeout.cleanup();
  }
}

async function requestOllama(
  config: AIProviderConfig,
  input: CopilotRouterInput,
  schema: Schema,
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  const base = (envValue(env, 'OLLAMA_BASE_URL') ?? 'http://localhost:11434').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    throw new AIProviderError('invalid_config', 'OLLAMA_BASE_URL must start with http:// or https://.');
  }
  const timeout = withTimeout(signal);
  try {
    let response: Response;
    try {
      response = await fetchImpl(`${base}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model,
          stream: false,
          format: 'json',
          options: { temperature: 0.2 },
          messages: [
            {
              role: 'system',
              content: `${input.systemInstruction}\n\nRespond with a single JSON object matching this JSON Schema:\n${JSON.stringify(schema)}`,
            },
            { role: 'user', content: input.userPrompt },
          ],
        }),
        signal: timeout.signal,
      });
    } catch {
      throw new AIProviderError(
        'upstream_error',
        timeout.timedOut()
          ? `Ollama timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`
          : `Could not reach Ollama at ${base}. Is "ollama serve" running?`,
      );
    }

    if (!response.ok) {
      throw new AIProviderError(
        'upstream_error',
        `Ollama returned HTTP ${response.status}. Check that model "${config.model}" is pulled.`,
      );
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new AIProviderError('upstream_error', 'Ollama returned a non-JSON HTTP response.');
    }
    const content =
      isRecord(payload) && isRecord(payload.message) && typeof payload.message.content === 'string'
        ? payload.message.content
        : '';
    if (!content.trim()) {
      throw new AIProviderError('empty_response', 'Copilot returned an empty response. Please retry.');
    }
    return content;
  } finally {
    timeout.cleanup();
  }
}

function defaultGeminiClient(apiKey: string): GeminiInteractionClient {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: REQUEST_TIMEOUT_MS,
      retryOptions: {
        attempts: 2,
        initialDelay: 0.5,
        maxDelay: 2,
        expBase: 2,
        jitter: 0.3,
      },
    },
  }) as unknown as GeminiInteractionClient;
}

async function requestGemini(
  config: AIProviderConfig,
  apiKey: string,
  input: CopilotRouterInput,
  schema: Schema,
  options: CopilotRouterOptions,
): Promise<string> {
  const client = (options.createGeminiClient ?? defaultGeminiClient)(apiKey);
  try {
    const interaction = await client.interactions.create({
      model: config.model,
      input: input.userPrompt,
      system_instruction: input.systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      store: false,
    });
    const content = interaction.output_text?.trim();
    if (!content) {
      throw new AIProviderError('empty_response', 'Copilot returned an empty response. Please retry.');
    }
    return content;
  } catch (error) {
    if (error instanceof AIProviderError) throw error;
    throw new AIProviderError(
      'upstream_error',
      `${config.label} request failed. Check the API key and model availability.`,
    );
  }
}

export async function runStructuredModelCall(
  input: CopilotRouterInput,
  schema: Schema,
  options: CopilotRouterOptions & { signal?: AbortSignal } = {},
): Promise<CopilotRouterResult> {
  const env = options.env ?? process.env;
  const config = getProviderConfig(env);
  const apiKey = config.apiKeyEnv ? envValue(env, config.apiKeyEnv) : undefined;
  if (config.apiKeyEnv && !apiKey) {
    throw new AIProviderError(
      'missing_api_key',
      `${config.apiKeyEnv} is not configured for ${config.label}. Set it in your environment to enable live Copilot diagnostics.`,
    );
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let raw: string;
  if (config.provider === 'gemini') {
    raw = await requestGemini(config, apiKey!, input, schema, options);
  } else if (config.provider === 'openrouter') {
    raw = await requestOpenAICompatible(
      config,
      apiKey!,
      input,
      schema,
      'https://openrouter.ai/api/v1/chat/completions',
      fetchImpl,
      { 'X-Title': 'CortexOS Mission Control' },
      options.signal,
    );
  } else if (config.provider === 'nvidia') {
    raw = await requestOpenAICompatible(
      config,
      apiKey!,
      input,
      schema,
      'https://integrate.api.nvidia.com/v1/chat/completions',
      fetchImpl,
      {},
      options.signal,
    );
  } else {
    raw = await requestOllama(config, input, schema, env, fetchImpl, options.signal);
  }

  return {
    analysis: parseJsonObject(raw),
    provider: config.provider,
    model: config.model,
  };
}

export async function runCopilotAnalysis(
  input: CopilotRouterInput,
  schema: Schema,
  options: CopilotRouterOptions & { signal?: AbortSignal } = {},
): Promise<CopilotRouterResult> {
  const result = await runStructuredModelCall(input, schema, options);
  return { ...result, analysis: parseCopilotAnalysis(result.analysis) };
}
