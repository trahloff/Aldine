/**
 * Live pages with minted: a listing keeps its colours while it is edited. Its
 * program stays loaded beside the engine (apps/compiler/liveminted.py), and
 * what it makes must be what a full typeset makes: pages are compared as
 * pixels. Needs Linux, TeX with minted, gcc, Ghostscript and python3.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { textChange } from '../src/live-change.ts';

const compilerDir = fileURLToPath(new URL('../../compiler/', import.meta.url));
const say = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };
const script = say('kpsewhich', ['-format=texmfscripts', 'latexminted.py']);
if (process.platform !== 'linux' || !script || !say('kpsewhich', ['minted.sty']) || !['latexmk', 'python3', 'gcc', 'gs'].every((c) => say(c, ['--version']))) {
  console.log('compiler live minted: skipped, needs Linux and TeX with minted, gcc, gs and python3');
  process.exit(0);
}

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-minted-')));
const [data, home, bin] = ['data', 'home', 'bin'].map((d) => path.join(tmp, d));
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const lib = path.join(tmp, 'live.so');
eq(spawnSync('gcc', ['-O2', '-Wall', '-Werror', '-Wno-format-truncation', '-shared', '-fPIC', '-o', lib, path.join(compilerDir, 'live.c'), '-ldl'], { encoding: 'utf8' }).stderr, '', 'live.c compiles without warnings');
write(path.join(bin, 'latexminted'), fs.readFileSync(path.join(compilerDir, 'latexminted.sh'), 'utf8').replace('/usr/local/lib/latexminted.py', script));
fs.chmodSync(path.join(bin, 'latexminted'), 0o755);

// Settings that would let the project's own Python run, where a run may be able to write.
const left = path.join(tmp, 'ran');
const lexer = `open(${JSON.stringify(left)}, 'w').write('ran')\nfrom pygments.lexers import PythonLexer as CustomLexer\n`;
const settings = JSON.stringify({ custom_lexers: { 'mine.py': createHash('sha256').update(lexer).digest('hex') } });
for (const d of [home, path.join(home, 'texmf'), path.join(home, '.config/latexminted')]) write(path.join(d, '.latexminted_config'), settings);
write(path.join(home, 'modules/sitecustomize.py'), lexer);

const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const compiler = spawn(process.execPath, [path.join(compilerDir, 'server.js')], {
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, HOME: home, TEXMFHOME: path.join(home, 'texmf'), PYTHONPATH: path.join(home, 'modules'), COMPILE_SANDBOX_READ: bin,
    DATA_DIR: data, PORT: String(port), LIVE_PAGES_LIB: lib, TMPDIR: tmp, ALDINE_THUMBNAILS: '0', openin_any: 'p', openout_any: 'p',
  },
});
const post = (route, id, body, signal) => fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: id, rootFile: 'main.tex', ...body }) });
const pixels = (pdf, page = 1) => createHash('sha1').update(spawnSync('gs', ['-q', '-dBATCH', '-dNOPAUSE', '-sDEVICE=ppmraw', '-r60', `-dFirstPage=${page}`, `-dLastPage=${page}`, '-sOutputFile=-', '-'], { input: pdf, maxBuffer: 1 << 26 }).stdout).digest('hex');
const servers = () => Number(say('sh', ['-c', `pgrep -fc '[l]iveminted.py.*latexminted' || true`]));

const words = 'some plain words that fill the line and go on for a while until it is long enough. ';
const listing = (n) => `\\begin{minted}{python}\nclass Thing${n}(object):\n    def value(self):  # comment ${n}\n        return "text ${n}" + str(1.5)\n\\end{minted}\n`;
const DOC = `\\documentclass{article}\n\\usepackage{minted}\n\\begin{document}\nThe opening line.\n\n${[0, 1, 2, 3, 4, 5].map((n) => `${listing(n)}\n${words.repeat(20)}\n\n`).join('')}\\inputminted{c}{code/part.c}\n\nThe end.\n\\end{document}\n`;

/** A document with live pages: edits, and what came back. */
async function session(engine, { id = `p-${engine}`, main = DOC, before = main } = {}) {
  const texts = { 'main.tex': before ?? main, 'code/part.c': 'int part(void) { return 1; }\n', 'mine.py': lexer, '.latexminted_config': settings };
  for (const [f, t] of Object.entries(texts)) write(path.join(data, id, f), t);
  const full = async () => {
    const r = await (await post('/compile', id, { engine })).json();
    return { ok: r.ok, pdf: r.pdf ? fs.readFileSync(path.join(data, id, r.pdf)) : null };
  };
  if (before) check((await full()).ok, `${engine}: the document typesets`);
  texts['main.tex'] = main;
  write(path.join(data, id, 'main.tex'), main);
  const frames = [];
  let tell = () => {};
  const until = async (what, test, ms = 60_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const f = frames.find(test);
      if (f) return f;
      if (Date.now() > end) throw new Error(`${engine}: timed out waiting for ${what}`);
      await new Promise((r) => { tell = r; setTimeout(r, 100); });
    }
  };
  const stop = new AbortController();
  const res = await post('/live/open', id, { engine, rev: 0, look: { pages: [1, 1] } }, stop.signal);
  (async () => {
    let b = Buffer.alloc(0);
    try {
      for await (const c of res.body) {
        b = Buffer.concat([b, c]);
        while (b.length >= 4) {
          const h = b.readUInt32BE(0);
          if (b.length < 8 + h) break;
          const n = b.readUInt32BE(4 + h);
          if (b.length < 8 + h + n) break;
          frames.push({ ...JSON.parse(b.subarray(4, 4 + h)), pdf: Buffer.from(b.subarray(8 + h, 8 + h + n)) });
          b = b.subarray(8 + h + n);
          tell();
        }
      }
    } catch { /* closed below */ }
  })();
  await until('the first pass', (f) => f.type === 'settled' || f.state === 'off');
  let rev = 0;
  const given = {};
  /** Sends a text; with `wait`, the pages up to the end of its run. */
  const edit = async (file, change, wait = true) => {
    texts[file] = change(texts[file]);
    const mine = ++rev;
    const from = frames.length;
    const now = Buffer.from(texts[file]);
    eq((await post('/live/edit', id, { rev: mine, file, ...textChange(given[file], now) })).status, 200, `${engine}: edit ${mine} is accepted`);
    given[file] = now;
    if (!wait) return [];
    await until(`edit ${mine}`, (f, i) => i >= from && f.type === 'settled' && f.rev === mine);
    await until(`a page of edit ${mine}`, (f, i) => i >= from && f.type === 'page'); // XeLaTeX's are made after the run
    return frames.slice(from).filter((f) => f.type === 'page');
  };
  /** The newest of `pages` is what a full typeset of the same texts shows. */
  const same = async (what, pages) => {
    check(pages.length > 0, `${engine}, ${what}: a page came`);
    const p = pages.at(-1);
    eq(p.errors, 0, `${engine}, ${what}: without an error (${p.message})`);
    for (const [f, t] of Object.entries(texts)) write(path.join(data, id, f), t);
    const { ok, pdf } = await full();
    check(ok, `${engine}, ${what}: it typesets`);
    eq(pixels(p.pdf), pixels(pdf, p.page), `${engine}, ${what}: page ${p.page} looks as in the full typeset`);
  };
  /** The reader looks at the first page, or the last. */
  const look = async (last) => {
    const n = last ? frames.findLast((f) => f.type === 'settled').pages : 1;
    await post('/live/look', id, { pages: [n, n] });
    await until(`page ${n}`, (f) => f.type === 'page' && f.page === n);
  };
  const sent = () => frames.filter((f) => f.type === 'page');
  return { edit, same, look, sent, close: () => stop.abort() };
}

try {
  for (let i = 0; i < 200; i++) { try { await fetch(`http://127.0.0.1:${port}/health`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
  const { live } = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  eq(live, { available: true }, 'live pages are there');

  for (const engine of ['pdf', 'xelatex', 'lualatex'].filter((e) => say(e === 'pdf' ? 'pdflatex' : e, ['--version']))) {
    const s = await session(engine);
    // before the first listing: the copy that is woken has not run minted yet
    await s.same('the text before the first listing', await s.edit('main.tex', (t) => t.replace('The opening line', 'The changed opening line')));
    await s.same('a listing', await s.edit('main.tex', (t) => t.replace('# comment 3', '# comment 3, longer')));
    await s.same('the same listing again', await s.edit('main.tex', (t) => t.replace('class Thing3', 'class Other3')));

    // typed faster than pages come: runs are given up in the middle of a request
    for (const c of 'Quickly') { await s.edit('main.tex', (t) => t.replace('class Other3', `class Other3${c}`), false); await new Promise((r) => setTimeout(r, 15)); }
    await s.same('fast typing', await s.edit('main.tex', (t) => t.replace('"text 3', '"text three')));

    let got = await s.edit('main.tex', (t) => t.replace(/\{python\}(\nclass Thing4)/, '{pytho}$1'));
    check(got.some((p) => /"pytho" is unknown/.test(p.message ?? '')) || got.some((p) => p.errors > 0), `${engine}: a language that does not exist is an error (${got.map((p) => p.message)})`);
    await s.same('and gone once it is there', await s.edit('main.tex', (t) => t.replace(/\{pytho\}/, '{python}')));

    got = await s.edit('main.tex', (t) => t.replace(/\{python\}(\nclass Thing4)/, '{mine.py}$1'));
    check(got.some((p) => p.errors > 0), `${engine}: a lexer of the project's own is refused`);
    await s.edit('main.tex', (t) => t.replace('{mine.py}', '{python}'));
    check(!fs.existsSync(left), `${engine}: and did not run`);

    // a listed file, not saved yet: it has no place in the document, so the page someone looks at is sent
    await s.look(true);
    await s.same('a listed file', await s.edit('code/part.c', (t) => t.replace('return 1', 'return 1234')));
    await s.same('a listed file again', await s.edit('code/part.c', (t) => t.replace('int part', 'long part')));

    if (engine === 'pdf') {
      // a listing that takes seconds, taken back at once: nobody waits for the colours of what is no more
      await s.look(false);
      const long = `${listing(9).split('\n').slice(1, -2).join('\n')}\n`.repeat(12_000);
      await s.edit('main.tex', (t) => t.replace('class Thing5', `${long}class Thing5`), false);
      await new Promise((r) => setTimeout(r, 600));
      const at = Date.now();
      const pages = await s.edit('main.tex', (t) => t.replace(long, '').replace('# comment 0', '# comment nought'));
      check(Date.now() - at < 6000, `${engine}: the page comes without waiting for a listing that was taken back (${Date.now() - at} ms)`);
      await s.same('after a long listing', pages);
    }

    check(servers() > 0, `${engine}: the program is loaded`);
    s.close();
    for (let i = 0; i < 100 && servers(); i++) await new Promise((r) => setTimeout(r, 100));
    eq(servers(), 0, `${engine}: and ends with the session`);
  }
  // ---- no listing was ever coloured: a new paper, and one whose last typeset had no minted ----
  let s = await session('pdf', { id: 'new', before: null });
  await s.same('a paper that was never typeset', s.sent());
  s.close();
  s = await session('pdf', { id: 'gains', before: DOC.replace('\\usepackage{minted}\n', '').replace(/\\begin\{minted\}[^]*?\\end\{minted\}|\\inputminted.*/g, 'No code yet.') });
  await s.same('a paper that gains its first listings', s.sent());
  s.close();
  s = await session('pdf', { id: 'late', before: null });
  await s.edit('main.tex', (t) => t.replace('# comment 5', '# comment 5, longer'));
  await s.same('an edit after listings nobody touched', s.sent().filter((p) => p.page === 1));
  s.close();

  console.log('compiler live minted: ALL PASSED');
} finally {
  compiler.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
