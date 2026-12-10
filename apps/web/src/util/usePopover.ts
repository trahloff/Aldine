import { useCallback, useEffect, useRef, useState } from 'react';

/** Open state for a panel hanging from a button: a press outside `ref` or
 *  Escape closes it. It is a disclosure, not an ARIA menu (it holds fields
 *  and switches). Put `trigger` on the button: focus inside the panel goes
 *  back to it on close instead of dropping to the page with the row it was on. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  /** Opened from elsewhere (a phone's … sheet, the trigger hidden): focus
   *  goes into the panel, and back to that control on close. */
  const returnTo = useRef<HTMLElement | null>(null);
  const isOpen = useRef(open);
  isOpen.current = open;
  const close = useCallback(() => {
    const back = returnTo.current;
    returnTo.current = null;
    if (isOpen.current && back) back.focus({ preventScroll: true });
    else if (isOpen.current && ref.current?.contains(document.activeElement)) trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);
  const openFrom = useCallback((from: HTMLElement | null) => { returnTo.current = from; setOpen(true); }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) { returnTo.current = null; setOpen(false); } };
    // F6 leaves for the next pane: the popover closes on the way
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'F6') close(); };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key);
    // a sheet that opened it hands focus back to its own button as it closes: take it after that
    let raf = 0;
    const t = returnTo.current ? window.setTimeout(() => {
      raf = requestAnimationFrame(() => {
        const first = [...(ref.current?.querySelectorAll<HTMLElement>('.menu button:not(:disabled), .menu input') ?? [])][0];
        first?.focus({ preventScroll: true });
      });
    }, 0) : 0;
    return () => { window.removeEventListener('pointerdown', away); window.removeEventListener('keydown', key); clearTimeout(t); cancelAnimationFrame(raf); };
  }, [open, close]);
  return { open, setOpen, close, openFrom, ref, trigger };
}

/** Asks the toolbar's branch menu to open, its pill hidden (a phone): focus goes into it and back to `from`. */
export const OPEN_BRANCH_MENU = 'aldine:open-branch-menu';
export function useOpenFromEvent(pop: ReturnType<typeof usePopover>) {
  const { openFrom, trigger } = pop;
  useEffect(() => {
    const on = (e: Event) => { if (trigger.current?.closest('.toolbar')) openFrom((e as CustomEvent<HTMLElement | null>).detail); };
    window.addEventListener(OPEN_BRANCH_MENU, on);
    return () => window.removeEventListener(OPEN_BRANCH_MENU, on);
  }, [openFrom, trigger]);
}
