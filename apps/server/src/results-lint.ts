import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { readSettled } from './rewriting.js';
import { flushBranchDocs, docView } from './collab.js';
import { guessRoot } from './root.js';
import { FENCE, cells, closesFence, isSeparator, memoryWarnings, tooLong, type MemoryWarning } from './memory-lint.js';

/**
 * Read-only checks that tie the text to RESULTS.md (docs/RESULTS.md): every
 * figure has a row, every \result{key} has a value, every output named
 * exists and matches its Output SHA-256, and outputs or checksums an
 * assistant changed are pointed out. They run only when the project has
 * RESULTS.md at its root; nothing here writes, commits or blocks.
 */

export const RESULTS_FILE = 'RESULTS.md';
/** Where aldine-results.sty reads values from without file=, relative to the root file's folder; then FLAT_VALUES_FILE. */
export const VALUES_FILE = 'results/values.tex';
export const FLAT_VALUES_FILE = 'values.tex';

/** .tex files read per answer, the size past which one is not read, and the bytes read in all. */
const TEX_FILES_MAX = 400;
const TEX_BYTES_MAX = 2 * 1024 * 1024;
const TEX_TOTAL_MAX = 8 * 1024 * 1024;
/** Figures, result uses and RESULTS rows checked per answer; past these the rest is not. */
export const GRAPHICS_MAX = 5000;
export const RESULT_USES_MAX = 20000;
export const ROWS_MAX = 5000;
/** A path, key or option list longer than this is not one: the scan moves on. */
const ARG_MAX = 1000;
/** A \resultdef value longer than this is not read. */
const VALUE_MAX = 2000;
/** One output is hashed only up to this size; one answer hashes at most HASH_BUDGET bytes that are not cached. */
export const HASH_BYTES_MAX = 256 * 1024 * 1024;
export const HASH_BUDGET = 512 * 1024 * 1024;
const HASH_CACHE_MAX = 4000;
/** Agent commits whose parent RESULTS.md is read, per answer. */
const CHECKSUM_COMMITS_MAX = 20;

/** The extensions pdfLaTeX's graphicx tries, in its order (as the editor's figureFile). */
const GRAPHIC_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.PDF', '.PNG', '.JPG', '.JPEG', '.eps'];
const HEX64 = /^[0-9a-fA-F]{64}$/;

// ---------------------------------------------------------------- TeX scan

export interface TexScan {
  graphics: { line: number; target: string }[];
  /** \result and \resultvalue uses. */
  results: { line: number; key: string }[];
  /** \resultdef lines in file order, a key defined twice listed twice. */
  defs: { line: number; key: string; value: string }[];
  graphicspath: string[];
  /** The values file named by \usepackage[file=…]{aldine-results} or \resultsfile{…}, '' when none. */
  valuesFile: string;
}

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 64;
const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'Verbatim', 'lstlisting', 'minted', 'comment']);
/** A key as aldine-results.sty reads it: blanks dropped. */
export const resultKeyOf = (raw: string) => raw.replace(/\s+/g, '');

/**
 * \includegraphics targets, \result keys, \resultdef values, \graphicspath
 * folders and the values file option of one file. One pass over the text
 * that reads comments, \verb and verbatim environments as TeX does, with
 * bounded look-ahead per command that never reads a character twice:
 * linear in the file, whatever its lines look like.
 */
export function scanTex(src: string): TexScan {
  const out: TexScan = { graphics: [], results: [], defs: [], graphicspath: [], valuesFile: '' };
  const starts: number[] = [0];
  for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) starts.push(i + 1);
  const lineAt = (pos: number) => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
  const skipSpace = (p: number) => { while (p < src.length && /\s/.test(src[p])) p++; return p; };
  /**
   * `{...}` at p, at most `max` long: [content, end], or the index the look
   * stopped at (the caller resumes there). `plain`: a name or a path, where
   * a backslash or a % ends the look at once. `percentIsChar`: a
   * \resultdef value, where the package reads % as a character.
   */
  const group = (p: number, max: number, plain: boolean, percentIsChar = false): [string, number] | number => {
    if (src[p] !== '{') return p;
    let depth = 0;
    const lim = Math.min(src.length, p + max + 2);
    for (let i = p; i < lim; i++) {
      const c = src[i];
      if (c === '\\') { if (plain) return i; i++; continue; }
      if (c === '%' && !percentIsChar) {
        if (plain) return i;
        const nl = src.indexOf('\n', i);
        if (nl < 0 || nl >= lim) return lim;
        i = nl;
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return [src.slice(p + 1, i), i + 1];
    }
    return lim;
  };
  /** `[...]` at p (braces inside may hold `]`): [content, end], or where the look stopped. */
  const optional = (p: number): [string, number] | number => {
    if (src[p] !== '[') return p;
    let depth = 0;
    const lim = Math.min(src.length, p + ARG_MAX);
    for (let i = p + 1; i < lim; i++) {
      const c = src[i];
      if (c === '\\') { i++; continue; }
      if (c === '%') return i;
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === ']' && depth <= 0) return [src.slice(p + 1, i), i + 1];
    }
    return lim;
  };
  const after = (r: [string, number] | number, from: number) => (typeof r === 'number' ? Math.max(from, r) : r[1]);
  const special = /[\\%]/g;
  for (let i = 0; i < src.length;) {
    special.lastIndex = i;
    const m = special.exec(src);
    if (!m) break;
    i = m.index;
    if (src[i] === '%') {
      const nl = src.indexOf('\n', i);
      i = nl < 0 ? src.length : nl + 1;
      continue;
    }
    let j = i + 1;
    while (j < src.length && isLetter(src.charCodeAt(j))) j++;
    if (j === i + 1) { i += 2; continue; } // a control symbol: \\, \%, \{ …
    const name = src.slice(i + 1, j);
    const at = i;
    i = j;
    if (name === 'verb') {
      const delim = src[j];
      if (delim && !/[\s*a-zA-Z]/.test(delim)) { const end = src.indexOf(delim, j + 1); i = end < 0 ? src.length : end + 1; }
      continue;
    }
    if (name === 'begin') {
      const env = group(skipSpace(j), 40, true);
      if (typeof env === 'number') { i = Math.max(i, env); continue; }
      const e = env[0].trim();
      if (VERBATIM_ENVS.has(e)) {
        const end = src.indexOf(`\\end{${e}}`, env[1]);
        i = end < 0 ? src.length : end + 1;
      } else i = env[1];
      continue;
    }
    if (name === 'includegraphics') {
      let p = j;
      if (src[p] === '*') p++;
      const o1 = optional(skipSpace(p));
      if (typeof o1 === 'number' && o1 !== skipSpace(p)) { i = Math.max(i, o1); continue; }
      p = typeof o1 === 'number' ? o1 : o1[1];
      const o2 = optional(skipSpace(p));
      if (typeof o2 === 'number' && o2 !== skipSpace(p)) { i = Math.max(i, o2); continue; }
      p = typeof o2 === 'number' ? o2 : o2[1];
      const arg = group(skipSpace(p), ARG_MAX, true);
      if (typeof arg !== 'number' && arg[0].trim()) out.graphics.push({ line: lineAt(at), target: arg[0].trim() });
      i = after(arg, i);
      continue;
    }
    if (name === 'result' || name === 'resultvalue') {
      const arg = group(skipSpace(j), ARG_MAX, true);
      if (typeof arg !== 'number' && resultKeyOf(arg[0])) out.results.push({ line: lineAt(at), key: resultKeyOf(arg[0]) });
      i = after(arg, i);
      continue;
    }
    if (name === 'resultdef') {
      const opt = optional(skipSpace(j));
      const k0 = typeof opt === 'number' ? opt : opt[1];
      if (typeof opt === 'number' && opt !== skipSpace(j)) { i = Math.max(i, opt); continue; }
      const key = group(skipSpace(k0), ARG_MAX, true);
      if (typeof key === 'number') { i = Math.max(i, key); continue; }
      const value = group(skipSpace(key[1]), VALUE_MAX, false, true);
      if (typeof value === 'number') { i = Math.max(key[1], value); continue; }
      if (resultKeyOf(key[0])) out.defs.push({ line: lineAt(at), key: resultKeyOf(key[0]), value: value[0] });
      i = value[1];
      continue;
    }
    if (name === 'resultsfile') {
      const arg = group(skipSpace(j), ARG_MAX, true);
      if (typeof arg !== 'number' && arg[0].trim()) out.valuesFile = arg[0].trim();
      i = after(arg, i);
      continue;
    }
    if (name === 'usepackage' || name === 'RequirePackage') {
      const opt = optional(skipSpace(j));
      if (typeof opt === 'number' && opt !== skipSpace(j)) { i = Math.max(i, opt); continue; }
      const p = typeof opt === 'number' ? opt : opt[1];
      const arg = group(skipSpace(p), ARG_MAX, true);
      if (typeof arg !== 'number' && typeof opt !== 'number' && arg[0].split(',').some((n) => n.trim() === 'aldine-results')) {
        for (const o of opt[0].split(',')) {
          const eq = o.indexOf('=');
          if (eq > 0 && o.slice(0, eq).trim() === 'file' && o.slice(eq + 1).trim()) out.valuesFile = o.slice(eq + 1).trim();
        }
      }
      i = after(arg, i);
      continue;
    }
    if (name === 'graphicspath') {
      const arg = group(skipSpace(j), ARG_MAX, true);
      if (typeof arg === 'number') { i = Math.max(i, arg); continue; }
      for (let k = 0; k < arg[0].length;) {
        const open = arg[0].indexOf('{', k);
        if (open < 0) break;
        const close = arg[0].indexOf('}', open);
        if (close < 0) break;
        const dir = arg[0].slice(open + 1, close).trim();
        if (dir) out.graphicspath.push(dir);
        k = close + 1;
      }
      i = arg[1];
    }
  }
  return out;
}

// ---------------------------------------------------------------- RESULTS.md

export interface ResultsRow {
  line: number;
  /** Project-relative paths the Output cell names. */
  outputs: string[];
  /** The Output SHA-256 cell as written, '' when the table has none or it is empty. */
  sha: string;
  /** Every 64-hex checksum in the row (Output SHA-256 and Raw data alike). */
  checksums: string[];
}

/** `./a/b` → `a/b`, `a/../b` → `b`; a path out of the project is ''. */
export function normalPath(p: string): string {
  const out: string[] = [];
  for (const seg of p.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { if (!out.length) return ''; out.pop(); } else out.push(seg);
  }
  return out.join('/');
}

const PATH_TOKEN = /^[\w.\/+-]+$/;
const HAS_EXT = /\.[A-Za-z0-9]{1,8}$/;

/**
 * The file paths an Output cell names: what is in backticks when it has
 * any, else markdown link targets, else the words that look like a path
 * with an extension. "Table 2" names none.
 */
export function outputPaths(cell: string): string[] {
  const spans: string[] = [];
  for (let k = cell.indexOf('`'); k >= 0;) {
    const end = cell.indexOf('`', k + 1);
    if (end < 0) break;
    spans.push(cell.slice(k + 1, end));
    k = cell.indexOf('`', end + 1);
  }
  if (!spans.length) {
    for (let k = cell.indexOf(']('); k >= 0; k = cell.indexOf('](', k + 2)) {
      const end = cell.indexOf(')', k + 2);
      if (end > k) spans.push(cell.slice(k + 2, end));
    }
  }
  const words = spans.length ? spans.flatMap((s) => s.split(/[\s,;]+/)) : cell.split(/[\s,;]+/);
  const out = new Set<string>();
  for (const w0 of words) {
    if (w0.length > 300) continue;
    const w = w0.replace(/^[("'<]+/, '').replace(/[)"'>:.]+$/, '');
    if (!w || w.includes('://') || !PATH_TOKEN.test(w) || !HAS_EXT.test(w)) continue;
    const p = normalPath(w);
    if (p) out.add(p);
  }
  return [...out];
}

/** The rows of every table in RESULTS.md that has an Output column, at most ROWS_MAX. */
export function resultsRows(text: string): ResultsRow[] {
  const lines = text.split('\n');
  const rows: ResultsRow[] = [];
  let cols: { output: number; sha: number } | null = null;
  let fence: string | null = null;
  for (let i = 0; i < lines.length && rows.length < ROWS_MAX; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) { if (closesFence(l, f, fence)) fence = null; continue; }
    if (f) { fence = f[1]; cols = null; continue; }
    if (tooLong(l) || !/^\s*\|/.test(l)) { cols = null; continue; }
    if (isSeparator(l)) continue;
    const row = cells(l);
    if (!cols && i + 1 < lines.length && !tooLong(lines[i + 1]) && isSeparator(lines[i + 1])) {
      const output = row.findIndex((c) => /^output$/i.test(c));
      cols = output < 0 ? null : { output, sha: row.findIndex((c) => /^output sha-?256$/i.test(c)) };
      continue;
    }
    if (!cols || row.every((c) => !c)) continue;
    const sha = cols.sha >= 0 ? (row[cols.sha] ?? '').replace(/`/g, '').trim() : '';
    const checksums = row.flatMap((c) => c.split(/[^0-9a-fA-F]+/).filter((w) => HEX64.test(w)).map((w) => w.toLowerCase()));
    rows.push({ line: i + 1, outputs: outputPaths(row[cols.output] ?? ''), sha, checksums });
  }
  return rows;
}

// ---------------------------------------------------------------- hashing

interface HashKey { size: number; mtimeMs: number; ctimeMs: number; ino: number }
const hashes = new Map<string, HashKey & { hash: string }>();
const hashing = new Map<string, Promise<string>>();
const sameFile = (a: HashKey, b: HashKey) => a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.ino === b.ino;

export type HashResult = { hash: string } | { tooLarge: true } | { overBudget: true };

/**
 * SHA-256 of a file, kept while its size, mtime, ctime and inode stay. A
 * file past HASH_BYTES_MAX is not read; one that would take `budget` (the
 * bytes the caller may still read, decremented here) below zero is not
 * read either. Concurrent callers for one file share one read.
 */
export async function sha256Of(abs: string, budget: { left: number } = { left: HASH_BUDGET }): Promise<HashResult> {
  const st = await fs.promises.stat(abs);
  if (st.size > HASH_BYTES_MAX) return { tooLarge: true };
  const key: HashKey = { size: st.size, mtimeMs: st.mtimeMs, ctimeMs: st.ctimeMs, ino: st.ino };
  const hit = hashes.get(abs);
  if (hit && sameFile(hit, key)) return { hash: hit.hash };
  const id = `${abs}\0${key.size}\0${key.mtimeMs}\0${key.ctimeMs}\0${key.ino}`;
  let running = hashing.get(id);
  if (!running) {
    if (budget.left < st.size) return { overBudget: true };
    budget.left -= st.size;
    running = new Promise<string>((resolve, reject) => {
      const h = crypto.createHash('sha256');
      fs.createReadStream(abs).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
    }).finally(() => hashing.delete(id));
    hashing.set(id, running);
  }
  const hash = await running;
  hashes.delete(abs);
  hashes.set(abs, { ...key, hash });
  if (hashes.size > HASH_CACHE_MAX) hashes.delete(hashes.keys().next().value!);
  return { hash };
}

// ---------------------------------------------------------------- checks

const by = (client?: string) => (client ? `an assistant (${client})` : 'an assistant');
const short = (hash: string) => hash.slice(0, 7);

export interface ResultsInput {
  /** .tex files by project path. */
  tex: Map<string, string>;
  /** RESULTS.md text. */
  results: string;
  /** The root file ('' when the branch has none). */
  rootFile: string;
  /** The project's files. */
  files: Set<string>;
}

const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const join = (dir: string, p: string) => normalPath(dir ? `${dir}/${p}` : p);
const stripExt = (p: string) => p.replace(HAS_EXT, '');
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

/** Where a graphic or an output path may be: from the root file's folder first, then from the project root. */
function candidates(rootDir: string, p: string): string[] {
  return [...new Set([join(rootDir, p), normalPath(p)].filter(Boolean))];
}

/**
 * The project file \includegraphics{target} typesets, as graphicx finds it:
 * each \graphicspath folder, the name as written, then with each extension
 * (also for a name with a dot in it, `acc_0.5`); null when there is none.
 */
export function graphicFile(target: string, rootDir: string, graphicspath: string[], exists: (p: string) => boolean): string | null {
  for (const dir of ['', ...graphicspath]) {
    for (const base of candidates(rootDir, dir ? `${dir.replace(/\/?$/, '/')}${target}` : target)) {
      if (exists(base)) return base;
      for (const e of GRAPHIC_EXTS) if (exists(base + e)) return base + e;
    }
  }
  return null;
}

/** Lookups built once per answer: every check below is a few map reads. */
class Index {
  readonly outputs = new Set<string>();
  readonly outputsNoExt = new Set<string>();
  /** Outputs written as a bare file name, and those names without extension. */
  readonly bare = new Set<string>();
  readonly bareNoExt = new Set<string>();
  /** Project files by file name: the one file a bare output name means. */
  private readonly byName = new Map<string, string | null>();

  constructor(readonly files: Set<string>, readonly rootDir: string, outputs: Iterable<string>) {
    for (const f of files) {
      const n = baseName(f);
      this.byName.set(n, this.byName.has(n) ? null : f);
    }
    for (const o of outputs) {
      this.outputs.add(o);
      this.outputsNoExt.add(stripExt(o));
      if (!o.includes('/')) { this.bare.add(o); this.bareNoExt.add(stripExt(o)); }
    }
  }

  /** The project file an output path means; a bare file name, the one file of that name anywhere. */
  outputFile(o: string): string | null {
    const hit = candidates(this.rootDir, o).find((c) => this.files.has(c));
    if (hit || o.includes('/')) return hit ?? null;
    return this.byName.get(o) ?? null;
  }

  /** Whether some row names the figure: its file, the path from the root file's folder, or the file name. */
  named(file: string | null, target: string): boolean {
    const forms = new Set<string>();
    for (const p of file ? [file] : [...candidates(this.rootDir, target), normalPath(target)]) {
      if (!p) continue;
      forms.add(p);
      if (this.rootDir && p.startsWith(`${this.rootDir}/`)) forms.add(p.slice(this.rootDir.length + 1));
    }
    for (const f of forms) {
      if (this.outputs.has(f) || this.bare.has(baseName(f))) return true;
      // a row naming the figure as written, without the extension graphicx found
      if (!file && (this.outputsNoExt.has(f) || this.bareNoExt.has(baseName(f)))) return true;
      if (file && (this.outputs.has(stripExt(f)) || this.bare.has(stripExt(baseName(f))))) return true;
    }
    return false;
  }
}

/** The values file the package reads: file= or \resultsfile, else results/values.tex, else values.tex (from the root file's folder). */
export function valuesFileOf(configured: string, rootDir: string, files: Set<string>): string {
  if (configured) return join(rootDir, configured);
  const nested = join(rootDir, VALUES_FILE);
  const flat = join(rootDir, FLAT_VALUES_FILE);
  return !files.has(nested) && files.has(flat) ? flat : nested;
}

/** The text checks (R16.2): figures without a row, results without a value, outputs that do not exist. */
export function lintResultsText(input: ResultsInput): MemoryWarning[] {
  const out: MemoryWarning[] = [];
  const rootDir = dirOf(input.rootFile);
  const rows = resultsRows(input.results);
  const index = new Index(input.files, rootDir, rows.flatMap((r) => r.outputs));
  const scans = new Map([...input.tex].map(([p, t]) => [p, scanTex(t)]));
  const graphicspath = [...new Set([...scans.values()].flatMap((s) => s.graphicspath))];
  const root = scans.get(input.rootFile);
  const valuesPath = valuesFileOf(root?.valuesFile ?? '', rootDir, input.files);
  const haveValues = input.files.has(valuesPath);
  // the package reads definitions from the values file; one written in the document itself counts too
  const defs = new Set<string>();
  for (const f of [valuesPath, input.rootFile]) {
    const seen = new Map<string, number>();
    for (const d of scans.get(f)?.defs ?? []) {
      defs.add(d.key);
      const first = seen.get(d.key);
      if (first !== undefined && f === valuesPath) out.push({ path: f, line: d.line, message: `Result “${d.key}” is defined twice (also line ${first}): the last value counts` });
      else seen.set(d.key, d.line);
    }
  }
  let graphics = 0;
  let uses = 0;
  for (const [file, scan] of scans) {
    for (const g of scan.graphics) {
      if (++graphics > GRAPHICS_MAX) break;
      const found = graphicFile(g.target, rootDir, graphicspath, (p) => input.files.has(p));
      if (!index.named(found, g.target)) {
        out.push({ path: file, line: g.line, message: `Figure ${found ?? g.target} has no row in RESULTS.md: add the script or command that makes it` });
      }
    }
    for (const r of scan.results) {
      if (++uses > RESULT_USES_MAX) break;
      if (defs.has(r.key)) continue;
      out.push({ path: file, line: r.line, message: haveValues
        ? `Result “${r.key}” is not defined in ${valuesPath}: run the script that writes it, or check the key`
        : `Result “${r.key}” has no value: ${valuesPath} does not exist yet; run the script that writes it` });
    }
  }
  for (const row of rows) {
    for (const o of row.outputs) {
      if (!index.outputFile(o)) out.push({ path: RESULTS_FILE, line: row.line, message: `Output ${o} is not in the project: make it, or fix the path` });
    }
    if (row.sha && !HEX64.test(row.sha)) out.push({ path: RESULTS_FILE, line: row.line, message: 'This Output SHA-256 is not a checksum: write the 64 characters `shasum -a 256 <file>` prints' });
  }
  return out;
}

const utf8 = new TextDecoder();

function readText(projectId: string, branch: string, rel: string): string | null {
  try { return docView(utf8.decode(store.readFile(projectId, branch, rel))).text; } catch { return null; }
}

/** Git answers that only change with the branch head (and, for blame, the file's text), kept per project and branch. */
const gitMemo = new Map<string, { key: string; value: Promise<unknown> }>();
const GIT_MEMO_MAX = 200;
function memo<T>(slot: string, key: string, make: () => Promise<T>): Promise<T> {
  const hit = gitMemo.get(slot);
  if (hit && hit.key === key) return hit.value as Promise<T>;
  const value = make();
  value.catch(() => { if (gitMemo.get(slot)?.value === value) gitMemo.delete(slot); });
  gitMemo.delete(slot);
  gitMemo.set(slot, { key, value });
  if (gitMemo.size > GIT_MEMO_MAX) gitMemo.delete(gitMemo.keys().next().value!);
  return value;
}
/** A commit's parent's RESULTS.md never changes: kept by commit. */
const parentTexts = new Map<string, Promise<string | null>>();

/** All results warnings for the branch (R16.2–R16.4), in file order; none without RESULTS.md. Flushes open documents unless `flush` is false. */
export async function resultsWarnings(projectId: string, branch: string, { flush = true }: { flush?: boolean } = {}): Promise<MemoryWarning[]> {
  if (flush) flushBranchDocs(projectId, branch);
  if (!store.fileExists(projectId, branch, RESULTS_FILE)) return [];
  const results = readText(projectId, branch, RESULTS_FILE);
  if (results === null) return [];
  const listing = store.listFiles(projectId, branch).filter((e) => e.type === 'file');
  const files = new Set(listing.map((e) => e.path));
  const tex = new Map<string, string>();
  const raw: Record<string, Buffer> = {};
  let bytes = 0;
  for (const e of listing) {
    if (tex.size >= TEX_FILES_MAX) break;
    const size = e.size ?? 0;
    if (!/\.tex$/i.test(e.path) || size > TEX_BYTES_MAX || bytes + size > TEX_TOTAL_MAX) continue;
    const t = readText(projectId, branch, e.path);
    if (t === null) continue;
    bytes += size;
    tex.set(e.path, t);
    raw[e.path] = Buffer.from(t);
  }
  // the root compile would use: the named one, else the one a typeset run picks
  const named = await store.readMeta(projectId).then((m) => m.rootFile || '', () => '');
  const rootFile = named || guessRoot(raw) || '';
  const rootDir = dirOf(rootFile);
  const out = lintResultsText({ tex, results, rootFile, files });
  const rows = resultsRows(results);
  const index = new Index(files, rootDir, []);

  // R16.3: an output whose bytes no longer match its row
  const base = store.branchDir(projectId, branch);
  const budget = { left: HASH_BUDGET };
  const current = new Map<number, string>();
  let skipped = 0;
  for (const row of rows) {
    if (!HEX64.test(row.sha) || row.outputs.length !== 1) continue;
    const file = index.outputFile(row.outputs[0]);
    if (!file) continue;
    const got = await sha256Of(path.join(base, file), budget).catch(() => null);
    if (!got) continue;
    if ('tooLarge' in got) out.push({ path: RESULTS_FILE, line: row.line, message: `${file} is over ${HASH_BYTES_MAX / 1024 / 1024} MB: its checksum is not checked here` });
    else if ('overBudget' in got) skipped++;
    else {
      current.set(row.line, got.hash);
      if (got.hash !== row.sha.toLowerCase()) out.push({ path: RESULTS_FILE, line: row.line, message: `${file} no longer matches its Output SHA-256: rerun its script and update the checksum, or find out what changed it` });
    }
  }
  if (skipped) out.push({ path: RESULTS_FILE, line: 1, message: `${skipped} checksum${skipped === 1 ? ' was' : 's were'} not checked this time: more than ${HASH_BUDGET / 1024 / 1024} MB of changed outputs; they are checked on the next look` });

  // R16.4: outputs and checksums last changed in an assistant's commit
  const head = await gitops.branchHead(projectId, branch);
  const outFiles = new Map<string, number>();
  for (const row of rows) for (const o of row.outputs) {
    const file = index.outputFile(o);
    if (file && !outFiles.has(file)) outFiles.set(file, row.line);
  }
  const wanted = [...outFiles.keys()].sort();
  let changes = new Map<string, gitops.PathChange>();
  if (wanted.length > gitops.LAST_CHANGE_PATHS) {
    out.push({ path: RESULTS_FILE, line: 1, message: `Assistant changes to outputs were not checked: RESULTS.md names more than ${gitops.LAST_CHANGE_PATHS} files` });
  } else if (wanted.length) {
    try {
      changes = await memo(`${projectId}\0${branch}\0changes`, `${head}\0${wanted.join('\0')}`, () => gitops.lastChanges(projectId, branch, wanted));
    } catch {
      out.push({ path: RESULTS_FILE, line: 1, message: 'Assistant changes to outputs could not be read from the history this time' });
    }
  }
  const agentRows = [...outFiles].filter(([file]) => gitops.isAgentAuthor(changes.get(file)?.author));
  const withSums = rows.filter((r) => r.checksums.length);
  const lineCount = results.split('\n').length;
  const blame = agentRows.length || withSums.length
    ? await memo(`${projectId}\0${branch}\0blame`, `${head}\0${crypto.createHash('sha1').update(results).digest('hex')}`,
      () => gitops.blameFile(projectId, branch, RESULTS_FILE, lineCount, { ignoreMoves: true }))
    : [];
  const rowAt = new Map(rows.map((r) => [r.line, r]));
  for (const [file, line] of agentRows) {
    const c = changes.get(file)!;
    // a person who committed this row after the assistant's change, with a checksum that matches the file, has checked it
    const b = blame[line - 1];
    const row = rowAt.get(line);
    if (b?.committed && !gitops.isAgentAuthor(b.author) && row && HEX64.test(row.sha) && current.get(line) === row.sha.toLowerCase()
      && b.hash !== c.hash && await gitops.isAncestor(projectId, c.hash, b.hash)) continue;
    out.push({ path: RESULTS_FILE, line, message: `${file} was last changed by ${by(c.client)} in ${short(c.hash)}: check it came from its script` });
  }
  const parentText = (hash: string, budgetLeft: { n: number }): Promise<string | null> => {
    const id = `${projectId}\0${hash}`;
    let p = parentTexts.get(id);
    if (!p) {
      if (budgetLeft.n-- <= 0) return Promise.resolve(null);
      p = gitops.firstParent(projectId, hash).then(async (parent) => (parent ? (await gitops.fileAtCommit(projectId, parent, RESULTS_FILE)).content ?? '' : ''));
      p.catch(() => parentTexts.delete(id));
      parentTexts.set(id, p);
      if (parentTexts.size > GIT_MEMO_MAX) parentTexts.delete(parentTexts.keys().next().value!);
    }
    return p;
  };
  const commitsLeft = { n: CHECKSUM_COMMITS_MAX };
  for (const row of withSums) {
    const b = blame[row.line - 1];
    if (!b?.committed || !gitops.isAgentAuthor(b.author)) continue;
    const before = await parentText(b.hash, commitsLeft).catch(() => null);
    if (before === null) continue;
    const prior = before.toLowerCase();
    if (row.checksums.some((h) => !prior.includes(h))) out.push({ path: RESULTS_FILE, line: row.line, message: `A checksum in this row was written by ${by(b.client)} in ${short(b.hash)}: check it against the file yourself` });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}

/** The editor's warnings for a branch: the memory files and the results checks, open documents flushed once. */
export async function lintWarnings(projectId: string, branch: string): Promise<MemoryWarning[]> {
  return readSettled(projectId, branch, async () => {
    flushBranchDocs(projectId, branch);
    return [...await memoryWarnings(projectId, branch, { flush: false }), ...await resultsWarnings(projectId, branch, { flush: false })];
  });
}
