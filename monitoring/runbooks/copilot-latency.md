# Runbook: Copilot latency (`CortexCopilotLatencyHigh`)

## Summary
The 95th percentile latency of POST /api/copilot is above the 5s SLO threshold for 10 minutes.

## Impact
Copilot responses feel slow or time out in the UI. Other views are unaffected because the call is on demand from Copilot.

## Dashboards
- CortexOS Copilot SLO: `monitoring/dashboards/cortexos-copilot.json`, panel "Copilot latency p95 and p99 (SLO 5s)".

## Diagnosis
1. Check current quantiles:
   `curl -s http://localhost:3000/api/metrics | grep cortexos_http_request_duration_seconds`
2. Check whether the latency is local or upstream: the route only awaits request parsing and `ai.interactions.create` (20s timeout, one retry with jitter). Slow p95 with low CPU points at upstream Gemini latency.
3. Check request concurrency and snapshot size sent from the client (`body.snapshot` in `app/api/copilot/route.ts`).

## Mitigation
- If upstream latency is elevated: confirm Gemini service health; reduce `retryOptions.attempts` to 1 during an upstream incident so slow failures do not double wait time.
- If payloads are large: trim the snapshot sent by `components/views/CopilotView.tsx`.
- If the issue persists, the client already degrades gracefully; warn users that live answers are slow.

## Escalation
Warning: on-call chat during business hours. Escalate to critical if latency is paired with FastBurn availability alerts.

## Rollback
Revert the most recent change to `app/api/copilot/route.ts` or `components/views/CopilotView.tsx` if latency regressed after a release.
