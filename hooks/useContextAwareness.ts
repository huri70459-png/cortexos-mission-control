'use client';

import { useEffect, useRef } from 'react';
import { inferGoalMode } from '@/lib/cortex-engine';
import { useCortexStore } from '@/stores/cortexStore';

/** Watches the gateway's foreground app and auto-switches Goal Mode when context-aware mode is on. */
export function useContextAwareness() {
  const activeForegroundApp = useCortexStore((s) => s.activeForegroundApp);
  const lastAppliedApp = useRef<string | null>(null);

  useEffect(() => {
    if (!activeForegroundApp) return;
    if (lastAppliedApp.current === activeForegroundApp) return;
    const state = useCortexStore.getState();
    if (!state.contextAwareMode) {
      lastAppliedApp.current = activeForegroundApp;
      return;
    }
    const inferred = inferGoalMode(activeForegroundApp);
    if (inferred && inferred !== state.cortex.activeGoal) {
      state.applyGoal(inferred, { source: 'auto' });
    }
    lastAppliedApp.current = activeForegroundApp;
  }, [activeForegroundApp]);
}
