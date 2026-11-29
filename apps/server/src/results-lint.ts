import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { flushBranchDocs, docView } from './collab.js';
import { FENCE, cells, closesFence, isSeparator, tooLong, type MemoryWarning } from './memory-lint.js';

/**
 * Read-only checks that tie the text to RESULTS.md (docs/RESULTS.md): every
 * figure has a row, every \result{key} has a value, every output named
 * exists and matches its Output SHA-256, and outputs or checksums an
 * assistant changed are pointed out. They run only when the project has
 * RESULTS.md at its root; nothing here writes, commits or blocks.
 */

export const RESULTS_FILE = 'RESULTS.md';
/** Where aldine-results.sty reads values from, relative to the root file's folder. */
export const VALUES_FILE = 'results/values.tex';

/** .tex files read per answer, and the size past which one is not read. */
const TEX_FILES_MAX = 400;
const TEX_BYTES_MAX = 2 * 1024 * 1024;
/** A path, key or option list longer than this is not one: the scan moves on. */
const ARG_MAX = 1000;
/** A \resultdef value longer than this is not read. */
const VALUE_MAX = 2000;
/** Outputs hashed per answer at most this large; a hash is kept per path while size and mtime stay. */
export const HASH_BYTES_MAX = 256 * 1024 * 1024;
const HASH_CACHE_MAX = 4000;
/** Agent commits whose parent RESULTS.md is read, per answer. */
const CHECKSUM_COMMITS_MAX = 20;

/** The extensions pdfLaTeX's graphicx tries for a name written without one, in its order (as the editor's figureFile). */
const GRAPHIC_EXTS = ['.pdf', '.png', '.jpg', '.jpeg', '.PDF', '.PNG', '.JPG', '.JPEG', '.eps'];
const HEX64 = /^[0-9a-fA-F]{64}$/;

type Found = Omit<MemoryWarning, 'path'>;

// ---------------------------------------------------------------- TeX scan

export interface TexScan {
  graphics: { line: number; target: string }[];
  results: { line: number; key: string }[];
  defs: Map<string, { line: number; value: string }>;
  graphicspath: string[];
}

/** `text` with comments blanked out (newlines kept, so offsets keep their lines). */
function withoutComments(text: string): string {
  let out = '';
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 92 /* \ */) { i++; continue; }
    if (c !== 37 /* % */) continue;
    const nl = text.indexOf('\n', i);
    out += text.slice(from, i);
    from = i = nl < 0 ? text.length : nl;
  }
  return out + text.slice(from);
}

const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 64;
const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'Verbatim', 'lstlisting', 'minted', 'comment']);

/**
 * \includegraphics targets, \result keys, \resultdef values and the
 * \graphicspath folders of one file. One pass with bounded look-ahead per
 * command: linear in the file, whatever its lines look like.
 */
export function scanTex(text: string): TexScan {
  const src = withoutComments(text);
  const out: TexScan = { graphics: [], results: [], defs: new Map(), graphicspath: [] };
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
   * stopped at (the caller resumes there, so nothing is read twice). `plain`:
   * a name or a path, where a backslash ends the look at once.
   */
  const group = (p: number, max: number, plain: boolean): [string, number] | number => {
    if (src[p] !== '{') return p;
    let depth = 0;
    const lim = Math.min(src.length, p + max + 2);
    for (let i = p; i < lim; i++) {
      const c = src[i];
      if (c === '\\') { if (plain) return i; i++; continue; }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return [src.slice(p + 1, i), i + 1];
    }
    return lim;
  };
  /** `[...]` at p (braces inside may hold `]`): the index after it, or where the look stopped. */
  const optional = (p: number): number => {
    if (src[p] !== '[') return p;
    let depth = 0;
    const lim = Math.min(src.length, p + ARG_MAX);
    for (let i = p + 1; i < lim; i++) {
      const c = src[i];
      if (c === '\\') { i++; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === ']' && depth <= 0) return i + 1;
    }
    return lim;
  };
  for (let i = src.indexOf('\\'); i >= 0 && i < src.length; i = src.indexOf('\\', i)) {
    let j = i + 1;
    while (j < src.length && isLetter(src.charCodeAt(j))) j++;
    if (j === i + 1) { i += 2; continue; } // a control symbol: \\, \%, \{ …
    const name = src.slice(i + 1, j);
    const at = i;
    i = j;
    if (name === 'verb') {
      const delim = src[j];
      if (delim && !/[\s*]/.test(delim)) { const end = src.indexOf(delim, j + 1); i = end < 0 ? src.length : end + 1; }
      continue;
    }
    if (name === 'begin') {
      const env = group(skipSpace(j), 40, true);
      if (typeof env === 'number') { i = Math.max(i, env); continue; }
      if (VERBATIM_ENVS.has(env[0].trim())) {
        const end = src.indexOf(`\\end{${env[0].trim()}}`, env[1]);
        i = end < 0 ? src.length : end + 1;
      }
      continue;
    }
    if (name === 'includegraphics') {
      let p = j;
      if (src[p] === '*') p++;
      p = optional(skipSpace(p));
      p = optional(skipSpace(p));
      const arg = group(skipSpace(p), ARG_MAX, true);
      if (typeof arg === 'number') { i = Math.max(i, arg); continue; }
      if (arg[0].trim()) out.graphics.push({ line: lineAt(at), target: arg[0].trim() });
      i = arg[1];
      continue;
    }
    if (name === 'result') {
      const arg = group(skipSpace(j), ARG_MAX, true);
      if (typeof arg === 'number') { i = Math.max(i, arg); continue; }
      if (arg[0].trim()) out.results.push({ line: lineAt(at), key: arg[0].trim() });
      i = arg[1];
      continue;
    }
    if (name === 'resultdef') {
      const key = group(skipSpace(j), ARG_MAX, true);
      if (typeof key === 'number') { i = Math.max(i, key); continue; }
      const value = group(skipSpace(key[1]), VALUE_MAX, false);
      if (typeof value === 'number') { i = Math.max(key[1], value); continue; }
      if (key[0].trim()) out.defs.set(key[0].trim(), { line: lineAt(at), value: value[0] });
      i = value[1];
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

/** The rows of every table in RESULTS.md that has an Output column. */
export function resultsRows(text: string): ResultsRow[] {
  const lines = text.split('\n');
  const rows: ResultsRow[] = [];
  let cols: { output: number; sha: number } | null = null;
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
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

const hashes = new Map<string, { size: number; mtimeMs: number; hash: string }>();

/** SHA-256 of a file, kept while its size and mtime stay; null past HASH_BYTES_MAX. */
export async function sha256Of(abs: string): Promise<{ hash: string } | { tooLarge: true }> {
  const st = await fs.promises.stat(abs);
  if (st.size > HASH_BYTES_MAX) return { tooLarge: true };
  const hit = hashes.get(abs);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return { hash: hit.hash };
  const h = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    fs.createReadStream(abs).on('data', (d) => h.update(d)).on('end', resolve).on('error', reject);
  });
  const hash = h.digest('hex');
  hashes.delete(abs);
  hashes.set(abs, { size: st.size, mtimeMs: st.mtimeMs, hash });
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
  /** The root file's folder ('' at the project root). */
  rootDir: string;
  /** The project's files. */
  files: Set<string>;
}

/** Where a graphic or an output path may be: from the root file's folder first, then from the project root. */
function candidates(rootDir: string, p: string): string[] {
  return [...new Set([normalPath(rootDir ? `${rootDir}/${p}` : p), normalPath(p)].filter(Boolean))];
}

/**
 * The project file \includegraphics{target} typesets, as graphicx finds it:
 * each \graphicspath folder, the name as written and with each extension;
 * null when there is none.
 */
export function graphicFile(target: string, rootDir: string, graphicspath: string[], exists: (p: string) => boolean): string | null {
  for (const dir of ['', ...graphicspath]) {
    for (const base of candidates(rootDir, dir ? `${dir.replace(/\/?$/, '/')}${target}` : target)) {
      for (const c of [base, ...(HAS_EXT.test(base) ? [] : GRAPHIC_EXTS.map((e) => base + e))]) if (exists(c)) return c;
    }
  }
  return null;
}

const stripExt = (p: string) => p.replace(HAS_EXT, '');

/**
 * The project file an output path means: from the root file's folder first,
 * then from the project root; a bare file name, the one file of that name
 * anywhere in the project.
 */
export function outputFile(rootDir: string, o: string, files: Set<string>): string | null {
  const hit = candidates(rootDir, o).find((c) => files.has(c));
  if (hit || o.includes('/')) return hit ?? null;
  let found: string | null = null;
  for (const f of files) {
    if (!f.endsWith(`/${o}`)) continue;
    if (found) return null;
    found = f;
  }
  return found;
}
const baseName = (p: string) => p.slice(p.lastIndexOf('/') + 1);

/** Whether a RESULTS row's output names the figure: the same path, the path from the root file's folder, or the bare file name. */
function rowNames(outputs: string[], file: string | null, target: string, rootDir: string): boolean {
  const wanted = new Set<string>();
  for (const p of [file, ...candidates(rootDir, target), normalPath(target)]) {
    if (!p) continue;
    wanted.add(p);
    if (rootDir && p.startsWith(`${rootDir}/`)) wanted.add(p.slice(rootDir.length + 1));
  }
  const loose = new Set([...wanted].map(stripExt));
  return outputs.some((o) => wanted.has(o) || (!HAS_EXT.test(target) && loose.has(stripExt(o)))
    || (!o.includes('/') && [...wanted].some((w) => baseName(w) === o || (!HAS_EXT.test(target) && stripExt(baseName(w)) === stripExt(o)))));
}

/** The text checks (R16.2): figures without a row, results without a value, outputs that do not exist. */
export function lintResultsText(input: ResultsInput): MemoryWarning[] {
  const out: MemoryWarning[] = [];
  const exists = (p: string) => input.files.has(p);
  const rows = resultsRows(input.results);
  const outputs = rows.flatMap((r) => r.outputs);
  const scans = new Map([...input.tex].map(([p, t]) => [p, scanTex(t)]));
  const graphicspath = [...new Set([...scans.values()].flatMap((s) => s.graphicspath))];
  const defs = new Set([...scans.values()].flatMap((s) => [...s.defs.keys()]));
  const valuesPath = normalPath(input.rootDir ? `${input.rootDir}/${VALUES_FILE}` : VALUES_FILE);
  const haveValues = exists(valuesPath);
  for (const [file, scan] of scans) {
    for (const g of scan.graphics) {
      const found = graphicFile(g.target, input.rootDir, graphicspath, exists);
      if (!rowNames(outputs, found, g.target, input.rootDir)) {
        out.push({ path: file, line: g.line, message: `Figure ${found ?? g.target} has no row in RESULTS.md: add the script or command that makes it` });
      }
    }
    for (const r of scan.results) {
      if (defs.has(r.key)) continue;
      out.push({ path: file, line: r.line, message: haveValues
        ? `Result “${r.key}” is not defined in ${valuesPath}: run the script that writes it, or check the key`
        : `Result “${r.key}” has no value: ${valuesPath} does not exist yet; run the script that writes it` });
    }
  }
  for (const row of rows) {
    for (const o of row.outputs) {
      if (!outputFile(input.rootDir, o, input.files)) out.push({ path: RESULTS_FILE, line: row.line, message: `Output ${o} is not in the project: make it, or fix the path` });
    }
    if (row.sha && !HEX64.test(row.sha)) out.push({ path: RESULTS_FILE, line: row.line, message: 'This Output SHA-256 is not a checksum: write the 64 characters `shasum -a 256 <file>` prints' });
  }
  return out;
}

const utf8 = new TextDecoder();

function readText(projectId: string, branch: string, rel: string): string | null {
  try { return docView(utf8.decode(store.readFile(projectId, branch, rel))).text; } catch { return null; }
}


/** All results warnings for the branch (R16.2–R16.4), in file order; none without RESULTS.md. */
export async function resultsWarnings(projectId: string, branch: string): Promise<MemoryWarning[]> {
  flushBranchDocs(projectId, branch);
  if (!store.fileExists(projectId, branch, RESULTS_FILE)) return [];
  const results = readText(projectId, branch, RESULTS_FILE);
  if (results === null) return [];
  const listing = store.listFiles(projectId, branch).filter((e) => e.type === 'file');
  const files = new Set(listing.map((e) => e.path));
  const rootFile = await store.readMeta(projectId).then((m) => m.rootFile || '', () => '');
  const rootDir = rootFile.includes('/') ? rootFile.slice(0, rootFile.lastIndexOf('/')) : '';
  const tex = new Map<string, string>();
  for (const e of listing) {
    if (tex.size >= TEX_FILES_MAX) break;
    if (!e.path.endsWith('.tex') || (e.size ?? 0) > TEX_BYTES_MAX) continue;
    const t = readText(projectId, branch, e.path);
    if (t !== null) tex.set(e.path, t);
  }
  const out = lintResultsText({ tex, results, rootDir, files });

  // R16.3: an output whose bytes no longer match its row
  const rows = resultsRows(results);
  const base = store.branchDir(projectId, branch);
  for (const row of rows) {
    if (!HEX64.test(row.sha) || row.outputs.length !== 1) continue;
    const file = outputFile(rootDir, row.outputs[0], files);
    if (!file) continue;
    const got = await sha256Of(path.join(base, file)).catch(() => null);
    if (!got) continue;
    if ('tooLarge' in got) out.push({ path: RESULTS_FILE, line: row.line, message: `${file} is over ${HASH_BYTES_MAX / 1024 / 1024} MB: its checksum is not checked here` });
    else if (got.hash !== row.sha.toLowerCase()) out.push({ path: RESULTS_FILE, line: row.line, message: `${file} no longer matches its Output SHA-256: rerun its script and update the checksum, or find out what changed it` });
  }

  // R16.4: outputs and checksums last changed in an assistant's commit
  const outFiles = new Map<string, number>();
  for (const row of rows) for (const o of row.outputs) {
    const file = outputFile(rootDir, o, files);
    if (file && !outFiles.has(file)) outFiles.set(file, row.line);
  }
  const changes = await gitops.lastChanges(projectId, branch, [...outFiles.keys()]);
  for (const [file, line] of outFiles) {
    const c = changes.get(file);
    if (c && gitops.isAgentAuthor(c.author)) out.push({ path: RESULTS_FILE, line, message: `${file} was last changed by ${by(c.client)} in ${short(c.hash)}: check it came from its script` });
  }
  const withSums = rows.filter((r) => r.checksums.length);
  if (withSums.length) {
    const blame = await gitops.blameFile(projectId, branch, RESULTS_FILE, results.split('\n').length, { ignoreMoves: true });
    const parents = new Map<string, Promise<string | null>>();
    const parentText = (hash: string) => {
      let p = parents.get(hash);
      if (!p) {
        p = parents.size >= CHECKSUM_COMMITS_MAX ? Promise.resolve(null) : gitops.firstParent(projectId, hash).then(async (parent) => (parent ? (await gitops.fileAtCommit(projectId, parent, RESULTS_FILE)).content ?? '' : ''));
        parents.set(hash, p);
      }
      return p;
    };
    for (const row of withSums) {
      const b = blame[row.line - 1];
      if (!b?.committed || !gitops.isAgentAuthor(b.author)) continue;
      const before = await parentText(b.hash).catch(() => null);
      if (before === null) continue;
      const prior = before.toLowerCase();
      if (row.checksums.some((h) => !prior.includes(h))) out.push({ path: RESULTS_FILE, line: row.line, message: `A checksum in this row was written by ${by(b.client)} in ${short(b.hash)}: check it against the file yourself` });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
}
