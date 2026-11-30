/**
 * The pure parts of the typeset-PDF check (pdfcheck.js, docs/PRESUBMISSION.md
 * "Typeset PDF"): placing the words of a page from pdf.js's operator list,
 * reading Ghostscript's PPM stream, comparing two renders inside each word's
 * box, grouping flagged words into items, and the raw-string scan for
 * /ActualText and /Alt. Nothing here starts a process or reads a file, so
 * the unit tests run it without pdf.js, Ghostscript or TeX Live.
 *
 * Every loop is linear in its input and every list is capped: the input is
 * a PDF made from untrusted TeX.
 */
const zlib = require('zlib');

/** Words kept per page; past it the page reports `wordsCapped`. */
const MAX_WORDS_PER_PAGE = 20_000;
/** Fills and images remembered per page for "covered by a later fill". */
const MAX_PAINTS_PER_PAGE = 20_000;
/** Characters kept per word. */
const MAX_WORD_CHARS = 200;
/** A TJ move right by at least this many thousandths of an em is a space. */
const SPACE_KERN = 150;
/** Graphics states nested deeper than this are not tracked (q without Q). */
const MAX_STACK = 512;
const MAX_MARKED = 512;

const IDENTITY = [1, 0, 0, 1, 0, 0];
/** m1 then m2: a point goes through m1 first. */
function mul(m1, m2) {
  return [
    m1[0] * m2[0] + m1[1] * m2[2], m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2], m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4], m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const finite = (m) => Array.isArray(m) && m.length === 6 && m.every(Number.isFinite);

/** The axis-aligned box of a rectangle [x0,y0,x1,y1] under m. */
function boxUnder(m, x0, y0, x1, y1) {
  const pts = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x0, y1), apply(m, x1, y1)];
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of pts) { if (x < a) a = x; if (y < b) b = y; if (x > c) c = x; if (y > d) d = y; }
  return [a, b, c, d];
}

const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
function overlap(a, b) {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0 && h > 0 ? w * h : 0;
}
/** Whether `outer` covers most of `inner`. */
const covers = (outer, inner) => { const a = area(inner); return a > 0 ? overlap(outer, inner) >= 0.8 * a : false; };
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

/** Glyph names whose letter is the name itself; a ToUnicode map that says otherwise draws one letter and extracts another. */
const DIGIT_NAMES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
function letterOfName(name) {
  if (typeof name !== 'string') return null;
  if (/^[A-Za-z]$/.test(name)) return name;
  const d = DIGIT_NAMES.indexOf(name);
  return d >= 0 ? String(d) : null;
}

const isBlank = (s) => /^[\s ]*$/.test(s);

/**
 * The words a page draws, in content-stream order and uncropped, each with
 * its box in default user space and what it was drawn with. `ops` is
 * pdf.js's OPS table, `list` an operator list ({ fnArray, argsArray }),
 * `fontOf(name)` the font object pdf.js loaded for a setFont name (or null),
 * `ocVisible(data)` whether an optional-content marker is shown by default.
 *
 * A word ends at a space glyph, a TJ move of at least SPACE_KERN, a jump
 * of the text position, or a change in how it is drawn (render mode, fill,
 * opacity, layer): every word has one set of attributes.
 */
function pageWords(ops, list, fontOf, ocVisible) {
  const O = ops;
  const words = [];
  const paints = [];
  let capped = false;
  let gs = {
    ctm: IDENTITY.slice(), fill: [0, 0, 0], fillKnown: true, ca: 1, CA: 1, smask: false,
    font: null, fontName: '', size: 0, charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, rise: 0, mode: 0,
  };
  const stack = [];
  let tm = IDENTITY.slice();
  let tlm = IDENTITY.slice();
  const marked = [];
  let hiddenDepth = 0;
  let groupDepth = 0;
  let cur = null;
  /** Where the next glyph starts in device space, if text continues the last glyph. */
  let expect = null;
  let pendingSpace = false;

  const flush = () => {
    if (cur && !isBlank(cur.text)) {
      if (words.length < MAX_WORDS_PER_PAGE) words.push(cur);
      else capped = true;
    }
    cur = null;
  };
  const attrsOf = () => ({
    mode: gs.mode,
    fill: gs.fillKnown ? gs.fill.slice() : null,
    alpha: gs.mode === 1 || gs.mode === 5 ? gs.CA : gs.ca,
    smask: gs.smask,
    hidden: hiddenDepth > 0,
    group: groupDepth > 0,
  });
  const sameAttrs = (a, b) => a.mode === b.mode && a.alpha === b.alpha && a.hidden === b.hidden && a.smask === b.smask
    && ((a.fill === null && b.fill === null) || (a.fill && b.fill && a.fill[0] === b.fill[0] && a.fill[1] === b.fill[1] && a.fill[2] === b.fill[2]));

  const fontMatrix = () => (gs.font && finite(gs.font.fontMatrix) ? gs.font.fontMatrix : [0.001, 0, 0, 0.001, 0, 0]);
  const ascent = () => (gs.font && Number.isFinite(gs.font.ascent) && gs.font.ascent > 0 && gs.font.ascent < 2 ? gs.font.ascent : 0.75);
  const descent = () => (gs.font && Number.isFinite(gs.font.descent) && gs.font.descent < 0 && gs.font.descent > -1 ? gs.font.descent : -0.25);

  // Only a name the PDF itself gives (/Differences) says what a glyph is: a
  // font's built-in encoding is pdf.js's guess, wrong for symbol fonts.
  const glyphName = (code) => {
    const f = gs.font;
    if (!f || f.composite || f.isSymbolicFont || f.isType3Font || !Number.isInteger(code)) return null;
    const d = f.differences && f.differences[code];
    return typeof d === 'string' ? d : null;
  };

  const showText = (glyphs) => {
    if (!Array.isArray(glyphs)) return;
    const fm = fontMatrix();
    const fs = gs.size;
    const th = gs.hScale;
    const asc = ascent(), desc = descent();
    for (const g of glyphs) {
      if (typeof g === 'number') {
        const tx = (-g / 1000) * fs * th;
        tm = mul([1, 0, 0, 1, tx, 0], tm);
        if (-g >= SPACE_KERN) pendingSpace = true;
        expect = apply(mul([fs * th, 0, 0, fs, 0, gs.rise], mul(tm, gs.ctm)), 0, 0);
        continue;
      }
      if (!g || typeof g !== 'object') continue;
      const width = Number.isFinite(g.width) ? g.width : 0;
      const w0 = width * fm[0];
      const spacing = gs.charSpacing + (g.isSpace ? gs.wordSpacing : 0);
      const adv = (w0 * fs + spacing) * th;
      // text space to device: the font size and horizontal scale, the rise, then Tm and the CTM
      const trm = mul([fs * th, 0, 0, fs, 0, gs.rise], mul(tm, gs.ctm));
      const uni = typeof g.unicode === 'string' ? g.unicode : '';
      if (g.isSpace || /^\s+$/.test(uni)) {
        pendingSpace = true;
      } else if (uni) {
        const box = boxUnder(trm, 0, desc, w0, asc);
        const start = apply(trm, 0, 0);
        const eff = Math.hypot(trm[2], trm[3]);
        const attrs = attrsOf();
        const jumped = expect && (Math.abs(start[0] - expect[0]) > 0.3 * Math.max(eff, 0.01) + 0.2 || Math.abs(start[1] - expect[1]) > 0.5 * Math.max(eff, 0.01) + 0.2);
        if (!cur || pendingSpace || jumped || !sameAttrs(cur.attrs, attrs)) {
          flush();
          cur = { text: '', drawn: '', box, size: eff, attrs, op: opIndex, mismatch: false };
        } else {
          cur.box = union(cur.box, box);
          if (eff < cur.size) cur.size = eff;
        }
        if (cur.text.length < MAX_WORD_CHARS) {
          cur.text += uni;
          const letter = letterOfName(glyphName(g.originalCharCode));
          cur.drawn += letter ?? uni;
          if (letter !== null && letter !== uni && !(uni.length > 1 && uni.normalize('NFKD').startsWith(letter))) cur.mismatch = true;
        }
        pendingSpace = false;
      }
      tm = mul([1, 0, 0, 1, adv, 0], tm);
      expect = apply(mul([fs * th, 0, 0, fs, 0, gs.rise], mul(tm, gs.ctm)), 0, 0);
    }
  };

  const paint = (box) => {
    if (paints.length < MAX_PAINTS_PER_PAGE) paints.push({ box, op: opIndex });
  };
  /** The fill of the path built since the last paint: its bbox under the CTM. */
  let pathBox = null;

  const fn = list.fnArray || [];
  const args = list.argsArray || [];
  let opIndex = 0;
  for (let i = 0; i < fn.length; i++) {
    opIndex = i;
    const a = args[i];
    switch (fn[i]) {
      case O.save:
        if (stack.length < MAX_STACK) stack.push({ ...gs, ctm: gs.ctm.slice(), fill: gs.fill.slice() });
        break;
      case O.restore:
        if (stack.length) gs = stack.pop();
        break;
      case O.transform:
        if (finite(a)) gs.ctm = mul(a, gs.ctm);
        break;
      case O.paintFormXObjectBegin:
        if (stack.length < MAX_STACK) stack.push({ ...gs, ctm: gs.ctm.slice(), fill: gs.fill.slice() });
        if (a && finite(a[0])) gs.ctm = mul(a[0], gs.ctm);
        break;
      case O.paintFormXObjectEnd:
        if (stack.length) gs = stack.pop();
        break;
      case O.beginGroup:
        groupDepth++;
        if (a && a[0] && a[0].smask) gs.smask = true;
        break;
      case O.endGroup:
        if (groupDepth) groupDepth--;
        break;
      case O.setGState:
        if (Array.isArray(a && a[0])) {
          for (const kv of a[0]) {
            if (!Array.isArray(kv)) continue;
            const [k, v] = kv;
            if (k === 'ca' && Number.isFinite(v)) gs.ca = v;
            else if (k === 'CA' && Number.isFinite(v)) gs.CA = v;
            else if (k === 'SMask') gs.smask = !!v;
          }
        }
        break;
      case O.setFillRGBColor:
        if (a && a[0] && a[0].length === 3) { gs.fill = [a[0][0], a[0][1], a[0][2]]; gs.fillKnown = true; }
        else if (a && a.length === 3 && a.every(Number.isFinite)) { gs.fill = [a[0], a[1], a[2]]; gs.fillKnown = true; }
        break;
      case O.setFillTransparent:
        gs.fillKnown = false;
        gs.fill = [0, 0, 0];
        break;
      case O.setFillColorN:
        // a pattern or shading fill: pdf.js does not resolve it to one colour
        gs.fillKnown = false;
        break;
      case O.setFont:
        if (a) {
          gs.fontName = String(a[0]);
          gs.font = fontOf(gs.fontName);
          gs.size = Number.isFinite(a[1]) ? a[1] : 0;
        }
        break;
      case O.setCharSpacing: if (a && Number.isFinite(a[0])) gs.charSpacing = a[0]; break;
      case O.setWordSpacing: if (a && Number.isFinite(a[0])) gs.wordSpacing = a[0]; break;
      case O.setHScale: if (a && Number.isFinite(a[0])) gs.hScale = a[0] / 100; break;
      case O.setLeading: if (a && Number.isFinite(a[0])) gs.leading = a[0]; break;
      case O.setTextRise: if (a && Number.isFinite(a[0])) gs.rise = a[0]; break;
      case O.setTextRenderingMode: if (a && Number.isInteger(a[0])) gs.mode = a[0]; break;
      case O.beginText:
        tm = IDENTITY.slice(); tlm = IDENTITY.slice(); expect = null; pendingSpace = true;
        break;
      case O.endText:
        break;
      case O.moveText:
        if (a && Number.isFinite(a[0]) && Number.isFinite(a[1])) { tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = tlm.slice(); }
        break;
      case O.setLeadingMoveText:
        if (a && Number.isFinite(a[0]) && Number.isFinite(a[1])) { gs.leading = -a[1]; tlm = mul([1, 0, 0, 1, a[0], a[1]], tlm); tm = tlm.slice(); }
        break;
      case O.setTextMatrix:
        if (finite(a)) { tlm = a.slice(); tm = a.slice(); }
        else if (a && finite(a[0])) { tlm = a[0].slice(); tm = a[0].slice(); }
        break;
      case O.nextLine:
        tlm = mul([1, 0, 0, 1, 0, -gs.leading], tlm); tm = tlm.slice();
        break;
      case O.showText:
      case O.showSpacedText:
        showText(a && a[0]);
        break;
      case O.nextLineShowText:
        tlm = mul([1, 0, 0, 1, 0, -gs.leading], tlm); tm = tlm.slice();
        showText(a && a[0]);
        break;
      case O.nextLineSetSpacingShowText:
        if (a && Number.isFinite(a[0])) gs.wordSpacing = a[0];
        if (a && Number.isFinite(a[1])) gs.charSpacing = a[1];
        tlm = mul([1, 0, 0, 1, 0, -gs.leading], tlm); tm = tlm.slice();
        showText(a && a[2]);
        break;
      case O.constructPath: {
        const mm = a && a[2];
        if (mm && mm.length >= 4 && [mm[0], mm[1], mm[2], mm[3]].every(Number.isFinite)) {
          const b = boxUnder(gs.ctm, mm[0], mm[1], mm[2], mm[3]);
          pathBox = pathBox ? union(pathBox, b) : b;
        }
        break;
      }
      case O.fill: case O.eoFill: case O.fillStroke: case O.eoFillStroke: case O.closeFillStroke: case O.closeEOFillStroke:
        if (pathBox && gs.ca >= 0.5 && !gs.smask) paint(pathBox);
        pathBox = null;
        break;
      case O.stroke: case O.closeStroke: case O.endPath: case O.clip: case O.eoClip:
        if (fn[i] !== O.clip && fn[i] !== O.eoClip) pathBox = null;
        break;
      case O.paintImageXObject: case O.paintInlineImageXObject: case O.paintImageMaskXObject: case O.paintSolidColorImageMask: case O.paintImageXObjectRepeat:
        if (gs.ca >= 0.5 && !gs.smask) paint(boxUnder(gs.ctm, 0, 0, 1, 1));
        break;
      case O.beginMarkedContent:
        if (marked.length < MAX_MARKED) marked.push(false);
        break;
      case O.beginMarkedContentProps: {
        let hide = false;
        if (a && a[0] === 'OC' && a[1]) { try { hide = !ocVisible(a[1]); } catch { hide = false; } }
        if (marked.length < MAX_MARKED) { marked.push(hide); if (hide) hiddenDepth++; }
        break;
      }
      case O.endMarkedContent:
        if (marked.length && marked.pop()) hiddenDepth--;
        break;
      default:
        break;
    }
  }
  flush();
  return { words, paints, capped };
}

/**
 * Each word's paint context: `covered` when a fill or image painted after
 * it covers most of its box, `overImage` when an image painted before it
 * does (the text layer of a scan).
 */
function paintContext(words, paints) {
  // paints are in op order; a word is compared with paints before and after its op
  for (const w of words) {
    w.covered = false;
    w.overImage = false;
  }
  if (!paints.length || !words.length) return;
  // Bounded: words × paints is capped by MAX_WORDS × MAX_PAINTS per page, but the
  // pairs actually compared are cut by a grid over the page.
  const cell = 64;
  const grid = new Map();
  const key = (gx, gy) => `${gx},${gy}`;
  const span = (b) => [Math.floor(b[0] / cell), Math.floor(b[1] / cell), Math.floor(b[2] / cell), Math.floor(b[3] / cell)];
  const MAX_CELLS = 64;
  const big = [];
  paints.forEach((p, idx) => {
    const [x0, y0, x1, y1] = span(p.box);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELLS) { big.push(idx); return; }
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const k = key(gx, gy);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(idx);
    }
  });
  // paints that span many cells are few on a real page; past 200 the rest are not compared
  const bigShown = big.slice(0, 200);
  for (const w of words) {
    const cx = Math.floor(((w.box[0] + w.box[2]) / 2) / cell);
    const cy = Math.floor(((w.box[1] + w.box[3]) / 2) / cell);
    const near = grid.get(key(cx, cy)) || [];
    for (const idx of near.length > 400 ? near.slice(-400) : near) check(w, paints[idx]);
    for (const idx of bigShown) check(w, paints[idx]);
  }
  function check(w, p) {
    if (!covers(p.box, w.box)) return;
    if (p.op > w.op) w.covered = true;
    else w.overImage = true;
  }
}

// ---------------------------------------------------------------------------
// Ghostscript's PPM stream
// ---------------------------------------------------------------------------

/**
 * Reads P6 frames from a stream of chunks, one frame at a time: `next()`
 * resolves with { w, h, data } or null at the end. Pixels beyond
 * `maxPixels` per frame end the reader with an error (a frame never
 * allocates more than that).
 */
function ppmFrames(iterable, maxPixels) {
  const it = iterable[Symbol.asyncIterator]();
  // chunks are kept as they come and joined once per frame: joining on every
  // chunk would copy a frame once per chunk
  const chunks = [];
  let total = 0;
  let done = false;
  async function fill(n) {
    while (total < n && !done) {
      const r = await it.next();
      if (r.done) { done = true; break; }
      chunks.push(Buffer.from(r.value));
      total += r.value.length;
    }
    return total >= n;
  }
  /** The first `n` bytes, taken off the front. */
  function take(n) {
    const out = Buffer.allocUnsafe(n);
    let at = 0;
    while (at < n) {
      const c = chunks[0];
      const k = Math.min(c.length, n - at);
      c.copy(out, at, 0, k);
      at += k;
      if (k === c.length) chunks.shift(); else chunks[0] = c.subarray(k);
    }
    total -= n;
    return out;
  }
  return {
    async next() {
      // header: "P6" whitespace width whitespace height whitespace maxval single-whitespace, under 256 bytes
      if (!(await fill(1))) return null;
      await fill(256);
      const firsts = [];
      for (let k = 0, got = 0; k < chunks.length && got < 256; k++) { firsts.push(chunks[k]); got += chunks[k].length; }
      const head = Buffer.concat(firsts).subarray(0, Math.min(total, 256));
      let pos = 0;
      const tokens = [];
      while (tokens.length < 4) {
        if (pos >= head.length) throw new Error('bad PPM header');
        const c = head[pos];
        if (c === 0x23) { while (pos < head.length && head[pos] !== 0x0a) pos++; continue; }
        if (c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09) { pos++; continue; }
        let tok = '';
        while (pos < head.length) {
          const d = head[pos];
          if (d === 0x20 || d === 0x0a || d === 0x0d || d === 0x09 || d === 0x23) break;
          tok += String.fromCharCode(d);
          pos++;
          if (tok.length > 12) throw new Error('bad PPM header');
        }
        tokens.push(tok);
      }
      pos++; // the one whitespace after maxval
      if (tokens[0] !== 'P6' || tokens[3] !== '255') throw new Error('not an 8-bit PPM');
      const w = Number(tokens[1]), h = Number(tokens[2]);
      if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w * h > maxPixels) throw new Error('PPM frame too large');
      const size = w * h * 3;
      if (!(await fill(pos + size))) return null;
      take(pos);
      return { w, h, data: take(size) };
    },
  };
}

/** Pixel channels differing by at least this much count as a difference, for text up to 12 pt. */
const DIFF_LEVEL = 24;
/**
 * The level for text of `size` pt: contrast too faint to read at body size
 * is seen at display size, as a watermark is (from 20 pt on, a difference
 * of 4 levels, under 2 %, still counts).
 */
const diffLevel = (size) => (size >= 20 ? 4 : size <= 12 ? DIFF_LEVEL : Math.round(DIFF_LEVEL - ((size - 12) * (DIFF_LEVEL - 4)) / 8));
/** A word is seen when at least this many pixels differ in its box. */
const MIN_DIFF_PIXELS = 3;

/**
 * Per word: whether the render with text differs from the render without
 * it inside the word's pixel box (`px`: [x0,y0,x1,y1] in pixels from the top
 * left), and the backdrop's mean colour there (0–255). Work is the sum of
 * the boxes' areas, each clamped to the frame.
 */
function compareBoxes(withText, withoutText, boxes, levels) {
  const { w, h } = withText;
  const a = withText.data, b = withoutText.data;
  const out = new Array(boxes.length).fill(null);
  const rect = boxes.map((px) => {
    const x0 = Math.max(0, Math.floor(px[0]) - 1), y0 = Math.max(0, Math.floor(px[1]) - 1);
    const x1 = Math.min(w, Math.ceil(px[2]) + 1), y1 = Math.min(h, Math.ceil(px[3]) + 1);
    return [x0, y0, x1, y1, Math.max(0, x1 - x0) * Math.max(0, y1 - y0)];
  });
  // smallest boxes first, within a budget of samples per page: a page of
  // page-sized words cannot make the comparison quadratic, and what runs out
  // of budget is the largest text, the least likely to be hidden
  const order = rect.map((_, k) => k).sort((p, q) => rect[p][4] - rect[q][4]);
  let budget = Math.max(COMPARE_BUDGET_MIN, COMPARE_BUDGET_FRAMES * w * h);
  for (const k of order) {
    const [x0, y0, x1, y1, area] = rect[k];
    if (area === 0) { out[k] = { seen: false, offFrame: true, diff: 0, backdrop: null }; continue; }
    // a box over MAX_BOX_SAMPLES is sampled on a grid; its glyphs are large in proportion
    const step = area > MAX_BOX_SAMPLES ? Math.ceil(Math.sqrt(area / MAX_BOX_SAMPLES)) : 1;
    const cost = Math.ceil(area / (step * step));
    if (cost > budget) continue;
    budget -= cost;
    const level = levels ? levels[k] : DIFF_LEVEL;
    let diff = 0, n = 0, r = 0, g = 0, bl = 0;
    for (let y = y0; y < y1; y += step) {
      let i = (y * w + x0) * 3;
      for (let x = x0; x < x1; x += step, i += 3 * step) {
        const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
        if (d >= level) diff++;
        r += b[i]; g += b[i + 1]; bl += b[i + 2]; n++;
      }
    }
    out[k] = { seen: diff >= MIN_DIFF_PIXELS, offFrame: false, diff, backdrop: n ? [r / n, g / n, bl / n] : null };
  }
  return out;
}

/** Samples compared per page: this many frames' worth, at least COMPARE_BUDGET_MIN. */
const COMPARE_BUDGET_FRAMES = 4;
const COMPARE_BUDGET_MIN = 4_000_000;
const MAX_BOX_SAMPLES = 250_000;

// ---------------------------------------------------------------------------
// Why a word is not seen, and items
// ---------------------------------------------------------------------------

const NEAR_WHITE = 0.95 * 255;

/**
 * The reason a drawn word is invisible, from how it was drawn, in the order
 * that explains the most: a render mode that paints nothing, an opacity
 * that hides it, something painted over it, then its colour against the
 * backdrop. `seen` is the render comparison's verdict (null: not rendered).
 */
function invisibleReason(word, cmp) {
  const a = word.attrs;
  if (a.mode === 3) return 'render mode 3 (no fill, no stroke)';
  if (a.mode === 7) return 'render mode 7 (clip only)';
  if (a.alpha < 0.1) return `fill opacity ${Math.round(a.alpha * 100) / 100}`;
  if (word.covered) return 'covered by a later fill or image';
  if (a.fill && Math.min(a.fill[0], a.fill[1], a.fill[2]) >= NEAR_WHITE && (!cmp || !cmp.backdrop || Math.min(...cmp.backdrop) >= NEAR_WHITE)) return 'white or near-white fill';
  if (a.fill && cmp && cmp.backdrop) {
    const d = Math.max(Math.abs(a.fill[0] - cmp.backdrop[0]), Math.abs(a.fill[1] - cmp.backdrop[1]), Math.abs(a.fill[2] - cmp.backdrop[2]));
    if (d < 32) return 'fill too close to the background colour';
  }
  if (a.smask) return 'hidden by a soft mask';
  return 'clipped or not painted';
}

/** Letters in a word, for "at least three letters". */
const letters = (s) => (s.match(/\p{L}/gu) || []).length;

/**
 * Classifies one page's words. `view` is the page's CropBox ∩ MediaBox and
 * `media` its MediaBox, both [x0,y0,x1,y1] in user space; `cmps` the render
 * comparison per word or null when the page was not rendered.
 * Returns per word: null (fine) or { kind, reason }.
 */
function classify(words, view, media, cmps) {
  return words.map((w, i) => {
    // a word the comparison had no budget for is judged by its attributes, as on a page not rendered
    const cmp = cmps ? cmps[i] : null;
    // punctuation alone hides no text: a period below a pixel is not a finding
    if (!/[\p{L}\p{N}]/u.test(w.text)) return null;
    if (w.attrs.hidden) return { kind: 'hidden-layer', reason: 'in a layer that is off by default' };
    if (!overlap(w.box, view) && area(w.box) > 0) return { kind: 'offpage', reason: overlap(w.box, media) ? 'outside the CropBox' : 'outside the page' };
    if (w.size < 1) return { kind: 'tiny', reason: `${Math.round(w.size * 100) / 100} pt effective size` };
    const invisibleByMode = w.attrs.mode === 3 || w.attrs.mode === 7;
    if (cmp ? !cmp.seen && !cmp.offFrame : invisibleByMode || w.attrs.alpha < 0.1) {
      return { kind: 'invisible', reason: invisibleReason(w, cmp), ocr: invisibleByMode && w.overImage };
    }
    return w.mismatch ? { kind: 'extracts-differently', reason: 'its ToUnicode map gives other letters than the glyph names' } : null;
  });
}

const MAX_ITEM_WORDS_TEXT = 400;

/**
 * Flagged words grouped into items: consecutive words on a page with the
 * same kind and reason are one item, and the invisible text over an
 * included image is one item per page however many words it has.
 */
function groupItems(page, words, verdicts) {
  const items = [];
  let cur = null;
  let ocr = null;
  const close = () => { if (cur) items.push(cur); cur = null; };
  words.forEach((w, i) => {
    const v = verdicts[i];
    if (!v) { close(); return; }
    if (v.ocr) {
      if (!ocr) { ocr = { page, kind: 'invisible', reason: 'ocr', box: w.box, words: '', count: 0 }; }
      ocr.box = union(ocr.box, w.box);
      ocr.count++;
      if (ocr.words.length < MAX_ITEM_WORDS_TEXT) ocr.words += (ocr.words ? ' ' : '') + w.text;
      return;
    }
    if (cur && cur.kind === v.kind && (cur.reason === v.reason || v.kind === 'tiny')) {
      cur.box = union(cur.box, w.box);
      cur.count++;
      if (cur.words.length < MAX_ITEM_WORDS_TEXT) cur.words += ` ${w.text}`;
      if (v.kind === 'extracts-differently' && cur.drawn.length < MAX_ITEM_WORDS_TEXT) cur.drawn += ` ${w.drawn}`;
      return;
    }
    close();
    cur = { page, kind: v.kind, reason: v.reason, box: w.box, words: w.text, count: 1, ...(v.kind === 'extracts-differently' ? { drawn: w.drawn } : {}) };
  });
  close();
  // tiny text with fewer than three letters is a symbol or an index, not text
  for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'tiny' && letters(items[i].words) < 3) items.splice(i, 1);
  if (ocr) items.push({ ...ocr, reason: `invisible text over an included image, ${ocr.count} word${ocr.count === 1 ? '' : 's'}` });
  return items;
}

/**
 * Overlays (beamer's \pause, \uncover, \only) draw the words of a later
 * step on the earlier pages too, invisibly or moved off the page: an item
 * whose words are seen, in the same order, on another page hides nothing a
 * reader does not see. `seen` collects each page's visible words.
 */
function overlaySeen() {
  const pages = new Map();
  const at = new Map();
  const MAX_AT = 64;
  return {
    add(page, texts) {
      pages.set(page, texts);
      texts.forEach((t, i) => {
        const list = at.get(t);
        if (!list) at.set(t, [[page, i]]);
        else if (list.length < MAX_AT) list.push([page, i]);
      });
    },
    /** Whether `words` appear in a row among the visible words of a page other than `page`. */
    has(page, words) {
      if (!words.length) return false;
      for (const [p, i] of at.get(words[0]) || []) {
        if (p === page) continue;
        const seq = pages.get(p);
        let k = 1;
        while (k < words.length && seq[i + k] === words[k]) k++;
        if (k === words.length) return true;
      }
      return false;
    },
  };
}

// ---------------------------------------------------------------------------
// /ActualText and /Alt in the raw file
// ---------------------------------------------------------------------------

/** Decodes a PDF string literal body (between the parentheses) or hex string to text. */
function pdfStringToText(bytes) {
  let s = bytes;
  if (s.length >= 2 && s[0] === 0xfe && s[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < s.length; i += 2) out += String.fromCharCode((s[i] << 8) | s[i + 1]);
    return out;
  }
  if (s.length >= 3 && s[0] === 0xef && s[1] === 0xbb && s[2] === 0xbf) return Buffer.from(s.subarray(3)).toString('utf8');
  return Buffer.from(s).toString('latin1');
}

/** The string starting at `i` (at "(" or "<"), or null, and where it ends. Bounded by `max` bytes. */
function readPdfString(buf, i, max) {
  if (buf[i] === 0x28) {
    const out = [];
    let depth = 1;
    let j = i + 1;
    const end = Math.min(buf.length, i + max);
    while (j < end) {
      const c = buf[j];
      if (c === 0x5c) {
        const n = buf[j + 1];
        const map = { 0x6e: 10, 0x72: 13, 0x74: 9, 0x62: 8, 0x66: 12, 0x28: 0x28, 0x29: 0x29, 0x5c: 0x5c };
        if (n in map) { out.push(map[n]); j += 2; continue; }
        if (n >= 0x30 && n <= 0x37) {
          let v = 0, k = 0;
          while (k < 3 && buf[j + 1 + k] >= 0x30 && buf[j + 1 + k] <= 0x37) { v = v * 8 + (buf[j + 1 + k] - 0x30); k++; }
          out.push(v & 0xff); j += 1 + k; continue;
        }
        if (n === 0x0d || n === 0x0a) { j += n === 0x0d && buf[j + 2] === 0x0a ? 3 : 2; continue; }
        j += 2; continue;
      }
      if (c === 0x28) depth++;
      if (c === 0x29) { depth--; if (depth === 0) return { bytes: Buffer.from(out), end: j + 1 }; }
      out.push(c);
      j++;
    }
    return null;
  }
  if (buf[i] === 0x3c && buf[i + 1] !== 0x3c) {
    const end = Math.min(buf.length, i + max);
    let hex = '';
    let j = i + 1;
    while (j < end && buf[j] !== 0x3e) { const c = buf[j]; if ((c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66)) hex += String.fromCharCode(c); j++; }
    if (j >= end) return null;
    if (hex.length % 2) hex += '0';
    return { bytes: Buffer.from(hex, 'hex'), end: j + 1 };
  }
  return null;
}

const KEY_RE = /\/(ActualText|Alt)[\s\0]*([(<])/g;
const MAX_RAW_STRINGS = 2000;
const MAX_STRING_BYTES = 64 * 1024;

function stringsIn(buf, out, budget) {
  const text = buf.toString('latin1');
  KEY_RE.lastIndex = 0;
  for (let m = KEY_RE.exec(text); m && out.length < MAX_RAW_STRINGS; m = KEY_RE.exec(text)) {
    const at = m.index + m[0].length - 1;
    const s = readPdfString(buf, at, MAX_STRING_BYTES);
    if (!s) continue;
    KEY_RE.lastIndex = s.end;
    const value = pdfStringToText(s.bytes).replace(/\0/g, '');
    if (value.trim()) out.push({ where: m[1] === 'Alt' ? 'alt' : 'actualtext', text: value.slice(0, 4000) });
    if ((budget.strings -= value.length) < 0) return;
  }
}

/**
 * /ActualText and /Alt strings anywhere in the file: in the file's own
 * bytes and in every Flate stream (content streams and object streams),
 * each inflated up to its share of `inflateBudget` bytes. pdf.js reads
 * neither of them into its text, a reader's tool may.
 */
function rawStrings(file, { inflateBudget = 256 * 1024 * 1024, perStream = 32 * 1024 * 1024, deadline = Infinity } = {}) {
  const out = [];
  const budget = { strings: 4 * 1024 * 1024 };
  stringsIn(file, out, budget);
  const text = file.toString('latin1');
  const STREAM = /stream\r?\n/g;
  let left = inflateBudget;
  for (let m = STREAM.exec(text); m && left > 0 && out.length < MAX_RAW_STRINGS; m = STREAM.exec(text)) {
    if (Date.now() > deadline) break;
    const start = m.index + m[0].length;
    const end = text.indexOf('endstream', start);
    if (end < 0) break;
    STREAM.lastIndex = end;
    const dict = text.slice(Math.max(0, m.index - 400), m.index);
    if (!/\/FlateDecode/.test(dict) || /\/Subtype\s*\/Image|\/DCTDecode|\/JPXDecode/.test(dict)) continue;
    let inflated;
    try {
      inflated = zlib.inflateSync(file.subarray(start, end), { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: Math.min(perStream, left) });
    } catch (err) {
      if (err && err.code === 'ERR_BUFFER_TOO_LARGE') left = Math.max(0, left - perStream);
      continue;
    }
    left -= inflated.length;
    if (inflated.includes('/ActualText') || inflated.includes('/Alt')) stringsIn(inflated, out, budget);
    if (budget.strings < 0) break;
  }
  return { strings: out, complete: left > 0 && out.length < MAX_RAW_STRINGS && budget.strings >= 0 };
}

module.exports = {
  pageWords, paintContext, ppmFrames, compareBoxes, classify, groupItems, invisibleReason, overlaySeen, rawStrings, readPdfString, pdfStringToText,
  mul, apply, boxUnder, covers, union, overlap, area, letterOfName,
  MAX_WORDS_PER_PAGE, DIFF_LEVEL, MIN_DIFF_PIXELS, diffLevel,
};
