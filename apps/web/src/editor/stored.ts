import { useSyncExternalStore } from 'react';

/**
 * Whether the server could put a document on its disk. A confirmed edit is in
 * the server's memory; when its disk takes nothing, the server says so to
 * every tab that has the document open, and again once it is stored. After a
 * reconnect a tab asks, as it cannot know what happened meanwhile.
 */

interface StoredProvider {
  readonly isSynced: boolean;
  readonly authorizedScope?: string;
  readonly unsyncedChanges: number;
  sendStateless(payload: string): void;
  on(event: string, fn: (...args: any[]) => void): unknown;
  off(event: string, fn: (...args: any[]) => void): unknown;
}

export interface Stored {
  /** The server has the edits in its memory only. */
  unstored(): boolean;
  subscribe(fn: () => void): () => void;
  /** The person has the edits, or gave them up. */
  forget(): void;
  dispose(): void;
}

/** "Tell me once this document, with all I have sent, is stored." A wire
 *  format (server: collab.ts, onStateless); an older server ignores it. */
export const STORED_QUESTION = JSON.stringify({ type: 'aldine-stored?' });

/** After a reconnect, how long a document stays unstored on a server that does
 *  not answer. A server that restarted waits up to 8 s for a pause in the
 *  typing before it saves, and speaks up after a second failed try, 2 s later. */
export const UNSTORED_HOLD_MS = 11_000;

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
  /** This connection has said something. */
  let heard = false;
  /** This connection was asked. */
  let asked = false;
  let hold: ReturnType<typeof setTimeout> | undefined;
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
    clearTimeout(hold);
    set(!stored && !reader());
  };
  // Only once the server has confirmed what this tab sent it: the answer is about that text.
  const ask = () => {
    if (!unstored || heard || asked || !provider.isSynced || provider.unsyncedChanges > 0) return;
    asked = true;
    provider.sendStateless(STORED_QUESTION);
  };
  const onAuthed = () => { heard = asked = false; clearTimeout(hold); if (reader()) set(false); };
  const onSynced = () => {
    clearTimeout(hold);
    if (provider.isSynced && !heard && unstored) hold = setTimeout(() => { if (provider.isSynced) set(false); }, UNSTORED_HOLD_MS);
    ask();
  };
  provider.on('stateless', onStateless);
  provider.on('authenticated', onAuthed);
  provider.on('synced', onSynced);
  provider.on('unsyncedChanges', ask);
  const me: Stored = {
    unstored: () => unstored,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    forget: () => set(false),
    dispose() {
      clearTimeout(hold);
      provider.off('stateless', onStateless);
      provider.off('authenticated', onAuthed);
      provider.off('synced', onSynced);
      provider.off('unsyncedChanges', ask);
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
