/**
 * Reproducible typesets: with sourceDateEpoch (the branch head's commit
 * time, compile.ts) two typesets of an unchanged project from scratch give
 * the same PDF bytes with pdfTeX and XeTeX. FORCE_SOURCE_DATE never reaches
 * the engines, so \today and \year stay the day of the typeset; LuaTeX
 * dates them by SOURCE_DATE_EPOCH regardless, so it gets no epoch. Without TeX Live the engine part is skipped;
 * the environment the compiler hands latexmk is checked either way.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerJs = path.resolve(here, '../../compiler/server.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-reproducible-')));
const dataDir = path.join(tmp, 'data');
const EPOCH = 1_700_000_000;
const DOC = '\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\nHello \\today. \\url{https://example.org}\n\\typeout{ALDINE-YEAR:\\the\\year}\n\\end{document}\n';

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const children = [];
async function startCompiler(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [compilerJs], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', FORCE_SOURCE_DATE: '1', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });
  return async (body) => {
    const res = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return res.json();
  };
}
function project(name) {
  const dir = path.join(dataDir, 'projects', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.tex'), DOC);
  return `projects/${name}`;
}
const pdfOf = (rel) => fs.readFileSync(path.join(dataDir, rel, '.aldine-out', 'main.pdf'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  // ---- the environment latexmk gets ----
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const envLog = path.join(tmp, 'env');
  fs.writeFileSync(path.join(bin, 'latexmk'), `#!/bin/sh\necho "SDE=\${SOURCE_DATE_EPOCH-unset} FSD=\${FORCE_SOURCE_DATE-unset}" >> "${envLog}"\n`, { mode: 0o755 });
  const fake = await startCompiler({ PATH: `${bin}${path.delimiter}${process.env.PATH}` });
  const p = project('env');
  await fake({ projectDir: p, rootFile: 'main.tex', sourceDateEpoch: EPOCH });
  await fake({ projectDir: p, rootFile: 'main.tex' });
  await fake({ projectDir: p, rootFile: 'main.tex', sourceDateEpoch: 'soon' });
  const lines = fs.readFileSync(envLog, 'utf8').trim().split('\n');
  eq([lines[0], lines.at(-1)], [`SDE=${EPOCH} FSD=unset`, 'SDE=unset FSD=unset'], 'the epoch reaches latexmk, FORCE_SOURCE_DATE never does, a bad value is ignored');

  // ---- a typeset that leaves no finished PDF is not complete (the PDF check reads only finished ones) ----
  const { wellFormedPdf } = (await import('node:module')).createRequire(import.meta.url)(compilerJs);
  const probe = path.join(tmp, 'probe.pdf');
  for (const [bytes, want, what] of [
    ['%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n', true, 'a PDF with its end marker'],
    ['%PDF-1.7\n1 0 obj << >> endobj\n', false, 'a PDF cut off by a crash'],
    ['%!PS\n%PDF-1.4 decoy\n%%EOF\n', false, 'PostScript with a PDF header further in'],
  ]) {
    fs.writeFileSync(probe, bytes);
    eq(wellFormedPdf(probe), want, what);
  }

  // ---- real engines ----
  const hasTex = spawnSync('latexmk', ['-v']).status === 0 && spawnSync('kpsewhich', ['hyperref.sty']).status === 0;
  if (!hasTex) {
    console.log('compiler-reproducible: no TeX Live with hyperref here; engine checks skipped');
  } else {
    const compile = await startCompiler({});
    const engines = [['pdf', 'pdflatex'], ['lualatex', 'lualatex'], ['xelatex', 'xelatex']].filter(([, exe]) => spawnSync(exe, ['--version']).status === 0);
    const year = String(new Date().getFullYear());
    for (const [engine] of engines) {
      const rel = project(`repro-${engine}`);
      const a = await compile({ projectDir: rel, rootFile: 'main.tex', engine, clean: true, sourceDateEpoch: EPOCH });
      check(a.ok, `${engine}: typesets (got ${JSON.stringify(a.errors)})`);
      check(a.log.includes(`ALDINE-YEAR:${year}`), `${engine}: \\year is this year's, not the epoch's (FORCE_SOURCE_DATE stays unset)`);
      if (engine === 'lualatex') {
        // LuaTeX dates \today by SOURCE_DATE_EPOCH even without FORCE_SOURCE_DATE: it gets none, and is not reproducible
        console.log('compiler-reproducible: lualatex gets no epoch (it would change \\today); its PDFs differ per typeset');
        continue;
      }
      const first = pdfOf(rel);
      await sleep(1200);
      const b = await compile({ projectDir: rel, rootFile: 'main.tex', engine, clean: true, sourceDateEpoch: EPOCH });
      check(b.ok, `${engine}: typesets again`);
      check(first.equals(pdfOf(rel)), `${engine}: two typesets from scratch with the same epoch give the same bytes`);
      if (engine === 'pdf') {
        const c = await compile({ projectDir: rel, rootFile: 'main.tex', engine, clean: true });
        check(c.ok, 'pdf: typesets without an epoch');
        check(!first.equals(pdfOf(rel)), 'pdf: without an epoch the bytes differ (dates and /ID)');
      }
      console.log(`compiler-reproducible: ${engine} gives the same bytes`);
    }
    // pdfTeX crashes (exit 139) on a \pdfglyphtounicode of more than about 64 code points: no complete typeset
    const crash = project('crash');
    fs.writeFileSync(path.join(dataDir, crash, 'main.tex'), fs.readFileSync(path.join(here, 'fixtures/hidden-text/pdf/rt2-src/r32_fi_tounicode.tex')));
    const c = await compile({ projectDir: crash, rootFile: 'main.tex', engine: 'pdf', clean: true });
    if (c.ok) console.log('compiler-reproducible: this pdfTeX does not crash on a long \\pdfglyphtounicode; crash case skipped');
    else check(c.pdfComplete === false, `a crashed typeset is not complete (got pdfComplete ${c.pdfComplete})`);
  }
} finally {
  for (const c of children) c.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('compiler-reproducible: all assertions passed');
