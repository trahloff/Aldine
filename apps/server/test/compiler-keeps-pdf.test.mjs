/**
 * A run that leaves no PDF does not cost the last one: TeX deletes or cuts it
 * short, and the compiler puts it back, with its date and SyncTeX file. The
 * answer says of which kind of run the PDF on disk is (pdfShown), also after a
 * restart of either service, since it is kept beside the file.
 *
 * The real compiler script, with a latexmk on PATH that ends each run the way
 * the test asks for.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const compilerJs = path.resolve(here, '../../compiler/server.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-compiler-keeps-')));
const dataDir = path.join(tmp, 'data');
const bin = path.join(tmp, 'bin');
const how = path.join(tmp, 'how');
fs.mkdirSync(bin);
const fatal = "printf './main.tex:3: Undefined control sequence.\\nl.3 \\\\\\\\x\\n./main.tex:3:  ==> Fatal error occurred, no output PDF file produced!\\n' > \"$log\"; exit 12";
fs.writeFileSync(path.join(bin, 'latexmk'), `#!/bin/sh
out=.aldine-out; log=$out/main.log; pdf=$out/main.pdf; syn=$out/main.synctex.gz
mkdir -p "$out"
set -- $(cat "$ALDINE_TEST_HOW")
write() { printf '%%PDF-1.5\\n%s\\n%%%%EOF\\n' "$1" > "$pdf"; echo "$1" > "$syn"; echo 'Output written on x.pdf (1 page, 9 bytes).' > "$log"; }
case "$1" in
  good) write "$2";;
  errors) write "$2"; printf './main.tex:3: Undefined control sequence.\\nl.3 \\\\\\\\x\\n' >> "$log"; exit 12;;
  deletes) rm -f "$pdf"; echo torn > "$syn"; ${fatal};;
  cuts) printf '%%PDF-1.5\\nhalf' > "$pdf"; ${fatal};;
  leaves) echo torn > "$syn"; ${fatal};;
  # XeTeX closes its .xdv when it breaks off, and latexmk makes a PDF of it
  ends) write "$2"; printf './main.tex:3: Emergency stop.\\n<*> main.tex\\n' >> "$log"; exit 12;;
  hundred) write "$2"; printf './main.tex:3: Undefined control sequence.\\n(That makes 100 errors; please try again.)\\n' >> "$log"; exit 12;;
  waits) exec sleep 20;;
  repeats) echo "pdflatex: Command for 'pdflatex' gave an error in previous invocation of latexmk."; exit 12;;
  # done but for its own end: the PDF is there and latexmk's notes say so
  noted) write "$2"; echo "$2" > $out/main.fdb_latexmk; exec sleep 20;;
  # as latexmk does: nothing to do where the notes say that the text is typeset
  needed) [ -e $out/main.fdb_latexmk ] || { write "$2"; echo "$2" > $out/main.fdb_latexmk; };;
  hangs) printf '%%PDF-1.5\\nhalf' > "$pdf"; exec sleep 20;;
esac
`, { mode: 0o755 });

const dir = path.join(dataDir, 'projects', 'a');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'main.tex'), '\\documentclass{article}\\begin{document}x\\end{document}\n');
const out = path.join(dir, '.aldine-out');
const pdf = path.join(out, 'main.pdf');
const shows = () => { try { return fs.readFileSync(pdf, 'utf8').split('\n')[1]; } catch { return null; } };

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
let port, child;
const start = async (env = {}) => {
  port = await freePort();
  child = spawn(process.execPath, [compilerJs], {
    env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, PORT: String(port), DATA_DIR: dataDir, ALDINE_PREAMBLE_CACHE: '0', ALDINE_THUMBNAILS: '0', ALDINE_TEST_HOW: how, ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('listening')) resolve(); });
    child.on('exit', (code) => reject(new Error(`compiler exited early: ${code}`)));
    setTimeout(() => reject(new Error('compiler did not start')), 20_000).unref();
  });
};
const post = async (route, body) => (await fetch(`http://127.0.0.1:${port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectDir: 'projects/a', rootFile: 'main.tex', ...body }) })).json();
const run = async (what, body) => {
  fs.writeFileSync(how, what);
  // the next run must be newer than the file, whatever the file system's clock
  await new Promise((r) => setTimeout(r, 30));
  const { ok, pdf: path_, pdfFresh, pdfShown } = await post('/compile', body);
  return { ok, there: path_ !== null, fresh: pdfFresh, shown: pdfShown ?? null };
};
const until = async (is) => { while (!is()) await new Promise((r) => setTimeout(r, 20)); };
const crash = async () => {
  child.removeAllListeners('exit');
  const gone = new Promise((r) => child.once('exit', r));
  child.kill('SIGKILL');
  await gone;
};
const notes = path.join(out, 'main.fdb_latexmk');
const syn = () => fs.readFileSync(path.join(out, 'main.synctex.gz'), 'utf8').trim();
const leftovers = () => fs.readdirSync(out).filter((f) => /kept|part$/.test(f));

try {
  await start();
  eq(await run('cuts'), { ok: false, there: true, fresh: true, shown: null }, 'nothing to put back on a first run');
  eq(await run('good one'), { ok: true, there: true, fresh: true, shown: { errors: false, current: true } }, 'a good run');
  const { mtimeMs } = fs.statSync(pdf);

  eq(await run('leaves'), { ok: false, there: true, fresh: false, shown: { errors: false, current: false } }, 'TeX stopped before its first page: the PDF was not touched');
  eq([shows(), syn()], ['one', 'one'], 'and its SyncTeX file is back');

  const old = { ok: false, there: true, fresh: false, shown: { errors: false, current: false, kept: true } };
  eq(await run('deletes'), old, 'TeX deleted the PDF: the last one is back, as an old one');
  eq(shows(), 'one', 'with its pages');
  check(Math.abs(fs.statSync(pdf).mtimeMs - mtimeMs) < 1, 'and its date');
  eq(fs.readFileSync(path.join(out, 'main.synctex.gz'), 'utf8'), 'one\n', 'and its SyncTeX file');
  eq(await run('repeats'), old, 'still old when latexmk only repeats the error');
  for (const early of ['ends torso', 'hundred torso']) {
    eq(await run(early, { engine: 'xelatex' }), old, `a PDF that looks finished but ends where TeX broke off (${early})`);
    eq([shows(), syn()], ['one', 'one'], 'does not replace the good one');
  }
  eq(await run('cuts'), old, 'TeX left half a PDF');
  eq(shows(), 'one', 'the whole one is back');
  eq(await run('deletes', { haltOnError: true }), old, 'the same when the run stops at the first error');
  eq(await run('deletes', { clean: true }), old, 'and when it was typeset from scratch');
  eq(shows(), 'one', 'still the good one');

  eq(await run('errors two'), { ok: false, there: true, fresh: true, shown: { errors: true, current: true } }, 'a run with errors that went to the end is shown as such');
  eq(await run('repeats'), { ok: false, there: true, fresh: false, shown: { errors: true, current: true } }, 'the same sources again: the same pages, not old');
  {
    // stopped before TeX wrote anything, then typeset again: nothing has changed since
    fs.writeFileSync(how, 'waits');
    const waiting = post('/compile', {});
    await new Promise((r) => setTimeout(r, 700));
    await post('/stop', {});
    eq((await waiting).stopped, true, 'stopped');
    eq(JSON.parse(fs.readFileSync(path.join(out, '.main.shown'), 'utf8')).stopped, true, 'the record knows that the last run made no PDF');
    eq(await run('repeats'), { ok: false, there: true, fresh: false, shown: { errors: true, current: true } }, 'after a stop the pages of an unchanged document are still its own');
  }
  eq(await run('errors half', { haltOnError: true }), { ok: false, there: true, fresh: false, shown: { errors: true, current: false, kept: true } }, 'one that stopped at its first error is not');
  eq(shows(), 'two', 'the last one that was shown stays');
  eq(await run('good three'), { ok: true, there: true, fresh: true, shown: { errors: false, current: true } }, 'repaired');

  fs.writeFileSync(how, 'hangs');
  const hung = post('/compile', {});
  while (shows() !== 'half') await new Promise((r) => setTimeout(r, 30));
  await post('/stop', {});
  eq((await hung).pdfShown, { errors: false, current: true, kept: true }, 'a stopped run');
  eq(shows(), 'three', 'leaves the last PDF');

  // the service dies in the middle of a run
  // (a file TeX has just written: its date is finer than that of one that was put back)
  await run('good three');
  fs.writeFileSync(how, 'hangs');
  const lost = post('/compile', {}).catch(() => {});
  while (shows() !== 'half') await new Promise((r) => setTimeout(r, 30));
  await crash();
  await lost;
  await start();
  const after = await run('deletes');
  eq([after.there, shows(), syn()], [true, 'three', 'three'], 'after a crash the next run finds it again');
  eq(after.shown, { errors: false, current: false, kept: true }, 'and still knows of which run it is');
  eq(leftovers(), [], 'no copy stays behind');

  // Ended after latexmk noted the new text as typeset: with the old PDF back, the notes would
  // make every later run an empty one that is said to have gone well.
  const again = { ok: true, there: true, fresh: true, shown: { errors: false, current: true } };
  for (const end of ['stopped', 'out of time']) {
    if (end === 'out of time') { await crash(); await start({ COMPILE_TIMEOUT_MS: '1500' }); }
    fs.rmSync(notes, { force: true });
    await run('needed old');
    fs.writeFileSync(how, 'noted new');
    fs.rmSync(notes);
    const ending = post('/compile', {});
    await until(() => fs.existsSync(notes));
    if (end === 'stopped') await post('/stop', {});
    const ended = await ending;
    eq([!!ended.stopped, ended.timedOut, ended.pdfFresh, shows()], [end === 'stopped', end !== 'stopped', false, 'old'], `${end} with the notes written: the old PDF is back`);
    eq(fs.existsSync(notes), false, 'without the notes');
    eq([await run('needed new'), shows()], [again, 'new'], 'so the next run typesets the new text');
  }
  {
    // the service died between the two: the PDF cut short, the notes in place
    await crash();
    await start();
    fs.rmSync(notes, { force: true });
    await run('needed old');
    fs.writeFileSync(how, 'noted new');
    fs.rmSync(notes);
    const dying = post('/compile', {}).catch(() => {});
    await until(() => fs.existsSync(notes));
    await crash();
    await dying;
    fs.writeFileSync(pdf, '%PDF-1.5\nhalf');
    await start();
    eq([await run('needed new'), shows()], [again, 'new'], 'the same after a crash');
  }

  // a PDF of a service that kept no record
  for (const [what, kept] of [['deletes', { kept: true }], ['leaves', {}]]) {
    await run('good five');
    fs.rmSync(path.join(out, '.main.shown'));
    eq((await run(what)).shown, { errors: null, current: false, ...kept }, `no record (${what}): an earlier run, and nobody knows whether it had errors`);
    eq((await run(what)).shown.errors, null, 'nor after the next run');
  }

  // the document can make a folder where the copy goes
  for (const body of [{}, { clean: true }]) {
    fs.mkdirSync(path.join(out, '.main.pdf.kept', 'x'), { recursive: true });
    fs.mkdirSync(path.join(out, '.main.synctex.gz.kept'), { recursive: true });
    eq((await run('good four', body)).ok, true, 'a folder of that name does not stop a typeset');
    eq((await run('deletes')).there, true, 'nor the keeping');
  }
  console.log('compiler keeps the PDF: ALL PASSED');
} finally {
  child.removeAllListeners('exit');
  child.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
}
