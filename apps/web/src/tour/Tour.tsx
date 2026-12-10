import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import { useAuth } from '../components/Auth';
import { holdToasts, useToast } from '../components/Toast';
import { placeMenu, type MenuAnchor } from '../util/menuModel';
import { chordFor, formatChord } from '../util/shortcuts';
import { prefersReducedMotion } from '../util/useMediaQuery';
import { lastInputWasKeyboard } from '../util/modality';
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

/** A target missing for this long is passed over. */
const GONE_MS = 300;
/** Card to target, and card to the window's edge. */
const GAP = 12;
/** The ring sits this far outside the target. */
const RING = 4;

interface Box { left: number; top: number; right: number; bottom: number }

const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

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

/** What else is on screen that the card weighs where it goes. */
interface Areas {
  /** The editor's text. */
  text: Box | null;
  /** What the stop describes beyond its target (the sidebar it opened). */
  about: Box | null;
  /** The PDF: the place to cover when nothing else fits. */
  pdf: Box | null;
  /** Toasts on screen. */
  toasts: Box | null;
}

const area = (b: Box) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
const overlap = (a: Box, b: Box) => area({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

/** Where the card goes on a desktop: next to its target and never over it or
 *  what it describes, then off the editor's text and the toasts wherever
 *  another spot exists; when none does, over the PDF. A target that fills
 *  much of the window (the PDF, the shelf) holds the card inside its lower edge. */
function placeCard(t: Box, w: number, h: number, vw: number, vh: number, areas: Areas): { left: number; top: number } {
  const big = area(t) > vw * vh * 0.2;
  if (big) {
    const p = placeMenu({ type: 'point', x: Math.max(t.left, 0) + GAP * 2, y: Math.min(t.bottom, vh) - h - GAP * 2 }, w, h, vw, vh, GAP);
    return { left: p.left, top: p.top };
  }
  const rect = { top: t.top - RING, right: t.right + RING, bottom: t.bottom + RING, left: t.left - RING };
  // the 5px menu padding placeMenu allows for on a side placement is added back
  const outer = { left: rect.left - GAP - 5, right: rect.right + GAP + 5 };
  const anchors: MenuAnchor[] = [
    { type: 'rect', rect, placement: 'bottom-start', gap: GAP },
    { type: 'rect', rect, placement: 'bottom-end', gap: GAP },
    { type: 'rect', rect, placement: 'right-start', outer },
    { type: 'point', x: rect.left - GAP - w, y: rect.top },
  ];
  // beside what the stop describes, then over the PDF's corners
  const about = areas.about;
  if (about) anchors.push({ type: 'point', x: about.right + GAP, y: Math.max(rect.top, GAP) });
  const pdf = areas.pdf;
  if (pdf) {
    anchors.push({ type: 'point', x: pdf.left + GAP, y: Math.max(pdf.top, GAP) + GAP });
    anchors.push({ type: 'point', x: pdf.left + GAP, y: Math.min(pdf.bottom, vh) - h - GAP });
  }
  const cx = (rect.left + rect.right) / 2, cy = (rect.top + rect.bottom) / 2;
  let best: { left: number; top: number } | null = null;
  let bestCost = Infinity;
  for (const a of anchors) {
    const p = placeMenu(a, w, h, vw, vh, GAP);
    const box = { left: p.left, top: p.top, right: p.left + w, bottom: p.top + Math.min(h, p.maxHeight) };
    const share = (b: Box | null) => (b ? overlap(box, b) / (w * h) : 0);
    // covering the target or what it describes outweighs everything; then the text, then a toast
    const cost = (meets(box, rect) ? 1e6 : 0) + share(about) * 1e5 + share(areas.text) * 1e4 + share(areas.toasts) * 1e3
      // among equals, the spot nearest the target
      + Math.hypot(p.left + w / 2 - cx, p.top + h / 2 - cy) / 10;
    if (cost < bestCost) { best = { left: p.left, top: p.top }; bestCost = cost; }
  }
  return best!;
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
        <p className="tour-card__text">{ctx.layout === 'phone' ? TEXT.offerTextPhone : TEXT.offerText}</p>
        <div className="tour-card__actions">
          <button type="button" className="btn btn--ghost tour-card__quiet" onClick={() => { onAnswer('skipped'); toast(fill(hiddenText(ctx, part), { palette: formatChord(chordFor('palette')) })); onClose(); }} data-testid="tour-offer-dismiss">{TEXT.offerDismiss}</button>
          <button type="button" className="btn btn--primary" onClick={onStart} data-testid="tour-offer-start">{TEXT.offerStart}</button>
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
  const [areas, setAreas] = useState<Areas>({ text: null, about: null, pdf: null, toasts: null });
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
        hit.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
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
      const next: Areas = {
        text: box('.pane--editor:not(.pane--away) .cm-scroller'),
        about: stop.sidebar ? box('[data-testid="sidebar"]') : null,
        pdf: box('[data-testid="preview"]'),
        toasts: document.querySelector('.toasts .toast') ? box('[data-testid="toasts"]') : null,
      };
      setAreas((o) => (JSON.stringify(o) === JSON.stringify(next) ? o : next));
      setView((v) => (v.w === window.innerWidth && v.h === window.innerHeight ? v : { w: window.innerWidth, h: window.innerHeight }));
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    schedule();
    const ro = new ResizeObserver(schedule);
    ro.observe(found.el);
    ro.observe(document.documentElement);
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

  // the card about to take focus is shown even over the text: focus then leaves the text
  const away = !!typing && !takeFocus.current && !!rect && (phone || (() => {
    if (!size || !areas.text) return false;
    const p = placeCard(rect, size.w, size.h, view.w, view.h, areas);
    return meets({ left: p.left, top: p.top, right: p.left + size.w, bottom: p.top + size.h }, areas.text);
  })());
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
  if (rect && size && !phone) {
    const p = placeCard(rect, size.w, size.h, view.w, view.h, areas);
    cardStyle = { transform: `translate(${p.left}px, ${p.top}px)` };
  } else if (rect && phone) {
    // the sheet keeps clear of a target in the lower half (the Editor/PDF switch)
    sheetTop = rect.top > view.h / 2;
  }
  let ringStyle: React.CSSProperties | undefined;
  if (rect && found) {
    const radius = parseFloat(getComputedStyle(found.el).borderTopLeftRadius) || 0;
    const l = Math.max(rect.left - RING, 2), t = Math.max(rect.top - RING, 2);
    const r = Math.min(rect.right + RING, view.w - 2), b = Math.min(rect.bottom + RING, view.h - 2);
    ringStyle = { transform: `translate(${l}px, ${t}px)`, width: r - l, height: b - t, borderRadius: radius + RING };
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
      <section
        ref={cardRef}
        key={`${i}`}
        className={`tour-card${phone ? ` tour-card--sheet${sheetTop ? ' tour-card--top' : ''}` : ''}${reduced ? ' tour-card--still' : ''}${lastInputWasKeyboard() ? '' : ' tour-card--pointer'}`}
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
            ? <button type="button" className="btn btn--primary" onClick={() => finish('done')} data-testid="tour-done">{TEXT.done}</button>
            : <button type="button" className="btn btn--tinted" onClick={() => go(1)} data-testid="tour-next">{TEXT.next}</button>}
        </div>
      </section>
      <p className="visually-hidden" aria-live="polite" data-testid="tour-live">{announce}</p>
    </>,
    document.body,
  );
}
