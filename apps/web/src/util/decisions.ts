import type { Comment } from '../api';

/** A decision nobody has taken or closed yet. */
export const isOpenDecision = (c: Comment): boolean => !!c.decision && !c.decision.answer && !c.resolved;

/** Most blocking first: the one more things wait on, then the older (the server's order on Home). */
export const byBlocking = (a: Comment, b: Comment): number =>
  (b.decision?.waiting?.length ?? 0) - (a.decision?.waiting?.length ?? 0) || a.createdAt.localeCompare(b.createdAt);

/** Does this thread wait on `me`: assigned to them, mentioning them, or a
 *  decision they may take, did not ask for themselves and nobody else who can take it was given? */
export const waitsOn = (c: Comment, me: string, canDecide: boolean): boolean =>
  c.assignee?.id === me || !!c.mentions?.includes(me) || c.replies.some((r) => r.mentions?.includes(me))
  || (canDecide && isOpenDecision(c) && (!c.assignee || !!c.assigneeCannotDecide) && c.authorId !== me);
