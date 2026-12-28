/**
 * A first directory (LDAP) sign-in where an administrator approves accounts:
 * no session, a note for the administrators, and a sign-in after approval.
 *
 * Env must be set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from './assert.mjs';
import { ldapStub } from './ldap-stub.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-signon-approval-'));
for (const k of Object.keys(process.env)) if (/^(OIDC_|SAML_|LDAP_|DATABASE_URL|REDIS_URL|SMTP_|ALDINE_)/.test(k)) delete process.env[k];
const directory = await ldapStub({ entries: [{ dn: 'uid=new,dc=example,dc=org', password: 'new-pass', attrs: { uid: 'new', mail: 'new@example.org', entryUUID: 'u-new' } }] }).listen();
Object.assign(process.env, {
  AUTH_ENABLED: '1', ALDINE_SIGNUP: 'approval', ALDINE_SSO_ONLY: '1', LDAP_URL: `ldap://127.0.0.1:${directory.port}`, LDAP_SEARCH_BASE: 'dc=example,dc=org',
  DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), WEB_DIST: path.join(tmp, 'dist'),
});
const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();
const post = (url, payload) => app.inject({ method: 'POST', url, payload });
const signIn = () => post('/api/auth/ldap', { username: 'new', password: 'new-pass' });

const res = await signIn();
eq([res.statusCode, res.json().code, res.headers['set-cookie']?.toString().includes('aldine_session') ?? false], [403, 'awaiting-approval', false], 'a new person waits, also without Aldine passwords');
eq((await post('/api/auth/signup-note', { token: res.json().noteToken, note: 'A thesis' })).json(), { ok: true }, 'and may say what for');
const user = await db().findUserByEmail('new@example.org');
eq(JSON.stringify(user).includes('A thesis'), true, 'the administrators read it');
await db().setDisabled(user.id, null);
eq((await signIn()).statusCode, 200, 'approved');
eq((await post('/api/auth/login', { email: 'new@example.org', password: 'new-pass' })).statusCode === 200, false, 'the directory\'s password is no Aldine password');
await app.close();
await directory.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('signon-approval: ok');
process.exit(0);
