/**
 * The live pages' socket shows a project's text, so it takes the rights the
 * documents' socket takes: nobody without an account or a right to read,
 * viewers may watch, and it closes when the right ends. The compiler here
 * draws no live pages: the browser is told so and nothing is asked of it.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WS, { WebSocketServer } from 'ws';
import { check, eq } from './assert.mjs';
import { liveCompiler } from './live-compiler.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-access-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_BASE_PATH = '/tools/aldine';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_SSO_ONLY', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
const compiler = await liveCompiler();
compiler.available = null;
process.env.COMPILER_URL = compiler.url;

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const collab = await import('../src/collab.ts');
const { watchLive } = await import('../src/live.ts');
const { isLiveUpgrade, isCollabUpgrade } = await import('../src/app.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

check(isLiveUpgrade('/tools/aldine/collab/live?project=x'), 'under the base path');
check(!isLiveUpgrade('/collab/live?project=x') && !isLiveUpgrade('/tools/aldine/collab') && isCollabUpgrade('/tools/aldine/collab'), 'and nowhere else');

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
  while (!(await fn())) { if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(10); }
}
const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
const call = (method, url, cookie, payload) => app.inject({ method, url, headers: cookie ? { cookie } : {}, ...(payload !== undefined ? { payload } : {}) });
async function signUp(email) {
  const res = await call('POST', '/api/auth/register', null, { email, password: 'password123', name: email.split('@')[0] });
  await db().setEmailPending(res.json().user.id, null);
  return cookieOf(res);
}
function watch(project, headers = {}) {
  const ws = new WS(`ws://127.0.0.1:${server.address().port}/tools/aldine/collab/live?project=${project}`, { headers });
  const w = { said: [], code: null, ws };
  ws.on('message', (d) => w.said.push(JSON.parse(String(d))));
  ws.on('close', (code) => { w.code = code; });
  return w;
}

const ada = await signUp('ada@example.org');
const bob = await signUp('bob@example.org');
const carl = await signUp('carl@example.org');
const id = (await call('POST', '/api/projects', ada, { name: 'Paper' })).json().id;
const meta = await db().readMeta(id);
meta.share = { ...(meta.share ?? { links: [] }), collaborators: ['bob@example.org'], roles: { ...(meta.share?.roles ?? {}), 'bob@example.org': 'view' } };
await db().writeMeta(meta);

const none = watch(id);
await until('a visitor to be refused', () => none.code === 4403);
const other = watch(id, { cookie: carl });
await until('another account to be refused', () => other.code === 4403);
eq([none.said, other.said], [[], []], 'and told nothing');

const owner = watch(id, { cookie: ada });
const reader = watch(id, { cookie: bob });
for (const w of [owner, reader]) await until('the state', () => w.said.some((m) => m.state === 'unavailable'));
check(reader.said.find((m) => m.state === 'unavailable').reason.includes('does not draw pages'), 'with the reason in words');
eq(compiler.opens.length, 0, 'the compiler is not asked for a stream');

const now = await db().readMeta(id);
now.share.collaborators = [];
await db().writeMeta(now);
collab.closeProjectConnections(id);
await until('the reader without a right to be closed', () => reader.code === 4403);
await sleep(50);
eq(owner.code, null, 'the owner keeps watching');
await call('POST', '/api/auth/logout', ada);
await until('the signed-out owner to be closed', () => owner.code !== null);

await app.close();
await closeDb();
compiler.stop();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('live-access: ok');
process.exit(0);
