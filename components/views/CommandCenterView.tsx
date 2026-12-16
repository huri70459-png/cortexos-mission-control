'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ArrowUpRight,
  Brain,
  Cpu,
  Download,
  HardDrive,
  History,
  MemoryStick,
  Monitor,
  Network,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { HealthScoreGauge } from '@/components/ui/HealthScoreGauge';
import type {
  CortexState,
  GoalMode,
  NavSection,
  RootCauseRecommendedAction,
} from '@/lib/cortex-types';
import {
  computeCommandInsightSummary,
  computeDigitalTwinStatus,
  computeDiskPct,
  computeHealthBreakdown,
  computeOptimizationPlan,
  computePredictedDiskDays,
  computeRamForecast,
  computeRamPct,
  computeReclaimableStorageGb,
  computeRootCauseInsightReport,
  computeWhatChangedSummary,
  findIncidentFrameIndex,
} from '@/lib/cortex-engine';
import { useCortexStore } from '@/stores/cortexStore';
import { downloadDiagnosticReport } from '@/lib/diagnostic-report';
import { MiniSparkline } from '@/components/TelemetryChart';
import { DvrTimelinePlayer } from '@/components/DvrTimelinePlayer';
import { OptimizationPlanPanel } from '@/components/observability/OptimizationPlanPanel';
import { WhatChangedPanel } from '@/components/observability/WhatChangedPanel';
import { DigitalTwinStatusWidget } from '@/components/observability/DigitalTwinStatusWidget';
import { IncidentCenterPanel } from '@/components/observability/IncidentCenterPanel';
import { ForecastPanel } from '@/components/observability/ForecastPanel';
import { AiRootCausePanel } from '@/components/observability/AiRootCausePanel';

const GOAL_MODES: GoalMode[] = [
  'Balanced',
  'Gaming Mode',
  'Maximize Battery',
  'Deep Focus',
];

interface CommandCenterViewProps {
  state: CortexState;
  streaming: boolean;
  onOptimizeAll: () => void;
  onOptimizeProcess: (processId: string) => void;
  onCleanStorage: () => void;
  onResolveIncident: (incidentId: string) => void;
  onChangeGoal: (goal: GoalMode) => void;
  onNavigate: (section: NavSection) => void;
}

export function CommandCenterView({
  state,
  streaming,
  onOptimizeAll,
  onOptimizeProcess,
  onCleanStorage,
  onResolveIncident,
  onChangeGoal,
  onNavigate,
}: CommandCenterViewProps) {
  const setDvrFrame = useCortexStore((s) => s.setDvrFrame);
  const contextAwareMode = useCortexStore((s) => s.contextAwareMode);
  const activeForegroundApp = useCortexStore((s) => s.activeForegroundApp);
  const toggleContextAwareMode = useCortexStore((s) => s.toggleContextAwareMode);
  const [rootCauseOpen, setRootCauseOpen] = useState(false);

  useEffect(() => {
    const closeDrawer = () => setRootCauseOpen(false);
    window.addEventListener('cortex:close-modals', closeDrawer);
    return () => window.removeEventListener('cortex:close-modals', closeDrawer);
  }, []);

  const health = computeHealthBreakdown(state);
  const optimizationPlan = computeOptimizationPlan(state);
  const ramPct = computeRamPct(state.metrics);
  const diskPct = computeDiskPct(state.metrics);
  const reclaimableGb = computeReclaimableStorageGb(state);
  const insight = computeCommandInsightSummary(state);
  const ramForecast = computeRamForecast(state);
  const diskForecast = computePredictedDiskDays(state);
  const whatChanged = computeWhatChangedSummary(state);
  const rootCauseReport = computeRootCauseInsightReport(state);
  const twinStatus = computeDigitalTwinStatus(state, streaming);

  const reduceMotion = useReducedMotion();
  const highImpactProcs = state.processes.filter(
    (p) => !p.optimized && (p.impact === 'High' || p.isLeakSuspected),
  );
  const potentialRamGain = highImpactProcs
    .reduce((sum, p) => sum + p.estimatedSavingsGb, 0)
    .toFixed(1);

  const recent1m = state.timeSeries['1m'];

  const handleJumpToFrame = (frameIndex: number) => {
    setDvrFrame(frameIndex);
    if (typeof document !== 'undefined') {
      document
        .getElementById('command-center-dvr')
        ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleJumpToIncident = (incidentCode: string) => {
    const idx = findIncidentFrameIndex(state, incidentCode);
    handleJumpToFrame(idx);
  };

  const handleExecuteRecommendedAction = (action: RootCauseRecommendedAction) => {
    if (action.actionType === 'optimize_process' && action.targetId) {
      onOptimizeProcess(action.targetId);
    } else if (action.actionType === 'clean_storage') {
      onCleanStorage();
    } else {
      onOptimizeAll();
    }
  };

  const metricCards = [
    {
      id: 'cpu',
      label: 'CPU Load',
      value: `${state.metrics.cpuPct}`,
      unit: '%',
      meta: `${state.metrics.cpuFreqGhz} GHz · ${state.metrics.cpuTempC}°C`,
      icon: Cpu,
      color: 'var(--color-series-1)',
      spark: recent1m.map((p) => p.cpu),
      target: 'performance' as NavSection,
    },
    {
      id: 'ram',
      label: 'Memory',
      value: `${ramPct}`,
      unit: '%',
      meta: `${state.metrics.ramUsedGb} / ${state.metrics.ramTotalGb} GB`,
      icon: MemoryStick,
      color: ramPct > 75 ? 'var(--color-warn)' : 'var(--color-series-2)',
      spark: recent1m.map((p) => p.ram),
      target: 'processes' as NavSection,
    },
    {
      id: 'gpu',
      label: 'GPU Engine',
      value: `${state.metrics.gpuPct}`,
      unit: '%',
      meta: `${state.metrics.gpuVramUsedGb} GB VRAM · ${state.metrics.gpuTempC}°C`,
      icon: Monitor,
      color: 'var(--color-series-4)',
      spark: recent1m.map((p) => p.gpu),
      target: 'performance' as NavSection,
    },
    {
      id: 'disk',
      label: 'Disk C:',
      value: `${diskPct}`,
      unit: '%',
      meta: `${state.metrics.diskUsedGb} / ${state.metrics.diskTotalGb} GB`,
      icon: HardDrive,
      color: diskPct > 80 ? 'var(--color-warn)' : 'var(--color-series-4)',
      spark: recent1m.map((p) => p.disk),
      target: 'storage' as NavSection,
    },
    {
      id: 'net',
      label: 'Network',
      value: `${state.metrics.networkDownMbps}`,
      unit: ' Mbps',
      meta: `Up ${state.metrics.networkUpMbps} Mbps · Low jitter`,
      icon: Network,
      color: 'var(--color-series-3)',
      spark: recent1m.map((p) => Math.min(100, Math.round(p.networkMbps / 2))),
      target: 'performance' as NavSection,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Top AI Insight Bar */}
      <section
        aria-label="AI Insight Bar"
        data-testid="ai-insight-bar"
        className={`rounded-2xl border backdrop-blur-md px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          insight.isDegraded
            ? 'bg-warn/10 border-warn/35'
            : 'bg-surface/85 border-[var(--color-ok)]/30'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <Sparkles
            className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${
              insight.isDegraded ? 'text-warn' : 'text-[var(--color-ok)]'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <span
                className={`font-mono text-xs font-semibold tracking-wide uppercase ${
                  insight.isDegraded ? 'text-warn' : 'text-[var(--color-ok)]'
                }`}
              >
                {insight.isDegraded ? 'AI Detected' : 'AI Nominal'}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              {insight.isDegraded ? (
                <>
                  <span className="text-white font-medium">
                    System performance down {insight.degradationPct}% · Root cause:{' '}
                  </span>
                  <strong className="text-white font-semibold">{insight.rootCause}</strong>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-white font-medium">Potential recovery:</span>
                  <span className="font-mono tabular-nums text-[var(--color-ok)]">
                    {insight.potentialRecoveryGb} GB
                  </span>
                </>
              ) : (
                <>
                  <span className="text-white font-medium">
                    Desktop operating within nominal envelope · Goal:{' '}
                  </span>
                  <span className="text-accent">{state.activeGoal}</span>
                </>
              )}
            </div>
            <p
              data-testid="ram-forecast-line"
              className={`text-xs font-mono tabular-nums mt-1 ${
                ramForecast.minutesTo95Pct ? 'text-crit' : 'text-slate-400'
              }`}
            >
              {ramForecast.forecastText}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => handleJumpToFrame(whatChanged.targetFrameIndex)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            Inspect Incident
          </button>
          <button
            type="button"
            onClick={() => downloadDiagnosticReport(state)}
            aria-label="Export diagnostic report"
            title="Export diagnostic report as Markdown"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Export Report</span>
          </button>
          {insight.isDegraded && (
            <button
              type="button"
              onClick={onOptimizeAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              Resolve Bottlenecks
            </button>
          )}
        </div>
      </section>

      {/* Full-width DVR timeline */}
      <div id="command-center-dvr" className="min-w-0">
        <DvrTimelinePlayer onExpandFullDvr={() => onNavigate('performance')} />
      </div>

      {/* Side panels beside the DVR on wide screens */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-4 space-y-6 xl:order-2">
          <WhatChangedPanel
            summary={whatChanged}
            onJumpToTimeline={handleJumpToFrame}
            onOpenFullDvr={() => onNavigate('performance')}
          />
          <DigitalTwinStatusWidget status={twinStatus} />
        </div>
        <div className="xl:col-span-8 min-w-0 xl:order-1" />
      </div>

      {/* Hero Row: health arc + KPI tiles with sparklines */}
      <section
        aria-label="System Overview"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div
          data-testid="explainable-system-health"
          className="rounded-2xl bg-surface/80 border border-white/[0.08] backdrop-blur-md p-5 flex items-center gap-4 sm:col-span-2 xl:col-span-1"
        >
          <HealthScoreGauge score={health.score} size={92} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <h2 className="text-sm font-display font-semibold text-white">System Health</h2>
              <span
                className={`text-xs font-medium ${
                  health.statusLabel === 'Healthy'
                    ? 'text-[var(--color-ok)]'
                    : health.statusLabel === 'Attention'
                      ? 'text-warn'
                      : 'text-crit'
                }`}
              >
                {health.statusLabel}
              </span>
            </div>
            <p className="text-xs font-mono text-slate-300 mt-1 line-clamp-2">
              {health.explanation}
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              {highImpactProcs.length > 0
                ? `${highImpactProcs.length} bottlenecks · ${reclaimableGb} GB reclaimable`
                : 'All workloads nominal'}
            </p>
            <motion.button
              type="button"
              onClick={onOptimizeAll}
              disabled={highImpactProcs.length === 0}
              whileHover={!reduceMotion && highImpactProcs.length > 0 ? { scale: 1.02 } : undefined}
              whileTap={!reduceMotion && highImpactProcs.length > 0 ? { scale: 0.98 } : undefined}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:bg-accent-dim disabled:text-slate-200 disabled:cursor-default rounded-lg transition-colors"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              {highImpactProcs.length > 0
                ? `Optimize Now (${potentialRamGain} GB)`
                : 'System Optimized'}
            </motion.button>
            <button
              type="button"
              onClick={() => setRootCauseOpen(true)}
              aria-expanded={rootCauseOpen}
              aria-controls="root-cause-drawer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-lg transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              Root Cause
            </button>
          </div>
        </div>

        {/* Goal-Based AI Policy Selector */}
        <div className="rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:col-span-2 xl:col-span-1 flex flex-col justify-between gap-3">
          <div className="min-w-0 flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="text-xs font-medium text-slate-300">Goal-Based AI Operator</span>
              <p className="text-xs text-slate-400 mt-0.5">
                Tunes background processes and power envelopes
              </p>
              {contextAwareMode && activeForegroundApp && (
                <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-md bg-accent/10 border border-accent/20 px-2 py-0.5 text-xs text-accent max-w-full">
                  <Brain className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate font-mono" title={activeForegroundApp}>
                    {activeForegroundApp}
                  </span>
                </span>
              )}
            </div>
            {contextAwareMode !== undefined && (
              <button
                type="button"
                onClick={toggleContextAwareMode}
                aria-pressed={contextAwareMode}
                aria-label="Auto-switch Goal Mode based on active app"
                className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                  contextAwareMode
                    ? 'bg-accent/15 border-accent/30 text-accent'
                    : 'bg-white/[0.03] border-white/[0.08] text-slate-400 hover:text-white'
                }`}
              >
                <Brain className="w-3 h-3" aria-hidden="true" />
                Auto: {contextAwareMode ? 'ON' : 'OFF'}
              </button>
            )}
          </div>
          <div
            role="radiogroup"
            aria-label="Goal-Based AI Optimization Mode"
            className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-bg/70 border border-white/[0.07]"
          >
            {GOAL_MODES.map((goal) => {
              const active = state.activeGoal === goal;
              return (
                <button
                  key={goal}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChangeGoal(goal)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-accent-strong text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {goal}
                </button>
              );
            })}
          </div>
        </div>

        {/* Explainable 5 Contributing Health Factors */}
        <div className="rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:col-span-2 xl:col-span-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 h-full content-center">
            {health.factors.map((factor) => (
              <div key={factor.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-200 font-medium truncate">{factor.label}</span>
                  <span className="font-mono tabular-nums text-white font-semibold shrink-0">
                    {factor.score}/100
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${factor.score}%`,
                      backgroundColor:
                        factor.status === 'Healthy'
                          ? 'var(--color-ok)'
                          : factor.status === 'Attention'
                            ? 'var(--color-warn)'
                            : 'var(--color-crit)',
                    }}
                  />
                </div>
                <div className="space-y-0.5 text-xs font-mono tabular-nums">
                  <p className="text-slate-300 leading-snug">{factor.detail}</p>
                  <p
                    className={
                      factor.penaltyPts > 0 ? 'text-warn' : 'text-[var(--color-ok)]'
                    }
                  >
                    {factor.weightPct}% wt ·{' '}
                    {factor.penaltyPts > 0 ? `-${factor.penaltyPts}` : '0'} pts
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <OptimizationPlanPanel plan={optimizationPlan} />

      {/* 5 Live Metric Panels */}
      <section aria-label="Core Hardware Telemetry" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {metricCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onNavigate(card.target)}
              className="text-left rounded-xl bg-surface/75 hover:bg-surface-2 border border-white/[0.08] p-4 transition-colors group"
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 text-slate-400 group-hover:text-white transition-colors" aria-hidden="true" />
                  {card.label}
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-accent transition-colors" aria-hidden="true" />
              </span>
              <span className="mt-3 flex items-center justify-between gap-2">
                <span
                  data-testid={`metric-${card.id}`}
                  className="font-mono tabular-nums text-2xl font-semibold text-white whitespace-nowrap"
                >
                  {card.value}
                  <span className="text-sm font-normal text-slate-400">{card.unit}</span>
                </span>
                <MiniSparkline values={card.spark} color={card.color} />
              </span>
              <span className="block text-xs text-slate-400 font-mono tabular-nums mt-2 truncate">
                {card.meta}
              </span>
            </button>
          );
        })}
      </section>

      {/* Root Cause Analysis + Forecast Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <div className="xl:col-span-5 flex">
          <div className="w-full flex flex-col [&>section]:flex-1">
            <ForecastPanel
              ramPct={ramPct}
              ramUsedGb={state.metrics.ramUsedGb}
              ramTotalGb={state.metrics.ramTotalGb}
              ramMinutesTo95={ramForecast.minutesTo95Pct}
              ramForecastText={ramForecast.forecastText}
              diskPct={diskPct}
              diskUsedGb={state.metrics.diskUsedGb}
              diskTotalGb={state.metrics.diskTotalGb}
              diskPredictedPct21d={diskForecast.predictedPct}
              diskDaysTo95={diskForecast.daysUntilThreshold}
              onMitigateRam={() => onOptimizeProcess('vscode')}
              onOpenStorage={() => onNavigate('storage')}
            />
          </div>
        </div>
      </div>

      {/* Bottom Split: Incident Center + Autonomous Activity Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-12">
          <IncidentCenterPanel
            incidents={state.incidents}
            onResolveIncident={onResolveIncident}
            onJumpToIncident={handleJumpToIncident}
            onViewAllReports={() => onNavigate('alerts-reports')}
          />
        </div>

        <section
          aria-label="Live System Activity Timeline"
          className="lg:col-span-12 rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-accent" aria-hidden="true" />
              <h3 className="text-base font-display font-semibold text-white">
                Autonomous Activity Log
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('alerts-reports')}
              className="text-xs font-medium text-accent hover:text-blue-300 transition-colors whitespace-nowrap"
            >
              Export Report
            </button>
          </div>

          <div className="divide-y divide-white/[0.07]">
            {state.activityLog.slice(0, 6).map((entry) => (
              <div key={entry.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono tabular-nums">{entry.timestamp}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300 font-medium">{entry.actor}</span>
                  </div>
                  <p className="text-sm text-white mt-0.5">{entry.summary}</p>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--color-ok)] whitespace-nowrap shrink-0">
                  {entry.outcome}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Root Cause slide-in drawer tied to the current timeline frame */}
      <AnimatePresence>
        {rootCauseOpen && (
          <>
            <motion.div
              key="root-cause-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setRootCauseOpen(false)}
              className="fixed inset-0 z-40 bg-black/60"
              aria-hidden="true"
            />
            <motion.aside
              key="root-cause-drawer"
              id="root-cause-drawer"
              role="dialog"
              aria-modal="true"
              aria-label="Root Cause Analysis"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.2, ease: 'easeOut' }}
              className="fixed inset-y-0 right-0 z-50 w-full max-w-xl bg-surface border-l border-white/[0.1] overflow-y-auto"
            >
              <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 py-4 bg-surface/95 backdrop-blur border-b border-white/[0.08]">
                <h3 className="text-sm font-display font-semibold text-white">
                  Root Cause Analysis
                </h3>
                <button
                  type="button"
                  onClick={() => setRootCauseOpen(false)}
                  aria-label="Close Root Cause Analysis"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="p-5">
                <AiRootCausePanel
                  report={rootCauseReport}
                  onExecuteAction={handleExecuteRecommendedAction}
                  onJumpToFrame={handleJumpToFrame}
                  onInvestigateProcesses={() => onNavigate('processes')}
                />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
