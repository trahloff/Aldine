import { useSyncExternalStore } from 'react';

/**
 * Replies to threads that are begun and not sent: in this tab's memory, by
 * project, thread and person, so that one outlives its box when the branch
 * changes or the thread is deleted. Signing out clears them all (api.logout).
 */
export interface ReplyDraft {
  readonly projectId: string;
  readonly person: string;
  readonly id: string;
  /** Who began the thread, and the branch it is on. */
  readonly to: string;
  readonly branch: string;
  /** A decision: every branch lists it. */
  readonly everywhere: boolean;
  readonly text: string;
  /** Being sent: `text` starts with what goes. */
  readonly busy: boolean;
}
type Thread = Pick<ReplyDraft, 'projectId' | 'person' | 'id' | 'to' | 'branch' | 'everywhere'>;

const keyOf = (t: Pick<ReplyDraft, 'projectId' | 'person' | 'id'>): string => JSON.stringify([t.projectId, t.person, t.id]);
const drafts = new Map<string, ReplyDraft>();
/** The drafts with text or on their way, new only when one comes, goes or is sent: typing redraws a box, not the panel. */
let held: readonly ReplyDraft[] = [];
const listeners = new Set<() => void>();
const holds = (d: ReplyDraft | undefined): boolean => !!d && (d.busy || !!d.text.trim());

function changed(): void {
  const now = [...drafts.values()].filter(holds);
  if (now.length !== held.length || now.some((d, i) => keyOf(d) !== keyOf(held[i]) || d.busy !== held[i].busy)) held = now;
  for (const fn of listeners) fn();
}

export function setReplyDraft(thread: Thread, change: (now: Pick<ReplyDraft, 'text' | 'busy'>) => Partial<Pick<ReplyDraft, 'text' | 'busy'>>): void {
  const key = keyOf(thread);
  const { projectId, person, id, to, branch, everywhere } = thread;
  const was = drafts.get(key) ?? { text: '', busy: false };
  const next = { projectId, person, id, to, branch, everywhere, text: was.text, busy: was.busy, ...change(was) };
  if (next.text || next.busy) drafts.set(key, next); else drafts.delete(key);
  changed();
}
export function clearReplyDrafts(): void { drafts.clear(); changed(); }

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useReplyDraft = (thread: Pick<ReplyDraft, 'projectId' | 'person' | 'id'>): ReplyDraft | undefined =>
  useSyncExternalStore(subscribe, () => drafts.get(keyOf(thread)));
/** Every draft with text or on its way. Its `text` is as it was when it began: read it with useReplyDraft. */
export const useHeldReplies = (): readonly ReplyDraft[] => useSyncExternalStore(subscribe, () => held);
