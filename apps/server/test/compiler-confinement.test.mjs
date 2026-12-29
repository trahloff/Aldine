/**
 * Typesets are confined to their project by the kernel (apps/compiler/sandbox.js).
 *
 * - `without` leaves the data directory out of every path a run may read
 *   (runs everywhere).
 * - On Linux with Landlock, the real compiler with a hostile stand-in for
 *   latexmk: it cannot read, list or write another project, nor make a link
 *   or a FIFO in its own; it can write its own project, HOME and TMPDIR,
 *   which no later run sees.
 * - COMPILE_SANDBOX=require typesets nothing where confinement is missing.
 *
 * What TeX, biber and bibtex themselves reach is tried in the compiler image
 * by scripts/smoke-compiler.mjs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compiler = path.resolve(here, '../../compiler');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-confinement-')));
const dataDir = path.join(tmp, 'data');
// the compiler's own: another one on this machine has run directories too
const runs = path.join(tmp, 'runs');
fs.mkdirSync(runs);
const children = [];
delete process.env.COMPILE_SANDBOX;
const { without, status } = createRequire(import.meta.url)(path.join(compiler, 'sandbox.js'));

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
async function start(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(compiler, 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, TMPDIR: runs, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 30_000).unref();
  });
  const url = `http://127.0.0.1:${port}`;
  return {
    health: async () => (await fetch(`${url}/health`)).json(),
    compile: async (projectDir) => {
      const res = await fetch(`${url}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir }) });
      return { status: res.status, body: await res.json() };
    },
  };
}
const project = (name, text) => {
  const dir = path.join(dataDir, 'projects', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.tex'), text);
  return dir;
};

try {
  // ---- the data directory is never among the readable paths ----
  const tree = path.join(tmp, 'tree');
  for (const d of ['srv/data/projects', 'srv/app/lib', 'usr']) fs.mkdirSync(path.join(tree, d), { recursive: true });
  const data = path.join(tree, 'srv/data');
  eq(without([path.join(tree, 'usr')], [data]), [path.join(tree, 'usr')], 'a path beside the data directory stays');
  eq(without([tree], [data]).sort(), [path.join(tree, 'srv/app'), path.join(tree, 'usr')], 'a path that holds the data directory becomes its other entries');
  eq(without([data, path.join(data, 'projects')], [data]), [], 'the data directory and what is in it are dropped');
  fs.symlinkSync(data, path.join(tree, 'usr/link'));
  eq(without([path.join(tree, 'usr/link'), path.join(tree, 'missing')], [data]), [], 'so are a link to it and a missing path');

  // ---- a misspelt setting stops the service instead of meaning auto ----
  await start({ COMPILE_SANDBOX: 'required' }).then(() => check(false, 'an unknown COMPILE_SANDBOX must not start'), (e) => check(/exited early/.test(e.message), `it does not start (got ${e.message})`));

  const victim = project('victim', 'VICTIM-SECRET\n');
  const mine = project('mine', 'MINE\n');
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  // Each line of its output says what worked.
  fs.writeFileSync(path.join(bin, 'latexmk'), `#!/bin/sh
[ "$1" = --version ] && exit 0
cat '${victim}/main.tex' ../victim/main.tex 2>/dev/null
ls '${dataDir}/projects' 2>/dev/null | sed 's/^/LISTED /'
(echo x > '${victim}/planted') 2>/dev/null && echo PLANTED
(echo x >> '${victim}/main.tex') 2>/dev/null && echo APPENDED
rm -f '${victim}/main.tex' 2>/dev/null
ln -s '${victim}/main.tex' link 2>/dev/null && echo SYMLINKED
ln '${victim}/main.tex' hard 2>/dev/null && echo HARDLINKED
mkfifo .aldine-out/main.log 2>/dev/null && echo FIFO
cat main.tex
echo own > written && cat written
[ -e "$HOME/mark" ] && echo HOME-SHARED
echo x > "$HOME/mark" && echo HOME-WRITABLE
echo x > "$TMPDIR/mark" && echo TMP-WRITABLE
ls /tmp >/dev/null 2>&1 && echo TMP-LISTED
exit 1
`, { mode: 0o755 });
  const PATH = `${bin}${path.delimiter}${process.env.PATH}`;

  if (!status().available) {
    // GitHub's Linux runners have Landlock: there a skip would hide a broken launcher.
    check(!(process.env.CI && process.platform === 'linux'), `CI must run the confined part (${status().error})`);
    const strict = await start({ PATH, COMPILE_SANDBOX: 'require' });
    const h = await strict.health();
    check(h.ok && h.sandbox.available === false && h.sandbox.mode === 'require', `/health says so (got ${JSON.stringify(h.sandbox)})`);
    const { status: code, body } = await strict.compile('projects/mine');
    eq(code, 400, 'require: nothing is typeset unconfined');
    check(/COMPILE_SANDBOX=require/.test(body.error), `and the error says why (got ${body.error})`);
    check(!fs.existsSync(path.join(mine, 'written')), 'latexmk never ran');
    console.log(`compiler-confinement: path rules and require PASSED; confined runs SKIPPED (${status().error})`);
  } else {
    const c = await start({ PATH, COMPILE_SANDBOX_READ: bin });
    const { abi, ...confined } = (await c.health()).sandbox;
    eq(confined, { mode: 'auto', available: true }, '/health reports the confinement');
    check(abi >= 1, `and the kernel's Landlock version (got ${abi})`);
    for (const dir of ['projects', 'projects/', './projects', 'worktrees', 'worktrees/mine', 'submission-work', 'changes-work', 'template-previews', 'projects/mine/sub']) {
      const { status: code, body } = await c.compile(dir);
      eq([code, /not a project folder/.test(body.error)], [400, true], `${dir} is not one project's folder (got ${body.error})`);
    }
    for (const run of ['first', 'second']) {
      const { status: code, body } = await c.compile('projects/mine');
      eq(code, 200, `${run} run answers (${body.error ?? ''})`);
      eq(body.latexmkOutput.trim().split('\n'), ['MINE', 'own', 'HOME-WRITABLE', 'TMP-WRITABLE'], `${run} run: its own project, HOME and TMPDIR, and nothing else`);
    }
    eq(fs.readdirSync(victim), ['main.tex'], 'nothing was planted in the other project');
    eq(fs.readFileSync(path.join(victim, 'main.tex'), 'utf8'), 'VICTIM-SECRET\n', 'and its file is unchanged');
    eq(fs.readdirSync(runs).filter((n) => n.startsWith('aldine-run-')), [], 'the run directories are gone');
    console.log('compiler-confinement: PASSED');
  }
} finally {
  for (const c of children) c.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
