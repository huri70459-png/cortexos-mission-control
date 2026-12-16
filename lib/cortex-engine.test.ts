import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGoalMode,
  applyOptimizationPlan,
  autoExecuteSafeDecisions,
  buildContextualPrompt,
  buildDvrChartSeries,
  cleanSelectedStorage,
  compareTwinSnapshots,
  computeBootTimeSummary,
  computeCommandInsightSummary,
  computeDigitalTwinStatus,
  computeHealthBreakdown,
  computeOptimizationPlan,
  computePredictedDiskDays,
  computeRamForecast,
  computeReclaimableStorageGb,
  computeRootCauseInsightReport,
  computeSmartScanSummary,
  computeSystemDecisions,
  computeWhatChangedSummary,
  createInitialCortexState,
  deriveAnomalyBands,
  deriveDvrIncidentWindows,
  evaluateProcessRisk,
  filterSnapshotsByMarker,
  formatTimeLabel,
  inferGoalMode,
  ingestLiveTelemetry,
  normalizeSnapshotLabels,
  optimizeAllBottlenecks,
  optimizeProcessById,
  organizeDesktopWorkspace,
  simulateAutomationRule,
  tickLiveTelemetry,
  toggleStartupApp,
  triggerAutomationRule,
  updateProcessChildNode,
} from './cortex-engine';
import { generateDiagnosticReport } from './diagnostic-report';
import { serializePersistedState, useCortexStore } from '../stores/cortexStore';
import { mapGatewaySnapshot } from './telemetry-bridge';
import { mergeNetworkEndpoints } from './cortex-engine';
import {
  recordCopilotUnavailable,
  recordHttpRequest,
  renderMetrics,
  resetMetrics,
} from './metrics';

test('initial state computes health score, reclaimable storage, and boot delay', () => {
  const state = createInitialCortexState();
  const health = computeHealthBreakdown(state);
  assert.ok(health.score >= 60 && health.score <= 95);
  assert.equal(health.factors.length, 5);

  const reclaimable = computeReclaimableStorageGb(state);
  assert.ok(reclaimable > 18);

  const boot = computeBootTimeSummary(state);
  assert.equal(boot.currentBootSec, 52);
  assert.equal(boot.potentialSavingsSec, 43);
});

test('process risk scoring engine classifies Critical vs Safe accurately', () => {
  const state = createInitialCortexState();
  const vscode = state.processes.find((p) => p.id === 'vscode')!;
  const beforeEval = evaluateProcessRisk(vscode);
  assert.equal(beforeEval.tier, 'Critical');
  assert.ok(beforeEval.score >= 70);

  const optimizedState = optimizeProcessById(state, 'vscode');
  const vscodeAfter = optimizedState.processes.find((p) => p.id === 'vscode')!;
  const afterEval = evaluateProcessRisk(vscodeAfter);
  assert.equal(afterEval.tier, 'Safe');
  assert.ok(afterEval.score < 40);
});

test('Digital Twin delta comparison quantifies CPU, RAM, and Health changes', () => {
  const state = createInitialCortexState();
  const delta = compareTwinSnapshots(
    state.timelineSnapshots[0],
    state.timelineSnapshots[1],
  );
  assert.equal(delta.cpuDelta, 63);
  assert.ok(delta.ramDeltaGb > 5);
  assert.ok(delta.healthDelta < 0);
});

test('RAM predictive forecast warns on active leak and stabilizes after optimization', () => {
  const state = createInitialCortexState();
  const beforeForecast = computeRamForecast(state);
  assert.ok(beforeForecast.minutesTo95Pct !== null && beforeForecast.minutesTo95Pct > 10);

  const clean = optimizeAllBottlenecks(state);
  const afterForecast = computeRamForecast(clean);
  assert.equal(afterForecast.minutesTo95Pct, null);
});

test('Goal-Based AI modes apply Gaming Mode & Maximize Battery adjustments', () => {
  const state = createInitialCortexState();
  const gaming = applyGoalMode(state, 'Gaming Mode');
  assert.equal(gaming.activeGoal, 'Gaming Mode');
  assert.ok(gaming.metrics.fps > state.metrics.fps);
  assert.equal(gaming.processes.find((p) => p.id === 'search')?.optimized, true);

  const battery = applyGoalMode(state, 'Maximize Battery');
  assert.equal(battery.activeGoal, 'Maximize Battery');
  assert.ok(battery.metrics.cpuPowerWatts < state.metrics.cpuPowerWatts);
});

test('updating a child process node suspends or kills it and reclaims RAM', () => {
  const state = createInitialCortexState();
  const beforeRam = state.metrics.ramUsedGb;
  const next = updateProcessChildNode(state, 'chrome', 'c2', 'suspend');
  assert.ok(next.metrics.ramUsedGb < beforeRam);
  const chrome = next.processes.find((p) => p.id === 'chrome')!;
  assert.equal(chrome.children.find((c) => c.id === 'c2')?.status, 'suspended');
});

test('System Decision Engine and Command Insight Summary reflect live state', () => {
  const state = createInitialCortexState();
  const insight = computeCommandInsightSummary(state);
  assert.equal(insight.isDegraded, true);
  assert.ok(insight.potentialRecoveryGb > 3);

  const decisions = computeSystemDecisions(state);
  assert.equal(decisions.length, 3);
  assert.ok(decisions[0].confidencePct >= 90);
});

test('optimizing Chrome process reduces RAM used, resolves alert, and appends Digital Twin snapshot', () => {
  const state = createInitialCortexState();
  const beforeHealth = computeHealthBreakdown(state).score;
  const beforeSnaps = state.timelineSnapshots.length;

  const next = optimizeProcessById(state, 'chrome');
  assert.ok(next.metrics.ramUsedGb < state.metrics.ramUsedGb);
  assert.equal(next.alerts.find((a) => a.id === 'al-chrome')?.resolved, true);
  assert.ok(computeHealthBreakdown(next).score > beforeHealth);
  assert.equal(next.timelineSnapshots.length, beforeSnaps + 1);
});

test('cleaning storage reduces disk used, clears duplicates, and extends predicted disk runway', () => {
  const state = createInitialCortexState();
  const beforeDays = computePredictedDiskDays(state).daysUntilThreshold;
  const next = cleanSelectedStorage(state);
  assert.ok(next.metrics.diskUsedGb < state.metrics.diskUsedGb);
  assert.equal(computeReclaimableStorageGb(next), 0);
  assert.ok(computePredictedDiskDays(next).daysUntilThreshold > beforeDays);
});

test('organizing desktop, toggling startup, triggering rules, and live ticks behave deterministically', () => {
  const state = createInitialCortexState();
  assert.equal(organizeDesktopWorkspace(state).desktopOrganized, true);
  assert.equal(
    computeBootTimeSummary(state).currentBootSec -
      computeBootTimeSummary(toggleStartupApp(state, 'su-steam')).currentBootSec,
    18,
  );
  const afterRule = triggerAutomationRule(state, 'rule-leak');
  assert.equal(afterRule.processes.find((p) => p.id === 'vscode')?.optimized, true);
  const ticked = tickLiveTelemetry(state, 3);
  assert.equal(ticked.timeSeries['1m'].length, 8);
});

test('DVR production model derives incident windows, chart series, and marker filters', () => {
  const state = createInitialCortexState();
  assert.equal(state.timelineSnapshots.length, 8);

  const windows = deriveDvrIncidentWindows(state);
  assert.equal(windows.length, 3);
  assert.equal(windows[0].incidentCode, 'INCIDENT #192');
  assert.equal(windows[0].startTimeLabel, '3:15 PM');
  assert.equal(windows[0].endTimeLabel, '3:22 PM');

  const series = buildDvrChartSeries(state);
  assert.equal(series.length, 8);
  assert.equal(series[0].hasAppLaunch, true);
  assert.equal(series[1].hasCpuSpike, true);
  assert.equal(series[1].hasSystemUpdate, true);
  assert.equal(series[4].hasMemoryLeak, true);

  const leakIndices = filterSnapshotsByMarker(state.timelineSnapshots, 'memory_leak');
  assert.deepEqual(leakIndices, [4, 5, 6, 7]);
});

test('Zustand DVR store scrubs, plays, filters markers, and replays new snapshots', () => {
  useCortexStore.getState().resetBaseline();
  let store = useCortexStore.getState();
  assert.equal(store.dvrFrameIndex, 1);
  assert.equal(store.dvrPlaying, false);

  store.setDvrMarkerFilter('app_launch');
  store = useCortexStore.getState();
  assert.equal(store.dvrFrameIndex, 0);

  store.jumpToNextMarker();
  store = useCortexStore.getState();
  assert.equal(store.dvrFrameIndex, 3);

  store.setDvrMarkerFilter('all');
  store.toggleDvrPlay();
  store.advancePlaybackFrame();
  store = useCortexStore.getState();
  assert.equal(store.dvrPlaying, true);
  assert.equal(store.dvrFrameIndex, 4);

  const beforeSnaps = store.cortex.timelineSnapshots.length;
  store.optimizeProcess('chrome');
  store = useCortexStore.getState();
  assert.equal(store.cortex.timelineSnapshots.length, beforeSnaps + 1);
  assert.equal(store.dvrFrameIndex, beforeSnaps);

  store.applyGoal('Gaming Mode');
  store = useCortexStore.getState();
  assert.equal(store.cortex.timelineSnapshots.length, beforeSnaps + 2);

  const ids = store.cortex.timelineSnapshots.map((s) => s.id);
  const labels = store.cortex.timelineSnapshots.map((s) => s.timeLabel);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(labels).size, labels.length);
});

test('observability selectors compute explainable health, what changed, root cause, twin status, and incident metadata', () => {
  const state = createInitialCortexState();

  const health = computeHealthBreakdown(state);
  assert.deepEqual(
    health.factors.map((f) => f.label),
    [
      'Memory pressure',
      'Startup overhead',
      'Storage health',
      'Driver health',
      'Application instability',
    ],
  );
  assert.equal(
    health.factors.reduce((sum, f) => sum + f.weightPct, 0),
    100,
  );

  const whatChanged = computeWhatChangedSummary(state);
  assert.ok(whatChanged.healthDeltaPts < 0);
  assert.equal(whatChanged.lastIncidentCode, 'INCIDENT #193');
  assert.equal(whatChanged.targetFrameIndex, 4);

  const rootCause = computeRootCauseInsightReport(state);
  assert.equal(rootCause.isDegraded, true);
  assert.ok(rootCause.confidencePct >= 90);
  assert.ok(rootCause.evidence.length >= 2);
  assert.ok(rootCause.similarIncidents.length >= 2);
  assert.ok(rootCause.recommendedActions.length >= 2);

  const twinStatus = computeDigitalTwinStatus(state, true);
  assert.equal(twinStatus.snapshotCount, 8);
  assert.equal(twinStatus.activeIncidentCount, 2);
  assert.match(twinStatus.dataFreshness, /Live/);

  for (const inc of state.incidents) {
    assert.ok(inc.startTime.length > 0);
    assert.ok(inc.affectedProcesses.length > 0);
  }
});

test('hydrateFromStorage discards legacy or malformed payloads and restores a valid saved state', () => {
  const store = useCortexStore.getState();

  // Legacy payload written before the previewFiles rename lacks the wrapper/fields.
  const legacy = createInitialCortexState() as unknown as Record<string, unknown>;
  legacy.desktopBuckets = (legacy.desktopBuckets as Array<Record<string, unknown>>).map(
    ({ previewFiles: _dropped, ...rest }) => ({ ...rest, sampleFiles: ['a.png'] }),
  );
  store.hydrateFromStorage(JSON.stringify(legacy));
  const afterLegacy = useCortexStore.getState();
  assert.equal(afterLegacy.hydrated, true);
  assert.ok(
    afterLegacy.cortex.desktopBuckets.every((bucket) => Array.isArray(bucket.previewFiles)),
  );

  // Corrupt JSON falls back to the default state.
  store.hydrateFromStorage('{not json');
  assert.ok(useCortexStore.getState().cortex.desktopBuckets.length > 0);

  // Current payload round-trips.
  const saved = createInitialCortexState();
  saved.activeGoal = 'Deep Focus';
  store.hydrateFromStorage(serializePersistedState(saved));
  assert.equal(useCortexStore.getState().cortex.activeGoal, 'Deep Focus');
});

test('optimization plan ranks actions and projects the real applied health gain', () => {
  const initial = createInitialCortexState();
  const before = computeHealthBreakdown(initial).score;
  const plan = computeOptimizationPlan(initial);

  assert.ok(plan.items.length > 0);
  assert.equal(plan.healthScoreBefore, before);
  for (let i = 1; i < plan.items.length; i += 1) {
    assert.ok(plan.items[i - 1].healthGainPts >= plan.items[i].healthGainPts);
  }

  const applied = applyOptimizationPlan(initial);
  assert.notEqual(applied, initial);
  assert.equal(computeHealthBreakdown(applied).score, plan.healthScoreProjected);
  assert.ok(plan.healthScoreProjected >= before);
  assert.equal(computeReclaimableStorageGb(applied), 0);
  assert.equal(applied.desktopOrganized, true);
  assert.ok(
    applied.processes.every((p) => p.optimized || (p.impact !== 'High' && !p.isLeakSuspected)),
  );
  assert.equal(applyOptimizationPlan(applied), applied);

  const emptyPlan = computeOptimizationPlan(applied);
  assert.equal(emptyPlan.items.length, 0);
  assert.equal(emptyPlan.projectedHealthGainPts, 0);
});

test('resolveIncident optimizes the first affected process from incident metadata', () => {
  const store = useCortexStore.getState();
  const custom = createInitialCortexState();
  custom.incidents = custom.incidents.map((inc) =>
    inc.id === 'inc-193' ? { ...inc, affectedProcesses: ['Discord.exe'] } : inc,
  );
  store.hydrateFromStorage(serializePersistedState(custom));

  useCortexStore.getState().resolveIncident('inc-193');
  const after = useCortexStore.getState().cortex;
  assert.equal(after.processes.find((p) => p.id === 'discord')?.optimized, true);
  assert.equal(after.processes.find((p) => p.id === 'vscode')?.optimized, false);
  assert.equal(after.incidents.find((inc) => inc.id === 'inc-193')?.status, 'Resolved');

  useCortexStore.getState().resetBaseline();
});

test('store applyPlan records history and undoLastChange restores the prior state', () => {
  const store = useCortexStore.getState();
  store.resetBaseline();
  const startCortex = useCortexStore.getState().cortex;
  const startScore = computeHealthBreakdown(startCortex).score;

  useCortexStore.getState().applyPlan();
  const afterApply = useCortexStore.getState();
  assert.notEqual(afterApply.cortex, startCortex);
  assert.equal(afterApply.history.length, 1);
  assert.equal(afterApply.history[0].label, 'Applied optimization plan');

  useCortexStore.getState().undoLastChange();
  const afterUndo = useCortexStore.getState();
  assert.equal(afterUndo.history.length, 0);
  assert.equal(afterUndo.cortex.activeGoal, startCortex.activeGoal);
  assert.equal(computeHealthBreakdown(afterUndo.cortex).score, startScore);
  assert.deepEqual(afterUndo.cortex.cleanupCandidates, startCortex.cleanupCandidates);
});

test('store review flow pauses applyPlan until confirmation and cancel leaves state untouched', () => {
  useCortexStore.getState().resetBaseline();
  const startCortex = useCortexStore.getState().cortex;
  const plan = computeOptimizationPlan(startCortex);

  useCortexStore.getState().requestPlanReview(plan);
  assert.equal(useCortexStore.getState().pendingReviewPlan?.items.length, plan.items.length);
  assert.equal(useCortexStore.getState().cortex, startCortex);

  useCortexStore.getState().cancelPlanReview();
  assert.equal(useCortexStore.getState().pendingReviewPlan, null);
  assert.equal(useCortexStore.getState().cortex, startCortex);

  useCortexStore.getState().requestPlanReview(plan);
  useCortexStore.getState().confirmPlanExecution();
  const afterConfirm = useCortexStore.getState();
  assert.equal(afterConfirm.pendingReviewPlan, null);
  assert.notEqual(afterConfirm.cortex, startCortex);
  assert.equal(afterConfirm.history[0].label, 'Applied optimization plan (reviewed)');
  assert.ok(afterConfirm.toasts.some((t) => t.message.startsWith('Plan applied: Health score')));
});

test('deriveAnomalyBands flags a statistical spike and ignores a flat series', () => {
  const flat = [
    { label: 'a', cpu: 40, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'b', cpu: 40, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'c', cpu: 40, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
  ];
  assert.deepEqual(deriveAnomalyBands(flat), []);

  const spiked = [
    { label: 'a', cpu: 40, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'b', cpu: 42, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'c', cpu: 95, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'd', cpu: 88, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'e', cpu: 41, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
    { label: 'f', cpu: 39, ram: 60, gpu: 20, disk: 70, networkMbps: 10 },
  ];
  const bands = deriveAnomalyBands(spiked);
  assert.equal(bands.length, 1);
  assert.equal(bands[0].startLabel, 'c');
  assert.equal(bands[0].endLabel, 'd');
  assert.equal(bands[0].metric, 'cpu');
  assert.equal(bands[0].peakValue, 95);
  assert.equal(bands[0].pointCount, 2);

  // Every seeded chart range has at least one anomaly peak to shade.
  const state = createInitialCortexState();
  for (const points of Object.values(state.timeSeries)) {
    assert.ok(deriveAnomalyBands(points).length >= 1);
  }
});

test('buildContextualPrompt produces scoped prompts for process, incident, and plan item', () => {
  const state = createInitialCortexState();

  const processPrompt = buildContextualPrompt('process', state, 'chrome');
  assert.ok(processPrompt);
  assert.equal(processPrompt.kind, 'process');
  assert.equal(processPrompt.targetId, 'chrome');
  const chrome = state.processes.find((p) => p.id === 'chrome')!;
  assert.match(processPrompt.prompt, /chrome\.exe/);
  assert.ok(processPrompt.prompt.includes(`${chrome.ramGb} GB RAM`));

  const firstIncident = state.incidents[0];
  const incidentPrompt = buildContextualPrompt('incident', state, firstIncident.id);
  assert.ok(incidentPrompt);
  assert.equal(incidentPrompt.label, firstIncident.incidentCode);
  assert.ok(incidentPrompt.prompt.includes(firstIncident.rootCause));

  const plan = computeOptimizationPlan(state);
  assert.ok(plan.items.length > 0);
  const planPrompt = buildContextualPrompt('plan-item', state, plan.items[0].id);
  assert.ok(planPrompt);
  assert.equal(planPrompt.label, plan.items[0].title);
  assert.ok(planPrompt.prompt.includes(plan.items[0].title));
  assert.ok(planPrompt.prompt.includes('#1 of'));

  assert.equal(buildContextualPrompt('process', state, 'missing-id'), null);
  assert.equal(buildContextualPrompt('incident', state, 'missing-id'), null);
  assert.equal(buildContextualPrompt('plan-item', state, 'missing-id'), null);
});

test('store toasts track undoable actions, demote older undo toasts, and openCopilotContext navigates', () => {
  const store = useCortexStore.getState();
  store.resetBaseline();
  useCortexStore.getState().setActiveSection('command-center');

  useCortexStore.getState().optimizeProcess('discord');
  let state = useCortexStore.getState();
  assert.equal(state.toasts.length, 1);
  assert.equal(state.toasts[0].canUndo, true);
  assert.match(state.toasts[0].message, /Discord/i);

  useCortexStore.getState().organizeDesktop();
  state = useCortexStore.getState();
  assert.equal(state.toasts.length, 2);
  assert.equal(state.toasts[0].canUndo, false, 'older toast must lose its Undo once a newer change lands');
  assert.equal(state.toasts[1].canUndo, true);

  useCortexStore.getState().undoLastChange();
  useCortexStore.getState().removeToast(state.toasts[1].id);
  state = useCortexStore.getState();
  assert.ok(state.toasts.some((t) => /Reverted: Organize desktop/.test(t.message)));
  assert.ok(state.toasts.every((t) => !t.canUndo));

  const nonceBefore = state.copilotFocusNonce;
  useCortexStore.getState().openCopilotContext('incident', state.cortex.incidents[0].id);
  state = useCortexStore.getState();
  assert.equal(state.activeSection, 'copilot');
  assert.equal(state.pendingCopilotContext?.kind, 'incident');
  assert.equal(state.copilotFocusNonce, nonceBefore + 1);

  useCortexStore.getState().clearCopilotContext();
  assert.equal(useCortexStore.getState().pendingCopilotContext, null);

  useCortexStore.getState().setActiveSection('command-center');
  useCortexStore.getState().resetBaseline();
});


test('metrics registry renders Prometheus counters, histogram buckets and degraded reasons', () => {
  resetMetrics();
  recordHttpRequest('/api/copilot', 'POST', 200, 0.4);
  recordHttpRequest('/api/copilot', 'POST', 500, 1.5);
  recordCopilotUnavailable('missing_api_key');

  const output = renderMetrics();
  assert.match(output, /cortexos_http_requests_total\{route="\/api\/copilot",method="POST",status="200"\} 1/);
  assert.match(output, /cortexos_http_requests_total\{route="\/api\/copilot",method="POST",status="500"\} 1/);
  assert.match(output, /cortexos_http_request_duration_seconds_bucket\{route="\/api\/copilot",method="POST",le="0\.5"\} 1/);
  assert.match(output, /cortexos_http_request_duration_seconds_bucket\{route="\/api\/copilot",method="POST",le="2"\} 2/);
  assert.match(output, /cortexos_http_request_duration_seconds_bucket\{route="\/api\/copilot",method="POST",le="\+Inf"\} 2/);
  assert.match(output, /cortexos_http_request_duration_seconds_count\{route="\/api\/copilot",method="POST"\} 2/);
  assert.match(output, /cortexos_copilot_unavailable_total\{reason="missing_api_key"\} 1/);

  resetMetrics();
  assert.doesNotMatch(renderMetrics(), /cortexos_copilot_unavailable_total\{/);
});

test('mapGatewaySnapshot maps snake_case gateway metrics and clamps invalid values', () => {
  const snapshot = mapGatewaySnapshot({
    cpu_usage_pct: 143,
    ram_total_gb: 32,
    ram_used_gb: 40,
    gpu_usage_pct: 61.4,
    disk_total_gb: 1000,
    disk_used_gb: 420,
    net_down_mbps: 84,
    bogus: 'nope',
    processes: [
      { name: 'chrome.exe', ram_mb: 2048, cpu_pct: 12.5 },
      { name: 'bad.exe', ram_mb: 'x' },
    ],
  });
  assert.equal(snapshot.metrics.cpuPct, 100);
  assert.equal(snapshot.metrics.ramUsedGb, 32);
  assert.equal(snapshot.metrics.gpuPct, 61);
  assert.equal(snapshot.metrics.networkDownMbps, 84);
  assert.equal(snapshot.processes.length, 1);
  assert.equal(snapshot.processes[0].ramGb, 2);
  assert.equal(snapshot.processes[0].cpuPct, 12.5);
  assert.deepEqual(mapGatewaySnapshot(null).metrics, {});
});

test('ingestLiveTelemetry applies real values without random walk and updates matching processes', () => {
  const state = createInitialCortexState();
  const next = ingestLiveTelemetry(
    state,
    { cpuPct: 87, ramUsedGb: 21.5, gpuPct: 44 },
    [{ name: 'chrome.exe', cpuPct: 33, ramGb: 3.2 }],
  );
  assert.equal(next.metrics.cpuPct, 87);
  assert.equal(next.metrics.ramUsedGb, 21.5);
  assert.equal(next.metrics.gpuPct, 44);
  const chrome = next.processes.find((p) => p.executable.toLowerCase() === 'chrome.exe')!;
  assert.equal(chrome.cpuPct, 33);
  assert.equal(chrome.ramGb, 3.2);
  const last = next.timeSeries['1m'][next.timeSeries['1m'].length - 1];
  assert.equal(last.cpu, 87);
  assert.equal(last.label, 'Now');
});

test('simulateAutomationRule evaluates thresholds without mutating state', () => {
  const state = createInitialCortexState();
  const pass = simulateAutomationRule(state, 'rule-ram');
  assert.ok(pass?.triggered);
  assert.match(pass!.message, /Simulation passed/);

  const strict = {
    ...state,
    automationRules: state.automationRules.map((r) =>
      r.id === 'rule-ram' ? { ...r, thresholdValue: 99 } : r,
    ),
  };
  const fail = simulateAutomationRule(strict, 'rule-ram');
  assert.equal(fail?.triggered, false);
  assert.match(fail!.message, /Simulation failed/);
  assert.equal(simulateAutomationRule(state, 'missing-rule'), null);
  assert.equal(state.automationRules[0].triggerCount, 4);
});

test('autoExecuteSafeDecisions applies only >=95% low-risk actions and logs them', () => {
  const state = createInitialCortexState();
  const disabled = autoExecuteSafeDecisions(state, false);
  assert.equal(disabled.state, state);
  assert.equal(disabled.applied.length, 0);

  const enabled = autoExecuteSafeDecisions(state, true);
  assert.equal(enabled.applied.length, 1);
  assert.equal(enabled.applied[0].actionType, 'clean_candidate');
  assert.ok(enabled.applied[0].confidencePct >= 95);
  const pending = computeSystemDecisions(enabled.state).filter((d) => !d.applied);
  assert.ok(pending.every((d) => d.confidencePct < 95));
  assert.ok(enabled.state.activityLog[0].summary.includes('Auto-applied'));
  assert.equal(enabled.state.activityLog[0].actor, 'Cortex AI');
  const again = autoExecuteSafeDecisions(enabled.state, true);
  assert.equal(again.applied.length, 0);
});

test('formatTimeLabel is 12-hour minute precision and normalizeSnapshotLabels backfills legacy labels', () => {
  const label = formatTimeLabel(new Date(2026, 0, 1, 21, 58, 22));
  assert.match(label, /^(1[0-2]|[1-9]):\d{2}\s?(AM|PM)$/);
  assert.ok(!label.includes(':') || label.split(':').length === 2);

  const state = createInitialCortexState();
  const legacy = {
    ...state,
    timelineSnapshots: state.timelineSnapshots.map((snap) => ({
      ...snap,
      timeLabel: '21:58:22',
    })),
  };
  const fixed = normalizeSnapshotLabels(legacy);
  assert.ok(fixed.timelineSnapshots.every((s) => /AM|PM/.test(s.timeLabel)));
  assert.ok(fixed.timelineSnapshots.every((s) => s.timeLabel.split(':').length === 2));
});

test('inferGoalMode maps foreground apps to goals and returns null for missing app', () => {
  assert.equal(inferGoalMode('steam.exe'), 'Gaming Mode');
  assert.equal(inferGoalMode('Code.exe'), 'Deep Focus');
  assert.equal(inferGoalMode('netflix.exe'), 'Maximize Battery');
  assert.equal(inferGoalMode(null), null);
  assert.equal(inferGoalMode('randomsvc.exe'), 'Balanced');
});

test('context-aware goal switching auto-applies while enabled and pauses after manual selection', () => {
  const store = useCortexStore.getState();
  store.resetBaseline();
  assert.equal(useCortexStore.getState().contextAwareMode, true);
  useCortexStore.getState().applyGoal('Gaming Mode', { source: 'auto' });
  assert.equal(useCortexStore.getState().contextAwareMode, true);
  assert.ok(useCortexStore.getState().history[0].label.includes('Gaming Mode'));

  useCortexStore.getState().applyGoal('Deep Focus', { source: 'manual' });
  assert.equal(useCortexStore.getState().contextAwareMode, false);
  assert.ok(useCortexStore.getState().toasts.some((t) => t.message.includes('paused')));

  useCortexStore.getState().toggleContextAwareMode();
  assert.equal(useCortexStore.getState().contextAwareMode, true);
});

test('mapGatewaySnapshot parses per-process network connections and mergeNetworkEndpoints applies them', () => {
  const snapshot = mapGatewaySnapshot({
    processes: [
      {
        name: 'chrome.exe',
        ram_mb: 1024,
        connections: [
          { ip: '142.250.183.14', port: 443, domain: 'google.com', bytes_sent: 1000, bytes_received: 2000, protocol: 'TCP' },
          { ip: '10.0.0.5', port: 53, bytes_sent: 5, bytes_received: 9, protocol: 'UDP' },
        ],
      },
    ],
  });
  assert.equal(snapshot.processes[0].networkEndpoints?.length, 2);
  assert.equal(snapshot.processes[0].networkEndpoints?.[0].domain, 'google.com');
  assert.equal(snapshot.processes[0].networkEndpoints?.[1].protocol, 'UDP');
  assert.equal(snapshot.processes[0].networkEndpoints?.[1].domain, undefined);

  const state = createInitialCortexState();
  const merged = mergeNetworkEndpoints(state, snapshot.processes);
  const chrome = merged.processes.find((p) => p.executable.toLowerCase() === 'chrome.exe')!;
  assert.equal(chrome.networkEndpoints.length, 2);
  assert.equal(chrome.networkEndpoints[0].bytesReceived, 2000);
  const untouched = merged.processes.find((p) => p.id !== 'chrome')!;
  assert.equal(untouched.networkEndpoints.length, 0);
  assert.equal(mergeNetworkEndpoints(state, []).processes, state.processes);
});

test('computeSmartScanSummary counts reclaimable RAM, boot delay and leaks, then clears after fixes', () => {
  const initial = createInitialCortexState();
  const before = computeSmartScanSummary(initial);
  assert.equal(before.issueCount, 3);
  assert.equal(before.isHealthy, false);
  assert.equal(before.reclaimableRamGb, 3.5);
  assert.equal(before.leakCount, 1);
  assert.ok(before.bootDelaySec > 0);

  const afterMem = computeSmartScanSummary(optimizeAllBottlenecks(initial));
  assert.equal(afterMem.reclaimableRamGb, 0);
  assert.equal(afterMem.leakCount, 0);
  assert.equal(afterMem.issueCount, 1);

  let fixed = optimizeAllBottlenecks(initial);
  for (const app of fixed.startupApps.filter((a) => a.enabled)) {
    fixed = toggleStartupApp(fixed, app.id);
  }
  const done = computeSmartScanSummary(fixed);
  assert.equal(done.bootDelaySec, 0);
  assert.equal(done.issueCount, 0);
  assert.equal(done.isHealthy, computeHealthBreakdown(fixed).score >= 85);
});

test('generateDiagnosticReport renders markdown with health, scan and sections', () => {
  const state = createInitialCortexState();
  const report = generateDiagnosticReport(state);
  assert.ok(report.startsWith('# CortexOS Diagnostic Report'));
  assert.ok(report.includes('**System Health Score:**'));
  assert.ok(report.includes('## Smart Scan Summary'));
  assert.ok(report.includes('## Health Factors'));
  assert.ok(report.includes('## Top Processes'));
  assert.ok(report.includes('## Active Incidents'));
  assert.ok(report.includes('## AI Recommendations'));

  const trimmed = generateDiagnosticReport(state, {
    includeProcesses: false,
    includeIncidents: false,
    includeDecisions: false,
  });
  assert.ok(!trimmed.includes('## Top Processes'));
  assert.ok(!trimmed.includes('## Active Incidents'));
  assert.ok(!trimmed.includes('## AI Recommendations'));
});
