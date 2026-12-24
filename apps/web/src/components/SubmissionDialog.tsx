import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { api, type SubmissionExport } from '../api';
import { startDownload } from './DownloadMenu';

interface Props {
  projectId: string;
  branch: string;
  onClose(): void;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const POLL_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** "Download for submission": what the export takes out, then a cleaned ZIP once a typeset of it succeeded. */
export default function SubmissionDialog({ projectId, branch, onClose }: Props) {
  const [shrink, setShrink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmissionExport | null>(null);
  const [progress, setProgress] = useState<{ step: string; seconds: number } | null>(null);
  // closing the dialog stops following the export; the server finishes it anyway
  const open = useRef(true);
  useEffect(() => () => { open.current = false; }, []);

  const prepare = async () => {
    setBusy(true);
    setError(null);
    try {
      let job = await api.startSubmission(projectId, branch, shrink);
      while (job.state === 'running' && open.current) {
        setProgress({ step: job.step, seconds: Math.round(job.elapsedMs / 1000) });
        await sleep(POLL_MS);
        job = await api.submissionStatus(projectId, job.job);
      }
      if (job.state === 'done') setResult(job as SubmissionExport);
      else if (job.state === 'failed') setError(job.error ?? 'The export failed');
    } catch (err) {
      if (open.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (open.current) { setBusy(false); setProgress(null); }
    }
  };

  // The ZIP is kept as long as the server remembers its export (half an hour): check before saving it.
  const download = async () => {
    if (!result) return;
    try {
      await api.submissionStatus(projectId, result.job);
      startDownload(result.url);
    } catch {
      if (!open.current) return;
      setResult(null);
      setError('This ZIP is no longer kept on the server. Prepare it again.');
    }
  };

  const removed = result ? [
    result.comments ? plural(result.comments, 'comment') : null,
    result.blocks ? plural(result.blocks, 'switched-off block') : null,
    result.notes ? plural(result.notes, 'note') : null,
    result.imagesStripped ? `metadata of ${plural(result.imagesStripped, 'picture')}` : null,
  ].filter(Boolean) : [];
  const pagesDiffer = result && result.pagesBefore !== null && result.pagesAfter !== null && result.pagesBefore !== result.pagesAfter;

  return (
    <Modal onClose={onClose} label="Download for submission" testId="submission-dialog">
      <h2>Download for submission</h2>
      {!result && (
        <>
          <p className="modal__sub">A ZIP of {branch} for a journal or arXiv. Aldine typesets a copy to see which files the PDF reads, and the ZIP holds only those, plus the bibliography (.bbl) it generated.</p>
          <ul className="submission__list" data-testid="submission-removes">
            <li>Comments, <code>\iffalse</code> blocks and comment environments</li>
            <li>Notes such as <code>\todo</code> and <code>\missingfigure</code></li>
            <li>Anything after <code>\end{'{document}'}</code></li>
            <li>Camera and editor metadata in pictures (location, author, software)</li>
          </ul>
          <p className="modal__sub">The project and its history stay as they are. The cleaned copy is typeset again before you get it.</p>
          <label className="submission__check">
            <input type="checkbox" checked={shrink} onChange={(e) => setShrink(e.target.checked)} disabled={busy} data-testid="submission-shrink" />
            Make large PNG pictures smaller (at most 2000 pixels on the longer side, same size on the page)
          </label>
        </>
      )}
      {result && (
        <div data-testid="submission-result">
          <p className="modal__sub" data-testid="submission-summary">
            {plural(result.files.length, 'file')} in the ZIP{result.omitted.length ? `, ${plural(result.omitted.length, 'file')} left out because the PDF does not use ${result.omitted.length === 1 ? 'it' : 'them'}` : ''}.
            {removed.length ? ` Removed: ${removed.join(', ')}.` : ' Nothing needed removing.'}
            {result.imagesShrunk ? ` ${plural(result.imagesShrunk, 'picture')} made smaller.` : ''}
            {result.bbl ? ` Added ${result.bbl}.` : ''}
          </p>
          <p className={pagesDiffer ? 'field__error' : 'modal__sub'} data-testid="submission-pages">
            {result.pagesBefore === null || result.pagesAfter === null
              ? 'The cleaned copy typesets without errors.'
              : pagesDiffer
                ? `The cleaned copy has ${result.pagesAfter} pages, the project ${result.pagesBefore}. Compare the two PDFs before you submit.`
                : `The cleaned copy typesets to the same ${plural(result.pagesAfter, 'page')} as the project.`}
          </p>
          {!!result.notesLeft?.length && (
            <div className="field__error" role="alert" data-testid="submission-notes-left">
              <p>These notes are still in the ZIP. Remove them from the project, then prepare the download again:</p>
              <ul>{result.notesLeft.map((n) => <li key={`${n.file}:${n.line}:${n.command}`}><code>{n.command}</code> in {n.file}, line {n.line}</li>)}</ul>
            </div>
          )}
          {result.imagesTooLarge.length > 0 && (
            <p className="modal__sub" data-testid="submission-too-large">
              Too large to shrink here, kept as {result.imagesTooLarge.length === 1 ? 'it was' : 'they were'}: {result.imagesTooLarge.map((f, i) => <span key={f}>{i ? ', ' : ''}<code>{f}</code></span>)}.
            </p>
          )}
          {result.uncleaned.length > 0 && (
            <details className="submission__omitted">
              <summary>Files kept as they are</summary>
              <p className="modal__sub">Packages, bibliographies, code and data: a % there may not start a comment, so these are not cleaned. Check them yourself.</p>
              <ul data-testid="submission-uncleaned">{result.uncleaned.map((f) => <li key={f}><code>{f}</code></li>)}</ul>
            </details>
          )}
          {result.omitted.length > 0 && (
            <details className="submission__omitted">
              <summary>Files left out</summary>
              <ul data-testid="submission-omitted">{result.omitted.map((f) => <li key={f}><code>{f}</code></li>)}</ul>
            </details>
          )}
        </div>
      )}
      {busy && (
        <p className="modal__sub" role="status" data-testid="submission-busy">
          {progress?.step || 'Starting'}{progress && progress.seconds > 0 ? ` (${progress.seconds} s)` : ''}. This takes about as long as two typesets.
        </p>
      )}
      {error && <p className="field__error" role="alert" data-testid="submission-error">{error}</p>}
      <div className="modal__row">
        <button type="button" className="btn" onClick={onClose} data-testid="submission-cancel">{result ? 'Close' : 'Cancel'}</button>
        {result
          ? <button type="button" className="btn btn--primary" onClick={() => void download()} data-testid="submission-download">Download ZIP</button>
          : <button type="button" className="btn btn--primary" onClick={() => void prepare()} disabled={busy} data-testid="submission-prepare">{busy ? 'Preparing…' : 'Prepare ZIP'}</button>}
      </div>
    </Modal>
  );
}
