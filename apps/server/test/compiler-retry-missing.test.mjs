/**
 * A typeset that failed on a missing file really runs again on the next
 * request: latexmk repeats a failure until a file it knows of changes, and a
 * package, font, .bst or .bib installed on the server since is none.
 *
 * First against a latexmk stand-in that keeps its verdict as the real one
 * does and records whether it was forced (-g): one forced run per request
 * for a missing file, none for a syntax error or a document that typesets.
 * Then, where TeX is installed, against the real latexmk, with the package
 * "installed" into a temporary TEXMFHOME.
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
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-retry-missing-')));
const children = [];

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
async function start(dataDir, env) {
  const port = await freePort();
  const child = spawn(process.execPath, [compilerJs], {
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });
  return async (name, body = {}) => {
    const res = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: `projects/${name}`, rootFile: 'main.tex', ...body }) });
    return res.json();
  };
}
const write = (file, content) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, content); };
const errorsOf = (r) => (r.errors || []).filter((e) => e.type === 'error').map((e) => e.message).join('; ');

try {
  // ---- the stand-in ----
  {
    const dataDir = path.join(tmp, 'fake-data');
    const installed = path.join(tmp, 'installed');
    const runs = path.join(tmp, 'runs');
    const bin = path.join(tmp, 'bin');
    fs.mkdirSync(installed);
    write(path.join(bin, 'latexmk'), `#!/bin/sh
forced=no
for a in "$@"; do [ "$a" = -g ] && forced=yes; root="$a"; done
dir=$(dirname "$root"); out="$dir/.aldine-out"
echo $forced >> "$ALDINE_TEST_RUNS"
want=$(cat "$dir/want"); kind=$(cat "$dir/kind")
if [ -e "$out/verdict" ] && [ $forced = no ]; then
  cat "$out/verdict"
  [ -e "$out/failed" ] && exit 12
  exit 0
fi
rm -f "$out/verdict" "$out/failed" "$out/main.blg"
echo '%PDF-1.5' > "$out/main.pdf"
echo '\\openout1 = \`main.aux'"'." > "$out/main.log"
echo ok > "$out/verdict"
[ $kind != syntax ] && [ -e "$ALDINE_TEST_INSTALLED/$want" ] && exit 0
case $kind in
  package) printf '%s\\n' "! LaTeX Error: File \\\`$want' not found." '' 'l.3 \\begin' > "$out/main.log"; rule=pdflatex ;;
  font) printf '%s\\n' './main.tex:3: Package fontspec Error: ' "(fontspec)                The font \\"$want\\" cannot be found; this may be but" '' 'l.3 \\begin' > "$out/main.log"; rule=xelatex ;;
  program) printf '%s\\n' './main.tex:3: Package minted Error: minted v3+ executable is not installed, is not added to PATH' '' 'l.3 \\begin' > "$out/main.log"; rule=pdflatex ;;
  extern) printf '%s\\n' '/tex/memoize.sty:1609: Package memoize Error: Extraction of externs from document "main.pdf" using method "perl" was unsuccessful.' '' 'l.1609 }' > "$out/main.log"; rule=pdflatex ;;
  syntax) printf '%s\\n' './main.tex:3: Undefined control sequence.' 'l.3 \\nosuch' '(./main.tex: Package x Info: File y not found)' > "$out/main.log"; rule=pdflatex ;;
  bst) echo "I couldn't open style file $want" > "$out/main.blg"; rule='bibtex .aldine-out/main' ;;
  bib) printf '%s\\n' 'Reason: I am configured only to use bibtex/biber if all .bib files exist,' "but the following didn't:" "  $want" 'Latexmk: All targets are up-to-date' > "$out/verdict"; cat "$out/verdict"; exit 0 ;;
esac
touch "$out/failed"
printf '%s\\n' 'Collected error summary (may duplicate other messages):' "  $rule: gave an error in previous invocation of latexmk." > "$out/verdict"
exit 12
`);
    write(path.join(bin, 'kpsewhich'), `#!/bin/sh
for a in "$@"; do [ -e "$ALDINE_TEST_INSTALLED/$a" ] && echo "$ALDINE_TEST_INSTALLED/$a"; done
exit 0
`);
    for (const f of ['latexmk', 'kpsewhich']) fs.chmodSync(path.join(bin, f), 0o755);
    const compile = await start(dataDir, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, ALDINE_TEST_RUNS: runs, ALDINE_TEST_INSTALLED: installed });
    /** One request, and the latexmk runs it took: "no" plain, "yes" forced. */
    const typeset = async (name, body) => {
      fs.rmSync(runs, { force: true });
      const r = await compile(name, body);
      return { r, runs: fs.readFileSync(runs, 'utf8').trim().split('\n') };
    };
    const project = (name, kind, want) => {
      for (const [f, c] of Object.entries({ 'main.tex': 'x\n', kind, want })) write(path.join(dataDir, 'projects', name, f), c);
    };

    // The engine's own failures are looked at again on every request.
    for (const [kind, want] of [['package', 'zz.sty'], ['font', 'zz.otf'], ['program', 'zz'], ['extern', 'zy']]) {
      project(kind, kind, want);
      let t = await typeset(kind);
      eq(t.r.ok, false, `${kind}: missing at first`);
      eq(t.runs, ['no'], `${kind}: a run that found out itself is not repeated`);
      t = await typeset(kind);
      eq(t.r.ok, false, `${kind}: still missing`);
      eq(t.runs, ['no', 'yes'], `${kind}: the next request looks again, once`);
      fs.writeFileSync(path.join(installed, want), '');
      t = await typeset(kind);
      eq(t.r.ok, true, `${kind}: typesets once it is installed (${errorsOf(t.r)})`);
      t = await typeset(kind);
      eq(t.runs, ['no'], `${kind}: and is not forced after that`);
    }

    // The bibliography's are looked up, and run again only when found.
    for (const [kind, want] of [['bst', 'zz.bst'], ['bib', 'zz.bib']]) {
      project(kind, kind, want);
      await typeset(kind);
      let t = await typeset(kind);
      eq(t.runs, ['no'], `${kind}: nothing is forced while the file is missing`);
      fs.writeFileSync(path.join(installed, want), '');
      t = await typeset(kind);
      eq(t.runs, ['no', 'yes'], `${kind}: a file that is there now is picked up`);
      eq(t.r.ok, true, `${kind}: and the document typesets (${errorsOf(t.r)})`);
      t = await typeset(kind);
      eq(t.runs, ['no'], `${kind}: and is not forced after that`);
    }

    // Anything else keeps latexmk's verdict.
    project('syntax', 'syntax', 'none');
    await typeset('syntax');
    eq((await typeset('syntax')).runs, ['no'], 'a mistake in the document is not typeset again unchanged');
  }

  // ---- real TeX ----
  const has = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }).status === 0;
  if (!has('latexmk', ['--version']) || !has('kpsewhich', ['graphicx.sty']) || !has('kpsewhich', ['plain.bst'])) {
    console.log('compiler retry after a missing file: stand-in PASSED; real latexmk SKIPPED (no TeX here)');
  } else {
    const dataDir = path.join(tmp, 'data');
    const texmf = path.join(tmp, 'texmf');
    fs.mkdirSync(texmf);
    const compile = await start(dataDir, { TEXMFHOME: texmf });
    const doc = (pre, body) => `\\documentclass{article}\n${pre}\n\\begin{document}\nHi ${body}\n\\end{document}\n`;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    const bib = '@book{k,author={A B},title={Zebratitle},year={2000},publisher={P}}\n';
    const bst = fs.readFileSync(spawnSync('kpsewhich', ['plain.bst'], { encoding: 'utf8' }).stdout.trim());
    const cases = {
      package: [doc('\\usepackage{zzpkg}', ''), {}, () => write(path.join(texmf, 'tex/latex/zzpkg/zzpkg.sty'), '\\ProvidesPackage{zzpkg}\n')],
      image: [doc('\\usepackage{graphicx}', '\\includegraphics{figs/plot}'), {}, (dir) => write(path.join(dir, 'figs/plot.png'), png)],
      style: [doc('', '\\cite{k}\\bibliographystyle{zzst}\\bibliography{refs}'), { 'refs.bib': bib }, () => write(path.join(texmf, 'bibtex/bst/zzst.bst'), bst)],
    };
    for (const [name, [tex, files, add]] of Object.entries(cases)) {
      const dir = path.join(dataDir, 'projects', name);
      for (const [f, c] of Object.entries({ 'main.tex': tex, ...files })) write(path.join(dir, f), c);
      eq((await compile(name)).ok, false, `${name}: fails while the file is missing`);
      eq((await compile(name)).ok, false, `${name}: and again`);
      add(dir);
      const r = await compile(name);
      eq(r.ok, true, `${name}: typesets once it is there (${errorsOf(r)})`);
    }
    // A shared .bib that is missing is no error, only an empty bibliography.
    const dir = path.join(dataDir, 'projects', 'shared-bib');
    write(path.join(dir, 'main.tex'), doc('', '\\cite{k}\\bibliographystyle{plain}\\bibliography{zzrefs}'));
    await compile('shared-bib');
    check(!fs.existsSync(path.join(dir, '.aldine-out', 'main.bbl')), 'no bibliography without its .bib');
    write(path.join(texmf, 'bibtex/bib/zzrefs.bib'), bib);
    await compile('shared-bib');
    check(fs.readFileSync(path.join(dir, '.aldine-out', 'main.bbl'), 'utf8').includes('Zebratitle'), 'a shared .bib installed later is read');
    console.log('compiler retry after a missing file: ALL PASSED');
  }
} finally {
  for (const c of children) c.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
