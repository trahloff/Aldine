/**
 * The directory sign-in (src/ldap.ts) against a stub LDAP server: injection
 * into the filter and the name, empty passwords, the failure gate, TLS and
 * StartTLS, groups, and what a profile is made of.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq, throws } from './assert.mjs';
import { bindOk, ldapStub } from './ldap-stub.mjs';
import { makeKey } from './saml-idp.mjs';

for (const k of Object.keys(process.env)) if (/^(SAML_|LDAP_|OIDC_)/.test(k)) delete process.env[k];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-ldap-'));
const { LdapRefused, LdapTooMany, LdapUnavailable, escapeDnValue, escapeFilterValue, inGroup, ldapBootLine, ldapConfig, ldapConfigWarnings, ldapSignIn, parseDn } = await import('../src/ldap.ts');

const base = 'dc=example,dc=org';
const GUID = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
const people = () => [
  { dn: `cn=reader,${base}`, password: 'reader-secret', attrs: { cn: 'reader' } },
  { dn: `uid=ada,ou=people,${base}`, password: 'ada-pass', attrs: { uid: 'ada', mail: 'Ada@Example.org', givenName: 'Ada', sn: 'Lovelace', cn: 'Lovelace, Ada', entryUUID: '6F9619FF-8B86-D011-B42D-00C04FC964FF', memberOf: [`cn=Staff,ou=groups,${base}`], uidNumber: '1001' } },
  { dn: `uid=eve,ou=people,${base}`, password: 'eve-pass', attrs: { uid: 'eve', mail: 'eve@example.org', displayName: 'Eve E.', entryUUID: 'e-e', title: 'admin' } },
  { dn: `cn=O'Neil\\2C Zoë,ou=people,${base}`, password: 'zoe-pass', bindNames: ['zoe@ad.example.org'], attrs: { uid: 'zoe', sAMAccountName: 'zoe', objectGUID: GUID, displayName: 'Zoë O’Neil', mail: 'zoe@example.org' } },
  { dn: `uid=noid,ou=people,${base}`, password: 'noid-pass', attrs: { uid: 'noid', mail: 'noid@example.org' } },
  { dn: `uid=twin1,ou=people,${base}`, password: 'twin-pass', attrs: { uid: 'twin', entryUUID: 't-1' } },
  { dn: `uid=twin2,ou=people,${base}`, password: 'twin-pass', attrs: { uid: 'twin', entryUUID: 't-2' } },
  { dn: `cn=aldine,ou=groups,${base}`, attrs: { cn: 'aldine', member: [`uid=ada,ou=people,${base}`, `cn=O'Neil\\2C Zoë,ou=people,${base}`] } },
  { dn: `cn=posix,ou=groups,${base}`, attrs: { cn: 'posix', memberUid: ['eve'] } },
];
const stub = await ldapStub({ entries: people() }).listen();
const settings = (o = {}) => {
  for (const k of Object.keys(process.env)) if (k.startsWith('LDAP_')) delete process.env[k];
  Object.assign(process.env, { LDAP_URL: `ldap://127.0.0.1:${stub.port}`, LDAP_BIND_DN: `cn=reader,${base}`, LDAP_BIND_CREDENTIALS: 'reader-secret', LDAP_SEARCH_BASE: `ou=people,${base}`, LDAP_TIMEOUT: '1500', LDAP_CONNECT_TIMEOUT: '1500', ...o });
  for (const [k, v] of Object.entries(o)) if (v === undefined) delete process.env[k];
};
const gates = [];
const open = async (key, subject) => { const g = { key, subject, cleared: 0, forgiven: 0 }; gates.push(g); return { clear: async () => { g.cleared++; }, forgive: async () => { g.forgiven++; } }; };
const signIn = (u, p, gate = open) => { stub.log.length = 0; gates.length = 0; return ldapSignIn(u, p, gate); };
const fails = async (kind, msg, what, u, p, gate) => {
  let err;
  try { await signIn(u, p, gate); } catch (e) { err = e; }
  check(err instanceof kind, `${what}: ${kind.name}, got ${err?.constructor?.name}: ${err?.message}`);
  check(err.message.includes(msg), `${what}: "${err.message}" should contain "${msg}"`);
};
const WRONG = 'Incorrect username or password';
const quiet = async (fn) => { const w = console.warn, e = console.error, lines = []; console.warn = console.error = (...a) => lines.push(a.join(' ')); try { await fn(); } finally { console.warn = w; console.error = e; } return lines.join('\n'); };

// ---- the ordinary way ----
settings();
{
  const p = await signIn(' ada ', 'ada-pass');
  eq(p, { email: 'Ada@Example.org', name: 'Ada Lovelace', subject: 'ldap:entryuuid:6f9619ff-8b86-d011-b42d-00c04fc964ff' }, 'profile from the entry');
  eq(stub.log.map((l) => l.op), ['bind', 'search', 'bind'], 'service account, search, the person');
  eq([gates[0].key, gates[0].cleared, gates[0].forgiven], [`dn:uid=ada,ou=people,${base}`, 1, 0], 'the counter is the entry\'s and a success clears it');
  eq((await signIn('zoe', 'zoe-pass')).subject, 'ldap:objectguid:33221100-5544-7766-8899-aabbccddeeff', 'objectGUID in Active Directory\'s spelling');
  await fails(LdapRefused, WRONG, 'wrong password', 'ada', 'nope');
  eq([gates[0].cleared, gates[0].forgiven], [0, 0], 'a wrong password stays counted');
  await fails(LdapRefused, WRONG, 'unknown name, same words', 'nobody', 'x');
  eq(gates[0].key, 'name:nobody', 'an unknown name is counted too');
  eq(stub.binds().length, 1, 'and nothing is tried for it');
}

// ---- empty passwords, odd names ----
await fails(LdapRefused, 'Enter your username and password', 'an empty password, which binds as nobody', 'ada', '');
eq(stub.log.length, 0, 'never reaches the directory');
await fails(LdapRefused, 'Enter your', 'no password at all', 'ada', undefined);
await fails(LdapRefused, 'Enter your', 'an object for a password', 'ada', { $ne: '' });
await fails(LdapRefused, WRONG, 'a NUL in the password (an empty one for a C library)', 'ada', '\0x');
eq(stub.log.length, 0, 'never reaches the directory');
await fails(LdapRefused, WRONG, 'a control character in the name', 'a\nda', 'x');
await fails(LdapRefused, WRONG, 'a very long name', 'a'.repeat(300), 'x');

// ---- injection ----
for (const name of ['*', 'ad*', 'ada)(uid=*', '*)(uid=*))(|(uid=*', 'ada)(|(password=*)', 'ada\\2a', 'ada)(objectClass=*', '(ada)', 'eve)(uid=ada']) {
  await fails(LdapRefused, WRONG, `filter injection ${name}`, name, 'ada-pass');
  const s = stub.log.find((l) => l.op === 'search');
  check(/^\(uid=[^*()]*\)$/.test(s.filter.replace(/\\[0-9a-f]{2}/gi, '')), `one equality, nothing more: ${s.filter}`);
  eq(stub.binds().length, 1, 'only the service account was bound');
}
eq(escapeFilterValue('a*(b)\\\0'), 'a\\2a\\28b\\29\\5c\\00', 'RFC 4515 escapes');
eq(escapeDnValue(' a,b+c="d"<e>;#\\ '), '\\ a\\,b\\+c\\=\\"d\\"\\<e\\>\\;#\\\\\\ ', 'RFC 4514 escapes');
settings({ LDAP_SEARCH_FILTER: '(|(uid={{username}})(mail={{username}}))' });
eq((await signIn('eve@example.org', 'eve-pass')).name, 'Eve E.', 'every {{username}} is filled in');
eq(gates[0].key, `dn:uid=eve,ou=people,${base}`, 'one counter for all names of an entry');
eq((await signIn('$&', 'x').catch((e) => e.message)), WRONG, 'a name with replacement patterns');
check(stub.log[1].filter.includes('uid=$&'), `is taken literally: ${stub.log[1].filter}`);

// ---- two entries for one name, an entry without a stable ID ----
settings();
check((await quiet(() => fails(LdapRefused, WRONG, 'an ambiguous name', 'twin', 'twin-pass'))).includes('more than one entry'), 'the log says why');
eq(stub.binds().length, 1, 'neither twin is tried');
check((await quiet(() => fails(LdapUnavailable, 'not working', 'no stable attribute', 'noid', 'noid-pass'))).includes('LDAP_ID_ATT'), 'the log names the setting');
settings({ LDAP_ID_ATT: 'uidNumber' });
{
  const a = (await signIn('ada', 'ada-pass')).subject;
  check(/^ldap:uidnumber@[\w-]{16}:1001$/.test(a), `an own attribute is tied to its directory (${a})`);
  settings({ LDAP_ID_ATT: 'uidNumber', LDAP_SEARCH_BASE: base });
  check((await signIn('ada', 'ada-pass')).subject !== a, 'another base is another directory');
}

// ---- groups and administrators ----
settings({ LDAP_ALLOWED_GROUPS: 'staff' });
eq((await signIn('ada', 'ada-pass')).admin, undefined, 'no admin setting, no word about it');
await fails(LdapRefused, 'not in a group', 'not in the group', 'eve', 'eve-pass');
await fails(LdapRefused, WRONG, 'the group is not told to someone without the password', 'eve', 'x');
settings({ LDAP_ALLOWED_GROUPS: `CN=Staff, OU=groups, ${base}` });
await signIn('ada', 'ada-pass');
settings({ LDAP_ALLOWED_GROUPS: `cn=staff,ou=other,${base}` });
await fails(LdapRefused, 'not in a group', 'a group of that name elsewhere', 'ada', 'ada-pass');
settings({ LDAP_GROUP_SEARCH_BASE: `ou=groups,${base}`, LDAP_GROUP_SEARCH_FILTER: '(member={{dn}})', LDAP_ALLOWED_GROUPS: 'aldine', LDAP_ADMIN_GROUPS: `cn=aldine,ou=groups,${base}` });
eq((await signIn('zoe', 'zoe-pass')).admin, true, 'a searched group, for a DN that needs escaping');
await fails(LdapRefused, 'not in a group', 'not a member', 'eve', 'eve-pass');
settings({ LDAP_GROUP_SEARCH_BASE: `ou=groups,${base}`, LDAP_GROUP_SEARCH_FILTER: '(memberUid={{dn}})', LDAP_GROUP_DN_PROPERTY: 'uid', LDAP_ALLOWED_GROUPS: 'posix' });
eq((await signIn('eve', 'eve-pass')).email, 'eve@example.org', 'posixGroup by memberUid');
settings({ LDAP_IS_ADMIN_ATT: 'title', LDAP_IS_ADMIN_ATT_VALUE: 'admin', LDAP_EMAIL_VERIFIED: 'ignore', LDAP_NAME_ATT: 'uid', LDAP_UPDATE_USER_DETAILS_ON_LOGIN: 'true' });
eq(await signIn('eve', 'eve-pass'), { email: null, name: 'eve', subject: 'ldap:entryuuid:e-e', admin: true, updateName: true }, 'admin attribute, address ignored, name attribute');
eq((await signIn('ada', 'ada-pass')).admin, false, 'not an administrator');
check(inGroup(['staff'], ['Staff']) && !inGroup(['staff'], ['staf']) && inGroup([`CN=a\\,b,${base}`], [`cn=a\\2Cb,${base}`]), 'plain values and escapes');
eq(parseDn('UID = Ada + CN=x , DC=Example,dc=org'), 'cn=x+uid=ada,dc=example,dc=org', 'DNs compare in one spelling');
eq([parseDn('staff'), parseDn(''), parseDn('=x'), parseDn('cn=')], [null, null, null, null], 'what is no DN');

// ---- the gate ----
settings();
await fails(LdapTooMany, 'Too many', 'the gate refuses', 'ada', 'ada-pass', async () => { throw new LdapTooMany(1000); });
eq(stub.binds(`uid=ada,ou=people,${base}`).length, 0, 'the directory is not asked about the password');

// ---- a directory that fails is not a wrong password ----
stub.on.bind = (dn) => (dn.startsWith('uid=ada') ? 'drop' : undefined);
await quiet(() => fails(LdapUnavailable, 'not working', 'the connection drops at the bind', 'ada', 'ada-pass'));
eq([stub.connections, gates[0].forgiven], [stub.connections, 1], 'and is taken back from the counter');
const before = stub.connections;
await quiet(() => fails(LdapUnavailable, 'not working', 'dropped again', 'ada', 'ada-pass'));
eq(stub.connections - before, 1, 'no second connection is opened with the password');
stub.on.bind = (dn) => (dn.startsWith('uid=ada') ? { code: 51, text: 'busy' } : undefined);
await quiet(() => fails(LdapUnavailable, 'not working', 'busy', 'ada', 'ada-pass'));
eq(gates[0].forgiven, 1, 'busy is taken back too');
for (const [data, words, forgiven] of [['532', 'has expired', 1], ['773', 'has expired', 1], ['533', 'is disabled', 1], ['775', WRONG, 0], ['52e', WRONG, 0]]) {
  stub.on.bind = (dn) => (dn.startsWith('uid=ada') ? { code: 49, text: `80090308: LdapErr: DSID-0C090439, comment: AcceptSecurityContext error, data ${data}, v4563` } : undefined);
  await quiet(() => fails(LdapRefused, words, `Active Directory ${data}`, 'ada', 'ada-pass'));
  eq(gates[0].forgiven, forgiven, `counted or not: ${data}`);
}
stub.on.bind = undefined;
settings({ LDAP_BIND_CREDENTIALS: 'wrong' });
check((await quiet(() => fails(LdapUnavailable, 'administrator', 'the service account is refused', 'ada', 'ada-pass'))).includes('LDAP_BIND_CREDENTIALS'), 'the log names the setting');
settings({ LDAP_URL: 'ldap://127.0.0.1:1' });
await quiet(() => fails(LdapUnavailable, 'cannot be reached', 'nobody listens', 'ada', 'ada-pass'));
settings({ LDAP_URL: `ldap://127.0.0.1:1, ldap://127.0.0.1:${stub.port}` });
await quiet(async () => eq((await signIn('ada', 'ada-pass')).name, 'Ada Lovelace', 'the second server is used'));

// ---- direct bind ----
settings({ LDAP_BIND_DN: undefined, LDAP_BIND_CREDENTIALS: undefined, LDAP_SEARCH_BASE: undefined, LDAP_USER_DN: `uid={{username}},ou=people,${base}` });
eq((await signIn('ada', 'ada-pass')).name, 'Ada Lovelace', 'a DN pattern, no service account');
eq(stub.log.map((l) => l.op), ['bind', 'search'], 'one bind, one read');
await fails(LdapRefused, WRONG, 'DN injection', `eve,ou=people,${base}`, 'eve-pass');
check(stub.log[0].dn.startsWith('uid=eve\\,ou\\=people\\,dc\\=example'), `is escaped (${stub.log[0].dn})`);
settings({ LDAP_BIND_DN: undefined, LDAP_BIND_CREDENTIALS: undefined, LDAP_USER_DN: '{{username}}@ad.example.org', LDAP_SEARCH_FILTER: '(sAMAccountName={{username}})' });
eq((await signIn('zoe', 'zoe-pass')).name, 'Zoë O’Neil', 'an Active Directory principal name');
await fails(LdapRefused, WRONG, 'a name with its own domain', 'zoe@evil.test', 'x');
eq(stub.log.length, 0, 'is not sent');
{
  // Eve's principal name is zoe@ad…, Zoë's login name is zoe.
  stub.entries.find((e) => e.attrs.uid === 'eve').bindNames = ['zoe@ad.example.org'];
  stub.entries.find((e) => e.attrs.uid === 'zoe').bindNames = [];
  await fails(LdapRefused, WRONG, 'someone whose principal name is another person\'s login name', 'zoe', 'eve-pass');
}
settings({ LDAP_BIND_DN: undefined, LDAP_BIND_CREDENTIALS: undefined });
eq((await signIn('ada', 'ada-pass')).name, 'Ada Lovelace', 'anonymous search where the directory allows it');

// ---- TLS ----
const cert = makeKey('127.0.0.1', { ip: '127.0.0.1' }), wrong = makeKey('127.0.0.2', { ip: '127.0.0.2' });
const ca = path.join(tmp, 'ca.pem'), wrongCa = path.join(tmp, 'wrong.pem');
fs.writeFileSync(ca, cert.certPem); fs.writeFileSync(wrongCa, wrong.certPem);
{
  const s = await ldapStub({ entries: people(), tls: { key: cert.key, cert: cert.certPem }, implicitTls: true }).listen();
  settings({ LDAP_URL: `ldaps://127.0.0.1:${s.port}`, LDAP_TLS_OPTS_CA_PATH: JSON.stringify([ca]) });
  eq((await signIn('ada', 'ada-pass')).name, 'Ada Lovelace', 'ldaps with an own authority');
  for (const [what, o] of [['no authority', {}], ['another authority', { LDAP_TLS_OPTS_CA_PATH: wrongCa }], ['REJECT_UNAUTH=false', { LDAP_TLS_OPTS_REJECT_UNAUTH: 'false' }], ['a file that is not there', { LDAP_TLS_OPTS_CA_PATH: '/nonexistent.pem' }]]) {
    settings({ LDAP_URL: `ldaps://127.0.0.1:${s.port}`, ...o });
    s.log.length = 0;
    await quiet(() => fails(LdapUnavailable, 'cannot be reached', `ldaps, ${what}`, 'ada', 'ada-pass'));
    eq(s.log.length, 0, `${what}: no password leaves`);
  }
  await s.close();
  const w = await ldapStub({ entries: people(), tls: { key: wrong.key, cert: wrong.certPem }, implicitTls: true }).listen();
  settings({ LDAP_URL: `ldaps://127.0.0.1:${w.port}`, LDAP_TLS_OPTS_CA_PATH: wrongCa });
  await quiet(() => fails(LdapUnavailable, 'cannot be reached', 'a trusted certificate for another host', 'ada', 'ada-pass'));
  await w.close();
}
{
  const s = await ldapStub({ entries: people(), tls: { key: cert.key, cert: cert.certPem } }).listen();
  const start = { LDAP_URL: `ldap://127.0.0.1:${s.port}`, LDAP_STARTTLS: '1' };
  settings({ ...start, LDAP_TLS_OPTS_CA_PATH: ca });
  eq((await signIn('ada', 'ada-pass')).name, 'Ada Lovelace', 'StartTLS');
  check(s.binds().every((b) => b.secure), 'every bind came through TLS');
  const refusedInClear = async (what) => { s.log.length = 0; await quiet(() => fails(LdapUnavailable, '', what, 'ada', 'ada-pass')); eq(s.binds().filter((b) => !b.secure).length, 0, `${what}: no password in the clear`); };
  settings(start);
  await refusedInClear('StartTLS with an unknown certificate');
  settings({ ...start, LDAP_TLS_OPTS_CA_PATH: ca });
  s.on.startTls = () => ({ code: 53 });
  await refusedInClear('the directory refuses StartTLS');
  s.on.startTls = () => ({ extra: bindOk(1) });
  await refusedInClear('an answer smuggled in before TLS');
  s.on.startTls = () => ({ extra: bindOk(1).subarray(0, 5) });
  await refusedInClear('half an answer smuggled in before TLS');
  s.on.startTls = undefined;
  s.on.bind = (dn) => (dn.startsWith('cn=reader') ? 'drop' : undefined);
  await refusedInClear('the connection dropped after StartTLS');
  await s.close();
}

// ---- configuration ----
{
  const off = (o, why) => {
    const env = { LDAP_URL: 'ldaps://ldap.example.org', LDAP_SEARCH_BASE: base, ...o };
    eq(ldapConfig(env), null, `off: ${why}`);
    check(ldapConfigWarnings(env).some((w) => w.includes('sign-in is off') && w.includes(why)), `says "${why}": ${ldapConfigWarnings(env)}`);
  };
  eq([ldapConfig({}), ldapConfigWarnings({}), ldapBootLine({})], [null, [], null], 'off and silent unless configured');
  off({ LDAP_URL: 'ldap://ldap.example.org' }, 'without encryption');
  off({ LDAP_URL: 'http://ldap.example.org' }, 'must start with ldaps://');
  off({ LDAP_URL: 'ldaps://cn=x:pw@ldap.example.org' }, 'must not hold a name or password');
  off({ LDAP_SEARCH_BASE: '' }, 'LDAP_SEARCH_BASE');
  off({ LDAP_SEARCH_FILTER: '(uid=ada)' }, 'has no {{username}}');
  off({ LDAP_BIND_DN: 'cn=x' }, 'without LDAP_BIND_CREDENTIALS');
  off({ LDAP_GROUP_SEARCH_BASE: base }, 'only used together');
  off({ LDAP_EMAIL_ATT: 'mail)(x' }, 'not an attribute name');
  check(ldapConfigWarnings({ LDAP_SEARCH_BASE: base })[0].includes('LDAP_URL is not set'), 'LDAP_URL missing');
  const env = { LDAP_URL: 'ldaps://ldap.example.org', LDAP_SEARCH_BASE: base, LDAP_BIND_DN: 'cn=x', LDAP_BIND_CREDENTIALS: 'hunter2', LDAP_ADMIN_GROUPS: 'admins', LDAP_TLS_OPTS_REJECT_UNAUTH: 'false' };
  check(ldapConfigWarnings(env).some((w) => w.includes('LDAP_ADMIN_GROUPS')) && ldapConfig(env).adminGroups.length === 0, 'an administrators\' group by short name is ignored');
  check(ldapConfigWarnings(env).some((w) => w.includes('REJECT_UNAUTH')), 'REJECT_UNAUTH=false is ignored aloud');
  check(!JSON.stringify([ldapBootLine(env), ldapConfigWarnings(env)]).includes('hunter2'), 'the password is in no log line');
  check(ldapConfig({ ...env, LDAP_URL: 'ldap://ldap.example.org', LDAP_PLAINTEXT: '1' }), 'plain ldap when asked for by name');
}
await throws(() => ldapSignIn('a', 'b', open), '', 'still configured');
await stub.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('ldap: ok');
process.exit(0);
