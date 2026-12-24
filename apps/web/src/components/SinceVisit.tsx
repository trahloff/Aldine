import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { api, type SinceComment, type SinceFile, type SinceVisit } from '../api';
import { dateTime } from '../util/dates';
import { FILE_STATUS, fileWho, sinceCounts, sinceLine, sinceWhen, sinceWho, type ChangePlace } from '../util/sinceVisit';
import DiffView from './DiffView';
import { IconChevronRight } from './Icons';
import Modal from './Modal';

/** A key held down since the control before this one must not dismiss anything. */
const onePress = (e: KeyboardEvent) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault(); };

/** Over the workspace, in the page's flow: it covers nothing and takes no focus. */
export function SinceLine({ since, branch, onShow, onSeen }: { since: SinceVisit; branch: string; onShow(): void; onSeen(): void }) {
  return (
    <div className="since-line" role="status" data-testid="since-line">
      <span className="since-line__text">{sinceLine(since, branch)}</span>
      <span className="since-line__actions">
        <button className="btn btn--small" onClick={onShow} data-testid="since-show">Show changes</button>
        <button className="btn btn--small btn--ghost" onKeyDown={onePress} onClick={onSeen} data-testid="since-seen">Mark as seen</button>
      </span>
    </div>
  );
}

/** Files opened with the dialog; the others load when their row is pressed. */
const OPEN_FILES = 3;
const KINDS: Record<SinceComment['kind'], string> = { comment: 'commented', reply: 'replied', question: 'asked for a decision', decision: 'decided' };

function FileChange({ projectId, since, f, open: initial, onJump, onOpen }: { projectId: string; since: SinceVisit; f: SinceFile; open: boolean; onJump(at: ChangePlace): void; onOpen(): void }) {
  const [open, setOpen] = useState(initial);
  const [diff, setDiff] = useState<{ patch: string; large?: true; binary?: true; unnamed?: true } | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (!open || diff || failed) return;
    let live = true;
    api.sinceVisitFile(projectId, since.base, since.head, f).then((d) => { if (live) setDiff(d); }, (err) => { if (live) setFailed(err.message); });
    return () => { live = false; };
  }, [open, diff, failed, projectId, since.base, since.head, f]);
  const who = since.state === 'ok' ? fileWho(f) : '';
  const text = !!diff && !diff.large && !diff.binary && !diff.unnamed && /^@@ /m.test(diff.patch);
  return (
    <section className="since__file" data-testid="since-file" data-path={f.path}>
      <div className="since__head">
        <button className="since__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className={`history__chev${open ? ' history__chev--open' : ''}`} aria-hidden="true"><IconChevronRight size="s" /></span>
          <span className="since__name">
            <span className="since__path">{f.path}</span>
            <span className="since__meta">{[FILE_STATUS[f.status] && (f.from ? `Renamed from ${f.from}` : FILE_STATUS[f.status]), who, f.date && dateTime(f.date)].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
        {f.status !== 'deleted' && <button className="btn btn--small" onClick={onOpen} aria-label={`Open ${f.path}`} data-testid="since-open">Open</button>}
      </div>
      {open && (
        <div className="since__body">
          {f.mixed && <p className="since__note" data-testid="since-mixed">You changed this file too. Your edits are shown together with theirs.</p>}
          {failed ? <p className="since__note" role="alert">Could not load this change: {failed} <button className="btn btn--small" onClick={() => setFailed('')}>Try again</button></p>
            : !diff ? <p className="since__note">Loading…</p>
              : diff.large ? <p className="since__note">This file is too large to compare here.</p>
                : diff.unnamed ? <p className="since__note">This file’s name has characters Aldine cannot read, so its text is not compared here.</p>
                : diff.binary ? <p className="since__note">This is not a text file, so there are no lines to compare.</p>
                  : text ? <DiffView patch={diff.patch} plain onJump={f.status === 'deleted' ? undefined : onJump} />
                    : <p className="since__note">{f.from ? 'Only the name changed.' : 'The text is the same.'}</p>}
        </div>
      )}
    </section>
  );
}

export function SinceDialog({ projectId, branch, since, commentsFirst = false, manual, onClose, onSeen, onJump, onOpen, onComment, onHistory, onReviewAssistant, fallbackFocus }: {
  projectId: string;
  branch: string;
  since: SinceVisit;
  /** Opened for the comments (Home's line): they come before the files, which stay folded. */
  commentsFirst?: boolean;
  /** The project commits by hand. */
  manual: boolean;
  onClose(): void;
  onSeen(): void;
  onJump(file: string, at: ChangePlace): void;
  onOpen(file: string): void;
  onComment(c: SinceComment): void;
  onHistory(): void;
  onReviewAssistant?(): void;
  fallbackFocus(): HTMLElement | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const when = since.since ? sinceWhen(since.since) : '';
  const comments = since.commentCounts.comments + since.commentCounts.decisions;
  const who = sinceWho(since);
  const [copy] = useState(() => ({
    ok: `${sinceCounts(since)}${who ? ` by ${who}` : ''}${since.fileCount ? `, in ${since.fileCount.toLocaleString('en-US')} ${since.fileCount === 1 ? 'file' : 'files'}` : ''} on ${branch}.${since.fileCount ? ' Files only you changed are left out.' : ''}`,
    rewritten: `The history of ${branch} was replaced since you last looked. This is how the files differ from what you saw; who changed what is not known, and your own edits may be among it.`,
    gone: `The version of ${branch} you last saw is no longer in this project, so there is nothing to compare with. History lists what is there now.`,
  }));
  const commentList = comments > 0 && (
    <section data-testid="since-comments">
      <h3 className="since__title">Comments and decisions</h3>
      <ul className="since__comments">
        {since.comments.map((c, i) => (
          <li key={`${c.id}:${c.kind}:${c.at}:${i}`}>
            <button className="since__comment" onClick={() => onComment(c)} data-testid="since-comment">
              <span className="since__meta">{c.author} {KINDS[c.kind]} · {[c.branch !== branch && c.branch, c.file, dateTime(c.at)].filter(Boolean).join(' · ')}</span>
              <span className="since__quote">{c.text}</span>
            </button>
          </li>
        ))}
      </ul>
      {comments > since.comments.length && <p className="since__note">The newest {since.comments.length} of {comments}. The Comments panel has all of them.</p>}
    </section>
  );
  return (
    <Modal onClose={onClose} label={`Changed since ${when}`} size="l" testId="since-dialog" initialFocus={heading} fallbackFocus={fallbackFocus}>
      <h2 ref={heading} tabIndex={-1} className="since__heading">Changed since {when}</h2>
      <p className="modal__sub" data-testid="since-summary">{copy[since.state]}</p>
      {manual && <p className="modal__sub">This project commits by hand: edits nobody committed yet are not listed.</p>}
      {commentsFirst && commentList}
      {since.files.map((f, i) => (
        <FileChange key={f.path} projectId={projectId} since={since} f={f} open={!commentsFirst && i < OPEN_FILES && !f.generated} onJump={(at) => onJump(f.path, at)} onOpen={() => onOpen(f.path)} />
      ))}
      {since.fileCount > since.files.length && <p className="since__note">The first {since.files.length} of {since.fileCount.toLocaleString('en-US')} files. History has the rest.</p>}
      {!commentsFirst && commentList}
      <div className="modal__row since__actions">
        <button className="btn" onClick={onHistory} data-testid="since-history">Open History</button>
        {onReviewAssistant && since.assistants.length > 0 && <button className="btn" onClick={onReviewAssistant} data-testid="since-review-assistant">Review the assistant’s edits</button>}
        <button className="btn" onClick={onClose} data-testid="since-close">Close</button>
        <button className="btn btn--primary" onKeyDown={onePress} onClick={onSeen} data-testid="since-dialog-seen">Mark as seen</button>
      </div>
    </Modal>
  );
}
