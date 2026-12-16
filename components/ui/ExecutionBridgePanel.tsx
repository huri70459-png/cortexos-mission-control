'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  EXECUTION_POLICY,
  PROCESS_PRIORITIES,
  type AgenticAction,
  type AgenticActionType,
  type ExecutionActionPolicy,
  type ExecutionAuditEntry,
  type ExecutionGatewayHealth,
} from '@/lib/execution-types';
import type { ProcessEntry } from '@/lib/cortex-types';
import { useAgenticExecution } from '@/hooks/useAgenticExecution';

interface ExecutionBridgeStatus {
  available: boolean;
  error?: string;
  pinManagedByServer?: boolean;
  gateway?: Pick<ExecutionGatewayHealth, 'platform' | 'pinConfigured' | 'actions'>;
  recentExecutions?: ExecutionAuditEntry[];
}

interface ExecutionBridgePanelProps {
  processes: ProcessEntry[];
  focusExecutable?: string;
}

interface OutcomeState {
  ok: boolean;
  message: string;
}

function createActionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ui-${crypto.randomUUID()}`;
  }
  return `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function actionSummary(action: AgenticAction): string {
  const policy = EXECUTION_POLICY[action.type];
  if (action.type === 'clean_path') return `Clean user temp files (${action.target})`;
  if (action.type === 'empty_recycle_bin') return 'Empty the Recycle Bin';
  if (action.type === 'set_process_priority') {
    return `${policy.label}: ${action.target} → ${(action.priority ?? 'below_normal').replace('_', ' ')}`;
  }
  return `${policy.label}: ${action.target}`;
}

export function ExecutionBridgePanel({
  processes,
  focusExecutable,
}: ExecutionBridgePanelProps) {
  const { executeAction, loading } = useAgenticExecution();
  const [status, setStatus] = useState<ExecutionBridgeStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const [targetChoice, setTargetChoice] = useState<string | null>(null);
  const [priority, setPriority] = useState<(typeof PROCESS_PRIORITIES)[number]>('below_normal');
  const [reason, setReason] = useState('');
  const [pin, setPin] = useState('');
  const [pendingAction, setPendingAction] = useState<AgenticAction | null>(null);
  const [outcome, setOutcome] = useState<OutcomeState | null>(null);

  const fetchStatus = useCallback(async (): Promise<ExecutionBridgeStatus> => {
    try {
      const res = await fetch('/api/execution', { cache: 'no-store' });
      return (await res.json()) as ExecutionBridgeStatus;
    } catch {
      return {
        available: false,
        error: 'Could not reach the execution bridge route. Check that the app server is running.',
      };
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchStatus().then((data) => {
      if (cancelled) return;
      setStatus(data);
      setChecking(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchStatus]);

  const refresh = async () => {
    setChecking(true);
    const data = await fetchStatus();
    setStatus(data);
    setChecking(false);
  };

  const executableOptions = useMemo(
    () => Array.from(new Set(processes.map((proc) => proc.executable))).slice(0, 24),
    [processes],
  );
  const focused = focusExecutable && executableOptions.includes(focusExecutable)
    ? focusExecutable
    : undefined;
  const target = targetChoice ?? focused ?? executableOptions[0] ?? 'chrome.exe';

  const gateway = status?.gateway;
  const live = status?.available === true && Boolean(gateway);
  const isWindows = gateway?.platform === 'win32';
  const pinReady = Boolean(status?.pinManagedByServer || gateway?.pinConfigured);
  const needsManualPin = live && !status?.pinManagedByServer;
  const actionsEnabled = live && isWindows;

  const beginAction = (type: AgenticActionType) => {
    const policy = EXECUTION_POLICY[type];
    const action: AgenticAction = {
      id: createActionId(),
      type,
      target:
        type === 'clean_path'
          ? 'user-temp'
          : type === 'empty_recycle_bin'
            ? 'recycle-bin'
            : target,
      reason:
        reason.trim() ||
        `Operator requested ${policy.label.toLowerCase()} for ${
          type === 'clean_path' ? 'the user temp directory' : type === 'empty_recycle_bin' ? 'the Recycle Bin' : target
        } from Processes.`,
      confidence: 100,
      ...(type === 'set_process_priority' ? { priority } : {}),
    };
    setOutcome(null);
    setPendingAction(action);
  };

  const confirmAction = async () => {
    if (!pendingAction) return;
    const policy = EXECUTION_POLICY[pendingAction.type];
    if (policy.requiresPin && !pinReady) {
      setOutcome({
        ok: false,
        message: 'Protected actions are locked. Set GATEWAY_PIN on the gateway before retrying.',
      });
      return;
    }
    if (policy.requiresPin && needsManualPin && !pin.trim()) {
      setOutcome({ ok: false, message: 'Enter the execution PIN to run this protected action.' });
      return;
    }
    setOutcome(null);
    const result = await executeAction(pendingAction, pin.trim() || undefined);
    if (result.ok && result.result) {
      setOutcome({
        ok: true,
        message: `${result.result.output || 'Action completed.'} (${result.result.durationMs} ms)`,
      });
      setPendingAction(null);
      setPin('');
      void refresh();
      return;
    }
    setOutcome({
      ok: false,
      message: result.error || result.result?.output || 'Execution failed.',
    });
    if (result.code === 'invalid_pin') setPin('');
  };

  const runnable = (policy: ExecutionActionPolicy): boolean => {
    if (!actionsEnabled) return false;
    if (policy.requiresPin && !pinReady) return false;
    return true;
  };

  const buttonDisabledReason = (policy: ExecutionActionPolicy): string | undefined => {
    if (!live) return 'Execution gateway is offline.';
    if (!isWindows) return 'Real actions are enabled on Windows hosts.';
    if (policy.requiresPin && !pinReady) return 'Set GATEWAY_PIN on the gateway to unlock this action.';
    return undefined;
  };

  const recent = status?.recentExecutions?.slice(0, 6) ?? [];

  return (
    <section
      aria-labelledby="execution-bridge-title"
      className="rounded-2xl bg-surface/75 border border-white/[0.08] p-5 space-y-4"
    >
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-lg bg-accent-strong/15 border border-accent/30 shrink-0">
            <Terminal className="w-4 h-4 text-accent" aria-hidden="true" />
          </div>
          <div>
            <h3 id="execution-bridge-title" className="text-sm font-display font-semibold text-white">
              Execution Bridge
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
              Run operator-confirmed actions on your desktop through the local gateway. Actions are
              allowlisted, PIN-gated when destructive, and appended to an audit log.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              checking
                ? 'border-white/10 bg-white/[0.04] text-slate-300'
                : live
                  ? 'border-ok/30 bg-ok/10 text-ok'
                  : 'border-warn/30 bg-warn/10 text-warn'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                checking ? 'bg-slate-400' : live ? 'bg-ok' : 'bg-warn'
              }`}
              aria-hidden="true"
            />
            {checking ? 'Checking gateway' : live ? `Connected · ${gateway?.platform}` : 'Gateway offline'}
          </span>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={checking}
            aria-label="Refresh execution gateway status and audit log"
            className="inline-flex items-center justify-center min-w-11 min-h-11 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin motion-reduce:animate-none' : ''}`} aria-hidden="true" />
          </button>
        </div>
      </div>

      {!checking && !live && (
        <div className="rounded-xl border border-warn/25 bg-warn/[0.06] px-4 py-3 text-xs text-slate-300 space-y-1.5" role="status">
          <p className="text-warn font-medium">Real desktop actions are paused.</p>
          <p>{status?.error || 'The local execution gateway is not running.'}</p>
          <p className="text-slate-400">
            Start it on the desktop with{' '}
            <code className="font-mono text-slate-200">
              GATEWAY_PIN=&lt;at least 8 characters&gt; bun run gateway-server.ts
            </code>
            , then refresh. Simulated fixes above still work without it.
          </p>
        </div>
      )}

      {!checking && live && !isWindows && (
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-2.5 text-xs text-slate-300" role="status">
          Gateway is connected on {gateway?.platform}. Real process, startup and shell actions are enabled on Windows hosts.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Process target
              </span>
              <select
                value={target}
                onChange={(event) => {
                  setTargetChoice(event.target.value);
                  setPendingAction(null);
                }}
                className="w-full min-h-11 px-3 text-sm bg-bg/90 border border-white/10 rounded-lg text-white focus:outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              >
                {executableOptions.length === 0 && <option value="chrome.exe">chrome.exe</option>}
                {executableOptions.map((executable) => (
                  <option key={executable} value={executable}>
                    {executable}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Priority for lower-priority action
              </span>
              <select
                value={priority}
                onChange={(event) =>
                  setPriority(event.target.value as (typeof PROCESS_PRIORITIES)[number])
                }
                className="w-full min-h-11 px-3 text-sm bg-bg/90 border border-white/10 rounded-lg text-white focus:outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              >
                {PROCESS_PRIORITIES.map((value) => (
                  <option key={value} value={value}>
                    {value.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Audit reason (optional)
            </span>
            <input
              type="text"
              value={reason}
              onChange={(event) => setReason(event.target.value.slice(0, 240))}
              placeholder="Why this action is being taken"
              className="w-full min-h-11 px-3 text-sm bg-bg/90 border border-white/10 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
            />
          </label>

          {needsManualPin && (
            <label className="block space-y-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 inline-flex items-center gap-1.5">
                <LockKeyhole className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                Execution PIN {pinReady ? '(protected actions)' : '(not set on gateway)'}
              </span>
              <input
                type="password"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                autoComplete="off"
                placeholder={pinReady ? 'Enter the gateway PIN to authorize protected actions' : 'Set GATEWAY_PIN when starting the gateway'}
                className="w-full min-h-11 px-3 text-sm bg-bg/90 border border-white/10 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent"
              />
            </label>
          )}
          {live && status?.pinManagedByServer && (
            <p className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
              <LockKeyhole className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
              Protected actions are authorized with the PIN from the server environment.
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {(
              [
                { type: 'set_process_priority', label: `Lower ${target}`, icon: ShieldAlert },
                { type: 'kill_process', label: `End ${target}`, icon: XCircle },
                { type: 'clean_path', label: 'Clean user temp', icon: Terminal },
                { type: 'empty_recycle_bin', label: 'Empty Recycle Bin', icon: AlertTriangle },
              ] as const
            ).map((item) => {
              const policy = EXECUTION_POLICY[item.type];
              const Icon = item.icon;
              const disabled = !runnable(policy) || loading;
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => beginAction(item.type)}
                  disabled={disabled}
                  title={buttonDisabledReason(policy)}
                  className={`inline-flex items-center gap-2 min-h-11 px-3.5 text-xs font-medium rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-45 disabled:cursor-not-allowed ${
                    policy.risk === 'destructive'
                      ? 'border-crit/30 bg-crit/10 text-crit hover:bg-crit/15'
                      : policy.risk === 'elevated'
                        ? 'border-warn/30 bg-warn/10 text-warn hover:bg-warn/15'
                        : 'border-accent/30 bg-accent-strong/15 text-accent hover:bg-accent-strong/25'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {pendingAction && (
            <div
              role="group"
              aria-label="Confirm execution"
              className="rounded-xl border border-accent/30 bg-accent-strong/[0.08] p-3.5 space-y-2.5"
            >
              <div className="flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">{actionSummary(pendingAction)}</p>
                  <p className="text-xs text-slate-300 mt-0.5">
                    {EXECUTION_POLICY[pendingAction.type].description}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1 break-words">
                    Reason: {pendingAction.reason}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void confirmAction()}
                  disabled={loading}
                  className="inline-flex items-center justify-center gap-2 min-h-11 px-4 text-xs font-medium rounded-lg bg-accent-strong hover:bg-accent-hover text-white transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {loading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {loading ? 'Running on desktop…' : 'Confirm & run'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPendingAction(null);
                    setOutcome(null);
                  }}
                  disabled={loading}
                  className="inline-flex items-center justify-center min-h-11 px-4 text-xs font-medium rounded-lg border border-white/10 text-slate-300 hover:text-white hover:bg-white/[0.06] transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {outcome && (
            <div
              role={outcome.ok ? 'status' : 'alert'}
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-3 text-xs ${
                outcome.ok
                  ? 'border-ok/25 bg-ok/[0.08] text-ok'
                  : 'border-crit/25 bg-crit/[0.08] text-crit'
              }`}
            >
              {outcome.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span className="break-words">{outcome.message}</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-bg/50 p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h4 className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Recent executions
            </h4>
            <span className="text-[11px] text-slate-500 tabular-nums">{recent.length} shown</span>
          </div>
          {recent.length === 0 ? (
            <p className="text-xs text-slate-400 py-3">
              No real actions have been executed yet. Confirmed actions appear here from the gateway
              audit log, newest first.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {recent.map((entry) => (
                <li key={entry.id || `${entry.timestamp}-${entry.actionId}`} className="text-xs">
                  <div className="flex items-start gap-2">
                    {entry.success ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-ok shrink-0 mt-0.5" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-crit shrink-0 mt-0.5" aria-hidden="true" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-200 font-medium break-words">
                        {entry.type.replaceAll('_', ' ')} · {entry.target}
                      </p>
                      <p className="text-slate-400 break-words line-clamp-2">{entry.output}</p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {new Date(entry.timestamp).toLocaleString()} · {entry.durationMs} ms
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
