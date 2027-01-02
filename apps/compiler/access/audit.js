/**
 * A second reading of the finished document. What the writer builds from the
 * order in which TeX made things is held against what it did not go by: where
 * the characters stand on the page and in which font, the lines drawn there,
 * and LaTeX's own list of headings, captions and labels (.aux). Where the two
 * disagree the author is told; nothing is changed.
 *
 * A check says nothing when it cannot tell. It must not take over code that
 * made what it checks: both would be wrong together.
 */
const fs = require('fs');
const path = require('path');
const { eachNode } = require('./nodes.js');
const { isText, isImage, piecesOf, textOf, wordsOf, each } = require('./elements.js');
const { within, groupsAt, withoutAsides } = require('./source.js');
const { append, maxOf, minOf } = require('./lists.js');
const { ByPiece } = require('./letters.js');
const { isOfUnits } = require('./unitwords.js');

/** Notes of one kind of doubt: past this nobody reads on. */
const MOST_NOTES = 20;
/** A head or a foot that only one page has is not longer. */
const HEAD_WORDS = 10;
const MOST_COMPARED = 300;
const MOST_FORMS = 100;
/** Larger .aux files than this are not read. */
const MOST_AUX = 20e6;

const short = (s, n = 60) => { const t = [...s.replace(/\s+/g, ' ').trim()]; return t.length > n ? `${t.slice(0, n).join('')} …` : t.join(''); };
/** The letters and digits of a text, all that two readings of it surely share. */
const core = (s) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
/** The characters of an element that stand in its own place on the page: those of a note in it do not. */
/** What charsOf has found in this document. */
let found = new WeakMap();
function charsOf(x) {
  if (x.pieces) return x.pieces.filter(isPlaced);
  if (x.role === 'Note') return [];
  let chars = found.get(x);
  if (!chars) found.set(x, chars = x.kids.flatMap(charsOf));
  return chars;
}
const isPlaced = (p) => isText(p) && !!p.text && p.px !== undefined && !!p.stream?.page;

/** How often each item of a list is in it. */
function countOf(list) {
  const out = new Map();
  for (const x of list) out.set(x, (out.get(x) || 0) + 1);
  return out;
}
/** What `a` has more often than `b`, each as often as that is. */
function moreIn(a, b) {
  const out = [];
  for (const [x, n] of a) for (let i = b.get(x) || 0; i < n; i++) out.push(x);
  return out;
}
/** The item most of a list are. */
const commonest = (list) => [...countOf(list)].reduce((best, x) => (x[1] > best[1] ? x : best), [undefined, 0])[0];

// ---- formulas

const entities = { __proto__: null, amp: '&', lt: '<', gt: '>', quot: '"' };
/** The leaves of a MathML text, in order: { tag, text, script, deep, isTranspose }, script: 1 raised, -1 lowered, 0 on the line, null where the page has it elsewhere. */
function leavesOf(xml) {
  const out = [];
  const open = [];
  /** What a child of an element is to its line. */
  const placeOf = ({ tag, accent }, i) => {
    if (tag === 'msup') return i ? 1 : 0;
    if (tag === 'msub') return i ? -1 : 0;
    if (tag === 'msubsup') return [0, -1, 1][i];
    if (accent) return i ? null : 0;
    return /^m(frac|over|under|underover|root|table|multiscripts)$/.test(tag) ? null : 0;
  };
  for (const [, end, tag, attributes, alone, text] of xml.matchAll(/<(\/?)(\w+)((?:[^<>"]|"[^"]*")*?)(\/?)>([^<]*)/g)) {
    if (end) { open.pop(); continue; }
    const up = open.at(-1);
    const areUnits = !!up?.areUnits || (tag === 'mrow' && isOfUnits(/intent="([^"]*)"/.exec(attributes)?.[1] || ''));
    const own = up ? placeOf(up, up.kids++) : 0;
    const script = !up || up.script === 0 ? own : up.script;
    // a power in an index may stand above the line
    const deep = !!up && (up.deep || (!!up.script && !!own));
    if (/^m(i|n|o|text)$/.test(tag)) out.push({ tag, script, deep: deep || tag === 'mtext', isUnit: (areUnits && (!/^mn$/.test(tag) || (script === 1 && text === '1'))) || /intent="_(?:teslas|liters|hours|minutes|seconds|(?:kil|meg|giga|tera|milli|nano|pico|micro|)ohms)"/.test(attributes), isMeant: tag === 'mtext' && /intent="_(?:subject-to|such-that|with-respect-to)"/.test(attributes), isTranspose: attributes.includes('intent="_transpose"') || (!!up?.isTransposed && own === 1) || (!!up?.isInverse && /^[T⊤⊺]$/.test(text.normalize('NFKC'))), isDegree: !!up?.isDegree && own === 1, text: text.replace(/&(\w+);/g, (all, name) => entities[name] || all) });
    if (!alone) open.push({ tag, script, deep, areUnits, accent: attributes.includes('accent="true"'), isTransposed: /[_-]transpose\)"/.test(attributes), isDegree: /[_-]degrees\)"/.test(attributes), isInverse: tag === 'mrow' && !!up?.isTransposed && own === 1, kids: 0 });
  }
  return out;
}

/** The forms two fonts and Unicode have of one letter. */
const FORMS = { '∆': 'Δ', ϵ: 'ε', ϕ: 'φ', ϑ: 'θ', ϱ: 'ρ', ϖ: 'π', ς: 'σ', ı: 'i', ȷ: 'j', ħ: 'h', ℏ: 'h', ƛ: 'λ', ß: 'β' };
/** The letters and digits of a formula's text, each by itself, without face, accent and form. */
const signsIn = (text) => (/^[A-Za-z\d]$/.test(text) ? [text] : manySigns(text));
const manySigns = (text) => [...text.normalize('NFKD')].map((c) => FORMS[c] || c).filter((c) => /[\p{L}\p{N}]/u.test(c) && !/\p{Lm}/u.test(c));
/** Fonts of large signs, whose parts a PDF may name after letters. */
const LARGE = /ex[abx]?\d*$|^(esint|mathx|MnSymbol[EF]|FdSymbol[EF])/;

/** Signs no reader of the words can say: those of private fonts, codes of TeX, and signs of mathematics left as they are. */
const RAW = /[\ue000-\uf8ff\ufffd\u0000-\u0008\u000e-\u001f]|\\[A-Za-z]{2,}|unknown symbol/u;
const UNNAMED = /(?![−<>=+|~^`¬±×÷□■◇◆○●△▵▲▽▼☆★♠♣♥♦♭♯♮✓✗°])[\p{Sm}\p{So}\p{Sk}]/u;

/** Signs that fonts and Unicode have under several names, each row as its first. */
const SAME = new Map(['≤⩽≦', '≥⩾≧', '∪⋃', '∩⋂', '⊕⨁', '⊗⨂', '⊙⨀', '∧⋀', '∨⋁', '⊎⨄', '∫∮⨍⨏⨎⨖∱∲∳⨑', '×⨉', '*∗⋆★☆', '∅⌀', '\\∖⧵', '⊥⟂⫫', '△▵▲', '▽▿▼', '◇⋄♢◊◆', '▷▹⊳▶', '◁◃⊲◀', '□◻▢■', '•∙·⋅●', '◦∘○°◯', '≺⪯≼', '≻⪰≽'].flatMap((row) => [...row].map((c) => [c, row[0]])));
/** What may be drawn as part of another sign or of several: strokes, arrows, roots, dots, signs with one over the other. ∆ is a letter. */
const PARTS = /[-−=/|∣‖∥⦀⫴\u2190-\u21ff\u27f0-\u27ff\u2900-\u297f╌∼≅≃≐≑≔≕≗≜≝≞≟⊢⊨∆√⌜⌝⌞⌟\u239b-\u23b9\u20d3⋯⋮⋱⋰⋈▷◁…∅∶∷⊩⊓⊔⊏⊐⌣⫝•◦‹<>⟨⟩^~¯_\\\p{Sk}]/u;
const firmIn = (text) => [...text.normalize('NFKD')].map((c) => SAME.get(c) || c).filter((c) => /[\p{Sm}\p{So}*]/u.test(c) && !PARTS.test(c));

/** Whether a letter has an accent of its own: its place may be that of the accent. */
const isAccented = (p) => /\p{M}/u.test(`${p.text}${p.reads?.text || ''}`.normalize('NFKD'));

/** Which letters of a formula stand higher or lower than its line, by their places on the page: "x1" raised, "i-1" lowered, "y0". */
function scriptsOnPage(chars) {
  const size = maxOf(chars.map((p) => p.size));
  // a letter with an accent has the accent's place
  const large = chars.filter((p) => !p.reads && p.text !== '/0' && p.size > 0.93 * size && !/\p{M}/u.test(p.text) && !isAccented(p));
  if (!large.some((p) => /[\p{L}\p{N}]/u.test(p.text))) return null;
  const line = large[0].y;
  // more than one line, also where the other holds only letters with accents, or a fraction
  if (chars.some((p, i) => i && p.x < chars[i - 1].x - 3 * size && Math.abs(p.y - chars[i - 1].y) > 0.6 * size)) return null;
  if (large.some((p) => Math.abs(p.y - line) > 0.05 * size) || chars.some((p) => Math.abs(p.y - line) > 0.9 * size)) return null;
  return chars.map((p) => ({ p, script: p.reads || p.text === '/0' ? null : p.y > line + 0.12 * size ? 1 : p.y < line - 0.08 * size ? -1 : p.size > 0.93 * size ? 0 : null }));
}

/** Greek letters by the names they are told with. */
const NAMES_OF_LETTERS = new Map(Object.entries({ alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', ell: 'l', Celsius: 'C', Fahrenheit: 'F', squared: '2', cubed: '3', cube: '3' }));
/** What the words say about the formula's build, with letters and numbers that are none of its own. */
const FRAMEWORK = /\ba diagram of boxes;(?: (?:one row|\d+ rows) of[^;]*;)?|\b(?:a value in )?\d+ cases(?=;)|\bcase \d+:|\bend cases\b|\ba (?:table|matrix|diagram) of (?:\d+|one) rows?\b|, with a line (?:after|between all) (?:columns?|rows?)[^;]*(?=;)|, vertical line(?=,)|\b(?:is|not) a (?=(?:proper )?su[bp]|normal|partition of)|\brow \d+(?: column \d+)?:|\bWeierstrass p\b|\bexists a(?= unique\b)|(?<=\bat (?:most|least) )a(?= constant\b)|\bturned [FG]\b|, with (?:an?|two) [a-z ]+,|(?<=\bcircled )capital S\b|-(?:th|st|nd|rd)\b|(?<=\d)(?:th|st|nd|rd)\b/g;

/** The T or other sign of a transposed matrix, which is told by what it means. */
const TRANSPOSE = 'transpose';
/** The single letters and the numbers a formula is told with, in order; the ℜ of \Re is told by what it means. */
const saidIn = (words) => (words.replace(FRAMEWORK, ' ').replace(/\bper minute\b/g, ' ').replace(/\bequals in distribution\b/g, 'equals d').replace(/\bthe real part(?: of)?\b/g, 'capital R').replace(/\bthe imaginary part(?: of)?\b/g, 'capital I').replace(/\binverse (?=(?:hyperbolic )?(?:co)?(?:sine|tangent)\b)/g, '1 ').match(/\d+(?:[.,]\d+)*|\.\d+|[\p{L}\p{M}]+/gu) || []).flatMap((w, i, list) => {
  if (w === 'transpose') return [TRANSPOSE];
  const letter = NAMES_OF_LETTERS.get(w) || (/^(?:\p{L}\p{M}*|[.,\d]+)$/u.test(w) ? w : null);
  return letter ? [list[i - 1] === 'capital' ? letter.toUpperCase() : letter] : [];
}).flatMap((x) => (x === TRANSPOSE ? [x] : signsIn(x)));
/** The same of its MathML; names of several letters are words there too. */
const writtenIn = (leaves) => leaves.flatMap((l) => {
  if (l.isTranspose) return [TRANSPOSE];
  // \\SI{1.2}{T}
  if (l.isUnit) return [];
  // s.t. is told as "subject to"
  if (l.isMeant) return [];
  // the o of 54.7^o
  if (l.isDegree) return [];
  // ① is told as a circled 1
  if (l.tag === 'mtext') return saidIn(l.text.replace(/[①-⑳Ⓐ-⓪]/gu, (c) => ` ${c.normalize('NFKC')} `));
  // µm is told as micrometers
  if (/^[μµ]\p{Script=Latin}+$/u.test(l.text)) return [];
  // dk1, a name with its number, and P@5 and mAP50, kept whole
  if (/^(?:[A-Za-z]{2,4}\d{1,2}|[A-Za-z]+@?\d[A-Za-z\d]*\u2063)$/.test(l.text) && l.tag === 'mi') return saidIn(l.text);
  // aleph and its like are signs with names of their own
  const letters = [...l.text.normalize('NFKC')].filter((c) => /\p{L}/u.test(c) && !/\p{Script=Hebrew}/u.test(c));
  if (/\p{Script=Hebrew}|[ℵℶℷℸ]/u.test(l.text)) return [];
  return letters.length > 1 && /^\p{Script=Latin}+$/u.test(letters.join('')) && !/\p{N}/u.test(l.text) ? saidIn(l.text) : signsIn(l.text);
});

/** Whether the words and the MathML of a formula name other letters and numbers, or name them in another order. */
function differs(said, xml, leaves) {
  // i^{th} is "i-th"; letters side by side with nothing between them are a word
  const read = xml.replace(/ℜ𝔢/g, 'ℜ').replace(/ℑ𝔪/g, 'ℑ').replace(/<mi [^>]*intent="_the-sum"[^>]*>Σ<\/mi>/g, '<mo>∑</mo>').replace(/<mrow(?: arg="\w+")? intent="_\w+">((?:<mi>\p{L}<\/mi>)+)<\/mrow>/gu, (all, letters) => `<mi>${letters.replace(/<[^>]*>/g, '')}</mi>`).replace(/(?:<mi>[A-Za-z]<\/mi>){4,}/g, (all) => `<mi>${all.replace(/<[^>]*>/g, '')}</mi>`).replace(/(<msup intent="_\(\$b,_(?:th|st|nd|rd)\)">.*?)<mrow>(?:<m[in][^>]*>\w<\/m[in]>){2}<\/mrow><\/msup>/g, '$1</msup>');
  const own = read === xml ? leaves : leavesOf(read);
  // ℘ is a sign, and told as a script p
  const [a, b] = [saidIn(xml.includes('℘') ? said.replace(/\bscript p\b/g, ' ') : said), writtenIn(own)];
  if (a.join() === b.join()) return null;
  const [lost, added] = [moreIn(countOf(b), countOf(a)), moreIn(countOf(a), countOf(b))];
  if (lost.length || added.length) return { lost, added };
  // the degree of a root is told before it, what is above a sign before what is below
  return /<m(root|underover|subsup|under|over|multiscripts)/.test(xml) ? null : { lost, added };
}

/** A letter that formulas have in a font known by its name, and in one that nobody knows: a script E told as the E beside it. */
function checkFaces(doc, note) {
  const known = new Set();
  const strange = new Map();
  const visit = (y, x) => {
    if (!y || typeof y !== 'object') return;
    if (Array.isArray(y)) { for (const z of y) visit(z, x); return; }
    if (y.type === 'mi' && /^[A-Z]$/.test(y.text)) { if (!y.strangeFont) known.add(y.text); else if (!strange.has(`${y.strangeFont} ${y.text}`)) strange.set(`${y.strangeFont} ${y.text}`, { x, font: y.strangeFont, letter: y.text }); }
    for (const key of ['kids', 'rows', 'base', 'script', 'low', 'high', 'top', 'bottom']) visit(y[key], x);
  };
  each(doc, (x) => { if (x.role === 'Formula') visit(x.tree, x); });
  const told = new Set();
  for (const { x, font, letter } of strange.values()) {
    if (!known.has(letter) || told.has(font)) continue;
    told.add(font);
    note('faces', x, `Formulas have the letter ${letter} in two fonts, and nobody knows what kind of letters "${font}" has. Both are read as the same letter`);
  }
}

/** What to type for a sign that LaTeX leaves out where it is typed as itself in a formula. */
const TYPED_AS = new Map([['×', '\\times'], ['±', '\\pm'], ['÷', '\\div'], ['·', '\\cdot'], ['¬', '\\neg'], ['°', '^\\circ'], ['µ', '\\mu']]);
/** The signs typed as themselves in a formula that its page does not show: LaTeX says nothing of them, and all who read miss them. */
function unprintedIn(x) {
  const typed = [...TYPED_AS.keys()].filter((c) => (x.tex || '').includes(c));
  if (!typed.length) return [];
  const same = (text) => [...text.normalize('NFKD')].map((c) => SAME.get(c) || c);
  const shown = new Set(piecesOf(x).filter(isText).flatMap((p) => same(p.text || '')));
  return typed.filter((c) => !same(c).some((s) => shown.has(s)));
}

/** The words of a formula without those its author has for a sign: the "a" of "is a copy of" is no letter of it. */
function withoutOwnWords(x, said) {
  const own = new Set();
  if (x.tree) eachNode([x.tree], (y) => { if (y.isOwnWords && y.said) own.add(y.said); });
  return [...own].reduce((words, w) => words.replaceAll(w, ' '), said);
}

/** Compares the letters and digits a formula shows with those it is told with. */
function checkFormula(x, note, fonts, words) {
  const said = x.alt || '';
  const spelled = /(?:^| )((?:(?:capital )?\p{L} ){4,}(?:capital )?\p{L})(?= |$)/u.exec(said)?.[1].replace(/capital | /g, '');
  if (spelled && words.has(spelled.toLowerCase())) { note('spelled', x, `The word "${spelled}" in a formula is read letter by letter. Set words in formulas with \\mathrm{…} or \\text{…}`); return; }
  if (RAW.test(said)) { note('signs', x, 'A formula holds a sign that nobody can name, so a screen reader cannot say it'); return; }
  // a star in brackets is the number of the formula
  const unnamed = UNNAMED.exec(said.replace(/ \([^()]{1,3}\)$/, ''));
  if (unnamed) { note('unnamed', x, `A formula holds the sign ${unnamed[0]}, for which there are no words here. Many screen readers leave it out`); return; }
  if (!x.mathml) {
    if (x.display && !/\ba diagram of\b/.test(said) && charsOf(x).length > 3 && !piecesOf(x).some((p) => p.kind === 'W' && p.box)) note('bare', x, 'A displayed formula has words, but no MathML, so nobody can walk through it with a screen reader');
    return;
  }
  const leaves = leavesOf(x.mathml);
  const other = differs(withoutOwnWords(x, said), x.mathml, leaves);
  if (other) {
    const [first] = [...other.lost, ...other.added];
    note('spoken', x, `The words of a formula do not say what its MathML says${first ? `: "${first}" is only in ${other.lost.length ? 'the MathML' : 'the words'}` : ', but another order'}. Screen readers that take the one or the other read two different formulas`);
    return;
  }
  const pieces = piecesOf(x);
  // the words of a drawing stand for its letters
  if (pieces.some((p) => p.kind === 'W' && p.box)) return;
  const chars = pieces.filter(isPlaced);
  // a box shown by a drawing has no place that is known
  if (!chars.length && pieces.some(isText)) return;
  // letters whose font does not say what they are
  if (chars.some((p) => p.turned) || pieces.some((p) => isText(p) && (p.unknown !== undefined || /[\ue000-\uf8ff]/.test(p.text) || (!p.text && !p.reads)))) return;
  const letters = chars.filter((p) => p.reads || !LARGE.test(fonts[p.font] || ''));
  // blackboard digits have the places of signs in their fonts
  const digitOf = (p) => { const [digit, told] = { '⊬': ['0', '𝟘'], '⊮': ['1', '𝟙'] }[p.text] || []; return digit && leaves.some((l) => l.text.includes(told)) ? digit : ''; };
  // << is ≪ typed as two signs
  const isTwice = (c) => /[≪≫]/.test(c) && letters.some((p, i) => p.text === (c === '≪' ? '<' : '>') && letters[i + 1]?.text === p.text);
  const page = letters.flatMap((p) => (digitOf(p) ? [digitOf(p)] : p.text === '/0' ? [] : signsIn(p.text)));
  const told = leaves.flatMap((l) => signsIn(l.text));
  // ∪-shaped is told as the letter it looks like
  if (letters.length === 1 && /^[∪∩∨∧⊂⊥⊤]$/.test(letters[0].text) && /^[UVCT]$/.test(told.join(''))) return;
  // small capitals are capitals on the page
  const fold = (list) => countOf(page.length === told.length ? list.map((c) => c.toLowerCase()) : list);
  // a 1 and an l or another 1 in one another are one sign, the identity
  let doubled = leaves.filter((l) => l.text === '𝟙').length;
  // nor are the I and the P of an old ℙ two letters
  const isStroked = leaves.some((l) => /^[𝔹𝔻𝔼𝔽ℍ𝕂𝕃𝕄ℕℙℝ]$/u.test(l.text));
  let stroked = leaves.filter((l) => /^[𝔹𝔻𝔼𝔽ℍ𝕂𝕃𝕄ℕℙℝ]$/u.test(l.text)).length;
  const lost = moreIn(fold(page), fold(told)).filter((c) => !(/^[1l]$/.test(c) && doubled-- > 0) && !(/^i$/i.test(c) && stroked-- > 0));
  const added = moreIn(fold(told), fold(page));
  // the words for a drawing or for what is struck out stand only in the MathML
  if (!lost.length && added.length && countOf(leaves.filter((l) => l.tag === 'mtext' && signsIn(l.text).length > 2).flatMap((l) => signsIn(l.text))).size && !moreIn(countOf(added), countOf(leaves.filter((l) => l.tag === 'mtext').flatMap((l) => signsIn(l.text)))).length) return;
  if (lost.length || added.length) {
    // one or two may be a font nobody knows; a whole formula is one told in a wrong place
    note(added.length > 4 && !lost.length ? 'hollow' : 'letters', x, lost.length
      ? `A formula shows ${lost.slice(0, 5).map((c) => `"${c}"`).join(', ')}${lost.length > 5 ? ' and more' : ''} on the page, but is told without ${lost.length > 1 ? 'them' : 'it'}`
      : `A formula is told with ${added.slice(0, 5).map((c) => `"${c}"`).join(', ')}${added.length > 5 ? ' and more' : ''}, which the page does not show there`);
    return;
  }
  const under = chars.find((p) => /[\u0316-\u0319\u031c-\u0320\u0323-\u0333]/.test(p.text.normalize('NFD')));
  if (under && !/<munder|<msub|[\u0316-\u0333]/.test(x.mathml.normalize('NFD'))) { note('letters', x, `A formula shows a mark below "${[...under.text.normalize('NFKD')][0]}" on the page, but is told with one above it or none`); return; }
  // the parts of large signs have no names of their own, and ∪ upside down is told as ∩
  if (!letters.some((p) => p.frame?.[3] < 0) && !chars.some((p) => LARGE.test(fonts[p.font] || '') && !p.reads)) {
    const [drawn, named] = [new Set(letters.flatMap((p) => firmIn(p.text))), new Set(leaves.flatMap((l) => firmIn(l.text)))];
    const [gone, instead] = [[...drawn].find((c) => !named.has(c)), [...named].find((c) => !drawn.has(c) && !isTwice(c))];
    if (gone) { note('letters', x, `A formula shows the sign ${gone} on the page, but is told ${instead ? `with ${instead} instead` : 'without it'}`); return; }
    // other signs may be drawn with lines
    if (instead && (drawn.size || /[+×≤≥∈⊂⊆∪∩∞∂∇≈]/u.test(instead))) { note('letters', x, `A formula is told with the sign ${instead}, which the page does not show there`); return; }
  }
  if (leaves.some((l) => l.script === null && signsIn(l.text).length) || !leaves.some((l) => l.script === 0 && signsIn(l.text).length)) return;
  const shown = scriptsOnPage(letters);
  if (!shown) return;
  const places = (list) => countOf(list.filter(([c]) => /[\p{L}\p{N}]/u.test(c)).map(([c, s]) => `${c.toLowerCase()}${s}`));
  const sure = shown.filter((s) => s.script !== null && !isAccented(s.p));
  const a = places(sure.flatMap(({ p, script }) => signsIn(p.text).map((c) => [c, script])));
  const b = places(leaves.flatMap((l) => signsIn(l.text).flatMap((c) => (l.deep ? [-1, 0, 1] : [l.script]).map((script) => [c, script]))));
  // a double-struck 1 may be drawn by two signs, 1 and 1 or l
  const isDoubled = leaves.some((l) => l.text === '𝟙');
  const [wrong] = moreIn(a, b).filter((c) => !(c === 'i0' && isStroked) && !(isDoubled && /^[1l]-?\d$/.test(c)));
  if (wrong) note('scripts', x, `In a formula "${wrong.replace(/-?\d$/, '')}" stands ${{ 1: 'raised', '-1': 'lowered', 0: 'on the line' }[/-?\d$/.exec(wrong)[0]]} on the page, but is told in another place`);
}

// ---- tables

/** The rows of a table as cells with the row and column where each stands: { cell, row, column, columns, rows, head }. */
function gridOf(table) {
  const taken = new Set();
  const out = [];
  table.kids.filter((r) => r.role === 'TR').forEach((r, row) => {
    let column = 0;
    for (const cell of r.kids) {
      while (taken.has(`${row} ${column}`)) column++;
      const [columns, rows] = [cell.columns || 1, cell.rows || 1];
      for (let i = 0; i < rows; i++) for (let j = 0; j < columns; j++) taken.add(`${row + i} ${column + j}`);
      out.push({ cell, row, column, columns, rows, head: cell.role === 'TH' && cell.scope !== 'Row' });
      column += columns;
    }
  });
  return out;
}

/** Where some characters stand along their own lines, or null. */
function areaOf(chars) {
  if (!chars.length) return null;
  const area = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, size: 0 };
  for (const p of chars) {
    area.x0 = Math.min(area.x0, p.x);
    area.x1 = Math.max(area.x1, p.x2 ?? p.x);
    area.y0 = Math.min(area.y0, p.y);
    area.y1 = Math.max(area.y1, p.y);
    area.size = Math.max(area.size, p.size);
  }
  return area;
}

const BOLD = /bx|bold|bd|dem[iy]|heavy|black|-b\b|[a-z]b\d?[a-z]?\d*$|b[78][ty]|Lin(?:Libertine|Biolinum)M?T[BZ]/i;
const middleOf = (a) => (a.x0 + a.x1) / 2;

function checkTable(x, note, { fonts, byPage, owner, rules, hidden }) {
  const grid = gridOf(x).map((c) => ({ ...c, chars: charsOf(c.cell) }));
  const all = grid.flatMap((c) => c.chars);
  if (!all.length) return;
  const turned = (p) => (p.turned ? p.turned.map((v) => Math.round(v * 10)).join() : '');
  const direction = turned(all[0]);
  // turned heads stand in columns of their own making
  if (all.some((p) => turned(p) !== direction)) return;
  const told = (c) => short(wordsOf(c.chars), 30);
  for (const page of new Set(all.map((p) => p.stream.page))) {
    const cells = grid.map((c) => ({ ...c, area: areaOf(c.chars.filter((p) => p.stream.page === page)) })).filter((c) => c.area);
    // a cell stands in its column when it is over or under the others there
    const columns = Map.groupBy(cells.filter((c) => c.columns === 1), (c) => c.column);
    const overlaps = (a, b, by = 0) => a.x0 < b.x1 - by && b.x0 < a.x1 - by;
    for (const c of cells) {
      const right = cells.find((d) => d.row === c.row && d.column >= c.column + c.columns && d.area.x0 < c.area.x0 - 0.5 * c.area.size && d.area.x1 < c.area.x1 - 0.5 * c.area.size);
      if (right) { note('cells', x, `In a table "${told(right)}" stands left of "${told(c)}" on the page, but is read as if it stood right of it`); return; }
      const low = cells.find((d) => d.column === c.column && d.row >= c.row + c.rows && d.area.y0 > c.area.y1 + 0.3 * c.area.size);
      if (low) { note('cells', x, `In a table "${told(low)}" stands above "${told(c)}" on the page, but is read as if it stood below it`); return; }
      if (c.columns > 1) continue;
      const others = columns.get(c.column).filter((d) => d !== c && !d.head);
      if (c.head || others.length < 2 || others.some((d) => overlaps(c.area, d.area))) continue;
      const other = [...columns].find(([n, list]) => n !== c.column && list.filter((d) => d.row !== c.row && !d.head).length > 1 && list.filter((d) => d.row !== c.row && !d.head).every((d) => overlaps(c.area, d.area, 0.1 * c.area.size)));
      if (other && !cells.some((d) => d.row === c.row && d.column === other[0])) { note('cells', x, `In a table "${told(c)}" stands in column ${other[0] + 1} on the page, but is read as column ${c.column + 1}`); return; }
    }
    // a title over several columns stands over their middle
    for (const c of cells.filter((d) => d.head && d.columns > 1)) {
      const under = cells.filter((d) => d.row >= c.row + c.rows && d.columns === 1 && !d.head && overlaps(c.area, d.area, 0.2 * c.area.size));
      const outside = under.find((d) => (d.column < c.column || d.column >= c.column + c.columns) && Math.abs(middleOf(d.area) - middleOf(c.area)) < 0.5 * (c.area.x1 - c.area.x0));
      if (outside) { note('cells', x, `In a table the head "${told(c)}" stands over "${told(outside)}" on the page, but is not told for it`); return; }
    }
    // words between the table's own
    const area = areaOf(cells.flatMap((c) => c.chars).filter((p) => p.stream.page === page));
    const lost = (byPage.get(page) || []).filter((p) => turned(p) === direction && p.x > area.x0 && p.x2 < area.x1 && p.y > area.y0 && p.y < area.y1 && !owner.get(p)?.tables.has(x) && !owner.get(p)?.apart);
    // a wide table may reach over the text beside it
    const beside = new Set((byPage.get(page) || []).filter((p) => p.y > area.y0 && p.y < area.y1 && (p.x < area.x0 || p.x2 > area.x1)).map((p) => owner.get(p)));
    if (lost.length > 2 && core(wordsOf(lost)).length > 2 && !lost.some((p) => beside.has(owner.get(p)))) { note('cells', x, `The words "${short(wordsOf(lost), 40)}" stand inside a table on the page, but are not read as part of it`); return; }
    // a tick or a cross that is taken for what fills a line
    const sign = (hidden.get(page) || []).find((p) => p.x > area.x0 && p.x2 < area.x1 + area.size && p.y > area.y0 - 1 && p.y < area.y1 && !owner.has(p));
    if (sign) { note('marks', x, `The sign ${sign.text} stands in a cell of a table on the page, but is not read`); return; }
  }
  checkHead(x, grid, note, fonts, rules);
}

const sayHead = (rows) => `Say how many rows the head has in a comment line above the table: % !header = ${rows === 1 ? 'first row' : `${rows} rows`}`;

/** How many rows stand above the first line drawn across a whole table below its first row, when lines are used as in books: around the table and below its head; else 0. */
function headByLines(grid, rows, rules) {
  const chars = grid.filter((c) => c.row < 5).flatMap((c) => c.chars);
  const page = chars[0]?.stream.page;
  if (!page || chars.some((p) => p.turned || p.stream.page !== page)) return 0;
  const area = areaOf(grid.flatMap((c) => c.chars).filter((p) => p.stream.page === page));
  // a line may be drawn in parts, a column each
  const lines = [];
  for (const { box: [x0, y0, x1] } of rules.get(page) || []) {
    if (x1 < area.x0 || x0 > area.x1 || y0 > area.y1 + 2 * area.size || y0 < area.y0 - 2 * area.size) continue;
    const line = lines.find((l) => Math.abs(l.y - y0) < 1) || lines[lines.push({ y: y0, parts: [] }) - 1];
    line.parts.push([x0, x1]);
  }
  const whole = lines.filter(({ parts }) => {
    let reach = area.x0 + 0.5 * area.size;
    for (const [x0, x1] of parts.sort((a, b) => a[0] - b[0])) if (x0 <= reach + 1) reach = Math.max(reach, x1);
    return reach > area.x1 - 0.5 * area.size;
  }).map((l) => l.y).sort((a, b) => b - a);
  const heights = Array.from({ length: rows }, (_, r) => areaOf(grid.filter((c) => c.row === r && c.rows === 1).flatMap((c) => c.chars).filter((p) => p.stream.page === page)));
  const [first] = heights;
  if (!first || whole.length < 2 || whole[0] < first.y1) return 0;
  const below = whole.find((y) => y < first.y0);
  if (below === undefined) return 0;
  const head = heights.findIndex((h) => h && h.y1 < below);
  // lines around every row, and those of groups, say nothing of a head
  if (head < 1 || head > 3 || whole.filter((y) => y < below).length > Math.max(1, (rows - head) / 3)) return 0;
  const words = grid.filter((c) => c.row < head && c.column).flatMap((c) => c.chars);
  return words.some((p) => /\p{L}/u.test(p.text)) ? head : 0;
}

/** Whether the rows above the head's line, or the bold ones at the top of a table, are its head. */
function checkHead(x, grid, note, fonts, rules) {
  // the author has said it, or hears elsewhere that no head was found
  if (x.said || x.head === 0 || x.alternates) return;
  const rows = maxOf(grid.map((c) => c.row)) + 1;
  const ruled = headByLines(grid, rows, rules);
  if (ruled) {
    const open = grid.find((c) => c.row < ruled && c.chars.length && c.cell.role !== 'TH');
    if (open) { note('head', x, `In a table "${short(wordsOf(open.chars), 30)}" stands above the line that ends the head, but is not told as part of the head. ${sayHead(ruled)}`); return; }
  }
  const isBold = (r) => {
    const cells = grid.filter((c) => c.row === r && c.chars.length);
    const words = cells.flatMap((c) => c.chars).filter((p) => /\p{L}/u.test(p.text));
    // a bold name before numbers or ticks is that of the row
    if (cells.length > 1 && !cells.some((c) => c.column && c.chars.some((p) => /\p{L}/u.test(p.text)))) return false;
    return words.length ? words.every((p) => BOLD.test(fonts[p.font] || '')) : null;
  };
  let bold = 0;
  while (bold < Math.min(rows, 5) && isBold(bold)) bold++;
  if (!bold || bold === rows || isBold(bold) === null) return;
  const first = grid.find((c) => c.row < bold && c.chars.length && !c.head && c.cell.role !== 'TH');
  if (first) note('head', x, `In a table "${short(wordsOf(first.chars), 30)}" is bold as its head is, but is not told as part of the head. ${sayHead(bold)}`);
}

// ---- what LaTeX has noted: headings, captions, labels

/** The words of a piece of LaTeX that are surely on the page as typed: those between its commands and formulas. */
const fragmentsOf = (tex) => tex.replace(/\\(?:numberline|ignorespaces|protect|relax|space|nobreakspace)\b\s?/g, ' ').replace(/\\(['`^"~=.]|[cvuHkrdb]\b)\s*\{?\\?([A-Za-z])\}?/g, '$2')
  .replace(/\\(emph|text[a-z]*)\b/g, '').split(/\$[^$]*\$|\\\([\s\S]*?\\\)|\\[A-Za-z@]+\*?(?:\s*\[[^\]]*\])?(?:\s*\{[^{}]*\})*|\\./).map(core).filter(Boolean);

/**
 * What the .aux files say: { contents: [{ list, kind, number, fragments, page, anchor }], labels: anchor -> [number, page, title …], cited: key -> [number, year, authors] }.
 * Only those in `dir` are read. They were written by the document, so they are only read as far as they have the usual form.
 */
function readAux(file, dir, seen = new Set()) {
  const out = { contents: [], labels: new Map(), cited: new Map() };
  let text;
  try {
    if (!within(dir, file) || seen.has(file) || seen.size > 200 || fs.statSync(file).size > MOST_AUX) return out;
    seen.add(file);
    text = fs.readFileSync(file, 'utf8');
  } catch { return out; }
  for (const line of text.split('\n')) {
    let m = /^\\@writefile\{(\w+)\}\{\\contentsline ?/.exec(line);
    if (m) {
      const [kind, inside, page, anchor] = groupsAt(line, m[0].length, 4);
      if (page === undefined) continue;
      const at = /\\numberline ?/.exec(inside);
      let [number = ''] = at ? groupsAt(inside, at.index + at[0].length, 1) : [];
      let words = at ? inside.slice(at.index + at[0].length + number.length + 2) : inside;
      // amsart: \tocsection {Appendix}{A}{Words}
      const ams = /^\\toc[a-z]+ ?/.exec(inside);
      if (ams) [, number = '', words = ''] = groupsAt(inside, ams[0].length, 3);
      out.contents.push({ list: m[1], kind, number: core(number), fragments: fragmentsOf(words), words, page, anchor });
      continue;
    }
    m = /^\\newlabel\{[^{}]*\}/.exec(line);
    if (m) {
      const [inside] = groupsAt(line, m[0].length, 1);
      const [number, page, title, anchor] = inside === undefined ? [] : groupsAt(inside, 0, 4);
      if (!anchor) continue;
      if (!out.labels.has(anchor)) out.labels.set(anchor, []);
      out.labels.get(anchor).push({ number, page, title });
      continue;
    }
    m = /^\\bibcite\{([^{}]*)\}/.exec(line);
    if (m) { const [value] = groupsAt(line, m[0].length, 1); if (value !== undefined) out.cited.set(m[1], /^\{/.test(value) ? groupsAt(value, 0, 4) : [value]); continue; }
    m = /^\\@input\{([^{}]+\.aux)\}/.exec(line);
    if (m) {
      const inner = readAux(path.resolve(path.dirname(file), m[1]), dir, seen);
      append(out.contents, inner.contents);
      for (const key of ['labels', 'cited']) for (const [k, v] of inner[key]) out[key].set(k, v);
    }
  }
  return out;
}

/** Whether all fragments stand in `text` one after the other. */
function holds(text, fragments) {
  let from = 0;
  return fragments.every((f) => { const k = text.indexOf(f, from); from = k + f.length; return k >= 0; });
}

const DEPTHS = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5, subparagraph: 6 };

/** Holds the headings and captions of the document against the lists LaTeX writes of them. */
function checkContents(doc, title, { contents }, note) {
  const headings = [];
  const captions = [];
  const paragraphs = [];
  each(doc.filter((x) => x.role !== 'TOC'), (x) => {
    if (x === title) return;
    if (/^H\d?$/.test(x.role)) headings.push({ x, text: core(textOf(x)) });
    else if (x.role === 'Caption') captions.push({ x, text: core(textOf(x)) });
    else if (x.role === 'P') paragraphs.push({ x, text: core(textOf(x)) });
  });
  const open = [];
  let isLost = false;
  let last = -1;
  for (const entry of contents) {
    const size = entry.fragments.join('').length;
    const isHeading = entry.list === 'toc' && Object.hasOwn(DEPTHS, entry.kind);
    if (!isHeading && !/^(lof|lot|lol)$/.test(entry.list)) continue;
    // too little to know it by
    if (size + entry.number.length < 4 || !size) continue;
    const what = isHeading ? 'heading' : 'caption';
    const list = isHeading ? headings : captions;
    const start = entry.fragments.map((f) => f.slice(0, 40));
    // some classes write another number into the list than they set: II-A for A
    const isHere = (h) => !h.used && holds(h.text, start) && h.text.indexOf(start[0]) < 16;
    const fits = [(h) => isHere(h) && (!entry.number || h.text.includes(entry.number)), (h) => isHere(h) && h.text.length < 1.3 * size + 12];
    // of two with the same words the next one
    const reached = isHeading ? last : -1;
    const at = [...fits.map((is) => list.findIndex((h, i) => i > reached && is(h))), ...fits.map((is) => list.findIndex(is))].find((i) => i >= 0) ?? -1;
    const own = list[at];
    // \section*{Declarations} is in no list, but what follows it stands under it and not under the section before
    if (own && isHeading) for (const h of headings.slice(last + 1, at)) { const level = Number(h.x.role[1]); if (level) while (open.length && open.at(-1).level >= level) open.pop(); }
    if (own && isHeading) last = at;
    if (own) {
      own.used = true;
      if (isHeading) {
        const level = Number(own.x.role[1]);
        const depth = DEPTHS[entry.kind];
        // levels have no gaps, so only the heading it stands under and the one like it before tell where it belongs
        while (open.length && open.at(-1).depth > depth) open.pop();
        const like = open.at(-1)?.depth === depth ? open.pop() : null;
        const above = open.at(-1);
        open.push({ depth, level });
        // one heading on a wrong level moves those behind it; the sections in an appendix that is a \part are told as those before it
        if (!isLost && level && level < 6 && ((like && like.level !== level) || (above?.depth && above.level >= level))) { isLost = true; note('levels', own.x, `The heading "${short(textOf(own.x))}" is told on another level than it has in the document`); }
      }
      continue;
    }
    // a short form in the list of contents stands nowhere else
    const lead = entry.number + entry.fragments[0].slice(0, 40);
    const lost = lead.length > 5 && !(isHeading && list.some((h) => h.text.length > 12 && core(entry.words).includes(h.text))) && !list.some((h) => holds(h.text, start)) && paragraphs.find(({ text }) => (isHeading ? text.startsWith(lead) && (!!entry.number || text.length < lead.length + 4) : /^\p{L}{2,12}/u.test(text) && text.slice(0, 12 + lead.length).includes(lead)));
    if (lost) note(isHeading ? 'contents' : 'caption', lost.x, `"${short(textOf(lost.x))}" is a ${what} in the document, but is told as ordinary text`);
  }
}

// ---- looks of headings

/** How theorems and their like begin. Some classes set all of one like a heading. */
const THEOREM = /^(theorem|lemma|proposition|corollary|definition|remark|example|claim|conjecture|assumption|proof|question|problem|observation|fact|hypothesis)\b/i;

/** The font and size of a character. microtype sets a font a little wider or narrower, as one of its own: cmr10+20. */
const lookIn = (fonts) => (p) => `${(fonts[p.font] || String(p.font)).replace(/[+-]\d+$/, '')} ${Math.round(p.size * 10)}`;

/** What is a heading wherever it stands alone. */
const NAMES = /^(\d+\.? )?(abstract|references|bibliography|acknowledge?ments?|introduction|conclusions?)[.:]?$/i;

/** Compares what is told as a heading, and what is not, with the fonts of the page. */
function checkLooks(doc, title, note, fonts, lines) {
  /** Whether the source has all the words of a heading, and no others, between two braces. */
  const isWhole = (x) => {
    const p = charsOf(x).at(-1);
    const tex = (lines(p?.file) || []).slice(Math.max(0, p?.line - 3), p?.line + 1).join('\n');
    const words = core(textOf(x));
    return [...tex.matchAll(/\{((?:[^{}]|\{[^{}]*\})*)\}/g)].some(([, inner]) => { if (/\\[A-Za-z]*(?:ref|cite)/i.test(inner)) return false; const typed = core(inner.replace(/\\[A-Za-z]+/g, ' ')); return typed.length > 2 && words.endsWith(typed) && words.length < typed.length + 8; });
  };
  const lookOf = lookIn(fonts);
  const blocks = [];
  for (const [i, x] of doc.entries()) if (x.role === 'P' || /^H\d/.test(x.role)) blocks.push({ x, i, chars: charsOf(x) });
  const body = commonest(blocks.filter((b) => b.x.role === 'P').flatMap((b) => b.chars.map(lookOf)));
  if (!body) return;
  checkFigures(doc, (p) => lookOf(p) === body, note);
  const isBody = (p) => lookOf(p) === body;
  const looks = new Map();
  const first = blocks.findIndex((b) => /^H/.test(b.x.role) && b.x !== title);
  const headings = blocks.filter((b) => /^H/.test(b.x.role) && b.x !== title);
  for (const { x, chars } of headings) if (!x.heading?.isHandmade && chars.length && !isBody(chars[0])) looks.set(lookOf(chars[0]), (looks.get(lookOf(chars[0])) || 0) + 1);

  for (const { x, chars } of headings) {
    if (!chars.length) continue;
    const text = textOf(x);
    // what the heading runs into has the font of the text
    const from = chars.findLastIndex((p) => !isBody(p) && /\p{L}/u.test(p.text)) + 1;
    const tail = isBody(chars[0]) ? '' : wordsOf(chars.slice(from));
    if (tail.split(' ').length > 6 && /\p{Ll}{2}/u.test(tail)) note('heading', x, `The heading "${short(text)}" goes on into the text behind it`);
    else if ((text.split(' ').length > 30 && /[.!?]$/.test(text)) || (text.split(' ').length > 25 && chars.filter(isBody).length > 0.6 * chars.length) || (chars.every(isBody) && looks.size && /^\p{Lu}[^.]*(?: [^. ]+){3}\.+$/u.test(text))) note('heading', x, `"${short(text)}" is told as a heading, but looks like ordinary text`);
  }
  blocks.forEach(({ x, i, chars }, k) => {
    if (x.role !== 'P' || !chars.length || x.isTitle || k < first) return;
    const before = blocks[k - 1];
    const [a] = chars;
    const end = before && /^H/.test(before.x.role) && before.i === i - 1 && before.chars.at(-1);
    // a heading that ends in the middle of its words
    const isBeside = end && !/[.:!?]$/.test(end.text) && Math.abs(a.y - end.y) < 0.1 * a.size && a.x > end.x;
    const isNextLine = end && !/[.:!?]$/.test(end.text) && (/^\p{Ll}/u.test(a.text) || /[-–,]$|\b(of|and|the|for|in|an?|to|with|on|by)$/i.test(textOf(before.x))) && a.y < end.y && end.y - a.y < 1.4 * a.size && chars.every((p) => lookOf(p) === lookOf(a));
    if (end && !isBody(end) && lookOf(a) === lookOf(end) && a.stream === end.stream && (isBeside || isNextLine)) {
      const at = chars.findIndex((p) => lookOf(p) !== lookOf(a));
      const rest = wordsOf(at < 0 ? chars : chars.slice(0, at));
      if (core(rest) && !isWhole(before.x)) note('cutoff', before.x, `The heading "${short(textOf(before.x))}" is cut off before "${short(rest, 40)}"`, null, null, { behind: x, until: at < 0 ? null : chars[at] });
      return;
    }
    const text = textOf(x);
    if (NAMES.test(text)) { note('heading', x, `"${short(text)}" names a part of the document, but is told as ordinary text`); return; }
    const next = blocks[k + 1];
    if (looks.has(lookOf(a)) && looks.get(lookOf(a)) > 1 && chars.every((p) => lookOf(p) === lookOf(a) || !/\p{L}/u.test(p.text)) && text.length < 100 && text.length > 3
      && !THEOREM.test(text) && !/[.,;:!?]$|\s\d+$/.test(text) && /^[\p{Lu}\d]/u.test(text) && next && next.chars.length && isBody(next.chars[0]) && next.chars[0].stream === a.stream && next.chars[0].y < chars.at(-1).y - 0.8 * a.size) {
      note('heading', x, `"${short(text)}" looks like the headings of this document, but is told as ordinary text. If it is one, use the command for headings, as \\subsection*{…}`);
    }
  });
}

// ---- lists, notes, links

const LISTS = /^(itemize|enumerate|description)$/;

/** Whether every \item begins an item of its own. */
function checkItems(doc, { events }, at, byMoment, owner, note) {
  const within = new Map();
  each(doc, (x) => {
    if (x.role !== 'LI') return;
    for (const p of piecesOf(x)) within.set(p, x);
  });
  let before = null;
  for (let t = 1; t < events.length; t++) {
    if (events[t]?.code !== 'X' || !/^[IB]\b/.test(events[t].text)) continue;
    let node = at[t];
    while (node && node.kind !== 'V') node = node.up;
    const isSource = events[t].text[0] === 'B' || node?.text === 'thebibliography';
    // \bibitem calls \item; what is made between the two still ends the entry before
    if (events[t].text[0] === 'B' && [1, 2, 3].some((n) => /^I\b/.test((events[t + n]?.code === 'X' && events[t + n].text) || ''))) continue;
    if (!node || !(isSource ? /^thebibliography$/ : LISTS).test(node.text)) continue;
    let first = null;
    // REVTeX looks for the next \bibitem before it sets the last stop of an entry
    for (let m = isSource ? t + 1 : t; m < events.length && !first; m++) {
      if (m > t && events[m].code === 'X' && /^[IB]\b/.test(events[m].text) && !(isSource && events[m].text[0] === 'I')) break;
      if (m > node.to) break;
      // the head of a page that TeX finishes behind the \item is none of its words
      first = (byMoment[m] || []).find((p) => isPlaced(p) && !owner.get(p)?.block?.notice);
    }
    const item = first && within.get(first);
    if (item && item === before?.item && first !== before.first) note('items', null, `"${short(wordsOf(charsOf(item)), 40)}" is one item, but the document has two there`, first);
    if (item) before = { item, first };
    // memoir's list begins with the heading in it
    if (first && !within.has(first) && !/^H/.test(owner.get(first)?.block?.role || '') && owner.has(first) && !owner.get(first).told) note('items', null, `${isSource ? 'An entry of the references' : 'An item of a list'} that begins with "${short(wordsOf(byMoment[first.moment].filter(isPlaced)), 40)}" is told as ordinary text`, first);
  }
}

/** Whether the first words made after each call of a command for headings are told as a heading. */
function checkCalled(doc, { events }, byMoment, owner, lines, note) {
  const begin = events.findIndex((e) => e?.code === 'V' && e.text === 'document');
  const isCall = (e) => e?.code === 'X' && /^H\d\b(?! \})/.test(e.text);
  const called = new Set();
  /** By level: how one that is told as a heading is told. */
  const like = new Map();
  const open = [];
  for (let t = begin + 1; begin >= 0 && t < events.length; t++) {
    if (!isCall(events[t])) continue;
    // a head of a page may call it again
    const place = `${events[t].file} ${events[t].line} ${events[t].column}`;
    if (called.has(place)) continue;
    called.add(place);
    let own = null;
    let isTold = false;
    for (let m = t; m < events.length && !isTold && !(m > t && isCall(events[m])); m++) {
      for (const p of (byMoment[m] || []).filter(isPlaced)) {
        const o = owner.get(p);
        own ??= o || null;
        // keywords and the like may be set between the call and its words
        if (/^H\d/.test(o?.block?.role || '')) {
          isTold = true;
          like.set(events[t].text.slice(0, 2), { role: o.block.role });
          break;
        }
      }
    }
    // \paragraph{} has no words of its own
    if (isTold || /^[^{]{0,14}\{\s*\}/.test(lines(events[t].file)?.[events[t].line]?.slice(Math.max(0, events[t].column - 1)) || '')) continue;
    // {\paragraph{Mills.}} ends its group before the words are set: they are not on the page
    const letters = (t) => t.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
    const [, given = ''] = /^[^{]{0,14}\{([^{}\\$~]{3,})/.exec(lines(events[t].file)?.[events[t].line]?.slice(Math.max(0, events[t].column - 1)) || '') || [];
    if (letters(given).length > 2 && own?.block && !letters(textOf(own.block)).includes(letters(given).slice(0, 20))) continue;
    // a heading may begin a list of contents or stand in a frame; what is told in other words has none
    if (own?.block && !own.told && !own.apart && own.block.role === 'P' && !own.tables.size && !/^H/.test(doc[doc.indexOf(own.block) - 1]?.role || '')) open.push({ x: own.block, level: events[t].text.slice(0, 2), call: events[t] });
  }
  for (const { x, level, call } of open) note('headless', x, `"${short(textOf(x), 40)}" begins with a heading in the document, but is told as ordinary text`, null, null, { like: like.get(level), call });
}

/** Whether each note that has a mark is tied to that mark in the text. */
function checkNotes(doc, title, note) {
  const tied = new Set();
  each(doc, (x) => { for (const y of x.notes || [x.note]) if (y) tied.add(y); });
  // those of the title and the authors have their marks where the class puts them
  const from = doc.findIndex((x) => /^H\d/.test(x.role) && x !== title && !/^\W*(abstract|summary)\W*$/i.test(textOf(x)));
  each(doc, (x) => {
    if (x.role !== 'Note') return;
    const pages = new Set(charsOf({ kids: x.kids }).map((p) => p.stream.page));
    let heading = null;
    each(x.kids, (y) => { if (/^H\d/.test(y.role)) heading ??= y; });
    if (pages.size > 2 || heading) note('swallowed', x, `The footnote "${short(textOf(x), 40)}" does not end where it should: ${heading ? `the heading "${short(textOf(heading), 40)}"` : 'text of the pages behind it'} is read inside it`);
    // what goes on in larger letters is the text again
    const words = charsOf({ kids: x.kids.filter((k) => k.role !== 'Lbl') }).filter((p) => /\p{L}/u.test(p.text));
    const [first] = words;
    const larger = words.filter((p) => p.size > 1.08 * first.size);
    if (!heading && pages.size < 3 && larger.length > 40) note('swallowed', x, `The footnote "${short(textOf(x), 40)}" does not end where it should: "${short(wordsOf(larger), 40)}" is read inside it`);
  });
  each(doc, (x) => {
    if (x.role === 'Note' && !x.marginal && !core(textOf({ kids: x.kids.filter((k) => k.role !== 'Lbl') })) && !charsOf({ kids: x.kids }).some((p) => p.unknown !== undefined)) note('empty', x, 'A footnote is told without any words');
  });
  each(doc.slice(Math.max(0, from)), (x) => {
    if (x.role !== 'Note' || x.marginal || tied.has(x) || x.kids[0]?.role !== 'Lbl') return;
    note('notes', x, `No mark in the text was found for the footnote "${short(textOf(x), 40)}"`);
  });
}

const isNumber = (s) => /^[A-Z]?\.?\d+(\.\d+)*[a-z]?$/.test(s);
const bare = (s) => s.replace(/\\[A-Za-z]+|[{}()[\]\s~]/g, '');
/** Whether a link may show `words` for a number: all of it, the part before or behind a letter or point, 3 or a of 3a. */
const isPartOf = (words, number) => words === number || (words.startsWith(number) && /^[a-z]$/.test(words.slice(number.length))) || words.replace(/^[A-Z]\.?/, '') === number || (number.startsWith(words) && !/^\d/.test(number.slice(words.length))) || (number.endsWith(words) && !/\d$/.test(number.slice(0, -words.length)) && words.length < number.length);

/** Words for what a number counts, hyperref's names for the places, and what to call them. */
const PLACES = [[/^fig(ure)?s?\b/i, /^(sub)?figure\./, 'figure'], [/^tab(le)?s?\b/i, /^table\./, 'table'], [/^sec(tion)?s?\b/i, /^(sub)*section\*?\./, 'section'], [/^eq(uation)?s?\b/i, /^(equation|AMS)\./, 'formula']];

/** Whether a link shows the number, the year or the names of what it leads to, and whether each link is in the text at all. */
function checkLinks(doc, links, placed, owner, { contents, labels, cited }, note) {
  const told = new Set();
  /** The word in front of a link. */
  const before = new Map();
  const walk = (list) => list.forEach((x, i) => {
    if (x.pieces) return;
    if (x.role === 'Link' && list[i - 1]) before.set(x, /(\p{L}+)\.?[\s(]*$/u.exec(textOf(list[i - 1]).slice(-40))?.[1] || '');
    walk(x.kids);
  });
  walk(doc);
  each(doc, (x) => {
    if (x.role !== 'Link') return;
    for (const l of x.links) told.add(l);
    const target = /^\(([\s\S]*)\)$/.exec(x.links[0].target || '')?.[1].replace(/\\([()\\])/g, '$1');
    const said = textOf(x);
    const isCited = target?.startsWith('cite.');
    // Section 3: the number is in the last word
    const words = bare(/^\p{L}{2,}\.?[\s~]*\(?([A-Z]?\.?\d[\d.]*[a-z]?)\)?$/u.exec(said)?.[1] || said);
    if (!target || !words) return;
    if (isCited) {
      const [number = '', year = '', ...names] = cited.get(target.slice(5).replace(/@.*$/, '')) || [];
      const known = core([year, ...names].join(' '));
      const [year4] = /\d{4}/.exec(year) || [];
      if (/^\d{4}[a-z]?$/.test(words) ? year4 && !year.includes(words.slice(0, 4)) : isNumber(words) && isNumber(bare(number)) && !year && words !== bare(number)) {
        note('links', x, `The link "${short(said, 30)}" leads to the source ${year4 || bare(number)}`);
      } else if (known && !/\d/.test(said)) {
        const own = said.split(/[^\p{L}\p{M}]+/u).map(core).filter((w) => w.length > 3 && !/^(etal|and|und|others)$/.test(w));
        if (own.length && !/\\/.test(names.join('')) && !own.some((w) => known.includes(w))) note('links', x, `The link "${short(said, 30)}" leads to the source ${short(names[0].replace(/[{}~]/g, ' '), 30)}`);
      }
      return;
    }
    const [, host] = /^https?:\/\/([\w.-]+\.\w{2,})/i.exec(said) || [];
    const [, leads] = /^https?:\/\/([\w.-]+)/i.exec(target) || [];
    if (host && leads && !leads.toLowerCase().includes(host.toLowerCase().replace(/^www\./, '')) && !/doi|hdl/.test(host + leads)) { note('links', x, `The link "${short(said, 30)}" leads to ${short(leads, 40)}`); return; }
    if (!isNumber(words)) return;
    // Table 1, and a link to figure 1. A label may have the anchor of what stands before it, so the right one has to exist
    const named = PLACES.find(([word]) => word.test(before.get(x) || said));
    const kind = PLACES.find(([, anchor]) => anchor.test(target));
    // a \captionof{table} in a figure has the figure's name for the place
    const isOther = !named || !contents.length || contents.some((c) => c.anchor === target && named[0].test(c.kind));
    const isThere = named && [...labels].some(([anchor, list]) => named[1].test(anchor) && list.some((w) => isPartOf(words, bare(w.number))));
    if (isThere && kind && named !== kind && kind[2] !== 'section' && !isOther) { note('links', x, `The link "${short(`${/^\p{L}/u.test(said) ? '' : before.get(x) || ''} ${said}`, 30)}" leads to a ${kind[2]}`); return; }
    const wants = labels.get(target) || [];
    const numbers = wants.map((w) => bare(w.number)).filter(isNumber);
    if (!numbers.length || numbers.some((n) => isPartOf(words, n)) || wants.some((w) => w.page === words || bare(w.title || '').includes(words))) return;
    note('links', x, `The link "${short(said, 30)}" leads to number ${numbers[0]}`);
  });
  // those of heads and feet are not read either
  const lost = placed.pieces.find((p) => p.link && links.includes(p.link) && !told.has(p.link) && owner.has(p) && !owner.get(p).told);
  if (lost) note('links', null, `The link of "${short(wordsOf(placed.pieces.filter((p) => p.link === lost.link)), 40)}" is not told as a link`, lost);
}

// ---- words of the page

/** What the foot of a table says when it goes on: of no use to those who do not turn pages. */
const GOES_ON = /contin|nextpage|previouspage|fortsetz|fortgesetzt|nächste|suite|página|pagina|продолж/i;

const PICTURE = /picture|tikz|axis|circuit|forest|^xy/i;
/** The outermost drawing around a node, or null. */
function drawingOf(node) {
  let drawing = null;
  for (let n = node; n; n = n.up) if (n.kind === 'V' && PICTURE.test(n.text)) drawing = n;
  return drawing;
}

/** What made a character: `output` the output routine, as it does heads and feet; `picture` a drawing; else `text`. */
function madeBy(node) {
  for (let n = node; n; n = n.up) {
    if (n.kind === 'O') return 'output';
    if (n.kind === 'V' && PICTURE.test(n.text)) return 'picture';
  }
  return 'text';
}

/**
 * Finds words read twice, and words of a page that are not read at all: all of
 * them are looked at, whatever the writer took them for. What a page has that
 * no element has is a head or a foot when it says the same on another page or
 * what is read elsewhere, stands beside the text, or is set there by the
 * output routine. Returns the pages of such words.
 */
function checkWords(doc, placed, at, note, { owner, twice, byPage, wordsOfForm }) {
  if (twice.length) note('twice', null, `"${short(wordsOf(twice))}" is read twice`, twice[0], null, { pieces: twice });
  const read = core(textOf({ kids: doc }));
  const runs = [];
  // a drawing of which anything is told
  const drawn = new Set(placed.pieces.filter((p) => owner.has(p)).map((p) => drawingOf(at[p.moment])));
  for (const [page] of byPage) {
    let run = null;
    for (const p of placed.streams.filter((s) => s.page === page).flatMap((s) => s.pieces)) {
      if (p.kind !== 'G' || !p.text || p.px === undefined || p.isUnseen || p.isOverprint) continue;
      // the report lists what nobody took for anything
      const lost = !owner.has(p) && (p.running || p.repeated || madeBy(at[p.moment]) === 'output');
      const by = lost && madeBy(at[p.moment]);
      if (!lost || (by === 'picture' && (p.isDecoration || drawn.has(drawingOf(at[p.moment]))))) { run = null; continue; }
      if (run?.by !== by || run.repeated !== !!p.repeated) runs.push(run = { page, by, repeated: !!p.repeated, pieces: [] });
      run.pieces.push(p);
    }
  }
  // the words of a page or a picture put in that no element has
  const inForms = new Map();
  for (const p of wordsOfForm ? placed.pieces : []) {
    if (!p.drawn || !p.stream?.page || owner.has(p) || p.isDecoration) continue;
    if (!inForms.has(p.drawn)) { if (inForms.size === MOST_FORMS) break; inForms.set(p.drawn, wordsOfForm(p.drawn) || ''); }
    if (inForms.get(p.drawn)) runs.push({ page: p.stream.page, by: 'form', repeated: false, pieces: [p], said: inForms.get(p.drawn) });
  }
  const pagesOf = new Map();
  for (const r of runs) {
    r.said ??= wordsOf(r.pieces.map(({ kind, text, space, soft }) => ({ kind, text, space, soft })));
    r.words = core(r.said);
    const key = r.words.replace(/\p{N}/gu, '');
    pagesOf.set(key, (pagesOf.get(key) || new Set()).add(r.page));
  }
  const bodies = new Map();
  const told = new Set(placed.pieces.filter((p) => owner.has(p) && p.stream?.page).map((p) => p.stream.page));
  const silent = new Set();
  let compared = 0;
  /** Whether more words than a head has are nowhere else: three in a row are looked for. On a page of which nothing is told four are enough. */
  const isUnheard = (said, page) => {
    if (compared++ > MOST_COMPARED || /intentionally (left )?blank/i.test(said)) return false;
    const list = (said.match(/\p{L}[\p{L}\p{M}'’-]*/gu) || []).slice(0, 100);
    const heard = new Set();
    for (let i = 0; i + 3 <= list.length; i++) if (read.includes(core(list.slice(i, i + 3).join('')))) for (let k = i; k < i + 3; k++) heard.add(k);
    return list.length - heard.size > (told.has(page) ? HEAD_WORDS : 3);
  };
  for (const { page, by, repeated, pieces, said, words } of runs) {
    if (words.length < 6 || !/\p{L}{3}/u.test(words) || GOES_ON.test(words) || /^(table|page)?\d+$/.test(words) || read.includes(words)) continue;
    if (!bodies.has(page)) bodies.set(page, areaOf((byPage.get(page) || []).filter((p) => owner.has(p) && !owner.get(p).apart && !p.turned)));
    const body = bodies.get(page);
    const times = pagesOf.get(words.replace(/\p{N}/gu, '')).size;
    // a foot returns on many pages, also where the text runs into it
    const isFoot = by === 'output' && times > 2;
    const isOnce = times < 2;
    const inside = body && by !== 'form' && !isFoot && pieces.every((p) => !p.turned && p.x > body.x0 - 2 && p.x2 < body.x1 + 2 && p.y > body.y0 + p.size && p.y < body.y1 - p.size);
    // the author typed it: only what returns on other pages, or what is made again, is a head
    const isTyped = by === 'text' && !repeated && isOnce && words.length > 25;
    // what is shipped out again with every page is a head as well
    const isLost = repeated && by === 'text' && isOnce;
    const isMuch = isOnce && isUnheard(said, page);
    if (by === 'picture' ? !isMuch : !(inside || isLost || isTyped || isMuch)) continue;
    silent.add(page);
    note('lost', null, `"${short(said)}" stands on the page, but is not read`, pieces[0], placed.pages.indexOf(page) + 1, { pieces });
  }
  return silent;
}

/** Scripts that set no blank between words. */
const WITHOUT_BLANKS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** Elements whose letters are no part of a word in the text around them. */
const ASIDE = new Set(['Formula', 'Figure', 'Note', 'Reference', 'Lbl', 'Code']);

/** Finds words that two elements share, and words in the text whose letters are read one by one. */
function checkSeams(doc, placed, owner, note) {
  const isLetter = (p) => /^[\p{L}\p{M}]+$/u.test(p?.text || '');
  each(doc, (x) => {
    if (x.role !== 'P' && !/^H/.test(x.role) && x.role !== 'Caption') return;
    const spelled = /(?:^| )((?:[A-Za-z] ){5,}[A-Za-z])(?= |$)/u.exec(x.kids.map((k) => (k.pieces ? wordsOf(k.pieces) : ' . ')).join(' '))?.[1];
    if (spelled) note('apart', x, `"${short(spelled, 40)}" is read letter by letter`);
  });
  let last = null;
  for (const p of placed.pieces) {
    if (!isPlaced(p) || p.running || p.repeated) { if (p.kind === 'G' && p.text) last = null; continue; }
    const [a, one, other] = [last, owner.get(last)?.block, owner.get(p)?.block];
    last = p;
    if (!a || !one || !other || one === other || a.stream !== p.stream || p.turned || a.turned || p.size !== a.size || !isLetter(p) || !isLetter(a)) continue;
    if (Math.abs(p.y - a.y) > 0.05 * p.size || Math.abs(p.x - a.x2) > 0.08 * p.size) continue;
    const near = (from, step) => { let word = ''; for (let i = from; isLetter(placed.pieces[i]) && placed.pieces[i].stream === p.stream && (step > 0 || !placed.pieces[i + 1]?.space) && (step < 0 || i === from || !placed.pieces[i].space); i += step) word = step > 0 ? word + placed.pieces[i].text : placed.pieces[i].text + word; return word; };
    const at = placed.pieces.indexOf(p);
    const [head, tail] = [near(at - 1, -1), near(at, 1)];
    note('cut', null, `The word "${short(head + tail, 40)}" is cut in two: "${short(head, 30)}" and "${short(tail, 30)}" are told in different places`, p);
  }
}

/** Compares where words are parted with the gaps between their letters on the page. */
function checkBlanks(doc, note) {
  const isWord = (p) => /^[\p{L}\p{N}_]+$/u.test(p.text) && !WITHOUT_BLANKS.test(p.text);
  each(doc, (x) => {
    if (['Formula', 'Figure', 'Code', 'Lbl'].includes(x.role)) return;
    for (const { pieces } of x.kids.filter((k) => k.pieces)) {
      const chars = pieces.filter(isPlaced);
      const gapAt = (i) => (chars[i - 1]?.stream === chars[i]?.stream && chars[i] ? (chars[i].x - chars[i - 1].x2 - (chars[i - 1].underscores || []).reduce((sum, width) => sum + width, 0)) / chars[i].size : 0);
      const areWords = chars.map(isWord);
      for (const [i, p] of chars.entries()) {
        const a = chars[i - 1];
        if (!a || !areWords[i] || !areWords[i - 1] || a.stream !== p.stream || p.turned || a.turned || p.cell || a.soft || p.reads || a.reads || p.size !== a.size || Math.abs(p.y - a.y) > 0.02 * p.size) continue;
        const gap = gapAt(i);
        // letters set apart have wide gaps on both sides
        const isWide = gap > 0.3 && gap < 3 && Math.max(gapAt(i - 1), gapAt(i + 1)) < 0.5 * gap;
        if (p.space ? gap < 0.03 && gap > -0.2 : isWide) {
          const near = wordsOf(pieces.slice(Math.max(0, pieces.indexOf(a) - 15), pieces.indexOf(p) + 15));
          note('blanks', x, `${p.space ? 'A word is parted by a blank' : 'Two words are read as one'} here: "${short(near, 45)}"`, p);
          return;
        }
      }
    }
  });
}

/** Words: a drawing with more, in whole lines, is text set in a frame. */
const TEXT_IN_DRAWING = 40;

/** Square points: what covers most of a sheet. */
const A_PAGE = 150000;
/** Lines and grounds: a frame around words has fewer. */
const LINES_OF_A_DRAWING = 3;

/**
 * Finds drawings whose words are told as text, without a word of a picture:
 * words in several places with lines between them. A frame around a word or a
 * block of text is no drawing.
 */
function checkDrawings(placed, at, owner, note) {
  const drawings = new Map();
  for (const p of placed.pieces) {
    if (p.kind !== 'W' && !isPlaced(p)) continue;
    const drawing = drawingOf(at[p.moment]);
    if (drawing && !drawings.has(drawing)) drawings.set(drawing, []);
    drawings.get(drawing)?.push(p);
  }
  for (const pieces of drawings.values()) {
    const chars = pieces.filter(isText);
    const lines = pieces.filter((p) => p.kind === 'W' && p.box);
    // the lines of a figure belong to it, as those of a diagram told as a formula do
    if (!chars.length || lines.length < LINES_OF_A_DRAWING || pieces.some((p) => owner.get(p)?.apart) || lines.some((p) => owner.has(p))) continue;
    const isElsewhere = (p, i) => i > 0 && (p.px - chars[i - 1].px2 > 2 * p.size || p.py - chars[i - 1].py > 1.5 * p.size || chars[i - 1].py - p.py > 2.5 * p.size);
    if (chars.some(isElsewhere)) note('drawing', null, `The words of a drawing, "${short(wordsOf(chars), 40)}", are told as text, and nothing says that there is a picture`, chars[0]);
  }
}

/**
 * Finds pages that a picture or a page of another PDF fills and of which nothing
 * is told, where it has no words that checkWords() missed: a scan. Not where the
 * author asked for that.
 */
function checkPages(placed, owner, silent, note) {
  const told = new Set();
  const filled = new Map();
  for (const p of placed.pieces) {
    const page = p.stream?.page;
    if (!page || told.has(page) || !(isPlaced(p) || (p.box && isImage(p)))) continue;
    if (owner.has(p)) told.add(page);
    else if (!filled.has(page) && isImage(p) && !p.isDecoration && (p.box[2] - p.box[0]) * (p.box[3] - p.box[1]) > A_PAGE) filled.set(page, p);
  }
  for (const [i, page] of placed.pages.entries()) {
    if (filled.has(page) && !told.has(page) && !silent.has(page)) note('page', null, 'A page is filled by a picture or a page of another PDF, and nothing is told of it', filled.get(page), i + 1);
  }
}

/** Finds text that is lost to a listener because it is taken for a drawing. */
function checkFigures(doc, isBody, note) {
  each(doc, (x) => {
    if (x.role !== 'Figure' || !x.picture || x.picture.kind !== 'drawing' || x.described) return;
    const chars = piecesOf(x).filter(isPlaced);
    // lines of running text: many letters on one height, in the font of the text
    const lines = Map.groupBy(chars.filter((p) => !p.turned && isBody(p)), (p) => Math.round(p.y));
    const words = [...lines.values()].map((l) => wordsOf(l).split(' ').filter((w) => /\p{L}{2}/u.test(w)).length).filter((n) => n > 4).reduce((n, m) => n + m, 0);
    if (words > TEXT_IN_DRAWING) note('pictured', x, `A drawing holds text, "${short(wordsOf(chars), 50)}", that nobody hears: only its description is read`);
  });
}

/** Whether text that stands below the title on its page is read before it. */
function checkFront(doc, title, note, pageOf) {
  const [first] = title ? charsOf(title) : [];
  if (!first) return;
  const words = core(textOf(title));
  for (const x of doc.slice(0, doc.indexOf(title))) {
    const chars = charsOf(x);
    const own = core(textOf(x));
    // a supplement has the title once more; a class may put it on two pages from one \maketitle
    if (x.role === 'P' && own.length > 15 && words.includes(own) && chars[0]?.size > 0.98 * first.size && chars[0].stream !== first.stream && (chars[0].file !== first.file || chars[0].place !== first.place)) { note('late', x, `The title "${short(textOf(x), 50)}" is told as ordinary text, and as the title only where it stands again on page ${pageOf(first)}`); return; }
    if (x.role !== 'Note' && !x.notice && chars.length && chars.every((p) => p.stream === first.stream && p.y < first.y - first.size)) { note('late', title, `The title "${short(textOf(title), 50)}" is read only after "${short(textOf(x), 40)}", which stands below it`); return; }
  }
}

/** Whether all words of the title the document names stand in the element that is told as the title. */
function checkTitle({ events }, title, doc, note) {
  const call = events.findLast((e) => e?.code === 'X' && /^title\b/.test(e.text));
  if (!call || !title) return;
  const tex = call.text.slice(5).replace(/\\x([0-9a-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  const all = fragmentsOf(withoutAsides(tex)).filter((f) => f.length > 3);
  const told = core(textOf(title));
  const lost = all.filter((f) => !told.includes(f.slice(0, 60)));
  if (!all.length || lost.length === all.length) return;
  const front = doc.slice(0, 12).filter((x) => x !== title).find((x) => lost.some((f) => core(textOf(x)).startsWith(f.slice(0, 60))));
  if (front) note('title', front, `"${short(textOf(front))}" belongs to the title of the document, but is told apart from it`);
}

/** The lines of a paragraph: { stream, y, x0, x1, size, first, last }, or null for turned text. */
function linesOf(x) {
  const lines = [];
  for (const p of charsOf(x)) {
    if (p.turned) return null;
    const line = lines.at(-1);
    if (!line || p.stream !== line.stream || Math.abs(p.y - line.y) > 0.8 * p.size) lines.push({ stream: p.stream, y: p.y, x0: p.x, x1: p.x2, size: p.size, first: p, last: p });
    else { line.x0 = Math.min(line.x0, p.x); if (p.x2 > line.x1) { line.x1 = p.x2; line.last = p; } }
  }
  return lines;
}

/** Finds paragraphs that are two by their look, and two that are one. */
function checkParagraphs(doc, title, note) {
  const start = Math.max(0, doc.findIndex((x) => /^H\d/.test(x.role) && x !== title));
  const own = new Map(doc.slice(start).filter((x) => x.role === 'P' && !x.float && !x.notice).map((x) => [x, linesOf(x)]).filter(([, lines]) => lines?.length));
  // where most lines of a page begin and end: its columns
  const edges = new Map();
  for (const l of [...own.values()].flat()) {
    if (!edges.has(l.stream)) edges.set(l.stream, { left: [], right: [] });
    edges.get(l.stream).left.push(Math.round(l.x0));
    edges.get(l.stream).right.push(Math.round(l.x1));
  }
  for (const e of edges.values()) for (const side of ['left', 'right']) e[side] = [...countOf(e[side])].filter(([, n]) => n > 3).map(([x]) => x);
  const isAt = (side, l) => edges.get(l.stream)[side].some((x) => Math.abs(x - l[side === 'left' ? 'x0' : 'x1']) < 2.5);
  let last = null;
  for (const x of doc.slice(start)) {
    if (x.float || x.notice || /^(Note|Figure|Table|Sect)$/.test(x.role)) continue;
    const lines = own.get(x);
    if (!lines || x.kids.some((k) => k.role === 'Code')) { last = null; continue; }
    const text = textOf(x);
    const [first] = lines;
    if (last && first.size === last.end.size && /^\p{Ll}{2}/u.test(text) && /[\p{Ll},]$/u.test(last.text) && last.text.length > 40 && isAt('right', last.end) && isAt('left', first) && isAt('left', last.end)) {
      note('split', x, `"${short(text)}" goes on the sentence before it, but is told as a paragraph of its own`);
    }
    // a line that ends early and one behind it that begins with an indent
    const i = x.kids.some((k) => k.role === 'Formula' && k.display) ? -1 : lines.findIndex((l, n) => {
      const before = lines[n - 1];
      const left = before && edges.get(l.stream).left.find((e) => l.x0 > e + 0.7 * l.size && l.x0 < e + 3 * l.size);
      return left !== undefined && before.stream === l.stream && l.y < before.y && Math.abs(before.x0 - left) < 2.5 && before.x1 > left && !isAt('right', before)
        && edges.get(l.stream).right.some((e) => before.x1 < e - 2 * l.size && e > l.x0 && isAt('right', l)) && /[.!?]$/.test(before.last.text) && /^\p{Lu}/u.test(l.first.text) && l.first.size === before.last.size;
    });
    // the head of a theorem, in letters of its own, goes with what it is the head of
    if (i > 0 && (i > 3 || first.first.font === lines[i].first.font)) note('joined', x, 'Two paragraphs are read as one here. An empty line begins a paragraph, \\\\ only ends a line', lines[i].first);
    last = { text, end: lines.at(-1) };
  }
}

/** Whether a paragraph stands above the one read before it. */
function checkOrder(doc, title, note) {
  let last = null;
  let started = false;
  for (const x of doc) {
    if (/^H\d/.test(x.role) && x !== title) started = true;
    if (!started || !/^(P|H\d|L)$/.test(x.role) || x.float || x.notice || x.isAfloat) continue;
    const chars = charsOf(x).filter((p) => !p.turned);
    if (!chars.length) continue;
    const [first] = chars;
    if (last && first.stream === last.end.stream && first.y > last.end.y + 2 * first.size && first.x < last.end.x + first.size && first.x < last.left + 8 * first.size) {
      note('order', x, `"${short(textOf(x))}" stands above "${short(last.text, 40)}" on the page, but is read after it`, null, null, { before: last.x });
    }
    last = { x, end: chars.at(-1), left: minOf(chars.filter((p) => p.stream === chars.at(-1).stream).map((p) => p.x)), text: textOf(x) };
  }
}

// ---- signs of faults met before

/** Fonts of signs alone. */
const SIGNS_ONLY = /^(stmary|wasy|manfnt|bbding|msam|esint|matha|mathb|mathx|MnSymbol[A-F]|umvs|fourier-mam|lasy)/;
const LONE_ACCENT = /(?:^| )[\u0300-\u036f\u20d0-\u20ff¯ˆ˜˙¨´`ˇ˘˚](?: |$)/u;
const NAMED_CAPTION = /^(table|tab\.|figure|fig\.)\s*([\d.]+|[IVX]+|[A-Z]\.?\d+)\s*[:.|]/i;

/** What a formula looks like when it was something else, or was put together wrongly. */
function checkOddFormula(x, note, fonts) {
  const chars = piecesOf(x).filter(isPlaced);
  const page = chars.map((p) => p.text).join('');
  const said = x.alt || '';
  if (/(?:(?:capital )?\p{L} ){4,}/u.test(said) && /^[A-Za-z\d._/-]+$/.test(page) && /[._]/.test(page) && (page.match(/[A-Za-z]/g) || []).length > 5 && chars.every((p) => Math.abs(p.y - chars[0].y) < 0.05 * p.size)) note('filename', x, `"${short(page, 40)}" looks like a name, but is told as a formula`);
  if (LONE_ACCENT.test(said)) {
    if (/[–—]/.test(x.tex || '')) note('dash', x, 'A dash typed between dollar signs prints as another sign here. Close the formula before the dash, or write \\text{–}');
    else note('accent', x, 'In a formula an accent is told without its letter');
  }
  if (chars.some((p) => SIGNS_ONLY.test(fonts[p.font] || '') && /^[A-Za-z]$/.test(p.text))) note('signletter', x, `A sign of a formula is taken for the letter "${chars.find((p) => SIGNS_ONLY.test(fonts[p.font] || '') && /^[A-Za-z]$/.test(p.text)).text}"`);
}

/** The like for the elements of the text. */
function checkOddElements(doc, title, note) {
  const text = (x) => core(textOf(x));
  doc.forEach((x, i) => {
    const next = doc[i + 1];
    if (/^H/.test(x.role) && /^H/.test(next?.role || '') && text(x).length > 4 && text(x) === text(next)) note('echo', next, `The heading "${short(textOf(next))}" is told twice`);
    if (x.role === 'P' && NAMED_CAPTION.test(textOf(x)) && [doc[i - 1], next].some((y) => (y?.role === 'Table' || (y?.role === 'Sect' && y.float)) && !y.kids.some((k) => k.role === 'Caption'))) note('stray', x, `"${short(textOf(x))}" looks like a caption, but is told as ordinary text beside a table or picture without one`);
  });
  each(doc, (x) => {
    if (x.role === 'LI') each(x.kids, (y) => { if (/^H/.test(y.role)) note('listed', y, `The heading "${short(textOf(y))}" is told inside an item of a list`); });
    if (x.role === 'Table') {
      const cells = gridOf(x);
      const width = new Map();
      for (const c of cells) for (let r = c.row; r < c.row + c.rows; r++) width.set(r, (width.get(r) || 0) + c.columns);
      if (new Set(width.values()).size > 1) note('uneven', x, 'The rows of a table have different numbers of columns');
    }
    for (const k of x.role === 'Formula' || x.role === 'Figure' ? [] : x.kids) {
      const p = (k.pieces || []).find((q) => isPlaced(q) && !q.reads && /^\p{L}$/u.test(q.text) && q.x2 !== undefined && Math.abs(q.x2 - q.x) < 0.001);
      if (p) { note('nowidth', x, `The letter "${p.text}" has no width on the page, so it may be part of another sign`, p); break; }
    }
  });
}

/**
 * Notes on where the two readings disagree: [{ kind: 'unsure', check, text, event, page }], `check` its short name.
 * `doc`, `title`, `links`: what finish() returns; `placed`: place()'s; `at`: the tree's
 * moments; `aux`: the .aux file of the document, in the folder `dir` of the project;
 * `lines`: gives those of a file of the author's by its number. `about` of a note: what it speaks of.
 */
function audit({ doc, title, links = [], placed, record, at, aux, dir, lines = () => [], wordsOfForm = null }) {
  found = new WeakMap();
  const notes = [];
  const counts = new Map();
  const pageOf = (p) => (p?.stream?.page ? placed.pages.indexOf(p.stream.page) + 1 : null);
  /** `x`: the element in doubt; `piece`: a character instead of it; `more`: what else it speaks of. */
  const note = (check, x, text, piece = null, page = null, more = null) => {
    counts.set(check, (counts.get(check) || 0) + 1);
    if (counts.get(check) > MOST_NOTES) return;
    const first = piece || charsOf(x).find((p) => p.file) || piecesOf(x)[0];
    notes.push({ kind: 'unsure', check, text, event: first, page: page || pageOf(first), about: { x, piece, ...more } });
  };

  /** For each character: the tables it is in, whether it stands apart from the text, whether it is told in other words, and the block whose words it is among. */
  const owner = new ByPiece(placed.pieces.length);
  const twice = [];
  const walk = (list, inside) => {
    for (const x of list) {
      if (x.pieces) { for (const p of x.pieces) { if (owner.has(p) && isText(p)) twice.push(p); owner.set(p, inside); } continue; }
      const tables = x.role === 'Table' ? new Set([...inside.tables, x]) : inside.tables;
      const apart = inside.apart || x.role === 'Figure' || !!x.marginal || !!x.notice;
      const told = inside.told || !!x.alt;
      const aside = inside.aside || ASIDE.has(x.role);
      const own = aside ? null : x.block ? x : inside.block;
      walk(x.kids, tables === inside.tables && apart === inside.apart && told === inside.told && aside === inside.aside && own === inside.block ? inside : { tables, apart, told, aside, block: own });
    }
  };
  walk(doc, { tables: new Set(), apart: false, told: false, aside: false, block: null });
  const byPage = Map.groupBy(placed.pieces.filter(isPlaced), (p) => p.stream.page);
  const rules = Map.groupBy(placed.pieces.filter((p) => p.kind === 'R' && p.box && p.stream?.page && p.box[3] - p.box[1] < 3 && p.box[2] - p.box[0] > 5), (p) => p.stream.page);
  const hidden = Map.groupBy(placed.pieces.filter((p) => p.kind === 'G' && p.running && p.stream?.page && p.x !== undefined && /^[^\p{L}\p{N}\p{Z}.,·…_-]$/u.test(p.text || '')), (p) => p.stream.page);
  const noted = aux ? readAux(aux, dir) : { contents: [], labels: new Map(), cited: new Map() };
  const titleElement = title.element;

  /** Words of the text that a formula may spell. */
  const vocabulary = new Set(doc.filter((x) => x.role === 'P').flatMap((x) => wordsOf(charsOf(x).filter((p) => !owner.get(p)?.told)).toLowerCase().match(/\p{L}{5,}/gu) || []));
  each(doc, (x) => {
    const unprinted = x.role === 'Formula' ? unprintedIn(x) : [];
    for (const sign of unprinted) {
      const first = charsOf(x).find((p) => p.file) || piecesOf(x)[0];
      notes.push({ kind: 'glyph', check: 'unprinted', same: 'unprinted', sign, command: TYPED_AS.get(sign), text: `The sign ${sign} stands in a formula of the source, but not on the page: LaTeX does not print it there when it is typed directly`, mend: `Write ${TYPED_AS.get(sign)} instead`, event: first, page: pageOf(first) });
    }
    if (unprinted.length) return;
    if (x.role === 'Formula') { checkFormula(x, note, record.fonts, vocabulary); checkOddFormula(x, note, record.fonts); }
    else if (x.role === 'Table') checkTable(x, note, { fonts: record.fonts, byPage, owner, rules, hidden });
  });
  checkFaces(doc, note);
  checkSeams(doc, placed, owner, note);
  checkBlanks(doc, note);
  checkFront(doc, titleElement, note, pageOf);
  checkTitle(record, titleElement, doc, note);
  checkParagraphs(doc, titleElement, note);
  checkContents(doc, titleElement, noted, note);
  checkLooks(doc, titleElement, note, record.fonts, lines);
  checkItems(doc, record, at, placed.byMoment, owner, note);
  checkCalled(doc, record, placed.byMoment, owner, lines, note);
  checkNotes(doc, titleElement, note);
  checkLinks(doc, links, placed, owner, noted, note);
  const silent = checkWords(doc, placed, at, note, { owner, twice, byPage, wordsOfForm });
  checkOrder(doc, titleElement, note);
  checkDrawings(placed, at, owner, note);
  checkPages(placed, owner, silent, note);
  checkOddElements(doc, titleElement, note);
  return notes;
}

/** Checks that have been wrong too often on papers nobody knew: what they find is told to those who mend the writer, not to the author. */
const ON_TRIAL = new Set(['scripts', 'spoken', 'marks', 'heading', 'links', 'late', 'cells', 'split', 'pictured', 'filename', 'accent', 'signletter', 'echo', 'stray', 'listed',
  'bare', 'uneven', 'nowidth', 'faces']);

module.exports = { audit, readAux, ON_TRIAL, checkPages };
