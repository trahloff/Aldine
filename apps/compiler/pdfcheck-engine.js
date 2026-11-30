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

/** Words kept per page (punctuation alone and repeats in place not counted); past it the page is checked only partly. */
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
/** Ligature glyph names and the letters they stand for: the only glyphs allowed to extract as several letters. */
const LIGATURES = { ff: 'ff', fi: 'fi', fl: 'fl', ffi: 'ffi', ffl: 'ffl', f_f: 'ff', f_i: 'fi', f_l: 'fl', f_f_i: 'ffi', f_f_l: 'ffl', st: 'st', s_t: 'st', c_t: 'ct', IJ: 'IJ', ij: 'ij', ae: 'ae', AE: 'AE', oe: 'oe', OE: 'OE', germandbls: 'ss', Germandbls: 'SS', SS: 'SS' };
/** Adobe Glyph List names of the symbols TeX fonts carry: a glyph so named must extract as its symbol. */
const SYMBOL_NAMES = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", quoteright: '’', parenleft: '(',
  parenright: ')', asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', colon: ':', semicolon: ';', less: '<', equal: '=',
  greater: '>', question: '?', at: '@', bracketleft: '[', backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`',
  quoteleft: '‘', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~', endash: '–', emdash: '—', bullet: '•', quotedblleft: '“',
  quotedblright: '”', quotesinglbase: '‚', quotedblbase: '„', guillemotleft: '«', guillemotright: '»', guilsinglleft: '‹', guilsinglright: '›',
  dagger: '†', daggerdbl: '‡', section: '§', paragraph: '¶', exclamdown: '¡', questiondown: '¿', periodcentered: '·', ellipsis: '…',
  perthousand: '‰', degree: '°', copyright: '©', registered: '®', trademark: '™', sterling: '£', yen: '¥', cent: '¢', Euro: '€',
  minus: '−', multiply: '×', divide: '÷', plusminus: '±', acute: '´', dieresis: '¨', circumflex: 'ˆ', tilde: '˜', macron: '¯', breve: '˘',
  dotaccent: '˙', ring: '˚', cedilla: '¸', hungarumlaut: '˝', ogonek: '˛', caron: 'ˇ', visiblespace: '␣', compwordmark: '', cwm: '',
};
/** What a named glyph stands for, when its name says it: a symbol, or a uniXXXX / uXXXX[XX] code point. */
function nameChar(name) {
  if (typeof name !== 'string') return null;
  if (name in SYMBOL_NAMES) return SYMBOL_NAMES[name];
  const m = /^uni([0-9A-F]{4})$|^u([0-9A-F]{4,6})$/.exec(name);
  if (m) { const cp = parseInt(m[1] || m[2], 16); return cp <= 0x10ffff ? String.fromCodePoint(cp) : null; }
  return null;
}
const baseLetters = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '');

const LIGATURE_CHARS = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' };
const expandLigatures = (s) => s.replace(/[ﬀ-ﬆ]/g, (c) => LIGATURE_CHARS[c] ?? c);

const isBlank = (s) => /^[\s ]*$/.test(s);
const hasWordChar = (s) => /[\p{L}\p{N}]/u.test(s);
const NEAR_WHITE = 242;

/**
 * The words a page draws, in content-stream order and uncropped, each with
 * its box in default user space and what it was drawn with. `ops` is
 * pdf.js's OPS table, `list` an operator list ({ fnArray, argsArray }),
 * `fontOf(name)` the font object pdf.js loaded for a setFont name (or null),
 * `ocVisible(data)` whether an optional-content marker is shown by default
 * (data null: a marker pdf.js could not resolve).
 *
 * A word ends at a glyph whose text is white space (what it extracts as, not
 * its character code), a TJ move of at least SPACE_KERN, a jump of the text
 * position, or a change in how it is drawn (render mode, fill, opacity,
 * layer, annotation). Words drawn by an annotation's appearance carry its id
 * in `annot`. Punctuation alone and a word repeated at the same place are not
 * kept, so neither fills the cap.
 */
function pageWords(ops, list, fontOf, ocVisible) {
  const O = ops;
  const words = [];
  const paints = [];
  let capped = false;
  let gs = {
    ctm: IDENTITY.slice(), fill: [0, 0, 0], fillKnown: true, stroke: [0, 0, 0], lineWidth: 1, ca: 1, CA: 1, smask: false,
    font: null, fontName: '', size: 0, charSpacing: 0, wordSpacing: 0, hScale: 1, leading: 0, rise: 0, mode: 0,
  };
  const stack = [];
  let tm = IDENTITY.slice();
  let tlm = IDENTITY.slice();
  const marked = [];
  let hiddenDepth = 0;
  let groupDepth = 0;
  let annot = null;
  const annotStack = [];
  let cur = null;
  /** Where the next glyph starts in device space, if text continues the last glyph. */
  let expect = null;
  let pendingSpace = false;
  const placed = new Set();
  /** Letters and digits of every glyph placed outside annotations, whatever the word caps: what getTextContent is checked against. */
  const placedLetters = new Map();

  const flush = () => {
    if (cur && !isBlank(cur.text) && hasWordChar(cur.text)) {
      const key = `${cur.text}\0${Math.round(cur.box[0] * 2)}\0${Math.round(cur.box[1] * 2)}\0${cur.annot ?? ''}`;
      if (!placed.has(key)) {
        if (placed.size < 4 * MAX_WORDS_PER_PAGE) placed.add(key);
        if (words.length < MAX_WORDS_PER_PAGE) words.push(cur);
        else capped = true;
      }
    }
    cur = null;
  };
  const attrsOf = () => ({
    mode: gs.mode,
    // text drawn as an outline only (modes 1 and 5): its stroke colour and width in device space
    ...(gs.mode === 1 || gs.mode === 5 ? { stroke: gs.stroke.slice(), lineWidth: gs.lineWidth * Math.sqrt(Math.abs(gs.ctm[0] * gs.ctm[3] - gs.ctm[1] * gs.ctm[2])) } : {}),
    fill: gs.fillKnown ? gs.fill.slice() : null,
    alpha: gs.mode === 1 || gs.mode === 5 ? gs.CA : gs.ca,
    smask: gs.smask,
    hidden: hiddenDepth > 0,
    group: groupDepth > 0,
  });
  const sameAttrs = (a, b) => a.mode === b.mode && a.alpha === b.alpha && a.lineWidth === b.lineWidth && a.hidden === b.hidden && a.smask === b.smask
    && ((a.fill === null && b.fill === null) || (a.fill && b.fill && a.fill[0] === b.fill[0] && a.fill[1] === b.fill[1] && a.fill[2] === b.fill[2]));

  const fontMatrix = () => (gs.font && finite(gs.font.fontMatrix) ? gs.font.fontMatrix : [0.001, 0, 0, 0.001, 0, 0]);
  const ascent = () => (gs.font && Number.isFinite(gs.font.ascent) && gs.font.ascent > 0 && gs.font.ascent < 2 ? gs.font.ascent : 0.75);
  const descent = () => (gs.font && Number.isFinite(gs.font.descent) && gs.font.descent < 0 && gs.font.descent > -1 ? gs.font.descent : -0.25);

  // Only a name the PDF itself gives (/Differences) says what a glyph is, in a
  // symbolic font too: a font's built-in encoding is pdf.js's guess, wrong for symbol fonts.
  const glyphName = (code) => {
    const f = gs.font;
    if (!f || f.composite || f.isType3Font || !Number.isInteger(code)) return null;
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
      // word spacing is the code-32 rule of the PDF; what the glyph extracts as decides where words break
      const spacing = gs.charSpacing + (g.isSpace ? gs.wordSpacing : 0);
      const adv = (w0 * fs + spacing) * th;
      // text space to device: the font size and horizontal scale, the rise, then Tm and the CTM
      const trm = mul([fs * th, 0, 0, fs, 0, gs.rise], mul(tm, gs.ctm));
      const uni = typeof g.unicode === 'string' ? g.unicode : '';
      if (!uni || /^\s+$/.test(uni)) {
        if (uni) pendingSpace = true;
      } else {
        const box = boxUnder(trm, 0, desc, w0, asc);
        const start = apply(trm, 0, 0);
        const eff = Math.hypot(trm[2], trm[3]);
        // drawn width against height: a squeeze that leaves letters a sliver
        const squeeze = eff > 0 ? Math.hypot(trm[0], trm[1]) / eff : 1;
        const attrs = attrsOf();
        const jumped = expect && (Math.abs(start[0] - expect[0]) > 0.3 * Math.max(eff, 0.01) + 0.2 || Math.abs(start[1] - expect[1]) > 0.5 * Math.max(eff, 0.01) + 0.2);
        if (!cur || pendingSpace || jumped || !sameAttrs(cur.attrs, attrs) || cur.annot !== annot) {
          flush();
          cur = { text: '', drawn: '', box, size: eff, attrs, op: opIndex, mismatch: false, glyphs: 0, nameless: 0, namelessChars: 0, adv: 0, width: 0, squeeze, annot, fontType3: !!(gs.font && gs.font.isType3Font) };
        } else {
          cur.box = union(cur.box, box);
          if (eff < cur.size) cur.size = eff;
          if (squeeze < cur.squeeze) cur.squeeze = squeeze;
        }
        if (!annot) for (const ch of baseLetters(expandLigatures(uni))) if (/[\p{L}\p{N}]/u.test(ch)) placedLetters.set(ch, (placedLetters.get(ch) || 0) + 1);
        cur.glyphs++;
        cur.width += Math.abs(w0 * fs * th) * Math.hypot(gs.ctm[0], gs.ctm[1]) * Math.hypot(tm[0], tm[1]);
        cur.adv += Math.abs(adv) * Math.hypot(gs.ctm[0], gs.ctm[1]) * Math.hypot(tm[0], tm[1]);
        if (cur.text.length < MAX_WORD_CHARS) {
          const name = glyphName(g.originalCharCode);
          const letter = letterOfName(name);
          const text = expandLigatures(uni);
          cur.text += uni;
          cur.drawn += letter ?? (name && LIGATURES[name]) ?? uni;
          // a named letter may extract with accents on it, nothing more
          const nfkd = uni.normalize('NFKD');
          if (letter !== null && letter !== uni && !(nfkd.startsWith(letter) && /^\p{M}*$/u.test(nfkd.slice(letter.length)))) cur.mismatch = true;
          // a symbol's glyph (or a uniXXXX one) must extract as what its name says: letters or digits from a
          // period or a bracket are text the page does not draw
          const sym = letter === null && !(name && LIGATURES[name]) ? nameChar(name) : null;
          if (sym !== null && baseLetters(uni) !== baseLetters(sym) && /[\p{L}\p{N}]/u.test(uni)) cur.mismatch = true;
          if (sym !== null) cur.drawn = cur.drawn.slice(0, -(letter ?? (name && LIGATURES[name]) ?? uni).length) + (sym || '·');
          // one glyph that extracts as a phrase: only a ligature may give several letters, and never a space
          const lig = name && LIGATURES[name];
          if ((text.length > 3 || /\s/.test(uni)) && !(lig && text === lig)) cur.mismatch = true;
          if (name === null) { cur.nameless++; cur.namelessChars += Array.from(text).length; }
        }
        pendingSpace = false;
      }
      tm = mul([1, 0, 0, 1, adv, 0], tm);
      expect = apply(mul([fs * th, 0, 0, fs, 0, gs.rise], mul(tm, gs.ctm)), 0, 0);
    }
  };

  const paint = (box, kind) => {
    if (paints.length < MAX_PAINTS_PER_PAGE) paints.push({ box, op: opIndex, kind, fill: kind === 'fill' && gs.fillKnown ? gs.fill.slice() : null, annot });
  };
  /** The fill of the path built since the last paint: its bbox under the CTM. */
  let pathBox = null;

  const fn = list.fnArray || [];
  const args = list.argsArray || [];
  let opIndex = 0;
  const push = () => { if (stack.length < MAX_STACK) stack.push({ ...gs, ctm: gs.ctm.slice(), fill: gs.fill.slice() }); };
  for (let i = 0; i < fn.length; i++) {
    opIndex = i;
    const a = args[i];
    switch (fn[i]) {
      case O.save: push(); break;
      case O.restore: if (stack.length) gs = stack.pop(); break;
      case O.transform: if (finite(a)) gs.ctm = mul(a, gs.ctm); break;
      case O.paintFormXObjectBegin:
        push();
        if (a && finite(a[0])) gs.ctm = mul(a[0], gs.ctm);
        break;
      case O.paintFormXObjectEnd: if (stack.length) gs = stack.pop(); break;
      case O.beginAnnotation:
        // the appearance is drawn under the annotation's own matrix, then its placement
        flush();
        push();
        annotStack.push(annot);
        annot = a && a[0] != null ? String(a[0]) : 'annotation';
        if (a && finite(a[2]) && finite(a[3])) gs.ctm = mul(a[3], mul(a[2], gs.ctm));
        break;
      case O.endAnnotation:
        flush();
        if (stack.length) gs = stack.pop();
        annot = annotStack.length ? annotStack.pop() : null;
        break;
      case O.beginGroup:
        groupDepth++;
        if (a && a[0] && a[0].smask) gs.smask = true;
        break;
      case O.endGroup: if (groupDepth) groupDepth--; break;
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
        else if (a && a.length === 3 && Array.prototype.every.call(a, Number.isFinite)) { gs.fill = [a[0], a[1], a[2]]; gs.fillKnown = true; }
        break;
      case O.setFillTransparent: gs.fillKnown = false; gs.fill = [0, 0, 0]; break;
      case O.setStrokeRGBColor:
        if (a && a[0] && a[0].length === 3) gs.stroke = [a[0][0], a[0][1], a[0][2]];
        else if (a && a.length === 3 && Array.prototype.every.call(a, Number.isFinite)) gs.stroke = [a[0], a[1], a[2]];
        break;
      case O.setLineWidth: if (a && Number.isFinite(a[0])) gs.lineWidth = a[0]; break;
      // a pattern or shading fill: pdf.js does not resolve it to one colour
      case O.setFillColorN: gs.fillKnown = false; break;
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
      case O.beginText: tm = IDENTITY.slice(); tlm = IDENTITY.slice(); expect = null; pendingSpace = true; break;
      case O.endText: break;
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
      case O.nextLine: tlm = mul([1, 0, 0, 1, 0, -gs.leading], tlm); tm = tlm.slice(); break;
      case O.showText: case O.showSpacedText: showText(a && a[0]); break;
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
        if (pathBox && gs.ca >= 0.5 && !gs.smask) paint(pathBox, 'fill');
        pathBox = null;
        break;
      case O.stroke: case O.closeStroke: case O.endPath: pathBox = null; break;
      case O.clip: case O.eoClip: break;
      case O.paintImageXObject: case O.paintInlineImageXObject: case O.paintImageMaskXObject: case O.paintSolidColorImageMask: case O.paintImageXObjectRepeat:
        if (gs.ca >= 0.5 && !gs.smask) paint(boxUnder(gs.ctm, 0, 0, 1, 1), 'image');
        break;
      case O.beginMarkedContent: if (marked.length < MAX_MARKED) marked.push(false); break;
      case O.beginMarkedContentProps: {
        let hide = false;
        if (a && a[0] === 'OC') { try { hide = !ocVisible(a[1] || null); } catch { hide = false; } }
        if (marked.length < MAX_MARKED) { marked.push(hide); if (hide) hiddenDepth++; }
        break;
      }
      case O.endMarkedContent: if (marked.length && marked.pop()) hiddenDepth--; break;
      default: break;
    }
  }
  flush();
  return { words, paints, capped, placedLetters };
}

/**
 * Each word's paint context: `covered` when a fill or image painted after
 * it covers most of its box, `overImage` when an image painted before it
 * does (the text layer of a scan), `onDark` when an earlier fill that is not
 * near-white covers it (white text there is seen without a render).
 */
function paintContext(words, paints) {
  for (const w of words) { w.covered = false; w.overImage = false; w.onDark = false; w.backFill = null; w.backOp = -1; }
  if (!paints.length || !words.length) return;
  // the pairs compared are cut by a grid over the page, each list capped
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
  const bigShown = big.slice(0, 200);
  for (const w of words) {
    const cx = Math.floor(((w.box[0] + w.box[2]) / 2) / cell);
    const cy = Math.floor(((w.box[1] + w.box[3]) / 2) / cell);
    const near = grid.get(key(cx, cy)) || [];
    for (const idx of near.length > 400 ? near.slice(-400) : near) check(w, paints[idx]);
    for (const idx of bigShown) check(w, paints[idx]);
  }
  function check(w, p) {
    if (p.annot !== w.annot || !covers(p.box, w.box)) return;
    if (p.op > w.op) { w.covered = true; return; }
    if (p.kind === 'image') { w.overImage = true; w.onDark = true; }
    else if (p.fill && Math.min(p.fill[0], p.fill[1], p.fill[2]) < NEAR_WHITE) w.onDark = true;
    // what lies right under the word: the last paint before it (an image's colour is unknown)
    if (p.op > w.backOp) { w.backOp = p.op; w.backFill = p.kind === 'image' ? 'image' : p.fill; }
  }
}

/**
 * Words of three letters or more drawn over another word that is not the
 * same text (a run hidden under visible text, or blank glyphs laid over it):
 * returns the pairs of indices. Text drawn twice in place to embolden it is
 * the same text and is left alone.
 */
function drawnOver(words) {
  const cell = 24;
  const grid = new Map();
  const cand = [];
  words.forEach((w, i) => {
    if (w.annot || letters(w.text) < 2 || area(w.box) <= 0 || w.box[2] - w.box[0] > 2000) return;
    cand.push(i);
    const gx = Math.floor(w.box[0] / cell), gy = Math.floor(((w.box[1] + w.box[3]) / 2) / cell);
    const k = `${gx},${gy}`;
    if (!grid.has(k)) grid.set(k, []);
    const l = grid.get(k);
    if (l.length < 64) l.push(i);
  });
  const over = new Map();
  for (const i of cand) {
    const w = words[i];
    const gx0 = Math.floor(w.box[0] / cell) - 1, gx1 = Math.floor(w.box[2] / cell);
    const gy = Math.floor(((w.box[1] + w.box[3]) / 2) / cell);
    let looked = 0, covered = 0;
    const others = [];
    for (let gx = gx0; gx <= gx1 && looked < 400; gx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${gx},${gy + dy}`) || []) {
        looked++;
        if (j === i || words[j].text === w.text) continue;
        const o = overlap(w.box, words[j].box);
        if (o > 0) { covered += o; if (others.length < 16) others.push(j); }
      }
    }
    // the union of the words over it, taken as the sum: they do not overlap each other in real text
    if (covered > 0.5 * area(w.box)) over.set(i, others);
  }
  // two-letter words count only in a row of five such: a hidden phrase cut into pairs, not a stray "of"
  const out = [];
  let run = [];
  const flushRun = () => { if (run.length >= 5 || run.some((k) => letters(words[k].text) >= 3)) for (const k of run) if (letters(words[k].text) >= 3 || run.length >= 5) out.push([k, over.get(k)]); run = []; };
  for (let i = 0; i < words.length; i++) {
    if (over.has(i)) run.push(i); else flushRun();
  }
  flushRun();
  return out;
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

/** Whether two frames differ anywhere (sampled every 7th pixel, so a line of text is not missed). */
function framesDiffer(a, b) {
  if (a.w !== b.w || a.h !== b.h) return true;
  for (let i = 0; i < a.data.length; i += 3 * 7) if (Math.abs(a.data[i] - b.data[i]) > 24 || Math.abs(a.data[i + 1] - b.data[i + 1]) > 24) return true;
  return false;
}

/** Whether a rendered frame is the size the page has at `dpi` (within a pixel and a half): Ghostscript's frames are paired with pages by order. */
const frameFits = (frame, wPt, hPt, dpi) => !!frame && Math.abs(frame.w - (wPt * dpi) / 72) <= 1.5 && Math.abs(frame.h - (hPt * dpi) / 72) <= 1.5;

/** Pixel channels differing by at least this much count as a difference, for text of 6 to 12 pt. */
const DIFF_LEVEL = 24;
/** Under 5 pt, text needs this much contrast to be read. */
const SMALL_TEXT_LEVEL = 96;
/**
 * The level for text of `size` pt: small text needs strong contrast to be
 * read; contrast too faint at body size is seen at display size, as a
 * watermark is (from 20 pt on, 4 levels, under 2 %, still count).
 */
function diffLevel(size, fill) {
  // \tiny is 5 pt and measures a hair under it; a light fill gets the small-text bar up to 6 pt
  if (size < 4.9) return SMALL_TEXT_LEVEL;
  if (size < 6 && fill && Math.min(fill[0], fill[1], fill[2]) >= 200) return SMALL_TEXT_LEVEL;
  if (size <= 12) return DIFF_LEVEL;
  if (size >= 20) return 4;
  return Math.round(DIFF_LEVEL - ((size - 12) * (DIFF_LEVEL - 4)) / 8);
}
/** A word is seen when at least this many of its pixels differ. */
const MIN_DIFF_PIXELS = 3;
/** Samples compared per page: this many frames' worth, at least COMPARE_BUDGET_MIN. */
const COMPARE_BUDGET_FRAMES = 4;
const COMPARE_BUDGET_MIN = 4_000_000;
const MAX_BOX_SAMPLES = 250_000;
/** A box never gets fewer samples than this, however little budget is left. */
const MIN_BOX_SAMPLES = 64;
/** Boxes up to this many pixels are compared whole, whatever the budget. */
const FULL_BOX_SAMPLES = 2048;

/** Whether a word's attributes make it worth comparing first. */
const suspicious = (w) => {
  const a = w.attrs || {};
  return !a.fill || Math.min(a.fill[0], a.fill[1], a.fill[2]) >= 200 || a.alpha < 0.5 || a.mode !== 0 || w.size < 6 || a.smask;
};

/**
 * Per word: whether the render with text differs from the render without
 * it inside the word's pixel box (`boxes`: [x0,y0,x1,y1] in pixels from the
 * top left), counting a differing pixel for the word only when its colour
 * is nearer the word's fill than the backdrop's (so text drawn over the word
 * does not lend it its pixels), and the backdrop's mean colour and spread.
 *
 * Suspicious words are compared first, then by size, within a budget of
 * samples per page; a box gets fewer samples (a coarser grid) as the budget
 * runs low and never none. `coarse` marks a sampled box, whose "nothing
 * differs" is not trusted on its own.
 */
function compareBoxes(withText, withoutText, boxes, levels, words) {
  const { w, h } = withText;
  const a = withText.data, b = withoutText.data;
  const out = new Array(boxes.length).fill(null);
  const rect = boxes.map((px) => {
    const x0 = Math.max(0, Math.floor(px[0]) - 1), y0 = Math.max(0, Math.floor(px[1]) - 1);
    const x1 = Math.min(w, Math.ceil(px[2]) + 1), y1 = Math.min(h, Math.ceil(px[3]) + 1);
    return [x0, y0, x1, y1, Math.max(0, x1 - x0) * Math.max(0, y1 - y0)];
  });
  const sus = boxes.map((_, k) => (words && words[k] ? suspicious(words[k]) : false));
  const order = rect.map((_, k) => k).sort((p, q) => (sus[q] - sus[p]) || rect[p][4] - rect[q][4]);
  let budget = Math.max(COMPARE_BUDGET_MIN, COMPARE_BUDGET_FRAMES * w * h);
  let left = order.length;
  for (const k of order) {
    left--;
    const [x0, y0, x1, y1, area] = rect[k];
    if (area === 0) { out[k] = { seen: false, offFrame: true, diff: 0, area: 0, backdrop: null, std: 0, coarse: false }; continue; }
    const cap = Math.max(MIN_BOX_SAMPLES, Math.min(MAX_BOX_SAMPLES, Math.floor(budget / (left + 1))));
    // a word-sized box is always compared whole: 20,000 of them are 40 M samples at most
    const step = area > Math.max(cap, FULL_BOX_SAMPLES) ? Math.ceil(Math.sqrt(area / cap)) : 1;
    const level = levels ? levels[k] : DIFF_LEVEL;
    const fill = words && words[k] && words[k].attrs && words[k].attrs.mode === 0 ? words[k].attrs.fill : null;
    let diff = 0, n = 0, r = 0, g = 0, bl = 0, lum = 0, lum2 = 0;
    for (let y = y0; y < y1; y += step) {
      let i = (y * w + x0) * 3;
      for (let x = x0; x < x1; x += step, i += 3 * step) {
        const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
        if (d >= level) {
          if (!fill) diff++;
          else {
            const toFill = Math.max(Math.abs(a[i] - fill[0]), Math.abs(a[i + 1] - fill[1]), Math.abs(a[i + 2] - fill[2]));
            if (toFill < level && toFill < d) diff++;
          }
        }
        r += b[i]; g += b[i + 1]; bl += b[i + 2];
        const l = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2];
        lum += l; lum2 += l * l; n++;
      }
    }
    budget -= n;
    const mean = lum / n;
    const backdrop = [r / n, g / n, bl / n];
    out[k] = {
      seen: diff >= MIN_DIFF_PIXELS, offFrame: false, diff: diff * step * step, area, coarse: step > 1,
      backdrop, std: Math.sqrt(Math.max(0, lum2 / n - mean * mean)),
      // the word's own contrast against what is under it, 0-255 (null: its fill is not one colour)
      contrast: fill ? Math.max(Math.abs(fill[0] - backdrop[0]), Math.abs(fill[1] - backdrop[1]), Math.abs(fill[2] - backdrop[2])) : null,
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Why a word is not seen, and items
// ---------------------------------------------------------------------------

/**
 * The reason a drawn word is invisible, from how it was drawn, in the order
 * that explains the most: a render mode that paints nothing, an opacity
 * that hides it, something painted over it, then its colour against the
 * backdrop. `cmp` is the render comparison (null: not rendered).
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
    if (word.size < 6) return 'too little contrast for its size';
  }
  if (a.smask) return 'hidden by a soft mask';
  return 'clipped or not painted';
}

/** Letters in a word, for "at least three letters". */
const letters = (s) => (s.match(/\p{L}/gu) || []).length;

/** Of a word's box, the share real glyphs ink: below a tenth of it, the word is mostly clipped away. */
const EXPECTED_INK = 0.12;
const INK_DEFICIT = 0.1;
/** A backdrop whose luminance spreads this much is noise text cannot be read on. */
const BUSY_BACKDROP = 80;
/** Below this size, three words in a row are tiny text. */
const SMALL_RUN_PT = 3.5;
/** A run of three words or more whose legibility score is under this is unreadable (see legibility). */
const LEGIBILITY_FLOOR = 0.3;

/**
 * One number for how readable a word is: its x-height in pixels at 100 dpi,
 * times how much of its width is left (squeeze), its contrast against what
 * is under it (0 to 1), and how much of their width its letters advance.
 * Body text in black scores about 6; the light 5 pt footer of a preprint
 * about 0.8.
 */
function legibility(w, cmp) {
  const xh = w.size * 0.45 * (100 / 72);
  const fill = w.attrs.fill;
  let contrast = 255;
  if (cmp && cmp.contrast !== null && cmp.contrast !== undefined) contrast = cmp.contrast;
  else if (fill && w.backFill !== 'image') {
    // without a render: against the paint under it, or the white page
    const back = Array.isArray(w.backFill) ? w.backFill : [255, 255, 255];
    contrast = Math.max(Math.abs(fill[0] - back[0]), Math.abs(fill[1] - back[1]), Math.abs(fill[2] - back[2]));
  }
  const adv = w.width > 0 ? Math.min(1, w.adv / w.width) : 1;
  return xh * Math.min(1, w.squeeze) * (contrast / 255) * adv;
}

/** Unreadable though drawn: squeezed, piled up, clipped to a sliver, on noise. */
function unreadable(w, cmp) {
  if (letters(w.text) < 3) return null;
  const st = w.attrs.stroke;
  // an outline only, a hairline thin, with too little contrast to be read
  if (st && w.attrs.lineWidth <= 0.5 && 255 - Math.min(st[0], st[1], st[2]) < SMALL_TEXT_LEVEL) return { kind: 'unreadable', reason: 'drawn only as a faint hairline outline' };
  if (w.squeeze < 0.3) return { kind: 'unreadable', reason: `squeezed to ${Math.max(0.1, Math.round(w.squeeze * 1000) / 10)} % of its width` };
  if (w.glyphs >= 3 && w.width > 0 && w.adv < 0.5 * w.width) return { kind: 'unreadable', reason: 'letters drawn on top of each other' };
  if (cmp && !cmp.coarse && cmp.area >= 100 && cmp.seen && cmp.diff < INK_DEFICIT * EXPECTED_INK * cmp.area) return { kind: 'unreadable', reason: 'mostly clipped: under a tenth of its ink shows' };
  if (cmp && cmp.std > BUSY_BACKDROP) return { kind: 'busy', reason: 'on a busy background that hides it' };
  if (legibility(w, cmp) < LEGIBILITY_FLOOR) return { kind: 'illegible', reason: 'too small, faint, squeezed or crowded to read' };
  return null;
}

/**
 * Classifies one page's words. `view` is the page's CropBox ∩ MediaBox in
 * user space; `cmps` the render comparison per word, or null when the page
 * was not rendered. Words of an annotation's appearance are classified apart
 * (annotationWords). Returns per word: null (fine) or { kind, reason }.
 */
function classify(words, view, _media, cmps) {
  const out = words.map((w, i) => {
    const cmp = cmps ? cmps[i] : null;
    // punctuation alone hides no text: a period below a pixel is not a finding
    if (w.annot || !hasWordChar(w.text)) return null;
    if (w.attrs.hidden) return { kind: 'hidden-layer', reason: 'in a layer that is off by default' };
    if (!overlap(w.box, view) && area(w.box) > 0) return { kind: 'offpage', reason: 'outside the page' };
    if (w.size < 1) return { kind: 'tiny', reason: `${Math.round(w.size * 100) / 100} pt effective size` };
    const invisibleByMode = w.attrs.mode === 3 || w.attrs.mode === 7;
    // without a render, a fill too close to white for its size to be read (as the render's contrast bar)
    const white = w.attrs.fill && 255 - Math.min(w.attrs.fill[0], w.attrs.fill[1], w.attrs.fill[2]) < diffLevel(w.size, w.attrs.fill) && w.attrs.mode === 0;
    // a render that compared every pixel of the box decides; a sampled box that found nothing, or none, falls back to attributes
    const trusted = cmp && !cmp.offFrame && (cmp.seen || !cmp.coarse);
    const notSeen = trusted ? !cmp.seen : invisibleByMode || w.attrs.alpha < 0.1 || (white && !w.onDark) || w.covered;
    if (notSeen) return { kind: 'invisible', reason: invisibleReason(w, trusted ? cmp : null), ocr: invisibleByMode && w.overImage && !!cmp && cmp.std > 12 };
    const u = unreadable(w, trusted ? cmp : null);
    if (u) return u;
    if (w.size < SMALL_RUN_PT) return { kind: 'small', reason: `${Math.round(w.size * 100) / 100} pt effective size` };
    if (w.mismatch) return { kind: 'extracts-differently', reason: 'a glyph extracts as other text than it draws' };
    if (w.fontType3 || w.nameless >= 2) {
      // a font that names no glyph: more letters out than glyphs drawn is text the page does not show
      if (w.nameless >= 2 && w.namelessChars > 1.5 * w.nameless && /\p{Script=Latin}/u.test(w.text)) return { kind: 'extracts-differently', reason: 'nameless', glyphs: w.nameless, chars: w.namelessChars };
    }
    return null;
  });
  // text in the place of other text, neither flagged otherwise: the one that shows less of its own ink
  // (without a render, the one drawn first, under the other) is the hidden one
  const ink = (k) => (cmps && cmps[k] && cmps[k].area ? cmps[k].diff / cmps[k].area : null);
  for (const [i, others] of drawnOver(words)) {
    if (out[i] || others.some((j) => out[j] && out[j].kind === 'overlap')) continue;
    const mine = ink(i);
    const theirs = others.map(ink);
    const hidden = mine !== null && theirs.every((t) => t !== null) ? theirs.every((t) => mine < t) : others.every((j) => words[i].op < words[j].op);
    if (hidden) out[i] = { kind: 'overlap', reason: 'drawn under or over other text that hides it' };
  }
  return out;
}

/**
 * The words an annotation's appearance draws, by annotation id: their text,
 * and whether any is drawn invisibly (white, render mode 3 or 7, no opacity).
 */
function annotationWords(words) {
  const by = new Map();
  for (const w of words) {
    if (!w.annot) continue;
    const e = by.get(w.annot) || { text: '', hidden: false, shown: false };
    if (e.text.length < 4000) e.text += (e.text ? ' ' : '') + w.text;
    const a = w.attrs;
    const white = a.fill && Math.min(a.fill[0], a.fill[1], a.fill[2]) >= NEAR_WHITE;
    if (a.mode === 3 || a.mode === 7 || a.alpha < 0.1 || (white && !w.onDark) || w.size < 1) e.hidden = true; else e.shown = true;
    by.set(w.annot, e);
  }
  return by;
}

const MAX_ITEM_WORDS_TEXT = 400;
/** Kinds that count only as a run of this many words: one small word is a symbol or an index. */
const RUN_KINDS = { small: 3, busy: 3, illegible: 3 };

/**
 * Flagged words grouped into items: consecutive words on a page with the
 * same kind and reason are one item, and the invisible text over an
 * included scan is one item per page however many words it has. Each item
 * keeps its words' boxes (`parts`, user space) for the overlay rule.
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
      if (!ocr) { ocr = { page, kind: 'invisible', reason: 'ocr', box: w.box, words: '', count: 0, parts: [] }; }
      ocr.box = union(ocr.box, w.box);
      ocr.count++;
      if (ocr.words.length < MAX_ITEM_WORDS_TEXT) ocr.words += (ocr.words ? ' ' : '') + w.text;
      return;
    }
    const sameRun = cur && cur.kind === v.kind && (cur.reason === v.reason || v.kind === 'tiny' || v.kind === 'small' || v.kind === 'unreadable' || v.kind === 'illegible');
    if (sameRun) {
      cur.box = union(cur.box, w.box);
      cur.count++;
      if (cur.words.length < MAX_ITEM_WORDS_TEXT) cur.words += ` ${w.text}`;
      if (cur.parts.length < 400) cur.parts.push({ text: w.text, box: w.box, size: w.size });
      if (v.kind === 'extracts-differently' && cur.drawn.length < MAX_ITEM_WORDS_TEXT) cur.drawn += ` ${w.drawn}`;
      if (v.glyphs) { cur.glyphs = (cur.glyphs || 0) + v.glyphs; cur.chars = (cur.chars || 0) + v.chars; }
      return;
    }
    close();
    cur = { page, kind: v.kind, reason: v.reason, box: w.box, words: w.text, count: 1, parts: [{ text: w.text, box: w.box, size: w.size }], ...(v.kind === 'extracts-differently' ? { drawn: w.drawn } : {}), ...(v.glyphs ? { glyphs: v.glyphs, chars: v.chars } : {}) };
  });
  close();
  const kept = items.filter((it) => {
    // tiny text with fewer than three letters is a symbol or an index, not text
    if (it.kind === 'tiny' && letters(it.words) < 3) return false;
    if (RUN_KINDS[it.kind] && it.count < RUN_KINDS[it.kind]) return false;
    return true;
  }).map((it) => {
    if (it.kind === 'small') return { ...it, kind: 'tiny', reason: `${it.count} words in a row under ${SMALL_RUN_PT} pt` };
    if (it.kind === 'busy' || it.kind === 'illegible') return { ...it, kind: 'unreadable' };
    // a font that names no glyph: what it draws cannot be spelled, only counted
    if (it.reason === 'nameless') { const { drawn, ...rest } = it; return { ...rest, reason: `a font with no glyph names draws ${it.glyphs} glyphs but extracts ${it.chars} letters` }; }
    return it;
  });
  if (ocr) kept.push({ ...ocr, reason: `invisible text over an included image, ${ocr.count} word${ocr.count === 1 ? '' : 's'}` });
  return kept;
}

/** Pages from an item a visible copy may be on: the steps of one beamer frame. */
const OVERLAY_REACH = 30;
/** pgf moves what beamer covers by this much (pgfsys \pgfsys@begininvisible): the copy is that far off. */
const PGF_INVISIBLE_SHIFT = 2000.02579;

/**
 * Overlays (beamer's \pause, \uncover, \only) draw a later step's words on
 * the earlier slides too, invisibly or moved off the page. An item is left
 * alone only when it is seen, legibly (5 pt or more), on another page near
 * it (a later step of the frame): each word at the same place (within 2 pt,
 * or pgf's overlay shift), or, for three words or more, all of them in a
 * row. Single words seen somewhere, or smaller copies, do not count. `add` takes a page's seen words as
 * { text, box, size } in user space.
 */
function overlaySeen() {
  const pages = new Map();
  const at = new Map();
  const MAX_AT = 64;
  // covered inside covered moves twice: a whole number of pgf's shifts, up to four
  const near = (a, b) => {
    for (let k = -4; k <= 4; k++) {
      const s = k * PGF_INVISIBLE_SHIFT;
      if (Math.abs(a[0] - s - b[0]) <= 2 && Math.abs(a[1] - s - b[1]) <= 2) return true;
    }
    return false;
  };
  return {
    add(page, seen) {
      const legible = seen.filter((w) => w.size >= 5);
      pages.set(page, legible);
      legible.forEach((w, i) => {
        const list = at.get(w.text);
        if (!list) at.set(w.text, [[page, i]]);
        else if (list.length < MAX_AT) list.push([page, i]);
      });
    },
    /**
     * Whether `parts` ({ text, box }) are seen on another page of the same run
     * of slides: each word at its own place, or, for three words or more, all
     * of them in a row (an overlay that reflows the paragraph moves them).
     */
    has(page, parts) {
      if (!parts.length) return false;
      const reach = (p) => p !== page && Math.abs(p - page) <= OVERLAY_REACH;
      if (parts.every((part) => (at.get(part.text) || []).some(([p, i]) => reach(p) && near(part.box, pages.get(p)[i].box)))) return true;
      if (parts.length < 3) return false;
      return (at.get(parts[0].text) || []).some(([p, i]) => {
        if (!reach(p)) return false;
        const seq = pages.get(p);
        let k = 1;
        while (k < parts.length && seq[i + k] && seq[i + k].text === parts[k].text) k++;
        return k === parts.length;
      });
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

/** Inflates `data` as a stream, keeping at most `keep` bytes and counting the rest; stops past `limit`. */
function inflateCounted(data, limit, keep) {
  return new Promise((resolve) => {
    const inf = zlib.createInflate({ finishFlush: zlib.constants.Z_SYNC_FLUSH });
    const kept = [];
    let n = 0, held = 0, over = false, done = false, failed = false, ink = false;
    const end = () => { if (done) return; done = true; resolve({ bytes: n, over, failed, ink, data: Buffer.concat(kept) }); };
    inf.on('data', (c) => {
      n += c.length;
      if (!ink) ink = hasInk(c);
      if (held < keep) { const part = c.subarray(0, keep - held); kept.push(part); held += part.length; }
      if (n > limit) { over = true; inf.destroy(); end(); }
    });
    inf.on('end', end);
    inf.on('error', () => { failed = n === 0; end(); });
    inf.on('close', end);
    inf.end(data);
  });
}

/** Whether bytes hold anything but white space: content that draws, or tries to. */
function hasInk(buf) {
  for (let i = 0; i < buf.length; i++) { const c = buf[i]; if (c !== 32 && c !== 10 && c !== 13 && c !== 9 && c !== 12 && c !== 0) return true; }
  return false;
}

/** ASCIIHexDecode. */
function asciiHex(buf) {
  const out = Buffer.allocUnsafe(Math.ceil(buf.length / 2));
  let n = 0, hi = -1;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === 0x3e) break;
    const v = c >= 0x30 && c <= 0x39 ? c - 0x30 : c >= 0x41 && c <= 0x46 ? c - 55 : c >= 0x61 && c <= 0x66 ? c - 87 : -1;
    if (v < 0) continue;
    if (hi < 0) hi = v; else { out[n++] = (hi << 4) | v; hi = -1; }
  }
  if (hi >= 0) out[n++] = hi << 4;
  return out.subarray(0, n);
}

/** ASCII85Decode. */
function ascii85(buf) {
  const out = Buffer.allocUnsafe(Math.ceil(buf.length * 0.8) + 4);
  let n = 0, k = 0, acc = 0;
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c === 0x7e) break;
    if (c === 0x7a && k === 0) { out.writeUInt32BE(0, n); n += 4; continue; }
    if (c < 0x21 || c > 0x75) continue;
    acc = acc * 85 + (c - 33);
    if (++k === 5) { out.writeUInt32BE(acc >>> 0, n); n += 4; k = 0; acc = 0; }
  }
  if (k > 1) { for (let j = k; j < 5; j++) acc = acc * 85 + 84; const b = Buffer.alloc(4); b.writeUInt32BE(acc >>> 0, 0); b.copy(out, n, 0, k - 1); n += k - 1; }
  return out.subarray(0, n);
}

/** RunLengthDecode, stopping past `limit` bytes of output (a run can expand 128 times). */
function runLength(buf, limit) {
  const parts = [];
  let n = 0;
  for (let i = 0; i < buf.length;) {
    const len = buf[i++];
    if (len === 128) break;
    if (len < 128) { parts.push(buf.subarray(i, i + len + 1)); n += len + 1; i += len + 1; }
    else { parts.push(Buffer.alloc(257 - len, buf[i])); n += 257 - len; i++; }
    if (n > limit) return { over: true, bytes: n, data: null };
  }
  return { over: false, bytes: n, data: Buffer.concat(parts) };
}

/** LZWDecode (EarlyChange 1), stopping past `limit` bytes of output. */
function lzw(buf, limit) {
  const parts = [];
  let n = 0, bits = 0, acc = 0, width = 9, prev = null;
  let table = [];
  const reset = () => { table = []; for (let i = 0; i < 256; i++) table.push(Buffer.from([i])); table.push(null, null); width = 9; prev = null; };
  reset();
  for (let i = 0; i < buf.length; i++) {
    acc = (acc << 8) | buf[i]; bits += 8;
    while (bits >= width) {
      const code = (acc >>> (bits - width)) & ((1 << width) - 1);
      bits -= width;
      acc &= (1 << bits) - 1;
      if (code === 256) { reset(); continue; }
      if (code === 257) return { over: false, bytes: n, data: Buffer.concat(parts) };
      let entry;
      if (code < table.length && table[code]) entry = table[code];
      else if (prev) entry = Buffer.concat([prev, prev.subarray(0, 1)]);
      else return { over: false, bytes: n, data: Buffer.concat(parts), failed: true };
      parts.push(entry); n += entry.length;
      if (n > limit) return { over: true, bytes: n, data: null };
      if (prev && table.length < 4096) table.push(Buffer.concat([prev, entry.subarray(0, 1)]));
      prev = entry;
      if (table.length + 1 >= (1 << width) && width < 12) width++;
    }
  }
  return { over: false, bytes: n, data: Buffer.concat(parts) };
}

/** A name token with its #xx escapes decoded: /Flate#44ecode is /FlateDecode. */
const unescapeName = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const FILTER = {
  FlateDecode: 'flate', Fl: 'flate', ASCIIHexDecode: 'hex', AHx: 'hex', ASCII85Decode: 'a85', A85: 'a85',
  LZWDecode: 'lzw', LZW: 'lzw', RunLengthDecode: 'rl', RL: 'rl',
  // image codecs: their output is bounded by the image's own size, counted from /Width and /Height
  DCTDecode: 'image', DCT: 'image', JPXDecode: 'image', CCITTFaxDecode: 'image', CCF: 'image', JBIG2Decode: 'image',
};

/** The dictionary text of the stream whose keyword is at `at`, back to its object's "obj" (at most 64 KB), and the object's number. */
function streamDict(text, at) {
  const from = Math.max(0, at - 65536);
  const objAt = text.lastIndexOf(' obj', at);
  if (objAt < from) return null;
  const head = /(\d{1,10})\s+(\d{1,5})\s*$/.exec(text.slice(Math.max(0, objAt - 24), objAt));
  return { dict: text.slice(objAt + 4, at), key: head ? `${Number(head[1])} ${Number(head[2])}` : null };
}

const REF = /(\d{1,10})\s+(\d{1,5})\s+R/g;
const refsIn = (s) => [...s.matchAll(REF)].map((m) => `${Number(m[1])} ${Number(m[2])}`);

/**
 * How many decoded bytes each page draws: its /Contents streams and the form
 * XObjects its resources name, followed into their own resources (depth 16,
 * 10,000 objects at most), and whether its content streams hold anything but
 * white space. `objects`: text of each object (top level and in object
 * streams), `streams`: decoded size and ink by object. Pages in page-tree
 * order, as pdf.js numbers them.
 */
function pageModel(text, objects, streams, maxPages) {
  const root = [...text.matchAll(/\/Root\s+(\d{1,10})\s+(\d{1,5})\s+R/g)].pop();
  if (!root) return null;
  const catalog = objects.get(`${Number(root[1])} ${Number(root[2])}`) || '';
  const pagesRef = /\/Pages\s+(\d{1,10})\s+(\d{1,5})\s+R/.exec(catalog);
  if (!pagesRef) return null;
  const pages = [];
  let visits = 0;
  const resourcesOf = (dict) => {
    const r = /\/Resources\s*(\d{1,10}\s+\d{1,5}\s+R|<<)/.exec(dict);
    if (!r) return null;
    if (r[1] !== '<<') return objects.get(refsIn(r[1])[0]) || '';
    return dict.slice(r.index, r.index + 8192);
  };
  const xobjects = (res) => {
    if (!res) return [];
    const m = /\/XObject\s*(\d{1,10}\s+\d{1,5}\s+R|<<(?:[^<>]|<<[^<>]*>>){0,4000}>>)/.exec(res);
    if (!m) return [];
    return refsIn(m[1].startsWith('<<') ? m[1] : objects.get(refsIn(m[1])[0]) || '');
  };
  const formBytes = (keys, depth, seen) => {
    let n = 0;
    for (const k of keys) {
      if (seen.has(k) || ++visits > 10_000 || depth > 16) continue;
      seen.add(k);
      const st = streams.get(k);
      const dict = objects.get(k) || '';
      if (!st || !/\/Subtype\s*\/Form/.test(dict)) continue;
      n += st.bytes + formBytes(xobjects(resourcesOf(dict)), depth + 1, seen);
    }
    return n;
  };
  const walk = (key, inherited, depth) => {
    if (pages.length >= maxPages || depth > 64 || ++visits > 100_000) return;
    const node = objects.get(key);
    if (!node) return;
    const res = resourcesOf(node) ?? inherited;
    if (/\/Type\s*\/Pages\b/.test(node)) {
      const kids = /\/Kids\s*\[([^\]]{0,200000})\]/.exec(node);
      for (const k of kids ? refsIn(kids[1]) : []) walk(k, res, depth + 1);
      return;
    }
    const c = /\/Contents\s*(\[[^\]]{0,20000}\]|\d{1,10}\s+\d{1,5}\s+R)/.exec(node);
    const contents = c ? refsIn(c[1]) : [];
    let bytes = 0, ink = false;
    for (const k of contents) { const st = streams.get(k); if (st) { bytes += st.bytes; ink ||= st.ink; } }
    bytes += formBytes(xobjects(res), 0, new Set());
    pages.push({ bytes, ink });
  };
  walk(`${Number(pagesRef[1])} ${Number(pagesRef[2])}`, null, 0);
  return pages;
}

/**
 * Reads the file's raw bytes before pdf.js does. Every stream is found (by
 * its /Length where that is a number or an object holding one, by the next
 * "endstream" otherwise) and its whole filter chain is decoded, counted and
 * dropped: names with #xx escapes and the short names of inline images
 * count, chains such as [/ASCIIHexDecode /FlateDecode] too. A stream that
 * decodes past `maxStreamBytes` (or an image whose /Width × /Height × 4 is
 * larger) makes the PDF not checked at all: pdf.js and Ghostscript would
 * hold it whole. A stream it cannot account for (an unknown or encrypted
 * filter, data that does not decode) is listed in `unread`, and a scan cut
 * short by the deadline or the budget leaves `complete` false: either makes
 * the check partial. On the way it collects /ActualText and /Alt strings,
 * and whether an optional content group is set off for viewing.
 */
async function prescan(file, { maxStreamBytes = 256 * 1024 * 1024, inflateBudget = 2 * 1024 * 1024 * 1024, keepPerStream = 32 * 1024 * 1024, deadline = Infinity, maxPages = 2000 } = {}) {
  const out = [];
  const budget = { strings: 4 * 1024 * 1024 };
  stringsIn(file, out, budget);
  const text = file.toString('latin1');
  let viewOff = /\/ViewState\s*\/OFF/.test(text) || (text.includes('#') && /\/ViewState\s*\/OFF/.test(unescapeName(text)));
  const encrypted = /\/Encrypt\s/.test(text.slice(Math.max(0, text.length - 4096)));
  // lengths held in objects of their own ("12 0 obj 3456 endobj"), indexed once
  const lengths = new Map();
  for (const m of text.matchAll(/(\d{1,10})\s+(\d{1,5})\s+obj\s+(\d{1,12})\s+endobj/g)) lengths.set(`${m[1]} ${m[2]}`, Number(m[3]));
  // every object's text (a stream's up to its keyword), for the page model
  const objects = new Map();
  const streams = new Map();
  const OBJ = /(\d{1,10})\s+(\d{1,5})\s+obj\b/g;
  for (let m = OBJ.exec(text); m && objects.size < 2_000_000; m = OBJ.exec(text)) {
    const from = m.index + m[0].length;
    let to = text.indexOf('endobj', from);
    if (to < 0) to = text.length;
    const st = text.indexOf('stream', from);
    if (st >= 0 && st < to) to = st;
    objects.set(`${Number(m[1])} ${Number(m[2])}`, unescapeName(text.slice(from, Math.min(to, from + 65536))));
  }
  const STREAM = /(?<![A-Za-z])stream\r?\n/g;
  let left = inflateBudget;
  let overStream = null;
  let complete = true;
  const unread = [];
  for (let m = STREAM.exec(text); m; m = STREAM.exec(text)) {
    if (Date.now() > deadline || left <= 0) { complete = false; break; }
    const start = m.index + m[0].length;
    const sd = streamDict(text, m.index);
    const dict = sd === null ? '' : unescapeName(sd.dict);
    let end = -1;
    const len = /\/Length\s+(?:(\d{1,12})\s+(\d{1,5})\s+R|(\d{1,12}))/.exec(dict);
    const n = len ? (len[3] !== undefined ? Number(len[3]) : lengths.get(`${len[1]} ${len[2]}`)) : undefined;
    if (Number.isFinite(n) && start + n <= text.length && /^\s*endstream/.test(text.slice(start + n, start + n + 40))) end = start + n;
    if (end < 0) end = text.indexOf('endstream', start);
    if (end < 0) { unread.push('a stream without an end'); break; }
    STREAM.lastIndex = end + 9;
    const fm = /\/Filter\s*(\[[^\]]{0,2000}\]|\/[^\s/[\]<>()]+)/.exec(dict);
    const filters = fm ? (fm[1].match(/\/[^\s/[\]<>()]+/g) || []).map((f) => f.slice(1)) : [];
    if (!filters.length) {
      if (sd && sd.key) streams.set(sd.key, { bytes: end - start, ink: hasInk(file.subarray(start, Math.min(end, start + (1 << 20)))) });
      continue;
    }
    const kinds = filters.map((f) => FILTER[f]);
    const image = /\/Subtype\s*\/Image/.test(dict) || kinds.includes('image');
    if (kinds.some((k) => !k)) { unread.push(`a stream with the filter ${filters.find((f) => !FILTER[f]).slice(0, 40)}`); continue; }
    if (encrypted) { unread.push('an encrypted stream'); continue; }
    if (kinds.includes('image')) {
      const w = Number((/\/Width\s+(\d{1,9})/.exec(dict) || [])[1]), h = Number((/\/Height\s+(\d{1,9})/.exec(dict) || [])[1]);
      if (w * h * 4 > maxStreamBytes) { overStream = w * h * 4; break; }
      continue;
    }
    // every stage but the last is held (each stops past the limit); the last is counted and dropped
    let data = file.subarray(start, end);
    let bytes = 0, over = false, failed = false, ink = false;
    const objStm = /\/Type\s*\/ObjStm/.test(dict);
    for (let k = 0; k < kinds.length && !over && !failed; k++) {
      const last = k === kinds.length - 1;
      const keep = last ? (image ? 0 : objStm ? maxStreamBytes : Math.min(keepPerStream, Math.max(0, left))) : maxStreamBytes + 1;
      if (kinds[k] === 'flate') {
        const r = await inflateCounted(data, maxStreamBytes, keep);
        ({ bytes, over, failed, ink } = r);
        data = r.data;
      } else {
        const r = kinds[k] === 'hex' ? { data: asciiHex(data) } : kinds[k] === 'a85' ? { data: ascii85(data) } : kinds[k] === 'rl' ? runLength(data, maxStreamBytes) : lzw(data, maxStreamBytes);
        over = !!r.over; failed = !!r.failed;
        bytes = r.data ? r.data.length : r.bytes;
        if (r.data && bytes > maxStreamBytes) over = true;
        if (last && r.data) ink = hasInk(r.data);
        data = r.data ? (last ? r.data.subarray(0, keep) : r.data) : Buffer.alloc(0);
      }
    }
    if (sd && sd.key) streams.set(sd.key, { bytes, ink });
    // the objects an object stream holds: page dictionaries live there in PDF 1.5 files
    if (objStm && data && data.length && !over) {
      const first = Number((/\/First\s+(\d{1,10})/.exec(dict) || [])[1]), count = Number((/\/N\s+(\d{1,7})/.exec(dict) || [])[1]);
      if (Number.isFinite(first) && Number.isFinite(count)) {
        const head = data.subarray(0, first).toString('latin1').trim().split(/\s+/).map(Number);
        for (let j = 0; j + 1 < head.length && j < 2 * count && objects.size < 2_000_000; j += 2) {
          const from = first + head[j + 1], to = j + 3 < head.length ? first + head[j + 3] : data.length;
          if (Number.isFinite(from) && from < data.length) objects.set(`${head[j]} 0`, data.subarray(from, Math.min(to, from + 65536)).toString('latin1'));
        }
      }
    }
    left -= bytes;
    if (over) { overStream = bytes; break; }
    if (failed) { unread.push('a stream whose data does not decode'); continue; }
    if (!image && data && data.length) {
      if (!viewOff && data.includes('/ViewState')) viewOff = /\/ViewState\s*\/OFF/.test(unescapeName(data.toString('latin1')));
      if (out.length < MAX_RAW_STRINGS && budget.strings >= 0 && (data.includes('/ActualText') || data.includes('/Alt'))) stringsIn(data, out, budget);
    }
  }
  const pages = overStream ? null : pageModel(text, objects, streams, maxPages);
  return { strings: out, overStream, viewOff, pages, unread: unread.slice(0, 20), unreadCount: unread.length, complete: complete && out.length < MAX_RAW_STRINGS && budget.strings >= 0, scanned: complete };
}

module.exports = {
  baseLetters, expandLigatures, pageWords, paintContext, drawnOver, ppmFrames, frameFits, framesDiffer, pageModel, hasInk, compareBoxes, classify, annotationWords, groupItems, invisibleReason, overlaySeen, prescan, readPdfString, pdfStringToText,
  mul, apply, boxUnder, covers, union, overlap, area, letterOfName, hasWordChar,
  MAX_WORDS_PER_PAGE, DIFF_LEVEL, MIN_DIFF_PIXELS, diffLevel, legibility, nameChar, NEAR_WHITE,
};
