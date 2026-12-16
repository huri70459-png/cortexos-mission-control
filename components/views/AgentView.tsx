'use client';

import { AgentTaskRunner } from './AgentTaskRunner';

const AGENT_FLOW = [
  { step: '1', label: 'Plan', detail: 'The model picks one tool call from your task and history.' },
  { step: '2', label: 'Act', detail: 'The local gateway validates the call, checks your PIN and runs it.' },
  { step: '3', label: 'Observe', detail: 'Output or error is fed back so the model can adapt.' },
  { step: '4', label: 'Finish', detail: 'The agent stops with an answer or after 8 steps.' },
];

export function AgentView() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-semibold text-white">Agent</h1>
        <p className="text-sm text-slate-400 mt-1">
          Structured tool use: the model calls typed tools (PowerShell, Bash, file read, system info)
          through the PIN-gated local execution gateway.
        </p>
      </div>

      <AgentTaskRunner />

      <section className="rounded-2xl bg-surface/80 border border-white/[0.08] p-5 sm:p-6">
        <h2 className="text-sm font-display font-semibold text-white">How a run works</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {AGENT_FLOW.map((item) => (
            <div key={item.step} className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-white">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-accent-strong/20 text-accent font-mono text-[11px]">
                  {item.step}
                </span>
                {item.label}
              </div>
              <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{item.detail}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[11px] text-slate-400">
          Tools only reach a loopback gateway on your desktop. Start it with
          {' '}
          <code className="font-mono text-slate-200">GATEWAY_PIN=...</code> and
          {' '}
          <code className="font-mono text-slate-200">bun run gateway-server.ts</code>.
        </p>
      </section>
    </div>
  );
}
