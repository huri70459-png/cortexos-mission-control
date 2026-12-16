import type { AgentDecision } from './agent-schema';

export interface AgentStepRecord {
  iteration: number;
  thought: string;
  toolName: string;
  arguments: Record<string, unknown>;
  observation: string;
  success: boolean;
  error?: string;
}

export interface AgentRunResult {
  success: boolean;
  finalAnswer: string;
  steps: AgentStepRecord[];
  error?: string;
}

export interface AgentLoopOptions {
  task: string;
  pin?: string;
  maxIterations?: number;
  signal?: AbortSignal;
  onStep?: (step: AgentStepRecord) => void;
  onThought?: (thought: string, iteration: number) => void;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_MAX_AGENT_ITERATIONS = 8;

type StepFetch = (body: { task: string; history: AgentStepRecord[] }) => Promise<AgentDecision>;

type ToolFetch = (body: {
  tool_name: string;
  arguments: Record<string, unknown>;
  pin?: string;
}) => Promise<{ success: boolean; output: string; error?: string }>;

async function postJson<T>(fetchImpl: typeof fetch, url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const message =
      typeof data === 'object' && data !== null && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (HTTP ${res.status}).`;
    throw new Error(message);
  }
  return data as T;
}

function describeHistory(history: AgentStepRecord[]): string {
  return history
    .map((step) => {
      const status = step.success ? 'OK' : 'FAILED';
      return `Tool ${step.toolName} (${status}) -> ${step.observation}`;
    })
    .join('\n');
}

export async function runAgentTask(options: AgentLoopOptions): Promise<AgentRunResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxIterations = Math.max(1, Math.min(20, options.maxIterations ?? DEFAULT_MAX_AGENT_ITERATIONS));
  const steps: AgentStepRecord[] = [];
  const callCounts = new Map<string, number>();

  const stepFetch: StepFetch = (body) =>
    postJson<{ decision: AgentDecision }>(fetchImpl, '/api/agent/step', body, options.signal).then(
      (response) => response.decision,
    );

  const toolFetch: ToolFetch = (body) =>
    postJson<{ success: boolean; output: string; error?: string }>(
      fetchImpl,
      '/api/agent',
      body,
      options.signal,
    );

  try {
    for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
      const decision = await stepFetch({ task: options.task, history: steps });
      if (decision.thought) options.onThought?.(decision.thought, iteration);

      if (decision.isFinal || !decision.toolName) {
        return {
          success: true,
          finalAnswer: decision.finalAnswer || decision.thought || 'Task finished.',
          steps,
        };
      }

      const callKey = `${decision.toolName}:${JSON.stringify(decision.arguments)}`;
      const seen = callCounts.get(callKey) ?? 0;
      callCounts.set(callKey, seen + 1);
      if (seen >= 1) {
        const blocked: AgentStepRecord = {
          iteration,
          thought: decision.thought,
          toolName: decision.toolName,
          arguments: decision.arguments,
          observation: 'Blocked: identical tool call already ran. Choose a different action or give a final answer.',
          success: false,
          error: 'repeated_tool_call',
        };
        steps.push(blocked);
        options.onStep?.(blocked);
        continue;
      }

      let result: { success: boolean; output: string; error?: string };
      try {
        result = await toolFetch({
          tool_name: decision.toolName,
          arguments: decision.arguments,
          ...(options.pin ? { pin: options.pin } : {}),
        });
      } catch (error) {
        result = {
          success: false,
          output: '',
          error: error instanceof Error ? error.message : 'Tool request failed.',
        };
      }

      const observation = result.output || result.error || (result.success ? 'Tool completed.' : 'Tool failed.');
      const record: AgentStepRecord = {
        iteration,
        thought: decision.thought,
        toolName: decision.toolName,
        arguments: decision.arguments,
        observation: observation.slice(0, 4000),
        success: result.success,
        ...(result.error ? { error: result.error.slice(0, 500) } : {}),
      };
      steps.push(record);
      options.onStep?.(record);
    }

    return {
      success: false,
      finalAnswer: '',
      steps,
      error: `Agent stopped after ${maxIterations} steps without finishing. Try a more specific task.`,
    };
  } catch (error) {
    return {
      success: false,
      finalAnswer: '',
      steps,
      error: error instanceof Error ? error.message : 'Agent run failed.',
    };
  }
}

export function summarizeAgentHistory(steps: AgentStepRecord[]): string {
  return describeHistory(steps);
}
