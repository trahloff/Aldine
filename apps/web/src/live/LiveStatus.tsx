import { useSyncExternalStore } from 'react';
import type { LiveClient } from './client';

/** In the PDF header: whether the pages follow the typing, how fast, or what is wrong with the page being typed. */
export default function LiveStatus({ client }: { client: LiveClient }) {
  const { state, reason, ms, error, waiting } = useSyncExternalStore(client.subscribe, client.getStatus);
  if (state === 'idle') return null;
  if (state === 'ready' && error) {
    return (
      <span className="pdf-status pdf-live pdf-live--error" data-testid="pdf-live" data-state="error" data-tip={`This page has an error: ${error}`}>
        <span className="dot dot--warn" /> <span className="pdf-live__text" data-testid="pdf-live-error">{error}</span>
      </span>
    );
  }
  const [text, tip] = state === 'ready' && waiting ? ['Live · typesetting…', 'The page you edit is on its way. After a change further up, the pages in between are typeset first.']
    : state === 'ready' ? [ms === undefined ? 'Live' : `Live · ${(ms / 1000).toFixed(2)} s`, 'The page you edit is drawn as you type. The number is the time from the last keystroke to its page.']
    : state === 'unavailable' ? ['Not live', `${reason ?? 'This server does not draw pages as you type.'} Typesetting works as usual.`]
    : state === 'off' ? ['Not live', `${reason ?? 'This document cannot be drawn as you type.'} Typesetting works as usual.`]
    : state === 'lost' ? ['Live pages reconnecting…', 'The connection for live pages was lost. Typesetting works as usual.']
    : ['Live pages starting…', 'The document is typeset once in the background, then each page is drawn as you type.'];
  return <span className="pdf-status pdf-live" data-testid="pdf-live" data-state={state} data-tip={tip}><span className="pdf-live__text">{text}</span></span>;
}
