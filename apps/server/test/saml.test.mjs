/**
 * The SAML settings (src/saml.ts): what turns the sign-in on, what is said
 * at start about settings that do nothing, the identity provider's metadata
 * from a file and an address, and the profile an assertion gives. What must
 * be refused is in saml-attacks.test.mjs.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { check, eq, throws } from './assert.mjs';
import { EMAIL, makeKey, metadataXml } from './saml-idp.mjs';

for (const k of Object.keys(process.env)) if (/^(SAML_|LDAP_|OIDC_|ALDINE_)/.test(k)) delete process.env[k];
const { certificates, identityProvider, profileFromAssertion, resetSamlCache, samlBootLine, samlConfig, samlConfigWarnings, samlLogoutMode, samlNamesAdmins, samlServiceProvider, samlSubject, serviceProviderMetadata } = await import('../src/saml.ts');
const idp = makeKey('idp'), next = makeKey('next'), weak = makeKey('weak', { bits: 1024 });
const base = { ALDINE_PUBLIC_URL: 'https://aldine.test', SAML_ENTRYPOINT: 'https://idp.test/sso', SAML_CERT: idp.cert };

// ---- off unless configured ----
eq([samlConfig({}), samlConfigWarnings({}), samlBootLine({}), samlNamesAdmins({})], [null, [], null, false], 'off and silent');
const off = (o, why) => {
  const env = { ...base, ...o };
  eq(samlConfig(env), null, `off: ${why}`);
  check(samlConfigWarnings(env).some((w) => w.includes('sign-in is off') && w.includes(why)), `says "${why}": ${samlConfigWarnings(env)}`);
};
off({ ALDINE_PUBLIC_URL: '' }, 'ALDINE_PUBLIC_URL is not set');
off({ SAML_CERT: '' }, 'SAML_CERT is not set');
off({ SAML_ENTRYPOINT: '' }, 'SAML_ENTRYPOINT is not set');
off({ SAML_ENTRYPOINT: 'http://idp.test/sso' }, 'must be an https:// address');
off({ SAML_CERT: 'nonsense' }, 'SAML_CERT is not a certificate');
off({ SAML_CERT: weak.cert }, 'shorter than 2048 bits');
off({ SAML_ENTRYPOINT: '', SAML_CERT: '', SAML_LABEL: 'x' }, 'neither SAML_IDP_METADATA nor SAML_ENTRYPOINT');
off({ SAML_DECRYPTION_PVK: '/nonexistent.key' }, 'cannot read');
off({ SAML_PRIVATE_CERT: idp.certPem }, 'is not a private key');
check(samlServiceProvider({ ALDINE_PUBLIC_URL: 'https://aldine.test', SAML_LABEL: 'x' }), 'the own metadata can be had before the identity provider\'s part is known');

// ---- certificates in every spelling administrators have them in ----
const lines = idp.cert.match(/.{1,64}/g).join('\n');
for (const [what, v] of [['one line', idp.cert], ['PEM', idp.certPem], ['PEM with \\n', idp.certPem.replace(/\n/g, '\\n')], ['broken lines', lines]]) eq(certificates(v).length, 1, what);
for (const v of [`${idp.cert},${next.cert}`, JSON.stringify([idp.cert, next.certPem]), idp.certPem + next.certPem]) eq(certificates(v).length, 2, `two of them: ${v.slice(0, 12)}`);

// ---- defaults, and settings carried over from Overleaf that do something else here ----
{
  const c = samlConfig(base);
  eq([c.acsUrl, c.issuer, c.audience, c.identifierFormat, c.authnContext, c.skewMs, c.label], ['https://aldine.test/saml/callback', 'https://aldine.test/saml/meta', 'https://aldine.test/saml/meta', EMAIL, [], 60_000, 'Single sign-on'], 'defaults');
  eq(samlConfig({ ...base, ALDINE_BASE_PATH: '/tex' }).acsUrl, 'https://aldine.test/tex/saml/callback', 'under a prefix');
  eq(samlConfig({ ...base, SAML_ID_FIELD: 'urn:oid:1' }).identifierFormat, null, 'an attribute names the person: no NameID format is asked for');
  eq(samlConfig({ ...base, SAML_IDENTITY_SERVICE_NAME: 'Log in with Example ID' }).label, 'Example ID', 'Overleaf\'s button text');
  eq(samlLogoutMode({}), 'local', 'sign-out stays here');
  for (const [o, word] of [
    [{ SAML_ACCEPTED_CLOCK_SKEW_MS: '-1' }, 'would accept expired assertions'],
    [{ SAML_VALIDATE_IN_RESPONSE_TO: 'never' }, 'must always answer a request'],
    [{ SAML_CALLBACK_URL: 'https://aldine.test/other' }, 'https://aldine.test/saml/callback'],
    [{ SAML_AUTHN_REQUEST_BINDING: 'HTTP-POST' }, 'HTTP-Redirect'],
    [{ SAML_SIGNATURE_ALGORITHM: 'sha1' }, 'SHA-256'],
    [{ SAML_IS_ADMIN_FIELD: 'groups' }, 'only used together'],
    [{ SAML_LOGOUT: 'idp' }, 'SAML_LOGOUT_URL is not set'],
    [{ SAML_EMAIL_VERIFIED: 'maybe' }, 'neither "trust" nor "ignore"'],
    [{ SAML_PRIVATE_CERT: idp.key, SAML_SIGNING_CERT: next.certPem }, 'does not belong to its certificate'],
  ]) {
    const w = samlConfigWarnings({ ...base, ...o });
    eq([w.length, w[0]?.includes(word)], [1, true], `${Object.keys(o)[0]}: ${w}`);
    check(samlConfig({ ...base, ...o }), 'the sign-in stays on');
  }
  eq(samlConfig({ ...base, SAML_ACCEPTED_CLOCK_SKEW_MS: '-1' }).skewMs, 60_000, 'no endless skew');
  eq(samlConfig({ ...base, SAML_ACCEPTED_CLOCK_SKEW_MS: '99999999' }).skewMs, 300_000, 'five minutes at most');
}

// ---- metadata ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-saml-'));
{
  const file = path.join(tmp, 'idp.xml');
  fs.writeFileSync(file, `\ufeff${metadataXml([idp, next])}`);
  const c = samlConfig({ ALDINE_PUBLIC_URL: 'https://aldine.test', SAML_IDP_METADATA: file });
  const m = await identityProvider(c);
  eq([m.entityId, m.ssoUrl, m.certs.length], ['https://idp.test/saml', 'https://idp.test/sso', 2], 'from a file');
  for (const [what, body, why] of [
    ['a DOCTYPE', `<!DOCTYPE x [<!ENTITY a "b">]>${metadataXml([idp])}`, 'DOCTYPE'],
    ['no XML', 'hello', 'cannot be used'],
    ['a weak key', metadataXml([weak]), '2048'],
  ]) { resetSamlCache(); fs.writeFileSync(file, body); await throws(() => identityProvider(c), why, what); }
  resetSamlCache();
  fs.writeFileSync(file, metadataXml([idp]));
  await throws(() => identityProvider({ ...c, idpEntityId: 'https://other.test' }), '', 'another entity than SAML_IDP_ENTITY_ID');
  resetSamlCache();
  await throws(() => identityProvider({ ...c, metadata: '/nonexistent.xml' }), 'cannot be read', 'no file');

  let answer = () => [200, metadataXml([idp])], asked = 0;
  const server = http.createServer((_q, r) => { asked++; const [code, body, headers] = answer(); r.writeHead(code, headers); r.end(body); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const web = { ...c, metadata: `http://localhost:${server.address().port}/metadata` };
  resetSamlCache();
  const now = Date.now;
  eq((await identityProvider(web)).certs.length, 1, 'from an address');
  await identityProvider(web);
  eq(asked, 1, 'kept');
  answer = () => [503, ''];
  Date.now = () => now() + 2 * 3600_000;
  const warn = console.warn; console.warn = () => {};
  eq((await identityProvider(web)).certs.length, 1, 'the last good one serves while the address fails');
  await new Promise((r) => setTimeout(r, 100));
  answer = () => [200, metadataXml([idp, next])];
  Date.now = () => now() + 3 * 3600_000;
  await identityProvider(web);
  await new Promise((r) => setTimeout(r, 100));
  eq((await identityProvider(web)).certs.length, 2, 'a new key arrives by itself');
  // Metadata names its last day: the copy kept here ends with it, whatever the address does then.
  const error = console.error, loud = []; console.error = (l) => loud.push(l);
  const day = now() + 24 * 3600_000;
  answer = () => [200, metadataXml([idp], { validUntil: new Date(day + 1800_000).toISOString() })];
  Date.now = () => day;
  resetSamlCache();
  eq((await identityProvider(web)).validUntil, Math.floor((day + 1800_000)), 'valid for half an hour more');
  answer = () => [503, ''];
  Date.now = () => day + 1700_000;
  eq((await identityProvider(web)).certs.length, 1, 'used until then');
  Date.now = () => day + 1801_000;
  await throws(() => identityProvider(web), '503', 'and not after, though it was read less than an hour ago');
  await throws(() => identityProvider(web), '503', 'nor at the next try');
  eq(loud.filter((l) => l.includes('expired on')).length, 1, `the log says so once: ${loud}`);
  answer = () => [200, metadataXml([idp, next])];
  Date.now = () => day + 1900_000;
  eq((await identityProvider(web)).certs.length, 2, 'newer metadata ends it');
  Date.now = now; console.warn = warn; console.error = error;
  await throws(async () => { fs.writeFileSync(file, metadataXml([idp], { validUntil: '2020-01-01T00:00:00Z' })); resetSamlCache(); await identityProvider(c); }, 'expired on 2020-01-01', 'expired when it is read');
  answer = () => [302, '', { location: 'http://localhost/elsewhere' }];
  resetSamlCache();
  await throws(() => identityProvider(web), 'metadata', 'a redirect is not followed');
  server.close();
  await throws(async () => { if (samlConfig({ ALDINE_PUBLIC_URL: 'https://aldine.test', SAML_IDP_METADATA: 'http://idp.test/metadata' })) return; throw new Error('off'); }, 'off', 'metadata over plain http decides whom to trust');
}

// ---- the own metadata asks for the ID the settings name ----
for (const [field, want] of [['urn:oasis:names:tc:SAML:attribute:pairwise-id', '>pairwise-id<'], ['urn:oasis:names:tc:SAML:attribute:subject-id', '>subject-id<'], ['uid', null]]) {
  const xml = await serviceProviderMetadata(samlConfig({ ...base, SAML_ID_FIELD: field }));
  eq(xml.includes('subject-id:req'), !!want, `metadata for ${field}`);
  if (want) check(xml.includes(want) && xml.indexOf('<Extensions>') < xml.indexOf('<SPSSODescriptor'), `asks for it: ${xml.slice(0, 700)}`);
}

// ---- the profile ----
{
  const facts = (attributes = {}, o = {}) => ({ nameId: 'ada@example.org', nameIdFormat: EMAIL, issuer: 'https://idp.test/saml', attributes: new Map(Object.entries(attributes)), sessionIndex: null, inResponseTo: '_r', ...o });
  const p = (o, f) => profileFromAssertion(f, samlConfig({ ...base, ...o }));
  // The subject identifier profile compares both without case; other IDs keep theirs.
  for (const [field, folded] of [['urn:oasis:names:tc:SAML:attribute:pairwise-id', true], ['urn:oasis:names:tc:SAML:attribute:subject-id', true], ['uid', false]]) {
    const [upper, lower] = ['ABC2@Example.ORG', 'abc2@example.org'].map((v) => p({ SAML_ID_FIELD: field }, facts({ [field]: [v] })).subject);
    eq(upper === lower, folded, `case in ${field}`);
  }
  const MAIL = 'urn:oid:0.9.2342.19200300.100.1.3', SN = 'urn:oid:2.5.4.4', GIVEN = 'urn:oid:2.5.4.42', PAIRWISE = 'urn:oasis:names:tc:SAML:attribute:pairwise-id';
  const a = p({}, facts({ [MAIL]: ['Ada@Example.org'], [SN]: ['Lovelace'], [GIVEN]: ['Ada'] }));
  eq([a.email, a.name, a.subject], ['Ada@Example.org', 'Ada Lovelace', samlSubject('https://idp.test/saml', 'ada@example.org')], 'the names Shibboleth releases attributes under');
  eq(p({ SAML_ID_FIELD: PAIRWISE }, facts({ [PAIRWISE]: ['x7@example.org'] })).subject, samlSubject('https://idp.test/saml', 'x7@example.org'), 'pairwise-id');
  await throws(async () => p({ SAML_ID_FIELD: PAIRWISE }, facts()), '', 'the attribute is missing');
  await throws(async () => p({}, facts({}, { nameIdFormat: 'urn:oasis:names:tc:SAML:2.0:nameid-format:transient' })), '', 'a transient NameID');
  eq(p({ SAML_EMAIL_FIELD: 'email', SAML_FIRST_NAME_FIELD: 'first', SAML_LAST_NAME_FIELD: 'last' }, facts({ email: ['a@b.test'], first: ['A'], last: ['B'], mail: ['wrong@b.test'] })).email, 'a@b.test', 'Overleaf\'s field settings');
  eq(p({ SAML_EMAIL_VERIFIED: 'ignore' }, facts({ mail: ['a@b.test'] })).email, null, 'an address people may set themselves is not used');
  await throws(async () => p({ SAML_GROUPS_FIELD: 'g', SAML_ALLOWED_GROUPS: 'staff; phd' }, facts({ g: ['students'] })), 'group', 'not in a group');
  const g = { SAML_GROUPS_FIELD: 'g', SAML_ALLOWED_GROUPS: 'staff; phd', SAML_ADMIN_GROUPS: 'it' };
  eq([p(g, facts({ g: ['phd'] })).admin, p(g, facts({ g: ['staff', 'it'] })).admin, samlNamesAdmins({ ...base, ...g })], [false, true, true], 'administrators by group');
  await throws(async () => p(g, facts({ g: ['Staff'] })), 'group', 'groups are compared exactly');
  eq(p({ SAML_IS_ADMIN_FIELD: 'role', SAML_IS_ADMIN_FIELD_VALUE: 'admin' }, facts({ role: ['admin'] })).admin, true, 'Overleaf\'s administrator setting');
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('saml: ok');
process.exit(0);
