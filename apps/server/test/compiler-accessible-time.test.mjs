/**
 * The writer's time as a promise: whatever is typed in a paper, it takes about
 * as long as a plain one of the same length. A pattern that may read a blank,
 * a letter or a bracket in two ways tries all of them where the end it looks
 * for is missing, and one paper of hundreds has such a place. Each text here is
 * one that some pattern once read again and again, put at the end of a line of
 * a paper: the same sign without end, the same few, and the same few with a
 * word between that is never the same (what tamed() in source.js cuts is only
 * what repeats). Time is CPU, not the clock, and is measured against plain
 * sentences of the same length on the same machine.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { formulasIn, withoutFormulas } = require(path.join(access, 'formulas.js'));

const LENGTH = 60_000;
/** So many times as long as plain text may take, and a floor below which the garbage collector decides. */
const MOST = 5;
const FLOOR = 6_000;

const WORDS = 'oven sack rye mill grain door cart horse night bread stone water heavy light warm cold'.split(' ');
let seed = 7;
const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
const word = () => WORDS[next(WORDS.length)];
const until = (make) => { let s = ''; while (s.length < LENGTH) s += make(); return s.slice(0, LENGTH); };
const sentence = () => `${word()} ${word()} and ${word()} of the ${word()} ${word()}. `;

/** What is said again and again. */
const SAME = [' ', '\t', '\n', '\n ', ',', '{', '}', '$', '\\', '1', 'a', 'A', '-', '*', '(', '[', '_', '^', '&', '.', '=', '|', '~', '%', '"', 'a ', 'a.', '1,', 'the ', '{}', '{ }'];
/** The same, and with a word between that changes. */
const FEW = ['\\(', '\\[', '\\text{', '\\def\\a{', '$x^', '\\begin{math}', '\\usepackage[', '\\\\[', '\\cite{', '\\item ', '\\newenvironment{e}[', '\\inputminted[[]{{', '\\newtheorem[', '$ $', '(a', 'a-', '\\input{ ', '\\foreach\\a ', '\\node[', '\\definecolor{ '];

const papers = path.join(here, 'fixtures/accessible');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-time-'));
/** CPU milliseconds the writer takes for a paper with this text at the end of a line of it, or a line before it begins. */
function timeOf(paper, text, isBefore) {
  const from = path.join(papers, paper);
  const dir = path.join(folder, `${paper}-${next(1e9)}`);
  fs.mkdirSync(dir);
  const lines = fs.readFileSync(path.join(from, 'main.tex'), 'utf8').split('\n');
  const begin = lines.findIndex((line) => line.includes('\\begin{document}'));
  const at = isBefore ? begin - 1 : lines.findIndex((line, i) => i > begin && /^[^\\\s]/.test(line));
  check(at > 0, `${paper} has a line for it`);
  lines[at] += ` ${text}`;
  fs.writeFileSync(path.join(dir, 'main.tex'), lines.join('\n'));
  const [pdf, record] = ['main.pdf', 'main.record'].map((name) => fs.readFileSync(path.join(from, name)));
  const start = process.cpuUsage();
  tag({ pdf, record, dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const { user, system } = process.cpuUsage(start);
  return (user + system) / 1000;
}

const slow = [];
let count = 0;
for (const [paper, isBefore, texts] of [
  ['evidence-from-the-text', false, [...SAME, ...FEW]], ['evidence-from-the-text', true, FEW], ['what-a-drawing-leaves-out', false, [...FEW, ' ', '{', ',']],
]) {
  timeOf(paper, until(sentence), isBefore);
  const plain = Math.max(...[1, 2].map(() => timeOf(paper, until(sentence), isBefore)));
  const most = Math.max(FLOOR, MOST * plain);
  for (const text of texts) for (const [how, make] of [['again and again', () => text], ...(text.length > 1 ? [['with a word between', () => `${text}${word()}${next(1000)}`]] : [])]) {
    const all = until(make);
    count++;
    // once more before it counts: another process may have been at work
    if (timeOf(paper, all, isBefore) > most) { const ms = timeOf(paper, all, isBefore); if (ms > most) slow.push(`${JSON.stringify(text)} ${how} in ${paper}: ${ms | 0} ms, plain text ${plain | 0}`); }
  }
}
eq(slow, [], `texts that take far longer than plain ones of the same length (${count} tried)`);

// ---- long texts on the page: in a paragraph, a cell, a caption and a formula
{
  const dir = path.join(papers, 'signs-without-end');
  const [pdf, record] = ['main.pdf', 'main.record'].map((name) => fs.readFileSync(path.join(dir, name)));
  const start = process.cpuUsage();
  tag({ pdf, record, dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const { user } = process.cpuUsage(start);
  check(user / 1000 < 15_000, `signs without end on the page: ${user / 1000 | 0} ms`);
}

// ---- formulas are found one by one as the pattern for them finds them
{
  const NAMED = String.raw`\\begin\s*\{(equation|align|math)\*?\}.*?\\end\s*\{\1\*?\}`;
  const SIGNS = String.raw`\$\$.*?\$\$|\\\[.*?\\\]|\\\(.*?\\\)`;
  const [ANY, FREE, IN_PARAGRAPH] = [String.raw`\$[^$]*\$`, String.raw`(?<!\\)\$[^$]*\$`, String.raw`(?<!\\)\$(?:[^$\n]|\n(?![ \t]*\n))*\$`];
  const names = 'equation|align|math';
  const PARTS = ['$', '$', '$$', '\\', '\\(', '\\)', '\\[', '\\]', 'a', ' ', '\n', '\n\n', '\n \n', '\\begin{math}', '\\end{math}', '\\begin {align*}', '\\end{align}', '\\end{align*}', 'x'];
  const pairs = [[[NAMED, SIGNS, IN_PARAGRAPH], { names, isInParagraph: true }], [[NAMED, SIGNS, FREE], { names }], [[NAMED], { names, isOnlyNames: true }], [[SIGNS, FREE], {}], [[SIGNS, ANY, NAMED], { names, isAnyDollar: true }]].map(([all, how]) => [new RegExp(all.join('|'), 'gs'), how]);
  const other = [];
  for (let i = 0; i < 20_000; i++) {
    let text = '';
    for (let k = 1 + next(14); k > 0; k--) text += PARTS[next(PARTS.length)];
    for (const [pattern, how] of pairs) {
      const [wanted, found] = [[...text.matchAll(pattern)].map((m) => [m.index, m.index + m[0].length]), formulasIn(text, how)];
      if (String(wanted) !== String(found) || text.replace(pattern, '#') !== withoutFormulas(text, () => '#', how)) other.push(JSON.stringify(text));
    }
  }
  eq(other.slice(0, 5), [], 'texts whose formulas are other ones than those of the pattern');
}

fs.rmSync(folder, { recursive: true });
console.log(`compiler-accessible-time: ok, ${count} texts`);
