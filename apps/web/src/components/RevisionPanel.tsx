import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Comment, type LabelEntry, type Person, type TreeEntry } from '../api';
import Panel from './Panel';
import LoadError from './LoadError';
import Segmented from './Segmented';
import { MenuButton, type MenuEntry } from './Menu';
import { IconEllipsis } from './Icons';
import {
  isLetter, isLineLabel, lettersPoints, parseLetter, pointAnchor, pointOfComment, roundOf, STYLE_FILE,
  type LetterPoint, type PointState,
} from '../revision/letter';

interface Props {
  projectId: string;
  branch: string;
  files: TreeEntry[];
  /** Changes whenever text in the branch may have changed. */
  version: string;
  hidden: boolean;
  comments: Comment[];
  people: Person[];
  meId?: string;
  /** The file to show first: the letter just written. */
  prefer?: string | null;
  onJump(file: string, line: number): void;
  /** Who answers this point: a comment on it, assigned. */
  onAssign(file: string, anchor: { from: number; to: number; quote: string }, id: string, thread: Comment | null, to: string | null): Promise<void>;
  canAssign: boolean;
  /** Absent for someone who can only view. */
  onNewRound?(): void;
  onChangesPdf?(): void;
}

/** Whether the project has a response letter, and so a use for this panel. */
export const hasRevision = (files: TreeEntry[]) => files.some((f) => f.type === 'file' && f.path.split('/').pop() === STYLE_FILE);

const STATE: Record<PointState, string> = { open: 'Open', started: 'Started', answered: 'Answered' };
type Filter = 'all' | 'open' | 'mine';
/** Another person's edits to a letter that is not open here raise no signal. */
const POLL_MS = 15_000;

const roundLabel = (path: string, all: string[]) => {
  const n = roundOf(path);
  const name = path.split('/').pop()!;
  return n !== null && all.filter((p) => roundOf(p) === n).length === 1 ? `Round ${n}` : n !== null ? `Round ${n} (${path})` : name;
};

/** The response letter as a list: read from the file each time, never kept anywhere else. */
export default function RevisionPanel({ projectId, branch, files, version, hidden, comments, people, meId, prefer, onJump, onAssign, canAssign, onNewRound, onChangesPdf }: Props) {
  const [letters, setLetters] = useState<string[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const [source, setSource] = useState<{ path: string; text: string } | null>(null);
  const [labels, setLabels] = useState<Map<string, LabelEntry> | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [assigning, setAssigning] = useState<string | null>(null);

  // response-N.tex by name; a letter someone renamed by the style it loads.
  const texFiles = files.filter((f) => f.type === 'file' && /\.tex$/i.test(f.path)).map((f) => f.path).join('\n');
  useEffect(() => {
    if (hidden) return;
    let live = true;
    const all = texFiles.split('\n').filter(Boolean);
    const named = all.filter((p) => roundOf(p) !== null);
    const show = (more: string[]) => {
      if (!live) return;
      setLetters([...new Set([...named, ...more])].sort((a, b) => (roundOf(b) ?? 0) - (roundOf(a) ?? 0) || a.localeCompare(b)));
    };
    show([]);
    api.search(projectId, branch, { q: '{aldine-response}', caseSensitive: true, wholeWord: false, regex: false })
      .then((r) => show(r.files.map((f) => f.path).filter((p) => all.includes(p))), () => {});
    return () => { live = false; };
  }, [projectId, branch, texFiles, hidden]);
  useEffect(() => { if (prefer) setPicked(prefer); }, [prefer]);
  useEffect(() => { setPicked(null); setSource(null); }, [projectId, branch]);

  const path = picked && letters.includes(picked) ? picked : letters[0] ?? null;
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!path) return;
    const n = ++seq.current;
    api.readFile(projectId, branch, path).then(
      (text) => { if (n === seq.current) { setSource((s) => (s?.path === path && s.text === text ? s : { path, text })); setFailed(false); } },
      () => { if (n === seq.current) setFailed(true); },
    );
    api.labels(projectId, branch).then((l) => { if (n === seq.current) setLabels(new Map(l.map((x) => [x.label, x]))); }, () => {});
  }, [projectId, branch, path]);
  useEffect(() => { if (!hidden) load(); }, [load, version, hidden]);
  useEffect(() => {
    if (hidden) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load, hidden]);

  const letter = useMemo(() => (source && source.path === path ? parseLetter(source.text) : null), [source, path]);
  const points = useMemo(() => (letter ? lettersPoints(letter) : []), [letter]);
  /** The thread that says who has a point: one that is assigned, else the one made for it. */
  const threads = useMemo(() => {
    const by = new Map<LetterPoint, Comment>();
    if (!source) return by;
    for (const c of comments) {
      if (c.resolved || c.file !== source.path) continue;
      if (!c.assignee && c.anchor.quote !== pointAnchor(pointOfComment(c.anchor, source.text, points)?.id ?? '')) continue;
      const p = pointOfComment(c.anchor, source.text, points);
      if (p && (!by.get(p)?.assignee || c.anchor.quote === pointAnchor(p.id))) by.set(p, c);
    }
    return by;
  }, [comments, source, points]);

  const open = points.filter((p) => p.state !== 'answered').length;
  const mine = (p: LetterPoint) => !!meId && threads.get(p)?.assignee?.id === meId;
  const mineCount = points.filter(mine).length;
  const shown = (p: LetterPoint) => (filter === 'all' || (filter === 'open' ? p.state !== 'answered' : mine(p)));

  const assignItems = (p: LetterPoint): MenuEntry[] => {
    const c = threads.get(p) ?? null;
    const to = (who: string | null) => {
      if (!source || (c?.assignee?.id ?? null) === who) return;
      const quote = pointAnchor(p.id);
      setAssigning(p.id);
      void onAssign(source.path, { from: p.from, to: p.from + quote.length, quote }, p.id, c, who).finally(() => setAssigning(null));
    };
    return [
      { id: 'nobody', label: 'Nobody', role: 'radio', checked: !c?.assignee, onSelect: () => to(null) },
      ...people.map((x) => ({ id: x.id, label: x.id === meId ? `${x.name} (you)` : x.name, role: 'radio' as const, checked: c?.assignee?.id === x.id, testId: `revision-assign-${p.id}-${x.id}`, onSelect: () => to(x.id) })),
    ];
  };

  /** What is wrong with the places an answer names, in words. */
  const placeProblems = (p: LetterPoint) => (labels ? p.places.flatMap(({ label, line }) => {
    const l = labels.get(label);
    if (!l) return [{ line, text: `The paper has no label ${label}.` }];
    if (isLineLabel(label) && !l.line) return [{ line, text: `${label} is a \\label, so the letter prints a section or figure number as its line. Use \\linelabel{${label}} in the paper.` }];
    return [];
  }) : []);

  const row = (p: LetterPoint) => {
    const who = threads.get(p)?.assignee;
    const line = p.answerLine ?? p.line;
    return (
      <li key={`${p.id}:${p.line}`} className={`revpoint revpoint--${p.state}`} data-testid={`revision-point-${p.id}`} data-state={p.state}>
        <button type="button" className="revpoint__main" onClick={() => onJump(source!.path, line)} title="Jump to the answer in the letter">
          <span className="revpoint__head">
            <span className="revpoint__id">{p.id || 'No number'}</span>
            <span className="revpoint__state">{STATE[p.state]}</span>
          </span>
          <span className="revpoint__words">{p.words || 'No text'}</span>
        </button>
        {canAssign && people.length > 0 && p.id ? (
          <MenuButton
            className={`review__assignee-chip revpoint__who${who ? '' : ' review__assignee-chip--none'}`}
            label="Who answers this"
            ariaLabel={who ? `${p.id} is with ${who.id === meId ? 'you' : who.name}` : `Say who answers ${p.id}`}
            tip={who ? 'Change who answers this' : 'Say who answers this. They are told, as with a comment.'}
            testId={`revision-who-${p.id}`}
            menuTestId={`revision-who-${p.id}-menu`}
            items={() => assignItems(p)}
          >
            {assigning === p.id ? 'Assigning…' : who ? <><span aria-hidden="true">→</span>{who.id === meId ? 'you' : who.name}</> : 'Assign'}
          </MenuButton>
        ) : who && <span className="review__assignee revpoint__who"><span aria-hidden="true">→ </span><span className="visually-hidden">With </span>{who.id === meId ? 'you' : who.name}</span>}
        {placeProblems(p).map((x) => (
          <button key={`${x.line}:${x.text}`} type="button" className="revpoint__warn" onClick={() => onJump(source!.path, x.line)} data-testid="revision-place-problem">{x.text}</button>
        ))}
      </li>
    );
  };

  const more: MenuEntry[] = [
    ...(onChangesPdf ? [{ id: 'changes', label: 'Typeset changes since a version…', detail: 'The PDF with what you changed marked, for the journal.', testId: 'revision-changes', onSelect: onChangesPdf }] : []),
    ...(onNewRound ? [{ id: 'round', label: 'Start another round…', detail: 'When the next reviews arrive. This letter stays.', testId: 'revision-another', onSelect: onNewRound }] : []),
  ];

  return (
    <Panel
      title="Revision"
      bodyClassName="panel__body--list"
      actions={more.length > 0 && (
        <MenuButton className="btn btn--ghost btn--small btn--icon" label="Revision actions" ariaLabel="More for this revision" tip="More" placement="bottom-end" testId="revision-more" menuTestId="revision-more-menu" items={more}>
          <IconEllipsis />
        </MenuButton>
      )}
    >
      <div className="panel-list revpanel" data-testid="revision-panel">
        {letters.length > 1 && (
          <select className="input revpanel__round" value={path ?? ''} onChange={(e) => setPicked(e.target.value)} aria-label="Round" data-testid="revision-round">
            {letters.map((p) => <option key={p} value={p}>{roundLabel(p, letters)}</option>)}
          </select>
        )}
        {failed && <LoadError text="Couldn’t load the letter." onRetry={load} testId="revision-load-error" />}
        {!path && <p className="review__note" data-testid="revision-empty">The project has the letter’s style file but no letter. {onNewRound && <button type="button" className="link-button" onClick={onNewRound}>Start a round</button>}</p>}
        {path && !letter && !failed && <p className="review__note">Loading the letter…</p>}
        {letter && (
          <>
            {points.length > 0 && (
              <p className="revpanel__sum" data-testid="revision-summary">
                {open === 0 ? `All ${points.length} points are answered` : `${open} of ${points.length} open`}
              </p>
            )}
            {points.length > 0 && (
              <Segmented
                className="revpanel__filter"
                label="Which points"
                value={filter}
                options={[
                  { value: 'all', label: 'All', testId: 'revision-filter-all' },
                  { value: 'open', label: 'Open', testId: 'revision-filter-open' },
                  ...(meId && people.length > 0 ? [{ value: 'mine' as const, label: 'Mine', testId: 'revision-filter-mine' }] : []),
                ]}
                onChange={setFilter}
              />
            )}
            {letter.problems.length > 0 && (
              <div className="revpanel__problems" role="group" aria-label="Problems in the letter" data-testid="revision-problems">
                {letter.problems.map((x) => (
                  <button key={`${x.line}:${x.message}`} type="button" className="revpoint__warn" onClick={() => onJump(source!.path, x.line)}>Line {x.line}: {x.message}</button>
                ))}
              </div>
            )}
            {points.length === 0 && (
              <p className="review__note" data-testid="revision-no-points">
                {isLetter(source!.text) ? 'This letter has no points. A point is written as \\begin{point}{R1.1} … \\end{point}.' : `${path} is not a response letter: it does not load ${STYLE_FILE.replace('.sty', '')}.`}
              </p>
            )}
            {letter.reviewers.map((r) => {
              const list = r.points.filter(shown);
              const left = r.points.filter((p) => p.state !== 'answered').length;
              return list.length > 0 && (
                <section key={`${r.name}:${r.line}`} className="revpanel__reviewer">
                  <h3 className="revpanel__name"><button type="button" onClick={() => onJump(source!.path, r.line)}>{r.name || 'Before the first reviewer'}</button><span>{left ? `${left} open` : 'done'}</span></h3>
                  <ul>{list.map(row)}</ul>
                </section>
              );
            })}
            {points.length > 0 && !points.some(shown) && (
              <p className="review__note" data-testid="revision-none-shown">{filter === 'mine' ? (mineCount ? '' : 'No point is with you.') : 'No open points.'}</p>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
