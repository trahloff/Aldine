import { useSyncExternalStore } from 'react';

/**
 * Whether the server could put a document on its disk. A confirmed edit is in
 * the server's memory, and gone if the server dies before it is stored: so the
 * tab asks after its edits, and learns when they are on the disk. When the
 * disk takes nothing, the server says so to every tab that has the document
 * open, and again once it is stored.
 */

interface StoredProvider {
  readonly isSynced: boolean;
  readonly status: string;
  readonly authorizedScope?: string;
  readonly unsyncedChanges: number;
  sendStateless(payload: string): void;
  on(event: string, fn: (...args: any[]) => void): unknown;
  off(event: string, fn: (...args: any[]) => void): unknown;
}
interface DocLike { on(event: 'update', fn: (update: Uint8Array, origin: unknown) => void): void; off(event: 'update', fn: (update: Uint8Array, origin: unknown) => void): void }

export interface Stored {
  /** The server said that it cannot put the document on its disk. */
  unstored(): boolean;
  /** Edits made here that are not known to be on the server's disk. */
  pending(): boolean;
  /** The connection broke while there were such edits: only a server that
   *  still runs has them. Until the next one says that they are stored. */
  atRisk(): boolean;
  subscribe(fn: () => void): () => void;
  /** The person has the edits, or gave them up. */
  forget(): void;
  dispose(): void;
}

/** "Tell me once this document, with all I have sent, is stored." A wire
 *  format (server: collab.ts, onStateless); an older server ignores it. */
export const STORED_QUESTION = JSON.stringify({ type: 'aldine-stored?' });

/** How long a server that has said nothing on this connection may leave the
 *  question open before the document counts as stored: an older one never
 *  answers. One that says it will (readAnswers) is waited for: silent, it
 *  hangs. The others store within 8 s, and speak up after a second failed
 *  try, 2 s later. */
export const UNSTORED_HOLD_MS = 11_000;

/** Close codes of a server that lives on and keeps what it has in memory: it
 *  dropped the connection to check access again, or answered this tab's own close. */
const SERVER_LIVES = new Set([4205, 1005]);

const unstoredDocs = new Set<Stored>();
const atRiskDocs = new Set<Stored>();
const anyListeners = new Set<() => void>();

/** What a stateless message says about the document; null: not about this. A
 *  wire format (server: collab.ts, storedMessage). */
export function readStored(payload: unknown): boolean | null {
  try {
    const m = JSON.parse(String(payload)) as { type?: unknown; stored?: unknown } | null;
    return m?.type === 'aldine-stored' && typeof m.stored === 'boolean' ? m.stored : null;
  } catch { return null; }
}

/** Whether a stateless message says that the question gets an answer. A wire
 *  format (server: collab.ts, STORED_ANSWERED). */
export function readAnswers(payload: unknown): boolean {
  try { return (JSON.parse(String(payload)) as { type?: unknown } | null)?.type === 'aldine-stored-answered'; } catch { return false; }
}

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Create it after the provider, so the provider has counted an edit by the time this sees it. */
export function watchStored(provider: StoredProvider, ydoc: DocLike): Stored {
  let unstored = false;
  /** Edits made here, counted; up to which one they are stored, and were at risk when the connection broke. */
  let edits = 0;
  let storedTo = 0;
  let riskTo = 0;
  /** `riskTo` before the break that is being handled. */
  let before: number | null = null;
  /** This connection has said something. */
  let heard = false;
  /** The server of this connection answers the question for certain. */
  let answers = false;
  /** The last edit the open question is about; null: none is open. */
  let asked: number | null = null;
  let hold: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const pending = () => edits > storedTo;
  const atRisk = () => riskTo > storedTo || (pending() && offline());
  let told = 'false false false';
  const changed = () => {
    const now = `${unstored} ${pending()} ${atRisk()}`;
    if (now === told) return;
    told = now;
    if (unstored) unstoredDocs.add(me); else unstoredDocs.delete(me);
    if (atRisk()) atRiskDocs.add(me); else atRiskDocs.delete(me);
    for (const fn of [...listeners, ...anyListeners]) fn();
  };
  // Nothing of someone who can only read waits to be saved, unless they typed it before they lost the right to
  // and the server has it. What it refused is told apart from that (editor/syncStatus).
  let refused = false;
  const reader = () => provider.authorizedScope === 'readonly' && (refused || !pending());
  const answered = () => { storedTo = Math.max(storedTo, asked ?? 0); asked = null; };
  const wait = () => { clearTimeout(hold); if (!answers) hold = setTimeout(silent, UNSTORED_HOLD_MS); };
  // Only once the server has confirmed what this tab sent it: the answer is about that text.
  const ask = () => {
    if (asked !== null || !(pending() || (unstored && !heard)) || !provider.isSynced || provider.unsyncedChanges > 0) return;
    asked = edits;
    if (!heard) wait();
    provider.sendStateless(STORED_QUESTION);
  };
  const silent = () => {
    if (!provider.isSynced) return;
    answered();
    unstored = false;
    changed();
    ask();
  };
  const onStateless = ({ payload }: { payload: unknown }) => {
    if (readAnswers(payload)) { answers = true; clearTimeout(hold); return; }
    const stored = readStored(payload);
    if (stored === null) return;
    heard = true;
    clearTimeout(hold);
    if (stored) answered();
    unstored = !stored && !reader();
    changed();
    ask();
  };
  const anew = () => { heard = false; asked = null; clearTimeout(hold); };
  const onRefused = () => { refused = true; if (reader()) { unstored = false; changed(); } };
  const onAuthed = () => { answers = false; anew(); if (provider.authorizedScope !== 'readonly') refused = false; if (reader()) { unstored = false; changed(); } };
  const onSynced = () => {
    if (!provider.isSynced) { anew(); return; }
    if (!heard && unstored) wait();
    ask();
  };
  const onStatus = ({ status }: { status: string }) => {
    if (status !== 'disconnected' || !pending()) return;
    before = riskTo;
    riskTo = edits;
    changed();
  };
  const onClose = ({ event }: { event?: { code?: number } }) => {
    answers = false;
    anew();
    if (before !== null && SERVER_LIVES.has(event?.code ?? 0)) riskTo = before;
    before = null;
    changed();
  };
  const onEdit = (_u: Uint8Array, origin: unknown) => { if (origin !== provider) { edits++; changed(); } };
  provider.on('stateless', onStateless);
  provider.on('authenticated', onAuthed);
  provider.on('refused', onRefused);
  provider.on('synced', onSynced);
  provider.on('unsyncedChanges', ask);
  provider.on('status', onStatus);
  provider.on('close', onClose);
  ydoc.on('update', onEdit);
  if (typeof window !== 'undefined') for (const e of ['online', 'offline']) window.addEventListener(e, changed);
  const forget = () => { refused = false; storedTo = edits; asked = null; unstored = false; changed(); };
  const me: Stored = {
    unstored: () => unstored,
    pending,
    atRisk,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    forget,
    dispose() {
      clearTimeout(hold);
      provider.off('stateless', onStateless);
      provider.off('authenticated', onAuthed);
      provider.off('refused', onRefused);
      provider.off('synced', onSynced);
      provider.off('unsyncedChanges', ask);
      provider.off('status', onStatus);
      provider.off('close', onClose);
      ydoc.off('update', onEdit);
      if (typeof window !== 'undefined') for (const e of ['online', 'offline']) window.removeEventListener(e, changed);
      forget();
      listeners.clear();
    },
  };
  return me;
}

/** Whether any document of this tab, on screen or left meanwhile, is not on the server's disk. */
export const hasUnstoredDocs = () => unstoredDocs.size > 0;
/** Whether any holds edits that went down with the connection, perhaps. */
export const hasAtRiskDocs = () => atRiskDocs.size > 0;

const subscribeAny = (fn: () => void) => { anyListeners.add(fn); return () => { anyListeners.delete(fn); }; };
export const useUnstoredDocs = (): boolean => useSyncExternalStore(subscribeAny, hasUnstoredDocs, () => false);
export const useAtRiskDocs = (): boolean => useSyncExternalStore(subscribeAny, hasAtRiskDocs, () => false);
