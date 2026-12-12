/**
 * On a single-sign-on-only server (ALDINE_SSO_ONLY) an account keeps the one
 * address its provider gives it: further addresses would sign in with a
 * password and take reset links, neither of which exists there, and the Add
 * answer would say which addresses have accounts while registration, the
 * only other place allowed to say so, is off. The refusal is the same for
 * any address, taken or not.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-further-sso-'));
process.env.AUTH_ENABLED = '1';
process.env.ALDINE_SSO_ONLY = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SMTP_HOST', 'SES_FROM', 'ALDINE_PUBLIC_URL', 'ALDINE_RESET_ECHO', 'ALDINE_TEST_HOOKS', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_SIGNUP']) delete process.env[k];

const { initDb, closeDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

try {
  const ada = await auth.register('ada@example.org', '', 'Ada', 'oidc', 'oidc:ada');
  await auth.register('bob@example.org', '', 'Bob', 'oidc', 'oidc:bob');
  const cookie = `${auth.COOKIE}=${await auth.createSession(ada.id)}`;
  const addTo = (email) => app.inject({ method: 'POST', url: '/api/auth/emails', headers: { cookie }, payload: { email } });

  const taken = await addTo('bob@example.org');
  const free = await addTo('ada@elsewhere.example');
  eq([taken.statusCode, free.statusCode], [400, 400], 'adding is refused');
  eq(taken.json().error, auth.FURTHER_SSO_ONLY, 'with the reason');
  eq(free.json().error, taken.json().error, 'in the same words whether or not the address has an account');
  eq((await app.inject({ method: 'GET', url: '/api/auth/emails', headers: { cookie } })).json().addresses.length, 1, 'nothing was added');
  console.log('further-emails sso-only: all assertions passed');
} finally {
  await app.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
