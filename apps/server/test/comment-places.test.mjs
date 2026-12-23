/**
 * Accept, the comment list and the assistant's tools agree on where a comment
 * is, and Accept changes that text or nothing: after typing by two people, a
 * change of the files by git, a restart of the document, a rename, a revert,
 * with the file open or closed, with LF and with CRLF.
 *
 * Real routes and collab on a throwaway datastore, auth off.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-comment-places-')));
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
const { charIds, hashText, makeAnchor } = await import('../src/anchors.ts');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const TEXT = 'The results are new.\nOther work came first.\nOur results hold.\nMore results follow later.\n';
const WANT = (above = '') => `${above}${TEXT.replace('Our results', 'Our findings')}`;
const ABOVE = 'A longer opening line.\n';
const { id } = await store.createProject('Places', { 'x.tex': '' });
const abs = (f) => path.join(store.branchDir(id, 'main'), f);
const disk = (f) => fs.readFileSync(abs(f), 'utf8');
const post = (url, payload) => app.inject({ method: 'POST', url: `/api/projects/${id}${url}`, payload });
const open = (f) => collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', f), {});
const git = (f, text) => { fs.writeFileSync(abs(f), text); collab.refreshBranchDocsFromDisk(id, 'main'); };
const listed = async (cid) => (await app.inject({ url: `/api/projects/${id}/comments?branch=main` })).json().find((c) => c.id === cid);
const accept = (cid) => post(`/comments/${cid}/accept`, { branch: 'main' });
const suggest = async (f, extra = {}) => {
  const from = TEXT.indexOf('results hold');
  const res = await post('/comments', { branch: 'main', file: f, anchor: { from, to: from + 7, quote: 'results', ...extra }, body: 'Word', suggestion: 'findings' });
  check(res.statusCode === 200, `comment on ${f} (got ${res.statusCode} ${res.body})`);
  return res.json().id;
};
let n = 0;
/** A file with a suggestion on the second "results"; `change` moves things, then the list and Accept are asked. */
async function scene(name, { crlf = false, line = 4, want = WANT(ABOVE), change }) {
  const bytes = (t) => (crlf ? t.replace(/\n/g, '\r\n') : t);
  const f = `s${n++}.tex`;
  fs.writeFileSync(abs(f), bytes(TEXT));
  const cid = await suggest(f);
  const file = (await change(f, bytes)) ?? f;
  const c = await listed(cid);
  if (want === null) {
    eq([c.at, c.lost], [undefined, 'gone'], `${name}: listed as gone`);
    const before = disk(file);
    const res = await accept(cid);
    eq(res.statusCode, 409, `${name}: refused`);
    check(/changed or deleted.*nothing was applied.*by hand/.test(res.json().error), `${name}: with why and what to do (got ${res.body})`);
    eq([disk(file), (await listed(cid)).resolved], [before, false], `${name}: nothing changed`);
  } else {
    eq(c.at?.line, line, `${name}: listed on its line (${JSON.stringify([c.at, c.lost])})`);
    const res = await accept(cid);
    check(res.statusCode === 200, `${name}: accepted (got ${res.statusCode} ${res.body})`);
    eq(disk(file), bytes(want), `${name}: the text it was made on`);
  }
}

for (const crlf of [false, true]) {
  const as = crlf ? ' (CRLF)' : '';
  await scene(`nothing changed${as}`, { crlf, line: 3, want: WANT(), change: () => {} });
  await scene(`git, file closed${as}`, { crlf, change: (f, b) => git(f, b(ABOVE + TEXT)) });
  await scene(`git, file open${as}`, { crlf, change: async (f, b) => { await open(f); git(f, b(ABOVE + TEXT)); } });
  await scene(`two people typing${as}`, {
    crlf, want: `Hi. ${WANT(ABOVE)}`,
    change: async (f) => {
      const [a, b] = [await open(f), await open(f)];
      await a.transact((d) => d.getText('content').insert(0, ABOVE));
      await b.transact((d) => d.getText('content').insert(0, 'Hi. '));
    },
  });
  await scene(`its line deleted by git${as}`, { crlf, want: null, change: (f, b) => git(f, b(TEXT.replace('Our results hold.\n', ''))) });
}
await scene('typed, then closed and loaded again', {
  change: async (f) => {
    const c = await open(f);
    await c.transact((d) => d.getText('content').insert(0, ABOVE));
    collab.flushBranchDocs(id, 'main');
    await c.disconnect();
    for (let i = 0; i < 100 && collab.hocuspocus.documents.has(collab.docName(id, 'main', f)); i++) await new Promise((r) => setTimeout(r, 20));
    check(!collab.hocuspocus.documents.has(collab.docName(id, 'main', f)), 'the document was unloaded, as by a restart');
    await open(f);
  },
});
await scene('its snapshot lost', { change: (f) => { fs.rmSync(path.join(tmp, 'meta', 'yjs'), { recursive: true, force: true }); git(f, ABOVE + TEXT); } });
await scene('its line deleted by a person', {
  want: null,
  change: async (f) => { const c = await open(f); await c.transact((d) => d.getText('content').delete(TEXT.indexOf('Our'), 18)); collab.flushBranchDocs(id, 'main'); },
});
await scene('its line deleted and brought back by a revert', {
  change: (f) => { git(f, ABOVE + TEXT); git(f, ABOVE + TEXT.replace('Our results hold.\n', '')); git(f, ABOVE + TEXT); },
});
const rename = async (f, to) => { const r = await post('/file/rename', { branch: 'main', from: f, to }); check(r.statusCode === 200, `rename (got ${r.body})`); return to; };
await scene('edited, renamed, edited', {
  want: WANT(`Second.\n${ABOVE}`), line: 5,
  change: async (f) => {
    // enough that the text it was made in says little: the rename carries the place over
    git(f, ABOVE + TEXT);
    await rename(f, `r-${f}`);
    git(`r-${f}`, `Second.\n${ABOVE}${TEXT}`);
    return `r-${f}`;
  },
});

// ---- a resolved thread: never called lost without a search for its text ----
{
  const f = 'resolved.tex';
  fs.writeFileSync(abs(f), TEXT);
  const [kept, goes] = [await suggest(f), await suggest(f)];
  for (const cid of [kept, goes]) await post(`/comments/${cid}/resolve`, { resolved: true });
  eq((await listed(kept)).at.line, 3, 'nothing changed: listed on its line');
  git(f, ABOVE + TEXT.replace('Our results hold', 'So our results hold'));
  git(f, ABOVE + TEXT.replace('Our results hold', 'All our results hold'));
  const c = await listed(kept);
  eq([c.resolved, c.at, c.lost], [true, undefined, undefined], 'the words beside it changed: no place named, and not called gone');
  const { placeOf } = await import('../src/commentPlaces.ts');
  const text = disk(f);
  const at = placeOf(c, collab.commentText(id, 'main', f));
  eq(text.slice(at.from, at.to + 5), 'results hold', 'asked for, it is found');
  git(f, ABOVE + TEXT.replace('Our results hold.\n', ''));
  eq(placeOf(c, collab.commentText(id, 'main', f)), { lost: 'gone' }, 'and gone once it is');
  git(f, ABOVE + TEXT.replace('Our results hold', 'New results hold') + 'More results.\n'.repeat(300));
  const many = collab.commentText(id, 'main', f);
  let searched = 0;
  eq(placeOf(c, { ...many, place: (x) => { searched++; return many.place(x); } }), { lost: 'unclear' }, 'its words stand there hundreds of times: not known');
  eq(searched, 0, 'and not searched for');
}

// ---- two places that fit alike: refused, and the same answer everywhere ----
{
  fs.writeFileSync(abs('rows.tex'), '0 & 0 \\\\\n0 & 0 \\\\\n0 & 0 \\\\\n');
  const res = await post('/comments', { branch: 'main', file: 'rows.tex', anchor: { from: 9, to: 14, quote: '0 & 0' }, body: 'Fill in', suggestion: '1 & 0' });
  const cid = res.json().id;
  eq((await listed(cid)).at.line, 2, 'one of three equal rows, unchanged: known');
  git('rows.tex', '0 & 0 \\\\\n0 & 0 \\\\\n');
  eq((await listed(cid)).lost, 'unclear', 'one of them gone: not known');
  const no = await accept(cid);
  eq([no.statusCode, no.json().reason], [409, 'unclear'], 'refused');
  check(/more than one place.*nothing was applied/.test(no.json().error), `with why (got ${no.body})`);
  eq(disk('rows.tex'), '0 & 0 \\\\\n0 & 0 \\\\\n', 'and no row changed');
}

// ---- the editor sends the anchor it read, with text the server has not got yet ----
{
  fs.writeFileSync(abs('ahead.tex'), TEXT);
  const conn = await open('ahead.tex');
  const tab = new Y.Doc();
  Y.applyUpdate(tab, Y.encodeStateAsUpdate(conn.document));
  const ytext = tab.getText('content');
  ytext.insert(0, ABOVE);
  const from = ytext.toString().indexOf('results hold');
  const sent = { ...makeAnchor(ytext.toString(), from, from + 7), ...charIds(ytext, from, from + 7) };
  const cid = await suggest('ahead.tex', sent);
  eq((await listed(cid)).at.line, 3, 'before the typing arrives');
  Y.applyUpdate(conn.document, Y.encodeStateAsUpdate(tab));
  eq((await listed(cid)).at.line, 4, 'and after');
  const at = conn.document.getText('content').toString().indexOf('results hold');
  const bad = await suggest('ahead.tex', { from: at, to: at + 7, before: 'x'.repeat(5000), after: 7, start: { client: 'a' }, twin: 0.9 });
  const stored = (await db().loadComments(id)).find((c) => c.id === bad);
  eq([stored.anchor.before.slice(-4), stored.anchor.before.length <= 400, typeof stored.anchor.start.client], ['Our ', true, 'number'], 'what finds a comment again is read here, not taken from the client');
}

// ---- a thread shows the text that Accept replaces ----
{
  const T = 'A typo teh here.\nWe find a positive effect.\n';
  fs.writeFileSync(abs('forged.tex'), T);
  const from = T.indexOf('positive');
  const forged = { from, to: from + 3, quote: 'teh', before: 'We find a ', after: 'itive effect.\n', textHash: hashText(T) };
  const res = await post('/comments', { branch: 'main', file: 'forged.tex', anchor: forged, body: 'Typo', suggestion: 'the' });
  eq(res.statusCode, 409, `offsets on other text than the quote are refused (got ${res.body})`);
  const now = await db().loadComments(id);
  await db().saveComments(id, [...now, { branch: 'main', file: 'forged.tex', author: 'R', body: 'x', resolved: false, createdAt: new Date().toISOString(), replies: [], id: 'forged', anchor: forged, suggestion: 'the' }]);
  eq((await accept('forged')).statusCode, 409, 'and one that was stored is not applied');
  eq(disk('forged.tex'), T, 'to any text');
}

// ---- accepted once, however often it is asked for ----
for (const isOpen of [false, true]) {
  const f = `twice-${isOpen}.tex`;
  fs.writeFileSync(abs(f), TEXT);
  if (isOpen) await open(f);
  const from = TEXT.indexOf('results hold');
  const add = async () => (await post('/comments', { branch: 'main', file: f, anchor: { from: disk(f).indexOf('results hold'), to: disk(f).indexOf('results hold') + 7, quote: 'results' }, body: 'x', suggestion: 'results (see X)' })).json().id;
  const cid = await add();
  // a datastore that takes its time, as Postgres does: both have read the thread before either resolves it
  const slow = db();
  slow.loadComments = async (...args) => { const list = await Object.getPrototypeOf(slow).loadComments.apply(slow, args); await new Promise((r) => setTimeout(r, 30)); return list; };
  const both = await Promise.all([accept(cid), accept(cid)]);
  delete slow.loadComments;
  eq(both.map((r) => r.statusCode).sort(), [200, 409], `two people at once, file ${isOpen ? 'open' : 'closed'}: one of them applies it`);
  const third = await accept(cid);
  eq([third.statusCode, third.json().reason], [409, 'resolved'], 'and once more: refused');
  check(/already applied/.test(third.json().error), `with why (got ${third.body})`);
  eq(disk(f), TEXT.slice(0, from) + TEXT.slice(from).replace('results', 'results (see X)'), 'applied once');
}

// ---- saving the thread fails: nothing is applied, and the next Accept applies it once ----
for (const isOpen of [false, true]) {
  const f = `unsaved-${isOpen}.tex`;
  fs.writeFileSync(abs(f), TEXT);
  if (isOpen) await open(f);
  const from = TEXT.indexOf('results hold');
  const cid = (await post('/comments', { branch: 'main', file: f, anchor: { from, to: from + 7, quote: 'results' }, body: 'x', suggestion: 'results (see X)' })).json().id;
  const store2 = db();
  store2.updateComments = async () => { throw new Error('disk full'); };
  eq((await accept(cid)).statusCode, 500, `the save fails, file ${isOpen ? 'open' : 'closed'}`);
  delete store2.updateComments;
  collab.flushBranchDocs(id, 'main');
  eq([disk(f), (await listed(cid)).resolved], [TEXT, false], 'the text is as it was and the thread open');
  eq((await accept(cid)).statusCode, 200, 'the next Accept applies it');
  eq(disk(f), TEXT.replace('results hold', 'results (see X) hold'), 'once');
}

// ---- a comment stored by an earlier version ----
{
  fs.writeFileSync(abs('old.tex'), TEXT);
  const from = TEXT.indexOf('results hold');
  const base = { branch: 'main', file: 'old.tex', author: 'Ada', body: 'x', resolved: false, createdAt: new Date().toISOString(), replies: [] };
  await db().saveComments(id, [...await db().loadComments(id),
    { ...base, id: 'old-many', anchor: { from, to: from + 7, quote: 'results' }, suggestion: 'findings' },
    { ...base, id: 'old-one', anchor: { from: 21, to: 31, quote: 'Other work' }, suggestion: 'Earlier work' },
    { ...base, id: 'old-none', anchor: { from: 0, to: 4 } }]);
  git('old.tex', ABOVE + TEXT);
  eq([(await listed('old-many')).lost, (await listed('old-one')).at.line, (await listed('old-none')).lost], ['unclear', 3, 'gone'], 'a text that occurs once is found, one of several is not guessed');
  eq((await accept('old-many')).statusCode, 409, 'and not applied');
  eq((await listed('old-one')).guess, true, 'and marked as only the likely place');
  const moved = await accept('old-one');
  eq([moved.statusCode, moved.json().reason], [409, 'old'], 'which Accept does not change: its own text may be the one that went');
  eq(disk('old.tex'), ABOVE + TEXT, 'nothing changed');
  git('old.tex', TEXT);
  eq((await listed('old-one')).guess, undefined, 'back where it was: certain');
  eq((await accept('old-one')).statusCode, 200, 'and applied');
  eq(disk('old.tex'), TEXT.replace('Other', 'Earlier'), 'in its place');
  eq((await accept('old-many')).statusCode, 409, 'one of several stays refused, also where its offset is on one');
}

await app.close();
console.log('comment-places: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
