/** What a character of a TeX math font is, in Unicode. */
const { signsOf, NO_CHARACTER } = require('./mathsigns.js');

/** `text` as { first + i: character }. */
const table = (first, text) => Object.fromEntries([...text].map((c, i) => [first + i, c]));

const CAPITALS = 'ΓΔΘΛΞΠΣΥΦΨΩ';
/** Math italic (cmmi). */
const OML = {
  ...table(0, `${CAPITALS}αβγδϵζηθικλμνξπρστυϕχψωεϑϖϱςφ↼↽⇀⇁↩↪▹◃`),
  58: '.', 59: ',', 60: '<', 61: '/', 62: '>', 63: '⋆', 64: '∂', 91: '♭', 92: '♮', 93: '♯', 94: '⌣', 95: '⌢', 96: 'ℓ', 123: 'ı', 124: 'ȷ', 125: '℘', 126: '⃗',
};
/** Math symbols (cmsy). 54 is the stroke of \not. */
const OMS = {
  ...table(0, '−·×∗÷⋄±∓⊕⊖⊗⊘⊙◯∘∙≍≡⊆⊇≤≥⪯⪰∼≈⊂⊃≪≫≺≻←→↑↓↔↗↘≃⇐⇒⇑⇓⇔↖↙∝′∞∈∋△▽\u0338↦∀∃¬∅ℜℑ⊤⊥ℵ'),
  ...table(91, '∪∩⊎∧∨⊢⊣⌊⌋⌈⌉{}⟨⟩|‖↕⇕\\≀√⨿∇∫⊔⊓⊑⊒§†‡¶♣♢♡♠'),
};
/** Large signs (cmex). */
const OMX = {
  ...table(0, '()[]⌊⌋⌈⌉{}⟨⟩|‖/\\()()[]⌊⌋⌈⌉{}⟨⟩/\\()[]⌊⌋⌈⌉{}⟨⟩/\\/\\'),
  // the pieces of larger ones; the ends of braces and brackets are \lgroup, \lmoustache and their like too
  ...table(48, '⎛⎞⎡⎤⎣⎦⎢⎥⎧⎫⎩⎭⎨⎬⎪⏐⎝⎠⎜⎟'),
  // 122 to 125: the four parts of a brace over or under something
  ...table(68, '⟨⟩⨆⨆∮∮⨀⨀⨁⨁⨂⨂∑∏∫⋃⋂⨄⋀⋁∑∏∫⋃⋂⨄⋀⋁∐∐^^^~~~[]⌊⌋⌈⌉{}√√√√√√√‖↑↓⏞⏞⏟⏟⇑⇓'),
  // newtx and newpx go on after Knuth's
  ...table(150, '∮∮∫∫'), ...table(175, '∫∬∭∮∯∫∬∭∮∯'), 195: '⨆', 199: '⨀', 201: '⨁', 203: '⨂', ...table(205, '∑∏⨃⋃⋂⨄⋀⋁'), 221: '∐', 223: '⨃',
};
/** Text (cmr). */
const OT1 = {
  ...table(0, CAPITALS), 11: 'ff', 12: 'fi', 13: 'fl', 14: 'ffi', 15: 'ffl',
  18: '`', 19: '´', 20: 'ˇ', 21: '˘', 22: '¯', 23: '˚', 94: '^', 95: '˙', 126: '~', 127: '¨',
};
/** What Knuth's text fonts have in the places of other characters of ASCII; his typewriter does not. */
const OT1_TEXT = { ...table(16, 'ıȷ'), ...table(24, '¸ßæœøÆŒØ'), 34: '”', 32: '\u0337', 39: '’', 60: '¡', 62: '¿', 92: '“', 96: '‘', 123: '–', 124: '—' };
/** The accents amsfonts puts over several letters: TeX sets a wider one, so the page may not have these. */
const WIDE = { 91: '^', 92: '^', 93: '~', 94: '~' };
const LASY = { 1: '⊲', 2: '⊴', 3: '⊳', 4: '⊵', 48: '℧', 49: '⋈', 50: '□', 51: '◇', 59: '⇝', 60: '⊏', 61: '⊐' };

/** Accents by TFM name, where neither the font nor its encoding tells, or its name for one misleads: codes and characters. */
const ACCENTS = [
  // newtx, newpx: of the symbol font
  [/^(ntxb?sy|zplb?sy)\d*$/, { ...table(158, '`´^~¯˘˙¨˚ˇ⃛←⇀↼↔'), 174: '→', 175: '⌢', 180: '⌢', 200: '⃜' }],
  [/^mathb/, table(56, '˚˙¨⃛⃜')],
  [/^mathx/, table(112, '^ˇ~¯→⌢')],
  [/^fourier-mex/, { 148: '⌢', 216: '⌢' }],
  [/^jkpex/, { 134: '⌢', 146: '⌢' }],
];
/** Accents that go on a letter as characters of their own. */
const STANDING = { '\u0300': '`', '\u0301': '´', '\u0302': '^', '\u0303': '~', '\u0304': '¯', '\u0305': '¯', '\u0306': '˘', '\u0307': '˙', '\u0308': '¨', '\u030a': '˚', '\u030c': 'ˇ', '\u0311': '⌢', '\u20d6': '←', '\u20d7': '→', '\u20e1': '↔', '\u02c6': '^', '\u02dc': '~' };

/** What a character means as an accent, '' when nobody knows; `told`: what the engine says. */
function accentOf(char, known, told) {
  const own = ACCENTS.find(([is]) => is.test(char.font.toLowerCase()))?.[1][char.code];
  const text = own || told || mathChar(char, known).text;
  return STANDING[text] || text;
}

/** Where Unicode's math alphabets begin: capitals, small letters, digits. */
const ALPHABETS = {
  bb: [0x1d538, 0x1d552, 0x1d7d8], cal: [0x1d49c, 0x1d4b6], frak: [0x1d504, 0x1d51e], bf: [0x1d400, 0x1d41a, 0x1d7ce],
  bi: [0x1d468, 0x1d482], sf: [0x1d5a0, 0x1d5ba, 0x1d7e2], tt: [0x1d670, 0x1d68a, 0x1d7f6],
};
/** Letters that had a place in Unicode before the alphabets did. */
const OLDER = {
  bb: { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' },
  cal: { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' },
  frak: { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' },
};

/** The Greek letters in the order of Unicode's bold ones. */
const GREEK_ORDER = [...'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡϴΣΤΥΦΧΨΩ αβγδεζηθικλμνξοπρςστυφχψω ϵϑϰϕϱϖ'];
/** ℓ in bold: Unicode has it among the bold letters of a script only. */
const BOLD_ELL = '𝓵';
function inAlphabet(c, face) {
  const starts = ALPHABETS[face];
  if (c === 'ℓ' && /^b[fi]$/.test(face)) return BOLD_ELL;
  // a bold μ is a vector where μ is a number
  const greek = /^b[fi]$/.test(face) ? GREEK_ORDER.indexOf(c) : -1;
  if (greek >= 0) return String.fromCodePoint(0x1d6a8 + greek);
  if (!starts || !/^[A-Za-z0-9]$/.test(c)) return c;
  if (OLDER[face]?.[c]) return OLDER[face][c];
  const x = c.charCodeAt(0);
  if (x < 58) return starts[2] ? String.fromCodePoint(starts[2] + x - 48) : c;
  return String.fromCodePoint(x < 91 ? starts[0] + x - 65 : starts[1] + x - 97);
}

/** MLModern is a thicker Latin Modern, with the same places: mlmsy10 is lmsy10. */
const ofLatinModern = (font) => font.replace(/^mlm(?=(?:r|b|mi|sy|ex|ss|tt|csc)[a-z]*\d)/, 'lm');

/** The face of a font by its TFM name; the first pattern that fits. */
const FACES = [
  // the second and third font of signs has blackboard letters, the second one of letters fraktur, as those of the AMS
  ['bb', /^(boondox-\w-ds|msbm|xccbm|cmbrbs|bbm|bbold|dsrom|dsss|ds|bboldx|doublestroke|.*bb($|\d)|(ntx|zpl)sym|(tx|px|jkp)syb|md\w+ma|stix2?-mathbb.*)|msb/],
  ['frak', /^eu[fm](?!s)|frak|eufm|^(tx|px|jkp)mia/],
  ['cal', /^z?eus|^(cmsy|cmbsy|cmbrsy|cmssb?sy|x?ccsy|oasy|rsfs|lmb?sy|zxxr|(ntx|zpl|tx|px|jkpl?(ss)?)b?sy(?!c)|fncsy|bsksy|npxsy|txuprcal|libertinust1mathsym|zplsc|zpzccmry|futsy|boondox|r?dutchcal|esstixcal|mathpzc|pzc|urwchancal|xcal|mnsymbols|.*[ks]cr|.*-math(cal|scr)|\w+7y)/],
  // names of three letters have the weight behind them, zplmb7m and mdputbi7m; in others it is a word, or the letters before the size
  ['bi', /^(cmmib|cmbrmb|lmmib|ntxbmi|zplmbi|txbmi|.*mib|.*bmi|z?eurb|(fut|fnc)miib|.*-mathit-bold|lin(libertine|biolinum)m?t[bz]i|\w{3,}[bs]i?7m|mi-(antt|iwona|kurier)c?[bhm]i|.*(bold(?!style)|black|heavy)(italic|-?it(?![a-z])|oblique))/],
  ['bf', /^((\w+-)?(antt|iwona|kurier)c?[bhm]|(\w+-)?(cm|lm)b(?!r)|\w{3}b[a-z]{0,5}[789][a-z]|[pu](ag|bk)d[a-z]{0,2}\d|(t1|p1|n?t|n?p|ty)xb(i|sl|sc)?$|jkp(?!l?(ss|tt))[a-z]*b(n|it|sl|sc)|(artemisia|bodoni|didot|neohellenic)b|\w+-bo?ld?(ita)?(?![a-z])|\w{3,}b[io]?[789][rtyc]|.*(bold(?!style)|black|heavy)|lin(libertine|biolinum)m?t[bz]|cmbx|cmb(?!r)|ptmb|.*-bx|.*bx\d*|.*-b-|.*b8t|.*b7t|lmbx|eccbx|ecbx|.*-bold|([tp]|t1|p1)xb\d*$|(?:rm-|ec-|ot1-)lmbx|jkpb|(\w+-)?q(tm|pl|hv|cr|bk|cs|ag)b)/],
  ['sf', /^((?:rm-|ec-|ot1-)?(?:cm|lm|llcm)ss|cmsmf|[tp]1?xb?ss|jkpl?ss|stix2?-?(?:math)?sf|libertinust1-?mathsf|linbiolinum|noto-?sans|\w+sans(?![a-z])|roboto(?!serif|slab|mono)|(?:rm-|ec-|ot1-)?[pqu]hv|.*ss\d)/],
  ['tt', /^(cmtt|cmtl|cmsltl|llcmtt|(?:rm-)?lmt[tkl]|[tp]1?xb?tt|jkpl?tt|.*tt\d)/],
  // a text italic font (\\mathit, \\textit in a formula) is a word font, not math italic (cmmi): its letters in a row read as the word, not a product
  ['ti', /^(cmti|lmri|ecti|.*-mathit|.*-textit|(rm-|ec-|ot1-)?(cm|lm)ti)/],
  ['it', /^(cmmi|lmmi|ntxmi|zplmi|txmi|.*mi\d*|\w+7m|.*m-ly1|pzdr)/],
];
/** Whether the name of a font tells which letters are in it: a script nobody knows by name would be told as plain letters. */
const hasKnownFace = (font) => { const own = font.toLowerCase().replace(CONCRETE, 'cm'); return FACES.some(([, is]) => is.test(own)) || [TEX_TEXT, ITALICS, LETTERS, SIGNS, EXTENSION, ASCII].some((is) => is.test(font)) || !!signsOf(font) || /\d[rtcyvm]\w?$|-(ot1|t1|ly1|ts1|oml|oms)|^(ec|tc|sf|la|[tp]xr|[tp]1xr|ntx|zptmcm|zpl|psy|stix|libertinus|mdput|fut|fnc|cc|tx|px|ppl|frc|didot|cmm|cmr)/i.test(font); };
const faces = new Map(); // by the name of the font: every letter asks
const faceOf = (font) => {
  if (!faces.has(font)) {
    if (faces.size > 999) faces.clear();
    faces.set(font, FACES.find(([, is]) => is.test(ofLatinModern(font).toLowerCase()))?.[0] || 'rm');
  }
  return faces.get(font);
};

const SMALL_CAPS = /csc|-sc-|sc\d*$|^p[a-z]{2}[a-z]*c[78][try]/;
/**
 * Fonts laid out like Knuth's three of math, by name; the old virtual ones end in 7m, 7y and 7v. Any other font is
 * not read by this order, whatever its family: a code would name another sign with nobody to notice.
 */
const EXTENSION = /^(fourier-mex|(lc|c|l|ml|ic|yhc)mex|cmssex|plex|drmomx|bskex|z?euex|ex-(antt|iwona|kurier)|zpsycmrv|(ntx|zpl)b?exx|zplmex|(tx|px)b?ex\d*$|jkpl?(ss)?b?ex$|futb?ex|fncex|\w+7v)/;
const LETTERS = /^((?!fav)\w+7m$|(ntx|zpl|tx|px|jkp|fut)mi(?!t))/;
const ITALICS = /^((lc|c|l|ml|ic|n)mmi|bskmi|drmmi|plmi|pcmi|cmbrmb|mi-(antt|iwona|kurier)|jkpl?(ss)?(vos)?b?mi(?![at])|q?[tp]xb?mi(?!a)|(fut|fnc)mi|z?eur[mb]|zptmcmrm|kmath8a|gfs\w+math8a)/;
const SIGNS = /^((?!fav)\w+7y$|(ntxb?|zplb?|txb?|pxb?|jkpl?b?|fut|fnc|bsk)syw?\d*$|(lc|c|l|ml|ic)mb?sy\d|plb?sy|cmssb?sy|sy-(antt|iwona|kurier)|z?eus[mb]|zpzccmry)/;
/** Knuth's text fonts and those laid out like them. */
const TEX_TEXT = /^((rm-|ec-|ot1-)?(cm|lm)(r|bx|ss|tt|ti|sl|u|b|csc|dunh|fib)|bskrf\d)/;
/** Fonts of text and letters whose glyphs have no names: up to 126 a code is its character. */
const ASCII = /^(bsk(r|i|mi|sc)|drm(mi|bx?|it|itbx|sl|l|ui|uibx|sc|scbx)?\d)/;
/** The Concrete fonts, which follow Knuth's Computer Modern. */
const CONCRETE = /^x?cc(?=(r|sl|ti|csc|mi|sy|ex)[a-z]*\d)/;
const printable = (code) => (code > 32 && code < 127 ? String.fromCharCode(code) : '');
/** Look-alikes the same formula would otherwise mix. */
const SAME = { '⎯': '−', '\u030a': '˚', '∕': '/', '∶': ':', '\u2329': '⟨', '\u232a': '⟩', '\u3008': '⟨', '\u3009': '⟩', '𝓁': 'ℓ', '/0': '∅', '\u2206': 'Δ', '◦': '∘', '\u2126': 'Ω', '\u00b5': 'μ', '\u20dd': '◯', '\u{2d7cb}': 'ϝ', '𝟋': 'ϝ' };

/** The same for a character of a Unicode font, whose meaning the engine has told. unicode-math takes the letters of \mathbf from the bold font of the text, where they are the plain ones. */
function unicodeChar(text, font = '') {
  const p = text.codePointAt(0);
  // the normal form of ϕ, ϵ, ϑ is φ, ε, θ
  const letter = GREEK_ORDER[p - 0x1d6e2]?.trim() || text.normalize('NFKC');
  // math italic is what a letter is in a formula by itself
  if (text === 'ℎ' || (p >= 0x1d434 && p < 0x1d468) || (p >= 0x1d6e2 && p < 0x1d71c)) return { text: letter, face: 'it' };
  // Libertine, the font of acmart, has a letter for it: LinLibertineOB
  const isBold = (/bold|demi(?![a-z])|^lin(libertine|biolinum)o[bz]/i.test(font) || faceOf(font) === 'bf') && !/math/i.test(font);
  const face = isBold ? (/italic|oblique|^lin\w+i$/i.test(font) ? 'bi' : 'bf') : 'rm';
  const bold = face !== 'rm' && inAlphabet(text, face);
  // \textsf in a formula: LMSans10-Regular, and TeXGyreCursor or lmmono for \texttt
  const own = face === 'rm' && !/math/i.test(font) && /^[A-Za-z]$/.test(text) && (/sans|heros|helvet|arial/i.test(font) ? 'sf' : /mono|cursor|courier|typewriter/i.test(font) ? 'tt' : '');
  if (own) return { text: inAlphabet(text, own), face: own };
  return bold && bold !== text ? { text: bold, face } : { text: SAME[text] || text.replace(/[\ufe00-\ufe0f]/g, ''), face: 'rm' };
}

// A × typed as itself in a formula: LaTeX takes it by its code in textcomp's font from the text's font, which has only 128 signs. The page shows a gap.
const TYPED_AS_ITSELF = new Map([[172, '¬'], [176, '°'], [177, '±'], [181, 'µ'], [183, '·'], [214, '×'], [246, '÷']]);

/**
 * { text, face } of a character: `text` is '' when nobody knows it.
 * `family`: its math family, which tells the encoding when the font is unknown;
 * `large`: it is a delimiter's large variant; `known(font, code)`: what the PDF
 * says; `font`: the TFM name.
 */
function mathChar({ font: named, code, family, large }, known) {
  const font = ofLatinModern(named.replace(CONCRETE, 'cm'));
  const sign = signsOf(font)?.get(code) || (/^cm(r|bx|ti|sl|ss|tt)\d*$/.test(font) && TYPED_AS_ITSELF.get(code));
  // the 7 of STIX has its place in the list of signs, and there is a bold one
  if (/^[A-Za-z\d]$/.test(sign || '') && faceOf(font) === 'bf') return { text: inAlphabet(sign, 'bf'), face: 'bf' };
  if (sign) return { text: sign === NO_CHARACTER ? '' : SAME[sign] || sign, face: 'rm' };
  const small = String.fromCharCode(code);
  if (SMALL_CAPS.test(font) && /[A-Za-z]/.test(small)) return { text: small, face: 'rm' };
  // a virtual font draws fi and its like from small capitals
  if (SMALL_CAPS.test(font) && /^F(F?[IL]|F)$/i.test(known || '')) return { text: known.toLowerCase(), face: 'rm' };
  // the letters of formulas are each by itself, in whatever face
  const face = family === 1 && faceOf(font) === 'rm' ? 'it' : faceOf(font);
  const clean = (text) => (/^[\ue000-\uf8ff\u0000-\u001f]/.test(text) ? '' : text);
  let u = clean(known || (/^(lasy|wasy)/.test(font) ? LASY[code] : /^msbm/.test(font) ? WIDE[code] : '') || '');
  if (EXTENSION.test(font.toLowerCase()) || !font && (family === 3 || large)) u = OMX[code] || u;
  else if (/^(l?cmmi|lmmi|cm(ss|br)mi)/.test(font)) u = OML[code] || printable(code);
  else if (/^(l?cmsy|lmb?sy|cmbsy|oasy|cm(ss|br)sy)/.test(font)) u = OMS[code] || printable(code);
  else if (LETTERS.test(font) && /[A-Za-z]/.test(small)) u = u.normalize('NFKC') === small ? u : small;
  else if (!u && (!font && family === 1 || LETTERS.test(font) && !/mia/.test(font) || ITALICS.test(font))) u = OML[code] || printable(code);
  else if ((!u || u === '∥') && (!font && family === 2 || SIGNS.test(font))) u = OMS[code] || u || printable(code);
  // alphabets that only a font of its own has
  else if (!u && (/^(bbm|ds(rom|ss)|doublestroke)/.test(font) || face === 'bb' || face === 'cal') && /[A-Za-z\d]/.test(small)) u = small;
  // of a font of signs nobody knows, a code says nothing
  else if (!u && TEX_TEXT.test(font) && face !== 'tt') u = OT1_TEXT[code] || OT1[code] || printable(code);
  else if (!u && family < 0 && ASCII.test(font)) u = /[A-Za-z\d.,;:!?()[\]=+/]/.test(small) ? small : '';
  else if (!u && (!font && family === 0 || TEX_TEXT.test(font) || /^\w+7t$|-(ot1|t1|ly1)$/.test(font))) u = OT1[code] || printable(code);
  // letters and digits are where the machine has them, and in the family of upright letters the signs of the keyboard LaTeX takes from there
  else if (!u && ((family === 0 && /[A-Za-z\d()[\]+=/:;!?]/.test(small)) || (family === 1 && /[A-Za-z\d]/.test(small)))) u = small;
  u = SAME[u] || clean(u.replace(/[\ufe00-\ufe0f]/g, ''));
  if (/^\s?\u0338$/.test(u)) u = '\u0338';
  if (unicodeChar(u).face === 'it') return unicodeChar(u);
  return { text: inAlphabet(u, face), face };
}

/** The fonts \line and \oval draw with: their characters are strokes. */
const STROKES = /^l(ine|circle)w?\d/;
/** The fonts Xy-pic draws its lines and arrows with. */
const XY_FONT = /^xy[a-z]*\d*$/;

/** Accents a font has as characters of their own, and the ones that go on a letter. */
const ON_LETTER = { '`': '\u0300', '´': '\u0301', '^': '\u0302', 'ˆ': '\u0302', '~': '\u0303', '˜': '\u0303', '¯': '\u0304', '˘': '\u0306', '˙': '\u0307', '¨': '\u0308', '˚': '\u030a', '˝': '\u030b', 'ˇ': '\u030c', '¸': '\u0327', '˛': '\u0328' };
const DOTLESS = { ı: 'i', ȷ: 'j' };

/** A letter with an accent as one character, or '' when they do not go together. */
function accentedLetter(accent, letter) {
  if (!ON_LETTER[accent] || !/^\p{L}$/u.test(letter)) return '';
  const whole = ((DOTLESS[letter] || letter) + ON_LETTER[accent]).normalize('NFC');
  return [...whole].length === 1 ? whole : '';
}

/** A number up to 20 or a letter in a circle as one character, or ''. */
function circled(text) {
  if (/^([1-9]|1\d|20)$/.test(text)) return String.fromCodePoint(0x245f + Number(text));
  if (text === '0') return '⓪';
  return /^[A-Za-z]$/.test(text) ? String.fromCodePoint(text.codePointAt(0) + (text > 'Z' ? 0x24d0 - 97 : 0x24b6 - 65)) : '';
}
const CIRCLE = /^[○◯\u20dd]$/;

/** A letter without its face. */
const plainLetter = (c) => (c === BOLD_ELL ? 'ℓ' : c.normalize('NFKC'));

module.exports = { OML, OMS, OMX, BOLD_ELL, plainLetter, GREEK_ORDER, circled, CIRCLE, inAlphabet, mathChar, accentOf, unicodeChar, faceOf, hasKnownFace, accentedLetter, OLDER, ON_LETTER, DOTLESS, STROKES, XY_FONT };
