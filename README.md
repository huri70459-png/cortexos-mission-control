# CortexOS Mission Control

A local-first desktop observability and optimization dashboard built with Next.js 15, React 19, Tailwind CSS v4, Zustand and Framer Motion. It provides real-time telemetry, process risk analysis, digital-twin DVR playback, automation rules and an AI Copilot.

## Documentation

Full docs live in [`docs/`](docs/):

| Page | What it covers |
|---|---|
| [Setup guide](docs/setup.md) | Install, configuration, first success in 5 minutes, production build |
| [How it works](docs/how-it-works.md) | The full data flow: gateway → bridge → store → engine → UI |
| [Features](docs/features.md) | What every view and cross-cutting feature does |
| [Specs](docs/specs.md) | Gateway payload contract, API routes, core types, Prometheus metrics |
| [Troubleshooting](docs/troubleshooting.md) | Symptom → cause → fix for the common problems |
| [Changelog](CHANGELOG.md) | User-facing changes per release |

## Features

### Smart Scan landing view
A single health gauge and three one-click actions (Free Memory, Speed Up Boot, Investigate Leaks) instead of a dense dashboard; "All Systems Go" when nothing is pending.

### Contextual AI Copilot
- Click a process, incident or optimization plan item to pre-fill Copilot with a scoped diagnostic prompt.
- `/api/copilot` uses Google GenAI with JSON schema enforcement and returns a clear error when `GEMINI_API_KEY` is not set.
- Telemetry and degraded responses are instrumented and exposed as Prometheus metrics at `/api/metrics`.

### Model-agnostic Copilot router
`lib/ai-router.ts` routes Copilot analysis to **Gemini**, **OpenRouter**, **NVIDIA NIM** or a **local Ollama** model. Pick one with `AI_PROVIDER`; each provider has its own key and model override. The Copilot header shows the active model route, and every provider response is validated against the same Copilot JSON contract before it reaches the UI.

### Privileged execution bridge
The **Processes** view includes an **Execution Bridge** panel. When the local `gateway-server.ts` is running, confirmed actions (end process, change priority, toggle startup approval, clean user temp, empty Recycle Bin) execute on the desktop instead of only being simulated. Actions are allowlisted and validated on both the app server and gateway, PIN-protected when elevated or destructive, run through fixed argv commands without a shell, and appended to a JSONL audit log. The browser talks only to `/api/execution`; the gateway stays on `127.0.0.1:4319`.

### Digital Twin & DVR Playback
- Scrub through historical system states with the timeline DVR.
- Telemetry charts shade anomaly windows that correlate spikes with incidents.

### Local-First Telemetry Bridge
- `app/api/telemetry` proxies requests to a local gateway (default `http://localhost:4319/api/metrics`, overridden by `LIBRARIAN_GATEWAY_URL`) with a 3-second timeout.
- `lib/telemetry-bridge.ts` maps snake_case and camelCase payloads (CPU, RAM, GPU, disk, network and process usage) to the internal `SystemMetrics` type, with value clamping and MB-to-GB conversion for process RAM.
- If the gateway is unreachable or returns invalid data, the app falls back to simulated telemetry.

### Automation & Simulation
- Rule Simulator tests an automation rule against a simulated 96% metric spike without mutating state.
- Confidence-based auto-execution (opt-in in Startup & Rules) applies safe cleanup/startup actions at 95%+ confidence and logs them to Activity.
- Undo/redo history tracks optimizations, cleanups and rule executions with toast notifications; a pre-execution review modal shows every action and its projected health gain before applying.

### UI & Accessibility
- Framer Motion micro-interactions for optimized states and button feedback, disabled under `prefers-reduced-motion`.
- Visible focus rings, 44px touch targets for coarse pointers and global shortcuts: `Cmd/Ctrl+K` opens Copilot, `Space` toggles DVR playback, `Esc` clears input or closes overlays.

## Tech Stack

- Next.js 15 (App Router), React 19
- Tailwind CSS v4
- Zustand with custom persistence and history
- Recharts and React Flow
- Framer Motion (`motion/react`)
- Bun test runner, ESLint, TypeScript strict mode
- `@google/genai` for Gemini, plus a shared OpenAI-compatible/Ollama router (`lib/ai-router.ts`)
- `gateway-server.ts` — localhost privileged execution gateway (`node:http`, `child_process.execFile`, JSONL audit log)

## Getting Started

### Prerequisites
- Bun 1.2+ (Node.js 20+ also works for the app)
- Optional: an API key for one Copilot provider (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`), or a local Ollama server
- Optional for real desktop actions: Windows 10/11 and `GATEWAY_PIN` (8+ characters)

### Installation

```bash
git clone https://github.com/huri70459-png/cortexos-mission-control.git
cd cortexos-mission-control
bun install
cp .env.example .env.local
```

`.env.local`:

```env
AI_PROVIDER="gemini"          # or openrouter | nvidia | ollama
GEMINI_API_KEY="your_key_here"
LIBRARIAN_GATEWAY_URL="http://localhost:4319"
GATEWAY_PIN="use-a-long-random-pin"
```

Provider variables: `OPENROUTER_API_KEY` + `OPENROUTER_MODEL`, `NVIDIA_API_KEY` + `NVIDIA_MODEL`, or `OLLAMA_BASE_URL` + `OLLAMA_MODEL` (no key). See [docs/setup.md](docs/setup.md) for the full table.

### Running the App

Simulated telemetry:

```bash
bun run dev
```

Open http://localhost:3000.

With a local gateway:

1. Start a gateway on port 4319 exposing `/api/metrics`, or run the included mock server:
   ```bash
   bun run mock-gateway.ts
   ```
2. Start the app with `bun run dev`.
3. Watch the Live Pulse indicator and the Processes view; `chrome.exe`, `vscode.exe` and `discord.exe` values update every 2 seconds while the gateway is reachable. Requests to `/api/telemetry` return `200` with `source: "gateway"`. Stop the mock server to see the fallback to simulated telemetry.

With real desktop actions (Windows):

```bash
GATEWAY_PIN="use-a-long-random-pin" EXECUTION_GATEWAY_PORT=4320 bun run gateway-server.ts
```

Set `EXECUTION_GATEWAY_URL="http://localhost:4320"` in `.env.local` when the mock gateway (or another telemetry server) already occupies port 4319. If `GATEWAY_PIN` is also present in the Next.js server environment, `/api/execution` adds it automatically; otherwise the Execution Bridge panel asks for the PIN before a protected action. The mock gateway only serves telemetry — it does not execute anything.

## Testing & Quality

```bash
bunx tsc --noEmit
bun run lint
bun test
bun run build
```

Prometheus tooling (optional):

```bash
promtool check config monitoring/prometheus.yml
promtool check rules monitoring/alerts.yml
```

## Troubleshooting

Start with [docs/troubleshooting.md](docs/troubleshooting.md). Quick checks:

- **Data never changes** — the gateway is down; `curl -s http://localhost:3000/api/telemetry` tells you why.
- **Copilot errors** — the configured provider's API key is missing or the provider failed; check `GET /api/copilot` and `/api/metrics` for `cortexos_copilot_unavailable_total`.
- **Execution Bridge offline** — start `bun run gateway-server.ts` and refresh; see [docs/troubleshooting.md](docs/troubleshooting.md).
- **Build fails after pulling** — run `bun run clean && bun run build`.

## Architecture Highlights

- `lib/cortex-engine.ts` contains pure state-transform functions tested in `lib/cortex-engine.test.ts`.
- `stores/cortexStore.ts` is the single source of truth for telemetry, history, toasts, Copilot context and DVR state.
- `hooks/useRealTelemetry.ts` polls `/api/telemetry` every 2 seconds and feeds real metrics to the store, falling back to the simulation tick when the gateway is unavailable.
- `lib/ai-router.ts` owns provider selection, request shaping, timeouts and response validation for Copilot.
- `lib/execution-types.ts` is the shared action allowlist/policy and validator; `lib/execution-gateway.ts` implements the localhost gateway, command dispatch, cleanup and audit log. `app/api/execution/route.ts` is the only browser-facing entry point and refuses non-loopback gateway URLs.
- `monitoring/` holds SLOs, Prometheus alerts, dashboards and runbooks for the Copilot API.
