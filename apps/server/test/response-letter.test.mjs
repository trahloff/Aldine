/**
 * The response letter typesets (docs/REVISION.md): what the dialog writes for
 * every invented review runs through plain latexmk without an error and
 * prints the reviewers' words as they were pasted, whatever TeX would read
 * into them. \changedat prints the page and line of the paper's last run
 * and says when the paper has changed since.
 *
 * Needs a local TeX Live, else it says it skipped. The words are compared
 * where pdftotext is installed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check } from './assert.mjs';
import { splitReviews, pointIds } from '../../web/src/revision/split.ts';
import { buildLetter, STYLE_FILE } from '../../web/src/revision/letter.ts';
import { SAMPLES } from '../../web/src/revision/__tests__/reviews.ts';

const has = (t, arg = '--version') => spawnSync(t, [arg], { stdio: 'ignore' }).error === undefined;
if (!has('latexmk') || !has('pdflatex')) {
  console.log('response-letter: SKIPPED (no latexmk/pdflatex)');
  process.exit(0);
}
const sty = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/src/revision', STYLE_FILE);
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-response-')));
const ENGINES = [['pdflatex', '-pdf'], ['xelatex', '-pdfxe'], ['lualatex', '-pdflua']].filter(([bin]) => has(bin));

const project = (name, files) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(sty, path.join(dir, STYLE_FILE));
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  return dir;
};
/** As the compiler service runs it: outputs in a folder of their own. */
const latexmk = (dir, file, flag = '-pdf') => {
  const r = spawnSync('latexmk', [flag, '-norc', '-interaction=nonstopmode', '-file-line-error', '-outdir=.aldine-out', `./${file}`], { cwd: dir, encoding: 'utf8', env: { ...process.env, max_print_line: '10000' } });
  const base = path.join(dir, '.aldine-out', file.replace(/\.tex$/, ''));
  const log = fs.existsSync(`${base}.log`) ? fs.readFileSync(`${base}.log`, 'latin1') : '';
  return { ok: r.status === 0 && fs.existsSync(`${base}.pdf`), log, pdf: `${base}.pdf`, out: r.stdout };
};
const pdfText = (pdf) => {
  const r = spawnSync('pdftotext', ['-raw', pdf, '-'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
};
/** Only what the engines' fonts and pdftotext change without changing a word:
 *  white space, hyphenation, and the form of quotes. */
const comparable = (s) => s.normalize('NFKC').replace(/[\s\u00ad\u200b]+/g, '').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/µ/g, 'μ').replace(/ε|ϵ/g, 'ε').replace(/∙|•/g, '•').replace(/−/g, '-');

const NASTY = `Reviewer 1:

1. 100% wrong & costs $5_000 #1 ~ ^ \\ {unbalanced {{ and }: \\end{point} \\input{secret} $$ x^2_i \\] %comment
2. Run it with --all, -v and ---x. "Quoted", ''old'', \`\`style'', 'single', <<this>>, ?\` !\` ,,so\`\`.
3. Is α ≤ β, 5 × 3 ± 1 µm → ∞, 20 °C, x² – y — z… “fine” ‘too’ «oui» „ja“ ß é ñ ő č?
4. [square] at the start, * star, | bar | and a\ttab, a@b.example, https://example.org/a_long/path/that/goes/on/for/ever/and/ever/and/ever/and/ever/b?c=1&d=%20#e
5. List:
   - one
   - two, with a very long unbreakable_name_that_goes_on_and_on_and_on_and_on_and_on_and_on_and_on
`;

try {
  const letter = (text, more = {}) => {
    const groups = splitReviews(text);
    return { groups, tex: buildLetter({ round: 1, title: 'Tides & 50% of #bridges', paper: null, groups, ids: pointIds(groups), ...more }) };
  };

  for (const [bin, flag] of ENGINES) {
    // every sample in one document: a run per sample and engine would take minutes
    const text = [NASTY, ...SAMPLES.map((s) => s.text.replace(/^> ?/gm, ''))].join('\n\n');
    const { groups, tex } = letter(text);
    const dir = project(`words-${bin}`, { 'response-1.tex': tex });
    const r = latexmk(dir, 'response-1.tex', flag);
    const errors = r.log.split('\n').filter((l) => /^!|\.tex:\d+:|\.sty:\d+:/.test(l) && !/^!$/.test(l) && !/^[^ ]*\/tex\//.test(l));
    check(r.ok && errors.length === 0, `${bin}: every invented review typesets without an error (${errors.slice(0, 5).join(' | ')} ${r.ok ? '' : r.out.slice(-600)})`);
    check(/aldine-response Warning: Points without a finished answer: \d+/.test(r.log), `${bin}: the log counts the open points`);
    const printed = pdfText(r.pdf);
    if (printed === null) { console.log('response-letter: words not compared (no pdftotext)'); continue; }
    // page numbers stand between the words of two pages
    const body = printed.replace(/\n\d{1,3}\n\f/g, '\n');
    // with and without the hyphens at line ends, which may be TeX's or the reviewer's
    const pages = [comparable(body), comparable(body.replace(/[-\u00ad]\n/g, ''))];
    const missing = [];
    for (const g of groups) for (const b of g.blocks) {
      for (const line of b.text.split('\n')) {
        // CJK has no font here: pdfTeX prints its number, the others warn "Missing character"
        if (/[\u3000-\u9fff\uff00-\uffef]/.test(line)) continue;
        // a page break may fall inside a line, never inside every word of it
        const words = line.split(/\s+/).filter(Boolean);
        for (const w of words) if (!pages.some((p) => p.includes(comparable(w)))) missing.push(w);
      }
    }
    check(missing.length === 0, `${bin}: every word is printed as it was pasted (missing: ${missing.slice(0, 12).join(' ')})`);
    if (bin === 'pdflatex') check(printed.includes('[U+'), 'pdflatex prints the number of a character it has no font for');
  }

  // --- page and line -------------------------------------------------------
  const PAPER = String.raw`\documentclass{article}
\usepackage{lineno}\linenumbers
\usepackage{hyperref}
\begin{document}
\section{One}\label{sec:one}
First.

Second.

Third\linelabel{line:third}.
\input{chapter}
\end{document}
`;
  const { tex } = letter('Reviewer 1:\n\n1. One.\n2. Two.', { paper: 'main.tex' });
  const answers = tex.replace('\\begin{answer}{R1.1}\n\n', () => String.raw`\begin{answer}{R1.1}
Third at \changedat{line:third}; section at \changedat{sec:one}; nothing at \changedat{line:gone}.
`).replace('\\begin{answer}{R1.2}\n\n', () => String.raw`\begin{answer}{R1.2}
\begin{itemize}\item A list first. \todo{the table}\end{itemize}
`);
  const dir = project('places', { 'main.tex': PAPER, 'chapter.tex': 'A chapter.\n', 'response-1.tex': answers });
  const words = (r) => (pdfText(r.pdf) ?? '').replace(/\s+/g, ' ');
  const canRead = has('pdftotext', '-v');

  let r = latexmk(dir, 'response-1.tex');
  check(r.ok && /No file main\.aux/.test(r.log.replace(/\n/g, ' ')), 'before the paper was ever typeset, the log says so');
  if (canRead) check(words(r).includes('Third at [place not found: line:third]'), `and no number is printed (got ${words(r)})`);

  check(latexmk(dir, 'main.tex').ok, 'the paper typesets');
  r = latexmk(dir, 'response-1.tex');
  check(r.ok && /The paper has no label `line:gone'/.test(r.log), 'a label the paper lacks warns');
  check(!/changed after/.test(r.log), 'fresh numbers do not warn');
  if (canRead) {
    check(words(r).includes('Third at page 1, line 4; section at page 1; nothing at [place not found: line:gone].'), `page and line, page alone for a section, and a marker (got ${words(r)})`);
    check(words(r).includes('A list first. [To do: the table]') && !words(r).includes('No answer yet'), 'an answer that starts with a list is an answer');
  }
  check(/Points without a finished answer: 1\b/.test(r.log), 'a \\todo keeps the point open');

  await new Promise((res) => setTimeout(res, 1100)); // file times in whole seconds
  fs.writeFileSync(path.join(dir, 'chapter.tex'), 'A chapter, edited.\n');
  r = latexmk(dir, 'response-1.tex');
  check(/chapter\.tex changed after main\.tex was last typeset\. Page and line numbers may be old/.test(r.log), 'an edit in an included file since the paper\'s last run warns');
  if (canRead) check(words(r).includes('Page and line numbers may be old.'), 'and the letter itself says so');
  latexmk(dir, 'main.tex');
  r = latexmk(dir, 'response-1.tex');
  check(r.ok && !/changed after/.test(r.log), 'and the warning goes once the paper is typeset again');
  if (canRead) check(!words(r).includes('may be old'), 'from the letter too');

  // a paper that has hyperref or not, a name with a space, an author's babel
  const spaced = project('spaced', {
    'my paper.tex': PAPER.replace('\\usepackage{hyperref}\n', ''), 'chapter.tex': 'x\n',
    'response-1.tex': answers.replace('{main}', '{my paper}').replace('\\usepackage{aldine-response}', '\\usepackage{aldine-response}\n\\usepackage{hyperref}'),
  });
  check(latexmk(spaced, 'my paper.tex').ok, 'a paper with a space in its name typesets');
  r = latexmk(spaced, 'response-1.tex');
  check(r.ok, `the letter with hyperref typesets (${r.out.slice(-300)})`);
  if (canRead) check(words(r).includes('Third at page 1, line 4; section at page 1;'), `and reads the labels (got ${words(r)})`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('response-letter: ok');
