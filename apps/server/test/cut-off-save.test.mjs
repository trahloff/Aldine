/**
 * A save puts the collab snapshot in place and then the file. The state a
 * SIGKILL leaves behind is taken before every change the save makes to the
 * disk, and the next start is run from each: what was stored is there once,
 * what something else did to the file since stays, and a tab that reconnects
 * doubles nothing. A file changed after a finished save wins, as it always has.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-cut-off-save-')));
Object.assign(process.env, { DATA_DIR: `${tmp}/data`, META_DIR: `${tmp}/meta`, CACHE_DIR: `${tmp}/cache`, ALDINE_AUTOCOMMIT_MS: '600000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];
console.log = () => {};
await (await import('../src/db/index.ts')).initDb();
const store = await import('../src/store.ts');
const collab = await import('../src/collab.ts');
const { mergeCutOffSave } = await import('../src/unfinishedSaves.ts');

const OLD = 'head\nstatic a\nstatic b\nstatic c\ntail\n';
const NEW = 'head\nTp18_\nstatic a\nstatic b\nstatic c\ntail\n';
const { id } = await store.createProject('Kill', { 'b.tex': OLD });
const name = collab.docName(id, 'main', 'b.tex');
const file = path.join(store.repoDir(id), 'b.tex');
const snap = path.join(process.env.META_DIR, 'yjs', `${crypto.createHash('sha1').update(name).digest('hex')}.ybin`);
const record = snap.replace(/ybin$/, 'saving');
const typedFile = snap.replace(/ybin$/, 'typed');
const read = (f) => { try { return fs.readFileSync(f); } catch { return null; } };
const put = (f, b) => { if (b === null) fs.rmSync(f, { force: true }); else fs.writeFileSync(f, b); };
const disk = () => read(file)?.toString() ?? null;
const now = () => [file, snap, record, typedFile].map(read);
const set = (s) => [file, snap, record, typedFile].forEach((f, i) => put(f, s[i] ?? null));
const loaded = () => collab.hocuspocus.documents.get(name);
const times = (text, t) => text.split(t).length - 1;

async function open() {
  await collab.hocuspocus.openDirectConnection(name, {});
  return loaded();
}
async function gone() {
  const doc = loaded();
  if (!doc) return;
  collab.hocuspocus.documents.delete(name);
  await collab.hocuspocus.configuration.afterUnloadDocument?.({ documentName: name });
  for (const e of collab.hocuspocus.configuration.extensions) await e.afterUnloadDocument?.({ documentName: name });
}

/** The state on disk before each change `fn` makes to it, and after the last. */
function killsIn(fn) {
  const states = [];
  const real = {};
  let inside = false;
  for (const k of ['openSync', 'writeSync', 'writeFileSync', 'renameSync', 'rmSync', 'fsyncSync']) {
    real[k] = fs[k];
    fs[k] = (...a) => {
      if (inside) return real[k](...a);
      inside = true;
      try { states.push([`${k} ${typeof a[0] === 'string' ? path.basename(a[0]).replace(/[0-9a-f]{16,}/, 'x') : ''}`, now()]); } finally { inside = false; }
      return real[k](...a);
    };
  }
  try { fn(); } finally { Object.assign(fs, real); }
  states.push(['the end', now()]);
  return states;
}

try {
  // one save, and a tab that typed on after it
  let doc = await open();
  const tab = new Y.Doc();
  Y.applyUpdate(tab, Y.encodeStateAsUpdate(doc));
  const t = tab.getText('content');
  t.insert(5, 'T\n');
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(tab));
  for (const [i, ch] of [...'p18'].entries()) t.insert(6 + i, ch);
  const saved = 'head\nT\nstatic a\nstatic b\nstatic c\ntail\n';
  const kills = killsIn(() => collab.writeDocToDisk(name, doc));
  t.insert(9, '_');
  eq(disk(), saved, 'setup: the save');
  check(read(record) === null, 'a finished save leaves no record');
  const between = kills.filter(([, s]) => s[0].toString() === OLD && !s[1].equals(kills[0][1][1]));
  check(between.length > 0, 'setup: there are kills between snapshot and file');

  const others = {
    'nothing else': (f) => f,
    'a line added at the end': (f) => `${f}outside\n`,
    'a line added where the typing is': (f) => f.replace('head\n', 'head\noutside\n'),
    'lines taken out and one added': (f) => f.replace('static b\nstatic c\n', 'outside\n'),
    'another file altogether': () => 'outside\n',
    'the file deleted': () => null,
  };
  for (const [step, state] of kills) for (const [what, change] of Object.entries(others)) for (const start of [true, false]) {
    await gone();
    set(state);
    const stored = !state[1].equals(kills[0][1][1]); // the snapshot has the typing
    const inFile = state[0].toString() === saved;
    const left = change(state[0].toString());
    put(file, left);
    if (start) collab.finishSaves();
    const label = `killed before ${step}, then ${what}${start ? '' : ', opened without a start'}`;
    doc = await open();
    const text = () => doc.getText('content').toString();
    const cutOff = stored && !inFile;
    if (cutOff) eq(times(text(), 'T\n'), 1, `${label}: the typing is there once`);
    if (cutOff && what === 'nothing else') eq(text(), saved, `${label}: and the text is the saved one`);
    // In the file already, the record not yet gone, and then every word of the
    // file replaced: nothing tells that from a save cut off, so both are kept.
    const unclear = stored && inFile && state[2] && what === 'another file altogether';
    if (!cutOff && !unclear && left !== null) eq(text(), left, `${label}: the file wins`);
    if (left?.includes('outside')) eq(times(text(), 'outside'), 1, `${label}: the other change is there once`);
    if (what.startsWith('lines taken')) check(!text().includes('static b'), `${label}: and what it took out stays out`);
    if (cutOff) eq(disk(), text(), `${label}: the file has it too`);
    check(read(record) === null || left === null, `${label}: the record is gone`);
    const before = text();
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(tab));
    for (const w of ['head\n', 'static a', 'outside', 'tail']) check(times(text(), w) <= Math.max(1, times(before, w)), `${label}: a tab that reconnects doubles nothing (${JSON.stringify(text())})`);
    if (what === 'nothing else') eq(text(), NEW, `${label}: and brings the rest of its typing`);
  }

  // no record, as an older version leaves it: the file wins
  await gone();
  set([between[0][1][0], between[0][1][1], null]);
  collab.finishSaves();
  eq((await open()).getText('content').toString(), OLD, 'without a record the file wins, as before');

  // a save that finished, then the very text it replaced put back: a restore wins
  await gone();
  set(kills.at(-1)[1]);
  fs.writeFileSync(file, OLD);
  collab.finishSaves();
  eq((await open()).getText('content').toString(), OLD, 'the old text put back after a finished save stays');

  // a record of another snapshot (an older version saved in between), and damaged ones
  const rec = between[0][1][2];
  for (const [what, bytes, snapshot] of [['of another snapshot', rec, kills[0][1][1]], ['cut short', rec.subarray(0, rec.length - 3), between[0][1][1]], ['empty', Buffer.alloc(0), between[0][1][1]], ['zero-filled', Buffer.alloc(rec.length), between[0][1][1]]]) {
    await gone();
    set(['by hand\n', snapshot, bytes]);
    collab.finishSaves();
    eq(disk(), 'by hand\n', `a record ${what} says nothing`);
    check(read(record) === null, `a record ${what} goes`);
  }

  // killed with the record in place, its snapshot not yet, while the file holds a pull the older snapshot lacks
  await gone();
  const pull = Buffer.from(OLD.replace('tail', 'pulled\ntail'));
  const h = JSON.parse(rec.subarray(0, rec.indexOf(10)).toString());
  set([pull, kills[0][1][1], Buffer.concat([Buffer.from(`${JSON.stringify({ ...h, base: pull.length })}\n`), pull])]);
  collab.finishSaves();
  eq(disk(), pull.toString(), 'an older snapshot never replaces a pulled file');

  // Windows line endings
  await gone();
  set([Buffer.from(OLD.replace(/\n/g, '\r\n')), between[0][1][1], null]);
  const crlf = Buffer.from(OLD.replace(/\n/g, '\r\n'));
  const head = JSON.parse(rec.subarray(0, rec.indexOf(10)).toString());
  put(record, Buffer.concat([Buffer.from(`${JSON.stringify({ ...head, base: crlf.length })}\n`), crlf]));
  collab.finishSaves();
  eq(disk(), saved.replace(/\n/g, '\r\n'), 'a file with CRLF keeps it');

  // bytes that are not UTF-8 took the file's place
  await gone();
  set([Buffer.from([0x63, 0xe9, 0x0a]), between[0][1][1], rec]);
  collab.finishSaves();
  check(read(file).equals(Buffer.from([0x63, 0xe9, 0x0a])), 'a file that is not UTF-8 is left alone');
  eq(fs.readFileSync(file.replace('b.tex', 'b-unsaved-edits.tex'), 'utf8'), saved, 'and the typing is beside it');
  collab.finishSaves();
  check(!fs.existsSync(file.replace('b.tex', 'b-unsaved-edits-2.tex')), 'once');

  // the disk is full for the file, not for the snapshot
  await gone();
  set([Buffer.from(OLD), kills[0][1][1], null]);
  doc = await open();
  const full = fs.renameSync;
  fs.renameSync = (a, b) => { if (b === file) throw Object.assign(new Error('ENOSPC: full'), { code: 'ENOSPC' }); return full(a, b); };
  const save = (s) => { doc.getText('content').insert(5, s); let err; try { collab.writeDocToDisk(name, doc); } catch (e) { err = e; } check(/ENOSPC/.test(err?.message), 'setup: the file could not be written'); };
  save('one\n');
  const second = killsIn(() => { try { save('two\n'); } catch { /* checked */ } });
  fs.renameSync = full;
  for (const [step, state] of second) {
    await gone();
    set(state);
    collab.finishSaves();
    eq(times(disk(), 'one\n'), 1, `a full disk, killed in the next save before ${step}: what the first save stored is there`);
  }
  await gone();
  set(second.at(-1)[1]);
  fs.renameSync = (a, b) => { if (b === file) throw Object.assign(new Error('ENOSPC: full'), { code: 'ENOSPC' }); return full(a, b); };
  const err = console.error; console.error = () => {};
  collab.finishSaves();
  doc = await open();
  console.error = err;
  eq(times(doc.getText('content').toString(), 'one\n'), 1, 'a start with the disk still full opens with the typing');
  fs.renameSync = full;
  collab.flushBranchDocs(id, 'main');
  eq(disk(), doc.getText('content').toString(), 'and saves it once there is room');
  check(read(record) === null, 'and the record goes');

  // the start itself killed while it brings back what was typed during a pull
  await gone();
  const typed = Buffer.concat([Buffer.from(`${name}\n`), between[0][1][1]]);
  const pulled = OLD.replace('tail', 'pulled\ntail');
  const start = () => { collab.recoverTyped(); collab.finishSaves(); };
  const both = pulled.replace('head\n', 'head\nT\n'), later = (s) => s.replace('tail', 'later\ntail');
  const crashed = [Buffer.from(pulled), kills[0][1][1], null, typed];
  set(crashed);
  const starts = killsIn(start);
  for (const [step, state] of starts) {
    set(state);
    const again = killsIn(start);
    eq([disk(), read(record), read(typedFile)], [both, null, null], `a start killed before ${step}: the next one adds the typing once`);
    for (const [step2, state2] of again) {
      set(state2);
      start();
      eq(disk(), both, `a start killed before ${step}, the next before ${step2}: once`);
      set(state2);
      put(file, later(state2[0].toString()));
      start();
      eq(disk(), later(both), `a start killed before ${step}, the next before ${step2}, then a change to the file: both`);
    }
    set(state);
    put(file, later(state[0].toString()));
    start();
    eq(disk(), later(both), `a start killed before ${step}, then a change to the file: both`);
    set(state);
    collab.finishSaves(); // as an older version's typing left behind: the order must not matter to the record
    start();
    eq(disk(), both, `a start killed before ${step}: once whichever goes first`);
  }
  // no room for one of its three files, then a tab, a change to the file, and a start with room
  const noRoom = (f, fn) => {
    const { renameSync } = fs, { error } = console;
    fs.renameSync = (a, b) => { if (b === f) throw Object.assign(new Error('ENOSPC: full'), { code: 'ENOSPC' }); return renameSync(a, b); };
    console.error = () => {};
    const back = () => { fs.renameSync = renameSync; console.error = error; };
    let r; try { r = fn(); } catch (e) { back(); throw e; }
    if (r?.then) return r.finally(back);
    back();
    return r;
  };
  for (const [what, f] of [['the file', file], ['the snapshot', snap], ['the record', record]]) {
    set(crashed);
    noRoom(f, start);
    eq(disk(), pulled, `no room for ${what}: the file is as it was`);
    start();
    eq(disk(), both, `no room for ${what}: a start with room adds the typing once`);
    set(crashed);
    noRoom(f, start);
    if (f === file) {
      doc = await noRoom(f, open);
      eq(disk(), pulled, 'setup: still no room');
      eq(doc.getText('content').toString(), both, `no room for ${what}: a tab sees the typing`);
      collab.writeDocToDisk(name, doc);
      eq(disk(), both, 'and saves it once there is room');
      await gone();
    }
    fs.writeFileSync(file, later(disk()));
    start();
    eq(disk(), later(both), `no room for ${what}, then a change to the file: both`);
  }
  // a save was cut off as well, before that pull began: its text is not taken for deleted
  t.insert(t.length, 'end\n');
  set([between[0][1][0], between[0][1][1], between[0][1][2], Buffer.concat([Buffer.from(`${name}\n`), Y.encodeStateAsUpdate(tab)])]);
  for (const [step, state] of killsIn(start)) {
    set(state);
    start();
    eq(disk(), t.toString(), `a cut-off save and typing in a pull, killed before ${step}: both`);
  }

  // finishing a save is itself cut off, with a change to the file to merge
  set([Buffer.from(`${OLD}outside\n`), ...between[0][1].slice(1)]);
  const finishing = killsIn(() => collab.finishSaves());
  for (const [step, state] of finishing) {
    set(state);
    collab.finishSaves();
    doc = await open();
    eq(doc.getText('content').toString(), `${saved}outside\n`, `finishing a save, killed before ${step}: both are there`);
    await gone();
  }

  // what else touches the snapshot of a closed file finishes the save first
  set(between[0][1]);
  fs.writeFileSync(file, `${OLD}agent\n`);
  collab.refreshBranchDocsFromDisk(id, 'main', ['b.tex'], { agent: new Map([['b.tex', OLD]]) });
  eq((await open()).getText('content').toString(), `${saved}agent\n`, 'a write by the assistant keeps what a cut-off save stored');
  await gone();
  set(between[0][1]);
  check(collab.anchorAt(id, 'main', 'b.tex', 0, 4), 'setup: a comment is placed');
  eq((await open()).getText('content').toString(), saved, 'so does a comment placed in the file');
  await gone();

  // a save that failed; then the file got the same text from elsewhere, so no save writes it
  set([Buffer.from(OLD), kills[0][1][1]]);
  doc = await open();
  doc.getText('content').insert(5, 'one\n');
  noRoom(file, () => { try { collab.writeDocToDisk(name, doc); } catch { /* full */ } });
  check(read(record), 'setup: a failed save leaves its record');
  fs.writeFileSync(file, doc.getText('content').toString());
  collab.refreshBranchDocsFromDisk(id, 'main', ['b.tex']);
  collab.writeDocToDisk(name, doc);
  await gone();
  fs.writeFileSync(file, OLD);
  collab.finishSaves();
  eq((await open()).getText('content').toString(), OLD, 'the record of a failed save goes once the file has the text: a restore after it wins');

  // a named pipe in the file's place: reading it would wait for a writer for good
  const pipe = () => {
    fs.rmSync(file, { force: true });
    execFileSync('mkfifo', [file]);
    const mark = path.join(tmp, `read-${crypto.randomUUID()}`);
    // a stuck reader is let go after a while, and told of
    const w = spawn('sh', ['-c', 'sleep 4; [ -p "$0" ] || exit 0; echo > "$0"; : > "$1"', file, mark], { stdio: 'ignore' });
    return async () => { const ended = w.exitCode === null; w.kill(); await new Promise((r) => setTimeout(r, 50)); return ended && !fs.existsSync(mark); };
  };
  doc = loaded();
  doc.getText('content').insert(0, 'T ');
  let free = pipe();
  collab.writeDocToDisk(name, doc);
  check(await free(), 'a save does not wait for a named pipe');
  eq(disk(), `T ${OLD}`, 'and puts the file back');
  await gone();
  free = pipe();
  console.error = () => {};
  let refused; try { await open(); } catch (e) { refused = e; }
  console.error = err;
  check(await free(), 'nor does opening the file');
  check(/not a regular file/.test(refused?.message), 'it is refused');
  await gone();
  fs.rmSync(file, { force: true });

  // several servers on one volume: a fresh record may be another one's save under way
  await gone();
  set(between[0][1]);
  process.env.REDIS_URL = 'set for this check only';
  collab.finishSaves();
  eq(disk(), OLD, 'with several servers a start leaves a save of the last seconds alone');
  collab.flushBranchDocs(id, 'main');
  eq(disk(), saved, 'the next flush of the branch finishes it');
  set(between[0][1]);
  fs.utimesSync(record, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  collab.finishSaves();
  eq(disk(), saved, 'and a start an older one');
  delete process.env.REDIS_URL;

  // the file deleted in Aldine takes the record with it
  set(between[0][1]);
  collab.evictDoc(id, 'main', 'b.tex');
  check(read(record) === null, 'a deleted file leaves no record');

  // random edits on both sides, in different lines: both, exactly
  let seed = 7;
  const ri = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  for (let i = 0; i < 3000; i++) {
    const lines = Array.from({ length: 12 }, (_, k) => `line ${k} ${'xyz'.repeat(ri(4))}\n`);
    const edit = (odd, w) => lines.map((l, k) => (k % 4 !== odd || ri(3) === 0 ? l : ri(4) === 0 ? '' : ri(2) ? `${w}${k}\n${l}` : l.replace('line', w)));
    const a = edit(0, 'mine'), b = edit(2, 'theirs');
    const base = lines.join(''), mine = a.join(''), theirs = b.join('');
    const both = lines.map((l, k) => (k % 4 === 0 ? a[k] : k % 4 === 2 ? b[k] : l)).join('');
    const got = mergeCutOffSave(base, mine, theirs);
    if (mine.length >= base.length && mine !== base) eq(got, both, `merge ${i}`);
    if (mine.length > base.length && theirs !== base) eq(mergeCutOffSave(base, mine, both), null, `merge ${i}: a save that had reached the file`);
  }
  process.stdout.write(`cut-off-save: all assertions passed (${kills.length} kill points, ${between.length} between snapshot and file)\n`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(0);
