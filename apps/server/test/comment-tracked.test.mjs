/**
 * Tracked changes (Comment.tracked): the change is in the text already, so
 * accepting one keeps it and changes no file, and only `undo` applies the
 * suggestion, over REST and MCP, with the file closed or open, once, and can
 * be taken back like an Accept. One whose words changed is followed. One
 * stands on an empty file, while it is empty. A comment without the field is
 * stored and answered as before.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-comment-tracked-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_DATASTORE', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const { default: Fastify } = await import('fastify');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const { registerRoutes } = await import('../src/routes.ts');
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const comments = await import('../src/comments.ts');
const { makeAnchor } = await import('../src/anchors.ts');
const { createMcpServer } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: null }, '').connect(serverSide);
const client = new Client({ name: 'comment-tracked-test', version: '0.0.0' });
await client.connect(clientSide);
const mcp = async (name, args) => {
  const res = await client.callTool({ name, arguments: args });
  let body = res.content[0].text;
  try { body = JSON.parse(body); } catch { /* a sentence */ }
  return { isError: !!res.isError, body };
};

const TEXT = 'We measured new things here.\nIt was good.\n';
const { id } = await store.createProject('Tracked', { 'main.tex': 'x\n' });
await store.updateMeta(id, (m) => { m.agentAccept = true; return m; });
const file = (rel) => path.join(store.branchDir(id, 'main'), rel);
const disk = (rel) => fs.readFileSync(file(rel), 'utf8');
/** A tracked change as the importer stores one. */
const change = async (rel, kind, quote, suggestion, text = TEXT) => {
  fs.writeFileSync(file(rel), text);
  const from = text.indexOf(quote);
  const c = await comments.addComment(id, { branch: 'main', file: rel, anchor: makeAnchor(text, from, from + quote.length), author: 'Ben', body: 'Tracked change from Overleaf.', suggestion, tracked: { kind } });
  return c.id;
};
const post = (cid, what, payload = {}) => app.inject({ method: 'POST', url: `/api/projects/${id}/comments/${cid}/${what}`, payload: { branch: 'main', ...payload } });
const thread = (cid) => comments.getComment(id, cid);
const state = async (cid) => { const c = await thread(cid); return [c.resolved, c.tracked]; };

// ---- keep: the thread is settled, the file is not touched ----
let c = await change('keep.tex', 'insert', 'new ', '');
let res = await post(c, 'accept');
eq([res.statusCode, disk('keep.tex'), await state(c)], [200, TEXT, [true, { kind: 'insert' }]], 'accepting keeps what was inserted');
eq((await post(c, 'accept', { undo: true })).statusCode, 409, 'a settled one is not undone before it is open again');
await post(c, 'resolve', { resolved: false });
res = await post(c, 'accept', { undo: true });
eq([res.statusCode, disk('keep.tex'), await state(c)], [200, TEXT.replace('new ', ''), [true, { kind: 'insert', undone: true }]], 'reopened, it can be');

// ---- undo: closed file, open document, and never twice ----
c = await change('closed.tex', 'delete', 'here', 'here and there');
eq((await post(c, 'accept', { undo: true })).statusCode, 200, 'a deletion is undone');
eq(disk('closed.tex'), TEXT.replace('here', 'here and there'), 'the text is back');
await post(c, 'resolve', { resolved: false });
res = await post(c, 'accept', { undo: true });
eq([res.statusCode, res.json().reason, disk('closed.tex')], [409, 'undone', TEXT.replace('here', 'here and there')], 'a second time changes nothing');
eq((await state(c))[0], false, 'and leaves the thread as it was');

c = await change('open.tex', 'replace', 'good', 'bad');
const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'open.tex'), {});
await conn.transact((doc) => doc.getText('content').insert(0, 'A '));
eq((await post(c, 'accept', { undo: true })).statusCode, 200, 'a replacement is undone in the open document');
eq(conn.document.getText('content').toString(), `A ${TEXT.replace('good', 'bad')}`, 'where its text is now');
await conn.disconnect();

// ---- an undo taken back: the change is in the text again and its thread open ----
for (const open of [false, true]) for (const [kind, quote, suggestion] of [['insert', 'new ', ''], ['replace', 'good', 'bad'], ['delete', 'here', 'here and there'], ['insert', TEXT, '']]) {
  const as = `${kind} of ${quote.length}${open ? ', open' : ''}`;
  const rel = `back-${kind}-${quote.length}-${open}.tex`;
  const cid = await change(rel, kind, quote, suggestion);
  const doc = open ? await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', rel), {}) : null;
  const token = (await post(cid, 'accept', { undo: true })).json().undo;
  check(typeof token === 'string', `${as}: undone, with a way back`);
  const back = await post(cid, 'accept/undo', { token });
  if (doc) { collab.flushBranchDocs(id, 'main'); await doc.disconnect(); }
  eq([back.statusCode, disk(rel), await state(cid)], [200, TEXT, [false, { kind }]], `${as}: put back ${back.body}`);
  const at = (await app.inject({ url: `/api/projects/${id}/comments?branch=main` })).json().find((x) => x.id === cid);
  eq([at.at?.from, at.changed, at.anchor.quote], [TEXT.indexOf(quote), undefined, quote], `${as}: on its text`);
  eq((await post(cid, 'accept/undo', { token })).json().reason, 'over', `${as}: once`);
  eq((await post(cid, 'accept', { undo: true })).statusCode, 200, `${as}: and it can be undone again`);
}
c = await change('typed.tex', 'replace', 'good', 'bad');
{
  const { undo: token } = (await post(c, 'accept', { undo: true })).json();
  fs.writeFileSync(file('typed.tex'), TEXT.replace('good', 'badly done'));
  const no = await post(c, 'accept/undo', { token });
  eq([no.statusCode, no.json().reason, disk('typed.tex'), await state(c)], [409, 'changed', TEXT.replace('good', 'badly done'), [true, { kind: 'replace', undone: true }]], 'text typed against it since: it stays undone');
  check(/can no longer be put back/.test(no.json().error) && !/suggestion/.test(no.json().error), `and says so: ${no.json().error}`);
}

// ---- words of it changed: it is followed, not undone ----
c = await change('words.tex', 'insert', 'We measured new things here.', '');
{
  const doc = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'words.tex'), {});
  await app.inject({ url: `/api/projects/${id}/comments?branch=main` });
  const on = await collab.anchorAt(id, 'main', 'words.tex', 0, 28); // with the ids of its characters, as a move stores it
  await comments.updateThread(id, c, (x) => { x.anchor = on; });
  await doc.transact((d) => { const t = d.getText('content'); t.delete(12, 3); t.insert(12, 'old'); });
  const seen = (await app.inject({ url: `/api/projects/${id}/comments?branch=main` })).json().find((x) => x.id === c);
  eq([seen.at, seen.changed], [{ from: 0, to: 28, line: 1 }, true], 'the change is shown on its sentence');
  const no = await post(c, 'accept', { undo: true });
  eq([no.statusCode, no.json().reason, await state(c)], [409, 'gone', [false, { kind: 'insert' }]], 'and not undone');
  check(/edited or deleted since, so nothing was undone.*press Keep/.test(no.json().error), `with what to do: ${no.json().error}`);
  await doc.disconnect();
}

// ---- its text is gone, and it is attached to other words ----
for (const [rel, kind, quote, suggestion, text] of [['moved.tex', 'insert', 'new ', '', TEXT], ['moved-empty.tex', 'delete', '', 'All that was here.', '']]) {
  c = await change(rel, kind, quote, suggestion, text);
  fs.writeFileSync(file(rel), 'All of it was written again.\n');
  const on = await post(c, 'attach', { file: rel, anchor: { from: 0, to: 3, quote: 'All' } });
  eq([on.statusCode, on.json().madeOn], [200, quote], `${rel}: attached, with the words it was made on`);
  const no = await post(c, 'accept', { undo: true });
  eq([no.statusCode, no.json().reason, disk(rel)], [409, 'other-words', 'All of it was written again.\n'], `${rel}: not undone in those`);
  check(!/suggestion/.test(no.json().error), `${rel}: says so of the change: ${no.json().error}`);
  eq([(await post(c, 'accept')).statusCode, (await state(c))[0]], [200, true], `${rel}: it can be kept`);
}

// ---- the text is gone: nothing is undone, the thread stays open ----
c = await change('gone.tex', 'insert', 'new ', '');
fs.writeFileSync(file('gone.tex'), 'All of it was written again.\n');
res = await post(c, 'accept', { undo: true });
eq([res.statusCode, res.json().reason, await state(c)], [409, 'gone', [false, { kind: 'insert' }]], 'refused, and not marked as undone');
check(/nothing was undone/.test(res.json().error) && !/suggestion/.test(res.json().error), `says what happened: ${res.json().error}`);

// ---- a write that fails: the change is still in the text, and can still be undone ----
for (const settled of [false, true]) {
  c = await change(`fails-${settled}.tex`, 'insert', 'new ', '');
  const failed = await comments.resolvedByApplying(id, c, async (_applied, t) => {
    eq([t.resolved, t.tracked], [true, { kind: 'insert', undone: true }], 'marked before the text is written');
    if (settled) await comments.resolveComment(id, c, true);
    throw new Error('disk full');
  }).catch((e) => e.message);
  eq([failed, await state(c)], ['disk full', [settled, { kind: 'insert' }]], `not marked as undone${settled ? ', and what somebody else settled meanwhile stays so' : ''}`);
  if (settled) await post(c, 'resolve', { resolved: false });
  eq([(await post(c, 'accept', { undo: true })).statusCode, disk(`fails-${settled}.tex`)], [200, TEXT.replace('new ', '')], 'the next try undoes it');
}

// ---- an emptied file ----
c = await change('empty.tex', 'delete', '', 'All that was here.\n', '');
let list = (await app.inject({ url: `/api/projects/${id}/comments?branch=main` })).json();
eq(list.find((x) => x.id === c).at, { from: 0, to: 0, line: 1 }, 'has a place in the empty file');
fs.writeFileSync(file('empty.tex'), 'New text.\n');
res = await post(c, 'accept', { undo: true });
eq([res.statusCode, res.json().reason], [409, 'gone'], 'none once something is written there');
fs.writeFileSync(file('empty.tex'), '');
eq((await post(c, 'accept', { undo: true })).statusCode, 200, 'empty again, it is undone');
eq(disk('empty.tex'), 'All that was here.\n', 'and the text is back');
eq(await app.inject({ method: 'POST', url: `/api/projects/${id}/comments`, payload: { file: 'empty.tex', anchor: { from: 0, to: 0, quote: '' }, body: 'x' } }).then((r) => r.statusCode), 400, 'a comment still needs some text');

// ---- assistants ----
c = await change('agent.tex', 'insert', 'new ', '');
let r = await mcp('list_comments', { project: id, path: 'agent.tex' });
eq((r.body.comments ?? r.body.threads).map((x) => [x.tracked_change, x.suggestion]), [['insert', '']], 'the list says that it is a tracked change');
r = await mcp('edit_comment', { project: id, comment_id: c, suggestion: 'other' });
check(r.isError, 'its suggestion cannot be rewritten');
r = await mcp('accept_suggestion', { project: id, comment_id: c });
eq([r.isError, r.body.kept, disk('agent.tex')], [false, true, TEXT], 'accepting keeps it');
c = await change('agent.tex', 'insert', 'new ', '');
r = await mcp('accept_suggestion', { project: id, comment_id: c, undo: true });
eq([r.isError, r.body.undone, disk('agent.tex')], [false, true, TEXT.replace('new ', '')], 'undo takes it out');
await store.updateMeta(id, (m) => { m.agentAccept = false; return m; });
c = await change('agent.tex', 'insert', 'new ', '');
for (const undo of [false, true]) check(/person_accepts/.test(JSON.stringify((await mcp('accept_suggestion', { project: id, comment_id: c, undo })).body)), 'neither where people decide');
eq([disk('agent.tex'), (await state(c))[0]], [TEXT, false], 'and nothing changed');

// ---- a comment that is none ----
const plain = await app.inject({ method: 'POST', url: `/api/projects/${id}/comments`, payload: { file: 'gone.tex', anchor: { from: 0, to: 3, quote: 'All' }, body: 'Word', suggestion: 'Most', tracked: { kind: 'insert' } } });
check(!('tracked' in plain.json()) && !('tracked' in await thread(plain.json().id)), 'nobody can send the field');
eq((await post(plain.json().id, 'accept', { undo: true })).statusCode, 400, 'there is nothing to undo on it');
eq((await post(plain.json().id, 'accept')).statusCode, 200, 'accepting applies it, as ever');
eq(disk('gone.tex'), 'Most of it was written again.\n', 'to the text');
check(!('tracked' in await thread(plain.json().id)), 'and adds no field');

await client.close();
await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('comment-tracked: ok');
process.exit(0);
