/**
 * The letters and simple shapes of a picture that was put in from a PDF file, as
 * they stand on the page. The files come from strangers: all of it has bounds,
 * and a picture that passes one is told as one without words.
 */
const { operators, multiply, TextState, PATH, PAINT } = require('./content.js');
const { Stream, Str } = require('./pdf.js');
const { boxAround, minOf, maxOf } = require('./lists.js');
const { baseName } = require('./fonts.js');
const { signOf, isInOrder } = require('./readsigns.js');

const MOST_DEPTH = 5;
/** Marks of points are forms that are shown again and again. */
const MOST_FORMS = 20000;
/** Bytes of all streams of a picture, one that is shown again counted again, and of all pictures of a paper. */
const MOST_BYTES = 6 * 1024 * 1024;
const MOST_IN_ALL = 40 * 1024 * 1024;
/** Letters of a picture that anybody would hear. */
const MOST_LETTERS = 6000;
const MOST_SHAPES = 40000;
/** Of a path with more parts only its place is kept. */
const MOST_PARTS = 40;

/** Fonts whose letters are little pictures: R draws the points of a plot with them. */
const OF_SIGNS = /dingbat|wingding|webding|^D05\w*L/i;

/** How a colour looks that lets the paper through. */
const onWhite = (rgb, thick) => (rgb && thick < 1 ? rgb.map((v) => v * thick + 1 - thick) : rgb);
const intersect = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const boxOf = (points) => [minOf(points.map((p) => p[0])), minOf(points.map((p) => p[1])), maxOf(points.map((p) => p[0])), maxOf(points.map((p) => p[1]))];
const at = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
const cornersOf = ([a, b, c, d], m) => [[a, b], [c, b], [c, d], [a, d]].map(([x, y]) => at(m, x, y));
const WIDE = [-1e9, -1e9, 1e9, 1e9];

/** The points of an operator of a path. */
const pointsOf = ({ op, args: a }) => (op === 're' ? [[a[0], a[1]], [a[0] + a[2], a[1]], [a[0] + a[2], a[1] + a[3]], [a[0], a[1] + a[3]]] : Array.from({ length: a.length >> 1 }, (_, i) => [a[2 * i], a[2 * i + 1]]));

/** The part of the page a picture is shown in, and the matrix it is shown with: what \includegraphics trims is not seen. */
function windowOf(p) {
  let clip = WIDE;
  let m = [1, 0, 0, 1, 0, 0];
  let path = [];
  let clips = false;
  const kept = [];
  for (const o of p.stream.operators) {
    if (o.op === 'Do' && o.owner === p) return { clip, m };
    if (o.op === 'q') kept.push([clip, m]);
    else if (o.op === 'Q') [clip, m] = kept.pop() || [clip, m];
    else if (o.op === 'cm') m = multiply(o.args, m);
    else if (o.op === 'W' || o.op === 'W*') clips = true;
    else if (PATH.has(o.op)) { if (path.length < 1000) path.push(...pointsOf(o).map(([x, y]) => at(m, x, y))); } else if (PAINT.has(o.op) || o.op === 'n') {
      if (clips && path.length) clip = intersect(clip, boxOf(path));
      path = [];
      clips = false;
    }
  }
  return null;
}

/**
 * What a form shows: { letters, shapes }, or null when it is too large.
 * A letter: { text, x, y, x2, y2, cos, sin, size, isSlanted, n }, `text` null
 * for one without a meaning, `isHidden` where it is cut off or covered; a shape: { box, path, op, colour, width, dashes, n }.
 */
function readForm(pdf, fonts, form, { clip, m }, budget) {
  const letters = [];
  const shapes = [];
  let forms = 0;
  let bytes = 0;
  let n = 0;
  let shows = 0;
  let texts = 0;
  const seen = new Map();
  const partsOf = (stream) => {
    if (!seen.has(stream)) {
      const data = pdf.data(stream);
      if (data.length > MOST_BYTES || (budget.bytes += data.length) > MOST_IN_ALL) return null;
      seen.set(stream, { size: data.length, list: operators(data) });
    }
    const { size, list } = seen.get(stream);
    return (bytes += size) > MOST_BYTES ? null : list;
  };
  /** Whether all of it could be read. */
  const read = (stream, outer, around, ink, depth) => {
    if (depth > MOST_DEPTH || ++forms > MOST_FORMS) return false;
    const list = partsOf(stream);
    if (!list) return false;
    const get = (v) => pdf.get(v);
    const resources = get(stream.dict.get('Resources')) || new Map();
    const [named, objects, looks, spaces] = ['Font', 'XObject', 'ExtGState', 'ColorSpace'].map((key) => get(resources.get(key)) || new Map());
    const state = new TextState((name) => (named.has(name) ? fonts.info(named.get(name)) : null));
    if (ink) Object.assign(state, ink);
    state.page = multiply((get(stream.dict.get('Matrix')) || [1, 0, 0, 1, 0, 0]).map(get), outer);
    const own = get(stream.dict.get('BBox'))?.map(get);
    let clip = own ? intersect(around, boxOf(cornersOf(own, state.page))) : around;
    let [mode, rise, stretch, isClear, thick, thickLine] = [0, 0, 1, false, 1, 1];
    const kept = [];
    let path = [];
    let box = null;
    let count = 0;
    let clips = false;
    const show = (parts) => {
      const { font } = state;
      const shown = shows++;
      if (!font) return parts.every((x) => !(x instanceof Str) || !x.length);
      // a font drawn in the file has its name beside it
      const name = baseName(font.dict) || pdf.get(pdf.get(font.dict.get('FontDescriptor'))?.get('FontName'))?.name || '';
      const isOfSigns = OF_SIGNS.test(name);
      const isSymbol = /^(?:Symbol|StandardSym)/.test(name);
      font.outside ??= { widths: isOfSigns || font.twoBytes ? null : fonts.widthsOutside(font.dict) };
      const { widths } = font.outside;
      const isSlanted = /ital|obli|slant|cmmi|cmbxti|cmti|mathit|\bMI\b/i.test(name);
      for (const x of parts) {
        if (typeof x === 'number') state.move(-x / 1000 * state.size * stretch);
        if (!(x instanceof Str)) continue;
        for (let k = 0; k < x.length; k += font.twoBytes ? 2 : 1) {
          const code = font.twoBytes ? x.at(k) * 256 + (x.at(k + 1) || 0) : x.at(k);
          let isWide = true;
          const a = state.matrix();
          const known = widths ? widths(code) ?? 0.5 : font.width(code);
          if (widths && !widths(code) && !isSymbol) isWide = false;
          const step = known * state.size + state.spacing;
          state.move(step * stretch);
          const b = state.matrix();
          const length = Math.hypot(b[0], b[1]) || 1;
          const [cos, sin] = [a[0] / length, a[1] / length];
          const size = Math.abs(state.size) * Math.hypot(a[2], a[3]);
          const lift = rise * Math.hypot(a[2], a[3]);
          const [px, py] = [a[4] - lift * sin, a[5] + lift * cos];
          const middle = [(px + b[4]) / 2 - 0.3 * size * sin, (py + b[5]) / 2 + 0.3 * size * cos];
          if (mode % 4 === 3 || isClear || !(size > 0)) continue;
          const isHidden = !(middle[0] >= clip[0] && middle[0] <= clip[2] && middle[1] >= clip[1] && middle[1] <= clip[3]);
          if (isOfSigns) { if (!isHidden) shapes.push({ box: boxOf([[px, py], [b[4], b[5]], [px - 0.7 * size * sin, py + 0.7 * size * cos]]), path: null, op: 'f', colour: state.fill, width: 0, dashes: [], n: n++ }); continue; }
          font.isInOrder ??= fonts.hasOwnOrder(font) && isInOrder(name, (c) => fonts.glyphMeaning(font, c));
          font.signs ??= new Map();
          if (!font.signs.has(code)) font.signs.set(code, signOf({ name, code, text: fonts.meaning(font, code), glyph: fonts.glyphMeaning(font, code), isWide: font.twoBytes, hasOwnOrder: font.isInOrder, isDrawn: font.dict.get('Subtype')?.name === 'Type3' }));
          const text = isWide ? font.signs.get(code) : undefined;
          letters.push({ text: text === undefined || /[\p{C}\ufffd]/u.test(text) ? null : text, x: px, y: py, x2: b[4], y2: b[5], cos, sin, size, isSlanted, isHidden, shown, inText: texts, n: n++ });
          if (letters.length > MOST_LETTERS) return false;
        }
      }
      return true;
    };
    for (const o of list) {
      const { op, args } = o;
      if (op === 'sh') { shapes.push({ box: clip, path: null, op, colour: null, width: 0, dashes: [], n: n++ }); continue; }
      if (op === 'Tj' || op === 'TJ' || op === "'" || op === '"') {
        if (op.length === 1) state.apply(o);
        if (!show(op === 'TJ' ? args[0] : [args.at(-1)])) return false;
      } else if (op === 'Do') {
        const x = get(objects.get(args[0]?.name));
        if (!(x instanceof Stream)) continue;
        if (get(x.dict.get('Subtype'))?.name === 'Image') { shapes.push({ box: intersect(boxOf(cornersOf([0, 0, 1, 1], state.page)), clip), path: null, op: 'Do', colour: null, width: 0, dashes: [], thick: x.dict.has('SMask') || x.dict.has('Mask') || get(x.dict.get('ImageMask')) === true ? 0.5 : thick, n: n++ }); continue; }
        if (get(x.dict.get('Subtype'))?.name !== 'Form') continue;
        // Matplotlib draws a letter that its font has no code for as a form named after it, the minus above all: F1-DejaVuSans-minus
        const [, glyph] = /^F\d+-[^/]+-([A-Za-z][A-Za-z\d.]*)$/.exec(args[0].name) || [];
        if (glyph) {
          const size = 1000 * Math.hypot(state.page[2], state.page[3]);
          // its box is that of all letters of the font; the minus is wider than most of them
          const wide = glyph === 'minus' ? 838 : 600;
          const [cos, sin] = [state.page[0], state.page[1]].map((v) => v / (Math.hypot(state.page[0], state.page[1]) || 1));
          const [[px, py], [px2, py2]] = [at(state.page, 0, 0), at(state.page, wide, 0)];
          if (px >= clip[0] && px <= clip[2] && py >= clip[1] && py <= clip[3]) letters.push({ text: fonts.meaningOfGlyph(glyph) || null, x: px, y: py, x2: px2, y2: py2, cos, sin, size, isSlanted: /obli|ital/i.test(args[0].name), shown: shows++, inText: ++texts, n: n++ });
          continue;
        }
        const { fill, stroke, width, dashes, isPlainFill, isPlainStroke } = state;
        if (!read(x, state.page, clip, { fill, stroke, width, dashes, isPlainFill, isPlainStroke }, depth + 1)) return false;
      } else if (PATH.has(op)) {
        const points = pointsOf(o).map(([x, y]) => at(state.page, x, y));
        if (points.length) box = box ? boxAround([box, boxOf(points)]) : boxOf(points);
        if (count++ < MOST_PARTS) path.push({ op, points });
      } else if (PAINT.has(op) || op === 'n') {
        const isStroke = /^[sS]$/.test(op);
        const scale = Math.sqrt(Math.abs(state.page[0] * state.page[3] - state.page[1] * state.page[2])) || 1;
        if (op !== 'n' && box && !isClear) {
          const seen = intersect(box, clip);
          if (seen[0] <= seen[2] && seen[1] <= seen[3]) shapes.push({ box: seen, path: count <= MOST_PARTS ? path : null, op, colour: onWhite(isStroke ? state.stroke : state.fill, isStroke ? thickLine : thick), width: state.width * scale, dashes: isStroke ? state.dashes.map((d) => d * scale) : [], thick: isStroke ? 0 : thick, n: n++ });
          if (shapes.length > MOST_SHAPES) return false;
        }
        if (clips && box) clip = intersect(clip, box);
        [path, box, count, clips] = [[], null, 0, false];
      } else if (op === 'W' || op === 'W*') clips = true;
      else if (op === 'BT') { texts++; state.apply(o); }
      else if (op === 'Tr') [mode] = args;
      else if (op === 'Ts') [rise] = args;
      else if (op === 'Tz') stretch = args[0] / 100;
      else if (op === 'gs') {
        const look = get(looks.get(args[0]?.name));
        const [area, line] = ['ca', 'CA'].map((key) => get(look?.get(key)));
        if (area !== undefined || line !== undefined) isClear = (area ?? 1) === 0 && (line ?? 1) === 0;
        if (area !== undefined) thick = area;
        if (line !== undefined) thickLine = line;
      } else {
        if (op === 'q') kept.push([clip, mode, rise, stretch, isClear, thick, thickLine]);
        else if (op === 'Q' && kept.length) [clip, mode, rise, stretch, isClear, thick, thickLine] = kept.pop();
        state.apply(o);
        // R gives its colours in a space with a profile, whose numbers are red, green and blue
        if ((op === 'cs' || op === 'CS') && isLikeDevice(get, get(spaces.get(args[0]?.name)))) Object.assign(state, op === 'cs' ? { isPlainFill: true, fill: [0, 0, 0] } : { isPlainStroke: true, stroke: [0, 0, 0] });
      }
    }
    return true;
  };
  if (!read(form, m, clip, null, 0)) return null;
  cover(letters, shapes);
  return { letters, shapes };
}

/** Whether the numbers of a colour space are those of the device but for a profile. */
function isLikeDevice(get, space) {
  if (!Array.isArray(space)) return false;
  const kind = get(space[0])?.name;
  return kind === 'CalRGB' || kind === 'CalGray' || (kind === 'ICCBased' && [1, 3, 4].includes(get(get(space[1])?.dict?.get('N'))));
}

/** Marks the letters that something drawn later lies on: nobody sees them, or not well. */
function cover(letters, shapes) {
  if (!letters.length) return;
  const size = minOf(letters.map((x) => x.size));
  const covers = shapes.filter((s) => s.thick > 0.4 && s.n > letters[0].n && s.box[2] - s.box[0] > 0.6 * size && s.box[3] - s.box[1] > 0.6 * size && (!s.path || s.path.length < 12));
  // bars and points by the thousand cover no words that anybody could tell
  for (const { box: [a, b, c, d], thick, n, op, path } of covers.slice(-2000)) {
    // of what has no straight sides nobody knows whether it reaches over a letter in its corner
    const isWhole = op === 'Do' || !path || path.every((x) => /^(?:re|m|l|h)$/.test(x.op)) && path.flatMap((x) => x.points).every(([x, y]) => (Math.abs(x - a) < 1 || Math.abs(x - c) < 1) && (Math.abs(y - b) < 1 || Math.abs(y - d) < 1));
    for (const x of letters) {
      if (x.n > n) break;
      const [px, py] = [(x.x + x.x2) / 2 - 0.3 * x.size * x.sin, (x.y + x.y2) / 2 + 0.3 * x.size * x.cos];
      if (px > a && px < c && py > b && py < d) { if (thick > 0.95 && isWhole) x.isHidden = x.isCovered = true; else x.text = null; }
    }
  }
}

module.exports = { readForm, windowOf, boxOf, MOST_IN_ALL };
