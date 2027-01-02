import * as Y from 'yjs';
import { ChangeSet, type ChangeSpec } from '@codemirror/state';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { wsUrl } from '../basePath';
import { keepOneDescription } from '../access/joined';
import { accepts } from './acceptSteps';
import { fileSpots, type SpotStore } from './fileSpots';
import { reconnectProvider } from './syncStatus';
import { hasAtRiskDocs, hasUnstoredDocs, watchStored, type Stored } from './stored';

/** Files left in this tab that keep their doc, connection and undo history. */
export const PARKED_MAX = 5;

/** One file's collab doc with the connection that keeps it current. */
export interface CollabDoc {
  readonly name: string;
  readonly ydoc: Y.Doc;
  readonly ytext: Y.Text;
  readonly provider: HocuspocusProvider;
  /** Outlives the pane, so Undo reaches edits made before a switch. */
  readonly undoManager: Y.UndoManager;
  /** Whether the server could put it on its disk. */
  readonly stored: Stored;
  /** Holds edits the server has not confirmed, could not put on its disk, or may have lost. */
  hasUnsent(): boolean;
  /** The server answered that it does not take the edits this doc holds. */
  refused(): boolean;
  /** Closes the socket for now; `resume` opens a fresh one. */
  pause(): void;
  resume(): void;
  /** The server has this document under another name now; from the next
   *  connection on (`resume`), it is this one's too. */
  rename(name: string): void;
  destroy(): void;
}

/** Docs holding edits the server has not confirmed, on screen or not. */
const unsentDocs = new Map<Y.Doc, string>();
export const hasUnsentDocs = () => unsentDocs.size > 0;
export const unsentTexts = () => [...unsentDocs].map(([ydoc, name]) => ({ name, ytext: ydoc.getText('content') }));
/** Every doc of this tab. */
const live = new Map<Y.Doc, CollabDoc>();
/** Those texts, and the ones the server could not put on its disk. */
export const unsavedTexts = () => [...live.values()].filter((d) => d.hasUnsent()).map(({ name, ytext }) => ({ name, ytext }));
/** Whether the server may have a text's latest edits after all: it had them when the connection broke. */
export const perhapsSaved = (ytext: Y.Text) => !unsentDocs.has(ytext.doc!) && !live.get(ytext.doc!)?.stored.unstored();
/** Whether the edits of a doc that waited have yet to reach the server. */
export const notDelivered = (ytext: Y.Text) => {
  const doc = live.get(ytext.doc!);
  return !!doc && (unsentDocs.has(ytext.doc!) || (doc.stored.atRisk() && !(doc.provider.isSynced && doc.provider.unsyncedChanges <= 0)));
};
/** Texts the person was asked about: they have nowhere to go by themselves. */
export const offeredTexts = new WeakSet<Y.Text>();
let account: string | undefined;
/** Whose edits this tab holds; the server refuses them under another account. */
export const setDocAccount = (id: string | undefined) => { account = id; };
/** The person has these edits, or gave them up. */
export const forgetUnsent = (ytext: Y.Text) => { unsentDocs.delete(ytext.doc!); live.get(ytext.doc!)?.stored.forget(); };
if (typeof window !== 'undefined') {
  // The pane asks for its own file; this covers the files left meanwhile.
  window.addEventListener('beforeunload', (e) => {
    if (!unsentDocs.size && !hasUnstoredDocs() && !hasAtRiskDocs()) return;
    e.preventDefault();
    e.returnValue = '';
  });
}

/** Hocuspocus's message type for "your update was taken", or was not. */
const SYNC_STATUS = 8;

export function connectDoc(openedAs: string): CollabDoc {
  let name = openedAs;
  const ydoc = new Y.Doc();
  // The socket is created here so it closes with the doc: a provider built
  // from a url leaves its socket open on destroy, the server then closes the
  // emptied socket and the client reconnects it with nothing on it.
  const socket = new HocuspocusProviderWebsocket({ url: wsUrl('/collab') });
  const provider = new HocuspocusProvider({
    websocketProvider: socket,
    name,
    document: ydoc,
    // Two docs of one name can live in a tab (see serverHasFileOf): they meet on the server or not at all.
    broadcast: false,
    // When auth is enabled the server defines onAuthenticate, which makes
    // Hocuspocus require a token before it loads the doc. The real credential
    // is the HttpOnly session cookie (sent with the WS handshake and validated
    // server-side); this token is just the non-empty trigger. Harmless when
    // auth is off (no hook → ignored). It names the account for setDocAccount.
    token: () => (account ? `aldine-session:${account}` : 'aldine-session'),
  });
  const ytext = ydoc.getText('content');
  const undoManager = new Y.UndoManager(ytext);
  accepts.track(undoManager, () => name);
  // Registered after the provider's own handler, which has counted the edit by now.
  ydoc.on('update', (_u: Uint8Array, origin: unknown) => { if (origin !== provider) unsentDocs.set(ydoc, name); });
  // The socket queues what is typed while it is down and sends it ahead of the
  // handshake, which carries all of it again. The confirmations of the queue
  // would count as the handshake's, and say "saved" before that has gone out.
  // At 'open' only such leftovers are queued: the token, the first sync step
  // and the presence are sent after it, straight to the open socket.
  socket.on('open', () => { (socket as unknown as { messageQueue: unknown[] }).messageQueue = []; });
  let refused = false;
  // The count can pass zero after a reconnect (see syncStatus).
  provider.on('unsyncedChanges', () => { if (provider.unsyncedChanges <= 0) { refused = false; unsentDocs.delete(ydoc); } });
  const stored = watchStored(provider, ydoc);
  provider.on('authenticated', () => { if (provider.authorizedScope !== 'readonly') refused = false; });
  // The provider passes over the server's "not taken". It is an answer about
  // this doc's own state, where the scope alone says nothing about edits the
  // server had taken in before.
  provider.on('message', ({ message }: { message: { readVarString(): string; readVarUint(): number } }) => {
    message.readVarString();
    if (message.readVarUint() !== SYNC_STATUS || message.readVarUint() === 1) return;
    if (stored.pending()) unsentDocs.set(ydoc, name);
    // What it lacks can be the text of others: then nothing of this person's waits.
    if (!unsentDocs.has(ydoc)) { provider.unsyncedChanges = 0; return; }
    refused = true;
    (provider as unknown as { emit(event: string): void }).emit('refused');
  });
  const doc: CollabDoc = {
    get name() { return name; },
    ydoc, ytext, provider, undoManager, stored,
    hasUnsent: () => unsentDocs.has(ydoc) || stored.unstored() || stored.atRisk(),
    refused: () => refused && unsentDocs.has(ydoc),
    pause: () => socket.disconnect(),
    resume() {
      // A refusal took the provider off its socket.
      socket.configuration.providerMap.set(name, provider);
      // A socket still closing ignores connect().
      if (socket.status === 'connected') reconnectProvider(provider);
      else void socket.connect().catch(() => { /* asked again later */ });
    },
    rename(to) {
      socket.configuration.providerMap.delete(name);
      name = to;
      provider.configuration.name = to;
      socket.configuration.providerMap.set(to, provider);
      if (unsentDocs.has(ydoc)) unsentDocs.set(ydoc, to);
    },
    destroy() {
      live.delete(ydoc);
      unsentDocs.delete(ydoc);
      stored.dispose();
      undoManager.destroy();
      provider.destroy();
      socket.destroy();
      ydoc.destroy();
    },
  };
  live.set(ydoc, doc);
  return doc;
}

/** A Y.Text change as the CodeMirror changes it makes, against the text before it. */
export function textChanges(delta: Y.YTextEvent['delta'], lengthAfter: number): ChangeSet {
  const specs: ChangeSpec[] = [];
  let pos = 0;
  let grew = 0;
  for (const d of delta) {
    if (d.insert != null) {
      const insert = typeof d.insert === 'string' ? d.insert : ' '; // an embed is one position
      specs.push({ from: pos, insert });
      grew += insert.length;
    } else if (d.delete) {
      specs.push({ from: pos, to: pos + d.delete });
      pos += d.delete;
      grew -= d.delete;
    } else if (d.retain) {
      pos += d.retain;
    }
  }
  return ChangeSet.of(specs, lengthAfter - grew);
}

export interface Parkable {
  readonly name: string;
  readonly ytext: Y.Text;
  readonly provider: {
    readonly isSynced: boolean;
    readonly status: string;
    readonly authorizedScope?: string;
    readonly awareness: { setLocalState(state: Record<string, never>): void } | null;
    on(event: string, fn: (...args: any[]) => void): unknown;
    off(event: string, fn: (...args: any[]) => void): unknown;
  };
  readonly undoManager: { stopCapturing(): void };
  readonly stored?: Pick<Stored, 'subscribe' | 'pending'>;
  hasUnsent(): boolean;
  refused?(): boolean;
  pause(): void;
  resume(): void;
  rename(name: string): void;
  destroy(): void;
}

/** A doc left with edits that wait for a connection. */
export interface WaitingDoc {
  name: string;
  ytext: Y.Text;
  /** The server takes no edits from this person any more. */
  refused: boolean;
  /** How often it was connected in vain. */
  failed: number;
  /** Its file has another name now, and the server the document with it. */
  rename(name: string): void;
  /** Connects it to deliver its edits. */
  deliver(): void;
  /** Closes it, edits and all. */
  discard(): void;
}

/** How much of `doc`'s text the other side, at state `known`, has seen. */
function seenLength(doc: Y.Doc, known: Map<number, number>): number {
  let n = 0;
  for (let item = doc.getText('content')._start; item; item = item.right) {
    if (!item.deleted) n += Math.max(0, Math.min(item.length, (known.get(item.id.client) ?? 0) - item.id.clock));
  }
  return n;
}

/** Whether `mine` holds edits to the file the server has now. A file deleted
 *  and made again under its name starts a new document, and merging would put
 *  both texts into it; or, within a day, the old document with its text
 *  replaced (the server's keptDocs), where the edits have lost their place. */
export function sameFile(server: Y.Doc, mine: Y.Doc): boolean {
  const theirs = Y.decodeStateVector(Y.encodeStateVector(server));
  const ours = Y.decodeStateVector(Y.encodeStateVector(mine));
  // An empty file has no history to share: then only this tab may have written.
  if (!theirs.size) return [...ours.keys()].every((c) => c === mine.clientID);
  if (![...ours.keys()].some((c) => theirs.has(c))) return false;
  return seenLength(server, ours) * 2 >= seenLength(mine, theirs);
}

/** Asks the server for its document under a waiting doc's name, sending
 *  nothing; null: no answer. */
export function serverHasFileOf(doc: Pick<WaitingDoc, 'name' | 'ytext'>, timeoutMs = 10_000): Promise<boolean | null> {
  const probe = connectDoc(doc.name);
  return new Promise<boolean | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    const end = (v: boolean | null) => { clearTimeout(timer); resolve(v); };
    probe.provider.on('synced', () => { if (probe.provider.isSynced) end(sameFile(probe.ydoc, doc.ytext.doc!)); });
    probe.provider.on('authenticationFailed', () => end(null));
  }).finally(() => probe.destroy());
}

export interface DocCache<D extends Parkable> {
  /** The doc kept for `name`, else a new one. */
  open(name: string): D;
  /** Keeps a doc its pane let go of, or closes it. */
  park(doc: D): void;
  /** Closes every kept doc `keep` refuses; one holding edits, or some the
   *  server has yet to store, only when `unsentToo`. */
  closeParked(keep: (name: string) => boolean, unsentToo?: boolean): void;
  /** Docs whose edits wait: none connects by itself, as its file may be gone by now. */
  waiting(): WaitingDoc[];
  /** Those, and the ones being delivered. */
  undelivered(): WaitingDoc[];
  /** Docs on screen whose edits the server refused, by its answer on the
   *  connection that is up; `cutOffToo`: or on the last one. */
  refusedShown(cutOffToo?: boolean): WaitingDoc[];
  /** The person deleted this file or folder knowing that the latest edits go
   *  with it: its docs close, edits and all, one on screen as soon as its pane lets go. */
  abandon(name: string): void;
  parkedNames(): string[];
  /** The doc a pane shows. */
  shown(name: string): D | undefined;
  /** The file was renamed, and the server's document with it: the doc on
   *  screen connects under the new name, a kept one waits under it. */
  follow(from: string, to: string): void;
}

/** From the server's confirmation to closing a doc that waited for it. A
 *  margin: closing late costs nothing, closing early costs the edits. */
export const SENT_GRACE_MS = 5000;
const DELIVER_TIMEOUT_MS = 15_000;

export function createDocCache<D extends Parkable>(connect: (name: string) => D, spots: SpotStore, max = PARKED_MAX): DocCache<D> {
  interface Parked {
    doc: D;
    /** kept: connected as its pane left it. waiting: holds edits, offline. sending: connecting to deliver them. */
    state: 'kept' | 'waiting' | 'sending';
    refused: boolean;
    failed: number;
    /** No longer wanted but for its edits. */
    leaving: boolean;
    release(): void;
  }
  /** Most recently left first. */
  const parked: Parked[] = [];
  /** The doc last given to a pane, by name. */
  const onScreen = new Map<string, D>();
  const abandoned = new WeakSet<D>();

  const drop = (doc: D) => {
    const at = parked.findIndex((p) => p.doc === doc);
    if (at < 0) return;
    parked.splice(at, 1)[0].release();
    spots.flush();
    doc.destroy();
  };
  const cut = ({ provider }: D) => !provider.isSynced || provider.status !== 'connected';
  /** Closing it would forget edits, or that the server has yet to store them.
   *  One the server cut off is not waited for: it stores what it has. */
  const needed = (doc: D) => doc.hasUnsent() || (!!doc.stored?.pending() && !cut(doc));
  const trim = (n: number) => {
    for (const { doc } of parked.slice(n).reverse()) if (!needed(doc)) drop(doc);
  };

  const deliverable = (p: Parked): WaitingDoc => ({
    get name() { return p.doc.name; },
    ytext: p.doc.ytext,
    refused: p.refused,
    failed: p.failed,
    rename(to) { spots.rename(p.doc.name, to); p.doc.rename(to); },
    deliver() {
      if (!parked.includes(p) || p.state !== 'waiting') return;
      p.state = 'sending';
      p.refused = false;
      p.doc.resume();
      // One the server did not open goes back to waiting: a refused document
      // is never asked for again on a socket that stays up, and a socket's own
      // retries would not look whether the file is still there.
      setTimeout(() => {
        const { provider } = p.doc;
        if (!parked.includes(p) || p.state !== 'sending' || (provider.status === 'connected' && provider.isSynced)) return;
        p.failed++;
        p.state = 'waiting';
        p.doc.pause();
      }, DELIVER_TIMEOUT_MS);
    },
    discard: () => drop(p.doc),
  });

  return {
    open(name) {
      const at = parked.findIndex((p) => p.doc.name === name && (p.state === 'kept' || (p.state === 'sending' && p.doc.provider.isSynced)));
      let doc: D;
      if (at >= 0) {
        const p = parked.splice(at, 1)[0];
        p.release();
        doc = p.doc;
      } else {
        // Also beside one that waits: the pane would connect that one unasked.
        doc = connect(name);
      }
      // Trimmed here rather than in park: the doc a switch parks would
      // otherwise push out the one it is switching to.
      trim(max);
      onScreen.set(name, doc);
      return doc;
    },
    park(doc) {
      const { provider } = doc;
      if (onScreen.get(doc.name) === doc) onScreen.delete(doc.name);
      if (abandoned.has(doc)) { doc.destroy(); return; }
      // A doc still loading or cut off is opened afresh next time, unless it
      // holds edits: those exist nowhere else until the server has them.
      if (cut(doc) && !doc.hasUnsent()) { doc.destroy(); return; }
      // Collaborators see this tab only in the file its pane has open. The
      // state is emptied, not removed: the server echoes its 15 s renewals,
      // and a socket that hears nothing for 30 s closes, taking the doc along.
      provider.awareness?.setLocalState({});
      // The first edit after coming back is an undo step of its own.
      doc.undoManager.stopCapturing();
      const onText = (e: Y.YTextEvent) => spots.map(doc.name, textChanges(e.delta, doc.ytext.length));
      const wait = () => { p.state = 'waiting'; doc.pause(); };
      // A kept doc never reconnects by itself. The server cuts a deleted or
      // renamed file's connections, and a reconnect once its tombstone lapses
      // would write the file back. One holding edits waits for deliver().
      const onStatus = ({ status }: { status: string }) => {
        if (status === 'connected' || p.state === 'waiting' || (p.state === 'sending' && status === 'connecting')) return;
        if (doc.hasUnsent()) wait(); else drop(doc);
      };
      const onDenied = () => { if (doc.hasUnsent()) wait(); else drop(doc); };
      const onRefused = () => { p.refused = true; wait(); };
      let settle: ReturnType<typeof setTimeout> | null = null;
      const onCount = () => {
        if (settle) { clearTimeout(settle); settle = null; }
        if (needed(doc)) return;
        settle = setTimeout(() => {
          p.state = 'kept';
          if (cut(doc) || p.leaving) drop(doc); else trim(max);
        }, SENT_GRACE_MS);
      };
      const p: Parked = {
        doc,
        state: 'kept',
        refused: false,
        failed: 0,
        leaving: false,
        release() {
          if (settle) clearTimeout(settle);
          doc.ytext.unobserve(onText);
          provider.off('status', onStatus);
          provider.off('authenticationFailed', onDenied);
          provider.off('refused', onRefused);
          provider.off('unsyncedChanges', onCount);
          offStored?.();
        },
      };
      // The first failed save can come after the switch to another file.
      const offStored = doc.stored?.subscribe(onCount);
      doc.ytext.observe(onText);
      provider.on('status', onStatus);
      provider.on('authenticationFailed', onDenied);
      provider.on('refused', onRefused);
      if (doc.hasUnsent()) provider.on('unsyncedChanges', onCount);
      parked.unshift(p);
      if (doc.refused?.()) onRefused(); else if (cut(doc)) wait();
      trim(max + 1);
    },
    closeParked(keep, unsentToo = false) {
      for (const p of [...parked]) {
        p.leaving = !keep(p.doc.name);
        if (p.leaving && (unsentToo || !needed(p.doc))) drop(p.doc);
      }
    },
    waiting: () => parked.filter((p) => p.state === 'waiting' && p.doc.hasUnsent()).map(deliverable),
    undelivered: () => parked.filter((p) => p.state !== 'kept' && p.doc.hasUnsent()).map(deliverable),
    refusedShown: (cutOffToo = false) => [...onScreen.values()].filter((doc) => doc.refused?.() && (cutOffToo || doc.provider.isSynced)).map((doc) => ({
      get name() { return doc.name; },
      ytext: doc.ytext,
      refused: true,
      failed: 0,
      rename: (to) => doc.rename(to),
      deliver() { /* it is connected: the server's next answer decides */ },
      // Cut off at once: the server could take the edits after all, once given up.
      discard() { abandoned.add(doc); doc.pause(); },
    })),
    abandon(name) {
      const within = (n: string) => n === name || n.startsWith(`${name}/`);
      for (const [n, open] of onScreen) if (within(n)) abandoned.add(open);
      for (const p of parked.filter((x) => within(x.doc.name))) drop(p.doc);
    },
    parkedNames: () => parked.map((p) => p.doc.name),
    shown: (name) => onScreen.get(name),
    follow(from, to) {
      spots.rename(from, to);
      for (const p of parked.filter((x) => x.doc.name === from)) {
        if (!p.doc.hasUnsent()) { drop(p.doc); continue; }
        // Delivered once it is known to be the same document (editor/unsentDocs).
        p.state = 'waiting';
        p.doc.pause();
        p.doc.rename(to);
      }
      const doc = onScreen.get(from);
      if (!doc) return;
      onScreen.delete(from);
      onScreen.set(to, doc);
      doc.rename(to);
      doc.resume();
    },
  };
}

// not in connectDoc: a probe (serverHasFileOf) sends nothing
const cache = createDocCache((name) => {
  const doc = connectDoc(name);
  const { provider } = doc;
  // before the first sync is over the text may not be all there
  const look = keepOneDescription(doc.ytext, () => provider.isSynced && provider.authorizedScope !== 'readonly' && /\.(tex|ltx|sty|cls)$/i.test(doc.name));
  provider.on('synced', look);
  return doc;
}, fileSpots);
export const openDoc = cache.open;
export const parkDoc = cache.park;
export const closeParkedDocs = cache.closeParked;
export const waitingDocs = cache.waiting;
export const undeliveredDocs = cache.undelivered;
export const refusedShownDocs = cache.refusedShown;
export const abandonDoc = cache.abandon;
export const shownDoc = cache.shown;
export const followDoc = cache.follow;
