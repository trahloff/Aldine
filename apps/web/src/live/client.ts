import { parseFrame, type LiveFrame, type Settled } from './pages';

/** Someone halfway through a command makes errors with every letter: the last
 *  good page stays until nothing came for this long. */
export const BROKEN_AFTER_MS = 700;
/** A page that takes longer than this is said to be on its way. */
export const WAITING_AFTER_MS = 1000;
const LOOK_MS = 100;
const SAMPLES_KEPT = 200;
const MARKS_KEPT = 200;
const RETRY_MS = 1000;
const RETRY_MAX_MS = 30_000;
/** The server's word for a socket that has no right to the project (live.ts). */
const FORBIDDEN = 4403;

export interface LiveStatus {
  /** unavailable: this server's compiler has no live pages. off: this document cannot have them. lost: trying again.
   *  idle: a guest waits for somebody to have the document live. */
  state: 'connecting' | 'starting' | 'ready' | 'off' | 'unavailable' | 'lost' | 'idle';
  reason?: string;
  /** What the last keystroke took until its page was painted. */
  ms?: number;
  /** The last keystroke's page is still being typeset. */
  waiting?: boolean;
  /** The first error on a page shown with errors. */
  error?: string;
}

/** What drawing a page took, in ms, and when its pixels were swapped in (performance.now()). */
export interface DrawParts { open: number; draw: number; swap: number; at: number }

/** One keystroke: `ms` until two frames had passed since its page was swapped in. */
export interface LiveSample {
  rev: number;
  page: number;
  ms: number;
  parts: {
    /** Keystroke to the page's arrival; in it the compiler's own time and the server's wait for it. */
    wait: number; compiler?: number; server?: number;
    /** The app server passing it on to its arrival here; right only when both have the same clock. */
    hop?: number;
    open: number; draw: number; swap: number;
    /** Swap to the end of the first frame that shows it, and to the second. */
    frame: number; frames: number;
    /** The oldest keystroke this page was the first to show, when several went in together. */
    oldest?: number;
  };
}

export interface LiveListener {
  page(frame: LiveFrame): void;
  settled(s: Settled): void;
  /** The server is at revision `rev`: less than before when it was started again. */
  connected(rev: number): void;
}

type Socket = Pick<WebSocket, 'send' | 'close' | 'readyState'> & {
  binaryType: string;
  onopen: unknown; onclose: unknown; onmessage: unknown;
};

const round = (x: number) => Math.round(x * 10) / 10;

/** The browser's end of the live pages of one document (apps/server/src/live.ts). */
export class LiveClient {
  readonly samples: LiveSample[] = [];
  private status: LiveStatus = { state: 'connecting' };
  private statusListeners = new Set<() => void>();
  private listeners = new Set<LiveListener>();
  private socket: Socket | null = null;
  private closed = false;
  private tries = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private wanted: { pages?: [number, number]; file?: string; at?: number } = {};
  private lookTimer: ReturnType<typeof setTimeout> | null = null;
  private lookedAt = -Infinity;
  /** Keystrokes no painted page holds yet; `rev` once the server said it. */
  private marks: Array<{ n: number; at: number; rev?: number }> = [];
  private marked = 0;
  private newest = 0;
  /** Pages with errors that wait for a pause, and those on screen. */
  private held = new Map<number, LiveFrame>();
  private broken = new Map<number, LiveFrame>();
  private quiet: ReturnType<typeof setTimeout> | null = null;
  private late: ReturnType<typeof setTimeout> | null = null;

  constructor(private url: string, private open: (url: string) => Socket = (u) => new WebSocket(u) as unknown as Socket) {
    this.connect();
  }

  getStatus = (): LiveStatus => this.status;
  subscribe = (cb: () => void): (() => void) => {
    this.statusListeners.add(cb);
    return () => { this.statusListeners.delete(cb); };
  };
  private say(next: Partial<LiveStatus>): void {
    this.status = { ...this.status, ...next };
    for (const cb of this.statusListeners) cb();
  }

  listen(l: LiveListener): () => void {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  }

  private connect(): void {
    const ws = this.open(this.url);
    this.socket = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => { this.lookedAt = -Infinity; this.sendLook(); };
    ws.onmessage = (e: { data: unknown }) => { if (this.socket === ws) this.take(e.data); };
    ws.onclose = (e: { code: number }) => {
      if (this.socket !== ws || this.closed) return;
      this.socket = null;
      if (e.code === FORBIDDEN) { this.say({ state: 'off', reason: 'This project is not open to you any more.' }); return; }
      this.say({ state: 'lost', reason: undefined });
      this.retry = setTimeout(() => { this.retry = null; this.connect(); }, Math.min(RETRY_MS * 2 ** this.tries++, RETRY_MAX_MS));
    };
  }

  private take(data: unknown): void {
    if (typeof data !== 'string') { this.arrive(parseFrame(data as ArrayBuffer, performance.now())); return; }
    const m = JSON.parse(data) as { type: string; rev: number; pages: number; state: LiveStatus['state']; reason?: string };
    if (m.type === 'hello') {
      this.tries = 0;
      if (m.rev < this.newest) {
        this.newest = m.rev;
        this.marks = [];
        this.sayWaiting();
      }
      for (const l of this.listeners) l.connected(m.rev);
    } else if (m.type === 'state') {
      this.say({ state: m.state, reason: m.reason });
      if (m.state !== 'ready') { this.marks = []; this.sayWaiting(); }
    } else if (m.type === 'settled') {
      // An edit that changed no page (a comment) has nothing to wait for.
      this.marks = this.marks.filter((k) => k.rev === undefined || k.rev > m.rev || k.rev <= this.newest);
      this.sayWaiting();
      for (const l of this.listeners) l.settled({ rev: m.rev, pages: m.pages });
    }
  }

  private arrive(f: LiveFrame): void {
    this.newest = Math.max(this.newest, f.rev);
    this.sayWaiting();
    if (f.errors > 0) {
      this.held.set(f.page, f);
      this.waitForQuiet();
      return;
    }
    this.held.delete(f.page);
    if (this.broken.delete(f.page)) this.sayError();
    this.show(f);
  }

  private show(f: LiveFrame): void { for (const l of this.listeners) l.page(f); }
  private sayError(): void {
    const first = this.broken.values().next().value;
    this.say({ error: first && (first.message || 'This page has an error') });
  }

  private waitForQuiet(): void {
    if (this.quiet) clearTimeout(this.quiet);
    this.quiet = this.held.size ? setTimeout(() => {
      this.quiet = null;
      const due = [...this.held.values()];
      this.held.clear();
      for (const f of due) {
        this.marks = this.marks.filter((k) => k.rev === undefined || k.rev > f.rev);
        this.broken.set(f.page, f);
        this.show(f);
      }
      this.sayError();
    }, BROKEN_AFTER_MS) : null;
  }

  private sayWaiting(): void {
    if (this.late) { clearTimeout(this.late); this.late = null; }
    const due = this.marks.find((k) => k.rev !== undefined && k.rev > this.newest);
    const left = due ? due.at + WAITING_AFTER_MS - performance.now() : 0;
    if (due && left > 0) this.late = setTimeout(() => { this.late = null; this.sayWaiting(); }, left);
    const waiting = !!due && left <= 0;
    if (waiting !== !!this.status.waiting) this.say({ waiting });
  }

  /** A typeset up to `rev` is on screen: its own problems list speaks for those pages now. */
  typeset(rev: number): void {
    for (const pages of [this.held, this.broken]) for (const [n, f] of pages) if (f.rev <= rev) pages.delete(n);
    if (this.status.error && !this.broken.size) this.sayError();
  }

  /** The pages on screen, 1-based, first and last. */
  look(pages: [number, number]): void {
    const was = this.wanted.pages;
    if (was && was[0] === pages[0] && was[1] === pages[1]) return;
    this.wanted.pages = pages;
    this.lookSoon();
  }
  /** The caret, as an offset in the file's text: told ahead of the first key,
   *  that key's page comes as fast as the next ones'. `byTyping`: the edit
   *  itself says where it is. */
  cursor(file: string, at: number, byTyping = false): void {
    if (this.wanted.file === file && this.wanted.at === at) return;
    this.wanted.file = file;
    this.wanted.at = at;
    if (!byTyping) this.lookSoon();
  }
  private lookSoon(): void {
    if (this.lookTimer) return;
    this.lookTimer = setTimeout(() => { this.lookTimer = null; this.sendLook(); }, Math.max(0, this.lookedAt + LOOK_MS - performance.now()));
  }
  private sendLook(): void {
    if (this.socket?.readyState !== 1 || (!this.wanted.pages && this.wanted.file === undefined)) return;
    this.lookedAt = performance.now();
    this.socket.send(JSON.stringify({ type: 'look', ...this.wanted }));
  }

  /** A keystroke changed the text at `at` (performance.now()); `ask` asks the server, behind that edit, which revision it became. */
  typed(at: number, ask: (n: number) => void): void {
    if (this.held.size) this.waitForQuiet();
    if (this.status.state !== 'ready') return;
    const n = ++this.marked;
    this.marks.push({ n, at });
    if (this.marks.length > MARKS_KEPT) this.marks.shift();
    performance.mark('aldine-live-key', { startTime: at, detail: { n } });
    ask(n);
  }
  answered(n: number, rev: number): void {
    const mark = this.marks.find((k) => k.n === n);
    if (!mark) return;
    mark.rev = rev;
    this.sayWaiting();
  }

  /** `f` was swapped into the page on screen. */
  swapped(f: LiveFrame, d: DrawParts): void {
    const shown = this.marks.filter((k) => k.rev !== undefined && k.rev <= f.rev);
    if (!shown.length || document.hidden) return;
    this.marks = this.marks.filter((k) => !shown.includes(k));
    const key = shown[shown.length - 1].at;
    let frame = 0;
    requestAnimationFrame(() => {
      // A task posted from a frame's callback runs once that frame has been drawn.
      const after = new MessageChannel();
      after.port1.onmessage = () => { frame = performance.now(); after.port1.close(); };
      after.port2.postMessage(null);
      requestAnimationFrame(() => {
        const end = performance.now();
        performance.measure('aldine-live', { start: key, end, detail: { rev: f.rev, page: f.page } });
        const hop = f.at === undefined ? undefined : performance.timeOrigin + f.got - f.at;
        this.samples.push({
          rev: f.rev, page: f.page, ms: round(end - key),
          parts: {
            wait: round(f.got - key), compiler: f.ms?.page, server: f.waited, hop: hop === undefined ? undefined : round(hop),
            open: round(d.open), draw: round(d.draw), swap: round(d.swap), frame: round((frame || end) - d.at), frames: round(end - d.at),
            ...(shown.length > 1 ? { oldest: round(end - shown[0].at) } : {}),
          },
        });
        if (this.samples.length > SAMPLES_KEPT) {
          this.samples.shift();
          performance.clearMarks('aldine-live-key');
          performance.clearMeasures('aldine-live');
        }
        this.say({ ms: end - key });
      });
    });
  }

  close(): void {
    this.closed = true;
    for (const t of [this.retry, this.lookTimer, this.quiet, this.late]) if (t) clearTimeout(t);
    this.socket?.close();
    this.socket = null;
    this.listeners.clear();
  }
}
