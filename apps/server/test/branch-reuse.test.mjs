/**
 * A branch deleted while its document is open, and a new one made under its
 * name; and a delete cut short because the server was killed.
 *
 * - The open document is closed as ended, and a tab that comes back with it is
 *   refused: none of its text reaches the new branch, nor the other way round.
 *   A tab that opens the file afresh is let in at once, also when it is empty.
 * - Killed at any step of a delete, the server has the whole branch or none of
 *   it, never a half-empty folder the next autosave would commit.
 *
 * Real routes, real collab sockets, real git; the kill is a git that ends its
 * parent process at a chosen command.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
function tab(name) {
  const document = new Y.Doc();
  const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${wsServer.address().port}/collab`, WebSocketPolyfill: WS, delay: 50, minDelay: 50, maxDelay: 100, jitter: false });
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

  // ---- the server is killed during a delete ----
  const git = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh
case "$KILL_AT: $* " in
  "remove:"*" worktree remove "*) for last; do :; done; rm -rf "$last/a" "$last/main.tex"; kill -9 $PPID; exit 1;;
  "prune:"*" worktree prune "*) kill -9 $PPID; exit 1;;
  "branch:"*" branch -D "*) "${git}" "$@"; kill -9 $PPID; exit 1;;
esac
exec "${git}" "$@"
`, { mode: 0o755 });
  const child = path.join(tmp, 'delete.mjs');
  fs.writeFileSync(child, `const g = await import(${JSON.stringify(new URL('../src/gitops.ts', import.meta.url).href)}); await g.deleteBranch(process.argv[2], 'draft'); process.exit(0);`);
  const whole = store.listFiles(p.id, 'main').map((f) => f.path).sort();
  for (const at of ['remove', 'prune', 'branch']) {
    await make();
    const r = spawnSync(process.execPath, ['--import', 'tsx', child, p.id], { cwd: path.dirname(new URL(import.meta.url).pathname), env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, KILL_AT: at }, encoding: 'utf8' });
    check(r.signal === 'SIGKILL' || at === 'remove', `${at}: setup: the server is killed (${r.status} ${r.stderr})`);
    const there = await gitops.isBranch(p.id, 'draft');
    const list = await app.inject({ method: 'GET', url: `/api/projects/${p.id}/files?branch=draft` });
    if (there) {
      eq(list.statusCode, 200, `${at}: a branch that is still there opens (${list.body})`);
      eq(list.json().files.map((f) => f.path).sort(), whole, `${at}: whole`);
      eq((await gitops.autosave(p.id, 'draft')).committed, false, `${at}: and an autosave finds nothing missing`);
    } else eq(list.statusCode, 404, `${at}: a branch that is gone is not served`);
    await gitops.removeGoneFolders?.();
    eq(fs.readdirSync(path.dirname(store.branchDir(p.id, 'draft'))), there ? ['draft'] : [], `${at}: the next start leaves nothing behind`);
    if (there) await drop();
  }
  console.log('branch-reuse: OK');
} finally {
  for (const t of all) t.end();
  await app.close();
  wsServer.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
