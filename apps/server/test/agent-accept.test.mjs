/**
 * "Let assistants accept suggestions": off in every new project however it is
 * made, on in one stored without a value (made before the setting), changed by
 * the signed-in owner alone. Off, accept_suggestion and an access token's
 * accept over REST change nothing and say that a person accepts.
 * (Git imports: the *-sync.integration.mjs suites.)
 *
 * In-memory MCP transport against real stores; env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-agent-accept-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_DATASTORE', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const comments = await import('../src/comments.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

const ada = await auth.register('ada@example.com', 'password123', 'Ada');
const vic = await auth.register('vic@example.com', 'password123', 'Vic');
await db().setEmailPending(vic.id, null);
const { token } = await auth.createAccessToken(ada.id, 'assistant', null, null);

const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: { id: ada.id, email: ada.email, name: ada.name }, tokenScope: { tokenId: 't', projectIds: null } }, '').connect(serverSide);
const client = new Client({ name: 'agent-accept-test', version: '0.0.0' });
await client.connect(clientSide);
const mcp = async (name, args) => {
  const res = await client.callTool({ name, arguments: args });
  let body = res.content[0].text;
  try { body = JSON.parse(body); } catch { /* a sentence */ }
  return { isError: !!res.isError, body };
};

const app = Fastify();
await registerRoutes(app);
await app.ready();
const cookies = { ada: `${auth.COOKIE}=${await auth.createSession(ada.id)}`, vic: `${auth.COOKIE}=${await auth.createSession(vic.id)}` };
const as = (who) => (who === 'token' ? { authorization: `Bearer ${token}` } : { cookie: cookies[who] });
const call = (method, url, who, payload) => app.inject({ method, url: `/api/projects${url}`, headers: as(who), ...(payload !== undefined ? { payload } : {}) });
const stored = async (id) => (await store.readMeta(id)).agentAccept;

const TEXT = '\\documentclass{article}\n\\begin{document}\nThe effect is large.\n\\end{document}\n';
/** An open suggestion on main.tex, and the text it is on. */
const suggest = async (id) => {
  store.writeFile(id, 'main', 'main.tex', TEXT);
  const r = await mcp('add_comment', { project: id, path: 'main.tex', quote: 'effect is large', body: 'How large?', suggestion: 'effect is 12%' });
  check(!r.isError, `add_comment answers (${JSON.stringify(r.body)})`);
  return r.body.comment.id;
};
const text = (id) => store.readFile(id, 'main', 'main.tex').toString('utf8');
const untouched = async (id, cid, what) => {
  eq(text(id), TEXT, `${what}: the file is as it was`);
  eq((await comments.getComment(id, cid)).resolved, false, `${what}: the suggestion stays open`);
};

try {
  // ---- every way to a new project: off ----
  const made = async (what, res) => {
    eq(res.statusCode, 200, `${what} (${res.body.slice(0, 200)})`);
    eq([res.json().agentAccept, await stored(res.json().id)], [false, false], `${what}: off, and stored`);
    return res.json().id;
  };
  await made('blank', await call('POST', '', 'ada', { name: 'Blank', files: {} }));
  const starter = await made('starter', await call('POST', '', 'ada', { name: 'Starter' }));
  await made('template', await call('POST', '', 'ada', { name: 'Template', template: 'article' }));
  await made('made with a token that asks for it', await call('POST', '', 'token', { name: 'By token', agentAccept: true }));
  const zip = await call('GET', `/${starter}/archive`, 'ada');
  await made('ZIP', await call('POST', '/import', 'ada', { name: 'Zip', zipBase64: zip.rawPayload.toString('base64') }));
  let r = await mcp('create_project', { name: 'By assistant', agentAccept: true });
  eq([r.isError, await stored(r.body.id)], [false, false], 'create_project over MCP, whatever else it is sent');

  // ---- a project stored before the setting: nothing changes for it ----
  const old = await store.createProject('Old', { 'main.tex': TEXT }, ada.id);
  const { agentAccept: _new, ...before } = await store.readMeta(old.id);
  await store.writeMeta({ ...before, share: { collaborators: ['vic@example.com'], links: [] } });
  eq((await call('GET', `/${old.id}`, 'ada')).json().agentAccept, true, 'one without a stored value says that assistants may');
  let cid = await suggest(old.id);
  r = await mcp('accept_suggestion', { project: old.id, comment_id: cid });
  eq([r.isError, r.body.accepted, text(old.id).includes('effect is 12%')], [false, true, true], 'and accept_suggestion works there');
  eq((await call('PATCH', `/${old.id}`, 'ada', { name: 'Old, renamed' })).statusCode, 200, 'another setting is saved');
  eq(await stored(old.id), undefined, 'which decides nothing about this one');
  cid = await suggest(old.id);
  eq((await call('POST', `/${old.id}/comments/${cid}/accept`, 'token', { branch: 'main' })).statusCode, 200, 'a token still accepts over REST there');

  const copy = await made('a copy of a project in which assistants may', await call('POST', `/${old.id}/copy`, 'ada', {}));

  // ---- off: refused by name, nothing changed; a person accepts ----
  cid = await suggest(copy);
  for (const args of [{}, { force: true }]) {
    r = await mcp('accept_suggestion', { project: copy, comment_id: cid, ...args });
    eq([r.isError, r.body.error], [true, 'person_accepts'], `refused by name (${JSON.stringify(r.body)})`);
    check(/a person accepts/.test(r.body.reason) && /Nothing was changed/.test(r.body.reason) && /leave the thread open/.test(r.body.reason) && /edit_file, write_file or batch_write and closing the thread with resolve_comment/.test(r.body.reason), `it says who accepts, that nothing changed, and not to go around it (${r.body.reason})`);
    await untouched(copy, cid, 'refused');
  }
  let res = await call('POST', `/${copy}/comments/${cid}/accept`, 'token', { branch: 'main' });
  eq([res.statusCode, res.json().code], [403, 'person_accepts'], 'the same credential over REST is refused too');
  await untouched(copy, cid, 'refused over REST');
  res = await call('POST', `/${copy}/comments/${cid}/accept`, 'ada', { branch: 'main' });
  eq([res.statusCode, text(copy).includes('effect is 12%')], [200, true], 'a signed-in person accepts it');

  // ---- who may change it ----
  for (const who of ['vic', 'token']) {
    for (const value of [true, false]) {
      eq((await call('PATCH', `/${old.id}`, who, { agentAccept: value, name: 'Sneaked' })).statusCode, 403, `${who} cannot set it to ${value}`);
    }
  }
  eq([await stored(old.id), (await store.readMeta(old.id)).name], [undefined, 'Old, renamed'], 'and nothing changed');
  eq((await call('PATCH', `/${old.id}`, 'ada', { agentAccept: 'yes' })).statusCode, 400, 'the value is a boolean');
  res = await call('PATCH', `/${old.id}`, 'ada', { agentAccept: false });
  eq([res.statusCode, res.json().agentAccept, await stored(old.id)], [200, false, false], 'the owner switches an old project off');
  cid = await suggest(old.id);
  eq((await mcp('accept_suggestion', { project: old.id, comment_id: cid })).body.error, 'person_accepts', 'and assistants stop there');
  await untouched(old.id, cid, 'switched off');
  res = await call('PATCH', `/${old.id}`, 'ada', { agentAccept: true });
  eq([res.statusCode, res.json().agentAccept], [200, true], 'the owner lets them again');
  r = await mcp('accept_suggestion', { project: old.id, comment_id: cid });
  eq([r.isError, r.body.accepted], [false, true], 'and accept_suggestion works');
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('Assistants accepting suggestions: ALL PASSED');
process.exit(0);
