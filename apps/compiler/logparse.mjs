// Reading what TeX and the bibliography tools wrote: errors and warnings with
// their file and line. Strings in, plain objects out, and nothing of Node or
// of a browser in between: the compiler (server.js), the app server and the
// web app (apps/web/src/browsertex) all load this one file, so a log reads
// the same wherever TeX ran.

// What TeX and the bibliography packages print when a pass left references,
// citations or the bibliography behind the source: a draft run then owes a full one.
export const DRAFT_RERUN_HINT = /Rerun to get|Label\(s\) may have changed|Please \(?re\)?run (Biber|BibTeX)|rerun LaTeX/i;

const LOG_MAX = 200_000;
const LOG_HEAD = 20_000;

/**
 * The log as the app keeps it. The head names the engine, the format and the
 * packages loaded; the tail has the last error and the page count. A log
 * over LOG_MAX loses its middle, cut at line ends.
 */
export function clipLog(log) {
  if (log.length <= LOG_MAX) return log;
  const headEnd = log.lastIndexOf('\n', LOG_HEAD);
  const head = log.slice(0, headEnd > 0 ? headEnd : LOG_HEAD);
  const tailStart = log.indexOf('\n', log.length - (LOG_MAX - LOG_HEAD));
  const tail = log.slice(tailStart >= 0 ? tailStart + 1 : log.length - (LOG_MAX - LOG_HEAD));
  const cut = log.length - head.length - tail.length;
  return `${head}\n[… ${Math.ceil(cut / 1000)} KB of the log left out …]\n${tail}`;
}

/**
 * Rows of each type (error, warning, typesetting) parseLog returns at most:
 * past this many, a log has nothing more anyone reads. Each type has its own
 * count, so thousands of bad boxes never push out the error after them.
 */
const MAX_LOG_ROWS = 2000;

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
  return {
    /** The innermost open file, or null. */
    current() {
      for (let k = stack.length - 1; k >= 0; k--) if (stack[k]) return stack[k];
      return null;
    },
    scan(line) {
      for (let c = 0; c < line.length; c++) {
        const ch = line[c];
        if (ch === ')') { stack.pop(); continue; }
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
export function parseLog(log) {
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
    // -file-line-error format: ./main.tex:31: Undefined control sequence.
    const fle = fileLineError(line);
    if (fle) {
      let message = fle[3] || 'LaTeX error';
      // the offending token often follows on the next lines (e.g. "\thisisnotacommand")
      const next = (lines[i + 1] || '').trim();
      if (message && next.startsWith('\\') && !next.startsWith('\\l.')) message += ` — ${next}`;
      const ctx = errorContext(lines, i);
      if (ctx.token && /^Undefined control sequence/.test(message) && !message.includes(' — ')) message += ` — ${ctx.token}`;
      add({ type: 'error', file: fle[1], line: Number(fle[2]), message, ...(ctx.context ? { context: ctx.context } : {}) });
      quoteContext(i);
      continue;
    }
    // ! LaTeX Error / ! Undefined control sequence, followed by l.<n>
    if (line.startsWith('!')) {
      let message = line.replace(/^!\s*/, '');
      const ctx = errorContext(lines, i);
      if (ctx.token && /^Undefined control sequence/.test(message)) message += ` — ${ctx.token}`;
      add({ type: 'error', ...(file && ctx.line != null ? { file } : {}), line: ctx.line, message, ...(ctx.context ? { context: ctx.context } : {}) });
      quoteContext(i);
      continue;
    } else if (/^(LaTeX|Package|Class) .*Warning/.test(line)) {
      let message = line;
      const m = line.match(/on input line (\d+)/) || (lines[i + 1] || '').match(/on input line (\d+)/);
      add({ type: 'warning', ...(file && m ? { file } : {}), line: m ? Number(m[1]) : null, message: message.trim() });
    } else if (/^Missing character: There is no /.test(line)) {
      // XeLaTeX and LuaLaTeX leave out a character the font lacks and only log it, once per occurrence
      const m = line.match(/^Missing character: There is no (\S+) \((?:U\+|")([0-9A-Fa-f]+)\) in font /);
      if (!m) continue;
      const rest = line.slice(m[0].length).trimEnd().replace(/!$/, '');
      if (!rest) continue;
      const font = rest.replace(/^\[([^\]]+)\].*$/, '$1');
      const message = `Missing character: There is no ${m[1]} (U+${m[2].toUpperCase().padStart(4, '0')}) in font ${font}`;
      if (missing.has(message)) continue;
      missing.add(message);
      add({ type: 'warning', line: null, message });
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
export function parseBibLog(log) {
  const errors = [];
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
    // biber: "[0] ... ERROR - Cannot find 'refs.bib'!"
    const biber = line.match(/\b(ERROR|WARN) - (.*\S)/);
    if (biber) {
      // biber reads a re-encoded copy of each .bib and names that copy:
      // "BibTeX subsystem: /tmp/biber_tmp_X/refs.bib_123.utf8, line 16,
      // warning: undefined macro "June"". The copy's name is the .bib's name
      // (folder dropped) and the line is the .bib's own.
      const at = biber[2].match(/(?:^|[\/\\\s])([^\/\\\s]+\.bib)\S*, line (\d+)/);
      errors.push({ type: biber[1] === 'ERROR' ? 'error' : 'warning', ...(at ? { file: at[1], line: Number(at[2]) } : { line: null }), message: `Biber: ${biber[2].trim()}` });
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
export function documentBodyReached(log) {
  return /^\\openout\d+ = /m.test(log);
}

// ---- a run of TeX in a browser ----

// A browser's log is whatever its sender wrote: before it is parsed anywhere
// but in that browser, it is cut to what a real run can produce (the engine
// is started with max_print_line=10000).
const MAX_LOG_CHARS = 8 * 1024 * 1024;
const MAX_LOG_LINES = 200_000;
const MAX_LINE_CHARS = 10_000;
const MAX_ROWS = 2_000;

export function boundLog(log) {
  const lines = (log.length > MAX_LOG_CHARS ? log.slice(0, MAX_LOG_CHARS) : log).split('\n', MAX_LOG_LINES);
  for (let i = 0; i < lines.length; i++) if (lines[i].length > MAX_LINE_CHARS) lines[i] = lines[i].slice(0, MAX_LINE_CHARS);
  return lines.join('\n');
}

/** "a/b/../c" and "./c" as a path from the top; null when it climbs out. */
function normalize(rel) {
  const out = [];
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg !== '..') { out.push(seg); continue; }
    if (!out.length) return null;
    out.pop();
  }
  return out.join('/');
}

/**
 * TeX names the files it read relative to the root file's directory; the
 * editor wants them relative to the project, and an error inside generated
 * output is no place the user can go (as the compiler reports it).
 */
export function projectRelative(errors, rootDir) {
  for (const e of errors) {
    if (typeof e.file !== 'string' || !e.file || e.file.startsWith('/')) continue;
    const rel = normalize(rootDir ? `${rootDir}/${e.file}` : e.file);
    if (!rel) continue;
    e.file = rel;
    if (rel.split('/').includes('.aldine-out')) {
      e.message = `${rel.slice(rel.lastIndexOf('/') + 1)} (generated)${e.line != null ? ` line ${e.line}` : ''}: ${e.message}`;
      e.file = null;
      e.line = null;
    }
  }
  const seen = new Set();
  return errors.filter((e) => {
    const key = `${e.type}\u0000${e.file ?? ''}\u0000${e.line ?? ''}\u0000${e.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The number of pages TeX says it wrote, or null. The last such line wins (a
 * rerun logs several). TeX wraps log lines, so "(N pages" may sit on the
 * next one.
 */
export function pagesWritten(log) {
  const tail = log.length > 65_536 ? log.slice(-65_536) : log;
  let pages = null;
  for (const m of tail.matchAll(/Output written on [^\n]*?(?:\n[^\n]*?)?\(\n?(\d+)[ \n]pages?/g)) pages = Number(m[1]);
  return pages;
}

/**
 * The rows, verdict, page count and clipped log of a run, as the compiler
 * reports its own: the tab that ran it reads them from this, and so does the
 * server for a run a tab publishes.
 */
export function readRun({ log: raw, blg, rootFile, exitCode, pdf, draft }) {
  const at = rootFile.lastIndexOf('/');
  const log = boundLog(raw);
  const errors = parseLog(log);
  if (blg && documentBodyReached(log)) errors.push(...parseBibLog(boundLog(blg)));
  const rows = projectRelative(errors, at < 0 ? '' : rootFile.slice(0, at)).slice(0, MAX_ROWS);
  const ok = exitCode === 0 && pdf;
  if (!ok && !rows.some((e) => e.type === 'error')) {
    rows.push({ type: 'error', line: null, message: pdf ? `TeX stopped with exit code ${exitCode}` : 'TeX produced no PDF — see the log for why' });
  }
  const pages = ok ? pagesWritten(log) : null;
  return { ok, errors: rows, log: clipLog(log), ...(pages !== null ? { pages } : {}), ...(draft ? { needsFullRun: ok && DRAFT_RERUN_HINT.test(log) } : {}) };
}
