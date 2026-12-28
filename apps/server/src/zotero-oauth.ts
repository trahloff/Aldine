import crypto from 'node:crypto';
import { config, publicAppUrl } from './config.js';
import { outsideFetch, outsideOff } from './outside.js';

const fetch = outsideFetch('Zotero');

/**
 * Zotero's OAuth 1.0a key exchange (zotero.org/support/dev/web_api/v3/oauth):
 * the handshake only hands over an ordinary API key, which afterwards is used
 * like a pasted one. Needs a client registered at zotero.org/oauth/apps; the
 * env is read per call so an instance without it simply offers the paste flow.
 */

const base = () => (process.env.ZOTERO_OAUTH_BASE || 'https://www.zotero.org').replace(/\/+$/, '');
const clientKey = () => process.env.ZOTERO_OAUTH_CLIENT_KEY || '';
const clientSecret = () => process.env.ZOTERO_OAUTH_CLIENT_SECRET || '';

/**
 * The callback's origin: ALDINE_PUBLIC_URL only, never the request's Host or
 * X-Forwarded-Host. Those are the requester's to choose, and a callback on
 * another origin would hand that origin the verifier for someone else's key.
 */
export function publicOrigin(): string {
  return publicAppUrl(process.env.ALDINE_PUBLIC_URL, config.basePath);
}

/** The client is registered and the server knows its own public URL. */
export function configured(): boolean {
  return !!(clientKey() && clientSecret() && publicOrigin()) && !outsideOff();
}

/** RFC 3986 percent-encoding, which OAuth 1.0a signs over (encodeURIComponent leaves !'()* alone). */
export function percent(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * HMAC-SHA1 signature of a request (RFC 5849 §3.4). `params`: every oauth_*
 * parameter plus the query and form-body parameters; `url` without its query.
 */
export function signature(method: string, url: string, params: Record<string, string>, consumerSecret: string, tokenSecret = ''): string {
  const normalized = Object.entries(params)
    .map(([k, v]) => [percent(k), percent(v)])
    .sort(([ak, av], [bk, bv]) => (ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&');
  const baseString = [method.toUpperCase(), percent(url), percent(normalized)].join('&');
  return crypto.createHmac('sha1', `${percent(consumerSecret)}&${percent(tokenSecret)}`).update(baseString).digest('base64');
}

export class ZoteroOAuthError extends Error {}

/** A signed form POST to one of Zotero's OAuth endpoints; the answer is form-encoded. */
async function signedPost(path: string, extra: Record<string, string>, tokenSecret = ''): Promise<URLSearchParams> {
  const url = `${base()}${path}`;
  const params: Record<string, string> = {
    oauth_consumer_key: clientKey(),
    oauth_nonce: crypto.randomBytes(16).toString('hex'),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(Math.floor(Date.now() / 1000)),
    oauth_version: '1.0',
    ...extra,
  };
  params.oauth_signature = signature('POST', url, params, clientSecret(), tokenSecret);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ZoteroOAuthError('Zotero could not be reached. Try again in a moment.');
  }
  const text = await res.text().catch(() => '');
  // Zotero's error bodies are short form-encoded `oauth_problem=…` lines; the
  // problem name is safe to show, the rest of the body is not repeated.
  const problem = /oauth_problem=([a-z_]{1,40})/.exec(text)?.[1];
  if (!res.ok) throw new ZoteroOAuthError(`Zotero refused the request (${problem ?? `HTTP ${res.status}`}).`);
  return new URLSearchParams(text);
}

/** Step 1: a temporary token Zotero will ask the person to approve. */
export async function requestToken(callback: string): Promise<{ token: string; secret: string }> {
  const body = await signedPost('/oauth/request', { oauth_callback: callback });
  const token = body.get('oauth_token');
  const secret = body.get('oauth_token_secret');
  if (!token || !secret) throw new ZoteroOAuthError('Zotero answered without a request token.');
  return { token, secret };
}

/**
 * Step 2: where the browser goes. The extra parameters prefill Zotero's key
 * form: read access to the personal library and to every group, nothing
 * more, since Aldine only exports and searches.
 */
export function authorizeUrl(token: string, keyName: string): string {
  return `${base()}/oauth/authorize?${keyFormParams(keyName, { oauth_token: token })}`;
}

/** The key form's permission parameters, shared by the OAuth consent and the manual key link. */
export function keyFormParams(keyName: string, extra: Record<string, string> = {}): string {
  return new URLSearchParams({
    ...extra,
    name: keyName,
    library_access: '1',
    notes_access: '0',
    write_access: '0',
    all_groups: 'read',
  }).toString();
}

/** Step 3: the approved token and its verifier for the key. Zotero's token secret is the API key. */
export async function accessToken(token: string, tokenSecret: string, verifier: string): Promise<{ key: string; userID: number }> {
  const body = await signedPost('/oauth/access', { oauth_token: token, oauth_verifier: verifier }, tokenSecret);
  const key = body.get('oauth_token_secret');
  const userID = Number(body.get('userID'));
  if (!key || !Number.isInteger(userID) || userID <= 0) throw new ZoteroOAuthError('Zotero answered without a key.');
  return { key, userID };
}
