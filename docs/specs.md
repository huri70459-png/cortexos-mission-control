# Specs

Reference for the contracts this app implements: gateway payload, internal types, API routes and configuration.

## Gateway contract — `GET ${LIBRARIAN_GATEWAY_URL}/api/metrics`

Any service that returns JSON in roughly this shape works. Field names are matched case-insensitively across snake_case and camelCase aliases (source of truth: `METRIC_KEYS` in `lib/telemetry-bridge.ts`).

```json
{
  "cpu_usage_pct": 52,
  "ram_total_gb": 32,
  "ram_used_gb": 21.4,
  "gpu_usage_pct": 31,
  "disk_total_gb": 1000,
  "disk_used_gb": 720,
  "net_down_mbps": 88,
  "net_up_mbps": 14,
  "active_foreground_app": "chrome.exe",
  "processes": [
    {
      "name": "chrome.exe",
      "ram_mb": 1830,
      "cpu_pct": 11.2,
      "connections": [
        { "ip": "142.250.183.14", "port": 443, "domain": "google.com",
          "bytes_sent": 5200000, "bytes_received": 21000000, "protocol": "TCP" }
      ]
    }
  ]
}
```

Rules the bridge applies:

- Unknown fields are ignored; missing fields leave the previous value in place.
- Numbers must be finite and `>= 0`; CPU/GPU cap at 100; used ≤ total for RAM and disk.
- Process RAM: `ram_gb` (direct) or `ram_mb` / `memory_mb` ÷ 1024.
- At most 8 `connections` per process become network endpoints; processes with no data are dropped.
- Respond within 3 seconds or the app route aborts and falls back to simulation.

## App API routes

| Route | Method | Success | Failure |
|---|---|---|---|
| `/api/telemetry` | GET | `200 {source: "gateway", data}` | `503 {source: "mock", reason: "Gateway unreachable" \| "Gateway returned <status>"}` |
| `/api/copilot` | POST | `200 {analysis}` | `400` empty question · `503` missing `GEMINI_API_KEY` · `502` empty model response · `500` upstream error |
| `/api/metrics` | GET | `200` Prometheus text format | — |

`/api/copilot` request body:

```json
{
  "question": "Why is my PC slow right now?",
  "snapshot": { "...live SystemMetrics + processes...": "" },
  "context": { "kind": "process | incident | plan-item", "targetId": "chrome", "label": "Chrome" }
}
```

Response (`analysis`) is JSON-schema-enforced: `summary`, `primaryCause`, `secondaryCause`, `confidencePct` (70–99), `potentialImprovement`, `findings[{component, usage, detail}]`, `suggestedActions[1–3]{id, label, description, actionType, targetId?, estimatedGain}`.

Valid `actionType` values everywhere in the app: `optimize_all`, `optimize_process`, `clean_storage`, `organize_desktop`, `disable_startup`.

## Core domain types

Full definitions live in `lib/cortex-types.ts`. The central ones:

- `SystemMetrics` — 19 fields: CPU (`cpuPct`, `cpuTempC`, `cpuFreqGhz`, `cpuPowerWatts`), RAM (`ramTotalGb`, `ramUsedGb`, `ramCachedGb`), GPU (`gpuPct`, `gpuVramUsedGb`, `gpuVramTotalGb`, `gpuTempC`), `fps`, disk (`diskTotalGb`, `diskUsedGb`, `diskReadMbps`, `diskWriteMbps`, `ssdHealthPct`), network (`networkDownMbps`, `networkUpMbps`).
- `CortexState` — metrics, `timeSeries` keyed by `TimeRange` (`1m|15m|1h|24h|7d`), `processes`, storage nodes/cleanup candidates/duplicates/desktop buckets, `startupApps`, `automationRules`, `alerts`, `incidents`, `activityLog`, `timelineSnapshots`.
- `ProcessEntry` — per-process usage, `children[]` (`ProcessChild`), `networkEndpoints[]`, risk evaluation, leak suspicion flag, `memoryTrendGb[]`, `optimized` flag.
- `OptimizationPlan` — `healthScoreBefore` / `healthScoreProjected`, `items[]` of kind `process | storage | startup | desktop` with per-item gains.
- `TimelineSnapshot` — one DVR frame: time label (12-hour), all metric readings, `healthScore`, markers (`cpu_spike | memory_leak | app_launch | system_update`), correlated events, incident window linkage.
- `Toast`, `CopilotContext`, `RuleSimulationResult`, `TelemetrySource` (`gateway | simulated`), `GoalMode` (`Balanced | Gaming Mode | Maximize Battery | Deep Focus`).

## Prometheus metrics

- `cortexos_http_requests_total{route, method, status}` — counter.
- `cortexos_http_request_duration_seconds{route, method}` — histogram, buckets 0.1…30 s.
- `cortexos_copilot_unavailable_total{reason}` — counter; reasons: `missing_api_key`, `empty_response`, `upstream_error`.

## Configuration

| Setting | Where | Values |
|---|---|---|
| `LIBRARIAN_GATEWAY_URL` | `.env.local` | Default `http://localhost:4319` |
| `GEMINI_API_KEY` | `.env.local` | Gemini API key; absent = Copilot returns 503 |
| Auto-execution confidence threshold | Startup & Rules UI | Fixed at ≥95%, safe actions only |
| Telemetry poll interval | `hooks/useRealTelemetry.ts` | 2 s |
| Gateway timeout | `app/api/telemetry/route.ts` | 3000 ms |
| Copilot timeout / retries | `app/api/copilot/route.ts` | 20 s, 2 attempts |
