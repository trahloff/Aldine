/**
 * Many SAML answers at once from many addresses: the limit for everybody
 * together (RL_SAML_TOTAL_BURST) holds before a message is parsed, and sign-in
 * works again as soon as the flood is over.
 *
 * Env must be set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';
import { b64, makeKey, responseXml } from './saml-idp.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-signon-flood-'));
for (const k of Object.keys(process.env)) if (/^(OIDC_|SAML_|LDAP_|RL_|DATABASE_URL|REDIS_URL|SMTP_|ALDINE_)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  AUTH_ENABLED: '1', ALDINE_PUBLIC_URL: 'https://aldine.test', SAML_ENTRYPOINT: 'https://idp.test/sso', SAML_CERT: makeKey('idp').cert, RL_SAML_TOTAL_BURST: '20',
  DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), WEB_DIST: path.join(tmp, 'dist'),
});
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();

let ip = 0, parsed = 0;
const warn = console.warn;
console.warn = (l) => { if (String(l).includes('SAML sign-in refused')) parsed++; };
const post = async (SAMLResponse, RelayState = 'a'.repeat(24)) => (await app.inject({
  method: 'POST', url: '/saml/callback', remoteAddress: `10.8.${ip >> 8}.${ip++ & 255}`,
  payload: new URLSearchParams({ SAMLResponse, RelayState }).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' },
})).statusCode;
const small = b64(responseXml('')), large = b64(responseXml(`<x>${'a'.repeat(200_000)}</x>`));

for (let i = 0; i < 30; i++) await post(small, 'x');
eq(parsed, 0, 'what cannot belong to a sign-in is refused unread');
eq(await post(small), 400, 'and has not used up the limit');
parsed = 0;
const codes = [];
for (let i = 0; i < 40; i++) codes.push(await post(large));
check(parsed >= 1 && parsed <= 6, `a large answer counts for more: ${parsed} of 40 were read`);
eq(codes.filter((c) => c === 429).length, 40 - parsed, 'the others were refused before they were parsed');
await new Promise((r) => setTimeout(r, 1_000));
eq(await post(small), 400, 'a second later answers are read again');
console.warn = warn;
await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('signon-flood: ok');
process.exit(0);
