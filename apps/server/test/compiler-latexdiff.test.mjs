/**
 * POST /latexdiff on the compile service marks up the changes between two
 * copies of a project inside DATA_DIR, and nothing in the request reaches
 * latexdiff's command line but the two paths and two fixed styles.
 *
 * - The styles are defined before latexdiff's own \providecommand lines, so
 *   they win; an answer without latexdiff's preamble marker is refused.
 * - Paths outside projectDir, an `out` that is not .tex and unknown styles
 *   are refused before anything runs.
 * - With a stand-in latexdiff on PATH: the command line is --encoding=utf8
 *   (no --flatten), --type=UNDERLINE and the two files with ./ in front;
 *   its complaint comes back on failure; past the time limit it is killed;
 *   without latexdiff the answer says it is unavailable.
 *
 * Plain node (no tsx): runs inside the compiler image as well as here.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerJs = path.resolve(here, '../../compiler/server.js');
const { applyStyle, inside } = createRequire(import.meta.url)('../../compiler/latexdiff.js');

// --- styles ---------------------------------------------------------------
const doc = '\\documentclass{article}\n%DIF PREAMBLE EXTENSION ADDED BY LATEXDIFF\n\\providecommand{\\DIFadd}[1]{x} %DIF PREAMBLE\n\\begin{document}\n';
const bold = applyStyle(doc, 'bold', 'hidden');
check(bold.indexOf('\\textbf{#1}') < bold.indexOf('\\providecommand{\\DIFadd}[1]{x}'), 'the chosen style comes before latexdiff\'s own definition');
check(bold.includes('\\providecommand{\\DIFdel}[1]{} %DIF PREAMBLE'), 'hidden deletions print nothing');
check(bold.includes('\\providecommand{\\DIFdelincludegraphics}[2][]{} %DIF PREAMBLE'), 'hidden deletions leave out deleted pictures too');
const plain = applyStyle(doc);
check(plain.includes('\\uwave{#1}') && plain.includes('\\sout{#1}'), 'the default is a wavy underline and strikeout');
eq(applyStyle('\\documentclass{article}\n\\begin{document}\n'), null, 'no latexdiff preamble marker: refused');

// --- tables ----------------------------------------------------------------
// As latexdiff 1.4 writes them. What stands before a rule or a \multicolumn
// may only expand to nothing; the marker macros do more once graphicx is loaded.
const body = (rows, deleted) => {
  const out = applyStyle(`\\documentclass{article}\n%DIF PREAMBLE EXTENSION ADDED BY LATEXDIFF\n\\begin{document}\n\\begin{tabular}{lrr}\n${rows}\n\\end{tabular}\n\\end{document}\n`, 'underline', deleted);
  return out.slice(out.indexOf('\\begin{tabular}{lrr}\n') + 21, out.indexOf('\n\\end{tabular}'));
};
const code = (tex) => tex.replace(/%.*\n/g, '').replace(/\s+/g, ' ').trim();
eq(code(body('\\DIFdelbeginFL %DIFDELCMD < \\hline\n%DIFDELCMD < %%%\n\\DIFdelendFL \\DIFaddbeginFL \\toprule\n\\DIFaddendFL Batch & a & b \\\\')),
  '\\DIFnomark \\DIFnomark \\DIFnomark \\toprule \\DIFaddendFL Batch & a & b \\\\', 'a changed rule: no marker before it');
eq(code(body('\\DIFaddbegin \\multicolumn{3}{c}{\\DIFadd{Top}} \\\\\n\\DIFaddend A & 1 & 2 \\\\')),
  '\\DIFnomark \\multicolumn{3}{c}{\\DIFadd{Top}} \\\\ \\DIFaddend A & 1 & 2 \\\\', 'an added \\multicolumn row, outside a float');
const lastRow = 'Red & 1 & 2 \\\\\n\\DIFdelbeginFL %DIFDELCMD < \\midrule\n%DIFDELCMD < %%%\n\\DIFdelFL{Total }%DIFDELCMD < & %%%\n\\DIFdelFL{7 }%DIFDELCMD < & %%%\n\\DIFdelFL{9 }%DIFDELCMD < \\\\\n%DIFDELCMD < %%%\n\\DIFdelendFL \\bottomrule';
eq(code(body(lastRow)), 'Red & 1 & 2 \\\\ \\DIFdelbeginFL \\DIFdelFL{Total }&\\DIFdelFL{7 }&\\DIFdelFL{9 }\\\\\\DIFnomark \\bottomrule', 'a deleted row has its cells and its end');
eq(code(body(lastRow, 'hidden')), 'Red & 1 & 2 \\\\ \\DIFnomark \\DIFdelFL{Total }\\DIFdelFL{7 }\\DIFdelFL{9 }\\DIFnomark \\bottomrule', 'hidden, it expands to nothing');
const wide = lastRow.replace('Red & 1 & 2', 'Red & 1');
check(!code(body(wide)).includes('&\\DIFdelFL'), 'a deleted row wider than the table now is keeps its cells out');
eq(code(body('\\DIFdelbegin %DIFDELCMD < \\hline\n%DIFDELCMD < %%%\n\\DIFdel{Red }\\DIFdelend \\DIFaddbegin \\toprule\n\\DIFadd{Blue }\\DIFaddend & 1 & 2 \\\\')),
  '\\toprule \\DIFdelbegin \\DIFdel{Red }\\DIFdelend \\DIFaddbegin \\DIFadd{Blue }\\DIFaddend & 1 & 2 \\\\', 'a rule after the deleted start of a row goes in front of it');
const cell = 'Red & \\DIFdelbeginFL \\DIFdelFL{1 }\\DIFdelendFL \\DIFaddbeginFL \\DIFaddFL{3 }\\DIFaddendFL & 2 \\\\\n\\bottomrule';
eq(body(cell), cell, 'a changed cell stays as latexdiff wrote it');

// --- paths ----------------------------------------------------------------
const dir = '/data/w';
eq(inside(dir, 'old/main.tex'), '/data/w/old/main.tex', 'a path inside');
for (const bad of ['../x.tex', 'old/../../x.tex', '/etc/passwd', '', 'a\0b', 7]) eq(inside(dir, bad), null, `refused: ${JSON.stringify(bad)}`);

// --- the endpoint, with a stand-in latexdiff --------------------------------
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-compiler-latexdiff-')));
const dataDir = path.join(tmp, 'data');
const bin = path.join(tmp, 'bin');
const emptyBin = path.join(tmp, 'empty-bin');
for (const d of [dataDir, bin, emptyBin, path.join(dataDir, 'w', 'old'), path.join(dataDir, 'w', 'new')]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(dataDir, 'w', 'old', 'main.tex'), 'old');
fs.writeFileSync(path.join(dataDir, 'w', 'new', 'main.tex'), 'new');
const argsFile = path.join(tmp, 'args');
// Writes its arguments, then behaves as STANDIN says.
fs.writeFileSync(path.join(bin, 'latexdiff'), `#!/bin/sh
printf '%s\\n' "$@" > '${argsFile}'
case "$STANDIN" in
  fail) echo "WARNING: noise" >&2; echo "Unbalanced braces in old/main.tex" >&2; exit 2 ;;
  slow) sleep 30 ;;
  *) printf '%s\\n' '\\documentclass{article}' '%DIF PREAMBLE EXTENSION ADDED BY LATEXDIFF' '\\begin{document}' 'x' '\\end{document}' ;;
esac
`, { mode: 0o755 });

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const children = [];
async function startCompiler(env) {
  const port = await freePort();
  const child = spawn(process.execPath, [compilerJs], { cwd: tmp, env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000);
  });
  return async (body) => (await fetch(`http://127.0.0.1:${port}/latexdiff`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
}
const req = { projectDir: 'w', old: 'old/main.tex', new: 'new/main.tex', out: 'new/main-changes.tex' };

try {
  const PATH = `${bin}:${process.env.PATH}`;
  const diff = await startCompiler({ PATH, LATEXDIFF_TIMEOUT_MS: '1500' });

  eq((await diff({ ...req, out: 'new/main-changes.pdf' })).reason, 'invalid', 'out must be .tex');
  eq((await diff({ ...req, old: '../../etc/passwd' })).reason, 'invalid', 'old outside projectDir');
  eq((await diff({ ...req, projectDir: '../x' })).reason, 'invalid', 'projectDir outside DATA_DIR');
  eq((await diff({ ...req, added: '--config=evil' })).reason, 'invalid', 'an unknown style is refused');
  check(!fs.existsSync(argsFile), 'nothing ran for a refused request');

  const ok = await diff({ ...req, added: 'bold' });
  eq(ok, { ok: true }, 'a comparison');
  eq(fs.readFileSync(argsFile, 'utf8').trim().split('\n'), ['--encoding=utf8', '--type=UNDERLINE', './old/main.tex', './new/main.tex'], 'latexdiff\'s command line');
  check(fs.readFileSync(path.join(dataDir, 'w', 'new', 'main-changes.tex'), 'utf8').includes('\\textbf{#1}'), 'the marked-up file has the chosen style');

  const diffFail = await startCompiler({ PATH, STANDIN: 'fail' });
  const failed = await diffFail(req);
  eq([failed.reason, failed.error], ['failed', 'Unbalanced braces in old/main.tex'], 'latexdiff\'s complaint, past its warnings');

  const diffSlow = await startCompiler({ PATH, STANDIN: 'slow', LATEXDIFF_TIMEOUT_MS: '500' });
  eq((await diffSlow(req)).reason, 'timeout', 'a slow latexdiff is killed');

  const diffNone = await startCompiler({ PATH: `${emptyBin}:${path.dirname(process.execPath)}` });
  eq((await diffNone(req)).reason, 'unavailable', 'without latexdiff');
  console.log('compiler-latexdiff: ok');
} finally {
  for (const c of children) c.kill('SIGKILL');
  fs.rmSync(tmp, { recursive: true, force: true });
}
