/**
 * A SAML identity provider for the tests: makes keys and self-signed
 * certificates, and builds signed (or, for the attack tests, wrongly signed)
 * responses. Signs with xml-crypto and encrypts with xml-encryption, the
 * libraries node-saml verifies with.
 */
import crypto from 'node:crypto';
import { SignedXml } from 'xml-crypto';
import xmlenc from 'xml-encryption';

const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, ...parts) => { const b = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag]), len(b.length), b]); };
const SHA256_RSA = tlv(0x30, Buffer.from('06092a864886f70d01010b0500', 'hex'));

/** An RSA key pair with a self-signed certificate. */
export function makeKey(cn = 'idp', { bits = 2048, ip } = {}) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: bits });
  const name = tlv(0x30, tlv(0x31, tlv(0x30, Buffer.from('0603550403', 'hex'), tlv(0x0c, Buffer.from(cn)))));
  const time = (s) => tlv(0x17, Buffer.from(s));
  const tbs = tlv(0x30, ...(ip ? [tlv(0xa0, tlv(0x02, Buffer.from([2])))] : []), tlv(0x02, Buffer.from([1])), SHA256_RSA, name, tlv(0x30, time('250101000000Z'), time('450101000000Z')), name, publicKey.export({ type: 'spki', format: 'der' }),
    // subjectAltName with one IPv4 address, for a server certificate
    ...(ip ? [tlv(0xa3, tlv(0x30, tlv(0x30, Buffer.from('0603551d11', 'hex'), tlv(0x04, tlv(0x30, tlv(0x87, Buffer.from(ip.split('.').map(Number))))))))] : []));
  const der = tlv(0x30, tbs, SHA256_RSA, tlv(0x03, Buffer.from([0]), crypto.sign('sha256', tbs, privateKey)));
  const b64 = der.toString('base64');
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: b64, certPem: `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` };
}

const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
export const SHA1 = { sig: `${DSIG}rsa-sha1`, digest: `${DSIG}sha1` };
export const SHA256 = { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', digest: 'http://www.w3.org/2001/04/xmlenc#sha256' };

/** Signs the element with `id`, putting the signature after its Issuer. */
export function sign(xml, id, key, { alg = SHA256, transforms } = {}) {
  const s = new SignedXml({ privateKey: key.key, publicCert: key.certPem, signatureAlgorithm: alg.sig, canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#' });
  s.addReference({ xpath: `//*[@ID='${id}']`, digestAlgorithm: alg.digest, transforms: transforms ?? [`${DSIG}enveloped-signature`, 'http://www.w3.org/2001/10/xml-exc-c14n#'] });
  s.computeSignature(xml, { location: { reference: `//*[@ID='${id}']/*[local-name()='Issuer']`, action: 'after' } });
  return s.getSignedXml();
}

const iso = (ms) => new Date(ms).toISOString();
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export const EMAIL = 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress';

export function assertionXml(o) {
  const now = o.now ?? Date.now();
  const a = {
    id: `_a${crypto.randomBytes(8).toString('hex')}`, issuer: 'https://idp.test/saml', nameId: 'ada@example.org', format: EMAIL,
    audience: 'https://aldine.test/saml/meta', recipient: 'https://aldine.test/saml/callback', notBefore: now - 5000, notOnOrAfter: now + 300_000, confirmUntil: now + 300_000,
    method: 'urn:oasis:names:tc:SAML:2.0:cm:bearer', attributes: {}, session: '_s1', ...o,
  };
  const attrs = Object.entries(a.attributes).map(([k, v]) => `<saml:Attribute Name="${esc(k)}" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:uri">${[v].flat().map((x) => `<saml:AttributeValue>${esc(x)}</saml:AttributeValue>`).join('')}</saml:Attribute>`).join('');
  return `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${a.id}" Version="2.0" IssueInstant="${iso(now)}"><saml:Issuer>${esc(a.issuer)}</saml:Issuer>`
    + `<saml:Subject>${a.nameId === null ? '' : `<saml:NameID Format="${a.format}">${a.rawNameId ?? esc(a.nameId)}</saml:NameID>`}`
    + (a.confirmation ?? `<saml:SubjectConfirmation Method="${a.method}"><saml:SubjectConfirmationData${a.recipient === null ? '' : ` Recipient="${esc(a.recipient)}"`}${a.confirmFrom ? ` NotBefore="${iso(a.confirmFrom)}"` : ''}${a.confirmUntil === null ? '' : ` NotOnOrAfter="${iso(a.confirmUntil)}"`}${a.inResponseTo ? ` InResponseTo="${esc(a.inResponseTo)}"` : ''}/></saml:SubjectConfirmation>`)
    + `</saml:Subject><saml:Conditions NotBefore="${iso(a.notBefore)}" NotOnOrAfter="${iso(a.notOnOrAfter)}">${a.audience === null ? '' : `<saml:AudienceRestriction><saml:Audience>${esc(a.audience)}</saml:Audience></saml:AudienceRestriction>`}</saml:Conditions>`
    + (a.authn === false ? '' : `<saml:AuthnStatement AuthnInstant="${iso(now)}" SessionIndex="${a.session}"${a.sessionUntil ? ` SessionNotOnOrAfter="${iso(a.sessionUntil)}"` : ''}><saml:AuthnContext><saml:AuthnContextClassRef>${a.authnContextRef ?? 'urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport'}</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>`)
    + (attrs ? `<saml:AttributeStatement>${attrs}</saml:AttributeStatement>` : '') + '</saml:Assertion>';
}

export function responseXml(inner, o = {}) {
  const r = { id: `_r${crypto.randomBytes(8).toString('hex')}`, issuer: 'https://idp.test/saml', destination: 'https://aldine.test/saml/callback', status: 'urn:oasis:names:tc:SAML:2.0:status:Success', ...o };
  return `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${r.id}" Version="2.0" IssueInstant="${iso(Date.now())}"${r.destination ? ` Destination="${esc(r.destination)}"` : ''}${r.inResponseTo ? ` InResponseTo="${esc(r.inResponseTo)}"` : ''}>`
    + `<saml:Issuer>${esc(r.issuer)}</saml:Issuer><samlp:Status>${r.nested ? `<samlp:StatusCode Value="${r.status}"><samlp:StatusCode Value="${r.nested}"/></samlp:StatusCode>` : `<samlp:StatusCode Value="${r.status}"/>`}</samlp:Status>${inner}</samlp:Response>`;
}

export const encrypt = (assertion, spKey, o = {}) => new Promise((resolve, reject) => {
  xmlenc.encrypt(assertion, {
    rsa_pub: crypto.createPublicKey(spKey.certPem).export({ type: 'spki', format: 'pem' }), pem: spKey.certPem,
    encryptionAlgorithm: 'http://www.w3.org/2009/xmlenc11#aes256-gcm', keyEncryptionAlgorithm: 'http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p', disallowEncryptionWithInsecureAlgorithm: false, warnInsecureAlgorithm: false, ...o,
  }, (err, xml) => (err ? reject(err) : resolve(`<saml:EncryptedAssertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">${xml}</saml:EncryptedAssertion>`)));
});

/** A complete, valid answer to `inResponseTo` with a signed assertion. */
export function answer(key, inResponseTo, o = {}) {
  const id = o.id ?? `_a${crypto.randomBytes(8).toString('hex')}`;
  return responseXml(sign(assertionXml({ ...o, id, inResponseTo }), id, key, o.signing), { inResponseTo, ...o.response });
}
export const b64 = (xml) => Buffer.from(xml).toString('base64');

export function metadataXml(keys, o = {}) {
  const m = { entityId: 'https://idp.test/saml', sso: 'https://idp.test/sso', slo: 'https://idp.test/slo', ...o };
  return `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" xmlns:ds="${DSIG}" entityID="${m.entityId}"${m.validUntil ? ` validUntil="${m.validUntil}"` : ''}><md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">`
    + keys.map((k) => `<md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data><ds:X509Certificate>${k.cert}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>`).join('')
    + `<md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${m.slo}"/><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${m.sso}"/></md:IDPSSODescriptor></md:EntityDescriptor>`;
}
