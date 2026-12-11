#!/usr/bin/env node
// Typesets straight against a compiler container, the way the app does: the
// project is written into the shared data volume as uid 10001, then the
// compiler is asked over the compose network to typeset it. Run inside a
// container on that network with the volume at DATA_DIR (ci.yml shows how);
// the compiler's network is internal, so the host cannot reach it.
//
// Checks: /health answers with a real TeX Live and a biber that can run; a
// biblatex document typesets through biber to a two-page PDF with its
// citation resolved; a plain pdfLaTeX document typesets to a PDF.
import fs from 'node:fs';
import path from 'node:path';
import { biblatexMain, biblatexRefs, plainMain, UNRESOLVED_CITATION, pagesWritten, fetchWithTimeout } from './smoke-documents.mjs';

const COMPILER = (process.env.COMPILER_URL || 'http://compiler:4020').replace(/\/$/, '');
const DATA_DIR = process.env.DATA_DIR || '/data';
const WAIT_MS = Number(process.env.SMOKE_WAIT_MS || 180_000);
// Longer than the compiler's own COMPILE_TIMEOUT_MS default (120 s), so a
// typeset that runs out of time reports that instead of this script giving up.
const COMPILE_WAIT_MS = 300_000;

function fail(msg, log) {
  if (log) console.error(log.slice(-4000));
  console.error(`smoke-compiler: FAIL ${msg}`);
  process.exit(1);
}
function ok(msg) {
  console.log(`smoke-compiler: ok  ${msg}`);
}

async function waitForHealth() {
  const until = Date.now() + WAIT_MS;
  let last = '';
  while (Date.now() < until) {
    try {
      const res = await fetchWithTimeout(`${COMPILER}/health`, undefined, 10_000);
      const body = await res.json();
      if (res.status === 200 && body?.ok === true) return body;
      last = `${res.status} ${JSON.stringify(body)}`;
    } catch (e) {
      last = String(e);
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  fail(`${COMPILER}/health not ok after ${WAIT_MS / 1000}s (last: ${last})`);
}

/** Writes `files` into DATA_DIR/compiler-smoke/<name>, typesets main.tex, returns the result and the PDF's bytes. */
async function typeset(name, files) {
  const projectDir = `compiler-smoke/${name}`;
  const abs = path.join(DATA_DIR, projectDir);
  fs.rmSync(abs, { recursive: true, force: true });
  fs.mkdirSync(abs, { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(abs, file), text);
  const res = await fetchWithTimeout(`${COMPILER}/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectDir, rootFile: 'main.tex', engine: 'pdf' }),
  }, COMPILE_WAIT_MS);
  const result = await res.json().catch(() => null);
  const log = typeof result?.log === 'string' ? result.log : '';
  const trail = `${log}\n--- latexmk ---\n${result?.latexmkOutput || ''}`;
  if (res.status !== 200 || !result?.ok) fail(`${name}: compile returned ${res.status}, ok=${result?.ok}, errors=${JSON.stringify(result?.errors)}`, trail);
  const failed = (result.errors || []).filter((e) => e.type === 'error');
  if (failed.length) fail(`${name}: typeset reported errors ${JSON.stringify(failed)}`, trail);
  if (!result.pdf || !result.pdfFresh) fail(`${name}: no fresh PDF (pdf=${result.pdf}, pdfFresh=${result.pdfFresh})`, trail);
  const pdf = fs.readFileSync(path.join(abs, result.pdf));
  if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') fail(`${name}: ${result.pdf} is not a PDF (${pdf.length} bytes)`, trail);
  return { result, log, trail, pdf };
}

const health = await waitForHealth();
if (!health.texlive || health.texlive.release === 'unknown') fail(`/health: TeX Live release unknown: ${JSON.stringify(health)}`);
// An image older than /health's biber field reports none; the typeset below still tells.
if (health.biber && health.biber.available !== true) fail(`/health: biber cannot run: ${JSON.stringify(health.biber)}`);
ok(`/health TeX Live ${health.texlive.release} (${health.texlive.scheme}), biber ${JSON.stringify(health.biber ?? 'not reported')}`);

const bib = await typeset('biblatex', { 'main.tex': biblatexMain, 'refs.bib': biblatexRefs });
if (UNRESOLVED_CITATION.test(bib.log)) fail('biblatex: the citation did not resolve (biber did not run through)', bib.trail);
if (!/\bbiber\b/i.test(bib.result.latexmkOutput || '')) fail('biblatex: latexmk never ran biber', bib.trail);
const bibPages = pagesWritten(bib.log);
if (bibPages < 2) fail(`biblatex: expected a two-page PDF, the log reports ${bibPages} pages`, bib.trail);
ok(`biblatex + biber: ${bib.pdf.length} bytes, ${bibPages} pages, citation resolved, ${bib.result.durationMs} ms`);

const plain = await typeset('plain', { 'main.tex': plainMain });
const plainPages = pagesWritten(plain.log);
if (plainPages < 1) fail('plain: the log reports no pages written', plain.trail);
ok(`plain pdfLaTeX: ${plain.pdf.length} bytes, ${plainPages} page(s), ${plain.result.durationMs} ms`);

console.log('smoke-compiler: all checks passed');
