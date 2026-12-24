import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { dialogIsOpen, onDialogs } from '../util/dialogs';
import { IconX } from './Icons';

export interface ToastAction {
  /** The button's text; without it the action only carries `key` (no button). */
  label?: string;
  onClick?: () => void;
  testId?: string;
  /** Stay until acted on or dismissed — for a review prompt that arrives
   *  when nobody is looking at the screen. */
  sticky?: boolean;
  /** Runs when the × is used — the review prompt records the visit either way. */
  onDismiss?: () => void;
  /** A new toast with the same key replaces the one on screen instead of
   *  stacking under it — two review prompts for overlapping commit sets would
   *  otherwise sit side by side with nothing to tell them apart. */
  key?: string;
  /** Runs once the toast is gone, however it went: its action is no longer on offer. */
  onExpire?: () => void;
}

interface Toast { id: number; text: string; kind?: 'info' | 'error' | 'ok'; action?: ToastAction; ms?: number; leaving?: boolean }

/** Matches .toast--out in app.css. */
const EXIT_MS = 160;

const ToastCtx = createContext<(text: string, kind?: Toast['kind'], action?: ToastAction) => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

/** While held (the onboarding tour runs), toasts other than errors wait,
 *  those already on screen with them, and come in order when the last hold ends. */
let holds = 0;
const held = new Set<() => void>();
const released = new Set<() => void>();
export function holdToasts(): () => void {
  if (!holds++) held.forEach((f) => f());
  let done = false;
  return () => {
    if (done) return;
    done = true;
    holds--;
    if (!holds) released.forEach((f) => f());
  };
}

const DismissCtx = createContext<(key: string) => void>(() => {});

/** Takes down the toast whose action carries `key`: its Undo was done another way (a shortcut). */
export function useToastDismiss() {
  return useContext(DismissCtx);
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const shown = useRef(toasts);
  shown.current = toasts;

  /** Play the exit, then drop the toast. */
  const dismiss = useCallback((id: number) => {
    const t = shown.current.find((x) => x.id === id);
    if (t && !t.leaving) t.action?.onExpire?.();
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x)));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), EXIT_MS);
  }, []);
  const arm = useCallback((id: number, ms: number) => {
    clearTimeout(timers.current.get(id));
    timers.current.set(id, setTimeout(() => dismiss(id), ms));
  }, [dismiss]);
  /** A toast under the pointer (or holding focus) is being read: its clock
   *  stops and starts over when the pointer leaves. */
  const hold = (id: number) => { clearTimeout(timers.current.get(id)); timers.current.delete(id); };

  useEffect(() => () => { timers.current.forEach((t) => clearTimeout(t)); }, []);

  const waiting = useRef<Parameters<typeof push>[]>([]);
  const push = useCallback((text: string, kind: Toast['kind'] = 'info', action?: ToastAction) => {
    if (holds && kind !== 'error') { waiting.current.push([text, kind, action]); return; }
    const id = Date.now() + Math.random();
    // a toast carrying an action needs time to be acted on; a sticky one waits.
    // An error carries a sentence to read and usually something to do about
    // it, so it stays about twice as long as a confirmation.
    const ms = action?.sticky ? undefined : action ? 8000 : Math.min(kind === 'error' ? 14000 : 8000, Math.max(kind === 'error' ? 7000 : 3400, text.length * 50));
    if (action?.key) shown.current.filter((x) => x.action?.key === action.key && !x.leaving).forEach((x) => x.action?.onExpire?.());
    // A dialog makes room for the toasts, so a stack of them would move its
    // buttons: there a confirmation takes the place of the one before it.
    const plain = (k: Toast['kind'], a?: ToastAction) => k !== 'error' && !a;
    // The same sentence again says nothing new under the first.
    const again = (x: Toast) => !action && !x.action && x.text === text && x.kind === kind;
    const over = plain(kind, action) && dialogIsOpen() ? shown.current.filter((x) => plain(x.kind, x.action)).map((x) => x.id) : shown.current.filter(again).map((x) => x.id);
    over.forEach((x) => { clearTimeout(timers.current.get(x)); timers.current.delete(x); });
    setToasts((t) => [...t.filter((x) => !over.includes(x.id) && !again(x) && !(action?.key && x.action?.key === action.key)), { id, text, kind, action, ms }]);
    if (ms) arm(id, ms);
  }, [arm]);
  useEffect(() => {
    const flush = () => { const w = waiting.current; waiting.current = []; w.forEach((a) => push(...a)); };
    // on screen when the hold begins: taken down unexpired, and shown again after
    const stash = () => {
      const up = shown.current.filter((x) => !x.leaving && x.kind !== 'error');
      if (!up.length) return;
      up.forEach((x) => { clearTimeout(timers.current.get(x.id)); timers.current.delete(x.id); });
      waiting.current.push(...up.map((x) => [x.text, x.kind, x.action] as Parameters<typeof push>));
      const ids = new Set(up.map((x) => x.id));
      setToasts((t) => t.filter((x) => !ids.has(x.id)));
    };
    held.add(stash);
    released.add(flush);
    return () => { held.delete(stash); released.delete(flush); };
  }, [push]);
  // The room an open dialog leaves them (app.css). It does not shrink with each
  // toast that goes while a dialog is open: that would move the dialog, and a
  // button in it from under the pointer. Only what several toasts took beyond a
  // quarter of the window is let go with the last one: a low dialog needs it.
  const region = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = region.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    let room = 0;
    let closing: ReturnType<typeof setTimeout> | undefined;
    const set = (h: number) => {
      room = h;
      root.style.setProperty('--toasts-h', `${h}px`);
      root.toggleAttribute('data-toast-room', h > 0);
    };
    const observer = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (!dialogIsOpen() && !closing) set(h);
      else set(h ? Math.max(room, h) : Math.min(room, Math.round(window.innerHeight / 4)));
    });
    observer.observe(el);
    const off = onDialogs(() => {
      clearTimeout(closing);
      closing = undefined;
      // after its exit (exitGhost.ts), in which it must not move either
      if (!dialogIsOpen()) closing = setTimeout(() => { closing = undefined; set(el.offsetHeight); }, 250);
    });
    return () => { observer.disconnect(); off(); clearTimeout(closing); root.style.removeProperty('--toasts-h'); root.removeAttribute('data-toast-room'); };
  }, []);
  const dismissKey = useCallback((key: string) => {
    shown.current.filter((x) => x.action?.key === key && !x.leaving).forEach((x) => dismiss(x.id));
  }, [dismiss]);
  return (
    <ToastCtx.Provider value={push}>
     <DismissCtx.Provider value={dismissKey}>
      {children}
      {/* A named landmark: a screen reader can jump straight to the notifications and their Undo. */}
      <section ref={region} className="toasts" role="region" aria-label="Notifications" aria-live="polite" data-testid="toasts">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`toast${t.leaving ? ' toast--out' : ''}`}
            // an error is said at once, over whatever is being read out
            role={t.kind === 'error' ? 'alert' : undefined}
            data-kind={t.kind}
            onPointerEnter={() => hold(t.id)}
            onPointerLeave={() => { if (t.ms && !t.leaving) arm(t.id, t.ms); }}
            onFocus={() => hold(t.id)}
            onBlur={() => { if (t.ms && !t.leaving) arm(t.id, t.ms); }}
          >
            <span className="toast__body">
              {t.kind === 'error' ? <span className="dot dot--error" /> : t.kind === 'ok' ? <span className="dot dot--ok" /> : null}
              <span className="toast__text">{t.text}</span>
            </span>
            {(t.action?.label || t.action?.sticky || t.kind === 'error') && (
              <span className="toast__actions" data-testid="toast-actions">
                {t.action?.label && (
                  <button
                    className="btn btn--text toast__action"
                    data-testid={t.action.testId}
                    onClick={() => {
                      dismiss(t.id);
                      t.action!.onClick?.();
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
                {(t.action?.sticky || t.kind === 'error') && (
                  <button
                    className="btn btn--ghost btn--icon toast__dismiss"
                    aria-label="Dismiss"
                    data-testid="toast-dismiss"
                    onClick={() => {
                      dismiss(t.id);
                      t.action?.onDismiss?.();
                    }}
                  ><IconX /></button>
                )}
              </span>
            )}
          </div>
        ))}
      </section>
     </DismissCtx.Provider>
    </ToastCtx.Provider>
  );
}
