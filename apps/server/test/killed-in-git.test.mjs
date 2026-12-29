/**
 * The server is killed after each step git takes in a person's files: in a
 * revert, a branch merge, a reset to the host and "combine". The next start
 * has the files as they were or as they should become, never markers and never
 * half of both, and what was typed meanwhile is there once.
 *
 * A child process runs the operation with a `git` in its PATH that kills it
 * after the step whose number is in KILL_AT. The steps that move files are
 * stopped where a kill hurts most: files and index are new, the branch is not.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const tmp = process.env.KILL_TMP ?? fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-killed-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const pull = await import('../src/pull.ts');
const { branchesSettled } = await import('../src/rewriting.ts');
pull._setPauses({ first: 300, longest: 300, asked: 300 });

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', ...a], { cwd, stdio: 'pipe' }).toString().trim();
const url = `file://${tmp}/host.git`;

const RUN = {
  start: () => start(),
  revert: (p, around) => gitops.revertCommits(p.id, p.branch, p.hashes, 'Take back', 'Kim', { around, partial: true }),
  merge: (p, around) => gitops.merge(p.id, p.from, p.branch, 'Kim', { around, keepConflicts: p.keep }),
  reset: (p) => pull.resetEditorsToRemote(p.id, { remoteBranch: 'main', url, keepAs: 'mine', message: 'Mine', author: 'Kim' }),
  combine: (p) => gitops.combineUnpushed(p.id, 'main', url, 'mine', 'Combined', 'Kim'),
};

if (process.env.KILL_CHILD) {
  const p = JSON.parse(process.env.KILL_CHILD);
  let around;
  if (p.typed) {
    const name = collab.docName(p.id, p.branch, 'main.tex');
    await collab.hocuspocus.openDirectConnection(name, {});
    const text = collab.hocuspocus.documents.get(name).getText('content');
    around = (run) => pull.underDocs(p.id, p.branch)(() => {
      text.insert(0, 'TYPED ');
      void collab.settleForShutdown(); // puts the typing aside, as a stop does before the kill
      return run();
    });
  }
  fs.writeFileSync(process.env.KILL_COUNT, '0'); // from here on the steps count
  await RUN[p.op](p, around);
  process.exit(0);
}

const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
const real = execFileSync('which', ['git']).toString().trim();
fs.writeFileSync(path.join(bin, 'git'), `#!${process.execPath}
const fs = require('node:fs'), { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
let i = 0;
while (args[i]?.startsWith('-')) i += args[i] === '-c' ? 2 : 1;
const cmd = args[i], rest = args.slice(i + 1), last = rest[rest.length - 1];
const git = (a, o = {}) => spawnSync(${JSON.stringify(real)}, a, { stdio: 'inherit', ...o });
const moves = !process.env.GIT_INDEX_FILE && (['revert', 'merge', 'reset', 'commit', 'update-ref', 'update-index'].includes(cmd) || (cmd === 'worktree' && rest[0] === 'add'));
let die = false;
if (process.env.KILL_CUT && rest.includes('-f') && (cmd === 'checkout' || cmd === 'checkout-index')) {
  // killed while it writes the files: they are cut off
  const input = fs.readFileSync(0);
  const r = spawnSync(${JSON.stringify(real)}, args, { input, stdio: ['pipe', 'inherit', 'inherit'] });
  if (r.status) process.exit(r.status);
  const at = rest.find((a) => a.startsWith('--prefix='))?.slice(9) ?? '';
  for (const p of input.toString().split('\\0').filter(Boolean)) fs.truncateSync(at + p, Math.floor(fs.statSync(at + p).size / 2));
  process.kill(process.ppid, 'SIGKILL');
}
if (moves && fs.existsSync(process.env.KILL_COUNT)) {
  const n = Number(fs.readFileSync(process.env.KILL_COUNT, 'utf8')) + 1;
  fs.writeFileSync(process.env.KILL_COUNT, String(n));
  die = n === Number(process.env.KILL_AT);
}
if (die && ((cmd === 'merge' && rest.includes('--ff-only')) || (cmd === 'reset' && rest.includes('--hard')))) {
  const q = ['-c', 'core.symlinks=false', 'read-tree', '-u'];
  git(cmd === 'merge' ? [...q, '-m', 'HEAD', last] : [...q, '--reset', last]);
} else {
  const r = git(args);
  if (!die) process.exit(r.status ?? 1);
}
process.kill(process.ppid, 'SIGKILL');
`, { mode: 0o755 });

/** Runs the operation; false when it ended before step \`at\`. */
async function killedAt(p, at, more = {}) {
  const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url)], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KILL_TMP: tmp, KILL_CHILD: JSON.stringify(p), KILL_AT: String(at), KILL_COUNT: path.join(tmp, `count-${p.id}`), ...more },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const [code, signal] = await new Promise((r) => child.on('exit', (...a) => r(a)));
  check(signal === 'SIGKILL' || code === 0, `the operation runs (${code})`);
  return signal === 'SIGKILL';
}
/** As index.ts does it. */
async function start() { await gitops.finishDeletes(); await pull.finishPulls(); collab.recoverTyped(); collab.finishSaves(); }

const lines = (...change) => Array.from({ length: 30 }, (_, i) => (change.find(([n]) => n === i)?.[1] ?? `Line ${i}.`)).join('\n') + '\n';
const LOOKS = 'A line of a tutorial:\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> draft\n';

async function project(files) {
  const { id } = await store.createProject('Killed', { 'main.tex': lines(), 'b.tex': lines(), 'looks.tex': LOOKS, ...files });
  await gitops.commitAll(id, 'main', 'Start');
  return id;
}
async function write(id, branch, files, title) {
  for (const [f, t] of Object.entries(files)) t === null ? store.deleteFile(id, branch, f) : store.writeFile(id, branch, f, t);
  return (await gitops.commitAll(id, branch, title, 'Kim')).hash;
}
const read = (id, branch, f) => { try { return fs.readFileSync(path.join(store.branchDir(id, branch), f), 'utf8'); } catch { return null; } };

const CASES = {
  'a revert': async () => {
    const id = await project();
    const h = await write(id, 'main', { 'main.tex': lines([5, 'Added.']), 'new.tex': 'New.\n' }, 'Edit');
    return { p: { id, op: 'revert', branch: 'main', hashes: [h] }, after: { 'main.tex': lines(), 'new.tex': null } };
  },
  'a revert people type during': async () => {
    const id = await project();
    const h = await write(id, 'main', { 'main.tex': lines([5, 'Added.']) }, 'Edit');
    return { p: { id, op: 'revert', branch: 'main', hashes: [h], typed: true }, after: { 'main.tex': lines() } };
  },
  'a revert that later edits overlap, on a branch': async () => {
    const id = await project();
    await gitops.createBranch(id, 'draft');
    const h = await write(id, 'draft', { 'main.tex': lines([5, 'one two three four']), 'b.tex': lines([9, 'Added.']) }, 'Edit');
    await write(id, 'draft', { 'main.tex': lines([5, 'one two three four five']) }, 'Later');
    return { p: { id, op: 'revert', branch: 'draft', hashes: [h] }, after: null };
  },
  'a merge': async () => {
    const id = await project();
    await gitops.createBranch(id, 'draft');
    await write(id, 'draft', { 'main.tex': lines([5, 'Draft.']), 'new.tex': 'New.\n' }, 'Edit');
    await write(id, 'main', { 'main.tex': lines([20, 'Main.']) }, 'Edit');
    return { p: { id, op: 'merge', from: 'draft', branch: 'main', typed: true }, after: { 'main.tex': lines([5, 'Draft.'], [20, 'Main.']), 'new.tex': 'New.\n' } };
  },
  'a merge with conflicts': async () => {
    const id = await project();
    await gitops.createBranch(id, 'draft');
    await write(id, 'draft', { 'main.tex': lines([5, 'Draft.']), 'b.tex': lines([9, 'Added.']) }, 'Edit');
    await write(id, 'main', { 'main.tex': lines([5, 'Main.']) }, 'Edit');
    return { p: { id, op: 'merge', from: 'draft', branch: 'main' }, after: {} };
  },
  'a merge that keeps its conflicts': async () => {
    const id = await project();
    await gitops.createBranch(id, 'draft');
    await write(id, 'draft', { 'main.tex': lines([5, 'Draft.']) }, 'Edit');
    await write(id, 'main', { 'main.tex': lines([5, 'Main.']) }, 'Edit');
    return { p: { id, op: 'merge', from: 'main', branch: 'draft', keep: true }, after: { 'main.tex': lines([5, '<<<<<<< HEAD\nDraft.\n=======\nMain.\n>>>>>>> refs/heads/main']) } };
  },
  'a reset to the host': async () => {
    const id = await project();
    fs.rmSync(path.join(tmp, 'host.git'), { recursive: true, force: true });
    git(tmp, 'clone', '-q', '--bare', store.repoDir(id), 'host.git');
    await write(id, 'main', { 'main.tex': lines([5, 'Mine.']), 'new.tex': 'New.\n' }, 'Edit');
    return { p: { id, op: 'reset', branch: 'main' }, after: { 'main.tex': lines(), 'new.tex': null } };
  },
  'a combine': async () => {
    const id = await project();
    fs.rmSync(path.join(tmp, 'host.git'), { recursive: true, force: true });
    git(tmp, 'clone', '-q', '--bare', store.repoDir(id), 'host.git');
    await write(id, 'main', { 'main.tex': lines([5, 'Mine.']) }, 'One');
    await write(id, 'main', { 'new.tex': 'New.\n' }, 'Two');
    return { p: { id, op: 'combine', branch: 'main' }, after: {} };
  },
};

// ---- git was killed while it filled a new branch's folder ----
{
  const id = await project({ 'part/in.tex': 'In.\n' });
  const dir = store.branchDir(id, 'draft');
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  git(store.repoDir(id), 'worktree', 'add', '-q', '--no-checkout', '-b', 'draft', dir, 'main');
  const own = git(dir, 'rev-parse', '--absolute-git-dir');
  fs.writeFileSync(path.join(own, 'locked'), 'initializing'); // git takes it away when it is done
  fs.writeFileSync(path.join(own, 'index.lock'), '');
  fs.writeFileSync(path.join(dir, 'b.tex'), 'Line');
  await new Promise((r) => setTimeout(r, 20));
  gitops._setStartedAt(Date.now());
  await start();
  eq(['main.tex', 'b.tex', 'part/in.tex'].map((f) => read(id, 'draft', f)), [lines(), lines(), 'In.\n'], 'the next start fills it');
  eq((await gitops.autoCommit(id, 'draft')).committed, false, 'and no save deletes what was missing');
  check(!fs.existsSync(path.join(own, 'locked')), 'git counts it as done');
  // a folder somebody locked, and one in use, stay as they are
  store.deleteFile(id, 'draft', 'b.tex');
  fs.writeFileSync(path.join(own, 'locked'), 'initializing');
  await start();
  eq(read(id, 'draft', 'b.tex'), null, 'a folder with an index is in use and stays as it is');
  check(!fs.existsSync(path.join(own, 'locked')), 'but for the mark');
  await gitops.deleteBranch(id, 'draft');
  await gitops.createBranch(id, 'draft');
  eq(read(id, 'draft', 'b.tex'), lines(), 'so its name can be used again');
}

// ---- another git holds the index: nothing was changed, so nothing is noted ----
{
  const id = await project();
  const h = await write(id, 'main', { 'main.tex': lines([5, 'Added.']) }, 'Edit');
  const lock = path.join(store.repoDir(id), '.git', 'index.lock');
  await gitops.withRepoLock(id, async () => {}); // looks for old locks once
  fs.writeFileSync(lock, '');
  const err = await gitops.revertCommits(id, 'main', [h], 'Take back').then(() => null, (e) => e);
  check(err, 'the revert is refused');
  eq(read(id, 'main', 'main.tex'), lines([5, 'Added.']), 'the file is as it was');
  eq(fs.readdirSync(path.join(tmp, 'meta', 'running-pulls')), [], 'no later start takes anything back');
  fs.rmSync(lock);
}

// ---- killed again while the start puts the files back ----
{
  const id = await project({ 'part/in.tex': lines() });
  const old = lines(), next = lines([5, 'Added.']).repeat(2);
  await write(id, 'main', { 'main.tex': next, 'part/in.tex': next, 'b.tex': next }, 'Edit');
  const h = git(store.repoDir(id), 'rev-parse', 'HEAD');
  const before = await write(id, 'main', { 'looks.tex': 'x\n' }, 'Other');
  let at = 1; // the step that moves the files
  for (; await killedAt({ id, op: 'revert', branch: 'main', hashes: [h] }, at) && read(id, 'main', 'main.tex') === next; at++) await start();
  eq([git(store.repoDir(id), 'rev-parse', 'HEAD'), read(id, 'main', 'main.tex')], [before, old], 'killed with the files moved and the branch not');
  fs.writeFileSync(path.join(store.repoDir(id), 'b.tex'), next.slice(0, 70)); // somebody's own, before the start
  check(await killedAt({ id, op: 'start' }, 0, { KILL_CUT: '1' }), 'and once more while they go back');
  check([old, next].includes(read(id, 'main', 'main.tex')), 'no file is cut off');
  await start();
  eq(['main.tex', 'part/in.tex', 'b.tex'].map((f) => read(id, 'main', f)), [next, next, next.slice(0, 70)], 'the next start puts them back whole; a text somebody shortened stays');
  eq(git(store.repoDir(id), 'status', '--porcelain'), 'M b.tex', 'and nothing else is left to commit');
  eq(fs.readdirSync(path.join(tmp, 'meta', 'running-pulls')), [], 'nothing is noted any more');
}

// ---- a note nobody can read, folders of dead servers ----
{
  const id = await project();
  const note = path.join(tmp, 'meta', 'running-pulls', `${id}.json`);
  const head = git(store.repoDir(id), 'rev-parse', 'HEAD'), none = '1'.repeat(40);
  for (const bad of ['{"from":"', '{}', 'null', { from: head, target: none }, { from: none, target: head }, { from: head, target: head, branch: '../../x' }].map((n) => (typeof n === 'string' ? n : JSON.stringify(n)))) {
    fs.writeFileSync(note, bad);
    const error = console.error, said = [];
    console.error = (m) => said.push(m);
    try { await start(); await start(); } finally { console.error = error; }
    eq([said.length, fs.existsSync(note)], [1, false], 'a damaged note is logged once and goes');
  }

  // ---- git fails for a while: the note stays; the disk has no room for the old files beside the new: they go in place ----
  const old = lines(), next = lines([5, 'Added.']);
  await write(id, 'main', { 'main.tex': next, 'b.tex': next }, 'Next');
  const target = git(store.repoDir(id), 'rev-parse', 'HEAD');
  git(store.repoDir(id), 'reset', '-q', '--hard', head);
  const half = () => {
    fs.writeFileSync(path.join(store.repoDir(id), 'main.tex'), next);
    fs.writeFileSync(path.join(store.repoDir(id), 'b.tex'), next.slice(0, 60));
    fs.writeFileSync(note, JSON.stringify({ from: head, target, branch: 'main' }));
  };
  const PATH = process.env.PATH, fails = path.join(tmp, 'fails');
  fs.mkdirSync(fails);
  const startWith = async (script) => {
    fs.writeFileSync(path.join(fails, 'git'), `#!/bin/sh\ncase " $* " in ${script}; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    process.env.PATH = `${fails}:${PATH}`;
    try { await start(); } finally { process.env.PATH = PATH; }
  };
  for (const cmd of ['cat-file --batch-check', 'rev-parse --verify', 'ls-tree']) {
    half();
    await startWith(`*" ${cmd} "*) exit 128`);
    check(fs.existsSync(note), `${cmd} fails: the note stays`);
    await branchesSettled(id);
    eq([read(id, 'main', 'main.tex'), read(id, 'main', 'b.tex'), fs.existsSync(note)], [old, old, false], `${cmd} works again: so are the files`);
  }
  half();
  const pending = path.join(tmp, 'data', '.pending-writes');
  for (const f of fs.readdirSync(pending)) fs.rmSync(path.join(pending, f), { recursive: true }); // of the server killed above
  await startWith(`*" checkout-index "*) echo "error: unable to write file b.tex" >&2; exit 128;; *" checkout -f "*) [ -z "$(ls -A '${pending}')" ] || exit 128`);
  eq([read(id, 'main', 'main.tex'), read(id, 'main', 'b.tex'), fs.existsSync(note)], [old, old, false], 'without room both are whole again');

  const { pid: dead } = await new Promise((r) => { const c = spawn('true'); c.on('exit', () => r(c)); });
  const h = await write(id, 'main', { 'main.tex': lines([5, 'Added.']) }, 'Edit');
  const temp = process.env.TMPDIR;
  process.env.TMPDIR = path.join(tmp, 'temp');
  fs.mkdirSync(process.env.TMPDIR);
  let made = '';
  const watch = fs.watch(process.env.TMPDIR, (_e, name) => { if (name.startsWith('aldine-revert-')) made ||= name; });
  await new Promise((r) => setTimeout(r, 100));
  await gitops.revertCommits(id, 'main', [h], 'Take back');
  for (let i = 0; !made && i < 50; i++) await new Promise((r) => setTimeout(r, 50));
  watch.close();
  check(made.includes(`-${process.pid}-`), `the folder names its process: ${made}`);
  const of = (pid) => made.replace(`-${process.pid}-`, `-${pid}-`);
  for (const n of [of(dead), of(process.ppid), made, 'aldine-revert-00000000-1-abc']) fs.mkdirSync(path.join(process.env.TMPDIR, n));
  gitops._setStartedAt(0);
  gitops.dropRevertFolders();
  eq(fs.readdirSync(process.env.TMPDIR).sort(), [of(process.ppid), made, 'aldine-revert-00000000-1-abc'].sort(), 'only that of a dead process goes');
  await new Promise((r) => setTimeout(r, 20));
  gitops._setStartedAt(Date.now());
  gitops.dropRevertFolders();
  check(!fs.existsSync(path.join(process.env.TMPDIR, made)), 'and that of an earlier process with this number');
  if (temp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = temp;
}

const wanted = process.argv[2];
const wrong = [];
for (const [what, make] of Object.entries(CASES)) {
  if (wanted && what !== wanted) continue;
  let at = 1;
  for (; ; at++) {
    const { p, after } = await make();
    const files = ['main.tex', 'b.tex', 'looks.tex', 'new.tex'];
    const look = () => Object.fromEntries(files.map((f) => [f, read(p.id, p.branch, f)]));
    const before = look();
    const dir = store.branchDir(p.id, p.branch);
    const killed = await killedAt(p, at);
    const ended = killed ? null : look();
    await start();
    const typed = (s) => (p.typed ? { ...s, 'main.tex': `TYPED ${s['main.tex']}` } : s);
    const good = [typed(before), ...(after ? [typed({ ...before, ...after })] : [])];
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const now = look();
    const step = `${what}, killed after step ${at}`;
    if (!killed) {
      if (after) eq(now, p.typed ? now : { ...before, ...after }, `${what}: done`);
      else check(!same(ended, before) && !/^[<>=]{7}/m.test(now['main.tex']), `${what}: done`);
      break;
    }
    if (after ? !good.some((g) => same(now, g)) : !same(now, before) && (/^[<>=]{7}/m.test(now['main.tex']) || now['main.tex'].includes('one two three four\n'))) wrong.push(`${step}: the files are\n${now['main.tex'].slice(0, 300)}`);
    await gitops.autoCommit(p.id, p.branch);
    if (git(dir, 'status', '--porcelain')) wrong.push(`${step}: not all is in the history`);
    if (fs.existsSync(path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'REVERT_HEAD'))) || fs.existsSync(path.resolve(dir, git(dir, 'rev-parse', '--git-path', 'MERGE_HEAD')))) wrong.push(`${step}: git is still in the middle of it`);
    // Only typing is left for an autosave: what the operation did is never committed as somebody's edit.
    const saves = git(dir, 'log', '--format=%s', p.branch).split('\n').filter((s) => s.startsWith('aldine: autosave'));
    if (saves.length > (p.typed ? 1 : 0)) wrong.push(`${step}: an autosave committed what the operation did`);
    eq(fs.existsSync(path.join(tmp, 'meta', 'running-pulls')) ? fs.readdirSync(path.join(tmp, 'meta', 'running-pulls')) : [], [], `${step}: nothing is noted any more`);
  }
  check(at > 1 || what === 'a merge with conflicts', `${what}: it was killed at least once`);
  console.log(`${what}: ${at - 1} steps`);
}
fs.rmSync(tmp, { recursive: true, force: true });
eq(wrong, [], 'every kill leaves whole files');
console.log('killed-in-git: all assertions passed');
process.exit(0);
