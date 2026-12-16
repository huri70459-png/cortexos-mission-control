'use client';

import { useState } from 'react';
import { Bot, CheckCircle2, History, ShieldAlert } from 'lucide-react';
import type { IncidentReport } from '@/lib/cortex-types';
import { useCortexStore } from '@/stores/cortexStore';

interface IncidentCenterPanelProps {
  incidents: IncidentReport[];
  onResolveIncident: (incidentId: string) => void;
  onJumpToIncident: (incidentCode: string) => void;
  onViewAllReports: () => void;
}

type IncidentFilter = 'all' | 'Monitoring' | 'Resolved';

export function IncidentCenterPanel({
  incidents,
  onResolveIncident,
  onJumpToIncident,
  onViewAllReports,
}: IncidentCenterPanelProps) {
  const [filter, setFilter] = useState<IncidentFilter>('all');
  const openCopilotContext = useCortexStore((s) => s.openCopilotContext);

  const openCount = incidents.filter((i) => i.status === 'Monitoring').length;
  const visibleIncidents =
    filter === 'all' ? incidents : incidents.filter((i) => i.status === filter);

  return (
    <section
      aria-label="Incident Center"
      data-testid="command-incident-center"
      className="rounded-2xl bg-surface/75 border border-white/[0.08] p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-crit" aria-hidden="true" />
          <h3 className="text-base font-display font-semibold text-white">
            Incident Center
          </h3>
          <span className="font-mono tabular-nums text-xs text-slate-400">
            · {openCount} active
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Filter incidents by resolution status"
            className="flex items-center gap-1 p-0.5 rounded-lg bg-bg/70 border border-white/[0.07]"
          >
            {(['all', 'Monitoring', 'Resolved'] as IncidentFilter[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={filter === tab}
                onClick={() => setFilter(tab)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab
                    ? 'bg-accent-strong text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {tab === 'all' ? 'All' : tab}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onViewAllReports}
            className="text-xs font-medium text-accent hover:text-blue-300 transition-colors whitespace-nowrap shrink-0"
          >
            Full Reports
          </button>
        </div>
      </div>

      {visibleIncidents.length === 0 ? (
        <div className="py-8 text-center text-sm text-slate-400">
          No incidents match the selected status filter.
        </div>
      ) : (
        <div className="divide-y divide-white/[0.07]">
          {visibleIncidents.map((inc) => (
            <article key={inc.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-accent">
                    {inc.incidentCode}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span
                    className={
                      inc.severity === 'High'
                        ? 'text-crit font-medium'
                        : inc.severity === 'Moderate'
                          ? 'text-warn font-medium'
                          : 'text-slate-300'
                    }
                  >
                    Severity: {inc.severity}
                  </span>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-slate-400">Start: {inc.startTime}</span>
                </div>

                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    inc.status === 'Resolved' ? 'text-ok' : 'text-warn'
                  }`}
                >
                  {inc.status === 'Resolved' && (
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  {inc.status}
                </span>
              </div>

              <div className="text-sm font-medium text-white">{inc.title}</div>

              <div className="text-xs text-slate-300">
                <span className="text-slate-400">Root cause:</span> {inc.rootCause}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <div className="text-xs font-mono text-slate-400">
                  Affected:{' '}
                  <span className="text-slate-200">
                    {inc.affectedProcesses.join(', ')}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openCopilotContext('incident', inc.id)}
                    aria-label={`Ask Copilot about ${inc.incidentCode}`}
                    title="Ask Cortex Copilot about this incident"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <Bot className="w-3 h-3 text-accent" aria-hidden="true" />
                    Ask Copilot
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToIncident(inc.incidentCode)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <History className="w-3 h-3" aria-hidden="true" />
                    Inspect Frame
                  </button>

                  {inc.status === 'Monitoring' && (
                    <button
                      type="button"
                      onClick={() => onResolveIncident(inc.id)}
                      className="px-3 py-1 text-xs font-medium text-white bg-accent-strong hover:bg-accent-hover rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      Resolve Incident
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
