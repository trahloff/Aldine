/** The rule that says where a comment's text is now (src/anchors.ts), case by case; anchors-random.test.mjs has the rates. */
import fs from 'node:fs';
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';
import { CONTEXT, charIds, hashText, locate, locator, makeAnchor } from '../src/anchors.ts';
import { diffSpans } from '../src/textdiff.ts';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
eq(read('../src/anchors.ts') === read('../../web/src/util/anchors.ts'), true, 'the editor and the server hold the same rule: copy src/anchors.ts to apps/web/src/util/anchors.ts');

const doc = (t) => { const y = new Y.Doc().getText('content'); y.insert(0, t); return y; };
const pull = (y, next) => { for (const s of diffSpans(y.toString(), next).reverse()) { if (s.to > s.from) y.delete(s.from, s.to - s.from); if (s.insert) y.insert(s.from, s.insert); } };
/** A comment on the nth occurrence of `quote`. */
const on = (y, quote, nth = 1) => {
  const t = y.toString();
  let from = -1;
  for (let i = 0; i < nth; i++) from = t.indexOf(quote, from + 1);
  return { ...makeAnchor(t, from, from + quote.length), ...charIds(y, from, from + quote.length) };
};
const where = (y, a) => locate(y.toString(), a, () => y);
const lineAt = (y, p) => { const t = y.toString(); return t.slice(t.lastIndexOf('\n', p.from - 1) + 1).split('\n')[0]; };

const TEXT = 'The results are new.\nOther work came first.\nOur results hold.\nMore results follow later.\n';
// the case that was wrong: text above, and another occurrence nearer the old offset
for (const [how, change] of [['typed', (y) => y.insert(0, 'A longer opening line.\n')], ['pulled', (y) => pull(y, `A longer opening line.\n${y.toString()}`)]]) {
  const y = doc(TEXT);
  const a = on(y, 'results', 2);
  change(y);
  eq(lineAt(y, where(y, a)), 'Our results hold.', `text ${how} above: the occurrence commented on`);
}
{
  const y = doc(TEXT);
  const a = on(y, 'results', 2);
  y.delete(TEXT.indexOf('Our'), 'Our results hold.\n'.length);
  eq(where(y, a), { lost: 'gone' }, 'its line deleted: no other occurrence is taken');
  y.insert(TEXT.indexOf('Our'), 'Our results hold.\n');
  eq(lineAt(y, where(y, a)), 'Our results hold.', 'and put back by an undo or a revert: found again');
}
{
  const y = doc(TEXT);
  const a = on(y, 'results', 2);
  y.insert(TEXT.indexOf('Our results') + 7, 'xx');
  eq(where(y, a), { from: a.from, to: a.to + 2, changed: true }, 'typed into: still there, and said to be changed');
}
{
  // words of a commented sentence changed, by typing over them and by an accepted suggestion
  const S = 'The wells in the north are deep.';
  const text = `An opening line.\n${S} Those in the south are not.\nThe end.\n`;
  const typeOver = (y, old, put) => { const i = y.toString().indexOf(old, y.toString().indexOf(' wells') - 4); y.delete(i, old.length); [...put].forEach((c, k) => y.insert(i + k, c)); };
  for (const [what, old, put, want] of [
    ['a word inside replaced', 'north', 'east', 'The wells in the east are deep.'],
    ['a word added', 'are', 'are very', 'The wells in the north are very deep.'],
    ['a word taken out', ' in the north', '', 'The wells are deep.'],
    ['the first word replaced', 'The', 'Most', 'Most wells in the north are deep.'],
    ['the last word replaced', 'deep.', 'shallow and dry.', 'The wells in the north are shallow and dry.'],
    ['the last word taken out', ' deep.', '', 'The wells in the north are'],
  ]) {
    const y = doc(text);
    const a = on(y, S);
    typeOver(y, old, put);
    y.insert(0, 'Above. ');
    const p = where(y, a);
    eq([y.toString().slice(p.from, p.to), p.changed], [want, true], what);
  }
  const both = doc(text);
  const a = on(both, S);
  typeOver(both, 'The', 'Most'); typeOver(both, 'deep.', 'dry.');
  const p = where(both, a);
  eq(both.toString().slice(p.from, p.to), 'Most wells in the north are dry.', 'its first and its last word');
  typeOver(both, 'Most', 'The'); typeOver(both, 'dry.', 'deep.');
  eq(where(both, a), { from: a.from, to: a.to }, 'and changed back: the text itself again');
  both.delete(a.from, S.length);
  both.insert(a.from, 'Nobody has measured any of this.');
  eq(where(both, a), { lost: 'gone' }, 'another sentence typed in its place is not it');
  eq(where(doc(text.replace('north', 'east')), a), { lost: 'gone' }, 'without the history of the text the changed sentence is not guessed at');
}
{
  // what stands between the first and last character is another text
  const y = doc('We find a positive effect.\nNext.\n');
  const a = on(y, 'We find a positive effect.');
  pull(y, 'Wells were drilled in spring 2019 near the river.\nNext.\n');
  eq(where(y, a), { lost: 'gone' }, 'a new sentence pulled over it');
}
for (const sep of [' ', '\n']) for (const [first, second, later] of [
  ['We train model A on the data.', 'We train model B on the data.', 'We train model B on the data.'],
  ['We train model A on the clean data.', 'We train model B on the noisy data.', 'We train model B on all the noisy data.'],
]) {
  // two much alike, the commented one pulled away: the comparison tells it as the first turned into the second
  const y = doc(`Intro.${sep}${first}${sep}${second}${sep}End.\n`);
  const a = on(y, first);
  pull(y, `Intro.${sep}${later}${sep}End.\n`);
  eq(where(y, a), { lost: 'gone' }, `the sentence deleted, one like it left (${later}): not shown on that one`);
}
{
  const y = doc('In the lab teh samples and the wells and the end.\n');
  const a = on(y, 'teh');
  pull(y, 'In the lab the samples and the wells and the end.\n');
  eq(where(y, a), { from: a.from, to: a.to, changed: true }, 'a typo corrected in the one commented word');
}
{
  // edits on both sides of it, as close as they get
  const y = doc(TEXT);
  const a = on(y, 'results', 2);
  y.delete(TEXT.indexOf(' hold'), 5); y.insert(TEXT.indexOf(' hold'), 'stand');
  y.delete(TEXT.indexOf('Our '), 4); y.insert(TEXT.indexOf('Our '), 'All of these');
  eq(lineAt(y, where(y, a)), 'All of theseresultsstand.', 'text retyped right beside it does not lose it');
}
{
  const rows = '\\begin{tabular}{cc}\n1 & 0 \\\\\n0 & 0 \\\\\n0 & 0 \\\\\n0 & 0 \\\\\n2 & 0 \\\\\n\\end{tabular}\n';
  const y = doc(rows);
  const a = on(y, '0 & 0', 2);
  eq(where(y, a), { from: a.from, to: a.to }, 'a repeated row in an unchanged file: the one commented on');
  y.insert(0, 'Text above.\n');
  eq(where(y, a).from, a.from + 12, 'and with text typed above the table');
  pull(y, y.toString().replace('0 & 0 \\\\\n', ''));
  eq(where(y, a), { lost: 'unclear' }, 'one of the repeated rows pulled away: nobody can say which');
}
for (const [what, from, to] of [['with its line break', 6, 12], ['with the one before', 5, 11], ['with both', 5, 12]]) {
  // the line break at an end of the quote is no part of another row
  const y = doc('top\n0 & 0\n0 & 0\n0 & 0\nend\n'.replace('top\n', 'x\nyyy\n'));
  const at = y.toString().indexOf('0 & 0') + 6 + (from - 6);
  const a = { ...makeAnchor(y.toString(), at, at + to - from), ...charIds(y, at, at + to - from) };
  eq([a.quote.trim(), a.repeats], ['0 & 0', [1, 1]], `the middle row ${what}: one like it on either side`);
  pull(y, y.toString().replace('0 & 0\n', ''));
  eq(where(y, a), { lost: 'unclear' }, `the middle row ${what}, one row pulled away: nobody can say which`);
}
{
  // rows that read alike: with words of them changed, and none come or gone, each is the one it was
  const table = 'Above.\n0 & 0 \\\\\n0 & 0 \\\\\n0 & 0 \\\\\nBelow.\n';
  const row = (t, n) => { let p = 0; for (let i = 0; i < n; i++) p = t.indexOf('\n', p) + 1; return p; };
  for (const [what, edit, found] of [
    ['a digit added at the end of its row', (y) => y.insert(row(table, 2) + 5, '1'), true],
    ['a digit added to the row above', (y) => y.insert(row(table, 1) + 5, '1'), true],
    ['a digit added to the row above by a pull', (y) => pull(y, `${table.slice(0, row(table, 1) + 5)}1${table.slice(row(table, 1) + 5)}`), true],
    ['a word typed at the end of the line above them', (y) => y.insert(row(table, 1) - 1, ' More'), true],
    ['one more such row', (y) => pull(y, table.replace('Below', '0 & 0 \\\\\nBelow')), false],
    ['one row changed and one gone', (y) => pull(y, table.replace('0 & 0 \\\\\n0 & 0', '0 & 01')), false],
  ]) {
    const y = doc(table);
    const at = row(table, 2);
    const a = { ...makeAnchor(table, at, at + 5), ...charIds(y, at, at + 5) };
    edit(y);
    const now = where(y, a);
    eq('lost' in now ? now.lost : [y.toString().slice(0, now.from).split('\n').length, now.changed], found ? [3, undefined] : 'unclear', `the middle of three equal rows, ${what}`);
  }
}
{
  // offsets and the file's true hash beside a quote that is not there
  const t = 'A typo teh here.\nWe find a positive effect.\n';
  const f = t.indexOf('positive');
  eq(locate(t, { from: f, to: f + 3, quote: 'teh', before: 'We find a ', after: 'itive effect.', textHash: hashText(t) }), { lost: 'gone' }, 'a place that does not read as the quote is never the place');
}
{
  // a pulled paragraph that starts with the commented word
  const y = doc('Intro.\nThe method works.\n');
  const a = on(y, 'The method'), word = on(y, 'The');
  pull(y, 'Intro.\nThe data are old.\nThe method works.\n');
  eq(lineAt(y, where(y, a)), 'The method works.', 'the comment stays with its sentence');
  eq(where(y, word), { lost: 'unclear' }, 'one on the shared word alone is not guessed at');
}
{
  // no history (a lost snapshot): the text around it decides
  const long = `${TEXT}\nA later part of the paper names results only once, in passing.\n`;
  const y = doc(long);
  const a = on(y, 'results', 2);
  const other = doc(`New first line.\n${long.replace('Other work', 'Older work')}`);
  eq(lineAt(other, where(other, a)), 'Our results hold.', 'found by its surroundings');
  eq(where(doc(`${TEXT}\n${TEXT}`), on(doc(TEXT), 'results', 2)), { lost: 'unclear' }, 'two places that fit alike: neither');
  check('lost' in where(doc('Unrelated text. Some results of another kind.\n'), on(doc(TEXT), 'results', 2)), 'the same word in unrelated text is another place');
}
{
  // passages that read alike, on one of them a comment, and the history lost
  const entry = (n) => `\n@article{ref${n},\n  author = {Lovelace, Ada},\n  title = {Notes on the engine},\n  journal = {Memoirs},\n  volume = {3},\n  year = {1843},\n}\n`;
  const bib = Array.from({ length: 12 }, (_, n) => entry(n)).join('');
  const cell = 'Year & 1 & 0 & 0 & 7 \\\\\n';
  const [twins, last] = [`${TEXT}% The first line was written so\n% The first line was written so`, '\n% Whatever else is at the end.'];
  const rows = `\\begin{tabular}{ccccc}\n${'Head & a & b & c & d \\\\\n'.repeat(3)}${cell}\\end{tabular}\n`;
  for (const [what, t, quote, from] of [
    ['a list entry', bib, entry(4), bib.indexOf(entry(4))],
    ['its first line, with the break before it', bib, '\n@article{ref4,', bib.indexOf('\n@article{ref4,')],
    ['one of two equal digits', rows, '0', rows.indexOf(cell) + cell.indexOf('0')],
    ['the other', rows, '0', rows.indexOf(cell) + cell.lastIndexOf('0')],
    ['the line below two equal ones, at the end of the file', twins + last, last, twins.length],
  ]) {
    const a = makeAnchor(t, from, from + quote.length);
    check(a.twin < 1, `${what}: no other place is as good as its own (${a.twin})`);
    for (const [how, next, by] of [['above', `A line above.\n${t}`, 14], ['at the end', `${t}\nA last line.`, 0]]) {
      eq(locate(next, a), { from: from + by, to: from + by + quote.length }, `${what}, a line ${how}: in its place`);
    }
    eq('lost' in locate(t.slice(0, from) + t.slice(from + quote.length), a), true, `${what}, deleted: not on one that reads like it`);
    const copied = `${t}\nIn between.\n${t}`;
    eq('lost' in locate(copied, a), true, `${what}, and all of it copied: neither`);
  }
}
// comments from before 1.29: offsets and quote only
const bare = (from, quote) => ({ from, to: from + quote.length, quote });
eq(locate(TEXT, bare(21, 'Other')), { from: 21, to: 26 }, 'one occurrence, where it was: that one');
eq(locate(`xx ${TEXT}`, bare(21, 'Other')), { from: 24, to: 29, guess: true }, 'one occurrence, elsewhere: shown, but not certain');
eq(locate(TEXT, bare(4, 'results')), { lost: 'unclear' }, 'several: the offset does not say which, even when one stands on it');
eq(locate(TEXT, bare(4, 'gone')), { lost: 'gone' }, 'none');
eq(locate(TEXT, { from: 0, to: 9000, quote: 'Other work' }), { from: 21, to: 31, partial: true, guess: true }, 'a cut quote: only its start is known');
eq(locate(TEXT, { from: 0, to: 0, quote: '' }), { lost: 'gone' }, 'no quote stored');
{
  // a long passage: its start and a hash of the whole
  const passage = Array.from({ length: 300 }, (_, i) => `Sentence ${i} of it.`).join(' ');
  const y = doc(`${TEXT}${passage}\n`);
  const full = on(y, passage);
  const a = { ...full, quote: passage.slice(0, 2000), quoteHash: hashText(passage) };
  y.insert(0, 'Above. ');
  eq(where(y, a), { from: TEXT.length + 7, to: TEXT.length + 7 + passage.length }, 'found whole');
  y.insert(TEXT.length + 7 + 5000, 'x');
  eq(where(y, a), { from: TEXT.length + 7, to: TEXT.length + 8 + passage.length, changed: true }, 'changed past the stored start: changed');
}
check(on(doc('word '.repeat(5000)), 'word', 2500).before.length === CONTEXT, 'the stored context is bounded');
{
  // a common word in a long file, many comments on it: placing them all stays quick
  const y = doc(Array.from({ length: 12000 }, (_, i) => `Line ${i} says that the value of the run is ${(i * 7919) % 1000}.`).join('\n'));
  const all = Array.from({ length: 50 }, (_, i) => on(y, 'the', 100 + i * 200));
  y.insert(0, 'x');
  const t0 = process.cpuUsage().user;
  const p = all.map((a) => where(y, a));
  const ms = (process.cpuUsage().user - t0) / 1000;
  eq(p.map((x) => x.from), all.map((a) => a.from + 1), 'all right');
  check(ms < 1500, `50 comments in a 600 KB file placed in ${Math.round(ms)} ms`);
}
{
  // 500 comments on common words, in 5,000 lines, after what review does to them
  const words = 'the model loss of data results method table and figure in is baseline error'.split(' ');
  const y0 = Array.from({ length: 5000 }, (_, i) => `${Array.from({ length: 11 }, (_, k) => words[(i * 31 + k * k * 7 + (i >> 3)) % words.length]).join(' ')} ${i}.`).join('\n');
  const at = [...y0.matchAll(/\b(results|method|data|the)\b/g)].filter((_, i, all) => i % Math.floor(all.length / 500) === 0).slice(0, 500);
  for (const [what, put] of [['accepted', 'REPLACED'], ['open, their text deleted', '']]) {
    const y = doc(y0);
    const l = locator(y0, () => y);
    const all = at.map((m) => ({ ...l.anchor(m.index, m.index + m[0].length), ...charIds(y, m.index, m.index + m[0].length) }));
    for (const a of [...all].reverse()) { y.delete(a.from, a.to - a.from); if (put) y.insert(a.from, put); }
    y.insert(3, 'q');
    const t0 = process.cpuUsage().user;
    const now = locator(y.toString(), () => y);
    const lost = all.filter((a) => 'lost' in now.place(a)).length;
    const ms = (process.cpuUsage().user - t0) / 1000;
    check(lost === 500, `${what}: none of them has a place (got ${lost})`);
    // Searching the file for each of them took 5,000 ms; a busy CI runner has needed 151 ms without it.
    check(ms < 1000, `${what}: all 500 answered after a letter typed in ${Math.round(ms)} ms (about 5 on an idle machine)`);
  }
}
console.log('anchors: all assertions passed');
