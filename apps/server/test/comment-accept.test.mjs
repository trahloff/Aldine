/**
 * Accepting a suggestion whose stored offsets drifted (share-8): text typed
 * above the comment moves its quote, and when the quote occurs more than
 * once the occurrence it was made on is the one edited (the one the editor
 * highlights), with the file closed (disk path) or open (live doc). A quote
 * that is gone is refused. comment-places.test.mjs has the harder cases.
 *
 * Real routes and collab on a throwaway datastore, auth off; env is set
 * before any src import. The autosave debounce is pushed past the test's
 * lifetime.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-comment-accept-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const { default: Fastify } = await import('fastify');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const TEXT = 'The results are new.\nOur results hold.\n';
const p = await store.createProject('Accept drift', { 'closed.tex': TEXT, 'open.tex': TEXT });
const id = p.id;
const disk = (rel) => fs.readFileSync(path.join(store.branchDir(id, 'main'), rel), 'utf8');
const suggest = async (file) => {
  const from = TEXT.lastIndexOf('results');
  const res = await app.inject({
    method: 'POST', url: `/api/projects/${id}/comments`,
    payload: { branch: 'main', file, anchor: { from, to: from + 'results'.length, quote: 'results' }, body: 'Word', suggestion: 'findings' },
  });
  check(res.statusCode === 200, `comment on ${file} (got ${res.statusCode} ${res.body})`);
  return res.json().id;
};
const accept = (cid) => app.inject({ method: 'POST', url: `/api/projects/${id}/comments/${cid}/accept`, payload: { branch: 'main' } });

// ---- no doc open: the disk copy ----
const onClosed = await suggest('closed.tex');
fs.writeFileSync(path.join(store.branchDir(id, 'main'), 'closed.tex'), `A ${TEXT}`);
let res = await accept(onClosed);
check(res.statusCode === 200, `a drifted quote that occurs twice is accepted (got ${res.statusCode} ${res.body})`);
eq(disk('closed.tex'), 'A The results are new.\nOur findings hold.\n', 'on the occurrence it was made on');

// ---- an open doc: the live text ----
const onOpen = await suggest('open.tex');
const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'open.tex'), {});
await conn.transact((doc) => doc.getText('content').insert(0, 'A '));
res = await accept(onOpen);
check(res.statusCode === 200, `the same in an open document (got ${res.statusCode} ${res.body})`);
eq(conn.document.getText('content').toString(), 'A The results are new.\nOur findings hold.\n', 'the live doc is edited at the same occurrence');

// ---- rewritten since the person read it: refused, and still open ----
{
  const { editComment, listComments } = await import('../src/comments.ts');
  await store.writeFile(id, 'main', 'rewritten.tex', TEXT);
  const cid = await suggest('rewritten.tex');
  await editComment(id, cid, { suggestion: 'numbers' });
  const seen = (suggestion) => app.inject({ method: 'POST', url: `/api/projects/${id}/comments/${cid}/accept`, payload: { branch: 'main', suggestion } });
  res = await seen('findings');
  eq([res.statusCode, res.json().reason], [409, 'rewritten'], 'another suggestion than the one shown is not accepted');
  eq(disk('rewritten.tex'), TEXT, 'the text stays');
  eq((await listComments(id, 'main')).find((c) => c.id === cid).resolved, false, 'the thread is open');
  eq((await seen('numbers')).statusCode, 200, 'the one shown is');
  eq(disk('rewritten.tex'), 'The results are new.\nOur numbers hold.\n', 'and it is the new one');
}

// ---- the text is gone: refused ----
const gone = await suggest('closed.tex');
fs.writeFileSync(path.join(store.branchDir(id, 'main'), 'closed.tex'), 'Rewritten entirely.\n');
res = await accept(gone);
eq(res.statusCode, 409, 'a quote no longer in the file is refused');

await conn.disconnect();
await app.close();
console.log('comment-accept: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
