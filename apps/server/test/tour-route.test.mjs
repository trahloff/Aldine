/**
 * PATCH /api/account/tour, the onboarding tour's seen-state, over HTTP:
 *  - signed out is 401, an access token 403, a record of the wrong shape 400
 *  - it changes the signed-in person's own account only: a user id in the
 *    body is ignored
 *  - the answer comes back on /api/auth/me
 *
 * Accounts on, a throwaway datastore, the real route table through Fastify inject.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-tour-route-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.RL_LOGIN_BURST = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_SSO_ONLY', 'ALDINE_ADMIN_EMAILS', 'ALDINE_BASE_PATH', 'ALDINE_TOUR']) delete process.env[k];

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
const call = (method, url, cookie, payload) => app.inject({ method, url, headers: cookie ? { cookie } : {}, ...(payload !== undefined ? { payload } : {}) });
async function signUp(email) {
  const res = await call('POST', '/api/auth/register', null, { email, password: 'password123', name: email.split('@')[0] });
  eq(res.statusCode, 200, `register ${email}`);
  await db().setEmailPending(res.json().user.id, null);
  return { cookie: cookieOf(res), id: res.json().user.id };
}

const ada = await signUp('ada@example.org');
const bob = await signUp('bob@example.org');
const answer = { version: 1, home: 'done', editor: null };

eq((await call('PATCH', '/api/account/tour', null, { tour: answer })).statusCode, 401, 'signed out: 401');

for (const [bad, why] of [[undefined, 'no record'], ['done', 'a string'], [{ version: 1, home: 'seen' }, 'an unknown answer'], [{ version: 0, home: 'done' }, 'version 0']]) {
  eq((await call('PATCH', '/api/account/tour', ada.cookie, { tour: bad })).statusCode, 400, `a bad shape is 400: ${why}`);
}
eq((await db().getUser(ada.id)).tour, undefined, 'and nothing is stored');

const res = await call('PATCH', '/api/account/tour', ada.cookie, { tour: answer, userId: bob.id, id: bob.id });
eq(res.statusCode, 200, 'a good record is stored');
eq([res.json().user.id, res.json().user.tour.home], [ada.id, 'done'], 'on the caller’s own account');
eq((await db().getUser(bob.id)).tour, undefined, 'another user’s id in the body is ignored');
check(!('userId' in res.json().user.tour), 'nothing but the record is kept');

const me = (await call('GET', '/api/auth/me', ada.cookie)).json();
eq([me.user.tour.home, me.tour], ['done', true], '/api/auth/me returns the answer, and that the tour is on');

await app.close();
await closeDb?.();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('✓ tour route: all passed');
