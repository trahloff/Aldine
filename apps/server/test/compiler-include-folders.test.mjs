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
  project('draft');
  const draft = await typeset('draft', { draft: true });
  check(draft.pdf, `a draft typesets: ${JSON.stringify(draft.errors)}`);
  eq((await typeset('draft', {})).ok, true, 'and so does the run after it');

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
