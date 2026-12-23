import { useEffect, useRef, useState } from 'react';
import { Comment, type Person } from '../api';
import MentionTextarea, { MentionText, mentionsIn } from './MentionTextarea';
import { friendlyDate } from '../util/dates';
import LoadError from './LoadError';
import Panel from './Panel';
import { MenuButton, type MenuEntry } from './Menu';
import { IconEllipsis, IconFilter, IconSend } from './Icons';
import { COMMENT_MAX, LengthNote } from './CommentComposer';
import { reviewOrder } from '../util/reviewOrder';
import { foldedReplies } from '../util/replyFold';

interface Props {
  comments: Comment[];
  /** Whether `comments` is this branch's list: before it arrives, or when it
   *  failed, an empty list is not "no comments yet". */
  load?: 'loading' | 'ok' | 'error';
  onRetry?(): void;
  activeFile: string | null;
  onReveal(c: Comment): void;
  onResolve(c: Comment, resolved: boolean): void;
  onDelete(c: Comment): void;
  /** Settles once the reply is saved; on a rejection the box keeps the text. */
  onReply(c: Comment, body: string, mentions?: string[]): Promise<void>;
  onAccept(c: Comment): void;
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
  onAssign?(c: Comment, to: string | null): void;
}

/** What a thread says while its text has no place in the file. */
export const LOST = {
  gone: 'The commented text was changed or deleted.',
  unclear: 'The commented text now fits more than one place in the file.',
};

/** What an older comment says while its place is only the likely one. */
const GUESS = 'From an older version of Aldine: the marked text may not be the one it was made on.';

/** Does this thread wait on `me`: assigned to them, or mentioning them? */
export const waitsOn = (c: Comment, me: string) =>
  c.assignee?.id === me || !!c.mentions?.includes(me) || c.replies.some((r) => r.mentions?.includes(me));

/** A reply to one thread: Enter or Reply sends it, Shift+Enter starts a new
 *  line. The text goes only once the server has it. */
function ReplyBox({ c, onReply, people }: { c: Comment; onReply(c: Comment, body: string, mentions?: string[]): Promise<void>; people: Person[] }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const body = text.trim();
  const ready = !busy && !!body && body.length <= COMMENT_MAX;
  const send = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      await onReply(c, body, mentionsIn(body, people));
      setText('');
    } catch { /* the caller said why; the text stays for another try */ } finally {
      setBusy(false);
    }
  };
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
          data-testid={`reply-${c.id}`}
          onValue={setText}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }}
        />
        <button className="btn btn--tinted btn--icon review__send" disabled={!ready} onClick={() => void send()} aria-label={busy ? 'Sending…' : 'Reply'} data-tip="Reply" aria-busy={busy || undefined} data-testid={`reply-send-${c.id}`}><IconSend /></button>
      </div>
      <LengthNote length={body.length} testId={`reply-count-${c.id}`} />
    </div>
  );
}

export default function ReviewPanel({ comments, load = 'ok', onRetry, activeFile, onReveal, onResolve, onDelete, onReply, onAccept, readOnly = false, readOnlyNote = 'Comments are off on this read-only showcase.', canDelete = () => true, canAccept = !readOnly, fileOrder = [], active = null, linked = null, people = [], meId, onAssign }: Props) {
  const [mine, setMine] = useState(false);
  const forMe = meId ? comments.filter((c) => !c.resolved && waitsOn(c, meId)).length : 0;
  const ordered = reviewOrder(mine && meId ? comments.filter((c) => waitsOn(c, meId)) : comments, fileOrder);
  const open = ordered.filter((c) => !c.resolved);
  const resolved = ordered.filter((c) => c.resolved);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    listRef.current?.querySelector(`[data-comment-card="${CSS.escape(active.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active?.id, active?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // A thread's fold never grows while the project is open: a reply that arrives
  // must not take away the ones on screen, nor move a half-written answer.
  const folds = useRef(new Map<string, number>());
  const foldOf = (c: Comment) => {
    const n = Math.min(folds.current.get(c.id) ?? Infinity, foldedReplies(c.replies, meId));
    folds.current.set(c.id, n);
    return n;
  };
  /** Threads whose fold was opened or closed by hand. */
  const [unfolded, setUnfolded] = useState<Record<string, boolean>>({});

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
    const more: MenuEntry[] = [
      ...(canAssign(c) ? [{ kind: 'submenu' as const, id: 'assign', label: 'Assign to', items: assignItems(c), testId: `assign-menu-${c.id}` }] : []),
      ...(canAssign(c) && canDelete(c) ? [{ kind: 'separator' as const }] : []),
      ...(canDelete(c) ? [{ id: 'delete', label: 'Delete thread', danger: true, testId: `delete-${c.id}`, onSelect: () => onDelete(c) }] : []),
    ];
    const fold = foldOf(c);
    const all = unfolded[c.id] ?? linked === c.id;
    const from = all ? 0 : fold;
    return (
    <div key={c.id} className={`review__item${c.resolved ? ' review__item--resolved' : ''}${active?.id === c.id ? ' review__item--active' : ''}`}
      data-testid={`comment-${c.id}`} data-comment-card={c.id} aria-current={active?.id === c.id || undefined}>
      <button className="review__anchor" onClick={() => onReveal(c)} title={c.lost ? LOST[c.lost] : 'Jump to the commented text'}>
        <span className="review__file">{c.file !== activeFile ? c.file + ' · ' : ''}</span>
        <span className="review__quote">“{(c.anchor.quote ?? '').slice(0, 60)}{(c.anchor.quote ?? '').length > 60 ? '…' : ''}”</span>
      </button>
      {c.lost && !c.resolved && <div className="review__lost" data-testid={`lost-${c.id}`}>{LOST[c.lost]}</div>}
      {c.guess && !c.resolved && <div className="review__lost" data-testid={`guess-${c.id}`}>{GUESS}</div>}
      <div className="review__body"><MentionText text={c.body} mentions={c.mentions} people={people} /></div>
      {c.suggestion !== undefined && (
        <div className="review__suggestion">
          <div className="review__sugg-label">Suggested change</div>
          <pre className="review__sugg-text">{c.suggestion || '(delete)'}</pre>
          {!c.resolved && !readOnly && canAccept && <button className="btn btn--small review__accept" data-testid={`accept-${c.id}`} onClick={() => onAccept(c)}>Accept</button>}
        </div>
      )}
      <div className="review__meta">
        <span>{c.author} · {friendlyDate(c.createdAt)}{c.editedAt ? ' · edited' : ''}</span>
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
        <button type="button" className="link-button review__fold" aria-expanded={all} data-testid={`replies-fold-${c.id}`}
          onClick={() => setUnfolded((u) => ({ ...u, [c.id]: !all }))}>
          {all ? 'Hide' : 'Show'} {fold} earlier {fold === 1 ? 'reply' : 'replies'}
        </button>
      )}
      {c.replies.slice(from).map((r, i) => (
        <div key={from + i} className="review__reply">
          <span className="review__reply-author">{r.author}</span> <MentionText text={r.body} mentions={r.mentions} people={people} />{r.editedAt ? <span className="review__reply-edited"> (edited)</span> : null}
        </div>
      ))}
      {!readOnly && !c.resolved && <ReplyBox c={c} onReply={onReply} people={people} />}
      {!readOnly && <div className="review__actions">
        <button className="btn btn--text btn--small" data-testid={`resolve-${c.id}`} onClick={() => onResolve(c, !c.resolved)}>
          {c.resolved ? 'Reopen' : 'Resolve'}
        </button>
        {more.length > 0 && (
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
            { id: 'mine', label: `For me${forMe ? ` (${forMe})` : ''}`, detail: 'Assigned to you or mentioning you', role: 'radio', checked: mine, testId: 'review-filter-mine', onSelect: () => setMine(true) },
          ]}
        >
          <IconFilter />
          {mine && <span className="visually-hidden">: for me</span>}
        </MenuButton>
      )}
    >
    <div className={`panel-list review${mine ? ' review--mine' : ''}`} data-testid="review-panel" ref={listRef}>
      {mine && <p className="review__note" data-testid="review-mine-note">Threads for you{forMe ? ` (${forMe} open)` : ''} · <button type="button" className="link-button" onClick={() => setMine(false)} data-testid="review-show-all">Show all</button></p>}
      {mine && ordered.length === 0 && comments.length > 0 && (
        <p className="review__note" data-testid="review-mine-empty">No thread is assigned to you or mentions you.</p>
      )}
      {load === 'error' && <LoadError text="Couldn’t load the comments." onRetry={() => onRetry?.()} testId="review-error" />}
      {load === 'loading' && comments.length === 0 && <p className="review__note" data-testid="review-loading">Loading the comments…</p>}
      {load === 'ok' && comments.length === 0 && (
        <p className="review__note" data-testid="review-empty">
          {readOnly
            ? readOnlyNote
            : <>Select text in the editor and click <strong>Comment</strong> to start a thread.</>}
        </p>
      )}
      {open.map(card)}
      {resolved.length > 0 && <div className="review__divider">Resolved ({resolved.length})</div>}
      {resolved.map(card)}
    </div>
    </Panel>
  );
}
