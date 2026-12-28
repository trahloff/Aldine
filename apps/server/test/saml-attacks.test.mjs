/**
 * Attacks on the SAML sign-in, against verifyResponse(), the function that
 * decides whether a posted response is believed. Every forged, wrapped,
 * replayed, expired or foreign answer starts from one the function accepts,
 * so a refusal is for the attack and not for a broken fixture, and each
 * refusal must give the reason the attack is about.
 */
import crypto from 'node:crypto';
import { check, eq, throws } from './assert.mjs';
import { EMAIL, SHA1, answer, assertionXml, b64, encrypt, makeKey, responseXml, sign } from './saml-idp.mjs';

for (const k of Object.keys(process.env)) if (/^(SAML_|LDAP_|OIDC_)/.test(k)) delete process.env[k];
delete process.env.REDIS_URL;

const idp = makeKey('idp'), other = makeKey('other'), sp = makeKey('sp');
const env = {
  ALDINE_PUBLIC_URL: 'https://aldine.test', SAML_ENTRYPOINT: 'https://idp.test/sso', SAML_CERT: idp.cert, SAML_IDP_ENTITY_ID: 'https://idp.test/saml',
  SAML_DECRYPTION_PVK: sp.key, SAML_DECRYPTION_CERT: sp.certPem,
};
const { verifyResponse, samlConfig } = await import('../src/saml.ts');
const c = samlConfig(env);
check(c, 'the configuration is complete');

const REQ = '_request';
const id = () => `_x${crypto.randomBytes(8).toString('hex')}`;
const verify = (xml, config = c) => verifyResponse(b64(xml), config);
let attacks = 0;
const refused = async (what, xml, why, config = c) => { attacks++; await throws(() => verify(xml, config), why, what); };

// ---- what must be accepted ----
{
  const f = await verify(answer(idp, REQ, { attributes: { mail: 'ada@example.org', groups: ['a', 'b'] } }));
  eq([f.nameId, f.issuer, f.inResponseTo, f.attributes.get('groups')], ['ada@example.org', 'https://idp.test/saml', REQ, ['a', 'b']], 'a signed assertion');
  const r = id();
  eq((await verify(sign(responseXml(assertionXml({ inResponseTo: REQ }), { id: r, inResponseTo: REQ }), r, idp))).nameId, 'ada@example.org', 'a signed response');
  const a = id(), r2 = id();
  eq((await verify(sign(responseXml(sign(assertionXml({ id: a, inResponseTo: REQ }), a, idp), { id: r2, inResponseTo: REQ }), r2, idp))).nameId, 'ada@example.org', 'both signed');
  const e = id();
  const name = 'Zoë Äß 李 𝒳 & <b>';
  eq((await verify(responseXml(await encrypt(sign(assertionXml({ id: e, inResponseTo: REQ, attributes: { displayName: name } }), e, idp), sp), { inResponseTo: REQ }))).attributes.get('displayName'), [name], 'a signed assertion, encrypted, with a name in UTF-8');
  const r3 = id();
  eq((await verify(sign(responseXml(await encrypt(assertionXml({ inResponseTo: REQ }), sp), { id: r3, inResponseTo: REQ }), r3, idp))).nameId, 'ada@example.org', 'a signed response around an encrypted assertion (Shibboleth)');
  // Two certificates while the identity provider changes its key.
  const both = samlConfig({ ...env, SAML_CERT: `${other.cert},${idp.cert}` });
  eq((await verify(answer(idp, REQ), both)).nameId, 'ada@example.org', 'the second of two certificates');
}

// ---- forged ----
await refused('no signature at all', responseXml(assertionXml({ inResponseTo: REQ }), { inResponseTo: REQ }), 'neither the response nor the assertion is signed');
await refused('signed with another key', answer(other, REQ), 'does not match');
await refused('signed with another key whose certificate is in the message', answer(other, REQ).replace(/(<\/SignatureValue>)/, `$1<KeyInfo><X509Data><X509Certificate>${other.cert}</X509Certificate></X509Data></KeyInfo>`), 'does not match');
await refused('the address changed after signing', answer(idp, REQ).replace('ada@example.org', 'eve@example.org'), 'does not match');
await refused('an attribute changed after signing', answer(idp, REQ, { attributes: { mail: 'ada@example.org', groups: 'users' } }).replace('>users<', '>admins<'), 'does not match');
await refused('an attribute added after signing', answer(idp, REQ, { attributes: { a: 'b' } }).replace('</saml:AttributeStatement>', '<saml:Attribute Name="groups"><saml:AttributeValue>admins</saml:AttributeValue></saml:Attribute></saml:AttributeStatement>'), 'does not match');
await refused('the signature value emptied', answer(idp, REQ).replace(/<SignatureValue>[^<]*</, '<SignatureValue><'), 'does not match');
await refused('the digest recomputed for changed content', (() => {
  const a = id();
  const good = sign(assertionXml({ id: a, inResponseTo: REQ }), a, idp), forged = sign(assertionXml({ id: a, inResponseTo: REQ, nameId: 'eve@example.org' }), a, other);
  const value = /<SignatureValue>([^<]*)</.exec(good)[1];
  return responseXml(forged.replace(/<SignatureValue>[^<]*</, `<SignatureValue>${value}<`), { inResponseTo: REQ });
})(), 'does not match');
{
  // A valid assertion under a response whose own signature is broken.
  const a = id(), r = id();
  const both = sign(responseXml(sign(assertionXml({ id: a, inResponseTo: REQ }), a, idp), { id: r, inResponseTo: REQ }), r, idp);
  await refused('the response\'s signature broken, the assertion\'s intact', both.replace('InResponseTo="_request" ', '').replace(/Destination="[^"]*"/, 'Destination="https://aldine.test/saml/callback" Consent="x"'), 'signature of the response does not match');
}
await refused('an unsigned assertion, encrypted with the public key anybody has', responseXml(await encrypt(assertionXml({ inResponseTo: REQ, nameId: 'eve@example.org' }), sp), { inResponseTo: REQ }), 'neither the response nor the assertion is signed');
{
  const e = id();
  await refused('an encrypted assertion signed with another key', responseXml(await encrypt(sign(assertionXml({ id: e, inResponseTo: REQ }), e, other), sp), { inResponseTo: REQ }), 'encrypted assertion does not match');
}
await refused('the public key used as an HMAC secret', answer(idp, REQ).replace(/SignatureMethod Algorithm="[^"]*"/, 'SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#hmac-sha1"'), 'is not accepted');

// ---- weak algorithms ----
await refused('signed with SHA-1', answer(idp, REQ, { signing: { alg: SHA1 } }), 'rsa-sha1 is not accepted');
await refused('a SHA-1 digest under a SHA-256 signature', answer(idp, REQ, { signing: { alg: { sig: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', digest: 'http://www.w3.org/2000/09/xmldsig#sha1' } } }), 'digest algorithm');
{
  const e = id();
  const signed = sign(assertionXml({ id: e, inResponseTo: REQ }), e, idp);
  await refused('the key encrypted with RSA PKCS #1 v1.5', responseXml(await encrypt(signed, sp, { keyEncryptionAlgorithm: 'http://www.w3.org/2001/04/xmlenc#rsa-1_5' }), { inResponseTo: REQ }), 'rsa-1_5 is not accepted');
  await refused('the key encrypted in a way the library cannot read (Keycloak\'s default)', responseXml((await encrypt(signed, sp)).replace('http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p', 'http://www.w3.org/2009/xmlenc11#rsa-oaep'), { inResponseTo: REQ }), 'RSA-OAEP-MGF1P');
  await refused('encrypted with triple DES', responseXml(await encrypt(signed, sp, { encryptionAlgorithm: 'http://www.w3.org/2001/04/xmlenc#tripledes-cbc' }), { inResponseTo: REQ }), 'tripledes-cbc is not accepted');
  await refused('encrypted for another server', responseXml(await encrypt(signed, other), { inResponseTo: REQ }), 'cannot be decrypted');
}

// ---- signature wrapping: the eight variants of Somorovsky et al. (USENIX Security 2012), and later ones ----
{
  const a = id();
  const good = sign(assertionXml({ id: a, inResponseTo: REQ }), a, idp);
  const sig = /<Signature[\s\S]*<\/Signature>/.exec(good)[0];
  const bare = good.replace(sig, '');
  const evil = (o = {}) => assertionXml({ id: id(), inResponseTo: REQ, nameId: 'eve@example.org', ...o });
  const evilWith = (inner, o) => evil(o).replace('</saml:Issuer>', `</saml:Issuer>${inner}`);
  const wrap = (inner) => responseXml(inner, { inResponseTo: REQ });
  const r = id();
  const signedResponse = sign(responseXml(assertionXml({ inResponseTo: REQ }), { id: r, inResponseTo: REQ }), r, idp);
  const rSig = /<Signature[\s\S]*<\/Signature>/.exec(signedResponse)[0];
  const evilResponse = (inner, extra = '') => responseXml(evil(), { id: id(), inResponseTo: REQ }).replace('</saml:Issuer>', `</saml:Issuer>${inner}`).replace('</samlp:Response>', `${extra}</samlp:Response>`);

  await verify(wrap(good)); // the original is good
  const place = 'unexpected place', twice = 'more than one assertion';
  await refused('XSW1: the signed response inside the signature of a forged one', evilResponse(rSig.replace('</Signature>', `<Object>${signedResponse.replace(rSig, '')}</Object></Signature>`)), place);
  await refused('XSW2: the signed response beside the signature in a forged one', evilResponse(`${signedResponse.replace(rSig, '')}${rSig}`), place);
  await refused('XSW3: a forged assertion before the signed one', wrap(evil() + good), twice);
  await refused('XSW3b: a forged assertion after the signed one', wrap(good + evil()), twice);
  await refused('XSW4: the signed assertion inside a forged one', wrap(evil().replace('</saml:Assertion>', `${good}</saml:Assertion>`)), place);
  await refused('XSW5: the signature in the forged assertion, the original after it', wrap(evilWith(sig) + bare), twice);
  await refused('XSW6: the original inside the signature of the forged one', wrap(evilWith(sig.replace('</Signature>', `<Object>${bare}</Object></Signature>`))), place);
  await refused('XSW7: a forged assertion in Extensions', responseXml(good, { inResponseTo: REQ }).replace('<samlp:Status>', `<samlp:Extensions>${evil({ id: a })}</samlp:Extensions><samlp:Status>`), 'two elements with one ID');
  await refused('XSW7 with an ID of its own', responseXml(good, { inResponseTo: REQ }).replace('<samlp:Status>', `<samlp:Extensions>${evil()}</samlp:Extensions><samlp:Status>`), place);
  await refused('XSW8: the original in an Object of the forged one\'s signature', wrap(evilWith(sig.replace('</Signature>', `<Object><x>${bare}</x></Object></Signature>`))), place);
  await refused('the same ID twice', wrap(evil({ id: a }).replace('</saml:Issuer>', `</saml:Issuer>${sig}`) + bare), 'two elements with one ID');
  await refused('the forged assertion carries a signature that points elsewhere', wrap(evilWith(sig)), 'refers to another element than its own');
  await refused('two references in one signature', wrap(good.replace(/(<Reference[\s\S]*<\/Reference>)/, '$1$1')), 'exactly one Reference');
  await refused('two SignedInfo, the first one forged (CVE-2025-29775)', wrap(good.replace(/(<SignedInfo[\s\S]*<\/SignedInfo>)/, '$1$1')), 'exactly one SignedInfo');
  await refused('a comment in the digest value (CVE-2025-29774)', wrap(good.replace('<DigestValue>', '<DigestValue><!--AAAA-->')), 'a comment');
  await refused('an empty reference, which means the whole document', wrap(good.replace(/Reference URI="[^"]*"/, 'Reference URI=""')), 'refers to another element');
  await refused('a transform that drops content', wrap(good.replace('<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"', '<Transform Algorithm="http://www.w3.org/TR/1999/REC-xpath-19991116"')), 'unexpected transforms');
  await refused('an assertion in another namespace as a decoy', wrap(`<x:Assertion xmlns:x="urn:x" ID="${id()}"/>${good}`), place);
  await refused('an assertion beside an encrypted one', wrap(good + await encrypt(evil(), sp)), twice);
  // The forged assertion encrypted, wrapped around the signed one.
  await refused('wrapping inside an encrypted assertion', wrap(await encrypt(evil().replace('</saml:Assertion>', `${good}</saml:Assertion>`), sp)), place);
}

// ---- XML tricks ----
await refused('an external entity', `<!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>${answer(idp, REQ)}`, 'DOCTYPE');
await refused('entity expansion (billion laughs)', `<!DOCTYPE r [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>${answer(idp, REQ).replace('ada@', '&b;@')}`, 'DOCTYPE');
await refused('a comment that splits the address (CVE-2017-11427)', answer(idp, REQ, { nameId: 'ada@example.org.evil.test' }).replace('ada@example.org', 'ada@example.org<!-- -->'), 'a comment');
await refused('a processing instruction', answer(idp, REQ).replace('<samlp:Status>', '<?x y?><samlp:Status>'), 'processing instruction');
await refused('a CDATA section', answer(idp, REQ).replace('>ada@example.org<', '><![CDATA[ada@example.org]]><'), 'CDATA');
await refused('XML declared in another encoding', `<?xml version="1.0" encoding="UTF-7"?>${answer(idp, REQ)}`, 'UTF-8');
await refused('XML that is not well-formed', answer(idp, REQ).replace('</samlp:Response>', ''), 'well-formed');
await refused('two root elements', answer(idp, REQ) + answer(idp, REQ), 'well-formed');
await refused('nothing but text', 'hello', 'not XML');
{
  attacks += 4;
  await throws(() => verifyResponse('%%%', c), 'not base64', 'no base64');
  await throws(() => verifyResponse(undefined, c), 'no SAMLResponse', 'no field');
  await throws(() => verifyResponse(['a'], c), 'no SAMLResponse', 'an array');
  await throws(() => verifyResponse(Buffer.alloc(900_000, 65).toString('base64'), c), 'too large', 'a huge response');
}

// ---- expired, early ----
const now = Date.now();
await refused('an expired assertion', answer(idp, REQ, { notOnOrAfter: now - 120_000 }), 'expired');
await refused('an assertion that is not valid yet', answer(idp, REQ, { notBefore: now + 120_000 }), 'not yet valid');
await refused('delivered too late', answer(idp, REQ, { confirmUntil: now - 120_000 }), 'o valid subject confirmation');
await refused('delivered before it may be', answer(idp, REQ, { confirmFrom: now + 120_000 }), 'o valid subject confirmation');
await refused('the session at the identity provider is over', answer(idp, REQ, { sessionUntil: now - 120_000 }), 'has ended');
eq((await verify(answer(idp, REQ, { confirmFrom: now - 1_000, sessionUntil: now + 60_000 }))).nameId, 'ada@example.org', 'both times met');
await refused('no end to its delivery', answer(idp, REQ, { confirmUntil: null }), 'NotOnOrAfter');
eq((await verify(answer(idp, REQ, { notOnOrAfter: now - 30_000, confirmUntil: now - 30_000 }))).nameId, 'ada@example.org', 'half a minute of clock skew is forgiven');
await refused('and none is with the skew at 0', answer(idp, REQ, { notOnOrAfter: now - 30_000 }), 'expired', samlConfig({ ...env, SAML_ACCEPTED_CLOCK_SKEW_MS: '0' }));
await refused('-1 does not turn the check off', answer(idp, REQ, { notOnOrAfter: now - 120_000 }), 'expired', samlConfig({ ...env, SAML_ACCEPTED_CLOCK_SKEW_MS: '-1' }));

// ---- foreign ----
await refused('for another service (audience)', answer(idp, REQ, { audience: 'https://wiki.test' }), 'udience');
await refused('for nobody in particular (no audience)', answer(idp, REQ, { audience: null }), 'AudienceRestriction');
await refused('sent to another service (recipient)', answer(idp, REQ, { recipient: 'https://wiki.test/saml/callback' }), 'was sent for');
await refused('a recipient that only starts like ours', answer(idp, REQ, { recipient: 'https://aldine.test/saml/callback.evil.test' }), 'was sent for');
await refused('no recipient', answer(idp, REQ, { recipient: null }), 'was sent for');
await refused('a response addressed to another service (destination)', answer(idp, REQ, { response: { destination: 'https://wiki.test/saml/callback' } }), 'was sent to');
await refused('from another identity provider with the same key', answer(idp, REQ, { issuer: 'https://other.test/saml' }), 'Unknown SAML issuer');
await refused('no bearer confirmation', answer(idp, REQ, { method: 'urn:oasis:names:tc:SAML:2.0:cm:holder-of-key' }), 'no bearer confirmation');
await refused('no confirmation at all', answer(idp, REQ, { confirmation: '' }), 'no bearer confirmation');
await refused('no statement that the person signed in', answer(idp, REQ, { authn: false }), 'no AuthnStatement');
await refused('begun at the identity provider (no InResponseTo)', answer(idp, null), 'answers no request');
await refused('response and assertion answer different requests', answer(idp, REQ, { response: { inResponseTo: '_other' } }), 'different requests');
await refused('a refusal with an assertion in it', answer(idp, REQ, { response: { status: 'urn:oasis:names:tc:SAML:2.0:status:Responder', nested: 'urn:oasis:names:tc:SAML:2.0:status:AuthnFailed' } }), 'AuthnFailed');
await refused('a logout response', answer(idp, REQ).replaceAll('samlp:Response', 'samlp:LogoutResponse'), 'not a SAML 2.0 Response');

// ---- the claims again without the library, whose own check comes first above ----
{
  const xml = await import('@node-saml/node-saml/lib/xml.js');
  const { readAssertion } = await import('../src/saml-shape.ts');
  const read = async (o) => readAssertion(await xml.parseDomFromString(assertionXml({ inResponseTo: REQ, ...o })), { acsUrl: c.acsUrl, audience: c.audience, idpEntityId: 'https://idp.test/saml', skewMs: 60_000 });
  eq((await read({})).nameId, 'ada@example.org', 'a good assertion is read');
  for (const [what, o, why] of [
    ['expired', { notOnOrAfter: now - 120_000 }, 'has expired'], ['early', { notBefore: now + 120_000 }, 'not valid yet'],
    ['late delivery', { confirmUntil: now - 120_000 }, 'delivered too late'], ['endless delivery', { confirmUntil: null }, 'until when'],
    ['another audience', { audience: 'https://wiki.test' }, 'not for https://aldine.test/saml/meta'], ['no audience', { audience: null }, 'not for'],
    ['another issuer', { issuer: 'https://other.test/saml' }, 'was issued by'], ['no request', { inResponseTo: '' }, 'answers no request'],
    ['no authentication', { authn: false }, 'no AuthnStatement'],
    ['early delivery', { confirmFrom: now + 120_000 }, 'delivered too early'], ['a session that is over', { sessionUntil: now - 120_000 }, 'has ended'],
  ]) await throws(() => read(o), why, `readAssertion: ${what}`);
}

// ---- replayed ----
{
  const xml = answer(idp, REQ);
  await verify(xml);
  await refused('the same response again', xml, 'used before');
  await refused('the same assertion in a new response', responseXml(/<saml:Assertion[\s\S]*<\/saml:Assertion>/.exec(xml)[0], { inResponseTo: REQ }), 'used before');
  const twice = answer(idp, REQ);
  const both = await Promise.allSettled([verify(twice), verify(twice)]);
  eq(both.filter((r) => r.status === 'fulfilled').length, 1, 'two copies at once: one is accepted');
  attacks++;
}
// ---- a demanded way of signing in must be the one the assertion reports ----
{
  // The request asks for a second factor; the identity provider's answer says only a password was used.
  const mfa = samlConfig({ ...env, SAML_AUTHN_CONTEXT: 'https://refeds.org/profile/mfa' });
  await refused('a single factor where a second was demanded', answer(idp, REQ), 'not with one of the demanded', mfa);
  eq((await verify(answer(idp, REQ, { authnContextRef: 'https://refeds.org/profile/mfa' }), mfa)).nameId, 'ada@example.org', 'the demanded context is accepted');
  eq((await verify(answer(idp, REQ))).nameId, 'ada@example.org', 'and nothing is demanded by default');
}

// ---- CPU: a message built to be slow is refused before its signature is checked ----
{
  const names = (n) => Array.from({ length: n }, (_, i) => `xmlns:p${i}="u"`).join(' ');
  const stale = sign(assertionXml({ id: '_big', inResponseTo: REQ }), '_big', idp);
  for (const [what, filler, why] of [
    ['many elements', '<y/>'.repeat(24_000), 'far more elements'],
    ['many namespaces on one element', `<x ${names(12_000)}>${'<y/>'.repeat(1_500)}</x>`, 'far more attributes'],
    ['namespaces piled up level by level', `<x ${names(60)}>`.repeat(3) + '<y/>'.repeat(1_500) + '</x>'.repeat(3), 'far more namespaces'],
    ['deep nesting', '<y>'.repeat(3_000) + '</y>'.repeat(3_000), 'far deeper'],
  ]) {
    const a = stale.replace('<saml:Subject>', `${filler}<saml:Subject>`);
    await refused(what, responseXml(a, { inResponseTo: REQ }), why);
    await refused(`${what}, encrypted with the public key`, responseXml(await encrypt(a, sp), { inResponseTo: REQ }), why);
  }
  const groups = Array.from({ length: 1_500 }, (_, i) => `group-${i}`);
  eq((await verify(answer(idp, REQ, { attributes: { groups } }))).attributes.get('groups').length, 1_500, 'a person in 1500 groups still signs in');
}

check(EMAIL, 'fixture');
console.log(`saml-attacks: ${attacks} attacks refused`);
process.exit(0);
