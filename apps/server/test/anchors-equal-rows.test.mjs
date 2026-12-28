/**
 * Equal rows of a table, and a pull that takes one of them away. The history
 * a pull leaves names a row, but not the one that is left: nobody can say
 * which of them went, whatever stands below. A place named here is certain,
 * so Accept would write into a row nobody commented on.
 */
import * as Y from 'yjs';
import { check, eq } from './assert.mjs';
import { charIds, locate, makeAnchor } from '../src/anchors.ts';
import { diffSpans } from '../src/textdiff.ts';

const table = (rows) => `Above the table.\n\\begin{tabular}{cc}\n${rows.map((r) => `${r} \\\\\n`).join('')}\\end{tabular}\nBelow the table.\n`;
/** Where the comment on row `own` is once a pull made `next` of `rows`: the row, counted from 0, or 'none'. */
function pulled(rows, own, next) {
  const text = table(rows), then = table(next);
  const start = (n) => table([]).indexOf('\\end') + rows.slice(0, n).reduce((k, r) => k + r.length + 4, 0);
  const from = start(own), to = from + rows[own].length;
  const y = new Y.Doc().getText('content');
  y.insert(0, text);
  const a = { ...makeAnchor(text, from, to), ...charIds(y, from, to) };
  for (const s of diffSpans(text, then).reverse()) { if (s.to > s.from) y.delete(s.from, s.to - s.from); if (s.insert) y.insert(s.from, s.insert); }
  eq(y.toString(), then, 'the document holds what was pulled');
  const at = locate(then, a, () => y);
  return 'lost' in at ? 'none' : then.slice(0, at.from).split('\n').length - 3;
}

const [A, B, C] = ['0 & 0', '1 & 2', '7 & 7'];
for (const own of [0, 1, 2]) {
  eq(pulled([A, A, A, C], own, [A, A, C]), 'none', `row ${own + 1} of three equal ones, one gone, another row below`);
  eq(pulled([A, A, A, B, B, C], own, [A, A, B, B, C]), 'none', `row ${own + 1} of three equal ones, one gone, two equal rows below`);
  eq(pulled([C, B, B, A, A, A], own + 3, [C, B, B, A, A]), 'none', `row ${own + 1} of three equal ones, one gone, two equal rows above`);
  eq(pulled([A, A, A, B, C, B, C, B], own, [A, B, C, B, C, B]), 'none', `row ${own + 1} of three equal ones, two gone, rows below that repeat in turn`);
}
// what a4cba48 is for: a row beside it changed, none gone
eq(pulled([A, A, A, B, C], 1, [A, A, B, B, C]), 1, 'the row below it changed into the one after: still three, and it is the second');
eq(pulled([A, A, A, B, B, C], 1, [A, A, `${A}1`, B, B, C]), 1, 'the row below it changed, two equal rows after it');
const W = 'Wells & 0 & 0';
eq(pulled([W, W, W, C], 1, ['Sum of all', W, W, C]), 'none', 'the row above it is another row altogether: one may have gone and one come');

// Empty lines are equal rows too: the comment is on the line break of one of them, as a tracked change can be.
const LONG = `The next paragraph is one line, ${'and it goes on and on, '.repeat(30)}to its end.`;
for (const below of ['\\section{Next}\nMore text.', LONG]) {
  /** The empty line the comment is on, counted from 1, once a pull made `next` of `rows`. */
  const empty = (rows, own, next) => {
    const above = 'A first line.\nThe text above ends.\n', text = above + rows.join('') + below, then = `A line on top.\n${above}${next.join('')}${below}`;
    const from = above.length + rows.slice(0, own - 1).join('').length;
    const y = new Y.Doc().getText('content');
    y.insert(0, text);
    const a = { ...makeAnchor(text, from, from + 1), ...charIds(y, from, from + 1) };
    for (const s of diffSpans(text, then).reverse()) { if (s.to > s.from) y.delete(s.from, s.to - s.from); if (s.insert) y.insert(s.from, s.insert); }
    const at = locate(then, a, () => y);
    return 'lost' in at ? 'none' : then.slice(15 + above.length, at.from).split('\n').length;
  };
  const what = below === LONG ? ', a long line below' : '';
  for (const own of [1, 2]) {
    eq(empty(['\n', '\n'], own, ['\n']), 'none', `one of two empty lines gone, the comment on number ${own}${what}`);
    eq(empty(['\n', '\n'], own, ['\n', '\n', '\n']), 'none', `one more came, the comment on number ${own}${what}`);
    eq(empty(['\n', '\n'], own, ['\n', '\n']), own, `both there, the comment on number ${own}${what}`);
    // the comparison may take the line written on for a new one, and one of the empty ones for gone
    for (const next of [['new\n', '\n'], ['qq\n', '\n'], ['\n', 'new\n']]) check([own, 'none'].includes(empty(['\n', '\n'], own, next)), `one of them written on, never the other one's: number ${own}${what}`);
  }
  eq(empty(['\n'], 1, ['\n']), 1, `a single one${what}`);
}
{
  // the only empty line, at the end of the file
  const a = makeAnchor('Text.\n\n', 6, 7);
  eq(locate('On top.\nText.\n\nMore.', a), { from: 14, to: 15 }, 'the last line break of a file, text added after it');
}
// What a pull made wider is said to be changed, so that nothing is put in its place.
{
  const text = 'A line above.\n\nbeta gamma  zeta.\n', then = 'A line above.\n\nqqbetaqq gamma  zeta.\n', y = new Y.Doc().getText('content');
  y.insert(0, text);
  const a = { ...makeAnchor(text, 15, 25), ...charIds(y, 15, 25) };
  for (const s of diffSpans(text, then).reverse()) { if (s.to > s.from) y.delete(s.from, s.to - s.from); if (s.insert) y.insert(s.from, s.insert); }
  eq(locate(then, a, () => y), { from: 15, to: 29, changed: true }, 'words written against both ends of its first word');
}

/** The same without the history of the text, which a restored backup or a renamed file lacks: `[[` and `]]` stand around the commented text. */
function lost(marked, then) {
  const from = marked.indexOf('[['), text = marked.replace('[[', '').replace(']]', ''), to = marked.indexOf(']]') - 2;
  const at = locate(then, makeAnchor(text, from, to));
  return 'lost' in at ? 'none' : at.from;
}
const verse = 'La la la.\nOh yes.\nRate value the noise.\nLa la la.\nLa la la.\nLa la la.\n';
eq(lost(verse.replace('la.', '[[la]].'), `A line above.\n${verse}`), 'A line above.\nLa la '.length, 'its neighbours are as good as alike, but what stands around it is there to the letter once');
eq(lost('\\begin{itemize}\n\\item TODO\n\\item TODO\n\\item TODO\n[[\\item TODO\n]]\\end{itemize}\n', '\\begin{itemize}\n\\item TODO\n\\item TODO\n\\item TODO\n\\item TODO\n\\end{itemize}\n\\end{itemize}\nA line below.\n'), 'none', 'to the letter in one place, and another fits as well: neither');
eq(lost('\\begin{itemize}\n\\item One of these.\n\\item TODO\n\\item TODO\n[[\\item TODO\n]]\\end{itemize}\n', '\\begin{itemize}\n\\item One of these.\n\\item One of these.\n\\item TODO\n\\item TODO\n\\end{itemize}\n'), 'none', 'of three equal lines two are left: without the history nobody can say which');
// The break at the end of a line and the one of the empty line below it have the same words around them.
eq(lost('A first line.\nA text.\n[[\n]]More of it.\n', 'A first line. A text.\n\nMore of it.\n'), 'none', 'two places that fit as well as each other, as they did when the comment was made: neither');

// Text that repeats for longer than an anchor keeps of it: what stood around the deleted text stands around the one beside it now.
const pair = 'First row & 1 \\\\\nSecond row & 2 \\\\\n';
const turn = (n) => `Head.\n${pair.repeat(n)}\\hline\nEnd.\n`;
eq(lost(`Head.\n${pair.repeat(19)}[[First row & 1]]${pair.slice(13)}\\hline\nEnd.\n`, turn(19)), 'none', 'the last of two rows in turn, and it went');
eq(lost(`Head.\n[[First row & 1]]${pair.slice(13)}${pair.repeat(19)}\\hline\nEnd.\n`, turn(19)), 'none', 'the first of them');
eq(lost(`A song: ${'na '.repeat(199)}[[na]] batman.\n`, `A song: ${'na '.repeat(199)}batman.\n`), 'none', 'a word said over and over');

// Inside a long commented text, what stands around it can read as if the text had been taken out there. It has not: there it is.
const entry = (n) => `\n@article{ref${n},\n  author = {Lovelace, Ada},\n  title = {Notes on the engine},\n  journal = {Memoirs},\n  volume = {3},\n  year = {1843},\n}\n`;
const bib = Array.from({ length: 12 }, (_, n) => entry(n)).join('');
{
  const from = bib.indexOf(entry(4)), a = makeAnchor(bib, from, from + entry(4).length);
  delete a.alone; // the place is found by how well the text around it fits, and by nothing else
  eq(locate(`A line above.\n${bib}`, a), { from: from + 14, to: from + 14 + entry(4).length }, 'an entry of a list, a line added above');
  eq(locate(`${bib}\nA last line.`, a), { from, to: from + entry(4).length }, 'and one at the end');
}
console.log('anchors-equal-rows: all assertions passed');
