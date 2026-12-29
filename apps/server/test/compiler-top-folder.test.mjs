/**
 * A paper in paper/main.tex whose paths count from the project's top folder
 * ("paper/sections/intro"), as arXiv typesets it, typesets here too: with each
 * engine, its pictures, styles, bibliography and EPS. A file in
 * the main file's own folder still comes before one of the same name on top,
 * a paper that typesets without this is left as it was, and nothing outside
 * the project comes in. SyncTeX and the error rows name the right files. The
 * second half needs TeX.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-top-folder-')));
const put = (id, files) => { for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(data, id, f)), { recursive: true }); fs.writeFileSync(path.join(data, id, f), t); } return path.join(data, id); };

// ---- what a run did not find, and whether the top folder has it (no TeX) ----
const top = createRequire(import.meta.url)('../../compiler/topfolder.js');
{
  const out = put('logs', { 'main.log': '' });
  fs.writeFileSync(path.join(out, 'main.log'), [
    'paper/main.tex:3: LaTeX Error: File `paper/one.tex\' not found.', "! Package pdftex.def Error: File `./f/a.png' not found: using draft setting.",
    '! Package Listings Error: File `code/a(.py)\' not found.', 'No file paper/two.tex.', 'No file main.bbl.', 'No file main.aux.',
    '! LaTeX Error: File `/etc/passwd\' not found.',
  ].join('\n'));
  fs.writeFileSync(path.join(out, 'main.blg'), "I couldn't open database file paper/refs.bib\n");
  eq(top.missing(out, 'main', "Reason: I am configured only to use bibtex/biber if all .bib files exist,\nbut the following didn't:\n  b/x.bib\n"),
    ['paper/one.tex', './f/a.png', 'code/a.py', 'paper/two.tex', 'paper/refs.bib', 'b/x.bib'], 'names in the logs; not what the run writes itself, and no absolute path');
  const dir = put('wanted', { 'paper/one.tex': '', 'paper/f/a.png': '', 'paper/main.tex': '\\input{paper/one}\\graphicspath{{plots/}{paper/f/}}' });
  put('elsewhere', { 'secret.tex': '' });
  eq(top.wanted(dir, ['paper/one', 'a', 'nowhere', '../elsewhere/secret', 'paper/../../elsewhere/secret.tex']), { names: ['paper/one', 'a'], signs: ['paper/one', 'paper/f/'] }, 'files of the project only, by their path or through \\graphicspath');
}

const has = (cmd, args = ['--version']) => spawnSync(cmd, args).status === 0;
if (!has('latexmk') || !has('pdflatex')) { console.log('compiler top folder: no TeX here, the rest is skipped'); fs.rmSync(data, { recursive: true, force: true }); process.exit(0); }

const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const compiler = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(port), COMPILE_SANDBOX: 'off', ALDINE_THUMBNAILS: '0', openin_any: 'p', openout_any: 'p' } });
const post = async (url, body) => (await fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const EPS = '%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 10 10\n0 0 moveto 10 10 lineto stroke\n%%EOF\n';
const book = (title) => `@book{k, author={Ada Leaf}, title={${title}}, year={1999}, publisher={Kettle}}\n`;
const doc = (body, preamble = '') => `\\documentclass{article}\n${preamble}\n\\begin{document}\nWords.\n${body}\n\\end{document}\n`;
const say = (word) => `\\typeout{MARK-${word}}\n`;
const ENGINES = [['pdf', 'pdflatex'], ['lualatex', 'lualatex'], ['xelatex', 'xelatex']].filter(([, cmd]) => has(cmd)).map(([e]) => e);

/** Typesets and answers with the errors, what the files said, and whether it ran from the top. */
async function typeset(id, rootFile = 'paper/main.tex', engine = 'pdf', more = {}) {
  const r = await post('/compile', { projectDir: id, rootFile, engine, ...more });
  const out = path.join(data, id, path.dirname(rootFile), '.aldine-out');
  const text = (ext) => { try { return fs.readFileSync(path.join(out, `main.${ext}`), 'utf8'); } catch { return ''; } };
  return {
    ok: r.ok, fromTop: !!r.fromTop, errors: (r.errors ?? [r]).filter((e) => e.type === 'error' || e.error).map((e) => `${e.file ?? ''}:${e.line ?? ''} ${e.message ?? e.error}`),
    said: [...new Set([...(r.log ?? '').matchAll(/MARK-([\w-]+)/g)].map((m) => m[1]))].join(' '), undefined: /Citation .* undefined/.test(r.log ?? ''), log: r.log ?? '', bbl: text('bbl'),
    marked: fs.existsSync(path.join(out, '.main.top')),
  };
}
const good = (r, what) => { eq([r.ok, r.errors, r.undefined], [true, [], false], what); return r; };

try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

  // ---- each engine: everything a paper names, from the top folder ----
  await Promise.all(ENGINES.map(async (engine) => {
    for (const dir of ['paper', 'mein Aufsatz ü/tex']) {
      const id = `all-${engine}-${dir === 'paper' ? 1 : 2}`;
      put(id, {
        [`${dir}/main.tex`]: doc(`\\input{${dir}/sec/intro}\n\\include{${dir}/sec/two}\n\\input{both}\n\\input{shared/note}\n\\includegraphics{${dir}/figs/a.png}\\includegraphics{b}\\includegraphics{./shared/c.png}`, `\\usepackage{graphicx,style/own}\\graphicspath{{${dir}/figs/}}`),
        [`${dir}/sec/intro.tex`]: say('intro'), [`${dir}/sec/two.tex`]: say('two'), [`${dir}/both.tex`]: say('own'), 'both.tex': say('TOP'), 'shared/note.tex': say('note'),
        [`${dir}/figs/a.png`]: PNG, [`${dir}/figs/b.png`]: PNG, 'shared/c.png': PNG, 'style/own.sty': say('style'),
      });
      const r = good(await typeset(id, `${dir}/main.tex`, engine), `${engine}, ${dir}: it typesets`);
      eq([r.said, r.fromTop], ['style intro two own note', true], `${engine}, ${dir}: every file once, and of two of one name the one in the main file's folder`);
      eq((await typeset(id, `${dir}/main.tex`, engine)).ok, true, `${engine}, ${dir}: and again`);
    }
    // as it was: ./ and ../ count from the main file's folder, and both names of a pair mean the one there
    // (LuaTeX looks for ../x from the output folder first, whoever starts it)
    put(`dots-${engine}`, { 'paper/main.tex': doc('\\input{../x}\\input{./y}\\input{z}'), 'x.tex': say('up'), ...(engine === 'lualatex' ? {} : { 'paper/x.tex': say('WRONG') }), 'paper/y.tex': say('here'), 'y.tex': say('WRONG'), 'paper/z.tex': say('own'), 'z.tex': say('WRONG') });
    const dots = good(await typeset(`dots-${engine}`, undefined, engine), `${engine}: ../ and ./`);
    eq([dots.said, dots.fromTop, dots.marked], ['up here own', false, false], `${engine}: ../ and ./ are what they were`);
  }));

  // ---- a paper that typesets today keeps its files ----
  put('today', { 'paper/main.tex': doc('\\includegraphics{figs/b}\\InputIfFileExists{extra}{}{}', '\\usepackage{graphicx}'), 'paper/figs/b.png': PNG, 'figs/b.jpg': PNG, 'figs/b.pdf': 'no picture', 'extra.tex': say('EXTRA') });
  const today = good(await typeset('today'), 'a picture of another type on top is not taken');
  eq([today.said, today.fromTop, /figs\/b\.png/.test(today.log)], ['', false, true], 'nor an optional file that only the top folder has');

  // ---- bibliographies ----
  if (has('bibtex')) {
    put('bib', { 'über/main.tex': doc('\\cite{k}\\bibliographystyle{über/my}\\bibliography{./über/refs}'), 'über/refs.bib': book('On Tea'), 'über/my.bst': fs.readFileSync(spawnSync('kpsewhich', ['plain.bst'], { encoding: 'utf8' }).stdout.trim()) });
    check(good(await typeset('bib', 'über/main.tex'), 'BibTeX, its style and a name with ./').bbl.includes('On Tea'), 'BibTeX reads it');
    put('bibtwin', { 'paper/main.tex': doc('\\input{paper/one}\\cite{k}\\bibliographystyle{plain}\\bibliography{refs}'), 'paper/one.tex': '', 'paper/refs.bib': book('Own'), 'refs.bib': book('Top') });
    check(good(await typeset('bibtwin'), 'two refs.bib').bbl.includes('Own'), 'BibTeX reads the one beside the main file');
  }
  if (has('bibtex')) {
    put('bibbbl', { 'paper/main.tex': doc('\\cite{k}\\bibliographystyle{plain}\\bibliography{paper/refs}'), 'paper/refs.bib': book('New'), 'paper/main.bbl': '\\begin{thebibliography}{1}\\bibitem{k} Old.\\end{thebibliography}\n' });
    check(good(await typeset('bibbbl'), 'an old main.bbl beside the .bib').bbl.includes('New'), 'BibTeX makes it anew');
  }
  if (has('biber') && has('kpsewhich', ['biblatex.sty'])) {
    put('biber', { 'paper/main.tex': doc('\\cite{k}\\printbibliography', '\\usepackage{biblatex}\\addbibresource{paper/refs.bib}'), 'paper/refs.bib': book('On Tea') });
    check(good(await typeset('biber'), 'biber').bbl.includes('On Tea'), 'biber reads it');
    put('bibertwin', { 'paper/main.tex': doc('\\input{paper/one}\\cite{k}\\printbibliography', '\\usepackage{biblatex}\\addbibresource{refs.bib}'), 'paper/one.tex': '', 'paper/refs.bib': book('Own'), 'refs.bib': book('Top') });
    check(good(await typeset('bibertwin'), 'two refs.bib with biber').bbl.includes('Own'), 'biber reads the one beside the main file');
  }

  // ---- what other programs open ----
  if (has('gs')) {
    put('eps', { 'paper/main.tex': doc('\\includegraphics{paper/a}', '\\usepackage{graphicx}'), 'paper/a.eps': EPS });
    good(await typeset('eps'), 'an EPS picture is converted');
  }

  // ---- what cannot be helped stays as it was ----
  put('mixed', { 'paper/main.tex': doc('\\includegraphics{../a.png}\\includegraphics{paper/b.png}', '\\usepackage{graphicx}'), 'a.png': PNG, 'paper/b.png': PNG });
  const mixed = await typeset('mixed');
  check(!mixed.ok && !mixed.fromTop && mixed.errors.length === 1 && mixed.errors[0].includes('paper/b.png'), `../ beside a path from the top: only that one is missing (${mixed.errors})`);
  put('secret', { 'x.tex': say('SECRET') });
  put('out', { 'paper/main.tex': doc('\\input{paper/../../secret/x}') });
  const outside = await typeset('out');
  eq([outside.ok, outside.said, outside.fromTop], [false, '', false], 'no path leads out of the project');

  // ---- errors and SyncTeX name the project's files, and mended paths end it ----
  put('names', { 'paper/main.tex': doc('\n\\input{paper/one}\n\n\\input{two}\n\n\\input{own}'), 'paper/one.tex': 'First.\n\nSecond.\n', 'two.tex': 'Third.\n\nFourth.\n', 'paper/own.tex': 'Fifth.\n\nSixth.\n' });
  good(await typeset('names'), 'three files');
  for (const file of ['paper/main.tex', 'paper/one.tex', 'two.tex', 'paper/own.tex']) {
    const line = file === 'paper/main.tex' ? 4 : 3;
    const at = (await post('/synctex', { projectDir: 'names', rootFile: 'paper/main.tex', direction: 'forward', file, line, column: 0 })).records?.[0];
    check(at, `SyncTeX finds ${file}`);
    const back = (await post('/synctex', { projectDir: 'names', rootFile: 'paper/main.tex', direction: 'inverse', page: at.page, x: at.x + 1, y: at.y - 1 })).records?.[0];
    eq([back?.input, back?.line], [file, line], `and comes back to ${file}`);
  }
  put('names', { 'paper/one.tex': 'First.\n\n\\nosuchcommand\n', 'two.tex': '\\otherbad\n' });
  eq((await typeset('names')).errors.map((e) => e.split(' ')[0]), ['paper/one.tex:3', 'two.tex:1'], 'error rows name the files');
  put('names', { 'paper/main.tex': doc('\\input{one}\\input{own}'), 'paper/one.tex': 'First.\n' });
  const mended = good(await typeset('names'), 'paths that count from the main file again');
  eq([mended.fromTop, mended.marked], [false, false], 'typeset as any other paper');

  // ---- the precompiled preamble, and a file that is added later ----
  put('fmt', { 'paper/main.tex': doc('\\typeout{MARK-\\mac}', '\\usepackage{style/own}'), 'style/own.sty': '\\newcommand\\mac{one}\n' });
  eq((await typeset('fmt')).said, 'one', 'a style from the top');
  put('fmt', { 'style/own.sty': '\\newcommand\\mac{two}\n' });
  eq((await typeset('fmt')).said, 'two', 'changed, it is read again');
  put('later', { 'paper/main.tex': doc('\\includegraphics{paper/a.png}', '\\usepackage{graphicx}') });
  eq((await typeset('later')).ok, false, 'a picture that is nowhere');
  put('later', { 'paper/a.png': PNG });
  good(await typeset('later'), 'is found once it is there');
  // ---- its accessible copy: the second typeset and the reading of the sources count from the top as well ----
  const { accessible = {} } = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  for (const engine of ENGINES.filter((e) => accessible[e])) {
    const id = `accessible-${engine}`;
    put(id, {
      'paper/main.tex': doc('\\title{The Mill}\\author{Ada Leaf}\\maketitle\n\\input{paper/parts/two}\n\\lstinputlisting{paper/code/a.py}\n\\lstinputlisting{code/b.py}', '\\usepackage{graphicx,listings}\\lstset{basicstyle=\\ttfamily,columns=fullflexible}'),
      'paper/parts/two.tex': '\\section{Power}\nA mill turns.\n\n\\includegraphics[width=1cm,alt={A dot on the wheel}]{paper/figs/a.png}\n\nBefore the second.\n\n\\includegraphics[width=1cm]{paper/figs/a.png}\n',
      'paper/figs/a.png': PNG, 'paper/code/a.py': 'grind(rye)\n', 'paper/code/b.py': 'grind(oats)\n',
    });
    const made = await post('/accessible', { projectDir: id, rootFile: 'paper/main.tex', engine, web: true });
    eq([made.ok, made.error, made.pdf], [true, null, 'paper/.aldine-out/main.accessible.pdf'], `${engine}: the accessible PDF of such a paper`);
    eq(made.report.figures.map((x) => [x.file, x.line]), [['paper/parts/two.tex', 8]], `${engine}: the picture without a description, in its file`);
    const page = fs.readFileSync(path.join(data, id, made.web), 'utf8');
    check(page.includes('A dot on the wheel'), `${engine}: the description of the other`);
    for (const line of ['grind(rye)', 'grind(oats)']) check(new RegExp(`<code[^>]*>[^<]*${line.replace(/[()]/g, '\\$&')}`).test(page), `${engine}: ${line} is code`);
  }

  // ---- one time limit for all the runs of a request ----
  // The first run is long and then lacks a file; the one in the top folder never ends.
  const slowPort = port + 1;
  const LIMIT = 8000;
  const slow = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(slowPort), COMPILE_TIMEOUT_MS: String(LIMIT), COMPILE_SANDBOX: 'off', ALDINE_THUMBNAILS: '0', ALDINE_PREAMBLE_CACHE: '0' } });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${slowPort}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    // pdfTeX's own clock: seconds times 65536
    const wait = (s) => `\\pdfresettimer\\loop\\ifnum\\pdfelapsedtime<${s * 65536}\\repeat\n`;
    put('slow', { 'paper/main.tex': doc(`${wait(2)}\\input{paper/one}`), 'paper/one.tex': '\\def\\x{\\x}\\x\n' });
    const at = Date.now();
    const cut = await (await fetch(`http://127.0.0.1:${slowPort}/compile`, { method: 'POST', body: JSON.stringify({ projectDir: 'slow', rootFile: 'paper/main.tex' }) })).json();
    const took = Date.now() - at;
    eq([cut.ok, cut.timedOut, !!cut.fromTop], [false, true, false], 'a run in the top folder that is cut short');
    check(took < LIMIT + 2500, `stays within the one limit (${took} ms of ${LIMIT})`);
    put('slow', { 'paper/main.tex': doc('\\input{one}'), 'paper/one.tex': say('done') });
    const next = good(await typeset('slow'), 'and leaves nothing behind');
    eq([next.said, next.fromTop, next.marked], ['done', false, false], 'the next typeset is an ordinary one');
  } finally { slow.kill(); }
  console.log(`compiler top folder: ALL PASSED (${ENGINES.join(', ')})`);
} finally {
  compiler.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
