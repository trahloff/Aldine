import { useEffect, useRef, useState } from 'react';
import type { Comment, DecisionAnswer, DecisionChoice } from '../api';
import { useAutoGrow } from '../util/autoGrow';
import { friendlyDate } from '../util/dates';
import { draftKey, draftOvertaken, draftSent, setDraft, useDecisionDrafts, type DecisionDraft } from '../util/decisionDrafts';

/** Characters the server takes in an own answer, and in a reason. */
const OWN_MAX = 500;

/** An answer whose row is still on its way after this long was cut off (a restart). */
const PENDING_MS = 60_000;

/** What became of the answer's row in DECISIONS.md; null when the project had no such file. `on` names the branch when it is not the one shown. */
export function recordNote(a: DecisionAnswer, now = Date.now(), on?: string): string | null {
  if (a.record === 'added') return `Added to DECISIONS.md${on ? ` on ${on}` : ''}.`;
  if (a.record === 'pending' && now - Date.parse(a.at) < PENDING_MS) return 'Being added to DECISIONS.md…';
  if (a.record) return 'Not added to DECISIONS.md, which could not be changed. Add it there by hand.';
  return null;
}

/**
 * A decision in the Comments panel: the question, what waits on it, and the
 * options to choose from, or the answer. Everything the asker wrote is drawn
 * as plain text; "Decided" comes from the stored answer alone.
 */
export default function DecisionBody({ c, projectId, me, elsewhere, canDecide, blocked, changing, onChanging, onDecide }: {
  c: Comment;
  projectId: string;
  /** The signed-in account; absent without accounts. */
  me?: string;
  /** The branch it was asked on, when that is not the one shown. */
  elsewhere?: string;
  canDecide: boolean;
  /** Said in place of the options' button to someone who cannot decide. */
  blocked: string;
  /** The decided card is open for another answer. */
  changing: boolean;
  onChanging(on: boolean): void;
  /** Settles once the answer is stored; on a rejection the card keeps the choice. */
  onDecide(c: Comment, choice: DecisionChoice): Promise<void>;
}) {
  const d = c.decision!;
  const key = draftKey(projectId, c.id, me);
  const draft = useDecisionDrafts()[key];
  const { pick = null, own = '', reason = '' } = draft ?? {};
  const [busy, setBusy] = useState(false);
  const ownRef = useRef<HTMLTextAreaElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  useAutoGrow(ownRef, pick === 'own' ? own : '');
  useAutoGrow(reasonRef, pick !== null ? reason : '');
  const write = (change: Partial<DecisionDraft>) => setDraft(key, { ...(draft ?? { pick: 'own', own: '', reason: '', begun: d.answer?.at ?? '' }), ...change });
  /** The own-answer box takes the focus when it was asked for, not when a draft brings it back. */
  const chose = useRef(false);
  const choose = (p: number | 'own') => { chose.current = true; write({ pick: p }); };
  const drop = () => { setDraft(key, null); onChanging(false); };
  const sent = draftSent(c, draft, me);
  useEffect(() => { if (sent && !busy) setDraft(key, null); }, [sent, busy, key]);
  /** What they wrote stays, with word of it. */
  const overtaken = canDecide && !busy && draftOvertaken(c, draft, me);
  const again = changing || (!!draft && !sent);
  const open = !d.answer || (canDecide && again);

  const choosing = canDecide && (d.answer ? again : !c.resolved);
  const ready = !busy && pick !== null && (pick !== 'own' || !!own.trim());
  const send = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      await onDecide(c, {
        ...(pick === 'own' ? { text: own.trim() } : { option: pick as number }),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
        ...(d.answer ? { replaces: d.answer.at } : {}),
      });
      drop();
    } catch { /* the caller said why; the choice stays */ } finally { setBusy(false); }
  };
  const name = `decision-${c.id}`;
  const optionText = (o: { label: string; consequence?: string }, i: number) => (
    <span className="decision__option-text">
      <span className="decision__label">{o.label}</span>
      {o.consequence && <span className="decision__consequence">{o.consequence}</span>}
      {d.recommended === i && <span className="decision__recommended" data-testid={`decision-recommended-${c.id}`}>Recommended</span>}
    </span>
  );
  const note = d.answer && recordNote(d.answer, undefined, elsewhere);
  return (
    <div className="decision" data-testid={`decision-${c.id}`} data-state={d.answer ? 'decided' : c.resolved ? 'closed' : 'open'}>
      <h3 className="decision__question" id={`${name}-q`}>{d.question}</h3>
      {d.answer && (
        <div className="decision__answer" data-testid={`decision-answer-${c.id}`}>
          <div className="decision__answer-text">{d.answer.text}</div>
          {d.answer.reason && <div className="decision__reason">{d.answer.reason}</div>}
          <div className="decision__by">Decided by {d.answer.by} · {friendlyDate(d.answer.at)}{d.earlier?.length ? `, instead of “${d.earlier[d.earlier.length - 1].text}”` : ''}</div>
          {note && <div className="decision__by" data-testid={`decision-record-${c.id}`}>{note}</div>}
        </div>
      )}
      {!d.answer && c.resolved && <div className="decision__by">Closed without a decision.</div>}
      {/* always there, so that a screen reader hears what comes into it */}
      <div role="status" className="decision__status">
        {overtaken && <p className="decision__overtaken" data-testid={`decision-overtaken-${c.id}`}>{d.answer
          ? `${d.answer.by} decided this while you were choosing. Your answer is not saved: it is still below, and Change decision puts it in place of theirs.`
          : <>This was closed while you were choosing. Your answer is not saved: reopen the decision to go on with it, or <button type="button" className="link-button" onClick={drop} data-testid={`decision-discard-${c.id}`}>discard it</button>.</>}</p>}
      </div>
      {open && (
        <>
          {d.why && <p className="decision__why">{d.why}</p>}
          {d.waiting && <p className="decision__waiting"><span className="decision__key">Waiting on this:</span> {d.waiting.join(', ')}</p>}
          {choosing ? (
            <div className="decision__form" role="radiogroup" aria-labelledby={`${name}-q`}>
              {d.options.map((o, i) => (
                <label key={i} className={`decision__option${pick === i ? ' decision__option--on' : ''}`}>
                  <input type="radio" name={name} checked={pick === i} disabled={busy} onChange={() => choose(i)} {...(i === 0 ? { 'data-refocus': true } : {})} data-testid={`decision-option-${c.id}-${i}`} />
                  {optionText(o, i)}
                </label>
              ))}
              <label className={`decision__option${pick === 'own' ? ' decision__option--on' : ''}`}>
                <input type="radio" name={name} checked={pick === 'own'} disabled={busy} onChange={() => choose('own')} data-testid={`decision-other-${c.id}`} />
                <span className="decision__option-text"><span className="decision__label">Something else</span></span>
              </label>
              {pick === 'own' && (
                <textarea ref={ownRef} className="input decision__field" rows={1} maxLength={OWN_MAX} autoFocus={chose.current} placeholder="Your decision" aria-label="Your decision" value={own} disabled={busy} onChange={(e) => write({ own: e.target.value })} data-testid={`decision-own-${c.id}`} />
              )}
              {pick !== null && (
                <textarea ref={reasonRef} className="input decision__field" rows={1} maxLength={OWN_MAX} placeholder="Reason (optional)" aria-label="Reason (optional)" value={reason} disabled={busy} onChange={(e) => write({ reason: e.target.value })}
                  onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void send(); }} data-testid={`decision-reason-${c.id}`} />
              )}
              {!d.answer && <p className="decision__by" id={`${name}-final`} data-testid={`decision-final-${c.id}`}>Not a vote: one person’s answer decides this for the project. It can be changed later.</p>}
              <div className="decision__send">
                <button type="button" className="btn btn--tinted btn--small" disabled={!ready} aria-busy={busy || undefined} aria-describedby={d.answer ? undefined : `${name}-final`} onClick={() => void send()} data-testid={`decide-${c.id}`}>{busy ? 'Saving…' : d.answer ? 'Change decision' : 'Decide'}</button>
                {(d.answer || draft) && <button type="button" className="btn btn--text btn--small" disabled={busy} onClick={drop} data-testid={`decision-cancel-${c.id}`}>{overtaken ? 'Discard' : 'Cancel'}</button>}
              </div>
            </div>
          ) : (
            <>
              <ul className="decision__list">
                {d.options.map((o, i) => <li key={i} className="decision__option">{optionText(o, i)}</li>)}
              </ul>
              {!c.resolved && <p className="decision__by" data-testid={`decision-blocked-${c.id}`}>{blocked}</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}
