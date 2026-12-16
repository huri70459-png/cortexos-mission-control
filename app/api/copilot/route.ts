import { NextRequest, NextResponse } from 'next/server';
import { copilotSchema } from '@/lib/copilot-schema';
import {
  AIProviderError,
  describeAIProvider,
  runCopilotAnalysis,
} from '@/lib/ai-router';
import { recordCopilotUnavailable, recordHttpRequest } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

const MAX_SNAPSHOT_CHARS = 150_000;

const COPILOT_SYSTEM_INSTRUCTION = `You are CortexOS Copilot, a Tier-1 AI Desktop Operating Layer ("Jarvis for Windows").
Analyze the provided live Windows system telemetry snapshot and answer the operator's question or natural-language command with crisp, accurate engineering precision.
Only cite numbers, process IDs, startup app IDs, and storage values present in the snapshot.
Valid actionType values for suggestedActions are strictly:
- "optimize_all" (optimizes all high-impact processes and memory leaks)
- "optimize_process" (with targetId from snapshot processes, e.g. "chrome", "vscode", "teams", "discord", "search")
- "clean_storage" (executes smart cleanup of temp/cache/duplicates)
- "organize_desktop" (sorts scattered desktop files into clean folders)
- "disable_startup" (with targetId from snapshot startup apps, e.g. "su-steam", "su-adobe", "su-teams", "su-discord")
Provide 1 to 3 high-leverage suggestedActions directly relevant to the user's request.`;

export async function GET() {
  const startedAt = performance.now();
  let status = 200;
  try {
    const response = NextResponse.json(describeAIProvider());
    status = response.status;
    return response;
  } finally {
    recordHttpRequest('/api/copilot', 'GET', status, (performance.now() - startedAt) / 1000);
  }
}

export async function POST(req: NextRequest) {
  const startedAt = performance.now();
  let status = 500;
  try {
    const response = await handlePost(req);
    status = response.status;
    return response;
  } finally {
    recordHttpRequest('/api/copilot', 'POST', status, (performance.now() - startedAt) / 1000);
  }
}

async function handlePost(req: NextRequest) {
  let body: {
    question?: unknown;
    snapshot?: unknown;
    context?: { kind?: unknown; targetId?: unknown; label?: unknown };
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }

  const question = typeof body?.question === 'string' ? body.question.trim().slice(0, 2000) : '';
  if (!question) {
    return NextResponse.json(
      { error: 'Please enter a diagnostic question or command for Cortex Copilot.' },
      { status: 400 },
    );
  }

  const contextKind =
    typeof body?.context?.kind === 'string' &&
    ['process', 'incident', 'plan-item'].includes(body.context.kind)
      ? body.context.kind
      : null;
  const contextLabel =
    typeof body?.context?.label === 'string' ? body.context.label.slice(0, 120) : '';
  const contextTargetId =
    typeof body?.context?.targetId === 'string' ? body.context.targetId.slice(0, 80) : '';
  const focusLine =
    contextKind && contextLabel
      ? `Operator Focus: the operator selected ${contextKind} "${contextLabel}"${
          contextTargetId ? ` (id: ${contextTargetId})` : ''
        }. Prioritise this target in your analysis and suggestedActions when relevant.`
      : '';

  const snapshotJson = JSON.stringify(body.snapshot ?? {}, null, 2);
  if (snapshotJson.length > MAX_SNAPSHOT_CHARS) {
    return NextResponse.json(
      { error: 'Telemetry snapshot is too large for a Copilot request.' },
      { status: 413 },
    );
  }

  const userPrompt = `Operator Request: ${question}
${focusLine ? `\n${focusLine}\n` : ''}
Live System Telemetry Snapshot (JSON):
${snapshotJson}`;

  try {
    const result = await runCopilotAnalysis(
      { systemInstruction: COPILOT_SYSTEM_INSTRUCTION, userPrompt },
      copilotSchema,
    );
    return NextResponse.json({
      analysis: result.analysis,
      provider: result.provider,
      model: result.model,
    });
  } catch (err) {
    if (err instanceof AIProviderError) {
      if (err.code === 'missing_api_key') {
        recordCopilotUnavailable('missing_api_key');
        return NextResponse.json({ error: err.message }, { status: 503 });
      }
      if (err.code === 'empty_response' || err.code === 'invalid_response') {
        recordCopilotUnavailable('empty_response');
        return NextResponse.json(
          { error: 'Copilot returned an incomplete response. Please retry.' },
          { status: 502 },
        );
      }
      if (err.code === 'unknown_provider' || err.code === 'invalid_config') {
        recordCopilotUnavailable('invalid_config');
        return NextResponse.json({ error: err.message }, { status: 503 });
      }
      recordCopilotUnavailable('upstream_error');
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    recordCopilotUnavailable('upstream_error');
    return NextResponse.json({ error: 'Unexpected Copilot service error.' }, { status: 500 });
  }
}
