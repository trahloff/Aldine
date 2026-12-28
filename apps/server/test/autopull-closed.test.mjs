/**
 * Autopull while nobody has the project open (autopull.closedTick): Home and
 * assistants see what was pushed, whoever opens the paper later finds it once,
 * and nothing is decided for people who are not there.
 *
 * Real commits against file:// bare repositories; a `git` in front of the real
 * one counts what runs and can be told to be slow. STOP_CHILD: this file again,
 * as the server that is killed in the middle of a pull.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const child = process.env.STOP_CHILD ? JSON.parse(process.env.STOP_CHILD) : null;
const tmp = child?.tmp ?? fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-autopull-closed-')));

let tokenOk = true, asked = 0, down = 0;
/** Requests for a repository called silent-…, which get no answer. */
const silent = { now: 0, max: 0, all: 0 };
/** GitHub's API, and a git host that knows no repository. */
const stub = http.createServer((req, res) => {
  if (req.url.includes('/down-')) { down += 1; res.writeHead(503); res.end('Down'); return; }
  if (req.url.includes('/silent-')) {
    silent.all += 1;
    silent.max = Math.max(silent.max, ++silent.now);
    res.on('close', () => { silent.now -= 1; });
    return;
  }
  if (req.url.includes('.git/')) { asked += 1; res.writeHead(404); res.end('Not Found'); return; }
  const status = !tokenOk ? 401 : req.url === '/user' ? 200 : 404;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(status === 200 ? { login: 'owner', name: 'Owner' } : { message: 'no' }));
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));
const EVERY = 150;
Object.assign(process.env, {
  AUTH_ENABLED: '1', DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'),
  GITHUB_API_BASE: `http://127.0.0.1:${stub.address().port}`, GITHUB_URL: `http://127.0.0.1:${stub.address().port}`, GIT_STALL_SECONDS: '10', ALDINE_MCP_SYNC: '1',
  ALDINE_AUTOCOMMIT_MS: '120', AUTOPUSH_DEBOUNCE_MS: '60', AUTOPULL_POLL_MS: '150', AUTOPULL_CLOSED_MS: String(EVERY), RL_WRITE_BURST: '100000', RL_MCP_BURST: '100000',
});
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'REMOTE_PROVIDERS', 'AUTOPULL_CLOSED_DAYS', 'AUTOPULL_CLOSED_AT_ONCE', 'ALDINE_STORAGE_QUOTA_MB']) delete process.env[k];

const trace = path.join(tmp, 'trace'), slow = path.join(tmp, 'slow'), bin = path.join(tmp, 'bin');
if (!child) {
  const real = execFileSync('which', ['git']).toString().trim();
  fs.mkdirSync(bin);
  // `slow` holds seconds: a fast-forward then leaves a half-written file, as a killed git does, and waits before it goes on
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh
echo "$*" >> '${trace}'
case "$*" in *"merge --ff-only"*) if [ -f '${slow}' ]; then
  for to; do :; done
  '${real}' show "$to:main.tex" | head -c 4 > main.tex; '${real}' show "$to:new.tex" | head -c 2 > new.tex; mv gone.tex .git/gone.away 2>/dev/null; : > .git/index.lock
  sleep "$(cat '${slow}')"
  kill -0 $PPID 2>/dev/null || exit 1
  '${real}' show main:main.tex > main.tex; mv new.tex .git/new.away; mv .git/gone.away gone.tex 2>/dev/null; mv .git/index.lock .git/lock.away
fi;; esac
exec '${real}' "$@"
`, { mode: 0o755 });
  process.env.PATH = `${bin}:${process.env.PATH}`;
}

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const remotes = await import('../src/remotes.ts');
const collab = await import('../src/collab.ts');
const autopush = await import('../src/autopush.ts');
const autopull = await import('../src/autopull.ts');
const activity = await import('../src/activity.ts');
const pull = await import('../src/pull.ts');
const { beginRewrite } = await import('../src/rewriting.ts');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 60_000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch { /* git is replacing the file */ } await sleep(20); } return !!(await fn()); };

if (child) {
  void autopull.closedTick();
  setInterval(() => autopull.closedTick(), 30);
  await new Promise(() => {}); // until it is killed
}

const { registerRoutes } = await import('../src/routes.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const Fastify = (await import('fastify')).default;
collab.onAutoCommit((id, branch, push) => { if (push && branch === 'main') autopush.scheduleAutopush(id); });

const owner = await auth.register('owner@example.com', 'password123', 'Owner');
const cookie = `${auth.COOKIE}=${await auth.createSession(owner.id)}`;
await remotes.setConnection(owner.id, 'github', { token: 'owner-token', login: 'owner' });
const app = Fastify();
await registerRoutes(app);
await app.ready();
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: { id: owner.id, email: owner.email, name: owner.name }, tokenScope: { tokenId: 't', projectIds: null } }, '').connect(serverSide);
const mcp = new Client({ name: 'closed-test', version: '0' });
await mcp.connect(clientSide);
const tool = async (name, args) => { const r = await mcp.callTool({ name, arguments: args }); try { return JSON.parse(r.content[0].text); } catch { return r.content[0].text; } };

const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', ...a], { cwd, stdio: 'pipe' }).toString();
/** What git was asked to do from here on. */
const watch = () => { fs.writeFileSync(trace, ''); return () => fs.readFileSync(trace, 'utf8').split('\n').filter((l) => l && !l.includes('user.name=Kim')); };

let n = 0;
async function linked(files, extra = {}) {
  const id = `closed${++n}`;
  const bare = path.join(tmp, `${id}.git`), clone = path.join(tmp, `${id}-clone`);
  git(tmp, 'init', '-q', '--bare', '-b', 'main', bare);
  git(tmp, 'init', '-q', '-b', 'main', clone);
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(clone, f), text);
  git(clone, 'remote', 'add', 'origin', bare);
  git(clone, 'add', '-A'); git(clone, 'commit', '-qm', 'seed'); git(clone, 'push', '-q', 'origin', 'main');
  await gitops.cloneRepo(id, `file://${bare}`);
  const meta = { id, name: id, rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString(), ownerId: owner.id, share: { mode: 'private', collaborators: [] }, autopull: true, ...extra };
  store.setRemoteLink(meta, { provider: 'github', fullName: 'owner/paper', owner: 'owner', repo: 'paper', remoteBranch: 'main', cloneUrl: `file://${bare}`, connectedBy: owner.id });
  await store.writeMeta(meta);
  const work = store.repoDir(id);
  return {
    id, bare, clone, work,
    disk: (f) => { try { return fs.readFileSync(path.join(work, f), 'utf8'); } catch { return null; } },
    head: () => git(work, 'rev-parse', 'main').trim(),
    api: async (method, tail, payload) => (await app.inject({ method, url: `/api/projects/${id}/${tail}`, headers: { cookie }, payload })),
    push(edit, message = 'outside') {
      git(clone, 'fetch', '-q', 'origin'); git(clone, 'reset', '-q', '--hard', 'origin/main');
      for (const [f, fn] of Object.entries(edit)) {
        const p = path.join(clone, f);
        const next = typeof fn === 'string' ? fn : fn(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
        if (next === null) fs.rmSync(p); else fs.writeFileSync(p, next);
      }
      git(clone, 'add', '-A'); git(clone, 'commit', '-qm', message); git(clone, 'push', '-q', 'origin', 'main');
    },
  };
}
/** Every file on main is in its history. Reads objects only: a `git status` would lock the index against the autosave. */
const saved = async (p) => check(await until(() => fs.readdirSync(p.work).filter((f) => f.endsWith('.tex')).every((f) => { try { return git(p.work, 'show', `main:${f}`) === p.disk(f); } catch { return false; } })), 'the edits are saved to the history');
/** Runs `fn` between pulls: git writes the files one after the other, and the merge commit after them. */
const between = (p, fn) => gitops.withRepoLock(p.id, async () => fn());
/** Looked at no more: later tests count what runs. */
const done = async (p) => { await store.updateMeta(p.id, (m) => ({ ...m, autopull: false })); await until(() => !collab.branchOpen(p.id, 'main')); };

async function tab(p, file, branch = 'main', from = null) {
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, branch, file), {});
  const server = collab.hocuspocus.documents.get(collab.docName(p.id, branch, file));
  const doc = from ?? new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), 'server');
  if (from) Y.applyUpdate(server, Y.encodeStateAsUpdate(doc), doc);
  server.on('update', (u, origin) => { if (origin !== doc) Y.applyUpdate(doc, u, 'server'); });
  doc.on('update', (u, origin) => { if (origin !== 'server') Y.applyUpdate(server, u, doc); });
  const text = doc.getText('content');
  return { doc, read: () => text.toString(), type: (at, s) => text.insert(at, s), close: async () => { await conn.disconnect(); await until(() => !collab.branchOpen(p.id, branch)); } };
}
const paper = Array.from({ length: 24 }, (_, i) => `Line ${i} of the paper.`).join('\n') + '\n';
const append = (mark, line) => (t) => { const ls = t.split('\n'); ls[line] += ` ${mark}`; return ls.join('\n'); };
const count = (t, mark) => t.split(mark).length - 1;

const timer = setInterval(() => autopull.closedTick(), 25);
/** Several rounds pass. */
const rounds = () => sleep(EVERY * 8);

// ---- pushed while nobody is there: Home, assistants and the next to open it have it ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper });
  const a = await tab(p, 'main.tex'); a.type(0, 'EARLIER '); await a.close();
  check(await until(() => git(p.work, 'show', 'main:main.tex').startsWith('EARLIER ')), 'an edit from before is committed');
  await p.api('GET', 'since-visit?branch=main');
  const s0 = (await p.api('GET', 'since-visit?branch=main')).json();
  await p.api('POST', 'since-visit/seen', { branch: 'main', head: s0.head, asOf: s0.asOf });
  const read0 = await tool('read_file', { project: p.id, path: 'b.tex' });
  const at = Date.now();
  p.push({ 'main.tex': append('PUSHED', 12), 'b.tex': append('PUSHED', 3) }, 'Tighten the argument');
  check(await until(() => p.disk('main.tex').includes('PUSHED') && p.disk('b.tex').includes('PUSHED')), 'the pushed text comes in with nobody there');
  await until(async () => Date.parse((await activity.activitySnapshot()).get(p.id).lastEdit.at) >= at);
  const row = (await app.inject({ method: 'GET', url: '/api/projects', headers: { cookie } })).json().find((r) => r.id === p.id);
  check(Date.parse(row.lastEdit.at) >= at && row.lastEdit.byName === null, `Home shows the change, and claims nobody typed it (${JSON.stringify(row.lastEdit)})`);
  const read = await tool('read_file', { project: p.id, path: 'b.tex' });
  check(JSON.stringify(read).includes('PUSHED'), 'an assistant reads the new file');
  const refused = await tool('write_file', { project: p.id, path: 'b.tex', content: 'OLD', base_version: read0.contentVersion, message: 'Overwrite the section' });
  eq(refused.error, 'version_conflict', `and cannot overwrite it from what it read before (${JSON.stringify(refused).slice(0, 200)})`);
  const s = (await p.api('GET', 'since-visit?branch=main')).json();
  eq([s.state, s.people, s.files.map((f) => f.path).sort()], ['ok', ['Kim'], ['b.tex', 'main.tex']], 'what changed since you last looked names who pushed, and what');
  const told = await tool('changes_since', { project: p.id, since: s0.head });
  check(JSON.stringify(told).includes('Tighten the argument'), `with the commit, for an assistant that asks (${JSON.stringify(told).slice(0, 300)})`);
  const b = await tab(p, 'main.tex');
  eq([count(b.read(), 'PUSHED'), count(b.read(), 'EARLIER'), b.read()], [1, 1, p.disk('main.tex')], 'opened later, the pushed text is there once');
  // the tab from before was asleep and comes back with its old copy
  const c = await tab(p, 'main.tex', 'main', a.doc);
  eq(c.read(), b.read(), 'a tab from before the pull merges back without doubling anything');
  await Promise.all([b.close(), c.close()]); await done(p);
}

// ---- only where autopull is on ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: false });
  const trashed = await linked({ 'main.tex': paper }, { deletedAt: new Date().toISOString() });
  const long = new Date(Date.now() - 40 * 86_400_000).toISOString();
  const untouched = await linked({ 'main.tex': paper }, { createdAt: long });
  const opened = await linked({ 'main.tex': paper }, { createdAt: long });
  await db().setProjectOpen({ userId: owner.id, projectId: opened.id, at: new Date().toISOString(), branch: 'main', hidden: false });
  for (const q of [p, trashed, untouched, opened]) q.push({ 'main.tex': append('PUSHED', 12) });
  check(await until(() => opened.disk('main.tex').includes('PUSHED')), 'an old project someone opened lately is kept current');
  await rounds();
  eq([p, trashed, untouched].map((q) => q.disk('main.tex').includes('PUSHED')), [false, false, false], 'not one without autopull, in the trash or untouched for 40 days');
  await done(opened);
}

// ---- nothing new: one question to the host, nothing else ----
{
  const p = await linked({ 'main.tex': paper });
  let ran = watch();
  await until(() => ran().filter((l) => l.includes(' ls-remote ')).length >= 2);
  ran = watch();
  await until(() => ran().filter((l) => l.includes(' ls-remote ')).length >= 4);
  eq(ran().filter((l) => !l.includes(' ls-remote ')), [], 'a look without news is one git process');
  await done(p);
}

// ---- edits here that are not committed, or not pushed ----
for (const manualCommits of [false, true]) {
  const p = await linked({ 'main.tex': paper, 'b.tex': paper }, { manualCommits });
  fs.writeFileSync(path.join(p.work, 'b.tex'), append('COMMITTED', 2)(paper));
  await gitops.commitAll(p.id, 'main', 'not pushed');
  // on disk only, as after a kill before the autosave
  fs.writeFileSync(path.join(p.work, 'main.tex'), append('UNSAVED', 2)(paper));
  p.push({ [manualCommits ? 'b.tex' : 'main.tex']: append('PUSHED', 20), 'c.tex': 'New.\n' });
  check(await until(() => p.disk('c.tex')), 'the pull comes');
  const all = await between(p, () => p.disk('main.tex') + p.disk('b.tex'));
  eq(['COMMITTED', 'UNSAVED', 'PUSHED'].map((m) => count(all, m)), [1, 1, 1], 'beside the edits made here');
  if (manualCommits) eq(await gitops.uncommittedPaths(p.id, 'main'), ['main.tex'], 'which stay uncommitted where people commit by hand');
  await done(p);
}

// ---- the kept document holds more than the file (the machine went down before the file was on disk) ----
{
  const p = await linked({ 'main.tex': paper });
  const a = await tab(p, 'main.tex'); a.type(0, 'ONLY IN THE DOCUMENT '); await a.close();
  await saved(p);
  git(p.work, 'reset', '-q', '--hard', 'HEAD~1');
  p.push({ 'main.tex': append('PUSHED', 20) });
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'the pull comes');
  const b = await tab(p, 'main.tex');
  eq(b.read(), append('PUSHED', 20)(paper), 'the document is the file, each line once');
  await b.close(); await done(p);
}

// ---- a conflict: nothing moves until a person is there ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper });
  const a = await tab(p, 'main.tex'); a.type(paper.indexOf('Line 5') + 6, ' MINE'); await a.close();
  await until(() => git(p.work, 'show', 'main:main.tex').includes('MINE'));
  const before = [p.head(), p.disk('main.tex'), p.disk('b.tex'), git(p.work, 'branch', '--list'), git(p.work, 'status', '--porcelain')];
  const ran = watch();
  p.push({ 'main.tex': (t) => t.replace('Line 5 of', 'Line 5 THEIRS of'), 'b.tex': append('PUSHED', 3) });
  check(await until(() => autopull.autopullPause(p.id)?.reason === 'conflict'), 'the conflict is found');
  const from = ran().length;
  await rounds();
  eq(ran().slice(from).filter((l) => / fetch |merge-tree/.test(l)), [], 'and not worked out again while neither side moves');
  eq([p.head(), p.disk('main.tex'), p.disk('b.tex'), git(p.work, 'branch', '--list'), git(p.work, 'status', '--porcelain')], before, 'files, history and branches are as they were');
  const r = await tool('sync_status', { project: p.id });
  check(r.autopull === true && /changed the same lines in main\.tex/.test(r.autopullPaused?.reason), `an assistant is told (${JSON.stringify(r)})`);
  const s = (await p.api('GET', 'remote/status')).json();
  eq([s.behind, s.autopull.paused?.reason, s.autopullClosed], [1, 'conflict', true], 'and who opens the project gets the notice at once');
  // the host is away for a while, and then a person comes: the conflict is not forgotten
  const { cloneUrl } = (await store.readMeta(p.id)).remote;
  const at = (url) => store.updateMeta(p.id, (m) => ({ ...m, remote: { ...m.remote, cloneUrl: url } }));
  await at(`${process.env.GITHUB_URL}/owner/down-conflict.git`);
  check(await until(() => autopull.autopullPause(p.id)?.code === 'unreachable'), 'the outage is noted');
  await at(cloneUrl);
  autopull.autopullStatus(p.id);
  check(await until(() => autopull.autopullPause(p.id)?.reason === 'conflict'), 'and the conflict is told again after it');
  // settled on the host: it goes on by itself
  git(p.clone, 'reset', '-q', '--hard', 'HEAD~1'); git(p.clone, 'push', '-qf', 'origin', 'main');
  p.push({ 'b.tex': append('SETTLED', 3) });
  check(await until(() => p.disk('b.tex').includes('SETTLED')), 'and it goes on when the host no longer disagrees');
  check(await until(() => autopull.autopullPause(p.id) === null), 'the notice is gone');
  await done(p);
}

// ---- someone opens the paper, and an assistant writes, while git is at it ----
{
  const p = await linked({ 'main.tex': paper, 'gone.tex': 'Going.\n', 'b.tex': paper });
  const old = await tab(p, 'gone.tex'); await old.close();
  p.push({ 'main.tex': append('PUSHED', 20), 'new.tex': 'New.\n', 'gone.tex': () => null });
  fs.writeFileSync(slow, '1');
  check(await until(() => p.disk('main.tex')?.length === 4), 'git is in the middle of it');
  const writing = tool('edit_file', { project: p.id, path: 'main.tex', edits: [{ quote: 'Line 1 of the paper.', replacement: 'Line 1 by an assistant.' }], message: 'Say who' });
  const a = await tab(p, 'main.tex');
  a.type(0, 'TYPED ');
  fs.renameSync(slow, `${slow}-off`);
  const w = await writing;
  check(!w.error, `the write goes through (${JSON.stringify(w).slice(0, 200)})`);
  check(await until(() => p.disk('main.tex').startsWith('TYPED')), 'typing is stored');
  eq(['PUSHED', 'TYPED', 'by an assistant'].map((m) => count(a.read(), m)), [1, 1, 1], 'the document has all three once');
  eq(p.disk('main.tex'), a.read(), 'and so has the file');
  eq([p.disk('new.tex'), p.disk('gone.tex')], ['New.\n', null], 'new and deleted files too');
  await a.close(); await done(p);
}

// ---- renamed, deleted and made again; other branches ----
{
  const p = await linked({ 'main.tex': paper, 'intro.tex': paper, 'old.tex': 'Old text.\n' });
  for (const f of ['main.tex', 'intro.tex', 'old.tex']) { const a = await tab(p, f); a.type(0, '% '); await a.close(); }
  await saved(p);
  await gitops.pushToRemote(p.id, 'main', `file://${p.bare}`);
  await gitops.createBranch(p.id, 'draft');
  const d = await tab(p, 'main.tex', 'draft'); d.type(0, 'DRAFT '); await d.close();
  await until(() => git(p.work, 'show', 'draft:main.tex').startsWith('DRAFT'));
  fs.writeFileSync(path.join(store.branchDir(p.id, 'draft'), 'intro.tex'), 'uncommitted on draft\n');
  const draft = () => [git(p.work, 'rev-parse', 'draft'), fs.readFileSync(path.join(store.branchDir(p.id, 'draft'), 'main.tex'), 'utf8'), fs.readFileSync(path.join(store.branchDir(p.id, 'draft'), 'intro.tex'), 'utf8')];
  const before = draft();
  p.push({ 'intro.tex': () => null, 'introduction.tex': `% ${paper}`, 'old.tex': () => null });
  check(await until(() => p.disk('introduction.tex')), `a rename comes in (${JSON.stringify(autopull.autopullPause(p.id))})`);
  eq([p.disk('intro.tex'), p.disk('old.tex')], [null, null], 'the old names are gone');
  p.push({ 'old.tex': 'Written anew.\n' });
  check(await until(() => p.disk('old.tex')), 'a file made again under a deleted name');
  for (const [f, text] of [['introduction.tex', `% ${paper}`], ['old.tex', 'Written anew.\n']]) {
    const a = await tab(p, f); eq(a.read(), text, `${f} opens with its own text, once`); await a.close();
  }
  eq(draft(), before, 'another branch is not touched');
  await done(p);
}

// ---- the server is killed while git moves the files ----
{
  const p = await linked({ 'main.tex': paper, 'gone.tex': 'Going.\n', 'b.tex': paper });
  const a = await tab(p, 'main.tex'); a.type(0, 'MINE '); await a.close();
  await until(() => git(p.work, 'show', 'main:main.tex').startsWith('MINE'));
  clearInterval(timer);
  await sleep(300);
  fs.writeFileSync(path.join(p.work, 'b.tex'), append('UNSAVED', 2)(paper));
  p.push({ 'main.tex': append('PUSHED', 20), 'new.tex': 'New.\n', 'gone.tex': () => null });
  fs.writeFileSync(slow, '3');
  const server = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url)], { env: { ...process.env, STOP_CHILD: JSON.stringify({ tmp }) }, stdio: ['ignore', 'inherit', 'inherit'] });
  const ended = new Promise((r) => server.on('exit', r));
  check(await until(() => p.disk('main.tex')?.length === 4 && p.disk('new.tex') === 'Ne'), 'git is in the middle of it');
  server.kill('SIGKILL'); await ended;
  fs.renameSync(slow, `${slow}-off`);
  await sleep(3500); // its git, an orphan, ends as well
  check(fs.readdirSync(path.join(tmp, 'meta', 'running-pulls')).length === 1, 'the pull is noted');
  fs.writeFileSync(path.join(p.work, '.git', 'ORIG_HEAD.lock'), '');
  await sleep(20);
  gitops._setStartedAt(Date.now()); // the locks are from before this start
  await pull.finishPulls();
  eq([p.disk('main.tex'), p.disk('new.tex'), p.disk('gone.tex')], [`MINE ${paper}`, null, 'Going.\n'], 'the next start has the files as before the pull');
  check(p.disk('b.tex').includes('UNSAVED'), 'and leaves edits elsewhere alone');
  check(!fs.existsSync(path.join(p.work, '.git', 'ORIG_HEAD.lock')), 'no lock of the killed git is left, whichever it held');
  eq(fs.readdirSync(path.join(tmp, 'meta', 'running-pulls')), [], 'once');
  const again = setInterval(() => autopull.closedTick(), 25);
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'then the pull comes');
  clearInterval(again);
  await saved(p);
  eq([p.disk('main.tex'), p.disk('new.tex'), p.disk('gone.tex')], [append('PUSHED', 20)(`MINE ${paper}`), 'New.\n', null], 'with everything once');
  check(git(p.work, 'log', '--format=%H', 'main').trim().split('\n').every((h) => git(p.work, 'show', `${h}:main.tex`).length > 100), 'and no half file in the history');
  await done(p);
}

// ---- a pull noted long ago: what was written since stays ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper }, { manualCommits: true, autopull: false });
  const odd = ['"quoted".tex', 'two\nlines.tex'];
  p.push({ 'main.tex': append('PUSHED', 20), 'b.tex': append('PUSHED', 3), 'new.tex': 'New.\n', [odd[0]]: 'New.\n', [odd[1]]: 'New.\n' });
  const { tip, head } = await gitops.pollRemote(p.id, 'main', `file://${p.bare}`);
  fs.writeFileSync(path.join(tmp, 'meta', 'running-pulls', `${p.id}.json`), JSON.stringify({ from: head, target: tip }));
  fs.writeFileSync(path.join(p.work, 'main.tex'), append('WRITTEN SINCE', 2)(paper));
  fs.writeFileSync(path.join(p.work, 'new.tex'), 'Mine.\n');
  fs.writeFileSync(path.join(p.work, 'b.tex'), append('PUSHED', 3)(paper));
  for (const f of odd) fs.writeFileSync(path.join(p.work, f), 'Ne');
  await pull.finishPulls();
  eq(odd.map(p.disk), [null, null], 'also files with odd names');
  eq([p.disk('main.tex'), p.disk('new.tex'), p.disk('b.tex')], [append('WRITTEN SINCE', 2)(paper), 'Mine.\n', paper], 'only what the pull wrote is taken back');
}
{
  const p = await linked({ 'main.tex': paper, 'part': 'A file.\n' }, { autopull: false });
  p.push({ 'part': () => null });
  fs.mkdirSync(path.join(p.clone, 'part')); fs.writeFileSync(path.join(p.clone, 'part', 'in.tex'), 'In.\n');
  git(p.clone, 'add', '-A'); git(p.clone, 'commit', '-qm', 'a folder now'); git(p.clone, 'push', '-q', 'origin', 'main');
  const { tip, head } = await gitops.pollRemote(p.id, 'main', `file://${p.bare}`);
  fs.rmSync(path.join(p.work, 'part')); fs.mkdirSync(path.join(p.work, 'part'));
  fs.writeFileSync(path.join(p.work, 'part', 'in.tex'), 'In.\n'); fs.writeFileSync(path.join(p.work, 'part', 'mine.tex'), 'Mine.\n');
  await gitops.withRepoLock(p.id, () => gitops.undoFastForwardHeld(p.id, head, tip));
  eq([p.disk('part/in.tex'), p.disk('part/mine.tex')], [null, 'Mine.\n'], 'a folder with a file of somebody in it is not replaced by the old file');
}

// ---- locks from before the start: gone, unless a git is at work ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: false });
  const ref = path.join('refs', 'aldine', `status-${crypto.createHash('sha1').update('main').digest('hex').slice(0, 16)}`);
  await gitops.pollRemote(p.id, 'main', `file://${p.bare}`);
  const locks = [`${ref}.lock`, 'ORIG_HEAD.lock'].map((f) => path.join(p.work, '.git', f));
  for (const f of locks) fs.writeFileSync(f, '');
  p.push({ 'main.tex': append('PUSHED', 3) });
  await sleep(20); gitops._setStartedAt(Date.now());
  const theirs = spawn('git', ['hash-object', '--stdin'], { cwd: p.work, stdio: ['pipe', 'ignore', 'ignore'] });
  const ended = new Promise((r) => theirs.on('exit', r));
  await sleep(500);
  const look = () => gitops.pollRemote(p.id, 'main', `file://${p.bare}`).then((r) => r.behind, () => 'failed');
  eq([await look(), locks.map((f) => fs.existsSync(f))], ['failed', [true, true]], 'while a git runs in the project, its locks stay');
  theirs.stdin.end(); await ended;
  eq([await look(), locks.map((f) => fs.existsSync(f))], [1, [false, false]], 'after it they go, before the first fetch');
}
const timer2 = setInterval(() => autopull.closedTick(), 25);

// ---- the account lost its access: it stops, says why, and goes on with a new token ----
{
  const p = await linked({ 'main.tex': paper });
  p.push({ 'main.tex': append('PUSHED', 3) });
  fs.renameSync(p.bare, `${p.bare}-gone`); tokenOk = false;
  check(await until(() => autopull.autopullPause(p.id)?.code === 'token-invalid'), 'the pause names the token');
  const ran = watch();
  await rounds();
  eq(ran().filter((l) => l.includes(' ls-remote ')), [], 'a refused token is not tried again');
  const s = await tool('sync_status', { project: p.id });
  check(/rejected/.test(JSON.stringify(s)), `the reason is where the sync status is (${JSON.stringify(s)})`);
  fs.renameSync(`${p.bare}-gone`, p.bare); tokenOk = true;
  autopull.retryFailedAutopulls(); // as connecting an account does
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'a new token brings the commits in');

  // the repository is out of its reach: three refusals, then rest
  const q = await linked({ 'main.tex': paper });
  await store.updateMeta(q.id, (m) => ({ ...m, remote: { ...m.remote, cloneUrl: `${process.env.GITHUB_API_BASE}/owner/paper.git` } }));
  check(await until(() => autopull.autopullPause(q.id)?.code === 'repo-missing', 20_000), `the pause says why (${JSON.stringify(autopull.autopullPause(q.id))})`);
  await sleep(EVERY * 30);
  const total = asked;
  await sleep(EVERY * 30);
  check(asked === total && total > 0, `it is left alone (${total}, then ${asked} requests)`);
  check(!fs.readFileSync(path.join(q.work, '.git', 'config'), 'utf8').includes('owner-token'), 'no token in .git/config');

  // nobody's account is connected
  await store.updateMeta(q.id, (m) => ({ ...m, remote: { ...m.remote, connectedBy: 'someone-gone' } }));
  autopull.resetAutopull(q.id);
  check(await until(() => autopull.autopullPause(q.id)?.code === 'no-connection'), 'the pause says nobody can pull');
  eq(asked, total, 'another member’s token is not borrowed');
  await done(p); await done(q);
}

// ---- who linked the repository no longer has access: their account is not used, nobody there or not ----
{
  let k = 0;
  const member = async () => {
    const u = await auth.register(`linker${++k}@example.com`, 'password123', 'Linker');
    await db().setEmailPending(u.id, null);
    await remotes.setConnection(u.id, 'github', { token: `linker-token-${k}`, login: 'linker' });
    return { ...u, email: `linker${k}@example.com` };
  };
  const byMember = async (u) => {
    const p = await linked({ 'main.tex': paper }, { share: { mode: 'private', collaborators: [u.email], links: [] } });
    await store.updateMeta(p.id, (m) => ({ ...m, remote: { ...m.remote, connectedBy: u.id } }));
    autopull.resetAutopull(p.id);
    p.push({ 'main.tex': append('FIRST', 3) });
    check(await until(() => p.disk('main.tex').includes('FIRST')), 'the account of a member who linked it is used');
    return p;
  };
  const refusedFor = async (p, what) => {
    p.push({ 'main.tex': append('SECOND', 9) });
    check(await until(() => autopull.autopullPause(p.id)?.code === 'no-connection'), `${what}: it pauses`);
    const ran = watch();
    eq(await autopull.pullNow(p.id), false, `${what}: nor with someone there`);
    await rounds();
    eq(ran().filter((l) => / ls-remote | fetch /.test(l)), [], `${what}: the host is not asked`);
    check(!p.disk('main.tex').includes('SECOND'), `${what}: nothing comes in`);
  };

  const gone = await member();
  const p = await byMember(gone);
  await store.updateMeta(p.id, (m) => ({ ...m, share: { ...m.share, collaborators: [] } }));
  await refusedFor(p, 'removed from the project');
  const said = /person who linked the repository no longer has access.*Git access/;
  check(said.test((await tool('sync_status', { project: p.id })).autopullPaused?.reason), 'an assistant is told what to do');
  const s = (await p.api('GET', 'remote/status')).json();
  check(said.test(s.autopull.paused?.message) && s.autopull.paused.code === 'no-connection', 'and so is the branch menu');
  await remotes.setProjectConnection(p.id, 'github', { token: 'project-token', login: 'paper-bot' });
  autopull.resetAutopull(p.id); // as storing a token does
  check(await until(() => p.disk('main.tex').includes('SECOND')), 'a token on the project brings the commits in');
  eq(autopull.autopullPause(p.id), null, 'and the notice goes');
  await done(p);

  const del = await member();
  const q = await byMember(del);
  await auth.deleteAccount(del.id);
  // a connection that outlived its account
  await remotes.setConnection(del.id, 'github', { token: 'linker-token', login: 'linker' });
  await refusedFor(q, 'account deleted');
  await done(q);

  const off = await member();
  const o = await byMember(off);
  await db().setDisabled(off.id, new Date().toISOString());
  await refusedFor(o, 'account disabled');
  await db().setDisabled(off.id, null);
  autopull.resetAutopull(o.id);
  check(await until(() => o.disk('main.tex').includes('SECOND')), 'enabled again, it goes on');
  await done(o);
}

// ---- nor does it serve autopush, or another member's Pull ----
{
  const mail = 'left@example.com';
  const left = await auth.register(mail, 'password123', 'Left'), mate = await auth.register('mate@example.com', 'password123', 'Mate');
  for (const u of [left, mate]) await db().setEmailPending(u.id, null);
  await remotes.setConnection(left.id, 'github', { token: 'left-token', login: 'left' });
  const as = `${auth.COOKIE}=${await auth.createSession(mate.id)}`;
  const share = (...collaborators) => ({ mode: 'private', collaborators: ['mate@example.com', ...collaborators], links: [] });
  const p = await linked({ 'main.tex': paper }, { autopull: false, autopush: true, share: share(mail) });
  const by = (id) => store.updateMeta(p.id, (m) => ({ ...m, remote: { ...m.remote, connectedBy: id } }));
  const call = async (method, tail) => { const r = await app.inject({ method, url: `/api/projects/${p.id}/remote/${tail}`, headers: { cookie: as }, payload: method === 'POST' ? {} : undefined }); return { status: r.statusCode, ...r.json() }; };
  const edit = async (mark) => { const a = await tab(p, 'main.tex'); a.type(0, mark); await a.close(); };
  const host = () => git(p.bare, 'show', 'main:main.tex');
  await by(left.id);
  await edit('ONE ');
  check(await until(() => host().includes('ONE')), 'a member who linked it: autopush uses their account');
  eq([(await call('GET', 'access')).source, (await call('POST', 'pull')).status], ['linker', 200], 'and so does the Pull of a member without one');

  await store.updateMeta(p.id, (m) => ({ ...m, share: share() }));
  await edit('TWO ');
  const failure = async () => (await store.readMeta(p.id)).autopushFailure?.message;
  check(await until(async () => /no longer has access.*Git access/.test(await failure())), `removed: autopush says why it stopped (${await failure()})`);
  check(!host().includes('TWO'), 'and pushes nothing');
  for (const what of ['pull', 'push']) {
    const r = await call('POST', what);
    check(r.status === 400 && r.code === 'no-connection' && /no longer has access.*Connect GitHub to sync/.test(r.error), `${what} says so too (${JSON.stringify(r)})`);
  }
  eq((await call('GET', 'access')).source, null, 'Git access names no account');
  await remotes.setConnection(mate.id, 'github', { token: 'mate-token', login: 'mate' });
  eq([(await call('GET', 'access')).source, (await call('POST', 'push')).status], ['own', 200], 'with an account of their own they can sync');
  await remotes.disconnect(mate.id, 'github');

  // ---- linked before sign-in was switched on, claimed since ----
  await remotes.setConnection('local', 'github', { token: 'server-token', login: 'server' });
  await by('local');
  await edit('THREE ');
  check(await until(() => host().includes('THREE')), 'a link from before sign-in: autopush goes on');
  eq((await call('POST', 'pull')).status, 200, 'and so does Pull');
  await store.updateMeta(p.id, (m) => ({ ...m, autopull: true }));
  p.push({ 'main.tex': append('PUSHED', 9) });
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'and autopull');
  await remotes.disconnect('local', 'github');
  check(await until(() => autopull.autopullPause(p.id)?.code === 'no-connection'), 'without that connection it pauses');
  check(/^The account that linked this project can no longer pull it/.test(autopull.autopullPause(p.id).message), 'and does not speak of a person who left');
  await done(p);
}

// ---- a pull with nobody there pushes nothing; a person's own edit is still pushed ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper }, { autopush: true });
  const host = () => git(p.bare, 'rev-parse', 'main').trim();
  fs.writeFileSync(path.join(p.work, 'b.tex'), append('WAITED', 2)(paper));
  await gitops.commitAll(p.id, 'main', 'an earlier push failed');
  fs.writeFileSync(path.join(p.work, 'b.tex'), append('LEFT', 6)(p.disk('b.tex'))); // as after a kill before the autosave
  p.push({ 'main.tex': append('PUSHED', 12) });
  const at = host();
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'the pull comes');
  check((await between(p, () => git(p.work, 'log', '--format=%P', '-1', 'main'))).trim().split(' ').length === 2, 'as a merge');
  await rounds();
  eq([host(), autopush.autopushStats(p.id).pending], [at, false], 'neither its merge nor the edits it committed are pushed');
  const a = await tab(p, 'main.tex'); a.type(0, 'TYPED '); await a.close();
  check(await until(() => git(p.bare, 'show', 'main:main.tex').startsWith('TYPED')), 'the next edit someone makes is');
  const all = git(p.bare, 'show', 'main:main.tex') + git(p.bare, 'show', 'main:b.tex');
  eq(['TYPED', 'PUSHED', 'WAITED', 'LEFT'].map((m) => count(all, m)), [1, 1, 1, 1], 'with all that waited, once');

  // an edit whose autosave is still to come is committed by it, not by the pull
  collab.scheduleCommit(p.id, 'main');
  check(collab.autosavePending(p.id, 'main'), 'an autosave is on its way');
  p.push({ 'main.tex': append('LATER', 15) });
  const keep = setInterval(() => collab.scheduleCommit(p.id, 'main'), 20);
  fs.writeFileSync(path.join(p.work, 'b.tex'), append('LAST', 9)(p.disk('b.tex')));
  await rounds();
  check(!p.disk('main.tex').includes('LATER'), 'the pull lets it go first');
  clearInterval(keep);
  check(await until(() => git(p.bare, 'show', 'main:b.tex').includes('LAST')), 'so the edit is pushed');
  check(await until(() => p.disk('main.tex').includes('LATER')), 'and the pull comes');

  // it comes soon after, not a whole interval later
  const again = setInterval(() => collab.scheduleCommit(p.id, 'main'), 20);
  collab.scheduleCommit(p.id, 'main');
  process.env.AUTOPULL_CLOSED_MS = '12000';
  p.push({ 'main.tex': append('SOON', 18) });
  const ran = watch();
  check(await until(() => ran().some((l) => l.includes(' fetch '))), 'a look finds the news while a save is to come');
  await sleep(300);
  const free = Date.now(); clearInterval(again);
  check(await until(() => p.disk('main.tex').includes('SOON')), 'the pull comes');
  check(Date.now() - free < 7000, `long before the next regular look (${Date.now() - free} ms of 9000 to 15000)`);
  process.env.AUTOPULL_CLOSED_MS = String(EVERY);
  await done(p);
}

// ---- a host that is down is asked for one project, not for each ----
for (const how of ['silent', 'down']) {
  process.env.GIT_STALL_SECONDS = how === 'silent' ? '1' : '10';
  const all = [];
  for (let i = 0; i < 12; i++) {
    const p = await linked({ 'main.tex': paper }, { autopull: false });
    await store.updateMeta(p.id, (m) => ({ ...m, autopull: true, remote: { ...m.remote, cloneUrl: `${process.env.GITHUB_URL}/owner/${how}-${p.id}.git` } }));
    all.push(p);
  }
  const well = await linked({ 'main.tex': paper });
  well.push({ 'main.tex': append('PUSHED', 3) });
  check(await until(() => well.disk('main.tex').includes('PUSHED')), 'a project on another host is served meanwhile');
  if (how === 'silent') {
    check(await until(() => silent.all >= 2), 'the host is asked');
    check(silent.max <= 2, `two at once (${silent.max})`);
  } else {
    check(await until(() => down > 0), 'the host is asked');
    const from = down;
    await sleep(EVERY * 30);
    check(down - from <= 24, `twelve projects in thirty rounds, on a host that is down: ${down - from} requests`);
  }
  for (const p of all) await done(p);
  await done(well);
}
process.env.GIT_STALL_SECONDS = '10';

// ---- another server has the project ----
{
  const p = await linked({ 'main.tex': paper });
  let other = true;
  const held = new Set();
  db().claimProject = async (id) => { if (other) return false; held.add(id); return true; };
  db().releaseProject = async (id) => { held.delete(id); };
  p.push({ 'main.tex': append('PUSHED', 3) });
  await rounds();
  check(!p.disk('main.tex').includes('PUSHED'), 'what another server works on is left to it');
  other = false;
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'and taken once it lets go');
  check(await until(() => held.size === 0), 'the claim ends with the look');
  delete db().claimProject; delete db().releaseProject;
  await done(p);
}

// ---- the git of a killed server is still at work in it ----
{
  const p = await linked({ 'main.tex': paper });
  const finish = beginRewrite(p.id, 'main', true);
  p.push({ 'main.tex': append('PUSHED', 3) });
  const ran = watch();
  await rounds();
  eq(ran(), [], 'a project that is still shut is not looked at');
  finish();
  check(await until(() => p.disk('main.tex').includes('PUSHED')), 'and looked at once it opens');
  await done(p);
}

// ---- switched off ----
{
  process.env.AUTOPULL_CLOSED_MS = '0';
  const p = await linked({ 'main.tex': paper });
  p.push({ 'main.tex': append('PUSHED', 3) });
  await rounds();
  check(!p.disk('main.tex').includes('PUSHED'), 'AUTOPULL_CLOSED_MS=0: only while someone has it open');
  eq((await p.api('GET', 'remote/status')).json().autopullClosed, false, 'and the menu can say so');
}

clearInterval(timer2);
console.log('autopull-closed: all assertions passed');
await app.close();
stub.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
