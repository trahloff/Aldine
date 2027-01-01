/**
 * Fonts of a PDF: what their codes mean and how wide they are, and what
 * PDF/UA asks of them: every font in the file, every code with a meaning.
 */
const fs = require('fs');
const { wordsOfIcon } = require('./iconwords.js');
const path = require('path');
const { Lexer, Name, Op, Stream, name, dict } = require('./pdf.js');
const { withFirstElsewhere } = require('./cff.js');
const { withFirstAgain } = require('./truetype.js');

/** The names of the ASCII characters from 32 on, as encodings use them. */
const ASCII_NAMES = ('space exclam quotedbl numbersign dollar percent ampersand quotesingle parenleft parenright asterisk plus comma hyphen period slash '
  + 'zero one two three four five six seven eight nine colon semicolon less equal greater question at '
  + 'A B C D E F G H I J K L M N O P Q R S T U V W X Y Z bracketleft backslash bracketright asciicircum underscore grave '
  + 'a b c d e f g h i j k l m n o p q r s t u v w x y z braceleft bar braceright asciitilde').split(' ');

/** ﬀ, ﬁ, ﬂ, ﬃ, ﬄ and the two of st. */
const LIGATURES = /[\ufb00-\ufb06]/g;

/** A ToUnicode CMap as code -> text. */
function readToUnicode(bytes) {
  const map = new Map();
  const lex = new Lexer(bytes, 0, false);
  const code = (s) => s.bytes.reduce((a, c) => a * 256 + c, 0);
  const text = (s) => {
    let t = '';
    for (let i = 0; i + 1 < s.length; i += 2) t += String.fromCharCode(s.at(i) * 256 + s.at(i + 1));
    return t;
  };
  let args = [];
  for (let v; (v = lex.next()) !== undefined;) {
    if (!(v instanceof Op)) { args.push(v); continue; }
    if (v.op === 'endbfchar') {
      for (let i = 0; i + 1 < args.length; i += 2) map.set(code(args[i]), text(args[i + 1]));
    } else if (v.op === 'endbfrange') {
      for (let i = 0; i + 2 < args.length; i += 3) {
        const [first, last, to] = [code(args[i]), code(args[i + 1]), args[i + 2]];
        // only the last byte may differ in a range; readers that keep to that skip one like 03f8 to 0401
        if (first >> 8 !== last >> 8) map.isIrregular = true;
        for (let c = first; c <= last && c - first < 65536; c++) {
          if (Array.isArray(to)) { if (to[c - first]) map.set(c, text(to[c - first])); continue; }
          const s = text(to);
          map.set(c, s.slice(0, -1) + String.fromCharCode(s.charCodeAt(s.length - 1) + c - first));
        }
      }
    }
    args = [];
  }
  return map;
}

/** `size`: the bytes of a code. */
function writeToUnicode(map, size = 1) {
  const hex = (v, n) => v.toString(16).padStart(n, '0');
  const utf16 = (s) => Buffer.from(s, 'utf16le').swap16().toString('hex');
  const lines = [...map].sort((a, b) => a[0] - b[0]).map(([c, u]) => `<${hex(c, 2 * size)}> <${utf16(u)}>`);
  let s = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo <</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def '
    + '/CMapName /Ald def /CMapType 2 def 1 begincodespacerange <' + '00'.repeat(size) + '> <' + 'FF'.repeat(size) + '> endcodespacerange\n';
  for (let i = 0; i < lines.length; i += 100) {
    const part = lines.slice(i, i + 100);
    s += `${part.length} beginbfchar\n${part.join('\n')}\nendbfchar\n`;
  }
  return Buffer.from(`${s}endcmap CMapName currentdict /CMap defineresource pop end end\n`);
}

/** Glyph names TeX Live's list does not have. */
const MORE_GLYPHS = { minus: '−', vec: '\u20d7', hatwide: '^', tildewide: '~', openbullet: '∘', Box: '□', sqsupset: '⊐', Colonequal: '⩴', latticetop: '⊤', reflexsubset: '⊆', reflexsuperset: '⊇' };

/** Pieces of large brackets, which TeX Live's list has in the private area as Adobe once did: from U+F8E5 on. */
const PIECES = '√⏐⎯®©™⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪⎮⎞⎟⎠⎤⎥⎦⎫⎬⎭';
const pieceOf = (text) => (/^[\uf8e5-\uf8fe]$/.test(text) ? PIECES[text.charCodeAt(0) - 0xf8e5] : '');

/** The cipher of Type 1 fonts, less the `skip` random bytes in front. */
function decipher(bytes, key, skip) {
  const out = Buffer.alloc(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[i] ^ (key >> 8);
    key = ((bytes[i] + key) * 52845 + 22719) & 65535;
  }
  return out.subarray(skip);
}

/** The same cipher the other way; the random bytes in front are zeros. */
function encipher(bytes, key, skip) {
  const out = Buffer.concat([Buffer.alloc(skip), bytes]);
  for (let i = 0; i < out.length; i++) {
    out[i] ^= key >> 8;
    key = ((out[i] + key) * 52845 + 22719) & 65535;
  }
  return out;
}

/** How many random bytes stand in front of a glyph's program. */
const randomBytes = (text) => Number(/\/lenIV\s+(\d+)/.exec(text)?.[1] ?? 4);

const GLYPH = /\/([^\s()<>[\]{}/%]+) (\d+) (RD|-\|) /g;

/** The subroutines of a Type 1 font, deciphered part `plain`: number -> program. */
function subroutines(plain, text, skip) {
  const out = new Map();
  const end = text.indexOf('/CharStrings');
  const next = /\bdup (\d+) (\d+) (RD|-\|) /g;
  next.lastIndex = Math.max(0, text.indexOf('/Subrs'));
  for (let m; (m = next.exec(text)) && m.index < end;) {
    const to = next.lastIndex + Number(m[2]);
    out.set(Number(m[1]), decipher(plain.subarray(next.lastIndex, to), 4330, skip));
    next.lastIndex = to;
  }
  return out;
}

/**
 * A glyph's program that sets its width itself. Fonts made small by cfftot1
 * do that in a subroutine, which checkers of PDF files do not follow: they
 * take the glyph for missing.
 */
function opened(program, subrs) {
  for (let depth = 0; depth < 10; depth++) {
    let i = 0;
    let last = 0;
    while (program[i] >= 32) { last = i; i += program[i] < 247 ? 1 : program[i] < 255 ? 2 : 5; }
    if (program[i] !== 10 || i === 0) return program;
    const v = program[last];
    const number = v < 247 ? v - 139 : v < 251 ? (v - 247) * 256 + program[last + 1] + 108 : v < 255 ? -(v - 251) * 256 - program[last + 1] - 108 : program.readInt32BE(last + 1);
    const body = subrs.get(number);
    if (!body) return program;
    program = Buffer.concat([program.subarray(0, last), body[body.length - 1] === 11 ? body.subarray(0, -1) : body, program.subarray(i + 1)]);
  }
  return program;
}

/**
 * The enciphered part of a Type 1 font with other advance widths: `widths`,
 * Map glyph name -> width. PDF readers take the widths of the font's
 * dictionary, so nothing moves. Null when there is nothing to change.
 */
function withWidths(body, widths) {
  const plain = decipher(body, 55665, 4);
  const text = plain.latin1Slice();
  const skip = randomBytes(text);
  const subrs = subroutines(plain, text, skip);
  const out = [];
  let done = 0;
  GLYPH.lastIndex = 0;
  for (let m; (m = GLYPH.exec(text));) {
    const from = GLYPH.lastIndex;
    const to = from + Number(m[2]);
    GLYPH.lastIndex = to;
    if (!widths.has(m[1])) continue;
    const program = opened(decipher(plain.subarray(from, to), 4330, skip), subrs);
    // "side width hsbw", the width a number or a division
    const size = (i) => (program[i] >= 32 && (program[i] < 247 ? 1 : program[i] < 255 ? 2 : 5)) || 0;
    const second = size(0);
    let third = second + size(second);
    if (size(third)) third += size(third);
    if (program[third] === 12 && program[third + 1] === 12) third += 2;
    if (!second || third === second || program[third] !== 13) continue;
    const width = Buffer.from([255, 0, 0, 0, 0]);
    width.writeInt32BE(Math.round(widths.get(m[1])), 1);
    const changed = encipher(Buffer.concat([program.subarray(0, second), width, program.subarray(third)]), 4330, skip);
    out.push(plain.subarray(done, m.index), Buffer.from(`/${m[1]} ${changed.length} ${m[3]} `), changed);
    done = to;
  }
  return done ? encipher(Buffer.concat([...out, plain.subarray(done)]), 55665, 4) : null;
}

/** The advance width a Type 1 glyph program sets with hsbw or sbw. */
function glyphWidth(program) {
  const stack = [];
  for (let i = 0; i < program.length;) {
    const v = program[i++];
    if (v >= 32) {
      if (v < 247) stack.push(v - 139);
      else if (v < 251) stack.push((v - 247) * 256 + program[i++] + 108);
      else if (v < 255) stack.push(-(v - 251) * 256 - program[i++] - 108);
      else if (i + 4 > program.length) return undefined;
      else { stack.push(program.readInt32BE(i)); i += 4; }
    } else if (v === 13) return stack[1];
    else if (v === 12) {
      const w = program[i++];
      if (w === 7) return stack[2];
      if (w === 12) { const q = stack.pop(); stack.push(stack.pop() / q); }
    } else return undefined;
  }
  return undefined;
}

/** Map glyph name -> advance width, of the enciphered part of a Type 1 font; `inner`, a Set, gets the names of those that set it in a subroutine. */
function glyphWidths(body, inner) {
  const widths = new Map();
  const plain = decipher(body, 55665, 4);
  const text = plain.latin1Slice();
  const skip = randomBytes(text);
  const subrs = subroutines(plain, text, skip);
  GLYPH.lastIndex = 0;
  for (let m; (m = GLYPH.exec(text));) {
    const last = GLYPH.lastIndex + Number(m[2]);
    const program = decipher(plain.subarray(GLYPH.lastIndex, last), 4330, skip);
    const whole = opened(program, subrs);
    if (whole !== program) inner?.add(m[1]);
    widths.set(m[1], glyphWidth(whole));
    GLYPH.lastIndex = last;
  }
  return widths;
}

/** A Type 1 font file (.t1, one piece): its three parts, name, bounding box and glyph widths. */
function readType1(bytes) {
  let from = bytes.indexOf('eexec', 0, 'latin1') + 5;
  while ([9, 10, 13, 32].includes(bytes[from])) from++;
  // the last part: 512 zeros in lines, then cleartomark
  const end = bytes.lastIndexOf('cleartomark', bytes.length, 'latin1');
  let to = end;
  while (to > from && [10, 13, 48].includes(bytes[to - 1]) && end - to < 540) to--;
  const head = bytes.subarray(0, from);
  let body = bytes.subarray(from, to);
  if (/^[0-9A-Fa-f\s]{8}/.test(body.latin1Slice(0, 8))) body = Buffer.from(body.latin1Slice().replace(/\s+/g, ''), 'hex');
  const tail = bytes.subarray(to);
  const ascii = head.toString('latin1');
  const widths = glyphWidths(body);
  return {
    lengths: { Length1: head.length, Length2: body.length, Length3: tail.length },
    bytes: Buffer.concat([head, body, tail]),
    name: /\/FontName\s*\/(\S+)/.exec(ascii)[1],
    box: /\/FontBBox\s*\{?\[?\s*(-?\d+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)/.exec(ascii).slice(1).map(Number),
    widths,
  };
}

/** The widths of the letters of Helvetica from the blank to the tilde. */
const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];

/** The fonts PDF readers used to bring along, and the free ones of the same widths: regular, bold, italic, both. */
const FREE = [
  [/^(helvetica|arial)[-_ ]?(narrow|condensed)/i, 'NimbusSansNarrow', ['Regular', 'Bold', 'Oblique', 'BoldOblique']],
  [/^(helvetica|arial|liberationsans|nimbussan)/i, 'NimbusSans', ['Regular', 'Bold', 'Italic', 'BoldItalic']],
  [/^(times|liberationserif|nimbusrom)/i, 'NimbusRoman', ['Regular', 'Bold', 'Italic', 'BoldItalic']],
  [/^(courier|liberationmono|nimbusmon)/i, 'NimbusMonoPS', ['Regular', 'Bold', 'Italic', 'BoldItalic']],
  [/^palatino/i, 'P052', ['Roman', 'Bold', 'Italic', 'BoldItalic']],
  [/^(newcenturyschlbk|centuryschoolbook)/i, 'C059', ['Roman', 'Bold', 'Italic', 'BdIta']],
  [/^bookman/i, 'URWBookman', ['Light', 'Demi', 'LightItalic', 'DemiItalic']],
  [/^avantgarde/i, 'URWGothic', ['Book', 'Demi', 'BookOblique', 'DemiOblique']],
];
/** Fonts of signs, whose codes mean something of their own. */
const FREE_SIGNS = [[/^symbol(mt)?$/i, 'StandardSymbolsPS'], [/^zapfdingbats/i, 'D050000L']];

/** { file, bold, italic, signs } of the free font for a font name, or null. */
function standInFor(fontName) {
  for (const [is, file] of FREE_SIGNS) if (is.test(fontName)) return { file, bold: false, italic: false, signs: true };
  const bold = /bold|black|demi/i.test(fontName);
  const italic = /ital|obli/i.test(fontName);
  for (const [is, family, styles] of FREE) if (is.test(fontName)) return { file: `${family}-${styles[(bold ? 1 : 0) + (italic ? 2 : 0)]}`, bold, italic, signs: false };
  return null;
}

const baseName = (font) => (font.get('BaseFont')?.name || '').replace(/^[A-Z]{6}\+/, '');

/** The name of an icon as words. */
const iconWords = (name) => wordsOfIcon(name) || name.replace(/^(times|xmark)$/, '✗').replace(/^(times|xmark)-/, 'cross ').replace(/[-_]/g, ' ');
const ICONS = /awesome|academicon|ionicon|typicon|simpleicon|materialicon|icofont/i;

/** Drawing programs name glyphs by the number of their character: s40, s956. Only where the codes say the same. */
function numbered(names, glyph) {
  const number = /^s(\d{2,5})$/.exec(glyph)?.[1];
  if (!number || !names.every((n, code) => n && +(/^s(\d+)$/.exec(n)?.[1] ?? -1) === (code < 32 ? +n.slice(1) : code))) return undefined;
  return String.fromCodePoint(+number);
}

class Fonts {
  /** `dir`: where the free fonts lie as .t1 files; `glyphList`: TeX Live's glyphtounicode.tex. */
  constructor(pdf, dir, glyphList) {
    this.pdf = pdf;
    this.dir = dir;
    this.glyphList = glyphList;
    this.infos = new Map();
    this.files = new Map();
    this.agreed = new Map();
  }

  /**
   * { dict, meaning: Map code -> text (its ToUnicode), width(code) in em,
   * twoBytes, used: Set of codes shown }.
   */
  info(ref) {
    const font = this.pdf.get(ref);
    if (!(font instanceof Map)) return null;
    let info = this.infos.get(font);
    if (info) return info;
    const twoBytes = font.get('Subtype')?.name === 'Type0';
    info = { dict: font, meaning: new Map(), twoBytes, used: new Set(), width: twoBytes ? this.wideWidths(font) : this.simpleWidths(font) };
    this.infos.set(font, info);
    const cmap = this.pdf.get(font.get('ToUnicode'));
    if (cmap instanceof Stream) info.meaning = readToUnicode(this.pdf.data(cmap));
    // XeLaTeX gives a ligature as one character, under which no search finds "office"
    for (const [code, text] of info.meaning) {
      const letters = text.replace(LIGATURES, (c) => c.normalize('NFKC'));
      if (letters !== text) { info.meaning.set(code, letters); info.isSpelled = true; }
    }
    // of q.sc_u.sc, two small capitals in one glyph, pdfTeX's list knows the first
    const listed = !twoBytes && info.meaning.size ? this.pdf.get(this.pdf.get(font.get('Encoding'))?.get?.('Differences')) || [] : [];
    let at = 0;
    for (const x of listed) {
      if (typeof x === 'number') { at = x; continue; }
      const name = this.pdf.get(x)?.name || '';
      if (/^[a-z]+\.[a-z\d]+(?:_[a-z]+(?:\.[a-z\d]+)?)+$/i.test(name)) { info.meaning.set(at, name.split('_').map((n) => this.meaningOfGlyph(n.replace(/\..*$/, ''))).join('')); info.isSpelled = true; }
      at++;
    }
    // the asterisk of the companion encoding has another sign's name in TeX Gyre Pagella X, uni2017 for uni2217
    if (!twoBytes && info.meaning.get(42) === '\u2017') { info.meaning.set(42, '∗'); info.isSpelled = true; }
    return info;
  }

  simpleWidths(font) {
    const get = (v) => this.pdf.get(v);
    const widths = get(font.get('Widths')) || [];
    const first = get(font.get('FirstChar')) || 0;
    const scale = font.get('Subtype')?.name === 'Type3' ? (get(font.get('FontMatrix')) || [0.001])[0] : 0.001;
    return (code) => (get(widths[code - first]) || 0) * scale;
  }

  /**
   * How wide the letters of a font are that is not in the file and does not say
   * it, in em, as the free one that will stand in for it has them: a function
   * of the code, undefined where that is not known; null for other fonts.
   */
  widthsOutside(font) {
    if (font.has('Widths') || !this.missing(font)) return null;
    const choice = standInFor(baseName(font));
    const free = choice && !choice.signs && this.file(choice.file);
    const names = free && this.glyphNames(font);
    const isPlain = /^(?:Helvetica|Arial)(?:-Oblique|-Italic|,Italic|MT)?$/.test(baseName(font));
    return (code) => (free ? free.widths.get(names[code]) : isPlain ? HELVETICA[code - 32] : undefined) / 1000 || undefined;
  }

  wideWidths(font) {
    const get = (v) => this.pdf.get(v);
    const descendant = get(get(font.get('DescendantFonts'))?.[0]);
    const widths = new Map();
    const list = get(descendant?.get('W')) || [];
    for (let i = 0; i < list.length;) {
      const [first, second] = [get(list[i]), get(list[i + 1])];
      if (Array.isArray(second)) { second.forEach((w, j) => widths.set(first + j, get(w))); i += 2; } else {
        for (let c = first; c <= second && c - first < 65536; c++) widths.set(c, get(list[i + 2]));
        i += 3;
      }
    }
    const other = get(descendant?.get('DW')) ?? 1000;
    return (code) => (widths.get(code) ?? other) / 1000;
  }

  /**
   * The glyph name of each code of a simple font, as far as it can be told:
   * from its encoding's list, the font program, or the common encoding.
   */
  glyphNames(font) {
    const get = (v) => this.pdf.get(v);
    const encoding = get(font.get('Encoding'));
    const base = encoding instanceof Name ? encoding : encoding?.get('BaseEncoding');
    const descriptor = get(font.get('FontDescriptor'));
    // Symbol, that a picture only names: b is a β from the start, not only once the free one stands in for it
    const choice = !base && this.missing(font) ? standInFor(baseName(font)) : null;
    const program = get(choice?.signs ? this.file(choice.file)?.ref : descriptor?.get('FontFile'));
    let out = [];
    if (!base && program instanceof Stream) {
      const text = this.pdf.data(program).latin1Slice(0, get(program.dict.get('Length1')) || 0);
      for (const [, code, glyph] of text.matchAll(/\bdup\s+(\d+)\s*\/(\S+)\s+put\b/g)) out[code] = glyph;
    }
    // a font of signs has an order of its own, which a code alone does not tell
    const signs = choice?.signs || (get(descriptor?.get('Flags')) || 0) & 4;
    if (!out.length && font.get('Subtype')?.name !== 'Type3' && (base || !signs)) {
      out = Array(32).concat(ASCII_NAMES);
      if (!base) { out[39] = 'quoteright'; out[96] = 'quoteleft'; }
    }
    if (encoding instanceof Map) {
      let code = 0;
      for (const x of get(encoding.get('Differences')) || []) {
        if (typeof x === 'number') code = x;
        else out[code++] = get(x)?.name;
      }
    }
    return out;
  }

  /**
   * A copy of a font of a page in which glyph 0, what it shows for a character
   * it does not have, is another glyph: { font, code, blank }; null when it
   * cannot be made. PDF/UA allows no text that shows glyph 0.
   */
  withFirstElsewhere(ref) {
    const get = (v) => this.pdf.get(v);
    const info = this.info(ref);
    if (info.elsewhere !== undefined) return info.elsewhere;
    info.elsewhere = null;
    const below = get(get(info.dict.get('DescendantFonts'))?.[0]);
    const descriptor = get(below?.get('FontDescriptor'));
    const [key, file] = ['FontFile2', 'FontFile3'].map((k) => [k, get(descriptor?.get(k))]).find(([, x]) => x instanceof Stream) || [];
    if (!file || get(info.dict.get('Encoding'))?.name !== 'Identity-H' || get(below.get('CIDToGIDMap')) instanceof Stream) return null;
    if (key === 'FontFile3' && get(file.dict.get('Subtype'))?.name !== 'CIDFontType0C') return null;
    const own = key === 'FontFile2' ? withFirstAgain(this.pdf.data(file)) : withFirstElsewhere(this.pdf.data(file));
    if (!own) return null;
    const code = own.code ?? own.glyph;
    const program = this.pdf.addStream(key === 'FontFile2' ? { Length1: own.bytes.length } : { Subtype: file.dict.get('Subtype') }, own.bytes);
    const copy = new Map(below).set('FontDescriptor', this.pdf.add(new Map(descriptor).set(key, program))).set('W', [code, [info.width(0) * 1000]]);
    const text = own.blank ? ' ' : '□';
    const font = new Map(info.dict).set('DescendantFonts', [this.pdf.add(copy)]).set('ToUnicode', this.pdf.addStream({}, writeToUnicode(new Map([[code, text]]), 2)));
    info.elsewhere = { font: this.pdf.add(font), code, text };
    return info.elsewhere;
  }

  /**
   * What a code means: by the font's ToUnicode, else by its glyph's name or
   * its encoding; undefined when neither tells.
   */
  meaning(info, code) {
    const told = info.meaning.get(code);
    if (told && !/^[\0\ufeff\ufffd\ufffe]/.test(told)) return pieceOf(told) || told;
    if (info.twoBytes) return undefined;
    if (!info.derived) { info.derived = new Map(); info.names = this.glyphNames(info.dict); }
    if (!info.derived.has(code)) {
      const glyph = info.names[code];
      // icons have no character, but their names are words: github, orcid; angle-left is no angle
      const words = glyph && ICONS.test(baseName(info.dict)) && /^(?=.*[a-z]{2})[a-z\d]+([-_][a-z\d]+)*$/.test(glyph) ? iconWords(glyph) : '';
      const text = words && /[-_ ]/.test(glyph) ? words : glyph ? this.meaningOfGlyph(glyph) || words || numbered(info.names, glyph) : this.characterOf(info.dict, code);
      info.derived.set(code, pieceOf(text) || text || undefined);
    }
    return info.derived.get(code);
  }

  /** What the name of the drawing of a code in the font means, whatever the file says of the code: '' where nobody knows it, null where it has none. */
  glyphMeaning(info, code) {
    if (info.twoBytes || info.dict.get('Subtype')?.name === 'Type3') return null;
    info.drawn ??= this.namesInProgram(info.dict);
    // g12 is a number and no name
    return /^[A-Za-z]{2}/.test(info.drawn[code] || '') || /^[A-Za-z]$/.test(info.drawn[code] || '') ? this.meaningOfGlyph(info.drawn[code]) : null;
  }

  /** Whether the codes of a font are those of its own file, and none that the program chose which put it in. */
  hasOwnOrder(info) { return !info.twoBytes && !this.pdf.get(info.dict.get('Encoding')) && !!this.pdf.get(info.dict.get('FontDescriptor'))?.has('FontFile'); }

  /** The names in the font's own file, or in the list of differences of its encoding: no guess from the keyboard. */
  namesInProgram(font) {
    const encoding = this.pdf.get(font.get('Encoding'));
    const names = this.glyphNames(font);
    const own = new Set();
    if (encoding instanceof Map) { let code = 0; for (const x of this.pdf.get(encoding.get('Differences')) || []) { if (typeof x === 'number') code = x; else own.add(code++); } }
    const program = this.pdf.get(this.pdf.get(font.get('FontDescriptor'))?.get('FontFile'));
    const isBuiltIn = program instanceof Stream && !(encoding instanceof Name) && !encoding?.get?.('BaseEncoding');
    return names.map((n, code) => (own.has(code) || isBuiltIn ? n : undefined));
  }

  /** The character the base encoding of a font has at a code; '' for none. */
  characterOf(font, code) {
    const encoding = this.pdf.get(font.get('Encoding'));
    const base = encoding instanceof Name ? encoding.name : encoding?.get('BaseEncoding')?.name;
    const charset = { WinAnsiEncoding: 'windows-1252', MacRomanEncoding: 'macintosh' }[base];
    return charset ? new TextDecoder(charset).decode(Buffer.from([code])).replace(/[\0-\x1f\x7f-\x9f]/g, '') : '';
  }

  /** What a glyph name means, by TeX Live's list. */
  meaningOfGlyph(glyph) {
    const code = /^(?:uni([0-9A-F]{4})|u([0-9A-F]{4,6}))$/.exec(glyph);
    if (code) return String.fromCodePoint(Math.min(parseInt(code[1] || code[2], 16), 0x10ffff));
    if (!this.glyphs) {
      this.glyphs = new Map([...Object.entries(MORE_GLYPHS), ...ASCII_NAMES.map((n, i) => [n, String.fromCharCode(32 + i)])]);
      const list = this.glyphList ? fs.readFileSync(this.glyphList, 'latin1') : '';
      for (const [, n, u] of list.matchAll(/^\\pdfglyphtounicode\{([^}]+)\}\{([0-9A-F ]+)\}/gm)) this.glyphs.set(n, String.fromCodePoint(...u.trim().split(' ').map((x) => parseInt(x, 16))));
    }
    // pdfTeX's names for the glyphs of a bitmap font say no more than their codes
    if (/^a\d+$/.test(glyph)) return '';
    // variants of a sign: summationdisplay, parenleft.alt
    const known = this.glyphs.get(glyph);
    // a ligature is called after its letters: f_t
    if (!known && /^[a-z]+(_[a-z]+)+(\.\w+)?$/i.test(glyph)) return glyph.replace(/\.\w+$/, '').split('_').map((n) => this.meaningOfGlyph(n)).join('');
    return known || this.glyphs.get(glyph.replace(/(\.\w+|display|text|big+|[A-Z]|\d)$/, '')) || '';
  }

  /** Whether the font is one TeX does not embed: neither in the file nor drawn there. */
  missing(font) {
    if (['Type0', 'Type3'].includes(font.get('Subtype')?.name)) return false;
    const d = this.pdf.get(font.get('FontDescriptor'));
    return !(d && (d.has('FontFile') || d.has('FontFile2') || d.has('FontFile3')));
  }

  /**
   * Puts a free font of the same widths in the place of one that is not in
   * the file. Returns { name, standIn }, standIn null when there is none.
   */
  standIn(font) {
    const fontName = baseName(font);
    const choice = standInFor(fontName);
    const free = choice && this.file(choice.file);
    if (!free) return { name: fontName, standIn: null };
    const encoding = this.pdf.get(font.get('Encoding'));
    // the order of a font of signs, b for β, stands in its file alone
    const isInOwnOrder = choice.signs;
    const describe = () => font.set('FontDescriptor', this.pdf.add(dict({
      Type: name('FontDescriptor'), FontName: name(free.name), Flags: choice.signs ? 4 : 32, FontBBox: free.box,
      ItalicAngle: choice.italic ? -12 : 0, Ascent: free.box[3], Descent: free.box[1], CapHeight: 700,
      StemV: choice.bold ? 140 : 80, FontFile: free.ref,
    })));
    if (isInOwnOrder) describe();
    if (!font.has('Widths')) {
      const names = this.glyphNames(font);
      // the names of what an encoding has beyond ASCII: × is multiply, a blank that does not break a space
      free.named ??= new Map([...free.widths.keys()].map((n) => [this.meaningOfGlyph(n), n]).reverse());
      const named = (c) => free.named.get(this.characterOf(font, c).replace('\u00a0', ' ').replace('\u00ad', '-'));
      font.set('FirstChar', 0);
      font.set('LastChar', 255);
      font.set('Widths', Array.from({ length: 256 }, (_, c) => free.widths.get(names[c] || named(c)) ?? 0));
    }
    font.set('Subtype', name('Type1'));
    font.set('BaseFont', name(free.name));
    if (!encoding && !choice.signs) font.set('Encoding', name('WinAnsiEncoding'));
    if (!isInOwnOrder) describe();
    return { name: fontName, standIn: free.name };
  }

  /**
   * Makes the widths in a Type 1 font's program those of its dictionary, as
   * PDF/UA wants them, where a code shown has another. Dictionaries of one file
   * may want other widths of it (bbold at 10 and at 12 points): then the file
   * is there once for each. A Type 3 font has them in the drawing of each glyph.
   */
  agreeWidths(font, used) {
    const get = (v) => this.pdf.get(v);
    if (font.get('Subtype')?.name === 'Type3') { this.agreeDrawnWidths(font, used); return; }
    const descriptor = get(font.get('FontDescriptor'));
    const file = get(descriptor?.get('FontFile'));
    if (!(file instanceof Stream)) return;
    if (!this.agreed.has(file)) this.agreed.set(file, { bytes: this.pdf.data(file), forms: [] });
    const { bytes, forms } = this.agreed.get(file);
    const [head, body] = ['Length1', 'Length2'].map((k) => forms.lengths?.[k] ?? (get(file.dict.get(k)) || 0));
    if (!body || bytes.length < head + body) return;
    forms.lengths ??= { Length1: head, Length2: body, Length3: get(file.dict.get('Length3')) || 0 };
    const part = bytes.subarray(head, head + body);
    const inner = new Set();
    const widths = glyphWidths(part, inner);
    const names = this.glyphNames(font);
    const width = this.simpleWidths(font);
    // a thousandth of the font's size in the units its glyphs are drawn in
    const unit = 0.001 / (Number(/\/FontMatrix\s*\[\s*([\d.eE-]+)/.exec(bytes.latin1Slice(0, head))?.[1]) || 0.001);
    const wanted = new Map();
    for (const code of used) if (widths.get(names[code]) !== undefined && width(code)) wanted.set(names[code], width(code) * 1000 * unit);
    const agrees = (has, wants) => Math.abs(has - wants) <= 0.9 * unit;
    let form = forms.find((x) => [...wanted].every(([n, w]) => !x.wanted.has(n) || agrees(x.wanted.get(n), w)));
    if (form) for (const [n, w] of wanted) form.wanted.set(n, w);
    else forms.push(form = { wanted, ref: null, stream: forms.length ? null : file });
    const other = new Map([...form.wanted].filter(([n, w]) => inner.has(n) || !agrees(widths.get(n), w)));
    const changed = other.size ? withWidths(part, other) : null;
    if (changed) {
      const all = Buffer.concat([bytes.subarray(0, head), changed, bytes.subarray(head + body)]);
      if (form.stream) { form.stream.dict.set('Length2', changed.length); this.pdf.setData(form.stream, all); } else {
        form.ref = this.pdf.addStream({ ...forms.lengths, Length2: changed.length }, all);
        form.stream = get(form.ref);
      }
    } else if (!form.stream) {
      form.ref = this.pdf.addStream(forms.lengths, bytes);
      form.stream = get(form.ref);
    }
    if (form.ref) font.set('FontDescriptor', this.pdf.add(new Map([...descriptor, ['FontFile', form.ref]])));
  }

  /** agreeWidths for a Type 3 font: some drawing programs count its widths in thousandths and draw its glyphs in 2048ths. */
  agreeDrawnWidths(font, used) {
    const get = (v) => this.pdf.get(v);
    const [names, widths, first] = [this.glyphNames(font), get(font.get('Widths')) || [], get(font.get('FirstChar')) || 0];
    const drawings = new Map(get(font.get('CharProcs')) || []);
    let changed = false;
    for (const code of used) {
      const [drawing, width] = [get(drawings.get(names[code])), get(widths[code - first])];
      if (!(drawing instanceof Stream) || typeof width !== 'number') continue;
      const bytes = this.pdf.data(drawing);
      const own = /^\s*([-+.\d]+)(?=(?:\s+[-+.\d]+)+\s+d[01]\s)/.exec(bytes.subarray(0, 200).toString('latin1'));
      if (!own || Math.abs(+own[1] - width) <= 0.9) continue;
      drawings.set(names[code], this.pdf.addStream(Object.fromEntries(drawing.dict), Buffer.concat([Buffer.from(String(width)), bytes.subarray(own[0].length)])));
      changed = true;
    }
    if (changed) font.set('CharProcs', drawings);
  }

  file(id) {
    if (!this.files.has(id)) {
      let free = null;
      try { free = readType1(fs.readFileSync(path.join(this.dir, `${id}.t1`))); } catch (err) { if (err.code !== 'ENOENT') throw err; }
      if (free) free.ref = this.pdf.addStream(free.lengths, free.bytes);
      this.files.set(id, free);
    }
    return this.files.get(id);
  }
}

module.exports = { Fonts, glyphWidths, withWidths, readToUnicode, writeToUnicode, readType1, standInFor, baseName, pieceOf, iconWords };
