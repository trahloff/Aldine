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
const { pullIntoEditors } = await import('../src/pull.ts');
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
/** A commit on `parent` as a Linux machine makes it, names as given; null removes. */
const foreign = (id, parent, files) => {
  const env = { ...process.env, GIT_INDEX_FILE: path.join(tmp, `index-${Math.random()}`) };
  const g = (input, ...a) => execFileSync('git', ['-c', 'user.name=Kim', '-c', 'user.email=kim@example.org', '-c', 'core.precomposeunicode=false', ...a], { cwd: store.repoDir(id), input, env }).toString().trim();
  g('', 'read-tree', parent);
  for (const [f, t] of Object.entries(files)) g(t === null ? `0 ${'0'.repeat(40)}\t${f}\0` : `100644 ${g(t, 'hash-object', '-w', '--stdin')}\t${f}\0`, 'update-index', '-z', '--index-info');
  return g('', 'commit-tree', g('', 'write-tree'), '-p', parent, '-m', 'theirs');
};
const headOf = (id) => git(id, 'rev-parse', 'HEAD').trim();
const pullTip = (id, tip, commit) => pullIntoEditors(id, { remoteBranch: 'main', url: 'https://example.org/x.git', tip, commit }).then((r) => r.kind, (e) => e.message);
const open = (id, f) => collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', f), {});
const listed = (id) => store.listFiles(id, 'main').map((f) => f.path);
const pushed = paper.replace('Line 15.', 'PUSHED.');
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
    fs.rmSync(path.join(store.repoDir(id), NFD)); // git wrote it composed
    fs.writeFileSync(path.join(store.repoDir(id), NFD), paper);
    const clients = [...(await open(id, NFD)).document.store.clients.keys()].filter((c) => c !== 1);
    const version = collab.contentVersion(id, 'main');
    await gitops.withRepoLock(id, () => collab.rewriteUnderDocs(id, 'main', async () => {
      const changed = await gitops.changedBetween(id, from, target);
      await gitops.fastForwardHeld(id, target, changed);
      return changed;
    }));
    eq(listed(id).filter((p) => p.startsWith('Einf')), [NFC], 'git wrote the file under its own form of the name');
    check(clients.length && collab.docHasClient(id, 'main', NFC, clients), 'its document went along, so a tab that has it can go on');
    const again = await open(id, NFC);
    again.document.getText('content').insert(0, 'TYPED ');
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

  // ---- a history that has the name decomposed, as Linux pushes it ----
  const fromLinux = async (files, extra = {}) => {
    const id = await project({}, extra);
    git(id, 'reset', '-q', '--hard', foreign(id, headOf(id), files));
    return id;
  };
  for (const [what, extra] of [['listed by git as untracked', {}], ['named by .gitignore', { '.gitignore': 'Einf*\n' }]]) {
    const base = () => fromLinux({ [NFD]: paper }, extra);
    {
      const id = await base();
      eq(await pullTip(id, foreign(id, headOf(id), { [NFD]: pushed }), false), 'pulled', `${what}: a pull with manual commits`);
      eq(disk(id, NFD), pushed, `${what}: brings the text`);
    }
    {
      const id = await base();
      fs.writeFileSync(path.join(store.repoDir(id), NFD), 'edited, in no commit\n');
      eq(await pullTip(id, foreign(id, headOf(id), { [NFD]: pushed }), false), 'uncommitted', `${what}: an edit still stops it`);
      eq(disk(id, NFD), 'edited, in no commit\n', `${what}: and stays`);
    }
    {
      const id = await base();
      git(id, 'branch', 'draft', foreign(id, headOf(id), { [NFD]: pushed }));
      if (extra['.gitignore']) eq((await gitops.merge(id, 'draft', 'main')).ok, true, `${what}: a merge`);
      const before = disk(id, NFD);
      const c = foreign(id, headOf(id), { [NFD]: before.replace('Line 2.', 'TWO.') });
      await gitops.withRepoLock(id, () => gitops.resetMainHeld(id, c, null));
      check(disk(id, NFD).includes('TWO.'), `${what}: a reset`);
      eq((await gitops.revertCommits(id, 'main', [c], 'Undo')).ok, true, `${what}: a revert`);
      eq(disk(id, NFD), before, `${what}: takes it back`);
    }
  }
  {
    const F = 'U\u0308bung';
    const id = await fromLinux({ [`${F}/a.tex`]: paper, [`${F}/b.tex`]: paper }, { '.gitignore': '\u00dcbung/\n' });
    const tip = foreign(id, headOf(id), { [`${F}/a.tex`]: pushed });
    fs.writeFileSync(path.join(store.repoDir(id), F, 'mine.tex'), 'mine\n');
    eq(await pullTip(id, tip, false), 'pulled', 'an ignored folder');
    eq([disk(id, `${F}/a.tex`), disk(id, `${F}/mine.tex`)], [pushed, 'mine\n'], 'a file of its own in there stays');
  }
  {
    const id = await fromLinux({ [NFD]: paper, [NFC]: 'another version\n' });
    const now = disk(id, NFD), other = now === paper ? NFC : NFD;
    eq(await pullTip(id, foreign(id, headOf(id), { [other]: pushed }), false), 'pulled', 'both forms in the history: the file is one of them, so nothing is in the way');
    eq(disk(id, NFD), pushed, 'both forms: the new text comes');
    fs.writeFileSync(path.join(store.repoDir(id), NFD), 'edited\n');
    eq(await pullTip(id, foreign(id, headOf(id), { [NFD]: paper, [NFC]: paper }), false), 'uncommitted', 'both forms: an edit still counts');
  }
  {
    const id = await fromLinux({ [NFD]: paper, [NFC]: paper });
    eq(await pullTip(id, foreign(id, headOf(id), { [NFC]: null }), false), 'pulled', 'one of both forms is removed');
    eq(disk(id, NFD), paper, 'and the file stays for the other');
    const back = foreign(id, headOf(id), { [NFC]: paper });
    git(id, 'reset', '-q', '--hard', back);
    fs.writeFileSync(path.join(store.repoDir(id), NFD), paper);
    await gitops.withRepoLock(id, () => gitops.resetMainHeld(id, foreign(id, back, { [NFC]: null }), null));
    eq(disk(id, NFD), paper, 'also with a reset');
  }

  // ---- new commits that change only the form of the name ----
  for (const [was, becomes] of [[NFC, NFD], [NFD, NFC]]) {
    const id = await fromLinux({ [was]: paper });
    const from = headOf(id), tip = foreign(id, from, { [was]: null, [becomes]: pushed });
    eq(await pullTip(id, tip, false), 'pulled', 'a new form comes in');
    eq(disk(id, NFD), pushed, 'with its text');
    git(id, 'reset', '-q', '--hard', from);
    fs.writeFileSync(path.join(store.repoDir(id), NFD), pushed.slice(0, 40));
    await gitops.withRepoLock(id, () => gitops.undoFastForwardHeld(id, from, tip));
    eq(disk(id, NFD), paper, 'a kill half-way is taken back');
    fs.writeFileSync(path.join(store.repoDir(id), NFD), 'edited, in no commit\n');
    eq(await pullTip(id, tip, false), 'uncommitted', 'an edit stops it');
    eq(disk(id, NFD), 'edited, in no commit\n', 'and stays');
    fs.writeFileSync(path.join(store.repoDir(id), NFD), paper);
    fs.writeFileSync(path.join(store.repoDir(id), 'new.tex'), 'mine\n');
    const more = foreign(id, from, { [was]: null, [becomes]: pushed, 'new.tex': 'theirs\n' });
    const refused = await gitops.withRepoLock(id, () => gitops.fastForwardHeld(id, more, [was, becomes, 'new.tex'])).then(() => false, () => true);
    eq([refused, disk(id, NFD), disk(id, 'new.tex')], [true, paper, 'mine\n'], 'when git refuses it for another file, both are as before');
  }

  // ---- one file, one document ----
  {
    const id = await project({ [NFD]: paper });
    await open(id, NFD);
    check(await open(id, NFC).then(() => false, () => true), 'the other form of the name opens no second document');
    const r = await app.inject({ method: 'GET', url: `/api/projects/${id}/file/moved?branch=main&path=${encodeURIComponent(NFC)}` });
    eq(r.json(), { known: true, now: NFD }, 'and whoever asks is told the listed one');
  }
  // the disk has another form since the document was opened, as after a move by hand
  const F = 'U\u0308bung', F2 = '\u00dcbung';
  for (const [what, file, del, moveTo, moved] of [['a file', NFD, NFC, 'neu.tex', 'neu.tex'], ['a folder', `${F}/a.tex`, F2, 'neu', 'neu/a.tex']]) {
    for (const how of ['delete', 'rename']) {
      const id = await project({ [file]: paper });
      const conn = await open(id, file);
      const at = (p) => path.join(store.repoDir(id), p);
      fs.renameSync(at(what === 'a file' ? NFD : F), at('tmp')); fs.renameSync(at('tmp'), at(del));
      const text = conn.document.getText('content');
      text.insert(0, 'TYPED ');
      const r = how === 'delete' ? await remove(id, del, '&undoable=1') : await app.inject({ method: 'POST', url: `/api/projects/${id}/file/rename`, payload: { branch: 'main', from: del, to: moveTo } });
      eq(r.statusCode, 200, `${what}, ${how}: ${r.body}`);
      text.insert(0, 'LATER ');
      collab.flushBranchDocs(id, 'main');
      eq(disk(id, file), null, `${what}, ${how}: it does not come back`);
      if (how === 'delete') check(inHistory(id, 'TYPED Line 0.'), `${what}: the last typing is in the history`);
      else eq((await open(id, moved)).document.getText('content').toString(), `TYPED ${paper}`, `${what}: the text is there once, under the new name`);
    }
  }
  {
    const id = await project({ [NFD]: 'x\n' });
    for (const n of [NFC.toUpperCase(), NFD.toUpperCase()]) {
      let err; try { diskSpelling(id, 'main', n, { wholeFile: true }); } catch (e) { err = e; }
      check(/would replace/.test(err?.message), 'a name that differs in case and form is not taken for the file');
      eq(diskSpelling(id, 'main', n), NFD, 'an edit finds it');
    }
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
