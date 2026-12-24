import { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import { safeSession, type SafeStore } from './safeStorage';

/** A share link's token waits here from the moment its page opens until the
 *  server has let the account in: through a sign-in, an SSO round trip
 *  included, in the same tab. */
const key = (projectId: string) => `aldine.shareLink.${projectId}`;
/** A whole token has 43 characters. One a mail program cut short is kept as
 *  well: the server then says that the link is not complete. */
const TOKEN_RE = /^[A-Za-z0-9_-]{1,43}$/;
/** Stands for a link that is no token at all, too long or with other
 *  characters in it. The server knows no such link and says so: nothing is cut
 *  off to make one that might fit. */
const NO_TOKEN = 'no-token';

/** Keep the `link` token a page's address came with: in the fragment
 *  (`#link=…`), which the browser never sends to the server, or in the
 *  query of a link copied before. Returns the address's query and fragment
 *  without it, or null when there was none. */
export function keepShareLink(projectId: string, address: { search: string; hash: string }, store: SafeStore = safeSession): { search: string; hash: string } | null {
  const query = new URLSearchParams(address.search);
  const parts = address.hash.replace(/^#/, '').split('&').filter(Boolean);
  const inHash = parts.find((p) => /^link(?:=|%3D)/i.test(p));
  const raw = inHash !== undefined ? inHash.replace(/^link=/, '') : query.get('link');
  if (raw === null) return null;
  store.set(key(projectId), TOKEN_RE.test(raw) ? raw : NO_TOKEN);
  query.delete('link');
  const search = query.toString();
  const hash = parts.filter((p) => p !== inHash).join('&');
  return { search: search ? `?${search}` : '', hash: hash ? `#${hash}` : '' };
}

/** The address of the project a share link was meant for, when a program has
 *  escaped its `#` and the token ended up in the path; null for any other path. */
export function escapedShareLink(pathname: string): string | null {
  const at = pathname.search(/%23link(?:=|%3D)/i);
  return at === -1 ? null : `${pathname.slice(0, at)}#link=${NO_TOKEN}`;
}

export function pendingShareLink(projectId: string, store: SafeStore = safeSession): string | null {
  const token = store.get(key(projectId));
  return token && TOKEN_RE.test(token) ? token : null;
}

export function forgetShareLink(projectId: string, store: SafeStore = safeSession): void {
  store.remove(key(projectId));
}

/**
 * Spend the share link waiting for project `projectId` before anything of
 * the project loads: each of the editor's first requests would be refused
 * until the server has let this account in. `problem` says why a link no
 * longer works; a link the server could not answer for stays for next time.
 * A guest (`asGuest`) is in already: the link has nothing more to give.
 */
export function useShareLinkJoin(projectId: string, asGuest = false): { ready: boolean; problem?: string } {
  const [state, setState] = useState<{ ready: boolean; problem?: string }>(() => ({ ready: asGuest || !pendingShareLink(projectId) }));
  useEffect(() => {
    const token = pendingShareLink(projectId);
    if (asGuest) forgetShareLink(projectId);
    if (!token || asGuest) { setState({ ready: true }); return; }
    let live = true;
    api.joinShareLink(projectId, token).then(
      () => { forgetShareLink(projectId); if (live) setState({ ready: true }); },
      (err: unknown) => {
        const gone = err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 429;
        if (gone) forgetShareLink(projectId);
        if (live) setState({ ready: true, ...(gone ? { problem: (err as Error).message } : {}) });
      },
    );
    return () => { live = false; };
  }, [projectId, asGuest]);
  return state;
}
