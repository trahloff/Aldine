/**
 * Autopull (autopull.ts, pull.ts): a push to the git host reaches open
 * documents without a click, and no text of either side is lost while people
 * type, autosaves commit and autopush pushes.
 *
 * Real documents, commits and pushes against a file:// bare repository; a
 * GitHub stub answers whose token it is. A "tab" is a Yjs document of its own
 * whose updates reach the server late and in batches, as over a socket.
 * SEED=<n> repeats one random run. Env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

let tokenOk = true;
const stub = http.createServer((req, res) => {
  const status = !tokenOk ? 401 : req.url === '/user' ? 200 : 404;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(status === 200 ? { login: 'owner', name: 'Owner' } : { message: 'no' }));
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-autopull-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.GITHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
process.env.ALDINE_AUTOCOMMIT_MS = '120';
process.env.AUTOPUSH_DEBOUNCE_MS = '60';
process.env.AUTOPULL_POLL_MS = '150';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'REMOTE_PROVIDERS']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const remotes = await import('../src/remotes.ts');
const collab = await import('../src/collab.ts');
const autopush = await import('../src/autopush.ts');
const autopull = await import('../src/autopull.ts');
const { pullIntoEditors } = await import('../src/pull.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
// as index.ts wires them
collab.onAutoCommit((id, branch) => { if (branch === 'main') autopush.scheduleAutopush(id); });
autopush.setPullFirstHandler(async (id) => (await store.readMeta(id)).autopull === true && autopull.pullNow(id));

const owner = await auth.register('owner@example.com', 'password123', 'Owner');
const cookie = `${auth.COOKIE}=${await auth.createSession(owner.id)}`;
await remotes.setConnection(owner.id, 'github', { token: 'owner-token', login: 'owner' });
const app = Fastify();
await registerRoutes(app);
await app.ready();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 90_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(20); } return !!(await fn()); };
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=u', '-c', 'user.email=u@u', ...a], { cwd, stdio: 'pipe' }).toString();

let n = 0;
/** A host repository with `files`, a clone someone works in, and a project linked to it. */
async function linked(files, extra = {}) {
  const id = `autopull${++n}`;
  const bare = path.join(tmp, `${id}.git`);
  const clone = path.join(tmp, `${id}-clone`);
  git(tmp, 'init', '-q', '--bare', '-b', 'main', bare);
  git(tmp, 'init', '-q', '-b', 'main', clone);
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(clone, f), text);
  git(clone, 'remote', 'add', 'origin', bare);
  git(clone, 'add', '-A'); git(clone, 'commit', '-qm', 'seed'); git(clone, 'push', '-q', 'origin', 'main');
  await gitops.cloneRepo(id, `file://${bare}`);
  const meta = { id, name: id, rootFile: 'main.tex', engine: 'pdf', createdAt: new Date().toISOString(), ownerId: owner.id, share: { mode: 'private', collaborators: [] }, ...extra };
  store.setRemoteLink(meta, { provider: 'github', fullName: 'owner/paper', owner: 'owner', repo: 'paper', remoteBranch: 'main', cloneUrl: `file://${bare}`, connectedBy: owner.id });
  await store.writeMeta(meta);
  const work = store.repoDir(id);
  return {
    id, bare, clone, work,
    disk: (f) => fs.readFileSync(path.join(work, f), 'utf8'),
    host: (f) => git(tmp, '--git-dir', bare, 'show', `main:${f}`),
    head: () => git(work, 'rev-parse', 'main').trim(),
    hostHead: () => git(tmp, '--git-dir', bare, 'rev-parse', 'main').trim(),
    api: (method, tail, payload) => app.inject({ method, url: `/api/projects/${id}/remote/${tail}`, headers: { cookie }, payload }),
    /** Someone's commit from their own machine: `edit` maps a file's text. */
    push(edit, message = 'outside') {
      for (;;) {
        git(clone, 'fetch', '-q', 'origin'); git(clone, 'reset', '-q', '--hard', 'origin/main');
        for (const [f, fn] of Object.entries(edit)) {
          const p = path.join(clone, f);
          const next = fn(fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
          if (next === null) fs.rmSync(p); else fs.writeFileSync(p, next);
        }
        git(clone, 'add', '-A'); git(clone, 'commit', '-qm', message);
        try { git(clone, 'push', '-q', 'origin', 'main'); return; } catch { /* autopush was first */ }
      }
    },
  };
}

/** A tab with `file` open. `lag` > 0: its updates travel late, both ways. */
async function tab(p, file, lag = 0) {
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', file), {});
  const server = collab.hocuspocus.documents.get(collab.docName(p.id, 'main', file));
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(server), 'server');
  const later = (fn) => (lag ? setTimeout(fn, Math.random() * lag) : fn());
  server.on('update', (u, origin) => { if (origin !== doc) later(() => Y.applyUpdate(doc, u, 'server')); });
  doc.on('update', (u, origin) => { if (origin !== 'server') later(() => Y.applyUpdate(server, u, doc)); });
  const text = doc.getText('content');
  return { conn, server, doc, text, read: () => text.toString(), type: (at, s) => text.insert(at, s), close: () => conn.disconnect() };
}

const paper = Array.from({ length: 24 }, (_, i) => `Line ${i} of the paper.`).join('\n') + '\n';
const append = (mark, line) => (t) => { const ls = t.split('\n'); ls[line] += ` ${mark}`; return ls.join('\n'); };
const tick = async (id) => { autopull.resetAutopull(id); await autopull.pullNow(id); };

// ---- a project that did not ask for it behaves as before ----
{
  const p = await linked({ 'main.tex': paper });
  const a = await tab(p, 'main.tex');
  const before = p.head();
  p.push({ 'main.tex': append('OUT', 3) });
  autopull.autopullTick(); await sleep(400); autopull.autopullTick(); await sleep(200);
  eq(p.head(), before, 'without autopull nothing comes in by itself');
  const s = (await p.api('GET', 'status')).json();
  eq([s.behind, 'autopull' in s], [1, false], 'the status says what waits, and nothing of autopull');
  eq((await p.api('POST', 'autopull', { enabled: 'yes' })).statusCode, 400, 'the switch takes a boolean');
  eq((await p.api('POST', 'autopull', { enabled: true })).json(), { ok: true, autopull: true }, 'the owner turns it on');
  autopull.autopullTick();
  check(await until(() => a.read().includes('OUT')), 'then the commit reaches the open document');
  const t = (await p.api('GET', 'status')).json();
  eq([t.ahead, t.behind, t.autopull.paused, t.autopull.pulled.commits], [0, 0, null, 1], 'the status is level and names one commit');
  eq(p.head(), p.hostHead(), 'a main with nothing of its own takes the host commit itself, no merge');
  await a.close();
}

// ---- nobody has it open: no look at the host; several tabs: one look ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper }, { autopull: true });
  p.push({ 'main.tex': append('OUT', 3) });
  const before = p.head();
  autopull.autopullTick(); await sleep(300);
  eq(p.head(), before, 'a project nobody has open is left alone');
  const tabs = [await tab(p, 'main.tex'), await tab(p, 'main.tex'), await tab(p, 'b.tex')];
  const trace = path.join(tmp, 'trace'), bin = path.join(tmp, 'bin'), PATH = process.env.PATH;
  fs.mkdirSync(bin);
  const real = execFileSync('which', ['git']).toString().trim();
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\necho "$*" >> '${trace}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${bin}:${PATH}`;
  autopull.autopullTick(); autopull.autopullTick();
  check(await until(() => tabs[0].read().includes('OUT') && tabs[1].read().includes('OUT')), 'every tab gets it');
  await until(() => !!autopull.autopullStatus(p.id).pulled);
  await Promise.all([1, 2, 3].map(() => p.api('GET', 'status')));
  process.env.PATH = PATH;
  const fetches = fs.readFileSync(trace, 'utf8').split('\n').filter((l) => l.includes(' fetch ')).length;
  eq(fetches, 1, 'three tabs and three status requests are one fetch');
  for (const t of tabs) await t.close();
}

// ---- typed while git merges: neither the typing nor the pushed text goes ----
for (const crlf of [false, true]) {
  const eol = (t) => (crlf ? t.replace(/\n/g, '\r\n') : t);
  const p = await linked({ 'main.tex': eol(paper) }, { autopull: true });
  const a = await tab(p, 'main.tex');
  p.push({ 'main.tex': (t) => eol(append('OUTSIDE', 20)(t.replace(/\r\n/g, '\n'))) });
  a.type(0, 'UNSAVED ');
  let typed = 0;
  const typing = setInterval(() => { if (typed < 400) a.type(0, `k${typed++} `); if (typed % 3 === 0) collab.flushBranchDocs(p.id, 'main'); }, 5);
  await tick(p.id);
  clearInterval(typing);
  collab.flushBranchDocs(p.id, 'main');
  const text = a.read();
  check(text.includes('OUTSIDE') && text.includes('UNSAVED'), 'both sides are in the document');
  eq([...Array(typed).keys()].filter((i) => text.split(`k${i} `).length !== 2), [], `all ${typed} strokes typed during the pull are there once`);
  eq(p.disk('main.tex'), eol(text), `and on disk${crlf ? ', with its CRLF endings' : ''}`);
  check(git(p.work, 'show', 'main:main.tex').includes('OUTSIDE'), 'main has the pushed commit');
  await a.close();
}

// ---- the last tab closes during the merge ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true });
  const a = await tab(p, 'main.tex');
  p.push({ 'main.tex': append('OUTSIDE', 20) });
  const { tip } = await gitops.pollRemote(p.id, 'main', `file://${p.bare}`);
  await gitops.withRepoLock(p.id, () => collab.rewriteUnderDocs(p.id, 'main', async () => {
    a.type(0, 'LAST WORDS ');
    void a.close(); // stores at once, and drops the document
    await sleep(50);
    await gitops.fastForwardHeld(p.id, tip);
    return ['main.tex'];
  }));
  check(await until(() => p.disk('main.tex').includes('LAST WORDS')), 'what was typed before the tab closed is stored');
  check(p.disk('main.tex').includes('OUTSIDE'), 'on top of what was pushed');
  const b = await tab(p, 'main.tex');
  eq(b.read(), p.disk('main.tex'), 'and the next tab opens on both');
  await b.close();
}

// ---- a real conflict: nothing changes, it is said once, Keep both settles it ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true });
  const a = await tab(p, 'main.tex');
  a.type(paper.indexOf('Line 5') + 6, ' MINE');
  p.push({ 'main.tex': (t) => t.replace('Line 5 of', 'Line 5 THEIRS of') });
  await tick(p.id);
  const first = autopull.autopullStatus(p.id).paused;
  eq(first?.reason, 'conflict', 'the pull pauses');
  eq(first.message, 'GitHub and this project changed the same lines in main.tex. Nothing was changed here. Pull to settle it.', 'and says why and what to do');
  check(a.read().includes('MINE') && !a.read().includes('THEIRS'), 'the document is as it was');
  check(!/<{7}|>{7}/.test(p.disk('main.tex')) && !fs.existsSync(path.join(p.work, '.git', 'MERGE_HEAD')), 'no markers in the file and no merge left open');
  const head = p.head();
  await autopull.pullNow(p.id); await autopull.pullNow(p.id);
  eq(p.head(), head, 'looking again commits nothing');
  a.type(0, 'MORE '); await tick(p.id);
  eq(autopull.autopullStatus(p.id).paused?.id, first.id, 'more typing does not make it a new occasion');
  const s = (await p.api('GET', 'status')).json();
  eq([s.behind, s.autopull.paused.reason], [1, 'conflict'], 'the status shows the commit that waits');
  const r = await p.api('POST', 'pull');
  eq([r.statusCode, r.json().conflicts], [409, ['main.tex']], 'Pull opens the same conflict');
  const typing = setInterval(() => a.type(0, 'z'), 5);
  const kept = (await p.api('POST', 'reset-to-remote')).json().kept;
  clearInterval(typing);
  const text = a.read();
  check(text.includes('THEIRS') && !text.includes('MINE'), "main has the host's version");
  const strokes = (text + git(p.work, 'show', `${kept}:main.tex`)).split('z').length - 1;
  check(git(p.work, 'show', `${kept}:main.tex`).includes('MINE') && strokes > 0, 'this version is on the kept branch, and typing meanwhile stays');
  await autopull.pullNow(p.id);
  eq(autopull.autopullStatus(p.id).paused, null, 'and autopull goes on');
  await a.close();
}

// ---- commits by hand: nothing is committed for anyone ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper }, { autopull: true, manualCommits: true });
  const a = await tab(p, 'main.tex');
  const b = await tab(p, 'b.tex');
  a.type(0, 'DRAFT ');
  p.push({ 'b.tex': append('OUT-B', 2) });
  await tick(p.id);
  check(b.read().includes('OUT-B'), 'a file without waiting edits is brought up to date');
  check(a.read().startsWith('DRAFT ') && !git(p.work, 'show', 'main:main.tex').includes('DRAFT'), 'the edit in the other file stays, uncommitted');
  p.push({ 'main.tex': append('OUT-A', 20) });
  await tick(p.id);
  const paused = autopull.autopullStatus(p.id).paused;
  eq(paused?.reason, 'uncommitted', 'a file with waiting edits is not touched');
  eq(paused.message, 'GitHub has new commits to main.tex, which has changes here that are not committed. Pull to commit them and take both.', 'and says so');
  check(!git(p.work, 'log', '--format=%an %s', 'main').includes('autosave'), 'no autosave was made');
  eq((await p.api('POST', 'pull', { checkpoint: 'My words' })).statusCode, 200, 'Pull commits them with the message given');
  check(a.read().includes('DRAFT') && a.read().includes('OUT-A') && git(p.work, 'log', '--format=%s', 'main').includes('My words'), 'and takes both');
  await a.close(); await b.close();
}

// ---- an ignored file the host now has: not overwritten ----
{
  const p = await linked({ 'main.tex': paper, '.gitignore': '*.dat\n' }, { autopull: true });
  const a = await tab(p, 'main.tex');
  fs.writeFileSync(path.join(p.work, 'run.dat'), 'only copy');
  fs.writeFileSync(path.join(p.clone, '.gitignore'), '');
  p.push({ '.gitignore': () => '', 'run.dat': () => 'theirs' });
  await tick(p.id);
  eq([p.disk('run.dat'), autopull.autopullStatus(p.id).paused?.reason], ['only copy', 'uncommitted'], 'an ignored file is no loss git may decide on');
  await a.close();
}

// ---- a rejected token ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true });
  const a = await tab(p, 'main.tex');
  p.push({ 'main.tex': append('OUT', 3) });
  fs.renameSync(p.bare, `${p.bare}-gone`); tokenOk = false;
  await tick(p.id);
  const paused = autopull.autopullStatus(p.id).paused;
  eq(paused?.message, 'GitHub rejected your token (owner). Reconnect to keep syncing.', 'the pause names the token');
  await autopull.pullNow(p.id);
  eq(autopull.autopullStatus(p.id).paused.id, paused.id, 'a second refusal is the same occasion');
  fs.renameSync(`${p.bare}-gone`, p.bare); tokenOk = true;
  await autopull.pullNow(p.id);
  check(autopull.autopullStatus(p.id).paused === null && a.read().includes('OUT'), 'a working token brings the commits in');
  await a.close();
}

// ---- a host that does not answer: said after the third time, not the first ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true });
  const a = await tab(p, 'main.tex');
  p.push({ 'main.tex': append('OUT', 3) });
  fs.writeFileSync(path.join(p.work, '.git', 'index.lock'), ''); // the pull itself fails, after a look that worked
  const said = [];
  for (let i = 0; i < 3; i++) { await autopull.pullNow(p.id); said.push(autopull.autopullStatus(p.id).paused?.reason ?? null); }
  eq(said, [null, null, 'failed'], 'one failure is retried quietly, a third is reported');
  fs.rmSync(path.join(p.work, '.git', 'index.lock'));
  await autopull.pullNow(p.id);
  check(autopull.autopullStatus(p.id).paused === null && a.read().includes('OUT'), 'and the next look that works clears it');
  await a.close();
}

// ---- autopush and autopull meet: one merge, then rest ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true, autopush: true });
  const a = await tab(p, 'main.tex');
  a.type(0, 'OURS ');
  collab.flushBranchDocs(p.id, 'main');
  p.push({ 'main.tex': append('THEIRS', 20) });
  // the refused push asks for the pull, without a look at the host in between
  check(await until(() => p.host('main.tex').includes('OURS')), 'the push that was refused goes out after a pull');
  check(await until(() => a.read().includes('THEIRS')), 'the document has the other side');
  check(await until(() => { const q = autopush.autopushStats(p.id); return !q.pending && !q.running; }), 'autopush comes to rest');
  eq((await store.readMeta(p.id)).autopushFailure, undefined, 'and no failure is left on the project');
  await sleep(300);
  const settled = [p.head(), p.hostHead()];
  for (let i = 0; i < 4; i++) { await tick(p.id); await sleep(100); }
  eq([p.head(), p.hostHead()], settled, 'with nobody typing, no commit follows');
  eq(settled[0], settled[1], 'both sides are level');
  await a.close();
}

// ---- every typing pause is a commit: many of them stay cheap, and a conflict adds none ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true, autopush: true });
  const a = await tab(p, 'main.tex');
  const merges = () => Number(git(p.work, 'rev-list', '--count', '--merges', 'main'));
  const pause = async (word) => { a.type(0, `${word} `); collab.flushBranchDocs(p.id, 'main'); await gitops.autosave(p.id, 'main'); };
  for (let i = 0; i < 40; i++) {
    await pause(`c${i}`);
    if (i === 10 || i === 25) p.push({ 'main.tex': append(`OUT${i}`, 20) });
    autopull.autopullTick();
  }
  autopush.scheduleAutopush(p.id);
  check(await until(async () => { await tick(p.id); return a.read().includes('OUT10') && a.read().includes('OUT25') && p.head() === p.hostHead(); }), 'both sides end level after 40 commits');
  check([...Array(40).keys()].every((i) => p.host('main.tex').split(`c${i} `).length === 2), 'every one of them is on the host');
  check(merges() <= 2, `a merge per outside push at most, not per commit (${merges()})`);

  await store.writeMeta({ ...(await store.readMeta(p.id)), autopush: false });
  await pause('mine');
  p.push({ 'main.tex': (t) => t.replace(/^.*Line 0 of/, 'THEIRS Line 0 of') });
  await tick(p.id);
  const told = autopull.autopullStatus(p.id).paused;
  eq(told?.reason, 'conflict', 'the same line on both sides pauses');
  const branches = git(p.work, 'branch', '--list'), theirs = p.hostHead();
  const before = Number(git(p.work, 'rev-list', '--count', 'main'));
  for (let i = 0; i < 10; i++) { await pause(`d${i}`); await autopull.pullNow(p.id); }
  eq(Number(git(p.work, 'rev-list', '--count', 'main')) - before, 10, 'ten pauses in a conflict are ten commits, none from autopull');
  eq([git(p.work, 'branch', '--list'), p.hostHead()], [branches, theirs], 'no branch is made and the host is as it was');
  check(a.read().startsWith('d9 d8 ') && !a.read().includes('THEIRS'), 'the text stays where people write it');
  eq(autopull.autopullStatus(p.id).paused.id, told.id, 'and it is still the one occasion that was told');
  await a.close();
}

// ---- the branch is switched while a pull waits ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true });
  git(p.clone, 'push', '-q', 'origin', 'main:dev');
  const a = await tab(p, 'main.tex');
  p.push({ 'main.tex': append('ON-MAIN', 3) });
  let release; const gate = new Promise((r) => { release = r; });
  const held = gitops.withRepoLock(p.id, () => gate);
  const sw = p.api('POST', 'switch-branch', { branch: 'dev' });
  await sleep(100);
  const pull = tick(p.id);
  await sleep(150);
  release(); await held;
  eq((await sw).statusCode, 200, 'the switch goes through');
  await pull;
  check(!git(p.work, 'log', '--format=%s', 'main').includes('outside'), 'and the old branch is not merged into the new one');
  await a.close();
}

// ---- random interleavings ----
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
/** Everything at once for a while, then let it settle and count every mark. `clash`: both sides write to the same lines. */
async function run(seed, { clash, manual = false }) {
  const rand = rng(seed);
  const pick = (k) => Math.floor(rand() * k);
  const p = await linked({ 'main.tex': paper, 'b.tex': paper, 'closed.tex': paper }, { autopull: true, autopush: !manual, manualCommits: manual });
  const tabs = [await tab(p, 'main.tex', 40), await tab(p, 'main.tex', 40), await tab(p, 'b.tex', 40)];
  const fileOf = ['main.tex', 'main.tex', 'b.tex'];
  const mine = [], theirs = [];
  const kept = [];
  const work = [];
  for (let step = 0; step < 60; step++) {
    const what = rand();
    if (what < 0.6) {
      const t = pick(3), mark = `[m${mine.length}]`;
      const text = tabs[t].read();
      // the end of a line of its own half (or any): marks are never typed into each other
      const lines = text.split('\n'); const line = pick(clash ? 20 : 8);
      const at = lines.slice(0, line + 1).join('\n').length;
      mine.push({ mark, file: fileOf[t] });
      tabs[t].type(at, ` ${mark}`);
    } else if (what < 0.75) {
      const mark = `[t${theirs.length}]`, file = ['main.tex', 'main.tex', 'b.tex', 'closed.tex', `new${step}.tex`][pick(5)];
      theirs.push({ mark, file });
      p.push({ [file]: (t) => (t ? append(mark, clash ? pick(20) : 14 + pick(8))(t) : `${mark}\n`) });
    } else if (what < 0.85) collab.flushBranchDocs(p.id, 'main');
    else if (what < 0.92) work.push(gitops.autosave(p.id, 'main'));
    else work.push(p.api('GET', 'status'));
    if (clash && step % 15 === 14 && autopull.autopullStatus(p.id).paused?.reason === 'conflict') {
      const r = await p.api('POST', 'reset-to-remote');
      eq(r.statusCode, 200, `seed ${seed}: Keep both works (${r.body})`);
      if (r.json().kept) kept.push(r.json().kept);
    }
    autopull.autopullTick();
    await sleep(pick(25));
  }
  await Promise.all(work);
  // settle: what still conflicts is kept on both sides, what waits for a commit is committed
  check(await until(async () => {
    collab.flushBranchDocs(p.id, 'main');
    if (manual) { const r = await p.api('POST', 'pull'); check(r.statusCode === 200, `seed ${seed}: ${r.body}`); }
    else await tick(p.id);
    if (autopull.autopullStatus(p.id).paused?.reason === 'conflict') {
      const r = (await p.api('POST', 'reset-to-remote')).json(); if (r.kept) kept.push(r.kept);
    }
    await gitops.autoCommit(p.id, 'main');
    if (!manual) autopush.scheduleAutopush(p.id);
    await sleep(150);
    return manual || p.head() === p.hostHead();
  }), `seed ${seed}: both sides end level`);
  await sleep(100);
  for (let i = 0; i < 3; i++) eq(tabs[i].read(), p.disk(fileOf[i]), `seed ${seed}: tab ${i} shows the file`);
  const count = (text, mark) => text.split(mark).length - 1;
  const all = (file) => [p.disk(file), ...kept.map((b) => { try { return git(p.work, 'show', `${b}:${file}`); } catch { return ''; } })];
  for (const { mark, file } of theirs) eq(count(p.disk(file), mark), 1, `seed ${seed}: ${mark} pushed to ${file} is here once`);
  for (const { mark, file } of mine) {
    if (!kept.length) eq(count(p.disk(file), mark), 1, `seed ${seed}: ${mark} typed in ${file} is here once`);
    else check(all(file).some((t) => count(t, mark) === 1) && count(p.disk(file), mark) <= 1, `seed ${seed}: ${mark} typed in ${file} is on main or a kept branch`);
  }
  check(!/<{7}|>{7}/.test(p.disk('main.tex') + p.disk('b.tex')), `seed ${seed}: no conflict markers`);
  for (const t of tabs) await t.close();
  return kept.length;
}
const quiet = console.warn; console.warn = () => {};
const seeds = process.env.SEED ? [Number(process.env.SEED)] : [1, 2, Date.now() % 1e6];
let keptRuns = 0;
for (const seed of seeds) {
  console.log(`random run ${seed}`);
  await run(seed, { clash: false });
  keptRuns += await run(seed, { clash: true });
}
await run(seeds[0], { clash: false, manual: true });
console.warn = quiet;
check(process.env.SEED || keptRuns > 0, 'the clashing runs did meet conflicts');

console.log(`autopull: all assertions passed (seeds ${seeds.join(', ')}; ${keptRuns} conflicts kept)`);
await app.close();
stub.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
