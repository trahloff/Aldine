/**
 * A branch deleted while its document is open, and a new one made under its
 * name; and a delete cut short because the server was killed.
 *
 * - The open document is closed as ended, and a tab that comes back with it is
 *   refused: none of its text reaches the new branch, nor the other way round.
 *   A tab that opens the file afresh is let in at once, also when it is empty.
 * - An empty file stored before documents had a beginning of their own: a page
 *   open since then is let in, whatever the file holds by now.
 * - Killed at any step of a delete, the server has the whole branch, what was
 *   not committed included, or none of it, never a half-empty folder the next
 *   autosave would commit. The same when git refuses the delete.
 *
 * Real routes, real collab sockets, real git; the kill is a git that ends its
 * parent process at a chosen command.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import * as Y from 'yjs';
import WS, { WebSocketServer } from 'ws';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-branch-reuse-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { HocuspocusProvider, HocuspocusProviderWebsocket } = await import('@hocuspocus/provider');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();
const wsServer = http.createServer();
const wss = new WebSocketServer({ noServer: true });
wsServer.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => collab.hocuspocus.handleConnection(ws, req)));
await new Promise((r) => wsServer.listen(0, '127.0.0.1', r));

const until = async (what, fn) => {
  const end = Date.now() + 8000;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const all = [];
/** A tab ended while it reconnects: ws reports that as an error, and by then nobody else listens. */
class Socket extends WS { constructor(...a) { super(...a); this.on('error', () => {}); } }
function tab(name, typed = '') {
  const document = new Y.Doc();
  if (typed) document.getText('content').insert(0, typed);
  const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${wsServer.address().port}/collab`, WebSocketPolyfill: Socket, delay: 50, minDelay: 50, maxDelay: 100, jitter: false });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name, document });
  const t = { provider, socket, text: document.getText('content'), reasons: [], end() { provider.destroy(); socket.destroy(); } };
  provider.on('close', ({ event }) => t.reasons.push(String(event.reason)));
  all.push(t);
  return t;
}
console.warn = () => {}; console.log = ((log) => (...a) => { if (!/closing connection/.test(String(a[0]))) log(...a); })(console.log);

try {
  const p = await store.createProject('Reuse', { 'main.tex': 'First text.\n', 'empty.tex': '', 'a/one.tex': 'one\n', 'a/two.tex': 'two\n', 'z.tex': 'z\n' });
  const call = async (method, url, payload) => { const r = await app.inject({ method, url: `/api/projects/${p.id}${url}`, payload }); eq(r.statusCode, 200, `${method} ${url} (${r.body})`); return r; };
  const make = () => call('POST', '/branches', { name: 'draft', from: 'main' });
  const drop = () => call('DELETE', '/branches?name=draft');
  const onDisk = (f) => fs.readFileSync(path.join(store.branchDir(p.id, 'draft'), f), 'utf8');

  for (let round = 0; round < 12; round++) {
    const file = round % 4 === 3 ? 'empty.tex' : 'main.tex';
    const name = collab.docName(p.id, 'draft', file);
    const fresh = store.readFile(p.id, 'main', file).toString();
    await make();
    const old = tab(name);
    await until('the document', () => old.provider.synced);
    old.text.insert(0, `OLD ${round} `);
    if (round % 2) await until('the edit to arrive', () => (collab.openDocContent(p.id, 'draft', file) ?? '').startsWith('OLD'));
    await drop();
    // the name is taken again at once, or after the tab heard that it is free
    if (round % 3 === 2) await until('word that the branch is gone', () => old.reasons.includes('branch-gone'));
    await make();
    old.text.insert(0, 'TYPED SINCE ');
    await until(`round ${round}: the tab to be refused`, () => old.reasons.includes('doc-replaced'));
    const now = tab(name);
    await until(`round ${round}: the new branch to open`, () => now.provider.synced);
    now.text.insert(now.text.length, 'NEW');
    collab.flushBranchDocs(p.id, 'draft');
    await until('the new edit', () => { collab.flushBranchDocs(p.id, 'draft'); return onDisk(file).endsWith('NEW'); });
    await new Promise((r) => setTimeout(r, 150)); // the old tab goes on trying
    collab.flushBranchDocs(p.id, 'draft');
    eq(onDisk(file), `${fresh}NEW`, `round ${round}: the new branch has its own text only`);
    check(old.text.toString().includes(`OLD ${round}`) && !old.text.toString().includes('NEW'), `round ${round}: and the old tab keeps its own (${old.text})`);
    old.end(); now.end();
    await drop();
  }

  // ---- an empty file from before documents had a beginning ----
  const asBefore = (name) => fs.writeFileSync(path.join(process.env.META_DIR, 'yjs', `${crypto.createHash('sha1').update(name).digest('hex')}.ybin`), Y.encodeStateAsUpdate(new Y.Doc()));
  for (const [what, online, onFile] of [['nobody else typed', '', ''], ['someone typed online', 'ONLINE ', ''], ['the file has text by now', '', 'Pulled.\n']]) {
    await make();
    const name = collab.docName(p.id, 'draft', 'empty.tex');
    asBefore(name);
    fs.writeFileSync(path.join(store.branchDir(p.id, 'draft'), 'empty.tex'), onFile);
    const a = tab(name);
    await until(`${what}: the document`, () => a.provider.synced);
    if (online) { a.text.insert(0, online); await until('the edit to arrive', () => collab.openDocContent(p.id, 'draft', 'empty.tex') === online); }
    const page = tab(name, 'OFFLINE ');
    await until(`${what}: the page to be let in (${page.reasons})`, () => page.provider.synced && a.text.toString().includes('OFFLINE'));
    eq([...a.text.toString().matchAll(/OFFLINE |ONLINE |Pulled\.\n/g)].map((m) => m[0]).sort(), ['OFFLINE ', online, onFile].filter(Boolean).sort(), `${what}: every text once (${a.text})`);
    a.end();
    // that page is no more welcome in a new branch than any other
    await drop();
    await make();
    await until(`${what}: the page to be refused in a new branch`, () => page.reasons.includes('doc-replaced'));
    const now = tab(name);
    await until('the new branch', () => now.provider.synced);
    eq(now.text.toString(), '', `${what}: which stays empty`);
    page.end(); now.end();
    await drop();
  }

  // ---- git refuses the delete ----
  await make();
  const draft = store.branchDir(p.id, 'draft');
  fs.appendFileSync(path.join(draft, 'main.tex'), 'not committed\n');
  const lock = path.join(store.repoDir(p.id), '.git', 'refs', 'heads', 'draft.lock');
  fs.writeFileSync(lock, '');
  eq((await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}/branches?name=draft` })).statusCode, 409, 'refused: said so');
  check(onDisk('main.tex').endsWith('not committed\n'), 'refused: what was not committed is still there');
  fs.rmSync(lock);
  eq(await gitops.uncommittedPaths(p.id, 'draft'), ['main.tex'], 'refused: and git still knows the folder');
  await drop();

  // ---- the server is killed during a delete ----
  const git = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh
case "$KILL_AT: $* " in
  "before:"*" update-ref -d "*) kill -9 $PPID; exit 1;;
  "after:"*" update-ref -d "*) "${git}" "$@"; kill -9 $PPID; exit 1;;
  "record:"*" worktree remove "*) kill -9 $PPID; exit 1;;
esac
exec "${git}" "$@"
`, { mode: 0o755 });
  const child = path.join(tmp, 'delete.mjs');
  fs.writeFileSync(child, `const g = await import(${JSON.stringify(new URL('../src/gitops.ts', import.meta.url).href)}); await g.deleteBranch(process.argv[2], 'draft'); process.exit(0);`);
  const whole = store.listFiles(p.id, 'main').map((f) => f.path).sort();
  for (const at of ['before', 'after', 'record']) {
    await make();
    fs.appendFileSync(path.join(draft, 'main.tex'), 'not committed\n');
    const r = spawnSync(process.execPath, ['--import', 'tsx', child, p.id], { cwd: path.dirname(new URL(import.meta.url).pathname), env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KILL_AT: at }, encoding: 'utf8' });
    check(r.signal === 'SIGKILL', `${at}: setup: the server is killed (${r.status} ${r.stderr})`);
    await gitops.finishDeletes(); // as the next start does, before anything is served
    const there = await gitops.isBranch(p.id, 'draft');
    eq(there, at === 'before', `${at}: setup: the branch`);
    const list = await app.inject({ method: 'GET', url: `/api/projects/${p.id}/files?branch=draft` });
    if (there) {
      eq(list.statusCode, 200, `${at}: a branch that is still there opens (${list.body})`);
      eq(list.json().files.map((f) => f.path).sort(), whole, `${at}: whole`);
      check(onDisk('main.tex').endsWith('not committed\n'), `${at}: with what was not committed`);
      eq(await gitops.uncommittedPaths(p.id, 'draft'), ['main.tex'], `${at}: and nothing else changed`);
    } else eq(list.statusCode, 404, `${at}: a branch that is gone is not served`);
    await until(`${at}: the start to leave nothing behind`, () => fs.readdirSync(path.dirname(draft)).join() === (there ? 'draft' : ''));
    if (!there) await make(); // the name is free, whatever git kept
    await drop();
  }
  console.log('branch-reuse: OK');
} finally {
  for (const t of all) t.end();
  await app.close();
  wsServer.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
