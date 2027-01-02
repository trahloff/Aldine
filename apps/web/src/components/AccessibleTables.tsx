import { useId, useRef, useState } from 'react';
import TablePicture, { TICK_HINT } from './TablePicture';
import type { AccessiblePlace, AccessibleTable, OpenQuestion } from '../api';
import type { PicturePlace, TextChange } from '../access/describe';
import { headFile, saidHead, writeHeads, type Wrote } from '../access/questions';
import type { AccessibleSession } from '../access/session';
import { headTold, headText, sameHead, shownOf, toldNow, TOO_MANY, withHidden, type Head } from '../access/tables';

interface Props {
  tables: AccessibleTable[];
  /** How many the report does not list. */
  more: number;
  /** Of each its names in the session (tables.ts tableKeys). */
  keys: Array<{ id: string; answer: string }>;
  /** Of each the question about it, if there is one. */
  questions: Array<OpenQuestion | null>;
  canEdit: boolean;
  session: AccessibleSession;
  change(next: (s: AccessibleSession) => AccessibleSession): void;
  /** What the dialog writes into the source at the moment: one thing at a time. */
  writing: string | null;
  setWriting(key: string | null): void;
  /** False once the dialog is closed. */
  isOpen(): boolean;
  onEdit(file: string, edit: (text: string) => TextChange[] | null): Promise<boolean>;
  onJump(place: AccessiblePlace, line?: Omit<PicturePlace, 'line'>): void;
  /** For a screen reader, with the verdict. */
  onSaid(text: string): void;
}

const without = <T,>(all: Record<string, T> | undefined, keys: string[]): Record<string, T> => Object.fromEntries(Object.entries(all ?? {}).filter(([k]) => !keys.includes(k)));
const SAME = 'Nothing needs to change: the table is read like this already.';
const LOST = 'Nothing was changed: no comment line for this table was found near it. Look for !header in the source and take it out there.';

/** All tables of the paper, each with what names its rows and columns, for its author to put right. */
export default function AccessibleTables({ tables, more, keys, questions, canEdit, session, change, writing, setWriting, isOpen, onEdit, onJump, onSaid }: Props) {
  const [notes, setNotes] = useState<Record<string, { text: string; isProblem: boolean }>>({});
  /** The table saved last, whose answer others can have too. */
  const [saved, setSaved] = useState<string | null>(null);
  const heads = useRef(new Map<string, HTMLHeadingElement | null>());
  const ids = useId();
  // onEdit knows the open file of its own render only, and several tables are written in turn
  const edit = useRef(onEdit);
  edit.current = onEdit;

  const { answers = {}, ticks = {}, copied = {}, takenOut = {}, wrote = {} } = session;
  const now = (i: number) => toldNow(tables[i], answers[keys[i].answer]);
  const saidAt = (i: number) => {
    const [t, q, { answer }] = [tables[i], questions[i], keys[i]];
    return saidHead(t.saidAt ?? (q?.file === t.file && q?.line === t.line ? q?.said : null), answers[answer], !!takenOut[answer], wrote[answer]);
  };
  const fileOf = (i: number) => headFile(tables[i], saidAt(i));
  const note = (i: number, text: string, isProblem: boolean) => setNotes((n) => ({ ...n, [keys[i].id]: { text, isProblem } }));
  const clear = (i: number) => setNotes((n) => without(n, [keys[i].id]));

  /** Writes one answer, or takes it out; what went wrong, or where it is. */
  const put = async (i: number, value: string | null): Promise<string | Wrote> => {
    const [done] = await writeHeads([{ place: tables[i], value, said: saidAt(i) }], (...a) => edit.current(...a), () => true) ?? [];
    return 'problem' in done ? done.problem : value === null && !done.isThere ? LOST : done.wrote;
  };
  const keep = (i: number, value: string | null, at: Wrote, isCopy = false) => {
    const { id, answer } = keys[i];
    change((s) => ({
      ...s, answers: { ...s.answers, [answer]: value }, wrote: { ...s.wrote, [answer]: at }, copied: { ...without(s.copied, [answer]), ...(isCopy && { [answer]: true as const }) },
      ...(value === null && { takenOut: { ...s.takenOut, [answer]: true as const } }),
      picks: without(s.picks, [answer]), asking: without(s.asking, [answer]), ticks: without(s.ticks, [id, ...keys.filter((k) => k.answer === answer).map((k) => k.id)]),
    }));
  };

  const write = async (i: number, value: string | null) => {
    setWriting(keys[i].id);
    clear(i);
    const got = await put(i, value);
    if (!isOpen()) return;
    setWriting(null);
    if (typeof got === 'string') { note(i, got, true); return; }
    keep(i, value, got);
    setSaved(value === null ? null : keys[i].id);
    onSaid(value === null ? 'Answer taken out of the source.' : 'Answer added to the source.');
    // its button is gone
    if (value === null) heads.current.get(keys[i].id)?.focus();
  };
  const save = (i: number, head: Head) => {
    if (writing !== null) return;
    const { head: told, isKnown, isSaid } = now(i);
    // the same ticks settle a question that is open
    if (isKnown && sameHead(head, told) && (isSaid || !questions[i])) { note(i, SAME, false); return; }
    const value = headText(head);
    if (value === null) { note(i, TOO_MANY, true); return; }
    void write(i, value);
  };

  /** Tables built like this one that are told in another way, and that nobody answered for by themselves. */
  const alike = (i: number): number[] => tables.flatMap((t, k) => {
    if (k === i || !t.build || t.build !== tables[i].build || keys[k].answer === keys[i].answer || keys.findIndex((x) => x.answer === keys[k].answer) !== k || fileOf(k) === null) return [];
    const { head, isSaid } = now(k);
    return (isSaid && !copied[keys[k].answer]) || sameHead(head, likeIn(i, k)) ? [] : [k];
  });
  const likeIn = (i: number, k: number): Head => withHidden(tables[k], shownOf(tables[i], now(i).head), now(k).head);
  const copy = async (i: number, others: number[]) => {
    if (writing !== null) return;
    setWriting(keys[i].id);
    clear(i);
    const problems: string[] = [];
    for (const k of others) {
      const value = headText(likeIn(i, k));
      const got = value === null ? TOO_MANY : await put(k, value);
      if (!isOpen()) return;
      if (typeof got === 'string') problems.push(`${tables[k].name}: ${got}`); else keep(k, value, got, true);
    }
    setWriting(null);
    const done = others.length - problems.length;
    const text = done ? `Answer added to the source for ${done} more ${done === 1 ? 'table' : 'tables'}.` : '';
    note(i, [text, ...problems].filter(Boolean).join(' '), problems.length > 0);
    if (text) onSaid(text);
    heads.current.get(keys[i].id)?.focus();
  };

  const entry = (i: number) => {
    const t = tables[i];
    const { id, answer } = keys[i];
    const { head: told, isSaid, isKnown } = now(i);
    const head = withHidden(t, ticks[id] ?? told, told);
    const at = [t.file && t.line ? `${t.file}, line ${t.line}` : '', t.page && !t.name.endsWith(`page ${t.page}`) ? `page ${t.page}` : ''].filter(Boolean).join(', ');
    const canWrite = canEdit && fileOf(i) !== null;
    const isNew = answer in answers && (answers[answer] !== null || t.said);
    const said = notes[id];
    const others = canWrite && saved === id ? alike(i) : [];
    return (
      <li key={id} className="access__figure" data-testid="accessible-table" data-state={isSaid ? 'answered' : 'open'}>
        <div className="access__body">
          <h4 ref={(el) => { heads.current.set(id, el); }} tabIndex={-1}>{t.name}</h4>
          {at && (
            <p className="access__where">
              {t.file && t.line
                ? <button type="button" className="text-link" onClick={() => onJump(t, { ...t, kind: 'other', graphic: null, nth: 1 })} aria-label={`Go to ${t.name} in the source: ${at}`} data-testid="accessible-table-jump">{at}</button>
                : at}
            </p>
          )}
          <TablePicture
            table={t} head={head} name={t.name} busy={writing === id}
            onTicks={canEdit ? (next) => { clear(i); change((s) => ({ ...s, ticks: { ...s.ticks, [id]: next } })); } : undefined}
          />
          {(isSaid || isNew) && (
            <p className="access__done" data-testid="accessible-table-answer">
              {isSaid ? `${isNew ? 'Answer added to the source' : 'Answered in the source'}: ${headTold(told)}` : 'Answer taken out of the source.'}
            </p>
          )}
          {!isKnown && <p className="access__note">Make the PDF again to see how the table is read without it.</p>}
          {canEdit && !canWrite && <p className="access__note" data-testid="accessible-table-by-hand">Aldine does not know where to write the answer. Write it above the line where the table begins: <code>% !header = {headText(head) ?? 'none'}</code></p>}
          {said && <p className={said.isProblem ? 'field__error access__problem' : 'access__note access__problem'} role={said.isProblem ? 'alert' : 'status'} data-testid="accessible-table-note">{said.text}</p>}
          {canWrite && (
            <div className="access__acts">
              <button type="button" className="btn btn--small" onClick={() => save(i, head)} aria-disabled={writing !== null || undefined} aria-label={`Save answer for ${t.name}`} data-testid="accessible-table-save">{writing === id ? 'Saving…' : 'Save answer'}</button>
              {others.length > 0 && <button type="button" className="btn btn--small" onClick={() => void copy(i, others)} aria-disabled={writing !== null || undefined} data-testid="accessible-table-copy">Use for {others.length} {others.length === 1 ? 'table' : 'tables'} like this</button>}
              {isSaid && <button type="button" className="btn btn--small btn--ghost" onClick={() => { if (writing === null) void write(i, null); }} aria-disabled={writing !== null || undefined} aria-label={`Undo my answer for ${t.name}`} data-testid="accessible-table-undo">Undo my answer</button>}
            </div>
          )}
        </div>
      </li>
    );
  };

  const many = `${tables.length} ${tables.length === 1 ? 'table is' : 'tables are'} read`;
  return (
    <section aria-labelledby={`${ids}-title`} data-testid="accessible-tables">
      <h3 id={`${ids}-title`}>Tables</h3>
      <details className="access__answered" open={!!session.tablesOpen} onToggle={(e) => { const open = e.currentTarget.open; if (open !== !!session.tablesOpen) change((s) => ({ ...s, tablesOpen: open })); }}>
        <summary data-testid="accessible-tables-summary">{canEdit ? 'Check how' : 'See how'} {many}</summary>
        {session.tablesOpen && (
          <>
            <p className="access__note">
              The marked cells name what stands below or beside them, and are read before each value.{' '}
              {canEdit ? `${TICK_HINT} Your answer goes into the source as a comment and does not show on the page.` : 'You can view this project but not change it, so its authors have to correct a table.'}
            </p>
            {more > 0 && <p className="access__note" data-testid="accessible-tables-more">{tables.length} of {(tables.length + more).toLocaleString('en-US')} tables are listed.</p>}
            <ul className="access__list">{tables.map((_, i) => entry(i))}</ul>
          </>
        )}
      </details>
    </section>
  );
}
