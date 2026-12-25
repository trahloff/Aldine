import { useSyncExternalStore } from 'react';

/**
 * Whether the server could put a document on its disk. A confirmed edit is in
 * the server's memory; when its disk takes nothing, the server says so to
 * every tab that has the document open, and again once it is stored.
 */

interface StoredProvider {
  readonly isSynced: boolean;
  readonly authorizedScope?: string;
  on(event: string, fn: (...args: any[]) => void): unknown;
  off(event: string, fn: (...args: any[]) => void): unknown;
}

export interface Stored {
  /** The server has the edits in its memory only. */
  unstored(): boolean;
  subscribe(fn: () => void): () => void;
  dispose(): void;
}

const all = new Set<Stored>();
const anyListeners = new Set<() => void>();

/** What a stateless message says about the document; null: not about this. A
 *  wire format (server: collab.ts, storedMessage). */
export function readStored(payload: unknown): boolean | null {
  try {
    const m = JSON.parse(String(payload)) as { type?: unknown; stored?: unknown } | null;
    return m?.type === 'aldine-stored' && typeof m.stored === 'boolean' ? m.stored : null;
  } catch { return null; }
}

export function watchStored(provider: StoredProvider): Stored {
  let unstored = false;
  /** This connection has said something. A server that restarted, or an older
   *  one, says nothing about a document it has no trouble with. */
  let heard = false;
  const listeners = new Set<() => void>();
  const set = (v: boolean) => {
    if (v === unstored) return;
    unstored = v;
    if (v) all.add(me); else all.delete(me);
    for (const fn of [...listeners, ...anyListeners]) fn();
  };
  // Nothing of someone who can only read waits to be saved.
  const reader = () => provider.authorizedScope === 'readonly';
  const onStateless = ({ payload }: { payload: unknown }) => {
    const stored = readStored(payload);
    if (stored === null) return;
    heard = true;
    set(!stored && !reader());
  };
  const onAuthed = () => { heard = false; if (reader()) set(false); };
  const onSynced = () => { if (provider.isSynced && !heard) set(false); };
  provider.on('stateless', onStateless);
  provider.on('authenticated', onAuthed);
  provider.on('synced', onSynced);
  const me: Stored = {
    unstored: () => unstored,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    dispose() {
      provider.off('stateless', onStateless);
      provider.off('authenticated', onAuthed);
      provider.off('synced', onSynced);
      set(false);
      listeners.clear();
    },
  };
  return me;
}

/** Whether any document of this tab, on screen or left meanwhile, is not on the server's disk. */
export const hasUnstoredDocs = () => all.size > 0;

const subscribeAny = (fn: () => void) => { anyListeners.add(fn); return () => { anyListeners.delete(fn); }; };
export const useUnstoredDocs = (): boolean => useSyncExternalStore(subscribeAny, hasUnstoredDocs, () => false);
