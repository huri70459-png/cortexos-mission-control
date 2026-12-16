'use client';

import { useState } from 'react';
import { Clock, Cpu, HardDrive, MemoryStick, Monitor, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { AnomalyBand, CortexState, TelemetryPoint, TimeRange } from '@/lib/cortex-types';
import {
  computeDiskPct,
  computePredictedDiskDays,
  computeRamForecast,
  computeRamPct,
  deriveAnomalyBands,
  formatTimeSeriesForRange,
} from '@/lib/cortex-engine';
import { DvrTimelinePlayer } from '@/components/DvrTimelinePlayer';
import { LivePulseIndicator } from '@/components/ui/LivePulseIndicator';
import { useCortexStore } from '@/stores/cortexStore';

interface PerformanceViewProps {
  state: CortexState;
}

const RANGES: Array<{ id: TimeRange; label: string }> = [
  { id: '1m', label: '1 minute' },
  { id: '15m', label: '15 minute' },
  { id: '1h', label: '1 hour' },
  { id: '24h', label: '24 hour' },
  { id: '7d', label: '7 day' },
];

interface AnalyticsTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: TelemetryPoint }>;
}

function AnalyticsTooltip({ active, payload }: AnalyticsTooltipProps) {
  const pt = payload?.[0]?.payload;
  if (!active || !pt) return null;

  return (
    <div className="rounded-xl bg-bg/95 border border-white/15 px-3 py-2 shadow-xl text-xs font-mono tabular-nums space-y-1">
      <div className="text-white font-semibold border-b border-white/[0.08] pb-1">
        {pt.label}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-xs">
        <span className="text-accent">CPU: {pt.cpu}%</span>
        <span className="text-warn">RAM: {pt.ram}%</span>
        <span className="text-ok">GPU: {pt.gpu}%</span>
        <span className="text-series-4">Disk: {pt.disk}%</span>
      </div>
    </div>
  );
}

function bandAxisRange(
  points: TelemetryPoint[],
  band: AnomalyBand,
): { x1: string; x2: string } {
  const start = points.findIndex((p) => p.label === band.startLabel);
  const end = points.findIndex((p) => p.label === band.endLabel);
  if (band.startLabel !== band.endLabel || start < 0) {
    return { x1: band.startLabel, x2: band.endLabel };
  }
  // A single-point anomaly has no width on a category axis; stretch it to one neighbouring slot.
  if (end < points.length - 1) return { x1: band.startLabel, x2: points[end + 1].label };
  if (start > 0) return { x1: points[start - 1].label, x2: band.endLabel };
  return { x1: band.startLabel, x2: band.endLabel };
}

export function PerformanceView({ state }: PerformanceViewProps) {
  const [range, setRange] = useState<TimeRange>('1m');
  const streaming = useCortexStore((s) => s.streaming);

  const seriesData = formatTimeSeriesForRange(state, range);
  const anomalyBands = deriveAnomalyBands(seriesData);
  const ramPct = computeRamPct(state.metrics);
  const diskPct = computeDiskPct(state.metrics);
  const diskPrediction = computePredictedDiskDays(state);
  const ramForecast = computeRamForecast(state);

  const hardwareRows = [
    {
      label: 'CPU',
      pct: state.metrics.cpuPct,
      color: 'var(--color-series-1)',
      icon: Cpu,
      specs: [
        `Clock: ${state.metrics.cpuFreqGhz} GHz`,
        `Temp: ${state.metrics.cpuTempC}°C`,
        `Power: ${state.metrics.cpuPowerWatts} W`,
      ],
    },
    {
      label: 'RAM',
      pct: ramPct,
      color: ramPct > 75 ? 'var(--color-warn)' : 'var(--color-series-2)',
      icon: MemoryStick,
      specs: [
        `Used: ${state.metrics.ramUsedGb} GB`,
        `Cached: ${state.metrics.ramCachedGb} GB`,
        `Free: ${(state.metrics.ramTotalGb - state.metrics.ramUsedGb).toFixed(1)} GB`,
      ],
    },
    {
      label: 'GPU',
      pct: state.metrics.gpuPct,
      color: 'var(--color-series-4)',
      icon: Monitor,
      specs: [
        `VRAM: ${state.metrics.gpuVramUsedGb}/${state.metrics.gpuVramTotalGb} GB`,
        `Temp: ${state.metrics.gpuTempC}°C`,
        `Framerate: ${state.metrics.fps} FPS`,
      ],
    },
    {
      label: 'DISK',
      pct: diskPct,
      color: diskPct > 78 ? 'var(--color-warn)' : 'var(--color-series-4)',
      icon: HardDrive,
      specs: [
        `Read: ${state.metrics.diskReadMbps} MB/s`,
        `Write: ${state.metrics.diskWriteMbps} MB/s`,
        `SSD Health: ${state.metrics.ssdHealthPct}%`,
      ],
    },
  ];

  return (
    <div className="space-y-6">
      {/* Full Digital Twin DVR Replay Studio */}
      <DvrTimelinePlayer />

      {/* Timeframe Analytics (Recharts) */}
      <section className="rounded-2xl bg-surface/80 border border-white/[0.08] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <div className="flex items-center gap-2.5">
              <h3 className="text-base font-display font-semibold text-white">
                Time-Series Hardware Analytics
              </h3>
              <LivePulseIndicator live={streaming} />
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Inspect CPU, RAM, GPU, and Disk utilization curves across rolling windows
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Telemetry timeframe selector"
            className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white/[0.04] border border-white/[0.06]"
          >
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                role="tab"
                aria-selected={range === r.id}
                onClick={() => setRange(r.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  range === r.id
                    ? 'bg-accent-strong text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        <div className="h-[230px] w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={seriesData}
              margin={{ top: 10, right: 14, left: -16, bottom: 0 }}
            >
              <CartesianGrid stroke="color-mix(in srgb, var(--color-muted) 10%, transparent)" strokeDasharray="3 3" />
              <XAxis
                dataKey="label"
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
              <Tooltip content={<AnalyticsTooltip />} />
              {anomalyBands.map((band) => {
                const { x1, x2 } = bandAxisRange(seriesData, band);
                return (
                  <ReferenceArea
                    key={`${band.startLabel}-${band.endLabel}-${band.metric}`}
                    x1={x1}
                    x2={x2}
                    y1={0}
                    y2={100}
                    fill="var(--color-warn)"
                    fillOpacity={0.1}
                    stroke="var(--color-warn)"
                    strokeOpacity={0.4}
                    strokeDasharray="3 3"
                    ifOverflow="hidden"
                  />
                );
              })}
              <Area
                type="monotone"
                dataKey="cpu"
                stroke="var(--color-series-1)"
                fill="var(--color-series-1)"
                fillOpacity={0.14}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="ram"
                stroke="var(--color-series-2)"
                fill="var(--color-series-2)"
                fillOpacity={0.1}
                strokeWidth={2}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="gpu"
                stroke="var(--color-series-3)"
                fill="var(--color-series-3)"
                fillOpacity={0.08}
                strokeWidth={1.8}
                isAnimationActive={false}
              />
              <Area
                type="monotone"
                dataKey="disk"
                stroke="var(--color-series-4)"
                fill="var(--color-series-4)"
                fillOpacity={0.06}
                strokeWidth={1.6}
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-2 rounded-sm border border-dashed border-warn/60 bg-warn/10"
              aria-hidden="true"
            />
            {anomalyBands.length > 0
              ? `${anomalyBands.length} anomaly window${anomalyBands.length === 1 ? '' : 's'} shaded — ${anomalyBands
                  .map((b) => `${b.metric.toUpperCase()} peak ${b.peakValue}% at ${b.peakLabel}`)
                  .join(' · ')}`
              : 'No anomalous peaks in this window'}
          </span>
          <span className="font-mono">Anomaly = CPU, RAM or GPU more than 1σ above the window mean</span>
        </div>
      </section>

      {/* Detailed Hardware Bars + Digital Twin Predictive Forecasting */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <section
          aria-label="Subsystem Hardware Breakdown"
          className="xl:col-span-7 rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6 space-y-5"
        >
          <h3 className="text-base font-display font-semibold text-white">
            Subsystem Telemetry
          </h3>

          <div className="divide-y divide-white/[0.07]">
            {hardwareRows.map((row) => {
              const Icon = row.icon;
              return (
                <div key={row.label} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2 text-sm font-medium text-white">
                      <Icon className="w-4 h-4 text-slate-400" aria-hidden="true" />
                      {row.label}
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-white">
                      {row.pct}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-400">
                    {row.specs.map((spec) => (
                      <span key={spec}>{spec}</span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section
          aria-label="Predictive Digital Twin Forecasting"
          className="xl:col-span-5 rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-warn" aria-hidden="true" />
              <h3 className="text-base font-display font-semibold text-white">
                Digital Twin Predictive Forecast
              </h3>
            </div>

            <div className="py-3 border-y border-white/[0.07] space-y-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-slate-300">Memory Trajectory</span>
                <span
                  className={`font-mono tabular-nums text-xs font-semibold ${
                    ramForecast.minutesTo95Pct ? 'text-crit' : 'text-ok'
                  }`}
                >
                  {ramForecast.forecastText}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-slate-300">Disk C: Current Usage</span>
                <span className="font-mono tabular-nums text-lg font-semibold text-white">
                  {diskPrediction.currentPct}%
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-slate-300">Disk Predicted in 21 Days</span>
                <span
                  className={`font-mono tabular-nums text-lg font-semibold ${
                    diskPrediction.predictedPct >= 90 ? 'text-crit' : 'text-ok'
                  }`}
                >
                  {diskPrediction.predictedPct}%
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-slate-300">95% Disk Saturation Runway</span>
                <span className="font-mono tabular-nums text-sm font-medium text-warn">
                  {diskPrediction.daysUntilThreshold} days remaining
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Digital Twin forecasting extrapolates live heap leak rates and daily storage
              growth from historical snapshots. Resolving active leaks stabilizes RAM
              immediately.
            </p>
          </div>

          <div className="mt-5 pt-4 border-t border-white/[0.07] flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              Twin Snapshots Stored
            </span>
            <span className="text-white">{state.timelineSnapshots.length} frames</span>
          </div>
        </section>
      </div>
    </div>
  );
}
