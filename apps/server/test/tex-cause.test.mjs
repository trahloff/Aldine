/**
 * What the Problems list says about an error whose words do not name its
 * cause. The logs in fixtures/tex-logs were written by TeX Live 2026 for the
 * sources beside them, with the flags the compiler uses; only the font and
 * memory reports are cut.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { check, eq } from './assert.mjs';

const { parseLog } = createRequire(import.meta.url)('../../compiler/server.js');
const { explain, hiddenByPercent, MISSING_DOLLAR } = await import('../src/texcause.ts');

const cases = JSON.parse(fs.readFileSync(new URL('./fixtures/tex-logs/logs.json', import.meta.url), 'utf8'));
// the compiler makes the paths relative to the project
const rows = (name, files = cases[name].files) => explain(
  parseLog(cases[name].log).map((e) => { for (const k of ['ended', 'read']) if (e[k]) e[k] = e[k].replace(/^\.\//, ''); return e; }),
  'main.tex', (p) => files[p] ?? null, () => Object.keys(files),
).filter((e) => e.type !== 'typesetting');
const dollar = (name, files) => rows(name, files).filter((e) => e.message.startsWith('Missing $')).map((e) => `${e.line}: ${e.hint}`);
const follows = (at, line) => `${at}: This follows from “Missing $ inserted” at line ${line}. Repair that one first.`;

// a name in text
eq(dollar('name'), ['3: “stop_day” reads like a name. In text, a name needs a backslash before the _: write stop\\_day.', follows(5, 3)], 'a name with _ needs a backslash');
check(dollar('name-long-line')[0].includes('write raw\\_data\\_file.'), 'the same in a line TeX cuts to fit its log');

// a formula without its $
{
  const [first, , second] = dollar('formula');
  check(/put the whole formula in \$…\$, for example \$x_1\$/.test(first) && /belongs to a name, write \\_/.test(first), `x_1 may be either: ${first}`);
  check(second.includes('$x_{max}$'), `more than one letter below needs braces: ${second}`);
}
check(dollar('power')[0].includes('for example $m^2$'), 'a power');
eq(dollar('command')[0], '4: \\alpha only works in a formula. Put the whole formula in $…$.', 'a command of formulas in text');
eq(dollar('no-closing-dollar'), ['6: The formula that starts in line 5 lacks a $. Add the $ where the formula ends.'], 'no closing $: the line it starts in');
eq(dollar('odd-dollars')[0], '4: A formula in this paragraph (line 4) lacks its $: the paragraph has an odd number of $ signs. Add the missing one.', 'an odd number of $');

// an empty line in a formula
eq(dollar('empty-line'), ['7: There is an empty line inside the formula that starts in line 5. Delete the empty line.', follows(9, 7)], 'an empty line in an equation');
eq(dollar('empty-line-bracket'), ['7: There is an empty line inside the formula that starts in line 5. Delete the empty line.'], 'and in \\[ … \\]');
check(/If it goes on below, delete the empty line. If it ends above, add the missing \$/.test(dollar('empty-line-dollar')[0]), 'between two $ either may be meant: both are said');
eq(dollar('empty-line-double')[0], '6: The formula that starts in line 5 has no closing $$ before this empty line. If it goes on below, delete the empty line. If it ends above, add the missing $$ there.', 'the same between $$ and $$');

// nothing to go by
eq(dollar('name', {})[0], `3: ${MISSING_DOLLAR}`, 'without the source: the three possibilities');
eq(dollar('name', { ...cases.name.files, 'sections/methods.tex': 'Something\n\nelse entirely.\n' })[0], `3: ${MISSING_DOLLAR}`, 'a source that changed since: the three possibilities');
for (const name of Object.keys(cases)) for (const hint of dollar(name)) check(!/undefined|null|NaN/.test(hint), hint);

// an argument that never ends
const ended = (name) => rows(name).filter((e) => e.message.startsWith('File ended')).map(({ file, line, hint }) => ({ at: `${file}:${line}`, hint }));
eq(ended('open-brace'), [{ at: 'sections/introduction.tex:3', hint: 'The { after \\textbf in this line is never closed. Add the missing } where its text ends. TeX only noticed at main.tex, line 6.' }], 'the file and line where the brace is, not where its file ended');
eq(ended('open-footnote'), [{ at: 'sections/methods.tex:3', hint: 'The { after \\footnote in this line is never closed. Add the missing } where its text ends. TeX only noticed at main.tex, line 4.' }], 'the command as the author wrote it');
eq(ended('open-twice'), [{ at: 'sections/twice.tex:3', hint: 'Probably a { in this line is never closed: add the missing }. TeX only noticed at main.tex, line 4.' }], 'the text stands there twice: probably');
eq(ended('open-main')[0].at, 'main.tex:4', 'in the main document itself, which TeX names no line for');

// characters the font lacks
for (const engine of ['xelatex', 'lualatex']) {
  const [w] = rows(`missing-char-${engine}`);
  eq([w.type, w.open, w.file, w.line], ['warning', true, 'sections/methods.tex', 1], `${engine}: the list opens on it, at its place`);
  check(w.hint.startsWith('The font has no “≥”, so the PDF leaves it out (sections/methods.tex, lines 1 and 4).'), `every place, not the one in a comment: ${w.hint}`);
}
{
  const found = rows('missing-char-pdflatex');
  eq(found.map((e) => [e.message, e.open]), [['Missing character: The font cmr10 lacks a character of the text', true]], 'pdfLaTeX names a byte only; nullfont is no loss');
  const zero = explain([{ type: 'warning', line: null, message: 'Missing character: There is no \u200b (U+200B) in font x' }], 'main.tex', () => null, () => []);
  eq(zero[0].open, undefined, 'an invisible character is no loss');
}

// a bare % after a number
const notes = (text) => hiddenByPercent('a.tex', text).map((e) => [e.line, e.message]);
eq(notes('A stop is dark\nwhen 40% of the platform is dark at noon.\n'), [[2, 'The PDF leaves out the rest of this line after “40”: “of the platform is dark at noon.”']], 'the text a % hides');
check(hiddenByPercent('a.tex', 'We found that 2.5% of them fell.')[0].hint.includes('write 2.5\\%'), 'with the repair');
for (const quiet of [
  'We found that 40\\% of the platform is dark.',
  'We found that 40\\% of the platform is dark. % 30% of the others too',
  '% when 40% of the platform is dark at noon.',
  'We counted all of them in 2019% check this number',
  'We counted all of them in 2019% of course this may be wrong',
  'The mean of the series is 40% TODO: ask Ann',
  'The mean of the series is 40 % of what?',
  'As we said before in Section 3% of the old version',
  'The details stand in Table~2% and in the appendix',
  '\\includegraphics[width=40% of the line',
  '  Oak & Beech & 40% of all trees',
  '\\setlength{\\parskip}{4pt}% of the old layout',
  '\\newcommand{\\share}[1]{#1% in text',
  '\\vspace{-2',
  'see \\url{https://example.org/a%20b} and \\verb|40% of it|',
  '\\begin{verbatim}\nwhen it says 40% of the platform\n\\end{verbatim}',
  '\\iffalse\nwhen we say 40% of the platform\n\\fi',
  '\\documentclass{article}\n% x\nset the ratio to 40% of the page\n\\begin{document}\nText.\n\\end{document}\nleft over text 40% of it',
]) eq(notes(quiet), [], `no note for: ${quiet.split('\n')[0]}`);
const root = new URL('../../../', import.meta.url);
for (const dir of ['library/', 'apps/e2e/fixtures/']) {
  for (const f of fs.readdirSync(new URL(dir, root), { recursive: true })) {
    if (/\.tex$/.test(f)) eq(hiddenByPercent(f, fs.readFileSync(new URL(dir + f, root), 'utf8')), [], `no note in ${dir}${f}`);
  }
}
console.log('tex-cause: ok');
