import http from 'node:http';
import https from 'node:https';
import type { IncomingMessage as Request } from 'node:http';
import type { WebSocket } from 'ws';
import { config } from './config.js';
import { branchDir, fileExists, readMeta } from './store.js';
import { textChange } from './live-change.js';
import { flushBranchDocs, mayWatch, onAccessMayEnd, onTextChange, openDocContent, textForDisk, textRev } from './collab.js';
import { compilerInfo, documentProblem, isBranchClosed, relProjectDir } from './compile.js';
import { ensureWorktree } from './gitops.js';
import { betweenRewrites } from './rewriting.js';

/**
 * Live pages: while someone types, the compiler typesets the page under the
 * edit and this passes it on to every browser that watches the document.
 * A stream to the compiler is held per document of a branch, for as long as
 * somebody watches. The usual typeset runs beside it and knows nothing of it,
 * so nothing here may fail one.
 */

/** A reload or a switch of file comes back within this, to a compiler session still warm. */
const GRACE_MS = Number(process.env.ALDINE_LIVE_GRACE_MS || '') || 15_000;
const RETRY_MS = Number(process.env.ALDINE_LIVE_RETRY_MS || '') || 1000;
const RETRY_MAX_MS = RETRY_MS * 30;
/** The compiler says something at least every 20 s. */
const SILENCE_MS = 60_000;
const LOOK_MS = 80;
/** Pages kept for whoever looks at them next. */
const PAGES_KEPT = 48;
const KEPT_BYTES = 32 * 1024 * 1024;
/** The compiler sends nothing larger; an answer that says it does is not read. */
const MAX_HEAD_BYTES = 64 * 1024;
const MAX_BODY_BYTES = 16 * 1024 * 1024;
/** A backlog past this skips pages for that browser until it has drained: each newer one replaces them anyway. */
const BACKLOG_BYTES = 4 * 1024 * 1024;
/** Two readers further apart than this are not one range of pages. */
const LOOK_SPAN = 12;

const TOO_LARGE = 'A page of this document is too large to draw as you type.';
const UNSUPPORTED = 'The typesetting service of this server does not draw pages as you type.';

/** idle: for guests, while nobody who may typeset has the document live. */
type State = { state: 'starting' | 'ready' | 'off' | 'unavailable' | 'lost' | 'idle'; reason?: string; pages?: number };
interface PageHeader { type: 'page'; rev: number; page: number; hash?: string; errors: number; message?: string; ms?: Record<string, number> }
interface Kept { frame: Buffer; page: number; id: number }
interface Watcher {
  ws: WebSocket;
  headers: Request['headers'];
  projectId: string;
  userId: string | null;
  /** May have the compiler work. A guest may not: they see what a stream of somebody else's brings, and neither start, hold nor steer one. */
  typesets: boolean;
  look: [number, number] | null;
  /** Which frame was last sent for each page. */
  sent: Map<number, number>;
}
interface Stream {
  key: string; projectId: string; branch: string; rootFile: string; engine: string;
  watchers: Set<Watcher>;
  state: State;
  settled: { rev: number; pages: number } | null;
  pages: Map<number, Kept>;
  keptBytes: number;
  request: http.ClientRequest | null;
  /** The compiler took the document: edits may follow. */
  open: boolean;
  tries: number;
  retry: NodeJS.Timeout | null;
  closing: NodeJS.Timeout | null;
  reopen: NodeJS.Timeout | null;
  silence: NodeJS.Timeout | null;
  /** Files with text the compiler has not been sent, and the revision that text is of. */
  due: Map<string, number>;
  /** The text of each file as the compiler last took it. */
  given: Map<string, Buffer>;
  sending: boolean;
  /** When each of the latest revisions was sent, for the time a page took. */
  sentAt: Map<number, number>;
  look: { pages?: [number, number]; cursor?: { file: string; offset: number } };
  lookTimer: NodeJS.Timeout | null;
  lookedAt: number;
  /** The revision the compiler gave the document up at. */
  offAt: number;
}

const streams = new Map<string, Stream>();
const watchers = new Set<Watcher>();
/** Guests on a document nobody has live, by the stream's key. */
const waiting = new Map<string, Set<Watcher>>();
let frames = 0;
export const liveStreams = (): number => streams.size;
export const liveKeptBytes = (): number => [...streams.values()].reduce((n, s) => n + s.keptBytes, 0);

const compiler = new URL(config.compilerUrl);
const lib = compiler.protocol === 'https:' ? https : http;
const agent = new lib.Agent({ keepAlive: true });
const post = (route: string, body: unknown, use?: http.Agent): http.ClientRequest => {
  const data = Buffer.from(JSON.stringify(body));
  const req = lib.request(`${config.compilerUrl}${route}`, { method: 'POST', agent: use, headers: { 'content-type': 'application/json', 'content-length': data.length } });
  req.setNoDelay(true);
  req.end(data);
  return req;
};
/** Whether the compiler took it. */
const tell = (route: string, body: unknown): Promise<boolean> => new Promise((resolve) => {
  const req = post(route, body, agent);
  req.setTimeout(10_000, () => req.destroy(new Error('timeout')));
  req.on('error', () => resolve(false));
  req.on('response', (res) => { res.resume(); res.on('end', () => resolve(res.statusCode === 200)); res.on('error', () => resolve(false)); });
});

class TooLarge extends Error {}
/** Splits a compiler answer into its frames: u32be length, JSON, u32be length, body. Throws before it holds one past the limits. */
export function frameReader(onFrame: (head: Record<string, unknown>, body: Buffer) => void): (chunk: Buffer) => void {
  let held: Buffer[] = [];
  let size = 0;
  let need = 4;
  return (chunk) => {
    held.push(chunk);
    size += chunk.length;
    if (size < need) return;
    let buf = held.length === 1 ? held[0] : Buffer.concat(held, size);
    for (;;) {
      if (buf.length < 4) { need = 4; break; }
      const headEnd = 4 + buf.readUInt32BE(0);
      if (headEnd - 4 > MAX_HEAD_BYTES) throw new TooLarge('frame header too large');
      if (buf.length < headEnd + 4) { need = headEnd + 4; break; }
      const end = headEnd + 4 + buf.readUInt32BE(headEnd);
      if (end - headEnd - 4 > MAX_BODY_BYTES) throw new TooLarge('frame body too large');
      if (buf.length < end) { need = end; break; }
      const head = JSON.parse(buf.toString('utf8', 4, headEnd)) as Record<string, unknown>;
      onFrame(head, buf.subarray(headEnd + 4, end));
      buf = buf.subarray(end);
    }
    held = buf.length ? [buf] : [];
    size = buf.length;
  };
}

/** A page for a browser: u32be length, JSON, PDF. */
export function pageFrame(head: object, pdf: Buffer): Buffer {
  const json = Buffer.from(JSON.stringify(head));
  const frame = Buffer.allocUnsafe(4 + json.length + pdf.length);
  frame.writeUInt32BE(json.length, 0);
  json.copy(frame, 4);
  pdf.copy(frame, 4 + json.length);
  return frame;
}

/** The pages to ask the compiler for: everybody's, unless they read far apart; then those of whoever moved last. */
export function pagesToAsk(latest: [number, number], all: Array<[number, number]>): [number, number] {
  const first = Math.min(latest[0], ...all.map((r) => r[0]));
  const last = Math.max(latest[1], ...all.map((r) => r[1]));
  return last - first < LOOK_SPAN ? [first, last] : latest;
}

const say = (w: Watcher, message: object) => { if (w.ws.readyState === w.ws.OPEN) w.ws.send(JSON.stringify(message)); };

function setState(s: Stream, state: State): void {
  s.state = state;
  for (const w of s.watchers) sayState(s, w);
}

/** Why there are no live pages is for those who could have them. */
const sayState = (s: Stream, w: Watcher) => say(w, { type: 'state', ...(w.typesets || s.state.state === 'starting' || s.state.state === 'ready' ? s.state : { state: 'idle' }) });

function forgetPages(s: Stream): void {
  s.pages.clear();
  s.keptBytes = 0;
  s.settled = null;
}

function keep(s: Stream, kept: Kept): void {
  const forget = (page: number) => { s.keptBytes -= s.pages.get(page)?.frame.length ?? 0; s.pages.delete(page); };
  forget(kept.page);
  s.pages.set(kept.page, kept);
  s.keptBytes += kept.frame.length;
  while (s.pages.size > PAGES_KEPT || s.keptBytes > KEPT_BYTES) forget(s.pages.keys().next().value!);
}

function sendPage(w: Watcher, kept: Kept): void {
  if (w.sent.get(kept.page) === kept.id || w.ws.readyState !== w.ws.OPEN || w.ws.bufferedAmount > BACKLOG_BYTES) return;
  if (w.look && (kept.page < w.look[0] || kept.page > w.look[1])) return;
  w.sent.set(kept.page, kept.id);
  w.ws.send(kept.frame, { binary: true });
}

const where = (s: Stream) => ({ projectDir: relProjectDir(s.projectId, s.branch), rootFile: s.rootFile });

function onFrame(s: Stream, head: Record<string, unknown>, body: Buffer): void {
  if (head.type === 'state') {
    const state = head.state as 'starting' | 'ready' | 'off';
    if (state === 'ready') s.tries = 0;
    if (state === 'off') { s.offAt = textRev(s.projectId, s.branch); forgetPages(s); }
    setState(s, { state, ...(typeof head.reason === 'string' ? { reason: head.reason } : {}), ...(typeof head.pages === 'number' ? { pages: head.pages } : {}) });
  } else if (head.type === 'page') {
    const h = head as unknown as PageHeader;
    const now = performance.now();
    const sent = s.sentAt.get(h.rev);
    // `at` is this server's clock: only a browser on the same machine can compare it with its own
    const kept: Kept = { page: h.page, id: ++frames, frame: pageFrame({ ...h, at: performance.timeOrigin + now, ...(sent !== undefined ? { waited: Math.round((now - sent) * 10) / 10 } : {}) }, body) };
    keep(s, kept);
    for (const w of s.watchers) sendPage(w, kept);
  } else if (head.type === 'settled') {
    s.settled = { rev: head.rev as number, pages: head.pages as number };
    for (const w of s.watchers) say(w, { type: 'settled', ...s.settled });
  }
}

function drop(s: Stream): void {
  const req = s.request;
  s.request = null;
  s.open = false;
  if (s.silence) clearTimeout(s.silence);
  s.silence = null;
  s.sentAt.clear();
  req?.destroy();
}

function end(s: Stream): void {
  for (const t of [s.retry, s.closing, s.reopen, s.lookTimer]) if (t) clearTimeout(t);
  s.retry = s.closing = s.reopen = s.lookTimer = null;
  drop(s);
  if (streams.get(s.key) === s) streams.delete(s.key);
}

function tryAgain(s: Stream): void {
  if (streams.get(s.key) !== s || s.retry) return;
  drop(s);
  setState(s, { state: 'lost' });
  s.retry = setTimeout(() => { s.retry = null; void start(s); }, Math.min(RETRY_MS * 2 ** s.tries++, RETRY_MAX_MS));
}

async function start(s: Stream): Promise<void> {
  if (streams.get(s.key) !== s) return;
  if (s.retry) { clearTimeout(s.retry); s.retry = null; }
  drop(s);
  let rev = 0;
  try {
    const info = await compilerInfo();
    if (!info.ok) { tryAgain(s); return; }
    if (!info.live?.available) {
      setState(s, { state: 'unavailable', reason: UNSUPPORTED });
      return;
    }
    await betweenRewrites(s.projectId, () => {
      flushBranchDocs(s.projectId, s.branch);
      rev = textRev(s.projectId, s.branch);
      s.due.clear();
      s.given.clear();
      forgetPages(s);
    });
  } catch { tryAgain(s); return; }
  if (streams.get(s.key) !== s || s.request) return;
  const req = post('/live/open', { ...where(s), engine: s.engine, rev, ...(s.look.pages ? { look: { pages: s.look.pages } } : {}) });
  s.request = req;
  const mine = () => s.request === req;
  const lost = () => { if (mine()) tryAgain(s); };
  const heard = () => {
    if (s.silence) clearTimeout(s.silence);
    s.silence = setTimeout(lost, SILENCE_MS);
  };
  req.on('error', lost);
  req.on('response', (res) => {
    if (!mine()) { res.destroy(); return; }
    if (res.statusCode !== 200) {
      let text = '';
      res.on('data', (d) => { if (text.length < 4000) text += d; });
      res.on('close', () => {
        if (!mine()) return;
        // Its own refusals are 400s that say why; anything else is no answer of the compiler's.
        let reason = '';
        if (res.statusCode === 400) try { reason = String((JSON.parse(text) as { error?: unknown }).error ?? ''); } catch { /* not its JSON */ }
        if (!reason) { tryAgain(s); return; }
        drop(s);
        s.offAt = rev;
        setState(s, { state: 'off', reason });
      });
      return;
    }
    s.open = true;
    heard();
    const read = frameReader((head, body) => onFrame(s, head, body));
    res.on('data', (chunk: Buffer) => {
      if (!mine()) return;
      heard();
      try { read(chunk); } catch (err) {
        console.error(`[live] unreadable answer from the compiler: ${(err as Error).message}`);
        if (!(err instanceof TooLarge)) { lost(); return; }
        // Asked again, it would send the same.
        drop(s);
        s.offAt = textRev(s.projectId, s.branch);
        setState(s, { state: 'off', reason: TOO_LARGE });
      }
    });
    res.on('error', lost);
    res.on('close', () => { if (mine()) { if (s.state.state === 'off') drop(s); else tryAgain(s); } });
    void pump(s);
    forwardLook(s);
  });
}

/** One edit is under way at a time; what was typed meanwhile goes as the newest text. */
async function pump(s: Stream): Promise<void> {
  if (s.sending) return;
  s.sending = true;
  try {
    while (s.open && s.due.size) {
      const [file, rev] = [...s.due].reduce((a, b) => (b[1] < a[1] ? b : a));
      s.due.delete(file);
      const text = textForDisk(s.projectId, s.branch, file);
      if (text === null) { reopenSoon(s); continue; }
      const req = s.request;
      s.sentAt.set(rev, performance.now());
      if (s.sentAt.size > 64) s.sentAt.delete(s.sentAt.keys().next().value!);
      const now = Buffer.from(text);
      const took = await tell('/live/edit', { ...where(s), rev, file, ...textChange(s.given.get(file), now) });
      if (s.request !== req) continue;
      if (!took) { tryAgain(s); return; }
      s.given.set(file, now);
    }
  } finally { s.sending = false; }
}

/** Files changed that an edit cannot carry (a pull, an image, a file that went): the compiler reads them all again. */
function reopenSoon(s: Stream): void {
  if (s.reopen || (s.state.state === 'unavailable')) return;
  s.reopen = setTimeout(() => { s.reopen = null; void start(s); }, 500);
}

onTextChange(({ projectId, branch, paths, rev }) => {
  for (const s of streams.values()) {
    if (s.projectId !== projectId || s.branch !== branch) continue;
    if (!paths) { reopenSoon(s); continue; }
    for (const p of paths) s.due.set(p, rev);
    // The caller of a closed file's change may still be about to write it.
    if (paths.every((p) => openDocContent(projectId, branch, p) !== null)) void pump(s);
    else setTimeout(() => void pump(s), 50);
  }
});

function forwardLook(s: Stream): void {
  if (s.lookTimer || !s.open) return;
  s.lookTimer = setTimeout(() => {
    s.lookTimer = null;
    s.lookedAt = Date.now();
    if (!s.open) return;
    const { pages, cursor } = s.look;
    let at: { file?: string; at?: number } = {};
    if (cursor) {
      // An offset into the text as the browser has it, in UTF-16 units and with LF line endings.
      const before = openDocContent(s.projectId, s.branch, cursor.file)?.slice(0, cursor.offset);
      if (before !== undefined) at = { file: cursor.file, at: Buffer.byteLength(before) };
    }
    if (pages || at.file) void tell('/live/look', { ...where(s), ...(pages ? { pages } : {}), ...at });
  }, Math.max(0, s.lookedAt + LOOK_MS - Date.now()));
}

const pageNo = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v < 1e6;

function onMessage(s: Stream | null, w: Watcher, raw: string): void {
  let m: { type?: unknown; pages?: unknown; file?: unknown; at?: unknown } | null;
  try { m = JSON.parse(raw); } catch { return; }
  if (m?.type !== 'look') return;
  if (Array.isArray(m.pages) && pageNo(m.pages[0]) && pageNo(m.pages[1]) && m.pages[0] <= m.pages[1]) {
    w.look = [m.pages[0], Math.min(m.pages[1], m.pages[0] + 2 * LOOK_SPAN)];
    if (s && w.typesets) s.look.pages = pagesToAsk(w.look, [...s.watchers].flatMap((o) => (o.look && o.typesets ? [o.look] : [])));
    if (s) for (const kept of s.pages.values()) sendPage(w, kept);
  }
  if (!s || !w.typesets) return;
  if (typeof m.file === 'string' && typeof m.at === 'number' && m.at >= 0) s.look.cursor = { file: m.file, offset: m.at };
  forwardLook(s);
}

function wait(key: string, w: Watcher): void {
  (waiting.get(key) ?? waiting.set(key, new Set()).get(key)!).add(w);
  w.sent.clear();
  say(w, { type: 'state', state: 'idle' });
}

function leave(key: string, w: Watcher): void {
  const guests = waiting.get(key);
  if (guests?.delete(w) && !guests.size) waiting.delete(key);
  const s = streams.get(key);
  if (!s?.watchers.delete(w) || s.closing || [...s.watchers].some((o) => o.typesets)) return;
  s.closing = setTimeout(() => {
    end(s);
    for (const guest of s.watchers) wait(key, guest);
  }, GRACE_MS);
}

function join(s: Stream, w: Watcher): void {
  s.watchers.add(w);
  if (s.closing && w.typesets) { clearTimeout(s.closing); s.closing = null; }
  say(w, { type: 'hello', rev: textRev(s.projectId, s.branch) });
  sayState(s, w);
  if (s.settled) say(w, { type: 'settled', ...s.settled });
  if (w.look) for (const kept of s.pages.values()) sendPage(w, kept);
}

/** A browser asks to watch `?project=&branch=&document=`; closes with 4403 when it may not. */
export async function watchLive(ws: WebSocket, request: Request): Promise<void> {
  const q = new URL(request.url ?? '', 'http://aldine').searchParams;
  const projectId = q.get('project') ?? '';
  const branch = q.get('branch') || 'main';
  const document = q.get('document');
  const early: string[] = [];
  let key: string | null = null;
  const w: Watcher = { ws, headers: request.headers, projectId, userId: null, typesets: false, look: null, sent: new Map() };
  ws.on('message', (data, binary) => {
    if (binary) return;
    if (key) onMessage(streams.get(key) ?? null, w, String(data));
    else if (early.length < 8) early.push(String(data));
  });
  ws.on('error', () => { /* 'close' follows */ });
  ws.on('close', () => { watchers.delete(w); if (key) leave(key, w); });
  try { Object.assign(w, await mayWatch(request.headers, projectId)); } catch { ws.close(4403, 'Forbidden'); return; }
  watchers.add(w);
  const off = (reason: string) => { say(w, { type: 'state', state: 'off', reason }); };
  const keyOf = (rootFile: string) => `${projectId}::${branch}::${rootFile}`;
  try {
    if (!w.typesets) {
      const rootFile = document ?? (await readMeta(projectId)).rootFile;
      if (ws.readyState !== ws.OPEN || !rootFile) return;
      key = keyOf(rootFile);
      const s = streams.get(key);
      if (s) join(s, w); else wait(key, w);
      for (const m of early.splice(0)) onMessage(s ?? null, w, m);
      return;
    }
    if (isBranchClosed(projectId, branch)) return off('This branch is being deleted.');
    await ensureWorktree(projectId, branch);
    const meta = await readMeta(projectId);
    const problem = document ? await documentProblem(projectId, branch, document) : null;
    if (problem) return off(problem);
    const rootFile = document ?? meta.rootFile;
    if (!rootFile || !fileExists(projectId, branch, rootFile)) return off('This project has no main document to typeset.');
    if (ws.readyState !== ws.OPEN) return;
    key = keyOf(rootFile);
    let s = streams.get(key);
    if (s && s.engine === meta.engine) join(s, w);
    else {
      const before = s;
      s = {
        key, projectId, branch, rootFile, engine: meta.engine, watchers: new Set(), state: { state: 'starting' }, settled: null, pages: new Map(), keptBytes: 0, request: null, open: false,
        tries: 0, retry: null, closing: null, reopen: null, silence: null, due: new Map(), given: new Map(), sending: false, sentAt: new Map(), look: {}, lookTimer: null, lookedAt: 0, offAt: 0,
      };
      // The compiler has one session per document: another engine's readers come along.
      if (before) { end(before); for (const o of before.watchers) o.ws.close(4205, 'Reset Connection'); }
      streams.set(key, s);
      join(s, w);
      const guests = waiting.get(key);
      waiting.delete(key);
      for (const guest of guests ?? []) join(s, guest);
      void start(s);
    }
    for (const m of early.splice(0)) onMessage(s, w, m);
  } catch (err) {
    off((err as Error).message);
  }
}

onAccessMayEnd(() => {
  for (const w of watchers) {
    mayWatch(w.headers, w.projectId).then((now) => { if (now.userId !== w.userId || now.typesets !== w.typesets) w.ws.close(4205, 'Reset Connection'); }, () => w.ws.close(4403, 'Forbidden'));
  }
});

/** Before a branch's folder goes, or all of a project's: the compiler must not hold on to it. */
export function endLive(projectId: string, branch?: string): void {
  for (const s of [...streams.values()]) {
    if (s.projectId !== projectId || (branch !== undefined && s.branch !== branch)) continue;
    end(s);
    for (const w of s.watchers) w.ws.close(4205, 'Reset Connection');
  }
}

/** A typeset ended: a document the compiler had given up may be whole again. */
export function liveAfterTypeset(projectId: string, branch: string): void {
  for (const s of streams.values()) {
    if (s.projectId === projectId && s.branch === branch && s.state.state === 'off' && !s.request && textRev(projectId, branch) !== s.offAt) void start(s);
  }
}
