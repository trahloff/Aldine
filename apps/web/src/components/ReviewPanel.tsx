import { useEffect, useRef, useState } from 'react';
import { api, ApiError, Comment, type DecisionChoice, type Person } from '../api';
import MentionTextarea, { MentionText, mentionsIn } from './MentionTextarea';
import { friendlyDate } from '../util/dates';
import LoadError from './LoadError';
import Panel from './Panel';
import { MenuButton, type MenuEntry } from './Menu';
import { IconComment, IconEllipsis, IconFilter, IconSend } from './Icons';
import { COMMENT_MAX, LengthNote } from './CommentComposer';
import { reviewOrder } from '../util/reviewOrder';
import { foldedReplies } from '../util/replyFold';
import { byBlocking, isFor, isOpenDecision, waitsOn } from '../util/decisions';
import { safeStorage } from '../util/safeStorage';
import { draftKey, draftOvertaken, useDecisionDrafts } from '../util/decisionDrafts';
import { replyDraft, restAfter, setReplyDraft, settleReply, useHeldReplies, useReplyDraft, type ReplyDraft } from '../util/replyDrafts';
import { trackedText } from '../util/tracked';
import DecisionBody from './DecisionBody';

interface Props {
  projectId: string;
  comments: Comment[];
  /** The branch shown: a decision asked on another one says so. */
  branch: string;
  /** The project's branches, as last loaded. */
  branches?: string[];
  /** The panel is on screen. */
  shown?: boolean;
  /** Whether `comments` is this branch's list: before it arrives, or when it
   *  failed, an empty list is not "no comments yet". */
  load?: 'loading' | 'ok' | 'error';
  onRetry?(): void;
  activeFile: string | null;
  onReveal(c: Comment): void;
  /** False when it was not saved; the caller said why. */
  onResolve(c: Comment, resolved: boolean): Promise<boolean>;
  onDelete(c: Comment): void;
  /** Settles once the reply is saved; on a rejection the box keeps the text. */
  onReply(c: Comment, body: string, mentions?: string[]): Promise<void>;
  onAccept(c: Comment): Promise<void>;
  /** Takes a tracked change back out of the text. */
  onUndo?(c: Comment): Promise<void>;
  /** Puts a thread that lost its text on the words selected in the open file. */
  onAttach?(c: Comment): void;
  /** A read-only showcase: threads can be read, not answered, resolved or deleted. */
  readOnly?: boolean;
  /** What the empty list says while `readOnly`. */
  readOnlyNote?: string;
  /** Whether this person may delete the thread (the server's rule: their own, or any as an editing member). */
  canDelete?(c: Comment): boolean;
  /** Whether suggestions can be applied here: not by someone who can only view. */
  canAccept?: boolean;
  /** The document's files in reading order (root first): the threads follow it. */
  fileOrder?: string[];
  /** The thread to mark: the caret is in its text, or it was asked for. A new
   *  `n` scrolls it into view again. */
  active?: { id: string; n: number } | null;
  /** The thread a link opened (an email, Home's For you). The link names the
   *  thread and not the reply it is about, so no reply of it is folded. */
  linked?: string | null;
  /** Who a thread can @mention or be assigned to; empty hides both (no accounts). */
  people?: Person[];
  /** The signed-in account, for "For me". */
  meId?: string;
  /** The id this person's replies carry: a guest has one too. */
  authorId?: string;
  onAssign?(c: Comment, to: string | null): void;
  /** Whether this person may take, close and reopen decisions (the server's rule: edit access, no guest). */
  canDecide?: boolean;
  /** Settles once the answer is stored; on a rejection the card keeps the choice. */
  onDecide?(c: Comment, choice: DecisionChoice): Promise<void>;
}

/** 'mine' while the panel lists only the threads for this person; unset for all. */
const viewKey = (projectId: string) => `aldine.commentsView.${projectId}`;

/** What a thread says while its text has no place in the file. */
export const LOST = {
  gone: 'The commented text was changed or deleted.',
  unclear: 'The commented text now fits more than one place in the file.',
};

/** What a thread says while words of its text are not the ones it was made on. */
const changedNote = (c: Comment) => (c.tracked ? 'The text was edited since, so this change can no longer be undone here. Edit it by hand, then press Keep.' : c.decision ? 'The text was changed since the question was asked.' : c.suggestion === undefined ? 'The text was changed since this comment was made.' : 'The text was changed since, so this suggestion can no longer be applied.');
const short = (s: string) => (s.length > 60 ? `${s.slice(0, 60)}…` : s);

/** What an older comment says while its place is only the likely one. */
const GUESS = 'From an older version of Aldine: the marked text may not be the one it was made on.';

interface ReplyProps {
  c: Comment;
  projectId: string;
  person: string;
  onReply(c: Comment, body: string, mentions?: string[]): Promise<void>;
  people: Person[];
}
const threadOf = ({ c, projectId, person }: Pick<ReplyProps, 'c' | 'projectId' | 'person'>) => ({ projectId, person, id: c.id, to: c.author, branch: c.branch, everywhere: !!c.decision });

/** Closing the thread has to wait: a reply is on its way, or too long to be sent. */
const cannotGo = (d: ReplyDraft | undefined): boolean => !!d && (d.busy || d.text.trim().length > COMMENT_MAX);

/** Sends what is in a thread's reply box. True once nothing in it is unsent:
 *  false when it was refused, cannot go, or more was typed meanwhile. */
async function sendReply({ c, projectId, person, onReply, people }: ReplyProps): Promise<boolean> {
  const thread = threadOf({ c, projectId, person });
  const now = replyDraft(thread);
  const body = now?.text.trim() ?? '';
  if (!now?.busy && !body) return true;
  if (now?.busy || body.length > COMMENT_MAX) return false;
  setReplyDraft(thread, () => ({ busy: true, after: c.replies.length }));
  try {
    await onReply(c, body, mentionsIn(body, people));
    // typed on while it was being sent: that is the next reply
    setReplyDraft(thread, (d) => { const rest = restAfter(body, d.text); return { busy: false, text: rest ?? d.text, sent: rest === null }; });
  } catch (err) {
    // the caller said why; the text stays for another try. No answer at all (a reload ends the request so): it may have arrived
    setReplyDraft(thread, () => ({ busy: false, ...(err instanceof ApiError && err.status === 0 ? { sending: body } : {}) }));
    return false;
  }
  return !replyDraft(thread)?.text.trim();
}

/** A reply to one thread: Enter or Reply sends it, Shift+Enter starts a new
 *  line. The text goes only once the server has it. */
function ReplyBox({ autoFocus, ...reply }: ReplyProps & { autoFocus?: boolean }) {
  const { c, people } = reply;
  const thread = threadOf(reply);
  const { text, busy, sent } = useReplyDraft(thread) ?? { text: '', busy: false, sent: false };
  const body = text.trim();
  const ready = !busy && !!body && body.length <= COMMENT_MAX;
  const send = () => sendReply(reply);
  return (
    <div className="review__reply-box">
      <div className="review__reply-row">
        <MentionTextarea
          className="input review__reply-input"
          placeholder={people.length ? 'Reply… @ mentions' : 'Reply…'}
          aria-label={`Reply to ${c.author}`}
          rows={1}
          value={text}
          people={people}
          autoFocus={autoFocus}
          data-testid={`reply-${c.id}`}
          onValue={(t) => setReplyDraft(thread, () => ({ text: t }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }}
        />
        <button className="btn btn--tinted btn--icon review__send" disabled={!ready} onClick={() => void send()} aria-label={busy ? 'Sending…' : 'Reply'} data-tip="Reply" aria-busy={busy || undefined} data-testid={`reply-send-${c.id}`}><IconSend /></button>
      </div>
      {sent && <p className="review__note" role="status" data-testid={`reply-sent-${c.id}`}>Your reply was sent. You changed it while it was on its way, so this may repeat some of it.</p>}
      <LengthNote length={body.length} testId={`reply-count-${c.id}`} />
    </div>
  );
}

/** Resolve (Keep, on a tracked change), or Reopen. With text in the reply box Resolve sends it first and
 *  says so; the thread stays open unless all of it went. */
function ResolveButton({ onResolve, onDone, ...reply }: ReplyProps & { onResolve(c: Comment, resolved: boolean): Promise<boolean>; onDone(resolved: boolean): void }) {
  const { c } = reply;
  const draft = useReplyDraft(threadOf(reply));
  const [going, setGoing] = useState<'reply' | 'plain' | null>(null);
  const body = draft?.text.trim() ?? '';
  const waits = !!going || (!c.resolved && cannotGo(draft));
  const press = async () => {
    if (waits) return;
    setGoing(!c.resolved && body ? 'reply' : 'plain');
    try {
      if (!c.resolved && !(await sendReply(reply))) return;
      if (await onResolve(c, !c.resolved)) onDone(!c.resolved);
    } finally { setGoing(null); }
  };
  const keep = !!c.tracked && !c.resolved;
  return (
    <button className={keep ? 'btn btn--small review__accept' : 'btn btn--text btn--small'} data-testid={`${keep ? 'keep' : 'resolve'}-${c.id}`} aria-disabled={waits || undefined} onClick={() => void press()}>
      {c.resolved ? 'Reopen' : going === 'reply' || (body && going !== 'plain') ? (keep ? 'Reply and keep' : 'Reply and resolve') : keep ? 'Keep' : 'Resolve'}
    </button>
  );
}

/** Accept (Undo, on a tracked change) closes the thread, so text in the reply box goes first here too. */
function AcceptButton({ onAccept, undo = false, ...reply }: ReplyProps & { onAccept(c: Comment): Promise<void>; undo?: boolean }) {
  const { c } = reply;
  const draft = useReplyDraft(threadOf(reply));
  const [going, setGoing] = useState<'reply' | 'plain' | null>(null);
  const body = draft?.text.trim() ?? '';
  const waits = !!going || cannotGo(draft);
  const press = async () => {
    if (waits) return;
    setGoing(body ? 'reply' : 'plain');
    try {
      if (await sendReply(reply)) await onAccept(c);
    } finally { setGoing(null); }
  };
  return (
    <button className="btn btn--small review__accept" data-testid={`${undo ? 'undo' : 'accept'}-${c.id}`} aria-disabled={waits || undefined} onClick={() => void press()}>
      {going === 'reply' || (body && going !== 'plain') ? (undo ? 'Reply and undo' : 'Reply and accept') : undo ? 'Undo' : 'Accept'}
    </button>
  );
}

/** An unsent reply whose box is gone with its thread. */
function LeftReply({ draft, why, onDiscard }: { draft: ReplyDraft; why: string; onDiscard(card: Element): void }) {
  const now = useReplyDraft(draft);
  const [copied, setCopied] = useState('');
  if (!now) return null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(now.text); setCopied('Copied'); } catch { setCopied('Could not copy: select the text instead'); }
  };
  return (
    <div className="review__item" role="group" tabIndex={-1} aria-label="Unsent reply" data-testid={`reply-left-${draft.id}`}>
      <div className="review__lost">{why}</div>
      <div className="review__body">{now.text}</div>
      <div className="review__actions">
        <button className="btn btn--text btn--small" onClick={() => void copy()} data-testid={`reply-left-copy-${draft.id}`}>{copied || 'Copy text'}</button>
        <button className="btn btn--text btn--small" onClick={(e) => { onDiscard(e.currentTarget.closest('.review__item')!); setReplyDraft(draft, () => ({ text: '' })); }} data-testid={`reply-left-discard-${draft.id}`}>Discard</button>
      </div>
    </div>
  );
}

/** `c` as its card shows it, without the replies folded away; null when the card is not on screen. */
export function partOnScreen(c: Comment): Comment | null {
  const card = document.querySelector<HTMLElement>(`[data-comment-card="${CSS.escape(c.id)}"]`);
  const list = card?.closest('.panel-list')?.getBoundingClientRect();
  const at = card?.getBoundingClientRect();
  if (!card || !list || !at?.height || at.bottom <= list.top || at.top >= list.bottom) return null;
  const folded = Number(card.querySelector<HTMLElement>('.review__fold')?.dataset.folded ?? 0);
  return folded ? { ...c, replies: c.replies.filter((r) => !r.answer).slice(folded) } : c;
}

/** What a tracked change took out, struck, and what it put in. */
function trackedView(c: Comment) {
  const text = c.madeOn ?? c.anchor.quote ?? '';
  const { out, put } = trackedText(c.tracked!.kind, text, c.suggestion ?? '');
  return <>{out && <del>{out}</del>}{out && put && ' '}{put && <ins>{put}{c.madeOn === undefined && c.anchor.to - c.anchor.from > text.length ? '…' : ''}</ins>}</>;
}

export default function ReviewPanel({ projectId, comments, branch, branches, shown = true, load = 'ok', onRetry, activeFile, onReveal, onResolve, onDelete, onReply, onAccept, onUndo, onAttach, readOnly = false, readOnlyNote = 'Comments are off on this read-only showcase.', canDelete = () => true, canAccept = !readOnly, fileOrder = [], active = null, linked = null, people = [], meId, authorId = meId, onAssign, canDecide = false, onDecide }: Props) {
  // For me is kept per project by this browser, as the file tree's view is.
  const [chosen, setChosen] = useState(() => safeStorage.get(viewKey(projectId)) === 'mine');
  const mine = chosen && !!meId;
  const setMine = (on: boolean) => {
    setChosen(on);
    if (on) safeStorage.set(viewKey(projectId), 'mine');
    else safeStorage.remove(viewKey(projectId));
  };
  const forMe = meId ? comments.filter((c) => !c.resolved && waitsOn(c, meId, canDecide)).length : 0;
  /** Decisions that were open while the panel is on screen: one that is taken
   *  or closed keeps its place, so nothing moves under the hand that did it.
   *  And those settled by someone else while this person had begun an answer,
   *  wherever they were: that is said at the top, not under Resolved. */
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  /** Seen settled since the panel came on screen: they stay where they are, too. */
  const settled = useRef(new Set<string>());
  useEffect(() => { setKept(new Set()); settled.current = new Set(); }, [shown, branch]);
  const drafts = useDecisionDrafts();
  const draftOf = (c: Comment) => drafts[draftKey(projectId, c.id, meId)];
  useEffect(() => {
    if (!shown) return;
    const now = comments.filter((c) => c.decision).filter((c) => {
      if (isOpenDecision(c) || (canDecide && !settled.current.has(c.id) && draftOvertaken(c, draftOf(c), meId))) return true;
      settled.current.add(c.id);
      return false;
    }).map((c) => c.id);
    setKept((k) => (now.every((x) => k.has(x)) ? k : new Set([...k, ...now])));
  }, [comments, shown, branch, canDecide, meId]); // eslint-disable-line react-hooks/exhaustive-deps
  const replies = useHeldReplies().filter((d) => d.projectId === projectId && d.person === (meId ?? ''));
  useEffect(() => {
    if (load !== 'ok') return;
    for (const d of replies) {
      const c = d.sending !== undefined && !d.busy && comments.find((x) => x.id === d.id);
      if (c) settleReply(d, c.replies.map((r) => ((r.authorId ?? '') === (authorId ?? '') ? r.body : '')));
    }
  }, [load, comments]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Threads whose reply box has text or is sending. One that is resolved
   *  meanwhile, here or by someone else, keeps its box and its place in the
   *  list: anywhere else the box would come up without the caret. */
  const held = new Set(replies.map((d) => d.id));
  /** Unsent replies whose thread is not in the list: it was deleted, or is on another branch. */
  const left = load === 'ok' ? replies.filter((d) => !d.busy && !comments.some((c) => c.id === d.id)) : [];
  /** The branches there are, asked for again while a reply is left on another: a co-author can delete it. */
  const [known, setKnown] = useState(branches);
  useEffect(() => setKnown(branches), [branches]);
  const away = left.filter((d) => !d.everywhere && d.branch !== branch).map((d) => d.id).join(' ');
  useEffect(() => {
    if (!away || !shown) return;
    let live = true;
    api.branches(projectId).then((b) => { if (live) setKnown(b.map((x) => x.name)); }, () => { /* as last known */ });
    return () => { live = false; };
  }, [away, shown, projectId, comments]);
  const whyLeft = (d: ReplyDraft) => {
    if (d.sent) return `Your reply to ${d.to} was sent. You changed it while it was on its way, so this may repeat some of it:`;
    if (d.everywhere || d.branch === branch) return `The thread by ${d.to} was deleted. Your reply was not sent:`;
    if (known && !known.includes(d.branch)) return `The branch ${d.branch} was deleted. Your reply to ${d.to} was not sent:`;
    return `Your reply to ${d.to} is not sent. Go back to ${d.branch} to finish it:`;
  };
  const inPlace = (c: Comment) => isOpenDecision(c) || kept.has(c.id) || (!!c.decision && held.has(c.id));
  /** The thread as it was while open, for one that keeps its place. */
  const asOpen = (c: Comment): Comment => (held.has(c.id) || (c.decision && kept.has(c.id))
    ? { ...c, resolved: false, ...(c.decision ? { decision: { ...c.decision, answer: undefined } } : {}) } : c);
  const ordered = reviewOrder(mine ? comments.filter((c) => c.id === linked || isFor(asOpen(c), meId!, canDecide)) : comments, fileOrder);
  const decisions = ordered.filter(inPlace).sort(byBlocking);
  const openDecisions = decisions.filter(isOpenDecision).length;
  const open = ordered.filter((c) => (!c.resolved || held.has(c.id)) && !inPlace(c));
  const resolved = ordered.filter((c) => c.resolved && !held.has(c.id) && !inPlace(c));
  const listRef = useRef<HTMLDivElement>(null);
  // asked for before the list with it was read: shown once it is there
  const activeListed = !!active && comments.some((c) => c.id === active.id);
  useEffect(() => {
    if (!active) return;
    listRef.current?.querySelector(`[data-comment-card="${CSS.escape(active.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active?.id, active?.n, activeListed, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link to a decision leads to its card: with the focus in the text, its passage selected, the next key would replace the passage.
  const linkedDecision = !!linked && comments.some((c) => c.id === linked && c.decision);
  useEffect(() => {
    if (linkedDecision) listRef.current?.querySelector<HTMLElement>(`[data-comment-card="${CSS.escape(linked!)}"]`)?.focus({ preventScroll: true });
  }, [linked, linkedDecision]);
  /** To the card after the one that goes, else to the list: focus must not drop to the page. */
  const focusPast = (card: Element) => {
    const cards = [...listRef.current?.querySelectorAll<HTMLElement>('.review__item') ?? []];
    const next = cards[cards.indexOf(card as HTMLElement) + 1];
    const to = next && (next.tabIndex === -1 && next.hasAttribute('tabindex') ? next : next.querySelector<HTMLElement>('button'));
    (to ?? listRef.current)?.focus({ preventScroll: true });
  };
  /** After a thread is resolved: to the open one now in its place, or before
   *  it, on the screen. False when none is left, or the person went elsewhere. */
  const focusNextOpen = (id: string, order: string[]): boolean => {
    const cardOf = (x: string) => listRef.current?.querySelector<HTMLElement>(`[data-comment-card="${CSS.escape(x)}"]`);
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.getAttribute('data-testid') !== `resolve-${id}`) return false;
    const at = order.indexOf(id);
    const next = [...order.slice(at + 1), ...order.slice(0, at).reverse()]
      .find((x) => comments.some((c) => c.id === x && !c.resolved) && cardOf(x));
    const card = next && cardOf(next);
    if (!card) return false;
    card.focus({ preventScroll: true });
    card.scrollIntoView({ block: 'nearest' });
    return true;
  };
  /** The cards from top to bottom before a thread was resolved. */
  const [resolvedFrom, setResolvedFrom] = useState<{ id: string; order: string[] } | null>(null);
  useEffect(() => {
    if (!resolvedFrom) return;
    setResolvedFrom(null);
    if (!focusNextOpen(resolvedFrom.id, resolvedFrom.order)) setRefocus({ id: resolvedFrom.id, moved: true });
  }, [resolvedFrom]); // eslint-disable-line react-hooks/exhaustive-deps
  const [said, setSaid] = useState('');
  /** The button pressed went with the options, or came back without them: focus goes on within the card. */
  const [refocus, setRefocus] = useState<{ id: string; /** The card went to another place in the list. */ moved?: true } | null>(null);
  useEffect(() => {
    if (!refocus) return;
    setRefocus(null);
    const el = listRef.current?.querySelector<HTMLElement>(`[data-comment-card="${CSS.escape(refocus.id)}"]`);
    const at = document.activeElement;
    if (!el || (at && at !== document.body && !el.contains(at))) return;
    (el.querySelector<HTMLElement>('[data-refocus]') ?? el).focus({ preventScroll: true });
    if (refocus.moved) el.scrollIntoView({ block: 'nearest' });
  }, [refocus]);

  // A thread's fold never grows while the project is open: a reply that arrives
  // must not take away the ones on screen, nor move a half-written answer.
  const folds = useRef(new Map<string, number>());
  const foldOf = (c: Comment) => {
    const n = Math.min(folds.current.get(c.id) ?? Infinity, foldedReplies(c.decision ? c.replies.filter((r) => !r.answer) : c.replies, meId));
    folds.current.set(c.id, n);
    return n;
  };
  /** Threads whose fold was opened or closed by hand. */
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});
  /** Decided cards open for another answer. */
  const [changing, setChanging] = useState<Record<string, boolean>>({});
  /** Decisions whose reply box is out: at rest it would look like the place to answer. */
  const [replying, setReplying] = useState<Record<string, boolean>>({});
  /** The one opened last: its box takes the focus as it comes, once. */
  const replyTo = useRef<string | null>(null);
  useEffect(() => { replyTo.current = null; }, [replying]);

  const canAssign = (c: Comment) => people.length > 0 && !readOnly && !c.resolved && !!onAssign;
  const assignItems = (c: Comment): MenuEntry[] => [
    { id: 'nobody', label: 'Nobody', role: 'radio', checked: !c.assignee, testId: `assign-${c.id}-nobody`, onSelect: () => onAssign?.(c, null) },
    ...(c.assignee && !people.some((p) => p.id === c.assignee!.id)
      ? [{ id: c.assignee.id, label: c.assignee.name, role: 'radio' as const, checked: true, onSelect: () => {} }]
      : []),
    ...people.map((p) => ({ id: p.id, label: p.id === meId ? `${p.name} (you)` : p.name, role: 'radio' as const, checked: c.assignee?.id === p.id, testId: `assign-${c.id}-${p.id}`, onSelect: () => onAssign?.(c, p.id) })),
  ];
  const assigneeName = (c: Comment) => (c.assignee ? (c.assignee.id === meId ? 'you' : c.assignee.name) : '');

  const card = (c: Comment) => {
    const d = c.decision;
    // closing or reopening a decision is for who may take it, and for who asked while it is open
    const mayClose = !d || canDecide || (!c.resolved && !!meId && c.authorId === meId);
    const mayDelete = canDelete(c) && (!d || canDecide || (!d.answer && c.authorId === meId));
    const replies = d ? c.replies.filter((r) => !r.answer) : c.replies;
    const reply: ReplyProps = { c, projectId, person: meId ?? '', onReply, people };
    // read as the menu opens: typing in the reply box does not draw the card again
    const more = (): MenuEntry[] => [
      ...(canAssign(c) ? [{ kind: 'submenu' as const, id: 'assign', label: 'Assign to', items: assignItems(c), testId: `assign-menu-${c.id}` }] : []),
      ...(d && !c.resolved && mayClose ? [{ id: 'close', label: held.has(c.id) ? 'Reply and close without deciding' : 'Close without deciding', testId: `resolve-${c.id}`, disabled: cannotGo(replyDraft(threadOf(reply))), onSelect: () => { void sendReply(reply).then((all) => { if (all) void onResolve(c, true); }); } }] : []),
      ...(canAssign(c) && mayDelete ? [{ kind: 'separator' as const }] : []),
      ...(mayDelete ? [{ id: 'delete', label: d ? 'Delete decision' : 'Delete thread', danger: true, testId: `delete-${c.id}`, onSelect: () => onDelete(c) }] : []),
    ];
    const fold = foldOf(c);
    const all = unfolded[c.id] ?? linked === c.id;
    const from = all ? 0 : fold;
    const resolve = <ResolveButton {...reply} onResolve={onResolve} onDone={(done) => { if (done) setResolvedFrom({ id: c.id, order: [...decisions, ...open].map((x) => x.id) }); else setRefocus({ id: c.id, moved: true }); }} />;
    return (
    <div key={c.id} className={`review__item${c.resolved && !d?.answer ? ' review__item--resolved' : ''}${active?.id === c.id ? ' review__item--active' : ''}`}
      tabIndex={-1} role="group" aria-label={d ? `Decision: ${d.question}` : `${c.tracked ? 'Tracked change' : c.suggestion !== undefined ? 'Suggestion' : 'Comment'} by ${c.author}`}
      data-testid={`comment-${c.id}`} data-comment-card={c.id} aria-current={active?.id === c.id || undefined}>
      {d?.project ? <span className="review__file review__anchor--project">About the whole project{c.branch !== branch ? ` · asked on ${c.branch}` : ''}</span> : <button className="review__anchor" onClick={() => onReveal(c)} title={c.branch !== branch ? `Open ${c.branch} at the text` : c.lost ? LOST[c.lost] : 'Jump to the commented text'}>
        <span className="review__file">{c.branch !== branch ? `${c.branch} · ` : ''}{c.file !== activeFile || c.branch !== branch ? c.file + ' · ' : ''}</span>
        <span className="review__quote">{c.tracked && !c.anchor.quote ? 'Empty file' : <>“{short(c.anchor.quote ?? '')}”</>}</span>
      </button>}
      {c.lost && !c.resolved && <div className="review__lost" data-testid={`lost-${c.id}`}>{LOST[c.lost]}</div>}
      {c.lost && !c.resolved && !d && !readOnly && onAttach && c.branch === branch && <button type="button" className="btn btn--small review__attach" data-testid={`attach-${c.id}`} onClick={() => onAttach(c)}>Attach to the selected words</button>}
      {c.changed && !c.resolved && <div className="review__lost" data-testid={`changed-${c.id}`}>{changedNote(c)}</div>}
      {c.madeOn !== undefined && <div className="review__lost" data-testid={`made-on-${c.id}`}>{c.madeOn ? <>First made on “{short(c.madeOn)}”.</> : 'First made on an empty file.'}{c.suggestion !== undefined && !c.resolved ? (c.tracked ? ' The change was made there and is not undone in these words.' : ' The suggestion was written for that text and is not applied to these words.') : ''}</div>}
      {c.guess && !c.resolved && <div className="review__lost" data-testid={`guess-${c.id}`}>{GUESS}</div>}
      {d ? (
        <DecisionBody
          c={c}
          projectId={projectId}
          me={meId}
          elsewhere={c.branch !== branch ? c.branch : undefined}
          canDecide={canDecide && !readOnly && !!onDecide}
          blocked="Someone with edit access decides this."
          changing={!!changing[c.id]}
          onChanging={(on) => { setChanging((x) => ({ ...x, [c.id]: on })); setRefocus({ id: c.id }); }}
          onDecide={async (x, choice) => {
            await onDecide!(x, choice);
            setSaid(`Decided: ${choice.text ?? x.decision!.options[choice.option!].label}.`);
          }}
        />
      ) : <div className="review__body"><MentionText text={c.body} mentions={c.mentions} people={people} /></div>}
      {c.tracked && (
        <div className="review__suggestion" data-testid={`tracked-${c.id}`}>
          <pre className="review__sugg-text">{trackedView(c)}</pre>
          {c.resolved ? <div className="review__sugg-label">{c.tracked.undone ? 'Undone' : 'Kept'}</div> : !readOnly && canAccept && (
            <div className="review__settle">
              {resolve}
              {!c.changed && c.madeOn === undefined && onUndo && <AcceptButton {...reply} undo onAccept={onUndo} />}
            </div>
          )}
        </div>
      )}
      {c.suggestion !== undefined && !c.tracked && (
        <div className="review__suggestion">
          <div className="review__sugg-label">Suggested change</div>
          <pre className="review__sugg-text">{c.suggestion || '(delete)'}</pre>
          {!c.resolved && !readOnly && canAccept && c.madeOn === undefined && <AcceptButton {...reply} onAccept={onAccept} />}
        </div>
      )}
      <div className="review__meta">
        <span>{d ? 'Asked by ' : ''}{c.author} · {friendlyDate(c.createdAt)}{c.editedAt ? ' · edited' : ''}</span>
        {canAssign(c) ? (
          <MenuButton
            className={`review__assignee-chip${c.assignee ? '' : ' review__assignee-chip--none'}`}
            label="Assign to"
            ariaLabel={c.assignee ? `Assigned to ${assigneeName(c)}` : 'Assign to someone'}
            tip={c.assignee ? 'Change who this waits on' : 'Assign to someone'}
            testId={`assign-${c.id}`}
            menuTestId={`assign-${c.id}-menu`}
            items={() => assignItems(c)}
          >
            {c.assignee ? <><span aria-hidden="true">→</span>{assigneeName(c)}</> : 'Assign'}
          </MenuButton>
        ) : c.assignee && <span className="review__assignee" data-testid={`assignee-${c.id}`}><span aria-hidden="true">→ </span><span className="visually-hidden">Assigned to </span>{assigneeName(c)}</span>}
      </div>
      {fold > 0 && (
        <button type="button" className="link-button review__fold" data-folded={all ? 0 : fold} aria-expanded={all} data-testid={`replies-fold-${c.id}`}
          onClick={() => setUnfolded((u) => ({ ...u, [c.id]: !all }))}>
          {all ? 'Hide' : 'Show'} {fold} earlier {fold === 1 ? 'reply' : 'replies'}
        </button>
      )}
      {replies.slice(from).map((r, i) => (
        <div key={from + i} className="review__reply">
          <span className="review__reply-author">{r.author}</span> <MentionText text={r.body} mentions={r.mentions} people={people} />{r.editedAt ? <span className="review__reply-edited"> (edited)</span> : null}
        </div>
      ))}
      {!readOnly && (held.has(c.id) || (!c.resolved && (!d || replying[c.id]))) && <ReplyBox {...reply} autoFocus={replyTo.current === c.id} />}
      {!readOnly && <div className="review__actions">
        {d ? (
          <>
            {d.answer && canDecide && !changing[c.id] && !draftOf(c) && <button className="btn btn--text btn--small" data-refocus data-testid={`decision-change-${c.id}`} onClick={() => { setChanging((x) => ({ ...x, [c.id]: true })); setRefocus({ id: c.id }); }}>Change decision</button>}
            {!d.answer && c.resolved && mayClose && <button className="btn btn--text btn--small" data-testid={`resolve-${c.id}`} onClick={() => void onResolve(c, false).then((done) => { if (done) setRefocus({ id: c.id, moved: true }); })}>Reopen</button>}
            {!c.resolved && !replying[c.id] && <button className="btn btn--text btn--small" data-testid={`decision-reply-${c.id}`} onClick={() => { replyTo.current = c.id; setReplying((x) => ({ ...x, [c.id]: true })); }}>Reply</button>}
            <span />
          </>
        ) : c.tracked && (!c.resolved || c.tracked.undone) ? <span /> : resolve}
        {more().length > 0 && (
          <MenuButton className="btn btn--ghost btn--small btn--icon" label="Thread actions" ariaLabel="More actions for this thread" tip="More" placement="bottom-end" testId={`thread-more-${c.id}`} menuTestId={`thread-more-${c.id}-menu`} items={more}>
            <IconEllipsis />
          </MenuButton>
        )}
      </div>}
    </div>
    );
  };

  const filtered = meId && people.length > 0 && comments.length > 0;
  return (
    <Panel
      title="Comments"
      bodyClassName="review__body-list"
      actions={filtered && (
        <MenuButton
          className={`btn btn--ghost btn--small btn--icon${mine ? ' review__filter--on' : ''}`}
          label="Which threads"
          ariaLabel={mine ? `Which threads: for me${forMe ? ` (${forMe})` : ''}` : 'Which threads: all'}
          tip={mine ? 'Showing threads for you' : 'Showing all threads'}
          placement="bottom-end"
          testId="review-filter"
          menuTestId="review-filter-menu"
          items={[
            { id: 'all', label: 'All threads', role: 'radio', checked: !mine, testId: 'review-filter-all', onSelect: () => setMine(false) },
            { id: 'mine', label: `For me${forMe ? ` (${forMe})` : ''}`, detail: 'Assigned to you, mentioning you or needing your decision', role: 'radio', checked: mine, testId: 'review-filter-mine', onSelect: () => setMine(true) },
          ]}
        >
          <IconFilter />
          {mine && <span className="visually-hidden">: for me</span>}
        </MenuButton>
      )}
    >
    <p className="visually-hidden" role="status" data-testid="review-announce">{said}</p>
    <p className="visually-hidden" role="status">{left.map(whyLeft).join(' ')}</p>
    <div className={`panel-list review${mine ? ' review--mine' : ''}`} data-testid="review-panel" ref={listRef} tabIndex={-1}>
      {mine && comments.length > 0 && <p className="review__note" data-testid="review-mine-note">Threads for you{forMe ? ` (${forMe} waiting)` : ''} · <button type="button" className="link-button" onClick={() => setMine(false)} data-testid="review-show-all">Show all</button></p>}
      {left.map((d) => <LeftReply key={d.id} draft={d} why={whyLeft(d)} onDiscard={focusPast} />)}
      {mine && ordered.length === 0 && comments.length > 0 && (
        <p className="review__note" data-testid="review-mine-empty">No thread is assigned to you, mentions you or needs your decision.</p>
      )}
      {load === 'error' && <LoadError text="Couldn’t load the comments." onRetry={() => onRetry?.()} testId="review-error" />}
      {load === 'loading' && comments.length === 0 && <p className="review__note" data-testid="review-loading">Loading the comments…</p>}
      {load === 'ok' && comments.length === 0 && (
        <p className="review__note" data-testid="review-empty">
          {readOnly
            ? readOnlyNote
            : <>Select words in the text or in the PDF, then choose <strong>Comment</strong> <IconComment />. Everyone in this project sees what you write.</>}
        </p>
      )}
      {decisions.length > 0 && (
        <section aria-labelledby="review-decisions" data-testid="review-decisions">
          <h3 className="review__divider review__divider--decisions" id="review-decisions">Decisions{openDecisions > 0 ? ` (${openDecisions})` : ''}</h3>
          {decisions.map(card)}
        </section>
      )}
      {decisions.length > 0 && open.length > 0 && <div className="review__divider">Comments ({open.length})</div>}
      {open.map(card)}
      {resolved.length > 0 && <div className="review__divider">Resolved ({resolved.length})</div>}
      {resolved.map(card)}
    </div>
    </Panel>
  );
}
