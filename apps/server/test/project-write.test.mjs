/**
 * A project file is swapped, never emptied and refilled: git and the TeX
 * tools read the checkout from other processes, and an autosave that read a
 * file between the two steps committed it as empty.
 *
 * Seen from outside: a reader that opened the file before a write still
 * reads the whole old text after it. Env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as Y from 'yjs';
import { check, eq, throws } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-project-write-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_SEARCH_MS = '60000'; // the search limit is not what is tested
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL']) delete process.env[k];

const pending = path.join(process.env.DATA_DIR, '.pending-writes');
fs.mkdirSync(pending, { recursive: true });
for (const n of ['stale', 'fresh']) fs.writeFileSync(path.join(pending, n), n);
fs.utimesSync(path.join(pending, 'stale'), new Date(0), new Date(0));

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const search = await import('../src/search.ts');
const { writeProjectFile } = await import('../src/projectwrite.ts');

const { id } = await store.createProject('Writes', { 'main.tex': 'old text\n', 'plot.sh': 'echo old\n' });
await gitops.createBranch(id, 'draft', 'main');

eq(fs.readdirSync(pending), ['fresh'], 'a start removes what an old crash left, not what another server is writing');
fs.rmSync(path.join(pending, 'fresh'));

const swaps = async (label, abs, write, want) => {
  const before = fs.readFileSync(abs, 'utf8');
  const fd = fs.openSync(abs, 'r');
  try {
    await write();
    eq(fs.readFileSync(fd, 'utf8'), before, `${label}: a reader that had the file open reads the old text in full`);
  } finally { fs.closeSync(fd); }
  eq(fs.readFileSync(abs, 'utf8'), want, `${label}: the file has the new text`);
  eq(fs.readdirSync(pending), [], `${label}: no temporary file stays behind`);
};

for (const branch of ['main', 'draft']) {
  const abs = path.join(store.branchDir(id, branch), 'main.tex');
  await swaps(`store.writeFile on ${branch}`, abs, () => store.writeFile(id, branch, 'main.tex', 'colour one\n'), 'colour one\n');
  const doc = new Y.Doc();
  doc.getText('content').insert(0, 'colour typed\n');
  await swaps(`the editor's save on ${branch}`, abs, () => collab.writeDocToDisk(collab.docName(id, branch, 'main.tex'), doc), 'colour typed\n');
  await gitops.commitAll(id, branch, 'typed');
  await swaps(`replace in project on ${branch}`, abs, () => search.replaceInProject(id, branch, { q: 'colour', replace: 'color', paths: ['main.tex'] }, undefined, 'u'), 'color typed\n');
}

const script = path.join(store.repoDir(id), 'plot.sh');
fs.chmodSync(script, 0o755);
store.writeFile(id, 'main', 'plot.sh', 'echo new\n');
eq(fs.statSync(script).mode & 0o777, 0o755, 'a script stays executable');

store.writeFile(id, 'main', 'figures/new.txt', 'new\n');
eq(store.readFile(id, 'main', 'figures/new.txt').toString(), 'new\n', 'a new file in a new folder is created');

const gone = path.join(store.repoDir(id), 'gone.tex');
await throws(async () => writeProjectFile(gone, 'x', { existing: true }), 'ENOENT', 'a file that is gone is not created by a replace');
check(!fs.existsSync(gone), 'nothing was created');

const outside = path.join(tmp, 'outside.txt');
fs.writeFileSync(outside, 'outside\n');
const link = path.join(store.repoDir(id), 'link.tex');
fs.symlinkSync(outside, link);
const rename = fs.renameSync;
try {
  fs.renameSync = () => { throw Object.assign(new Error('EXDEV: cross-device link'), { code: 'EXDEV' }); };
  writeProjectFile(script, 'echo in place\n');
  eq(fs.readFileSync(script, 'utf8'), 'echo in place\n', 'projects on another volume are written in place');
  await throws(async () => writeProjectFile(link, 'x'), 'EXDEV', 'the in-place write does not follow a link');
  fs.renameSync = () => { throw Object.assign(new Error('ENOSPC: no space left'), { code: 'ENOSPC' }); };
  await throws(async () => writeProjectFile(script, 'lost\n'), 'ENOSPC', 'a full disk is an error');
  eq(fs.readFileSync(script, 'utf8'), 'echo in place\n', 'a failed write leaves the old text');
} finally { fs.renameSync = rename; }
writeProjectFile(link, 'own\n');
eq(fs.readFileSync(outside, 'utf8'), 'outside\n', 'a link is replaced, not followed');
eq(fs.readdirSync(pending), [], 'no temporary file stays behind');

// Someone who can write to the volume learns a name and plants a link there.
const crypto = (await import('node:crypto')).default;
const randomBytes = crypto.randomBytes;
try {
  crypto.randomBytes = () => Buffer.from('0011223344556677', 'hex');
  fs.symlinkSync(outside, path.join(pending, '0011223344556677'));
  await throws(async () => writeProjectFile(script, 'planted\n'), 'EEXIST', 'a planted link is refused');
  eq(fs.readFileSync(outside, 'utf8'), 'outside\n', 'nothing is written through a planted link');
} finally { crypto.randomBytes = randomBytes; }

const main = store.repoDir(id);
fs.writeFileSync(path.join(main, '.nfs0001'), 'old text\n');
await gitops.commitAll(id, 'main', 'with an nfs leftover');
check(!(await store.git(main).raw(['ls-files'])).includes('.nfs'), 'a file an NFS client keeps for a reader is not committed');

console.log('project-write: ok');
process.exit(0);
