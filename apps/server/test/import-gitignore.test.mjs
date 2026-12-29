/**
 * A ZIP's own .gitignore survives the import byte for byte, and:
 *  - with one, every file of the ZIP is in history, also those the .gitignore names, so
 *    other branches, the ZIP download and a duplicate have them too
 *  - it holds for files made later, as in git
 *  - no .gitignore, `!*` in the root or a subfolder included, gets typeset
 *    output committed (the compiler's own .gitignore in the output directory)
 *  - an output directory that is a link to a source folder gets none
 *  - a ZIP without one gets Aldine's
 *
 * The real compiler script typesets, with a stand-in for latexmk on PATH.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { buildZip } from './zip.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-import-ignore-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'secrets');
process.env.CACHE_DIR = path.join(tmp, 'cache');
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const { default: Fastify } = await import('fastify');
const { initDb, closeDb } = await import('../src/db/index.ts');
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
await initDb();
const app = Fastify({ bodyLimit: 32 * 1024 * 1024 });
await registerRoutes(app);
await app.ready();

const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'latexmk'), `#!/bin/sh
for a in "$@"; do root="$a"; done
out="$(dirname "$root")/.aldine-out"
echo aux > "$out/main.aux"; echo '%PDF-1.5' > "$out/main.pdf"; echo log > "$out/main.log"
`, { mode: 0o755 });
const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const compiler = spawn(process.execPath, [path.resolve(here, '../../compiler/server.js')], {
  env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PORT: String(port), ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
});

const repo = (id) => path.join(process.env.DATA_DIR, 'projects', id);
const tracked = (id, rev = 'main') => execFileSync('git', ['ls-tree', '-r', '--name-only', rev], { cwd: repo(id), encoding: 'utf8' }).trim().split('\n').sort();
const importZip = async (entries) => {
  const res = await app.inject({ method: 'POST', url: '/api/projects/import', payload: { name: 'T', zipBase64: buildZip(entries).toString('base64') } });
  eq(res.statusCode, 200, `imports: ${res.body.slice(0, 200)}`);
  return res.json().id;
};
const typeset = async (id, rootFile) => {
  const res = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: `projects/${id}`, rootFile }) });
  const body = await res.json();
  check(fs.existsSync(path.join(repo(id), path.dirname(rootFile), '.aldine-out', 'main.pdf')), `typeset ${rootFile}: ${JSON.stringify(body).slice(0, 200)}`);
};
const doc = '\\documentclass{article}\\begin{document}Hi\\end{document}\n';
const figure = Buffer.from([37, 80, 68, 70, 0, 1, 2, 3]);

try {
  await new Promise((resolve, reject) => {
    compiler.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    compiler.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });

  // ---- the person's file stays, and hides nothing that came in the ZIP ----
  const own = '# mine\n.*\n*.pdf\nnotes/\n*.bak';
  const all = ['.gitignore', 'figs/plot.pdf', 'main.tex', 'notes/todo.txt'];
  const id = await importZip({ '.gitignore': own, 'main.tex': doc, 'figs/plot.pdf': figure, 'notes/todo.txt': 'todo\n' });
  eq(store.readFile(id, 'main', '.gitignore').toString(), own, 'the .gitignore is the ZIP\'s, byte for byte');
  eq(tracked(id), all, 'every file of the ZIP is in history');
  eq(await gitops.uncommittedPaths(id, 'main'), [], 'and nothing waits for a commit');
  await gitops.createBranch(id, 'draft', 'main');
  check(store.readFile(id, 'draft', 'figs/plot.pdf').equals(figure), 'another branch has the figure');

  store.writeFile(id, 'main', 'old.bak', 'x');
  store.writeFile(id, 'main', 'new.tex', 'x');
  store.writeFile(id, 'main', 'notes/todo.txt', 'done\n');
  await typeset(id, 'main.tex');
  await gitops.commitAll(id, 'main', 'later');
  eq(tracked(id), [...all, 'new.tex'].sort(), 'later files follow the .gitignore; output is not committed');
  eq(await gitops.uncommittedPaths(id, 'main'), [], 'a change to a file it names is still saved');

  const copy = await store.copyProject(await store.readMeta(id), 'Copy');
  eq(tracked(copy.id), [...all, 'new.tex'].sort(), 'a duplicate has them in history as well');

  // ---- a .gitignore that un-ignores everything ----
  const open = await importZip({ '.gitignore': '!*\n!.aldine-out/\n', 'paper/.gitignore': '!*\n!.aldine-out/\n', 'main.tex': doc, 'paper/main.tex': doc });
  await typeset(open, 'main.tex');
  await typeset(open, 'paper/main.tex');
  eq(await gitops.uncommittedPaths(open, 'main'), [], 'typeset output is no uncommitted change');
  eq((await gitops.commitAll(open, 'main', 'later')).committed, false, 'there is nothing to commit');
  eq(tracked(open), ['.gitignore', 'main.tex', 'paper/.gitignore', 'paper/main.tex'], 'typeset output is not committed');

  // ---- an output directory that is a link to sources ----
  const linked = await importZip({ '.gitignore': '*.bak\n', 'main.tex': doc, 'chapters/one.tex': 'One\n' });
  fs.symlinkSync('chapters', path.join(repo(linked), '.aldine-out'));
  await typeset(linked, 'main.tex');
  check(!fs.existsSync(path.join(repo(linked), 'chapters', '.gitignore')), 'the folder it names is not hidden');

  // ---- no .gitignore in the ZIP ----
  const plain = await importZip({ 'main.tex': doc, 'main.aux': 'x' });
  check(store.readFile(plain, 'main', '.gitignore').toString().startsWith('.aldine-out/\n*.aux\n'), 'a ZIP without one gets Aldine\'s');
  eq(tracked(plain), ['.gitignore', 'main.tex'], 'which keeps old build files out of history');
  const refs = await importZip({ 'main.tex': doc.replace('\\end{document}', '\\input{main.bbl}\\end{document}'), 'main.bbl': 'bbl\n', 'main.aux': 'x' });
  eq(tracked(refs), ['.gitignore', 'main.bbl', 'main.tex'], 'but not a .bbl without a .bib: it is the paper\'s references');
  await gitops.createBranch(refs, 'draft', 'main');
  eq(store.readFile(refs, 'draft', 'main.bbl').toString(), 'bbl\n', 'which another branch has too');
  eq(tracked(await importZip({ 'main.tex': doc, 'main.bbl': 'bbl\n', 'refs.bib': 'x' })), ['.gitignore', 'main.tex', 'refs.bib'], 'beside its .bib it is a build file');
  const nested = await importZip({ '.gitignore': '*.bbl\n', 'main.tex': doc, 'main.bbl': 'bbl\n', 'figs/.gitignore': '*.pdf\n', 'figs/plot.pdf': figure });
  eq(tracked(nested), ['.gitignore', 'figs/.gitignore', 'figs/plot.pdf', 'main.bbl', 'main.tex'], 'also those a nested .gitignore names');

  const nestedOnly = await importZip({ 'main.tex': doc, 'main.bbl': 'bbl\n', 'figs/.gitignore': '*.pdf\n', 'figs/plot.pdf': figure });
  eq(tracked(nestedOnly), ['.gitignore', 'figs/.gitignore', 'figs/plot.pdf', 'main.bbl', 'main.tex'], 'a nested one alone counts as its own');

  console.log('import .gitignore: ALL PASSED');
} finally {
  compiler.kill();
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
