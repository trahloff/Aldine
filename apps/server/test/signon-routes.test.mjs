/**
 * Sign-in with SAML and with a directory (LDAP) through buildApp() under a
 * URL prefix: the browser binding of a SAML answer, the metadata, sign-out,
 * the directory's failure counters, and the account rules both share with
 * OpenID Connect: who gets an account that has the same address, disabled
 * people, accounts the Overleaf importer made, administrators by group.
 *
 * Env must be set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { check, eq } from './assert.mjs';
import { ldapStub } from './ldap-stub.mjs';
import { answer, b64, makeKey, metadataXml } from './saml-idp.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-signon-routes-'));
for (const k of Object.keys(process.env)) if (/^(OIDC_|SAML_|LDAP_|GOOGLE_OAUTH_|GITHUB_LOGIN_|ORCID_|DATABASE_URL|REDIS_URL|SENTRY_DSN|ALDINE_)/.test(k)) delete process.env[k];
const base = 'dc=example,dc=org';
const person = (uid, extra = {}) => ({ dn: `uid=${uid},ou=people,${base}`, password: `${uid}-pass`, attrs: { uid, mail: `${uid}@example.org`, displayName: `${uid} P.`, entryUUID: `u-${uid}`, ...extra } });
const directory = await ldapStub({ entries: [person('ada'), person('bob'), person('root', { memberOf: `cn=admins,ou=groups,${base}` }), person('moved'), person('conn'), person('taken'), person('lock')] }).listen();
const idpKey = makeKey('idp'), spKey = makeKey('sp');
const meta = path.join(tmp, 'idp.xml');
fs.writeFileSync(meta, metadataXml([idpKey]));
for (const [f, v] of [['sp.key', spKey.key], ['sp.crt', spKey.certPem]]) fs.writeFileSync(path.join(tmp, f), v);
Object.assign(process.env, {
  AUTH_ENABLED: '1', ALDINE_BASE_PATH: '/x', ALDINE_PUBLIC_URL: 'https://aldine.test', ALDINE_ADMIN_EMAILS: 'boss@example.org', RL_LOGIN_BURST: '1000',
  DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), WEB_DIST: path.join(tmp, 'dist'),
  LDAP_URL: `ldap://127.0.0.1:${directory.port}`, LDAP_SEARCH_BASE: base, LDAP_LABEL: 'Example University', LDAP_PLACEHOLDER: 'University login', LDAP_ADMIN_GROUPS: `cn=admins,ou=groups,${base}`,
  SAML_IDP_METADATA: meta, SAML_IDENTITY_SERVICE_NAME: 'Log in with Shibboleth', SAML_LOGOUT: 'idp', SAML_ADMIN_GROUPS: 'it',
  SAML_PRIVATE_CERT: path.join(tmp, 'sp.key'), SAML_SIGNING_CERT: path.join(tmp, 'sp.crt'), SAML_DECRYPTION_PVK: path.join(tmp, 'sp.key'), SAML_DECRYPTION_CERT: path.join(tmp, 'sp.crt'),
});
fs.mkdirSync(path.join(tmp, 'dist'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'dist', 'index.html'), '<!doctype html><title>Aldine</title>\n');

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { samlSubject, samlConfigWarnings } = await import('../src/saml.ts');
const { buildApp } = await import('../src/app.ts');
const app = await buildApp();
eq(samlConfigWarnings(), [], 'the SAML settings give no warning');

const ACS = 'https://aldine.test/x/saml/callback', ENTITY = 'https://aldine.test/x/saml/meta';
let ip = 0;
const send = (method, url, { cookie, payload, headers } = {}) => app.inject({ method, url, payload, remoteAddress: `10.9.0.${1 + (ip++ % 250)}`, headers: { ...(cookie ? { cookie } : {}), ...headers } });
const get = (url, cookie) => send('GET', url, { cookie });
const cookiesOf = (res) => [res.headers['set-cookie'] ?? []].flat();
const cookieValue = (res, name) => cookiesOf(res).find((s) => s.startsWith(`${name}=`))?.slice(name.length + 1).split(';')[0];
const me = async (sid) => (await get('/x/api/auth/me', `aldine_session=${sid}`)).json();
const session = (res) => cookieValue(res, 'aldine_session');
const quiet = async (fn) => { const w = console.warn, l = console.log, lines = []; console.warn = console.log = (...a) => lines.push(a.join(' ')); try { return [await fn(), lines.join('\n')]; } finally { console.warn = w; console.log = l; } };

// ---- /me lists both; LDAP with its form ----
eq((await get('/x/api/auth/me')).json().providers, [{ id: 'saml', label: 'Shibboleth' }, { id: 'ldap', label: 'Example University', form: { placeholder: 'University login' } }], 'providers');

// ---------- SAML ----------
const start = async (cookie) => {
  const res = await get('/x/api/auth/oauth/saml', cookie);
  eq(res.statusCode, 302, `start redirects (${res.body})`);
  const to = new URL(res.headers.location);
  const xml = zlib.inflateRawSync(Buffer.from(to.searchParams.get('SAMLRequest'), 'base64')).toString();
  return { to, xml, id: /\bID="([^"]*)"/.exec(xml)[1], state: to.searchParams.get('RelayState'), cookie: `aldine_oauth_state=${cookieValue(res, 'aldine_oauth_state')}` };
};
const post = (SAMLResponse, RelayState, headers = {}) => send('POST', '/x/saml/callback', {
  payload: new URLSearchParams({ ...(SAMLResponse === undefined ? {} : { SAMLResponse }), ...(RelayState ? { RelayState } : {}) }).toString(),
  headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://idp.test', ...headers },
});
const reply = (id, o = {}) => b64(answer(idpKey, id, { audience: ENTITY, recipient: ACS, ...o, response: { destination: ACS, ...o.response } }));
const samlSignIn = async (o, cookie) => {
  const s = await start(cookie);
  const p = await post(reply(s.id, o), s.state);
  if (p.statusCode !== 303) return p;
  return get(p.headers.location, [s.cookie, cookie].filter(Boolean).join('; '));
};

{
  const s = await start();
  eq(s.to.origin + s.to.pathname, 'https://idp.test/sso', 'the address from the metadata');
  check(s.to.searchParams.get('Signature') && s.to.searchParams.get('SigAlg').endsWith('rsa-sha256'), 'the request is signed with SHA-256');
  check(s.xml.includes(`AssertionConsumerServiceURL="${ACS}"`) && s.xml.includes(`>${ENTITY}<`), `the request names this server (${s.xml})`);
  check(!s.xml.includes('RequestedAuthnContext'), 'no way of signing in is demanded unless configured');
  const p = await post(reply(s.id, { attributes: { displayName: 'Ada Lovelace', mail: 'ada.saml@example.org' } }), s.state);
  eq(p.statusCode, 303, `the answer is taken (${p.body})`);
  check(!session(p), 'the cross-site post itself gives no session');
  const other = await get(p.headers.location);
  eq([other.statusCode, session(other)], [400, undefined], 'another browser with the address gets nothing');
  const res = await get(p.headers.location, s.cookie);
  eq([res.statusCode, res.headers.location], [302, '/x/'], `signed in (${res.body})`);
  const m = await me(session(res));
  eq([m.user.email, m.user.name, m.user.provider, m.admin], ['ada.saml@example.org', 'Ada Lovelace', 'saml', false], 'the account');
  eq([(await get(p.headers.location, s.cookie)).statusCode], [400], 'the code works once');
  // Sign-out goes on to the identity provider, naming the person's session there.
  const out = await send('POST', '/x/api/auth/logout', { cookie: `aldine_session=${session(res)}` });
  const to = new URL(out.json().redirect);
  const xml = zlib.inflateRawSync(Buffer.from(to.searchParams.get('SAMLRequest'), 'base64')).toString();
  check(to.pathname === '/slo' && xml.includes('LogoutRequest') && xml.includes('>ada@example.org<') && xml.includes('_s1'), `sign-out request (${xml})`);
  eq((await me(session(res))).user, null, 'the session here is over either way');
  eq((await get('/x/saml/logout/callback?SAMLResponse=x')).headers.location, '/x/', 'and back');
  eq((await send('POST', '/x/saml/logout/callback', { payload: 'SAMLResponse=x', headers: { origin: 'https://idp.test', 'content-type': 'application/x-www-form-urlencoded' } })).headers.location, '/x/', 'also where the identity provider posts');
}
{
  // Someone sends their own valid answer to another person's browser (login CSRF), or steals one.
  const mine = await start(), theirs = await start();
  const p = await post(reply(mine.id), theirs.state);
  const [res, log] = await quiet(() => get(p.headers.location, theirs.cookie));
  eq([res.statusCode, session(res)], [400, undefined], 'an answer to another browser\'s request');
  check(log.includes('another browser'), 'the log says so');
}
{
  const s = await start();
  const [bad, log] = await quiet(() => post(reply(s.id, { audience: 'https://wiki.test' }), s.state, { accept: 'text/html' }));
  eq(bad.statusCode, 400, 'a refused answer');
  check(bad.body.includes('was not accepted') && !bad.body.includes('wiki.test'), 'the page does not say which check failed');
  check(/udience/.test(log), `the log does (${log})`);
  await quiet(async () => {
    eq((await post(reply(null), s.state)).statusCode, 400, 'begun at the identity provider');
    eq((await post(reply(s.id), undefined)).statusCode, 400, 'no RelayState');
    for (const state of [s.state.toUpperCase(), `${s.state}0`, s.state.slice(1), `${s.state}\r\nx: y`, `${s.state}&code=x`, 'https://evil.test/', '../../x']) {
      const r = await post(reply(s.id), state);
      eq([r.statusCode, r.headers.location], [400, undefined], `RelayState ${JSON.stringify(state)}`);
    }
    eq((await post(undefined, s.state)).statusCode, 400, 'no SAMLResponse');
    eq((await post(reply(s.id, { format: 'urn:oasis:names:tc:SAML:2.0:nameid-format:transient' }), s.state)).statusCode, 400, 'a transient NameID names nobody');
  });
  eq((await send('POST', '/x/saml/callback', { payload: {}, headers: { 'content-type': 'application/json' } })).statusCode, 400, 'JSON');
  eq((await get(`/x/api/auth/oauth/saml/callback?state=${s.state}&code=guess`, s.cookie)).statusCode, 400, 'a guessed code');
}
{
  const m = await get('/x/saml/meta');
  eq([m.statusCode, m.headers['content-type']], [200, 'application/samlmetadata+xml'], 'metadata');
  check(m.body.includes(`entityID="${ENTITY}"`) && m.body.includes(ACS) && m.body.includes('use="encryption"') && m.body.includes('use="signing"') && m.body.includes('/saml/logout/callback'), `metadata names entity, address and keys (${m.body})`);
  check(m.body.includes('rsa-oaep-mgf1p') && /SingleLogoutService Binding="[^"]*HTTP-Redirect"/.test(m.body), 'how to encrypt the key, and how sign-out goes');
  check(!m.body.includes('PRIVATE'), 'and no private key');
  const nf = await get('/x/saml/other');
  eq([nf.statusCode, nf.headers['content-type'].split(';')[0]], [404, 'application/json'], 'other /saml addresses are not the app');
}

// ---------- LDAP ----------
const ldap = (username, password, cookie, headers) => send('POST', '/x/api/auth/ldap', { payload: { username, password }, cookie, headers });
{
  const res = await ldap('ada', 'ada-pass');
  eq([res.statusCode, res.json().user.email, res.json().user.provider], [200, 'ada@example.org', 'ldap'], `signed in (${res.body})`);
  eq((await me(session(res))).user.name, 'ada P.', 'the session is the account\'s');
  eq((await ldap('ada', 'x')).json(), { error: 'Incorrect username or password' }, 'a wrong password');
  eq((await ldap('nobody', 'x')).json(), { error: 'Incorrect username or password' }, 'an unknown name');
  eq((await send('POST', '/x/api/auth/ldap', { payload: 'username=ada&password=ada-pass', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).statusCode, 415, 'a form cannot sign in');
  eq((await ldap('ada', 'ada-pass', undefined, { origin: 'https://evil.test' })).statusCode, 403, 'nor another site');
  for (const url of ['/x/api/auth/oauth/ldap', '/x/api/auth/oauth/ldap/callback?state=a&code=b']) eq((await get(url)).statusCode, 404, `${url} is no redirect sign-in`);
}

// ---- guesses stop before the directory locks the person out ----
{
  const dn = `uid=lock,ou=people,${base}`;
  const first = await ldap('lock', 'lock-pass');
  const device = `aldine_device=${cookieValue(first, 'aldine_device')}`;
  directory.log.length = 0;
  for (let i = 0; i < 12; i++) await ldap(i % 2 ? 'LOCK' : 'lock', `guess-${i}`);
  eq(directory.binds(dn).length, 4, 'a stranger gets four tries, whatever address they come from');
  const wait = await ldap('lock', 'lock-pass');
  eq(wait.statusCode, 429, 'then the right password waits too, for a new browser');
  check(/Try again in \d+ minutes/.test(wait.json().error), `says for how long (${wait.body})`);
  eq((await ldap('lock', 'lock-pass', device)).statusCode, 200, 'a browser that was signed in before is not held up');
  directory.log.length = 0;
  for (let i = 0; i < 12; i++) await ldap('lock', `typo-${i}`, device);
  for (let i = 0; i < 12; i++) await ldap('lock', `guess-${i}`);
  eq(directory.binds(dn).length, 6, 'six in all is the most the directory hears');
  directory.log.length = 0;
  for (let i = 0; i < 12; i++) await ldap('ghost', `guess-${i}`);
  eq((await ldap('ghost', 'x')).statusCode, 429, 'an unknown name is held up alike');
}

// ---------- accounts: the rules of OpenID Connect sign-on ----------
{
  await auth.signUp('taken@example.org', 'password123', 'Someone');
  const res = await ldap('taken', 'taken-pass');
  eq([res.statusCode, session(res)], [403, undefined], 'an account with a password keeps its address');
  check(res.json().error.includes('sign in with your password'), res.body);
  eq((await samlSignIn({ nameId: 'taken@example.org' })).statusCode, 400, 'the same for SAML');
  const cross = await samlSignIn({ nameId: 'lock@example.org' });
  check(cross.statusCode === 400 && cross.json().error.includes('sign in with Example University'), `and for an account of the other sign-on (${cross.body})`);

  // What the Overleaf importer makes: the provider set, no subject yet.
  const moved = await auth.register('moved@example.org', '', 'Moved Person', 'ldap');
  eq((await db().getUser(moved.id)).subject, undefined, 'an imported account has no identity yet');
  eq((await ldap('moved', 'moved-pass')).json().user.id, moved.id, 'the first sign-in with its address takes it');
  eq((await db().getUser(moved.id)).subject, 'ldap:entryuuid:u-moved', 'and binds it');
  directory.entries.find((e) => e.attrs.uid === 'moved').attrs.entryUUID = 'u-somebody-new';
  const later = await ldap('moved', 'moved-pass');
  check(later.statusCode === 403 && later.json().error.includes('different'), `someone who is given the address later does not (${later.body})`);
  const viaSaml = await auth.register('moved.saml@example.org', '', 'Moved Too', 'saml');
  const s = await samlSignIn({ nameId: 'p-1', format: 'urn:oasis:names:tc:SAML:2.0:nameid-format:persistent', attributes: { mail: 'moved.saml@example.org' } });
  eq((await me(session(s))).user.id, viaSaml.id, 'the same for SAML');
  eq((await db().getUser(viaSaml.id)).subject, samlSubject('https://idp.test/saml', 'p-1'), 'bound to the identity provider\'s name for the person');

  const bob = (await ldap('bob', 'bob-pass')).json().user;
  await auth.disableAccount(bob.id, true);
  const disabled = await ldap('bob', 'bob-pass');
  eq([disabled.statusCode, disabled.json().error], [403, auth.ACCOUNT_DISABLED], 'a disabled person stays out');
}

// ---- administrators by group ----
{
  const [res] = await quiet(() => ldap('root', 'root-pass'));
  const sid = session(res), id = res.json().user.id;
  eq((await me(sid)).admin, true, 'in the administrators\' group');
  eq((await get('/x/api/admin/users', `aldine_session=${sid}`)).statusCode, 200, 'may use the admin page');
  await db().updateUser(id, (u) => ({ ...u, groupAdmin: new Date(Date.now() - 8 * 86_400_000).toISOString() }));
  eq((await me(sid)).admin, false, 'a week after the sign-in the right has lapsed');
  directory.entries.find((e) => e.attrs.uid === 'root').attrs.memberOf = [];
  await quiet(() => ldap('root', 'root-pass'));
  eq((await db().getUser(id)).groupAdmin, undefined, 'out of the group, out of the right');
  await db().updateUser(id, (u) => ({ ...u, groupAdmin: new Date().toISOString() }));
  const groups = process.env.LDAP_ADMIN_GROUPS;
  delete process.env.LDAP_ADMIN_GROUPS;
  eq((await me(sid)).admin, false, 'nor does it count once the setting is gone');
  process.env.LDAP_ADMIN_GROUPS = groups;
  // The right is the directory's own accounts' only: a password account that is connected does not gain it.
  const [admin] = await quiet(() => samlSignIn({ nameId: 'it@example.org', attributes: { groups: ['it'] } }));
  eq((await me(session(admin))).admin, true, 'and by a SAML group');
}

// ---- Connect, for an account with a password ----
{
  const { user } = await auth.signUp('own@example.org', 'password123', 'Own');
  const sid = await auth.createSession(user.id);
  const connect = (payload) => send('POST', '/x/api/auth/sign-in-methods/ldap', { cookie: `aldine_session=${sid}`, payload });
  const wrong = await connect({ username: 'conn', directoryPassword: 'x' });
  eq([wrong.statusCode, wrong.json().error], [400, 'Incorrect username or password'], 'a wrong directory password');
  eq((await connect({ username: 'conn', directoryPassword: 'conn-pass' })).json(), { ok: true }, 'connected');
  eq((await ldap('conn', 'conn-pass')).json().user.id, user.id, 'and signs in to that account');
  eq((await connect({ username: 'ada', directoryPassword: 'ada-pass' })).statusCode, 409, 'an identity with an account of its own cannot be connected');
  await db().createSession('old', user.id, Date.now() + 1e9, Date.now() - 1e9);
  const old = await send('POST', '/x/api/auth/sign-in-methods/ldap', { cookie: 'aldine_session=old', payload: { username: 'conn', directoryPassword: 'conn-pass' } });
  eq([old.statusCode, old.json().code], [403, 'reauth-required'], 'an old session asks for the password first');
}

// ---- the sign-in log: one line each, and nothing that was typed or sent ----
{
  const logged = async (fn) => (await quiet(fn))[1].split('\n').filter((l) => l.startsWith('[aldine] sign-in ')).map((l) => l.slice('[aldine] sign-in '.length).replace(/ from=.*/, ''));
  const { id } = (await ldap('ada', 'ada-pass')).json().user;
  eq(await logged(() => ldap('ada', 'ada-pass')), [`signed-in account=${id} method=ldap`], 'LDAP');
  eq(await logged(() => ldap('ada', 'typed-secret')), ['refused reason=wrong-password account=unknown method=ldap'], 'a wrong password');
  eq(await logged(() => ldap('taken', 'taken-pass')), [`refused reason=account-conflict account=${(await db().findUserByEmail('taken@example.org')).id} method=ldap`], 'an address that is taken');
  eq(await logged(async () => { for (let i = 0; i < 5; i++) await ldap('log', `x${i}`); }), [...Array(4).fill('refused reason=wrong-password account=unknown method=ldap'), 'refused reason=too-many-tries account=unknown method=ldap'], 'too many tries');
  const s = await start();
  eq(await logged(() => post(reply(s.id, { audience: 'https://wiki.test' }), s.state)), ['refused reason=provider-answer account=unknown method=saml'], 'a SAML answer that does not hold');
  eq(await logged(() => post(reply(s.id), 'x')), ['refused reason=state account=unknown method=saml'], 'one nobody asked for');
  const [line] = await logged(() => samlSignIn({ nameId: 'log.saml@example.org' }));
  eq(line, `signed-in account=${(await db().findUserByEmail('log.saml@example.org')).id} method=saml`, 'SAML, once');
}

await app.close();
await directory.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('signon-routes: ok');
process.exit(0);
