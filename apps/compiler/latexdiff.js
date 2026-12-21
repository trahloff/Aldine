/**
 * POST /latexdiff: a marked-up document of the changes between two copies of
 * a project that the app wrote into one directory under DATA_DIR.
 *
 *   { projectDir, old, new, out, added?: 'underline' | 'bold', deleted?: 'struck' | 'hidden' } ->
 *     { ok: true } | { ok: false, reason, error }
 *   reason: 'unavailable' | 'invalid' | 'busy' | 'timeout' | 'failed'
 *
 * `old`, `new` and `out` are paths inside projectDir. latexdiff reads the two
 * files and nothing else: the app flattens each version itself, because
 * --flatten would follow \input paths out of the project, and TeX's read
 * restrictions do not bind latexdiff. The answer is written to `out`; the
 * app then typesets `out` like any document.
 * --encoding is always given: without it latexdiff needs Encode::Locale for
 * some options, and the project's bytes are taken as UTF-8 either way. The
 * request picks only the two styles below; no option of latexdiff's own
 * reaches its command line.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const sandbox = require('./sandbox.js');

const TIMEOUT_MS = Number(process.env.LATEXDIFF_TIMEOUT_MS || 120_000);
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_LATEXDIFFS || 2);
/** latexdiff's answer is the document twice over at most; past this it is killed. */
const MAX_OUT = Number(process.env.LATEXDIFF_MAX_BYTES || 64 * 1024 * 1024);

/** latexdiff defines its macros with \providecommand, so these, set first, win. */
const ADDED = {
  underline: '\\providecommand{\\DIFadd}[1]{{\\protect\\color{blue}\\uwave{#1}}}',
  bold: '\\providecommand{\\DIFadd}[1]{{\\protect\\color{blue}\\textbf{#1}}}',
};
const DELETED = {
  struck: '\\providecommand{\\DIFdel}[1]{{\\protect\\color{red}\\sout{#1}}}',
  hidden: '\\providecommand{\\DIFdel}[1]{}\n\\providecommand{\\DIFdelincludegraphics}[2][]{}',
};
const MARKER = '%DIF PREAMBLE EXTENSION ADDED BY LATEXDIFF';

let running = 0;

/** The style lines go right after latexdiff's own marker, before its definitions. */
function applyStyle(text, added = 'underline', deleted = 'struck') {
  const at = text.indexOf(MARKER);
  if (at < 0) return null;
  const end = text.indexOf('\n', at);
  const lines = ['\\RequirePackage[normalem]{ulem}', '\\RequirePackage{color}', ADDED[added], DELETED[deleted]]
    .map((l) => l.split('\n').map((x) => `${x} %DIF PREAMBLE`).join('\n'));
  return `${text.slice(0, end + 1)}${lines.join('\n')}\n${text.slice(end + 1)}`;
}

/** A path inside dir, or null. */
function inside(dir, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return null;
  const abs = path.resolve(dir, rel);
  return abs.startsWith(dir + path.sep) ? abs : null;
}

function runLatexdiff(args, cwd) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(...sandbox.command('latexdiff', args, { read: [cwd] }), { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' } });
    } catch (err) { resolve({ code: -2, out: Buffer.alloc(0), err: String(err) }); return; }
    const chunks = [];
    let size = 0;
    let err = '';
    let killed = null;
    const kill = (why) => { killed = why; try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } };
    const timer = setTimeout(() => kill('timeout'), TIMEOUT_MS);
    child.stdout.on('data', (d) => { size += d.length; if (size > MAX_OUT) { if (!killed) kill('too-large'); return; } chunks.push(d); });
    child.stderr.on('data', (d) => { if (err.length < 16_384) err += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -2, out: Buffer.alloc(0), err: String(e), killed }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(chunks), err, killed }); });
  });
}

/** The first line of latexdiff's complaint a person can act on. */
function firstComplaint(err) {
  const line = err.split('\n').map((l) => l.trim()).find((l) => l && !/^WARNING|^\s*In many cases|^\s*This often indicates/i.test(l));
  return line ? line.slice(0, 300) : 'latexdiff stopped without saying why';
}

async function diff(body, projectRoot) {
  let dir;
  try { dir = projectRoot(body && body.projectDir); } catch (err) { return { ok: false, reason: 'invalid', error: String(err.message || err) }; }
  const oldAbs = inside(dir, body.old);
  const newAbs = inside(dir, body.new);
  const outAbs = inside(dir, body.out);
  if (!oldAbs || !newAbs || !outAbs || !/\.tex$/i.test(outAbs)) return { ok: false, reason: 'invalid', error: 'old, new and out must be paths inside projectDir, out a .tex file' };
  const added = body.added === undefined ? 'underline' : body.added;
  const deleted = body.deleted === undefined ? 'struck' : body.deleted;
  if (!Object.hasOwn(ADDED, added) || !Object.hasOwn(DELETED, deleted)) return { ok: false, reason: 'invalid', error: 'unknown style' };
  if (running >= MAX_CONCURRENT) return { ok: false, reason: 'busy', error: 'Too many comparisons at once; try again in a moment' };
  running++;
  try {
    // ./ in front: a name starting with "-" stays a file, not an option
    const args = ['--encoding=utf8', '--type=UNDERLINE', `./${path.relative(dir, oldAbs)}`, `./${path.relative(dir, newAbs)}`];
    const r = await runLatexdiff(args, dir);
    if (r.code === -2 && /ENOENT/.test(r.err)) return { ok: false, reason: 'unavailable', error: 'latexdiff is not installed in the typesetting service' };
    if (r.killed === 'timeout') return { ok: false, reason: 'timeout', error: `Comparing the two versions took longer than ${Math.round(TIMEOUT_MS / 1000)} seconds` };
    if (r.killed === 'too-large') return { ok: false, reason: 'failed', error: 'The marked-up document grew too large' };
    if (r.code !== 0) return { ok: false, reason: 'failed', error: firstComplaint(r.err.split(dir + path.sep).join('')) };
    const styled = applyStyle(r.out.toString('utf8'), added, deleted);
    if (styled === null) return { ok: false, reason: 'failed', error: 'latexdiff found no \\begin{document} to mark up' };
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, styled);
    return { ok: true };
  } finally {
    running--;
  }
}

module.exports = { diff, applyStyle, inside, firstComplaint };
