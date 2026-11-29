/**
 * Mock of zotero.org's OAuth 1.0a key exchange (/oauth/request, /oauth/authorize,
 * /oauth/access) and key deletion (DELETE /keys/<key>), shared by the e2e mock
 * (mock-zotero.mjs) and the server unit tests. Signatures are checked with an
 * implementation of RFC 5849 written here, independent of the server's, so a
 * signing bug fails the handshake instead of passing on both sides.
 *
 * The authorize page is plain HTML with "Approve" and "Cancel" links, which
 * return to the callback with and without a verifier. GET /__zotero-oauth
 * reports what the mock saw (the last authorize query, revocations).
 */
import crypto from 'node:crypto';

export const OAUTH_CLIENT_KEY = 'aldine-test-client';
export const OAUTH_CLIENT_SECRET = 'aldine-test-secret';
/** The first key an exchange hands out; the next ones are `oauth-key-456-2`, `-3`, … */
export const OAUTH_KEY = 'oauth-key-456';

const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

function sign(method, url, params, consumerSecret, tokenSecret) {
  const pairs = Object.entries(params).filter(([k]) => k !== 'oauth_signature').map(([k, v]) => [enc(k), enc(v)])
    .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`);
  const base = `${method}&${enc(url)}&${enc(pairs.join('&'))}`;
  return crypto.createHmac('sha1', `${enc(consumerSecret)}&${enc(tokenSecret)}`).update(base).digest('base64');
}

const readBody = (req) => new Promise((resolve) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => resolve(raw));
});

/** `origin`: the mock's own http://host:port, which the signature covers. */
export function createZoteroOAuthMock({ userID = 777, username = 'testuser' } = {}) {
  const pending = new Map(); // request token -> { secret, callback, verifier }
  const seen = { authorize: null, requests: 0, exchanges: 0, revoked: 0, badSignatures: 0 };
  const active = new Set();
  let issued = 0;
  /** The key the last exchange handed out. */
  const lastKey = () => (issued ? `${OAUTH_KEY}${issued > 1 ? `-${issued}` : ''}` : null);

  const check = (req, origin, params, tokenSecret) => {
    const ok = params.oauth_consumer_key === OAUTH_CLIENT_KEY && params.oauth_signature_method === 'HMAC-SHA1'
      && params.oauth_signature === sign(req.method, `${origin}${new URL(req.url, origin).pathname}`, params, OAUTH_CLIENT_SECRET, tokenSecret);
    if (!ok) seen.badSignatures++;
    return ok;
  };

  return {
    seen,
    /** Whether `key` is the exchanged key and still valid. */
    accepts: (key) => active.has(key),
    lastKey: () => lastKey(),
    access: { user: { library: true, notes: false, write: false }, groups: { all: { library: true, write: false } } },
    userID,
    username,
    /** Answers the request when it is one of the mock's; returns false otherwise. */
    async handle(req, res, origin) {
      const url = new URL(req.url, origin);
      const form = (code, body) => { res.writeHead(code, { 'content-type': 'application/x-www-form-urlencoded' }); res.end(new URLSearchParams(body).toString()); };
      if (url.pathname === '/__zotero-oauth') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ...seen, activeKeys: [...active], lastKey: lastKey() }));
        return true;
      }
      if (url.pathname === '/oauth/request' && req.method === 'POST') {
        const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
        if (!check(req, origin, params, '')) { form(401, { oauth_problem: 'signature_invalid' }); return true; }
        const token = crypto.randomBytes(8).toString('hex');
        pending.set(token, { secret: crypto.randomBytes(8).toString('hex'), callback: params.oauth_callback, verifier: crypto.randomBytes(6).toString('hex') });
        seen.requests++;
        form(200, { oauth_token: token, oauth_token_secret: pending.get(token).secret, oauth_callback_confirmed: 'true' });
        return true;
      }
      if (url.pathname === '/oauth/authorize' && req.method === 'GET') {
        const p = pending.get(url.searchParams.get('oauth_token') || '');
        seen.authorize = Object.fromEntries(url.searchParams);
        if (!p) { res.writeHead(400, { 'content-type': 'text/plain' }); res.end('unknown token'); return true; }
        const back = (extra) => `${p.callback}${p.callback.includes('?') ? '&' : '?'}${new URLSearchParams({ oauth_token: url.searchParams.get('oauth_token'), ...extra })}`;
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(`<!doctype html><title>Mock Zotero</title><h1>Allow ${String(url.searchParams.get('name') || '').replace(/[<>&"]/g, '')} to read your library?</h1>`
          + `<a data-testid="mock-zotero-approve" href="${back({ oauth_verifier: p.verifier })}">Approve</a> `
          + `<a data-testid="mock-zotero-cancel" href="${back({})}">Cancel</a>`);
        return true;
      }
      if (url.pathname === '/oauth/access' && req.method === 'POST') {
        const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
        const p = pending.get(params.oauth_token || '');
        if (!p || !check(req, origin, params, p.secret)) { form(401, { oauth_problem: 'signature_invalid' }); return true; }
        if (params.oauth_verifier !== p.verifier) { form(401, { oauth_problem: 'verifier_invalid' }); return true; }
        pending.delete(params.oauth_token);
        issued++;
        const key = lastKey();
        active.add(key);
        seen.exchanges++;
        form(200, { oauth_token: key, oauth_token_secret: key, userID: String(userID), username });
        return true;
      }
      if (url.pathname.startsWith('/keys/') && req.method === 'DELETE' && url.pathname !== '/keys/current') {
        const key = decodeURIComponent(url.pathname.slice('/keys/'.length));
        if (!active.has(key)) return false;
        if (req.headers['zotero-api-key'] !== key) { res.writeHead(403); res.end(); return true; }
        active.delete(key);
        seen.revoked++;
        res.writeHead(204); res.end();
        return true;
      }
      return false;
    },
  };
}
