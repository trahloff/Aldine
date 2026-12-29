/**
 * Git was cut off while it changed a project's files and they cannot be put
 * back yet, because the disk is full: after a start, or under a running
 * server. An autosave would commit the files that are missing as deleted. The
 * project stays shut until they are back, without a restart, says why, and
 * keeps what people type. Others work.
 *
 * The full disk is a `git` in the PATH that fails to write while a file says so.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-recovery-shut-')));
Object.assign(process.env, { DATA_DIR: `${tmp}/data`, META_DIR: `${tmp}/meta`, CACHE_DIR: `${tmp}/cache`, ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'SENTRY_DSN']) delete process.env[k];
const real = execFileSync('which', ['git']).toString().trim();
const bin = path.join(tmp, 'bin'), full = path.join(tmp, 'full');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'git'), `#!${process.execPath}
const fs = require('node:fs'), { spawnSync } = require('node:child_process');
const args = process.argv.slice(2), has = (...a) => a.every((x) => args.includes(x));
if (fs.existsSync(${JSON.stringify(full)})) {
  const none = () => { console.error('error: unable to write file big.txt: No space left on device'); process.exit(128); };
  if (has('checkout-index')) none();
  if (has('checkout', '-f')) { // what fits
    const p = fs.readFileSync(0).toString().split('\\0')[0];
    fs.mkdirSync(require('node:path').dirname(p), { recursive: true });
    fs.writeFileSync(p, 'Big.\\nBi');
    none();
  }
  if (has('merge', '--ff-only') || has('reset', '--hard')) {
    const target = args[args.length - 1];
    const gone = spawnSync(${JSON.stringify(real)}, ['diff', '--name-only', '--diff-filter=D', 'HEAD', target]).stdout.toString().split('\\n').filter(Boolean);
    for (const p of gone) fs.rmSync(p, { force: true });
    none();
  }
}
process.exit(spawnSync(${JSON.stringify(real)}, args, { stdio: 'inherit' }).status ?? 1);
`, { mode: 0o755 });
process.env.PATH = `${bin}:${process.env.PATH}`;

await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const pull = await import('../src/pull.ts');
const { rewriting, branchesSettled, _setShutWait } = await import('../src/rewriting.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { explainGitFailure, plainFailure } = await import('../src/sync-errors.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();
_setShutWait(100);
const QUICK = { first: 100, longest: 200, asked: 100 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) if (await fn()) return true; return false; };
const git = (cwd, ...a) => execFileSync(real, ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', ...a], { cwd, stdio: 'pipe' }).toString().trim();
const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
const paper = Array.from({ length: 20 }, (_, i) => `Line ${i}.`).join('\n') + '\n', big = 'Big.\n'.repeat(1000);
const notes = path.join(tmp, 'meta', 'running-pulls'), yjs = path.join(tmp, 'meta', 'yjs');
const fill = (on) => (on ? fs.writeFileSync(full, '') : fs.rmSync(full, { force: true }));
const logged = [];
for (const k of ['error', 'warn']) { const was = console[k]; console[k] = (...a) => { logged.push(a.join(' ')); was(...a); }; }
const about = (id) => logged.filter((l) => l.startsWith(`[sync] ${id}`));

async function project() {
  const { id } = await store.createProject('Shut', { 'main.tex': paper, 'big.txt': big, 'fig/two.txt': big });
  await gitops.commitAll(id, 'main', 'Start');
  const dir = store.repoDir(id);
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return null; } };
  return {
    id, dir, read, from: git(dir, 'rev-parse', 'main'), head: () => git(dir, 'rev-parse', 'main'),
    whole: () => read('big.txt') === big && read('fig/two.txt') === big,
    note: path.join(notes, `${id}.json`),
    get: () => app.inject({ method: 'GET', url: `/api/projects/${id}/files?branch=main` }),
  };
}
/** A commit without the two files, as another machine makes it. */
function without(p, parent = p.from) {
  const env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, 'index') };
  const g = (...a) => execFileSync(real, ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', ...a], { cwd: p.dir, env, stdio: 'pipe' }).toString().trim();
  g('read-tree', parent); g('rm', '-q', '--cached', 'big.txt', 'fig/two.txt');
  return g('commit-tree', g('write-tree'), '-p', parent, '-m', 'theirs');
}
/** As a kill in the move to `without` leaves it, with typing set aside. */
async function killed() {
  const p = await project();
  fs.mkdirSync(notes, { recursive: true }); fs.mkdirSync(yjs, { recursive: true });
  fs.writeFileSync(p.note, JSON.stringify({ from: p.from, target: without(p), branch: 'main' }));
  fs.rmSync(path.join(p.dir, 'big.txt')); fs.rmSync(path.join(p.dir, 'fig'), { recursive: true });
  const name = collab.docName(p.id, 'main', 'main.tex'), doc = new Y.Doc();
  doc.getText('content').insert(0, paper);
  fs.writeFileSync(path.join(yjs, `${sha1(name)}.ybin`), Y.encodeStateAsUpdate(doc));
  doc.getText('content').insert(0, 'TYPED ');
  fs.writeFileSync(path.join(yjs, `${sha1(name)}.typed`), Buffer.concat([Buffer.from(`${name}\n`), Y.encodeStateAsUpdate(doc)]));
  return p;
}
/** As index.ts does it. */
async function start() { await pull.finishPulls(undefined, 300); collab.recoverTyped(); collab.finishSaves(); }
const SAYS = /no free disk space.*Your text is safe\. Free some space/;

try {
  // ---- at the start ----
  {
    pull._setPauses(QUICK);
    const p = await killed(), other = await project();
    fill(true);
    await start();
    const r = await p.get();
    eq([r.statusCode, r.json().code], [503, 'project-shut'], 'the project is shut');
    check(SAYS.test(r.json().error), `and says what to do: ${r.json().error}`);
    eq((await other.get()).statusCode, 200, 'another project opens');
    const typeset = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/compile`, payload: { branch: 'main' } });
    check(SAYS.test(typeset.body), `it is not typeset: ${typeset.body.slice(0, 200)}`);
    let refused; try { await store.writeFile(p.id, 'main', 'b.tex', 'x'); } catch (e) { refused = e; }
    eq(refused?.statusCode, 503, 'not written');
    let conn, saved = false;
    void collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', 'main.tex'), {}).then((c) => { conn = c; });
    const saving = gitops.autosave(p.id, 'main', 'autosave').then(() => { saved = true; });
    await sleep(1500);
    eq([!!conn, saved, p.head() === p.from], [false, false, true], 'no document of it opens and nothing is committed');
    eq(about(p.id).filter((l) => l.includes('could not take back')).length, 1, 'the log says it once, not at every try');
    check(about(p.id).some((l) => l.includes(p.note)), 'and what an administrator can do');
    fill(false);
    check(await until(() => conn), 'once there is room it opens without a restart');
    eq(conn.document.getText('content').toString(), `TYPED ${paper}`, 'with the typing');
    await saving;
    check(p.whole(), 'and the files');
    eq(git(p.dir, 'diff', '--name-only', p.from, 'main'), 'main.tex', 'the save that waited commits the typing and no deletion');
    eq([fs.existsSync(p.note), (await p.get()).statusCode], [false, 200], 'nothing is left to do');
  }
  // ---- somebody opens it during a long pause ----
  {
    pull._setPauses({ first: 60_000, longest: 60_000, asked: 200 });
    const p = await killed();
    fill(true);
    await start();
    fill(false);
    await sleep(500);
    eq(p.whole(), false, 'nothing is tried in the pause');
    check(await until(async () => (await p.get()).statusCode === 200, 5000), 'opening it tries again at once');
    check(p.whole(), 'with the files');
  }
  // ---- the way out ----
  {
    pull._setPauses(QUICK);
    const p = await killed();
    fill(true);
    await start();
    fs.rmSync(p.note);
    check(await until(async () => (await p.get()).statusCode === 200, 5000), 'without the note it opens as it is');
    eq(p.whole(), false, 'which is what the administrator chose');
    fill(false);
  }
  {
    const p = await killed();
    fs.writeFileSync(p.note, '{"from":');
    await start();
    eq([(await p.get()).statusCode, fs.existsSync(p.note), about(p.id).length], [200, false, 1], 'a damaged note shuts nobody out');
  }
  {
    const p = await killed();
    fill(true);
    await start();
    fs.writeFileSync(p.note, '{"from":');
    check(await until(async () => (await p.get()).statusCode === 200, 5000), 'nor does one that is damaged later');
    fill(false);
  }

  // ---- git fails under a running server, with the document open ----
  const url = `file://${tmp}/host.git`;
  execFileSync(real, ['init', '-q', '--bare', '-b', 'main', path.join(tmp, 'host.git')]);
  const RUN = {
    pull: (p, tip) => pull.pullIntoEditors(p.id, { remoteBranch: 'main', url, tip, commit: {} }),
    reset: (p, tip) => { git(p.dir, 'push', '-qf', url, `${tip}:refs/heads/main`); return pull.resetEditorsToRemote(p.id, { remoteBranch: 'main', url, keepAs: 'mine', message: 'Mine' }); },
    merge: (p, tip) => { if (!p.draft) { p.draft = tip; git(p.dir, 'branch', 'draft', tip); } return gitops.merge(p.id, 'draft', 'main', undefined, { around: pull.underDocs(p.id, 'main') }); },
    revert: (p) => app.inject({ method: 'POST', url: `/api/projects/${p.id}/revert`, payload: { branch: 'main', hashes: [p.added] } }).then((r) => { throw new Error(r.json().error); }),
  };
  for (const [what, run] of Object.entries(RUN)) {
    pull._setPauses(QUICK);
    const p = await project();
    if (what === 'revert') { p.added = git(p.dir, 'commit-tree', `${p.from}^{tree}`, '-p', without(p), '-m', 'add'); git(p.dir, 'reset', '-q', '--hard', p.added); p.from = p.added; }
    const tip = without(p);
    const name = collab.docName(p.id, 'main', 'main.tex');
    const conn = await collab.hocuspocus.openDirectConnection(name, {});
    fill(true);
    const failed = await run(p, tip).catch((e) => e);
    check(SAYS.test(failed?.message), `${what}: whoever asked for it learns why: ${failed?.message}`);
    if (what === 'pull') eq([explainGitFailure(failed.message, { label: 'GitHub', fullName: 'kim/paper', branch: 'main', op: 'fetch' }), plainFailure(failed, 'x')], [null, failed.message], 'pull: the reason is passed on as it is');
    eq(p.whole(), false, `${what}: files are missing`);
    const answers = [];
    const asker = { sendStateless: (s) => answers.push(JSON.parse(s)) };
    conn.document.getText('content').insert(0, 'TYPED ');
    collab.writeDocToDisk(name, conn.document);
    await collab.hocuspocus.hooks('onStateless', { documentName: name, document: conn.document, connection: asker, payload: JSON.stringify({ type: 'aldine-stored?' }) });
    let saved = false;
    const saving = gitops.autosave(p.id, 'main', 'autosave').then(() => { saved = true; });
    await sleep(600);
    eq([p.read('main.tex'), saved, p.head() === p.from, (await p.get()).statusCode], [paper, false, true, 503], `${what}: nothing is stored or committed`);
    eq(answers.filter((a) => a.ok === true || a.stored === true), [], `${what}: and the tab is not told so`);
    check(fs.existsSync(path.join(yjs, `${sha1(name)}.typed`)), `${what}: the typing is put aside`);
    eq(collab.shutdownFlushSet().filter((d) => d.projectId === p.id), [], `${what}: a stop of the server leaves it to the next start`);
    eq(await Promise.race([collab.settleForShutdown().then(() => 'stops'), sleep(2000)]), 'stops', `${what}: and does not wait for it`);
    fill(false);
    await saving;
    check(await until(() => !rewriting(p.id)), `${what}: it opens again`);
    eq([p.read('main.tex'), p.whole()], [`TYPED ${paper}`, true], `${what}: with the files and the typing, once`);
    eq(git(p.dir, 'diff', '--name-only', p.from, 'main'), 'main.tex', `${what}: only the typing is committed`);
    eq([fs.existsSync(p.note), fs.existsSync(path.join(yjs, `${sha1(name)}.typed`))], [false, false], `${what}: nothing is left to do`);
    if (what !== 'revert') { await run(p, what === 'pull' ? without(p, p.head()) : tip); eq(p.read('big.txt'), null, `${what}: and it can be done again`); }
  }

  // ---- copies that a killed take-back left ----
  {
    const p = await killed();
    const pending = path.join(tmp, 'data', '.pending-writes'), host = crypto.createHash('sha256').update(os.hostname()).digest('hex').slice(0, 8);
    const dead = Number(execFileSync(process.execPath, ['-p', 'process.pid']).toString());
    const folder = (pid, id) => { const d = path.join(pending, `files-${host}-${pid}-${id}-abcdef`); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'big.txt'), big); return d; };
    const mine = folder(dead, p.id), alive = folder(process.ppid, p.id), other = folder(dead, 'another');
    await start();
    eq([mine, alive, other].map((d) => fs.existsSync(d)), [false, true, true], 'go with the project’s own take-back, never those of a process that runs');
    check(p.whole(), 'and it is taken back');
  }
  await branchesSettled();
  console.log('recovery-shut: all assertions passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
