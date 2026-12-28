/**
 * What a SAML response must look like before its signature is checked, and
 * the reading of the assertion afterwards.
 *
 * Signature wrapping works by giving a parser two candidates: the signed
 * assertion somewhere the reader does not look, and a forged one where it
 * does. So a response that could be read in two ways is refused before any
 * cryptography: one assertion in one place, signatures only on the response
 * and the assertion themselves, every ID once, no entities, no comments.
 * The cryptography is node-saml's and xml-crypto's (saml.ts); nothing here
 * decides that something is signed.
 */

export const NS = {
  protocol: 'urn:oasis:names:tc:SAML:2.0:protocol',
  assertion: 'urn:oasis:names:tc:SAML:2.0:assertion',
  metadata: 'urn:oasis:names:tc:SAML:2.0:metadata',
  dsig: 'http://www.w3.org/2000/09/xmldsig#',
  xenc: 'http://www.w3.org/2001/04/xmlenc#',
} as const;
export const BEARER = 'urn:oasis:names:tc:SAML:2.0:cm:bearer';

/** Why a response is refused, for the log: never shown to whoever sent it. */
export class SamlRefused extends Error {}
const refuse = (why: string): never => { throw new SamlRefused(why); };

const EXC_C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const ENVELOPED = `${NS.dsig}enveloped-signature`;
const SIGNATURES = new Set([
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha384',
  'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512',
  'http://www.w3.org/2007/05/xmldsig-more#sha256-rsa-MGF1',
]);
const DIGESTS = new Set([`${NS.xenc}sha256`, 'http://www.w3.org/2001/04/xmldsig-more#sha384', `${NS.xenc}sha512`]);
const CONTENT_CIPHERS = new Set([
  `${NS.xenc}aes128-cbc`, `${NS.xenc}aes256-cbc`,
  'http://www.w3.org/2009/xmlenc11#aes128-gcm', 'http://www.w3.org/2009/xmlenc11#aes256-gcm',
]);
/** PKCS #1 v1.5 key transport answers a decryption oracle (Bleichenbacher), so only OAEP.
 *  xml-encryption knows neither xmlenc11#rsa-oaep nor OAEP with another digest than SHA-1,
 *  whose weakness in signatures does not touch OAEP. */
const KEY_CIPHERS = new Set([`${NS.xenc}rsa-oaep-mgf1p`]);

export const SAML_RESPONSE_MAX = 512 * 1024;

/** The XML inside a SAMLResponse form field. */
export function decodeResponse(field: unknown): string {
  if (typeof field !== 'string' || !field) refuse('no SAMLResponse in the request');
  const b64 = (field as string).replace(/[\r\n\t ]+/g, '');
  if (b64.length > SAML_RESPONSE_MAX * 1.4) refuse('the response is too large');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) refuse('SAMLResponse is not base64');
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.from(b64, 'base64')); } catch { return refuse('the response is not UTF-8'); }
}

/** Markup that a signed SAML message never needs and that readers disagree on. */
export function checkMarkup(xml: string): void {
  // DOCTYPE and entities, comments (which split a text node in two) and CDATA.
  if (xml.includes('<!')) refuse('the XML holds a DOCTYPE, an entity, a comment or a CDATA section');
  const body = xml.replace(/^\s*<\?xml\s[^?<>]*\?>/, (decl) => {
    if (/encoding\s*=\s*["'](?!utf-8["'])/i.test(decl)) refuse('the XML is not declared as UTF-8');
    return '';
  });
  if (body.includes('<?')) refuse('the XML holds a processing instruction');
  if (!/^\s*</.test(body)) refuse('the response is not XML');
}

const elements = (n: Node): Element[] => {
  const out: Element[] = [];
  for (let c = n.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) out.push(c as Element);
  return out;
};
const is = (e: Element | null | undefined, ns: string, name: string): e is Element => !!e && e.namespaceURI === ns && e.localName === name;
const kids = (e: Element, ns: string, name: string): Element[] => elements(e).filter((c) => is(c, ns, name));
/** An attribute's value, null when it is absent (xmldom gives '' for both). */
const att = (e: Element, name: string): string | null => (e.hasAttribute(name) ? e.getAttribute(name) : null);
const textOf = (e: Element | undefined): string => (e?.textContent ?? '').trim();
function* walk(e: Element): Generator<Element> {
  yield e;
  for (const c of elements(e)) yield* walk(c);
}

function checkSignature(sig: Element): void {
  const parent = sig.parentNode as Element;
  const id = att(parent, 'ID');
  if (!id || !/^[A-Za-z_][\w.-]{0,255}$/.test(id)) refuse('the signed element has no usable ID');
  const infos = kids(sig, NS.dsig, 'SignedInfo');
  if (infos.length !== 1) refuse('a signature without exactly one SignedInfo');
  if (kids(sig, NS.dsig, 'Object').length) refuse('a signature that carries an Object');
  const [info] = infos;
  const only = (from: Element, name: string): Element => {
    const found = kids(from, NS.dsig, name);
    return found.length === 1 ? found[0] : refuse(`a signature without exactly one ${name}`);
  };
  const alg = (e: Element) => att(e, 'Algorithm') ?? '';
  if (alg(only(info, 'CanonicalizationMethod')) !== EXC_C14N) refuse('a signature with an unexpected canonicalization');
  const method = alg(only(info, 'SignatureMethod'));
  if (!SIGNATURES.has(method)) refuse(`the signature algorithm ${method.slice(0, 100)} is not accepted: set the identity provider to RSA with SHA-256`);
  const ref = only(info, 'Reference');
  if (att(ref, 'URI') !== `#${id}`) refuse('a signature that refers to another element than its own');
  const digest = alg(only(ref, 'DigestMethod'));
  if (!DIGESTS.has(digest)) refuse(`the digest algorithm ${digest.slice(0, 100)} is not accepted: set the identity provider to SHA-256`);
  const transforms = kids(only(ref, 'Transforms'), NS.dsig, 'Transform').map(alg);
  if (transforms.length < 1 || transforms.length > 2 || transforms.some((t) => t !== EXC_C14N && t !== ENVELOPED) || !transforms.includes(ENVELOPED)) refuse('a signature with unexpected transforms');
}

/** Checking a signature costs the square of the number of elements, and
 *  elements times the namespaces in scope, and anybody can send a response. So
 *  these bounds, far above a real one (an element per group, some 20
 *  namespaces), hold before any signature work. */
const MAX_ELEMENTS = 2_000;
const MAX_DEPTH = 40;
const MAX_ATTRIBUTES = 64;
const MAX_NAMESPACES = 100;

function checkIds(root: Element): void {
  const seen = new Set<string>();
  let count = 0;
  const visit = (e: Element, depth: number, outer: number): void => {
    if (++count > MAX_ELEMENTS) refuse('the message has far more elements than a SAML response needs');
    if (depth > MAX_DEPTH) refuse('the message is nested far deeper than a SAML response needs');
    if (e.attributes.length > MAX_ATTRIBUTES) refuse('an element has far more attributes than a SAML response needs');
    let namespaces = outer;
    for (let i = 0; i < e.attributes.length; i++) {
      const a = e.attributes[i];
      if (/^xmlns(:|$)/.test(a.name) && ++namespaces > MAX_NAMESPACES) refuse('the message declares far more namespaces than a SAML response needs');
      if (!/^(id|assertionid)$/i.test(a.localName ?? a.name)) continue;
      if (seen.has(a.value)) refuse('two elements with one ID');
      seen.add(a.value);
    }
    for (const c of elements(e)) visit(c, depth + 1, namespaces);
  };
  visit(root, 1, 0);
}

function checkEncrypted(enc: Element): void {
  for (const e of walk(enc)) {
    if (!is(e, NS.xenc, 'EncryptionMethod')) continue;
    const algorithm = att(e, 'Algorithm') ?? '';
    if (!is(e.parentNode as Element, NS.xenc, 'EncryptedKey')) {
      if (!CONTENT_CIPHERS.has(algorithm)) refuse(`the encryption algorithm ${algorithm.slice(0, 100)} is not accepted: set the identity provider to AES`);
      continue;
    }
    const digests = kids(e, NS.dsig, 'DigestMethod').map((d) => att(d, 'Algorithm') ?? '');
    const other = !KEY_CIPHERS.has(algorithm) ? algorithm : digests.find((d) => d !== `${NS.dsig}sha1`);
    if (other !== undefined) refuse(`the key encryption algorithm ${other.slice(0, 100)} is not accepted: set the identity provider to RSA-OAEP-MGF1P (xmlenc#rsa-oaep-mgf1p) with SHA-1`);
  }
}

/** Elements that carry a claim or a proof: each may stand in one place only. */
const CLAIMS = new Set(['Response', 'Assertion', 'EncryptedAssertion', 'Signature']);

export interface ResponseShape {
  signed: boolean;
  assertion: Element | null;
  encrypted: Element | null;
  assertionSigned: boolean;
  inResponseTo: string | null;
  destination: string | null;
  /** The status code when it is not Success, with the one nested in it. */
  failure: string | null;
}

/** Checks a parsed response against the only shape Aldine reads. */
export function checkResponseShape(doc: Document): ResponseShape {
  const root = doc.documentElement as Element;
  if (!is(root, NS.protocol, 'Response')) refuse('the message is not a SAML 2.0 Response');
  if (att(root, 'Version') !== '2.0') refuse('the response is not SAML version 2.0');
  checkIds(root);
  let assertion: Element | null = null, encrypted: Element | null = null;
  const signatures: Element[] = [];
  for (const e of walk(root)) {
    if (e === root || !CLAIMS.has(e.localName)) continue;
    const parent = e.parentNode as Element;
    if (e.localName === 'Signature') {
      if (e.namespaceURI !== NS.dsig || !(parent === root || is(parent, NS.assertion, 'Assertion'))) refuse('a signature in an unexpected place');
      signatures.push(e);
    } else if (parent !== root || e.namespaceURI !== NS.assertion || e.localName === 'Response') {
      refuse(`a ${e.localName} element in an unexpected place`);
    } else if (assertion || encrypted) {
      refuse('more than one assertion');
    } else if (e.localName === 'Assertion') assertion = e;
    else encrypted = e;
  }
  for (const s of signatures) checkSignature(s);
  const on = (e: Element | null) => signatures.filter((s) => s.parentNode === e).length;
  if (on(root) > 1 || (assertion && on(assertion) > 1)) refuse('two signatures on one element');
  if (encrypted) checkEncrypted(encrypted);
  const status = kids(root, NS.protocol, 'Status');
  const code = status.length === 1 ? kids(status[0], NS.protocol, 'StatusCode')[0] : undefined;
  if (!code) refuse('the response has no status');
  const value = att(code!, 'Value') ?? '';
  const nested = kids(code!, NS.protocol, 'StatusCode')[0];
  const last = (v: string) => v.split(':').pop()!.replace(/[^A-Za-z0-9]/g, '').slice(0, 60);
  const failure = value === 'urn:oasis:names:tc:SAML:2.0:status:Success' ? null : [last(value), nested ? last(att(nested, 'Value') ?? '') : ''].filter(Boolean).join(', ') || 'unknown';
  return {
    signed: on(root) === 1, assertion, encrypted, assertionSigned: !!assertion && on(assertion) === 1,
    inResponseTo: att(root, 'InResponseTo'), destination: att(root, 'Destination'), failure,
  };
}

/** The same checks on an assertion that was encrypted. */
export function checkAssertionShape(doc: Document): { signed: boolean } {
  const root = doc.documentElement as Element;
  if (!is(root, NS.assertion, 'Assertion')) refuse('the encrypted part is not an assertion');
  checkIds(root);
  let signed = false;
  for (const e of walk(root)) {
    if (e === root || !CLAIMS.has(e.localName)) continue;
    if (e.localName !== 'Signature' || e.namespaceURI !== NS.dsig || e.parentNode !== root || signed) refuse(`a ${e.localName} element in an unexpected place`);
    checkSignature(e);
    signed = true;
  }
  return { signed };
}

export interface AssertionFacts {
  id: string;
  issuer: string;
  nameId: string | null;
  nameIdFormat: string | null;
  nameQualifier: string | null;
  spNameQualifier: string | null;
  sessionIndex: string | null;
  inResponseTo: string;
  /** Values by attribute name, and by friendly name where no attribute has that as its name. */
  attributes: Map<string, string[]>;
}

const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;
const time = (v: string | null, what: string): number | null => {
  if (v === null) return null;
  const t = DATE.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? refuse(`${what} is not a time`) : t;
};

/**
 * Reads the assertion whose signature was verified (the verified bytes, not
 * the message) and checks every claim of the Web Browser SSO profile
 * (saml-profiles-2.0, section 4.1.4.3).
 */
export function readAssertion(doc: Document, want: { acsUrl: string; audience: string; idpEntityId: string | null; skewMs: number; authnContext?: string[]; now?: number }): AssertionFacts {
  const now = want.now ?? Date.now();
  const root = doc.documentElement as Element;
  if (!is(root, NS.assertion, 'Assertion') || att(root, 'Version') !== '2.0') refuse('the signed element is not a SAML 2.0 assertion');
  const id = att(root, 'ID');
  if (!id) refuse('the assertion has no ID');
  const issuers = kids(root, NS.assertion, 'Issuer');
  const issuer = issuers.length === 1 ? textOf(issuers[0]) : '';
  if (!issuer) refuse('the assertion does not name its issuer');
  if (want.idpEntityId && issuer !== want.idpEntityId) refuse(`the assertion was issued by ${JSON.stringify(issuer.slice(0, 200))}, not by ${want.idpEntityId}`);
  const early = (t: number | null) => t !== null && now + want.skewMs < t;
  const late = (t: number | null) => t !== null && now - want.skewMs >= t;
  const clocks = ' — check that the clocks of Aldine and the identity provider agree';

  const conditions = kids(root, NS.assertion, 'Conditions');
  if (conditions.length !== 1) refuse('the assertion has no Conditions');
  if (early(time(att(conditions[0], 'NotBefore'), 'Conditions NotBefore'))) refuse(`the assertion is not valid yet${clocks}`);
  if (late(time(att(conditions[0], 'NotOnOrAfter'), 'Conditions NotOnOrAfter'))) refuse(`the assertion has expired${clocks}`);
  const audiences = kids(conditions[0], NS.assertion, 'AudienceRestriction').map((r) => kids(r, NS.assertion, 'Audience').map(textOf));
  if (!audiences.length || !audiences.every((a) => a.includes(want.audience))) refuse(`the assertion is for ${JSON.stringify(audiences.flat().join(', ').slice(0, 300))}, not for ${want.audience}`);

  const subjects = kids(root, NS.assertion, 'Subject');
  if (subjects.length !== 1) refuse('the assertion has no single Subject');
  const bearer = kids(subjects[0], NS.assertion, 'SubjectConfirmation').filter((c) => att(c, 'Method') === BEARER).map((c) => kids(c, NS.assertion, 'SubjectConfirmationData')[0]);
  let why = 'the assertion has no bearer confirmation';
  const confirmed = bearer.find((d) => {
    if (!d) return false;
    const until = time(att(d, 'NotOnOrAfter'), 'SubjectConfirmationData NotOnOrAfter');
    if (att(d, 'Recipient') !== want.acsUrl) { why = `the assertion was sent for ${JSON.stringify((att(d, 'Recipient') ?? '').slice(0, 200))}, not for ${want.acsUrl}`; return false; }
    if (until === null) { why = 'the assertion does not say until when it may be delivered'; return false; }
    if (late(until)) { why = `the assertion was delivered too late${clocks}`; return false; }
    if (early(time(att(d, 'NotBefore'), 'SubjectConfirmationData NotBefore'))) { why = `the assertion was delivered too early${clocks}`; return false; }
    if (!att(d, 'InResponseTo')) { why = 'the assertion answers no request: start the sign-in at Aldine, not at the identity provider'; return false; }
    return true;
  });
  if (!confirmed) return refuse(why);

  const statements = kids(root, NS.assertion, 'AuthnStatement');
  if (!statements.length) refuse('the assertion does not say that the person signed in (no AuthnStatement)');
  if (statements.some((s) => late(time(att(s, 'SessionNotOnOrAfter'), 'SessionNotOnOrAfter')))) refuse(`the session at the identity provider has ended${clocks}`);
  // The request that demands it passes through the browser, often unsigned, so
  // the person can take the demand out: only the signed answer proves it was met.
  if (want.authnContext?.length) {
    const used = statements.flatMap((s) => kids(s, NS.assertion, 'AuthnContext')).flatMap((a) => kids(a, NS.assertion, 'AuthnContextClassRef')).map(textOf);
    if (!used.some((ref) => want.authnContext!.includes(ref))) refuse(`the identity provider authenticated the person with ${used.length ? JSON.stringify(used.join(', ').slice(0, 200)) : 'no stated method'}, not with one of the demanded ${want.authnContext.join(', ')}`);
  }

  const attributes = new Map<string, string[]>();
  const friendly = new Map<string, string[]>();
  for (const st of kids(root, NS.assertion, 'AttributeStatement')) {
    for (const a of kids(st, NS.assertion, 'Attribute')) {
      const values = kids(a, NS.assertion, 'AttributeValue').map(textOf).filter(Boolean);
      const add = (map: Map<string, string[]>, name: string | null) => { if (name && values.length) map.set(name, [...(map.get(name) ?? []), ...values]); };
      add(attributes, att(a, 'Name'));
      add(friendly, att(a, 'FriendlyName'));
    }
  }
  for (const [k, v] of friendly) if (!attributes.has(k)) attributes.set(k, v);

  const ids = kids(subjects[0], NS.assertion, 'NameID');
  const nameId = ids.length === 1 ? ids[0] : undefined;
  return {
    id: id!, issuer,
    nameId: nameId ? textOf(nameId) || null : null,
    nameIdFormat: nameId ? att(nameId, 'Format') : null,
    nameQualifier: nameId ? att(nameId, 'NameQualifier') : null,
    spNameQualifier: nameId ? att(nameId, 'SPNameQualifier') : null,
    sessionIndex: att(statements[0], 'SessionIndex'),
    inResponseTo: att(confirmed, 'InResponseTo')!,
    attributes,
  };
}

export interface IdpMetadata { entityId: string; ssoUrl: string; logoutUrl: string | null; certs: string[]; /** When it must no longer be trusted, null when it does not say. */ validUntil: number | null }

/** Reads one identity provider out of its metadata. */
export function readIdpMetadata(doc: Document, entityId: string | null, now = Date.now()): IdpMetadata {
  const root = doc.documentElement as Element;
  const all = [...walk(root)].filter((e) => is(e, NS.metadata, 'EntityDescriptor'));
  if (!all.length) throw new Error('it is not SAML metadata (no EntityDescriptor)');
  const idps = all.filter((e) => kids(e, NS.metadata, 'IDPSSODescriptor').length);
  const wanted = entityId ? idps.filter((e) => att(e, 'entityID') === entityId) : idps;
  if (wanted.length !== 1) {
    throw new Error(entityId ? `it has no identity provider ${entityId}` : idps.length ? `it holds ${idps.length} identity providers — name one in SAML_IDP_ENTITY_ID` : 'it describes no identity provider (no IDPSSODescriptor)');
  }
  const [e] = wanted;
  let validUntil: number | null = null;
  for (let n: Node | null = e; n && n.nodeType === 1; n = n.parentNode) {
    const until = att(n as Element, 'validUntil');
    if (until === null) continue;
    validUntil = Math.min(validUntil ?? Infinity, Date.parse(until));
    if (!(Date.parse(until) > now)) throw new Error(`it expired on ${until.slice(0, 40)} — fetch it again from the identity provider`);
  }
  const d = kids(e, NS.metadata, 'IDPSSODescriptor').find((x) => (att(x, 'protocolSupportEnumeration') ?? '').split(/\s+/).includes(NS.protocol));
  if (!d) throw new Error('its identity provider does not speak SAML 2.0');
  const redirect = (name: string) => kids(d!, NS.metadata, name).find((s) => att(s, 'Binding') === 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect');
  const sso = redirect('SingleSignOnService');
  if (!sso) throw new Error('its identity provider has no SingleSignOnService with the HTTP-Redirect binding');
  const certs = kids(d, NS.metadata, 'KeyDescriptor').filter((k) => att(k, 'use') !== 'encryption')
    .flatMap((k) => [...walk(k)].filter((x) => is(x, NS.dsig, 'X509Certificate')).map((x) => textOf(x).replace(/\s+/g, ''))).filter(Boolean);
  if (!certs.length) throw new Error('its identity provider has no signing certificate');
  return { entityId: att(e, 'entityID') ?? '', ssoUrl: att(sso, 'Location') ?? '', logoutUrl: (redirect('SingleLogoutService') && att(redirect('SingleLogoutService')!, 'Location')) || null, certs: [...new Set(certs)], validUntil };
}
