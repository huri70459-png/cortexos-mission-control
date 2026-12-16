'use client';

import { useEffect, useRef } from 'react';
import { mapGatewaySnapshot } from '@/lib/telemetry-bridge';
import { useCortexStore } from '@/stores/cortexStore';

const POLL_INTERVAL_MS = 2000;

export function useRealTelemetry() {
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;

    const poll = async () => {
      if (inFlight.current) return;
      const state = useCortexStore.getState();
      if (!state.streaming) return;
      inFlight.current = true;
      try {
        const response = await fetch('/api/telemetry', { cache: 'no-store' });
        const payload = (await response.json()) as { source?: string; data?: unknown };
        if (cancelled) return;
        if (response.ok && payload.source === 'gateway') {
          const snapshot = mapGatewaySnapshot(payload.data);
          useCortexStore
            .getState()
            .ingestGatewayMetrics(snapshot.metrics, snapshot.processes, snapshot.foregroundApp);
        } else {
          useCortexStore.getState().tickTelemetry();
        }
      } catch {
        if (!cancelled) useCortexStore.getState().tickTelemetry();
      } finally {
        inFlight.current = false;
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);
}
