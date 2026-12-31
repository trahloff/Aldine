/**
 * POST /accessible on the real compiler script, with engines on PATH that
 * hand out the made-up papers of fixtures/accessible: the writer runs in its
 * own process, the pages are compared with Ghostscript, and a PDF that looks
 * different is not given out. Without Ghostscript or prlimit (macOS) only
 * the refusal is checked.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq, throws } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerDir = path.resolve(here, '../../compiler');
const require = createRequire(import.meta.url);
const { differ, compare, compareApart, TooLarge } = require(path.join(compilerDir, 'access/compare.js'));
const { Pdf } = require(path.join(compilerDir, 'access/pdf.js'));

// ---- the comparison itself ----
const page = (ink, width = 20, height = 10) => {
  const pixels = Buffer.alloc(width * height * 3, 255);
  for (const [x, y, color = 0] of ink) pixels.fill(color, (y * width + x) * 3, (y * width + x) * 3 + 3);
  return { width, height, pixels };
};
check(!differ(page([[5, 5]]), page([[5, 5]]), []), 'the same page');
check(!differ(page([[5, 5]]), page([[6, 5]]), []), 'a pixel beside its place');
check(differ(page([[5, 5]]), page([[7, 5]]), []), 'a pixel moved further');
check(differ(page([[5, 5]]), page([]), []) && differ(page([]), page([[5, 5]]), []), 'a pixel gone, a pixel added');
check(differ(page([[5, 5]]), page([[5, 5, 90]]), []), 'another colour');
check(differ(page([]), page([], 21), []), 'another size');
check(!differ(page([[5, 5]]), page([[9, 5]]), [[4, 4, 10, 7]]), "a stand-in font's figure may look different");
check(differ(page([[5, 5], [15, 5]]), page([[9, 5]]), [[4, 4, 10, 7]]), 'but nothing beside it');

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-accessible-')));
const dataDir = path.join(tmp, 'data');
const papers = path.join(here, 'fixtures/accessible');
const bin = path.join(tmp, 'bin');
fs.mkdirSync(bin);
const script = (name, text) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
// which paper an engine hands out is written in the project
script('latexmk', `case "$*" in *--version*) echo 'Latexmk, John Collins'; exit 0;; esac
[ -f broken ] && { echo './main.tex:3: Undefined control sequence.' > .aldine-out/main.log; echo 'l.3 \\nothing' >> .aldine-out/main.log; exit 12; }
[ -f endless ] && { printf '%s\\n' './main.tex:3: Undefined control sequence.' 'l.3 \\nothing' '' > .aldine-out/main.log; exec yes './main.tex:3: Undefined control sequence.'; }
[ -f book ] && echo 'Output written on .aldine-out/main.pdf (1002 pages, 5 bytes).' > .aldine-out/main.log
[ -f long ] && sleep 3
[ -f errors ] && [ -f .aldine-out/main.pdf ] && case " $* " in *' -g '*) ;; *) exit 12;; esac
cp first.pdf .aldine-out/main.pdf
[ -f errors ] && { printf '%s\\n' './main.tex:3: Undefined control sequence.' 'l.3 \\nothing' './main.tex:9: Extra }, or forgotten $.' 'l.9 }' > .aldine-out/main.log; exit 12; }
[ -f sources ] && { echo '\\openout1 = main.aux' > .aldine-out/main.log; [ -f listed ] || for k in mill weir mill; do echo "LaTeX Warning: Citation '$k' on page 1 undefined on input line 4." >> .aldine-out/main.log; done; echo "I couldn't open style file mill.bst" > .aldine-out/main.blg; exit 12; }
exit 0`);
script('pdftex', 'exit 1');
const recorder = () => script('aldine-pdftex', `[ -f killed ] && kill -9 $$
[ -f slow ] && { echo "$$ $(nice)" > behind; exec sleep 60; }
cp second.pdf .aldine-out/main.pdf
[ -f silent ] || cp second.record "$ALDINE_TAGS"
[ -f book ] && head -c 100000 /dev/zero >> "$ALDINE_TAGS"
exit 0`);

function project(name, { first = 'headings', second = first, files = [] } = {}) {
  const dir = path.join(dataDir, 'accessible-work', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(papers, second, 'main.tex'), path.join(dir, 'main.tex'));
  fs.copyFileSync(path.join(papers, first, 'main.pdf'), path.join(dir, 'first.pdf'));
  fs.copyFileSync(path.join(papers, second, 'main.pdf'), path.join(dir, 'second.pdf'));
  fs.copyFileSync(path.join(papers, second, 'main.record'), path.join(dir, 'second.record'));
  for (const f of files) fs.writeFileSync(path.join(dir, f), '');
  return { projectDir: `accessible-work/${name}`, rootFile: 'main.tex', engine: 'pdf' };
}

/** A project with the PDF and the web page of a run before; whether one of them, or of a new one, is there. */
const again = (name, options) => {
  const p = project(name, options);
  fs.mkdirSync(path.join(dataDir, p.projectDir, '.aldine-out'), { recursive: true });
  for (const type of ['pdf', 'html']) fs.writeFileSync(path.join(dataDir, p.projectDir, `.aldine-out/main.accessible.${type}`), 'old');
  return p;
};
const isThere = (p) => ['pdf', 'html'].some((type) => fs.existsSync(path.join(dataDir, p.projectDir, `.aldine-out/main.accessible.${type}`)));

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
/** A compiler of its own: { port, post(route, body), stop() }. */
async function compiler(env = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(compilerDir, 'server.js')], {
    // the compiler says which programs a document may read by their folders on PATH
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new Error('compiler did not start')), 60_000);
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) { clearTimeout(late); resolve(); } });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
  });
  const post = async (route, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, body: JSON.parse(text) };
  };
  return { port, post, stop: () => child.kill() };
}
const { port, post, stop } = await compiler();

try {
  eq((await post('/accessible', project('none'))).body.reason, 'unavailable', 'a compiler without the recording engine says so');
  eq((await post('/accessible', { ...project('odd'), engine: 'troff' })).status, 400, 'an engine nobody knows');

  const tools = ['gs', 'prlimit'].filter((t) => spawnSync(t, ['--version']).status !== 0);
  if (tools.length) console.log(`compiler-accessible: ${tools.join(' and ')} not installed, the rest is skipped`);
  else {
    recorder();
    eq((await (await fetch(`http://127.0.0.1:${port}/health`)).json()).accessible.pdf, true, '/health says that it can');

    const good = project('good');
    const { body } = await post('/accessible', good);
    eq([body.ok, body.reason, body.error, body.pdf], [true, null, null, '.aldine-out/main.accessible.pdf'], 'a tagged PDF');
    eq(body.report.pages, { total: 2, equal: 2, standIn: [], different: [] }, 'whose pages all look the same');
    eq(body.report.passed, true, 'with nothing left to do');
    eq([body.report.title.text, body.report.engine], ['Mills of the lower river', 'pdf'], 'and its report');
    check(new Pdf(fs.readFileSync(path.join(dataDir, good.projectDir, body.pdf))).root().has('StructTreeRoot'), 'the file is there, with its tags');

    const figures = await post('/accessible', project('figures', { first: 'figures' }));
    eq([figures.body.ok, figures.body.report.passed, figures.body.report.figures.length], [true, false, 4], 'figures without a description are open, the PDF is given out');
    if (fs.existsSync('/usr/share/fonts/type1/urw-base35/NimbusSans-Regular.t1')) {
      eq(figures.body.report.fonts, [{ name: 'Helvetica', standIn: 'NimbusSans-Regular', pages: [1, 2], graphic: 'plot.pdf' }], "a free font stands in for a figure's missing one, and is named");
      eq(figures.body.report.pages.different, [], 'and the page may be given out');
    }

    // ---- the web page beside it ----
    eq([body.web, 'web' in body.report], [null, false], 'no page when nobody asks');
    const paged = project('paged', { first: 'figures' });
    const both = (await post('/accessible', { ...paged, web: true })).body;
    eq([both.ok, both.pdf, both.web], [true, '.aldine-out/main.accessible.pdf', '.aldine-out/main.accessible.html'], 'the PDF and the page');
    const html = fs.readFileSync(path.join(dataDir, paged.projectDir, both.web), 'utf8');
    eq([both.report.web.error, both.report.web.bytes, both.report.web.pictures.missing], [null, Buffer.byteLength(html), 0], 'and what it holds');
    check(html.startsWith('<!DOCTYPE html>') && /<img [^>]*src="data:image\/(svg\+xml|png|jpeg)[;,]/.test(html), 'the pictures are inside');
    eq((await post('/accessible', { ...project('refused', { first: 'headings', second: 'german' }), web: true })).body.web, null, 'no page when the PDF is refused');
    const noFonts = await post('/accessible', { ...project('away'), fontsOf: '../..' });
    eq([noFonts.status, 'pdf' in noFonts.body], [400, false], 'a font cache from outside the data folder is refused');

    // the second run gave another paper
    const other = again('other', { first: 'headings', second: 'german' });
    const changed = (await post('/accessible', other)).body;
    eq([changed.ok, changed.reason, changed.pdf], [false, 'changed', null], 'pages that look different are refused');
    eq(changed.report.pages.different, [1, 2], 'and named');
    check(!isThere(other), 'the file is gone');

    const faulty = again('broken', { files: ['broken'] });
    const broken = (await post('/accessible', faulty)).body;
    eq([broken.ok, broken.reason, broken.errors.map((e) => [e.file, e.line])], [false, 'typeset', [['main.tex', 3]]], 'a document whose errors left no whole PDF is not tagged');
    const endless = (await post('/accessible', project('endless', { files: ['endless'] }))).body;
    eq([endless.ok, endless.reason, endless.errors[0].line], [false, 'typeset', 3], 'nor is one that repeats an error without end, and the error is named');
    const inSpite = (await post('/accessible', project('errors', { files: ['errors'] }))).body;
    eq([inSpite.ok, inSpite.report?.passed, inSpite.report?.notes.map((n) => [n.kind, n.text, n.file, n.line])], [true, false, [['errors', 'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence. — \\nothing (main.tex, line 3)', 'main.tex', 3]]], 'one that TeX went through in spite of them is, and the author is told');
    eq((await post('/accessible', { projectDir: 'accessible-work/errors', rootFile: 'main.tex', engine: 'pdf' })).body.ok, true, 'and again, though latexmk would only repeat that it failed');
    const silent = again('silent', { files: ['silent'] });
    eq((await post('/accessible', silent)).body.reason, 'failed', 'a run without a record');
    check(!isThere(faulty) && !isThere(silent), 'and the PDF of a run before is gone');

    const victim = again('victim');
    const linked = project('linked');
    fs.symlinkSync(path.join(dataDir, victim.projectDir, '.aldine-out'), path.join(dataDir, linked.projectDir, '.aldine-out'));
    check(!(await post('/accessible', linked)).body.ok && isThere(victim), 'nothing is removed through a link to another project');

    const killed = async (name, ...more) => { const { body } = await post('/accessible', project(name, { files: ['killed', ...more] })); return [body.reason, body.pages]; };
    eq([await killed('killed'), await killed('killed-book', 'book')], [['memory', undefined], ['memory', 1002]], 'a run the kernel ends, with the pages where TeX counted them');
    const sources = (await post('/accessible', project('sources', { files: ['sources'] }))).body;
    eq([sources.ok, sources.report?.passed, sources.report?.notes.map((n) => [n.kind, n.text])], [true, false, [['sources', '2 sources that are cited are not in the list, so the page shows a question mark for them. BibTeX could not find mill.bst. Add it to the project or choose another \\bibliographystyle']]], 'an error of BibTeX alone is a note');
    eq((await post('/accessible', project('listed', { files: ['sources', 'listed'] }))).body.report?.notes, [], 'and none when every citation has its entry all the same');

    const slow = project('slow', { files: ['slow'] });
    const answer = post('/accessible', slow);
    for (let i = 0; i < 200 && !fs.existsSync(path.join(dataDir, slow.projectDir, '.aldine-out/aldine-original.pdf')); i++) await new Promise((r) => setTimeout(r, 50));
    eq((await post('/stop', { projectDir: slow.projectDir })).body.stopped, 1, '/stop finds it');
    eq((await answer).body.reason, 'stopped', 'and ends the second run');

    // ended while Ghostscript draws the pages: nobody knows how the PDF looks
    if (process.platform === 'linux') {
      const gs = spawnSync('sh', ['-c', 'command -v gs'], { encoding: 'utf8' }).stdout.trim();
      script('gs', `[ -f ../drawing ] && { echo $$ >> drawers; exec sleep 60; }\nexec ${gs} "$@"`);
      const stat = (pid) => { try { return /\) (\S) (\d+)/.exec(fs.readFileSync(`/proc/${pid}/stat`, 'latin1')); } catch { return null; } };
      const writerOf = (pid) => { const above = stat(pid)[2]; return fs.readFileSync(`/proc/${above}/cmdline`, 'latin1').includes('server.js') ? Number(pid) : writerOf(above); };
      const hasty = await compiler({ ACCESSIBLE_TIMEOUT_MS: '3000' });
      const endings = {
        memory: { by: { post, port }, end: (p, drawer) => process.kill(writerOf(drawer), 'SIGKILL') },
        stopped: { by: { post, port }, end: (p) => post('/stop', { projectDir: p.projectDir }) },
        limit: { by: hasty, end: () => {} },
      };
      try {
        for (const [reason, { by, end }] of Object.entries(endings)) {
          const p = again(`drawing-${reason}`, { files: ['drawing'] });
          const file = path.join(dataDir, p.projectDir, '.aldine-out/drawers');
          const ended = by.post('/accessible', p);
          const drawers = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split('\n').filter(Boolean);
          for (let i = 0; i < 400 && !drawers().length; i++) await new Promise((r) => setTimeout(r, 50));
          check(drawers().length && isThere(p), `${reason}: the pages are being compared`);
          const beside = by.post('/compile', { projectDir: project(`beside-${reason}`, { files: ['long'] }).projectDir });
          await new Promise((r) => setTimeout(r, 300));
          await end(p, drawers()[0]);
          const { body } = await ended;
          eq([body.reason, body.pdf, body.web], [reason, null, null], `${reason}: how it ends`);
          check(!isThere(p), `${reason}: the PDF nobody compared is gone`);
          const isAlive = (pid) => { const now = stat(pid); return !!now && now[1] !== 'Z'; };
          for (let i = 0; i < 40 && drawers().some(isAlive); i++) await new Promise((r) => setTimeout(r, 50));
          check(!drawers().some(isAlive), `${reason}: and so are the programs it had started`);
          eq((await beside).body.ok, true, `${reason}: a typeset at the same time goes on`);
        }
      } finally { hasty.stop(); }
      fs.rmSync(path.join(bin, 'gs'));
    }

    // ---- beside the typesets, and behind them ----
    const small = await compiler({ MAX_CONCURRENT_COMPILES: '1' });
    try {
      const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
      const until = async (what, ok) => { for (let i = 0; i < 200; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 50)); } check(false, what); };
      const long = project('beside', { files: ['slow'] });
      const notes = path.join(dataDir, long.projectDir, 'behind');
      const caller = new AbortController();
      const asked = fetch(`http://127.0.0.1:${small.port}/accessible`, { method: 'POST', body: JSON.stringify(long), signal: caller.signal }).catch(() => null);
      await until('the second run starts', () => fs.existsSync(notes) && fs.readFileSync(notes, 'utf8').endsWith('\n'));
      const [pid, nice] = fs.readFileSync(notes, 'utf8').trim().split(' ').map(Number);
      // a confined program cannot read /proc
      const oom = Number(fs.readFileSync(`/proc/${pid}/oom_score_adj`, 'latin1'));
      check(nice >= 10 && oom === 1000, `it gives way for the processor and for memory (nice ${nice}, oom_score_adj ${oom})`);
      const ordinary = path.join(dataDir, 'projects/ordinary');
      fs.cpSync(path.join(dataDir, project('ordinary').projectDir), ordinary, { recursive: true });
      const t = Date.now();
      eq((await small.post('/compile', { projectDir: 'projects/ordinary' })).body.ok, true, 'a typeset beside it, where only one may run at a time');
      check(Date.now() - t < 20_000 && alive(pid), 'did not wait for it, nor end it');
      caller.abort();
      await asked;
      await until('a run nobody waits for any more ends', () => !alive(pid));
      eq((await small.post('/accessible', project('after'))).body.ok, true, 'and its place is free again');
    } finally { small.stop(); }

    // ---- a paper there is no room for in the writer's memory ----
    const little = await compiler({ ACCESSIBLE_HEAP_MB: '1' });
    try {
      const { ok, reason, pages, fit } = (await little.post('/accessible', project('book', { files: ['book'] }))).body;
      check(!ok && reason === 'limit' && pages === 1002 && fit > 0 && fit < 1002, `is refused before the writer starts, with how much would fit (${JSON.stringify({ reason, pages, fit })})`);
    } finally { little.stop(); }

    // ---- disk space ----
    const full = await compiler({ ACCESSIBLE_KEEP_FREE_MB: '1000000000' });
    try {
      const refused = (await full.post('/accessible', project('full'))).body;
      eq([refused.ok, refused.reason, refused.error], [false, 'disk', 'The server is short of disk space.'], 'no run into the space that stays free');
      check(!fs.existsSync(path.join(dataDir, 'accessible-work/full/.aldine-out')), 'not even its typeset');
    } finally { full.stop(); }

    const limits = await compiler({ ACCESSIBLE_TIMEOUT_MS: '3000', ACCESSIBLE_MEM_MB: '40', ACCESSIBLE_WAIT_MS: '300', ACCESSIBLE_ALIVE_MS: '500' });
    try {
      const large = (await limits.post('/accessible', project('large'))).body;
      eq([large.ok, large.reason, large.pdf], [false, 'limit', null], 'a writer without enough memory ends, and the compiler goes on');
      const running = limits.post('/accessible', project('long', { files: ['slow'] }));
      await new Promise((r) => setTimeout(r, 200));
      const next = (await limits.post('/accessible', project('next'))).body;
      eq([next.ok, next.reason], [false, 'busy'], 'one at a time: the next one waits only so long');
      const { text, body: long } = await running;
      eq([long.ok, long.reason], [false, 'limit'], 'a second run past the deadline');
      check(/^ {2,}\{/.test(text), 'blanks came before the answer, so that fetch does not give a long run up');
    } finally { limits.stop(); }

    // a stand-in font may change its figure, and only that
    const original = path.join(papers, 'figures/main.pdf');
    eq((await compare(original, original, [])).equal, 2, 'a PDF looks like itself');

    // ---- the comparison in a process of its own ----
    const another = path.join(papers, 'german/main.pdf');
    eq(await compareApart(original, original, []), { total: 2, equal: 2, standIn: [], different: [] }, 'says the same');
    eq((await compareApart(original, another, [])).different, (await compare(original, another, [])).different, 'also of pages that look different');
    const box = [{ box: [0, 0, 700, 900], crop: [0, 0, 612, 792] }];
    eq(await compareApart(original, another, [box, box]), await compare(original, another, [box, box]), 'and is told where stand-in fonts are');
    const program = path.join(tmp, 'other.js');
    const ends = async (js) => { fs.writeFileSync(program, js); return compareApart(original, original, [], program); };
    const same = JSON.stringify({ pages: { total: 2, equal: 2, standIn: [], different: [] } });
    const says = (text) => `process.stdout.write(${JSON.stringify(text)});`;
    eq((await ends(says(same))).equal, 2, 'setup: a whole answer counts');
    for (const [js, how] of [
      ['', 'says nothing'], [says(same.slice(0, -3)), 'is cut short'], [`${says(same)}process.exitCode = 1;`, 'fails after its answer'],
      [`${says(same)}setTimeout(() => process.kill(process.pid, 'SIGKILL'), 50);`, 'is ended by the kernel'], ['throw new Error("x")', 'breaks off'],
      [says('{}'), 'has no pages'], [says(same.replace('"equal":2', '"equal":1')), 'leaves a page out'], [says(same.replace('"different":[]', '"different":[3]').replace('"equal":2', '"equal":1')), 'names a page there is not'],
    ]) await throws(() => ends(js), 'the pages were not compared', `a comparison that ${how}`);
    eq(await ends(says('{"tooLarge":true}')).catch((err) => err instanceof TooLarge), true, 'pages too large to draw are told');

    // all of it: Ghostscript that breaks off, first for one of the two files, then for both
    for (const when of ['case "$*" in *accessible.pdf*) exit 3;; esac', 'exit 3']) {
      const real = spawnSync('sh', ['-c', 'command -v gs'], { encoding: 'utf8' }).stdout.trim();
      script('gs', `case "$*" in *ppmraw*) ;; *) exec ${real} "$@";; esac\n${when}\nexec ${real} "$@"`);
      const uncompared = project('uncompared');
      const { body: none } = await post('/accessible', uncompared);
      fs.rmSync(path.join(bin, 'gs'));
      eq([none.ok, none.reason, none.pdf, none.web], [false, 'failed', null, null], 'pages nobody compared are not given out');
      check(!fs.existsSync(path.join(dataDir, uncompared.projectDir, '.aldine-out/main.accessible.pdf')), 'and the file is gone');
    }
  }
} finally {
  stop();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('compiler-accessible: ok');
