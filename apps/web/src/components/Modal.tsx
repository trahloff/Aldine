import { useEffect, useId, useLayoutEffect, useRef, useState, ReactNode, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { useExitGhost } from '../exitGhost';
import { useDialogOpen } from '../util/dialogs';
import { IconX } from './Icons';

interface Props {
  onClose: () => void;
  children: ReactNode;
  label: string;
  /** The id of the text that explains it. */
  describedBy?: string;
  /** s: alerts, prompts and About (centred, they never grow). m: the everyday
   *  dialog. l: logs, diffs, long lists. */
  size?: 's' | 'm' | 'l';
  /** A fixed header with this title and a close button above a body that
   *  scrolls on its own: for long dialogs that save as they go (settings). */
  title?: string;
  /** The header close button's test id. */
  closeTestId?: string;
  /** The header title's id, for content that names itself after it (a step in the dialog). */
  titleId?: string;
  /** Before the title in the header: a phone pane's back button. */
  headStart?: ReactNode;
  /** Under the title, still in the fixed header: the segmented control that
   *  picks what the body shows. */
  tabs?: ReactNode;
  /** A full-height column before the header and body: a settings window's
   *  sidebar. */
  sidebar?: ReactNode;
  /** The body scrolls back to the top when this changes (another pane). */
  scrollKey?: unknown;
  testId?: string;
  /** Extra class on the panel, for a dialog that sets its own size. */
  className?: string;
  /** Where focus goes on open: the first control that is not an inline link, the panel itself (a sheet opened by touch, where a ring on its
   *  first row would read as a selection), or a given element (an input's text is selected). */
  initialFocus?: 'first' | 'panel' | RefObject<HTMLElement | null>;
  /** Where focus goes on close when what opened the dialog is no longer on the page. */
  fallbackFocus?: () => HTMLElement | null;
  /** False while the dialog shows something it cannot show again (a token, a
   *  reset link): Escape and a click outside leave it open, only its own
   *  buttons (the header's close among them) close it. */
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

/** A radio that Tab skips: its group has a checked radio, and it is not that one. */
function uncheckedRadio(el: HTMLElement): boolean {
  if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || el.checked || !el.name) return false;
  const group = el.form ? el.form.elements.namedItem(el.name) : null;
  const radios = group instanceof RadioNodeList ? Array.from(group) : Array.from(document.getElementsByName(el.name));
  return radios.some((r) => r instanceof HTMLInputElement && r.checked);
}

/** Inside a closed details, whose summary alone Tab reaches. */
function foldedAway(el: HTMLElement): boolean {
  const from = el.matches('details > summary:first-of-type') ? el.parentElement?.parentElement : el;
  return !!from?.closest('details:not([open])');
}

export default function Modal({ onClose, children, label, describedBy, size = 'm', title, closeTestId, titleId: givenTitleId, headStart, tabs, sidebar, scrollKey, testId, className, initialFocus = 'first', fallbackFocus, dismissable = true }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const ownTitleId = useId();
  const titleId = givenTitleId ?? ownTitleId;
  const [edges, setEdges] = useState({ top: false, end: false });
  const leave = useExitGhost();
  const self = useRef(Symbol('modal'));
  const returnFocus = useRef<HTMLElement | null>(null);
  // Read while rendering, before the commit: a field inside that autofocuses
  // has taken focus by the time the effect below runs.
  const [opener] = useState(() => (typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null));
  // Callers pass an inline arrow, so onClose has a new identity on every parent
  // render. Read it through a ref and mount the effect ONCE: keyed on onClose it
  // would re-run whenever the parent re-renders (a compile tick, a presence
  // update) and yank focus back to the first control mid-typing.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const fallbackRef = useRef(fallbackFocus);
  fallbackRef.current = fallbackFocus;
  const dismissRef = useRef(dismissable);
  dismissRef.current = dismissable;
  const backdrop = useBackdropDismiss(() => { if (dismissRef.current) closeRef.current(); });

  useEffect(() => {
    const id = self.current;
    openStack.push(id);
    const panel = panelRef.current;
    returnFocus.current = document.activeElement as HTMLElement | null;
    // focus the first focusable control, else the panel itself — without
    // scrolling: a long dialog's first control can sit in the sticky action
    // row at the bottom, and scrolling it into view opens the dialog at its end
    // what Tab can reach: not a hidden pane's controls, nor a form folding away, nor
    // a roving group's other items (tabindex -1) or a radio group's unchecked radios:
    // with one of those last, the wrap at the end never fires and Tab leaves the dialog
    const focusables = () => Array.from(
      panel?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),details > summary:first-of-type,[tabindex]:not([tabindex="-1"])') ?? [],
    ).filter((el) => el.tabIndex >= 0 && !el.closest('[hidden], [inert]') && el.getClientRects().length > 0
      && getComputedStyle(el).visibility !== 'hidden' && !uncheckedRadio(el) && !foldedAway(el));
    const chosen = typeof initialFocus === 'object' ? initialFocus.current : null;
    // never an inline link: a ring around a sentence's link reads as a selection
    const inline = (el: HTMLElement) => (el instanceof HTMLAnchorElement && !el.classList.contains('btn')) || el.classList.contains('text-link');
    const first = focusables().find((el) => !inline(el));
    (chosen ?? (initialFocus === 'panel' ? null : first) ?? panel)?.focus({ preventScroll: true });
    if (chosen instanceof HTMLInputElement) chosen.select();

    const onKey = (e: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== id) return;
      // A menu opened from inside the dialog answers Escape and Tab itself.
      if (e.target instanceof Element && e.target.closest('.menu--floating')) return;
      // So does an open suggestion list of a field inside it (the @mention menu).
      if (e.target instanceof Element && e.target.getAttribute('role') === 'combobox' && e.target.getAttribute('aria-expanded') === 'true') return;
      // A field edited in place reverts on Escape (its own handler) and stays open.
      if (e.key === 'Escape' && e.target instanceof Element && e.target.closest('[data-own-escape]')) return;
      // A search field with text clears it on Escape (its own handler); the next Escape closes.
      if (e.key === 'Escape' && e.target instanceof HTMLInputElement && e.target.type === 'search' && e.target.value) return;
      if (e.key === 'Escape') { e.stopPropagation(); if (dismissRef.current) closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) { e.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1];
      // Focus that fell out (onto the page, when the control holding it went
      // away) comes back in at the end Tab is heading for.
      const active = document.activeElement;
      if (!active || active === document.body || !panel?.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }
      // the panel itself holds focus after initialFocus="panel": Tab goes in,
      // to the first control of the body (past a header's close), Shift+Tab wraps to the end
      if (document.activeElement === panel) {
        e.preventDefault();
        // a window with a sidebar starts at its chosen pane, the others at the body
        const body = panel?.querySelector('.modal__body');
        const pane = panel?.querySelector<HTMLElement>('.modal__side [role="tab"][aria-selected="true"]');
        (e.shiftKey ? last : pane ?? items.find((el) => body?.contains(el)) ?? first).focus();
        return;
      }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    // Focus that moves out of the top dialog is brought back: to the panel when
    // it dropped onto the page, to the first control when the page behind took
    // it. Only the app's own page counts: what others put into body (a password
    // manager's overlay) keeps focus, and so do menus, sheets, toasts and other
    // dialogs drawn over this one.
    const appRoot = document.getElementById('root');
    const behind = (el: Element) => !!appRoot?.contains(el) && !panel?.contains(el)
      && !el.closest('.menu--floating, .action-sheet, .toasts, [role="dialog"], [role="alertdialog"]');
    const onFocusIn = (e: FocusEvent) => {
      if (openStack[openStack.length - 1] !== id || !panel?.isConnected) return;
      if (e.target instanceof Element && behind(e.target)) (focusables()[0] ?? panel).focus({ preventScroll: true });
    };
    let dropped = 0;
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget) return;
      cancelAnimationFrame(dropped);
      dropped = requestAnimationFrame(() => {
        if (openStack[openStack.length - 1] !== id || !panel?.isConnected) return;
        if (document.hasFocus() && (!document.activeElement || document.activeElement === document.body)) panel.focus({ preventScroll: true });
      });
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      const at = openStack.indexOf(id);
      if (at >= 0) openStack.splice(at, 1);
      cancelAnimationFrame(dropped);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      // where focus was when the dialog mounted, else where it was when it rendered (a field
      // inside that autofocused is gone by now; a menu item that opened it may be too)
      const back = [returnFocus.current, opener].find((el) => el && el.isConnected && el !== document.body && !panel?.contains(el));
      if (back) back.focus();
      else if (!document.activeElement || document.activeElement === document.body) fallbackRef.current?.()?.focus({ preventScroll: true });
    };
  }, []);
  useDialogOpen();

  // With a header, the body is the scroller: the header's hairline and the
  // edge fades show only where there is content beyond the edge.
  const measure = () => {
    const b = bodyRef.current;
    if (!b) return;
    const top = b.scrollTop > 0;
    const end = b.scrollTop + b.clientHeight < b.scrollHeight - 1;
    setEdges((e) => (e.top === top && e.end === end ? e : { top, end }));
  };
  useLayoutEffect(() => {
    const b = bodyRef.current;
    if (!b) return;
    measure();
    // the body (its own height) and the wrapper around everything in it (the content's)
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    if (contentRef.current) ro.observe(contentRef.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const firstKey = useRef(true);
  useLayoutEffect(() => {
    if (firstKey.current) { firstKey.current = false; return; }
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
    measure();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollKey]);

  const chrome = title !== undefined;
  return (
    <div ref={leave} className="modal-backdrop" {...backdrop}>
      <div
        ref={panelRef}
        className={`modal modal--${size}${chrome ? ' modal--chrome' : ''}${sidebar ? ' modal--split' : ''}${edges.top ? ' is-scrolled' : ''}${edges.end ? ' has-more' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={chrome && label === title ? undefined : label}
        aria-labelledby={chrome && label === title ? titleId : undefined}
        aria-describedby={describedBy}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        data-testid={testId}
      >
        {chrome ? (
          <>
            {sidebar && <div className="modal__side">{sidebar}</div>}
            <div className="modal__main">
              <div className="modal__head">
                {headStart}
                <h2 id={titleId}>{title}</h2>
                <button type="button" className="btn btn--ghost btn--icon modal__close" aria-label="Close" data-testid={closeTestId} onClick={() => closeRef.current()}>
                  <IconX size="m" />
                </button>
              </div>
              {tabs && <div className="modal__tabs">{tabs}</div>}
              <div ref={bodyRef} className="modal__body" onScroll={measure}>
                <div ref={contentRef} className="modal__content">{children}</div>
              </div>
            </div>
          </>
        ) : children}
      </div>
    </div>
  );
}
