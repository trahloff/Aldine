/**
 * The server stops while git rewrites files under open documents. SIGTERM
 * waits until git is done, however long; a SIGKILL before that loses nothing
 * either: the next start merges what was typed into what git made of the file.
 *
 * The parts of a stop (index.ts) in a child process that is really killed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const tmp = process.env.STOP_TMP ?? fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-stop-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), ALDINE_AUTOCOMMIT_MS: '100' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(20); } return !!(await fn()); };
const paper = Array.from({ length: 20 }, (_, i) => `Line ${i}.`).join('\n') + '\n';
const pushed = (t) => t.replace('Line 15.', 'Line 15 PUSHED.');
const disk = (id, f = 'main.tex') => fs.readFileSync(path.join(store.repoDir(id), f), 'utf8');

/** A document with typing in it while git holds its branch: `git(gate)` rewrites the file. */
async function typedDuring(id, git, eol = (t) => t) {
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'main.tex'), {});
  const doc = collab.hocuspocus.documents.get(collab.docName(id, 'main', 'main.tex'));
  doc.getText('content').insert(0, 'BEFORE ');
  let release; const gate = new Promise((r) => { release = r; });
  let begun; const running = new Promise((r) => { begun = r; });
  const hold = gitops.withRepoLock(id, () => collab.rewriteUnderDocs(id, 'main', async () => {
    const changed = git ? (fs.writeFileSync(path.join(store.repoDir(id), 'main.tex'), eol(pushed(`BEFORE ${paper}`))), ['main.tex']) : [];
    begun(); await gate;
    return changed;
  }));
  await running;
  doc.getText('content').insert(0, 'TYPED ');
  return { conn, doc, release, hold };
}

if (process.env.STOP_CHILD) {
  const { eol, git } = JSON.parse(process.env.STOP_CHILD);
  const end = (t) => (eol ? t.replace(/\n/g, '\r\n') : t);
  const { id } = await store.createProject('Killed', { 'main.tex': end(paper) });
  const { doc } = await typedDuring(id, git, end);
  void collab.settleForShutdown();
  doc.getText('content').insert(0, 'LATER '); // the tab is still there while the stop waits
  await sleep(1500);
  process.send({ id, tab: [...Y.encodeStateAsUpdate(doc)] });
  setInterval(() => {}, 1000);
} else {
  // ---- SIGTERM: git needs longer than any limit there used to be ----
  const { id } = await store.createProject('Stopped', { 'main.tex': paper });
  const { release, hold } = await typedDuring(id, true);
  let settled = false;
  const stop = collab.settleForShutdown().then(() => { settled = true; return collab.shutdownFlushSet(); });
  await sleep(6500);
  check(!settled, 'the stop still waits after 6.5 s');
  eq(disk(id), pushed(`BEFORE ${paper}`), 'and nothing was stored over what git wrote');
  release();
  for (const d of await stop) await gitops.autosave(d.projectId, d.branch, 'stop');
  await hold;
  eq(disk(id), `TYPED ${pushed(`BEFORE ${paper}`)}`, 'the typing and the pushed text are each there once');
  check(!fs.readdirSync(path.join(tmp, 'meta', 'yjs')).some((f) => f.endsWith('.typed')), 'nothing is left put aside');

  // ---- SIGKILL before git is done ----
  for (const c of [{ git: true }, { git: false }, { git: true, eol: true }]) {
    const what = JSON.stringify(c);
    const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url)], { env: { ...process.env, STOP_TMP: tmp, STOP_CHILD: JSON.stringify(c) }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const got = await new Promise((r, no) => { child.on('message', r); child.on('exit', (code) => no(new Error(`child ended: ${code}`))); });
    child.removeAllListeners('exit');
    const gone = new Promise((r) => child.on('exit', r)); child.kill('SIGKILL'); await gone;
    const end = (t) => (c.eol ? t.replace(/\n/g, '\r\n') : t);
    const now = (t) => (c.git ? pushed(t) : t);
    eq(disk(got.id), end(now(`BEFORE ${paper}`)), `${what}: the file is as git left it`);
    const yjs = path.join(tmp, 'meta', 'yjs');
    const aside = fs.readdirSync(yjs).filter((f) => f.endsWith('.typed')).map((f) => path.join(yjs, f));
    eq(aside.length, 1, `${what}: the typing is put aside`);
    const typed = fs.readFileSync(aside[0]), before = fs.readFileSync(path.join(store.repoDir(got.id), 'main.tex'));
    collab.recoverTyped();
    const want = `LATER TYPED ${now(`BEFORE ${paper}`)}`;
    eq(disk(got.id), end(want), `${what}: the next start puts the typing back, once`);
    // killed a moment later: the merged document is stored, its file is not yet
    fs.writeFileSync(aside[0], typed); fs.writeFileSync(path.join(store.repoDir(got.id), 'main.tex'), before);
    collab.recoverTyped();
    eq(disk(got.id), end(want), `${what}: also when only its snapshot was written`);
    check(await until(() => git(got.id)), `${what}: and it goes to the history`);
    // the tab that typed it comes back with what it has
    const conn = await collab.hocuspocus.openDirectConnection(collab.docName(got.id, 'main', 'main.tex'), {});
    const doc = collab.hocuspocus.documents.get(collab.docName(got.id, 'main', 'main.tex'));
    Y.applyUpdate(doc, Uint8Array.from(got.tab));
    eq(doc.getText('content').toString(), want, `${what}: a tab that reconnects doubles nothing`);
    await conn.disconnect();
    collab.recoverTyped();
    eq(disk(got.id), end(want), `${what}: a second start changes nothing`);
  }
  function git(pid) { return gitops.log(pid, 'main', 1).then((l) => l.length > 0 && gitops.uncommittedPaths(pid, 'main')).then((u) => Array.isArray(u) && u.length === 0); }
  console.log('stop-during-pull: all assertions passed');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
