# Troubleshooting

Symptoms, causes and fixes, most common first.

## "Live Pulse" is not live / data never changes

The app is running on simulated telemetry because the gateway is unreachable.

1. Check `curl http://localhost:4319/api/metrics`.
2. Check `GET /api/telemetry` in the browser or network tab.
   - `503 {"source":"mock", ...}` → read the `reason`: `Gateway unreachable` (nothing on the port) or `Gateway returned <status>` (gateway responded with an error)
   - `200 {"source":"gateway", ...}` → data is arriving; the next poll updates the UI within 2 seconds.
3. If `LIBRARIAN_GATEWAY_URL` points at another host, confirm it is reachable from the Next.js server and returns the expected payload shape (`docs/specs.md`).

## Copilot gives an error instead of a diagnosis

- Open **Copilot**: the header names the active provider/model or the missing environment variable.
- `GET /api/copilot` returns the selected provider and `configured` flag without exposing keys.
- `503 missing_api_key` — set the key named in the message (`GEMINI_API_KEY`, `OPENROUTER_API_KEY` or `NVIDIA_API_KEY`) and restart the dev server. With `AI_PROVIDER=ollama` no key is needed.
- `503 invalid_config` — `AI_PROVIDER` is unknown or `OLLAMA_BASE_URL` is malformed. Use `gemini`, `openrouter`, `nvidia` or `ollama`.
- `500 upstream_error` — the provider rejected the request (quota, bad key, unavailable model, network, timeout). The message names the provider and HTTP status; check the model variable.
- `502 empty_response` — the model returned empty or non-contract JSON. Retry, or switch to a stronger model for the selected provider.
- `500 Could not reach Ollama` — run `ollama serve`, confirm `OLLAMA_BASE_URL`, and pull the model named by `OLLAMA_MODEL`.
- `cortexos_copilot_unavailable_total{reason}` in `/api/metrics` counts each failure category.

## Execution Bridge says "Gateway offline"

The app could not reach the local execution gateway.

1. Start it: `GATEWAY_PIN="your-long-pin" bun run gateway-server.ts`.
2. Check `curl http://localhost:4319/api/health`. It must return `"service":"cortexos-execution-gateway"`. If it returns `404` or telemetry JSON, that port is occupied by another gateway (for example `mock-gateway.ts`). Run the execution gateway on another port and set the app's URL:

   ```bash
   GATEWAY_PIN="your-long-pin" EXECUTION_GATEWAY_PORT=4320 bun run gateway-server.ts
   # .env.local
   EXECUTION_GATEWAY_URL="http://localhost:4320"
   ```

3. `LIBRARIAN_GATEWAY_URL` and `EXECUTION_GATEWAY_URL` must point to localhost. The app refuses non-loopback execution URLs by design.
4. A cloud-hosted preview cannot reach a gateway on your own PC. Run the app locally on the desktop for real actions.

## Execution Bridge buttons are disabled or return 403/501/503

- **Connected on linux/macOS, buttons disabled** — process, startup and shell actions are implemented for Windows only. `/api/execute` returns `501 unsupported_platform` elsewhere.
- **`403 pin_required` / `invalid_pin`** — the action needs the PIN. Either set `GATEWAY_PIN` in the Next.js environment too (the app adds it automatically) or type it into the panel's Execution PIN field. The PIN is at least 8 characters.
- **`503 pin_not_configured`** — the gateway was started without `GATEWAY_PIN`. Restart it with a PIN of 8+ characters.
- **`403 forbidden_origin`** — the gateway refuses browser-origin requests. Call it through `/api/execution`, not directly from a web page.
- **`400 invalid_action`** — the target failed validation (path characters, protected system process, unsupported cleanup target, missing reason). Use a plain process name such as `chrome.exe`.
- **`500` / action reports failure** — read the output shown inline and in Recent executions. A process may have exited already, the task may need an elevated gateway shell, or a file may be locked. `clean_path` skips locked temp items and reports the count.

## Audit list is empty after running an action

The gateway appends to `EXECUTION_AUDIT_LOG` (default `~/.cortexos/execution-audit.jsonl`). Check that the gateway process can write that directory. Entries appear newest first after the panel refreshes; `/api/execution` returns the latest eight and `/api/audit?limit=50` on the gateway returns up to fifty.

## Frontend styles or build cache look stale

Run `bun run clean` then restart the dev server or rebuild. A production build overwrites `.next`; restart the dev server after building.

## Type or lint failures

Run `bunx tsc --noEmit` and `bun run lint`. The test suite is `bun test`; it includes router and execution-gateway tests that use temporary directories and an ephemeral localhost port.
