import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isUtf8 } from 'node:buffer';
import { IncomingMessage, MessageType, Server as HocuspocusServer } from '@hocuspocus/server';
import type { Hocuspocus } from '@hocuspocus/server';
import * as Y from 'yjs';
import { BranchGoneError, assertUtf8, beingPurged, branchDir, fileExists, listedName, projectDeleted, readMeta } from './store.js';
import { config } from './config.js';
import { autosave, ensureWorktree, registerAttributedPaths, pendingAttributionKeys, commitAgentWriteHeld, AGENT_COMMIT_AUTHOR, onBranchReplaced, noteWriters, takeBackOf, type Writer } from './gitops.js';
import { NotUtf8Error, hasOtherForms, nameKey, safeJoin, debouncePerKey, importPath, isHiddenPath, overlongName } from './util.js';
import { replaceFileDurable } from './durable.js';
import { TEXT_KEY, YJS_DIR, docName, inPlace, savePath, snapPath, typedPath, withoutSnapshot } from './docFiles.js';
import { writeProjectFile } from './projectwrite.js';
import { mergeBoth, mergeCutOffSave, readSaveRecord, writeSaveRecord } from './unfinishedSaves.js';
import { beginRewrite, branchesSettled, outlivedRewrite, rewriting, wantsOpen } from './rewriting.js';
import { keepDocState, keptPaths, takeDocState } from './keptDocs.js';
import { forgetUndoneDeletions, trailsOf } from './movedFiles.js';
import { AUTH_ENABLED, TOKEN_PREFIX, onCredentialsEnded, userFromRequest, userFromToken } from './auth.js';
import { canAccess, canEdit } from './authz.js';
import { guestFromRequest } from './guest.js';
import { linkAccessEnds } from './sharelinks.js';
import { redisAvailable, createDedicatedClient } from './redis.js';
import { noteEdit, AGENT_EDITOR, editorOf } from './activity.js';
import { diffSpans } from './textdiff.js';
import { charIds, locator, makeAnchor, type Anchor, type Locator } from './anchors.js';
import { isVerifiedPath } from './refcheck.js';
import { isMarksPath } from './presubmission-marks.js';
import { NotStoredError, isPermanent, isVolumeFull } from './diskerror.js';
import { captureError } from './observability.js';

/**
 * Document naming: `${projectId}/${branch}/${filePath}`
 * Branch names are restricted to not contain `/`… except they can (feature/x).
 * To keep parsing unambiguous we use a `::` separator instead.
 * Doc name = `${projectId}::${branch}::${filePath}`
 */
export { docName };

export function parseDocName(name: string): { projectId: string; branch: string; filePath: string } | null {
  // Split on only the first two separators: projectId and branch never contain
  // '::' (id/branch charsets exclude ':'), but a file path legitimately can, so
  // the remainder is the whole filePath rather than being rejected as 4+ parts.
  const i = name.indexOf('::');
  if (i < 0) return null;
  const j = name.indexOf('::', i + 2);
  if (j < 0) return null;
  const projectId = name.slice(0, i);
  const branch = name.slice(i + 2, j);
  const filePath = name.slice(j + 2);
  if (!projectId || !branch || !filePath) return null;
  return { projectId, branch, filePath };
}

/** sha1 of the snapshot last written per loaded doc. Each write waits for
 *  the disk (milliseconds), and every flush before a typeset or commit
 *  stores every open doc of the branch, changed or not. Dropped on unload
 *  and with the snapshot file. */
const lastSnapshot = new Map<string, string>();

const hashOf = (bytes: Uint8Array) => crypto.createHash('sha1').update(bytes).digest('hex');

/** Whether the snapshot in place is `state` now. */
function writeSnapshot(name: string, document: Y.Doc, state = Y.encodeStateAsUpdate(document)): boolean {
  try {
    const hash = hashOf(state);
    if (lastSnapshot.get(name) === hash) return true;
    fs.mkdirSync(YJS_DIR, { recursive: true });
    replaceFileDurable(snapPath(name), state);
    lastSnapshot.set(name, hash);
    return true;
  } catch (err) {
    if (!alreadyLogged(name)) console.error('[collab] snapshot write failed', (err as Error).message);
    return false;
  }
}

/** Why a snapshot's bytes are not a document state, or null when they are.
 *  A write torn by a crash leaves an empty, cut-short or zero-filled file.
 *  Decoded into a scratch doc: a cut-short update can throw after part of
 *  it was applied, and the live doc must start from nothing or the whole. */
function snapshotDamage(bytes: Uint8Array): string | null {
  if (bytes.length === 0) return 'empty file';
  // An empty doc encodes as [0, 0]; anything longer has a nonzero byte.
  if (bytes.length > 2 && bytes.every((b) => b === 0)) return 'zero-filled';
  const scratch = new Y.Doc();
  try {
    Y.applyUpdate(scratch, bytes);
    return null;
  } catch (err) {
    return `does not decode: ${(err as Error).message}`;
  } finally {
    scratch.destroy();
  }
}

/** A damaged snapshot reads as none: the doc then seeds from its file. */
function readSnapshot(name: string): Uint8Array | null {
  let bytes: Uint8Array;
  try { bytes = fs.readFileSync(snapPath(name)); } catch { return null; }
  const damage = snapshotDamage(bytes);
  if (!damage) return bytes;
  console.error(`[collab] ignoring the snapshot of ${name} (${damage}); the document loads from its file`);
  return null;
}
/** A file's text, or null when nothing is at the path. Any other read error
 *  (EIO, EACCES, a stale network mount) throws: read as empty, it would diff
 *  a loaded doc down to nothing and the next store would write that out. */
function readIfPresent(abs: string): string | null {
  return readFileText(abs)?.raw ?? null;
}
/** The same, with whether its bytes are UTF-8: `raw` of one that is not is only to be shown. */
function readFileText(abs: string): { raw: string; utf8: boolean } | null {
  try {
    if (!fs.statSync(abs).isFile()) throw new Error('not a regular file'); // reading a named pipe would never return
    const bytes = fs.readFileSync(abs);
    return { raw: bytes.toString('utf8'), utf8: isUtf8(bytes) };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw err;
  }
}
function deleteSnapshot(name: string): void {
  lastSnapshot.delete(name);
  forgetTyped(name);
  forgetSave(name);
  try { fs.rmSync(snapPath(name), { force: true }); } catch { /* best effort */ }
}

/** Listeners told when an autosave commit actually landed (autopush hooks here). */
const autoCommitListeners: Array<(projectId: string, branch: string, push: boolean) => void> = [];
/** `push`: false for a commit autopush must not follow. */
export function onAutoCommit(cb: (projectId: string, branch: string, push: boolean) => void): void { autoCommitListeners.push(cb); }
/** An agent write committed on its own, outside the debounce: the same listeners must hear it. */
export function notifyCommitted(projectId: string, branch: string, push = true): void { for (const cb of autoCommitListeners) cb(projectId, branch, push); }

/** Overridable so tests can exercise the debounced commit without 20 s waits. */
const AUTOCOMMIT_DEBOUNCE_MS = Number(process.env.ALDINE_AUTOCOMMIT_MS || '') || 20_000;

const autosaving = new Set<string>();

/** Debounced auto-commit per project::branch after edits settle. One debounce
 *  window with mixed human and agent work must never co-mingle the two into
 *  one wrongly-attributed commit (UX.md: git is the audit ledger;
 *  HistoryPanel/session review key on the author string) — the ordering rule
 *  (attributed paths first under their author + intent, then the anonymous
 *  sweep) lives in gitops.autoCommit, which takes the attribution only while
 *  it holds the repo lock. The attribution lives in gitops, OUTSIDE the
 *  debounce args — the debounce is last-writer-wins, and a human keystroke
 *  scheduling anonymously after an agent write must not erase the agent's
 *  attribution (or vice versa); an explicit whole-tree commit in the window
 *  consumes it. */
const scheduleAutoCommit = debouncePerKey<[]>(AUTOCOMMIT_DEBOUNCE_MS, (key) => {
  const [projectId, branch] = key.split('::');
  // A project or branch deleted inside the debounce window has nothing left
  // to commit; that is the ordinary end of a test or a trash action, not an error.
  if (!fs.existsSync(branchDir(projectId, branch))) return;
  autosaving.add(key);
  autosave(projectId, branch)
    .then((r) => { if (r && r.committed) notifyCommitted(projectId, branch); })
    .catch((err) => console.error('[collab] autocommit failed', err.message))
    .finally(() => autosaving.delete(key));
});
/** Edits of this branch wait for their own commit, which autopush follows. */
export const autosavePending = (projectId: string, branch: string): boolean => scheduleAutoCommit.pending(`${projectId}::${branch}`) || autosaving.has(`${projectId}::${branch}`);

/** Schedule the same debounced auto-commit for non-collab writes (REST file
 *  upload / rename / reference add, MCP tools) so working-tree changes reach
 *  git history even when no Yjs doc is open — not just on the next manual
 *  push. Agent (MCP) callers pass their stated intent + AGENT_COMMIT_AUTHOR +
 *  the touched paths, which commit separately from the anonymous sweep.
 *  Agent (MCP) callers invoke this inside gitops.withRepoLock, in the same
 *  synchronous run as their disk write, after checkpointPathsHeld — the lock
 *  is what keeps an in-flight autosave from staging the write before it is
 *  attributed. */
export function scheduleCommit(projectId: string, branch: string, message?: string, author?: string, paths?: string[]): void {
  if (message && author && paths?.length) registerAttributedPaths(projectId, branch, message, author, paths);
  scheduleAutoCommit(`${projectId}::${branch}`);
}

/**
 * Land an agent write in history right away, from the snapshots the tool held
 * while applying it (gitops.commitAgentWriteHeld). `hash` is the commit made;
 * null with `unchanged` when the write left every file as HEAD has it (nothing
 * to commit, nothing pending), null without it when git refused: a refused
 * commit leaves the delta registered for the debounced sweep to retry under
 * Claude's name, so it can never surface as an anonymous autosave. Callers
 * hold the repo lock.
 */
export async function commitAgentWrite(projectId: string, branch: string, files: Array<{ path: string; before: string | Buffer | null; after: string }>, message: string): Promise<{ hash: string | null; unchanged: boolean }> {
  try {
    const res = await commitAgentWriteHeld(projectId, branch, files, message);
    if (!res.committed) return { hash: null, unchanged: true };
    noteEdit(projectId, branch, AGENT_EDITOR);
    notifyCommitted(projectId, branch);
    return { hash: res.hash ?? null, unchanged: false };
  } catch (err) {
    console.warn(`[collab] commit of ${files.map((f) => f.path).join(', ')} failed, left for the autosave: ${(err as Error).message}`);
    noteEdit(projectId, branch, AGENT_EDITOR);
    scheduleCommit(projectId, branch, message, AGENT_COMMIT_AUTHOR, files.map((f) => f.path));
    return { hash: null, unchanged: false };
  }
}

/** Who typed into each loaded doc since its last write to disk. A write
 *  hands them to gitops with the path, so the commit that takes those bytes
 *  names them; typing that cancels out before a write names nobody. */
const docWriters = new Map<string, Map<string, Writer>>();

/** Docs evicted because their file/branch was deleted — never write these back. */
const tombstoned = new Map<string, ReturnType<typeof setTimeout> | null>();
/** How long a deleted file's documents stay refused. */
const GONE_MS = 5000;
/** Paths whose deletion is under way: their documents are closed, while the
 *  files are there until what they hold is committed. Nothing else says so:
 *  the tombstone goes after GONE_MS, and at once when a refresh finds the file. */
const deleting = new Set<{ projectId: string; branch: string; path: string }>();
function beingDeleted(name: string): boolean {
  if (!deleting.size) return false;
  const at = parseDocName(name);
  const key = at && nameKey(at.filePath);
  return !!at && [...deleting].some((d) => d.projectId === at.projectId && d.branch === at.branch && (key === nameKey(d.path) || key!.startsWith(`${nameKey(d.path)}/`)));
}
/** No document under this name may load, be written or take an edit. */
const isGone = (name: string): boolean => tombstoned.has(name) || beingDeleted(name);
/** Keeps the documents at and under `path` closed until the returned function
 *  is called, and for a while after it: a tab that asks for one before the
 *  deletion can be undone would begin a new, empty document. A file still
 *  there then, as its deletion failed, opens again. */
export function holdForDeletion(projectId: string, branch: string, filePath: string, files: readonly string[]): () => void {
  const held = { projectId, branch, path: filePath };
  deleting.add(held);
  return () => {
    if (!deleting.delete(held)) return;
    for (const f of files) if (!fileExists(projectId, branch, f)) tombstone(docName(projectId, branch, f), GONE_MS);
    if (fileExists(projectId, branch, filePath)) reviveDocs(projectId, branch);
  };
}
/** Documents of a deleted branch. By document, not by name: the name may be a new branch's already. */
const ended = new WeakSet<Y.Doc>();

/** Closes a socket whose document is no longer the one the client has. The
 *  reason is a wire identifier (web: CodePane). */
class DocEnded extends Error {
  readonly code = 4410;
  constructor(readonly reason: 'branch-gone' | 'doc-replaced') { super(reason); }
}
const known = new WeakSet<object>();
const refused = new WeakSet<object>();

/** The beginning given to an empty document stored before documents had one: the
 *  same for all of these, so that a page still open from then is known by it.
 *  Such a page began with nothing, and merging it can double nothing. */
const LATE_BEGINNING = 1;
function beginLate(document: Y.Doc): void {
  const d = new Y.Doc();
  d.clientID = LATE_BEGINNING;
  d.getText(TEXT_KEY).insert(0, ' ');
  d.getText(TEXT_KEY).delete(0, 1);
  Y.applyUpdate(document, Y.encodeStateAsUpdate(d));
}

/** Whether a client at `state` has the text of another document under this
 *  name: of a deleted branch, of a file made again. Every document begins with
 *  characters (or, empty, an edit) only its own copies know. Merged, both texts
 *  would be in it. */
function otherDocument(document: Y.Doc, state: Uint8Array): boolean {
  const mine = Y.decodeStateVector(state);
  const theirs = Y.decodeStateVector(Y.encodeStateVector(document));
  return mine.size > 0 && theirs.size > 0 && !theirs.has(LATE_BEGINNING) && ![...mine.keys()].some((c) => theirs.has(c));
}

/** sha1 of the on-disk content per loaded doc — lets us skip redundant disk
 *  writes when a debounced store is unchanged, without a per-store read-back.
 *  Kept in sync with disk at load / refresh / evict / unload; a stale entry
 *  would silently drop a real edit, so every disk-changing path updates it. */
const lastWritten = new Map<string, string>();
const sha1 = (s: string) => crypto.createHash('sha1').update(s).digest('hex');

/** Loaded docs whose file ends every line with CRLF. Y.Text holds LF only:
 *  editors count "\r\n" as one character, so CR bytes in the shared text put
 *  every client's offsets one behind per line above the edit. The file gets
 *  its CRLF back whenever it is written. */
const crlfDocs = new Set<string>();

/** Loaded docs whose file is not UTF-8. They show it, take no edit and are never stored. */
const notUtf8Docs = new Set<string>();

/** A file's text as an open document holds it: LF only, the text editor
 *  offsets (comment anchors among them) count in. `crlf` when every line of
 *  the file ends with CRLF, so text edited from it is stored with CRLF again. */
export function docView(raw: string): { text: string; crlf: boolean } {
  if (!raw.includes('\r')) return { text: raw, crlf: false };
  const crlf = raw.split('\r\n').length - 1;
  return {
    text: raw.replace(/\r\n?/g, '\n'),
    crlf: crlf > 0 && crlf === raw.split('\n').length - 1 && crlf === raw.split('\r').length - 1,
  };
}

export const withCrlf = (text: string) => text.replace(/\r\n?/g, '\n').replace(/\n/g, '\r\n');

/** `raw` as doc `name` holds it; records whether its file uses CRLF throughout. */
function adoptLineEndings(name: string, raw: string): string {
  const view = docView(raw);
  if (view.crlf) crlfDocs.add(name);
  else crlfDocs.delete(name); // mixed or bare-CR endings: the first save writes LF
  return view.text;
}

/** The bytes doc `name`'s text is stored as on disk. */
function diskText(name: string, text: string): string {
  return crlfDocs.has(name) ? withCrlf(text) : text;
}

/** A snapshot written while Y.Text still held the file's CRs, migrated in
 *  place: only the CRs go, so every other character keeps its identity and
 *  edits a client made against the older state merge where they were made,
 *  not after a reseeded copy of the whole text. */
function dropCarriageReturns(text: Y.Text, held: string): void {
  for (let i = held.length - 1; i >= 0; i--) {
    if (held[i] !== '\r') continue;
    text.delete(i, 1);
    if (held[i + 1] !== '\n') text.insert(i, '\n');
  }
}

/**
 * Edit `text` from `before` (what it holds from offset `base` on) to `after`
 * by the changed spans only, back to front so each span's offsets still
 * hold. A whole-text delete and insert would move every collaborator's
 * cursor to the top and orphan keystrokes in flight. Returns the inserted
 * spans in the new text's offsets (empty ones where text only went).
 */
function applyTextDiff(text: Y.Text, before: string, after: string, base = 0): Array<{ from: number; to: number }> {
  const spans = diffSpans(before, after);
  for (let i = spans.length - 1; i >= 0; i--) {
    const s = spans[i];
    if (s.to > s.from) text.delete(base + s.from, s.to - s.from);
    if (s.insert) text.insert(base + s.from, s.insert);
  }
  let shift = base;
  return spans.map((s) => {
    const from = s.from + shift;
    shift += s.insert.length - (s.to - s.from);
    return { from, to: from + s.insert.length };
  });
}

/**
 * Where Claude changed a document: a side map in the doc itself, so the
 * marks travel with its updates and snapshot and stay on the text they
 * were made on while people edit around them (Yjs relative positions).
 * `ins` spans text Claude wrote, `del` is the point where it removed text.
 * The key and the entry shape are a wire format the web editor reads
 * (editor/agentMarks.ts).
 */
export const AGENT_EDITS_KEY = 'agentEdits';
interface AgentMark { k: 'ins' | 'del'; a: unknown; b?: unknown; t: number }
/** Marks a doc keeps: the newest, and none older than this. Each person sees
 *  the ones newer than their review mark, which the server cannot bound. */
const AGENT_MARKS_MAX = 400;
const AGENT_MARKS_MAX_AGE_MS = 30 * 24 * 3600_000;
let agentMarkSeq = 0;

function markAgentSpans(doc: Y.Doc, spans: Array<{ from: number; to: number }>): void {
  if (!spans.length) return;
  const text = doc.getText(TEXT_KEY);
  const marks = doc.getMap<AgentMark>(AGENT_EDITS_KEY);
  const t = Date.now();
  const rel = (index: number, assoc?: number) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, index, assoc));
  for (const s of spans) {
    const key = `${t.toString(36)}.${(agentMarkSeq++).toString(36)}`;
    // The end sticks to the last character written, so typing right after
    // the span does not grow it.
    marks.set(key, s.to > s.from ? { k: 'ins', a: rel(s.from), b: rel(s.to, -1), t } : { k: 'del', a: rel(s.from), t });
  }
  const kept = [...marks.entries()].sort((x, y) => y[1].t - x[1].t);
  kept.forEach(([key, m], i) => { if (i >= AGENT_MARKS_MAX || t - m.t > AGENT_MARKS_MAX_AGE_MS) marks.delete(key); });
}

/**
 * An agent write to a file no editor has loaded: its marks go into the
 * snapshot the doc will load from, built from the text before the write
 * (`before`, the file's bytes then; null for a new file). A snapshot that
 * lags that text (a pull or a REST write while the file was closed) is
 * brought up to it first, unmarked: that change is not Claude's.
 */
function markClosedDoc(name: string, before: string | Buffer | null, afterRaw: string): void {
  if (isGone(name)) return;
  const base = before === null ? '' : docView(typeof before === 'string' ? before : before.toString('utf8')).text;
  const after = docView(afterRaw).text;
  const scratch = new Y.Doc();
  try {
    if (fs.existsSync(savePath(name))) { finishSave(name); return; } // its text and the write are merged, unmarked
    const snap = readSnapshot(name);
    if (snap) Y.applyUpdate(scratch, snap);
    const text = scratch.getText(TEXT_KEY);
    const held = text.toString();
    if (held.includes('\r')) return; // an old snapshot onLoadDocument migrates first
    scratch.transact(() => {
      if (held !== base) applyTextDiff(text, held, base);
      markAgentSpans(scratch, applyTextDiff(text, base, after));
    });
    fs.mkdirSync(YJS_DIR, { recursive: true });
    replaceFileDurable(snapPath(name), Y.encodeStateAsUpdate(scratch));
  } catch (err) {
    console.error('[collab] marking an agent write failed', (err as Error).message);
  } finally {
    scratch.destroy();
  }
}

/** Live-doc text in its file's line endings, for commits built from a snapshot of the doc. */
export function inFileLineEndings(projectId: string, branch: string, filePath: string, text: string): string {
  return diskText(docName(projectId, branch, filePath), text);
}

/** Takes no edits for `ms`, by default until untombstone. */
export function tombstone(name: string, ms?: number): void {
  untombstone(name);
  tombstoned.set(name, ms === undefined ? null : setTimeout(() => tombstoned.delete(name), ms));
}
export function untombstone(name: string): void {
  const timer = tombstoned.get(name);
  if (timer) clearTimeout(timer);
  tombstoned.delete(name);
}

// Per-branch change log behind the content version: the version at which each
// path last changed on disk, plus a watermark for tree-wide rewrites (git
// merge/revert/reset), after which every path — listed or not — counts
// as changed. Conflict checks compare one path's version with the caller's
// base, so a write to one file never conflicts with a read of another.
// Per process (like the version itself): docs/SCALING.md sticky routing.
//
// Invariants the tests pin:
//  I1 contentVersion(b) is monotonic per process and bumps on every disk
//     change of branch content (indexes.ts, compile results and listings key
//     on it unchanged).
//  I2 fileVersion(P) <= contentVersion(b); every entry in `paths` is > `tree`
//     (paths is cleared whenever tree moves), so `paths.get(P) ?? tree` is
//     the max of the two.
//  I3 A write of P with base V is refused iff fileVersion(P) > V (P changed
//     after the read) or V > contentVersion(b) (V is from another process
//     lifetime or node — unknowable, so refused rather than trusted).
//  I4 A path nobody wrote since the last tree-wide mark has fileVersion =
//     tree; a brand-new path therefore conflicts only with a git-level
//     rewrite after V.
//  I5 writeDocToDisk marks its path only when the bytes actually change, so
//     pending typing in the SAME file still conflicts and pending typing in
//     another file does not.
interface BranchChanges { version: number; paths: Map<string, number>; tree: number }
const branchChanges = new Map<string, BranchChanges>();
const changesKey = (projectId: string, branch: string) => `${projectId}::${branch}`;
function changesOf(projectId: string, branch: string): BranchChanges {
  const k = changesKey(projectId, branch);
  let c = branchChanges.get(k);
  if (!c) { c = { version: 0, paths: new Map(), tree: 0 }; branchChanges.set(k, c); }
  return c;
}
// "./main.tex" and "main.tex" are one file; a key mismatch would miss a conflict.
const pathKey = (p: string) => path.posix.normalize(p);

export function contentVersion(projectId: string, branch: string): number {
  return branchChanges.get(changesKey(projectId, branch))?.version ?? 0;
}
/**
 * Counts every change of a branch's files as the editors have them, before
 * they reach the disk: what a live page and a typeset are compared by (live.ts).
 * Unlike contentVersion it moves with each keystroke. Per process, like that one.
 */
const textRevs = new Map<string, number>();
export const textRev = (projectId: string, branch: string): number => textRevs.get(changesKey(projectId, branch)) ?? 0;
/** `paths`: null when any file may have changed. */
export interface TextChange { projectId: string; branch: string; paths: string[] | null; rev: number }
const textListeners: Array<(change: TextChange) => void> = [];
export function onTextChange(cb: (change: TextChange) => void): void { textListeners.push(cb); }
function textChanged(projectId: string, branch: string, paths: string[] | null): void {
  const rev = textRev(projectId, branch) + 1;
  textRevs.set(changesKey(projectId, branch), rev);
  for (const cb of textListeners) cb({ projectId, branch, paths, rev });
}

/** Bump the branch version once and record it as the last-change version of each path. */
export function markPathsChanged(projectId: string, branch: string, paths: string[]): number {
  const c = changesOf(projectId, branch);
  c.version += 1;
  for (const p of paths) c.paths.set(nameKey(pathKey(p)), c.version);
  // An open document's own changes were counted as they were typed.
  const closed = paths.map(pathKey).filter((p) => !loadedDoc(docName(projectId, branch, p)));
  if (closed.length) textChanged(projectId, branch, closed);
  return c.version;
}
/** Bump the branch version and count every path — known or not — as changed at it. */
export function markTreeChanged(projectId: string, branch: string): number {
  const c = changesOf(projectId, branch);
  c.version += 1;
  c.tree = c.version;
  c.paths.clear();
  textChanged(projectId, branch, null);
  return c.version;
}
/** The branch version at which `filePath` last changed (0 = untouched this process lifetime). */
export function fileVersion(projectId: string, branch: string, filePath: string): number {
  const c = branchChanges.get(changesKey(projectId, branch));
  if (!c) return 0;
  return c.paths.get(nameKey(pathKey(filePath))) ?? c.tree;
}
export interface VersionConflict { error: 'version_conflict'; currentVersion: number; fileVersion: number; reason: string }
/** null when a write of `filePath` at `baseVersion` is safe; else the conflict
 *  body every caller returns verbatim. `reason` names the rule of I3 that
 *  fired: the two need different recoveries (re-read this file, or drop a
 *  base that no process on this branch ever issued). */
export function versionConflict(projectId: string, branch: string, filePath: string, baseVersion: number): VersionConflict | null {
  const currentVersion = contentVersion(projectId, branch);
  const fv = fileVersion(projectId, branch, filePath);
  if (fv <= baseVersion && baseVersion <= currentVersion) return null;
  const reason = baseVersion > currentVersion
    ? `base_version ${baseVersion} is newer than the branch's contentVersion ${currentVersion} — it was not issued by this server process (a restart or another node); re-read the file and use the contentVersion that read returns`
    : `"${filePath}" changed after version ${baseVersion} (its fileVersion is now ${fv}) — re-read it and retry with the contentVersion that read returns`;
  return { error: 'version_conflict', currentVersion, fileVersion: fv, reason };
}

/** Ephemeral coordination docs (e.g. the comment-change signal) are never written to disk. */
function isSignalDoc(filePath: string): boolean {
  return filePath.startsWith('.aldine/');
}

/** Whether a document may be stored at `filePath`: the names the
 *  file routes accept. A document over `.git/config` or a hook would run code
 *  on the server at the next git command; one over '.' names the branch
 *  directory itself. */
function isProjectFile(filePath: string): boolean {
  const norm = importPath(filePath);
  return norm !== null && !isHiddenPath(filePath);
}
/** Whether a document may load for `filePath`. A name too long for most file
 *  systems (macOS counts letters, not bytes) only if a file has it already. */
const mayOpen = (at: { projectId: string; branch: string; filePath: string }): boolean =>
  isProjectFile(at.filePath) && (!overlongName(importPath(at.filePath)!) || fileExists(at.projectId, at.branch, at.filePath));

/** Whether no file can be stored at `filePath` as the folder is now: it is a
 *  folder itself, or a file is where one of its folders would be. */
function noPlaceFor(dir: string, filePath: string): boolean {
  let cur = dir;
  const segs = importPath(filePath)!.split('/');
  for (const [i, seg] of segs.entries()) {
    cur = path.join(cur, seg);
    const st = fs.statSync(cur, { throwIfNoEntry: false });
    if (!st) return false;
    if (st.isDirectory() === (i === segs.length - 1)) return true;
  }
  return false;
}

/**
 * Documents whose load hook has run to its end. Hocuspocus registers a
 * document before that hook starts and keeps it registered while the hook
 * awaits (and, after a failed load, until the unload), so for that time an
 * empty document stands under the file's name. Stored, it would replace the
 * file and its snapshot with nothing; refreshed from disk, it would be
 * seeded with operations no snapshot or open tab knows.
 */
const seeded = new WeakSet<Y.Doc>();

/** Whether `doc` is the registered document of `name` and has not loaded:
 *  nothing may read its text as the file's or write to it. */
function stillLoading(name: string, doc: Y.Doc): boolean {
  return !seeded.has(doc) && hocuspocus.documents.get(name) === doc;
}

/** The registered document of `name` once it has loaded. */
function loadedDoc(name: string): Y.Doc | undefined {
  const doc = hocuspocus.documents.get(name) as Y.Doc | undefined;
  return doc && seeded.has(doc) ? doc : undefined;
}

/**
 * A branch whose files git is rewriting under its open documents
 * (rewriteUnderDocs). `docs` holds each document as it was when the files were
 * last brought in step with it; `deferred` the ones a store came for since.
 */
interface Hold {
  docs: Map<string, { doc: Y.Doc; state: Uint8Array; text: string }>;
  deferred: Map<string, Y.Doc>;
  /** The text saveTyped last put aside, by document. */
  aside: Map<string, string>;
  /** saveTyped failed and said so. */
  told?: boolean;
  /** The project is shut (rewriting.ts): nothing is stored until further notice, and the tabs know. */
  shut?: boolean;
}
const holds = new Map<string, Hold>();
function inShutHold(name: string): boolean {
  const at = parseDocName(name);
  const hold = at && holds.get(changesKey(at.projectId, at.branch));
  return !!hold?.shut && hold.docs.has(name);
}

/** For shutdown: waits for running rewrites, however long git needs. Storing
 *  a document before git is done would put the old version of its file back,
 *  and the typing would be merged in twice. The supervisor may kill the
 *  process first: what was typed is put aside for recoverTyped meanwhile. */
export async function settleForShutdown(): Promise<void> {
  const all = () => { for (const h of holds.values()) putAside(h); };
  all();
  const timer = setInterval(all, 1000);
  try { await branchesSettled(); } finally { clearInterval(timer); }
  all(); // of a project that stays shut; the next start goes on with it
}
const putAside = (h: Hold) => { for (const [name, { doc }] of h.docs) saveTyped(h, name, doc); };

function forgetTyped(name: string): void {
  try { fs.rmSync(typedPath(name), { force: true }); } catch { /* read again at the next start, which changes nothing */ }
}

/**
 * What people typed during a hold exists in memory only. It is put aside here,
 * the document's name on the first line and its state after it, so that a
 * process killed before git is done loses none of it.
 */
function saveTyped(hold: Hold, name: string, doc: Y.Doc): void {
  const text = doc.getText(TEXT_KEY).toString();
  if (text === (hold.aside.get(name) ?? hold.docs.get(name)?.text)) return;
  try {
    fs.mkdirSync(YJS_DIR, { recursive: true });
    replaceFileDurable(typedPath(name), Buffer.concat([Buffer.from(`${name}\n`), Y.encodeStateAsUpdate(doc)]));
    hold.aside.set(name, text);
    hold.told = false;
  } catch (err) {
    if (!hold.told) console.error('[collab] could not put typed text aside', (err as Error).message);
    hold.told = true;
  }
}

function textIn(state: Uint8Array): string {
  const doc = new Y.Doc();
  try { Y.applyUpdate(doc, state); return doc.getText(TEXT_KEY).toString(); } finally { doc.destroy(); }
}

/**
 * For the start, before any document loads: finishes what mergeRewritten
 * could not because the process was killed during a hold. The snapshot is the
 * document as it was flushed before git began; the file is what git made of
 * it, or still the same; the typing is merged into that. A project an old git still
 * rewrites is passed over, and named here once that is done.
 */
export function recoverTyped(project?: string): void {
  let files: string[] = [];
  try { files = fs.readdirSync(YJS_DIR).filter((f) => f.endsWith('.typed')); } catch { return; }
  const later = new Set<string>();
  for (let f of files) {
    if (!fs.existsSync(path.join(YJS_DIR, f))) continue; // moved to the name of another one here
    const doc = new Y.Doc();
    try {
      const bytes = fs.readFileSync(path.join(YJS_DIR, f));
      const end = bytes.indexOf(10);
      const name = bytes.subarray(0, end).toString();
      const at = parseDocName(name);
      if (at && passOver(at, project)) continue;
      if (at && withoutSnapshot(name, f)) {
        Y.applyUpdate(doc, bytes.subarray(end + 1));
        const text = doc.getText(TEXT_KEY).toString();
        const dir = branchDir(at.projectId, at.branch);
        if (fs.existsSync(dir)) {
          const file = readFileText(safeJoin(dir, at.filePath));
          if (!file?.utf8 || docView(file.raw).text !== text) keepBeside(at, text, 'it was typed under another form of the name, whose snapshot is gone');
        }
        fs.rmSync(path.join(YJS_DIR, f), { force: true });
        inPlace(name, f); // it may have kept the other form's files from being taken over
        if (fs.existsSync(path.join(YJS_DIR, f))) files.push(f);
        continue;
      }
      if (at && !inPlace(name, f)) {
        // Another form of the name has something pending too, which comes first.
        if (!fs.existsSync(typedPath(name))) finishSave(name);
        if (!inPlace(name, f)) {
          if (!later.has(f)) files.push(f);
          later.add(f);
          continue;
        }
      }
      f = path.basename(typedPath(name)); // an older one may just have been moved there
      const dir = at && branchDir(at.projectId, at.branch);
      if (at && dir && fs.existsSync(dir)) {
        const abs = safeJoin(dir, at.filePath);
        // A record that speaks for the snapshot: a save cut off here before, or
        // one from before the pull. The file is brought up to it first, or its
        // text would count as taken out.
        if (saveCutOff(name)) {
          if (addsNothing(readSnapshot(name)!, bytes.subarray(end + 1))) { // finishSaves goes on from the record
            fs.rmSync(path.join(YJS_DIR, f), { force: true });
            continue;
          }
          finishSave(name);
        }
        const file = readFileText(abs);
        const raw = file?.raw ?? null;
        const snap = readSnapshot(name);
        const text = doc.getText(TEXT_KEY);
        if (file && !file.utf8) {
          Y.applyUpdate(doc, bytes.subarray(end + 1));
          if (!snap || textIn(snap) !== text.toString()) keepBeside(at, text.toString(), NOT_UTF8);
          deleteSnapshot(name);
          fs.rmSync(path.join(YJS_DIR, f), { force: true });
          continue;
        }
        if (raw !== null && snap) {
          Y.applyUpdate(doc, snap);
          const content = adoptLineEndings(name, raw);
          const flushed = Y.encodeStateAsUpdate(doc);
          Y.applyUpdate(doc, bytes.subarray(end + 1));
          // Nothing new: killed after the merged document was stored, before its
          // file was. The older file must not take the typing out again.
          if (!Buffer.from(flushed).equals(Y.encodeStateAsUpdate(doc))) applyAsEditTo(doc, flushed, textIn(flushed), content);
        }
        // Without a snapshot nothing says what in the state was typed: the file stays as it is.
        if (raw === null || snap) {
          if (raw === null) Y.applyUpdate(doc, bytes.subarray(end + 1));
          // As any save. What was put aside goes once snapshot and record both
          // have it, and before the file: a file written while neither says so
          // would get the typing a second time, and typed text left behind
          // after the save would undo what changes the file later.
          const state = Y.encodeStateAsUpdate(doc);
          if (!noteSave(name, abs, state).noted) throw new Error('the save could not be noted');
          writeSnapshot(name, doc, state);
          lastSnapshot.delete(name);
          if (!saveCutOff(name, state)) throw new Error('the snapshot could not be written');
          fs.rmSync(path.join(YJS_DIR, f), { force: true });
          writeProjectFile(abs, diskText(name, text.toString()));
          forgetSave(name);
          markPathsChanged(at.projectId, at.branch, [at.filePath]);
          scheduleAutoCommit(`${at.projectId}::${at.branch}`);
          console.log(`[collab] ${name}: brought back what was typed before the server was killed`);
        } else console.error(`[collab] ${name}: no snapshot, so what was typed before the server was killed is lost`);
        lastSnapshot.delete(name);
        crlfDocs.delete(name);
      }
      fs.rmSync(path.join(YJS_DIR, f), { force: true });
    } catch (err) {
      console.error(`[collab] could not bring back typed text from ${f}`, (err as Error).message);
    } finally { doc.destroy(); }
  }
}

/** Documents whose save is unfinished, with the snapshots its record speaks
 *  for: the file could not be written, or another server may still be at it. */
const unfinished = new Map<string, string[]>();
function forgetSave(name: string): void {
  unfinished.delete(name);
  try { fs.rmSync(savePath(name), { force: true }); } catch { /* it speaks for this snapshot only */ }
}

/** Whether a record speaks for the snapshot in place (and that is `state`). */
function saveCutOff(name: string, state?: Uint8Array): boolean {
  const snap = fs.existsSync(savePath(name)) && readSnapshot(name);
  if (!snap || (state && !Buffer.from(state).equals(snap))) return false;
  return !!readSaveRecord(savePath(name))?.states.includes(hashOf(snap));
}

/** Whether `state` has nothing that is not in `snap`. */
function addsNothing(snap: Uint8Array, state: Uint8Array): boolean {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snap);
    const before = Buffer.from(Y.encodeStateAsUpdate(doc));
    Y.applyUpdate(doc, state);
    return before.equals(Y.encodeStateAsUpdate(doc));
  } finally { doc.destroy(); }
}

/**
 * Bring the file of a document that is not loaded in step with its snapshot,
 * when the save that wrote the snapshot never got to the file. Nothing without
 * a record of such a save: then a file that differs was changed by something
 * else, and it wins (onLoadDocument). Throws when the file cannot be written,
 * and the record stays.
 */
function finishSave(name: string): void {
  const file = savePath(name);
  if (!fs.existsSync(file)) { unfinished.delete(name); return; }
  const rec = readSaveRecord(file);
  const at = parseDocName(name);
  const snap = rec && at && readSnapshot(name);
  if (!snap || !rec.states.includes(hashOf(snap)) || isGone(name)) { forgetSave(name); return; }
  const dir = branchDir(at.projectId, at.branch);
  if (!fs.existsSync(dir)) return; // a worktree comes back when its branch is opened
  unfinished.set(name, rec.states);
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, snap);
    const text = doc.getText(TEXT_KEY);
    const typed = text.toString();
    const aside = (why: string) => { if (rec.torn || typed !== docView(rec.base?.toString('utf8') ?? '').text) keepBeside(at, typed, why); deleteSnapshot(name); };
    let abs: string;
    try { abs = safeJoin(dir, at.filePath); } catch (err) { aside((err as Error).message); return; }
    if (noPlaceFor(dir, at.filePath)) { aside('a file is where its folder was, or a folder where it was'); return; }
    const bytes = fileBytes(abs);
    // In pieces from a try of this process, or from one before the start.
    const pieces = isTorn(name, abs) ? torn.get(name)! : bytes && rec.torn === hashOf(bytes) ? { hash: rec.torn, was: rec.base } : null;
    if (pieces) torn.set(name, pieces);
    const now = pieces ? pieces.was && { raw: pieces.was.toString('utf8'), utf8: true } : readFileText(abs);
    if (now && !now.utf8) { aside(NOT_UTF8); return; }
    const base = docView(rec.base?.toString('utf8') ?? '');
    const theirs = now && docView(now.raw);
    if (theirs?.text === typed && !pieces) { forgetSave(name); return; }
    const crlf = (theirs ?? base).crlf;
    const changed = pieces ? !!pieces.unseen : !!now && now.raw !== rec.base?.toString('utf8');
    if (changed) {
      const merged = mergeCutOffSave(base.text, typed, theirs!.text);
      if (merged === null) { forgetSave(name); return; }
      doc.transact(() => { applyTextDiff(text, typed, merged); });
    }
    // The file before the snapshot: killed in between, the record still
    // speaks for the snapshot, and the file is seen to have the typing.
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const out = crlf ? withCrlf(text.toString()) : text.toString();
    try { writeProjectFile(abs, pieces ? Buffer.from(out) : out); } catch (err) {
      noteTorn(name, abs, bytes);
      const t = torn.get(name);
      if (t && changed) {
        // The change made elsewhere is no longer in the file: the snapshot takes it.
        t.unseen = true;
        const state = Y.encodeStateAsUpdate(doc);
        const states = [hashOf(state), ...rec.states].slice(0, 4);
        try {
          writeSaveRecord(file, { ...rec, states, torn: t.hash });
          unfinished.set(name, states);
          if (writeSnapshot(name, doc, state)) t.unseen = false;
        } catch { /* as above */ }
        lastSnapshot.delete(name);
      }
      throw err;
    }
    torn.delete(name);
    writeSnapshot(name, doc);
    lastSnapshot.delete(name); // kept for loaded documents only
    forgetSave(name);
    markPathsChanged(at.projectId, at.branch, [at.filePath]);
    scheduleAutoCommit(`${at.projectId}::${at.branch}`);
    console.log(`[collab] ${name}: finished a save that was cut off`);
  } finally { doc.destroy(); }
}

/** A record this recent may belong to a save another server is in the middle of. */
const SAVE_UNDER_WAY_MS = 10_000;

const passOver = (at: { projectId: string }, project?: string) => (project ? at.projectId !== project : outlivedRewrite(at.projectId));

/** For the start, after recoverTyped and before any document loads; `project` as there. */
export function finishSaves(project?: string): void {
  let files: string[] = [];
  try { files = fs.readdirSync(YJS_DIR); } catch { return; }
  for (const f of files) if (f.endsWith('.saving.tmp') && !project) fs.rmSync(path.join(YJS_DIR, f), { force: true });
  files = files.filter((f) => f.endsWith('.saving'));
  const later = new Set<string>();
  for (const f of files) {
    const file = path.join(YJS_DIR, f);
    try {
      const rec = readSaveRecord(file);
      const at = rec && parseDocName(rec.name);
      if (!at) { fs.rmSync(file, { force: true }); continue; }
      if (passOver(at, project)) continue;
      if (!inPlace(rec.name, f)) { // as in recoverTyped
        if (!later.has(f)) files.push(f);
        later.add(f);
        continue;
      }
      if (process.env.REDIS_URL && Date.now() - fs.statSync(savePath(rec.name)).mtimeMs < SAVE_UNDER_WAY_MS) { unfinished.set(rec.name, rec.states); continue; }
      finishSave(rec.name);
    } catch (err) { console.error(`[collab] could not finish the save in ${f}: ${(err as Error).message}`); }
  }
}

/**
 * Let git rewrite the files of a branch while people type in it, without
 * losing a character of either side. Callers hold the repo lock.
 *
 * The open documents are flushed and `rewrite` is called with their texts. It
 * commits, merges or resets, and resolves to the paths it rewrote on disk.
 * Until then no document is stored: a store in between would put the old
 * version of a file back over the new one. Each rewritten file then reaches
 * its document as an edit made to the text that was flushed, so Yjs merges it
 * with whatever was typed meanwhile. A diff against the document as it is by
 * then would delete that typing.
 */
export async function rewriteUnderDocs(projectId: string, branch: string, rewrite: (open: Map<string, string>) => Promise<string[]>): Promise<void> {
  const key = changesKey(projectId, branch);
  const hold: Hold = { docs: new Map(), deferred: new Map(), aside: new Map() };
  const open = new Map<string, string>();
  // One synchronous run from the flush to the hold: the files are what the documents say.
  flushBranchDocs(projectId, branch);
  hocuspocus.documents.forEach((doc: Y.Doc, name: string) => {
    const p = parseDocName(name);
    if (!p || p.projectId !== projectId || p.branch !== branch || !isProjectFile(p.filePath) || isSignalDoc(p.filePath) || stillLoading(name, doc)) return;
    const text = doc.getText(TEXT_KEY).toString();
    hold.docs.set(name, { doc, state: Y.encodeStateAsUpdate(doc), text });
    open.set(p.filePath, text);
  });
  const finish = beginRewrite(projectId, branch);
  holds.set(key, hold);
  let changed: string[] = [];
  let done = false;
  try {
    changed = await rewrite(open);
    done = true;
  } finally {
    const settle = () => {
      if (holds.get(key) === hold) holds.delete(key);
      finish(!done || changed.length > 0); // whoever waits goes on after this tick
      mergeRewritten(projectId, branch, new Set(changed.map(nameKey)), hold);
      for (const name of hold.aside.keys()) forgetTyped(name);
    };
    // The caller learns now that it failed, also as a result; the files are whole only then.
    const later = takeBackOf(projectId);
    if (later) {
      const timer = setInterval(() => putAside(hold), 5000);
      hold.shut = true;
      const open = () => [...hold.docs].filter(([name, { doc }]) => hocuspocus.documents.get(name) === doc) as unknown as [string, { doc: LiveDoc }][];
      for (const [, { doc }] of open()) doc.broadcastStateless(storedMessage(false));
      void later.then(() => {
        clearInterval(timer);
        settle();
        if (projectDeleted(projectId)) return;
        for (const [name, { doc }] of open()) {
          storeOrRetry(name, doc);
          const f = failing.get(name);
          if (f?.lostSince) f.warned = true; // its tabs hear once it is stored
          else { answerAskers(doc); doc.broadcastStateless(storedMessage(true)); }
        }
      });
    } else settle();
  }
}

/** Bring `doc` to `content` by an edit made to `state`, whose text was `text`:
 *  Yjs merges it with what was typed since. Returns `state` with that edit. */
function applyAsEditTo(doc: Y.Doc, state: Uint8Array, text: string, content: string, agent = false): Uint8Array {
  const then = new Y.Doc();
  Y.applyUpdate(then, state);
  const before = Y.encodeStateVector(then);
  then.transact(() => {
    const spans = applyTextDiff(then.getText(TEXT_KEY), text, content);
    if (agent) markAgentSpans(then, spans);
  });
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(then, before), agent ? AGENT_ORIGIN : undefined);
  const after = Y.encodeStateAsUpdate(then);
  then.destroy();
  return after;
}

function mergeRewritten(projectId: string, branch: string, changed: Set<string>, hold: Hold): void {
  const unsaved = new Map(hold.deferred);
  for (const [name, { doc, state, text: flushed }] of hold.docs) {
    const filePath = parseDocName(name)!.filePath;
    const registered = hocuspocus.documents.get(name) === doc;
    if (!changed.has(nameKey(filePath)) || (!registered && !unsaved.has(name))) continue;
    let file: ReturnType<typeof readFileText>;
    try {
      const abs = safeJoin(branchDir(projectId, branch), filePath);
      if (isTorn(name, abs)) continue;
      file = readFileText(abs);
    }
    catch (err) {
      console.error(`[collab] could not read ${filePath} to merge it into its doc: ${(err as Error).message}`);
      continue;
    }
    const raw = file?.raw ?? null;
    const text = doc.getText(TEXT_KEY);
    if (file && !file.utf8 && !notUtf8Docs.has(name)) {
      const now = text.toString();
      unsaved.delete(name);
      endNotUtf8(name, doc, now === flushed ? null : diskText(name, now));
      continue;
    }
    if (file?.utf8) nowUtf8(name);
    if (raw === null) {
      // Deleted on the other side, and git found no edit here that it did not
      // know: the file goes, also from an editor that shows it. What was typed
      // since the flush git has not seen; that text stays and brings the file back.
      if (registered && text.toString() === flushed) { dropDoc(name); unsaved.delete(name); }
      else lastWritten.delete(name);
      continue;
    }
    const content = adoptLineEndings(name, raw);
    if (content !== flushed) applyAsEditTo(doc, state, flushed, content);
    lastWritten.set(name, sha1(diskText(name, content)));
    if (text.toString() !== content) unsaved.set(name, doc);
    else keepSnapshot(name, doc);
  }
  for (const [name, doc] of unsaved) {
    storeOrRetry(name, doc);
    if (!hocuspocus.documents.has(name)) { lastWritten.delete(name); lastSnapshot.delete(name); crlfDocs.delete(name); docWriters.delete(name); }
  }
  if (!changed.size) return;
  // Git wrote the file under another form of its name: the document goes on there, as after a rename.
  for (const p of openPaths(projectId, branch)) followForm(docName(projectId, branch, p));
  if ([...changed].some(hasOtherForms)) bumpCommentsSignal(projectId, branch);
  reviveDocs(projectId, branch);
  bumpFilesSignal(projectId, branch);
  markPathsChanged(projectId, branch, [...changed]);
}

/** A document whose file the disk has under another form of its name goes on
 *  under that one. Not while it cannot be stored: saveDone does it then. */
function followForm(name: string): void {
  const at = parseDocName(name)!;
  if (!hasOtherForms(at.filePath) || isSignalDoc(at.filePath)) return;
  const { projectId, branch, filePath } = at;
  const doc = loadedDoc(name);
  const listed = listedName(projectId, branch, filePath);
  if (!doc || listed === filePath || failing.has(name) || holds.has(changesKey(projectId, branch))) return;
  storeOrRetry(name, doc); // the file is what the next one opens with
  if (failing.has(name) || hocuspocus.documents.get(name) !== doc) return;
  const state = dropDoc(name);
  placeDocs(projectId, branch, new Map(state ? [[listed, state]] : []), [listed]);
  bumpFilesSignal(projectId, branch);
}

/** Stores one of several documents. One that fails is kept and tried again;
 *  the others must not wait for it. */
function storeOrRetry(name: string, doc: Y.Doc): void {
  try { writeDocToDisk(name, doc); } catch (err) { if (!failing.has(name)) console.error(`[collab] could not store ${name}: ${(err as Error).message}`); }
}

const NOT_UTF8 = 'it is no longer UTF-8';

/**
 * An open document whose text cannot go into its file any more: the file was
 * replaced by one that is not UTF-8, or a folder or a link is in its place.
 * The document ends, and an editor connecting again gets what is there now.
 * `typed`: what the document holds that no file has, kept beside it.
 */
function endBeside(name: string, doc: Y.Doc, typed: string | null, why: string): void {
  const at = parseDocName(name)!;
  if (typed !== null) keepBeside(at, typed, why); // first: when it cannot be written, the document has to stay
  if (hocuspocus.documents.get(name) === doc) {
    dropDoc(name);
    takeDocState(at.projectId, at.branch, at.filePath); // of the text, not of what the file is now
    untombstone(name);
  }
  ended.add(doc);
}

/** The document's text for its file, null when that is what was last stored. */
function unstoredText(name: string, doc: Y.Doc): string | null {
  const text = diskText(name, doc.getText(TEXT_KEY).toString());
  return lastWritten.get(name) === sha1(text) && !torn.has(name) ? null : text;
}

/** endBeside for one of several documents: when it fails, the document is tried again like a failed save. */
function endNotUtf8(name: string, doc: Y.Doc, typed: string | null): void {
  try { endBeside(name, doc, typed, NOT_UTF8); } catch (err) { saveFailed(name, doc, err, { onDisk: false }); }
}

/** Text that cannot go into its file: `<name>-unsaved-edits` beside it, or in the nearest folder there is. */
function keepBeside(at: NonNullable<ReturnType<typeof parseDocName>>, typed: string, why: string): void {
  const dir = branchDir(at.projectId, at.branch);
  let folder = path.posix.dirname(importPath(at.filePath)!);
  while (folder !== '.' && !fs.lstatSync(path.join(dir, folder), { throwIfNoEntry: false })?.isDirectory()) folder = path.posix.dirname(folder);
  const ext = path.posix.extname(at.filePath);
  let stem = path.posix.basename(at.filePath, ext);
  while (Buffer.byteLength(stem) > 200) stem = stem.slice(0, -1);
  const named = (n: string) => path.posix.join(folder, `${stem}-unsaved-edits${n}${ext}`);
  let rel = named('');
  for (let i = 2; fs.existsSync(safeJoin(dir, rel)); i++) rel = named(`-${i}`);
  writeProjectFile(safeJoin(dir, rel), typed);
  console.warn(`[collab] ${at.projectId} ${at.branch} ${at.filePath}: ${why}; what was typed in it is in ${rel}`);
  markPathsChanged(at.projectId, at.branch, [rel]);
  bumpFilesSignal(at.projectId, at.branch);
  scheduleAutoCommit(`${at.projectId}::${at.branch}`);
}

/** Before a save: which snapshot is about to go ahead of which file. `noted`:
 *  whether that could be written down. `base`: the file's bytes now, null when
 *  there is none, undefined when it could not be read. */
function noteSave(name: string, abs: string, state: Uint8Array): { noted: boolean; base?: Buffer | null } {
  let base: Buffer | null | undefined;
  try {
    // Anything but a file is replaced as if nothing were there; reading a named pipe would never return.
    base = fileBytes(abs);
    const t = torn.get(name);
    const wasTorn = !!t && !!base && hashOf(base) === t.hash;
    // A save that failed left its own snapshot ahead of the file; until the
    // new one is in place, the record speaks for that one too.
    const states = [hashOf(state), ...(unfinished.get(name) ?? [])].slice(0, 4);
    fs.mkdirSync(YJS_DIR, { recursive: true });
    writeSaveRecord(savePath(name), { name, states, base: wasTorn ? t.was : base, ...(wasTorn ? { torn: t.hash } : {}) });
    unfinished.set(name, states);
    return { noted: true, base };
  } catch (err) {
    if (!alreadyLogged(name)) console.error('[collab] could not note a save', (err as Error).message);
    return { noted: false, base };
  }
}

/** Files a failed write in place left in pieces: the bytes' sha1, and what the
 *  file held before. `unseen`: that has a change the snapshot lacks. */
const torn = new Map<string, { hash: string; was: Buffer | null; unseen?: boolean }>();
const tornAt = (abs: string): string | null => { const b = fileBytes(abs); return b && hashOf(b); };
/** Whether the file is as our own failed write left it. Once it is not, the
 *  mark goes: the same bytes later, an emptied file say, are someone's edit. */
function isTorn(name: string, abs: string): boolean {
  const t = torn.get(name);
  if (!t) return false;
  if (tornAt(abs) === t.hash) return true;
  torn.delete(name);
  return false;
}

/** After a failed write: whether the file is still what it was, and if not,
 *  that this is no change anyone made. True also when a record says so. */
function noteTorn(name: string, abs: string, before: Buffer | null | undefined): boolean {
  if (before === undefined) return true; // the write was not reached
  let left: Buffer | null;
  try { left = fileBytes(abs); } catch { return false; }
  const t = torn.get(name);
  const known = !!t && !!before && hashOf(before) === t.hash;
  if (!left || (before && left.equals(before))) {
    if (!known) torn.delete(name);
    else if (left) return true; // noteSave has recorded it
    return !!left || !before;
  }
  torn.set(name, { hash: hashOf(left), was: known ? t.was : before });
  try {
    const rec = readSaveRecord(savePath(name));
    if (!rec) return false;
    writeSaveRecord(savePath(name), { ...rec, torn: hashOf(left) });
    return true;
  } catch { return false; }
}

/** The bytes of the file at `abs`; null when nothing, or anything but a file, is there. */
function fileBytes(abs: string): Buffer | null {
  try { return fs.lstatSync(abs).isFile() ? fs.readFileSync(abs) : null; } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw err;
  }
}

/**
 * Loaded documents whose last save failed, in whole or in part. Hocuspocus
 * does not try a failed save again, and drops a document with its last
 * connection when no save is scheduled. So each is tried again here until all
 * of it is stored. One that the disk could not give back as it is counts as in
 * use until then (`held`: a direct connection is Hocuspocus's own way to say
 * so): the text is nowhere, the file is in pieces, or the snapshot is behind,
 * and then a tab that connects again would bring the text in a second time.
 */
interface FailedSave {
  doc: LiveDoc;
  tries: number;
  timer: NodeJS.Timeout | undefined;
  held: boolean;
  /** Since when the text is nowhere on the disk; null while the file, or snapshot and record, have it. */
  lostSince: number | null;
  /** Since when no tab has had it open. */
  aloneSince: number | null;
  /** The open tabs know. */
  warned: boolean;
  /** What the file held when it was last in step with the document, for the
   *  merge with a change made to it meanwhile. Without `state`, only the text is known. */
  base: { text: string; state?: Uint8Array } | null;
}
type LiveDoc = Y.Doc & { name: string; addDirectConnection(): unknown; removeDirectConnection(): unknown; getConnectionsCount(): number; broadcastStateless(payload: string): void };
const failing = new Map<string, FailedSave>();

/** The first pause before a failed save is tried again; each is twice the one
 *  before, up to SAVE_RETRY_MAX_MS. Overridable for tests. */
const SAVE_RETRY_MS = Number(process.env.ALDINE_SAVE_RETRY_MS || '') || 2000;
const SAVE_RETRY_MAX_MS = SAVE_RETRY_MS * 8;
/** How long a document nobody has open may hold up its branch because its own
 *  file refuses it, on a disk that takes others: two minutes. */
const ALONE_MAX_MS = SAVE_RETRY_MS * 60;

/** Once per outage and document is enough: the log may be on the disk that is full. */
const alreadyLogged = (name: string): boolean => (failing.get(name)?.tries ?? 0) > 1;

/** Tells a document's tabs whether the server could store it: a stateless
 *  message, which an older tab ignores. A wire format (web: editor/stored.ts). */
const storedMessage = (stored: boolean) => JSON.stringify({ type: 'aldine-stored', stored });

/** What a tab sends to hear that all it has sent is stored. A wire format too. */
const STORED_QUESTION = 'aldine-stored?';
/** A client asks which text revision holds everything it has typed so far; the answer has the same type. */
const LIVE_MARK = 'aldine-live-mark';
/** Tells a tab that its question gets an answer, however long that takes: it
 *  must not take silence for "stored". A wire format too. Not said with several
 *  nodes: another one can store the document, and this one never answers then. */
const STORED_ANSWERED = process.env.REDIS_URL ? null : JSON.stringify({ type: 'aldine-stored-answered' });
type Asker = { sendStateless(payload: string): void };
const askers = new WeakMap<Y.Doc, Set<Asker>>();
/** The document as it is now is on the disk. */
function answerAskers(doc: Y.Doc): void {
  for (const c of askers.get(doc) ?? []) c.sendStateless(storedMessage(true));
  askers.delete(doc);
}

/** Documents in Hocuspocus's own save, which unloads them after it. */
const storing = new Set<string>();

/** Connections to a document, tabs and the server's own alike, without the one that only holds it. */
const usersOf = (name: string, doc: { getConnectionsCount(): number }): number => doc.getConnectionsCount() - (failing.get(name)?.held ? 1 : 0);

/** Documents kept in memory only because they could not be stored. */
export const heldDocs = (): number => [...failing.values()].filter((f) => f.held).length;
/** Documents whose text is nowhere on the disk. */
export const unstoredDocs = (): number => [...failing.values()].filter((f) => f.lostSince !== null).length
  + [...holds.values()].flatMap((h) => [...h.docs].filter(([name, d]) => d.doc.getText(TEXT_KEY).toString() !== (h.aside.get(name) ?? d.text))).length;

/** A file's text as `lastWritten` counts it. */
function fileHash(bytes: Buffer): string {
  const view = docView(bytes.toString('utf8'));
  return sha1(view.crlf ? withCrlf(view.text) : view.text);
}

function tryAgain(name: string, f: FailedSave, ms: number): void {
  clearTimeout(f.timer);
  f.timer = setTimeout(() => retrySave(name, f), ms);
  f.timer.unref?.();
}

function failedSave(name: string, doc: Y.Doc, err: unknown, base: () => FailedSave['base']): FailedSave {
  let f = failing.get(name);
  if (!f) {
    f = { doc: doc as LiveDoc, tries: 0, timer: undefined, held: false, lostSince: null, aloneSince: null, warned: false, base: base() };
    failing.set(name, f);
    if (err) captureError(err);
  }
  tryAgain(name, f, Math.min(SAVE_RETRY_MAX_MS, SAVE_RETRY_MS * 2 ** f.tries));
  f.tries++;
  return f;
}

function holdDoc(f: FailedSave): void {
  if (!f.held) { f.held = true; f.doc.addDirectConnection(); }
}

/** `onDisk`: snapshot and record have the text, so the next start would finish
 *  the save. `whole`: the file is not in pieces. `before`: its bytes ahead of the save. */
function saveFailed(name: string, doc: Y.Doc, err: unknown, o: { onDisk: boolean; whole?: boolean; before?: Buffer | null }): void {
  if (hocuspocus.documents.get(name) !== doc) return;
  if (!failing.has(name)) console.error(`[collab] could not store ${name}, trying again until it works: ${(err as Error).message}`);
  const f = failedSave(name, doc, err, () => {
    const stored = lastWritten.get(name);
    const { before } = o;
    return (stored === undefined ? null : savedText(name, stored))
      ?? (before !== undefined && (before === null || fileHash(before) === stored) ? { text: before ? docView(before.toString('utf8')).text : '' } : null);
  });
  if (o.onDisk) {
    textSafe(f);
    answerAskers(doc);
    if (o.whole === false) holdDoc(f); else letGo(f);
    return;
  }
  f.lostSince ??= Date.now();
  holdDoc(f);
  // Not for a hiccup: only when a later try has failed too.
  if (!f.warned && Date.now() - f.lostSince >= SAVE_RETRY_MS / 2) {
    f.warned = true;
    f.doc.broadcastStateless(storedMessage(false));
  }
}

/** The file has the text, the snapshot could not follow. No tab is told: nothing is unsaved. */
function snapshotBehind(name: string, doc: Y.Doc): void {
  if (hocuspocus.documents.get(name) !== doc) return;
  const f = failedSave(name, doc, null, () => null);
  f.base = { state: Y.encodeStateAsUpdate(doc), text: doc.getText(TEXT_KEY).toString() };
  // Without one, the next start gives the document a new beginning, and a tab
  // from before is told so. With the old one it would be let in, and what the
  // snapshot lacks would be in the text twice.
  lastSnapshot.delete(name);
  try { fs.rmSync(snapPath(name), { force: true }); } catch { /* read-only: deploy/README.md says what that means */ }
  textSafe(f);
  holdDoc(f);
}

/** The snapshot of a loaded document whose file has its text already. */
function keepSnapshot(name: string, doc: Y.Doc): void {
  if (!writeSnapshot(name, doc)) snapshotBehind(name, doc);
}

function retrySave(name: string, f: FailedSave): void {
  if (failing.get(name) !== f) return;
  const { doc } = f;
  if (hocuspocus.documents.get(name) !== doc) { forgetFailure(name); return; }
  const at = parseDocName(name)!;
  if (projectDeleted(at.projectId)) { endDoc(name, doc); return; }
  f.timer = undefined;
  try { writeDocToDisk(name, doc); } catch (err) {
    if (failing.get(name) !== f) return;
    if (usersOf(name, doc)) f.aloneSince = null; else f.aloneSince ??= Date.now();
    if (!fs.existsSync(branchDir(at.projectId, at.branch))) {
      void deletedElsewhere(at).then((gone) => { if (gone && failing.get(name) === f) endDoc(name, doc); });
    } else if (f.held && f.aloneSince !== null && Date.now() - f.aloneSince >= ALONE_MAX_MS && !isVolumeFull(err)) {
      try { endBeside(name, doc, unstoredText(name, doc), `it could not be written (${(err as Error).message})`); } catch { /* the disk takes no other file either */ }
    }
    return;
  }
  // Not tried: git is rewriting the branch.
  if (failing.get(name) === f && !f.timer) tryAgain(name, f, SAVE_RETRY_MS);
}

/** Whether a project or branch whose folder is missing was deleted, by another
 *  server or behind this one. Only the store and git can say so. */
async function deletedElsewhere(at: { projectId: string; branch: string }): Promise<boolean> {
  try { if (beingPurged(await readMeta(at.projectId))) return true; } catch (err) { return (err as Error).message === 'project not found'; }
  if (at.branch === 'main' || !fs.existsSync(branchDir(at.projectId, 'main'))) return false; // the volume is away
  try { await ensureWorktree(at.projectId, at.branch); return false; } catch (err) { return err instanceof BranchGoneError; }
}

/** The text is on the disk: its tabs hear so. */
function textSafe(f: FailedSave): void {
  f.lostSince = null;
  if (f.warned) { f.warned = false; f.doc.broadcastStateless(storedMessage(true)); }
}

/** The disk can give the document back as it is: it is unloaded as usual. */
function letGo(f: FailedSave): void {
  if (!f.held) return;
  f.held = false;
  f.doc.removeDirectConnection();
  const { doc } = f;
  const { name } = doc;
  // Later, and only where nothing else will: Hocuspocus unloads by name, and
  // a second unload could take the document a tab has just opened again.
  if (doc.getConnectionsCount() > 0 || storing.has(name)) return;
  setImmediate(() => {
    if (hocuspocus.documents.get(name) !== doc || doc.getConnectionsCount() > 0 || storing.has(name) || hocuspocus.debouncer.isDebounced(`onStoreDocument-${name}`)) return;
    hocuspocus.unloadDocument(doc as never).catch((err) => console.error('[collab] unload failed', (err as Error).message));
  });
}

function saveDone(name: string): void {
  const f = failing.get(name);
  if (!f) return;
  forgetFailure(name);
  textSafe(f);
  letGo(f);
  console.log(`[collab] ${name} is stored again`);
  setImmediate(() => { if (loadedDoc(name)) followForm(name); });
}

/** The document is gone, or stored: nothing is left to try. */
function forgetFailure(name: string): void {
  const f = failing.get(name);
  if (!f) return;
  clearTimeout(f.timer);
  failing.delete(name);
}

/**
 * Before a failed save is tried again: a change something else made to the
 * file meanwhile is merged into the document, by the rules of
 * refreshBranchDocsFromDisk, instead of being overwritten. Throws when the
 * file cannot be read.
 */
function takeOutsideChange(name: string, at: NonNullable<ReturnType<typeof parseDocName>>, doc: Y.Doc, abs: string): void {
  const t = torn.get(name);
  let bytes = fileBytes(abs);
  if (t && bytes && hashOf(bytes) === t.hash) bytes = t.was;
  if (!bytes || !isUtf8(bytes)) return; // gone: the typing brings it back. Not text: writeProjectFile refuses.
  const now = fileHash(bytes);
  if (now === lastWritten.get(name)) return;
  mergeOutside(name, at, doc, docView(bytes.toString('utf8')).text, false);
  adoptLineEndings(name, bytes.toString('utf8'));
  lastWritten.set(name, now);
  markPathsChanged(at.projectId, at.branch, [at.filePath]);
}

/** Brings `theirs`, what something else made of the file, into a document that
 *  holds text the file never had. Where nobody knows any more what the two
 *  have in common, the document takes the file's text and the typed one is
 *  kept beside it; throws, with nothing changed, when that cannot be done. */
function mergeOutside(name: string, at: NonNullable<ReturnType<typeof parseDocName>>, doc: Y.Doc, theirs: string, agent: boolean): void {
  const text = doc.getText(TEXT_KEY);
  const typed = text.toString();
  if (theirs === typed) return;
  const f = failing.get(name);
  const stored = lastWritten.get(name);
  const base = (stored === undefined ? null : savedText(name, stored)) ?? f?.base ?? null;
  if (base?.state) {
    const state = applyAsEditTo(doc, base.state, base.text, theirs, agent);
    if (f) f.base = { state, text: theirs };
    return;
  }
  if (!base) keepBeside(at, diskText(name, typed), 'something else changed it while it held text that was not saved');
  const merged = base ? mergeBoth(base.text, typed, theirs) : theirs;
  doc.transact(() => {
    const spans = applyTextDiff(text, typed, merged);
    if (agent) markAgentSpans(doc, spans);
  }, agent ? AGENT_ORIGIN : undefined);
  if (f) f.base = { text: theirs };
}

/** Stores a document: its snapshot and its file. Throws when the file could
 *  not be written; the document is then tried again until it is (FailedSave). */
export function writeDocToDisk(name: string, document: Y.Doc): void {
  if (ended.has(document)) return;
  if (stillLoading(name, document) || notUtf8Docs.has(name)) return;
  const at = parseDocName(name);
  const hold = at && holds.get(changesKey(at.projectId, at.branch));
  if (hold) { hold.deferred.set(name, document); saveTyped(hold, name, document); return; }
  if (!at || isGone(name) || isSignalDoc(at.filePath) || !isProjectFile(at.filePath)) { docWriters.delete(name); return; }
  const { projectId, branch, filePath } = at;
  const dir = branchDir(projectId, branch);
  if (projectDeleted(projectId)) { docWriters.delete(name); return; } // retrySave ends a held one
  let onDisk = false;
  let before: Buffer | null | undefined;
  let abs: string | null = null;
  let snapped = false;
  try {
    // A folder that is not there was not deleted: a deleted branch ends its
    // documents (onBranchReplaced). Its volume may be away.
    fs.statSync(dir);
    abs = safeJoin(dir, filePath);
    const wasTorn = isTorn(name, abs);
    if (failing.has(name) || wasTorn) takeOutsideChange(name, at, document, abs);
    const text = diskText(name, document.getText(TEXT_KEY).toString());
    const state = Y.encodeStateAsUpdate(document);
    // Skip the .tex write when the content is identical to what's on disk (keeps
    // latexmk incremental builds effective) — compared in memory, no disk read.
    const hash = sha1(text);
    const skip = lastWritten.get(name) === hash && !wasTorn;
    let noted = false;
    if (!skip) ({ noted, base: before } = noteSave(name, abs, state));
    // Keep the collab snapshot in step with the live doc on every store (small,
    // and independent of the .tex-write skip so reconnect identity is
    // always current even when the rendered text didn't change).
    snapped = writeSnapshot(name, document, state);
    if (skip) {
      docWriters.delete(name);
      if (unfinished.has(name)) forgetSave(name);
      if (snapped) saveDone(name); else snapshotBehind(name, document);
      answerAskers(document);
      return;
    }
    // With both in place the next start finishes the save, whatever becomes of the file.
    onDisk = noted && snapped;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    try { writeProjectFile(abs, wasTorn ? Buffer.from(text) : text); } catch (err) {
      if (!(err instanceof NotUtf8Error)) throw err;
      onDisk = false;
      endBeside(name, document, text, NOT_UTF8); // replaced behind the document
      forgetSave(name);
      return;
    }
    torn.delete(name);
    forgetSave(name);
    lastWritten.set(name, hash);
  } catch (err) {
    let why = err;
    // Trying again would never help, and would hold up the whole branch.
    if (isPermanent(err)) {
      try {
        endBeside(name, document, unstoredText(name, document), (err as Error).message);
        docWriters.delete(name);
        return;
      } catch (e) { why = e; }
    }
    const whole = !abs || noteTorn(name, abs, before);
    saveFailed(name, document, why, { onDisk: onDisk && whole, whole: !torn.has(name), before });
    throw why;
  }
  const typed = docWriters.get(name);
  docWriters.delete(name);
  if (snapped) saveDone(name); else snapshotBehind(name, document);
  answerAskers(document);
  for (const w of typed?.values() ?? []) noteWriters(projectId, branch, [filePath], w);
  markPathsChanged(projectId, branch, [filePath]);
  scheduleAutoCommit(`${projectId}::${branch}`);
}

/**
 * Who opens a socket on a project with these headers, and the project they
 * may at least read; throws for everyone else. Only with accounts on.
 */
async function admit(headers: Record<string, string | string[] | undefined>, projectId: string, token?: string) {
  // Bearer tokens (agents) are accepted alongside session cookies, with the
  // same project scoping the HTTP preHandler enforces. A presented bearer is
  // authoritative (mirrors the HTTP onRequest hook): a revoked/expired/
  // malformed token must refuse the connection, not silently borrow the
  // cookie session's identity — which would also drop the project scope.
  const header = headers.authorization;
  const cookie = headers.cookie as string | undefined;
  const bearer = typeof header === 'string' && header.startsWith(`Bearer ${TOKEN_PREFIX}`);
  let user: Awaited<ReturnType<typeof userFromRequest>>;
  if (bearer) {
    const known = await userFromToken(header);
    if (!known) throw new Error('Not authenticated');
    if (known.tokenScope.projectIds && !known.tokenScope.projectIds.includes(projectId)) throw new Error('Access denied');
    user = known.user;
  } else {
    user = await userFromRequest(cookie);
    // Without a session, a guest of this document's project only (guest.ts).
    if (!user) {
      const guest = await guestFromRequest(cookie, projectId);
      if (guest && guest !== 'ended') user = guest;
    }
    // The cookie is every tab's: a tab says whose edits it holds, and they
    // are not taken under the account another tab signed in to since.
    const typedBy = token?.startsWith('aldine-session:') ? token.slice('aldine-session:'.length) : null;
    if (user && typedBy && typedBy !== user.id) throw new Error('Another account is signed in');
  }
  if (!user) throw new Error('Not authenticated');
  let meta;
  try { meta = await readMeta(projectId); } catch { throw new Error('project not found'); }
  // The trash locks everyone out, as the HTTP guard does: trashProject drops the sockets, and this refuses their reconnect.
  if (meta.deletedAt) throw new Error('project not found');
  if (!canAccess(meta, user)) throw new Error('Access denied');
  return { user, meta, bearer };
}

/** Who a socket opened with these headers is, if it may read the project now (userId null: accounts are off), and
 *  whether it may have the compiler work: everyone but guests, as for a typeset (routes.ts). Throws when it may not read. */
export async function mayWatch(headers: Record<string, string | string[] | undefined>, projectId: string): Promise<{ userId: string | null; typesets: boolean }> {
  if (AUTH_ENABLED) {
    const { user } = await admit(headers, projectId);
    return { userId: user.id, typesets: !user.guest };
  }
  let meta;
  try { meta = await readMeta(projectId); } catch { throw new Error('project not found'); }
  if (meta.deletedAt) throw new Error('project not found');
  return { userId: null, typesets: true };
}

/** Told whenever sockets are closed because access may have ended: other sockets than the documents' ask mayWatch again. */
const accessListeners: Array<() => void> = [];
export function onAccessMayEnd(cb: () => void): void { accessListeners.push(cb); }
const accessMayEnd = () => { for (const cb of accessListeners) cb(); };

// Defining onAuthenticate makes Hocuspocus require a token from every client,
// so only include it when auth is actually enabled (default is open).
const authHook = AUTH_ENABLED ? {
  async onAuthenticate({ documentName, token, requestHeaders, connection }: { documentName: string; token?: string; requestHeaders: Record<string, string | string[] | undefined>; connection: { readOnly: boolean } }) {
    const parsed = parseDocName(documentName);
    if (!parsed || !(isSignalDoc(parsed.filePath) || isProjectFile(parsed.filePath))) throw new Error('invalid document');
    const { user, meta, bearer } = await admit(requestHeaders, parsed.projectId, token);
    // The person-marks files take a person's own hand, as over REST and MCP:
    // a token reads them and never writes.
    if (bearer && (isVerifiedPath(parsed.filePath) || isMarksPath(parsed.filePath))) connection.readOnly = true;
    // "Can review" and "Can view" connect like a showcase visitor: edits are
    // dropped, the awareness (presence) still flows; comments and
    // suggestions go over REST. Sharing changes close the sockets, so a new
    // role takes effect on the reconnect.
    if (!canEdit(meta, user) || protectedProjects.has(parsed.projectId)) connection.readOnly = true;
    // Becomes connection.context: the only per-socket identity we keep, so
    // onlineUserIds can count people rather than sockets, and the project
    // list can name who typed last.
    // A link's expiry ends access to an open socket too (closeExpiredLinkSessions).
    const accessUntil = linkAccessEnds(meta, user.id);
    return { userId: user.id, userName: user.name || user.email || null, commitName: user.name || null, ...(user.commitEmail ? { commitEmail: user.commitEmail } : {}), ...(accessUntil !== null ? { accessUntil } : {}) };
  },
} : {};

/**
 * Close this node's sockets whose access came through a share link that has
 * expired since they connected. The client reconnects and the auth hook
 * decides again: someone who has access another way resumes. Returns how
 * many it closed.
 */
export function closeExpiredLinkSessions(now = Date.now()): number {
  let closed = 0;
  accessMayEnd();
  hocuspocus.documents.forEach((doc) => {
    for (const c of doc.getConnections()) {
      const until = (c.context as { accessUntil?: number } | undefined)?.accessUntil;
      if (typeof until === 'number' && until <= now) { c.close({ code: 4205, reason: 'Reset Connection' }); closed++; }
    }
  });
  return closed;
}

/** Distinct signed-in users with an open collab socket on this node. Empty
 *  with auth off (sockets carry no identity then). */
export function onlineUserIds(): Set<string> {
  const ids = new Set<string>();
  hocuspocus.documents.forEach((doc: { getConnections?: () => { context?: { userId?: string } }[] }) => {
    for (const c of doc.getConnections?.() ?? []) if (c.context?.userId) ids.add(c.context.userId);
  });
  return ids;
}

// Multi-node collaboration (scaling wall #2): with REDIS_URL, the Redis extension
// syncs awareness across nodes and hands a document off cleanly on failover.
// IMPORTANT: run the load balancer with sticky routing so each document lives on
// one node at a time (route by the project id in the /collab doc name). Without
// stickiness two nodes would each seed the same doc from disk and duplicate it.
// See docs/SCALING.md.
const collabExtensions: unknown[] = [];
if (process.env.REDIS_URL) {
  try {
    const { Redis } = await import('@hocuspocus/extension-redis');
    if (!redisAvailable()) throw new Error('ioredis missing');
    // createClient lets redis.ts own ALL connection semantics (rediss:// TLS,
    // ACL username, /db — ioredis parses the raw URL natively; a past hand-parse
    // here silently dropped them, breaking managed Redis like Elasticache).
    collabExtensions.push(new Redis({ createClient: () => createDedicatedClient('hocuspocus') } as never));
    console.log('[aldine] collab: redis sync across nodes (requires sticky routing)');
  } catch {
    console.warn('[aldine] REDIS_URL set but @hocuspocus/extension-redis is not installed — collab is single-node');
  }
}

/** Showcase projects (ALDINE_PROTECTED_PROJECTS) are world-readable, nobody-writable. */
export const protectedProjects = new Set(
  (process.env.ALDINE_PROTECTED_PROJECTS || '').split(',').map((s) => s.trim()).filter(Boolean),
);

/** The trash takes a project's documents away from everyone: trashProject
 *  drops their sockets, and the hooks below refuse them until a restore. */
function inTrash(projectId: string): Promise<boolean> {
  return readMeta(projectId).then((m) => !!m.deletedAt, () => false);
}

/** An edit is stored at the latest this long after it came. The web app counts
 *  on it (web: editor/stored.ts, UNSTORED_HOLD_MS). */
const STORE_WITHIN_MS = 8000;

export const hocuspocus: Hocuspocus = HocuspocusServer.configure({
  // We handle upgrades ourselves from the Fastify HTTP server.
  quiet: true,
  debounce: 1500,
  maxDebounce: STORE_WITHIN_MS,
  extensions: collabExtensions as never,
  ...authHook,
  // Protected projects connect read-only: without this, collab edits over the
  // websocket would bypass the HTTP-side write guard entirely.
  async onConnect({ documentName, connection }: { documentName: string; connection: { readOnly: boolean } }) {
    const parsed = parseDocName(documentName);
    // With accounts the auth hook refuses a trashed project with a denial the
    // client reports; refused here, the socket would just close.
    if (parsed && !AUTH_ENABLED && await inTrash(parsed.projectId)) throw new Error('project not found');
    if (parsed && protectedProjects.has(parsed.projectId)) connection.readOnly = true;
  },
  // The first thing a client says about a document is which of it it has.
  async beforeHandleMessage({ documentName, document, connection, update }) {
    // Known only once the document is loaded, after any pull it waited for.
    if (notUtf8Docs.has(documentName)) connection.readOnly = true;
    // One that was just loading when the file went.
    if (isGone(documentName)) throw new Error('file was deleted');
    if (known.has(connection)) return;
    if (refused.has(connection)) throw new DocEnded('doc-replaced');
    const parsed = parseDocName(documentName);
    if (!parsed || isSignalDoc(parsed.filePath)) { known.add(connection); return; }
    const m = new IncomingMessage(update);
    m.readVarString();
    if (m.readVarUint() !== MessageType.Sync || m.readVarUint() !== 0) return;
    if (otherDocument(document, m.readVarUint8Array())) { refused.add(connection); throw new DocEnded('doc-replaced'); }
    known.add(connection);
  },
  async onLoadDocument({ documentName, document }) {
    const parsed = parseDocName(documentName);
    if (!parsed) throw new Error(`invalid document name: ${documentName}`);
    const { projectId, branch, filePath } = parsed;
    if (await inTrash(projectId)) throw new Error('project not found');
    if (filePath === FILES_SIGNAL) showWaiting(projectId, branch, document);
    if (isSignalDoc(filePath)) { seeded.add(document); return document; } // ephemeral coordination channel, nothing to load
    if (!isProjectFile(filePath)) throw new Error(`invalid document name: ${documentName}`);
    // A client whose socket was closed by evictDoc reconnects at once; while
    // the tombstone stands, the file is gone on purpose and a fresh empty doc
    // would let that client's copy write it straight back.
    if (isGone(documentName)) throw new Error('file was deleted');
    try { await ensureWorktree(projectId, branch); } catch (err) { throw err instanceof BranchGoneError ? new DocEnded('branch-gone') : err; }
    // Everything from here to `seeded` is synchronous: a document either
    // loads before a rewrite takes stock of the open ones, or after it.
    wantsOpen(projectId);
    while (rewriting(projectId)) await branchesSettled(projectId);
    if (!fs.existsSync(branchDir(projectId, branch))) throw new DocEnded('branch-gone'); // removed while this waited
    if (isGone(documentName)) throw new Error('file was deleted'); // renamed or deleted while this waited
    // One file, one document: under two, each save would overwrite the other's
    // words. The client asks what became of the name (routes: file/moved).
    if (listedName(projectId, branch, filePath) !== filePath) throw new DocEnded('doc-replaced');
    if (hasOtherForms(filePath)) {
      const others = (p: string) => p !== filePath && nameKey(p) === nameKey(filePath);
      for (const p of openPaths(projectId, branch).filter(others)) {
        followForm(docName(projectId, branch, p));
        if (hocuspocus.documents.has(docName(projectId, branch, p))) throw new Error('the file is open under another form of its name and cannot be stored now');
      }
      for (const name of unfinished.keys()) if (name !== documentName && nameKey(name) === nameKey(documentName)) unfinished.delete(name);
    }
    const abs = safeJoin(branchDir(projectId, branch), filePath); // no document for a path safeJoin refuses
    if (!mayOpen(parsed) || noPlaceFor(branchDir(projectId, branch), filePath)) throw new Error(`invalid document name: ${documentName}`);
    // Absent is a new file (or one git deleted while the doc was unloaded):
    // empty. An unreadable file refuses the load instead.
    let ahead = false;
    try { finishSave(documentName); } catch (err) {
      // The file cannot be written now. The snapshot is what was typed, and
      // the next save tries again; but not over a change it does not know.
      const rec = readSaveRecord(savePath(documentName));
      ahead = !!rec && (isTorn(documentName, abs) ? !torn.get(documentName)!.unseen : (readIfPresent(abs) ?? '') === (rec.base?.toString('utf8') ?? ''));
      if (!ahead) throw err;
      console.error(`[collab] ${documentName}: could not finish a save that was cut off: ${(err as Error).message}`);
    }
    const was = isTorn(documentName, abs) ? torn.get(documentName) : undefined;
    const file = was ? { raw: was.was?.toString('utf8') ?? '', utf8: true } : readFileText(abs);
    const raw = file?.raw ?? '';
    if (file && !file.utf8) notUtf8Docs.add(documentName);
    else notUtf8Docs.delete(documentName);
    // Compared and seeded as LF: against the file's own CRLF bytes every load
    // would count the doc as changed on disk and reseed it. Read before the
    // early return so a doc synced from a peer still writes the file's endings.
    const content = adoptLineEndings(documentName, raw);
    const text = document.getText(TEXT_KEY);
    if (text.length > 0) { seeded.add(document); return document; } // already has state (e.g. synced from a peer node)

    // Prefer the Yjs snapshot (preserves operation identity → reconnect-safe).
    // Fall back to a plain-text seed only when there's no snapshot or the file
    // changed out-of-band on disk (git pull/merge/revert), where disk wins.
    const snap = readSnapshot(documentName);
    let behind = false;
    let loaded = false;
    if (snap) {
      try {
        Y.applyUpdate(document, snap);
        loaded = true;
        if (!document.store.clients.size) { beginLate(document); behind = !writeSnapshot(documentName, document); }
        const held = text.toString();
        if (held !== content && !ahead) {
          document.transact(() => {
            if (held.replace(/\r\n?/g, '\n') === content) dropCarriageReturns(text, held);
            else applyTextDiff(text, held, content);
          });
          behind = !writeSnapshot(documentName, document);
        }
      } catch {
        try { document.transact(() => text.delete(0, text.length)); } catch { /* start clean */ }
        loaded = false;
      }
    }
    if (!loaded) {
      // an empty document needs a beginning of its own too (otherDocument)
      text.insert(0, content || ' ');
      if (!content) text.delete(0, 1);
      behind = !writeSnapshot(documentName, document); // establish a snapshot for future reconnects
    }
    // Track lastWritten against disk so the first store of an unchanged doc
    // skips the .tex rewrite (no latexmk churn) — a file with mixed line
    // endings included, which is left as it is until someone edits it.
    lastWritten.set(documentName, sha1(diskText(documentName, content)));
    seeded.add(document);
    if (ahead) failedSave(documentName, document, null, () => ({ text: content }));
    if (behind) snapshotBehind(documentName, document);
    return document;
  },
  // A sole viewer's reload unloads the doc (unloadImmediately) and with it the
  // awareness the agent's presence rode on; the session itself is still live
  // in agentPresence, so the reloaded doc gets it back before the client syncs.
  // The branch's signal doc carries the session for every file.
  async afterLoadDocument({ documentName, document }: { documentName: string; document: AwarenessDoc }) {
    const parsed = parseDocName(documentName);
    if (parsed?.filePath === FILES_SIGNAL) { publishBranchAgent(parsed.projectId, parsed.branch); return; }
    if (parsed && !isSignalDoc(parsed.filePath)) (document as unknown as Y.Doc).getText(TEXT_KEY).observe(() => textChanged(parsed.projectId, parsed.branch, [parsed.filePath]));
    syncAgentAwareness(documentName, document);
  },
  async onStoreDocument({ documentName, document }) {
    storing.add(documentName);
    try {
      try { writeDocToDisk(documentName, document); } catch (err) { if (!failing.has(documentName)) throw err; }
      // Hocuspocus drops an unwatched document once this resolves.
      const parsed = parseDocName(documentName);
      if (parsed) await branchesSettled(parsed.projectId);
    } finally { storing.delete(documentName); }
  },
  // A tab that opens or reconnects during an outage missed the message to all.
  async connected({ documentName, connectionInstance }: { documentName: string; connectionInstance: { sendStateless(payload: string): void } }) {
    if (STORED_ANSWERED && !isSignalDoc(parseDocName(documentName)?.filePath ?? '')) connectionInstance.sendStateless(STORED_ANSWERED);
    if (failing.get(documentName)?.warned || inShutHold(documentName)) connectionInstance.sendStateless(storedMessage(false));
  },
  async onStateless({ documentName, document, connection, payload }: { documentName: string; document: Y.Doc; connection: Asker; payload: string }) {
    let asked: { type?: unknown; n?: unknown } | null;
    try { asked = JSON.parse(payload); } catch { return; }
    // Sent right behind an edit on the same socket, so the count is past that edit.
    if (asked?.type === LIVE_MARK && typeof asked.n === 'number') {
      const at = parseDocName(documentName);
      if (at) connection.sendStateless(JSON.stringify({ type: LIVE_MARK, n: asked.n, rev: textRev(at.projectId, at.branch) }));
      return;
    }
    if (asked?.type !== STORED_QUESTION) return;
    if (!inShutHold(documentName) && !failing.get(documentName)?.lostSince && lastWritten.get(documentName) === sha1(diskText(documentName, document.getText(TEXT_KEY).toString()))) {
      connection.sendStateless(storedMessage(true));
      return;
    }
    if (!askers.has(document)) askers.set(document, new Set());
    askers.get(document)!.add(connection);
  },
  // Who sent the last update, the one thing about an edit git cannot tell
  // (autosave commits are anonymous). Only updates a client sent: a change
  // the server made itself (a REST or tool write, a git rewrite, the agent)
  // is recorded by whatever made it, and one relayed from a peer node by
  // that node.
  async onChange({ documentName, context, transactionOrigin, document, update }: { documentName: string; context?: { userId?: string; userName?: string | null; commitName?: string | null; commitEmail?: string }; transactionOrigin?: unknown; document?: unknown; update?: Uint8Array }) {
    if (!transactionOrigin || typeof transactionOrigin !== 'object') return;
    noteTyping(documentName, document, transactionOrigin, update);
    const parsed = parseDocName(documentName);
    if (!parsed || isSignalDoc(parsed.filePath)) return;
    // The account name only, never the address: commits leave the server on a push.
    if (context?.userId && context.commitName) {
      let ws = docWriters.get(documentName);
      if (!ws) { ws = new Map(); docWriters.set(documentName, ws); }
      ws.set(context.userId, { id: context.userId, name: context.commitName, ...(context.commitEmail ? { email: context.commitEmail } : {}) });
    }
    noteEdit(parsed.projectId, parsed.branch, context?.userId ? editorOf({ id: context.userId, name: context.userName }) : null);
  },
  // Reclaim the change-tracking entry when Hocuspocus unloads an idle doc, so
  // the map is bounded by live docs and a reopened doc never trusts a stale hash.
  async onAwarenessUpdate({ documentName, added, updated, removed, awareness }: { documentName: string; added: number[]; updated: number[]; removed: number[]; awareness: { getStates(): Map<number, any> } }) {
    noteCursorMoves(documentName, [...added, ...updated], removed, awareness);
  },
  async afterUnloadDocument({ documentName }: { documentName: string }) {
    forgetFailure(documentName);
    lastTyped.delete(documentName);
    lastCursor.delete(documentName);
    agentAllows.delete(documentName);
    lastWritten.delete(documentName);
    lastSnapshot.delete(documentName);
    torn.delete(documentName);
    crlfDocs.delete(documentName);
    notUtf8Docs.delete(documentName);
    docWriters.delete(documentName);
  },
});

// Hocuspocus looks at maxDebounce only when an edit comes, and then waits the
// whole debounce again: the last wait is cut to what is left of the limit.
{
  const { debouncer } = hocuspocus as unknown as { debouncer: { debounce(id: string, fn: () => unknown, ms: number, max: number): unknown; isDebounced(id: string): boolean } };
  const debounce = debouncer.debounce;
  const since = new Map<string, number>();
  debouncer.debounce = (id, fn, ms, max) => {
    if (!debouncer.isDebounced(id)) since.set(id, Date.now());
    const left = since.get(id)! + max - Date.now();
    return debounce(id, () => { since.delete(id); return fn(); }, Math.max(0, Math.min(ms, left)), max);
  };
}

/** Flush ALL loaded docs to disk (graceful shutdown); returns the distinct
 *  project/branch pairs that had open docs, so the caller commits only those.
 *  One that cannot be written stops neither the others nor the shutdown. */
export function flushAllDocs(): { projectId: string; branch: string }[] {
  const dirty = new Map<string, { projectId: string; branch: string }>();
  hocuspocus.documents.forEach((doc: Y.Doc, name: string) => {
    try { writeDocToDisk(name, doc); } catch (err) { console.error(`[collab] ${name} could not be stored at the stop: ${(err as Error).message}`); }
    const p = parseDocName(name);
    if (p) dirty.set(`${p.projectId}::${p.branch}`, { projectId: p.projectId, branch: p.branch });
  });
  return [...dirty.values()];
}

/** Everything the shutdown flush must commit: the branches with open docs
 *  (flushed to disk here) plus the branches holding agent work that no doc
 *  carries — an MCP client with no browser tab open writes straight to disk,
 *  and only the in-memory ledger knows the delta is Claude's. Not covered: a
 *  kill -9 inside the ~20 s debounce, which the next autosave sweeps as an
 *  anonymous autosave (docs/AGENT_API.md). */
export function shutdownFlushSet(): { projectId: string; branch: string }[] {
  const set = new Map<string, { projectId: string; branch: string }>();
  for (const d of [...flushAllDocs(), ...pendingAttributionKeys()]) if (!outlivedRewrite(d.projectId)) set.set(`${d.projectId}::${d.branch}`, d);
  return [...set.values()];
}

/** The files of a branch that have an open document. */
function openPaths(projectId: string, branch: string): string[] {
  return [...hocuspocus.documents.keys()].flatMap((name) => {
    const at = parseDocName(name);
    return at && at.projectId === projectId && at.branch === branch ? [at.filePath] : [];
  });
}

/**
 * Evict a doc so its pending final store won't resurrect a deleted/renamed file.
 * Removes it from Hocuspocus's registry after tombstoning.
 */
export function evictDoc(projectId: string, branch: string, filePath: string): DocStates {
  let state = dropDoc(docName(projectId, branch, filePath));
  for (const p of openPaths(projectId, branch)) if (nameKey(p) === nameKey(filePath)) state = dropDoc(docName(projectId, branch, p)) ?? state;
  bumpFilesSignal(projectId, branch);
  return new Map(state ? [[filePath, state]] : []);
}

/** What evicted documents held, by path. */
export type DocStates = Map<string, Uint8Array>;

/**
 * evictDoc for a directory: every doc under `dir`, open or not. `files` is
 * the branch listing from before the change, for the closed docs whose
 * snapshots would otherwise seed a file re-created at the same path; a child
 * doc left open would write its file back under the old path. The states are
 * by the names in `files`, also of a document open under another form of one.
 */
export function evictTree(projectId: string, branch: string, dir: string, files: string[]): DocStates {
  const at = `${nameKey(dir)}/`;
  const inside = (p: string) => nameKey(p).startsWith(at);
  const listed = new Map(files.filter(inside).map((p) => [nameKey(p), p]));
  const states: DocStates = new Map();
  for (const p of new Set([...listed.values(), ...openPaths(projectId, branch).filter(inside)])) {
    const state = dropDoc(docName(projectId, branch, p));
    if (state) states.set(listed.get(nameKey(p)) ?? `${dir}/${nameKey(p).slice(at.length)}`, state);
  }
  bumpFilesSignal(projectId, branch);
  return states;
}

/**
 * After a rename: the evicted documents go on under their new paths. A tab
 * that has one open connects its copy there, and what it had not delivered
 * merges in once. A document seeded from the text would share no history with
 * that copy, and merging the two would double the text.
 *
 * Written without waiting for the disk, as a folder has one per file: after a
 * power cut the text loads from its file, and such a tab is told that its
 * copy is another one.
 *
 * `paths`: every file renamed, by its new path. One that has no document yet
 * must not get the one a former file of that name left behind.
 */
export function placeDocs(projectId: string, branch: string, states: DocStates, paths: Iterable<string> = states.keys()): void {
  const moved = new Set([...paths, ...states.keys()]);
  forgetUndoneDeletions(projectId, branch, (p) => fileExists(projectId, branch, p), [...moved]);
  for (const filePath of moved) {
    const state = states.get(filePath);
    const name = docName(projectId, branch, filePath);
    // Someone may still ask for a file that was here before.
    if (hocuspocus.documents.has(name)) dropDoc(name);
    takeDocState(projectId, branch, filePath);
    deleteSnapshot(name);
    const tmp = `${snapPath(name)}.moved`;
    if (state) try {
      fs.mkdirSync(YJS_DIR, { recursive: true });
      fs.writeFileSync(tmp, state);
      fs.renameSync(tmp, snapPath(name));
    } catch (err) {
      console.error('[collab] could not move the document of a renamed file', (err as Error).message);
      try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
    }
    untombstone(name);
  }
}

/** Whether the file's document has edits of one of these Yjs clients: then a
 *  copy with those edits is a copy of this document. */
export function docHasClient(projectId: string, branch: string, filePath: string, clients: readonly number[]): boolean {
  const name = docName(projectId, branch, filePath);
  const live = loadedDoc(name);
  if (live) return clients.some((c) => live.store.clients.has(c));
  // Not decoded into a document: that takes 50 ms and more for a long history.
  try {
    const { from } = Y.parseUpdateMeta(fs.readFileSync(snapPath(name)));
    return clients.some((c) => from.has(c));
  } catch { return false; }
}

/** The documents of a deleted branch end: they are not stored again, and none
 *  of their states is there for a new branch of the name. */
onBranchReplaced((projectId, branch, files) => {
  const names = new Set(files.map((f) => docName(projectId, branch, f)));
  hocuspocus.documents.forEach((_doc: Y.Doc, name: string) => {
    const p = parseDocName(name);
    if (p && p.projectId === projectId && p.branch === branch && !isSignalDoc(p.filePath)) names.add(name);
  });
  for (const name of names) {
    lastWritten.delete(name);
    crlfDocs.delete(name);
    deleteSnapshot(name);
    const doc = hocuspocus.documents.get(name);
    if (doc) endDoc(name, doc);
  }
});

/** The document of a deleted branch or project ends without being stored. */
function endDoc(name: string, doc: Y.Doc): void {
  ended.add(doc);
  forgetFailure(name);
  torn.delete(name);
  lastWritten.delete(name);
  crlfDocs.delete(name);
  deleteSnapshot(name);
  try { hocuspocus.closeConnections(name); } catch { /* no connections */ }
  hocuspocus.documents.delete(name);
  try { doc.destroy(); } catch { /* noop */ }
}

/** A dropped doc's state, kept on disk (keptDocs.ts) for when its file comes back. */
function bury(name: string, doc: Y.Doc | undefined): Uint8Array | null {
  const parsed = parseDocName(name);
  if (!parsed) return null;
  const state = doc ? Y.encodeStateAsUpdate(doc) : readSnapshot(name);
  if (state) keepDocState(parsed.projectId, parsed.branch, parsed.filePath, state);
  return state;
}

/** Whether a kept state is the document of the text in this file. */
function hasTextOf(state: Uint8Array, abs: string): boolean {
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    return doc.getText(TEXT_KEY).toString().replace(/\r\n?/g, '\n') === docView(readFileText(abs)?.raw ?? '').text;
  } catch { return false; } finally { doc.destroy(); }
}

/** Files of the branch back on disk since their doc was dropped: their doc
 *  state is put back and the tombstone lifted, so the editor reconnects to
 *  them at once. A path whose doc has started afresh since keeps that one, and
 *  one with another text is another file: fitted to that text, the old document
 *  would let a tab that still has it write what it had typed into it. */
function reviveDocs(projectId: string, branch: string): void {
  const reused: string[] = [];
  for (const filePath of keptPaths(projectId, branch)) {
    const name = docName(projectId, branch, filePath);
    let abs: string;
    try { abs = safeJoin(branchDir(projectId, branch), filePath); } catch { takeDocState(projectId, branch, filePath); continue; }
    if (!fs.existsSync(abs) || beingDeleted(name)) continue;
    const state = takeDocState(projectId, branch, filePath);
    // Renamed, and the document with it: this is another file under the old name.
    const wentTo = trailsOf(projectId, branch, filePath)[0]?.path;
    const movedOn = !!wentTo && wentTo !== filePath && fileExists(projectId, branch, wentTo);
    if (!state || movedOn) continue;
    if (hocuspocus.documents.has(name) || fs.existsSync(snapPath(name)) || !hasTextOf(state, abs)) reused.push(filePath);
    else {
      try {
        fs.mkdirSync(YJS_DIR, { recursive: true });
        replaceFileDurable(snapPath(name), state);
        lastSnapshot.delete(name);
      } catch (err) { console.error('[collab] snapshot restore failed', (err as Error).message); }
    }
  }
  forgetUndoneDeletions(projectId, branch, (p) => fileExists(projectId, branch, p), reused);
  // Also one that had no document to keep.
  for (const name of [...tombstoned.keys()]) {
    const at = parseDocName(name);
    if (at && at.projectId === projectId && at.branch === branch && fileExists(projectId, branch, at.filePath)) untombstone(name);
  }
}

/** The file became UTF-8 (a new upload): its editors connect again and may write. */
function nowUtf8(name: string): void {
  if (!notUtf8Docs.delete(name)) return;
  try { hocuspocus.closeConnections(name); } catch { /* no connections */ }
}

/** Returns what the document held. */
function dropDoc(name: string): Uint8Array | null {
  // allow a later re-create of the same path to persist again
  tombstone(name, GONE_MS);
  forgetFailure(name);
  torn.delete(name);
  lastWritten.delete(name);
  notUtf8Docs.delete(name);
  crlfDocs.delete(name);
  const state = bury(name, loadedDoc(name));
  deleteSnapshot(name); // file deleted/renamed → drop its collab snapshot so a re-create starts clean
  const doc = hocuspocus.documents.get(name) as (Y.Doc & { destroy?: () => void }) | undefined;
  if (doc) {
    // Clients still on this doc would keep editing a file that no longer
    // exists and write it back on their next store; drop them first.
    try { hocuspocus.closeConnections(name); } catch { /* no connections */ }
    hocuspocus.documents.delete(name);
    // A save of it may still be due once the path has a file again.
    ended.add(doc);
    try { doc.destroy?.(); } catch { /* noop */ }
  }
  return state;
}

/**
 * Tell every client on a branch that its file list changed. The tree is a
 * REST listing; this bumps a shared counter in an ephemeral collab doc (the
 * same trick the review comments use) so open editors refetch instead of
 * showing a snapshot from page load. No client on the branch, nothing to do.
 *
 * The path is a wire identifier shared with browser tabs running an older
 * bundle: renaming it during a rolling deploy puts old and new clients on
 * different docs, so neither hears the other's signals.
 */
export const FILES_SIGNAL = '.aldine/files-signal';

let lastSignalStamp = 0;
/** Strictly increasing: two signals in the same millisecond must still read as
 *  two events to clients that compare against the last value they saw. */
function signalStamp(): number {
  lastSignalStamp = Math.max(Date.now(), lastSignalStamp + 1);
  return lastSignalStamp;
}

/** The review comments' counter (useCommentSignal in the web app); a wire
 *  identifier like FILES_SIGNAL. */
export const COMMENTS_SIGNAL = '.aldine/comments-signal';

function setSignal(projectId: string, branch: string, key: 'v' | 'a' | 'ts' | 'td' | 'c' | 'r' | 'g', signal = FILES_SIGNAL): void {
  const doc = hocuspocus.documents.get(docName(projectId, branch, signal)) as Y.Doc | undefined;
  if (!doc) return;
  try { doc.getMap<number>('signal').set(key, signalStamp()); } catch { /* best effort */ }
}

export function bumpFilesSignal(projectId: string, branch: string): void {
  setSignal(projectId, branch, 'v');
}

/** A commit landed on this branch: open History panels refetch the log. Its
 *  own key, not `v`, so an autosave does not make every client refetch the
 *  file list. Synchronous, like every signal: callers may hold the repo lock. */
export function signalCommitted(projectId: string, branch: string): void {
  setSignal(projectId, branch, 'c');
}
onAutoCommit(signalCommitted);

/** How main stands against the git host changed without anyone in a tab asking
 *  (autopull.ts): open branch menus read the status again. */
export function signalRemoteChanged(projectId: string): void {
  setSignal(projectId, 'main', 'g');
}

/** Projects someone has open on `branch`. */
export function openProjects(branch: string): Set<string> {
  const out = new Set<string>();
  hocuspocus.documents.forEach((doc, name: string) => {
    const p = parseDocName(name);
    if (p?.branch === branch && usersOf(name, doc) > 0) out.add(p.projectId);
  });
  return out;
}

/** Whether any tab or agent has something of the branch open. */
export function branchOpen(projectId: string, branch: string): boolean {
  return [...hocuspocus.documents.keys()].some((name) => name.startsWith(`${projectId}::${branch}::`));
}

/** Comments changed server-side: every open editor on the branch refetches them. */
export function bumpCommentsSignal(projectId: string, branch: string): void {
  setSignal(projectId, branch, 'v', COMMENTS_SIGNAL);
}

/** A thread changed server-side: a decision shows on every branch, any other thread on its own. */
export function signalThread(projectId: string, c: { branch: string; decision?: unknown }): void {
  if (!c.decision) { bumpCommentsSignal(projectId, c.branch); return; }
  for (const name of hocuspocus.documents.keys()) {
    if (name.startsWith(`${projectId}::`) && name.endsWith(`::${COMMENTS_SIGNAL}`)) bumpCommentsSignal(projectId, name.slice(projectId.length + 2, -COMMENTS_SIGNAL.length - 2));
  }
}

/** An agent changed this branch's source. Clients with auto-typeset on arm the
 *  same debounce a keystroke arms; only the elected one compiles. Callers hold
 *  the per-repo git lock, so this must stay a synchronous in-memory write. */
export function signalAgentWrite(projectId: string, branch: string): void {
  setSignal(projectId, branch, 'a');
}

/** An agent-caused typeset started ('start', emitted only after the branch's
 *  docs are flushed, so it covers every edit a client can already see) or
 *  finished ('done'). */
export function signalAgentTypeset(projectId: string, branch: string, phase: 'start' | 'done'): void {
  setSignal(projectId, branch, phase === 'start' ? 'ts' : 'td');
}

/** Per branch: how many typesets wait for new commits, and since when. */
const waitingTypesets = new Map<string, { n: number; since: number }>();
function showWaiting(projectId: string, branch: string, doc: Y.Doc | undefined): void {
  const waits = waitingTypesets.get(changesKey(projectId, branch))?.since ?? 0;
  try { if (doc && (doc.getMap<number>('signal').get('w') ?? 0) !== waits) doc.getMap<number>('signal').set('w', waits); } catch { /* best effort */ }
}
/** A typeset of the branch began (1) or ended (-1) waiting for new commits.
 *  A state, not a stamp: a tab that joins during the wait must see it too. */
export function signalTypesetWaiting(projectId: string, branch: string, change: 1 | -1): void {
  const key = changesKey(projectId, branch);
  const was = waitingTypesets.get(key);
  const n = (was?.n ?? 0) + change;
  if (n > 0) waitingTypesets.set(key, { n, since: was?.since ?? signalStamp() }); else waitingTypesets.delete(key);
  showWaiting(projectId, branch, hocuspocus.documents.get(docName(projectId, branch, FILES_SIGNAL)) as Y.Doc | undefined);
}

/** A typeset that no agent caused finished: the branch's clients with
 *  auto-typeset on show it, whoever asked for it. */
export function signalTypesetFinished(projectId: string, branch: string): void {
  setSignal(projectId, branch, 'r');
}


/**
 * Drop every live collab socket on a project, forcing clients to reconnect and
 * re-authenticate. Access is only checked in onAuthenticate (connect time), so
 * without this a user whose access was just revoked keeps editing the shared
 * document — and those edits keep being written to disk and auto-committed.
 * The close code is a plain reset, so the provider reconnects on its own:
 * still-allowed users resume, revoked ones are refused by the auth hook.
 */
export function closeProjectConnections(projectId: string): void {
  accessMayEnd();
  hocuspocus.documents.forEach((_doc: Y.Doc, name: string) => {
    const parsed = parseDocName(name);
    if (parsed && parsed.projectId === projectId) hocuspocus.closeConnections(name);
  });
}

/**
 * Drop every live collab socket of one account on this node, the way
 * closeProjectConnections does for a project: the client reconnects and the
 * auth hook refuses an account that was disabled or deleted meanwhile.
 */
export function closeUserConnections(userId: string): void {
  accessMayEnd();
  hocuspocus.documents.forEach((doc) => {
    for (const c of doc.getConnections()) {
      if (c.context?.userId === userId) c.close({ code: 4205, reason: 'Reset Connection' });
    }
  });
}

/**
 * Close this node's sockets whose credential no longer signs anyone in: the
 * session ended (signed out, a password change or reset, expiry), the access
 * token was revoked or expired, the guest's link ended, or the account was
 * disabled. Access is otherwise decided once, at connect. Each socket is
 * checked again with the headers it connected with; the client reconnects
 * and the auth hook decides afresh. `userId`: only that account's sockets.
 * A check that fails on a datastore error keeps the socket.
 */
export async function closeSignedOutConnections(userId?: string): Promise<number> {
  if (!AUTH_ENABLED) return 0;
  accessMayEnd();
  const checks = new Map<unknown, Map<string, Promise<boolean>>>();
  const pending: Array<{ conn: { close(e?: { code: number; reason: string }): void }; live: Promise<boolean> }> = [];
  hocuspocus.documents.forEach((doc, name) => {
    const projectId = parseDocName(name)?.projectId;
    for (const c of doc.getConnections()) {
      const owner = (c.context as { userId?: string } | undefined)?.userId;
      if (!owner || !projectId || (userId && owner !== userId)) continue;
      const request = (c as unknown as { request?: { headers: Record<string, string | string[] | undefined> } }).request;
      if (!request) continue;
      let perProject = checks.get(request);
      if (!perProject) checks.set(request, perProject = new Map());
      let live = perProject.get(projectId);
      if (!live) perProject.set(projectId, live = stillSignedIn(request.headers, owner, projectId).catch(() => true));
      pending.push({ conn: c, live });
    }
  });
  let closed = 0;
  for (const { conn, live } of pending) {
    if (await live) continue;
    conn.close({ code: 4205, reason: 'Reset Connection' });
    closed++;
  }
  return closed;
}

async function stillSignedIn(headers: Record<string, string | string[] | undefined>, userId: string, projectId: string): Promise<boolean> {
  const header = headers.authorization;
  if (typeof header === 'string' && header.startsWith(`Bearer ${TOKEN_PREFIX}`)) return (await userFromToken(header))?.user.id === userId;
  const cookie = headers.cookie as string | undefined;
  const user = await userFromRequest(cookie);
  if (user) return user.id === userId;
  const guest = await guestFromRequest(cookie, projectId);
  return !!guest && guest !== 'ended' && guest.id === userId;
}

/** How often every socket is checked again (closeSignedOutConnections):
 *  what reaches a socket on another node, or ends without an event here
 *  (an expiry), reaches it within this. */
export const SIGNED_OUT_CHECK_MS = 60_000;

if (AUTH_ENABLED) onCredentialsEnded((userId) => { closeSignedOutConnections(userId).catch(() => {}); });

/** A file as comments are placed in it: its text, and where an anchor's text is in it.
 *  `live`: read from an open document, so good for this synchronous tick only. */
export interface CommentText extends Locator { text: string; live: boolean }

/** The open document of a file, else the file as its document would load:
 *  null when there is none. */
export function commentText(projectId: string, branch: string, filePath: string): CommentText | null {
  const name = docName(projectId, branch, filePath);
  const live = loadedDoc(name)?.getText(TEXT_KEY);
  if (live) {
    const text = live.toString();
    return { text, live: true, ...locator(text, () => live) };
  }
  let raw: string | null = null;
  try { raw = readIfPresent(safeJoin(branchDir(projectId, branch), filePath)); } catch { /* a path outside the branch, or unreadable */ }
  if (raw === null) return null;
  const { text } = docView(raw);
  return { text, live: false, ...locator(text, () => closedText(name, text)) };
}

/** The document a file nobody has open would load as: its snapshot brought up to `text`. Null without a snapshot. */
function closedText(name: string, text: string): Y.Text | null {
  const snap = readSnapshot(name);
  if (!snap) return null;
  const doc = new Y.Doc();
  Y.applyUpdate(doc, snap);
  const ytext = doc.getText(TEXT_KEY);
  const held = ytext.toString();
  if (held !== text) {
    doc.transact(() => {
      if (held.replace(/\r\n?/g, '\n') === text) dropCarriageReturns(ytext, held);
      else applyTextDiff(ytext, held, text);
    });
  }
  return ytext;
}

/** The anchor of from..to in a file's text (CommentText), for a comment the
 *  server places. A file nobody has open gets a snapshot now, so that the
 *  document it later loads as knows the characters the anchor names. */
export function anchorAt(projectId: string, branch: string, filePath: string, from: number, to: number): Anchor | null {
  return anchorsAt(projectId, branch, filePath, [{ from, to }])[0];
}

/** anchorAt for several places in one file, which is read once. */
export function anchorsAt(projectId: string, branch: string, filePath: string, places: { from: number; to: number }[]): (Anchor | null)[] {
  const name = docName(projectId, branch, filePath);
  if (!hocuspocus.documents.has(name)) finishSave(name);
  const at = commentText(projectId, branch, filePath);
  if (!at || !places.length) return places.map(() => null);
  let ytext: Y.Text | null | undefined = loadedDoc(name)?.getText(TEXT_KEY);
  if (!ytext && !hocuspocus.documents.has(name) && !isGone(name) && isProjectFile(filePath)) {
    ytext = closedText(name, at.text);
    if (!ytext) {
      ytext = new Y.Doc().getText(TEXT_KEY);
      ytext.insert(0, at.text);
    }
    writeSnapshot(name, ytext.doc!);
    lastSnapshot.delete(name); // kept for loaded documents only
  }
  return places.map(({ from, to }) => (to > at.text.length ? null : { ...at.anchor(from, to), ...(ytext ? charIds(ytext, from, to) : {}) }));
}

/**
 * Replace from..to, which the caller has just found to read `quote`, in the
 * LIVE collab doc when one is open; any other text there is 'stale'.
 * A disk read-modify-write would rebuild the doc from a stale snapshot and
 * silently revert every collaborator's unflushed edits — the CRDT edit below
 * merges with concurrent typing instead. Returns 'no-doc' when the file has
 * no loaded doc (caller falls back to the disk path, which is then safe).
 */
export function applySuggestionToDoc(
  projectId: string,
  branch: string,
  filePath: string,
  anchor: { from: number; to: number; quote: string },
  replacement: string,
  origin?: unknown,
): 'applied' | 'stale' | 'no-doc' {
  const name = docName(projectId, branch, filePath);
  const doc = loadedDoc(name);
  if (!doc) return 'no-doc';
  assertUtf8(projectId, branch, filePath);
  const ytext = doc.getText(TEXT_KEY);
  const { from, to, quote } = anchor;
  if (ytext.toString().slice(from, to) !== quote) return 'stale';
  const insert = replacement.replace(/\r\n?/g, '\n');
  doc.transact(() => {
    const spans = applyTextDiff(ytext, ytext.toString().slice(from, to), insert, from);
    if (origin === AGENT_ORIGIN) markAgentSpans(doc, spans);
  }, origin);
  try { writeDocToDisk(name, doc); } catch (err) { throw new NotStoredError(err); } // on disk immediately, like a manual flush
  return 'applied';
}

/**
 * Apply several edits to the LIVE collab doc as one transaction, back to
 * front so each offset still means what it did in the text the caller read,
 * then write the doc to disk like applySuggestionToDoc. The caller verified
 * the edits against openDocContent in the same tick, so there is no stale
 * outcome; 'no-doc' when the file has no loaded doc.
 */
export function applyEditsToDoc(
  projectId: string,
  branch: string,
  filePath: string,
  edits: Array<{ from: number; to: number; insert: string }>,
  origin?: unknown,
): 'applied' | 'no-doc' {
  const name = docName(projectId, branch, filePath);
  const doc = loadedDoc(name);
  if (!doc) return 'no-doc';
  assertUtf8(projectId, branch, filePath);
  const ytext = doc.getText(TEXT_KEY);
  const order = [...edits].sort((a, b) => b.from - a.from);
  doc.transact(() => {
    for (const e of order) {
      if (e.to > e.from) ytext.delete(e.from, e.to - e.from);
      if (e.insert) ytext.insert(e.from, e.insert);
    }
  }, origin);
  try { writeDocToDisk(name, doc); } catch (err) { throw new NotStoredError(err); }
  return 'applied';
}

/** Live content of a loaded collab doc, or null when no doc is open — the
 *  reader edit_file uses to choose CRDT-apply over disk-splice. The returned
 *  string is only trustworthy for offsets within the same synchronous tick
 *  (any await lets human keystrokes land in between). */
export function openDocContent(projectId: string, branch: string, filePath: string): string | null {
  const doc = loadedDoc(docName(projectId, branch, filePath));
  return doc ? doc.getText(TEXT_KEY).toString() : null;
}

/** The text of a file as it will be on disk: its open document's, else the file's; null without either, or when it is not text. */
export function textForDisk(projectId: string, branch: string, filePath: string): string | null {
  const name = docName(projectId, branch, filePath);
  const doc = loadedDoc(name);
  if (doc) return diskText(name, doc.getText(TEXT_KEY).toString());
  try {
    const file = readFileText(safeJoin(branchDir(projectId, branch), filePath));
    return file?.utf8 ? file.raw : null;
  } catch { return null; }
}

/** Yjs transaction origin stamped on agent (MCP) edits. Origins do not cross
 *  the wire — remote clients see the provider as origin — so this serves
 *  server-side attribution; clients read the doc's AGENT_EDITS_KEY marks. */
export const AGENT_ORIGIN = 'aldine-agent';

/** Reserved agent awareness identity (UX.md): the violet is kept OUT of the
 *  human color palette — if a human can get agent-violet, the semantics
 *  collapse. Field shape mirrors what CodePane.tsx sets for humans. */
export const AGENT_AWARENESS_USER = { name: 'Assistant', color: '#a78bfa', colorLight: '#a78bfa55', isAgent: true } as const;

/** "ChatGPT (for Ada)": the connected clients the session's calls came
 *  through and the people whose tokens they ran under. A call that names no
 *  client counts as "Assistant" (agentVia), so it is never shown as another
 *  client's work. */
export function agentDisplayName(owners: Iterable<string>, via: Iterable<string> = []): string {
  const names = [...new Set(owners)].filter(Boolean);
  const agent = [...new Set(via)].filter(Boolean).join(', ') || AGENT_AWARENESS_USER.name;
  return names.length ? `${agent} (for ${names.join(', ')})` : agent;
}

/** How a call's client is listed: its name, "Assistant" when it has none. */
const agentVia = (via: string | null | undefined): string => via || AGENT_AWARENESS_USER.name;

/** Overridable so the session-review e2e can see the idle toast without a 60 s wait. */
const AGENT_PRESENCE_TTL_MS = Number(process.env.ALDINE_AGENT_PRESENCE_TTL_MS || '') || 60_000;

/** The agent in one doc: until ~60 s after its last write there, and for
 *  whom. Kept apart from the loaded docs on purpose — Hocuspocus unloads a
 *  doc with its last connection (a sole viewer's reload), and the presence
 *  must outlive that so the reloaded doc shows it again. */
interface AgentPresence { expiresAt: number; timer: NodeJS.Timeout; owners: Set<string>; via: Set<string>; session: string }
const agentPresence = new Map<string, AgentPresence>();

/**
 * The agent's session on a branch, across its files: from the first write
 * until ~60 s after the last, and held open while a typeset it asked for
 * runs (a long one would otherwise end the session in the middle). The
 * editor's session end, its review prompt and the away check key on this,
 * not on one file's presence: a person who switches files, or never opens
 * the one Claude is in, must not see a session end that has not.
 */
interface AgentSession { startedAt: number; expiresAt: number; holds: number; timer: NodeJS.Timeout | null; owners: Set<string>; via: Set<string> }
const agentSessions = new Map<string, AgentSession>();
type AwarenessDoc = { awareness?: { setLocalState(s: unknown): void; getLocalState(): unknown } };

const sessionLive = (s: AgentSession | undefined, now = Date.now()): boolean => !!s && (s.holds > 0 || s.expiresAt > now);

/** An agent edit held off by people typing: what it would change (Yjs relative positions) and which clients it waits on, shown to them in the editor. */
interface AgentWait { id: string; ranges: Array<{ from: unknown; to: unknown }>; clients: number[]; owners: Set<string>; via: Set<string>; until: number; timer: NodeJS.Timeout }
/** How long a held-off edit is announced, and how long an "Allow now" for it holds. */
export const AGENT_WAIT_MS = 60_000;
const agentWaits = new Map<string, AgentWait>();
/** Per doc: the ranges each client allowed the agent into, and when the server saw it. */
const agentAllows = new Map<string, Map<number, { ranges: Array<{ from: unknown; to: unknown }>; at: number }>>();

/**
 * The server's awareness on a file's doc: the agent while its presence or a
 * held-off edit is live (the latter as agentWait), nothing otherwise.
 * setLocalState, not setLocalStateField: Hocuspocus nulls the server-side
 * local state at doc creation, and y-protocols' setLocalStateField is a
 * silent no-op on a null state — the agent would never appear.
 */
function syncAgentAwareness(name: string, doc = hocuspocus.documents.get(name) as AwarenessDoc | undefined): void {
  if (!doc?.awareness) return;
  const now = Date.now();
  const live = agentPresence.get(name);
  const presence = live && live.expiresAt > now ? live : null;
  const found = agentWaits.get(name);
  const wait = found && found.until > now ? found : null;
  if (!presence && !wait) {
    if (doc.awareness.getLocalState() !== null) doc.awareness.setLocalState(null);
    return;
  }
  const session = presence ? agentSessions.get(presence.session) : undefined;
  doc.awareness.setLocalState({
    user: { ...AGENT_AWARENESS_USER, name: agentDisplayName(presence?.owners ?? wait!.owners, presence?.via ?? wait!.via), startedAt: session?.startedAt ?? now },
    ...(wait ? { agentWait: { id: wait.id, ranges: wait.ranges, clients: wait.clients, until: wait.until } } : {}),
  });
}

function clearAgentWait(name: string): void {
  const wait = agentWaits.get(name);
  if (!wait) return;
  clearTimeout(wait.timer);
  agentWaits.delete(name);
  syncAgentAwareness(name);
}

/**
 * Tells the people an agent edit waits on, in their editor, what it would
 * change: they can let it in at once ("Allow now"). One announcement per
 * file, the latest; it lapses after AGENT_WAIT_MS or when an agent edit lands.
 */
export function announceAgentWait(projectId: string, branch: string, filePath: string, ranges: Array<{ from: number; to: number }>, clients: number[], owner?: string | null, via?: string | null): void {
  const name = docName(projectId, branch, filePath);
  const doc = hocuspocus.documents.get(name) as (Y.Doc & AwarenessDoc) | undefined;
  if (!doc?.awareness || !ranges.length || !clients.length) return;
  const text = doc.getText(TEXT_KEY);
  const rel = (i: number) => Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(text, Math.max(0, Math.min(i, text.length))));
  const prev = agentWaits.get(name);
  if (prev) clearTimeout(prev.timer);
  const timer = setTimeout(() => { if (agentWaits.get(name)?.timer === timer) clearAgentWait(name); }, AGENT_WAIT_MS);
  timer.unref?.();
  agentWaits.set(name, {
    id: crypto.randomBytes(6).toString('hex'),
    ranges: ranges.map((r) => ({ from: rel(r.from), to: rel(r.to) })),
    clients: [...new Set(clients)],
    owners: new Set(owner ? [owner] : []),
    via: new Set([agentVia(via)]),
    until: Date.now() + AGENT_WAIT_MS,
    timer,
  });
  syncAgentAwareness(name, doc);
}

/**
 * The session on the branch's signal doc, which every open editor of the
 * branch is connected to whatever file it shows: the agent's identity with
 * `files`, the paths it wrote within the last ~60 s. Null once the session
 * is over.
 */
function publishBranchAgent(projectId: string, branch: string): void {
  const doc = hocuspocus.documents.get(docName(projectId, branch, FILES_SIGNAL)) as AwarenessDoc | undefined;
  if (!doc?.awareness) return;
  const key = changesKey(projectId, branch);
  const session = agentSessions.get(key);
  if (!session || !sessionLive(session)) {
    if (doc.awareness.getLocalState() !== null) doc.awareness.setLocalState(null);
    return;
  }
  const now = Date.now();
  const prefix = `${key}::`;
  const files: string[] = [];
  for (const [name, live] of agentPresence) if (name.startsWith(prefix) && live.expiresAt > now) files.push(name.slice(prefix.length));
  try {
    doc.awareness.setLocalState({ user: { ...AGENT_AWARENESS_USER, name: agentDisplayName(session.owners, session.via), startedAt: session.startedAt }, files: files.sort() });
  } catch { /* doc unloaded meanwhile */ }
}

/** Ends the session TTL after its last call, unless a typeset holds it. */
function armSession(key: string, session: AgentSession): void {
  if (session.timer) clearTimeout(session.timer);
  session.timer = null;
  if (session.holds > 0) return;
  session.timer = setTimeout(() => {
    session.timer = null;
    if (agentSessions.get(key) !== session) return;
    // Node may fire a timer a millisecond before its delay is up: still live
    // then, so wait again rather than leave the session open for good.
    if (sessionLive(session)) { armSession(key, session); return; }
    agentSessions.delete(key);
    const [projectId, branch] = key.split('::');
    publishBranchAgent(projectId, branch);
  }, Math.max(0, session.expiresAt - Date.now()));
  session.timer.unref?.();
}

/**
 * Show the agent in a doc's presence, and in its branch's session, while
 * it writes. MCP writes run in-process with no Hocuspocus connection, so
 * presence rides the loaded docs' own awareness instances (the server
 * relays its local state to clients). `owner` is whom the token belongs to,
 * shown as "Assistant (for Ada)". Expires ~60 s after the last tool call so an
 * idle agent doesn't permanently haunt the presence chip; the session's
 * start time survives re-marks, so its first commit is still the session's
 * after a reload.
 */
export function markAgentPresence(projectId: string, branch: string, filePath: string, owner?: string | null, via?: string | null): void {
  const name = docName(projectId, branch, filePath);
  const key = changesKey(projectId, branch);
  const now = Date.now();
  let session = agentSessions.get(key);
  if (!session || !sessionLive(session, now)) {
    if (session?.timer) clearTimeout(session.timer);
    session = { startedAt: now, expiresAt: 0, holds: 0, timer: null, owners: new Set(), via: new Set() };
    agentSessions.set(key, session);
  }
  session.expiresAt = now + AGENT_PRESENCE_TTL_MS;
  if (owner) session.owners.add(owner);
  session.via.add(agentVia(via));
  armSession(key, session);
  const prev = agentPresence.get(name);
  if (prev) clearTimeout(prev.timer);
  const timer = setTimeout(() => {
    agentPresence.delete(name);
    try { syncAgentAwareness(name); } catch { /* doc unloaded meanwhile */ }
    publishBranchAgent(projectId, branch);
  }, AGENT_PRESENCE_TTL_MS);
  timer.unref?.();
  const owners = new Set(prev && prev.expiresAt > now ? prev.owners : []);
  if (owner) owners.add(owner);
  const clients = new Set(prev && prev.expiresAt > now ? prev.via : []);
  clients.add(agentVia(via));
  const live: AgentPresence = { expiresAt: now + AGENT_PRESENCE_TTL_MS, timer, owners, via: clients, session: key };
  agentPresence.set(name, live);
  // An agent edit is landing in this file: whatever it waited on is over.
  const wait = agentWaits.get(name);
  if (wait) { clearTimeout(wait.timer); agentWaits.delete(name); }
  syncAgentAwareness(name);
  publishBranchAgent(projectId, branch);
}

/**
 * Keep a live session on the branch open until the returned release runs,
 * then for the usual ~60 s: an agent's typeset. Starts nothing when no
 * session is live — a typeset alone is not an edit to review.
 */
export function holdAgentSession(projectId: string, branch: string): () => void {
  const key = changesKey(projectId, branch);
  const session = agentSessions.get(key);
  if (!session || !sessionLive(session)) return () => {};
  session.holds++;
  armSession(key, session);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    session.holds--;
    session.expiresAt = Math.max(session.expiresAt, Date.now() + AGENT_PRESENCE_TTL_MS);
    if (agentSessions.get(key) === session) armSession(key, session);
  };
}

/** Whether an agent session is live on the branch — what the away check
 *  asks, so a prompt is never raised for work a running session will
 *  report itself when it ends. */
export function agentSessionActive(projectId: string, branch: string): boolean {
  return sessionLive(agentSessions.get(changesKey(projectId, branch)));
}

/** ALDINE_MCP_TYPING_GRACE_MS: 0 turns the guard off, blank (what compose passes for an unset one) or no number is the default. */
export function typingGraceMs(value = process.env.ALDINE_MCP_TYPING_GRACE_MS): number {
  const ms = Number(value?.trim() || NaN);
  return Number.isFinite(ms) ? Math.max(0, ms) : 8000;
}
/** How long after a person's last keystroke their cursor still holds off an agent edit. */
export const TYPING_GRACE_MS = typingGraceMs();
/** How far from a change, in characters on its own line, a typist's cursor still counts as at it. */
export const TYPING_NEAR_CHARS = 40;

/** Per open doc: when each Yjs client last changed its text, by this server's clock. */
const lastTyped = new Map<string, Map<number, number>>();
/** Per open doc: each client's last cursor (as published) and when it last moved. */
const lastCursor = new Map<string, Map<number, { key: string; at: number }>>();

/**
 * Records who changed the text, by the server's clock: the awareness clients of
 * the connection the update came over (inserts and deletes alike), plus the
 * clients whose inserts it carries (an update relayed from another node has no
 * connection here). A cursor move is not an update, so it never counts.
 */
function noteTyping(documentName: string, document: unknown, origin: object, update: Uint8Array | undefined): void {
  const now = Date.now();
  const ids = new Set<number>();
  const ws = (origin as { webSocket?: unknown }).webSocket;
  const clients: Set<number> | undefined = ws ? (document as { getClients?: (ws: unknown) => Set<number> })?.getClients?.(ws) : undefined;
  if (clients) for (const id of clients) ids.add(id);
  if (update) {
    try { for (const st of Y.decodeUpdate(update).structs) ids.add(st.id.client); } catch { /* not a decodable v1 update */ }
  }
  if (!ids.size) return;
  const map = lastTyped.get(documentName) ?? new Map<number, number>();
  for (const id of ids) map.set(id, now);
  lastTyped.set(documentName, map);
}

function noteCursorMoves(documentName: string, changed: number[], removed: number[], awareness: { getStates(): Map<number, any> }): void {
  const now = Date.now();
  const map = lastCursor.get(documentName) ?? new Map<number, { key: string; at: number }>();
  const states = awareness.getStates();
  const wait = agentWaits.get(documentName);
  for (const id of changed) {
    const state = states.get(id);
    const key = JSON.stringify(state?.cursor ?? null);
    if (map.get(id)?.key !== key) map.set(id, { key, at: now });
    // "Allow now" on the announced edit: that person lets the agent into its ranges for AGENT_WAIT_MS.
    if (wait && wait.until > now && state?.agentAllow?.id === wait.id && wait.clients.includes(id)) {
      const allows = agentAllows.get(documentName) ?? new Map();
      allows.set(id, { ranges: wait.ranges, at: now });
      agentAllows.set(documentName, allows);
      wait.clients = wait.clients.filter((c) => c !== id);
      if (!wait.clients.length) clearAgentWait(documentName);
      else syncAgentAwareness(documentName);
    }
  }
  for (const id of removed) { map.delete(id); agentAllows.get(documentName)?.delete(id); }
  lastCursor.set(documentName, map);
}

/** A change's range widened by TYPING_NEAR_CHARS each way, never past the line it is on. */
function nearWindow(text: string, r: { from: number; to: number }): { from: number; to: number } {
  const lineStart = text.lastIndexOf('\n', r.from - 1) + 1;
  const nl = text.indexOf('\n', r.to);
  const lineEnd = nl === -1 ? text.length : nl;
  return { from: Math.max(lineStart, r.from - TYPING_NEAR_CHARS), to: Math.min(lineEnd, r.to + TYPING_NEAR_CHARS) };
}

export interface EditBlock { index: number; names: string[]; clients: number[]; retryAfterMs: number }

/**
 * The edits a person is working on right now, each with who and how long until
 * their grace runs out. Per person, judged on their own activity only:
 * - they changed the text within TYPING_GRACE_MS and their caret or selection
 *   is at the edit's changed range or within TYPING_NEAR_CHARS of it on its line;
 * - or their selection (not a bare caret) overlaps the changed range and they
 *   made it within TYPING_GRACE_MS: they are about to replace that text.
 * A cursor or selection left resting blocks nothing. `ranges` are the changed
 * ranges (what differs between quote and replacement), not the quotes. Panes
 * publish their cursor as Yjs relative positions; a pane parked on another
 * file publishes none.
 */
export function peopleEditingRanges(projectId: string, branch: string, filePath: string, ranges: Array<{ from: number; to: number }>, now = Date.now()): EditBlock[] {
  const name = docName(projectId, branch, filePath);
  const doc = hocuspocus.documents.get(name) as (Y.Doc & { awareness?: { clientID: number; getStates(): Map<number, any> } }) | undefined;
  if (!doc?.awareness || !ranges.length || TYPING_GRACE_MS === 0) return [];
  const text = doc.getText(TEXT_KEY);
  const content = text.toString();
  const typed = lastTyped.get(name);
  const moved = lastCursor.get(name);
  const at = (json: unknown): number | null => {
    try {
      const pos = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(json), doc);
      return pos && pos.type === text ? pos.index : null;
    } catch { return null; }
  };
  const windows = ranges.map((r) => nearWindow(content, r));
  const allows = agentAllows.get(name);
  const allowedFor = (clientId: number, r: { from: number; to: number }) => {
    const a = allows?.get(clientId);
    if (!a || now - a.at >= AGENT_WAIT_MS) return false;
    return a.ranges.some((x) => {
      const from = at(x.from), to = at(x.to);
      if (from === null || to === null) return false;
      const w = nearWindow(content, { from, to });
      return !(r.from > w.to || r.to < w.from);
    });
  };
  const blocks = new Map<number, { names: Set<string>; clients: Set<number>; retryAfterMs: number }>();
  for (const [clientId, state] of doc.awareness.getStates()) {
    if (clientId === doc.awareness.clientID) continue;
    const user = state?.user;
    const cursor = state?.cursor;
    if (!user || user.isAgent || !cursor?.anchor || !cursor?.head) continue;
    const typedAgo = now - (typed?.get(clientId) ?? -Infinity);
    const selectedAgo = now - (moved?.get(clientId)?.at ?? -Infinity);
    const typing = typedAgo < TYPING_GRACE_MS;
    if (!typing && selectedAgo >= TYPING_GRACE_MS) continue;
    const anchor = at(cursor.anchor);
    const head = at(cursor.head);
    if (anchor === null || head === null) continue;
    const lo = Math.min(anchor, head), hi = Math.max(anchor, head);
    const who = typeof user.name === 'string' && user.name.trim() ? user.name.trim() : 'Someone';
    ranges.forEach((r, i) => {
      if (allowedFor(clientId, r)) return;
      let wait = 0;
      if (typing && !(lo > windows[i].to || hi < windows[i].from)) wait = TYPING_GRACE_MS - typedAgo;
      if (hi > lo && selectedAgo < TYPING_GRACE_MS && !(lo > r.to || hi < r.from)) wait = Math.max(wait, TYPING_GRACE_MS - selectedAgo);
      if (wait <= 0) return;
      const b = blocks.get(i) ?? { names: new Set<string>(), clients: new Set<number>(), retryAfterMs: 0 };
      b.names.add(who);
      b.clients.add(clientId);
      b.retryAfterMs = Math.max(b.retryAfterMs, Math.ceil(wait));
      blocks.set(i, b);
    });
  }
  return [...blocks.entries()].sort((a, b) => a[0] - b[0]).map(([index, b]) => ({ index, names: [...b.names], clients: [...b.clients], retryAfterMs: b.retryAfterMs }));
}

/** Synchronously flush every loaded doc of a project+branch to disk (before
 *  compile/commit/merge). Tries them all, then throws NotStoredError if one
 *  could not be written. `paths`: files about to go or change their name, for
 *  which that holds when they are closed as well: the record of an unfinished
 *  save, and with it what was typed, ends with the name. */
export function flushBranchDocs(projectId: string, branch: string, paths: Iterable<string> = []): number {
  let n = 0;
  let failed: unknown = null;
  const files: string[] = [];
  hocuspocus.documents.forEach((doc: Y.Doc & { name: string }, name: string) => {
    const parsed = parseDocName(name);
    if (parsed && parsed.projectId === projectId && parsed.branch === branch) {
      try { writeDocToDisk(name, doc); n++; } catch (err) { failed ??= err; files.push(parsed.filePath); }
    }
  });
  for (const name of [...unfinished.keys()]) {
    const p = parseDocName(name)!;
    if (p.projectId !== projectId || p.branch !== branch || hocuspocus.documents.has(name) || holds.has(changesKey(projectId, branch))) continue;
    try { finishSave(name); } catch (err) { console.error(`[collab] could not finish the save of ${name}: ${(err as Error).message}`); }
  }
  for (const filePath of paths) {
    const name = docName(projectId, branch, filePath);
    if (hocuspocus.documents.has(name)) continue;
    try { finishSave(name); } catch (err) { failed ??= err; files.push(filePath); }
  }
  if (failed) throw new NotStoredError(failed, files);
  return n;
}

/**
 * Whether an editor shows this doc: an editor pane says who it is in
 * awareness while the file is open, and leaves awareness when it moves to
 * another file. The agent's presence is the server's own state, not a pane.
 */
function shownInEditor(doc: Y.Doc): boolean {
  const awareness = (doc as Y.Doc & { awareness?: { getStates(): Map<number, { user?: { isAgent?: boolean } } | null> } }).awareness;
  for (const state of awareness?.getStates().values() ?? []) {
    if (state?.user && !state.user.isAgent) return true;
  }
  return false;
}

/** The state doc `name` had when it was last stored, from its snapshot; null
 *  when that is not the text `hash` was taken of. */
function savedText(name: string, hash: string): { state: Uint8Array; text: string } | null {
  const base = failing.get(name)?.base;
  if (base?.state && (sha1(base.text) === hash || sha1(withCrlf(base.text)) === hash)) return { state: base.state, text: base.text };
  const state = readSnapshot(name);
  if (!state) return null;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, state);
    const text = doc.getText(TEXT_KEY).toString();
    return sha1(text) === hash || sha1(withCrlf(text)) === hash ? { state, text } : null;
  } finally { doc.destroy(); }
}

/**
 * After files changed on disk behind the docs (a REST/tool write, git
 * merge/revert; a pull goes through rewriteUnderDocs), push new content into
 * loaded docs so connected editors update in place: only the changed spans,
 * never the whole text, so a person typing elsewhere in the file keeps their
 * cursor and keystrokes. Text a doc has not stored yet stays: a doc whose
 * file did not change is left alone, and in one that did the change is merged
 * with it. Callers flush first all the same, or what they write is built on
 * an older text than people see.
 * `changed` = the paths the caller rewrote; omitted means git rewrote the
 * tree and every path counts as changed — the conservative default, so a
 * caller that forgets its paths gets spurious conflicts, never missed ones.
 * `agent` = an agent write: each path with its content before the write,
 * whose changed spans are marked as Claude's (AGENT_EDITS_KEY), in the
 * loaded doc or, for a file no editor has loaded, in its snapshot.
 */
export function refreshBranchDocsFromDisk(projectId: string, branch: string, changed?: string[], opts: { agent?: Map<string, string | Buffer | null> } = {}): void {
  reviveDocs(projectId, branch);
  bumpFilesSignal(projectId, branch); // every caller just changed the branch on disk
  if (changed) markPathsChanged(projectId, branch, changed);
  else markTreeChanged(projectId, branch);
  const loaded = new Set<string>();
  hocuspocus.documents.forEach((doc: Y.Doc & { name: string }, name: string) => {
    const parsed = parseDocName(name);
    if (!parsed || parsed.projectId !== projectId || parsed.branch !== branch) return;
    // A document still loading reads the file itself; an agent's marks for
    // it go into its snapshot, as for a closed file.
    if (stillLoading(name, doc)) return;
    loaded.add(parsed.filePath);
    let file: ReturnType<typeof readFileText>;
    try {
      const abs = safeJoin(branchDir(projectId, branch), parsed.filePath);
      if (isTorn(name, abs)) return; // in pieces from our own failed write: the next try mends it
      file = readFileText(abs);
    } catch (err) {
      // Unreadable is not deleted: the doc keeps its text and its snapshot.
      console.error(`[collab] could not read ${parsed.filePath} to refresh its doc: ${(err as Error).message}`);
      return;
    }
    const raw = file?.raw ?? null;
    if (raw === null) {
      // File deleted on disk (merge/reset). A doc no editor shows goes with
      // it: a tab keeps the files it left loaded for a quick switch back,
      // and the next flush would write each of them back.
      if (!isSignalDoc(parsed.filePath) && !shownInEditor(doc) && !failing.get(name)?.lostSince) {
        dropDoc(name);
        return;
      }
      // Drop the hash so the next store re-materializes the still-open doc's
      // content instead of wrongly skipping (which would leave the editor
      // showing content that never persists).
      lastWritten.delete(name);
      return;
    }
    const text = doc.getText(TEXT_KEY);
    const stored = lastWritten.get(name);
    const unsaved = stored !== undefined && stored !== sha1(diskText(name, text.toString()));
    if (!file!.utf8 && !notUtf8Docs.has(name)) {
      endNotUtf8(name, doc, unsaved ? diskText(name, text.toString()) : null);
      return;
    }
    if (file!.utf8) nowUtf8(name);
    const content = adoptLineEndings(name, raw);
    const now = sha1(diskText(name, content));
    // The file is as this doc last stored it: whatever the doc holds beyond
    // that was typed since, and its next store writes it. Decided before the
    // merge below, which needs a snapshot and there may be none.
    if (unsaved && stored === now) return;
    const held = text.toString();
    const agent = opts.agent?.has(parsed.filePath);
    if (unsaved && held !== content) {
      try { mergeOutside(name, parsed, doc, content, !!agent); } catch (err) {
        saveFailed(name, doc, err, { onDisk: false }); // its next try begins with the same merge
        return;
      }
      lastWritten.set(name, now);
      storeOrRetry(name, doc);
      return;
    }
    lastWritten.set(name, now); // disk now holds `raw`; keep tracking in sync
    if (held === content) return;
    doc.transact(() => {
      const spans = applyTextDiff(text, held, content);
      if (agent) markAgentSpans(doc, spans);
    }, agent ? AGENT_ORIGIN : undefined);
    keepSnapshot(name, doc); // the doc's ops changed → keep the reconnect snapshot current
  });
  for (const [filePath, before] of opts.agent ?? []) {
    if (loaded.has(filePath) || !isProjectFile(filePath)) continue;
    let raw: string;
    try { raw = fs.readFileSync(safeJoin(branchDir(projectId, branch), filePath), 'utf8'); } catch { continue; }
    markClosedDoc(docName(projectId, branch, filePath), before, raw);
  }
}
