/**
 * "Connect to Zotero" (OAuth 1.0a key exchange), auth off:
 *  - the HMAC-SHA1 signature matches a published OAuth 1.0a example
 *  - without ZOTERO_OAUTH_CLIENT_KEY/SECRET the start answers 404 and
 *    GET /api/zotero/key says oauth: false
 *  - start → Zotero's authorize page with read-only permissions → callback
 *    saves the key (oauth: true), returns to the project, never shows the key
 *  - a callback without the state cookie, with another token, a second time,
 *    or without a verifier (cancelled) saves nothing
 *  - DELETE ?revoke=1 deletes an OAuth key at Zotero; a pasted key never
 *  - /api/zotero/validate does not hand back the key Zotero's answer carries
 *
 * Against the signature-checking mock in apps/e2e/tests/mock-zotero-oauth.mjs.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';
import { createZoteroOAuthMock, OAUTH_CLIENT_KEY, OAUTH_CLIENT_SECRET, OAUTH_KEY } from '../../../e2e/tests/mock-zotero-oauth.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-zotero-oauth-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PUBLIC_URL', 'ALDINE_BASE_PATH', 'ZOTERO_OAUTH_CLIENT_KEY', 'ZOTERO_OAUTH_CLIENT_SECRET']) delete process.env[k];

const PASTED = 'pasted-key-1';
const mock = createZoteroOAuthMock({ userID: 7, username: 'ada' });
let origin = '';
const zotero = http.createServer(async (req, res) => {
  if (await mock.handle(req, res, origin)) return;
  const url = new URL(req.url, origin);
  const json = (v, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(v)); };
  const key = req.headers['zotero-api-key'];
  if (key !== PASTED && !mock.accepts(key)) return json({ error: 'bad key' }, 403);
  if (url.pathname === '/keys/current') return json({ key, userID: 7, username: 'ada', access: key === PASTED ? { user: { library: true } } : mock.access });
  if (url.pathname === '/users/7/groups') return json([{ id: 9, data: { name: 'Lab' } }]);
  if (url.pathname.endsWith('/collections')) return json([]);
  if (url.pathname.endsWith('/items/top')) {
    res.writeHead(200, { 'content-type': 'text/plain', 'Last-Modified-Version': '3', 'Total-Results': '1' });
    return res.end('@article{zot1, title={From Zotero}, journaltitle={Mind}, date={2001}}\n');
  }
  if (req.method === 'DELETE') return json({ error: 'a pasted key is not Aldine\'s to delete' }, 500);
  json({}, 404);
});
await new Promise((r) => zotero.listen(0, '127.0.0.1', r));
origin = `http://127.0.0.1:${zotero.address().port}`;
process.env.ZOTERO_API_BASE = origin;
process.env.ZOTERO_OAUTH_BASE = origin;

const { signature, percent } = await import('../src/zotero-oauth.ts');

// ---- the signature: the worked example of Twitter's OAuth 1.0a docs ----
eq(percent("Ladies + Gentlemen!*'()"), 'Ladies%20%2B%20Gentlemen%21%2A%27%28%29', 'RFC 3986 encoding');
eq(signature('POST', 'https://api.twitter.com/1.1/statuses/update.json', {
  include_entities: 'true',
  status: 'Hello Ladies + Gentlemen, a signed OAuth request!',
  oauth_consumer_key: 'xvz1evFS4wEEPTGEFPHBog',
  oauth_nonce: 'kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg',
  oauth_signature_method: 'HMAC-SHA1',
  oauth_timestamp: '1318622958',
  oauth_token: '370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb',
  oauth_version: '1.0',
}, 'kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw', 'LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE'), 'hCtSmYh+iHYCEqBWrE7C7hYmtUk=', 'the published signature');

const { default: Fastify } = await import('fastify');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();
const send = (method, url, payload, headers = {}) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
const stateOf = (res) => /aldine_zotero_oauth=([^;]*)/.exec(String(res.headers['set-cookie']))?.[1] ?? '';

// ---- not configured ----
eq((await send('GET', '/api/zotero/key')).json(), { saved: false, oauth: false }, 'no OAuth without the client');
eq((await send('POST', '/api/zotero/oauth/start', {})).statusCode, 404, 'start refuses without the client');

process.env.ZOTERO_OAUTH_CLIENT_KEY = OAUTH_CLIENT_KEY;
process.env.ZOTERO_OAUTH_CLIENT_SECRET = OAUTH_CLIENT_SECRET;
// The callback would otherwise come from the request's Host or X-Forwarded-Host.
eq((await send('GET', '/api/zotero/key')).json().oauth, false, 'the client without ALDINE_PUBLIC_URL offers no OAuth');
eq((await send('POST', '/api/zotero/oauth/start', {}, { 'x-forwarded-host': 'evil.example' })).statusCode, 404, 'and start refuses');
eq(mock.seen.requests, 0, 'Zotero was not asked for a request token');
process.env.ALDINE_PUBLIC_URL = 'http://aldine.test';
eq((await send('GET', '/api/zotero/key')).json().oauth, true, 'the client and the public URL make OAuth available');

const project = await store.createProject('Zotero OAuth');

/** Start a connect and approve it at the mock; the callback's query and the state cookie. */
async function approve(body = { projectId: project.id }, approveIt = true) {
  const start = await send('POST', '/api/zotero/oauth/start', body, { host: 'evil.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' });
  eq(start.statusCode, 200, `start answers (${start.body})`);
  const cookie = stateOf(start);
  check(cookie && !Buffer.from(cookie, 'base64url').toString().includes(OAUTH_CLIENT_SECRET), 'a state cookie, without the client secret');
  check(/HttpOnly/.test(start.headers['set-cookie']) && /SameSite=Lax/.test(start.headers['set-cookie']) && /Max-Age=600/.test(start.headers['set-cookie']), 'HttpOnly, SameSite=Lax, ten minutes');
  const page = await fetch(start.json().url);
  eq(page.status, 200, 'the authorize page opens');
  const html = await page.text();
  const href = /data-testid="mock-zotero-(approve|cancel)" href="([^"]+)"/g;
  const links = Object.fromEntries([...html.matchAll(href)].map((m) => [m[1], m[2].replace(/&amp;/g, '&')]));
  const back = new URL(approveIt ? links.approve : links.cancel);
  return { query: back.search, path: back.pathname, cookie, host: back.host };
}

let a = await approve();
eq(mock.seen.badSignatures, 0, 'Zotero accepted the request token signature');
eq(mock.seen.authorize.oauth_token !== undefined, true, 'the browser goes to authorize with the token');
eq([mock.seen.authorize.library_access, mock.seen.authorize.notes_access, mock.seen.authorize.write_access, mock.seen.authorize.all_groups],
  ['1', '0', '0', 'read'], 'read-only: the library and every group, no notes, no write');
eq(mock.seen.authorize.name, 'Aldine (aldine.test)', 'the key is named after the instance');
eq([a.host, a.path], ['aldine.test', '/api/zotero/oauth/callback'], 'Zotero returns to ALDINE_PUBLIC_URL, whatever Host the request named');

// without the cookie, or with another token: nothing saved
let res = await send('GET', `/api/zotero/oauth/callback${a.query}`);
eq(res.statusCode, 400, 'a callback without the state cookie is refused');
res = await send('GET', `/api/zotero/oauth/callback${a.query.replace(/oauth_token=[^&]+/, 'oauth_token=forged')}`, undefined, { cookie: `aldine_zotero_oauth=${a.cookie}` });
eq(res.statusCode, 400, 'a callback for another token is refused');
eq((await send('GET', '/api/zotero/key')).json().saved, false, 'neither saved a key');
eq(mock.seen.exchanges, 0, 'nor asked Zotero for one');

// a browser navigation gets a page with a way back to the project
a = await approve();
res = await send('GET', `/api/zotero/oauth/callback${a.query.replace(/oauth_token=[^&]+/, 'oauth_token=forged')}`, undefined, { cookie: `aldine_zotero_oauth=${a.cookie}`, accept: 'text/html' });
check(res.body.includes('Zotero not connected') && res.body.includes(`/p/${project.id}"`), 'the refusal page leads back to the project');

// cancelled at Zotero
a = await approve(undefined, false);
res = await send('GET', `/api/zotero/oauth/callback${a.query}`, undefined, { cookie: `aldine_zotero_oauth=${a.cookie}` });
eq([res.statusCode, /did not approve/.test(res.json().error)], [400, true], 'a cancelled connect says so');
eq((await send('GET', '/api/zotero/key')).json().saved, false, 'and saves nothing');

// approved
a = await approve();
res = await send('GET', `/api/zotero/oauth/callback${a.query}`, undefined, { cookie: `aldine_zotero_oauth=${a.cookie}` });
eq([res.statusCode, res.headers.location], [302, `/p/${project.id}?zotero=connected`], `back to the project (${res.body})`);
check(/aldine_zotero_oauth=;/.test(String(res.headers['set-cookie'])) && /Max-Age=0/.test(String(res.headers['set-cookie'])), 'the state cookie is cleared');
check(!String(res.headers.location).includes(OAUTH_KEY), 'the key is not in the redirect');
eq(mock.seen.badSignatures, 0, 'Zotero accepted the access token signature');
res = await send('GET', '/api/zotero/key?linked=1');
eq(res.json(), { saved: true, userID: 7, username: 'ada', oauth: true, viaOAuth: true, linkedProjects: 0 }, 'the key is the account\'s, made through OAuth');
check(!res.body.includes(OAUTH_KEY), 'and never sent back');
res = await send('GET', `/api/zotero/oauth/callback${a.query}`, undefined, { cookie: `aldine_zotero_oauth=${a.cookie}` });
// The browser lost the cookie with the first callback; a copy of it still
// fails, since Zotero takes each request token once.
eq([res.statusCode, mock.seen.exchanges], [502, 1], 'a replayed callback with a copied cookie gets no second key');

res = await send('POST', '/api/zotero/validate', {});
eq([res.statusCode, res.json().groupAccess, res.json().username], [200, true, 'ada'], 'the OAuth key reads the groups');
check(!res.body.includes(OAUTH_KEY), 'validate does not hand back the key from Zotero\'s answer');

// a link on that key, then Disconnect and revoke
res = await send('POST', `/api/projects/${project.id}/zotero/link`, { libraryPrefix: 'users/7' });
eq(res.statusCode, 200, `linked on the OAuth key (${res.body.slice(0, 160)})`);
eq((await send('GET', '/api/zotero/key?linked=1')).json().linkedProjects, 1, 'a linked project syncing on the key is counted');
res = await send('DELETE', '/api/zotero/key?revoke=1');
eq(res.json(), { ok: true, revoked: true }, 'revoked at Zotero');
eq([mock.seen.revoked, mock.accepts(OAUTH_KEY)], [1, false], 'Zotero no longer knows the key');
eq((await send('GET', '/api/zotero/key')).json().saved, false, 'and Aldine forgot it');

// started outside a project: Home without accounts
a = await approve({});
res = await send('GET', `/api/zotero/oauth/callback${a.query}`, undefined, { cookie: `aldine_zotero_oauth=${a.cookie}` });
eq(res.headers.location, '/', 'a connect from elsewhere returns to Home');

/** Connect once more; the key Zotero handed out. */
async function reconnect() {
  const b = await approve({});
  const r = await send('GET', `/api/zotero/oauth/callback${b.query}`, undefined, { cookie: `aldine_zotero_oauth=${b.cookie}` });
  eq(r.statusCode, 302, `reconnected (${r.body})`);
  return mock.lastKey();
}
// connecting again: the OAuth key it replaces goes at Zotero, unless a project syncs on it
const unused = mock.lastKey();
const second = await reconnect();
eq([mock.accepts(unused), mock.accepts(second), mock.seen.revoked], [false, true, 2], 'the replaced key, used by no project, is revoked');
res = await send('POST', `/api/projects/${project.id}/zotero/link`, { libraryPrefix: 'users/7' });
eq(res.statusCode, 200, 'the project links on the new key');
const third = await reconnect();
eq([mock.accepts(second), mock.accepts(third), mock.seen.revoked], [true, true, 2], 'a replaced key a project syncs on is kept');
// pasting over an OAuth key retires it the same way
res = await send('PUT', '/api/zotero/key', { apiKey: PASTED });
eq([res.statusCode, mock.accepts(third), mock.seen.revoked], [200, false, 3], 'a pasted key replaces the unused OAuth key, which is revoked');
await send('DELETE', '/api/zotero/key');

// a pasted key is never revoked
res = await send('PUT', '/api/zotero/key', { apiKey: PASTED });
eq([res.statusCode, res.json().groupAccess], [200, false], 'a pasted key without group access says so');
res = await send('DELETE', '/api/zotero/key?revoke=1');
eq(res.json(), { ok: true }, 'a pasted key is forgotten, not revoked');

await app.close();
zotero.close();
console.log('zotero-oauth: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
