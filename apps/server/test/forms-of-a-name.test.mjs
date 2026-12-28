/**
 * Git on macOS can give a file whose name has an accent another form of that
 * name, composed or decomposed, at any time: while its document is open,
 * closed, being saved, or the server is down. Whatever is kept under the name
 * belongs to the file all the same: the document that a tab still has, a save
 * that was cut off, comments, earlier names, the main document.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-forms-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), ALDINE_AUTOCOMMIT_MS: '600000', ALDINE_SAVE_RETRY_MS: '50' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
const { default: Fastify } = await import('fastify');
await (await import('../src/db/index.ts')).initDb();
const Y = await import('yjs');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const pull = await import('../src/pull.ts');
const comments = await import('../src/comments.ts');
const moved = await import('../src/movedFiles.ts');
const { snapPath, savePath, typedPath, YJS_DIR } = await import('../src/docFiles.ts');
const { keepDocState, takeDocState } = await import('../src/keptDocs.ts');
const { writeSaveRecord } = await import('../src/unfinishedSaves.ts');
const { registerRoutes } = await import('../src/routes.ts');
const app = Fastify();
await registerRoutes(app);
await app.ready();

const NFC = 'Einf\u00fchrung.tex', NFD = 'Einfu\u0308hrung.tex';
const FC = '\u00dcbung', FD = 'U\u0308bung';
const paper = Array.from({ length: 20 }, (_, i) => `Line ${i}.`).join('\n') + '\n';
const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const name = (id, f) => collab.docName(id, 'main', f);

if (process.platform !== 'darwin') {
  check(snapPath(name('p', NFC)) !== snapPath(name('p', NFD)), 'here these are two files, with a document each');
  eq(moved.trailsOf('p', 'main', NFC), [], 'and earlier names of their own');
} else {
  const at = (id, f) => path.join(store.repoDir(id), f);
  const git = (id, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', ...a], { cwd: store.repoDir(id), stdio: 'pipe' }).toString().trim();
  const foreign = (id, files) => {
    const env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, 'index') };
    const g = (input, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', '-c', 'core.precomposeunicode=false', ...a], { cwd: store.repoDir(id), input, env }).toString().trim();
    g('', 'read-tree', 'HEAD');
    for (const [f, t] of Object.entries(files)) g(t === null ? `0 ${'0'.repeat(40)}\t${f}\0` : `100644 ${g(t, 'hash-object', '-w', '--stdin')}\t${f}\0`, 'update-index', '-z', '--index-info');
    return g('', 'commit-tree', g('', 'write-tree'), '-p', 'HEAD', '-m', 'theirs');
  };
  const project = async (files) => {
    const { id } = await store.createProject('Forms', { 'main.tex': 'x\n' });
    for (const [f, t] of Object.entries(files)) await store.writeFile(id, 'main', f, t);
    await gitops.commitAll(id, 'main', 'Start');
    return id;
  };
  const open = (id, f) => collab.hocuspocus.openDirectConnection(name(id, f), {});
  const textOf = (c) => c.document.getText('content');
  const until = async (test, what) => { for (let i = 0; i < 200; i++) { if (test()) return; await new Promise((r) => setTimeout(r, 25)); } check(false, what); };
  const close = async (id, f, c) => { await c.disconnect(); await until(() => !collab.hocuspocus.documents.has(name(id, f)), 'the document closes'); };
  const read = (id, f) => { try { return fs.readFileSync(at(id, f), 'utf8'); } catch { return null; } };
  const listed = (id) => store.listFiles(id, 'main').filter((f) => f.type === 'file' && f.path.endsWith('ung.tex')).map((f) => f.path);
  const pullTip = (id, tip) => pull.pullIntoEditors(id, { remoteBranch: 'main', url: 'https://example.org/x.git', tip, commit: false }).then((r) => r.kind);
  const get = async (url) => (await app.inject({ method: 'GET', url })).json();
  const whereIs = (id, f, clients = []) => get(`/api/projects/${id}/file/moved?branch=main&path=${encodeURIComponent(f)}&doc=${clients.join(',')}`);
  const respell = (id, from, to) => { fs.renameSync(at(id, from), at(id, 'between')); fs.renameSync(at(id, 'between'), at(id, to)); };
  /** A tab's own copy of a document, with what is typed into it offline. */
  const tab = (c) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(c.document));
    return { doc, clients: [...doc.store.clients.keys()].filter((n) => n !== 1), type: (s) => doc.getText('content').insert(0, s) };
  };
  /** The tab is back: it asks where its file is and brings its edits. */
  const back = async (id, f, t, now, what) => {
    eq(await whereIs(id, f, t.clients), { known: true, now }, `${what}: the tab learns the name`);
    const c = await open(id, now);
    Y.applyUpdate(c.document, Y.encodeStateAsUpdate(t.doc));
    return textOf(c).toString();
  };

  // ---- git writes the file under the other form while a tab is offline ----
  for (const [what, was, now, inGit] of [['a file', NFD, NFC, NFC], ['a file whose name was composed', NFC, NFD, NFD], ['a file in a folder', `${FD}/Lo\u0308sung.tex`, `${FD}/L\u00f6sung.tex`, `${FC}/L\u00f6sung.tex`]]) {
    for (const how of ['closed', 'open']) {
      const id = await project({ [was]: paper });
      const c = await open(id, was);
      textOf(c).insert(0, 'ONLINE ');
      collab.flushBranchDocs(id, 'main');
      await gitops.commitAll(id, 'main', 'Online');
      const t = tab(c);
      if (how === 'closed') await close(id, was, c);
      t.type('OFFLINE ');
      eq(await pullTip(id, foreign(id, { ...(was === NFC ? { [was]: null } : {}), [inGit]: `ONLINE ${paper}`.replace('Line 15.', 'PUSHED.') })), 'pulled', what);
      eq(listed(id), [now], `${what}, ${how}: it has the other form now`);
      eq([...collab.hocuspocus.documents.keys()].filter((n) => n.startsWith(id)), [], `${what}, ${how}: no document stays under the old one`);
      eq(await back(id, was, t, now, `${what}, ${how}`), `OFFLINE ONLINE ${paper}`.replace('Line 15.', 'PUSHED.'), `${what}, ${how}: nothing is lost and nothing is there twice`);
    }
  }

  // ---- ... while it is being saved ----
  {
    const id = await project({ [NFD]: paper });
    const c = await open(id, NFD);
    const t = tab(c);
    const tip = foreign(id, { [NFC]: paper.replace('Line 15.', 'PUSHED.') });
    await gitops.withRepoLock(id, () => collab.rewriteUnderDocs(id, 'main', async () => {
      textOf(c).insert(0, 'WHILE ');
      collab.writeDocToDisk(name(id, NFD), c.document);
      await gitops.fastForwardHeld(id, tip, [NFC]);
      return [NFC];
    }));
    t.type('OFFLINE ');
    const got = await back(id, NFD, t, listed(id)[0], 'being saved');
    check(['OFFLINE WHILE ', 'WHILE OFFLINE '].some((s) => got === s + paper.replace('Line 15.', 'PUSHED.')), `being saved: all of it is there once: ${got.slice(0, 60)}`);
    check(read(id, NFD).includes('WHILE ') && read(id, NFD).includes('PUSHED.'), 'and on the disk');
  }

  // ---- ... while it cannot be saved ----
  {
    const id = await project({ [NFD]: paper });
    const c = await open(id, NFD);
    const t = tab(c);
    const pending = path.join(tmp, 'data', '.pending-writes');
    respell(id, NFD, NFC);
    fs.chmodSync(at(id, NFC), 0o444); fs.chmodSync(pending, 0o500);
    try {
      textOf(c).insert(0, 'UNSAVED ');
      try { collab.flushBranchDocs(id, 'main'); } catch { /* as meant */ }
      check(!read(id, NFC).includes('UNSAVED'), 'the save fails');
      check(await open(id, NFC).then(() => false, () => true), 'no second document opens meanwhile');
    } finally { fs.chmodSync(at(id, NFC), 0o644); fs.chmodSync(pending, 0o755); }
    await until(() => !collab.hocuspocus.documents.has(name(id, NFD)), 'once it is saved the document goes on under the listed name');
    eq(await back(id, NFD, t, NFC, 'after a failed save'), `UNSAVED ${paper}`, 'with everything in it');
  }

  // ---- the server was killed in a save, or with typing set aside; the file has the other form at the start ----
  for (const older of [false, true]) {
    // Up to 1.28 each form had files of its own.
    const own = (n, ext) => (older ? path.join(YJS_DIR, `${sha1(n)}${ext}`) : { '.ybin': snapPath, '.saving': savePath, '.typed': typedPath }[ext](n));
    const state = (s, on) => { const d = new Y.Doc(); if (on) Y.applyUpdate(d, on); d.getText('content').insert(0, s); return Y.encodeStateAsUpdate(d); };
    const what = older ? 'files of an older version' : 'files of this version';
    {
      const id = await project({ [NFC]: paper });
      const n = name(id, NFD);
      const first = state(paper), snap = state('TYPED ', first);
      fs.writeFileSync(own(n, '.ybin'), snap);
      writeSaveRecord(own(n, '.saving'), { name: n, states: [crypto.createHash('sha1').update(snap).digest('hex')], base: Buffer.from(paper) });
      collab.finishSaves();
      eq(read(id, NFC), `TYPED ${paper}`, `${what}: a save that was cut off is finished`);
      eq(textOf(await open(id, NFC)).toString(), `TYPED ${paper}`, `${what}: and the document has it`);
    }
    {
      const id = await project({ [NFC]: paper.replace('Line 15.', 'PUSHED.') });
      const n = name(id, NFD);
      const first = state(paper);
      fs.writeFileSync(own(n, '.ybin'), first);
      fs.writeFileSync(own(n, '.typed'), Buffer.concat([Buffer.from(`${n}\n`), state('TYPED ', first)]));
      collab.recoverTyped();
      eq(read(id, NFC), `TYPED ${paper.replace('Line 15.', 'PUSHED.')}`, `${what}: typing that was set aside comes back`);
      eq(fs.readdirSync(YJS_DIR).filter((f) => f.endsWith('.typed')), [], `${what}: once`);
    }
    {
      const id = await project({ [NFC]: paper });
      const first = state(paper);
      fs.writeFileSync(own(name(id, NFD), '.ybin'), first);
      const d = new Y.Doc(); Y.applyUpdate(d, first);
      check(collab.docHasClient(id, 'main', NFC, [...d.store.clients.keys()]), `${what}: the document is known under the other form`);
    }
  }

  // ---- deleted, and brought back by git ----
  {
    const id = await project({ [NFD]: paper });
    const c = await open(id, NFD);
    textOf(c).insert(0, 'ONLINE ');
    const t = tab(c);
    const r = await app.inject({ method: 'DELETE', url: `/api/projects/${id}/file?branch=main&path=${encodeURIComponent(NFD)}&undoable=1` });
    eq(r.statusCode, 200, r.body);
    t.type('OFFLINE ');
    const back1 = await app.inject({ method: 'POST', url: `/api/projects/${id}/revert`, payload: { branch: 'main', hashes: [r.json().commit] } });
    eq(back1.statusCode, 200, back1.body);
    eq(listed(id), [NFC], 'the file is back in the other form');
    keepDocState(id, 'main', 'Lo\u0308.tex', new Uint8Array([0, 0]));
    check(takeDocState(id, 'main', 'L\u00f6.tex'), 'what is kept of a deleted file is found by either form');
    eq(await back(id, NFD, t, NFC, 'an undone deletion'), `OFFLINE ONLINE ${paper}`, 'with the document it had');
  }

  // ---- earlier names, comments and the main document ----
  {
    const id = await project({ 'old.tex': `\\documentclass{article}\n${paper}`, [`${FD}/a.tex`]: paper });
    await store.updateMeta(id, (m) => ({ ...m, rootFile: 'old.tex' }));
    const rename = async (from, to) => { const r = await app.inject({ method: 'POST', url: `/api/projects/${id}/file/rename`, payload: { branch: 'main', from, to } }); eq(r.statusCode, 200, r.body); };
    await rename('old.tex', NFD);
    const note = (file) => comments.addComment(id, { branch: 'main', file, author: 'Kim', body: 'Hm.', anchor: { from: 0, to: 4, quote: 'Line' } });
    await note(NFD);
    await note(`${FD}/a.tex`);
    respell(id, NFD, NFC);
    respell(id, FD, FC);
    const files = async () => (await get(`/api/projects/${id}/comments?branch=main`)).map((c) => c.file).sort();
    const root = async () => (await get(`/api/projects/${id}`)).rootFile;
    eq(await files(), [NFC, `${FC}/a.tex`].sort(), 'comments are on the file as it is listed');
    eq(await root(), NFC, 'and so is the main document');
    eq(await whereIs(id, 'old.tex'), { known: true, now: NFC }, 'an earlier name leads to the listed one');
    await rename(NFC, 'neu.tex');
    await rename(FC, 'neu');
    eq(await files(), ['neu.tex', 'neu/a.tex'], 'comments go along with a rename');
    eq(await root(), 'neu.tex', 'and the main document');
    eq([await whereIs(id, NFD), await whereIs(id, NFC), await whereIs(id, `${FD}/a.tex`)].map((w) => w.now), ['neu.tex', 'neu.tex', 'neu/a.tex'], 'both forms lead to the new name');
    check(moved.trailsOf(id, 'main', NFD)[0].itself, 'as the file itself, not as one of its folder');
  }

  // ---- killed after git moved the branch, before the file that went with its other form is back ----
  {
    const id = await project({});
    git(id, 'reset', '-q', '--hard', foreign(id, { [NFC]: paper, [NFD]: paper, 'L\u00f6.tex': paper }));
    const from = git(id, 'rev-parse', 'HEAD'), target = foreign(id, { [NFD]: null, 'L\u00f6.tex': 'b\n' });
    git(id, 'reset', '-q', '--hard', target);
    fs.rmSync(at(id, NFC), { force: true });
    fs.rmSync(at(id, 'L\u00f6.tex'));
    fs.mkdirSync(path.join(tmp, 'meta', 'running-pulls'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'meta', 'running-pulls', `${id}.json`), JSON.stringify({ from, target, branch: 'main' }));
    await pull.finishPulls();
    eq(read(id, NFC), paper, 'the start brings it back, so that no save commits its deletion');
    eq(read(id, 'L\u00f6.tex'), null, 'a file with one form only was deleted by somebody, and stays deleted');
  }
}
console.log('forms-of-a-name: all assertions passed');
await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
