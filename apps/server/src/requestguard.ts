import net from 'node:net';
import type { FastifyInstance } from 'fastify';
import { trustProxyOff } from './util.js';

/**
 * Bodies a browser can send cross-site without a CORS preflight: a plain
 * HTML <form> posts text/plain, multipart/form-data and
 * application/x-www-form-urlencoded. The /api routes take JSON only, so a
 * form cannot reach them with a body the route reads; the two routes that
 * take a form body each check their own request (the ZIP import needs a
 * signed-in session, the sign-up note a token from its page).
 */
const FORM_BODY_ROUTES: Record<string, RegExp> = {
  'POST /api/projects/import': /^multipart\/form-data\s*(;|$)/i,
  'POST /api/auth/signup-note': /^application\/x-www-form-urlencoded\s*(;|$)/i,
  // A tab's typeset output (ALDINE_TYPESET=browser): no form can send this
  // type, and a cross-site fetch with it needs a preflight first.
  'POST /api/projects/:id/compile/publish': /^application\/x-aldine-bundle\s*(;|$)/i,
};
const JSON_TYPE = /^application\/json\s*(;|$)/i;
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether a request to `route` with `contentType` must be refused as not JSON.
 *  A request without a body type passes: the route then reads no body. */
export function refusedBodyType(method: string, route: string | undefined, contentType: string | undefined): boolean {
  if (SAFE_METHODS.has(method) || !contentType || !route?.startsWith('/api/')) return false;
  if (JSON_TYPE.test(contentType)) return false;
  const form = FORM_BODY_ROUTES[`${method} ${route}`];
  return !(form && form.test(contentType));
}

/**
 * Where a browser may send a state-changing request or open a collab socket
 * from: the host of ALDINE_PUBLIC_URL, the origins in ALDINE_ALLOWED_ORIGINS,
 * and the host the request was sent to. That last one counts only when
 * ALDINE_PUBLIC_URL is unset, or when it is an IP address or localhost: a
 * page whose DNS name was rebound to this server sends its own name as both
 * Origin and Host, and an IP address or localhost cannot be rebound.
 * Compared by host and port; the scheme may differ behind a TLS proxy.
 */
export interface OriginPolicy { publicHost: string | null; extra: Set<string>; warnings: string[]; trustForwarded: boolean }

export function originPolicy(env: NodeJS.ProcessEnv = process.env): OriginPolicy {
  let publicHost: string | null = null;
  try { if (env.ALDINE_PUBLIC_URL) publicHost = new URL(env.ALDINE_PUBLIC_URL).host.toLowerCase(); } catch { /* not a URL: config.ts falls back too */ }
  const extra = new Set<string>();
  const bad: string[] = [];
  for (const raw of (env.ALDINE_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)) {
    let origin = 'null';
    try { origin = new URL(raw).origin; } catch { /* reported below */ }
    if (origin === 'null') bad.push(raw);
    else extra.add(origin.toLowerCase());
  }
  const warnings = bad.length ? [`[aldine] ALDINE_ALLOWED_ORIGINS: ignored ${bad.map((b) => JSON.stringify(b.slice(0, 80))).join(', ')}; each entry is an origin like https://aldine.example.org`] : [];
  // X-Forwarded-Host is a client's word unless a proxy in front writes it.
  return { publicHost, extra, warnings, trustForwarded: !trustProxyOff(env.TRUST_PROXY) };
}

const POLICY = originPolicy();
export const originConfigWarnings = (): string[] => POLICY.warnings;

const unrebindable = (hostname: string) => {
  const h = hostname.replace(/^\[|\]$/g, '');
  return net.isIP(h) !== 0 || h === 'localhost' || h.endsWith('.localhost');
};

/** Whether a browser request with this Origin header may act here. No Origin
 *  passes: browsers send one with every POST and WebSocket, other clients
 *  (curl, agents with tokens) need none. `hosts`: the Host header, then the
 *  X-Forwarded-Host, which counts only with TRUST_PROXY set. A port that is
 *  the default for the Origin's scheme is the same host without it. */
export function originAllowed(origin: string | undefined, hosts: Array<string | string[] | undefined>, policy: OriginPolicy = POLICY): boolean {
  if (origin === undefined) return true;
  let u: URL;
  try { u = new URL(origin); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (policy.extra.has(u.origin.toLowerCase())) return true;
  const host = u.host.toLowerCase();
  if (policy.publicHost === host) return true;
  if (policy.publicHost && !unrebindable(u.hostname)) return false;
  const defaultPort = u.protocol === 'https:' ? ':443' : ':80';
  const bare = (h: string) => { const v = h.split(',')[0].trim().toLowerCase(); return v.endsWith(defaultPort) ? v.slice(0, -defaultPort.length) : v; };
  return hosts.some((h, i) => typeof h === 'string' && (i === 0 || policy.trustForwarded) && bare(h) === host);
}

/** Protocol endpoints that browser-based OAuth and MCP clients call from
 *  their own origin. They take no cookie: a token, a code or a client
 *  registration is the credential. */
const CROSS_ORIGIN_ROUTES = new Set(['/mcp', '/oauth/token', '/oauth/register', '/oauth/revoke']);

const warned = new Set<string>();
function warnRefused(origin: string): void {
  if (warned.size >= 20 || warned.has(origin)) return;
  warned.add(origin);
  console.warn(`[aldine] refused a request from ${JSON.stringify(origin.slice(0, 100))}: not this server's origin. If people reach Aldine at that address, set ALDINE_PUBLIC_URL to it or add it to ALDINE_ALLOWED_ORIGINS`);
}

/** The collab socket's check, before the upgrade. */
export function upgradeAllowed(headers: Record<string, string | string[] | undefined>): boolean {
  const origin = typeof headers.origin === 'string' ? headers.origin : undefined;
  if (originAllowed(origin, [headers.host, headers['x-forwarded-host']])) return true;
  warnRefused(origin!);
  return false;
}

/** Hooks every request passes before any route runs. */
export function registerRequestGuards(app: FastifyInstance): void {
  app.addHook('onRequest', async (req, reply) => {
    if (!SAFE_METHODS.has(req.method) && !CROSS_ORIGIN_ROUTES.has(req.routeOptions.url ?? '')) {
      const origin = req.headers.origin;
      // A bearer token is never sent by a browser on its own, so it needs no check.
      const bearer = /^Bearer\s/i.test(String(req.headers.authorization || ''));
      if (!bearer && origin !== undefined && !originAllowed(origin, [req.headers.host, req.headers['x-forwarded-host']])) {
        warnRefused(origin);
        return reply.code(403).send({ error: 'This request came from another site, so it was refused. Open Aldine at its own address and try again.', code: 'cross-origin' });
      }
    }
    if (refusedBodyType(req.method, req.routeOptions.url, req.headers['content-type'])) {
      return reply.code(415).send({ error: 'Send the request body as JSON (content-type: application/json)' });
    }
  });
}
