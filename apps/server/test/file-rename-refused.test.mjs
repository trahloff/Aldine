/**
 * A rename to a place where nothing can be: inside a file, inside the folder
 * itself under another spelling, or under a name the disk refuses. Each gets a
 * sentence, and the project is as it was, down to its empty folders. A name
 * the disk does take opens, however many bytes it has.
 */
import fs from 'node:fs';
import path from 'node:path';
import { check, eq } from './assert.mjs';
const { START, app, collab, finish, part, project, tab, type, until } = await import('./disk-full-tabs.mjs');

const tree = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.startsWith('.git')).sort();
const rename = async (p, from, to) => {
  const r = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/file/rename`, payload: { branch: 'main', from, to } });
  return [r.statusCode, r.json().error];
};
const FILES = { 'main.tex': START, 'a.tex': START, 'sub/b.tex': 'b\n', 'sub/deep/c.tex': 'c\n' };

await part('inside a file', async () => {
  const p = await project(FILES, 'a.tex');
  const t = await tab(p);
  await type(t, 'TYPED ');
  const before = tree(p.dir);
  eq(await rename(p, 'a.tex', 'main.tex/x.tex'), [409, '"main.tex" is a file, so nothing can be put inside it'], 'a file into a file');
  eq(await rename(p, 'a.tex', 'main.tex/new/x.tex'), [409, '"main.tex" is a file, so nothing can be put inside it'], 'however deep');
  eq(await rename(p, 'a.tex', 'a.tex/x.tex'), [409, '"a.tex" is a file, so nothing can be put inside it'], 'a file into itself');
  eq(await rename(p, 'sub', 'sub2/../main.tex/x').then((r) => r[0]), 400, 'a path with .. is no entry');
  eq(await rename(p, 'sub', 'main.tex/x'), [409, '"main.tex" is a file, so nothing can be put inside it'], 'a folder into a file');
  eq(tree(p.dir), before, 'nothing moved');
  await until('what was typed to be stored', () => p.disk() === `TYPED ${START}`);
  await type(t, 'MORE ');
  await until('typing to go on', () => p.disk() === `MORE TYPED ${START}`);
});

await part('a folder into itself, spelled otherwise', async () => {
  const p = await project(FILES);
  const before = tree(p.dir);
  eq(await rename(p, 'sub', 'sub/x'), [400, '"sub" cannot move into a folder inside itself'], 'as it is spelled');
  if (fs.existsSync(path.join(p.dir, 'SUB'))) {
    eq(await rename(p, 'sub', 'SUB/x'), [400, '"sub" cannot move into a folder inside itself'], 'on a disk that ignores case');
    eq(await rename(p, 'sub', 'Sub/new/x'), [400, '"sub" cannot move into a folder inside itself'], 'however deep');
    eq(tree(p.dir), before, 'nothing moved, and no folder was made');
  } else {
    eq(await rename(p, 'sub', 'SUB/x'), [200, undefined], 'another folder on a disk that does not');
    check(fs.existsSync(path.join(p.dir, 'SUB/x/b.tex')), 'it moved');
  }
});

await part('a name the disk refuses', async () => {
  const p = await project(FILES);
  const before = tree(p.dir);
  const long = `new/${'x'.repeat(300)}.tex`;
  eq(await rename(p, 'a.tex', long), [400, 'The name is too long for the server’s disk'], 'a rename');
  const put = await app.inject({ method: 'PUT', url: `/api/projects/${p.id}/file`, payload: { branch: 'main', path: long, content: 'x' } });
  eq([put.statusCode, put.json().error], [400, 'The name is too long for the server’s disk'], 'a new file');
  eq(tree(p.dir), before, 'nothing moved, and no folder was left');
});

await part('a long name the disk takes', async () => {
  const p = await project(FILES, `${'ü'.repeat(200)}.tex`);
  const put = await app.inject({ method: 'PUT', url: `/api/projects/${p.id}/file`, payload: { branch: 'main', path: `${'ü'.repeat(200)}.tex`, content: START, createOnly: true } });
  if (put.statusCode === 400) { eq(put.json().error, 'The name is too long for the server’s disk', 'most disks refuse it'); return; }
  eq(put.statusCode, 200, 'it is there');
  const t = await tab(p);
  eq(t.text.toString(), START, 'it opens');
  await type(t, 'LONG ');
  await until('typing to be stored', () => p.disk() === `LONG ${START}`);
  fs.rmSync(p.file);
  fs.mkdirSync(p.file);
  await type(t, 'ASIDE ');
  await until('the text beside it', () => tree(p.dir).some((f) => f.includes('-unsaved-edits')));
  check(!collab.hocuspocus.documents.get(p.name), 'and the document has ended');
});

finish('file-rename-refused');
