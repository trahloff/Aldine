/**
 * What a failing disk must not lead to: a file that can never be written
 * blocks nobody else, a volume that is away is no deletion, a snapshot that
 * lags behind doubles no text, a file our own write tore is nobody's edit, and
 * files can still be deleted to make room.
 */
import fs from 'node:fs';
import path from 'node:path';
process.env.ALDINE_SAVE_RETRY_MS = '60';
const { check, eq } = await import('./assert.mjs');
const { faults } = await import('./disk-faults.mjs');
const { RETRY, START, app, collab, finish, gone, heal, logged, part, project, refuse, sleep, store, tab, times, type, until } = await import('./disk-full-tabs.mjs');

const list = (p) => app.inject({ url: `/api/projects/${p.id}/files?branch=main` });
const names = (p) => fs.readdirSync(p.dir).filter((f) => !f.startsWith('.git')).sort();
const read = (p, f) => fs.readFileSync(path.join(p.dir, f), 'utf8');
const threw = async (fn) => { try { await fn(); return null; } catch (err) { return err; } };
const failing = async (t) => until('the tab to hear it', () => t.last() === false);
/** Refuses the files `match` names, on a disk that takes all others. */
function refuseOnly(match, code) {
  const real = { openSync: fs.openSync, renameSync: fs.renameSync, writeFileSync: fs.writeFileSync };
  const no = (f) => { if (typeof f === 'string' && match(f)) throw Object.assign(new Error(`${code}: refused by the test`), { code }); };
  fs.openSync = (f, flags = 'r', ...r) => { if (flags !== 'r') no(f); return real.openSync(f, flags, ...r); };
  fs.writeFileSync = (f, ...r) => { no(f); return real.writeFileSync(f, ...r); };
  fs.renameSync = (a, b) => { no(b); return real.renameSync(a, b); };
  return () => Object.assign(fs, real);
}

await part('a folder replaced by a file of its name', async () => {
  const p = await project({ 'main.tex': START, 'sub/a.tex': START }, 'sub/a.tex');
  const a = await tab(p);
  fs.rmSync(path.join(p.dir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(p.dir, 'sub'), 'a file\n');
  await type(a, 'ASIDE ');
  await until('the text beside it', () => names(p).includes('a-unsaved-edits.tex'));
  eq(read(p, 'a-unsaved-edits.tex'), `ASIDE ${START}`, 'what was typed is where a person finds it');
  eq(read(p, 'sub'), 'a file\n', 'and the file in the way is as it was');
  eq(a.last(), undefined, 'no tab hears that the disk refuses');
  check(!p.loaded(), 'the document has ended');
  eq((await list(p)).statusCode, 200, 'the rest of the branch goes on');
  eq(names(p).filter((f) => /unsaved/.test(f)).length, 1, 'kept once');
});

await part('names nothing can be stored under', async () => {
  const p = await project({ 'main.tex': START, 'sub/a.tex': START });
  for (const f of ['main.tex/x.tex', 'sub', `${'x'.repeat(300)}.tex`]) {
    check(await threw(() => collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', f), {})), `${f.slice(0, 20)}: no document`);
  }
  eq((await list(p)).statusCode, 200, 'the branch goes on');
});

await part('one file refuses, nobody has it open', async () => {
  const p = await project({ 'main.tex': START, 'b.tex': 'b\n' });
  const a = await tab(p);
  const undo = refuseOnly((f) => f === p.file || f.includes('/yjs/') || f.includes('.pending-writes'), 'EACCES');
  try {
    await type(a, 'ALONE ');
    await failing(a);
    await sleep(RETRY * 70);
    check(p.loaded(), 'kept for as long as a tab has it open');
    a.close();
    await until('the text beside it', () => names(p).includes('main-unsaved-edits.tex'));
    eq(read(p, 'main-unsaved-edits.tex'), `ALONE ${START}`, 'then it is put beside the file');
    eq((await list(p)).statusCode, 200, 'and the branch goes on');
  } finally { undo(); }
});

await part('a full disk keeps the text, however long', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'LONG ');
  check(collab.openProjects('main').has(p.id), 'the project is open while a tab is');
  a.close();
  await sleep(RETRY * 90);
  check(p.loaded(), 'still in memory');
  check(!collab.openProjects('main').has(p.id), 'which does not make the project an open one');
  const direct = await collab.hocuspocus.openDirectConnection(p.name, {});
  check(collab.openProjects('main').has(p.id), 'a connection of the server itself does');
  await direct.disconnect();
  heal();
  await until('it to be stored', () => p.disk() === `LONG ${START}`);
  await gone(p);
});

for (const open of [true, false]) await part(`the volume is away for a moment, tab ${open ? 'open' : 'closed'}`, async () => {
  const p = await project();
  const a = await tab(p);
  refuse('EIO', 'EIO');
  await type(a, 'AWAY ');
  await failing(a);
  if (!open) a.close();
  const data = process.env.DATA_DIR;
  fs.renameSync(data, `${data}-away`);
  heal();
  await sleep(RETRY * 20);
  check(p.loaded(), 'a missing folder is no deletion');
  if (open) eq(a.heard.map((h) => h.stored), [false], 'and nobody hears that it is stored');
  check(!fs.existsSync(data), 'nothing was written where the volume belongs');
  fs.renameSync(`${data}-away`, data);
  await until('it to be stored', () => p.disk() === `AWAY ${START}`);
  if (open) { await until('the tab to hear it', () => a.last() === true); a.close(); }
  await gone(p);
});

await part('the project is deleted while its text is held', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'GONE ');
  await failing(a);
  await store.deleteProject(p.id);
  await gone(p);
  check(!a.heard.some((h) => h.stored), 'nobody hears that it is stored');
});

await part('the files recover before the snapshots', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'FIRST ');
  await failing(a);
  refuse(null, 'ENOSPC');
  await until('the tab to hear it', () => a.last() === true);
  eq(p.disk(), `FIRST ${START}`, 'the file has it');
  a.close();
  await sleep(RETRY * 10);
  const b = await tab(p, a.document);
  eq(b.text.toString(), `FIRST ${START}`, 'a tab that comes back doubles nothing');
  eq(b.heard, [], 'and hears nothing');
  b.close();
  heal();
  await gone(p);
  eq(p.snapshot(), p.disk(), 'unloaded with a snapshot of the whole text');
});

await part('killed while the snapshot lags behind the file', async () => {
  const p = await project();
  const a = await tab(p);
  refuse(null, 'ENOSPC');
  await type(a, 'KILL ');
  await until('the file to have it', () => p.disk() === `KILL ${START}`);
  a.provider.disconnect();
  collab.hocuspocus.documents.delete(p.name);
  await collab.hocuspocus.configuration.afterUnloadDocument?.({ documentName: p.name });
  heal();
  const b = await tab(p);
  await Promise.race([tab(p, a.document).catch(() => {}), sleep(1000)]); // turned away: its beginning is gone
  await sleep(300);
  eq(b.text.toString(), `KILL ${START}`, 'the old copy does not bring the text in twice');
  for (const t of [a, b]) t.close();
});

await part('a change made elsewhere resembles the typing', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', null);
  faults.tries = 0;
  await type(a, '\\section{Introduction}\nMINE\n');
  await until('the first failure', () => faults.tries > 0);
  heal();
  fs.writeFileSync(p.file, '\\section{Introduction}\nTheirs\n\n');
  await until('both to be stored', () => p.disk().includes('MINE') && p.disk().includes('Theirs'));
  check(times(p.disk(), 'MINE') === 1 && times(p.disk(), 'Theirs') === 1, `both are in the file (${JSON.stringify(p.disk())})`);
  eq(a.text.toString(), p.disk(), 'and in the tab');
  a.close();
  await gone(p);
});

for (const restart of [false, true]) await part(`torn, and the old bytes cannot be put back${restart ? ', then a restart' : ''}`, async () => {
  const p = await project();
  const a = await tab(p);
  refuse('EACCES', null);
  faults.tear = true;
  faults.tries = 0;
  await type(a, 'TORN ');
  await until('the first failure', () => faults.tries > 0 && p.disk() === '');
  a.close();
  await sleep(RETRY * 5);
  check(p.loaded(), 'a file in pieces is not left alone');
  if (restart) {
    collab.hocuspocus.documents.delete(p.name);
    await collab.hocuspocus.configuration.afterUnloadDocument?.({ documentName: p.name });
  }
  heal();
  const b = await tab(p, a.document);
  eq(b.text.toString(), `TORN ${START}`, 'the text is there, once');
  await type(b, 'MORE ');
  await until('it to be stored', () => p.disk() === `MORE TORN ${START}`);
  b.close();
  await gone(p);
});

await part('beside a file that is no longer UTF-8, on a disk that refuses', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('EACCES', 'EACCES');
  faults.tear = true;
  await type(a, 'LATIN ');
  await failing(a);
  heal();
  fs.writeFileSync(p.file, Buffer.from([0x68, 0xe9, 0x0a]));
  refuse('EACCES', 'EACCES');
  faults.tear = true;
  await sleep(RETRY * 20);
  eq(names(p), ['main.tex'], 'no empty files are left by the tries');
  heal();
  await until('the text beside it', () => names(p).length > 1);
  eq(names(p), ['main-unsaved-edits.tex', 'main.tex'], 'one file, the first name');
  eq(read(p, 'main-unsaved-edits.tex'), `LATIN ${START}`, 'with the text');
});

await part('the log says why text was put aside', async () => {
  const lines = logged.filter((l) => /unsaved-edits/.test(l));
  check(lines.some((l) => /a-unsaved/.test(l) && !/UTF-8/.test(l)), 'not UTF-8 for a folder replaced by a file');
  check(lines.some((l) => /UTF-8/.test(l)), 'UTF-8 where it was that');
});

await part('git changes two open files and the first cannot be stored', async () => {
  const p = await project({ 'a.tex': 'a\n', 'b.tex': 'b\n' }, 'a.tex');
  const q = { ...p, name: collab.docName(p.id, 'main', 'b.tex') };
  const a = await tab(p), b = await tab(q);
  await type(a, 'typed ');
  for (const f of ['a.tex', 'b.tex']) fs.appendFileSync(path.join(p.dir, f), 'merged\n');
  refuse('ENOSPC', 'ENOSPC');
  eq(await threw(() => collab.refreshBranchDocsFromDisk(p.id, 'main')), null, 'the refresh goes through');
  await until('the other tab to have it', () => b.text.toString() === 'b\nmerged\n');
  heal();
  await type(b, 'x ');
  await until('both to be stored', () => read(p, 'a.tex') === 'typed a\nmerged\n' && read(p, 'b.tex') === 'x b\nmerged\n');
  a.close(); b.close();
  await gone(p);
});

await part('making room on a full disk', async () => {
  const p = await project({ 'main.tex': START, 'big.txt': 'x'.repeat(5000), 'dir/c.txt': 'c\n' });
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'ROOM ');
  await failing(a);
  const del = (f, q = '') => app.inject({ method: 'DELETE', url: `/api/projects/${p.id}/file?branch=main&path=${f}${q}` });
  const asked = await del('big.txt', '&undoable=1');
  eq([asked.statusCode, asked.json().code], [409, 'no-undo'], 'the person is asked first');
  check(names(p).includes('big.txt'), 'and nothing is deleted yet');
  eq((await del('big.txt')).statusCode, 200, 'then the file goes');
  eq((await del('dir')).statusCode, 200, 'a folder too');
  eq(names(p), ['main.tex'], 'both are gone');
  heal();
  await until('it to be stored', () => p.disk() === `ROOM ${START}`);
  a.close();
  await gone(p);
});

finish('disk-full-edges');
