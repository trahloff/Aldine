/**
 * Which project files a typeset read, from latexmk's records (submission.ts):
 * the .fls TeX writes and the .fdb_latexmk that names bibtex's and biber's
 * databases. Paths come relative to the main file's folder or absolute in
 * the compiler's view of the volume.
 */
import { eq } from './assert.mjs';
import { readRecords } from '../src/submission.ts';

const fls = `PWD /data/submission-work/ab12
INPUT /usr/local/texlive/2025/texmf-dist/tex/latex/base/article.cls
INPUT ./main.tex
INPUT ./main.tex
OUTPUT .aldine-out/main.log
INPUT sections/intro.tex
INPUT /data/submission-work/ab12/figures/plot.pdf
INPUT .aldine-out/main.aux
INPUT .aldine-out/main.bbl
INPUT ../outside.tex
`;
const fdb = `# Fdb version 4
["bibtex main"] 1702000000 ".aldine-out/main.aux" ".aldine-out/main.bbl" "main" 1702000001 0
  ".aldine-out/main.aux" 1702000000 120 abc "pdflatex"
  "refs.bib" 1702000000 900 def ""
  "/usr/local/texlive/2025/texmf-dist/bibtex/bst/base/plain.bst" 1 2 3 ""
  (generated)
  ".aldine-out/main.bbl"
["pdflatex"] 1702000000 "main.tex" ".aldine-out/main.pdf" "main" 1702000001 0
  "main.tex" 1 2 3 ""
  "styles/local.sty" 1 2 3 ""
  (generated)
  ".aldine-out/main.pdf"
`;
eq([...readRecords(fls, fdb, '.')].sort(), ['figures/plot.pdf', 'main.tex', 'refs.bib', 'sections/intro.tex', 'styles/local.sty'],
  'project files from both records; TeX\'s own, the output folder and paths outside the project drop out');

const sub = `PWD /data/submission-work/cd34/paper
INPUT ./main.tex
INPUT ../shared/macros.tex
INPUT /data/submission-work/cd34/shared/logo.png
INPUT figs/a.png
`;
eq([...readRecords(sub, '', 'paper')].sort(), ['paper/figs/a.png', 'paper/main.tex', 'shared/logo.png', 'shared/macros.tex'],
  'a main file in a folder: paths resolve from that folder, and up out of it into the project');

eq([...readRecords('INPUT /data/x/main.tex\n', '', '.')], [], 'without a PWD line absolute paths cannot be placed and are dropped');

console.log('submission records: ok');
