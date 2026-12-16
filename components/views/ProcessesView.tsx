'use client';

import { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, Bot, CheckCircle2, Search, ShieldCheck, Zap } from 'lucide-react';
import type { CortexState } from '@/lib/cortex-types';
import { useCortexStore } from '@/stores/cortexStore';
import { evaluateProcessRisk } from '@/lib/cortex-engine';
import { MiniSparkline } from '@/components/TelemetryChart';
import { ProcessDependencyGraph } from '@/components/ProcessDependencyGraph';
import { ExecutionBridgePanel } from '@/components/ui/ExecutionBridgePanel';

interface ProcessesViewProps {
  state: CortexState;
  onOptimizeProcess: (processId: string) => void;
  onChildNodeAction: (
    processId: string,
    childId: string,
    action: 'suspend' | 'kill' | 'optimize',
  ) => void;
}

type FilterMode = 'all' | 'critical' | 'leaks';

export function ProcessesView({
  state,
  onOptimizeProcess,
  onChildNodeAction,
}: ProcessesViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string>(state.processes[0]?.id ?? 'chrome');
  const openCopilotContext = useCortexStore((s) => s.openCopilotContext);
  const reduceMotion = useReducedMotion();

  const filtered = state.processes.filter((proc) => {
    const matchesQuery =
      !query.trim() ||
      proc.name.toLowerCase().includes(query.toLowerCase()) ||
      proc.executable.toLowerCase().includes(query.toLowerCase());
    if (!matchesQuery) return false;
    const risk = evaluateProcessRisk(proc);
    if (filter === 'critical') return risk.tier === 'Critical' || !proc.optimized;
    if (filter === 'leaks') return proc.isLeakSuspected;
    return true;
  });

  const inspected =
    state.processes.find((p) => p.id === selectedId) ?? filtered[0] ?? state.processes[0];
  const inspectedRisk = inspected ? evaluateProcessRisk(inspected) : null;

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <section className="rounded-2xl bg-surface/80 border border-white/[0.08] p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-semibold text-white">
            AI Process Risk Engine &amp; Dependency Graph
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Weighted risk scoring (RAM + CPU + Disk I/O + Network + Startup) and live
            child-process node control
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter process..."
              aria-label="Filter running processes"
              className="pl-8 pr-3 py-1.5 text-xs bg-bg/80 border border-white/10 rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-white/[0.04] rounded-lg border border-white/[0.06]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'critical', label: 'Actionable' },
                { id: 'leaks', label: 'Leaks' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-accent-strong text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <ExecutionBridgePanel
        processes={state.processes}
        focusExecutable={inspected?.executable}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Process Risk Scoring List */}
        <section
          aria-label="Monitored Processes"
          className="xl:col-span-6 rounded-2xl bg-surface/75 border border-white/[0.08] overflow-hidden"
        >
          {state.processes.length > 0 &&
            state.processes.every((proc) => proc.optimized) && (
              <div
                role="status"
                className="flex items-center gap-2 px-4 py-3 bg-ok/10 border-b border-ok/25 text-xs text-ok"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  All processes optimized — memory reclaimed and leak risks cleared.
                </span>
              </div>
            )}
          {filtered.length === 0 ? (
            <div className="p-10 text-center space-y-2" role="status">
              <ShieldCheck className="w-7 h-7 text-ok mx-auto" aria-hidden="true" />
              <p className="text-sm text-white font-medium">No matching processes</p>
              <p className="text-xs text-slate-400">
                {state.processes.length === 0
                  ? 'Every background process has been optimized.'
                  : 'Nothing matches this filter. Clear the search or pick another risk level.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.07]">
              {filtered.map((proc) => {
                const isSelected = inspected?.id === proc.id;
                const risk = evaluateProcessRisk(proc);
                return (
                  <div
                    key={proc.id}
                    className={`p-4 border-l-2 transition-colors duration-500 ease-out ${
                      proc.optimized
                        ? 'bg-ok/[0.08] border-l-ok'
                        : isSelected
                          ? 'bg-accent-strong/[0.09] border-l-transparent'
                          : 'border-l-transparent hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedId(proc.id)}
                        className="text-left flex-1 min-w-0 focus:outline-none"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-white">
                            {proc.name}
                          </span>
                          <span className="font-mono text-xs text-slate-400">
                            {proc.executable}
                          </span>
                          <span
                            className={`font-mono text-xs font-medium ${
                              risk.tier === 'Critical'
                                ? 'text-crit'
                                : risk.tier === 'Moderate'
                                  ? 'text-warn'
                                  : 'text-ok'
                            }`}
                          >
                            Risk {risk.score} · {risk.tier}
                          </span>
                          {proc.isLeakSuspected && !proc.optimized && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-crit">
                              <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                              Leak
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-1 leading-snug">
                          {proc.aiCause}
                        </p>
                      </button>

                      <div className="flex items-center gap-3 sm:gap-4 shrink-0 flex-wrap">
                        <div className="text-right font-mono tabular-nums">
                          <div className="text-sm font-semibold text-white">
                            {proc.ramGb} GB
                          </div>
                          <div className="text-xs text-slate-400">
                            {proc.cpuPct}% CPU · {risk.energy} Energy
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openCopilotContext('process', proc.id)}
                          aria-label={`Ask Copilot about ${proc.name}`}
                          title="Ask Cortex Copilot about this process"
                          className="inline-flex items-center justify-center gap-1 min-w-11 min-h-11 sm:min-w-0 sm:min-h-0 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Bot className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                          <span className="hidden sm:inline">Ask Copilot</span>
                        </button>

                        {proc.optimized ? (
                          <motion.span
                            initial={reduceMotion ? false : { scale: 0.8, opacity: 0, x: 10 }}
                            animate={{ scale: 1, opacity: 1, x: 0 }}
                            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-ok bg-ok/10 border border-ok/30 rounded-lg whitespace-nowrap shrink-0"
                          >
                            <motion.span
                              initial={reduceMotion ? false : { scale: 0, rotate: -45 }}
                              animate={{ scale: 1, rotate: 0 }}
                              transition={{
                                delay: reduceMotion ? 0 : 0.1,
                                type: 'spring',
                                stiffness: 500,
                                damping: 15,
                              }}
                              className="inline-flex"
                            >
                              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            </motion.span>
                            Optimized
                          </motion.span>
                        ) : (
                          <motion.button
                            type="button"
                            onClick={() => onOptimizeProcess(proc.id)}
                            aria-label={`Optimize ${proc.name}`}
                            whileHover={reduceMotion ? undefined : { scale: 1.02 }}
                            whileTap={reduceMotion ? undefined : { scale: 0.98 }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-sm shadow-accent-strong/20"
                          >
                            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                            Execute Fix
                          </motion.button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Inspector: Risk Score Breakdown + Memory Trajectory */}
        {inspected && inspectedRisk && (
          <section
            aria-label="Process Root Cause Inspector"
            className="xl:col-span-6 rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-white/[0.07]">
              <div>
                <h3 className="text-base font-display font-semibold text-white">
                  {inspected.name}
                </h3>
                <p className="text-xs font-mono text-slate-400 mt-0.5">
                  {inspected.executable} · Risk Score: {inspectedRisk.score}/100 (
                  {inspectedRisk.tier}) · Energy: {inspectedRisk.energy}
                </p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-lg font-semibold text-white">
                  {inspected.ramGb} GB
                </div>
                <div className="text-xs text-slate-400">{inspected.cpuPct}% CPU</div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-400">AI Root Cause</div>
              <p className="text-sm text-slate-200 leading-relaxed">{inspected.aiCause}</p>
            </div>

            {/* Weighted Risk Score Breakdown */}
            <div className="pt-3 border-t border-white/[0.07] grid grid-cols-5 gap-2 text-center font-mono tabular-nums">
              {[
                { label: 'RAM', pts: inspectedRisk.breakdown.ramPts },
                { label: 'CPU', pts: inspectedRisk.breakdown.cpuPts },
                { label: 'Disk I/O', pts: inspectedRisk.breakdown.diskPts },
                { label: 'Network', pts: inspectedRisk.breakdown.netPts },
                { label: 'Startup', pts: inspectedRisk.breakdown.startupPts },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg bg-bg/60 border border-white/[0.06] py-2 px-1"
                >
                  <div className="text-xs text-slate-400">{item.label}</div>
                  <div className="text-xs font-semibold text-white mt-0.5">
                    +{item.pts}
                  </div>
                </div>
              ))}
            </div>

            {/* Memory Leak Trend */}
            <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-slate-400">
                  90-Minute Memory Trajectory
                </div>
                <div className="font-mono tabular-nums text-xs text-slate-200 mt-1">
                  {inspected.memoryTrendGb.map((v) => `${v} GB`).join(' → ')}
                </div>
              </div>
              <MiniSparkline
                values={inspected.memoryTrendGb}
                color={inspected.isLeakSuspected ? 'var(--color-crit)' : 'var(--color-accent)'}
                max={Math.max(5, ...inspected.memoryTrendGb)}
              />
            </div>

            <div className="pt-4 border-t border-white/[0.07] flex items-center justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">Suggested Fix</div>
                <div className="text-sm font-medium text-white">
                  {inspected.recommendation}
                </div>
                <div className="text-xs font-mono tabular-nums text-ok">
                  Save ~{inspected.estimatedSavingsGb} GB RAM
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => openCopilotContext('process', inspected.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Bot className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  Ask Copilot
                </button>
                <button
                  type="button"
                  disabled={inspected.optimized}
                  onClick={() => onOptimizeProcess(inspected.id)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                  {inspected.optimized ? 'Resolved' : 'Execute'}
                </button>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Interactive React Flow Process Dependency Graph */}
      {inspected && (
        <section
          aria-label="Interactive Process Dependency Graph"
          className="rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6"
        >
          <ProcessDependencyGraph
            key={inspected.id}
            process={inspected}
            onChildAction={onChildNodeAction}
          />
        </section>
      )}
    </div>
  );
}
