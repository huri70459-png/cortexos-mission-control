import type { NetworkEndpoint, SystemMetrics } from './cortex-types';

export type GatewayProcessUpdate = {
  name?: string;
  executable?: string;
  ramGb?: number;
  cpuPct?: number;
  networkEndpoints?: NetworkEndpoint[];
};

export type GatewaySnapshot = {
  metrics: Partial<SystemMetrics>;
  processes: GatewayProcessUpdate[];
  foregroundApp: string | null;
};

const METRIC_KEYS: Array<{
  field: keyof SystemMetrics;
  keys: string[];
  min?: number;
}> = [
  { field: 'cpuPct', keys: ['cpu_usage_pct', 'cpuUsagePct', 'cpu_pct', 'cpuPct', 'cpu'], min: 0 },
  { field: 'cpuTempC', keys: ['cpu_temp_c', 'cpuTempC', 'cpu_temp'], min: 0 },
  { field: 'cpuFreqGhz', keys: ['cpu_freq_ghz', 'cpuFreqGhz', 'cpu_freq'], min: 0 },
  { field: 'cpuPowerWatts', keys: ['cpu_power_watts', 'cpuPowerWatts', 'cpu_power'], min: 0 },
  { field: 'ramTotalGb', keys: ['ram_total_gb', 'ramTotalGb', 'memory_total_gb'], min: 0 },
  { field: 'ramUsedGb', keys: ['ram_used_gb', 'ramUsedGb', 'memory_used_gb'], min: 0 },
  { field: 'ramCachedGb', keys: ['ram_cached_gb', 'ramCachedGb'], min: 0 },
  { field: 'gpuPct', keys: ['gpu_usage_pct', 'gpuUsagePct', 'gpu_pct', 'gpuPct', 'gpu'], min: 0 },
  { field: 'gpuVramUsedGb', keys: ['gpu_vram_used_gb', 'gpuVramUsedGb', 'vram_used_gb'], min: 0 },
  { field: 'gpuVramTotalGb', keys: ['gpu_vram_total_gb', 'gpuVramTotalGb', 'vram_total_gb'], min: 0 },
  { field: 'gpuTempC', keys: ['gpu_temp_c', 'gpuTempC', 'gpu_temp'], min: 0 },
  { field: 'fps', keys: ['fps'], min: 0 },
  { field: 'diskTotalGb', keys: ['disk_total_gb', 'diskTotalGb'], min: 0 },
  { field: 'diskUsedGb', keys: ['disk_used_gb', 'diskUsedGb'], min: 0 },
  { field: 'diskReadMbps', keys: ['disk_read_mbps', 'diskReadMbps'], min: 0 },
  { field: 'diskWriteMbps', keys: ['disk_write_mbps', 'diskWriteMbps'], min: 0 },
  { field: 'ssdHealthPct', keys: ['ssd_health_pct', 'ssdHealthPct'], min: 0 },
  { field: 'networkDownMbps', keys: ['net_down_mbps', 'network_down_mbps', 'networkDownMbps'], min: 0 },
  { field: 'networkUpMbps', keys: ['net_up_mbps', 'network_up_mbps', 'networkUpMbps'], min: 0 },
];

function readNumber(source: Record<string, unknown>, keys: string[], min = 0): number | undefined {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= min) {
      return value;
    }
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function mapGatewaySnapshot(raw: unknown): GatewaySnapshot {
  if (!isRecord(raw)) return { metrics: {}, processes: [], foregroundApp: null };

  const rawForeground =
    raw.active_foreground_app ?? raw.activeForegroundApp ?? raw.foreground_app ?? raw.foregroundApp;
  const foregroundApp =
    typeof rawForeground === 'string' && rawForeground.trim().length > 0
      ? rawForeground.trim()
      : null;

  const source = isRecord(raw.metrics) ? raw.metrics : raw;
  const metrics: Partial<SystemMetrics> = {};
  for (const spec of METRIC_KEYS) {
    const value = readNumber(source, spec.keys, spec.min);
    if (value !== undefined) metrics[spec.field] = value;
  }

  if (metrics.cpuPct !== undefined) metrics.cpuPct = Math.round(Math.min(100, metrics.cpuPct));
  if (metrics.gpuPct !== undefined) metrics.gpuPct = Math.round(Math.min(100, metrics.gpuPct));
  if (metrics.ramTotalGb !== undefined && metrics.ramTotalGb > 0 && metrics.ramUsedGb !== undefined) {
    metrics.ramUsedGb = Math.min(metrics.ramUsedGb, metrics.ramTotalGb);
  }
  if (metrics.diskTotalGb !== undefined && metrics.diskTotalGb > 0 && metrics.diskUsedGb !== undefined) {
    metrics.diskUsedGb = Math.min(metrics.diskUsedGb, metrics.diskTotalGb);
  }

  const rawProcesses = Array.isArray(raw.processes)
    ? raw.processes
    : Array.isArray(source.processes)
      ? source.processes
      : [];
  const processes: GatewayProcessUpdate[] = [];
  for (const item of rawProcesses) {
    if (!isRecord(item)) continue;
    const name = typeof item.name === 'string' ? item.name : undefined;
    const executable = typeof item.executable === 'string' ? item.executable : undefined;
    const ramMb = readNumber(item, ['ram_mb', 'ramMb', 'memory_mb'], 0);
    const ramGbDirect = readNumber(item, ['ram_gb', 'ramGb'], 0);
    const cpuPct = readNumber(item, ['cpu_pct', 'cpuPct', 'cpu_usage_pct', 'cpu'], 0);
    const update: GatewayProcessUpdate = { name, executable };
    if (ramGbDirect !== undefined) update.ramGb = ramGbDirect;
    else if (ramMb !== undefined) update.ramGb = ramMb / 1024;
    if (cpuPct !== undefined) update.cpuPct = Math.min(100, cpuPct);
    const rawConnections = Array.isArray(item.connections) ? item.connections : [];
    const endpoints: NetworkEndpoint[] = rawConnections
      .slice(0, 8)
      .map((conn: unknown, idx: number): NetworkEndpoint => {
        const c = isRecord(conn) ? conn : {};
        const protocol = c.protocol === 'UDP' ? 'UDP' : 'TCP';
        return {
          id: `${(name ?? executable ?? 'proc').toLowerCase()}-net-${idx}`,
          ip: typeof c.ip === 'string' ? c.ip : '0.0.0.0',
          port: typeof c.port === 'number' && c.port >= 0 ? c.port : 0,
          domain: typeof c.domain === 'string' ? c.domain : undefined,
          bytesSent: typeof c.bytes_sent === 'number' && c.bytes_sent >= 0 ? c.bytes_sent : 0,
          bytesReceived:
            typeof c.bytes_received === 'number' && c.bytes_received >= 0 ? c.bytes_received : 0,
          protocol,
        };
      });

    if (endpoints.length > 0) update.networkEndpoints = endpoints;
    if (update.ramGb !== undefined || update.cpuPct !== undefined || update.networkEndpoints) {
      processes.push(update);
    }
  }

  return { metrics, processes, foregroundApp };
}

export function mapGatewayMetrics(raw: unknown): Partial<SystemMetrics> {
  return mapGatewaySnapshot(raw).metrics;
}
