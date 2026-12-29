/** The TeX in the title of a formula's tag: all of it, or none. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Source } = require('../../compiler/access/source.js');
const { Typed } = require('../../compiler/access/titles.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'titles-'));
const lines = [
  '\\newcommand{\\flour}{\\mathcal{F}}\\newcommand{\\be}{\\begin{equation}}\\newcommand{\\ee}{\\end{equation}}\\newcommand{\\mill}{\\ensuremath{M_1}}',
  'The mean $\\widebar{v}$ and $v - 1$ of \\(\\flour\\).',
  '\\begin{align*}',
  ' a &= b % the baker',
  '\\end{align*}',
  '\\be x = y \\ee',
  '\\caption{Of $x_1$, the year $5$ and $\\beta_2$.}',
  '\\caption{Either $\\alpha$ or $\\beta$.}',
  'So \\mill{} turns.',
];
fs.writeFileSync(path.join(dir, 'main.tex'), lines.join('\n'));
const source = new Source(dir, 'main.tex', ['', 'main.tex']);
const mi = (...letters) => ({ type: 'mrow', kids: letters.map((text) => ({ type: 'mi', text })) });
/** A formula TeX tells of from the character `a` of line `n` to the end of `b` behind it. */
const at = (n, a, m, b, tree) => ({ tree, typed: { from: { file: 1, line: n, column: a }, to: { file: 1, line: m, column: b }, at: 0 } });
const after = (n, text) => lines[n - 1].indexOf(text) + text.length;
const told = (...formulas) => { formulas.forEach((x, i) => { x.typed.at = i; }); new Typed(source).tell(formulas); return formulas.map((x) => x.source || ''); };

try {
  // TeX has read the command behind the dollar when it tells of the begin
  assert.deepEqual(told(at(2, after(2, '$\\widebar'), 2, after(2, '$\\widebar{v}$'), mi('v'))), ['\\widebar{v}']);
  assert.deepEqual(told(at(2, after(2, 'and $v'), 2, after(2, '- 1$'), mi('v', '−', '1'))), ['v - 1']);
  assert.deepEqual(told(at(2, after(2, '\\(\\flour'), 2, after(2, '\\flour\\)'), mi('ℱ'))), ['\\flour']);
  assert.deepEqual(told(at(3, after(3, '\\begin{align*}'), 5, after(5, '\\end{align*}'), mi('a', '=', 'b'))), ['a &= b']);
  assert.deepEqual(told(at(6, after(6, '\\be'), 6, after(6, '\\ee'), mi('x', '=', 'y'))), ['x = y']);
  // a place that cannot be right: no piece of another formula
  assert.deepEqual(told(at(2, after(2, 'and $v'), 2, after(2, '- 1$'), mi('q', 'r'))), ['']);
  assert.deepEqual(told(at(2, after(2, 'and '), 2, after(2, 'and '), mi('v'))), ['']);
  // in an argument all formulas are told of where it ends; the year is a number and no formula
  const end = (n) => lines[n - 1].length;
  assert.deepEqual(told(at(7, end(7), 7, end(7), mi('x', '1')), at(7, end(7), 7, end(7), mi('β', '2'))), ['x_1', '\\beta_2']);
  // Greek letters look alike here: with one of two gone, nobody can say which is left
  assert.deepEqual(told(at(8, end(8), 8, end(8), mi('α')), at(8, end(8), 8, end(8), mi('β'))), ['\\alpha', '\\beta']);
  assert.deepEqual(told(at(8, end(8), 8, end(8), mi('β'))), ['']);
  // a command of the author's own
  assert.deepEqual(told(at(9, after(9, '\\mill'), 9, after(9, '\\mill'), mi('M', '1'))), ['M_1']);
  // XeLaTeX and LuaLaTeX tell the line alone
  assert.deepEqual(told(at(2, 0, 2, 0, mi('v')), at(2, 0, 2, 0, mi('v', '−', '1')), at(2, 0, 2, 0, mi('ℱ'))), ['\\widebar{v}', 'v - 1', '\\flour']);

  // papers are untrusted: a text made to be slow
  for (const bad of ['\\(', '\\ensuremath{', '$', '{', '\\begin{align}', '\\be ', '\\hspace{', '\\end{x}']) {
    fs.writeFileSync(path.join(dir, 'bad.tex'), `\\caption{${bad.repeat(200000 / bad.length)}}`);
    const slow = new Source(dir, 'bad.tex', ['', 'bad.tex']);
    const column = fs.statSync(path.join(dir, 'bad.tex')).size;
    const begin = Date.now();
    new Typed(slow).tell(Array.from({ length: 50 }, (_, i) => ({ tree: mi('v'), typed: { from: { file: 1, line: 1, column: column - i }, to: { file: 1, line: 1, column: column - (i % 2) * i }, at: i } })));
    assert.ok(Date.now() - begin < 5000, `${bad} takes ${Date.now() - begin} ms`);
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('compiler-accessible-titles: ok');
