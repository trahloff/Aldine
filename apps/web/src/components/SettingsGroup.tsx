import { ReactNode, RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { IconCheck } from './Icons';

/**
 * A grouped list of settings: an optional title above a card of rows, and an
 * optional footer below it for the explanation that would otherwise be a
 * paragraph between rows. Account and Project settings are built from these.
 */
export function SettingsGroup({ title, footer, children, testId, className }: {
  title?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <section className={`settings-group${className ? ` ${className}` : ''}`} aria-labelledby={title ? id : undefined} data-testid={testId}>
      {title && <h3 className="settings-group__title" id={id}>{title}</h3>}
      <div className="settings-group__card">{children}</div>
      {footer && <div className="settings-group__footer">{footer}</div>}
    </section>
  );
}

/**
 * One row: the label and a one-line hint on the leading edge, the control on
 * the trailing edge. A hint says what the setting does and never changes with
 * its state; the control carries the state. `below` is an inline form the row
 * opened (a new password, a token), shown inside the card under the row.
 * `field`: the control is a text field that takes the room the label leaves.
 * `long`: the value can be long (an address); on a phone it goes under the label.
 */
export function SettingsRow({ label, htmlFor, labelId, hint, hintId, hintTestId, hintError, children, below, field, long, disabled, saved, testId, className }: {
  label: ReactNode;
  htmlFor?: string;
  labelId?: string;
  hint?: ReactNode;
  hintId?: string;
  hintTestId?: string;
  hintError?: boolean;
  children?: ReactNode;
  below?: ReactNode;
  field?: boolean;
  long?: boolean;
  disabled?: boolean;
  /** A change was just saved: a check shows at the trailing edge for a moment. */
  saved?: boolean;
  testId?: string;
  className?: string;
}) {
  const cls = ['settings-row', field && 'settings-row--field', long && 'settings-row--long', disabled && 'is-disabled', className].filter(Boolean).join(' ');
  const folding = useFolding(below);
  return (
    <div className={cls} data-testid={testId}>
      <div className="settings-row__text">
        {htmlFor
          ? <label className="settings-row__label" htmlFor={htmlFor} id={labelId}>{label}</label>
          : <span className="settings-row__label" id={labelId}>{label}</span>}
        {hint && <span className={`settings-row__hint${hintError ? ' settings-row__hint--error' : ''}`} id={hintId} role={hintError ? 'alert' : undefined} data-testid={hintTestId}>{hint}</span>}
      </div>
      {(children !== undefined || saved !== undefined) && (
        <div className="settings-row__control">
          {children}
          {saved !== undefined && <SavedMark shown={saved} />}
        </div>
      )}
      {below
        ? <div className="settings-row__below">{below}</div>
        : folding && <div className="settings-row__below is-closing" inert aria-hidden="true">{folding}</div>}
    </div>
  );
}

/** The form a row just closed, kept for the length of its fold. */
function useFolding(below: ReactNode): ReactNode {
  const last = useRef<ReactNode>(null);
  const [folding, setFolding] = useState<ReactNode>(null);
  const open = !!below;
  useLayoutEffect(() => {
    if (open) { last.current = below; setFolding(null); return; }
    if (!last.current) return;
    setFolding(last.current);
    last.current = null;
    const t = window.setTimeout(() => setFolding(null), 150);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  if (open) last.current = below;
  return folding;
}

/**
 * Focus back on the control that opened something (an inline form, a
 * confirmation) once it closes: `ref` goes on that control, `back()` is
 * called by the way out (Cancel, Escape). The control may be remounted.
 */
export function useRefocus<T extends HTMLElement>(open: boolean): [RefObject<T | null>, () => void, () => void] {
  const ref = useRef<T>(null);
  const want = useRef(false);
  useEffect(() => {
    if (!open && want.current) { want.current = false; ref.current?.focus(); }
  }, [open]);
  return [ref, () => { want.current = true; }, () => { want.current = false; }];
}

/** The check after a save; out of the accessibility tree, the toast or the
 *  changed value says it in words. */
function SavedMark({ shown }: { shown: boolean }) {
  return <span className={`settings-row__saved${shown ? ' is-shown' : ''}`} aria-hidden="true"><IconCheck size="s" /></span>;
}

/** True for 1.2s after `flash()`: drives a row's `saved` check. */
export function useSavedFlash(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = () => {
    window.clearTimeout(timer.current);
    setShown(true);
    timer.current = window.setTimeout(() => setShown(false), 1200);
  };
  return [shown, flash];
}
