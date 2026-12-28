/**
 * What ends when someone leaves (deploy/README.md, "When someone leaves"):
 *  - ALDINE_SESSION_MAX_DAYS and ALDINE_SESSION_IDLE_DAYS bound a sign-in,
 *    the first also for sessions stored before it was lowered
 *  - ALDINE_TOKENS_NEED_SIGNIN_DAYS refuses access tokens and assistants of
 *    somebody who has not signed in, REST, MCP and refresh alike, until they
 *    do; switching it on stops nobody's scripts that day
 *  - an administrator signs a person out everywhere without locking them
 *  - without the settings nothing changes
 *
 * Accounts on, a throwaway datastore, a moved clock, the real routes.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-leavers-'));
process.env.AUTH_ENABLED = '1';
process.env.ALDINE_ADMIN_EMAILS = 'root@example.org,second@example.org';
for (const k of ['RL_REGISTER_BURST', 'RL_LOGIN_BURST', 'RL_ADMIN_BURST']) process.env[k] = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
const OURS = ['ALDINE_SESSION_MAX_DAYS', 'ALDINE_SESSION_IDLE_DAYS', 'ALDINE_TOKENS_NEED_SIGNIN_DAYS'];
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_DATASTORE', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_SSO_ONLY', 'ALDINE_SIGNUP', 'ALDINE_BASE_PATH', ...OURS]) delete process.env[k];
const set = (over) => { for (const k of OURS) delete process.env[k]; Object.assign(process.env, over); };

const start = Date.now();
let offset = 0;
Date.now = () => start + offset;
const DAY = 864e5;
const later = (days) => { offset += days * DAY; };

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { sessionLimits, sessionConfigWarnings, tokensNeedSignInMs, renewal } = await import('../src/sessions.ts');
const { refreshTokens } = await import('../src/oauth/token.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

// ---- the settings ----
const L = (max, idle) => { const l = sessionLimits({ ALDINE_SESSION_MAX_DAYS: max, ALDINE_SESSION_IDLE_DAYS: idle }); return [l.max / DAY, l.idle / DAY]; };
eq([L(undefined, undefined), L('', ''), L('7', ''), L('0.5', '30'), L('365', '60'), L('-1', 'x'), L('0', '0')], [[90, 30], [90, 30], [7, 7], [0.5, 0.5], [365, 60], [90, 30], [90, 30]], 'days, fractions too; the idle time never outlasts the maximum; nonsense is the default');
eq([tokensNeedSignInMs({}), tokensNeedSignInMs({ ALDINE_TOKENS_NEED_SIGNIN_DAYS: '0' }), tokensNeedSignInMs({ ALDINE_TOKENS_NEED_SIGNIN_DAYS: '30' }) / DAY], [0, 0, 30], 'tokens depend on nothing unless it is set');
eq([sessionConfigWarnings({}).length, sessionConfigWarnings({ ALDINE_SESSION_MAX_DAYS: '', ALDINE_TOKENS_NEED_SIGNIN_DAYS: '0' }).length, sessionConfigWarnings({ ALDINE_SESSION_MAX_DAYS: '7 days', ALDINE_SESSION_IDLE_DAYS: '0', ALDINE_TOKENS_NEED_SIGNIN_DAYS: '-3' }).length], [0, 0, 3], 'and nonsense is said at start');

const call = (method, url, headers = {}, payload) => app.inject({ method, url, headers, ...(payload !== undefined ? { payload } : {}) });
const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).find((c) => c.startsWith(`${auth.COOKIE}=`));
const signIn = async (email) => { const r = await call('POST', '/api/auth/login', {}, { email, password: 'password123' }); eq(r.statusCode, 200, `${email} signs in (${r.body})`); return { cookie: cookieOf(r).split(';')[0] }; };
const signUp = async (email) => { const r = await call('POST', '/api/auth/register', {}, { email, password: 'password123', name: email.split('@')[0] }); await db().setEmailPending(r.json().user.id, null); return { id: r.json().user.id, email, cookie: cookieOf(r).split(';')[0] }; };
const alive = async (who) => !!(await call('GET', '/api/auth/me', { cookie: who.cookie })).json().user;
const bearer = async (token) => (await call('GET', '/api/projects', { authorization: `Bearer ${token}` })).statusCode;

try {
  const [root, second, ada] = [await signUp('root@example.org'), await signUp('second@example.org'), await signUp('ada@example.org')];

  // ---- the maximum age ----
  later(8);
  check(await alive(ada), 'without the setting a session of eight days works');
  set({ ALDINE_SESSION_MAX_DAYS: '7' });
  check(!(await alive(ada)), 'with a maximum of seven it is over, although it was stored for thirty');
  const again = await signIn('ada@example.org');
  check(await alive(again), 'the person signs in again');
  for (let i = 0; i < 6; i++) { later(1.1); check(await alive(again), `and works on day ${i + 1}`); }
  later(0.5);
  check(!(await alive(again)), 'until the seven days are over, used or not');
  set({ ALDINE_SESSION_MAX_DAYS: '0.5' });
  const short = await call('POST', '/api/auth/login', {}, { email: 'ada@example.org', password: 'password123' });
  check(/Max-Age=43200\b/.test(cookieOf(short)), 'the cookie ends with the session');
  set({ ALDINE_SESSION_IDLE_DAYS: '1' });
  const now = Date.now();
  eq([renewal({ userId: 'x', createdAt: now - DAY, exp: now + 0.95 * DAY }, now), renewal({ userId: 'x', createdAt: now - DAY, exp: now + 0.5 * DAY }, now)], [null, now + DAY], 'a short idle time is renewed often enough to reach');
  const idle = await signIn('ada@example.org');
  later(1.1);
  check(!(await alive(idle)), 'unused for longer than the idle time, a session is over');

  // ---- tokens and assistants ----
  set({});
  const eve = await signUp('eve@example.org');
  const { token } = await auth.createAccessToken(eve.id, 'script', null, null);
  const assistant = async () => {
    const access = await auth.createAccessToken(eve.id, 'Claude', null, new Date(Date.now() + DAY).toISOString(), { clientName: 'Claude', family: 'fam' });
    const secret = `aldr_${Math.random().toString(36).slice(2).padEnd(43, 'x')}`;
    await db().createRefresh({ id: `r${Math.random().toString(36).slice(2)}`, hash: auth.secretDigest(secret), tokenId: access.record.id, userId: eve.id, clientId: 'c', family: `fam${Math.random()}`, projectIds: null, clientName: 'Claude', expiresAt: new Date(Date.now() + 300 * DAY).toISOString(), usedAt: null, revokedAt: null });
    return secret;
  };
  const refresh = (secret) => refreshTokens('https://aldine.example', { refresh_token: secret, client_id: 'c' }).then(() => 'ok', (e) => e.code ?? e.error ?? 'refused');
  later(200);
  eq(await bearer(token), 200, 'without the setting a token works however long ago its person signed in');
  eq(await auth.lastSignIn(eve.id), null, 'and no date is kept');

  set({ ALDINE_TOKENS_NEED_SIGNIN_DAYS: '30' });
  eq(await bearer(token), 200, 'switched on, it still works that day');
  check(!!(await auth.lastSignIn(eve.id)), 'and the account starts to count');
  later(29);
  eq(await bearer(token), 200, 'on day 29 too');
  const connected = await assistant();
  later(2);
  eq(await bearer(token), 401, 'on day 31 it is refused');
  check((await refresh(connected)) !== 'ok', 'and an assistant gets no new token');
  eq((await db().listTokensForUser(eve.id)).filter((t) => t.revokedAt).length, 0, 'nothing was revoked');
  await signIn('eve@example.org');
  eq([await bearer(token), await refresh(connected)], [200, 'ok'], 'after the next sign-in both work again');
  later(20);
  await signIn('eve@example.org');
  later(20);
  eq(await bearer(token), 200, 'each sign-in counts anew');
  later(40);
  eq(await bearer(token), 401, 'a token\'s own use is no sign-in');
  const off = process.env.ALDINE_TOKENS_NEED_SIGNIN_DAYS;
  set({});
  eq(await bearer(token), 200, 'switched off, tokens depend on nothing again');
  check(off === '30', 'setup');

  // ---- signing someone out ----
  const admin = await signIn('root@example.org');
  const act = (id, body, who = admin) => call('POST', `/api/admin/users/${id}/sign-out`, { cookie: who.cookie }, body);
  const [one, two] = [await signIn('eve@example.org'), await signIn('eve@example.org')];
  eq((await act(eve.id, {}, one)).statusCode, 403, 'only an administrator may');
  const lines = [];
  const log = console.log; console.log = (...a) => lines.push(a.join(' '));
  eq((await act(eve.id, {})).statusCode, 200, 'an administrator signs Eve out');
  console.log = log;
  eq([await alive(one), await alive(two)], [false, false], 'on every device');
  check(lines.some((l) => l.includes(`signed out eve@example.org [${eve.id}] (every session)`)), `the log says so (${lines.join('|')})`);
  eq(await bearer(token), 200, 'her tokens stay unless asked for');
  const three = await signIn('eve@example.org');
  check(await alive(three), 'she is not locked out');
  const fresh = await assistant();
  eq((await act(eve.id, { revokeAgentAccess: true })).statusCode, 200, 'with her tokens');
  eq([await alive(three), await bearer(token), (await refresh(fresh)) === 'ok'], [false, 401, false], 'sessions, tokens and assistants end');
  await signIn('eve@example.org');
  eq(await bearer(token), 401, 'and a sign-in does not bring them back');
  eq((await act(root.id, {})).statusCode, 403, 'not oneself');
  const other = await signIn('second@example.org');
  eq([(await act(second.id, {})).statusCode, await alive(other)], [200, false], 'another administrator, yes');
  eq((await act('nobody', {})).statusCode, 404, 'an unknown account is not found');

  // ---- the date goes with the account and into its export ----
  set({ ALDINE_TOKENS_NEED_SIGNIN_DAYS: '30' });
  const fay = await signUp('fay@example.org');
  check(!!(await auth.lastSignIn(fay.id)), 'a sign-up counts as a sign-in');
  await auth.deleteAccount(fay.id);
  eq(await auth.lastSignIn(fay.id), null, 'a deleted account leaves none');
  console.log('leavers: ALL PASSED');
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
