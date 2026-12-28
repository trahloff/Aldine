/**
 * A file name with an accent in decomposed form (NFD: the letter, then the
 * accent), as macOS hands out. Git on macOS lists it composed (NFC), and both
 * name one file there: nothing about it may get lost between the two. On
 * Linux they are two files, and stay two.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-names-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
const { default: Fastify } = await import('fastify');
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { diskSpelling } = await import('../src/mcp/guards.ts');
const app = Fastify();
await registerRoutes(app);
await app.ready();

const NFC = 'Einf\u00fchrung.tex', NFD = 'Einfu\u0308hrung.tex';
const paper = Array.from({ length: 20 }, (_, i) => `Line ${i}.`).join('\n') + '\n';
const git = (id, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', '-c', 'core.quotePath=false', ...a], { cwd: store.repoDir(id), stdio: 'pipe' }).toString();
const names = (id, rev = 'HEAD') => git(id, 'ls-tree', '-r', '-z', '--name-only', rev).split('\0').filter(Boolean);
const project = async (files, extra = {}) => {
  const { id } = await store.createProject('Names', { 'main.tex': paper, ...extra });
  for (const [f, t] of Object.entries(files)) await store.writeFile(id, 'main', f, t);
  await gitops.commitAll(id, 'main', 'Start');
  return id;
};
const remove = (id, p, q = '') => app.inject({ method: 'DELETE', url: `/api/projects/${id}/file?branch=main&path=${encodeURIComponent(p)}${q}` });
const disk = (id, f) => { try { return fs.readFileSync(path.join(store.repoDir(id), f), 'utf8'); } catch { return null; } };
const inHistory = (id, text) => git(id, 'log', '-p', '--format=', 'main').includes(`+${text}`);

fs.writeFileSync(path.join(tmp, NFD), '');
const oneFile = fs.existsSync(path.join(tmp, NFC));

if (process.platform !== 'darwin' && !oneFile) {
  const id = await project({ [NFC]: 'composed\n', [NFD]: 'decomposed\n' });
  eq(names(id).filter((n) => n.startsWith('Einf')).length, 2, 'two files');
  await store.writeFile(id, 'main', NFC, 'composed, edited\n');
  await store.writeFile(id, 'main', NFD, 'decomposed, edited\n');
  eq((await gitops.commitPaths(id, 'main', [NFD], 'One')).files, [NFD], 'only the file asked for is committed');
  eq(git(id, 'show', `HEAD:${NFC}`), 'composed\n', 'the other is not');
  eq((await remove(id, NFD)).statusCode, 200, 'the deletion');
  eq([disk(id, NFC), disk(id, NFD)], ['composed, edited\n', null], 'takes the file that was named');
  eq(names(id).filter((n) => n.startsWith('Einf')), [NFC], 'in the history too');
} else {
  // ---- deleting: the latest text is in the history, and the undo is a revert ----
  for (const [what, asked] of [['as listed', NFD], ['composed', NFC]]) {
    const id = await project({ [NFD]: 'first\n' });
    await store.writeFile(id, 'main', NFD, 'not committed yet\n');
    const r = await remove(id, asked, '&undoable=1');
    eq(r.statusCode, 200, `${what}: ${r.body}`);
    check(inHistory(id, 'not committed yet'), `${what}: the text is in the history`);
    check(r.json().commit, `${what}: the deletion has a commit to revert`);
    await gitops.revertCommits(id, 'main', [git(id, 'rev-parse', 'HEAD').trim()], 'Undo');
    eq(disk(id, NFD), 'not committed yet\n', `${what}: the undo brings it back`);
  }
  {
    const id = await project({ [`Übung/${NFD}`.normalize('NFD')]: 'first\n' });
    const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', `Übung/${NFD}`.normalize('NFD')), {});
    conn.document.getText('content').insert(0, 'typed just now ');
    eq((await remove(id, 'Übung'.normalize('NFC'), '&undoable=1')).statusCode, 200, 'a folder');
    check(inHistory(id, 'typed just now first'), 'a folder: the last typing is in the history');
  }

  // ---- a write that names an open file composed ----
  {
    const id = await project({ [NFD]: 'first\n' });
    const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', NFD), {});
    const r = await app.inject({ method: 'PUT', url: `/api/projects/${id}/file`, payload: { branch: 'main', path: NFC, content: 'written\n' } });
    eq(r.statusCode, 200, r.body);
    conn.document.getText('content').insert(0, 'TYPED ');
    collab.flushBranchDocs(id, 'main');
    eq(disk(id, NFD), 'TYPED written\n', 'the open document has it, and the next save keeps it');
    eq([diskSpelling(id, 'main', NFC), diskSpelling(id, 'main', NFC, { wholeFile: true })], [NFD, NFD], 'an assistant that writes the name composed means the same file');
  }

  // ---- a write by the server ----
  {
    const id = await project({ [NFD]: 'first\n' });
    fs.chmodSync(path.join(store.repoDir(id), NFD), 0o755);
    await gitops.commitAll(id, 'main', 'Mode');
    const head = git(id, 'rev-parse', 'HEAD');
    const w = await gitops.withRepoLock(id, () => gitops.commitWriteHeld(id, 'main', [{ path: NFD, before: 'first\n', after: 'first\n' }], 'Nothing'));
    eq([w.committed, git(id, 'rev-parse', 'HEAD')], [false, head], 'a write that changes nothing makes no commit');
    await gitops.withRepoLock(id, () => gitops.commitWriteHeld(id, 'main', [{ path: NFD, before: 'first\n', after: 'second\n' }], 'Something'));
    check(git(id, 'ls-tree', 'HEAD', NFC).startsWith('100755'), 'and one that does keeps the mode');
  }

  // ---- new commits under an open document ----
  {
    const id = await project({ [NFD]: paper });
    const from = git(id, 'rev-parse', 'HEAD').trim();
    fs.writeFileSync(path.join(store.repoDir(id), NFD), paper.replace('Line 15.', 'PUSHED.'));
    git(id, 'commit', '-qam', 'theirs');
    const target = git(id, 'rev-parse', 'HEAD').trim();
    git(id, 'reset', '-q', '--hard', from);
    const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', NFD), {});
    const version = collab.contentVersion(id, 'main');
    await gitops.withRepoLock(id, () => collab.rewriteUnderDocs(id, 'main', async () => {
      const changed = await gitops.changedBetween(id, from, target);
      await gitops.fastForwardHeld(id, target, changed);
      return changed;
    }));
    conn.document.getText('content').insert(0, 'TYPED ');
    collab.flushBranchDocs(id, 'main');
    eq(disk(id, NFD), `TYPED ${paper.replace('Line 15.', 'PUSHED.')}`, 'the next save keeps what came in');
    check(collab.versionConflict(id, 'main', NFD, version), 'a write based on the text before is refused');
  }

  // ---- a tracked file a .gitignore names, renamed ----
  {
    const from = 'U\u0308bersicht.txt', to = 'U\u0308berblick.txt';
    const id = await project({ [from]: 'first\n', '.gitignore': '*.txt\n' });
    if (!names(id).includes(from.normalize('NFC'))) { git(id, 'add', '-f', from); git(id, 'commit', '-qm', 'tracked'); }
    const r = await app.inject({ method: 'POST', url: `/api/projects/${id}/file/rename`, payload: { branch: 'main', from, to } });
    eq(r.statusCode, 200, r.body);
    await gitops.autoCommit(id, 'main');
    check(names(id).includes(to.normalize('NFC')), 'it stays in the history under its new name');
  }

  // ---- a file git ignores, where a reset would put another ----
  {
    const id = await project({});
    const from = git(id, 'rev-parse', 'HEAD').trim();
    await store.writeFile(id, 'main', NFC, 'theirs\n');
    await gitops.commitAll(id, 'main', 'theirs');
    // as a Linux host has it: the name in the commit is decomposed
    git(id, '-c', 'core.precomposeunicode=false', 'rm', '-q', '--cached', NFC);
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: store.repoDir(id), input: 'theirs\n' }).toString().trim();
    execFileSync('git', ['update-index', '-z', '--index-info'], { cwd: store.repoDir(id), input: `100644 ${blob}\t${NFD}\0` });
    git(id, 'commit', '-qm', 'theirs, decomposed');
    const tip = git(id, 'rev-parse', 'HEAD').trim();
    eq(names(id).filter((n) => n.startsWith('Einf')), [NFD], 'the name as set up');
    git(id, 'reset', '-q', '--hard', from);
    fs.appendFileSync(path.join(store.repoDir(id), '.git', 'info', 'exclude'), '\nEinf*\n');
    fs.writeFileSync(path.join(store.repoDir(id), NFC), 'mine, never committed\n');
    const err = await gitops.withRepoLock(id, () => gitops.resetMainHeld(id, tip, null)).then(() => null, (e) => e);
    check(err instanceof gitops.InTheWayError, 'the reset stops');
    eq(disk(id, NFC), 'mine, never committed\n', 'and the file is as it was');
  }
}
console.log('decomposed-names: all assertions passed');
await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
