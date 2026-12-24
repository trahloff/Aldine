import { useSyncExternalStore } from 'react';
import { safeStorage } from './util/safeStorage';

/**
 * Whether the PDF preview shows a margin around its pages, in this browser.
 * Off by default: the pages fill the pane. The choice is stamped on the root
 * element, so the loading frame and the pane take it from the same CSS.
 */
export const PDF_FRAME_KEY = 'aldine.pdfFrame';

const listeners = new Set<() => void>();
let framed = safeStorage.get(PDF_FRAME_KEY) === '1';

function apply(next: boolean) {
  framed = next;
  document.documentElement.toggleAttribute('data-pdf-frame', next);
  listeners.forEach((l) => l());
}

if (typeof document !== 'undefined') {
  apply(framed);
  // a choice made in another tab applies here too; a null key is a cleared storage
  window.addEventListener('storage', (e) => {
    if (e.key === PDF_FRAME_KEY || e.key === null) apply(safeStorage.get(PDF_FRAME_KEY) === '1');
  });
}

export function setPdfFrame(next: boolean): void {
  safeStorage.set(PDF_FRAME_KEY, next ? '1' : '0');
  apply(next);
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => framed;

export function usePdfFrame(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
