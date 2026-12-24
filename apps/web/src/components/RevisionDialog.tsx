import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api, ApiError, type TreeEntry } from '../api';
import Modal from './Modal';
import { useDialogs } from './Dialogs';
import { buildLetter, isLetter, paperHead, isLetterStyle, roundFile, roundOf, spareRoundFile, STYLE_FILE } from '../revision/letter';
import { draftKey, loadDraft, saveDraft } from '../revision/draft';
import {
  cleanId, counts, duplicateIds, joinUp, mergeUp, pointIds, mayAsk, pastedWidth, renameGroup, setId, setKind, splitAt, splitAtAll, splitReviews, splitSpots, startReviewer,
  type Block, type BlockKind, type Group,
} from '../revision/split';
import { requestSpots } from '../revision/asks';
import { safeStorage } from '../util/safeStorage';
import styleFile from '../revision/aldine-response.sty?raw';

interface Props {
  projectId: string;
  projectName: string;
  branch: string;
  rootFile: string | null;
  files: TreeEntry[];
  userId?: string;
  onClose(): void;
  /** The letter was written at `path`. */
  onWritten(path: string): void;
}

const KINDS: Array<{ value: BlockKind; label: string; key: string }> = [
  { value: 'point', label: 'Point', key: 'p' },
  { value: 'text', label: 'Text, needs no answer', key: 't' },
  { value: 'heading', label: 'Heading', key: 'h' },
  { value: 'skip', label: 'Leave out', key: 'x' },
];
const UNDO_MAX = 100;
const SAVE_MS = 400;
const taken = (err: unknown) => err instanceof ApiError && err.status === 409;
/** What is in the project already: by content, since a person may have files of these names. */
interface Plan {
  round: number;
  /** The letter's path, and the file of the person's own that kept it from its usual name. */
  path: string;
  own: string | null;
  style: 'missing' | 'ours' | 'foreign';
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * "Start a revision round": paste the reviewers' text, correct how it was
 * split, and write the response letter. Nothing is written before the last
 * step, and every word of the paste is on screen in the second.
 */
export default function RevisionDialog({ projectId, projectName, branch, rootFile, files, userId, onClose, onWritten }: Props) {
  const dialogs = useDialogs();
  const key = draftKey(projectId, branch, userId);
  const [draft] = useState(() => loadDraft(key));
  const [restored, setRestored] = useState(!!draft);
  const [step, setStep] = useState<'paste' | 'check'>(draft?.step ?? 'paste');
  const [text, setText] = useState(draft?.text ?? '');
  const [groups, setGroups] = useState<Group[]>(draft?.groups ?? []);
  /** Earlier states, each with the block that had focus. */
  const [past, setPast] = useState<Array<{ groups: Group[]; focus: string | null }>>([]);
  /** The text `groups` was made from, so going back and forth keeps the corrections. */
  const splitFrom = useRef<string | null>(draft?.groups ? draft.text : null);
  const [corrected, setCorrected] = useState(!!draft?.groups);
  const [cutting, setCutting] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(draft?.step === 'check' ? '[data-block]' : null);
  /** Where focus goes when what held it is gone after an undo. */
  const focusIfLost = useRef<string | null>(null);

  // --- the draft ---
  const [kept, setKept] = useState(true);
  const over = useRef(false);
  const latest = useRef<() => void>(() => {});
  /** What the draft holds. Only a change is stored: another tab may have written the letter and ended the draft. */
  const saved = useRef({ text, groups, step });
  latest.current = () => {
    const was = saved.current;
    if (over.current || (was.text === text && was.groups === groups && was.step === step)) return;
    // Unchanged paste: the split still belongs to it.
    const split = splitFrom.current === text ? groups : null;
    const ok = saveDraft(key, { text, groups: split, step, at: Date.now() });
    if (ok) saved.current = { text, groups, step };
    setKept(ok);
  };
  useEffect(() => {
    const t = setTimeout(() => latest.current(), SAVE_MS);
    return () => clearTimeout(t);
  }, [text, groups, step]);
  useEffect(() => {
    const save = () => latest.current();
    window.addEventListener('pagehide', save);
    return () => { window.removeEventListener('pagehide', save); save(); };
  }, []);
  const forget = () => { over.current = true; safeStorage.remove(key); };

  const dir = rootFile?.includes('/') ? rootFile.slice(0, rootFile.lastIndexOf('/')) : '';
  const makePlan = useCallback(async (): Promise<Plan> => {
    const has = (path: string) => files.some((f) => f.type === 'file' && f.path === path);
    const named = files.filter((f) => f.type === 'file' && roundOf(f.path) !== null).map((f) => f.path);
    const letters = new Set((await Promise.all(named.map(async (p) => (isLetter(await api.readFile(projectId, branch, p)) ? p : null)))).filter((p) => p !== null));
    let n = Math.max(0, ...[...letters].map((p) => roundOf(p)!)) + 1;
    while (has(roundFile(dir, n)) && has(spareRoundFile(dir, n))) n++;
    const own = has(roundFile(dir, n)) ? roundFile(dir, n) : null;
    const sty = `${dir ? `${dir}/` : ''}${STYLE_FILE}`;
    const style = !has(sty) ? 'missing' : isLetterStyle(await api.readFile(projectId, branch, sty)) ? 'ours' : 'foreign';
    return { round: n, path: own ? spareRoundFile(dir, n) : roundFile(dir, n), own, style };
  }, [files, projectId, branch, dir]);
  const [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => {
    let live = true;
    makePlan().then((p) => { if (live) setPlan(p); }, () => { /* read again when the letter is written */ });
    return () => { live = false; };
  }, [makePlan]);
  const round = plan?.round ?? 1;
  const letterName = (plan?.path ?? roundFile(dir, 1)).split('/').pop()!;

  const ids = useMemo(() => pointIds(groups), [groups]);
  const twice = useMemo(() => duplicateIds(ids), [ids]);
  const width = useMemo(() => pastedWidth(text), [text]);
  const total = useMemo(() => counts(groups, width), [groups, width]);
  const spotsOf = (b: Block) => splitSpots(b.text, width, b.col);
  const flat = useMemo(() => groups.flatMap((g, gi) => g.blocks.map((b, bi) => ({ b, gi, bi }))), [groups]);

  /** The focus asked for before this commit. An effect of an earlier commit can
   *  still be due when a key is handled, and runs before what the key changes
   *  is on the page: it must leave that key's request alone. */
  const due = useRef<{ next: string | null; lost: string | null }>({ next: null, lost: null });
  useLayoutEffect(() => {
    due.current = { next: focusNext.current ?? due.current.next, lost: focusIfLost.current ?? due.current.lost };
    focusNext.current = null;
    focusIfLost.current = null;
  });
  useEffect(() => {
    const { next, lost } = due.current;
    due.current = { next: null, lost: null };
    const at = document.activeElement;
    const list = listRef.current;
    const want = lost && list && !(at instanceof HTMLButtonElement && !at.disabled) && !list.contains(at)
      ? (list.querySelector(lost) ? lost : '[data-block]')
      : next;
    if (!want) return;
    const el = listRef.current?.querySelector<HTMLElement>(want);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  });
  const focusBlock = (key: number | undefined) => { if (key !== undefined) focusNext.current = `[data-block="${key}"]`; };

  /** Typing in a field is one step to undo, not one per letter. */
  const typing = useRef<string | null>(null);
  const remember = () => {
    const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-block]')?.dataset.block;
    setPast((p) => [...p.slice(1 - UNDO_MAX), { groups, focus: at ? `[data-block="${at}"]` : null }]);
    setCorrected(true);
  };
  const change = (next: Group[], say: string) => {
    if (next === groups) return;
    typing.current = null;
    remember();
    setGroups(next);
    setSaid(say);
  };
  const type = (field: string, next: Group[]) => {
    if (typing.current !== field) remember();
    typing.current = field;
    setGroups(next);
  };
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    typing.current = null;
    setPast(past.slice(0, -1));
    setGroups(last.groups);
    focusIfLost.current = last.focus ?? '[data-block]';
    setCutting(null);
    setSaid('Undone');
  };

  const close = async () => {
    if (busy) return;
    latest.current();
    if (!kept && text.trim() && !(await dialogs.confirm({
      title: 'Close without writing the letter?', body: 'This browser cannot keep a draft, so the pasted text and your corrections are lost.', confirmLabel: 'Close', danger: true,
    }))) return;
    onClose();
  };
  const discard = async () => {
    if (busy || !(await dialogs.confirm({
      title: 'Discard this draft?', body: 'The pasted text and your corrections are deleted from this browser.', confirmLabel: 'Discard', danger: true,
    }))) return;
    forget();
    onClose();
  };

  const toCheck = async () => {
    if (splitFrom.current !== text) {
      if (corrected && !(await dialogs.confirm({ title: 'Split the changed text again?', body: 'The corrections you made to the points are lost.', confirmLabel: 'Split again' }))) return;
      setGroups(splitReviews(text));
      setPast([]);
      setCorrected(false);
      splitFrom.current = text;
    }
    typing.current = null;
    setStep('check');
    setError(null);
    focusNext.current = '[data-block]';
  };
  const toPaste = () => { setStep('paste'); setCutting(null); setError(null); requestAnimationFrame(() => pasteRef.current?.focus()); };

  const write = async () => {
    if (busy || twice.size || !total.points) return;
    setBusy(true);
    setError(null);
    try {
      let now = await makePlan();
      setPlan(now);
      if (now.style === 'foreign') { setBusy(false); return; }
      if (now.style === 'missing') {
        const style = `${dir ? `${dir}/` : ''}${STYLE_FILE}`;
        try {
          await api.writeFile(projectId, branch, style, styleFile, 'utf8', { createOnly: true });
        } catch (err) {
          if (!taken(err)) throw err;
          if (!isLetterStyle(await api.readFile(projectId, branch, style))) { setPlan({ ...now, style: 'foreign' }); setBusy(false); return; }
        }
      }
      // Without it the letter has the project's name and no authors.
      const head = rootFile ? await api.readFile(projectId, branch, rootFile).then(paperHead, () => undefined) : undefined;
      // Someone else may have written a file of that name meanwhile: theirs stays.
      for (let tries = 0; ; tries++) {
        try {
          await api.writeFile(projectId, branch, now.path, buildLetter({ round: now.round, title: projectName, head, pasted: text, paper: rootFile?.split('/').pop() ?? null, groups, ids }), 'utf8', { createOnly: true });
        } catch (err) {
          if (!taken(err) || tries >= 20) throw err;
          const spare = spareRoundFile(dir, now.round);
          now = now.path !== spare && !isLetter(await api.readFile(projectId, branch, now.path))
            ? { ...now, path: spare }
            : { ...now, round: now.round + 1, path: roundFile(dir, now.round + 1) };
          continue;
        }
        forget();
        onWritten(now.path);
        return;
      }
    } catch (err: any) {
      setError(`Could not write the letter: ${err.message}. Your corrections are still here.`);
      setBusy(false);
    }
  };

  const merge = (gi: number, bi: number) => {
    if (bi < 1) return;
    focusBlock(groups[gi].blocks[bi - 1].key);
    setCutting(null);
    change(mergeUp(groups, gi, bi), 'Merged with the one above');
  };
  const cut = (gi: number, bi: number, at: number) => {
    const next = splitAt(groups, gi, bi, at);
    if (next === groups) return;
    focusBlock(next[gi].blocks[bi + 1].key);
    setCutting(null);
    change(next, 'Split in two');
  };
  const cutAll = (gi: number, bi: number, at: number[]) => {
    focusBlock(groups[gi].blocks[bi].key);
    setCutting(null);
    change(splitAtAll(groups, gi, bi, at), `Split into ${at.length + 1}`);
  };
  const newReviewer = (gi: number, bi: number) => {
    if (bi < 1) return;
    const next = startReviewer(groups, gi, bi);
    focusNext.current = `[data-reviewer="${next[gi + 1].key}"]`;
    change(next, `${next[gi + 1].name} starts here`);
  };
  const startCut = (b: Block) => {
    if (!spotsOf(b).length) { setSaid('There is no sentence or line end to split this at'); return; }
    setCutting(b.key);
    focusNext.current = `[data-block="${b.key}"] .revision__cut`;
  };

  const move = (key: number, by: number) => {
    const at = flat.findIndex((x) => x.b.key === key);
    const to = flat[at + by];
    if (!to) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-block="${to.b.key}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  };
  const onCardKey = (e: KeyboardEvent<HTMLDivElement>, b: Block, gi: number, bi: number) => {
    const card = e.currentTarget;
    if (cutting === b.key) {
      const cuts = [...card.querySelectorAll<HTMLElement>('.revision__cut')];
      const at = cuts.indexOf(document.activeElement as HTMLElement);
      if (e.key === 'Escape') { e.preventDefault(); setCutting(null); focusBlock(b.key); return; }
      const by = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (by && at >= 0) { e.preventDefault(); cuts[Math.min(cuts.length - 1, Math.max(0, at + by))].focus(); }
      return;
    }
    // Letters are the card's own; in its fields they are text.
    if (e.target !== card || e.metaKey || e.ctrlKey || e.altKey) return;
    const kind = KINDS.find((k) => k.key === e.key.toLowerCase());
    if (e.key === 'ArrowDown') move(b.key, 1);
    else if (e.key === 'ArrowUp') move(b.key, -1);
    else if (e.key.toLowerCase() === 'm') merge(gi, bi);
    else if (e.key.toLowerCase() === 's') startCut(b);
    else if (e.key.toLowerCase() === 'r') newReviewer(gi, bi);
    else if (kind) change(setKind(groups, gi, bi, kind.value), `Now: ${kind.label.toLowerCase()}`);
    else return;
    e.preventDefault();
  };
  const onListKey = (e: KeyboardEvent) => {
    if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || e.shiftKey) return;
    e.preventDefault();
    undo();
  };

  /** The next piece that will not get an answer, after the one with focus. */
  const nextUnanswered = useCallback(() => {
    const now = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-block]')?.dataset.block ?? lastSeen.current;
    const at = flat.findIndex((x) => String(x.b.key) === now);
    const order = [...flat.slice(at + 1), ...flat.slice(0, at + 1)];
    const hit = order.find((x) => mayAsk(x.b, width)) ?? order.find((x) => x.b.kind === 'text' || x.b.kind === 'skip');
    if (!hit) return;
    lastSeen.current = String(hit.b.key);
    const el = listRef.current?.querySelector<HTMLElement>(`[data-block="${hit.b.key}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center' });
  }, [flat, width]);
  const lastSeen = useRef<string | undefined>(undefined);

  const card = (b: Block, gi: number, bi: number) => {
    const id = ids.get(b.key);
    const dup = !!id && twice.has(id);
    const spots = cutting === b.key ? spotsOf(b) : null;
    const asks = mayAsk(b, width);
    const several = b.kind === 'point' && !spots ? requestSpots(b.text, width, b.col) : [];
    const name = id ? `Point ${id}` : KINDS.find((k) => k.value === b.kind)!.label;
    return (
      <div
        key={b.key}
        className={`revision__block revision__block--${b.kind}`}
        role="group"
        tabIndex={0}
        aria-label={name}
        data-block={b.key}
        data-kind={b.kind}
        data-testid="revision-block"
        {...(spots ? { 'data-own-escape': '' } : {})}
        onKeyDown={(e) => onCardKey(e, b, gi, bi)}
      >
        <div className="revision__bar">
          {b.kind === 'point' && (
            <input
              className="input revision__id"
              value={b.id ?? id ?? ''}
              aria-label="Number of this point"
              aria-invalid={dup || undefined}
              maxLength={20}
              spellCheck={false}
              onChange={(e) => type(`id:${b.key}`, setId(groups, gi, bi, cleanId(e.target.value)))}
              onBlur={() => { if (b.id === '') setGroups(setId(groups, gi, bi, undefined)); }}
              data-testid="revision-id"
            />
          )}
          <select className="input revision__kind" value={b.kind} aria-label="What this is" onChange={(e) => change(setKind(groups, gi, bi, e.target.value as BlockKind), '')} data-testid="revision-kind">
            {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
          <span className="revision__acts">
            {spots
              ? <button type="button" className="btn btn--small" onClick={() => { setCutting(null); focusBlock(b.key); }} data-testid="revision-split-cancel">Don’t split</button>
              : (
                <>
                  {spotsOf(b).length > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => startCut(b)} data-testid="revision-split">Split…</button>}
                  {bi > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => merge(gi, bi)} data-testid="revision-merge">Merge with above</button>}
                  {bi > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => newReviewer(gi, bi)} data-testid="revision-new-reviewer">New reviewer from here</button>}
                </>
              )}
          </span>
        </div>
        {asks && !spots && (
          <p className="revision__hint" data-testid="revision-asks">
            Probably asks for something.{' '}
            <button type="button" className="link-button" onClick={() => { focusBlock(b.key); change(setKind(groups, gi, bi, 'point'), 'Now: point'); }} data-testid="revision-make-point">Make it a point</button>{' '}
            <button type="button" className="link-button" onClick={() => { focusBlock(b.key); change(setKind(groups, gi, bi, 'text'), 'Stays text'); }} data-testid="revision-stays-text">It needs no answer</button>
          </p>
        )}
        {several.length > 0 && (
          <p className="revision__hint" data-testid="revision-several">
            Probably {several.length + 1} requests in one.{' '}
            <button type="button" className="link-button" onClick={() => cutAll(gi, bi, several)} data-testid="revision-split-all">Split into {several.length + 1} points</button>
          </p>
        )}
        {dup && <p className="field__error revision__dup">Another point is numbered {id} too. Give one of them another number.</p>}
        {spots ? (
          <div className="revision__text" data-testid="revision-cutting">
            {[0, ...spots].map((from, i) => (
              <span key={from}>
                {i > 0 && (
                  <button type="button" className="revision__cut" onClick={() => cut(gi, bi, from)} aria-label={`Split before “${b.text.slice(from, from + 40).trim()}”`} data-testid="revision-cut">
                    <span aria-hidden="true">Split here</span>
                  </button>
                )}
                {b.text.slice(from, spots[i]).trim()}
              </span>
            ))}
          </div>
        ) : <p className="revision__text">{b.text}</p>}
      </div>
    );
  };

  const passages = (n: number) => `${plural(n, 'passage')} ${n === 1 ? 'is' : 'are'}`;
  const draftRow = text.trim() !== '' && (
    <button type="button" className="btn btn--text revision__discard" onClick={() => void discard()} disabled={busy} data-testid="revision-discard">Discard draft</button>
  );
  const notes = (
    <>
      {restored && draft && (
        <p className="modal__sub" role="status" data-testid="revision-restored">
          This is the draft you left{draft.at ? ` on ${new Date(draft.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : ''}, with your corrections.{' '}
          <button type="button" className="link-button" onClick={() => setRestored(false)}>OK</button>
        </p>
      )}
      {!kept && <p className="field__error" role="alert" data-testid="revision-not-kept">This browser cannot keep a draft. If you reload or close the page, the pasted text and your corrections are lost.</p>}
      {plan?.style === 'foreign' && (
        <p className="field__error" role="alert" data-testid="revision-foreign-style">This project has an {STYLE_FILE} that is not the letter’s style file, and the letter cannot be typeset with it. Rename or delete that file, then come back: your draft is kept.</p>
      )}
      {plan?.own && plan.style !== 'foreign' && (
        <p className="modal__sub" data-testid="revision-own-file">{plan.own} is a file of your own and stays as it is. The letter is called {letterName}.</p>
      )}
    </>
  );
  return (
    <Modal
      onClose={() => void close()}
      label="Start a revision round"
      title={round > 1 ? `Start revision round ${round}` : 'Start a revision round'}
      size="l"
      className="modal--revision"
      closeTestId="revision-close"
      testId="revision-dialog"
      initialFocus={pasteRef}
      dismissable={!text.trim()}
      scrollKey={step}
    >
      {step === 'paste' ? (
        <>
          <p className="modal__sub">Paste the reviewers’ comments, all of them at once, as they are in the journal’s e-mail or system. The next step shows how they were split into points, and nothing is written until you have checked it. Until then your browser keeps a draft.</p>
          {notes}
          <textarea
            ref={pasteRef}
            className="input revision__paste"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={'Reviewer 1:\n1. The sampling interval is not stated…'}
            aria-label="The reviewers’ comments"
            spellCheck={false}
            data-testid="revision-paste"
          />
          <div className="modal__row">
            {draftRow}
            <button type="button" className="btn" onClick={() => void close()} data-testid="revision-cancel">{text.trim() ? 'Close' : 'Cancel'}</button>
            <button type="button" className="btn btn--primary" onClick={() => void toCheck()} disabled={!text.trim()} data-testid="revision-next">Split into points</button>
          </div>
        </>
      ) : (
        <>
          <p className="modal__sub" data-testid="revision-counts">
            {plural(total.points, 'point')} from {plural(total.people, 'person', 'people')}.
            {total.texts > 0 && <> {passages(total.texts)} marked as needing no answer, such as a greeting or a summary. If one does need an answer, make it a point.</>}
            {total.asking > 0 && <strong data-testid="revision-asking"> {passages(total.asking).replace(/ (?:is|are)$/, '')} probably {total.asking === 1 ? 'asks' : 'ask'} for something.</strong>}
            {total.skipped > 0 && <> {passages(total.skipped)} left out of the letter.</>}
            {total.texts + total.skipped > 0 && <> <button type="button" className="link-button" onClick={nextUnanswered} data-testid="revision-next-text">Show the next passage</button></>}
          </p>
          <p className="modal__sub">Everything you pasted is below, except ruled lines (-----) between blocks. The letter quotes each block word for word.</p>
          {notes}
          <div className="revision__list" ref={listRef} onKeyDown={onListKey} data-testid="revision-list">
            {groups.map((g, gi) => (
              <section key={g.key} className="revision__group" aria-label={g.name || 'Reviewer'}>
                <div className="revision__who">
                  <input
                    className="input revision__name"
                    value={g.name}
                    data-reviewer={g.key}
                    aria-label="Name of this reviewer"
                    maxLength={80}
                    onChange={(e) => type(`name:${g.key}`, renameGroup(groups, gi, e.target.value))}
                    data-testid="revision-name"
                  />
                  {g.raw && <span className="revision__raw">from “{g.raw}”</span>}
                  {gi > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => { focusBlock(groups[gi - 1].blocks[0]?.key); change(joinUp(groups, gi), `Joined ${groups[gi - 1].name}`); }} data-testid="revision-join">Not a new reviewer</button>}
                </div>
                {g.blocks.map((b, bi) => card(b, gi, bi))}
                {!g.blocks.length && <p className="revision__none">No text under this name.</p>}
              </section>
            ))}
          </div>
          <span className="visually-hidden" role="status">{said}</span>
          {error && <p className="field__error" role="alert" data-testid="revision-error">{error}</p>}
          <div className="modal__row revision__row">
            {draftRow}
            <button type="button" className="btn" onClick={toPaste} disabled={busy} data-testid="revision-back">Back</button>
            <button type="button" className="btn" onClick={undo} disabled={busy || !past.length} data-testid="revision-undo">Undo</button>
            <button type="button" className="btn btn--primary" onClick={() => void write()} disabled={busy || !!twice.size || !total.points || plan?.style === 'foreign'} data-testid="revision-write">
              {busy ? 'Writing…' : `Write ${letterName}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
