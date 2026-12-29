/**
 * The font of a page's formulas: a font with a MATH table (OpenType, CFF)
 * with only the characters the page has and their larger forms, as WOFF.
 * Glyph numbers stay, so that the tables that speak of them stay right.
 */
const zlib = require('zlib');
const { index, topOf, withDrawings } = require('./cff.js');

/** Tables a browser needs for formulas; without GSUB small letters are scaled ones. */
const KEPT = ['CFF ', 'MATH', 'OS/2', 'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'post'];
const ENDCHAR = 14;

/** The CFF table with glyphs that are not in `kept` drawn as nothing. */
function subset(cff, kept) {
  if (!topOf(cff).DRAWINGS) return cff;
  const nothing = Buffer.from([ENDCHAR]);
  return withDrawings(cff, (drawing, i) => (kept.has(i) ? drawing : nothing));
}

/** The glyph of a code point, by the cmap's table of format 12. */
function glyphsOf(cmap) {
  const tables = Array.from({ length: cmap.readUInt16BE(2) }, (_, i) => cmap.readUInt32BE(8 + i * 8));
  const at = tables.find((t) => cmap.readUInt16BE(t) === 12);
  if (at === undefined) throw new Error('a font without a table of all characters');
  const groups = Array.from({ length: cmap.readUInt32BE(at + 12) }, (_, i) => [0, 4, 8].map((k) => cmap.readUInt32BE(at + 16 + i * 12 + k)));
  return (c) => { const g = groups.find(([a, b]) => c >= a && c <= b); return g ? g[2] + c - g[0] : 0; };
}

/** The larger forms of glyphs, and the parts they are put together from: glyph -> [glyph]. */
function largerForms(math) {
  const out = new Map();
  const u16 = (at) => math.readUInt16BE(at);
  const base = u16(8);
  if (!base) return out;
  const covered = (at) => {
    if (u16(at) === 1) return Array.from({ length: u16(at + 2) }, (_, i) => u16(at + 4 + 2 * i));
    const list = [];
    for (let i = 0; i < u16(at + 2); i++) for (let g = u16(at + 4 + 6 * i); g <= u16(at + 6 + 6 * i); g++) list.push(g);
    return list;
  };
  const read = (coverage, count, from) => {
    if (!coverage) return;
    covered(base + coverage).slice(0, count).forEach((glyph, i) => {
      const at = base + u16(from + 2 * i);
      const list = out.get(glyph) || [];
      const assembly = u16(at);
      for (let k = 0; k < u16(at + 2); k++) list.push(u16(at + 4 + 4 * k));
      if (assembly) for (let k = 0; k < u16(at + assembly + 4); k++) list.push(u16(at + assembly + 6 + 10 * k));
      out.set(glyph, list);
    });
  };
  read(u16(base + 2), u16(base + 6), base + 10);
  read(u16(base + 4), u16(base + 8), base + 10 + 2 * u16(base + 6));
  return out;
}

const ITALIC = { 0x68: 0x210e, 0x2207: 0x1d6fb, 0x3f4: 0x1d6f3, 0x2202: 0x1d715, 0x3f5: 0x1d716, 0x3d1: 0x1d717, 0x3f0: 0x1d718, 0x3d5: 0x1d719, 0x3f1: 0x1d71a, 0x3d6: 0x1d71b, 0x131: 0x1d6a4, 0x237: 0x1d6a5 };
/** What browsers show for a single letter. */
function asItalic(c) {
  if (ITALIC[c]) return ITALIC[c];
  if (c >= 0x41 && c <= 0x5a) return 0x1d434 + c - 0x41;
  if (c >= 0x61 && c <= 0x7a) return 0x1d44e + c - 0x61;
  if (c >= 0x391 && c <= 0x3a9) return 0x1d6e2 + c - 0x391;
  if (c >= 0x3b1 && c <= 0x3c9) return 0x1d6fc + c - 0x3b1;
  return 0;
}

/** `font`: the font's bytes; `characters`: what the page has. Returns the WOFF file. */
function mathFont(font, characters) {
  const tables = new Map();
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + 16 * i;
    const from = font.readUInt32BE(at + 8);
    tables.set(font.latin1Slice(at, at + 4), { sum: font.readUInt32BE(at + 4), data: font.subarray(from, from + font.readUInt32BE(at + 12)) });
  }
  const glyphOf = glyphsOf(tables.get('cmap').data);
  const forms = largerForms(tables.get('MATH').data);
  const kept = new Set([0]);
  for (const character of new Set(characters)) {
    const c = character.codePointAt(0);
    for (const x of [c, asItalic(c)]) for (const g of x ? [glyphOf(x), ...(forms.get(glyphOf(x)) || [])] : []) kept.add(g);
  }
  tables.get('CFF ').data = subset(tables.get('CFF ').data, kept);

  const names = KEPT.filter((n) => tables.has(n));
  const head = Buffer.alloc(44 + 20 * names.length);
  const parts = [head];
  let at = head.length;
  let whole = 12 + 16 * names.length;
  names.forEach((n, i) => {
    const { sum, data } = tables.get(n);
    const small = zlib.deflateSync(data, { level: 9 });
    const body = small.length < data.length ? small : data;
    head.write(n, 44 + 20 * i, 'latin1');
    [at, body.length, data.length, sum].forEach((v, k) => head.writeUInt32BE(v, 48 + 20 * i + 4 * k));
    const padded = Buffer.alloc(Math.ceil(body.length / 4) * 4);
    body.copy(padded);
    parts.push(padded);
    at += padded.length;
    whole += Math.ceil(data.length / 4) * 4;
  });
  head.write('wOFF', 0, 'latin1');
  font.copy(head, 4, 0, 4);
  head.writeUInt32BE(at, 8);
  head.writeUInt16BE(names.length, 12);
  head.writeUInt32BE(whole, 16);
  return Buffer.concat(parts);
}

module.exports = { mathFont };
