/**
 * With accounts on, "Connect with <host>" stores the token for the account
 * that started it and no other: the state cookie is bound to the session
 * that started the connect. A callback without a session, in another
 * session, or with a cookie that lacks the binding stores nothing.
 *
 * GitLab OAuth against a loopback stub. Env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { check, eq } from './assert.mjs';

const stub = http.createServer((req, res) => {
  const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.method === 'POST' && req.url === '/oauth/token') return json(200, { access_token: 'gl-oauth-token' });
  if (req.method === 'GET' && req.url === '/api/v4/user') return json(200, { username: 'attacker', name: 'Attacker' });
  json(404, { message: 'Not Found' });
});
await new Promise((r) => stub.listen(0, '127.0.0.1', r));
const GITLAB = `http://127.0.0.1:${stub.address().port}`;

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-remote-oauth-session-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.GITLAB_URL = GITLAB;
process.env.GITLAB_API_BASE = `${GITLAB}/api/v4`;
process.env.GITLAB_CLIENT_ID = 'gl-client';
process.env.GITLAB_CLIENT_SECRET = 'gl-secret';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PUBLIC_URL', 'ALDINE_BASE_PATH', 'REMOTE_PROVIDERS', 'ALDINE_SIGNUP']) delete process.env[k];

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const remotes = await import('../src/remotes.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

const cookieOf = (res) => [].concat(res.headers['set-cookie'] || []).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
async function signUp(email) {
  const res = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email, password: 'password123', name: email } });
  eq(res.statusCode, 200, `register ${email}`);
  return { cookie: cookieOf(res), id: res.json().user.id };
}
async function start(cookie) {
  const r = await app.inject({ method: 'GET', url: '/api/remotes/gitlab/oauth', headers: { cookie } });
  eq(r.statusCode, 302, 'the connect starts');
  return { value: /aldine_remote_state=([^;]*)/.exec(String(r.headers['set-cookie']))?.[1] ?? '', state: new URL(r.headers.location).searchParams.get('state') };
}
const callback = (s, cookie, value = s.value) => app.inject({ method: 'GET', url: `/api/remotes/gitlab/oauth/callback?code=c0de&state=${s.state}`, headers: { cookie: [cookie, `aldine_remote_state=${value}`].filter(Boolean).join('; ') } });
const connected = async (userId) => !!(await remotes.getConnection(userId, 'gitlab'));

try {
  const victim = await signUp('victim@example.org');
  const attacker = await signUp('attacker@example.org');

  eq((await app.inject({ method: 'GET', url: '/api/remotes/gitlab/oauth' })).statusCode, 401, 'a connect starts signed in only');

  // The attacker's own connect, finished in the victim's browser (a state cookie planted for the parent domain).
  const planted = await start(attacker.cookie);
  let r = await callback(planted, victim.cookie);
  eq(r.statusCode, 400, `a callback in another session is refused (${r.body})`);
  check(!(await connected(victim.id)), "the attacker's account is not attached to the victim");

  r = await callback(planted, null);
  eq(r.statusCode, 401, 'a callback without a session is refused');
  check(!(await connected('local')), 'and nothing is stored for the shared no-account slot');

  const own = await start(victim.cookie);
  const [provider, state] = own.value.split('.');
  r = await callback(own, victim.cookie, `${provider}.${state}`);
  eq(r.statusCode, 400, 'a cookie without the binding is refused');
  r = await callback(own, victim.cookie, `${provider}.${state}.open`);
  eq(r.statusCode, 400, 'and so is the accounts-off binding');

  r = await callback(own, victim.cookie);
  eq(r.statusCode, 302, `the callback in the session that started it connects (${r.body})`);
  check(await connected(victim.id), 'the token is stored for that account');
  check(!(await connected(attacker.id)), 'and for no other');

  console.log('remote-oauth-session: ALL PASSED');
} finally {
  await app.close();
  await closeDb();
  stub.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
