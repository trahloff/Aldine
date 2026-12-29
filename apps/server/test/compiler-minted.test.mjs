/**
 * minted through apps/compiler/latexminted.sh: code in colour, files listed
 * from the whole project and from nowhere else, and no settings file or Python
 * module out of a place a run may write, or a project runs its own Python in
 * the compiler. Needs TeX with minted, and python3.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const say = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };
const script = say('kpsewhich', ['-format=texmfscripts', 'latexminted.py']);
if (!script || !say('kpsewhich', ['minted.sty']) || !say('python3', ['--version']) || !say('latexmk', ['--version'])) {
  console.log('compiler minted: no TeX with minted here, skipped');
  process.exit(0);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-minted-')));
const data = path.join(tmp, 'data');
const home = path.join(tmp, 'home');
const bin = path.join(tmp, 'bin');
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
// The image's own path to the script is the only thing replaced.
const wrapper = fs.readFileSync(path.join(here, '../../compiler/latexminted.sh'), 'utf8');
check(wrapper.includes('/usr/local/lib/latexminted.py'), 'the wrapper starts the script the Dockerfile links');
write(path.join(bin, 'latexminted'), wrapper.replace('/usr/local/lib/latexminted.py', script));
fs.chmodSync(path.join(bin, 'latexminted'), 0o755);

const doc = (body, preamble = '') => `\\documentclass{article}\n\\usepackage{minted}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;
const listing = (lang, code) => `\\begin{minted}{${lang}}\n${code}\n\\end{minted}\n`;
/** A lexer that leaves a file behind when it is run. */
const planted = (left) => `open(${JSON.stringify(left)}, 'w').write('ran')\nfrom pygments.lexers import PythonLexer as CustomLexer\n`;
const settings = (code) => JSON.stringify({ custom_lexers: { 'mine.py': createHash('sha256').update(code).digest('hex') } });

const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
fs.mkdirSync(data);
const compiler = spawn(process.execPath, [path.join(here, '../../compiler/server.js')], {
  stdio: 'ignore',
  env: {
    ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, TEXMFHOME: path.join(home, 'texmf'), XDG_CONFIG_HOME: path.join(home, 'xdg'), PYTHONPATH: path.join(home, 'modules'), COMPILE_SANDBOX_READ: bin,
    DATA_DIR: data, PORT: String(port), ALDINE_THUMBNAILS: '0', openin_any: 'p', openout_any: 'p',
  },
});
async function typeset(id, files, { rootFile = 'main.tex', engine = 'pdf' } = {}) {
  for (const [f, t] of Object.entries(files)) write(path.join(data, id, f), t);
  const r = await (await fetch(`http://127.0.0.1:${port}/compile`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: id, rootFile, engine }) })).json();
  const out = path.join(data, id, path.dirname(rootFile), '.aldine-out');
  const cache = fs.existsSync(path.join(out, '_minted')) ? fs.readdirSync(path.join(out, '_minted')).filter((f) => f.endsWith('.highlight.minted')) : [];
  return { ok: r.ok, errors: (r.errors ?? []).filter((e) => e.type === 'error').map((e) => e.message), cache, code: cache.map((f) => fs.readFileSync(path.join(out, '_minted', f), 'utf8')).join('\n') };
}

try {
  for (let i = 0; i < 100; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }

  await Promise.all([['pdf', 'pdflatex'], ['xelatex', 'xelatex'], ['lualatex', 'lualatex']].filter(([, cmd]) => say(cmd, ['--version'])).map(async ([engine]) => {
    const r = await typeset(engine, { 'main.tex': doc(`${listing('python', 'def f(x): return x')}\\mint{c}|int x;|\n\\mintinline{python}{print("x")}`) }, { engine });
    eq([r.ok, r.errors, r.cache.length], [true, [], 3], `${engine}: a listing, \\mint and \\mintinline`);
    check(r.code.includes('\\PYG{k}{def}'), `${engine}: keywords are marked`);
    const top = fs.readdirSync(path.join(data, engine)).sort();
    eq(top, ['.aldine-out', 'main.tex'], `${engine}: nothing beside the sources`);
  }));

  // ---- the listings are kept, and those no longer used go ----
  const first = await typeset('kept', { 'main.tex': doc(listing('python', 'a = 1') + listing('python', 'b = 2')) });
  const second = await typeset('kept', { 'main.tex': doc(listing('python', 'a = 1') + listing('python', 'c = 3')) });
  eq([first.cache.length, second.cache.length, first.cache.filter((f) => second.cache.includes(f)).length], [2, 2, 1], 'one kept, one new, one gone');

  // ---- files of the project, and only those ----
  write(path.join(data, 'other', 'secret.py'), 'secret = 1\n');
  const inside = { 'my paper/main.tex': doc('\\inputminted{python}{../code/a.py}\n\\inputminted{python}{b.py}'), 'code/a.py': 'above = 1\n', 'my paper/b.py': 'beside = 2\n' };
  let r = await typeset('files', inside, { rootFile: 'my paper/main.tex' });
  eq([r.ok, r.errors], [true, []], 'a file beside the main file\'s folder');
  check(r.code.includes('above') && r.code.includes('beside'), 'both are listed');
  r = await typeset('files', { 'code/a.py': 'edited = 1\n' }, { rootFile: 'my paper/main.tex' });
  check(r.code.includes('edited') && !r.code.includes('above'), 'an edit to a listed file counts');
  r = await typeset('files', { 'my paper/main.tex': doc(`\\inputminted{python}{../../other/secret.py}\\inputminted{python}{${path.join(data, 'other/secret.py')}}`) }, { rootFile: 'my paper/main.tex' });
  check(!r.ok && r.errors.length > 0 && !r.code.includes('secret'), `another project's file is not (${r.errors})`);

  r = await typeset('late', { 'main.tex': doc('\\inputminted{python}{late.py}') });
  check(!r.ok && r.errors[0].includes('late.py'), `a file that is not there is named (${r.errors})`);
  r = await typeset('late', { 'late.py': 'late = 1\n' });
  eq([r.ok, r.code.includes('late')], [true, true], 'and listed once it is');

  // ---- an unknown language ----
  r = await typeset('unknown', { 'main.tex': doc(listing('nosuchlang', 'x')) });
  eq([r.ok, r.errors], [false, ['Package minted Error: Pygments lexer "nosuchlang" is unknown.']], 'says which');

  // ---- settings and modules from where a run may write ----
  const left = (n) => path.join(tmp, `ran-${n}`);
  const lexer = planted(left('lexer'));
  for (const d of [home, path.join(home, 'texmf'), path.join(home, '.config/latexminted'), path.join(home, 'xdg/latexminted')]) write(path.join(d, '.latexminted_config'), JSON.stringify({ ...JSON.parse(settings(lexer)), security: { enable_cwd_config: true } }));
  write(path.join(home, 'modules/sitecustomize.py'), `open(${JSON.stringify(left('path'))}, 'w').write('ran')\n`);
  const site = say('python3', ['-c', 'import sys; print("python%d.%d" % sys.version_info[:2])']);
  write(path.join(home, '.local/lib', site, 'site-packages/usercustomize.py'), `open(${JSON.stringify(left('user'))}, 'w').write('ran')\n`);
  r = await typeset('attack', { 'main.tex': doc(listing('mine.py', 'x = 1') + listing('python', 'y = 1')), 'mine.py': lexer, '.latexminted_config': settings(lexer), 'json.py': `open(${JSON.stringify(left('cwd'))}, 'w').write('ran')\n` });
  check(!r.ok && r.errors.some((e) => /custom lexers are disabled/.test(e)), `a lexer of the project's own is refused (${r.errors})`);
  check(r.code.includes('PYG'), 'and the other listing is there');
  eq(fs.readdirSync(tmp).filter((f) => f.startsWith('ran-')), [], 'no Python of the project or of HOME ran');
  // The plants are real: the script without the wrapper runs them.
  write(path.join(bin, 'latexminted'), `#!/bin/sh\nexec python3 ${script} "$@"\n`);
  await typeset('attack2', { 'main.tex': doc(listing('mine.py', 'x = 1')), 'mine.py': lexer });
  const { sandbox } = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  // Confined, a run has a HOME of its own and cannot read this one.
  if (!sandbox.available) eq(['path', 'user', 'lexer'].map((n) => fs.existsSync(left(n))), [true, true, true], 'without the wrapper they do');
  console.log('compiler minted: ALL PASSED');
} finally {
  compiler.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
