import { describe, it, expect, vi } from 'vitest';
import * as Y from 'yjs';
import { Text } from '@codemirror/state';
import { createDocCache, SENT_GRACE_MS, sameFile, textChanges, type Parkable } from '../docCache';
import { makeSpotStore } from '../fileSpots';
import { makeSafeStore } from '../../util/safeStorage';

function memory() {
  const m = new Map<string, string>();
  return makeSafeStore(() => ({
    get length() { return m.size; },
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
  }));
}

type Fake = Parkable & {
  destroyed: boolean;
  unsent: boolean;
  no: boolean;
  paused: number;
  resumed: number;
  stops: number;
  local: unknown;
  emit(event: string, ...args: unknown[]): void;
  listening(): number;
  provider: Parkable['provider'] & { isSynced: boolean; status: string; authorizedScope?: string };
};

function fakeDoc(name: string, text = ''): Fake {
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('content');
  if (text) ytext.insert(0, text);
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  let called = name;
  const doc: Fake = {
    get name() { return called; },
    rename(to) { called = to; },
    ytext,
    destroyed: false,
    unsent: false,
    no: false,
    refused: () => doc.no,
    paused: 0,
    resumed: 0,
    hasUnsent: () => doc.unsent,
    pause() { doc.paused++; },
    resume() { doc.resumed++; },
    stops: 0,
    local: {},
    provider: {
      isSynced: true,
      status: 'connected',
      awareness: { setLocalState: (s: Record<string, never>) => { doc.local = s; } },
      on(event, fn) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(fn);
      },
      off(event, fn) { listeners.get(event)?.delete(fn); },
    },
    undoManager: { stopCapturing: () => { doc.stops++; } },
    destroy() { doc.destroyed = true; },
    emit(event, ...args) { for (const fn of [...(listeners.get(event) ?? [])]) fn(...args); },
    listening: () => [...listeners.values()].reduce((n, s) => n + s.size, 0),
  };
  return doc;
}

function setup(max = 5) {
  const made: Fake[] = [];
  const spots = makeSpotStore(memory());
  const cache = createDocCache((name) => {
    const d = fakeDoc(name, 'one two three four five');
    made.push(d);
    return d;
  }, spots, max);
  const doc = (name: string) => made.find((d) => d.name === name)!;
  return { cache, made, spots, doc };
}

/** Opens each name in turn, the way switching files parks the one before. */
function visit(cache: ReturnType<typeof setup>['cache'], names: string[], open?: Fake): Fake {
  let current = open;
  for (const n of names) {
    if (current) cache.park(current);
    current = cache.open(n) as Fake;
  }
  return current!;
}

describe('the docs kept for files left earlier', () => {
  it('are the five files left last; the ones it drops are closed', () => {
    const { cache, made, doc } = setup();
    visit(cache, ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    expect(cache.parkedNames()).toEqual(['f', 'e', 'd', 'c', 'b']);
    expect(doc('a').destroyed).toBe(true);
    expect(made.filter((d) => d.destroyed)).toHaveLength(1);
  });

  it('give back the same doc on a switch back, the oldest of them included', () => {
    const { cache, made } = setup();
    const f = visit(cache, ['a', 'b', 'c', 'd', 'e', 'f']);
    expect(cache.parkedNames()).toEqual(['e', 'd', 'c', 'b', 'a']);
    cache.park(f);
    const a = cache.open('a');
    expect(made).toHaveLength(6); // nothing connected anew
    expect(a).toBe(made[0]);
    expect(made[0].destroyed).toBe(false);
    expect(cache.parkedNames()).toEqual(['f', 'e', 'd', 'c', 'b']);
  });

  it('leave presence but keep an empty state, and the next edit is an undo step of its own', () => {
    const { cache } = setup();
    const a = cache.open('a') as Fake;
    a.local = { user: { name: 'Ada' }, cursor: {} };
    cache.park(a);
    expect(a.local).toEqual({}); // renewed and echoed: what keeps an idle socket open
    expect(a.stops).toBe(1);
  });

  it('are kept, however many files are opened after, while the server cannot put them on its disk', () => {
    vi.useFakeTimers();
    try {
      const { cache, doc } = setup();
      const a = cache.open('a') as Fake;
      let told = () => {};
      Object.assign(a, { stored: { pending: () => false, subscribe: (fn: () => void) => { told = fn; return () => { told = () => {}; }; } } });
      const b = visit(cache, ['b'], a);
      a.unsent = true; told(); // the save failed after the switch
      const last = visit(cache, ['c', 'd', 'e', 'f', 'g', 'h'], b);
      expect(doc('a').destroyed).toBe(false);
      a.unsent = false; told();
      vi.advanceTimersByTime(SENT_GRACE_MS + 1);
      expect(doc('a').destroyed).toBe(true);
      expect(last.destroyed).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  const storing = (d: Fake) => {
    const s = { pending: true, told: () => {} };
    Object.assign(d, { stored: { pending: () => s.pending, subscribe: (fn: () => void) => { s.told = fn; return () => { s.told = () => {}; }; } } });
    return s;
  };

  it('are kept until the server has stored their last edits, past five files and on another branch, then closed', () => {
    vi.useFakeTimers();
    try {
      const { cache } = setup(1);
      const [a, b] = ['p::main::a', 'p::main::b'].map((n) => cache.open(n) as Fake);
      const [sa, sb] = [a, b].map(storing);
      cache.park(a);
      cache.park(b);
      cache.park(cache.open('p::main::c') as Fake);
      expect([a.destroyed, b.destroyed]).toEqual([false, false]);
      cache.closeParked((name) => name.startsWith('p::draft::'));
      expect([a.destroyed, b.destroyed]).toEqual([false, false]);
      expect(cache.parkedNames()).toEqual(['p::main::b', 'p::main::a']);
      for (const s of [sa, sb]) { s.pending = false; s.told(); }
      vi.advanceTimersByTime(SENT_GRACE_MS);
      expect([a.destroyed, b.destroyed]).toEqual([true, true]);
      expect(a.listening() + b.listening()).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('are not kept for that once a running server cut them off, and close with the page', () => {
    vi.useFakeTimers();
    try {
      const { cache } = setup();
      const [a, b] = ['p::gone::a', 'p::main::b'].map((n) => cache.open(n) as Fake);
      const s = storing(a);
      storing(b);
      cache.park(a);
      cache.park(b);
      cache.closeParked((name) => name.startsWith('p::main::'));
      expect(a.destroyed).toBe(false);
      // its branch is deleted: at risk at first, then the close code says that the server lives
      a.provider.isSynced = false;
      a.provider.status = 'disconnected';
      a.unsent = true;
      a.emit('status', { status: 'disconnected' });
      a.unsent = false;
      s.told();
      expect(cache.waiting()).toEqual([]); // nothing to ask about
      vi.advanceTimersByTime(SENT_GRACE_MS);
      expect(a.destroyed).toBe(true);
      cache.closeParked(() => false, true);
      expect(b.destroyed).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('are not kept while still loading or cut off', () => {
    const { cache } = setup();
    const a = cache.open('a') as Fake;
    a.provider.isSynced = false;
    cache.park(a);
    expect(a.destroyed).toBe(true);
    const b = cache.open('b') as Fake;
    b.provider.status = 'connecting';
    cache.park(b);
    expect(b.destroyed).toBe(true);
    expect(cache.parkedNames()).toEqual([]);
  });

  it('are closed when their connection drops or is refused, never reconnected', () => {
    const { cache } = setup();
    const a = cache.open('a') as Fake;
    const b = visit(cache, ['b'], a);
    visit(cache, ['c'], b);
    expect(cache.parkedNames()).toEqual(['b', 'a']);
    a.emit('status', { status: 'disconnected' });
    expect(a.destroyed).toBe(true);
    b.emit('authenticationFailed', { reason: 'denied' });
    expect(b.destroyed).toBe(true);
    expect(cache.parkedNames()).toEqual([]);
  });

  it('belong to the pane again once reopened: its connection is no longer theirs to watch', () => {
    const { cache } = setup();
    const a = cache.open('a') as Fake;
    visit(cache, ['b'], a);
    expect(a.listening()).toBe(3);
    const again = cache.open('a') as Fake;
    expect(again).toBe(a);
    expect(a.listening()).toBe(0);
    a.emit('status', { status: 'disconnected' });
    expect(a.destroyed).toBe(false);
  });

  const cutWithEdits = (cache: ReturnType<typeof setup>['cache'], name: string) => {
    const d = cache.open(name) as Fake;
    d.unsent = true;
    d.provider.isSynced = false;
    d.provider.status = 'connecting';
    return d;
  };
  const connected = (d: Fake) => {
    d.provider.isSynced = true;
    d.provider.status = 'connected';
    d.emit('status', { status: 'connected' });
  };

  it('wait, however many, while they hold edits the server lacks, and close once it has them', () => {
    vi.useFakeTimers();
    try {
      const { cache } = setup(1);
      const docs = Array.from({ length: 10 }, (_, i) => {
        const d = cutWithEdits(cache, `p::main::${i}.tex`);
        cache.park(d);
        return d;
      });
      cache.closeParked((name) => name.startsWith('p::draft::'));
      expect(cache.waiting()).toHaveLength(10);
      expect(docs.every((d) => d.paused === 1 && !d.resumed && !d.destroyed)).toBe(true); // none connects by itself
      for (const d of docs) {
        const w = cache.waiting().find((x) => x.name === d.name)!;
        w.deliver();
        w.deliver();
        expect(d.resumed).toBe(1);
        connected(d);
        d.unsent = false;
        d.emit('unsyncedChanges', 0);
      }
      expect(docs.some((d) => d.destroyed)).toBe(false);
      vi.advanceTimersByTime(SENT_GRACE_MS);
      expect(docs.every((d) => d.destroyed && d.listening() === 0)).toBe(true);
      expect(cache.parkedNames()).toEqual([]);
    } finally { vi.useRealTimers(); }
  });

  it('go back to waiting when the connection does not come up, drops again or allows no edits', () => {
    vi.useFakeTimers();
    try {
      const { cache } = setup();
      const a = cutWithEdits(cache, 'a');
      cache.park(a);
      cache.waiting()[0].deliver();
      a.emit('status', { status: 'connecting' });
      expect(cache.waiting()).toEqual([]);
      vi.advanceTimersByTime(15_000);
      expect(cache.waiting()).toHaveLength(1);
      cache.waiting()[0].deliver();
      connected(a);
      a.emit('status', { status: 'disconnected' });
      expect(cache.waiting()).toMatchObject([{ name: 'a', refused: false }]);
      cache.waiting()[0].deliver();
      // read-only alone is no answer: the server may have the edits from before
      a.provider.authorizedScope = 'readonly';
      a.emit('authenticated');
      expect(cache.waiting()).toEqual([]);
      a.emit('refused');
      expect(cache.waiting()[0].refused).toBe(true);
      cache.waiting()[0].discard();
      expect(a.destroyed).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('are listed while on screen once the server has refused their edits, and close for good when those are given up', () => {
    const { cache } = setup();
    const a = cache.open('a') as Fake;
    a.unsent = true;
    expect(cache.refusedShown()).toEqual([]);
    a.no = true;
    expect(cache.refusedShown()).toMatchObject([{ name: 'a', refused: true }]);
    a.provider.isSynced = false; // the next connection may bring another answer
    expect(cache.refusedShown()).toEqual([]);
    expect(cache.refusedShown(true)).toMatchObject([{ name: 'a' }]); // but it can be given up
    a.provider.isSynced = true;
    cache.refusedShown()[0].discard();
    expect(a.paused).toBe(1);
    cache.park(a);
    expect(a.destroyed).toBe(true);
    expect(cache.waiting()).toEqual([]);
  });

  it('wait as refused when left after the server refused their edits', () => {
    const { cache } = setup();
    const a = cache.open('a') as Fake;
    a.unsent = a.no = true;
    cache.park(a);
    expect(cache.waiting()).toMatchObject([{ name: 'a', refused: true }]);
    cache.waiting()[0].deliver(); // the rights are back
    expect(cache.undelivered()).toMatchObject([{ name: 'a', refused: false }]);
  });

  it('go back to waiting when the server does not open them on a socket that stays up', () => {
    vi.useFakeTimers();
    try {
      const { cache } = setup();
      const a = cutWithEdits(cache, 'a');
      cache.park(a);
      for (const n of [1, 2]) {
        cache.waiting()[0].deliver();
        a.provider.status = 'connected';
        a.emit('status', { status: 'connected' });
        expect(cache.undelivered()).toHaveLength(1);
        const again = cache.open('a') as Fake;
        expect(again).not.toBe(a); // a pane on it would load for ever
        cache.park(again);
        vi.advanceTimersByTime(15_000);
        expect(cache.waiting()).toMatchObject([{ name: 'a', failed: n }]);
      }
    } finally { vi.useRealTimers(); }
  });

  it('close, edits and all, when the person deleted their file knowing it: the one on screen once its pane lets go', () => {
    const { cache } = setup();
    const waiting = cutWithEdits(cache, 'a');
    cache.park(waiting);
    const open = cutWithEdits(cache, 'a');
    const other = cutWithEdits(cache, 'b');
    cache.abandon('a');
    expect(waiting.destroyed).toBe(true);
    expect(open.destroyed).toBe(false);
    cache.park(open);
    cache.park(other);
    expect(open.destroyed).toBe(true);
    expect(cache.waiting().map((d) => d.name)).toEqual(['b']);
    const anew = cutWithEdits(cache, 'a'); // a file made again under the name
    cache.park(anew);
    expect(anew.destroyed).toBe(false);
  });

  it('close with a folder that was deleted knowing it, and only those in it', () => {
    const { cache } = setup();
    const open = cutWithEdits(cache, 'p::main::dir/open');
    const [inside, beside] = ['p::main::dir/sub/a', 'p::main::dir2/a'].map((n) => cutWithEdits(cache, n));
    cache.park(inside);
    cache.park(beside);
    cache.abandon('p::main::dir');
    cache.park(open);
    expect([inside.destroyed, open.destroyed, beside.destroyed]).toEqual([true, true, false]);
  });

  it('go on waiting when their file is opened again, and close with the page, edits or not', () => {
    const { cache } = setup();
    const a = cutWithEdits(cache, 'a');
    cache.park(a);
    const again = cache.open('a') as Fake;
    expect(again).not.toBe(a); // the pane would connect it without asking whether the file is the same
    expect(a.resumed).toBe(0);
    cache.park(again);
    expect(cache.open('a')).toBe(again);
    cache.closeParked(() => false, true);
    expect(a.destroyed).toBe(true);
  });

  it('close the ones a file listing no longer has', () => {
    const { cache, doc } = setup();
    visit(cache, ['p::main::a.tex', 'p::main::b.tex', 'p::draft::a.tex', 'p::main::c.tex']);
    cache.closeParked((name) => name.startsWith('p::main::') && name !== 'p::main::b.tex');
    expect(cache.parkedNames()).toEqual(['p::main::a.tex']);
    expect(doc('p::main::b.tex').destroyed).toBe(true);
    expect(doc('p::draft::a.tex').destroyed).toBe(true);
    expect(doc('p::main::c.tex').destroyed).toBe(false); // open: not the cache's to close
  });

  it('carry the spot a pane left through edits that arrive meanwhile', () => {
    const { cache, spots, doc } = setup();
    const a = cache.open('a') as Fake;
    spots.set('a', { anchor: 8, head: 13, top: 4, margin: -3 }); // "three" selected, "two" at the top
    visit(cache, ['b'], a);
    const remote = new Y.Doc();
    Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc('a').ytext.doc!));
    remote.getText('content').insert(0, 'zero ');
    remote.getText('content').delete(5 + 4, 4); // "two "
    Y.applyUpdate(doc('a').ytext.doc!, Y.encodeStateAsUpdate(remote));
    expect(doc('a').ytext.toString()).toBe('zero one three four five');
    expect(spots.get('a')).toEqual({ anchor: 9, head: 14, top: 9, margin: -3 });
  });
});

describe('sameFile', () => {
  const doc = (text = '', from?: Y.Doc) => {
    const d = new Y.Doc();
    if (from) Y.applyUpdate(d, Y.encodeStateAsUpdate(from));
    if (text) d.getText('content').insert(0, text);
    return d;
  };
  it('holds for a doc loaded from the server’s, edited on either side since', () => {
    const server = doc('one');
    const mine = doc('mine ', server);
    server.getText('content').delete(0, 1);
    expect(sameFile(server, mine)).toBe(true);
  });
  it('does not hold for a file made again under its name, with the same text or with none', () => {
    const mine = doc('mine ', doc('one'));
    expect(sameFile(doc('one'), mine)).toBe(false);
    expect(sameFile(doc(), mine)).toBe(false);
  });
  it('does not hold once the text these edits were made in is replaced, on the old history too', () => {
    const server = doc('A long first paragraph.');
    const mine = doc('mine ', server);
    server.getText('content').delete(1, 20);
    server.getText('content').insert(1, 'nother file');
    expect(sameFile(server, mine)).toBe(false);
  });
  it('holds for edits to an empty file that is still empty, not once someone else has filled it', () => {
    expect(sameFile(doc(), doc('mine', doc()))).toBe(true);
    expect(sameFile(doc('theirs'), doc('mine', doc()))).toBe(false);
  });
});

describe('a renamed file', () => {
  it('keeps its doc on screen, which connects under the new name and is parked under it', () => {
    const { cache, made, spots } = setup();
    const a = visit(cache, ['a']);
    spots.set('a', { anchor: 3, head: 3, top: 0, margin: 0 });
    cache.follow('a', 'b');
    expect([a.name, a.resumed, made.length]).toEqual(['b', 1, 1]);
    expect([cache.shown('a'), cache.shown('b')]).toEqual([undefined, a]);
    expect(spots.get('b')?.anchor).toBe(3);
    cache.park(a);
    expect([cache.shown('b'), cache.parkedNames()]).toEqual([undefined, ['b']]);
  });

  it('left with edits waits under the new name and is not connected unasked; without, it is closed', () => {
    const { cache, doc } = setup();
    visit(cache, ['a', 'c', 'open']);
    const [a, c] = [doc('a'), doc('c')];
    a.unsent = true;
    cache.follow('a', 'b');
    cache.follow('c', 'd');
    expect(cache.waiting().map((d) => d.name)).toEqual(['b']);
    expect([a.resumed, a.destroyed, c.destroyed]).toEqual([0, false, true]);
  });
});

describe('textChanges', () => {
  it('replays a Y.Text change on the text before it', () => {
    const ydoc = new Y.Doc();
    const ytext = ydoc.getText('content');
    ytext.insert(0, 'alpha\nbeta\ngamma\n');
    let before = Text.of(ytext.toString().split('\n'));
    const seen: string[] = [];
    ytext.observe((e) => {
      const after = textChanges(e.delta, ytext.length).apply(before);
      seen.push(after.toString());
      before = after;
    });
    ydoc.transact(() => {
      ytext.insert(17, 'delta\n');
      ytext.delete(6, 5);
      ytext.insert(0, '% head\n');
    });
    ytext.delete(0, ytext.length);
    expect(seen).toEqual(['% head\nalpha\ngamma\ndelta\n', '']);
  });
});
