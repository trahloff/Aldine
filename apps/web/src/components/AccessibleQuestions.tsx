import { useEffect, useId, useRef, useState } from 'react';
import TablePicture from './TablePicture';
import type { AccessiblePlace, AccessibleTable, OpenQuestion } from '../api';
import type { PicturePlace, TextChange } from '../access/describe';
import { answersOf, byHand, headFile, nameOf, notOpened, OWN_MAX, ownProblem, ownWords, saidHead, sayPlan, toldOf, usedText, writeHeads, type AnswerPlan, type Spot, type Wrote } from '../access/questions';
import type { AccessibleSession, Pick } from '../access/session';
import { headOf, headText, optionFor, sameHead, shownOf, toldNow, TOO_MANY, withHidden, type Head } from '../access/tables';
import { ensureKatex, katexReady, renderMath, UNDRAWN_COLOR } from '../editor/visual/katex';

interface Props {
  questions: OpenQuestion[];
  /** Of each its name in the session (questions.ts questionKeys). */
  keys: string[];
  /** Of each the table it is about, when the report has its picture. */
  asked: Array<AccessibleTable | null>;
  /** All tables of the report. */
  tables: AccessibleTable[];
  /** Of each what its answer stands for (questions.ts spotsOf). */
  spots: Spot[][];
  /** The names under which ticks for these tables are kept (tables.ts tableKeys). */
  tableIds: Array<{ id: string; answer: string }>;
  /** How many the report does not list. */
  more: number;
  rootFile: string;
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

/** How many are shown before someone asks for all. */
const FIRST = 5;
const isTex = (file: string) => /\.(tex|ltx)$/i.test(file);
/** An answer may stand in the author's own style file too. */
const isSource = (file: string) => /\.(tex|ltx|sty|cls)$/i.test(file);

/** The notation drawn, or nothing where KaTeX cannot: its source stands beside it. */
function Drawn({ tex }: { tex: string }) {
  const html = renderMath(tex, false);
  if (!html || html.includes('katex-error') || html.includes(UNDRAWN_COLOR)) return null;
  // spoken it would be one of the answers
  return <span className="access__formula" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** What the formulas alone do not tell: a few questions, whose answers go into the source as comments. */
export default function AccessibleQuestions({ questions, keys, asked, tables, spots, tableIds, more, rootFile, canEdit, session, change, writing, setWriting, isOpen, onEdit, onJump, onSaid }: Props) {
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [, setDrawn] = useState(katexReady());
  const heads = useRef(new Map<string, HTMLHeadingElement | null>());
  const ids = useId();
  // onEdit knows the open file of its own render only, and a save may go through two files
  const edit = useRef(onEdit);
  edit.current = onEdit;
  useEffect(() => {
    let live = true;
    void ensureKatex().then(() => { if (live) setDrawn(katexReady()); });
    return () => { live = false; };
  }, []);

  const { picks = {}, answers = {}, asking = {}, left = {}, takenOut = {}, wrote = {} } = session;
  /** The comment line that answers for a table now. */
  const saidOf = (s: Spot) => saidHead(s.said, answers[s.key], !!takenOut[s.key], wrote[s.key]);
  const states = questions.map((q, i) => answersOf(q, spots[i], answers));
  const answerOf = (i: number) => (states[i].isPart ? states[i].one : states[i].given === undefined ? questions[i].answer : states[i].given);
  /** What the source says, as one of the choices. */
  const pickOf = (i: number, answer: string | null): Pick | null => {
    const q = questions[i];
    const option = answer === null ? null : optionFor(q, answer);
    if (answer === null || option) return { value: option?.answer ?? null };
    const head = asked[i] && headOf(answer);
    return q.kind === 'sign' ? { own: answer } : head ? { ticks: head } : null;
  };
  /** How the table of a question is told now, what the picture does not show included. */
  const headNow = (i: number): Head => toldNow(asked[i]!, answers[spots[i][0].key] ?? questions[i].answer ?? undefined).head;
  const isAsked = (i: number) => canEdit && (!!asking[keys[i]] || states[i].isPart || (states[i].given === undefined && questions[i].answer === null && !left[keys[i]]));
  // one that is answered here stays in its place until the next report
  const isOld = (q: OpenQuestion) => q.answer !== null;
  const open = questions.flatMap((q, i) => (isOld(q) ? [] : [i]));
  const old = questions.flatMap((q, i) => (isOld(q) ? [i] : []));
  const shown = session.allAsked ? open : open.slice(0, FIRST);
  const say = (key: string, text: string) => setProblems((p) => ({ ...p, [key]: text }));
  const radioOf = (i: number) => document.querySelector<HTMLElement>(`input[name="${ids}-${i}"]:checked`) ?? document.querySelector<HTMLElement>(`input[name="${ids}-${i}"]`);
  const pick = (key: string, p: Pick) => {
    setProblems(({ [key]: _, ...rest }) => rest);
    change((s) => ({ ...s, picks: { ...s.picks, [key]: p } }));
  };

  const save = async (i: number) => {
    if (writing !== null) return;
    const [q, key] = [questions[i], keys[i]];
    const now = answerOf(i);
    const chosen = picks[key] ?? pickOf(i, now);
    if (chosen && 'value' in chosen && chosen.value === null && now === null) { leave(i); return; }
    if (!chosen) {
      say(key, 'Choose how it should be read first.');
      radioOf(i)?.focus();
      return;
    }
    const wrong = 'own' in chosen ? ownProblem(chosen.own) : null;
    if (wrong) { say(key, wrong); document.getElementById(`${ids}-${i}-own`)?.focus(); return; }
    const value = 'own' in chosen ? ownWords(chosen.own) : 'ticks' in chosen ? headText(withHidden(asked[i]!, chosen.ticks, headNow(i))) : chosen.value;
    if ('ticks' in chosen && value === null) { say(key, TOO_MANY); return; }
    if (q.kind === 'table') { await saveHeads(i, value, 'ticks' in chosen ? chosen.ticks : null); return; }
    // an answer is changed where it stands; one taken out and given again here stands in the main file
    const said = now !== null ? q.said ?? null : null;
    const places = [...new Set([said?.file ?? rootFile, rootFile])];
    let file = places[0];
    setWriting(key);
    setProblems(({ [key]: _, ...rest }) => rest);
    let plan: AnswerPlan | null = null;
    let opened = false;
    for (file of places) {
      plan = null;
      opened = await edit.current(file, (text) => {
        plan = sayPlan(text, q.tex, value, now !== null, said);
        return 'changes' in plan ? plan.changes : null;
      });
      if (!isOpen()) return;
      const got = plan as AnswerPlan | null;
      if (!opened || !got || !('refused' in got) || got.refused !== 'elsewhere') break;
    }
    setWriting(null);
    const p = plan as AnswerPlan | null;
    if (!opened || !p) { say(key, notOpened(file)); return; }
    if ('refused' in p) {
      say(key, p.refused === 'elsewhere' && said
        ? `Nothing was changed: the line ${byHand({ ...q, tex: said.tex }, '').trim()} is no longer in ${said.file}. Make the PDF again to renew the list.`
        : p.refused === 'elsewhere'
          ? `Nothing was changed: ${file} has no line that begins with ${byHand(q, '').trim()}. The answer stands in another file, or for this notation typed another way. Look for !say and change it there.`
          : `${file} has no \\begin{document}, so nothing was changed.${value === null ? '' : ` Write this line above it yourself: ${byHand(q, value)}`}`);
      return;
    }
    settle(i, { [key]: value });
    finish(i, value);
  };
  /** Keeps what was written for the tables `to`, or for the notation; `isAll` false leaves the question open. */
  const settle = (i: number, to: Record<string, string | null>, at: Record<string, Wrote> = {}, isAll = true) => {
    const key = keys[i];
    change((s) => {
      const ticks = { ...s.ticks };
      for (const t of tableIds) if (t.answer in to) delete ticks[t.id];
      const of = <T,>(all: Record<string, T> | undefined) => Object.fromEntries(Object.entries(all ?? {}).filter(([k]) => !(isAll && k === key) && !(k in to)));
      const takenOut = Object.fromEntries(Object.entries(to).flatMap(([k, v]) => (questions[i].kind === 'table' && v === null ? [[k, true as const]] : [])));
      return { ...s, picks: of(s.picks), asking: of(s.asking), left: of(s.left), copied: of(s.copied), ticks, takenOut: { ...s.takenOut, ...takenOut }, wrote: { ...s.wrote, ...at }, answers: { ...s.answers, ...to } };
    });
  };
  const finish = (i: number, value: string | null) => {
    const many = spots[i].length > 1 ? ` for ${spots[i].length} tables` : '';
    onSaid(value === null ? `Answer taken out of the source${many}.` : `Answer added to the source${many}.`);
    goOn(i);
  };
  /** Left open with nothing in the source to take out. */
  const leave = (i: number) => {
    const key = keys[i];
    const without = <T,>(all: Record<string, T> = {}) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== key));
    setProblems(({ [key]: _, ...rest }) => rest);
    change((s) => ({ ...s, picks: without(s.picks), asking: without(s.asking), left: { ...s.left, [key]: true } }));
    onSaid('Left open.');
    goOn(i);
  };
  const goOn = (i: number) => {
    // on to the next one to answer; past the last, to what was just done
    const next = isOld(questions[i]) ? undefined : shown.find((k) => k > i && isAsked(k));
    // the name of a question that closes is another element then
    requestAnimationFrame(() => (next === undefined ? heads.current.get(keys[i]) : radioOf(next))?.focus());
  };

  /** The comment of every table the question stands for; those that cannot be written keep it open. */
  const saveHeads = async (i: number, value: string | null, ticks: Head | null) => {
    const key = keys[i];
    const own = spots[i].map((s, k): { value: string | null; isTooMany: boolean } => {
      // each keeps the heads that its picture does not show
      const t = k > 0 && ticks ? tables[s.table] : undefined;
      const mine = t && ticks ? headText(withHidden(t, ticks, toldNow(t, answers[s.key]).head)) : value;
      return { value: mine, isTooMany: !!t && mine === null };
    });
    const jobs = spots[i].flatMap((s, k) => (own[k].isTooMany ? [] : [{ k, place: s, value: own[k].value, said: saidOf(s) }]));
    setWriting(key);
    setProblems(({ [key]: _, ...rest }) => rest);
    const got = await writeHeads(jobs, (...a) => edit.current(...a), isOpen);
    if (!got) return;
    setWriting(null);
    const to: Record<string, string | null> = {};
    const at: Record<string, Wrote> = {};
    const wrong = new Map<string, string[]>();
    spots[i].forEach((s, k) => {
      const n = jobs.findIndex((j) => j.k === k);
      const r = n < 0 ? { problem: TOO_MANY } : got[n];
      const called = tables[s.table]?.name ?? `${s.file ?? s.said?.file}, line ${s.line ?? s.said?.line}`;
      if ('problem' in r) wrong.set(r.problem, [...wrong.get(r.problem) ?? [], called]);
      else { to[s.key] = own[k].value; at[s.key] = r.wrote; }
    });
    const [done, all] = [Object.keys(to).length, spots[i].length];
    if (done) settle(i, to, at, !wrong.size);
    if (!wrong.size) { finish(i, value); return; }
    if (all === 1) { say(key, [...wrong.keys()][0]); return; }
    const told = [...wrong].map(([problem, names]) => `${names.join('; ')}: ${problem}`).join(' ');
    say(key, `${done ? `${value === null ? 'Answer taken out of the source' : 'Answer added to the source'} for ${done} of ${all} tables. ` : ''}${told}`);
  };

  const askAgain = (i: number) => {
    change((s) => ({ ...s, asking: { ...s.asking, [keys[i]]: true } }));
    requestAnimationFrame(() => radioOf(i)?.focus());
  };

  const showAll = () => {
    change((s) => ({ ...s, allAsked: true }));
    requestAnimationFrame(() => heads.current.get(keys[open[FIRST]])?.focus());
  };

  const entry = (i: number) => {
    const q = questions[i];
    const key = keys[i];
    const called = nameOf(q);
    const answer = answerOf(i);
    const isOpenNow = isAsked(i);
    const { given, has, isPart } = states[i];
    // one of them was given another answer in the list of tables
    const others = answer === null ? 0 : spots[i].filter((s) => { const [t, one, all] = [tables[s.table], headOf(answers[s.key] ?? ''), headOf(answer)]; return !!t && !!one && !!all && !sameHead(shownOf(t, one), shownOf(t, all)); }).length;
    const used = usedText(q);
    const at = q.file && q.line ? `${q.file}, line ${q.line}` : '';
    const isSaid = answer !== null && !!q.said;
    const canWrite = q.kind === 'table' ? spots[i].some((s) => headFile(s, saidOf(s)) !== null) : isSaid ? isSource(q.said!.file) : isTex(rootFile);
    const chosen = picks[key] ?? pickOf(i, answer);
    const now = q.options.find((o) => o.told === q.now || o.answer === q.now);
    const problem = problems[key];
    const name = <h4 ref={(el) => { heads.current.set(key, el); }} tabIndex={-1}><span className="visually-hidden">How to read </span>{q.tex ? <>{q.kind === 'sign' && q.notation !== q.tex ? <span className="access__formula" aria-hidden="true">{q.notation}</span> : <Drawn tex={q.tex} />}<code>{q.tex}</code></> : called}</h4>;
    const place = (
      <p className="access__where">
        {used}{used && '. '}
        {at && <button type="button" className="text-link" onClick={() => onJump(q, { ...q, kind: 'other', graphic: null, nth: 1 })} aria-label={`Go to ${called} in the source: ${at}`} data-testid="accessible-question-jump">{at}</button>}
      </p>
    );
    const option = (id: string, p: Pick, text: string, hint = '') => (
      <label key={id}>
        <input
          type="radio" name={`${ids}-${i}`} disabled={writing === key} data-testid="accessible-reading"
          checked={!!chosen && ('own' in p ? 'own' in chosen : 'ticks' in p ? 'ticks' in chosen : 'value' in chosen && chosen.value === p.value)}
          onChange={() => pick(key, p)}
        />
        <span>{text}{hint && <span className="access__hint"> {hint}</span>}</span>
      </label>
    );
    const own = chosen && 'own' in chosen ? chosen.own : null;
    const table = asked[i];
    const ticks = table && chosen && 'ticks' in chosen ? chosen.ticks : null;
    return (
      <li key={key} className={`access__figure${!isOpenNow && answer !== null ? ' access__figure--done' : ''}`} data-testid="accessible-question" data-state={isOpenNow ? 'open' : answer === null ? 'left' : 'answered'}>
        <div className="access__body">
          {!isOpenNow ? (
            <>
              {name}
              {place}
              {answer !== null
                ? <p className="access__done" data-testid="accessible-answer">{given !== undefined && given !== q.answer ? 'Answer added to the source' : 'Answered in the source'}: {toldOf(q, answer)}{others > 0 && `. ${others} of the tables ${others === 1 ? 'has an answer of its own' : 'have answers of their own'}`}</p>
                : given !== undefined && given !== q.answer
                  ? <p className="access__done" data-testid="accessible-answer">Answer taken out of the source.</p>
                  : (left[key] || q.now) && <p className="access__note" data-testid="accessible-left">{[left[key] && 'Left open', q.now && `Read now as: ${now?.told ?? q.now}`].filter(Boolean).join('. ')}</p>}
              {canEdit && canWrite && (
                <div className="access__acts">
                  <button type="button" className="btn btn--small btn--ghost" onClick={() => askAgain(i)} aria-label={`Change the answer for ${called}`} data-testid="accessible-answer-change">Change</button>
                </div>
              )}
            </>
          ) : !canWrite ? (
            <>
              {name}
              {place}
              <p className="access__note" data-testid="accessible-answer-by-hand">Aldine does not know where to write the answer. {q.kind === 'table' ? spots[i].length > 1 ? 'Write it above the line where each table begins' : 'Write it above the line where the table begins' : 'Write it in the main file, above \\begin{document}'}: <code>{byHand(q, q.options[0]?.answer ?? 'your words')}</code></p>
            </>
          ) : (
            <>
              <fieldset className="access__choice" aria-describedby={problem ? `${ids}-${i}-problem` : undefined}>
                <legend>{name}</legend>
                {place}
                {isPart && <p className="access__note" data-testid="accessible-question-part">{has} of {spots[i].length} tables have an answer.</p>}
                {q.now && !now && <p className="access__note">Read now as: {q.now}</p>}
                {q.options.map((o) => option(o.answer, { value: o.answer }, o.told, o === now ? '(read like this now)' : ''))}
                {q.kind === 'sign' && option('\nown', { own: own ?? '' }, 'Something else')}
                {own !== null && (
                  <input
                    id={`${ids}-${i}-own`} className="input access__own" value={own} maxLength={OWN_MAX} readOnly={writing === key}
                    aria-label={`How to read ${called}, in your own words`} aria-invalid={problem ? true : undefined} aria-describedby={problem ? `${ids}-${i}-problem` : undefined}
                    onChange={(e) => pick(key, { own: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void save(i); } }}
                    data-testid="accessible-own"
                  />
                )}
                {table && option('\nticks', { ticks: ticks ?? headNow(i) }, 'Something else')}
                {table && ticks && (
                  <TablePicture table={table} head={withHidden(table, ticks, headNow(i))} name={called} isHinted busy={writing === key} onTicks={(next) => pick(key, { ticks: next })} />
                )}
                {option('\nopen', { value: null }, 'Leave it open')}
              </fieldset>
              {problem && <p className="field__error access__problem" id={`${ids}-${i}-problem`} role="alert" data-testid="accessible-question-problem">{problem}</p>}
              <div className="access__acts">
                <button type="button" className="btn btn--small" onClick={() => void save(i)} aria-disabled={writing !== null || undefined} aria-label={`Save answer for ${called}`} data-testid="accessible-answer-save">{writing === key ? 'Saving…' : 'Save answer'}</button>
              </div>
            </>
          )}
        </div>
      </li>
    );
  };

  return (
    <section aria-labelledby={`${ids}-title`} data-testid="accessible-questions">
      <h3 id={`${ids}-title`}>Questions about your notation</h3>
      <p className="access__note">
        {canEdit
          ? 'The paper alone does not tell how to read these, and a wrong guess misleads a listener. An answer holds wherever the notation is used. It goes into the source as a comment and does not show on the page.'
          : 'The paper alone does not tell how to read these. You can view this project but not change it, so its authors have to answer.'}
      </p>
      {open.length > 0 && <ul className="access__list">{shown.map(entry)}</ul>}
      {shown.length < open.length && (
        <div className="access__acts">
          <button type="button" className="btn btn--small btn--ghost" onClick={showAll} data-testid="accessible-questions-all">Show {open.length - shown.length} more</button>
        </div>
      )}
      {more > 0 && shown.length === open.length && <p className="access__note access__rest" data-testid="accessible-questions-rest">{more === 1 ? '1 more question is' : `${more.toLocaleString('en-US')} more questions are`} not listed. The ones here matter most.</p>}
      {old.length > 0 && (
        <details className="access__answered" data-testid="accessible-answered">
          <summary>Answered ({old.length})</summary>
          <ul className="access__list">{old.map(entry)}</ul>
        </details>
      )}
    </section>
  );
}
