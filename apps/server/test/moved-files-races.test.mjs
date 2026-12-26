/**
 * Renames and deletions that something else runs into: a write to another
 * file, git taking longer than the server refuses a deleted file's documents,
 * a disk that fills up, a rename or deletion that fails. No word is lost, and
 * none is in the text twice.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

// git, slowed down by what the file says, in seconds
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-slow-git-'));
const slow = path.join(bin, 'slow');
const real = process.env.PATH.split(':').map((d) => path.join(d, 'git')).find((f) => fs.existsSync(f));
fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nif [ -f '${slow}' ]; then case " $* " in *" commit "*) sleep "$(cat '${slow}')";; esac; fi\nexec '${real}' "$@"\n`, { mode: 0o755 });
process.env.PATH = `${bin}:${process.env.PATH}`;

const { START, app, collab, finish, heal, logged, part, project, refuse, sleep, tab, tabs, times, type, until } = await import('./disk-full-tabs.mjs');
const gitops = await import('../src/gitops.ts');

const rename = (p, from, to) => app.inject({ method: 'POST', url: `/api/projects/${p.id}/file/rename`, payload: { branch: 'main', from, to } });
const del = (p, q = '') => app.inject({ method: 'DELETE', url: `/api/projects/${p.id}/file?branch=main&path=a.tex${q}` });
const undo = (p, commit) => app.inject({ method: 'POST', url: `/api/projects/${p.id}/revert`, payload: { branch: 'main', hashes: [commit] } });
const files = { 'main.tex': 'm\n', 'a.tex': START };
const read = (p, f) => fs.readFileSync(path.join(p.dir, f), 'utf8');
/** The tab connects its copy once more, as the web app does after a refusal. */
const again = async (p, t) => {
  for (const x of tabs) x.close();
  t.close();
  const next = await tab(p, t.document);
  await until('the tab to deliver the rest', () => !next.provider.hasUnsyncedChanges);
};
const closed = (p) => until('the document to close', () => !p.loaded());

for (const [what, seconds, write] of [['a write to another file', 1.5, true], ['a slow git', 6, false]]) await part(`typed during a deletion, with ${what}`, async () => {
  const p = await project(files, 'a.tex');
  const t = await tab(p);
  await type(t, 'before ');
  fs.writeFileSync(slow, String(seconds));
  let done = false;
  let n = 0;
  const typing = (async () => { while (!done) { t.text.insert(0, `w${n++}. `); await sleep(15); } })();
  // The web app asks again for a document that was refused.
  const asking = (async () => {
    while (!done) {
      await sleep(200);
      if (done || [...tabs].some((x) => x.provider.synced)) continue;
      for (const x of tabs) x.close();
      void tab(p, t.document).catch(() => {});
    }
  })();
  const deleting = del(p, '&undoable=1');
  if (write) for (let i = 0; i < 6; i++) {
    await sleep(150);
    eq((await app.inject({ method: 'PUT', url: `/api/projects/${p.id}/file`, payload: { branch: 'main', path: 'other.tex', content: `${i}\n` } })).statusCode, 200, 'the other file is written');
  }
  const res = await deleting;
  fs.rmSync(slow);
  done = true;
  await typing;
  await asking;
  eq(res.statusCode, 200, `deleted: ${res.body}`);
  eq((await undo(p, res.json().commit)).statusCode, 200, 'undone');
  await again(p, t);
  collab.flushBranchDocs(p.id, 'main');
  const lost = Array.from({ length: n }, (_, i) => `w${i}. `).filter((w) => times(p.disk(), w) !== 1);
  eq(lost, [], `of ${n} words, those not in the file once`);
});

await part('a document that is loading when its file goes', async () => {
  const p = await project(files, 'a.tex');
  const loading = collab.hocuspocus.openDirectConnection(p.name, {}).then(() => 'opened', () => 'refused');
  const release = collab.holdForDeletion(p.id, 'main', 'a.tex', ['a.tex']);
  eq(await loading, 'refused', 'does not open');
  release();
  const t = await tab(p);
  eq(t.text.toString(), START, 'and does once the deletion was given up');
});

for (const [what, fn, act] of [
  ['deletion', 'rmSync', (p) => del(p)],
  ['rename', 'renameSync', (p) => rename(p, 'a.tex', 'b.tex')],
]) await part(`a ${what} that fails`, async () => {
  const p = await project(files, 'a.tex');
  const t = await tab(p);
  await type(t, 'KEPT ');
  const works = fs[fn];
  fs[fn] = (file, ...rest) => { if (file === p.file) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return works(file, ...rest); };
  try { check((await act(p)).statusCode >= 400, `the ${what} is refused`); } finally { fs[fn] = works; }
  t.text.insert(0, 'ON ');
  await again(p, t);
  collab.flushBranchDocs(p.id, 'main');
  eq(p.disk(), `ON KEPT ${START}`, 'the tab goes on in the same document');
});

await part('the name of a deleted file used for a new one', async () => {
  const p = await project(files, 'a.tex');
  const t = await tab(p);
  await type(t, 'OLD ');
  await del(p, '&undoable=1');
  t.close();
  t.text.insert(0, 'TYPED ');
  const put = (content) => app.inject({ method: 'PUT', url: `/api/projects/${p.id}/file`, payload: { branch: 'main', path: 'a.tex', content } });
  eq((await put('A new file.\n')).statusCode, 200, 'made');
  const other = await tab(p);
  eq(other.text.toString(), 'A new file.\n', 'a new document');
  void tab(p, t.document).catch(() => {});
  await until('the old copy to be refused', () => logged.some((l) => l.includes('doc-replaced')));
  collab.flushBranchDocs(p.id, 'main');
  eq(p.disk(), 'A new file.\n', 'nothing of the old text gets into it');
  const where = await app.inject({ url: `/api/projects/${p.id}/file/moved?branch=main&path=a.tex&doc=${t.document.clientID}` });
  eq([where.json().known, where.json().now], [true, null], 'whoever has the old one hears that it was deleted');
});

/** a.tex closed while the disk refuses it; what was typed is in the snapshot only. */
async function unfinished() {
  const p = await project(files, 'a.tex');
  const t = await tab(p);
  refuse('ENOSPC', null);
  await type(t, 'TYPED ');
  await until('the snapshot to have it', () => p.snapshot().startsWith('TYPED '));
  t.close();
  await closed(p);
  eq(p.disk(), START, 'the file does not have it');
  return p;
}
await part('a closed file whose save is unfinished, renamed', async () => {
  const p = await unfinished();
  check((await rename(p, 'a.tex', 'b.tex')).statusCode >= 500, 'is refused while the disk is full');
  check(!fs.existsSync(path.join(p.dir, 'b.tex')), 'and stays where it is');
  heal();
  eq((await rename(p, 'a.tex', 'b.tex')).statusCode, 200, 'renamed once there is room');
  eq(read(p, 'b.tex'), `TYPED ${START}`, 'with what was typed');
});
await part('a closed file whose save is unfinished, deleted', async () => {
  const p = await unfinished();
  const no = await del(p, '&undoable=1');
  eq([no.statusCode, no.json().reason], [409, 'unsaved'], 'the undo would lack the last words, and it says so');
  heal();
  const res = await del(p, '&undoable=1');
  eq((await undo(p, res.json().commit)).statusCode, 200, 'deleted and undone once there is room');
  eq(p.disk(), `TYPED ${START}`, 'the undo has them');
});

await part('a disk that fills up while the deletion waits for its turn', async () => {
  const p = await project(files, 'a.tex');
  const t = await tab(p);
  let go;
  const busy = gitops.withRepoLock(p.id, () => new Promise((r) => { go = r; }));
  const deleting = del(p, '&undoable=1');
  await sleep(300);
  refuse('ENOSPC', 'ENOSPC');
  await type(t, 'LATE ');
  go();
  await busy;
  const res = await deleting;
  eq([res.statusCode, res.json().reason], [409, 'unsaved'], 'is told as one that was full before');
  check(fs.existsSync(p.file) && p.loaded(), 'and nothing is deleted');
});

fs.rmSync(bin, { recursive: true, force: true });
finish('moved-files-races');
