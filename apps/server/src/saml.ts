import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import { normalizeBasePath, publicAppUrl } from './config.js';
import { checkUrl, describeFetchError, readCapped } from './oidc.js';
import { getSharedRedis } from './redis.js';
import { SamlRefused, checkAssertionShape, checkMarkup, checkResponseShape, decodeResponse, readAssertion, readIdpMetadata, type AssertionFacts, type IdpMetadata } from './saml-shape.js';
import type { OAuthAttempt, OAuthProfile, OAuthProvider } from './oauth.js';

/**
 * SAML 2.0 sign-in as a service provider (Shibboleth, SimpleSAMLphp,
 * Keycloak, AD FS, Entra ID): Web Browser SSO with the request over
 * HTTP-Redirect and the response over HTTP-POST.
 *
 * node-saml with xml-crypto checks signatures and decrypts. Around it, this
 * module refuses responses that could be read in two ways (saml-shape.ts) and
 * checks the claims node-saml only logs: Recipient, Destination and that the
 * answer belongs to a request of this browser.
 *
 * The response arrives as a cross-site POST, which carries no SameSite=Lax
 * cookie. So acceptResponse() checks everything but the browser and keeps the
 * result under a one-time code; the browser is sent on to the callback every
 * provider uses, where its state cookie proves that it asked (exchange()).
 *
 * The account subject is `saml:<issuer digest>:<value>`: a value is unique
 * only at its identity provider.
 */

export const DEFAULT_SAML_LABEL = 'Single sign-on';
const TRANSIENT = 'urn:oasis:names:tc:SAML:2.0:nameid-format:transient';
const EMAIL_FORMAT = 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress';
const NAME_ID = 'nameID';
/** Subject identifiers that compare without regard to case (SAML Subject Identifier Attributes 1.0, section 3.3). */
const SUBJECT_IDS = new Set(['urn:oasis:names:tc:SAML:attribute:pairwise-id', 'urn:oasis:names:tc:SAML:attribute:subject-id', 'pairwise-id', 'subject-id']);
const CLAIM = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/';
/** Where to look when no field is named: eduPerson's OIDs, plain names, AD FS and Entra ID claims. */
const FIELDS = {
  email: ['urn:oid:0.9.2342.19200300.100.1.3', 'mail', 'email', `${CLAIM}emailaddress`],
  first: ['urn:oid:2.5.4.42', 'givenName', 'firstName', `${CLAIM}givenname`],
  last: ['urn:oid:2.5.4.4', 'sn', 'surname', 'lastName', `${CLAIM}surname`],
  display: ['urn:oid:2.16.840.1.113730.3.1.241', 'displayName', 'http://schemas.microsoft.com/identity/claims/displayname'],
  groups: ['urn:oid:1.3.6.1.4.1.5923.1.5.1.1', 'isMemberOf', 'memberOf', 'groups', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups', 'http://schemas.xmlsoap.org/claims/Group'],
};

export interface SamlConfig {
  acsUrl: string;
  metadataUrl: string;
  logoutReturnUrl: string;
  issuer: string;
  audience: string;
  /** Metadata of the identity provider, a file or an address; null with a fixed `idp`. */
  metadata: string | null;
  idpEntityId: string | null;
  idp: { ssoUrl: string; logoutUrl: string | null; certs: string[] } | null;
  privateKey: string | null;
  signingCert: string | null;
  decryptionKey: string | null;
  decryptionCert: string | null;
  signatureAlgorithm: 'sha256' | 'sha512';
  identifierFormat: string | null;
  authnContext: string[];
  forceAuthn: boolean;
  authorizeParams: Record<string, string>;
  skewMs: number;
  idField: string;
  emailField: string | null;
  firstField: string | null;
  lastField: string | null;
  groupsField: string | null;
  trustEmail: boolean;
  updateName: boolean;
  allowedGroups: string[];
  adminGroups: string[];
  adminField: { name: string; value: string } | null;
  logoutUrl: string | null;
  label: string;
}

const text = (v: string | undefined): string | null => v?.trim() || null;
const on = (v: string | undefined): boolean => /^(1|true|yes|on)$/i.test(v?.trim() ?? '');
const list = (v: string | undefined): string[] => (v ?? '').split(';').map((s) => s.trim()).filter(Boolean);

/** Certificates as PEM: one line of base64 as Overleaf wants it, several separated by commas or in a JSON array, or PEM. */
export function certificates(raw: string): string[] {
  let parts: string[];
  if (raw.trim().startsWith('[')) {
    const arr: unknown = JSON.parse(raw);
    parts = Array.isArray(arr) ? arr.map(String) : [];
  } else parts = raw.includes('-----BEGIN') ? raw.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [] : raw.split(',');
  return parts.map((p) => p.replace(/-----(BEGIN|END) CERTIFICATE-----|\\n|\s+/g, '')).filter(Boolean).map((b64) => {
    const pem = `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`;
    const key = new crypto.X509Certificate(pem).publicKey;
    if (key.asymmetricKeyType !== 'rsa' && key.asymmetricKeyType !== 'rsa-pss') throw new Error('is not an RSA certificate');
    if ((key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) throw new Error('has an RSA key shorter than 2048 bits');
    return pem;
  });
}

const files = new Map<string, string>();
/** A PEM given as such or as the path of a file. Files are read once: a changed key needs a restart. */
function pem(raw: string | undefined, name: string, kind: 'key' | 'cert', problems: string[]): string | null {
  const v = raw?.trim();
  if (!v) return null;
  let s = v.replace(/\\n/g, '\n');
  if (v.startsWith('/')) {
    try {
      s = files.get(v) ?? readFileSync(v, 'utf8');
      files.set(v, s);
    } catch (err: any) { problems.push(`${name}: cannot read ${v} (${err?.code ?? 'error'})`); return null; }
  }
  try {
    if (kind === 'cert') return certificates(s)[0] ?? null;
    crypto.createPrivateKey(s);
    return s;
  } catch (err: any) {
    problems.push(kind === 'cert' ? `${name} is not a certificate Aldine can use` : `${name} is not a private key in PEM format`);
    return null;
  }
}

function idpUrl(raw: string, name: string, problems: string[]): string {
  try { return checkUrl(raw, name, true); } catch { problems.push(`${name} must be an https:// address`); return ''; }
}

const present = (env: NodeJS.ProcessEnv): string[] => Object.keys(env).filter((k) => k.startsWith('SAML_') && env[k]?.trim()).sort();

/** The configuration with what keeps it from being used. `idpProblems` still lets the service provider's own metadata be served. */
function read(env: NodeJS.ProcessEnv): { config: SamlConfig; problems: string[]; idpProblems: string[] } | null {
  if (!present(env).length) return null;
  const problems: string[] = [], idpProblems: string[] = [];
  let base = '';
  try { base = publicAppUrl(env.ALDINE_PUBLIC_URL, normalizeBasePath(env.ALDINE_BASE_PATH, env.ALDINE_PUBLIC_URL)); } catch { /* refused at boot */ }
  // Without it the address an assertion must name would come from the request's Host header.
  if (!base) problems.push('ALDINE_PUBLIC_URL is not set');
  const issuer = text(env.SAML_ISSUER) ?? `${base}/saml/meta`;
  const metadata = text(env.SAML_IDP_METADATA);
  const entryPoint = text(env.SAML_ENTRYPOINT), cert = text(env.SAML_CERT);
  let idp: SamlConfig['idp'] = null;
  if (metadata) {
    if (!metadata.startsWith('/')) idpUrl(metadata, 'SAML_IDP_METADATA', idpProblems);
  } else if (!entryPoint && !cert) idpProblems.push('neither SAML_IDP_METADATA nor SAML_ENTRYPOINT with SAML_CERT is set');
  else if (!entryPoint || !cert) idpProblems.push(`${entryPoint ? 'SAML_CERT' : 'SAML_ENTRYPOINT'} is not set`);
  else {
    let certs: string[] = [];
    try {
      certs = certificates(cert);
      if (!certs.length) throw new Error('is empty');
    } catch (err: any) { idpProblems.push(`SAML_CERT ${/^(is|has) /.test(err?.message ?? '') ? err.message : 'is not a certificate'}: it takes the identity provider's signing certificate as one line of base64`); }
    const out = text(env.SAML_LOGOUT_URL);
    idp = { ssoUrl: idpUrl(entryPoint, 'SAML_ENTRYPOINT', idpProblems), logoutUrl: out ? idpUrl(out, 'SAML_LOGOUT_URL', idpProblems) : null, certs };
  }
  const decryptionKey = pem(env.SAML_DECRYPTION_PVK, 'SAML_DECRYPTION_PVK', 'key', problems);
  const privateKey = pem(env.SAML_PRIVATE_CERT, 'SAML_PRIVATE_CERT', 'key', problems);
  const idField = text(env.SAML_ID_FIELD) ?? NAME_ID;
  const format = text(env.SAML_IDENTIFIER_FORMAT);
  const adminField = text(env.SAML_IS_ADMIN_FIELD), adminValue = text(env.SAML_IS_ADMIN_FIELD_VALUE);
  const skew = Number(text(env.SAML_ACCEPTED_CLOCK_SKEW_MS) ?? NaN);
  let authorizeParams: Record<string, string> = {};
  const params = text(env.SAML_ADDITIONAL_AUTHORIZE_PARAMS);
  if (params) {
    try {
      authorizeParams = Object.fromEntries(Object.entries(JSON.parse(params) as object).filter((e): e is [string, string] => typeof e[1] === 'string' && !/^(SAML|RelayState|SigAlg|Signature)/i.test(e[0])));
    } catch { problems.push('SAML_ADDITIONAL_AUTHORIZE_PARAMS is not a JSON object'); }
  }
  const label = (text(env.SAML_LABEL) ?? text(env.SAML_IDENTITY_SERVICE_NAME) ?? '').replace(/^(log|sign) ?in (with|via) /i, '').slice(0, 60) || DEFAULT_SAML_LABEL;
  return {
    problems, idpProblems,
    config: {
      acsUrl: `${base}/saml/callback`, metadataUrl: `${base}/saml/meta`, logoutReturnUrl: `${base}/saml/logout/callback`,
      issuer, audience: text(env.SAML_AUDIENCE) ?? issuer,
      metadata, idpEntityId: text(env.SAML_IDP_ENTITY_ID), idp,
      privateKey, signingCert: pem(env.SAML_SIGNING_CERT, 'SAML_SIGNING_CERT', 'cert', problems),
      decryptionKey, decryptionCert: pem(env.SAML_DECRYPTION_CERT, 'SAML_DECRYPTION_CERT', 'cert', problems),
      signatureAlgorithm: text(env.SAML_SIGNATURE_ALGORITHM)?.toLowerCase() === 'sha512' ? 'sha512' : 'sha256',
      // With the person named by an attribute the NameID does not matter, and asking for a format can only fail.
      identifierFormat: format ? (/^(none|unspecified)$/i.test(format) ? null : format) : idField === NAME_ID ? EMAIL_FORMAT : null,
      authnContext: contexts(env.SAML_AUTHN_CONTEXT),
      forceAuthn: on(env.SAML_FORCE_AUTHN),
      authorizeParams,
      skewMs: Number.isFinite(skew) && skew >= 0 ? Math.min(skew, 300_000) : 60_000,
      idField,
      emailField: text(env.SAML_EMAIL_FIELD) ?? text(env.SAML_EMAIL_FIELD_NAME),
      firstField: text(env.SAML_FIRST_NAME_FIELD), lastField: text(env.SAML_LAST_NAME_FIELD),
      groupsField: text(env.SAML_GROUPS_FIELD),
      trustEmail: text(env.SAML_EMAIL_VERIFIED)?.toLowerCase() !== 'ignore',
      updateName: on(env.SAML_UPDATE_USER_DETAILS_ON_LOGIN),
      allowedGroups: list(env.SAML_ALLOWED_GROUPS), adminGroups: list(env.SAML_ADMIN_GROUPS),
      adminField: adminField && adminValue ? { name: adminField, value: adminValue } : null,
      logoutUrl: text(env.SAML_LOGOUT_URL),
      label,
    },
  };
}

function contexts(raw: string | undefined): string[] {
  const v = raw?.trim();
  if (!v) return [];
  if (v.startsWith('[')) { try { const a: unknown = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } }
  return v.split(/[\s,]+/).filter(Boolean);
}

export function samlConfig(env: NodeJS.ProcessEnv = process.env): SamlConfig | null {
  const r = read(env);
  return r && !r.problems.length && !r.idpProblems.length ? r.config : null;
}
/** Enough is set to describe this service provider, so its metadata can be handed to the identity provider first. */
export function samlServiceProvider(env: NodeJS.ProcessEnv = process.env): SamlConfig | null {
  const r = read(env);
  return r && !r.problems.length ? r.config : null;
}

/** `idp`: sign-out continues at the identity provider; anything else is `local`. */
export const samlLogoutMode = (env: NodeJS.ProcessEnv = process.env): 'local' | 'idp' => (env.SAML_LOGOUT?.trim().toLowerCase() === 'idp' ? 'idp' : 'local');

/** Boot warnings: what keeps the sign-in off, and settings that do not do what they say. */
export function samlConfigWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const r = read(env);
  if (!r) return [];
  const out = [...r.problems, ...r.idpProblems].map((p) => `[aldine] SAML sign-in is off: ${p}`);
  const say = (s: string) => out.push(`[aldine] ${s}`);
  const val = (k: string) => env[k]?.trim().toLowerCase() ?? '';
  const c = r.config;
  if (val('SAML_ACCEPTED_CLOCK_SKEW_MS').startsWith('-')) say('SAML_ACCEPTED_CLOCK_SKEW_MS=-1 would accept expired assertions, so it is ignored; using 60000');
  if (text(env.SAML_CALLBACK_URL) && c.acsUrl.startsWith('http') && text(env.SAML_CALLBACK_URL) !== c.acsUrl) say(`SAML_CALLBACK_URL is ignored: the identity provider must send people to ${c.acsUrl}`);
  if ((env.SAML_AUTHN_REQUEST_BINDING ?? '').trim().toLowerCase() === 'http-post') say('SAML_AUTHN_REQUEST_BINDING=HTTP-POST is ignored: Aldine sends its request with HTTP-Redirect');
  if (val('SAML_SIGNATURE_ALGORITHM') === 'sha1') say('SAML_SIGNATURE_ALGORITHM=sha1 is ignored: Aldine signs with SHA-256');
  if (['never', 'ifpresent', 'false'].includes((env.SAML_VALIDATE_IN_RESPONSE_TO ?? '').trim().toLowerCase())) say('SAML_VALIDATE_IN_RESPONSE_TO is ignored: an assertion must always answer a request of the same browser');
  if (text(env.SAML_IDP_METADATA) && (text(env.SAML_ENTRYPOINT) || text(env.SAML_CERT))) say('SAML_IDP_METADATA is set, so SAML_ENTRYPOINT and SAML_CERT are ignored');
  if (!!text(env.SAML_IS_ADMIN_FIELD) !== !!text(env.SAML_IS_ADMIN_FIELD_VALUE)) say('SAML_IS_ADMIN_FIELD and SAML_IS_ADMIN_FIELD_VALUE are only used together');
  if (c.privateKey && !c.signingCert) say('SAML_PRIVATE_CERT is set without SAML_SIGNING_CERT, so the metadata of this server does not name the key its requests are signed with');
  if (c.decryptionKey && !c.decryptionCert) say('SAML_DECRYPTION_PVK is set without SAML_DECRYPTION_CERT, so the metadata of this server cannot ask for encrypted assertions');
  for (const [k, v] of [['SAML_PRIVATE_CERT', c.privateKey, c.signingCert], ['SAML_DECRYPTION_PVK', c.decryptionKey, c.decryptionCert]].map(([k, key, cert]) => [k, key && cert ? new crypto.X509Certificate(cert).checkPrivateKey(crypto.createPrivateKey(key)) : true] as const)) {
    if (!v) say(`${k} does not belong to its certificate`);
  }
  if (samlLogoutMode(env) === 'idp' && c.idp && !c.idp.logoutUrl) say('SAML_LOGOUT=idp, but SAML_LOGOUT_URL is not set; sign-out ends the Aldine session only');
  if (c.authnContext.length && !c.privateKey) say('SAML_AUTHN_CONTEXT is set without SAML_PRIVATE_CERT, so the request for it is not signed. Aldine refuses answers that do not meet it either way');
  if (c.forceAuthn && !c.privateKey) say('SAML_FORCE_AUTHN is set without SAML_PRIVATE_CERT, so the request is not signed and whoever signs in can take the demand out of it');
  const ev = val('SAML_EMAIL_VERIFIED');
  if (ev && ev !== 'trust' && ev !== 'ignore') say(`SAML_EMAIL_VERIFIED=${JSON.stringify(ev.slice(0, 40))} is neither "trust" nor "ignore"; using "trust"`);
  return out;
}

export function samlBootLine(env: NodeJS.ProcessEnv = process.env): string | null {
  const c = samlConfig(env);
  if (!c) return null;
  const groups = c.allowedGroups.length ? ` groups=${c.allowedGroups.join(';')}` : '';
  return `[aldine] SAML sign-in: identity provider ${c.metadata ?? c.idp!.ssoUrl}, this server's metadata ${c.metadataUrl} (entity ID ${c.issuer})${c.decryptionKey ? ', encrypted assertions' : ''}${groups}${samlLogoutMode(env) === 'idp' ? ' logout=idp' : ''}`;
}

/** Whether the identity provider decides who is an administrator. */
export const samlNamesAdmins = (env: NodeJS.ProcessEnv = process.env): boolean => {
  const c = samlConfig(env);
  return !!c && (c.adminGroups.length > 0 || !!c.adminField);
};

// ---------- the library ----------

type NodeSaml = typeof import('@node-saml/node-saml');
type NodeSamlXml = typeof import('@node-saml/node-saml/lib/xml.js');
let library: Promise<[NodeSaml, NodeSamlXml]> | null = null;
async function nodeSaml(): Promise<[NodeSaml, NodeSamlXml]> {
  library ??= Promise.all([import('@node-saml/node-saml'), import('@node-saml/node-saml/lib/xml.js')]);
  try { return await library; } catch {
    library = null;
    console.error('[aldine] SAML sign-in is configured but @node-saml/node-saml is not installed');
    throw new Error('it is not set up completely on this server');
  }
}

// ---------- the identity provider's metadata ----------

const METADATA_TIMEOUT_MS = 5_000;
const METADATA_TTL_MS = 60 * 60 * 1000;
const FILE_TTL_MS = 60 * 1000;
const RETRY_MS = 15_000;
interface Cached { key: string; value?: IdpMetadata; valueAt: number; error?: Error; errorAt: number; pending?: Promise<IdpMetadata> }
let cached: Cached | null = null;
/** Drops what was read; tests switch identity providers between cases. */
export function resetSamlCache(): void { cached = null; files.clear(); }

async function loadMetadata(where: string, entityId: string | null): Promise<IdpMetadata> {
  const [, xml] = await nodeSaml();
  let body: string;
  if (where.startsWith('/')) {
    try { body = await fs.readFile(where, 'utf8'); } catch (err: any) { throw new Error(`the identity provider's metadata ${where} cannot be read (${err?.code ?? 'error'})`); }
  } else {
    const url = checkUrl(where, 'metadata address', true);
    let res: Response;
    try { res = await fetch(url, { signal: AbortSignal.timeout(METADATA_TIMEOUT_MS), redirect: 'error' }); } catch (err) {
      throw new Error(`the identity provider's metadata at ${where}: the server ${describeFetchError(err, METADATA_TIMEOUT_MS)}`);
    }
    if (!res.ok) throw new Error(`the identity provider's metadata at ${where} was answered with ${res.status}`);
    body = (await readCapped(res)).toString('utf8');
  }
  try {
    if (/<!(DOCTYPE|ENTITY)/i.test(body)) throw new Error('it holds a DOCTYPE');
    const m = readIdpMetadata(await xml.parseDomFromString(body.replace(/^\ufeff/, '')), entityId);
    const local = !where.startsWith('/') && new URL(where).protocol === 'http:';
    return { ...m, ssoUrl: checkUrl(m.ssoUrl, 'sign-on address', local || where.startsWith('/')), logoutUrl: m.logoutUrl ? checkUrl(m.logoutUrl, 'sign-out address', local || where.startsWith('/')) : null, certs: certificates(m.certs.join(',')) };
  } catch (err: any) {
    throw new Error(`the identity provider's metadata ${where} cannot be used: ${err?.message ?? err}`);
  }
}

/** The identity provider, from its metadata (kept for an hour, and past that while it cannot be fetched, but never past its validUntil) or from the settings. */
export async function identityProvider(c: SamlConfig): Promise<IdpMetadata> {
  if (c.idp) return { entityId: c.idpEntityId ?? '', validUntil: null, ...c.idp };
  const key = JSON.stringify([c.metadata, c.idpEntityId]);
  const now = Date.now();
  let e = cached?.key === key ? cached : null;
  const ttl = c.metadata!.startsWith('/') ? FILE_TTL_MS : METADATA_TTL_MS;
  if (e?.value?.validUntil && e.value.validUntil <= now) {
    console.error(`[aldine] SAML: the identity provider's metadata ${c.metadata} expired on ${new Date(e.value.validUntil).toISOString()}. SAML sign-in is refused until newer metadata can be read there`);
    e.value = undefined;
  }
  if (e?.value && now - e.valueAt < ttl) return e.value;
  if (e?.pending) return e.value ?? e.pending;
  if (e?.error && now - e.errorAt < RETRY_MS) {
    if (e.value) return e.value;
    throw e.error;
  }
  if (!e) cached = e = { key, valueAt: 0, errorAt: 0 };
  const entry = e;
  entry.pending = loadMetadata(c.metadata!, c.idpEntityId).then(
    (value) => { entry.value = value; entry.valueAt = Date.now(); entry.error = undefined; entry.pending = undefined; return value; },
    (error: Error) => { entry.error = error; entry.errorAt = Date.now(); entry.pending = undefined; throw error; },
  );
  if (entry.value) {
    entry.pending.catch((err: Error) => console.warn(`[aldine] SAML metadata refresh failed, still using the last good one${entry.value?.validUntil ? ` until ${new Date(entry.value.validUntil).toISOString()}` : ''}: ${err.message}`));
    return entry.value;
  }
  return entry.pending;
}

// ---------- what is remembered for a while: assertions seen, results on their way ----------

const MAX_ENTRIES = 20_000;
const memory = new Map<string, { value: string; until: number }>();
function sweep(now: number): void {
  for (const [k, v] of memory) if (v.until <= now) memory.delete(k);
}
/** Stores `value` unless the key is there. Shared through Redis when it is
 *  configured: every node must see an assertion another one has accepted, so
 *  a failing Redis refuses the sign-in rather than answer from one node. */
async function saveOnce(key: string, value: string, until: number): Promise<boolean> {
  const now = Date.now();
  const ttl = Math.max(1000, until - now);
  const redis = getSharedRedis();
  if (redis) return (await redis.eval(`return redis.call('SET', KEYS[1], ARGV[1], 'NX', 'PX', ARGV[2]) and 1 or 0`, 1, `saml:${key}`, value, Math.ceil(ttl))) === 1;
  if (memory.size >= MAX_ENTRIES / 2) sweep(now);
  if (memory.size >= MAX_ENTRIES) throw new Error('too many sign-ins are under way');
  const there = memory.get(key);
  if (there && there.until > now) return false;
  memory.set(key, { value, until: now + ttl });
  return true;
}
async function takeOnce(key: string): Promise<string | null> {
  const redis = getSharedRedis();
  if (redis) {
    const v = await redis.eval(`local v = redis.call('GET', KEYS[1]); redis.call('DEL', KEYS[1]); return v`, 1, `saml:${key}`);
    return typeof v === 'string' ? v : null;
  }
  const v = memory.get(key);
  memory.delete(key);
  return v && v.until > Date.now() ? v.value : null;
}
setInterval(() => sweep(Date.now()), 300_000).unref?.();

// ---------- requests ----------

/** The request's ID, which the answer must name. Derived from the secret in
 *  the browser's state cookie, so nothing has to be stored between the two. */
export const requestId = (attempt: OAuthAttempt): string => `_${attempt.nonce}`;

async function client(c: SamlConfig, idp: IdpMetadata, id?: string) {
  const [lib] = await nodeSaml();
  return new lib.SAML({
    callbackUrl: c.acsUrl,
    entryPoint: idp.ssoUrl,
    issuer: c.issuer,
    audience: c.audience,
    idpCert: idp.certs,
    ...(idp.entityId ? { idpIssuer: idp.entityId } : {}),
    ...(c.privateKey ? { privateKey: c.privateKey } : {}),
    ...(c.decryptionKey ? { decryptionPvk: c.decryptionKey } : {}),
    signatureAlgorithm: c.signatureAlgorithm,
    digestAlgorithm: c.signatureAlgorithm,
    identifierFormat: c.identifierFormat,
    disableRequestedAuthnContext: !c.authnContext.length,
    ...(c.authnContext.length ? { authnContext: c.authnContext } : {}),
    forceAuthn: c.forceAuthn,
    additionalAuthorizeParams: c.authorizeParams,
    acceptedClockSkewMs: c.skewMs,
    // Shibboleth signs the response and encrypts the assertion, others sign the
    // assertion alone. With both off the library still demands one valid signature.
    wantAssertionsSigned: false,
    wantAuthnResponseSigned: false,
    // The library would store request IDs on one node; exchange() compares the ID with the browser's own.
    validateInResponseTo: lib.ValidateInResponseTo.never,
    ...(idp.logoutUrl ? { logoutUrl: idp.logoutUrl } : {}),
    ...(id ? { generateUniqueId: () => id } : {}),
  });
}

/** Asks for the ID in the words of the SAML V2.0 Subject Identifier Attributes
 *  Profile, which Shibboleth's own release rules follow. */
const subjectIdRequest = (value: string): string => '<Extensions><mdattr:EntityAttributes xmlns:mdattr="urn:oasis:names:tc:SAML:metadata:attribute" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">'
  + `<saml:Attribute Name="urn:oasis:names:tc:SAML:profiles:subject-id:req" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:uri"><saml:AttributeValue>${value}</saml:AttributeValue></saml:Attribute></mdattr:EntityAttributes></Extensions>`;

/** This server's metadata, for the identity provider's administrator. */
export async function serviceProviderMetadata(c: SamlConfig): Promise<string> {
  const [lib] = await nodeSaml();
  const xml = lib.generateServiceProviderMetadata({
    issuer: c.issuer, callbackUrl: c.acsUrl, identifierFormat: c.identifierFormat,
    ...(samlLogoutMode() === 'idp' ? { logoutCallbackUrl: c.logoutReturnUrl } : {}),
    wantAssertionsSigned: true,
    ...(c.decryptionKey && c.decryptionCert ? { decryptionPvk: c.decryptionKey, decryptionCert: c.decryptionCert } : {}),
    ...(c.privateKey && c.signingCert ? { privateKey: c.privateKey, publicCerts: c.signingCert, signatureAlgorithm: c.signatureAlgorithm, digestAlgorithm: c.signatureAlgorithm } : {}),
  });
  const wanted = c.idField === 'urn:oasis:names:tc:SAML:attribute:pairwise-id' ? 'pairwise-id' : c.idField === 'urn:oasis:names:tc:SAML:attribute:subject-id' ? 'subject-id' : null;
  // The library names neither the key encryption it can read nor the binding of the sign-out Aldine sends.
  return xml
    .replace(/(<EntityDescriptor\b[^>]*>)/, (tag) => tag + (wanted ? subjectIdRequest(wanted) : ''))
    .replace(/(<EncryptionMethod\b)/, '<EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p"/>$1')
    .replace(/(<SingleLogoutService Binding="urn:oasis:names:tc:SAML:2\.0:bindings:)HTTP-POST"/, '$1HTTP-Redirect"');
}

// ---------- the response ----------

/** What a response's sender is told: which check failed goes to the log only. */
export class SamlFailed extends Error {}
const NOT_ACCEPTED = 'the identity provider\'s answer was not accepted. Try again; if it keeps failing, tell the administrator of this server, whose log has the reason';

/** Checks a response in full, but for which browser it belongs to. Exported for tests. */
export async function verifyResponse(field: unknown, c: SamlConfig): Promise<AssertionFacts> {
  const idp = await identityProvider(c);
  const [, xml] = await nodeSaml();
  const raw = decodeResponse(field);
  checkMarkup(raw);
  const doc = await xml.parseDomFromString(raw).catch(() => { throw new SamlRefused('the response is not well-formed XML'); });
  const shape = checkResponseShape(doc);
  if (shape.failure) {
    // Unsigned as often as not: it only ends an attempt, so nobody gains from forging it.
    throw new SamlRefused(`the identity provider refused the sign-in (${shape.failure})${shape.failure.includes('InvalidNameIDPolicy') ? ' — it does not know the NameID format asked for; set SAML_IDENTIFIER_FORMAT=none and name an attribute in SAML_ID_FIELD' : ''}`);
  }
  if (!shape.assertion && !shape.encrypted) throw new SamlRefused('the response holds no assertion');
  // A signature that is there must hold, also where another one would do.
  if (shape.signed && xml.getVerifiedXml(raw, doc.documentElement, idp.certs) === null) throw new SamlRefused('the signature of the response does not match the identity provider\'s certificate');
  if (shape.assertionSigned && xml.getVerifiedXml(raw, shape.assertion!, idp.certs) === null) throw new SamlRefused('the signature of the assertion does not match the identity provider\'s certificate');
  let signed = shape.signed || shape.assertionSigned;
  if (shape.encrypted) {
    if (!c.decryptionKey) throw new SamlRefused('the assertion is encrypted, but SAML_DECRYPTION_PVK is not set');
    const plain = await xml.decryptXml(shape.encrypted.toString(), c.decryptionKey).catch(() => { throw new SamlRefused('the assertion cannot be decrypted with SAML_DECRYPTION_PVK'); });
    checkMarkup(plain);
    const inner = await xml.parseDomFromString(plain).catch(() => { throw new SamlRefused('the decrypted assertion is not well-formed XML'); });
    const innerShape = checkAssertionShape(inner);
    if (innerShape.signed && xml.getVerifiedXml(plain, inner.documentElement, idp.certs) === null) throw new SamlRefused('the signature of the encrypted assertion does not match the identity provider\'s certificate');
    signed ||= innerShape.signed;
  }
  if (!signed) throw new SamlRefused('neither the response nor the assertion is signed');
  if (shape.destination !== null && shape.destination !== c.acsUrl) throw new SamlRefused(`the response was sent to ${JSON.stringify(shape.destination.slice(0, 200))}, not to ${c.acsUrl}`);

  let verified: string;
  try {
    const { profile } = await (await client(c, idp)).validatePostResponseAsync({ SAMLResponse: Buffer.from(raw).toString('base64') });
    if (!profile?.getAssertionXml) throw new Error('no assertion');
    verified = profile.getAssertionXml();
  } catch (err: any) { throw err instanceof SamlRefused ? err : new SamlRefused(String(err?.message ?? err)); }
  const facts = readAssertion(await xml.parseDomFromString(verified), { acsUrl: c.acsUrl, audience: c.audience, idpEntityId: idp.entityId || null, skewMs: c.skewMs, authnContext: c.authnContext });
  if (shape.inResponseTo !== null && shape.inResponseTo !== facts.inResponseTo) throw new SamlRefused('the response and its assertion answer different requests');
  // An assertion is good for one sign-in while it is valid; the library's age limits bound how long that is.
  const seen = `seen:${crypto.createHash('sha256').update(JSON.stringify([facts.issuer, facts.id])).digest('base64url')}`;
  if (!(await saveOnce(seen, '1', Date.now() + REPLAY_MS))) throw new SamlRefused('the assertion was used before');
  return facts;
}
/** Longer than any request can stay open (the state cookie's ten minutes) with the greatest skew on both sides. */
const REPLAY_MS = 60 * 60 * 1000;

const clean = (s: string | undefined | null, max: number) => (s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

/** The account subject for an identity at one identity provider. */
export function samlSubject(issuer: string, value: string): string {
  return `saml:${crypto.createHash('sha256').update(issuer).digest('base64url').slice(0, 16)}:${value}`;
}

/** Throws unless the person may use this instance; gives their profile. Exported for tests. */
export function profileFromAssertion(f: AssertionFacts, c: SamlConfig): OAuthProfile {
  const all = (name: string): string[] => (name.toLowerCase() === 'nameid' ? (f.nameId ? [f.nameId] : []) : f.attributes.get(name) ?? []);
  const first = (field: string | null, fallback: string[]): string => {
    for (const n of field ? [field] : fallback) { const v = all(n)[0]; if (v) return v; }
    return '';
  };
  const ids = all(c.idField);
  if (c.idField === NAME_ID && f.nameId && f.nameIdFormat === TRANSIENT) {
    console.warn('[aldine] SAML: the identity provider sends a transient NameID, which is new at every sign-in. Name an attribute that stays in SAML_ID_FIELD, such as urn:oasis:names:tc:SAML:attribute:pairwise-id');
    throw new SamlFailed('the identity provider did not say who you are in a way that lasts. Tell the administrator of this server, whose log has the details');
  }
  if (ids.length !== 1 || ids[0].length > 512 || /[\u0000-\u001f\u007f]/.test(ids[0])) {
    console.warn(`[aldine] SAML: the assertion has ${ids.length ? 'more than one value or an unusable one' : 'no value'} for ${c.idField} (SAML_ID_FIELD). It has: ${[...f.attributes.keys()].map((k) => JSON.stringify(k.slice(0, 100))).join(', ') || 'no attributes'}`);
    throw new SamlFailed('the identity provider did not say who you are. Tell the administrator of this server, whose log has the details');
  }
  const id = SUBJECT_IDS.has(c.idField) ? ids[0].toLowerCase() : ids[0];

  const groups = c.groupsField ? all(c.groupsField) : FIELDS.groups.flatMap(all);
  if (c.allowedGroups.length && !groups.some((g) => c.allowedGroups.includes(g))) throw new SamlFailed('your account is not in a group that may use this Aldine instance — ask the administrator for access');
  const namesAdmins = c.adminGroups.length > 0 || !!c.adminField;
  const admin = groups.some((g) => c.adminGroups.includes(g)) || (!!c.adminField && all(c.adminField.name).includes(c.adminField.value));

  const nameIdMail = f.nameIdFormat === EMAIL_FORMAT || !f.nameIdFormat || f.nameIdFormat.endsWith(':unspecified') ? f.nameId ?? '' : '';
  const mail = clean(first(c.emailField, FIELDS.email) || (c.emailField ? '' : nameIdMail), 254);
  const email = c.trustEmail && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail) ? mail : null;
  const parts = [first(c.firstField, FIELDS.first), first(c.lastField, FIELDS.last)].map((s) => clean(s, 100)).filter(Boolean);
  const display = clean(first(null, FIELDS.display), 100);
  const name = (c.firstField || c.lastField ? parts.join(' ') || display : display || parts.join(' ')) || (email ? email.split('@')[0] : '') || id;
  return {
    email, name: clean(name, 100), subject: samlSubject(f.issuer, id),
    ...(namesAdmins ? { admin } : {}), ...(c.updateName ? { updateName: true } : {}),
    ...(samlLogoutMode() === 'idp' && f.nameId ? { idToken: logoutHint(f) } : {}),
  };
}

// ---------- sign-out at the identity provider ----------

const HINT = 'saml.';
/** What a sign-out request must name, kept with the session where an OpenID Connect sign-in keeps its ID token. */
function logoutHint(f: AssertionFacts): string {
  return HINT + Buffer.from(JSON.stringify({ iss: f.issuer, id: f.nameId, f: f.nameIdFormat, q: f.nameQualifier, sq: f.spNameQualifier, s: f.sessionIndex })).toString('base64url');
}
export const isSamlHint = (idToken: string): boolean => idToken.startsWith(HINT);

/** Where the browser goes after signing out of a session that began with SAML, or null when sign-out stays here. */
export async function samlLogoutRedirect(hint: string): Promise<string | null> {
  const c = samlConfig();
  if (!c || samlLogoutMode() !== 'idp' || !isSamlHint(hint)) return null;
  try {
    const h = JSON.parse(Buffer.from(hint.slice(HINT.length), 'base64url').toString('utf8'));
    const idp = await identityProvider(c);
    if (!idp.logoutUrl || (idp.entityId && h.iss !== idp.entityId)) return null;
    return await (await client(c, idp)).getLogoutUrlAsync({ issuer: h.iss, nameID: h.id, nameIDFormat: h.f ?? undefined, nameQualifier: h.q ?? undefined, spNameQualifier: h.sq ?? undefined, sessionIndex: h.s ?? undefined } as any, '', {});
  } catch (err: any) {
    console.warn(`[aldine] SAML sign-out at the identity provider failed: ${err?.message ?? err}`);
    return null;
  }
}

// ---------- the provider ----------

const RESULT_MS = 2 * 60 * 1000;

/** The POST from the identity provider: checks it and gives the one-time code the browser takes to the callback. */
export async function acceptResponse(field: unknown): Promise<string> {
  const c = samlConfig();
  if (!c) throw new SamlFailed('it is not configured');
  let facts: AssertionFacts;
  try { facts = await verifyResponse(field, c); } catch (err: any) {
    console.warn(`[aldine] SAML sign-in refused: ${String(err?.message ?? err).slice(0, 500)}`);
    throw new SamlFailed(NOT_ACCEPTED);
  }
  const profile = profileFromAssertion(facts, c);
  const code = crypto.randomBytes(24).toString('base64url');
  await saveOnce(`result:${code}`, JSON.stringify({ profile, inResponseTo: facts.inResponseTo }), Date.now() + RESULT_MS);
  return code;
}

export const saml: OAuthProvider = {
  id: 'saml',
  get label() { return samlConfig()?.label ?? DEFAULT_SAML_LABEL; },
  configured: () => samlConfig() !== null,
  async authorizeUrl(state, _redirectUri, attempt) {
    const c = samlConfig()!;
    return (await client(c, await identityProvider(c), requestId(attempt))).getAuthorizeUrlAsync(state, undefined, {});
  },
  async exchange(code, _redirectUri, attempt) {
    const v = await takeOnce(`result:${code}`);
    if (!v) throw new Error('this sign-in was used or has expired — please try again');
    const { profile, inResponseTo } = JSON.parse(v) as { profile: OAuthProfile; inResponseTo: string };
    const a = Buffer.from(inResponseTo), b = Buffer.from(requestId(attempt));
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      console.warn('[aldine] SAML sign-in refused: the assertion answers a request of another browser');
      throw new Error('the answer belongs to another sign-in — please try again');
    }
    return profile;
  },
};
