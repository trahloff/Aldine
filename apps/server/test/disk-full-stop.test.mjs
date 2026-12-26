/**
 * SIGTERM while the disk takes nothing: the server still ends by itself, and
 * what it could not store comes back from the tab that stayed open, once.
 * With room again by then, the stop itself stores it, also when no tab is left.
 * An ordinary stop answers the tab that asks after its last edit.
 *
 * The real server process (src/index.ts) and a real collab socket.
 */
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as Y from 'yjs';
import WS from 'ws';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { check, eq } from './assert.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-disk-full-stop-')));
const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(25);
  }
}

const flag = path.join(tmp, 'full');
const env = { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), DISK_FAULT_FLAG: flag, ALDINE_SAVE_RETRY_MS: '200', CACHE_DIR: path.join(tmp, 'cache') };
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'BASE_PATH', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'REMOTE_PROVIDERS']) delete env[k];
let server;
process.on('exit', () => server?.kill('SIGKILL'));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', '--import', './test/disk-faults.mjs', 'src/index.ts'], { cwd: root, env, stdio: 'ignore' });
  await until('the server to answer', () => fetch(`${base}/api/health`).then((r) => r.ok, () => false));
}
/** SIGTERM, then how the process ended: its exit code, or the signal that had to kill it. */
function stop() {
  const child = server;
  return new Promise((r) => {
    const kill = setTimeout(() => child.kill('SIGKILL'), 20_000);
    child.on('exit', (code, signal) => { clearTimeout(kill); r(signal ?? code); });
    child.kill('SIGTERM');
  });
}

const flagged = (on) => { if (on) fs.writeFileSync(flag, ''); else fs.rmSync(flag, { force: true }); };
const made = [];
const connect = (id, document) => {
  let told;
  const socket = new HocuspocusProviderWebsocket({ url: `${base.replace('http', 'ws')}/collab`, WebSocketPolyfill: WS, delay: 200, minDelay: 100, maxDelay: 500 });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name: `${id}::main::main.tex`, document, token: 'x', onStateless: ({ payload }) => { const m = JSON.parse(payload); if (m.type === 'aldine-stored') told = m.stored; } });
  const t = { provider, told: () => told, close() { provider.destroy(); socket.destroy(); } };
  made.push(t);
  return t;
};
try {
  await start();
  const { id } = await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Full' }) })).json();
  const file = path.join(env.DATA_DIR, 'projects', id, 'main.tex');
  const times = (t) => fs.readFileSync(file, 'utf8').split(t).length - 1;
  const document = new Y.Doc();
  const tab = connect(id, document);
  await until('the tab to sync', () => tab.provider.synced);

  document.getText('content').insert(0, 'typed right before the stop ');
  await until('the server to have it', () => !tab.provider.hasUnsyncedChanges);
  eq(times('typed right before the stop'), 0, 'setup: only the server has it');
  tab.provider.sendStateless(JSON.stringify({ type: 'aldine-stored?' }));
  document.getText('content').insert(0, '.');
  await until('the server to have read the question before it', () => !tab.provider.hasUnsyncedChanges);
  eq(await stop(), 0, 'an ordinary stop');
  await until('the tab to hear from it that its last edit is stored', () => tab.told() === true, 5000);
  eq(times('typed right before the stop'), 1, 'and it is');
  await start();
  await until('the tab to be back', () => tab.provider.synced);

  flagged(true);
  document.getText('content').insert(0, 'typed on a full disk ');
  await until('the tab to hear that it is not stored', () => tab.told() === false);
  const began = Date.now();
  eq(await stop(), 0, 'the server exits by itself with the disk full');
  check(Date.now() - began < 15_000, 'and does not wait for the disk');
  eq(times('typed on a full disk'), 0, 'setup: it could not be stored');
  flagged(false);
  await start();
  await until('the open tab to bring it back', () => times('typed on a full disk') === 1);

  flagged(true);
  document.getText('content').insert(0, 'closed on a full disk ');
  await until('the tab to hear that it is not stored', () => tab.told() === false);
  tab.close();
  await sleep(500);
  flagged(false);
  eq(await stop(), 0, 'the server exits with a document only it has');
  eq([times('closed on a full disk'), times('typed on a full disk')], [1, 1], 'which the stop has stored');
} finally {
  for (const t of made) t.close();
  server?.kill('SIGKILL');
}
console.log('disk-full-stop: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
