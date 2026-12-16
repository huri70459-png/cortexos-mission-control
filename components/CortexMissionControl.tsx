'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Bell,
  Bot,
  BookOpen,
  Cpu,
  FolderKanban,
  HardDrive,
  Home,
  Layers,
  Menu,
  PanelLeft,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import type {
  CopilotActionSuggestion,
  NavSection,
} from '@/lib/cortex-types';
import {
  computeHealthBreakdown,
} from '@/lib/cortex-engine';
import { serializePersistedState, useCortexStore } from '@/stores/cortexStore';
import { FloatingHudOverlay } from '@/components/FloatingHudOverlay';
import { LivePulseIndicator } from '@/components/ui/LivePulseIndicator';
import { ToastContainer } from '@/components/ui/ToastContainer';
import { useKeyboardShortcuts } from '@/hooks/useKeyboardShortcuts';
import { useRealTelemetry } from '@/hooks/useRealTelemetry';
import { useContextAwareness } from '@/hooks/useContextAwareness';
import { SmartScanView } from '@/components/views/SmartScanView';
import { CommandCenterView } from '@/components/views/CommandCenterView';
import { PerformanceView } from '@/components/views/PerformanceView';
import { ProcessesView } from '@/components/views/ProcessesView';
import { StorageView } from '@/components/views/StorageView';
import { DesktopAiView } from '@/components/views/DesktopAiView';
import { StartupRulesView } from '@/components/views/StartupRulesView';
import { CopilotView } from '@/components/views/CopilotView';
import { AgentView } from '@/components/views/AgentView';
import { AlertsReportsView } from '@/components/views/AlertsReportsView';
import { DocsView } from '@/components/views/DocsView';
import { ReviewModal } from '@/components/ui/ReviewModal';

const STORAGE_KEY = 'cortexos_mission_control_state_v4';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'smart-scan', label: 'Smart Scan', icon: Sparkles },
  { id: 'command-center', label: 'Command Center', icon: Home },
  { id: 'performance', label: 'Timeline DVR', icon: Activity },
  { id: 'processes', label: 'Processes', icon: Cpu },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'desktop-ai', label: 'Desktop AI', icon: FolderKanban },
  { id: 'startup-rules', label: 'Startup & Rules', icon: Sliders },
  { id: 'copilot', label: 'AI Copilot', icon: Bot },
  { id: 'agent', label: 'Agent', icon: Terminal },
  { id: 'alerts-reports', label: 'Alerts & Reports', icon: Bell },
  { id: 'docs', label: 'Docs', icon: BookOpen },
];

export function CortexMissionControl() {
  const state = useCortexStore((s) => s.cortex);
  const hydrated = useCortexStore((s) => s.hydrated);
  const streaming = useCortexStore((s) => s.streaming);
  const reduceMotion = useReducedMotion();

  const highImpactProcs = state.processes.filter(
    (p) => !p.optimized && (p.impact === 'High' || p.isLeakSuspected),
  );

  const hydrateFromStorage = useCortexStore((s) => s.hydrateFromStorage);
  const toggleStreaming = useCortexStore((s) => s.toggleStreaming);
  const handleOptimizeAll = useCortexStore((s) => s.optimizeAll);
  const handleOptimizeProcess = useCortexStore((s) => s.optimizeProcess);
  const handleChangeGoal = useCortexStore((s) => s.applyGoal);
  const handleChildNodeAction = useCortexStore((s) => s.childNodeAction);
  const handleToggleCleanupCandidate = useCortexStore((s) => s.toggleCleanupCandidate);
  const handleCleanStorage = useCortexStore((s) => s.cleanStorage);
  const handleOrganizeDesktop = useCortexStore((s) => s.organizeDesktop);
  const handleToggleStartup = useCortexStore((s) => s.toggleStartup);
  const handleToggleRule = useCortexStore((s) => s.toggleRule);
  const handleTriggerRule = useCortexStore((s) => s.triggerRule);
  const handleAddRule = useCortexStore((s) => s.addRule);
  const handleDismissAlert = useCortexStore((s) => s.dismissAlert);
  const handleApplyDecision = useCortexStore((s) => s.applyDecision);
  const handleResolveIncident = useCortexStore((s) => s.resolveIncident);
  const resetBaseline = useCortexStore((s) => s.resetBaseline);
  const activeSection = useCortexStore((s) => s.activeSection);
  const setActiveSection = useCortexStore((s) => s.setActiveSection);
  const requestCopilotFocus = useCortexStore((s) => s.requestCopilotFocus);

  const [hudOpen, setHudOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [railCollapsed, setRailCollapsed] = useState(false);

  useKeyboardShortcuts();
  useRealTelemetry();
  useContextAwareness();

  // Escape closes every transient overlay (HUD, mobile nav, drawers).
  useEffect(() => {
    const closeModals = () => {
      setHudOpen(false);
      setMobileNavOpen(false);
    };
    window.addEventListener('cortex:close-modals', closeModals);
    return () => window.removeEventListener('cortex:close-modals', closeModals);
  }, []);

  // Hydrate persisted state once on mount via microtask to avoid React 19 set-state-in-effect warning
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        hydrateFromStorage(raw);
      } catch {
        hydrateFromStorage(null);
      }
    });
    return () => {
      active = false;
    };
  }, [hydrateFromStorage]);

  // Persist changes to localStorage
  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, serializePersistedState(state));
    } catch {
      // Ignore quota errors
    }
  }, [state, hydrated]);

  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeSection) ?? NAV_ITEMS[0];
  const health = computeHealthBreakdown(state);
  const openAlertCount = state.alerts.filter((a) => !a.resolved).length;

  const handleNavigate = (section: NavSection) => {
    setActiveSection(section);
    setMobileNavOpen(false);
  };

  const handleExecuteSuggestion = (suggestion: CopilotActionSuggestion) => {
    if (suggestion.actionType === 'optimize_process' && suggestion.targetId) {
      handleOptimizeProcess(suggestion.targetId);
    } else if (suggestion.actionType === 'clean_storage') {
      handleCleanStorage();
    } else if (suggestion.actionType === 'organize_desktop') {
      handleOrganizeDesktop();
    } else if (suggestion.actionType === 'disable_startup' && suggestion.targetId) {
      handleToggleStartup(suggestion.targetId);
    } else {
      handleOptimizeAll();
    }
  };

  const handleResetDemo = () => {
    resetBaseline();
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  };

  const healthTone =
    health.score >= 80 ? 'var(--color-ok)' : health.score >= 55 ? 'var(--color-warn)' : 'var(--color-crit)';

  const renderHealthGauge = () => {
    const radius = 34;
    const circumference = 2 * Math.PI * radius;
    const arc = 0.75; // three-quarter turn, like a gauge
    const dash = circumference * arc;
    const filled = (Math.min(100, Math.max(0, health.score)) / 100) * dash;

    return (
      <div className="flex items-center gap-3 px-2 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
        <svg width="56" height="56" viewBox="0 0 56 56" className="shrink-0 -rotate-[135deg]">
          <circle
            cx="28" cy="28" r={radius} fill="none" stroke="var(--color-line)" strokeWidth="6"
            strokeLinecap="round" strokeDasharray={`${dash} ${circumference}`}
          />
          <circle
            cx="28" cy="28" r={radius} fill="none" stroke={healthTone} strokeWidth="6"
            strokeLinecap="round" strokeDasharray={`${filled} ${circumference}`}
          />
        </svg>
        <div className="min-w-0">
          <div className="font-mono text-xl text-white tabular-nums leading-none">
            {health.score}
            <span className="text-xs text-slate-400">/100</span>
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {openAlertCount > 0
              ? `${openAlertCount} alert${openAlertCount === 1 ? '' : 's'} open`
              : 'All clear'}
          </div>
        </div>
      </div>
    );
  };

  const renderSidebarContent = (isMobileDrawer = false) => (
    <div className={`flex flex-col h-full justify-between ${railCollapsed && !isMobileDrawer ? 'p-3' : 'p-4'} pb-14`}>
      <div>
        <div className={`${railCollapsed && !isMobileDrawer ? 'px-0' : 'px-2'} py-2 mb-4 flex items-center justify-between gap-2`}>
          {!(railCollapsed && !isMobileDrawer) && (
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              CortexOS
            </span>
          )}
          <div className="flex items-center gap-2">
            {!isMobileDrawer && (
              <button
                type="button"
                onClick={() => setRailCollapsed((c) => !c)}
                aria-label={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar to icons'}
                aria-pressed={railCollapsed}
                className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}
            {isMobileDrawer && (
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {!(railCollapsed && !isMobileDrawer) && renderHealthGauge()}

        <nav aria-label="Primary Mission Control Navigation" className="space-y-1 mt-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const collapsed = railCollapsed && !isMobileDrawer;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.label}
                className={`w-full flex items-center justify-between gap-3 ${collapsed ? 'px-0 py-2.5 justify-center' : 'px-3 py-2.5'} rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-accent-strong/15 text-white border border-accent/35'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                {collapsed ? (
                  <span className="relative inline-flex items-center justify-center">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-accent' : 'text-slate-400'
                      }`}
                    />
                    {item.id === 'alerts-reports' && openAlertCount > 0 && (
                      <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-warn text-bg font-mono text-[10px] leading-[14px] text-center">
                        {openAlertCount}
                      </span>
                    )}
                  </span>
                ) : (
                  <>
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-accent' : 'text-slate-400'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'alerts-reports' && openAlertCount > 0 && (
                      <span className="font-mono tabular-nums text-xs text-warn">
                        {openAlertCount}
                      </span>
                    )}
                  </>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className={`${railCollapsed && !isMobileDrawer ? 'px-0' : ''} pt-4 border-t border-white/[0.07] space-y-2`}>
        <button
          type="button"
          onClick={toggleStreaming}
          title={streaming ? 'Telemetry Live' : 'Telemetry Paused'}
          className={`flex items-center justify-between gap-2 py-2 text-xs text-slate-300 bg-white/[0.03] hover:bg-white/[0.07] rounded-lg transition-colors ${
            railCollapsed && !isMobileDrawer ? 'px-2' : 'w-full px-3'
          }`}
        >
          <span className="flex items-center gap-2">
            {streaming ? (
              <Pause className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
            ) : (
              <Play className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            )}
            {!(railCollapsed && !isMobileDrawer) && (
              <span>{streaming ? 'Telemetry Live' : 'Telemetry Paused'}</span>
            )}
          </span>
          {!(railCollapsed && !isMobileDrawer) && (
            <span className="font-mono text-xs text-slate-400">
              {streaming ? '1.8s' : 'Hold'}
            </span>
          )}
        </button>

        {!(railCollapsed && !isMobileDrawer) && (
          <button
            type="button"
            onClick={handleResetDemo}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-400 hover:text-white hover:bg-white/[0.04] rounded-lg transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Baseline</span>
          </button>
        )}

        {!(railCollapsed && !isMobileDrawer) && (
          <div className="hidden lg:flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pt-1 font-mono text-[10px] text-muted">
            <span><kbd className="text-slate-300">⌘K</kbd> Copilot</span>
            <span aria-hidden="true">·</span>
            <span><kbd className="text-slate-300">Space</kbd> DVR</span>
            <span aria-hidden="true">·</span>
            <span><kbd className="text-slate-300">Esc</kbd> Close</span>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`min-h-screen bg-bg text-text flex ${
        hydrated ? '' : 'pointer-events-none'
      }`}
      aria-busy={!hydrated}
    >
      {/* Subtle atmospheric background mesh */}
      <div
        className="pointer-events-none fixed inset-0 overflow-hidden"
        aria-hidden="true"
      >
        <div className="absolute -top-48 left-1/4 w-[640px] h-[420px] rounded-full bg-accent/[0.06] blur-3xl" />
        <div className="absolute bottom-0 right-1/5 w-[520px] h-[360px] rounded-full bg-accent/[0.05] blur-3xl" />
      </div>

      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-r border-white/[0.08] bg-bg/90 backdrop-blur-xl sticky top-0 h-screen z-20 transition-[width] ${
          railCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-bg border-r border-white/10 h-full z-50">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar Contract */}
        <header className="relative lg:sticky lg:top-0 z-20 h-16 px-4 sm:px-6 lg:px-8 border-b border-white/[0.08] bg-bg/80 backdrop-blur-xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0 flex-1 overflow-hidden">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/[0.06]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <h1 className="min-w-0 font-display text-base sm:text-lg font-semibold text-white truncate">
              <span className="hidden lg:inline text-slate-400 font-normal">Mission Control / </span>
              {activeNavItem.label}
            </h1>
            <LivePulseIndicator live={streaming} className="shrink-0" />
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={requestCopilotFocus}
              title="Ask Cortex Copilot (Ctrl/⌘ + K)"
              aria-label="Ask Cortex Copilot"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 text-xs font-medium rounded-lg border border-line bg-white/[0.04] hover:bg-white/[0.08] text-slate-200 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Bot className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              <span className="hidden md:inline">Ask Copilot</span>
              <kbd className="hidden lg:inline font-mono text-[10px] text-muted">⌘K</kbd>
            </button>
            <motion.button
              type="button"
              onClick={hydrated ? handleOptimizeAll : undefined}
              disabled={!hydrated || highImpactProcs.length === 0}
              whileHover={!reduceMotion && highImpactProcs.length > 0 ? { scale: 1.02 } : undefined}
              whileTap={!reduceMotion && highImpactProcs.length > 0 ? { scale: 0.98 } : undefined}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 bg-accent-strong border-accent hover:bg-accent-hover text-white disabled:opacity-70 disabled:cursor-default"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              {highImpactProcs.length > 0 ? 'Resolve Bottlenecks' : 'System Optimized'}
            </motion.button>
            <button
              type="button"
              onClick={() => setHudOpen((o) => !o)}
              aria-pressed={hudOpen}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                hudOpen
                  ? 'bg-accent-strong border-accent text-white'
                  : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/10 text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" aria-hidden="true" />
              {hudOpen ? 'Hide HUD' : 'HUD Overlay'}
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <ToastContainer />
          <ReviewModal />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeSection === 'smart-scan' && (
                <SmartScanView state={state} onNavigate={handleNavigate} />
              )}

              {activeSection === 'command-center' && (
                <CommandCenterView
                  state={state}
                  streaming={streaming}
                  onOptimizeAll={handleOptimizeAll}
                  onOptimizeProcess={handleOptimizeProcess}
                  onCleanStorage={() => handleCleanStorage()}
                  onResolveIncident={handleResolveIncident}
                  onChangeGoal={handleChangeGoal}
                  onNavigate={handleNavigate}
                />
              )}

              {activeSection === 'performance' && <PerformanceView state={state} />}

              {activeSection === 'processes' && (
                <ProcessesView
                  state={state}
                  onOptimizeProcess={handleOptimizeProcess}
                  onChildNodeAction={handleChildNodeAction}
                />
              )}

              {activeSection === 'storage' && (
                <StorageView
                  state={state}
                  onToggleCandidate={handleToggleCleanupCandidate}
                  onCleanSelected={handleCleanStorage}
                />
              )}

              {activeSection === 'desktop-ai' && (
                <DesktopAiView
                  state={state}
                  onOrganizeDesktop={handleOrganizeDesktop}
                />
              )}

              {activeSection === 'startup-rules' && (
                <StartupRulesView
                  state={state}
                  onToggleStartup={handleToggleStartup}
                  onToggleRule={handleToggleRule}
                  onTriggerRule={handleTriggerRule}
                  onAddRule={handleAddRule}
                  onApplyDecision={handleApplyDecision}
                />
              )}

              {activeSection === 'copilot' && (
                <CopilotView
                  state={state}
                  onExecuteSuggestion={handleExecuteSuggestion}
                />
              )}

              {activeSection === 'agent' && <AgentView />}

              {activeSection === 'alerts-reports' && (
                <AlertsReportsView
                  state={state}
                  onDismissAlert={handleDismissAlert}
                  onOptimizeAll={handleOptimizeAll}
                  onCleanStorage={() => handleCleanStorage()}
                  onOrganizeDesktop={handleOrganizeDesktop}
                  onResolveIncident={handleResolveIncident}
                />
              )}

              {activeSection === 'docs' && <DocsView />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* VisionOS / Afterburner Floating HUD Overlay */}
      <AnimatePresence>
        {hudOpen && (
          <FloatingHudOverlay
            metrics={state.metrics}
            open={hudOpen}
            onClose={() => setHudOpen(false)}
          />
        )}
      </AnimatePresence>

    </div>
  );
}
