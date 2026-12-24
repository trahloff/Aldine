/**
 * The main document is renamed or deleted on the git host while an editor
 * shows it. The project follows: to the new name when git shows a rename, else
 * to the best other document. A draft that lacks the main document typesets
 * another one and changes it for nobody. With no document left the typeset
 * says what to do. Real pulls from a local bare repository; the compiler is a
 * mock that answers which file it was asked for.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-main-gone-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PDF_CHECK = 'off';
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];

const asked = [];
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    asked.push(JSON.parse(raw).rootFile);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, pdf: null, log: '', errors: [], durationMs: 1 }));
  });
});
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${mock.address().port}`;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const gitops = await import('../src/gitops.ts');
const { pullIntoEditors } = await import('../src/pull.ts');
const { compileProject, synctexLookup } = await import('../src/compile.ts');

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=a@example.org', '-c', 'user.name=Ada', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const doc = (text) => `\\documentclass{article}\n\\begin{document}\n${text}\n\\end{document}\n`;

/** A project whose main.tex an editor shows while the host's `edit` comes in. */
async function pulled(name, files, edit) {
  const { id } = await store.createProject(name, files);
  const bare = path.join(tmp, `${id}.git`), clone = path.join(tmp, `${id}-clone`);
  git(tmp, 'clone', '-q', '--bare', store.repoDir(id), bare);
  git(tmp, 'clone', '-q', bare, clone);
  const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', 'main.tex'), {});
  collab.hocuspocus.documents.get(collab.docName(id, 'main', 'main.tex')).awareness.getStates().set(5, { user: { name: 'Ada' } });
  edit(clone);
  git(clone, 'add', '-A');
  git(clone, 'commit', '-qm', 'On the host');
  git(clone, 'push', '-q');
  eq((await pullIntoEditors(id, { remoteBranch: 'main', url: bare, commit: { message: 'x' } })).kind, 'pulled', `${name}: the commit comes in`);
  await conn.disconnect().catch(() => {});
  return id;
}
const mainOf = async (id) => (await store.readMeta(id)).rootFile;

try {
  // article.tex ranks first when nothing says which file main.tex became
  const files = { 'main.tex': doc('The paper, which is long enough to be known again.'), 'article.tex': doc('Another one.'), 'chapter.tex': 'A chapter.\n' };
  const renamed = await pulled('Renamed', files, (c) => fs.renameSync(path.join(c, 'main.tex'), path.join(c, 'final text.tex')));
  const r = await compileProject(renamed, 'main');
  eq([r.ok, r.rootFile, await mainOf(renamed)], [true, 'final text.tex', 'final text.tex'], 'a renamed main document stays the main one');

  const deleted = await pulled('Deleted', files, (c) => fs.rmSync(path.join(c, 'main.tex')));
  eq([(await compileProject(deleted, 'main')).rootFile, await mainOf(deleted)], ['article.tex', 'article.tex'], 'a deleted one gives way to the best other document');

  // a paper split into chapters: git takes the longest part for the renamed paper
  const body = Array.from({ length: 60 }, (_, i) => `Sentence ${i} of a long paper about nothing in particular.`).join('\n');
  const split = await pulled('Split', { 'main.tex': doc(body) }, (c) => {
    fs.rmSync(path.join(c, 'main.tex'));
    fs.mkdirSync(path.join(c, 'text'));
    fs.writeFileSync(path.join(c, 'text/body.tex'), `${body}\n`);
    fs.writeFileSync(path.join(c, 'paper.tex'), doc('\\input{text/body}'));
  });
  eq([(await compileProject(split, 'main')).rootFile, await mainOf(split)], ['paper.tex', 'paper.tex'], 'a chapter its text went to is not taken for the main document');

  const draft = (await store.createProject('Draft', files)).id;
  await gitops.createBranch(draft, 'short', 'main');
  store.deleteFile(draft, 'short', 'main.tex');
  eq([(await compileProject(draft, 'short')).rootFile, await mainOf(draft)], ['article.tex', 'main.tex'], 'a draft without it typesets another document, and the project keeps its own');
  await synctexLookup(draft, 'short', { direction: 'forward', file: 'article.tex', line: 1 });
  eq(asked.at(-1), 'article.tex', 'and a jump to the PDF asks about the document on screen');

  const none = await pulled('None', { 'main.tex': files['main.tex'], 'chapter.tex': files['chapter.tex'] }, (c) => fs.rmSync(path.join(c, 'main.tex')));
  const sent = asked.length;
  const err = await compileProject(none, 'main').then(() => null, (e) => e);
  eq(err?.message, 'main.tex is no longer in this project. Choose another main document.', 'with no other document the typeset says so');
  eq([asked.length, await mainOf(none)], [sent, 'main.tex'], 'asks nothing of the compiler, and makes no chapter the main document');
  console.log('main-document-gone: OK');
} finally {
  mock.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
