import crypto from 'node:crypto';
import { db } from './db/index.js';
import type { Applied, Comment } from './db/types.js';
import { below, firstOf, importPath, nameKey, queued } from './util.js';
import { listedName } from './store.js';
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
const cap = (s: string | undefined, n: number) => (s == null ? s : firstOf(s, n));

export const capped = (a: Anchor): Anchor => (a.quote.length > MAX_QUOTE ? { ...a, quote: firstOf(a.quote, MAX_QUOTE), quoteHash: hashText(a.quote) } : a);

/** A thread as everything outside this file gets it: `applied` holds the token that takes a suggestion back, which is for who accepted it. */
const shown = ({ applied: _, ...c }: Comment): Comment => c;
const load = async (projectId: string): Promise<Comment[]> => (await db().loadComments(projectId)).map(shown);

/**
 * What Home needs of each project's comments, which it would otherwise read
 * in full on each visit: `waiting`, the open threads that wait on someone (an
 * assignee, a mention or a decision), for /api/for-me, and `outline`, for the
 * project list. One read serves both. Per process: a write here drops the
 * project's entry at once; a write on another node shows within WAITING_TTL_MS.
 */
const WAITING_TTL_MS = Number(process.env.ALDINE_WAITING_TTL_MS || '') || 60_000;
/** Projects held; past it the one read longest ago goes. */
const HOME_CACHE_MAX = 5000;
interface ForHome { waiting: Comment[]; outline: Array<{ newest: number; thread: Comment }> }
const forHome = new Map<string, { at: number; read: Promise<ForHome> }>();

/** A thread without its texts: who wrote what kind of thing when, all that countComments and commentsSince (since.ts) decide by. */
const withoutTexts = (c: Comment): Comment => ({
  id: c.id, branch: c.branch, file: '', anchor: { from: 0, to: 0, quote: '' }, author: '', ...(c.authorId ? { authorId: c.authorId } : {}), body: '', resolved: c.resolved, createdAt: c.createdAt,
  replies: c.replies.map((r) => ({ author: '', ...(r.authorId ? { authorId: r.authorId } : {}), body: '', createdAt: r.createdAt, ...(r.viaToken ? { viaToken: true as const } : {}), ...(r.answer ? { answer: true as const } : {}) })),
  ...(c.decision ? { decision: { question: '', options: [], ...(c.decision.answer ? { answer: { text: '', by: '', ...(c.decision.answer.byId ? { byId: c.decision.answer.byId } : {}), at: c.decision.answer.at } } : {}) } } : {}),
});

/** When the last thing in a thread was said. */
const newestIn = (c: Comment): number => {
  let t = 0;
  for (const iso of [c.createdAt, ...c.replies.map((r) => r.createdAt), c.decision?.answer?.at]) { const n = Date.parse(iso ?? ''); if (n > t) t = n; }
  return t;
};

function readForHome(projectId: string, now: number): Promise<ForHome> {
  const hit = forHome.get(projectId);
  if (hit && now - hit.at < WAITING_TTL_MS) return hit.read;
  const read = load(projectId).then((all) => ({
    waiting: all.filter((c) => !c.resolved && (c.decision || c.assignee || c.mentions?.length || c.replies.some((r) => r.mentions?.length))),
    outline: all.map((c) => ({ newest: newestIn(c), thread: withoutTexts(c) })),
  }));
  forHome.delete(projectId);
  // in the order they were read: what is too old to be used goes
  for (const [id, e] of forHome) { if (now - e.at < WAITING_TTL_MS) break; forHome.delete(id); }
  if (forHome.size >= HOME_CACHE_MAX) forHome.delete(forHome.keys().next().value!);
  forHome.set(projectId, { at: now, read });
  read.catch(() => { if (forHome.get(projectId)?.read === read) forHome.delete(projectId); });
  return read;
}

export const waitingThreads = async (projectId: string, now = Date.now()): Promise<Comment[]> => (await readForHome(projectId, now)).waiting;
/** The threads of threadsOn in which something was said after `since`, without their texts and from the cache. */
export async function newerThreadsOn(projectId: string, branch: string, since: string, now = Date.now()): Promise<Comment[]> {
  const after = Date.parse(since);
  const on = shownOn(branch);
  return (await readForHome(projectId, now)).outline.filter((o) => o.newest > after && on(o.thread)).map((o) => o.thread);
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
    forHome.delete(projectId);
    try {
      if (!(await db().updateComments(projectId, change))) throw Object.assign(new Error('project not found'), { statusCode: 404 });
    } finally { forHome.delete(projectId); }
  });
}

/** Change thread `id` with `change`, which may throw to leave it as it is; null when there is none. */
export async function updateThread(projectId: string, id: string, change: (c: Comment) => void): Promise<Comment | null> {
  let found: Comment | null = null;
  await update(projectId, (list) => {
    const c = list.find((x) => x.id === id);
    if (!c) return null;
    change(c);
    found = shown(c);
    return list;
  });
  return found;
}

/** The thread to accept was deleted, resolved or lost or changed its suggestion since it was read, or is attached to other words than the suggestion was written for. */
export class NothingToAcceptError extends Error {
  constructor(readonly why: 'gone' | 'resolved' | 'no-suggestion' | 'undone' | 'other-words' | 'rewritten') { super(`nothing to accept: ${why}`); }
}

/** Threads being applied; `settled` once somebody resolves or reopens one meanwhile. */
const applying = new Map<string, { settled: boolean }>();

/**
 * Applies thread `id`'s suggestion with the thread resolved first, so that a
 * save that fails leaves the text as it was and the next accept cannot apply
 * it twice. `apply` gets the thread as it was resolved, which an edit may have
 * changed since the caller read it, and calls `applied` once the text holds
 * the change; without that the thread is open again afterwards, unless
 * somebody resolved it meanwhile. It may throw NothingToAcceptError too. Run it inside oneAccept.
 */
export async function resolvedByApplying<T>(projectId: string, id: string, apply: (applied: () => void, thread: Comment) => Promise<T>): Promise<T> {
  const during = { settled: false };
  let done = false;
  try {
    const thread = await updateThread(projectId, id, (c) => {
      if (c.resolved) throw new NothingToAcceptError('resolved');
      if (c.suggestion === undefined) throw new NothingToAcceptError('no-suggestion');
      if (c.tracked?.undone) throw new NothingToAcceptError('undone');
      if (c.tracked) c.tracked.undone = true;
      delete c.applied;
      c.resolved = true;
      applying.set(id, during); // in here: the write queued behind this one may be somebody's resolve
    });
    if (!thread) throw new NothingToAcceptError('gone');
    try { return await apply(() => { done = true; }, thread); }
    finally {
      if (!done) {
        await updateThread(projectId, id, (c) => { if (!during.settled) c.resolved = false; delete c.tracked?.undone; }).catch((err) => {
          console.error(`[aldine] comments: the suggestion of thread ${id} in project ${projectId} was not applied, and the thread could not be opened again: it shows as resolved although the text is unchanged. Reopen it by hand. (${(err as Error).message})`);
          throw err;
        });
      }
    }
  } finally { if (applying.get(id) === during) applying.delete(id); }
}

/** Keeps what takes the suggestion of thread `id` back; the token for it. */
export async function keepApplied(projectId: string, id: string, applied: Omit<Applied, 'token' | 'by'>, by?: string): Promise<string | null> {
  const token = crypto.randomBytes(16).toString('base64url');
  return (await updateThread(projectId, id, (c) => { c.applied = { token, ...(by ? { by } : {}), ...applied }; })) && token;
}

/** `over`: the suggestion was taken back, accepted again or attached to other words since. `not-yours`: someone else accepted it. */
export class NothingToTakeBackError extends Error {
  constructor(readonly why: 'over' | 'not-yours') { super(`nothing to take back: ${why}`); }
}

/**
 * Takes the accepted suggestion of thread `id` back with the thread opened
 * first, the way resolvedByApplying resolves it first. `restore` gets what was
 * applied and calls `restored` once the text holds what was there before, with
 * its anchor (null: the thread keeps its own); without that the thread stays as it was. Null when
 * there is no such thread. Run it inside oneAccept.
 */
export async function reopenedByTakingBack<T>(projectId: string, id: string, token: string, by: string | undefined, restore: (applied: Applied, thread: Comment, restored: (anchor: Anchor | null) => void) => Promise<T>): Promise<T | null> {
  let was = true;
  let applied!: Applied;
  let anchor: Anchor | null | undefined;
  const thread = await updateThread(projectId, id, (c) => {
    if (!c.applied || c.applied.token !== token) throw new NothingToTakeBackError('over');
    if (c.applied.by && c.applied.by !== by) throw new NothingToTakeBackError('not-yours');
    applied = c.applied;
    was = c.resolved;
    c.resolved = false;
  });
  if (!thread) return null;
  try { return await restore(applied, thread, (a) => { anchor = a; }); }
  finally {
    await updateThread(projectId, id, (c) => {
      if (anchor === undefined) { c.resolved = was; return; }
      delete c.applied;
      // It was applied, so it was on the words it was made on, and is again.
      delete c.madeOn;
      delete c.madeOnHash;
      delete c.tracked?.undone;
      if (anchor) c.anchor = capped(anchor);
    });
  }
}

/** Whether `text` is all of the text kept as `start` and, when it was longer than that, `hash`. */
export const isText = (text: string, start: string, hash?: string): boolean => (hash ? text.length > start.length && hashText(text) === hash : text === start);

/** Puts thread `id` on other words. `allow` sees it as it is stored then, and may throw. */
export async function attachComment(projectId: string, id: string, file: string, anchor: Anchor, allow: (c: Comment) => void): Promise<Comment | null> {
  return updateThread(projectId, id, (c) => {
    allow(c);
    const first = c.madeOn ?? c.anchor.quote ?? '', hash = c.madeOn === undefined ? c.anchor.quoteHash : c.madeOnHash;
    c.file = file;
    c.anchor = capped(anchor);
    delete c.applied; // it names a place in the text the thread was on
    delete c.madeOn;
    delete c.madeOnHash;
    // of an old comment without its text nothing is known; a tracked change without one emptied its file
    if ((first || c.tracked) && !isText(anchor.quote, first, hash)) { c.madeOn = first; if (hash) c.madeOnHash = hash; }
  });
}

/** As readers get it: with the quote an old one can lack, and its file as the disk spells it now. */
const forReader = (projectId: string) => {
  const folders: Parameters<typeof listedName>[3] = new Map();
  return (c: Comment): Comment => {
    const file = typeof c.file === 'string' ? listedName(projectId, c.branch, c.file, folders) : c.file;
    return typeof c.anchor.quote === 'string' && file === c.file ? c : { ...c, file, anchor: { ...c.anchor, quote: c.anchor.quote ?? '' } };
  };
};

export async function listComments(projectId: string, branch: string): Promise<Comment[]> {
  return (await load(projectId)).filter((c) => c.branch === branch).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(forReader(projectId));
}

const shownOn = (branch: string) => (c: Comment): boolean => c.branch === branch || !!c.decision;

/** What a branch shows: its own threads and every decision of the project (decisions.ts), each with the branch it is on. */
export async function threadsOn(projectId: string, branch: string): Promise<Comment[]> {
  return (await load(projectId)).filter(shownOn(branch))
    .map(forReader(projectId));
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
      const rest = wasDir ? below(file, from) : nameKey(file) === nameKey(from) ? '' : null;
      if (rest === null) continue;
      const anchor = anchors?.get(c.id);
      if (anchor) c.anchor = capped(anchor);
      c.file = to + rest;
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
  return (await load(projectId)).find((c) => c.id === id) ?? null;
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
      else if (change.suggestion !== undefined) {
        c.suggestion = cap(change.suggestion, MAX_COMMENT_TEXT)!;
        delete c.madeOnHash;
        delete c.madeOn; // written for the words it is on now
      }
      c.editedAt = at;
    }
  });
  return missing ? null : c;
}
