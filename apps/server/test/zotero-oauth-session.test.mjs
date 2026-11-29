/**
 * "Connect to Zotero" with accounts on: the attempt is bound to the session
 * that started it.
 *  - signed out: the start answers 401
 *  - a callback carried into another account's session saves nothing
 *  - the session that started it gets the key, the other account none
 *  - a connect from Home returns to account settings
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';
import { createZoteroOAuthMock, OAUTH_CLIENT_KEY, OAUTH_CLIENT_SECRET } from '../../../e2e/tests/mock-zotero-oauth.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-zotero-oauth-session-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
// https: secure cookies, so the state cookie takes the __Host- prefix.
process.env.ALDINE_PUBLIC_URL = 'https://aldine.test';
process.env.WEB_DIST = path.join(tmp, 'dist');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SENTRY_DSN', 'ALDINE_SSO_ONLY', 'ALDINE_SIGNUP', 'ALDINE_BASE_PATH']) delete process.env[k];
fs.mkdirSync(path.join(tmp, 'dist'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'dist', 'index.html'), '<!doctype html><title>Aldine</title>\n');

const mock = createZoteroOAuthMock({ userID: 7, username: 'ada' });
let origin = '';
const zotero = http.createServer(async (req, res) => {
  if (await mock.handle(req, res, origin)) return;
  const key = req.headers['zotero-api-key'];
  res.writeHead(mock.accepts(key) ? 200 : 403, { 'content-type': 'application/json' });
  res.end(JSON.stringify(mock.accepts(key) ? { key, userID: 7, username: 'ada', access: mock.access } : { error: 'bad key' }));
});
await new Promise((r) => zotero.listen(0, '127.0.0.1', r));
origin = `http://127.0.0.1:${zotero.address().port}`;
Object.assign(process.env, { ZOTERO_API_BASE: origin, ZOTERO_OAUTH_BASE: origin, ZOTERO_OAUTH_CLIENT_KEY: OAUTH_CLIENT_KEY, ZOTERO_OAUTH_CLIENT_SECRET: OAUTH_CLIENT_SECRET });

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();

let ip = 0;
const inject = (method, url, cookie, payload) => app.inject({ method, url, remoteAddress: `10.9.0.${1 + (ip++ % 250)}`, headers: cookie ? { cookie } : {}, ...(payload ? { payload } : {}) });
const cookieValue = (res, name) => [res.headers['set-cookie'] ?? []].flat().find((s) => s.startsWith(`${name}=`))?.slice(name.length + 1).split(';')[0];

async function signUp(email) {
  const res = await inject('POST', '/api/auth/register', null, { email, password: 'password123', name: email.split('@')[0] });
  eq(res.statusCode, 200, `sign-up ${email} (${res.body})`);
  return { cookie: `aldine_session=${cookieValue(res, 'aldine_session')}`, id: res.json().user.id };
}
const adaAccount = await signUp('ada@example.org');
const ada = adaAccount.cookie;
const bob = (await signUp('bob@example.org')).cookie;

eq((await inject('POST', '/api/zotero/oauth/start', null, {})).statusCode, 401, 'signed out: no connect');

async function approve(session) {
  const start = await inject('POST', '/api/zotero/oauth/start', session, {});
  eq(start.statusCode, 200, `start answers (${start.body})`);
  const html = await (await fetch(start.json().url)).text();
  const href = /data-testid="mock-zotero-approve" href="([^"]+)"/.exec(html)[1].replace(/&amp;/g, '&');
  return { query: new URL(href).search, state: cookieValue(start, '__Host-aldine_zotero_oauth'), set: [start.headers['set-cookie']].flat().join('\n') };
}

let a = await approve(ada);
check(a.state && /__Host-aldine_zotero_oauth=[^;]+; HttpOnly; SameSite=Lax; Path=\/; Max-Age=600; Secure/.test(a.set), `a __Host- state cookie: Secure, Path=/ (${a.set})`);
let res = await inject('GET', `/api/zotero/oauth/callback${a.query}`, `${bob}; __Host-aldine_zotero_oauth=${a.state}`);
eq([res.statusCode, /another account/.test(res.json().error)], [400, true], 'a callback in another account\'s session is refused');
eq(mock.seen.exchanges, 0, 'and asks Zotero for no key');

a = await approve(ada);
res = await inject('GET', `/api/zotero/oauth/callback${a.query}`, `${ada}; __Host-aldine_zotero_oauth=${a.state}`);
eq([res.statusCode, res.headers.location], [302, '/?account=zotero&zotero=connected'], `the starting session gets the key, back in account settings (${res.body})`);
eq((await inject('GET', '/api/zotero/key', ada)).json().viaOAuth, true, 'saved for the account that started it');
eq((await inject('GET', '/api/zotero/key', bob)).json().saved, false, 'not for anyone else');
check(mock.seen.badSignatures === 0, 'every request was signed correctly');

// deleting the account deletes the key Aldine made for it at Zotero
const key = mock.lastKey();
const { removeAccount } = await import('../src/account.ts');
await removeAccount(await db().getUser(adaAccount.id), 'delete');
eq([mock.accepts(key), mock.seen.revoked], [false, 1], 'the account\'s OAuth key is revoked when the account goes');

await app.close();
zotero.close();
console.log('zotero-oauth-session: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
