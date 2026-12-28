import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, forwardRef, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { matchesChord, useShortcutLabel, type Chord } from '../util/shortcuts';
import { pagesAt, pagesInView, pagesOnScreen, scrollTopForPage, scrollToSpot, spotAt, type PageSpot, type PdfPagesStore } from '../util/pdfPages';
import { cMapUrl, pdfjs } from '../util/pdfjs';
import { linkText, pageLinks, rectToBox, resolveDest, toPage, type DestTarget, type PageBox } from '../util/pdfLinks';
import { findCount, findMatches, findPattern, pageText, type Match, type PageText } from '../util/pdfFind';
import { bindSelection, carrySelection, markHits, linesOf, passageOf, unbindSelection, type TextSpans } from '../util/pdfText';
import type { Passage } from '../util/pdfPassage';
import { clampZoom, PDF_ZOOM_RANGE, PDF_ZOOM_STEPS, wheelZoom } from '../util/filePreview';
import { usePdfFrame } from '../pdfFrame';
import { LiveBook, type LiveFrame } from '../live/pages';
import { livePage, liveStage, liveWorker, type LivePage } from '../live/pdfPage';
import type { DrawParts, LiveClient } from '../live/client';
import { outputFileName } from '../util/outputFiles';
import { isMac } from '../platform';
import PdfFindBar from './PdfFindBar';
import PdfOutline, { type PdfOutlineItem } from './PdfOutline';
import { IconFile, IconFileAlert } from './Icons';
import type { PageViewport, PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api';

export interface PdfPaneHandle {
  /** Scroll to a page + PDF-space y and flash a highlight (forward SyncTeX). */
  showForward(page: number, y: number, h?: number): void;
  /** Scroll to a page and mark a box on it, [x0, y0, x1, y1] in pt from the page's top left (Check before submission). */
  showBox(page: number, box: [number, number, number, number]): void;
  /** Re-run the fit-to-width layout without changing zoom — the zoom label's
   *  reset is a no-op at 100%, which is exactly where a stale fit hurts. */
  refit(): void;
  /** Scroll so the top of a page (1-based, clamped) is at the top of the pane. */
  goToPage(page: number): void;
  /** Inverse SyncTeX for the middle of the view; false while no page shows. */
  sourceAtView(): boolean;
  /** Opens Find over the pages, its field focused. */
  openFind(): void;
  /** The text selected in the pages, and where it starts in PDF points; null
   *  once something was selected or clicked elsewhere in the project's text. */
  selected(): PdfSelection | null;
  /** The selection has its comment: the next one needs words selected again. */
  clearSelected(): void;
}

export interface PdfSelection extends Passage {
  page: number;
  x: number;
  y: number;
  /** The middle of the lines it covers (the first, one between, the last), where SyncTeX knows the paragraph best. */
  inside: { page: number; x: number; y: number }[];
}

/** What fitting the first page asks of the zoom: `scale` is its size at zoom 1
 *  against its printed size (1 = actual size, 96 CSS px to the inch), `page`
 *  the zoom that shows the whole page in the pane's height. */
export interface PdfFit { scale: number; page: number }

/** Fit width stops here: wider, prose runs past a comfortable measure. A
 *  document of landscape pages only (slides) may grow until a page fills the
 *  pane's height. */
const FIT_MAX = 880;
/** The pages' inset in the pane, each side, when the margin around them is on
 *  (.pdf-pane__inner's padding under data-framed); 0 when it is off. */
const FRAME_INSET = 24;

interface Props {
  pdfUrl: string | null;
  /** The branch whose PDF is shown; a change empties the pane (see below). */
  branch?: string;
  /** The document whose PDF is shown when it is not the main one; a change empties the pane as well. */
  document?: string | null;
  status: 'idle' | 'compiling' | 'ok' | 'error';
  /** The typeset has not begun: new commits are coming into the project. */
  waiting?: boolean;
  zoom?: number; // multiplier on fit-width (1 = fit width)
  /** Whether the failed compile produced actual parsed errors — gates the "fix the errors" copy. */
  hasErrors?: boolean;
  /** How many errors the run stopped on, for the empty pane's title. */
  errorCount?: number;
  /** The empty pane's action when no PDF was typeset yet; unset where the
   *  viewer cannot typeset. */
  onTypeset?(): void;
  /** Moves the caret to the first error that has a line: the empty pane's
   *  action while the errors list is in sight. */
  onFirstError?(): void;
  /** Opens the typesetting log: the action when no error has a line to go to. */
  onShowLog?(): void;
  /** What fitting the pages asks of the zoom, after each layout. */
  onFit?(fit: PdfFit): void;
  /** The pages on screen are not of the newest text. */
  stale?: boolean;
  /** What the banner over the pages says (util/pdfNote.ts). */
  staleNote?: string;
  /** A button in that note. */
  staleAction?: { label: string; onClick(): void; testId: string };
  /** What the pane says, and offers, when a run left no page to show and
   *  there are no errors to point at: a failed request, a stopped run. */
  notice?: { title: string; text: string; action?: { label: string; onClick(): void; testId: string } };
  /** onFirstOpen waits for this: the parent knows what the project holds only
   *  after its file listing arrives. */
  ready?: boolean;
  /** No .tex on the branch: the idle copy must not invite a typeset that
   *  would only fail. */
  hasTex?: boolean;
  onFirstOpen(): void;
  /** Inverse SyncTeX: user double-clicked at (page, pdfX, pdfY) in PDF points,
   *  on `text` of the page's text layer (none off it or from the keyboard). */
  onInverse?(page: number, x: number, y: number, text?: string): void;
  /** Set while the errors list is out of sight (the editor pane is hidden): brings it back. */
  onShowErrors?(): void;
  /** Receives the page on screen and the page count; null while no PDF shows. */
  pages?: PdfPagesStore;
  /** A pinch or Ctrl+wheel over the pages asks for this zoom. */
  onZoom?(zoom: number): void;
  /** Pages drawn inverted with their hues kept: a view setting, never the file. */
  darkPage?: boolean;
  /** Show the current PDF's native bookmarks over its pages. */
  outlineOpen?: boolean;
  closeOutlineOnNavigate?: boolean;
  onOutlineClose?(): void;
  onOutlineAvailable?(available: boolean): void;
  /** Draws the page being edited ahead of the typeset (live/). */
  live?: LiveClient | null;
  /** The revision of the text pdfUrl was typeset from: live pages past it stay over the new PDF. */
  liveRev?: number;
}

/** A laid-out page: its canvas, CSS pixels per PDF point, and its viewport
 *  at scale 1 (for coordinates in PDF user space). */
type PageInfo = { el: HTMLCanvasElement; scale: number; view: PageViewport };

/** Where a link goes: an address for a new tab, or a page of this PDF and
 *  the point on it, in PDF points from the page's top (null: the page top). */
type LinkTarget = { url: string } | { page: number; y: number | null };

/** How far below the pane's top a link's destination lands, in pixels. Page
 *  offsets measure from the pages' box, which starts below the stale banner
 *  when it shows: a scroll to an offset lands that point the same distance
 *  below the pinned banner, never under it. */
const LINK_MARGIN = 12;
/** The band flashed at a link's destination, in PDF points: hyperref raises
 *  its anchors a line above the target, so two lines cover the heading or
 *  the bibliography entry. */
const LINK_FLASH = 24;

/** A link's element over its page: an anchor for an address, a button for a
 *  place in this PDF. Named by the words it covers; out of the Tab order, as
 *  a page may hold dozens: Tab from the pages reaches the first one in view
 *  and the arrow keys the rest (PdfPane's onLinkKeys). */
function linkElement(box: PageBox, target: LinkTarget, words: string): HTMLElement {
  let el: HTMLElement, label: string, name: string;
  if ('url' in target) {
    const a = document.createElement('a');
    a.href = target.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    el = a;
    label = target.url;
    name = words ? `${words}: ${target.url}` : target.url;
  } else {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.destPage = String(target.page);
    if (target.y != null) b.dataset.destY = String(target.y);
    el = b;
    label = `Go to page ${target.page}`;
    name = words ? `${words}: go to page ${target.page}` : label;
  }
  el.className = 'pdf-link';
  el.dataset.testid = 'pdf-link';
  el.tabIndex = -1;
  el.title = label;
  el.setAttribute('aria-label', name);
  el.style.left = `${box.left}%`;
  el.style.top = `${box.top}%`;
  el.style.width = `${box.width}%`;
  el.style.height = `${box.height}%`;
  return el;
}

/** A typeset PDF, held for as long as its link is the one shown: a zoom or a
 *  width change lays it out again without fetching it. /output can't be
 *  cached for this: a halted run rewrites the file behind the link it keeps.
 *  `views` are its pages at scale 1; `texts` their text, read once for the
 *  text layers at every zoom and for Find (`find`, every page). */
type LoadedPdf = {
  url: string;
  pdf: PDFDocumentProxy;
  views: PageViewport[];
  texts: Map<number, Promise<TextContent>>;
  find?: Promise<FindPage[]>;
  /** The revision of the text it holds; -1 when nobody knows. */
  rev: number;
};

/** A page as Find reads it: its folded text, and its text items for where a
 *  match sits on the page. */
type FindPage = { text: PageText; items: TextItem[] };

/** A match, and where it starts on its page as fractions of the page's box. */
type FoundMatch = Match & { fx: number; fy: number; fh: number };

function textOf(doc: LoadedPdf, page: number): Promise<TextContent> {
  let text = doc.texts.get(page);
  if (!text) {
    text = doc.pdf.getPage(page).then((p) => p.getTextContent());
    doc.texts.set(page, text);
    text.catch(() => { if (doc.texts.get(page) === text) doc.texts.delete(page); });
  }
  return text;
}

// One page after the other: the worker draws pages between them.
function findPages(doc: LoadedPdf): Promise<FindPage[]> {
  doc.find ??= (async () => {
    const pages: FindPage[] = [];
    for (let i = 1; i <= doc.views.length; i++) {
      const items = (await textOf(doc, i)).items.filter((it): it is TextItem => 'str' in it);
      pages.push({ text: pageText(items), items });
    }
    return pages;
  })();
  return doc.find;
}

/** Where each match starts: its first item's baseline origin, moved along
 *  the item to the match, up to the top of the font. */
function locate(matches: Match[], pages: FindPage[], views: PageViewport[]): FoundMatch[] {
  return matches.map((m) => {
    const view = views[m.page - 1];
    const { item, from } = m.ranges[0];
    const it = pages[m.page - 1].items[item];
    const [, , c, d, e, f] = it.transform as number[];
    const size = Math.hypot(c, d) || it.height || 10;
    const x = e + (it.str.length ? (it.width * from) / it.str.length : 0);
    const [x1, y1] = toPage(view, x, f + size);
    const [x2, y2] = toPage(view, x, f);
    return { ...m, fx: Math.min(x1, x2) / view.width, fy: Math.min(y1, y2) / view.height, fh: Math.abs(y2 - y1) / view.height };
  });
}

const FIND_KEYS: Chord = { mod: true, shift: false, alt: false, key: 'f' };
const NEXT_KEYS: Chord = { mod: true, shift: false, alt: false, key: 'g' };
const PREV_KEYS: Chord = { mod: true, shift: true, alt: false, key: 'g' };

/** Pixels past the predicted view that are drawn before a layout shows, for
 *  the padding and banner the prediction leaves out. */
const DRAW_MARGIN = 40;

/** How long nothing may arrive before live pages out of view and the text under live pages are drawn. */
const LIVE_REST_MS = 400;
/** A replaced live page may still be drawn from by a layout that is just being built. */
const LIVE_KEEP_MS = 2000;

/** One layout of a document's pages at one size, built off screen: it draws
 *  the pages that will be on screen first, replaces the shown layout, and then
 *  draws pages as they come near the view. */
interface Layout {
  pdf: PDFDocumentProxy;
  doc: LoadedPdf;
  /** The zoom it was laid out at. */
  zoom: number;
  info: PageInfo[];
  frag: DocumentFragment;
  draw(i: number): void;
  drawn(i: number): boolean;
  /** Lays a page's text layer over it. */
  text(i: number): void;
  /** The pages whose text layer is drawn, by page. */
  spans: ReadonlyMap<number, TextSpans>;
  /** Resolves once every page and text layer asked for so far is drawn or has failed. */
  settled(): Promise<void>;
  /** Redraws a drawn page off screen from what stands for it now and swaps it
   *  in at once; null when there was nothing to do. */
  refresh(i: number): Promise<DrawParts | null>;
  /** The same for every drawn page. */
  refreshAll(): Promise<void>;
  /** Lays the text of pages again whose live page changed since. */
  retext(): void;
  /** Shows the first `n` pages: fewer than the PDF has, or live ones past its end. */
  setCount(n: number): void;
  /** Draws, links and lays text over pages near the view of `scroller`, and frees far ones. */
  watch(scroller: HTMLElement): void;
  /** Stops drawing and frees the canvases; the layout must be off screen. */
  stop(): void;
}

/** CSS pixels per PDF point of a page as its canvas is sized, also off
 *  screen: the text layer places its spans from it. */
const textScale = (page: PageInfo) => page.scale * ((parseFloat(page.el.style.height) / Number(page.el.dataset.h)) || 1);

function createLayout(
  doc: LoadedPdf, width: number, zoom: number, dests: Map<string, Promise<DestTarget | null>>,
  onText: (page: number, spans: TextSpans, pdf: PDFDocumentProxy) => void,
  liveOf: (page: number, rev: number) => LivePage | null,
  liveOn: () => boolean,
): Layout {
  const { pdf } = doc;
  // Virtualized rendering: every page gets a correctly-sized canvas
  // immediately (layout only, no rasterization), so scroll geometry, SyncTeX
  // offsets, and test selectors are all valid from the start. Pixels are
  // rasterized only for pages near the viewport; far offscreen pages release
  // their backing store (a 100-page paper would otherwise hold ~660 MB of
  // RGBA at zoom 1, gigabytes when zoomed).
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const states = new Map<number, 'blank' | 'rendering' | 'done'>();
  const tasks = new Set<RenderTask>();
  const linked = new Set<number>();
  let chain: Promise<void> = Promise.resolve(); // serialize worker renders
  let live = true;
  let observer: IntersectionObserver | null = null;

  const inPlace = (i: number) => liveOf(i, doc.rev);
  /** What each drawn page was drawn from; null: the typeset PDF. */
  const drawnFrom = new Map<number, LivePage | null>();

  const frag = document.createDocumentFragment();
  const makePage = (view: PageViewport, k: number): PageInfo => {
    const scale = width / view.width;
    const canvas = document.createElement('canvas');
    canvas.className = 'pdf-page';
    canvas.dataset.page = String(k + 1);
    canvas.dataset.w = String(Math.floor(view.width * scale));
    canvas.dataset.h = String(Math.floor(view.height * scale));
    canvas.style.width = `${canvas.dataset.w}px`;
    canvas.style.height = `${canvas.dataset.h}px`;
    canvas.style.background = '#fff';
    // The wrapper stacks the page's link layer on it and stays
    // unpositioned: the canvas's offsets still measure from the pages' box.
    const wrap = document.createElement('div');
    wrap.className = 'pdf-page-wrap';
    wrap.appendChild(canvas);
    states.set(k + 1, 'blank');
    return { el: canvas, scale, view };
  };
  const info: PageInfo[] = doc.views.map((view, k) => {
    const page = makePage(view, k);
    frag.appendChild(page.el.parentElement!);
    return page;
  });
  /** Sizes a page for a live page of another format, and back. */
  const fitPage = (page: PageInfo, view: PageViewport) => {
    if (Math.abs(page.view.width - view.width) < 0.01 && Math.abs(page.view.height - view.height) < 0.01) return;
    const { el } = page;
    const stretched = parseFloat(el.style.width) / Number(el.dataset.w) || 1;
    page.view = view;
    page.scale = width / view.width;
    el.dataset.w = String(Math.floor(width));
    el.dataset.h = String(Math.floor(view.height * page.scale));
    el.style.width = `${Math.floor(Number(el.dataset.w) * stretched)}px`;
    el.style.height = `${Math.floor(Number(el.dataset.h) * stretched)}px`;
  };
  // pdf.js waits for an animation frame before each stretch of drawing on
  // screen, which would put a live page a frame or two later. It draws for
  // print without waiting.
  // A live page's canvas belongs to the document its fonts are in.
  const renderLive = (proxy: PDFPageProxy, canvasContext: CanvasRenderingContext2D, viewport: PageViewport) => proxy.render({ canvasContext, viewport, intent: 'print' });

  /** A page past the PDF's end whose live page has not come yet. */
  const awaited = (i: number) => i > doc.views.length && !inPlace(i);
  const draw = (i: number) => {
    const state = states.get(i);
    if (!state || state === 'rendering' || state === 'done' || awaited(i)) return;
    states.set(i, 'rendering');
    chain = chain.then(async () => {
      const page = info[i - 1];
      try {
        // The page being typed on goes first, and one scrolled past meanwhile would only hold it up.
        await Promise.allSettled(refreshing.values());
        if (observer && liveOn() && !near.has(i)) return;
        if (!live || !page || awaited(i) || states.get(i) === 'done') return;
        inHand = i;
        const used = inPlace(i);
        const proxy = await (used ? used.open() : pdf.getPage(i));
        if (!live) return;
        fitPage(page, used ? proxy.getViewport({ scale: 1 }) : doc.views[i - 1]);
        const viewport = proxy.getViewport({ scale: page.scale });
        const canvas = page.el;
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        const cctx = canvas.getContext('2d')!;
        const off = used ? sheet(true) : canvas;
        if (used) { off.width = canvas.width; off.height = canvas.height; }
        const octx = off.getContext('2d')!;
        octx.scale(dpr, dpr);
        const task = used ? renderLive(proxy, octx, viewport) : proxy.render({ canvasContext: octx, viewport });
        tasks.add(task);
        try { await task.promise; if (used) cctx.drawImage(off, 0, 0); } finally { tasks.delete(task); if (used) putBack(off); }
        if (!live) return;
        states.set(i, 'done');
        drawnFrom.set(i, used);
        if (inPlace(i) !== used) void refresh(i).catch(() => { /* logged by whoever brought the page */ });
      } catch (err) {
        if (live && (err as { name?: string })?.name !== 'RenderingCancelledException') console.error('[pdf] page render failed', err);
      } finally {
        inHand = 0;
        if (states.get(i) === 'rendering') states.set(i, 'blank');
      }
    });
  };

  /** The pages close enough to the view to be drawn. */
  const near = new Set<number>();
  /** The page `draw` is drawing. */
  let inHand = 0;
  const refreshing = new Map<number, Promise<unknown>>();
  const spare: HTMLCanvasElement[] = [];
  const sheet = (forLive: boolean): HTMLCanvasElement => {
    const owner = forLive ? liveStage() : document;
    const k = spare.findIndex((c) => c.ownerDocument === owner);
    return k >= 0 ? spare.splice(k, 1)[0] : owner.createElement('canvas');
  };
  const putBack = (off: HTMLCanvasElement) => { if (live) spare.push(off); else off.width = off.height = 0; };
  // A live page does not wait in line behind the pages scrolled past.
  const swappable = (i: number) => states.get(i) === 'done' || (near.has(i) && inHand !== i && !!inPlace(i));
  const refresh = (i: number): Promise<DrawParts | null> => {
    const page = info[i - 1];
    if (!live || !page || !swappable(i) || refreshing.has(i) || drawnFrom.get(i) === inPlace(i)) return Promise.resolve(null);
    const job = redraw(i, page).finally(() => refreshing.delete(i));
    refreshing.set(i, job);
    return job;
  };
  const redraw = async (i: number, page: PageInfo): Promise<DrawParts | null> => {
    const next = inPlace(i);
    const off = sheet(!!next);
    try {
      const t0 = performance.now();
      const proxy = await (next ? next.open() : pdf.getPage(i));
      if (!live) return null;
      const view = proxy.getViewport({ scale: 1 });
      const viewport = proxy.getViewport({ scale: width / view.width });
      const t1 = performance.now();
      off.width = Math.floor(viewport.width * dpr);
      off.height = Math.floor(viewport.height * dpr);
      const octx = off.getContext('2d')!;
      octx.scale(dpr, dpr);
      const task = renderLive(proxy, octx, viewport);
      tasks.add(task);
      try { await task.promise; } finally { tasks.delete(task); }
      const t2 = performance.now();
      // scrolled away or taken off the end meanwhile
      if (!live || !swappable(i) || info[i - 1] !== page) return null;
      fitPage(page, view);
      const { el } = page;
      if (el.width !== off.width || el.height !== off.height) { el.width = off.width; el.height = off.height; }
      const cctx = el.getContext('2d')!;
      cctx.setTransform(1, 0, 0, 1, 0, 0);
      cctx.drawImage(off, 0, 0);
      states.set(i, 'done');
      drawnFrom.set(i, next);
      const at = performance.now();
      return { open: t1 - t0, draw: t2 - t1, swap: at - t2, at };
    } finally {
      putBack(off);
    }
  };

  // A page's links, laid over it the first time it comes near the viewport;
  // percent boxes keep them on their spots however the page is sized.
  const linkify = (i: number) => {
    if (linked.has(i) || i > doc.views.length) return;
    linked.add(i);
    (async () => {
      try {
        const page = await pdf.getPage(i);
        const annotations = await page.getAnnotations({ intent: 'display' });
        if (!live) return;
        const view = info[i - 1]?.view;
        if (!view) return;
        // the words under each link name it; a page whose text will not come still gets its links
        const words = await textOf(doc, i).then((c) => c.items.flatMap((it) => {
          if (!('str' in it) || !it.str) return [];
          const [x, y] = [it.transform[4], it.transform[5]];
          const h = it.height || Math.hypot(it.transform[2], it.transform[3]);
          const box = rectToBox([x, y, x + it.width, y + h], view);
          return box ? [{ box, str: it.str }] : [];
        }), () => []);
        if (!live) return;
        const found = await Promise.all(pageLinks(annotations, view).map(async (link): Promise<[PageBox, LinkTarget, string] | null> => {
          if ('url' in link) return [link.box, { url: link.url }, linkText(link.box, words)];
          const key = typeof link.dest === 'string' ? `name:${link.dest}` : JSON.stringify(link.dest);
          let target = dests.get(key);
          if (!target) dests.set(key, (target = resolveDest(pdf, link.dest)));
          const t = await target;
          const on = t && info[t.page - 1]?.view;
          if (!t || !on) return null;
          return [link.box, { page: t.page, y: t.y == null ? null : Math.max(0, toPage(on, t.x ?? 0, t.y)[1]) }, linkText(link.box, words)];
        }));
        const host = info[i - 1]?.el.parentElement;
        if (!live || !host) return;
        const layer = document.createElement('div');
        layer.className = 'pdf-links';
        for (const f of found) if (f) layer.appendChild(linkElement(...f));
        if (layer.childElementCount) host.appendChild(layer);
      } catch (err) {
        if (live) console.error('[pdf] page links failed', err);
      }
    })();
  };

  const release = (i: number) => {
    if (states.get(i) !== 'done') return;
    // Zero the backing store (frees the bitmap); CSS size stays, so layout,
    // offsets, and visibility checks are untouched.
    const { el } = info[i - 1];
    el.width = 0;
    el.height = 0;
    states.set(i, 'blank');
    drawnFrom.delete(i);
  };

  // A page's text layer: pdf.js's transparent spans over its glyphs, for
  // selecting, copying and Find. It sits between the page and its links, so
  // the links stay on top, in a box of the page's size: the layer's own box
  // is the unrotated page, which would otherwise widen the page's cell.
  const texts = new Map<number, { box: HTMLElement; div: HTMLElement; layer: TextLayer | null; used: LivePage | null }>();
  const spans = new Map<number, TextSpans>();
  const textJobs = new Set<Promise<void>>();
  const text = (i: number) => {
    const page = info[i - 1];
    if (!page || texts.has(i) || !live || awaited(i)) return;
    const box = document.createElement('div');
    box.className = 'pdf-text-box';
    const div = document.createElement('div');
    div.className = 'pdf-text';
    div.dataset.testid = 'pdf-text';
    box.appendChild(div);
    page.el.after(box);
    const used = inPlace(i);
    const entry = { box, div, layer: null as TextLayer | null, used };
    texts.set(i, entry);
    const job = (async () => {
      try {
        const content = await (used ? used.text() : textOf(doc, i));
        if (!live || texts.get(i) !== entry) return;
        div.style.setProperty('--scale-factor', String(textScale(page)));
        const layer = new pdfjs.TextLayer({ textContentSource: content, container: div, viewport: page.view.clone({ scale: page.scale }) });
        entry.layer = layer;
        await layer.render();
        if (!live || texts.get(i) !== entry) return;
        bindSelection(div);
        // Find knows the typeset PDF's text only.
        if (used) return;
        const s: TextSpans = { divs: layer.textDivs, strs: layer.textContentItemsStr, marked: new Set() };
        spans.set(i, s);
        onText(i, s, pdf);
      } catch (err) {
        if (live && texts.get(i) === entry && (err as { name?: string })?.name !== 'AbortException') console.error('[pdf] page text failed', err);
      }
    })();
    textJobs.add(job);
    void job.then(() => textJobs.delete(job));
  };

  const untext = (i: number, always = false) => {
    const entry = texts.get(i);
    if (!entry) return;
    // Freeing the text under a selection would drop the selection.
    const sel = document.getSelection();
    if (!always && sel && !sel.isCollapsed && sel.containsNode(entry.box, true)) return;
    entry.layer?.cancel();
    unbindSelection(entry.div);
    entry.box.remove();
    texts.delete(i);
    spans.delete(i);
  };

  /** Pages taken off the end; the text can grow back over them. */
  const parked = new Map<number, PageInfo>();

  return {
    pdf,
    doc,
    zoom,
    info,
    frag,
    draw,
    drawn: (i) => states.get(i) === 'done',
    text,
    spans,
    settled: () => Promise.all([chain, ...textJobs]).then(() => undefined),
    refresh,
    async refreshAll() {
      for (let i = 1; i <= info.length; i++) await refresh(i);
    },
    retext() {
      for (const [i, { used }] of [...texts]) {
        if (used === inPlace(i)) continue;
        untext(i);
        text(i);
      }
      for (const i of near) text(i);
    },
    setCount(n) {
      while (info.length > Math.max(1, n)) {
        const i = info.length;
        const page = info.pop()!;
        observer?.unobserve(page.el);
        near.delete(i);
        untext(i, true);
        release(i);
        page.el.parentElement!.remove();
        parked.set(i, page);
      }
      while (info.length < n) {
        const i = info.length + 1;
        const page = parked.get(i) ?? makePage(doc.views[i - 1] ?? inPlace(i)?.view ?? info[info.length - 1].view, i - 1);
        parked.delete(i);
        info[info.length - 1].el.parentElement!.after(page.el.parentElement!);
        info.push(page);
        observer?.observe(page.el);
      }
    },
    watch(scroller) {
      if (!live) return;
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const i = Number((entry.target as HTMLElement).dataset.page);
          if (!i) continue;
          if (entry.isIntersecting) { near.add(i); draw(i); linkify(i); text(i); }
          else {
            near.delete(i);
            release(i);
            untext(i);
            if (states.get(i) === 'blank' && !texts.has(i)) inPlace(i)?.close();
          }
        }
      }, { root: scroller, rootMargin: '150% 0px' });
      for (const { el } of info) observer.observe(el);
    },
    stop() {
      live = false;
      observer?.disconnect();
      for (const task of tasks) task.cancel();
      for (const { el } of info) { el.width = 0; el.height = 0; }
      for (const { div, layer } of texts.values()) { layer?.cancel(); unbindSelection(div); }
    },
  };
}

/** The pages' boxes on screen, read one at a time. */
const rectOf = (info: PageInfo[]) => (i: number) => info[i].el.getBoundingClientRect();

/** The middle of the pane's view, in client pixels. */
function viewMiddle(scroller: HTMLElement): { x: number; y: number } {
  const r = scroller.getBoundingClientRect();
  return { x: r.left + scroller.clientWidth / 2, y: r.top + scroller.clientHeight / 2 };
}

/** Scroll so `spot` is at (x, y) again. */
function scrollBackTo(scroller: HTMLElement, info: PageInfo[], spot: PageSpot, x: number, y: number) {
  if (!info.length) return;
  const by = scrollToSpot(info.length, rectOf(info), spot, x, y);
  scroller.scrollLeft += by.left;
  scroller.scrollTop += by.top;
}

/** Size the pages `ratio` times their laid-out size: the zoom shows at once,
 *  and the next layout draws them sharp. */
function stretch(info: PageInfo[], ratio: number) {
  for (const page of info) {
    const { el } = page;
    const w = Number(el.dataset.w), h = Number(el.dataset.h);
    if (w && h) { el.style.width = `${Math.floor(w * ratio)}px`; el.style.height = `${Math.floor(h * ratio)}px`; }
    el.parentElement?.querySelector<HTMLElement>('.pdf-text')?.style.setProperty('--scale-factor', String(textScale(page)));
  }
}

/** CSS pixels per PDF point of a page as it is sized now, stretched or not. */
const shownScale = (info: PageInfo) => info.el.offsetHeight / info.view.height;

const WAITING = 'Waiting for new commits before typesetting…';

const PdfPane = forwardRef<PdfPaneHandle, Props>(function PdfPane({ pdfUrl, branch, document: shownDocument = null, status, waiting = false, zoom = 1, hasErrors = false, errorCount = 0, onTypeset, onFirstError, onShowLog, onFit, stale = false, staleNote, staleAction, notice, ready = true, hasTex = true, onFirstOpen, onInverse, onShowErrors, pages, onZoom, darkPage = false, outlineOpen = false, closeOutlineOnNavigate = false, onOutlineClose, onOutlineAvailable, live = null, liveRev }, ref) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const typesetKeys = useShortcutLabel('typeset');
  const innerRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState(false);
  /** The PDF link pdf.js could not open; the pane offers it as a download. */
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  /** Bumped by each layout and by anything that empties the pane: a layout
   *  that is no longer the latest never replaces the pages on screen. */
  const renderTask = useRef(0);
  /** The latest PDF loaded for pdfUrl; it is laid out at every zoom and width. */
  const [doc, setDoc] = useState<LoadedPdf | null>(null);
  const [visiblePdf, setVisiblePdf] = useState<PDFDocumentProxy | null>(null);
  const [outline, setOutline] = useState<{ pdf: PDFDocumentProxy; items: PdfOutlineItem[] } | null>(null);
  const docRef = useRef<LoadedPdf | null>(null);
  /** The layout on screen. Its document stays open until another one's pages
   *  replace it, also while pdfUrl is null after a run that left no PDF. */
  const shown = useRef<Layout | null>(null);
  /** Every document opened and not yet destroyed. */
  const docs = useRef(new Set<PDFDocumentProxy>());
  /** Bumped when the pane empties, so a load started before is dropped. */
  const loads = useRef(0);
  const [loadTick, setLoadTick] = useState(0);
  // Each destination resolves once a document: one bibliography entry can be
  // cited on every page.
  const dests = useRef(new WeakMap<PDFDocumentProxy, Map<string, Promise<DestTarget | null>>>());
  /** The branch the on-open typeset was last asked for: a branch switch opens
   *  the other branch the way opening the project does. */
  const openedFor = useRef<string | null>(null);
  const onInverseRef = useRef(onInverse);
  onInverseRef.current = onInverse;
  const onFitRef = useRef(onFit);
  onFitRef.current = onFit;
  // per-page viewport info for coordinate mapping
  const pageInfo = useRef<PageInfo[]>([]);
  /** Whether the first click of the current click run landed on a link. */
  const clickOnLink = useRef(false);

  /** Find: whether its bar is open, what it holds, the matches in a
   *  document, and the one it is on. */
  const [findOpen, setFindOpen] = useState(false);
  useEffect(() => { if (outlineOpen) setFindOpen(false); }, [outlineOpen]);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ doc: LoadedPdf; query: string; list: FoundMatch[] } | null>(null);
  const [current, setCurrent] = useState(-1);
  const findInput = useRef<HTMLInputElement>(null);
  const findBar = useRef<HTMLDivElement>(null);
  /** The query the matches on hand were found for; null after a close, so
   *  that the next search starts from the view again. */
  const foundQuery = useRef<string | null>(null);
  /** What the text layers mark, read by each one as it is drawn. */
  const marks = useRef<{ pdf: PDFDocumentProxy; list: FoundMatch[]; byPage: Map<number, number[]>; current: number } | null>(null);
  const markPage = useCallback((page: number, spans: TextSpans, pdf: PDFDocumentProxy) => {
    const m = marks.current;
    const on = m && m.pdf === pdf ? m.byPage.get(page) ?? [] : [];
    markHits(spans, on.map((k) => ({ ranges: m!.list[k].ranges, current: k === m!.current })));
  }, []);

  /** The bar left beside the last forward jump; it goes at the next scroll or jump. */
  const jumpMark = useRef<(() => void) | null>(null);
  /** Flash a band over a page's text block, `top` and `height` in PDF
   *  points; `mark` leaves a bar in the margin beside it. */
  const flash = (info: PageInfo, top: number, height: number, mark = false) => {
    const el = document.createElement('div');
    const scale = shownScale(info);
    // the band covers the text block, not the margins
    const inset = Math.round(info.el.clientWidth * 0.12);
    const y = info.el.offsetTop + top * scale, h = Math.max(16, height * scale);
    el.className = 'pdf-flash';
    el.style.left = `${info.el.offsetLeft + inset}px`;
    el.style.top = `${y}px`;
    el.style.width = `${info.el.clientWidth - 2 * inset}px`;
    el.style.height = `${h}px`;
    innerRef.current?.appendChild(el);
    setTimeout(() => el.remove(), 2000);
    jumpMark.current?.();
    jumpMark.current = null;
    const scroller = scrollRef.current;
    if (!mark || !scroller) return;
    const bar = document.createElement('div');
    bar.className = 'pdf-jump-mark';
    bar.dataset.testid = 'pdf-jump-mark';
    bar.style.left = `${info.el.offsetLeft + inset - 11}px`;
    bar.style.top = `${y}px`;
    bar.style.height = `${h}px`;
    innerRef.current?.appendChild(bar);
    // The jump's own smooth scroll must not take it away: only what the reader does.
    const events = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const;
    const drop = () => {
      bar.remove();
      for (const t of events) scroller.removeEventListener(t, drop);
      if (jumpMark.current === drop) jumpMark.current = null;
    };
    for (const t of events) scroller.addEventListener(t, drop, { passive: true });
    jumpMark.current = drop;
  };

  /** An internal link: its destination near the top of the pane, flashed. */
  const followLink = (page: number, y: number | null) => {
    const all = pageInfo.current;
    const info = all[page - 1];
    const scroller = scrollRef.current;
    if (!info || !scroller) return;
    if (y == null) {
      scroller.scrollTo({ top: scrollTopForPage(info.el, all[page - 2]?.el), behavior: 'smooth' });
      return;
    }
    scroller.scrollTo({ top: info.el.offsetTop + y * shownScale(info) - LINK_MARGIN, behavior: 'smooth' });
    flash(info, y, LINK_FLASH);
  };

  const closeOutlineAfterNavigation = () => {
    if (closeOutlineOnNavigate) onOutlineClose?.();
  };

  const followOutline = async (dest: NonNullable<PdfOutlineItem['dest']>) => {
    const pdf = outline?.pdf;
    if (!pdf || shown.current?.pdf !== pdf) return;
    const target = await resolveDest(pdf, dest).catch(() => null);
    if (!target || shown.current?.pdf !== pdf) return;
    const info = pageInfo.current[target.page - 1];
    if (!info) return;
    const top = target.y == null ? null : toPage(info.view, target.x ?? 0, target.y)[1];
    followLink(target.page, top);
    closeOutlineAfterNavigation();
  };

  // Kept while a menu or a button is used: on a touch screen the first tap
  // elsewhere already takes the browser's own selection away.
  const selection = useRef<PdfSelection | null>(null);
  useEffect(() => {
    const read = () => {
      const sel = document.getSelection(), inner = innerRef.current;
      if (!sel?.rangeCount || sel.isCollapsed || !inner?.contains(sel.anchorNode) || !inner.contains(sel.focusNode)) return;
      const range = sel.getRangeAt(0);
      const spot = (x: number, y: number) => {
        const at = pageInfo.current.findIndex(({ el }) => { const b = el.getBoundingClientRect(); return y >= b.top && y < b.bottom; });
        if (at < 0) return null;
        const box = pageInfo.current[at].el.getBoundingClientRect(), scale = box.height / pageInfo.current[at].view.height;
        return { page: at + 1, x: (x - box.left) / scale, y: (y - box.top) / scale };
      };
      const rect = [...range.getClientRects()].find((r) => r.width > 0 && r.height > 0);
      const start = rect && spot(rect.left + 1, rect.top + rect.height / 2);
      if (!start) return;
      const passage = passageOf(inner, range);
      if (!passage.text.trim()) return;
      const lines = linesOf(inner, range), inside = [...new Set([0, lines.length >> 1, lines.length - 1])].flatMap((i) => {
        const l = lines[i], at = l && spot((l.left + l.right) / 2, (l.top + l.bottom) / 2);
        return at ? [at] : [];
      });
      selection.current = { ...passage, ...start, inside };
    };
    // In the PDF, a press for the context menu or a second finger selects
    // nothing new, and nor does the focus it brings: what is selected stays.
    let aside = false;
    const press = (e: PointerEvent) => {
      aside = (!e.isPrimary || e.button !== 0 || (isMac && e.ctrlKey))
        && e.target instanceof Element && !!e.target.closest('.pdf-pane');
      if (!aside) forget(e);
    };
    const forget = (e: Event) => {
      if (e.type === 'focusin' && aside) return;
      if (e.target instanceof Element && e.target.closest('.pdf-pane, .cm-editor')) selection.current = null;
    };
    document.addEventListener('selectionchange', read);
    document.addEventListener('pointerdown', press, true);
    const key = () => { aside = false; };
    document.addEventListener('keydown', key, true);
    document.addEventListener('focusin', forget);
    return () => {
      document.removeEventListener('selectionchange', read);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('focusin', forget);
    };
  }, []);
  useEffect(() => { selection.current = null; }, [branch, shownDocument]);

  useImperativeHandle(ref, () => ({
    selected: () => selection.current,
    clearSelected() {
      selection.current = null;
      // Firefox keeps it while a text field has the focus, and would report it again
      const sel = document.getSelection();
      if (innerRef.current?.contains(sel?.anchorNode ?? null)) sel?.removeAllRanges();
    },
    showForward(page, y, h = 12) {
      const info = pageInfo.current[page - 1];
      const scroller = scrollRef.current;
      if (!info || !scroller) return;
      const top = info.el.offsetTop + y * shownScale(info);
      scroller.scrollTo({ top: top - scroller.clientHeight / 3, behavior: 'smooth' });
      flash(info, y - h, h * 2, true);
    },
    showBox(page, box) {
      const info = pageInfo.current[page - 1];
      const scroller = scrollRef.current;
      if (!info || !scroller) return;
      const scale = shownScale(info);
      // a box off the page is marked at the page's nearest edge
      const pw = info.el.clientWidth / scale, ph = info.el.clientHeight / scale;
      const x0 = Math.min(Math.max(box[0], 0), pw - 4), y0 = Math.min(Math.max(box[1], 0), ph - 4);
      const x1 = Math.max(Math.min(box[2], pw), x0 + 4), y1 = Math.max(Math.min(box[3], ph), y0 + 4);
      scroller.scrollTo({ top: info.el.offsetTop + y0 * scale - scroller.clientHeight / 3, behavior: 'smooth' });
      const el = document.createElement('div');
      el.className = 'pdf-flash pdf-flash--box';
      el.dataset.testid = 'pdf-box-mark';
      const inner = innerRef.current;
      if (!inner) return;
      // 3px around the box, but inside the pages' box: past it the mark is cut off or makes the pane scroll
      const { offsetLeft: px, offsetTop: py } = info.el;
      const left = Math.max(0, px + x0 * scale - 3), top = Math.max(0, py + y0 * scale - 3);
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.style.width = `${Math.min(inner.offsetWidth, px + x1 * scale + 3) - left}px`;
      el.style.height = `${Math.min(inner.offsetHeight, py + y1 * scale + 3) - top}px`;
      inner.appendChild(el);
      setTimeout(() => el.remove(), 4000);
    },
    refit() {
      setRefitTick((n) => n + 1);
    },
    goToPage(page) {
      const info = pageInfo.current;
      const scroller = scrollRef.current;
      if (!info.length || !scroller) return;
      const i = Math.min(Math.max(1, Math.round(page)), info.length) - 1;
      scroller.scrollTo({ top: scrollTopForPage(info[i].el, info[i - 1]?.el) });
    },
    sourceAtView() {
      const info = pageInfo.current;
      const scroller = scrollRef.current;
      const inverse = onInverseRef.current;
      if (!info.length || !scroller || !inverse) return false;
      const view = scroller.getBoundingClientRect();
      const x = view.left + scroller.clientWidth / 2, y = view.top + scroller.clientHeight / 2;
      // The page under the middle of the view, or the nearest one when the
      // middle falls in the gap between two.
      let best = 0, bestRect = info[0].el.getBoundingClientRect(), bestDist = Infinity;
      for (let i = 0; i < info.length; i++) {
        const r = i === 0 ? bestRect : info[i].el.getBoundingClientRect();
        const dist = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        if (dist < bestDist) { best = i; bestRect = r; bestDist = dist; }
        if (r.bottom >= y) break;
      }
      const { view: pageView } = info[best];
      // The canvas's drawn size, not the laid-out scale: a zoom stretches the
      // pages at once and lays them out again only once it settles.
      const px = Math.min(Math.max(x, bestRect.left), bestRect.right) - bestRect.left;
      const py = Math.min(Math.max(y, bestRect.top), bestRect.bottom) - bestRect.top;
      inverse(best + 1, (px / bestRect.width) * pageView.width, (py / bestRect.height) * pageView.height);
      return true;
    },
    openFind() {
      openFindRef.current();
    },
  }), []);

  const liveRef = useRef(live);
  liveRef.current = live;
  const liveRevRef = useRef(liveRev);
  liveRevRef.current = liveRev;
  const book = useRef(new LiveBook<LivePage>());
  const liveOf = useCallback((page: number, rev: number) => book.current.at(page, rev), []);
  /** The first and last page on screen, 1-based. */
  const inView = useRef<[number, number] | null>(null);
  const fitCount = useCallback((layout: Layout | null) => {
    if (!layout) return;
    const n = book.current.count(layout.doc.views.length, layout.doc.rev);
    if (n !== layout.info.length) layout.setCount(n);
  }, []);

  // The page on screen, for the page field in the preview's header. Measured
  // at most once a frame while scrolling, and only around the viewport.
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const measureFrame = useRef(0);
  const measurePage = useCallback(() => {
    if (measureFrame.current) return;
    measureFrame.current = requestAnimationFrame(() => {
      measureFrame.current = 0;
      const store = pagesRef.current, scroller = scrollRef.current;
      if (!store || !scroller) return;
      const info = pageInfo.current;
      store.set(pagesOnScreen(scroller, info.length, (i) => info[i].el));
      if (!liveRef.current) return;
      inView.current = pagesInView(info.length, (i) => ({ top: info[i].el.offsetTop, height: info[i].el.offsetHeight }), scroller.scrollTop, scroller.clientHeight);
      if (inView.current) liveRef.current.look(inView.current);
    });
  }, []);
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    scroller.addEventListener('scroll', measurePage, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', measurePage);
      cancelAnimationFrame(measureFrame.current);
      measureFrame.current = 0;
      pagesRef.current?.set(null);
    };
  }, [measurePage]);

  // auto-typeset once per branch when the pane opens on it, unless a typeset
  // has already started; the branch's last PDF may be on screen already
  useEffect(() => {
    const on = branch ?? '';
    if (openedFor.current !== on && ready && status === 'idle') {
      openedFor.current = on;
      onFirstOpen();
    }
  }, [pdfUrl, status, ready, onFirstOpen, branch]);

  // A pinch or Ctrl+wheel over the pages zooms them, not the whole app: the
  // listener is not passive, so that it can keep the browser from zooming.
  // Each event chains on the zoom the one before asked for, since a pinch
  // sends several a frame.
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  /** Where the pinch or wheel was, in client pixels: that spot of the page
   *  stays under the pointer. */
  const zoomAnchor = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const zoomTo = (next: number, x: number, y: number) => {
      if (!onZoomRef.current || next === zoomRef.current) return;
      zoomRef.current = next;
      zoomAnchor.current = { x, y };
      onZoomRef.current(next);
    };
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomTo(wheelZoom(zoomRef.current, e, PDF_ZOOM_STEPS, PDF_ZOOM_RANGE), e.clientX, e.clientY);
    };
    // Safari reports a pinch as gesture events, each with the scale since the
    // gesture began.
    let start = 1;
    const onGesture = (e: Event) => {
      e.preventDefault();
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      if (e.type === 'gesturestart') start = zoomRef.current;
      else if (e.type === 'gesturechange') zoomTo(clampZoom(start * g.scale, PDF_ZOOM_STEPS, PDF_ZOOM_RANGE), g.clientX, g.clientY);
    };
    const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
    el.addEventListener('wheel', onWheel, { passive: false });
    for (const t of gestures) el.addEventListener(t, onGesture);
    return () => {
      el.removeEventListener('wheel', onWheel);
      for (const t of gestures) el.removeEventListener(t, onGesture);
    };
  }, []);

  // Zoom clicks arrive in bursts; debounce so three clicks trigger one
  // re-layout instead of three full render passes.
  const [layoutZoom, setLayoutZoom] = useState(zoom);
  useEffect(() => {
    const scroller = scrollRef.current;
    const layout = shown.current;
    // A zoom from the buttons or keys holds the middle of the view in place.
    const at = zoomAnchor.current ?? (scroller && viewMiddle(scroller));
    zoomAnchor.current = null;
    if (scroller && layout && at) {
      const spot = spotAt(layout.info.length, rectOf(layout.info), at.x, at.y);
      // The click itself must show: stretch the pages already on screen to
      // the new size at once, and let the debounced layout redraw them sharp.
      stretch(layout.info, zoom / layout.zoom);
      if (spot) scrollBackTo(scroller, layout.info, spot, at.x, at.y);
    }
    measurePage();
    const t = setTimeout(() => setLayoutZoom(zoom), 150);
    return () => clearTimeout(t);
  }, [zoom]);

  // A width change (splitter drag, window resize) must re-run the fit-to-width
  // layout: the layout below reads scroller.clientWidth once and bakes it
  // into every canvas size, so without tracking it the pages keep their old
  // width and zooming is the only way out. Debounced like zoom bursts — a drag
  // emits a resize event per frame. widthTick is purely the layout trigger;
  // the layout reads the live width itself.
  const [widthTick, setWidthTick] = useState(0);
  const inset = usePdfFrame() ? FRAME_INSET : 0;
  const [refitTick, setRefitTick] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    // The height counts too: Fit page and a landscape page's width follow it.
    let last = el.clientWidth, lastH = el.clientHeight;
    const ro = new ResizeObserver(() => {
      measurePage(); // a taller or shorter pane can put another page on screen
      clearTimeout(t);
      t = setTimeout(() => {
        if (el.clientWidth !== last || el.clientHeight !== lastH) { last = el.clientWidth; lastH = el.clientHeight; setWidthTick((n) => n + 1); }
      }, 150);
    });
    ro.observe(el);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, []);

  /** Destroy every document that is neither the latest loaded nor on screen. */
  const collect = useCallback(() => {
    for (const pdf of docs.current) {
      if (pdf === docRef.current?.pdf || pdf === shown.current?.pdf) continue;
      docs.current.delete(pdf);
      void pdf.destroy().catch(() => { /* already gone */ });
    }
  }, []);

  /** Take the pages off screen and let go of their documents. */
  const empty = useCallback(() => {
    renderTask.current++;
    loads.current++;
    innerRef.current?.replaceChildren();
    pageInfo.current = [];
    shown.current?.stop();
    shown.current = null;
    docRef.current = null;
    for (const p of book.current.clear()) p.close();
    setDoc(null);
    setVisiblePdf(null);
    collect();
    setRendered(false);
    pagesRef.current?.set(null);
  }, [collect]);

  // A switch of branch or document nulls pdfUrl, which alone never touches
  // the canvases: the pane would keep showing the previous one's pages, and a
  // failed typeset of the new one would label them as its last successful one.
  useEffect(() => {
    empty();
    setFailedUrl(null);
  }, [branch, shownDocument, empty]);

  useEffect(() => () => {
    renderTask.current++;
    shown.current?.stop();
    shown.current = null;
    docRef.current = null;
    collect();
  }, [collect]);

  // One document per link. A null pdfUrl (a run that left no PDF) keeps the
  // one on screen, and the same link again (an unchanged document) is the
  // document already open.
  useEffect(() => {
    if (!pdfUrl || docRef.current?.url === pdfUrl) return;
    const gen = loads.current;
    const rev = liveRevRef.current ?? -1;
    let live = true, kept = false;
    // CJK PDFs embed Identity-H CID fonts; pdf.js needs the packed CMaps to
    // map their glyphs or every CJK character renders as blank space (Latin
    // text and math are unaffected). cMapUrl says where they are served from.
    const task = pdfjs.getDocument({ url: pdfUrl, cMapUrl, cMapPacked: true, isEvalSupported: false });
    (async () => {
      try {
        const pdf = await task.promise;
        const views: PageViewport[] = [];
        for (let i = 1; i <= pdf.numPages; i++) {
          views.push((await pdf.getPage(i)).getViewport({ scale: 1 }));
          if (!live || gen !== loads.current) return;
        }
        if (!live || gen !== loads.current) return;
        kept = true;
        docs.current.add(pdf);
        docRef.current = { url: pdfUrl, pdf, views, texts: new Map(), rev };
        setDoc(docRef.current);
        collect();
      } catch (err) {
        if (!live || gen !== loads.current) return;
        console.error('[pdf] render failed', err);
        empty();
        setFailedUrl(pdfUrl);
      }
    })();
    return () => {
      live = false;
      if (!kept) void task.destroy();
    };
  }, [pdfUrl, loadTick, collect, empty]);

  // Keep the old outline while the replacement PDF's bookmarks load.
  useEffect(() => {
    if (!visiblePdf) {
      setOutline(null);
      onOutlineAvailable?.(false);
      return;
    }
    let live = true;
    void visiblePdf.getOutline().then((items) => {
      if (!live || shown.current?.pdf !== visiblePdf) return;
      const next = items ?? [];
      setOutline({ pdf: visiblePdf, items: next });
      onOutlineAvailable?.(next.length > 0);
    }).catch((err) => {
      if (!live || shown.current?.pdf !== visiblePdf) return;
      console.error('[pdf] outline failed', err);
      setOutline({ pdf: visiblePdf, items: [] });
      onOutlineAvailable?.(false);
    });
    return () => { live = false; };
  }, [visiblePdf, onOutlineAvailable]);

  // A press in the pages, until it ends: pages replaced under a drag leave its
  // selection starting at the top of the first one, and a click on a link lost.
  const press = useRef<Promise<void> | null>(null);
  useEffect(() => {
    const ends = ['pointerup', 'pointercancel', 'pointermove', 'blur'];
    let end: (() => void) | null = null;
    const over = (e: Event) => {
      // a release outside the window is seen only by the next move without a button
      if (e.type === 'pointermove' && (e as PointerEvent).buttons) return;
      if (e.type === 'blur' && e.target !== window) return;
      for (const t of ends) window.removeEventListener(t, over, true);
      // the click the release makes comes after it
      setTimeout(() => { press.current = null; end?.(); end = null; });
    };
    const down = (e: PointerEvent) => {
      if (press.current || !(e.target instanceof Node) || !innerRef.current?.contains(e.target)) return;
      press.current = new Promise((ok) => { end = ok; });
      for (const t of ends) window.addEventListener(t, over, true);
    };
    window.addEventListener('pointerdown', down, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      for (const t of ends) window.removeEventListener(t, over, true);
      press.current = null;
      end?.();
    };
  }, []);

  // Each layout draws the pages it will put on screen before they replace
  // the ones there, and holds the spot in the middle of the view: a zoom, a
  // width change and a new typeset all keep the page being read, drawn.
  useEffect(() => {
    const container = innerRef.current, scroller = scrollRef.current;
    if (!doc || !container || !scroller) return;
    const my = ++renderTask.current;
    // A newer document, or an emptied pane, supersedes this layout.
    const current = () => my === renderTask.current && docRef.current === doc;
    let map = dests.current.get(doc.pdf);
    if (!map) dests.current.set(doc.pdf, (map = new Map()));
    const first = doc.views[0];
    // only a document of landscape pages (slides): one portrait page among them keeps the measure
    const landscape = doc.views.length > 0 && doc.views.every((v) => v.width > v.height);
    const cap = landscape ? Math.max(FIT_MAX, (scroller.clientHeight - 2 * inset) * first.width / first.height) : FIT_MAX;
    const fit = Math.min(cap, Math.max(320, scroller.clientWidth - 2 * inset));
    const width = fit * layoutZoom;
    if (first) {
      const fitHeight = fit * first.height / first.width;
      onFitRef.current?.({ scale: fit / (first.width * 96 / 72), page: Math.max(0.1, (scroller.clientHeight - 2 * inset) / fitHeight) });
    }
    const layout = createLayout(doc, width, layoutZoom, map, markPage, liveOf, () => !!liveRef.current);
    fitCount(layout);
    const spotNow = () => {
      const on = shown.current;
      const at = viewMiddle(scroller);
      return { at, spot: on ? spotAt(on.info.length, rectOf(on.info), at.x, at.y) : null };
    };
    (async () => {
      try {
        // A zoom asked for after this layout started shows as a stretch.
        const ratio = () => zoomRef.current / layoutZoom;
        const gap = inset ? 16 : 8; // .pdf-pane__inner's gap once this layout shows
        // The view can move while pages draw: whatever came on screen meanwhile
        // is drawn too, a few rounds at most.
        for (let round = 0; round < 3 || press.current; round++) {
          await press.current;
          if (!current()) return;
          const { spot } = spotNow();
          const heights = layout.info.map(({ el }) => Number(el.dataset.h) * ratio());
          const due = pagesAt(heights, gap, spot, scroller.clientHeight / 2, scroller.clientHeight, DRAW_MARGIN)
            .map((i) => i + 1).filter((i) => !layout.drawn(i));
          if (!due.length) break;
          for (const i of due) { layout.draw(i); layout.text(i); }
          await layout.settled();
          if (!current()) return;
        }
        if (!current()) return;
        const { at, spot } = spotNow();
        const prev = shown.current;
        const reselect = carrySelection(prev?.spans ?? new Map());
        container.toggleAttribute('data-framed', inset > 0);
        container.replaceChildren(layout.frag);
        pageInfo.current = layout.info;
        if (ratio() !== 1) stretch(layout.info, ratio());
        if (spot) scrollBackTo(scroller, layout.info, spot, at.x, at.y);
        shown.current = layout;
        setVisiblePdf(layout.pdf);
        prev?.stop();
        collect();
        // Find's matches can have arrived while the layout drew its text.
        for (const [i, s] of layout.spans) markPage(i, s, layout.pdf);
        reselect(layout.spans);
        setRendered(true);
        // Live pages can have arrived while it was drawn; those it holds have served.
        for (const p of book.current.drop(doc.rev)) p.close();
        liveRef.current?.typeset(doc.rev);
        fitCount(layout);
        void layout.refreshAll().then(() => layout.retext()).catch(() => { /* logged where the page came in */ });
        measurePage();
        layout.watch(scroller);
      } catch (err) {
        if (!current()) return;
        console.error('[pdf] render failed', err);
        empty();
        setFailedUrl(doc.url);
      }
    })();
    return () => { if (shown.current !== layout) layout.stop(); };
  }, [doc, layoutZoom, widthTick, refitTick, inset, measurePage, collect, empty, markPage, liveOf, fitCount]);

  // A typeset that kept its PDF link holds the newer text all the same.
  useEffect(() => {
    const held = docRef.current;
    if (liveRev === undefined || !held || held.url !== pdfUrl || liveRev <= held.rev) return;
    held.rev = liveRev;
    const layout = shown.current;
    if (layout?.doc !== held) return;
    fitCount(layout);
    void layout.refreshAll().then(() => {
      layout.retext();
      for (const p of book.current.drop(held.rev)) p.close();
    }).catch(() => { /* logged where the page came in */ });
    liveRef.current?.typeset(liveRev);
  }, [liveRev, pdfUrl, fitCount]);

  useEffect(() => {
    if (!live) return;
    void liveWorker();
    const pages = book.current;
    const waiting = new Map<number, LiveFrame>();
    const busy = new Set<number>();
    let on = true;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const failed = (err: unknown) => { if (on && (err as { name?: string })?.name !== 'RenderingCancelledException') console.error('[pdf] live page failed', err); };
    const catchUp = () => {
      const layout = shown.current;
      void layout?.refreshAll().then(() => layout.retext()).catch(failed);
    };
    // One drawing of a page at a time, always to its end, then the newest one that came meanwhile:
    // giving one up for the next would show nothing while someone types fast.
    const show = async (n: number) => {
      if (busy.has(n)) return;
      busy.add(n);
      for (let frame = waiting.get(n); on && frame; frame = waiting.get(n)) {
        waiting.delete(n);
        const next = livePage(frame);
        try {
          const past = n > (shown.current?.doc.views.length ?? Infinity);
          if (past) await next.open();
          if (!on) { next.close(); break; }
          const old = pages.put(next);
          if (old) setTimeout(() => old.close(), LIVE_KEEP_MS);
          if (past) { fitCount(shown.current); measurePage(); }
          const [first, last] = inView.current ?? [1, 0];
          const drawn = n >= first && n <= last ? await shown.current?.refresh(n) : null;
          if (drawn && on) live.swapped(frame, drawn);
        } catch (err) {
          failed(err);
          pages.remove(next);
        }
      }
      busy.delete(n);
      clearTimeout(rest);
      if (on) rest = setTimeout(catchUp, LIVE_REST_MS);
    };
    const stop = live.listen({
      page(frame) { waiting.set(frame.page, frame); void show(frame.page); },
      settled(s) { pages.settle(s); fitCount(shown.current); measurePage(); },
      connected(rev) {
        // Counting starts again when the server does, and what is on screen is older than whatever comes.
        pages.clamp(rev);
        if (docRef.current && docRef.current.rev > rev) docRef.current.rev = rev - 1;
      },
    });
    measurePage();
    return () => {
      on = false;
      clearTimeout(rest);
      stop();
      const old = pages.clear();
      fitCount(shown.current);
      catchUp();
      setTimeout(() => { for (const p of old) p.close(); }, LIVE_KEEP_MS);
    };
  }, [live, fitCount, measurePage]);

  // Typesetting an unchanged document again keeps its PDF link: the new run
  // is the moment to retry the one that would not open, once a run, so a
  // retry that fails again waits for the next one.
  useEffect(() => {
    if (status !== 'compiling' || !failedUrl) return;
    setFailedUrl(null);
    setLoadTick((n) => n + 1);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Find reads the document on screen while its bar is open.
  useEffect(() => {
    if (!findOpen || !doc) { setFound(null); return; }
    if (!findPattern(query)) { setFound({ doc, query, list: [] }); return; }
    let live = true;
    findPages(doc)
      .then((pages) => { if (live) setFound({ doc, query, list: locate(findMatches(pages.map((p) => p.text), query), pages, doc.views) }); })
      .catch((err) => {
        if (!live) return;
        console.error('[pdf] find failed', err);
        setFound({ doc, query, list: [] });
      });
    return () => { live = false; };
  }, [findOpen, doc, query]);

  /** The first match at or below the top of the view, else the first of all. */
  const firstFromView = (list: FoundMatch[]) => {
    if (!list.length) return -1;
    const info = pageInfo.current, scroller = scrollRef.current;
    if (!info.length || !scroller) return 0;
    const view = scroller.getBoundingClientRect();
    const spot = spotAt(info.length, rectOf(info), view.left, view.top);
    const k = spot ? list.findIndex((m) => m.page - 1 > spot.page || (m.page - 1 === spot.page && m.fy >= spot.fy)) : 0;
    return Math.max(0, k);
  };

  /** Scrolls a match into the view, clear of the banner and the find bar,
   *  unless it is in view already. */
  const reveal = (m: FoundMatch) => {
    const info = pageInfo.current[m.page - 1], scroller = scrollRef.current;
    if (!info || !scroller) return;
    const page = info.el.getBoundingClientRect(), view = scroller.getBoundingClientRect();
    const top = page.top + m.fy * page.height, bottom = top + Math.max(m.fh * page.height, 12), left = page.left + m.fx * page.width;
    const banner = scroller.querySelector('.pdf-stale')?.getBoundingClientRect().bottom ?? 0;
    const clear = Math.max(view.top, banner, findBar.current?.getBoundingClientRect().bottom ?? 0) + 8;
    if (top < clear || bottom > view.top + scroller.clientHeight - 8) scroller.scrollTop += top - (view.top + scroller.clientHeight / 3);
    if (left < view.left + 8 || left > view.left + scroller.clientWidth - 48) scroller.scrollLeft += left - (view.left + scroller.clientWidth / 3);
  };

  // A new query goes to its first match from the top of the view; the same
  // query over a new typeset stays on the match it was on.
  useEffect(() => {
    if (!found) return;
    const { list } = found;
    if (foundQuery.current === found.query) {
      setCurrent((c) => (list.length ? Math.min(Math.max(c, 0), list.length - 1) : -1));
      return;
    }
    foundQuery.current = found.query;
    const k = firstFromView(list);
    setCurrent(k);
    if (k >= 0) reveal(list[k]);
  }, [found]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (findOpen && found) {
      const byPage = new Map<number, number[]>();
      found.list.forEach((m, k) => {
        let on = byPage.get(m.page);
        if (!on) byPage.set(m.page, (on = []));
        on.push(k);
      });
      marks.current = { pdf: found.doc.pdf, list: found.list, byPage, current };
    } else {
      marks.current = null;
    }
    const layout = shown.current;
    if (layout) for (const [i, s] of layout.spans) markPage(i, s, layout.pdf);
  }, [findOpen, found, current, markPage]);

  const step = (dir: 1 | -1) => {
    const list = found?.list;
    if (!list?.length) return;
    const k = current < 0 ? (dir > 0 ? 0 : list.length - 1) : (current + dir + list.length) % list.length;
    setCurrent(k);
    reveal(list[k]);
  };

  const openFind = () => {
    // Text selected on one line of the PDF is what to look for, as in a browser.
    const sel = document.getSelection();
    const picked = sel && !sel.isCollapsed && innerRef.current?.contains(sel.anchorNode) ? sel.toString().trim() : '';
    if (picked && !picked.includes('\n') && picked.length <= 200) setQuery(picked);
    setFindOpen(true);
    requestAnimationFrame(() => { findInput.current?.focus(); findInput.current?.select(); });
  };
  const openFindRef = useRef(openFind);
  openFindRef.current = openFind;

  const closeFind = () => {
    setFindOpen(false);
    foundQuery.current = null;
    scrollRef.current?.focus({ preventScroll: true });
  };

  // The editor keeps its own Find: these keys are the PDF's only while the
  // focus is in the preview.
  const onFindKeys = (e: React.KeyboardEvent) => {
    if (matchesChord(e.nativeEvent, FIND_KEYS)) {
      e.preventDefault();
      openFind();
    } else if (findOpen && (matchesChord(e.nativeEvent, NEXT_KEYS) || matchesChord(e.nativeEvent, PREV_KEYS))) {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    }
  };

  // Only the text goes to the clipboard: a rich copy would paste the text
  // layer's transparent spans.
  const copyText = (e: React.ClipboardEvent) => {
    const sel = document.getSelection(), inner = innerRef.current;
    if (!sel || sel.isCollapsed || !inner?.contains(sel.anchorNode) || !inner.contains(sel.focusNode)) return;
    e.clipboardData.setData('text/plain', sel.toString().replace(/\0/g, ''));
    e.preventDefault();
  };

  // The bar sits below the banner over stale pages.
  const [barTop, setBarTop] = useState(8);
  useLayoutEffect(() => {
    if (!findOpen) return;
    setBarTop((scrollRef.current?.querySelector<HTMLElement>('.pdf-stale')?.offsetHeight ?? 0) + 8);
  }, [findOpen, stale, rendered, staleNote, staleAction?.label]);

  // A single click follows a link; the rest of a double-click on one does
  // nothing. Its second click would open a second tab, and after an internal
  // link has scrolled, the double-click lands on whatever moved under the
  // pointer, so it is no jump to source either.
  const handleClick = (e: React.MouseEvent) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>('.pdf-link');
    if (e.detail <= 1) clickOnLink.current = !!link;
    if (!link) return;
    if (e.detail > 1) { e.preventDefault(); return; }
    if (link instanceof HTMLAnchorElement) return; // the browser opens it in a new tab
    const page = Number(link.dataset.destPage);
    if (!page) return;
    followLink(page, link.dataset.destY ? Number(link.dataset.destY) : null);
    // From the keyboard the link is now off screen: focus goes to the pages, and where it went is said.
    if (e.detail === 0) {
      scrollRef.current?.focus({ preventScroll: true });
      setLinkSaid((s) => (s === `Page ${page}` ? `Page ${page}\u00a0` : `Page ${page}`));
    }
  };

  const handleDblClick = (e: React.MouseEvent) => {
    if (!onInverse || clickOnLink.current) return;
    // The page under whatever is on top of it: its text layer, a flash.
    const hit = e.target as HTMLElement;
    const target = hit.closest('.pdf-page-wrap')?.querySelector<HTMLElement>('canvas[data-page]') ?? hit.closest<HTMLElement>('[data-page]');
    if (!target?.dataset.page) return;
    const idx = Number(target.dataset.page) - 1;
    const info = pageInfo.current[idx];
    if (!info) return;
    const rect = target.getBoundingClientRect();
    const scale = rect.height / info.view.height;
    const span = hit.closest('.pdf-text') && hit.closest('span');
    onInverse(idx + 1, (e.clientX - rect.left) / scale, (e.clientY - rect.top) / scale, span?.textContent ?? '');
  };

  const linkHintId = `pdf-links-hint${useId()}`;
  /** Where a link followed from the keyboard went, for a screen reader. */
  const [linkSaid, setLinkSaid] = useState('');
  /** The page's links are one Tab stop: Tab from the pages lands on the first
   *  link in view, arrows move between links, Escape returns to the pages. */
  const onLinkKeys = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const pane = scrollRef.current;
    if (!pane || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement;
    if (e.key === 'Tab' && !e.shiftKey && (t === pane || t.classList.contains('pdf-link'))) {
      if (t === pane) {
        const r = pane.getBoundingClientRect();
        const first = [...pane.querySelectorAll<HTMLElement>('.pdf-link')].find((l) => {
          const b = l.getBoundingClientRect();
          return b.width > 0 && b.bottom > r.top && b.top < r.bottom;
        });
        if (first) { e.preventDefault(); first.focus(); return; }
      }
      // Out of the pages: the next stop after them, or round to the toolbar when they are the last
      // (the links sit out of the Tab order, so the browser would go on to the page itself).
      const stops = [...document.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]')]
        .filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0 && !el.closest('[inert], [hidden]'));
      const after = stops.find((el) => !pane.contains(el) && pane.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      const to = after ?? stops.find((el) => el.closest('[data-testid="editor-shell"] > .toolbar'));
      if (to) { e.preventDefault(); to.focus(); }
      return;
    }
    if (!t.classList.contains('pdf-link')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); pane.focus({ preventScroll: true }); return; }
    const links = [...pane.querySelectorAll<HTMLElement>('.pdf-link')];
    const at = links.indexOf(t);
    const to = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? at + 1
      : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? at - 1
        : e.key === 'Home' ? 0 : e.key === 'End' ? links.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = links[Math.max(0, Math.min(to, links.length - 1))];
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="pdf-view" onKeyDown={onFindKeys} onCopy={copyText}>
      <p className="visually-hidden" role="status" data-testid="pdf-link-announce">{linkSaid}</p>
      <p id={linkHintId} hidden>Tab reaches the links on the pages in view. The arrow keys move between links, Escape goes back to the pages.</p>
      {outlineOpen && outline && outline.items.length > 0 && (
        <PdfOutline
          items={outline.items}
          onNavigate={(dest) => { void followOutline(dest); }}
          onOpenLink={closeOutlineAfterNavigation}
          onClose={() => onOutlineClose?.()}
        />
      )}
      <div
        className={`pdf-pane${darkPage ? ' pdf-pane--dark' : ''}`}
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label="Pages of the typeset PDF"
        aria-describedby={linkHintId}
        data-testid="pdf-pane"
        onKeyDown={onLinkKeys}
      >
        {waiting && rendered ? (
          <div className="pdf-stale" role="status" data-testid="pdf-waiting">{WAITING}</div>
        ) : staleNote && rendered && (
          <div className="pdf-stale" data-testid={stale ? 'pdf-stale' : 'pdf-with-errors'}>
            {staleNote}
            {/* the button goes once it is pressed: focus stays in the pane */}
            {staleAction && <> <button className="btn btn--text btn--small" onClick={() => { scrollRef.current?.focus({ preventScroll: true }); staleAction.onClick(); }} data-testid={staleAction.testId}>{staleAction.label}</button></>}
          </div>
        )}
        <div className="pdf-pane__inner" ref={innerRef} onClick={handleClick} onDoubleClick={handleDblClick} title={onInverse ? 'Double-click to jump to source' : undefined} />
        {!rendered && (() => {
          const errorsTitle = errorCount > 0 ? `Typesetting stopped on ${errorCount} error${errorCount === 1 ? '' : 's'}` : 'Typesetting stopped on errors';
          return status === 'compiling' ? (
            <EmptyState busy title={waiting ? WAITING : 'Typesetting your document…'} />
          ) : pdfUrl && failedUrl === pdfUrl ? (
            <EmptyState
              alert
              title="Could not open the typeset PDF"
              body="Download it to open it in another app, or typeset again."
              testId="pdf-load-error"
              action={<a className="btn" href={pdfUrl} download={outputFileName(pdfUrl) ?? true} data-testid="pdf-load-error-download">Download the PDF</a>}
            />
          ) : pdfUrl ? (
            <EmptyState busy title="Opening the PDF…" />
          ) : status === 'error' && hasErrors && onShowErrors ? (
            <EmptyState
              alert
              title={errorsTitle}
              testId="pdf-errors-hidden"
              body={errorCount === 1 ? 'It is listed under the editor.' : 'They are listed under the editor.'}
              action={<button className="btn" onClick={onShowErrors} data-testid="pdf-show-errors">Show the errors</button>}
            />
          ) : status === 'error' && hasErrors ? (
            <EmptyState
              alert
              title={errorsTitle}
              testId="pdf-errors"
              body={onFirstError
                ? `Fix ${errorCount === 1 ? 'it' : 'them'} in Problems, under the editor, then typeset again.`
                : `${errorCount === 1 ? 'It has' : 'They have'} no line in your files: the log shows where TeX stopped.`}
              action={onFirstError
                ? <button className="btn" onClick={onFirstError} data-testid="pdf-first-error">Show the first error</button>
                : onShowLog && <button className="btn" onClick={onShowLog} data-testid="pdf-errors-log">View log</button>}
            />
          ) : status === 'error' ? (
            // Only blame the document when there are errors to fix — a failed
            // run without parsed errors (missing root, server trouble) isn't
            // the user's LaTeX.
            <EmptyState
              alert
              title={notice?.title ?? 'Typesetting didn’t finish'}
              body={notice?.text ?? 'Open the log for details.'}
              bodyTestId={notice ? 'pdf-notice' : undefined}
              action={notice?.action && <button className="btn" onClick={notice.action.onClick} data-testid={notice.action.testId}>{notice.action.label}</button>}
            />
          ) : ready && !hasTex ? (
            <EmptyState title="Nothing to typeset" body="Create a .tex file to typeset and preview." bodyTestId="pdf-empty-no-tex" />
          ) : (
            <EmptyState
              title="No PDF yet"
              body={onTypeset ? 'Typeset the document to see its pages here.' : 'The pages show here once the document is typeset.'}
              testId="pdf-empty-idle"
              action={onTypeset && <button className="btn" onClick={onTypeset} data-testid="pdf-empty-typeset">Typeset <span className="kbd pdf-empty__keys" aria-hidden="true">{typesetKeys}</span></button>}
            />
          );
        })()}
      </div>
      {findOpen && (
        <PdfFindBar
          query={query}
          onQuery={setQuery}
          count={findCount(query, found ? found.list.length : doc ? null : 0, current)}
          canStep={!!found?.list.length}
          onStep={step}
          onClose={closeFind}
          inputRef={findInput}
          barRef={findBar}
          style={{ top: barTop }}
        />
      )}
    </div>
  );
});

/** The pane without pages: a glyph, what happened, one line, and the next step. */
function EmptyState({ title, body, action, busy = false, alert = false, testId, bodyTestId }: {
  title: string; body?: string; action?: React.ReactNode; busy?: boolean; alert?: boolean; testId?: string; bodyTestId?: string;
}) {
  return (
    <div className="pdf-empty">
      <div className="pdf-empty__glyph" aria-hidden="true">
        {busy ? <span className="spinner" /> : alert ? <IconFileAlert width={40} height={40} strokeWidth={0.6} /> : <IconFile width={40} height={40} strokeWidth={0.6} />}
      </div>
      <p className="pdf-empty__title" data-testid={testId}>{title}</p>
      {body && <p className="pdf-empty__body" data-testid={bodyTestId}>{body}</p>}
      {action}
    </div>
  );
}

export default PdfPane;
