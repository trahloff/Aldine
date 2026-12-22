import type { CommentReply } from '../api';

/** A thread of up to this many replies never folds. */
const WHOLE = 8;
/** The newest replies a folded thread always shows. */
const NEWEST_SHOWN = 4;
const OLD_MS = 14 * 24 * 60 * 60 * 1000;

/** How many of a thread's first replies fold away: all of them old, up to the first that mentions `me`. */
export function foldedReplies(replies: readonly CommentReply[], me: string | undefined, now = Date.now()): number {
  if (replies.length <= WHOLE) return 0;
  const older = replies.slice(0, -NEWEST_SHOWN);
  const stop = older.findIndex((r) => !(now - Date.parse(r.createdAt) > OLD_MS) || (!!me && !!r.mentions?.includes(me)));
  return stop < 0 ? older.length : stop;
}
