/**
 * A revert merges each file the way the project's .gitattributes say, as git
 * does in the project itself; and git that gives no answer is no answer.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-as-git-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');

const lines = (...change) => Array.from({ length: 20 }, (_, i) => (change.find(([n]) => n === i)?.[1] ?? `Line ${i}.`)).join('\n') + '\n';
const read = (id, f) => fs.readFileSync(path.join(store.repoDir(id), f), 'utf8');
/** `file` with line 4 changed by the commit to revert and `later` changed since. */
async function history(file, extra, later) {
  const { id } = await store.createProject('Attributes', { 'main.tex': 'x\n', [file]: lines(), ...extra });
  await gitops.commitAll(id, 'main', 'Start');
  store.writeFile(id, 'main', file, lines([4, 'A.']));
  const { hash } = await gitops.commitAll(id, 'main', 'A');
  store.writeFile(id, 'main', file, lines([4, 'A.'], later));
  await gitops.commitAll(id, 'main', 'B');
  return { id, hash };
}
const revert = (id, hash) => gitops.revertCommits(id, 'main', [hash], 'Take back').then((r) => r.ok, (e) => (e instanceof gitops.RevertOverlapError ? 'overlap' : String(e)));

for (const [rule, where] of [['*.svg binary', '.gitattributes'], ['*.svg -merge', 'figures/.gitattributes'], ['*.svg binary', 'info']]) {
  const { id, hash } = await history('figures/plot.svg', where === 'info' ? {} : { [where]: `${rule}\n` }, [16, 'B.']);
  if (where === 'info') {
    fs.mkdirSync(path.join(store.repoDir(id), '.git', 'info'), { recursive: true });
    fs.writeFileSync(path.join(store.repoDir(id), '.git', 'info', 'attributes'), `${rule}\n`);
  }
  eq(await revert(id, hash), 'overlap', `${rule} in ${where}: lines are not merged`);
  eq(read(id, 'figures/plot.svg'), lines([4, 'A.'], [16, 'B.']), 'and the file is as it was');
}
{
  const { id, hash } = await history('notes.txt', { '.gitattributes': '*.txt merge=union\n' }, [5, 'B.']);
  eq(await revert(id, hash), true, 'merge=union goes through where lines meet');
  check(read(id, 'notes.txt').includes('B.'), 'and keeps the later line');
}
{
  const { id, hash } = await history('b.tex', {}, [16, 'B.']);
  process.env.GIT_DEFAULT_HASH = 'sha256';
  try { eq(await revert(id, hash), true, 'also when git makes new repositories in another format'); } finally { delete process.env.GIT_DEFAULT_HASH; }
  eq(read(id, 'b.tex'), lines([16, 'B.']), 'only the reverted line changes');
}

{
  const { id, hash } = await history('b.tex', {}, [16, 'B.']);
  fs.rmSync(path.join(store.repoDir(id), '.git', 'info', 'attributes'), { force: true });
  fs.mkdirSync(path.join(store.repoDir(id), '.git', 'info', 'attributes'), { recursive: true });
  eq(await revert(id, hash), true, 'a folder in the place of info/attributes says nothing');
}

// ---- git fails where a merge asks for the heads ----
{
  const { id } = await history('b.tex', {}, [16, 'B.']);
  await gitops.createBranch(id, 'draft');
  store.writeFile(id, 'draft', 'b.tex', lines([10, 'Draft.']));
  await gitops.commitAll(id, 'draft', 'Edit');
  const real = execFileSync('which', ['git']).toString().trim();
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const PATH = process.env.PATH;
  for (const branch of ['draft', 'main']) {
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\ncase "$*" in *"rev-parse --verify --quiet refs/heads/${branch}") exit 128;; esac\nexec "${real}" "$@"\n`, { mode: 0o755 });
    process.env.PATH = `${bin}:${PATH}`;
    let r; try { r = await gitops.merge(id, 'draft', 'main').then((m) => m, (e) => e); } finally { process.env.PATH = PATH; }
    check(r instanceof Error, `${branch}: the merge does not say it is done: ${JSON.stringify(r)}`);
  }
  eq((await gitops.merge(id, 'draft', 'main')).ok, true, 'and works afterwards');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('revert-as-git: all assertions passed');
process.exit(0);
