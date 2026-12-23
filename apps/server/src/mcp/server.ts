import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createRequire } from 'node:module';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as auth from '../auth.js';
import { mcpLimiter } from '../ratelimit.js';
import { authenticateMcp, mcpRateKeys, type McpIdentity } from './guards.js';
import { publicBase } from '../util.js';
import { wwwAuthenticate } from '../oauth/metadata.js';
import { registerTools, MEMORY_FILES, loadViewerHtml } from './tools.js';
import { config } from '../config.js';

/**
 * Streamable HTTP MCP endpoint (POST/GET /mcp), env-gated behind ALDINE_MCP=1.
 * Stateless mode: every POST gets a fresh McpServer + transport, so no session
 * state survives a request and any node behind a load balancer can serve it.
 * The SDK transport is Node req/res-oriented — requests are bridged via
 * req.raw/reply.raw with reply.hijack().
 */

const pkg = createRequire(import.meta.url)('../../package.json') as { version: string };

/** Global body limit is 32 MB — far too generous for JSON-RPC tool calls. */
const MCP_BODY_LIMIT = 2 * 1024 * 1024;

/**
 * What every connected client is told once, at initialize (docs/PROJECT_MEMORY.md).
 * Clients decide whether to show it to their model; the tool descriptions do
 * not depend on it.
 */
export const MEMORY_INSTRUCTIONS = [
  'Aldine projects can keep a project memory: up to four Markdown files at the project root.',
  `${MEMORY_FILES.map((f) => f.path).join(', ')} hold, in that order: what the project has established, what people decided and why, open work and its owner, and which script or command produced each figure, table and number.`,
  'Before you work in a project, call project_structure: its memory field lists the files that exist. Read them first and use them instead of asking the user for context they already wrote down.',
  'When you learn, finish or are told something these files track, add a short dated entry to the right file in the same session, with edit_file. Add; do not rewrite or delete what others wrote. Record a decision only when a person made it, and name them.',
  'Keep refuted claims and dead ends and write a correction as a new entry; never set a finding\'s Status to checked or refuted: only a person does.',
  'Do not create the files in a project that has none unless the user asks.',
  'When work turns on a judgement only the authors can make, put it to them with ask_decision instead of guessing, and go on with the rest; list_comments with decisions:true has their answers, which Aldine itself adds to DECISIONS.md on the branch you asked on, if it has one.',
  'In a project that loads aldine-results, write a number a script computed as \\result{key}; never type such a number by hand or edit the values file (results/values.tex) yourself: the person\'s script writes it.',
].join(' ');

/** One server per identity per request/process; tools.ts owns the registry.
 *  `base` is the instance origin links and the viewer's CSP allowlist name. */
export function createMcpServer(identity: McpIdentity, base: string): McpServer {
  const server = new McpServer({ name: 'aldine', version: pkg.version }, { instructions: MEMORY_INSTRUCTIONS });
  registerTools(server, identity, { publicBase: base });
  return server;
}

/**
 * The token may arrive as `Authorization: Bearer …` or as `X-Aldine-Token: …`.
 * Claude's connector settings reserve the Authorization header for their own
 * OAuth bearer, so a custom header is the only way a static token reaches us
 * from claude.ai; Authorization wins when both are present.
 */
function presentedCredential(req: FastifyRequest): string | undefined {
  if (req.headers.authorization) return req.headers.authorization;
  const alt = req.headers['x-aldine-token'];
  const raw = Array.isArray(alt) ? alt[0] : alt;
  return raw ? `Bearer ${raw.trim()}` : undefined;
}

export async function registerMcp(app: FastifyInstance): Promise<void> {
  const staticToken = process.env.ALDINE_MCP_TOKEN || undefined;
  if (!auth.AUTH_ENABLED && !staticToken) {
    console.log('[aldine] /mcp is enabled but has no credential configured — every request gets 401. Set AUTH_ENABLED=1 (connect with a personal access token) or set ALDINE_MCP_TOKEN.');
  } else {
    // The positive line a self-hoster looks for after setting the env vars.
    const credentials = auth.AUTH_ENABLED ? 'personal access tokens + Connect (OAuth)' : 'static token (ALDINE_MCP_TOKEN)';
    const viewer = loadViewerHtml() !== null ? 'built' : 'not built (run npm run build:viewer -w apps/server)';
    console.log(`[aldine] MCP connector at ${config.publicUrl ? `${config.publicUrl}/mcp` : `${config.basePath}/mcp (ALDINE_PUBLIC_URL unset; links are root-relative)`} — credentials: ${credentials}; PDF viewer: ${viewer}`);
  }

  // onRequest runs before Fastify's body parsing, so the limiter and the auth
  // check never touch the JSON-RPC payload of an unauthenticated request.
  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    const credential = presentedCredential(req);
    // Both keys (IP, then token digest) must pass — see mcpRateKeys for why
    // the IP bucket has to gate before the token-keyed one exists.
    for (const rateKey of mcpRateKeys(credential, req.ip)) {
      if (!(await mcpLimiter.take(rateKey))) {
        return reply.code(429).send({ error: 'Too many requests — slow down' });
      }
    }
    const identity = await authenticateMcp(credential, staticToken);
    if (!identity) {
      // The challenge points OAuth clients (claude.ai, Claude Code) at the
      // discovery document — only when there is an authorization server to
      // discover; with auth off the documents are 404 and a challenge would
      // send the client on a failing probe.
      if (auth.AUTH_ENABLED) reply.header('www-authenticate', wwwAuthenticate(publicBase(req), { invalidToken: !!credential }));
      return reply.code(401).send({ error: 'A valid access token is required' });
    }
    (req as any)._mcpIdentity = { ...identity, ip: req.ip };
  };

  app.post('/mcp', { bodyLimit: MCP_BODY_LIMIT, onRequest: guard }, async (req, reply) => {
    const identity = (req as any)._mcpIdentity as McpIdentity;
    const server = createMcpServer(identity, publicBase(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    // The SDK writes directly to the Node response; Fastify must not touch it again.
    reply.hijack();
    reply.raw.on('close', () => {
      server.close().catch(() => {});
      transport.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (err) {
      req.log.error({ err }, 'mcp request failed');
      if (!reply.raw.headersSent) {
        reply.raw.writeHead(500, { 'content-type': 'application/json' });
        reply.raw.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null }));
      } else {
        reply.raw.end();
      }
    }
  });

  // Stateless server: no standing SSE stream to resume and no session to
  // delete — 405 per the MCP spec, but only after the same auth guard so an
  // unauthenticated scan learns nothing.
  const methodNotAllowed = async (_req: FastifyRequest, reply: FastifyReply) =>
    reply.code(405).header('allow', 'POST').send({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  app.get('/mcp', { onRequest: guard }, methodNotAllowed);
  app.delete('/mcp', { onRequest: guard }, methodNotAllowed);
}
