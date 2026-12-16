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
- `@google/genai` for Copilot

## Getting Started

### Prerequisites
- Bun 1.2+ (Node.js 20+ also works for the app)
- Optional: `GEMINI_API_KEY` for live Copilot diagnostics

### Installation

```bash
git clone https://github.com/huri70459-png/cortexos-mission-control.git
cd cortexos-mission-control
bun install
cp .env.example .env.local
```

`.env.local`:

```env
GEMINI_API_KEY="your_gemini_api_key_here"
LIBRARIAN_GATEWAY_URL="http://localhost:4319"
```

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
- **Copilot errors** — `GEMINI_API_KEY` missing or quota exhausted; see `/api/metrics` for `cortexos_copilot_unavailable_total`.
- **Build fails after pulling** — run `bun run clean && bun run build`.

## Architecture Highlights

- `lib/cortex-engine.ts` contains pure state-transform functions tested in `lib/cortex-engine.test.ts`.
- `stores/cortexStore.ts` is the single source of truth for telemetry, history, toasts, Copilot context and DVR state.
- `hooks/useRealTelemetry.ts` polls `/api/telemetry` every 2 seconds and feeds real metrics to the store, falling back to the simulation tick when the gateway is unavailable.
- `monitoring/` holds SLOs, Prometheus alerts, dashboards and runbooks for the Copilot API.
