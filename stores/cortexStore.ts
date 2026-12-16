import { create } from 'zustand';
import type {
  AutomationRule,
  CortexState,
  GoalMode,
  SystemDecisionItem,
  TimelineMarkerCategory,
} from '@/lib/cortex-types';
import {
  applyGoalMode,
  applyOptimizationPlan as applyOptimizationPlanToState,
  cleanSelectedStorage,
  createInitialCortexState,
  filterSnapshotsByMarker,
  optimizeAllBottlenecks,
  optimizeProcessById,
  organizeDesktopWorkspace,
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

  // Lifecycle & Engine Actions
  hydrateFromStorage: (rawJson: string | null) => void;
  toggleStreaming: () => void;
  tickTelemetry: () => void;
  applyPlan: () => void;
  undoLastChange: () => void;
  optimizeAll: () => void;
  optimizeProcess: (processId: string) => void;
  applyGoal: (goal: GoalMode) => void;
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

  hydrateFromStorage: (rawJson) =>
    set((state) => {
      if (!rawJson) {
        return { hydrated: true };
      }
      const parsed = parsePersistedState(rawJson);
      if (parsed) {
        return {
          cortex: parsed,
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
      return {
        tickSeed: nextSeed,
        cortex: tickLiveTelemetry(state.cortex, nextSeed),
      };
    }),

  applyPlan: () =>
    set((state) => {
      const next = applyOptimizationPlanToState(state.cortex);
      return {
        cortex: next,
        history: recordHistory(state, 'Applied optimization plan', next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
      };
    }),

  undoLastChange: () =>
    set((state) => {
      const [last, ...rest] = state.history;
      if (!last) return state;
      return {
        cortex: last.cortex,
        history: rest,
        dvrFrameIndex: Math.max(0, last.cortex.timelineSnapshots.length - 1),
      };
    }),

  optimizeAll: () =>
    set((state) => {
      const next = optimizeAllBottlenecks(state.cortex);
      return {
        cortex: next,
        history: recordHistory(state, 'Optimize bottlenecks', next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
      };
    }),

  optimizeProcess: (processId) =>
    set((state) => {
      const next = optimizeProcessById(state.cortex, processId);
      const name = state.cortex.processes.find((p) => p.id === processId)?.name ?? 'process';
      return {
        cortex: next,
        history: recordHistory(state, `Optimize ${name}`, next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
      };
    }),

  applyGoal: (goal) =>
    set((state) => {
      const next = applyGoalMode(state.cortex, goal);
      return {
        cortex: next,
        history: recordHistory(state, `Switch goal to ${goal}`, next),
        dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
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
      return {
        cortex: next,
        history: recordHistory(state, 'Clean storage', next),
      };
    }),

  organizeDesktop: () =>
    set((state) => {
      const next = organizeDesktopWorkspace(state.cortex);
      return {
        cortex: next,
        history: recordHistory(state, 'Organize desktop', next),
      };
    }),

  toggleStartup: (appId) =>
    set((state) => {
      const next = toggleStartupApp(state.cortex, appId);
      const name = state.cortex.startupApps.find((a) => a.id === appId)?.name ?? 'startup app';
      const enabled = state.cortex.startupApps.find((a) => a.id === appId)?.enabled;
      return {
        cortex: next,
        history: recordHistory(state, `${enabled ? 'Disable' : 'Enable'} ${name}`, next),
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
      return {
        cortex: next,
        history: recordHistory(state, `Run ${name}`, next),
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
      if (decision.actionType === 'disable_startup') {
        const next = toggleStartupApp(state.cortex, decision.targetId);
        return {
          cortex: next,
          history: recordHistory(state, 'Disable startup app', next),
        };
      }
      if (decision.actionType === 'clean_candidate') {
        const next = cleanSelectedStorage(state.cortex, [decision.targetId]);
        return {
          cortex: next,
          history: recordHistory(state, 'Clean storage candidate', next),
        };
      }
      if (decision.actionType === 'optimize_process') {
        const next = optimizeProcessById(state.cortex, decision.targetId);
        return {
          cortex: next,
          history: recordHistory(state, 'Optimize process', next),
          dvrFrameIndex: Math.max(0, next.timelineSnapshots.length - 1),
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
      return {
        cortex: {
          ...nextCortex,
          incidents: nextCortex.incidents.map((inc) =>
            inc.id === incidentId ? { ...inc, status: 'Resolved' as const } : inc,
          ),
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
        },
        history: recordHistory(state, 'Resolve incident', nextCortex),
      };
    }),

  resetBaseline: () =>
    set({
      cortex: createInitialCortexState(),
      history: [],
      dvrFrameIndex: 1,
      dvrPlaying: false,
      dvrMarkerFilter: 'all',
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
