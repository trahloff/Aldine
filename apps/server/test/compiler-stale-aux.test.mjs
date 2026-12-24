/**
 * An .aux left by a version of the document that loaded another package
 * (another branch, a package taken out) names commands the document no longer
 * has. TeX stops at the 100th error before it writes a new .aux, so the
 * document would fail for good: the compiler removes the old files and typesets
 * once more. A command unknown inside a caption came from the text and would
 * come back; that run stays one run.
 *
 * The real compiler script; latexmk on PATH fails as TeX does while the .aux
 * it finds has an unknown command, and counts its runs.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from './assert.mjs';

const compilerJs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/server.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-stale-aux-')));
const dataDir = path.join(tmp, 'data');
const runs = path.join(tmp, 'runs');
fs.mkdirSync(path.join(tmp, 'bin'));
fs.writeFileSync(path.join(tmp, 'bin', 'latexmk'), `#!/bin/sh
for a in "$@"; do root="$a"; done
out="$(dirname "$root")/.aldine-out"
echo run >> "$ALDINE_TEST_RUNS"
mkdir -p "$out"
if [ -e "$out/main.aux" ]; then
  { echo '(./main.tex (./.aldine-out/main.aux'; echo './.aldine-out/main.aux:2: Undefined control sequence.'; cat "$out/main.aux"; echo '                 {tea}'; } > "$out/main.log"
  exit 12
fi
echo '%PDF-1.5' > "$out/main.pdf"
echo 'Output written on main.pdf (1 page, 9 bytes).' > "$out/main.log"
`, { mode: 0o755 });

const project = (name, context) => {
  const dir = path.join(dataDir, 'projects', name);
  fs.mkdirSync(path.join(dir, '.aldine-out'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'main.tex'), '\\documentclass{article}\\begin{document}x\\end{document}\n');
  fs.writeFileSync(path.join(dir, '.aldine-out', 'main.aux'), `${context}\n`);
};
project('package', 'l.2 \\teapot@used');
project('caption', 'l.2 ...{lof}{\\contentsline {figure}{\\teapot');

const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => resolve(p)); }); });
const child = spawn(process.execPath, [compilerJs], {
  env: { ...process.env, PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', ALDINE_TEST_RUNS: runs },
  stdio: ['ignore', 'pipe', 'inherit'],
});
try {
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });
  const typeset = async (name) => {
    fs.writeFileSync(runs, '');
    const res = await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: `projects/${name}`, rootFile: 'main.tex' }) });
    return { ok: (await res.json()).ok, runs: fs.readFileSync(runs, 'utf8').trim().split('\n').length };
  };
  eq(await typeset('package'), { ok: true, runs: 2 }, 'a command a package left in the .aux: typeset again without it');
  eq(await typeset('caption'), { ok: false, runs: 1 }, 'an unknown command in a caption: one run, reported as it is');
  console.log('compiler-stale-aux: ok');
} finally {
  child.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
