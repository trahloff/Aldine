/**
 * Typeset changes since a version (changes.ts): each version's main document
 * is flattened from that version's own files before latexdiff sees it, so
 * nothing outside the project is ever read.
 */
import { eq } from './assert.mjs';
import { flatten, markedName } from '../src/changes.ts';

const v = (o) => Object.fromEntries(Object.entries(o).map(([k, s]) => [k, Buffer.from(s)]));

eq(flatten(v({ 'main.tex': 'A\n\\input{sec/a}\nZ', 'sec/a.tex': 'inside' }), 'main.tex'), 'A\ninside\nZ', '\\input gets the file, .tex added');
eq(flatten(v({ 'main.tex': '\\include{ch}', 'ch.tex': 'C' }), 'main.tex'), '\\clearpage\nC\n\\clearpage ', '\\include gets page breaks around it');
eq(flatten(v({ 'paper/main.tex': '\\input{sec/a}', 'paper/sec/a.tex': '\\input{sec/b}', 'paper/sec/b.tex': 'B' }), 'paper/main.tex'), 'B', 'names resolve against the main file\'s folder, also inside included files');
eq(flatten(v({ 'main.tex': '\\input{../../../other/main}\n\\input{/etc/passwd}' }), 'main.tex'), '\\input{../../../other/main}\n\\input{/etc/passwd}', 'a path out of the project stays as written');
eq(flatten(v({ 'main.tex': '\\input{missing}' }), 'main.tex'), '\\input{missing}', 'a file the version lacks stays as written');
eq(flatten(v({ 'main.tex': 'x % \\input{a}\n50\\% \\input{a}', 'a.tex': 'A' }), 'main.tex'), 'x % \\input{a}\n50\\% A', 'a commented-out \\input stays; an escaped % is no comment');
eq(flatten(v({ 'main.tex': '\\input{a}', 'a.tex': 'a\\input{a}' }), 'main.tex'), 'a\\input{a}', 'a file that includes itself stops');
eq(flatten(v({ 'main.tex': '\\includegraphics{a}\\inputminted{x}{a}', 'a.tex': 'A' }), 'main.tex'), '\\includegraphics{a}\\inputminted{x}{a}', 'longer commands are not \\input');

eq(markedName('main', () => false), 'main-changes.tex', 'the marked-up file');
eq(markedName('main', (n) => n === 'main-changes.tex'), 'main-changes-1.tex', 'a name the project uses is skipped');
eq(flatten(v({ 'main.tex': '\\ifextra\\input{a}\\fi\nZ', 'a.tex': 'A % the last line, without a line break' }), 'main.tex'), '\\ifextra' + 'A % the last line, without a line break\n\\fi\nZ', 'a comment that ends the file does not swallow what follows the \\input');
eq(flatten(v({ 'main.tex': '\\input{a}\nZ', 'a.tex': 'A\n\\endinput % rest is kept for later\nold' }), 'main.tex'), 'A\nZ', 'an \\endinput ends its own file, not the document');
console.log('changes-flatten: ok');
