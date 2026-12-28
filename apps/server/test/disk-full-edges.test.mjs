/**
 * What a failing disk must not lead to: a file that can never be written
 * blocks nobody else, a volume that is away is no deletion, a snapshot that
 * lags behind doubles no text, a file our own write tore is nobody's edit, and
 * files can still be deleted to make room.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.ALDINE_SAVE_RETRY_MS = '60';
const { check, eq } = await import('./assert.mjs');
const { faults } = await import('./disk-faults.mjs');
const { RETRY, START, app, collab, finish, gone, heal, kill, logged, part, project, refuse, sleep, store, tab, times, type, until } = await import('./disk-full-tabs.mjs');

const { db } = await import('../src/db/index.ts');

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

await part('a full disk that still takes small files', async () => {
  const p = await project();
  const a = await tab(p);
  const undo = refuseOnly((f) => f === p.file || f.includes('/yjs/'), 'ENOSPC');
  try {
    await type(a, 'SMALL ');
    await failing(a);
    a.close();
    await sleep(RETRY * 90);
    check(p.loaded(), 'the text stays in memory');
    eq(names(p), ['main.tex'], 'and is not put beside its file');
  } finally { undo(); }
  await until('it to be stored', () => p.disk() === `SMALL ${START}`);
  await gone(p);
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

await part('the volume is away and the datastore gives no answer', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('EIO', 'EIO');
  await type(a, 'ASKED ');
  await failing(a);
  const s = db(), { readMeta } = s;
  s.readMeta = async () => { throw new Error('connection refused'); };
  fs.renameSync(p.dir, `${p.dir}-away`);
  heal();
  try {
    await sleep(RETRY * 20);
    check(p.loaded(), 'no answer is no deletion');
  } finally {
    s.readMeta = readMeta;
    fs.renameSync(`${p.dir}-away`, p.dir);
  }
  await until('it to be stored', () => p.disk() === `ASKED ${START}`);
  a.close();
  await gone(p);
});

await part('the project is deleted by another server while its text is held', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'GONE ');
  await failing(a);
  await db().deleteMeta(p.id);
  fs.rmSync(p.dir, { recursive: true });
  await gone(p);
});

await part('the JSON datastore: a folder that is away is no deletion', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-json-'));
  const { JsonStore } = await import('../src/db/json.ts');
  const s = new JsonStore(root);
  await s.init?.();
  eq(await s.readMeta('nosuchproj'), null, 'a project that is not there');
  fs.renameSync(root, `${root}-away`);
  check(await threw(() => s.readMeta('nosuchproj')), 'cannot be told while the folder is away');
  fs.rmSync(`${root}-away`, { recursive: true });
});

for (const [name, n] of [['ESTALE', os.constants.errno.ESTALE], ['EDQUOT', os.constants.errno.EDQUOT], ['one nobody knows', 9999]]) await part(`an error without a name: ${name}`, async () => {
  const p = await project();
  const a = await tab(p);
  const code = `Unknown system error -${n}`;
  refuse(code, code);
  faults.errno = -n;
  await type(a, 'NAME ');
  await failing(a);
  check(p.loaded(), 'does not end the document');
  eq((await list(p)).json().error?.includes('disk is full'), name === 'EDQUOT', 'only a used-up quota is a full disk');
  heal();
  await until('it to be stored', () => p.disk() === `NAME ${START}`);
  eq(names(p), ['main.tex'], 'nothing was put aside');
  a.close();
  await gone(p);
});

await part('a link takes the place of a file nobody edited', async () => {
  const p = await project({ 'main.tex': START, 'b.tex': 'b\n' }, 'b.tex');
  const a = await tab(p);
  fs.rmSync(p.file);
  fs.symlinkSync('main.tex', p.file);
  await list(p);
  await type(a, 'x').catch(() => {});
  await gone(p);
  const aside = names(p).filter((f) => /unsaved/.test(f));
  check(aside.every((f) => read(p, f).includes('x')), 'text that was stored is not put aside');
  a.close();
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

await part('a deletion for good that stops halfway', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'HALF ');
  await failing(a);
  await store.softDeleteProject(p.id);
  await store.claimForPurge(p.id);
  const { rm } = fs.promises;
  fs.promises.rm = async (f, o) => { if (String(f).includes('worktrees')) throw Object.assign(new Error('EACCES: refused by the test'), { code: 'EACCES' }); return rm(f, o); };
  try { check(await threw(() => store.deleteProject(p.id)), 'setup: it failed'); } finally { fs.promises.rm = rm; }
  await gone(p);
  heal();
  check(!fs.existsSync(p.dir), 'and nothing is written back');
});

await part('a deletion for good on another server stops halfway', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'HALF ');
  await failing(a);
  await store.softDeleteProject(p.id);
  await store.claimForPurge(p.id);
  fs.rmSync(p.dir, { recursive: true });
  await gone(p);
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

await part('only the snapshots fail, from the start', async () => {
  const p = await project();
  const a = await tab(p);
  refuse(null, 'ENOSPC');
  await type(a, 'LAG ');
  await until('the file to have it', () => p.disk() === `LAG ${START}`);
  a.close();
  await sleep(RETRY * 10);
  check(p.loaded(), 'the document stays until its snapshot is written');
  const b = await tab(p, a.document);
  eq(b.text.toString(), `LAG ${START}`, 'a tab that comes back is taken, and doubles nothing');
  b.close();
  heal();
  await gone(p);
});

await part('killed while the snapshot lags behind the file', async () => {
  const p = await project();
  const a = await tab(p);
  refuse(null, 'ENOSPC');
  await type(a, 'KILL ');
  await until('the file to have it', () => p.disk() === `KILL ${START}`);
  a.provider.disconnect();
  await kill(p);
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
  await until('the tab to have both', () => a.text.toString() === p.disk());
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
    await kill(p);
  }
  heal();
  const b = await tab(p, a.document);
  eq(b.text.toString(), `TORN ${START}`, 'the text is there, once');
  await type(b, 'MORE ');
  await until('it to be stored', () => p.disk() === `MORE TORN ${START}`);
  b.close();
  await gone(p);
});

await part('killed right after a write tore the file', async () => {
  const p = await project();
  await collab.hocuspocus.openDirectConnection(p.name, {});
  const doc = p.loaded();
  doc.getText('content').insert(0, 'NOW ');
  refuse('EACCES', null);
  faults.tear = true;
  check(await threw(() => collab.writeDocToDisk(p.name, doc)), 'the save fails');
  eq(p.disk(), '', 'and leaves the file in pieces');
  await kill(p);
  heal();
  const b = await tab(p);
  eq(b.text.toString(), `NOW ${START}`, 'nobody emptied it');
  b.close();
  await gone(p);
});

await part('a torn file is mended by hand, and emptied later', async () => {
  const p = await project();
  const a = await tab(p);
  refuse('EACCES', null);
  faults.tear = true;
  faults.tries = 0;
  await type(a, 'HAND ');
  await until('the first failure', () => faults.tries > 0 && p.disk() === '');
  heal();
  fs.writeFileSync(p.file, `HAND ${START}`);
  await sleep(RETRY * 30);
  fs.writeFileSync(p.file, '');
  collab.refreshBranchDocsFromDisk(p.id, 'main', ['main.tex']);
  await until('the tab to be empty', () => a.text.toString() === '');
  a.close();
  await gone(p);
  eq(p.disk(), '', 'it stays empty');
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

await part('a tab asks whether its text is stored', async () => {
  const p = await project();
  const a = await tab(p);
  const ask = () => a.provider.sendStateless(JSON.stringify({ type: 'aldine-stored?' }));
  const heard = () => a.heard.map((h) => h.stored);
  await until('the word that a question gets an answer', () => a.other.length === 1);
  eq(a.other, [{ type: 'aldine-stored-answered' }], 'said once, on connecting');
  a.provider.sendStateless('no json');
  ask();
  await until('the answer', () => a.heard.length === 1);
  await type(a, 'ASK ');
  ask();
  await sleep(200);
  eq(heard(), [true], 'no answer before the text is on the disk');
  await until('the answer', () => a.heard.length === 2);
  eq([heard()[1], p.disk()], [true, `ASK ${START}`], 'then it is');
  refuse('ENOSPC', 'ENOSPC');
  await type(a, 'LATER ');
  ask();
  await failing(a);
  heal();
  await until('the text to be stored', () => a.last() === true);
  check(p.disk().startsWith('LATER '), 'nor before a failed save has worked');
  a.close();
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
  eq([asked.statusCode, asked.json().code, asked.json().reason], [409, 'no-undo', 'disk'], 'the person is asked first');
  eq((await del('main.tex', '&undoable=1')).json().reason, 'unsaved', 'and told when the latest edits go with it');
  eq((await del('dir', '&undoable=saved')).json().reason, 'disk', 'for a folder as well');
  const seen = await app.inject({ url: `/api/projects/${p.id}/files?branch=main&names=1` });
  check(seen.statusCode === 200 && seen.json().files.some((f) => f.path === 'dir/c.txt') && !('contentVersion' in seen.json()), 'the names are listed, without a version');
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
