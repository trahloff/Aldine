/**
 * Which project files open in the code editor: the listing marks the others
 * as binary, and the editor shows those as a download panel. A known ending
 * decides, for an unknown one the content does. LaTeX's other source formats (Asymptote, knitr, .ltx, a
 * latexmkrc) are text; images and archives are not, nor is a dotfile with an
 * extension of its own.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-text-files-'));
delete process.env.AUTH_ENABLED;
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;

const { isTextFile, rawFileType } = await import('../src/util.ts');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');

try {
  for (const p of ['paper.ltx', 'figs/plot.asy', 'analysis.Rnw', 'notes.Rmd', 'main.bbl', 'lang.ldf', 'index.ist', '.latexmkrc', 'sub/.latexmkrc', 'latexmkrc', '.chktexrc', 'Makefile', 'main.tex', '.gitignore', 'docs/bench.html', 'scripts/fit.R', 'analysis.ipynb', 'run.sh', 'model.jl']) {
    check(isTextFile(p), `${p} is text`);
  }
  for (const p of ['fig.png', 'paper.pdf', 'archive.zip', 'font.otf', '.DS_Store', 'thesis.docx']) {
    check(!isTextFile(p), `${p} is not text`);
  }
  eq(rawFileType('figs/plot.asy'), 'text/plain; charset=utf-8', 'an .asy is served as text');
  eq(rawFileType('docs/bench.html'), 'application/octet-stream', 'an .html opens in the editor but is served as a download, never rendered');

  const meta = await store.createProject('Formats', {
    'main.tex': '\\documentclass{article}\\begin{document}\\input{figure.asy}\\end{document}\n',
    'figure.asy': 'size(100); draw(unitcircle);\n',
    '.latexmkrc': "$pdf_mode = 1;\n",
  });
  const listed = await store.listFiles(meta.id, 'main');
  const entry = (p) => listed.find((f) => f.path === p);
  eq(entry('figure.asy')?.binary, false, 'the listing marks figure.asy as text');
  eq(entry('.latexmkrc')?.binary, false, 'the listing marks .latexmkrc as text');

  // An ending nobody listed: the content decides, and is looked at again once the file changes.
  const odd = await store.createProject('Odd endings', {
    'main.tex': '\\documentclass{article}\\begin{document}x\\end{document}\n',
    'CITATION.cff': 'cff-version: 1.2.0\ntitle: A cup of tea in Zürich\n',
    'styles/numeric.csl': '<?xml version="1.0"?>\n<style/>\n',
    'empty.note': '',
    'model.weights': Buffer.from([1, 2, 0, 3]),
    'old.enc': Buffer.from('caf\xe9 in Latin-1', 'latin1'),
    'plot.eps': '%!PS-Adobe-3.0 EPSF-3.0\n',
    // data whose first 8 KB are plain text
    'late.prn': Buffer.concat([Buffer.from('# header\n'.repeat(1200)), Buffer.from([0, 1])]),
    'late.note': Buffer.concat([Buffer.from('# header\n'.repeat(1200)), Buffer.from('caf\xe9', 'latin1')]),
    'sky.fits': 'SIMPLE  =                    T',
    'drawing.ai': '%!PS-Adobe-3.0\n',
    'mesh.vtk': '1.5 2.5\n'.repeat(300_000),
    'paper/.papyr-output/notes.md': 'the person\'s own folder\n',
  });
  const old = path.join(store.branchDir(odd.id, 'main'), 'paper', '.papyr-out');
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, 'main.pdf'), 'left by a version from before the rename');
  const kinds = () => Object.fromEntries(store.listFiles(odd.id, 'main').filter((f) => f.type === 'file').map((f) => [f.path, f.binary]));
  const got = kinds();
  for (const p of ['CITATION.cff', 'styles/numeric.csl', 'empty.note']) eq(got[p], false, `${p} opens as text`);
  for (const p of ['model.weights', 'old.enc', 'plot.eps', 'late.prn', 'late.note', 'sky.fits', 'drawing.ai', 'mesh.vtk']) eq(got[p], true, `${p} stays a download`);
  store.writeFile(odd.id, 'main', 'model.weights', 'now a line of text\n');
  eq(kinds()['model.weights'], false, 'a file replaced with text opens as text');
  check(!store.listFiles(odd.id, 'main').some((f) => f.path.includes('.papyr-out/') || f.path.endsWith('.papyr-out')), 'typeset output from before the rename is not listed');
  check('paper/.papyr-output/notes.md' in got, 'a folder that only starts like it is');

  // A listing reads each file once, however many the project has.
  const many = await store.createProject('Many files', { 'main.tex': 'x' });
  const dir = store.branchDir(many.id, 'main');
  for (let i = 0; i < 12_000; i++) fs.writeFileSync(path.join(dir, `run-${i}.trace`), 'step\n');
  const { openSync } = fs;
  let opened = 0;
  fs.openSync = (...a) => { opened++; return openSync(...a); };
  try {
    store.listFiles(many.id, 'main');
    check(opened >= 12_000, `the first listing looks into every file (${opened})`);
    opened = 0;
    store.listFiles(odd.id, 'main');
    store.listFiles(many.id, 'main');
    eq(opened, 0, 'the next ones read none again');
  } finally { fs.openSync = openSync; }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('text-files: all assertions passed');
process.exit(0);
