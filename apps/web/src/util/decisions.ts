import type { Comment } from '../api';

/** A decision nobody has taken or closed yet. */
export const isOpenDecision = (c: Comment): boolean => !!c.decision && !c.decision.answer && !c.resolved;

/** Most blocking first: the one more things wait on, then the older (the server's order on Home). */
export const byBlocking = (a: Comment, b: Comment): number =>
  (b.decision?.waiting?.length ?? 0) - (a.decision?.waiting?.length ?? 0) || a.createdAt.localeCompare(b.createdAt);

/** Did someone mention `me` in the thread and get no answer from them since? (The server's rule on Home, comments.openMention.) */
export function openMention(c: Comment, me: string): boolean {
  const said = [{ authorId: c.authorId, mentions: c.mentions }, ...c.replies];
  const last = said.map((r) => r.authorId !== me && !!r.mentions?.includes(me)).lastIndexOf(true);
  return last >= 0 && !said.slice(last + 1).some((r) => r.authorId === me);
}

/** Does this thread wait on `me`: assigned to them, mentioning them with no answer yet, or a
 *  decision they may take, did not ask for themselves and nobody else who can take it was given? */
export const waitsOn = (c: Comment, me: string, canDecide: boolean): boolean =>
  c.assignee?.id === me || openMention(c, me)
  || (canDecide && isOpenDecision(c) && (!c.assignee || !!c.assigneeCannotDecide) && c.authorId !== me);

/** What For me lists: the threads that wait on `me`, and those that mention them and are answered. */
export const isFor = (c: Comment, me: string, canDecide: boolean): boolean =>
  waitsOn(c, me, canDecide) || !!c.mentions?.includes(me) || c.replies.some((r) => r.mentions?.includes(me));
