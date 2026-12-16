'use client';

import { useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Circle,
  Loader2,
  Play,
  Square,
  Terminal,
  Wrench,
} from 'lucide-react';
import {
  DEFAULT_MAX_AGENT_ITERATIONS,
  runAgentTask,
  type AgentStepRecord,
} from '@/lib/agent-loop';

export function AgentTaskRunner() {
  const [task, setTask] = useState('');
  const [pin, setPin] = useState('');
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<AgentStepRecord[]>([]);
  const [thought, setThought] = useState('');
  const [finalAnswer, setFinalAnswer] = useState('');
  const [error, setError] = useState('');
  const abortRef = useRef<AbortController | null>(null);
  const prefersReducedMotion = useReducedMotion();

  async function startRun() {
    const trimmed = task.trim();
    if (!trimmed || running) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    setSteps([]);
    setThought('');
    setFinalAnswer('');
    setError('');

    const result = await runAgentTask({
      task: trimmed,
      ...(pin.trim() ? { pin: pin.trim() } : {}),
      maxIterations: DEFAULT_MAX_AGENT_ITERATIONS,
      signal: controller.signal,
      onThought: (nextThought) => setThought(nextThought),
      onStep: (step) => {
        setSteps((prev) => [...prev, step]);
        setThought('');
      },
    });

    if (controller.signal.aborted) {
      setError('Run stopped by operator.');
    } else if (result.success) {
      setFinalAnswer(result.finalAnswer);
    } else {
      setError(result.error || 'Agent could not finish the task.');
    }
    setSteps(result.steps);
    setThought('');
    setRunning(false);
    abortRef.current = null;
  }

  function stopRun() {
    abortRef.current?.abort();
  }

  return (
    <section className="rounded-2xl bg-surface/80 border border-white/[0.08] p-5 sm:p-6 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-accent-strong/15 border border-accent/30 flex items-center justify-center shrink-0">
          <Terminal className="w-5 h-5 text-accent" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-display font-semibold text-white">Agent Task Runner</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Give the agent one concrete task. It plans a step, calls a local tool through the PIN-gated
            gateway, reads the result, and repeats until done (max {DEFAULT_MAX_AGENT_ITERATIONS} steps).
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void startRun();
        }}
        className="space-y-3"
      >
        <label className="block">
          <span className="text-xs font-medium text-slate-300">Task</span>
          <textarea
            value={task}
            onChange={(e) => setTask(e.target.value)}
            rows={2}
            maxLength={2000}
            disabled={running}
            placeholder="e.g. Inspect disk usage on C: and report the top 3 largest folders"
            className="mt-1 w-full px-3 py-2.5 text-sm bg-bg/90 border border-white/10 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-accent resize-y min-h-[44px] disabled:opacity-60"
          />
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <label className="flex-1">
            <span className="sr-only">Execution PIN</span>
            <input
              type="password"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              disabled={running}
              autoComplete="off"
              maxLength={256}
              placeholder="Execution PIN (required by gateway)"
              className="w-full px-3 py-2.5 text-sm bg-bg/90 border border-white/10 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-accent min-h-[44px] disabled:opacity-60"
            />
          </label>
          {running ? (
            <button
              type="button"
              onClick={stopRun}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-danger/80 hover:bg-danger rounded-xl transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Square className="w-4 h-4" aria-hidden="true" />
              Stop
            </button>
          ) : (
            <button
              type="submit"
              disabled={!task.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-accent-strong hover:bg-accent-hover disabled:opacity-50 rounded-xl transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Play className="w-4 h-4" aria-hidden="true" />
              Run task
            </button>
          )}
        </div>
      </form>

      {(steps.length > 0 || thought) && (
        <ol className="space-y-2.5" aria-live="polite">
          <AnimatePresence initial={false}>
            {steps.map((step, index) => (
              <motion.li
                key={`${step.iteration}-${index}-${step.toolName}`}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                className={`rounded-xl border p-3.5 ${
                  step.success
                    ? 'border-ok/25 bg-ok/[0.06]'
                    : 'border-danger/25 bg-danger/[0.06]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs">
                  {step.success ? (
                    <CheckCircle2 className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-danger shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-medium text-white truncate">{step.toolName}</span>
                  <span className="ml-auto text-slate-400 shrink-0">Step {step.iteration}</span>
                </div>
                {step.thought && <p className="mt-1.5 text-xs text-slate-300">{step.thought}</p>}
                <pre className="mt-2 text-[11px] leading-relaxed text-slate-200 bg-black/30 rounded-lg px-3 py-2 overflow-x-auto whitespace-pre-wrap break-words max-h-40 overflow-y-auto">
                  {step.observation || 'No output.'}
                </pre>
              </motion.li>
            ))}
            {running && (
              <motion.li
                key="pending"
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 flex items-center gap-2 text-xs text-slate-300"
                role="status"
              >
                <Loader2 className="w-4 h-4 text-accent animate-spin motion-reduce:animate-none" aria-hidden="true" />
                {thought || 'Planning next step...'}
              </motion.li>
            )}
          </AnimatePresence>
        </ol>
      )}

      {finalAnswer && (
        <div className="rounded-xl border border-accent/30 bg-accent-strong/10 p-4">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-accent">
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
            Final Answer
          </div>
          <p className="mt-2 text-sm text-white whitespace-pre-wrap break-words">{finalAnswer}</p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-danger/30 bg-danger/10 p-4 flex items-start gap-2 text-xs text-red-200"
        >
          <Wrench className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {!running && steps.length === 0 && !error && (
        <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
          <Circle className="w-4 h-4 text-slate-500" aria-hidden="true" />
          No agent run yet. Tools execute only through the local gateway with your PIN.
        </div>
      )}
    </section>
  );
}
