'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Bot, CheckCircle2, Loader2, Send, X, Zap } from 'lucide-react';
import type {
  CopilotActionSuggestion,
  CopilotAnalysisResponse,
  CortexState,
} from '@/lib/cortex-types';
import {
  computeDiskPct,
  computeHealthBreakdown,
  computeRamForecast,
  computeRamPct,
} from '@/lib/cortex-engine';
import { useCortexStore } from '@/stores/cortexStore';

interface CopilotViewProps {
  state: CortexState;
  onExecuteSuggestion: (suggestion: CopilotActionSuggestion) => void;
}

interface ChatTurn {
  id: string;
  question: string;
  analysis?: CopilotAnalysisResponse;
  error?: string;
  executedIds: string[];
}

interface ProviderStatus {
  provider: string;
  label: string;
  model: string;
  configured: boolean;
  missingEnv?: string;
  error?: string;
}

const SUGGESTED_PROMPTS = [
  'Why is my PC slow?',
  'Free 5GB disk space',
  'Organize my desktop',
  'Check memory leaks and startup bloat',
];

export function CopilotView({ state, onExecuteSuggestion }: CopilotViewProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/copilot', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ProviderStatus | null) => {
        if (!cancelled && data) setProviderStatus(data);
      })
      .catch(() => {
        // The status line is optional; Copilot errors still surface in the conversation feed.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pendingContext = useCortexStore((s) => s.pendingCopilotContext);
  const clearCopilotContext = useCortexStore((s) => s.clearCopilotContext);
  const copilotFocusNonce = useCortexStore((s) => s.copilotFocusNonce);

  // Pre-fill the prompt when a process, incident, or plan item was selected elsewhere.
  useEffect(() => {
    if (pendingContext) setInput(pendingContext.prompt);
  }, [pendingContext]);

  // Focus the input on Ctrl/Cmd+K or after opening a contextual prompt.
  useEffect(() => {
    if (copilotFocusNonce === 0) return;
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [copilotFocusNonce]);

  const submitQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || loading) return;

    const turnId = `turn-${Date.now()}`;
    const context = pendingContext;
    setInput('');
    clearCopilotContext();
    setLoading(true);

    const health = computeHealthBreakdown(state);
    const ramForecast = computeRamForecast(state);
    const snapshot = {
      activeGoal: state.activeGoal,
      ramForecast: ramForecast.forecastText,
      healthScore: health.score,
      metrics: {
        cpuPct: state.metrics.cpuPct,
        ramPct: computeRamPct(state.metrics),
        ramUsedGb: state.metrics.ramUsedGb,
        ramTotalGb: state.metrics.ramTotalGb,
        gpuPct: state.metrics.gpuPct,
        diskPct: computeDiskPct(state.metrics),
        diskUsedGb: state.metrics.diskUsedGb,
        diskTotalGb: state.metrics.diskTotalGb,
      },
      processes: state.processes.map((p) => ({
        id: p.id,
        name: p.name,
        ramGb: p.ramGb,
        cpuPct: p.cpuPct,
        impact: p.impact,
        isLeakSuspected: p.isLeakSuspected,
        aiCause: p.aiCause,
        optimized: p.optimized,
      })),
      startupApps: state.startupApps.map((s) => ({
        id: s.id,
        name: s.name,
        enabled: s.enabled,
        bootDelaySec: s.bootDelaySec,
        impact: s.impact,
      })),
      desktopOrganized: state.desktopOrganized,
      reclaimableStorageGb: state.cleanupCandidates
        .filter((c) => !c.cleaned)
        .reduce((sum, c) => sum + c.sizeGb, 0),
    };

    try {
      const res = await fetch('/api/copilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          snapshot,
          context: context
            ? { kind: context.kind, targetId: context.targetId, label: context.label }
            : undefined,
        }),
      });

      const data = (await res.json()) as {
        analysis?: CopilotAnalysisResponse;
        error?: string;
      };

      if (!res.ok || !data.analysis) {
        setTurns((prev) => [
          ...prev,
          {
            id: turnId,
            question: trimmed,
            error: data.error || 'Unable to reach Cortex Copilot API.',
            executedIds: [],
          },
        ]);
      } else {
        setTurns((prev) => [
          ...prev,
          {
            id: turnId,
            question: trimmed,
            analysis: data.analysis,
            executedIds: [],
          },
        ]);
      }
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: turnId,
          question: trimmed,
          error:
            err instanceof Error
              ? err.message
              : 'Network error communicating with Cortex Copilot.',
          executedIds: [],
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleActionClick = (turnId: string, suggestion: CopilotActionSuggestion) => {
    onExecuteSuggestion(suggestion);
    setTurns((prev) =>
      prev.map((t) =>
        t.id === turnId
          ? { ...t, executedIds: [...t.executedIds, suggestion.id] }
          : t,
      ),
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-surface/80 border border-white/[0.08] p-5 sm:p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-accent-strong/15 border border-accent/30 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5 text-accent" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-display font-semibold text-white">
              Cortex AI Copilot
            </h2>
            <p className="text-xs text-slate-400">
              Ask root-cause questions or issue natural-language desktop commands backed by
              live telemetry
            </p>
            {providerStatus && (
              <p className="text-[11px] text-slate-400 mt-1">
                {providerStatus.configured ? (
                  <>
                    Model route:{' '}
                    <span className="font-mono text-accent">{providerStatus.model}</span> via{' '}
                    {providerStatus.label}
                  </>
                ) : (
                  <span className="text-warn">
                    {providerStatus.error
                      ? providerStatus.error
                      : `Model route not configured: set ${providerStatus.missingEnv ?? 'the provider API key'} for ${providerStatus.label}.`}
                  </span>
                )}
              </p>
            )}
          </div>
        </div>

        {pendingContext && (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-accent/30 bg-accent-strong/10 px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium uppercase tracking-wider text-accent">
                Context attached · {pendingContext.kind.replace('-', ' ')}
              </div>
              <div className="text-sm font-medium text-white truncate">
                {pendingContext.label}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (input === pendingContext.prompt) setInput('');
                clearCopilotContext();
              }}
              aria-label="Remove attached context"
              className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(input);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Cortex: Why is my PC slow?"
            aria-label="Ask Cortex AI Copilot"
            className="flex-1 px-4 py-2.5 text-sm bg-bg/90 border border-white/10 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-accent"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:opacity-50 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Send className="w-4 h-4" aria-hidden="true" />
            )}
            Analyze
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {SUGGESTED_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={loading}
              onClick={() => submitQuestion(prompt)}
              className="px-3 py-1.5 text-xs text-slate-300 bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.07] rounded-lg transition-colors whitespace-nowrap"
            >
              {prompt}
            </button>
          ))}
        </div>
      </section>

      {/* Conversation / Analysis Feed */}
      {turns.length === 0 && !loading && (
        <section className="rounded-2xl bg-surface/60 border border-white/[0.08] p-8 text-center space-y-2">
          <p className="text-sm font-medium text-white">
            Ready to inspect your live desktop state
          </p>
          <p className="text-xs text-slate-400 max-w-lg mx-auto">
            Cortex Copilot reads your current CPU, memory leaks, startup overhead, and disk
            footprint to produce structured root-cause analysis and one-click fixes.
          </p>
        </section>
      )}

      {loading && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-surface/75 border border-white/[0.08] p-6 flex items-center gap-3 text-sm text-slate-300"
        >
          <Loader2 className="w-4 h-4 text-accent animate-spin" aria-hidden="true" />
          Building telemetry context and running root-cause inference...
        </div>
      )}

      <div className="space-y-4">
        {[...turns].reverse().map((turn) => (
          <article
            key={turn.id}
            className="rounded-2xl bg-surface/80 border border-white/[0.08] p-5 sm:p-6 space-y-4"
          >
            <div className="pb-3 border-b border-white/[0.07]">
              <div className="text-xs text-slate-400">Operator Prompt</div>
              <h3 className="text-base font-display font-semibold text-white mt-0.5">
                {turn.question}
              </h3>
            </div>

            {turn.error && (
              <div
                role="alert"
                className="flex items-start gap-3 p-4 rounded-xl bg-crit/10 border border-crit/30 text-sm text-red-200"
              >
                <AlertCircle className="w-4 h-4 text-crit mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <div className="font-medium text-white">Copilot Request Error</div>
                  <p className="text-xs text-red-200/90 mt-1">{turn.error}</p>
                </div>
              </div>
            )}

            {turn.analysis && (
              <div className="space-y-5">
                <p className="text-sm text-slate-200 leading-relaxed">
                  {turn.analysis.summary}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 py-3 border-y border-white/[0.07]">
                  <div>
                    <div className="text-xs text-slate-400">Primary Issue</div>
                    <div className="text-sm font-semibold text-white mt-0.5">
                      {turn.analysis.primaryCause}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Secondary Issue</div>
                    <div className="text-sm font-medium text-slate-200 mt-0.5">
                      {turn.analysis.secondaryCause}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Confidence</div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-accent mt-0.5">
                      {turn.analysis.confidencePct}%
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">Potential Gain</div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-ok mt-0.5">
                      {turn.analysis.potentialImprovement}
                    </div>
                  </div>
                </div>

                {turn.analysis.findings.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-slate-400">
                      Telemetry Findings
                    </div>
                    <div className="divide-y divide-white/[0.06]">
                      {turn.analysis.findings.map((f, idx) => (
                        <div
                          key={`${f.component}-${idx}`}
                          className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="font-medium text-white">{f.component}</div>
                          <div className="text-slate-400 flex-1 sm:text-center">{f.detail}</div>
                          <div className="font-mono tabular-nums text-slate-200 shrink-0">
                            {f.usage}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {turn.analysis.suggestedActions.length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    <div className="text-xs font-medium text-slate-400">
                      Executable Actions
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {turn.analysis.suggestedActions.map((act) => {
                        const done = turn.executedIds.includes(act.id);
                        return (
                          <div
                            key={act.id}
                            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.08] flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-white truncate">
                                {act.label}
                              </div>
                              <div className="text-xs text-slate-400 truncate">
                                {act.description}
                              </div>
                              <div className="text-xs font-mono text-ok mt-1">
                                {act.estimatedGain}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={done}
                              onClick={() => handleActionClick(turn.id, act)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:bg-ok/20 disabled:text-ok rounded-lg transition-colors whitespace-nowrap shrink-0"
                            >
                              {done ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  Executed
                                </>
                              ) : (
                                <>
                                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                                  Execute
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
