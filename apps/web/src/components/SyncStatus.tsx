import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { syncLabel, type SyncState } from '../editor/syncStatus';

/** A file loads in a few milliseconds: "Connecting…" only for one that takes
 *  longer, or every file opened would flash it. */
const CONNECTING_SHOWN_AFTER_MS = 400;

/** Gives focus to what takes none by itself, for as long as it stays there. */
function focusOn(el: HTMLElement) {
  el.tabIndex = -1;
  el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
  el.focus({ preventScroll: true });
}

/** Whether the open file's edits are on the server: quiet while they are,
 *  plain about it when the connection is gone or
 *  the server's disk takes nothing. Where edits are not saved it is a button,
 *  as a phone and a keyboard get no tip to read what to do from. A file that opened
 *  read-only has no edits to report on, only whether it has loaded. */
export default function SyncStatus({ state, readOnly, onExplain, testId = 'sync-status' }: { state: SyncState; readOnly?: boolean; /** null: what was explained is no longer so. */ onExplain?: (text: string | null) => void; testId?: string }) {
  const { phase, text, title } = syncLabel(state, readOnly);
  const why = useId();
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (phase !== 'connecting') return;
    const t = setTimeout(() => setSlowLoad(true), CONNECTING_SHOWN_AFTER_MS);
    return () => { clearTimeout(t); setSlowLoad(false); };
  }, [phase]);
  const button = !!onExplain && (phase === 'unstored' || phase === 'refused' || (phase === 'offline' && (state.unstored || state.unsynced || state.atRisk)));
  const line = useRef<HTMLSpanElement>(null);
  const press = useRef<HTMLButtonElement>(null);
  const pane = useRef<HTMLElement | null>(null);
  // Read before the button goes: its focus would drop to the page.
  const focused = !!press.current && document.activeElement === press.current;
  useLayoutEffect(() => {
    pane.current = line.current?.closest<HTMLElement>('.pane') ?? pane.current;
    const at = line.current ?? pane.current;
    if (focused && !press.current && at) focusOn(at);
  });
  useLayoutEffect(() => () => {
    if (press.current && document.activeElement === press.current && pane.current) focusOn(pane.current);
  }, []);
  useEffect(() => {
    if (button) return () => onExplain?.(null);
  }, [button, title, onExplain]);
  const label = <>{(phase === 'offline' || phase === 'unstored' || phase === 'refused') && <span className="dot dot--warn" aria-hidden="true" />}{button ? <span className="sync-status__text">{text}</span> : text}</>;
  if (phase === 'connecting' && !slowLoad) return null;
  if (readOnly && phase === 'saved') return null;
  return (
    <>
    <span
      ref={line}
      className={`sync-status sync-status--${phase}${button ? ' sync-status--why' : ''}`}
      role="status"
      data-tip={button ? undefined : title}
      data-testid={testId}
      data-state={phase}
      data-unsynced={state.unsynced ? 'true' : 'false'}
    >
      {button ? <button ref={press} type="button" data-tip={title} aria-describedby={why} onClick={() => onExplain?.(title)}>{label}</button> : label}
    </span>
    {button && <span id={why} hidden>{title}</span>}
    </>
  );
}
