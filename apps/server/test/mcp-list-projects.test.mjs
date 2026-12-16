/**
 * list_projects lists what the token can reach, the way the home page lists
 * it. Without a scope: the projects the user owns or was invited to, and a
 * link-shared one once the user opened it, until they remove it or the link
 * stops letting them in. Access alone does not list a project: an address
 * link (link sharing before 1.17) lets every signed-in user in, and its
 * project must not surface for all of them. A scoped token lists each of
 * its projects the user can still open, link-shared ones included, since the
 * user picked them; a scope never lists a project the user cannot open.
 *
 * Real route table (Fastify inject) and real tokens on a throwaway datastore;
 * the Agent API over an in-memory MCP transport.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-mcp-list-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
process.env.RL_MCP_BURST = '500';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { canAccess } = await import('../src/authz.ts');
const store = await import('../src/store.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();

const call = (method, url, who, payload) => app.inject({ method, url, headers: who ? { cookie: who.cookie } : {}, ...(payload ? { payload } : {}) });
const json = async (method, url, who, payload, code = 200) => {
  const res = await call(method, url, who, payload);
  eq(res.statusCode, code, `${method} ${url} as ${who?.name ?? 'nobody'}: ${res.body.slice(0, 200)}`);
  return res.json();
};
async function person(email, name) {
  const user = await auth.register(email, 'password123', name);
  await db().setEmailPending(user.id, null);
  return { id: user.id, name, email, cookie: `${auth.COOKIE}=${await auth.createSession(user.id)}` };
}

/** [name, canEdit] of each project list_projects returns to a new token of
 *  `who`, scoped to `projectIds` when given. */
async function agentList(who, projectIds = null) {
  const { token } = await auth.createAccessToken(who.id, 'Agent', projectIds, null);
  const identity = await auth.userFromToken(`Bearer ${token}`);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(identity, '');
  await server.connect(serverSide);
  const client = new Client({ name: 'aldine-test', version: '0.0.0' });
  await client.connect(clientSide);
  try {
    const res = await client.callTool({ name: 'list_projects', arguments: {} });
    check(!res.isError, `list_projects for ${who.name}: ${res.content?.[0]?.text}`);
    return JSON.parse(res.content[0].text).map((p) => [p.name, p.canEdit]).sort();
  } finally {
    await client.close();
    await server.close();
  }
}
const names = (rows) => rows.map(([name]) => name);
const homeList = async (who) => (await json('GET', '/api/projects', who)).map((p) => p.name).sort();

const owner = await person('owner@example.com', 'Olive');
const ivy = await person('ivy@example.org', 'Ivy');
const rita = await person('rita@example.org', 'Rita');
const vic = await person('vic@example.org', 'Vic');
const stan = await person('stan@example.org', 'Stan');

// Shared: Ivy invited by address, an edit link and a review link.
// Address: link sharing before 1.17, which lets every signed-in user in.
// Private: the owner's alone.
const S = (await json('POST', '/api/projects', owner, { name: 'Shared' })).id;
const A = (await json('POST', '/api/projects', owner, { name: 'Address' })).id;
const Q = (await json('POST', '/api/projects', owner, { name: 'Private' })).id;
await json('POST', `/api/projects/${S}/share`, owner, { collaborators: [ivy.email], previous: [] });
await json('POST', `/api/invitations/${(await json('GET', '/api/invitations', ivy)).find((i) => i.project.id === S).id}/accept`, ivy);
const edit = (await json('POST', `/api/projects/${S}/links`, owner, { role: 'edit' })).link;
const review = (await json('POST', `/api/projects/${S}/links`, owner, { role: 'review' })).link;
await db().writeMeta({ ...(await db().readMeta(A)), share: { mode: 'link', collaborators: [] } });
const join = (who, link) => json('POST', '/api/share-links/join', who, { project: S, token: link.token });

// ---- owners and members, as before ----
eq(await agentList(owner), [['Address', true], ['Private', true], ['Shared', true]], "the owner's agent lists all of the owner's projects");
eq(await agentList(ivy), [['Shared', true]], "an invited member's agent lists the project without opening it");

// ---- a link visitor: listed once they opened the project ----
await join(rita, edit);
eq(await agentList(rita), [], 'joining through a link alone does not list the project');
await json('POST', `/api/projects/${S}/opened`, rita, { branch: 'main' });
eq(await agentList(rita), [['Shared', true]], 'once Rita opened it, her agent lists it, editable through the edit link');
eq(names(await agentList(rita)), await homeList(rita), "and her agent's list is her home list");
await json('DELETE', `/api/projects/${S}/listing`, rita);
eq(await agentList(rita), [], 'removing it from her list takes it off her agent\'s list too');
await json('POST', `/api/projects/${S}/opened`, rita, { branch: 'main' });
eq(await agentList(rita), [['Shared', true]], 'opening it again lists it again');

await join(vic, review);
await json('POST', `/api/projects/${S}/opened`, vic, { branch: 'main' });
eq(await agentList(vic), [['Shared', false]], 'a reviewer through a link is listed with canEdit false');

// ---- access alone lists nothing ----
check(canAccess(await store.readMeta(A), await auth.getUser(stan.id)), 'the address link lets Stan into Address');
eq(await agentList(stan), [], "but Stan's agent does not list it, nor anything else");
await json('POST', `/api/projects/${A}/opened`, stan, { branch: 'main' });
eq(await agentList(stan), [['Address', true]], 'once he opened it, it is on his list like on his home page');
eq(names(await agentList(stan)), await homeList(stan), "and his agent's list is his home list");

// ---- scoped tokens ----
const una = await person('una@example.org', 'Una');
await join(una, edit);
eq(await agentList(una, [S]), [['Shared', true]], 'a token scoped to a link-shared project lists it, opened or not');
eq(await agentList(una), [], 'while her unscoped token waits for her to open it');
eq(await agentList(stan, [Q]), [], 'a scope never lists a project the user cannot open');
eq(await agentList(stan, [A, Q]), [['Address', true]], 'a scope lists only those of its projects the user can open');
eq(await agentList(ivy, [Q, S]), [['Shared', true]], "a member's scoped token lists the scoped project");

// ---- revoking the link takes it off every list it put it on ----
await json('DELETE', `/api/projects/${S}/links/${edit.id}`, owner);
eq(await agentList(rita), [], "a revoked link takes the project off Rita's agent list");
eq(await agentList(una, [S]), [], 'and off a token scoped to it');
eq(await agentList(vic), [['Shared', false]], 'but not off the list of someone who came in through another link');
eq(await agentList(ivy), [['Shared', true]], 'nor off a member\'s');

await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('mcp list_projects: ok');
process.exit(0);
