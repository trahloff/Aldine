/**
 * Confines every program the service runs on a project's files to that
 * project. All projects lie in one volume and all programs run as one user,
 * and TeX's own limits do not hold: LuaTeX's io.open and lfs.dir never ask
 * openin_any, biber is no TeX program, and pdfTeX in TeX Live 2026 reads
 * absolute paths with openin_any=p set. So the kernel decides: each program
 * starts through sandbox.pl, which applies a Landlock policy first.
 *
 * A confined program reads the system folders and what its caller names, and
 * writes only what its caller names. HOME and TMPDIR are a directory of its
 * own (openRun), or a cache one project fills would be read by the next.
 *
 * COMPILE_SANDBOX: `auto` (default) confines when the kernel has Landlock
 * (Linux 5.13 or later, switched on) and otherwise runs unconfined, says so
 * in the log and at GET /health; `require` refuses to run anything
 * unconfined; `off` never confines.
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const LAUNCHER = path.join(__dirname, 'sandbox.pl');
const MODE = { off: 'off', require: 'require' }[process.env.COMPILE_SANDBOX] || 'auto';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.resolve(__dirname, '../../.data'));
/** Programs, libraries, TeX Live, fonts and their caches. Not /proc, /tmp or /dev/shm: other projects' runs show there. */
const SYSTEM = ['/usr', '/bin', '/sbin', '/lib', '/lib64', '/etc', '/opt', '/var/lib', '/var/cache', '/dev/urandom', '/dev/random', '/dev/zero'];
/** Folders an operator mounts elsewhere (fonts, a texmf tree), colon-separated. */
const EXTRA = (process.env.COMPILE_SANDBOX_READ || '').split(':').filter((p) => path.isAbsolute(p));
/** What the service's own HOME may hold for TeX; the rest of it stays closed. */
const HOME = process.env.HOME || '/tmp';
const HOME_READ = ['texmf', '.fonts', '.local/share/fonts', '.cache/fontconfig'].map((p) => path.join(HOME, p));

const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const holds = (dir, p) => p === dir || p.startsWith(dir === '/' ? '/' : dir + path.sep);

/**
 * `paths` without the data directory: a path inside it is dropped, and one
 * that holds it is replaced by its other entries, because a Landlock rule
 * covers everything below its path and nothing can be taken out again.
 */
function withoutData(paths, dataDir = DATA_DIR) {
  const data = real(dataDir) || dataDir;
  const out = new Set();
  const add = (p) => {
    const abs = real(p);
    if (!abs || holds(data, abs)) return;
    if (!holds(abs, data)) { out.add(abs); return; }
    for (const name of fs.readdirSync(abs)) add(path.join(abs, name));
  };
  for (const p of paths) add(p);
  return [...out];
}

let systemReads = null;
/** TeX Live's root and TEXMFVAR as installed, from kpsewhich; empty without it. */
let tex = { root: '', varDir: '' };

function kpse(name) {
  const r = spawnSync('kpsewhich', [`-var-value=${name}`], { encoding: 'utf8', timeout: 10_000 });
  return r.status === 0 && path.isAbsolute(r.stdout.trim()) ? r.stdout.trim() : '';
}

const launcherArgs = (read, write) => [
  LAUNCHER, '--arch', process.arch,
  ...read.flatMap((p) => ['--read', p]),
  ...[...write, '/dev/null'].flatMap((p) => ['--write', p]),
  '--',
];

let state = null;
/**
 * Whether programs run confined: { mode, available, error? }. Decided once,
 * by confining `cat` and having it fail on a file it may not read: a kernel
 * that accepts the policy and does not enforce it counts as without.
 */
function status() {
  if (state) return state;
  if (MODE === 'off') return (state = { mode: MODE, available: false, error: 'switched off (COMPILE_SANDBOX=off)' });
  if (process.platform !== 'linux') return (state = { mode: MODE, available: false, error: 'needs Linux' });
  tex = { root: kpse('TEXMFROOT'), varDir: kpse('TEXMFVAR') };
  systemReads = withoutData([...SYSTEM, ...EXTRA, ...HOME_READ, ...(tex.root ? [tex.root] : []), ...(tex.varDir ? [tex.varDir] : [])]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-sandbox-'));
  try {
    for (const name of ['open', 'closed']) {
      fs.mkdirSync(path.join(dir, name));
      fs.writeFileSync(path.join(dir, name, 'f'), 'readable');
    }
    const cat = (name) => spawnSync('perl', [...launcherArgs([...systemReads, path.join(dir, 'open')], []), 'cat', path.join(dir, name, 'f')], { encoding: 'utf8', timeout: 10_000 });
    const allowed = cat('open');
    if (allowed.status !== 0 || allowed.stdout !== 'readable') {
      return (state = { mode: MODE, available: false, error: String(allowed.error || allowed.stderr || `exit ${allowed.status}`).trim().split('\n')[0].replace(/^Aldine sandbox: /, '') });
    }
    if (cat('closed').stdout.includes('readable')) return (state = { mode: MODE, available: false, error: 'the kernel accepts the policy and does not enforce it' });
    return (state = { mode: MODE, available: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const REFUSED = 'This compiler cannot keep projects apart on this server, and COMPILE_SANDBOX=require forbids typesetting without that';

function onPath(cmd) {
  if (cmd.includes('/')) return true;
  return (process.env.PATH || '').split(path.delimiter).some((d) => { try { fs.accessSync(path.join(d, cmd), fs.constants.X_OK); return true; } catch { return false; } });
}

/**
 * [program, arguments] that run `cmd` confined: `read` and `write` name the
 * paths it may open besides the system's. A program that is not installed
 * comes back as it is, so that its caller still sees ENOENT. Throws when
 * confinement is required and not to be had.
 */
function command(cmd, args, { read = [], write = [] } = {}) {
  const s = status();
  if (!s.available) {
    if (s.mode === 'require') throw new Error(`${REFUSED} (${s.error})`);
    return [cmd, args];
  }
  if (!onPath(cmd)) return [cmd, args];
  return ['perl', [...launcherArgs([...systemReads, ...read], write), cmd, ...args]];
}

/**
 * A private directory for one run, to be named in `write`: its HOME and
 * TMPDIR, removed by closeRun. Unconfined runs keep the service's own HOME.
 */
function openRun(base = os.tmpdir()) {
  if (!status().available) return null;
  const dir = fs.mkdtempSync(path.join(base, 'aldine-run-'));
  fs.mkdirSync(path.join(dir, 'home', '.cache'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'));
  // What the image or the operator put into HOME is still found, read-only.
  for (const p of ['.fonts', '.local', '.cache/fontconfig']) {
    if (fs.existsSync(path.join(HOME, p))) fs.symlinkSync(path.join(HOME, p), path.join(dir, 'home', p));
  }
  return dir;
}
function closeRun(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

/** The environment that goes with openRun's directory. */
function runEnv(dir) {
  if (!dir) return { HOME };
  const tmp = path.join(dir, 'tmp');
  return { HOME: path.join(dir, 'home'), TEXMFHOME: process.env.TEXMFHOME || path.join(HOME, 'texmf'), TMPDIR: tmp, TMP: tmp, TEMP: tmp };
}

/**
 * TEXMFVAR for a project: LuaLaTeX's font cache and generated bitmap fonts,
 * kept in the project's output directory so that the next run finds them.
 * It starts as a copy of the image's font database, which takes LuaLaTeX
 * about 12 s to build.
 */
function texmfVar(outAbs) {
  if (!status().available) return {};
  const name = `.texmf-var-${path.basename(tex.root) || 'tex'}`;
  const dir = path.join(outAbs, name);
  if (!fs.existsSync(dir)) {
    const tmp = fs.mkdtempSync(path.join(outAbs, `${name}.`));
    try {
      const seed = path.join(tex.varDir, 'luatex-cache');
      if (tex.varDir && fs.existsSync(seed)) fs.cpSync(seed, path.join(tmp, 'luatex-cache'), { recursive: true });
    } catch { /* an unreadable seed costs the time to build the database */ }
    try { fs.renameSync(tmp, dir); } catch (e) { fs.rmSync(tmp, { recursive: true, force: true }); if (!fs.existsSync(dir)) throw e; }
  }
  return { TEXMFVAR: dir };
}

/**
 * Brings the font cache in the service's HOME up to date, once per start and
 * in the background, by typesetting a document of our own. Confined runs
 * read that cache and cannot repair it, and it is stale on every fresh
 * container: image layers keep whole-second timestamps, the cache has the
 * fractions. Without it each XeLaTeX run reads every font again (about 10 s).
 * It also takes in fonts the operator mounted.
 */
function warmFonts() {
  if (!status().available || !onPath('xelatex')) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-fonts-'));
  const done = () => fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, 'w.tex'), '\\documentclass{article}\\usepackage{fontspec}\\begin{document}x\\end{document}\n');
  const child = spawn('nice', ['-n', '10', 'xelatex', '-interaction=batchmode', '-no-shell-escape', 'w.tex'], { cwd: dir, stdio: 'ignore', timeout: 180_000 });
  child.on('error', done);
  child.on('close', done);
}

module.exports = { warmFonts, command, status, openRun, closeRun, runEnv, texmfVar, withoutData };
