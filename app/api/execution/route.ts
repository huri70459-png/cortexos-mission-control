import { NextRequest, NextResponse } from 'next/server';
import {
  validateAgenticAction,
  type ExecutionAuditEntry,
  type ExecutionGatewayHealth,
} from '@/lib/execution-types';
import { recordHttpRequest } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

const HEALTH_TIMEOUT_MS = 2500;
const EXECUTION_TIMEOUT_MS = 15_000;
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
    return { ok: false, error: 'LIBRARIAN_GATEWAY_URL is not a valid URL.' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, error: 'LIBRARIAN_GATEWAY_URL must use http or https.' };
  }
  if (!LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
    return {
      ok: false,
      error: 'Execution gateway must be on localhost. The execution bridge only talks to the local desktop gateway.',
    };
  }
  return { ok: true, base: url.origin };
}

function serverPinManaged(): boolean {
  return Boolean(process.env.GATEWAY_PIN?.trim());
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

export async function GET() {
  const startedAt = performance.now();
  let status = 503;
  try {
    const response = await handleGet();
    status = response.status;
    return response;
  } finally {
    recordHttpRequest('/api/execution', 'GET', status, (performance.now() - startedAt) / 1000);
  }
}

async function handleGet() {
  const base = resolveGatewayBase();
  if (!base.ok) {
    return NextResponse.json(
      { available: false, error: base.error, pinManagedByServer: serverPinManaged() },
      { status: 503 },
    );
  }

  try {
    const healthRes = await fetchGateway(base.base, '/api/health', { method: 'GET' }, HEALTH_TIMEOUT_MS);
    if (!healthRes.ok) {
      return NextResponse.json(
        {
          available: false,
          error: `Execution gateway health check returned HTTP ${healthRes.status}.`,
          pinManagedByServer: serverPinManaged(),
        },
        { status: 503 },
      );
    }
    const health = (await healthRes.json()) as ExecutionGatewayHealth;
    if (health?.service !== 'cortexos-execution-gateway' || !Array.isArray(health.actions)) {
      return NextResponse.json(
        {
          available: false,
          error: 'The service on the gateway port is not the CortexOS execution gateway.',
          pinManagedByServer: serverPinManaged(),
        },
        { status: 503 },
      );
    }

    let recentExecutions: ExecutionAuditEntry[] = [];
    try {
      const auditRes = await fetchGateway(base.base, '/api/audit?limit=8', { method: 'GET' }, HEALTH_TIMEOUT_MS);
      if (auditRes.ok) {
        const audit = (await auditRes.json()) as { entries?: unknown };
        if (Array.isArray(audit.entries)) recentExecutions = audit.entries as ExecutionAuditEntry[];
      }
    } catch {
      // Health is still useful when the audit endpoint cannot be read.
    }

    return NextResponse.json({
      available: true,
      gateway: {
        platform: health.platform,
        pinConfigured: Boolean(health.pinConfigured),
        actions: health.actions,
      },
      pinManagedByServer: serverPinManaged(),
      recentExecutions,
    });
  } catch {
    return NextResponse.json(
      {
        available: false,
        error:
          'Execution gateway is not reachable. Start gateway-server.ts on your desktop to enable real actions.',
        pinManagedByServer: serverPinManaged(),
      },
      { status: 503 },
    );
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
    recordHttpRequest('/api/execution', 'POST', status, (performance.now() - startedAt) / 1000);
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

  const payload = body as { action?: unknown; pin?: unknown };
  const validation = validateAgenticAction(payload.action);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error, code: 'invalid_action' }, { status: 400 });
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
      '/api/execute',
      { method: 'POST', headers, body: JSON.stringify({ action: validation.value }) },
      EXECUTION_TIMEOUT_MS,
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
