import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { api, type ChangesAdded, type ChangesDeleted, type ChangesJob } from '../api';
import { startDownload } from './DownloadMenu';
import { dateTime } from '../util/dates';
import { versionsToCompare, type Version } from '../util/history';

interface Props {
  projectId: string;
  branch: string;
  /** The version to compare with: its full hash, and how History names it.
   *  Without one the person picks a tag or a named checkpoint. */
  since?: { hash: string; title: string; date: string };
  onClose(): void;
}

const POLL_MS = 1500;
/** How far back the picker looks for named checkpoints. */
const CHECKPOINTS_FROM = 250;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const PLACES_SHOWN = 8;
function Places({ lines }: { lines: string[] }) {
  const rest = lines.length - PLACES_SHOWN;
  return (
    <ul className="changes__places">
      {lines.slice(0, PLACES_SHOWN).map((l, n) => <li key={n}>{l}</li>)}
      {rest > 0 && <li>and {rest} more</li>}
    </ul>
  );
}

const NOT_CHECKED = {
  earlier: 'the earlier version does not typeset',
  current: 'the current version does not typeset',
  text: 'the text of the PDFs could not be read',
};

/** "Typeset changes since this version": the branch as it is now, with the changes since `since` marked by latexdiff. */
export default function ChangesPdfDialog({ projectId, branch, since: given, onClose }: Props) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    if (given) return;
    let live = true;
    Promise.all([api.gitTags(projectId, branch), api.log(projectId, branch, { limit: CHECKPOINTS_FROM })]).then(
      ([tags, log]) => {
        if (!live) return;
        const all = versionsToCompare(tags, log);
        setVersions(all);
        // a tag is most often the submitted version; a checkpoint may be anything, so none is preset
        setPicked(all[0]?.tag ? all[0].hash : '');
      },
      (err: any) => { if (live) { setVersions([]); setError(`Could not load the versions: ${err.message}`); } },
    );
    return () => { live = false; };
  }, [given, projectId, branch]);
  const chosen = versions?.find((v) => v.hash === picked);
  const since = given ?? (chosen && { ...chosen, date: dateTime(chosen.date) });
  const title = given ? 'Typeset changes since this version' : 'Typeset changes since a version';
  const [added, setAdded] = useState<ChangesAdded>('underline');
  const [deleted, setDeleted] = useState<ChangesDeleted>('struck');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ChangesJob | null>(null);
  const [progress, setProgress] = useState<{ step: string; seconds: number } | null>(null);
  // closing the dialog stops following the job; the server finishes it anyway
  const open = useRef(true);
  useEffect(() => () => { open.current = false; }, []);

  const typeset = async () => {
    if (!since) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      let job = await api.startChangesPdf(projectId, branch, since.hash, added, deleted);
      while (job.state === 'running' && open.current) {
        setProgress({ step: job.step, seconds: Math.round(job.elapsedMs / 1000) });
        await sleep(POLL_MS);
        job = await api.changesPdfStatus(projectId, job.job);
      }
      if (!open.current) return;
      if (job.state === 'done') setResult(job);
      else if (job.state === 'failed') setError(job.error ?? 'Typesetting the changes failed');
    } catch (err) {
      if (open.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (open.current) { setBusy(false); setProgress(null); }
    }
  };

  // The PDF is kept as long as the server remembers its job (half an hour): check before using it.
  const use = async (how: 'open' | 'download') => {
    if (!result?.url) return;
    try {
      await api.changesPdfStatus(projectId, result.job);
    } catch {
      if (!open.current) return;
      setResult(null);
      setError('This PDF is no longer kept on the server. Typeset it again.');
      return;
    }
    if (how === 'open') window.open(result.url, '_blank', 'noopener');
    else startDownload(result.url);
  };

  return (
    <Modal onClose={onClose} label={title} testId="changes-dialog">
      <h2>{title}</h2>
      {!given && versions && versions.length > 0 && (
        <label className="changes__version">
          <span>Changes since</span>
          <select className="input" value={picked} disabled={busy} onChange={(e) => { setPicked(e.target.value); setResult(null); setError(null); }} data-testid="changes-version">
            {!picked && <option value="">Choose a version</option>}
            {([['Tags', true], ['Checkpoints', false]] as const).map(([label, tag]) => {
              const of = versions.filter((v) => v.tag === tag);
              return of.length > 0 && <optgroup key={label} label={label}>{of.map((v) => <option key={`${v.title}:${v.hash}`} value={v.hash}>{v.title} ({dateTime(v.date)})</option>)}</optgroup>;
            })}
          </select>
        </label>
      )}
      {!given && !versions && <p className="modal__sub" role="status">Loading the versions…</p>}
      {!given && versions?.length === 0 && !error && (
        <p className="modal__sub" data-testid="changes-no-version">{branch} has no tag and no named checkpoint yet. Open the version you submitted in History and choose “Typeset changes since this version” there.</p>
      )}
      {(given || !!versions?.length) && <p className="modal__sub" data-testid="changes-since">
        {since
          ? <>A PDF of {branch} as it is now, with the changes after “{since.title}” ({since.date}) marked. That version’s own change counts as the starting point and is not marked. Journals often ask for one when you resubmit.</>
          : 'Choose the version you submitted. The PDF shows the document as it is now, with the changes after that version marked.'}
      </p>}
      <fieldset className="changes__choice" disabled={busy}>
        <legend>Added text</legend>
        <label><input type="radio" name="changes-added" checked={added === 'underline'} onChange={() => { setAdded('underline'); setResult(null); }} data-testid="changes-added-underline" /> Blue, with a wavy underline</label>
        <label><input type="radio" name="changes-added" checked={added === 'bold'} onChange={() => { setAdded('bold'); setResult(null); }} data-testid="changes-added-bold" /> Blue and bold</label>
      </fieldset>
      <fieldset className="changes__choice" disabled={busy}>
        <legend>Deleted text</legend>
        <label><input type="radio" name="changes-deleted" checked={deleted === 'struck'} onChange={() => { setDeleted('struck'); setResult(null); }} data-testid="changes-deleted-struck" /> Red and struck out</label>
        <label><input type="radio" name="changes-deleted" checked={deleted === 'hidden'} onChange={() => { setDeleted('hidden'); setResult(null); }} data-testid="changes-deleted-hidden" /> Left out</label>
      </fieldset>
      <p className="modal__sub">latexdiff compares the main document and the files it inputs or includes. The project and its history stay as they are.</p>
      {busy && (
        <p className="modal__sub" role="status" data-testid="changes-busy">
          {progress?.step || 'Starting'}{progress && progress.seconds > 0 ? ` (${progress.seconds} s)` : ''}.
        </p>
      )}
      {result && (
        <p className="modal__sub" role="status" data-testid="changes-result">
          {result.typesetError
            ? <>The PDF is ready, but TeX reported an error in the marked-up version ({result.typesetError}). Check the pages around the changes.</>
            : result.check?.state === 'unknown-words' ? 'The PDF is made, but it has words that neither version prints. Look at them before you open or send it.'
            : result.check?.state === 'not-made' ? 'The PDF is made, but Aldine could not check its words.'
            : 'The PDF is ready. Read it through before you send it.'}
        </p>
      )}
      {result?.check?.state === 'unknown-words' && (
        <div className="field__error" role="alert" data-testid="changes-unknown-words">
          These words are in this PDF, but not in the PDF of the earlier or the current version. They may come from a private note that was switched off:
          <Places lines={result.check.pages.map((p) => `Page ${p.page}: ${p.words.join(', ')}${p.more ? ` and ${p.more} more` : ''}`)} />
        </div>
      )}
      {result?.check?.state === 'not-made' && (
        <div className="field__error" role="alert" data-testid="changes-not-checked">
          Aldine compares this PDF with those of both versions to find text that should not be in it, such as a private note. That was not possible: {NOT_CHECKED[result.check.why]}. Read every page before you send it.
        </div>
      )}
      {!!result?.maybeNotes?.length && (
        <div className="field__error" role="alert" data-testid="changes-notes">
          The PDF may show text as deleted that the earlier version did not print, such as a private note. Check these places before you send it:
          <Places lines={result.maybeNotes.map((n) => `${n.file}, line ${n.line} in the earlier version`)} />
        </div>
      )}
      {!!result?.unmarked?.length && (
        <div className="modal__sub" role="status" data-testid="changes-unmarked">
          Aldine cannot tell what is printed at these places, so changes there are not marked. Mention them in your letter if they matter:
          <Places lines={result.unmarked.map((u) => `${u.command} in ${u.file}, line ${u.line}${u.version === 'earlier' ? ' in the earlier version' : ''}`)} />
        </div>
      )}
      {error && <p className="field__error" role="alert" data-testid="changes-error">{error}</p>}
      <div className="modal__row">
        <button type="button" className="btn" onClick={onClose} data-testid="changes-cancel">{result ? 'Close' : 'Cancel'}</button>
        {result ? (
          <>
            <button type="button" className="btn" onClick={() => void use('download')} data-testid="changes-download">Download PDF</button>
            <button type="button" className="btn btn--primary" onClick={() => void use('open')} data-testid="changes-open">Open PDF</button>
          </>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => void typeset()} disabled={busy || !since} data-testid="changes-typeset">{busy ? 'Typesetting…' : 'Typeset changes'}</button>
        )}
      </div>
    </Modal>
  );
}
