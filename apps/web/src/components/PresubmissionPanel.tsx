import { useCallback, useEffect, useState } from 'react';
import Modal from './Modal';
import { api, type PresubmissionItem, type PresubmissionView } from '../api';

const SECTIONS: Array<{ id: PresubmissionItem['section']; title: string; empty: string }> = [
  { id: 'hidden', title: 'Hidden text', empty: 'No hidden text, instructions to a model or assistant wording found in the .tex and .bib files.' },
  { id: 'references', title: 'References', empty: 'No flagged references in the last reference check.' },
  { id: 'memory', title: 'Project memory and results', empty: 'No warnings on FINDINGS.md, DECISIONS.md or the results.' },
];

const KIND_LABEL: Record<string, string> = {
  'white-text': 'White text', 'tiny-text': 'Tiny text', 'light-tiny': 'Faint text', 'scaled-text': 'Scaled away', 'transparent-text': 'Transparent',
  'hidden-annotation': 'Hidden annotation', metadata: 'Metadata', invisible: 'Invisible', instruction: 'Instruction', boilerplate: 'Assistant wording',
  warning: 'Warning', 'missing key': 'Missing', duplicate: 'Duplicate', 'parse error': 'Parse error',
};

/** What the panel itself says it does not do, beside the server's list. */
const NO_MODEL = 'It runs no model and no AI-text detection: every flag comes from a fixed pattern, an index lookup or the project\'s history.';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = (iso: string) => iso.slice(0, 10);

/**
 * "Check before submission" (docs/PRESUBMISSION.md): the flagged items of
 * the hidden-text scan, the last reference check and the memory and results
 * warnings, each with its evidence, and the latest sign-off. Opening it
 * starts no reference lookup; it never blocks anything.
 */
export default function PresubmissionPanel({ project, branch, readOnly, onClose, onJump, onRunReferenceCheck }: {
  project: string;
  branch: string;
  readOnly: boolean;
  onClose: () => void;
  onJump: (file: string, line: number) => void;
  /** The Cite panel's "Check references", consent line and all; absent when that plugin is off. */
  onRunReferenceCheck?: () => void;
}) {
  const [view, setView] = useState<PresubmissionView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState<{ id: string; reason: string } | null>(null);
  const [venue, setVenue] = useState('');
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await api.presubmission(project, branch));
      setError('');
    } catch (err: any) {
      setError(`Could not run the checks: ${err.message}`);
    }
  }, [project, branch]);
  useEffect(() => { void load(); }, [load]);

  /** Runs an action; the mark and sign-off routes answer with the new view, the reference mark does not. */
  const act = async (key: string, fn: () => Promise<PresubmissionView | unknown>) => {
    setBusy(key);
    try {
      const next = await fn();
      if (next && typeof next === 'object' && 'items' in next) { setView(next as PresubmissionView); setError(''); } else await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };
  const mark = (item: PresubmissionItem) => act(item.id, () => (item.refKey
    ? api.referenceVerify(project, branch, item.refKey)
    : api.presubmissionMark(project, branch, item.id, 'checked')));
  const dismiss = (id: string, reason: string) => act(id, async () => { const v = await api.presubmissionMark(project, branch, id, 'dismissed', reason); setDismissing(null); return v; });
  const reopen = (id: string) => act(id, () => api.presubmissionMark(project, branch, id, 'reopen'));
  const signOff = () => act('signoff', async () => { const v = await api.presubmissionSignOff(project, branch, venue.trim()); setVenue(''); return v; });

  const open = view?.items.filter((i) => !i.mark) ?? [];
  const done = view?.items.filter((i) => i.mark) ?? [];

  const row = (i: PresubmissionItem) => (
    <li key={i.id} className="presub__item" data-testid="presub-item" data-section={i.section} data-kind={i.kind}>
      <div className="presub__head">
        <span className="errors__badge errors__badge--warning">{KIND_LABEL[i.kind] ?? i.kind}</span>
        <button className="presub__where" onClick={() => onJump(i.file, i.line)} title={`Go to ${i.file}, line ${i.line}`} data-testid="presub-jump">{i.file}:{i.line}</button>
      </div>
      <p className="presub__msg" data-testid="presub-message">{i.message}</p>
      {i.snippet && <code className="presub__snippet" data-testid="presub-snippet">{i.snippet}</code>}
      {i.markIgnored && <p className="presub__note" data-testid="presub-mark-ignored">{i.markIgnored}</p>}
      {!readOnly && (dismissing?.id === i.id ? (
        <form className="presub__actions" onSubmit={(e) => { e.preventDefault(); if (dismissing.reason.trim()) void dismiss(i.id, dismissing.reason); }}>
          <input
            className="input presub__reason"
            autoFocus
            value={dismissing.reason}
            maxLength={300}
            onChange={(e) => setDismissing({ id: i.id, reason: e.target.value })}
            placeholder="Why it is fine, e.g. quoted on purpose in the threat model"
            aria-label="Reason for dismissing"
            data-testid="presub-dismiss-reason"
          />
          <button type="submit" className="btn btn--small btn--primary" disabled={!dismissing.reason.trim() || busy === i.id} data-testid="presub-dismiss-confirm">Dismiss</button>
          <button type="button" className="btn btn--small" onClick={() => setDismissing(null)}>Cancel</button>
        </form>
      ) : (
        <div className="presub__actions">
          <button className="btn btn--small" onClick={() => void mark(i)} disabled={busy === i.id} data-testid="presub-check">Checked by hand</button>
          <button className="btn btn--small" onClick={() => setDismissing({ id: i.id, reason: '' })} disabled={busy === i.id} data-testid="presub-dismiss">Dismiss…</button>
        </div>
      ))}
    </li>
  );

  const refs = view?.references;
  const refStatus = refs && (
    <div className="presub__status" data-testid="presub-refcheck">
      {refs.running ? <p>The reference check is running; check again when it is done.</p>
        : refs.ran ? (
          <p>
            Last reference check {day(refs.ran.at)} by {refs.ran.by}: {plural(refs.ran.checked, 'entry', 'entries')} checked, {refs.ran.ok} found as written,
            {' '}{refs.ran.cannotCheck} without index coverage{refs.ran.verified ? `, ${refs.ran.verified} verified by hand` : ''}.
            {refs.ran.message ? ` ${refs.ran.message}` : ''}{refs.ran.changedSince ? ' Some entries changed since: run it again.' : ''}
          </p>
        ) : <p>The reference check has not run on this branch{refs.enabled && !refs.off ? `: it sends ${plural(refs.pending, 'title and DOI', 'titles and DOIs')} to outside indexes, and asks before the first time` : ''}.</p>}
      {!readOnly && onRunReferenceCheck && !refs.running && (
        <button className="btn btn--small" onClick={() => { onClose(); onRunReferenceCheck(); }} data-testid="presub-run-refcheck">
          {refs.ran ? 'Run the reference check again' : 'Run the reference check'}
        </button>
      )}
    </div>
  );

  return (
    <Modal onClose={onClose} label="Check before submission" width={720} testId="presub">
      <h2>Check before submission</h2>
      <p className="modal__sub">
        Only what needs a look, each with its evidence. Nothing here blocks or changes your files: fix what is wrong,
        mark what you checked by hand, and dismiss the rest with a reason. Marks and dismissals are committed to submission.checked under your account.
        It reads the source, so text hidden in ways only the typeset PDF shows can pass it.
      </p>

      <div className="presub__signoff" data-testid="presub-signoff">
        {view?.signOff.latest
          ? (
            <>
              <p data-testid="presub-signoff-latest">Signed off for submission to <strong>{view.signOff.latest.venue}</strong> by {view.signOff.latest.by} on {day(view.signOff.latest.at)} (DECISIONS.md, line {view.signOff.latest.line}, commit {view.signOff.latest.hash.slice(0, 7)}).</p>
              {view.signOff.latest.since && view.signOff.latest.since.commits > 0 && (
                <p className="presub__note" data-testid="presub-signoff-since">
                  Since then: {plural(view.signOff.latest.since.commits, 'commit')}, {plural(view.signOff.latest.since.files, 'file')} changed.
                </p>
              )}
            </>
          )
          : <p data-testid="presub-signoff-latest">No sign-off yet. Only “Sign off for submission” below records one that counts: a row in DECISIONS.md, committed under your account.</p>}
        {view?.signOff.removed.map((s) => (
          <p key={s.hash} className="presub__note" data-testid="presub-signoff-removed">A newer sign-off for {s.venue} by {s.by} on {day(s.at)} (commit {s.hash.slice(0, 7)}) is no longer in DECISIONS.md as written.</p>
        ))}
        {view?.signOff.ignored.map((s) => (
          <p key={s.line} className="presub__note" data-testid="presub-signoff-ignored">Not counted: “Checked for submission to {s.venue}” (DECISIONS.md, line {s.line}). {s.reason}</p>
        ))}
      </div>

      {error && <p className="presub__error" role="alert" data-testid="presub-error">{error}</p>}
      {!view && !error && <p className="modal__sub">Checking…</p>}

      {view && SECTIONS.map((s) => {
        const items = open.filter((i) => i.section === s.id);
        return (
          <section key={s.id} className="presub__section" data-testid={`presub-section-${s.id}`}>
            <h3>{s.title}{items.length ? ` (${items.length})` : ''}</h3>
            {s.id === 'references' && refStatus}
            {s.id === 'hidden' && items.some((i) => i.projectChanged) && (
              <p className="presub__note" data-testid="presub-check-again">
                Check again: {plural(items.filter((i) => i.projectChanged).length, 'item was', 'items were')} marked before the project last changed. A hidden-text mark counts only while every project file is as it was.
              </p>
            )}
            {s.id === 'hidden' && (view.hidden.skipped.length > 0 || view.hidden.truncated) && (
              <p className="presub__note">
                {view.hidden.truncated ? 'More was flagged than is listed here. ' : ''}
                {view.hidden.skipped.length ? `Not scanned: ${view.hidden.skipped.slice(0, 5).map((f) => `${f.file} (${f.reason})`).join(', ')}${view.hidden.skipped.length > 5 ? ` and ${view.hidden.skipped.length - 5} more` : ''}.` : ''}
              </p>
            )}
            {items.length ? <ul className="presub__list">{items.map(row)}</ul> : (s.id !== 'references' || refs?.ran) && <p className="presub__empty">{s.empty}</p>}
          </section>
        );
      })}

      {done.length > 0 && (
        <section className="presub__section" data-testid="presub-done">
          <button className="presub__toggle" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} data-testid="presub-done-toggle">
            Checked by hand or dismissed ({done.length})
          </button>
          {showDone && (
            <ul className="presub__list">
              {done.map((i) => (
                <li key={i.id} className="presub__item presub__item--done" data-testid="presub-done-item">
                  <div className="presub__head">
                    <span className="errors__badge">{i.mark!.action === 'checked' ? 'Checked' : 'Dismissed'}</span>
                    <button className="presub__where" onClick={() => onJump(i.file, i.line)} data-testid="presub-jump">{i.file}:{i.line}</button>
                  </div>
                  <p className="presub__msg">{i.message}</p>
                  <p className="presub__note" data-testid="presub-done-by">
                    {i.mark!.action === 'checked' ? 'Checked by hand' : 'Dismissed'} by {i.mark!.person} on {i.mark!.date}{i.mark!.reason ? `: ${i.mark!.reason}` : ''}
                  </p>
                  {!readOnly && <div className="presub__actions"><button className="btn btn--small" onClick={() => void reopen(i.id)} disabled={busy === i.id} data-testid="presub-reopen">Reopen</button></div>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="presub__section" data-testid="presub-not-checked">
        <h3>What this does not check</h3>
        <ul className="presub__plain">
          {(view?.notChecked ?? []).map((t) => <li key={t}>{t}</li>)}
          <li>{NO_MODEL}</li>
        </ul>
      </section>

      {!readOnly && view && (
        <form className="presub__signoff-form" onSubmit={(e) => { e.preventDefault(); if (venue.trim()) void signOff(); }}>
          <input
            className="input"
            value={venue}
            maxLength={120}
            onChange={(e) => setVenue(e.target.value)}
            placeholder="Venue, e.g. NeurIPS 2026"
            aria-label="Venue to sign off for"
            data-testid="presub-signoff-venue"
          />
          <button type="submit" className="btn" disabled={!venue.trim() || busy === 'signoff'} data-testid="presub-signoff-button" title="Adds “Checked for submission to …” to DECISIONS.md and commits it under your name">
            Sign off for submission
          </button>
        </form>
      )}

      <div className="modal__row">
        <button className="btn" onClick={() => void load()} data-testid="presub-refresh">Check again</button>
        <button className="btn btn--primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}
