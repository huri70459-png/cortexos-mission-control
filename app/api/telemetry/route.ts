import { NextResponse } from 'next/server';

const GATEWAY_URL = process.env.LIBRARIAN_GATEWAY_URL ?? 'http://localhost:4319';
const GATEWAY_TIMEOUT_MS = 3000;

export const dynamic = 'force-dynamic';

export async function GET() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS);
  try {
    const response = await fetch(`${GATEWAY_URL}/api/metrics`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      return NextResponse.json(
        { source: 'mock', reason: `Gateway returned ${response.status}` },
        { status: 503 },
      );
    }
    const payload = await response.json();
    return NextResponse.json({ source: 'gateway', data: payload });
  } catch {
    return NextResponse.json(
      { source: 'mock', reason: 'Gateway unreachable' },
      { status: 503 },
    );
  } finally {
    clearTimeout(timer);
  }
}
