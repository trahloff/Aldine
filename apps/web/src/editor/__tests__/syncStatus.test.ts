import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import SyncStatus from '../../components/SyncStatus';
import { hasAtRiskDocs, hasUnstoredDocs, readStored, STORED_QUESTION, watchStored, UNSTORED_HOLD_MS } from '../stored';
import { syncPhase, syncLabel, watchSync, reconnectProvider, SAVE_GRACE_MS, type SyncState, type ProviderLike, type SocketLike } from '../syncStatus';

type Fn = (...a: any[]) => void;
class Emitter {
  private fns = new Map<string, Set<Fn>>();
  on(e: string, fn: Fn) { if (!this.fns.has(e)) this.fns.set(e, new Set()); this.fns.get(e)!.add(fn); }
  off(e: string, fn: Fn) { this.fns.get(e)?.delete(fn); }
  emit(e: string, ...a: unknown[]) { for (const fn of [...(this.fns.get(e) ?? [])]) fn(...a); }
  count(e: string) { return this.fns.get(e)?.size ?? 0; }
}

/** What HocuspocusProvider does with the parts watchSync reads. */
class FakeSocket extends Emitter implements SocketLike {
  status = 'disconnected';
  shouldConnect = true;
  webSocket: { close(): void } | null = null;
  connects = 0;
  closes = 0;
  connect() { this.connects++; }
  disconnect() { this.shouldConnect = false; this.closes++; }
  /** The socket's close event, after disconnect() or a drop. */
  closed() { this.webSocket = null; this.setStatus('disconnected'); }
  opened() { this.webSocket = { close: () => { this.closes++; } }; this.setStatus('connected'); }
  setStatus(status: string) { this.status = status; this.emit('status', { status }); }
}
class FakeProvider extends Emitter implements ProviderLike {
  status = 'disconnected';
  isSynced = false;
  unsyncedChanges = 0;
  connects = 0;
  configuration: { websocketProvider: FakeSocket };
  constructor(public doc: Y.Doc) {
    super();
    this.configuration = { websocketProvider: new FakeSocket() };
    doc.on('update', (_u: Uint8Array, origin: unknown) => { if (origin !== this) this.count1(+1); });
  }
  connect() { this.connects++; }
  private count1(d: number) { this.unsyncedChanges += d; this.emit('unsyncedChanges', this.unsyncedChanges); }
  /** The server confirmed one update. */
  ack() { this.count1(-1); }
  /** Socket open and handshake done, as on a (re)connect. */
  link() {
    this.status = 'connected'; this.emit('status', { status: 'connected' });
    this.unsyncedChanges = 1; this.emit('unsyncedChanges', 1); // startSync
    this.isSynced = true; this.emit('synced', { state: true });
  }
  /** The socket closed: with the server's code, 1006 when it just went away. */
  drop(code = 1006) {
    this.status = 'disconnected'; this.emit('status', { status: 'disconnected' });
    this.isSynced = false; this.emit('synced', { state: false });
    this.emit('close', { event: { code } });
  }
  remote(text: string) { Y.applyUpdate(this.doc, (() => { const d = new Y.Doc(); d.getText('content').insert(0, text); return Y.encodeStateAsUpdate(d); })(), this); }
}
class FakeWindow extends Emitter {
  navigator = { onLine: true };
  addEventListener(t: string, fn: Fn) { this.on(t, fn); }
  removeEventListener(t: string, fn: Fn) { this.off(t, fn); }
  setOnline(v: boolean) { this.navigator.onLine = v; this.emit(v ? 'online' : 'offline', {}); }
  /** Whether closing the tab would ask first. */
  wouldAsk() {
    let asked = false;
    this.emit('beforeunload', { preventDefault: () => { asked = true; }, returnValue: undefined });
    return asked;
  }
}

const base: SyncState = { loaded: true, connected: true, unsynced: false, stale: false, unstored: false, pending: false, atRisk: false, refused: false, online: true };

describe('syncPhase and syncLabel', () => {
  it('names each state for the status line', () => {
    expect(syncPhase({ ...base, loaded: false, connected: false })).toBe('connecting');
    expect(syncPhase({ ...base, loaded: false, connected: false, online: false })).toBe('offline');
    expect(syncPhase(base)).toBe('saved');
    expect(syncPhase({ ...base, unsynced: true })).toBe('saved');
    expect(syncPhase({ ...base, unsynced: true, stale: true })).toBe('saving');
    expect(syncPhase({ ...base, connected: false })).toBe('offline');
    // a socket the network dropped still looks connected
    expect(syncPhase({ ...base, online: false })).toBe('offline');
  });

  it('says when edits wait for the connection, and not for an edit already on its way', () => {
    expect(syncLabel({ ...base, connected: false, unsynced: true }).text).toBe('Not saved · reconnecting');
    expect(syncLabel({ ...base, loaded: false, connected: false, unsynced: true }).text).toBe('Not saved · reconnecting');
    expect(syncLabel({ ...base, online: false, unsynced: true, stale: true }).text).toBe('Not saved · offline');
    expect(syncLabel({ ...base, online: false, unsynced: true }).text).toBe('Offline');
    expect(syncLabel({ ...base, online: false }).text).toBe('Offline');
    expect(syncLabel({ ...base, connected: false }).text).toBe('Reconnecting…');
    expect(syncLabel(base).text).toBe('Saved');
    expect(syncLabel({ ...base, loaded: false, connected: false }).text).toBe('Connecting…');
    expect(syncLabel({ ...base, loaded: false, connected: false, online: false }).title).toMatch(/opens for editing once the connection is back/);
  });
});

describe('a server that cannot write to its disk', () => {
  const unstored = { ...base, unstored: true };
  it('says the edits are not saved, why, and what to do', () => {
    const l = syncLabel(unstored);
    expect(l.phase).toBe('unstored');
    expect(l.text).toBe('Not saved');
    expect(l.title).toMatch(/cannot write to its disk/);
    expect(l.title).toMatch(/Keep this tab open/);
    expect(l.title).toMatch(/tell whoever runs the server/);
    // also while the next edit is on its way
    expect(syncLabel({ ...unstored, unsynced: true, stale: true }).text).toBe('Not saved');
  });
  it('never says that everything is saved once the connection is lost as well', () => {
    for (const s of [{ ...unstored, connected: false }, { ...unstored, online: false }]) {
      expect(syncLabel(s).text).toMatch(/^Not saved · /);
      expect(syncLabel(s).title).not.toMatch(/is saved/);
    }
  });
  it('is a button that says what to do, for a phone and a keyboard, also over a file that is read-only', () => {
    const html = (state: SyncState, readOnly = false) => renderToStaticMarkup(createElement(SyncStatus, { state, readOnly, onExplain: () => {} }));
    for (const s of [unstored, { ...unstored, connected: false }]) {
      expect(html(s)).toMatch(/<button.*Not saved/);
      expect(html(s, true)).toMatch(/<button.*Not saved/);
    }
    expect(html(base)).not.toContain('<button');
    expect(html(base, true)).toBe('');
  });

  const setup = (scope = 'read-write') => {
    const doc = new Y.Doc();
    const provider = Object.assign(new FakeProvider(doc), { authorizedScope: scope, sent: [] as string[], sendStateless(p: string) { this.sent.push(p); } });
    const win = new FakeWindow();
    const stored = watchStored(provider, doc);
    const w = watchSync(provider, doc, () => {}, win as never, stored);
    const auth = () => provider.emit('authenticated');
    const says = (v: boolean) => provider.emit('stateless', { payload: JSON.stringify({ type: 'aldine-stored', stored: v }) });
    auth(); provider.link(); provider.ack();
    return { doc, provider, win, stored, w, auth, says };
  };
  it('follows the server, and asks before the tab closes until the text is stored', () => {
    const { w, win, says, stored } = setup();
    expect(w.current().unstored).toBe(false);
    says(false);
    expect(syncPhase(w.current())).toBe('unstored');
    expect(win.wouldAsk()).toBe(true);
    expect(hasUnstoredDocs()).toBe(true);
    says(true);
    expect(syncPhase(w.current())).toBe('saved');
    expect(win.wouldAsk()).toBe(false);
    expect(hasUnstoredDocs()).toBe(false);
    w.dispose(); stored.dispose();
  });
  it('keeps asking when only one of the two reasons is over', () => {
    const { w, win, says, doc, provider, stored } = setup();
    says(false);
    doc.getText('content').insert(0, 'x');
    provider.ack();
    expect(win.wouldAsk()).toBe(true);
    doc.getText('content').insert(0, 'y');
    says(true);
    expect(win.wouldAsk()).toBe(true);
    provider.ack();
    expect(win.wouldAsk()).toBe(false);
    w.dispose(); stored.dispose();
  });
  it('stays through a lost connection, and goes a while after the next server said nothing (stored, or an older one)', () => {
    vi.useFakeTimers();
    const { w, auth, provider, says, stored } = setup();
    says(false);
    provider.drop();
    expect(syncLabel(w.current()).text).toBe('Not saved · reconnecting');
    auth(); says(false); provider.link(); provider.ack();
    expect(w.current().unstored).toBe(true);
    provider.drop(); auth(); provider.link(); provider.ack();
    // a server that restarted has not tried its disk yet
    expect(syncLabel(w.current()).text).toBe('Not saved');
    vi.advanceTimersByTime(UNSTORED_HOLD_MS - 1);
    expect(w.current().unstored).toBe(true);
    vi.advanceTimersByTime(1);
    expect(w.current().unstored).toBe(false);
    w.dispose(); stored.dispose();
    vi.useRealTimers();
  });
  it('after a reconnect goes at once when the server says it is stored, and does not go when it says it is not, or is lost again', () => {
    vi.useFakeTimers();
    const { w, auth, provider, says, stored } = setup();
    const back = () => { provider.drop(); auth(); provider.link(); provider.ack(); };
    says(false); back(); says(true);
    expect(w.current().unstored).toBe(false);
    says(false); back(); says(false);
    vi.advanceTimersByTime(UNSTORED_HOLD_MS * 2);
    expect(w.current().unstored).toBe(true);
    back(); provider.drop();
    vi.advanceTimersByTime(UNSTORED_HOLD_MS * 2);
    expect(w.current().unstored).toBe(true);
    w.dispose(); stored.dispose();
    vi.useRealTimers();
  });
  it('asks after a reconnect once the server has all of the text, once, and only while something is not saved', () => {
    const { w, auth, provider, says, stored } = setup();
    provider.drop(); auth(); provider.link(); provider.ack();
    expect(provider.sent).toEqual([]);
    says(false);
    provider.drop(); auth();
    provider.unsyncedChanges = 1;
    provider.link();
    expect(provider.sent).toEqual([]); // it would answer for the text before this tab's
    provider.ack();
    provider.emit('unsyncedChanges');
    expect(provider.sent).toEqual([STORED_QUESTION]);
    says(true);
    expect(w.current().unstored).toBe(false);
    w.dispose(); stored.dispose();
  });
  it('is nothing to someone who can only read, and to messages of another kind', () => {
    const r = setup('readonly');
    r.says(false);
    expect(r.w.current().unstored).toBe(false);
    r.w.dispose(); r.stored.dispose();
    for (const p of ['', 'null', '{}', '{"type":"x","stored":false}', '{"type":"aldine-stored"}']) expect(readStored(p)).toBe(null);
  });
  it('stays for someone who can only read by now and typed before, until it is stored', () => {
    const { doc, w, auth, provider, says, stored } = setup();
    doc.getText('content').insert(0, 'mine'); provider.ack(); says(false);
    provider.drop(4205); provider.authorizedScope = 'readonly'; auth();
    expect(w.current().unstored).toBe(true);
    provider.link(); provider.ack(); says(false);
    expect(syncLabel(w.current(), true).text).toBe('Not saved');
    says(true);
    expect(w.current()).toMatchObject({ unstored: false, pending: false });
    says(false); // the text of others, from here on
    expect(w.current().unstored).toBe(false);
    w.dispose(); stored.dispose();
  });
  it('gives way to edits the server refuses, which it never answers for', () => {
    const { doc, w, auth, provider, says, stored } = setup();
    const type = (t: string) => { doc.getText('content').insert(0, t); };
    type('first'); provider.ack(); says(false);
    provider.drop(); type('second');
    provider.authorizedScope = 'readonly'; auth(); provider.link();
    provider.emit('refused');
    expect(w.current()).toMatchObject({ unstored: false, refused: true });
    says(false);
    expect(syncPhase(w.current())).toBe('refused');
    provider.drop(); auth(); provider.link(); provider.emit('refused');
    expect(syncPhase(w.current())).toBe('refused');
    // the right to edit is back, and the disk still full
    provider.drop(); provider.authorizedScope = 'read-write'; auth(); provider.link(); provider.ack(); says(false);
    expect(syncPhase(w.current())).toBe('unstored');
    w.dispose(); stored.dispose();
  });
  it('lets go when disposed', () => {
    const { w, win, says, stored, provider } = setup();
    says(false);
    w.dispose(); stored.dispose();
    expect(win.count('beforeunload')).toBe(0);
    expect(provider.count('stateless') + provider.count('authenticated')).toBe(0);
    expect(hasUnstoredDocs()).toBe(false);
  });
});

describe('edits the server has in its memory only', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = () => {
    const doc = new Y.Doc();
    const provider = Object.assign(new FakeProvider(doc), { authorizedScope: 'read-write' as string, sent: [] as string[], sendStateless(p: string) { this.sent.push(p); } });
    const win = new FakeWindow();
    const stored = watchStored(provider, doc);
    const lines = new Set<string>();
    const w = watchSync(provider, doc, (s) => lines.add(syncLabel(s).text), win as never, stored);
    const says = (v: boolean) => provider.emit('stateless', { payload: JSON.stringify({ type: 'aldine-stored', stored: v }) });
    const back = () => { provider.emit('authenticated'); provider.link(); provider.ack(); };
    const type = (t: string) => { doc.getText('content').insert(0, t); };
    back();
    lines.clear();
    return { provider, win, stored, w, says, back, type, lines, label: () => syncLabel(w.current()) };
  };

  it('are asked after once per burst, and the line stays at Saved with a tip that is true', () => {
    const { provider, w, win, says, type, label, lines } = setup();
    type('a');
    expect(provider.sent).toEqual([]);
    expect(label().title).toBe('Your latest edits are being saved. This takes a few seconds.');
    provider.ack();
    expect(provider.sent).toEqual([STORED_QUESTION]);
    type('b'); provider.ack(); type('c'); provider.ack();
    expect(provider.sent).toHaveLength(1);
    expect(w.current()).toMatchObject({ pending: true, atRisk: false });
    says(true); // about the first edit only
    expect(w.current().pending).toBe(true);
    expect(provider.sent).toHaveLength(2);
    says(true);
    expect(label().title).toBe('Every edit made here is saved on the server.');
    expect([...lines]).toEqual(['Saved']);
    expect(win.wouldAsk()).toBe(false);
  });

  it('may be lost when the connection breaks: the line says so and closing asks, until they are stored', () => {
    const { provider, w, win, says, back, type, label } = setup();
    type('a'); provider.ack();
    provider.drop();
    expect(label().text).toBe('Maybe not saved · reconnecting');
    expect(label().title).toMatch(/Keep the tab open/);
    expect(win.wouldAsk()).toBe(true);
    expect(hasAtRiskDocs()).toBe(true);
    back();
    expect(label().text).toBe('Saving…');
    expect(win.wouldAsk()).toBe(true);
    // typing goes on: the answer counts for what the break put at risk
    type('b'); provider.ack();
    says(true);
    expect(label().text).toBe('Saved');
    expect(w.current()).toMatchObject({ pending: true, atRisk: false });
    expect(win.wouldAsk()).toBe(false);
    expect(hasAtRiskDocs()).toBe(false);
  });

  it('are not in doubt once stored, nor when the server itself dropped the connection to check access again', () => {
    const { provider, win, says, back, type, label } = setup();
    type('a'); provider.ack(); says(true);
    provider.drop();
    expect(label()).toMatchObject({ text: 'Reconnecting…', title: expect.stringMatching(/^Every edit so far is saved/) });
    back();
    type('b'); provider.ack();
    provider.drop(4205);
    expect(label()).toMatchObject({ text: 'Reconnecting…', title: expect.stringMatching(/^The server has your latest edits/) });
    expect(win.wouldAsk()).toBe(false);
    back();
    expect(provider.sent).toHaveLength(3);
    expect(label().text).toBe('Saved');
  });

  it('count as stored after a while on a server that does not know the question', () => {
    const { provider, w, type } = setup();
    type('a'); provider.ack();
    vi.advanceTimersByTime(UNSTORED_HOLD_MS - 1);
    expect(w.current().pending).toBe(true);
    vi.advanceTimersByTime(1);
    expect(w.current().pending).toBe(false);
    provider.drop();
    expect(w.current().atRisk).toBe(false);
  });

  it('do not count as stored by time alone on a server that answers', () => {
    const { provider, w, says, type } = setup();
    type('a'); provider.ack(); says(true);
    type('b'); provider.ack();
    vi.advanceTimersByTime(UNSTORED_HOLD_MS * 5);
    expect(w.current().pending).toBe(true);
  });

  it('do not count as stored by time alone on a server that says it will answer, until the next connection is to an older one', () => {
    const { provider, w, win, back, type, label } = setup();
    const announce = () => provider.emit('stateless', { payload: JSON.stringify({ type: 'aldine-stored-answered' }) });
    // it can come before the question or after it
    announce();
    type('a'); provider.ack();
    vi.advanceTimersByTime(UNSTORED_HOLD_MS * 5);
    expect(label().title).toBe('Your latest edits are being saved. This takes a few seconds.');
    provider.drop();
    expect(label().text).toBe('Maybe not saved · reconnecting');
    expect(win.wouldAsk()).toBe(true);
    back(); announce();
    vi.advanceTimersByTime(UNSTORED_HOLD_MS * 5);
    expect(label().text).toBe('Saving…');
    provider.drop();
    back(); // rolled back meanwhile
    vi.advanceTimersByTime(UNSTORED_HOLD_MS);
    expect(label().text).toBe('Saved');
    expect(w.current()).toMatchObject({ pending: false, atRisk: false });
    expect(win.wouldAsk()).toBe(false);
  });

  it('end the alarm with the person who has them, or gave them up', () => {
    const { provider, w, win, stored, type } = setup();
    type('a'); provider.ack(); provider.drop();
    stored.forget();
    expect(w.current()).toMatchObject({ pending: false, atRisk: false });
    expect(win.wouldAsk()).toBe(false);
  });
});

describe('the tip for someone who can only read', () => {
  it('promises nothing about edits, whatever the connection does', () => {
    for (const s of [{ connected: false }, { connected: false, online: false }, { connected: false, loaded: false }, { connected: false, loaded: false, online: false }]) {
      expect(syncLabel({ ...base, ...s }).title).toMatch(/edit/i);
      expect(syncLabel({ ...base, ...s }, true).title).not.toMatch(/edit/i);
    }
    expect(syncLabel({ ...base, connected: false }, true)).toMatchObject({ text: 'Reconnecting…', title: 'Changes by others show here once the connection is back.' });
    // typed before the right to edit went
    expect(syncLabel({ ...base, connected: false, pending: true }, true).title).toMatch(/^The server has your latest edits and is saving them\. Changes/);
  });
});

describe('the status line as a button', () => {
  const html = (s: Partial<SyncState>, onExplain: (() => void) | undefined = () => {}) => renderToStaticMarkup(createElement(SyncStatus, { state: { ...base, ...s }, onExplain }));
  it('is one wherever edits are not saved, and only there', () => {
    for (const s of [{ connected: false, atRisk: true }, { connected: false, unsynced: true, stale: true }, { unstored: true }, { unsynced: true, refused: true }]) {
      expect(html(s)).toMatch(/<button[^>]*>.*ot saved/);
    }
    for (const s of [{}, { connected: false }, { unsynced: true, stale: true }]) expect(html(s)).not.toContain('<button');
  });
});

describe('edits the server refuses', () => {
  const html = (state: SyncState) => renderToStaticMarkup(createElement(SyncStatus, { state, readOnly: true }));
  it('are named over a file that is read-only by now, and nothing is said about one that never had any', () => {
    expect(html({ ...base, unsynced: true, stale: true })).toContain('Saving…');
    expect(html({ ...base, unsynced: true, refused: true })).toContain('Not saved');
    expect(syncLabel({ ...base, unsynced: true, refused: true }).title).toMatch(/You can no longer edit this file.*Keep it open until you have downloaded them/);
    expect(syncLabel({ ...base, connected: false, unsynced: true, refused: true }).title).not.toMatch(/saved once the connection is back/);
    expect(html(base)).toBe('');
  });
  it('are unsent again although the server had confirmed them, and no longer refused once the rights are back', () => {
    const doc = new Y.Doc();
    const provider = Object.assign(new FakeProvider(doc), { authorizedScope: 'readonly' });
    const win = new FakeWindow();
    const w = watchSync(provider, doc, () => {}, win as never);
    provider.link();
    provider.emit('refused');
    expect(syncPhase(w.current())).toBe('refused');
    expect(win.wouldAsk()).toBe(true);
    provider.drop();
    provider.authorizedScope = 'read-write';
    provider.emit('authenticated');
    expect(w.current()).toMatchObject({ unsynced: true, refused: false });
    provider.link(); provider.ack();
    expect(syncPhase(w.current())).toBe('saved');
    w.dispose();
  });
});

describe('watchSync', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const setup = () => {
    const doc = new Y.Doc();
    const provider = new FakeProvider(doc);
    const win = new FakeWindow();
    const states: SyncState[] = [];
    const w = watchSync(provider, doc, (s) => states.push(s), win as never);
    return { doc, provider, win, states, w, text: doc.getText('content') };
  };

  it('is loaded after the first sync, and a remote update is no edit of this tab', () => {
    const { provider, w, win } = setup();
    expect(w.current()).toMatchObject({ loaded: false, connected: false, unsynced: false });
    provider.link();
    provider.remote('From the server');
    provider.ack(); // the handshake's
    expect(w.current()).toMatchObject({ loaded: true, connected: true, unsynced: false });
    expect(win.wouldAsk()).toBe(false);
  });

  it('starts loaded on a doc kept synced from an earlier visit, with its edits still unconfirmed', () => {
    const doc = new Y.Doc();
    const provider = new FakeProvider(doc);
    provider.link(); provider.ack();
    doc.getText('content').insert(0, 'typed before the switch');
    const win = new FakeWindow();
    const w = watchSync(provider, doc, () => {}, win as never);
    expect(w.current()).toMatchObject({ loaded: true, connected: true, unsynced: true });
    expect(win.wouldAsk()).toBe(true);
    provider.ack();
    expect(w.current().unsynced).toBe(false);
    w.dispose();
  });

  it('asks before the tab closes while an edit is unconfirmed, and no longer once it is', () => {
    const { provider, w, win, text } = setup();
    provider.link(); provider.ack();
    text.insert(0, 'typed');
    expect(w.current().unsynced).toBe(true);
    expect(win.wouldAsk()).toBe(true);
    provider.ack();
    expect(w.current().unsynced).toBe(false);
    expect(win.wouldAsk()).toBe(false);
    expect(win.count('beforeunload')).toBe(0);
  });

  it('marks an edit stale once it has waited longer than a round trip', () => {
    const { provider, w, text } = setup();
    provider.link(); provider.ack();
    text.insert(0, 'x');
    expect(w.current().stale).toBe(false);
    vi.advanceTimersByTime(SAVE_GRACE_MS + 1);
    expect(w.current()).toMatchObject({ unsynced: true, stale: true });
    provider.ack();
    expect(w.current()).toMatchObject({ unsynced: false, stale: false });
  });

  it('keeps edits made offline as unsynced through the reconnect, until the server confirms them', () => {
    const { provider, w, text, win } = setup();
    provider.link(); provider.ack();
    provider.drop();
    text.insert(0, 'offline one');
    text.insert(0, 'offline two');
    expect(w.current()).toMatchObject({ connected: false, unsynced: true });
    provider.link(); // the count restarts at 1 for the handshake
    expect(w.current()).toMatchObject({ connected: true, unsynced: true });
    expect(win.wouldAsk()).toBe(true);
    provider.ack();
    expect(w.current().unsynced).toBe(false);
  });

  it('does not let the confirmations of updates sent twice swallow the next edit', () => {
    const { provider, w, text } = setup();
    provider.link(); provider.ack();
    provider.drop();
    text.insert(0, 'a'); text.insert(0, 'b'); text.insert(0, 'c');
    provider.link();
    // the queued updates and the handshake are confirmed: four for one counted
    provider.ack(); provider.ack(); provider.ack(); provider.ack();
    expect(provider.unsyncedChanges).toBe(0);
    text.insert(0, 'next');
    expect(w.current().unsynced).toBe(true);
    provider.ack();
    expect(w.current().unsynced).toBe(false);
  });

  it('follows the browser going offline and tries to connect at once when it is back', () => {
    const { provider, w, win, text } = setup();
    provider.link(); provider.ack();
    const ws = provider.configuration.websocketProvider;
    win.setOnline(false);
    expect(syncPhase(w.current())).toBe('offline');
    // the socket closed meanwhile: reconnect now, not at the end of the backoff
    ws.status = 'connecting';
    win.setOnline(true);
    expect(ws.connects).toBe(1);
    // a socket that still looks up while an edit waits is replaced
    ws.opened();
    text.insert(0, 'x');
    win.setOnline(false);
    win.setOnline(true);
    expect(ws.closes).toBe(1);
    // nor for a socket a refused sign-in stopped
    ws.shouldConnect = false; ws.status = 'disconnected';
    win.setOnline(false); win.setOnline(true);
    expect(ws.connects).toBe(1);
  });

  it('lets go of everything when disposed', () => {
    const { provider, w, win, text } = setup();
    provider.link(); provider.ack();
    text.insert(0, 'x');
    w.dispose();
    expect(win.count('beforeunload') + win.count('online') + win.count('offline')).toBe(0);
    expect(provider.count('unsyncedChanges') + provider.count('status') + provider.count('synced')).toBe(0);
  });
});

describe('reconnectProvider', () => {
  it('connects right away when the socket is closed', () => {
    const provider = new FakeProvider(new Y.Doc());
    reconnectProvider(provider);
    expect(provider.connects).toBe(1);
  });

  it('closes a socket that is still open first, and connects once it has closed', () => {
    const provider = new FakeProvider(new Y.Doc());
    const ws = provider.configuration.websocketProvider;
    ws.opened();
    reconnectProvider(provider);
    expect(ws.closes).toBe(1);
    expect(provider.connects).toBe(0);
    ws.closed();
    expect(provider.connects).toBe(1);
    expect(ws.count('status')).toBe(0);
  });
});
