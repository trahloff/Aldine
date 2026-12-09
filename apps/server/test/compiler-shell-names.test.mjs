/**
 * No file name reaches a shell in the compile service.
 *
 * - A main document whose name sh would expand is refused with a 400 that
 *   says to rename it, before latexmk starts, and nothing runs.
 * - latexmk itself builds command strings for sh with names the document
 *   chooses: the .aux and .bbl files bibtex runs on, the \bibdata names it
 *   looks up with kpsewhich, the .aux files an .aux file \@input's. With TeX
 *   Live installed, a document that writes such names typesets and nothing
 *   named in them runs; an ordinary bibliography still resolves.
 *
 * Every probe would create a file named pwned* if a shell or Perl's
 * two-argument open ran it.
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
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-compiler-shell-')));
const dataDir = path.join(tmp, 'data');

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const children = [];
async function startCompiler(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [compilerJs], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });
  return async (projectDir, rootFile = 'main.tex') => {
    const res = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir, rootFile }) });
    return { status: res.status, body: await res.json() };
  };
}

function project(name, files) {
  const dir = path.join(dataDir, 'projects', name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, rel), content);
  return dir;
}
/** Every file named pwned* under the temp folder. */
function planted() {
  const hits = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.name.startsWith('pwned')) hits.push(path.relative(tmp, p)); if (e.isDirectory()) walk(p); } };
  walk(tmp);
  return hits;
}

const DOC = (body, preamble = '') => `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;

try {
  // ---- the main document's name: refused before latexmk starts ----
  const bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
  const argsLog = path.join(tmp, 'latexmk-args');
  fs.writeFileSync(path.join(bin, 'latexmk'), '#!/bin/sh\nprintf "%s\\n" "$@" >> "$ALDINE_TEST_ARGS"\necho "--end--" >> "$ALDINE_TEST_ARGS"\n', { mode: 0o755 });
  const recorded = await startCompiler({ PATH: `${bin}${path.delimiter}${process.env.PATH}`, ALDINE_TEST_ARGS: argsLog });
  const runs = () => { try { return fs.readFileSync(argsLog, 'utf8').split('--end--\n').filter(Boolean).length; } catch { return 0; } };

  for (const name of ['`touch pwned`.tex', '$(touch pwned-dollar).tex', 'a;touch pwned-semi.tex', 'a|touch pwned-pipe.tex', 'a"b.tex', 'a\nb.tex']) {
    project('names', { [name]: DOC('x') });
    const { status, body } = await recorded('projects/names', name);
    eq(status, 400, `${JSON.stringify(name)} is refused`);
    check(/^Rename the main document: its name can only use letters, digits, spaces/.test(body.error), `the refusal says to rename it (got ${JSON.stringify(body.error)})`);
  }
  eq(runs(), 0, 'latexmk never started for a refused name');
  project('ok', { 'Über die Arbeit.tex': DOC('x') });
  const ok = await recorded('projects/ok', 'Über die Arbeit.tex');
  eq(ok.status, 200, 'a name with unicode letters and spaces reaches latexmk');
  check(runs() > 0, 'latexmk ran for it');
  eq(planted(), [], 'no pwned file anywhere');

  // ---- names latexmk takes from the document ----
  const hasTex = ['latexmk', 'pdflatex', 'bibtex'].every((t) => spawnSync(t, ['--version'], { stdio: 'ignore' }).status === 0);
  if (!hasTex) {
    console.log('compiler-shell-names: recorded runs PASSED; TeX Live runs SKIPPED (no latexmk/pdflatex/bibtex)');
  } else {
    const real = await startCompiler({});
    const bib = '@misc{key, title={A title}, author={An Author}, year={2026}}\n';
    const probes = {
      // bibtex runs on "<name>.aux" for a .bbl the log reports missing
      'bibtex-aux': DOC('x\\InputIfFileExists{`>pwned-bibtex`.bbl}{}{\\typeout{No file `>pwned-bibtex`.bbl.}}',
        '\\newwrite\\w\\immediate\\openout\\w=`>pwned-bibtex`.aux\\immediate\\write\\w{\\relax}\\immediate\\closeout\\w\n'),
      // latexmk looks \bibdata names up with kpsewhich
      'kpsewhich-bib': DOC('x\\nocite{*}\\bibliographystyle{plain}\\bibliography{`>pwned-kpse`}'),
      // an .aux name ending in "|" is a command to Perl's two-argument open
      'aux-pipe': DOC('x\\nocite{*}\\makeatletter\\immediate\\write\\@auxout{\\string\\@input{x;>pwned-aux|}}\\makeatother\\bibliographystyle{plain}\\bibliography{refs}'),
    };
    // makeindex runs on the index names a document gives imakeidx
    if (spawnSync('kpsewhich', ['imakeidx.sty'], { encoding: 'utf8' }).stdout.trim()) {
      probes['imakeidx'] = DOC('Word\\index[`>pwned-index`]{word}.\\printindex[`>pwned-index`]', '\\usepackage{imakeidx}\\makeindex[name=`>pwned-index`]\n');
    }
    for (const [name, doc] of Object.entries(probes)) {
      const dir = project(`real-${name}`, { 'main.tex': doc, 'refs.bib': bib });
      const { status, body } = await real(`projects/real-${name}`);
      eq(status, 200, `${name}: the typeset completes (${body.error ?? ''})`);
      check(fs.existsSync(path.join(dir, '.aldine-out', 'main.pdf')), `${name}: a PDF was written`);
      eq(planted(), [], `${name}: nothing named in the document ran`);
    }
    // An ordinary bibliography still goes through bibtex, with a main
    // document whose name holds a quote and brackets (harmless without sh).
    const root = "l'article [v2].tex";
    const dir = project('real-bib', { [root]: DOC('See \\cite{key}.\\bibliographystyle{plain}\\bibliography{refs}'), 'refs.bib': bib });
    const { status, body } = await real('projects/real-bib', root);
    check(status === 200 && body.ok, `an ordinary bibliography typesets (${body.error ?? body.errors?.map((e) => e.message).join('; ')})`);
    check(fs.readFileSync(path.join(dir, '.aldine-out', "l'article [v2].bbl"), 'utf8').includes('An~Author'), 'bibtex ran and resolved the citation');

    // The control: the same probes under latexmk without LATEXMK_ARGV, run
    // directly (the service has no switch to drop it). Each must fire, or the
    // checks above prove nothing.
    const version = /Version (\d+)\.(\d+)/.exec(spawnSync('latexmk', ['-v'], { encoding: 'utf8' }).stdout ?? '');
    if (version && (Number(version[1]) > 4 || (Number(version[1]) === 4 && Number(version[2]) >= 87))) {
      const marks = { 'bibtex-aux': 'pwned-bibtex', 'kpsewhich-bib': 'pwned-kpse', 'aux-pipe': 'pwned-aux', imakeidx: 'pwned-index' };
      for (const [name, doc] of Object.entries(probes)) {
        const ctl = project(`control-${name}`, { 'main.tex': doc, 'refs.bib': bib });
        spawnSync('latexmk', ['-norc', '-pdf', '-interaction=nonstopmode', '-f', '-cd', '-outdir=.aldine-out', './main.tex'], { cwd: ctl, stdio: 'ignore', timeout: 120_000 });
        check(planted().some((p) => p.startsWith(path.join('data', 'projects', `control-${name}`)) && path.basename(p) === marks[name]), `${name}: without LATEXMK_ARGV the probe fires (control; found ${JSON.stringify(planted())})`);
      }
    } else {
      console.log('compiler-shell-names: control SKIPPED (latexmk older than 4.87)');
    }
    console.log('compiler-shell-names: recorded and TeX Live runs PASSED');
  }
} finally {
  for (const c of children) c.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
