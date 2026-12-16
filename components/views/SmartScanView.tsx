'use client';

import { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  LayoutDashboard,
  MemoryStick,
  Rocket,
  ShieldCheck,
} from 'lucide-react';
import { HealthScoreGauge } from '@/components/ui/HealthScoreGauge';
import { useCortexStore } from '@/stores/cortexStore';
import { computeSmartScanSummary } from '@/lib/cortex-engine';
import type { CortexState, NavSection } from '@/lib/cortex-types';

interface SmartScanViewProps {
  state: CortexState;
  onNavigate: (section: NavSection) => void;
}

const TONE = {
  accent: 'text-accent bg-accent/10 border-accent/25',
  ok: 'text-ok bg-ok/10 border-ok/25',
  crit: 'text-crit bg-crit/10 border-crit/25',
  warn: 'text-warn bg-warn/10 border-warn/25',
} as const;

export function SmartScanView({ state, onNavigate }: SmartScanViewProps) {
  const optimizeAll = useCortexStore((s) => s.optimizeAll);
  const reduceMotion = useReducedMotion();
  const summary = useMemo(() => computeSmartScanSummary(state), [state]);
  const {
    healthScore,
    reclaimableRamGb,
    bootDelaySec,
    leakCount,
    issueCount,
    isHealthy,
  } = summary;

  const enter = reduceMotion
    ? {}
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 } };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-accent">Smart Scan</p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-text sm:text-3xl">
            {isHealthy ? 'All Systems Go' : `Cortex AI found ${issueCount} ${issueCount === 1 ? 'issue' : 'issues'}`}
          </h1>
          <p className="mt-2 max-w-xl text-base text-muted">
            {isHealthy
              ? 'Your system health is excellent. No immediate actions are required.'
              : 'Start with the biggest wins below, or open the full dashboard for raw telemetry.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('command-center')}
          className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-slate-200 transition-colors hover:border-accent/40 hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98]"
        >
          <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
          Full Dashboard
        </button>
      </header>

      <motion.section
        {...enter}
        transition={reduceMotion ? undefined : { duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        aria-label="System health summary"
        className="flex flex-col items-center gap-8 rounded-2xl border border-line bg-surface p-8 text-center shadow-panel sm:flex-row sm:p-10 sm:text-left"
      >
        <HealthScoreGauge score={healthScore} size={168} />
        <div className="space-y-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
              isHealthy ? TONE.ok : healthScore >= 55 ? TONE.warn : TONE.crit
            }`}
          >
            {isHealthy ? (
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {isHealthy ? 'Healthy' : healthScore >= 55 ? 'Needs attention' : 'At risk'}
          </span>
          <h2 className="font-display text-xl font-semibold text-text">
            {isHealthy ? 'Everything is running smoothly' : 'Optimization available'}
          </h2>
          <p className="max-w-md text-base text-muted">
            {isHealthy
              ? 'Cortex AI scanned memory, startup load and process stability — nothing needs your attention right now.'
              : 'Cortex AI analyzed your telemetry and ranked the fixes that reclaim the most resources first.'}
          </p>
        </div>
      </motion.section>

      {!isHealthy && (
        <section aria-label="Recommended actions" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <ActionCard
            icon={<MemoryStick className="h-5 w-5" aria-hidden="true" />}
            title="Free Memory"
            metric={`${reclaimableRamGb.toFixed(1)} GB`}
            subtitle="can be reclaimed from heavy background apps"
            color="accent"
            actionLabel="Free RAM"
            disabled={reclaimableRamGb < 0.1}
            reduceMotion={reduceMotion}
            delay={0.06}
            onClick={() => optimizeAll()}
          />
          <ActionCard
            icon={<Rocket className="h-5 w-5" aria-hidden="true" />}
            title="Speed Up Boot"
            metric={`-${bootDelaySec}s`}
            subtitle="by disabling heavy startup apps"
            color="ok"
            actionLabel="Review Startup"
            disabled={bootDelaySec < 1}
            reduceMotion={reduceMotion}
            delay={0.12}
            onClick={() => onNavigate('startup-rules')}
          />
          <ActionCard
            icon={<AlertTriangle className="h-5 w-5" aria-hidden="true" />}
            title="Investigate Leaks"
            metric={`${leakCount} Active`}
            subtitle="processes showing abnormal memory growth"
            color="crit"
            actionLabel="View Processes"
            disabled={leakCount === 0}
            reduceMotion={reduceMotion}
            delay={0.18}
            onClick={() => onNavigate('processes')}
          />
        </section>
      )}
    </div>
  );
}

interface ActionCardProps {
  icon: React.ReactNode;
  title: string;
  metric: string;
  subtitle: string;
  color: keyof typeof TONE;
  actionLabel: string;
  disabled: boolean;
  reduceMotion: boolean | null;
  delay: number;
  onClick: () => void;
}

function ActionCard({
  icon,
  title,
  metric,
  subtitle,
  color,
  actionLabel,
  disabled,
  reduceMotion,
  delay,
  onClick,
}: ActionCardProps) {
  return (
    <motion.article
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={reduceMotion ? undefined : { duration: 0.28, delay, ease: [0.16, 1, 0.3, 1] }}
      className="flex h-full flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-panel"
    >
      <div className="space-y-4">
        <div
          className={`flex h-10 w-10 items-center justify-center rounded-xl border ${TONE[color]}`}
        >
          {icon}
        </div>
        <div>
          <h3 className="text-sm font-medium text-slate-300">{title}</h3>
          <p className="mt-1 font-mono text-2xl font-bold tracking-tight text-text">{metric}</p>
          <p className="mt-1 text-xs text-muted">{subtitle}</p>
        </div>
      </div>

      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={`mt-6 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.98] ${
          disabled
            ? 'cursor-not-allowed bg-surface-2 text-slate-500'
            : 'bg-accent-strong text-white hover:bg-accent-hover'
        }`}
      >
        {disabled ? (
          <>
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            All Clear
          </>
        ) : (
          <>
            {actionLabel}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </>
        )}
      </button>
    </motion.article>
  );
}
