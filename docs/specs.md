# Specs

Reference for the contracts this app implements: gateway payloads, internal types, API routes and configuration.

## Telemetry gateway contract — `GET ${LIBRARIAN_GATEWAY_URL}/api/metrics`

The payload is described in `lib/telemetry-bridge.ts` (`GatewaySnapshot`). Accepted fields include `cpuPct`, `ramUsedGb`, `ramTotalGb`, `gpuPct`, `diskUsedPct`, `networkMbps`, `timestamp`/`capturedAt`, and a `processes` array whose entries may use aliases (`name`/`executable`/`processName`, `ramGb`/`memoryGb`, `cpuPct`/`cpu`). The bridge maps them into `SystemMetrics`; missing values fall back to the current snapshot.

`GET /api/telemetry`: `200 { source: 'gateway', snapshot }` when reachable; `503 { source: 'mock', reason }` otherwise, after a 3-second timeout.

## Execution action contract

```ts
type AgenticAction = {
  id: string;          // 1-80 chars: letters, digits, . _ : -
  type: 'kill_process' | 'set_process_priority' | 'disable_startup'
      | 'enable_startup' | 'clean_path' | 'empty_recycle_bin';
  target: string;      // process name, registry value name, 'user-temp', or recycled as 'recycle-bin'
  reason: string;      // 1-240 chars, recorded in the audit log
  confidence: number;  // 0-100, defaults to 80
  priority?: 'below_normal' | 'normal' | 'above_normal' | 'high'; // set_process_priority only
};
```

Client-supplied authority fields such as `requiresAdmin` or `requiresPin` are ignored; the gateway looks up policy from the action type.

| Type | Target | Risk | PIN required | Admin expected | Host |
| --- | --- | --- | --- | --- | --- |
| `kill_process` | process name, no path/shell characters | elevated | yes | yes | Windows |
| `set_process_priority` | process name | standard | no | no | Windows |
| `disable_startup` | StartupApproved value name | elevated | no | no | Windows |
| `enable_startup` | StartupApproved value name | elevated | no | no | Windows |
| `clean_path` | `user-temp` only | destructive | yes | no | any |
| `empty_recycle_bin` | ignored, normalized to `recycle-bin` | destructive | yes | no | Windows |

Protected system process names (`lsass.exe`, `csrss.exe`, `services.exe`, `winlogon.exe`, `svchost.exe`, `dwm.exe`, and similar) are rejected for process actions.

## Execution gateway contract (`gateway-server.ts`, default `127.0.0.1:4319`)

| Route | Method | Success | Failure |
| --- | --- | --- | --- |
| `/api/health` | GET | `200 { status:'ok', service:'cortexos-execution-gateway', platform, pinConfigured, actions }` | `405` wrong method |
| `/api/audit?limit=1..50` | GET | `200 { entries }` newest first | `405` |
| `/api/execute` | POST | `200 { actionId, success, output, timestamp, durationMs, platform }` | `400` invalid action · `403` origin, PIN required/invalid · `413` body > 32 KB · `415` not JSON · `501` unsupported platform · `503` PIN not configured · `500` execution error |

`/api/execute` requires `Content-Type: application/json`, rejects any request with an `Origin` header, and uses `X-Execution-Pin` for protected actions. The gateway binds only `127.0.0.1`. It validates actions itself and does not trust the proxy's result. Every action that reaches execution is written to the JSONL audit log: `{ id, timestamp, actionId, type, target, reason, confidence, success, output, durationMs, platform }`. PINs are never logged.

Commands use `child_process.execFile` with fixed executables and argv arrays:

- `kill_process`: `taskkill.exe /F /IM <name>.exe`
- `set_process_priority`: `powershell.exe` script reads `CORTEX_TARGET` and `CORTEX_PRIORITY` from the child environment
- startup toggle: `reg.exe add HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run /v <name> /t REG_BINARY /d 03…|02… /f`
- `empty_recycle_bin`: `powershell.exe` `Clear-RecycleBin -Force -ErrorAction Stop`
- `clean_path`: `cleanDirectoryContents` in Node; deletes entries inside the temp root, skips locked items, refuses filesystem roots and directories containing the home directory

## App API routes

| Route | Method | Success | Failure |
| --- | --- | --- | --- |
| `/api/copilot` | GET | `200 { provider, label, model, apiKeyEnv, configured, missingEnv? }` or `{ ..., error }` for invalid provider | — |
| `/api/copilot` | POST | `200 { analysis, provider, model }` | `400` empty question / bad JSON · `413` snapshot > 150k chars · `503` missing key or invalid provider config · `502` empty/invalid model output · `500` upstream error |
| `/api/telemetry` | GET | `200 { source:'gateway', snapshot }` | `503 { source:'mock', reason }` |
| `/api/execution` | GET | `200 { available:true, gateway, pinManagedByServer, recentExecutions }` | `503 { available:false, error, pinManagedByServer }` |
| `/api/execution` | POST | forwards gateway result and status | `400` invalid request/action · `503` gateway unreachable or non-loopback config · `501`/`403`/`502` forwarded from gateway |
| `/api/docs` | GET | `200` docs list or one doc | `400` invalid slug · `404` missing doc |
| `/api/metrics` | GET | `200` Prometheus text | — |

`/api/execution` resolves its target as `EXECUTION_GATEWAY_URL`, then `LIBRARIAN_GATEWAY_URL`, then `http://localhost:4319`. Only `http`/`https` loopback hosts (`localhost`, `127.0.0.1`, `::1`) are accepted. If `GATEWAY_PIN` is set on the Next.js server it is added as `X-Execution-Pin` when the request does not include a PIN.

## Copilot providers

`AI_PROVIDER` selects one of:

| Provider | Key variable | Model variable | Default model | Endpoint |
| --- | --- | --- | --- | --- |
| `gemini` (default) | `GEMINI_API_KEY` | `GEMINI_MODEL` | `gemini-3.5-flash-lite` | `@google/genai` interactions |
| `openrouter` | `OPENROUTER_API_KEY` | `OPENROUTER_MODEL` | `anthropic/claude-3.5-sonnet` | `https://openrouter.ai/api/v1/chat/completions` |
| `nvidia` | `NVIDIA_API_KEY` | `NVIDIA_MODEL` | `meta/llama-3.1-70b-instruct` | `https://integrate.api.nvidia.com/v1/chat/completions` |
| `ollama` | none | `OLLAMA_MODEL` | `llama3.1:70b` | `${OLLAMA_BASE_URL}/api/chat` (default `http://localhost:11434`) |

Requests time out after 20 seconds. Responses are parsed from JSON (code fences stripped) and validated: text fields present, confidence clamped to 0–100, findings/suggested actions capped, and `actionType` limited to `optimize_all`, `optimize_process`, `clean_storage`, `organize_desktop`, `disable_startup`. Provider error bodies are not returned to the browser.

## Metrics

- `cortexos_http_requests_total{route,method,status}` and duration histograms — Copilot, telemetry and execution routes.
- `cortexos_copilot_unavailable_total{reason}` — counter; reasons: `missing_api_key`, `empty_response`, `invalid_config`, `upstream_error`.
- `cortexos_telemetry_source_total{source}` — counter for gateway vs mock telemetry.
