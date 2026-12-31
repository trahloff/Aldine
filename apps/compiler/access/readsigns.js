/**
 * What the letters of a picture mean, whose file comes from another program. Such
 * a program often says of a sign only which letter of the keyboard has its code:
 * "1" for the ∞ of TeX, "m" for the μ of Symbol. A sign that this may be true of
 * is undefined, and nothing with it is told.
 */
const { OML, OMS, OMX } = require('./mathchars.js');
const { signsOf, NO_CHARACTER } = require('./mathsigns.js');

/** The letters of the font Symbol, which has an order of its own and often says nothing of it. */
const OF_SYMBOL = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz'].map((c, i) => [c, 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ'[i]]).concat([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c, i) => [c, 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ'[i]]), [...'0123456789+=,.()<>/%[]{}|!:;?_&#'].map((c) => [c, c]), [['-', '−'], ['*', '∗'], ['"', '∀'], ['$', '∃'], ['\'', '∋'], ['@', '≅'], ['\\', '∴'], ['^', '⊥'], ['~', '∼']]));
const SYMBOL_ABOVE = [[0xa1, 'ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…'], [0xc0, 'ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇'], [0xd5, '∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨'], [0xe5, '∑'], [0xf1, '⟩∫']];
const symbolAt = (code) => { const run = SYMBOL_ABOVE.find(([from, signs]) => code >= from && code < from + signs.length); return code < 127 ? OF_SYMBOL[String.fromCharCode(code)] : run && run[1][code - run[0]]; };
const IS_SYMBOL = /^(?:Symbol(?!a)|StandardSym|SymbolMT|SymbolStd|OpenSymbol|EuclidSymbol|Euclid[- ]?Symbol|GreekSymbol)/i;
/** Fonts of signs and Greek letters whose order is nobody's but their own. */
const OF_UNKNOWN_SIGNS = /^MT[- _]?Extra|EuclidMath|Euclid(?:Extra|MathOne|MathTwo)|MathematicalPi|MathPi|Mathematica\d|MathType|Universal.?Greek|(?:Greek|Math)(?:With|Symbols?|Pi)\b/i;
const DINGBATS = /dingbat|wingding|webding|awesome|icon|pifont|bbding|symbola|emoji|marvosym/i;

/** TeX's fonts of formulas, slanted letters and signs, and those of words whose code is as old: many files give their letters the meaning that these codes have elsewhere. */
const OF_LETTERS = /^(?:cmmib?|lmmi|lmmathitalic|txmi|rtxmi|pxmi|rpxmi|ntxmi|newtxmi|mtmi|eur[mb]|ccmi)\d*/i;
const OF_MATHS = /^(?:cm(?:b?sy|ex)|lm(?:sy|ex|mathsymbols|mathextension)|(?:r?[tp]x|ntx|newtx)(?:b?sy|exx?|sy[abc])|mt(?:sy|ex)|ms[ab]m|eu[sf][mb]|euex|stmary|rsfs|bbm|dsrom|math[abx]|mathc|wasy|lasy|esint|mnsymbol|[fm]dsymbol)/i;
/** Fonts for TeX whose codes are not known here, with the letters of the keyboard in other places. */
const OF_TEX = /^(?:Kp--M|Fourier-Math|MathDesign-.*(?:Symbol|Extension|MathItalic|OT1)|LMMath(?:Symbols|Extension|Italic)|LibertinusT1Math|PazoMath|(?:tx|px|ntx|newtx)(?:mi|sy|ex)|jkp|fut|psy|Belleek|MTPro)/i;
const OF_WORDS = /^cm(?:r|bx|b|ti|sl|ss|ssbx|ssi|ssdc|csc|bxti|bxsl|u)\d+$/i;
/** The fonts Matplotlib has of these, by their own codes, as far as a plot is likely to have the sign. */
const spread = (list) => new Map(list.flatMap(([from, signs]) => [...signs].map((c, i) => [from + i, c])).filter(([, c]) => c !== ' '));
const OF_MATPLOTLIB = {
  Cmmi10: spread([[33, 'ωεϑϖϱςφ'], [58, '.,</>⋆∂'], [96, 'ℓ'], [161, 'ΓΔΘΛΞΠΣΥΦΨ'], [173, 'Ωαβγδϵζηθι λμνξπρστυϕχψ']]),
  Cmsy10: spread([[33, '→↑↓↔'], [39, '≃⇐⇒'], [47, '∝′∞∈'], [59, '∅'], [106, '|∥'], [161, '−·×∗÷ ±∓⊕'], [173, '⊗'], [177, '∘•'], [180, '≡'], [184, '≥'], [187, '∼≈⊂⊃≪≫'], [195, '←']]),
  /** Codes of a file's own, whose meaning is the one the font wrongly has for the sign. */
  named: { 'Cmmi10∙': 'κ', 'Cmmi10·': 'κ', 'Cmsy10∙': '≤', 'Cmsy10·': '≤' },
  Cmr10: spread([[60, ' = '], [123, '—–'], [161, 'ΓΔΘΛΞΠΣΥΦΨ'], [173, 'Ω'], [174, 'ﬀﬁﬂﬃﬄ']]),
};
/** Signs that mean the same, written one way. */
const SAME = { '−': '-', '∣': '|', '∥': '‖', '∙': '·', '⋅': '·', '•': '·', '∗': '*', '◦': '∘', '⋆': '*', '∖': '\\', '∕': '/', '∶': ':', '〈': '⟨', '〉': '⟩', '∑': 'Σ', '∏': 'Π', '∆': 'Δ', 'ϵ': 'ε', 'ϕ': 'φ', 'ø': '∅', 'ı': 'i', 'ȷ': 'j', '⪯': '≼', '⪰': '≽', 'ħ': 'ℏ' };
const plain = (text) => { const c = text.replace(/[\ufe00-\ufe0f]/g, ''); return SAME[c] || SAME[c.normalize('NFKC')] || c.normalize('NFKC'); };

const letters = (from) => Object.fromEntries(Array.from({ length: 26 }, (_, i) => [from + i, String.fromCharCode(from + i)]));
const digits = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [48 + i, String(i)]));
/** Fonts whose order is that of Knuth's three for formulas. */
const ORDERS = [
  [/^(?:cmmib?|lmmi|cmbrmi|hfbrmi)\d*$/, { ...OML, ...digits, ...letters(65), ...letters(97) }],
  [/^(?:cmb?sy|lmsy|cmbrsy|hfbrsy)\d*$/, { ...OMS, ...letters(65) }],
  [/^(?:cmex|lmex)\d*$/, OMX],
];
/** Fonts whose drawings have the names of other letters. */
const MISNAMED = /^(?:TeX-)?math[abcx]\d/i;
const orders = new Map();
/** What the codes of a font of TeX mean by its name: { at(code), has(text) }, null for one whose order is not known. */
function orderOf(name) {
  if (!orders.has(name)) {
    if (orders.size > 2000) orders.clear();
    const font = name.replace(/^TeX-/i, '').replace(/-(?:Book|Regular|Medium)$/i, '').replace(/^ms(?=[ab]m)/i, 'lms');
    const known = ORDERS.find(([is]) => is.test(font.toLowerCase()))?.[1];
    const signs = signsOf(font) || signsOf(font.toLowerCase());
    const texts = (known || signs) && Array.from({ length: 256 }, (_, code) => { const sign = signs?.get(code) || known?.[code]; return sign === NO_CHARACTER ? undefined : sign || (/^lmsbm/i.test(font) && code > 64 && code < 91 ? String.fromCharCode(code) : undefined); });
    orders.set(name, texts ? { at: (code) => texts[code], has: (text) => texts.some((t) => t && plain(t) === plain(text)) } : null);
  }
  return orders.get(name);
}

/**
 * What a letter is, or undefined where its meaning may be that of its code alone.
 * `text`: what the file says; `glyph`: what the name of its drawing in the font
 * means, '' where nobody knows it, null for none; `isWide`: its code has two bytes,
 * and says nothing itself; `hasOwnOrder`: its code is that of the font's own file;
 * `isDrawn`: a font of drawings, whose name says nothing.
 */
function signOf({ name, code, text, glyph = null, isWide, hasOwnOrder, isDrawn }) {
  const own = name.replace(/^[A-Z]{6}\+/, '');
  const known = /^Cm(?:mi|sy|r)10$/.test(own) ? OF_MATPLOTLIB[own] : null;
  if (known) {
    if (text === undefined) return text;
    return known.get(code)?.replace(/[ﬀ-ﬄ]/, (c) => c.normalize('NFKC')) ?? (code < 33 ? OF_MATPLOTLIB.named[own + text] : /^[A-Za-z\d]$/.test(text) && !(own === 'Cmsy10' && /\d|[a-z]/.test(text)) ? text : own === 'Cmr10' && /^[!%'()+,\-./:;=?[\]]$/.test(text) ? text : undefined);
  }
  if (IS_SYMBOL.test(own)) {
    // its place in the area for private use, or the letter of the keyboard
    const at = text === undefined ? (isWide ? undefined : code) : /^[\uf020-\uf0ff]$/.test(text) ? text.charCodeAt(0) - 0xf000 : /^[ -~]$/.test(text) ? text.charCodeAt(0) : null;
    return at === null ? text : at === undefined ? undefined : symbolAt(at);
  }
  if (text === undefined) return text;
  // some programs take the names a12, a13 of a bitmap font for those of Zapf's pictures, and one of ϵ for ǫ
  if (text === 'ǫ' || ((isDrawn ? /[\u2460-\u2473\u25a0-\u27bf☎☛☞★]/u : /[\u2700-\u27bf☎☛☞★\u0530-\u058f]/u).test(text) && !DINGBATS.test(own) && plain(glyph || '') !== plain(text) && !orderOf(own)?.has(text))) return undefined;
  const order = orderOf(own);
  if (OF_UNKNOWN_SIGNS.test(own)) return /^[\x20-\xff]$/.test(text) ? undefined : text;
  const isByCode = !isWide && text === String.fromCharCode(code);
  // no font of formulas has a blank: a sign has its code
  const isOfFormulas = !!order || [OF_LETTERS, OF_MATHS, OF_TEX].some((is) => is.test(own));
  if (isOfFormulas && /^\s$/.test(text)) return undefined;
  const isAsNamed = !!glyph && plain(glyph) === plain(text);
  const sign = order && hasOwnOrder ? order.at(code) : undefined;
  // the drawing has a name, and the file says no more than its code
  if (glyph !== null && isByCode && !isAsNamed) return sign || glyph || undefined;
  if (MISNAMED.test(own)) return undefined;
  if (order) {
    if (sign && plain(sign) === plain(text)) return text;
    if (isAsNamed && order.has(text)) return text;
    // names that are those of other fonts
    if (sign) return sign;
    if (isAsNamed && !/^[\x20-\xff]$/.test(text)) return text;
    if (/^[\x20-\x7e]$/.test(text)) {
      const typed = order.at(text.charCodeAt(0));
      if (typed && plain(typed) === plain(text)) return text;
      // the keyboard's letter with the code of a sign, in a font that has no such letter
      return order.has(text) ? undefined : typed;
    }
    return order.has(text) ? text : undefined;
  }
  // the codes below 33 are moved up by some
  const isMoved = /^[\u00a1-\u00ff]$/.test(text) && (isWide || !/[×·÷±¬]/.test(text));
  const isKeyboard = /^[\x20-\x7e]$/.test(text) && plain(glyph || '') !== plain(text);
  if (OF_TEX.test(own)) return isMoved || (isKeyboard && (!/[A-Za-z]/.test(text) || /sym|sy|ex/i.test(own))) ? undefined : text;
  if (OF_LETTERS.test(own)) return isMoved || (isKeyboard && !/[A-Za-z]/.test(text)) ? undefined : text;
  if (OF_MATHS.test(own)) return isMoved || (isKeyboard && !/[A-Z]/.test(text)) ? undefined : text;
  if (OF_WORDS.test(own)) return isMoved || (isByCode && /[<>\\"{|}]/.test(text)) ? undefined : text;
  return text;
}

/** Whether the names of a font's drawings stand at the codes where TeX has them: a program that takes only some of them may give them others. */
function isInOrder(name, glyphAt) {
  const order = orderOf(name.replace(/^[A-Z]{6}\+/, ''));
  if (!order) return false;
  let [fits, not] = [0, 0];
  for (let code = 0; code < 256; code++) {
    const [glyph, sign] = [glyphAt(code), order.at(code)];
    if (glyph && sign) { if (plain(glyph) === plain(sign)) fits++; else not++; }
  }
  return fits > 2 * not;
}

module.exports = { signOf, isInOrder };
