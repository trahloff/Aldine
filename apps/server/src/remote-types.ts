/**
 * Remote git hosting providers (GitHub, GitLab, Gitea/Forgejo). A provider is a thin REST
 * client plus the two facts git needs: how to put a token into a clone URL
 * and what the host calls a change request. Everything git-side lives in
 * gitops and is provider-neutral; everything user-facing (which provider a
 * project is linked to) is stored on the project, never taken from a request.
 */
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { addressBlocked } from './oauth/cimd.js';
import { outsideOff } from './outside.js';

export type RemoteProviderId = 'github' | 'gitlab' | 'gitea';

export interface RemoteRepo {
  /** Opaque path on the host: `owner/repo` on GitHub, `group/sub/project` on GitLab. */
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  /** Credential-free https clone URL (a file:// URL in tests). */
  cloneUrl: string;
  updatedAt: string;
}

/** Somewhere Publish can create a repository: the account itself, or an organisation (GitHub, Gitea) or group (GitLab) it belongs to. */
export interface RemoteOwner { path: string; kind: 'user' | 'org' | 'group' }

/** Per-user token, kept in the secrets DataStore. `baseUrl` is set for a self-hosted GitLab and for every Gitea/Forgejo instance. */
export interface RemoteConnection { token: string; login: string; name?: string; baseUrl?: string }

export class RemoteApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export interface RemoteProvider {
  id: RemoteProviderId;
  label: string;
  changeRequestLabel: 'pull request' | 'merge request';
  /** Whether the host is a self-hostable product (the connect UI offers a base URL field). */
  selfHosted: boolean;
  /** The host has no canonical instance: a token connect must name one (Gitea/Forgejo). */
  baseUrlRequired?: boolean;
  /** A public instance the connect error names when the URL is missing (hosts with `baseUrlRequired`). */
  baseUrlExample?: string;
  /** The scopes a token needs, as the connect error names them ("repo scope"). */
  tokenScopeHint: string;
  /** What a repository path looks like on this host, as the import error states it. */
  pathHint: string;
  oauthEnabled(): boolean;
  connectUrl(state: string, redirectUri: string): string;
  exchangeCode(code: string, redirectUri: string): Promise<string>;
  /** Normalise a user-supplied base URL; throws on anything but https. Undefined for hosts with one URL. */
  normalizeBaseUrl?(raw: string | undefined): string | undefined;
  /** Origin (scheme, host, port) of the instance `conn` talks to; the only origin git may be pointed at for it. */
  instanceOrigin(conn: RemoteConnection): string;
  /** The instance a connection without its own `baseUrl` talks to, for hosts where the server configures one. */
  defaultInstanceUrl?(): string | undefined;
  /** The `*_API_BASE` test override is set: mocks answer with file:// clone URLs, so the origin check is off. */
  apiOverridden(): boolean;
  whoami(conn: RemoteConnection): Promise<{ login: string; name?: string }>;
  listRepos(conn: RemoteConnection): Promise<RemoteRepo[]>;
  /** Repositories matching `query` by name, asked of the host. Absent where
   *  listRepos already returns every repository (the route filters that). */
  searchRepos?(conn: RemoteConnection, query: string): Promise<RemoteRepo[]>;
  getRepo(conn: RemoteConnection, fullName: string): Promise<RemoteRepo>;
  listBranches(conn: RemoteConnection, fullName: string): Promise<string[]>;
  /** `visibility` refines `private` for hosts with more than two levels (GitLab `internal`). */
  createRepo(conn: RemoteConnection, name: string, opts: { private: boolean; namespace?: string; visibility?: 'private' | 'internal' | 'public' }): Promise<RemoteRepo>;
  createChangeRequest(conn: RemoteConnection, fullName: string, opts: { title: string; head: string; base: string; body?: string }): Promise<{ url: string; number: number }>;
  /** The open change request from `head` into `base`, or null: what a refused duplicate links to. */
  findChangeRequest(conn: RemoteConnection, fullName: string, opts: { head: string; base: string }): Promise<{ url: string; number: number } | null>;
  /** Where the token may create repositories: the account first, then its
   *  organisations or groups. A token bound to one owner lists only that one.
   *  `hint` is a sentence for the Publish dialog when the list may be missing
   *  an owner the user expects. */
  listOwners(conn: RemoteConnection): Promise<{ owners: RemoteOwner[]; hint?: string }>;
  /** `login` is the connection's account name, for hosts that take the token as a basic-auth password. */
  tokenUrl(cloneUrl: string, token: string, login?: string): string;
}

/**
 * Trim, drop trailing slashes, keep the pathname (sub-path installs); https
 * only unless `allowHttp` (a test override pointing at a mock). `label` names
 * the host in the error the user sees. A trailing `apiPath` (`/api/v1`, the
 * URL a swagger page shows) is dropped: the provider appends it itself, and
 * doubled it turns a good token into a "token rejected" error.
 */
export function normalizeInstanceUrl(raw: string | undefined, label: string, allowHttp: boolean, apiPath?: string): string | undefined {
  const s = (raw || '').trim();
  if (!s) return undefined;
  let u: URL;
  try { u = new URL(s); } catch { throw new Error(`${label} URL must be a full https:// URL`); }
  if (u.protocol !== 'https:' && !(allowHttp && u.protocol === 'http:')) throw new Error(`${label} URL must use https://`);
  if (u.search || u.hash) throw new Error(`${label} URL must not contain a query or fragment`);
  let pathname = u.pathname.replace(/\/+$/, '');
  if (apiPath && pathname.endsWith(apiPath)) pathname = pathname.slice(0, -apiPath.length).replace(/\/+$/, '');
  return `${u.origin}${pathname}`;
}

/**
 * A clone URL the host returned may only point git at the instance the
 * connection was made on: the host is user-chosen (any https URL for Gitea
 * and self-hosted GitLab), so an instance answering with `file://` or a
 * foreign host would otherwise make the server clone or push any repository
 * it can reach. Returns the URL; throws with a message fit for the client.
 */
export function checkCloneUrl(p: RemoteProvider, conn: RemoteConnection, cloneUrl: string): string {
  if (p.apiOverridden()) return cloneUrl;
  let u: URL;
  try { u = new URL(cloneUrl); } catch { throw new Error(`${p.label} returned an unusable clone URL`); }
  if (u.protocol !== 'https:') throw new Error(`${p.label} returned a clone URL that is not https (${u.protocol.replace(/:$/, '')})`);
  const origin = p.instanceOrigin(conn);
  if (u.origin !== origin) throw new Error(`${p.label} returned a clone URL on ${u.origin}, not on ${origin}`);
  return cloneUrl;
}

/** A git host URL that resolves to a loopback, private, link-local or
 *  otherwise non-public address the operator did not allow. */
export class BlockedHostError extends Error {
  constructor(host: string, message?: string) {
    super(message ?? `${host} is a private or local network address, which this server does not connect to for a git host. An administrator can allow it with ALDINE_PRIVATE_GIT_HOSTS.`);
  }
}

const bareHost = (h: string) => h.trim().toLowerCase().replace(/^\[|\]$/g, '');
/**
 * Hosts whose addresses are not checked: the public default instances, the
 * instances the operator configured (GITHUB_URL, GITLAB_URL, GITEA_URL and
 * the *_API_BASE overrides) and ALDINE_PRIVATE_GIT_HOSTS, host names or IP addresses for
 * an internal GitLab or Gitea that users connect by URL. Any other host is
 * user-chosen and may only be a public address.
 */
export function operatorHosts(env: NodeJS.ProcessEnv = process.env, defaults = ['github.com', 'api.github.com', 'gitlab.com']): Set<string> {
  const out = new Set<string>(defaults);
  for (const v of [env.GITHUB_URL, env.GITLAB_URL, env.GITEA_URL, env.GITHUB_API_BASE, env.GITLAB_API_BASE, env.GITEA_API_BASE]) {
    try { if (v) out.add(bareHost(new URL(v).hostname)); } catch { /* the provider warns about it */ }
  }
  for (const raw of (env.ALDINE_PRIVATE_GIT_HOSTS || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    try { out.add(bareHost(raw.includes('://') ? new URL(raw).hostname : raw)); } catch { /* not a host */ }
  }
  return out;
}

/** ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS=1 lets a test reach a loopback stub
 *  as if it were public. Never set it in a deployment. */
const isBlockedAddress = (ip: string) => process.env.ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS !== '1' && addressBlocked(ip);

/** dns.lookup for http.request that refuses a name with any blocked address.
 *  It runs when the socket connects, so the address checked is the address
 *  used: a name cannot resolve to a public address for a check and a private
 *  one for the connection. */
function checkedLookup(hostname: string, options: dns.LookupOptions, callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void): void {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '');
    if (!addresses.length || addresses.some((a) => isBlockedAddress(a.address))) return callback(new BlockedHostError(hostname), '');
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

/**
 * `-c` settings for a git clone, fetch or push to `url`, which the git CLI
 * resolves and follows on its own. For a user-chosen host: no redirects, and
 * the host pinned to the addresses checked here (http.curloptResolve, git
 * 2.37 and later), so git connects to nothing else. Throws BlockedHostError
 * for a host with a blocked address. Nothing for operator hosts and for
 * other schemes (checkCloneUrl keeps those to tests).
 */
export async function gitTransportConfig(url: string): Promise<string[]> {
  let u: URL;
  try { u = new URL(url); } catch { return []; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return [];
  assertGitHost(url);
  const host = bareHost(u.hostname);
  if (operatorHosts().has(host)) return [];
  const noRedirects = 'http.followRedirects=false';
  if (net.isIP(host)) {
    if (isBlockedAddress(host)) throw new BlockedHostError(u.hostname);
    return [noRedirects];
  }
  const addresses = (await dns.promises.lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || addresses.some(isBlockedAddress)) throw new BlockedHostError(u.hostname);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const pinned = addresses.map((a) => (net.isIP(a) === 6 ? `[${a}]` : a)).join(',');
  return [noRedirects, `http.curloptResolve=${host}:${port}:${pinned}`];
}

const PUBLIC_INSTANCES = new Set(['github.com', 'api.github.com', 'gitlab.com']);
const privateHosts = (env: NodeJS.ProcessEnv) => operatorHosts({ ALDINE_PRIVATE_GIT_HOSTS: env.ALDINE_PRIVATE_GIT_HOSTS }, []);
/**
 * With ALDINE_OUTSIDE_SERVICES=off, the git hosts that stay: those of
 * ALDINE_PRIVATE_GIT_HOSTS, and a GITHUB_URL, GITLAB_URL or GITEA_URL of the
 * administrator's own. github.com and gitlab.com are those settings' defaults
 * (deploy/docker-compose.full.yml fills one in), so only the first names them.
 */
export function gitHostAllowed(hostname: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!outsideOff(env)) return true;
  const host = bareHost(hostname);
  const named = privateHosts(env);
  if (named.has(host) || (host === 'api.github.com' && named.has('github.com'))) return true;
  return !PUBLIC_INSTANCES.has(host) && operatorHosts(env, []).has(host);
}
export function assertGitHost(url: string): void {
  let host: string;
  try { host = new URL(url).hostname; } catch { return; }
  if (host && !gitHostAllowed(host)) throw new BlockedHostError(host, `This server does not connect to ${host}: outside services are switched off. An administrator can allow this git host with ALDINE_PRIVATE_GIT_HOSTS.`);
}
/** Whether a provider has a host left to offer: its own instance, or one of ALDINE_PRIVATE_GIT_HOSTS that people type. */
export function providerReachable(p: Pick<RemoteProvider, 'selfHosted' | 'defaultInstanceUrl'>, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!outsideOff(env)) return true;
  const url = p.defaultInstanceUrl?.();
  try { if (url && gitHostAllowed(new URL(url).hostname, env)) return true; } catch { /* the provider warns about it */ }
  return privateHosts(env).size > 0;
}

const GUARDED_TIMEOUT_MS = 30_000;
const GUARDED_MAX_BYTES = 32 * 1024 * 1024;
const GUARDED_MAX_REDIRECTS = 5;

/** One request to a user-chosen host: its addresses checked at connect. */
function guardedOnce(u: URL, method: string, headers: Record<string, string>, body: string | undefined): Promise<{ status: number; headers: Headers; text: string }> {
  const host = bareHost(u.hostname);
  if (net.isIP(host) && isBlockedAddress(host)) return Promise.reject(new BlockedHostError(u.hostname));
  const lib = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(u, { method, headers, lookup: checkedLookup as never, timeout: GUARDED_TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > GUARDED_MAX_BYTES) { req.destroy(new Error('the answer is too large')); return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const h = new Headers();
        for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) h.set(k, Array.isArray(v) ? v.join(', ') : v);
        resolve({ status: res.statusCode || 0, headers: h, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('no answer in time'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.end(body);
  });
}

/** A request to a user-chosen host, following redirects on its own origin only. */
async function guardedRequest(url: string, init: RequestInit, label: string): Promise<{ status: number; headers: Headers; text: string }> {
  let u = new URL(url);
  const origin = u.origin;
  let method = (init.method || 'GET').toUpperCase();
  let body = typeof init.body === 'string' ? init.body : undefined;
  const headers: Record<string, string> = {};
  new Headers(init.headers as HeadersInit | undefined).forEach((v, k) => { headers[k] = v; });
  for (let hop = 0; ; hop++) {
    const res = await guardedOnce(u, method, headers, body);
    const location = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !location) return res;
    if (hop >= GUARDED_MAX_REDIRECTS) throw new RemoteApiError(`${label} redirected more than ${GUARDED_MAX_REDIRECTS} times`, 502);
    const next = new URL(location, u);
    if (next.origin !== origin) throw new RemoteApiError(`${label} redirected to ${next.host}, another host than the instance`, 502);
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) { method = 'GET'; body = undefined; delete headers['content-type']; }
    u = next;
  }
}

/** Shared fetch wrapper: JSON in/out plus the response headers, throws RemoteApiError with the upstream status. */
export async function jsonResponse(url: string, init: RequestInit, label: string): Promise<{ body: any; headers: Headers }> {
  assertGitHost(url);
  if (!operatorHosts().has(bareHost(new URL(url).hostname))) {
    const res = await guardedRequest(url, init, label);
    if (res.status < 200 || res.status >= 300) throw new RemoteApiError(`${label} API ${res.status}: ${res.text.slice(0, 200)}`, res.status);
    return { body: res.status === 204 ? null : JSON.parse(res.text), headers: res.headers };
  }
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new RemoteApiError(`${label} API ${res.status}: ${body.slice(0, 200)}`, res.status);
  }
  return { body: res.status === 204 ? null : await res.json(), headers: res.headers };
}

/** `jsonResponse` for callers that need the body only. */
export async function jsonRequest(url: string, init: RequestInit, label: string): Promise<any> {
  return (await jsonResponse(url, init, label)).body;
}
