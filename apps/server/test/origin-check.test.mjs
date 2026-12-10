/**
 * Requests from another site: a state-changing request (anything but GET,
 * HEAD and OPTIONS) and a collab socket that carry an Origin header must come
 * from this server's own origin, ALDINE_PUBLIC_URL's host, or an origin in
 * ALDINE_ALLOWED_ORIGINS. Requests without Origin (curl, agents) and with a
 * bearer token pass, as do the OAuth and MCP protocol endpoints. The
 * request's own Host counts only when ALDINE_PUBLIC_URL is unset or the host
 * is an IP address or localhost, which a rebound DNS name cannot be.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-origin-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.ALDINE_PUBLIC_URL = 'https://aldine.example.org';
process.env.ALDINE_ALLOWED_ORIGINS = 'http://localhost:5173, not a url';
process.env.ALDINE_MCP = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_SIGNUP', 'ALDINE_BASE_PATH', 'SENTRY_DSN']) delete process.env[k];

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { originAllowed, originPolicy, upgradeAllowed, originConfigWarnings } = await import('../src/requestguard.ts');
const { buildApp } = await import('../src/app.ts');

try {
  // ---- the policy ----
  const pub = originPolicy({ ALDINE_PUBLIC_URL: 'https://aldine.example.org/x' });
  const none = originPolicy({});
  const H = (h) => [h];
  check(originAllowed(undefined, H('evil.example'), pub), 'no Origin passes');
  check(originAllowed('https://aldine.example.org', H('aldine:3000'), pub), 'the public URL host passes whatever Host a proxy sends');
  check(originAllowed('http://aldine.example.org', H('x'), pub), 'by host: the scheme may differ behind a TLS proxy');
  check(!originAllowed('https://aldine.example.org:8443', H('x'), pub), 'another port is another origin');
  check(!originAllowed('https://evil.example', H('evil.example'), pub), 'with a public URL, a DNS name that is only the Host is refused (rebinding)');
  check(!originAllowed('https://people.aldine.example.org', H('aldine.example.org'), pub), 'a sibling subdomain is refused');
  check(originAllowed('http://192.168.1.5:8080', H('192.168.1.5:8080'), pub), 'an IP address that is the Host passes (it cannot be rebound)');
  check(originAllowed('http://localhost:5173', H('localhost:5173'), pub), 'localhost that is the Host passes');
  check(!originAllowed('http://localhost:5173', H('localhost:3000'), pub), 'localhost on another port is refused');
  check(originAllowed('http://aldine.lan:8080', H('aldine.lan:8080'), none), 'without a public URL, the Host is the origin');
  check(!originAllowed('https://aldine.lan', [undefined, 'aldine.lan'], none), 'X-Forwarded-Host counts for nothing without TRUST_PROXY');
  const proxied = originPolicy({ TRUST_PROXY: '1' });
  check(originAllowed('https://aldine.lan', [undefined, 'aldine.lan'], proxied), 'with TRUST_PROXY, the X-Forwarded-Host a proxy set');
  check(!originAllowed('https://aldine.lan', [undefined, 'aldine.lan'], originPolicy({ TRUST_PROXY: '0' })), 'TRUST_PROXY=0 is off');
  check(originAllowed('https://aldine.lan', H('aldine.lan:443'), none), 'Host with the https default port is the same host');
  check(originAllowed('http://aldine.lan', H('aldine.lan:80'), none), 'and with the http default port');
  check(!originAllowed('https://aldine.lan', H('aldine.lan:80'), none), 'but not the other scheme\'s default port');
  check(originAllowed('http://127.0.0.1', H('127.0.0.1:80'), pub), 'also for an IP address Host');
  check(!originAllowed('https://evil.example', H('aldine.lan:8080'), none), 'and anything else is refused');
  check(!originAllowed('null', H('aldine.lan'), none), 'Origin: null is refused');
  check(!originAllowed('chrome-extension://abc', H('abc'), none), 'non-web schemes are refused');
  const extra = originPolicy({ ALDINE_PUBLIC_URL: 'https://a.example', ALDINE_ALLOWED_ORIGINS: 'https://B.example:8443/ignored-path, bad' });
  check(originAllowed('https://b.example:8443', H('x'), extra), 'ALDINE_ALLOWED_ORIGINS adds an origin');
  check(!originAllowed('http://b.example:8443', H('x'), extra), 'with its scheme');
  eq(extra.warnings.length, 1, 'a bad entry is warned about');
  check(originConfigWarnings()[0].includes('"not a url"'), 'the boot warning names it');

  // ---- through the app ----
  const app = await buildApp();
  await app.ready();
  const reg = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'ada@example.org', password: 'password123', name: 'Ada' } });
  eq(reg.statusCode, 200, 'register (no Origin)');
  const cookie = [].concat(reg.headers['set-cookie']).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
  const post = (url, origin, extraHeaders = {}, payload = { name: 'P' }) => app.inject({ method: 'POST', url, headers: { cookie, host: 'aldine.example.org', ...(origin ? { origin } : {}), ...extraHeaders }, payload });

  let res = await post('/api/projects', 'https://evil.example');
  eq(res.statusCode, 403, `a cross-site POST is refused (${res.body})`);
  eq(res.json().code, 'cross-origin', 'with a code the client can tell apart');
  res = await post('/api/projects', 'https://aldine.example.org');
  eq(res.statusCode, 200, `a same-origin POST works (${res.body})`);
  const id = res.json().id;
  res = await post('/api/projects', undefined);
  eq(res.statusCode, 200, 'a POST without Origin works (curl, scripts)');
  res = await post('/api/projects', 'http://localhost:5173', { host: 'localhost:3000' });
  eq(res.statusCode, 200, 'an origin in ALDINE_ALLOWED_ORIGINS works');
  res = await app.inject({ method: 'PATCH', url: `/api/projects/${id}`, headers: { cookie, origin: 'https://evil.example' }, payload: { name: 'x' } });
  eq(res.statusCode, 403, 'PATCH is checked too');
  res = await app.inject({ method: 'DELETE', url: `/api/projects/${id}`, headers: { cookie, origin: 'https://evil.example' } });
  eq(res.statusCode, 403, 'DELETE is checked too');
  res = await app.inject({ method: 'GET', url: `/api/projects/${id}`, headers: { cookie, origin: 'https://evil.example' } });
  eq(res.statusCode, 200, 'GET is not checked');
  res = await post('/api/auth/logout', 'https://evil.example', {}, undefined);
  eq(res.statusCode, 403, 'a cross-site sign-out is refused');

  const { token } = await auth.createAccessToken(reg.json().user.id, 'agent', null, null);
  res = await app.inject({ method: 'POST', url: '/api/projects', headers: { authorization: `Bearer ${token}`, origin: 'https://claude.ai' }, payload: { name: 'T' } });
  eq(res.statusCode, 200, `a bearer token request passes whatever its Origin (${res.body})`);
  res = await app.inject({ method: 'POST', url: '/oauth/token', headers: { origin: 'https://inspector.example', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'grant_type=nope' });
  check(res.statusCode !== 403, `the OAuth token endpoint is reachable cross-origin (${res.statusCode})`);
  res = await app.inject({ method: 'POST', url: '/mcp', headers: { origin: 'https://inspector.example', 'content-type': 'application/json' }, payload: {} });
  eq(res.statusCode, 401, 'the MCP endpoint answers its own 401, not the origin refusal');

  // ---- the collab socket ----
  check(!upgradeAllowed({ host: 'aldine.example.org', origin: 'https://evil.example' }), 'a socket from another site is refused');
  check(upgradeAllowed({ host: 'aldine.example.org', origin: 'https://aldine.example.org' }), 'a socket from this origin passes');
  check(upgradeAllowed({ host: 'aldine.example.org' }), 'a socket without Origin (an agent) passes');

  // The upgrade handler in index.ts, on a real port: answered 403 before any WebSocket exists.
  const { WebSocketServer } = await import('ws');
  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true });
  let upgraded = 0;
  server.on('upgrade', (request, socket, head) => {
    if (!upgradeAllowed(request.headers)) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return; }
    wss.handleUpgrade(request, socket, head, (ws) => { upgraded++; ws.close(); });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const tryUpgrade = (origin) => new Promise((resolve) => {
    const req = http.request({ port, host: '127.0.0.1', path: '/collab', headers: { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', host: 'aldine.example.org', ...(origin ? { origin } : {}) } });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
    req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
    req.end();
  });
  eq(await tryUpgrade('https://evil.example'), 403, 'a foreign-origin upgrade gets 403');
  eq(await tryUpgrade('https://aldine.example.org'), 101, 'a same-origin upgrade switches protocols');
  eq(upgraded, 1, 'only that one became a WebSocket');
  server.close();
  await app.close();

  console.log('origin check: ALL PASSED');
} finally {
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
