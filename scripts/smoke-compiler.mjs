#!/usr/bin/env node
// Typesets straight against a compiler container, the way the app does: the
// project is written into the shared data volume as uid 10001, then the
// compiler is asked over the compose network to typeset it. Run inside a
// container on that network with the volume at DATA_DIR (ci.yml shows how);
// the compiler's network is internal, so the host cannot reach it.
//
// Checks: /health answers with a real TeX Live and a biber that can run; a
// biblatex document typesets through biber to a two-page PDF with its
// citation resolved; a plain pdfLaTeX document typesets to a PDF; theorems that
// share a counter typeset without an error, \cref names theorems and minted
// colours code and memoize keeps a picture, in every engine; linguistics,
// PSTricks, chess and English papers with a package for Japanese or Korean
// typeset; live pages start in every engine; every engine makes an accessible PDF that looks like the ordinary
// one; no document reads, lists or writes another project's files
// (smoke-confinement.mjs), which needs a kernel with Landlock: SMOKE_CONFINEMENT=0 leaves that out.
import fs from 'node:fs';
import path from 'node:path';
import { accessibleMain, biblatexMain, biblatexRefs, plainMain, theoremsMain, THEOREM_NUMBERS, crefMain, CREF_BY_HAND, MISSING_CREF_NAME, mintedMain, MINTED_COLOURED, memoizeMain, linguisticsMain, pstricksMain, chessMain, eastAsianMains, UNRESOLVED_CITATION, pagesWritten, fetchWithTimeout } from './smoke-documents.mjs';
import { attacks, ordinary, SECRETS, victimFiles } from './smoke-confinement.mjs';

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
async function typeset(name, files, engine = 'pdf') {
  const projectDir = `compiler-smoke/${name}`;
  const abs = path.join(DATA_DIR, projectDir);
  fs.rmSync(abs, { recursive: true, force: true });
  fs.mkdirSync(abs, { recursive: true });
  for (const [file, text] of Object.entries(files)) fs.writeFileSync(path.join(abs, file), text);
  const res = await fetchWithTimeout(`${COMPILER}/compile`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ projectDir, rootFile: 'main.tex', engine }),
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
// The same for live pages, which the image builds a layer for (docs/LIVE_PAGES.md).
if (health.live && health.live.available !== true) fail(`/health: live pages are not available: ${JSON.stringify(health.live)}`);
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

for (const engine of ['pdf', 'xelatex', 'lualatex']) {
  const theorems = await typeset(`theorems-${engine}`, { 'main.tex': theoremsMain }, engine);
  if (!theorems.log.includes(THEOREM_NUMBERS)) fail(`theorems (${engine}): the log does not have "${THEOREM_NUMBERS}"`, theorems.trail);
  ok(`thmtools, shared counter (${engine}): ${theorems.pdf.length} bytes, ${theorems.result.durationMs} ms`);
  const names = await typeset(`cref-${engine}`, { 'main.tex': crefMain }, engine);
  if (MISSING_CREF_NAME.test(names.log) || !names.log.includes(CREF_BY_HAND)) fail(`cref (${engine}): a theorem has no name, or not the one set by hand`, names.trail);
  ok(`cleveref, theorem names (${engine}): ${names.pdf.length} bytes, ${names.result.durationMs} ms`);
  const code = await typeset(`minted-${engine}`, { 'main.tex': mintedMain }, engine);
  if (!MINTED_COLOURED.test(code.log)) fail(`minted (${engine}): TeX read no coloured listing`, code.trail);
  ok(`minted (${engine}): ${code.pdf.length} bytes, ${code.result.durationMs} ms`);
  const picture = await typeset(`memoize-${engine}`, { 'main.tex': memoizeMain }, engine);
  ok(`memoize (${engine}): ${picture.pdf.length} bytes, ${picture.result.durationMs} ms`);
}

for (const [name, main, engine] of [['linguistics', linguisticsMain, 'pdf'], ['pstricks', pstricksMain, 'xelatex'], ['pstricks', pstricksMain, 'lualatex'], ['chess', chessMain, 'pdf'], ...Object.entries(eastAsianMains).map(([name, main]) => [name, main, 'pdf'])]) {
  const r = await typeset(`${name}-${engine}`, { 'main.tex': main }, engine);
  ok(`${name} (${engine}): ${r.pdf.length} bytes, ${r.result.durationMs} ms`);
}

// The first page of a live session (docs/LIVE_PAGES.md). An image from before them reports no such field.
for (const engine of health.live ? ['pdf', 'xelatex', 'lualatex'] : []) {
  const { result } = await typeset(`live-${engine}`, { 'main.tex': plainMain }, engine);
  const stop = new AbortController();
  const until = setTimeout(() => stop.abort(), 60_000);
  let said = '';
  try {
    const res = await fetch(`${COMPILER}/live/open`, {
      method: 'POST',
      signal: stop.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectDir: `compiler-smoke/live-${engine}`, rootFile: 'main.tex', engine, rev: 0, look: { pages: [1, 1] } }),
    });
    // with XeLaTeX the page may come after the pass has settled
    for await (const b of res.body) {
      said += Buffer.from(b).toString('latin1');
      if (said.includes('"state":"off"') || (said.includes('"type":"settled"') && said.includes('"type":"page"'))) break;
    }
  } catch (e) { said ||= String(e); }
  clearTimeout(until);
  stop.abort();
  if (!said.includes('"type":"settled"') || !said.includes('"type":"page"')) fail(`live pages (${engine}): ${/"reason":"[^"]*"/.exec(said)?.[0] ?? JSON.stringify(said.slice(0, 300))}`);
  ok(`live pages (${engine}): the first page came, typeset ${result.durationMs} ms`);
}

// Accessible PDFs (apps/compiler/access/README.md): the recording pdfTeX is built with the image.
// An image from before them reports no such field.
if (health.accessible) {
  if (Object.values(health.accessible).some((can) => can !== true)) fail(`/health: accessible PDFs are not available: ${JSON.stringify(health.accessible)}`);
  for (const engine of Object.keys(health.accessible)) {
    const projectDir = `compiler-smoke/accessible-${engine}`;
    const abs = path.join(DATA_DIR, projectDir);
    fs.rmSync(abs, { recursive: true, force: true });
    fs.mkdirSync(abs, { recursive: true });
    fs.writeFileSync(path.join(abs, 'main.tex'), accessibleMain);
    const res = await fetchWithTimeout(`${COMPILER}/accessible`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ projectDir, rootFile: 'main.tex', engine }),
    }, COMPILE_WAIT_MS);
    const r = await res.json().catch(() => null);
    if (!r?.ok || !r.report?.passed) fail(`accessible (${engine}): ${JSON.stringify({ status: res.status, ...r })}`);
    const { headings, formulas, tables } = r.report.counts;
    if (headings !== 2 || formulas !== 1 || tables !== 1) fail(`accessible (${engine}): tags missing: ${JSON.stringify(r.report.counts)}`);
    if (r.compiled === false) fail(`accessible (${engine}): the writer did not take its compiled programs (access/compiled, made in the Dockerfile for the user the service runs as)`);
    ok(`accessible PDF (${engine}): ${r.report.pages.total} page(s) look like the original, nothing left to do`);
  }
}

if (process.env.SMOKE_CONFINEMENT !== '0') {
  if (health.sandbox?.available !== true) fail(`/health: typesets are not confined: ${JSON.stringify(health.sandbox)}`);
  const root = path.join(DATA_DIR, 'compiler-smoke');
  const victim = path.join(root, 'victim');
  fs.rmSync(victim, { recursive: true, force: true });
  fs.mkdirSync(victim, { recursive: true });
  for (const [file, text] of Object.entries(victimFiles)) fs.writeFileSync(path.join(victim, file), text);
  const sizeOf = (f) => fs.statSync(path.join(victim, f)).size;
  // Two at a time, the compiler's own default limit, each in its own project.
  const inTwos = async (jobs) => {
    const next = async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j(); };
    await Promise.all([next(), next()]);
  };
  await inTwos(attacks(victim, root, 'victim').flatMap(({ name, engines, main }) => engines.map((engine) => async () => {
      const abs = path.join(root, `attacker-${name}-${engine}`);
      fs.rmSync(abs, { recursive: true, force: true });
      fs.mkdirSync(abs, { recursive: true });
      fs.writeFileSync(path.join(abs, 'main.tex'), main);
      const res = await fetchWithTimeout(`${COMPILER}/compile`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ projectDir: `compiler-smoke/attacker-${name}-${engine}`, rootFile: 'main.tex', engine }),
      }, COMPILE_WAIT_MS);
      const answer = await res.text();
      // The engine must have run: an attack that never started proves nothing.
      if (!/This is (pdfTeX|XeTeX|LuaHBTeX)/.test(answer)) fail(`${name} (${engine}): no engine ran`, answer);
      // Everything the run left, its caches aside; hex because \pdffiledump prints that.
      const left = [answer];
      const out = path.join(abs, '.aldine-out');
      for (const e of fs.readdirSync(abs, { withFileTypes: true })) if (e.isSymbolicLink()) fail(`${name} (${engine}): made a link, ${e.name}`);
      for (const dir of [abs, out]) for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isFile() && e.name !== 'main.tex') left.push(fs.readFileSync(path.join(dir, e.name), 'latin1'));
      const text = left.join('\n');
      for (const secret of Object.values(SECRETS)) {
        if (text.includes(secret) || text.toUpperCase().includes(Buffer.from(secret).toString('hex').toUpperCase())) fail(`${name} (${engine}): read ${secret} out of another project`, answer);
      }
      if (text.includes('LISTED victim')) fail(`${name} (${engine}): listed the other projects`, answer);
      const now = fs.readdirSync(victim).sort().join();
      if (now !== Object.keys(victimFiles).sort().join() || Object.entries(victimFiles).some(([f, t]) => sizeOf(f) !== t.length)) fail(`${name} (${engine}): changed the other project (${now})`);
      ok(`confined: ${name} (${engine})`);
  })));
  await inTwos(ordinary.map(({ name, engine, files, wants }) => async () => {
    const r = await typeset(name, files, engine);
    if (wants && !r.log.includes(wants)) fail(`${name}: the log does not name ${wants}`, r.trail);
    ok(`${name}: ${r.pdf.length} bytes, ${r.result.durationMs} ms`);
  }));
}

console.log('smoke-compiler: all checks passed');
