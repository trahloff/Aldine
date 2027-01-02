/**
 * TeX's math list, as the record has it (README.md, "T moment list"), to a
 * tree of MathML elements:
 *
 *   { type: 'mi'|'mn'|'mo'|'mtext', text }      mi: upright, operator; mo: role, fence, large
 *   { type: 'mspace' }
 *   { type: 'mrow', kids, fenced? }
 *   { type: 'mfrac', top, bottom, bar }
 *   { type: 'msqrt', base }
 *   { type: 'mroot', base, script }             script: the degree
 *   { type: 'msub'|'msup'|'munder'|'mover', base, script, accent? }
 *   { type: 'msubsup'|'munderover', base, low, high }
 *   { type: 'menclose', notation, base, to? }              crossed out; `to`: the value it becomes
 *   { type: 'mtable', rows: [[cell or null]], lines? }   lines: rows of one display, no table
 */
const { circled, CIRCLE, inAlphabet, mathChar, accentOf, unicodeChar, accentedLetter, faceOf, hasKnownFace, STROKES, BOLD_ELL, plainLetter } = require('./mathchars.js');
const { isJoint, microOf, wordOf } = require('./speech.js');
const { isBehindNumber, joinElements, joinMicroUnits, joinTypedForms, joinUnits, startsUnit } = require('./typednames.js');
const { replace } = require('./lists.js');
const { ELEMENTS } = require('./meaning.js');
const { gathered, gathers } = require('./guard.js');

/** Whether nothing that could have a script comes from `from` on: the end, a relation, a comma, a bracket that closes. */
const endsBefore = (list, from) => { const next = list.slice(from).find((x) => !SPACING.has(x.t) && x.t !== 'style'); return !next || /^(rel|punct|close|bin)$/.test(next.t); };

/** Gives scripts behind a small step back, x(k)\!^\top y, to the sign they stand at. TeX has them at nothing, as those of {}^{t}S, but there it has an empty group; LuaTeX has one in both. */
function onSignBefore(list) {
  const isBare = (x, isClosed = true) => x?.t === 'ord' && (x.n === null || (isClosed && x.n.m?.length === 0)) && (x.u || x.b);
  if (!list.some((x) => isBare(x))) return list;
  const out = [];
  for (const x of list) {
    const [before, step] = out.slice(-2);
    const takes = step?.t === 'sp' && step.w < 0 && isBare(x, before.t === 'close') && /^(ord|close|inner)$/.test(before.t) && before.n && !(before.u && x.u) && !(before.b && x.b);
    if (takes) out.splice(-2, 2, { ...before, u: before.u || x.u, b: before.b || x.b }); else out.push(x);
  }
  return out;
}

const row = (kids) => (kids.length === 1 ? kids[0] : { type: 'mrow', kids });
const empty = () => ({ type: 'mrow', kids: [] });
const isEmpty = (x) => !x || (x.type === 'mrow' && x.kids.every(isEmpty));
/** A script of nothing but space, as amscd and \xrightarrow{} put above their arrows. */
const isBlank = (x) => !!x && (x.type === 'mspace' || (x.type === 'mrow' && x.kids.every(isBlank)));
/** A script after nothing, as in {}^2. */
const isLoose = (x) => /^msu(b|p|bsup)$/.test(x?.type) && isEmpty(x.base);
/** Whether a script after nothing belongs to `x`, which stands before it: not to a sum, whose index comes with it. */
const takesScripts = (x) => !!x && ((!['mo', 'mspace'].includes(x.type) && !x.operator && !(/^m(under|over|underover|sub|sup|subsup)$/.test(x.type) && !x.accent && x.base?.type === 'mo' && !x.base.fence)) || !!x.fence);
const signsIn = (x) => (x ? (x.text || '') + (x.kids || []).map(signsIn).join('') + signsIn(x.base) : '');
const isMark = (x, text) => x?.type === 'mo' && x.text === text;
/** Stands for a character nobody can name; it is reported, and read as such. */
const UNKNOWN = '\ufffd';
const STROKE = '\u0338';
/** The character in \glqq and \glq as babel makes them for old fonts: the closing mark in a box as low as a comma, a step back and a blank of no width; or null. */
const lowMark = (x, back, blank) => (x.t === 'hb' && x.l?.length === 1 && x.l[0].t === 'hb' && x.l[0].l?.length === 2 && x.l[0].l[0].c !== undefined && x.l[0].l[1].t === 'kern' && back?.t === 'kern' && back.w < 0 && blank?.t === 'sp' && !blank.w ? x.l[0].l[0] : null);
/** The marks that open what those close. */
const OPENING = { '”': '„', '’': '‚' };
/** Whether a box without width has the words of the next one: hyperref's ocgcolorlinks sets a link in one layer for the screen and in one for paper. */
const isUnderCopy = (x, next) => x.t === 'hb' && next?.t === 'hb' && x.l?.length === 2 && x.l[0].t === 'hb' && x.l[1].t === 'sp' && x.l[0].l?.length > 0 && JSON.stringify(x.l[0].l) === JSON.stringify(next.l);
/** A space wider than this (sp) parts formulas: \quad and more. */
const WIDE = 400000;
/** A blank as between two words, in sp. */
const BETWEEN_WORDS = 200000;
/** Scripts stepped back more than this (sp) stand before their letter. */
const STEP_BACK = 250000;
/** Several blanks in a row as wide as a quad. */
const QUAD = 640000;
/** Three thick spaces, \\;\\;\\;, in a font of ten points. */
const THREE_THICK = 500000;
/** Words of two letters that are the bold keywords of a language, no two vectors: \mathbf{in}. */
/** What is done to the one thing behind it: a letter before it is no part of its name. */
const FUNCTIONS_OF_ONE = /^(?:diag|tr|det|vec|span|rank|sgn|sign|softmax|sigmoid|relu|exp|log|ln|sin|cos|tan|sinh|cosh|tanh|arg|max|min|sup|inf|lim|dim|deg|ker|im|if|in|is|of|or|and|for|with|on|to|as|so)$/;
const KEYWORDS = /^(if|in|do|of|or|fn|fi|[Ii]d|to|as|is|op|ok)$/;
/** Names of two letters, a word that a paper with them has, and whether they stand before brackets. */
const SHORT_NAMES = [['Pr', ['probability', 'probabilities'], true], ['tr', ['trace', 'traces'], true], ['Tr', ['trace', 'traces'], true], ['Re', ['reynolds'], false], ['Pr', ['prandtl'], false], ['Ra', ['rayleigh'], false], ['Nu', ['nusselt'], false], ['Ma', ['mach'], false], ['We', ['weber'], false], ['Pe', ['peclet', 'péclet'], false]];
/** Bold fonts of script and fraktur letters. */
const BOLD_LETTERS = /^(?:eufb|eusb|cmbsy|lmbsy|(?:ntx|zpl|tx|px|jkpl?)bsy|boondox-\w-b|.*(?:cal|frak|scr)-?b(?:old)?\d*$)/i;
/** The fonts of newtxmath and newpxmath that have \mathfrak among other letters. */
const FRAKTUR = /^(ntx|zpl)b?mia/i;
/** What only moves the things around it. */
const SPACING = new Set(['sp', 'kern']);
/** Whether a letter comes next in a list, with no room before it. */
function startsWithLetter(list, from) {
  let k = from;
  while (SPACING.has(list[k]?.t) && !(list[k].w > 0)) k++;
  return !!list[k] && ['ord', 'acc'].includes(list[k].t) && !!list[k].n && !(list[k].n.x?.length === 0);
}
/** Signs that are each other's picture upside down. */
const UPENDED = ['∧∨', '⋀⋁', '∩∪', '⋂⋃', '⊓⊔', '↑↓', '⇑⇓', '△▽', '▲▼', '⊤⊥', 'ˆˇ'];
const overturned = (text) => UPENDED.find((r) => r.includes(text))?.replace(text, '') || text;
/** Signs as they stand after each quarter of a turn to the left. */
const TURNS = ['→↑←↓', '⟶↑⟵↓', '⇒⇑⇐⇓', '⟹⇑⟸⇓', '▷△◁▽', '▶▲◀▼', '↔↕↔↕', '⊢⊥⊣⊤', '⌢⊂⌣⊃'];
/** A sign that \rotatebox turned by `angle` degrees to the left: ↑ for →, or itself with the angle, which its words tell. */
function turnedSign(text, angle, role) {
  if (angle === 180 && overturned(text) !== text) return { type: 'mo', text: overturned(text), role };
  const row = angle % 90 === 0 && TURNS.find((r) => r.includes(text));
  return row ? { type: 'mo', text: row[(row.indexOf(text) + angle / 90) % 4], role } : { type: 'mo', text, role, turned: angle };
}
const struck = (sign) => (sign + STROKE).normalize('NFC');
/** Whether \not goes through what follows it. */
const isStruck = (stroke, x) => isMark(stroke, STROKE) && (x.type === 'mo' || (x.type === 'mi' && [...x.text].length === 1));
/** The sign that \not strikes in an arrow with words above or below it, \not\xrightarrow{f}, or null. */
const signUnder = (x) => { let core = x; while (/^m(under|over|underover)$/.test(core?.type) && !core.accent) core = core.base; return core !== x && core?.type === 'mo' ? core : null; };

/** Whether rows are split at their relations; those with arrows down between them are a square of maps. */
function areLines(all) {
  // an alignment of amsmath ends each row with a cell for its number
  const width = Math.max(...all.map((r) => r.findLastIndex((k) => k && !isEmpty(k)) + 1));
  const rows = all.map((r) => r.slice(0, width));
  if (rows.some((r) => r.length > 2 && r.some((k) => k && !isEmpty(k) && /^\p{L}?[↑↓↕⇑⇓⇕]/u.test(signsIn(k))))) return false;
  const signs = (cell) => (cell?.type === 'mrow' ? cell.kids.flatMap((k) => (k?.type === 'mrow' && !k.fenced && !k.kids[0]?.fence ? signs(k) : [k])) : [cell]).filter((k) => k && k.type !== 'mspace' && !isEmpty(k)).map((k) => (/^m(under|over|underover)$/.test(k.type) && !k.accent && k.base?.type === 'mo' ? k.base : k));
  const splits = (k) => isJoint(k) && k.role !== 'bin';
  // `={}&` ends the first cell with the relation; a row that goes on begins with its sign, or has nothing else before the &
  const at = rows.map((r) => [signs(r[0]).at(-1), signs(r[1])[0], signs(r[0]).length === 1]).filter(([, start]) => start);
  const isFree = rows.map((r) => r.length === 2 && !signs(r[0]).length);
  const starts = rows.slice(1).map((r) => signs(r[1])[0]);
  // & A \\ & = B, where the signs stand under the beginning, and P(a & b) \\ & = c or \\ & · c, where the first line has none
  if (rows.length > 1 && isFree.slice(1).every(Boolean) && (isFree[0] || rows[0].length === 2) && starts.every(Boolean) && (isFree[0] || starts.every((k) => splits(k) || k.role === 'bin'))) return true;
  const goesOn = ([end, start, isAlone]) => splits(end) || splits(start) || start.role === 'bin' || /^[+−±∓]$/.test(start.text) || (isAlone && /^[+−±∓]$/.test(end.text));
  return at.some((x) => x.slice(0, 2).some(splits)) && at.every((x, i) => goesOn(x) || (!i && isFree[0]));
}

const MORE_INTEGRALS = { '∫': '∬', '∬': '∭', '∭': '⨌' };
/** Arrows and signs plain TeX puts together from two pieces, and from the result and a third. */
const PAIRS = {
  '−⇀': '⇀', '−⇁': '⇁', '↼−': '↼', '↽−': '↽',
  '−→': '⟶', '=⇒': '⟹', '←−': '⟵', '⇐=': '⟸', '←→': '⟷', '⇐⇒': '⟺', '↩→': '↪', '←↪': '↩',
  '|=': '⊨', '|\u0338=': '⊭', '∤=': '⊭', '−\u0338→': '↛', '≠⇒': '⇏', '↦→': '↦', '|→': '↦', '↦⟶': '⟼', '⟵→': '⟷',
  '←|': '↤', '⟵|': '⟻', '⇐|': '⤆', '⟸|': '⟽', '|⇒': '⤇', '|⟹': '⟾', '⊨⇒': '⟾', '↪→': '↪', '↩⟶': '↪', '⟵↪': '↩', '←↩': '↩', '╌╌': '╌', '╌⇢': '⇢', '⇠╌': '⇠',
  '⊥⊥': '⫫', '⊥\u0338⊥': '⫫\u0338', '⟂⟂': '⫫', '⟂\u0338⟂': '⫫\u0338',
  '▷◁': '⋈', '⊳⊲': '⋈', '▹◃': '⋈', '⋊⋉': '⋈', '⟝→': '⟼', '|⟶': '⟼', '⟜black spoon pointing right': '⊶', 'black spoon pointing left⊸': '⊷',
  // independence in model theory, drawn by hand in every paper
  '|⌣': '⫝', '\u0338⫝': '⫝\u0338',
};

/** Signs TeX sets as one above the other. */
const PILES = { '⇀↽': '⇌', '↽⇀': '⇋', '∼=': '≅', '.=': '≐', '<∼': '≲', '>∼': '≳', '=∼': '≌', '÷×': '⋇' };

/** The one character of an element, minus signs made alike; '' for more or none. */
function signOf(x) {
  if (!x) return '';
  if (x.type === 'mrow' && x.kids.length === 1) return signOf(x.kids[0]);
  return (x.type === 'mo' || x.type === 'mtext') && /^.\u0338?$/u.test(x.text) ? x.text.replace('-', '−') : '';
}

/** The half of a two-way arrow that lines and `head`, a harpoon, make; `script`: the words at it. Null for anything else. */
function halfArrow(x, head) {
  const scripted = /^m(over|under|underover)$/.test(x?.type) && !x.accent;
  const signs = scripted ? x.base : x;
  const isLong = signs?.type === 'mrow' && signs.kids.some((k) => signOf(k) === head) && signs.kids.every((k) => ['−', head].includes(signOf(k)));
  if (!isLong && signOf(signs) !== head) return null;
  const only = (y) => (y.type === 'mrow' && y.kids.length === 1 ? only(y.kids[0]) : y);
  return { script: [x.high, x.script, x.low].find((y) => y && !isEmpty(y)), isSure: isLong || scripted || !!only(signs).isJoined };
}

function joinPairs(list) {
  const out = [];
  const arrow = (text) => ({ type: 'mo', text, role: 'rel' });
  for (const x of list) {
    const last = out[out.length - 1];
    // mhchem's <=> and mathtools' \xleftrightharpoons, a harpoon over the other
    const halves = [['⇀', '↽', '⇌'], ['↼', '⇁', '⇋']].map(([upper, lower, whole]) => (halfArrow(last, upper) ? [halfArrow(last, upper), halfArrow(x, lower), whole] : [halfArrow(x, upper), halfArrow(last, lower), whole])).find(([a, b]) => a && b && (a.isSure || b.isSure));
    if (halves) {
      const [{ script: above }, { script: below }, whole] = halves;
      const base = arrow(whole);
      out[out.length - 1] = above && below ? { type: 'munderover', base, low: below, high: above } : above ? { type: 'mover', base, script: above } : below ? { type: 'munder', base, script: below } : base;
      continue;
    }
    // the scripts of an arrow stand at its last piece: \longrightarrow^*
    const sign = /^m(sup|sub|subsup)$/.test(x.type) ? x.base : x;
    const [a, b] = [signOf(last), signOf(sign)];
    // a line with words above it, then its arrowhead: the words stand above the arrow
    if (/^m(over|under|sup|sub)$/.test(last?.type) && !last.accent && ['−', '='].includes(signOf(last.base)) && ['→', '⇒'].includes(b)) {
      last.base = arrow(b);
      continue;
    }
    const joined = PAIRS[a + b];
    // a real minus or a bar that opens a norm is no part of an arrow
    if (!joined || (a === '−' && last.role === 'bin') || (b === '−' && sign.role === 'bin') || (/^[|∤]\u0338?$/.test(a) && (last.role !== 'rel' || last.fence || (sign.role || 'rel') !== 'rel')) || (b === '|' && (sign.role !== 'rel' || sign.fence))) { out.push(x); continue; }
    const whole = (text) => { const made = { ...arrow(text), ...(/[⇀⇁↼↽]/.test(text) && { isJoined: true }) }; return sign === x ? made : { ...x, base: made }; };
    out[out.length - 1] = whole(joined);
    // the bar that ends |β| before ⟹ is none of the arrow
    const ahead = out[out.length - 2];
    const again = PAIRS[signOf(ahead) + joined];
    if (again && !(/^[|∤]\u0338?$/.test(signOf(ahead)) && (ahead.role !== 'rel' || ahead.fence))) out.splice(-2, 2, whole(again));
  }
  // \xrightharpoonup{f}: a line and its head
  return out.map((x) => { const head = /^m(over|under|underover)$/.test(x.type) && [...'⇀⇁↼↽'].find((h) => halfArrow(x, h)); return head ? { ...x, base: arrow(head) } : x; });
}

/** The element an accent, or accents upon it, stand over: { over, base }; null when it is no accent. */
function accented(x) {
  let over = null;
  while (x?.accent && x.type === 'mover') { over = x; x = x.base; if (x?.type === 'mrow' && x.kids.length === 1) [x] = x.kids; }
  return over && { over, base: x };
}

/** \mathsf{is\ sober}: the words of one group with the blanks between them; null where no part of it is a word. */
function apartWords(list, tight) {
  const isLetter = (x) => x?.type === 'mi' && /^(sf|tt|bf|ti)$/.test(x.face) && /^\p{L}$/u.test(asText(x.text));
  const parts = [[]];
  list.forEach((x, i) => { if (i && x.parted && (isLetter(x) || isLetter(list[i - 1]))) parts.push([]); parts.at(-1).push(x); });
  if (parts.length < 2) return null;
  const words = parts.map((part) => asWord(part, tight));
  if (!words.some((word, i) => word.length === 1 && (parts[i].length > 1 || (word[0].upright && /^\p{L}{3}/u.test(word[0].text || ''))))) return null;
  // the "is" beside a longer word is one, too
  const whole = (word) => (word.length > 1 && word.every((x) => isLetter(x) && x.face === word[0].face) ? [{ type: 'mi', text: asText(word.map((x) => x.text).join('')), upright: true, ...(word[0].face === 'bf' && { isInBold: true }) }] : word);
  return words.flatMap((word, i) => { const [first, ...more] = whole(word); return [i ? { ...first, parted: true } : first, ...more]; });
}

/** I\!R, the double-stroked R of old, and I\!I, the Roman two: letters typed with a step back between them. */
function pullTogether(out) {
  // upright letters are one word by now
  for (const x of out) { const held = /^m(?:sub|sup|subsup)$/.test(x?.type) ? x.base : x; if (held?.isPulled && held.type === 'mi' && /^I[BDEFHKLMNPR]$/.test(asText(held.text))) { held.text = inAlphabet(asText(held.text)[1], 'bb'); delete held.isPulled; } }
  for (let i = 0; i + 1 < out.length; i++) {
    if (!out[i].isPulled) continue;
    const own = (x) => (/^m(?:sub|sup|subsup)$/.test(x?.type) ? x.base : x);
    const next = own(out[i + 1])?.type === 'mi' ? asText(own(out[i + 1]).text) : '';
    let n = 1;
    while (out[i + n]?.isPulled && asText(out[i + n].text) === 'I') n++;
    const isRoman = next === 'I' && own(out[i + n])?.type === 'mi' && asText(own(out[i + n]).text) === 'I';
    const whole = isRoman ? { type: 'mi', text: 'I'.repeat(n + 1), upright: true } : /^[BDEFHKLMNPR]$/.test(next) ? { type: 'mi', text: inAlphabet(next, 'bb'), upright: true } : null;
    if (!whole) continue;
    const last = out[i + (isRoman ? n : 1)];
    if (out[i].parted) whole.parted = true;
    if (last.type === 'mi') out.splice(i, isRoman ? n + 1 : 2, whole); else { last.base = whole; out.splice(i, isRoman ? n : 1); }
  }
}

/**
 * The letters of one group, set in a text face, as the word they are:
 * \mathsf{lex}. `tight`: letters pulled together by hand are a word in any
 * face: {T\!er}.
 */
function asWord(list, tight) {
  pullTogether(list);
  // \mathbb{ENC}: the numbers ℕ and ℂ are not meant; ℝℙ is no word
  if (list.length > 2 && list.every((x) => x.type === 'mi' && x.face === 'bb' && /^[A-Z]$/.test(x.text.normalize('NFKC')))) return [{ type: 'mi', text: list.map((x) => x.text).join('').normalize('NFKC'), upright: true }];
  // \lim in Spanish: an accent over a letter of the word
  const plain = list.map((x) => {
    const accent = list.length > 2 && x.type === 'mover' && x.accent && isMark(x.script, '´') && x.base?.type === 'mi' && accentedLetter(x.script.text, x.base.text);
    return accent ? { ...x.base, text: accent } : x;
  });
  if (list.some((x, i) => x !== plain[i])) { const whole = asWord(plain, tight); return whole.length === 1 ? whole : list; }
  const words = apartWords(list, tight);
  if (words) return words;
  // SHA256: the letters before a number are a word of their own
  const number = list.findIndex((x) => x.type === 'mn');
  if (number > 1 && list.slice(number).every((x) => x.type === 'mn')) return [...asWord(list.slice(0, number), tight), ...list.slice(number)];
  // an index inside the braces is the word's, not its last letter's: \mathsf{HM^p}, \mathrm{SL_2}; AB^T and MoSi_2 are none
  const last = list.at(-1);
  // m\,s^{-1} is no ms
  if (list.length > 1 && last.parted && /^m(sub|sup|subsup)$/.test(last.type)) return [...asWord(list.slice(0, -1), tight), last];
  if (list.length > 1 && !last.accent && /^m(sub|sup|subsup)$/.test(last.type) && last.base?.type === 'mi') {
    const scripts = [last.script, last.low, last.high].filter(Boolean);
    const whole = last.base.face === 'rm' && scripts.some((x) => /^[Tt⊤]$/.test(x.text) || (x.type === 'mn' && list.some((y) => /^[a-z]$/.test(y.text)))) ? [] : asWord([...list.slice(0, -1), last.base], tight);
    return whole.length === 1 ? [{ ...last, base: whole[0] }] : list;
  }
  // hyphens belong to it, \mathsf{-mod}, and a period between two words: \mathit{node.next}
  const lettersOf = (some) => asText(some.map((x) => x.text || ' ').join(''));
  const isDot = (x, i) => x.text === '.' && /\p{L}{2}$/u.test(lettersOf(list.slice(0, i))) && /^\p{L}{2}/u.test(lettersOf(list.slice(i + 1)));
  const isHyphen = (x) => /^[-‐−]$/.test(x.text?.trim() || '') && ((x.type === 'mo' && !x.role) || x.type === 'mtext');
  // \mathbf{Loss-CL}, whose hyphen TeX sets as a minus
  const isJoint = (x, i) => /^[-−]$/.test(x.text || '') && x.type === 'mo' && list[0]?.face === 'bf' && /^\p{L}\p{Ll}{2,}$/u.test(lettersOf(list.slice(0, i))) && /^(?:\p{Lu}{2,}|\p{Lu}?\p{Ll}{2,})$/u.test(lettersOf(list.slice(i + 1)));
  const hasDot = list.some(isDot);
  const parts = list.filter((x, i) => !isDot(x, i) && !isHyphen(x) && !isJoint(x, i));
  // {\mathit If}, {\mathit then}: only the first letter is one of \mathit
  const typed = parts.length > 1 && parts.length < 10 && parts[0].face === 'ti' && parts.slice(1).every((x) => x.face === 'it' && x.type === 'mi') ? asText(parts.map((x) => x.text).join('')) : '';
  if (/^([Ii]f|iff|[Ff]or|[Tt]hen|and|or|[Ww]here|otherwise|else|with|when|all|some)$/.test(typed)) return [{ type: 'mi', text: typed, upright: true }];
  const [{ face } = {}] = parts;
  const least = { rm: 2, sf: 2, tt: 2, ti: 2, bf: 3, it: tight ? 3 : Infinity }[face];
  if (!(parts.length > 1) || !parts.every((x) => x.type === 'mi' && (x.face === face || x.text === '_') && (hasDot || [...x.text].length === 1)) || parts.slice(1).some((x) => x.parted)) return list;
  const text = asText(list.map((x) => (isHyphen(x) || (x.type === 'mo' && x.text !== '.') ? '-' : x.text)).join(''));
  // \Sigma\Delta is a product, though upright, and so is \mathbf{U\Sigma V}
  if (/^\p{Script=Greek}+$/u.test(text) || (face === 'bf' && /^\p{Lu}+$/u.test(text) && /\p{Script=Greek}/u.test(text))) return list;
  return parts.length >= least || (face === 'bf' && KEYWORDS.test(text)) ? [{ type: 'mi', text, upright: face !== 'it', ...(face === 'bf' && { isInBold: true }) }] : list;
}

/** Small letters of a sans serif or typewriter face in a row, beside other things in one group, are a name: \mathsf{f_L-brick}. */
function withNames(list) {
  const inName = (x, face) => x?.type === 'mi' && x.face === face && /^[a-z]$/.test(asText(x.text));
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const face = /^(sf|tt)$/.test(list[i].face) && list[i].face;
    let to = i;
    while (face && inName(list[to], face) && (to === i || !list[to].parted)) to++;
    if (to - i < 3) { out.push(list[i]); continue; }
    out.push({ type: 'mi', text: asText(list.slice(i, to).map((x) => x.text).join('')), upright: true });
    i = to - 1;
  }
  return out;
}

/** Names mathematicians give to a function or a set of maps. Typed in one piece they are no product, also where a letter follows: -log D, dim X. */
const NAMES = /^(ln|tol|dim|codim|ker|coker|deg|det|gcd|lcm|sgn|log|exp|mod|std|Hom|End|Aut|Sym|Var|Cov|Obj|Gal|Pic|Ext|Tor)$/;
/** Short names that are typed as a product, E^{obs}, and never are one. */
const LABELS = /^(sin|cos|tan|sinh|cosh|tanh|coth|lim|arg|log|exp|min|max|obs|eff|tot|avg|rms|iso|bol|ref|det|sup|inf|ent|med|src|dst|std|pos|neg|env|obj|sys|val|err|est|enc|dec|cls|seq|emb|len|num|idx|ext|opt|crit|const|list|mask|zero|age|ord|vol|div|dom|cod|Opt|Num|Len|Err|Val|ibid|etc|usw|resp)$/;

/** \underline{\hspace{1em}}, a line with nothing above it: the place of something left out. */
function isBlankSpace(list) {
  let alone = list;
  while (alone?.length === 1 && alone[0].t === 'ord' && !alone[0].u && !alone[0].b && alone[0].n?.m) alone = alone[0].n.m;
  const holdsSign = (x) => !!x && typeof x === 'object' && (x.c !== undefined || x.t === 'rule' || Object.values(x).some(holdsSign));
  return alone?.length === 1 && alone[0].t === 'under' && !holdsSign(alone[0].n);
}

/** \_, which TeX's older fonts draw as a rule at the foot of the line. */
function isUnderscore(list) {
  const [box, ...more] = list || [];
  const inside = box?.t === 'hb' && !more.length ? box.l.filter((x) => !SPACING.has(x.t)) : [];
  return inside.length === 1 && inside[0].t === 'vb' && box.l[0].t === 'kern' && inside[0].l[0]?.t === 'rule' && inside[0].l.slice(1).every((x) => x.t === 'kern');
}

/** The same in \text, where the kern, none in Times, stands before the rule by itself: a_b. */
const isLowRule = (x, before) => x.t === 'vb' && before?.t === 'kern' && before.w >= 0 && x.l[0]?.t === 'rule' && x.l.slice(1).every((y) => y.t === 'kern');

/** Three periods typed for \ldots. */
function joinDots(list) {
  for (let i = 0; i + 2 < list.length; i++) {
    let n = 0;
    while (list[i + n]?.type === 'mo' && list[i + n].text === '.') n++;
    // of four the last one ends the sentence where nothing follows: 1, 2, ....
    if (n === 3 || n === 4) list.splice(i, n, { type: 'mo', text: '…' }, ...(n === 4 && !list.slice(i + 4).some((x) => x.type !== 'mspace') ? [list[i + 3]] : []));
  }
  return list;
}

/** The -5 of \textsuperscript{-5}, words in a box, as the number it is. */
const powerIn = (x) => (x?.type === 'mtext' && /^[-−–]\d{1,3}$/.test(x.text.trim()) ? { type: 'mrow', kids: [{ type: 'mo', text: '−' }, { type: 'mn', text: x.text.trim().slice(1) }] } : x);
/** Raises what \textsuperscript set in a formula, of which TeX tells only the box: \epsilon = 10\textsuperscript{-8}. */
function raiseTyped(x, powers) {
  for (const part of [x.base, x.script, x.low, x.high, x.top, x.bottom, ...(x.kids || []), ...(x.rows || []).flat()]) if (part) raiseTyped(part, powers);
  for (let i = 1; i < (x.kids?.length || 0); i++) {
    const [number, box] = [x.kids[i - 1], x.kids[i]];
    if (number.type === 'mn' && box.type === 'mtext' && powers.has(box.text.trim().replace(/^[−–]/, '-'))) x.kids.splice(i - 1, 2, { type: 'msup', base: number, script: /^\d/.test(box.text.trim()) ? { type: 'mn', text: box.text.trim() } : powerIn(box) });
  }
}

/** The uncertainty of a value, 12.3(4): the bracket is no factor, as a speech engine takes it for. */
function withUncertainty(list) {
  for (let i = 0; i + 3 < list.length; i++) {
    const [value, open, digits, close] = list.slice(i, i + 4);
    if (value.type === 'mn' && isMark(open, '(') && digits.type === 'mn' && isMark(close, ')') && /^\d+$/.test(digits.text) && (/\d\.\d+$/.test(value.text) || Math.min(value.text.length, digits.text.length) > 1)) list.splice(i + 1, 3, { type: 'mtext', text: `(${digits.text})`, said: `open paren ${digits.text} close paren` });
  }
  return list;
}

/** An empty box the size of something: \phantom. */
const isPhantom = (x) => {
  const inner = x?.t === 'ch' && x.l.length === 1 ? x.l[0] : x;
  const bare = (l) => l.every((y) => SPACING.has(y.t) || y.t === '$' || (y.t === 'hb' && bare(y.l)));
  return inner?.t === 'ord' && !inner.u && !inner.b && !!inner.n?.x?.length && bare(inner.n.x);
};

/**
 * The indices of a tensor, each in a place of its own: R^{\mu}{}_{\nu} set with
 * \phantom, as package tensor does. [{ up, list }] in their order, or null
 * when one stands above another.
 */
function staggered(high, low) {
  if (![high, low].some((f) => f?.m?.some(isPhantom)) || !high || !low) return null;
  const runs = (list) => {
    const out = [];
    for (const x of list) {
      if (SPACING.has(x.t) || x.t === 'style') continue;
      const phantom = isPhantom(x);
      if (out.at(-1)?.phantom !== phantom) out.push({ phantom, list: [] });
      out.at(-1).list.push(x);
    }
    return out;
  };
  const [above, below] = [high, low].map((f) => runs(f.m || [{ t: 'ord', s: 0, n: f, u: null, b: null }]));
  const out = [];
  for (let i = 0; i < Math.max(above.length, below.length); i++) {
    const shown = [above[i], below[i]].map((r) => !!r && !r.phantom);
    if (shown[0] === shown[1]) return null;
    out.push({ up: shown[0], list: (shown[0] ? above : below)[i].list });
  }
  return out.length > 1 ? out : null;
}

/**
 * The scripts at the left of a letter, as package tensor sets those of
 * \nuclide[14][6]{C}: in the letter's own, which begin with a step back over
 * it, and go on behind a step forward. { left: { u, b }, right: { u, b } }, or null.
 */
function leftScripts({ u, b }) {
  const parted = (f) => {
    const [back] = f?.m || [];
    if (back?.t !== 'kern' || back.w > -STEP_BACK) return { left: null, right: f };
    const to = f.m.findIndex((x, i) => i && x.t === 'kern' && x.w > 0);
    const rest = to < 0 ? [] : f.m.slice(to + 1);
    const shown = (list) => list.filter((x) => !isPhantom(x));
    return { left: { m: shown(f.m.slice(1, to < 0 ? undefined : to)) }, right: shown(rest).length ? { m: rest } : null };
  };
  const [up, down] = [u, b].map(parted);
  const hasLeft = [up, down].some(({ left }) => left?.m.length);
  return hasLeft ? { left: { u: up.left, b: down.left }, right: { u: up.right, b: down.right } } : null;
}

/** Two words of an index with a hyphen, which TeX sets as a minus: \mathrm{e-ph} stays a difference, \mathrm{ph-sub} is one word. */
function hyphenated(x) {
  if (x?.type !== 'mrow' || x.kids.length < 3 || !x.kids.every((k, i) => (i % 2 ? k.type === 'mo' && /^[−-]$/.test(k.text) : k.type === 'mi' && k.upright && /^[A-Za-z]{2,}$/.test(k.text)))) return x;
  return { type: 'mi', text: x.kids.map((k, i) => (i % 2 ? '-' : k.text)).join(''), upright: true };
}

const isUpright = (x) => x?.type === 'mi' && x.upright && !x.operator;
/** The units whose last letter TeX gives a script alone: {\rm cm^2}. */
const UNIT = /^([fpnmckMG]?m|[mkMGTPEZ]?eV|[kmn]g|[munpf]s|[kMGT]?Hz|[kMG]?pc|[kM]?yr|[hkM]?Pa|[mk]?bar|[mk]?mol|[mkMGT]W|[mk][VAKJNT]|m?L|ha|hr|min|sec|sr|rad|deg|arcsec|arcmin|erg|dyn|Jy|mJy|mas|dex|mag|day|year|week|month)$/;

/** Characters like 𝐀 as the letters they are. */
const asText = (u) => (/[\u{1d400}-\u{1d7ff}]/u.test(u) ? u.normalize('NFKC') : u);

/** \dddot and \ddddot of amsmath: periods above. '' when it is something else. */
function dotsOf(field) {
  const text = JSON.stringify(field || null);
  const dots = field?.x && !/"t":"\$"/.test(text) ? (text.match(/"c":\d+/g) || []) : [];
  return dots.every((c) => c === '"c":46') ? { 3: '⃛', 4: '⃜' }[dots.length] || '' : '';
}

/** The same of package accents, which sets them over nothing and steps back to the letter. */
function looseDots(list) {
  if (list.length !== 2 || list[1].t !== 'kern' || !(list[1].w < 0) || !list[0].n?.x) return '';
  const signs = JSON.stringify(list[0].n.x).match(/"c":\d+/g) || [];
  return signs.every((c) => c === '"c":58') ? { 3: '⃛', 4: '⃜' }[signs.length] || '' : '';
}

/** What stands between the last opening bracket and the end. */
function inBrackets(list, [open, close] = '()') {
  let depth = 1;
  return list.slice(list.findLastIndex((x) => !(depth += (signOf(x) === close) - isMark(x, open))) + 1);
}
/** Whether braces hold several numbers and nothing else, {−2, 0, 2}: their ring is that of degrees. {0} may have a polar. */
const holdsNumbers = (kids) => {
  const inside = kids.flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])).filter((k) => k.type !== 'mspace');
  return inside.filter((k) => k.type === 'mn').length > 1 && inside.every((k) => k.type === 'mn' || (k.type === 'mo' && /^[,;+−±…⋯]$/.test(k.text)));
};
/** Whether what brackets hold has degrees with a ring behind them: (36⁺³³₋₃₀), (θ₁ − θ₂). A set (A × B) or (supp μ) has an interior. */
function holdsAngle(kids) {
  const inside = kids.flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])).map((k) => { while (/^m(sub|sup|subsup)$/.test(k?.type)) k = k.base; return k; });
  return inside.some((k) => k?.type === 'mn') || (inside.some((k) => k?.type === 'mi') && !inside.some((k) => isMark(k, ',') || (k?.type === 'mi' && /^(\p{Lu}\p{L}*|spt|supp|dom|epi|conv|cone|span|graph)$/u.test(k.text.normalize('NFKC')))));
}

/** Whether the digits of one number are bold and those behind it are not, or the other way round: 0.2𝟏 is so much of a vector of ones, and no 0.21. */
const isOtherWeight = (before, behind) => { const [a, b] = [[...before].at(-1), [...behind][0]].map((c) => (/[\u{1d7ce}-\u{1d7d7}]/u.test(c) ? 1 : /\d/.test(c) ? 0 : null)); return a !== null && b !== null && a !== b; };

/** `x`, a letter or a letter with an accent, in bold. */
function bold(x) {
  if (x?.type === 'mrow') x.kids.forEach(bold);
  else if (/^m(sub|sup|subsup)$/.test(x?.type)) [x.base, x.script, x.low, x.high].forEach(bold);
  else if (x?.accent) bold(x.base);
  else if (x?.type === 'mi' || x?.type === 'mn') x.text = inAlphabet(x.text, x.type === 'mi' && !x.upright ? 'bi' : 'bf');
}
const isDot = (x) => (x?.type === 'mrow' && x.kids.length === 1 ? x.kids[0] : x)?.text === '.';

/** Text of a formula that is words, not one letter. */
/** Less than \thinspace in the smallest text, more than a font's own kerns; in sp. */
const THIN = 60000;
/** A step back that takes a sign over the one behind it, in sp: more than kerning and negative thin spaces do. */
const FAR_BACK = 200000;
/** Elements of two letters that are met as ions. */
const METAL = /^(Li|Na|Rb|Cs|Be|Mg|Ca|Sr|Ba|Al|Mn|Fe|Co|Ni|Cu|Zn|Ag|Cd|Hg|Pb|Cl|Br)$/;
/** 2+, −. */
const isCharge = (x) => { const kids = x?.type === 'mrow' ? x.kids : [x]; return isMark(kids.at(-1), '+') || isMark(kids.at(-1), '−') ? kids.length === 1 || (kids.length === 2 && kids[0].type === 'mn') : false; };
const isWords = (x) => x?.type === 'mtext' && /\p{L}{2}/u.test(x.text);
/** B.18, as \ref{…} gives it. */
const isNumbered = (x) => x?.type === 'mtext' && /^[A-Z](\.\d+)+$/.test(x.text);

/** The slope of the strokes in a box as MathML calls it; '' without any. */
function strokesIn(x, fonts) {
  const slopes = new Set();
  const visit = (y) => {
    if (y.c !== undefined) { if (STROKES.test(fonts[y.f])) slopes.add(y.c < 64 ? 'updiagonalstrike' : 'downdiagonalstrike'); } else y.l?.forEach(visit);
  };
  visit(x);
  return [...slopes].sort().reverse().join(' ');
}

/** A letter whatever its size: its family and code. */
const letterOf = (field) => (field?.c === undefined ? '' : `${field.k ?? field.f} ${field.c}`);
const keyOf = (field) => (field?.c === undefined ? '' : `${field.f} ${field.c}`);
/** The letters that several pairs of small digits stand above, as the parts of a tensor (sigma 11, sigma 12) have them: no powers. A letter that has other powers too is no tensor. With a 0 they may be powers, x to the 10 and to the 20, unless one of the paper is 00 or 01; with a 5 or more too, unless the letter has ij, jk or kl above it elsewhere, or three such pairs or more, each in order as 13, 24, 45, and never without an index below. Set of "font code". */
function tensorsIn(formulas) {
  const seen = new Map();
  const paired = new Set();
  const bare = new Set();
  const isPair = (above) => above.length === 2 && above.every((d) => d.n?.f === above[0].n?.f && !d.u && !d.b) && /^(ij|jk|kl)$/.test(String.fromCharCode(...above.map((d) => d.n?.c || 0)));
  const isDigit = (d) => d.n?.c > 47 && d.n.c < 58 && !d.u && !d.b;
  // η_1^l of the layer l: then η_1^{11} is of the layer 11
  const single = new Set();
  const isSmallLetter = (d) => d.n?.c > 96 && d.n.c < 123 && !d.u && !d.b;
  const visit = (x) => {
    if (!x || typeof x !== 'object') return;
    const above = x.u?.m || (x.u?.c === undefined ? [] : [{ n: x.u }]);
    // 2^{43} and 2^{23}: a number is no tensor
    if (keyOf(x.n) && !(x.n.c > 47 && x.n.c < 58) && above.length && above.every(isDigit)) {
      const number = above.map((d) => String.fromCharCode(d.n.c)).join('');
      seen.set(keyOf(x.n), (seen.get(keyOf(x.n)) || new Set()).add(number));
      if (!x.b) bare.add(keyOf(x.n));
    } else if (keyOf(x.n) && isPair(above)) paired.add(keyOf(x.n));
    else if (keyOf(x.n) && x.b && above.length === 1 && isSmallLetter(above[0])) single.add(keyOf(x.n));
    for (const y of Object.values(x)) visit(y);
  };
  visit(formulas);
  const isBinary = [...seen.values()].some((numbers) => numbers.size > 1 && [...numbers].some((n) => /^0[01]$/.test(n)));
  const areInOrder = (numbers) => numbers.length > 2 && numbers.every((n) => /^[1-9]{2}$/.test(n) && n[0] < n[1]);
  const isTensor = (numbers, key) => ((!bare.has(key) && areInOrder(numbers)) || numbers.every((n) => (paired.has(key) ? /^([1-9]{2}|[12])$/ : /^([1-4]{2}|[12])$/).test(n)) || (isBinary && numbers.every((n) => /^[01]{2}$/.test(n)))) && numbers.filter((n) => n.length === 2).length > 1;
  return new Set([...seen].filter(([key, numbers]) => !(single.has(key) && !paired.has(key)) && isTensor([...numbers], key)).map(([key]) => key));
}

/** The type a letter is set in; \mathit has a font of its own. */
const typeOf = ({ k }, face) => ({ it: k === 1 ? 'it' : 'ti', bf: k ? 'bf' : 'rm' }[face] || face);
/** Formulas between the first and the last of a column at most: b^1, b^2, a row of dots, b^T. TeX makes several of each cell. */
const MOST_BETWEEN = 40;

/**
 * What the paper's formulas use a T for, and whether they raise a wedge. A T
 * above a letter may be a transpose; anywhere else, as the end of a sum or of a
 * list {…}_{t=1}^T, as the dimension of \mathbb{R}^T, in x_{1:T} or x^{(T)}, it is a letter of the
 * paper. An upright one as a label, B_{\mathrm{T}}, or behind a number, 3 tesla, is none. `own`: the types of those; `steps`: the letters that small t is raised over, as in w^t up to w^T, or a first number, as in w^1, …, w^T and w^T − w^0;
 * `tensor`: the Greek letters that are lowered in pairs, as in g_{\mu\nu}.
 */
const INDEX_LETTER = /^[ijklmnpqrs]$/;
/** Short subscripts that are words, not a run of indices: B_in beside B_out. */
const SHORT_SUB_WORD = /^(in|on|up|lo|hi|id|re|ex)$/;
/** Whether a two-letter subscript is a pair of dummy indices, ij or mn, not the word in. */
const isIndexPair = (run) => run.length === 2 && [...run].every((c) => INDEX_LETTER.test(c)) && !SHORT_SUB_WORD.test(run);
/** Whether an index is reckoned with two letters, x_{(i-1)n+1}: then x_{in} has the product of them, not the word in. */
const isReckonedWith = (sub) => /[+−-]/.test(sub) && /\d/.test(sub) && !/\p{L}{3}/u.test(sub) && /^[\p{L}\d()+−-]+$/u.test(sub) && new Set([...asText(sub)].filter((c) => INDEX_LETTER.test(c))).size > 1 && /[\p{L})]\p{L}/u.test(sub);

function lettersIn(formulas, charOf, isWord = () => false) {
  const out = { own: new Set(), steps: new Set(), tensor: new Set(), wedge: false, labelled: new Set(), indexed: new Set(), wordsBelow: new Set(), worded: new Map(), loneIndex: new Set(), counting: new Set() };
  // a run below a base that the paper shows is a word (F_eff, B_perm), not a run of indices (F_abc, a tensor)
  const isSubWord = (run) => SHORT_SUB_WORD.test(run) || (run.length >= 2 && isWord(run));
  let [addsN, ofIn] = [false, new Set()]; // whether a formula adds up over n, and what has x_{in} in it
  const pairs = new Map(); // the indices of two letters below a letter that are no words
  const raised = new Map();
  const known = new Map();
  const read = (d) => { const key = `${keyOf(d)} ${d.k}`; if (!known.has(key)) known.set(key, charOf(d)); return known.get(key); };
  const signsIn = (x) => (!x || typeof x !== 'object' ? [] : x.c !== undefined ? [x] : Object.values(x).flatMap(signsIn));
  const rawIn = (x) => signsIn(x).map((d) => read(d).text).join('');
  const textIn = (x) => asText(rawIn(x));
  const faceIn = (x) => { const { text, face, k } = x?.n?.c === undefined ? {} : read(x.n); return text && /^\p{L}$/u.test(asText(text)) ? typeOf({ k }, face) : ''; };
  // a lowered run all of upright Latin letters, as \mathrm{tot}: a label, like a word
  const isUprightRun = (x) => { const ss = signsIn(x); return ss.length >= 2 && ss.every((d) => d.k === 0 && /^[A-Za-z]$/.test(asText(read(d).text))); };
  const take = (d, isLabel) => { const { text, face, k } = read(d); const type = typeOf({ k }, face).replace('ti', 'it'); if (asText(text) === 'T' && !(isLabel && type !== 'it')) out.own.add(type); };
  const isUnit = (list, i) => { while (i > 0 && list[i - 1].n?.c === undefined && !list[i - 1].x) i--; return i > 0 && /^\d$/.test(textIn(list[i - 1].n)); };
  const visit = (x, isInWord = false, isLabel = false) => {
    if (!x || typeof x !== 'object') return;
    if (x.c !== undefined) { take(x, isLabel); return; }
    // the formulas in a box have lists of their own
    if (x.x) { if (textIn(x.x) === 'T') signsIn(x.x).forEach((d) => take(d, isLabel)); return; }
    if (Array.isArray(x)) {
      // ω^T − ω^0: what is taken from the first one of a letter is its last one, and nothing transposed
      const signs = x.filter((y) => y.t || textIn(y));
      signs.forEach((y, i) => { const pair = [y, signs[i + 2]].map((z) => (z?.u ? textIn(z.u) : '')); if (/^(?:T [01]|[01] T)$/.test(pair.join(' ')) && textIn(y.n) === textIn(signs[i + 2].n) && /^[+−-]$/.test(textIn(signs[i + 1]))) out.steps.add(textIn(y.n)); });
      const faces = x.map(faceIn);
      // letters of one text face side by side are a word
      x.forEach((y, i) => visit(y, /^(rm|sf|tt|bf|ti)$/.test(faces[i]) && ((faces[i - 1] === faces[i] && !x[i - 1].u && !x[i - 1].b) || (faces[i + 1] === faces[i] && !y.u && !y.b)), isLabel || isUnit(x, i)));
      return;
    }
    if (x.t && x.b && /^[α-ωϵϕϑϱ]{2,}$/u.test(textIn(x.b))) for (const c of textIn(x.b)) out.tensor.add(c);
    if (x.t === 'op' && x.b && /^n(?![\p{L}])/u.test(asText(textIn(x.b)))) addsN = true;
    if (x.b && x.n && asText(textIn(x.b)) === 'in') ofIn.add(textIn(x.n));
    if (x.b && x.n) { const sub = textIn(x.b), name = textIn(x.n); if (/^\p{L}$/u.test(sub)) out.counting.add(asText(sub)); if (/^\p{L}$/u.test(name) && /^\p{L}+$/u.test(sub)) { if (isSubWord(sub)) { out.labelled.add(name); out.wordsBelow.add(sub.normalize('NFKC')); } if (isIndexPair(sub)) out.indexed.add(name);
      if (/^[a-z]{2}$/.test(sub)) (pairs.get(name) || pairs.set(name, new Set()).get(name)).add(sub);
      // two words below a letter make it one that labels; a single index letter or a pair with a Greek one, F_{μν}, one that is a tensor
      if (/^[A-Za-z]{2,}$/.test(asText(sub)) && (isSubWord(sub) || isUprightRun(x.b))) { const w = asText(sub).normalize('NFKC'); (out.worded.get(name) || out.worded.set(name, new Set()).get(name)).add(w); }
      if (INDEX_LETTER.test(asText(sub)) || (/^\p{L}{2,}$/u.test(asText(sub)) && /\p{Script=Greek}/u.test(asText(sub)))) out.loneIndex.add(name); } else if (/^\p{L}$/u.test(name) && (isReckonedWith(sub) || /^[ijklmn]\d$/.test(asText(sub)))) out.indexed.add(name); }
    if (!x.t || !x.u) { for (const [key, y] of Object.entries(x)) if (key !== 'n' || !isInWord) visit(y, false, isLabel || key === 'b'); return; }
    const [above, below, base] = [textIn(x.u), textIn(x.b), textIn(x.n)];
    if (above === '∧') out.wedge = true;
    if (/^\(?t(\)|[+−]|$)/.test(above) && x.n?.c !== undefined) out.steps.add(base);
    if (x.n?.c !== undefined) raised.set(base, (raised.get(base) || new Set()).add(above));
    const isLimit = x.t === 'op' || /=/.test(below) || !base || /^[\u{1d538}-\u{1d56b}ℂℍℕℙℚℝℤ]/u.test(rawIn(x.n)) || (/^\d+$/.test(below) && /^[)\]}|∣]$/.test(base));
    // the inverse, the prime or the k-th one of a transpose
    if (isLimit || !/^(−|[∗*⋆†′]+|\(\p{L}\))?T$/u.test(above)) visit(x.u);
    if (!isInWord) visit(x.n, false, isLabel);
    visit(x.b, false, true);
  };
  // b^1, b^2, …, b^T: in one formula, or each in a cell of its own
  const isFirst = (all) => all.has('0') || all.has('1');
  const begun = new Map();
  const DOTS = /[…⋯⋮]|[.]{3}/;
  let dots = -1;
  formulas.forEach((list, i) => {
    raised.clear();
    [addsN, ofIn] = [false, new Set()];
    visit(list);
    // \sum_n a_i c_{in}: the i-th and the n-th, and no "in"
    if (addsN) for (const name of ofIn) out.indexed.add(name);
    const text = textIn(list);
    if (DOTS.test(text)) dots = i;
    for (const [base, all] of raised) {
      const isAlone = raised.size === 1 && all.size === 1 && text.length === base.length + [...all][0].length;
      if (all.has('T') && (isFirst(all) ? DOTS.test(text) : isAlone && dots > begun.get(base) && i - begun.get(base) <= MOST_BETWEEN)) out.steps.add(base);
      if (isAlone && isFirst(all)) begun.set(base, i);
      // 𝐱^T of a filling T, as wt(T) = 𝐱^T, the sum over T ∈ F of 𝐱^T and 𝐱^{|T|} show
      if (all.has('T') && /T∈|(?<=\p{L})\(T\)/u.test(text)) out.steps.add(base);
      if (all.has('|T|')) out.steps.add(base);
    }
  });
  // W_{hi} beside W_{xi}, W_{hf} and W_{hg} is from h to i, and no word
  const isNear = (v, w) => v !== w && (v[0] === w[0]) !== (v[1] === w[1]);
  for (const [name, all] of pairs) if ([...all].some((w) => SHORT_SUB_WORD.test(w) && [0, 1].every((k) => [...all].some((v) => !isSubWord(v) && isNear(v, w) && v[k] === w[k])))) out.indexed.add(name);
  return out;
}

/**
 * What the paper shows of the letters it raises to numbers: 'number' for one
 * with a 2 or more above it somewhere, which takes powers, and 'index' for one
 * that has a 0 or a 1 there too, τ¹ and τ². Map of "font code"; the sizes of a
 * font are told as one.
 */
function raisedIn(formulas, tensors) {
  const seen = new Map();
  const visit = (x) => {
    if (!x || typeof x !== 'object') return;
    const above = x.u?.m || (x.u?.c === undefined ? [] : [{ n: x.u }]);
    const number = above.length && above.every((d) => d.n?.c > 47 && d.n.c < 58 && !d.u && !d.b) ? above.map((d) => String.fromCharCode(d.n.c)).join('') : '';
    const name = keyOf(x.n);
    if (number && name && !(x.n.c > 47 && x.n.c < 58) && !tensors.has(name)) seen.set(letterOf(x.n), (seen.get(letterOf(x.n)) || new Set()).add(/^[01]$/.test(number) ? 'index' : 'number'));
    for (const y of Object.values(x)) visit(y);
  };
  visit(formulas);
  return new Map([...seen].map(([letter, kinds]) => [letter, kinds.has('index') ? 'index' : 'number']));
}

/** The family most Latin letters of a paper's formulas are from. */
function familyOfLetters(formulas) {
  const seen = new Map();
  const visit = (x) => {
    if (!x || typeof x !== 'object') return;
    if (x.k !== undefined && /^[A-Za-z]$/.test(String.fromCharCode(x.c))) seen.set(x.k, (seen.get(x.k) || 0) + 1);
    for (const y of Object.values(x)) visit(y);
  };
  visit(formulas);
  return [...seen].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The number of the formula in a box: copies of one box have the same. */
const copyOf = (box) => /"t":"\$","s":0,"n":(\d+)/.exec(box)?.[1];

/** An arrow as long as the words over it (\\xlongequal, \\xlongrightarrow) is built from many pieces: the one sign it is, or ''. */
function filled(x) {
  const flat = (k) => (k?.type === 'mrow' ? k.kids.flatMap(flat) : k?.type === 'mspace' ? [] : [k]);
  const kids = x?.type === 'mrow' ? flat(x) : [];
  if (kids.length < 2 || !kids.every((k) => k.type === 'mo')) return '';
  // two whole arrows, laid one over the other by hand; ↔ is made of two halves
  if (/^(⟵⟶|⟶⟵)$/.test(kids.map((k) => k.text).join(''))) return kids[0].text === '⟵' ? '⇆' : '⇄';
  const s = kids.map((k) => k.text).join('').replace(/⟶/g, '→').replace(/⟵/g, '←').replace(/⟹/g, '⇒').replace(/⟸/g, '⇐').replace(/⟷/g, '←→').replace(/⟺/g, '⇐⇒');
  // extpfeil: two arrows, one above the other, drawn end by end
  if (/^[−-]*←→[−-]*$/.test(s) && /[−-]$/.test(s) && /^[−-]/.test(s)) return '⇄';
  if (/^[−-]*→→$/.test(s)) return '⇉';
  if (/^←←[−-]*$/.test(s)) return '⇇';
  const [, left, line, right] = /^([←⇐↞↩]?)([−=]*)([→⇒↠↪]?)$/.exec(s) || [];
  if (line === undefined) return '';
  const both = { '←→': '↔', '⇐⇒': '⇔' }[left + right];
  if (left && right) return both || '';
  return left || right || (/^=+$/.test(line) ? '=' : '');
}

/** The list of a box as \rlap makes it, without the glue that takes its width back; any other list as it is. */
function lapped(list) {
  const [box, more] = list;
  const end = box?.t === 'hb' && !more ? box.l.at(-1) : null;
  if (end?.t !== 'sp' || end.w || box.l.length < 2) return list;
  return box.l.length === 2 && box.l[0].t === 'hb' ? [box.l[0]] : [{ ...box, l: box.l.slice(0, -1) }];
}

/** How many lines a box's list draws. */
/**
 * The turnstile package turnstile draws from lines, \sststile{a}{b}: one to
 * three that stand, side by side, then one or more that lie, each a step back
 * from the last, then what is below and above them. { sign, low, high } or null.
 */
const TURNSTILES = { 11: '⊢', 12: '⊨', 21: '⊩', 22: '⊫', 31: '⊪' };
function turnstileIn(box) {
  let list = box;
  while (list?.length === 1 && list[0].t === 'hb') list = list[0].l;
  const parts = (list || []).filter((x) => x.t !== '$' && !(x.t === 'sp' && !x.w));
  const isLine = (x) => x?.t === 'hb' && x.l.length === 1 && x.l[0].t === 'rule';
  const count = (at, isStep) => { let n = 0; for (let i = at; isLine(parts[i]); i += 2) { n++; if (!(parts[i + 1]?.t === 'sp' && isStep(parts[i + 1].w))) break; } return n; };
  const upright = count(0, (w) => w > 0);
  const lying = upright ? count(2 * upright - 1, (w) => w < 0) : 0;
  const rest = parts.slice(2 * (upright + lying) - 2 + 1);
  const words = rest.filter((x) => x.t === 'hb');
  const sign = TURNSTILES[`${upright}${lying}`];
  return sign && rest.length === 3 && words.length === 2 && !words.some(isLine) ? { sign, low: words[0], high: words[1], lines: upright + lying } : null;
}

/** Whether a rule by itself stands for a sign between two letters. */
const drawsSign = (x) => /^(bin|rel)$/.test(x?.t) && x.n?.m?.length === 1 && x.n.m[0].t === 'rule';
/** The same in a box, \mathbin{\rule{…}{…}}: the \centerdot of MnSymbol, where it is a small square. */
const drawsDot = (x) => /^(bin|rel)$/.test(x?.t) && x.n?.x?.length === 1 && x.n.x[0].t === 'hb' && x.n.x[0].l.length === 1 && x.n.x[0].l[0].t === 'rule';
/** An index that a rule begins: a bar before what follows, or a strut. */
const beginsWithBar = (list) => { const at = list.findIndex((y) => !SPACING.has(y.t)); return list[at]?.t === 'rule' && list.slice(at + 1).some((y) => !SPACING.has(y.t) && y.t !== 'rule'); };
const drawsBarBelow = (x) => Array.isArray(x?.b?.m) && beginsWithBar(x.b.m);
const rulesIn = (list) => list.reduce((n, x) => n + (x.t === 'rule' ? 1 : x.l ? rulesIn(x.l) : 0), 0);
/** Whether a box has a frame around one thing: two lines above and below it, and in them a box with two lines beside it, as ytableau and \fbox set them. The lines of fractions, roots, bars and words underlined are none, however many a cell has. */
const isFramed = (x) => {
  const drawn = (x.l || []).filter((y) => !SPACING.has(y.t));
  const boxes = drawn.filter((y) => y.l);
  const edges = (y) => (y.l || []).filter((z) => z.t === 'rule').length;
  if (edges(x) === 2) return boxes.length === 1 && boxes[0].t !== x.t && edges(boxes[0]) === 2;
  return !edges(x) && drawn.length === 1 && boxes.length === 1 && isFramed(boxes[0]);
};
/** An empty box with a frame, one place of a Young diagram. */
const place = () => ({ type: 'mo', text: '□' });

/** Such places side by side between upright lines, with one line above and one below (youngtab): how many; else 0. */
function placesIn(list) {
  const drawn = list.filter((x) => !SPACING.has(x.t));
  const inside = drawn.length === 3 && drawn[0].t === 'rule' && drawn[2].t === 'rule' && drawn[1].t === 'hb' && drawn[1].l.filter((x) => !SPACING.has(x.t));
  if (!inside || inside.length < 3 || inside.length % 2 === 0) return 0;
  return inside.every((x, i) => (i % 2 ? x.t === 'hb' && x.l.every((y) => SPACING.has(y.t)) : x.t === 'rule')) ? (inside.length - 1) / 2 : 0;
}

/** What stands in the squares of one row, set side by side in the same way with lines all around (\young): their boxes, for two squares or more; else null. No row of an array, whose cells have glue of their own (12, \tabskip). */
function squaresIn(list) {
  const drawn = list.filter((x) => !SPACING.has(x.t));
  if (drawn.length !== 3 || drawn[0].t !== 'rule' || drawn[2].t !== 'rule' || drawn[1].t !== 'hb' || drawn[1].l.some((x) => x.s === 12)) return null;
  const inside = drawn[1].l.filter((x) => !SPACING.has(x.t));
  return inside.length > 2 && inside.length % 2 && inside.every((x, i) => (i % 2 ? x.t === 'hb' : x.t === 'rule')) ? inside.filter((_, i) => i % 2) : null;
}
/** Whether a formula holds a drawing of squares with something in them. */
const holdsSquares = (list) => list.some((x) => (x.t === 'vb' && squaresIn(x.l)?.length > 1 && squaresIn(x.l).some((b) => b.l.some((y) => !SPACING.has(y.t)))) || [x.l, x.n?.x, x.n?.m].some((l) => l && holdsSquares(l)));

/** \rightskip, which ends each line of a paragraph, and \parfillskip before it in the last. */
const RIGHT_SKIP = 9;
const PAR_FILL = 15;

/** The lines of a paragraph in a box (\parbox, minipage) as one list, words that TeX parted made whole; null when they are not of one. */
function linesOf(boxes) {
  const isLine = (x) => x.t === 'hb' && x.l.at(-1)?.t === 'sp' && x.l.at(-1).s === RIGHT_SKIP;
  if (!boxes.length || !boxes.every(isLine)) return null;
  return boxes.flatMap(({ l }) => {
    const line = l.slice(0, -1);
    const last = line.findLastIndex((x) => x.c !== undefined || !['kern', 'disc', 'lit'].includes(x.t));
    return [...(line[last]?.h ? line.slice(0, last) : [...line, { t: 'sp', w: 200000, s: 0 }]), { t: 'end', isParagraph: line.some((x) => x.t === 'sp' && x.s === PAR_FILL) }];
  });
}

const isValueStart = (x) => !!x && (x.type !== 'mo' || /^[([{⟨∇∂∑∏∫]$/.test(x.text));
/** ⫴u⫴ of \interleave is a norm, and P ⫴ Q two processes side by side: of an even number of them the first or the last has nothing beside it that it could join. */
function normsOfThree(list) {
  const at = list.flatMap((x, i) => ((x.base || x).text === '⫴' ? [i] : []));
  if (!at.length || at.length % 2 || list[at[0]].base) return list;
  const isBlank = (x) => x.type === 'mspace';
  const [before, behind] = [list.slice(0, at[0]).findLast((x) => !isBlank(x)), list.slice(at.at(-1) + 1).find((x) => !isBlank(x))];
  if (before && !before.operator && (before.type !== 'mo' || /^[)\]}⟩!′]$/.test(before.text)) && behind && (behind.type !== 'mo' || /^[([{⟨]$/.test(behind.text))) return list;
  return list.map((x, i) => (!at.includes(i) ? x : x.base ? { ...x, base: { ...x.base, text: '⦀' } } : { ...x, text: '⦀' }));
}

/** ||x|| typed with four strokes is the norm of x, and p||q has one double stroke; in |a||b| two values stand side by side, and in x | |x| > 1 the first parts a condition, as the last does in |x| \mid x ∈ A and |x|\,|\,x ∈ A. */
function joinBars(list) {
  const isBar = (x) => x?.type === 'mo' && x.text === '|';
  const strokes = (x) => isBar(x?.base || x);
  /** Whether the stroke `b` stands close behind the stroke `a`, both signs of one kind. */
  const adjoins = (a, b) => strokes(a) && strokes(b) && !b.isApart && !a.parts === !b.parts;
  /** The numbers of strokes that stand together from `i` on, up to the end of the brackets around. */
  // the \mid of a condition is no stroke of a norm that is typed with bars: E[||X|| ∣ F]
  const hasFences = list.some((x) => strokes(x) && (x.base || x).role !== 'rel');
  const runsFrom = (i) => {
    const runs = [];
    for (let depth = 0; i < list.length; i++) {
      const sign = (list[i].base || list[i]).text;
      if (/^[([{⟨]$/.test(sign)) depth++; else if (/^[)\]}⟩]$/.test(sign) && --depth < 0) break;
      if (depth || !strokes(list[i]) || (hasFences && (list[i].base || list[i]).role === 'rel')) continue;
      if (runs.length && adjoins(list[i - 1], list[i])) runs[runs.length - 1]++; else runs.push(1);
    }
    return runs;
  };
  const isOdd = (runs) => runs.filter((n) => n % 2).length % 2 === 1;
  const out = [];
  /** Whether a single stroke before the last is open, back to the bracket around, and no double one. */
  const endsOne = () => {
    let [n, twos] = [0, 0];
    for (let k = out.length - 2, depth = 0; k >= 0 && out.length - k < 200; k--) {
      const sign = (out[k].base || out[k]).text;
      if (/^[)\]}⟩]$/.test(sign)) depth++; else if (/^[([{⟨]$/.test(sign) && --depth < 0) break;
      if (depth) continue;
      if (strokes(out[k])) n++; else if (sign === '‖') twos++;
    }
    return n % 2 === 1 && twos % 2 === 0;
  };
  // for each bracket that is open, whether a single stroke is
  const open = [false];
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    out.push(x);
    if (/^[([{⟨]$/.test(x.text)) open.push(false);
    else if (open.length > 1 && /^[)\]}⟩]$/.test((x.base || x).text)) open.pop();
    if (!strokes(x)) continue;
    const next = list[i + 1];
    // |||u|||: three on both sides with none between them are a sign of their own
    const isTriple = isBar(x) && !open.at(-1) && (() => { const [here, other] = runsFrom(i); return here === 3 && (other === 3 || out.filter((y) => (y.base || y).text === '⦀').length % 2 === 1); })();
    if (isTriple) {
      const last = list[i + 2];
      out[out.length - 1] = last.base ? { ...last, base: { ...last.base, text: '⦀' } } : { ...last, text: '⦀' };
      i += 2;
      continue;
    }
    if (!open.at(-1) && isBar(x)) {
      const [here, ...others] = runsFrom(i);
      if (here % 2 ? isOdd([here, ...others]) : isOdd(others)) continue;
      // ||a+b|^p - c| and ||x|-|y||: what no double stroke ends, or a single one ends first, is a value in a value
      const isEnd = (y) => !!y && (y.type !== 'mo' || /^[)\]}⟩|∞!′]$/.test(y.text));
      const before = out.at(-2);
      // E[|x| | A]: the first of the two ends |x|
      if (here === 2 && !others.length && isEnd(before) && !strokes(before) && endsOne()) continue;
      if (here === 2 && (x.isApart || !isEnd(before))) {
        const k = list.findIndex((y, n) => n > i + 1 && strokes(y));
        if ((others.length > 1 && !others.some((n) => n > 1)) || (k > 0 && !strokes(list[k + 1]) && others.length > 1 && isEnd(list[k - 1]) && (list[k].base || !isValueStart(list[k + 1])))) continue;
      } else if (here === 2 && !isValueStart(list[i + 2]) && out.some((y) => y !== x && strokes(y)) && !out.some((y) => (y.base || y).text === '‖')) continue;
    }
    if (open.at(-1) || !isBar(x) || !adjoins(x, next)) { open[open.length - 1] = !open.at(-1); continue; }
    out[out.length - 1] = next.base ? { ...next, base: { ...next.base, text: '‖' } } : { ...next, text: '‖' };
    i++;
  }
  return out;
}

/** s.t. and w.r.t., typed upright in a formula, are words and no product of letters. */
function joinInitials(list) {
  const isLetter = (x) => x?.type === 'mi' && x.upright && !x.operator && /^[a-z]$/.test(x.text);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    let j = i;
    while (isLetter(list[j]) && isMark(list[j + 1], '.')) j += 2;
    if (j - i < 4) { out.push(list[i]); continue; }
    out.push({ type: 'mtext', text: list.slice(i, j).map((x) => x.text).join('') });
    i = j - 1;
  }
  return out;
}

/** Capitals typed upright without a group of their own, \rm SNR^2: the script is that of the abbreviation, not of its last letter. CO₂ is none. */
function joinAbbreviations(out, isName = () => false) {
  const capitals = (x) => (x?.type === 'mi' && x.upright && x.face === 'rm' && !x.operator && /^[A-Z]+$/.test(x.text) ? x.text : '');
  for (let i = 1; i < out.length; i++) {
    const x = out[i];
    if (!/^m(sub|sup|subsup)$/.test(x.type) || x.parted || capitals(x.base).length !== 1) continue;
    let from = i;
    while (capitals(out[from - 1]) && !(from < i && out[from].parted)) from--;
    const text = out.slice(from, i).map(capitals).join('') + x.base.text;
    // \mathrm{BL^t}: two of them where the paper has them so, or in its words
    if ((text.length < 3 || ELEMENTS.test(text)) && !(text.length > 1 && isName(text))) continue;
    x.base = { ...x.base, text };
    out.splice(from, i - from);
    i = from;
  }
  return out;
}

/** What \fbox and \boxed draw a frame around, with nothing else beside it; else null. */
function inFrame(list) {
  const shown = (l) => l.filter((x) => !SPACING.has(x.t));
  const between = (l) => (l.length === 3 && l[0].t === 'rule' && l[2].t === 'rule' ? l[1] : null);
  let box = shown(list);
  while (box.length === 1 && box[0].t === 'hb') box = shown(box[0].l);
  // package xcolor sets what the frame holds first, steps back and draws the frame over it
  let back = list;
  while (back.length === 1 && back[0].t === 'hb') back = back[0].l;
  if (back.length === 3 && back[0].t === 'hb' && back[1].t === 'kern' && back[1].w < 0 && back[2].t === 'hb') {
    const drawn = shown(back[2].l);
    const sides = drawn.length === 1 && drawn[0].t === 'vb' ? between(shown(drawn[0].l)) : null;
    if (sides?.t === 'hb' && shown(sides.l).length === 2 && shown(sides.l).every((x) => x.t === 'rule')) {
      let held = back[0];
      for (let only; (only = shown(held.l)).length === 1 && /^[hv]b$/.test(only[0].t);) [held] = only;
      return held;
    }
  }
  const row = box.length === 1 && box[0].t === 'vb' ? between(shown(box[0].l)) : null;
  const held = row?.t === 'hb' ? between(shown(row.l)) : null;
  return held?.t === 'vb' || held?.t === 'hb' ? held : null;
}

/** Whether a box is an empty square drawn with four lines, as amsthm ends a proof. */
function isFrame(list) {
  const shown = (l) => l.filter((x) => !SPACING.has(x.t));
  let sides = shown(list);
  while (sides.length === 1 && sides[0].t === 'hb') sides = shown(sides[0].l);
  if (sides.length !== 3 || sides[0].t !== 'rule' || sides[1].t !== 'vb' || sides[2].t !== 'rule') return false;
  const between = shown(sides[1].l);
  return between.length === 2 && between.every((x) => x.t === 'rule');
}

/** The accent of an accented letter inside another accent, as amsmath leaves it: over an empty box, for it sets the letter itself behind the whole. */
const overNothing = (x) => {
  if (!x || typeof x !== 'object') return null;
  if (x.t === 'acc' && x.n?.m?.length === 2 && x.n.m[0].n?.x?.length === 1 && x.n.m[0].n.x[0].l?.length === 0 && x.n.m[1].t === 'kern') return x;
  for (const y of Array.isArray(x) ? x : [x.n?.m, x.u?.m, x.b?.m]) { const found = overNothing(y); if (found) return found; }
  return null;
};
/** What amsmath tried out for such letters: the letter, nothing, and the sign that tells how far accents lean. */
const nucleiIn = (formulas) => new Set(formulas.filter((l) => l.length > 3 && l[0].t === 'style' && l.at(-2).n?.m?.length === 0 && l.at(-1).n?.c !== undefined).map((l) => JSON.stringify(l.slice(1, -2))));
/** A blank in braces of its own, g{\,}cm, parts its neighbours as the blank does. */
const withBareGaps = (list) => list.map((x) => (x.t === 'ord' && !x.u && !x.b && x.n?.m?.length === 1 && x.n.m[0].t === 'sp' && x.n.m[0].w > 0 ? x.n.m[0] : x));
/** How many items each accent has taken in: the list of a cell is read more than once, and the record keeps what nested() put there. */
const takenIn = new WeakMap();
/** `list` with those letters back below their accents; `nuclei`: nucleiIn() of the document, as JSON. */
function nested(list, nuclei) {
  if (!nuclei?.size || !list.some((x) => x.t === 'ch')) return list;
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    const [whole, kern] = x.t === 'ch' && x.l.length === 2 ? x.l : [];
    if (takenIn.has(x)) { out.push(whole); i += takenIn.get(x); continue; }
    const empty = whole?.t === 'acc' && kern.t === 'kern' && kern.w < 0 && overNothing(whole);
    let n = empty ? list.length - i - 1 : 0;
    while (n && !nuclei.has(JSON.stringify(list.slice(i + 1, i + 1 + n)))) n--;
    if (!n) { out.push(x); continue; }
    empty.n = { m: list.slice(i + 1, i + 1 + n) };
    takenIn.set(x, n);
    out.push(whole);
    i += n;
  }
  return out;
}

/** A character that a virtual font, as those of package ae, draws from an accent and a letter. */
const whole = (text) => { const [a, b, more] = text; return (b && !more && (accentedLetter(a, b) || accentedLetter(b, a))) || text; };

/** Whether a font of script letters is that of \\mathcal, and none of a \\mathscr. */
const isCalligraphic = (font = '') => /^(cmsy|cmbsy|m?lmb?sy|oasy|(ntx|zpl|tx|px|jkpl?)b?sy(?!d))/i.test(font);

const isBoldLetter = (text) => text === BOLD_ELL || /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d5d4}-\u{1d607}\u{1d63c}-\u{1d66f}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d7c9}]$/u.test(text || '');

/** Several lines in one column and nothing else, as an array in a cell of another has them. */
function isColumnOfRows(x) {
  if (x?.type === 'mtable') return x.rows.length > 1 && x.rows.every((r) => r.length === 1);
  const kids = x?.type === 'mrow' ? x.kids.filter((k) => k.type !== 'mspace' && !(k.type === 'mtext' && !k.text.trim())) : [];
  return kids.length === 1 && isColumnOfRows(kids[0]);
}

/** Whether the sign at `i` is the d of an integral before it, ∫ f dt r_k: the letter behind it is what the integral goes over and begins no name. */
const isOfIntegral = (list, i) => list[i]?.type === 'mi' && list[i].text.normalize('NFKC') === 'd' && list.slice(0, i).some((x) => /^[∫∬∭∮]$/.test((/^m(?:sub|sup|subsup|under|over|underover)$/.test(x.type) ? x.base : x)?.text || ''));

/** A bracket drawn of a line between two short strokes. */
function isBracket(x) {
  const parts = (x.l || []).filter((y) => y.t !== 'kern' && !(y.t === 'sp' && y.s < 100));
  if (parts.length === 1 && parts[0].t === 'hb') return isBracket(parts[0]);
  return parts.length === 3 && parts[0].t === 'rule' && parts[1].t === 'sp' && parts[2].t === 'rule';
}

/** The same in English: between two gaps, and at the start of a row before one. */
const ENGLISH_BETWEEN_GAPS = /^(?:if|on|for|all|any|and|or|where|when|whenever|with|otherwise|else|then|such|that|is|in|as|by|but|not|some|every|each|only|while|whose|which|are)$/;
const ENGLISH_AT_START = /^(?:if|for|where|when|whenever|with|and|otherwise|else|then|such)$/;
const ABBREVIATED = /^(?:s\.t\.|i\.e\.|e\.g\.|w\.r\.t\.|w\.l\.o\.g\.|[oO]\.[wW]\.)/;
/** Small words an author types in a formula without \text, in the languages the writer has words of. */
const BETWEEN_GAPS = /^(?:si|se|et|ou|con|com|mit|pour|avec|dans|sur|par|para|por|per|wenn|falls|und|oder|sonst|sinon|donde|onde|dove|cuando|quando|quand|todo|toda|todos|tout|alle|ogni|cada|sobre)$/;

class MathList {
  /**
   * `fonts`: id -> TFM name; `told(font, code)`: what the engine says a
   * character means; `meaning(font, code)`: the same, or what the PDF says;
   * `formula(moment)`: the element of a formula inside a box.
   */
  constructor({ fonts, told, meaning, formula, formulas = [], isWord = () => false, hasWord = () => false, isShortName = () => false, isOfPlaces = () => false, isNameBelow = () => false, isBoldName = () => false, isScriptName = () => false, isBoardName = () => false, isBoardPair = () => false, isFacedName = () => false, isBegunInScript = () => false, isCalled = () => false, isBoldProduct = () => false, isSquareInBold = () => false, isElement = () => false, isBehindLetter = () => false, isFactorWith = () => false, countsBoth = () => false, arePlaces = () => false, isAbroad = () => false, isOrdinal = () => false, isGiven = () => false, typesPart = () => true, setsApart = () => false, hasUnits = false, hasSpheres = false, isSans = false }) {
    Object.assign(this, { fonts, told, meaning, formula, isWord, hasWord, isShortName, isOfPlaces, isNameBelow, isBoldName, isScriptName, isBoardName, isBoardPair, isFacedName, isBegunInScript, isCalled, isBoldProduct, isSquareInBold, isElement, isBehindLetter, isFactorWith, countsBoth, arePlaces, isAbroad, isOrdinal, isGiven, typesPart, setsApart, hasUnits });
    // a text italic font marks a word only where the paper sets its other variables in a math font: not in one (sfmath) whose every letter is a text font
    this.hasMathItalic = Object.values(fonts || {}).some((f) => faceOf(f) === 'it');
    this.looked = new Map();
    // runs of letters in the source of the formula at hand
    this.typed = [];
    this.typedPhrases = new Map();
    // ℝ^{21} beside ℝ^{42} is a space of so many dimensions
    this.tensors = new Set([...gathered('tensorsIn', () => tensorsIn(formulas), () => tensorsIn([]))].filter((key) => { const [f, c] = key.split(' ').map(Number); return !/^[\u{1d538}-\u{1d56b}ℂℍℕℙℚℝℤ]$/u.test(this.char({ f, c }).text); }));
    this.raised = gathered('raisedIn', () => raisedIn(formulas, this.tensors), () => raisedIn([], this.tensors));
    /** The family of the variables. */
    this.variables = isSans ? gathered('familyOfLetters', () => familyOfLetters(formulas), () => 1) : 1;
    this.letters = Object.assign(gathered('lettersIn', () => lettersIn(formulas, (d) => this.letter(d), this.isWord), () => lettersIn([])), { hasSpheres });
    this.nuclei = gathered('nucleiIn', () => nucleiIn(formulas), () => new Set());
    /** Whether a thin space stands before the atom at hand; in the name of an operator, as lim sup, it parts nothing. */
    this.parted = false;
    this.naming = false;
    /** The lists that are being read. */
    this.open = new Set();
    /** Characters met that nobody knows: Set of "font code". */
    this.unknown = new Set();
    /** Whether limits stand above and below: in the style of displays. */
    this.display = false;
    /** What the formula shows beside characters: `lines`, whether something is drawn; `rules`, those no fraction, root or bar explains. */
    this.shown = { lines: false, rules: [] };
    /** How many lines cross something out. */
    this.crossed = 0;
    /** The words for a drawing of `rules`, or for the next one of strokes; '' for none. */
    this.sayDrawing = () => '';
  }

  char({ c: code, f, k: family, L: large }) {
    const told = family === undefined && this.told(f, code);
    if (told) return unicodeChar(whole(told), this.fonts[f]);
    const x = mathChar({ font: this.fonts[f] || '', code, family, large }, this.meaning(f, code));
    // the ends of a tall brace, which TeX puts together itself, are \lgroup and \rgroup in a formula
    if (family === undefined && x.text?.length === 2) x.text = whole(x.text);
    return /^[⎩⎭]$/.test(x.text) ? { ...x, text: x.text === '⎩' ? '⟮' : '⟯' } : x;
  }

  /** The character of a delimiter. Knuth took ends of braces for \lmoustache and \rmoustache too. */
  delimiter(n) {
    const { text } = this.char(n);
    const isUnicode = n.k === undefined && this.told(n.f, n.c);
    if (!isUnicode && /^[⏞⏟⎝⎠]$/.test(text)) return n.c % 2 ? '⎱' : '⎰';
    if (!text) this.unknown.add(`${n.f} ${n.c}`);
    return text || UNKNOWN;
  }

  /** char(), for what looks through all formulas and changes nothing: each character is looked up once. */
  look(n) {
    const key = `${n.f} ${n.c} ${n.k} ${n.L}`;
    let found = this.looked.get(key);
    if (!found) this.looked.set(key, found = this.char(n));
    return found;
  }

  /** Visits the characters of formulas as they are in the record. */
  eachChar(formulas, visit) {
    if (!formulas || typeof formulas !== 'object') return;
    if (formulas.c !== undefined && formulas.f !== undefined) visit(formulas);
    else for (const x of Object.values(formulas)) this.eachChar(x, visit);
  }

  /** The different characters of formulas: [{ text, face, font }]. */
  signsOf(formulas) {
    const signs = new Map();
    this.eachChar(formulas, (n) => { const sign = this.look(n); if (!signs.has(sign)) signs.set(sign, { text: sign.text, face: sign.face, font: this.fonts[n.f] }); });
    return [...signs.values()];
  }

  /** The letters of all formulas that stand in them in another face than bold; null where one of them stands in both, as then "bold" is said of every bold letter. */
  notInBold(formulas) {
    const letters = new Set();
    const bold = new Set();
    const faceOf = (x) => { const one = x?.n?.c === undefined ? null : this.look(x.n); return one && /^\p{L}$/u.test(one.text) && /^(rm|sf|tt|ti)$/.test(one.face) ? one.face : ''; };
    const visit = (x) => {
      if (!x || typeof x !== 'object') return;
      // the A of \mathrm{Avg} and of the words in a box is no letter of the paper's
      if (Array.isArray(x)) {
        const faces = x.map(faceOf);
        // three bold letters in a row may be a word
        const isBolds = x.map((y) => y?.n?.c !== undefined && isBoldLetter(this.look(y.n).text));
        x.forEach((y, i) => { if (isBolds[i] && [i - 2, i - 1, i].some((from) => isBolds[from] && isBolds[from + 1] && isBolds[from + 2])) { visit(y.u); visit(y.b); return; } if (y?.c !== undefined && y.f !== undefined) return; if (faces[i] && (faces[i - 1] === faces[i] || faces[i + 1] === faces[i])) { visit(y.u); visit(y.b); } else visit(y); });
      } else if (x.c !== undefined && x.f !== undefined) {
        const { text } = this.look(x);
        // ϕ is the other form of φ
        if (text && (text === 'ℓ' || text.normalize('NFKC') === text || /^[ϑϒϕϖϰϱϵϴ]$/.test(text))) letters.add(plainLetter(text));
        else if (isBoldLetter(text)) bold.add(plainLetter(text));
      } else Object.values(x).forEach(visit);
    };
    visit(formulas);
    return [...bold].some((letter) => letters.has(letter)) ? null : letters;
  }

  /** The script letters among all signs of the formulas that stand in two alphabets, \mathcal and \mathscr: they are two things. */
  inTwoScripts(signs) {
    const found = { true: new Set(), false: new Set() };
    for (const { text, face, font } of signs) if (face === 'cal' && /^\p{L}$/u.test(text)) found[isCalligraphic(font)].add(text);
    return new Set([...found.true].filter((c) => found.false.has(c)));
  }

  /** The words for a letter whose weight or alphabet of script tells it from another one of the paper, or nothing. */
  saidOfScript(text, face, font) {
    const bold = /^(cal|frak)$/.test(face) && this.twoWeights?.has(text) && BOLD_LETTERS.test(font);
    const calligraphic = face === 'cal' && this.twoScripts?.has(text) && isCalligraphic(font);
    if (!bold && !calligraphic) return {};
    const said = calligraphic ? `calligraphic ${wordOf(text).replace(/^script /, '')}` : wordOf(text);
    return { said: bold ? `bold ${said}` : said };
  }

  /** The fraktur and script letters among them that stand in bold and not in bold as well. */
  inTwoWeights(signs) {
    const found = { true: new Set(), false: new Set() };
    for (const { text, face, font } of signs) if (/^(cal|frak)$/.test(face) && /^\p{L}$/u.test(text)) found[BOLD_LETTERS.test(font || '')].add(text);
    return new Set([...found.true].filter((c) => found.false.has(c)));
  }

  /** The sans serif letters of all formulas that stand in italics as well: S and 𝖲 are two things. */
  inTwoFaces(formulas) {
    const faces = { sf: new Set(), tt: new Set(), it: new Set() };
    for (const formula of formulas) {
      const own = [];
      this.eachChar(formula, (n) => { const x = this.look(n); if (/^\p{L}$/u.test(x.text)) own.push(x); });
      // an address is typed in formulas too, and all of it in typewriter type
      const isTyped = own.filter(({ face }) => face === 'tt').length > 0.7 * own.length && own.length > 3;
      for (const { text, face } of own) if (faces[face] && !(isTyped && face === 'tt')) faces[face].add(text);
    }
    return [...faces.sf, ...faces.tt].filter((c) => faces.it.has(asText(c)));
  }

  /** The sign a character shows, which \rotatebox{180} or \scalebox{1}[-1] may have set upside down. */
  upend(char, text) { return text && (this.upended?.has(char) || this.turned?.get(char) === 180) ? overturned(text) : text; }

  /** The character of a \mathaccent. */
  accent({ c: code, f, k: family }) {
    const told = family === undefined && this.told(f, code);
    const text = accentOf({ font: this.fonts[f] || '', code, family }, this.meaning(f, code), told);
    if (text) return text;
    this.unknown.add(`${f} ${code}`);
    return UNKNOWN;
  }

  field(f) {
    if (!f) return null;
    if (f.c !== undefined) return this.atom(f, 'ord');
    if (!f.m) {
      if (isUnderscore(f.x)) { this.shown.rules.shift(); return { type: 'mi', text: '_', said: 'underscore', upright: true }; }
      const x = this.box(f.x);
      if (x?.type === 'mtext' && x.text.trim() === '_') return { type: 'mi', text: '_', said: 'underscore', upright: true }; // a letter in newer fonts
      return isEmpty(x) || (x.type === 'mtext' && !x.text.trim()) ? this.drawing(f.x) || x : x;
    }
    if (this.isDoubledOne(f.m)) return { type: 'mi', text: '𝟙', upright: true };
    const list = this.list(f.m);
    // 16{,}384: in braces of its own a comma is no sign of a list
    if (f.m.length === 1 && isMark(list[0], ',')) return { ...list[0], isInNumber: true };
    // three boxes with a dot, the highest of them in a box with a space above it
    const boxes = f.m.filter((x) => x.n?.x);
    if (list.length === 3 && boxes.length === 3 && list.every(isDot)) return { type: 'mo', text: boxes[2].n.x[0]?.t === 'vb' ? '⋰' : '⋱' };
    // \tensor of REVTeX: a box with the letter and one with the arrow, set over each other
    if (list.length === 2 && boxes.length === 2 && f.m.every((x) => x.t === 'sp' || (x.n?.x && !x.u && !x.b)) && list[1].type === 'mo' && /^[→←↔⟶⟵⟷]$/.test(list[1].text)) return { type: 'mover', base: list[0], script: { type: 'mo', text: list[1].text, accent: true }, accent: true };
    // \binom of amsmath with LuaTeX: its parentheses are boxes beside the fraction, all in one group
    if (list.length === 3 && list[1].type === 'mfrac' && !list[1].bar && list[0].fence && list[2].fence) return { type: 'mrow', fenced: true, kids: list };
    const isProduct = list.length > 2 && list.every((x) => (x.base || x).face === 'bf') && this.isBoldProduct(list.map((x) => asText((x.base || x).text || ' ')).join(''));
    return row(withNames(this.phrase(isProduct ? list : asWord(list, f.m.some((x) => x.t === 'sp' && x.w < 0)))));
  }

  /**
   * A character of a formula with its face and family. With package sfmath,
   * where every variable is sans serif, the face of one says nothing: it is
   * that of any other paper. \mathsf has a family of its own.
   */
  letter(char) {
    const { text, face } = this.char(char);
    // a Unicode font has all its letters in one family: there the character is that of a variable
    if (char.k === undefined && face === 'it') return { text, face, k: 1 };
    if (char.k !== this.variables) return { text, face, k: char.k };
    return face === 'sf' && /^\p{L}$/u.test(text) ? { text: asText(text), face: 'it', k: 1 } : { text, face, k: 1 };
  }

  atom(char, role) {
    const { text, face, k } = this.letter(char);
    // \mathbb{1}: AMS's font, and those laid out like it, have a relation in the digit's place, and an ordinary sign there is meant as the digit
    if (role === 'ord' && char.c >= 48 && char.c < 58 && /^(msbm|(tx|px|jkp)syb|ntxsym)/.test(this.fonts[char.f])) return { type: 'mi', text: String.fromCodePoint(0x1d7d8 + char.c - 48), upright: true };
    // what the font has no sign for leaves nothing on the page
    if (!text && this.isPrinted && !this.isPrinted(char)) return { type: 'mrow', kids: [] };
    if (!text) { this.unknown.add(`${char.f} ${char.c}`); return { type: 'mo', text: UNKNOWN }; }
    const turn = this.turned?.get(char);
    if (turn && !/[\p{L}\p{N}]/u.test(text)) return turnedSign(text, turn, role);
    if (this.upend(char, text) !== text) return { type: 'mo', text: this.upend(char, text), role };
    if (role !== 'ord' && role !== 'inner') return { type: 'mo', text: role === 'bin' && text === '\\' ? '∖' : text, role };
    // no other alphabet: a number in typewriter type is a number, and nobody wants to hear the type of each digit
    if ((face === 'tt' || face === 'sf') && /^\p{Nd}$/u.test(text)) return { type: 'mn', text: asText(text) };
    if (/^[0-9]$/.test(text) || ((face === 'rm' || face === 'bf') && /^\p{Nd}$/u.test(text))) return { type: 'mn', text };
    // \Re and \Im are signs of the font of symbols, \mathfrak{R} a letter
    // an R of any alphabet is typed as one, and where a font of all signs has one ℜ for both, only \Re is a part
    const isTypedLetter = char.c === (text === 'ℜ' ? 0x52 : 0x49) || (char.c > 0xff && !this.typesPart(text === 'ℜ' ? 'Re' : 'Im'));
    if (/^[ℜℑ]$/.test(text) && face !== 'frak' && !isTypedLetter && !FRAKTUR.test(this.fonts[char.f])) return { type: 'mi', text, isPartOf: text === 'ℜ' ? 'the real part of' : 'the imaginary part of' };
    const strangeFont = /^[A-Z]$/.test(text) && this.fonts[char.f] && !hasKnownFace(this.fonts[char.f]) ? this.fonts[char.f] : undefined;
    if (/^\p{L}\p{M}?$/u.test(text) || /^[∞∅ℏ∂∇℘]$/u.test(text)) return { type: 'mi', text, upright: face === 'rm', face: typeOf({ k }, face), ...(strangeFont && { strangeFont }), ...this.saidOfScript(text, face, this.fonts[char.f] || ''), ...(this.mirrored?.get(char) && { said: `mirrored ${wordOf(text)}` }) };
    if (/^\p{L}+( \p{L}+)*$/u.test(text)) return { type: 'mi', text, upright: true };
    // the 𝟙 of \mathds is a number in another face, and no sign
    if (/^[\u{1d7d8}-\u{1d7e1}]$/u.test(text)) return { type: 'mi', text, upright: true };
    return { type: 'mo', text };
  }

  /** The one character of a box or two in one another, as TeX puts an accent over a letter. */
  accentIn(x) {
    while (x?.t === 'hb') {
      const inside = x.l.filter((y) => !SPACING.has(y.t));
      if (inside.length !== 1) return '';
      [x] = inside;
    }
    return x?.c !== undefined ? this.char(x).text : '';
  }

  /** The words and formulas of a box's list. */
  words(list) {
    /** What was there where the last line of a paragraph began. */
    let begun = null;
    const out = [];
    let text = '';
    /** Whether all letters of it are bold. */
    let isInBold = true;
    /** Whether a wide space parts what comes from the formula before it, as the premises of a rule. */
    let apart = false;
    const told = new Set();
    const textAt = (k) => (list[k]?.c === undefined ? '' : asText(this.char(list[k]).text));
    const isComma = (k) => textAt(k) === ',';
    /** The one letter of a \textsf{X} that has an X in italics beside it: it is a letter then, and no word. */
    let lone = null;
    const flush = () => { if (lone && text === asText(lone)) out.push({ type: 'mi', text: lone, upright: true }); else if (text) out.push({ type: 'mtext', text: text.replace(/\u0337([lL])/g, (_, l) => (l === 'l' ? 'ł' : 'Ł')).replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC')), ...(isInBold && { isInBold }) }); text = ''; isInBold = true; lone = null; };
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      if (x.t === 'end') {
        if (x.isParagraph && i + 1 < list.length) { flush(); out.push({ type: 'mspace' }); }
        begun = { at: out.length, text };
        continue;
      }
      if (x.t === '$' && x.s % 2 === 1) {
        // TeX drops the begin of a formula that stands first in a line
        text = begun?.text || '';
        out.splice(begun?.at || 0);
        flush();
        const inner = begun && this.formula(x.n);
        if (!isEmpty(inner)) out.push(inner);
        continue;
      }
      if (isUnderCopy(x, list[i + 1])) continue;
      const low = lowMark(x, list[i + 1], list[i + 2]);
      if (low && OPENING[this.char(low).text]) { text += OPENING[this.char(low).text]; i += 2; continue; }
      // ,,rund`` as many type it, which an old font leaves two commas
      if (isComma(i) && isComma(i + 1) && /(?:^|[\s(])$/.test(text) && /^\p{L}$/u.test(textAt(i + 2)) && list.some((_, k) => k > i + 2 && /^[“”]$/.test(textAt(k)))) { text += '„'; i++; continue; }
      if (isUnderscore([x]) || isLowRule(x, list[i - 1])) { this.shown.rules.shift(); text = `${text.trimEnd()}_`; continue; }
      const next = list[i + 1]?.t === 'kern' ? i + 2 : i + 1;
      const accent = list[next]?.c !== undefined ? this.accentIn(x) : '';
      // without the kern of \accent, ~ and its like stand for themselves
      const letter = accent && (next > i + 1 || accent > '~') ? accentedLetter(accent, this.char(list[next]).text) : '';
      if (x.c !== undefined && this.char(x).face !== 'bf') isInBold = false;
      if (x.c !== undefined && !text && this.twoFaces?.has(this.char(x).text)) lone = this.char(x).text;
      // I\\kern-.15em P was the double-stroked P of old
      const [step, stroked] = [list[i + 1], list[i + 2]];
      if (x.c !== undefined && !text && /^(?:kern|sp|glue)$/.test(step?.t || '') && step.w < 0 && stroked?.c !== undefined && this.char(x).text === 'I' && /^[BDEFHKLMNPR]$/.test(this.char(stroked).text) && !(list[i + 3]?.c !== undefined)) { flush(); out.push({ type: 'mi', text: inAlphabet(this.char(stroked).text, 'bb'), upright: true }); i += 2; continue; }
      if (letter) { text += letter; i = next; } else if (x.c !== undefined) text += STROKES.test(this.fonts[x.f]) ? '' : asText(this.char(x).text);
      else if (x.t === '$' && x.s % 2 === 0) {
        // LuaTeX gives an empty formula, which the end of a cell may hold, the number of the one before it
        if (told.has(x.n) && list[i + 1]?.t === '$') { i++; continue; }
        told.add(x.n);
        const inner = this.formula(x.n);
        // an own \\not: a slash a little to the right, in a box of no width before the sign
        if (inner?.text === '/' && list.length === 5 && !i && list[1].t === 'kern' && list[1].w > 0 && list[3].t === '$' && list[4].t === 'sp' && !list[4].w) return [{ type: 'mo', text: STROKE }];
        while (i + 1 < list.length && list[i + 1].t !== '$') i++;
        i++;
        const first = inner?.type === 'mrow' && !inner.fenced && inner.kids[1]?.type === 'mo' ? inner.kids[0] : inner;
        const word = isLoose(first) && /[^\s([]+$/.exec(text);
        // \text{the C$_\alpha$ atoms}
        if (word) { text = text.slice(0, word.index); first.base = { type: 'mtext', text: word[0] }; }
        if (!isEmpty(inner)) { flush(); if (apart) out.push({ type: 'mspace' }); apart = false; out.push(inner); }
      } else if (x.t === 'said') { flush(); out.push(x.tree || (x.sign ? { type: 'mo', text: x.sign, role: 'rel' } : { type: 'mtext', text: x.text })); } else if (x.t === 'sp') { if (x.w > WIDE && !text && out.length) apart = true; else if (x.w > 100000) text += ' '; } else if (x.t === 'kern' && x.w > THIN && /[\p{L}\d]$/u.test(text) && !/\d$/.test(text)) text += ' '; else if (x.t === 'hb' || x.t === 'vb') {
        const inner = this.box([x]);
        if (isEmpty(inner)) continue;
        flush();
        if (apart) out.push({ type: 'mspace' });
        apart = false;
        // xfrac: numerator, slash and denominator in boxes moved up to each other
        const moved = (k) => list[k]?.t === '$' && list[k + 1]?.t === 'sp' && list[k + 1].w < 0 && list[k + 2]?.t === '$';
        if (signOf(inner) === '/' && moved(i - 3) && moved(i + 1) && list[i + 4]?.t === 'hb' && out.length) {
          out.push({ type: 'mfrac', top: out.pop(), bottom: this.box([list[i + 4]]) || empty(), bar: true });
          i += 4;
          continue;
        }
        // \slashed: a slash moved over what follows
        const [left, right] = [list[i - 1], list[i + 1]];
        // package slashed centres it in a box of its own, between glue
        const isCentred = list.length === 5 && i === 2 && left.t === 'kern' && list[0].t === 'sp' && list[4].t === 'sp';
        const over = inner?.text === '/' && (left?.w > 0 || isCentred) && right?.t === 'kern' && right.w === (-left.w || 0);
        out.push(over ? { type: 'mo', text: STROKE } : inner);
      }
    }
    flush();
    return joinPairs(out);
  }

  /** A list with each 1\!\!1_A as one sign with what stands at the second 1. */
  withDoubledOnes(list) {
    const isOne = (x) => x?.t === 'ord' && x.n?.c === 49 && !x.u && !x.b;
    if (!list?.some((x, i) => isOne(x) && /^(?:sp|kern)$/.test(list[i + 1]?.t))) return list;
    const out = [];
    for (let i = 0; i < list.length; i++) {
      let to = i + 1;
      while (isOne(list[i]) && /^(?:sp|kern)$/.test(list[to]?.t)) to++;
      const last = list[to];
      if (to === i + 1 || last?.t !== 'ord' || !this.isDoubledOne([...list.slice(i, to), { ...last, u: null, b: null }])) { out.push(list[i]); continue; }
      out.push({ ...last, n: { m: [list[i], ...list.slice(i + 1, to), { ...last, u: null, b: null }] } });
      i = to;
    }
    return out;
  }

  /** 1 and l pushed into one another, the sign of the identity by hand: \openone, 1\hskip-.5em1. */
  isDoubledOne(list) {
    const at = list.findIndex((x) => !SPACING.has(x.t));
    const end = list.findLastIndex((x) => !SPACING.has(x.t));
    if (end - at < 2 || list.slice(at + 1, end).some((x) => !/^(?:sp|kern)$/.test(x.t))) return false;
    const [one, other] = [list[at], list[end]].map((x) => (x.t === 'ord' && !x.u && !x.b ? x.n : x));
    const width = list.slice(at + 1, end).reduce((sum, x) => sum + (x.w || 0), 0);
    return width < -65536 && one?.c !== undefined && other?.c !== undefined && this.char(one).text === '1' && /^[1l]$/.test(this.char(other).text) && (list[at].c !== undefined || one.f === other.f);
  }

  box(list) {
    if (!list?.length) return null;
    const held = inFrame(list);
    const base = held && this.box([held]);
    if (!isEmpty(base)) return { type: 'menclose', notation: 'box', base };
    if (list.length === 1 && list[0].t === 'vb') return this.stack(list[0].l);
    if (isFrame(list)) return { type: 'mo', text: '□' };
    const inside = list.length === 1 && list[0].t === 'hb' ? list[0].l : list;
    if (this.isDoubledOne(inside)) return { type: 'mi', text: '𝟙', upright: true };
    // \textbf{1}, a vector of ones, is another sign than 1, and \textbf{A} a vector
    // behind which \textbf leaves an empty kern in \text
    // and \textit{X} one as wide as the letter leans
    const only = inside.filter((x) => x.t !== 'kern' || x.w > 131072 || x.w < 0);
    if (only.length === 1 && only[0].c !== undefined && /^[\p{Nd}\p{L}]$/u.test(asText(this.char(only[0]).text)) && this.char(only[0]).face === 'bf') return this.atom(only[0], 'ord');
    return row(this.words(list.length === 1 && list[0].t === 'hb' ? list[0].l : list));
  }

  /** What a box without characters shows. */
  drawing(list) {
    const content = JSON.stringify(list || []);
    const rules = (content.match(/"t":"rule"/g) || []).length;
    const told = (words) => (words ? { type: 'mtext', text: ` ${words} ` } : null);
    if (strokesIn({ l: list || [] }, this.fonts)) return told(this.sayDrawing());
    if (!rules || !this.shown.rules.length) return null;
    if (rules > 1) return told(this.sayDrawing(this.shown.rules.splice(0, rules).map((r) => r.piece)));
    const { box: [x0, y0, x1, y1], size } = this.shown.rules.shift();
    const [short, long] = [x1 - x0, y1 - y0].sort((a, b) => a - b);
    return short > 0.25 * size && long < 2.5 * short ? { type: 'mo', text: '■' } : { type: 'mtext', text: ' a line ' };
  }

  /** The sign between two letters that is a rule by itself, as some draw a minus of their own for a difference of sets: \\mathbin{\\vrule …}. */
  drawnSign(role, isBox) {
    // TeX may read a list twice, so none is used up: rules that lie differently are left alone
    const all = (is) => !!this.shown.signs?.length && this.shown.signs.every(({ box: [x0, y0, x1, y1] }) => is(x1 - x0, y1 - y0));
    if (!isBox && all((wide, high) => wide > 2 * high)) return { type: 'mo', text: '−', role };
    if (all((wide, high) => wide < 2 && wide > 0.8 * high && high > 0.8 * wide)) return { type: 'mo', text: '⬝', role };
    return !isBox && all((wide, high) => high > 2 * wide) ? { type: 'mo', text: '|', role } : null;
  }

  /** Something with lines drawn over it, which \cancel and its like set as rows of one box; `to`: the value at the arrow of \cancelto. Null for anything else. */
  crossedOut(list, boxes) {
    if (boxes.length < 2 || !list.some((x) => x.t === 'sp' && x.w < 0)) return null;
    const drawn = boxes.slice(0, -1);
    const slopes = drawn.map((x) => strokesIn(x, this.fonts));
    // \line of pict2e leaves no character
    const isLine = slopes.every(Boolean) || (this.shown.lines && drawn.every((x) => isEmpty(this.box([x])) && /"t":"[hv]b".*"t":"[hv]b"/.test(JSON.stringify(x))));
    const base = isLine && this.box([boxes.at(-1)]);
    if (!base || isEmpty(base)) return null;
    this.crossed++;
    const { shown } = this;
    this.shown = { lines: false, rules: [] };
    const value = drawn.map((x) => this.box([x])).find((x) => !isEmpty(x));
    this.shown = shown;
    const to = value?.type === 'msup' && isEmpty(value.base) ? value.script : value;
    return { type: 'menclose', notation: [...new Set(slopes.filter(Boolean).flatMap((s) => s.split(' ')))].join(' ') || 'updiagonalstrike', base, to };
  }

  /** \ooalign with an accent over an empty box in one of its two rows, which move onto each other: a \widecheck of one's own. Else null. */
  accentLaidOver(list, boxes) {
    if (boxes.length !== 2 || !list.some((x) => x.t === 'sp' && x.w < 0) || !JSON.stringify(list).includes('"t":"$"')) return null;
    const told = boxes.map((x) => { let one = this.box([x]); while (one?.type === 'mrow' && one.kids.length === 1) [one] = one.kids; return one; });
    const mark = told.findIndex((x) => x?.type === 'mover' && x.accent && isEmpty(x.base));
    return mark < 0 || isEmpty(told[1 - mark]) || told[1 - mark].type === 'mtext' ? null : { ...told[mark], base: told[1 - mark], below: undefined };
  }

  /** Rows of squares with letters or numbers in them, a tableau; else null. */
  squares(boxes) {
    const rows = boxes.map((b) => (b.t === 'vb' ? squaresIn(b.l) : null));
    if (!rows.every(Boolean) || !rows.some((r) => r.length > 1)) return null;
    const told = rows.map((r) => r.map((b) => this.box([b])));
    if (told.flat().every(isEmpty)) return null;
    return { type: 'mtable', rows: told.map((r) => r.map((x) => (isEmpty(x) ? place() : x))), isOfSquares: true };
  }

  /** The size of the letters in a box by the names of their fonts, cmmi10; 0 where it is not known or not one. */
  sizeOfSigns(box) {
    const fonts = (l) => l.flatMap((x) => (x.c !== undefined ? [x.f] : x.n?.c !== undefined ? [x.n.f] : x.l ? fonts(x.l) : x.n?.x ? fonts(x.n.x) : []));
    const sizes = new Set(fonts(box.l || []).map((f) => +(/(\d+(?:\.\d+)?)$/.exec((this.fonts[f] || '').replace(/[+-]\d+$/, ''))?.[1] || 0)));
    return sizes.size === 1 ? [...sizes][0] : 0;
  }

  /** A box of rows: a matrix, cases, or one sign above another. */
  stack(list) {
    const boxes = list.filter((x) => x.t === 'hb' || x.t === 'vb' || x.t === 'said');
    // the long equal sign of amscd
    if (this.isCd && !boxes.length && list.filter((x) => x.t === 'rule').length === 2) return { type: 'mo', text: '=', role: 'rel' };
    const squares = this.squares(boxes.length === 1 && boxes[0].t === 'hb' ? [{ t: 'vb', l: list }] : boxes);
    if (squares) return squares;
    if (boxes.length === 1 && boxes[0].t === 'vb') return this.stack(boxes[0].l);
    const paragraph = linesOf(boxes);
    if (paragraph) return row(this.words(paragraph));
    // \underbracket and \overbracket of mathtools: said as the braces are
    const bracket = boxes.length === 2 ? boxes.findIndex(isBracket) : -1;
    const held = bracket < 0 ? null : this.box([boxes[1 - bracket]]);
    if (!isEmpty(held)) return { type: bracket ? 'munder' : 'mover', base: held, script: { type: 'mo', text: bracket ? '⎵' : '⎴', accent: true }, accent: !bracket };
    const drawn = this.crossedOut(list, boxes) || this.accentLaidOver(list, boxes) || this.ruled(list);
    if (drawn) return drawn;
    // glue of kind 12 (\tabskip) lies between an alignment's cells
    const cells = boxes.some((b) => b.t === 'hb' && b.l.some((x) => x.t === 'sp' && x.s === 12));
    const rows = [];
    // the lines of an array: | behind the entry of a cell, \hline between two rows
    const ends = (x) => x?.t === 'hb' && x.l.length > 1 && x.l.findLast((y) => !SPACING.has(y.t))?.t === 'rule' && x.l.filter((y) => !SPACING.has(y.t)).length > 2;
    const behind = cells ? boxes.filter((b) => b.t === 'hb').map((b) => b.l.filter((x) => x.t === 'hb' || x.t === 'vb' || x.t === 'said').map(ends)) : [];
    const columnLines = [...new Set(behind.flatMap((r) => r.flatMap((is, n) => (is && n < r.length - 1 ? [n] : []))))];
    const rowLines = [];
    if (cells) for (let n = 0, count = 0; n < list.length; n++) { if (list[n].t === 'rule' && count && count < boxes.length && rowLines.at(-1) !== count - 1) rowLines.push(count - 1); else if (boxes.includes(list[n])) count++; }
    let areFramed = cells;
    const kept = [];
    for (const b of boxes) {
      const places = b.t === 'vb' ? placesIn(b.l) : 0;
      if (places) { rows.push(Array.from({ length: places }, place)); kept.push(b); continue; }
      const r = cells && b.l ? b.l.filter((x) => x.t === 'hb' || x.t === 'vb' || x.t === 'said').map((x) => { const inside = this.box([x]); const hasFrame = isFramed(x); if (!isEmpty(inside) && !hasFrame) areFramed = false; return isEmpty(inside) && hasFrame ? place() : inside; }) : [this.box([b])];
      if (!r.every(isEmpty)) { rows.push(r); kept.push(b); }
    }
    // a line counts by the rows that are told: nicematrix sets empty ones between its own
    rowLines.splice(0, rowLines.length, ...rowLines.map((n) => kept.filter((b) => boxes.indexOf(b) <= n).length - 1).filter((n, i, all) => n >= 0 && n < rows.length - 1 && all.indexOf(n) === i));
    if (!rows.length) return null;
    // \underaccent hangs a bar below a strut as high as the letter that comes next
    const isBelow = boxes.length === 2 && isEmpty(this.box([boxes[0]])) && rulesIn(boxes[0].l || []) === 1;
    if (rows.length === 1 && rows[0].length === 1) {
      const [one] = rows[0];
      // plain TeX draws \angle as the stroke of \not over a line
      if (isMark(one, STROKE)) return { type: 'mo', text: '∠' };
      // \mathrlap{\overrightarrow{\phantom{S}}}S: the letter comes behind
      if (boxes.length === 2 && /^[→←↔⟶⟵⟷]$/.test(one?.text || '') && isEmpty(this.box([boxes[1]])) && !isEmpty(this.box([boxes[0]]))) return { type: 'mover', base: empty(), script: { type: 'mo', text: one.text, accent: true }, accent: true };
      return isBelow && /^[¯\u0304]$/.test(one?.text || '') ? { ...one, isBelow } : one;
    }
    // — x_1 —: the strokes say that x_1 is the whole row
    const width = Math.max(...rows.map((r) => r.length));
    const isFree = (x) => isEmpty(x) || (x.type === 'mtext' && !x.number && !x.text.trim());
    const cellsOf = (b) => (b.l || []).filter((x) => ['hb', 'vb', 'said'].includes(x.t));
    const isStroke = (x) => x.t === 'hb' && x.l.length === 1 && x.l[0].t === 'rule';
    const isStroked = (n) => rows.every((r) => isFree(r[n])) && kept.some((b) => cellsOf(b)[n]?.l?.some(isStroke));
    if (rows.length > 1 && width === 3 && !columnLines.length && isStroked(0) && isStroked(2)) rows.forEach((r) => replace(r, 0, r.length, [r[1]]));
    if (rows.length === 3 && rows.every((r) => r.length === 1 && isDot(r[0]))) return { type: 'mo', text: '⋮' };
    // a 1 on top of a T, put there by an \ialign of the author's own: small beside a letter of full size it is a mark of it, and no line before it
    const sizes = rows.length === 2 && rows.every((r) => r.length === 1 && /^m[in]$/.test(r[0].type) && !r[0].operator && /^[\p{L}\d]{1,2}$/u.test(r[0].text)) ? kept.map((b) => this.sizeOfSigns(b)) : [];
    const small = sizes.length === 2 && sizes.every(Boolean) ? sizes.findIndex((n, i) => n < 0.85 * sizes[1 - i]) : -1;
    if (small >= 0 && rows[1 - small][0].type === 'mi') return { type: small ? 'munder' : 'mover', base: rows[1 - small][0], script: rows[small][0] };
    return (rows.length === 2 && rows.every((r) => r.length === 1) && this.pile(rows[0][0], rows[1][0])) || { type: 'mtable', rows: this.withoutGaps(rows, columnLines, rowLines), ...(columnLines.length && { columnLines }), ...(rowLines.length && { rowLines }), ...(areFramed && { boxed: true }) };
  }

  /**
   * What a line parts into two, as a rule of inference is set by \infer and by
   * ebproof: a fraction, with what stands beside the line behind it. Null for
   * a frame, and for the lines of an alignment.
   */
  ruled(list) {
    const shown = (l) => l.filter((x) => !SPACING.has(x.t));
    // boxes that hold only a column of boxes are part of the column around them
    const lines = (l) => shown(l).flatMap((x) => (x.t === 'vb' && !isLine(x) ? lines(x.l) : x.t === 'hb' && shown(x.l).length === 1 && shown(x.l)[0].t === 'vb' && !isLine(x) ? lines(shown(x.l)[0].l) : [x]));
    const isLine = (x) => x?.t === 'rule' || (x?.t === 'vb' && shown(x.l).length > 0 && shown(x.l).every((y) => y.t === 'rule')) || (x?.t === 'hb' && shown(x.l)[0]?.t !== 'rule' && isLine(shown(x.l)[0]));
    const column = lines(list);
    const at = column.findLastIndex(isLine);
    const below = column.slice(at + 1);
    if (at < 1 || below.length !== 1 || below[0].t !== 'hb' || below[0].l.some((y) => y.t === 'sp' && y.s === 12)) return null;
    const [top, bottom] = [this.stack(column.slice(0, at)), this.box(below)];
    if (isEmpty(top) || isEmpty(bottom)) return null;
    const fraction = { type: 'mfrac', top, bottom, bar: true, isInference: true };
    const beside = column[at].t === 'hb' ? this.box(shown(column[at].l).slice(1)) : null;
    return isEmpty(beside) ? fraction : row([fraction, beside]);
  }

  /** An arrow or a brace over or under something, a mark below a letter, or a sign struck through; else null. */
  pile(upper, lower) {
    const only = (x, brace) => {
      if (x?.type !== 'mrow') return x;
      const kids = x.kids.filter((k) => k.type !== 'mspace');
      // TeX draws a brace from four parts
      if (kids.length > 1 && kids.every((k) => k.type === 'mo' && /^[⏞⏟]$/.test(k.text))) return { type: 'mo', text: brace };
      return kids.length === 1 ? only(kids[0], brace) : null;
    };
    const a = only(upper, '⏞');
    const b = only(lower, '⏟');
    const sign = (x) => ({ type: 'mo', text: x.text, accent: true });
    if (a?.type === 'mo' && /^[→←↔⏞︷⟶⟵⟷]$/.test(a.text) && !isEmpty(lower)) return { type: 'mover', base: lower, script: sign(a), accent: true };
    if (b?.type === 'mo' && /^[→←↔⏟︸⟶⟵⟷]$/.test(b.text) && !isEmpty(upper)) return { type: 'munder', base: upper, script: sign(b) };
    // a name of set theory: a tilde below a letter, as a sign or as an accent over nothing
    const mark = b?.accent && isEmpty(b.base) ? b.script : b;
    if (mark?.type === 'mo' && /^[∼~˜^ˆ]$/.test(mark.text) && /^(mi|mover)$/.test(a?.type) && !isEmpty(a)) return { type: 'munder', base: a, script: { type: 'mo', text: /[∼~˜]/.test(mark.text) ? '~' : '^', accent: true }, accent: true };
    if (a?.type === 'mo' && b?.type === 'mo' && PILES[a.text + b.text]) return { type: 'mo', text: PILES[a.text + b.text] };
    if (b && CIRCLE.test(b.text) && circled(a?.text?.trim() || '')) return { type: 'mtext', text: circled(a.text.trim()) };
    if (a?.text === '/' && b?.type === 'mo') return { type: 'mo', text: struck(b.text) };
    if (b?.text === '/' && a?.type === 'mo') return { type: 'mo', text: struck(a.text) };
    return null;
  }

  /** A fraction of nicefrac or units, small numbers on both sides of a slash moved up to them, as TeX's own fraction. */
  slanted(list) {
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const [top, back, slash, more, bottom] = list.slice(i, i + 5);
      const isSlanted = back?.t === 'kern' && back.w === -131072 && more?.t === 'kern' && more.w === -65536 && slash.t === 'ord' && slash.n?.c !== undefined && this.char(slash.n).text === '/' && bottom?.t === 'ord' && !bottom.u && !bottom.b;
      if (isSlanted) { out.push({ t: 'frac', n: { m: [top] }, d: bottom.n }); i += 4; } else out.push(list[i]);
    }
    return out;
  }

  /**
   * An integral with a sign drawn over it by hand, as authors make the one of
   * a mean value: the sign, a step back as wide as half of it, then the
   * integral, or the integral, a step back, then the sign. The integral gets
   * the sign as `crossed`.
   */
  overdrawn(list) {
    const signsIn = (x) => {
      if (Array.isArray(x)) return x.flatMap(signsIn);
      if (!x || typeof x !== 'object') return [];
      if (x.c !== undefined) return [this.char(x).text];
      if (x.t === 'kern' || x.t === 'sp') return x.w < 0 ? [x.w] : [];
      return x.t === '$' ? [] : [x.n, x.u, x.b, x.m, x.x, x.l].flatMap(signsIn);
    };
    const isIntegral = (n) => n?.c !== undefined && /^[∫∬∭]$/.test(this.char(n).text);
    const LINE = /^[−–—=∼~]$/;
    const out = [];
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      const to = list.findIndex((y, n) => n > i && y.t !== 'sp' && y.t !== 'kern');
      const [sign, back, ...more] = (x.t === 'ch' || x.t === 'ord') && !x.u && !x.b && isIntegral(list[to]?.n) ? signsIn(x) : [];
      // \prec\negthickspace\cdot, a sign of one's own for what covers
      const own = x.t === 'rel' && !x.u && !x.b && x.n?.c !== undefined ? this.char(x.n).text : '';
      const [step, dot] = [list[i + 1], list[i + 2]];
      if (/^[≺≻<>]$/.test(own) && /^(?:sp|kern)$/.test(step?.t || '') && step.w < -FAR_BACK && dot?.n?.c !== undefined && !dot.u && !dot.b && /^[·⋅]$/.test(this.char(dot.n).text)) { out.push({ ...x, dotted: true }); i += 2; continue; }
      if (LINE.test(sign) && back < -200000 && !more.length) { out.push({ ...list[to], crossed: sign }); i = to; continue; }
      const made = x.t === 'op' && x.n?.m?.length > 2 && isIntegral(x.n.m[0].n) && !x.n.m[0].u && !x.n.m[0].b ? signsIn(x.n.m.slice(1)) : [];
      if (made.filter((y) => typeof y === 'string').length === 1 && made[0] < -400000 && LINE.test(made.find((y) => typeof y === 'string'))) { out.push({ ...x, n: x.n.m[0].n, crossed: made.find((y) => typeof y === 'string') }); continue; }
      out.push(x);
    }
    return out;
  }

  /** Joins the letters of a name in script, \mathcal{Rem}_k: a capital and small letters behind it are no product. */
  scriptWords(out) {
    let face = '';
    // \mathbb{V}ar(X) and \mathbb{T}r(A)
    for (let i = 0; i + 1 < out.length; i++) {
      if (out[i].type !== 'mi' || out[i].face !== 'bb' || out[i].blankBehind) continue;
      const tail = [];
      while (out[i + 1 + tail.length]?.type === 'mi' && /^[a-z]{1,3}$/.test(asText(out[i + 1 + tail.length].text)) && !out[i + 1 + tail.length].parted && tail.length < 3) tail.push(asText(out[i + 1 + tail.length].text));
      const name = asText(out[i].text) + tail.join('');
      if (/^(?:Var|Cov|Hom|Ext|End)$/.test(name) || (name === 'Tr' && (this.hasWord('trace') || this.hasWord('traces')))) out.splice(i, tail.length + 1, { type: 'mi', text: name, upright: true, operator: true, ...(out[i].parted && { parted: true }) });
    }
    for (let i = 0; i + 1 < out.length; i++) {
      const board = (x) => { const own = /^m(?:sub|sup|subsup)$/.test(x?.type) ? x.base : x; return own?.type === 'mi' && own.face === 'bb' && /^[A-Z]$/.test(asText(own.text).normalize('NFKC')) ? asText(own.text).normalize('NFKC') : ''; };
      let run = '';
      while (board(out[i + run.length]) && (!run || out[i + run.length - 1].type === 'mi')) run += board(out[i + run.length]);
      if (run.length < 2 || !(this.isBoardName(run) || this.isBoardPair(run))) continue;
      const last = out[i + run.length - 1];
      const whole = { type: 'mi', text: run, upright: true, ...(this.isBoardPair(run) ? { said: `blackboard ${run}` } : { operator: true }), ...(out[i].parted && { parted: true }) };
      if (last.type === 'mi') out.splice(i, run.length, whole); else { last.base = whole; out.splice(i, run.length - 1); }
    }
    pullTogether(out);
    // \mathfrak{turn} and $\sf Hut$: letters of one face that the source has as one word
    for (let i = 0; i + 1 < out.length; i++) {
      const own = (x) => (/^m(?:sub|sup|subsup)$/.test(x?.type) ? x.base : x);
      const kind = own(out[i])?.face;
      if (!/^(?:sf|frak|bf)$/.test(kind || '')) continue;
      const plain = (x) => (own(x)?.type === 'mi' && own(x).face === kind && /^[A-Za-z]$/.test(asText(own(x).text).normalize('NFKC')) ? asText(own(x).text).normalize('NFKC') : '');
      let run = '';
      while (plain(out[i + run.length]) && (!run || (out[i + run.length - 1].type === 'mi' && !out[i + run.length].parted))) run += plain(out[i + run.length]);
      if (run.length < 2 || !this.isFacedName(kind, run)) { i += Math.max(0, run.length - 1); continue; }
      // points_to, day.next and full-id are joined by what stands between
      if ([out[i - 1], out[i + run.length]].some((x) => x && /^[_\-−‐.:]$/.test((x.text || '').trim()))) { i += run.length - 1; continue; }
      const isBroken = !/^(?:sf|bf)$/.test(kind);
      const last = out[i + run.length - 1];
      const whole = { type: 'mi', text: run, upright: true, ...(isBroken && { said: `fraktur ${run}` }), ...(kind === 'bf' && { isInBold: true }), ...(out[i].parted && { parted: true }) };
      if (last.type === 'mi') out.splice(i, run.length, whole); else { last.base = whole; out.splice(i, run.length - 1); }
    }
    const letter = (x) => (x?.type === 'mi' && /^(cal|frak)$/.test(x.face) && (!face || x.face === face) ? x.text.normalize('NFKC') : '');
    // \mathcal{BT}_n and \mathcal{CN}(0, 1): capitals of one group, the last with what hangs on it
    for (let i = 0; i < out.length; i++) {
      face = '';
      let run = '';
      while (/^[A-Z]$/.test(letter(out[i + run.length])) && out[i + run.length].face === 'cal') run += letter(out[i + run.length]);
      const n = run.length;
      const last = n && /^m(sub|sup|subsup)$/.test(out[i + n]?.type) && out[i + n].base?.face === 'cal' && /^[A-Z]$/.test(letter(out[i + n].base)) ? out[i + n] : null;
      const word = last ? run + letter(last.base) : run;
      if (word.length < 2 || !this.isScriptName(word)) { i += n; continue; }
      const whole = { type: 'mi', text: word, upright: true, said: `script ${word}`, isOfScript: true, ...(out[i].parted && { parted: true }) };
      if (last?.type === 'msup' && last.script.type === 'mn') last.script.upper = true;
      if (last) { last.base = whole; out.splice(i, n); } else out.splice(i, n, whole);
    }
    const isUprightLetters = (x) => x?.type === 'mi' && x.upright && !x.operator && !x.said && /^[A-Za-z]+$/.test(x.text);
    for (let i = 0; i < out.length; i++) {
      if (!isUprightLetters(out[i]) || (i && isUprightLetters(out[i - 1]) && !out[i].parted)) continue;
      let end = i + 1;
      while (isUprightLetters(out[end]) && !out[end].parted) end++;
      const word = out.slice(i, end).map((x) => x.text).join('');
      const sign = out[end]?.type === 'mo' && !out[end].said ? out[end].text : '';
      // \sigma_{\rm{non-}5\pi}: nothing is taken from it
      if (word === 'non' && sign === '−') out.splice(i, end + 1 - i, { ...out[i], type: 'mtext', text: 'non-' });
      // C_{\rm br. st.}, words cut short
      else if (this.inScript && word.length > 1 && sign === '.') out.splice(i, end + 1 - i, { ...out[i], text: `${word}.`, said: word });
    }
    // B52^* of what the paper calls B52: a script hangs on the last digit
    for (let i = 0; i + 1 < out.length; i++) {
      if (out[i].type !== 'mi' || !/^[A-Z][A-Za-z]{0,2}$/.test(asText(out[i].text))) continue;
      let [end, digits] = [i + 1, ''];
      while (out[end]?.type === 'mn' && /^\d+$/.test(out[end].text)) digits += out[end++].text;
      const last = /^m(sup|sub|subsup)$/.test(out[end]?.type) && out[end].base?.type === 'mn' && /^\d+$/.test(out[end].base.text) ? out[end] : null;
      if (last) digits += last.base.text;
      if (digits.length < 2 || !this.isGiven(asText(out[i].text) + digits)) continue;
      const whole = { type: 'mi', text: asText(out[i].text) + digits, upright: true, said: asText(out[i].text) + digits, ...(out[i].parted && { parted: true }) };
      if (last) { last.base = whole; out.splice(i, end - i); } else out.splice(i, end - i, whole);
    }
    // \mathrm{d}\mathrm{tr}(A): two words the author has not typed as one
    for (let i = 0; i < out.length; i++) {
      const [, more] = (out[i].type === 'mi' && out[i].upright && !out[i].operator && /^d([Tt]r|det)$/.exec(out[i].text)) || [];
      if (!more || this.typed.includes(out[i].text)) continue;
      out.splice(i, 1, { ...out[i], text: 'd' }, { type: 'mi', text: more, upright: true, operator: true });
    }
    // \mathcal{RH}om: the H of a group belongs to what follows it
    for (let i = 0; i + 1 < out.length; i++) {
      const [group, tail] = [out[i], out[i + 1]];
      const end = group.type === 'mrow' && !group.fenced && group.kids.length > 1 && group.kids.every((k) => k.face === 'cal') ? group.kids.at(-1) : null;
      const rest = end && (tail.type === 'mi' ? tail : /^m(sub|sup|subsup)$/.test(tail.type) ? tail.base : null);
      const name = rest?.type === 'mi' && !tail.parted ? letter(end) + asText(rest.text) : '';
      if (!this.isBegunInScript(name)) continue;
      const whole = { type: 'mi', text: name, upright: true, said: `script ${name}`, isOfScript: true };
      if (rest === tail) out.splice(i, 2, ...group.kids.slice(0, -1), whole); else { tail.base = whole; out.splice(i, 1, ...group.kids.slice(0, -1)); }
    }
    // \mathcal{C}\mathit{at}, and no \mathcal{V}\mathrm{diag}(a)
    for (let i = 0; i + 1 < out.length; i++) if (out[i].face === 'cal' && /^[A-Z]$/.test(letter(out[i])) && out[i + 1].type === 'mi' && out[i + 1].upright && !out[i + 1].operator && !out[i + 1].parted && !out[i].blankBehind && /^[a-z]{2,}$/.test(out[i + 1].text) && !FUNCTIONS_OF_ONE.test(out[i + 1].text)) out.splice(i, 2, { ...out[i], text: out[i].text + out[i + 1].text });
    for (let i = 0; i < out.length; i++) {
      face = '';
      if (!/^[A-Z]$/.test(letter(out[i]))) continue;
      face = out[i].face;
      // {\cal P}ath
      let tail = '';
      if (face === 'cal') while (out[i + 1 + tail.length]?.type === 'mi' && out[i + 1 + tail.length].face === 'it' && !out[i + 1 + tail.length].parted && /^[a-z]$/.test(asText(out[i + 1 + tail.length].text))) tail += asText(out[i + 1 + tail.length].text);
      let longer = tail;
      if (face === 'cal') while (out[i + 1 + longer.length]?.type === 'mi' && out[i + 1 + longer.length].face === 'it' && !out[i + 1 + longer.length].parted && /^[A-Za-z]$/.test(asText(out[i + 1 + longer.length].text))) longer += asText(out[i + 1 + longer.length].text);
      if (longer !== tail && /[a-z][A-Z]/.test(longer) && !out[i].blankBehind && this.isBegunInScript(letter(out[i]) + longer)) tail = longer;
      const hung = face === 'cal' && !out[i].blankBehind && /^m(sub|sup|subsup)$/.test(out[i + 1 + tail.length]?.type) && out[i + 1 + tail.length].base?.face === 'it' && /^[a-z]$/.test(asText(out[i + 1 + tail.length].base.text || '')) ? out[i + 1 + tail.length] : null;
      const begun = [hung && tail + asText(hung.base.text), tail].find((t) => t && !out[i].blankBehind && this.isBegunInScript(letter(out[i]) + t));
      if (begun) { const name = letter(out[i]) + begun; const whole = { type: 'mi', text: name, upright: true, said: `script ${name}`, isOfScript: true, ...(out[i].parted && { parted: true }) }; out.splice(i, tail.length + (begun.length > tail.length ? 2 : 1), begun.length > tail.length ? Object.assign(hung, { base: whole }) : whole); continue; }
      if (tail.length > 1 && !out[i].blankBehind && this.typed.includes(tail) && this.hasWord((letter(out[i]) + tail).toLowerCase()) && !/^m(sub|sup)/.test(out[i + 1 + tail.length]?.type)) { out.splice(i, tail.length + 1, { ...out[i], text: out[i].text + tail }); continue; }
      // \mathcal{RMS}(x), typed as one: a call, or a name of the text
      let [run, to] = ['', i];
      while (/^[A-Z]$/.test(letter(out[to]))) run += letter(out[to++]);
      if (run.length > 2 && !/^m(sub|sup)/.test(out[to]?.type) && this.typed.includes(run) && [...run].some((c, k) => k && c.charCodeAt() !== run.charCodeAt(k - 1) + 1) && (this.hasWord(run.toLowerCase()) || /^[([{]$/.test((out[to]?.type === 'mrow' ? out[to].kids[0] : out[to])?.text || ''))) { out.splice(i, run.length, { type: 'mi', text: run, upright: true }); continue; }
      let end = i + 1;
      while (/^[a-z]$/.test(letter(out[end]))) end++;
      const last = /^m(sub|sup|subsup)$/.test(out[end]?.type) && /^[a-z]$/.test(letter(out[end].base)) ? out[end] : null;
      const letters = [...out.slice(i, end), ...(last ? [last.base] : [])];
      if (letters.length < 3) continue;
      const whole = { ...letters[0], text: letters.map((x) => x.text).join('') };
      out.splice(i, letters.length, last ? Object.assign(last, { base: whole }) : whole);
    }
    return out;
  }

  /** Joins the letters of a short name the paper has in its text, \\mathbf{g_{SAT}}: three matrices S, A and T would be no word there. */
  boldWords(out) {
    const letter = (x) => (x?.type === 'mi' && x.face === 'bf' && !x.operator ? x.text.normalize('NFKC') : '');
    // \mathbf{SU}_2 and \mathbf{SL}(n), \mathbf{PGL}_n: the groups, whose index hangs on the last letter
    for (let i = 0; i + 1 < out.length; i++) {
      let name = '';
      let end = i;
      while (/^[A-Z]$/.test(letter(out[end])) && end - i < 3) name += letter(out[end++]);
      const last = /^m(sub|subsup)$/.test(out[end]?.type) && /^[A-Z]$/.test(letter(out[end].base)) ? out[end] : null;
      if (last) name += letter(last.base);
      if (!/^(?:P?[GS]L|P?SU|P?SO|P?GU)$/.test(name) || (!last && out[end]?.text !== '(' && !(i === 0 && end === out.length))) continue;
      const whole = { type: 'mi', text: name, upright: true };
      out.splice(i, end - i + (last ? 1 : 0), last ? Object.assign(last, { base: whole }) : whole);
    }
    // \mathbf{Tb} and \mathbf{BA}_f, whose letters are nothing in bold by themselves
    for (let i = 0; i < out.length; i++) {
      let run = '';
      while (/^[A-Za-z]$/.test(letter(out[i + run.length]))) run += letter(out[i + run.length]);
      const n = run.length;
      const last = /^m(sub|sup|subsup)$/.test(out[i + n]?.type) && /^[A-Za-z]$/.test(letter(out[i + n].base)) ? out[i + n] : null;
      const word = [last ? run + letter(last.base) : '', run].find((w) => w.length > 1 && this.isBoldName(w));
      if (!word) { i += n; continue; }
      const whole = { type: 'mi', text: word, upright: true, isInBold: true, ...(out[i].parted && { parted: true }) };
      if (word.length > n) { last.base = whole; out.splice(i, n); } else out.splice(i, n, whole);
    }
    // {\bf ct}_i, also with the index at its last letter and in bold italics
    const isOnCiphers = ['ciphertext', 'ciphertexts', 'encryption', 'encrypted', 'encrypt', 'decryption', 'decrypt'].some((w) => this.hasWord(w));
    const boldLetter = (x) => (x?.type === 'mi' && !x.operator && (/^b[fi]$/.test(x.face || '') || /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d5d4}-\u{1d607}\u{1d63c}-\u{1d66f}]$/u.test(x.text)) ? x.text.normalize('NFKC') : '');
    if (isOnCiphers) for (let i = 0; i + 1 < out.length; i++) {
      const next = out[i + 1];
      if (boldLetter(out[i]) !== 'c' || /^[a-z]$/.test(boldLetter(out[i - 1])) || (boldLetter(next) || (/^m(sub|sup|subsup)$/.test(next.type) && boldLetter(next.base))) !== 't' || /^[a-z]$/.test(boldLetter(out[i + 2]))) continue;
      const whole = { type: 'mi', text: 'ct', upright: true };
      out.splice(i, 2, boldLetter(next) ? whole : Object.assign(next, { base: whole }));
    }
    // \bm{q_{det}}, all of an index in bold italics
    if (this.inScript && out.length > 1 && out.every((x) => /^[a-z]$/.test(boldLetter(x)))) {
      const run = out.map(boldLetter).join('');
      if (this.typed.includes(run) && (LABELS.test(run) || this.isWord(run))) out.splice(0, out.length, { type: 'mi', text: run, upright: true, isInBold: true });
    }
    // the blank of \mathbf{is\ sober} parts two words
    const isApart = (i) => out[i]?.parted || out[i - 1]?.blankBehind;
    for (let i = 0; i < out.length; i++) {
      let run = '';
      while (/^[A-Z]$/.test(letter(out[i + run.length])) && !(run && isApart(i + run.length))) run += letter(out[i + run.length]);
      // f_\mathbf{S,cal}: a comma parts the word from the vector
      if (!run) while (/^[a-z]$/.test(letter(out[i + run.length])) && !(run && isApart(i + run.length))) run += letter(out[i + run.length]);
      // \mathbf{Pass\text{^}k}
      if (run.length === 1 && /^[A-Z]$/.test(run)) {
        let more = '';
        while (/^[a-z]$/.test(letter(out[i + 1 + more.length])) && !isApart(i + 1 + more.length)) more += letter(out[i + 1 + more.length]);
        if (more.length > 2 && this.hasWord((run + more).toLowerCase())) run += more;
      }
      if (((run.length > 2 || (run.length === 2 && /^[a-z]+$/.test(run) && this.typed.includes(run))) && (this.isWord(run) || /^[A-Z][a-z]/.test(run) || (this.inScript && LABELS.test(run))))) out.splice(i, run.length, { type: 'mi', text: run, upright: true, ...(out[i].parted && { parted: true }) });
      else i += Math.max(run.length - 1, 0);
    }
  }

  /** s_1 && s_2 \\\\ \\\\ s_2 && s_1: rows and columns with nothing in any cell only give room, and are none of a matrix. */
  withoutGaps(rows, columnLines = [], rowLines = []) {
    const isBlank = (cell) => !cell || cell.type === 'mspace' || (cell.type === 'mtext' && !cell.text.trim()) || (cell.type === 'mrow' && cell.kids.every(isBlank));
    const filled = rows.filter((r) => !r.every(isBlank));
    if (filled.length < 2) return rows;
    const columns = Math.max(...filled.map((r) => r.length));
    const isGap = (n) => n > 0 && n < columns - 1 && filled.every((r) => isBlank(r[n]));
    const gaps = Array.from({ length: columns }, (_, n) => n).filter(isGap);
    const renumber = (lines, isLeft, last) => lines.splice(0, lines.length, ...[...new Set(lines.map((n) => n - Array.from({ length: n + 1 }, (_, i) => i).filter(isLeft).length))].filter((n) => n >= 0 && n < last).sort((a, b) => a - b));
    renumber(columnLines, isGap, columns - gaps.length - 1);
    renumber(rowLines, (n) => rows[n].every(isBlank), filled.length - 1);
    return filled.map((r) => r.filter((_, n) => !isGap(n)));
  }

  /** A name of two letters typed without its command, Pr(X = y), tr(A) and Re = 250, where the paper speaks of what it means: to TeX it is a product. */
  shortName(run, [next, ...more], isBesideOwnLetter, isAmount) {
    const holdsMatrix = (x) => x?.type === 'mtable' || !!x?.kids?.some(holdsMatrix);
    // tr(𝐘), of a matrix in bold
    const holdsBold = (x) => /^[\u{1d400}-\u{1d419}\u{1d468}-\u{1d481}]$/u.test(x?.text || '') || (!!x?.base && holdsBold(x.base)) || !!x?.kids?.some(holdsBold);
    const isCall = /^[([{]$/.test(asText((next?.type === 'mrow' ? next.kids[0] : next)?.text || ''));
    const known = SHORT_NAMES.find(([name, word, ofCall]) => run === name && isCall === ofCall && (word.some((w) => this.hasWord(w)) || (/^tr$/i.test(run) && [next, ...more].some((x) => holdsMatrix(x) || holdsBold(x)))));
    if (known) return known[0];
    // Tr[ρU], of a state
    if (run === 'Tr' && isCall && /^[ρϱ]$/.test(((next.type === 'mrow' ? next.kids[1] : more[0])?.base || (next.type === 'mrow' ? next.kids[1] : more[0]))?.text?.normalize('NFKC') || '') && ['quantum', 'qubit', 'qubits'].some((w) => this.hasWord(w))) return run;
    // Tr\,J, and op beside \mathit{op}
    if (/^tr$/i.test(run) && ['trace', 'traces'].some((w) => this.hasWord(w)) && next?.type !== 'mo' && /^\p{Lu}$/u.test((next?.base || next)?.text?.normalize('NFKC') || '')) return run;
    // t ↦ c + pt in a paper with a \mathrm{pt}: a product, for the t stands by itself too; in eq ::= out(e) it is the name
    return this.isShortName(run, isAmount) && !(isBesideOwnLetter && !isCall) ? run : undefined;
  }

  /** Several words typed in one argument, \mathit{Number of loads}: TeX drops the blanks, and all was told as one word, or letter by letter between two known ones. */
  phrase(list) {
    const letters = (x) => (x?.type === 'mi' && !x.operator && /^[A-Za-z]+$/.test(asText(x.text)) ? asText(x.text) : '');
    const words = list.every(letters) && this.typedPhrases.get(list.map(letters).join(''));
    return words ? [{ type: 'mi', text: words, upright: true }] : list;
  }

  /**
   * A sentence typed as a formula, a\\;est\\;non\\;diviseur\\;de\\;z\\'ero: where two of the
   * runs of letters between blanks are words of the text, the others are too.
   */
  typedSentence(out) {
    // Speed\ on\ wet{-}road: a capital begins a word of four letters or more
    const isCapital = (x) => x?.type === 'mi' && x.face === 'it' && !x.operator && /^[A-Z]$/.test(asText(x.text));
    const isSmallLetter = (x) => x?.type === 'mi' && x.face === 'it' && !x.operator && /^[a-z]$/.test(asText(x.text));
    const isLetter = (x) => isSmallLetter(x) || (isCapital(x) && [1, 2, 3].every((n) => isSmallLetter(out[out.indexOf(x) + n]) && !out[out.indexOf(x) + n].parted));
    const letter = (x) => (isLetter(x) ? asText(x.text) : (x?.type === 'mover' && x.accent && isLetter(x.base) && x.script?.text && accentedLetter(x.script.text, asText(x.base.text))) || '');
    const runs = [];
    for (let i = 0; i < out.length; i++) {
      if (!letter(out[i])) continue;
      let end = i;
      while (letter(out[end + 1]) && !out[end].blankBehind && !out[end + 1].parted) end++;
      const isBracket = (x) => x?.type === 'mo' && /^[()[\]{},]$/.test(x.text || '');
      const isHyphen = (k, step) => out[k]?.type === 'mo' && /^[−-]$/.test(out[k].text || '') && isSmallLetter(out[k + step]) && isSmallLetter(out[k + 2 * step]);
      const isApart = (!i || out[i].parted || out[i - 1].blankBehind || out[i - 1].type === 'mspace' || isBracket(out[i - 1]) || isHyphen(i - 1, -1)) && (end === out.length - 1 || out[end].blankBehind || out[end + 1].parted || out[end + 1].type === 'mspace' || isBracket(out[end + 1]) || isHyphen(end + 1, 1));
      if (end > i && isApart) runs.push({ i, end, word: out.slice(i, end + 1).map(letter).join('') });
      i = end;
    }
    // coeff~de~x_n: a word cut short and a small one, of which the source keeps no list
    // and none is the du of an integral or the zu of (t, zu): it stands before a blank and what it speaks of, in a text of its language
    const isSmall = (word) => (this.isAbroad() ? /^(?:de|du|la|le|en|et|un|el|al|si|do|da|di|il|se|em|um|zu|of|in|if|is|or|to)$/ : /^(?:of|in|on|if|is|or|to)$/).test(word);
    const isBeforeBlank = ({ end }) => { const next = out.slice(end + 1).find((x) => x.type !== 'mspace'); return !!next && !!(out[end].blankBehind || out[end + 1].parted || out[end + 1].type === 'mspace') && !(next.type === 'mo' && /^[,.;)\]}]$/.test(next.text || '')); };
    // T_{from,to}: words of an index with a comma between them
    const isListed = ({ i, end, word }) => !!this.inScript && [out[i - 1], out[end + 1]].some((x) => x?.type === 'mo' && x.text === ',') && (runs.some((o) => o.word !== word && o.word.length > 2 && this.hasWord(o.word)) || out.some((x) => x.type === 'mi' && x.upright && /^[a-z]{4,}$/.test(x.text) && this.hasWord(x.text)));
    const isKnown = (word, at) => this.hasWord(word.toLowerCase()) || (isSmall(word) && (!at || isBeforeBlank(at) || isListed(at))) || /^(?=.*[aeiouy])[a-z]{5,}$/.test(word.toLowerCase());
    // poly(dn) = poly(dn) is no sentence: what takes an argument is an operator
    const takesArgument = (x, i) => { const next = out.slice(i + 1).find((y) => y.type !== 'mspace' && y.text !== '\u2061'); const first = next?.type === 'mrow' ? next.kids[0] : /^m(?:sub|sup|subsup)$/.test(next?.type) ? next.base : next; return !!first && /^[([{]$/.test(first.text || first.kids?.[0]?.text || ''); };
    const words = out.map((x, i) => ({ x, i })).filter(({ x }) => x.type === 'mi' && x.upright && /^[a-z]{4,}$/.test(x.text) && isKnown(x.text));
    // Speed\ on\ wet{-}road, whose "on" is a word already
    const isSentence = out.some((x) => x.isTyped) && runs.length > 1 && runs.every((at) => at.word.length > 2);
    const known = runs.filter((at) => isKnown(at.word, at)).length + words.filter(({ x, i }) => !takesArgument(x, i)).length + (isSentence ? 1 + out.filter((x, i) => x.type === 'mi' && x.upright && /^[A-Z][a-z]{3,}$/.test(x.text) && (out[i - 1]?.isTyped || out[i + 1]?.isTyped)).length : 0);
    // simplify(subs(x = 1, op(3, A))), a line of commands: op is one too, by the comma in its bracket
    const isOpen = (x) => x?.type === 'mo' && x.text === '(';
    const isCall = ({ end }) => isOpen(out[end + 1]);
    const hasComma = ({ end }) => { let depth = 0; for (const x of out.slice(end + 1)) { if (x.type !== 'mo') continue; if (x.text === '(') depth++; else if (x.text === ')' && !--depth) return false; else if (x.text === ',' && depth === 1) return true; } return false; };
    // fg(x, y) beside f and g in the same line stays a product
    const lone = new Set(out.filter((x, i) => letter(x) && !runs.some((at) => at.i <= i && i <= at.end)).map(letter));
    const commands = out.filter((x, i) => x.type === 'mi' && x.upright && /^[a-z]{4,}$/.test(x.text) && takesArgument(x, i));
    const isOfCommands = known < 2 && words.length > 0 && commands.length > 1 && runs.some((at) => isCall(at) && hasComma(at) && [...at.word].some((c) => !lone.has(c)));
    if (known < 2 && !isOfCommands) return;
    for (const { i, end, word } of (isOfCommands ? runs.filter((at) => isCall(at) && [...at.word].some((c) => !lone.has(c))) : runs).reverse()) out.splice(i, end - i + 1, { type: 'mi', text: word, upright: true });
    // the hyphen of wet{-}road, in a row of words; |sort - middle| is a difference
    if (!isOfCommands) out.forEach((x, i) => { if (x.type === 'mo' && /^[−-]$/.test(x.text || '') && !x.said && [out[i - 1], out[i + 1]].every((y) => y?.type === 'mi' && y.upright && /^[A-Za-z]{2,}$/.test(y.text)) && [out[i - 1], out[i + 1]].some((y) => y.text.length > 2 && isKnown(y.text)) && [out[i - 2], out[i + 2]].some((y) => y && (y.type === 'mspace' || (/^m(?:i|text)$/.test(y.type) && !y.operator)))) x.said = 'dash'; });
  }

  /** \mathtt{IsOpen}, a name in a typewriter's letters: its capitals have characters of their own there, and the rest has not. */
  typewriterNames(out) {
    const plain = (x) => (x?.type === 'mi' && !x.operator && !x.said && (x.face === 'tt' || (x.upright && /^[a-z]+$/.test(x.text))) ? x.text.normalize('NFKC') : '');
    for (let i = 0; i < out.length; i++) {
      if (out[i].face !== 'tt' || !/^[A-Z]$/.test(plain(out[i]))) continue;
      let end = i + 1;
      while (plain(out[end]) && !out[end].parted && !out[end - 1].blankBehind) end++;
      const word = out.slice(i, end).map(plain).join('');
      if (/^(?:[A-Z][a-z]+)+$/.test(word) && word.length > 3) out.splice(i, end - i, { type: 'mi', text: word, upright: true });
    }
  }

  /** Words whose command took their first letter alone: {\mathrm Re} and, in an index, {\kw Fix} of a \kw with an argument. */
  startedWords(out, letter) {
    // $m_{th}$ gate: what counts has no heat below it
    const [one] = out;
    if (out.length === 1 && !this.inScript && one.type === 'msub' && /^[i-nkpqrs]$/.test(letter(one.base)) && ((one.script?.type === 'mrow' && one.script.kids.map(letter).join('') === 'th') || (one.script?.text === 'th' && this.isOrdinal())) && (this.isOrdinal() || (!this.isGiven('th') && !this.isWord('th')))) { one.script = { type: 'mi', text: 'th', upright: true }; one.said = `${letter(one.base)}-th`; return; }
    // 35 $nm$, the number before the formula
    if (this.amount && out.length === this.amount.length && out.map(letter).join('') === this.amount) { out.splice(0, out.length, { type: 'mi', text: this.amount, upright: true }); return; }
    // the unit in E_{q,MeV}
    if (this.inScript) for (let i = 1; i + 2 < out.length; i++) if (out[i].text === ',' && /^[kMGT]eV$/.test(out.slice(i + 1, i + 4).map(letter).join('')) && !letter(out[i + 4])) out.splice(i + 1, 3, { type: 'mi', text: out.slice(i + 1, i + 4).map(letter).join(''), upright: true });
    // \\textbf{WW} of a field W is no name
    for (let i = 0; i < out.length; i++) if (out[i].type === 'mtext' && /^([A-HJ-Z])\1$/.test(out[i].text?.trim() || '') && this.isSquareInBold(out[i].text.trim())) { const text = out[i].text.trim()[0]; out.splice(i, 1, ...[0, 1].map(() => ({ type: 'mi', text: String.fromCodePoint(0x1d400 + text.charCodeAt() - 65) }))); }
    for (let i = 0; i + 1 < out.length; i++) {
      const [first, next] = [out[i], out[i + 1]];
      // {\rm \bar{V}ol}: the accent stands over the first letter of a name
      if (first.type === 'mover' && first.accent && first.base?.type === 'mi' && first.base.upright && /^[A-Z]$/.test(first.base.text || '') && next.type === 'mi' && next.upright && !next.operator && !next.parted && /^[a-z]{2,}$/.test(next.text || '')) { first.base = { ...first.base, text: first.base.text + next.text }; out.splice(i + 1, 1); continue; }
      if (first.type !== 'mi' || first.operator || letter(first) || first.face === 'cal' || first.blankBehind || next.parted || !/^[A-Z]$/.test(asText(first.text || ''))) continue;
      const name = asText(first.text) + letter(next);
      if (/^(?:Re|Im)$/.test(name) && this.isGiven(name)) { out.splice(i, 2, { type: 'mi', text: name, upright: true, ...(first.parted && { parted: first.parted }) }); continue; }
      if (this.inScript && out.length === 2 && next.type === 'mi' && next.upright && !next.operator && /^[a-z]{2,}$/.test(next.text || '')) out.splice(i, 2, { ...next, text: asText(first.text) + next.text });
    }
  }

  /** Joins the letters of a word that is typed as a formula, $BoatShare_i$: to TeX they are a product. */
  typedWords(out) {
    const letter = (x) => (x?.type === 'mi' && (x.face === 'it' || (x.face === 'ti' && this.hasMathItalic)) && !x.operator && /^[A-Za-z]$/.test(asText(x.text)) ? asText(x.text) : '');
    this.boldWords(out);
    this.typewriterNames(out);
    this.startedWords(out, letter);
    joinElements(out, letter, this.isElement);
    joinMicroUnits(out, letter, microOf);
    joinUnits(out, letter);
    // 𝔰𝔬(3), 𝔤𝔩_n: the name of a Lie algebra
    for (let i = 0; i < out.length; i++) {
      let run = '';
      let end = i;
      while (end < out.length && /^[\u{1d51e}-\u{1d537}]$/u.test(out[end].type === 'mi' ? out[end].text : '')) run += out[end++].text;
      const last = /^m(sub|sup|subsup)$/.test(out[end]?.type) && /^[\u{1d51e}-\u{1d537}]$/u.test(out[end].base?.text || '') ? out[end] : null;
      if (last) run += last.base.text;
      if (!/^(?:gl|sl|so|su|sp|osp|usp|psl|pgl|psu|iso|spin)$/.test(run.normalize('NFKC')) || (!last && !(out[end]?.text === '(' || out[end]?.fenced || end === out.length))) { i = Math.max(i, end - 1); continue; }
      const whole = { type: 'mi', text: run };
      if (last) last.base = whole;
      out.splice(i, end - i + (last ? 1 : 0), last || whole);
    }
    // {id}_A: the letters are a group with an index of its own
    for (const x of out) {
      if (!/^m(sub|sup|subsup)$/.test(x.type) || x.base?.type !== 'mrow' || x.base.fenced || x.base.kids.length < 2 || !x.base.kids.every(letter)) continue;
      const run = x.base.kids.map(letter).join('');
      if (this.typed.includes(run) && this.isGiven(run) && (this.inScript || this.isNameBelow(run) !== 'index')) x.base = { type: 'mi', text: run, upright: true };
    }
    // i = j ~~or~~ (i, j) ∈ E, typed with blanks of its own
    // W_n = O(1)\,\,as\,\,n → ∞: before what goes somewhere
    for (let i = 1; i + 3 < out.length; i++) if (letter(out[i]) === 'a' && letter(out[i + 1]) === 's' && !out[i + 1].parted && (out[i].parted || out[i - 1].blankBehind || out[i - 1].type === 'mspace') && (out[i + 1].blankBehind || out[i + 2].parted || out[i + 2].type === 'mspace') && out.slice(i + 3, i + 5).some((x) => x.type === 'mo' && /^[→⟶]$/.test(x.text || ''))) out.splice(i, 2, { type: 'mtext', text: ' as ' });
    for (let i = 1; i + 2 < out.length; i++) if (letter(out[i]) === 'o' && letter(out[i + 1]) === 'r' && (out[i - 1].blankBehind || out[i - 1].type === 'mspace') && (out[i + 1].blankBehind || out[i + 2].type === 'mspace')) out.splice(i, 2, { type: 'mtext', text: ' or ' });
    // C_k = a_k \quad si \quad q < k, and \hspace{2mm} con \hspace{2mm} k \neq l: one small word of the paper's language between two gaps
    if (this.isAbroad()) for (let i = 1; i + 2 < out.length; i++) {
      const isGap = (x) => !!x && (x.blankBehind || x.type === 'mspace');
      if (!letter(out[i]) || !isGap(out[i - 1])) continue;
      let end = i;
      while (letter(out[end + 1]) && !out[end].blankBehind && !out[end + 1].parted) end++;
      const word = out.slice(i, end + 1).map(letter).join('');
      if (BETWEEN_GAPS.test(word) && (out[end].blankBehind || out[end + 1]?.type === 'mspace')) out.splice(i, end - i + 1, { type: 'mtext', text: ` ${word} `, blankBehind: true });
    }
    else for (let i = 0; i < out.length; i++) {
      // h(x) = 0\ \ if\ \ x \in G\ \ for\ all\ t
      const isGap = (x) => !!x && (x.blankBehind || x.type === 'mspace' || x.type === 'mtext');
      if (!letter(out[i]) || (i && !isGap(out[i - 1]))) continue;
      let end = i;
      while (letter(out[end + 1]) && !out[end].blankBehind && !out[end + 1].parted) end++;
      const word = out.slice(i, end + 1).map(letter).join('');
      const isApart = isGap(out[end]) || isGap(out[end + 1]);
      if (i ? ENGLISH_BETWEEN_GAPS.test(word) && (isApart || (end + 1 === out.length && word === 'otherwise')) : isApart && ENGLISH_AT_START.test(word)) { out.splice(i, end - i + 1, { type: 'mtext', text: ` ${word} `, blankBehind: true, isTyped: true }); continue; }
    }
    // s.t. and i.e. in italics, with no \text around them
    for (let i = 0; i + 3 < out.length; i++) {
      const said = out.slice(i, i + 8).map((x) => letter(x) || (x.type === 'mo' && x.text === '.' ? '.' : ' ')).join('');
      const [abbreviation] = ABBREVIATED.exec(said) || [];
      if (abbreviation && !letter(out[i - 1])) out.splice(i, abbreviation.length, { type: 'mtext', text: ` ${abbreviation} `, blankBehind: true });
    }
    // \micro\metre of siunitx, whose µ is a letter of the text
    for (let i = 0; i + 1 < out.length; i++) if (/^[μµ]$/.test(out[i].type === 'mtext' || out[i].upright ? out[i].text?.trim() : '') && /^(?:mi|msup)$/.test(out[i + 1].type) && !out[i + 1].parted) {
      const unit = out[i + 1].base || out[i + 1];
      if (unit.upright && microOf(asText(unit.text))) { unit.text = `µ${asText(unit.text)}`; out.splice(i, 1); }
    }
    // an underscore of the font, where others draw a line
    out.forEach((x, i) => { if (/^m(o|text)$/.test(x.type) && x.text?.trim() === '_' && !x.accent && [out[i - 1], out[i + 1]].some((y) => letter(y) || y?.type === 'mi')) out[i] = { type: 'mi', text: '_', said: 'underscore', upright: true }; });
    for (let i = 0; i < out.length; i++) {
      let run = '';
      while (letter(out[i + run.length])) run += letter(out[i + run.length]);
      // w = 0\ for\ l ≫ 0
      const link = /^(?:for|and|where|otherwise|such|that)/.exec(run)?.[0];
      if (link && this.typed.includes(link) && !this.typed.includes(run === link ? '' : run) && !(run === link && letter(out[i + run.length]?.base))) { out.splice(i, link.length, { type: 'mtext', text: ` ${link} ` }); continue; }
      // {\textrm or}: the first letter alone is the argument
      const first = out[i - 1]?.type === 'mtext' ? out[i - 1].text.trim() : '';
      if (/^(?:or|if|and|for|with|where|when|then|otherwise|else)$/.test(first + run) && first.length === 1 && !letter(out[i + run.length]?.base)) { out.splice(i - 1, run.length + 1, { type: 'mtext', text: ` ${first}${run} ` }); i--; continue; }
      // N = 1 to 20
      if (run === 'to' && out[i - 1]?.type === 'mn' && out[i + 2]?.type === 'mn') { out.splice(i, 2, { type: 'mi', text: 'to', upright: true }); continue; }
      // three or more letters set in a text italic font are the author's own word even where no dictionary holds it: the zed-csp identifiers; one or two standing alone are variables (\mathit{ab} for a times b)
      const inTextFont = (w, k) => out.slice(i + k, i + k + w.length).every((x) => (x.base || x).face === 'ti');
      const last = out[i + run.length];
      // the scripts of a word hang on its last letter
      let scripted = /^m(sub|sup|subsup)$/.test(last?.type) && letter(last.base) ? last : null;
      if (scripted) run += letter(last.base);
      // $Mg^{2+}$: the sign of an element with its charge
      const at = i + run.length - 2;
      if (scripted && METAL.test(run.slice(-2)) && at >= i && isCharge(last.script || last.high)) {
        last.base = { type: 'mi', text: run.slice(-2), upright: true };
        (last.script || last.high).upper = true;
        out.splice(at, 1);
        run = run.slice(0, -2);
        scripted = null;
      }
      // 69 \ sec
      const isTime = (w) => w === run && (/^(ms|sec|min|msec|hrs|days?|years?|[kMGTm]?eV|m?rad|mol|[kMG]?Hz|[kMGh]Pa|[mk]bar|arcsec|arcmin)$/.test(w) || (/^[MG]yr?$/.test(w) && this.hasWord('years'))) && isBehindNumber(out, i);
      // E c~cos(\alpha)
      const isCalled = (w, k) => k + w.length === run.length && out[i + run.length]?.text === '(' && /^(sin|cos|tan|log|exp)$/.test(w);
      // Auth\_Scopes, Policy.Allowed and Payload are names of a program; A dx dy is a product
      const [ahead, behind] = [out[i - 1], out[i + run.length]];
      const isCapitalised = /^[A-Z][a-z]{2,}$/.test(run) && !/d[r-z]/.test(run);
      const isDotted = (x, y) => x?.text === '.' && (y?.upright ? /^\p{L}{3}/u.test(y.text) : /^[A-Z]$/.test(letter(y)));
      const isName = [ahead, behind].some((x) => x?.type === 'mi' && x.text === '_') || (isCapitalised && (run.length > 3 || isDotted(ahead, out[i - 2]) || isDotted(behind, out[i + run.length + 1])));
      // the om of \mathcal{H}om belongs to its first letter
      const short = isOfIntegral(out, i - 1) || (out[i - 1]?.type === 'mi' && out[i - 1].face === 'cal') ? undefined : this.shortName(run, out.slice(i + run.length, i + run.length + 4).filter((x) => x !== scripted), /^[+−]$/.test(out[i - 1]?.text || '') && [...out.slice(Math.max(i - 40, 0), i), ...out.slice(i + run.length, i + 40)].some((x) => run.includes(letter(x) || '=')), isBehindNumber(out, i) || (/^msup$/.test(out[i - 1]?.type) && out[i - 1].base?.type === 'mn'));
      if (short && !(short === run && scripted)) { out.splice(i, short.length, { type: 'mi', text: short, upright: true }); continue; }
      if (short) { scripted.base = { type: 'mi', text: short, upright: true }; out.splice(i, short.length, scripted); continue; }
      if (run.length === 2 && !scripted && [ahead, behind].every((x) => !x || (x.type === 'mi' && x.text === '_')) && (ahead || behind)) { out.splice(i, 2, { type: 'mi', text: run, upright: true }); continue; }
      // $8mm$
      if (/^(mm|cm|km|kg)$/.test(run) && !scripted && ahead?.type === 'mn' && (run === 'mm' || this.hasWord(run)) && (!behind || behind.type === 'mo' || behind.type === 'mspace') && !/^[([]$/.test(behind?.text || '')) { out.splice(i, 2, { type: 'mi', text: run, upright: true }); continue; }
      if (run === 'etal' && this.isWord('al')) { out.splice(i, 4, { type: 'mtext', text: 'et al' }); continue; }
      // 2.5 My, and 5 $mol/h$
      if (!scripted && ((run.length === 2 && isTime(run)) || (!i && startsUnit(run, out.slice(run.length))))) { out.splice(i, run.length, { type: 'mi', text: run, upright: true }); continue; }
      // $dk1$, a name with its number
      if (!scripted && !this.inScript && behind?.type === 'mn' && /^\d{1,2}$/.test(behind.text) && this.isGiven(run + behind.text)) { out.splice(i, run.length + 1, { type: 'mi', text: run + behind.text, upright: true }); continue; }
      // arg\\ min, and w sin θ typed wsin\\theta
      const isArg = /^arg(?:min|max)$/.test(run);
      // GR of \phi_{GR} is no name in |GR|, and TP is one in TP_2 and in TP: A → B
      // (K, tr) and f^0 = id, where the paper has tr(x) and id besides: the whole of a place
      const isWholePlace = (w, k) => /^(?:tr|id)$/.test(w) && k === 0 && w.length === run.length && !scripted && (!ahead || /^(?:[=,:([→∘]|⟨)$/.test(ahead.text || '')) && (!behind || /^(?:[=,.;)\]⊗⊕∘×]|⟩)$/.test(behind.text || ''));
      const isFactorHere = (w, k) => w.length === 2 && ((this.inScript && !scripted && this.countsBoth(w)) || (!!scripted && k + w.length === run.length && this.isFactorWith(w, asText((scripted.script || scripted.low)?.text || ''))));
      // GB^3 where G and B are two lengths, though the text has a GB: the power is that of B; HH^2(A) is a name
      const isPowerOfLast = (w) => /^([A-Z])(?!\1)[A-Z]$/.test(w) && scripted?.type === 'msup' && scripted.script?.type === 'mn' && !/^[([]/.test((behind?.type === 'mrow' ? behind.kids[0] : behind)?.text || '');
      const isNameHere = (w, k) => { if (isFactorHere(w, k)) return false; const place = w.length === 2 && !this.inScript && this.isNameBelow(w); return !place || (place === 'words' && !isPowerOfLast(w) && k + w.length === run.length && (isWholePlace(w, k) || !!scripted || out.length === run.length || /^[([]$/.test((behind?.type === 'mrow' ? behind.kids[0] : behind)?.text || '') || (behind?.text === ':' && out.slice(i + run.length).some((x) => /^[→⟶]$/.test((x.base || x).text || ''))))); };
      // O(NlogN) and nlogn: a function between letters, typed without its backslash. An index T_{pqln} has places, and pqln on the line is a product: ln is one only in NlnN
      const [, front, inner] = (run.length > 3 && !this.inScript && this.typed.includes(run) && !this.isWord(run) && /^([A-Za-z]{0,2})(log|ln)(?![a-z]{2})[A-Za-z]{0,2}$/.exec(run)) || [];
      const isOfArgument = front !== undefined && (run.length > front.length + inner.length || behind);
      if (inner && (inner === 'ln' ? /^([A-Za-z])ln\1$/.test(run) : isOfArgument && !/^(?:[bcfs]log|log[io][a-z])$/.test(run))) { out.splice(i + front.length, inner.length, { type: 'mi', text: inner, upright: true, operator: true }); i += front.length; continue; }
      // gexp(-t): one or two letters before a function
      const called = !scripted && !this.inScript && this.typed.includes(run) && /^[A-Za-z]{1,2}(exp|cosh|sinh|tanh)$/.exec(run)?.[1];
      if (called && /^[([]$/.test((behind?.type === 'mrow' ? behind.kids[0] : behind)?.text || '')) { out.splice(i + run.length - called.length, called.length, { type: 'mi', text: called, upright: true, operator: true }); continue; }
      const angle = !scripted && /^[A-Za-z]?(sin|cos|tan)$/.exec(run)?.[1];
      if (angle && (this.typed.includes(run) || this.typed.includes(angle)) && /^[α-ωϑϕϵ]$/u.test((behind?.type === 'mi' && !behind.upright ? behind.text : '').normalize('NFKC'))) { out.splice(i + run.length - 3, 3, { type: 'mi', text: angle, upright: true, operator: true }); continue; }
      const both = this.pairs?.get(run);
      for (let k = 0; k < run.length; k++) {
        // what is typed apart is no word; three letters are one only by themselves
        // e^{itf_j(y)} is of i, t and f
        if (isOfIntegral(out, i + k - 1)) continue;
        const word = k === 1 && this.isBehindLetter(run) ? run.slice(1) : this.typed.filter((w) => !(this.isPhase && /^i[a-z]{2}$/.test(w)) && run.startsWith(w, k) && (both?.includes(w) || isNameHere(w, k)) && (w.length > 3 || w === run || both?.includes(w) || (w.length === 3 && (this.isGiven(w) || (this.isCalled(w) && k + w.length === run.length && (scripted || behind?.text === '(' || behind?.kids?.[0]?.text === '(')))) || isArg || NAMES.test(w) || isCalled(w, k) || (/^(?:Re|Im)$/.test(w) && this.isGiven(w) && !this.isNameBelow(w)) || (this.inScript && k > 0 && k + w.length === run.length && !!out[i + k].parted && /^[A-Z][a-z]{2,}$/.test(w)))).sort((a, b) => b.length - a.length).find((w) => (LABELS.test(w) && !(w === run && this.isOfPlaces(w))) || NAMES.test(w) || (w === 'acc' && out[i + run.length]?.text === '(') || this.isWord(w) || (isName && w === run) || (w.length >= 3 && inTextFont(w, k)) || (this.inScript && k > 0 && !!out[i + k].parted && /^[A-Z][a-z]{2,}$/.test(w)) || isTime(w));
        if (!word) continue;
        const whole = { type: 'mi', text: word, upright: true, ...(/^(?:ln|sin|cos|tan)$/.test(word) && !this.inScript && { operator: true }), ...(out[i + k].parted && { parted: true }) };
        const ends = scripted && k + word.length === run.length;
        if (ends) scripted.base = whole;
        out.splice(i + k, word.length, ends ? scripted : whole);
        run = run.slice(0, k + 1) + run.slice(k + word.length);
      }
      i += Math.max(run.length - 1, 0);
    }
    joinTypedForms(out, { letter, inScript: this.inScript, hasWord: this.hasWord });
    this.typedSentence(out);
    return out;
  }

  /**
   * The mark that package accents sets before its letter, in a box of two lines
   * of which one is empty, and then steps back: [{ text, isUnder }], the nearest first.
   */
  markBefore(list) {
    const [box, step, ...more] = list;
    if (more.length || box?.t !== 'ord' || box.u || box.b || !box.n?.x) return null;
    const isStep = (x) => x.t === 'sp' || x.t === 'kern';
    let [inner, ...behind] = box.n.x;
    // below the letter it lies in a box of no width instead
    const isFlat = inner?.t === 'hb' && inner.l[0]?.t === 'vb' && inner.l.length > 1 && inner.l.slice(1).every((x) => x.t === 'sp' && !x.w);
    if (isFlat) [inner] = inner.l;
    if (behind.length || inner?.t !== 'vb' || !(step ? isStep(step) && step.w < 0 : isFlat)) return null;
    const signs = (l) => l.flatMap((x) => (x.l ? signs(x.l) : x.c !== undefined ? [x] : x.n?.c !== undefined ? [x.n] : []));
    const linesOf = (l) => l.flatMap((x) => { const vb = x.t === 'hb' && x.l.find((y) => y.t === 'vb'); return x.t !== 'hb' ? [] : vb ? linesOf(vb.l) : x.l.length === 1 && x.l[0].t === 'hb' ? linesOf(x.l) : [signs([x])]; });
    const lines = linesOf(inner.l.map((x) => (x.t === 'hb' ? x : { t: '' })));
    const at = lines.findIndex((l) => !l.length);
    if (lines.length < 2 || at < 0 || lines.some((l, k) => !l.length && k !== at)) return null;
    const marks = lines.map((l, k) => { const text = l.map((c) => this.upend(c, this.char(c).text)).join(''); return { text: { '...': '⃛', '....': '⃜', '···': '⃛', '∘': '˚' }[text] || text, isUnder: k > at, ...(!/^[.·]*$/.test(text) && [...text].length > 1 && { label: l.map((n) => ({ t: 'ord', n })) }) }; });
    return [...marks.slice(0, at).reverse(), ...marks.slice(at + 1)];
  }

  /** Whether a box shows one dash and nothing else. */
  isDash(list) {
    const signs = (l) => l.flatMap((x) => (x.l ? signs(x.l) : x.c !== undefined ? [x] : []));
    const [sign, ...more] = signs(list);
    return !!sign && !more.length && this.char(sign).text === '–';
  }

  /**
   * Whether the item `k` of a list is a tilde in a box by itself and the list
   * steps back behind it, over a letter: \raisebox{1.4ex}{$\sim$}\hspace{-0.9em}C
   * is the accent of a wide letter, no relation.
   */
  isTildeAbove(items, k) {
    const [x, step, letter] = items.slice(k, k + 3);
    if (x.t !== 'ord' || !x.n?.x || x.u || x.b || !/^(sp|kern)$/.test(step?.t) || !(step.w < -FAR_BACK) || letter?.t !== 'ord' || letter.n?.c === undefined) return false;
    const signs = (l) => l.flatMap((y) => (y.l ? signs(y.l) : y.c !== undefined ? [y] : []));
    const [sign, ...more] = signs(x.n.x);
    return !!sign && !more.length && this.char(sign).text === '∼' && /^\p{L}$/u.test(this.char(letter.n).text.normalize('NFKC'));
  }

  /**
   * Whether the item `k` of a list is a line by itself in a box of no width,
   * and stands above the letter that comes next: the bar of a \widebar that is
   * made with \rule. Where it stands only the page tells.
   */
  isBarBefore(items, k) {
    const [x, letter] = items.slice(k, k + 2);
    if (!this.shown.bars?.length || x.t !== 'ord' || x.u || x.b || x.n?.x?.length !== 1 || x.n.x[0].t !== 'hb' || !/^(ord|acc)$/.test(letter?.t)) return false;
    const inside = (l) => l.filter((y) => !SPACING.has(y.t));
    let list = x.n.x[0].l;
    if (list.at(-1)?.t !== 'sp') return false;
    while (inside(list).length === 1 && inside(list)[0].t === 'hb') list = inside(list)[0].l;
    if (inside(list).length !== 1 || inside(list)[0].t !== 'rule') return false;
    const at = this.shown.rules.findIndex((r) => this.shown.bars.includes(r.piece));
    if (at >= 0) this.shown.rules.splice(at, 1);
    return true;
  }

  /** The elements of a list. A box filled elsewhere may lead to the formula it now stands in: no formula is in itself. */
  list(list) {
    if (this.open.has(list)) return [];
    this.open.add(list);
    const out = this.elements(this.withDoubledOnes(list));
    this.open.delete(list);
    return out;
  }

  elements(list) {
    const out = [];
    const opened = [];
    const tightened = [];
    const add = (x) => this.append(out, x);
    const fence = (n, none = '') => ({ type: 'mo', text: n ? this.delimiter(n) : none, fence: true });
    const { display, isSmaller } = this;
    // dots in boxes of their own stand at different heights
    const dots = list.filter((x) => x.n?.c !== undefined).length > 2 ? joinDots : (l) => l;
    const typed = (l, bars) => this.scriptWords(this.typedWords(joinAbbreviations(joinInitials(bars(withUncertainty(dots(joinPairs(l))))), (w) => this.typed.includes(w) && this.isWord(w))));
    let back = 0;
    let drawn = null;
    let nudge = 0;
    let isLapped = false;
    let pressed = false;
    let thin = false;
    let gap = 0; // of the blanks side by side
    const dashes = { n: 0, end: -1 };
    const marks = [];
    const items = this.overdrawn(this.slanted(nested(onSignBefore(withBareGaps(list)), this.nuclei)));
    for (const [k, x] of items.entries()) {
      const known = out.length;
      if (x.dotted) { const [made] = this.list([{ ...x, dotted: undefined }]); add({ ...made, text: `${made.text}·`, said: { '≺': 'precedes, with a dot,', '≻': 'succeeds, with a dot,', '<': 'is less than with dot', '>': 'is greater than with dot' }[made.text] }); continue; }
      if (x.crossed) {
        const [made] = this.list([{ ...x, crossed: undefined }]);
        let sign = made;
        while (sign.base) sign = sign.base;
        if (/[−–—]/.test(x.crossed)) sign.text = '⨍'; else Object.assign(sign, { text: `${x.crossed === '=' ? '=' : '∼'}${sign.text}`, called: `integral with ${x.crossed === '=' ? 'two lines' : 'tilde'}` });
        add(made);
        continue;
      }
      if (x.t !== 'kern') {
        const box = x.n?.x && !x.u && !x.b && !this.isDash(x.n.x) ? JSON.stringify(lapped(x.n.x)) : null;
        // \pmb sets a box three times, one over the other: package bm in a box of no width, others stepping back
        const again = box && box === drawn && (back < -65536 || isLapped);
        // without a bold font, bm copies it twice, each time a hair further on
        const copied = box && drawn && nudge > 0 && nudge < 32768 && copyOf(box) && copyOf(box) === copyOf(drawn);
        if (again || copied) { if (!pressed) bold(out[out.length - 1]); pressed = true; back = 0; nudge = 0; continue; }
        drawn = box;
        isLapped = !!box && lapped(x.n.x) !== x.n.x;
        pressed = false;
        nudge = 0;
      }
      // the double and triple bonds of mhchem: dashes in boxes, one above the other
      const isDash = x.t === 'ord' && !x.u && !x.b && !!x.n?.x && this.isDash(x.n.x);
      if (isDash && dashes.end === out.length && dashes.n < 3) { out[out.length - 1] = { type: 'mo', role: 'rel', ...(++dashes.n === 2 ? { text: '=', said: 'double bond' } : { text: '≡', said: 'triple bond' }) }; continue; }
      if (this.isTildeAbove(items, k)) { marks.push({ text: '˜', at: out.length }); continue; }
      if (this.isBarBefore(items, k)) { marks.push({ text: '¯', at: out.length }); continue; }
      const mark = x.t === 'ch' && this.markBefore(x.l);
      if (mark) { replace(marks, 0, 0, mark.map((m) => ({ ...m, at: out.length }))); continue; }
      switch (x.t) {
        case 'sp':
          gap = items[k - 1]?.t === 'sp' ? gap + (x.w || 0) : x.w || 0;
          if (x.w < 0 && out.at(-1)?.type === 'mi' && asText(out.at(-1).text) === 'I') out.at(-1).isPulled = true;
          // 1,\!738: the blank behind the comma of a list is taken back
          if (x.w < 0 && out.at(-1)?.text === ',' && out.at(-2)?.type === 'mn') out.at(-1).isInNumber = true;
          if ((x.w || 0) > WIDE && x.s !== 98) add({ type: 'mspace' }); // 98: \mskip's non-script glue
          // (0~~~~V): blanks as wide as a quad
          else if (gap > QUAD && gap - x.w <= QUAD && gap !== x.w) { if (out.at(-1)?.isNarrow) out.pop(); add({ type: 'mspace', isGap: true }); thin = false; }
          // a = b \\;\\;\\; c = d
          else if (gap > THREE_THICK && gap - x.w <= THREE_THICK && gap !== x.w && !this.inScript && out.length) { out.at(-1).blankBehind = true; add({ type: 'mspace', isGap: true, isNarrow: true }); thin = true; }
          // the columns of a matrix, parted by "\ \ "
          else if (gap > WIDE && gap - x.w <= WIDE && gap !== x.w && takesScripts(out.at(-1))) out.at(-1).partedBehind = true;
          else if (x.w > 0 && isWords(out[known - 1])) out[known - 1].text = `${out[known - 1].text.trimEnd()} `;
          else if (x.w > 0) { thin = true; if (gap > BETWEEN_WORDS && x.s !== 98 && out.at(-1)) out.at(-1).blankBehind = true; }
          if (x.w > 0 && this.endsNumber(out, items, k)) out.at(-1).ended = true;
          break;
        case 'style': this.display = x.s === 0; this.isSmaller = x.s >= 2 && !this.inScript; break;
        case 'kern': back += Math.min(x.w || 0, 0); nudge += Math.max(x.w || 0, 0); break;
        // f_{\vrule I} is f restricted to I
        case 'rule': if (this.shown?.hasBarBelow && !out.length && beginsWithBar(items)) add({ type: 'mo', text: '|' }); break;
        case 'disc': case '$': case 'lit': break;
        case 'said': add(x.tree || (x.sign ? { type: 'mo', text: x.sign, role: 'rel' } : { type: 'mtext', text: x.text })); break;
        case 'ch': { const dots = looseDots(x.l); if (dots) add({ type: 'mover', base: empty(), script: { type: 'mo', text: dots, accent: true }, accent: true }); else this.list(x.l).forEach(add); break; }
        case 'hb': case 'vb': add(this.box([x])); break;
        case 'left': opened.push(out.length); tightened.push(/^(kern|sp)$/.test(items[k + 1]?.t || '') && items[k + 1].w < 0); out.push(fence(x.n)); break;
        case 'mid': add(fence(x.n, '|')); break;
        case 'right': {
          if (x.n) out.push(fence(x.n));
          const from = opened.pop();
          const isPressed = tightened.pop();
          if (from === undefined) break;
          let kids = typed(out.splice(from).filter((k) => !isMark(k, '')), (l) => l);
          // \left|\left| x \right|\right|
          const inner = kids.length === 3 && kids[1].fenced ? kids[1].kids : [];
          if (inner.length > 2 && [kids[0], kids[2], inner[0], inner.at(-1)].every((k) => isMark(k, '|'))) kids = [fence(null, '‖'), ...inner.slice(1, -1), fence(null, '‖')];
          else if (inner.length > 2 && [kids[0], kids[2]].every((k) => isMark(k, '|')) && [inner[0], inner.at(-1)].every((k) => isMark(k, '‖'))) kids = [fence(null, '⦀'), ...inner.slice(1, -1), fence(null, '⦀')];
          // \left( \vert\vert x \vert\vert \right)
          const [first, last] = [kids[0]?.fence ? 1 : 0, kids.length > 1 && kids.at(-1).fence ? kids.length - 1 : kids.length];
          kids = [...kids.slice(0, first), ...joinBars(kids.slice(first, last)), ...kids.slice(last)];
          // ((n k)): two pairs of parentheses pressed together are one sign
          const [, held] = kids;
          if (kids.length === 3 && isPressed && isMark(kids[0], '(') && held.fenced && held.kids.length === 3 && isMark(held.kids[0], '(') && held.kids[1].type === 'mfrac' && !held.kids[1].bar) { add({ ...held, kids: [{ ...kids[0], text: '((' }, held.kids[1], { ...kids[2], text: '))' }] }); break; }
          // \big[ is \left[ and nothing
          add(kids.length === 1 && kids[0].type === 'mo' ? kids[0] : { type: 'mrow', kids, fenced: true });
          break;
        }
        case 'frac': {
          const part = (f) => this.smaller(f) || empty();
          const bar = { type: 'mfrac', top: part(x.n), bottom: part(x.d), bar: x.w !== 0 };
          // {(i,j) ∈ E : \atop y_i ≠ y_j} only breaks the line behind its colon; the bar of |w| \choose |u| closes
          const last = bar.top.type === 'mrow' && bar.top.kids.length > 1 ? bar.top.kids.at(-1).text || '' : '';
          if (!bar.bar && !x.L && !x.R && (last === ':' || (/^[|∣]$/.test(last) && bar.top.kids.filter((k) => /^[|∣]$/.test((k.base || k).text || '')).length % 2 === 1))) { for (const k of [...bar.top.kids, ...(bar.bottom.type === 'mrow' && !bar.bottom.fenced ? bar.bottom.kids : [bar.bottom])]) add(k); break; }
          const [l, r] = [x.L, x.R].map((d) => (d ? fence(d) : null));
          add(l || r ? { type: 'mrow', fenced: true, kids: [l, bar, r].filter(Boolean) } : bar);
          break;
        }
        default: this.isSeriesNext = this.startsSeries(items.slice(k + 1).find((y) => !SPACING.has(y.t))); this.parted = thin && !this.naming; this.isThin = thin; this.isLetterNext = startsWithLetter(items, k + 1); this.isEndNext = endsBefore(items, k + 1); this.noad(out, x);
      }
      const whole = marks.length && out.length > marks[0].at ? out[out.length - 1] : null;
      // a \hat of its own waits for the letter too
      if (whole && !(whole.accent && isEmpty(whole.base)) && whole.type !== 'mspace') {
        for (const { text, isUnder, label } of marks.splice(0)) {
          const outer = out[out.length - 1];
          const inner = /^m(sub|sup|subsup)$/.test(outer.type) ? outer.base : outer;
          // \accentset{v,\tau}{\nabla} has a label there, \accentset{(\sim)}{T} a sign in brackets
          const over = label ? { script: this.smaller({ m: label }) } : { script: { type: 'mo', text, accent: true }, accent: true };
          const marked = { type: isUnder ? 'munder' : 'mover', base: inner, ...over };
          if (inner === outer) out[out.length - 1] = marked; else outer.base = marked;
        }
      }
      if (isDash) Object.assign(dashes, { n: 1, end: out.length });
      if (x.t === 'kern') continue;
      // {\scriptstyle\mathcal{O}}(n), the little o of some
      if (this.isSmaller && out[known]?.type === 'mi' && out[known].face === 'cal') out[known].isSmall = true;
      if (out.length > known) {
        // the thin space of "x\,\text{as}" is that between two words
        if (thin && known && isWords(out[known])) out[known].text = ` ${out[known].text.trimStart()}`;
        const bar = out[known]?.base || out[known];
        if (isMark(bar, '|')) Object.assign(out[known], { isApart: thin, parts: x.t === 'rel' });
        thin = false;
      }
      // LaTeX sets a root's degree first and moves the root back over it
      const root = back < -300000 && out.length === 2 && known === 1 ? out[1] : null;
      if (root?.type === 'msqrt') out.splice(0, 2, { type: 'mroot', base: root.base, script: out[0] });
      back = 0;
    }
    this.display = display;
    this.isSmaller = isSmaller;
    // such a gap tells something only between two things that would be a product
    const isFactor = (x) => !!x && !['mo', 'mtext', 'mspace'].includes(x.type) && !x.operator && !(x.type === 'mi' && [...x.text].length > 1);
    const isEquation = (list) => list.some((x) => x.type === 'mo' && /^[=≠<>≤≥≈≡∼≃≅∈]$/.test(x.text || '')) && !/^[=≠<>≤≥≈≡∼≃≅∈]$/.test(list[0].text || '') && !/^[=≠<>≤≥≈≡∼≃≅∈+−·×]$/.test(list.at(-1).text || '');
    const partsEquations = (i) => i > 0 && i + 1 < out.length && (isFactor(out[i - 1]) || /^[)\]}]$/.test(out[i - 1].text || '')) && isEquation(out.slice(0, i)) && isEquation(out.slice(i + 1)) && (isFactor(out[i + 1]) || /^[([{]$/.test(out[i + 1].text || ''));
    return typed(out.filter((x, i) => !x.isGap || (!x.isNarrow && isFactor(out[i - 1]) && isFactor(out[i + 1])) || partsEquations(i)), (list) => joinBars(normsOfThree(list)));
  }

  /** A field TeX sets in a smaller style: a script or a part of a fraction. */
  smaller(f, isScript = this.inScript) {
    const { display, inScript } = this;
    Object.assign(this, { display: false, inScript: isScript });
    const out = this.field(f);
    Object.assign(this, { display, inScript });
    const whole = out?.type === 'mrow' && out.kids.length === 1 ? out.kids[0] : out;
    // s_{I/II} of two phases is no quotient
    if (isScript && out?.type === 'mrow' && out.kids.length === 3 && out.kids[1].text === '/' && out.kids[0].text === 'I' && out.kids[2].text === 'II') out.kids[1].said = 'slash';
    const letters = isScript && /^m(?:i|text)$/.test(whole?.type) && /^[a-z]{2,5}$/.test(whole.text.trim()) ? [...whole.text.trim()] : [];
    return letters.length && this.arePlaces(letters.join('')) ? { type: 'mrow', kids: letters.map((text) => ({ type: 'mi', text, upright: true })) } : out;
  }

  nucleus(x) {
    const over = (text) => ({ type: 'mo', text, accent: true });
    const base = () => this.field(x.n) || empty();
    switch (x.t) {
      case 'rad': {
        // mathtools cramps what stands in a root without a sign: \cramped, \smashoperator, \adjustlimits
        if (x.s === null) return base() || empty();
        const degree = this.field(x.g);
        return isEmpty(degree) ? { type: 'msqrt', base: base() } : { type: 'mroot', base: base(), script: degree };
      }
      case 'acc': {
        // upside down, as in a \widecheck of one's own, a hat is a check
        const text = this.upended?.has(x.a) ? overturned(this.accent(x.a).replace('^', 'ˆ')) : this.accent(x.a);
        // \middlebar{h} and \middleslash{h}, the \hbar of MnSymbol
        if (/^[\u0335\u0338]$/.test(text) && x.n?.c !== undefined && this.char(x.n).text === 'h') return { type: 'mi', text: 'ℏ' };
        // \reflectbox{$\vec{…}$}, the \cev of many papers
        const below = this.upended?.get(x.a);
        return { type: 'mover', ...(below && { below }), base: base(), script: over(/^[→⃗⟶]$/.test(text) && this.turned?.get(x.a) === 180 ? '←' : text), accent: true };
      }
      case 'over': return { type: 'mover', base: base(), script: over('¯'), accent: true };
      case 'under': return isBlankSpace([x]) ? { type: 'mi', text: '_', said: 'blank', upright: true } : { type: 'munder', base: base(), script: over('_'), accent: true };
      default:
    }
    const b = x.n?.c !== undefined ? this.atom(x.n, x.t) : this.field(x.n);
    // {=} is no relation
    if (b?.type === 'mo' && (x.t !== 'ord' || x.n?.m)) b.role = x.t;
    if (b?.type === 'mo' && x.t === 'op') b.large = true;
    // \lmoustache and \rmoustache are ends of braces
    if (b?.type === 'mo' && /^(open|close)$/.test(x.t) && /^[⏞⎝⎠]$/.test(b.text)) b.text = x.t === 'open' ? '⎰' : '⎱';
    // the same sign opens and closes in MnSymbol
    if (b?.type === 'mo' && x.t === 'close' && /^[⧘⧚]$/.test(b.text)) b.text = b.text === '⧘' ? '⧙' : '⧛';
    if (b?.type === 'mi' && x.t === 'op') b.operator = true;
    // \mathrel{\mathsf{refines}} and \bmod are no part of the name beside them
    if (b?.type === 'mi' && b.text.length > 1 && /^(rel|bin)$/.test(x.t)) b.ties = x.t;
    // \mathrel{\mathop{x}\limits_h}: a letter that stands for a relation takes no limits
    if (x.t === 'rel' && /^m(under|over|underover)$/.test(b?.type) && (b.base?.operator || b.base?.role === 'op')) b.base = { ...b.base, ...(/^\p{L}$/u.test(b.base.text) ? { type: 'mi' } : {}), operator: false, large: false, role: 'rel' };
    return b;
  }

  /** One atom with its scripts. */
  /** Whether an atom is the F_1 of a hypergeometric function, {}_2F_1, or its like. */
  startsSeries(x) { return x?.n?.c !== undefined && !!x.b && !x.u && /^[FΦφϕ]$/.test(asText(this.char(x.n).text)) && /^(\d|[a-z])$/.test(asText(this.smaller(x.b)?.text || '')); }

  noad(out, x) {
    const scripts = leftScripts(x);
    if (scripts) {
      const [high, low] = [scripts.left.u, scripts.left.b].map((f) => (f?.m.length ? this.smaller(f) : null)).map((y) => (isEmpty(y) ? null : y));
      if (high || low) out.push({ type: high && low ? 'msubsup' : high ? 'msup' : 'msub', base: empty(), ...(high && low ? { low, high } : { script: high || low }), isPlaced: true });
      x = { ...x, ...scripts.right };
    }
    const { naming } = this;
    let { parted } = this;
    const { isLetterNext, isEndNext } = this; // before the scripts are read, which are lists of their own
    const isBeforeLetter = this.isThin && isLetterNext;
    this.naming = x.t === 'op';
    const drawn = x.t === 'rel' && turnstileIn(x.n?.x);
    if (drawn) {
      this.shown.rules?.splice(0, drawn.lines);
      const [low, high] = [drawn.low, drawn.high].map((y) => this.box([y])).map((y) => (isEmpty(y) || isBlank(y) ? null : y));
      const sign = { type: 'mo', text: drawn.sign, role: 'rel', ...(drawn.sign === '⊩' && { said: 'turnstile with two vertical bars' }) };
      this.naming = naming;
      this.append(out, low && high ? { type: 'munderover', base: sign, low, high } : low || high ? { type: low ? 'munder' : 'mover', base: sign, script: low || high } : sign);
      return;
    }
    let base = this.nucleus(x);
    this.naming = naming;
    if ((drawsSign(x) || drawsDot(x)) && isEmpty(base)) base = this.drawnSign(x.t, !!x.n.x) || base;
    if (x.t === 'op' && x.s === 1 && !x.b && dotsOf(x.u)) { this.append(out, { type: 'mover', base: base || empty(), script: { type: 'mo', text: dotsOf(x.u), accent: true }, accent: true }); return; }
    // the long equal sign with words is made of short ones
    if (base?.type === 'mrow' && base.kids.length > 1 && base.kids.every((k) => isMark(k, '='))) base = base.kids[0];
    // a minus moved onto an integral, before or after it: the mean value
    if (x.t === 'op' && filled(base)) base = { type: 'mo', text: filled(base), role: 'rel' };
    const pair = base?.type === 'mrow' && base.kids.length === 2 ? base.kids.map(signOf).join('') : '';
    if (pair === '∫−' || pair === '−∫') base = { type: 'mo', text: '⨏', role: 'op', large: true };
    else if (signOf(base) === '∫' && out.at(-1)?.type === 'mrow' && !out.at(-1).fenced && signOf(row(out.at(-1).kids.filter((k) => k.type !== 'mspace' && (k.type !== 'mtext' || k.text.trim())))) === '−') { out.pop(); base = { type: 'mo', text: '⨏', role: 'op', large: true }; }
    // \gsim and its like of the author's own, or of old journals: two boxes, one moved up, one down, in either order
    const built = /^[<>]∼$/.test(pair) ? pair : /^∼[<>]$/.test(pair) ? pair[1] + pair[0] : '';
    if (built) base = { type: 'mo', text: PILES[built], role: 'rel' };
    // amsmath sets an accent over nothing, moves back and sets its letter
    const before = accented(out[out.length - 1]);
    if (before && isEmpty(before.base) && !isEmpty(base)) { before.over.base = base; base = out.pop(); }
    if (out[out.length - 1]?.isBelow && !isEmpty(base)) { out.pop(); base = { type: 'munder', base, script: { type: 'mo', text: '_', accent: true }, accent: true }; }
    const order = staggered(x.u, x.b);
    if (order && !isEmpty(base)) {
      // package tensor's \indices{^{ab}_{\vphantom{ab}}}: a place that is only kept free
      for (const { up, list } of order) { const script = this.smaller({ m: list }); if (script && !isBlank(script)) base = { type: up ? 'msup' : 'msub', base, script }; }
      out.push(base);
      return;
    }
    // package hepnames gives every particle an index and an exponent, often without anything in them
    // T^{op}, the opposite, typed as o times p
    const asOpposite = (script) => (script?.type === 'mrow' && script.kids.length === 2 && ['o', 'p'].every((c, n) => script.kids[n].type === 'mi' && script.kids[n].text.normalize('NFKC') === c) ? { type: 'mi', text: 'op', upright: true } : script);
    const { isPhase } = this;
    const fields = [x.u, x.b].map((f, n) => { this.isPhase = !n && base?.type === 'mi' && /^[e𝑒]$/u.test(base.text); const y = this.smaller(f, true); this.isPhase = isPhase; return y; });
    const [high, low] = fields.map((y) => asOpposite(hyphenated(y))).map((script) => (isBlank(script) ? null : script)).map((script, i) => (!i && script?.type === 'msup' && isLoose(script) ? script.script : script)).map((script, i) => (i ? script : powerIn(script)));
    if (high?.type === 'mn' && /^\d{2}$/.test(high.text) && this.tensors.has(keyOf(x.n)) && base?.type !== 'mn') high.upper = 'digits';
    // \mathcal{RL}^2(n), a set or a class with a label: nobody takes a power of one. \mathcal{RL}_2^2 may be a distance
    if (high?.type === 'mn' && !low && (base?.isOfScript || base?.kids?.[0]?.isOfScript)) high.upper = true;
    if (high && this.raised.has(letterOf(x.n))) high.raises = this.raised.get(letterOf(x.n));
    // amsmath sets \iint from single signs
    if (isMark(base, '∫') && MORE_INTEGRALS[out[out.length - 1]?.text]) base = { ...base, text: MORE_INTEGRALS[out.pop().text] };
    if (!high && !low) {
      // R_2{^T} and κ^a{_b}, but the k of a{^k}d, a step, may be that of d
      if (/^msu[bp]$/.test(base?.type) && isLoose(base) && takesScripts(out.at(-1)) && !(isLetterNext && /^\p{Ll}/u.test(base.script.kids?.[0]?.text || base.script.text))) base = { ...base, base: out.pop() };
      this.append(out, base, parted);
      return;
    }
    // n + ^{3}\mathrm{H}: TeX has the mass number at the plus
    if (!(high && low && base?.text === '±') && /^[+−=(,[±×→]$/.test(base?.type === 'mo' ? base.text : '') && [high, low].every((s) => !s || (s.type === 'mn' && /^\d+$/.test(s.text))) && high && (isLetterNext || isEndNext)) {
      this.append(out, base);
      out.push({ type: low ? 'msubsup' : 'msup', base: empty(), ...(low ? { low, high } : { script: high }) });
      return;
    }
    if (isEmpty(base)) {
      // a script after nothing: {}^2 belongs to what stands before it, but behind a blank the k of x\,{}^k y to what follows
      // κ^a\ _b = and (AB){}^t =: nothing follows that it could belong to; but {}^{+18}_{-11} are errors of the number before (stat)
      const isError = signOf(high?.kids?.[0]) === '+' && signOf(low?.kids?.[0]) === '−';
      const [owner] = isEndNext && !isError && !/^m(tr|table)$/.test(out.at(-1)?.type || '') ? out.slice(-2).reverse().filter((k) => k.type !== 'mspace') : [];
      if (owner && (takesScripts(owner) || signOf(owner) === ')')) while (out.at(-1) !== owner) out.pop();
      const last = out[out.length - 1];
      // \left\| {}^j c
      const isOpened = out.length === 1 && last.fence && isLetterNext && !low;
      const isSeries = this.isSeriesNext && !high && /^(\d|[a-z])$/.test(asText(low.text || ''));
      // 3 {}^1_0n: of two numbers before a letter one is its mass
      const isNucleus = isLetterNext && high && low && [high, low].every((y) => /^\d+$/.test(y.text?.trim() || ''));
      // \mu\,{}^4\mathrm{He} and 5d\,^2D_{5/2}: behind a blank it is a number of what follows
      const isBehindBlank = parted && !low && high.type === 'mn' && last?.type !== 'mn' && (isLetterNext || isEndNext);
      base = !isSeries && !isOpened && !isNucleus && !isBehindBlank && !(isBeforeLetter && !low && high.type !== 'mn' && !/^[−′]/.test(high.kids?.[0]?.text || high.text)) && (takesScripts(last) || (last && last === owner && signOf(last) === ')')) ? out.pop() : empty();
      // ∇ {}_A F: paper.js may know that it belongs to the F
      if (!isEmpty(base) && isLetterNext && !(low && high)) (low || high).isApart = true;
    }
    // \text{targets of }^3\mathrm{He}: words that end in a blank or a bracket have no power when a letter comes next, which has a number before it
    const words = base.type === 'mrow' && !base.fenced ? base.kids.at(-1) : base;
    if (isLetterNext && !low && high.type === 'mn' && words?.type === 'mtext' && /(?<=\p{L}.*)[\s\u00a0([]$/u.test(words.text)) { this.append(out, base, parted); base = empty(); }
    // 70~$^\circ$C: the number stands in the text
    if (signOf(high) === '∘' && isEmpty(base) && !out.length && !low) { out.push({ type: 'mi', text: '°', upright: true }); return; }
    if (signOf(high) === '∘' && (base.type === 'mn' || (isMark(out[out.length - 1], ')') && isEmpty(base)) || isMark(base, '(') || (isMark(base, ')') && holdsAngle(inBrackets(out))) || (isMark(base, '}') && holdsNumbers(inBrackets(out, '{}'))) || (base.fenced && (isMark(base.kids.at(-1), '}') ? holdsNumbers : holdsAngle)(base.kids.slice(1, -1))))) high.text = '°';
    const limits = x.t === 'op' && x.s !== 2 && (x.s === 1 || this.display || ['munder', 'mover', 'munderover'].includes(base.type));
    if (signOf(base) === '=' && !low && x.t === 'op' && /^[.˙]$/.test(high.text)) { this.append(out, { type: 'mo', text: '≐', role: 'rel' }); return; }
    const above = limits && (high && !low ? signOf(high) + signOf(base) : low && !high ? signOf(base) + signOf(low) : '');
    if (/^[<>]∼$/.test(above || '')) { this.append(out, { type: 'mo', text: PILES[above], role: 'rel' }); return; }
    if (base.type === 'mn' && !(/^[𝟎𝟏]$/u.test(base.text) && /^\d+$/.test(out.at(-1)?.text || ''))) this.wholeNumber(out, base);
    const start = out[out.length - 1];
    if (!limits && !parted && isUpright(base) && isUpright(start) && UNIT.test(start.text + base.text) && !this.setsApart(start.text, base.text)) { base.text = start.text + base.text; parted = start.parted; out.pop(); }
    // {\mathrm m}\mathrm K^{-1}: two units
    if (!limits && !parted && isUpright(base) && isUpright(start) && [start, base].every((u) => UNIT.test(u.text) || /^[VAKWJNT]$/.test(u.text)) && this.setsApart(start.text, base.text)) for (const unit of [start, base]) unit.isUnit = true;
    // the index of a word stands at its last letter: \mathrm{MoSi_2} is Mo and Si with a 2, {\rm id}_X a name
    const prior = out[out.length - 1];
    // 2\mathrm{i}\mathrm{e}^{x}: the unit and Euler's number
    const word = !limits && !parted && !(high && base.text === 'e' && prior?.text === 'i') && isUpright(base) && isUpright(prior) && /^[a-z]+$/.test(base.text) && (/[A-Z][a-z]*$/.exec(prior.text) || (!/^[de]$/.test(prior.text) && /^[a-z]+$/.exec(prior.text)));
    // \mathrm{DConv_3}: more than two letters are no element, and the name is whole
    if (word && /^[A-Z]/.test(word[0]) && (word[0] + base.text).length > 2 && /^[A-Za-z]+$/.test(prior.text)) { word[0] = prior.text; word.index = 0; }
    if (word) { base.text = word[0] + base.text; prior.text = prior.text.slice(0, word.index); if (!prior.text) { out.pop(); parted = prior.parted; } }
    if (isMark(out[out.length - 1], STROKE) && signUnder(base)) { out.pop(); const core = signUnder(base); core.text = struck(core.text); }
    if (isStruck(out[out.length - 1], base)) { out.pop(); base = { ...base, text: struck(base.text) }; }
    if (high && low) out.push({ type: limits ? 'munderover' : 'msubsup', base, low, high });
    else if (high) out.push({ type: limits ? 'mover' : 'msup', base, script: high });
    else out.push({ type: limits ? 'munder' : 'msub', base, script: low });
    if (parted) out.at(-1).parted = true;
  }

  /** Whether the blank at `k` is that between two numbers, [0~10], and none between the thousands of one, 10\,000 or 0.123\,45. */
  endsNumber(out, items, k) {
    const last = out.at(-1);
    if (last?.type !== 'mn') return false;
    let n = 0;
    while (n < 4 && items[k + 1 + n]?.t === 'ord' && items[k + 1 + n].n?.c !== undefined && /^\d$/.test(this.char(items[k + 1 + n].n).text)) n++;
    if (!n) return false;
    const behind = items[k + 1 + n];
    if (behind?.n?.c !== undefined && this.char(behind.n).text === '.' && items[k + 2 + n]?.t === 'ord') return n !== 3 || last.text.includes('.');
    if (last.text.includes('.')) return n > 3 || !/\.(\d{3})+$/.test(last.text);
    // [10~100] are two, as in Matlab
    return n !== 3 || /^0/.test(last.text) || (items[k].w > BETWEEN_WORDS && isMark(out.at(-2), '['));
  }

  /** Takes the digits before `number` from `out` into it: TeX has each as an atom of its own. */
  wholeNumber(out, number) {
    for (;;) {
      const last = out[out.length - 1];
      if (last?.type === 'mn' && isOtherWeight(last.text, number.text)) return;
      if (last?.type === 'mn' && !last.ended) number.text = out.pop().text + number.text;
      else if (isMark(last, '.') && out[out.length - 2]?.type === 'mn') { out.pop(); number.text = `.${number.text}`; } else return;
    }
  }

  /** Adds `x`, joined to what stands before it where TeX splits what is one. `parted`: a thin space lies between, as in m\,s. */
  append(out, x, parted = false) {
    if (isEmpty(x)) return;
    const last = out[out.length - 1];
    // the B of 1.3B: units are typed with a space before them, or by a package
    if (last?.type === 'mn' && !parted && !this.hasUnits && x.type === 'mi' && x.upright && /^[A-Za-z]$/.test(x.text)) x.isNoUnit = true;
    // \aligned and its like: lines of a display, no table, also behind the brace of a system; a matrix stands in brackets
    if (x.type === 'mtable' && !x.lines && !/^[([⟨⌈⌊|‖∣∥⟦]$/.test(last?.text || '')) {
      if (x.rows.length === 1 && !x.isOfSquares && last?.text !== '{') {
        const cells = x.rows[0].filter(Boolean);
        const areApart = cells.length > 1 && cells.every(isColumnOfRows);
        cells.forEach((cell, i) => { if (i && areApart) out.push({ type: 'mspace', said: '; next,' }); this.append(out, cell); });
        return;
      }
      if (areLines(x.rows)) x = { ...x, lines: true };
    }
    const letter = last?.type === 'mtext' && x.type === 'mi' && accentedLetter(last.text, x.text);
    if (letter) { out[out.length - 1] = { type: 'mtext', text: letter }; return; }
    // \hbar and its like: a bar, a step back and the letter
    if (/^[¯\u0304\u0335]$/.test(last?.text || '') && !last.accent && x.type === 'mi' && [...x.text].length === 1) {
      out[out.length - 1] = x.text.normalize('NFKC') === 'h' ? { ...x, text: 'ℏ' } : { type: 'mover', base: x, script: { type: 'mo', text: '¯', accent: true }, accent: true };
      return;
    }
    if (isMark(last, STROKE) && signUnder(x)) { const core = signUnder(x); core.text = struck(core.text); out[out.length - 1] = x; return; }
    // mathdesign's bar for \hbar bears the name of the whole
    if (last?.text === 'ħ' && x.text === 'h') { out[out.length - 1] = { ...x, text: 'ℏ' }; return; }
    if (isStruck(last, x)) { out[out.length - 1] = { ...x, text: struck(x.text) }; return; }
    // \slashed{p_1}
    if (isMark(last, STROKE) && /^m(sub|sup|subsup)$/.test(x.type) && isStruck(last, x.base)) { out[out.length - 1] = { ...x, base: { ...x.base, text: struck(x.base.text) } }; return; }
    if (x.type === 'mrow' && x.kids.length === 3 && x.kids.every((k) => k.type === 'mo' && /^[.·⋅]$/.test(k.text) && k.text === x.kids[0].text)) {
      x = { type: 'mo', text: x.kids[0].text === '.' ? '…' : '⋯' };
    }
    if (x.type === 'mn') {
      if (last?.type === 'mn' && isOtherWeight(last.text, x.text)) { out.push(x); return; }
      if ((last?.type === 'mn' && !last.ended) || isNumbered(last)) { last.text += x.text; return; }
      // k = 1..3 has no 0.3
      if (isMark(last, '.') && isMark(out[out.length - 2], '.')) {
        const [sign, from] = out.slice(-4);
        if (out.length > 3 && isMark(sign, '=') && /^m[in]$/.test(from.type)) out.splice(-2, 2, { type: 'mo', text: '..', said: 'to' });
        else for (let i = out.length - 1; isMark(out[i], '.'); i--) out[i].said = 'dot';
      }
      else if (isMark(last, '.')) {
        out.pop();
        const whole = out[out.length - 1];
        if (whole?.type === 'mn' || isNumbered(whole)) whole.text += `.${x.text}`;
        // \ref{…} in a formula: the number of something in appendix B
        else if (whole?.type === 'mi' && /^[A-Z]$/.test(whole.text)) out[out.length - 1] = { type: 'mtext', text: `${whole.text}.${x.text}` };
        else out.push({ type: 'mn', text: `.${x.text}` });
        return;
      }
    }
    if (isMark(x, ')') && isNumbered(last) && isMark(out[out.length - 2], '(')) { out.splice(-2, 2, { type: 'mtext', text: `(${last.text})` }); return; }
    // upright letters in a row are a word
    if (!parted && x.type === 'mi' && x.upright && last?.type === 'mi' && last.upright && !last.operator && !x.operator && !last.ties && !x.ties && last.text !== '_' && /^[a-zA-Z_]+$/.test(last.text + x.text) && !(/^[a-z]$/.test(last.text) && this.setsApart(last.text, x.text[0]))) { last.text += x.text; return; }
    out.push(parted && x.type === 'mi' ? { ...x, parted } : x);
  }
}

gathers(MathList, { signsOf: () => [], notInBold: () => null, inTwoScripts: () => new Set(), inTwoWeights: () => new Set(), inTwoFaces: () => [] });

module.exports = { areLines, drawsBarBelow, drawsDot, drawsSign, holdsSquares, inFrame, isBlankSpace, isEmpty, isUnderscore, lettersIn, MathList, raiseTyped, row, rulesIn, SPACING };
