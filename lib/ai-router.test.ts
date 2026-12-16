import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AIProviderError,
  describeAIProvider,
  getProviderConfig,
  parseCopilotAnalysis,
  runCopilotAnalysis,
} from './ai-router';
import { copilotSchema } from './copilot-schema';

const validAnalysis = {
  summary: 'Chrome is holding memory that other apps need.',
  primaryCause: 'Chrome Memory Pressure',
  secondaryCause: 'Four enabled startup apps',
  confidencePct: 91,
  potentialImprovement: '3.5 GB RAM',
  findings: [{ component: 'Chrome', usage: '4.2 GB', detail: 'Sixteen tabs and extensions.' }],
  suggestedActions: [
    {
      id: 'act-1',
      label: 'Optimize Chrome',
      description: 'Trim background tabs and restart idle renderers.',
      actionType: 'optimize_process',
      targetId: 'chrome',
      estimatedGain: '2.1 GB RAM',
    },
  ],
};

const input = { systemInstruction: 'You are CortexOS Copilot.', userPrompt: 'Why is my PC slow?' };

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('provider config defaults to Gemini and reports missing keys', () => {
  const gemini = getProviderConfig({});
  assert.equal(gemini.provider, 'gemini');
  assert.equal(gemini.configured, false);
  assert.equal(gemini.missingEnv, 'GEMINI_API_KEY');

  const ollama = getProviderConfig({ AI_PROVIDER: 'ollama', OLLAMA_MODEL: 'qwen2.5:14b' });
  assert.equal(ollama.configured, true);
  assert.equal(ollama.model, 'qwen2.5:14b');

  const invalid = describeAIProvider({ AI_PROVIDER: 'mystery' });
  assert.equal(invalid.configured, false);
  assert.match('error' in invalid ? invalid.error : '', /Unknown AI_PROVIDER/);
});

test('OpenRouter requests are OpenAI-compatible and return the parsed analysis', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedInit = init;
    return jsonResponse({
      choices: [
        {
          message: {
            content: `\`\`\`json\n${JSON.stringify(validAnalysis)}\n\`\`\``,
          },
        },
      ],
    });
  }) as typeof fetch;

  const result = await runCopilotAnalysis(input, copilotSchema, {
    env: {
      AI_PROVIDER: 'openrouter',
      OPENROUTER_API_KEY: 'fixture-openrouter-key',
      OPENROUTER_MODEL: 'fixture/model-v1',
    },
    fetchImpl: fakeFetch,
  });

  assert.equal(capturedUrl, 'https://openrouter.ai/api/v1/chat/completions');
  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer fixture-openrouter-key');
  const body = JSON.parse(String(capturedInit?.body)) as {
    model: string;
    response_format: { type: string };
    messages: Array<{ role: string; content: string }>;
  };
  assert.equal(body.model, 'fixture/model-v1');
  assert.equal(body.response_format.type, 'json_object');
  assert.equal(body.messages[1].content, 'Why is my PC slow?');
  assert.equal(result.provider, 'openrouter');
  assert.equal(result.model, 'fixture/model-v1');
  assert.equal((result.analysis as typeof validAnalysis).primaryCause, 'Chrome Memory Pressure');
});

test('NVIDIA NIM uses its own endpoint and missing keys fail before any fetch', async () => {
  let called = false;
  const fakeFetch = (async () => {
    called = true;
    return jsonResponse({ choices: [{ message: { content: JSON.stringify(validAnalysis) } }] });
  }) as typeof fetch;

  await assert.rejects(
    runCopilotAnalysis(input, copilotSchema, {
      env: { AI_PROVIDER: 'nvidia' },
      fetchImpl: fakeFetch,
    }),
    (error: unknown) => error instanceof AIProviderError && error.code === 'missing_api_key',
  );
  assert.equal(called, false);

  let capturedUrl = '';
  const nvidiaFetch = (async (url: string | URL | Request) => {
    capturedUrl = String(url);
    return jsonResponse({ choices: [{ message: { content: JSON.stringify(validAnalysis) } }] });
  }) as typeof fetch;
  const result = await runCopilotAnalysis(input, copilotSchema, {
    env: { AI_PROVIDER: 'nvidia', NVIDIA_API_KEY: 'fixture-nvidia-key' },
    fetchImpl: nvidiaFetch,
  });
  assert.equal(capturedUrl, 'https://integrate.api.nvidia.com/v1/chat/completions');
  assert.equal(result.provider, 'nvidia');
});

test('Ollama runs locally without an API key and posts to /api/chat', async () => {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return jsonResponse({
      message: { content: JSON.stringify({ ...validAnalysis, confidencePct: 140 }) },
    });
  }) as typeof fetch;

  const result = await runCopilotAnalysis(input, copilotSchema, {
    env: {
      AI_PROVIDER: 'ollama',
      OLLAMA_BASE_URL: 'http://127.0.0.1:11434/',
      OLLAMA_MODEL: 'llama3.1:8b',
    },
    fetchImpl: fakeFetch,
  });

  assert.equal(capturedUrl, 'http://127.0.0.1:11434/api/chat');
  assert.equal(capturedBody.model, 'llama3.1:8b');
  assert.equal(capturedBody.format, 'json');
  assert.equal(capturedBody.stream, false);
  assert.equal((result.analysis as typeof validAnalysis).confidencePct, 100);
  assert.equal(result.provider, 'ollama');
});

test('Gemini uses the injected SDK client and rejects empty output', async () => {
  let createArgs: Record<string, unknown> = {};
  const fakeClient = (apiKey: string) => ({
    interactions: {
      create: async (args: Record<string, unknown>) => {
        assert.equal(apiKey, 'fixture-gemini-key');
        createArgs = args;
        return { output_text: JSON.stringify(validAnalysis) };
      },
    },
  });

  const result = await runCopilotAnalysis(input, copilotSchema, {
    env: { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fixture-gemini-key', GEMINI_MODEL: 'gemini-test' },
    createGeminiClient: fakeClient,
  });
  assert.equal(createArgs.model, 'gemini-test');
  assert.equal(createArgs.system_instruction, input.systemInstruction);
  assert.equal(result.provider, 'gemini');

  await assert.rejects(
    runCopilotAnalysis(input, copilotSchema, {
      env: { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fixture-gemini-key' },
      createGeminiClient: () => ({
        interactions: { create: async () => ({ output_text: '' }) },
      }),
    }),
    (error: unknown) => error instanceof AIProviderError && error.code === 'empty_response',
  );
});

test('model output is validated against the Copilot contract', () => {
  assert.throws(
    () =>
      parseCopilotAnalysis({
        ...validAnalysis,
        suggestedActions: [{ ...validAnalysis.suggestedActions[0], actionType: 'run_shell' }],
      }),
    (error: unknown) => error instanceof AIProviderError && error.code === 'invalid_response',
  );
  assert.throws(
    () => parseCopilotAnalysis('not json at all'),
    (error: unknown) => error instanceof AIProviderError && error.code === 'invalid_response',
  );

  const parsed = parseCopilotAnalysis({
    ...validAnalysis,
    findings: [],
    suggestedActions: [],
  }) as { findings: unknown[]; suggestedActions: unknown[] };
  assert.deepEqual(parsed.findings, []);
  assert.deepEqual(parsed.suggestedActions, []);
});

test('unknown providers fail with a clear configuration error', async () => {
  await assert.rejects(
    runCopilotAnalysis(input, copilotSchema, { env: { AI_PROVIDER: 'not-a-provider' } }),
    (error: unknown) => error instanceof AIProviderError && error.code === 'unknown_provider',
  );
});

test('agent loop plans, calls a tool, observes and returns a final answer', async () => {
  const { runAgentTask } = await import('./agent-loop');
  const decisions = [
    {
      thought: 'Check system info first.',
      isFinal: false,
      toolName: 'get_system_info',
      arguments: {},
      finalAnswer: '',
    },
    {
      thought: 'I have enough data.',
      isFinal: true,
      toolName: '',
      arguments: {},
      finalAnswer: 'Host is healthy.',
    },
  ];
  let stepIndex = 0;
  const observed: string[] = [];
  const fetchImpl = (async (url: string) => {
    if (url === '/api/agent/step') {
      const decision = decisions[Math.min(stepIndex, decisions.length - 1)];
      stepIndex += 1;
      return new Response(JSON.stringify({ decision }), { status: 200 });
    }
    observed.push(url);
    return new Response(
      JSON.stringify({ success: true, output: '{"platform":"linux"}' }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;

  const result = await runAgentTask({
    task: 'Report host health',
    pin: 'fixture-pin-123',
    fetchImpl,
  });
  assert.equal(result.success, true);
  assert.equal(result.finalAnswer, 'Host is healthy.');
  assert.equal(result.steps.length, 1);
  assert.equal(result.steps[0].toolName, 'get_system_info');
  assert.equal(observed.length, 1);
});

test('agent loop blocks repeated identical tool calls', async () => {
  const { runAgentTask } = await import('./agent-loop');
  let toolCalls = 0;
  let stepIndex = 0;
  const fetchImpl = (async (url: string) => {
    if (url === '/api/agent/step') {
      stepIndex += 1;
      const isLast = stepIndex >= 3;
      return new Response(
        JSON.stringify({
          decision: {
            thought: 'Run same command again.',
            isFinal: isLast,
            toolName: isLast ? '' : 'execute_bash',
            arguments: { script: 'echo hi' },
            finalAnswer: isLast ? 'Done.' : '',
          },
        }),
        { status: 200 },
      );
    }
    toolCalls += 1;
    return new Response(JSON.stringify({ success: true, output: 'hi' }), { status: 200 });
  }) as unknown as typeof fetch;

  const result = await runAgentTask({ task: 'test loop guard', fetchImpl, maxIterations: 4 });
  assert.equal(result.success, true);
  assert.equal(toolCalls, 1);
  assert.equal(result.steps.length, 2);
  assert.equal(result.steps[1].error, 'repeated_tool_call');
});
