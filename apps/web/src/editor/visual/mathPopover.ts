import type { EditorView } from '@codemirror/view';
import { trackRange, untrack } from './positions';
import { macrosOf } from './macros';
import { visualNotice } from './context';
import type { MacroSet } from './preamble';
import { dialogOpened } from '../../util/dialogs';

/**
 * WYSIWYG math editing: clicking a rendered equation opens a floating
 * MathLive field. "Done", Enter and a press outside write back only the
 * span the person changed, as one precise source edit (collaborative +
 * undoable); Escape discards a change and says so; "Edit source" drops
 * into raw source instead. A formula MathLive would rewrite (comments, line
 * breaks, alignment, labels) goes straight to source, and so does every
 * formula while MathLive cannot load, with a notice to reload the page.
 */

/** The button that leaves a widget for its LaTeX, in the formula editor and under a table. */
export const SOURCE_BUTTON = { label: 'Edit source', title: 'Edit the LaTeX source' };

/** `el`: the rendered formula, which the editor follows while the text scrolls. */
interface MathTarget { innerFrom: number; innerTo: number; rect: DOMRect; el?: HTMLElement }

type MathField = HTMLElement & { value: string };
interface VirtualKeyboard extends EventTarget { visible: boolean; boundingRect: DOMRect; hide?: () => void }

let mathfieldReady: Promise<boolean> | null = null;
let mathliveLoaded = false;
function ensureMathlive(): Promise<boolean> {
  if (!mathfieldReady) {
    mathfieldReady = import('mathlive')
      .then((m) => {
        // registers <math-field>; keep MathLive's sounds/telemetry off
        (m as { MathfieldElement?: { soundsDirectory?: string | null } }).MathfieldElement &&
          ((m as unknown as { MathfieldElement: { soundsDirectory: string | null } }).MathfieldElement.soundsDirectory = null);
        mathliveLoaded = true;
        return true;
      })
      .catch(() => {
        // the next formula click tries again: a failed preload must not send every formula to source
        mathfieldReady = null;
        return false;
      });
  }
  return mathfieldReady;
}

/** Fetches MathLive (about 800 KB) while the browser is idle, so the first formula click need not wait for it. */
export function preloadMathlive(): void {
  if (mathfieldReady) return;
  const idle = (window as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
  if (idle) idle(() => { void ensureMathlive(); }, { timeout: 5000 });
  else setTimeout(() => { void ensureMathlive(); }, 2000);
}

/**
 * From the click (or Ctrl+Enter) that opens the formula editor until its
 * field has focus, which waits for MathLive to load, keys would edit the
 * text at its old caret. The text gives up the keyboard at once, so no input
 * path (IME, a phone's keyboard) reaches it. What the keys type is held for
 * the field, and dropped if the formula opens as source instead. Escape, a
 * press anywhere but the formula editor or focus going elsewhere (the command
 * palette) gives up opening it, and keys work as usual again at once.
 */
function holdKeys(view: EditorView, giveUp: (focusView: boolean) => void) {
  let typed = '';
  let pop: HTMLElement | null = null;
  let held = true;
  const release = () => {
    if (!held) return '';
    held = false;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', elsewhere, true);
    window.removeEventListener('focusin', elsewhere, true);
    return typed;
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      release();
      giveUp(true);
      return;
    }
    // the page's shortcuts; AltGr (Ctrl+Alt) and ⌥ type characters
    if (e.metaKey || (e.ctrlKey && !e.altKey)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Backspace') typed = [...typed].slice(0, -1).join('');
    else if ([...e.key].length === 1) typed += e.key;
  };
  const elsewhere = (e: Event) => {
    if (pop && e.target instanceof Node && pop.contains(e.target)) return;
    release();
    giveUp(false);
  };
  view.contentDOM.blur();
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('mousedown', elsewhere, true);
  window.addEventListener('focusin', elsewhere, true);
  return {
    /** The formula editor is on the page: presses inside it are not elsewhere. */
    shown(el: HTMLElement) { pop = el; },
    /** Stops holding; returns what was typed meanwhile. */
    release,
  };
}

/**
 * The part of a formula's source the formula editor edits: all of it but a
 * \label at its start or end (a numbered equation's), with the space around
 * that label. The label stays as written, and so does its place.
 */
export function formulaSpan(source: string): { from: number; to: number } {
  const lead = /^\s*\\label\s*\{[^{}]*\}\s*/.exec(source);
  const from = lead ? lead[0].length : 0;
  const trail = /\s*\\label\s*\{[^{}]*\}\s*$/.exec(source.slice(from));
  return { from, to: trail ? source.length - trail[0].length : source.length };
}

/**
 * Why MathLive may not edit this formula, or null when it may. It
 * serialises the whole formula its own way: comments and line breaks
 * vanish, alignment `&` and `\\` come back escaped or merged, \label and
 * \tag move. Those go to source editing. Line breaks around the formula
 * (`\begin{equation}` on a line of its own) are outside every token, and an
 * edit keeps them as they are; so is a \label at either end (formulaSpan).
 */
export function mathliveBlocker(source: string): string | null {
  const span = formulaSpan(source);
  const formula = source.slice(span.from, span.to);
  if (formula.trim().includes('\n')) return 'This formula is written on several lines, so it opens in the source: the formula editor would join them.';
  const cmd = /\\(label|tag|notag|nonumber|begin|end|intertext|ref|eqref)(?![A-Za-z])/.exec(formula);
  if (cmd) return `This formula uses \\${cmd[1]} inside it, so it opens in the source: the formula editor would move or drop it.`;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i];
    if (ch === '\\') {
      if (formula[i + 1] === '\\') return ALIGNED;
      i++;
    } else if (ch === '&') {
      return ALIGNED;
    } else if (ch === '%') {
      return 'This formula has a comment, so it opens in the source: the formula editor would drop it.';
    }
  }
  return null;
}

const ALIGNED = 'This formula has alignment (& or \\\\), so it opens in the source: the formula editor would rewrite it.';
const REWRITTEN = 'The formula editor would write this formula differently, so it opens in the source.';

export function mathliveCanEdit(source: string): boolean {
  return mathliveBlocker(source) === null;
}

/** A TeX token with the source span it stands for (a brace group around a single token included). */
export interface MathToken { text: string; from: number; to: number }

/** Commands whose braced argument is text, where spaces are part of what is written. */
const TEXT_ARG = /^\\(?:text(?!style$)[a-z]*|mbox|hbox|fbox|makebox|framebox|emph)$/;

/**
 * `source` as TeX tokens, math-mode whitespace dropped and every brace group
 * holding a single token collapsed into that token: the form in which
 * MathLive's rewritings (`x^{2}` → `x^2`, `\frac{1}{2}` → `\frac12`,
 * spacing) compare equal to what the author wrote, while each token still
 * knows its bytes. Inside a text argument (`\text{a b}`) a run of spaces is a
 * token of its own, so adding or removing one is an edit.
 */
export function mathTokens(source: string): MathToken[] {
  let toks: MathToken[] = [];
  let depth = 0;
  // the brace depth of the open text argument, -1 in math
  let textDepth = -1;
  let textNext = false;
  for (let i = 0; i < source.length;) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      let j = i + 1;
      while (j < source.length && /\s/.test(source[j])) j++;
      if (textDepth >= 0) toks.push({ text: ' ', from: i, to: j });
      i = j;
      continue;
    }
    if (ch === '\\') {
      const m = /^\\(?:[A-Za-z]+\*?|[^A-Za-z])?/.exec(source.slice(i))!;
      toks.push({ text: m[0], from: i, to: i + m[0].length });
      textNext = textDepth < 0 && TEXT_ARG.test(m[0]);
      i += m[0].length;
      continue;
    }
    if (ch === '{') {
      depth++;
      if (textNext) textDepth = depth;
    } else if (ch === '}') {
      if (depth === textDepth) textDepth = -1;
      depth = Math.max(0, depth - 1);
    }
    textNext = false;
    toks.push({ text: ch, from: i, to: i + 1 });
    i++;
  }
  for (let changed = true; changed;) {
    changed = false;
    const out: MathToken[] = [];
    for (let k = 0; k < toks.length; k++) {
      if (toks[k].text === '{' && toks[k + 2]?.text === '}' && toks[k + 1].text !== '{' && toks[k + 1].text !== '}') {
        out.push({ text: toks[k + 1].text, from: toks[k].from, to: toks[k + 2].to });
        k += 2;
        changed = true;
      } else {
        out.push(toks[k]);
      }
    }
    toks = out;
  }
  return toks;
}

function sameTokens(a: MathToken[], b: MathToken[]): boolean {
  return a.length === b.length && a.every((t, i) => t.text === b[i].text);
}

/** Whether MathLive reads `source` as the formula it would write itself (`canonical`). */
export function roundTrips(source: string, canonical: string): boolean {
  return sameTokens(mathTokens(source), mathTokens(canonical));
}

/**
 * The edit to the author's `raw` formula for a change made in MathLive.
 * `c0`/`c1` are MathLive's canonical serialisations before and after (they
 * differ only where the person changed something); `s1` is its everyday
 * serialisation after, which keeps untouched atoms as written and supplies
 * the new text. Only the tokens that changed are replaced: spacing, braces
 * and everything else outside them stay byte-for-byte. Null when the forms
 * don't line up, so nothing safe can be written.
 */
export function mathEdit(raw: string, c0: string, c1: string, s1: string): { from: number; to: number; insert: string } | null {
  const a0 = mathTokens(raw);
  const k0 = mathTokens(c0);
  const k1 = mathTokens(c1);
  const t1 = mathTokens(s1);
  if (!sameTokens(a0, k0)) return null;
  // the new text comes from s1 when it is the same formula as c1, else from c1 itself
  const src = sameTokens(t1, k1) ? { text: s1, toks: t1 } : { text: c1, toks: k1 };
  let p = 0;
  while (p < k0.length && p < k1.length && k0[p].text === k1[p].text) p++;
  let q = 0;
  while (q < k0.length - p && q < k1.length - p && k0[k0.length - 1 - q].text === k1[k1.length - 1 - q].text) q++;
  const end0 = k0.length - q;
  const end1 = k1.length - q;
  let from: number;
  let to: number;
  if (p < end0) {
    from = a0[p].from;
    to = a0[end0 - 1].to;
  } else {
    // pure insertion: after the previous token, or before the first one
    from = to = p > 0 ? a0[p - 1].to : (a0[0]?.from ?? raw.length - (raw.length - raw.trimStart().length));
  }
  let insert = p < end1 ? src.text.slice(src.toks[p].from, src.toks[end1 - 1].to) : '';
  // a control word must not run into a letter that follows it
  const word = /\\[A-Za-z]+$/;
  const before = raw.slice(0, from);
  const after = raw.slice(to);
  if (insert) {
    if (word.test(before) && /^[A-Za-z]/.test(insert)) insert = ` ${insert}`;
    if (word.test(insert) && /^[A-Za-z]/.test(after)) insert = `${insert} `;
  } else if (word.test(before) && /^[A-Za-z]/.test(after)) {
    insert = ' ';
  }
  return { from, to, insert };
}

/**
 * The document's macros, as MathLive takes them: never expanded, so the
 * formula's canonical form and what is written back keep `\R` as typed,
 * and one unit, so a macro's expansion cannot be edited from inside.
 */
function setMacros(mf: MathField, macros: MacroSet): boolean {
  if (!macros.key) return false;
  const field = mf as unknown as { macros: Record<string, unknown> };
  const own = Object.fromEntries(Object.entries(macros.defs).map(([name, m]) => [name, { def: m.def, args: m.args, captureSelection: true, expand: false }]));
  try {
    field.macros = { ...field.macros, ...own };
    return true;
  } catch {
    return false; // not mounted: the formula is read without them and opens as source if it needs them
  }
}

let openPopover: { close(focusView: boolean): void } | null = null;
let openSeq = 0;

const LOAD_FAILED = 'Could not load the formula editor. Reload the page.';
const DISCARDED = 'Your change to the formula was discarded. Press Enter or Done to keep a change.';

/**
 * Puts a fixed-position popover under the formula at `rect`, above it when
 * there is no room below, clear of the on-screen keyboard. A formula
 * scrolled out of the editor's area (`area`) keeps the popover at that edge.
 */
function placePopover(pop: HTMLElement, rect: DOMRect, area?: DOMRect) {
  const kb = keyboard();
  const vv = window.visualViewport;
  let bottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
  if (kb?.visible && kb.boundingRect.height > 0) bottom = Math.min(bottom, kb.boundingRect.top);
  const clamp = (y: number) => (area ? Math.min(Math.max(y, area.top), area.bottom) : y);
  const formulaTop = clamp(rect.top);
  const formulaBottom = clamp(rect.bottom);
  const h = pop.offsetHeight;
  const w = pop.offsetWidth;
  let top = formulaBottom + 6;
  if (top + h > bottom - 8) top = formulaTop - 6 - h; // above the formula
  if (top < 8) top = Math.max(8, bottom - 8 - h);
  pop.style.top = `${top}px`;
  pop.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - w - 8))}px`;
}

/**
 * What shows at the formula while MathLive loads, so the click is seen to do
 * something. Presses go through it to the text, where they give up opening.
 */
function loadingShell(rect: DOMRect): HTMLElement {
  const shell = document.createElement('div');
  shell.className = 'vis-math-popover';
  shell.setAttribute('data-testid', 'math-popover-loading');
  shell.setAttribute('role', 'status');
  shell.style.position = 'fixed';
  shell.style.pointerEvents = 'none';
  const line = document.createElement('div');
  line.className = 'vis-math-popover__notice';
  line.textContent = 'Loading the formula editor…';
  shell.appendChild(line);
  document.body.appendChild(shell);
  placePopover(shell, rect);
  return shell;
}

export function closeMathPopover(): void {
  openSeq++;
  openPopover?.close(false);
}

function keyboard(): VirtualKeyboard | undefined {
  return (window as { mathVirtualKeyboard?: VirtualKeyboard }).mathVirtualKeyboard;
}

export async function openMathEditor(view: EditorView, target: MathTarget): Promise<void> {
  closeMathPopover();
  const seq = ++openSeq;
  // the formula follows edits above it (or a collaborator's) while the editor is open
  const span = formulaSpan(view.state.doc.sliceString(target.innerFrom, target.innerTo));
  const range = trackRange(view, target.innerFrom + span.from, target.innerFrom + span.to);
  /** Shows the formula's source; `why` tells the person why the formula editor did not open. */
  const toSource = (why?: string | null) => {
    if (why) visualNotice(why, 'info');
    untrack(view, range);
    if (range.live) {
      const head = view.state.selection.main.head;
      if (head < range.from || head > range.to) {
        view.dispatch({ selection: { anchor: Math.min(range.from, view.state.doc.length) }, scrollIntoView: true });
      }
    }
    view.focus();
  };
  const blocked = mathliveBlocker(view.state.doc.sliceString(range.from, range.to));
  if (blocked) return toSource(blocked);
  const keys = holdKeys(view, (focusView) => {
    if (seq !== openSeq) return;
    closeMathPopover();
    if (focusView) view.focus();
  });
  let shell: { close(): void } | null = null;
  if (!mathliveLoaded) {
    const el = loadingShell(target.rect);
    shell = { close: () => { el.remove(); if (openPopover === shell) openPopover = null; } };
    openPopover = shell;
  }
  const ok = await ensureMathlive();
  shell?.close();
  if (seq !== openSeq) { keys.release(); untrack(view, range); return; }
  const source = view.state.doc.sliceString(range.from, range.to);
  if (!ok) visualNotice(LOAD_FAILED);
  if (!ok || !range.live || !mathliveCanEdit(source)) { keys.release(); return toSource(ok && range.live ? mathliveBlocker(source) : null); }

  const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  // MathLive's virtual keyboard (on touch devices) styles itself from a [theme] ancestor
  document.body.setAttribute('theme', theme);

  const pop = document.createElement('div');
  keys.shown(pop);
  pop.className = 'vis-math-popover';
  pop.setAttribute('data-testid', 'math-popover');
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-modal', 'true');
  pop.setAttribute('aria-label', 'Edit formula');
  pop.style.position = 'fixed';
  pop.style.visibility = 'hidden';

  const mf = document.createElement('math-field') as MathField;
  mf.setAttribute('data-testid', 'math-field');
  mf.setAttribute('aria-label', 'Formula');
  mf.setAttribute('theme', theme);
  mf.value = source;
  pop.appendChild(mf);

  const notice = document.createElement('div');
  notice.className = 'vis-math-popover__notice';
  notice.setAttribute('role', 'alert');
  notice.setAttribute('data-testid', 'math-popover-notice');
  notice.hidden = true;
  pop.appendChild(notice);

  const bar = document.createElement('div');
  bar.className = 'vis-math-popover__bar';
  const done = document.createElement('button');
  done.textContent = 'Done';
  done.title = 'Save the formula (Enter)';
  done.className = 'btn btn--primary vis-math-popover__btn';
  done.setAttribute('data-testid', 'math-popover-done');
  const tex = document.createElement('button');
  tex.textContent = SOURCE_BUTTON.label;
  tex.title = SOURCE_BUTTON.title;
  tex.className = 'btn vis-math-popover__btn';
  tex.setAttribute('data-testid', 'math-popover-source');
  bar.append(done, tex);
  pop.appendChild(bar);
  document.body.appendChild(pop);
  // the field reads its macros once mounted; the formula is parsed again with them
  if (setMacros(mf, macrosOf(view.state))) mf.value = source;

  // MathLive's own canonical form of the untouched formula, read once it is
  // mounted: the baseline an edit is diffed against. A formula it would
  // write differently (beyond spacing and optional braces) goes to source.
  const canonical = () => (mf as unknown as { getValue(format: string): string }).getValue('latex-expanded');
  const c0 = canonical();
  if (!roundTrips(source, c0)) {
    pop.remove();
    keys.release();
    return toSource(REWRITTEN);
  }

  // Where the formula is now: the drawing that was clicked while it is still
  // there, else whatever stands at the formula's source. A redraw (KaTeX
  // arriving while MathLive loaded) replaces the clicked drawing, so the
  // click's rect is only a fallback.
  let rect = target.rect;
  const formulaRect = (): DOMRect => {
    if (target.el?.isConnected) return target.el.getBoundingClientRect();
    const a = range.live ? view.coordsAtPos(range.from, 1) : null;
    const b = range.live ? view.coordsAtPos(range.to, -1) : null;
    if (!a || !b) return rect;
    const top = Math.min(a.top, b.top);
    return new DOMRect(a.left, top, Math.max(1, b.right - a.left), Math.max(a.bottom, b.bottom) - top);
  };
  const place = () => { placePopover(pop, rect, view.scrollDOM.getBoundingClientRect()); };
  let follow = 0;
  const onScroll = () => {
    if (follow) return;
    follow = requestAnimationFrame(() => { follow = 0; rect = formulaRect(); place(); });
  };
  range.updated = onScroll;

  let overwrite = false;
  const say = (text: string) => { notice.textContent = text; notice.hidden = false; place(); };
  let gone = () => {};
  const close = (focusView: boolean) => {
    if (openPopover !== handle) return;
    openPopover = null;
    gone();
    untrack(view, range);
    window.removeEventListener('mousedown', onOutside, true);
    keyboard()?.removeEventListener('geometrychange', place);
    window.visualViewport?.removeEventListener('resize', place);
    view.scrollDOM.removeEventListener('scroll', onScroll);
    cancelAnimationFrame(follow);
    keyboard()?.hide?.();
    // blurred while still connected: MathLive keeps global focus state, and a
    // field removed while focused leaves the next one unable to take focus
    (mf as unknown as { blur(): void }).blur();
    pop.remove();
    if (focusView && range.live) view.focus();
  };
  const handle = { close };

  const changed = () => canonical() !== c0;
  /**
   * Writes the person's change, if any, and closes; true once closed. Where
   * it can't be written as it is (the formula was deleted or someone else
   * changed it meanwhile, or the change would rewrite the rest), it says why
   * and stays open. Only Done, after that notice, replaces another person's
   * change.
   */
  const save = (focusView: boolean): boolean => {
    const c1 = canonical();
    const s1 = mf.value;
    if (c1 === c0 || !range.live) {
      close(focusView);
      return true;
    }
    const current = view.state.doc.sliceString(range.from, range.to);
    if (current !== source) {
      // never silently: the person decides whether their version replaces the other one
      if (range.from === range.to) {
        done.disabled = true;
        say('This formula was deleted while you were editing it. Nothing was written.');
        return false;
      }
      if (!overwrite) {
        overwrite = true;
        say('Someone else changed this formula while you were editing it. Press Done to replace it with your version.');
        return false;
      }
      view.dispatch({ changes: { from: range.from, to: range.to, insert: s1 }, userEvent: 'input.visual' });
      close(focusView);
      return true;
    }
    const edit = mathEdit(source, c0, c1, s1);
    if (!edit) {
      say(`This change can't be written without rewriting the rest of the formula, so nothing was written. Press ${SOURCE_BUTTON.label} to make it in the LaTeX instead.`);
      return false;
    }
    view.dispatch({ changes: { from: range.from + edit.from, to: range.from + edit.to, insert: edit.insert }, userEvent: 'input.visual' });
    close(focusView);
    return true;
  };
  const discard = (focusView: boolean) => {
    const lost = changed();
    close(focusView);
    if (lost) visualNotice(DISCARDED, 'info');
  };
  done.onclick = () => { save(true); };
  tex.onclick = () => { close(false); toSource(); };
  // MathLive fires change on Enter (its on-screen keyboard's too) and on blur:
  // with the field still focused it is Enter, which is Done
  mf.addEventListener('change', () => {
    if (document.activeElement !== mf || openPopover !== handle) return;
    setTimeout(() => { if (openPopover === handle) done.click(); });
  });

  // capture: MathLive handles Escape and Tab inside its field before bubbling
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      discard(true);
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      done.click();
    } else if (e.key === 'Tab') {
      const order: HTMLElement[] = [mf, done, tex];
      const i = order.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); e.stopPropagation(); tex.focus(); }
      else if (!e.shiftKey && i === order.length - 1) { e.preventDefault(); e.stopPropagation(); mf.focus(); }
    }
  }, true);
  // keep the page's own shortcuts out of the field
  pop.addEventListener('keydown', (e) => e.stopPropagation());
  // a press outside saves a change; one that can't be saved is held once, so its notice is read
  let held = false;
  const onOutside = (e: MouseEvent) => {
    const t = e.target as Node;
    if (pop.contains(t) || (t instanceof Element && t.closest('.ML__keyboard, .ui-menu-container'))) return;
    if (held) return discard(false);
    if (save(false)) return;
    held = true;
    e.preventDefault();
    e.stopPropagation();
  };
  window.addEventListener('mousedown', onOutside, true);
  keyboard()?.addEventListener('geometrychange', place);
  window.visualViewport?.addEventListener('resize', place);
  view.scrollDOM.addEventListener('scroll', onScroll, { passive: true });

  openPopover = handle;
  rect = formulaRect();
  place();
  pop.style.visibility = '';
  // last, with nothing after it that can throw: a count left up would hide the tour for good
  gone = dialogOpened();
  // after the click that opened it has finished: MathLive takes focus asynchronously
  requestAnimationFrame(() => {
    const typed = keys.release();
    if (openPopover !== handle) return;
    mf.focus();
    // one character at a time, as typing them would: a key MathLive takes as a shortcut is not inserted again
    const field = mf as unknown as { executeCommand(cmd: [string, ...unknown[]]): boolean };
    for (const ch of typed) field.executeCommand(['typedText', ch, { focus: true, feedback: false, simulateKeystroke: true }]);
  });
}
