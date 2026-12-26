/**
 * Guests (share link, no account) never have the compiler work (routes.ts):
 * they see the live pages of a stream that somebody who may typeset has
 * running, and neither start one, keep one alive nor say what it draws.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WS, { WebSocketServer } from 'ws';
import { check, eq } from './assert.mjs';
import { liveCompiler } from './live-compiler.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-guests-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_LIVE_GRACE_MS = '150';
process.env.ALDINE_LIVE_RETRY_MS = '50';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_SSO_ONLY', 'ALDINE_BASE_PATH', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
const compiler = await liveCompiler();
process.env.COMPILER_URL = compiler.url;

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { GUEST_COOKIE } = await import('../src/guest.ts');
const { watchLive, liveStreams } = await import('../src/live.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();
const server = http.createServer();
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => { void watchLive(ws, req); }));
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 5000) {
  const end = Date.now() + ms;
  while (!(await fn())) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(5); }
}
const cookieOf = (res, name) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${name}=`));
const call = (method, url, cookie, payload) => app.inject({ method, url, headers: cookie ? { cookie } : {}, ...(payload !== undefined ? { payload } : {}) });
function watch(project, cookie) {
  const ws = new WS(`ws://127.0.0.1:${server.address().port}/collab/live?project=${project}`, { headers: { cookie } });
  const w = { said: [], pages: [], code: null, ws };
  ws.on('message', (d, binary) => { if (binary) w.pages.push(JSON.parse(d.toString('utf8', 4, 4 + d.readUInt32BE(0)))); else w.said.push(JSON.parse(String(d))); });
  ws.on('close', (code) => { w.code = code; });
  w.look = (m) => { const go = () => ws.send(JSON.stringify({ type: 'look', ...m })); if (ws.readyState === ws.OPEN) go(); else ws.once('open', go); };
  w.state = () => w.said.filter((m) => m.type === 'state').at(-1);
  return w;
}

const reg = await call('POST', '/api/auth/register', null, { email: 'ada@example.org', password: 'password123', name: 'Ada' });
await db().setEmailPending(reg.json().user.id, null);
const ada = cookieOf(reg, auth.COOKIE);
const id = (await call('POST', '/api/projects', ada, { name: 'Paper' })).json().id;
const guestOf = async (role) => {
  const { link } = (await call('POST', `/api/projects/${id}/links`, ada, { role, guests: true })).json();
  const res = await call('POST', '/api/share-links/guest', null, { project: id, token: link.token, name: 'Gus' });
  eq(res.statusCode, 200, `the ${role} guest is in`);
  return cookieOf(res, GUEST_COOKIE);
};
const viewer = await guestOf('view');
const editor = await guestOf('edit');

// ---- alone, whatever their role: nothing is started and nothing explained ----
const g = watch(id, viewer);
const e = watch(id, editor);
g.look({ pages: [7, 7] });
for (const w of [g, e]) await until('the guest to be told', () => w.state());
await sleep(200);
eq([g.state(), e.state()], [{ type: 'state', state: 'idle' }, { type: 'state', state: 'idle' }], 'no live pages, and no reason');
eq([compiler.opens.length, liveStreams()], [0, 0], 'the compiler was not asked');

// ---- the owner comes: the guests see their stream ----
const o = watch(id, ada);
o.look({ pages: [2, 2] });
await until('the stream', () => compiler.streams.length === 1);
compiler.streams[0].send({ type: 'state', state: 'ready', pages: 9 });
await until('the guests to be in it', () => g.state().state === 'ready' && e.state().state === 'ready');
await until('the owner’s look', () => compiler.looks.some((l) => l.pages?.[0] === 2));
g.look({ pages: [8, 9], file: 'main.tex', at: 3 });
e.look({ pages: [3, 3], file: 'main.tex', at: 5 });
await sleep(250);
check(compiler.looks.every((l) => l.pages?.[0] === 2 && l.pages[1] === 2 && l.file === undefined), 'what a guest looks at steers nothing');
compiler.streams[0].send({ type: 'page', rev: 0, page: 8, hash: 'x', errors: 0 }, Buffer.from('%PDF'));
await until('a page a guest looks at', () => g.pages.length === 1);
eq(o.pages.length, 0, 'to that guest alone');

// ---- the owner leaves: guests do not hold it, nor call it back ----
o.ws.close();
await until('the stream to end', () => compiler.streams[0].ended);
await until('the guests to be told', () => g.state().state === 'idle' && e.state().state === 'idle');
eq([g.code, e.code, liveStreams()], [null, null, 0], 'they wait for the next one');
const again = watch(id, editor);
await until('one more guest', () => again.state());
await sleep(200);
eq(compiler.opens.length, 1, 'and start none');

// ---- a guest coming in the grace period does not extend it ----
const o2 = watch(id, ada);
await until('the second stream', () => compiler.streams.length === 2);
o2.ws.close();
await sleep(60);
const late = watch(id, viewer);
await until('the second stream to end', () => compiler.streams[1].ended, 400);
late.ws.close();

// ---- the document cannot go live: the reason is for those who could have it ----
compiler.refuse = 'Live pages need pdfLaTeX.';
const o3 = watch(id, ada);
await until('the owner to hear why', () => o3.state()?.reason === compiler.refuse);
eq(g.state(), { type: 'state', state: 'idle' }, 'a guest hears nothing of it');

for (const w of [g, e, again, o3]) w.ws.close();
await app.close();
await closeDb();
compiler.stop();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('live-guests: ok');
process.exit(0);
