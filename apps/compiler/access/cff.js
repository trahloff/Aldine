/** Changes to CFF programs, the outlines of OpenType fonts. */

/** The entries of a CFF INDEX: { items: [[from, to]], end }. */
function index(b, at) {
  const count = b.readUInt16BE(at);
  if (!count) return { items: [], end: at + 2 };
  const size = b[at + 2];
  const offset = (i) => b.readUIntBE(at + 3 + i * size, size);
  const base = at + 2 + (count + 1) * size;
  return { items: Array.from({ length: count }, (_, i) => [base + offset(i), base + offset(i + 1)]), end: base + offset(count) };
}

function writeIndex(items) {
  const head = Buffer.alloc(3 + (items.length + 1) * 4);
  head.writeUInt16BE(items.length, 0);
  head[2] = 4;
  let at = 1;
  items.forEach((x, i) => { head.writeUInt32BE(at, 3 + i * 4); at += x.length; });
  head.writeUInt32BE(at, 3 + items.length * 4);
  return Buffer.concat([head, ...items]);
}

/** Operators of a Top DICT with an offset; those of two bytes count from 1200. */
const OPERATORS = { 15: 'CHARSET', 17: 'DRAWINGS', 1230: 'ROS', 1236: 'DICTS', 1237: 'SELECT' };

/** Of the first Top DICT, by OPERATORS: { value, at: where a value of five bytes stands, else null }. */
function topOf(cff) {
  const [from, to] = index(cff, index(cff, cff[2]).end).items[0];
  const out = {};
  let last = null;
  for (let p = from; p < to;) {
    const c = cff[p];
    if (c < 22) {
      const operator = c === 12 ? 1200 + cff[p + 1] : c;
      if (OPERATORS[operator]) out[OPERATORS[operator]] = last;
      last = null;
      p += c === 12 ? 2 : 1;
    } else if (c === 29) { last = { value: cff.readInt32BE(p + 1), at: p + 1 }; p += 5; }
    else if (c === 28) { last = { value: cff.readInt16BE(p + 1), at: null }; p += 3; }
    else if (c === 30) { do p++; while ((cff[p] & 15) !== 15 && cff[p] >> 4 !== 15); p++; last = null; }
    else if (c < 247) { last = { value: c - 139, at: null }; p++; }
    else { last = { value: c < 251 ? (c - 247) * 256 + cff[p + 1] + 108 : -(c - 251) * 256 - cff[p + 1] - 108, at: null }; p += 2; }
  }
  return out;
}

/** The font with other drawings: `change(drawing, glyph)`. The offset of them has to have five bytes. */
function withDrawings(cff, change) {
  const { DRAWINGS: { value: from, at } } = topOf(cff);
  if (at === null) return cff;
  const drawings = index(cff, from);
  const out = Buffer.from(cff);
  out.fill(0, from, drawings.end);
  out.writeInt32BE(cff.length, at);
  return Buffer.concat([out, writeIndex(drawings.items.map(([a, b], i) => change(cff.subarray(a, b), i)))]);
}

/** The code by which a PDF shows a glyph: its CID, or its number where the font has none. */
function codeOfGlyph(cff, top, glyph) {
  if (!top.ROS) return glyph;
  let p = top.CHARSET?.value ?? 0;
  if (p < 3) return glyph;
  const format = cff[p++];
  if (format === 0) return cff.readUInt16BE(p + 2 * (glyph - 1));
  for (let first = 1; p + 2 < cff.length;) {
    const count = 1 + (format === 1 ? cff[p + 2] : cff.readUInt16BE(p + 2));
    if (glyph < first + count) return cff.readUInt16BE(p) + glyph - first;
    first += count;
    p += format === 1 ? 3 : 4;
  }
  return null;
}

/**
 * The font with the drawing of its glyph 0 in the place of another glyph:
 * { bytes, code, blank }; null when it cannot be. Fonts of several parts are left alone,
 * as each has subroutines and widths of its own.
 */
function withFirstElsewhere(cff) {
  try {
    const top = topOf(cff);
    if (!top.DRAWINGS || top.DRAWINGS.at === null || (top.ROS && index(cff, top.DICTS.value).items.length !== 1)) return null;
    const { items } = index(cff, top.DRAWINGS.value);
    if (items.length < 2) return null;
    const first = cff.subarray(...items[0]);
    const code = codeOfGlyph(cff, top, 1);
    // endchar, with or without a width before it
    return code && { bytes: withDrawings(cff, (drawing, i) => (i === 1 ? first : drawing)), code, blank: first.length < 5 };
  } catch { return null; }
}

module.exports = { index, topOf, withDrawings, withFirstElsewhere };
