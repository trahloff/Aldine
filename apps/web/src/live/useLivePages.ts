import { useEffect, useState } from 'react';
import { wsUrl } from '../basePath';
import { safeStorage } from '../util/safeStorage';
import { LiveClient } from './client';

export const LIVE_FLAG = 'aldine.experimental.livePages';
export const livePagesOn = (): boolean => safeStorage.get(LIVE_FLAG) === '1';

declare global {
  interface Window { __aldineLive?: { samples: LiveClient['samples']; status: LiveClient['getStatus'] } }
}

/** The live pages of the document on screen, or null. `ready`: there is a
 *  typeset PDF for them to stand in; `engine`: a change of it starts over. */
export function useLivePages(o: { projectId: string; branch: string; document: string | null; mainDocument?: string; engine?: string; ready: boolean }): LiveClient | null {
  const [client, setClient] = useState<LiveClient | null>(null);
  const { projectId, branch, document: doc, mainDocument, engine } = o;
  const url = `/collab/live?${new URLSearchParams({ project: projectId, branch, ...(doc ? { document: doc } : {}) })}`;
  // Once it runs, a typeset that leaves no PDF does not end it.
  const key = `${url}\n${doc ? '' : mainDocument ?? ''}\n${engine ?? ''}`;
  const [started, setStarted] = useState<string | null>(null);
  useEffect(() => { if (o.ready && livePagesOn()) setStarted(key); }, [o.ready, key]);
  const run = started === key;
  useEffect(() => {
    if (!run) return;
    const c = new LiveClient(wsUrl(url));
    setClient(c);
    window.__aldineLive = { samples: c.samples, status: c.getStatus };
    return () => {
      c.close();
      setClient(null);
      delete window.__aldineLive;
    };
  }, [run, key, url]);
  return client;
}
