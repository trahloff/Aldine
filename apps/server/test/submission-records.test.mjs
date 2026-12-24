/**
 * Which project files a typeset read, from latexmk's records (submission.ts):
 * the .fls TeX writes and the .fdb_latexmk that names bibtex's and biber's
 * databases. Paths come relative to the main file's folder or absolute in
 * the compiler's view of the volume.
 */
import { eq, check } from './assert.mjs';
import { readRecords } from '../src/submission.ts';
import { cleanFiles } from '../src/hiddentext.ts';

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

// ---- which kept files are cleaned (cleanFiles) ----
const files = {
  'main.tex': Buffer.from('\\lstinputlisting{code/run.tex}\n\\input{ch.ltx}\nA % c\n'),
  'ch.ltx': Buffer.from('B % c\n'),
  'fig.tikz': Buffer.from('\\draw (0,0); % c\n'),
  'code/run.tex': Buffer.from('% printed as it is\n'),
  'latin.tex': Buffer.from('Gr\xfc\xdfe % c\n', 'latin1'),
  'refs.bib': Buffer.from('@misc{a, note={50% off}}\n'),
  'my.sty': Buffer.from('% package\n'),
  'data.csv': Buffer.from('1,2 % 3\n'),
  'pic.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]),
};
const { cleaned, stats } = cleanFiles(files, Object.keys(files), '.');
const text = (f) => cleaned[f].toString('latin1');
eq(text('ch.ltx'), 'B\n', '.ltx is TeX and is cleaned');
eq(text('fig.tikz'), '\\draw (0,0);\n', '.tikz too');
eq(text('code/run.tex'), '% printed as it is\n', 'a file \\lstinputlisting prints is never cleaned, whatever its extension');
check(cleaned['latin.tex'].equals(Buffer.from('Gr\xfc\xdfe\n', 'latin1')), 'a Latin-1 file is cleaned and its other bytes stay as they were');
for (const f of ['refs.bib', 'my.sty', 'data.csv']) check(cleaned[f].equals(files[f]), `${f} keeps its bytes`);
eq(stats.uncleaned.sort(), ['code/run.tex', 'data.csv', 'my.sty', 'refs.bib'], 'and the text files left as they are are listed; pictures are not');

// ---- a note command the paper's own package defines ----
const own = {
  'main.tex': Buffer.from('\\usepackage{notes}\nTea \\todo{Ada}{SECRET} is hot.\n\\input{b}\n'),
  'b.tex': Buffer.from('One\n\\todo later\n'),
  'notes.sty': Buffer.from('\\newcommand{\\todo}[2]{\\textbf{#1: #2}}\n'),
};
const o = cleanFiles(own, Object.keys(own), '.');
eq(o.cleaned['main.tex'].toString(), '\\usepackage{notes}\nTea is hot.\n\\input{b}\n', 'the note goes with both arguments');
eq(o.stats.notesLeft, [{ file: 'b.tex', line: 2, command: '\\todo' }], 'one that stays is named by file and line');

console.log('submission records: ok');
