/**
 * Live pages (apps/compiler/live.js, live.c) against real engines: after an
 * edit the compiler streams the changed page alone, and it is the page an
 * ordinary pass over the edited text makes. Skipped without TeX Live, a C
 * compiler for live.c, or pdftotext; LuaLaTeX and XeLaTeX each run where they
 * are installed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';
import { textChange } from '../src/live-change.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerDir = path.resolve(here, '../../compiler');
const has = (cmd) => spawnSync('sh', ['-c', `command -v ${cmd}`]).status === 0;
const lacks = ['pdflatex', 'latexmk', 'gcc', 'pdftotext'].filter((c) => !has(c));
if (process.platform !== 'linux' || lacks.length) {
  console.log(`skipped: needs Linux and ${lacks.join(', ') || 'nothing else'}`);
  process.exit(0);
}

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-live-test-')));
const dataDir = path.join(tmp, 'data');
const lib = path.join(tmp, 'live.so');
const built = spawnSync('gcc', ['-O2', '-Wall', '-Werror', '-Wno-format-truncation', '-shared', '-fPIC', '-o', lib, path.join(compilerDir, 'live.c'), '-ldl'], { encoding: 'utf8' });
eq(built.status, 0, 'live.c compiles without warnings');

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const port = await freePort();
const child = spawn(process.execPath, [path.join(compilerDir, 'server.js')], {
  env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, LIVE_PAGES_LIB: lib, TMPDIR: tmp, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0' }, stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((resolve, reject) => {
  child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
  child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
  setTimeout(() => reject(new Error('compiler did not start')), 30_000);
});
const post = (route, body, signal) => fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: `projects/${project}`, rootFile: 'main.tex', ...body }) });

let project = 'p', engine = 'pdflatex';
let dir = path.join(dataDir, 'projects', project);
fs.mkdirSync(path.join(dir, 'parts'), { recursive: true });
const words = 'some plain words that fill the line and go on for a while until it is long enough. ';
const chapter = (name, n) => `\\section{${name}}\n${Array.from({ length: n }, (_, i) => `Paragraph ${i} of ${name}. ${words.repeat(5)}\n\n`).join('')}`;
let texts = {
  'main.tex': `\\documentclass{article}\n\\usepackage{graphicx,hyperref}\n\\begin{document}\nThe opening line.\n\n${chapter('Alpha', 60)}\\input{parts/two}\n${chapter('Gamma', 60)}\nThe end.\n\n\\end{document}\n`,
  'parts/two.tex': chapter('Beta', 60),
};
for (const [f, t] of Object.entries(texts)) fs.writeFileSync(path.join(dir, f), t);

/** A grey square. */
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABQODxIPDRQSEBIXFRQYHjIhHhwcHj0sLiQySUBMS0dARkVQWnNiUFVtVkVGZIhlbXd7gYKBTmCNl4x9lnN+gXz/wAALCAAQABABAREA/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oACAEBAAA/AKFFFFf/2Q==', 'base64');
fs.writeFileSync(path.join(dir, 'dot.jpg'), JPEG);

const frames = [];
let waiting = [];
const until = (what, test, ms = 60_000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), ms);
  waiting.push((f) => { if (!test(f)) return false; clearTimeout(timer); resolve(f); return true; });
});
const textOf = (pdf) => spawnSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' }).stdout.replace(/\f/g, '').trimEnd();
const engines = () => Number(spawnSync('sh', ['-c', `pgrep -fc '[p]dflatex.*${tmp}/aldine-live-'`], { encoding: 'utf8' }).stdout);

/** What an ordinary pass over the current texts puts on each page. */
function ordinary() {
  const at = fs.mkdtempSync(path.join(tmp, 'plain-'));
  fs.cpSync(dir, at, { recursive: true });
  for (const [f, t] of Object.entries(texts)) fs.writeFileSync(path.join(at, f), t);
  for (const f of fs.readdirSync(path.join(at, '.aldine-out'))) if (/\.(aux|toc|out)$/.test(f)) fs.copyFileSync(path.join(at, '.aldine-out', f), path.join(at, f));
  spawnSync(engine, ['-interaction=nonstopmode', 'main.tex'], { cwd: at });
  return spawnSync('pdftotext', ['-layout', 'main.pdf', '-'], { cwd: at, encoding: 'utf8' }).stdout.split('\f').map((p) => p.trimEnd());
}

let rev = 0;
let given = {};
/** Send a text; the frames up to the end of its run. */
async function edit(file, change) {
  texts[file] = change(texts[file]);
  rev++;
  const from = frames.length;
  const done = until(`edit ${rev}`, (f) => f.type === 'settled' && f.rev === rev);
  const now = Buffer.from(texts[file]);
  const res = await post('/live/edit', { rev, file, ...textChange(given[file], now) });
  given[file] = now;
  eq(res.status, 200, `edit ${rev} is accepted`);
  await done;
  return frames.slice(from).filter((f) => f.type === 'page');
}

async function listen(res) {
  let b = Buffer.alloc(0);
  try {
    for await (const c of res.body) {
      b = Buffer.concat([b, c]);
      for (;;) {
        if (b.length < 4) break;
        const h = b.readUInt32BE(0);
        if (b.length < 8 + h) break;
        const n = b.readUInt32BE(4 + h);
        if (b.length < 8 + h + n) break;
        const f = { ...JSON.parse(b.subarray(4, 4 + h)), pdf: Buffer.from(b.subarray(8 + h, 8 + h + n)) };
        b = b.subarray(8 + h + n);
        frames.push(f);
        waiting = waiting.filter((w) => !w(f));
      }
    }
  } catch { /* closed below */ }
}

const stop = new AbortController();
try {
  const health = await (await fetch(`http://127.0.0.1:${port}/health`)).json();
  eq(health.live, { available: true }, 'the health report says live pages are there');
  const full = await (await post('/compile', { sourceDateEpoch: 1_700_000_000 })).json();
  check(full.ok, 'the document typesets');
  const before = fs.readFileSync(path.join(dir, '.aldine-out', 'main.pdf'));

  const res = await post('/live/open', { engine: 'pdf', rev: 0, look: { pages: [1, 2] } }, stop.signal);
  listen(res);
  await until('the first pass', (f) => f.type === 'settled' || f.state === 'off');
  eq(frames.filter((f) => f.type === 'page').map((f) => f.page), [1, 2], 'the visible pages are sent once');

  const same = (name, pages) => {
    const want = ordinary();
    check(pages.length > 0, `${name}: a page came`);
    for (const p of pages) eq(textOf(p.pdf), want[p.page - 1], `${name}: page ${p.page} is the ordinary one`);
  };
  const shows = (pages, w) => pages.some((p) => textOf(p.pdf).includes(w));

  let got = await edit('main.tex', (t) => t.replace('Paragraph 30 of Gamma.', 'Paragraph 30 of Gamma, Zanzibar.'));
  check(shows(got, 'Zanzibar'), 'an edit far into the document shows');
  same('far edit', got);

  got = await edit('parts/two.tex', (t) => t.replace('Paragraph 9 of Beta.', 'Paragraph 9 of Beta, \\textbf{Quixotic} \\textsc{Jackdaws}.'));
  check(shows(got, 'Quixotic'), 'new fonts and letters show');
  same('new fonts in an input file', got);

  got = await edit('main.tex', (t) => t.replace('The opening line.', 'The opening line, kept.'));
  check(shows(got, 'kept'), 'an edit before the first page shows');
  same('first page', got);

  got = await edit('main.tex', (t) => t.replace('Paragraph 5 of Alpha.', 'Paragraph 5 of Alpha \\nosuchcommand word.'));
  check(got.some((p) => p.errors === 1 && p.message === 'Undefined control sequence.'), 'an error is told with its page');
  got = await edit('main.tex', (t) => t.replace(' \\nosuchcommand word', ''));
  check(got.length > 0 && got.every((p) => p.errors === 0), 'and gone once it is fixed');

  const pages = frames.findLast((f) => f.type === 'settled').pages;
  got = await edit('main.tex', (t) => t.replace('The end.', 'The end.\n\\newpage One more page.'));
  eq(frames.findLast((f) => f.type === 'settled').pages, pages + 1, 'a page more');
  same('new last page', got);
  await edit('main.tex', (t) => t.replace('\n\\newpage One more page.', ''));
  eq(frames.findLast((f) => f.type === 'settled').pages, pages, 'and one less again, read to the end of the shorter file');

  // A brace left open: the ordinary pass ends without a PDF. Closed again, no page is missing.
  await edit('main.tex', (t) => t.replace('The opening line', 'The very opening line'));
  await edit('main.tex', (t) => t.replace('Paragraph 5 of Gamma', '\\textbf{Paragraph 5 of Gamma'));
  await edit('main.tex', (t) => t.replace('\\textbf{Paragraph 5 of Gamma', 'Paragraph 5 of Gamma'));
  eq(frames.findLast((f) => f.type === 'settled').pages, pages, 'every page is there after a brace was open for a moment');

  // The caret goes from place to place before the first key: each place starts from the copy the one before left.
  const at = (w) => Buffer.from(texts['main.tex']).indexOf(w);
  for (const w of ['Paragraph 12 of Alpha', 'Paragraph 30 of Alpha', 'Paragraph 8 of Gamma', 'Paragraph 20 of Gamma', 'Paragraph 33 of Gamma']) {
    await post('/live/look', { file: 'main.tex', at: at(w) });
    await new Promise((r) => setTimeout(r, 150));
  }
  const pressed = Date.now();
  got = await edit('main.tex', (t) => t.replace('Paragraph 33 of Gamma', 'Paragraph 33 of Gamma, Xylophon'));
  check(shows(got, 'Xylophon'), 'a key after the caret has moved about shows');
  check(Date.now() - pressed < 4000, `and waits for no copy that never comes: ${Date.now() - pressed} ms`);
  await edit('main.tex', (t) => t.replace(', Xylophon', ''));

  // A copy taken after a picture's header was read and before its page was out: the picture is on the page whole.
  await edit('main.tex', (t) => t.replace('Paragraph 25 of Gamma', '\\begin{figure}[t]\\includegraphics{dot.jpg}\\end{figure}\n\nParagraph 25 of Gamma'));
  for (const w of ['Pelikan', 'Quokka']) {
    got = await edit('main.tex', (t) => t.replace('Paragraph 25 of Gamma', `Paragraph 25 of Gamma ${w}`));
    check(got.some((p) => p.pdf.includes(JPEG)), `the page has its picture (${w})`);
  }

  // Faster than pages can come: only the newest text counts.
  for (const w of ['F', 'Fi', 'Fin', 'Fine', 'Finer']) { rev++; texts['main.tex'] = texts['main.tex'].replace(/Paragraph 40 of Alpha\S*/, `Paragraph 40 of Alpha${w}.`); await post('/live/edit', { rev, file: 'main.tex', text: texts['main.tex'] }); given['main.tex'] = Buffer.from(texts['main.tex']); }
  await until('the last of a burst', (f) => f.type === 'settled' && f.rev === rev);
  const last = frames.findLast((f) => f.type === 'page' && textOf(f.pdf).includes('Paragraph 40 of Alpha'));
  check(textOf(last.pdf).includes('AlphaFiner.'), 'a burst ends on its last text');

  eq((await post('/live/edit', { rev: rev + 1, file: 'main.tex', was: given['main.tex'].length + 1, from: 0, to: 1, put: '' })).status, 409, 'a change of a text the compiler does not have is refused');
  check(before.equals(fs.readFileSync(path.join(dir, '.aldine-out', 'main.pdf'))), 'the full typeset\'s PDF is untouched');

  check(engines() > 0, 'the engine runs in the session\'s folder');
  stop.abort();
  const folder = () => fs.readdirSync(tmp).some((f) => f.startsWith('aldine-live-'));
  for (let i = 0; i < 50 && (engines() || folder()); i++) await new Promise((r) => setTimeout(r, 100));
  eq(engines(), 0, 'closing the stream ends every process');
  check(!folder(), 'and its folder is gone');
  eq((await post('/live/edit', { rev: rev + 1, file: 'main.tex', text: 'x' })).status, 400, 'an edit of a closed session is refused');

  // One line, no line end: nothing to typeset on from, so an edit starts anew.
  const line = (t) => `\\documentclass{article}\\begin{document}${t}\\end{document}`;
  fs.writeFileSync(path.join(dir, 'line.tex'), line('one'));
  const closing = new AbortController();
  const oneLine = await post('/live/open', { rootFile: 'line.tex', engine: 'pdf', rev: 0, look: { pages: [1, 1] } }, closing.signal);
  let said = '';
  (async () => { for await (const c of oneLine.body) said += Buffer.from(c).toString('latin1'); })().catch(() => {});
  const hears = async (what, re) => { for (let i = 0; i < 300 && !re.test(said); i++) await new Promise((r) => setTimeout(r, 100)); check(re.test(said), what); };
  await hears('a document of one line settles', /"settled","rev":0/);
  await new Promise((r) => setTimeout(r, 300));
  eq((await post('/live/edit', { rootFile: 'line.tex', rev: 1, file: 'line.tex', text: line('two') })).status, 200, 'and takes an edit');
  await hears('which is typeset', /"settled","rev":1/);
  check(!said.includes('"off"'), 'and live pages stay on');
  closing.abort();

  for (const other of ['lualatex', 'xelatex']) {
    if (!has(other)) { console.log(`skipped: no ${other}`); continue; }
    engine = project = other;
    dir = path.join(dataDir, 'projects', project);
    given = {};
    rev = 0;
    frames.length = 0;
    fs.mkdirSync(dir, { recursive: true });
    texts = { 'main.tex': `\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\nThe opening line.\n\n${chapter('Alpha', 40)}\\input{two}\nThe end.\n\n\\end{document}\n`, 'two.tex': chapter('Beta', 40) };
    for (const [f, t] of Object.entries(texts)) fs.writeFileSync(path.join(dir, f), t);
    const typeset = await (await post('/compile', { engine: other })).json();
    check(typeset.ok, `${other}: the document typesets`);
    const live = new AbortController();
    listen(await post('/live/open', { engine: other, rev: 0, look: { pages: [1, 2] } }, live.signal));
    const first = await until(`${other}: the first pass`, (f) => f.type === 'settled' || f.state === 'off');
    eq(first.type, 'settled', `${other}: live pages start`);
    got = await edit('two.tex', (t) => t.replace('Paragraph 9 of Beta.', 'Paragraph 9 of Beta, \\textbf{Quixotic} \\textsc{Jackdaws} $\\sqrt{\\xi}$.'));
    check(shows(got, 'Quixotic'), `${other}: new fonts and letters show`);
    same(`${other}: new fonts`, got);
    got = await edit('main.tex', (t) => t.replace('The opening line.', 'The opening line, kept.'));
    check(shows(got, 'kept'), `${other}: an edit before the first page shows`);
    same(`${other}: first page`, got);
    got = await edit('two.tex', (t) => t.replace(' \\textbf{Quixotic}', ' \\nosuchcommand'));
    check(got.some((p) => p.errors === 1 && p.message === 'Undefined control sequence.'), `${other}: an error is told with its page`);
    live.abort();
    const left = () => spawnSync('pgrep', ['-f', `${tmp}/aldine-live-`]).status === 0;
    for (let i = 0; i < 50 && left(); i++) await new Promise((r) => setTimeout(r, 100));
    check(!left(), `${other}: closing the stream ends every process`);
  }

  // paths that count from the project's top folder (topfolder.js)
  for (const e of ['pdflatex', 'lualatex', 'xelatex'].filter(has)) {
    engine = e;
    project = `top-${e}`;
    dir = path.join(dataDir, 'projects', project);
    given = {};
    rev = 0;
    frames.length = 0;
    texts = { 'paper/main.tex': `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\includegraphics{paper/dot.jpg}\n\n\\input{paper/parts/two}\n\\end{document}\n`, 'paper/parts/two.tex': chapter('Beta', 12) };
    fs.mkdirSync(path.join(dir, 'paper', 'parts'), { recursive: true });
    for (const [f, t] of Object.entries(texts)) fs.writeFileSync(path.join(dir, f), t);
    fs.writeFileSync(path.join(dir, 'paper', 'dot.jpg'), JPEG);
    const at = { rootFile: 'paper/main.tex', engine: e === 'pdflatex' ? 'pdf' : e };
    check((await (await post('/compile', at)).json()).ok, `${e}: a paper with paths from the top typesets`);
    const live = new AbortController();
    listen(await post('/live/open', { ...at, rev: 0, look: { pages: [1, 1] } }, live.signal));
    eq((await until(`${e}: the first pass from the top`, (f) => f.type === 'settled' || f.state === 'off')).type, 'settled', `${e}: and has live pages`);
    texts['paper/parts/two.tex'] = texts['paper/parts/two.tex'].replace('Paragraph 0 of Beta.', 'Paragraph 0 of Beta, Zanzibar.');
    const done = until(`${e}: the edit`, (f) => f.type === 'settled' && f.rev === 1);
    eq((await post('/live/edit', { ...at, rev: 1, file: 'paper/parts/two.tex', text: texts['paper/parts/two.tex'] })).status, 200, `${e}: an edit in the folder is taken`);
    await done;
    check(shows(frames.filter((f) => f.type === 'page' && f.rev === 1), 'Zanzibar'), `${e}: and shows`);
    live.abort();
  }
  project = 'p';
  dir = path.join(dataDir, 'projects', project);

  // A document whose PDF is made to hurt whoever reads it ends its own live pages and nothing else.
  fs.writeFileSync(path.join(dir, 'heavy.bin'), `<< /X (${'1'.repeat(8_000_000)}) >>`);
  fs.writeFileSync(path.join(dir, 'heavy.tex'), '\\documentclass{article}\\begin{document}\\immediate\\pdfobj file{heavy.bin}x\\end{document}\n');
  const heavy = await post('/live/open', { rootFile: 'heavy.tex', engine: 'pdf', rev: 0, look: { pages: [1, 1] } });
  let slowest = 0, told = '';
  const asking = setInterval(async () => { const t = performance.now(); await fetch(`http://127.0.0.1:${port}/health`); slowest = Math.max(slowest, performance.now() - t); }, 50);
  for await (const c of heavy.body) told += Buffer.from(c).toString('latin1');
  clearInterval(asking);
  check(told.includes('"state":"off"'), 'the reader is told that live pages are off');
  check(slowest < 1500, `the service answers meanwhile (${Math.round(slowest)} ms)`);
} finally {
  stop.abort();
  child.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
