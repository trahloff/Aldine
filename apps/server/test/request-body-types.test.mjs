/**
 * The /api routes take JSON bodies only, so a plain HTML <form> (text/plain,
 * multipart/form-data, application/x-www-form-urlencoded) from another site
 * reaches none of them with a body: such requests are refused with 415
 * before the route runs. The ZIP import keeps multipart (the web client's
 * upload) and the sign-up note keeps its form; a request without a body type
 * still passes. Accounts on, the real route table through Fastify inject.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';
import { buildZip } from './zip.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-body-types-')));
process.env.AUTH_ENABLED = '1';
process.env.RL_REGISTER_BURST = '200';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PUBLIC_URL', 'ALDINE_BASE_PATH', 'ALDINE_SIGNUP']) delete process.env[k];

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const { refusedBodyType } = await import('../src/requestguard.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const BOUNDARY = '----aldineBodyTypes';
const multipart = (fields) => Buffer.concat([
  ...Object.entries(fields).map(([k, v]) => Buffer.isBuffer(v)
    ? Buffer.concat([Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${k}"; filename="p.zip"\r\nContent-Type: application/zip\r\n\r\n`), v, Buffer.from('\r\n')])
    : Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)),
  Buffer.from(`--${BOUNDARY}--\r\n`),
]);
const MP = { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` };

try {
  // The rule itself.
  check(!refusedBodyType('POST', '/api/tokens', 'application/json; charset=utf-8'), 'JSON passes');
  check(!refusedBodyType('POST', '/api/tokens', undefined), 'no body type passes');
  check(!refusedBodyType('GET', '/api/tokens', 'text/plain'), 'safe methods are not checked');
  check(refusedBodyType('POST', '/api/tokens', 'text/plain'), 'text/plain is refused');
  check(refusedBodyType('POST', '/api/tokens', 'multipart/form-data; boundary=x'), 'multipart is refused off the import route');
  check(refusedBodyType('PATCH', '/api/projects/:id', 'application/x-www-form-urlencoded'), 'a form body is refused');
  check(!refusedBodyType('POST', '/api/projects/import', 'multipart/form-data; boundary=x'), 'the import route takes multipart');
  check(refusedBodyType('POST', '/api/projects/import', 'text/plain'), 'but not text/plain');
  check(!refusedBodyType('POST', '/api/auth/signup-note', 'application/x-www-form-urlencoded'), 'the sign-up note takes its form');
  check(!refusedBodyType('POST', '/api/projects/:id/compile/publish', 'application/x-aldine-bundle'), 'a browser typeset publishes its bundle');
  check(refusedBodyType('POST', '/api/projects/:id/compile/publish', 'multipart/form-data; boundary=x'), 'but not as a form');
  check(refusedBodyType('POST', '/api/tokens', 'application/x-aldine-bundle'), 'and nowhere else');
  check(!refusedBodyType('POST', '/oauth/token', 'application/x-www-form-urlencoded'), 'the OAuth protocol endpoints are not /api routes');

  const reg = await app.inject({ method: 'POST', url: '/api/auth/register', payload: { email: 'ada@example.org', password: 'password123', name: 'Ada' } });
  eq(reg.statusCode, 200, 'register');
  const cookie = [].concat(reg.headers['set-cookie']).map((c) => c.split(';')[0]).find((c) => c.startsWith(`${auth.COOKIE}=`));
  const userId = reg.json().user.id;
  const tokens = async () => (await auth.listAccessTokens(userId)).length;

  // A multipart or text/plain POST to the token route mints nothing.
  let res = await app.inject({ method: 'POST', url: '/api/tokens', headers: { cookie, ...MP }, payload: multipart({ name: 'from a form' }) });
  eq(res.statusCode, 415, `multipart to /api/tokens is refused (${res.body})`);
  res = await app.inject({ method: 'POST', url: '/api/tokens', headers: { cookie, 'content-type': 'text/plain' }, payload: '{"name":"from a form"}' });
  eq(res.statusCode, 415, 'text/plain to /api/tokens is refused');
  res = await app.inject({ method: 'POST', url: '/api/projects', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, payload: 'name=x' });
  eq(res.statusCode, 415, 'a form body to /api/projects is refused');
  eq(await tokens(), 0, 'no token was minted');
  eq((await store.listProjects()).length, 0, 'no project was created');

  // JSON still works, and a request without a body type.
  res = await app.inject({ method: 'POST', url: '/api/tokens', headers: { cookie }, payload: { name: 'json' } });
  eq(res.statusCode, 200, `JSON to /api/tokens works (${res.body})`);
  eq(await tokens(), 1, 'and mints the token');

  // The ZIP import still takes multipart.
  const zip = buildZip({ 'main.tex': '\\documentclass{article}\\begin{document}Hi\\end{document}\n' });
  res = await app.inject({ method: 'POST', url: '/api/projects/import', headers: { cookie, ...MP }, payload: multipart({ name: 'Imported', zip }) });
  eq(res.statusCode, 200, `multipart import works (${res.body.slice(0, 200)})`);
  eq(res.json().name, 'Imported', 'and names the project');

  res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
  eq(res.statusCode, 200, 'a POST without a body passes');

  console.log('request body types: ALL PASSED');
} finally {
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
