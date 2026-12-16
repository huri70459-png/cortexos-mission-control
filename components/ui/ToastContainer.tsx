'use client';

import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Info, Undo2, X } from 'lucide-react';
import type { Toast, ToastType } from '@/lib/cortex-types';
import { useCortexStore } from '@/stores/cortexStore';

const TOAST_DURATION_MS = 4500;
const UNDO_TOAST_DURATION_MS = 7000;

const TOAST_STYLES: Record<
  ToastType,
  { icon: typeof CheckCircle2; className: string; iconClassName: string }
> = {
  success: {
    icon: CheckCircle2,
    className: 'border-ok/30 bg-surface-2/95',
    iconClassName: 'text-ok',
  },
  error: {
    icon: AlertTriangle,
    className: 'border-crit/30 bg-surface-2/95',
    iconClassName: 'text-crit',
  },
  info: {
    icon: Info,
    className: 'border-line bg-surface-2/95',
    iconClassName: 'text-accent',
  },
};

function ToastItem({ toast }: { toast: Toast }) {
  const removeToast = useCortexStore((s) => s.removeToast);
  const undoLastChange = useCortexStore((s) => s.undoLastChange);
  const style = TOAST_STYLES[toast.type];
  const Icon = style.icon;
  const duration = toast.canUndo ? UNDO_TOAST_DURATION_MS : TOAST_DURATION_MS;

  const remainingRef = useRef(duration);
  const startedAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    const start = () => {
      startedAtRef.current = Date.now();
      timerRef.current = setTimeout(() => removeToast(toast.id), remainingRef.current);
    };
    start();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (!pausedRef.current) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
      }
    };
  }, [removeToast, toast.id]);

  const pause = () => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
  };

  const resume = () => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(() => removeToast(toast.id), remainingRef.current);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.97 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      onMouseEnter={pause}
      onMouseLeave={resume}
      onFocus={pause}
      onBlur={resume}
      className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-lg backdrop-blur-md ${style.className}`}
    >
      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${style.iconClassName}`} aria-hidden="true" />
      <p className="flex-1 text-sm text-text leading-snug break-words">{toast.message}</p>
      <div className="flex items-center gap-1 shrink-0">
        {toast.canUndo && (
          <button
            type="button"
            onClick={() => {
              undoLastChange();
              removeToast(toast.id);
            }}
            className="inline-flex items-center gap-1 min-h-11 sm:min-h-0 px-2 py-1 -my-1 text-xs font-semibold text-accent hover:text-accent-strong rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
            Undo
          </button>
        )}
        <button
          type="button"
          onClick={() => removeToast(toast.id)}
          aria-label="Dismiss notification"
          className="inline-flex items-center justify-center w-8 h-8 sm:w-6 sm:h-6 -my-1 -mr-1 rounded-md text-muted hover:text-text hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </motion.div>
  );
}

export function ToastContainer() {
  const toasts = useCortexStore((s) => s.toasts);

  return (
    <div
      role="region"
      aria-live="polite"
      aria-label="Action notifications"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 z-[70] flex flex-col items-stretch sm:items-end gap-2 pointer-events-none"
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <div key={toast.id} className="w-full sm:w-80">
            <ToastItem toast={toast} />
          </div>
        ))}
      </AnimatePresence>
    </div>
  );
}
