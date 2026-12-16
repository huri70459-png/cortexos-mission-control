'use client';

import { useEffect } from 'react';
import { useCortexStore } from '@/stores/cortexStore';

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export function useKeyboardShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;

      if (mod && !event.altKey && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        useCortexStore.getState().requestCopilotFocus();
        return;
      }

      if (event.key === 'Escape') {
        window.dispatchEvent(new Event('cortex:close-modals'));
        return;
      }

      if (event.code === 'Space' && !mod && !event.altKey) {
        // Space activates focused buttons, links and form fields; only hijack it on the page body.
        if (isEditableTarget(event.target) || event.target !== document.body) return;
        event.preventDefault();
        useCortexStore.getState().toggleDvrPlay();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
