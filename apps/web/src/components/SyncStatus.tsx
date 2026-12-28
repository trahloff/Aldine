import { useEffect, useId, useState } from 'react';
import { syncLabel, type SyncState } from '../editor/syncStatus';

/** A file loads in a few milliseconds: "Connecting…" only for one that takes
 *  longer, or every file opened would flash it. */
const CONNECTING_SHOWN_AFTER_MS = 400;

/** Whether the open file's edits are on the server: quiet while they are,
 *  plain about it when the connection is gone or
 *  the server's disk takes nothing. Where edits are not saved it is a button,
 *  as a phone and a keyboard get no tip to read what to do from. A file that opened
 *  read-only has no edits to report on, only whether it has loaded. */
export default function SyncStatus({ state, readOnly, onExplain, testId = 'sync-status' }: { state: SyncState; readOnly?: boolean; onExplain?: (text: string) => void; testId?: string }) {
  const { phase, text, title } = syncLabel(state, readOnly);
  const why = useId();
  const [slowLoad, setSlowLoad] = useState(false);
  useEffect(() => {
    if (phase !== 'connecting') return;
    const t = setTimeout(() => setSlowLoad(true), CONNECTING_SHOWN_AFTER_MS);
    return () => { clearTimeout(t); setSlowLoad(false); };
  }, [phase]);
  if (phase === 'connecting' && !slowLoad) return null;
  if (readOnly && phase === 'saved') return null;
  const button = !!onExplain && (phase === 'unstored' || phase === 'refused' || (phase === 'offline' && (state.unstored || state.unsynced || state.atRisk)));
  const label = <>{(phase === 'offline' || phase === 'unstored' || phase === 'refused') && <span className="dot dot--warn" aria-hidden="true" />}{button ? <span className="sync-status__text">{text}</span> : text}</>;
  return (
    <>
    <span
      className={`sync-status sync-status--${phase}${button ? ' sync-status--why' : ''}`}
      role="status"
      data-tip={button ? undefined : title}
      data-testid={testId}
      data-state={phase}
      data-unsynced={state.unsynced ? 'true' : 'false'}
    >
      {button ? <button type="button" data-tip={title} aria-describedby={why} onClick={() => onExplain?.(title)}>{label}</button> : label}
    </span>
    {button && <span id={why} hidden>{title}</span>}
    </>
  );
}
