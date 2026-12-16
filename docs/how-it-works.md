# How It Works

The data flow from your machine to the pixels on screen, in one pass.

## 1. Telemetry sources

Two sources feed the app, in priority order:

1. **Gateway** — `GET ${LIBRARIAN_GATEWAY_URL}/api/metrics` on port 4319. `mock-gateway.ts` serves a demo payload; the real Cortex Signal Desk serves live data in the same shape.
2. **Simulation** — `tickLiveTelemetry` in `lib/cortex-engine.ts` generates plausible changes when the gateway is unreachable, used by the DVR and demo experience.

`hooks/useRealTelemetry.ts` polls `/api/telemetry` every 2 seconds. `app/api/telemetry/route.ts` fetches the gateway with a 3-second timeout and `cache: 'no-store'`; on success it returns `{ source: 'gateway', snapshot }`, otherwise `{ source: 'mock', reason }` with HTTP 503. `mapGatewaySnapshot` in `lib/telemetry-bridge.ts` normalizes payload aliases into the internal metrics shape.

## 2. State

`stores/cortexStore.ts` (Zustand + persist) holds telemetry, processes, startup apps, rules, incidents, toasts, optimisation plan and UI state. `mergeCortexState` validates persisted data so an older saved shape cannot crash a view.

## 3. Engine

`lib/cortex-engine.ts` computes health scores, risk evaluations, optimisation plans, rule simulations, safe auto-decisions, DVR series and report content. Pure functions are unit-tested in `lib/cortex-engine.test.ts`.

## 4. Copilot request path

1. The Copilot view posts `{ question, snapshot, context }` to `/api/copilot`.
2. The route validates the request and snapshot size, then calls `runCopilotAnalysis` in `lib/ai-router.ts`.
3. The router reads `AI_PROVIDER` and selects a provider adapter:
   - **Gemini** — `@google/genai` interactions API with JSON schema output.
   - **OpenRouter** — `POST https://openrouter.ai/api/v1/chat/completions` with `response_format: json_object`.
   - **NVIDIA NIM** — `POST https://integrate.api.nvidia.com/v1/chat/completions` in the same OpenAI-compatible shape.
   - **Ollama** — `POST ${OLLAMA_BASE_URL}/api/chat` with `format: 'json'`, no API key.
4. Provider text is parsed and validated (`parseCopilotAnalysis`): required text fields, confidence 0–100, findings, and an `actionType` from the allowed set. Invalid output becomes a clean `invalid_response` error.
5. The route returns `{ analysis, provider, model }`. `GET /api/copilot` returns the active `{ provider, label, model, configured, missingEnv? }` without exposing keys.

Missing keys return 503 before any network call. Upstream failures return 500; empty or invalid model output returns 502. Each outcome increments the Prometheus counters exposed by `/api/metrics`.

## 5. Simulated actions and safety

Process, storage, desktop and startup changes in the main views are applied to the store by engine functions. Plans that change multiple items go through the review modal. `autoExecuteSafeDecisions` runs only actions with at least 95% confidence and low risk. These paths never touch the operating system.

## 6. Privileged execution path

Real actions use a separate, explicit bridge:

1. The operator clicks an action in **Processes → Execution Bridge**, reviews the confirmation and confirms.
2. `hooks/useAgenticExecution.ts` posts `{ action, pin? }` to `/api/execution`.
3. `app/api/execution/route.ts` validates the action with the shared policy in `lib/execution-types.ts`, resolves the gateway URL (`EXECUTION_GATEWAY_URL`, else `LIBRARIAN_GATEWAY_URL`), refuses anything that is not loopback, adds `GATEWAY_PIN` from the server environment when present, and forwards to `${gateway}/api/execute`. The PIN is never returned to the client.
4. `gateway-server.ts` (implemented in `lib/execution-gateway.ts`) re-validates the action, enforces JSON-only requests with no browser `Origin`, checks the PIN for protected actions, and dispatches:
   - Process and shell actions: `lib/execution-commands.ts` builds a fixed executable + argv command; `execFile` runs it with a 10-second timeout, no shell.
   - Cleanup: `cleanDirectoryContents` deletes entries inside the approved temp root, skipping locked items.
5. The gateway appends an audit entry (`~/.cortexos/execution-audit.jsonl` by default) with action, target, reason, output, duration and result. The browser refreshes `/api/execution`, which returns gateway health plus the latest audit entries.

The execution gateway is deliberately separate from `mock-gateway.ts`: the mock telemetry server cannot execute actions. On non-Windows hosts only the health/audit endpoints are useful; Windows-only actions return 501.

## 7. Observability

`lib/metrics.ts` keeps per-process counters/histograms and `GET /api/metrics` renders them as Prometheus text. Both Copilot routes and `/api/execution` record `cortexos_http_requests_total` and latency; Copilot also records `cortexos_copilot_unavailable_total{reason}`. Prometheus rules, SLOs, alerts and runbooks live under `monitoring/`.

## 8. Reports and docs

`lib/diagnostic-report.ts` renders a Markdown report of health, scan and incident state. `app/api/docs/route.ts` serves README, CHANGELOG and the five guides in `docs/`; slugs are validated so only markdown files in those locations are readable.
