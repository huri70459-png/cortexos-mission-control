# Features

What each view does, in the order the sidebar lists them.

## Smart Scan (landing view)

Single health summary and three highest-leverage actions: free memory, reduce startup load and inspect the top risk. Actions run through the store's review flow and show their effect immediately.

## Command Center

Hero health arc, KPI row, full-width DVR timeline, live telemetry chart with anomaly shading, and a Root Cause drawer. Export a diagnostic report from the header.

## Timeline DVR

Replays normalized snapshots across the session, with time labels, per-process growth and event annotations. Live arrival pauses playback and resumes cleanly.

## Processes

Per-process resource table with memory-leak signals, dependency graph and network endpoints. Selecting a process filters the detail pane.

**Execution Bridge** sits under the summary row. It reports whether the local `gateway-server.ts` is reachable and lets an operator run confirmed real actions:

- End a process (`kill_process`) — requires the execution PIN.
- Change a process's priority (`set_process_priority`) — no PIN; choose below normal, normal, above normal or high.
- Clean the user temp directory (`clean_path`, target `user-temp`) — requires the PIN; locked files are skipped.
- Empty the Recycle Bin (`empty_recycle_bin`) — requires the PIN.

Each action first opens an inline confirmation showing target, description and audit reason. On success or failure the result appears inline, a toast fires, and the audit list refreshes from the gateway log. Off Windows hosts, controls stay visible but disabled with an explanation. If the gateway is offline or the PIN is not configured, the panel says exactly what is missing instead of faking execution.

## Storage

Cleanup candidates for temp, cache and duplicate data, with simulated cleanup and reclaim totals.

## Desktop AI

Analyses the desktop for scattered files and proposes an organisation plan; previews files before applying.

## Startup & Rules

Startup apps with impact ratings, rule simulator, safe auto-execution threshold and context-aware goal mode.

## Copilot

Ask a diagnostic question or describe a command. The header shows the active model route (`OpenRouter · model`, `Ollama (local) · model`, and so on) or names the missing environment variable.

The model call goes through `lib/ai-router.ts`: Gemini, OpenRouter, NVIDIA NIM or Ollama. Suggestions are validated against the Copilot contract and remain proposals — applying them uses the existing simulated review flow. Copilot does not execute privileged actions on its own.

## Alerts & Reports

Active incidents, alert rules, auto-executed safe decisions, and exportable diagnostic reports.

## Docs

In-app browser for these documentation pages, served from `docs/*.md` and README/CHANGELOG.

## Cross-cutting features

- **Review modal** before optimization plans, with projected health gain.
- **Undo** for major simulated actions.
- **Keyboard shortcuts** and toast notifications.
- **Accessibility**: focus-visible rings, 44 px touch targets, reduced-motion support.
- **Light/dark theme**: the UI is designed dark-first with status colours reserved for health.
