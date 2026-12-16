# How It Works

The data flow from your machine to the pixels on screen, in one pass.

## 1. Telemetry sources

Two sources feed the app, in priority order:

1. **Gateway (real telemetry).** `app/api/telemetry/route.ts` is a server route that fetches `GET ${LIBRARIAN_GATEWAY_URL}/api/metrics` with a 3-second `AbortController` timeout and `cache: 'no-store'`. On success it returns `{ source: 'gateway', data }`. On any failure (unreachable, non-2xx) it returns `{ source: 'mock', reason }` with HTTP 503.
2. **Simulation.** `lib/cortex-engine.ts` generates the initial dataset (processes, storage, incidents, 96-frame timeline) and advances a simulation tick on every poll where the gateway is unavailable.

`hooks/useRealTelemetry.ts` polls `/api/telemetry` every 2 seconds, merges gateway data when present and otherwise triggers the simulation tick.

## 2. Normalization

Raw gateway payloads arrive in whatever shape the gateway uses. `lib/telemetry-bridge.ts` (`mapGatewaySnapshot`) normalizes them:

- Every metric is read from a list of aliases, so `cpu_usage_pct`, `cpu_pct`, `cpuPct` and `cpu` all map to `SystemMetrics.cpuPct` (see the `METRIC_KEYS` table in the file for the full list).
- Values are clamped: CPU/GPU percentages cap at 100, `ramUsedGb` cannot exceed `ramTotalGb`, `diskUsedGb` cannot exceed `diskTotalGb`, negatives are rejected.
- Process RAM accepts `ram_gb` directly or `ram_mb` / `memory_mb` (divided by 1024).
- Up to 8 `connections` per process become `NetworkEndpoint` objects (IP, port, optional domain, bytes sent/received, TCP/UDP).
- A top-level `active_foreground_app` (or camelCase variants) drives context-aware goal mode.

## 3. State

`stores/cortexStore.ts` (Zustand) is the single source of truth: metrics, time series per range, processes, storage, startup apps, automation rules, alerts, incidents, activity log, DVR snapshots, toasts, Copilot context and undo/redo history. State persists to `localStorage` and is migrated/validated on rehydration, so an older saved state cannot crash a newer view.

## 4. Analysis engine

`lib/cortex-engine.ts` holds the pure functions the UI calls:

- Health score from weighted factors (CPU, RAM, disk, boot, leaks).
- `buildOptimizationPlan` — ranks every recommended fix (process, storage, startup, desktop) into one plan with per-item and total projected gains.
- `computeSmartScanSummary` — reduces the whole state to the three Smart Scan action cards.
- Root-cause insight, "What changed" baseline comparison, risk scoring, and the rule simulator (tests a rule against a simulated 96% spike without mutating state).

All of these are unit-tested in `lib/cortex-engine.test.ts`.

## 5. AI Copilot

`POST /api/copilot` sends the operator's question plus the live telemetry snapshot to Gemini (`@google/genai`, model `gemini-3.5-flash-lite`, 20 s timeout, 2 retries) with a JSON schema enforced response: summary, primary/secondary cause, confidence, findings and 1–3 `suggestedActions` typed as `optimize_all | optimize_process | clean_storage | organize_desktop | disable_startup`. Clicking a process, incident or plan item adds an "Operator Focus" line so the answer targets the selection. Without `GEMINI_API_KEY` the route answers 503 and the UI says the key is missing — nothing else degrades.

## 6. Actions & safety

Actions are applied in this order: plan proposed → (opt-in) pre-execution review modal → apply with per-item gains and health projection → toast with Undo. Undo/redo history covers optimizations, cleanups, startup disables and rule executions. Confidence-based auto-execution (opt-in in Startup & Rules) runs only "safe" actions (cleanup / startup disable) at ≥95% confidence and logs every run to Activity.

## 7. Observability

`lib/metrics.ts` keeps per-process counters/histograms and `GET /api/metrics` renders them as Prometheus text. The Copilot route records `cortexos_http_requests_total`, `cortexos_http_request_duration_seconds` and `cortexos_copilot_unavailable_total{reason}` (missing_api_key / empty_response / upstream_error). `monitoring/` ships the SLO, Prometheus alerts/rules, a Grafana dashboard JSON and runbooks.

## 8. Diagnostic reports

`lib/diagnostic-report.ts` serializes the current state (health, Smart Scan summary, factors, processes, incidents, recommendations) to Markdown and the Command Center's **Export Report** button downloads it as a `.md` file.
