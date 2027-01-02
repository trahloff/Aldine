import { createElement, memo, startTransition, useCallback, useEffect, useId, useMemo, useReducer, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { api, type AccessiblePlace, type AccessibleReport } from '../api';
import { entriesOf, findHeard, isRest, lineOf, paperInTurns, placeAt, sourceQueries, spokenText, type Entry, type Look, type Paper, type Place, type Run } from '../access/reader';
import { isLocal, RATES, Speaker, voicesFor } from '../access/speaker';
import { safeStorage } from '../util/safeStorage';
import { IconChevronLeft, IconChevronRight, IconPause, IconPlay, IconToSource } from './Icons';
import Modal from './Modal';
import Segmented from './Segmented';

interface Props {
  projectId: string;
  branch: string;
  /** The web page made with the accessible PDF. */
  url: string;
  /** Of the same run: it knows the lines of tables and of figures without a description. */
  report?: AccessibleReport | null;
  onClose(): void;
  /** Goes to a place in the source; without it there is no such button. */
  onJump?(place: AccessiblePlace): void;
}

const RATE_KEY = 'aldine.reader.rate';
const VOICES_KEY = 'aldine.reader.voices';
/** Some browsers know their voices only after a while. */
const VOICES_MS = 1500;
/** One browser has one voice at a time: a tab that begins says so to the others. */
const TABS = 'aldine.reader';
const GROUP = { places: 30, pieces: 120 };
/** Rows of a table shown at once. */
const MAX_ROWS = 100;
const MAX_ENTRIES = 150;

type Kind = 'headings' | 'formulas' | 'tables' | 'figures';
const KINDS: Array<{ value: Kind; label: string; one: string; none: string }> = [
  { value: 'headings', label: 'Headings', one: 'heading', none: 'This paper has no headings.' },
  { value: 'formulas', label: 'Formulas', one: 'formula', none: 'This paper has no formulas.' },
  { value: 'tables', label: 'Tables', one: 'table', none: 'This paper has no tables.' },
  { value: 'figures', label: 'Figures', one: 'figure', none: 'This paper has no figures that are read.' },
];
const GONE = 'It is no longer on the server.';
const languageName = (lang: string) => { try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(lang.split(/[-_]/)[0]) ?? lang; } catch { return lang; } };
const rateKept = () => { const n = Number(safeStorage.get(RATE_KEY)); return (RATES as readonly number[]).includes(n) ? n : 1; };
const isRecord = (v: unknown): v is Record<string, string> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A formula as it is printed, built from the elements reader.ts let through. */
const drawn = (look: Look | string, key?: number): ReactNode => (typeof look === 'string' ? look : createElement(look.tag, { key, ...look.attributes }, ...look.kids.map(drawn)));
function Printed({ look, src }: Pick<Run, 'look' | 'src'>) {
  return <span className="reader__look" aria-hidden="true">{src ? <img src={src} alt="" loading="lazy" /> : look && drawn(look)}</span>;
}

const RunView = memo(function RunView({ run, isNow, isRoleHidden }: { run: Run; isNow: boolean; isRoleHidden?: boolean }) {
  if (run.kind === 'text') return <>{run.text}</>;
  if (run.kind === 'role') return <><span className="reader__role" aria-hidden={isRoleHidden || undefined}>{run.text.replace(/\.?\s*$/, '')}</span> </>;
  if (run.kind === 'picture') return <span className="reader__small">{run.src && <img src={run.src} alt="" />}<span className="reader__said">{run.text}</span></span>;
  if (run.kind === 'words') return <> <span className="reader__said" data-now={isNow || undefined}>{run.text.trim()}</span>{/\s$/.test(run.text) && ' '}</>;
  const isPrinted = !!run.src || !!run.look;
  return (
    <span className={`reader__math${run.display ? ' reader__math--line' : ''}${run.display && isRest(run) ? ' reader__math--rest' : ''}`} data-now={isNow || undefined} data-testid="reader-formula">
      {isPrinted && <><Printed look={run.look} src={run.src} /> </>}
      <span className="reader__words">{run.text.trim()}</span>
    </span>
  );
});

function Pieces({ paper, place, at, run, isRoleHidden }: { paper: Paper; place: Place; at: number; run: number; isRoleHidden?: boolean }) {
  return paper.pieces.slice(place.from, place.from + place.count).map((p, k) => {
    const i = place.from + k;
    return (
      <span key={i} className="reader__piece" data-piece={i} data-now={i === at || undefined} lang={p.lang === paper.lang ? undefined : p.lang}>
        {p.runs.map((r, n) => <RunView key={n} run={r} isNow={i === at && n === run} isRoleHidden={isRoleHidden} />)}
      </span>
    );
  });
}

/** A table with the names a cell is heard with, for the cell that is spoken or pointed at. */
function TableView({ paper, place, at }: { paper: Paper; place: Place; at: number }) {
  const { rows } = place.table!;
  const cells = useMemo(() => rows.flat(), [rows]);
  const [pointed, setPointed] = useState<number | null>(null);
  const [isWhole, setIsWhole] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const now = paper.pieces[at]?.cell;
  const sample = useMemo(() => { const n = cells.findIndex((c) => c.names.length > 0); return n < 0 ? cells.findIndex((c) => c.piece !== null) : n; }, [cells]);
  const shown = cells[pointed ?? now ?? sample];
  const last = isWhole ? rows.length : Math.max(MAX_ROWS, (now === undefined ? 0 : cells[now].row) + 20);
  let n = -1;
  return (
    <>
      <p className="reader__line"><Pieces paper={paper} place={{ ...place, count: 1 }} at={at} run={-1} isRoleHidden /></p>
      <div ref={box} className="reader__table" tabIndex={0} role="group" aria-label="Table" onMouseLeave={() => setPointed(null)}>
        <table>
          <tbody>
            {rows.slice(0, last).map((row, r) => (
              <tr key={r}>
                {row.map((c) => {
                  const own = ++n;
                  const inner = c.runs.map((x, k) => <RunView key={k} run={x} isNow={false} />);
                  const how = { rowSpan: c.rows > 1 ? c.rows : undefined, colSpan: c.columns > 1 ? c.columns : undefined, 'data-piece': c.piece ?? undefined, 'data-now': own === now || undefined, onMouseEnter: () => { if (c.piece !== null) setPointed(own); } };
                  return c.isHead ? <th key={own} scope={c.column === 0 && c.row > 0 ? 'row' : 'col'} {...how}>{inner}</th> : <td key={own} {...how}>{inner}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {last < rows.length && <p className="reader__more"><button type="button" className="btn btn--small" onClick={() => { box.current?.focus({ preventScroll: true }); setIsWhole(true); }} data-testid="reader-rows">Show all {rows.length.toLocaleString('en-US')} rows</button></p>}
      {shown && (
        <p className="reader__heard" data-testid="reader-heard">
          This cell is heard as: {shown.names.length > 0 && <span className="reader__role">{shown.names.join(', ')}:</span>} {shown.runs.map((x, k) => <RunView key={k} run={x} isNow={false} />)}
        </p>
      )}
    </>
  );
}

const PlaceView = memo(function PlaceView({ paper, index, at, run }: { paper: Paper; index: number; at: number; run: number }) {
  const place = paper.places[index];
  const style = place.depth ? { marginInlineStart: `${Math.min(place.depth, 6) * 20}px` } : undefined;
  const pieces = <Pieces paper={paper} place={place} at={at} run={run} isRoleHidden={place.kind === 'heading'} />;
  const common = { className: `reader__place reader__place--${place.kind}`, style, dir: 'auto', 'data-place': index };
  if (place.kind === 'heading') return <div role="heading" aria-level={place.level! + 2} data-level={Math.min(place.level!, 4)} {...common}>{pieces}</div>;
  if (place.kind === 'table') return <div {...common}><TableView paper={paper} place={place} at={at} /></div>;
  if (place.kind === 'figure') {
    return (
      <div {...common} data-undescribed={place.isUndescribed || undefined} data-testid="reader-figure">
        {place.src && <img src={place.src} alt="" loading="lazy" />}
        <p>{pieces}{place.isUndescribed && <span className="reader__warn">Nobody has described this picture yet. A listener gets no more than this.</span>}</p>
      </div>
    );
  }
  if (place.kind === 'code') return <pre {...common}>{pieces}</pre>;
  return <p {...common}>{pieces}</p>;
});

const Group = memo(function Group({ paper, from, to, at, run }: { paper: Paper; from: number; to: number; at: number; run: number }) {
  return (
    <div className="reader__group">
      {paper.places.slice(from, to).map((p, k) => {
        const isHere = at >= p.from && at < p.from + p.count;
        return <PlaceView key={from + k} paper={paper} index={from + k} at={isHere ? at : -1} run={isHere ? run : -1} />;
      })}
    </div>
  );
});

/** Where each group of places begins, and where the last ends. */
function groupsOf({ places }: Paper): number[] {
  const starts = [0];
  let pieces = 0;
  places.forEach((p, i) => {
    if (i > starts.at(-1)! && (i - starts.at(-1)! >= GROUP.places || pieces + p.count > GROUP.pieces)) { starts.push(i); pieces = 0; }
    pieces += p.count;
  });
  return [...starts, places.length];
}

/** "How it is read aloud": the paper as a screen reader gets it, to read, to hear and to look for what is read wrong. */
export default function AccessibleReader({ projectId, branch, url, report = null, onClose, onJump }: Props) {
  const [paper, setPaper] = useState<Paper | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const gone = new AbortController();
    void (async () => {
      try {
        const answer = await fetch(url, { signal: gone.signal });
        if (!answer.ok) throw new Error(answer.status === 404 ? GONE : `The paper could not be loaded (${answer.status}). Close this and try again.`);
        // inert: a parsed document runs no script and loads nothing
        const read = await paperInTurns(new DOMParser().parseFromString(await answer.text(), 'text/html'), () => gone.signal.aborted);
        if (read && !gone.signal.aborted) { if (read.pieces.length) setPaper(read); else setError('There is no text in this paper that could be read aloud.'); }
      } catch (err) { if (!gone.signal.aborted) setError(err instanceof TypeError ? 'The paper could not be loaded. Look at your connection and try again.' : err instanceof Error ? err.message : String(err)); }
    })();
    return () => gone.abort();
  }, [url]);
  // the page may go to another branch under it, whose text is another
  const [own] = useState(JSON.stringify([projectId, branch]));
  const isOther = own !== JSON.stringify([projectId, branch]);
  useEffect(() => { if (isOther) onClose(); });
  if (isOther) return null;
  return createPortal(
    <Modal onClose={onClose} label="How it is read aloud" title="How it is read aloud" className="modal--reader" initialFocus="panel" testId="accessible-reader" closeTestId="reader-close">
      <p className="reader__intro">This is what your accessible PDF gives a screen reader: formulas in words, table cells with their names. Real screen readers differ a little in wording, and in when they read a note.</p>
      {error ? <p className="field__error" role="alert" data-testid="reader-error">{error}{error === GONE && (onJump ? ' Close this and make the accessible PDF again.' : ' Someone who can typeset this paper has to make it again.')}</p>
        : paper ? <Reader paper={paper} projectId={projectId} branch={branch} report={report} onJump={onJump} />
          : <p className="reader__note" role="status">Getting the paper.</p>}
    </Modal>,
    document.body,
  );
}

function Reader({ paper, projectId, branch, report, onJump }: { paper: Paper } & Pick<Props, 'projectId' | 'branch' | 'report' | 'onJump'>) {
  const ids = useId();
  const pane = useRef<HTMLDivElement>(null);
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [isSettled, setIsSettled] = useState(false);
  const [kind, setKind] = useState<Kind>('headings');
  const [query, setQuery] = useState('');
  const [isListOpen, setIsListOpen] = useState(false);
  const [more, setMore] = useState(1);
  const [said, setSaid] = useState('');
  /** The sentence somebody stepped to while nothing is spoken: no voice says it, and focus stays on what was pressed. */
  const [step, setStep] = useState<{ text: string; lang: string; n: number } | null>(null);
  /** Makes each step new, also to a sentence with the same words. */
  const steps = useRef(0);
  const playButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [isLooking, setIsLooking] = useState(false);
  const isHere = useRef(true);

  // ---- voices
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window ? window.speechSynthesis : null;
  const [tabs, setTabs] = useState<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(TABS);
    setTabs(channel);
    return () => channel.close();
  }, []);
  const speaker = useMemo(() => {
    const silent = { getVoices: () => [], speak: () => {}, cancel: () => {}, resume: () => {}, speaking: false };
    const s = new Speaker(paper.pieces, synth ?? silent, (text) => new SpeechSynthesisUtterance(text), changed, tabs);
    s.rate = rateKept();
    return s;
  }, [paper, synth, tabs]);
  useEffect(() => {
    isHere.current = true;
    const close = speaker.open();
    const stop = () => speaker.pause();
    window.addEventListener('pagehide', stop);
    return () => { isHere.current = false; window.removeEventListener('pagehide', stop); close(); };
  }, [speaker]);
  useEffect(() => {
    if (!synth) { setIsSettled(true); return; }
    const look = () => { const all = synth.getVoices(); setVoices(all); if (all.length) setIsSettled(true); };
    look();
    const timer = setTimeout(() => { look(); setIsSettled(true); }, VOICES_MS);
    synth.addEventListener?.('voiceschanged', look);
    return () => { clearTimeout(timer); synth.removeEventListener?.('voiceschanged', look); };
  }, [synth]);
  const offered = useMemo(() => voicesFor(voices, paper.lang), [voices, paper.lang]);
  const language = paper.lang.split(/[-_]/)[0].toLowerCase();
  useEffect(() => {
    if (speaker.voice && offered.includes(speaker.voice)) return;
    const kept = safeStorage.getJSON(VOICES_KEY, {}, isRecord)[language];
    speaker.set({ voice: offered.find((v) => v.voiceURI === kept) ?? offered[0] ?? null });
    changed();
  }, [offered, speaker, language]);
  const choose = (uri: string) => {
    speaker.set({ voice: offered.find((v) => v.voiceURI === uri) ?? null });
    safeStorage.setJSON(VOICES_KEY, { ...safeStorage.getJSON(VOICES_KEY, {}, isRecord), [language]: uri });
    changed();
  };
  const note = !isSettled ? '' : !voices.length ? 'This browser has no voices, so nothing is spoken here. The text shows what is read.'
    : !offered.length ? `This browser has no voice for ${languageName(paper.lang)}, so nothing is spoken here. The text shows what is read. You can add a voice in the settings of your system.`
      : speaker.stopped === 'elsewhere' ? 'Another tab began to read aloud, so this one paused.'
      : speaker.stopped ? 'The browser did not begin to speak. Another page may be speaking: stop it there and press Play again, or choose another voice.'
        : speaker.voice && !isLocal(speaker.voice) ? `${offered.some(isLocal) ? 'This is an online voice' : `There is only an online voice for ${languageName(paper.lang)}`}: when you press Play, your browser sends the text to the maker of the voice.` : '';

  // ---- the text, in groups: those below the first come one by one, and the one somebody jumps to at once
  const groups = useMemo(() => groupsOf(paper), [paper]);
  const [ready, setReady] = useState(1);
  const [early, setEarly] = useState<number[]>([]);
  useEffect(() => {
    if (ready >= groups.length - 1) return;
    const timer = setTimeout(() => startTransition(() => setReady((n) => n + 1)), 16);
    return () => clearTimeout(timer);
  }, [ready, groups]);
  const { at, run } = speaker;
  const place = placeAt(paper, at);
  const group = groups.findIndex((n) => n > place) - 1;
  const isThere = group < ready || early.includes(group);
  useEffect(() => { if (!isThere) setEarly((all) => [...all, group]); }, [isThere, group]);

  /** The text follows the voice until somebody scrolls away. */
  const follows = useRef(true);
  const moved = useRef(at);
  const isFirst = useRef(true);
  useEffect(() => {
    if (isFirst.current) { isFirst.current = false; return; }
    if (!isThere || !follows.current) return;
    const isNear = Math.abs(at - moved.current) < 3;
    moved.current = at;
    let frame = 0;
    const show = (again: number) => {
      const box = pane.current;
      const el = box?.querySelector('[data-now]');
      if (!box || !el) return;
      const [outer, inner] = [box.getBoundingClientRect(), el.getBoundingClientRect()];
      if (inner.top >= outer.top + 8 && inner.bottom <= outer.top + outer.height * 0.8) return;
      const isSmooth = isNear && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollTo({ top: box.scrollTop + inner.top - outer.top - outer.height * 0.2, behavior: isSmooth ? 'smooth' : 'instant' });
      // what lay outside the view had a guessed height until now
      if (!isSmooth && again) frame = requestAnimationFrame(() => show(again - 1));
    };
    show(4);
    return () => cancelAnimationFrame(frame);
  }, [at, isThere]);

  // ---- focus
  /** The piece that gets focus once it is on the page: its group may come later. */
  const wanted = useRef<number | null>(null);
  useEffect(() => {
    if (wanted.current === null || !isThere) return;
    const { from, kind: what } = paper.places[placeAt(paper, wanted.current)];
    const piece = pane.current?.querySelector<HTMLElement>(`[data-piece="${wanted.current}"]`);
    // a heading says its level only as a whole
    const el = what === 'heading' && from === wanted.current ? piece?.closest<HTMLElement>('[data-place]') : piece;
    wanted.current = null;
    if (!el) return;
    el.tabIndex = -1;
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
    el.focus({ preventScroll: true });
  });
  // a control that goes away takes focus with it: the voices of the browser may change at any time
  const focused = useRef<Element | null>(null);
  useEffect(() => {
    if (focused.current && !focused.current.isConnected && document.activeElement === document.body) playButton.current?.focus({ preventScroll: true });
  });

  // ---- commands
  const go = useCallback((to: number, isPlay = false) => {
    follows.current = true;
    setSaid('');
    setStep(null);
    if (isPlay && speaker.voice) speaker.play(to); else speaker.move(to);
  }, [speaker]);
  const stepTo = (to: number) => {
    if (to < 0 || to >= paper.pieces.length) return;
    go(to);
    const piece = paper.pieces[to];
    if (!speaker.isPlaying) setStep({ text: spokenText(piece), lang: piece.lang, n: ++steps.current });
  };
  const toggle = () => { if (!speaker.voice) return; follows.current = true; setStep(null); if (speaker.isPlaying) speaker.pause(); else speaker.play(at === paper.pieces.length - 1 ? 0 : at); };
  const press = (e: MouseEvent) => {
    const el = (e.target as Element).closest('[data-piece]');
    // selecting words to copy is no wish to hear them
    if (!el || (e.target as Element).closest('button, a') || !window.getSelection()?.isCollapsed) return;
    go(Number(el.getAttribute('data-piece')), true);
  };
  const entries = useMemo(() => entriesOf(paper), [paper]);
  const jumps: Record<string, (i: number) => boolean> = {
    h: (i) => paper.places[placeAt(paper, i)].kind === 'heading' && paper.places[placeAt(paper, i)].from === i,
    t: (i) => paper.places[placeAt(paper, i)].kind === 'table' && paper.places[placeAt(paper, i)].from === i,
    g: (i) => paper.places[placeAt(paper, i)].kind === 'figure' && paper.places[placeAt(paper, i)].from === i,
    f: (i) => paper.pieces[i].runs.some((r) => r.kind === 'math' && (!!r.look || !!r.src)),
  };
  const keys = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest('button, a, input, select')) return;
    const key = e.key.toLowerCase();
    if (key === ' ') { if (speaker.voice) toggle(); } else if (key === 'arrowright') stepTo(at + 1);
    else if (key === 'arrowleft') stepTo(at - 1);
    else if (Object.hasOwn(jumps, key)) {
      const step = e.shiftKey ? -1 : 1;
      for (let i = at + step; i >= 0 && i < paper.pieces.length; i += step) if (jumps[key](i)) { stepTo(i); break; }
    } else return;
    e.preventDefault();
  };
  const toSource = async () => {
    if (isLooking) return;
    setSaid('');
    const known = lineOf(paper, place, report ?? null);
    if (known) { onJump!({ ...known, page: null }); return; }
    setIsLooking(true);
    try {
      for (const q of sourceQueries(paper, at)) {
        const { files, total, truncated } = await api.search(projectId, branch, q);
        if (!isHere.current) return;
        if (total === 1 && !truncated) { onJump!({ file: files[0].path, line: files[0].matches[0].line, page: null }); return; }
      }
      setSaid('Aldine did not find this place in the source. Try the sentence before or after it.');
    } catch (err) { if (isHere.current) setSaid(`The source could not be searched: ${err instanceof Error ? err.message : String(err)}`); } finally { if (isHere.current) setIsLooking(false); }
  };

  // ---- the list
  const { found, total } = useMemo(() => findHeard(paper, query), [paper, query]);
  const isSearch = !!query.trim();
  const listed = entries[kind];
  const about = KINDS.find((k) => k.value === kind)!;
  const count = kind === 'formulas'
    ? `${listed.length.toLocaleString('en-US')} different ${listed.length === 1 ? 'formula' : 'formulas'}${entries.single ? '. Single letters and numbers are left out' : ''}.`
    : `${listed.length.toLocaleString('en-US')} ${listed.length === 1 ? about.one : `${about.one}s`}${kind === 'figures' && listed.some((f) => f.isUndescribed) ? `, ${listed.filter((f) => f.isUndescribed).length} without a description` : ''}.`;
  const pick = (piece: number) => {
    go(piece);
    setIsListOpen(false);
    // while it speaks the voice says what was chosen, and a screen reader that reads it too would talk over it
    if (!speaker.isPlaying) wanted.current = piece;
    // on a narrow screen the list closes
    else if (isListOpen) playButton.current?.focus({ preventScroll: true });
  };
  const showMore = () => {
    const first = more * MAX_ENTRIES;
    setMore(more + 1);
    requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>('button')[first]?.focus());
  };
  const entry = (e: Entry) => (
    <li key={e.piece + e.text}>
      <button type="button" className="reader__entry" data-level={kind === 'headings' ? Math.min(e.level!, 5) : undefined} aria-current={(kind === 'formulas' ? e.piece === at : e.place === place) || undefined} onClick={() => pick(e.piece)} data-testid="reader-entry">
        {kind === 'formulas' ? <><Printed look={e.look} src={e.src} /><span className="reader__words">{e.text}</span>{e.times! > 1 && <span className="reader__times"> {e.times} times</span>}</> : <span className={e.isUndescribed ? 'reader__warn' : undefined}>{e.text}</span>}
      </button>
    </li>
  );

  return (
    <div className="reader" onFocus={(e) => { focused.current = e.target; }}>
      <div className="reader__bar" role="group" aria-label="Read aloud">
        <button ref={playButton} type="button" className="btn btn--primary reader__play" onClick={toggle} aria-disabled={!speaker.voice || undefined} data-testid="reader-play">{speaker.isPlaying ? <IconPause /> : <IconPlay />}{speaker.isPlaying ? 'Pause' : 'Play'}</button>
        <button type="button" className="btn btn--icon" onClick={() => stepTo(at - 1)} aria-disabled={at === 0 || undefined} aria-label="Previous sentence" data-tip="Previous sentence" data-testid="reader-previous"><IconChevronLeft /></button>
        <button type="button" className="btn btn--icon" onClick={() => stepTo(at + 1)} aria-disabled={at === paper.pieces.length - 1 || undefined} aria-label="Next sentence" data-tip="Next sentence" data-testid="reader-next"><IconChevronRight /></button>
        {offered.length > 0 && (
          <>
            <label className="reader__choice"><span className="reader__label">Speed</span>
              <select className="input" value={speaker.rate} onChange={(e) => { const rate = Number(e.target.value); safeStorage.set(RATE_KEY, String(rate)); speaker.set({ rate }); changed(); }} data-testid="reader-rate">
                {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
              </select>
            </label>
            <label className="reader__choice reader__choice--voice"><span className="reader__label">Voice</span>
              <select className="input" value={speaker.voice?.voiceURI ?? ''} onChange={(e) => choose(e.target.value)} data-testid="reader-voice">
                {offered.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}{isLocal(v) ? '' : ' (online)'}</option>)}
              </select>
            </label>
          </>
        )}
        <span className="reader__gap" />
        {onJump && <button type="button" className="btn" onClick={() => void toSource()} aria-disabled={isLooking || undefined} data-testid="reader-source"><IconToSource />Show in source</button>}
        <button type="button" className="btn reader__jump" onClick={() => setIsListOpen(!isListOpen)} aria-expanded={isListOpen} aria-controls={`${ids}-list`} data-testid="reader-list-open">{isListOpen ? 'Back to the text' : 'Jump to…'}</button>
      </div>
      <div role={speaker.isPlaying ? undefined : 'status'} className="reader__status" data-testid="reader-status">{[said, note].filter(Boolean).map((t) => <p key={t} className="reader__note">{t}</p>)}</div>
      <div role={speaker.isPlaying ? undefined : 'status'} className="visually-hidden" data-testid="reader-step">{step && !speaker.isPlaying && <p key={step.n} lang={step.lang}>{step.text}</p>}</div>
      <div className="reader__panes" data-list={isListOpen ? 'open' : undefined}>
        <div className="reader__side" id={`${ids}-list`} role="group" aria-label="Jump to">
          <input
            type="search" className="input" value={query} placeholder="Search what is heard" aria-label="Search what is heard"
            onChange={(e) => { setQuery(e.target.value); setMore(1); }} onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} data-testid="reader-search"
          />
          {!isSearch && <Segmented value={kind} options={KINDS.map(({ value, label }) => ({ value, label, testId: `reader-${value}` }))} onChange={(k) => { setKind(k); setMore(1); }} label="List" className="reader__kinds" />}
          <p className="reader__count" role={isSearch && !speaker.isPlaying ? 'status' : undefined} data-testid="reader-count">{isSearch ? total ? `${total.toLocaleString('en-US')} ${total === 1 ? 'sentence' : 'sentences'}${total > found.length ? `, the first ${found.length} here` : ''}.` : 'Nothing that is heard has these words.' : listed.length ? count : about.none}</p>
          <ul ref={list} className="reader__list">
            {isSearch
              ? found.map((f) => <li key={f.piece}><button type="button" className="reader__entry" aria-current={f.piece === at || undefined} onClick={() => pick(f.piece)} data-testid="reader-found">{f.before}<mark>{f.hit}</mark>{f.after}</button></li>)
              : listed.slice(0, more * MAX_ENTRIES).map(entry)}
          </ul>
          {!isSearch && listed.length > more * MAX_ENTRIES && <button type="button" className="btn btn--small" onClick={showMore}>Show more</button>}
        </div>
        <div
          ref={pane} className="reader__text" tabIndex={0} role="region" aria-label="The paper as it is read" aria-describedby={`${ids}-keys`} lang={paper.lang}
          onClick={press} onKeyDown={keys} onWheel={() => { follows.current = false; }} onTouchMove={() => { follows.current = false; }} data-testid="reader-text" data-all={ready >= groups.length - 1 || undefined}
        >
          {groups.slice(0, -1).map((from, g) => (g < ready || early.includes(g)
            ? <Group key={from} paper={paper} from={from} to={groups[g + 1]} at={at >= paper.places[from].from && g === group ? at : -1} run={g === group ? run : -1} />
            : <div key={from} style={{ height: `${(groups[g + 1] - from) * 90}px` }} />))}
        </div>
      </div>
      <p className="reader__note reader__keys" id={`${ids}-keys`}>{speaker.voice ? 'Press a sentence to hear it from there. ' : ''}In the text, {speaker.voice ? 'Space plays and pauses, ' : ''}the left and right arrows go sentence by sentence, and H, F, T and G go to the next heading, formula, table and figure, with Shift to the one before.</p>
    </div>
  );
}
