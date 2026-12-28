import type { TextRange } from './pdfFind';
import { PAGE_END, type Passage } from './pdfPassage';

/**
 * The page text layers of the PDF preview (pdf.js's TextLayer): what keeps a
 * selection over them sane, and Find's marks in them.
 */

/** A drawn text layer: its span for each text item, that item's string, and
 *  the items Find has marked. */
export interface TextSpans { divs: HTMLElement[]; strs: string[]; marked: Set<number> }

/** A match to mark: its spans of the items, and whether it is the one Find is on. */
export interface Hit { ranges: readonly TextRange[]; current: boolean }

/**
 * Wraps each hit's part of each span in a mark, after giving back their text
 * to the spans marked before. A span's string never changes, so its width
 * (pdf.js scales each span to its glyphs) stays right.
 */
export function markHits(spans: TextSpans, hits: readonly Hit[]): void {
  for (const k of spans.marked) spans.divs[k].textContent = spans.strs[k];
  spans.marked.clear();
  const parts = new Map<number, { from: number; to: number; current: boolean }[]>();
  for (const h of hits) {
    for (const r of h.ranges) {
      let list = parts.get(r.item);
      if (!list) parts.set(r.item, (list = []));
      list.push({ from: r.from, to: r.to, current: h.current });
    }
  }
  for (const [k, list] of parts) {
    const div = spans.divs[k], str = spans.strs[k];
    if (!div || str == null) continue;
    list.sort((a, b) => a.from - b.from);
    const nodes: Node[] = [];
    let at = 0;
    for (const p of list) {
      if (p.from < at || p.to <= p.from) continue;
      if (p.from > at) nodes.push(document.createTextNode(str.slice(at, p.from)));
      const mark = document.createElement('mark');
      mark.className = p.current ? 'pdf-hit pdf-hit--current' : 'pdf-hit';
      mark.dataset.testid = 'pdf-find-hit';
      mark.textContent = str.slice(p.from, p.to);
      nodes.push(mark);
      at = p.to;
    }
    if (at < str.length) nodes.push(document.createTextNode(str.slice(at)));
    div.replaceChildren(...nodes);
    spans.marked.add(k);
  }
}

/** Text layers that take part in selecting, each with its end block. */
const layers = new Map<HTMLElement, HTMLElement>();
let listening: AbortController | null = null;

/**
 * Lets a selection be made over `layer` as in pdf.js's own viewer
 * (TextLayerBuilder): the layer ends in a block that, while a selection is
 * made over the layer, covers the page beneath its text. A drag across the
 * gap between two lines then extends the selection to the line under the
 * pointer, not to the end of the layer. Chromium also needs the block moved
 * to just past the selection's moving end.
 */
export function bindSelection(layer: HTMLElement): void {
  const end = document.createElement('div');
  end.className = 'endOfContent';
  layer.append(end);
  layer.addEventListener('mousedown', () => layer.classList.add('selecting'));
  layers.set(layer, end);
  listen();
}

export function unbindSelection(layer: HTMLElement): void {
  layers.delete(layer);
  if (!layers.size) {
    listening?.abort();
    listening = null;
  }
}

// Runs on every selection change in the app, the editor's caret moves too:
// a layer that is already reset is left untouched.
function reset(end: HTMLElement, layer: HTMLElement) {
  if (layer.lastChild !== end) layer.append(end);
  if (end.style.width || end.style.height) {
    end.style.width = '';
    end.style.height = '';
  }
  if (layer.classList.contains('selecting')) layer.classList.remove('selecting');
}

const layerOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest('.pdf-text') ?? null;

/** The place in a text layer under the pointer; null off the pages' text. */
function caretAt(e: PointerEvent): { node: Node; offset: number } | null {
  if (!(e.target instanceof Element) || !e.target.closest('.pdf-text > span')) return null;
  const at = document.caretPositionFromPoint?.(e.clientX, e.clientY);
  return at && at.offsetNode instanceof Text && layerOf(at.offsetNode) ? { node: at.offsetNode, offset: at.offset } : null;
}

function listen() {
  if (listening) return;
  listening = new AbortController();
  const { signal } = listening;
  let down = false;
  let prev: Range | null = null;
  // Firefox selects across the gaps by itself.
  const gecko = typeof CSS !== 'undefined' && CSS.supports('-moz-appearance', 'none');
  const resetAll = () => layers.forEach(reset);
  // Where a mouse press began in the text. Chromium loses it for some presses,
  // most at the start of a line: the selection then stays empty however far the drag goes.
  let pressed: { node: Node; offset: number } | null = null;
  let dragged = false; // a plain click keeps its caret
  document.addEventListener('pointerdown', (e) => {
    down = true;
    dragged = false;
    pressed = e.pointerType === 'mouse' && e.button === 0 && !e.shiftKey ? caretAt(e) : null;
  }, { signal });
  document.addEventListener('pointermove', () => { dragged = true; }, { signal, passive: true });
  document.addEventListener('pointerup', () => { down = false; resetAll(); }, { signal });
  window.addEventListener('blur', () => { down = false; resetAll(); }, { signal });
  document.addEventListener('keyup', () => { if (!down) resetAll(); }, { signal });
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount) { resetAll(); return; }
    if (down && dragged && pressed?.node.isConnected && sel.isCollapsed && sel.focusNode && layerOf(sel.focusNode)
      && (sel.focusNode !== pressed.node || sel.focusOffset !== pressed.offset)) {
      sel.setBaseAndExtent(pressed.node, pressed.offset, sel.focusNode, sel.focusOffset);
    }
    const active = new Set<HTMLElement>();
    for (let i = 0; i < sel.rangeCount; i++) {
      const range = sel.getRangeAt(i);
      for (const layer of layers.keys()) if (!active.has(layer) && range.intersectsNode(layer)) active.add(layer);
    }
    for (const [layer, end] of layers) {
      if (!active.has(layer)) reset(end, layer);
      else if (!layer.classList.contains('selecting')) layer.classList.add('selecting');
    }
    if (gecko || !active.size) { prev = null; return; }
    const range = sel.getRangeAt(0);
    const startMoved = !!prev && (range.compareBoundaryPoints(Range.END_TO_END, prev) === 0 || range.compareBoundaryPoints(Range.START_TO_END, prev) === 0);
    const node = startMoved ? range.startContainer : range.endContainer;
    const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node instanceof Element ? node : null;
    // The item's span itself, also when the end is inside one of Find's marks.
    const span = el?.closest<HTMLElement>('.pdf-text > span');
    const layer = span?.parentElement;
    const end = layer && layers.get(layer);
    if (span && layer && end) {
      end.style.width = layer.style.width;
      end.style.height = layer.style.height;
      layer.insertBefore(end, startMoved ? span : span.nextSibling);
    }
    prev = range.cloneRange();
  }, { signal });
}

/** The text of `range` in the text layers under `root`, with what stands
 *  before and after it on the pages drawn. A line's end counts as a line break:
 *  the text layer marks it with a <br>, which a range's own text leaves out. */
export function passageOf(root: HTMLElement, range: Range): Passage {
  const out: Passage = { before: '', text: '', after: '' };
  for (const layer of root.querySelectorAll('.pdf-text')) {
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const str = n instanceof Text ? n.data : n.nodeName === 'BR' ? '\n' : '';
      if (!str) continue;
      if (!range.intersectsNode(n)) { out[range.comparePoint(n, 0) < 0 ? 'before' : 'after'] += str; continue; }
      const from = n === range.startContainer ? range.startOffset : 0;
      const to = n === range.endContainer ? range.endOffset : str.length;
      out.before += str.slice(0, from);
      out.text += str.slice(from, to);
      out.after += str.slice(to);
    }
    if (out.after) out.after += PAGE_END;
    else if (out.text) out.text += PAGE_END;
    else out.before += PAGE_END;
  }
  return out;
}

/** The printed lines `range` covers a part of, each from its first to its last item: the text layer ends one with a <br>. */
export function linesOf(root: HTMLElement, range: Range): { left: number; right: number; top: number; bottom: number }[] {
  const out: { left: number; right: number; top: number; bottom: number }[] = [];
  for (const layer of root.querySelectorAll('.pdf-text')) {
    if (!range.intersectsNode(layer)) continue;
    let line: Element[] = [];
    const end = () => {
      const covered = line.some((s) => {
        if (!range.intersectsNode(s)) return false;
        const part = document.createRange();
        part.selectNodeContents(s);
        if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
        if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
        return !!part.toString().trim();
      });
      if (covered) {
        const r = line.map((s) => s.getBoundingClientRect()).filter((b) => b.width > 0);
        if (r.length) out.push({ left: Math.min(...r.map((b) => b.left)), right: Math.max(...r.map((b) => b.right)), top: r[0].top, bottom: r[0].bottom });
      }
      line = [];
    };
    // a tagged PDF groups its items in spans of their own
    for (const el of layer.querySelectorAll('span, br')) {
      if (el.nodeName === 'BR') end();
      else if (!el.querySelector('span')) line.push(el);
    }
    end();
  }
  return out;
}

/** An end of a selection as a page's text item and the character in it. */
interface TextPlace { page: number; item: number; at: number; str: string }

function placeIn(pages: ReadonlyMap<number, TextSpans>, node: Node | null, offset: number): TextPlace | null {
  if (!node) return null;
  for (const [page, { divs, strs }] of pages) {
    const item = divs.findIndex((d) => d.contains(node));
    if (item < 0) continue;
    // Find's marks split an item's text into several nodes
    const upTo = document.createRange();
    upTo.setStart(divs[item], 0);
    upTo.setEnd(node, offset);
    return { page, item, at: upTo.toString().length, str: strs[item] };
  }
  return null;
}

function nodeAt(pages: ReadonlyMap<number, TextSpans>, { page, item, at, str }: TextPlace): [Node, number] | null {
  const spans = pages.get(page);
  if (!spans || spans.strs[item] !== str) return null;
  const walker = document.createTreeWalker(spans.divs[item], NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(), left = at; n; n = walker.nextNode()) {
    const { length } = (n as Text).data;
    if (left <= length) return [n, left];
    left -= length;
  }
  return null;
}

/**
 * The selection over the pages `from`, to be made again over the pages that
 * replace them: the browser drops one whose elements go. Call this before
 * they are replaced and what it returns after. Text that reads otherwise in
 * the new pages is not selected.
 */
export function carrySelection(from: ReadonlyMap<number, TextSpans>): (to: ReadonlyMap<number, TextSpans>) => void {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed) return () => {};
  const text = sel.toString();
  const anchor = placeIn(from, sel.anchorNode, sel.anchorOffset), focus = placeIn(from, sel.focusNode, sel.focusOffset);
  if (!anchor || !focus) return () => {};
  return (to) => {
    const a = nodeAt(to, anchor), f = nodeAt(to, focus);
    if (!a || !f) return;
    sel.setBaseAndExtent(...a, ...f);
    if (sel.toString() !== text) sel.removeAllRanges();
  };
}
