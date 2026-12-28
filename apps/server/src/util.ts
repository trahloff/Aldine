import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { withoutUnseen } from './unseen.js';

/** Public origin for OAuth redirects and the OAuth issuer — ALDINE_PUBLIC_URL,
 *  else derived from the request. Behind a proxy set ALDINE_PUBLIC_URL: the
 *  Host/X-Forwarded-Host fallback is attacker-influenced on a request the
 *  attacker sends, and only that request's response reflects it. */
export function publicBase(req: { headers: Record<string, string | string[] | undefined>; protocol?: string }): string {
  if (config.publicUrl) return config.publicUrl;
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  return `${proto}://${host}${config.basePath}`;
}

export function newId(len = 10): string {
  return crypto.randomBytes(16).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').slice(0, len).toLowerCase();
}

/** What two file names are compared by when one comes from git and the other
 *  from the disk or a request. On macOS git lists names composed whatever form
 *  the disk has, and both forms name one file; on Linux they are two files. */
export const nameKey: (p: string) => string = process.platform === 'darwin' ? (p) => p.normalize('NFC') : (p) => p;
/** The rest of `p` from the slash on when it lies in the folder `dir`, else null; each may have a form of its own. */
export function below(p: string, dir: string): string | null {
  return nameKey(p).startsWith(`${nameKey(dir)}/`) ? `/${p.split('/').slice(dir.split('/').length).join('/')}` : null;
}
/** Whether `rel` may be spelled in more than one way on this system. */
export const hasOtherForms = (rel: string): boolean => process.platform === 'darwin' && /[^\0-\x7f]/.test(rel);
/** `rel` in each form an older version may have stored something under. */
export const formsOf = (rel: string): string[] => (hasOtherForms(rel) ? [...new Set([nameKey(rel), rel, rel.normalize('NFD')])] : [rel]);


export const BRANCH_RE = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,80}$/;
export const PROJECT_ID_RE = /^[a-z0-9]{4,20}$/;

/** Why git would refuse a branch name, or null when it accepts it: the
 *  `git check-ref-format` rules — `..`, a doubled, leading or trailing
 *  slash, a part starting with a dot or ending in `.lock`, a trailing dot,
 *  `@{`, and the characters space `~^:?*[` and backslash. The
 *  branch routes answer the sentence as a 400 instead of letting git fail
 *  and its stderr reach the toast. Names git accepts but Aldine does not
 *  (its own shape rule, `BRANCH_RE`) are not this function's business. */
export function invalidBranchName(name: unknown): string | null {
  if (typeof name !== 'string' || !name) return 'Branch name cannot be empty';
  if (name.includes('@{')) return 'Branch names cannot contain "@{"';
  const bad = [...name].find((ch) => ch <= ' ' || ch === '\x7f' || '~^:?*[\\'.includes(ch));
  if (bad !== undefined) {
    if (bad === ' ') return 'Branch names cannot contain spaces';
    if (bad <= ' ' || bad === '\x7f') return 'Branch names cannot contain control characters';
    return `Branch names cannot contain "${bad}"`;
  }
  if (name.includes('..')) return 'Branch names cannot contain ".."';
  if (name.startsWith('/')) return 'Branch names cannot start with "/"';
  if (name.endsWith('/')) return 'Branch names cannot end with "/"';
  if (name.includes('//')) return 'Branch names cannot contain "//"';
  if (name.endsWith('.')) return 'Branch names cannot end with a dot';
  if (name.split('/').some((seg) => seg.startsWith('.'))) return 'Branch names cannot have a part starting with a dot';
  if (name.split('/').some((seg) => seg.endsWith('.lock'))) return 'Branch names cannot have a part ending with ".lock"';
  return null;
}

/** Resolve a user-supplied relative file path inside a base dir, rejecting
 *  escapes: lexical ones, and any segment that exists on disk as a symbolic
 *  link. Every fs call on the result follows links, so a link anywhere on the
 *  path would take the read or write to wherever it points. A segment that
 *  does not exist yet ends the check: mkdir creates it as a directory. */
export function safeJoin(base: string, rel: string): string {
  // Reject any `..` segment up front: `path.resolve` would collapse `a/../.git`
  // back inside `base` (so the prefix check below passes), letting a crafted
  // path reach the repo's own `.git`. No legitimate project path needs `..`.
  if (rel.split(/[\\/]/).includes('..')) throw new Error(`path escapes project: ${rel}`);
  const abs = path.resolve(base, rel);
  if (abs !== base && !abs.startsWith(base + path.sep)) throw new Error(`path escapes project: ${rel}`);
  let cur = base;
  for (const seg of path.relative(base, abs).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    let st: fs.Stats;
    try { st = fs.lstatSync(cur); } catch { break; }
    if (st.isSymbolicLink()) throw Object.assign(new Error(`path is a symbolic link: ${rel}`), { code: 'ELOOP' });
  }
  return abs;
}

/**
 * Normalize a ZIP entry name to a project-relative posix path, or null when it
 * cannot live inside a project: absolute, drive-lettered, a `..` segment, or
 * nothing left after dropping `.` segments. Windows-made archives use `\\` as
 * the separator; those become `/`. A legitimate name like `data..csv` is not
 * an escape — only whole `..` segments are (the safeJoin rule above).
 */
export function importPath(entry: string): string | null {
  const unified = entry.replace(/\\/g, '/');
  if (unified.startsWith('/') || /^[A-Za-z]:/.test(unified) || unified.includes('\0')) return null;
  const segments = unified.split('/').filter((seg) => seg !== '' && seg !== '.');
  if (!segments.length || segments.includes('..')) return null;
  return segments.join('/');
}

/**
 * The one folder every path sits in, when no file sits beside it: the
 * wrapper a zipped folder brings ("thesis/…" from Finder's Compress,
 * "<repo>-<branch>/…" from a host's Download ZIP). Null when any file is at
 * the top level or the paths start with more than one folder.
 */
export function wrapperFolder(paths: string[]): string | null {
  let wrapper: string | null = null;
  for (const p of paths) {
    const slash = p.indexOf('/');
    if (slash <= 0) return null;
    const first = p.slice(0, slash);
    if (wrapper === null) wrapper = first;
    else if (first !== wrapper) return null;
  }
  return wrapper;
}

/** "<root file's dir>/<name>" — where \\addbibresource{<name>} actually resolves. */
export function rootSiblingPath(rootFile: string, name: string): string {
  const dir = path.dirname(rootFile || 'main.tex');
  return dir === '.' ? name : path.posix.join(dir, name);
}

/** A path segment that names git internals or compile output. Compared
 *  case-insensitively and without trailing dots or spaces: on macOS and
 *  Windows `.GIT/config` and `.git./config` open `.git/config`, and the
 *  initial commit runs git on whatever the seed wrote there. `.gitignore` is
 *  not hidden. */
/** The characters a main document's path segment may use. latexmk puts the
 *  name, in double quotes, into a command string for sh, where ` and $(
 *  still expand; the compiler applies the same rule (apps/compiler/server.js). */
const ROOT_SEGMENT = /^[\p{L}\p{M}\p{N} ._+@=,()'\[\]-]+$/u;

/**
 * Why a value cannot be the project's main document, or null when it can. The
 * compiler puts this name on latexmk's command line; a segment starting with
 * "-" would be read as an option there ("-pdflatex=<program>" runs the
 * program), so it is refused here as well as in the compiler, and so is any
 * character outside ROOT_SEGMENT.
 */
export function invalidRootFile(rootFile: unknown): string | null {
  if (typeof rootFile !== 'string' || !rootFile.trim()) return 'Main document cannot be empty';
  if (rootFile.includes('..') || rootFile.startsWith('/') || rootFile.startsWith('\\')) return 'Main document must be a path inside the project';
  if (optionLikePath(rootFile)) return 'Main document name cannot start with "-"';
  if (!rootFile.split('/').every((seg) => ROOT_SEGMENT.test(seg))) return 'Main document name can only use letters, digits, spaces and . _ + @ = , ( ) [ ] \' -';
  return null;
}

/** A segment starting with "-" reads as an option wherever the path is an
 *  argv word — latexmk's command line and a git pathspec alike. The commit
 *  primitives put `--` before their pathspecs, so this is the boundary
 *  refusal that keeps such a name out of the tree in the first place. */
export function optionLikePath(rel: string): boolean {
  return rel.split(/[\\/]/).some((seg) => seg.startsWith('-'));
}

export const COMMIT_MESSAGE_MAX = 200;

/**
 * A commit subject safe to hand to git and to show back: control characters
 * are dropped (a NUL fails the spawn, and a failed attributed commit blocks
 * the branch's autosave until it lands; ESC/C1 reach terminals and the
 * History panel unfiltered), CR and tab become spaces (both split the
 * for-each-ref and log records), and the subject is bounded so one call
 * cannot plant a megabyte every `git log` carries. Empty after cleaning →
 * `fallback`.
 */
export function cleanCommitMessage(message: string | undefined | null, fallback: string): string {
  const cleaned = (message ?? '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    .replace(/[\r\t]+/g, ' ')
    .trim()
    .slice(0, COMMIT_MESSAGE_MAX)
    .trim();
  return cleaned || fallback;
}

export function isHiddenName(seg: string): boolean {
  const s = withoutUnseen(seg).toLowerCase().replace(/[. ]+$/, '');
  // '.papyr-out': typeset output of a version from before the rename, which a repository may still track
  return s === '.git' || s === '.papyr-out' || s.startsWith('.aldine');
}

/** git internals and compile output are never user-addressable, at any depth:
 *  'sub/.git/config' and 'paper/.aldine-out/x' are caught, not just a leading
 *  '.git'. Matches store.listFiles, which skips these names at every level. */
export function isHiddenPath(rel: string): boolean {
  return rel.split(/[\\/]/).some(isHiddenName);
}

export const SEED_MAX_FILES = 1000;
export const SEED_MAX_BYTES = 32 * 1024 * 1024;
/** POSIX NAME_MAX. A longer path component is ENAMETOOLONG inside
 *  createProject, which can only be reported as a server fault; caught here it
 *  is the caller's own path and a 400 that names it. */
export const SEED_MAX_NAME_BYTES = 255;

/** A whole path can be too long even when every component fits: PATH_MAX is
 *  1024 on macOS and 4096 on Linux, and DATA_DIR/projects/<id>/ goes in front
 *  of every key. 900 bytes leaves room for the longest prefix we deploy. */
export const SEED_MAX_PATH_BYTES = 900;

/** The first path component too long for the filesystem, or null. */
export function overlongName(rel: string): string | null {
  return rel.split('/').find((seg) => Buffer.byteLength(seg) > SEED_MAX_NAME_BYTES) ?? null;
}

/** The first name used as both a file and a directory, or null: writing
 *  `a` and then `a/b` fails halfway through with ENOTDIR, and the message
 *  carries the server's absolute path. */
export function pathConflict(paths: Iterable<string>): string | null {
  const taken = new Set(paths);
  for (const p of taken) {
    const segs = p.split('/');
    for (let i = 1; i < segs.length; i++) {
      const dir = segs.slice(0, i).join('/');
      if (taken.has(dir)) return dir;
    }
  }
  return null;
}

/** Why a path cannot be written (component or whole path too long), or null. */
export function overlongPath(rel: string): string | null {
  const seg = overlongName(rel);
  if (seg) return `a name longer than ${SEED_MAX_NAME_BYTES} bytes`;
  if (Buffer.byteLength(rel) > SEED_MAX_PATH_BYTES) return `a path longer than ${SEED_MAX_PATH_BYTES} bytes`;
  return null;
}

/**
 * Why a `files` map cannot seed a project, or null when it can. Keys are
 * written to a fresh repo before its first commit runs git, so a key that
 * reaches `.git/` (config, hooks) would execute on the server; the file
 * routes screen the same names. A key that is both a file and a directory
 * (`a` and `a/b`) would fail halfway through the write.
 */
export function seedError(files: unknown): string | null {
  if (typeof files !== 'object' || files === null || Array.isArray(files)) return '`files` must be an object mapping paths to contents';
  const entries = Object.entries(files);
  if (entries.length > SEED_MAX_FILES) return `Too many files (${entries.length}); the limit is ${SEED_MAX_FILES}`;
  const paths = new Set<string>();
  let total = 0;
  for (const [rel, content] of entries) {
    const norm = importPath(rel);
    if (norm === null || isHiddenPath(norm)) return `File path "${rel}" is not allowed`;
    const tooLong = overlongPath(norm);
    if (tooLong) return `File path "${rel}" has ${tooLong}`;
    if (typeof content !== 'string') return `Content of "${rel}" must be a string`;
    total += Buffer.byteLength(content);
    if (total > SEED_MAX_BYTES) return `Files total more than ${Math.round(SEED_MAX_BYTES / (1024 * 1024))} MB`;
    if (paths.has(norm)) return `File path "${rel}" is given twice`;
    paths.add(norm);
  }
  // createProject writes `.gitignore` after the seed files, so a seed that
  // makes `.gitignore` a directory fails at that write.
  const taken = new Set([...paths, '.gitignore']);
  for (const p of paths) {
    const segs = p.split('/');
    for (let i = 1; i < segs.length; i++) {
      const dir = segs.slice(0, i).join('/');
      if (taken.has(dir)) return `"${dir}" cannot be both a file and a directory`;
    }
  }
  return null;
}

/** A dotfile (`.gitignore`, `.latexmkrc`) matches by its whole name. */
export function isTextFile(p: string): boolean {
  return /\.(tex|ltx|latex|bib|bibtex|bbl|cls|sty|bst|bbx|cbx|lbx|ldf|md|rmd|rnw|rtex|asy|txt|csv|tsv|dat|log|json|yml|yaml|xml|svg|lua|py|def|clo|dtx|ins|ist|mtx|lco|tikz|pgf|gv|mf|mk|xmpdata|toml|cfg|ini|html?|css|js|mjs|cjs|r|jl|m|sh|ipynb|c|h|cpp|hpp|f90|do|sql|gitignore|latexmkrc|chktexrc)$/i.test(p) || !path.basename(p).includes('.');
}

/** Formats never offered as text, whatever the first bytes look like: an EPS
 *  or a PDF can start with 8 KB of plain ASCII. */
export const BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|tiff?|ico|pdf|eps|ps|zip|gz|tgz|xz|7z|ttf|otf|woff2?|pfb|mp4|mov|docx?|xlsx?|pptx?|odt|ods|odp|fits?|fts|ai|psd|indd|dvi|xdv|djvu|rds|rda|rdata|npy|npz|pkl|pickle|parquet|feather|h5|hdf5|nc|mat|dta|sav|sqlite3?)$/i;

const RAW_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

/** The Content-Type a project file is served with: the previewable formats
 *  as themselves, other text as plain text, everything else as a download.
 *  Markup other than SVG (.html, .xhtml, .xml) is never served as markup. */
export function rawFileType(rel: string): string {
  const ext = path.extname(rel).toLowerCase();
  if (ext === '.html' || ext === '.htm') return 'application/octet-stream';
  return RAW_TYPES[ext] ?? (isTextFile(rel) ? 'text/plain; charset=utf-8' : 'application/octet-stream');
}

/** For project files served from the app's origin. An SVG opened as a page
 *  runs nothing (sandbox, no script source) and fetches nothing; inline
 *  styles and data: images keep figures from plotting tools intact. */
export const RAW_FILE_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

/** Bytes that cannot be served as text: a NUL in the head, or a head that is
 *  not UTF-8. Checked on content, not the extension — a `.dat` of numbers is
 *  text, a `.tex` with a NUL is not. `more`: `data` is only the file's start. */
export function looksBinary(data: Buffer, more = false): boolean {
  const head = data.subarray(0, 8000);
  if (head.includes(0)) return true;
  // Streaming mode buffers a sequence the cut split instead of throwing; invalid bytes still throw.
  try { new TextDecoder('utf-8', { fatal: true }).decode(head, { stream: more || data.length > head.length }); return false; } catch { return true; }
}

/** A text write to a file whose bytes are not UTF-8. Such a file is read with
 *  a decoder that puts U+FFFD where it cannot read, so writing what was read
 *  back would destroy those bytes for good. */
export class NotUtf8Error extends Error {
  readonly statusCode = 409;
  readonly code = 'not-utf8';
  constructor(file: string) {
    super(`"${file}" is not saved as UTF-8, so Aldine does not change it: the characters it cannot read would be lost. Save it as UTF-8 in an editor on your computer, then upload it again.`);
  }
}

export function debouncePerKey<A extends unknown[]>(ms: number, fn: (key: string, ...args: A) => void) {
  const timers = new Map<string, NodeJS.Timeout>();
  const call = (key: string, ...args: A) => {
    const t = timers.get(key);
    if (t) clearTimeout(t);
    timers.set(key, setTimeout(() => { timers.delete(key); fn(key, ...args); }, ms));
  };
  return Object.assign(call, { pending: (key: string) => timers.has(key) });
}

const TEX_SPECIALS: Record<string, string> = { '\\': '\\textbackslash{}', '&': '\\&', '%': '\\%', '$': '\\$', '#': '\\#', '_': '\\_', '{': '\\{', '}': '\\}', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}' };
/** A project name is prose; inside a .tex file its specials must not typeset as commands. */
export function latexEscape(s: string): string {
  return s.replace(/[\\&%$#_{}~^]/g, (c) => TEX_SPECIALS[c]);
}

/** TRUST_PROXY values that mean no proxy is trusted. Every reader of
 *  TRUST_PROXY (request IPs, the origin check, the start warning) uses this. */
export function trustProxyOff(raw: string | undefined): boolean {
  return ['', '0', 'false', 'no', 'off'].includes((raw || '').trim().toLowerCase());
}

/** Runs `fn` once every earlier call with this key has settled, in the order
 *  of the calls. A failure is that caller's alone. */
export function queued<T>(queue: Map<string, Promise<void>>, key: string, fn: () => Promise<T>): Promise<T> {
  const run = (queue.get(key) ?? Promise.resolve()).then(fn);
  const tail = run.then(() => undefined, () => undefined);
  queue.set(key, tail);
  void tail.then(() => { if (queue.get(key) === tail) queue.delete(key); });
  return run;
}

/** The first `max` UTF-16 units of `s`, or one less where that would halve a character. */
export const firstOf = (s: string, max: number): string => s.slice(0, s.length > max && /[\ud800-\udbff]/.test(s.charAt(max - 1)) ? max - 1 : max);
