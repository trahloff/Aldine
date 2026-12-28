/**
 * Equal rows of a table, and a pull that takes one of them away. The history
 * a pull leaves names a row, but not the one that is left: nobody can say
 * which of them went, whatever stands below. A place named here is certain,
 * so Accept would write into a row nobody commented on.
 */
import * as Y from 'yjs';
import { eq } from './assert.mjs';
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
console.log('anchors-equal-rows: all assertions passed');
