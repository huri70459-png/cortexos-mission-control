'use client';

import { useState } from 'react';
import type { AgenticAction, ExecutionResult } from '@/lib/execution-types';
import { useCortexStore } from '@/stores/cortexStore';

export interface ExecuteOutcome {
  ok: boolean;
  result?: ExecutionResult;
  error?: string;
  code?: string;
}

export function useAgenticExecution() {
  const addToast = useCortexStore((state) => state.addToast);
  const [loading, setLoading] = useState(false);

  const executeAction = async (
    action: AgenticAction,
    pin?: string,
  ): Promise<ExecuteOutcome> => {
    setLoading(true);
    try {
      const res = await fetch('/api/execution', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...(pin ? { pin } : {}) }),
      });
      let data: (Partial<ExecutionResult> & { error?: string; code?: string }) | null = null;
      try {
        data = (await res.json()) as Partial<ExecutionResult> & { error?: string; code?: string };
      } catch {
        data = null;
      }

      if (!res.ok) {
        const code = data?.code;
        const error = data?.error || `Execution request failed (HTTP ${res.status}).`;
        if (code !== 'pin_required' && code !== 'invalid_pin') {
          addToast(error, 'error');
        }
        return { ok: false, error, code };
      }

      const result = data as ExecutionResult;
      if (result.success) {
        addToast(
          `${action.type.replaceAll('_', ' ')} completed on ${action.target}`,
          'success',
        );
      } else {
        addToast(result.output || 'The action ran but did not complete cleanly.', 'error');
      }
      return { ok: result.success, result };
    } catch (err) {
      const error =
        err instanceof Error
          ? err.message
          : 'Network error communicating with the execution bridge.';
      addToast(error, 'error');
      return { ok: false, error, code: 'network_error' };
    } finally {
      setLoading(false);
    }
  };

  return { executeAction, loading };
}
