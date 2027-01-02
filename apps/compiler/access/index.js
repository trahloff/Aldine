/**
 * POST /accessible (README.md): from a typeset document to a tagged PDF.
 * This part runs in the service: it starts the recording run and the writer,
 * both confined to the project, and reads nothing they made but the writer's
 * answer.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { mendOf } = require('./notes.js');

const CHILD = path.join(__dirname, 'child.js');
/**
 * The writer's programs as V8 has compiled them, made with the image: a tenth
 * of the time of a short paper went into that. Its own process can only read
 * it, and V8 compiles again what is of another version or was changed.
 */
const COMPILED = path.join(__dirname, 'compiled');
/** Free fonts of the same widths as the 35 every PDF reader has. Ghostscript draws with them too. */
const FONTS = process.env.ACCESSIBLE_FONTS || '/usr/share/fonts/type1/urw-base35';
const TIMEOUT_MS = Number(process.env.ACCESSIBLE_TIMEOUT_MS || 300_000);
/** The writer's memory: all of it, and V8's heap, which that does not cap by itself. */
const MEM_MB = Number(process.env.ACCESSIBLE_MEM_MB || 1536);
const HEAP_MB = Number(process.env.ACCESSIBLE_HEAP_MB || 1024);
/** V8's space for what is new: it knows nothing of MEM_MB and lets garbage pile up to it when this grows. */
const YOUNG_MB = 8;
/**
 * Address space V8 sets aside for its code, 512 MB on x86-64. prlimit counts
 * all of it though next to none is used, so it goes on top of MEM_MB. The
 * writer is the same program as this one: what this one has, it has.
 */
function codeRange() {
  try {
    return [...fs.readFileSync('/proc/self/maps', 'latin1').matchAll(/^([0-9a-f]+)-([0-9a-f]+) rwxp /gm)].reduce((sum, [, from, to]) => sum + parseInt(to, 16) - parseInt(from, 16), 0);
  } catch { return 0; }
}

const MB = 1024 * 1024;
/** So much of the disk an accessible run never takes: typesets and everything people write need it. */
const KEEP_FREE = Number(process.env.ACCESSIBLE_KEEP_FREE_MB || 200) * MB;
/** The bytes an accessible run may still write where `dir` is; below 0 when it is short already. */
function room(dir) {
  const { bavail, bsize } = fs.statfsSync(dir);
  return bavail * bsize - KEEP_FREE;
}
/** What the files of a run take: its record, up to 60 kB a full page as measured, and four PDFs or what is about as large as one. */
const needed = (pages, pdfBytes) => pages * 100 * 1024 + pdfBytes * 4;
/**
 * The largest record the writer has room for, 15 % below what it was seen to
 * take in a heap of 1 GB and MEM_MB, with full pages of text and formulas: a
 * record of 106 MB (1803 pages) went in, one of 124 MB (2105) did not. The notes
 * of LuaLaTeX and XeLaTeX say the same in fewer bytes: 56 MB (1500 pages) went
 * in, 67 MB (1803) did not. All of it, typesets and comparison too, takes about
 * two minutes for 1500 pages on one processor.
 */
const mostRecord = (engine) => (engine === 'pdf' ? 90 : 47) * MB * (HEAP_MB / 1024);
/** The engine's last count of its pages, or 0. */
const pagesOf = (log) => Number([...log.matchAll(/^Output written on [^]*?\((\d+)\s+pages?[,.)\s]/gm)].at(-1)?.[1] || 0);

/** No more of the log than this is read for the characters a font dropped: a runaway run writes it without end. */
const LOST_LOG_CAP = 8 * MB;
const LOST_LINE = /^Missing character: There is no (.+?)(?: \((?:U\+|")([0-9A-Fa-f]+)\))? in font (.+?)!?$/;
/**
 * The characters a font dropped, from the engine's "Missing character" log lines,
 * as [{ char, font, times }]: the record carries none of these. pdfTeX names a
 * multibyte character by each of its bytes in turn, so consecutive lines of one
 * font are joined and read as UTF-8; other engines give the code in the line.
 * The log is read a byte to a character (latin1), and no further than LOST_LOG_CAP.
 * Control characters, U+FFFD and nullfont are left out. One entry a (character, font),
 * with how many places it stands — nothing else is taken from the log.
 */
function lostCharacters(log) {
  const kinds = new Map();
  const add = (char, font) => {
    if (!char || char === '\ufffd' || /\p{C}/u.test(char) || !/[\p{L}\p{M}\p{N}\p{P}\p{S}]/u.test(char)) return;
    const at = kinds.get(`${font}\t${char}`);
    if (at) at.times++; else kinds.set(`${font}\t${char}`, { char, font, times: 1 });
  };
  let bytes = ''; let lastFont = null;
  const flush = () => { if (bytes) for (const ch of Buffer.from(bytes, 'latin1').toString('utf8')) add(ch, lastFont); bytes = ''; };
  for (const row of (log.length > LOST_LOG_CAP ? log.slice(0, LOST_LOG_CAP) : log).split('\n')) {
    const m = LOST_LINE.exec(row.trimEnd());
    const font = m && m[3].replace(/^\[([^\]]+)\].*$/, '$1');
    if (!m || !font || font === 'nullfont') { flush(); continue; }
    if (m[2]) { flush(); add(String.fromCodePoint(parseInt(m[2], 16)), font); }        // the code stands in the line
    else if (/^[\x20-\x7e]+$/.test(m[1])) { flush(); add(m[1], font); }                // a character of ASCII, whole
    else { if (font !== lastFont) flush(); lastFont = font; bytes += m[1]; }            // one byte of a multibyte character
  }
  flush();
  return [...kinds.values()];
}

/**
 * The files TeX opened for writing more than once, by its log, whose lines end
 * at 79 characters: what the record says of their lines was true of what stood
 * there before. At most MOST_REWRITTEN.
 */
const MOST_REWRITTEN = 200;
function rewrittenFiles(log) {
  const times = new Map();
  for (const [, name] of (log.length > LOST_LOG_CAP ? log.slice(0, LOST_LOG_CAP) : log).replace(/(?<=^.{79})\r?\n/gm, '').matchAll(/^\\openout\d+ = [`'"]?([^'"\n]+?)['"]?\.?$/gm)) times.set(name, (times.get(name) || 0) + 1);
  return [...times].filter(([, n]) => n > 1).map(([name]) => name).slice(0, MOST_REWRITTEN);
}

/** How many programs of this container the kernel has ended because memory ran out; 0 where it does not tell. */
function killedForMemory() {
  for (const file of ['memory.events', 'memory/memory.oom_control']) {
    try { return Number(/^oom_kill (\d+)$/m.exec(fs.readFileSync(`/sys/fs/cgroup/${file}`, 'latin1'))?.[1] || 0); } catch { /* the other version of cgroups */ }
  }
  return 0;
}

/** A program's path, or null when it is not installed. */
function find(program) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const at = path.join(dir, program);
    try { fs.accessSync(at, fs.constants.X_OK); return at; } catch { /* the next folder */ }
  }
  return null;
}

/** The recording pdfTeX, or null. It lies beside TeX Live's own, by whose place it finds the TeX tree. */
function recorder() {
  const stock = find('pdftex');
  if (!stock) return null;
  const at = path.join(path.dirname(fs.realpathSync(stock)), 'aldine-pdftex');
  return fs.existsSync(at) ? at : null;
}

/** File name -> where TeX Live has it, or null. */
const found = new Map();
function inTeX(file) {
  if (!found.has(file)) found.set(file, spawnSync('kpsewhich', [file], { encoding: 'utf8', timeout: 10_000 }).stdout?.trim() || null);
  return found.get(file);
}
/** What glyph names mean. */
const GLYPHS = 'glyphtounicode.tex';
/** The font a web page shows its formulas in, of which it gets the characters it has. */
const MATH_FONT = 'texgyretermes-math.otf';
/** The page is given up this long before the request would be. */
const LEFT_FOR_ANSWER_MS = 5000;

/** What /health reports: for which engines this compiler can do it. */
function info() {
  const rest = !!find('gs') && !!find('prlimit');
  const lua = rest && !!find('lualatex') && fs.existsSync(path.join(__dirname, 'lua', 'index.js'));
  return { pdf: rest && !!recorder(), lualatex: lua, xelatex: lua };
}

const no = (reason, error, more = {}) => ({ ok: false, reason, error, pdf: null, web: null, ...more });
/** An error of BibTeX or Biber, or latexmk's word for one: the document was typeset without it. */
const OF_THE_SOURCES = /^(BibTeX|Biber): |^Typesetting failed: (bibtex|biber)\b/i;
/** What to do about an error of BibTeX, in its own words when there are none for it here. */
function mendSources(message) {
  const [, kind, file] = /couldn't open (style|database) file (\S+?)\.?$/.exec(message) || [];
  if (kind) return `BibTeX could not find ${file}. Add it to the project${kind === 'style' ? ' or choose another \\bibliographystyle' : ''}`;
  if (/found no \\bibdata|Bibtex errors/i.test(message)) return 'BibTeX found no \\bibliography with a .bib file in the source, or an error in one. The log says which';
  return message.replace(/^Typesetting failed: /, '');
}
/** The names LaTeX's last run did not find, by its log: of sources ("Citation") or of labels ("Reference"). What \nocite asks for has no page, and nobody sees that it is missing. */
const lostNames = (log, what) => [...new Set([...log.replace(/\r?\n/g, '').matchAll(new RegExp(`Warning: ${what} [\`']([^\`']+)' on page`, 'g'))].map((m) => m[1].slice(0, 60)))];
const someOf = (names) => (names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names).join(', ').replace(/, ([^,]*)$/, ' and $1');
/** What the author is told when citations or references have nothing to lead to; `error`: that of BibTeX or Biber, if there was one. An error that nobody sees is none. */
function lostNotes(error, log) {
  const [sources, labels] = [lostNames(log, 'Citation'), lostNames(log, 'Reference')];
  const notes = [];
  if (sources.length) {
    const said = `${sources.length === 1 ? 'One source that is cited is' : `${sources.length} sources that are cited are`} not in the list, so the page shows a question mark for ${sources.length === 1 ? 'it' : 'them'}`;
    const { message, file = null, line = null } = error || {};
    notes.push(error ? { kind: 'sources', text: `${said}. ${mendSources(message)}`, file, line, page: null } : { kind: 'sources', text: `${said}: ${someOf(sources)}`, mend: 'Correct the names in \\cite, or add the sources to the .bib file', file: null, line: null, page: null });
  }
  if (labels.length) notes.push({ kind: 'references', text: `${labels.length === 1 ? 'A reference leads' : `${labels.length} references lead`} to nothing, so the page shows question marks for ${labels.length === 1 ? 'it' : 'them'}: ${someOf(labels)}`, mend: 'Correct the name in \\ref, or put a \\label with that name where it should lead', file: null, line: null, page: null });
  return notes;
}
/** What the author is told when TeX went on after errors. */
function errorsNote(errors) {
  const [{ file = null, line = null }] = errors;
  return { kind: 'errors', text: `The document has ${countOf(errors)}. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. ${firstOf(errors)}`, file, line, page: null };
}
/** What the typeset itself leaves to do, as notes of the report. */
function notesOfTypeset(errors, log) {
  const [ofSources, others] = [true, false].map((is) => errors.filter((e) => OF_THE_SOURCES.test(e.message) === is));
  return [...(others.length ? [errorsNote(others)] : []), ...lostNotes(ofSources[0], log)].map((note) => ({ mend: mendOf(note), open: true, ...note }));
}
const countOf = (errors) => (errors.length === 1 ? 'an error' : `${errors.length} errors`);
const firstOf = ([{ message, file, line }]) => {
  const place = [file, line && `line ${line}`].filter(Boolean).join(', ');
  return `First error: ${String(message).slice(0, 300)}${place && ` (${place})`}`;
};
const TOO_LONG = 'Making the accessible PDF took too long.';
const TOO_LARGE = 'The document is too large for an accessible PDF.';
const DISK = 'The server is short of disk space.';
const MEMORY = 'The server ran out of memory.';

/**
 * `typeset(timeoutMs)`: the ordinary typeset, /compile's answer; `run(command,
 * args, { cwd, env, write, timeoutMs })`: a program confined to the project,
 * as the typeset's are: { code, out, timedOut }; `stopped()`: whether /stop
 * came; `web`: whether a web page is wanted too.
 */
async function accessible(request) {
  let answer = null;
  try { answer = await watched(request); } finally { discard(request, answer); }
  return answer;
}

/** Settings of packages that hold in every run of an accessible PDF; nothing is written into the author's folder for them. */
const SETTINGS = path.join(__dirname, 'settings');
/** `env` with those before all other files; `runIn` and `home`: the folders TeX runs in and of the main file, both in the project. */
const settingsFirst = (env, runIn, home) => ({ ...env, TEXINPUTS: `${SETTINGS}:${env.TEXINPUTS || ''}`, ALDINE_MAIN_FOLDER: `./${path.relative(runIn, home) || '.'}` });

/** The PDF and the web page are made here. */
function madeOf({ absDir, rootFile }) {
  const outAbs = path.join(absDir, path.dirname(rootFile), '.aldine-out');
  const base = path.basename(rootFile).replace(/\.tex$/i, '');
  return { outAbs, base, out: path.join(outAbs, `${base}.accessible.pdf`), page: path.join(outAbs, `${base}.accessible.html`) };
}

/**
 * Removes what `answer` does not name, however the run ended: a PDF nobody
 * compared with the original, or one of a run before. Not through a link the
 * document made, which may lead to another project.
 */
function discard(request, answer) {
  const { outAbs, out, page } = madeOf(request);
  try {
    if (!fs.realpathSync(outAbs).startsWith(fs.realpathSync(request.absDir) + path.sep)) return;
  } catch { return; }
  for (const [file, isNamed] of [[out, answer?.pdf], [page, answer?.web]]) if (!isNamed) fs.rmSync(file, { recursive: true, force: true });
}

/** make(), and whether memory or the disk ran out meanwhile. */
async function watched(request) {
  if (room(request.absDir) <= 0) return no('disk', DISK);
  const before = killedForMemory();
  let killed = false;
  const run = async (...command) => { const done = await request.run(...command); killed ||= done.killed; return done; };
  const seen = { pages: 0 };
  const answer = await make({ ...request, run, seen });
  // a file that could not grow, or a program the kernel ended, looks like any other failure: of the document, or of ours
  if (!['typeset', 'marks', 'failed', 'limit'].includes(answer.reason)) return answer;
  if (killed || killedForMemory() > before) return no('memory', MEMORY, seen.pages ? { pages: seen.pages } : {});
  return room(request.absDir) < MB ? no('disk', DISK) : answer;
}

async function make({ absDir, rootFile, engine, web = false, typeset, run, stopped, seen }) {
  const deadline = Date.now() + TIMEOUT_MS;
  const left = () => deadline - Date.now();
  if (!info()[engine]) return no('unavailable', 'This compiler cannot make accessible PDFs.');

  const typesetDone = await typeset(left());
  if (stopped()) return no('stopped', null);
  // an error that repeats without end took no longer than it was let: the author can mend it
  if (typesetDone.timedOut && !typesetDone.isEndless) return no('limit', 'The document took too long to typeset.');
  const errors = typesetDone.ok ? [] : typesetDone.errors.filter((e) => e.type === 'error');
  // with errors too: the author has this PDF, and pages that are not its own are refused at the end
  if (!typesetDone.pdfComplete || typesetDone.isEndless) return no('typeset', 'The document gives no complete PDF. Fix its errors, then try again.', { errors });

  // where the ordinary typeset ran, so that the paths in the source count from the same folder (../topfolder.js)
  const runIn = typesetDone.fromTop ? '.' : path.dirname(rootFile);
  const cwd = path.join(absDir, runIn);
  const { outAbs, base, out, page: pageFile } = madeOf({ absDir, rootFile });
  const typesetPdf = path.join(outAbs, `${base}.pdf`);
  const original = path.join(outAbs, 'aldine-original.pdf');
  const record = path.join(outAbs, 'aldine-record.txt');
  const page = web ? pageFile : null;
  for (const f of [original, record, out, page].filter(Boolean)) fs.rmSync(f, { recursive: true, force: true });

  const pages = pagesOf(typesetDone.log);
  seen.pages = pages;
  if (needed(pages, fs.statSync(typesetPdf).size) > room(absDir)) return no('disk', DISK);

  let last = null;
  const again = async (command, args, env = {}) => { last = await run(command, args, { cwd, env, read: engine === 'pdf' ? [SETTINGS] : [SETTINGS, path.join(__dirname, 'lua')], write: [absDir], timeoutMs: left() }); return last; };
  /** Why there is no record. */
  const none = (error) => (stopped() ? no('stopped', null) : last?.timedOut ? no('limit', TOO_LONG) : no('failed', error));
  let { log = '' } = typesetDone;
  try { log = fs.readFileSync(path.join(outAbs, `${base}.log`), 'latin1'); } catch { /* what latexmk printed */ }
  // the second run writes over what the ordinary one left, and needs its auxiliary files
  fs.renameSync(typesetPdf, original);
  let files;
  if (engine === 'pdf') {
    await again(recorder(), [
      '-fmt=pdflatex', '-progname=pdflatex', `-jobname=${base}`, '-interaction=nonstopmode', `-output-directory=${path.relative(cwd, outAbs)}`,
      `\\pdfgentounicode=1 \\input{glyphtounicode}\\input{${path.relative(runIn, rootFile)}}`,
    ], { ALDINE_TAGS: record });
    if (stopped() || last.timedOut || !isFile(record) || !isFile(typesetPdf)) return none('The document could not be typeset a second time.');
    files = { original, recorded: typesetPdf, record };
  } else {
    const { markWithLua, Refused, Unmarked } = require('./lua/index.js');
    let marks;
    try { marks = await markWithLua({ base, main: path.relative(runIn, rootFile), engine, outAbs, original, known: errors, run: again }); } catch (err) {
      if (!(err instanceof Refused)) throw err;
      const why = none(err.message);
      if (why.reason !== 'failed' || !(err instanceof Unmarked)) return why;
      return no('marks', err.message, { errors: err.at ? [{ type: 'error', ...err.at }] : [] });
    }
    if (stopped() || last?.timedOut) return none(null);
    files = { original, recorded: original, record: marks };
  }

  // the writer would only find out after minutes
  const share = mostRecord(engine) / fs.statSync(files.record).size;
  if (share < 1) return no('limit', TOO_LARGE, { pages, fit: Math.max(1, Math.floor(pages * share)) });

  const first = notesOfTypeset(errors, log);
  const child = await run('prlimit', [
    `--data=${MEM_MB * 1024 * 1024 + codeRange()}`, '--', process.execPath, `--max-old-space-size=${HEAP_MB}`, `--max-semi-space-size=${YOUNG_MB}`, CHILD,
    JSON.stringify({ dir: absDir, rootFile, runIn, engine, ...files, out, fonts: FONTS, glyphs: inTeX(GLYPHS), missing: lostCharacters(log), rewritten: rewrittenFiles(log), hasOpen: first.length > 0, until: deadline - LEFT_FOR_ANSWER_MS, web: page && { out: page, font: inTeX(MATH_FONT) } }),
  ], { cwd: outAbs, env: fs.existsSync(COMPILED) ? { NODE_COMPILE_CACHE: COMPILED } : {}, read: [absDir, __dirname, process.execPath, FONTS, '/proc/self/limits', '/proc/meminfo'], write: [outAbs], timeoutMs: left() });
  if (stopped()) return no('stopped', null);
  const answer = lastAnswer(child.out);
  if (!answer && child.timedOut) return no('limit', TOO_LONG);
  // no answer: the kernel or V8 ended it at its memory limit
  if (!answer) return no('limit', TOO_LARGE, { pages });
  const { detail, faults = [], ...rest } = answer;
  if (rest.report?.notes) {
    if (first.length) { rest.report.notes.unshift(...first); rest.report.passed = false; }
  }
  for (const fault of faults) console.warn(`[compiler] accessible PDF: a rule failed and was left out: ${fault}`);
  if (detail) console.warn(`[compiler] accessible PDF: ${detail}`);
  const size = rest.reason !== 'limit' ? {} : rest.nested ? { nested: true } : { pages };
  if (!answer.ok) return { ...no(rest.reason, withErrors(rest.error, errors) || 'The accessible PDF could not be made.', size), ...(rest.report ? { report: rest.report } : {}) };
  return { ok: true, reason: null, error: null, pdf: path.relative(absDir, out), web: page && !rest.report.web?.error && isFile(page) ? path.relative(absDir, page) : null, report: rest.report, compiled: rest.compiled === true };
}

/**
 * Why the letters of the PDF and of its second typeset are not the same: a
 * class or package that is not made for the engine says so in an error, and
 * may print what it wants to say on the page.
 */
function withErrors(why, errors) {
  if (!errors.length || !/could be told apart/.test(why || '')) return why;
  return `${why} The document has ${countOf(errors)}, which may be the reason: fix ${errors.length === 1 ? 'it' : 'them'}, then try again. ${firstOf(errors)}`;
}

/** The last whole line of JSON the writer printed, or null. */
function lastAnswer(printed) {
  for (const line of printed.split('\n').reverse()) {
    if (!line.startsWith('{')) continue;
    try { return JSON.parse(line); } catch { /* cut off: the one before counts */ }
  }
  return null;
}

const isFile = (f) => !!fs.lstatSync(f, { throwIfNoEntry: false })?.isFile();

module.exports = { accessible, info, find, room, lastAnswer, lostCharacters, lostNotes, notesOfTypeset, rewrittenFiles, settingsFirst, withErrors, SETTINGS };
