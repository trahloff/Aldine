/**
 * A comment stays with its sentence when words of it change, and says so; a
 * suggestion on changed words is not applied. A comment that lost its place
 * can be put on other words. An accepted suggestion can be taken back by who
 * accepted it, while its text stands as it was put in, with the file open or
 * closed, with LF and with CRLF.
 *
 * Real routes, collab and assistant tools on a throwaway datastore, auth off.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-comment-follow-')));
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
const collab = await import('../src/collab.ts');
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const S = 'The wells in the north are deep.';
const TEXT = `An opening line.\n${S} Those in the south are not.\nA later paragraph.\n`;
const { id } = await store.createProject('Follow', { 'x.tex': '' });
const abs = (f) => path.join(store.branchDir(id, 'main'), f);
const disk = (f) => { collab.flushBranchDocs(id, 'main'); return fs.readFileSync(abs(f), 'utf8'); };
const post = (url, payload) => app.inject({ method: 'POST', url: `/api/projects/${id}${url}`, payload });
const open = (f) => collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', f), {});
const git = (f, text) => { fs.writeFileSync(abs(f), text); collab.refreshBranchDocsFromDisk(id, 'main'); };
const list = async () => (await app.inject({ url: `/api/projects/${id}/comments?branch=main` })).json();
const listed = async (cid) => (await list()).find((c) => c.id === cid);
const add = async (f, quote, suggestion) => {
  const from = disk(f).replace(/\r\n/g, '\n').indexOf(quote);
  const res = await post('/comments', { branch: 'main', file: f, anchor: { from, to: from + quote.length, quote }, body: 'x', ...(suggestion !== undefined ? { suggestion } : {}) });
  eq(res.statusCode, 200, `comment on ${quote} (${res.body})`);
  return res.json().id;
};
const accept = (cid) => post(`/comments/${cid}/accept`, { branch: 'main' });
const undo = (cid, token) => post(`/comments/${cid}/accept/undo`, { token });
/** Types `put` over `old` in the open document, as an editor does. */
const type = async (f, old, put) => {
  const c = await open(f);
  await c.transact((d) => { const t = d.getText('content'); const i = t.toString().indexOf(old); if (old) t.delete(i, old.length); if (put) t.insert(i, put); });
};

for (const isOpen of [true, false]) {
  const as = isOpen ? ' (open)' : ' (closed)';
  const f = `follow-${isOpen}.tex`;
  fs.writeFileSync(abs(f), TEXT);
  if (isOpen) await open(f);
  const on = await add(f, S);
  const own = await add(f, S, 'Most wells are deep.');
  const [first, word, last] = [await add(f, 'The wells', 'All wells'), await add(f, 'north', 'east'), await add(f, 'deep.', 'dry.')];
  for (const w of [word, first, last]) eq((await accept(w)).statusCode, 200, `another suggestion inside the sentence${as}`);
  const now = 'All wells in the east are dry.';
  const c = await listed(on);
  eq([disk(f).slice(c.at.from, c.at.to), c.at.line, c.changed, c.lost, c.anchor.quote], [now, 2, true, undefined, S], `the comment is on the changed sentence, with its first quote${as}`);
  const before = disk(f);
  const no = await accept(own);
  eq([no.statusCode, no.json().reason], [409, 'gone'], `the suggestion on the whole sentence is refused${as}`);
  check(/was changed since.*nothing was applied.*by hand/.test(no.json().error), `with why (got ${no.body})`);
  eq([disk(f), (await listed(own)).resolved], [before, false], `and changes nothing${as}`);
  // a comment made on the changed place by offsets and the old words is refused, as before
  eq((await post('/comments', { branch: 'main', file: f, anchor: { ...c.anchor, from: c.at.from, to: c.at.from + S.length }, body: 'x' })).statusCode, 409, `no new comment quotes words that are gone${as}`);
}
{
  // renamed after its words changed: it goes along
  const f = 'moves.tex';
  fs.writeFileSync(abs(f), TEXT);
  const on = await add(f, S);
  await type(f, 'north', 'east');
  eq((await post('/file/rename', { branch: 'main', from: f, to: 'moved.tex' })).statusCode, 200, 'renamed');
  const c = await listed(on);
  eq([c.file, c.changed, c.at?.line], ['moved.tex', true, 2], 'still on its sentence');
}

// ---- attached again ----
{
  const f = 'lost.tex';
  fs.writeFileSync(abs(f), TEXT);
  fs.writeFileSync(abs('other.tex'), 'Elsewhere the wells are deep in the north.\n');
  const on = await add(f, S), sugg = await add(f, S, 'Most wells are deep.');
  const attach = (cid, file, quote, from = disk(file).indexOf(quote)) => post(`/comments/${cid}/attach`, { file, anchor: { from, to: from + quote.length, quote } });
  eq([(await attach(on, f, 'A later paragraph.')).json().reason], ['attached'], 'one that has its place keeps it');
  git(f, TEXT.replace(`${S} `, ''));
  eq((await listed(on)).lost, 'gone', 'the sentence deleted: detached');
  eq((await attach(on, f, 'not there', 3)).json().reason, 'text_changed', 'words that are not there are refused');
  eq((await attach(on, 'none.tex', 'x', 0)).statusCode, 404, 'and a file that is not');
  eq((await attach(on, f, 'Those in the south')).statusCode, 200, 'attached to other words');
  let c = await listed(on);
  eq([c.at.line, c.changed, c.lost, c.anchor.quote, c.madeOn], [2, undefined, undefined, 'Those in the south', S], 'its place, and what it was made on');
  eq((await attach(on, f, 'A later')).json().reason, 'attached', 'a second person comes too late');
  eq((await attach(sugg, 'other.tex', 'the wells are deep')).statusCode, 200, 'a suggestion, in another file');
  c = await listed(sugg);
  eq([c.file, c.at.line, c.madeOn], ['other.tex', 1, S], 'is there');
  const no = await accept(sugg);
  eq([no.statusCode, no.json().reason, disk('other.tex')], [409, 'other-words', 'Elsewhere the wells are deep in the north.\n'], 'and is not applied to words it was not written for');
  eq((await listed(sugg)).resolved, false, 'it stays open');
  const [r] = [await add(f, 'A later')];
  await post(`/comments/${r}/resolve`, { resolved: true });
  git(f, disk(f).replace('A later', 'One'));
  eq((await attach(r, f, 'Those')).json().reason, 'resolved', 'a resolved thread is reopened first');
}

// ---- an accepted suggestion taken back ----
for (const isOpen of [true, false]) for (const crlf of [false, true]) {
  const as = ` (${isOpen ? 'open' : 'closed'}${crlf ? ', CRLF' : ''})`;
  const bytes = (t) => (crlf ? t.replace(/\n/g, '\r\n') : t);
  for (const [what, quote, put] of [['a word', 'north', 'east'], ['a sentence', S, 'Most wells\nare deep.'], ['a deletion', ' in the north', ''], ['a deletion at the start', 'An opening line.\n', '']]) {
    const f = `undo-${isOpen}-${crlf}-${what.replace(/ /g, '-')}.tex`;
    fs.writeFileSync(abs(f), bytes(TEXT));
    if (isOpen) await open(f);
    const cid = await add(f, quote, put);
    const res = (await accept(cid)).json();
    eq(typeof res.undo, 'string', `${what}: accepted, with a way back${as}`);
    eq(disk(f), bytes(TEXT.replace(quote, put)), `${what}: applied${as}`);
    check(!JSON.stringify(await list()).includes(res.undo), 'the list does not hand the way back to others');
    eq((await undo(cid, 'other')).json().reason, 'over', `${what}: only who accepted it${as}`);
    // text beside it stays
    if (isOpen) await type(f, 'A later', 'A much later');
    else git(f, disk(f).replace('A later', 'A much later'));
    const back = await undo(cid, res.undo);
    eq([back.statusCode, disk(f)], [200, bytes(TEXT.replace('A later', 'A much later'))], `${what}: taken back${as} ${back.body}`);
    const c = await listed(cid);
    eq([c.resolved, c.suggestion, c.changed, c.lost, c.anchor.quote], [false, put, undefined, undefined, quote], `${what}: an open suggestion again${as}`);
    eq((await undo(cid, res.undo)).json().reason, 'over', `${what}: once${as}`);
    const again = await accept(cid);
    eq([again.statusCode, disk(f)], [200, bytes(TEXT.replace('A later', 'A much later').replace(quote, put))], `${what}: and accepted again${as}`);
  }
}
for (const [what, change] of [['typed into', (f) => type(f, 'eastern', 'east and')], ['deleted', (f) => type(f, 'eastern', '')], ['file deleted', (f) => app.inject({ method: 'DELETE', url: `/api/projects/${id}/file?branch=main&path=${f}` })]]) {
  const f = `no-${what.replace(/ /g, '-')}.tex`;
  fs.writeFileSync(abs(f), TEXT);
  await open(f);
  const cid = await add(f, 'north', 'eastern part');
  const { undo: token } = (await accept(cid)).json();
  await change(f);
  const before = fs.existsSync(abs(f)) && disk(f);
  const no = await undo(cid, token);
  eq(no.statusCode, 409, `${what}: refused`);
  check(/can no longer be undone/.test(no.json().error), `${what}: with why (got ${no.body})`);
  eq([fs.existsSync(abs(f)) && disk(f), (await listed(cid)).resolved], [before, true], `${what}: nothing changed`);
}
{
  const f = 'gap.tex';
  fs.writeFileSync(abs(f), TEXT);
  await open(f);
  const cid = await add(f, ' in the north', '');
  const { undo: token } = (await accept(cid)).json();
  await (await open(f)).transact((d) => { const t = d.getText('content'); t.insert(t.toString().indexOf(' are deep'), '-to-be'); });
  eq([(await undo(cid, token)).statusCode, disk(f)], [409, TEXT.replace('wells in the north', 'wells-to-be')], 'typed where a deletion closed up: left alone');
  const gone = await add(f, 'later', 'last');
  const t = (await accept(gone)).json().undo;
  await app.inject({ method: 'DELETE', url: `/api/projects/${id}/comments/${gone}` });
  eq((await undo(gone, t)).json().reason, 'deleted', 'its thread deleted: said so');
}
{
  // typed over, and that undone in the editor: the text stands as it was put in, by other characters
  const f = 'retyped.tex';
  fs.writeFileSync(abs(f), TEXT);
  const cid = await add(f, 'north', 'east');
  const { undo: token } = (await accept(cid)).json();
  await type(f, 'east', 'WEST');
  await type(f, 'WEST', 'east');
  eq([(await undo(cid, token)).statusCode, disk(f)], [200, TEXT], 'and can be taken back');
}
{
  // the save of the thread fails: the text is as it was
  const f = 'unsaved.tex';
  fs.writeFileSync(abs(f), TEXT);
  const cid = await add(f, 'north', 'east');
  const { undo: token } = (await accept(cid)).json();
  const s = db();
  s.updateComments = async () => { throw new Error('disk full'); };
  eq((await undo(cid, token)).statusCode, 500, 'the save fails');
  delete s.updateComments;
  eq([disk(f), (await listed(cid)).resolved], [TEXT.replace('north', 'east'), true], 'nothing changed');
  eq([(await undo(cid, token)).statusCode, disk(f)], [200, TEXT], 'the next try takes it back');
}

await app.close();
console.log('comment-follow: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
