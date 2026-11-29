/**
 * aldine-results.sty typesets outside Aldine (docs/RESULTS.md): plain
 * latexmk/pdflatex, no shell escape, with results/values.tex and without it.
 * A value goes in as written in text and math; an undefined key typesets
 * ??key and warns, and so does every key while values.tex is missing.
 *
 * Runs with ALDINE_TEX_IMAGE (a compiler image, e.g.
 * ghcr.io/trahloff/aldine-compiler:1.23.0, through docker with no network;
 * then the article-memory template compiles too), else with a local TeX Live,
 * else it says it skipped.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const template = path.resolve(here, '../../../templates/article-memory');
const sty = path.join(template, 'aldine-results.sty');
const image = process.env.ALDINE_TEX_IMAGE;
const hasTex = ['latexmk', 'pdflatex'].every((t) => spawnSync(t, ['--version'], { stdio: 'ignore' }).status === 0);
if (!image && !hasTex) {
  console.log('results-sty: SKIPPED (no latexmk/pdflatex; set ALDINE_TEX_IMAGE to use the compiler image)');
  process.exit(0);
}
const pdftotext = (pdf) => {
  const r = image
    ? spawnSync('docker', ['run', '--rm', '--network', 'none', '-v', `${path.dirname(pdf)}:/w`, '-w', '/w', '--entrypoint', 'pdftotext', image, path.basename(pdf), '-'], { encoding: 'utf8' })
    : spawnSync('pdftotext', [pdf, '-'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.replace(/\s+/g, ' ') : null;
};
const latexmk = (dir) => {
  const args = ['-pdf', '-norc', '-interaction=nonstopmode', '-halt-on-error', 'main.tex'];
  const r = image
    ? spawnSync('docker', ['run', '--rm', '--network', 'none', '-v', `${dir}:/w`, '-w', '/w', '--entrypoint', 'latexmk', image, ...args], { encoding: 'utf8' })
    : spawnSync('latexmk', args, { cwd: dir, encoding: 'utf8' });
  const log = fs.existsSync(path.join(dir, 'main.log')) ? fs.readFileSync(path.join(dir, 'main.log'), 'utf8') : '';
  return { ok: r.status === 0 && fs.existsSync(path.join(dir, 'main.pdf')), log, out: `${r.stdout}${r.stderr}` };
};

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-results-sty-')));
const SAMPLE = String.raw`\documentclass{article}
\usepackage{hyperref}
\usepackage{aldine-results}
\begin{document}
\section{Accuracy of \result{acc}}
Accuracy was \result{acc} on \result{n_test} items, $p = \result{pval}$,
speed \result{speed}, mean $\result{mean} \pm \result{sd}$. Missing: \result{nothere}.
\begin{figure}[h]\caption{Run with \result{n_test} items}\end{figure}
\end{document}
`;
const VALUES = String.raw`% written by analysis.py
\resultdef{acc}{93.2\,\%}
\resultdef{n_test}{1\,024}
\resultdef{pval}{0.003}
\resultdef{speed}{\ensuremath{3.2\,\mathrm{m/s}}}
\resultdef{mean}{-0.41}
\resultdef{sd}{0.07}
`;
const project = (name, withValues) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(path.join(dir, 'results'), { recursive: true });
  fs.copyFileSync(sty, path.join(dir, 'aldine-results.sty'));
  fs.writeFileSync(path.join(dir, 'main.tex'), SAMPLE);
  if (withValues) fs.writeFileSync(path.join(dir, 'results/values.tex'), VALUES);
  return dir;
};

try {
  let r = latexmk(project('with', true));
  check(r.ok, `compiles with results/values.tex (${r.out.slice(-800)})`);
  check(/Package aldine-results Warning: Result `nothere' undefined on input line 7/.test(r.log), 'an undefined key warns with its line');
  check(/Package aldine-results Warning: There were undefined results/.test(r.log), 'and the run ends saying so');
  check(!/Result `(acc|n_test|pval|speed|mean|sd)' undefined/.test(r.log), 'defined keys do not warn');
  let text = pdftotext(path.join(tmp, 'with', 'main.pdf'));
  if (text !== null) {
    check(text.includes('Accuracy was 93.2 % on 1 024 items, p = 0.003, speed 3.2 m/s'), `values in text and math (got ${text})`);
    check(text.includes('Missing: ??nothere') && text.includes('Run with 1 024 items'), 'the marker, and a value in a caption');
  }

  r = latexmk(project('without', false));
  check(r.ok, `compiles without results/values.tex (${r.out.slice(-800)})`);
  check(/Package aldine-results Warning: No file results\/values\.tex/.test(r.log), 'the missing file warns');
  check(/Result `acc' undefined/.test(r.log), 'and every key warns');
  text = pdftotext(path.join(tmp, 'without', 'main.pdf'));
  if (text !== null) check(text.includes('Accuracy was ??acc on ??n_test items, p = ??pval'), `every key shows as ??key (got ${text})`);

  if (image) {
    const dir = path.join(tmp, 'template');
    fs.cpSync(template, dir, { recursive: true });
    r = latexmk(dir);
    check(r.ok, `the article-memory template compiles with plain latexmk (${r.out.slice(-800)})`);
    check(!/aldine-results Warning/.test(r.log), 'with no results warning');
    text = pdftotext(path.join(dir, 'main.pdf'));
    if (text !== null) check(text.includes('the answer is 42'), `the template's value is typeset (got ${text.slice(0, 400)})`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(`results-sty: ALL PASSED (${image ? `image ${image}` : 'local TeX Live'})`);
