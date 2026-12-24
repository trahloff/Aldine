import { useId, useRef, useState } from 'react';
import { useAutoGrow } from '../util/autoGrow';
import Modal from './Modal';
import { isMac } from '../platform';
import type { Person } from '../api';
import MentionTextarea, { mentionsIn } from './MentionTextarea';

/** Characters the server keeps in a comment, a reply or a suggestion. */
export const COMMENT_MAX = 20000;

/** Past nine tenths of the limit: the count, and over it, why posting waits. */
export function LengthNote({ length, testId }: { length: number; testId: string }) {
  if (length <= COMMENT_MAX * 0.9) return null;
  const over = length > COMMENT_MAX;
  return (
    <p className={`composer__count${over ? ' composer__count--over' : ''}`} data-testid={testId} role={over ? 'alert' : undefined}>
      {length.toLocaleString('en-US')} of {COMMENT_MAX.toLocaleString('en-US')} characters{over ? ': shorten it to post it' : ''}
    </p>
  );
}

/** What a person wrote in the composer. */
export interface CommentDraft { body: string; suggestion?: string }

/** Inline composer for a new review comment (replaces the old window.prompt flow).
 *  `onSubmit` settles once the comment is saved; when it rejects, the
 *  composer stays open with the text, for another try. */
export default function CommentComposer({ quote, draft, onSubmit, onClose, onCancel = onClose, onAskDecision, people = [], mails = false }: {
  quote: string;
  /** Starts from what was written for a selection that changed before it was sent. */
  draft?: CommentDraft;
  onSubmit(body: string, suggestion?: string, mentions?: string[]): Promise<void>;
  onClose(): void;
  /** The Cancel button, where it does more than close. */
  onCancel?(): void;
  /** Asks for a decision on the passage instead; left out for someone who may not. */
  onAskDecision?(): void;
  /** Who @ offers: the project's people (none without accounts). */
  people?: Person[];
  /** A mention also goes out by email. */
  mails?: boolean;
}) {
  const [body, setBody] = useState(draft?.body ?? '');
  const [suggesting, setSuggesting] = useState(draft?.suggestion !== undefined);
  const [suggestion, setSuggestion] = useState(draft?.suggestion ?? '');
  const [busy, setBusy] = useState(false);

  // The box starts from the selected text; left as it is, nothing is
  // suggested, and emptied it suggests deleting the selection.
  const suggested = suggesting && suggestion !== quote ? suggestion : undefined;
  const tooLong = body.trim().length > COMMENT_MAX || (suggested?.length ?? 0) > COMMENT_MAX;
  const ready = !busy && !tooLong && (!!body.trim() || suggested !== undefined);
  const submit = () => {
    if (!ready) return;
    setBusy(true);
    onSubmit(body.trim(), suggested, mentionsIn(body, people)).catch(() => setBusy(false));
  };

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const suggestionRef = useRef<HTMLTextAreaElement>(null);
  const suggestionId = useId();
  useAutoGrow(bodyRef, body);
  useAutoGrow(suggestionRef, suggesting ? suggestion : '');

  return (
    <Modal onClose={onClose} label="Add a comment" testId="comment-composer">
      <div>
        <h2>Add a comment</h2>
        {/* struck through once a replacement for it is written: the quote is what goes */}
        <blockquote className={`composer__quote${suggested !== undefined ? ' composer__quote--replaced' : ''}`} title={quote} data-testid="comment-quote">{quote}{suggested !== undefined && <span className="visually-hidden"> (to be replaced)</span>}</blockquote>
        <MentionTextarea
          ref={bodyRef}
          className="input composer__body"
          placeholder={people.length ? 'Your comment… Type @ to mention someone' : 'Your comment…'}
          aria-label="Your comment"
          value={body}
          people={people}
          data-testid="comment-body"
          autoFocus
          onValue={setBody}
          onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit(); if (e.key === 'Escape') onClose(); }}
        />
        <LengthNote length={body.trim().length} testId="comment-count" />
        {people.length > 0 && <p className="composer__count" data-testid="comment-reach">Everyone in this project can see it. {mails ? 'Someone you @mention may also get an email.' : 'Someone you @mention also finds it on their Home.'}</p>}

        {suggesting ? (
          <div className="composer__suggestion">
            <label className="composer__label" htmlFor={suggestionId}>Replace with</label>
            <textarea
              ref={suggestionRef}
              id={suggestionId}
              className="input composer__body composer__replacement"
              placeholder="Leave empty to suggest deleting the selected text"
              value={suggestion}
              data-testid="comment-suggestion"
              autoFocus
              onChange={(e) => setSuggestion(e.target.value)}
              onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') submit(); }}
            />
            <LengthNote length={suggestion.length} testId="comment-suggestion-count" />
          </div>
        ) : (
          <button className="btn btn--text btn--small composer__suggest" onClick={() => { setSuggestion(quote); setSuggesting(true); }} data-testid="comment-suggest-toggle">
            Suggest a replacement
          </button>
        )}

        {onAskDecision && !body.trim() && !suggesting && (
          <button className="btn btn--text btn--small composer__suggest" onClick={onAskDecision} data-testid="comment-ask-decision">
            Ask for a decision instead
          </button>
        )}

        <div className="modal__row">
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn btn--primary" onClick={submit} disabled={!ready} data-testid="comment-submit">
            {busy ? '…' : suggested === '' ? 'Suggest deleting' : 'Comment'} <span className="composer__hint">{isMac ? '⌘⏎' : 'Ctrl+Enter'}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
}
