/**
 * A project the git of a killed server is still at work in (pull.finishPulls)
 * answers within a short wait: 503 with a sentence, over REST and to an
 * assistant, instead of nothing until that git ends. Nobody the project is not
 * open to is told. It can be moved to the trash, which moves none of its files,
 * but not deleted for good while that git is at work.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-project-shut-')));
Object.assign(process.env, { AUTH_ENABLED: '1', DATA_DIR: `${tmp}/data`, META_DIR: `${tmp}/meta`, CACHE_DIR: `${tmp}/cache`, ALDINE_AUTOCOMMIT_MS: '600000', RL_MCP_BURST: '500' });
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'ALDINE_BASE_PATH', 'ALDINE_MCP_TOKEN']) delete process.env[k];
await (await import('../src/db/index.ts')).initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const { beginRewrite, shutRewrite, _setShutWait } = await import('../src/rewriting.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
const { withRepoLock } = await import('../src/gitops.ts');
const { initObservability } = await import('../src/observability.ts');
const app = (await import('fastify')).default();
await initObservability(app);
await registerRoutes(app);
await app.ready();
_setShutWait(200);

const person = async (email, name) => { const u = await auth.register(email, 'password123', name); return { ...u, cookie: `${auth.COOKIE}=${await auth.createSession(u.id)}` }; };
const owner = await person('owner@example.com', 'Olive'), stranger = await person('stan@example.org', 'Stan');
const project = async (name, createdVia) => {
  const { id } = await store.createProject(name, { 'main.tex': 'Text.\n' });
  await store.updateMeta(id, (m) => ({ ...m, ownerId: owner.id, share: { mode: 'private', collaborators: [] }, ...(createdVia ? { createdVia } : {}) }));
  return id;
};
/** Within `ms`, or 'nothing'. */
const soon = (p, ms = 15_000) => Promise.race([p, new Promise((r) => setTimeout(r, ms, 'nothing').unref())]);
const ask = async (method, url, who = owner, payload) => {
  const r = await soon(app.inject({ method, url, headers: { cookie: who.cookie }, ...(payload ? { payload } : {}) }));
  return r === 'nothing' ? { status: 'no answer' } : { status: r.statusCode, body: r.body, again: r.headers['retry-after'] };
};
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: { id: owner.id, email: owner.email, name: owner.name }, tokenScope: { tokenId: 't', projectIds: null } }, '').connect(serverSide);
const mcp = new Client({ name: 'shut-test', version: '0' });
await mcp.connect(clientSide);
const tool = async (name, args) => { const r = await soon(mcp.callTool({ name, arguments: args })); return r === 'nothing' ? { text: 'no answer' } : { error: !!r.isError, text: r.content[0].text }; };

const SENTENCE = 'The server was stopped while new commits were coming into this project, and git is still at work on its files. The project opens by itself once that is done.';
try {
  const id = await project('Shut', 'agent');
  const finish = beginRewrite(id, 'main', true);
  for (const [what, ...req] of [
    ['open', 'GET', `/api/projects/${id}`],
    ['file list', 'GET', `/api/projects/${id}/files?branch=main`],
    ['write', 'PUT', `/api/projects/${id}/file`, owner, { branch: 'main', path: 'main.tex', content: 'x' }],
    ['deletion for good', 'DELETE', `/api/projects/${id}?permanent=1`],
  ]) {
    const r = await ask(...req);
    eq([r.status, r.status === 503 && JSON.parse(r.body), r.again], [503, { error: SENTENCE, code: 'project-shut' }, '5'], `${what}: says why`);
  }
  const other = await ask('GET', `/api/projects/${id}`, stranger);
  eq([other.status, other.body.includes('commits')], [403, false], 'someone without access learns nothing');
  const read = await tool('read_file', { project: id, path: 'main.tex' });
  eq([read.error, read.text.includes(SENTENCE)], [true, true], `an assistant is told as well: ${read.text}`);

  // the pull ends within the wait: no refusal
  _setShutWait(10_000);
  const opening = ask('GET', `/api/projects/${id}`);
  setTimeout(finish, 300);
  eq((await opening).status, 200, 'one that opens meanwhile just answers');
  _setShutWait(200);

  // a pull of this server is waited for as before
  const pulled = beginRewrite(id, 'main');
  const waiting = ask('GET', `/api/projects/${id}`);
  setTimeout(pulled, 1000);
  eq((await waiting).status, 200, 'a pull of the running server is waited for');

  // one that is past the door when the project becomes shut
  let free, over;
  const held = withRepoLock(id, () => new Promise((r) => { free = r; }));
  const saving = ask('POST', `/api/projects/${id}/commit`, owner, { branch: 'main', message: 'Mine' });
  setTimeout(() => { over = shutRewrite(id, 'main', { message: SENTENCE }); }, 500);
  const saved = await saving;
  eq([saved.status, saved.body, saved.again], [503, JSON.stringify({ error: SENTENCE, code: 'project-shut' }), '5'], 'one already waiting for the history is answered');
  over(); free(); await held;

  for (const [what, trash] of [
    ['a person', async (p) => eq((await ask('DELETE', `/api/projects/${p}`)).status, 200, 'a person can move it to the trash')],
    ['an assistant', async (p) => { const r = await tool('trash_project', { project: p }); check(r.error === false, `an assistant can move it to the trash: ${r.text}`); }],
  ]) {
    const p = await project(what, 'agent');
    const over = beginRewrite(p, 'main', true);
    await trash(p);
    check((await store.readMeta(p)).deletedAt, `${what}: it is in the trash`);
    eq(fs.readFileSync(path.join(store.repoDir(p), 'main.tex'), 'utf8'), 'Text.\n', `${what}: its files are there`);
    over();
  }
  console.log('project-shut: all assertions passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
