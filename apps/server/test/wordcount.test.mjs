/**
 * Whole-document word count: the include graph must resolve targets against
 * the ROOT FILE'S dir (nested roots like paper/main.tex), skip commented-out
 * and missing includes, and survive cycles.
 */
import fs from 'node:fs';
import { check, eq } from './assert.mjs';

const { latexWordCount, documentFiles } = await import('../src/wordcount.ts');

eq(latexWordCount('one two three'), 3, 'plain words');
eq(latexWordCount('% a comment line\nreal words here'), 3, 'comments stripped');
eq(latexWordCount('\\section{Intro} body'), 2, 'command stripped, brace content kept');
eq(latexWordCount('before $x^2 + y$ after'), 3, 'inline math counts as one word');

const file = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
eq(file('../src/latexwords.ts') === file('../../web/src/util/latexwords.ts'), true, 'the tool and the status bar count alike: copy src/latexwords.ts to apps/web/src/util/latexwords.ts');

for (const [text, words, why] of [
  ['Read every ten minutes\\linelabel{line:interval}. \\label{sec:a-b} Then', 5, 'labels'],
  ['See Section~\\ref{sec:one}, \\cref{a,b}, \\Crefrange{fig:a}{fig:b} and \\eqref{eq:x}.', 3, 'references to labels'],
  ['As shown \\citep[see][p. 3]{doe2020,roe2021} by \\textcite{doe2020}.', 3, 'citation keys'],
  ['\\documentclass[11pt]{article}\\usepackage{amsmath}\\input{parts/one}\\includegraphics[width=1cm]{fig/a.pdf} Text', 1, 'files and packages'],
  ['\\href{x}{two words} and \\hyperref[sec:a]{this section}', 6, 'the text of a link stays'],
  ['\\reflectbox{word} \\labelitemi{word} \\refname{word}', 3, 'only whole command names'],
  ['Before \\begin{tikzpicture}[scale=2]\n\\draw[thick] (0,0) -- (1,1) node {Label text};\n\\end{tikzpicture} after', 2, 'a drawing'],
  ['\\begin{figure}\\begin{tikzpicture}\\node {a};\\end{tikzpicture}\\caption{Two words}\\label{fig:a}\\end{figure}', 2, 'its caption stays'],
  ['A \\tikz[baseline={(a.base)}]{\\draw (0,0) -- (1,{1+1});} b \\tikz \\fill (0,0) circle (2pt); c \\tikzset{box/.style={draw, fill=red}} d', 4, 'drawing commands'],
  ['\\label{a}\n{\\itshape Quoted opening line} \\citet{x} {\\em very} good \\input{a}{\\bf bold}', 6, 'text in braces after a key counts'],
  ['\\citetext{see the notes} \\citestyle{plain}', 4, 'commands that only begin like a citation'],
  ['Use \\verb|\\begin{tikzpicture}| for this. \\begin{tikzpicture}\\draw;\\end{tikzpicture} Done', 6, 'a drawing begun in \\verb is none'],
  ['\\begin{verbatim}\n\\begin{tikzpicture} 5% \\label{x}\n\\end{verbatim}\nText here. \\begin{tikzpicture}\\draw;\\end{tikzpicture}', 7, 'nor one in verbatim'],
  ['Text % \\begin{tikzpicture}\nstays \\verb!%! here \\begin{tikzpicture}\\draw;\\end{tikzpicture}', 3, 'nor one in a comment'],
  ['% \\begin{verbatim}\nOne \\label{a} \\begin{verbatim}x\\end{verbatim}', 2, 'verbatim begun in a comment is none'],
  ['The \\tikz package draws; it is loaded', 6, 'a \\tikz that draws nothing hides nothing'],
  ['\\begin{tikzpicture}\\node{\\begin{tikzpicture}a\\end{tikzpicture}};\\node{b};\\end{tikzpicture} one', 1, 'a drawing in a drawing'],
  ['One \\begin{tikzpicture} two \\tikz{three', 3, 'one that is not closed hides nothing after it'],
]) eq(latexWordCount(text), words, `not words: ${why}`);
for (const part of ['\\begin{tikzpicture}', '\\tikz{', '\\tikz[', '\\tikz ', '\\label[', '\\label{', '\\cite', '\\verb|', '\\begin{verbatim}', '\\tikz \\draw ', '\\crefrange{a}']) {
  const t0 = performance.now();
  latexWordCount(part.repeat(20_000));
  const ms = performance.now() - t0;
  check(ms < 2000, `${part} many times over is counted in ${Math.round(ms)} ms`);
}

const nested = {
  'paper/main.tex': 'Intro words.\n\\input{chapters/ch1}\n% \\input{chapters/ghost}\n\\include{appendix}',
  'paper/chapters/ch1.tex': 'Chapter one has five words\n\\input{chapters/ch1} % self-include must not loop',
  'paper/appendix.tex': 'Appendix text',
};
const read = (p) => nested[p] ?? null;
const files = documentFiles('paper/main.tex', read);
eq(files.length, 3, 'root + chapter + appendix, ghost and cycle skipped');
eq(files[0], 'paper/main.tex', 'root first');
check(files.includes('paper/chapters/ch1.tex'), 'include target resolves against the root dir');
check(files.includes('paper/appendix.tex'), '\\include works and .tex is appended');

const flat = documentFiles('main.tex', (p) => (p === 'main.tex' ? '\\input{a}\\input{sub/b.tex}' : p === 'a.tex' || p === 'sub/b.tex' ? 'x' : null));
eq(flat.length, 3, 'top-level root resolves plain and nested targets');

console.log('wordcount: all checks passed');
