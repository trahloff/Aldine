/**
 * Files a .gitignore names, in a project worked on in the app:
 *  - a tracked file stays tracked when it is renamed, moved (alone or with its
 *    folder), replaced, or deleted and restored, with autosaves and with
 *    manual commits; new branches, the ZIP download and a duplicate have it
 *  - a new one stays untracked, and the write or rename says so once
 *  - typeset output is never committed, wherever it lies and whoever wrote it:
 *    `.aldine-out` folders without a .gitignore of their own (an older
 *    compiler image) and the folder an export makes
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';
import { buildZip } from './zip.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-ignored-')));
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
const { pullIntoEditors } = await import('../src/pull.ts');
const { unzip } = await import('../src/unzip.ts');
const { keepOutOfGit } = await import('../src/outputdir.ts');
await initDb();
const app = Fastify({ bodyLimit: 32 * 1024 * 1024 });
await registerRoutes(app);
await app.ready();

const repo = (id) => path.join(process.env.DATA_DIR, 'projects', id);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
const tracked = (id) => git(repo(id), 'ls-tree', '-r', '--name-only', 'main').trim().split('\n').filter((f) => !f.endsWith('.gitignore')).sort();
const ok = async (method, url, payload) => {
  const res = await app.inject({ method, url, payload });
  eq(res.statusCode, 200, `${method} ${url}: ${res.body.slice(0, 200)}`);
  return res;
};
const rename = async (id, from, to) => (await ok('POST', `/api/projects/${id}/file/rename`, { branch: 'main', from, to })).json();
const put = async (id, p, content = 'x', extra = {}) => (await ok('PUT', `/api/projects/${id}/file`, { branch: 'main', path: p, content, ...extra })).json();
const downloaded = async (id) => {
  const names = Object.keys(unzip((await ok('GET', `/api/projects/${id}/archive?branch=main`)).rawPayload));
  const top = names[0].slice(0, names[0].indexOf('/') + 1);
  const all = names.every((f) => f.startsWith(top)) ? names.map((f) => f.slice(top.length)) : names;
  return all.filter((f) => f && !f.endsWith('.gitignore') && !f.endsWith('/')).sort();
};
const save = (id) => gitops.commitAll(id, 'main', 'save');
const doc = '\\documentclass{article}\\begin{document}Hi\\end{document}\n';
const figure = Buffer.from([37, 80, 68, 70, 0, 1, 2, 3]);
const files = { '.gitignore': '*.pdf\n*.zip\n', 'main.tex': doc, 'figs/plot.pdf': figure, 'figs/sub/two.pdf': figure };
const imported = async (entries) => (await ok('POST', '/api/projects/import', { name: 'T', zipBase64: buildZip(entries).toString('base64') })).json().id;
/** The same files as a clone of a repository that tracks them. */
let clones = 0;
const cloned = async (entries) => {
  const src = path.join(tmp, `src${clones}`);
  for (const [f, c] of Object.entries(entries)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), c); }
  git(src, 'init', '-q', '-b', 'main'); git(src, 'add', '-A', '-f');
  git(src, '-c', 'user.name=a', '-c', 'user.email=a@b', 'commit', '-qm', 'x');
  const id = `clone${String(clones++).padStart(5, '0')}`;
  fs.mkdirSync(path.dirname(repo(id)), { recursive: true });
  git(tmp, 'clone', '-q', src, repo(id));
  git(repo(id), 'config', 'user.name', 'Aldine'); git(repo(id), 'config', 'user.email', 'aldine@localhost');
  await store.writeMeta({ id, name: 'Clone', rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString() });
  return id;
};

try {
  for (const [how, make] of [['ZIP import', imported], ['git import', cloned]]) {
    for (const manual of [false, true]) {
      const at = `${how}, ${manual ? 'manual commits' : 'autosave'}`;
      const id = await make(files);
      if (manual) await store.updateMeta(id, (m) => ({ ...m, manualCommits: true }));

      eq(await rename(id, 'figs/plot.pdf', 'figs/result.pdf'), { ok: true }, `${at}: a tracked file renamed is no news`);
      let want = ['figs/result.pdf', 'figs/sub/two.pdf', 'main.tex'];
      if (manual) eq(await downloaded(id), want, `${at}: the download has it before a commit`);
      eq((await gitops.uncommittedPaths(id, 'main')).sort(), ['figs/plot.pdf', 'figs/result.pdf'], `${at}: both names wait for the commit`);
      eq(git(repo(id), 'diff', '--cached', '--name-only').trim(), '', `${at}: nothing is staged by a rename`);
      // Renamed on before any save, then the folder with it.
      eq(await rename(id, 'figs/result.pdf', 'figs/final.pdf'), { ok: true }, `${at}: renamed again before a save`);
      eq(await rename(id, 'figs', 'art/figs'), { ok: true }, `${at}: a folder moved with its files`);
      want = ['art/figs/final.pdf', 'art/figs/sub/two.pdf', 'main.tex'];
      if (manual) eq(await downloaded(id), want, `${at}: the download follows`);
      const copy = await store.copyProject(await store.readMeta(id), 'Copy');
      eq(tracked(copy.id), want, `${at}: a duplicate made before the save has them`);
      await save(id);
      eq(tracked(id), want, `${at}: history has both under their new names`);
      eq(await downloaded(id), want, `${at}: and so does the download`);
      await gitops.createBranch(id, 'next', 'main');
      check(store.readFile(id, 'next', 'art/figs/final.pdf').equals(figure), `${at}: and a new branch`);

      // Replaced under the same name.
      eq(await put(id, 'art/figs/final.pdf', Buffer.from('new').toString('base64'), { encoding: 'base64' }), { ok: true }, `${at}: a replaced file is no news`);
      await save(id);
      eq(git(repo(id), 'show', 'main:art/figs/final.pdf'), 'new', `${at}: the new bytes are in history`);

      // Renamed, deleted and brought back with Undo.
      await rename(id, 'art/figs/final.pdf', 'art/figs/back.pdf');
      const gone = (await ok('DELETE', `/api/projects/${id}/file?branch=main&path=art/figs/back.pdf&undoable=1`)).json();
      if (manual) await ok('POST', `/api/projects/${id}/undo`, { branch: 'main', token: gone.undo });
      else await ok('POST', `/api/projects/${id}/revert`, { branch: 'main', hashes: [gone.commit] });
      await save(id);
      eq(tracked(id), ['art/figs/back.pdf', 'art/figs/sub/two.pdf', 'main.tex'], `${at}: a deleted file brought back is in history`);

      // A tracked file that gets a name the rules match.
      await put(id, 'notes.txt', 'n'); await save(id);
      eq(await rename(id, 'notes.txt', 'notes.zip'), { ok: true }, `${at}: tracked before, tracked after`);
      await save(id);
      check(tracked(id).includes('notes.zip'), `${at}: as git mv does`);

      // git refuses to merge while a path is registered but not committed.
      store.writeFile(id, 'next', 'other.txt', 'o'); await gitops.commitAll(id, 'next', 'other');
      await rename(id, 'notes.zip', 'notes2.zip');
      eq((await gitops.merge(id, 'next', 'main')).ok, true, `${at}: a branch merges while a rename waits for its commit`);
      check(['notes2.zip', 'other.txt'].every((f) => tracked(id).includes(f)), `${at}: with both in history`);
    }
  }

  // ---- a pull while a rename waits for its commit ----
  const pulled = await cloned(files);
  const src = path.join(tmp, `src${clones - 1}`);
  fs.writeFileSync(path.join(src, 'theirs.txt'), 't'); git(src, 'add', '-A');
  git(src, '-c', 'user.name=a', '-c', 'user.email=a@b', 'commit', '-qm', 'theirs');
  await put(pulled, 'ours.txt', 'o'); await save(pulled);
  await rename(pulled, 'figs/plot.pdf', 'figs/result.pdf');
  eq((await pullIntoEditors(pulled, { remoteBranch: 'main', url: `file://${src}`, commit: {} })).kind, 'pulled', 'a pull merges while a rename waits for its commit');
  eq(tracked(pulled), ['figs/result.pdf', 'figs/sub/two.pdf', 'main.tex', 'ours.txt', 'theirs.txt'], 'with everything in history');

  // ---- new files are left out, and it is said once ----
  const id = await imported(files);
  eq((await put(id, 'new.pdf')).ignored, ['new.pdf'], 'a new file the rules match is reported');
  eq((await put(id, 'new.pdf', 'y')).ignored, undefined, 'writing it again is not');
  eq((await put(id, 'new.txt')).ignored, undefined, 'nor is a file no rule matches');
  eq((await rename(id, 'new.pdf', 'new2.pdf')).ignored, undefined, 'nor renaming one that was left out before');
  await put(id, 'x/draft.txt');
  eq((await rename(id, 'x/draft.txt', 'x/draft.pdf')).ignored, ['x/draft.pdf'], 'a file git has never seen, renamed to a name the rules match, is reported');
  await save(id);
  eq(tracked(id), ['figs/plot.pdf', 'figs/sub/two.pdf', 'main.tex', 'new.txt'], 'none of them is in history');

  // ---- output without a .gitignore of its own ----
  const open = await imported({ '.gitignore': '!*.zip\n!.aldine-out/\n', 'main.tex': doc, 'paper/main.tex': doc, 'paper/.gitignore': '!*\n' });
  const output = (dir) => { fs.mkdirSync(path.join(repo(open), dir), { recursive: true }); for (const f of ['main.zip', 'main.log']) fs.writeFileSync(path.join(repo(open), dir, f), 'o'); };
  const none = async (what) => {
    eq(await gitops.uncommittedPaths(open, 'main'), [], `${what}: no uncommitted change`);
    eq((await save(open)).committed, false, `${what}: nothing to commit`);
    eq(tracked(open), ['main.tex', 'paper/main.tex'], `${what}: not in history`);
  };
  output('.aldine-out'); output('paper/.aldine-out');
  eq((await save(open)).committed, false, 'an older compiler\u2019s output is not committed');
  await none('beside a nested main document too');
  // Committed by an earlier version: taken out again, nested ones as well.
  for (const d of ['.aldine-out', 'paper/.aldine-out']) fs.rmSync(path.join(repo(open), d, '.gitignore'), { force: true });
  git(repo(open), 'add', '-A', '-f'); git(repo(open), 'commit', '-qm', 'old');
  await save(open);
  await none('output an earlier version committed');
  output('paper/.aldine-out'); fs.rmSync(path.join(repo(open), 'paper/.aldine-out', '.gitignore'));
  await store.updateMeta(open, (m) => ({ ...m, manualCommits: true }));
  check((await downloaded(open)).every((f) => !f.includes('.aldine-out')), 'nor in the download of a project with manual commits');

  // ---- the helper: the compiler's bytes, and never through a link ----
  const compilerJs = fs.readFileSync(new URL('../../compiler/server.js', import.meta.url), 'utf8');
  const dir = path.join(repo(open), 'fresh', '.aldine-out');
  fs.mkdirSync(dir, { recursive: true });
  keepOutOfGit(dir);
  const bytes = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
  check(compilerJs.includes(`fs.writeFileSync(file, ${JSON.stringify(bytes).replace(/"/g, "'")}`), 'server and compiler write the same file');
  fs.mkdirSync(path.join(repo(open), 'src')); fs.symlinkSync('src', path.join(repo(open), 'link'));
  keepOutOfGit(path.join(repo(open), 'link'));
  check(!fs.existsSync(path.join(repo(open), 'src', '.gitignore')), 'a folder of sources behind a link is not hidden');

  console.log('ignored files: ALL PASSED');
} finally {
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
