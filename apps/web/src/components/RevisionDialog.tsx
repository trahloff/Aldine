import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api, ApiError, type TreeEntry } from '../api';
import Modal from './Modal';
import { useDialogs } from './Dialogs';
import { buildLetter, roundFile, roundOf, STYLE_FILE } from '../revision/letter';
import {
  cleanId, counts, duplicateIds, joinUp, mergeUp, pointIds, renameGroup, setId, setKind, splitAt, splitReviews, splitSpots, startReviewer,
  type Block, type BlockKind, type Group,
} from '../revision/split';
import styleFile from '../revision/aldine-response.sty?raw';

interface Props {
  projectId: string;
  projectName: string;
  branch: string;
  rootFile: string | null;
  files: TreeEntry[];
  onClose(): void;
  /** The letter was written at `path`. */
  onWritten(path: string): void;
}

const KINDS: Array<{ value: BlockKind; label: string; key: string }> = [
  { value: 'point', label: 'Point', key: 'p' },
  { value: 'text', label: 'Text without an answer', key: 't' },
  { value: 'heading', label: 'Heading', key: 'h' },
  { value: 'skip', label: 'Leave out', key: 'x' },
];
const UNDO_MAX = 100;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * "Start a revision round": paste the reviewers' text, correct how it was
 * split, and write the response letter. Nothing is written before the last
 * step, and every word of the paste is on screen in the second.
 */
export default function RevisionDialog({ projectId, projectName, branch, rootFile, files, onClose, onWritten }: Props) {
  const dialogs = useDialogs();
  const [step, setStep] = useState<'paste' | 'check'>('paste');
  const [text, setText] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [past, setPast] = useState<Group[][]>([]);
  /** The text `groups` was made from, so going back and forth keeps the corrections. */
  const splitFrom = useRef<string | null>(null);
  const [cutting, setCutting] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const pasteRef = useRef<HTMLTextAreaElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);

  const dir = rootFile?.includes('/') ? rootFile.slice(0, rootFile.lastIndexOf('/')) : '';
  const round = Math.max(0, ...files.map((f) => roundOf(f.path) ?? 0)) + 1;

  const ids = useMemo(() => pointIds(groups), [groups]);
  const twice = useMemo(() => duplicateIds(ids), [ids]);
  const total = useMemo(() => counts(groups), [groups]);
  const flat = useMemo(() => groups.flatMap((g, gi) => g.blocks.map((b, bi) => ({ b, gi, bi }))), [groups]);

  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    focusNext.current = null;
    const el = listRef.current?.querySelector<HTMLElement>(want);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  });
  const focusBlock = (key: number | undefined) => { if (key !== undefined) focusNext.current = `[data-block="${key}"]`; };

  /** Typing in a field is one step to undo, not one per letter. */
  const typing = useRef<string | null>(null);
  const change = (next: Group[], say: string) => {
    if (next === groups) return;
    typing.current = null;
    setPast((p) => [...p.slice(1 - UNDO_MAX), groups]);
    setGroups(next);
    setSaid(say);
  };
  const type = (field: string, next: Group[]) => {
    if (typing.current !== field) setPast((p) => [...p.slice(1 - UNDO_MAX), groups]);
    typing.current = field;
    setGroups(next);
  };
  const undo = () => {
    const last = past[past.length - 1];
    if (!last) return;
    typing.current = null;
    setPast(past.slice(0, -1));
    setGroups(last);
    setCutting(null);
    setSaid('Undone');
  };

  const close = async () => {
    if (busy) return;
    if (text.trim() && !(await dialogs.confirm({
      title: 'Close without writing the letter?', body: 'The pasted text and your corrections are not kept.', confirmLabel: 'Close', danger: true,
    }))) return;
    onClose();
  };

  const toCheck = async () => {
    if (splitFrom.current !== text) {
      if (past.length && !(await dialogs.confirm({ title: 'Split the changed text again?', body: 'The corrections you made to the points are lost.', confirmLabel: 'Split again' }))) return;
      setGroups(splitReviews(text));
      setPast([]);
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
      const taken = (err: unknown) => err instanceof ApiError && err.status === 409;
      const style = `${dir ? `${dir}/` : ''}${STYLE_FILE}`;
      if (!files.some((f) => f.path === style)) {
        await api.writeFile(projectId, branch, style, styleFile, 'utf8', { createOnly: true }).catch((err) => { if (!taken(err)) throw err; });
      }
      // Someone else may have started a round meanwhile: theirs stays.
      for (let n = round; ; n++) {
        const path = roundFile(dir, n);
        try {
          await api.writeFile(projectId, branch, path, buildLetter({ round: n, title: projectName, paper: rootFile?.split('/').pop() ?? null, groups, ids }), 'utf8', { createOnly: true });
        } catch (err) {
          if (taken(err) && n < round + 20) continue;
          throw err;
        }
        onWritten(path);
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
  const newReviewer = (gi: number, bi: number) => {
    if (bi < 1) return;
    const next = startReviewer(groups, gi, bi);
    focusNext.current = `[data-reviewer="${next[gi + 1].key}"]`;
    change(next, `${next[gi + 1].name} starts here`);
  };
  const startCut = (b: Block) => {
    if (!splitSpots(b.text).length) { setSaid('There is no sentence or line end to split this at'); return; }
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
    const hit = order.find((x) => x.b.kind === 'text' || x.b.kind === 'skip');
    if (!hit) return;
    lastSeen.current = String(hit.b.key);
    const el = listRef.current?.querySelector<HTMLElement>(`[data-block="${hit.b.key}"]`);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center' });
  }, [flat]);
  const lastSeen = useRef<string | undefined>(undefined);

  const card = (b: Block, gi: number, bi: number) => {
    const id = ids.get(b.key);
    const dup = !!id && twice.has(id);
    const spots = cutting === b.key ? splitSpots(b.text) : null;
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
                  {splitSpots(b.text).length > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => startCut(b)} data-testid="revision-split">Split…</button>}
                  {bi > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => merge(gi, bi)} data-testid="revision-merge">Merge with above</button>}
                  {bi > 0 && <button type="button" className="btn btn--text btn--small" onClick={() => newReviewer(gi, bi)} data-testid="revision-new-reviewer">New reviewer from here</button>}
                </>
              )}
          </span>
        </div>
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

  const aside = total.texts + total.skipped;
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
          <p className="modal__sub">Paste the reviewers’ comments, all of them at once, as they are in the journal’s e-mail or system. The next step shows how they were split into points, and nothing is written until you have checked it.</p>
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
            <button type="button" className="btn" onClick={() => void close()} data-testid="revision-cancel">Cancel</button>
            <button type="button" className="btn btn--primary" onClick={() => void toCheck()} disabled={!text.trim()} data-testid="revision-next">Split into points</button>
          </div>
        </>
      ) : (
        <>
          <p className="modal__sub" data-testid="revision-counts">
            {plural(total.points, 'point')} from {plural(groups.filter((g) => g.blocks.some((b) => b.kind === 'point')).length, 'person', 'people')}.
            {aside > 0 && (
              <> {[total.texts && `${plural(total.texts, 'text')} without an answer`, total.skipped && `${total.skipped} left out`].filter(Boolean).join(', ')}: <button type="button" className="link-button" onClick={nextUnanswered} data-testid="revision-next-text">show the next one</button>.</>
            )}
            {' '}Everything you pasted is below. The letter quotes it word for word.
          </p>
          <p className="modal__sub revision__keys">With a block selected: <kbd>↑</kbd> <kbd>↓</kbd> move, <kbd>M</kbd> merge with above, <kbd>S</kbd> split, <kbd>R</kbd> new reviewer, <kbd>P</kbd> point, <kbd>T</kbd> text, <kbd>H</kbd> heading, <kbd>X</kbd> leave out.</p>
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
            <button type="button" className="btn" onClick={toPaste} disabled={busy} data-testid="revision-back">Back</button>
            <button type="button" className="btn" onClick={undo} disabled={busy || !past.length} data-testid="revision-undo">Undo</button>
            <button type="button" className="btn btn--primary" onClick={() => void write()} disabled={busy || !!twice.size || !total.points} data-testid="revision-write">
              {busy ? 'Writing…' : `Write ${roundFile('', round)}`}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
