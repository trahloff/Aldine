import { describe, expect, it } from 'vitest';
import { FAR, GAP, NO_AREAS, connector, distance, meets, placeCard, ringBox, type Areas, type Box } from '../place';

// The editor at 1440×900, as measured: toolbar, sidebar, text, PDF below its header.
const VW = 1440, VH = 900, W = 360, H = 178;
const TOOLBAR: Box = { left: 0, top: 0, right: 1440, bottom: 46 };
const PDF_HEAD: Box = { left: 922, top: 46, right: 1440, bottom: 80 };
const EDITOR: Areas = {
  ...NO_AREAS,
  text: { left: 232, top: 80, right: 921, bottom: 700 },
  pdf: { left: 922, top: 80, right: 1440, bottom: 900 },
  controls: [TOOLBAR, PDF_HEAD],
};
const SIDEBAR: Box = { left: 0, top: 46, right: 231, bottom: 900 };

const card = (p: { left: number; top: number }): Box => ({ left: p.left, top: p.top, right: p.left + W, bottom: p.top + H });

describe('placeCard', () => {
  it('puts a sidebar tab’s card below the PDF’s header, clear of the text and the sidebar, with a line to the tab', () => {
    const files: Box = { left: 4, top: 49, right: 36, bottom: 77 };
    const p = placeCard(files, W, H, VW, VH, { ...EDITOR, about: SIDEBAR });
    const c = card(p);
    for (const b of [ringBox(files, VW, VH), SIDEBAR, EDITOR.text!, PDF_HEAD, TOOLBAR]) expect(meets(c, b), JSON.stringify(b)).toBe(false);
    expect(c.top).toBeGreaterThanOrEqual(PDF_HEAD.bottom + GAP);
    expect(p.far).toBe(true);
  });

  it('puts a toolbar button’s card just below the PDF’s header, near the button', () => {
    const typeset: Box = { left: 1317, top: 9, right: 1428, bottom: 37 };
    const p = placeCard(typeset, W, H, VW, VH, EDITOR);
    const c = card(p);
    for (const b of [ringBox(typeset, VW, VH), EDITOR.text!, PDF_HEAD, TOOLBAR]) expect(meets(c, b)).toBe(false);
    expect(distance(c, ringBox(typeset, VW, VH))).toBeLessThanOrEqual(FAR);
    expect(p.far).toBe(false);
  });

  it('puts the card outside a large target when there is room below it', () => {
    const start: Box = { left: 136, top: 194, right: 1304, bottom: 648 };
    const p = placeCard(start, W, H, VW, VH, NO_AREAS);
    const c = card(p);
    expect(meets(c, ringBox(start, VW, VH))).toBe(false);
    expect(c.top).toBeGreaterThanOrEqual(ringBox(start, VW, VH).bottom);
    expect(p.far).toBe(false);
  });

  it('with no room outside a large target, keeps the card off the controls inside it', () => {
    const start: Box = { left: 24, top: 106, right: 1000, bottom: 900 };
    const inside: Box[] = [
      { left: 24, top: 166, right: 194, bottom: 455 }, { left: 226, top: 166, right: 395, bottom: 455 },
      { left: 427, top: 166, right: 597, bottom: 455 }, { left: 629, top: 166, right: 798, bottom: 455 },
      { left: 830, top: 166, right: 1000, bottom: 455 }, { left: 24, top: 505, right: 194, bottom: 790 },
      { left: 24, top: 844, right: 214, bottom: 876 }, { left: 222, top: 844, right: 363, bottom: 876 },
    ];
    const c = card(placeCard(start, W, H, 1024, VH, { ...NO_AREAS, inside }));
    for (const b of inside) expect(meets(c, b), JSON.stringify(b)).toBe(false);
  });
});

describe('placeCard, where room is short', () => {
  it('puts a toolbar button’s card below a PDF pane narrower than the card, at the window’s edge, not on the source', () => {
    const typeset: Box = { left: 1317, top: 9, right: 1428, bottom: 37 };
    const narrow: Areas = {
      ...EDITOR,
      text: { left: 232, top: 80, right: 1159, bottom: 900 },
      pdf: { left: 1160, top: 103, right: 1440, bottom: 900 },
      controls: [TOOLBAR, { left: 1160, top: 46, right: 1440, bottom: 103 }],
    };
    const p = placeCard(typeset, W, H, VW, VH, narrow);
    expect(p).toEqual({ left: VW - GAP - W, top: 103 + GAP, far: false });
  });

  it('keeps a sidebar tab’s card below the toolbar when only the text is beside the sidebar', () => {
    const files: Box = { left: 4, top: 49, right: 36, bottom: 77 };
    const toolbar = { ...TOOLBAR, right: 820 };
    const about = { ...SIDEBAR, bottom: 1180 };
    const c = card(placeCard(files, W, H, 820, 1180, { ...NO_AREAS, text: { left: 232, top: 80, right: 820, bottom: 1180 }, about, controls: [toolbar] }));
    expect(meets(c, toolbar)).toBe(false);
    expect(meets(c, about)).toBe(false);
  });

  it('keeps the card beside a narrow PDF pane below the toolbar', () => {
    const pane: Box = { left: 1160, top: 46, right: 1440, bottom: 900 };
    const head = { ...pane, bottom: 103 };
    const c = card(placeCard(pane, W, H, VW, VH, { ...EDITOR, text: { left: 232, top: 80, right: 1159, bottom: 900 }, pdf: { ...pane, top: 103 }, controls: [TOOLBAR, head] }));
    for (const b of [TOOLBAR, ringBox(pane, VW, VH)]) expect(meets(c, b)).toBe(false);
  });

  it('keeps the card for a full shelf off Home’s bar and off the ring’s edge', () => {
    const bar: Box = { left: 0, top: 0, right: VW, bottom: 52 };
    // six sheets a row down the page, the first two rows in the window
    const inside: Box[] = [194, 527, 860].flatMap((top) => [0, 1, 2, 3, 4, 5].map((k) => ({ left: 136 + k * 200, top, right: 304 + k * 200, bottom: top + 270 })));
    for (const scrolled of [0, 100, 186, 300]) {
      const shelf: Box = { left: 136, top: 194 - scrolled, right: 1304, bottom: 1400 - scrolled };
      const c = card(placeCard(shelf, W, H, VW, VH, { ...NO_AREAS, controls: [bar], inside: inside.map((b) => ({ ...b, top: b.top - scrolled, bottom: b.bottom - scrolled })) }));
      const ring = ringBox(shelf, VW, VH);
      expect(meets(c, bar), `scrolled by ${scrolled}`).toBe(false);
      expect(c.left >= ring.left && c.right <= ring.right, `scrolled by ${scrolled}`).toBe(true);
    }
  });
  it('keeps off Home’s bar even where every free part of the shelf is taken', () => {
    const bar: Box = { left: 0, top: 0, right: VW, bottom: 52 };
    for (const scrolled of [150, 200, 300]) {
      const shelf: Box = { left: 136, top: 194 - scrolled, right: 1304, bottom: 3000 - scrolled };
      // sheets edge to edge from just below the bar: a spot half on the bar covers less of them
      const inside: Box[] = [{ left: 136, top: 60, right: 1304, bottom: VH }];
      expect(meets(card(placeCard(shelf, W, H, VW, VH, { ...NO_AREAS, controls: [bar], inside })), bar), `scrolled by ${scrolled}`).toBe(false);
    }
  });
});

describe('connector', () => {
  it('runs along the ring’s edge, then down the gap before the card, clear of the controls over it', () => {
    const ring: Box = { left: 646, top: 3, right: 794, bottom: 43 };
    const c: Box = { left: 934, top: 92, right: 1294, bottom: 270 };
    // the gap is the PDF's edge: its header, with the typeset status, starts there
    expect(connector(ring, c)).toEqual([[782, 43], [922, 43], [922, 116], [934, 116]]);
  });

  it('is one level stroke along the ring’s edge when the card spans it, not across the neighbours in its row', () => {
    const ring: Box = { left: 2, top: 200, right: 40, bottom: 240 };
    const c: Box = { left: 934, top: 120, right: 1294, bottom: 300 };
    expect(connector(ring, c)).toEqual([[28, 240], [934, 240]]);
  });

  it('starts on the ring and ends on the card when they overlap only a little', () => {
    const c: Box = { left: 934, top: 200, right: 1294, bottom: 378 };
    const on = (x: number, b: Box) => x >= b.left && x <= b.right;
    for (const ring of [
      { left: 910, top: 3, right: 950, bottom: 43 }, { left: 1280, top: 3, right: 1320, bottom: 43 },
      { left: 900, top: 3, right: 936, bottom: 43 }, { left: 1100, top: 3, right: 1140, bottom: 43 },
      { left: 910, top: 600, right: 950, bottom: 640 },
    ]) {
      const [from, to] = connector(ring, c);
      expect(on(from[0], ring), JSON.stringify(ring)).toBe(true);
      expect(on(to[0], c), JSON.stringify(ring)).toBe(true);
      expect(from[0]).toBe(to[0]);
    }
  });
});
