import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { api, type SubmissionExport, type SourcePlace } from '../api';
import { startDownload } from './DownloadMenu';

interface Props {
  projectId: string;
  branch: string;
  onClose(): void;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const POLL_MS = 1500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `\ownernote in main.tex, lines 3, 8`: one entry for a command and file. */
function byCommand(places: SourcePlace[]): string[] {
  const lines = new Map<string, Set<number>>();
  for (const p of places) {
    const at = `${p.command} in ${p.file}`;
    lines.set(at, (lines.get(at) ?? new Set()).add(p.line));
  }
  return [...lines].map(([at, set]) => `${at}, ${set.size === 1 ? 'line' : 'lines'} ${[...set].sort((a, b) => a - b).join(', ')}`);
}

function PathPlaces({ places }: { places: Array<SourcePlace & { path: string }> }) {
  return <ul>{places.map((p, i) => <li key={i}><code>{p.path}</code>{p.command ? <> in <code>{p.command}</code></> : null}, {p.file}, line {p.line}</li>)}</ul>;
}

/** "Download for submission": what the export takes out, then a cleaned ZIP once a typeset of it succeeded. */
export default function SubmissionDialog({ projectId, branch, onClose }: Props) {
  const [shrink, setShrink] = useState(false);
  const [flat, setFlat] = useState(false);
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
      let job = await api.startSubmission(projectId, branch, shrink, flat);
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
    result.unprinted?.length ? `${plural(result.unprinted.length, 'text')} the PDF does not show` : null,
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
            <li>Text behind a switch or in a command of your own, when the PDF is the same without it</li>
            <li>Anything after <code>\end{'{document}'}</code></li>
            <li>Camera and editor metadata in pictures (location, author, software)</li>
          </ul>
          <p className="modal__sub">The project and its history stay as they are. The cleaned copy is typeset again before you get it.</p>
          <label className="submission__check">
            <input type="checkbox" checked={shrink} onChange={(e) => setShrink(e.target.checked)} disabled={busy} data-testid="submission-shrink" />
            Make large PNG pictures smaller (at most 2000 pixels on the longer side, same size on the page)
          </label>
          <label className="submission__check">
            <input type="checkbox" checked={flat} onChange={(e) => setFlat(e.target.checked)} disabled={busy} data-testid="submission-flat" />
            <span>
              Put all files at the top level, without folders
              <span className="submission__hint">Many Elsevier and Springer journals need this, because their system, Editorial Manager, cannot read folders. arXiv can.</span>
            </span>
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
          {result.flat?.made === false && (
            <div className="field__error submission__paths" role="alert" data-testid="submission-flat-refused">
              <p>This ZIP still has folders. {result.flat.reason}</p>
              {!!result.flat.places?.length && (
                <>
                  <p>Aldine could not rewrite these paths. Write them out in full in the project, without a command inside, then prepare the download again:</p>
                  <PathPlaces places={result.flat.places} />
                </>
              )}
              {!result.flat.places?.length && !!result.flat.mentions?.length && (
                <>
                  <p>These places still name a file by its folder. One of them may be the cause:</p>
                  <PathPlaces places={result.flat.mentions} />
                </>
              )}
            </div>
          )}
          {result.flat?.made && (
            <p className="modal__sub" data-testid="submission-flat-made">All files are at the top level, and the copy typesets to the same PDF as with folders.</p>
          )}
          {result.flat?.made && result.flat.renamed.length > 0 && (
            <details className="submission__omitted">
              <summary>New file names</summary>
              <ul data-testid="submission-renamed">{result.flat.renamed.map((r) => <li key={r.from}><code>{r.from}</code> is now <code>{r.to}</code></li>)}</ul>
            </details>
          )}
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
          {!!result.maybeUnprinted?.length && (
            <details className="submission__omitted" open data-testid="submission-maybe-unprinted">
              <summary>Check this text: the PDF may not show it, but the ZIP has it</summary>
              <p className="modal__sub">The publisher can read this text in the source. Aldine could not prove that the paper stays the same without it, so it did not remove it:</p>
              <ul>{byCommand(result.maybeUnprinted).map((p) => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          {!!result.unprinted?.length && (
            <details className="submission__omitted" data-testid="submission-unprinted">
              <summary>Text removed because the PDF is the same without it</summary>
              <ul>{byCommand(result.unprinted).map((p) => <li key={p}>{p}</li>)}</ul>
            </details>
          )}
          <p className="modal__sub" data-testid="submission-no-promise">Aldine cannot promise to find every hidden text. Look through the source yourself if it holds anything the publisher must not read.</p>
          {result.imagesTooLarge.length > 0 && (
            <p className="modal__sub" data-testid="submission-too-large">
              Too large to shrink here, kept as {result.imagesTooLarge.length === 1 ? 'it was' : 'they were'}: {result.imagesTooLarge.map((f, i) => <span key={f}>{i ? ', ' : ''}<code>{f}</code></span>)}.
            </p>
          )}
          {!!result.tooLarge?.length && (
            <p className="modal__sub" data-testid="submission-not-looked-at">
              Not looked at because of {result.tooLarge.length === 1 ? 'its' : 'their'} size, kept as {result.tooLarge.length === 1 ? 'it was' : 'they were'}: {result.tooLarge.map((f, i) => <span key={f}>{i ? ', ' : ''}<code>{f}</code></span>)}. Check {result.tooLarge.length === 1 ? 'this file' : 'these files'} yourself.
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
          {progress?.step || 'Starting'}{progress && progress.seconds > 0 ? ` (${progress.seconds} s)` : ''}. This takes about as long as {flat ? 'three' : 'two'} typesets.
        </p>
      )}
      {error && <p className="field__error" role="alert" data-testid="submission-error">{error}</p>}
      <div className="modal__row">
        <button type="button" className="btn" onClick={onClose} data-testid="submission-cancel">{result ? 'Close' : 'Cancel'}</button>
        {result
          ? <button type="button" className="btn btn--primary" onClick={() => void download()} data-testid="submission-download">{result.flat?.made === false ? 'Download ZIP with folders' : 'Download ZIP'}</button>
          : <button type="button" className="btn btn--primary" onClick={() => void prepare()} disabled={busy} data-testid="submission-prepare">{busy ? 'Preparing…' : 'Prepare ZIP'}</button>}
      </div>
    </Modal>
  );
}
