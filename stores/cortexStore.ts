import { create } from 'zustand';
import type {
  AutomationRule,
  CopilotContext,
  CopilotContextKind,
  CortexState,
  GoalMode,
  NavSection,
  OptimizationPlan,
  RuleSimulationResult,
  SystemDecisionItem,
  SystemMetrics,
  TelemetrySource,
  TimelineMarkerCategory,
  Toast,
  ToastType,
} from '@/lib/cortex-types';
import type { GatewayProcessUpdate } from '@/lib/telemetry-bridge';
import {
  applyGoalMode,
  autoExecuteSafeDecisions,
  buildContextualPrompt,
  applyOptimizationPlan as applyOptimizationPlanToState,
  cleanSelectedStorage,
  createInitialCortexState,
  filterSnapshotsByMarker,
  ingestLiveTelemetry,
  mergeNetworkEndpoints,
  normalizeSnapshotLabels,
  optimizeAllBottlenecks,
  optimizeProcessById,
  organizeDesktopWorkspace,
  simulateAutomationRule,
  tickLiveTelemetry,
  toggleStartupApp,
  triggerAutomationRule,
  updateProcessChildNode,
} from '@/lib/cortex-engine';

export type DvrMarkerFilter = TimelineMarkerCategory | 'all' | 'incident';
export type DvrPlaybackSpeed = 1 | 2 | 4;
export type DvrSeriesKey = 'cpu' | 'ram' | 'gpu' | 'disk';

export interface ChangeHistoryEntry {
  id: string;
  label: string;
  cortex: CortexState;
}

export interface CortexStoreState {
  cortex: CortexState;
  hydrated: boolean;
  streaming: boolean;
  tickSeed: number;
  history: ChangeHistoryEntry[];

  // Digital Twin DVR Playback Controller
  dvrFrameIndex: number;
  dvrPlaying: boolean;
  dvrSpeed: DvrPlaybackSpeed;
  dvrMarkerFilter: DvrMarkerFilter;
  dvrShowIncidentOverlays: boolean;
  dvrVisibleSeries: Record<DvrSeriesKey, boolean>;

  // Navigation & transient UI (runtime only, never persisted)
  activeSection: NavSection;
  toasts: Toast[];
  pendingCopilotContext: CopilotContext | null;
  copilotFocusNonce: number;
  telemetrySource: TelemetrySource;
  autoExecuteSafeActions: boolean;
  ruleSimulation: RuleSimulationResult | null;
  pendingReviewPlan: OptimizationPlan | null;
  contextAwareMode: boolean;
  activeForegroundApp: string | null;
  setActiveForegroundApp: (app: string | null) => void;
  toggleContextAwareMode: () => void;

  // Lifecycle & Engine Actions
  setActiveSection: (section: NavSection) => void;
  addToast: (message: string, type?: ToastType, canUndo?: boolean) => void;
  removeToast: (toastId: string) => void;
  setPendingCopilotContext: (context: CopilotContext | null) => void;
  clearCopilotContext: () => void;
  openCopilotContext: (kind: CopilotContextKind, targetId: string) => void;
  requestCopilotFocus: () => void;
  hydrateFromStorage: (rawJson: string | null) => void;
  toggleStreaming: () => void;
  tickTelemetry: () => void;
  ingestGatewayMetrics: (
    metrics: Partial<SystemMetrics>,
    processes?: GatewayProcessUpdate[],
    foregroundApp?: string | null,
  ) => void;
  toggleAutoExecuteSafeActions: () => void;
  simulateRule: (ruleId: string) => void;
  clearRuleSimulation: () => void;
  applyPlan: () => void;
  requestPlanReview: (plan: OptimizationPlan) => void;
  confirmPlanExecution: () => void;
  cancelPlanReview: () => void;
  undoLastChange: () => void;
  optimizeAll: () => void;
  optimizeProcess: (processId: string) => void;
  applyGoal: (goal: GoalMode, opts?: { source?: 'manual' | 'auto' }) => void;
  childNodeAction: (
    processId: string,
    childId: string,
    action: 'suspend' | 'kill' | 'optimize',
  ) => void;
  toggleCleanupCandidate: (candidateId: string) => void;
  cleanStorage: (candidateIds?: string[]) => void;
  organizeDesktop: () => void;
  toggleStartup: (appId: string) => void;
  toggleRule: (ruleId: string) => void;
  triggerRule: (ruleId: string) => void;
  addRule: (rule: Omit<AutomationRule, 'id' | 'triggerCount'>) => void;
  dismissAlert: (alertId: string) => void;
  applyDecision: (decision: SystemDecisionItem) => void;
  resolveIncident: (incidentId: string) => void;
  resetBaseline: () => void;

  // DVR Actions
  setDvrFrame: (index: number) => void;
  stepDvrFrame: (delta: number) => void;
  advancePlaybackFrame: () => void;
  toggleDvrPlay: () => void;
  setDvrPlaying: (playing: boolean) => void;
  setDvrSpeed: (speed: DvrPlaybackSpeed) => void;
  setDvrMarkerFilter: (filter: DvrMarkerFilter) => void;
  jumpToNextMarker: () => void;
  toggleIncidentOverlays: () => void;
  toggleDvrSeries: (key: DvrSeriesKey) => void;
}

const PERSIST_VERSION = 2;

const GOAL_MODES: GoalMode[] = ['Balanced', 'Gaming Mode', 'Maximize Battery', 'Deep Focus'];

export function serializePersistedState(state: CortexState): string {
  return JSON.stringify({ version: PERSIST_VERSION, cortex: state });
}

function parsePersistedState(rawJson: string): CortexState | null {
  try {
    const parsed = JSON.parse(rawJson) as { version?: unknown; cortex?: unknown };
    if (!parsed || parsed.version !== PERSIST_VERSION || !parsed.cortex) return null;
    const cortex = parsed.cortex as CortexState;
    if (
      !GOAL_MODES.includes(cortex.activeGoal) ||
      !cortex.metrics ||
      typeof cortex.metrics !== 'object' ||
      !Array.isArray(cortex.processes) ||
      !Array.isArray(cortex.storageNodes) ||
      !Array.isArray(cortex.cleanupCandidates) ||
      !Array.isArray(cortex.duplicates) ||
      !Array.isArray(cortex.desktopBuckets) ||
      !cortex.desktopBuckets.every((bucket) => bucket && Array.isArray(bucket.previewFiles)) ||
      !Array.isArray(cortex.startupApps) ||
      !Array.isArray(cortex.automationRules) ||
      !Array.isArray(cortex.alerts) ||
      !Array.isArray(cortex.incidents) ||
      !cortex.incidents.every((incident) => incident && Array.isArray(incident.affectedProcesses)) ||
      !Array.isArray(cortex.activityLog) ||
      !Array.isArray(cortex.timelineSnapshots) ||
      cortex.timelineSnapshots.length === 0 ||
      !cortex.timelineSnapshots.every((snapshot) => snapshot && Array.isArray(snapshot.markers))
    ) {
      return null;
    }
    return cortex;
  } catch {
    return null;
  }
}

function clampFrame(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, index));
}

const MAX_HISTORY = 12;
const MAX_TOASTS = 3;
let toastSequence = 0;

function withToast(
  toasts: Toast[],
  message: string,
  type: ToastType = 'success',
  canUndo = false,
): Toast[] {
  const toast: Toast = {
    id: `toast-${Date.now()}-${toastSequence++}`,
    message,
    type,
    canUndo,
  };
  // Only the most recent change can be undone, so older undo toasts lose their button.
  const existing = canUndo
    ? toasts.map((item) => (item.canUndo ? { ...item, canUndo: false } : item))
    : toasts;
  return [...existing, toast].slice(-MAX_TOASTS);
}

function recordHistory(
  state: CortexStoreState,
  label: string,
  nextCortex: CortexState,
): ChangeHistoryEntry[] {
  if (nextCortex === state.cortex) return state.history;
  return [
    { id: `hist-${Date.now()}-${state.history.length}`, label, cortex: state.cortex },
    ...state.history,
  ].slice(0, MAX_HISTORY);
}

export const useCortexStore = create<CortexStoreState>((set) => ({
  cortex: createInitialCortexState(),
  hydrated: false,
  streaming: true,
  tickSeed: 1,
  history: [],

  dvrFrameIndex: 1,
  dvrPlaying: false,
  dvrSpeed: 1,
  dvrMarkerFilter: 'all',
  dvrShowIncidentOverlays: true,
  dvrVisibleSeries: {
    cpu: true,
    ram: true,
    gpu: true,
    disk: false,
  },

  activeSection: 'command-center',
  toasts: [],
  pendingCopilotContext: null,
  copilotFocusNonce: 0,
  telemetrySource: 'simulated',
  autoExecuteSafeActions: false,
  ruleSimulation: null,
  pendingReviewPlan: null,
  contextAwareMode: true,
  activeForegroundApp: null,

  setActiveSection: (section) => set({ activeSection: section }),

  addToast: (message, type = 'success', canUndo = false) =>
    set((state) => ({ toasts: withToast(state.toasts, message, type, canUndo) })),

  removeToast: (toastId) =>
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== toastId) })),

  setPendingCopilotContext: (context) => set({ pendingCopilotContext: context }),

  clearCopilotContext: () => set({ pendingCopilotContext: null }),

  openCopilotContext: (kind, targetId) =>
    set((state) => {
      const context = buildContextualPrompt(kind, state.cortex, targetId);
      if (!context) return state;
      return {
        pendingCopilotContext: context,
        activeSection: 'copilot',
        copilotFocusNonce: state.copilotFocusNonce + 1,
      };
    }),

  requestCopilotFocus: () =>
    set((state) => ({
      activeSection: 'copilot',
      copilotFocusNonce: state.copilotFocusNonce + 1,
    })),

  hydrateFromStorage: (rawJson) =>
    set((state) => {
      if (!rawJson) {
        return { hydrated: true };
      }
      const parsed = parsePersistedState(rawJson);
      if (parsed) {
        const normalized = normalizeSnapshotLabels(parsed);
        return {
          cortex: normalized,
          hydrated: true,
          history: [],
          dvrFrameIndex: clampFrame(
            state.dvrFrameIndex,
            parsed.timelineSnapshots.length,
          ),
        };
      }
      return { hydrated: true };
    }),

  toggleStreaming: () => set((state) => ({ streaming: !state.streaming })),

  tickTelemetry: () =>
    set((state) => {
      const nextSeed = state.tickSeed + 1;
      const simulated = tickLiveTelemetry(state.cortex, nextSeed);
      const { state: cortex } = autoExecuteSafeDecisions(
        simulated,
        state.autoExecuteSafeActions,
      );
      return {
        tickSeed: nextSeed,
        telemetrySource: 'simulated',
        cortex,
      };
    }),

  setActiveForegroundApp: (app) =>
    set((state) => (state.activeForegroundApp === app ? state : { activeForegroundApp: app })),

  toggleContextAwareMode: () =>
    set((state) => ({
      contextAwareMode: !state.contextAwareMode,
      toasts: withToast(
        state.toasts,
        state.contextAwareMode
          ? 'Context-aware switching paused'
          : 'Context-aware switching on',
        'info',
      ),
    })),

  ingestGatewayMetrics: (metrics, processes = [], foregroundApp) =>
    set((state) => {
      if (Object.keys(metrics).length === 0 && processes.length === 0) {
        const nextSeed = state.tickSeed + 1;
        const simulated = tickLiveTelemetry(state.cortex, nextSeed);
        const { state: cortex } = autoExecuteSafeDecisions(
          simulated,
          state.autoExecuteSafeActions,
        );
        return { tickSeed: nextSeed, telemetrySource: 'simulated', cortex };
      }
      const live = ingestLiveTelemetry(state.cortex, metrics, processes);
      const withNetwork = mergeNetworkEndpoints(live, processes);
      const { state: cortex } = autoExecuteSafeDecisions(
        withNetwork,
        state.autoExecuteSafeActions,
      );
      return {
        telemetrySource: 'gateway',
        cortex,
        ...(foregroundApp !== undefined ? { activeForegroundApp: foregroundApp } : {}),
      };
    }),

  toggleAutoExecuteSafeActions: () =>
    set((state) => {
      const enabled = !state.autoExecuteSafeActions;
      const { state: cortex, applied } = autoExecuteSafeDecisions(state.cortex, enabled);
      return {
        autoExecuteSafeActions: enabled,
        cortex,
        history:
          applied.length > 0
            ? recordHistory(state, 'Auto-execute safe actions', cortex)
            : state.history,
        toasts: withToast(
          state.toasts,
          enabled
            ? applied.length > 0
              ? `Auto-execute on — applied ${applied.length} safe action${applied.length === 1 ? '' : 's'}`
              : 'Auto-execute on for 95%+ confidence safe actions'
            : 'Auto-execute off',
          'info',
        ),
      };
    }),

  simulateRule: (ruleId) =>
    set((state) => {
      const result = simulateAutomationRule(state.cortex, ruleId);
      if (!result) return state;
      return { ruleSimulation: result };
    }),

  clearRuleSimulation: () => set({ ruleSimulation: null }),

  applyPlan: () =>
    set((state) => {
      const next = applyOptimizationPlanToState(state.cortex);
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, 'Applied optimization plan', next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
        toasts: changed
          ? withToast(state.toasts, 'Optimization plan applied', 'success', true)
          : withToast(state.toasts, 'Nothing left to apply — system already optimized', 'info'),
      };
    }),

  requestPlanReview: (plan) => set({ pendingReviewPlan: plan }),

  cancelPlanReview: () => set({ pendingReviewPlan: null }),

  confirmPlanExecution: () =>
    set((state) => {
      const plan = state.pendingReviewPlan;
      if (!plan) return state;
      const next = applyOptimizationPlanToState(state.cortex);
      const changed = next !== state.cortex;
      return {
        cortex: next,
        pendingReviewPlan: null,
        history: recordHistory(state, 'Applied optimization plan (reviewed)', next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
        toasts: changed
          ? withToast(
              state.toasts,
              `Plan applied: Health score +${plan.projectedHealthGainPts} pts`,
              'success',
              true,
            )
          : withToast(state.toasts, 'Nothing left to apply — system already optimized', 'info'),
      };
    }),

  undoLastChange: () =>
    set((state) => {
      const [last, ...rest] = state.history;
      if (!last) return state;
      const cleared = state.toasts.map((toast) =>
        toast.canUndo ? { ...toast, canUndo: false } : toast,
      );
      return {
        cortex: last.cortex,
        history: rest,
        dvrFrameIndex: Math.max(0, last.cortex.timelineSnapshots.length - 1),
        toasts: withToast(cleared, `Reverted: ${last.label}`, 'info'),
      };
    }),

  optimizeAll: () =>
    set((state) => {
      const next = optimizeAllBottlenecks(state.cortex);
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, 'Optimize bottlenecks', next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
        toasts: changed
          ? withToast(state.toasts, 'All bottlenecks optimized', 'success', true)
          : withToast(state.toasts, 'No active bottlenecks to resolve', 'info'),
      };
    }),

  optimizeProcess: (processId) =>
    set((state) => {
      const next = optimizeProcessById(state.cortex, processId);
      const name = state.cortex.processes.find((p) => p.id === processId)?.name ?? 'process';
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, `Optimize ${name}`, next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
        toasts: changed
          ? withToast(state.toasts, `Optimized ${name}`, 'success', true)
          : withToast(state.toasts, `${name} is already optimized`, 'info'),
      };
    }),

  applyGoal: (goal, opts) =>
    set((state) => {
      const next = applyGoalMode(state.cortex, goal);
      if (next === state.cortex) return state;
      const manual = (opts?.source ?? 'manual') === 'manual';
      return {
        cortex: next,
        contextAwareMode: manual ? false : state.contextAwareMode,
        history: recordHistory(state, `Switch goal to ${goal}`, next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
        toasts: withToast(
          state.toasts,
          manual
            ? `Goal set to ${goal} — context auto-switching paused`
            : `Auto-switched to ${goal} (${state.activeForegroundApp ?? 'foreground'})`,
          'info',
        ),
      };
    }),

  childNodeAction: (processId, childId, action) =>
    set((state) => {
      const next = updateProcessChildNode(state.cortex, processId, childId, action);
      return {
        cortex: next,
        history: recordHistory(state, `${action} ${childId}`, next),
      };
    }),

  toggleCleanupCandidate: (candidateId) =>
    set((state) => ({
      cortex: {
        ...state.cortex,
        cleanupCandidates: state.cortex.cleanupCandidates.map((c) =>
          c.id === candidateId ? { ...c, selected: !c.selected } : c,
        ),
      },
    })),

  cleanStorage: (candidateIds) =>
    set((state) => {
      const next = cleanSelectedStorage(state.cortex, candidateIds);
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, 'Clean storage', next),
        toasts: changed
          ? withToast(state.toasts, 'Selected storage cleaned', 'success', true)
          : withToast(state.toasts, 'Nothing selected to clean', 'info'),
      };
    }),

  organizeDesktop: () =>
    set((state) => {
      const next = organizeDesktopWorkspace(state.cortex);
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, 'Organize desktop', next),
        toasts: changed
          ? withToast(state.toasts, 'Desktop workspace organized', 'success', true)
          : withToast(state.toasts, 'Desktop is already organized', 'info'),
      };
    }),

  toggleStartup: (appId) =>
    set((state) => {
      const next = toggleStartupApp(state.cortex, appId);
      const name = state.cortex.startupApps.find((a) => a.id === appId)?.name ?? 'startup app';
      const enabled = state.cortex.startupApps.find((a) => a.id === appId)?.enabled;
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, `${enabled ? 'Disable' : 'Enable'} ${name}`, next),
        toasts: changed
          ? withToast(
              state.toasts,
              `${enabled ? 'Disabled' : 'Enabled'} ${name} at startup`,
              'success',
              true,
            )
          : state.toasts,
      };
    }),

  toggleRule: (ruleId) =>
    set((state) => {
      const next: CortexState = {
        ...state.cortex,
        automationRules: state.cortex.automationRules.map((r) =>
          r.id === ruleId ? { ...r, enabled: !r.enabled } : r,
        ),
      };
      return {
        cortex: next,
        history: recordHistory(state, 'Toggle automation rule', next),
      };
    }),

  triggerRule: (ruleId) =>
    set((state) => {
      const next = triggerAutomationRule(state.cortex, ruleId);
      const name = state.cortex.automationRules.find((r) => r.id === ruleId)?.name ?? 'rule';
      const changed = next !== state.cortex;
      return {
        cortex: next,
        history: recordHistory(state, `Run ${name}`, next),
        toasts: changed
          ? withToast(state.toasts, `Ran rule: ${name}`, 'success', true)
          : withToast(state.toasts, `Rule "${name}" made no changes`, 'info'),
      };
    }),

  addRule: (ruleInput) =>
    set((state) => {
      const next: CortexState = {
        ...state.cortex,
        automationRules: [
          {
            ...ruleInput,
            id: `rule-${Date.now()}`,
            triggerCount: 0,
          },
          ...state.cortex.automationRules,
        ],
      };
      return {
        cortex: next,
        history: recordHistory(state, `Add rule ${ruleInput.name}`, next),
      };
    }),

  dismissAlert: (alertId) =>
    set((state) => {
      const next: CortexState = {
        ...state.cortex,
        alerts: state.cortex.alerts.map((a) =>
          a.id === alertId ? { ...a, resolved: true } : a,
        ),
      };
      return {
        cortex: next,
        history: recordHistory(state, 'Resolve alert', next),
      };
    }),

  applyDecision: (decision) =>
    set((state) => {
      const toastFor = (changed: boolean, message: string) =>
        changed
          ? withToast(state.toasts, message, 'success', true)
          : withToast(state.toasts, 'No change — action was already applied', 'info');
      if (decision.actionType === 'disable_startup') {
        const next = toggleStartupApp(state.cortex, decision.targetId);
        return {
          cortex: next,
          history: recordHistory(state, 'Disable startup app', next),
          toasts: toastFor(next !== state.cortex, 'Startup app disabled'),
        };
      }
      if (decision.actionType === 'clean_candidate') {
        const next = cleanSelectedStorage(state.cortex, [decision.targetId]);
        return {
          cortex: next,
          history: recordHistory(state, 'Clean storage candidate', next),
          toasts: toastFor(next !== state.cortex, 'Storage candidate cleaned'),
        };
      }
      if (decision.actionType === 'optimize_process') {
        const next = optimizeProcessById(state.cortex, decision.targetId);
        return {
          cortex: next,
          history: recordHistory(state, 'Optimize process', next),
          dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
          toasts: toastFor(next !== state.cortex, 'Process optimized'),
        };
      }
      return state;
    }),

  resolveIncident: (incidentId) =>
    set((state) => {
      const target = state.cortex.incidents.find((inc) => inc.id === incidentId);
      const primaryExecutable = target?.affectedProcesses[0]?.toLowerCase();
      const primaryProcess = primaryExecutable
        ? state.cortex.processes.find((p) => p.executable.toLowerCase() === primaryExecutable)
        : undefined;
      const nextCortex = primaryProcess
        ? optimizeProcessById(state.cortex, primaryProcess.id)
        : state.cortex;
      const resolvedIncidents = nextCortex.incidents.map((inc) =>
        inc.id === incidentId ? { ...inc, status: 'Resolved' as const } : inc,
      );
      const next: CortexState = {
        ...nextCortex,
        incidents: resolvedIncidents,
        activityLog: target
          ? [
              {
                id: `act-${Date.now()}-${incidentId}`,
                timestamp: new Date().toLocaleTimeString([], { hour12: false }),
                actor: 'Operator' as const,
                summary: `Resolved ${target.incidentCode}`,
                outcome: target.rootCause,
              },
              ...nextCortex.activityLog,
            ].slice(0, 12)
          : nextCortex.activityLog,
      };
      const alreadyResolved = target?.status === 'Resolved';
      return {
        cortex: next,
        history: recordHistory(state, 'Resolve incident', nextCortex),
        toasts: alreadyResolved
          ? withToast(state.toasts, `${target?.incidentCode ?? 'Incident'} is already resolved`, 'info')
          : withToast(
              state.toasts,
              `Resolved ${target?.incidentCode ?? 'incident'}`,
              'success',
              true,
            ),
      };
    }),

  resetBaseline: () =>
    set({
      cortex: createInitialCortexState(),
      history: [],
      dvrFrameIndex: 1,
      dvrPlaying: false,
      dvrMarkerFilter: 'all',
      toasts: [],
      pendingCopilotContext: null,
      ruleSimulation: null,
      pendingReviewPlan: null,
      contextAwareMode: true,
      activeForegroundApp: null,
    }),

  setDvrFrame: (index) =>
    set((state) => ({
      dvrPlaying: false,
      dvrFrameIndex: clampFrame(index, state.cortex.timelineSnapshots.length),
    })),

  stepDvrFrame: (delta) =>
    set((state) => ({
      dvrPlaying: false,
      dvrFrameIndex: clampFrame(
        state.dvrFrameIndex + delta,
        state.cortex.timelineSnapshots.length,
      ),
    })),

  advancePlaybackFrame: () =>
    set((state) => {
      const len = state.cortex.timelineSnapshots.length;
      if (len === 0) return { dvrPlaying: false };
      return {
        dvrFrameIndex: state.dvrFrameIndex >= len - 1 ? 0 : state.dvrFrameIndex + 1,
      };
    }),

  toggleDvrPlay: () => set((state) => ({ dvrPlaying: !state.dvrPlaying })),

  setDvrPlaying: (playing) => set({ dvrPlaying: playing }),

  setDvrSpeed: (speed) => set({ dvrSpeed: speed }),

  setDvrMarkerFilter: (filter) =>
    set((state) => {
      const matching = filterSnapshotsByMarker(state.cortex.timelineSnapshots, filter);
      const nextFrame =
        matching.length > 0 && !matching.includes(state.dvrFrameIndex)
          ? matching[0]
          : state.dvrFrameIndex;
      return {
        dvrMarkerFilter: filter,
        dvrPlaying: false,
        dvrFrameIndex: nextFrame,
      };
    }),

  jumpToNextMarker: () =>
    set((state) => {
      const matching = filterSnapshotsByMarker(
        state.cortex.timelineSnapshots,
        state.dvrMarkerFilter,
      );
      if (matching.length === 0) return state;
      const nextMatch =
        matching.find((idx) => idx > state.dvrFrameIndex) ?? matching[0];
      return {
        dvrPlaying: false,
        dvrFrameIndex: nextMatch,
      };
    }),

  toggleIncidentOverlays: () =>
    set((state) => ({ dvrShowIncidentOverlays: !state.dvrShowIncidentOverlays })),

  toggleDvrSeries: (key) =>
    set((state) => {
      const next = {
        ...state.dvrVisibleSeries,
        [key]: !state.dvrVisibleSeries[key],
      };
      // Ensure at least one resource series stays visible
      if (!next.cpu && !next.ram && !next.gpu && !next.disk) {
        return state;
      }
      return { dvrVisibleSeries: next };
    }),
}));
