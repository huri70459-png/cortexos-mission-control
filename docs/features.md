# Features

What each view does, in the order the sidebar lists them.

## Smart Scan (landing view)
A single health gauge with status badge and three progressive-disclosure actions instead of a dense dashboard: **Free Memory** (runs the optimization plan), **Speed Up Boot** (opens Startup & Rules), **Investigate Leaks** (opens Processes). Cards switch to "All Clear" as their issues are resolved; when nothing is left the view shows the "All Systems Go" state.

## Command Center
Hero health arc with KPI row, full-width telemetry timeline, and a slide-in **Root Cause drawer** with evidence, similar incidents and one-click recommended actions. **Export Report** downloads a Markdown diagnostic report of the current state.

## Performance
Telemetry charts (Recharts) per time range (1m → 7d) with **anomaly shading** — windows where CPU/RAM/GPU/disk spiked in correlation with incidents are highlighted — plus a live pulse indicator showing whether the gateway feed is live or the app is paused/simulated.

## Processes
Risk-scored process table (RAM, CPU, disk, network, boot impact, energy), per-process **network endpoints** (IP, port, domain, protocol, bytes) and a **dependency graph** (React Flow) of child processes and connections. "Execute Fix" optimizes a single process; optimized rows get a green tint micro-animation.

## Storage
Storage map, cleanup candidates with per-item confidence, duplicate finder, and desktop organization into buckets with file previews.

## Desktop AI
Natural-language commands over the whole state, powered by the Copilot route.

## Startup & Rules
Startup apps with boot-delay impact and disable actions; automation rules with trigger metric, threshold and action; a **Rule Simulator** that tests a rule against a simulated 96% spike without changing state; opt-in confidence-based auto-execution (≥95%, safe actions only).

## Copilot
Chat-style diagnostics. Contextual: clicking a process, incident or plan item pre-fills a scoped prompt. Suggested actions from the model are rendered as executable buttons. Requires `GEMINI_API_KEY`.

## Alerts & Reports
Incident list with status and severity, activity log (Cortex AI / Rule Engine / Operator actors), and "What Changed" baseline comparison.

## Cross-cutting
- **DVR timeline player** — scrub through historical system states; snapshots carry correlated events, incident windows and health scores. `Space` toggles playback.
- **Keyboard shortcuts** — `Cmd/Ctrl+K` opens Copilot, `Space` toggles DVR playback, `Esc` clears input or closes overlays.
- **Toasts with Undo** for all major actions.
- **Pre-execution review modal** showing every action, its gain and the projected health score before applying a plan.
- **Accessibility** — visible focus rings, 44px touch targets on coarse pointers, all motion disabled under `prefers-reduced-motion`.
- **Floating HUD overlay** with Minimal / Compact / Detailed / Streamer modes.
