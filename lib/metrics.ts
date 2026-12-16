const HISTOGRAM_BUCKETS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30] as const;

interface HistogramState {
  counts: number[];
  sum: number;
  count: number;
}

interface MetricsState {
  requests: Map<string, number>;
  durations: Map<string, HistogramState>;
  copilotUnavailable: Map<string, number>;
}

const GLOBAL_KEY = Symbol.for('cortexos.metrics');

function createState(): MetricsState {
  return {
    requests: new Map(),
    durations: new Map(),
    copilotUnavailable: new Map(),
  };
}

function getState(): MetricsState {
  const holder = globalThis as unknown as Record<symbol, MetricsState | undefined>;
  if (!holder[GLOBAL_KEY]) {
    holder[GLOBAL_KEY] = createState();
  }
  return holder[GLOBAL_KEY]!;
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels: Record<string, string>): string {
  const entries = Object.entries(labels).map(
    ([key, value]) => `${key}="${escapeLabelValue(value)}"`,
  );
  return entries.length > 0 ? `{${entries.join(',')}}` : '';
}

export function recordHttpRequest(
  route: string,
  method: string,
  status: number,
  durationSeconds: number,
): void {
  const state = getState();
  const requestKey = JSON.stringify([route, method, String(status)]);
  state.requests.set(requestKey, (state.requests.get(requestKey) ?? 0) + 1);

  const durationKey = JSON.stringify([route, method]);
  const histogram = state.durations.get(durationKey) ?? {
    counts: HISTOGRAM_BUCKETS.map(() => 0),
    sum: 0,
    count: 0,
  };
  const safeDuration = Number.isFinite(durationSeconds) && durationSeconds >= 0 ? durationSeconds : 0;
  HISTOGRAM_BUCKETS.forEach((bucket, index) => {
    if (safeDuration <= bucket) histogram.counts[index] += 1;
  });
  histogram.sum += safeDuration;
  histogram.count += 1;
  state.durations.set(durationKey, histogram);
}

export function recordCopilotUnavailable(reason: string): void {
  const state = getState();
  state.copilotUnavailable.set(reason, (state.copilotUnavailable.get(reason) ?? 0) + 1);
}

export function resetMetrics(): void {
  const holder = globalThis as unknown as Record<symbol, MetricsState | undefined>;
  holder[GLOBAL_KEY] = createState();
}

export function renderMetrics(): string {
  const state = getState();
  const lines: string[] = [];

  lines.push('# HELP cortexos_http_requests_total Total HTTP requests handled by CortexOS routes.');
  lines.push('# TYPE cortexos_http_requests_total counter');
  for (const [key, value] of state.requests) {
    const [route, method, status] = JSON.parse(key) as [string, string, string];
    lines.push(
      `cortexos_http_requests_total${formatLabels({ route, method, status })} ${value}`,
    );
  }

  lines.push('# HELP cortexos_http_request_duration_seconds HTTP request latency in seconds.');
  lines.push('# TYPE cortexos_http_request_duration_seconds histogram');
  for (const [key, histogram] of state.durations) {
    const [route, method] = JSON.parse(key) as [string, string];
    HISTOGRAM_BUCKETS.forEach((bucket, index) => {
      lines.push(
        `cortexos_http_request_duration_seconds_bucket${formatLabels({
          route,
          method,
          le: String(bucket),
        })} ${histogram.counts[index]}`,
      );
    });
    lines.push(
      `cortexos_http_request_duration_seconds_bucket${formatLabels({
        route,
        method,
        le: '+Inf',
      })} ${histogram.count}`,
    );
    lines.push(
      `cortexos_http_request_duration_seconds_sum${formatLabels({ route, method })} ${histogram.sum}`,
    );
    lines.push(
      `cortexos_http_request_duration_seconds_count${formatLabels({ route, method })} ${histogram.count}`,
    );
  }

  lines.push(
    '# HELP cortexos_copilot_unavailable_total Copilot requests degraded because a dependency was unavailable.',
  );
  lines.push('# TYPE cortexos_copilot_unavailable_total counter');
  for (const [reason, value] of state.copilotUnavailable) {
    lines.push(`cortexos_copilot_unavailable_total${formatLabels({ reason })} ${value}`);
  }

  return `${lines.join('\n')}\n`;
}
