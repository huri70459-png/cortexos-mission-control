'use client';

import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  DownloadCloud,
  History,
  Layers,
  MemoryStick,
  Pause,
  Play,
  Rocket,
  ShieldAlert,
  SkipForward,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  TimelineIncidentWindow,
  TimelineMarkerCategory,
  TimelineSnapshot,
} from '@/lib/cortex-types';
import {
  buildDvrChartSeries,
  compareTwinSnapshots,
  deriveDvrIncidentWindows,
  filterSnapshotsByMarker,
  type DvrChartPoint,
} from '@/lib/cortex-engine';
import {
  type DvrMarkerFilter,
  type DvrPlaybackSpeed,
  type DvrSeriesKey,
  useCortexStore,
} from '@/stores/cortexStore';

interface MarkerMeta {
  label: string;
  shortLabel: string;
  color: string;
  icon: React.ComponentType<{ className?: string }>;
}

const MARKER_META: Record<TimelineMarkerCategory, MarkerMeta> = {
  cpu_spike: {
    label: 'CPU Spike',
    shortLabel: 'CPU',
    color: 'var(--color-crit)',
    icon: Cpu,
  },
  memory_leak: {
    label: 'Memory Leak',
    shortLabel: 'Leak',
    color: 'var(--color-warn)',
    icon: MemoryStick,
  },
  app_launch: {
    label: 'App Launch',
    shortLabel: 'Launch',
    color: 'var(--color-accent)',
    icon: Rocket,
  },
  system_update: {
    label: 'System Update',
    shortLabel: 'Update',
    color: 'var(--color-series-4)',
    icon: DownloadCloud,
  },
};

const FILTER_OPTIONS: Array<{ id: DvrMarkerFilter; label: string }> = [
  { id: 'all', label: 'All Events' },
  { id: 'cpu_spike', label: 'CPU Spikes' },
  { id: 'memory_leak', label: 'Memory Leaks' },
  { id: 'app_launch', label: 'App Launches' },
  { id: 'system_update', label: 'System Updates' },
  { id: 'incident', label: 'Incidents' },
];

const SERIES_META: Array<{ key: DvrSeriesKey; label: string; color: string }> = [
  { key: 'cpu', label: 'CPU', color: 'var(--color-series-1)' },
  { key: 'ram', label: 'RAM', color: 'var(--color-series-2)' },
  { key: 'gpu', label: 'GPU', color: 'var(--color-series-3)' },
  { key: 'disk', label: 'Disk', color: 'var(--color-series-4)' },
];

interface DvrTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: DvrChartPoint }>;
}

function DvrChartTooltip({ active, payload }: DvrTooltipProps) {
  const pt = payload?.[0]?.payload;
  if (!active || !pt) return null;

  return (
    <div className="rounded-xl bg-bg/95 border border-white/15 px-3.5 py-2.5 shadow-xl text-xs space-y-1.5 min-w-[190px]">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-1">
        <span className="font-mono font-semibold text-white">{pt.timeLabel}</span>
        <span className="font-mono tabular-nums text-ok">
          Health {pt.healthScore}/100
        </span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono tabular-nums text-xs">
        <span className="text-accent">CPU: {pt.cpu}%</span>
        <span className="text-warn">RAM: {pt.ram}%</span>
        <span className="text-ok">GPU: {pt.gpu}%</span>
        <span className="text-series-4">Disk: {pt.diskPct}%</span>
      </div>
      {pt.incidentCode && (
        <div className="pt-1 border-t border-white/[0.08] font-mono text-xs text-crit">
          {pt.incidentCode} Active
        </div>
      )}
    </div>
  );
}

interface DvrTimelinePlayerProps {
  compact?: boolean;
  onExpandFullDvr?: () => void;
}

export function DvrTimelinePlayer({
  compact = false,
  onExpandFullDvr,
}: DvrTimelinePlayerProps = {}) {
  const cortex = useCortexStore((s) => s.cortex);
  const dvrFrameIndex = useCortexStore((s) => s.dvrFrameIndex);
  const dvrPlaying = useCortexStore((s) => s.dvrPlaying);
  const dvrSpeed = useCortexStore((s) => s.dvrSpeed);
  const dvrMarkerFilter = useCortexStore((s) => s.dvrMarkerFilter);
  const dvrShowIncidentOverlays = useCortexStore((s) => s.dvrShowIncidentOverlays);
  const dvrVisibleSeries = useCortexStore((s) => s.dvrVisibleSeries);

  const setDvrFrame = useCortexStore((s) => s.setDvrFrame);
  const stepDvrFrame = useCortexStore((s) => s.stepDvrFrame);
  const advancePlaybackFrame = useCortexStore((s) => s.advancePlaybackFrame);
  const toggleDvrPlay = useCortexStore((s) => s.toggleDvrPlay);
  const setDvrSpeed = useCortexStore((s) => s.setDvrSpeed);
  const setDvrMarkerFilter = useCortexStore((s) => s.setDvrMarkerFilter);
  const jumpToNextMarker = useCortexStore((s) => s.jumpToNextMarker);
  const toggleIncidentOverlays = useCortexStore((s) => s.toggleIncidentOverlays);
  const toggleDvrSeries = useCortexStore((s) => s.toggleDvrSeries);
  const resolveIncident = useCortexStore((s) => s.resolveIncident);

  const snapshots: TimelineSnapshot[] = cortex.timelineSnapshots;
  const clampedIdx = Math.min(dvrFrameIndex, Math.max(0, snapshots.length - 1));
  const activeSnapshot = snapshots[clampedIdx];
  const previousSnapshot = clampedIdx > 0 ? snapshots[clampedIdx - 1] : snapshots[0];
  const twinDelta =
    activeSnapshot && previousSnapshot
      ? compareTwinSnapshots(previousSnapshot, activeSnapshot)
      : null;

  const chartData = buildDvrChartSeries(cortex);
  const timeLabelById = new Map(chartData.map((pt) => [pt.id, pt.timeLabel]));
  const incidentWindows: TimelineIncidentWindow[] = deriveDvrIncidentWindows(cortex);
  const matchingIndices = new Set(filterSnapshotsByMarker(snapshots, dvrMarkerFilter));

  const activeIncidentWindow = activeSnapshot?.incidentCode
    ? incidentWindows.find((w) => w.incidentCode === activeSnapshot.incidentCode)
    : undefined;
  const activeIncidentRecord = activeSnapshot?.incidentCode
    ? cortex.incidents.find((inc) => inc.incidentCode === activeSnapshot.incidentCode)
    : undefined;

  useEffect(() => {
    if (!dvrPlaying) return;
    const intervalMs = Math.round(1600 / dvrSpeed);
    const id = window.setInterval(() => {
      advancePlaybackFrame();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [dvrPlaying, dvrSpeed, advancePlaybackFrame]);

  if (!activeSnapshot) {
    return (
      <section className="rounded-2xl bg-surface/85 border border-white/[0.09] p-6 text-sm text-slate-400">
        No Digital Twin snapshots recorded yet.
      </section>
    );
  }

  return (
    <section
      id={compact ? 'command-center-dvr' : undefined}
      aria-label="Resource Timeline DVR and Digital Twin"
      data-testid={compact ? 'command-center-dvr' : 'dvr-timeline-player'}
      className="rounded-2xl bg-surface/85 border border-white/[0.09] p-5 sm:p-6 space-y-4"
    >
      {/* Top DVR Header + Transport Controls */}
      <div
        className={`flex flex-col justify-between gap-4 pb-4 border-b border-white/[0.07] ${
          compact ? '' : 'xl:flex-row xl:items-center'
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-accent-strong/15 border border-accent/30 flex items-center justify-center shrink-0 mt-0.5">
            <History className="w-5 h-5 text-accent" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-display font-semibold text-white">
                Resource Timeline · Digital Twin DVR
              </h2>
              <span className="font-mono tabular-nums text-xs text-slate-400">
                Frame {clampedIdx + 1}/{snapshots.length} · {activeSnapshot.timeLabel}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Scrub historical Digital Twin snapshots, inspect event correlation markers,
              and replay incident windows
            </p>
          </div>
        </div>

        {/* Transport Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => stepDvrFrame(-1)}
            disabled={clampedIdx === 0}
            aria-label="Previous timeline frame"
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Previous
          </button>

          <button
            type="button"
            onClick={toggleDvrPlay}
            aria-pressed={dvrPlaying}
            data-testid="dvr-play-toggle"
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {dvrPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Play
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => stepDvrFrame(1)}
            disabled={clampedIdx >= snapshots.length - 1}
            aria-label="Next timeline frame"
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            Next
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setDvrFrame(snapshots.length - 1)}
            disabled={clampedIdx >= snapshots.length - 1}
            aria-label="Jump to latest Digital Twin frame"
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.04] hover:bg-white/[0.09] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
            Live Twin
          </button>

          <div
            role="group"
            aria-label="Playback speed"
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-bg/70 border border-white/[0.08]"
          >
            {([1, 2, 4] as DvrPlaybackSpeed[]).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => setDvrSpeed(spd)}
                aria-pressed={dvrSpeed === spd}
                className={`px-2 py-1 font-mono text-xs rounded-md transition-colors whitespace-nowrap ${
                  dvrSpeed === spd
                    ? 'bg-accent-strong text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>

          {compact && onExpandFullDvr && (
            <button
              type="button"
              onClick={onExpandFullDvr}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-accent bg-accent-strong/10 hover:bg-accent-strong/20 border border-accent/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Full DVR
            </button>
          )}
        </div>
      </div>

      {/* Marker Filter Bar & Series Visibility */}
      <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDvrMarkerFilter(opt.id)}
              aria-pressed={dvrMarkerFilter === opt.id}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                dvrMarkerFilter === opt.id
                  ? 'bg-accent-strong text-white'
                  : 'bg-white/[0.04] text-slate-300 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={jumpToNextMarker}
            className="px-2.5 py-1 text-xs font-mono text-ok bg-ok/10 hover:bg-ok/20 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Next Match
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SERIES_META.map((s) => {
            const visible = dvrVisibleSeries[s.key];
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => toggleDvrSeries(s.key)}
                aria-pressed={visible}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                  visible
                    ? 'border-white/15 bg-white/[0.06] text-white'
                    : 'border-white/[0.05] bg-transparent text-slate-500'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: visible ? s.color : 'var(--color-line)' }}
                  aria-hidden="true"
                />
                {s.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={toggleIncidentOverlays}
            aria-pressed={dvrShowIncidentOverlays}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              dvrShowIncidentOverlays
                ? 'border-crit/40 bg-crit/10 text-crit'
                : 'border-white/[0.06] bg-white/[0.02] text-slate-400'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Incident Overlays
          </button>
        </div>
      </div>

      {/* Recharts Multi-Series Playback Chart with Incident Overlays & Correlation Markers */}
      <div
        data-testid="dvr-recharts-container"
        className="rounded-xl bg-bg/75 border border-white/[0.07] p-3 sm:p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-mono text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="text-crit">CPU Spike</span>
            <span className="text-warn">Memory Leak</span>
            <span className="text-accent">App Launch</span>
            <span className="text-series-4">System Update</span>
          </div>
          <span>Click chart or drag slider to scrub Digital Twin frame</span>
        </div>

        <div className={`${compact ? 'h-[235px]' : 'h-[270px]'} w-full min-w-0`}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 18, right: 16, left: -16, bottom: 4 }}
              onClick={(chartState) => {
                const rawIdx = chartState?.activeTooltipIndex;
                if (typeof rawIdx === 'number' && !Number.isNaN(rawIdx)) {
                  setDvrFrame(rawIdx);
                }
              }}
            >
              <defs>
                <linearGradient id="dvrCpuGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-series-1)" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="var(--color-series-1)" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="dvrRamGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-series-2)" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="var(--color-series-2)" stopOpacity={0.0} />
                </linearGradient>
              </defs>

              <CartesianGrid stroke="color-mix(in srgb, var(--color-muted) 10%, transparent)" strokeDasharray="3 3" />
              <XAxis
                dataKey="id"
                tickFormatter={(frameId: string) => timeLabelById.get(frameId) ?? frameId}
                stroke="var(--color-line)"
                tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                tickLine={false}
              />
              <YAxis
                domain={[0, 100]}
                stroke="var(--color-line)"
                tick={{ fill: 'var(--color-muted)', fontSize: 11 }}
                tickLine={false}
                unit="%"
              />
              <Tooltip content={<DvrChartTooltip />} />

              {/* Incident Overlays (shaded bands) */}
              {dvrShowIncidentOverlays &&
                incidentWindows.map((win) => (
                  <ReferenceArea
                    key={win.id}
                    x1={win.startFrameId}
                    x2={win.endFrameId}
                    fill={win.severity === 'High' ? 'var(--color-crit)' : 'var(--color-warn)'}
                    fillOpacity={win.status === 'Resolved' ? 0.08 : 0.14}
                    stroke={win.severity === 'High' ? 'var(--color-crit)' : 'var(--color-warn)'}
                    strokeOpacity={0.35}
                    label={{
                      value: win.incidentCode.replace('INCIDENT ', ''),
                      position: 'insideTop',
                      fill: win.severity === 'High' ? 'var(--color-crit)' : 'var(--color-warn)',
                      fontSize: 10,
                    }}
                  />
                ))}

              {dvrVisibleSeries.cpu && (
                <Area
                  type="monotone"
                  dataKey="cpu"
                  name="CPU %"
                  stroke="var(--color-series-1)"
                  strokeWidth={2.2}
                  fill="url(#dvrCpuGrad)"
                  isAnimationActive={false}
                />
              )}
              {dvrVisibleSeries.ram && (
                <Area
                  type="monotone"
                  dataKey="ram"
                  name="RAM %"
                  stroke="var(--color-series-2)"
                  strokeWidth={2}
                  fill="url(#dvrRamGrad)"
                  isAnimationActive={false}
                />
              )}
              {dvrVisibleSeries.gpu && (
                <Line
                  type="monotone"
                  dataKey="gpu"
                  name="GPU %"
                  stroke="var(--color-series-3)"
                  strokeWidth={1.8}
                  dot={false}
                  isAnimationActive={false}
                />
              )}
              {dvrVisibleSeries.disk && (
                <Line
                  type="monotone"
                  dataKey="diskPct"
                  name="Disk %"
                  stroke="var(--color-series-4)"
                  strokeWidth={1.6}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}

              {/* Active DVR Playhead */}
              <ReferenceLine
                x={activeSnapshot.id}
                stroke="var(--color-text)"
                strokeWidth={1.75}
                strokeDasharray="4 2"
              />

              {/* Event Correlation Markers */}
              {chartData.flatMap((pt) => {
                const dots: React.ReactNode[] = [];
                if ((dvrMarkerFilter === 'all' || dvrMarkerFilter === 'cpu_spike') && pt.hasCpuSpike) {
                  dots.push(
                    <ReferenceDot
                      key={`mk-cpu-${pt.id}`}
                      x={pt.id}
                      y={pt.cpu}
                      r={5}
                      fill="var(--color-crit)"
                      stroke="var(--color-bg)"
                      strokeWidth={1.5}
                    />,
                  );
                }
                if ((dvrMarkerFilter === 'all' || dvrMarkerFilter === 'memory_leak') && pt.hasMemoryLeak) {
                  dots.push(
                    <ReferenceDot
                      key={`mk-leak-${pt.id}`}
                      x={pt.id}
                      y={pt.ram}
                      r={5}
                      fill="var(--color-warn)"
                      stroke="var(--color-bg)"
                      strokeWidth={1.5}
                    />,
                  );
                }
                if ((dvrMarkerFilter === 'all' || dvrMarkerFilter === 'app_launch') && pt.hasAppLaunch) {
                  dots.push(
                    <ReferenceDot
                      key={`mk-launch-${pt.id}`}
                      x={pt.id}
                      y={pt.gpu}
                      r={4.5}
                      fill="var(--color-series-1)"
                      stroke="var(--color-bg)"
                      strokeWidth={1.5}
                    />,
                  );
                }
                if ((dvrMarkerFilter === 'all' || dvrMarkerFilter === 'system_update') && pt.hasSystemUpdate) {
                  dots.push(
                    <ReferenceDot
                      key={`mk-upd-${pt.id}`}
                      x={pt.id}
                      y={Math.min(96, pt.cpu + 5)}
                      r={4.5}
                      fill="var(--color-series-4)"
                      stroke="var(--color-bg)"
                      strokeWidth={1.5}
                    />,
                  );
                }
                return dots;
              })}
            </ComposedChart>
          </ResponsiveContainer>
        </div>

        {/* Interactive DVR Timeline Slider + Aligned Marker Rail */}
        <div className="pt-2 border-t border-white/[0.07] space-y-2">
          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
            <label htmlFor="dvr-timeline-slider" className="text-slate-300">
              Timeline Scrubber · {activeSnapshot.timeLabel}
            </label>
            <span className="text-slate-400">
              {snapshots[0]?.timeLabel} → {snapshots[snapshots.length - 1]?.timeLabel}
            </span>
          </div>

          <input
            id="dvr-timeline-slider"
            data-testid="dvr-timeline-slider"
            type="range"
            min={0}
            max={Math.max(0, snapshots.length - 1)}
            step={1}
            value={clampedIdx}
            aria-label="Replay Digital Twin timeline position"
            onChange={(e) => setDvrFrame(Number(e.target.value))}
            className="w-full accent-accent cursor-pointer"
          />

          {/* Quick Frame & Marker Jump Strip */}
          <div
            className={`grid grid-cols-2 sm:grid-cols-4 gap-2 ${
              compact ? '2xl:grid-cols-8' : 'lg:grid-cols-8'
            }`}
          >
            {snapshots.map((snap, idx) => {
              const isSelected = idx === clampedIdx;
              const isMatch = matchingIndices.has(idx);
              const primaryMarker = snap.markers[0];
              const meta = primaryMarker ? MARKER_META[primaryMarker] : null;
              return (
                <button
                  key={snap.id}
                  type="button"
                  onClick={() => setDvrFrame(idx)}
                  aria-pressed={isSelected}
                  className={`px-2.5 py-2 rounded-lg border text-left transition-colors ${
                    isSelected
                      ? 'bg-accent-strong border-accent text-white'
                      : isMatch
                        ? 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:bg-white/[0.07]'
                        : 'bg-transparent border-white/[0.04] text-slate-500 opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 font-mono tabular-nums text-xs">
                    <span className="whitespace-nowrap">{snap.timeLabel}</span>
                    {snap.incidentCode && (
                      <AlertTriangle
                        className="w-3 h-3 text-crit shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1 text-xs font-mono tabular-nums">
                    <span
                      className={
                        isSelected
                          ? 'text-white'
                          : snap.cpu >= 75
                            ? 'text-crit'
                            : 'text-slate-200'
                      }
                    >
                      {snap.cpu}%
                    </span>
                    {meta && (
                      <span
                        className={isSelected ? 'text-white' : undefined}
                        style={isSelected ? undefined : { color: meta.color }}
                      >
                        {meta.shortLabel}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Framer Motion Animated Snapshot Telemetry & Incident Inspector */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeSnapshot.id}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="space-y-4"
        >
          {compact ? (
            <div className="pt-2 border-t border-white/[0.07] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums">
                  <span className="font-semibold text-accent">
                    {activeSnapshot.timeLabel}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-200">
                    CPU {activeSnapshot.cpu}% · RAM {activeSnapshot.ramUsedGb} GB ({activeSnapshot.ram}%) · GPU {activeSnapshot.gpu}%
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-ok">Health {activeSnapshot.healthScore}/100</span>
                </div>
                <p className="text-xs text-slate-300 truncate">
                  <strong className="text-white">{activeSnapshot.cause}:</strong>{' '}
                  {activeSnapshot.note}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeIncidentRecord && (
                  <span
                    className={`font-mono text-xs ${
                      activeIncidentRecord.status === 'Resolved'
                        ? 'text-ok'
                        : 'text-crit'
                    }`}
                  >
                    {activeIncidentRecord.incidentCode} ({activeIncidentRecord.status})
                  </span>
                )}
                {activeIncidentRecord?.status === 'Monitoring' && (
                  <button
                    type="button"
                    onClick={() => resolveIncident(activeIncidentRecord.id)}
                    className="px-3 py-1 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Resolve Incident
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Replayed Digital Twin Resource Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
                {[
                  { label: 'Replayed CPU', val: `${activeSnapshot.cpu}%`, tone: activeSnapshot.cpu >= 75 ? 'text-crit' : 'text-accent' },
                  { label: 'Replayed RAM', val: `${activeSnapshot.ramUsedGb} GB (${activeSnapshot.ram}%)`, tone: 'text-warn' },
                  { label: 'Replayed GPU', val: `${activeSnapshot.gpu}%`, tone: 'text-ok' },
                  { label: 'Network / FPS', val: `${activeSnapshot.networkMbps} Mbps · ${activeSnapshot.fps} FPS`, tone: 'text-white' },
                  { label: 'Health Score', val: `${activeSnapshot.healthScore}/100`, tone: activeSnapshot.healthScore >= 85 ? 'text-ok' : 'text-warn' },
                  { label: 'Top Consumer', val: `${activeSnapshot.topProcessName} (${activeSnapshot.topProcessRamGb} GB)`, tone: 'text-slate-200' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="rounded-xl bg-bg/60 border border-white/[0.07] px-3.5 py-2.5"
                  >
                    <div className="text-xs text-slate-400 truncate">{stat.label}</div>
                    <div className={`font-mono tabular-nums text-xs sm:text-sm font-semibold mt-0.5 truncate ${stat.tone}`}>
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2 border-t border-white/[0.07]">
                {/* Left: Narrative + Incident Overlay */}
                <div className="lg:col-span-6 space-y-3">
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-accent">
                        Digital Twin · {activeSnapshot.timeLabel}
                      </span>
                      <span className="text-slate-600" aria-hidden="true">·</span>
                      <span className="font-mono text-slate-400">
                        {activeSnapshot.cpuTempC}°C · {activeSnapshot.activeProcessCount} procs
                      </span>
                    </div>
                    <p className="text-slate-300 break-words">
                      Cause: <strong className="text-white">{activeSnapshot.cause}</strong>
                    </p>
                  </div>

                  <p className="text-sm text-white leading-relaxed">{activeSnapshot.note}</p>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
                    <span className="text-slate-400">Affected Apps:</span>
                    {activeSnapshot.affectedApps.map((app) => (
                      <span key={app} className="font-mono text-slate-200">
                        {app}
                      </span>
                    ))}
                  </div>

                  {twinDelta && clampedIdx > 0 && (
                    <div className="pt-2 border-t border-white/[0.07] text-xs font-mono tabular-nums space-y-0.5">
                      <div className="text-slate-400">
                        Delta vs. {previousSnapshot.timeLabel}:
                      </div>
                      <div className="text-warn font-medium break-words">{twinDelta.summary}</div>
                    </div>
                  )}

                  {activeIncidentWindow && activeIncidentRecord && (
                    <div
                      data-testid="dvr-incident-overlay-card"
                      className="rounded-xl bg-crit/10 border border-crit/35 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <ShieldAlert className="w-4 h-4 text-crit" aria-hidden="true" />
                          <span className="font-semibold text-crit">
                            {activeIncidentWindow.incidentCode}
                          </span>
                          <span className="text-slate-400">
                            {activeIncidentWindow.startTimeLabel} – {activeIncidentWindow.endTimeLabel}
                          </span>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-mono ${
                            activeIncidentRecord.status === 'Resolved'
                              ? 'text-ok'
                              : 'text-warn'
                          }`}
                        >
                          {activeIncidentRecord.status === 'Resolved' && (
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          {activeIncidentRecord.status}
                        </span>
                      </div>
                      <div className="text-sm font-semibold text-white">
                        {activeIncidentWindow.title}
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <span className="text-slate-300">
                          Root Cause: {activeIncidentWindow.rootCause}
                        </span>
                        {activeIncidentRecord.status === 'Monitoring' && (
                          <button
                            type="button"
                            onClick={() => resolveIncident(activeIncidentRecord.id)}
                            className="px-3 py-1 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            Resolve Incident
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right: Correlated Event Markers */}
                <div className="lg:col-span-6 space-y-3 lg:border-l lg:border-white/[0.07] lg:pl-6">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Activity className="w-4 h-4 text-accent" aria-hidden="true" />
                      <h3 className="text-sm font-display font-semibold text-white">
                        Correlated Event Markers
                      </h3>
                    </div>
                    <span className="font-mono tabular-nums text-xs text-slate-400">
                      {activeSnapshot.correlatedEvents.length} events
                    </span>
                  </div>

                  <div className="divide-y divide-white/[0.07]">
                    {activeSnapshot.correlatedEvents.map((ev) => {
                      const meta = MARKER_META[ev.category];
                      const Icon = meta.icon;
                      return (
                        <div key={ev.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="inline-flex items-center gap-1.5 text-xs font-medium"
                              style={{ color: meta.color }}
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              {meta.label}
                            </span>
                            <span className="font-mono tabular-nums text-xs text-slate-400">
                              {ev.timestampOffset}
                              {ev.processName ? ` · ${ev.processName}` : ''}
                            </span>
                          </div>
                          <div className="text-sm font-medium text-white">{ev.label}</div>
                          <p className="text-xs text-slate-400">{ev.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  );
}
