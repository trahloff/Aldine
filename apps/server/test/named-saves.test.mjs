/**
 * Every save made for a signed-in person names them (docs/TYPING_NAMES.md):
 * each route that changes a file without a person typing it, then the save
 * that takes it. And no name for a file the save does not hold.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-named-saves-')));
const upstream = http.createServer((req, res) => {
  if (req.url.startsWith('/10.')) { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('@article{x, title={Tides}, author={Moor, Ida}, year={2020}, doi={10.1234/tides}}'); return; }
  res.writeHead(200, { 'content-type': req.url.startsWith('/keys') ? 'application/json' : 'text/plain', 'Last-Modified-Version': '3', 'Total-Results': '1' });
  res.end(req.url.startsWith('/keys') ? '{"userID":7,"username":"ben","access":{"user":{"library":true}}}' : '@book{zot1, title={From Zotero}, year={2001}}\n');
});
await new Promise((ok) => upstream.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${upstream.address().port}`;
Object.assign(process.env, {
  AUTH_ENABLED: '1', DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'),
  ALDINE_AUTOCOMMIT_MS: '600000', RL_INVITE_BURST: '100', DOI_API_BASE: base, ZOTERO_API_BASE: base,
});
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const { GUEST_COOKIE } = await import('../src/guest.ts');
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();

async function person(email, name) {
  const user = await auth.register(email, 'password123', name);
  await db().setEmailPending(user.id, null);
  return { id: user.id, name, email, cookie: `${auth.COOKIE}=${await auth.createSession(user.id)}` };
}
const call = async (method, url, who, payload) => {
  const res = await app.inject({ method, url, headers: { cookie: who.cookie }, ...(payload ? { payload } : {}) });
  eq(res.statusCode, 200, `${method} ${url} as ${who.name}: ${res.body.slice(0, 200)}`);
  return res.json();
};
const ada = await person('ada@example.org', 'Ada Lovelace');
const ben = await person('ben@example.org', 'Ben Okafor');
const BEN = 'Ben Okafor <ben.okafor@aldine.local>';
const long = (t) => Array.from({ length: 20 }, (_, i) => `${t} sentence ${i}.`).join('\n') + '\n';
async function project(files) {
  const { id } = await call('POST', '/api/projects', ada, { name: 'Tides', files });
  await call('POST', `/api/projects/${id}/share`, ada, { mode: 'private', collaborators: [ben.email] });
  const inv = (await call('GET', '/api/invitations', ben)).find((i) => i.project.id === id);
  await call('POST', `/api/invitations/${inv.id}/accept`, ben);
  return id;
}
const git = (id, ...args) => execFileSync('git', args, { cwd: store.repoDir(id), encoding: 'utf8' }).trim();
const last = (id) => git(id, 'log', '-1', '--format=%an <%ae>|%(trailers:key=Co-authored-by,valueonly,separator=%x2C)', 'main');

const P = await project({ 'main.tex': `\\documentclass{article}\n\\usepackage[style=apa]{biblatex}\n\\begin{document}\nTides shape the coast.\n\\end{document}\n`, 'x.tex': long('x'), 'figs/a.tex': long('a'), 'figs/b.tex': long('b'), 'two.tex': 'One word here.\n', '.gitignore': 'secret*\n' });
await gitops.autosave(P, 'main');
/** What Ben does, and what the next save then says; the change is news to Ada, with his name. */
async function saved(what, act) {
  const s = await call('GET', `/api/projects/${P}/since-visit?branch=main`, ada);
  await call('POST', `/api/projects/${P}/since-visit/seen`, ada, { branch: 'main', head: s.head, asOf: s.asOf });
  await act();
  await gitops.autosave(P, 'main');
  eq(last(P), `${BEN}|`, `${what}: the save names Ben`);
  const now = await call('GET', `/api/projects/${P}/since-visit?branch=main`, ada);
  eq([now.people, now.unnamed ?? false, now.maybeYours ?? false, now.files.every((f) => f.people.join() === 'Ben Okafor')], [['Ben Okafor'], false, false, true], `${what}: so Ada is told who`);
}
await saved('a rename', () => call('POST', `/api/projects/${P}/file/rename`, ben, { branch: 'main', from: 'x.tex', to: 'y.tex' }));
await saved('a folder rename', () => call('POST', `/api/projects/${P}/file/rename`, ben, { branch: 'main', from: 'figs', to: 'figures' }));
const suggest = async (file, quote, suggestion) => {
  const from = store.readFile(P, 'main', file).toString('utf8').indexOf(quote);
  return (await call('POST', `/api/projects/${P}/comments`, ada, { branch: 'main', file, anchor: { quote, from, to: from + quote.length }, body: 'Better', suggestion })).id;
};
await saved('a suggestion accepted in a closed file', async () => { await call('POST', `/api/projects/${P}/comments/${await suggest('two.tex', 'word', 'sentence')}/accept`, ben, {}); });
const doc = await collab.hocuspocus.openDirectConnection(collab.docName(P, 'main', 'two.tex'), {});
await saved('a suggestion accepted in an open file', async () => { await call('POST', `/api/projects/${P}/comments/${await suggest('two.tex', 'here', 'there')}/accept`, ben, {}); });
await doc.disconnect();
await saved('a reference added by DOI', () => call('POST', `/api/projects/${P}/references/add`, ben, { query: '10.1234/tides', branch: 'main', bibFile: 'refs.bib' }));
await call('POST', `/api/projects/${P}/zotero/link`, ada, { apiKey: 'k', libraryPrefix: 'users/7' });
eq(last(P), 'Ada Lovelace <ada.lovelace@aldine.local>|', 'the commit of a Zotero link names who linked it');
await saved('a Zotero sync', () => call('POST', `/api/projects/${P}/zotero/sync`, ben, { force: true }));
await saved('the line that loads the bibliography', async () => check((await call('POST', `/api/projects/${P}/zotero/bib-load`, ben, {})).added, 'setup: the line was added'));

// a merge, by who pressed the button
await call('POST', `/api/projects/${P}/branches`, ben, { name: 'draft', from: 'main' });
await call('PUT', `/api/projects/${P}/file`, ada, { branch: 'draft', path: 'draft.tex', content: 'Draft.\n' });
await call('PUT', `/api/projects/${P}/file`, ada, { branch: 'main', path: 'two.tex', content: 'Two.\n' });
eq((await call('POST', `/api/projects/${P}/merge`, ben, { from: 'draft', into: 'main' })).ok, true, 'merged');
eq([last(P), git(P, 'log', '-1', '--format=%s|%cn', 'main')], [`${BEN}|`, 'Merge draft into main|Aldine'], 'the merge names Ben, and is still Aldine\'s commit');

// a name is for the bytes in the commit: not for an ignored file, nor one put back
await call('PUT', `/api/projects/${P}/file`, ada, { branch: 'main', path: 'secret.txt', content: 'x' });
await call('POST', `/api/projects/${P}/file/rename`, ben, { branch: 'main', from: 'secret.txt', to: 'secret2.txt' });
await call('PUT', `/api/projects/${P}/file`, ada, { branch: 'main', path: 'two.tex', content: 'Two, by Ada.\n' });
await gitops.autosave(P, 'main');
eq(last(P), 'Ada Lovelace <ada.lovelace@aldine.local>|', 'renaming a file git ignores does not sign the next save');

// commits by hand: what waits for someone's commit names who did it
const H = await project({ 'main.tex': 'The colour of tides.\n', 'old.tex': 'Old.\n' });
await store.updateMeta(H, (m) => ({ ...m, manualCommits: true }));
const commit = () => call('POST', `/api/projects/${H}/commit`, ada, { branch: 'main', message: 'By hand' });
const replace = () => call('POST', `/api/projects/${H}/replace`, ben, { branch: 'main', q: 'colour', replace: 'color', paths: ['main.tex'] });
let r = await replace();
await call('POST', `/api/projects/${H}/undo`, ben, { branch: 'main', token: r.undo });
await call('PUT', `/api/projects/${H}/file`, ada, { branch: 'main', path: 'notes.tex', content: 'Ada.\n' });
await commit();
eq(last(H), 'Ada Lovelace <ada.lovelace@aldine.local>|', 'a replace that was undone names nobody');
await replace(); await commit();
eq(last(H), `Ada Lovelace <ada.lovelace@aldine.local>|${BEN}`, 'Replace all, in a commit Ada makes');
await call('DELETE', `/api/projects/${H}/file?branch=main&path=old.tex`, ben); await commit();
eq(last(H), `Ada Lovelace <ada.lovelace@aldine.local>|${BEN}`, 'a delete');
r = await call('POST', `/api/projects/${H}/replace`, ada, { branch: 'main', q: 'color', replace: 'hue', paths: ['main.tex'] });
await call('PUT', `/api/projects/${H}/file`, ada, { branch: 'main', path: 'main.tex', content: 'The hue of tides.\n' });
await call('DELETE', `/api/projects/${H}/file?branch=main&path=notes.tex`, ada);
await commit();
eq(last(H), 'Ada Lovelace <ada.lovelace@aldine.local>|', 'and one\'s own work names nobody else');

// a Zotero sync the page starts by itself is nobody's request
const NOBODY = 'Aldine <aldine@localhost>|';
const activity = await import('../src/activity.ts');
const lastEdit = async (id) => (await activity.activitySnapshot()).get(id)?.lastEdit;
activity.noteEdit(P, 'main', { id: ada.id, name: ada.name });
const since = (who, branch = 'main', id = P) => call('GET', `/api/projects/${id}/since-visit?branch=${branch}`, who);
for (const [what, body] of [['the sync on open', { olderThan: 3600 }], ['the export again for another bibliography style', { force: false, auto: true }]]) {
  await store.updateMeta(P, (m) => ({ ...m, zotero: { ...m.zotero, lastSyncedAt: '2020-01-01T00:00:00.000Z' } }));
  const head = git(P, 'rev-parse', 'main');
  const edited = await lastEdit(P);
  eq((await call('POST', `/api/projects/${P}/zotero/sync`, ben, { branch: 'main', ...body })).synced, true, `setup: ${what} ran`);
  eq(await lastEdit(P), edited, `${what} is not the last edit of the project`);
  await gitops.autosave(P, 'main');
  check(git(P, 'rev-parse', 'main') !== head, `setup: ${what} was committed`);
  eq(last(P), NOBODY, `${what} names nobody`);
}

// a merge that keeps conflicts leaves its author's text in the files, both sides of which are Ada's
const C = await project({ 'main.tex': 'Tides.\n', 'k ö.tex': long('k'), 'gone.tex': long('g'), 'clean.tex': long('c') });
await gitops.autosave(C, 'main');
await call('POST', `/api/projects/${C}/branches`, ada, { name: 'alt', from: 'main' });
const put = (branch, file, content) => call('PUT', `/api/projects/${C}/file`, ada, { branch, path: file, content });
await put('alt', 'k ö.tex', long('k').replace('k sentence 0', 'alt side'));
await put('main', 'k ö.tex', long('k').replace('k sentence 0', 'main side'));
await put('alt', 'gone.tex', long('g').replace('g sentence 0', 'alt side'));
await call('DELETE', `/api/projects/${C}/file?branch=main&path=gone.tex`, ada);
await put('alt', 'clean.tex', long('c').replace('c sentence 0', 'alt side'));
await put('main', 'clean.tex', long('c').replace('c sentence 19', 'main side'));
for (const b of ['alt', 'main']) await gitops.autosave(C, b);
await call('POST', `/api/projects/${C}/since-visit/seen`, ada, { branch: 'alt' });
const kept = await call('POST', `/api/projects/${C}/merge`, ben, { from: 'main', into: 'alt', keepConflicts: true });
eq([kept.ok, [...kept.conflicts].sort()], [true, ['gone.tex', 'k ö.tex']], 'setup: Ben kept two conflicts');
eq(git(C, 'log', '-1', '--format=%s', 'alt'), 'Merge main into alt', 'the subject is that of any merge');
const told = await since(ada, 'alt', C);
eq(told.files.filter((f) => kept.conflicts.includes(f.path)).map((f) => [f.path, f.people]), [['k ö.tex', ['Ben Okafor']]], 'Ada is told that Ben changed the file with the conflict in it');
check(!told.files.some((f) => f.path === 'clean.tex'), 'and nothing of one that combined cleanly out of her own edits');
eq((await since(ben, 'alt', C)).first, true, 'setup: Ben has no mark');

// a decomposed name (macOS) and its composed form are one file
const D = await project({ 'main.tex': 'Tides.\n' });
await gitops.autosave(D, 'main');
fs.writeFileSync(path.join(store.branchDir(D, 'main'), 'caf\u00e9.tex'), 'By Ben.\n');
gitops.noteWriters(D, 'main', ['cafe\u0301.tex'], { id: ben.id, name: ben.name });
await gitops.autosave(D, 'main');
eq(last(D), `${BEN}|`, 'the name noted for one form signs a save that lists the other');

// a reply a program wrote with Ada's token is not Ada having read the thread
const thread = await call('POST', `/api/projects/${D}/comments`, ben, { branch: 'main', file: 'main.tex', anchor: { quote: 'Tides', from: 0, to: 5 }, body: 'Check the numbers' });
await call('POST', `/api/projects/${D}/since-visit/seen`, ada, { branch: 'main' });
const { token } = await auth.createAccessToken(ada.id, 'script', null, null);
const later = () => new Promise((ok) => setTimeout(ok, 5));
const news = async () => (await since(ada, 'main', D)).comments.map((c) => c.text);
await later(); await call('POST', `/api/projects/${D}/comments/${thread.id}/reply`, ben, { body: 'And the table' });
await later();
const byToken = await app.inject({ method: 'POST', url: `/api/projects/${D}/comments/${thread.id}/reply`, headers: { authorization: `Bearer ${token}` }, payload: { body: 'Fixed.' } });
eq([byToken.statusCode, byToken.json().replies.at(-1).viaToken], [200, true], 'a token\'s reply says that it is one');
eq(await news(), ['And the table'], 'what Ben wrote before it is still news to Ada');
await later(); const own = await call('POST', `/api/projects/${D}/comments/${thread.id}/reply`, ada, { body: 'Thanks', viaToken: true });
eq([own.replies.at(-1).viaToken, await news()], [undefined, []], 'until Ada answers');

// who may only read or review reaches none of these routes; an edit guest reaches some, under the guest's name
const roles = {};
for (const role of ['view', 'review', 'edit']) {
  const { link } = await call('POST', `/api/projects/${P}/links`, ada, { role, guests: true });
  const res = await app.inject({ method: 'POST', url: '/api/share-links/guest', payload: { project: P, token: link.token, name: `Gus ${role}` } });
  roles[role] = { name: `Gus ${role}`, cookie: [res.headers['set-cookie']].flat().find((c) => c?.startsWith(`${GUEST_COOKIE}=`)).split(';')[0] };
}
const vera = await person('vera@example.org', 'Vera');
await call('POST', `/api/projects/${P}/invitations`, ada, { to: vera.email, role: 'view' });
for (const i of await call('GET', '/api/invitations', vera)) await call('POST', `/api/invitations/${i.id}/accept`, vera);
eq((await call('GET', `/api/projects/${P}`, vera)).role, 'view', 'setup: Vera may only read');
const suggestion = await suggest('two.tex', 'Two', 'Second');
const signing = [
  ['POST', '/file/rename', { branch: 'main', from: 'y.tex', to: 'v.tex' }], ['POST', `/comments/${suggestion}/accept`, {}], ['POST', '/replace', { branch: 'main', q: 'sentence', replace: 'line', paths: ['y.tex'] }],
  ['DELETE', '/file?branch=main&path=y.tex'], ['POST', '/references/add', { query: '10.1234/tides', branch: 'main', bibFile: 'v.bib' }], ['POST', '/zotero/link', { apiKey: 'k', libraryPrefix: 'users/7' }],
  ['POST', '/zotero/sync', { force: true }], ['POST', '/zotero/sync', { olderThan: 1 }], ['POST', '/zotero/bib-load', {}], ['POST', '/undo', { branch: 'main', token: 'x' }], ['POST', '/merge', { from: 'draft', into: 'main' }], ['POST', '/remote/pull', {}],
];
const tip = git(P, 'rev-parse', 'main');
for (const who of [vera, roles.view, roles.review]) for (const [method, url, payload] of signing) {
  const res = await app.inject({ method, url: `/api/projects/${P}${url}`, headers: { cookie: who.cookie }, ...(payload ? { payload } : {}) });
  eq(res.statusCode, 403, `${who.name}: ${method} ${url} is refused: ${res.body.slice(0, 120)}`);
}
for (const [method, url, payload] of signing.slice(4)) eq((await app.inject({ method, url: `/api/projects/${P}${url}`, headers: { cookie: roles.edit.cookie }, payload })).statusCode, 403, `an edit guest: ${method} ${url} is refused`);
await gitops.autosave(P, 'main');
eq(git(P, 'rev-parse', 'main'), tip, 'and a refused request left nothing behind');
await call('POST', `/api/projects/${P}/file/rename`, roles.edit, { branch: 'main', from: 'y.tex', to: 'w.tex' });
await gitops.autosave(P, 'main');
eq(last(P).replace(/ <.*/, ''), 'Gus edit (guest)', 'an edit guest\'s rename is signed as a guest\'s');

await app.close();
upstream.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('named-saves: ok');
process.exit(0);
