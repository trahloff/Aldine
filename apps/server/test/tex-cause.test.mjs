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
const { explain, hiddenByPercent, unexplained, MISSING_DOLLAR } = await import('../src/texcause.ts');

const cases = JSON.parse(fs.readFileSync(new URL('./fixtures/tex-logs/logs.json', import.meta.url), 'utf8'));
// the compiler makes the paths relative to the project
const rows = (name, files = cases[name].files) => explain(
  parseLog(cases[name].log).map((e) => { for (const k of ['ended', 'read']) if (e[k]) e[k] = e[k].replace(/^\.\//, ''); return e; }),
  'main.tex', (p) => files[p] ?? null, () => Object.keys(files),
).filter((e) => e.type !== 'typesetting');
const dollar = (name, files) => rows(name, files).filter((e) => e.message.startsWith('Missing $')).map((e) => `${e.line}: ${e.hint}`);
const follows = (at, line) => `${at}: This follows from “Missing $ inserted” at line ${line}. Repair that one first.`;

// a name in text
eq(dollar('name'), ['3: “stop_day” reads like a name. In text, a name needs a backslash before the _: write stop\\_day. If it is a formula, write $stop_{day}$ instead.', follows(5, 3)], 'a name with _ needs a backslash');
check(dollar('name-long-line')[0].includes('write raw\\_data\\_file.'), 'the same in a line TeX cuts to fit its log');

// a formula without its $
{
  const [first, , second] = dollar('formula');
  check(/put the whole formula in \$…\$, for example \$x_1\$/.test(first) && /belongs to a name, write \\_/.test(first), `x_1 may be either: ${first}`);
  check(second.includes('$x_{max}$'), `more than one letter below needs braces: ${second}`);
}
check(dollar('power')[0].includes('for example $m^2$'), 'a power');
eq(dollar('command')[0], '4: \\alpha only works in a formula. Put the whole formula in $…$.', 'a command of formulas in text');
eq(dollar('no-closing-dollar'), ['6: The $ in line 5 has no partner before this empty line. If a formula starts or ends there, add $ at its other end. If it is a dollar sign, as in an amount of money, write \\$.'], 'no closing $: the line it starts in');
check(/^4: This _ stands outside .* There is an odd number of \$ signs in line 4: if the formula has a \$ at one end already, add only the other\.$/.test(dollar('odd-dollars')[0]), `an odd number of $: ${dollar('odd-dollars')[0]}`);

// an empty line in a formula
eq(dollar('empty-line'), ['7: There is an empty line inside the formula that starts in line 5. Delete the empty line.', follows(9, 7)], 'an empty line in an equation');
eq(dollar('empty-line-bracket'), ['7: There is an empty line inside the formula that starts in line 5. Delete the empty line.'], 'and in \\[ … \\]');
check(/add \$ at its other end\. If the formula goes on below, delete the empty line\./.test(dollar('empty-line-dollar')[0]), 'between two $ either may be meant: both are said');
eq(dollar('empty-line-double')[0], '6: The $$ in line 5 has no partner before this empty line. If a formula starts or ends there, add $$ at its other end. If the formula goes on below, delete the empty line.', 'the same between $$ and $$');

// one instruction only where the source rules out the others
eq(dollar('amount'), ['5: The $ in line 4 has no partner before this empty line. If a formula starts or ends there, add $ at its other end. If the $ in $5 is a dollar sign, as in an amount of money, write \\$.'], 'an amount of money is no formula');
check(/^5: The \$ in line 4 .*If a formula starts or ends there/.test(dollar('only-closing')[0]), 'a lone $ may as well end the formula');
check(MISSING_DOLLAR.includes('\\$'), 'the general hint names \\$ too');
for (const name of ['name-behind-verb', 'name-behind-url', 'name-behind-code']) check(dollar(name)[0].includes('write raw\\_data. If it is a formula') && !dollar(name)[0].includes('odd number'), `a $ in code or an address is none: ${dollar(name)[0]}`);
check(dollar('name-and-open-dollar')[0].includes('write raw\\_data.'), 'the name TeX stopped at comes before the count of $');
eq(dollar('file-name')[0], '4: “raw_file.csv” is a name. In text, a name needs a backslash before the _: write raw\\_file.csv.', 'a file name can be nothing else');
eq(dollar('no-closing-bracket')[0], '5: The formula that starts in line 4 is still open at this empty line. If it ends above, add \\] there. If it goes on below, delete the empty line.', 'the next \\] belongs to another formula: both ways');
check(/If it ends above, add \\end\{equation\} there\. If it goes on below/.test(dollar('no-end-equation')[0]), 'a section comes first');
check(/If it ends above, add \\end\{equation\} there\. If it goes on below/.test(dollar('late-end-equation')[0]), 'prose stands before the end');

// nothing to go by
eq(dollar('name', {})[0], `3: ${MISSING_DOLLAR}`, 'without the source: the three possibilities');
eq(dollar('name', { ...cases.name.files, 'sections/methods.tex': 'Something\n\nelse entirely.\n' })[0], `3: ${MISSING_DOLLAR}`, 'a source that changed since: the three possibilities');
for (const name of Object.keys(cases)) for (const hint of dollar(name)) check(!/undefined|null|NaN/.test(hint), hint);

// an argument that never ends
const ended = (name) => rows(name).filter((e) => e.message.startsWith('File ended')).map(({ file, line, hint }) => ({ at: `${file}:${line}`, hint }));
eq(ended('open-brace'), [{ at: 'sections/introduction.tex:3', hint: 'The { after \\textbf in this line is never closed. Add the missing } where its text ends. TeX only noticed at main.tex, line 6.' }], 'the file and line where the brace is, not where its file ended');
eq(ended('open-footnote'), [{ at: 'sections/methods.tex:3', hint: 'The { after \\footnote in this line is never closed. Add the missing } where its text ends. TeX only noticed at main.tex, line 4.' }], 'the command as the author wrote it');
eq(ended('open-twice'), [{ at: 'sections/twice.tex:3', hint: 'Probably a { in this line is never closed: add the missing } where its text ends. TeX only noticed at main.tex, line 4.' }], 'the text stands there twice: probably');
eq(ended('open-outer')[0], { at: 'sections/a.tex:1', hint: 'The { after \\emph in this line is never closed. Add the missing } where its text ends. If a } stands there already, another { inside the text lacks its own. TeX only noticed at main.tex, line 4.' }, 'the command whose text is open, not another in its line that begins alike');
eq(ended('open-code')[0].at, 'sections/a.tex:4', 'a { in code is none');
check(rows('open-twice').some((e) => e.message.includes('(probably opened here; TeX noticed at main.tex, line 4)')), 'a guessed place is one in the message too');
eq(ended('open-main')[0].at, 'main.tex:4', 'in the main document itself, which TeX names no line for');

// characters the font lacks
for (const engine of ['xelatex', 'lualatex']) {
  const [w] = rows(`missing-char-${engine}`);
  check(w.message.endsWith('(TeX names no line; this is the first of the places where it stands)'), `the message says that the line is a guess: ${w.message}`);
  eq([w.type, w.open, w.file, w.line], ['warning', true, 'sections/methods.tex', 1], `${engine}: the list opens on it, at its place`);
  check(w.hint.startsWith('The font has no “≥”, so the PDF leaves it out. It stands in sections/methods.tex, lines 1 and 4. Where another font is in use, it may be printed.'), `every place, not the one in a comment: ${w.hint}`);
}
{
  const found = rows('missing-char-pdflatex');
  eq(found.map((e) => [e.message, e.open]), [['Missing character: The font cmr10 lacks a character of the text', true]], 'pdfLaTeX names a byte only; nullfont is no loss');
  const zero = explain([{ type: 'warning', line: null, message: 'Missing character: There is no \u200b (U+200B) in font x' }], 'main.tex', () => null, () => []);
  eq(zero[0].open, undefined, 'an invisible character is no loss');
}

// what the clues say is for this server alone
{
  const clues = { near: { before: 'a_', after: 'b' }, runaway: '{x', ended: 'a.tex', read: 'a.tex' };
  const row = { type: 'error', file: 'a.tex', line: 1, message: 'Missing $ inserted.' };
  eq(unexplained([{ ...row, ...clues }]), [row], 'not even when nothing is explained');
  for (const message of ['Missing $ inserted.', 'File ended while scanning use of \\x.', 'Other']) eq(Object.keys(explain([{ ...row, message, ...clues }], 'a.tex', () => 'a_b\n', () => ['a.tex'])[0]).filter((k) => k in clues), [], `no clue left on: ${message}`);
}

// This runs in the process that carries live editing. The limits are far above what it
// takes (some 40 ms) and far below what a search per row took (seconds).
{
  const quick = (what, raw, files) => {
    const from = performance.now();
    const out = explain(raw, 'main.tex', (p) => files[p] ?? null, () => Object.keys(files));
    const ms = performance.now() - from;
    check(ms < 1000, `${what}: ${Math.round(ms)} ms`);
    return out;
  };
  const han = (i) => String.fromCodePoint(0x4e00 + i % 2500);
  const paper = `\\begin{document}\n${Array.from({ length: 8000 }, (_, i) => Array.from({ length: 40 }, (_, j) => han(i * 40 + j)).join('')).join('\n')}`;
  const lost = quick('a Chinese paper of 960 KB without a font for it', Array.from({ length: 2000 }, (_, i) => ({ type: 'warning', line: null, message: `Missing character: There is no ${han(i)} (U+${(0x4e00 + i).toString(16).toUpperCase()}) in font lmroman10-regular`, read: 'main.tex' })), { 'main.tex': paper });
  eq([lost[0].line, lost[1999].open, lost[1999].line], [2, true, null], 'the first rows have their place, and all of them count');
  const long = `\\begin{document}\nThe file a_b\n${`${'word '.repeat(20)}\n`.repeat(10_000)}`;
  quick('2000 rows in one paragraph of 1 MB', Array.from({ length: 2000 }, () => ({ type: 'error', file: 'main.tex', line: 2, message: 'Missing $ inserted.', near: { before: 'The file a_', after: 'b' } })), { 'main.tex': long });
  quick('200 files and 2000 open arguments', Array.from({ length: 2000 }, () => ({ type: 'error', file: 'main.tex', line: 2, message: 'File ended while scanning use of \\x.', runaway: '{ten years to grow' })), Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${i || 'main'}.tex`, 'Some text \\emph{here} and there.\n'.repeat(150)])));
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
  '\\lstnewenvironment{python}{\\lstset{language=Python}}{}\n\\begin{python}\nprint("tests cover about 40% of the lines")\n\\end{python}',
  '\\newminted{r}{}\n\\begin{rcode}\nprint("tests cover about 40% of the lines")\n\\end{rcode}',
  '\\DefineVerbatimEnvironment{shell}{Verbatim}{}\n\\begin{shell}\necho tests cover about 40% of the lines\n\\end{shell}',
  '\\newenvironment{raw}{\\verbatim}{\\endverbatim}\n\\begin{raw}\ntests cover about 40% of the lines\n\\end{raw}',
  '\\iffalse\nwhen we say 40% of the platform\n\\fi',
  '\\documentclass{article}\n% x\nset the ratio to 40% of the page\n\\begin{document}\nText.\n\\end{document}\nleft over text 40% of it',
]) eq(notes(quiet), [], `no note for: ${quiet.split('\n')[0]}`);
{
  const files = { 'main.tex': '\\documentclass{article}\n\\usepackage{house}\n\\begin{document}\n\\input{a}\n\\end{document}\n', 'house.sty': '\\newtcblisting{shell}{listing only}\n', 'a.tex': '\\begin{shell}\necho tests cover about 40% of the lines\n\\end{shell}\n' };
  const found = (over) => explain([], 'main.tex', (p) => ({ ...files, ...over })[p] ?? null, () => []).length;
  eq([found({}), found({ 'house.sty': '' })], [0, 1], 'an environment for code from the project\'s own package');
}
const root = new URL('../../../', import.meta.url);
for (const dir of ['library/', 'apps/e2e/fixtures/']) {
  for (const f of fs.readdirSync(new URL(dir, root), { recursive: true })) {
    if (/\.tex$/.test(f)) eq(hiddenByPercent(f, fs.readFileSync(new URL(dir + f, root), 'utf8')), [], `no note in ${dir}${f}`);
  }
}
console.log('tex-cause: ok');
