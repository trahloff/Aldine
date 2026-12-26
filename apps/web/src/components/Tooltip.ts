import { placeMenu } from '../util/menuModel';
import { ariaChord, formatChord, type Chord } from '../util/shortcuts';

/**
 * One tooltip for the whole app, in place of native title= hints. A control
 * opts in with `tip()`: `data-tip` for the text, `data-tip-keys` for its
 * shortcuts (drawn as key caps) and `aria-keyshortcuts` for assistive tech.
 *
 * For the pointer it shows 500ms after the pointer rests on the control, at
 * once when another one was showing less than 300ms ago, and never for touch.
 * Keyboard focus shows it at once, focus a page sets before any key does not. Escape (which then goes no further), a
 * press, a key, scrolling what holds the control, or a resize closes it. A
 * scroll during the wait starts the wait again.
 *
 * `data-tip-cut` (tipIfCut) is the whole of a text the layout may cut off: it
 * shows only while the element does cut it, before any other tip.
 *
 * The tooltip is a label for sighted users: the control keeps its own name
 * (aria-label or text). A tip that says more than the name becomes its
 * description the moment the control takes focus, so a screen reader reads
 * it with the name. Anything a user must know to use a control (why it is
 * disabled, what a setting does) belongs in visible text, not only here.
 */

const DELAY_MS = 500;
const WARM_MS = 300;
const GAP = 8;
const ID = 'aldine-tooltip';
const KEY_SEP = '\n';

const asChord = (k: Chord | string): Chord => (typeof k === 'string' ? { mod: false, shift: false, alt: false, key: k } : k);

/** The props that give a control a tooltip; nothing when there is no text. */
export function tip(label: string | undefined | null, ...keys: (Chord | string)[]): { 'data-tip'?: string; 'data-tip-keys'?: string; 'aria-keyshortcuts'?: string } {
  if (!label) return {};
  const chords = keys.map(asChord);
  return {
    'data-tip': label,
    'data-tip-keys': chords.length ? chords.map((c) => formatChord(c)).join(KEY_SEP) : undefined,
    'aria-keyshortcuts': chords.length ? chords.map((c) => ariaChord(c)).join(' ') : undefined,
  };
}

/** The props that show `text` in full while its element cuts it off with an ellipsis. */
export const tipIfCut = (text: string) => ({ 'data-tip-cut': text });

const TIPPED = '[data-tip], [data-tip-cut]';

/** What the control's tip says now; '' for nothing. */
function textOf(el: HTMLElement): string {
  const cut = el.scrollWidth > el.clientWidth ? el.dataset.tipCut : '';
  return [cut, el.dataset.tip].filter(Boolean).join(' · ');
}

let box: HTMLDivElement | null = null;
/** The control a pointer timer is waiting for. */
let pending: HTMLElement | null = null;
/** The control whose tip is on screen. */
let shown: HTMLElement | null = null;
let timer = 0;
let hiddenAt = 0;
/** Pressed or typed on: no tooltip again until the pointer or the focus leaves it. */
let quiet: HTMLElement | null = null;
let described: { el: HTMLElement; prev: string | null } | null = null;
let watcher: MutationObserver | null = null;

const tipOf = (node: EventTarget | null): HTMLElement | null =>
  node instanceof Element ? node.closest<HTMLElement>(TIPPED) : null;

function nameOf(el: HTMLElement): string {
  const label = el.getAttribute('aria-label');
  if (label) return label.trim();
  const by = el.getAttribute('aria-labelledby');
  if (by) return by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
  return (el.textContent ?? '').trim();
}

function ensureBox(): HTMLDivElement {
  if (box?.isConnected) return box;
  box = document.createElement('div');
  box.id = ID;
  box.className = 'tooltip';
  box.setAttribute('role', 'tooltip');
  box.dataset.testid = 'tooltip';
  box.hidden = true;
  document.body.appendChild(box);
  return box;
}

/** Writes the control's tip into the box, without showing it. */
function fill(el: HTMLElement): HTMLDivElement | null {
  const text = textOf(el);
  if (!text) return null;
  const b = ensureBox();
  const label = document.createElement('span');
  label.textContent = text;
  const caps = (el.dataset.tipKeys ?? '').split(KEY_SEP).filter(Boolean).map((k) => {
    const kbd = document.createElement('kbd');
    kbd.className = 'kbd tooltip__kbd';
    kbd.textContent = k;
    // aria-keyshortcuts on the control names the keys
    kbd.setAttribute('aria-hidden', 'true');
    return kbd;
  });
  b.replaceChildren(label, ...caps);
  return b;
}

function undescribe() {
  if (!described) return;
  const { el, prev } = described;
  if (prev === null) el.removeAttribute('aria-describedby');
  else el.setAttribute('aria-describedby', prev);
  described = null;
}

/** The tip as the control's description, when it says more than its name. */
function describe(el: HTMLElement) {
  undescribe();
  const text = el.dataset.tip;
  if (!text || text === nameOf(el) || !fill(el)) return;
  const prev = el.getAttribute('aria-describedby');
  if (prev && document.getElementById(prev)?.textContent === text) return; // it describes itself with the same words
  described = { el, prev };
  el.setAttribute('aria-describedby', prev ? `${prev} ${ID}` : ID);
}

function show(el: HTMLElement, instant: boolean) {
  // a menu or popover it opened is over the same spot
  // (not for a disclosure such as the sidebar toggle, which opens nothing over itself)
  if (!el.isConnected || (el.getAttribute('aria-expanded') === 'true' && !el.hasAttribute('data-tip-disclosure')) || document.hidden) return;
  const b = fill(el);
  if (!b) return;
  b.hidden = false;
  b.dataset.instant = instant ? 'true' : 'false';
  b.dataset.state = 'closed';
  const r = el.getBoundingClientRect();
  const p = placeMenu({ type: 'rect', rect: r, placement: 'bottom', gap: GAP }, b.offsetWidth, b.offsetHeight, document.documentElement.clientWidth || window.innerWidth, window.innerHeight);
  b.style.left = `${p.left}px`;
  b.style.top = `${p.top}px`;
  b.style.transformOrigin = p.origin;
  shown = el;
  // placing it read its size, so the closed state is the style it starts
  // from: opening now transitions, without waiting for a frame
  b.dataset.state = 'open';
  // a control that unmounts takes its tooltip along
  watcher ??= new MutationObserver(() => { if (shown && !shown.isConnected) hide(); });
  watcher.observe(document.body, { childList: true, subtree: true });
}

function hide() {
  clearTimeout(timer);
  pending = null;
  watcher?.disconnect();
  if (!shown) return;
  shown = null;
  hiddenAt = performance.now();
  if (box) {
    box.dataset.state = 'closed';
    const b = box;
    window.setTimeout(() => { if (!shown) b.hidden = true; }, 80);
  }
}

const visible = () => !!shown && shown.isConnected;

/** The pointer rests on `el`: show its tip after the delay, or at once while warm. */
function arm(el: HTMLElement) {
  if (el === quiet || el === pending || (el === shown && visible())) return;
  const warm = visible() || performance.now() - hiddenAt < WARM_MS;
  hide();
  if (warm) { show(el, true); return; }
  wait(el);
}

function wait(el: HTMLElement) {
  clearTimeout(timer);
  pending = el;
  timer = window.setTimeout(() => {
    if (pending !== el) return;
    pending = null;
    // a scroll can move it from under a pointer that rests, before any pointerout
    if (el.matches(':hover')) show(el, false);
  }, DELAY_MS);
}

/** The last thing the person used was a key. */
let byKey = false;

let started = false;

/** Listens on the document once; controls opt in with data-tip. */
export function startTooltips() {
  if (started || typeof document === 'undefined') return;
  started = true;
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = tipOf(e.target);
    if (el) { arm(el); return; }
    // off every tipped control: the pointer's tip goes, a focused control keeps its own
    if (shown && document.activeElement !== shown) hide();
    else if (pending) { clearTimeout(timer); pending = null; }
  }, true);
  document.addEventListener('pointerout', (e) => {
    const from = tipOf(e.target);
    if (!from) return;
    if (e.relatedTarget instanceof Node && from.contains(e.relatedTarget)) return;
    if (from === quiet) quiet = null;
    if (from === pending) { clearTimeout(timer); pending = null; }
    if (from === shown && document.activeElement !== from) hide();
  }, true);
  document.addEventListener('focusin', (e) => {
    const el = e.target instanceof HTMLElement && e.target.matches(TIPPED) ? e.target : null;
    if (!el) return;
    // the description is there before a screen reader announces the focus
    describe(el);
    // focus a page sets by itself counts as :focus-visible too
    let keyboard = false;
    try { keyboard = byKey && el.matches(':focus-visible'); } catch { /* old engines */ }
    if (keyboard && el !== quiet) { hide(); show(el, true); }
  }, true);
  document.addEventListener('focusout', (e) => {
    if (e.target === quiet) quiet = null;
    if (described && e.target === described.el) undescribe();
    if (e.target === shown) hide();
  }, true);
  document.addEventListener('pointerdown', (e) => {
    byKey = false;
    const el = tipOf(e.target);
    if (el) quiet = el;
    hide();
  }, true);
  // on the window, in capture: before any dialog or menu hears the Escape
  window.addEventListener('keydown', (e) => {
    byKey = true;
    if (e.key === 'Tab' || e.key === 'Shift') return;
    // a modal drawer marked data-escape-through closes on the same Escape, the tooltip with it
    if (e.key === 'Escape' && visible() && !(e.target instanceof Element && e.target.closest('[data-escape-through]'))) {
      // the tooltip is what Escape dismisses; the dialog under it stays (WCAG 1.4.13)
      e.preventDefault();
      e.stopPropagation();
    }
    const at = shown ?? pending;
    if (at) quiet = at;
    hide();
  }, true);
  document.addEventListener('scroll', (e) => {
    const at = shown ?? pending;
    if (!at || !(e.target instanceof Node) || (e.target !== document && !e.target.contains(at))) return;
    // The last scroll event can come after the pointerover of what the scroll
    // brought under the pointer, and no other pointerover follows.
    if (at === pending) { wait(at); return; }
    // focus scrolls its control into view: the tooltip follows it there
    if (at === shown && document.activeElement === at) show(at, true);
    else hide();
  }, true);
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
}
