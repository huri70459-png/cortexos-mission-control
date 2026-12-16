import { NextRequest, NextResponse } from 'next/server';
import {
  AIProviderError,
  runStructuredModelCall,
} from '@/lib/ai-router';
import { agentDecisionSchema, parseAgentDecision } from '@/lib/agent-schema';
import { AGENT_TOOL_NAMES, AGENT_TOOL_REGISTRY } from '@/lib/agent-tools';
import { recordHttpRequest } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

const MAX_TASK_CHARS = 2000;
const MAX_HISTORY_ENTRIES = 24;
const MAX_HISTORY_CHARS = 24_000;

function buildSystemInstruction(platform: string): string {
  const tools = AGENT_TOOL_NAMES.map((name) => {
    const def = AGENT_TOOL_REGISTRY[name];
    return `- ${def.name}: ${def.description} Parameters JSON schema: ${JSON.stringify(def.parameters)}`;
  }).join('\n');

  return `You are CortexOS Agent, a careful local desktop operations agent.
Host platform: ${platform}.
You work in a strict ReAct loop: each turn you either call exactly ONE tool or return a final answer.
Available tools:
${tools}

Rules:
- Respond ONLY with JSON in the required schema.
- When you need a tool, set is_final=false, choose one tool_name, and pass arguments. Set final_answer to "".
- After you receive the tool observation, decide the next step. Do not repeat an identical failed call.
- When the task is complete, set is_final=true, tool_name="none", arguments={}, and put a concise answer in final_answer.
- If a tool is blocked or unavailable, explain what happened and what the operator should do instead.
- Destructive actions are blocked by the gateway; never try to bypass safety checks.`;
}

function formatHistory(history: unknown): { ok: true; text: string } | { ok: false; error: string } {
  if (!Array.isArray(history)) return { ok: false, error: 'history must be an array.' };
  if (history.length > MAX_HISTORY_ENTRIES) {
    return { ok: false, error: `history can contain at most ${MAX_HISTORY_ENTRIES} entries.` };
  }
  const lines: string[] = [];
  for (const raw of history) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return { ok: false, error: 'Each history entry must be an object.' };
    }
    const entry = raw as Record<string, unknown>;
    const toolName = typeof entry.tool_name === 'string' ? entry.tool_name : 'unknown';
    const observation =
      typeof entry.observation === 'string' ? entry.observation : JSON.stringify(entry.arguments ?? {});
    const failed = entry.success === false ? 'FAILED' : 'OK';
    lines.push(`Tool ${toolName} (${failed}) -> ${observation}`);
  }
  const text = lines.join('\n');
  if (text.length > MAX_HISTORY_CHARS) {
    return { ok: false, error: 'Agent history is too large for a step request.' };
  }
  return { ok: true, text };
}

export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  let status = 500;
  try {
    const response = await handlePost(req);
    status = response.status;
    return response;
  } finally {
    recordHttpRequest('/api/agent/step', 'POST', status, (performance.now() - startedAt) / 1000);
  }
}

async function handlePost(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
  }

  const payload = body as { task?: unknown; history?: unknown; pin?: unknown };
  const task = typeof payload.task === 'string' ? payload.task.trim() : '';
  if (!task) {
    return NextResponse.json({ error: 'Please enter a task for the agent.' }, { status: 400 });
  }
  if (task.length > MAX_TASK_CHARS) {
    return NextResponse.json(
      { error: `Task must be ${MAX_TASK_CHARS} characters or fewer.` },
      { status: 400 },
    );
  }
  const history = formatHistory(payload.history ?? []);
  if (!history.ok) {
    return NextResponse.json({ error: history.error }, { status: 400 });
  }

  const userPrompt = `Operator Task: ${task}
${history.text ? `\nPrevious tool observations:\n${history.text}\n` : '\nNo tool calls have run yet.\n'}`;

  try {
    const result = await runStructuredModelCall(
      { systemInstruction: buildSystemInstruction(process.platform), userPrompt },
      agentDecisionSchema,
    );
    let decision;
    try {
      decision = parseAgentDecision(result.analysis);
    } catch {
      return NextResponse.json(
        { error: 'Agent step returned an incomplete response. Please retry.' },
        { status: 502 },
      );
    }
    return NextResponse.json({ decision, provider: result.provider, model: result.model });
  } catch (err) {
    if (err instanceof AIProviderError) {
      if (err.code === 'missing_api_key' || err.code === 'unknown_provider' || err.code === 'invalid_config') {
        return NextResponse.json({ error: err.message }, { status: 503 });
      }
      if (err.code === 'empty_response' || err.code === 'invalid_response') {
        return NextResponse.json(
          { error: 'Agent step returned an incomplete response. Please retry.' },
          { status: 502 },
        );
      }
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    return NextResponse.json({ error: 'Unexpected agent service error.' }, { status: 500 });
  }
}
