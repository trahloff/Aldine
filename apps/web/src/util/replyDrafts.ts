import { useSyncExternalStore } from 'react';
import { safeSession } from './safeStorage';

/**
 * Replies to threads that are begun and not sent: for this tab, by project,
 * thread and person, so that one outlives its box when the branch changes or
 * the thread is deleted, and a reload, and nobody else who signs in here is
 * shown it. Without storage they last as long as the page. Signing out clears
 * them all (api.logout).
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
  /** The reply was sent, and which part of `text` is new since cannot be told. */
  readonly sent?: boolean;
  /** What was on its way when the page went: it may have arrived (settleReply). */
  readonly sending?: string;
  /** How many replies the thread had then: an earlier one in the same words is not it. */
  readonly after?: number;
}
type Thread = Pick<ReplyDraft, 'projectId' | 'person' | 'id' | 'to' | 'branch' | 'everywhere'>;

const keyOf = (t: Pick<ReplyDraft, 'projectId' | 'person' | 'id'>): string => JSON.stringify([t.projectId, t.person, t.id]);
const KEY = 'aldine.replyDrafts';
/** Characters kept across a reload, the draft written in now first, then the newest: the tab's storage has other uses too. */
const KEPT_MAX = 200_000;
const valid = (v: unknown): v is ReplyDraft[] => Array.isArray(v) && v.every((d) => !!d && typeof d === 'object'
  && [d.projectId, d.person, d.id, d.to, d.branch, d.text].every((s) => typeof s === 'string') && (d.sending === undefined || typeof d.sending === 'string') && (d.after === undefined || typeof d.after === 'number'));
let read: Map<string, ReplyDraft> | null = null;
const all = (): Map<string, ReplyDraft> => {
  if (read) return read;
  read = new Map(safeSession.getJSON<ReplyDraft[]>(KEY, [], valid).map((d) => [keyOf(d), { ...d, everywhere: !!d.everywhere, busy: false }]));
  held = [...read.values()].filter(holds);
  return read;
};
function keep(now?: string): void {
  const out: Omit<ReplyDraft, 'busy'>[] = [];
  let room = KEPT_MAX;
  const written = now === undefined ? undefined : all().get(now);
  for (const { busy, ...d } of [...(written ? [written] : []), ...[...all().values()].filter((d) => d !== written).reverse()]) {
    if (!d.text.trim() || d.text.length > room) continue;
    room -= d.text.length;
    out.push(d);
  }
  // an older text left there would come back as if it were the last
  if (!out.length || !safeSession.setJSON(KEY, out.reverse())) safeSession.remove(KEY);
}
/** The drafts with text or on their way, new only when one comes, goes or is sent: typing redraws a box, not the panel. */
let held: readonly ReplyDraft[] = [];
const listeners = new Set<() => void>();
const holds = (d: ReplyDraft | undefined): boolean => !!d && (d.busy || !!d.text.trim());

function changed(): void {
  const now = [...all().values()].filter(holds);
  if (now.length !== held.length || now.some((d, i) => keyOf(d) !== keyOf(held[i]) || d.busy !== held[i].busy || d.sent !== held[i].sent)) held = now;
  for (const fn of listeners) fn();
}

export function setReplyDraft(thread: Thread, change: (now: Pick<ReplyDraft, 'text' | 'busy'>) => Partial<Pick<ReplyDraft, 'text' | 'busy' | 'sent' | 'sending' | 'after'>>): void {
  const key = keyOf(thread);
  const { projectId, person, id, to, branch, everywhere } = thread;
  const drafts = all(), was: Pick<ReplyDraft, 'text' | 'busy' | 'sending' | 'after'> = drafts.get(key) ?? { text: '', busy: false };
  const patch = change(was), busy = patch.busy ?? was.busy, text = patch.text ?? was.text;
  // stays through a reload until the thread's replies tell; an answer from the server ends it here
  const sending = 'sending' in patch ? patch.sending : busy ? (was.busy ? was.sending : text.trim()) : was.busy ? undefined : was.sending;
  if (text || busy) drafts.set(key, { projectId, person, id, to, branch, everywhere, text, busy, ...(patch.sent ? { sent: true } : {}), ...(sending ? { sending, after: patch.after ?? was.after ?? 0 } : {}) });
  else drafts.delete(key);
  keep(key);
  changed();
}
/** What is new in `now` after `sent` went out, or null when that cannot be told:
 *  `now` has to be `sent` with something typed before it or after it, and not
 *  a new text that begins or ends with the same letters. */
export function restAfter(sent: string, now: string): string | null {
  if (!now.trim() || now.trim() === sent) return '';
  const after = now.startsWith(sent) && !/^[\p{L}\p{M}\p{N}]/u.test(now.slice(sent.length));
  const before = now.endsWith(sent) && !/[\p{L}\p{M}\p{N}]$/u.test(now.slice(0, -sent.length));
  if (after === before) return null;
  return after ? now.slice(sent.length).trimStart() : now.slice(0, -sent.length).trimEnd();
}
/** Once the thread's replies are known: `bodies` has this person's, and '' for the others. A reply that was on its way as the page went and arrived is no draft any more. */
export function settleReply(d: ReplyDraft, bodies: readonly string[]): void {
  if (d.busy || d.sending === undefined) return;
  const { sending } = d;
  setReplyDraft(d, (now) => {
    if (!bodies.includes(sending, d.after ?? 0)) return {};
    const rest = restAfter(sending, now.text);
    return { text: rest ?? now.text, sent: rest === null, sending: undefined };
  });
}
export function clearReplyDrafts(): void { all().clear(); keep(); changed(); }

/** The draft as it is now, for a handler; what is drawn reads it with useReplyDraft. */
export const replyDraft = (thread: Pick<ReplyDraft, 'projectId' | 'person' | 'id'>): ReplyDraft | undefined => all().get(keyOf(thread));

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useReplyDraft = (thread: Pick<ReplyDraft, 'projectId' | 'person' | 'id'>): ReplyDraft | undefined =>
  useSyncExternalStore(subscribe, () => all().get(keyOf(thread)));
/** Every draft with text or on its way. Its `text` is as it was when it began: read it with useReplyDraft. */
export const useHeldReplies = (): readonly ReplyDraft[] => useSyncExternalStore(subscribe, () => { all(); return held; });
