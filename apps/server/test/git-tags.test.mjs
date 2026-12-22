/**
 * GET /git-tags: the tags people put on submitted versions, so the PDF with
 * changes can start from one. Annotated tags answer with their commit, tags
 * outside the branch's history are left out, and the labels a letter names
 * with \changedat (\label and \linelabel) are listed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-git-tags-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.REDIS_URL = '';
process.env.DATABASE_URL = '';

const { check, eq } = await import('./assert.mjs');
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const { initDb } = await import('../src/db/index.ts');
const { labelIndex } = await import('../src/indexes.ts');

try {
  await initDb();
  const { id } = await store.createProject('Tags', { 'main.tex': 'One\\label{a}\\linelabel{line:b}\n% \\label{off}\n50\\% \\label{c}\n' });
  const dir = store.repoDir(id);
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.org', ...args], { cwd: dir, encoding: 'utf8' }).trim();
  eq(await gitops.listTags(id, 'main'), [], 'no tags, no error');

  const first = git('rev-parse', 'main');
  git('tag', 'submitted-v1');
  store.writeFile(id, 'main', 'main.tex', 'Two\\label{a}\\linelabel{line:b}\n% \\label{off}\n50\\% \\label{c}\n');
  await gitops.commitPaths(id, 'main', ['main.tex'], 'Second', 'Ada');
  const second = git('rev-parse', 'main');
  git('tag', '-a', 'revision/1', '-m', 'the\nmessage', 'main');
  // a commit no branch holds, and a tag that is no commit
  const stray = git('commit-tree', `${first}^{tree}`, '-m', 'stray');
  git('tag', 'elsewhere', stray);
  git('tag', 'a-tree', `${first}^{tree}`);

  const tags = await gitops.listTags(id, 'main');
  eq(tags.map((t) => [t.name, t.hash]).sort(), [['revision/1', second], ['submitted-v1', first]], 'each tag with its commit');
  check(tags.every((t) => !Number.isNaN(Date.parse(t.date))), 'and a date');
  await gitops.listTags(id, 'main..x').then(() => check(false, 'a bad branch name is refused'), () => {});

  eq(labelIndex(id, 'main').map((l) => l.label), ['a', 'line:b', 'c'], 'labels and line labels, none from a comment');
  eq(labelIndex(id, 'main').filter((l) => l.line).map((l) => l.label), ['line:b'], 'and which of them are lines');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('git-tags: ok');
