/**
 * An edit that is saved while a typeset runs is in the next one.
 *
 * latexmk notes a file it did not know before as it is after TeX, and leaves
 * out what the precompiled preamble read; both made it take an old PDF for
 * current. First against a latexmk stand-in that notes files as the real one
 * does, which always runs; then, where TeX is installed, against the real one.
 * A typeset with nothing changed must still run no TeX.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { createRequire } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerDir = path.resolve(here, '../../compiler');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-changed-during-')));
const dataDir = path.join(tmp, 'data');
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (cond, what) => { for (let i = 0; !cond(); i++) { if (i > 3000) throw new Error(`timed out waiting for ${what}`); await sleep(20); } };
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

const children = [];
async function startCompiler(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(compilerDir, 'server.js')], { env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', COMPILE_SANDBOX: 'off', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });
  return async (body) => (await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rootFile: 'main.tex', ...body }) })).json();
}
function project(name, files) {
  const dir = path.join(dataDir, 'projects', name);
  fs.mkdirSync(dir, { recursive: true });
  const put = (f, text) => { fs.writeFileSync(path.join(dir, `${f}.new`), text); fs.renameSync(path.join(dir, `${f}.new`), path.join(dir, f)); };
  for (const [f, text] of Object.entries(files)) put(f, text);
  return { dir, put, projectDir: `projects/${name}`, out: (f) => path.join(dir, '.aldine-out', f) };
}

// Reads every .tex and .bib file into the "PDF". Files it knew are noted as
// they were before it ran, new ones as they are after, as latexmk does it.
// While the file `hold` exists it waits between reading and noting.
fs.writeFileSync(path.join(bin, 'latexmk'), `#!${process.execPath}
const fs = require('fs'), crypto = require('crypto');
const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');
const fdb = '.aldine-out/main.fdb_latexmk';
let noted = {};
try { for (const m of fs.readFileSync(fdb, 'utf8').matchAll(/^  "([^"]+)" \\S+ -?\\d+ ([0-9a-f]{32})/gm)) noted[m[1]] = m[2]; } catch {}
const known = Object.keys(noted);
const same = known.length && known.every((f) => fs.existsSync(f) && md5(f) === noted[f]);
const draft = process.argv.some((a) => a.includes('$bibtex_use=0'));
if (same && !process.argv.includes('-g')) { console.log('Latexmk: All targets are up-to-date'); process.exit(0); }
if (draft && known.length && known.every((f) => f.endsWith('.bib') || md5(f) === noted[f])) { console.log("Latexmk: Veto of running of 'bibtex .aldine-out/main' ($bibtex_use=0)"); process.exit(0); }
fs.appendFileSync('runs', 'x');
const files = fs.readdirSync('.').filter((f) => /\\.(tex|bib)$/.test(f)).sort();
for (const f of known) if (files.includes(f)) noted[f] = md5(f);
fs.writeFileSync('.aldine-out/main.pdf', files.map((f) => fs.readFileSync(f, 'utf8')).join(''));
fs.writeFileSync('.aldine-out/main.log', '');
fs.writeFileSync('read', '');
while (fs.existsSync('hold')) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
const line = (f) => { const s = fs.statSync(f); return '  "' + f + '" ' + s.mtimeMs / 1000 + ' ' + s.size + ' ' + (known.includes(f) ? noted[f] : md5(f)) + ' ""\\n'; };
fs.writeFileSync(fdb, '# Fdb version 4\\n["pdflatex"] 1 "main.tex" ".aldine-out/main.pdf" "main" 1 0\\n' + files.map(line).join('') + '  (generated)\\n');
`, { mode: 0o755 });

try {
  const compile = await startCompiler({ PATH: `${bin}${path.delimiter}${process.env.PATH}` });
  {
    const p = project('stand-in', { 'main.tex': 'Main. ', 'part.tex': 'Part one. ', 'refs.bib': 'Refs one. ' });
    const pdf = () => fs.readFileSync(p.out('main.pdf'), 'utf8');
    const runs = () => fs.readFileSync(path.join(p.dir, 'runs'), 'utf8').length;
    const during = async (edit, body = {}) => {
      fs.rmSync(path.join(p.dir, 'read'), { force: true });
      fs.writeFileSync(path.join(p.dir, 'hold'), '');
      const run = compile({ projectDir: p.projectDir, ...body });
      await until(() => fs.existsSync(path.join(p.dir, 'read')), 'the run to read the files');
      edit();
      fs.rmSync(path.join(p.dir, 'hold'));
      return run;
    };
    await during(() => p.put('part.tex', 'Part two. '));
    check(pdf().includes('Part one.'), 'the first run read the file before the edit');
    await compile({ projectDir: p.projectDir });
    check(pdf().includes('Part two.'), 'a file edited during the first typeset is in the next');
    let n = runs();
    await compile({ projectDir: p.projectDir });
    await compile({ projectDir: p.projectDir });
    eq(runs(), n, 'with nothing changed no typeset runs');

    p.put('new.tex', 'New one. ');
    p.put('main.tex', 'Main, more. ');
    await during(() => p.put('new.tex', 'New two. '), { draft: true });
    await compile({ projectDir: p.projectDir, draft: true });
    check(pdf().includes('New two.'), 'nor is an edit of a file that was just added lost, in drafts');

    n = runs();
    p.put('refs.bib', 'Refs two. ');
    const draft = await compile({ projectDir: p.projectDir, draft: true });
    eq([runs(), draft.needsFullRun], [n, true], 'a draft leaves a changed bibliography alone, and says that a full run is owed');
    await compile({ projectDir: p.projectDir });
    check(pdf().includes('Refs two.'), 'which brings it');
    eq((await compile({ projectDir: p.projectDir, draft: true })).needsFullRun, false, 'after that nothing is owed');

    // latexmk runs no BibTeX while a named .bib file is not there, in no typeset
    fs.appendFileSync(p.out('main.fdb_latexmk'), '  "other.bib" 0 -1 0 ""\n');
    p.put('refs.bib', 'Refs three. ');
    eq((await compile({ projectDir: p.projectDir, draft: true })).needsFullRun, false, 'nothing is owed that a full run cannot bring: a .bib file is missing');
    p.put('other.bib', 'Others. ');
    eq((await compile({ projectDir: p.projectDir, draft: true })).needsFullRun, true, 'once the file is there, a full run is owed');
    await compile({ projectDir: p.projectDir });
    check(pdf().includes('Refs three.'), 'and brings the bibliography');

    // what a run on the precompiled preamble leaves: the format, and none of the files in it
    fs.mkdirSync(p.out('fmt/main'), { recursive: true });
    fs.writeFileSync(p.out('fmt/main/main.fmt'), 'format');
    fs.writeFileSync(p.out('main.fdb_latexmk'), fs.readFileSync(p.out('main.fdb_latexmk'), 'utf8')
      .replace(/^ {2}"part\.tex".*$/m, '  ".aldine-out/fmt/main/main.fmt" 1 6 1ddcb92ade31c8fbd370001f9b29a7d9 ""'));
    p.put('part.tex', 'Part three. ');
    await compile({ projectDir: p.projectDir });
    check(pdf().includes('Part three.'), 'a file that the precompiled preamble had read is read again when the format no longer fits');
  }

  // ---- a file of the preamble changes while the format is built ----
  {
    const fake = path.join(tmp, 'fake');
    fs.mkdirSync(fake);
    const p = project('format', { 'main.tex': '\\documentclass{article}\\input{macros}\n\\begin{document}x\\end{document}\n', 'macros.tex': 'one' });
    fs.writeFileSync(path.join(tmp, 'installed'), '');
    fs.writeFileSync(path.join(fake, 'kpsewhich'), `#!/bin/sh\necho "${tmp}/installed"\n`, { mode: 0o755 });
    fs.writeFileSync(path.join(fake, 'pdflatex'), '#!/bin/sh\necho pdfTeX 1\n', { mode: 0o755 });
    fs.writeFileSync(path.join(fake, 'nice'), `#!${process.execPath}
const fs = require('fs');
const out = process.argv.find((a) => a.startsWith('-output-directory=')).slice(18);
fs.writeFileSync(out + '/main.fmt', fs.readFileSync('macros.tex'));
fs.writeFileSync(out + '/main.fls', 'INPUT main.tex\\nINPUT macros.tex\\n');
if (fs.existsSync('edit')) { fs.renameSync('edit', 'macros.tex'); }
`, { mode: 0o755 });
    const PATH = process.env.PATH;
    process.env.PATH = `${fake}${path.delimiter}${PATH}`;
    process.env.COMPILE_SANDBOX = 'off';
    delete process.env.ALDINE_PREAMBLE_CACHE;
    const preamble = createRequire(import.meta.url)(path.join(compilerDir, 'preamble.js'));
    fs.mkdirSync(p.out('.'), { recursive: true });
    const prepare = () => preamble.prepare({ projectRoot: p.dir, cwd: p.dir, outAbs: p.out('.'), base: 'main', rootPath: path.join(p.dir, 'main.tex'), engine: 'pdf' });
    try {
      fs.writeFileSync(path.join(p.dir, 'edit'), 'two');
      await preamble.scheduleBuild(await prepare());
      eq(fs.readFileSync(path.join(p.dir, 'macros.tex'), 'utf8'), 'two', 'the file changed during the build');
      eq((await prepare()).status, 'miss', 'a format with the old text is not used for the new one');
      await preamble.scheduleBuild(await prepare());
      eq([(await prepare()).status, fs.readFileSync(p.out('fmt/main/main.fmt'), 'utf8')], ['hit', 'two'], 'the next build is');
    } finally { process.env.PATH = PATH; }
  }

  // ---- the real latexmk ----
  const has = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.status === 0 && !!r.stdout.trim(); };
  if (!has('latexmk', ['--version']) || !has('kpsewhich', ['article.cls'])) {
    console.log('compiler changed during a run: stand-in PASSED; real latexmk SKIPPED (no TeX here)');
  } else {
    const real = await startCompiler({});
    const loop = '\\newcount\\n\\loop\\advance\\n1 \\ifnum\\n<9000000\\repeat\n';
    const p = project('real', { 'main.tex': `\\documentclass{article}\n\\begin{document}\n\\input{part}\n${loop}\\end{document}\n`, 'part.tex': '\\typeout{PART-ONE}One.\n' });
    const run = real({ projectDir: p.projectDir });
    await until(() => fs.existsSync(p.out('main.log')), 'TeX to start');
    await until(() => fs.existsSync(p.out('main.aux')), 'TeX to begin the document');
    await sleep(500);
    p.put('part.tex', '\\typeout{PART-TWO}Two.\n');
    check(/PART-ONE/.test((await run).log), 'real latexmk: the edit came after TeX had read the file');
    check(/PART-TWO/.test((await real({ projectDir: p.projectDir })).log), 'real latexmk: and is in the next typeset');
    const at = fs.statSync(p.out('main.pdf')).mtimeMs;
    await real({ projectDir: p.projectDir });
    eq(fs.statSync(p.out('main.pdf')).mtimeMs, at, 'real latexmk: with nothing changed no typeset runs');
    console.log('compiler changed during a run: stand-in and real latexmk PASSED');
  }
} finally {
  for (const c of children) c.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
