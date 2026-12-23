/**
 * Comment writes that arrive together, over HTTP: each one that was answered
 * with success is there afterwards, one that fails says so and holds up no
 * other, and an accept keeps to what the thread said when it was resolved.
 *
 * Real routes and collab on a throwaway datastore, auth off.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-comment-writes-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const { default: Fastify } = await import('fastify');
const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const comments = await import('../src/comments.ts');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const TEXT = 'alpha beta gamma\n';
const { id } = await store.createProject('Writes', { 'a.tex': TEXT, 'old.tex': TEXT, 'b.tex': TEXT, 'c.tex': TEXT, 'd.tex': TEXT });
const disk = (f) => fs.readFileSync(path.join(store.branchDir(id, 'main'), f), 'utf8');
const call = (method, url, payload) => app.inject({ method, url: `/api/projects/${id}${url}`, ...(payload ? { payload } : {}) });
const add = (body, file = 'a.tex', suggestion) => call('POST', '/comments', { branch: 'main', file, anchor: { from: 6, to: 10, quote: 'beta' }, body, ...(suggestion !== undefined ? { suggestion } : {}) });
const list = async () => (await call('GET', '/comments?branch=main')).json();

// ---- many at once ----
const [talk, done, gone, taken, moved] = (await Promise.all([add('talk'), add('done'), add('gone'), add('taken', 'b.tex', 'BETA'), add('moved', 'old.tex')])).map((r) => r.json().id);
// a datastore that takes its time to answer, as Postgres does
const slow = db();
slow.loadComments = async (...args) => { const l = await Object.getPrototypeOf(slow).loadComments.apply(slow, args); await new Promise((r) => setTimeout(r, 20)); return l; };
const answers = await Promise.all([
  ...Array.from({ length: 15 }, (_, n) => add(`new ${n}`)),
  ...Array.from({ length: 15 }, (_, n) => call('POST', `/comments/${talk}/reply`, { body: `reply ${n}` })),
  call('POST', `/comments/${done}/resolve`, { resolved: true }),
  call('DELETE', `/comments/${gone}?branch=main`),
  call('POST', `/comments/${taken}/accept`, { branch: 'main' }),
  call('POST', '/file/rename', { branch: 'main', from: 'old.tex', to: 'new.tex' }),
]);
delete slow.loadComments;
eq(answers.filter((r) => r.statusCode !== 200).map((r) => r.body), [], 'every write is answered with success');
{
  const now = await list();
  const at = (cid) => now.find((c) => c.id === cid);
  eq(now.filter((c) => c.body.startsWith('new ')).length, 15, 'every new comment is there');
  eq(new Set(at(talk)?.replies.map((r) => r.body)).size, 15, 'every reply is there');
  eq([at(done)?.resolved, at(gone), at(taken)?.resolved, at(moved)?.file], [true, undefined, true, 'new.tex'], 'resolved, deleted, accepted and moved stay so');
  eq(disk('b.tex'), 'alpha BETA gamma\n', 'and the accepted suggestion is applied');
}

// ---- one save fails: its caller is told, the ones behind it are saved ----
{
  const s = db();
  let n = 0;
  s.updateComments = (...args) => (n++ === 0 ? Promise.reject(new Error('disk full')) : Object.getPrototypeOf(s).updateComments.apply(s, args));
  const res = await Promise.all([add('fails'), add('after 1'), add('after 2')]);
  delete s.updateComments;
  eq(res.map((r) => r.statusCode), [500, 200, 200], 'only the one that failed is an error');
  eq((await list()).map((c) => c.body).filter((b) => /^(fails|after)/.test(b)).sort(), ['after 1', 'after 2'], 'and only that one is missing');
}

// ---- accept beside an edit, a deletion, a resolve of the same thread ----
{
  const early = async (file, write) => {
    const cid = (await add('x', file, 'OLD')).json().id;
    // the write lands after Accept has read the thread and before it resolves it
    const s = db();
    const real = Object.getPrototypeOf(s).loadComments;
    s.loadComments = async (...args) => { const l = await real.apply(s, args); delete s.loadComments; await write(cid); return l; };
    const res = await call('POST', `/comments/${cid}/accept`, { branch: 'main' });
    return [res.statusCode, disk(file), (await list()).find((c) => c.id === cid)?.resolved];
  };
  eq(await early('c.tex', (cid) => comments.editComment(id, cid, { suggestion: 'NEW' })), [200, 'alpha NEW gamma\n', true], 'the suggestion as edited is applied');
  eq(await early('d.tex', (cid) => comments.deleteComment(id, cid)), [404, TEXT, undefined], 'one deleted meanwhile is not');
  eq(await early('d.tex', (cid) => comments.resolveComment(id, cid, true)), [409, TEXT, true], 'nor one resolved meanwhile, which stays resolved');

  const cid = (await add('x', 'd.tex', 'OLD')).json().id;
  await comments.resolvedByApplying(id, cid, async () => { await comments.resolveComment(id, cid, true); });
  check((await comments.getComment(id, cid)).resolved, 'a thread resolved while a suggestion could not be applied is not opened again');
}

// ---- a resolve queued right behind an accept that fails ----
{
  const cid = (await add('x', 'd.tex', 'OLD')).json().id;
  await Promise.all([comments.resolvedByApplying(id, cid, async () => {}), comments.resolveComment(id, cid, true)]);
  check((await comments.getComment(id, cid)).resolved, 'stays resolved');
}

// ---- the thread cannot be opened again either: the log says so ----
{
  const cid = (await add('x', 'd.tex', 'OLD')).json().id;
  const s = db();
  const logged = [];
  const error = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  let failed = '';
  await comments.resolvedByApplying(id, cid, async () => { s.updateComments = async () => { throw new Error('disk full'); }; }).catch((err) => { failed = err.message; });
  delete s.updateComments;
  console.error = error;
  eq([failed, logged.length, logged[0]?.includes(cid) && logged[0].includes(id)], ['disk full', 1, true], 'the caller gets the error and the log names the thread');
}

// ---- a purged project takes its comments along, and gets no new ones ----
{
  await store.deleteProject(id);
  eq(await db().loadComments(id), [], 'no comment is left');
  let refused;
  await comments.addComment(id, { branch: 'main', file: 'a.tex', anchor: { from: 0, to: 1, quote: 'a' }, author: 'Ada', body: 'late' }).catch((err) => { refused = err; });
  eq([refused?.message, refused?.statusCode], ['project not found', 404], 'a late one is refused');
  eq(await db().loadComments(id), [], 'and not stored');
}

await app.close();
console.log('comment-writes: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
