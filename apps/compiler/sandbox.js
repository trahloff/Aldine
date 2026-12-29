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
const MODE = (process.env.COMPILE_SANDBOX || 'auto').trim().toLowerCase();
// A misspelt "require" must not quietly mean "auto".
if (!['auto', 'require', 'off'].includes(MODE)) throw new Error(`COMPILE_SANDBOX is ${JSON.stringify(process.env.COMPILE_SANDBOX)}; use auto, require or off`);
/** Never readable, wherever they lie: the projects, and in a checkout the app's keys and accounts. */
const CLOSED = [process.env.DATA_DIR || path.resolve(__dirname, '../../.data'), process.env.META_DIR || path.resolve(__dirname, '../../.secrets')].map((p) => path.resolve(p));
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
 * `paths` without the `closed` directories: a path inside one is dropped, and
 * a path that holds one is replaced by its other entries, because a Landlock
 * rule covers everything below its path and nothing can be taken out again.
 */
function without(paths, closed = CLOSED) {
  const shut = closed.map((p) => real(p) || p);
  const out = new Set();
  const add = (p) => {
    const abs = real(p);
    if (!abs || shut.some((d) => holds(d, abs))) return;
    if (!shut.some((d) => holds(abs, d))) { out.add(abs); return; }
    let names = [];
    try { names = fs.readdirSync(abs); } catch { /* may be entered, not listed: nothing of it is readable then */ }
    for (const name of names) add(path.join(abs, name));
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

/** Where the programs lie: their folders on PATH, and those they are linked from. */
function toolDirs() {
  const out = new Set();
  for (const tool of ['latexmk', 'pdflatex', 'biber', 'perl', 'gs', 'synctex', 'latexindent', 'latexdiff', 'prlimit']) {
    const at = whereis(tool);
    if (at) for (const p of [at, real(at)]) out.add(path.dirname(p));
  }
  return [...out];
}

let state = null;
/**
 * Whether programs run confined: { mode, available, abi?, error? }. Decided
 * by confining `cat`, which must fail on a file it may not read (a kernel
 * that accepts the policy and does not enforce it counts as without), and by
 * starting latexmk confined. A probe that ran out of time, on a busy host
 * for one, says nothing about the kernel: it is tried again, and again at
 * the next use, never remembered.
 */
function status() {
  if (state) return state;
  for (let attempt = 0; ; attempt++) {
    const s = probe();
    if (!s.undecided) return (state = s);
    if (attempt === 2) return { mode: MODE, available: false, error: s.error };
  }
}

/** What status() decided, for another process of this service (live.js); null while undecided. */
const decided = () => (status() && state ? { state, tex, systemReads } : null);
function adopt(d) { ({ state, tex, systemReads } = d); }

function probe() {
  const no = (error) => ({ mode: MODE, available: false, error });
  if (MODE === 'off') return no('switched off (COMPILE_SANDBOX=off)');
  if (process.platform !== 'linux') return no('needs Linux');
  const opts = { encoding: 'utf8', timeout: 20_000 };
  const kernel = spawnSync('perl', [LAUNCHER, '--arch', 'abi'], opts);
  if (kernel.error || kernel.signal) return { ...no(String(kernel.error || kernel.signal)), undecided: kernel.error?.code !== 'ENOENT' };
  const abi = Number(kernel.stdout);
  if (!abi) return no('no Landlock in this kernel or container');
  tex = { root: kpse('TEXMFROOT'), varDir: kpse('TEXMFVAR') };
  systemReads = without([...SYSTEM, ...EXTRA, ...HOME_READ, ...toolDirs(), ...(tex.root ? [tex.root] : []), ...(tex.varDir ? [tex.varDir] : [])]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-sandbox-'));
  try {
    for (const name of ['open', 'closed']) {
      fs.mkdirSync(path.join(dir, name));
      fs.writeFileSync(path.join(dir, name, 'f'), 'readable');
    }
    const confined = (...cmd) => spawnSync('perl', [...launcherArgs([...systemReads, path.join(dir, 'open')], []), ...cmd], { ...opts, cwd: '/' });
    const why = (r) => String(r.error || r.stderr || r.signal || `exit ${r.status}`).trim().split('\n')[0].replace(/^Aldine sandbox: /, '');
    const allowed = confined('cat', path.join(dir, 'open', 'f'));
    const refused = confined('cat', path.join(dir, 'closed', 'f'));
    const latexmk = whereis('latexmk') ? confined('latexmk', '--version') : { status: 0 };
    for (const r of [allowed, refused, latexmk]) if (r.error || r.signal) return { ...no(why(r)), undecided: true };
    if (allowed.status !== 0 || allowed.stdout !== 'readable') return no(why(allowed));
    if (refused.status === 0 || refused.stdout.includes('readable')) return no('the kernel accepts the policy and does not enforce it');
    if (latexmk.status !== 0) return no(`latexmk does not start confined (${why(latexmk)}): name the folders it needs in COMPILE_SANDBOX_READ`);
    return { mode: MODE, available: true, abi };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const REFUSED = 'This compiler cannot keep projects apart on this server, and COMPILE_SANDBOX=require forbids typesetting without that';

/** What the log says at start when typesets are not confined. */
const warning = (s) => (s.mode === 'require'
  ? `nothing is typeset, because this server cannot keep projects apart (${s.error}) and COMPILE_SANDBOX=require forbids typesetting without that. See docs/SANDBOX.md.`
  : `typesets run unconfined, so a document can read every project on this server: ${s.error}. Fine when everyone with access may read every project; otherwise see docs/SANDBOX.md.`);

/** The file a command name runs, or null when it is not installed. */
function whereis(cmd) {
  if (cmd.includes('/')) return cmd;
  for (const d of (process.env.PATH || '').split(path.delimiter)) {
    const at = path.join(d, cmd);
    try { fs.accessSync(at, fs.constants.X_OK); return at; } catch { /* the next folder */ }
  }
  return null;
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
  if (!whereis(cmd)) return [cmd, args];
  return ['perl', [...launcherArgs([...systemReads, ...read], write), cmd, ...args]];
}

/**
 * A private directory for one run, to be named in `write`: its HOME and
 * TMPDIR, removed by closeRun. Unconfined runs keep the service's own HOME.
 */
function openRun(base = os.tmpdir()) {
  if (!status().available) return null;
  const dir = fs.mkdtempSync(path.join(base, `aldine-run-${process.pid}-`));
  fillHome(dir);
  return dir;
}
/** The two folders runEnv names. What the image or the operator put into HOME is still found, read-only. */
function fillHome(dir) {
  fs.mkdirSync(path.join(dir, 'home', '.cache'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tmp'));
  for (const p of ['.fonts', '.local', '.cache/fontconfig']) {
    if (fs.existsSync(path.join(HOME, p))) fs.symlinkSync(path.join(HOME, p), path.join(dir, 'home', p));
  }
}
function closeRun(dir) {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * At the service's start: removes the run directories of one that was killed.
 * A process id that is this one's is of an earlier life of the container. One
 * that is in use may be another compiler's on this machine, and stays.
 */
function sweepRuns(base = os.tmpdir()) {
  const inUse = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  for (const name of fs.readdirSync(base)) {
    const pid = Number(/^aldine-run-(\d+)-/.exec(name)?.[1]);
    if (!pid || (pid !== process.pid && inUse(pid))) continue;
    try { fs.rmSync(path.join(base, name), { recursive: true, force: true }); } catch (e) { console.warn(`[compiler] could not remove ${name}: ${e.message}`); }
  }
}

/** The environment that goes with openRun's directory. */
function runEnv(dir) {
  if (!dir) return { HOME };
  const tmp = path.join(dir, 'tmp');
  return { HOME: path.join(dir, 'home'), TEXMFHOME: process.env.TEXMFHOME || path.join(HOME, 'texmf'), TMPDIR: tmp, TMP: tmp, TEMP: tmp };
}

const varDirOf = (outAbs) => path.join(outAbs, `.texmf-var-${path.basename(tex.root) || 'tex'}`);

/** A larger font cache is not carried. */
const CARRY_FILES = 20_000;
const CARRY_BYTES = 512 * 1024 * 1024;

/**
 * Copies what the font cache at `fromOut` has and the one at `toOut` lacks,
 * between output directories of one project and its throwaway copies: a cache
 * is code to LuaTeX, so no other project may get it. Links stay behind, and
 * another typeset may be reading or filling either one.
 */
function carryFonts(fromOut, toOut) {
  if (!status().available) return;
  const files = [];
  let bytes = 0;
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(varDirOf(fromOut), rel), { withFileTypes: true })) {
      const at = path.join(rel, e.name);
      if (e.isDirectory() && !e.name.startsWith('seed.')) walk(at);
      else if (e.isFile() && !e.name.endsWith('.carried')) {
        files.push(at);
        bytes += fs.lstatSync(path.join(varDirOf(fromOut), at)).size;
        if (files.length > CARRY_FILES || bytes > CARRY_BYTES) throw new Error('too large');
      }
    }
  };
  // without it the only cost is the time to build one
  try {
    walk('');
    for (const f of files) {
      const to = path.join(varDirOf(toOut), f);
      if (fs.lstatSync(to, { throwIfNoEntry: false })) continue;
      fs.mkdirSync(path.dirname(to), { recursive: true });
      const part = `${to}.${process.pid}.carried`;
      fs.copyFileSync(path.join(varDirOf(fromOut), f), part, fs.constants.COPYFILE_EXCL);
      fs.renameSync(part, to);
    }
  } catch { /* none there, or it is gone */ }
}

/**
 * TEXMFVAR for a project: LuaLaTeX's font cache and generated bitmap fonts,
 * kept in the project's output directory so that the next run finds them.
 * LuaLaTeX's starts as a copy of the image's, whose font database takes
 * about 12 s to build.
 */
function texmfVar(outAbs, lua) {
  if (!status().available) return {};
  const dir = varDirOf(outAbs);
  fs.mkdirSync(dir, { recursive: true });
  const seed = path.join(tex.varDir || '/nonexistent', 'luatex-cache');
  const cache = path.join(dir, 'luatex-cache');
  if (lua && !fs.existsSync(cache) && fs.existsSync(seed)) {
    const tmp = fs.mkdtempSync(path.join(dir, 'seed.'));
    // Whole or not at all; without it the only cost is the time to build one.
    try { fs.cpSync(seed, tmp, { recursive: true }); fs.renameSync(tmp, cache); } catch { fs.rmSync(tmp, { recursive: true, force: true }); }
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
  if (!status().available || !whereis('xelatex')) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-fonts-'));
  const done = () => fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, 'w.tex'), '\\documentclass{article}\\usepackage{fontspec}\\begin{document}x\\end{document}\n');
  const child = spawn('nice', ['-n', '10', 'xelatex', '-interaction=batchmode', '-no-shell-escape', 'w.tex'], { cwd: dir, stdio: 'ignore', timeout: 180_000 });
  child.on('error', done);
  child.on('close', done);
}

module.exports = { decided, adopt, warmFonts, command, status, openRun, closeRun, sweepRuns, fillHome, runEnv, texmfVar, carryFonts, warning, without };
