/**
 * \bibliography{./refs} and \bibliographystyle{../bst/style} name files as
 * seen from the main document, although BibTeX runs in the output folder.
 * Needs TeX.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const has = (cmd, args = ['--version']) => spawnSync(cmd, args).status === 0;
if (!has('latexmk') || !has('pdflatex') || !has('bibtex')) { console.log('compiler dot paths: no TeX here, skipped'); process.exit(0); }

const data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-dot-paths-')));
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
// openout_any as in the image: it refuses names in a hidden folder, which .aldine-out is
const compiler = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(port), COMPILE_SANDBOX: 'off', openin_any: 'p', openout_any: 'p' } });
try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const style = fs.readFileSync(spawnSync('kpsewhich', ['plain.bst'], { encoding: 'utf8' }).stdout.trim(), 'utf8');
  const book = (title, key = 'k') => `@book{${key}, author={Ada Leaf}, title={${title}}, year={1999}, publisher={Kettle}}\n`;
  const doc = (body, preamble = '') => `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;
  const paper = (bst, bib, preamble) => doc(`See \\cite{k}.\n\\bibliographystyle{${bst}}\n\\bibliography{${bib}}`, preamble);
  /** Typesets a project of `files` and answers with what its .bbl files say. */
  const typeset = async (id, files, rootFile = 'main.tex') => {
    const dir = path.join(data, id);
    for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }
    const r = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: id, rootFile, engine: 'pdf' }) });
    const run = await r.json();
    const out = path.join(dir, path.dirname(rootFile), '.aldine-out');
    for (const [f, t] of Object.entries(files)) eq(fs.readFileSync(path.join(dir, f), 'utf8'), t, `${id}: ${f} is as it was`);
    const bbl = fs.readdirSync(out).filter((f) => f.endsWith('.bbl')).sort().map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join('');
    return { ok: run.ok, errors: run.errors.filter((e) => e.type === 'error').map((e) => e.message), undefined: /Citation .* undefined/.test(run.log), bbl };
  };
  const cited = (r, title, what) => {
    eq([r.ok, r.errors, r.undefined], [true, [], false], what);
    check(r.bbl.includes(title), `${what}: the .bbl holds "${title}": ${r.bbl}`);
  };

  const here = { 'main.tex': paper('./bst/style', './refs'), 'bst/style.bst': style, 'refs.bib': book('On Tea') };
  cited(await typeset('here', here), 'On Tea', './ from the project folder');
  cited(await typeset('here', { ...here, 'refs.bib': book('On Coffee') }), 'On Coffee', 'a changed ./refs.bib is read again');
  cited(await typeset('mixed', { 'main.tex': paper('plain', './refs.bib,bib/more').replace('\\cite{k}', '\\cite{k,m}'), 'refs.bib': book('On Tea'), 'bib/more.bib': book('On Milk', 'm') }), 'On Milk', './ beside a name without it');
  cited(await typeset('my paper', { 'sub dir/main file.tex': paper('../bst/style', '../refs'), 'bst/style.bst': style, 'refs.bib': book('Outer'), 'sub dir/refs.bib': book('Inner') }, 'sub dir/main file.tex'), 'Outer', '../ from a subfolder, not from the output folder');
  if (has('kpsewhich', ['bibunits.sty'])) {
    const unit = (key) => `\\begin{bibunit}[./style]\\cite{${key}}\\putbib[./refs]\\end{bibunit}\n`;
    const units = await typeset('units', { 'main.tex': doc(unit('k') + unit('m'), '\\usepackage{bibunits}\n'), 'style.bst': style, 'refs.bib': book('On Tea') + book('On Milk', 'm') });
    cited(units, 'On Tea', 'one bibliography per unit: the first');
    cited(units, 'On Milk', 'one bibliography per unit: the second');
  }

  // what worked before: names without a dot, ../ counted from the output folder, a file the document writes itself
  cited(await typeset('plain', { 'main.tex': paper('bst/style', 'refs'), 'bst/style.bst': style, 'refs.bib': book('On Tea') }), 'On Tea', 'names without a dot');
  cited(await typeset('from-output', { 'main.tex': paper('../bst/style', 'refs'), 'bst/style.bst': style, 'refs.bib': book('On Tea') }), 'On Tea', '../ that only the output folder can mean');
  cited(await typeset('written', { 'main.tex': paper('plain', './own', `\\begin{filecontents*}[overwrite]{own.bib}\n${book('Written')}\\end{filecontents*}\n`), 'own.bib': book('Old') }), 'Written', 'a ./ file the document wrote');
  console.log('compiler dot paths: ALL PASSED');
} finally {
  compiler.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
