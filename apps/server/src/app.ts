import Fastify, { LogController, type FastifyInstance, type FastifyReply } from 'fastify';
import { stampInstance } from './instance.js';
import { trustProxyOff } from './util.js';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { config } from './config.js';
import { registerRoutes } from './routes.js';
import { initObservability } from './observability.js';
import { untrustedProxyWarning } from './deploywarnings.js';
import { SECURE_COOKIES } from './auth.js';
import { DATA_POLICY, cspMode, pageHeaders } from './csp.js';

const BASE = config.basePath;

/** True when a raw request URL lies under the base path ('' matches everything). */
export function underBasePath(url: string): boolean {
  if (!BASE) return true;
  if (!url.startsWith(BASE)) return false;
  const next = url.charAt(BASE.length);
  return next === '' || next === '/' || next === '?';
}

/**
 * Routes are declared once, at '/api/...', and the base path is peeled off the
 * incoming URL before routing. Requests outside the base path 404 — the rest of
 * the host belongs to whatever else is deployed there — except the two probes
 * orchestrators aim at the container's own port and root: /api/health, and a
 * bare GET / (the default health check of most load balancers), which answers
 * 200 with a one-line pointer to where the app lives.
 */
export const ROOT_POINTER = '/__base-path-root__';
/** RFC 8414 §3.1 / RFC 9728 §3.1 put the discovery documents at the ORIGIN
 *  root with the issuer's path inserted after the well-known segment
 *  (…/.well-known/oauth-authorization-server/internal/aldine), which is the
 *  form MCP clients try first; they are routed to the same handlers as the
 *  app-relative form. Nothing else at the origin root is ours. */
const WELL_KNOWN_AT_ROOT = ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource'];
/** The only remainders that name a document: the issuer itself and the /mcp
 *  resource, each with an optional query. Anything else must stay outside
 *  the base path — an open-ended remainder would reach the static plugin,
 *  which decodes it and lets "..%2f" walk back into the web dist. */
const WELL_KNOWN_REST = /^(\/mcp)?(\?.*)?$/;
export function rewriteUrl(url: string): string {
  if (!BASE) return url;
  if (url === '/api/health') return url;
  if (url === '/') return ROOT_POINTER;
  for (const wk of WELL_KNOWN_AT_ROOT) {
    if (!url.startsWith(wk + BASE)) continue;
    const rest = url.slice(wk.length + BASE.length);
    if (WELL_KNOWN_REST.test(rest)) return wk + rest;
  }
  if (!underBasePath(url)) return `/__outside-base-path__${url}`;
  const rest = url.slice(BASE.length);
  return rest === '' || rest.startsWith('?') ? `/${rest}` : rest;
}

export function isCollabUpgrade(url: string | undefined): boolean {
  return !!url && rewriteUrl(url).startsWith('/collab');
}

/** The live pages' socket (live.ts). Under /collab, so that a proxy which forwards the collaboration socket forwards this one. */
export function isLiveUpgrade(url: string | undefined): boolean {
  return !!url && rewriteUrl(url).split('?')[0] === '/collab/live';
}

/**
 * The built index.html is served at every app route (/, /p/<id>, …), so its
 * asset references cannot stay relative to the document: Vite emits them as
 * `./assets/…` (relative base, so chunks resolve from the loaded script's own
 * URL) and the server pins them to the base path here. The meta tag is how
 * the client learns the base path for API and websocket URLs.
 */
export function renderIndexHtml(raw: string): string {
  return raw
    .replace(/(\s(?:src|href)=")\.\//g, `$1${BASE}/`)
    .replace('<head>', `<head>\n    <meta name="aldine-base-path" content="${BASE}/" />`);
}

const PROXY_NAMES = /^(loopback|linklocal|uniquelocal)$/;
const isProxyAddress = (entry: string) => {
  const [addr, bits, ...rest] = entry.split('/');
  return rest.length === 0 && net.isIP(addr) !== 0 && (bits === undefined || /^\d{1,3}$/.test(bits));
};

// Where a reverse proxy that stands beside the app connects from: loopback,
// the private and link-local ranges, and the shared range Tailscale and some
// pod networks use.
const NEARBY = new net.BlockList();
for (const [addr, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['169.254.0.0', 16], ['100.64.0.0', 10]] as const) NEARBY.addSubnet(addr, bits, 'ipv4');
for (const [addr, bits] of [['::1', 128], ['fc00::', 7], ['fe80::', 10]] as const) NEARBY.addSubnet(addr, bits, 'ipv6');

/** Whether a connecting address is a loopback, private or link-local one. */
export function isNearbyAddress(address: string): boolean {
  const family = net.isIP(address);
  return family !== 0 && NEARBY.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * Fastify's trustProxy for TRUST_PROXY: a hop count (`1` for the one reverse
 * proxy of the documented setups), or the comma-separated addresses / CIDR
 * ranges of the trusted proxies. Either way req.ip is the address the
 * outermost trusted proxy appended to X-Forwarded-For, never an entry the
 * client wrote itself (nginx's $proxy_add_x_forwarded_for and a load
 * balancer append to the client's header rather than replace it). Unset,
 * `0`, `false`, `no`, `off` (trustProxyOff) or an unreadable value: off,
 * req.ip is the socket address.
 *
 * A hop count is honoured only for a connection from a nearby address.
 * Fastify 5.12 refuses a bare number, because a count says nothing about who
 * connected: anyone who reaches the app's port directly could write the
 * forwarded headers themselves. A proxy that connects from a public address
 * has to be named by address.
 */
export function trustProxySetting(raw: string | undefined): ((address: string, hop: number) => boolean) | string | false {
  const v = (raw || '').trim();
  if (trustProxyOff(v)) return false;
  if (/^\d+$/.test(v)) {
    const hops = Number(v);
    return (address, hop) => hop < hops && (hop > 0 || isNearbyAddress(address));
  }
  const entries = v.split(',').map((s) => s.trim());
  if (entries.every((e) => PROXY_NAMES.test(e) || isProxyAddress(e))) return entries.join(',');
  console.warn(`[aldine] TRUST_PROXY=${v} is neither a hop count nor a list of proxy addresses; X-Forwarded-For is ignored`);
  return false;
}

export async function buildApp(): Promise<FastifyInstance> {
  // trustProxy makes req.ip honor X-Forwarded-For — enable ONLY behind a trusted
  // reverse proxy (Caddy/nginx). Off by default so clients can't spoof their IP
  // to evade rate limits or lock others out.
  // Info level so operational lines (a failed ZIP import and its reason) reach
  // the hosted instance's log; per-request access lines stay off because the
  // load balancer already keeps those. LOG_LEVEL=warn restores the old quiet.
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL || 'info' },
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 32 * 1024 * 1024,
    trustProxy: trustProxySetting(process.env.TRUST_PROXY),
    rewriteUrl: (req) => rewriteUrl(req.url || '/'),
  });

  let proxyWarned = false;
  app.addHook('onRequest', async (req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    // Only where cookies are Secure, which means the instance is served over https.
    if (SECURE_COOKIES) reply.header('strict-transport-security', 'max-age=15552000');
    if (proxyWarned) return;
    const warning = untrustedProxyWarning(process.env.TRUST_PROXY, req.socket.remoteAddress, req.headers['x-forwarded-for'], isNearbyAddress);
    if (warning) { proxyWarned = true; console.warn(warning); }
  });

  // Data answers with the strictest policy; a route that sets its own keeps it.
  app.addHook('onSend', async (_req, reply) => {
    if (!reply.hasHeader('content-security-policy') && String(reply.getHeader('content-type') || '').startsWith('application/json') && cspMode() === 'on') {
      reply.header('content-security-policy', DATA_POLICY);
    }
  });

  await initObservability(app);
  await registerRoutes(app);
  // MCP endpoint (agent connector), env-gated. Dynamic import keeps the SDK out
  // of the boot path entirely when the feature is off.
  if (process.env.ALDINE_MCP === '1') {
    const { registerMcp } = await import('./mcp/server.js');
    await registerMcp(app);
  }
  if (BASE) app.get(ROOT_POINTER, async (_req, reply) => reply.type('text/plain').send(`Aldine is served at ${BASE}/\n`));

  // Serve the built frontend (production). In dev, Vite serves it and proxies to us.
  const indexFile = path.join(config.webDist, 'index.html');
  if (fs.existsSync(indexFile)) {
    const indexHtml = renderIndexHtml(fs.readFileSync(indexFile, 'utf8'));
    // No page of the app renders inside another page's frame: the OAuth
    // consent page grants account access on a single click. A share link's
    // token arrives in the page's query and must not leave in a Referer.
    // It names the current build's files, so it is never reused unchecked.
    let sent = { html: '', mode: '', headers: {} as Record<string, string> };
    const sendIndex = (_req: unknown, reply: FastifyReply) => {
      const html = stampInstance(indexHtml);
      const mode = cspMode();
      if (html !== sent.html || mode !== sent.mode) sent = { html, mode, headers: pageHeaders(html) };
      return reply
        .header('cache-control', 'no-cache')
        .headers(sent.headers)
        .header('x-frame-options', 'DENY')
        .header('referrer-policy', 'same-origin')
        .type('text/html').send(html);
    };
    // The raw index.html never goes on the wire: '/' has its own route, the
    // static plugin is told not to serve directory indexes or the file itself,
    // and every other app route lands in the not-found fallback below.
    app.get('/', sendIndex);
    const hashedAssets = path.join(config.webDist, 'assets') + path.sep;
    await app.register(fastifyStatic, {
      root: config.webDist,
      prefix: '/',
      index: false,
      // The build writes .br and .gz copies beside the files (precompress in
      // apps/web/vite.config.ts); a file without a copy goes out as it is.
      preCompressed: true,
      // Vite puts a content hash in every name under assets/ and nowhere else.
      setHeaders: (reply, file) => {
        if (file.startsWith(hashedAssets)) reply.header('cache-control', 'public, max-age=31536000, immutable');
        // A worker obeys the policy of its own file, not of the page that starts it.
        if (/\.m?js(\.br|\.gz)?$/.test(file)) for (const [k, v] of Object.entries(pageHeaders(indexHtml))) reply.header(k, v);
      },
      // Compared after decoding and dot-segment collapse, the same view
      // send() takes: "/assets/..%2findex.html" is the raw file too.
      allowedPath: (pathname) => {
        let p = pathname;
        try { p = path.posix.normalize(decodeURIComponent(pathname)); } catch { return false; }
        return p !== '/index.html' && !p.startsWith('/.well-known/');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      // /oauth/authorize is the SPA's consent page; the other /oauth/* paths,
      // /.well-known/*, /saml/* and /mcp are protocol endpoints that must never answer with HTML.
      if (/^\/(api|plugins|collab|mcp|saml|__outside-base-path__|\.well-known)(\/|$|\?)/.test(req.url) || /^\/oauth\/(?!authorize(\/|$|\?))/.test(req.url)) {
        return reply.code(404).send({ error: 'not found' });
      }
      return sendIndex(req, reply);
    });
  } else {
    app.setNotFoundHandler((req, reply) => reply.code(404).send({ error: 'not found' }));
  }

  return app;
}
