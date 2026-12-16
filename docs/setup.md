# Setup Guide

Install CortexOS Mission Control on your machine and get the dashboard running, first with simulated telemetry, then with a real telemetry gateway, an AI provider of your choice and optional desktop execution.

## Prerequisites

- Node.js 20+ and Bun
- Git
- Optional: Windows 10/11 for real process, startup and shell actions
- Optional: an API key for Gemini, OpenRouter or NVIDIA NIM, or a local Ollama server

## 1. Install

```bash
git clone https://github.com/huri70459-png/cortexos-mission-control.git
cd cortexos-mission-control
bun install
```

## 2. Configure environment

Copy `.env.example` to `.env.local` and fill in only the sections you need. API keys are read on the server and never sent to the browser.

| Variable | Default | Purpose |
| --- | --- | --- |
| `AI_PROVIDER` | `gemini` | Copilot provider: `gemini`, `openrouter`, `nvidia` or `ollama` |
| `GEMINI_API_KEY` | — | Required when `AI_PROVIDER=gemini` |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model override |
| `OPENROUTER_API_KEY` | — | Required when `AI_PROVIDER=openrouter` |
| `OPENROUTER_MODEL` | `anthropic/claude-3.5-sonnet` | OpenRouter model override |
| `NVIDIA_API_KEY` | — | Required when `AI_PROVIDER=nvidia` |
| `NVIDIA_MODEL` | `meta/llama-3.1-70b-instruct` | NVIDIA NIM model override |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama server |
| `OLLAMA_MODEL` | `llama3.1:70b` | Ollama model override (no API key needed) |
| `LIBRARIAN_GATEWAY_URL` | `http://localhost:4319` | Telemetry gateway, and execution gateway unless overridden |
| `EXECUTION_GATEWAY_URL` | falls back to `LIBRARIAN_GATEWAY_URL` | Separate execution gateway URL; must be loopback |
| `GATEWAY_PIN` | — | PIN for protected execution actions (minimum 8 characters) |
| `EXECUTION_GATEWAY_PORT` | `4319` | Port for `gateway-server.ts` |
| `EXECUTION_AUDIT_LOG` | `~/.cortexos/execution-audit.jsonl` | Append-only execution audit trail |

Examples:

```env
# Local Ollama
AI_PROVIDER="ollama"
OLLAMA_MODEL="qwen2.5:14b"

# OpenRouter
AI_PROVIDER="openrouter"
OPENROUTER_API_KEY="your_openrouter_key"
OPENROUTER_MODEL="anthropic/claude-3.5-sonnet"
```

Generate a strong gateway PIN with `openssl rand -hex 16` and keep it out of git.

## 3. First run in five minutes

```bash
# Terminal 1 — telemetry (optional; without it the app simulates data)
bun run mock-gateway.ts

# Terminal 2 — dashboard
bun run dev
```

Open `http://localhost:3000`. You should see:

- Smart Scan with a health score and three action cards.
- Processes with live rows and the Execution Bridge panel showing **Gateway offline**.
- Copilot; the header shows the active model route or which variable is missing.

To exercise real desktop actions on Windows:

```bash
# Terminal 3 — privileged execution gateway
GATEWAY_PIN="your-long-pin" EXECUTION_GATEWAY_PORT=4320 bun run gateway-server.ts
```

Add `EXECUTION_GATEWAY_URL="http://localhost:4320"` to `.env.local`, restart `bun run dev`, then confirm the Processes panel shows **Connected**. If `GATEWAY_PIN` is also in the Next.js server environment, the app adds it to gateway requests automatically; otherwise enter it in the Execution Bridge panel before a protected action.

## 4. Production build

```bash
bun run clean
bun run build
bun run start
```

## 5. Verify your install

```bash
bun test
bunx tsc --noEmit
bun run lint
curl http://localhost:4319/api/metrics         # telemetry gateway, when running
curl http://localhost:4320/api/health          # execution gateway, when running
curl http://localhost:3000/api/copilot         # selected provider, model and configured flag
curl http://localhost:3000/api/execution       # gateway status and recent audit entries
```

A healthy execution gateway returns `"service":"cortexos-execution-gateway"`, its platform, whether a PIN is configured, and the action policy list. `GET /api/execution` from the app should return `200` with the same status and recent audit entries.

## Execution gateway security model

- Binds only to `127.0.0.1`; `/api/execution` refuses any non-loopback gateway URL.
- Accepts only allowlisted actions with strict target formats. Protected system processes are rejected.
- Uses `execFile` with fixed argv arrays; process names travel through environment variables, never shell strings.
- Rejects browser-origin and non-JSON requests, so a web page cannot drive the gateway directly.
- Requires `X-Execution-Pin` for elevated or destructive actions; missing PIN configuration refuses those actions.
- Writes each executed action to the audit log without the PIN. The browser reads recent entries through `/api/execution`.
- `clean_path` only accepts `user-temp` and deletes entries inside the OS temp directory, skipping locked items and refusing filesystem roots or directories containing the home directory.
