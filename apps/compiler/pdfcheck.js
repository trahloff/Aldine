/**
 * POST /pdf-check: the hidden-text check of a typeset PDF (docs/PRESUBMISSION.md,
 * "Typeset PDF"). The PDF is untrusted input made from untrusted TeX, so it
 * is read here, in the compiler container (no egress, no secrets), and the
 * app server only ever receives JSON.
 *
 * Each check copies the PDF to a private temporary directory and runs
 * pdfcheck-child.js on the copy in a process of its own: a V8 heap limit,
 * killed with its Ghostscript renders at the deadline. One check runs at a
 * time, in a slot of its own beside the typeset slots; a few more wait, the
 * rest are refused as busy. Whatever the child reported before a limit
 * stopped it is returned, with where it stopped.
 *
 * pdf.js is not an npm dependency of this service: the image unpacks
 * pdfjs-dist into /srv/vendor/pdfjs (Dockerfile), a checkout uses the
 * workspace's node_modules, PDFJS_DIR overrides both. Without it the check
 * answers { ok: false, reason: 'unavailable' }.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const sandbox = require('./sandbox.js');

const CHILD = path.join(__dirname, 'pdfcheck-child.js');
/** Hard ceilings: the app server's settings are clamped to these. */
const CEILING = { maxBytes: 200 * 1024 * 1024, maxPages: 2000, timeoutMs: 300_000, maxStreamBytes: 1024 * 1024 * 1024 };
const DEFAULTS = { maxBytes: 50 * 1024 * 1024, maxPages: 300, timeoutMs: 60_000, maxStreamBytes: 256 * 1024 * 1024 };
const DPI = 100;
/** Pixels per rendered page: a page larger than this at DPI is checked by attributes only. */
const MAX_PIXELS = Number(process.env.PDF_CHECK_MAX_PIXELS || 12_000_000);
const HEAP_MB = Number(process.env.PDF_CHECK_HEAP_MB || 512);
/**
 * Memory the check may hold, V8's heap and ArrayBuffers both (the heap limit
 * alone does not cap buffers): the child runs under this RLIMIT_DATA and each
 * Ghostscript under this address-space limit, with prlimit (util-linux, in
 * the image); without prlimit (a checkout on macOS) only the heap is capped.
 */
const memMb = () => Number(process.env.PDF_CHECK_MEM_MB || 1024);
const gsMemMb = () => Number(process.env.PDF_CHECK_GS_MEM_MB || 1024);
/**
 * Address space V8 sets aside for its code: 512 MB on x86-64, 256 MB on arm64.
 * RLIMIT_DATA counts all of it though next to none is used, so it goes on top.
 * The child is the same program as this one: what this one has, it has.
 */
function codeRange() {
  try {
    return [...fs.readFileSync('/proc/self/maps', 'latin1').matchAll(/^([0-9a-f]+)-([0-9a-f]+) rwxp /gm)].reduce((sum, [, from, to]) => sum + parseInt(to, 16) - parseInt(from, 16), 0);
  } catch { return 0; }
}
/** What the child may write before it is stopped: words of 2000 pages fit. */
const MAX_OUTPUT_BYTES = 96 * 1024 * 1024;
const MAX_WAITING = 4;
const MAX_ITEMS = 300;

let pdfjsDir;
/** Where pdf.js is, or null. */
function locatePdfjs() {
  if (pdfjsDir !== undefined) return pdfjsDir;
  const candidates = [process.env.PDFJS_DIR, path.join(__dirname, 'vendor', 'pdfjs')];
  try { candidates.push(path.dirname(require.resolve('pdfjs-dist/package.json', { paths: [__dirname, path.resolve(__dirname, '../..')] }))); } catch { /* not a checkout */ }
  pdfjsDir = candidates.find((d) => d && fs.existsSync(path.join(d, 'legacy/build/pdf.mjs')) && fs.existsSync(path.join(d, 'legacy/build/pdf.worker.mjs'))) || null;
  return pdfjsDir;
}

let prlimitProbe = null;
/** Whether prlimit runs here. */
function probePrlimit() {
  if (!prlimitProbe) {
    prlimitProbe = new Promise((resolve) => {
      let child;
      try { child = spawn('prlimit', ['--version'], { stdio: 'ignore' }); } catch { resolve(false); return; }
      child.on('error', () => resolve(false));
      child.on('close', (code) => resolve(code === 0));
    });
  }
  return prlimitProbe;
}

let gsProbe = null;
/** Ghostscript's version, or null without it. */
function probeGs() {
  if (!gsProbe) {
    gsProbe = new Promise((resolve) => {
      let out = '';
      let child;
      try { child = spawn('gs', ['--version'], { stdio: ['ignore', 'pipe', 'ignore'] }); } catch { resolve(null); return; }
      const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } }, 10_000);
      child.stdout.on('data', (d) => { out += d; });
      child.on('error', () => { clearTimeout(t); resolve(null); });
      child.on('close', (code) => { clearTimeout(t); resolve(code === 0 && /^\d+\.\d+/.test(out.trim()) ? out.trim() : null); });
    });
  }
  return gsProbe;
}

/** A checkout without prlimit (macOS) may run uncapped when told to; the image never does. */
const uncappedAllowed = () => process.env.PDF_CHECK_ALLOW_UNCAPPED === '1';

/** What /health reports. */
async function info() {
  const [gs, prlimit] = await Promise.all([probeGs(), probePrlimit()]);
  return { available: !!locatePdfjs() && (prlimit || uncappedAllowed()), renderer: gs ? `ghostscript ${gs}` : null, memoryCap: prlimit ? 'prlimit' : null, dpi: DPI };
}

let running = 0;
const waiting = [];
async function acquire() {
  if (running < 1) { running++; return true; }
  if (waiting.length >= MAX_WAITING) return false;
  await new Promise((resolve) => waiting.push(resolve));
  return true;
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

const clamp = (v, def, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : def; };

/**
 * The PDF path inside the project: relative, a .pdf in an .aldine-out
 * directory (where only typesets write), a regular file whose real path
 * stays in the project.
 */
function pdfInProject(absDir, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || path.isAbsolute(rel) || rel.split(/[\\/]/).some((s) => s === '..')) throw new Error('invalid pdf');
  if (!/\.pdf$/i.test(rel) || !rel.split(/[\\/]/).includes('.aldine-out')) throw new Error('invalid pdf');
  const root = fs.realpathSync(absDir);
  const abs = path.join(absDir, rel);
  const st = fs.lstatSync(abs);
  if (!st.isFile()) throw new Error('invalid pdf');
  const real = fs.realpathSync(abs);
  if (!real.startsWith(root + path.sep)) throw new Error('invalid pdf');
  return { abs: real, st };
}

/** Runs the child on `file`; resolves with its lines and how it ended. */
function runChild(file, limits, gs, prlimit) {
  return new Promise((resolve) => {
    const lines = [];
    let bytes = 0;
    let rest = '';
    let ended = null;
    const budgetMs = Math.max(1000, limits.timeoutMs - 3000);
    const node = [`--max-old-space-size=${HEAP_MB}`, CHILD, JSON.stringify({
      file, pdfjs: locatePdfjs(), gs: gs ? 'gs' : null, dpi: DPI, maxPages: limits.maxPages, maxPixels: MAX_PIXELS, maxStreamBytes: limits.maxStreamBytes, budgetMs, text: limits.text,
      prlimit, gsMemBytes: gsMemMb() * 1024 * 1024,
    })];
    const [cmd, args] = prlimit ? ['prlimit', [`--data=${memMb() * 1024 * 1024 + codeRange()}`, '--', process.execPath, ...node]] : [process.execPath, node];
    const dir = path.dirname(file);
    const confined = sandbox.command(cmd, args, { read: [__dirname, locatePdfjs(), process.execPath, '/proc/self/limits', '/proc/meminfo'], write: [dir] });
    const child = spawn(...confined, { cwd: dir, detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir } });
    const kill = (why) => { if (!ended) ended = why; try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch { /* gone */ } } };
    const timer = setTimeout(() => kill('time'), limits.timeoutMs);
    child.stdout.on('data', (d) => {
      bytes += d.length;
      if (bytes > MAX_OUTPUT_BYTES) { kill('output'); return; }
      const text = rest + d.toString('utf8');
      const parts = text.split('\n');
      rest = parts.pop();
      for (const p of parts) { if (!p) continue; try { lines.push(JSON.parse(p)); } catch { /* not a result line */ } }
    });
    child.on('error', () => { clearTimeout(timer); resolve({ lines, ended: ended || 'spawn' }); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      // a group kill also ends the renders the child started
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
      if (!ended && signal) ended = 'memory';
      if (!ended && code !== 0) ended = 'crash';
      resolve({ lines, ended });
    });
  });
}

const STOP_REASON = {
  time: (s) => `The check reached its time limit of ${s}`,
  output: () => 'The check stopped: the PDF has more text than it reads',
  memory: () => 'The check ran out of memory',
  crash: () => 'The check stopped on an error in the PDF',
  spawn: () => 'The check could not start',
};

/** Copies `src` to `dest` and hashes it on the way, without holding the file or blocking the event loop. */
function copyHashed(src, dest) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    let bytes = 0;
    let head = Buffer.alloc(0);
    const r = fs.createReadStream(src);
    const w = fs.createWriteStream(dest);
    r.on('data', (c) => { h.update(c); bytes += c.length; if (head.length < 1024) head = Buffer.concat([head, c.subarray(0, 1024 - head.length)]); });
    r.on('error', reject);
    w.on('error', reject);
    w.on('finish', () => resolve({ sha256: h.digest('hex'), bytes, head }));
    r.pipe(w);
  });
}

/**
 * Checks the PDF at `pdf` (project-relative) of `projectDir`, whose absolute
 * path `absDir` the caller resolved. `limits`: { maxBytes, maxPages,
 * timeoutMs, maxStreamBytes } from the app server's settings, clamped to CEILING.
 * `text: true` only reads each page's text, without rendering or checking it.
 *
 * Only a file that starts with "%PDF-" is read: Ghostscript runs a file that
 * starts otherwise as PostScript, and TeX can write the output file itself.
 */
async function check(absDir, body) {
  const t0 = Date.now();
  if (!locatePdfjs()) return { ok: false, reason: 'unavailable', error: 'pdf.js is not installed beside the compiler' };
  // never uncapped: without prlimit the check's buffers could take the container's memory
  if (!(await probePrlimit()) && !uncappedAllowed()) return { ok: false, reason: 'unavailable', error: 'prlimit is not installed beside the compiler, so the check cannot cap its memory' };
  const limits = {
    maxBytes: clamp(body.maxBytes, DEFAULTS.maxBytes, CEILING.maxBytes),
    maxPages: Math.floor(clamp(body.maxPages, DEFAULTS.maxPages, CEILING.maxPages)),
    timeoutMs: clamp(body.timeoutMs, DEFAULTS.timeoutMs, CEILING.timeoutMs),
    maxStreamBytes: clamp(body.maxStreamBytes, DEFAULTS.maxStreamBytes, CEILING.maxStreamBytes),
    text: body.text === true,
  };
  const { abs, st } = pdfInProject(absDir, body.pdf);
  if (st.size > limits.maxBytes) {
    return { ok: true, sha256: null, bytes: st.size, notCheckedKind: 'limit', notChecked: `The PDF is ${Math.ceil(st.size / 1024 / 1024)} MB, over the ${Math.round(limits.maxBytes / 1024 / 1024)} MB limit, so it was not checked.` };
  }
  if (!(await acquire())) return { ok: false, reason: 'busy', error: 'Another PDF check is running; try again in a minute.' };
  let tmp = null;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-pdfcheck-'));
    const copy = path.join(tmp, 'in.pdf');
    const { sha256, bytes, head } = await copyHashed(abs, copy);
    if (bytes > limits.maxBytes) return { ok: true, sha256: null, bytes, notCheckedKind: 'limit', notChecked: `The PDF is over the ${Math.round(limits.maxBytes / 1024 / 1024)} MB limit, so it was not checked.` };
    if (head.subarray(0, 5).toString('latin1') !== '%PDF-') return { ok: true, sha256, bytes, notCheckedKind: 'not-pdf', notChecked: 'The file does not start as a PDF does, so it was not checked.' };
    const [gs, prlimit] = await Promise.all([limits.text ? null : probeGs(), probePrlimit()]);
    const { lines, ended } = await runChild(copy, limits, gs, prlimit);
    if (limits.text) return assembleText(lines, ended, sha256);
    return assemble(lines, ended, { sha256, bytes, limits, gs, durationMs: Date.now() - t0 });
  } finally {
    release();
    if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
}

/**
 * The child's lines as the answer: pages, items (exemptions applied, capped),
 * strings, notes, and how complete the check is. `complete`: every page read
 * and rendered to the end. `partial`: what was checked only partly, a page's
 * or the document's, each said in the panel. `transient`: it ended for a
 * reason another run may not meet (time, memory, a crash); such an answer is
 * shown but not kept as the PDF's result.
 */
function assemble(lines, ended, { sha256, bytes, limits, gs, durationMs }) {
  let pages = null;
  let rendered = 0;
  const words = [];
  const items = [];
  const notes = [];
  const partial = [];
  let strings = [];
  const exempt = new Set();
  let fatal = null;
  let done = false;
  let memoryLimitBytes = null;
  for (const l of lines) {
    if (!l || typeof l !== 'object') continue;
    if (l.t === 'doc') pages = l.pages;
    else if (l.t === 'page') words.push({ n: l.n, w: l.w, h: l.h, words: l.words, order: l.order, rendered: !!l.rendered });
    else if (l.t === 'item') items.push(l);
    else if (l.t === 'note' && typeof l.text === 'string') notes.push(l.text);
    else if (l.t === 'partial' && typeof l.reason === 'string') partial.push({ ...(Number.isInteger(l.page) ? { page: l.page } : {}), reason: l.reason, ...(l.stopped ? { stopped: true } : {}) });
    else if (l.t === 'strings' && Array.isArray(l.list)) strings = l.list;
    else if (l.t === 'exempt' && Array.isArray(l.ids)) for (const id of l.ids) exempt.add(id);
    else if (l.t === 'rendered') rendered = l.pages;
    else if (l.t === 'limits') memoryLimitBytes = Number.isFinite(l.dataBytes) ? l.dataBytes - codeRange() : null;
    else if (l.t === 'fatal') fatal = l;
    else if (l.t === 'done') done = true;
  }
  if (fatal && !words.length) {
    const kind = ['encrypted', 'limit', 'unreadable', 'memory'].includes(fatal.kind) ? fatal.kind : 'crash';
    return { ok: true, sha256, bytes, notCheckedKind: kind, notChecked: fatal.reason, transient: kind === 'crash' || kind === 'memory', memoryLimitBytes, durationMs };
  }
  const kept = items.filter((i) => !exempt.has(i.id));
  let stopped = null;
  if (!done) {
    const last = words.length ? words[words.length - 1].n : 0;
    const why = (STOP_REASON[ended] || STOP_REASON.crash)(`${Math.round(limits.timeoutMs / 1000)} s`);
    stopped = { reason: `${why}${last ? ` after page ${last}` : ' before the first page'}; what it found up to there is listed.`, afterPage: last };
    if (pages && last < Math.min(pages, limits.maxPages)) partial.push({ reason: `Pages ${last + 1} to ${Math.min(pages, limits.maxPages)} were not checked (${why.toLowerCase()}).`, stopped: true });
  }
  const checkedPages = words.length;
  const complete = done && !partial.length && checkedPages === pages;
  return {
    ok: true,
    sha256,
    bytes,
    pages,
    checkedPages,
    renderedPages: rendered || words.filter((p) => p.rendered).length,
    dpi: DPI,
    renderer: gs ? `Ghostscript ${gs}` : null,
    limits,
    // the data limit the check process ran under, as the kernel reported it (null: not Linux, or uncapped)
    memoryLimitBytes,
    complete,
    partial,
    transient: !done || partial.some((p) => p.stopped),
    stopped,
    notes,
    words,
    items: kept.slice(0, MAX_ITEMS).map(({ t, id, ...rest }) => rest),
    truncated: kept.length > MAX_ITEMS,
    strings,
    durationMs,
  };
}

/** The answer to `text: true`: the text by page, and whether that is all of it. */
function assembleText(lines, ended, sha256) {
  const text = lines.filter((l) => l && l.t === 'text' && typeof l.text === 'string').map((l) => ({ n: l.n, text: l.text }));
  const pages = lines.find((l) => l && l.t === 'doc')?.pages ?? null;
  const why = lines.find((l) => l && (l.t === 'fatal' || l.t === 'partial'))?.reason;
  const complete = !ended && !why && text.length === pages && lines.some((l) => l && l.t === 'done');
  return { ok: true, sha256, pages, text, complete, ...(complete ? {} : { notChecked: why ?? STOP_REASON[ended]?.('its time') ?? 'The text of the PDF could not be read.' }) };
}

module.exports = { check, info, locatePdfjs, probeGs, probePrlimit, assemble, pdfInProject, copyHashed, DPI, CEILING, DEFAULTS };
