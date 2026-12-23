import crypto from 'node:crypto';
import { db } from './db/index.js';
import type { Comment } from './db/types.js';
import { importPath } from './util.js';
import { hashText, type Anchor } from './anchors.js';

/**
 * Review comments — anchored to a text range in a file, threaded, resolvable,
 * optionally carrying a suggested replacement the author can accept. Persisted
 * per project through the DataStore; this module owns validation and caps.
 */

export type { Reply, Comment } from './db/types.js';

const MAX_COMMENTS = 2000;
/** Characters of quoted text a comment keeps; of a longer one, its start and a hash of the whole. */
export const MAX_QUOTE = 2000;
/** Characters in a comment, a reply or a suggestion. The routes refuse
 *  longer text, so the caps below never cut what a person wrote. */
export const MAX_COMMENT_TEXT = 20000;
const cap = (s: string | undefined, n: number) => (s == null ? s : s.slice(0, n));

const capped = (a: Anchor): Anchor => (a.quote.length > MAX_QUOTE ? { ...a, quote: a.quote.slice(0, MAX_QUOTE), quoteHash: hashText(a.quote) } : a);

/**
 * The open threads of a project that wait on someone (an assignee or a
 * mention), for /api/for-me, which would otherwise read every project's
 * comments on each Home visit. Per process: a write here drops the project's
 * entry at once; a write on another node shows within WAITING_TTL_MS.
 */
const WAITING_TTL_MS = Number(process.env.ALDINE_WAITING_TTL_MS || '') || 60_000;
const waiting = new Map<string, { at: number; list: Promise<Comment[]> }>();

export function waitingThreads(projectId: string, now = Date.now()): Promise<Comment[]> {
  const hit = waiting.get(projectId);
  if (hit && now - hit.at < WAITING_TTL_MS) return hit.list;
  const list = db().loadComments(projectId).then((all) =>
    all.filter((c) => !c.resolved && (c.assignee || c.mentions?.length || c.replies.some((r) => r.mentions?.length))));
  waiting.set(projectId, { at: now, list });
  list.catch(() => { if (waiting.get(projectId)?.list === list) waiting.delete(projectId); });
  return list;
}

const accepting = new Map<string, Promise<unknown>>();
/** Runs `fn`, which accepts thread `id`, once no other accept of it runs. Read the
 *  thread inside: the one before may have resolved it. */
export function oneAccept<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const run = (accepting.get(id) ?? Promise.resolve()).then(fn);
  const tail = run.then(() => undefined, () => undefined);
  accepting.set(id, tail);
  void tail.then(() => { if (accepting.get(id) === tail) accepting.delete(id); });
  return run;
}

/**
 * Applies thread `id`'s suggestion with the thread resolved first, so that a
 * save that fails leaves the text as it was and the next accept cannot apply
 * it twice. `apply` calls `applied` once the text holds the change; without
 * that the thread is open again afterwards.
 */
export async function resolvedByApplying<T>(projectId: string, id: string, apply: (applied: () => void) => Promise<T>): Promise<T> {
  await resolveComment(projectId, id, true);
  let done = false;
  try { return await apply(() => { done = true; }); }
  finally { if (!done) await resolveComment(projectId, id, false); }
}

/** Every write goes through here, so the waiting cache never outlives it.
 *  Dropped again after the write: a read that started meanwhile saw the old list. */
async function save(projectId: string, list: Comment[]): Promise<void> {
  waiting.delete(projectId);
  try { await db().saveComments(projectId, list); } finally { waiting.delete(projectId); }
}

export async function listComments(projectId: string, branch: string): Promise<Comment[]> {
  return (await db().loadComments(projectId)).filter((c) => c.branch === branch).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    // stored before the route filled in a missing quote; every reader slices it
    .map((c) => (typeof c.anchor.quote === 'string' ? c : { ...c, anchor: { ...c.anchor, quote: '' } }));
}

export async function addComment(projectId: string, c: Omit<Comment, 'id' | 'createdAt' | 'resolved' | 'replies'>): Promise<Comment> {
  const list = await db().loadComments(projectId);
  if (list.length >= MAX_COMMENTS) throw new Error('comment limit reached for this project');
  const comment: Comment = {
    ...c,
    body: cap(c.body, MAX_COMMENT_TEXT)!,
    suggestion: cap(c.suggestion, MAX_COMMENT_TEXT),
    anchor: capped({ ...c.anchor, quote: c.anchor.quote ?? '' }),
    id: crypto.randomBytes(8).toString('base64url'),
    createdAt: new Date().toISOString(),
    resolved: false,
    replies: [],
  };
  list.push(comment);
  await save(projectId, list);
  return comment;
}

export async function replyComment(projectId: string, id: string, author: string, body: string, authorId?: string, mentions?: string[], agentFor?: string): Promise<Comment | null> {
  const list = await db().loadComments(projectId);
  const c = list.find((x) => x.id === id);
  if (!c) return null;
  if (c.replies.length >= 500) throw new Error('reply limit reached');
  c.replies.push({ author, ...(authorId ? { authorId } : {}), body: cap(body, MAX_COMMENT_TEXT)!, createdAt: new Date().toISOString(), ...(mentions?.length ? { mentions } : {}), ...(agentFor ? { agentFor } : {}) });
  await save(projectId, list);
  return c;
}

/** Give thread `id` to one account, or to nobody (null); `previous` is who had it. */
export async function assignComment(projectId: string, id: string, to: { id: string; name: string } | null, by?: string): Promise<{ comment: Comment; previous?: string } | null> {
  const list = await db().loadComments(projectId);
  const c = list.find((x) => x.id === id);
  if (!c) return null;
  const previous = c.assignee?.id;
  if (to) c.assignee = { id: to.id, name: to.name, at: new Date().toISOString(), ...(by ? { by } : {}) };
  else delete c.assignee;
  await save(projectId, list);
  return { comment: c, previous };
}

export async function resolveComment(projectId: string, id: string, resolved: boolean): Promise<Comment | null> {
  const list = await db().loadComments(projectId);
  const c = list.find((x) => x.id === id);
  if (!c) return null;
  c.resolved = resolved;
  await save(projectId, list);
  return c;
}

/** A file or folder on `branch` moved from `from` to `to` (both normalised
 *  tree paths): its comments, or those of every file under the folder, move
 *  with it. `anchors` holds, by comment, its anchor in the new file, whose
 *  document has a history of its own. Returns how many moved. */
export async function movePath(projectId: string, branch: string, from: string, to: string, wasDir: boolean, anchors?: Map<string, Anchor | null>): Promise<number> {
  const list = await db().loadComments(projectId);
  let moved = 0;
  for (const c of list) {
    if (c.branch !== branch) continue;
    const file = importPath(c.file);
    if (!file) continue;
    const next = !wasDir ? (file === from ? to : null)
      : file.startsWith(`${from}/`) ? to + file.slice(from.length) : null;
    if (next === null) continue;
    const anchor = anchors?.get(c.id);
    if (anchor) c.anchor = capped(anchor);
    c.file = next;
    moved++;
  }
  if (moved) await save(projectId, list);
  return moved;
}

export async function deleteComment(projectId: string, id: string): Promise<void> {
  const list = await db().loadComments(projectId);
  await save(projectId, list.filter((c) => c.id !== id));
}

export async function getComment(projectId: string, id: string): Promise<Comment | null> {
  return (await db().loadComments(projectId)).find((c) => c.id === id) ?? null;
}

/** Rewrite a thread's body or suggestion (null drops it), or reply `replyIndex`'s body; null when either is missing. */
export async function editComment(projectId: string, id: string, change: { body?: string; suggestion?: string | null }, replyIndex?: number): Promise<Comment | null> {
  const list = await db().loadComments(projectId);
  const c = list.find((x) => x.id === id);
  if (!c) return null;
  const at = new Date().toISOString();
  if (replyIndex !== undefined) {
    const r = c.replies[replyIndex];
    if (!r) return null;
    if (change.body !== undefined) { r.body = cap(change.body, MAX_COMMENT_TEXT)!; r.editedAt = at; }
  } else {
    if (change.body !== undefined) c.body = cap(change.body, MAX_COMMENT_TEXT)!;
    if (change.suggestion === null) delete c.suggestion;
    else if (change.suggestion !== undefined) c.suggestion = cap(change.suggestion, MAX_COMMENT_TEXT)!;
    c.editedAt = at;
  }
  await save(projectId, list);
  return c;
}
