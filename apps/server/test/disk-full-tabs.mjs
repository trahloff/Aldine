/** A server whose disk refuses writes, projects in it, and tabs on their files. */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as Y from 'yjs';
import WS, { WebSocketServer } from 'ws';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { breakDisk, faults } from './disk-faults.mjs';

export const RETRY = Number(process.env.ALDINE_SAVE_RETRY_MS ??= '200');
export const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-disk-full-')));
Object.assign(process.env, { DATA_DIR: `${tmp}/data`, META_DIR: `${tmp}/meta`, CACHE_DIR: `${tmp}/cache`, ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];
export const say = console.log;
export const logged = [];
console.log = () => {};
console.error = console.warn = (...a) => { logged.push(a.join(' ')); };
await (await import('../src/db/index.ts')).initDb();
export const store = await import('../src/store.ts');
export const collab = await import('../src/collab.ts');
const { buildApp } = await import('../src/app.ts');
export const app = await buildApp();
breakDisk(process.env.DATA_DIR, process.env.META_DIR);

const web = http.createServer();
const wss = new WebSocketServer({ server: web });
wss.on('connection', (ws, req) => collab.hocuspocus.handleConnection(ws, req));
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const url = `ws://127.0.0.1:${web.address().port}`;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(what, fn, ms = 15_000) {
  for (const end = Date.now() + ms; !(await fn());) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}
export const times = (s, t) => s.split(t).length - 1;
export const START = 'head\nmiddle\ntail\n';
let n = 0;
export async function project(files = { 'main.tex': START }, open = 'main.tex') {
  const { id } = await store.createProject(`Full ${++n}`, files);
  const name = collab.docName(id, 'main', open);
  const file = path.join(store.repoDir(id), open);
  const snap = path.join(process.env.META_DIR, 'yjs', `${crypto.createHash('sha1').update(name).digest('hex')}.ybin`);
  return {
    id, name, file, snap, dir: store.repoDir(id),
    disk: () => fs.readFileSync(file, 'utf8'),
    snapshot: () => { const d = new Y.Doc(); Y.applyUpdate(d, fs.readFileSync(snap)); return d.getText('content').toString(); },
    loaded: () => collab.hocuspocus.documents.get(name),
  };
}
export let failures = 0;
export async function part(what, fn) {
  try { await fn(); } catch (err) {
    failures++;
    say(`FAILED ${what}: ${err.message}`);
  }
  heal();
  for (const t of tabs) t.close();
}
/** Ends the test file. */
export function finish(what) {
  heal();
  for (const t of tabs) t.close();
  if (!failures) say(`${what}: all assertions passed`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(failures ? 1 : 0);
}
process.on('unhandledRejection', (err) => { say(`unhandled: ${err?.stack ?? err}`); process.exit(1); });
process.on('uncaughtException', (err) => {
  if (/closed before the connection was established/.test(err?.message)) return; // a tab closed while it was connecting again
  say(`uncaught: ${err?.stack ?? err}`); process.exit(1);
});
export const tabs = new Set();
export async function tab(p, document = new Y.Doc()) {
  const heard = [];
  const other = [];
  const socket = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: WS, delay: 100, minDelay: 50, maxDelay: 200 });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name: p.name, document, token: 'x', onStateless: ({ payload }) => { const m = JSON.parse(payload); (m.type === 'aldine-stored' ? heard : other).push(m); } });
  const t = { document, other, text: document.getText('content'), heard, provider, close() { tabs.delete(t); provider.destroy(); socket.destroy(); }, last: () => heard.at(-1)?.stored };
  tabs.add(t);
  await until('a tab to sync', () => provider.synced);
  return t;
}
export const type = async (t, s, at = 0) => { t.text.insert(at, s); await until('the server to have it', () => !t.provider.hasUnsyncedChanges); };
export const refuse = (files, snapshots) => { faults.files = files; faults.snapshots = snapshots; };
export const heal = () => { refuse(null, null); faults.tear = false; faults.errno = undefined; };
/** The server is killed: what it had in memory of the document is gone. */
export async function kill(p) {
  const h = collab.hocuspocus;
  h.documents.delete(p.name);
  for (const x of [h.configuration, ...h.configuration.extensions]) await x.afterUnloadDocument?.({ documentName: p.name });
}
export const gone = (p) => until('the document to be unloaded', () => !p.loaded());
