/**
 * A text file saved in another encoding (Latin-1, UTF-16). It is shown with a
 * decoder that puts U+FFFD where it cannot read, so text written back over it
 * would destroy those bytes for good. Its document takes no edit, and no way
 * of writing text changes the file: typing, saving, assistants, replace in
 * project, accepting a suggestion. The same when the file becomes one while
 * people have it open; what they typed is kept beside it. An upload replaces it.
 *
 * Real routes, collab sockets, MCP client and git; auth off.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import * as Y from 'yjs';
import WS, { WebSocketServer } from 'ws';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-not-utf8-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { HocuspocusProvider, HocuspocusProviderWebsocket } = await import('@hocuspocus/provider');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();
const wsServer = http.createServer();
const wss = new WebSocketServer({ noServer: true });
wsServer.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => collab.hocuspocus.handleConnection(ws, req)));
await new Promise((r) => wsServer.listen(0, '127.0.0.1', r));
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: null, tokenScope: null }, '').connect(serverSide);
const client = new Client({ name: 'aldine-test', version: '0.0.0' });
await client.connect(clientSide);
/** The error an assistant reads, or its result. */
const mcp = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return r.isError ? { refused: r.content[0].text } : JSON.parse(r.content[0].text); };

const until = async (what, fn) => {
  const end = Date.now() + 8000;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
class Socket extends WS { constructor(...a) { super(...a); this.on('error', () => {}); } }
const tabs = [];
function tab(id, rel) {
  const document = new Y.Doc();
  const socket = new HocuspocusProviderWebsocket({ url: `ws://127.0.0.1:${wsServer.address().port}/collab`, WebSocketPolyfill: Socket, delay: 50, minDelay: 50, maxDelay: 100, jitter: false });
  const provider = new HocuspocusProvider({ websocketProvider: socket, name: collab.docName(id, 'main', rel), document });
  const t = { provider, text: document.getText('content'), reasons: [], end() { provider.destroy(); socket.destroy(); } };
  provider.on('close', ({ event }) => t.reasons.push(String(event.reason)));
  tabs.push(t);
  return t;
}
console.warn = () => {};

try {
  // The byte that is not UTF-8 stands past the first 8 KB, where a look at the head misses it.
  const LATIN1 = Buffer.concat([Buffer.from('% a plain line of text\n'.repeat(450)), Buffer.from('\\section{Tea in Z\xfcrich}\nThe kettle boils slowly.\n', 'latin1')]);
  const p = await store.createProject('Old encoding', { 'main.tex': '\\documentclass{article}\nThe kettle boils slowly.\n', 'old.tex': LATIN1, 'wide.txt': Buffer.from('\ufeffwide', 'utf16le') });
  const { id } = p;
  await store.updateMeta(id, (m) => ({ ...m, agentAccept: true })); // or the assistant's accept stops before the file
  const abs = (rel) => path.join(store.branchDir(id, 'main'), rel);
  const same = (what) => check(fs.readFileSync(abs('old.tex')).equals(LATIN1), `${what}: every byte is as it was`);
  const api = (method, url, payload) => app.inject({ method, url: `/api/projects/${id}${url}`, payload });

  // ---- the listing says so, for known endings past the first bytes too
  const listed = Object.fromEntries(store.listFiles(id, 'main').map((f) => [f.path, f]));
  eq(listed['old.tex'].notUtf8, true, 'the listing marks the Latin-1 file');
  eq(listed['wide.txt'].notUtf8, true, 'and the UTF-16 one');
  eq(listed['old.tex'].binary, false, 'it still opens as text, to be read');
  eq(listed['main.tex'].notUtf8, undefined, 'a UTF-8 file has no mark');

  const everyWay = async (when) => {
    const save = await api('PUT', '/file', { path: 'old.tex', content: 'new text\n' });
    eq(save.statusCode, 409, `${when}: a text save is refused`);
    check(/not saved as UTF-8/.test(save.body), `the reason is named (${save.body})`);
    same(`${when}, a save`);
    const quote = 'The kettle boils slowly.';
    for (const [tool, args] of [
      ['edit_file', { path: 'old.tex', edits: [{ quote, replacement: 'It sings.' }] }],
      ['write_file', { path: 'old.tex', content: 'new\n' }],
      ['batch_write', { message: 'Change both', files: [{ path: 'main.tex', edits: [{ quote, replacement: 'It sings.' }] }, { path: 'old.tex', edits: [{ quote, replacement: 'It sings.' }] }] }],
    ]) {
      const r = await mcp(tool, { project: id, ...args });
      check(/not saved as UTF-8/.test(r.refused ?? ''), `${when}: ${tool} is refused with the reason (${JSON.stringify(r).slice(0, 200)})`);
      same(`${when}, ${tool}`);
    }
    check(fs.readFileSync(abs('main.tex'), 'utf8').includes(quote), `${when}: the refused batch changed no other file`);
    check(/not UTF-8/.test((await mcp('read_file', { project: id, path: 'old.tex' })).refused ?? ''), `${when}: read_file does not hand out text with holes`);
    const rep = await api('POST', '/replace', { q: 'kettle', replace: 'pot', paths: ['main.tex', 'old.tex'] });
    check(rep.json().files?.some((f) => f.path === 'main.tex' && f.replaced === 1), `${when}: replace in project still changes the others (${rep.body.slice(0, 200)})`);
    check(!rep.json().files?.some((f) => f.path === 'old.tex' && f.replaced), `${when}: replace in project leaves it out (${rep.body.slice(0, 200)})`);
    same(`${when}, replace in project`);
    store.writeFile(id, 'main', 'main.tex', '\\documentclass{article}\nThe kettle boils slowly.\n');
    const at = LATIN1.toString('utf8').indexOf('boils slowly');
    for (const how of ['person', 'assistant']) {
      const c = await api('POST', '/comments', { file: 'old.tex', anchor: { from: at, to: at + 'boils slowly'.length, quote: 'boils slowly' }, body: 'Shorter', suggestion: 'sings' });
      eq(c.statusCode, 200, `${when}: a suggestion can be made (${c.body.slice(0, 200)})`);
      const cid = c.json().id;
      if (how === 'person') {
        const r = await api('POST', `/comments/${cid}/accept`, {});
        eq(r.statusCode, 409, `${when}: accepting it is refused`);
        check(/not saved as UTF-8/.test(r.body), `with the reason (${r.body})`);
      } else check(/not saved as UTF-8/.test((await mcp('accept_suggestion', { project: id, comment_id: cid })).refused ?? ''), `${when}: an assistant's accept is refused`);
      const after = (await api('GET', '/comments')).json();
      eq((after.comments ?? after).find((x) => x.id === cid).resolved, false, `${when}: the refused suggestion stays open`);
      await api('DELETE', `/comments/${cid}`);
      same(`${when}, a suggestion accepted by ${how}`);
    }
  };
  await everyWay('closed');

  // ---- open: shown, read-only, never stored
  const t = tab(id, 'old.tex');
  await until('the document', () => t.provider.isSynced);
  check(t.text.toString().includes('The kettle boils slowly.'), 'the editor shows the file');
  t.text.insert(0, 'X');
  const other = tab(id, 'old.tex');
  await until('the second tab', () => other.provider.isSynced);
  await new Promise((r) => setTimeout(r, 200));
  check(!other.text.toString().startsWith('X'), 'a letter typed by a client that ignores read-only reaches nobody');
  collab.flushBranchDocs(id, 'main');
  same('typing');
  await everyWay('open');

  t.end(); // its X would now be taken

  // ---- an upload replaces it, and the editors come back able to write
  const up = await api('PUT', '/file', { path: 'old.tex', encoding: 'base64', content: Buffer.from('Tea in Zürich.\n').toString('base64') });
  eq(up.statusCode, 200, 'an upload is taken');
  eq(store.listFiles(id, 'main').find((f) => f.path === 'old.tex').notUtf8, undefined, 'and the mark goes');
  await until('the uploaded text in the open editor', () => other.text.toString() === 'Tea in Zürich.\n' && other.provider.isSynced);
  await until('a letter typed now', () => { if (!other.text.toString().startsWith('Y')) other.text.insert(0, 'Y'); collab.flushBranchDocs(id, 'main'); return fs.readFileSync(abs('old.tex'), 'utf8') === 'YTea in Zürich.\n'; });

  // ---- the file turns into one while people have it open
  await gitops.commitAll(id, 'main', 'before').catch(() => {});
  other.text.insert(0, 'typed just now ');
  await until('the typing on the server', () => collab.openDocContent(id, 'main', 'old.tex').startsWith('typed just now'));
  fs.writeFileSync(abs('old.tex'), LATIN1);
  collab.flushBranchDocs(id, 'main');
  same('a store of a document whose file was replaced behind it');
  eq(fs.readFileSync(abs('old-unsaved-edits.tex'), 'utf8'), 'typed just now YTea in Zürich.\n', 'what was typed is kept in a file beside it');
  await until('the tab to be told', () => other.reasons.includes('doc-replaced') || !other.provider.isConnected || other.reasons.length);
  other.end();
  const late = tab(id, 'old.tex');
  await until('the new file in the editor', () => late.provider.isSynced && late.text.toString().includes('kettle'));
  late.text.insert(0, 'Z');
  await new Promise((r) => setTimeout(r, 200));
  collab.flushBranchDocs(id, 'main');
  same('typing after the file was replaced');
  late.end();
  const again = tab(id, 'old.tex');
  await until('the read-only file in the editor', () => again.provider.isSynced && again.text.toString().includes('kettle'));

  // ---- and by a refresh, as a restore or an upload does it
  await api('PUT', '/file', { path: 'old.tex', encoding: 'base64', content: Buffer.from('plain\n').toString('base64') });
  await until('the plain text', () => again.text.toString() === 'plain\n' && again.provider.isSynced);
  await api('PUT', '/file', { path: 'old.tex', encoding: 'base64', content: LATIN1.toString('base64') });
  collab.flushBranchDocs(id, 'main');
  same('an upload of such a file over an open one');

  // ---- and by git rewriting it under the open document, with typing meanwhile
  await api('PUT', '/file', { path: 'old.tex', encoding: 'base64', content: Buffer.from('plain\n').toString('base64') });
  again.end();
  await until('nobody in it', () => !collab.hocuspocus.documents.has(collab.docName(id, 'main', 'old.tex')));
  const c = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'old.tex'), {});
  await collab.rewriteUnderDocs(id, 'main', async () => {
    c.document.getText('content').insert(0, 'during the pull ');
    fs.writeFileSync(abs('old.tex'), LATIN1);
    return ['old.tex'];
  });
  collab.flushBranchDocs(id, 'main');
  same('a pull');
  eq(fs.readFileSync(abs('old-unsaved-edits-2.tex'), 'utf8'), 'during the pull plain\n', 'typing during the pull is kept');

  // ---- a tab that opens such a file while a pull makes it UTF-8 can write in it
  let early;
  await collab.rewriteUnderDocs(id, 'main', async () => {
    early = tab(id, 'old.tex');
    await new Promise((r) => setTimeout(r, 400));
    fs.writeFileSync(abs('old.tex'), 'now readable\n');
    return ['old.tex'];
  });
  await until('the pulled text', () => early.provider.isSynced && early.text.toString() === 'now readable\n');
  early.text.insert(0, 'and typed ');
  await until('its typing in the file', () => { collab.flushBranchDocs(id, 'main'); return fs.readFileSync(abs('old.tex'), 'utf8') === 'and typed now readable\n'; });
  early.end();

  // ---- the server killed during a pull that brings such a file: the typing is kept beside it at the next start
  const r = await store.createProject('Killed', { 'a.tex': 'base\n' });
  const file = path.join(store.branchDir(r.id, 'main'), 'a.tex');
  const k = await collab.hocuspocus.openDirectConnection(collab.docName(r.id, 'main', 'a.tex'), {});
  let done;
  const pull = collab.rewriteUnderDocs(r.id, 'main', async () => {
    k.document.getText('content').insert(0, 'typed ');
    collab.writeDocToDisk(collab.docName(r.id, 'main', 'a.tex'), k.document);
    fs.writeFileSync(file, LATIN1);
    await new Promise((res) => { done = res; });
    return [];
  });
  await until('the typing put aside', () => done);
  collab.recoverTyped();
  check(fs.readFileSync(file).equals(LATIN1), 'the pulled file keeps its bytes');
  eq(fs.readFileSync(file.replace('a.tex', 'a-unsaved-edits.tex'), 'utf8'), 'typed base\n', 'the typing is in a file beside it');
  collab.recoverTyped();
  check(!fs.existsSync(file.replace('a.tex', 'a-unsaved-edits-2.tex')), 'once');
  done();
  await pull;
} finally {
  for (const t of tabs) t.end();
  await app.close();
  wsServer.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(process.exitCode ?? 0);
