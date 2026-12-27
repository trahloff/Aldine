/**
 * Live pages: the page being edited, as a PDF of its own, a few hundredths
 * of a second after the edit, however long the document is (docs/LIVE_PAGES.md).
 *
 * This is the part inside the compiler service. A document decides what its
 * PDF and its files look like, and reading them takes time and memory, so
 * each live document has a helper process (livedoc.js) that does it: one
 * that hangs or grows too large ends alone, and no typeset waits for it.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fork } = require('child_process');
const sandbox = require('./sandbox');

const LIB = process.env.LIVE_PAGES_LIB || path.join(__dirname, 'live.so');
const SWITCH = (process.env.LIVE_PAGES || 'on').trim().toLowerCase();
/** What a document may be typeset with to be live; livedoc.js knows how. */
const ENGINES = ['pdflatex', 'lualatex', 'xelatex'];
/** Documents that may be live at once; the least recently edited one ends first. */
const MAX_SESSIONS = Math.max(1, Number(process.env.LIVE_SESSIONS) || 2);
/** A LuaLaTeX document holds three times the memory of another (livedoc.js), so it takes two places. */
const weight = (engine) => (engine === 'lualatex' ? 2 : 1);
/** A helper that has not answered for this long is ended. */
const ANSWER_MS = 10_000;
const HELPER_HEAP_MB = 192;

let checked = null;
/** Whether documents can go live here: { available, error? }. */
function status() {
  if (checked) return checked;
  if (SWITCH === 'off' || SWITCH === '0') checked = { available: false, error: 'switched off (LIVE_PAGES=off)' };
  else if (process.platform !== 'linux') checked = { available: false, error: 'needs Linux' };
  else if (!fs.existsSync(LIB)) checked = { available: false, error: 'this compiler was built without live pages' };
  else {
    const s = sandbox.status();
    checked = s.mode === 'require' && !s.available ? { available: false, error: 'typesets cannot be confined here (COMPILE_SANDBOX=require)' } : { available: true };
  }
  return checked;
}

/** Where a frame ends in the helper's stream, so that a last word can follow a whole one. */
class Frames {
  constructor() { this.left = 0; this.size = []; this.body = false; }

  take(b) {
    for (let i = 0; i < b.length;) {
      if (this.left) { const n = Math.min(this.left, b.length - i); this.left -= n; i += n; continue; }
      this.size.push(b[i++]);
      if (this.size.length === 4) { this.left = Buffer.from(this.size).readUInt32BE(0); this.size = []; this.body = !this.body; }
    }
  }

  get whole() { return !this.left && !this.size.length && !this.body; }
}

const sessions = new Map();

class Session {
  constructor({ absDir, rootFile, engine, rev, look }, res) {
    this.key = `${absDir}\0${rootFile}`;
    this.res = res;
    this.weight = weight(engine);
    this.used = Date.now();
    this.ended = false;
    this.engines = new Set(); // process groups of the engines
    this.last = null;
    this.taken = null; // called when the helper has the edit it was sent
    this.said = false;
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-'));
    const child = fork(path.join(__dirname, 'livedoc.js'), [], {
      execArgv: [`--max-old-space-size=${HELPER_HEAP_MB}`, '--v8-pool-size=1'],
      env: { ...process.env, UV_THREADPOOL_SIZE: '1', LIVE_PAGES_LIB: LIB },
      serialization: 'advanced', stdio: ['ignore', 'inherit', 'inherit', 'ipc', 'pipe'],
    });
    this.child = child;
    try { fs.writeFileSync(`/proc/${child.pid}/oom_score_adj`, '600'); } catch { /* not everywhere */ }
    const frames = new Frames();
    const out = child.stdio[4];
    out.on('data', (b) => {
      if (this.res.destroyed) return;
      frames.take(b);
      if (!this.res.write(b)) { out.pause(); this.res.once('drain', () => out.resume()); }
    });
    out.on('error', () => {});
    child.on('message', (m) => {
      if (m.group) {
        this.engines.add(m.group);
        if (this.ended) this.kill();
      } else if (m.took !== undefined) { this.taken?.(m.took); this.taken = null; }
      else if (m.said) this.said = true;
      else if (m.gone) this.engines.delete(m.gone);
      else if (m.alive) this.asked = 0;
    });
    child.on('error', () => this.close());
    child.on('close', () => {
      if (!this.ended && !this.said && !this.res.destroyed && frames.whole && !this.res.writableEnded) {
        const h = Buffer.from(JSON.stringify({ type: 'state', state: 'off', reason: this.last ?? 'Live pages stopped for this document.' }));
        const b = Buffer.alloc(8 + h.length);
        b.writeUInt32BE(h.length, 0);
        h.copy(b, 4);
        this.res.write(b);
      }
      this.close();
    });
    this.asked = 0;
    this.watch = setInterval(() => {
      if (this.asked && Date.now() - this.asked > ANSWER_MS) { this.last = 'This document is too heavy for live pages.'; child.kill('SIGKILL'); return; }
      if (!this.asked) { this.asked = Date.now(); this.tell({ ask: 1 }); }
    }, 1000);
    this.tell({ open: { absDir, rootFile, engine, rev, look, dir: this.dir, sandbox: sandbox.decided() } });
  }

  tell(m) { if (this.child.connected) this.child.send(m, () => {}); }

  /**
   * `edit`: { rev, file, text }, or { rev, file, was, from, to, put }: bytes `from` to `to` of the `was` bytes the helper has give way to `put`.
   * One is under way at a time: a helper that hangs must not fill this service. True once the helper has it.
   */
  edit(edit) {
    this.used = Date.now();
    return new Promise((resolve) => {
      if (this.taken || this.ended) { resolve(false); return; }
      this.taken = resolve;
      this.tell({ edit });
    });
  }

  looks(look) { this.tell({ look }); }
  /** A full typeset has finished. */
  compiled() { this.tell({ compiled: 1 }); }

  /** `reason`: told to the reader first. */
  end(reason) {
    if (this.ended) return;
    if (reason && this.child.connected) { this.last = reason; if (sessions.get(this.key) === this) sessions.delete(this.key); this.child.kill('SIGKILL'); return; }
    this.close();
  }

  /** Its engines would end by themselves only at the next page they finish. */
  kill() {
    for (const g of this.engines) { try { process.kill(-g, 'SIGKILL'); } catch { /* gone */ } }
    this.engines.clear();
  }

  close() {
    if (this.ended) return;
    this.ended = true;
    this.taken?.(false);
    this.taken = null;
    clearInterval(this.watch);
    if (sessions.get(this.key) === this) sessions.delete(this.key);
    this.child.kill('SIGKILL');
    this.kill();
    fs.rm(this.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }, () => {});
    this.res.end();
  }
}

function open(opts, res) {
  const s = status();
  if (!s.available) throw new Error(`Live pages are not available: ${s.error}`);
  sessions.get(`${opts.absDir}\0${opts.rootFile}`)?.end('Opened again elsewhere.');
  const taken = () => [...sessions.values()].reduce((n, s) => n + s.weight, 0);
  while (sessions.size && taken() + weight(opts.engine) > MAX_SESSIONS) [...sessions.values()].reduce((a, b) => (b.used < a.used ? b : a)).end('Other documents are being edited live on this server.');
  const session = new Session(opts, res);
  sessions.set(session.key, session);
  res.on('close', () => session.end());
  return session;
}

const find = (absDir, rootFile) => sessions.get(`${absDir}\0${rootFile}`) ?? null;
function endAll() { for (const s of [...sessions.values()]) s.close(); }

module.exports = { ENGINES, status, open, find, endAll };
