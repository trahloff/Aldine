/**
 * The helper process of one live document (live.js starts it): drives the
 * engine and takes the changed pages out of what it writes.
 *
 * The engine is the ordinary pdfTeX, LuaTeX or XeTeX with live.c loaded into it, which leaves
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
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const sandbox = require('./sandbox');
const topfolder = require('./topfolder');
const { TooLarge, Part, Fonts, single } = require('./livepdf');
const { Xdv, Maker, cut } = require('./livexdv');

const LIB = process.env.LIVE_PAGES_LIB;
const MINTED = path.join(__dirname, 'liveminted.py');
/** Sleeping copies per document. Each is a process: the container has 256 for everything (docker-compose.yml). */
const MAX_COPIES = Math.max(8, Number(process.env.LIVE_COPIES) || 40);
/** Milliseconds of typesetting between two copies in a first pass. */
const EVERY_MS = 60;
/** Private memory the copies of one document may hold, in MB. The container's 2 GB are for the full typesets first. */
const MAX_MB = Math.max(64, Number(process.env.LIVE_MEMORY_MB) || 350);
/** The rest of the document is typeset once nobody has typed for this long. */
const REST_AFTER_MS = 350;
/** A newer edit waits this long at most for the page of the one before, or on a page that is slow to make a little longer than its last time. */
const PAGE_WAIT_MS = 400;
const PAGE_WAIT_MAX_MS = 3000;
/** How far after an edit the pages on screen are still made at once. */
const AHEAD_PAGES = 60;
const PASS_LIMIT_MS = 180_000;
/** An edit waits this long for the copy on its way to the cursor. */
const COMING_MAX_MS = 5000;
/** Typesetting past the edited page, in all, without one run that came to the document's end. */
const UNENDED_LIMIT_MS = 600_000;
/** A larger font cache is not copied: the engine then uses the installed one. */
const VAR_FILES = 20_000;
const VAR_MAX = 512 * 1024 * 1024;
/** PDF pages kept for XeLaTeX, whose pages a program of their own makes: so many, and so much. */
const MADE_KEPT = 64;
const MADE_MAX = 48 * 1024 * 1024;
/**
 * What is particular to an engine. `first` goes before the document: one page
 * per object, readable while the run goes on, and pictures kept compressed.
 */
const ENGINES = {
  pdflatex: {
    out: 'pdf',
    // The fonts of included PDF files with them instead of at the end. Asking for a font's object reads
    // the font map (0.2 s) before the first copy instead of at the first page.
    first: `\\pdfcompresslevel=1\\pdfobjcompresslevel=0\\pdfinclusioncopyfonts=1\\begingroup\\font\\a=cmr10 \\edef\\a{\\pdffontobjnum\\a}\\endgroup `,
  },
  lualatex: {
    out: 'pdf',
    // Two copies share the memory neither has touched, and collecting garbage touches all of Lua's: it is
    // done once here and then when there is six times as much. The fonts tell live.c what they are (FONT there).
    // The font map is read before the first copy, as for pdfTeX: at the first page it takes 60 ms, for every key there.
    first: String.raw`\pdfvariable compresslevel=1 \pdfvariable objcompresslevel=0 \begingroup\font\a=cmr10 \edef\a{\pdffeedback fontobjnum\a}\endgroup \directlua{
      collectgarbage("collect") collectgarbage("setpause", 600)
      local name = luatexbase.callback_descriptions("define_font")[1]
      if name then
        local define = luatexbase.remove_from_callback("define_font", name)
        luatexbase.add_to_callback("define_font", function(font, size, ...)
          io.open("/aldine-live-font/" .. font .. "@" .. size)
          return define(font, size, ...)
        end, name)
      end
    }`,
    env: { GLIBC_TUNABLES: 'glibc.malloc.hugetlb=1' }, // the kernel copies a process of 600 MB page table by page table: 0.4 ms with huge pages, 10 without
    // What several copies share is counted in part for each, or a third of the memory would not show.
    memory: 'Pss_Anon', share: 3,
  },
  xelatex: { out: 'xdv', args: ['-no-pdf'], first: '' },
};
/**
 * Without a cache minted leaves a mark where a listing belongs and colours them all at the end, for the next
 * typeset. Here the first pass is what the reader sees. And it sets itself up at the end of the first listing,
 * where no copy can sleep: every key in that listing would do it again.
 */
const MINTED_FIRST = String.raw`\PassOptionsToPackage{highlightmode=immediate}{minted}\AddToHook{begindocument/end}{\csname minted@detectconfig\endcsname}`;
const OUT_SUBDIR = '.aldine-out';
/** What the engine reads back from its last run; anything larger is no reference file. */
const AUX_MAX = 32 * 1024 * 1024;
const AUX_ALL = 64 * 1024 * 1024;
const AUX_FILES = 2000;
/** Pages waiting for a slow reader; with more, newer ones replace nothing and are left to the full typeset. */
const UNSENT_MAX = 64 * 1024 * 1024;

/** A reason the reader is told. */
class Refusal extends Error {}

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
  let sum = 0;
  if (!fs.lstatSync(outAbs, { throwIfNoEntry: false })?.isDirectory()) return out;
  const walk = (rel) => {
    let entries = [];
    try { entries = fs.readdirSync(path.join(outAbs, rel), { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const at = path.join(rel, e.name);
      if (e.name.startsWith('.') || (rel === '' && e.name === 'fmt')) continue;
      if (e.isDirectory()) { walk(at); continue; }
      if (!e.isFile() || at === `${base}.pdf` || at === `${base}.xdv` || /\.(log|fls|fdb_latexmk|synctex\.gz|synctex\(busy\)|blg|ilg|glg)$/.test(e.name)) continue;
      const { size } = fs.statSync(path.join(outAbs, at));
      if (size > AUX_MAX) continue;
      out.push(at);
      if ((sum += size) > AUX_ALL || out.length > AUX_FILES) throw new Refusal('This document writes too many files for live pages.');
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
    this.after = null; // the edit that waits for the copy on its way to the cursor
    this.dir = fs.mkdtempSync(path.join(session.dir, 'e'));
    this.out = path.join(this.dir, 'out');
    sandbox.fillHome(this.dir);
    for (const d of ['out', 'text', 'r.0']) fs.mkdirSync(path.join(this.dir, d));
    this.aux = new Map();
    for (const f of auxFiles(session.outAbs, session.base)) {
      const b = fs.readFileSync(path.join(session.outAbs, f));
      this.aux.set(f, hashOf(b));
      fs.mkdirSync(path.dirname(path.join(this.out, f)), { recursive: true });
      fs.writeFileSync(path.join(this.out, f), b);
    }
    for (const [file, text] of session.texts) this.write(file, text);
    this.started = Date.now();
    this.unended = 0; // milliseconds: UNENDED_LIMIT_MS
    this.start();
    this.gauge = setInterval(() => this.guard(() => { if (!this.cur?.done) this.measure(); }), 3000);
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
    const engine = ENGINES[s.engineName];
    const first = `${MINTED_FIRST}${engine.first}\\input ${JSON.stringify(path.relative(s.runIn, s.rootFile))}`;
    const args = [`LD_PRELOAD=${LIB}`, s.engineName, '-interaction=nonstopmode', '-file-line-error', '-synctex=0', ...(engine.args ?? []), `-output-directory=${this.out}`, `-jobname=${s.base}`, first];
    const env = {
      ...process.env, ...sandbox.runEnv(this.dir),
      // Unconfined typesets keep LuaLaTeX's font list in the service's own HOME. Without it the engine opens every font of the system.
      ...(sandbox.status().available ? {} : sandbox.runEnv(null)),
      ...engine.env, ...this.texmfVar(), ...(s.runIn === s.rootDir ? {} : topfolder.env(s.rootDir)), max_print_line: '10000',
      ALDINE_LIVE_DIR: this.dir, ALDINE_LIVE_OUT: this.out, ALDINE_LIVE_SRC: path.join(s.absDir, s.runIn), ALDINE_LIVE_PROJECT: s.absDir, ALDINE_LIVE_MINTED: MINTED, ALDINE_PROJECT_DIR: s.absDir, ALDINE_LIVE_RUN: id, ALDINE_LIVE_EVERY: String(EVERY_MS),
    };
    delete env.SOURCE_DATE_EPOCH;
    delete env.FORCE_SOURCE_DATE;
    const child = spawn(...sandbox.command('env', args, { read: [s.absDir, LIB, MINTED], write: [this.dir] }), { cwd: path.join(s.absDir, s.runIn), detached: true, stdio: ['ignore', 'ignore', 'pipe', 'pipe'], env });
    this.child = child;
    this.group = child.pid;
    this.s.tell({ group: child.pid });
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
    child.on('close', () => {
      if (child !== this.child) return;
      // A document of one line leaves no copy behind: the next edit starts it anew.
      if (this.cur?.done && !this.chain.length) { this.child = null; this.s.tell({ gone: child.pid }); return; }
      this.fail(this.stderr.trim().split('\n')[0] || 'The typesetter stopped.');
    });
    this.limit();
    this.goOn(this.cur);
  }

  /** `run` goes on to the end of the document from here. */
  goOn(run) {
    if (this.unended > UNENDED_LIMIT_MS) { this.fail('This document takes too long to typeset for live pages.'); return; }
    run.since = Date.now();
  }

  stopped(run) {
    if (run?.since) this.unended += Date.now() - run.since;
    if (run) run.since = 0;
  }

  /** LuaLaTeX's font cache: a copy of the one the full typesets keep with the project. */
  texmfVar() {
    if (this.s.engineName === 'pdflatex') return {};
    const to = path.join(this.dir, 'var');
    if (fs.existsSync(to)) return { TEXMFVAR: to };
    let names = [];
    try { names = fs.readdirSync(this.s.outAbs, { withFileTypes: true }); } catch { /* never typeset yet */ }
    const from = names.find((e) => e.isDirectory() && e.name.startsWith('.texmf-var-'));
    // The first typeset lists every font of the system, which opens too many files for the copies.
    if (!from && this.s.engineName === 'lualatex' && sandbox.status().available) throw new Refusal('Typeset this document once, then live pages can start.');
    if (!from) return {};
    let files = 0, sum = 0;
    for (const e of fs.readdirSync(path.join(this.s.outAbs, from.name), { recursive: true, withFileTypes: true })) if (e.isFile()) { files++; sum += fs.statSync(path.join(e.parentPath, e.name)).size; }
    if (files > VAR_FILES || sum > VAR_MAX) return {};
    fs.cpSync(path.join(this.s.outAbs, from.name), to, { recursive: true });
    return { TEXMFVAR: to };
  }

  guard(fn) {
    if (this.ended) return;
    try { fn(); } catch (err) {
      if (err instanceof Refusal) this.fail(err.message);
      else if (err instanceof TooLarge) this.fail('This document is too heavy for live pages.');
      else { console.error(`[live] ${err.stack}`); this.fail('The live page could not be read.'); }
    }
  }

  /** An edit starts the clock again only when a run has come to rest since: one that never does must not go on for ever. */
  limit(edited = false) {
    if (edited && !this.calm) return;
    this.calm = false;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.cur && !this.cur.done && !this.cur.held) this.fail('This document takes too long to typeset for live pages.'); }, PASS_LIMIT_MS);
    this.timer.unref();
  }

  fail(reason) { if (!this.ended) { this.stop(); this.s.failed(this, reason); } }

  stop() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer); clearTimeout(this.restTimer); clearTimeout(this.busyTimer); clearTimeout(this.afterTimer); clearInterval(this.gauge);
    const { child, dir } = this;
    this.child = null;
    if (child) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } this.s.tell({ gone: child.pid }); }
    for (const r of this.runs.values()) r.part.close();
    fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }, () => {});
  }

  part(file, from, parent) { return new Part(file, from, parent); }

  newRun(id, from, parent, extra = {}) {
    const file = path.join(this.dir, `r.${id}`, flat(`${this.s.base}.${ENGINES[this.s.engineName].out}`));
    const run = { id, pid: 0, ships: 0, start: 0, done: false, held: false, dead: false, loaded: [], part: this.part(file, from, parent), log: path.join(this.dir, `r.${id}`, flat(`${this.s.base}.log`)), logFrom: 0, rev: this.s.rev, asked: performance.now(), first: true, got: 0, owed: new Set(), ...extra };
    this.runs.set(id, run);
    if (!extra.warm) this.cur = run;
    return run;
  }

  /** Only ever a process of this engine: its number may have gone to another since. */
  signal(pid, sig) {
    try {
      if (!(Number.isInteger(pid) && pid > 1)) return false;
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'latin1');
      if (Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2]) !== this.group) return false;
      process.kill(pid, sig);
      return true;
    } catch { return false; }
  }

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
    const a = line.split(' ');
    const run = this.runs.get(a[1]) ?? null;
    if (a[0] === 'snap') return this.onCopy(a[1], Number(a[2]), Number(a[3]), Number(a[4]), Number(a[5]));
    if (a[0] === 'over') return this.fail('This document opens too many files for live pages.');
    if (!run) { // forgotten already: whoever speaks for it would sleep on
      if (a[0] === 'run') this.signal(Number(a[2]), 'SIGKILL');
      if (a[0] === 'part') this.signal(Number(a[3]), 'SIGKILL');
      return undefined;
    }
    if (a[0] === 'font') run.loaded.push(a[2]);
    else if (a[0] === 'run') {
      run.pid = Number(a[2]);
      if (run.dead) { this.signal(run.pid, 'SIGKILL'); return undefined; }
      if (run.part.parent) { run.part.parent.scan(); run.part.begin(Number(a[3])); }
      run.logFrom = Number(a[4]);
      run.woke = performance.now();
    } else if (a[0] === 'ship') {
      run.ships = Number(a[2]);
      if (a[4] === '1') run.owed.add(run.ships);
      if (!run.pid) run.shipped = true;
      run.lastShip = performance.now();
    } else if (a[0] === 'part') {
      const pid = Number(a[3]);
      if (run.dead) { this.signal(pid, 'SIGKILL'); return undefined; }
      return this.onPart(run, Number(a[2]), pid, Number(a[4]), Number(a[5]));
    } else if (a[0] === 'page') return this.onPage(run, Number(a[2]), Number(a[3]), Number(a[4]));
    else if (a[0] === 'hold') {
      if (run.dead) return undefined;
      const seen = this.ahead(run, Number(a[2]));
      if (seen) { this.tell(run.id, run.pid, `n ${seen[0]} ${seen[1]}`); return undefined; }
      run.held = true;
      this.calm = true;
      this.rest();
      if (!run.owed.size) this.ready();
    } else if (a[0] === 'end') return this.onEnd(run);
    return undefined;
  }

  onCopy(id, pid, ships, cpu, fonts) {
    const run = this.runs.get(id.replace(/-\d+$/, ''));
    if (!run || run.dead) { this.signal(pid, 'SIGKILL'); return; }
    let read;
    try { read = this.readPositions(id); } catch { this.signal(pid, 'SIGKILL'); return; }
    const copy = { id, pid, ships, cpu, run, fonts: run.loaded.slice(0, fonts), ...read };
    let i = this.chain.length;
    while (i > 0 && this.chain[i - 1].progress > copy.progress) i--;
    this.chain.splice(i, 0, copy);
    if (run.warm) {
      this.thin(undefined, copy);
      this.arrived(run);
      return;
    }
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
  thin(max = this.copies ?? MAX_COPIES, keep = null) {
    while (this.chain.length > max) {
      let best = -1, least = Infinity;
      for (let i = 1; i < this.chain.length - 2; i++) {
        if (this.chain[i] === keep) continue;
        const gap = this.chain[i + 1].cpu - this.chain[i - 1].cpu;
        if (gap < least) { least = gap; best = i; }
      }
      if (best < 0) return;
      this.drop(this.chain.splice(best, 1)[0]);
    }
  }

  /** End a run and forget it once no other run builds on its pages. */
  end(run) {
    this.stopped(run);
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
    this.limit(true);
    if (this.cur) this.end(this.cur);
    clearTimeout(this.restTimer);
    clearTimeout(this.afterTimer);
    this.after = null;
    // A copy on its way to the cursor: of use when this edit lies behind it, and otherwise of a text that is no more.
    let coming = false;
    for (const r of this.runs.values()) {
      if (!r.warm || r.dead) continue;
      if (r.abs === abs && r.pos <= at) coming = true;
      else this.end(r);
    }
    this.after = { hold: 2, finish: 1, pos: lineStart, abs, asked: performance.now() };
    if (!coming) this.goAfter();
    else this.afterTimer = setTimeout(() => this.guard(() => {
      for (const r of this.runs.values()) if (r.warm && !r.dead) this.end(r);
      this.goAfter();
    }), COMING_MAX_MS);
    this.sweep();
  }

  /** `run` was to leave a copy at the cursor: it did, or it never will. */
  arrived(run) {
    this.end(run);
    if (this.after) this.goAfter();
  }

  goAfter() {
    const { after } = this;
    clearTimeout(this.afterTimer);
    this.after = null;
    const from = this.chain.at(-1);
    if (from) this.wake(from, after);
    else this.again();
  }

  wake(from, { hold, finish, pos, abs, warm, asked = performance.now() }) {
    const id = String(this.seq++);
    const run = this.newRun(id, 0, from.run.part, { warm, pos, abs, asked, ships: from.ships, start: from.ships, loaded: from.fonts.slice() });
    if (!this.tell(from.id, from.pid, `r ${id} ${hold} ${finish} 1 ${pos} ${abs}`)) this.fail('The typesetter stopped.');
    return run;
  }

  /** From the beginning: the edit is before the first copy. */
  again() {
    const old = this.child;
    this.child = null;
    this.stopped(this.cur);
    if (old) {
      try { process.kill(-old.pid, 'SIGKILL'); } catch { /* gone */ }
      this.s.tell({ gone: old.pid });
    }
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
    const made = obj ? single(part, obj, this.fonts, this.tail, run.loaded, false) : { missing: ['page'] };
    const meta = { ...this.meta(run, page, logFrom), hash: made.hash };
    if (made.pdf || made.large) {
      this.signal(pid, 'SIGKILL');
      part.close();
      fs.rm(path.join(folder, `p.${page}`), () => {}); fs.rm(path.join(folder, `l.${page}`), () => {});
      if (made.pdf) this.deliver(run, meta, made.pdf);
      this.paid(run, page);
      return;
    }
    // A letter or a font the finished document did not have: the engine writes its fonts now.
    (run.waiting ??= []).push(pid);
    (run.parts ??= new Map()).set(page, { part, meta });
    this.tell(`${run.id}.p${page}`, pid, 'g');
  }

  /** What to say with a page: its number and its errors. */
  meta(run, page, logFrom) {
    const fresh = this.errorsIn(run, [path.join(this.dir, `r.${run.id}`, `l.${page}`), logFrom]).filter((m) => !this.known.has(m));
    // An error belongs to the page that was being made when it came.
    const counts = (run.counts ??= new Map());
    counts.set(page, fresh.length);
    for (const [p, n] of counts) if (p < page) fresh.splice(0, Math.min(fresh.length, n - (counts.get(p - 1) ?? 0)));
    return { page, errors: fresh.length, ...(fresh.length ? { message: fresh[0] } : {}) };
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
        this.fonts.learn((n) => w.part.find(n), heads, run.loaded);
        const made = single(w.part, obj, this.fonts, this.tail, run.loaded, true);
        if (made.pdf) this.deliver(run, { ...w.meta, hash: made.hash }, made.pdf);
      }
    }
    w.part.close();
    if (!run.dead) this.paid(run, page);
    for (const k of ['p', 'l']) fs.rm(path.join(this.dir, `r.${run.id}`, `${k}.${page}`), () => {});
  }

  deliver(run, meta, pdf) {
    this.broken.set(meta.page, { run: run.id, errors: meta.errors, message: meta.message });
    const now = performance.now();
    const news = this.s.page(this, run, { ...meta, ms: { wake: round((run.woke ?? now) - run.asked), ship: round((run.lastShip ?? now) - run.asked), page: round(now - run.asked) } }, pdf);
    if (news) run.news = true;
  }

  /**
   * `page` is out, or will not be. The next edit has its turn once this one shows: not while a page before
   * waits for its fonts, nor after the page that ended right before the edited line and is as it was.
   */
  paid(run, page) {
    run.owed.delete(page);
    if (run.owed.size || !(run.news || run.held)) return;
    if (this.s.look?.[0] > page && this.ahead(run, page)) return; // the page on screen comes yet
    if (!run.got++) this.took = performance.now() - run.asked;
    this.ready();
  }

  /** Take the next edit. */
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
    if (!this.cur || this.cur.dead || this.cur.done) return;
    this.busy = true;
    const wait = Math.min(PAGE_WAIT_MAX_MS, Math.max(PAGE_WAIT_MS, 1.5 * (this.took ?? 0)));
    const since = performance.now();
    const look = () => this.guard(() => {
      const waited = performance.now() - since;
      // A page that is typeset is on its way: ended now, it would never come while someone types.
      if (waited < PAGE_WAIT_MAX_MS && this.cur && !this.cur.dead && this.cur.ships > this.cur.start) { this.busyTimer = setTimeout(look, 20); return; }
      if (this.next) this.took = waited;
      this.ready();
    });
    this.busyTimer = setTimeout(look, wait);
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
      this.goOn(run);
      if (this.ended) return;
      this.tell(run.id, run.pid, 'g');
    }), REST_AFTER_MS);
  }

  /** Take the fonts out of a finished document. */
  learn(run) {
    const heads = [];
    for (let p = run.part, before = Infinity; p; before = Math.min(before, p.from), p = p.parent) for (const o of p.objects.values()) if (o.end <= before && /\/Font\s*<</.test(o.head)) heads.push(o.head);
    this.fonts.learn((n) => run.part.find(n), heads, run.loaded);
  }

  onEnd(run) {
    this.stopped(run);
    if (!run.dead && !run.warm) this.unended = 0;
    run.done = true;
    if (!run.dead) this.calm = true;
    if (run.warm && !run.dead) this.arrived(run);
    if (run.dead) return;
    run.part.scan();
    this.learn(run);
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
    const { memory = 'Private_Dirty', share = 1 } = ENGINES[this.s.engineName];
    const mb = share * MAX_MB;
    const field = new RegExp(`^${memory}:\\s+(\\d+)`, 'm');
    let kb = 0;
    for (const c of [...this.chain, ...(this.cur?.pid ? [this.cur] : [])]) {
      try { kb += Number(field.exec(fs.readFileSync(`/proc/${c.pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0); } catch { /* ended */ }
    }
    this.mb = Math.round(kb / 1024);
    if (this.mb > mb && this.chain.length > 8) { this.copies = Math.max(8, Math.floor((this.chain.length * mb) / this.mb)); this.thin(); }
    else if (this.mb > 2 * mb) this.fail('This document needs too much memory for live pages.');
  }

  /** Another engine starts beside this one: make room. */
  shrink() { this.copies = Math.min(this.copies ?? MAX_COPIES, 10); this.thin(); }

  /** Page `n` as the current run has it, or null while it has not got there. */
  page(n) {
    const run = this.cur;
    if (!run || run.dead || !this.tail) return null;
    if (!run.done) { if (!run.pid && run.part.parent) return null; run.part.scan(); }
    const obj = run.part.pageList()[n - 1];
    const made = obj ? single(run.part, obj, this.fonts, this.tail, run.loaded, false) : null;
    return made?.partial && !run.done ? null : made; // its resources follow the page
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

/** XeTeX writes no PDF: a copy of xdvipdfmx makes one of each page that is asked for. */
class XeEngine extends Engine {
  part(file, from, parent) { return new Xdv(file, from, parent); }

  start() {
    this.pdfs ??= new Map(); // hash -> PDF, or null for a page that failed or is too large
    this.pdfBytes ??= 0;
    this.making ??= new Map(); // hash -> who waits for it, each once, and for which run
    this.redraw ??= () => { if (this.s.engine === this) this.s.refresh(); };
    if (!this.maker) {
      const args = [`LD_PRELOAD=${LIB}`, 'xdvipdfmx', '-q', '-z', '1', '-I', '24', '-o', path.join(this.dir, 'page.pdf'), path.join(this.dir, 'page.xdv')];
      const env = { ...process.env, ...sandbox.runEnv(this.dir), ...(this.s.runIn === this.s.rootDir ? {} : topfolder.env(this.s.rootDir)), ALDINE_LIVE_DIR: this.dir, ALDINE_LIVE_SERVE: 'page.xdv' };
      const child = spawn(...sandbox.command('env', args, { read: [this.s.absDir, LIB], write: [this.dir] }), { cwd: path.join(this.s.absDir, this.s.runIn), detached: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe'], env });
      this.s.tell({ group: child.pid });
      child.on('close', () => this.fail('The pages could not be turned into PDF.'));
      this.maker = new Maker(this.dir, child);
    }
    super.start();
  }

  stop() {
    if (this.maker && !this.ended) { this.maker.stop(); this.s.tell({ gone: this.maker.child.pid }); }
    super.stop();
  }

  learn() {} // the fonts are found where the XDV says they are

  /** A finisher has ended the document after `page`; no fonts to wait for. */
  onPage(run, page, from, logFrom) {
    if (!run.dead) {
      const part = this.part(path.join(this.dir, `r.${run.id}`, `p.${page}`), from, run.part);
      run.part.scan();
      part.begin(from);
      part.scan();
      const at = part.pageList()[page - 1];
      const meta = this.meta(run, page, logFrom);
      part.close();
      if (at) this.make(cut(at), run, (hash, pdf) => {
        if (run.dead) return;
        if (pdf) this.deliver(run, { ...meta, hash }, pdf);
        this.paid(run, page);
      }, true);
      else this.paid(run, page);
    }
    for (const k of ['p', 'l']) fs.rm(path.join(this.dir, `r.${run.id}`, `${k}.${page}`), () => {});
  }

  /** `done` with the PDF of a page: at once when it was made before. The page of an edit goes `first`. */
  make({ xdv, hash }, run, done, first = false) {
    if (this.pdfs.has(hash)) { done(hash, this.pdfs.get(hash)); return; }
    const wait = this.making.get(hash);
    if (wait) { wait.set(done, run); return; }
    const all = new Map([[done, run]]);
    this.making.set(hash, all);
    this.maker.make(xdv, (pdf) => this.guard(() => {
      this.making.delete(hash);
      if (pdf === undefined) return;
      this.pdfs.set(hash, pdf);
      this.pdfBytes += pdf?.length ?? 0;
      for (const [k, p] of this.pdfs) {
        if (k === hash || (this.pdfs.size <= MADE_KEPT && this.pdfBytes <= MADE_MAX)) break;
        this.pdfs.delete(k);
        this.pdfBytes -= p?.length ?? 0;
      }
      for (const f of all.keys()) f(hash, pdf);
    }), () => [...all.values()].some((r) => !r.dead), first);
  }

  page(n) {
    const run = this.cur;
    if (!run || run.dead || !this.tail) return null;
    if (!run.done) { if (!run.pid && run.part.parent) return null; run.part.scan(); }
    const at = run.part.pageList()[n - 1];
    if (!at) return null;
    const one = cut(at);
    if (this.pdfs.has(one.hash)) return { hash: one.hash, pdf: this.pdfs.get(one.hash) };
    this.make(one, run, this.redraw);
    return null;
  }
}

const round = (x) => Math.round(x * 10) / 10;

class Session {
  constructor({ absDir, rootFile, engine = 'pdflatex', rev, look, dir }, res, tell) {
    this.engineName = engine;
    this.dir = dir;
    this.tell = tell;
    this.absDir = absDir;
    this.rootFile = rootFile;
    this.rootDir = path.dirname(rootFile);
    this.base = path.basename(rootFile).replace(/\.tex$/i, '');
    this.outAbs = path.join(absDir, this.rootDir, OUT_SUBDIR);
    this.runIn = topfolder.runDir(this.outAbs, this.base, this.rootDir);
    this.res = res;
    this.rev = rev;
    this.look = look;
    this.texts = new Map(); // what the editor holds, by path; the disk has the rest
    this.sent = new Map(); // page -> what the reader has of it
    this.ended = false;
    this.beat = setInterval(() => this.send({ type: 'idle' }), 20_000);
    this.send({ type: 'state', state: 'starting' });
    this.engine = new (ENGINES[this.engineName].out === 'xdv' ? XeEngine : Engine)(this);
    this.coming = null;
  }

  send(head, body = Buffer.alloc(0)) {
    if (this.ended) return;
    const h = Buffer.from(JSON.stringify(head));
    const b = Buffer.alloc(4 + h.length + 4);
    b.writeUInt32BE(h.length, 0);
    h.copy(b, 4);
    b.writeUInt32BE(body.length, 4 + h.length);
    if (body.length && this.res.writableLength > UNSENT_MAX) return;
    this.res.cork();
    this.res.write(b);
    if (body.length) this.res.write(body);
    this.res.uncork();
  }

  end(reason) {
    if (this.ended) return;
    if (reason) { this.send({ type: 'state', state: 'off', reason }); this.tell({ said: 1 }); }
    this.ended = true;
    clearInterval(this.beat);
    this.engine.stop();
    this.coming?.stop();
    this.res.end(() => process.exit(0));
  }

  failed(engine, reason) {
    if (engine === this.coming) { this.coming = null; return; }
    if (engine === this.engine) this.end(reason);
  }

  /** False when the edit is of a text this does not have. */
  edit({ rev, file, text: whole, was, from, to, put }) {
    let before = this.texts.get(file);
    if (whole === undefined && before?.length !== was) return false;
    const text = whole === undefined ? Buffer.concat([before.subarray(0, from), Buffer.from(put), before.subarray(to)]) : Buffer.from(whole);
    this.rev = Math.max(this.rev, rev);
    if (!before) { try { before = fs.readFileSync(path.join(this.absDir, file)); } catch { before = Buffer.alloc(0); } }
    this.texts.set(file, text);
    for (const e of [this.engine, this.coming]) e?.guard(() => e.change(file, before, text));
    return true;
  }

  looks({ pages, file, at }) {
    if (pages) { this.look = pages; this.engine.guard(() => this.refresh()); }
    if (file !== undefined) {
      const text = this.texts.get(file) ?? (() => { try { return fs.readFileSync(path.join(this.absDir, file)); } catch { return null; } })();
      if (text) this.engine.guard(() => this.engine.warm(file, at <= 0 ? 0 : text.lastIndexOf(10, Math.min(at, text.length) - 1) + 1));
    }
  }

  page(engine, run, meta, pdf) {
    if (engine !== this.engine || !this.unsent(meta.page, meta)) return false;
    this.send({ type: 'page', rev: run.rev, ...meta }, pdf);
    return true;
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
    if (this.ended || !this.engine.files) return;
    const was = this.runIn;
    this.runIn = topfolder.runDir(this.outAbs, this.base, this.rootDir);
    if (this.runIn === was && !this.engine.stale()) return;
    this.coming?.stop();
    this.engine.shrink();
    this.coming = new (ENGINES[this.engineName].out === 'xdv' ? XeEngine : Engine)(this);
  }
}

if (process.send) {
  const out = new net.Socket({ fd: 4, readable: false, writable: true });
  out.on('error', () => process.exit(0));
  const tell = (m) => { if (process.connected) process.send(m, () => {}); };
  let session = null;
  const last = (err) => {
    if (!(err instanceof Refusal)) console.error(`[live] ${err.stack}`);
    const reason = err instanceof Refusal ? err.message : 'Live pages could not start for this document.';
    if (session?.engine) { session.end(reason); return; }
    const h = Buffer.from(JSON.stringify({ type: 'state', state: 'off', reason }));
    const b = Buffer.alloc(8 + h.length);
    b.writeUInt32BE(h.length, 0);
    h.copy(b, 4);
    tell({ said: 1 });
    out.end(b, () => process.exit(0));
  };
  process.on('disconnect', () => { session?.end(); process.exit(0); });
  process.on('message', (m) => {
    try {
      if (m.ask) tell({ alive: 1 });
      else if (m.open) {
        if (!m.open.sandbox) throw new Refusal('The server is too busy for live pages.');
        sandbox.adopt(m.open.sandbox);
        session = new Session(m.open, out, tell);
      } else if (m.edit) { let took = false; try { took = !!session && !session.ended && session.edit(m.edit); } finally { tell({ took }); } }
      else if (!session || session.ended) return;
      else if (m.look) session.looks(m.look);
      else if (m.compiled) session.compiled();
    } catch (err) { last(err); }
  });
}
