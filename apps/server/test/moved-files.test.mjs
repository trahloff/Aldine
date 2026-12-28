/**
 * A file renamed, moved or deleted while a tab has it open. The document goes
 * on under the new path with its history, so a tab's copy, with edits the
 * server never got, merges into it once and nothing is doubled. GET
 * /file/moved says where a file went, telling several files that had one path
 * after another apart by the tab's copy.
 *
 * Real routes and collab on a throwaway JSON datastore, auth off.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-moved-')));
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
const moved = await import('../src/movedFiles.ts');
const gitops = await import('../src/gitops.ts');

const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();

const TEXT = 'The first paragraph.\n\nThe second one.\n';
const { id } = await store.createProject('Moved', {
  'main.tex': '\\documentclass{article}\n', 'sections/a.tex': TEXT, 'sections/b.tex': 'b\n', 'c.tex': 'another file\n', 'case.tex': TEXT,
});
const disk = (rel) => fs.readFileSync(path.join(store.branchDir(id, 'main'), rel), 'utf8');
const rename = async (from, to, author) => {
  const r = await app.inject({ method: 'POST', url: `/api/projects/${id}/file/rename`, payload: { branch: 'main', from, to, ...(author ? { author } : {}) } });
  eq(r.statusCode, 200, `${from} is renamed to ${to}: ${r.body}`);
};
const del = (rel, author) => app.inject({ method: 'DELETE', url: `/api/projects/${id}/file?branch=main&path=${encodeURIComponent(rel)}${author ? `&author=${author}` : ''}` });
const where = async (rel, doc) => (await app.inject({ url: `/api/projects/${id}/file/moved?branch=main&path=${encodeURIComponent(rel)}${doc ? `&doc=${[...doc.store.clients.keys()].filter((c) => c !== doc.clientID).join(',')}` : ''}` })).json();
const open = (rel) => collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', rel), {});
/** What a tab that has `rel` open holds. */
async function tabOn(rel) {
  const conn = await open(rel);
  const doc = new Y.Doc();
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(conn.document));
  await conn.disconnect();
  return doc;
}
/** The tab connects under `rel`, delivers what it has, and the text goes to disk. */
async function connect(doc, rel) {
  const conn = await open(rel);
  check(Y.encodeStateVector(conn.document).length > 1, `${rel} has a document`);
  await conn.transact((d) => Y.applyUpdate(d, Y.encodeStateAsUpdate(doc)));
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(conn.document));
  collab.flushBranchDocs(id, 'main');
  await conn.disconnect();
}
const type = (doc, at, text) => doc.getText('content').insert(at, text);

// ---- a rename: undelivered edits arrive once ----
const tab = await tabOn('sections/a.tex');
await rename('sections/a.tex', 'sections/new.tex', 'Ada');
type(tab, 0, 'LATE ');
eq(await where('sections/a.tex', tab), { known: true, now: 'sections/new.tex', by: 'Ada' }, 'the tab learns the new path and who did it');
await connect(tab, 'sections/new.tex');
eq(disk('sections/new.tex'), `LATE ${TEXT}`, 'its edit is in the renamed file, and nothing is doubled');

// ---- renamed back at once: the old save that is still due writes nothing ----
const conn = await open('sections/new.tex');
await conn.transact((d) => d.getText('content').insert(0, 'KEEP '));
const old = conn.document;
await rename('sections/new.tex', 'sections/a.tex');
type(tab, 0, 'AGAIN ');
await connect(tab, 'sections/a.tex');
eq(disk('sections/a.tex').split('KEEP ').length, 2, 'typed right before the rename: there once');
const now = disk('sections/a.tex');
collab.writeDocToDisk(collab.docName(id, 'main', 'sections/new.tex'), old);
await rename('sections/a.tex', 'sections/new.tex');
collab.writeDocToDisk(collab.docName(id, 'main', 'sections/new.tex'), old);
eq(disk('sections/new.tex'), now, 'the save due for the document before does not write over it');
eq((await where('sections/new.tex', tab)).now, 'sections/new.tex', 'a file that is there is where it is');

// ---- two renames and a folder move, seen by a tab that slept through them ----
type(tab, 0, 'ASLEEP ');
await rename('sections/new.tex', 'sections/newer.tex');
await rename('sections', 'parts', 'Ben');
eq(await where('sections/new.tex', tab), { known: true, now: 'parts/newer.tex', by: 'Ben' }, 'the whole way is followed');
await connect(tab, 'parts/newer.tex');
eq(disk('parts/newer.tex'), `ASLEEP ${now}`, 'and the edit arrives once');

// ---- the old name given to another file, and that one moved on ----
await tabOn('c.tex');
await rename('c.tex', 'sections/new.tex');
const other = await tabOn('sections/new.tex');
eq((await where('sections/new.tex', tab)).now, 'parts/newer.tex', 'the tab with the first file is not sent to the second');
eq((await where('sections/new.tex', other)).now, 'sections/new.tex', 'the one with the second stays');
await rename('sections/new.tex', 'd.tex');
eq((await where('sections/new.tex', other)).now, 'd.tex', 'and follows its own file');
eq((await where('sections/new.tex', tab)).now, 'parts/newer.tex', 'as the first does');

// ---- a former name used again: its old document stays with the file that moved ----
const refusedAt = async (doc, rel) => {
  const conn = await open(rel);
  const theirs = conn.document.store.clients;
  await conn.disconnect();
  return ![...doc.store.clients.keys()].some((c) => theirs.has(c));
};
await store.writeFile(id, 'main', 'never-opened.tex', 'fresh\n');
const b = await tabOn('parts/b.tex');
await rename('parts/b.tex', 'parts/b2.tex');
await rename('never-opened.tex', 'parts/b.tex');
await collab.refreshBranchDocsFromDisk(id, 'main');
check(await refusedAt(b, 'parts/b.tex'), 'a file nobody had open, renamed to it, has a document of its own');
eq((await where('parts/b.tex', b)).now, 'parts/b2.tex', 'and the tab is sent to its file');
await rename('parts/b2.tex', 'parts/b3.tex');
await store.writeFile(id, 'main', 'parts/b2.tex', 'made new\n');
await collab.refreshBranchDocsFromDisk(id, 'main');
check(await refusedAt(b, 'parts/b2.tex'), 'so has one made new there');

// ---- no document to tell the files of one name apart: the last of them ----
await store.writeFile(id, 'main', 'link.tex', 'one\n');
await rename('link.tex', 'linked.tex');
eq((await where('link.tex')).now, 'linked.tex', 'an old link leads to the renamed file');
await store.writeFile(id, 'main', 'link.tex', 'two\n');
eq((await del('link.tex', 'Ada')).statusCode, 200, 'the second is deleted');
eq(await where('link.tex'), { known: true, now: null, by: 'Ada' }, 'and not to the first once its name was another file\'s');
await store.writeFile(id, 'main', 'old/one.tex', 'one\n');
await store.writeFile(id, 'main', 'old/two.tex', 'two\n');
await rename('old/one.tex', 'kept/first.tex');
await rename('old', 'older');
eq((await where('old/one.tex')).now, 'kept/first.tex', 'what became of its folder later is not its way');
eq((await del('older')).statusCode, 200, 'the folder is deleted');
eq([(await where('old/one.tex')).now, (await where('old/two.tex')).now], ['kept/first.tex', null], 'which is so for the file still in it only');

// ---- only the case ----
const cased = await tabOn('case.tex');
const r = await app.inject({ method: 'POST', url: `/api/projects/${id}/file/rename`, payload: { branch: 'main', from: 'case.tex', to: 'Case.tex' } });
if (r.statusCode === 409) eq(disk('case.tex'), TEXT, 'refused where the disk ignores case, and nothing changes');
else {
  type(cased, 0, 'X ');
  eq((await where('case.tex', cased)).now, 'Case.tex', 'a rename of the case only is followed');
  await connect(cased, 'Case.tex');
  eq(disk('Case.tex'), `X ${TEXT}`, 'with the edit once');
}

// ---- deleted, and brought back by the undo ----
const gone = await tabOn('d.tex');
const res = (await del('d.tex', 'Cleo')).json();
eq(await where('d.tex', gone), { known: true, now: null, by: 'Cleo' }, 'a deletion says who');
type(gone, 0, 'UNSENT ');
const undone = await app.inject({ method: 'POST', url: `/api/projects/${id}/revert`, payload: { branch: 'main', hashes: [res.commit] } });
eq(undone.statusCode, 200, `the deletion is undone: ${undone.body}`);
eq((await where('d.tex', gone)).now, 'd.tex', 'the file is where it was');
await connect(gone, 'd.tex');
eq(disk('d.tex'), 'UNSENT another file\n', 'and the edit the tab still had is in it once');

// ---- typed while the deletion is on its way: the undo has it too ----
for (const manual of [false, true]) {
  const rel = `typed-${manual}.tex`;
  await store.writeFile(id, 'main', rel, 'start\n');
  await store.updateMeta(id, (m) => ({ ...m, manualCommits: manual }));
  const c = await open(rel);
  const name = collab.docName(id, 'main', rel);
  let answered = false;
  const deleting = del(rel).then((x) => { answered = true; return x.json(); });
  let last = '';
  for (let i = 0; !answered; i++) {
    if (collab.hocuspocus.documents.get(name) === c.document) {
      await c.transact((d) => d.getText('content').insert(0, `w${i} `));
      last = c.document.getText('content').toString();
    }
    await new Promise((r) => setTimeout(r, 1));
  }
  const removed = await deleting;
  check(last.includes('w0 '), 'words arrived while the deletion ran');
  const undo = manual
    ? await app.inject({ method: 'POST', url: `/api/projects/${id}/undo`, payload: { branch: 'main', token: removed.undo } })
    : await app.inject({ method: 'POST', url: `/api/projects/${id}/revert`, payload: { branch: 'main', hashes: [removed.commit] } });
  eq(undo.statusCode, 200, `undone: ${undo.body}`);
  eq(disk(rel), last, `the last word before the deletion is back (${manual ? 'manual commits' : 'autosave'})`);
}
await store.updateMeta(id, (m) => ({ ...m, manualCommits: false }));

// ---- what the server cannot know ----
fs.renameSync(path.join(store.branchDir(id, 'main'), 'd.tex'), path.join(store.branchDir(id, 'main'), 'e.tex'));
eq(await where('d.tex', gone), { known: false, now: null }, 'a rename outside Aldine is not put down to the deletion that was undone');
eq(await where('never.tex'), { known: false, now: null }, 'nothing is known of a path nobody renamed here');
eq((await app.inject({ url: `/api/projects/${id}/file/moved?branch=main&path=../x` })).statusCode, 400, 'a path outside the project is refused');

// ---- one question about a file renamed over and over ----
const long = await open('main.tex');
await long.transact((d) => { const t = d.getText('content'); for (let i = 0; i < 12_000; i++) t.insert((i * 7919) % (t.length + 1), 'a long history '); });
await long.disconnect();
for (let i = 0; i < 500 && collab.hocuspocus.documents.has(collab.docName(id, 'main', 'main.tex')); i++) await new Promise((r) => setTimeout(r, 10));
for (let i = 0; i < 240; i++) { moved.noteMoved(id, { branch: 'main', from: 'main.tex', to: 'x.tex' }); moved.noteMoved(id, { branch: 'main', from: 'x.tex', to: 'main.tex' }); }
const began = Date.now();
eq(await where('main.tex', { clientID: 0, store: { clients: new Map([[424242, []]]) } }), { known: false, now: null }, 'another copy is not taken for it');
check(Date.now() - began < 1500, `its document is read once, not per rename (${Date.now() - began} ms)`);

// ---- a path in the list that no request could name ----
moved.noteMoved(id, { branch: 'main', from: 'odd.tex', to: '.git' });
moved.noteMoved(id, { branch: 'main', from: 'odd2.tex', to: '../main/main.tex' });
eq([(await where('odd.tex')).now, (await where('odd2.tex')).now], [null, null], 'is not answered');

// ---- the list ----
eq(moved.trailsOf(id, 'other', 'sections/a.tex').length, 0, 'another branch has its own');
eq(moved.trailsOf(id, 'main', 'sections/a.tex', Date.now() + moved.MOVED_TTL_MS + 1000).length, 0, 'it is forgotten after a week');
for (let i = 0; i < moved.MOVED_MAX + 5; i++) moved.noteMoved(id, { branch: 'x', from: `${i}`, to: `${i}n` });
eq(moved.trailsOf(id, 'x', '4').length, 0, 'the oldest go first');
eq(moved.trailsOf(id, 'x', '5').length, 1, 'past the limit only');
moved.forgetBranchMoved(id, 'x');
eq(moved.trailsOf(id, 'x', '9').length, 0, 'and with their branch');

// through the routes that delete a branch and a project
await gitops.createBranch(id, 'draft', 'main');
const post = (url, payload) => app.inject({ method: 'POST', url, payload });
eq((await post(`/api/projects/${id}/file/rename`, { branch: 'draft', from: 'main.tex', to: 'paper.tex' })).statusCode, 200, 'renamed on a branch');
eq(moved.trailsOf(id, 'draft', 'main.tex').length, 1, 'noted there');
eq((await app.inject({ method: 'DELETE', url: `/api/projects/${id}/branches?name=draft&force=1` })).statusCode, 200, 'the branch is deleted');
eq(moved.trailsOf(id, 'draft', 'main.tex').length, 0, 'the list forgets it');
moved.noteMoved(id, { branch: 'main', from: 'p.tex', to: 'q.tex' });
const list = path.join(process.env.META_DIR, 'moved-files', `${id}.json`);
check(fs.existsSync(list), 'the project has a list');
await store.deleteProject(id);
check(!fs.existsSync(list), 'which goes with the project');

await app.close();
console.log('moved-files: all assertions passed');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
