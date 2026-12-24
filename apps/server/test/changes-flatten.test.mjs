/**
 * Typeset changes since a version (changes.ts): each version's main document
 * is flattened from that version's own files before latexdiff sees it, so
 * nothing outside the project is ever read.
 */
import { check, eq } from './assert.mjs';
import { markedName } from '../src/changes.ts';
import { comparable, COMPARE_LIMITS, CompareLimitError, flatten, inWorker, withEarlierReferences, withPlainUrls } from '../src/changescompare.ts';
import { printedAfterAll, withBlocks } from '../src/switchedoff.ts';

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
const rest = (a) => flatten(v({ 'main.tex': '\\input{a}\nZ', 'a.tex': a }), 'main.tex');
for (const [what, a] of [
  ['a conditional', 'A\n\\ifstandalone\n\\endinput\n\\fi\nthe rest'],
  ['a verbatim environment', 'A\n\\begin{verbatim}\n\\endinput\n\\end{verbatim}\nthe rest'],
]) eq(rest(a), `${a}\nZ`, `an \\endinput in ${what} cuts nothing`);
eq(rest('\\newif\\ifdraft\n\\ifdraft x\\else y\\fi\n\\ifthenelse{a}{b}{c}\nA\n\\endinput\nold').endsWith('A\nZ'), true, 'closed and declared conditionals do not keep it');
const guarded = '\\ifx\\x\\y\n\\fi\n\\endinput\nReal';
eq(flatten(v({ 'main.tex': guarded }), 'main.tex'), guarded, 'the main document is never cut');
eq(rest('A % why'), 'A % why\nZ', 'a comment that ends the file adds no paragraph');
eq(rest('A\n'), 'A\nZ', 'nor does the line break that ends it');
eq(rest('A\n\n'), 'A\n\nZ', 'one that is in the file stays');
eq(flatten(v({ 'main.tex': '\\input{a} Z', 'a.tex': 'A % why' }), 'main.tex'), 'A % why\n Z', 'text after the \\input is not swallowed');

// Text a version did not print never reaches latexdiff's earlier version, and is not in the current one's marks.
const paper = (body, preamble = '') => v({ 'main.tex': `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n` });
const bodyOf = (t) => t.slice(t.indexOf('\\begin{document}\n') + 17, t.lastIndexOf('\n\\end{document}'));
const compare = (before, after) => { const r = comparable(after, before, 'main.tex'); return { ...r, old: bodyOf(r.old), new: bodyOf(r.new) }; };
const notes = '\\newif\\ifnotes\n';
const maybe = `${notes}\\ifdefined\\x\\notestrue\\fi`;
for (const [what, body, left, preamble] of [
  ['a block of its own', 'A\n\\iffalse\nSECRET\n\\fi\nB', 'A\nB'],
  ['within a line', 'A \\iffalse SECRET\\fi B', 'A B'],
  ['text on the line of the \\iffalse', 'A\n\\iffalse SECRET\nSECRET\n\\fi\nB', 'A\nB'],
  ['text after the \\fi', 'A\n\\iffalse\nSECRET\n\\fi B', 'A\nB'],
  ['an \\else', 'A\n\\iffalse\nSECRET\n\\else\nShown.\n\\fi\nB', 'A\nShown.\nB'],
  ['the \\else of an \\iftrue', 'A\n\\iftrue\nShown.\n\\else\nSECRET\n\\fi\nB', 'A\nShown.\nB'],
  ['\\if0', 'A \\if0 SECRET\\fi B', 'A B'],
  ['nested', '\\iffalse SECRET\\else b \\iftrue c \\else SECRET\\fi e \\fi f', 'b c e f'],
  ['conditionals inside', 'A\n\\iffalse % old\n\\ifnum1=1 x\\else SECRET\\fi\nSECRET\n\\fi\nB', 'A\nB'],
  ['a \\fi in a comment', 'A\n\\iffalse\nx % \\fi\nSECRET\n\\fi\nB', 'A\nB'],
  ['a switch that is off', 'A \\ifnotes SECRET\\fi B', 'A B', `${notes}\\notesfalse`],
  ['a switch nobody sets', 'A \\ifnotes SECRET\\else Shown. \\fi B', 'A Shown. B', notes],
  ['a switch whose last setting is off', 'A \\ifnotes SECRET\\fi B', 'A B', `${notes}\\notestrue\n\\notesfalse % \\notestrue`],
  ['a switch that is on', 'A \\ifnotes Shown. \\else SECRET\\fi B', 'A Shown. B', `${notes}\\notestrue`],
  ['a switch copied from \\iffalse', 'A \\ifnotes SECRET\\fi B', 'A B', '\\let\\ifnotes\\iffalse'],
  ['a toggle', 'A \\iftoggle{n}{SECRET}{Shown.} B', 'A Shown. B', '\\newtoggle{n}'],
  ['a boolean', 'A \\ifthenelse{\\boolean{n}}{SECRET}{Shown.} B', 'A Shown. B', '\\newboolean{n}\\setboolean{n}{false}'],
  ['an excluded environment', 'A\n\\begin{private}\nSECRET\n\\end{private}\nB', 'A\nB', '\\usepackage{comment}\\excludecomment{private}'],
  ['a gap after a command', '\\LaTeX\\iffalse SECRET\\fi is', '\\LaTeX is'],
  ['\\unless', 'A \\unless\\iftrue SECRET\\fi B', 'A B'],
  ['a command that prints nothing of its argument', 'A \\note{SECRET {SECRET}}B', 'A B', '\\newcommand{\\note}[1]{}'],
]) {
  const r = compare(paper(body, preamble), paper('A B', preamble));
  eq(r.old, left, `${what}, gone since`);
  eq(r.unmarked, [], `${what}: nothing to say`);
  eq(compare(paper('A B', preamble), paper(body, preamble)).new, left, `${what}, new`);
}
for (const [what, body, preamble, line] of [
  ['a conditional nobody declared', 'A\n\\iffalse\n\\ifstrange\n\\fi\nSECRET\n\\fi\nB', '', 5],
  ['a \\fi in a verbatim environment', 'A\n\\iffalse\n\\begin{verbatim}\n\\fi\n\\end{verbatim}\nSECRET\n\\fi\nB', '', 5],
  ['no \\fi', 'A\n\\iffalse SECRET', '', 5],
  ['a switch set in a group', 'A\n\\ifnotes SECRET\\fi\nB', `${notes}\\begingroup\\notestrue\\endgroup`, 6],
  ['a switch that is a definition', 'A\n\\ifnotes {SECRET}\\fi\nB', '\\def\\ifnotes{\\iffalse}', 5],
  ['a conditional built from its name', 'A\n\\csname iffalse\\endcsname SECRET\\fi\nB', '', 5],
  ['a conditional of a package before a group', 'A\n\\ifpackage {SECRET}\\fi\nB', '', 5],
  ['a box saved for later', 'A\n\\begin{lrbox}{\\x}SECRET\\end{lrbox}\nB', '', 5],
  ['a switch set under a condition', 'A\n\\ifnotes SECRET\\fi\nB', maybe, 6],
  ['a switch turned on in the text only', 'A\n\\ifnotes SECRET\\fi\nB \\notestrue', notes, 6],
  ['a test on something else', 'A\n\\ifx\\a\\b SECRET\\fi\nB', '', 5],
  ['a command that opens a conditional', 'A\n\\hide SECRET \\fi\nB', '\\newcommand{\\hide}{\\iffalse}', 5],
  ['branches as arguments', 'A\n\\ifstrequal{a}{b}{SECRET}{x}\nB', '', 5],
  ['a brace that opens in it', 'A \\emph{b\n\\iffalse } SECRET\\fi c}\nB', '', 5],
]) {
  const r = compare(paper(body, preamble), paper('A B', preamble));
  eq(/SECRET/.test(r.old), false, `${what}: left out where it is not certain`);
  eq(r.unmarked.map((u) => [u.file, u.line, u.version]), [['main.tex', line, 'earlier']], `${what}: file and line are named`);
}
const same = compare(paper('One.\n\\ifnotes SECRET\\fi', maybe), paper('Two.\n\\ifnotes  SECRET\\fi', maybe));
eq([same.old, same.new, same.unmarked], ['One.\n\\zzAldineBlockA{}', 'Two.\n\\zzAldineBlockA{}', []], 'the same block in both versions stays out of the comparison');
const changed = compare(paper('\\ifnotes SECRET\\fi', maybe), paper('\\ifnotes Else\\fi', maybe));
eq([changed.old, changed.new, changed.blocks], ['', '\\zzAldineBlockA{}', ['\\ifnotes Else\\fi']], 'a changed one is typeset as it is now');
const inFile = (n) => ({ ...paper('\\ifnotes\\input{n}\\fi', maybe), ...v({ 'n.tex': n }) });
eq(compare(inFile('a'), inFile('b')).unmarked.length, 2, 'a change in a file the block inputs is told');
const input = comparable(paper('A'), { ...paper('A\n\\input{n}'), ...v({ 'n.tex': 'x\n\\iffalse\n\\input{m}\nSECRET\n\\fi\n\\ifx\\a\\b SECRET\\fi', 'm.tex': '\\fi' }) }, 'main.tex');
eq([bodyOf(input.old), input.unmarked], ['A\nx', [{ file: 'n.tex', line: 6, command: '\\ifx', version: 'earlier' }]], 'a file that is input is read only where TeX reads it');
for (const [what, body, preamble] of [
  ['a commented-out start', 'A\n% \\iffalse\nB\n\\fi\nC'],
  ['a verbatim environment', '\\begin{verbatim}\n\\iffalse\nB\n\\fi\n\\end{verbatim}'],
  ['a verbatim environment of the project', '\\begin{mycode}\n\\iffalse\nB\n\\fi\n\\end{mycode}', '\\lstnewenvironment{mycode}{}{}'],
  ['\\verb', '\\verb|\\iffalse| A'],
  ['a definition', '\\newcommand{\\x}{\\ifnotes a\\fi}\\newif\\ifother A', notes],
  ['a package command with branches', '\\ifstrange A'],
]) eq(compare(paper(body, preamble), paper('A', preamble)).old, body, `${what}: stays as written`);

const back = (t, b = ['\\ifa x\\fi']) => withBlocks(t, b);
eq(back('a \\zzAldineBlockA{} b\n%DIFDELCMD < \\zzAldineBlockA{} %%%'), 'a \\ifa x\\fi b\n%DIFDELCMD < \\zzAldineBlockA{} %%%', 'blocks come back, not in comments');
eq(back('50\\% \\zzAldineBlockA{}b'), '50\\% \\ifa x\\fi b', 'a letter after it');
eq(back('\\DIFadd{$a \\zzAldineBlockA{}$}'), '\\DIFadd{$a {\\ifa x\\fi}$}', 'in a mark, in braces');
const off = [{ file: 'a.tex', line: 3, text: 'ask Per about the kiln' }];
eq(printedAfterAll('\\DIFdel{Now ask Per about}', off, 'x'), off, 'switched-off words among the deleted ones are found');
eq(printedAfterAll('\\DIFdel{Now ask Per about}', off, 'We ask Per about it.'), [], 'not when the version printed them elsewhere');
eq(printedAfterAll('%DIFDELCMD < \\DIFdel{ask Per about}\n\\DIFadd{ask Per about}', off, 'x'), [], 'nor in comments or added text');

const doc = (b) => `\\begin{document}\n${b}`;
eq(withPlainUrls(doc('\\url{a_b%20c} \\url{same}'), doc('\\url{same}')), doc('a\\_b\\%20c \\url{same}'), 'a URL that is gone is text, one that stays is not');
eq(compare(paper('A \\nocite{*}'), paper('B')).old, 'A ', 'a \\nocite{*} that is gone lists nothing');
eq(compare(paper('A \\nocite{*}'), paper('B \\nocite{*}')).old, 'A \\nocite{*}', 'one that is still there does');

// a citation that was removed keeps its reference
const refs = (now, before) => Object.fromEntries(Object.entries(withEarlierReferences(v(now), v(before))).map(([k, b]) => [k, b.toString()]));
const old = '@string{jic = {Invented Ceramics}}\n@comment{@book{no, title={x}}}\n@article{Brandt, title={{A} b}, journal=jic}\n@book{okafor, title={Old}}\n';
eq(refs({ 'refs.bib': '@book{Okafor, title={New}}\n' }, { 'refs.bib': old }),
  { 'refs.bib': '@book{Okafor, title={New}}\n\n@string{jic = {Invented Ceramics}}\n@article{Brandt, title={{A} b}, journal=jic}\n' }, 'the missing entry and its @string are added, the current entry stays');
eq(refs({ 'b.bib': '@book{x, title={X}}\n' }, { 'a.bib': '@book{y, title={Y}}\n' }), { 'b.bib': '@book{x, title={X}}\n\n@book{y, title={Y}}\n' }, 'a renamed .bib');
eq(refs({ 'refs.bib': '@book{okafor, title={New}}' }, { 'refs.bib': '@book{okafor, title={Old}}' }), {}, 'nothing missing: nothing written');
eq(refs({ 'refs.bib': '' }, { 'refs.bib': '@book{open, title={x}\n' }), {}, 'an entry that never closes is left out');
eq(refs({ 'refs.bib': '@article(brandt, title={A)}, year=2001)\n' }, { 'refs.bib': '@article{brandt, title={A}}\n@book(okafor, title={(B)}, year=2002)\n' }),
  { 'refs.bib': '@article(brandt, title={A)}, year=2001)\n\n@book(okafor, title={(B)}, year=2002)\n' }, 'entries in parentheses');

// a file read without braces may turn a switch off
for (const reads of ['\\input settings', '\\InputIfFileExists{settings}{}{}', '\\InputIfFileExists{./settings.tex}{}{}']) {
  const f = (body) => ({ ...paper(body, `${notes}\\notestrue\n${reads}`), 'settings.tex': Buffer.from('\\notesfalse\n') });
  const r = comparable(f('A'), f('A\n\\ifnotes SECRET\\fi'), 'main.tex');
  eq([r.old.includes('SECRET'), r.unmarked.length], [false, 1], `a switch set in a file read with ${reads}`);
}
{
  const f = (body, letter = '') => ({ ...paper(body, `${notes}\\notestrue`), 'letter.tex': Buffer.from(letter) });
  eq(comparable(f('A letter'), f('A letter \\ifnotes Shown.\\fi', '\\notesfalse'), 'main.tex').unmarked, [], 'a file the paper does not read settles nothing');
}
// text after an \endinput that may run is not printed for certain
for (const stop of ['\\iftrue\\endinput\\fi', '\\ifx\\a\\b\\else\\endinput\\fi', 'A \\endinput', '\\ifnotes\\else\n\\endinput\n\\fi']) {
  const f = (a, kind = 'input') => ({ ...paper(`One.\n\\${kind}{a}\nTwo.`, notes), 'a.tex': Buffer.from(a) });
  const [before, after] = [f(`Shown.\n${stop}\nSECRET\n`), f('Shown.\n')];
  const gone = comparable(after, before, 'main.tex');
  eq([gone.old.includes('SECRET'), gone.old.includes('Two.'), gone.unmarked], [false, true, [{ file: 'a.tex', line: stop.includes('\n') ? 3 : 2, command: '\\endinput', version: 'earlier' }]], `text after ${JSON.stringify(stop)}, gone since`);
  const now = comparable(before, after, 'main.tex');
  eq([now.new.includes('SECRET'), now.blocks, now.unmarked.map((u) => u.version)], [false, ['\\input{a}'], ['now']], 'new: the file is typeset as TeX reads it');
  eq(comparable(before, before, 'main.tex').unmarked, [], 'the same file in both versions: nothing to say');
  eq(comparable(before, f(`Shown.\n${stop}\nOTHER\n`), 'main.tex').unmarked.length, 2, 'a change after it is told');
}
eq(comparable(paper('A'), { ...paper('A\n\\input{a}'), 'a.tex': Buffer.from('Shown.\n\\iffalse\\endinput\\fi\nAlso.') }, 'main.tex').old.includes('Also.'), true, 'an \\endinput that is switched off ends nothing');
// \include of a file \includeonly leaves out
{
  const f = (body) => ({ ...paper(body, '\\includeonly{a}'), 'a.tex': Buffer.from('A'), 'b.tex': Buffer.from('SECRET') });
  const r = comparable(f('\\include{a}'), f('\\include{a}\n\\include{b}'), 'main.tex');
  eq([r.old.includes('SECRET'), r.old.includes('A')], [false, true], 'a file \\includeonly leaves out');
}
// the same block, its switch set another way: what it prints may have changed
eq(compare(paper('\\ifnotes Shown.\\fi', maybe), paper('\\ifnotes Shown.\\fi', maybe.replace('\\x', '\\y'))).unmarked.length, 1, 'the same block under another switch is named');
eq(compare(paper('\\iffalse x\\fi \\ifnotes Shown.\\fi', maybe), paper('\\ifnotes Shown.\\fi', maybe)).unmarked, [], 'an \\iffalse that is gone is no other setting');

// a hostile file is read in time that grows with its size, and never on the main thread
{
  const hostile = paper(`${'\\iftrue a '.repeat(8000)}\\fi`);
  let t0 = Date.now();
  comparable(paper('A'), hostile, 'main.tex');
  check(Date.now() - t0 < 5000, `80 kB of open conditionals took ${Date.now() - t0} ms`);
  let ticks = 0;
  let longest = 0;
  let last = Date.now();
  const clock = setInterval(() => { ticks++; longest = Math.max(longest, Date.now() - last); last = Date.now(); }, 10);
  // text the reading of which grows with its square
  const slow = paper(Array.from({ length: 12_000 }, (_, n) => `\\newif\\ifq${String(n).replace(/\d/g, (d) => 'abcdefghij'[d])}`).join('\n'));
  COMPARE_LIMITS.ms = 1500;
  t0 = Date.now();
  let said = null;
  try { await inWorker('versions', { current: paper('A'), earlier: slow, root: 'main.tex' }); } catch (err) { said = err; }
  clearInterval(clock);
  check(said instanceof CompareLimitError, `it is stopped at the limit (${Date.now() - t0} ms, ${said})`);
  check(ticks > 20 && longest < 1000, `the server goes on meanwhile (${ticks} ticks, ${longest} ms the longest)`);
  COMPARE_LIMITS.ms = 20_000;
  const r = await inWorker('versions', { current: paper('A new'), earlier: paper('A \\iffalse SECRET\\fi old'), root: 'main.tex' });
  eq([bodyOf(r.old), bodyOf(r.new)], ['A old', 'A new'], 'a step in the worker answers as it does here');
}

console.log('changes-flatten: ok');
