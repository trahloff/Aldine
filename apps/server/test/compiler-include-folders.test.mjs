/**
 * \include{chapters/one} from an empty output folder: TeX writes
 * chapters/one.aux there and stops at the first folder that is missing.
 * Needs TeX.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const has = (cmd) => spawnSync(cmd, ['--version']).status === 0;
if (!has('latexmk') || !has('pdflatex')) { console.log('compiler include folders: no TeX here, skipped'); process.exit(0); }

const data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-include-')));
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const compiler = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(port), COMPILE_SANDBOX: 'off' } });
try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const project = (id) => {
    const files = { 'main.tex': '\\documentclass{article}\n\\begin{document}\n\\include{a/x}\\include{b/c/y}\\include{"my chapters/z"}\n\\end{document}\n', 'a/x.tex': 'A.\n', 'b/c/y.tex': 'B.\n', 'my chapters/z.tex': 'C.\n' };
    for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(data, id, f)), { recursive: true }); fs.writeFileSync(path.join(data, id, f), t); }
  };
  const typeset = async (id, extra) => {
    const r = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: id, rootFile: 'main.tex', engine: 'pdf', ...extra }) });
    const text = await r.text();
    return { status: r.status, text, ...JSON.parse(text) };
  };
  for (const engine of ['pdf', ...(has('xelatex') ? ['xelatex'] : [])]) {
    project(engine);
    const r = await typeset(engine, { engine });
    eq([r.status, r.ok, /\((\d+) pages?/.exec(r.log)?.[1]], [200, true, '3'], `${engine}: files from three folders, one with a space`);
  }
  // with a bibliography and a table of contents, which need the passes the folders would use up
  project('book');
  fs.writeFileSync(path.join(data, 'book/main.tex'), '\\documentclass{article}\n\\begin{document}\n\\tableofcontents\n\\include{a/x}\nSee \\cite{leaf}.\n\\include{b/c/y}\\include{d/w}\n\\bibliographystyle{plain}\n\\bibliography{tea}\n\\end{document}\n');
  fs.writeFileSync(path.join(data, 'book/a/x.tex'), '\\section{Leaves}\nA.\n');
  // BibTeX takes no space in the name of an .aux file, so none here
  fs.mkdirSync(path.join(data, 'book/d'));
  fs.writeFileSync(path.join(data, 'book/d/w.tex'), 'D.\n');
  fs.writeFileSync(path.join(data, 'book/tea.bib'), '@book{leaf, author={Ada Leaf}, title={On Tea}, year={1999}, publisher={Kettle}}\n');
  const book = await typeset('book', {});
  eq([book.ok, book.errors.map((e) => e.message)], [true, []], 'a paper with a bibliography settles in one request');
  project('draft');
  const draft = await typeset('draft', { draft: true });
  check(draft.pdf, `a draft typesets: ${JSON.stringify(draft.errors)}`);
  eq((await typeset('draft', {})).ok, true, 'and so does the run after it');

  // stopped in the run after the folders were made: the next request typesets instead of repeating the first failure
  project('stopped');
  const main = path.join(data, 'stopped/main.tex');
  fs.writeFileSync(main, fs.readFileSync(main, 'utf8').replace('\\begin{document}', '\\count255=0 \\loop\\ifnum\\count255<3000000 \\advance\\count255 by1 \\repeat\n\\begin{document}'));
  const first = typeset('stopped', {});
  const log = () => { try { return fs.readFileSync(path.join(data, 'stopped/.aldine-out/main.log'), 'latin1'); } catch { return ''; } };
  for (let i = 0; i < 3000 && !(fs.existsSync(path.join(data, 'stopped/.aldine-out/a')) && !log().includes("I can't write")); i++) await new Promise((r) => setTimeout(r, 20));
  await fetch(`http://127.0.0.1:${port}/stop`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: 'stopped' }) });
  eq((await first).stopped, true, 'the typeset is stopped');
  const next = await typeset('stopped', {});
  eq([next.ok, next.errors.map((e) => e.message)], [true, []], 'the next one succeeds');

  // a file where the folder has to go
  project('blocked');
  fs.mkdirSync(path.join(data, 'blocked/.aldine-out'));
  fs.writeFileSync(path.join(data, 'blocked/.aldine-out/a'), '');
  const blocked = await typeset('blocked', {});
  eq([blocked.status, blocked.ok, blocked.text.includes(data)], [200, false, false], 'TeX\'s error, not the server\'s path');
} finally {
  compiler.kill('SIGKILL');
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
}
console.log('compiler include folders: ok');
