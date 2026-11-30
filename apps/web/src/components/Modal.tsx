import { useEffect, useRef, ReactNode, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { useExitGhost } from '../exitGhost';

interface Props {
  onClose: () => void;
  children: ReactNode;
  label: string;
  wide?: boolean;
  /** Panel width in px (padding included) — overrides the 440px default. */
  width?: number;
  testId?: string;
  /** Extra class on the panel, for a dialog that sets its own size. */
  className?: string;
  /** Where focus goes on open: the first control, the panel itself (a sheet opened by touch, where a ring on its
   *  first row would read as a selection), or a given element (an input's text is selected). */
  initialFocus?: 'first' | 'panel' | RefObject<HTMLElement | null>;
  /** False while the dialog shows something it cannot show again (a token, a
   *  reset link): Escape and a click outside leave it open, only its own
   *  buttons close it. */
  dismissable?: boolean;
}

/**
 * Accessible modal dialog: role/aria-modal for screen readers, focus moved in
 * on open and restored on close, focus trapped within, Escape and
 * backdrop-click to dismiss.
 */
/** Open dialogs, innermost last: only the top one answers Escape and Tab,
 *  so a confirmation opened from inside a dialog does not close both. */
const openStack: symbol[] = [];

/**
 * A dialog backdrop's handlers: `onClose` runs only for a press that starts
 * and ends on the backdrop itself. A text selection dragged out of the panel
 * and released over the backdrop ends in a click on the backdrop too, and
 * must not close the dialog with what was typed in it.
 */
export function useBackdropDismiss(onClose: () => void) {
  const down = useRef(false);
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => { down.current = e.target === e.currentTarget; },
    onPointerUp: (e: PointerEvent<HTMLElement>) => { if (e.target !== e.currentTarget) down.current = false; },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const outside = down.current && e.target === e.currentTarget;
      down.current = false;
      if (outside) onClose();
    },
  };
}

export default function Modal({ onClose, children, label, wide, width, testId, className, initialFocus = 'first', dismissable = true }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const leave = useExitGhost();
  const self = useRef(Symbol('modal'));
  const returnFocus = useRef<HTMLElement | null>(null);
  // Callers pass an inline arrow, so onClose has a new identity on every parent
  // render. Read it through a ref and mount the effect ONCE: keyed on onClose it
  // would re-run whenever the parent re-renders (a compile tick, a presence
  // update) and yank focus back to the first control mid-typing.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const dismissRef = useRef(dismissable);
  dismissRef.current = dismissable;
  const backdrop = useBackdropDismiss(() => { if (dismissRef.current) closeRef.current(); });

  useEffect(() => {
    const id = self.current;
    openStack.push(id);
    returnFocus.current = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    // focus the first focusable control, else the panel itself — without
    // scrolling: a long dialog's first control can sit in the sticky action
    // row at the bottom, and scrolling it into view opens the dialog at its end
    const focusables = () => Array.from(
      panel?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? [],
    );
    const chosen = typeof initialFocus === 'object' ? initialFocus.current : null;
    (chosen ?? (initialFocus === 'panel' ? null : focusables()[0]) ?? panel)?.focus({ preventScroll: true });
    if (chosen instanceof HTMLInputElement) chosen.select();

    const onKey = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== id) return;
      // A menu opened from inside the dialog answers Escape and Tab itself.
      if (e.target instanceof Element && e.target.closest('.menu--floating')) return;
      // So does an open suggestion list of a field inside it (the @mention menu).
      if (e.target instanceof Element && e.target.getAttribute('role') === 'combobox' && e.target.getAttribute('aria-expanded') === 'true') return;
      // A search field with text clears it on Escape (its own handler); the next Escape closes.
      if (e.key === 'Escape' && e.target instanceof HTMLInputElement && e.target.type === 'search' && e.target.value) return;
      if (e.key === 'Escape') { e.stopPropagation(); if (dismissRef.current) closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      // the panel itself holds focus after initialFocus="panel": Tab goes in, Shift+Tab wraps to the end
      if (document.activeElement === panel) { e.preventDefault(); (e.shiftKey ? last : first).focus(); return; }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      const at = openStack.indexOf(id);
      if (at >= 0) openStack.splice(at, 1);
      document.removeEventListener('keydown', onKey, true);
      returnFocus.current?.focus?.();
    };
  }, []);

  return (
    <div ref={leave} className="modal-backdrop" {...backdrop}>
      <div
        ref={panelRef}
        className={`modal${wide ? ' modal--wide' : ''}${className ? ` ${className}` : ''}`}
        style={width ? { width } : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        data-testid={testId}
      >
        {children}
      </div>
    </div>
  );
}
