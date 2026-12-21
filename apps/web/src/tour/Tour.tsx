import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useAuth } from '../components/Auth';
import { holdToasts, useToast } from '../components/Toast';
import { chordFor, formatChord } from '../util/shortcuts';
import { prefersReducedMotion } from '../util/useMediaQuery';
import { NO_AREAS, connector, isBig, meets, placeCard, ringBox, type Areas, type Box } from './place';
import { STOPS, TEXT, fill, hiddenText, orList, type TourStop, type TourTarget } from './steps';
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

type Answer = 'done' | 'skipped';
interface PartProps extends TourProps {
  /** 'done': this part was finished; 'skipped': the whole tour was hidden. */
  onAnswer(answer: Answer): void;
}

/** Records an answer in this browser (this tab for a guest) and on the account. */
function useAnswer(part: TourPart): (answer: Answer) => void {
  const { authEnabled, user, guest, setUser } = useAuth();
  const asGuest = !!guest && !user;
  return (answer) => {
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

/** A target missing for this long is passed over. */
const GONE_MS = 300;

/** On screen and drawn: not in a hidden pane, a closed sidebar or an inert subtree. */
function onScreen(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement) || !el.isConnected) return false;
  if (el.closest('[hidden], [inert], .pane--away, .sidebar--hidden')) return false;
  if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true } as CheckVisibilityOptions)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

const byTestId = (id: string) => document.querySelector(`[data-testid="${CSS.escape(id)}"]`);

function targetsOf(stop: TourStop, ctx: TourContext): TourTarget[] {
  const of = ctx.layout === 'phone' ? stop.phone : stop.desktop;
  return of ? of(ctx) : [];
}

/** The first of a stop's targets on screen, with the title and text it says there. */
function locate(stop: TourStop, ctx: TourContext): { el: HTMLElement; target: TourTarget } | null {
  for (const t of targetsOf(stop, ctx)) {
    const el = byTestId(t.testId);
    if (onScreen(el)) return { el, target: t };
  }
  return null;
}

/** The stops this person gets, decided once when the tour starts: the total never changes mid-run. */
function eligible(part: TourPart, ctx: TourContext): TourStop[] {
  const opens = ctx.layout !== 'phone';
  return STOPS.filter((s) => s.part === part
    && (!ctx.guest || s.guest)
    && (!s.when || s.when(ctx))
    && targetsOf(s, ctx).some((t) => onScreen(byTestId(t.testId)) || (opens && !!s.sidebar && !!byTestId(t.testId))));
}

export default function Tour(props: TourProps) {
  const [mode, setMode] = useState(props.mode);
  const onAnswer = useAnswer(props.part);
  if (mode === 'offer') return <Offer {...props} onAnswer={onAnswer} onStart={() => setMode('run')} />;
  return <Run {...props} onAnswer={onAnswer} />;
}

/** The editor's text while the person is typing in it, or null. */
function useTyping(): HTMLElement | null {
  const [typing, setTyping] = useState<HTMLElement | null>(() => (document.activeElement?.closest('.cm-editor') as HTMLElement | null) ?? null);
  useEffect(() => {
    const on = (e: FocusEvent) => setTyping(((e.target as Element | null)?.closest?.('.cm-editor') as HTMLElement | null) ?? null);
    document.addEventListener('focusin', on);
    return () => document.removeEventListener('focusin', on);
  }, []);
  return typing;
}

/** "Take a 2-minute tour": an offer in a corner, never in the page's flow, never a dialog. */
function Offer({ ctx, part, onAnswer, onClose, onStart }: PartProps & { onStart(): void }) {
  const toast = useToast();
  const titleId = useId();
  const typing = useTyping();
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
        hidden={!!typing}
      >
        <h2 className="tour-card__title" id={titleId}>{TEXT.offerTitle}</h2>
        <div className="tour-card__text">
          <p>{part === 'editor' ? TEXT.offerTextEditor : ctx.layout === 'phone' ? TEXT.offerTextPhone : TEXT.offerText}</p>
        </div>
        <div className="tour-card__actions">
          <button type="button" className="btn btn--ghost tour-card__quiet" onClick={() => { onAnswer('skipped'); toast(fill(hiddenText(ctx, part), { palette: formatChord(chordFor('palette')) })); onClose(); }} data-testid="tour-offer-dismiss">{TEXT.offerDismiss}</button>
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
  const toast = useToast();
  const stops = useState(() => eligible(part, ctx))[0];
  const [i, setI] = useState(0);
  const dir = useRef<1 | -1>(1);
  const [found, setFound] = useState<{ el: HTMLElement; target: TourTarget } | null>(null);
  const [rect, setRect] = useState<Box | null>(null);
  const [areas, setAreas] = useState<Areas>(NO_AREAS);
  /** What the card's place depends on, with the target where it is on the page: the same however far the page is scrolled. */
  const [layout, setLayout] = useState('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [paused, setPaused] = useState(false);
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  const typing = useTyping();
  const cardRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  /** Where focus was when the tour started: it goes back there at the end. */
  const returnTo = useRef<Element | null>(document.activeElement);
  /** Puts back what the stops opened (the sidebar, its tab). */
  const restore = useRef<(() => void) | null>(null);
  /** The next stop takes focus: the person moved on from the card, or the tour just started. */
  const takeFocus = useRef(true);
  const ended = useRef(false);
  const titleId = useId();
  const textId = useId();
  const reduced = useMemo(() => prefersReducedMotion(), []);
  const stop = stops[i] as TourStop | undefined;
  const phone = ctx.layout === 'phone';

  const putBack = () => { restore.current?.(); restore.current = null; };
  const finish = (answer: 'done' | 'skipped' | null) => {
    if (ended.current) return;
    ended.current = true;
    putBack();
    if (answer) onAnswer(answer);
    if (answer === 'skipped') toast(fill(hiddenText(ctx, part), { palette: formatChord(chordFor('palette')) }));
    const back = returnTo.current;
    const to = back instanceof HTMLElement && back.isConnected && back !== document.body ? back : (byTestId('palette-open') as HTMLElement | null);
    to?.focus({ preventScroll: true });
    onClose();
  };
  const go = (step: 1 | -1, fromCard = true) => {
    dir.current = step;
    takeFocus.current = fromCard;
    const next = i + step;
    if (next >= stops.length) { finish('done'); return; }
    if (next < 0) return;
    setFound(null);
    setI(next);
  };
  const goRef = useRef(go);
  goRef.current = go;

  // Nothing eligible (a layout without any of the targets): nothing to show.
  useEffect(() => { if (!stops.length) finish(null); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Escape with focus nowhere (the button clicked a moment ago re-rendered away) still skips
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const a = document.activeElement;
      // Escape in a field, the editor or another dialog belongs to them
      if (a instanceof HTMLElement && !cardRef.current?.contains(a)
        && (a.isContentEditable || a.matches('input, textarea, select') || a.closest('[role=dialog], [role=menu], [role=listbox]'))) return;
      e.preventDefault();
      finishRef.current('skipped');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // Toasts that arrive while the tour runs wait for it to end, so none lands on the card.
  useEffect(() => holdToasts(), []);
  // Leaving the page ends the tour unanswered and puts the sidebar back.
  useEffect(() => () => { if (!ended.current) restore.current?.(); }, []);

  // Each stop: open what it needs, then wait for its target.
  useEffect(() => {
    if (!stop) return;
    if (stop.sidebar && !phone && actions?.showSidebar) {
      const undo = actions.showSidebar(stop.sidebar.tab);
      if (!restore.current) restore.current = undo;
    } else {
      putBack();
    }
    let live = true;
    let frame = 0;
    const since = performance.now();
    const seek = () => {
      if (!live) return;
      const hit = locate(stop, ctx);
      if (hit) {
        // at once: the card takes its place where the target ends up. One taller
        // than the window is on screen anyway; scrolling would only put its top under Home's bar.
        if (hit.el.offsetHeight < window.innerHeight) hit.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
        setFound(hit);
        return;
      }
      if (performance.now() - since > GONE_MS) { goRef.current(dir.current, false); return; }
      frame = requestAnimationFrame(seek);
    };
    frame = requestAnimationFrame(seek);
    return () => { live = false; cancelAnimationFrame(frame); };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the target: at most one layout read per frame while it moves.
  useEffect(() => {
    if (!found || !stop) return;
    let frame = 0;
    let goneAt = 0;
    const measure = () => {
      frame = 0;
      const el = found.el;
      if (!onScreen(el)) {
        // re-rendered (a new node with the same test id) or gone for a moment
        const again = locate(stop, ctx);
        if (again) { setFound(again); return; }
        goneAt ||= performance.now();
        if (performance.now() - goneAt > GONE_MS) { goRef.current(1, false); return; }
        frame = requestAnimationFrame(measure);
        return;
      }
      goneAt = 0;
      const r = el.getBoundingClientRect();
      setRect((o) => (o && o.left === r.left && o.top === r.top && o.right === r.right && o.bottom === r.bottom ? o : { left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
      const box = (q: string) => {
        const e = document.querySelector(q);
        if (!onScreen(e)) return null;
        const b = e.getBoundingClientRect();
        return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
      };
      // the PDF's header holds its controls: the card may go below it, never over it
      const pdf = box(AREA.pdf);
      const pdfHead = box(AREA.pdfHead);
      const next: Areas = {
        text: box(AREA.text),
        about: stop.sidebar ? box(AREA.sidebar) : null,
        pdf: pdf && { ...pdf, top: pdfHead ? Math.max(pdf.top, pdfHead.bottom) : pdf.top },
        controls: [pdfHead, box(AREA.toolbar), box(AREA.homeBar)].filter((b): b is Box => !!b),
        toasts: document.querySelector('.toasts .toast') ? box('[data-testid="toasts"]') : null,
        // what a large target holds: the card may sit on it, but not on these
        inside: isBig(r, window.innerWidth, window.innerHeight)
          ? [...el.querySelectorAll(INSIDE)].slice(0, 200).map((e) => e.getBoundingClientRect())
            // a scroller that takes focus is not a control to keep clear of
            .filter((b) => b.width > 0 && b.height > 0 && b.width * b.height < window.innerWidth * window.innerHeight * 0.1)
            .map((b) => ({ left: b.left, top: b.top, right: b.right, bottom: b.bottom }))
          : [],
      };
      setAreas((o) => (JSON.stringify(o) === JSON.stringify(next) ? o : next));
      // not the toasts or what a large target holds: those come and go, or scroll past under the card
      setLayout(JSON.stringify([window.innerWidth, window.innerHeight, r.left + window.scrollX, r.top + window.scrollY, r.width, r.height, next.text, next.about, next.pdf, next.controls]));
      setView((v) => (v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight }));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(found.el);
    ro.observe(document.documentElement);
    for (const q of Object.values(AREA)) { const e = document.querySelector(q); if (e) ro.observe(e); }
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps

  // A dialog over the page (Share, a session that ended) hides the tour until it closes.
  useEffect(() => {
    const check = () => setPaused(!!document.querySelector('[role="dialog"][aria-modal="true"]'));
    check();
    const mo = new MutationObserver(check);
    mo.observe(document.body, { childList: true });
    return () => mo.disconnect();
  }, []);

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
    setSize((s) => (s && s.w === w && s.h === h ? s : { w, h }));
  });

  // The card keeps its place for the whole stop, however the page scrolls
  // under it; only a new layout, window or card size (the deps) moves it.
  const spot = useMemo(
    () => (rect && size && !phone ? placeCard(rect, size.w, size.h, view.w, view.h, areas) : null),
    [i, layout, size, phone], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const at = spot && size && { left: spot.left, top: spot.top, right: spot.left + size.w, bottom: spot.top + size.h };

  // the card about to take focus is shown even over the text: focus then leaves the text
  const away = !!typing && !takeFocus.current && !!rect && (phone || (!!at && !!areas.text && meets(at, areas.text)));
  const shown = !!found && !!rect && !paused && !away;

  // Focus goes to the title on each stop the person moved to (§2.7: the title, not a button).
  useEffect(() => {
    if (!shown || !takeFocus.current) return;
    takeFocus.current = false;
    // past the first stop, focus that left the card in the meantime (F6) stays where it went
    const a = document.activeElement;
    if (i > 0 && a && a !== document.body && !cardRef.current?.contains(a)) return;
    titleRef.current?.focus({ preventScroll: true });
  }, [shown, i]);

  if (!stop) return null;
  const shortcut = (id: Parameters<typeof chordFor>[0]) => formatChord(chordFor(id));
  const values = { palette: shortcut('palette'), typeset: shortcut('typeset'), comment: shortcut('comment'), jump: shortcut('jump'), remotes: orList(ctx.remotes ?? []) };
  const title = found?.target.title ?? stop.title;
  const text = fill(found?.target.text ?? stop.text, values);
  const last = i === stops.length - 1;
  const n = i + 1;
  const progress = fill(TEXT.progress, { n: String(n), total: String(stops.length) });
  const announce = away ? TEXT.paused : shown ? fill(TEXT.announce, { n: String(n), total: String(stops.length), title }) : '';

  let cardStyle: React.CSSProperties | undefined;
  let sheetTop = false;
  let line: ReturnType<typeof connector> | null = null;
  if (rect && at) {
    cardStyle = { transform: `translate(${at.left}px, ${at.top}px)` };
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
    if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); go(1); return; }
    if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(-1); return; }
    if (e.key !== 'Tab') return;
    // Tab goes round inside the card while focus is in it; F6 leaves it
    const buttons = [...e.currentTarget.querySelectorAll<HTMLElement>('button')];
    const first = buttons[0], end = buttons[buttons.length - 1];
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
        key={`${i}`}
        className={`tour-card${phone ? ` tour-card--sheet${sheetTop ? ' tour-card--top' : ''}` : ''}${reduced ? ' tour-card--still' : ''}`}
        style={cardStyle}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={textId}
        hidden={!shown}
        onKeyDown={onKeyDown}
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
            {stops.map((s, k) => <span key={s.id} className={`tour-card__dot${k === i ? ' is-current' : ''}`} />)}
          </span>
        </div>
        <div className="tour-card__actions">
          <button type="button" className="btn btn--ghost tour-card__quiet" onClick={() => finish('skipped')} data-testid="tour-skip">{TEXT.skip}</button>
          <span className="tour-card__spacer" />
          {i > 0 && <button type="button" className="btn" onClick={() => go(-1)} data-testid="tour-back">{TEXT.back}</button>}
          {last
            ? <button type="button" className="btn btn--tinted" onClick={() => finish('done')} data-testid="tour-done">{TEXT.done}</button>
            : <button type="button" className="btn btn--tinted" onClick={() => go(1)} data-testid="tour-next">{TEXT.next}</button>}
        </div>
      </section>
      <p className="visually-hidden" aria-live="polite" data-testid="tour-live">{announce}</p>
    </>,
    document.body,
  );
}
