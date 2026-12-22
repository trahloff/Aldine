import { useId, useState } from 'react';
import Modal from './Modal';
import type { DecisionDraft } from '../api';

interface Option { label: string; consequence: string }
const MAX_OPTIONS = 4;
const EMPTY: Option = { label: '', consequence: '' };

/** Asks the project's people for a decision, about the selected text or the
 *  whole project. Stays open with everything typed when it could not be saved. */
export default function DecisionComposer({ quote, onSubmit, onClose }: {
  /** The passage it is about; null for the project as a whole. */
  quote: string | null;
  onSubmit(decision: DecisionDraft): Promise<void>;
  onClose(): void;
}) {
  const [question, setQuestion] = useState('');
  const [why, setWhy] = useState('');
  const [options, setOptions] = useState<Option[]>([EMPTY, EMPTY]);
  const [recommended, setRecommended] = useState('');
  const [waiting, setWaiting] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();

  const filled = options.map((o, i) => ({ label: o.label.trim(), consequence: o.consequence.trim(), i })).filter((o) => o.label);
  const ready = !busy && !!question.trim() && filled.length >= 2;
  const edit = (i: number, change: Partial<Option>) => setOptions((os) => os.map((o, n) => (n === i ? { ...o, ...change } : o)));
  const submit = () => {
    if (!ready) return;
    const chosen = filled.findIndex((o) => String(o.i) === recommended);
    const waits = waiting.split('\n').map((w) => w.trim()).filter(Boolean);
    setBusy(true);
    onSubmit({
      question: question.trim(),
      ...(why.trim() ? { why: why.trim() } : {}),
      options: filled.map(({ label, consequence }) => ({ label, ...(consequence ? { consequence } : {}) })),
      ...(chosen >= 0 ? { recommended: chosen } : {}),
      ...(waits.length ? { waiting: waits } : {}),
    }).catch(() => setBusy(false));
  };

  return (
    <Modal onClose={onClose} label="Ask for a decision" testId="decision-composer">
      <h2>Ask for a decision</h2>
      <p className="modal__sub">{quote === null ? 'About the whole project. ' : ''}People with edit access see it under Decisions and on their Home, until one of them decides.</p>
      {quote !== null && <blockquote className="composer__quote" title={quote}>{quote}</blockquote>}
      <div className="decision-form">
        <label className="composer__label" htmlFor={`${id}-q`}>Question</label>
        <input id={`${id}-q`} className="input" maxLength={200} autoFocus placeholder="Which model do we report in Table 2?" value={question} onChange={(e) => setQuestion(e.target.value)} data-testid="decision-question" />
        <label className="composer__label" htmlFor={`${id}-w`}>Why it matters (optional)</label>
        <textarea id={`${id}-w`} className="input composer__body" maxLength={600} value={why} onChange={(e) => setWhy(e.target.value)} data-testid="decision-why" />
        {options.map((o, i) => (
          <fieldset key={i} className="decision-form__option">
            <legend className="composer__label">Option {i + 1}</legend>
            <input className="input" maxLength={80} placeholder="The choice, in a few words" aria-label={`Option ${i + 1}`} value={o.label} onChange={(e) => edit(i, { label: e.target.value })} data-testid={`decision-label-${i}`} />
            <input className="input" maxLength={300} placeholder="What follows from it (optional)" aria-label={`What follows from option ${i + 1} (optional)`} value={o.consequence} onChange={(e) => edit(i, { consequence: e.target.value })} data-testid={`decision-consequence-${i}`} />
          </fieldset>
        ))}
        {options.length < MAX_OPTIONS && <button type="button" className="btn btn--text btn--small composer__suggest" onClick={() => setOptions((os) => [...os, EMPTY])} data-testid="decision-add-option">Add an option</button>}
        <label className="composer__label" htmlFor={`${id}-r`}>Your recommendation (optional)</label>
        <select id={`${id}-r`} className="input" value={recommended} onChange={(e) => setRecommended(e.target.value)} data-testid="decision-recommend">
          <option value="">None</option>
          {filled.map((o) => <option key={o.i} value={o.i}>{o.label}</option>)}
        </select>
        <label className="composer__label" htmlFor={`${id}-b`}>What waits on it, one thing per line (optional)</label>
        <textarea id={`${id}-b`} className="input composer__body" value={waiting} onChange={(e) => setWaiting(e.target.value)} data-testid="decision-waiting" />
      </div>
      <div className="modal__row">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn--primary" onClick={submit} disabled={!ready} data-testid="decision-submit">{busy ? '…' : 'Ask'}</button>
      </div>
    </Modal>
  );
}
