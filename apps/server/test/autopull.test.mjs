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
import assert from 'node:assert/strict';
import { check, eq } from './assert.mjs';

let tokenOk = true, doiMs = null;
const stub = http.createServer((req, res) => {
  const doi = /10\.1234\/ref(\d+)/.exec(decodeURIComponent(req.url));
  if (doi) {
    setTimeout(() => {
      res.writeHead(200, { 'content-type': 'application/x-bibtex' });
      res.end(`@article{ref${doi[1]}, title={Paper number ${doi[1]}}, author={Writer${doi[1].replace(/\d/g, (d) => 'abcdefghij'[d])}, Ada}, year={2020}, doi={10.1234/ref${doi[1]}}}`);
    }, doiMs ?? Math.random() * 80);
    return;
  }
  const status = !tokenOk ? 401 : req.url === '/user' ? 200 : 404;
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(status === 200 ? { login: 'owner', name: 'Owner' } : { message: 'no' }));
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));

/** A git host that takes requests and answers none of them. */
const silent = { now: 0, max: 0 };
const silentHost = http.createServer((_req, res) => {
  silent.max = Math.max(silent.max, ++silent.now);
  res.on('close', () => { silent.now -= 1; });
});
await new Promise((r) => silentHost.listen(0, '127.0.0.1', r));

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-autopull-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.GITHUB_API_BASE = `http://127.0.0.1:${stub.address().port}`;
process.env.DOI_API_BASE = process.env.GITHUB_API_BASE;
process.env.GITHUB_URL = `http://127.0.0.1:${silentHost.address().port}`; // file:// remotes do not use it
process.env.GIT_STALL_SECONDS = '1';
for (const k of ['RL_REFCHECK_BURST', 'RL_WRITE_BURST']) process.env[k] = '100000';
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
const comments = await import('../src/comments.ts');
const decisions = await import('../src/decisions.ts');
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
    disk: (f) => { try { return fs.readFileSync(path.join(work, f), 'utf8'); } catch { return ''; } },
    host: (f) => git(tmp, '--git-dir', bare, 'show', `main:${f}`),
    head: () => git(work, 'rev-parse', 'main').trim(),
    hostHead: () => git(tmp, '--git-dir', bare, 'rev-parse', 'main').trim(),
    api: (method, tail, payload) => app.inject({ method, url: `/api/projects/${id}/remote/${tail}`, headers: { cookie }, payload }),
    call: (method, tail, payload) => app.inject({ method, url: `/api/projects/${id}/${tail}`, headers: { cookie }, payload }),
    /** Accept a suggestion that puts `mark` after `quote` in `file`. */
    async accept(file, quote, mark, before = async () => {}) {
      const from = this.disk(file).indexOf(quote);
      const c = await this.call('POST', 'comments', { branch: 'main', file, anchor: { from, to: from + quote.length, quote }, body: 's', suggestion: `${quote} ${mark}` });
      if (c.statusCode !== 200) return c;
      await before();
      return this.call('POST', `comments/${c.json().id}/accept`, { branch: 'main' });
    },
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
async function tab(p, file, lag = 0, branch = 'main') {
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, branch, file), {});
  const server = collab.hocuspocus.documents.get(collab.docName(p.id, branch, file));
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
const latePush = async (p, branch) => {
  let state;
  await until(async () => (state = (await p.api('GET', `late-push?branch=${branch}`)).json().state) !== 'pushing');
  return state;
};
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
    await gitops.fastForwardHeld(p.id, tip, []);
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

// ---- a file where the other side has a folder: the only copy stays ----
for (const [ours, theirs] of [['data/run.csv', 'data'], ['data', 'data/run.csv']]) {
  const setUp = async (extra) => {
    const p = await linked({ 'main.tex': paper, '.gitignore': 'data\n' }, extra);
    fs.mkdirSync(path.dirname(path.join(p.work, ours)), { recursive: true });
    fs.writeFileSync(path.join(p.work, ours), 'only copy');
    return p;
  };
  const add = (dir) => {
    fs.mkdirSync(path.dirname(path.join(dir, theirs)), { recursive: true });
    fs.writeFileSync(path.join(dir, theirs), 'theirs');
    git(dir, 'add', '-f', theirs); git(dir, 'commit', '-qm', 'outside');
  };
  const p = await setUp({ autopull: true });
  const a = await tab(p, 'main.tex');
  add(p.clone);
  git(p.clone, 'push', '-q', 'origin', 'main', 'main:dev');
  await tick(p.id);
  eq([p.disk(ours), autopull.autopullStatus(p.id).paused?.reason], ['only copy', 'uncommitted'], `${ours} here, ${theirs} there: autopull stops`);
  const branches = git(p.work, 'branch', '--list');
  for (const [route, body] of [['pull'], ['reset-to-remote'], ['switch-branch', { branch: 'dev' }]]) {
    const r = await p.api('POST', route, body);
    check(r.statusCode >= 400 && r.json().error.includes(ours), `${route} names ${ours} (${r.statusCode} ${r.body})`);
    eq(p.disk(ours), 'only copy', `${route} leaves it`);
  }
  eq([git(p.work, 'branch', '--list'), (await store.readMeta(p.id)).remote.remoteBranch], [branches, 'main'], 'no branch is kept and the link is as it was');
  await a.close();

  // the same through a branch of the project, and through undoing its removal
  const q = await setUp();
  await gitops.createBranch(q.id, 'draft');
  const draft = store.branchDir(q.id, 'draft');
  add(draft);
  const m = await q.call('POST', 'merge', { from: 'draft', into: 'main' });
  check(!m.json().ok && m.json().message.includes(ours), `a branch merge names ${ours} (${m.body})`);
  eq(q.disk(ours), 'only copy', 'and leaves it');
  fs.rmSync(path.join(q.work, 'data'), { recursive: true });
  eq((await q.call('POST', 'merge', { from: 'draft', into: 'main' })).json().ok, true, 'once it is gone the merge works');
  git(q.work, 'rm', '-rq', 'data'); git(q.work, 'commit', '-qm', 'gone');
  fs.mkdirSync(path.dirname(path.join(q.work, ours)), { recursive: true });
  fs.writeFileSync(path.join(q.work, ours), 'only copy');
  const back = await q.call('POST', 'revert', { hashes: [q.head()] });
  check(back.statusCode === 409 && back.json().error.includes(ours), `a revert names ${ours} (${back.body})`);
  eq(q.disk(ours), 'only copy', 'and leaves it');
}

// ---- a write that comes while the files are being rewritten ----
{
  const p = await linked({ 'main.tex': paper, 'refs.bib': '@book{a, title={A}}\n', 'c.tex': paper });
  const a = await tab(p, 'main.tex'), b = await tab(p, 'refs.bib');
  const writes = {
    'a reference added by DOI': () => p.call('POST', 'references/add', { query: '10.1234/ref1', bibFile: 'refs.bib', branch: 'main' }),
    'and a second one': () => p.call('POST', 'references/add', { query: '10.1234/ref2', bibFile: 'refs.bib', branch: 'main' }),
  };
  doiMs = 150;
  let n = 0;
  for (const [what, write] of Object.entries(writes)) {
    n += 1;
    const request = write();
    await sleep(60);
    let release; const gate = new Promise((r) => { release = r; });
    const rewrite = gitops.withRepoLock(p.id, () => collab.rewriteUnderDocs(p.id, 'main', async () => {
      await gate;
      fs.writeFileSync(path.join(p.work, 'main.tex'), append(`PUSHED${n}`, 20)(p.disk('main.tex')));
      return ['main.tex'];
    }));
    await sleep(30);
    a.type(0, `typed${n} `); b.type(b.text.length, `% typed${n}\n`);
    collab.flushBranchDocs(p.id, 'main');
    assert.throws(() => store.writeFile(p.id, 'main', 'later.tex', 'x'), /Try again in a moment/, 'a writer that does not wait is refused');
    await sleep(250);
    check(a.read().startsWith(`typed${n} `) && b.read().includes(`% typed${n}\n`), `${what}: the typing stays while the files are rewritten`);
    release(); await rewrite;
    eq((await request).statusCode, 200, `${what} goes through`);
    collab.flushBranchDocs(p.id, 'main');
    for (const mark of [`typed${n} `, `PUSHED${n}`]) eq(p.disk('main.tex').split(mark).length, 2, `${what}: ${mark} is there once`);
    eq([a.read(), b.read()], [p.disk('main.tex'), p.disk('refs.bib')], `${what}: the documents are the files`);
  }
  check(p.disk('refs.bib').includes('Paper number 1') && p.disk('refs.bib').includes('% typed1'), 'the reference and the typing are both in the .bib');
  doiMs = null;
  await a.close(); await b.close();
}

// ---- a refresh never takes text a document has not stored ----
{
  const p = await linked({ 'main.tex': paper, 'b.tex': paper, 'c.tex': paper });
  const a = await tab(p, 'main.tex'), b = await tab(p, 'b.tex');
  a.type(0, 'stored '); collab.flushBranchDocs(p.id, 'main');
  a.type(0, 'unsaved '); b.type(0, 'unsaved ');
  store.writeFile(p.id, 'main', 'main.tex', append('WRITTEN', 20)(p.disk('main.tex')));
  collab.refreshBranchDocsFromDisk(p.id, 'main');
  eq(a.read(), append('WRITTEN', 20)(`unsaved stored ${paper}`), 'a changed file is merged with what was typed');
  eq(b.read(), `unsaved ${paper}`, 'a document whose file did not change is left alone');
  collab.flushBranchDocs(p.id, 'main');
  eq([p.disk('main.tex'), p.disk('b.tex')], [a.read(), b.read()], 'and both are stored');

  // without a snapshot nothing can be merged, and nothing needs to be
  a.type(0, 'more ');
  const yjs = path.join(process.env.META_DIR, 'yjs');
  for (const f of fs.readdirSync(yjs)) fs.rmSync(path.join(yjs, f));
  store.writeFile(p.id, 'main', 'other.txt', 'x');
  collab.refreshBranchDocsFromDisk(p.id, 'main');
  check(a.read().startsWith('more unsaved stored '), 'an unchanged file leaves unsaved typing alone even when its snapshot is missing');
  a.text.delete(0, 5);

  // c.tex is open nowhere; the typing in the open ones is not on disk when Accept starts
  const r = await p.accept('c.tex', 'Line 3 of', 'SUGGESTED', async () => { a.type(0, 'late '); b.type(0, 'late '); });
  eq(r.statusCode, 200, 'a suggestion in a closed file is accepted');
  check(p.disk('c.tex').includes('Line 3 of SUGGESTED'), 'it is applied');
  check(a.read().startsWith('late unsaved stored ') && b.read().startsWith('late unsaved '), 'and unsaved typing in other files stays');
  await a.close(); await b.close();
}

// ---- typing during a branch merge, a revert and a switch ----
{
  const p = await linked({ 'main.tex': paper }, {});
  p.push({ 'main.tex': append('ON-DEV', 12) });
  git(p.clone, 'push', '-q', 'origin', 'main:dev'); git(p.clone, 'push', '-qf', 'origin', 'main~1:main');
  await gitops.createBranch(p.id, 'draft');
  store.writeFile(p.id, 'draft', 'main.tex', append('ON-DRAFT', 20)(paper));
  await gitops.autoCommit(p.id, 'draft', 'draft');
  const a = await tab(p, 'main.tex');
  let k = 0;
  const during = async (what, request) => {
    const from = k;
    const typing = setInterval(() => { if (k - from < 200) a.type(0, `w${k++} `); }, 4);
    const r = await request();
    clearInterval(typing);
    check(r.statusCode === 200 && r.json().ok, `${what} works (${r.body})`);
    collab.flushBranchDocs(p.id, 'main');
    const lost = [...Array(k - from).keys()].filter((i) => a.read().split(`w${from + i} `).length !== 2).length;
    eq([lost, a.read() === p.disk('main.tex')], [0, true], `${what}: no word typed meanwhile is lost (${k - from} typed)`);
  };
  await during('a branch merge', () => p.call('POST', 'merge', { from: 'draft', into: 'main' }));
  check(a.read().includes('ON-DRAFT'), 'the merged text is in the open document');
  const pick = git(p.work, 'log', '--format=%H', '-1', '--grep=^draft$', 'main').trim();
  await during('a revert', () => p.call('POST', 'revert', { hashes: [pick] }));
  check(!a.read().includes('ON-DRAFT'), 'the reverted text is out of it');
  const from = k;
  const typing = setInterval(() => { if (k - from < 200) a.type(0, `w${k++} `); }, 4);
  const r = await p.api('POST', 'switch-branch', { branch: 'dev' });
  clearInterval(typing);
  eq(r.statusCode, 200, `the switch works (${r.body})`);
  collab.flushBranchDocs(p.id, 'main');
  check(a.read().includes('ON-DEV') && a.read() === p.disk('main.tex'), 'the open document is the other branch');
  const late = r.json().late;
  const pending = late && await latePush(p, late) !== 'pushed';
  const everywhere = p.host('main.tex') + p.disk('main.tex') + (pending ? git(p.work, 'show', `${late}:main.tex`) : '');
  eq([...Array(k - from).keys()].filter((i) => !everywhere.includes(`w${from + i} `)), [], `every word typed around the switch is on one of the branches (${k - from} typed)`);
  await a.close();
}

// ---- a switch on a host that takes its time with a push: nobody else waits, nothing is lost ----
// `use`: what someone does on the branch that holds the late words before the host takes them.
for (const [taken, use] of [[true], [false], [true, 'typed'], [true, 'open'], [true, 'written'], [true, 'comment']]) {
  const p = await linked({ 'main.tex': paper }, use ? { manualCommits: true } : {});
  p.push({ 'main.tex': append('ON-DEV', 12) });
  git(p.clone, 'push', '-q', 'origin', 'main:dev'); git(p.clone, 'push', '-qf', 'origin', 'main~1:main');
  const a = await tab(p, 'main.tex');
  const gate = path.join(tmp, `gate-${p.id}`), second = path.join(tmp, `second-${p.id}`), once = path.join(tmp, `once-${p.id}`);
  // the first push goes through; the next waits for `gate`, then is taken or refused
  fs.writeFileSync(path.join(p.bare, 'hooks', 'pre-receive'), `#!/bin/sh\nif [ ! -e '${once}' ]; then touch '${once}'; sleep 1; exit 0; fi\ntouch '${second}'\nwhile [ ! -e '${gate}' ]; do sleep 0.05; done\nexit ${taken ? 0 : 1}\n`, { mode: 0o755 });
  a.type(0, 'first ');
  const sw = p.api('POST', 'switch-branch', { branch: 'dev' });
  await until(() => fs.existsSync(once));
  a.type(0, 'late '); // typed while the first push runs, so it is not in it
  check(await until(() => fs.existsSync(second), 20_000), 'what was typed since is pushed too');
  const t0 = Date.now();
  const soon = (work) => Promise.race([work, sleep(8000).then(() => null)]);
  eq((await soon(p.call('PUT', 'file', { path: 'u.txt', content: 'U' })))?.statusCode, 200, 'an upload goes through meanwhile');
  await soon(gitops.withRepoLock(p.id, async () => {}));
  check(Date.now() - t0 < 5000, `neither files nor the lock wait for the host (${Date.now() - t0} ms)`);
  check(a.read().includes('ON-DEV') && !a.read().includes('late '), 'main is the other branch already');
  const r = (await soon(sw))?.json();
  eq([r?.ok, r?.branch], [true, 'dev'], 'the switch is answered while the push still runs');
  check(/^my-version-/.test(r.late), `and names the branch that holds the rest (${r.late})`);
  eq((await p.api('GET', `late-push?branch=${r.late}`)).json().state, 'pushing', 'which is under way');
  const t = use === 'typed' || use === 'open' ? await tab(p, 'main.tex', 0, r.late) : null;
  if (use === 'typed') t.type(0, 'PRECIOUS ');
  if (use === 'written') eq((await p.call('PUT', 'file', { branch: r.late, path: 'main.tex', content: 'PRECIOUS ' })).statusCode, 200, 'a write to it goes through');
  if (use === 'comment') await comments.addComment(p.id, { branch: r.late, file: 'main.tex', body: 'PRECIOUS', anchor: { quote: 'Line 3' }, author: 'Owner' });
  fs.writeFileSync(gate, '');
  eq(await latePush(p, r.late), !taken ? 'failed' : use ? 'stays' : 'pushed', `how it ended is known (${use ?? 'untouched'})`);
  const here = git(p.work, 'branch', '--format=%(refname:short)').trim().split('\n').includes(r.late);
  eq(here, !taken || !!use, 'the branch goes only when the host has it and nobody uses it');
  if (taken) check(p.host('main.tex').startsWith('late first '), 'the branch it left has every word');
  else {
    check(!p.host('main.tex').includes('late '), 'the host refused the rest');
    check(git(p.work, 'show', `${r.late}:main.tex`).startsWith('late first '), 'the branch has it');
  }
  if (t) { collab.flushBranchDocs(p.id, r.late); await t.close(); }
  if (use === 'typed' || use === 'written') check(fs.readFileSync(path.join(store.branchDir(p.id, r.late), 'main.tex'), 'utf8').startsWith('PRECIOUS '), 'with what was written there');
  if (!here) {
    assert.throws(() => store.writeFile(p.id, r.late, 'main.tex', 'x'), /no longer exists/, 'a write that waited is refused, not put in a folder of no branch');
    check(!fs.existsSync(store.branchDir(p.id, r.late)), 'and no such folder is left');
  }
  await a.close();
}

// ---- a person decides while a pull replaces DECISIONS.md: the row, the pull and the typing are all there ----
{
  const table = '# Decisions\n\n| Date | Decision | Why | By |\n|---|---|---|---|\n';
  const notes = (more) => `\n${Array.from({ length: 12 }, (_, i) => `Note ${i}.`).join('\n\n')}${more}\n`;
  const p = await linked({ 'main.tex': paper, 'DECISIONS.md': `${table}${notes('')}` });
  const a = await tab(p, 'DECISIONS.md');
  const ask = (question) => decisions.askDecision(p.id, { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: 'Owner' }, { question, options: [{ label: 'Yes', consequence: 'a' }, { label: 'No', consequence: 'b' }], project: true });
  const count = (text, mark) => text.split(mark).length - 1;
  // the moment git has the old file away and the new one not yet there
  const first = await ask('Pool the arms?');
  let decided;
  await gitops.withRepoLock(p.id, () => collab.rewriteUnderDocs(p.id, 'main', async () => {
    const file = path.join(p.work, 'DECISIONS.md');
    fs.rmSync(file);
    decided = decisions.decide(p.id, first.id, { option: 0 }, { name: 'Owner', author: 'Owner' });
    a.type(0, 'TYPED ');
    await sleep(300);
    fs.writeFileSync(file, `${table}${notes(' PUSHED')}`);
    return ['DECISIONS.md'];
  }));
  eq((await decided).decision.answer.record, 'added', 'the decision is written down after the pull');
  eq((await p.api('POST', 'push')).statusCode, 200, 'both sides are level');
  // and with real pulls, each deciding at another moment
  for (let i = 0; i < 12; i++) {
    const q = await ask(`Question number ${i}?`);
    p.push({ 'DECISIONS.md': (t) => `${t}Pushed line ${i}.\n` });
    const pull = p.api('POST', 'pull');
    await sleep(i * 25);
    a.type(0, `t${i} `);
    const d = await p.call('POST', `comments/${q.id}/decide`, { option: i % 2 });
    eq([d.statusCode, (await pull).statusCode, d.json().decision.answer.record], [200, 200, 'added'], `both go through (${i}: ${d.body.slice(0, 200)})`);
    await p.api('POST', 'push');
  }
  collab.flushBranchDocs(p.id, 'main');
  const text = p.disk('DECISIONS.md');
  eq(a.read(), text, 'the open document is the file');
  for (const mark of ['TYPED ', 'PUSHED', 'Pool the arms? Yes', ...Array.from({ length: 12 }, (_, i) => [`t${i} `, `Pushed line ${i}.`, `Question number ${i}? `]).flat()]) eq(count(text, mark), 1, `${mark.trim()} is there once`);
  await a.close();
}

// ---- a document that waits for a hold in which its branch is removed ----
{
  const p = await linked({ 'main.tex': paper });
  await gitops.createBranch(p.id, 'gone');
  let opened;
  await gitops.withRepoLock(p.id, () => collab.rewriteUnderDocs(p.id, 'gone', async () => {
    opened = tab(p, 'main.tex', 0, 'gone').then(() => 'opened', (e) => String(e?.message ?? e));
    await sleep(200);
    await gitops.deleteBranchHeld(p.id, 'gone');
    return [];
  }));
  check(await opened !== 'opened', 'is refused, not opened empty');
}

// ---- a lock from before the server started, and one of a git at work ----
{
  const p = await linked({ 'main.tex': paper });
  await gitops.createBranch(p.id, 'draft');
  const locks = ['index.lock', 'HEAD.lock', path.join('worktrees', fs.readdirSync(path.join(p.work, '.git', 'worktrees'))[0], 'index.lock')].map((f) => path.join(p.work, '.git', f));
  for (const f of locks) fs.writeFileSync(f, '');
  store.writeFile(p.id, 'main', 'main.tex', `x ${paper}`); store.writeFile(p.id, 'draft', 'main.tex', `x ${paper}`);
  const old = new Date(Date.now() - 10 * 60_000);
  for (const f of locks) fs.utimesSync(f, old, old); // an index a person's `commit -a` has held for ten minutes
  await assert.rejects(gitops.autoCommit(p.id, 'main'), 'one that came while the server runs may be a person\'s git');
  check(locks.every((f) => fs.existsSync(f)), 'and is left alone, however old');
  gitops._setStartedAt(Date.now() + 1000);
  for (const branch of ['main', 'draft']) eq((await gitops.autoCommit(p.id, branch)).committed, true, `one from before the start does not keep ${branch} from being saved`);
  check(!locks.some((f) => fs.existsSync(f)), 'they are gone');
  gitops._setStartedAt(Date.now() - process.uptime() * 1000);
}

// ---- a host that takes the connection and says nothing ----
{
  const open = [];
  const mute = async (p) => store.updateMeta(p.id, (m) => ({ ...m, remote: { ...m.remote, cloneUrl: `${process.env.GITHUB_URL}/${p.id}.git` } }));
  for (let i = 0; i < 30; i++) {
    const p = await linked({ 'main.tex': paper }, { autopull: true });
    if (i === 0) await p.api('GET', 'status'); // its counts are known from before
    await mute(p);
    open.push([p, await tab(p, 'main.tex')]);
  }
  const well = await linked({ 'main.tex': paper }, { autopull: true });
  const w = await tab(well, 'main.tex');
  well.push({ 'main.tex': append('HEALTHY', 20) });
  const [p] = open[0];
  const t0 = Date.now();
  const said = [];
  for (let i = 0; i < 3; i++) { await autopull.pullNow(p.id); said.push(autopull.autopullStatus(p.id).paused?.message ?? null); }
  check(Date.now() - t0 < 60_000, `three looks end by themselves (${Date.now() - t0} ms)`);
  eq(said.slice(0, 2), [null, null], 'the first two are retried quietly');
  check(/Could not reach/.test(said[2] ?? ''), `the third is reported (${said[2]})`);

  // the status does not wait for it: what is known, or that nothing is
  process.env.GIT_STALL_SECONDS = '25';
  gitops.forgetRemoteStatus(p.id);
  const ask = async (q) => { const t = Date.now(); const r = await q.api('GET', 'status'); return { ms: Date.now() - t, http: r.statusCode, ...r.json() }; };
  const first = await ask(p), second = await ask(p), blank = await ask(open[1][0]);
  check(first.ms < 8000 && first.http === 200 && first.stale === true && first.behind === 0, `the last known counts, marked (${JSON.stringify([first.ms, first.http, first.stale])})`);
  check(second.ms < 1500 && second.stale === true, `at once for the next who asks (${second.ms} ms)`);
  check(blank.ms < 8000 && blank.http === 502 && /Could not reach/.test(blank.error), `a project never seen before says so (${blank.ms} ms, ${blank.error})`);
  silentHost.closeAllConnections();
  await until(() => silent.now === 0);

  process.env.GIT_STALL_SECONDS = '6'; // a look counts as slow after a second
  silent.max = 0;
  for (const [q] of open) autopull.resetAutopull(q.id);
  autopull.autopullTick(); autopull.autopullTick();
  await sleep(700);
  check(silent.max > 1 && silent.max <= 6, `30 open projects are not 30 requests at once (${silent.max})`);
  check(await until(() => w.read().includes('HEALTHY'), 5500), 'a project on another host is served while they wait');
  check(silent.now > 0, 'they do still wait');
  check(silent.max <= 16, `one host does not get all the places (${silent.max})`);
  for (const [, t] of open) await t.close();
  await w.close();
  silentHost.closeAllConnections();
  process.env.GIT_STALL_SECONDS = '1';
  await until(() => silent.now === 0);
}

// ---- a history replaced on the host: said in words people know ----
{
  const p = await linked({ 'main.tex': paper }, { autopull: true });
  const a = await tab(p, 'main.tex');
  git(p.clone, 'checkout', '-q', '--orphan', 'new'); git(p.clone, 'commit', '-qm', 'started over'); git(p.clone, 'push', '-qf', 'origin', 'new:main');
  await tick(p.id);
  const said = [autopull.autopullStatus(p.id).paused?.message, (await p.api('POST', 'pull')).json().error];
  for (const m of said) check(/no version in common/.test(m ?? '') && !/fatal|histories/.test(m), `plain words (${m})`);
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
  eq(paused?.message, 'GitHub rejected the token of owner. The project owner can add a token for this project in Git access.', 'the pause names the token, in words that are true for everyone who reads them');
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

  await store.updateMeta(p.id, (m) => ({ ...m, autopush: false }));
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
  const p = await linked({ 'main.tex': paper, 'b.tex': paper, 'closed.tex': paper, 'refs.bib': '@book{a, title={A}}\n' }, { autopull: true, autopush: !manual, manualCommits: manual });
  const tabs = [await tab(p, 'main.tex', 40), await tab(p, 'main.tex', 40), await tab(p, 'b.tex', 40)];
  const fileOf = ['main.tex', 'main.tex', 'b.tex'];
  const mine = [], theirs = [], written = [];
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
    } else if (what < 0.79) { // an upload, a DOI import or an accepted suggestion
      const mark = `[w${step}]`;
      const [file, request, text] = [
        [`up${step}.txt`, () => p.call('PUT', 'file', { path: `up${step}.txt`, content: mark }), mark],
        ['refs.bib', () => p.call('POST', 'references/add', { query: `10.1234/ref${step}`, bibFile: 'refs.bib', branch: 'main' }), `Paper number ${step}}`],
        ['closed.tex', () => p.accept('closed.tex', `Line ${9 + pick(4)} of`, mark), mark],
      ][pick(3)];
      work.push(request().then((r) => { if (r.statusCode === 200) written.push({ mark: text, file }); }));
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
  for (const { mark, file } of written) check(all(file).some((t) => count(t, mark) === 1) && count(p.disk(file), mark) <= 1 && (kept.length || count(p.disk(file), mark) === 1), `seed ${seed}: ${mark} written to ${file} is here once`);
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
// the owner's own request that replaces main's history (docs/SINCE_LAST_VISIT.md)
{
  const p = await linked({ 'main.tex': paper, 'notes.tex': 'Notes.\n' });
  const since = async () => (await p.call('GET', 'since-visit?branch=main')).json();
  const seen = async () => { const s = await since(); await p.call('POST', 'since-visit/seen', { branch: 'main', head: s.head, asOf: s.asOf }); };
  const mine = async (text) => { store.writeFile(p.id, 'main', 'notes.tex', text); gitops.noteWriters(p.id, 'main', ['notes.tex'], { id: owner.id, name: owner.name }); await gitops.autosave(p.id, 'main'); };
  const signals = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', collab.FILES_SIGNAL), {});
  const landed = () => JSON.stringify(collab.hocuspocus.documents.get(collab.docName(p.id, 'main', collab.FILES_SIGNAL)).getMap('signal').get('c') ?? null);
  await mine('One.\n'); await mine('Two.\n'); await seen();
  let before = landed();
  const c = await p.api('POST', 'combine-unpushed', {});
  eq([c.statusCode, c.json().combined], [200, 2], 'two commits combined');
  let s = await since();
  eq([s.state, s.count], ['ok', 0], 'combining my own commits is no news to me');
  check(landed() !== before, 'and open pages hear of it');
  await mine('Three.\n'); p.push({ 'main.tex': append('FROM HOST', 2) }); await seen();
  before = landed();
  eq((await p.api('POST', 'reset-to-remote')).statusCode, 200, "taking the host's version");
  s = await since();
  eq([s.state, s.people, s.files.map((f) => f.path)], ['ok', ['u'], ['main.tex']], 'what the host brought is news, and the history is not called replaced');
  check(landed() !== before, 'open pages hear of that too');
  await signals.disconnect();
  // both sides moved: the merge names who pressed Pull
  await mine('Four.\n'); p.push({ 'main.tex': append('FROM HOST', 3) });
  eq((await p.api('POST', 'pull')).statusCode, 200, 'pulled');
  const [merge] = await gitops.log(p.id, 'main', 1, { details: true });
  eq([merge.parents, merge.author], [2, owner.name], "the merge a person's Pull makes has their name");
}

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
silentHost.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
