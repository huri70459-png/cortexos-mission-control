# Troubleshooting

Symptoms, causes and fixes, most common first.

## "Live Pulse" is not live / data never changes

The app is running on simulated telemetry because the gateway is unreachable.

1. Check the gateway directly:
   ```bash
   curl -s http://localhost:4319/api/metrics
   ```
2. If nothing answers, start the mock gateway (`bun run mock-gateway.ts`) or your own gateway, then confirm the app route:
   ```bash
   curl -s http://localhost:3000/api/telemetry
   ```
   - `"source":"gateway"` → the feed is working; give it up to 2 seconds (poll interval) to show in the UI.
   - `503 {"source":"mock", ...}` → read the `reason`: `Gateway unreachable` (nothing on the port) or `Gateway returned <status>` (gateway responded with an error).
3. If your gateway is on another host/port, set `LIBRARIAN_GATEWAY_URL` in `.env.local` and **restart** `bun run dev` — env vars are read once at startup.
4. The gateway must answer within 3 seconds or the app route aborts.

## Process rows / foreground app don't update while other metrics do

Gateway data only updates a process when the payload includes `ram_gb`/`ram_mb`, `cpu_pct`, or `connections` for it, and the name or `executable` must match what the app already has (for the mock gateway: `chrome.exe`, `vscode.exe`, `discord.exe`). See [Specs](specs.md#gateway-contract---get-librarian_gateway_urlapimetrics).

## Copilot says the API key is missing

`GEMINI_API_KEY` is not set (HTTP 503). Add it to `.env.local` and restart the dev server. This is the only feature that needs it — everything else works without it.

## Copilot gives an error instead of a diagnosis

Check `/api/metrics` for `cortexos_copilot_unavailable_total{reason}`:
- `upstream_error` — Gemini call failed (quota, network, bad key). The route retries once before failing.
- `empty_response` — model returned nothing; retry the question.
- Requests time out at 20 seconds.

## Telemetry graph looks stale or stuck after loading the app

Old state is persisted in `localStorage`. It is migrated/validated on load, but if a chart freezes, do a hard reload (the store rehydrates) or clear site data in DevTools → Application → Local Storage.

## Stale build after pulling new code

A leftover `.next` cache can break `bun run build`. Clear it and rebuild:

```bash
bun run clean
bun run build
```

## Undo didn't reverse an action

Undo covers optimizations, cleanups, startup disables, desktop organization and rule executions. It does not cover incident status changes or resolved-by-timeout alerts. If a toast has no Undo button, the action type isn't undoable.

## Auto-execution didn't run my rule

Auto-execution is opt-in (toggle in Startup & Rules), fires only at ≥95% decision confidence, and only for safe actions (cleanup / startup disable). Lower-confidence items land as "Review" decisions you approve manually. Use the Rule Simulator to check whether the rule would trigger at all.

## Health / quality checks

```bash
bunx tsc --noEmit   # types
bun run lint        # lint
bun test            # unit tests
bun run build       # production build
```

If CI is red, run these locally first — CI runs exactly these four.

## Still stuck

Open an issue at https://github.com/huri70459-png/cortexos-mission-control/issues with the `/api/telemetry` response and the output of the failing check command.
