import { NextResponse } from 'next/server';
import { renderMetrics } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

export async function GET() {
  return new NextResponse(renderMetrics(), {
    headers: {
      'Content-Type': 'text/plain; version=0.0.4; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
