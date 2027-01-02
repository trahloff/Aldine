/**
 * A formula's tree (mathlist.js) as MathML.
 *
 * NVDA and JAWS speak it by the rules of MathCAT. Where those take a sign for
 * something else, `intent` holds the words: x with a raised ∗ is read "x
 * superscript times" without one. A leading underscore in an intent stands
 * for words to be spoken as they are.
 */
const { sumWhere, isOfSets, casesAt, tending, isSumIn, isDividedOut, isPrimedSum: isPrimed, isBeforeSum, isDoubleStruck, endsWithProduct, isRule, areErrors, isEntryOfInverse, countOf, isAdded, holdsMore, delimited, isBinomial, binomialWords, isBrokenLine, isClosedBinomial, isFactor, goesOn, isZeroOne, barOf, isLongCount, speech, wordOf, wordInFace, upperIndex, isMisnamed, isVariant, isAlwaysBold, isOpen, isOrdinal, isSigned } = require('./speech.js');
const { takesPowers, unitOverPoint, ELEMENTS } = require('./meaning.js');
const { DEEPEST, kept } = require('./brackets.js');
const { remembered } = require('./remember.js');

const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const BOLD_DIGIT = /[\u{1d7ce}-\u{1d7d7}]/u;
/** Signs that MathCAT gives a meaning they seldom have in papers, or that it does not know: they get the words of speech.js. */
const MISREAD = new Set('⫝Ⅎ⊠⨁⨂ϱ□≻≺≼≽⊀⊁⋠⋡⨍⨏⨎∗*⋆⊨⊭⊣≁≐≌≍⊲⊳≜≔≕⫫⫥⩴⋔⪯⪰⪳⪴⪱⪲⩽⩾≦≧≗≏≎⊊⊋⫋⫌⫅⫆ℵℶℷℸ✓✗✔✘✕✱☡⅋⑊⨾⊞⊟⊡⊴⊵⋬⋭≇\ufffd').add('∫⋯∫').add('#');
/** Signs MathCAT takes for a large one before what follows: a ⋒ b would lose its a in an exponent. ⏦ makes it refuse the formula. */
for (const c of '⋒⋓∁⏦') MISREAD.add(c);
/** Signs MathCAT has no words for. */
const UNHEARD = new Set('ıȷ‗‥⁃⁇⅊⍀⍓⎷⏎␢␣┆▀▄█▌▐░▒▓☻☼♪♫♾⚥✽〒\u{1eef0}\u{1eef1}');
/** A sign struck out for which Unicode has no character, ⩽̸, which MathCAT leaves to a voice that cannot say it. */
const isStruckOut = (x) => x.type === 'mo' && /^[^\p{L}]\u0338$/u.test(x.text.normalize('NFC'));
/** The image of a map or the imaginary part of a number: MathCAT says the second of each, and nobody can tell. */
const IMAGE = /^[iI]m$/;
/** What would be picohenries, weeks and astronomical units, which nobody meant. */
const NO_UNIT = /^(pH|wk|au)$/;
/** Signs that are no operation when they stand as a script. */
const RAISED = { '∗': 'star', '*': 'star', '⋆': 'star', '★': 'star', '⊤': 'transpose', '⊺': 'transpose', '⊥': 'perp', '∨': 'superscript vee', '!': 'upper shriek', '△': 'superscript triangle', '▵': 'superscript triangle', '▽': 'superscript triangle down', '◇': 'superscript diamond' };
/** Letters that some readers take for a function wherever something follows them: hν would be "h of nu". */
const FUNCTION_LETTER = /^[fghFGH]$/;
/** Sums, integrals, unions and their like. */
const BIG = /^[∏∐∑∫-∳⋀-⋃⨀-⨜]$/;
const SCRIPTED = new Set(['msub', 'msup', 'msubsup']);
const bodyOf = (x) => (SCRIPTED.has(x?.type) ? bodyOf(x.base) : x);
/** Whether two parts of a formula beside each other are a product: no bracket follows the letter, which would tell of a function. */
function isProduct(a, b) {
  const [letter, next] = [bodyOf(a), bodyOf(b)];
  return letter?.type === 'mi' && !letter.operator && FUNCTION_LETTER.test(letter.text.normalize('NFKC'))
    && (['mn', 'mfrac', 'msqrt', 'mover', 'munder'].includes(next?.type) || (next?.type === 'mi' && !next.operator));
}
const isLetter = (x) => x?.type === 'mi' && !x.operator && [...x.text].length === 1;
/** Runs of letters in a row, found once so inRun does not scan them for each letter. */
const letterRuns = new WeakMap();
function runsOf(kids) {
  let d = letterRuns.get(kids);
  if (d) return d;
  const n = kids.length;
  const raw = new Array(n);
  const start = new Array(n); // leftmost index of the run of raw letters ending at j, else j
  const narrow = new Array(n + 1); // how many of kids[0..j) are no wide letter
  narrow[0] = 0;
  for (let j = 0; j < n; j++) {
    raw[j] = isLetter(kids[j]);
    start[j] = raw[j] && j && raw[j - 1] ? start[j - 1] : j;
    narrow[j + 1] = narrow[j] + (kids[j].text > '\x7f' ? 0 : 1);
  }
  const end = new Array(n); // one past the rightmost index of the run of raw letters starting at j, else j
  for (let j = n - 1; j >= 0; j--) end[j] = raw[j] ? (j + 1 < n && raw[j + 1] ? end[j + 1] : j + 1) : j;
  d = { raw, start, end, narrow };
  letterRuns.set(kids, d);
  return d;
}
/** Whether two letters are among so many in a row that they would be said as a word, dxdy, or as one nobody knows, φμν. */
function inRun(kids, i) {
  if (!isLetter(kids[i - 1]) || !isLetter(bodyOf(kids[i]))) return false;
  const { raw, start, end, narrow } = runsOf(kids);
  const from = start[i - 1];
  let to = raw[i] ? end[i] : i;
  // the last may have a script
  const last = to;
  if (isLetter(bodyOf(kids[to]))) to++;
  return to - from > (narrow[last] - narrow[from] === 0 ? 2 : 3);
}
/** Two letters MathCAT takes for a name, the last maybe with a script: e^{imφ} would be "the imaginary part of φ", tR + r "tR of positive r". tr(…) is the trace in most papers. */
const NAMES_OF_TWO = /^(?:i[mM]|IM|[lt][gG]|L[gGnN]|lN|[rR][gG]|T[gGrR]|t[rR])$/;
const isPair = (a, b, next) => isLetter(a) && isLetter(bodyOf(b)) && NAMES_OF_TWO.test(a.text + bodyOf(b).text) && (/^(im|lg|tg)$/.test(a.text + bodyOf(b).text) || !opens(next));
/** The x y before a name with an index, SL_d, into which MathCAT takes them: they are heard no more. */
const isBeforeName = (a, b) => isLetter(a) && SCRIPTED.has(b.type) && bodyOf(b)?.type === 'mi' && !bodyOf(b).operator && [...bodyOf(b).text].length > 1;
/** A digit with a bar, as the directions of crystals have it: behind a number it would be a decimal that repeats. */
const isBarred = (x) => x?.type === 'mover' && x.accent && x.base?.type === 'mn' && /^[¯\u0304\u0305‾]$/.test(x.script?.text);
const opens = (x) => (x?.type === 'mrow' ? x.kids[0] : x)?.text === '(';
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const isMinusOne = (x) => x?.type === 'mrow' && x.kids.length === 2 && x.kids[0].text === '−' && x.kids[1].text === '1';
/** Whether what stands above is maybe no power: the 0 of π⁰(p), the 1 of H¹(X), the −1 of f⁻¹(U), the α of ω^α(p), which would be "the alpha power of omega of p". */
const isMaybeMark = (high) => /^[01]$/.test(high?.text) || isMinusOne(high) || (high?.type === 'mi' && !high.operator) || opens(high?.type === 'mrow' ? high : null);
/** An italic capital that is the sign of an element too: K(K−1) would be "K single bond 1". */
const isElement = (x) => x?.type === 'mi' && !x.upright && /^[BCFHIKNOPSUVWY]$/.test(x.text);
/** How often each letter stands in a row. */
const lettersIn = kept((all) => { const times = new Map(); for (const k of all) if (k.type === 'mi') times.set(k.text, (times.get(k.text) || 0) + 1); return times; });
/** The g of V = V(g), which would be "V gas", and the s of CRP(s), "solid"; behind a chemical formula they are that. */
const isState = (x, before, all) => x?.type === 'mrow' && x.kids.length === 3 && signIn(x.kids[0]) === '(' && /^(g|s|l|aq)$/.test(x.kids[1].text) && before?.type === 'mi'
  && (isElement(before) ? lettersIn(all).get(before.text) > 1 : /^[A-Z]{2,}$/.test(before.text) && !(before.upright && ELEMENTS.test(before.text)));
/** The t of ᵗS: a script at nothing. MathCAT hangs it on what follows, of which it then drops scripts that have words. */
const isUpperLeft = (x) => SCRIPTED.has(x?.type) && isNothing(x.base);
/** The same with the letter it belongs to in one element: beside each other, some readers drop the letter or tell the script as a power of nothing. */
const withUpperLeft = (kids) => kids.flatMap((k, i) => {
  const isLettered = (x) => isLetter(x?.type === 'mover' && x.accent ? x.base : x);
  // the limits of a sum set by \scaleto stand beside it
  const isBefore = (n) => isUpperLeft(kids[n]) && isLettered(bodyOf(kids[n + 1])) && !(BIG.test(kids[n - 1]?.text) && kids[n].type !== 'msup');
  if (isBefore(i - 1)) {
    const before = kids[i - 1];
    const isTranspose = before.type === 'msup' && !before.said && !before.isPlaced && /^[tT]$/.test(before.script.text?.normalize('NFKC') || '');
    return [{ type: 'mmultiscripts', base: k, before: isTranspose ? { ...before, script: { ...before.script, said: 'transpose' } } : before }];
  }
  return isBefore(i) ? [] : [k];
});
/** An upright one that has no bonds drawn: the bands of astronomers, U−V, F150W−F277W. C−H stays one. */
const isBand = (x) => x?.type === 'mi' && x.upright && /^(F\d+)?[KUVWY]$/.test(x.text);
/** BS − WS: names of capitals, which may be those of elements. */
const areNames = (...both) => both.every((x) => /^(mi|mtext)$/.test(x?.type) && /^\p{Lu}{2,}$/u.test(x.text.trim()));
/** Re − 1, SO − 1 and Ra − Ra_c, numbers that have the names of elements: no atom is bound to a number, nor in a formula to itself by a minus. */
const isNumberOfFlow = (x, next) => /^(mi|mtext)$/.test(x?.type) && /^[A-Z][A-Za-z]+$/.test(x.text.trim()) && (next?.type === 'mn' || bodyOf(next)?.text === x.text);
/** Where the first chemical element of a row stands. */
const firstElement = kept((kids) => { const at = kids.findIndex((x) => isElement(bodyOf(x))); return at < 0 ? kids.length : at; });
/**
 * The words of a sign MathCAT may take for a bond, "single bond" for the minus
 * of H″X−H″V: it guesses from italic capitals that are elements too, also in a
 * paper without any chemistry, and no file can tell it not to.
 */
function notBond(kids, i) {
  const [k, before] = [kids[i], kids[i - 1]];
  if (k.type !== 'mo' || k.said || !before || (before.type === 'mo' && !/^[)\]}′]$/.test(before.text))) return null;
  if (k.text === '−') return areNames(before, kids[i + 1]) || firstElement(kids) < i || isBand(bodyOf(before)) || isBand(bodyOf(kids[i + 1])) || (kids[i + 1]?.type === 'mn' && isElement({ ...bodyOf(before), upright: false })) || isNumberOfFlow(bodyOf(before), kids[i + 1]) ? 'minus' : null;
  // 0 → K → N → 0 is exact, and nothing "reacts to form" in it
  if (/^[→⟶]$/.test(k.text)) return kids.some((x) => isElement(bodyOf(x))) ? 'to' : null;
  return /^[=≡:]$/.test(k.text) && isElement(bodyOf(before)) && isElement(bodyOf(kids[i + 1])) ? wordOf(k.text) : null;
}
/** Whether what stands below a bar is where something is taken, x = 0, or a number behind a derivative. */
const isValueAt = (low, before) => (low?.kids || []).some((k) => k.type === 'mo' && /^[=→]$/.test(k.text)) || (low?.type === 'mn' && before?.type === 'mfrac');

/** The (t)^n of S(t)^n, f(x)² and tr(A)²: MathCAT says "S times" before it, which only the reader knows, or "f of x squared" and "trace of A squared", which f(x²) and tr(A²) would be. */
const isPowerOfCall = (before, x) => { const named = bodyOf(before); const name = named?.type === 'mover' && named.accent ? named.base : named; const isHeld = !!highOf(x) && x.base?.type === 'mrow' && x.base.kids[0]?.text === '(' && x.base.kids.at(-1)?.text === ')'; return isHeld && name?.type === 'mi' && (!!name.operator || !x.base.kids.some((k) => /^[−+]$/.test(k.text) || k.kids?.some((y) => /^[−+]$/.test(y.text)))); };
/** The (x) of (Tf)(x)², (|w|²)(x) and M(w)(x)²: one letter behind a bracket is where the function is taken more often than a factor. */
const isPlaceBehind = (before, x) => { const [first, last] = [bodyOf(x), bodyOf(before)]; return first?.type === 'mrow' && first.kids.length === 3 && first.kids[0].text === '(' && isLetter(bodyOf(first.kids[1])) && last?.type === 'mrow' && last.kids[0]?.text === '(' && last.kids.at(-1)?.text === ')'; };
/** The (stat) in 5.1 ± 0.3 (stat), and the (%) of R² (%): MathCAT says "0.3 times" before it. */
const isRemark = (before, x) => {
  const [open, word, close] = x.kids || [];
  if (x.kids?.length === 3 && open.text === '(' && word.text === '%') return true;
  return x.kids?.length === 3 && open.text === '(' && close.text === ')' && bodyOf(before)?.type === 'mn'
    && (word.type === 'mtext' || (word.type === 'mi' && word.upright && !word.operator)) && /^\p{L}{2}[\p{L}.\s-]*$/u.test(word.text.trim());
};
/** The (0.015) of 2.664 (0.015), its error: MathCAT says "2.664 times 0.015". */
const isErrorOf = (before, x) => before?.type === 'mn' && x?.type === 'mrow' && x.kids.length === 3 && opens(x) && x.kids[1].type === 'mn';
/** $ and its number in one: MathCAT says "1.5 divided by dollars" for $1.5 / */
const withPrices = (kids) => (kids.length > 2 ? kids : []).some((k, i) => k.text === '$' && kids[i + 1]?.type === 'mn')
  ? kids.flatMap((k, i) => (k.text === '$' && kids[i + 1]?.type === 'mn' ? [{ type: 'mrow', kids: [k, kids[i + 1]] }] : k.type === 'mn' && kids[i - 1]?.text === '$' ? [] : [k])) : kids;
/** The [0.31, 14.19] of 6.63 [0.31, 14.19], and the [x > 0] of an indicator 1[x > 0]: MathCAT says "6.63 times" before them. */
const isBesideValue = (before, x) => {
  const inner = x.type === 'mrow' && /^[([{]$/.test(x.kids[0]?.text) ? x.kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])) : [];
  const value = bodyOf(before);
  if (value?.type !== 'mn' || !inner.length) return false;
  const isRange = inner.filter((k) => k.type === 'mn').length === 2 && inner.every((k) => k.type === 'mn' || k.type === 'mspace' || /^[−+,;–-]$/.test(k.text || '')) && inner.some((k) => /^[,;–]$/.test(k.text || ''));
  const isIndicator = value.text.normalize('NFKC') === '1' && (value.text !== '1' || inner.some((k) => RELATES.test(k.text || '')));
  return isRange || isIndicator;
};
const RELATES = /^[=≠<>≤≥⩽⩾∈∉⊂⊆∼≈]$/;
/** The 128 of 64, 128: MathCAT makes one number of them, 64128, whatever stands around the comma. */
const isNextNumber = (kids, i) => { let n = i - 1; while (kids[n]?.type === 'mspace') n--; return kids[i].type === 'mn' && /^\d{3}(?!\d)/.test(kids[i].text) && kids[n]?.text === ',' && kids[n - 1]?.type === 'mn'; };
/** The [1, 256, 256, 1] of sizes: with the separators of `isNextNumber` MathCAT has an interval from 1 to the rest. */
const isListOfHundreds = (kids) => { const inner = partsOf(kids); return signIn(kids[0]) === '[' && inner.filter((k) => k.text === ',').length > 1 && inner.some((_, i) => isNextNumber(inner, i)); };
const inBrackets = (x) => (x?.type === 'mrow' && x.kids[0]?.text === '(' && x.kids.at(-1)?.text === ')' ? x.kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])) : []);
/**
 * Whether brackets hold an argument, before which MathCAT says "times": two or
 * more things behind a letter with an accent, x̂₀(x, t), one behind an accent on several or a
 * derivative in brackets, (φ⁻¹)′(x), the 3 of 𝔰𝔬(3), and the tx of L(tx),
 * whose brackets a product would not have.
 */
const isArgumentOf = (before, x) => {
  const inner = inBrackets(x);
  if (!inner.length) return false;
  const name = bodyOf(before);
  const letter = SCRIPTED.has(before?.type) && before.type !== 'msup' ? before.base : before;
  // \text{mdc}(a, b)
  if (before?.type === 'mtext' && /^\p{L}{2,}$/u.test(before.text) && inner.some((k) => k.text === ',')) return true;
  if (letter?.type === 'mover' && letter.accent && (inner.some((k) => k.text === ',') || (inner.length === 1 && isLetter(inner[0]) && letter.base?.type === 'mrow'))) return true;
  // the indicator 1_A(x), and (g ∘ f)(x)
  if (before?.type === 'msub' && before.base?.type === 'mn' && before.base.text !== '1' && before.base.text.normalize('NFKC') === '1') return true;
  if (inBrackets(before).length > 1 && inner.length === 1 && isLetter(inner[0])) return true;
  if (before?.type === 'msup' && /^[′″‴]$/.test(before.script.text || '') && opens(before.base)) return true;
  // φ(A ∩ U) of sets, (f ∘ g)(φ(x)), (g₁)*(f) and ∂f/∂x(x)
  if (inner.some((k) => k.type === 'mo' && /^[∩∪∖⊔]$/.test(k.text)) && (isLetter(letter) || inBrackets(before).length)) return true;
  if (inBrackets(before).some((k) => k.type === 'mo' && k.text === '∘')) return true;
  const isOne = inner.length === 1 && isLetter(bodyOf(inner[0]));
  if (isOne && before?.type === 'msup' && /^[*∗]$/.test(before.script.text || '') && opens(before.base)) return true;
  if (isOne && before?.type === 'mfrac' && [before.top, before.bottom].every((k) => k?.type === 'mrow' && bodyOf(k.kids[0])?.text === '∂') && before.top.kids.length === 2) return true;
  const last = name?.type === 'mrow' ? name.kids.at(-1) : name;
  if (last?.type === 'mi' && /[𝔞-𝔷]/u.test(last.text)) return inner.length === 1 && /^m[in]$/.test(inner[0].type);
  return before?.type === 'mi' && /^\p{Lu}$/u.test(before.text.normalize('NFKC')) && inner.length > 1 && inner.length < 4 && inner.every((k) => /^m[in]$/.test(k.type));
};
/** The (i, j ∈ A) of i < j (i, j ∈ A) and (0 ≤ j ≤ r) behind brackets: a condition or a remark, and no factor. */
const isCondition = (kids, i) => {
  const [k, before] = [kids[i], kids[i - 1]];
  if (!isInBrackets(k) || k.kids[0].text !== '(' || !before) return false;
  const inner = inBrackets(k);
  if (!inner.some((x) => (x.type === 'mo' && (RELATES.test(x.text) || /^[≔:]$/.test(x.text))) || (x.type === 'mtext' && /\p{L}{2}/u.test(x.text)))) return false;
  const end = bodyOf(before);
  return end?.type === 'mrow' ? /^[)\]}]$/.test(end.kids.at(-1)?.text || '') : isLetter(end) && RELATES.test(kids[i - 2]?.text || '');
};
/** The (ii) a formula or a part of it begins with: its number in a list. */
const isLabel = (kids, i) => {
  if (!isInBrackets(kids[i]) || kids[i].kids[0].text !== '(' || (i > 0 && !/^[,;]$/.test(kids[i - 1].text || '') && kids[i - 1].type !== 'mspace')) return false;
  const next = kids[i + 1]?.text === '\u2063' ? kids[i + 2] : kids[i + 1];
  return /^(i{1,3}|iv|vi{0,3})$/.test(inBrackets(kids[i]).map((x) => (x.type === 'mi' ? x.text.normalize('NFKC') : x.text === '\u2062' ? '' : '?')).join('')) && BIG.test(bodyOf(next)?.text || '');
};
const isInBrackets = (x) => x?.type === 'mrow' && !x.said && x.kids.length > 2 && /^[([]$/.test(x.kids[0]?.text || '') && /^[)\]]$/.test(x.kids.at(-1)?.text || '');
/** The (m) of h(q)(m), what a map takes that has taken q already, and the brackets behind a set or behind others, {a, b}[go](x): MathCAT says "times" before them. */
const isTakenNext = (kids, i) => {
  const [k, before] = [kids[i], kids[i - 1]];
  if (!isInBrackets(k)) return false;
  // the map \overline{ρ(g)}
  if (before?.type === 'mover' && before.accent && before.base?.type === 'mrow' && (before.base.kids.at(-1).text === ')' || inBrackets(before.base.kids.at(-1)).length)) return k.kids[0].text === '(';
  if (before?.type !== 'mrow') return false;
  const ends = before.kids.at(-1)?.text;
  if (ends === '}' && before.kids[0]?.text === '{') return true;
  if (ends === ']' && before.kids[0]?.text === '[' && k.kids[0].text === '(') return true;
  const inner = inBrackets(before);
  return k.kids[0].text === '(' && inner.length > 0 && inner.every((x) => isLetter(bodyOf(x))) && isLetter(bodyOf(kids[i - 2]));
};
/** Whether brackets with two things or more stand behind a fraction: (∂g/∂t)(S, t) is where it is taken, and no part of what is below. */
const isPlaceOf = (before, x) => before?.type === 'mfrac' && inBrackets(x).some((k) => k.text === ',');
/** Whether ‖ stands between things and not around them: H(a) ‖ H(b) ‖ … ‖ H(c), of which MathCAT takes the first two for a norm. */
const isJoined = kept((kids) => { const n = kids.filter((k) => k.type === 'mo' && /^[‖∥⦀]$/.test(k.text)).length; return n > 2 && n % 2 === 1 && !kids.some((k) => k.pair) && !/^[‖∥⦀]$/.test(kids[0].text || '') && !/^[‖∥⦀]$/.test(kids.at(-1).text || ''); });
/** The (iy) of f(iy): MathCAT says it without its brackets, as it does f(i)y. */
const isProductTaken = (kids, i) => {
  const [k, before] = [kids[i], kids[i - 1]];
  const name = before?.text === '\u2061' ? kids[i - 2] : before;
  const inner = isInBrackets(k) && k.kids[0].text === '(' ? inBrackets(k) : [];
  return inner.length > 1 && isLetter(bodyOf(name)) && inner.every((x) => isLetter(x) || x.type === 'mn');
};
/** The 2n of ℤ/2n stays together, or n would stand behind ℤ/2. */
const withModulus = (kids) => (kids.some((k) => k.text === '/') ? kids.flatMap((k, i) => {
  const isStart = (n) => /^[ℤℝℂℚ]$/.test(kids[n - 2]?.text || '') && kids[n - 1]?.text === '/' && kids[n]?.type === 'mn' && isLetter(bodyOf(kids[n + 1]));
  return isStart(i) ? [{ type: 'mrow', isProductOfTwo: true, kids: [k, { type: 'mo', text: '\u2062' }, kids[i + 1]] }] : isStart(i - 1) ? [] : [k];
}) : kids);
/** \mbox{i}: a word of one letter, as "and" is in Ukrainian and Polish. */
const isWordOfOne = (kids, i) => i > 0 && i < kids.length - 1 && kids[i].type === 'mtext' && !kids[i].number && /^\s*[aeiouywzàéèiуіяиікв]\s*$/iu.test(kids[i].text);
/** The l and n of p_{kln}, which MathCAT takes for a logarithm. */
const isLogarithm = (kids, i) => i > 0 && kids[i].text === 'n' && kids[i - 1].text === 'l' && kids[i].type === 'mi' && kids[i - 1].type === 'mi';
/** Where the last "such that" of a row stands. */
const lastSuchThat = kept((kids) => kids.findLastIndex((k) => k.said === 'such that'));
/** The ) of a row that begins with }), the end of a set whose words stand in the text: MathCAT breaks down over two of them. */
const firstUnclosed = kept((kids) => { const at = kids.findIndex((k) => !CLOSE.test(signIn(SCRIPTED.has(k.type) ? k.base : k))); return at < 0 ? kids.length : at; });
/** The parts of a row with the signs between them that nobody sees. */
const withUnseen = (parts, isWord) => withUpperLeft(withPrices(parts)).flatMap((k, i, kids) => {
  // a bar with an index and nothing before it makes MathCAT refuse the formula
  if (SCRIPTED.has(k.type) && k.base?.type === 'mo' && /^[|∣]$/.test(k.base.text) && !k.base.said && (!i || kids[i - 1].text === '(')) k = { ...k, base: { ...k.base, said: 'vertical bar' } };
  // f|_A is f on A, which MathCAT takes for its value there; at x = 0 and behind a derivative it is one
  if (k.type === 'msub' && k.base?.type === 'mo' && /^[|∣]$/.test(k.base.text) && !k.base.said && !isValueAt(k.script, kids[i - 1])) k = { ...k, base: { ...k.base, said: 'vertical bar' } };
  if (k.type === 'mo' && !k.said && /^[•∙]$/.test(k.text)) k = { ...k, said: 'bullet' };
  // 10:30 and 1:2 may be a time, a score or a scale, and not only "the ratio of"
  if (k.type === 'mo' && !k.said && /^[:∶]$/.test(k.text) && kids[i - 1]?.type === 'mn' && kids[i + 1]?.type === 'mn') k = { ...k, said: 'colon' };
  if (SCRIPTED.has(k.type) && highOf(k)?.upper && (isBeforeSum(k, kids[i + 1], kids[i + 2]) || endsWithProduct(kids, i))) k = { ...k, hasEnd: true };
  if (k.type === 'mrow' && !k.said && k.kids[0]?.text === '{' && casesAt(k.kids, 1) && isOfSets(kids, i)) k = { ...k, kids: k.kids.with(0, { ...k.kids[0], isOfSet: true }) };
  const said = notBond(kids, i);
  if (k.type === 'mo' && k.text === '{' && casesAt(kids, i + 1) && !k.isOfSet && !isOfSets(kids, i)) return [{ type: 'mo', text: '\u2063', said: 'a value in' }, k];
  if (k.type === 'mo' && !k.said && isJoined(kids) && /^[‖∥⦀]$/.test(k.text)) k = { ...k, said: 'double vertical bar' };
  // {f : A → B | …}: of two signs in a set MathCAT says "such that" for both
  if (k.text === ':' && !k.said && lastSuchThat(kids) > i) k = { ...k, said: 'colon' };
  if (i && k.type === 'mrow' && k.kids[0]?.text === '(' && isPlaceBehind(kids[i - 1], k) && !isArgumentOf(kids[i - 1], k)) k = { ...k, kids: k.kids.with(0, { ...k.kids[0], plainly: true }) };
  if (k.text === '/' && isZeroOne(kids)) k = { ...k, said: 'slash' };
  if (/^[+−]$/.test(k.text || '') && kids[i + 1] && (k.text === '−' ? /^[∂∇∆□]$/ : /^□$/).test(bodyOf(kids[i - 1])?.text || '')) k = { ...k, isBetween: true };
  const x = isMaybeMark(highOf(k)) && opens(kids[i + 1]) && !takesPowers(k.base) && !BIG.test(k.base?.text) && !(isMinusOne(highOf(k)) && k.base?.operator) ? { ...k, isMark: true } : said ? { ...k, said } : k;
  const isParted = i && (isLabel(kids, i - 1) || (k.type === 'msup' && isNothing(k.base) && BIG.test(bodyOf(kids[i - 1])?.text || '')) || isWordOfOne(kids, i) || isWordOfOne(kids, i - 1) || (/^[([]$/.test(k.text || '') && kids[i - 1].type === 'mrow' && /^[\]}]$/.test(kids[i - 1].kids.at(-1)?.text || '')) || (kids[i - 1].type === 'mn' && isBarred(k)) || isPowerOfCall(kids[i - 1], k) || isPlaceBehind(kids[i - 1], k) || isRemark(kids[i - 1], k) || isBesideValue(kids[i - 1], k) || (kids[i - 2]?.text === '@' && k.type === 'mrow') || (isUpperLeft(kids[i - 1]) && SCRIPTED.has(k.type) && !!scripted(x)));
  const first = SCRIPTED.has(k.type) ? k.base : k;
  const flagged = first?.type === 'mrow' ? first.kids[0] : first;
  if (i && (k.isCutOff || flagged?.isCutOff)) return [{ type: 'mo', text: '\u2063' }, x];
  if (i && flagged?.isApplied) return [{ type: 'mo', text: '\u2061' }, x];
  if (i && !isWord && isArgumentOf(kids[i - 1], k)) return [{ type: 'mo', text: '\u2061' }, x];
  // a bracket, a sign and the next letter: x(1) … x(n) is no product with the dots, nor is (n − 1)! h! one with the sign; I m typed as letters may be an image
  const isBehind = (n) => n >= 0 && kids[n]?.type === 'mrow' && /^[)\]}]$/.test(kids[n].kids?.at(-1)?.text || '');
  const isBesideDots = i > 0 && (i < firstUnclosed(kids) || (/^[…⋯]$/.test(k.text || '') && isBehind(i - 1)) || (kids[i - 1].text === '!' && isBehind(i - 2) && k.type !== 'mo') || (kids[i - 1].text === 'I' && k.text === 'm' && k.type === 'mi') || (k.type === 'mtext' && isBehind(i - 1) && /\p{L}{2}/u.test(k.text || '')));
  // \text{height }(H'), a name and its sign: behind a word and a blank MathCAT says "of" too
  const isBehindBlank = i > 0 && kids[i - 1].type === 'mtext' && /\p{L}{2}['’′]?\s$/u.test(kids[i - 1].text) && !/^\s*(?:arc|ar)?(?:sen|sin|cos|tan|tg|cotg?|sec|csc|log|ln|exp|max|min|máx|mín|sup|inf|det|dim)h?\s$/iu.test(kids[i - 1].text) && inBrackets(k).length > 0;
  const unseen = !i || isWord ? '' : isBesideDots || isBehindBlank || isPlaceOf(kids[i - 1], k) ? '\u2063' : isLogarithm(kids, i) || isNextNumber(kids, i) ? THIN : isProduct(kids[i - 1], k) || inRun(kids, i) || isPair(kids[i - 1], k, kids[i + 1]) || isBeforeName(kids[i - 1], k) ? '\u2062' : isParted ? '\u2063' : '';
  const isStruck = k.type === 'menclose' && k.notation !== 'box' && !k.to && !!kids[i + 1] && kids[i + 1].type !== 'mspace';
  const told = isStruck || isPlaceOf(k, kids[i + 1]) ? { ...x, hasEnd: true } : x;
  return unseen === THIN ? [{ type: 'mspace', isThin: true }, told] : unseen ? [{ type: 'mo', text: unseen }, told] : [told];
});

/** An intent that is spoken as it stands. */
const literal = (words) => `_${words.replace(/(?<=\p{L})['’](?=\p{L})/gu, '\u02bc').replace(/(?!\.\d)[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')}`;
/** `xml` with more attributes on its outermost tag. */
const mark = (xml, attributes) => xml.replace(/^<\w+/, (tag) => `${tag} ${attributes}`);

/** An element spoken as `reads` says: words, and names of its children (`parts`: name → XML) where they come. */
function readAs(type, attributes, parts, reads) {
  const intent = reads.map((r) => (r in parts ? `$${r}` : literal(r))).join(',');
  const kids = Object.entries(parts).map(([name, xml]) => (reads.includes(name) ? mark(xml, `arg="${name}"`) : xml));
  return `<${type}${attributes} intent="_(${intent})">${kids.join('')}</${type}>`;
}

/** A row with as many cells as the longest: MathCAT counts the columns of a matrix in the first. */
const filled = (row, { rows, lines }) => { const most = Math.max(...rows.map((r) => r.length)); return lines || rows[0].length >= most ? row : [...row, ...Array(most - row.length).fill(null)]; };
/** The lines an array has between its columns and rows, as MathML has them. */
const linesOf = ({ rows, columnLines, rowLines }) => [['columnlines', columnLines, rows[0].length], ['rowlines', rowLines, rows.length]].map(([name, list, count]) => (list ? ` ${name}="${Array.from({ length: count - 1 }, (_, n) => (list.includes(n) ? 'solid' : 'none')).join(' ')}"` : '')).join('');
/** A tableau: "a diagram of boxes, row 1, 1, 2, row 2, 3, end diagram". */
function squares({ rows }) {
  const isFree = (x) => x.text === '□';
  const intent = [literal('a diagram of boxes'), ...rows.flatMap((r, i) => [literal(`row ${i + 1}`), ...r.map((x, n) => (isFree(x) ? literal('blank') : `$c${i}x${n}`))]), literal('end diagram')];
  return `<mtable intent="_(${intent.join(',')})">${rows.map((r, i) => `<mtr>${r.map((x, n) => `<mtd>${isFree(x) ? element(x) : mark(element(x), `arg="c${i}x${n}"`)}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
}

/** A binomial with a script: MathCAT gives the power of "n choose k to the 5" to the k, and reads one with an index as a fraction. */
const intentOfBinomial = (x) => { const [open, choose, close] = binomialWords(x).map((w) => `_${w.replaceAll(' ', '-')}`); const [n, k] = [['$n', 'top'], ['$k', 'bottom']].map(([arg, part]) => (isSumIn(x.kids[1][part]) ? `_quantity,${arg},_end-quantity` : arg)); return isClosedBinomial(x) ? `_(${open},${n},${choose},${k},${close})` : `_(${n},${choose},${k})`; };
const raised = ({ kids, chooses, isRaised, kids: [open, { top, bottom }, close] }) => `<mrow intent="${intentOfBinomial({ kids, chooses, isRaised })}">${element(open)}<mfrac linethickness="0">${mark(element(delimited(top)), 'arg="n"')}${mark(element(delimited(bottom)), 'arg="k"')}</mfrac>${element(close)}</mrow>`;
const isNothing = (x) => !x || (x.type === 'mrow' && !x.kids.length);
/** The same of a place with blanks alone. */
const isVoid = (x) => isNothing(x) || x.type === 'mspace' || (x.type === 'mtext' && !x.text.trim()) || (x.type === 'mrow' && x.kids.every(isVoid));
/** The words of stars and daggers above, as the marks of significance: ∗∗∗. */
const marksIn = (x) => (x?.type === 'mrow' && x.kids.length > 1 && x.kids.some((k) => k.text !== ',') && x.kids.every((k, i) => /^[∗*⋆†‡§¶]$/.test(k.text) || (i && k.text === ',')) ? x.kids.filter((k) => k.text !== ',').map((k) => RAISED[k.text] || wordOf(k.text)).join(' ') : '');
/** The number behind a plus or minus, as the errors of 1.2 have it: "1.2 plus 0.3 minus 0.2" would be 1.3. */
const errorIn = (x, sign) => (x?.type === 'mrow' && x.kids.length === 2 && x.kids[0].text === sign && x.kids[1].type === 'mn' ? x.kids[1] : null);

const isLeaf = (x) => x?.type === 'mn' || isLetter(x);
/**
 * Whether MathCAT says all of an exponent. Its "raised to the" and a later "the
 * fraction", "the absolute value" or "the square root" become one, and what
 * stands between them is lost: the minus of a Gaussian.
 */
function isSaid(x) {
  if (!x || isLeaf(x) || x.type === 'mtext' || x.type === 'mspace') return true;
  if (x.type === 'mi') return !/^(ln|log|lg|exp|det)$/.test(x.text);
  if (x.type === 'mo') return !/^[|∣‖∥⦀√∆]$/.test(x.text) && !BIG.test(x.text);
  if (x.type === 'mfrac') return isLeaf(x.top) && isLeaf(x.bottom);
  // "to the f prime, power"
  if (highOf(x)?.text === '′') return false;
  if (SCRIPTED.has(x.type)) return [x.base, x.script, x.low, x.high].every(isSaid);
  return x.type === 'mrow' && x.kids.every((k, i) => isSaid(k) && !(highOf(k) && opens(x.kids[i + 1])));
}

/** Words for what stands above brackets that have an index below too, as [G]_{m,k}^†. */
const ENDS = { 2: 'squared', 3: 'cubed', '†': 'dagger', '‡': 'double dagger' };

/** A list with what it is counted by, "for n from 1 to ∞": the parts of the low script have names of their own in the intent. */
function withCount(x, { of, from, to, among, isFollowed }) {
  const low = (last) => `<mrow>${mark(heard(of), 'arg="v"')}<mo>${to ? '=' : '∈'}</mo>${mark(heard(last), 'arg="s"')}</mrow>`;
  const end = isLongCount({ to, among, isFollowed }) ? ',_end-range' : '';
  const base = mark(heard(x.base), 'arg="b"');
  return to ? `<msubsup intent="_($b,_for,$v,_from,$s,_to,$h${end})">${base}${low(from)}${mark(heard(to), 'arg="h"')}</msubsup>` : `<msub intent="_($b,_for,$v,_in,$s${end})">${base}${low(among)}</msub>`;
}

/** The same with a count for each of several letters: "for m from 1 to M and j from 1 to J". */
function withCounts(x, each) {
  const row = (parts) => `<mrow>${parts.join('<mo>,</mo>')}</mrow>`;
  const low = row(each.map((c, i) => `${mark(heard(c.of), `arg="v${i}"`)}<mo>=</mo>${mark(heard(c.from), `arg="s${i}"`)}`));
  const high = row(each.map((c, i) => mark(heard(c.to), `arg="h${i}"`)));
  return `<msubsup intent="_($b,_for,${each.map((_, i) => `$v${i},_from,$s${i},_to,$h${i}`).join(',_and,')},_end-range)">${mark(heard(x.base), 'arg="b"')}${low}${high}</msubsup>`;
}

/** ∑′ over a, max* over v and the upper integral ∫_X^∗, of whose prime and star MathCAT makes what they go up to. */
const isPrimedSum = (x) => /^m(subsup|underover)$/.test(x.type) && !!x.low && ((isPrimed(x) && (x.high?.type === 'mrow' || /^[∑∏]$/.test(x.base.text || '') || /^(max|min|sup|inf)$/.test(x.base.text || ''))) || (/^[∑∏∫∬∮]$/.test(x.base?.text || '') && /^[*∗⋆•∙]$/.test(x.high?.text || '')));

/** Something with a script that MathCAT takes for something else, with its words, or null. */
function scripted(x) {
  // the power of a matrix with an intent of its own: MathCAT takes the table for lines, whose cells run together
  const held = x.base?.type === 'mrow' && x.base.kids.filter((k) => k.type !== 'mspace');
  if (held?.length === 3 && held[1].type === 'mtable' && !held[1].lines && /^[([]$/.test(signIn(held[0]) || '')) held[1].isMatrix = true;
  if (x.type === 'msub' && /^(?:restricted to|evaluated at)$/.test(x.base?.said || '')) return readAs('msub', '', { b: element({ ...x.base, said: x.base.said === 'evaluated at' ? undefined : 'vertical bar' }), l: heard(x.script) }, [x.base.said, ...(x.script.type !== 'mrow' && !x.isCalled ? ['l'] : ['quantity', 'l', 'end quantity'])]);
  const bar = x.type === 'msubsup' && barOf(x);
  if (bar === 'at' || bar === 'on' || bar === 'power') {
    // behind a plain | MathCAT has its own words for both scripts, whatever the intent
    const parts = { b: element(x.base.type === 'mo' ? { ...x.base, said: 'vertical bar' } : x.base), l: heard(x.low), h: heard(x.high) };
    const end = (y, words) => (isLeaf(y) ? [] : [words]);
    return readAs('msubsup', '', parts, bar === 'at' ? ['b', 'evaluated at', 'l', 'and', 'h'] : bar === 'on' ? ['b', 'sub', 'l', ...end(x.low, 'end sub'), 'superscript', 'h', ...end(x.high, 'end superscript')] : ['b', ENDS[x.high.text] || 'to the', ...(ENDS[x.high.text] ? [] : ['h']), 'at', 'l']);
  }
  if (isPrimedSum(x)) return readAs(x.type, '', { b: heard(x.base), l: heard(x.low), h: heard(x.high) }, ['the', 'b', ...(/^[′″]$/.test(x.high.text) || x.base.type === 'mi' ? [] : ['superscript']), 'h', 'over', 'l', 'of']);
  if (isEntryOfInverse(x)) return readAs('msubsup', '', { b: heard(x.base), l: heard(x.low), h: heard(x.high) }, ['b', 'to the', 'h', 'sub', 'l', 'end sub']);
  const count = countOf(x);
  if (count?.within) return `<msubsup intent="_($b,_for,$l,_and,$h,_end-range)">${mark(heard(x.base), 'arg="b"')}${mark(heard(x.low), 'arg="l"')}${mark(heard(x.high), 'arg="h"')}</msubsup>`;
  return count?.each ? withCounts(x, count.each) : count ? withCount(x, count) : withWords(x);
}

/** The bars with several things between them, where a power stands behind: MathCAT says "magnitude of a minus b squared" for ‖a−b‖², which would be right for ‖a‖−b² too, and "magnitude of y prime" for ‖y‖′ as for ‖y′‖ (`isMarked`). */
const barred = (x, isMarked = false) => {
  const name = x?.type === 'mrow' && x.kids.length > 2 && { '‖': 'norm', '∥': 'norm', '|': 'absolute value', '∣': 'absolute value' }[x.kids[0].text];
  // |P_a| − |P_b| begins and ends with a bar too
  if (name && x.kids[0].pair && x.kids.slice(1, -1).some((k) => k.pair === x.kids[0].pair)) return null;
  if (!name || x.named || x.kids.at(-1).text !== x.kids[0].text) return null;
  const inner = x.kids.slice(1, -1);
  const parts = inner.flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k]));
  if (!isMarked && !parts.some((k, i) => i && k.type === 'mo' && /^[+−±∓×·⋅⊗∧-]$/.test(k.text))) return null;
  return readAs('mrow', '', { o: element(x.kids[0]), x: element({ type: 'mrow', kids: inner }), c: element(x.kids.at(-1)) }, [name === 'norm' ? 'norm of' : 'the absolute value of', 'x', `end ${name}`]);
};

/** ‖A⁻¹‖, which would sound as ‖A‖⁻¹ does. */
const isNormOfPower = (x) => {
  const inner = x.kids.length === 3 && /^[‖∥⦀]$/.test(x.kids[0].text || '') && x.kids[2].text === x.kids[0].text ? x.kids[1] : null;
  const high = inner && highOf(inner);
  return !!high && !/^[∗*⋆★†‡′″T⊤]$/.test(high.text || '') && !isNothing(inner.base);
};

/** Whether brackets hold several things MathCAT has a name for: an interval, or a set. */
const isSet = ({ kids }) => kids.length > 2 && ((/^[([]$/.test(signIn(kids[0])) && /^[)\]]$/.test(signIn(kids.at(-1))) && `${kids[0].text}${kids.at(-1).text}` !== '()' && partsOf(kids).some((k) => k.text === ',')) || (signIn(kids[0]) === '{' && signIn(kids.at(-1)) === '}'));
const partsOf = (kids) => kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k]));

function withWords({ type, base, script, isMark, isRange, hasEnd, low = type === 'msub' ? script : null, high = type === 'msup' ? script : null }) {
  const [plus, minus] = [errorIn(high, '+'), errorIn(low, '−')];
  if (plus && minus && (base?.type === 'mn' || isNothing(base))) {
    return `<msubsup intent="_($b,_with-plus,$h,_above-and-minus,$l,_below)">${mark(element(base), 'arg="b"')}<mrow><mo>−</mo>${mark(element(minus), 'arg="l"')}</mrow><mrow><mo>+</mo>${mark(element(plus), 'arg="h"')}</mrow></msubsup>`;
  }
  if (base?.text === '±' && type === 'msubsup' && high.type === 'mn' && low.type === 'mn') return `<msubsup intent="_($b,$h,_above-and,$l,_below)">${mark(element(base), 'arg="b"')}${mark(element(low), 'arg="l"')}${mark(element(high), 'arg="h"')}</msubsup>`;
  if (type === 'msubsup' && !isRange && areErrors({ type, base, low, high })) return `<msubsup intent="_($b,_with,$h,_above-and,$l,_below)">${mark(element(base), 'arg="b"')}${mark(element(low), 'arg="l"')}${mark(element(high), 'arg="h"')}</msubsup>`;
  const sign = high && (high.mark || RAISED[high.text] || marksIn(high));
  if (high && !low && !isNothing(base) && isOrdinal(base, high)) return readAs(type, '', { b: element(base), h: element(high) }, ['b', speech(high).replace(' ', '')]);
  // ↓_≼^∘: "sub precedes or equals circle"
  if (type === 'msubsup' && high.text === '∘' && low.type === 'mo') return readAs('msubsup', '', { b: element(base), l: element(low), h: element(high) }, ['b', 'sub', 'l', 'end sub superscript circle']);
  const shriek = low?.text === '!';
  // P_n^m: no permutations of m things, no D that chooses α
  const isCount = /^[PC]$/.test(base?.text?.normalize('NFKC')) && !!low && (!!high || (low.type === 'mrow' && low.kids.some((k) => k.text === ',')));
  // ∫_{−∞}^{3√n}: MathCAT knows limits
  if (BIG.test(base?.text) && low && high && !sign && !isRange) return '';
  const isCut = (high?.type === 'mrow' || (SCRIPTED.has(high?.type) && !BIG.test(base?.text))) && !isSaid(high);
  // up to where a list is counted: MathCAT has a power there, and for square brackets "evaluated at 2 minus the same expression evaluated at ω"
  const isCounted = !!low && !!high && !isRange && !/^[|∣]$/.test(base?.text) && !BIG.test(base?.text) && !base?.operator && low.type === 'mrow' && low.kids.some((k) => /^[=≥≤<>∈⩾⩽]$/.test(k.text));
  // "the interval from 0 to L, including 0 and L to the d-th power", "the set 1, …, 16 squared"
  const isHeld = !low && !!high && base?.type === 'mrow' && !base.named && !base.said && isSet(base);
  const isNoRange = isCounted || isHeld || (isSigned(low) && !!high && !isRange && !BIG.test(base?.text) && !base?.operator && !/^[|∣]$/.test(base?.text)) || (!!low && !!high && !isRange && /^[\])⟩]$/.test((base?.type === 'mrow' ? base.kids.at(-1) : base)?.text || ''));
  // it has a transpose for every T
  const isLetterT = !isRange && high?.type === 'mi' && high.text.normalize('NFKC') === 'T' && !BIG.test(base?.text) && !base?.operator;
  const isPlain = !!base?.kids?.[0]?.plainly;
  // $^{14}$C, and \textsuperscript{14}C with what stands below it
  const isBefore = (isNothing(base) || base.text === '\u2063') && /^m(n|text)$/.test(high?.type) && /^\s*\d+\s*$/.test(high.text) && (type === 'msup' || type === 'msubsup');
  if (!sign && !high?.upper && !shriek && !isCount && !isCut && !isMark && !isNoRange && !isPlain && !isLetterT && !isBefore) return null;
  // E^[1] is no E^1
  const above = high?.type === 'mrow' && high.kids[0]?.text === '[' ? heard(high) : high && element(high);
  // MathCAT names a matrix with its brackets only by itself
  const isNamed = base?.type === 'mrow' && !base.named && base.kids.some((k) => k.type === 'mtable');
  // the brackets of (0) and [t] would be lost
  const isShortPair = base?.type === 'mrow' && base.kids.length === 3 && /^[([]$/.test(base.kids[0].text || '') && isLeaf(base.kids[1]);
  if (isNamed) base = { type: 'mrow', kids: [{ type: 'mo', text: '\u2063' }, base] };
  const parts = !high ? { b: heard(base), l: heard(low) } : low ? { b: heard(base), l: heard(low), h: above } : { b: isPlain || isShortPair || isHeld ? heard(base) : element(base), h: above };
  const below = shriek ? ['lower shriek'] : low ? ['sub', 'l', ...((low.type === 'mrow' ? low.kids.length > 1 : !['mi', 'mn', 'mo', 'mtext'].includes(low.type)) ? ['end sub'] : [])] : [];
  return readAs(type, '', parts, ['b', ...below, ...(!high ? [] : sign ? [sign] : (isCut || (isNoRange && high.type === 'mrow') || (isHeld && !isLeaf(high))) && !high.upper ? ['to the power', 'h', 'end power'] : (isNoRange || isPlain) && !isCounted && !high.upper && ENDS[high.text] ? [ENDS[high.text]] : !high.upper && !isCount && !isMark && !isBefore && !(isCounted && high.type === 'mn') ? ['to the', 'h'] : ['superscript', high.upper === 'digits' ? upperIndex(high) : 'h', ...(high.upper && (isOpen(high) || (hasEnd && high.type !== 'mo')) ? ['end superscript'] : [])])]);
}

/** Bold digits are spoken only when there is one. */
const boldNumber = (n) => `<mn${n.length > 1 ? ` intent="${literal(`bold ${n.replace(/,/g, '')}`)}"` : ' mathvariant="bold"'}>${escape(n)}</mn>`;

/** A bold 121,980 by itself as one number, of which MathCAT says only the first part; in a list 40, 462 are two. */
const wholeNumbers = (kids) => {
  const [a, comma, b] = kids;
  const isBold = (k, digits) => k.type === 'mn' && BOLD_DIGIT.test(k.text) && digits.test(k.text.normalize('NFKC'));
  return kids.length === 3 && comma.text === ',' && isBold(a, /^\d{1,3}$/) && isBold(b, /^\d{3}$/) ? [{ ...a, text: `${a.text},${b.text}` }] : kids;
};

/** Parts the numbers of 1, 200, which are one with a comma alone, and l from n; nobody hears it or has it in braille. */
const THIN = Symbol();
const OPEN = /^[([{⟨⌊⌈⟦⟪⦃⦇⌜]$/;
const CLOSE = /^[)\]}⟩⌋⌉⟧⟫⦄⦈⌝]$/;
const BAR = /^[|∣‖∥⦀]$/;
const MATES = { ')': '(', ']': '[', '}': '{', '⟩': '⟨', '⌋': '⌊', '⌉': '⌈', '⟧': '⟦', '⟫': '⟪', '⦄': '⦃', '⦈': '⦇', '⌝': '⌜' };
const signIn = (x) => (x?.type === 'mo' ? x.text : '');

/** How many brackets are open at once. */
function depthOf(kids) {
  let [depth, most] = [0, 0];
  for (const x of kids) {
    const sign = signIn(SCRIPTED.has(x.type) ? x.base : x);
    if (OPEN.test(sign)) most = Math.max(most, ++depth); else if (CLOSE.test(sign) && depth) depth--;
  }
  return most;
}

/**
 * The intervals ]0, 1[, [0, 1[ and ]0, 1] as rows of their own: beside a bracket
 * around them, (]0, 1[ ∩ ]a, b[), the sign that ends one would open the next.
 */
function intervalsApart(kids) {
  const squareIn = (x) => { const sign = signIn(SCRIPTED.has(x?.type) ? x.base : x); return sign === '[' || sign === ']' ? sign : ''; };
  if (kids.filter(squareIn).length < 2 || !kids.some((x) => /^[([{]$/.test(signIn(x)) && !squareIn(x))) return kids;
  const isEnd = (x) => !x || x.type === 'mtext' || (x.type === 'mo' && !/^[([{∞∅⟨]$/.test(x.text));
  const isHeld = (x) => !!x && (x.type !== 'mo' || /^[∞)⟩]$/.test(x.text));
  const out = [];
  for (let i = 0; i < kids.length; i++) {
    const open = kids[i].type === 'mo' ? squareIn(kids[i]) : '';
    let [to, depth, commas] = [i + 1, 0, 0];
    for (; open && to < kids.length && !squareIn(kids[to]) && depth >= 0; to++) {
      const sign = signIn(SCRIPTED.has(kids[to].type) ? kids[to].base : kids[to]);
      if (sign === '(' || sign === '{') depth++; else if (sign === ')' || sign === '}') depth--; else if (!depth && (sign === ',' || sign === ';')) commas++;
    }
    const close = open && !depth && squareIn(kids[to]);
    if (open === '[' && close === ']') { out.push(...kids.slice(i, to + 1)); i = to; continue; }
    if (!close || commas !== 1 || !(isHeld(kids[i + 1]) || /^[-−+]$/.test(signIn(kids[i + 1]))) || !isHeld(kids[to - 1]) || !isEnd(kids[to + 1])) { out.push(kids[i]); continue; }
    // an interval that is the whole row stays as it is: its own row would come here again, without end
    if (!i && to === kids.length - 1 && kids[to].type === 'mo') return kids;
    const last = kids[to];
    const row = { type: 'mrow', kids: [...kids.slice(i, to), last.type === 'mo' ? last : last.base] };
    out.push(last.type === 'mo' ? row : { ...last, base: row });
    i = to;
  }
  return out;
}

/**
 * Each pair of brackets or bars as one thing, which has the script at the
 * closing one. MathCAT says nothing of what they hold when a script stands at
 * the ) alone, and finds the pairs of bars by guessing.
 */
function grouped(kids) {
  const lastOfPair = new Map();
  kids.forEach((y, i) => { if (y.pair) lastOfPair.set(y.pair, i); });
  const mateTo = (i) => (kids[i].pair ? lastOfPair.get(kids[i].pair) : 0);
  let first = 0;
  while (first < kids.length && mateTo(first) <= first) first++;
  const end = first < kids.length ? mateTo(first) : 0;
  // each marked pair that does not span the whole row becomes a row of its own, left to right; one that spans it is left to the stack below, but for one with a script
  // of one that spans it those within, ||A|^c − g|
  const spans = !!end && kids.length === end - first + 1 && kids[end].type === 'mo';
  if (end && (!spans || kids.some((y, i) => i > first && i < end && mateTo(i) > i))) {
    const collapsed = spans ? [kids[0]] : [];
    for (let i = spans ? 1 : 0; i < kids.length;) {
      const to = mateTo(i);
      if (to > i) {
        const last = kids[to];
        const row = { type: 'mrow', kids: [...kids.slice(i, to), last.type === 'mo' ? last : last.base] };
        collapsed.push(last.type === 'mo' ? row : { ...last, base: row });
        i = to + 1;
      } else { collapsed.push(kids[i]); i++; }
    }
    kids = collapsed;
  }
  // each pair is an element in the one around it
  if (depthOf(kids) > DEEPEST) return kids;
  const out = [];
  const open = [];
  const openOf = {}; // for each sign the places in `open`
  for (const x of kids) {
    const sign = signIn(SCRIPTED.has(x.type) ? x.base : x);
    if (OPEN.test(sign) && x.type === 'mo') { (openOf[sign] ??= []).push(open.length); open.push(out.length); }
    out.push(x);
    if (!CLOSE.test(sign)) continue;
    // half-open intervals have two kinds
    const isHalfOpen = open.length > 0 && /^[([]$/.test(out[open.at(-1)].text) && /^[)\]]$/.test(sign);
    const at = isHalfOpen ? open.length - 1 : openOf[MATES[sign]]?.at(-1);
    if (at === undefined) continue;
    const from = open[at];
    open.length = at;
    for (const places of Object.values(openOf)) while (places.at(-1) >= at) places.pop();
    const isScripted = x.type !== 'mo';
    if (!isScripted && !from && out.length === kids.length) return out;
    const pair = { type: 'mrow', kids: [...out.splice(from).slice(0, -1), isScripted ? x.base : x] };
    out.push(isScripted ? { ...x, base: pair } : pair);
  }
  return out;
}

/**
 * The PO of (PO4)3 as two elements: MathCAT parts it as well, but where the
 * brackets have words it keeps only the last one.
 */
function elementsApart(x) {
  const word = bodyOf(x);
  if (word?.type !== 'mi' || !word.upright || word.operator || word.said || word.whole || !ELEMENTS.test(word.text) || /eV$/.test(word.text)) return [x];
  const list = word.text.match(/[A-Z][a-z]?/g).map((text) => ({ ...word, text }));
  const last = (y) => (SCRIPTED.has(y.type) ? { ...y, base: last(y.base) } : list.at(-1));
  return [...list.slice(0, -1), last(x)];
}

/**
 * Whether the square brackets of the pair `x` behind `before` are lost: i ∈ [n]
 * is "member of n" for MathCAT, X[1] "X of 1" and (S/U)[1] "times 1". E[X] is well said.
 */
function losesSquares(x, before) {
  if (x?.type !== 'mrow' || x.named || x.said || signIn(x.kids[0]) !== '[' || signIn(x.kids.at(-1)) !== ']') return false;
  const held = x.kids.slice(1, -1);
  // the entries of an array, r[b = 0]; E[X = 1] is well said
  if (before?.type === 'mi' && !/^(𝔼|ℙ|[EP]|Pr|Prob|Var|Cov)$/u.test(before.text.normalize('NFKC')) && partsOf(x.kids).some((k) => RELATES.test(k.text || ''))) return true;
  if (held.length === 2 && /^[−+±]$/.test(signIn(held[0]))) held.shift();
  if (held.length !== 1 || !isLeaf(bodyOf(held[0]))) return false;
  return before?.type !== 'mi' && !SCRIPTED.has(before?.type) ? true : held[0].type === 'mn' || x.kids.length > 3 || before.base?.type === 'mrow';
}

/**
 * A row as MathML. What brackets hold is a row of its own: in the cells of a
 * table MathCAT says only the first thing in them. `isHeard`: the brackets get words.
 */
function inRow(x, isHeard = false) {
  if (x.said) return `<mrow intent="${literal(x.said)}">${x.kids.map(element).join('')}</mrow>`;
  if (isNormOfPower(x)) return readAs('mrow', '', { o: element(x.kids[0]), x: element(x.kids[1]), c: element(x.kids[2]) }, ['norm of', 'x', 'end norm']);
  const kids = x.isProductOfTwo ? x.kids : withModulus(grouped(intervalsApart(wholeNumbers(apart(x.kids)))));
  const [open, close] = [signIn(kids[0]), signIn(kids.at(-1))];
  const isPair = kids.length > 2 && (OPEN.test(open) ? CLOSE.test(close) : BAR.test(open) && close === open);
  isHeard ||= isPair && (!!kids[0].plainly || isListOfHundreds(kids));
  // (V, E) is no interval, and max{d : d > 0} not "the set of all": with an intent on the brackets MathCAT says what is there. A separator
  // before the comma did the same, but Nemeth braille takes the row for no list then, and other readers say "comma" for it
  const isBracketed = isPair && OPEN.test(open);
  const inRowOfItsOwn = (list) => list.length === 1 && list[0].type === 'mrow' && !list[0].said && !list[0].named;
  const together = (list) => (inRowOfItsOwn(list) ? [{ ...list[0], kids: together(list[0].kids) }] : list.map((k) => (k.apart ? { ...k, apart: false } : k)));
  const holdsPair = (list) => (inRowOfItsOwn(list) ? holdsPair(list[0].kids) : list.some((k) => k.apart));
  const isListed = isBracketed && !isHeard && (kids[0].noSet || (open !== '{' && holdsPair(kids.slice(1, -1))));
  const own = !isPair ? kids : isBracketed ? together(kids.slice(1, -1)) : kids.slice(1, -1);
  const inside = isHeard && isPair ? own.flatMap(elementsApart) : own;
  // \binom: "n choose k" is said of it in its brackets
  if (isPair && inside.length === 1 && inside[0].type === 'mfrac' && !inside[0].bar && open === '(') inside[0] = { ...inside[0], isChosen: true };
  // a bracket right in this one gets a sign before it; listener.js takes it out of scripts
  let isSeveral = inside.length > 1;
  const parted = (k) => { isSeveral = true; return `<mo>\u2063</mo>${inRow(k, true)}`; };
  const inner = withUnseen(inside, x.isWord).map((k, i, all) => (k.type === 'mrow' && goesOn(all, i + 1) && barred(k) ? barred(k) : goesOnBehind(all, i) || (isAdded(all, i) && isOpenEnded(k)) ? endsAloud(k) : (k.type === 'mrow' && !k.said && k.kids[0]?.plainly) || isLabel(all, i) ? inRow(k, true) : losesSquares(k, all[i - 1]) || isErrorOf(all[i - 1], k) || isTakenNext(all, i) || isCondition(all, i) ? parted(k) : isState(k, all[i - 1], all) || isProductTaken(all, i) ? inRow(k, true) : element(onItsOwn(k, all[i - 1], all[i + 1])))).join('');
  if (!isPair) return `<mrow>${inner}</mrow>`;
  if (isHeard && wordOf(open) && wordOf(close)) return readAs('mrow', '', { o: element(kids[0]), a: isSeveral ? `<mrow>${inner}</mrow>` : inner, c: element(kids.at(-1)) }, [wordOf(open), 'a', wordOf(close)]);
  const held = isSeveral ? `<mrow>${inner}</mrow>` : inner;
  if (isListed) return readAs('mrow', '', { open: element(kids[0]), held: isSeveral ? held : `<mrow>${held}</mrow>`, shut: element(kids.at(-1)) }, ['open', 'held', 'shut']);
  return `<mrow>${element(kids[0])}${held}${element(kids.at(-1))}</mrow>`;
}

/** The R of an index 21R is no unit of 21, as MathCAT has it: with a separator between them it is the letter. */
const unlikeUnits = (x) => ({ ...x, kids: x.kids.flatMap((k, i) => (isLetter(k) && k.upright && !k.parted && x.kids[i - 1]?.type === 'mn' ? [{ type: 'mo', text: '\u2063' }, k] : [k])) });
/**
 * MathCAT gives a script after nothing to what follows: of q_i = 3 with the q
 * in the text it says "is equal to pre sub i". Before a sign or a word it gets
 * a base that nobody hears.
 */
const onItsOwn = (x, before, next) => (isUpperLeft(x) && (!before || before.type === 'mo' || (before.type === 'mtext' && /\p{L}$/u.test(before.text))) && (!next || next.type === 'mtext' || (next.type === 'mo' && !next.fence)) ? { ...x, base: { type: 'mo', text: '\u2063' } } : x);

/**
 * MathCAT does not say where a root ends, nor a fraction, but for a pause that
 * is there as well when its last part is a longer one. With a factor behind it,
 * √k A and √(kA), or 1/√k A and 1/(√k A), are the same to hear.
 */
const goesOnBehind = (kids, i) => {
  const next = /^[\u2061-\u2064]$/.test(kids[i + 1]?.text) ? i + 2 : i + 1;
  return (isOpenEnded(kids[i]) && isFactor(kids, next)) || (isLong(kids[i]) && goesOn(kids, next));
};
/** What holds more than two leaves: of (a + b)/c + 1 and (a + b)/(c + 1) MathCAT says the same but for a pause. */
const isLong = (x) => (isRoot(x) ? true : x?.type === 'mfrac' && !!x.bar && !isRule(x) && !(isLeaf(x.top) && isLeaf(x.bottom)));
const lastOf = (x) => (x?.type === 'mrow' ? x.kids.at(-1) : x);
/** "3 halves c" is not 3/(2c), but "a over b c" is said of both. */
const isShortFraction = (x) => [x.top, x.bottom].every(isLeaf) && ![x.top, x.bottom].every((y) => /^\d$/.test(y.text || ''));
const isOpenEnded = (x) => !(x?.type === 'mfrac' && isRule(x)) && (isRoot(x) || (x?.type === 'mfrac' && !!x.bar && (isShortFraction(x) || !isLeaf(lastOf(x.bottom)))));
const isRoot = (x) => x?.type === 'msqrt' || (x?.type === 'mroot' && x.script?.text === '3');
const endsAloud = (x) => (isRoot(x) ? readAs(x.type, '', { r: element(x.base), ...(x.script && { d: element(x.script) }) }, [`the ${x.script ? 'cube' : 'square'} root of`, 'r', 'end root']) : readAs('mfrac', '', { n: element(x.top), d: element(x.bottom) }, ['the fraction', 'n', 'over', 'd', 'end fraction']));
/** The 𝑎/𝑏 of (𝑎/𝑏)², typed without brackets: "a over b squared" is a/b² to the ear. */
const endsBeforeScript = (x) => (x?.type === 'mrow' && !x.fenced && x.kids.length === 1 ? endsBeforeScript(x.kids[0]) : isOpenEnded(x) ? endsAloud(x) : '');

/** The base or the index of something: MathCAT leaves the brackets out of T_[ab] and (2m)_k, which make the difference. */
const heard = (x) => (x?.type === 'mrow' && !x.named && !x.shown && !x.lowered ? inRow(unlikeUnits(x), true) : element(x));
/** ∇²F, which MathCAT says as the Laplacian of F also where it is the matrix of all second derivatives. */
const isNablaSquared = (x) => x?.type === 'msup' && x.base?.text === '∇' && x.script?.text === '2';
/** The digits in 12.3(4)°, which would be "12.3 4 degrees". */
const isUncertainty = (x) => x?.type === 'mrow' && x.kids.length === 3 && x.kids[1].type === 'mn';

const isGap = (x) => x.type === 'mspace' || (x.type === 'mtext' && !x.text.trim());
/** What stands in a row, without its gaps: some readers say "empty" there. One that parts two formulas is a separator, which is read as a pause. */
function apart(kids) {
  const parts = (x) => !!x && x.type !== 'mtext' && !(x.type === 'mo' && /^[,;.:]$/.test(x.text));
  const end = (x, last) => (x?.type === 'mrow' && x.kids.length && !x.fenced ? end(x.kids.at(last ? -1 : 0), last) : x);
  let before; // the last thing before here that is no gap
  return kids.flatMap((x, i) => {
    if (!isGap(x)) { before = x; return [x]; }
    const isWide = x.type === 'mspace' && !(kids[i + 1] && isGap(kids[i + 1]));
    return isWide && parts(end(before, true)) && parts(end(kids[i + 1])) ? [{ type: 'mo', text: '\u2063' }] : [];
  });
}

/** A limsup or a sup and what it tends to; of a lim MathCAT tells it by itself, of these it reads the arrow, but says "of". */
const goesTo = (x) => (x.base?.type === 'mi' && x.base.text !== 'lim' && tending(x) ? readAs(x.type, '', { b: element(x.base), l: element(tending(x)) }, ['the', 'b', 'as', 'l']) : '');

/** A sum whose condition stands above it, or below a sum with both its ends. */
function whereIn(x) {
  const sum = sumWhere(x);
  if (!sum) return '';
  const part = (y, name) => y && mark(element(y), `arg="${name}"`);
  const [b, l, h, w] = [part(sum.of, 'b'), part(sum.low, 'l'), part(sum.high, 'h'), part(sum.where, 'w')];
  const intent = `_(${[literal('the'), '$b', ...(h ? [literal('from'), '$l', literal('to'), '$h'] : [literal('over'), '$l']), literal('where'), '$w', literal('of')].join(',')})`;
  if (!h) return `<${x.type} intent="${intent}">${b}${l}${w}</${x.type}>`;
  return `<${x.type} intent="${intent}"><munderover>${b}${l}${h}</munderover>${w}</${x.type}>`;
}

/** The elements of the formula at hand that are written: some are looked at before they are used, and so would each in them be, twice as often with each level. */
let written = null;

function element(x) {
  if (!x) return shownElement(x);
  if (written) {
    if (!written.has(x)) written.set(x, shownElement(x));
    return written.get(x);
  }
  written = new Map();
  try { return element(x); } finally { written = null; }
}

/** With what pagemath.js adds for a browser: `shown`, attributes; `lowered`, how far it goes down. */
function shownElement(x) {
  const xml = plainElement(x);
  const shown = x?.shown ? mark(xml, x.shown) : xml;
  return x?.lowered ? `<mpadded voffset="${x.lowered}">${shown}</mpadded>` : shown;
}

/** MathCAT looks for units, numerals and elements in a name: it says mix as "m i x", and of a paper without chemistry PIS as "cap p IS". A separator nobody hears keeps the name whole. */
const wholeName = (x) => (x.whole || /^(mix|div)$/.test(x.text) ? `${x.text}\u2063` : x.text);

/** Text in a formula: its number, digits in brackets, which are an uncertainty, or words. */
function text(x, number) {
  const t = x.text.trim();
  // read as "empty" by some
  if (!t) return '<mspace width="0.33em"/>';
  if (number) return `<mtext intent="${number}">\u00a0${escape(t)}</mtext>`;
  if (/^\(\d+\)$/.test(t)) return `<mtext intent="${literal(`open paren ${t.slice(1, -1)} close paren`)}">\u00a0${escape(t)}</mtext>`;
  // the hyphen of IL-6 would be a minus
  if (/^[-\u2010]$/.test(t)) return `<mtext intent="_hyphen">${escape(t)}</mtext>`;
  if (t.includes('␣')) return `<mtext intent="${literal(speech(x))}">${escape(t)}</mtext>`;
  return `<mtext>${escape(wholeName(x).replace(/^ | $|^(?=\()/g, '\u00a0'))}</mtext>`;
}

/** A ket with a script outside it says where it ends: the prime of |0⟩′ is not that of |0′⟩. */
const withEnd = (x) => (x?.type !== 'mrow' ? x : x.named ? { ...x, hasEnd: true } : x.kids.length === 1 && x.kids[0].named ? { ...x, kids: [withEnd(x.kids[0])] } : x);

function plainElement(x) {
  if (!x) return '<mrow></mrow>';
  // MathCAT knows the bar of 0.3, but not one behind other digits
  if (x.isToldWhole) return `<mover intent="${literal(x.base.said)}"><mo>=</mo>${element(x.script)}</mover>`;
  if (x.type === 'mover' && /^with repeating/.test(x.said || '')) return `<mover accent="true" intent="${literal(x.said)}"><mn>${escape(x.base.text)}</mn><mo>¯</mo></mover>`;
  if (SCRIPTED.has(x.type) && withEnd(x.base) !== x.base) x = { ...x, base: withEnd(x.base) };
  // e\textsuperscript{--} is a minus drawn with a dash
  const own = highOf(x);
  if (own?.type === 'mtext' && /^\s*[–-]\s*$/.test(own.text)) x = { ...x, [x.type === 'msup' ? 'script' : 'high']: { type: 'mo', text: '−' } };
  const { type } = x;
  // V_tan has no tangent
  const isName = type === 'mi' && x.upright && !x.operator && /^(tg|tan|sin|cos|cot|sec|csc|det|sh|ch)$/.test(x.text);
  // readers say "the real part of" themselves
  // and "partial derivative" also for ∂_C f, a subdifferential, and ∂M, a boundary
  // µb is micro-bits to MathCAT
  const said = (x.isPartOf && [...x.text].length === 1 ? '' : x.isCalled ? x.said?.replace(/ of$/, '') : x.said) || x.aloud || (isDoubleStruck(x) && speech(x)) || (x.isNoUnit && x.text) || (type === 'mi' && x.upright && IMAGE.test(x.text) && x.text) || ((isName || (type === 'mi' && NO_UNIT.test(x.text))) && x.text) || (type === 'mi' && wordInFace(x.text)) || (type === 'mi' && x.text === 'µb' && 'microbarns') || (x.text === '∂' && 'partial') || ((MISREAD.has(x.text) || isStruckOut(x) || (UNHEARD.has(x.text) && wordOf(x.text) !== x.text)) && ['mi', 'mo'].includes(type) && wordOf(x.text));
  const number = x.number && literal(`equation ${x.number}`);
  // an upright Ω is read as "ohms"
  const intent = said || (type === 'mi' && x.upright && x.text === 'Ω') || isMisnamed(x) || isVariant(x.text) || isAlwaysBold(x.text || '') || /^[\p{L}∂∇]\p{M}+$/u.test(x.text || '') ? ` intent="${literal(said || wordOf(x.text))}"`
    // behind a slash MathCAT would leave µm as it is
    : type === 'mi' && x.upright && /^µ\p{L}/u.test(x.text) ? ' intent=":unit"' : '';
  if (isBinomial(x) && (isClosedBinomial(x) || x.chooses)) return raised(x);
  if (isDividedOut(x)) return readAs('mrow', '', { s: element(x.kids[0]), q: element(x.kids[1]) }, ['slash', 'quantity', 'q', 'end quantity']);
  if (type === 'msup' && barred(x.base) && !scripted(x)) return `<msup>${barred(x.base)}${element(x.script)}</msup>`;
  if (type === 'msup' && /^[′″‴*∗⋆†]$/.test(x.script.text || '') && barred(x.base, true)) return readAs('msup', '', { b: barred(x.base, true), h: element(x.script) }, ['b', x.script.mark || RAISED[x.script.text] || wordOf(x.script.text)]);
  if (/^msu(b|p|bsup)$/.test(type) && isBinomial(x.base)) return `<${type}>${raised({ ...x.base, isRaised: true })}${[x.low, x.high, x.script].filter(Boolean).map(element).join('')}</${type}>`;
  switch (type) {
    // a single letter is italic by itself
    // MathCAT loses what follows the name of this operation in a row with a sign nobody sees
    case 'mi': return x.text === 'mod' ? '<mo>mod</mo>' : `<mi${x.upright && [...x.text].length === 1 ? ' mathvariant="normal"' : ''}${intent}>${escape(intent ? x.text : wholeName(x))}</mi>`;
    case 'mn': if (x.said && /,/.test(x.text)) return `<mn intent="${literal(x.said)}">${escape(x.text)}</mn>`; return BOLD_DIGIT.test(x.text) ? boldNumber(x.text.normalize('NFKC')) : `<mn>${escape(x.text)}</mn>`;
    // | is taken for one of a pair whatever its intent, and ∣ for "divides" without one
    // the place of an argument stands for a thing; as a sign at the beginning MathCAT would say "negative"
    case 'mo': if (said === 'dash') return `<mi${intent}>${x.text}</mi>`; if (x.isStop) return `<mo intent="_">${x.text}</mo>`; return `${x.apart ? '<mo>\u2063</mo>' : ''}<mo${x.isBetween ? ' form="infix"' : ''}${intent}>${escape(/^[|∣]$/.test(x.text) ? (said ? '∣' : '|') : /^[‖∥⦀]$/.test(x.text) && /parallel|^double vertical bar$/.test(said) ? '∥' : x.text)}</mo>`;
    case 'mtext': if (x.meant) return `<mtext intent="${literal(x.meant)}">${escape(x.text.trim())}</mtext>`; if (x.tag) return `<mrow intent="${number}"><mo>(</mo>${element(x.tag)}<mo>)</mo></mrow>`; if (IMAGE.test(x.text.trim())) return plainElement({ type: 'mi', text: x.text.trim(), upright: true }); return text(x, number);
    // 2½: readers say the "and" themselves, unless a blank parts the two
    case 'mspace': if (x.said === 'and') return ''; return `<mspace width="${x.isThin ? 0 : 1}em"/>`;
    case 'mrow': if (x.named) return readAs('mrow', '', { o: element(x.kids[0]), x: element({ type, kids: x.kids.slice(1, -1) }), c: element(x.kids.at(-1)) }, [x.named, 'x', ...(x.hasEnd || holdsMore(x) ? [`end ${x.named}`] : [])]); return inRow(x);
    case 'mfrac':
      // two things over each other without a line are no fraction
      if (!x.bar && !x.isChosen && [x.top, x.bottom].filter(isVoid).length === 1) return element(isVoid(x.top) ? x.bottom : x.top);
      if (!x.bar && !x.isChosen) return isNothing(x.top) || (x.top.type === 'mrow' ? x.top.kids : [x.top]).every((k) => k.type === 'mspace' || (k.type === 'mtext' && !k.text.trim())) ? readAs('mfrac', ' linethickness="0"', { t: element(x.top), b: heard(x.bottom) }, ['above', 'b']) : readAs('mfrac', ' linethickness="0"', { t: heard(x.top), b: heard(x.bottom) }, isBrokenLine(x) ? ['t', 'b'] : ['t', 'above', 'b']);
      if (isRule(x)) return readAs('mfrac', '', { t: element(x.top), b: element(x.bottom) }, ['the rule', isNothing(x.top) ? 'without premise' : 't', 'gives', 'b', 'end rule']);
      if (x.hasEnd && x.bar) return readAs('mfrac', '', { t: element(x.top), b: element(x.bottom) }, ['the fraction', 't', 'over', 'b', 'end fraction']); return `<mfrac${x.bar ? '' : ' linethickness="0"'}>${barred(x.top) || element(x.top)}${element(x.bottom)}</mfrac>`;
    case 'menclose': {
      if (x.notation === 'box') return readAs('menclose', ' notation="box"', { b: element(x.base) }, ['boxed', 'b', 'end boxed']);
      const crossed = readAs('menclose', ` notation="${x.notation}"`, { b: element(x.base) }, ['crossed out', 'b', ...(x.hasEnd || !isLeaf(x.base) ? ['end crossed out'] : [])]);
      return x.to ? readAs('msup', '', { b: crossed, t: element(x.to) }, ['b', 'becomes', 't']) : crossed;
    }
    case 'msqrt': return `<msqrt>${element(x.base)}</msqrt>`;
    case 'mtable': if (x.isOfSquares) return squares(x); return `<mtable${x.lines ? ' intent=":lines"' : x.isMatrix ? ' intent=":matrix"' : ''}${linesOf(x)}>${x.rows.map((r) => `<mtr>${filled(r, x).map((c, n, cells) => `<mtd>${c ? element(cells.slice(n + 1).some(Boolean) ? c : withoutStop(c)) : ''}</mtd>`).join('')}</mtr>`).join('')}</mtable>`;
    case 'msub': return goesTo(x) || scripted(x) || `<msub>${heard(x.base)}${heard(x.script)}</msub>`;
    case 'msup':
      if (x.said === 'per minute') return `<mrow intent="_per-minute"><msup><mi>min</mi><mrow><mo>−</mo><mn>1</mn></mrow></msup></mrow>`;
      if (isNablaSquared(x)) return `<mrow intent="_nabla-squared"><msup><mo>∇</mo><mn>2</mn></msup></mrow>`;
      if (/^[′″‴]$/.test(x.script.text || '') && signIn(x.base?.kids?.[0]) === '[') return readAs('msup', '', { b: element(x.base), s: element(x.script) }, ['b', wordOf(x.script.text)]);
      // h(p)′ and h(p′) differ by their brackets, of which MathCAT says none around one letter
      if (/^[′″‴]$/.test(x.script.text || '') && x.base?.kids?.length === 3 && signIn(x.base.kids[0]) === '(' && signIn(x.base.kids[2]) === ')' && isLetter(x.base.kids[1])) return `<msup>${element({ ...x.base, kids: x.base.kids.with(0, { ...x.base.kids[0], plainly: true }) })}${element(x.script)}</msup>`;
      // of ℝ³ it says "R 3", without that the 3 is above
      if (/^[ℂℕℚℝℤ]$/.test(x.base?.text || '') && x.script.type === 'mn' && !x.script.upper && !scripted(x)) return readAs('msup', '', { b: element(x.base), h: element(x.script) }, ['b', ...(ENDS[x.script.text] ? [ENDS[x.script.text]] : ['to the', 'h'])]);
      return scripted(x) || `<msup>${isUncertainty(x.base) ? heard(x.base) : endsBeforeScript(x.base) || element(x.base)}${element(x.script)}</msup>`;
    case 'msubsup': return whereIn(x) || scripted(x) || `<msubsup>${heard(x.base)}${heard(x.low)}${element(x.high)}</msubsup>`;
    case 'mmultiscripts': {
      const [below, above] = [{ ...x.before, high: null }, x.before].map((y, n) => (n ? highOf(y) : y.type === 'msub' ? y.script : y.low));
      // ³P₀ is no count of permutations
      const isCount = above && x.base.type === 'msub' && /^[PC]$/.test(x.base.base?.text?.normalize('NFKC'));
      const letter = isCount ? { ...x.base, isMark: true } : x.base;
      const own = SCRIPTED.has(letter.type) && !scripted(letter) ? letter : { base: letter };
      const after = own.type ? `${own.type === 'msup' ? '<mrow></mrow>' : heard(own.type === 'msub' ? own.script : own.low)}${element(highOf(own))}` : '';
      return `<mmultiscripts>${heard(own.base)}${after}<mprescripts/>${below ? heard(below) : '<mrow></mrow>'}${element(above)}</mmultiscripts>`;
    }
    case 'munderover': return whereIn(x) || (isPrimedSum(x) && scripted(x)) || `<munderover>${element(x.base)}${element(x.low)}${element(x.high)}</munderover>`;
    default: {
      if (type === 'munder' && !x.accent && goesTo(x)) return goesTo(x);
      if (type === 'munder' && whereIn(x)) return whereIn(x);
      if (x.accent && /^[ıȷ]$/.test(x.base?.text || '')) return element({ ...x, base: { ...x.base, text: x.base.text === 'ı' ? 'i' : 'j' } });
      const accent = x.accent ? (type === 'mover' ? ' accent="true"' : ' accentunder="true"') : '';
      const sign = type === 'mover' && x.accent ? x.script?.text : '';
      // two letters with a line above are a segment for MathCAT
      if (/^[¯\u0304]$/.test(sign) && x.base?.type === 'mrow') return readAs(type, accent, { b: element(x.base), s: element(x.script) }, ['quantity', 'b', 'with a bar']);
      // and one above a letter with words of its own a line
      if (/^[¯\u0304]$/.test(sign) && / intent=/.test(element(x.base))) return readAs(type, accent, { b: element(x.base), s: element(x.script) }, ['b', 'bar']);
      if (sign && x.script.said === 'with dot above' && isLetter(x.base)) return readAs(type, accent, { b: element(x.base), s: '<mo>˙</mo>' }, ['b', 'with dot above']);
      if (sign && /^with (?:left (?:right )?)?arrow above$/.test(x.script.said || '')) return readAs(type, accent, { b: element(x.base), s: /^[⃗\u20d7]$/.test(sign) ? '<mo>→</mo>' : `<mo>${sign}</mo>` }, isLetter(x.base) ? ['b', x.script.said] : ['quantity', 'b', 'end quantity', x.script.said]);
      // "g sub x, with tilde above of b" would be a tilde above the b
      const [, name] = (sign && /^quantity .* end quantity ((?:with )?[a-z ]+)$/.exec(speech(x))) || [];
      if (name) return readAs(type, accent, { b: element(x.base), s: `<mo>${escape(sign)}</mo>` }, ['quantity', 'b', 'end quantity', name]);
      return `<${type}${accent}>${element(x.base)}${/^[⃗\u20d7]$/.test(sign) ? '<mo>→</mo>' : element(x.script)}</${type}>`;
    }
  }
}

/** The point of 28.″1, where the digits are text of the line, has no words of its own. */
const whole = (x) => (unitOverPoint(x) ? `<mrow intent="${literal(speech(x))}">${element(x)}</mrow>` : element(x));
/**
 * Whether a formula ends in a table, as aligned lines and cases do. MathCAT
 * takes S = Z[p+q] in one for a chemical equation, S being sulphur, and then
 * keeps to itself what brackets mean and hold. With a separator behind the
 * table, which nobody hears, it does not guess. UEB braille marks each line
 * then, so it is set only where a letter is the sign of an element, or of a
 * group as R and X are.
 */
const CHEMICAL = /^(?:A[cglmrstu]|B[aehikr]?|C[adefl-orsu]?|D[bsy]|E[rstu]|F[elmr]?|G[ade]|H[efgos]?|I[nr]?|Kr?|L[airuv]|M[cdegnot]|N[abdehiop]?|Os?|P[abdhmortu]?|R[abefghnu]?|S[bcegimnr]?|T[abcehilm]|U|V|W|Xe?|Yb?|Z[nr])$/;
const holdsElement = (x) => (Array.isArray(x) ? x.some(holdsElement) : !!x && typeof x === 'object' && ((/^m(?:i|text)$/.test(x.type) && CHEMICAL.test((x.text || '').trim())) || Object.values(x).some((y) => y && typeof y === 'object' && holdsElement(y))));
const endsInTable = (x) => (x?.type === 'mrow' ? endsInTable(x.kids.at(-1)) : x?.type === 'mtable');
const isNumberOnly = (x) => !!x.number || (x.type === 'mrow' && x.kids.length > 0 && x.kids.every((k) => k.type === 'mspace' || isNumberOnly(k)));
/** A formula whose full stop, comma or semicolon is the sentence's: MathCAT says "dot" for the first, as for a derivative, and names the others before a number. */
const withoutStop = (x) => {
  if (x?.type === 'mo' && /^[.,;:]$/.test(x.text)) return { type: 'mo', text: x.text, isStop: true };
  if (x?.type === 'mtable' && x.lines) return { ...x, rows: x.rows.map((r) => { const n = r.findLastIndex((c) => c && !isNumberOnly(c)); return n < 0 ? r : r.with(n, withoutStop(r[n])); }) };
  if (x?.type !== 'mrow' || x.fenced || x.kids.length < 2 && x.kids[0]?.type !== 'mrow' && x.kids[0]?.type !== 'mtable') return x;
  const n = x.kids.findLastIndex((k) => !isGap(k) && !k.number);
  // :φ²: has two of them
  if (x.kids[n]?.text === ':' && x.kids.some((k, i) => i < n && k.text === ':')) return x;
  return n < 1 && x.kids[n]?.type === 'mo' || n < 0 ? x : { ...x, kids: x.kids.with(n, withoutStop(x.kids[n])) };
};
/** ∇s where ∇ is a connection: MathCAT would say "gradient of s", also against an intent on the sign alone. */
// the ∇ of ∇^h is told by what is around it already, and in a row of its own it would be "to the h-th power"
const asConnection = (xml) => xml.replace(/<m([io])(?![^>]* arg=)(?: [^>]*)?>∇<\/m\1>/g, '<mrow intent="_nabla">$&</mrow>')
  // and "nabla times v" for ∇ · v
  .replace(/(∇<\/m[io]><\/mrow>)<mo>([·⋅])<\/mo>/g, '$1<mo intent="_dot">$2</mo>')
  // without a separator it is "nabla times" before a bracket
  .replace(/(∇<\/m[io]><\/mrow>)(?=<mrow><mo>[([]<)/g, '$1<mo>\u2063</mo>');
const mathmlKept = remembered((y, display, x = withoutStop(y)) => `<math xmlns="http://www.w3.org/1998/Math/MathML"${display ? ' display="block"' : ''}>${endsInTable(x) && holdsElement(x) ? `<mrow>${whole(x)}<mo>\u2063</mo></mrow>` : whole(x)}</math>`);
// by its own name, which the log and the tests know a rule by
function mathml(x, display) { return mathmlKept(x, display); }

module.exports = { asConnection, mathml, escape, whole, apart, isGap };
