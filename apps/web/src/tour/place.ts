import { placeMenu, type MenuAnchor } from '../util/menuModel';

/** Where the tour card goes on a desktop, and the ring around its target. */

export interface Box { left: number; top: number; right: number; bottom: number }

/** What else is on screen that the card weighs where it goes. */
export interface Areas {
  /** The editor's text. */
  text: Box | null;
  /** What the stop describes beyond its target (the sidebar it opened). */
  about: Box | null;
  /** The PDF below its header: the place to go when nothing beside the target is free. */
  pdf: Box | null;
  /** Bars of controls the card must not hide: the toolbar, the PDF's header. */
  controls: Box[];
  /** Toasts on screen. */
  toasts: Box | null;
  /** Inside a large target, the controls it is about (the starting points, Import a ZIP). */
  inside: Box[];
}

export const NO_AREAS: Areas = { text: null, about: null, pdf: null, controls: [], toasts: null, inside: [] };

/** Card to target, and card to the window's edge. */
export const GAP = 12;
/** Farther from its target than this, the card draws a line to it (a card
 *  below the PDF's header, under a toolbar button, is nearer). */
export const FAR = 72;

export const area = (b: Box) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
export const meets = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const overlap = (a: Box, b: Box) => area({ left: Math.max(a.left, b.left), top: Math.max(a.top, b.top), right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom) });

/** A target that fills much of the window (the PDF, the shelf, the starting points). */
export const isBig = (t: Box, vw: number, vh: number) => area(t) > vw * vh * 0.2;

/** How far the ring sits outside its target: clear of the target's own text, more so around a large one. */
export const ringOffset = (t: Box, vw: number, vh: number) => (isBig(t, vw, vh) ? 8 : 6);

export const ringBox = (t: Box, vw: number, vh: number): Box => {
  const o = ringOffset(t, vw, vh);
  return { left: t.left - o, top: t.top - o, right: t.right + o, bottom: t.bottom + o };
};

/** The shortest distance between two boxes; 0 when they touch or overlap. */
export function distance(a: Box, b: Box): number {
  const dx = Math.max(0, b.left - a.right, a.left - b.right);
  const dy = Math.max(0, b.top - a.bottom, a.top - b.bottom);
  return Math.hypot(dx, dy);
}

export interface Placement { left: number; top: number; far: boolean }

/** Next to the target and never over it, what it describes or a bar of
 *  controls; then off the editor's text and the toasts. When nothing beside
 *  the target is free, the PDF below its header, as near the target as it
 *  goes, and `far` says a line should join them. A target that fills much of
 *  the window gets the card outside it when there is room, else on a free
 *  part of it, clear of the controls inside it. */
export function placeCard(t: Box, w: number, h: number, vw: number, vh: number, areas: Areas): Placement {
  const big = isBig(t, vw, vh);
  const rect = ringBox(t, vw, vh);
  // the 5px menu padding placeMenu allows for on a side placement is added back
  const outer = { left: rect.left - GAP - 5, right: rect.right + GAP + 5 };
  const anchors: MenuAnchor[] = [
    { type: 'rect', rect, placement: 'bottom-start', gap: GAP },
    { type: 'rect', rect, placement: 'bottom-end', gap: GAP },
    { type: 'rect', rect, placement: 'right-start', outer },
    { type: 'point', x: rect.left - GAP - w, y: rect.top },
  ];
  const about = areas.about;
  if (about) anchors.push({ type: 'point', x: about.right + GAP, y: Math.max(rect.top, GAP) });
  const pdf = areas.pdf;
  if (pdf && pdf.right - pdf.left > 2 * GAP) {
    const lo = pdf.left + GAP, hi = Math.max(lo, pdf.right - GAP - w);
    const x = Math.min(hi, Math.max(lo, (rect.left + rect.right) / 2 - w / 2));
    const y = Math.min(Math.max(pdf.top + GAP, rect.top), Math.max(pdf.top + GAP, Math.min(pdf.bottom, vh) - h - GAP));
    anchors.push({ type: 'point', x, y });
    anchors.push({ type: 'point', x: lo, y: pdf.top + GAP });
    anchors.push({ type: 'point', x: lo, y: Math.min(pdf.bottom, vh) - h - GAP });
  }
  // a free part of a large target: the last resort, lower spots first
  if (big) {
    const x0 = Math.max(rect.left, 0) + GAP, x1 = Math.min(rect.right, vw) - GAP - w;
    const y0 = Math.max(rect.top, 0) + GAP, y1 = Math.min(rect.bottom, vh) - GAP - h;
    for (let y = y1; y >= y0; y -= 24) for (let x = x0; x <= Math.max(x0, x1); x += 24) anchors.push({ type: 'point', x, y });
  }

  let best: Placement | null = null;
  let bestCost = Infinity;
  for (const a of anchors) {
    const p = placeMenu(a, w, h, vw, vh, GAP);
    const box = { left: p.left, top: p.top, right: p.left + w, bottom: p.top + Math.min(h, p.maxHeight) };
    const share = (b: Box | null) => (b ? overlap(box, b) / (w * h) : 0);
    const gap = distance(box, rect);
    // over the target (a large one only as a last resort) or what it describes
    // outweighs everything; then a bar of controls, the text, a toast
    const sum = (bs: Box[]) => bs.reduce((s, c) => s + share(c), 0);
    const cost = (big ? (meets(box, rect) ? 5e3 : 0) + sum(areas.inside) * 5e4 : meets(box, rect) ? 1e6 : 0) + share(about) * 1e5
      + sum(areas.controls) * 5e4 + share(areas.text) * 1e4 + share(areas.toasts) * 1e3
      // among equals, the spot nearest the target
      + gap / 10;
    if (cost < bestCost) { best = { left: p.left, top: p.top, far: gap > FAR }; bestCost = cost; }
  }
  return best!;
}

type Point = [number, number];

/** The line from a far card to its target, as points from the ring to the
 *  card. Level with the target when the card spans its height; else along
 *  the ring's top or bottom edge, then straight into the card, so it runs
 *  beside the target's neighbours and a line of text rather than across them. */
export function connector(ring: Box, card: Box): Point[] {
  const mx = (ring.left + ring.right) / 2, my = (ring.top + ring.bottom) / 2;
  // a little way in from the card's corners, so the line meets an edge
  const inX = (x: number) => Math.min(card.right - 24, Math.max(card.left + 24, x));
  const right = card.left >= ring.right, left = card.right <= ring.left;
  if (!right && !left) return card.top >= ring.bottom ? [[inX(mx), ring.bottom], [inX(mx), card.top]] : [[inX(mx), ring.top], [inX(mx), card.bottom]];
  const sx = right ? ring.right : ring.left, ex = right ? card.left : card.right;
  if (my >= card.top + 16 && my <= card.bottom - 16) return [[sx, my], [ex, my]];
  const below = card.top > my;
  const y = below ? ring.bottom : ring.top;
  const turn = right ? card.left + 24 : card.right - 24;
  return [[sx, y], [turn, y], [turn, below ? card.top : card.bottom]];
}
