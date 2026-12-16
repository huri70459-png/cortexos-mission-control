'use client';

import { useEffect } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, CheckCircle2, ShieldCheck, X, Zap } from 'lucide-react';
import { useCortexStore } from '@/stores/cortexStore';

export function ReviewModal() {
  const plan = useCortexStore((s) => s.pendingReviewPlan);
  const confirm = useCortexStore((s) => s.confirmPlanExecution);
  const cancel = useCortexStore((s) => s.cancelPlanReview);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!plan) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') cancel();
    };
    const onCloseModals = () => cancel();
    window.addEventListener('keydown', onKey);
    window.addEventListener('cortex:close-modals', onCloseModals);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('cortex:close-modals', onCloseModals);
    };
  }, [plan, cancel]);

  return (
    <AnimatePresence>
      {plan && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.15 }}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={cancel}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="review-plan-title"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 20 }}
            transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 400, damping: 30 }}
            className="w-full max-w-lg rounded-2xl bg-surface border border-white/[0.1] shadow-2xl overflow-hidden"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="p-5 border-b border-white/[0.08] flex items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 shrink-0 rounded-xl bg-accent/15 border border-accent/30 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5 text-accent" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2 id="review-plan-title" className="text-lg font-display font-semibold text-white">
                    Review Optimization Plan
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Cortex AI recommends {plan.items.length} action{plan.items.length === 1 ? '' : 's'} to improve system health.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={cancel}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                aria-label="Close review modal"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="px-5 py-3 bg-ok/5 border-b border-ok/20 flex items-center gap-2">
              <Zap className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
              <span className="text-sm font-medium text-ok">
                Projected Health Gain: +{plan.projectedHealthGainPts} points (→ {plan.healthScoreProjected}/100)
              </span>
            </div>

            <div className="p-5 max-h-[320px] overflow-y-auto space-y-2.5 custom-scrollbar">
              {plan.items.map((item, index) => (
                <motion.div
                  key={item.id}
                  initial={reduceMotion ? false : { opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: reduceMotion ? 0 : index * 0.04 }}
                  className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]"
                >
                  {item.kind === 'startup' ? (
                    <AlertTriangle className="w-4 h-4 text-warn shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-white truncate">{item.title}</span>
                      <span className="text-xs font-mono tabular-nums text-ok shrink-0">
                        {item.estimatedGain}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">{item.detail}</p>
                  </div>
                </motion.div>
              ))}
            </div>

            <div className="p-5 border-t border-white/[0.08] bg-surface-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={cancel}
                className="px-4 py-2 text-sm font-medium text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirm}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-accent-strong hover:bg-accent-hover rounded-lg transition-colors shadow-lg shadow-accent-strong/20"
              >
                <Zap className="w-4 h-4" aria-hidden="true" />
                Confirm &amp; Apply
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
