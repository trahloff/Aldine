/**
 * POST /latexdiff: a marked-up document of the changes between two copies of
 * a project that the app wrote into one directory under DATA_DIR.
 *
 *   { projectDir, old, new, out, added?: 'underline' | 'bold', deleted?: 'struck' | 'hidden' } ->
 *     { ok: true } | { ok: false, reason, error }
 *   reason: 'unavailable' | 'invalid' | 'busy' | 'timeout' | 'failed'
 *
 * `old`, `new` and `out` are paths inside projectDir. latexdiff reads the two
 * files and nothing else: the app flattens each version itself, because
 * --flatten would follow \input paths out of the project, and TeX's read
 * restrictions do not bind latexdiff. The answer is written to `out`; the
 * app then typesets `out` like any document.
 * --encoding is always given: without it latexdiff needs Encode::Locale for
 * some options, and the project's bytes are taken as UTF-8 either way. The
 * request picks only the two styles below; no option of latexdiff's own
 * reaches its command line.
 *
 * In a table, a rule or a \multicolumn has to be the first thing after a row
 * or column ends. latexdiff puts its begin and end markers there, and with
 * graphicx loaded those run an assignment, which opens the cell: "Misplaced
 * \noalign". Deleted rows run into the next one. repairTables corrects both.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const sandbox = require('./sandbox.js');

const TIMEOUT_MS = Number(process.env.LATEXDIFF_TIMEOUT_MS || 120_000);
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_LATEXDIFFS || 2);
/** latexdiff's answer is the document twice over at most; past this it is killed. */
const MAX_OUT = Number(process.env.LATEXDIFF_MAX_BYTES || 64 * 1024 * 1024);

/** latexdiff defines its macros with \providecommand, so these, set first, win. */
const ADDED = {
  underline: '\\providecommand{\\DIFadd}[1]{{\\protect\\color{blue}\\uwave{#1}}}',
  bold: '\\providecommand{\\DIFadd}[1]{{\\protect\\color{blue}\\textbf{#1}}}',
};
const DELETED = {
  struck: '\\providecommand{\\DIFdel}[1]{{\\protect\\color{red}\\sout{#1}}}',
  hidden: '\\providecommand{\\DIFdel}[1]{}\n\\providecommand{\\DIFdelincludegraphics}[2][]{}',
};
const MARKER = '%DIF PREAMBLE EXTENSION ADDED BY LATEXDIFF';

const RULE = 'hline|hhline|cline|firsthline|lasthline|Xhline|Xcline|hdashline|cdashline|toprule|midrule|bottomrule|cmidrule|specialrule|addlinespace|morecmidrules';
/** What must open a table's row or cell; what comes before it there may only expand to nothing. */
const OPENS_CELL = new RegExp(String.raw`\\(?:${RULE}|multicolumn|noalign|omit|rowcolor|arrayrulecolor|endhead|endfirsthead|endfoot|endlastfoot)(?![A-Za-z@])`, 'y');
const MARK = String.raw`\\DIF(?:add|del)(?:begin|end)(?:FL)?(?![A-Za-z@])`;
const MARKERS = new RegExp(String.raw`${MARK}(?:\s+|%DIF[^\n]*\n|${MARK})*`, 'g');
/** One rule with its arguments and the blanks after it, at the start of a text. */
const ONE_RULE = new RegExp(String.raw`^\\(?:${RULE})(?![A-Za-z@])(?:\([^()\n]*\)|\[[^\]\n]*\]|\{[^{}\n]*\})*\s*`);
/** Code that ends where a table's row starts: after a row's end, or after a rule. */
const AT_ROW_START = new RegExp(String.raw`(?:\\\\\*?(?:\[[^\]\n]*\])?|\\tabularnewline|\\(?:${RULE})(?![A-Za-z@])(?:\([^()\n]*\)|\[[^\]\n]*\]|\{[^{}\n]*\})*)$`);
const DELETED_BLOCK = /\\DIFdelbegin(FL)?(?![A-Za-z@])((?:(?!\\DIFnomark)[^])*?)\\DIFdelend(?:FL)?(?![A-Za-z@])/g;
const TABLE = /(\\begin\{(tabular\*?|tabularx|longtable|array)\}\s*(?:\[[^\]\n]*\]\s*)?(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+)((?:(?!\\begin\{(?:tabular\*?|tabularx|longtable|array)\})[^])*?)(\\end\{\2\})/g;

/** A deleted source line latexdiff kept as a comment: only its row and column ends. */
const cellEnds = (source) => (source.match(/\\\\|\\[A-Za-z@]+|\\[^]|&/g) || []).filter((t) => t === '&' || t === '\\\\');
const columnEnds = (code) => code.split(/\\\\|\\tabularnewline/).map((row) => cellEnds(row).length);
const withoutComments = (code) => code.replace(/(?<!\\)((?:\\\\)*)%[^\n]*\n?/g, '$1');

/** Whether a row starts right after `code`, the table's text so far. */
function atRowStart(code) {
  const tail = code.length > 4000 ? code.slice(code.indexOf('\n', code.length - 4000) + 1) : code;
  const end = withoutComments(tail).replace(new RegExp(`${MARK}|\\\\DIFnomark`, 'g'), '').trimEnd();
  return end ? AT_ROW_START.test(end) : tail.length === code.length;
}

/**
 * Deleted rows of a table. latexdiff keeps their words and comments their &
 * and \\ out, so all of them land in the first cell of the next row, and a
 * rule after them is no longer at a row's start. A block that is whole rows
 * gets its cells back, as long as the table has that many columns; with
 * deletions hidden it may only expand to nothing. When the block is only the
 * start of a row, a rule after it goes in front of it.
 */
function deletedRows(body, hidden) {
  const columns = Math.max(...columnEnds(withoutComments(body.replace(DELETED_BLOCK, ''))));
  return body.replace(DELETED_BLOCK, (block, fl = '', inner, at) => {
    if (!atRowStart(body.slice(0, at))) return block;
    const gone = [...inner.matchAll(/%DIFDELCMD < ([^\n]*)/g)].map((m) => m[1].replace(/%%%\s*$/, '')).join('\n');
    let last = gone.trimEnd();
    for (let m; (m = new RegExp(String.raw`(?:^|\s)\\(?:${RULE})(?![A-Za-z@])[^\n&]*$`).exec(last)) && !/\\\\/.test(m[0]);) last = last.slice(0, m.index).trimEnd();
    if (!AT_ROW_START.test(last) || !last.includes('\\\\') || Math.max(...columnEnds(gone)) > columns) return block;
    const picture = inner.includes('\\includegraphics');
    if (hidden) return picture ? block : block.replace(/\\DIFdelbegin(?:FL)?/, '\\DIFnomark');
    const rows = inner.replace(/%DIFDELCMD < ([^\n]*)/g, (line, source) => cellEnds(source.replace(/%%%\s*$/, ''))
      .map((t) => (t === '&' && picture ? `&\\DIFdelbegin${fl} ` : t)).join('') + '%');
    return `\\DIFdelbegin${fl}${rows}\\DIFnomark`;
  });
}

/** Rules that follow the deleted start of a row, moved in front of it. */
function rulesFirst(body) {
  const after = new RegExp(String.raw`^((?:\s+|%DIF[^\n]*\n|${MARK})*)`);
  let out = '';
  let rest = body;
  for (let m; (m = new RegExp(DELETED_BLOCK.source).exec(rest));) {
    out += rest.slice(0, m.index);
    rest = rest.slice(m.index + m[0].length);
    const words = withoutComments(m[2]).trim();
    const gap = after.exec(rest)[1];
    let rules = '';
    let tail = rest.slice(gap.length);
    if (words && !AT_ROW_START.test(words) && atRowStart(out)) {
      for (let r; (r = ONE_RULE.exec(tail)); tail = tail.slice(r[0].length)) rules += r[0];
    }
    if (rules) { out += `${rules.trimEnd()}\n`; rest = gap + tail; }
    out += m[0];
  }
  return out + rest;
}

/** latexdiff's answer with its tables put right: deletedRows, rulesFirst, and no marker that runs before a rule or a \multicolumn. */
function repairTables(text, hidden) {
  const from = text.indexOf('\\begin{document}');
  if (from < 0) return text;
  const tables = text.slice(from).replace(TABLE, (all, begin, _env, body, end) => begin + rulesFirst(deletedRows(body, hidden)) + end);
  return text.slice(0, from) + tables.replace(MARKERS, (run, at, body) => {
    OPENS_CELL.lastIndex = at + run.length;
    if (!OPENS_CELL.test(body)) return run;
    // comment lines hold deleted source, markers included: only code lines change
    return run.replace(new RegExp(String.raw`%DIF[^\n]*|${MARK}`, 'g'), (m) => (m[0] === '%' ? m : '\\DIFnomark'));
  });
}

let running = 0;

/** The style lines go right after latexdiff's own marker, before its definitions. */
function applyStyle(text, added = 'underline', deleted = 'struck') {
  const at = text.indexOf(MARKER);
  if (at < 0) return null;
  const end = text.indexOf('\n', at);
  const lines = ['\\RequirePackage[normalem]{ulem}', '\\RequirePackage{color}', '\\providecommand{\\DIFnomark}{}', ADDED[added], DELETED[deleted]]
    .map((l) => l.split('\n').map((x) => `${x} %DIF PREAMBLE`).join('\n'));
  return repairTables(`${text.slice(0, end + 1)}${lines.join('\n')}\n${text.slice(end + 1)}`, deleted === 'hidden');
}

/** A path inside dir, or null. */
function inside(dir, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return null;
  const abs = path.resolve(dir, rel);
  return abs.startsWith(dir + path.sep) ? abs : null;
}

function runLatexdiff(args, cwd) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(...sandbox.command('latexdiff', args, { read: [cwd] }), { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, LC_ALL: 'C.UTF-8', LANG: 'C.UTF-8' } });
    } catch (err) { resolve({ code: -2, out: Buffer.alloc(0), err: String(err) }); return; }
    const chunks = [];
    let size = 0;
    let err = '';
    let killed = null;
    const kill = (why) => { killed = why; try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} } };
    const timer = setTimeout(() => kill('timeout'), TIMEOUT_MS);
    child.stdout.on('data', (d) => { size += d.length; if (size > MAX_OUT) { if (!killed) kill('too-large'); return; } chunks.push(d); });
    child.stderr.on('data', (d) => { if (err.length < 16_384) err += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: -2, out: Buffer.alloc(0), err: String(e), killed }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out: Buffer.concat(chunks), err, killed }); });
  });
}

/** The first line of latexdiff's complaint a person can act on. */
function firstComplaint(err) {
  const line = err.split('\n').map((l) => l.trim()).find((l) => l && !/^WARNING|^\s*In many cases|^\s*This often indicates/i.test(l));
  return line ? line.slice(0, 300) : 'latexdiff stopped without saying why';
}

async function diff(body, projectRoot) {
  let dir;
  try { dir = projectRoot(body && body.projectDir); } catch (err) { return { ok: false, reason: 'invalid', error: String(err.message || err) }; }
  const oldAbs = inside(dir, body.old);
  const newAbs = inside(dir, body.new);
  const outAbs = inside(dir, body.out);
  if (!oldAbs || !newAbs || !outAbs || !/\.tex$/i.test(outAbs)) return { ok: false, reason: 'invalid', error: 'old, new and out must be paths inside projectDir, out a .tex file' };
  const added = body.added === undefined ? 'underline' : body.added;
  const deleted = body.deleted === undefined ? 'struck' : body.deleted;
  if (!Object.hasOwn(ADDED, added) || !Object.hasOwn(DELETED, deleted)) return { ok: false, reason: 'invalid', error: 'unknown style' };
  if (running >= MAX_CONCURRENT) return { ok: false, reason: 'busy', error: 'Too many comparisons at once; try again in a moment' };
  running++;
  try {
    // ./ in front: a name starting with "-" stays a file, not an option
    const args = ['--encoding=utf8', '--type=UNDERLINE', `./${path.relative(dir, oldAbs)}`, `./${path.relative(dir, newAbs)}`];
    const r = await runLatexdiff(args, dir);
    if (r.code === -2 && /ENOENT/.test(r.err)) return { ok: false, reason: 'unavailable', error: 'latexdiff is not installed in the typesetting service' };
    if (r.killed === 'timeout') return { ok: false, reason: 'timeout', error: `Comparing the two versions took longer than ${Math.round(TIMEOUT_MS / 1000)} seconds` };
    if (r.killed === 'too-large') return { ok: false, reason: 'failed', error: 'The marked-up document grew too large' };
    if (r.code !== 0) return { ok: false, reason: 'failed', error: firstComplaint(r.err.split(dir + path.sep).join('')) };
    const styled = applyStyle(r.out.toString('utf8'), added, deleted);
    if (styled === null) return { ok: false, reason: 'failed', error: 'latexdiff found no \\begin{document} to mark up' };
    fs.mkdirSync(path.dirname(outAbs), { recursive: true });
    fs.writeFileSync(outAbs, styled);
    return { ok: true };
  } finally {
    running--;
  }
}

module.exports = { diff, applyStyle, repairTables, inside, firstComplaint };
