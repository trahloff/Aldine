/**
 * Reading Overleaf: the dump, the history's operations and the names.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq, throws } from './assert.mjs';
import { FakeOverleaf, bson, newOid, oid } from './overleaf-fixture.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-overleaf-read-')));
for (const k of ['DATA_DIR', 'META_DIR', 'CACHE_DIR']) process.env[k] = path.join(tmp, k);
const { decode, peek } = await import('../src/overleaf/bson.ts');
const { Dump } = await import('../src/overleaf/dump.ts');
const { applyText, shown } = await import('../src/overleaf/history.ts');
const { Paths } = await import('../src/overleaf/names.ts');
const { tagName } = await import('../src/overleaf/gitwrite.ts');
const { OverleafSource, blobHash } = await import('../src/overleaf/source.ts');

// ---- BSON ----
const id = newOid();
const doc = { _id: id, s: 'Größe', n: 7, big: 1685620800000, half: 1.5, at: new Date(1e12), no: null, yes: true, bin: Buffer.from([1, 2]), list: ['a', { b: 1 }], deep: { x: { y: 'z' } } };
eq(decode(bson(doc)), { ...doc, _id: id.hex, at: new Date(1e12), bin: Buffer.from([1, 2]) }, 'every kind of value Overleaf stores');
eq(peek(bson(doc), ['n']), { n: 7 }, 'peek reads the fields asked for');
check(!('s' in decode(bson({ a: { s: 'secret' }, s: 'secret' }), new Set(['s'])).a), 'a dropped field is not read, at any depth');
eq(Object.keys(decode(bson({ ['__proto__x']: 1 }))), ['__proto__x'], 'names are only names');
{
  const evil = decode(bson(JSON.parse('{"__proto__":{"evil":true},"toString":"x","valueOf":1}')));
  eq([evil.evil, 'evil' in evil, evil.__proto__.evil, evil.hasOwnProperty], [undefined, false, true, undefined], '__proto__ is a field, not a prototype');
  eq([String(evil), [evil].join(), Number(evil)], ['', '', 0], 'a document in place of a word is no word, and no error');
}
for (const [what, b] of [
  ['a length past the end', (() => { const x = bson({ s: 'abc' }); x.writeInt32LE(9999, 7); return x; })()],
  ['a negative length', (() => { const x = bson({ s: 'abc' }); x.writeInt32LE(-5, 7); return x; })()],
  ['a wrong size', Buffer.concat([bson({ a: 1 }), Buffer.from([0])])],
  ['an unknown type', (() => { const x = bson({ a: 1 }); x[4] = 0x44; return x; })()],
]) await throws(() => decode(b), 'damaged', what);
let nested = {};
for (let i = 0; i < 400; i++) nested = { a: nested };
await throws(() => decode(bson(nested)), 'nested too deeply', 'endless nesting');

// ---- dumps ----
const o = new FakeOverleaf(path.join(tmp, 'o'));
const ada = o.user('Ada@Example.org', 'Ada', 'Lovelace');
o.user('ben@example.org', 'Ben', 'Bitdiddle');
const p = o.project(ada, 'Paper', { docs: { 'main.tex': 'a\nb' } });
const work = path.join(tmp, 'work');
for (const [how, file] of [['archive', o.dump()], ['archive, gzip', o.dump('z.gz', { gzip: true })], ['folder', o.dumpFolder()]]) {
  const d = await Dump.open(file, work);
  eq([d.counts.get('users'), d.counts.get('projects'), d.keys('projects')], [2, 1, [p.id]], `${how}: counts and keys`);
  eq(d.find('docs', p.id)[0].lines, ['a', 'b'], `${how}: a document is found by its project`);
  const s = new OverleafSource(d, null);
  eq(s.users.get(ada).email, 'ada@example.org', `${how}: addresses are lower case`);
  check(!JSON.stringify([...s.users.values()]).includes('$2a$'), `${how}: password hashes are not read`);
  d.close();
}
await throws(() => Dump.open(o.dump('cut', { cut: 40 }), work), 'cut off', 'a dump that was cut off is refused');
const lastBlock = bson({ db: 'sharelatex', collection: Object.keys(o.db).pop(), EOF: true, CRC: 0 }).length + 4;
await throws(() => Dump.open(o.dump('cut', { cut: lastBlock }), work), 'did not end', 'also when it ends between two blocks');
fs.writeFileSync(path.join(tmp, 'text'), 'not a dump at all');
await throws(() => Dump.open(path.join(tmp, 'text'), work), 'mongodump --archive', 'another file is refused with the command to use');
fs.mkdirSync(path.join(tmp, 'empty'));
await throws(() => Dump.open(path.join(tmp, 'empty'), work), 'users.bson', 'an empty folder');

// ---- text operations ----
const T = (type, userId = 'u', ts = '2023-01-01T00:00:00.000Z') => ({ type, userId, ts });
const steps = (text, ...ops) => ops.reduce((s, op) => applyText(s.text, s.ranges, op), { text, ranges: [] });
eq(applyText('hello world', [], [6, -5, 'there']).text, 'hello there', 'keep, take out, put in');
let r = steps('one two three', [4, { r: 4, tracking: T('delete') }, 5]);
eq([r.text, shown(r.text, r.ranges)], ['one two three', 'one three'], 'a tracked deletion stays in the history and is not shown');
r = steps('one two three', [4, { r: 4, tracking: T('delete') }, 5], [8, 'and ', 5]);
eq(shown(r.text, r.ranges), 'one and three', 'typing after it');
r = steps('one two three', [4, { r: 4, tracking: T('delete') }, 5], [4, { r: 4, tracking: { type: 'none' } }, 5]);
eq(shown(r.text, r.ranges), 'one two three', 'refused: the text is back');
r = steps('one two three', [4, { r: 4, tracking: T('delete') }, 5], [4, -4, 5]);
eq([r.text, r.ranges.length], ['one three', 0], 'accepted: the text and its mark are gone');
r = steps('ab', [1, { i: 'XY', tracking: T('insert') }, 1], [2, 'z', 2]);
eq([r.text, r.ranges.map((x) => [x.from, x.to, x.type])], ['aXzYb', [[1, 2, 'insert'], [3, 4, 'insert']]], 'text typed inside a tracked insertion is not part of it');
await throws(() => applyText('abc', [], [2]), 'does not fit', 'an operation for another text');
await throws(() => applyText('abc', [], [-9]), 'does not fit', 'more taken out than there is');

// ---- names ----
const names = new Paths();
eq(names.current(['main.tex', '../../etc/passwd', '.git/config', 'a/-shell-escape.tex', 'x\ny.tex', 'C:evil.tex', 'dup.tex', 'dup.tex', 'dir', 'dir/a.tex', '.aldine-out/x']),
  ['main.tex', '__/__/etc/passwd', '_.git/config', 'a/_-shell-escape.tex', 'x_y.tex', '_C:evil.tex', 'dup.tex', 'dup (2).tex', 'dir (2)', 'dir/a.tex', '_.aldine-out/x'], 'names that mean something else are changed, and no two are alike');
eq(names.past('../../etc/passwd'), '__/__/etc/passwd', 'an older version gets the same path');
const long = new Paths().current([`${'ä'.repeat(300)}.tex`, `${'folder/'.repeat(200)}x.tex`]);
check(long.every((x) => Buffer.byteLength(x) <= 900 && x.split('/').every((seg) => Buffer.byteLength(seg) <= 255) && x.endsWith('.tex')), 'long names are cut to what a disk takes');
const taken = new Set();
eq(['Submitted to Journal', 'submitted to journal', '--force', 'v1.0', '../..', 'a@{b}', '', 'x.lock'].map((t) => tagName(t, taken)), ['Submitted-to-Journal', 'submitted-to-journal-2', 'force', 'v1.0', 'version', 'a-at-b', 'version-2', 'x-lock'], 'labels become names git accepts');

// ---- one project: what a real Overleaf showed ----
{
  const { People } = await import('../src/overleaf/people.ts');
  const { readProject, writeHistory } = await import('../src/overleaf/project.ts');
  const q = new FakeOverleaf(path.join(tmp, 'q'));
  const [a, b] = [q.user('a@example.org', 'Ann', 'A'), q.user('b@example.org', 'Bob', 'B')];
  const text = 'Thirty new text ago';
  const meta = (user) => ({ user_id: user, ts: new Date('2024-05-24T13:00:00Z') });
  const paper = q.project(a, 'P', { docs: { 'main.tex': { text, ranges: { changes: [
    { id: 'd1', op: { d: 'years', p: 7 }, metadata: meta(a) },
    { id: 'i1', op: { i: 'new text', p: 7 }, metadata: meta(a) },
  ] } } } });
  const none = q.project(a, 'Nothing left');
  const emptied = q.project(a, 'Emptied', { docs: { 'main.tex': { text: '', ranges: { changes: [{ id: 'd1', op: { d: 'All of it', p: 0 }, metadata: meta(a) }] } } } });
  const at = (m) => new Date(Date.UTC(2024, 0, 1, 10, m)).toISOString();
  const ch = (op, user, m) => ({ operations: op ? [op] : [], timestamp: at(m), authors: [], v2Authors: [user] });
  const file = (id, name, t) => ({ pathname: name, file: { hash: q.blob(id, t) } });
  q.chunk(paper.id, 0, {}, [
    ch(file(paper.id, 'main.tex', text), a, 0), ch(null, b, 10), ch({ pathname: 'main.tex', textOperation: [text.length, '!'] }, a, 20),
    ch(file(paper.id, 'draft.tex', 'x'), b, 40), ch({ pathname: 'draft.tex', newPathname: '' }, b, 41), ch({ pathname: 'main.tex', textOperation: [text.length, -1] }, a, 60),
  ]);
  q.label(paper.id, 'With the draft gone', 5, b, at(42));
  q.chunk(none.id, 0, {}, [ch(file(none.id, 'main.tex', 'x'), b, 0), ch({ pathname: 'main.tex', newPathname: '' }, b, 1)]);
  const d = await Dump.open(q.dump(), work);
  const src = new OverleafSource(d, path.join(tmp, 'q', 'data'));
  const people = new People([...src.users.values()], []);
  const written = async (pid) => {
    const log = [];
    const project = readProject(src, pid, people);
    let last = '';
    const sink = { commits: 0, tag: async (name) => { log.push(`tag ${name}`); }, commit: async (c, always) => {
      const now = JSON.stringify([...c.tree].map(([f, x]) => [f, x.hash]).sort());
      if (now === (last || '[]') && !always) return false;
      last = now;
      sink.commits++;
      log.push([c.author.name, /Overleaf-versions: (.*)/.exec(c.message)?.[1] ?? c.message.trim(), ...[...c.message.matchAll(/Co-authored-by: (.*) </g)].map((m) => m[1])].join(' | '));
      return true;
    } };
    await writeHistory(src, project, people, sink, { after: -1, labels: project.labels, takenTags: new Set(), continues: false });
    return { log, review: await project.review('main') };
  };
  eq([null, 'anonymous-user', 'f'.repeat(24)].map((id) => people.person(id).name), ['Anonymous', 'Anonymous', 'Former Overleaf user'], 'who had no account, and who has none any more');
  const w = await written(paper.id);
  eq(w.log, ['Ann A | 1-1', 'Ann A | 2-3 | Bob B', 'Bob B | 4-5', 'tag With-the-draft-gone', 'Ann A | 6-6'], 'versions that changed no file keep their author, and a label its own version');
  eq((await written(none.id)).log, ['Bob B | 1-2'], 'a file added and deleted again is still in the history');
  eq([w.review.threads.map((c) => [c.anchor.quote, c.suggestion]), w.review.counts.insertions, w.review.counts.deletions], [[['new text', 'years']], 1, 1], 'a deletion right before an insertion is used once');
  eq(w.review.threads.map((c) => c.tracked), [{ kind: 'replace' }], 'and marked as a change that is in the text');
  const bare = await readProject(src, emptied.id, people).review('main');
  eq([bare.threads.map((c) => [c.anchor.from, c.anchor.to, c.anchor.quote, c.suggestion, c.tracked.kind]), bare.kept.length], [[[0, 0, '', 'All of it', 'delete']], 0], 'a deletion in an emptied file stands on the empty file');
  d.close();
}

// ---- damage in Overleaf, in words an administrator can use ----
{
  const { People } = await import('../src/overleaf/people.ts');
  const { readProject } = await import('../src/overleaf/project.ts');
  const { build } = await import('../src/overleaf/move.ts');
  const dir = path.join(tmp, 'bad');
  const q = new FakeOverleaf(dir);
  const [a, gone] = [q.user('a@example.org', 'Ann', 'A'), q.user('s@example.org', 'Sue', 'S', { suspended: true })];
  const at = (m) => new Date(Date.UTC(2024, 0, 1, 10, m)).toISOString();
  const add = (id, name, t, m) => ({ operations: [{ pathname: name, file: { hash: q.blob(id, t) } }], timestamp: at(m), authors: [], v2Authors: [a] });
  const lose = (text) => { const blobs = path.join(dir, 'data/history/overleaf-project-blobs'); const h = blobHash(Buffer.from(text)); fs.rmSync(path.join(blobs, fs.readdirSync(blobs, { recursive: true }).find((f) => f.endsWith(h.slice(2))))); };
  const odd = q.project(gone, ' ', { docs: { 'main.tex': 'now', '-x.tex': 'dash' }, files: { 'a.png': Buffer.from('one'), 'pic.png': Buffer.from('gone') } });
  const top = odd.project.rootFolder[0];
  top.docs.push(null);
  top.folders.push(null);
  top.fileRefs.push({ ...top.fileRefs[0] }, { ...top.fileRefs[0] });
  q.chunk(odd.id, 0, {}, [add(odd.id, 'main.tex', 'before', 0), add(odd.id, 'pic.png', 'gone', 20), add(odd.id, 'main.tex', 'now', 40)]);
  lose('gone');
  lose('before');
  const cut = q.project(a, 'Cut off');
  const file = q.chunk(cut.id, 0, {}, [add(cut.id, 'a.tex', 'x', 0)]);
  fs.writeFileSync(file, fs.readFileSync(file).subarray(0, 40));
  const away = q.project(gone, 'No part', { more: { collaberator_refs: [oid(a)] } });
  fs.rmSync(q.chunk(away.id, 0, {}, [add(away.id, 'a.tex', 'x', 0)]));
  const d = await Dump.open(q.dump(), work);
  const src = new OverleafSource(d, path.join(dir, 'data'));
  const people = new People([...src.users.values()], []);
  const told = async (id) => { const p = readProject(src, id, people); await build(src, path.join(tmp, id), p, people); return p; };
  const p = await told(odd.id);
  eq([p.name, [...p.files.keys()].sort()], ['Untitled project', ['_-x.tex', 'a (2).png', 'a (3).png', 'a.png', 'main.tex', 'pic.png']], 'an entry that is nothing is no file');
  eq(p.notes.map((n) => n.text), [
    '“-x.tex” is called “_-x.tex” here: Aldine does not accept the name it has in Overleaf.',
    '“a.png” is called “a (2).png” here: another file or folder in the same place has that name.',
    '“a.png” is called “a (3).png” here: another file or folder in the same place has that name.',
    '2 empty entries in Overleaf\'s list of files were left out. There is no file behind them.',
    'The account of the owner, Sue S, is disabled here. Nobody can open the project until an administrator enables the account.',
    'The project had no name in Overleaf. It is called “Untitled project” here.',
    'An older version of “main.tex” could not be read: it is missing from Overleaf\'s data folder. The history here is without it.',
    '“pic.png” could not be read: it is missing from Overleaf\'s data folder. It is not in the history here either.',
    'Overleaf\'s history does not end in the current files. One more version, by “Overleaf”, holds them.',
  ], 'what is said about each');
  check((await told(cut.id)).notes.some((n) => n.text === 'Version 1 of the history cannot be read: their file in Overleaf\'s data folder is damaged or cut off.'), 'a history file that was cut off');
  const notes = (await told(away.id)).notes.map((n) => n.text);
  check(notes.includes('Version 1 of the history cannot be read: their file is missing from Overleaf\'s data folder.') && notes.some((n) => n.endsWith('The people the project is shared with can open it.')), `a history file that is gone: ${notes}`);
  d.close();
}

// ---- positions in a text with other line ends, and what is worked out for many changes at once ----
{
  const { lines, review } = await import('../src/overleaf/review.ts');
  let seed = 7;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  for (let run = 0; run < 300; run++) {
    const raw = Array.from({ length: rnd(12) }, () => ['a', '\r', '\n', '\r\n', 'bc'][rnd(5)]).join('');
    const { text, at } = lines(raw);
    const lf = (s) => s.replace(/\r\n?/g, '\n');
    eq([text, ...Array.from({ length: raw.length + 1 }, (_, p) => at(p))], [lf(raw), ...Array.from({ length: raw.length + 1 }, (_, p) => lf(raw.slice(0, p)).length)], `positions in ${JSON.stringify(raw)}`);
  }
  const text = 'one two three four five six seven';
  const change = (id, op, user) => ({ id, op, metadata: { user_id: user, ts: new Date(1e12) } });
  const r = await review('s', 'p', 'main', [{ path: 'a.tex', doc: { id: 'd', lines: [text], deleted: false, name: 'a.tex', ranges: { changes: [
    change('1', { i: 'two', p: 4 }, 'u'), change('2', { i: ' three', p: 7 }, 'v'), change('3', { d: 'zwei', p: 7 }, 'u'),
    change('4', { d: 'vier', p: 14 }, 'w'), change('5', { i: 'four', p: 14 }, 'u'), change('6', { d: 'x ', p: 8 }, 'w'),
  ] } } }], [], (id) => ({ name: id }));
  eq(r.threads.map((c) => [c.author, c.tracked.kind, c.anchor.quote, c.suggestion]).sort(), [
    ['u', 'insert', 'four', ''], ['u', 'replace', 'two', 'zwei'], ['v', 'insert', ' three', ''], ['w', 'delete', 'two ', 'two x '], ['w', 'delete', 'three ', 'three vier'],
  ].sort(), 'only the same person\'s deletion beside an insertion is one replacement with it');
  const word = { id: 'w', resolved: null, threadId: 'w', messages: [{ userId: 'u', content: 'c', at: new Date(1e12).toISOString() }] };
  const twice = [{ path: 'a.tex', doc: { id: 'd', lines: ['same', 'same'], deleted: false, name: 'a.tex', ranges: { comments: [{ id: 'w', op: { c: 'same', p: 5, t: 'w' } }] } } }];
  const anchor = async (ms) => (await review('s', 'p', 'main', twice, [word], (id) => ({ name: id }), true, ms)).threads[0].anchor;
  const [full, plain] = [await anchor(1000), await anchor(0)];
  eq([plain.from, plain.quote, plain.twin, full.twin === 1], [5, 'same', 1, false], 'with no time left, a place is written down without a look at the others like it');
  const rooms = Array.from({ length: 2002 }, (_, n) => ({ threadId: `t${n}`, resolved: [1, 5, 9].includes(n), messages: [{ userId: 'u', content: `c${n}`, at: new Date(1e12 + n).toISOString() }] }));
  const many = await review('s', 'p', 'main', [{ path: 'a.tex', doc: { id: 'd', lines: ['word'], deleted: false, name: 'a.tex', ranges: { comments: rooms.map((x) => ({ id: x.threadId, op: { c: 'word', p: 0, t: x.threadId } })) } } }], rooms, (id) => ({ name: id }));
  eq([many.threads.length, many.threads.filter((c) => c.resolved).length, many.kept.filter((k) => k.what === 'A comment thread').map((k) => k.text)], [2000, 1, ['c5', 'c9']], 'more threads than a project holds: the resolved ones are kept aside');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('overleaf-reader: ok');
