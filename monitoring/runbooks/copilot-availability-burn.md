# Runbook: Copilot availability burn (`CortexCopilotAvailabilityFastBurn`, `CortexCopilotAvailabilitySlowBurn`)

## Summary
POST /api/copilot is returning 5xx responses fast enough to exhaust the 28-day 99.5% availability error budget.
Fast burn: 5xx ratio above 7.2% over 1h and 5m (budget gone in under 2 days). Slow burn: above 3% over 6h and 30m.

## Impact
Operators cannot get live AI Copilot diagnostics. The UI falls back to its built-in local analysis, so the dashboard and Optimization Plan still work; only contextual Copilot answers are degraded.

## Dashboards
- CortexOS Copilot SLO: `monitoring/dashboards/cortexos-copilot.json` (import in Grafana, datasource Prometheus)
- Key panels: request rate by status, availability (1h), burn rate (1h), degraded responses by reason.

## Diagnosis
1. Check which reason is incrementing:
   `curl -s http://localhost:3000/api/metrics | grep cortexos_copilot_unavailable_total`
2. Check recent status codes:
   `curl -s http://localhost:3000/api/metrics | grep 'cortexos_http_requests_total.*status="5'`
3. Verify the API key is present (never print its value):
   `test -n "$GEMINI_API_KEY" && echo configured || echo missing`
4. Check upstream Gemini status and the latest server logs for `upstream_error` / timeout messages. Requests time out after 20s with one retry (jittered).

## Mitigation
- `reason="missing_api_key"`: set `GEMINI_API_KEY` in `.env.local` (or the deployment secret) and restart the app. The 503s stop immediately.
- `reason="upstream_error"` or timeouts: confirm the Gemini API is healthy; if it is an outage, the alert is expected and local fallback keeps the UI usable. Raise the 20s timeout in `app/api/copilot/route.ts` only if upstream latency is consistently near the limit.
- `reason="empty_response"` or 502: retry a request; if persistent, inspect the schema in `app/api/copilot/route.ts`.

## Escalation
Critical (FastBurn): page on-call platform engineer immediately. Warning (SlowBurn): on-call chat during business hours.

## Rollback
Revert the last deployment of `app/api/copilot/route.ts` or its caller (`components/views/CopilotView.tsx`) if errors began after a release; the route has no persisted state.
