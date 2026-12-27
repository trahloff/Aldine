import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useAuth } from '../components/Auth';
import { holdToasts, useToast } from '../components/Toast';
import { dialogIsOpen, onDialogs } from '../util/dialogs';
import { chordFor, formatChord } from '../util/shortcuts';
import { NO_AREAS, area, connector, isBig, meets, placeCard, ringBox, type Areas, type Box } from './place';
import { STOPS, TEXT, fill, hiddenText, offerText, orList, type TourStop, type TourTarget } from './steps';
import { keepTour, readTour, setResume, TOUR_VERSION, type TourActions, type TourContext, type TourPart, type TourRecord } from './state';
import './tour.css';

export interface TourProps {
  mode: 'offer' | 'run';
  part: TourPart;
  ctx: TourContext;
  actions?: TourActions;
  /** The tour is gone from the screen, answered or not. */
  onClose(): void;
}

const shortcut = (id: Parameters<typeof chordFor>[0]) => formatChord(chordFor(id));

type Answer = 'done' | 'skipped';
interface PartProps extends TourProps {
  /** 'done': this part was finished; 'skipped': the whole tour was hidden. */
  onAnswer(answer: Answer): void;
}

/** Records an answer in this browser (this tab for a guest) and on the account,
 *  and says where a hidden tour is found again. */
function useAnswer({ part, ctx }: TourProps): (answer: Answer) => void {
  const { authEnabled, user, guest, setUser } = useAuth();
  const asGuest = !!guest && !user;
  const toast = useToast();
  return (answer) => {
    if (answer === 'skipped') toast(fill(hiddenText(ctx, part), { palette: shortcut('palette') }));
    const prev = readTour(user, asGuest);
    const patch: Partial<TourRecord> = answer === 'skipped'
      ? { home: prev?.home === 'done' ? 'done' : 'skipped', editor: prev?.editor === 'done' ? 'done' : 'skipped' }
      : part === 'home' ? { home: 'done' } : { editor: 'done' };
    // the editor part follows the Home part when a project opens in this tab
    setResume(answer === 'done' && part === 'home');
    const rec: TourRecord = { version: TOUR_VERSION, home: prev?.home ?? null, editor: prev?.editor ?? null, ...patch, at: new Date().toISOString() };
    if (!(authEnabled && user)) { keepTour(rec, asGuest); return; }
    keepTour({ ...rec, pending: true, base: user.tour?.at ?? null }, false);
    void api.saveTour(rec).then((r) => {
      setUser(r.user);
      if (r.user.tour) keepTour(r.user.tour, false);
    }).catch(() => { /* this browser's copy holds until the account changes elsewhere */ });
  };
}

/** What a large target holds, which its card keeps clear of: its items, headings and controls. */
const INSIDE = 'li, h2, h3, a[href], button, input, select, textarea, [role="button"], [role="option"], [tabindex]:not([tabindex="-1"])';

/** What the card weighs where it goes: a change in the size of any of them places it again. */
const AREA = {
  text: '.pane--editor:not(.pane--away) .cm-scroller',
  sidebar: '[data-testid="sidebar"]',
  pdf: '[data-testid="preview"]',
  pdfHead: '[data-testid="preview"] > .pane__header',
  toolbar: 'header.toolbar',
  homeBar: '[data-testid="home-bar"]',
};

/** A stop with its target on screen, and what the stop says there. */
interface Found { stop: TourStop; el: HTMLElement; target: TourTarget }

/** A target missing for this long is passed over. */
const GONE_MS = 300;

/** On screen and drawn: not in a hidden pane, a closed sidebar or an inert subtree. */
function onScreen(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.closest('[hidden], [inert], .pane--away, .sidebar--hidden')) return false;
  if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true } as CheckVisibilityOptions)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });

const boxOf = (el: Element): Box => {
  const { left, top, right, bottom } = el.getBoundingClientRect();
  return { left, top, right, bottom };
};

/** A state update that keeps the old value when the new one says the same, so nothing is drawn again. */
const keep = <T,>(next: T) => <O,>(old: O): O | T => (JSON.stringify(old) === JSON.stringify(next) ? old : next);

const byTestId = (id: string) => document.querySelector(`[data-testid="${CSS.escape(id)}"]`);

function targetsOf(stop: TourStop, ctx: TourContext): TourTarget[] {
  const of = ctx.layout === 'phone' ? stop.phone : stop.desktop;
  return of ? of(ctx) : [];
}

/** The stops this person gets, decided when the tour starts and when the
 *  layout changes: the total does not change on its own mid-run. */
function eligible(part: TourPart, ctx: TourContext): TourStop[] {
  const opens = ctx.layout !== 'phone';
  return STOPS.filter((s) => s.part === part
    && (!ctx.guest || s.guest)
    && (!s.when || s.when(ctx))
    && targetsOf(s, ctx).some((t) => onScreen(byTestId(t.testId)) || ((opens ? !!t.tab : !!t.pane) && !!byTestId(t.testId))));
}

export default function Tour(props: TourProps) {
  const [mode, setMode] = useState(props.mode);
  const onAnswer = useAnswer(props);
  if (mode === 'offer') return <Offer {...props} onAnswer={onAnswer} onStart={() => setMode('run')} />;
  return <Run {...props} onAnswer={onAnswer} />;
}

/** Listens on the window; returns how to stop. */
function listen<E extends Event>(types: string[], run: (e: E) => void, capture = false): () => void {
  for (const t of types) window.addEventListener(t, run as EventListener, capture);
  return () => { for (const t of types) window.removeEventListener(t, run as EventListener, capture); };
}

/** Whether focus is in the editor, or with `typed` whether the person has typed
 *  since it went there: opening a project puts it there, which alone is no
 *  reason to hide the offer. */
function useTyping(typed = false): boolean {
  const inText = () => !!document.activeElement?.closest('.cm-editor');
  const [typing, setTyping] = useState(() => !typed && inText());
  useEffect(() => {
    // Backspace, Delete, Enter, cut and paste are the editor's own: they come with no beforeinput
    return listen<KeyboardEvent>(['focusin', 'beforeinput', 'keydown', 'cut', 'paste'], (e) => {
      const edits = e.type === 'keydown' ? /^(Backspace|Delete|Enter)$/.test(e.key) : e.type !== 'focusin';
      setTyping((was) => inText() && (was || !typed || edits));
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return typing;
}

/** For a click on one of the tour's buttons: the rest of a double-click there
 *  does nothing to the page. The card has moved on by then, or closed. */
function guardDoubleClick(first: ReactMouseEvent): void {
  // the keyboard's click has no place, and no second one
  if (!first.detail) return;
  setTimeout(listen<MouseEvent>(['pointerdown', 'mousedown', 'click', 'dblclick'], (e) => {
    if (Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) > 12 || (e.target as Element).closest('[data-tour-card]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true), 500);
}

/** "Take a 2-minute tour": an offer in a corner, never in the page's flow, never a dialog. */
function Offer({ ctx, part, onAnswer, onClose, onStart }: PartProps & { onStart(): void }) {
  const titleId = useId();
  const typing = useTyping(true);
  const [said, setSaid] = useState('');
  // said once it is on screen, so a screen reader hears that it is there
  useEffect(() => { const t = setTimeout(() => setSaid(TEXT.offerTitle), 400); return () => clearTimeout(t); }, []);
  return createPortal(
    <>
      <section
        className={`tour-offer${ctx.layout === 'phone' ? ' tour-offer--sheet' : ''}`}
        role="region"
        aria-labelledby={titleId}
        data-testid="tour-offer"
        // never over the text being typed
        hidden={typing}
        onClickCapture={guardDoubleClick}
      >
        <h2 className="tour-card__title" id={titleId}>{TEXT.offerTitle}</h2>
        <div className="tour-card__text">
          <p>{offerText(ctx, part)}</p>
        </div>
        <div className="tour-card__actions">
          <button type="button" className="btn btn--ghost tour-card__quiet" onClick={() => { onAnswer('skipped'); onClose(); }} data-testid="tour-offer-dismiss">{TEXT.offerDismiss}</button>
          <span className="tour-card__spacer" />
          <button type="button" className="btn btn--tinted" onClick={onStart} data-testid="tour-offer-start">{TEXT.offerStart}</button>
        </div>
      </section>
      <p className="visually-hidden" aria-live="polite">{said}</p>
    </>,
    document.body,
  );
}

function Run({ part, ctx, actions, onAnswer, onClose }: PartProps) {
  const [stops, setStops] = useState(() => eligible(part, ctx));
  /** The stop asked for. The card stays on `found`'s stop until this one's target is on screen. */
  const [i, setI] = useState(0);
  /** `i` as of the last key or click: several can arrive before a render. */
  const wanted = useRef(0);
  const dir = useRef<1 | -1>(1);
  const [found, setFound] = useState<Found | null>(null);
  /** Set while the tour looks for a stop the person did not ask for: `true` at
   *  the start, or the stop on screen with the target it lost. */
  const lost = useRef<Found | boolean>(true);
  const [rect, setRect] = useState<Box | null>(null);
  const [areas, setAreas] = useState<Areas>(NO_AREAS);
  /** What the card's place depends on, with the target where it is on the page: the same however far the page is scrolled. */
  const [layout, setLayout] = useState('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  // a dialog over the page (Share, the palette, a session that ended) hides the tour until it closes
  const paused = useSyncExternalStore(onDialogs, dialogIsOpen);
  // `layout` holds the window's size: a new one draws the tour again
  const view = viewport();
  const typing = useTyping();
  const cardRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** Where focus was when the tour started: it goes back there at the end. */
  const returnTo = useRef<Element | null>(document.activeElement);
  /** Puts back what the stops opened (the sidebar, its tab). */
  const restore = useRef<(() => void) | null>(null);
  /** The first card has been on screen, and has taken focus. */
  const started = useRef(false);
  const ended = useRef(false);
  const titleId = useId();
  const textId = useId();
  const stop = found?.stop ?? stops[i] as TourStop | undefined;
  const phone = ctx.layout === 'phone';

  const putBack = () => { restore.current?.(); restore.current = null; };
  const finish = (answer: 'done' | 'skipped' | null) => {
    if (ended.current) return;
    ended.current = true;
    putBack();
    if (answer) onAnswer(answer);
    const back = returnTo.current;
    const to = back?.isConnected && back !== document.body ? back : byTestId('palette-open');
    (to as HTMLElement | null)?.focus({ preventScroll: true });
    onClose();
  };
  const want = (k: number) => { wanted.current = k; setI(k); };
  /** The person's own step. */
  const go = (step: 1 | -1) => {
    dir.current = step;
    lost.current = false;
    const next = wanted.current + step;
    if (next >= stops.length) finish('done');
    else if (next >= 0) want(next);
  };
  /** A click before the last one's stop is on screen is the rest of a double-click. */
  const click = (step: 1 | -1) => { if (stop === stops[wanted.current]) go(step); };
  /** The wanted stop has no target on screen: the next one that way, or back
   *  to the card on screen when there is none before it. Past the last stop the
   *  tour is done, but unanswered where the person did not ask to go on. */
  const pass = () => {
    const next = wanted.current + dir.current;
    if (stops[next]) want(next);
    else if (dir.current < 0 && found) {
      dir.current = 1;
      lost.current = true;
      want(stops.indexOf(found.stop));
    } else finish(lost.current ? null : 'done');
  };
  /** This render's, for effects that outlive theirs. */
  const now = useRef({ ctx, stops, pass, finish });
  now.current = { ctx, stops, pass, finish };

  // Nothing eligible (a layout without any of the targets): nothing to show.
  useEffect(() => { if (!stops.length) finish(null); }, [stops]); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape with focus nowhere (the button clicked a moment ago re-rendered away) still skips
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const a = document.activeElement;
      // Escape in a field, the editor or another dialog belongs to them
      if (a instanceof HTMLElement && !cardRef.current?.contains(a)
        && (a.isContentEditable || a.matches('input, textarea, select') || a.closest('[role=dialog], [role=menu], [role=listbox]'))) return;
      e.preventDefault();
      now.current.finish('skipped');
    };
    return listen(['keydown'], onKey);
  }, []);
  // Toasts that arrive while the tour runs wait for it to end, so none lands on the card.
  useEffect(() => holdToasts(), []);
  // Leaving the page ends the tour unanswered and puts the sidebar back.
  useEffect(() => () => { if (!ended.current) restore.current?.(); }, []);

  // Another layout (a window narrowed to a phone's width) has other stops:
  // the tour stays on the one it was on, or the nearest it has instead.
  const layoutNow = useRef(ctx.layout);
  useLayoutEffect(() => {
    // under a dialog the page may be inert, with no target to be found
    if (paused || layoutNow.current === ctx.layout) return;
    layoutNow.current = ctx.layout;
    // what a stop opened in the other layout is not what this one opens
    putBack();
    const next = eligible(part, ctx);
    const order = STOPS.indexOf(stops[wanted.current]);
    dir.current = 1;
    setStops(next);
    want(Math.min(next.filter((s) => STOPS.indexOf(s) < order).length, next.length - 1));
  }, [ctx.layout, paused]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each stop: open what it needs, then wait for its target.
  useLayoutEffect(() => {
    const next = stops[i] as TourStop | undefined;
    if (!next) return;
    const targets = targetsOf(next, ctx);
    const tab = targets.some((t) => !t.tab && onScreen(byTestId(t.testId))) ? undefined : targets.find((t) => t.tab && byTestId(t.testId))?.tab;
    let moved = restore.current;
    // a sidebar the person closed on its stop stays closed: the tour moves on
    const gone = lost.current;
    const closed = typeof gone === 'object' && gone.stop === next && (gone.target.tab || gone.target.pane);
    const pane = phone ? targets.find((t) => t.pane && byTestId(t.testId))?.pane : undefined;
    if (tab && !phone && !closed && actions?.showSidebar) {
      const undo = actions.showSidebar(tab);
      moved = restore.current ??= undo;
    } else if (pane && !closed && actions?.showPane) {
      const undo = actions.showPane(pane);
      moved = restore.current ??= undo;
    } else {
      putBack();
    }
    let frame = 0;
    let since = performance.now();
    const seek = () => {
      // the first of its targets on screen, with the title and text it has there
      const target = targetsOf(next, now.current.ctx).find((t) => onScreen(byTestId(t.testId)));
      if (target) {
        const el = byTestId(target.testId) as HTMLElement;
        // at once: the card takes its place where the target ends up. One taller
        // than the window is on screen anyway; scrolling would only put its top under Home's bar.
        if (el.offsetHeight < viewport().h) el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        setFound({ stop: next, el, target });
        return;
      }
      if (dialogIsOpen()) since = performance.now();
      if (performance.now() - since > GONE_MS) { now.current.pass(); return; }
      frame = requestAnimationFrame(seek);
    };
    // a sidebar that opens or closes moves the target: look once that is drawn
    if (moved) frame = requestAnimationFrame(seek);
    else seek();
    return () => cancelAnimationFrame(frame);
  }, [i, stops]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the target: at most one layout read per frame while it moves.
  useLayoutEffect(() => {
    if (!found) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      // a session that ended leaves the page inert under its dialog: nothing is lost, look again after
      if (dialogIsOpen()) return;
      const el = found.el;
      if (!onScreen(el)) {
        // re-rendered (a new node with the same test id), gone for a moment or
        // for good: look for it again, unless the next stop is looked for already
        if (now.current.stops[wanted.current] === found.stop) {
          lost.current = found;
          dir.current = 1;
          setStops((all) => [...all]);
        }
        return;
      }
      const r = boxOf(el);
      const view = viewport();
      setRect(keep(r));
      const box = (q: string) => {
        const e = document.querySelector(q);
        return onScreen(e) ? boxOf(e) : null;
      };
      // the PDF's header holds its controls: the card may go below it, never over it
      const pdf = box(AREA.pdf);
      const pdfHead = box(AREA.pdfHead);
      const next: Areas = {
        text: box(AREA.text),
        about: found.target.tab ? box(AREA.sidebar) : null,
        pdf: pdf && { ...pdf, top: pdfHead ? Math.max(pdf.top, pdfHead.bottom) : pdf.top },
        controls: [pdfHead, box(AREA.toolbar), box(AREA.homeBar)].filter((b): b is Box => !!b),
        toasts: document.querySelector('.toasts .toast') ? box('[data-testid="toasts"]') : null,
        // what a large target holds: the card may sit on it, but not on these
        inside: isBig(r, view.w, view.h)
          ? [...el.querySelectorAll(INSIDE)].slice(0, 200).map(boxOf)
            // a scroller that takes focus is not a control to keep clear of
            .filter((b) => area(b) > 0 && area(b) < view.w * view.h * 0.1)
          : [],
      };
      setAreas(keep(next));
      // not the toasts or what a large target holds: those come and go, or scroll past under the card
      setLayout(JSON.stringify([view, r.left + window.scrollX, r.top + window.scrollY, r.right - r.left, r.bottom - r.top, next.text, next.about, next.pdf, next.controls]));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    // before the first paint: the new stop's card is drawn in its place
    measure();
    const ro = new ResizeObserver(schedule);
    ro.observe(found.el);
    ro.observe(document.documentElement);
    for (const q of Object.values(AREA)) { const e = document.querySelector(q); if (e) ro.observe(e); }
    const off = listen(['resize', 'scroll'], schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      off();
    };
  }, [found, paused]); // eslint-disable-line react-hooks/exhaustive-deps

  // The target is described by the card while the stop is shown.
  useEffect(() => {
    const el = found?.el;
    if (!el) return;
    const had = el.getAttribute('aria-describedby');
    el.setAttribute('aria-describedby', had ? `${had} ${textId}` : textId);
    return () => {
      const now = (el.getAttribute('aria-describedby') ?? '').split(' ').filter((x) => x && x !== textId).join(' ');
      if (now) el.setAttribute('aria-describedby', now);
      else el.removeAttribute('aria-describedby');
    };
  }, [found, textId]);

  useLayoutEffect(() => {
    const c = cardRef.current;
    if (!c) return;
    const w = c.offsetWidth, h = c.offsetHeight;
    // a hidden card measures 0: the size it had decides whether it would cover the text
    if (!w || !h) return;
    setSize(keep({ w, h }));
  });

  // The card keeps its place for the whole stop, however the page scrolls
  // under it; only a new layout, window or card size (the deps) moves it.
  const spot = useMemo(
    () => (rect && size && !phone ? placeCard(rect, size.w, size.h, view.w, view.h, areas) : null),
    [found?.stop, layout, size, phone], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const at = spot && size && { left: spot.left, top: spot.top, right: spot.left + size.w, bottom: spot.top + size.h };

  // the first card takes focus, so it is shown even over the text: focus then leaves the text
  const away = typing && started.current && !!rect && (phone || (!!at && !!areas.text && meets(at, areas.text)));
  const shown = !!found && !!rect && !paused && !away;

  // Focus goes to the title (§2.7: the title, not a button) when the tour
  // starts, and on each stop after if it was on the card: that is drawn anew
  // for the stop, which leaves focus nowhere. The same after a dialog, which
  // cannot give it back to a hidden card. Focus that left the card (F6) stays
  // where it went. Before the next key: a fast one would find no card.
  useLayoutEffect(() => {
    if (!shown) return;
    const a = document.activeElement;
    if (!started.current || !a || a === document.body) titleRef.current?.focus({ preventScroll: true });
    started.current = true;
  }, [shown, found]);

  if (!stop) return null;
  const values = { palette: shortcut('palette'), typeset: shortcut('typeset'), comment: shortcut('comment'), jump: shortcut('jump'), remotes: orList(ctx.remotes ?? []) };
  const title = found?.target.title ?? stop.title;
  const text = fill(found?.target.text ?? stop.text, values);
  // while the next stop is looked for, everything on the card is still the one it shows
  const here = Math.max(0, stops.indexOf(stop));
  const last = here === stops.length - 1;
  const count = { n: String(here + 1), total: String(stops.length) };
  const progress = fill(TEXT.progress, count);
  const announce = away ? TEXT.paused : shown ? fill(TEXT.announce, { ...count, title }) : '';

  let cardStyle: React.CSSProperties | undefined;
  let sheetTop = false;
  let line: ReturnType<typeof connector> | null = null;
  if (rect && at) {
    // clear of a notch: placeCard knows the window, not its safe area
    cardStyle = { transform: `translate(max(var(--safe-l), min(${at.left}px, 100vw - 100% - var(--safe-r))), ${at.top}px)` };
    if (spot.far) line = connector(ringBox(rect, view.w, view.h), at);
  } else if (rect && phone) {
    // the sheet keeps clear of a target in the lower half (the Editor/PDF switch)
    sheetTop = rect.top > view.h / 2;
  }
  let ringStyle: React.CSSProperties | undefined;
  if (rect && found) {
    const radius = parseFloat(getComputedStyle(found.el).borderTopLeftRadius) || 0;
    const o = ringBox(rect, view.w, view.h);
    const l = Math.max(o.left, 2), t = Math.max(o.top, 2);
    const r = Math.min(o.right, view.w - 2), b = Math.min(o.bottom, view.h - 2);
    ringStyle = { transform: `translate(${l}px, ${t}px)`, width: r - l, height: b - t, borderRadius: radius + (o.right - rect.right) };
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish('skipped'); return; }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (step) {
      e.preventDefault(); e.stopPropagation();
      // a key held down stops at the last card; it takes a press to end the tour
      if (!e.repeat || stops[wanted.current + step]) go(step);
      return;
    }
    if (e.key !== 'Tab') return;
    // Tab goes round inside the card while focus is in it; F6 leaves it
    const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('button')];
    const first = buttons[0], end = buttons.pop();
    const at = document.activeElement;
    if (!e.shiftKey && at === end) { e.preventDefault(); first?.focus(); }
    else if (e.shiftKey && (at === first || at === titleRef.current)) { e.preventDefault(); end?.focus(); }
  };

  return createPortal(
    <>
      <div className="tour-ring" style={ringStyle} hidden={!shown} aria-hidden="true" data-testid="tour-ring" />
      {shown && line && (
        <svg className="tour-line" width={view.w} height={view.h} aria-hidden="true" data-testid="tour-line">
          <polyline points={line.map((q) => q.join(',')).join(' ')} />
          <circle cx={line[0][0]} cy={line[0][1]} r={3} />
        </svg>
      )}
      <section
        ref={cardRef}
        key={stop.id}
        className={`tour-card${phone ? ` tour-card--sheet${sheetTop ? ' tour-card--top' : ''}` : ''}`}
        style={cardStyle}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={textId}
        hidden={!shown}
        onKeyDown={onKeyDown}
        onClickCapture={guardDoubleClick}
        data-testid="tour-card"
        data-tour-card=""
        // one Escape skips the tour, a tooltip over the page with it
        data-escape-through=""
        data-stop={stop.id}
      >
        <h2 className="tour-card__title" id={titleId} ref={titleRef} tabIndex={-1} data-testid="tour-title">{title}</h2>
        <div className="tour-card__text" id={textId} data-testid="tour-text">
          <p>{text}</p>
          {last && part === 'home' && <p>{TEXT.homeEnd}</p>}
        </div>
        <div className="tour-card__foot">
          <span className="tour-card__progress" data-testid="tour-progress">{progress}</span>
          <span className="tour-card__dots" aria-hidden="true">
            {stops.map((s, k) => <span key={s.id} className={`tour-card__dot${k === here ? ' is-current' : ''}`} />)}
          </span>
        </div>
        <div className="tour-card__actions">
          <button type="button" className="btn btn--ghost tour-card__quiet" onClick={() => finish('skipped')} data-testid="tour-skip">{TEXT.skip}</button>
          <span className="tour-card__spacer" />
          {here > 0 && <button type="button" className="btn" onClick={() => click(-1)} data-testid="tour-back">{TEXT.back}</button>}
          {last
            // the second click of a double-click on Next, on a card that did not move, is not for Done
            ? <button type="button" className="btn btn--tinted" onClick={(e) => { if (e.detail < 2) finish('done'); }} data-testid="tour-done">{TEXT.done}</button>
            : <button type="button" className="btn btn--tinted" onClick={() => click(1)} data-testid="tour-next">{TEXT.next}</button>}
        </div>
      </section>
      <p className="visually-hidden" aria-live="polite" data-testid="tour-live">{announce}</p>
    </>,
    document.body,
  );
}
