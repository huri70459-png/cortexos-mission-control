# Changelog

All notable user-facing changes. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.3.0] — 2026-12-16

### Added
- Smart Scan landing view: health gauge plus three progressive-disclosure actions (Free Memory, Speed Up Boot, Investigate Leaks) that open the relevant view or run the optimization plan; "All Systems Go" state when nothing is pending.
- Exportable diagnostic reports: Command Center **Export Report** downloads a Markdown report (`lib/diagnostic-report.ts`).
- CI pipeline (`.github/workflows/ci.yml`): lint → typecheck → tests → build on every push/PR.
- Pre-execution review modal listing every plan action, its gain and the projected health score before applying.
- Animated health score gauge.
- Per-process network endpoints (IP, port, domain, protocol, bytes) shown in Processes, and network nodes in the dependency graph.
- Context-aware goal auto-switching driven by the gateway's foreground app.
- Mock telemetry gateway (`mock-gateway.ts`) on port 4319 for local development.

### Fixed
- DVR timeline labels normalized to a canonical 12-hour format.
- Incident resolution finds the affected process by executable name instead of hardcoded IDs.
- Sticky-header scroll padding.

## [0.2.0] — 2026-12-16

### Added
- Telemetry gateway bridge (`lib/telemetry-bridge.ts`, `/api/telemetry`) with snake_case/camelCase normalization, clamping and MB→GB conversion; falls back to simulation when unreachable.
- Confidence-based safe auto-execution (≥95%, opt-in) with Activity logging.
- Rule Simulator (test a rule against a simulated 96% spike, no state mutation).
- Toasts with Undo for major actions; keyboard shortcuts (`Cmd/Ctrl+K`, `Space`, `Esc`).
- Anomaly shading on Recharts telemetry and live pulse indicator.
- Contextual Copilot: clicking a process/incident/plan item pre-fills a scoped prompt.
- Prometheus instrumentation (`/api/metrics`) plus SLOs, alerts, dashboard and runbooks in `monitoring/`.

### Fixed
- Desktop AI crash when loading older saved state lacking `previewFiles` — store persistence now validates and migrates old state.
- Optimization applied across all categories (processes, startup, storage, desktop) in one click with Undo.

## [0.1.0] — 2026-12-16

### Added
- Initial release: graphite design-token system, two-font type scale, Command Center hierarchy (health arc, KPI row, DVR timeline, root-cause drawer), sidebar instrument panel, Processes risk scoring and dependency graph, Storage cleanup, Startup & Rules, Copilot with Gemini JSON-schema enforcement, Optimization Plan with projected health gain, accessibility (focus rings, 44px touch targets, `prefers-reduced-motion`).
