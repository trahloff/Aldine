/**
 * An open collab socket ends with the credential it connected with: signing
 * out, a password change or reset, and revoking the access token close the
 * sockets that rode on them, and the reconnect is refused. Other sockets of
 * the same account and other accounts stay. A credential that ends without
 * an event here (another node, a row removed directly) is caught by the
 * periodic check, closeSignedOutConnections(). Real sockets through the
 * Hocuspocus provider; the routes through Fastify inject.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import * as Y from 'yjs';
import WS, { WebSocketServer } from 'ws';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-collab-signed-out-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.RL_LOGIN_BURST = '200';
process.env.ALDINE_RESET_ECHO = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_SSO_ONLY', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH']) delete process.env[k];

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const collab = await import('../src/collab.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { HocuspocusProvider, HocuspocusProviderWebsocket } = await import('@hocuspocus/provider');
const Fastify = (await import('fastify')).default;

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const wsServer = http.createServer();
const wss = new WebSocketServer({ noServer: true });
wsServer.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, (ws) => collab.hocuspocus.handleConnection(ws, req)));
await new Promise((r) => wsServer.listen(0, '127.0.0.1', r));
const wsUrl = `ws://127.0.0.1:${wsServer.address().port}/collab`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, fn, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await fn()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(25);
  }
}
const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
const call = (method, url, cookie, payload, headers = {}) => app.inject({ method, url, headers: { ...(cookie ? { cookie } : {}), ...headers }, ...(payload !== undefined ? { payload } : {}) });
const login = async (email) => cookieOf(await call('POST', '/api/auth/login', null, { email, password: 'password123' }));
async function signUp(email, name) {
  const res = await call('POST', '/api/auth/register', null, { email, password: 'password123', name });
  eq(res.statusCode, 200, `register ${email}`);
  return { cookie: cookieOf(res), id: res.json().user.id, email };
}

const providers = [];
/** A socket on `name` with these upgrade headers, synced; `refused` turns true when a reconnect is refused. */
async function connect(headers, name) {
  const Polyfill = class extends WS { constructor(url) { super(url, { headers }); } };
  const websocketProvider = new HocuspocusProviderWebsocket({ url: wsUrl, WebSocketPolyfill: Polyfill });
  const provider = new HocuspocusProvider({ websocketProvider, name, document: new Y.Doc(), token: 'aldine-session' });
  const s = { provider, refused: false };
  provider.on('authenticationFailed', () => { s.refused = true; });
  providers.push(provider, websocketProvider);
  await until('the socket to sync', () => provider.synced);
  return s;
}
/** Sockets of `userId` open on this node for `name`. */
const openFor = (name, userId) => (collab.hocuspocus.documents.get(name)?.getConnections() ?? []).filter((c) => c.context?.userId === userId).length;

const ada = await signUp('ada@example.org', 'Ada');
const bob = await signUp('bob@example.org', 'Bob');
const projectOf = async (cookie) => (await call('POST', '/api/projects', cookie, { name: 'Paper' })).json().id;
const adaDoc = collab.docName(await projectOf(ada.cookie), 'main', 'main.tex');
const bobDoc = collab.docName(await projectOf(bob.cookie), 'main', 'main.tex');

try {
  // ---- sign-out closes the socket of that session only ----
  const laptop = await login(ada.email);
  const s1 = await connect({ cookie: laptop }, adaDoc);
  const s2 = await connect({ cookie: ada.cookie }, adaDoc);
  const b1 = await connect({ cookie: bob.cookie }, bobDoc);
  eq(openFor(adaDoc, ada.id), 2, 'Ada has two sockets');
  eq((await call('POST', '/api/auth/logout', laptop)).statusCode, 200, 'Ada signs out on the laptop');
  await until('the signed-out socket to close and its reconnect to be refused', () => s1.refused);
  await until('one socket of Ada left', () => openFor(adaDoc, ada.id) === 1);
  check(!s2.refused, 'her other session keeps its socket');
  eq(openFor(bobDoc, bob.id), 1, 'Bob keeps his');

  // ---- a password change closes every other session's socket ----
  const other = await login(bob.email);
  const b2 = await connect({ cookie: other }, bobDoc);
  const changed = await call('POST', '/api/auth/password', bob.cookie, { currentPassword: 'password123', newPassword: 'password456' });
  eq(changed.statusCode, 200, 'Bob changes his password');
  await until('the sockets of the old sessions to be refused', () => b1.refused && b2.refused);
  eq(openFor(bobDoc, bob.id), 0, 'no socket of Bob from before the change is left');
  const fresh = await connect({ cookie: cookieOf(changed) }, bobDoc);
  check(!fresh.refused, 'the session the change issued connects');

  // ---- a password reset ----
  const r = await call('POST', '/api/auth/reset-request', null, { email: ada.email });
  eq((await call('POST', '/api/auth/reset', null, { token: r.json().token, newPassword: 'password789' })).statusCode, 200, 'Ada resets her password');
  await until('her remaining socket to be refused', () => s2.refused);
  eq(openFor(adaDoc, ada.id), 0, 'none left');

  // ---- revoking an access token closes its socket ----
  const adaCookie = cookieOf(await call('POST', '/api/auth/login', null, { email: ada.email, password: 'password789' }));
  const t = (await call('POST', '/api/tokens', adaCookie, { name: 'agent' })).json();
  const agent = await connect({ authorization: `Bearer ${t.token}` }, adaDoc);
  const person = await connect({ cookie: adaCookie }, adaDoc);
  eq((await call('DELETE', `/api/tokens/${t.record?.id ?? t.id}`, adaCookie)).statusCode, 200, 'Ada revokes the token');
  await until('the token socket to be refused', () => agent.refused);
  check(!person.refused, 'her session socket stays');
  eq(openFor(adaDoc, ada.id), 1, 'one socket left: the session');

  // ---- removing a confirmed further address closes the account's sockets ----
  const carl = await signUp('carl@example.org', 'Carl');
  const dora = await signUp('dora@example.org', 'Dora');
  await db().updateUser({ ...(await db().getUser(carl.id)), emailPending: undefined });
  const lab = await auth.addAddress(carl.id, 'carl@lab.example');
  eq((await auth.confirmAddress(carl.id, lab.token)).address, 'carl@lab.example', 'Carl confirms a further address');
  const doraProject = await projectOf(dora.cookie);
  const shared = await db().readMeta(doraProject);
  shared.share = { ...(shared.share ?? { links: [] }), collaborators: ['carl@lab.example'] };
  await db().writeMeta(shared);
  const doraDoc = collab.docName(doraProject, 'main', 'main.tex');
  const c1 = await connect({ cookie: carl.cookie }, doraDoc);
  const d1 = await connect({ cookie: dora.cookie }, doraDoc);
  eq(openFor(doraDoc, carl.id), 1, "Carl edits Dora's project, shared with that address");
  eq((await call('DELETE', `/api/auth/emails/${encodeURIComponent('carl@lab.example')}`, carl.cookie)).statusCode, 200, 'Carl removes the address');
  await until('his socket to close and its reconnect to be refused', () => c1.refused);
  eq(openFor(doraDoc, carl.id), 0, 'no socket of Carl is left on it');
  check(!d1.refused, 'Dora keeps hers');

  // ---- the periodic check: a session that ended without an event here ----
  eq(await collab.closeSignedOutConnections(), 0, 'nothing to close while every credential holds');
  await db().deleteSessionsForUser(ada.id);
  eq(await collab.closeSignedOutConnections(), 1, 'the check closes the socket whose session is gone');
  await until('its reconnect to be refused', () => person.refused);
  check(!fresh.refused, "and leaves Bob's");

  console.log('collab signed-out sockets: ALL PASSED');
} finally {
  for (const p of providers) p.destroy();
  await new Promise((r) => wsServer.close(r));
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
