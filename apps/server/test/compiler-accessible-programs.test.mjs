/**
 * Accessible PDFs of papers that have other programs at work while they are
 * typeset, with each engine: code coloured by minted is code, and a drawing
 * memoize keeps is the drawing in its source, with nothing written beside
 * the paper. Needs TeX and what /health asks for.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const has = (cmd, args = ['--version']) => spawnSync(cmd, args).status === 0;
if (!has('latexmk') || !has('kpsewhich', ['memoize.sty'])) { console.log('compiler accessible programs: no TeX here, skipped'); process.exit(0); }

const data = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-programs-')));
const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const compiler = spawn(process.execPath, [fileURLToPath(new URL('../../compiler/server.js', import.meta.url))], { stdio: 'ignore', env: { ...process.env, DATA_DIR: data, PORT: String(port), ALDINE_THUMBNAILS: '0' } });

const paper = (preamble, body) => `\\documentclass{article}\n${preamble}\n\\title{The Mill}\\author{Ada Leaf}\n\\begin{document}\\maketitle\n${body}\n\\end{document}\n`;
async function accessible(id, engine, files, rootFile = 'main.tex') {
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(data, id, f)), { recursive: true }); fs.writeFileSync(path.join(data, id, f), t); }
  const res = await fetch(`http://127.0.0.1:${port}/accessible`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: id, rootFile, engine, web: true }) });
  const made = await res.json();
  eq([made.ok, made.error, made.reason], [true, null, null], `${id}: the PDF is made`);
  return { ...made.report, page: fs.readFileSync(path.join(data, id, made.web), 'utf8').replace(/<img[^>]*>/g, '<img>') };
}

try {
  let health = null;
  for (let i = 0; i < 100 && !health; i++) { try { health = await (await fetch(`http://127.0.0.1:${port}/health`)).json(); } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const engines = ['pdf', 'lualatex', 'xelatex'].filter((e) => health.accessible?.[e]);
  for (const engine of engines) {
    if (has('latexminted')) {
      const { page, notes } = await accessible(`minted-${engine}`, engine, {
        'main.tex': paper('\\usepackage{minted}', 'Code below.\n\\begin{minted}{python}\ndef grind(rye):\n    return "flour"\n\\end{minted}\nThen \\mintinline{python}{print(1)} and a file.\n\\inputminted{python}{b.py}\nThe end.'), 'b.py': 'grind(oats)\n',
      });
      eq(notes, [], `${engine}, minted: nothing is in doubt`);
      // how far a line is set in is heard, and not seen
      const seen = page.replace(/<span class="words">[^<]*<\/span>/g, '');
      check(page.includes('<span class="words">indent 1, </span>return'), `${engine}, minted: the indent is told`);
      const code = [...seen.matchAll(/<code[^>]*>([^<]*)<\/code>/g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
      eq(code, ['def grind(rye): return &quot;flour&quot;', 'print(1)', 'grind(oats)'], `${engine}, minted: what is code`);
    }

    // the author's own settings are read, and nothing is written beside the paper, also while it runs
    for (const dir of ['', 'paper/']) {
      const id = `memoize-${engine}-${dir ? 'top' : 'main'}`;
      const files = {
        [`${dir}main.tex`]: paper('\\usepackage{memoize,tikz}', `\\typeout{MARK-\\ownsettings}\\directlook\nA drawing below.\n\n\\begin{tikzpicture}\\draw (0,0) circle (1);\\node at (0,0) {hub};\\end{tikzpicture}\n\nThe end.${dir ? '\n\\input{paper/more}' : ''}`),
        [`${dir}memoize.cfg`]: '\\gdef\\ownsettings{read}\\gdef\\directlook{\\ifmemoize\\errmessage{memoize is on}\\fi}\n', [`${dir}more.tex`]: ' More.\n',
      };
      const seen = new Set();
      const look = setInterval(() => { try { for (const f of fs.readdirSync(path.join(data, id, dir))) seen.add(f); } catch { /* not there yet */ } }, 20);
      const { page, notes, figures } = await accessible(id, engine, files, `${dir}main.tex`);
      clearInterval(look);
      eq(notes, [], `${id}: nothing is in doubt`);
      eq(figures.map((x) => [x.kind, x.file, x.line]), [['drawing', `${dir}main.tex`, 8]], `${id}: the drawing and its place in the source`);
      check(page.includes(dir ? 'The end. More.' : 'The end.'), `${id}: and the text goes on`);
      check(fs.readFileSync(path.join(data, id, dir, '.aldine-out/main.log'), 'latin1').includes('MARK-read'), `${id}: its settings are read`);
      eq([...seen].sort(), ['.aldine-out', 'main.tex', 'memoize.cfg', 'more.tex'], `${id}: no other file while it ran`);
      for (const [f, text] of Object.entries(files)) eq(fs.readFileSync(path.join(data, id, f), 'utf8'), text, `${id}: ${f} is what it was`);
    }
  }
  console.log(`compiler accessible programs: ALL PASSED (${engines.join(', ')})`);
} finally {
  compiler.kill();
  fs.rmSync(data, { recursive: true, force: true });
}
