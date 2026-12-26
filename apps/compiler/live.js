/**
 * Live pages: the page being edited, as a PDF of its own, a few hundredths
 * of a second after the edit, however long the document is.
 *
 * The engine is the ordinary pdfTeX with live.c loaded into it, which leaves
 * sleeping copies of itself behind while it typesets. An edit wakes the last
 * copy that has not read the changed line yet, so only the text from there to
 * the end of the page is typeset again. Everything after that page follows
 * when typing pauses.
 *
 * It is one engine pass on the reference files of the last full typeset, so
 * a new label shows after the next full one. The files a full typeset writes
 * are never touched: a session works in a folder of its own and only reads
 * the project.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const sandbox = require('./sandbox');
const { Part, Fonts, single } = require('./livepdf');

const LIB = process.env.LIVE_PAGES_LIB || path.join(__dirname, 'live.so');
const SWITCH = (process.env.LIVE_PAGES || 'on').trim().toLowerCase();
/** Documents that may be live at once; the least recently edited one ends first. */
const MAX_SESSIONS = Math.max(1, Number(process.env.LIVE_SESSIONS) || 2);
/** Sleeping copies per document. Each is a process: the container has 256 for everything (docker-compose.yml). */
const MAX_COPIES = Math.max(8, Number(process.env.LIVE_COPIES) || 40);
/** Milliseconds of typesetting between two copies in a first pass. */
const EVERY_MS = 60;
/** Private memory the copies of one document may hold, in MB. The container's 2 GB are for the full typesets first. */
const MAX_MB = Math.max(64, Number(process.env.LIVE_MEMORY_MB) || 350);
/** The rest of the document is typeset once nobody has typed for this long. */
const REST_AFTER_MS = 350;
/** A newer edit waits this long at most for the page of the one before, or on a page that is slow to make a little longer than its last time. */
const PAGE_WAIT_MS = 200;
const PAGE_WAIT_MAX_MS = 1500;
/** How far after an edit the pages on screen are still made at once. */
const AHEAD_PAGES = 60;
const PASS_LIMIT_MS = 180_000;
const OUT_SUBDIR = '.aldine-out';
/** What the engine reads back from its last run; anything larger is no reference file. */
const AUX_MAX = 32 * 1024 * 1024;

let checked = null;
/** Whether documents can go live here: { available, error? }. */
function status() {
  if (checked) return checked;
  if (SWITCH === 'off' || SWITCH === '0') checked = { available: false, error: 'switched off (LIVE_PAGES=off)' };
  else if (process.platform !== 'linux') checked = { available: false, error: 'needs Linux' };
  else if (!fs.existsSync(LIB)) checked = { available: false, error: 'this compiler was built without live pages' };
  else checked = { available: true };
  return checked;
}

/** One file name for a relative path; live.c makes the same one. */
function flat(p) {
  const b = Buffer.from(p);
  if (b.length <= 200) return p.replaceAll('/', '\\');
  let h = 14695981039346656037n;
  for (const c of b) h = ((h ^ BigInt(c)) * 1099511628211n) & 0xffffffffffffffffn;
  return `\\${h.toString(16).padStart(16, '0')}`;
}
const hashOf = (b) => crypto.createHash('sha1').update(b).digest('hex');

/** The files of the output folder the next pass reads, by name relative to it. */
function auxFiles(outAbs, base) {
  const out = [];
  const walk = (rel) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(outAbs, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const at = path.join(rel, e.name);
      if (e.name.startsWith('.') || (rel === '' && e.name === 'fmt')) continue;
      if (e.isDirectory()) { walk(at); continue; }
      if (!e.isFile() || at === `${base}.pdf` || /\.(log|fls|fdb_latexmk|synctex\.gz|synctex\(busy\)|blg|ilg|glg)$/.test(e.name)) continue;
      if (fs.statSync(path.join(outAbs, at)).size <= AUX_MAX) out.push(at);
    }
  };
  walk('');
  return out;
}

/** One process tree typesetting one state of the document's reference files. */
class Engine {
  constructor(session) {
    this.s = session;
    this.chain = []; // sleeping copies along the current text, oldest first
    this.runs = new Map();
    this.cur = null;
    this.ended = false;
    this.fonts = new Fonts();
    this.tail = null; // the last run that reached the end
    this.known = new Set(); // its error messages
    this.broken = new Map(); // page -> { errors, message } of the edits since
    this.files = null; // what it read
    this.seq = 0;
    this.busy = false;
    this.next = null;
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-'));
    fs.chmodSync(this.dir, 0o700);
    this.out = path.join(this.dir, 'out');
    for (const d of ['out', 'text', 'r.0', 'tmp', 'home']) fs.mkdirSync(path.join(this.dir, d));
    this.aux = new Map();
    for (const f of auxFiles(session.outAbs, session.base)) {
      const b = fs.readFileSync(path.join(session.outAbs, f));
      this.aux.set(f, hashOf(b));
      fs.mkdirSync(path.dirname(path.join(this.out, f)), { recursive: true });
      fs.writeFileSync(path.join(this.out, f), b);
    }
    for (const [file, text] of session.texts) this.write(file, text);
    this.started = Date.now();
    this.start();
  }

  write(file, text) {
    const to = path.join(this.dir, 'text', flat(file));
    fs.writeFileSync(`${to}.new`, text);
    fs.renameSync(`${to}.new`, to);
  }

  start() {
    const { s } = this;
    const id = String(this.seq++);
    fs.mkdirSync(path.join(this.dir, `r.${id}`), { recursive: true });
    this.newRun(id, 0, null);
    // One page per object, readable while the run goes on, and pictures kept compressed.
    const first = `\\pdfcompresslevel=1\\pdfobjcompresslevel=0 \\input ${JSON.stringify(path.basename(s.rootFile))}`;
    const args = [`LD_PRELOAD=${LIB}`, 'pdflatex', '-interaction=nonstopmode', '-file-line-error', '-synctex=0', `-output-directory=${this.out}`, `-jobname=${s.base}`, first];
    const env = {
      ...process.env, ...sandbox.runEnv(this.dir), max_print_line: '10000',
      ALDINE_LIVE_DIR: this.dir, ALDINE_LIVE_OUT: this.out, ALDINE_LIVE_SRC: path.join(s.absDir, s.rootDir), ALDINE_LIVE_PROJECT: s.absDir, ALDINE_LIVE_RUN: id, ALDINE_LIVE_EVERY: String(EVERY_MS),
    };
    delete env.SOURCE_DATE_EPOCH;
    delete env.FORCE_SOURCE_DATE;
    const child = spawn(...sandbox.command('env', args, { read: [s.absDir, LIB], write: [this.dir] }), { cwd: path.join(s.absDir, s.rootDir), detached: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe'], env });
    this.child = child;
    // Out of memory, the kernel ends these before a full typeset; the engine and its copies inherit it.
    try { fs.writeFileSync(`/proc/${child.pid}/oom_score_adj`, '700'); } catch { /* not everywhere */ }
    this.stderr = '';
    child.stderr.on('data', (d) => { if (this.stderr.length < 4000) this.stderr += d; });
    let rest = '';
    child.stdio[3].setEncoding('utf8');
    child.stdio[3].on('data', (d) => {
      rest += d;
      let i;
      while ((i = rest.indexOf('\n')) >= 0) { const line = rest.slice(0, i); rest = rest.slice(i + 1); this.guard(() => this.event(line)); }
    });
    child.stdio[3].on('error', () => {});
    child.on('error', (err) => this.fail(`The typesetter did not start: ${err.message}`));
    child.on('close', () => { if (child === this.child) this.fail(this.stderr.trim().split('\n')[0] || 'The typesetter stopped.'); });
    this.limit();
  }

  guard(fn) {
    if (this.ended) return;
    try { fn(); } catch (err) { console.error(`[live] ${err.stack}`); this.fail('The live page could not be read.'); }
  }

  limit() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.cur && !this.cur.done && !this.cur.held) this.fail('This document takes too long to typeset for live pages.'); }, PASS_LIMIT_MS);
    this.timer.unref();
  }

  fail(reason) { if (!this.ended) { this.stop(); this.s.failed(this, reason); } }

  stop() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer); clearTimeout(this.restTimer); clearTimeout(this.busyTimer);
    const { child, dir } = this;
    this.child = null;
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
    for (const r of this.runs.values()) r.part.close();
    fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }, () => {});
  }

  newRun(id, from, parent, extra = {}) {
    const file = path.join(this.dir, `r.${id}`, flat(`${this.s.base}.pdf`));
    const run = { id, pid: 0, ships: 0, start: 0, done: false, held: false, dead: false, part: new Part(file, from, parent), log: path.join(this.dir, `r.${id}`, flat(`${this.s.base}.log`)), logFrom: 0, rev: this.s.rev, asked: performance.now(), first: true, got: 0, ...extra };
    this.runs.set(id, run);
    if (!extra.warm) this.cur = run;
    return run;
  }

  signal(pid, sig) { try { process.kill(pid, sig); return true; } catch { return false; } }

  tell(id, pid, line) {
    const to = path.join(this.dir, `c.${id}`);
    fs.writeFileSync(`${to}.new`, `${line}\n`);
    fs.renameSync(`${to}.new`, to);
    return this.signal(pid, 'SIGUSR1');
  }

  drop(copy) { this.signal(copy.pid, 'SIGKILL'); fs.rm(path.join(this.dir, `s.${copy.id}`), () => {}); }

  /** What a copy has read of each project file: { path: position }, -1 where any change counts. */
  readPositions(id) {
    const at = path.join(this.dir, `s.${id}`);
    const out = new Map();
    let sum = 0;
    for (const line of fs.readFileSync(at, 'utf8').split('\n')) {
      const m = /^(-?\d+)\t(\d)\t(.*)$/.exec(line);
      if (!m) continue;
      const pos = m[1] === '-1' ? Infinity : Number(m[1]) + (m[2] === '1' ? 0.5 : 0);
      out.set(m[3], Math.max(out.get(m[3]) ?? 0, pos));
      sum += 1 + (pos === Infinity ? 0 : pos);
    }
    return { positions: out, progress: sum };
  }

  event(line) {
    if (process.env.LIVE_TRACE) console.log(`[live] ${performance.now().toFixed(1)} ${line}`);
    const a = line.split(' ');
    const run = this.runs.get(a[1]) ?? null;
    if (a[0] === 'snap') return this.onCopy(a[1], Number(a[2]), Number(a[3]), Number(a[4]));
    if (a[0] === 'over') return this.fail('This document opens too many files for live pages.');
    if (!run) return undefined;
    if (a[0] === 'run') {
      run.pid = Number(a[2]);
      if (run.dead) { this.signal(run.pid, 'SIGKILL'); return undefined; }
      if (run.part.parent) { run.part.parent.scan(); run.part.begin(Number(a[3])); }
      run.logFrom = Number(a[4]);
      run.woke = performance.now();
    } else if (a[0] === 'ship') {
      run.ships = Number(a[2]);
      if (!run.pid) run.shipped = true;
      run.lastShip = performance.now();
    } else if (a[0] === 'part') {
      const pid = Number(a[3]);
      if (run.dead) { this.signal(pid, 'SIGKILL'); return undefined; }
      return this.onPart(run, Number(a[2]), pid, Number(a[4]), Number(a[5]));
    } else if (a[0] === 'page') return this.onPage(run, Number(a[2]));
    else if (a[0] === 'hold') {
      if (run.dead) return undefined;
      const seen = this.ahead(run, Number(a[2]));
      if (seen) { this.tell(run.id, run.pid, `n ${seen[0]} ${seen[1]}`); return undefined; }
      run.held = true;
      this.rest();
    } else if (a[0] === 'end') return this.onEnd(run);
    return undefined;
  }

  onCopy(id, pid, ships, cpu) {
    const run = this.runs.get(id.replace(/-\d+$/, ''));
    if (!run || run.dead) { this.signal(pid, 'SIGKILL'); return; }
    let read;
    try { read = this.readPositions(id); } catch { this.signal(pid, 'SIGKILL'); return; }
    const copy = { id, pid, ships, cpu, run, ...read };
    let i = this.chain.length;
    while (i > 0 && this.chain[i - 1].progress > copy.progress) i--;
    this.chain.splice(i, 0, copy);
    if (run.warm) { this.end(run); return; }
    this.thin();
  }

  /**
   * The pages the reader looks at, when they lie a little after the edit's own:
   * a floating table or a title page takes what was typed there with it.
   */
  ahead(run, page) {
    const [first, last] = this.s.look ?? [0, 0];
    return !run.warm && last > page && first - page <= AHEAD_PAGES ? [Math.max(first, page + 1), Math.min(last, Math.max(first, page) + 3)] : null;
  }

  /** Too many copies: end the ones that lie closest together, never the first or the two latest. */
  thin(max = this.copies ?? MAX_COPIES) {
    while (this.chain.length > max) {
      let best = -1, least = Infinity;
      for (let i = 1; i < this.chain.length - 2; i++) {
        const gap = this.chain[i + 1].cpu - this.chain[i - 1].cpu;
        if (gap < least) { least = gap; best = i; }
      }
      if (best < 0) return;
      this.drop(this.chain.splice(best, 1)[0]);
    }
  }

  /** End a run and forget it once no other run builds on its pages. */
  end(run) {
    run.dead = true;
    if (run.pid && !run.done) this.signal(run.pid, 'SIGKILL');
    for (const p of run.waiting ?? []) this.signal(p, 'SIGKILL');
    run.waiting = [];
  }

  sweep() {
    const live = new Set();
    const keep = (part) => { for (let p = part; p; p = p.parent) live.add(p); };
    if (this.cur) keep(this.cur.part);
    if (this.tail) keep(this.tail);
    for (const c of this.chain) keep(c.run.part);
    for (const [id, r] of this.runs) {
      if (r.dead && r.pid && !live.has(r.part)) { r.part.close(); this.runs.delete(id); fs.rm(path.join(this.dir, `r.${id}`), { recursive: true, force: true }, () => {}); }
    }
  }

  /** `file` changed from byte `at` on; the new text is written already. */
  edit(file, at, lineStart) {
    if (this.ended) return;
    const abs = path.join(this.s.absDir, file);
    if (this.files && this.cur?.done && !this.files.has(abs)) return; // the document does not read it
    const valid = (c) => (c.positions.get(abs) ?? 0) <= at;
    while (this.chain.length && !valid(this.chain.at(-1))) this.drop(this.chain.pop());
    this.chain = this.chain.filter((c) => valid(c) || (this.drop(c), false));
    if (this.cur) this.end(this.cur);
    clearTimeout(this.restTimer);
    this.limit();
    const from = this.chain.at(-1);
    if (!from) { this.again(); return; }
    this.wake(from, { hold: 2, finish: 1, pos: lineStart, abs });
    this.sweep();
  }

  wake(from, { hold, finish, pos, abs, warm }) {
    const id = String(this.seq++);
    const run = this.newRun(id, 0, from.run.part, { warm, ships: from.ships, start: from.ships });
    if (!this.tell(from.id, from.pid, `r ${id} ${hold} ${finish} 1 ${pos} ${abs}`)) this.fail('The typesetter stopped.');
    return run;
  }

  /** From the beginning: the edit is before the first copy. */
  again() {
    const old = this.child;
    this.child = null;
    try { process.kill(-old.pid, 'SIGKILL'); } catch { /* gone */ }
    for (const r of this.runs.values()) r.dead = true;
    this.chain = [];
    this.start();
  }

  /** Have a copy sleep right before the cursor's line. */
  warm(file, lineStart) {
    if (this.ended || !this.cur || !(this.cur.done || this.cur.held)) return;
    const abs = path.join(this.s.absDir, file);
    if (this.files && !this.files.has(abs)) return;
    for (const r of this.runs.values()) if (r.warm && !r.dead) return;
    const from = this.chain.findLast((c) => (c.positions.get(abs) ?? 0) <= lineStart);
    if (!from || (from.positions.get(abs) ?? 0) === lineStart) return;
    const at = this.chain.indexOf(from), next = this.chain[at + 1];
    if (!next || next.cpu - from.cpu < 8) return;
    this.wake(from, { hold: 0, finish: -1, pos: lineStart, abs, warm: true });
  }

  errorsIn(run, extra) {
    let text = '';
    for (const [file, from] of [[run.log, run.logFrom], extra]) {
      try {
        const fd = fs.openSync(file, 'r');
        const n = Math.max(0, fs.fstatSync(fd).size - from);
        const b = Buffer.alloc(Math.min(n, 1 << 20));
        fs.readSync(fd, b, 0, b.length, from);
        fs.closeSync(fd);
        text += b.toString('latin1');
      } catch { /* not written yet */ }
    }
    const found = [];
    for (const m of text.matchAll(/^(?:! |[^\n:]+:\d+: )(.+)$/gm)) if (m[1] !== 'Interruption.') found.push(m[1].trim()); // that one is live.c ending the document
    return found;
  }

  onPart(run, page, pid, from, logFrom) {
    const folder = path.join(this.dir, `r.${run.id}`);
    const part = new Part(path.join(folder, `p.${page}`), from, run.part);
    run.part.scan();
    part.begin(from);
    part.scan();
    const obj = part.pageList()[page - 1];
    const fresh = this.errorsIn(run, [path.join(folder, `l.${page}`), logFrom]).filter((m) => !this.known.has(m));
    // An error belongs to the page that was being made when it came.
    const counts = (run.counts ??= new Map());
    counts.set(page, fresh.length);
    for (const [p, n] of counts) if (p < page) fresh.splice(0, Math.min(fresh.length, n - (counts.get(p - 1) ?? 0)));
    const made = obj ? single(part, obj, this.fonts, this.tail, false) : { missing: ['page'] };
    const meta = { page, errors: fresh.length, ...(fresh.length ? { message: fresh[0] } : {}), hash: made.hash };
    if (made.pdf) {
      this.signal(pid, 'SIGKILL');
      part.close();
      fs.rm(path.join(folder, `p.${page}`), () => {}); fs.rm(path.join(folder, `l.${page}`), () => {});
      this.deliver(run, meta, made.pdf);
      return;
    }
    // A letter or a font the finished document did not have: the engine writes its fonts now.
    (run.waiting ??= []).push(pid);
    (run.parts ??= new Map()).set(page, { part, meta });
    this.tell(`${run.id}.p${page}`, pid, 'g');
  }

  onPage(run, page) {
    const w = run.parts?.get(page);
    if (!w) return;
    run.parts.delete(page);
    if (!run.dead) {
      w.part.scan();
      const obj = w.part.pageList()[page - 1];
      if (obj) {
        const heads = [obj.head];
        for (const o of w.part.objects.values()) if (o.start && /\/Resources/.test(o.head)) heads.push(o.head);
        for (const m of obj.head.matchAll(/\/Resources (\d+) 0 R/g)) heads.push(w.part.find(Number(m[1]))?.obj.head ?? '');
        for (const o of run.part.objects.values()) if (/\/Font\s*<</.test(o.head)) heads.push(o.head);
        this.fonts.learn((n) => w.part.find(n), heads);
        const made = single(w.part, obj, this.fonts, this.tail, true);
        if (made.pdf) this.deliver(run, { ...w.meta, hash: made.hash }, made.pdf);
      }
    }
    w.part.close();
    for (const k of ['p', 'l']) fs.rm(path.join(this.dir, `r.${run.id}`, `${k}.${page}`), () => {});
  }

  deliver(run, meta, pdf) {
    this.broken.set(meta.page, { run: run.id, errors: meta.errors, message: meta.message });
    const now = performance.now();
    this.s.page(this, run, { ...meta, ms: { wake: round((run.woke ?? now) - run.asked), ship: round((run.lastShip ?? now) - run.asked), page: round(now - run.asked) } }, pdf);
    if (this.s.look?.[0] > meta.page && this.ahead(run, meta.page)) return; // the page on screen comes yet
    if (!run.got++) this.took = now - run.asked;
    this.ready();
  }

  /** The page of the edit in hand is out: take the next edit. */
  ready() {
    if (!this.busy) return;
    this.busy = false;
    clearTimeout(this.busyTimer);
    const n = this.next;
    this.next = null;
    if (n) this.change(...n);
  }

  /** `before` and `text`: the file's bytes at the last edit this engine took, and now. */
  change(file, before, text) {
    if (this.ended) return;
    if (this.busy) {
      // Texts of other files are taken at once: only one position can wait.
      if (this.next && this.next[0] !== file) this.apply(...this.next);
      else if (this.next) before = this.next[1];
      this.next = [file, before, text];
      return;
    }
    this.apply(file, before, text);
    if (!this.cur || this.cur.dead || this.cur.done || !this.tail) return;
    this.busy = true;
    this.busyTimer = setTimeout(() => this.guard(() => this.ready()), Math.min(PAGE_WAIT_MAX_MS, Math.max(PAGE_WAIT_MS, 1.5 * (this.took ?? 0))));
  }

  apply(file, before, text) {
    const n = Math.min(before.length, text.length);
    let at = 0;
    while (at + 4096 <= n && before.compare(text, at, at + 4096, at, at + 4096) === 0) at += 4096;
    while (at < n && before[at] === text[at]) at++;
    if (at === n && before.length === text.length) return;
    this.write(file, text);
    this.edit(file, at, at === 0 ? 0 : text.lastIndexOf(10, at - 1) + 1);
  }

  rest() {
    clearTimeout(this.restTimer);
    this.restTimer = setTimeout(() => this.guard(() => {
      const run = this.cur;
      if (!run || run.dead || !run.held) return;
      run.held = false;
      this.limit();
      this.tell(run.id, run.pid, 'g');
    }), REST_AFTER_MS);
    this.ready();
  }

  onEnd(run) {
    run.done = true;
    if (run.dead || run.warm) return;
    run.part.scan();
    const heads = [];
    for (let p = run.part, before = Infinity; p; before = Math.min(before, p.from), p = p.parent) for (const o of p.objects.values()) if (o.end <= before && /\/Font\s*<</.test(o.head)) heads.push(o.head);
    this.fonts.learn((n) => run.part.find(n), heads);
    this.tail = run.part;
    this.known = new Set(this.errorsIn(run, ['', 0]).concat(run.part.parent ? [...this.known] : []));
    for (const [n, b] of this.broken) if (n > run.start && b.run !== run.id) this.broken.delete(n); // typeset anew since
    this.files = this.readPositions(`${run.id}.end`).positions;
    this.pages = run.part.pageList().length;
    this.sweep();
    this.measure();
    this.ready();
    this.s.settled(this, run);
  }

  /** Halve the copies when they hold more than their share of memory. */
  measure() {
    let kb = 0;
    for (const c of this.chain) {
      try { kb += Number(/^Private_Dirty:\s+(\d+)/m.exec(fs.readFileSync(`/proc/${c.pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0); } catch { /* ended */ }
    }
    this.mb = Math.round(kb / 1024);
    if (this.mb > MAX_MB && this.chain.length > 8) { this.copies = Math.max(8, Math.floor((this.chain.length * MAX_MB) / this.mb)); this.thin(); }
  }

  /** Page `n` as the current run has it, or null while it has not got there. */
  page(n) {
    const run = this.cur;
    if (!run || run.dead || !this.tail) return null;
    if (!run.done) { if (!run.pid && run.part.parent) return null; run.part.scan(); }
    const obj = run.part.pageList()[n - 1];
    return obj ? single(run.part, obj, this.fonts, this.tail, false) : null;
  }

  /** Whether something other than the texts this session was told of has changed since the start. */
  stale() {
    const now = auxFiles(this.s.outAbs, this.s.base);
    if (now.length !== this.aux.size) return true;
    for (const f of now) if (this.aux.get(f) !== hashOf(fs.readFileSync(path.join(this.s.outAbs, f)))) return true;
    for (const abs of this.files?.keys() ?? []) {
      const rel = path.relative(this.s.absDir, abs);
      if (rel.startsWith('..') || this.s.texts.has(rel)) continue;
      try { if (fs.statSync(abs).mtimeMs > this.started) return true; } catch { return true; }
    }
    return false;
  }
}

const round = (x) => Math.round(x * 10) / 10;

const sessions = new Map();

class Session {
  constructor({ absDir, rootFile, rev, look }, res) {
    this.key = `${absDir}\0${rootFile}`;
    this.absDir = absDir;
    this.rootFile = rootFile;
    this.rootDir = path.dirname(rootFile);
    this.base = path.basename(rootFile).replace(/\.tex$/i, '');
    this.outAbs = path.join(absDir, this.rootDir, OUT_SUBDIR);
    this.res = res;
    this.rev = rev;
    this.look = look;
    this.texts = new Map(); // what the editor holds, by path; the disk has the rest
    this.sent = new Map(); // page -> what the reader has of it
    this.used = Date.now();
    this.ended = false;
    this.beat = setInterval(() => this.send({ type: 'idle' }), 20_000);
    this.send({ type: 'state', state: 'starting' });
    this.engine = new Engine(this);
    this.coming = null;
  }

  send(head, body = Buffer.alloc(0)) {
    if (this.ended) return;
    const h = Buffer.from(JSON.stringify(head));
    const b = Buffer.alloc(4 + h.length + 4);
    b.writeUInt32BE(h.length, 0);
    h.copy(b, 4);
    b.writeUInt32BE(body.length, 4 + h.length);
    this.res.cork();
    this.res.write(b);
    if (body.length) this.res.write(body);
    this.res.uncork();
  }

  end(reason) {
    if (this.ended) return;
    if (reason) this.send({ type: 'state', state: 'off', reason });
    this.ended = true;
    clearInterval(this.beat);
    this.engine.stop();
    this.coming?.stop();
    if (sessions.get(this.key) === this) sessions.delete(this.key);
    this.res.end();
  }

  failed(engine, reason) {
    if (engine === this.coming) { this.coming = null; return; }
    if (engine === this.engine) this.end(reason);
  }

  edit(rev, file, text) {
    this.used = Date.now();
    this.rev = Math.max(this.rev, rev);
    let before = this.texts.get(file);
    if (!before) { try { before = fs.readFileSync(path.join(this.absDir, file)); } catch { before = Buffer.alloc(0); } }
    this.texts.set(file, text);
    for (const e of [this.engine, this.coming]) e?.guard(() => e.change(file, before, text));
  }

  looks({ pages, file, at }) {
    if (pages) { this.look = pages; this.engine.guard(() => this.refresh()); }
    if (file !== undefined) {
      const text = this.texts.get(file) ?? (() => { try { return fs.readFileSync(path.join(this.absDir, file)); } catch { return null; } })();
      if (text) this.engine.guard(() => this.engine.warm(file, at <= 0 ? 0 : text.lastIndexOf(10, Math.min(at, text.length) - 1) + 1));
    }
  }

  page(engine, run, meta, pdf) {
    if (engine !== this.engine || !this.unsent(meta.page, meta)) return;
    this.send({ type: 'page', rev: run.rev, ...meta }, pdf);
  }

  /** Whether the reader has another page `n`, or other errors for it; notes it as sent. */
  unsent(n, { hash, message }) {
    const key = `${hash} ${message ?? ''}`;
    if (this.sent.get(n) === key) return false;
    this.sent.set(n, key);
    return true;
  }

  settled(engine, run) {
    if (engine === this.coming) {
      this.engine.stop();
      this.engine = engine;
      this.coming = null;
    }
    if (!this.ready) { this.ready = true; this.send({ type: 'state', state: 'ready', pages: engine.pages }); }
    this.refresh();
    this.send({ type: 'settled', rev: run.rev, pages: engine.pages });
  }

  /** Send what the reader sees and does not have yet. */
  refresh() {
    if (!this.look || !this.ready) return;
    for (let n = Math.max(1, this.look[0]); n <= Math.min(this.look[1], this.look[0] + 11); n++) {
      const made = this.engine.page(n);
      const { errors = 0, message } = this.engine.broken.get(n) ?? {};
      if (!made?.pdf || !this.unsent(n, { hash: made.hash, message })) continue;
      this.send({ type: 'page', rev: this.engine.cur.rev, page: n, errors, ...(message ? { message } : {}), hash: made.hash, ms: {} }, made.pdf);
    }
  }

  /** A full typeset has finished: start over in the background when it changed what this session builds on. */
  compiled() {
    if (this.ended || !this.engine.files || !this.engine.stale()) return;
    this.coming?.stop();
    this.coming = new Engine(this);
  }
}

function open(opts, res) {
  const s = status();
  if (!s.available) throw new Error(`Live pages are not available: ${s.error}`);
  sessions.get(`${opts.absDir}\0${opts.rootFile}`)?.end('Opened again elsewhere.');
  while (sessions.size >= MAX_SESSIONS) [...sessions.values()].reduce((a, b) => (b.used < a.used ? b : a)).end('Other documents are being edited live on this server.');
  const session = new Session(opts, res);
  sessions.set(session.key, session);
  res.on('close', () => session.end());
  return session;
}

const find = (absDir, rootFile) => sessions.get(`${absDir}\0${rootFile}`) ?? null;
function endAll() { for (const s of sessions.values()) s.end(); }
/** For tests and the health report. */
const report = () => [...sessions.values()].map((s) => ({ copies: s.engine.chain.length, mb: s.engine.mb ?? null, runs: s.engine.runs.size, pages: s.engine.pages ?? null, pid: s.engine.child?.pid ?? null }));

module.exports = { status, open, find, endAll, report };
