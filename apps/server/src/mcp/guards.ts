import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as auth from '../auth.js';
import { branchDir, readMeta, type ProjectMeta } from '../store.js';
import { canAccess, canEdit } from '../authz.js';
import { protectedProjects } from '../collab.js';
import { settledOrShut } from '../rewriting.js';
import { importPath, isHiddenPath, nameKey, optionLikePath } from '../util.js';
import { addressKey } from '../ratelimit.js';
import { isVerifiedPath, VERIFIED_FILE } from '../refcheck.js';
import { isMarksPath, MARKS_FILE } from '../presubmission-marks.js';

/**
 * Auth and shared authorization helpers for the MCP surface. Tool handlers
 * receive an `McpIdentity` and must never re-derive identity themselves —
 * this module is the only place a credential is inspected.
 */

/** Identity a tool call runs as. `user` is null only in operator mode
 *  (auth disabled, or the stdio transport's implicit local operator). */
export interface McpIdentity {
  user: auth.PublicUser | null;
  tokenScope: auth.TokenScope | null;
  /** Client address (behind TRUST_PROXY, the real one). With auth off every
   *  caller is the operator, so this is what keeps one visitor's typesets
   *  from spending everyone's budget on a shared-token instance. */
  ip?: string;
}

/** Key for the typeset budget and the compile gates: the account, else the
 *  client address, else one operator bucket (stdio has no address). */
export function compileKey(identity: McpIdentity): string {
  if (identity.user) return `u:${identity.user.id}`;
  return identity.ip ? `mcp:ip:${addressKey(identity.ip)}` : 'mcp:operator';
}

/** Constant-time string compare via digests — inputs may differ in length,
 *  and timingSafeEqual throws on unequal-length buffers. */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a).digest();
  const db = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(da, db);
}

/**
 * Resolve the Authorization header to an identity, per the SECURITY.md rule
 * that the no-credential configuration is unrepresentable:
 * - AUTH_ENABLED → a live `aldn_` PAT is required (scope carried through);
 * - else, an operator-set ALDINE_MCP_TOKEN is required;
 * - neither configured → null for every request (unconditional 401).
 */
export async function authenticateMcp(
  authorizationHeader: string | undefined,
  staticToken: string | undefined,
): Promise<McpIdentity | null> {
  if (auth.AUTH_ENABLED) {
    const hit = await auth.userFromToken(authorizationHeader);
    return hit ? { user: hit.user, tokenScope: hit.tokenScope } : null;
  }
  if (staticToken) {
    const m = /^Bearer\s+(\S+)$/.exec((authorizationHeader || '').trim());
    if (m && timingSafeEqualStr(m[1], staticToken)) return { user: null, tokenScope: null };
    return null;
  }
  return null;
}

/** Authorization failure a tool handler converts into an isError result with
 *  the message as user-fixable prose (UX.md failure etiquette). */
export class McpDenied extends Error {}

/** One wording for an unknown, trashed or mistyped id: trash behaves as gone,
 *  so the message must not tell the two apart. */
export function projectNotFound(id: string): string {
  return `No project "${id}" is reachable with this token — call list_projects for the ids you can use`;
}

/**
 * Resolve + authorize the `project` argument of a tool call using the SAME
 * predicates as REST (SECURITY.md: shared functions, never copies): trash
 * behaves as gone, canAccess gates membership/link mode, and the token's
 * project scope is enforced here because the routes.ts preHandler only covers
 * /api/* — /mcp never passes through it. A token scoped to exactly one
 * project makes `project` optional (the token is the context).
 * `settle: false`: for a typeset, which waits for a pull itself so that a stop reaches it, and for the trash.
 */
export async function resolveProject(identity: McpIdentity, project: string | undefined, { settle = true } = {}): Promise<ProjectMeta> {
  let id = project;
  if (!id) {
    const scoped = identity.tokenScope?.projectIds;
    if (scoped && scoped.length === 1) id = scoped[0];
    else throw new McpDenied('Pass a project id — this token is not scoped to a single project (use list_projects)');
  }
  if (identity.tokenScope?.projectIds && !identity.tokenScope.projectIds.includes(id)) {
    throw new McpDenied('This token does not have access to that project');
  }
  let meta: ProjectMeta;
  try { meta = await readMeta(id); } catch { throw new McpDenied(projectNotFound(id)); }
  if (meta.deletedAt) throw new McpDenied(projectNotFound(id));
  if (!canAccess(meta, identity.user)) throw new McpDenied('You do not have access to this project');
  if (settle) await settledOrShut(meta.id); // as the REST guard: never half a pull
  return meta;
}

/** Showcase (protected) projects are world-readable, nobody-writable — same
 *  set the REST preHandler and the collab read-only hook enforce — and a
 *  person the owner shares with as "Can view" reads, never writes. */
export function assertWritableProject(meta: ProjectMeta, identity: McpIdentity): void {
  if (protectedProjects.has(meta.id)) throw new McpDenied('That project is read-only');
  if (!canEdit(meta, identity.user)) throw new McpDenied('You can view this project, not change it: ask its owner for edit access');
}

/**
 * Same hidden-path rule as REST file routes (git internals, compile output),
 * returning the ONE spelling every later lookup must use: "./main.tex",
 * "main.tex" and "a//b" name the same file, but the open-doc registry, the
 * attribution ledger, the git pathspec and the version log all key on the
 * string they are handed — a raw spelling would splice the disk copy under
 * a live doc (the next keystroke then overwrites the edit) and register an
 * attribution no git status path ever matches (no Claude commit). A segment
 * starting with "-" is refused like the root-file setting refuses it: the
 * path becomes a git pathspec, and the compiler an argv word.
 */
export function visiblePath(rel: string): string {
  // importPath drops empty segments, so "dir/" would silently become a file
  // named "dir" — and the next write into dir/ then fails on it.
  if (/[\\/]\s*$/.test(rel)) throw new McpDenied(`Path must name a file, not a folder ("${rel}") — folders are created by writing a file inside them`);
  if (/^[\\/]|^[A-Za-z]:/.test(rel)) throw new McpDenied(`Path must be relative to the project root — drop the leading "/" from "${rel}"`);
  if (rel.split(/[\\/]/).includes('..')) throw new McpDenied(`Path cannot contain ".." ("${rel}") — name the file from the project root, e.g. "sections/intro.tex"`);
  const norm = rel ? importPath(rel) : null;
  if (norm === null) throw new McpDenied(`Path "${rel}" is empty or has characters a file name cannot carry`);
  if (isHiddenPath(norm)) throw new McpDenied(`"${norm}" is git internals or compile output, which the tools neither read nor write — a compile result's logTail carries the log`);
  if (optionLikePath(norm)) throw new McpDenied('File name cannot start with "-"');
  return norm;
}

/**
 * The target of a whole-file write must be creatable as a file: not an
 * existing directory, and under no parent segment that is a file. Without
 * this the write dies in fs (EISDIR / ENOTDIR) and the only answer left is a
 * server fault the model cannot act on. Requires the worktree to exist.
 */
/** references.verified (refcheck.ts) and submission.checked (presubmission.ts) record a person's own check: no tool writes them, comments on them with a suggestion, or accepts one there. */
export function assertNotVerifiedMarks(rel: string): void {
  if (isVerifiedPath(rel)) throw new McpDenied(`${VERIFIED_FILE} records what a person checked by hand; assistants cannot change it. Ask the user to click "Verified by hand" in the References panel`);
  if (isMarksPath(rel)) throw new McpDenied(`${MARKS_FILE} records what a person checked by hand or dismissed before submission; assistants cannot change it. Ask the user to do it in Check before submission`);
}

export function assertFileTarget(projectId: string, branch: string, rel: string): void {
  const base = branchDir(projectId, branch);
  const kind = (p: string): 'dir' | 'file' | null => {
    try { return fs.statSync(path.join(base, p)).isDirectory() ? 'dir' : 'file'; } catch { return null; }
  };
  if (kind(rel) === 'dir') throw new McpDenied(`"${rel}" is a folder — write to a file inside it (e.g. "${rel}/main.tex")`);
  const segs = rel.split('/');
  for (let i = 1; i < segs.length; i++) {
    const parent = segs.slice(0, i).join('/');
    if (kind(parent) === 'file') throw new McpDenied(`"${parent}" is a file, so "${rel}" cannot be created under it`);
  }
}

/** A directory named where a file was expected — read_file/edit_file name it as such. */
export function isDirectoryPath(projectId: string, branch: string, rel: string): boolean {
  try { return fs.statSync(path.join(branchDir(projectId, branch), rel)).isDirectory(); } catch { return false; }
}

/**
 * The spelling the file tree lists for a visiblePath: letter case is the one
 * difference importPath cannot collapse, and on a case-insensitive filesystem
 * (macOS, Windows) "Main.tex" opens the same bytes as the tracked "main.tex"
 * while every lookup keyed on the string — the open-doc registry, the
 * attribution ledger, the git status pathspec — misses it (the edit lands on
 * disk but commits as an anonymous autosave, with no Claude commit to
 * review). Walked segment by segment because readdir is the only call that
 * reports case as stored (existsSync answers true for every variant there).
 * Folded on every host, not only case-insensitive ones: a case-only sibling
 * created on Linux is a checkout collision for every collaborator on a Mac.
 * A segment with no entry keeps its spelling (a new file or directory); one
 * that matches several entries by case only (possible on a case-sensitive
 * host when the request names none of them exactly) is refused rather than
 * guessed. With `wholeFile` (write_file, a batch_write entry with content)
 * a fold of the LAST segment is refused instead of applied: the caller means
 * to create "Figure.tex", and folding would silently replace "figure.tex"
 * with a result that names neither. Reads, edit_file and directory segments
 * keep the fold. Requires the worktree to exist — call after ensureWorktree.
 */
export function diskSpelling(projectId: string, branch: string, rel: string, opts: { wholeFile?: boolean } = {}): string {
  const segments = rel.split('/');
  const out: string[] = [];
  let dir = branchDir(projectId, branch);
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    let dirents: fs.Dirent[];
    try { dirents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return [...out, ...segments.slice(i)].join('/'); }
    const entries = dirents.map((e) => e.name);
    let hit = entries.includes(seg) ? seg : entries.find((e) => nameKey(e) === nameKey(seg)) ?? seg;
    if (!entries.includes(hit)) {
      const lower = nameKey(seg).toLowerCase();
      const variants = entries.filter((e) => nameKey(e).toLowerCase() === lower);
      if (variants.length > 1) {
        throw new McpDenied(`Ambiguous file path: more than one entry is spelled like "${seg}" (differing only by case) — pass the exact spelling project_structure lists`);
      }
      if (!variants.length) return [...out, ...segments.slice(i)].join('/');
      if (opts.wholeFile && i === segments.length - 1) {
        const listed = [...out, variants[0]].join('/');
        throw new McpDenied(`"${rel}" would replace "${listed}" (same name, different case) — edit that file, or pass its listed spelling to replace it`);
      }
      hit = variants[0];
    }
    out.push(hit);
    if (dirents.find((e) => e.name === hit)?.isSymbolicLink()) {
      throw new McpDenied(`"${out.join('/')}" is a symbolic link, which the tools neither read nor write — project_structure lists the project's files`);
    }
    dir = path.join(dir, hit);
  }
  return out.join('/');
}

/**
 * Rate-limit keys, all of which must pass (SECURITY.md: "mcpLimiter per token
 * + IP"). The IP key comes FIRST: the bearer is attacker-chosen and unvalidated
 * at this point, so a token-only key would hand a rotating credential-stuffer a
 * fresh bucket per guess (and grow the bucket map per guess) — the unforgeable
 * IP bucket must gate before any token-keyed bucket is created. The token key
 * is a digest, never the raw secret — limiter keys reach logs and Redis.
 */
export function mcpRateKeys(authorizationHeader: string | undefined, ip: string | undefined): string[] {
  const keys = [`ip:${ip ? addressKey(ip) : 'unknown'}`];
  const m = /^Bearer\s+(\S+)$/.exec((authorizationHeader || '').trim());
  if (m) keys.push(`t:${crypto.createHash('sha256').update(m[1]).digest('hex').slice(0, 32)}`);
  return keys;
}
