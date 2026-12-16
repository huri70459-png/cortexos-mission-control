# Setup Guide

Install CortexOS Mission Control on your machine and get the dashboard running, first with simulated telemetry and then with a real telemetry gateway.

## Prerequisites

- [Bun](https://bun.sh) 1.2 or newer (Node.js 20+ also works — swap `bun` for `npm`/`npx` equivalents)
- Optional: a `GEMINI_API_KEY` for live AI Copilot diagnostics

## Install

```bash
git clone https://github.com/huri70459-png/cortexos-mission-control.git
cd cortexos-mission-control
bun install
cp .env.example .env.local
```

Edit `.env.local`:

```env
GEMINI_API_KEY="your_gemini_api_key_here"
LIBRARIAN_GATEWAY_URL="http://localhost:4319"
```

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `GEMINI_API_KEY` | No | — | Enables live Copilot answers via Gemini. Without it the Copilot tab explains the key is missing. |
| `LIBRARIAN_GATEWAY_URL` | No | `http://localhost:4319` | Base URL of your local telemetry gateway. |
| `APP_URL` | No | — | Public URL of the hosted app, used for self-referential links. |

## First run (5 minutes)

1. Start the app:

   ```bash
   bun run dev
   ```

2. Open http://localhost:3000. The app opens on **Smart Scan** with a health score and up to three one-click actions — this works fully on simulated telemetry, no gateway needed.

3. (Optional) Add real telemetry. In a second terminal, start the included mock gateway that mimics Cortex Signal Desk:

   ```bash
   bun run mock-gateway.ts
   ```

   It serves `GET http://localhost:4319/api/metrics` with CPU, RAM, GPU, disk, network values, a rotating foreground app, and per-process connections (`chrome.exe`, `vscode.exe`, `discord.exe`).

4. Within about 2 seconds the **Live Pulse** indicator turns live and process rows in the **Processes** view start updating. Verify the bridge directly:

   ```bash
   curl -s http://localhost:3000/api/telemetry
   ```

   With the gateway up you get `{"source":"gateway","data":{...}}`; stop the mock server and you get `{"source":"mock","reason":"Gateway unreachable"}` with HTTP 503, and the app falls back to simulation.

## Production build

```bash
bun run build
bun run start
```

## Verifying your install

```bash
bunx tsc --noEmit   # types
bun run lint        # ESLint
bun test            # unit tests (lib/cortex-engine.test.ts)
bun run build       # production build
```

All four must pass; CI (`.github/workflows/ci.yml`) runs the same checks on every push.

## Connecting your own gateway

Point `LIBRARIAN_GATEWAY_URL` at any service that answers `GET /api/metrics` with JSON. See [Specs](specs.md) for the exact accepted field names (snake_case and camelCase both work), then restart the dev server so the env var is re-read.
