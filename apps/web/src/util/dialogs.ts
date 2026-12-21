import { useEffect } from 'react';

/** Which modal dialogs are open, wherever they are drawn: each says so itself,
 *  so nothing has to watch the whole page (and every keystroke) for one. */

let open = 0;
const listeners = new Set<() => void>();
const changed = () => { for (const run of [...listeners]) run(); };

/** A modal dialog is on screen; call what it returns when it is gone. */
export function dialogOpened(): () => void {
  open++;
  changed();
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    open--;
    changed();
  };
}

export const dialogIsOpen = () => open > 0;

export function onDialogs(run: () => void): () => void {
  listeners.add(run);
  return () => { listeners.delete(run); };
}

/** For a component that draws a modal dialog. Call it after the effect that
 *  gives focus back, so focus is back when the listeners hear it closed. */
export function useDialogOpen(on = true): void {
  useEffect(() => (on ? dialogOpened() : undefined), [on]);
}
