/**
 * Live pages between the browsers and the compiler: one compiler stream per
 * document however many watch it, every change of the text sent at once and
 * only the newest while one is under way, pages to whoever looks at them, and
 * a compiler without live pages or a lost stream that breaks nothing.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WS, { WebSocketServer } from 'ws';
import { check, eq } from './assert.mjs';
import { frame, liveCompiler } from './live-compiler.mjs';
import { textChange } from '../src/live-change.ts';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_LIVE_GRACE_MS = '150';
process.env.ALDINE_LIVE_RETRY_MS = '50';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH']) delete process.env[k];
const compiler = await liveCompiler();
process.env.COMPILER_URL = compiler.url;

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const { compileProject } = await import('../src/compile.ts');
const live = await import('../src/live.ts');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await fn())) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(5); }
}

// ---- the change sent of a long text ----
{
  let seed = 7;
  const r = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const some = (n) => Array.from({ length: n }, () => ['a', 'ä', 'ã', '€', '𝒳', '𝒴', '\n'][r(7)]).join('');
  let had = Buffer.from(some(9000));
  for (let i = 0; i < 400; i++) {
    const chars = [...had.toString()];
    chars.splice(r(chars.length), r(3) ? r(3) : r(5000), ...some(r(3) ? r(4) : r(6000)));
    const now = Buffer.from(chars.join(''));
    const c = textChange(had, now);
    if ('put' in c) eq(c.was, had.length, 'the size of the text it changes');
    const made = 'put' in c ? Buffer.concat([had.subarray(0, c.from), Buffer.from(c.put), had.subarray(c.to)]) : Buffer.from(c.text);
    check(made.equals(now), `change ${i} makes the new text`);
    had = now;
  }
  const c = textChange(Buffer.from('x'.repeat(100_000)), Buffer.from(`${'x'.repeat(60_000)}y${'x'.repeat(40_000)}`));
  eq(c, { was: 100_000, from: 60_000, to: 60_000, put: 'y' }, 'one letter goes alone');
}

// ---- frames, however the network cuts them ----
{
  const all = Buffer.concat([frame({ type: 'a' }, Buffer.from('one')), frame({ type: 'b', t: 'é' }), frame({ type: 'c' }, Buffer.alloc(300, 7))]);
  for (const step of [1, 3, 64, all.length]) {
    const got = [];
    const read = live.frameReader((h, b) => got.push([h.type, b.length]));
    for (let i = 0; i < all.length; i += step) read(all.subarray(i, i + step));
    eq(got, [['a', 3], ['b', 0], ['c', 300]], `frames in pieces of ${step}`);
  }
}
{
  const claim = (head, body) => { const h = Buffer.alloc(8, 32); h.writeUInt32BE(head, 0); return head > 4 ? h : (h.write('{}  ', 4), Buffer.concat([h, (() => { const b = Buffer.alloc(4); b.writeUInt32BE(body); return b; })()])); };
  const refused = (b) => { try { live.frameReader(() => {})(b); return false; } catch { return true; } };
  check(refused(claim(64 * 1024 + 1, 0)), 'a header over 64 KB is refused by its length');
  check(refused(claim(4, 16 * 1024 * 1024 + 1)), 'a page over 16 MB too');
  check(!refused(claim(64 * 1024, 0)) && !refused(claim(4, 16 * 1024 * 1024)), 'and none at the limits');
}
eq(live.pagesToAsk([4, 5], [[4, 5], [7, 8]]), [4, 8], 'readers close together share a range');
eq(live.pagesToAsk([400, 401], [[4, 5], [400, 401]]), [400, 401], 'readers far apart: whoever moved last');

const server = http.createServer();
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => { void live.watchLive(ws, req); }));
await new Promise((r) => server.listen(0, '127.0.0.1', r));

function watch(project, extra = '') {
  const ws = new WS(`ws://127.0.0.1:${server.address().port}/collab/live?project=${project}&branch=main${extra}`);
  const w = { ws, said: [], pages: [], code: null, look: (m) => { const go = () => ws.send(JSON.stringify({ type: 'look', ...m })); if (ws.readyState === ws.OPEN) go(); else ws.once('open', go); } };
  ws.on('message', (data, binary) => {
    if (!binary) { w.said.push(JSON.parse(String(data))); return; }
    const n = data.readUInt32BE(0);
    w.pages.push({ ...JSON.parse(data.toString('utf8', 4, 4 + n)), pdf: data.subarray(4 + n).toString() });
  });
  ws.on('close', (code) => { w.code = code; });
  w.state = () => w.said.filter((m) => m.type === 'state').at(-1);
  return w;
}

const TEXT = '\\documentclass{article}\n\\begin{document}\nGrün.\n\\end{document}\n';
const { id } = await store.createProject('Live', { 'main.tex': TEXT, 'ch.tex': 'Chapter.\n' }, null);

const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'main.tex'), {});
const type = (at, text) => conn.transact((d) => d.getText('content').insert(at, text));
await type(TEXT.indexOf('Grün'), 'Typed before. ');

// ---- the first watcher: the disk has the text, then the stream opens ----
const a = watch(id);
await until('the stream to open', () => compiler.streams.length === 1);
eq(compiler.opens[0].rootFile, 'main.tex', 'the main document');
eq(compiler.opens[0].rev, collab.textRev(id, 'main'), 'the revision on disk');
check(fs.readFileSync(path.join(store.branchDir(id, 'main'), 'main.tex'), 'utf8').includes('Typed before.'), 'flushed before the compiler reads it');
await until('the state', () => a.state()?.state === 'starting');
a.look({ pages: [2, 3] });
compiler.streams[0].send({ type: 'state', state: 'ready', pages: 9 });
await until('ready', () => a.state()?.state === 'ready');
await until('the look to be passed on', () => compiler.looks.some((l) => l.pages?.[0] === 2));

// ---- an edit goes at once, with its revision; those typed meanwhile as one ----
compiler.editDelayMs = 80;
const before = collab.textRev(id, 'main');
const t0 = performance.now();
await type(0, '%1');
await until('the edit', () => compiler.edits.length === 1);
check(performance.now() - t0 < 60, 'no wait before the first edit');
eq(compiler.edits[0].rev, before + 1, 'its revision');
for (const c of ['2', '3', '4']) await type(2, c);
await until('the next edit', () => compiler.edits.length === 2);
eq(compiler.edits[1].rev, before + 4, 'the newest revision only');
check(compiler.edits[1].text.startsWith('%1432'), 'with the newest text');
await sleep(120);
eq(compiler.edits.length, 2, 'nothing in between was sent');
compiler.editDelayMs = 0;

// ---- pages: to who looks at them, and to who looks later ----
compiler.streams[0].send({ type: 'page', rev: before + 4, page: 2, hash: 'h', errors: 0, ms: { page: 12 } }, Buffer.from('%PDF two'));
await until('the page', () => a.pages.length === 1);
eq([a.pages[0].rev, a.pages[0].page, a.pages[0].pdf], [before + 4, 2, '%PDF two'], 'the page and its revision');
compiler.streams[0].send({ type: 'page', rev: before + 4, page: 7, hash: 'i', errors: 0 }, Buffer.from('%PDF seven'));
compiler.streams[0].send({ type: 'settled', rev: before + 4, pages: 10 });
await until('settled', () => a.said.some((m) => m.type === 'settled' && m.pages === 10));
eq(a.pages.length, 1, 'a page out of view is not sent');
a.look({ pages: [6, 7] });
await until('the page once it is looked at', () => a.pages.length === 2);
const b = watch(id);
b.look({ pages: [2, 2] });
await until('the late watcher to have its page', () => b.pages.length === 1);
eq(b.state(), { type: 'state', state: 'ready', pages: 9 }, 'and the state');
eq(compiler.opens.length, 1, 'over the same stream');

// ---- the cursor, as a byte offset ----
const now = collab.openDocContent(id, 'main', 'main.tex');
a.look({ file: 'main.tex', at: now.indexOf('n.\n') });
await until('the cursor', () => compiler.looks.some((l) => l.file === 'main.tex'));
eq(compiler.looks.findLast((l) => l.file).at, Buffer.byteLength(now.slice(0, now.indexOf('n.\n'))), 'counted in UTF-8 bytes');

// ---- a file nobody has open, changed on disk ----
fs.writeFileSync(path.join(store.branchDir(id, 'main'), 'ch.tex'), 'Rewritten.\n');
collab.markPathsChanged(id, 'main', ['ch.tex']);
await until('the closed file', () => compiler.edits.some((e) => e.file === 'ch.tex' && e.text === 'Rewritten.\n'));

// ---- a typeset says which revision its PDF holds ----
const rev = collab.textRev(id, 'main');
const run = await compileProject(id, 'main');
eq(run.liveRev, rev, 'the revision the typeset flushed');

// ---- the compiler goes away and comes back ----
const opened = compiler.opens.length;
compiler.streams.at(-1).close();
await until('the browsers to hear', () => a.said.some((m) => m.state === 'lost'));
await until('another stream', () => compiler.opens.length === opened + 1);
await until('its state', () => a.state()?.state === 'starting');
await type(0, '%');
await until('edits on the new stream', () => compiler.edits.at(-1).rev === collab.textRev(id, 'main'));

// ---- a pull: everything is read again ----
collab.markTreeChanged(id, 'main');
await until('the stream to open again', () => compiler.opens.length === opened + 2);
await until('the old one to end', () => compiler.streams.at(-2).ended);

// ---- the document cannot go live, until a typeset of a changed text ----
compiler.streams.at(-1).send({ type: 'state', state: 'off', reason: 'This document cannot go live.' });
compiler.streams.at(-1).close();
await until('off', () => a.state()?.state === 'off');
await sleep(200);
eq(compiler.opens.length, opened + 2, 'no retry by itself');
await compileProject(id, 'main');
await sleep(100);
eq(compiler.opens.length, opened + 2, 'nor after a typeset of the same text');
await type(0, '%');
await compileProject(id, 'main');
await until('a new try after the text changed', () => compiler.opens.length === opened + 3);

// ---- pages held for later, by bytes ----
const big = Buffer.alloc(5 * 1024 * 1024, 65);
for (let page = 101; page <= 112; page++) compiler.streams.at(-1).send({ type: 'page', rev: 1, page, hash: String(page), errors: 0 }, big);
compiler.streams.at(-1).send({ type: 'settled', rev: 1, pages: 112 });
await until('the large pages', () => a.said.some((m) => m.type === 'settled' && m.pages === 112));
check(live.liveKeptBytes() > 25 * 1024 * 1024 && live.liveKeptBytes() <= 32 * 1024 * 1024, `no more than 32 MB of them: ${live.liveKeptBytes()}`);
const late = watch(id);
late.look({ pages: [101, 112] });
await until('the late watcher to get one', () => late.pages.length > 0);
eq(late.pages[0].page, 107, 'the oldest went first');
late.ws.close();

// ---- a frame past the limits ends the stream ----
const huge = Buffer.alloc(12);
huge.writeUInt32BE(4, 0); huge.write('{}  ', 4); huge.writeUInt32BE(2 ** 31, 8);
compiler.streams.at(-1).raw(huge);
await until('the stream to be given up', () => a.state()?.state === 'off' && compiler.streams.at(-1).ended);
check(a.state().reason.includes('too large'), 'and why');
await sleep(200);
eq(compiler.opens.length, opened + 3, 'without asking for it again');
await type(0, '%');
await compileProject(id, 'main');
await until('a new try once the text changed', () => compiler.opens.length === opened + 4);

// ---- the last one leaves ----
a.ws.close();
await sleep(250);
check(!compiler.streams.at(-1).ended, 'one watcher is left');
b.ws.close();
await until('the stream to end', () => compiler.streams.at(-1).ended);
eq(live.liveStreams(), 0, 'nothing is held');

// ---- a document the compiler refuses ----
compiler.refuse = 'Live pages need pdfLaTeX.';
const c = watch(id);
await until('the refusal', () => c.state()?.state === 'off');
eq(c.state().reason, compiler.refuse, 'its reason reaches the browser');
c.ws.close();
await until('the watcher to be gone', () => live.liveStreams() === 0);
compiler.refuse = null;

const nobody = watch('no-such-project');
await until('an unknown project to be refused', () => nobody.code === 4403);

await conn.disconnect();
await closeDb();
wss.close();
server.closeAllConnections(); server.close();
compiler.stop();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('live-pages: ok');
process.exit(0);
