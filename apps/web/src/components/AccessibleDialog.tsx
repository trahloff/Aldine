import { Fragment, lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import AccessibleBeta from './AccessibleBeta';
import AccessibleQuestions from './AccessibleQuestions';
import AccessibleTables from './AccessibleTables';
import Modal from './Modal';
import { startDownload } from './DownloadMenu';
import { api, ApiError, type AccessiblePdfJob, type AccessiblePlace, type AccessibleReport, type OpenFigure, type TreeEntry } from '../api';
import { changePlan, describePlan, type DescribePlan, type PicturePlace, type TextChange } from '../access/describe';
import { askedFor, figureName, groupKey, knownLines, openLines, verdict, type Asked } from '../access/report';
import { answersOf, questionKeys, spotsOf } from '../access/questions';
import { tableKeys, tablesAsked } from '../access/tables';
import { keepSession, sessionOf, type AccessibleSession } from '../access/session';
import { graphicFile } from '../access/files';
import { pdfThumbnail } from '../editor/visual/widgets/pdfThumb';

const AccessibleReader = lazy(() => import('./AccessibleReader'));

interface Props {
  projectId: string;
  branch: string;
  rootFile: string;
  files: TreeEntry[];
  /** May change the source, so may write descriptions. */
  canEdit: boolean;
  onClose(): void;
  /** Closes the dialog and goes to the place; `figure` finds its command where it is now. */
  onJump(file: string, line: number, figure?: Omit<PicturePlace, 'line'>): void;
  /** Changes the file through its open editor, as an edit people see and can undo; false when it did not open in time. */
  onEdit(file: string, edit: (text: string) => TextChange[] | null): Promise<boolean>;
}

const POLL_MS = 1500;
/** How long it waits for its turn while the server says that other typesets of this person still run. */
const TURN_MS = 120_000;
const TURN_POLL_MS = 3000;
const GONE = 'It is no longer on the server. Make it again.';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One name per entry that the next report gives it too, whichever figures are split: its picture, and which use of it; of a whole figure its number and caption. */
function keysOf(asked: Asked[], report: AccessibleReport | null): string[] {
  const seen = new Map<string, number>();
  const count = (name: string) => { const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); return `${name}#${n}`; };
  const all = new Map<unknown, string>((report?.figures ?? []).map((f) => [f, count(JSON.stringify([f.file, f.graphic, f.graphic ? null : f.caption ?? f.source ?? f.line]))]));
  for (const g of report?.groups ?? []) all.set(g, count(groupKey(g)));
  return asked.map((a) => all.get(a.group ?? a.figure)!);
}

/** The pictures of a figure that are shown in one entry. */
const MAX_SHOWN = 4;
/** Tall enough to read the axes of a plot at the dialog's full width. */
const LARGE_PX = 900;

/** The figure's picture, drawn once it is near the visible part of the list; a press shows it in the dialog's full width. */
function Thumb({ url, pdf, name, large, onToggle }: { url: string; pdf: boolean; name: string; large: boolean; onToggle(): void }) {
  const [near, setNear] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver((all) => { if (all.some((e) => e.isIntersecting)) { setNear(true); seen.disconnect(); } }, { root: box.current?.closest('.modal'), rootMargin: '600px' });
    if (box.current) seen.observe(box.current);
    return () => seen.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    if (!pdf) { setSrc(url); return; }
    let live = true;
    void pdfThumbnail(url, large ? LARGE_PX : undefined).then((s) => { if (live) { if (s) setSrc(s); else setFailed(true); } });
    return () => { live = false; };
  }, [url, pdf, near, large]);
  // its missing description is what this dialog is about: the name beside it says which one it is
  return failed ? null : (
    <button ref={box} type="button" className="access__thumb" onClick={onToggle} aria-expanded={large} aria-label={`Larger picture of ${name}`} data-tip={large ? 'Smaller' : 'Larger'} data-testid="accessible-enlarge">
      {src && <img src={src} alt="" onError={() => setFailed(true)} data-testid="accessible-thumb" />}
    </button>
  );
}

/** crypto.randomUUID is missing where the page came over plain HTTP. */
const newAsker = () => [...crypto.getRandomValues(new Uint8Array(12))].map((n) => n.toString(16).padStart(2, '0')).join('');

/** "Download accessible PDF": makes one, and a web page of the same paper, says in sentences whether it is ready, and takes the descriptions its figures lack. */
export default function AccessibleDialog({ projectId, branch, rootFile, files, canEdit, onClose, onJump, onEdit }: Props) {
  const [session, setSession] = useState<AccessibleSession>(() => sessionOf(projectId, branch));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<AccessiblePdfJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [said, setSaid] = useState('');
  const [large, setLarge] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);
  const open = useRef(true);
  const leaving = useRef(false);
  /** The job that has a place in line for this dialog. */
  const inLine = useRef<string | null>(null);
  /** What the server knows this dialog by, among others that follow the same job. */
  const [asker] = useState(newAsker);
  const latest = useRef(session);
  latest.current = session;
  const heads = useRef(new Map<string, HTMLHeadingElement | null>());
  const ids = useId();

  const change = (next: (s: AccessibleSession) => AccessibleSession) => setSession((s) => { const n = next(s); keepSession(projectId, branch, n); return n; });

  /** How it is going. A place in line outlasts a connection that is gone for a while. */
  const status = async (j: AccessiblePdfJob): Promise<AccessiblePdfJob> => {
    for (const since = Date.now(); ;) {
      try { return await api.accessiblePdfStatus(projectId, j.job, asker); } catch (err) {
        if (!j.waiting || !(err instanceof ApiError) || ![0, 502, 504].includes(err.status) || Date.now() - since > TURN_MS || !open.current) throw err;
        await sleep(TURN_POLL_MS);
      }
    }
  };

  const leaveLine = () => {
    if (inLine.current) api.leaveAccessiblePdf(projectId, inLine.current, asker).catch(() => {});
    inLine.current = null;
  };

  const make = async () => {
    setBusy(true); setError(null); setProblems({}); setSaid('');
    try {
      let job: AccessiblePdfJob | null = null;
      for (const since = Date.now(); !job;) {
        try { job = await api.startAccessiblePdf(projectId, branch, asker); } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 429 || Date.now() - since > TURN_MS) throw err;
          setProgress({ job: '', state: 'running', step: 'Waiting for your other typesets', elapsedMs: 0 });
          await sleep(TURN_POLL_MS);
          if (!open.current) return;
        }
      }
      inLine.current = job.waiting ? job.job : null;
      if (!open.current) leaveLine();
      while (job.state === 'running' && open.current) {
        setProgress(job);
        await sleep(POLL_MS);
        if (!open.current) return;
        job = await status(job);
        if (!job.waiting) inLine.current = null;
      }
      if (!open.current) return;
      if (job.state === 'done') change((s) => ({ ...s, job, done: {}, changing: {}, answers: {}, asking: {}, left: {}, copied: {}, takenOut: {}, wrote: {} }));
      else setError(job.error ?? 'The accessible PDF could not be made');
    } catch (err) {
      if (open.current) { leaveLine(); setError(err instanceof Error ? err.message : String(err)); }
    } finally {
      if (open.current) { setBusy(false); setProgress(null); }
    }
  };

  useEffect(() => {
    open.current = true;
    if (!session.job) void make();
    // back from a line of the source, which may have changed since
    else void api.accessiblePdfStatus(projectId, session.job.job).then((j) => { if (open.current && j.state === 'done') change((s) => (s.job?.job === j.job ? { ...s, job: { ...s.job, older: j.older } } : s)); }, () => {});
    window.addEventListener('pagehide', leaveLine);
    return () => {
      // closing gives up a place in line. One that has begun is only no longer followed: the server finishes it. Only a jump to a line keeps the list for later.
      open.current = false;
      window.removeEventListener('pagehide', leaveLine);
      leaveLine();
      if (!leaving.current) keepSession(projectId, branch, { job: null, drafts: latest.current.drafts, done: {}, apart: latest.current.apart, picks: latest.current.picks, ticks: latest.current.ticks });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the field below the picture has to be in sight with it
  useEffect(() => { if (large) heads.current.get(large.slice(0, large.lastIndexOf(' ')))?.closest('li')?.scrollIntoView({ block: 'start' }); }, [large]);

  const { job, drafts, done } = session;
  const report = job?.report ?? null;
  const asked = report ? askedFor(report, session.apart) : [];
  const figures = asked.map((a) => a.figure);
  const keys = keysOf(asked, report);
  const left = keys.filter((k) => !done[k]).length;
  const added = keys.length - left;
  const questions = report?.open?.ask ?? [];
  const asks = questionKeys(report);
  const answers = session.answers ?? {};
  const tableNames = tableKeys(report, asks);
  const spots = spotsOf(report, asks, tableNames);
  const answeredAt = questions.map((q, i) => answersOf(q, spots[i], answers));
  const answerNow = (i: number) => (answeredAt[i].isPart ? null : answeredAt[i].given === undefined ? questions[i].answer : answeredAt[i].given);
  const unanswered = questions.filter((_, i) => answerNow(i) === null).length;
  const answered = questions.filter((q, i) => answerNow(i) !== q.answer).length;
  const tables = report?.tables ?? [];
  const askedAt = tablesAsked(report);
  // what a question is about counts there, once all its tables have the answer
  const checked = new Set(tableNames.filter((k, i) => (k.ask < 0 || answeredAt[k.ask].isPart) && k.answer in answers && (answers[k.answer] !== null || tables[i].said)).map((k) => k.answer)).size;
  const result = report && job ? verdict(report, !!job.url, left, added, unanswered, answered, checked) : null;
  const others = report && job?.url ? openLines(report) : [];
  const known = report && job?.url ? knownLines(report) : [];

  const download = async (url: string) => {
    // kept as long as the server remembers the job, or until someone typesets from scratch
    const there = await fetch(url.replace('/output?', '/output/exists?')).then((r) => r.json(), () => null).catch(() => null) as { exists?: boolean } | null;
    if (!open.current) return;
    if (there?.exists) { startDownload(url); return; }
    change((s) => ({ ...s, job: null, done: {}, changing: {}, answers: {}, asking: {}, left: {}, copied: {}, takenOut: {}, wrote: {} }));
    setError(GONE);
  };

  const jump = (place: AccessiblePlace, figure?: Omit<PicturePlace, 'line'>) => {
    leaving.current = true;
    onJump(place.file!, place.line!, figure);
  };

  const write = async (f: OpenFigure, key: string, words: string | null) => {
    if (writing !== null) return;
    const again = !!session.changing?.[key];
    if (words !== null && !words.trim() && !again) {
      setProblems((p) => ({ ...p, [key]: 'Write a description first.' }));
      document.getElementById(`${ids}-${key}-words`)?.focus();
      return;
    }
    setWriting(key);
    setProblems(({ [key]: _, ...rest }) => rest);
    let plan: DescribePlan | null = null;
    const opened = await onEdit(f.file!, (text) => {
      plan = again ? changePlan(text, f as PicturePlace, words?.trim() ?? null, report?.avoid) : describePlan(text, f as PicturePlace, words, report?.avoid);
      return 'changes' in plan ? plan.changes : null;
    });
    if (!open.current) return;
    setWriting(null);
    const p = plan as DescribePlan | null;
    if (!opened || !p) { setProblems((x) => ({ ...x, [key]: `${f.file} did not open for editing, so nothing was changed. Try again.` })); return; }
    if ('refused' in p && p.refused === 'gone') { setProblems((x) => ({ ...x, [key]: `This picture is no longer in ${f.file}. Make the PDF again to renew the list.` })); return; }
    const how = 'refused' in p ? 'already' : words === null ? 'decorative' : 'described';
    const isTaken = again && words !== null && !words.trim();
    change((s) => {
      const { [key]: _, ...rest } = s.drafts;
      const { [key]: __, ...changing } = s.changing ?? {};
      return { ...s, drafts: rest, changing, done: isTaken ? s.done : { ...s.done, [key]: { how, line: 'line' in p ? p.line : f.line, words: words?.trim() ?? '' } } };
    });
    if (isTaken) { setSaid('Description taken out of the source.'); document.getElementById(`${ids}-${key}-words`)?.focus(); return; }
    setSaid(how === 'already' ? 'This figure has a description already.' : how === 'decorative' ? 'Marked as decoration.' : 'Description added to the source.');
    // on to the next one to write; past the last, to what was just done
    const next = keys.slice(keys.indexOf(key) + 1).map((k) => (latest.current.done[k] ? null : document.getElementById(`${ids}-${k}-words`))).find(Boolean);
    (next ?? heads.current.get(key))?.focus();
  };

  const where = (p: AccessiblePlace) => [p.file && p.line ? `${p.file}, line ${p.line}` : null, p.page ? `page ${p.page}` : null].filter(Boolean).join(', ');

  /** Shows the field again with what was written; saved empty, it takes that out of the source. */
  const changeAgain = (key: string) => {
    change((s) => { const { [key]: was, ...done } = s.done; return { ...s, done, drafts: { ...s.drafts, [key]: was?.words ?? '' }, changing: { ...s.changing, [key]: true } }; });
    requestAnimationFrame(() => document.getElementById(`${ids}-${key}-words`)?.focus());
  };

  /** One description for the whole figure, or one for each of its pictures. */
  const part = (id: string, isApart: boolean) => {
    change((s) => ({ ...s, apart: [...(s.apart ?? []).filter((k) => k !== id), ...(isApart ? [id] : [])] }));
    setSaid(isApart ? 'Each picture of this figure has its own field now.' : 'One field for the whole figure now.');
    // the entry that was pressed is gone: on to the first in its place
    const at = asked.findIndex((a) => (isApart ? a.group && groupKey(a.group) === id : a.figure.group && report?.groups?.some((g) => g.group === a.figure.group && groupKey(g) === id)));
    requestAnimationFrame(() => (document.querySelectorAll('.access__figure h4')[at] as HTMLElement | undefined)?.focus());
  };

  const figure = ({ figure: f, pictures, group }: Asked, key: string) => {
    const name = figureName(f);
    const at = where(f);
    const is = done[key];
    const canWrite = canEdit && !!f.file && !!f.line && (!!f.source || !!f.graphic) && /\.(tex|ltx|sty|cls)$/i.test(f.file);
    const previews = pictures.flatMap((x) => {
      const file = x.graphic ? graphicFile(files, rootFile, x.graphic) : null;
      return file && /\.(png|jpe?g|gif|webp|svg|pdf)$/i.test(file.path) ? [{ file, name: group ? figureName(x) : name }] : [];
    });
    const whole = !group && f.group ? report?.groups?.find((g) => g.group === f.group && g.source) : null;
    const isFirst = whole && figures.find((x) => x.group === f.group) === f;
    const isLarge = !!large && large.startsWith(`${key} `);
    const field = `${ids}-${key}-words`;
    const problem = problems[key];
    return (
      <li key={key} className={`access__figure${is ? ' access__figure--done' : ''}${isLarge ? ' access__figure--large' : ''}`} data-testid="accessible-figure" data-state={is?.how ?? 'open'}>
        {previews.length > 0 && (
          <div className={`access__thumbs${previews.length > 1 ? ' access__thumbs--many' : ''}`}>
            {previews.slice(0, MAX_SHOWN).map((p, i) => {
              const id = `${key} ${i}`;
              return <Thumb key={id} url={api.fileUrl(projectId, branch, p.file.path, p.file.mtime)} pdf={/\.pdf$/i.test(p.file.path)} name={p.name} large={large === id} onToggle={() => setLarge(large === id ? null : id)} />;
            })}
          </div>
        )}
        <div className="access__body">
          <h4 ref={(el) => { heads.current.set(key, el); }} tabIndex={-1} id={`${ids}-${key}-name`}>{name}</h4>
          {f.caption && <p className="access__caption">{f.caption}</p>}
          <p className="access__where">
            {f.file && f.line
              ? <button type="button" className="text-link" onClick={() => jump(f, f)} aria-label={`Go to ${name} in the source: ${at}`} data-testid="accessible-jump">{at}</button>
              : at || 'Place unknown'}
          </p>
          {is ? (
            <>
              <p className="access__done" data-testid="accessible-done">
                {is.how === 'already' ? 'It has a description already.' : is.how === 'decorative' ? 'Marked as decoration in the source.' : 'Description added to the source.'}
              </p>
              {is.how !== 'already' && canWrite && (
                <div className="access__acts">
                  <button type="button" className="btn btn--small btn--ghost" onClick={() => changeAgain(key)} aria-label={`Change what is written for ${name}`} data-testid="accessible-change">Change</button>
                </div>
              )}
            </>
          ) : canWrite ? (
            <>
              <label className="field__label" htmlFor={field}>Description<span className="visually-hidden"> of {name}</span></label>
              <textarea
                id={field} className="input access__words" rows={2} value={drafts[key] ?? ''}
                aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${field}-problem` : undefined}
                onChange={(e) => { const v = e.target.value; change((s) => ({ ...s, drafts: { ...s.drafts, [key]: v } })); }}
                readOnly={writing === key} data-testid="accessible-words"
              />
              {problem && <p className="field__error access__problem" id={`${field}-problem`} role="alert" data-testid="accessible-problem">{problem}</p>}
              <div className="access__acts">
                <button type="button" className="btn btn--small" onClick={() => void write(f, key, drafts[key] ?? '')} aria-disabled={writing !== null || undefined} aria-label={`${session.changing?.[key] ? 'Save' : 'Add'} description of ${name}`} data-testid="accessible-add">{session.changing?.[key] ? (writing === key ? 'Saving…' : 'Save description') : writing === key ? 'Adding…' : 'Add description'}</button>
                {!f.inFormula && !group && <button type="button" className="btn btn--small btn--ghost" onClick={() => void write(f, key, null)} aria-disabled={writing !== null || undefined} aria-label={`Only decoration: ${name}`} data-testid="accessible-decorative">Only decoration</button>}
                {group && <button type="button" className="btn btn--small btn--ghost" onClick={() => part(groupKey(group), true)} aria-label={`Describe each picture of ${name}`} data-testid="accessible-apart">Describe each picture</button>}
                {isFirst && <button type="button" className="btn btn--small btn--ghost" onClick={() => part(groupKey(whole), false)} data-testid="accessible-together">One for the whole figure</button>}
              </div>
            </>
          ) : canEdit && (
            <p className="access__note" data-testid="accessible-by-hand">Aldine does not know which line of the source makes this one. Write its description above that line: <code>% !alt = Your description</code></p>
          )}
        </div>
      </li>
    );
  };

  const again = error && error !== GONE ? 'Try again' : 'Make it again';
  const stale = added > 0 || answered > 0 || checked > 0 || !!job?.older;
  return (
    <Modal onClose={onClose} label="Download accessible PDF, beta" className="modal--access" initialFocus="panel" testId="accessible-dialog">
      <h2>Download accessible PDF <span className="badge">Beta</span></h2>
      <p className="modal__sub">A copy of your PDF that a screen reader can read: with headings, tables, formulas and figure descriptions. Your source and the look of the pages stay as they are. The web page has the same text as one file, for a phone or for large print.</p>
      <AccessibleBeta />
      <div role="status" className="access__verdict" data-state={busy ? 'busy' : result?.state ?? 'idle'} data-testid="accessible-status">
        {busy ? <p>{progress?.step || 'Starting'}.{progress?.job !== '' && !progress?.waiting && ' This can take a few times as long as a typeset.'}<span aria-hidden="true">{progress && progress.elapsedMs >= 1000 ? ` ${Math.round(progress.elapsedMs / 1000)}\u00a0s` : ''}</span></p> : result && <p><span className="visually-hidden">{said} </span>{result.text}</p>}
      </div>
      {busy && progress?.job && (
        <p className="access__note" id={`${ids}-cancel`} data-testid={progress.waiting ? 'accessible-waiting' : 'accessible-begun'}>
          {progress.waiting ? 'Cancel gives up your place in line.' : 'It has begun, so the server finishes it even if you cancel.'}
        </p>
      )}
      {error && <p className="field__error" role="alert" data-testid="accessible-error">{error}</p>}
      {report && job?.url && !busy && (
        <>
          {job.older && !added && !answered && !checked && <p className="access__older" data-testid="accessible-older">The project has changed since this PDF was made. Make it again to bring it up to date.</p>}
          {figures.length > 0 && (
            <section aria-labelledby={`${ids}-figures`} data-testid="accessible-figures">
              <h3 id={`${ids}-figures`}>Figures without a description</h3>
              <p className="access__note">
                {canEdit
                  ? <>Say in plain words what a reader should learn from the picture; the caption is read aloud anyway. The description goes into the source and does not show on the page. “Only decoration” is for a picture that says nothing, such as a logo.</>
                  : 'You can view this project but not change it, so its authors have to add the descriptions.'}
              </p>
              <ul className="access__list">{asked.map((a, i) => figure(a, keys[i]))}</ul>
            </section>
          )}
          {questions.length > 0 && (
            <AccessibleQuestions
              questions={questions} keys={asks} asked={askedAt.map((k) => tables[k] ?? null)} tables={tables} spots={spots} tableIds={tableNames} more={report.open?.more ?? 0} rootFile={rootFile} canEdit={canEdit}
              session={session} change={change} writing={writing} setWriting={setWriting} isOpen={() => open.current}
              onEdit={onEdit} onJump={jump} onSaid={setSaid}
            />
          )}
          {tables.length > 0 && (
            <AccessibleTables
              tables={tables} more={report.tablesMore ?? 0} keys={tableNames} questions={tableNames.map((k) => questions[k.ask] ?? null)} canEdit={canEdit}
              session={session} change={change} writing={writing} setWriting={setWriting} isOpen={() => open.current}
              onEdit={onEdit} onJump={jump} onSaid={setSaid}
            />
          )}
          {others.length > 0 && (
            <section aria-labelledby={`${ids}-others`} data-testid="accessible-others">
              <h3 id={`${ids}-others`}>Also open</h3>
              <ul className="access__plain">
                {others.map((o, i) => (
                  <li key={i}>
                    {o.text}{' '}
                    {(o.places ?? [o]).map((p, k) => (
                      <Fragment key={k}>
                        {k > 0 && '; '}
                        {p.file && p.line
                          ? <button type="button" className="text-link" onClick={() => jump(p)} aria-label={`Go to ${where(p)}`} data-testid="accessible-other-jump">{where(p)}</button>
                          : p.page ? <span className="access__where">{`Page ${p.page}`}</span> : null}
                      </Fragment>
                    ))}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {known.length > 0 && (
            <section aria-labelledby={`${ids}-known`} data-testid="accessible-known">
              <h3 id={`${ids}-known`}>Good to know</h3>
              <ul className="access__plain">{known.map((k) => <li key={k}>{k}</li>)}</ul>
            </section>
          )}
        </>
      )}
      <div className="modal__row">
        {!busy && job?.url && added > 0 && <span className="access__count" aria-hidden="true" data-testid="accessible-count">{added} of {figures.length} done</span>}
        <button type="button" className="btn" onClick={onClose} aria-describedby={busy && progress?.job ? `${ids}-cancel` : undefined} data-testid="accessible-close">{busy ? 'Cancel' : 'Close'}</button>
        {!busy && (job || error) && <button type="button" className={`btn${stale || !job?.url ? ' btn--primary' : ''}`} onClick={() => void make()} disabled={writing !== null} data-testid="accessible-again">{again}</button>}
        {!busy && job?.web && <button type="button" className="btn" onClick={() => setIsReading(true)} data-testid="accessible-read">Read aloud…</button>}
        {!busy && job?.web && <button type="button" className="btn" onClick={() => void download(job.web!)} data-testid="accessible-download-web">Download web page</button>}
        {!busy && job?.url && <button type="button" className={`btn${stale ? '' : ' btn--primary'}`} onClick={() => void download(job.url!)} data-testid="accessible-download">Download PDF</button>}
      </div>
      {isReading && job?.web && <Suspense><AccessibleReader projectId={projectId} branch={branch} url={job.web} report={report} onClose={() => setIsReading(false)} onJump={jump} /></Suspense>}
    </Modal>
  );
}

/** For who may read the project and not typeset it (guests, a showcase): the accessible PDF made last, and its web page. */
export function LatestAccessibleDialog({ projectId, branch, isShowcase, onClose }: { projectId: string; branch: string; isShowcase: boolean; onClose(): void }) {
  const [made, setMade] = useState<Awaited<ReturnType<typeof api.latestAccessiblePdf>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isReading, setIsReading] = useState(false);
  useEffect(() => {
    let live = true;
    api.latestAccessiblePdf(projectId, branch).then((m) => { if (live) setMade(m); }, (err) => { if (live) setError(`Could not get the accessible PDF: ${err instanceof Error ? err.message : String(err)}`); });
    return () => { live = false; };
  }, [projectId, branch]);
  const url = made?.url;
  const when = made?.madeAt ? new Date(made.madeAt).toLocaleString('en', { dateStyle: 'long', timeStyle: 'short' }) : null;
  return (
    <Modal onClose={onClose} label="Download accessible PDF, beta" className="modal--access" initialFocus="panel" testId="accessible-dialog">
      <h2>Download accessible PDF <span className="badge">Beta</span></h2>
      <p className="modal__sub">A copy of the PDF that a screen reader can read: with headings, tables, formulas and figure descriptions.</p>
      <AccessibleBeta />
      <div role="status" className="access__verdict" data-state={made ? 'idle' : 'busy'} data-testid="accessible-status">
        {!made ? !error && <p>Looking for it.</p> : url
          ? <p>This one was made on {when}.{made.older ? ' The project has changed since, so it may differ from the text as it is now.' : ' The project has not changed since.'}</p>
          : <p>There is no accessible PDF of this paper yet. {isShowcase ? 'This project is read-only. Make a copy of it, and make one there.' : 'Someone who can typeset it has to make one first.'}</p>}
      </div>
      {error && <p className="field__error" role="alert" data-testid="accessible-error">{error}</p>}
      <div className="modal__row">
        <button type="button" className="btn" onClick={onClose} data-testid="accessible-close">Close</button>
        {url && made.web && <button type="button" className="btn" onClick={() => setIsReading(true)} data-testid="accessible-read">Read aloud…</button>}
        {url && made.web && <button type="button" className="btn" onClick={() => startDownload(made.web!)} data-testid="accessible-download-web">Download web page</button>}
        {url && <button type="button" className="btn btn--primary" onClick={() => startDownload(url)} data-testid="accessible-download">Download PDF</button>}
      </div>
      {isReading && made?.web && <Suspense><AccessibleReader projectId={projectId} branch={branch} url={made.web} onClose={() => setIsReading(false)} /></Suspense>}
    </Modal>
  );
}
