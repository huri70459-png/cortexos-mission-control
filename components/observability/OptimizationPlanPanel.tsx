'use client';

import {
  Bot,
  Cpu,
  FolderKanban,
  HardDrive,
  ListChecks,
  Rocket,
  Undo2,
  Zap,
} from 'lucide-react';
import type { OptimizationPlan, OptimizationPlanKind } from '@/lib/cortex-types';
import { useCortexStore } from '@/stores/cortexStore';

const KIND_META: Record<OptimizationPlanKind, { label: string; icon: typeof Cpu }> = {
  process: { label: 'Process', icon: Cpu },
  startup: { label: 'Startup', icon: Rocket },
  storage: { label: 'Storage', icon: HardDrive },
  desktop: { label: 'Desktop', icon: FolderKanban },
};

interface OptimizationPlanPanelProps {
  plan: OptimizationPlan;
}

export function OptimizationPlanPanel({ plan }: OptimizationPlanPanelProps) {
  const requestPlanReview = useCortexStore((s) => s.requestPlanReview);
  const undoLastChange = useCortexStore((s) => s.undoLastChange);
  const openCopilotContext = useCortexStore((s) => s.openCopilotContext);
  const lastChange = useCortexStore((s) => s.history[0]);

  const hasItems = plan.items.length > 0;
  const totals = [
    plan.totalRamGb > 0 ? `+${plan.totalRamGb} GB RAM` : null,
    plan.totalCpuPct > 0 ? `-${plan.totalCpuPct}% CPU` : null,
    plan.totalStorageGb > 0 ? `+${plan.totalStorageGb} GB disk` : null,
    plan.totalBootSec > 0 ? `-${plan.totalBootSec}s boot` : null,
  ].filter((label): label is string => label !== null);

  return (
    <section
      aria-label="Optimization Plan"
      data-testid="optimization-plan"
      className="rounded-2xl bg-surface/80 border border-white/[0.08] backdrop-blur-md p-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <ListChecks className="w-4 h-4 shrink-0 mt-0.5 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2 className="text-sm font-display font-semibold text-white">Optimization Plan</h2>
              {hasItems ? (
                <span
                  data-testid="plan-projected-gain"
                  className="text-xs font-mono tabular-nums font-semibold text-[var(--color-ok)]"
                >
                  Projected +{plan.projectedHealthGainPts} health pts → {plan.healthScoreProjected}/100
                </span>
              ) : (
                <span className="text-xs font-medium text-[var(--color-ok)]">
                  System at its best
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {hasItems
                ? `${plan.items.length} ranked actions simulated against current telemetry`
                : 'No recommended actions — every factor is in its healthy range.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => requestPlanReview(plan)}
            disabled={!hasItems}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:bg-accent-dim disabled:text-slate-200 disabled:cursor-default rounded-lg transition-colors whitespace-nowrap"
          >
            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
            {hasItems ? `Review & Apply (${plan.items.length})` : 'Nothing to Apply'}
          </button>
          {lastChange && (
            <button
              type="button"
              onClick={undoLastChange}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-lg transition-colors max-w-full"
            >
              <Undo2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">Undo: {lastChange.label}</span>
            </button>
          )}
        </div>
      </div>

      {hasItems && (
        <>
          {totals.length > 0 && (
            <dl className="mt-4 flex flex-wrap gap-2">
              {totals.map((label) => (
                <div
                  key={label}
                  className="rounded-lg bg-white/[0.04] border border-white/[0.07] px-2.5 py-1 text-xs font-mono tabular-nums text-slate-200"
                >
                  {label}
                </div>
              ))}
            </dl>
          )}

          <ol className="mt-4 space-y-2">
            {plan.items.slice(0, 6).map((item, index) => {
              const Icon = KIND_META[item.kind].icon;
              return (
                <li
                  key={item.id}
                  className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] px-3 py-2.5"
                >
                  <span className="font-mono tabular-nums text-xs text-slate-400 w-5 shrink-0">
                    #{index + 1}
                  </span>
                  <Icon className="w-3.5 h-3.5 shrink-0 text-accent" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-medium text-white truncate">{item.title}</span>
                      <span className="text-xs text-slate-500">{KIND_META[item.kind].label}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 truncate">{item.detail}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono tabular-nums text-white">
                      {item.estimatedGain}
                    </div>
                    <div className="text-xs font-mono tabular-nums text-[var(--color-ok)]">
                      +{item.healthGainPts} pts
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openCopilotContext('plan-item', item.id)}
                    aria-label={`Ask Copilot to explain: ${item.title}`}
                    title="Ask Cortex Copilot why this is recommended"
                    className="inline-flex items-center justify-center w-11 h-11 sm:w-8 sm:h-8 shrink-0 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.08] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Bot className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
            {plan.items.length > 6 && (
              <li className="text-xs text-slate-400 px-1">
                +{plan.items.length - 6} more actions included when applied
              </li>
            )}
          </ol>
        </>
      )}
    </section>
  );
}
