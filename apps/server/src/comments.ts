import crypto from 'node:crypto';
import { db } from './db/index.js';
import type { Comment } from './db/types.js';
import { importPath, queued } from './util.js';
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
 * The open threads of a project that wait on someone (an assignee, a mention
 * or a decision), for /api/for-me, which would otherwise read every project's
 * comments on each Home visit. Per process: a write here drops the project's
 * entry at once; a write on another node shows within WAITING_TTL_MS.
 */
const WAITING_TTL_MS = Number(process.env.ALDINE_WAITING_TTL_MS || '') || 60_000;
const waiting = new Map<string, { at: number; list: Promise<Comment[]> }>();

export function waitingThreads(projectId: string, now = Date.now()): Promise<Comment[]> {
  const hit = waiting.get(projectId);
  if (hit && now - hit.at < WAITING_TTL_MS) return hit.list;
  const list = db().loadComments(projectId).then((all) =>
    all.filter((c) => !c.resolved && (c.decision || c.assignee || c.mentions?.length || c.replies.some((r) => r.mentions?.length))));
  waiting.set(projectId, { at: now, list });
  list.catch(() => { if (waiting.get(projectId)?.list === list) waiting.delete(projectId); });
  return list;
}

/*
 * Three locks, always taken in this order: oneAccept, gitops.withRepoLock,
 * the write below. A write waits for nothing but the datastore, so it may
 * run inside either of the others and cannot deadlock with them.
 */
const accepting = new Map<string, Promise<void>>();
/** Runs `fn`, which accepts thread `id`, once no other accept of it runs. Read the
 *  thread inside: the one before may have resolved it. */
export function oneAccept<T>(id: string, fn: () => Promise<T>): Promise<T> {
  return queued(accepting, id, fn);
}

const writing = new Map<string, Promise<void>>();
/**
 * Every write of comments goes through here: `change` gets the stored list and
 * returns the one to store, or null to store nothing. It must not await, and
 * may throw to leave everything as it is. One write per project at a time, in
 * the order they were asked for: the datastore alone would keep them apart
 * too, but on Postgres each one waiting would hold a connection.
 *
 * The waiting cache is dropped again after the write: a read that started
 * meanwhile saw the old list.
 */
function update(projectId: string, change: (list: Comment[]) => Comment[] | null): Promise<void> {
  return queued(writing, projectId, async () => {
    waiting.delete(projectId);
    try {
      if (!(await db().updateComments(projectId, change))) throw Object.assign(new Error('project not found'), { statusCode: 404 });
    } finally { waiting.delete(projectId); }
  });
}

/** Change thread `id` with `change`, which may throw to leave it as it is; null when there is none. */
export async function updateThread(projectId: string, id: string, change: (c: Comment) => void): Promise<Comment | null> {
  let found: Comment | null = null;
  await update(projectId, (list) => {
    const c = list.find((x) => x.id === id);
    if (!c) return null;
    change(c);
    found = c;
    return list;
  });
  return found;
}

/** The thread to accept was deleted, resolved or lost its suggestion since it was read. */
export class NothingToAcceptError extends Error {
  constructor(readonly why: 'gone' | 'resolved' | 'no-suggestion') { super(`nothing to accept: ${why}`); }
}

/** Threads being applied; `settled` once somebody resolves or reopens one meanwhile. */
const applying = new Map<string, { settled: boolean }>();

/**
 * Applies thread `id`'s suggestion with the thread resolved first, so that a
 * save that fails leaves the text as it was and the next accept cannot apply
 * it twice. `apply` gets the thread as it was resolved, which an edit may have
 * changed since the caller read it, and calls `applied` once the text holds
 * the change; without that the thread is open again afterwards, unless
 * somebody resolved it meanwhile. Run it inside oneAccept.
 */
export async function resolvedByApplying<T>(projectId: string, id: string, apply: (applied: () => void, thread: Comment) => Promise<T>): Promise<T> {
  const during = { settled: false };
  let done = false;
  try {
    const thread = await updateThread(projectId, id, (c) => {
      if (c.resolved) throw new NothingToAcceptError('resolved');
      if (c.suggestion === undefined) throw new NothingToAcceptError('no-suggestion');
      c.resolved = true;
      applying.set(id, during); // in here: the write queued behind this one may be somebody's resolve
    });
    if (!thread) throw new NothingToAcceptError('gone');
    try { return await apply(() => { done = true; }, thread); }
    finally {
      if (!done) {
        await updateThread(projectId, id, (c) => { if (!during.settled) c.resolved = false; }).catch((err) => {
          console.error(`[aldine] comments: the suggestion of thread ${id} in project ${projectId} was not applied, and the thread could not be opened again: it shows as resolved although the text is unchanged. Reopen it by hand. (${(err as Error).message})`);
          throw err;
        });
      }
    }
  } finally { if (applying.get(id) === during) applying.delete(id); }
}

export async function listComments(projectId: string, branch: string): Promise<Comment[]> {
  return (await db().loadComments(projectId)).filter((c) => c.branch === branch).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    // stored before the route filled in a missing quote; every reader slices it
    .map((c) => (typeof c.anchor.quote === 'string' ? c : { ...c, anchor: { ...c.anchor, quote: '' } }));
}

/** What a branch shows: its own threads and every decision of the project (decisions.ts), each with the branch it is on. */
export async function threadsOn(projectId: string, branch: string): Promise<Comment[]> {
  return (await db().loadComments(projectId)).filter((c) => c.branch === branch || c.decision)
    .map((c) => (typeof c.anchor.quote === 'string' ? c : { ...c, anchor: { ...c.anchor, quote: '' } }));
}

/** The decisions on `from`, now on `to`. */
export async function moveDecisions(projectId: string, from: string, to: string, change: (d: NonNullable<Comment['decision']>) => void): Promise<Comment[]> {
  let moved: Comment[] = [];
  await update(projectId, (list) => {
    moved = list.filter((c) => c.decision && c.branch === from);
    for (const c of moved) { c.branch = to; change(c.decision!); }
    return moved.length ? list : null;
  });
  return moved;
}

/** `allow` sees the project's threads as the new one joins them, and may throw. */
export async function addComment(projectId: string, c: Omit<Comment, 'id' | 'createdAt' | 'resolved' | 'replies'>, allow?: (list: Comment[]) => void): Promise<Comment> {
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
  await update(projectId, (list) => {
    allow?.(list);
    if (list.length >= MAX_COMMENTS) throw new Error('comment limit reached for this project');
    return [...list, comment];
  });
  return comment;
}

export async function replyComment(projectId: string, id: string, author: string, body: string, authorId?: string, mentions?: string[], agentFor?: string, viaToken = false): Promise<Comment | null> {
  return updateThread(projectId, id, (c) => {
    if (c.replies.length >= 500) throw new Error('reply limit reached');
    c.replies.push({ author, ...(authorId ? { authorId } : {}), body: cap(body, MAX_COMMENT_TEXT)!, createdAt: new Date().toISOString(), ...(mentions?.length ? { mentions } : {}), ...(agentFor ? { agentFor } : {}), ...(viaToken ? { viaToken: true as const } : {}) });
  });
}

/** Give thread `id` to one account, or to nobody (null); `previous` is who had it. */
export async function assignComment(projectId: string, id: string, to: { id: string; name: string } | null, by?: string): Promise<{ comment: Comment; previous?: string } | null> {
  let previous: string | undefined;
  const comment = await updateThread(projectId, id, (c) => {
    previous = c.assignee?.id;
    if (to) c.assignee = { id: to.id, name: to.name, at: new Date().toISOString(), ...(by ? { by } : {}) };
    else delete c.assignee;
  });
  return comment && { comment, previous };
}

/** `allow` may throw to leave the thread as it is. */
export async function resolveComment(projectId: string, id: string, resolved: boolean, allow?: (c: Comment) => void): Promise<Comment | null> {
  let accept: { settled: boolean } | undefined;
  try {
    return await updateThread(projectId, id, (c) => {
      allow?.(c);
      c.resolved = resolved;
      accept = applying.get(id);
      if (accept) accept.settled = true;
    });
  } catch (err) {
    if (accept) accept.settled = false;
    throw err;
  }
}

/** A file or folder on `branch` moved from `from` to `to` (both normalised
 *  tree paths): its comments, or those of every file under the folder, move
 *  with it. `anchors` holds, by comment, its anchor in the new file, whose
 *  document has a history of its own. Returns how many moved. */
export async function movePath(projectId: string, branch: string, from: string, to: string, wasDir: boolean, anchors?: Map<string, Anchor | null>): Promise<number> {
  let moved = 0;
  await update(projectId, (list) => {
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
    return moved ? list : null;
  });
  return moved;
}

/** `allow` may throw to keep the thread. */
export async function deleteComment(projectId: string, id: string, allow?: (c: Comment) => void): Promise<void> {
  await update(projectId, (list) => {
    const c = list.find((x) => x.id === id);
    if (!c) return null;
    allow?.(c);
    return list.filter((x) => x.id !== id);
  });
}

/** The latest mention of account `me` in the thread that `me` has not answered since; null when there is none. */
export function openMention(c: Comment, me: string): { by: string; at: string } | null {
  const said = [{ author: c.author, authorId: c.authorId, mentions: c.mentions, createdAt: c.createdAt }, ...c.replies];
  const last = said.map((r) => r.authorId !== me && !!r.mentions?.includes(me)).lastIndexOf(true);
  if (last < 0 || said.slice(last + 1).some((r) => r.authorId === me)) return null;
  return { by: said[last].author, at: said[last].createdAt };
}

export async function getComment(projectId: string, id: string): Promise<Comment | null> {
  return (await db().loadComments(projectId)).find((c) => c.id === id) ?? null;
}

/** Rewrite a thread's body or suggestion (null drops it), or reply `replyIndex`'s body; null when either is missing. */
export async function editComment(projectId: string, id: string, change: { body?: string; suggestion?: string | null }, replyIndex?: number, mentionsNow?: (mentions: string[], before: string, after: string) => string[]): Promise<Comment | null> {
  let missing = false;
  const rewrite = (x: { body: string; mentions?: string[] }, text: string) => {
    const before = x.body;
    x.body = cap(text, MAX_COMMENT_TEXT)!;
    if (!x.mentions || !mentionsNow) return;
    x.mentions = mentionsNow(x.mentions, before, x.body);
    if (!x.mentions.length) delete x.mentions;
  };
  const c = await updateThread(projectId, id, (c) => {
    const at = new Date().toISOString();
    if (replyIndex !== undefined) {
      const r = c.replies[replyIndex];
      if (!r) { missing = true; return; }
      if (change.body !== undefined) { rewrite(r, change.body); r.editedAt = at; }
    } else {
      if (change.body !== undefined) rewrite(c, change.body);
      if (change.suggestion === null) delete c.suggestion;
      else if (change.suggestion !== undefined) c.suggestion = cap(change.suggestion, MAX_COMMENT_TEXT)!;
      c.editedAt = at;
    }
  });
  return missing ? null : c;
}
