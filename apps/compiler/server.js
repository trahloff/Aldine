#!/usr/bin/env node
/**
 * Aldine compile service — zero-dependency Node HTTP server wrapping latexmk.
 *
 * Contract:
 *   POST /compile  { projectDir, rootFile, engine?, clean?, keepOthers? }  ->
 *     { ok, pdf: <path in OUT_DIR>, log, errors: [{file,line,message,type}], durationMs, stopped? }
 *     clean: true removes the root's .aldine-out before the run (cleanOutput);
 *     with keepOthers: true only the root's own files in it
 *     pdfShown: { errors, current, kept? } says of which run the PDF on disk is (setAside);
 *     errors is null when that is not known
 *   POST /stop     { projectDir }  -> { ok: true, stopped: <typesets of that directory ended> }
 *     ends that directory's running or waiting typesets, which answer stopped: true
 *   GET  /health   -> { ok: true, texlive: { release: '2026' | 'unknown', scheme: 'full' | 'medium' | 'unknown' },
 *                        thumbnails: 'gs' | 'pdftoppm' | 'none',
 *                        sandbox: { mode, available, abi?, error? },
 *                        latexindent: { available: true, version } | { available: false, error } }
 *   GET  /catalog  -> { ok, generatedAt, classes: [{ id, cls, kind, license, sample }] }
 *   POST /format   { text, indent?, ext? } -> { ok, text } | { ok: false, reason, error }  (format.js)
 *   POST /pdf-check { projectDir, pdf, maxBytes?, maxPages?, timeoutMs?, text? } -> JSON only (pdfcheck.js)
 *   POST /pdf-check/synctex { projectDir, rootFile, pdf, sha256, points: [{ page, x, y }] } ->
 *     { ok, sources: [{ file, line } | null] }: SyncTeX for each point, only while the PDF on
 *     disk is still the one with that SHA-256
 *
 *   POST /accessible { projectDir, rootFile, engine?, sourceDateEpoch?, fixedClock?, web?, fontsOf? } -> a tagged copy
 *     of the document's PDF and a report (access/README.md); on a throwaway copy, as `ephemeral` below
 *
 * A /compile body may carry sourceDateEpoch (seconds): pdfTeX and XeTeX get it
 * as SOURCE_DATE_EPOCH, without FORCE_SOURCE_DATE, so an unchanged document
 * typesets to the same bytes while \today stays today. LuaTeX would date
 * \today by it too, so LuaLaTeX typesets are not reproducible, but
 * for a copy sent with `fixedClock: true`, which nobody reads. There
 * FORCE_SOURCE_DATE is set too: XeTeX writes the minute into its PDFs.
 *
 * `ephemeral: true` marks a typeset of a copy the caller deletes as soon as
 * it answers: no preamble format build and no thumbnail render is started,
 * as either would write into the folder while it is being removed.
 *
 * The compiler shares the projects volume (read) and an output cache volume
 * (write) with the app server, so no file transfer is needed.
 * Security: every program that touches a project runs confined to it by the
 * kernel (sandbox.js), restricted shell-escape (whitelist only), no latexmk rc file, no
 * shell between latexmk and the programs it runs (LATEXMK_ARGV), no
 * symbolic link out of the project, nonstopmode, wall-clock timeout, output
 * confined to OUT_DIR/<hash>.
 * After a successful typeset, page 1 is rendered beside the PDF in the
 * background (thumbnail.js).
 */
const http = require('http');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getCatalog } = require('./catalog.js');
const preamble = require('./preamble.js');
const record = require('./record.js');
const thumbnail = require('./thumbnail.js');
const formatter = require('./format.js');
const latexdiff = require('./latexdiff.js');
const pdfcheck = require('./pdfcheck.js');
const parcache = require('./parcache.js');
const sandbox = require('./sandbox.js');
const live = require('./live.js');
const access = require('./access/index.js');
const topfolder = require('./topfolder.js');

const PORT = process.env.PORT ? Number(process.env.PORT) : 4020;
const DATA_DIR = process.env.DATA_DIR || path.resolve(__dirname, '../../.data');
const TIMEOUT_MS = Number(process.env.COMPILE_TIMEOUT_MS || 120_000);
// Aux/PDF output lives inside the project tree (relative path) so TeX path
// restrictions (openout_any=p) never apply and incremental caches persist.
const OUT_SUBDIR = '.aldine-out';
// What TeX and the bibliography packages print when a pass left references,
// citations or the bibliography behind the source: a draft run then owes a full one.
const DRAFT_RERUN_HINT = /Rerun to get|Label\(s\) may have changed|Please \(?re\)?run (Biber|BibTeX)|rerun LaTeX/i;
// The Dockerfile writes the build arg TEXLIVE_SCHEME here; a checkout running
// server.js directly has no such file and reports "unknown".
const SCHEME_FILE = process.env.TEXLIVE_SCHEME_FILE || path.join(__dirname, 'texlive-scheme');
// biber's extracted copy in the image; each typeset runs biber from its own
// directory linked to it (parcache.js). Unset outside the image.
const PAR_SHARED = process.env.PAR_GLOBAL_TEMP || '';
let biber = { available: true };

const LOG_MAX = 200_000;
const LOG_HEAD = 20_000;

// A document can repeat a message without end, faster than the time limit ends it, and no
// string holds more than half a gigabyte. A run ends once it printed MOST_OUTPUT characters
// (large books print a few million); of a log over MOST_LOG bytes, its two ends are read.
const MOST_OUTPUT = 64_000_000;
const MOST_LOG = 16_000_000;
const LOG_KEPT = 1_000_000;

/** The text of a log; of one over MOST_LOG bytes the first three quarters of that and the last. */
function readEnds(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    if (size <= MOST_LOG) return fs.readFileSync(fd, 'utf8');
    const read = (from, n) => { const b = Buffer.alloc(n); return b.toString('utf8', 0, fs.readSync(fd, b, 0, n, from)); };
    return `${read(0, MOST_LOG * 0.75)}\n${read(size - MOST_LOG / 4, MOST_LOG / 4)}`;
  } finally { fs.closeSync(fd); }
}

/** Cuts a log over MOST_LOG bytes on the disk, where only the project's owner would ever remove it. */
function cutLog(file) {
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDWR | fs.constants.O_NOFOLLOW);
    const { size, atime, mtime } = fs.fstatSync(fd);
    if (size <= MOST_LOG) return;
    fs.ftruncateSync(fd, LOG_KEPT);
    fs.futimesSync(fd, atime, mtime); // whose run it is of is told by its date
  } catch { /* no log, or none that may be cut */ } finally { if (fd !== undefined) fs.closeSync(fd); }
}

/**
 * The log as the app keeps it. The head names the engine, the format and the
 * packages loaded; the tail has the last error and the page count. A log
 * over LOG_MAX loses its middle, cut at line ends.
 */
function clipLog(log) {
  if (log.length <= LOG_MAX) return log;
  const headEnd = log.lastIndexOf('\n', LOG_HEAD);
  const head = log.slice(0, headEnd > 0 ? headEnd : LOG_HEAD);
  const tailStart = log.indexOf('\n', log.length - (LOG_MAX - LOG_HEAD));
  const tail = log.slice(tailStart >= 0 ? tailStart + 1 : log.length - (LOG_MAX - LOG_HEAD));
  const cut = log.length - head.length - tail.length;
  return `${head}\n[… ${Math.ceil(cut / 1000)} KB of the log left out …]\n${tail}`;
}

function json(res, code, body) {
  const buf = Buffer.from(JSON.stringify(body));
  if (res.headersSent) { res.end(buf); return; }
  res.writeHead(code, { 'content-type': 'application/json', 'content-length': buf.length });
  res.end(buf);
}

/**
 * Rows of each type (error, warning, typesetting) parseLog returns at most:
 * past this many, a log has nothing more anyone reads. Each type has its own
 * count, so thousands of bad boxes never push out the error after them.
 */
const MAX_LOG_ROWS = 2000;

/**
 * What an error at line i says. minted starts its text on the line below, after
 * the place in the source, once per fault: "Package minted Error: " /
 * " => ./main:6: Pygments lexer "x" is unknown.".
 */
function belowError(lines, i, message) {
  if (!/^(?:Package|Class) \S+ Error:\s*$/.test(message)) return message;
  const said = [];
  for (let j = i + 1; j <= i + 3 && (lines[j] || '').trim(); j++) said.push(lines[j].trim().replace(/^=> (?:[^:]*:\d+: )?/, ''));
  return [message.trim(), ...said].join(' ');
}

/**
 * The "l.<n> <source>" line TeX prints after an error, split at the point it
 * stopped reading: the first half ends with the offending token, the second
 * half is indented to that column. Rejoined they are the source line, and
 * the token is the last control sequence of the first half — the one an
 * "Undefined control sequence." never names itself.
 */
function errorContext(lines, i) {
  for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
    const m = lines[j].match(/^l\.(\d+)(?:\s(.*))?$/);
    if (!m) continue;
    const head = (m[2] || '').trimEnd();
    // ^^M is TeX's end-of-line marker, not source text
    const tail = (lines[j + 1] || '').trim().replace(/\^\^M$/, '');
    // The token is at the end; a bounded tail keeps the match linear on TeX's 10000-character lines.
    const token = (head.slice(-200).match(/(\\[A-Za-z@]+|\\[^A-Za-z@\s])\s*$/) || [])[1] || null;
    return { line: Number(m[1]), context: (head + tail).trim() || null, token };
  }
  return { line: null, context: null, token: null };
}

/** The source text on both sides of the point TeX stopped at, for an error whose
 *  words do not name its cause: TeX cuts long lines, so each side is its near end. */
function nearError(lines, i) {
  for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
    const m = lines[j].match(/^l\.(\d+)(?:\s(.*))?$/);
    if (m) return { before: (m[2] || '').trimEnd().slice(-60), after: (lines[j + 1] || '').trim().replace(/\^\^M$/, '').slice(0, 60) };
  }
  return null;
}

/** A name TeX printed after "(" when it opened a file: a path, or a name with
 *  an extension that starts with a letter ("(12.3pt too wide)" is no file). */
const looksLikeFile = (name) => /^(?:\.{0,2}\/|[A-Za-z]:[\\/])/.test(name) || /\.[A-Za-z][A-Za-z0-9]*$/.test(name);

/**
 * The files TeX has open, from the "(name" it prints on opening one and the
 * ")" on closing it. A "(" that opens no file is pushed as null so that its
 * ")" pops it again. TeX names files as it opened them: relative to the
 * compile directory, or absolute for installed ones.
 */
function fileStack() {
  const stack = [];
  let closed = null;
  return {
    /** The file closed last, or null. */
    closed: () => closed,
    /** The innermost open file, or null. */
    current() {
      for (let k = stack.length - 1; k >= 0; k--) if (stack[k]) return stack[k];
      return null;
    },
    scan(line) {
      for (let c = 0; c < line.length; c++) {
        const ch = line[c];
        if (ch === ')') { const name = stack.pop(); if (name) closed = name; continue; }
        if (ch !== '(') continue;
        let name;
        // TeX quotes a name with spaces in it: ("./my file.tex"
        if (line[c + 1] === '"') {
          const end = line.indexOf('"', c + 2);
          name = end > 0 ? line.slice(c + 2, end) : '';
          if (end > 0) c = end;
        } else {
          name = (line.slice(c + 1).match(/^[^\s()"]+/) || [''])[0];
          c += name.length;
        }
        stack.push(name && looksLikeFile(name) ? name : null);
      }
    },
  };
}

/** Parse LaTeX log for errors/warnings with file/line where possible. */
function parseLog(log) {
  const errors = [];
  const counts = { error: 0, warning: 0, typesetting: 0 };
  const add = (row) => { if (counts[row.type]++ < MAX_LOG_ROWS) errors.push(row); };
  const missing = new Set();
  const lines = log.split('\n');
  const files = fileStack();
  // Lines holding document text, whose parentheses say nothing about files:
  // an error's context up to its "l.<n>" pair, and a bad box's contents.
  let quoted = 0;
  let boxDump = false;
  // The text of an argument that never ended, which TeX prints above the error about it.
  let runaway = null;
  /** What a row needs besides TeX's words for its cause to be found in the sources (the app server's texcause.ts). */
  const clues = (message, i) => {
    if (/^Missing \$ inserted/.test(message)) { const near = nearError(lines, i); return near ? { near } : {}; }
    if (runaway === null || !/^(?:File ended|Paragraph ended) /.test(message)) return {};
    return { runaway, ...(message.startsWith('File ended') && files.closed() ? { ended: files.closed() } : {}) };
  };
  const fileLineError = (line) => {
    const m = line.match(/^(?:\.\/)?([^:\s][^:]*\.\w+):(\d+):\s*(.*)$/);
    return m && !/^\d+$/.test(m[1]) && !m[3].startsWith('==>') ? m : null;
  };
  const errorLine = (line) => line.startsWith('!') || !!fileLineError(line);
  const quoteContext = (i) => {
    for (let j = i + 1; j < Math.min(i + 12, lines.length); j++) {
      if (errorLine(lines[j])) return;
      if (/^l\.\d+/.test(lines[j])) { quoted = j + 1 - i; return; }
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (quoted > 0) { quoted--; if (!errorLine(line)) continue; quoted = 0; }
    if (boxDump) { if (line.trim() === '') boxDump = false; continue; }
    const file = files.current();
    if (/^Runaway (?:argument|definition|text|preamble)\?$/.test(line) && lines[i + 1] !== undefined && !errorLine(lines[i + 1])) {
      runaway = lines[++i].slice(0, 300);
      continue;
    }
    // -file-line-error format: ./main.tex:31: Undefined control sequence.
    const fle = fileLineError(line);
    if (fle) {
      let message = belowError(lines, i, fle[3]) || 'LaTeX error';
      // the offending token often follows on the next lines (e.g. "\thisisnotacommand")
      const next = (lines[i + 1] || '').trim();
      if (message && next.startsWith('\\') && !next.startsWith('\\l.')) message += ` — ${next}`;
      const ctx = errorContext(lines, i);
      if (ctx.token && /^Undefined control sequence/.test(message) && !message.includes(' — ')) message += ` — ${ctx.token}`;
      add({ type: 'error', file: fle[1], line: Number(fle[2]), message, ...(ctx.context ? { context: ctx.context } : {}), ...clues(message, i) });
      runaway = null;
      quoteContext(i);
      continue;
    }
    // ! LaTeX Error / ! Undefined control sequence, followed by l.<n>
    if (line.startsWith('!')) {
      let message = belowError(lines, i, line.replace(/^!\s*/, ''));
      const ctx = errorContext(lines, i);
      if (ctx.token && /^Undefined control sequence/.test(message)) message += ` — ${ctx.token}`;
      add({ type: 'error', ...(file && ctx.line != null ? { file } : {}), line: ctx.line, message, ...(ctx.context ? { context: ctx.context } : {}), ...clues(message, i) });
      runaway = null;
      quoteContext(i);
      continue;
    } else if (/^(LaTeX|Package|Class) .*Warning/.test(line)) {
      let message = line;
      // xr starts its text on the line below: "Package xr Warning: " / "No file main.aux" / "LABELS NOT IMPORTED."
      if (/Warning:\s*$/.test(line)) for (let j = i + 1; j <= i + 2 && (lines[j] || '').trim(); j++) message = `${message.trim()} ${lines[j].trim()}`;
      const m = line.match(/on input line (\d+)/) || (lines[i + 1] || '').match(/on input line (\d+)/);
      add({ type: 'warning', ...(file && m ? { file } : {}), line: m ? Number(m[1]) : null, message: message.trim() });
    } else if (/^Missing character: There is no /.test(line)) {
      // Every engine leaves out a character the font lacks and only logs it, once per occurrence. pdfTeX
      // names it by its byte alone, which is no character once the log is read as UTF-8.
      const m = line.match(/^Missing character: There is no (\S+)(?: \((?:U\+|")([0-9A-Fa-f]+)\))? in font (.+)$/);
      if (!m) continue;
      const font = m[3].trimEnd().replace(/!$/, '').replace(/^\[([^\]]+)\].*$/, '$1');
      // TikZ typesets in nullfont on purpose: nothing is lost there
      if (!font || font === 'nullfont') continue;
      const message = m[2]
        ? `Missing character: There is no ${m[1]} (U+${m[2].toUpperCase().padStart(4, '0')}) in font ${font}`
        : /^[!-~]+$/.test(m[1]) ? `Missing character: There is no ${m[1]} in font ${font}` : `Missing character: The font ${font} lacks a character of the text`;
      if (missing.has(message)) continue;
      missing.add(message);
      add({ type: 'warning', line: null, message, ...(file ? { read: file } : {}) });
    } else if (/^Underfull|^Overfull/.test(line)) {
      // "in paragraph at lines 57--58", "in alignment at lines …", "detected at line 4"
      const m = line.match(/at lines? (\d+)/);
      add({ type: 'typesetting', ...(file && m ? { file } : {}), line: m ? Number(m[1]) : null, message: line.trim() });
      // An \hbox's contents follow, up to a blank line.
      if (/\\hbox/.test(line)) boxDump = true;
    }
    files.scan(line);
  }
  return errors;
}

/**
 * Parse the bibliography log (.blg, written by both bibtex and biber) for
 * errors. They never reach the LaTeX log: a malformed .bib entry makes bibtex
 * write no .bbl at all, and the LaTeX log then shows only the fallout — one
 * "Citation undefined" warning per citation, hundreds of them, none of which
 * names the file and line to fix. bibtex's own `Warning--` lines are the noise
 * the user cannot act on and stay out.
 */
function parseBibLog(log) {
  const errors = [];
  // biber's copy of a .bib is named after the MD5 of the .bib's name without its folder
  const md5 = (name) => crypto.createHash('md5').update(name.normalize('NFC')).digest('hex');
  const bibs = [...new Set([...log.matchAll(/(?:Looking for bibtex file|Found BibTeX data source) '([^'\n]+)'/g)].map((m) => m[1]))];
  const copies = new Map();
  for (const f of bibs) for (const key of [md5(path.posix.basename(f)), path.posix.basename(f)]) copies.set(key, [...(copies.get(key) || []), f]);
  for (const line of log.split('\n')) {
    // bibtex: "I was expecting a `,' or a `}'---line 42 of file refs.bib".
    // A `Warning--` continuation is "--line N of file X" (two dashes) and so
    // does not match.
    const located = line.match(/^(.*\S)---line (\d+) of file (\S+)/);
    if (located) {
      errors.push({ type: 'error', file: located[3], line: Number(located[2]), message: `BibTeX: ${located[1].trim()}` });
      continue;
    }
    // bibtex failures with no place to point at: a missing .bst or .bib file.
    if (/^(I couldn't open|Sorry---you)/.test(line)) {
      errors.push({ type: 'error', line: null, message: `BibTeX: ${line.trim()}` });
      continue;
    }
    // the paper names no style or no database: BibTeX then writes an empty .bbl
    const lacks = line.match(/^I found no \\(bibstyle|bibdata) command---while reading file/);
    if (lacks) {
      errors.push({ type: 'error', line: null, message: `BibTeX made no list of references, so the citations stay undefined: ${lacks[1] === 'bibstyle'
        ? 'the paper names no style. Add \\bibliographystyle{plain}, or another style, before \\bibliography.'
        : 'the paper names no .bib file. Add \\bibliography with its name.'}` });
      continue;
    }
    // biber: "[0] ... ERROR - Cannot find 'refs.bib'!"
    const biber = line.match(/\b(ERROR|WARN) - (.*\S)/);
    if (biber) {
      // biber reads a re-encoded copy of each .bib and names that copy:
      // "BibTeX subsystem: /tmp/biber_tmp_X/<md5>_123.utf8, line 16,
      // warning: undefined macro "June"" (refs.bib_123.utf8 in older
      // versions). The line is the .bib's own; the copy is gone when anyone reads this.
      const at = biber[2].match(/^BibTeX subsystem: (?:.*[\/\\])?([^\/\\]+?)_\d+\.utf8, line (\d+), (.*)$/);
      const named = at ? copies.get(at[1]) || [] : [];
      // two folders with a .bib of the same name: which one it is cannot be told
      const file = named.length === 1 ? named[0] : at && !named.length && /\.bib$/i.test(at[1]) ? at[1] : null;
      const text = file ? at[3] : named.length ? `${named.join(' or ')}, line ${at[2]}, ${at[3]}` : biber[2].trim();
      errors.push({ type: biber[1] === 'ERROR' ? 'error' : 'warning', ...(file ? { file, line: Number(at[2]) } : { line: null }), message: `Biber: ${text}` });
    }
  }
  return errors;
}

/**
 * Whether the engine got past the preamble: TeX logs every \openout, and the
 * first one (the .aux) happens at \begin{document}. A run that died before
 * it rewrote no .bcf/.aux, so the bibliography tool did not run for it and
 * whatever the .blg holds is a previous run's.
 */
function documentBodyReached(log) {
  return /^\\openout\d+ = /m.test(log);
}

/**
 * latexmk's own reason for failing, for a run whose logs parse to no error at
 * all — a missing input file, an engine that would not start. Without it the
 * UI can only say "typesetting failed" and leave the user nothing to act on.
 */
function latexmkFailure(out) {
  const at = out.lastIndexOf('Collected error summary');
  if (at < 0) return [];
  const items = [];
  for (const line of out.slice(at).split('\n').slice(1)) {
    if (!/^\s+\S/.test(line)) break;
    const text = line.trim();
    if (!text.startsWith('Refer to')) items.push(text);
  }
  return items.map((message) => ({ type: 'error', line: null, message: `Typesetting failed: ${message}` }));
}

// How the engines, LaTeX, fontspec, babel, TikZ, biblatex, minted and memoize word a file, font, style or program they did not find.
const NOT_FOUND = /\bnot found\b|\bnot loadable\b|\bdid not find\b|\bnot installed\b|\bExtraction of externs\b|\b(?:cannot|can't|could not|couldn't|unable to) (?:be )?(?:find|found|open|load|loaded|locate)\b/i;

/** Whether an error in the engine's log is about something it could not find.
 *  Packages say so on the lines below the error, up to TeX's "l.<n>". */
function missingInLog(log) {
  const lines = log.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('!') && !/^[^:\s][^:]*\.\w+:\d+: /.test(lines[i])) continue;
    for (let j = i; j < Math.min(i + 12, lines.length) && !/^l\.\d/.test(lines[j]); j++) {
      if (NOT_FOUND.test(lines[j])) return true;
    }
  }
  return false;
}

/**
 * The .bib and .bst names the bibliography waits for: the .bib files for
 * whose sake latexmk held bibtex or biber back, and, when an earlier
 * bibtex/biber failure still stands, those its log says it could not open.
 */
function missingBibFiles(out, bibLog) {
  const names = [];
  const held = out.match(/only to use bibtex\/biber if all \.bib files exist,\s*but the following didn't:\n((?:[ \t]+\S.*\n?)+)/);
  if (held) names.push(...held[1].split('\n').map((l) => l.trim()));
  if (/\b(bibtex|biber)\b[^\n]*gave an error in previous/i.test(out)) {
    for (const m of bibLog.matchAll(/^I couldn't open (?:style|database) file (.+)$|\bERROR - Cannot find '([^'\n]+)'/gm)) names.push((m[1] || m[2]).trim());
  }
  return [...new Set(names)].filter((n) => /\.(bib|bst)$/i.test(n) && !n.startsWith('-')).slice(0, 50);
}

/** Whether the paper has a .bbl of its own and no program would make the one in
 *  the output folder again: the last run named no database, or one that is not
 *  there. Not one the document wrote. `dir`: the main file's folder. */
function bblIsStale(outAbs, base, dir) {
  let fls = '';
  try { fls = fs.readFileSync(path.join(outAbs, `${base}.fls`), 'utf8'); } catch { /* then its folder is the main file's */ }
  const ranIn = /^PWD (.+)$/m.exec(fls)?.[1] ?? dir;
  if (![dir, ranIn].some((d) => isFile(path.join(d, `${base}.bbl`)))) return false;
  if (fls.split('\n').some((l) => l.startsWith('OUTPUT ') && l.endsWith(`/${base}.bbl`))) return false;
  const seen = new Set();
  let named = false;
  const look = (file) => {
    if (named || seen.has(file)) return;
    seen.add(file);
    let text;
    try { text = fs.readFileSync(path.join(outAbs, file), 'utf8'); } catch { return; }
    named = /^\\(?:bibdata\{|abx@aux@)/m.test(text);
    for (const m of text.matchAll(/^\\@input\{([^}\n]+)\}/gm)) if (!m[1].split('/').includes('..') && !path.isAbsolute(m[1])) look(m[1]);
  };
  look(`${base}.aux`);
  return seen.size > 0 && (!named || !record.bibsPresent(path.join(outAbs, `${base}.fdb_latexmk`), ranIn));
}

/** End a child and everything it started (it leads its own process group). */
function killGroup(child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
}

/**
 * `job`: the typeset this command belongs to. A stopped job starts nothing,
 * and stopping it ends the command it is running. `job.behind()`: what its
 * commands are started with, to stand back behind every other typeset.
 */
function run(cmd, args, opts, timeoutMs, job) {
  return new Promise((resolve) => {
    if (job && job.stopped) { resolve({ code: -1, out: '', timedOut: false }); return; }
    const [program, ...rest] = [...(job && job.behind ? job.behind() : []), cmd, ...args];
    const child = spawn(program, rest, { ...opts });
    if (job) job.child = child;
    // Decode via StringDecoder so a multibyte UTF-8 char split across two chunk
    // boundaries (accented names, UTF-8 paths in biber output) isn't mangled.
    const decoder = new (require('string_decoder').StringDecoder)('utf8');
    let out = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child);
    }, timeoutMs);
    // killed for memory, it leaves programs of its own behind, which would hold on to theirs
    if (job && job.behind) child.on('exit', () => killGroup(child));
    const done = () => { clearTimeout(timer); if (job && job.child === child) job.child = null; };
    const take = (d) => {
      if (out.length < MOST_OUTPUT) { out += decoder.write(d); return; }
      if (timedOut) return;
      timedOut = true;
      if (job) job.isEndless = true;
      killGroup(child);
    };
    child.stdout.on('data', take);
    child.stderr.on('data', take);
    child.on('close', (code, signal) => {
      done();
      out += decoder.end();
      const ours = timedOut || (job && job.stopped);
      // killed, and not by this service: by the kernel, for memory
      resolve({ code: ours ? -1 : code, out, timedOut, killed: signal === 'SIGKILL' && !ours });
    });
    child.on('error', (err) => {
      done();
      resolve({ code: -2, out: String(err), timedOut: false });
    });
  });
}

/** Typesets in progress or waiting for a slot, per absolute project directory. */
const jobs = new Map();
function startJob(absDir) {
  const job = { absDir, stopped: false, child: null, leaveQueue: null };
  if (!jobs.has(absDir)) jobs.set(absDir, new Set());
  jobs.get(absDir).add(job);
  return job;
}
function endJob(job) {
  const set = jobs.get(job.absDir);
  if (!set) return;
  set.delete(job);
  if (!set.size) jobs.delete(job.absDir);
}
/** Stop every typeset of one project directory, and nothing else. */
function stopJobs(absDir) {
  const set = jobs.get(absDir);
  if (!set) return 0;
  for (const job of set) {
    job.stopped = true;
    if (job.child) killGroup(job.child);
    if (job.leaveQueue) job.leaveQueue();
  }
  return set.size;
}

/** Folders of DATA_DIR that hold projects or copies of them, and how far below each one lies. */
const PROJECT_DEPTH = { projects: [1], worktrees: [2], 'submission-work': [1], 'changes-work': [1, 2], 'template-previews': [1], 'accessible-work': [1] };

/** DATA_DIR/<projectDir>, a directory strictly inside DATA_DIR; anything else is refused. */
function projectRoot(projectDir) {
  if (typeof projectDir !== 'string' || !projectDir || projectDir.includes('..') || path.isAbsolute(projectDir) || projectDir.includes('\0')) throw new Error('invalid projectDir');
  const root = path.resolve(DATA_DIR);
  const absDir = path.resolve(root, projectDir);
  if (!absDir.startsWith(root + path.sep)) throw new Error('projectDir escapes DATA_DIR');
  // A run is confined to this folder, so it must be one project's and never
  // the folder that holds them all.
  const [kind, ...below] = path.relative(root, absDir).split(path.sep);
  if (Object.hasOwn(PROJECT_DEPTH, kind) && !PROJECT_DEPTH[kind].includes(below.length)) throw new Error('projectDir is not a project folder');
  return absDir;
}

/**
 * TeX Live release and scheme, resolved once at startup. The release comes
 * from kpsewhich (the TEXMFDIST path carries the year), falling back to tlmgr;
 * the scheme from SCHEME_FILE. Neither is worth failing startup over: a host
 * without TeX Live still answers /health, just with "unknown".
 */
const texlive = { release: 'unknown', scheme: 'unknown' };
async function probeTexLive() {
  try {
    const scheme = fs.readFileSync(SCHEME_FILE, 'utf8').trim();
    if (/^[a-z]+$/.test(scheme)) texlive.scheme = scheme;
  } catch { /* not built from the Dockerfile */ }
  const year = (text) => (text.match(/\b(20\d\d)\b/) || [])[1];
  const dist = await run('kpsewhich', ['-var-value=TEXMFDIST'], {}, 10_000);
  let release = dist.code === 0 ? year(dist.out) : undefined;
  if (!release) {
    const tl = await run('tlmgr', ['--version'], {}, 10_000);
    release = tl.code === 0 ? year(tl.out) : undefined;
  }
  if (release) texlive.release = release;
}

/** Lets at most `limit` jobs in at a time, in the order they came. */
class Queue {
  constructor(limit) { Object.assign(this, { limit, running: 0, waiters: [] }); }

  /** Resolves true when the job is in, or false when it was stopped, or `waitMs` were over, before that. */
  enter(job, waitMs) {
    if (this.running < this.limit) { this.running++; return Promise.resolve(true); }
    return new Promise((resolve) => {
      let late = null;
      const done = (is) => { clearTimeout(late); job.leaveQueue = null; resolve(is); };
      const waiter = () => done(true);
      this.waiters.push(waiter);
      job.leaveQueue = () => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        done(false);
      };
      if (waitMs) late = setTimeout(job.leaveQueue, waitMs);
    });
  }

  /** A waiter takes the place over; only one nobody waits for is freed. */
  leave() {
    const next = this.waiters.shift();
    if (next) next();
    else this.running--;
  }
}
/** Bounds concurrent latexmk runs so a burst can't OOM the container. */
const typesets = new Queue(Number(process.env.MAX_CONCURRENT_COMPILES || 2));
/**
 * A place beside those of the typesets, so that none waits for an accessible
 * PDF. One: its writer may take 1.5 GB, and two do not fit a container of 2 GB.
 */
const accessibleRuns = new Queue(1);
/**
 * Every program of an accessible run gives way to the typesets: for the
 * processor (nice), and when memory runs out the kernel ends it first (choom).
 * No file it writes may take the disk space that has to stay free.
 */
const standBack = () => ['nice', '-n', '10', 'choom', '-n', '1000', '--', 'prlimit', `--fsize=${Math.max(access.room(DATA_DIR), 1024 * 1024)}`, '--'];
/** With the run itself (ACCESSIBLE_TIMEOUT_MS) this has to stay below the server's limit for an answer. */
const ACCESSIBLE_WAIT_MS = Number(process.env.ACCESSIBLE_WAIT_MS || 110_000);

/** Node's fetch gives an answer up when nothing of it came for 300 s, whatever limit its caller set. */
const ACCESSIBLE_ALIVE_MS = Number(process.env.ACCESSIBLE_ALIVE_MS || 60_000);
/** Sends status 200 and a blank, which JSON may begin with, now and then until the answer is there. */
async function keptAlive(res, answer) {
  const timer = setInterval(() => {
    if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/json' });
    res.write(' ');
  }, ACCESSIBLE_ALIVE_MS);
  try { return await answer; } finally { clearInterval(timer); }
}

/** Ends an accessible run nobody waits for any more: an app that was restarted, or gave up. */
async function whileAsked(res, body, answer) {
  const absDir = projectRoot(body.projectDir);
  const gone = () => { if (!res.writableEnded) stopJobs(absDir); };
  res.once('close', gone);
  try { return await answer(); } finally { res.off('close', gone); }
}

/** What a typeset stopped before it ran reports. */
const stoppedBeforeStart = () => ({ ok: false, stopped: true, timedOut: false, exitCode: -1, pdf: null, pdfFresh: false, synctex: null, synctexFresh: false, log: '', errors: [], durationMs: 0 });

/** Runs `work(job)` as a job of the project's. */
async function asJob(projectDir, work) {
  const job = startJob(projectRoot(projectDir));
  try { return await work(job); } finally { endJob(job); }
}

/** Runs `work()` in a typeset slot; null when the job was stopped before it had one. */
async function inSlot(job, work) {
  if (!(await typesets.enter(job))) return null;
  try { return await withRunDir(job, work); } finally { typesets.leave(); }
}

/** Runs `work()` with folders for its programs that go afterwards; null when the job is stopped. */
async function withRunDir(job, work) {
  try {
    if (job.stopped) return null;
    job.runDir = sandbox.openRun();
    if (PAR_SHARED) {
      try { job.parDir = parcache.open(PAR_SHARED, job.runDir || undefined); } catch (e) { job.parError = String(e && e.message || e); }
    }
    return await work();
  } finally {
    parcache.close(job.parDir);
    sandbox.closeRun(job.runDir);
  }
}

async function compile(body) {
  return (await asJob(body.projectDir, (job) => inSlot(job, () => compileInner(body, job)))) || stoppedBeforeStart();
}

/** The accessible copy of a document's PDF (access/index.js), one at a time, beside the typesets. */
async function accessible(request) {
  const { projectDir, rootFile = 'main.tex', engine = 'pdf' } = request;
  if (!['pdf', 'lualatex', 'xelatex'].includes(engine)) throw new Error('invalid engine');
  const body = { projectDir, rootFile, engine, sourceDateEpoch: request.sourceDateEpoch, fixedClock: request.fixedClock === true, ephemeral: true, accessible: true };
  // LuaLaTeX marks XeLaTeX documents too, and wants its font cache
  const runs = engine === 'pdf' ? body : { ...body, engine: 'lualatex' };
  const absDir = projectRoot(projectDir);
  const badRoot = rootFileProblem(rootFile);
  if (badRoot) throw new Error(badRoot);
  const outOf = (dir) => path.join(dir, path.dirname(rootFile), OUT_SUBDIR);
  const home = request.fontsOf === undefined ? null : projectRoot(request.fontsOf);
  /** Carries the font cache to this copy and back; not through a link. */
  const carry = (from, to) => { if (home && fs.existsSync(home) && !linkOutOfProject(home) && !linkOutOfProject(absDir)) sandbox.carryFonts(outOf(from), outOf(to)); };
  const stopped = { ok: false, reason: 'stopped', error: null, pdf: null, web: null };
  const make = (job) => withRunDir(job, () => access.accessible({
    absDir,
    rootFile,
    engine,
    web: request.web === true,
    typeset: (timeoutMs) => compileInner(body, job, Date.now() + timeoutMs),
    run: async (cmd, args, { cwd, env, read = [], write, timeoutMs }) => {
      const outAbs = path.join(absDir, path.dirname(rootFile), OUT_SUBDIR);
      const opts = { cwd, detached: true, env: { ...typesetEnv(runs, job, absDir, outAbs, topfolder.runDir(outAbs, path.basename(rootFile).replace(/\.tex$/i, ''), path.dirname(rootFile)) !== path.dirname(rootFile)), ...env } };
      const done = await run(...sandbox.command(cmd, args, { read, write: [...write, ...(job.runDir ? [job.runDir] : [])] }), opts, Math.max(timeoutMs, 1000), job);
      // what it left is read by this service next, unconfined
      const linked = linkOutOfProject(absDir);
      if (linked) throw new Error(outsideLink(linked));
      return done;
    },
    stopped: () => job.stopped,
  }));
  return asJob(projectDir, async (job) => {
    if (!(await accessibleRuns.enter(job, ACCESSIBLE_WAIT_MS))) {
      return job.stopped ? stopped : { ok: false, reason: 'busy', error: 'Other accessible PDFs are being made here. Try again in a few minutes.', pdf: null, web: null };
    }
    try {
      if (['nice', 'choom', 'prlimit'].every(access.find)) job.behind = standBack;
      carry(home, absDir);
      try { return (await make(job)) || stopped; } finally { carry(absDir, home); }
    } finally { accessibleRuns.leave(); }
  });
}

/**
 * A root file is a relative path inside the project. A segment starting with
 * "-" is refused because the name ends up on a latexmk command line, and
 * latexmk reads "-pdflatex=<program>" as an option that runs <program>: with
 * it, whoever can name the main document runs commands in this container.
 * The "./" prefix in mkArgs is the second lock on the same door.
 *
 * Every segment must also consist of ROOT_SEGMENT's characters only. latexmk
 * puts the name, in double quotes, into a command string for sh, where ` and
 * $( still expand; LATEXMK_ARGV takes sh out of that path, and this is the
 * second lock. The server's invalidRootFile (apps/server/src/util.ts) keeps
 * the same rule.
 */
const ROOT_SEGMENT = /^[\p{L}\p{M}\p{N} ._+@=,()'\[\]-]+$/u;
/** Why rootFile cannot be typeset, or null. */
function rootFileProblem(rootFile) {
  if (typeof rootFile !== 'string' || !rootFile) return 'invalid rootFile';
  if (rootFile.includes('..') || path.isAbsolute(rootFile)) return 'invalid rootFile';
  if (rootFile.split(/[\\/]/).some((seg) => seg.startsWith('-'))) return 'Rename the main document: its name cannot start with "-"';
  if (!rootFile.split('/').every((seg) => ROOT_SEGMENT.test(seg))) return 'Rename the main document: its name can only use letters, digits, spaces and . _ + @ = , ( ) [ ] \' -';
  return null;
}
function invalidRootFile(rootFile) {
  return rootFileProblem(rootFile) !== null;
}

/**
 * Perl for latexmk's -e, run before latexmk reads anything. latexmk hands
 * every external command (the engine, bibtex, biber, makeindex) to sh as one
 * string with file names in double quotes, starts kpsewhich through a shell
 * pipe, and opens .aux files named in other .aux files with Perl's
 * two-argument open, which runs a name ending in "|". Those names are not
 * only the main document's: the document writes .aux files and \bibdata
 * itself. Run becomes an argv exec (the string is split with latexmk's own
 * parse_quotes, which honours the quotes it added), kpsewhich gets its
 * arguments as argv and never a document name that reads as an option, and
 * an .aux name with a pipe or redirection character is not opened. When any
 * of these routines is missing (a latexmk that renamed them), latexmk stops
 * before it runs anything.
 *
 * path_fudge puts the project's folder first in BibTeX's search path. The
 * .bib files that biblatex, REVTeX and achemso write for each run are in the
 * output folder; a project uploaded with old ones of the same name would
 * have those read instead, and every citation could be undefined. So the
 * output folder goes first when it holds such a file and the project does too.
 *
 * A paper may bring its references as main.bbl, read with \input{main.bbl}, and
 * name no database. latexmk takes any .bbl that is read for BibTeX's, and
 * BibTeX, with no \bibdata in the .aux file, fails and leaves an empty one in
 * the output folder, which TeX then finds first. So a .bbl whose .aux file
 * names no database is the paper's own: a source file like any other.
 *
 * run_bibtex goes into the output folder, and a name that begins with ./ or
 * ../ is looked up from there and never along the search path. When such a
 * .bib or .bst is there as seen from the main document, BibTeX stays in that
 * folder instead. Not when the document wrote a ./ file of that name into the
 * output folder. openout_any=p refuses every name in a hidden folder; BibTeX
 * writes only the .bbl and .blg beside the .aux file latexmk names, so that one
 * run goes without it.
 *
 * path_fudge puts the folder TeX runs in first, and biber looks there before
 * any search path. A document that runs in the project's top folder has its
 * own folder before that (topfolder.js). A main.bbl there is still the one
 * BibTeX makes anew: latexmk asks for it by its name alone.
 */
const LATEXMK_ARGV = [
  'no warnings "redefine";',
  'for my $s (qw(Run kpsewhich parse_aux1 parse_quotes)) { die "Aldine: this latexmk has no $s routine\\n" unless defined &{"main::$s"}; }',
  'my $aldine_run = \\&Run;',
  '*Run = sub { my $c = $_[0]; return $aldine_run->(@_) if $c =~ /^\\s*(?:internal|NONE)\\b/; return (0, 1) if $c =~ /^\\s*start\\b/; $c =~ s/^\\s*nostart\\s+//; my @a = parse_quotes($c); return (0, 1) unless @a; splice(@a, 1, 0, "--input-directory=$ENV{ALDINE_OWN_FOLDER}") if $a[0] eq "biber" && defined $ENV{ALDINE_OWN_FOLDER}; return (0, system { $a[0] } @a); };',
  '*kpsewhich = sub { my @a = grep { !/^-/ || /^-format=[\\w .-]+$/ } @_; return () unless grep { !/^-/ } @a; open(my $fh, "-|", "kpsewhich", @a) or return (); my @f; while (my $l = <$fh>) { $l =~ s/\\r?\\n$//; push @f, $l; } close $fh; return @f; };',
  'my $aldine_aux = \\&parse_aux1;',
  '*parse_aux1 = sub { if ($_[0] =~ /[|<>&]|^\\s|\\s$/) { warn "Aldine: not reading aux file \'$_[0]\'\\n"; return 0; } return $aldine_aux->(@_); };',
  'if (defined &path_fudge) { my $aldine_fudge = \\&path_fudge; *path_fudge = sub { my @r = $aldine_fudge->(@_); if (opendir(my $d, $aux_dir)) { $ENV{BIBINPUTS} = ".:$ENV{BIBINPUTS}" if grep { /(?:-blx|Notes)\\.bib$|^acs-.*\\.bib$/ && -e "./$_" } readdir $d; closedir $d; } if (defined $ENV{ALDINE_OWN_FOLDER}) { my $own = rel2abs($ENV{ALDINE_OWN_FOLDER}); $ENV{$_} = "$own:$ENV{$_}" for @_; } return @r; }; }',
  'if (defined $ENV{ALDINE_OWN_FOLDER} && defined &uniqs) { my $aldine_uniqs = \\&uniqs; *uniqs = sub { my %seen; return grep { !$seen{$_}++ } map { m{^(?:\\./)?\\Q$ENV{ALDINE_OWN_FOLDER}\\E/([^/]+\\.bbl)$} ? $1 : $_ } $aldine_uniqs->(@_); }; }',
  'if (defined &run_bibtex && defined &path_fudge) { my $aldine_bibtex = \\&run_bibtex; *run_bibtex = sub {',
  'my ($dir) = $$Psource =~ m{^(.*/)}s; return $aldine_bibtex->(@_) unless $dir;',
  'my ($there, $made, %seen) = (0, 0); my @aux = ($$Psource);',
  'while (@aux) { my $f = shift @aux; next if $seen{$f}++; open(my $fh, "<", $f) or next; while (my $l = <$fh>) {',
  'if ($l =~ /^\\\\\\@input\\{(.*)\\}/) { push @aux, "$dir$1"; } elsif ($l =~ /^\\\\bib(data|style)\\{(.*)\\}/) { my $ext = $1 eq "data" ? ".bib" : ".bst";',
  'for my $n (split /,/, $2) { next unless $n =~ m{^\\.\\.?/}; $n .= $ext unless $n =~ /\\Q$ext\\E$/; $there = 1 if -f $n; $made = 1 if $n =~ m{^\\./} && -e "$dir$n"; } } } close $fh; }',
  'return $aldine_bibtex->(@_) if $made || !$there;',
  'local $bibtex_fudge = 0; local %ENV = %ENV; my $abs = rel2abs($dir); path_fudge("BIBINPUTS", "BSTINPUTS");',
  '$ENV{BIBINPUTS} =~ s/^\\.:/$abs:/; $ENV{BSTINPUTS} =~ s/^([^:]*:)/$1$abs:/; $ENV{openout_any} = "a"; return $aldine_bibtex->(@_); }; }',
  'if (defined &test_gen_file && defined &rdb_remove_rule) { my $aldine_gen = \\&test_gen_file; *test_gen_file = sub {',
  'my $new = $aldine_gen->(@_); return $new unless $new && $_[0] =~ /^(.*)\\.aux$/s; my $base = $1; my ($dir) = $base =~ m{^(.*/)}s; $dir = "" unless defined $dir;',
  'my @aux = ($_[0]); my %seen; while (@aux) { my $f = shift @aux; next if $seen{$f}++; open(my $fh, "<", $f) or next;',
  'while (my $l = <$fh>) { return $new if $l =~ /^\\\\bibdata\\{/; push @aux, "$dir$1" if $l =~ /^\\\\\\@input\\{(.*)\\}/; } close $fh; }',
  'rdb_remove_rule("bibtex $base"); return 0; }; }',
].join(' ');

/**
 * The first symbolic link under `absDir` (project-relative) that does not
 * resolve to a path inside it, a dangling one included, or null. openout_any
 * judges the name TeX was given, and every open follows links, so a link is
 * how a name inside the project would reach a file outside it. Reads by an
 * absolute or `../` name are stopped by sandbox.js alone: TeX Live 2026 does
 * not refuse them for openin_any. `.git` belongs to git: it is not walked, and a link into it
 * counts as outside. openout_any refuses the name `.git/config`, but not a
 * write through `x.tex -> .git/config`, and the app server's next git command
 * runs what that config names.
 */
function linkOutOfProject(absDir) {
  const root = fs.realpathSync(absDir);
  const gitDir = path.join(root, '.git');
  const under = (p, dir) => p === dir || p.startsWith(dir + path.sep);
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        let target = null;
        try { target = fs.realpathSync(abs); } catch { /* dangling: a write through it creates its target */ }
        if (target === null || !under(target, root) || under(target, gitDir)) return path.relative(root, abs);
      } else if (e.isDirectory() && e.name !== '.git') {
        const hit = walk(abs);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(root);
}

/**
 * Remove the output directory of the root file's directory: everything
 * typesets wrote there (aux files, the bibliography, latexmk's database,
 * the PDF, SyncTeX), the precompiled preamble and the thumbnail. The
 * directory must be a real directory inside the project: a symbolic link
 * named .aldine-out would have the removal delete whatever it points at,
 * source files included. Links inside it are removed, never followed.
 * The thumbnail render and the format build that write into it are
 * waited for first, or they would recreate files after the removal.
 *
 * `only`: the base name of a document that shares the directory with the
 * project's main document. Then what the other documents wrote stays: their
 * PDFs may be on someone's screen, and this one may read their .aux files.
 *
 * `keep`: files of the directory that stay (the copy of the last PDF).
 */
async function cleanOutput(absDir, rootDir, only, keep = []) {
  const root = fs.realpathSync(absDir);
  let dir;
  try { dir = fs.realpathSync(path.join(absDir, rootDir)); } catch { return; }
  if (dir !== root && !dir.startsWith(root + path.sep)) throw new Error('Cannot typeset from scratch: the main document\'s folder is outside the project.');
  // The path the typeset itself uses: renders and builds are keyed by it.
  const outAbs = path.join(absDir, rootDir, OUT_SUBDIR);
  let st;
  try { st = fs.lstatSync(outAbs); } catch { return; }
  if (!st.isDirectory()) {
    throw new Error(`Cannot typeset from scratch: ${path.relative(root, path.join(dir, OUT_SUBDIR))} is not the folder the compiler made. Delete it from the project's repository and pull, then try again.`);
  }
  await thumbnail.cancel(outAbs, only);
  await preamble.idleIn(outAbs);
  const kept = keep.filter((name) => fs.lstatSync(path.join(outAbs, name), { throwIfNoEntry: false })?.isFile());
  if (only === undefined && !kept.length) { fs.rmSync(outAbs, { recursive: true, force: true }); return; }
  const names = fs.readdirSync(outAbs).filter((name) => !kept.includes(name));
  if (only === undefined) { for (const name of names) fs.rmSync(path.join(outAbs, name), { recursive: true, force: true }); return; }
  // "main." also starts the files of a document called main.supplement.tex.
  const longer = names.filter((n) => n.endsWith('.log') && n.startsWith(`${only}.`) && n !== `${only}.log`).map((n) => n.slice(0, -'log'.length));
  for (const name of names) {
    const own = name.startsWith(`${only}.`) && !longer.some((l) => name.startsWith(l));
    if (own || name === draftMarkOf(only) || name === topfolder.markOf(only)) fs.rmSync(path.join(outAbs, name), { recursive: true, force: true });
  }
  let fmt;
  try { fmt = fs.lstatSync(path.join(outAbs, 'fmt')); } catch { return; }
  if (fmt.isDirectory()) fs.rmSync(path.join(outAbs, 'fmt', only), { recursive: true, force: true });
}

/**
 * Git takes the .gitignore nearest to a file, so one inside the output
 * directory keeps typeset output out of every commit, whatever the project's
 * own say (`!*`). Not through a link: .aldine-out may be one to a source
 * folder, whose files it would hide.
 */
function keepOutOfGit(outAbs) {
  const file = path.join(outAbs, '.gitignore');
  try {
    if (!fs.lstatSync(outAbs).isDirectory()) return;
    const st = fs.lstatSync(file, { throwIfNoEntry: false });
    if (st && st.isFile() && fs.readFileSync(file, 'utf8') === '*\n') return;
    fs.rmSync(file, { recursive: true, force: true });
    fs.writeFileSync(file, '*\n', { flag: 'wx' });
  } catch { /* typesetting does not depend on it */ }
}

/** The folders below `dir` that hold a .tex file, relative to it. */
function texFolders(dir, rel = '') {
  const entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
  const own = rel && entries.some((e) => e.isFile() && /\.tex$/i.test(e.name)) ? [rel] : [];
  return own.concat(...entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => texFolders(dir, path.join(rel, e.name))));
}

/**
 * TeX truncates or deletes the last PDF when a run fails, so what a reader has
 * on screen, and everyone who opens the project next, would lose it. A copy
 * is set aside before each run and put back, with its date, when the run left
 * no finished PDF of its own. latexmk's notes go then: they may say that the
 * new text is typeset, and every later run would answer with the old pages.
 * `.NAME.shown` beside the PDF says of which kind of run it is: `errors` (null
 * when no record was there), and `current` until a later run fails to make one.
 * A run that was stopped leaves `current`, since latexmk typesets a changed
 * document again anyway, and sets `stopped` until the next run. `kept` says that
 * TeX had taken the file away and it was put back. The record
 * names the PDF's date, so it never speaks for another file.
 */
const keptOf = (outAbs, base) => [`${base}.pdf`, `${base}.synctex.gz`].map((name) => ({ file: path.join(outAbs, name), kept: path.join(outAbs, `.${name}.kept`) }));
const shownMarkOf = (base) => `.${base}.shown`;
// The document can make a folder of any name in there.
const isFile = (file) => !!fs.lstatSync(file, { throwIfNoEntry: false })?.isFile();

async function setAside(outAbs, base) {
  const [pdf, synctex] = keptOf(outAbs, base);
  // A copy still there is from a run this service did not live to finish.
  if (isFile(pdf.kept) && !wellFormedPdf(pdf.file)) putBack(outAbs, base);
  dropKept(outAbs, base);
  if (!wellFormedPdf(pdf.file)) return;
  for (const { file, kept } of [synctex, pdf]) {
    const part = `${kept}.part`;
    try {
      const { atime, mtime } = fs.statSync(file);
      fs.rmSync(part, { recursive: true, force: true });
      await fs.promises.copyFile(file, part, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL);
      fs.utimesSync(part, atime, mtime);
      fs.renameSync(part, kept);
    } catch (err) {
      fs.rmSync(part, { force: true });
      if (err.code !== 'ENOENT') console.error(`[compile] could not keep ${path.basename(file)}: ${err.message}`);
    }
  }
}

/** Whether there was a PDF to put back. */
function putBack(outAbs, base) {
  const [pdf, synctex] = keptOf(outAbs, base);
  if (!isFile(pdf.kept)) return false;
  // first, so that a service that dies in between leaves none beside the old PDF
  try { fs.rmSync(path.join(outAbs, `${base}.fdb_latexmk`), { recursive: true, force: true }); } catch (err) { console.error(`[compile] could not remove latexmk's notes: ${err.message}`); }
  putOne(synctex);
  return putOne(pdf);
}

function putOne({ file, kept }) {
  if (!isFile(kept)) return false;
  try {
    fs.renameSync(kept, file);
    return true;
  } catch (err) {
    console.error(`[compile] could not put ${path.basename(file)} back: ${err.message}`);
    return false;
  }
}

function dropKept(outAbs, base) {
  for (const { kept } of keptOf(outAbs, base)) {
    try { fs.rmSync(kept, { recursive: true, force: true }); } catch (err) { console.error(`[compile] could not remove ${path.basename(kept)}: ${err.message}`); }
  }
}

function readShown(outAbs, base) {
  try {
    const mark = JSON.parse(fs.readFileSync(path.join(outAbs, shownMarkOf(base)), 'utf8'));
    // A file that was put back has its date to the millisecond, not finer.
    return Math.abs(mark.mtimeMs - fs.statSync(path.join(outAbs, `${base}.pdf`)).mtimeMs) < 2 ? { errors: mark.errors === null ? null : !!mark.errors, current: !!mark.current, ...(mark.kept ? { kept: true } : {}) } : null;
  } catch { return null; }
}

function writeShown(outAbs, base, shown) {
  try {
    const { mtimeMs } = fs.statSync(path.join(outAbs, `${base}.pdf`));
    fs.writeFileSync(path.join(outAbs, shownMarkOf(base)), JSON.stringify({ ...shown, mtimeMs }));
  } catch { /* then nothing is said about the PDF */ }
}

/** Marks that the last run of this document was a draft that owes a full one. */
const draftMarkOf = (base) => `.${base}.draft`;

const outsideLink = (link) => `Cannot typeset: ${link} is a symbolic link to a path outside the project. Delete it from the project's repository and pull, then typeset again.`;

/** The environment of the programs that typeset `body`'s document. */
function typesetEnv(body, job, absDir, outAbs, fromTop) {
  const home = path.dirname(body.rootFile || 'main.tex');
  let env = { ...process.env, ...sandbox.runEnv(job.runDir), ...sandbox.texmfVar(outAbs, body.engine === 'lualatex'), ...(fromTop ? topfolder.env(home) : {}), max_print_line: '10000' };
  if (body.accessible === true) env = access.settingsFirst(env, fromTop ? '.' : home, home);
  env.ALDINE_PROJECT_DIR = absDir; // latexminted.sh
  if (job.parDir) env.PAR_GLOBAL_TEMP = job.parDir;
  // whatever the service itself was started with: only the request decides the epoch
  delete env.SOURCE_DATE_EPOCH;
  delete env.FORCE_SOURCE_DATE;
  // XeTeX writes the minute of the typeset into the PDF, unless told to take this clock too
  if (body.fixedClock === true) env.FORCE_SOURCE_DATE = '1';
  // the dates and /ID pdfTeX and XeTeX write: an unchanged project gives the same PDF (FORCE_SOURCE_DATE
  // stays unset, so \today and \time are the typeset's own). LuaTeX takes \year, \today and \time
  // from SOURCE_DATE_EPOCH whatever FORCE_SOURCE_DATE says, so it does not get it.
  // fixedClock: a throwaway copy that is only compared with another one, whose dates nobody reads.
  if ((body.engine !== 'lualatex' || body.fixedClock === true) && Number.isInteger(body.sourceDateEpoch) && body.sourceDateEpoch > 0 && body.sourceDateEpoch < 2 ** 33) env.SOURCE_DATE_EPOCH = String(body.sourceDateEpoch);
  return env;
}

async function compileInner(body, job, until = Infinity) {
  const { projectDir, rootFile = 'main.tex', engine = 'pdf', haltOnError = false, draft = false } = body;
  const ephemeral = body.ephemeral === true;
  const absDir = projectRoot(projectDir);
  const badRoot = rootFileProblem(rootFile);
  if (badRoot) throw new Error(badRoot);
  if (!fs.existsSync(path.join(absDir, rootFile))) throw new Error(`root file not found: ${rootFile}`);
  // Before anything is written: the output directory itself may be a link.
  const outside = linkOutOfProject(absDir);
  if (outside) throw new Error(outsideLink(outside));

  // Root file may live in a subdirectory (e.g. paper/main.tex). -cd makes latexmk
  // chdir into that dir first, so \input{chapters/…}, \includegraphics, and bib
  // resolve relative to the main file — exactly like a local/Overleaf build. The
  // output dir is then relative to that subdir too. A document whose paths count
  // from the project's top folder runs there instead (topfolder.js).
  const rootDir = path.dirname(rootFile); // '.' when the root is top-level
  // Case-insensitive: the root picker accepts MAIN.TEX, and latexmk writes
  // MAIN.pdf for it; stripping only ".tex" would look for MAIN.TEX.pdf.
  const base = path.basename(rootFile).replace(/\.tex$/i, '');
  const outAbs = path.join(absDir, rootDir, OUT_SUBDIR);
  if (!ephemeral) await setAside(outAbs, base);
  const wasShown = readShown(outAbs, base);
  if (body.clean === true) await cleanOutput(absDir, rootDir, body.keepOthers === true ? base : undefined, [...keptOf(outAbs, base).map(({ kept }) => path.basename(kept)), ...(ephemeral ? [] : [shownMarkOf(base)])]);
  fs.mkdirSync(path.join(absDir, rootDir, OUT_SUBDIR), { recursive: true });
  keepOutOfGit(path.join(absDir, rootDir, OUT_SUBDIR));

  const engineFlag = engine === 'xelatex' ? '-pdfxe' : engine === 'lualatex' ? '-pdflua' : '-pdf';
  const mkArgs = (force, withFormat = usingFormat) => [
    // No rc file is read: not the system's or the user's, and not the
    // project's latexmkrc/.latexmkrc. An rc file is Perl that runs with this
    // service's own rights, outside shell_escape, openin_any and openout_any,
    // which bind TeX only. Every setting comes from this command line.
    '-norc',
    '-e', LATEXMK_ARGV,
    engineFlag,
    ...(force ? ['-g'] : []), // -g: run even if latexmk thinks it's up-to-date
    // Draft: one engine pass on the previous run's .aux/.bbl, no biber/bibtex.
    // latexmk's fdb still records what is out of date, so the next full run
    // picks up the reruns and the bibliography this one skipped.
    ...(draft ? ['-e', '$max_repeat=1; $bibtex_use=0;'] : []),
    '-interaction=nonstopmode',
    // Without -halt-on-error TeX runs to the end of the document and latexmk
    // still exits non-zero when errors occurred, so the caller gets a complete
    // PDF plus the error list (the default). With it, the run stops at the
    // first error and the PDF on disk is truncated at that page.
    //
    // -f is the other half of running to completion, and only nonstopmode
    // without it looks like it works: latexmk gives up after the pass that
    // errored ("Errors, so I did not complete making targets"), so bibtex and
    // the reruns that resolve citations and cross-references never happen. A
    // paper with one bad macro then renders every \cite as [?] and every
    // \ref as ??. latexmk still exits non-zero, so `ok` stays false.
    ...(haltOnError ? ['-halt-on-error'] : ['-f']),
    '-file-line-error',
    // no -no-shell-escape: the image sets texmf shell_escape=p (restricted),
    // so only whitelisted programs (epstopdf, kpsewhich, bibtex, …) run.
    '-synctex=1',
    ...(fromTop ? [] : ['-cd']), // chdir to the root file's directory before compiling
    `-outdir=${fromTop ? path.join(rootDir, OUT_SUBDIR) : OUT_SUBDIR}`,
    ...(withFormat ? pre.args : []),
    `./${rootFile}`, // never bare: a name starting with "-" must stay a file, not an option
  ];
  const rel = (f) => path.join(rootDir, OUT_SUBDIR, f); // path relative to the project dir
  const pdfPath = path.join(outAbs, `${base}.pdf`);
  const logPath = path.join(outAbs, `${base}.log`);
  const fdbPath = path.join(outAbs, `${base}.fdb_latexmk`);
  const readLog = (fallback) => { try { return readEnds(logPath); } catch { return fallback; } };

  // First pass without -g: latexmk skips work that is already up to date, so an
  // unchanged document "recompiles" in ~a second instead of a full rebuild.
  let fromTop = topfolder.runDir(outAbs, base, rootDir) !== rootDir;
  if (topfolder.wasCut(outAbs, base) || (fromTop && !topfolder.holds(outAbs, base, absDir))) {
    fromTop = false;
    topfolder.turnOff(outAbs, base);
    fs.rmSync(fdbPath, { force: true }); // its names count from the other folder
  }
  const cwd = () => path.join(absDir, fromTop ? '.' : rootDir);
  const prepare = () => preamble.prepare({ projectRoot: absDir, cwd: cwd(), outAbs, base, rootPath: path.join(absDir, rootFile), engine, env: fromTop ? topfolder.env(rootDir) : {} });
  let pre = await prepare();
  let usingFormat = pre.use;
  // The runs of one request share one time limit, or together they outlast the
  // proxy in front; what is left suffices for a document that did not change.
  // A run that gives way to the others has until its own end: with what they leave of the processor it is slow.
  const timeoutMs = job.behind ? Infinity : body.spentMs > 0 ? Math.min(TIMEOUT_MS, Math.max(TIMEOUT_MS - body.spentMs, 15_000)) : TIMEOUT_MS;
  // A run in the top folder and one after an outdated .bbl come on top of the
  // ordinary one, so from there on each gets what is left of the one limit, or
  // enough for a last look.
  let sharedSince = null;
  const limitMs = () => Math.max(1000, Math.min(until - Date.now(), sharedSince === null ? timeoutMs : Math.max(timeoutMs - (Date.now() - sharedSince), Math.min(15_000, timeoutMs / 8))));
  const latexmk = (force) => run(...sandbox.command('latexmk', mkArgs(force), { read: body.accessible === true ? [access.SETTINGS] : [], write: [absDir, ...(job.runDir ? [job.runDir] : [])] }), runOpts, limitMs(), job);
  const optsFor = (withFormat) => {
    const env = { ...typesetEnv(body, job, absDir, outAbs, fromTop), ...(withFormat ? pre.env : {}) };
    return { cwd: absDir, detached: true, env };
  };
  let runOpts = optsFor(usingFormat);
  // Freshness reference on the SAME filesystem clock as the outputs: a file
  // touched now. Comparing output mtimes against Date.now() needs slack for
  // coarse or skewed clocks, and that slack lets a run started right after
  // the last one mistake an untouched PDF for its own output.
  const sentinel = path.join(outAbs, '.aldine-run');
  fs.writeFileSync(sentinel, '');
  const freshSince = fs.statSync(sentinel).mtimeMs;
  // A draft's single pass leaves latexmk's fdb believing the files settled, so
  // the full run after one must force the cycle or it keeps the draft's ??.
  const draftMark = path.join(outAbs, draftMarkOf(base));
  const afterDraft = !draft && fs.existsSync(draftMark);
  // The previous run's thumbnail render reads the PDF this run rewrites.
  await thumbnail.cancel(outAbs, base);
  const t0 = Date.now();
  if (!usingFormat) record.forgetFormat(fdbPath, { cwd: cwd(), fmtDir: pre.fmtDir });
  let { code, out, timedOut } = await latexmk(afterDraft);
  // latexmk repeats a known failure without running TeX, and leaves the PDF as it was; an accessible copy needs one of this run
  if (body.accessible === true && code !== 0 && !timedOut && !job.stopped && fs.existsSync(pdfPath) && fs.statSync(pdfPath).mtimeMs < freshSince) ({ code, out, timedOut } = await latexmk(true));
  if (rootDir !== '.' && !fromTop && !timedOut && !job.stopped) {
    const { names, signs } = topfolder.wanted(absDir, topfolder.missing(outAbs, base, out));
    const runIn = async (top) => {
      fromTop = top;
      pre = await prepare();
      usingFormat = pre.use;
      runOpts = optsFor(usingFormat);
      fs.rmSync(fdbPath, { force: true });
      ({ code, out, timedOut } = await latexmk(true));
    };
    if (names.length && !topfolder.tried(outAbs, base, names)) {
      sharedSince = t0;
      topfolder.noteTrying(outAbs, base);
      await runIn(true);
      if (timedOut || job.stopped) { /* cut short: whether it helps is not known, and the next typeset starts as an ordinary one */ } else if (topfolder.worse(absDir, rootDir, names, topfolder.missing(outAbs, base))) {
        topfolder.noteTried(outAbs, base, names);
        await runIn(false);
      } else topfolder.turnOn(outAbs, base, signs);
    }
  }
  // \include{chapters/one} writes chapters/one.aux in the output folder, which
  // needs that folder there. latexmk before 4.88 makes it only when the log says
  // so with a leading `! `, which -file-line-error replaces with the place. A
  // later one makes it, but spends a pass on each folder, as TeX stops at the
  // first it lacks: a draft has none left, and a paper with several folders runs
  // out of them with no error in its last log, so the output of every pass is
  // read. The folders of the other .tex files are made with the ones it names.
  if (code !== 0 && !timedOut && !job.stopped) {
    const lacks = [...`${out}\n${readLog('')}`.matchAll(/: I can't write on file `"?([^`'"\n]+)\/[^/`'"\n]*\.aux"?'/g)].map((m) => path.join(outAbs, m[1])).filter((d) => d.startsWith(outAbs + path.sep));
    if (lacks.length) {
      let others = [];
      try { others = texFolders(cwd()); } catch { /* the ones TeX named are enough to go on */ }
      for (const d of new Set([...lacks, ...others.map((f) => path.join(outAbs, f))])) {
        try { fs.mkdirSync(d, { recursive: true }); } catch { /* TeX names what it cannot write */ }
      }
      if (lacks.some((d) => fs.existsSync(d) && fs.statSync(d).isDirectory())) {
        // what the failed run recorded: stopped or out of time, the next one leaves it, and the request after it would only repeat the failure
        fs.rmSync(fdbPath, { force: true });
        ({ code, out, timedOut } = await latexmk(true));
      }
    }
  }
  if (code === 0 && !timedOut && !fs.existsSync(pdfPath)) {
    // latexmk believed everything was current but the PDF is gone (cleaned
    // output dir / stale state) — force a real rebuild.
    ({ code, out, timedOut } = await latexmk(true));
  }
  // latexmk repeats a failure until a file it knows of changes. A package, a
  // font or an image that has been installed since, or that was asked for
  // without its extension, is none: it stays missing until the engine looks
  // again. xdvipdfmx leaves no log to tell its reason by, which is mostly a font.
  const repeated = out.match(/^\s*(pdflatex|xelatex|lualatex|xdvipdfmx)\b[^\n]*gave an error in previous/im);
  if (!timedOut && !job.stopped && repeated && (repeated[1] === 'xdvipdfmx' || missingInLog(readLog('')))) {
    ({ code, out, timedOut } = await latexmk(true));
  } else if (!draft && !timedOut && !job.stopped) {
    // The bibliography is looked up here first: these documents mostly
    // typeset, and must stay as quick as any while the file is still missing.
    let bibLog = '';
    try { bibLog = fs.readFileSync(path.join(outAbs, `${base}.blg`), 'utf8'); } catch { /* bibtex has not run */ }
    const names = missingBibFiles(out, bibLog);
    if (names.length) {
      const found = await run(...sandbox.command('kpsewhich', names, { write: [absDir, ...(job.runDir ? [job.runDir] : [])] }), { ...runOpts, cwd: cwd() }, 10_000, job);
      if (found.out.split('\n').some((l) => /\.(bib|bst)$/i.test(l.trim())) && !job.stopped) ({ code, out, timedOut } = await latexmk(true));
    }
  }
  // A main.bbl in the output folder is found before the paper's own. BibTeX made
  // it from a .bib that is gone, or that the paper no longer names: then the
  // paper's own counts, as in a folder where nothing was typeset yet.
  const madeBbl = path.join(outAbs, `${base}.bbl`);
  if (!timedOut && !job.stopped && fs.existsSync(madeBbl) && bblIsStale(outAbs, base, path.join(absDir, rootDir))) {
    fs.rmSync(madeBbl, { force: true });
    fs.rmSync(fdbPath, { force: true });
    sharedSince = t0;
    ({ code, out, timedOut } = await latexmk(true));
  }
  // Stale-aux recovery: if the package set changed (e.g. dropping biblatex, or
  // switching to a branch with another preamble), leftover .aux/.bcf artifacts
  // make an otherwise-valid document fail with an undefined-control-sequence
  // in the .aux (\abx@aux@…, \bibcite, …). TeX gives up at the 100th before it
  // writes a new .aux, so it would fail for good. Wipe the regenerable aux
  // files once and rebuild — the .aux is not source of truth.
  // The bare word "undefined" and a mention of the .aux are in nearly every
  // failing log; only an error located in the .aux/.bcf next to one of its own
  // macros, or at a command that begins its line there, is the stale-artifact
  // case: one inside a line came from the text (a caption) and would come
  // back. Otherwise every failing compile would pay a second full -g build
  // (each invocation is a complete multi-pass run under -f).
  const staleAux = (l) => /\.(aux|bcf):\d+:/i.test(l) && (/(\\abx@aux@|\\bibcite|\\@writefile)/.test(l)
    || /\.aux:(\d+): Undefined control sequence\.\r?\nl\.\1 \\[a-zA-Z@]+ *\r?\n/.test(l));
  if (code !== 0 && !timedOut && !job.stopped && staleAux(readLog(out))) {
    for (const ext of ['aux', 'bcf', 'bbl', 'blg', 'run.xml', 'toc', 'out', 'fls', 'fdb_latexmk']) {
      try { fs.rmSync(path.join(outAbs, `${base}.${ext}`), { force: true }); } catch { /* best effort */ }
    }
    ({ code, out, timedOut } = await latexmk(true));
  }
  // A run on a format nobody has vouched for yet that fails gets the plain
  // run: if that one succeeds, the format is what broke the document.
  const capped = (o) => draft && /Maximum runs of \S+ reached/i.test(o);
  let preambleCache = pre.status;
  if (usingFormat) {
    const formatOk = code === 0 || capped(out);
    if (!formatOk && !timedOut && !job.stopped && !pre.manifest.verified) {
      usingFormat = false;
      runOpts = optsFor(false);
      ({ code, out, timedOut } = await latexmk(true));
      const plainOk = code === 0 || capped(out);
      preamble.settle(pre, { formatOk, plainOk });
      preambleCache = 'fallback';
    } else {
      preamble.settle(pre, { formatOk, plainOk: false });
    }
  }
  const durationMs = Date.now() - t0;
  // From here on this service reads what the run left, unconfined. The run
  // itself cannot make a link; a pull that landed meanwhile can.
  const linked = linkOutOfProject(absDir);
  if (linked) throw new Error(outsideLink(linked));
  record.forgetChanged(fdbPath, { cwd: cwd(), projectRoot: absDir, outAbs, since: freshSince });
  let log = readLog(out);
  // A previous run's outputs stay on disk when this run fails, so existence
  // alone says nothing about which run wrote them. "Fresh" = written by this
  // run: mtime at or after the sentinel's (same clock, second granularity at
  // worst, and a write in the sentinel's own second still counts).
  const isFresh = (f) => { try { return fs.statSync(f).mtimeMs >= freshSince; } catch { return false; } };
  // Stopped before TeX wrote a line: the log on disk is the previous run's.
  if (job.stopped && !isFresh(logPath)) log = out;
  cutLog(logPath);
  const bibLogPath = path.join(outAbs, `${base}.blg`);
  const errors = parseLog(log);
  // This run's .blg, or an older one that latexmk still holds against the
  // document: latexmk does not re-run bibtex/biber until the .bib changes, and
  // until then reports "gave an error in previous invocation", whose located
  // errors are the ones in that older .blg. A stale .blg from a .bib the user
  // already fixed cannot reach here, because fixing the .bib re-runs the rule.
  // A run that died in the preamble never reached the bibliography step, so
  // the .blg on disk — whatever its mtime says on a coarse-clock volume — is
  // not this run's.
  const bibRuleFailed = /\b(bibtex|biber)\b[^\n]*gave an error/i.test(out);
  if (job.parError && /\bbiber\b/.test(out)) errors.push({ type: 'error', line: null, message: `Typesetting failed: biber cannot run in this compiler: ${job.parError}` });
  if (documentBodyReached(log) && (isFresh(bibLogPath) || bibRuleFailed)) {
    try { errors.push(...parseBibLog(fs.readFileSync(bibLogPath, 'utf8'))); } catch { /* unreadable is not an error */ }
  }
  // -file-line-error paths are relative to the compile dir (mostly the root
  // file's dir, thanks to -cd) — reduce in-project ones to project-relative paths so
  // the editor's error links and the AI-fix prompt name files the way the rest
  // of the app does. Installed .sty/.cls files stay as reported.
  for (const e of errors) {
    for (const key of ['ended', 'read']) {
      if (e[key] === undefined) continue;
      const abs = path.resolve(cwd(), e[key]);
      if (abs.startsWith(absDir + path.sep) && !abs.split(path.sep).includes(OUT_SUBDIR)) e[key] = path.relative(absDir, abs);
      else delete e[key];
    }
    if (typeof e.file !== 'string' || !e.file) continue;
    const abs = path.resolve(cwd(), e.file);
    if (abs === absDir || abs.startsWith(absDir + path.sep)) e.file = path.relative(absDir, abs);
    // An error inside a generated file (the .bbl bibtex just wrote, an .aux)
    // has a real line number in a file the user cannot open or fix. Say which
    // file it was and drop the link, so the row explains the fallout while the
    // .bib error above it stays the one to click.
    if (e.file.split(path.sep).includes(OUT_SUBDIR)) {
      e.message = `${path.basename(e.file)} (generated)${e.line != null ? ` line ${e.line}` : ''}: ${e.message}`;
      e.file = null;
      e.line = null;
    }
  }
  // One broken .bib entry makes every pass report the same generated-file error;
  // identical rows tell the user nothing the first one did not.
  const seen = new Set();
  const deduped = errors.filter((e) => {
    const key = `${e.type}\u0000${e.file ?? ''}\u0000${e.line ?? ''}\u0000${e.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  errors.length = 0;
  for (const e of deduped) errors.push(e);
  if (job.isEndless) errors.push({ type: 'error', line: null, message: 'Typesetting was stopped: TeX repeated its messages without end. The first problem in this list is mostly the reason.' });
  // A draft that stopped at its one pass exits non-zero with "Maximum runs"
  // although TeX itself succeeded; that is the draft working, not an error.
  const draftCapped = draft && /Maximum runs of \S+ reached/i.test(out) && !errors.some((e) => e.type === 'error');
  const ok = (code === 0 || draftCapped) && fs.existsSync(pdfPath);
  // A stop that came as the run finished cost nothing; the run stands.
  const stopped = job.stopped && !ok;
  // latexmk's word for a changed .bib or citation that the draft leaves alone
  const bibVetoed = /^Latexmk: Veto of running of '(?:bibtex|biber)/m.test(out) && record.bibsPresent(fdbPath, cwd());
  const needsFullRun = draft && ok && (draftCapped || bibVetoed || (isFresh(logPath) && DRAFT_RERUN_HINT.test(log)));
  if (needsFullRun) fs.writeFileSync(draftMark, '');
  else if (!draft && ok) fs.rmSync(draftMark, { force: true });
  // Never report a failure the user cannot read: a run that fails with nothing
  // in either log falls back to latexmk's own summary.
  if (!ok && !timedOut && !stopped && !errors.some((e) => e.type === 'error')) errors.push(...latexmkFailure(out));
  if (!ephemeral && !usingFormat && pre.status === 'miss' && !timedOut && !stopped && documentBodyReached(log)) preamble.scheduleBuild(pre);
  // The thumbnail follows the PDF pane: a run that went to the end of the
  // document and wrote a fresh PDF is shown even when it logged errors, so it
  // is rendered too. A run that halted, timed out or wrote nothing keeps the
  // previous image.
  // a PDF the engine finished: its header and an %%EOF at its end (a crashed engine, or TeX writing the file
  // itself through \openout, leaves something else)
  const finished = wellFormedPdf(pdfPath);
  const complete = finished && (ok || (!haltOnError && !timedOut && !stopped && isFresh(pdfPath) && !gaveUp(log)));
  if (complete && !ephemeral) thumbnail.schedule(outAbs, base);
  const pdfFresh = isFresh(pdfPath);
  if (!ephemeral) {
    // latexmk repeated a known failure without running TeX: the PDF belongs to the same sources as before
    const repeats = !ok && !isFresh(logPath) && !stopped && !timedOut && !!wasShown?.current;
    // no record: the PDF is of a service from before there was one, or TeX wrote it on a run that did not finish
    const before = { errors: wasShown ? wasShown.errors : null, current: (stopped || repeats) && !!wasShown?.current, ...(stopped ? { stopped: true } : {}), ...(wasShown?.kept && !repeats ? { kept: true } : {}) };
    if (complete && (ok || pdfFresh)) writeShown(outAbs, base, { errors: !ok, current: true });
    else if (!ok && (pdfFresh || !finished) && putBack(outAbs, base)) writeShown(outAbs, base, { ...before, kept: true });
    else if (!ok && !pdfFresh) {
      // TeX left the PDF alone but not the SyncTeX file, which belongs to it.
      putOne(keptOf(outAbs, base)[1]);
      writeShown(outAbs, base, before);
    } else if (finished && !stopped && !timedOut && !haltOnError) writeShown(outAbs, base, { errors: true, current: true }); // a first PDF that ends early
    dropKept(outAbs, base);
  }
  const shown = ephemeral ? null : readShown(outAbs, base);
  const synctexPath = path.join(absDir, rootDir, OUT_SUBDIR, `${base}.synctex.gz`);
  return {
    ok,
    timedOut,
    // ended because it repeated its messages without end
    ...(job.isEndless ? { isEndless: true } : {}),
    ...(stopped ? { stopped: true } : {}),
    exitCode: code,
    // paths relative to the project dir; the app server serves them
    pdf: fs.existsSync(pdfPath) ? rel(`${base}.pdf`) : null,
    pdfFresh: isFresh(pdfPath),
    // of which run the PDF on disk is, when that is known: one with errors, and whether it is of these sources
    ...(shown ? { pdfShown: shown } : {}),
    // the typeset went to the end and wrote a finished PDF: what the PDF check reads
    pdfComplete: complete,
    synctex: fs.existsSync(synctexPath) ? rel(`${base}.synctex.gz`) : null,
    synctexFresh: isFresh(synctexPath),
    log: clipLog(log),
    latexmkOutput: out.length > 20_000 ? out.slice(-20_000) : out,
    errors,
    durationMs,
    limitMs: TIMEOUT_MS,
    preambleCache,
    ...(draft ? { draft: true, needsFullRun } : {}),
    ...(topfolder.runDir(outAbs, base, rootDir) !== rootDir ? { fromTop: true } : {}), // paths in the source count from the project's top folder
  };
}

/**
 * Whether TeX broke off, so that the document ends early. pdfTeX and LuaTeX
 * then leave no PDF and say so; XeTeX closes its .xdv, which latexmk turns
 * into a PDF that looks finished.
 */
function gaveUp(log) {
  return /no output PDF file produced|No pages of output/i.test(log)
    || /^(?:! |[^\n:]*\.\w+:\d+: )\s*(?:Emergency stop|TeX capacity exceeded|==> Fatal error)/m.test(log)
    || /^\(That makes 100 errors/m.test(log);
}

/** Whether `file` starts with a PDF header and ends with an end-of-file marker in its last 1 KB. */
function wellFormedPdf(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(5);
    if (fs.readSync(fd, head, 0, 5, 0) !== 5 || head.toString('latin1') !== '%PDF-') return false;
    const n = Math.min(size, 1024);
    const tail = Buffer.alloc(n);
    fs.readSync(fd, tail, 0, n, size - n);
    return tail.includes('%%EOF');
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** SyncTeX forward (code->pdf) and inverse (pdf->code) lookups. */
async function synctex(body) {
  const { projectDir, rootFile = 'main.tex', direction, line, column = 0, page, x, y } = body;
  const absDir = projectRoot(projectDir);
  if (invalidRootFile(rootFile)) throw new Error('invalid rootFile');
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  if (direction === 'forward' ? !(Number.isInteger(line) && line >= 0 && Number.isInteger(column) && column >= 0) : !(Number.isInteger(page) && page > 0 && num(x) && num(y))) {
    throw new Error('invalid synctex position');
  }
  const rootDir = path.dirname(rootFile);
  const base = path.basename(rootFile).replace(/\.tex$/i, '');
  const pdf = path.join(rootDir, OUT_SUBDIR, `${base}.pdf`);
  const compileDir = path.join(absDir, topfolder.runDir(path.join(absDir, rootDir, OUT_SUBDIR), base, rootDir));
  const lookups = [];
  if (direction === 'forward') {
    // synctex records inputs as TeX opened them — relative to the compile dir
    // (mostly the root file's dir, thanks to latexmk -cd) — while the client names
    // files project-relative. The inverse direction undoes this below; mirror it.
    const input = path.relative(compileDir, path.join(absDir, body.file || rootFile)) || path.basename(rootFile);
    // one above that dir, or found along the search path, it knows by its whole path only
    for (const i of [...(input.startsWith('../') ? [] : [input]), `${compileDir}/${input}`]) lookups.push(['view', '-i', `${line}:${column}:${i}`, '-o', pdf]);
  } else {
    lookups.push(['edit', '-o', `${page}:${x}:${y}:${pdf}`]);
  }
  let out = '';
  for (const args of lookups) {
    ({ out } = await run(...sandbox.command('synctex', args, { read: [absDir] }), { cwd: absDir, detached: true }, 10_000));
    if (/^Page:/m.test(out)) break;
  }
  // parse "Page:1" / "x:..." / "Input:..." / "Line:..." records
  const records = [];
  let cur = null;
  for (const l of out.split('\n')) {
    const m = l.match(/^(Page|x|y|h|v|W|H|Input|Line|Column):(.*)$/);
    if (!m) continue;
    if (m[1] === 'Page' || m[1] === 'Input') { if (cur) records.push(cur); cur = {}; }
    if (cur) cur[m[1].toLowerCase()] = isNaN(Number(m[2])) ? m[2].trim() : Number(m[2]);
  }
  if (cur) records.push(cur);
  // Inverse lookups report the input as the compile dir + the path as TeX
  // opened it (e.g. …/paper/./chapters/ch1.tex — latexmk -cd runs in the root
  // file's dir). The un-normalized "/./" defeats suffix matching against
  // project paths, so reduce every in-project input to a clean project-relative
  // path; files outside the project (installed .sty/.cls) stay absolute.
  for (const r of records) {
    if (typeof r.input !== 'string' || !r.input) continue;
    const abs = path.resolve(compileDir, r.input);
    if (abs === absDir || abs.startsWith(absDir + path.sep)) r.input = path.relative(absDir, abs);
  }
  return { ok: true, records };
}

/** SyncTeX for points of a checked PDF, refused once the PDF on disk is another one. */
async function pdfCheckSources(body) {
  const absDir = projectRoot(body.projectDir);
  const { abs, st } = pdfcheck.pdfInProject(absDir, body.pdf);
  if (typeof body.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(body.sha256)) throw new Error('invalid sha256');
  const points = Array.isArray(body.points) ? body.points.slice(0, 300) : [];
  if (st.size > pdfcheck.CEILING.maxBytes) return { ok: true, sources: points.map(() => null) };
  const now = await new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(abs).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
  if (now !== body.sha256) return { ok: true, changed: true, sources: points.map(() => null) };
  const synctexAbs = abs.replace(/\.pdf$/i, '.synctex.gz');
  let fresh = false;
  try { fresh = fs.statSync(synctexAbs).mtimeMs >= st.mtimeMs - 5000; } catch { fresh = false; }
  if (!fresh) return { ok: true, sources: points.map(() => null) };
  const sources = [];
  const deadline = Date.now() + 30_000;
  for (const p of points) {
    const ok = p && Number.isInteger(p.page) && p.page > 0 && Number.isFinite(p.x) && Number.isFinite(p.y);
    if (!ok || Date.now() > deadline) { sources.push(null); continue; }
    try {
      const r = await synctex({ projectDir: body.projectDir, rootFile: body.rootFile, direction: 'inverse', page: p.page, x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 });
      const rec = r.records.find((x) => typeof x.input === 'string' && Number.isInteger(x.line) && x.line > 0);
      sources.push(rec ? { file: rec.input, line: rec.line } : null);
    } catch { sources.push(null); }
  }
  return { ok: true, sources };
}

/** One text file as the editor holds it, JSON escapes included. */
const LIVE_BODY_MAX = 64 * 1024 * 1024;

const pagePair = (v) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n > 0) && v[0] <= v[1] ? v : undefined);

/** /live/open, /live/edit, /live/look (live.js). */
function liveRequest(url, body, res) {
  const absDir = projectRoot(body.projectDir);
  const { rootFile = 'main.tex' } = body;
  const bad = rootFileProblem(rootFile);
  if (bad) throw new Error(bad);
  if (url === '/live/open') {
    const engine = body.engine === undefined || body.engine === 'pdf' ? 'pdflatex' : body.engine;
    if (!live.ENGINES.includes(engine)) throw new Error('Live pages need pdfLaTeX, LuaLaTeX or XeLaTeX.');
    if (!fs.existsSync(path.join(absDir, rootFile))) throw new Error(`root file not found: ${rootFile}`);
    const outside = linkOutOfProject(absDir);
    if (outside) throw new Error(outsideLink(outside));
    if (!live.status().available) throw new Error(`Live pages are not available: ${live.status().error}`);
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.flushHeaders();
    res.socket?.setNoDelay(true);
    live.open({ absDir, rootFile, engine, rev: Number.isInteger(body.rev) ? body.rev : 0, look: pagePair(body.look?.pages) }, res);
    return;
  }
  const session = live.find(absDir, rootFile);
  if (!session) throw new Error('This document is not live.');
  if (body.file !== undefined && (typeof body.file !== 'string' || body.file.includes('\0') || ['', '.'].includes(path.normalize(body.file || '.').replace(/\/+$/, '')) || path.isAbsolute(body.file) || path.normalize(body.file).split(path.sep).includes('..'))) throw new Error('Invalid file.');
  const file = body.file === undefined ? undefined : path.normalize(body.file);
  if (url === '/live/edit') {
    if (file === undefined || !Number.isInteger(body.rev)) throw new Error('Invalid edit.');
    const { rev, text, was, from, to, put } = body;
    if (typeof text !== 'string' && !(typeof put === 'string' && [was, from, to].every(Number.isInteger) && from >= 0 && from <= to && to <= was)) throw new Error('Invalid edit.');
    session.edit(typeof text === 'string' ? { rev, file, text } : { rev, file, was, from, to, put }).then((ok) => json(res, ok ? 200 : 409, { ok }));
    return;
  } else session.looks({ pages: pagePair(body.pages), file, at: Number.isInteger(body.at) ? body.at : 0 });
  json(res, 200, { ok: true });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true, texlive, thumbnails: thumbnail.rendererName(), latexindent: formatter.info(), pdfCheck: await pdfcheck.info(), biber, sandbox: sandbox.status(), live: live.status(), accessible: access.info() });
  if (req.method === 'GET' && (req.url === '/catalog' || req.url.startsWith('/catalog?'))) {
    return getCatalog().then((c) => json(res, 200, c), (err) => json(res, 500, { ok: false, error: String(err && err.message || err) }));
  }

  if (req.method === 'POST' && req.url === '/format') {
    // JSON escapes at most double a text of tabs and newlines; past that the
    // body is no file that could be formatted, and it is not read further.
    const limit = formatter.MAX_BYTES * 2 + 4096;
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', (d) => {
      if (over) return;
      size += d.length;
      if (size > limit) { over = true; chunks.length = 0; return; }
      chunks.push(d);
    });
    req.on('end', async () => {
      if (over) return json(res, 200, { ok: false, reason: 'too-large', error: formatter.sizeLimit() });
      try {
        json(res, 200, await formatter.format(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')));
      } catch (err) {
        json(res, 400, { ok: false, reason: 'invalid', error: String(err && err.message || err) });
      }
    });
    return;
  }

  if (req.method === 'POST' && req.url === '/latexdiff') {
    let raw = '';
    let over = false;
    req.on('data', (d) => { if (over) return; raw += d; if (raw.length > 64 * 1024) { over = true; raw = ''; } });
    req.on('end', async () => {
      if (over) return json(res, 400, { ok: false, reason: 'invalid', error: 'request too large' });
      try {
        json(res, 200, await latexdiff.diff(JSON.parse(raw || '{}'), projectRoot));
      } catch (err) {
        json(res, 400, { ok: false, reason: 'invalid', error: String(err && err.message || err) });
      }
    });
    return;
  }

  if (req.method === 'POST' && (req.url === '/pdf-check' || req.url === '/pdf-check/synctex')) {
    let raw = '';
    let over = false;
    req.on('data', (d) => { if (over) return; raw += d; if (raw.length > 256 * 1024) { over = true; raw = ''; } });
    req.on('end', async () => {
      if (over) return json(res, 400, { ok: false, error: 'request too large' });
      try {
        const body = JSON.parse(raw || '{}');
        json(res, 200, req.url === '/pdf-check' ? await pdfcheck.check(projectRoot(body.projectDir), body) : await pdfCheckSources(body));
      } catch (err) {
        json(res, 400, { ok: false, error: String(err && err.message || err) });
      }
    });
    return;
  }

  if (req.method === 'POST' && ['/live/open', '/live/edit', '/live/look'].includes(req.url)) {
    const chunks = [];
    let size = 0;
    req.on('data', (d) => { size += d.length; if (size <= LIVE_BODY_MAX) chunks.push(d); });
    req.on('end', () => {
      if (size > LIVE_BODY_MAX) return json(res, 400, { ok: false, error: 'request too large' });
      try {
        liveRequest(req.url, JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'), res);
      } catch (err) {
        if (!res.headersSent) json(res, 400, { ok: false, error: String(err && err.message || err) });
        else res.end();
      }
    });
    return;
  }

  if (req.method === 'POST' && ['/compile', '/synctex', '/stop', '/accessible'].includes(req.url)) {
    // The app sends a handful of short fields; a body past this is no request of its.
    let raw = '';
    let over = false;
    req.on('data', (d) => { if (over) return; raw += d; if (raw.length > 64 * 1024) { over = true; raw = ''; } });
    req.on('end', async () => {
      if (over) return json(res, 400, { ok: false, error: 'request too large' });
      try {
        const body = JSON.parse(raw || '{}');
        const result = req.url === '/compile' ? await compile(body).then((r) => { if (body.ephemeral !== true) live.find(projectRoot(body.projectDir), body.rootFile ?? 'main.tex')?.compiled(); return r; })
          : req.url === '/accessible' ? await whileAsked(res, body, () => keptAlive(res, accessible(body)))
          : req.url === '/stop' ? { ok: true, stopped: stopJobs(projectRoot(body.projectDir)) }
          : await synctex(body);
        json(res, 200, result);
      } catch (err) {
        json(res, 400, { ok: false, error: String(err && err.message || err) });
      }
    });
    return;
  }
  json(res, 404, { ok: false, error: 'not found' });
});

// The log parsers are pure and worth testing without a TeX Live image; the
// server only starts when this file is run directly (the image's CMD).
module.exports = { LATEXMK_ARGV, wellFormedPdf, parseLog, parseBibLog, latexmkFailure, invalidRootFile, documentBodyReached, clipLog, preambleIdle: preamble.idle, thumbnailsIdle: thumbnail.idle };

if (require.main === module) {
  biber = parcache.probe(PAR_SHARED);
  sandbox.sweepRuns();
  const confined = sandbox.status();
  if (!confined.available) console.warn(`[compiler] WARNING: ${sandbox.warning(confined)}`);
  if (!biber.available) console.warn(`[compiler] WARNING: biber cannot run, biblatex documents will fail: ${biber.error}`);
  Promise.allSettled([probeTexLive(), thumbnail.probe(), formatter.probe(), pdfcheck.probeGs()]).then(() => {
    const li = formatter.info();
    // All interfaces in the image (COMPILER_BIND=0.0.0.0, the app reaches it
    // over the compose network); loopback when run from a checkout, so a
    // development machine does not offer an unauthenticated compiler to its LAN.
    server.listen(PORT, process.env.COMPILER_BIND || '127.0.0.1', () => console.log(`[compiler] listening on :${PORT}, data=${DATA_DIR}, texlive=${texlive.release} (${texlive.scheme}), thumbnails=${thumbnail.rendererName()}, sandbox=${confined.available ? 'landlock' : 'none'}, latexindent=${li.available ? li.version : `none (${li.error})`}`));
    sandbox.warmFonts();
  });
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { live.endAll(); process.exit(0); });
}
