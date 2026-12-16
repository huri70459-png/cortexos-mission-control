# Runbook: Copilot degraded responses (`CortexCopilotUnavailable`)

## Summary
`cortexos_copilot_unavailable_total{reason}` is increasing for 5 minutes. Reasons: `missing_api_key` (503), `empty_response` (502), `upstream_error` (500).

## Impact
Each increment is a Copilot request that could not return a live AI answer. The UI still shows local analysis, so operator workflows continue.

## Dashboards
- CortexOS Copilot SLO: `monitoring/dashboards/cortexos-copilot.json`, panel "Degraded Copilot responses by reason".

## Diagnosis
1. Identify the reason:
   `curl -s http://localhost:3000/api/metrics | grep cortexos_copilot_unavailable_total`
2. `missing_api_key`: `GEMINI_API_KEY` is not set in the runtime environment (check presence only, never print the value):
   `test -n "$GEMINI_API_KEY" && echo configured || echo missing`
3. `upstream_error`: check server logs for the error message and confirm Gemini API reachability.
4. `empty_response`: a retry usually succeeds; inspect the interaction response if it repeats.

## Mitigation
- `missing_api_key`: add `GEMINI_API_KEY` to `.env.local` or the deployment secret and restart the server.
- `upstream_error`: wait for upstream recovery or roll back the last route change; local fallback stays active.
- `empty_response`: ask the operator to retry; if frequent, simplify the prompt or schema in `app/api/copilot/route.ts`.

## Escalation
Warning: on-call chat during business hours. Escalate to critical if availability FastBurn is also firing.

## Rollback
Revert the last change to `app/api/copilot/route.ts`, or unset the newly added key if the fallback path was preferred.
