/**
 * Project files and collab snapshots can both not be written (a full disk, a
 * folder that became read-only). The text then exists in the server's memory
 * only: it stays there, also without a tab, is tried again until it is stored,
 * and every tab hears about it. Where one of the two still takes it, nobody is
 * alarmed. File lists and agent tools say what is wrong, and hand out no version.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as Y from 'yjs';
import WS, { WebSocketServer } from 'ws';
import { HocuspocusProvider, HocuspocusProviderWebsocket } from '@hocuspocus/provider';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { check, eq } from './assert.mjs';
import { breakDisk, faults } from './disk-faults.mjs';

const RETRY = 200;
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-disk-full-')));
Object.assign(process.env, { DATA_DIR: `${tmp}/data`, META_DIR: `${tmp}/meta`, CACHE_DIR: `${tmp}/cache`, ALDINE_AUTOCOMMIT_MS: '600000', ALDINE_SAVE_RETRY_MS: String(RETRY) });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];
const say = console.log;
const logged = [];
console.log = () => {};
console.error = console.warn = (...a) => { logged.push(a.join(' ')); };
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const { registerTools } = await import('../src/mcp/tools.ts');
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();
breakDisk(process.env.DATA_DIR, process.env.META_DIR);

const web = http.createServer();
const wss = new WebSocketServer({ server: web });
wss.on('connection', (ws, req) => collab.hocuspocus.handleConnection(ws, req));
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const url = `ws://127.0.0.1:${web.address().port}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 15_000) {
  for (const end = Date.now() + ms; !(await fn());) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}
const times = (s, t) => s.split(t).length - 1;
const START = 'head\nmiddle\ntail\n';
let n = 0;
async function project() {
  const { id } = await store.createProject(`Full ${++n}`, { 'main.tex': START });
  const name = collab.docName(id, 'main', 'main.tex');
  const file = path.join(store.repoDir(id), 'main.tex');
  const snap = path.join(process.env.META_DIR, 'yjs', `${crypto.createHash('sha1').update(name).digest('hex')}.ybin`);
  return {
    id, name, file,
    disk: () => fs.readFileSync(file, 'utf8'),
    snapshot: () => { const d = new Y.Doc(); Y.applyUpdate(d, fs.readFileSync(snap)); return d.getText('content').toString(); },
    loaded: () => collab.hocuspocus.documents.get(name),
  };
}
let failures = 0;
async function part(what, fn) {
  try { await fn(); } catch (err) {
    failures++;
    say(`FAILED ${what}: ${err.message}`);
  }
  heal();
  for (const t of tabs) t.close();
}
process.on('unhandledRejection', (err) => { say(`unhandled: ${err?.stack ?? err}`); process.exit(1); });
const tabs = new Set();
async function tab(p, document = new Y.Doc()) {
  const heard = [];
  const socket = new HocuspocusProviderWebsocket({ url, WebSocketPolyfill: WS, delay: 100, minDelay: 50, maxDelay: 200 });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name: p.name, document, token: 'x', onStateless: ({ payload }) => heard.push(JSON.parse(payload)) });
  const t = { document, text: document.getText('content'), heard, provider, close() { tabs.delete(t); provider.destroy(); socket.destroy(); }, last: () => heard.at(-1)?.stored };
  tabs.add(t);
  await until('a tab to sync', () => provider.synced);
  return t;
}
const type = async (t, s, at = 0) => { t.text.insert(at, s); await until('the server to have it', () => !t.provider.hasUnsyncedChanges); };
const refuse = (files, snapshots) => { faults.files = files; faults.snapshots = snapshots; };
const heal = () => { refuse(null, null); faults.tear = false; };
const gone = (p) => until('the document to be unloaded', () => !p.loaded());

try {
  for (const code of ['ENOSPC', 'EACCES']) {
    // one tab, closed during the failure
    await part(`${code}: one tab, closed during the failure`, async () => {
      const p = await project();
      const a = await tab(p);
      refuse(code, code);
      await type(a, 'KEPT ');
      await until('the tab to hear it', () => a.last() === false);
      eq(p.disk(), START, `${code}: setup: nothing was written`);
      a.close();
      await sleep(RETRY * 3);
      check(p.loaded(), `${code}: the document stays in memory without a tab`);
      const late = await tab(p);
      check(late.text.toString().startsWith('KEPT '), `${code}: who opens it sees the text`);
      await until('the late tab to hear it', () => late.last() === false);
      late.close();
      await sleep(50);
      heal();
      await until('the retry to store it', () => p.disk() === `KEPT ${START}`);
      eq(p.snapshot(), p.disk(), `${code}: the snapshot has it too`);
      await gone(p);
      const again = await tab(p, a.document);
      eq(again.text.toString(), `KEPT ${START}`, `${code}: a tab that kept its copy doubles nothing`);
      eq(again.heard, [], `${code}: and hears nothing, as all is stored`);
      again.close();
      await gone(p);
    });
    // recovery with the tab open and nobody typing
    await part(`${code}: recovery with the tab open and nobody typing`, async () => {
      const p = await project();
      const a = await tab(p), b = await tab(p);
      refuse(code, code);
      await type(a, 'IDLE ');
      await until('both tabs to hear it', () => a.last() === false && b.last() === false);
      heal();
      await until('both tabs to hear that it is stored', () => a.last() === true && b.last() === true);
      eq(p.disk(), `IDLE ${START}`, `${code}: stored without another key`);
      eq(a.heard.length, 2, `${code}: told once each way`);
      a.close(); b.close();
      await gone(p);
    });
  }

  // closed before the first save was due
  await part('closed before the first save was due', async () => {
    const p = await project();
    const a = await tab(p);
    refuse('ENOSPC', 'ENOSPC');
    await type(a, 'FAST ');
    a.close();
    await sleep(RETRY * 2);
    heal();
    await until('it to be stored', () => p.disk() === `FAST ${START}`);
    await gone(p);
  });

  // one hiccup alarms nobody
  await part('one hiccup alarms nobody', async () => {
    const p = await project();
    const a = await tab(p);
    refuse('ENOSPC', 'ENOSPC');
    faults.tries = 0;
    await type(a, 'HICCUP ');
    await until('the first failure', () => faults.tries > 0);
    heal();
    await until('it to be stored', () => p.disk() === `HICCUP ${START}`);
    await sleep(50);
    eq(a.heard, [], 'a single failure is not announced');
    a.close();
    await gone(p);
  });

  // the pace of the retries
  await part('the pace of the retries', async () => {
    const p = await project();
    const a = await tab(p);
    refuse('ENOSPC', 'ENOSPC');
    await type(a, 'PACE ');
    await until('the tab to hear it', () => a.last() === false);
    faults.tries = 0;
    const lines = logged.length;
    await sleep(RETRY * 20);
    check(faults.tries >= 1 && faults.tries <= 5, `tried again at a limited pace (${faults.tries} in ${RETRY * 20} ms)`);
    check(logged.length - lines <= 2, 'and the log does not grow with every try');
    heal();
    await until('it to be stored', () => p.disk().startsWith('PACE '));
    a.close();
    await gone(p);
  });

  // only one of the two places fails: safe, no alarm, unloaded as ever
  for (const [what, files, snapshots] of [['project files', 'ENOSPC', null], ['snapshots', null, 'ENOSPC']]) await part(`only the ${what} fail`, async () => {
    const p = await project();
    const a = await tab(p);
    refuse(files, snapshots);
    await type(a, 'SAFE ');
    await sleep(1500 + RETRY * 6);
    eq(a.heard, [], `only the ${what} fail: nobody is told it is not saved`);
    eq(files ? p.snapshot() : p.disk(), `SAFE ${START}`, `only the ${what} fail: the text is on the disk`);
    a.close();
    await gone(p);
    heal();
    const b = await tab(p);
    eq(b.text.toString(), `SAFE ${START}`, `only the ${what} fail: it is there again, once`);
    eq(p.disk(), `SAFE ${START}`, `only the ${what} fail: and in the file`);
    b.close();
    await gone(p);
  });

  // both, then only the files
  await part('both, then only the files', async () => {
    const p = await project();
    const a = await tab(p);
    refuse('ENOSPC', 'ENOSPC');
    await type(a, 'HALF ');
    await until('the tab to hear it', () => a.last() === false);
    refuse('ENOSPC', null);
    await until('the tab to hear that it is safe', () => a.last() === true);
    a.close();
    await gone(p);
    heal();
    const b = await tab(p);
    eq(b.text.toString(), `HALF ${START}`, 'safe in the snapshot: there after reopening');
    b.close();
    await gone(p);
  });

  // something else changes the file during the failure
  for (const [what, change, expected] of [
    ['a line added elsewhere', (s) => `${s}outside\n`, `MINE ${START}outside\n`],
    ['a line taken out', (s) => s.replace('middle\n', ''), 'MINE head\ntail\n'],
    ['Windows line endings and a line', (s) => `${s}outside\n`.replace(/\n/g, '\r\n'), `MINE ${START}outside\n`.replace(/\n/g, '\r\n')],
    ['the file deleted', () => null, `MINE ${START}`],
  ]) for (const stale of [false, true]) await part(`${what}${stale ? ', with an older snapshot' : ''}`, async () => {
    const p = await project();
    const a = await tab(p);
    if (stale) { // the snapshot in place is older than the file: only the file's text is known
      refuse(null, 'ENOSPC');
      await type(a, 'x');
      await until('the file to have it', () => p.disk().startsWith('x'));
      a.text.delete(0, 1);
      await until('the file to have it', () => p.disk() === START);
    }
    refuse('ENOSPC', 'ENOSPC');
    await type(a, 'MINE ');
    await until('the tab to hear it', () => a.last() === false);
    heal();
    const left = change(p.disk());
    if (left === null) fs.rmSync(p.file); else fs.writeFileSync(p.file, left);
    await until('it to be stored', () => a.last() === true);
    const label = `${what}${stale ? ', with an older snapshot' : ''}`;
    eq(p.disk(), expected, `${label}: both changes are in the file`);
    eq(a.text.toString(), expected.replace(/\r/g, ''), `${label}: and in the tab`);
    a.close();
    await gone(p);
  });

  // written in place and torn by the full disk: that is no outside change
  await part('written in place and torn by the full disk: that is no outside change', async () => {
    const p = await project();
    const a = await tab(p);
    refuse('EACCES', 'EACCES');
    faults.tear = true;
    await type(a, 'TORN ');
    await until('the tab to hear it', () => a.last() === false);
    eq(p.disk(), '', 'setup: the file was emptied');
    heal();
    await until('it to be stored', () => a.last() === true);
    eq(p.disk(), `TORN ${START}`, 'the whole text comes back, not the empty file');
    a.close();
    await gone(p);
  });

  // one document fails: the others of the branch are written all the same
  await part('one document fails: the others of the branch are written all the same', async () => {
    const p = await project();
    fs.writeFileSync(path.join(store.repoDir(p.id), 'b.tex'), 'b\n');
    const b = { ...p, name: collab.docName(p.id, 'main', 'b.tex') };
    const a = await tab(p), c = await tab(b);
    refuse('ENOSPC', 'ENOSPC');
    await type(a, 'ONE ');
    await until('the tab to hear it', () => a.last() === false);
    heal();
    const { renameSync } = fs;
    fs.renameSync = (from, to) => { if (to === p.file || to.endsWith('.ybin')) throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); return renameSync(from, to); };
    await type(c, 'TWO ');
    let err; try { collab.flushBranchDocs(p.id, 'main'); } catch (e) { err = e; }
    check(/disk is full/.test(err?.message), 'the flush says why');
    eq(fs.readFileSync(path.join(store.repoDir(p.id), 'b.tex'), 'utf8'), 'TWO b\n', 'and has written the other document');
    eq(collab.flushAllDocs().filter((d) => d.projectId === p.id).length, 1, 'the flush at a stop does not throw');
    fs.renameSync = renameSync;
    await until('it to be stored', () => a.last() === true);
    a.close(); c.close();
    await gone(p);
  });

  // file list, file and agent tools
  await part('file list, file and agent tools', async () => {
    const p = await project();
    const a = await tab(p);
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const server = new McpServer({ name: 't', version: '1' });
    registerTools(server, { user: null, tokenScope: null });
    const client = new Client({ name: 't', version: '1' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: { project: p.id, ...args } }); return { error: !!r.isError, text: r.content[0].text }; };
    const get = (q) => app.inject({ url: `/api/projects/${p.id}/${q}` });
    eq((await get('files?branch=main')).statusCode, 200, 'setup: the list');
    refuse('ENOSPC', 'ENOSPC');
    await type(a, 'LIST ');
    await until('the tab to hear it', () => a.last() === false);
    const list = await get('files?branch=main');
    eq(list.statusCode, 500, 'the file list is a server error, not a missing project');
    check(/disk is full/.test(list.json().error) && !('contentVersion' in list.json()) && !('files' in list.json()), 'says why, without a list or a version');
    const one = await get('file?branch=main&path=main.tex');
    check(one.statusCode === 500 && !one.headers['x-aldine-content-version'], 'a file neither');
    eq((await get('files?branch=nope')).statusCode, 404, 'a branch that does not exist is still not found');
    eq((await app.inject({ url: '/api/projects/nope/files' })).statusCode, 404, 'nor a project');
    for (const [tool, args] of [
      ['project_structure'], ['read_file', { path: 'main.tex' }], ['wordcount'], ['compile'],
      ['edit_file', { path: 'main.tex', edits: [{ quote: 'head\nmiddle', replacement: 'agent' }] }],
      ['write_file', { path: 'new.tex', content: 'x' }],
      ['batch_write', { files: [{ path: 'new.tex', content: 'x' }], message: 'Add' }],
      ['commit', { message: 'Checkpoint' }],
    ]) {
      const r = await call(tool, args);
      check(r.error && /disk is full/.test(r.text), `${tool} reports the disk (got ${r.text})`);
      check(!/not found|No branch|contentVersion/.test(r.text), `${tool}: no missing project, no version`);
    }
    eq(a.text.toString(), `LIST ${START}`, 'and no tool changed the open file');
    heal();
    await until('it to be stored', () => a.last() === true);
    eq((await get('files?branch=main')).statusCode, 200, 'the list is back');
    a.close();
    await gone(p);
  });
} finally {
  heal();
  for (const t of tabs) t.close();
}
if (failures) process.exit(1);
eq(collab.heldDocs(), 0, 'nothing is held at the end');
say('disk-full-save: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
