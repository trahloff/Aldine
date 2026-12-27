import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BROKEN_AFTER_MS, WAITING_AFTER_MS, LiveClient, type LiveListener } from '../client';

class FakeSocket {
  readyState = 1;
  binaryType = '';
  sent: Array<Record<string, unknown>> = [];
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  send(m: string) { this.sent.push(JSON.parse(m)); }
  close() { this.readyState = 3; }
  say(m: object) { this.onmessage!({ data: JSON.stringify(m) }); }
  page(head: object) {
    const h = new TextEncoder().encode(JSON.stringify({ type: 'page', errors: 0, ...head }));
    const data = new Uint8Array(4 + h.length);
    new DataView(data.buffer).setUint32(0, h.length);
    data.set(h, 4);
    this.onmessage!({ data: data.buffer });
  }
}

let sockets: FakeSocket[];
let client: LiveClient;
let shown: string[];
const listener: LiveListener = {
  page: (f) => { shown.push(`page ${f.page} at ${f.rev}${f.errors ? ' broken' : ''}`); },
  settled: (s) => { shown.push(`settled ${s.pages}`); },
  connected: (rev) => { shown.push(`connected at ${rev}`); },
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 16));
  sockets = [];
  shown = [];
  client = new LiveClient('ws://x', () => { const s = new FakeSocket(); sockets.push(s); return s as never; });
  client.listen(listener);
  sockets[0].onopen!();
  sockets[0].say({ type: 'hello', rev: 10 });
  sockets[0].say({ type: 'state', state: 'ready' });
  shown = [];
});
afterEach(() => { client.close(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('pages with errors', () => {
  it('wait until nothing was typed for a while, and say what is wrong', () => {
    sockets[0].page({ rev: 11, page: 4, errors: 2, message: 'Undefined control sequence.' });
    vi.advanceTimersByTime(BROKEN_AFTER_MS - 50);
    client.typed(performance.now(), () => {});
    vi.advanceTimersByTime(BROKEN_AFTER_MS - 50);
    expect(shown).toEqual([]);
    expect(client.getStatus().error).toBeUndefined();
    vi.advanceTimersByTime(60);
    expect(shown).toEqual(['page 4 at 11 broken']);
    expect(client.getStatus().error).toBe('Undefined control sequence.');
    sockets[0].page({ rev: 12, page: 4 });
    expect(shown.at(-1)).toBe('page 4 at 12');
    expect(client.getStatus().error).toBeUndefined();
  });

  it('never show when the next letter mends them', () => {
    sockets[0].page({ rev: 11, page: 4, errors: 1 });
    vi.advanceTimersByTime(100);
    sockets[0].page({ rev: 12, page: 4 });
    vi.advanceTimersByTime(BROKEN_AFTER_MS * 2);
    expect(shown).toEqual(['page 4 at 12']);
  });

  it('are the typeset’s to report once it holds them', () => {
    sockets[0].page({ rev: 11, page: 4, errors: 1, message: 'Missing $ inserted.' });
    vi.advanceTimersByTime(BROKEN_AFTER_MS + 1);
    client.typeset(11);
    expect(client.getStatus().error).toBeUndefined();
  });
});

describe('what a keystroke took', () => {
  const frame = (rev: number, page = 1) => ({ rev, page, errors: 0, got: performance.now(), pdf: new Uint8Array() });
  const draw = () => client.swapped(frame(12) as never, { open: 1, draw: 2, swap: 3, at: performance.now() });

  it('counts from the last keystroke in the page, and names the oldest', () => {
    const t0 = performance.now();
    client.typed(t0, (n) => client.answered(n, 11));
    vi.advanceTimersByTime(20);
    client.typed(t0 + 20, (n) => client.answered(n, 12));
    client.typed(t0 + 20, (n) => client.answered(n, 13));
    vi.advanceTimersByTime(30);
    draw();
    vi.advanceTimersByTime(40);
    expect(client.samples).toHaveLength(1);
    expect(client.samples[0]).toMatchObject({ rev: 12, page: 1, ms: 62, parts: { wait: 30, open: 1, draw: 2, swap: 3, oldest: 82 } });
    expect(client.getStatus().ms).toBeCloseTo(62, 0);
  });

  it('forgets one that changed no page', () => {
    client.typed(performance.now(), (n) => client.answered(n, 11));
    sockets[0].say({ type: 'settled', rev: 11, pages: 3 });
    vi.advanceTimersByTime(5000);
    draw();
    vi.advanceTimersByTime(40);
    expect(client.samples).toHaveLength(0);
  });
});

describe('a page that takes long', () => {
  const type = (n0: number) => client.typed(performance.now(), (n) => client.answered(n, n0));

  it('is said to be on its way until it comes', () => {
    type(11);
    vi.advanceTimersByTime(WAITING_AFTER_MS - 10);
    expect(client.getStatus().waiting).toBeFalsy();
    vi.advanceTimersByTime(20);
    expect(client.getStatus().waiting).toBe(true);
    sockets[0].page({ rev: 11, page: 4 });
    expect(client.getStatus().waiting).toBe(false);
  });

  it('is not awaited when no page changed, or the live pages ended', () => {
    type(11);
    vi.advanceTimersByTime(WAITING_AFTER_MS + 10);
    sockets[0].say({ type: 'settled', rev: 11, pages: 3 });
    expect(client.getStatus().waiting).toBe(false);
    type(12);
    vi.advanceTimersByTime(WAITING_AFTER_MS + 10);
    sockets[0].say({ type: 'state', state: 'off', reason: 'x' });
    expect(client.getStatus().waiting).toBe(false);
  });
});

describe('the connection', () => {
  it('comes back, says again what is looked at, and hears of a server started again', () => {
    client.look([3, 4]);
    vi.advanceTimersByTime(100);
    expect(sockets[0].sent.at(-1)).toEqual({ type: 'look', pages: [3, 4] });
    sockets[0].onclose!({ code: 1006 });
    expect(client.getStatus().state).toBe('lost');
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    sockets[1].onopen!();
    expect(sockets[1].sent).toEqual([{ type: 'look', pages: [3, 4] }]);
    sockets[1].say({ type: 'hello', rev: 2 });
    expect(shown).toEqual(['connected at 2']);
  });

  it('stops where the project is not open to this person', () => {
    sockets[0].onclose!({ code: 4403 });
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(client.getStatus().state).toBe('off');
  });

  it('asks for a view once per pause, with the last one', () => {
    const before = sockets[0].sent.length;
    client.look([1, 1]);
    vi.advanceTimersByTime(100);
    for (let i = 2; i < 9; i++) client.look([i, i]);
    client.cursor('main.tex', 40);
    vi.advanceTimersByTime(100);
    const said = [{ type: 'look', pages: [1, 1] }, { type: 'look', pages: [8, 8], file: 'main.tex', at: 40 }];
    expect(sockets[0].sent.slice(before)).toEqual(said);
    client.cursor('main.tex', 41, true);
    vi.advanceTimersByTime(500);
    expect(sockets[0].sent.slice(before)).toEqual(said);
  });
});
