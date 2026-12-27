/**
 * Reading Overleaf: the dump, the history's operations and the names.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq, throws } from './assert.mjs';
import { FakeOverleaf, bson, newOid } from './overleaf-fixture.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-overleaf-read-')));
for (const k of ['DATA_DIR', 'META_DIR', 'CACHE_DIR']) process.env[k] = path.join(tmp, k);
const { decode, peek } = await import('../src/overleaf/bson.ts');
const { Dump } = await import('../src/overleaf/dump.ts');
const { applyText, shown } = await import('../src/overleaf/history.ts');
const { Paths } = await import('../src/overleaf/names.ts');
const { tagName } = await import('../src/overleaf/gitwrite.ts');
const { OverleafSource } = await import('../src/overleaf/source.ts');

// ---- BSON ----
const id = newOid();
const doc = { _id: id, s: 'Größe', n: 7, big: 1685620800000, half: 1.5, at: new Date(1e12), no: null, yes: true, bin: Buffer.from([1, 2]), list: ['a', { b: 1 }], deep: { x: { y: 'z' } } };
eq(decode(bson(doc)), { ...doc, _id: id.hex, at: new Date(1e12), bin: Buffer.from([1, 2]) }, 'every kind of value Overleaf stores');
eq(peek(bson(doc), ['n']), { n: 7 }, 'peek reads the fields asked for');
check(!('s' in decode(bson({ a: { s: 'secret' }, s: 'secret' }), new Set(['s'])).a), 'a dropped field is not read, at any depth');
eq(Object.keys(decode(bson({ ['__proto__x']: 1 }))), ['__proto__x'], 'names are only names');
check(Object.getPrototypeOf(decode(bson(JSON.parse('{"__proto__":{"evil":true}}')))) === null, '__proto__ is a field, not a prototype');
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
    return { log, review: project.review('main') };
  };
  const w = await written(paper.id);
  eq(w.log, ['Ann A | 1-1', 'Ann A | 2-3 | Bob B', 'Bob B | 4-5', 'tag With-the-draft-gone', 'Ann A | 6-6'], 'versions that changed no file keep their author, and a label its own version');
  eq((await written(none.id)).log, ['Bob B | 1-2'], 'a file added and deleted again is still in the history');
  eq([w.review.threads.map((c) => [c.anchor.quote, c.suggestion]), w.review.counts.insertions, w.review.counts.deletions], [[['new text', 'years']], 1, 1], 'a deletion right before an insertion is used once');
  eq(w.review.threads.map((c) => c.tracked), [{ kind: 'replace' }], 'and marked as a change that is in the text');
  const bare = readProject(src, emptied.id, people).review('main');
  eq([bare.threads.map((c) => [c.anchor.from, c.anchor.to, c.anchor.quote, c.suggestion, c.tracked.kind]), bare.kept.length], [[[0, 0, '', 'All of it', 'delete']], 0], 'a deletion in an emptied file stands on the empty file');
  d.close();
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('overleaf-reader: ok');
