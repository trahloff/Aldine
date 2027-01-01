/**
 * What PDF/UA asks of fonts and of the figures in a page, and authors' files
 * do not have: every font in the file, a meaning for every code shown, and no
 * marks from another document.
 */
const { Name, Str, Stream, serialise } = require('./pdf.js');
const { operators } = require('./content.js');
const { writeToUnicode, pieceOf } = require('./fonts.js');
const { withFirstAgain, firstOfCollection } = require('./truetype.js');
const { TooDeep, MOST_FORMS } = require('./depth.js');

const SHOW = new Set(['Tj', 'TJ', "'", '"']);
const MARKS = new Set(['MP', 'DP']);

/** `bytes` without marked content; optional content (layers) stays. */
function withoutMarks(bytes) {
  const out = [];
  const open = [];
  for (const o of operators(bytes)) {
    if (o.op === 'BDC' || o.op === 'BMC') {
      const layer = o.args[0]?.name === 'OC';
      open.push(layer);
      if (!layer) continue;
    } else if (o.op === 'EMC') { if (!open.pop()) continue; } else if (MARKS.has(o.op)) continue;
    out.push(bytes.subarray(o.from, o.to), Buffer.from('\n'));
  }
  return Buffer.concat(out);
}

/** `bytes` with glyph 0 of some fonts shown by another code: `codeOf(font name)` gives it, or undefined. */
function withOtherCode(bytes, codeOf) {
  const out = [];
  let code;
  for (const o of operators(bytes)) {
    if (o.op === 'Tf') code = codeOf(o.args[0]?.name);
    const last = o.args[o.args.length - 1];
    let changed = false;
    if (code !== undefined && SHOW.has(o.op)) {
      for (const s of Array.isArray(last) ? last : [last]) {
        if (!(s instanceof Str)) continue;
        const own = Buffer.from(s.bytes);
        for (let i = 0; i + 1 < own.length; i += 2) if (!own[i] && !own[i + 1]) { own.writeUInt16BE(code, i); changed = true; }
        s.bytes = own;
      }
    }
    out.push(changed ? Buffer.concat([...o.args.flatMap((a) => [serialise(a), Buffer.from(' ')]), Buffer.from(o.op)]) : bytes.subarray(o.from, o.to), Buffer.from('\n'));
  }
  return Buffer.concat(out);
}

/** The $ of a bitmap font is called a36: without a meaning every reader takes it for the character of its code. */
const byNumber = (info, code) => (code > 32 && code < 127 && info.dict?.get('Subtype')?.name === 'Type3' && info.names?.[code] === `a${code}` ? String.fromCharCode(code) : '');

/**
 * Repairs the fonts and forms the pages use. `guess(font, code)`: the meaning
 * of a code its own font does not tell, or ''. Returns the fonts that were
 * missing, Map font -> { name, standIn }, and those that show glyph 0, which
 * stands for a character the font does not have.
 */
function clean(pdf, fonts, pages, guess) {
  const missing = new Map();
  const empty = new Set();
  const seen = new Set();

  /** Fonts are repaired when all pages are read: any of them may show another code. */
  const met = [];
  const meet = (ref, depth) => {
    const f = pdf.get(ref);
    if (!(f instanceof Map) || seen.has(f)) return;
    seen.add(f);
    if (f.get('Subtype')?.name === 'Type3') resources(f.get('Resources'), undefined, depth + 1);
    met.push({ f, info: fonts.info(ref) });
  };

  /** Forms that show glyph 0 of a font -> their fonts by name. */
  const showing = new Map();
  /** The glyph a CID font shows for its code 0. */
  const firstGlyph = (d) => { const map = pdf.get(d?.get('CIDToGIDMap')); return map instanceof Stream && pdf.data(map).length > 1 ? pdf.data(map).readUInt16BE(0) : 0; };
  /**
   * PDF/UA allows no text with code 0, which means that the font does not have
   * the character. Some programs that draw figures give it to a real one, which
   * gets another code. Where it is the font's empty box, the font gets that a
   * second time, as a sign of its own: a figure is read by its description, and
   * the author is told. Text of the page stays as it is.
   */
  const otherCode = (f, info) => {
    const [d] = (pdf.get(f.get('DescendantFonts')) || []).map((x) => pdf.get(x));
    const map = pdf.get(d?.get('CIDToGIDMap'));
    const descriptor = pdf.get(d?.get('FontDescriptor'));
    const program = pdf.get(descriptor?.get('FontFile2'));
    let glyph = firstGlyph(d);
    let text = info.meaning.get(0);
    if (pdf.get(f.get('Encoding'))?.name !== 'Identity-H') return;
    if (!glyph) {
      const own = program instanceof Stream && withFirstAgain(pdf.data(program));
      if (!own) return;
      glyph = own.glyph;
      text = own.blank ? ' ' : '□';
      descriptor.set('FontFile2', pdf.addStream({ Length1: own.bytes.length }, own.bytes));
    }
    let code = glyph;
    if (map instanceof Stream) {
      const glyphs = pdf.data(map);
      // codes beyond the map show glyph 0
      code = glyphs.length >> 1;
      if (code > 0xffff) { code = 1; while (code < 0xffff && (info.used.has(code) || glyphs.readUInt16BE(2 * code))) code++; }
      const own = Buffer.alloc(Math.max(glyphs.length, 2 * code + 2));
      glyphs.copy(own);
      own.writeUInt16BE(glyph, 2 * code);
      d.set('CIDToGIDMap', pdf.addStream({}, own));
    }
    d.set('W', [...(pdf.get(d.get('W')) || []), code, [info.width(0) * 1000]]);
    if (text) (info.told ??= new Map()).set(code, text);
    info.used.add(code);
    info.used.delete(0);
    info.other = code;
  };

  const checked = new Set();
  const alone = (font) => {
    const file = pdf.get(pdf.get(font?.get('FontDescriptor'))?.get('FontFile2'));
    if (!(file instanceof Stream) || checked.has(file)) return;
    checked.add(file);
    const own = firstOfCollection(pdf.data(file));
    if (own) { file.dict.set('Length1', own.length); pdf.setData(file, own); }
  };

  const repair = ({ f, info }) => {
    alone(f);
    alone(pdf.get(pdf.get(f.get('DescendantFonts'))?.[0]));
    if (info.twoBytes && info.used.has(0)) {
      if (!firstGlyph(pdf.get(pdf.get(f.get('DescendantFonts'))?.[0])) && (info.onPage || info.isBoxSeen)) empty.add(f);
      if (!info.onPage) otherCode(f, info);
    }
    if (fonts.missing(f)) missing.set(f, fonts.standIn(f));
    else if (!info.twoBytes) fonts.agreeWidths(f, info.used);
    for (const d of [f, ...(pdf.get(f.get('DescendantFonts')) || []).map((x) => pdf.get(x))]) {
      // PDF/UA wants the default written down
      if (d?.get('Subtype')?.name === 'CIDFontType2' && !d.has('CIDToGIDMap')) d.set('CIDToGIDMap', new Name('Identity'));
      const descriptor = pdf.get(d?.get('FontDescriptor'));
      // optional lists of what is in the font, often wrong
      if (descriptor) { descriptor.delete('CharSet'); descriptor.delete('CIDSet'); }
    }
    const silent = [...info.used].filter((c) => { if (info.wrong?.has(c)) return true; const u = info.meaning.get(c); return !u || /^[\0\ufeff\ufffd\ufffe]/.test(u) || pieceOf(u); });
    if (!silent.length && !info.meaning.isIrregular && !info.isSpelled) return;
    const { isIrregular } = info.meaning;
    // such a range may be all codes there are
    const meaning = new Map(isIrregular ? [...info.meaning].filter(([c]) => info.used.has(c)) : info.meaning);
    // PDF/UA wants every code to have a meaning; U+FFFD says that it is not known
    for (const code of silent) meaning.set(code, info.wrong?.get(code) || fonts.meaning(info, code) || info.told?.get(code) || guess(f, code) || byNumber(info, code) || '\ufffd');
    f.set('ToUnicode', pdf.addStream({}, writeToUnicode(meaning, info.twoBytes ? 2 : 1)));
  };

  /** Gives a form without resources those it names. With all of the form around it, itself among them, Ghostscript leaves out one of many. */
  const inherit = (x, bytes, inherited) => {
    const names = new Set((bytes.toString('latin1').match(/\/[^\s/[\](){}<>%]+/g) || []).map((n) => n.slice(1).replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))));
    const own = new Map();
    for (const [kind, all] of inherited) {
      const named = pdf.get(all) instanceof Map ? [...pdf.get(all)].filter(([n]) => names.has(n) || /^Default(Gray|RGB|CMYK)$/.test(n)) : [];
      if (named.length) own.set(kind, new Map(named));
    }
    if (own.size) x.dict.set('Resources', own);
  };

  const form = (x, inherited) => {
    x.dict.delete('StructParents');
    x.dict.delete('StructParent');
    let bytes;
    try { bytes = pdf.data(x); } catch { return; }
    if (!x.dict.has('Resources')) inherit(x, bytes, inherited);
    // most of a plot's many forms draw a mark, without words
    if (!bytes.includes('Tf') && !bytes.includes('BDC') && !bytes.includes('BMC')) return;
    const ops = operators(bytes);
    if (ops.some((o) => o.op === 'BDC' || o.op === 'BMC')) pdf.setData(x, withoutMarks(bytes));
    const named = pdf.get(pdf.get(x.dict.get('Resources'))?.get('Font')) || new Map();
    let info = null;
    // a formula exported as a picture may have its words over it, transparent
    const states = pdf.get(pdf.get(x.dict.get('Resources'))?.get('ExtGState')) || new Map();
    let isSeen = true;
    const outer = [];
    for (const o of ops) {
      if (o.op === 'q') outer.push(isSeen);
      else if (o.op === 'Q') isSeen = outer.pop() ?? true;
      else if (o.op === 'gs') { const alpha = pdf.get(pdf.get(states.get(o.args[0]?.name))?.get('ca')); if (alpha !== undefined) isSeen = alpha !== 0; }
      if (o.op === 'Tf' && o.args[0] instanceof Name) info = named.has(o.args[0].name) ? fonts.info(named.get(o.args[0].name)) : null;
      else if (info && SHOW.has(o.op)) {
        const last = o.args[o.args.length - 1];
        for (const s of Array.isArray(last) ? last : [last]) {
          if (!(s instanceof Str)) continue;
          if (info.twoBytes) for (let i = 0; i + 1 < s.length; i += 2) {
            const code = s.at(i) * 256 + s.at(i + 1);
            info.used.add(code);
            if (!code) { showing.set(x, named); info.isBoxSeen ||= isSeen; }
          }
          else for (const c of s.bytes) info.used.add(c);
        }
      }
    }
  };

  /** `around`: what a form without resources in `ref` takes them from. */
  const resources = (ref, around = pdf.get(ref), depth = 0) => {
    if (depth > MOST_FORMS) throw new TooDeep();
    const r = pdf.get(ref);
    if (!(r instanceof Map) || seen.has(r)) return;
    seen.add(r);
    const forms = [...(pdf.get(r.get('XObject')) || new Map()).values()].map((x) => pdf.get(x))
      .filter((x) => x instanceof Stream && !seen.has(x) && pdf.get(x.dict.get('Subtype'))?.name === 'Form');
    for (const x of forms) { seen.add(x); const own = pdf.get(x.dict.get('Resources')); form(x, around); resources(x.dict.get('Resources'), own || around, depth + 1); }
    for (const f of (pdf.get(r.get('Font')) || new Map()).values()) meet(f, depth);
  };

  for (const p of pages) resources(p.dict.get('Resources'));
  met.forEach(repair);
  for (const [x, named] of showing) pdf.setData(x, withOtherCode(pdf.data(x), (n) => (named.has(n) ? fonts.info(named.get(n))?.other : undefined)));
  return { missing, empty };
}

/** Boxes around the characters a page shows in a font, those of a line together. */
function linesIn(pieces, font) {
  const out = [];
  let last = null;
  for (const p of pieces) {
    if (p.kind !== 'G' || p.pdfFont?.dict !== font || p.px === undefined) continue;
    const box = [Math.min(p.px, p.px2 ?? p.px) - 0.3 * p.size, p.py - 0.5 * p.size, Math.max(p.px, p.px2 ?? p.px) + 0.3 * p.size, p.py + 1.2 * p.size];
    // turned text goes on in any direction
    if (p.turned) { box[0] -= p.size; box[2] += p.size; box[1] -= p.size; }
    if (last && last[1] === box[1] && last[3] === box[3]) { last[0] = Math.min(last[0], box[0]); last[2] = Math.max(last[2], box[2]); } else out.push(last = box);
  }
  return out;
}

/**
 * Where the pages show `fonts` (a Map or Set of font dictionaries):
 * [{ font, page (its index), piece, box }], `piece` null when the page itself
 * uses the font, and not a figure on it.
 */
function whereShown(pdf, streams, pages, fonts) {
  const held = new Map();
  /** The fonts of a form and of the forms in it. */
  const inside = (x) => {
    if (held.has(x)) return held.get(x);
    const out = new Set();
    held.set(x, out);
    const r = pdf.get(x.dict.get('Resources'));
    for (const f of (pdf.get(r?.get('Font')) || new Map()).values()) if (fonts.has(pdf.get(f))) out.add(pdf.get(f));
    for (const y of (pdf.get(r?.get('XObject')) || new Map()).values()) if (pdf.get(y) instanceof Stream) for (const f of inside(pdf.get(y))) out.add(f);
    return out;
  };
  const pageBox = (page) => pdf.get(page.dict.get('CropBox') || page.dict.get('MediaBox')).map((v) => pdf.get(v));
  const out = [];
  for (const s of streams) {
    if (!s.page) continue;
    const page = pages.indexOf(s.page);
    for (const f of new Set([...(pdf.get(s.resources.get('Font')) || new Map()).values()].map((v) => pdf.get(v)))) if (fonts.has(f)) for (const box of linesIn(s.pieces, f)) out.push({ font: f, page, piece: null, box });
    for (const o of s.operators) {
      const x = o.op === 'Do' && pdf.get(pdf.get(s.resources.get('XObject'))?.get(o.args[0]?.name));
      if (x instanceof Stream) for (const font of inside(x)) out.push({ font, page, piece: o.owner, box: o.owner?.box || pageBox(s.page) });
    }
  }
  return out;
}

module.exports = { byNumber, clean, whereShown, withoutMarks };
