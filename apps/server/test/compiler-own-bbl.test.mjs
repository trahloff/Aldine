/**
 * A paper that brings its references as a .bbl and names no .bib keeps them:
 * BibTeX has nothing to make there and must not put an empty file before the
 * paper's own. Wherever the paper names a .bib that is there, that one counts,
 * as before, and what BibTeX made from it does not outlive it. Needs TeX.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

// ---- a bibliography BibTeX did not make says why (no TeX) ----
const { parseBibLog } = createRequire(import.meta.url)('../../compiler/server.js');
const [noStyle] = parseBibLog('The top-level auxiliary file: main.aux\nI found no \\bibstyle command---while reading file main.aux\n(There was 1 error message)\n');
eq(noStyle.type, 'error', 'no style is an error');
check(/citations stay undefined/.test(noStyle.message) && noStyle.message.includes('\\bibliographystyle{plain}'), `it says what follows and what to add: ${noStyle.message}`);
check(parseBibLog('I found no \\bibdata command---while reading file main.aux\n')[0].message.includes('names no .bib file'), 'so does a missing \\bibliography');

const has = (cmd, args = ['--version']) => spawnSync(cmd, args).status === 0;
if (!has('latexmk') || !has('pdflatex') || !has('bibtex')) { console.log('compiler own bbl: no TeX here, the rest is skipped'); process.exit(0); }

const data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-own-bbl-')));
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const compiler = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(port), COMPILE_SANDBOX: 'off', ALDINE_THUMBNAILS: '0', openin_any: 'p', openout_any: 'p' } });

/** The references each kind of file has: the word says in the log which one TeX read. */
const own = (word) => `\\begin{thebibliography}{1}\\typeout{LIST-${word}}\\bibitem{k} A. Miller. \\emph{On kettles}. 1990.\\end{thebibliography}\n`;
const book = (word) => `@book{k, author={A. Miller}, title={On kettles\\typeout{LIST-${word}}}, year={1990}, publisher={Kettle}}\n`;
const doc = (body, preamble = '') => `\\documentclass{article}\n${preamble}\n\\begin{document}\nMiller \\cite{k}.\n${body}\n\\end{document}\n`;
const INPUT = doc('\\input{main.bbl}');
const NAMED = doc('\\bibliographystyle{plain}\\bibliography{refs}');
const BLX = doc('\\printbibliography', '\\usepackage{biblatex}\\addbibresource{refs.bib}');

/** Writes `files` (null removes one), typesets and gives [ok, which list, citations undefined, errors]. */
async function typeset(id, files, { rootFile = 'main.tex', engine = 'pdf' } = {}) {
  for (const [f, t] of Object.entries(files)) {
    const abs = path.join(data, id, f);
    if (t === null) { fs.rmSync(abs); continue; }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, t);
  }
  const r = await (await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: id, rootFile, engine }) })).json();
  for (const [f, t] of Object.entries(files)) if (t !== null) eq(fs.readFileSync(path.join(data, id, f), 'utf8'), t, `${id}: ${f} is as it was`);
  return [r.ok, [...new Set((r.log ?? '').match(/LIST-\w+/g) ?? [])].join(), /undefined/.test(r.log ?? ''), (r.errors ?? [r]).filter((e) => e.type === 'error' || e.error).map((e) => e.message ?? e.error)];
}
const reads = (word) => [true, `LIST-${word}`, false, []];

try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

  await Promise.all([
    ...[['pdf', 'pdflatex'], ['lualatex', 'lualatex'], ['xelatex', 'xelatex']].filter(([, cmd]) => has(cmd)).map(async ([engine]) => {
      eq(await typeset(`input-${engine}`, { 'main.tex': INPUT, 'main.bbl': own('own') }, { engine }), reads('own'), `${engine}: \\input{main.bbl} without a .bib`);
      eq(await typeset(`input-${engine}`, {}, { engine }), reads('own'), `${engine}: and again`);
      eq(await typeset(`input-${engine}`, { 'main.bbl': own('edited') }, { engine }), reads('edited'), `${engine}: an edit to it counts`);
    }),
    (async () => {
      eq(await typeset('folder', { 'paper/main.tex': INPUT, 'paper/main.bbl': own('own') }, { rootFile: 'paper/main.tex' }), reads('own'), 'the main file in a folder');
      eq(await typeset('unnamed', { 'main.tex': INPUT, 'main.bbl': own('own'), 'refs.bib': book('bib') }), reads('own'), 'a .bib the paper does not name');
      eq(await typeset('other', { 'main.tex': doc('\\input{refs.bbl}'), 'refs.bbl': own('own') }), reads('own'), 'a .bbl of another name');
    })(),
    (async () => {
      // what an earlier release left behind: BibTeX's empty file, before the paper's own
      fs.mkdirSync(path.join(data, 'left', '.aldine-out'), { recursive: true });
      fs.writeFileSync(path.join(data, 'left', '.aldine-out', 'main.bbl'), '');
      eq(await typeset('left', { 'main.tex': INPUT, 'main.bbl': own('own') }), reads('own'), 'an empty .bbl from before');
    })(),
    (async () => {
      eq(await typeset('both', { 'main.tex': NAMED, 'main.bbl': own('own'), 'refs.bib': book('bib') }), reads('bib'), 'a .bbl and the .bib the paper names: the .bib');
      eq(await typeset('both', { 'refs.bib': null }), reads('own'), 'the .bib deleted: the .bbl, as in a new copy');
      eq(await typeset('both', { 'refs.bib': book('later') }), reads('later'), 'a .bib that comes later');
      eq(await typeset('both', { 'main.tex': INPUT }), reads('own'), 'no longer named: the .bbl');
      eq(await typeset('nobib', { 'main.tex': NAMED, 'main.bbl': own('own') }), reads('own'), '\\bibliography with a .bbl and no .bib');
    })(),
    (async () => {
      const written = `\\begin{filecontents*}[overwrite]{refs.bib}\n${book('written')}\\end{filecontents*}\n${NAMED}`;
      eq(await typeset('filecontents', { 'main.tex': written, 'main.bbl': own('own') }), reads('written'), 'a .bib the paper writes itself');
      eq(await typeset('several', { 'a.tex': doc('\\input{a.bbl}'), 'a.bbl': own('a'), 'b.tex': NAMED, 'refs.bib': book('bib') }, { rootFile: 'a.tex' }), reads('a'), 'two documents: one with its own .bbl');
      eq(await typeset('several', {}, { rootFile: 'b.tex' }), reads('bib'), 'and one with a .bib');
      eq(await typeset('several', {}, { rootFile: 'a.tex' }), reads('a'), 'neither changes the other');
    })(),
    (async () => {
      const [ok, list, , errors] = await typeset('nostyle', { 'main.tex': doc('\\bibliography{refs}'), 'refs.bib': book('bib') });
      check(!ok && !list && errors.length === 1 && errors[0].includes('names no style'), `BibTeX failing says why (${errors})`);
    })(),
    ...(has('biber') && has('kpsewhich', ['biblatex.sty']) ? [(async () => {
      eq(await typeset('blx', { 'main.tex': BLX, 'refs.bib': book('bib') }), reads('bib'), 'biblatex');
      const bbl = fs.readFileSync(path.join(data, 'blx', '.aldine-out', 'main.bbl'), 'utf8').replace('LIST-bib', 'LIST-own');
      eq(await typeset('blx-own', { 'main.tex': BLX, 'main.bbl': bbl }), reads('own'), 'biblatex with a .bbl and no .bib');
      const older = bbl.replace(/format version [\d.]+/, 'format version 2.8');
      eq(await typeset('blx-older', { 'main.tex': BLX, 'main.bbl': older, 'refs.bib': book('bib') }), reads('bib'), 'a .bbl of another biber version beside the .bib');
      eq((await typeset('blx-older', { 'refs.bib': null })).slice(0, 2), [true, 'LIST-own'], 'and once the .bib is gone');
    })()] : []),
  ]);
  // ---- the run after a .bbl that is out of date shares the time limit of the request ----
  const slowPort = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
  const LIMIT = 8000;
  const slow = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(slowPort), COMPILE_TIMEOUT_MS: String(LIMIT), COMPILE_SANDBOX: 'off', ALDINE_THUMBNAILS: '0', ALDINE_PREAMBLE_CACHE: '0' } });
  try {
    for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${slowPort}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    eq(await typeset('slow', { 'main.tex': NAMED, 'refs.bib': book('bib') }), reads('bib'), 'a list BibTeX makes');
    // two seconds on pdfTeX's own clock, then a list of its own that never ends
    fs.writeFileSync(path.join(data, 'slow', 'main.tex'), doc(`\\pdfresettimer\\loop\\ifnum\\pdfelapsedtime<${2 * 65536}\\repeat\n\\input{main.bbl}`));
    fs.writeFileSync(path.join(data, 'slow', 'main.bbl'), '\\def\\x{\\x}\\x\n');
    const at = Date.now();
    const cut = await (await fetch(`http://127.0.0.1:${slowPort}/compile`, { method: 'POST', body: JSON.stringify({ projectDir: 'slow', rootFile: 'main.tex' }) })).json();
    const took = Date.now() - at;
    eq([cut.ok, cut.timedOut], [false, true], 'the run with the own list is cut short');
    check(took < LIMIT + 2500, `within the one limit (${took} ms of ${LIMIT})`);
    eq(await typeset('slow', { 'main.tex': INPUT, 'main.bbl': own('own') }), reads('own'), 'and leaves nothing behind');
  } finally { slow.kill(); }
  console.log('compiler own bbl: ALL PASSED');
} finally {
  compiler.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
