import { NextRequest, NextResponse } from 'next/server';
import { validateAgentToolCall } from '@/lib/agent-tools';
import { recordHttpRequest } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

const AGENT_TIMEOUT_MS = 35_000;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function resolveGatewayBase(): { ok: true; base: string } | { ok: false; error: string } {
  const raw =
    process.env.EXECUTION_GATEWAY_URL?.trim() ||
    process.env.LIBRARIAN_GATEWAY_URL?.trim() ||
    'http://localhost:4319';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, error: 'EXECUTION_GATEWAY_URL is not a valid URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'EXECUTION_GATEWAY_URL must use http or https.' };
  }
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    return {
      ok: false,
      error: 'Execution gateway must be on localhost. Agent tools only talk to the local desktop gateway.',
    };
  }
  return { ok: true, base: url.origin };
}

async function fetchGateway(
  base: string,
  pathname: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${base}${pathname}`, { ...init, signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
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
    recordHttpRequest('/api/agent', 'POST', status, (performance.now() - startedAt) / 1000);
  }
}

async function handlePost(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.', code: 'invalid_json' }, { status: 400 });
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: 'Request body must be a JSON object.', code: 'invalid_request' }, { status: 400 });
  }

  const payload = body as { tool_name?: unknown; arguments?: unknown; pin?: unknown };
  const validation = validateAgentToolCall({
    tool_name: payload.tool_name,
    arguments: payload.arguments,
  });
  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.error, code: validation.code },
      { status: validation.code === 'blocked_script' ? 403 : 400 },
    );
  }

  if (payload.pin !== undefined && (typeof payload.pin !== 'string' || payload.pin.length > 256)) {
    return NextResponse.json({ error: 'PIN must be a string of at most 256 characters.' }, { status: 400 });
  }
  const pin = payload.pin || process.env.GATEWAY_PIN?.trim() || '';

  const base = resolveGatewayBase();
  if (!base.ok) {
    return NextResponse.json({ error: base.error, code: 'gateway_config' }, { status: 503 });
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (pin) headers['X-Execution-Pin'] = pin;

  let upstream: Response;
  try {
    upstream = await fetchGateway(
      base.base,
      '/api/agent/execute',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ tool_name: validation.value.toolName, arguments: validation.value.args }),
      },
      AGENT_TIMEOUT_MS,
    );
  } catch {
    return NextResponse.json(
      {
        error: 'Execution gateway is unreachable. Start gateway-server.ts on your desktop and retry.',
        code: 'gateway_unreachable',
      },
      { status: 503 },
    );
  }

  let data: unknown;
  try {
    data = await upstream.json();
  } catch {
    return NextResponse.json(
      { error: 'Execution gateway returned a non-JSON response.', code: 'gateway_bad_response' },
      { status: 502 },
    );
  }
  return NextResponse.json(data, { status: upstream.status });
}
