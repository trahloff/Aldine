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
const { charIds, makeAnchor } = await import('../src/anchors.ts');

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
  const bad = await suggest('ahead.tex', { before: 'x'.repeat(5000), after: 7, start: { client: 'a' } });
  const stored = (await db().loadComments(id)).find((c) => c.id === bad);
  check((stored.anchor.before ?? '').length <= 400 && stored.anchor.after !== 7 && stored.anchor.start?.client !== 'a', 'context over the limit is not stored');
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
  eq((await accept('old-one')).statusCode, 200, 'the other is');
  eq(disk('old.tex'), `${ABOVE}${TEXT.replace('Other', 'Earlier')}`, 'in its place');
}

await app.close();
console.log('comment-places: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
