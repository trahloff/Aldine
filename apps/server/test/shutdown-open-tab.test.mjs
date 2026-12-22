/**
 * SIGTERM with a tab open: the server saves, lets go of the tab and exits,
 * instead of taking in edits until it is killed. What the tab types meanwhile
 * reaches the next server. A request under way is answered first, and its
 * kept-alive connection does not hold the exit up.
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
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-shutdown-')));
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

const env = { ...process.env, PORT: String(port), DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache') };
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'BASE_PATH', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'REMOTE_PROVIDERS']) delete env[k];
let server;
process.on('exit', () => server?.kill('SIGKILL'));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(1));
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: root, env, stdio: 'ignore' });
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

let provider, socket;
try {
  await start();
  const made = await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Shutdown' }) });
  const { id } = await made.json();
  const read = async () => (await fetch(`${base}/api/projects/${id}/file?branch=main&path=main.tex`)).text();
  const document = new Y.Doc();
  socket = new HocuspocusProviderWebsocket({ url: `${base.replace('http', 'ws')}/collab`, WebSocketPolyfill: WS, delay: 200, minDelay: 100, maxDelay: 500 });
  provider = new HocuspocusProvider({ websocketProvider: socket, name: `${id}::main::main.tex`, document, token: 'x' });
  await until('the tab to sync', () => provider.synced);
  const text = document.getText('content');

  text.insert(0, 'typed before the stop ');
  await until('the server to confirm it', () => !provider.hasUnsyncedChanges);
  const agent = new http.Agent({ keepAlive: true });
  const body = JSON.stringify({ branch: 'main', path: 'late.tex', content: 'late' });
  const put = http.request(`${base}/api/projects/${id}/file`, { method: 'PUT', agent, headers: { 'content-type': 'application/json', 'content-length': body.length, expect: '100-continue' } });
  const arrived = new Promise((r) => put.on('continue', r));
  const answered = new Promise((r, no) => { put.on('response', (res) => { res.resume(); r(res.statusCode); }); put.on('error', no); });
  put.flushHeaders();
  await arrived;
  put.write(body.slice(0, 10));
  const ended = stop();
  setTimeout(() => put.end(body.slice(10)), 500);
  const typing = setInterval(() => text.insert(0, 'x'), 20);
  eq(await answered, 200, 'the request under way is answered');
  eq(await ended, 0, 'the server exits by itself with a tab open');
  agent.destroy();
  clearInterval(typing);

  await start();
  await until('the tab to reconnect and send the rest', async () => (await read()) === text.toString());
  check((await read()).includes('typed before the stop '), 'what was typed before the stop is there, once');
  eq((await read()).split('typed before the stop ').length, 2, 'and not doubled');
} finally {
  provider?.destroy();
  socket?.destroy();
  server?.kill('SIGKILL');
}
console.log('shutdown-open-tab: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
