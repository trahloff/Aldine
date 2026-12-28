/**
 * Writes what the two real sign-on servers of this suite need into
 * `.data-signon-idp`: a certificate authority with the directory's server
 * certificate, one more directory entry, the certificates of the identity
 * provider and of Aldine, and the Keycloak realm with one client for each
 * Aldine server. Keys are made anew by every run and are worth nothing.
 *
 *   node apps/e2e/signon-tests/prepare.mjs <first Aldine port> <second Aldine port>
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../../.data-signon-idp');
const [first, second] = process.argv.slice(2).map((p) => `http://localhost:${Number(p)}`);
fs.rmSync(root, { recursive: true, force: true });
fs.mkdirSync(path.join(root, 'tls'), { recursive: true });
const openssl = (...args) => execFileSync('openssl', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });

// The directory's certificate is signed by an authority no system knows.
openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=E2E directory authority', '-keyout', 'ca.key', '-out', 'ca.crt');
openssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=localhost', '-keyout', 'tls/ldap.key', '-out', 'ldap.csr');
fs.writeFileSync(path.join(root, 'san.cnf'), 'subjectAltName=DNS:localhost\n');
openssl('x509', '-req', '-in', 'ldap.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '30', '-extfile', 'san.cnf', '-out', 'tls/ldap.crt');
openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=E2E other authority', '-keyout', 'other.key', '-out', 'other-ca.crt');
// The container runs the directory under its own user.
fs.chmodSync(path.join(root, 'tls/ldap.key'), 0o644);

for (const name of ['sp', 'idp']) openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', `/CN=${name}`, '-keyout', `${name}.key`, '-out', `${name}.crt`);
const pem = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const oneLine = (f) => pem(f).replace(/-----[^-]+-----|\s/g, '');
fs.writeFileSync(path.join(root, 'idp-cert.txt'), oneLine('idp.crt'));

// A name with every character that means something in a filter or in a DN.
fs.writeFileSync(path.join(root, '40_people_odd.ldif'), `dn: cn=Zoë (O'Neil)\\, Dr.\\+*,ou=people,dc=planetexpress,dc=com
objectClass: inetOrgPerson
cn: Zoë (O'Neil), Dr.+*
sn: O'Neil
displayName: Zoë O'Neil
mail: zoe@planetexpress.com
uid: zoe(o)*
userPassword: zoe

dn: cn=odd (group)*,ou=people,dc=planetexpress,dc=com
objectClass: Group
groupType: 2147483650
cn: odd (group)*
member: cn=Zoë (O'Neil)\\, Dr.\\+*,ou=people,dc=planetexpress,dc=com
`.split('\n').map((l) => (/[^\x20-\x7e]/.test(l) ? l.replace(/^(\w+): (.*)$/, (_m, k, v) => `${k}:: ${Buffer.from(v).toString('base64')}`) : l)).join('\n'));

const mapper = (name, attribute, target, type = 'saml-user-property-mapper') => ({ name, protocol: 'saml', protocolMapper: type, config: { 'user.attribute': attribute, 'attribute.name': target, 'attribute.nameformat': 'URI Reference', 'friendly.name': name } });
// Keycloak's own choice, xmlenc11#rsa-oaep, is one node-saml cannot decrypt (docs/SAML.md).
const OAEP = { 'saml.encryption.algorithm': 'http://www.w3.org/2009/xmlenc11#aes256-gcm', 'saml.encryption.keyAlgorithm': 'http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p', 'saml.encryption.digestMethod': 'http://www.w3.org/2000/09/xmldsig#sha1' };
const client = (origin, attributes, extra = {}) => ({
  clientId: `${origin}/saml/meta`, protocol: 'saml', enabled: true, frontchannelLogout: true, redirectUris: [`${origin}/*`], fullScopeAllowed: true, defaultClientScopes: [],
  attributes: { 'saml.authnstatement': 'true', 'saml.signature.algorithm': 'RSA_SHA256', 'saml.force.post.binding': 'true', saml_force_name_id_format: 'true', saml_assertion_consumer_url_post: `${origin}/saml/callback`, saml_single_logout_service_url_redirect: `${origin}/saml/logout/callback`, ...attributes },
  protocolMappers: [mapper('mail', 'email', 'urn:oid:0.9.2342.19200300.100.1.3'), mapper('givenName', 'firstName', 'urn:oid:2.5.4.42'), mapper('sn', 'lastName', 'urn:oid:2.5.4.4'),
    { name: 'groups', protocol: 'saml', protocolMapper: 'saml-group-membership-mapper', config: { 'attribute.name': 'groups', 'attribute.nameformat': 'Basic', single: 'true', 'full.path': 'false' } }, ...(extra.mappers ?? [])],
});
const user = (username, firstName, lastName, groups = []) => ({ username, enabled: true, email: `${username}@uni.example`, emailVerified: true, firstName, lastName, groups: groups.map((g) => `/${g}`), credentials: [{ type: 'password', value: `${username}-pass`, temporary: false }] });
fs.writeFileSync(path.join(root, 'aldine-realm.json'), JSON.stringify({
  realm: 'aldine', enabled: true, sslRequired: 'none', groups: [{ name: 'staff' }, { name: 'it' }],
  users: [user('grace', 'Grace', 'Hopper', ['staff']), user('alan', 'Alan', 'Turing', ['it']), user('mallory', 'Mallory', 'X')],
  clients: [
    // Signed requests in, signed and encrypted assertions out, the address as NameID.
    client(first, { 'saml.assertion.signature': 'true', 'saml.server.signature': 'false', 'saml.client.signature': 'true', 'saml.signing.certificate': oneLine('sp.crt'), 'saml.encrypt': 'true', 'saml.encryption.certificate': oneLine('sp.crt'), ...OAEP, saml_name_id_format: 'email' }),
    // Unsigned requests in, a signed response around an unsigned assertion out; an attribute names the person.
    client(second, { 'saml.assertion.signature': 'false', 'saml.server.signature': 'true', 'saml.client.signature': 'false', saml_name_id_format: 'transient' }, { mappers: [mapper('uid', 'username', 'urn:oid:0.9.2342.19200300.100.1.1')] }),
  ],
  components: { 'org.keycloak.keys.KeyProvider': [{ name: 'e2e', providerId: 'rsa', config: { priority: ['200'], enabled: ['true'], active: ['true'], algorithm: ['RS256'], privateKey: [pem('idp.key')], certificate: [pem('idp.crt')] } }] },
}, null, 1));
for (const f of fs.readdirSync(root)) if (/\.(json|ldif|crt|txt)$/.test(f)) fs.chmodSync(path.join(root, f), 0o644);
