/**
 * The export for submission with every file at the top level (flatten.ts):
 * which paths are rewritten, command by command, how files are named, and,
 * where TeX is installed, that the ZIP typesets to the same text.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { cleanFiles, shiftsWithout, withoutTexts } from '../src/hiddentext.ts';
import { flatNames, flattenFiles, flattenInWorker, pdfWithoutPaths } from '../src/flatten.ts';

const flatten = (files, root = 'main.tex') => {
  const r = flattenFiles(Object.fromEntries(Object.entries(files).map(([f, t]) => [f, Buffer.from(t)])), root);
  return { ...r, text: Object.fromEntries(Object.entries(r.files).map(([f, b]) => [f, b.toString()])) };
};
/** The main file's line `tex` after the move, in a project that also has `others`. */
const line = (tex, others, extra = {}) => flatten({ 'main.tex': tex, ...Object.fromEntries(others.map((f) => [f, 'x'])), ...extra }).text['main.tex'];

// ---- one command at a time
for (const [before, others, after] of [
  ['\\input{sections/intro}', ['sections/intro.tex'], '\\input{intro}'],
  ['\\input{sections/intro.tex}', ['sections/intro.tex'], '\\input{intro.tex}'],
  ['\\input sections/intro\nText', ['sections/intro.tex'], '\\input intro\nText'],
  ['\\input{./sections/intro}', ['sections/intro.tex'], '\\input{intro}'],
  ['\\input{"my parts/the intro"}', ['my parts/the intro.tex'], '\\input{the-intro}'],
  ['\\include{sections/intro}\\includeonly{sections/intro, sections/end}', ['sections/intro.tex', 'sections/end.tex'], '\\include{intro}\\includeonly{intro, end}'],
  ['\\includegraphics{figures/plot}', ['figures/plot.pdf'], '\\includegraphics{plot}'],
  ['\\includegraphics[width=\\textwidth]{figures/plot.png}', ['figures/plot.png'], '\\includegraphics[width=\\textwidth]{plot.png}'],
  ['\\includegraphics*[1,2][3,4]{figures/plot.png}', ['figures/plot.png'], '\\includegraphics*[1,2][3,4]{plot.png}'],
  ['\\includegraphics<2>[width=3cm]{figures/plot}', ['figures/plot.png'], '\\includegraphics<2>[width=3cm]{plot}'],
  ['\\includegraphics{ {my figures/a plot.v2} }', [], '\\includegraphics{ {my figures/a plot.v2} }'],
  ['\\includegraphics{my figures/a plot.v2.png}', ['my figures/a plot.v2.png'], '\\includegraphics{a-plot-v2.png}'],
  ['\\includegraphics{my figures/a plot.v2}', ['my figures/a plot.v2.png'], '\\includegraphics{a-plot-v2}'],
  ['\\includegraphics{abbildungen/größe}', ['abbildungen/größe.pdf'], '\\includegraphics{gro-e}'],
  ['\\graphicspath{{figures/}{pics/}}\\includegraphics{plot}', ['pics/plot.pdf'], '\\graphicspath{{./}}\\includegraphics{plot}'],
  ['\\graphicspath{{\\figs/}}\\includegraphics{plot}', ['pics/plot.pdf'], '\\graphicspath{{./}}\\includegraphics{plot}'],
  ['\\epsfig{figure=figures/plot.eps,width=2cm}', ['figures/plot.eps'], '\\epsfig{figure=plot.eps,width=2cm}'],
  ['\\begin{overpic}[scale=1]{figures/plot}\\end{overpic}', ['figures/plot.pdf'], '\\begin{overpic}[scale=1]{plot}\\end{overpic}'],
  ['\\includepdf[pages=-]{forms/a.pdf}', ['forms/a.pdf'], '\\includepdf[pages=-]{a.pdf}'],
  ['\\includepdfmerge{forms/a.pdf,1,forms/b.pdf,2-3}', ['forms/a.pdf', 'forms/b.pdf'], '\\includepdfmerge{a.pdf,1,b.pdf,2-3}'],
  ['\\bibliographystyle{bst/own}\\bibliography{refs/a, refs/b}', ['bst/own.bst', 'refs/a.bib', 'refs/b.bib'], '\\bibliographystyle{own}\\bibliography{a, b}'],
  ['\\addbibresource[label=x]{refs/a.bib}', ['refs/a.bib'], '\\addbibresource[label=x]{a.bib}'],
  ['\\import{sections/}{intro}', ['sections/intro.tex'], '\\import{./}{intro}'],
  ['\\subimport{sections/}{intro.tex}', ['sections/intro.tex'], '\\subimport{./}{intro.tex}'],
  ['\\subfile{sections/intro}', ['sections/intro.tex'], '\\subfile{intro}'],
  ['\\documentclass[a4paper]{cls/own}\\usepackage{amsmath,sty/own}', ['cls/own.cls', 'sty/own.sty'], '\\documentclass[a4paper]{own}\\usepackage{amsmath,own}'],
  ['\\lstinputlisting[language=C]{code/run.c}', ['code/run.c'], '\\lstinputlisting[language=C]{run.c}'],
  ['\\inputminted[linenos]{python}{code/run.py}', ['code/run.py'], '\\inputminted[linenos]{python}{run.py}'],
  ['\\verbatiminput{code/run.c}', ['code/run.c'], '\\verbatiminput{run.c}'],
  ['\\addplot table[x=a,y=b] {data/run.csv};', ['data/run.csv'], '\\addplot table[x=a,y=b] {run.csv};'],
  ['\\input{refs/old.bbl}', ['refs/old.bbl'], '\\input{old.bbl}'],
  ['\\setmainfont{Own}[Path=fonts/, Extension=.otf]', ['fonts/Own.otf'], '\\setmainfont{Own}[Path=./, Extension=.otf]'],
  // the paper's own command that takes a path, and one that adds the folder
  ['\\newcommand{\\fig}[2]{\\includegraphics[width=#1]{#2}}\\fig{2cm}{figures/plot}', ['figures/plot.pdf'], '\\newcommand{\\fig}[2]{\\includegraphics[width=#1]{#2}}\\fig{2cm}{plot}'],
  // only the argument that is the path, not a caption that reads like the name
  ['\\newcommand{\\fig}[2]{\\includegraphics{#1} #2}\\fig{my figs/a plot}{a plot}', ['my figs/a plot.png'], '\\newcommand{\\fig}[2]{\\includegraphics{#1} #2}\\fig{a-plot}{a plot}'],
  ['\\newcommand{\\fig}[2][x]{\\includegraphics{#2}}\\fig[a plot]{my figs/a plot}', ['my figs/a plot.png'], '\\newcommand{\\fig}[2][x]{\\includegraphics{#2}}\\fig[a plot]{a-plot}'],
  ['\\input{%\nsections/intro%\n}', ['sections/intro.tex'], '\\input{%\nintro%\n}'],
  ['\\newcommand{\\fig}[1]{\\includegraphics{figures/#1}}\\fig{plot}', ['figures/plot.pdf'], '\\newcommand{\\fig}[1]{\\includegraphics{#1}}\\fig{plot}'],
  // nothing that is not a path changes
  ['% \\input{sections/intro}\n\\verb|\\input{sections/intro}| \\url{sections/intro}', ['sections/intro.tex'], '% \\input{sections/intro}\n\\verb|\\input{sections/intro}| \\url{sections/intro}'],
  ['\\begin{verbatim}\n\\input{sections/intro}\n\\end{verbatim}\n\\input{sections/intro}', ['sections/intro.tex'], '\\begin{verbatim}\n\\input{sections/intro}\n\\end{verbatim}\n\\input{intro}'],
  ['\\input{sections/missing}\\usepackage{graphicx}', ['sections/intro.tex'], '\\input{sections/missing}\\usepackage{graphicx}'],
]) eq(line(before, others), after, before);

// ---- paths inside other files count from the main file, or from the folder \import names
let r = flatten({
  'paper/main.tex': '\\input{../shared/macros}\\import{parts/}{one}\\subfile{subs/two}',
  'shared/macros.tex': '\\graphicspath{{../shared/pics/}}',
  'shared/pics/logo.png': 'x',
  'paper/parts/one.tex': '\\input{more}\\includegraphics{pics/a}\\subimport{deep/}{three}',
  'paper/parts/more.tex': 'more',
  'paper/parts/pics/a.png': 'a of one',
  'paper/parts/deep/three.tex': '\\includegraphics{pics/a}',
  'paper/parts/deep/pics/a.png': 'a of three',
  'paper/subs/two.tex': '\\documentclass[../main]{subfiles}\\begin{document}\\includegraphics{b}\\end{document}',
  'paper/subs/b.png': 'b',
  'paper/main.bbl': 'bbl',
}, 'paper/main.tex');
eq(r.root, 'main.tex', 'a main file in a folder comes to the top');
eq(r.text['main.tex'], '\\input{macros}\\import{./}{one}\\subfile{two}', 'its paths, up out of its folder too');
eq(r.names['paper/main.bbl'], 'main.bbl', 'its bibliography stays beside it');
const of = (project) => r.text[r.names[project]];
eq(of('paper/parts/one.tex'), `\\input{more}\\includegraphics{${r.names['paper/parts/pics/a.png'].slice(0, -4)}}\\subimport{./}{three}`, 'an imported file');
eq(of('paper/parts/deep/three.tex'), `\\includegraphics{${r.names['paper/parts/deep/pics/a.png'].slice(0, -4)}}`, 'one that imports from its own folder');
eq(of('paper/subs/two.tex'), '\\documentclass[main]{subfiles}\\begin{document}\\includegraphics{b}\\end{document}', 'a subfile');
eq([of('paper/parts/pics/a.png'), of('paper/parts/deep/pics/a.png')], ['a of one', 'a of three'], 'files of the same name stay two files, each where it is meant');

// ---- names
r = flatten({ 'main.tex': '\\input{a/Plot}\\includegraphics{b/plot}\\includegraphics{c/plot.png}\\bibliography{main}\\input{x/aux}', 'a/Plot.tex': 'tex', 'b/plot.pdf': 'pdf', 'c/plot.png': 'png', 'main.bib': 'bib', 'x/aux.tex': 'aux' });
const names = Object.values(r.names);
eq(new Set(names.map((n) => n.toLowerCase().replace(/\.[^.]*$/, ''))).size, names.length, `no two names differ in case or extension only: ${names}`);
check(!names.includes('aux.tex'), 'a name Windows reserves is not used');
check(r.text['main.tex'].includes(`\\includegraphics{${r.names['b/plot.pdf'].slice(0, -4)}}\\includegraphics{${r.names['c/plot.png']}}`), 'and each place names its file');
eq(names.every((n) => /^[A-Za-z0-9_-]+\.[a-z]+$/.test(n)), true, 'letters, digits, - and _, one period');
eq([...flatNames(['main.tex', 'styles/own.v1.sty', 'data/run 1.csv'], 'main.tex', new Set())].map(([, n]) => n).sort(), ['main.tex', 'own.v1.sty', 'run 1.csv'], 'a file no rewritten path names keeps its name');

// ---- a path a macro builds stays and is named by its line in the project
const source = '% \\includegraphics{\\figs/a}\n\\newcommand{\\figs}{figures}\n\n\\includegraphics{\\figs/a}\n';
r = flattenFiles({ 'main.tex': Buffer.from(source.split('\n').slice(1).join('\n')), 'figures/a.png': Buffer.from('x') }, 'main.tex', { 'main.tex': Buffer.from(source) });
eq(r.places, [{ file: 'main.tex', line: 4, command: '\\includegraphics', path: '\\figs/a' }], 'the path, its command and its line');
r = flatten({ 'main.tex': '\\newcommand{\\logo}{figures/a.png}\n\\mine{\\logo}\n% figures/a.png\n\\verb|figures/a.png|\\url{figures/a.png}\n\\begin{verbatim}\nfigures/a.png\n\\end{verbatim}\n', 'figures/a.png': 'x' });
eq([r.places, r.mentions], [[], [{ file: 'main.tex', line: 1, command: '\\logo', path: 'figures/a.png' }]], 'other places are a list of their own, without comments and what is printed as it is');

{
  // the lines count in the project, whatever was taken out before
  const files = { 'main.tex': Buffer.from('\\newif\\ifn\\newcommand\\own[1]{\\ifn#1\\fi}% why\n% \\input{\\d/a}\n\\begin{document}\n\\own{one\n\\input{\\d/a}\ntwo}\n\\iffalse\n\\input{\\d/a}\n\\fi\n\\todo{\\input{\\d/a}\n}\nText \\input{\\d/a} and\r\n\n\\input{\\d/a}\n\\end{document}\n') };
  const c = cleanFiles(files, ['main.tex'], '.');
  const notes = c.hidden.filter((h) => h.command === '\\own');
  eq(notes.length, 1, 'the note is found');
  const shorter = withoutTexts(c.cleaned, notes);
  const places = (f, s) => flattenFiles({ ...f, 'd/a.tex': Buffer.from('a') }, 'main.tex', files, s).places.map((p) => p.line);
  eq(places(c.cleaned, c.shifts), [5, 12, 14], 'after cleaning');
  eq(places(shorter, shiftsWithout(c.shifts, c.cleaned, notes)), [12, 14], 'and after a hidden note with the same path went');
}

// ---- a file that keeps its name keeps its umlauts
r = flatten({ 'main.tex': '\\usepackage{stile/größe}', 'stile/größe.sty': 'x', 'daten/maße.csv': 'x' });
eq([Object.keys(r.files).sort(), r.text['main.tex']], [['größe.sty', 'main.tex', 'maße.csv'], '\\usepackage{größe}'], 'names in UTF-8');

// ---- a printed file keeps its text, bytes of any encoding stay
r = flattenFiles({ 'main.tex': Buffer.from('\\lstinputlisting{code/run.tex}Gr\xfc\xdfe \\input{s/a}\r\n', 'latin1'), 'code/run.tex': Buffer.from('\\input{s/a}'), 's/a.tex': Buffer.from('a') }, 'main.tex');
eq([r.files['run.tex'].toString(), r.files['main.tex'].toString('latin1')], ['\\input{s/a}', '\\lstinputlisting{run.tex}Gr\xfc\xdfe \\input{a}\r\n'], 'a listing is not rewritten; Latin-1 and line ends stay');

// ---- hostile text ends in time
const started = process.cpuUsage();
flatten({ 'main.tex': '\\input{'.repeat(20_000) + '\\newcommand{\\a}{'.repeat(2000), 's/a.tex': 'a' });
const spent = process.cpuUsage(started).user / 1000;
check(spent < 15_000, `unclosed braces take ${spent} ms`);

const worker = await flattenInWorker({ 'main.tex': Buffer.from('\\input{s/a}'), 's/a.tex': Buffer.from('a') }, 'main.tex', {});
eq(worker.files['main.tex'].toString(), '\\input{a}', 'the same off the event loop');

eq(pdfWithoutPaths(Buffer.from('1 0 obj\n<< /PTEX.FileName (./figures/a\\).pdf)\n/X 1 >>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /ID [<AB> <CD>] >>\nstartxref\n77\n')),
  pdfWithoutPaths(Buffer.from('1 0 obj\n<< /PTEX.FileName (./a.pdf)\n/X 1 >>\nendobj\nxref\n0 1\n0000000009 65535 f \ntrailer\n<< /ID [<EF> <01>] >>\nstartxref\n8\n')), 'file names, /ID and offsets do not count');
check(pdfWithoutPaths(Buffer.from('1 0 obj\n(a)\nendobj\n')) !== pdfWithoutPaths(Buffer.from('1 0 obj\n(b)\nendobj\n')), 'what is on the page does');

{
  // a document can put any bytes into its PDF, and this runs on the event loop
  const many = Buffer.from(`${'\n1 0 obj <</Type/XRef>>'.repeat(5000)}endstreamX\nendstream\nendobj\n`);
  const before = process.cpuUsage();
  pdfWithoutPaths(many);
  check(process.cpuUsage(before).user < 2_000_000, `a PDF full of /Type/XRef takes ${process.cpuUsage(before).user / 1000} ms`);
}

// ---- the export itself, typeset
const has = (cmd, ...a) => spawnSync(cmd, a).status === 0;
if (!has('latexmk', '-v') || !has('kpsewhich', 'hyperref.sty') || !has('kpsewhich', 'listings.sty')) {
  console.log('submission flat: no TeX here; the typeset checks are skipped');
  process.exit(0);
}
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-flat-')));
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), ALDINE_DATASTORE: 'json', COMPILER_URL: `http://127.0.0.1:${port}` });
delete process.env.AUTH_ENABLED;
fs.mkdirSync(process.env.DATA_DIR);
const compiler = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, PORT: String(port), COMPILE_SANDBOX: 'off' } });
try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((w) => setTimeout(w, 100)); } }
  const { initDb } = await import('../src/db/index.ts');
  await initDb();
  const store = await import('../src/store.ts');
  const { unzip } = await import('../src/unzip.ts');
  const { startSubmission } = await import('../src/submission.ts');

  /** A picture of `w` by 2 pixels, so that a mix-up of two shows on the page. */
  const png = (w) => {
    const chunk = (type, data) => { const b = Buffer.concat([Buffer.from(type), data]); const n = Buffer.alloc(4); n.writeUInt32BE(data.length); const c = Buffer.alloc(4); c.writeUInt32BE(zlib.crc32(b)); return Buffer.concat([n, b, c]); };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(2, 4); head[8] = 8; head[9] = 2;
    return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.alloc((1 + 3 * w) * 2))), chunk('IEND', Buffer.alloc(0))]);
  };
  /** A one-page PDF, which pdfTeX notes the file name of. */
  const pdf = (() => {
    const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 50 50]/Contents 4 0 R/Resources<</ProcSet[/PDF]>>>>', '<</Length 15>>\nstream\n5 5 20 20 re f\n\nendstream'];
    let out = '%PDF-1.4\n';
    const at = objects.map((o, i) => { const n = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; });
    return Buffer.from(`${out}xref\n0 5\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size 5/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF\n`);
  })();
  const paper = (more = '') => ({
    'paper/main.tex': String.raw`\documentclass{../styles/tea}
\usepackage{graphicx,listings,hyperref,pdfpages,../styles/cups}
\graphicspath{{figures/}}\lstset{columns=fullflexible}
\newif\ifnotes
\newcommand{\own}[1]{\ifnotes#1\fi}
\begin{document}
\tableofcontents
\include{sections/intro}
\input{sections/results.tex}
\includegraphics[width=2cm]{pot}
\includegraphics[width=2cm]{other/Pot.png}
\includegraphics{../shared/a cup.png}
\includegraphics{figures/shape}
\lstinputlisting{code/brew.tex}
\includepdf{figures/shape.pdf}
Tea.\own{SECRET ask the cook} See \cite{leaf} and \ref{sec:intro}.
${more}\bibliographystyle{bst/plainer}
\bibliography{refs/tea}
\end{document}
`,
    'styles/tea.cls': '\\ProvidesClass{../styles/tea}\n\\LoadClass{article}\n',
    'styles/cups.sty': '\\ProvidesPackage{../styles/cups}\n\\newcommand{\\cupsize}{two decilitres}\n',
    'paper/bst/plainer.bst': fs.readFileSync(spawnSync('kpsewhich', ['plain.bst']).stdout.toString().trim(), 'latin1'),
    'paper/sections/intro.tex': '\\section{Introduction}\\label{sec:intro}\nA cup holds \\cupsize. % SECRET-COMMENT\n',
    'paper/sections/results.tex': '\\section{Results}\nThe pot stays warm.\n\\input{sections/more/intro}\n',
    'paper/sections/more/intro.tex': 'Another file called intro.\n',
    'paper/code/brew.tex': '\\input{sections/intro} % printed as it is\n',
    'paper/refs/tea.bib': '@book{leaf, author={Ada Leaf}, title={On Tea}, year={1999}, publisher={Kettle}}\n',
  });
  const project = async (name, files, engine) => {
    const meta = await store.createProject(name, files);
    const dir = store.branchDir(meta.id, 'main');
    for (const [f, b] of [['paper/figures/pot.png', png(3)], ['paper/other/Pot.png', png(9)], ['shared/a cup.png', png(5)], ['paper/figures/shape.pdf', pdf]]) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), b); }
    await store.updateMeta(meta.id, (m) => ({ ...m, rootFile: 'paper/main.tex', ...(engine ? { engine } : {}) }));
    return meta.id;
  };
  const run = async (id, opts) => {
    const job = startSubmission(id, 'main', opts, 'someone');
    await job.done;
    eq(job.state, 'done', `the export finishes (${job.error ?? ''})`);
    return { summary: job.summary, zip: unzip(fs.readFileSync(path.join(store.branchDir(id, 'main'), job.rel))) };
  };
  /** The words of the PDF a ZIP gives, typeset on its own. */
  const words = (zip, root, engine) => {
    const dir = fs.mkdtempSync(path.join(tmp, 'zip-'));
    for (const [f, b] of Object.entries(zip)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), b); }
    const t = spawnSync('latexmk', ['-norc', '-cd', '-interaction=nonstopmode', '-halt-on-error', engine === 'xelatex' ? '-xelatex' : engine === 'lualatex' ? '-lualatex' : '-pdf', root], { cwd: dir, encoding: 'utf8' });
    eq(t.status, 0, `the ZIP typesets on its own: ${t.stdout?.slice(-600)}`);
    return spawnSync('pdftotext', ['-layout', path.join(dir, root.replace(/\.tex$/, '.pdf')), '-'], { encoding: 'utf8' }).stdout;
  };

  const engines = [[undefined, 'pdflatex'], ['xelatex', 'xelatex'], ['lualatex', 'lualatex']].filter(([, exe]) => has(exe, '--version'));
  for (const [engine] of engines) {
    const name = engine ?? 'pdflatex';
    const id = await project(`Tea ${name}`, paper(), engine);
    const status = () => spawnSync('git', ['status', '--porcelain'], { cwd: store.branchDir(id, 'main'), encoding: 'utf8' }).stdout;
    const folders = await run(id, {});
    const after = status();
    eq(folders.summary.flat, undefined, `${name}: not asked for, not mentioned`);
    check(folders.summary.files.includes('paper/sections/intro.tex'), `${name}: without the option the folders stay`);
    const { summary, zip } = await run(id, { flat: true });
    eq([summary.flat.made, summary.flat.reason], [true, undefined], `${name}: made (${JSON.stringify(summary.flat)})`);
    eq(Object.keys(zip).sort(), summary.files, `${name}: the list is what is in the ZIP`);
    eq(summary.files.filter((f) => f.includes('/')), [], `${name}: no folders`);
    eq(summary.files.length, folders.summary.files.length, `${name}: as many files as with folders`);
    eq([summary.bbl, summary.unprinted, summary.omitted], ['main.bbl', [{ file: 'paper/main.tex', line: 16, command: '\\own' }], folders.summary.omitted], `${name}: the lists name places in the project`);
    check(!Object.values(zip).some((b) => b.toString('latin1').includes('SECRET')), `${name}: comments and hidden notes are gone`);
    check(summary.flat.renamed.some((x) => x.from === 'paper/sections/more/intro.tex' && x.to !== 'intro.tex'), `${name}: two files called intro`);
    if (has('pdftotext', '-v')) {
      const text = words(zip, 'main.tex', engine);
      eq(text, words(folders.zip, 'paper/main.tex', engine), `${name}: the flat ZIP gives the text the one with folders gives`);
      for (const w of ['two decilitres', 'Another file called intro', 'Ada Leaf', 'printed as it is']) check(text.includes(w), `${name}: ${w}`);
    }
    eq([status(), fs.readFileSync(path.join(store.branchDir(id, 'main'), 'paper/main.tex'), 'utf8')], [after, paper()['paper/main.tex']], `${name}: the project is as it was`);
  }

  // ---- \import and \subfile, where the paths count from the file's own folder
  if (has('kpsewhich', 'import.sty') && has('kpsewhich', 'subfiles.cls')) {
    const parts = paper('\\import{parts/}{one}\n\\subfile{subs/two}\n');
    parts['paper/main.tex'] = parts['paper/main.tex'].replace('hyperref,', 'hyperref,import,subfiles,');
    parts['paper/parts/one.tex'] = 'First part. \\input{more}\\subimport{deep/}{more}\n';
    parts['paper/parts/more.tex'] = 'More of the first.\n';
    parts['paper/parts/deep/more.tex'] = 'More from below.\n';
    parts['paper/subs/two.tex'] = '\\documentclass[../main]{subfiles}\n\\begin{document}\nSecond part. \\input{three}\n\\end{document}\n';
    parts['paper/subs/three.tex'] = 'Its own third.\n';
    const { summary, zip } = await run(await project('Parts', parts), { flat: true });
    eq([summary.flat.made, summary.flat.reason, summary.files.filter((f) => f.includes('/'))], [true, undefined, []], `parts: made (${JSON.stringify(summary.flat)})`);
    if (has('pdftotext', '-v')) { const text = words(zip, 'main.tex').replace(/\s+/g, ' '); for (const w of ['More of the first', 'More from below', 'Second part', 'Its own third']) check(text.includes(w), `parts: ${w}`); }
    console.log('submission flat: \\import and \\subfile typeset');
  } else console.log('submission flat: no import.sty and subfiles.cls here; their typeset is skipped');

  // ---- a path only TeX can work out: the ZIP keeps its folders and says why
  const built = await run(await project('Built', paper('\\newcommand{\\pics}{figures}\n\\includegraphics{\\pics/shape}\n')), { flat: true });
  eq([built.summary.flat.made, built.summary.flat.renamed, built.summary.flat.places], [false, [], [{ file: 'paper/main.tex', line: 18, command: '\\includegraphics', path: '\\pics/shape' }]], 'refused, with the path and its line');
  check(/does not typeset/.test(built.summary.flat.reason), `the reason: ${built.summary.flat.reason}`);
  check(built.summary.files.includes('paper/figures/shape.pdf') && !!built.zip['paper/sections/intro.tex'], 'and the ZIP with folders is there');
  // no error, another text: \IfFileExists takes its other branch
  const quiet = await run(await project('Quiet', paper('\\newcommand{\\pics}{figures}\n\\IfFileExists{\\pics/shape.pdf}{warm}{cold}\n')), { flat: true });
  eq([quiet.summary.flat.made, quiet.summary.flat.reason, quiet.summary.flat.places[0].path], [false, 'Without folders the PDF is not the same.', '\\pics/shape.pdf'], 'a PDF that differs is refused too');
  // ---- \include from more than one folder
  const chapters = paper('\\include{parts/one}\n\\include{appendix/deep/two}\n');
  Object.assign(chapters, { 'paper/parts/one.tex': 'Part one.\n', 'paper/appendix/deep/two.tex': 'Part two.\n' });
  const several = await run(await project('Chapters', chapters), { flat: true });
  eq([several.summary.flat.made, several.summary.files.includes('two.tex')], [true, true], '\\include from three folders');
} finally {
  compiler.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
console.log('submission flat: ok');
process.exit(0);
