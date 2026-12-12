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

describe('connector', () => {
  it('runs from the ring along its edge and into the card', () => {
    const ring: Box = { left: 2, top: 43, right: 40, bottom: 83 };
    const c: Box = { left: 934, top: 92, right: 1294, bottom: 270 };
    const pts = connector(ring, c);
    expect(pts[0]).toEqual([40, 83]);
    // level with the ring's lower edge, never across the row it sits in
    expect(pts[1][1]).toBe(83);
    expect(pts[pts.length - 1]).toEqual([958, 92]);
  });

  it('is one level stroke when the card spans the target’s height', () => {
    const ring: Box = { left: 2, top: 200, right: 40, bottom: 240 };
    const c: Box = { left: 934, top: 120, right: 1294, bottom: 300 };
    expect(connector(ring, c)).toEqual([[40, 220], [934, 220]]);
  });
});
