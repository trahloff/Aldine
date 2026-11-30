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

const CHILD = path.join(__dirname, 'pdfcheck-child.js');
/** Hard ceilings: the app server's settings are clamped to these. */
const CEILING = { maxBytes: 200 * 1024 * 1024, maxPages: 2000, timeoutMs: 300_000 };
const DEFAULTS = { maxBytes: 50 * 1024 * 1024, maxPages: 300, timeoutMs: 60_000 };
const DPI = 100;
/** Pixels per rendered page: a page larger than this at DPI is checked by attributes only. */
const MAX_PIXELS = Number(process.env.PDF_CHECK_MAX_PIXELS || 12_000_000);
const HEAP_MB = Number(process.env.PDF_CHECK_HEAP_MB || 768);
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

/** What /health reports. */
async function info() {
  const gs = await probeGs();
  return { available: !!locatePdfjs(), renderer: gs ? `ghostscript ${gs}` : null, dpi: DPI };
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
function runChild(file, limits, gs) {
  return new Promise((resolve) => {
    const lines = [];
    let bytes = 0;
    let rest = '';
    let ended = null;
    const budgetMs = Math.max(1000, limits.timeoutMs - 3000);
    const args = [`--max-old-space-size=${HEAP_MB}`, CHILD, JSON.stringify({
      file, pdfjs: locatePdfjs(), gs: gs ? 'gs' : null, dpi: DPI, maxPages: limits.maxPages, maxPixels: MAX_PIXELS, budgetMs,
    })];
    const child = spawn(process.execPath, args, { cwd: path.dirname(file), detached: true, stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: path.dirname(file) } });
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

/**
 * Checks the PDF at `pdf` (project-relative) of `projectDir`, whose absolute
 * path `absDir` the caller resolved. `limits`: { maxBytes, maxPages,
 * timeoutMs } from the app server's settings, clamped to CEILING.
 */
async function check(absDir, body) {
  const t0 = Date.now();
  if (!locatePdfjs()) return { ok: false, reason: 'unavailable', error: 'pdf.js is not installed beside the compiler' };
  const limits = {
    maxBytes: clamp(body.maxBytes, DEFAULTS.maxBytes, CEILING.maxBytes),
    maxPages: Math.floor(clamp(body.maxPages, DEFAULTS.maxPages, CEILING.maxPages)),
    timeoutMs: clamp(body.timeoutMs, DEFAULTS.timeoutMs, CEILING.timeoutMs),
  };
  const { abs, st } = pdfInProject(absDir, body.pdf);
  if (st.size > limits.maxBytes) {
    return { ok: true, sha256: null, bytes: st.size, notChecked: `The PDF is ${Math.ceil(st.size / 1024 / 1024)} MB, over the ${Math.round(limits.maxBytes / 1024 / 1024)} MB limit, so it was not checked.` };
  }
  if (!(await acquire())) return { ok: false, reason: 'busy', error: 'Another PDF check is running; try again in a minute.' };
  let tmp = null;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-pdfcheck-'));
    const copy = path.join(tmp, 'in.pdf');
    const buf = fs.readFileSync(abs);
    if (buf.length > limits.maxBytes) return { ok: true, sha256: null, bytes: buf.length, notChecked: `The PDF is over the ${Math.round(limits.maxBytes / 1024 / 1024)} MB limit, so it was not checked.` };
    if (buf.subarray(0, 1024).indexOf('%PDF-') < 0) return { ok: true, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length, notChecked: 'The file is not a PDF.' };
    fs.writeFileSync(copy, buf);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const gs = await probeGs();
    const { lines, ended } = await runChild(copy, limits, gs);
    return assemble(lines, ended, { sha256, bytes: buf.length, limits, gs, durationMs: Date.now() - t0 });
  } finally {
    release();
    if (tmp) { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ } }
  }
}

/** The child's lines as the answer: pages, items (exemptions applied, capped), strings, notes. */
function assemble(lines, ended, { sha256, bytes, limits, gs, durationMs }) {
  let pages = null;
  let rendered = 0;
  const words = [];
  const items = [];
  const notes = [];
  let strings = [];
  const exempt = new Set();
  let fatal = null;
  let done = false;
  for (const l of lines) {
    if (!l || typeof l !== 'object') continue;
    if (l.t === 'doc') pages = l.pages;
    else if (l.t === 'page') words.push({ n: l.n, w: l.w, h: l.h, words: l.words, order: l.order, rendered: !!l.rendered, capped: !!l.capped });
    else if (l.t === 'item') items.push(l);
    else if (l.t === 'note' && typeof l.text === 'string') notes.push(l.text);
    else if (l.t === 'strings' && Array.isArray(l.list)) strings = l.list;
    else if (l.t === 'exempt' && Array.isArray(l.ids)) for (const id of l.ids) exempt.add(id);
    else if (l.t === 'rendered') rendered = l.pages;
    else if (l.t === 'fatal') fatal = l.reason;
    else if (l.t === 'done') done = true;
  }
  if (fatal && !words.length) return { ok: true, sha256, bytes, notChecked: fatal };
  const kept = items.filter((i) => !exempt.has(i.id));
  let stopped = null;
  if (!done) {
    const last = words.length ? words[words.length - 1].n : 0;
    const why = (STOP_REASON[ended] || STOP_REASON.crash)(`${Math.round(limits.timeoutMs / 1000)} s`);
    stopped = { reason: `${why}${last ? ` after page ${last}` : ' before the first page'}; what it found up to there is listed.`, afterPage: last };
  }
  return {
    ok: true,
    sha256,
    bytes,
    pages,
    checkedPages: words.length,
    renderedPages: rendered || words.filter((p) => p.rendered).length,
    dpi: DPI,
    renderer: gs ? `Ghostscript ${gs}` : null,
    limits,
    stopped,
    notes,
    words,
    items: kept.slice(0, MAX_ITEMS).map(({ t, id, ...rest }) => rest),
    truncated: kept.length > MAX_ITEMS,
    strings,
    durationMs,
  };
}

module.exports = { check, info, locatePdfjs, probeGs, assemble, pdfInProject, DPI, CEILING, DEFAULTS };
