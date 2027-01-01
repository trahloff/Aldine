import { useEffect, useId, useRef, useState } from 'react';
import type { AccessiblePlace, OpenQuestion } from '../api';
import type { PicturePlace, TextChange } from '../access/describe';
import { byHand, headPlan, nameOf, OWN_MAX, ownProblem, ownWords, sayPlan, toldOf, usedText, type AnswerPlan } from '../access/questions';
import type { AccessibleSession, Pick } from '../access/session';
import { ensureKatex, katexReady, renderMath, UNDRAWN_COLOR } from '../editor/visual/katex';

interface Props {
  questions: OpenQuestion[];
  /** Of each its name in the session (questions.ts questionKeys). */
  keys: string[];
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
export default function AccessibleQuestions({ questions, keys, more, rootFile, canEdit, session, change, writing, setWriting, isOpen, onEdit, onJump, onSaid }: Props) {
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

  const { picks = {}, answers = {}, asking = {} } = session;
  const answerOf = (i: number) => (keys[i] in answers ? answers[keys[i]] : questions[i].answer);
  /** What the source says, as one of the choices. */
  const pickOf = (q: OpenQuestion, answer: string | null): Pick | null =>
    (answer === null || q.options.some((o) => o.answer === answer) ? { value: answer } : q.kind === 'sign' ? { own: answer } : null);
  const isAsked = (i: number) => canEdit && (!!asking[keys[i]] || !(keys[i] in answers || questions[i].answer !== null));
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
    const chosen = picks[key] ?? pickOf(q, now);
    if (!chosen || ('value' in chosen && chosen.value === null && now === null)) {
      say(key, 'Choose how it should be read first.');
      radioOf(i)?.focus();
      return;
    }
    const wrong = 'own' in chosen ? ownProblem(chosen.own) : null;
    if (wrong) { say(key, wrong); document.getElementById(`${ids}-${i}-own`)?.focus(); return; }
    const value = 'own' in chosen ? ownWords(chosen.own) : chosen.value;
    // an answer is changed where it stands; one taken out and given again here stands in the main file
    const said = now !== null ? q.said ?? null : null;
    const places = q.kind === 'table' ? [q.source === null && said ? said.file : q.file!] : [...new Set([said?.file ?? rootFile, rootFile])];
    let file = places[0];
    setWriting(key);
    setProblems(({ [key]: _, ...rest }) => rest);
    let plan: AnswerPlan | null = null;
    let opened = false;
    for (file of places) {
      plan = null;
      opened = await edit.current(file, (text) => {
        plan = q.kind === 'table' ? headPlan(text, q, value, said) : sayPlan(text, q.tex, value, now !== null, said);
        return 'changes' in plan ? plan.changes : null;
      });
      if (!isOpen()) return;
      const got = plan as AnswerPlan | null;
      if (!opened || !got || !('refused' in got) || got.refused !== 'elsewhere') break;
    }
    setWriting(null);
    const p = plan as AnswerPlan | null;
    if (!opened || !p) { say(key, `${file} did not open for editing, so nothing was changed. Try again.`); return; }
    if ('refused' in p) {
      say(key, p.refused === 'gone'
        ? `This table is no longer in ${file}. Make the PDF again to renew the list.`
        : p.refused === 'elsewhere' && said
          ? `Nothing was changed: the line ${byHand({ ...q, tex: said.tex }, '').trim()} is no longer in ${said.file}. Make the PDF again to renew the list.`
          : p.refused === 'elsewhere'
            ? `Nothing was changed: ${file} has no line that begins with ${byHand(q, '').trim()}. The answer stands in another file, or for this notation typed another way. Look for !say and change it there.`
            : `${file} has no \\begin{document}, so nothing was changed.${value === null ? '' : ` Write this line above it yourself: ${byHand(q, value)}`}`);
      return;
    }
    change((s) => {
      const { [key]: _, ...rest } = s.picks ?? {};
      const { [key]: __, ...others } = s.asking ?? {};
      return { ...s, picks: rest, asking: others, answers: { ...s.answers, [key]: value } };
    });
    onSaid(value === null ? 'Answer taken out of the source.' : 'Answer added to the source.');
    // on to the next one to answer; past the last, to what was just done
    const next = isOld(q) ? undefined : shown.find((k) => k > i && isAsked(k));
    (next === undefined ? heads.current.get(key) : radioOf(next))?.focus();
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
    const used = usedText(q);
    const at = q.file && q.line ? `${q.file}, line ${q.line}` : '';
    const isSaid = answer !== null && !!q.said;
    const canWrite = q.kind === 'table' && q.source !== null ? !!q.file && !!q.line && isTex(q.file) : isSaid ? isSource(q.said!.file) : q.kind !== 'table' && isTex(rootFile);
    const chosen = picks[key] ?? pickOf(q, answer);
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
          checked={!!chosen && ('own' in p ? 'own' in chosen : 'value' in chosen && chosen.value === p.value)}
          onChange={() => pick(key, p)}
        />
        <span>{text}{hint && <span className="access__hint"> {hint}</span>}</span>
      </label>
    );
    const own = chosen && 'own' in chosen ? chosen.own : null;
    return (
      <li key={key} className={`access__figure${!isOpenNow && answer !== null ? ' access__figure--done' : ''}`} data-testid="accessible-question" data-state={isOpenNow ? 'open' : answer === null ? 'left' : 'answered'}>
        <div className="access__body">
          {!isOpenNow ? (
            <>
              {name}
              {place}
              {answer !== null
                ? <p className="access__done" data-testid="accessible-answer">{key in answers && answers[key] !== q.answer ? 'Answer added to the source' : 'Answered in the source'}: {toldOf(q, answer)}</p>
                : key in answers && answers[key] !== q.answer
                  ? <p className="access__done" data-testid="accessible-answer">Answer taken out of the source.</p>
                  : q.now && <p className="access__note">Read now as: {now?.told ?? q.now}</p>}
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
              <p className="access__note" data-testid="accessible-answer-by-hand">Aldine does not know where to write the answer. {q.kind === 'table' ? 'Write it above the line where the table begins' : 'Write it in the main file, above \\begin{document}'}: <code>{byHand(q, q.options[0]?.answer ?? 'your words')}</code></p>
            </>
          ) : (
            <>
              <fieldset className="access__choice" aria-describedby={problem ? `${ids}-${i}-problem` : undefined}>
                <legend>{name}</legend>
                {place}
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
