/**
 * What only the whole paper tells of a sign: |F| is no absolute value where
 * another formula has x ∈ F, and in x ∼ P the P is a law where another one
 * has the mean over x ∼ P. Runs over the finished document. Where the paper
 * does not say it clearly, the words stay as they are; bars that hold no
 * number are named as signs, since a set may have a size, a measure or a
 * length.
 */
const { areObjects, isBinomial, isRule, speech, tending, tends, wordOf } = require('./speech.js');
const { mathml } = require('./mathml.js');
const { each: eachElement, element, firstText, isText, lastText, leaf, piecesOf, reading, textOf, textPieces, wordsOf } = require('./elements.js');
const { WIDEST, bracketsIn, endsOfPairs, kept } = require('./brackets.js');
const { COUNTED, isOfSpace } = require('./meaning.js');
const { areOfOneKind, definesByTwoBounds, estimates, hasFactorial, IMPLIES, joinedWithOthers, reasonsIn, weigh, WEIGHED } = require('./evidence.js');
const { speaksOf } = require('./foreign.js');
const { glossOf } = require('./glosses.js');
const { mayHoldName, nameScripts, scriptNames } = require('./scriptnames.js');
const { tellRules } = require('./inference.js');
const { joinAngles, tellItalicUnits } = require('./italicunits.js');
const { isEnglish, languageByWords } = require('./languages.js');
const { agree, highsIn } = require('./agree.js');
const { BOLD_ELL } = require('./mathchars.js');
const { answer, byKey, findOpen, noteReasons } = require('./open.js');
const { gathered, readingPaper, Watched } = require('./guard.js');
const { findProven, knownFrom, weighPowers } = require('./powers.js');
const { weighRaised } = require('./raised.js');
const { tellSureLabels } = require('./surelabels.js');
const { eachNode: each, flatRow, isLeaf, partsOf } = require('./nodes.js');
const { doubtSigns } = require('./signscore.js');

const SCRIPTED = /^m(sub|sup|subsup)$/;
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
/** The letter below scripts and accents. */
const stem = (x) => (SCRIPTED.test(x?.type) || (x?.type === 'mover' && x.accent) ? stem(x.base) : x);
const isLetter = (x) => x?.type === 'mi' && !x.operator && /^\p{L}$/u.test(x.text);
const SCRIPT_CAPITAL = /[\u{1d49c}-\u{1d4b5}ℬℰℱℋℐℒℳℛ]/u;
const isSign = (x, signs) => x?.type === 'mo' && signs.includes(x.text);
/** A sign, also one with a script: the ) of (x)². */
const signOf = (x) => (x?.type === 'mo' ? x : SCRIPTED.test(x?.type) && x.base?.type === 'mo' ? x.base : null)?.text;
const wordsIn = (x) => (x ? (x.text || '') + partsOf(x).map(wordsIn).join('') : '');
/** Signs side by side, also those in groups of their own, as \left( and \right) make them, without gaps. */
const isUnnamed = (k) => !k.named && !k.said;
const flat = (kids) => flatRow(kids, isUnnamed);
/** The rows of a formula, and what each is a script of. */
function rowsOf(tree) {
  const rows = [];
  const visit = (x, of) => {
    if (x.kids) rows.push({ kids: flat(x.kids), of });
    if (isLeaf(x.type)) return;
    for (const y of partsOf(x)) visit(y, y === x.script || y === x.low || y === x.high ? x : null);
  };
  visit(tree, null);
  return rows;
}

/** The brackets of a row; the rows here are copies, which nobody changes. */
const brackets = kept((kids) => bracketsIn(kids, (k) => k.text, signOf));
/** The number of the bracket that closes the one at `i`, or -1. */
const closing = (kids, i) => brackets(kids).to[i] ?? -1;
/** What `isAt(sign)` finds among kids in no bracket. */
function outside(kids, isAt) {
  const found = [];
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].type === 'mo') { const to = closing(kids, i); if (to > i) { i = to; continue; } }
    if (isAt(kids[i])) found.push(i);
  }
  return found;
}
/** Kids between the signs of `signs`. */
function partsBetween(kids, signs) {
  const at = outside(kids, (k) => isSign(k, signs));
  return [...at, kids.length].map((to, i) => kids.slice(i ? at[i - 1] + 1 : 0, to));
}

/** "F" for F and Fᵢ, "V(" for V(G): what a set is known by. */
const nameAt = (kids, i) => (isLetter(stem(kids[i])) ? stem(kids[i]).text + (isSign(kids[i + 1], '(') ? '(' : '') : null);
function nameBefore(kids, i) {
  if (signOf(kids[i]) !== ')') return isLetter(stem(kids[i])) ? stem(kids[i]).text : null;
  const from = brackets(kids).from[i];
  return from > 0 && isSign(kids[from], '(') ? nameAt(kids, from - 1) : null;
}

const SETS = '∪∩∖⊂⊆⊊⊃⊇⊋';
/** ℝⁿ and {0,1}*, but not ℂ* or ℝ₊: whose elements are no numbers. */
function holdsNoNumbers(kids, i) {
  const at = isSign(kids[i], '{') ? closing(kids, i) : i;
  const high = highOf(kids[at]);
  if (!high) return false;
  const isLarge = isLetter(high) || (high.type === 'mn' && Number(high.text) > 1) || (high.type === 'mrow' && (isLetter(high.kids[0]) || high.kids[0]?.type === 'mn'));
  if (at !== i) return isLarge || /^[∗*⋆]$/.test(high.text);
  const letter = stem(kids[i])?.text;
  return /^[ℝℂℚℤℕ]$/.test(letter) ? isLarge : isSign(high, '∗*⋆') && /^[ΣΓ]$/.test(letter);
}
const isBold = (x) => isLetter(x) && /[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}]/u.test(x.text);
/** How a letter that is no number is known: xᵢ is a part of x. */
const partName = (x) => (isLetter(stem(x)) ? stem(x).text + (lowOf(x) ? '_' : '') : null);

/** Whether something below `base` with a ∼ before `law` is drawn from it: x ∼ D below 𝔼. The i ∼ j of E may be an edge. */
const isDrawn = (base, law) => /^(E|P|Pr|Var|Cov)$/.test((stem(base)?.text || '').normalize('NFKC')) && !(/^[EP]$/.test(stem(base).text) && !stem(base).upright && /^[a-z]$/.test(stem(law)?.text));
const LAWS = /^(?:Beta|Gamma|InvGamma|Unif(?:orm)?|Normal|Gaussian|Exp(?:onential)?|Pois(?:son)?|Bern(?:oulli)?|Bin(?:omial)?|Dir(?:ichlet)?|Laplace|Cauchy|Weibull|Pareto|Wishart|Geom(?:etric)?)$/;
/** X ∼ N(μ, σ²) and U(0, 1), in whatever letters; N(x, y) may count something. Dirichlet(α) and 𝓘𝓖(a, b) have the name of one. */
function isLawAt(kids, i, { isRandom }) {
  const isName = (x) => (x.type === 'mtext' && /^\s*\p{Lu}\p{L}{2,}\s*$/u.test(x.text)) || (isLetter(x) && SCRIPT_CAPITAL.test(x.text));
  if (isRandom && isName(kids[i]) && isSign(kids[i + (isLetter(kids[i]) && isName(kids[i + 1] || {}) ? 2 : 1)], '(')) return true;
  if (!isLetter(kids[i]) || !/^[NU]$/.test(kids[i].text.normalize('NFKC')) || !isSign(kids[i + 1], '(')) return false;
  const to = closing(kids, i + 1);
  return to > 0 && to - i < WIDEST && (isLetter(stem(kids[i - 2])) || kids[i + 2].text === '0') && outside(kids.slice(i + 2, to), (k) => isSign(k, ',')).length === 1;
}

/** Whether what stands above a letter shows that it carries indices or numbers there: S¹, S^{n−1}, C^∞, H^•, W^±, W^a below which a μ stands. Nobody writes the first power of a capital. */
function namesNoPower(x) {
  const high = highOf(x);
  if (!high || !isLetter(stem(x.base)) || stem(x.base).text === 'e') return false;
  const letter = stem(x.base).text.normalize('NFKC');
  // P^∞ may be the limit of the powers of P
  return /^\p{Lu}$/u.test(letter) && ((high.type === 'mn' && high.text === '1') || /^[±∓•∙]$/.test(high.text) || (high.text === '∞' && /^[BCHLSW]$/.test(letter)) || (letter === 'S' && /^[nmd]([+−]1)?$/.test(wordsIn(high))) || (isLetter(high) && /^[μνρσαβλ]+$/.test(wordsIn(lowOf(x))) && /^[a-dij]$/.test(high.text)));
}
/** C_κ beside C¹ and L_n beside L²(ℝ): a number of its own, not the space. C_b, H₀ and L_loc are spaces too. */
const isConstant = (x, { indexed }) => !!lowOf(x) && /^[BCHL]$/.test(stem(x).text) && /^([α-ω]|[ijkmn]|[1-9])$/.test(wordsIn(lowOf(x)).normalize('NFKC')) && !indexed.has(stem(x).text);
/** Whether what stands above x is a number of a sphere or of one of many: S³ where the paper has S¹ or y ∈ S³, 𝕋². ℝ³ is a power. */
const isNumbered = (x, facts) => {
  const { named, sets, firsts } = facts;
  const [letter, high] = [stem(x.base), highOf(x)];
  return high?.type === 'mn' && !high.upper && isLetter(letter) && !/^[ℝℂℚℤℕℍ𝔽]$/u.test(letter.text) && !isConstant(x, facts)
    && (named.has(letter.text) || /[ℙ\u{1d538}-\u{1d550}]/u.test(letter.text) || (/^\p{Lu}$/u.test(letter.text) && sets.has(`${letter.text}${lowOf(x) ? '_' : ''}^`)) || (isLetter(stem(lowOf(x))) && firsts.has(letter.text) && (!facts.reckoned.has(letter.text) || facts.negative.has(`${letter.text}_${wordsIn(lowOf(x))}`))));
};

/** Whether letters stand above and below x as places: E^a_i, but not xᵢⁿ or xₙᵐ. */
const hasPlaces = (x) => x.type === 'msubsup' && isLetter(x.high) && !/^[nmNTt]$/.test(x.high.text) && lettersOf(x.low).length > 0;
/** The letters of a, bj or μν; none for x + y and 2x. */
const lettersOf = (x) => { const all = !x ? [] : x.type === 'mrow' ? x.kids : [x]; return all.every((k) => isLetter(k) && /^\p{Ll}$/u.test(k.text.normalize('NFKC'))) ? all.map((k) => k.text) : []; };
/** Whether what stands above x is a place in a paper that has places above such letters: ∂ⁱ and the frame e^{bj}, which are no powers. */
function isPlaced(x, { places, hasFrame }) {
  const high = highOf(x);
  if (!high || high.upper || high.mark) return false;
  const isFrame = hasFrame && isLetter(x.base) && x.base.text.normalize('NFKC') === 'e';
  if (isFrame && x.type === 'msubsup' && high.type === 'mn' && /^[0-4]$/.test(high.text)) return true;
  const above = lettersOf(high);
  if (!above.length || !above.every((c) => places.has(c))) return false;
  if (x.base?.text === '∂') return true;
  return isFrame;
}

/** The capitals two or more of which stand below something and each above another letter of the same formula, as in ζ_{IJ} φ^I φ^J: they are summed over. */
function summedIn(tree) {
  const [below, above] = [[], new Set()];
  each([tree], (x) => {
    const [low, high] = [lowOf(x), highOf(x)];
    if (low?.type === 'mrow' && low.kids.length > 1 && low.kids.every(isIndexCapital)) below.push(low.kids.map((k) => k.text));
    if (isIndexCapital(high) && isLetter(stem(x))) above.add(high.text);
  });
  return below.filter((all) => all.every((c) => above.has(c))).flat();
}
/** No T, N or M: a transpose and what is counted to. */
const isIndexCapital = (x) => isLetter(x) && /^[A-LPQRSU-Z]$/.test(x.text);
/** The −N of x_{−N}: in a paper with E_− as well its end is told. */
const isSignedLetter = (x) => x?.type === 'mrow' && x.kids.length === 2 && isSign(x.kids[0], '+−') && isLetter(x.kids[1]);
/** φ^I in a paper that sums over I is no power. */
const isSummed = (x, { summed }) => isIndexCapital(highOf(x)) && !highOf(x).upper && !highOf(x).mark && summed.has(highOf(x).text) && isLetter(stem(x)) && stem(x).text !== 'e';

/** "S^" for S³: the name of a space with a number, which is no set to the power of three. */
const spaceAt = (x) => (highOf(x)?.type === 'mn' && !lowOf(x) && isLetter(x.base) && /^\p{Lu}$/u.test(x.base.text) ? `${x.base.text}^` : null);

/** "S_^" for S_0^2 where a set stands: it is one of several with that letter. */
const familyAt = (x) => (highOf(x)?.type === 'mn' && lowOf(x) && isLetter(x.base) && /^\p{Lu}$/u.test(x.base.text) ? `${x.base.text}_^` : null);

/** What is counted with although its letter has numbers above it elsewhere: H · L², N / L², L² + 1, a fraction of L². S² × S³ and S³ / Γ are spaces, L¹ + L² too. */
function powersIn(tree) {
  const found = new Set();
  const isAlone = (x) => (x?.type === 'mrow' && x.kids.length === 1 ? isAlone(x.kids[0]) : spaceAt(x) && x);
  // the coordinates in 3(Z¹)²Z² + 3Z¹
  const firsts = new Set();
  each([tree], (x) => { if (highOf(x)?.text === '1' && isLetter(stem(x))) firsts.add(stem(x).text); });
  each([tree], (x) => { if (x.type === 'mfrac') for (const y of [x.top, x.bottom]) if (isAlone(y)) found.add(isAlone(y)); });
  for (const { kids } of rowsOf(tree)) kids.forEach((k, i) => {
    if (!spaceAt(k)) return;
    const isBy = (sign, other, isAfter) => !!other && !spaceAt(other) && signOf(other) !== '(' && signOf(other) !== '|'
      && (isSign(sign, '·⋅') || (isSign(sign, '×+−') && other.type === 'mn') || (isSign(sign, '/') && (isAfter || other.type === 'mn')));
    if (isBy(kids[i - 1], kids[i - 2], true) || isBy(kids[i + 1], kids[i + 2], false)) found.add(k);
  });
  return new Set([...found].filter((x) => !firsts.has(stem(x).text)));
}

/** u² beside s² in one formula is a square although the paper has a vector (u¹, u²); not where u¹ or u³ stands there too, nor e_3^2 where the paper has e_3^1. */
function squaresIn(tree, facts) {
  const twos = [];
  const counted = new Set();
  each([tree], (x) => {
    const high = highOf(x);
    if (high?.type !== 'mn' || !isLetter(stem(x.base))) return;
    if (high.text === '2') twos.push(x); else counted.add(stem(x.base).text);
  });
  const isPlain = twos.some((x) => !highOf(x).upper && !isNumbered(x, facts));
  return new Set(isPlain ? twos.filter((x) => /^\p{Ll}$/u.test(stem(x.base).text) && !counted.has(stem(x.base).text) && !(lowOf(x) && facts.indexed.has(stem(x.base).text))) : []);
}

/** W₂² is the square of a distance between laws. */
const isSpaceLike = (k) => ['msup', 'msubsup'].includes(k?.type) && highOf(k).type === 'mn' && isLetter(k.base) && (k.base.text === 'ℓ' || /^[LHCW]$/.test(k.base.text.normalize('NFKC'))) && !(k.low?.type === 'mn' && k.base.text === 'W');
/** L²(ℝ), H²(M), C³([0,1]), L²(a, b), L²(dx), C²[0, 1]; H²(t), H²(T) and C²(1 + x) are squares. */
function isSpaceAt(kids, i) {
  if (!isSpaceLike(kids[i])) return false;
  const to = isSign(kids[i + 1], '([') ? closing(kids, i + 1) : -1;
  const held = kids.slice(i + 2, to);
  const first = stem(held[0]);
  // between two ends
  const isEnd = (part) => /^[+−-]?([\d.]+|[abcdLRT]|2?π|∞)$/.test(part.map((y) => y.text || '?').join('').normalize('NFKC'));
  const parts = to > 0 && held.length < 8 ? partsBetween(held, ',') : [];
  if (parts.length === 2 && parts.every(isEnd)) return true;
  if (isSign(kids[i + 1], '[')) return false;
  if (to > 0 && held.length > 1 && first?.text?.normalize('NFKC') === 'd' && held.length < 4 && held.slice(1).every((y) => isLetter(stem(y)))) return true;
  return to > 0 && !outside(held, (y) => isSign(y, '+−')).length && (isSign(first, '[') || (isLetter(first) && /^\p{Lu}$/u.test(first.text.normalize('NFKC')) && (first.text !== 'T' || held.length > 1)) || (first?.type === 'mn' && isSign(held[1], ',')));
}

/** "π n" for πⁿ. */
const pairOf = (x) => `${stem(x).text} ${highOf(x).text}`;
const isOneOfRow = (x, { above, raised, barred }) => (isLetter(highOf(x)) && !highOf(x).upper && !highOf(x).mark && barred.has(stem(x)?.text)) || isLetter(highOf(x)) && !highOf(x).upper && !highOf(x).mark && isLetter(x.base) && above.has(pairOf(x)) && !raised.has(x.base.text);
/** The n of w^{n+1} and w^n, or null. */
const stepOf = (x) => { const high = highOf(x); if (!high || !isLetter(stem(x)) || /[ℝℂℚℤℕℍ\u{1d538}-\u{1d56b}]/u.test(stem(x).text)) return null; const [n, sign, one, more] = high.type === 'mrow' ? high.kids : [high, null, null]; return isLetter(n) && /^[a-z]$/.test(n.text.normalize('NFKC')) && (!sign || (isSign(sign, '+−-') && one?.text === '1' && !more)) ? n.text : null; };
/** Whether w^n is the n-th of its kind: the paper steps from w^n to w^{n+1} and begins with w^0, which is not said to be 1. */
const isStep = (x, { stepped, begun, ofOne }) => { const n = stepOf(x); return !!n && !highOf(x).upper && stepped.has(`${stem(x).text} ${n}`) && begun.has(stem(x).text) && !ofOne.has(stem(x).text); };
/** "gab" for g_{ab} and g^{ab}. */
const pairIn = (x, { kids }) => [stem(x), ...kids].map((k) => k.text).join('');
/** The letters spacetime is counted by. */
const PLACES = /^[μνρσλκ]$/;
/** J_μ^5 is no fifth power, nor is γ⁵ beside γ^μ, nor A² = A³ where A^μ is a vector. */
const isComponent = (x, { fifths, vectors, components, pairs }) => {
  const high = highOf(x);
  if (!high || high.upper || high.mark) return false;
  // g^{ab} beside g_{ab}
  if (high.type === 'mrow') return high.kids.length === 2 && high.kids.every(isLetter) && isLetter(stem(x)) && stem(x).text !== 'e' && pairs.has(pairIn(x, high));
  const name = high.type === 'mn' && isLetter(stem(x)) ? stem(x).text : '';
  return !!name && ((high.text === '5' && fifths.has(name) && (name !== 'γ' || vectors.has(name))) || (/^[0-3]$/.test(high.text) && components.has(name) && vectors.has(name)));
};
/** (k₂ − k₁)^ρ beside g_{μν}: a sum of vectors has places; a power is that of (r/r₀)^ν or (1 + z)^μ. */
function isSumPlaced(kids, i, facts) {
  const [x, high] = [kids[i], highOf(kids[i])];
  if (!facts.isInSpacetime || !high || high.upper || !PLACES.test(high.text || '')) return false;
  let held = x.base.fenced ? x.base.kids.slice(1, -1) : null;
  if (!held && isSign(x.base, ')')) { let from = i - 1; while (from > 0 && i - from < WIDEST && !isSign(kids[from], '(')) from--; held = kids.slice(from + 1, i); }
  held = held?.length === 1 && held[0].type === 'mrow' ? held[0].kids : held;
  return !!held && held.length > 2 && held.every((k) => isSign(k, '+−') || isLetter(stem(k))) && held.some((k) => isSign(k, '+−'));
}
/** The capitals that are numbers in a paper: E in a fraction, in 2E, E > 0, E = 3 or E − E₀. */
function numbersIn(trees) {
  const found = new Set();
  const isIt = (x) => isCapital(x) && !/^[\u{1d538}-\u{1d550}ℂℍℕℙℚℝℤ]$/u.test(stem(x).text);
  const add = (kids, i) => { if (isIt(kids[i]) && !isSign(kids[i + 1], '(')) found.add(stem(kids[i]).text); };
  each(trees, (x) => { if (x.type === 'mfrac' && !x.isBinomial) for (const y of [x.top, x.bottom]) { const kids = y?.type === 'mrow' ? y.kids : [y]; if (!outside(kids, (k) => isSign(k, '⊗⊕∩∪∈')).length) kids.forEach((_, i) => add(kids, i)); } });
  for (const { kids } of trees.flatMap(rowsOf)) kids.forEach((k, i) => {
    if (k.type === 'mn' && isIt(kids[i + 1]) && !isSign(kids[i - 1], '/')) add(kids, i + 1);
    if (isSign(k, '=<>≤≥⩽⩾≈≃≲≳') && kids[i + 1]?.type === 'mn' && !(isSign(k, '=') && /^[01]$/.test(kids[i + 1].text)) && (i === 1 || isSign(kids[i - 2], ',;='))) add([kids[i - 1]], 0);
    if (isSign(k, '−') && isIt(kids[i - 1]) && isIt(kids[i + 1])) { found.add(stem(kids[i - 1]).text); add(kids, i + 1); }
  });
  return found;
}

/** U^{-1} before the first step U^0, where the paper goes from U^{n-1} to U^{n+1}: no inverse, and then nor is V^{-1} for sure. */
const isStepBack = (x, { goesBack }) => goesBack && isLetter(stem(x.base)) && highOf(x)?.type === 'mrow' && !highOf(x).upper && wordsIn(highOf(x)) === '−1';
/** Whether a paper counts the steps of a letter by what stands above it, from −1 on. */
function hasStepsBack(trees) {
  const above = new Map();
  each(trees, (x) => { if (highOf(x) && isLetter(stem(x.base))) above.set(stem(x.base).text, (above.get(stem(x.base).text) || new Set()).add(wordsIn(highOf(x)))); });
  return [...above.values()].some((all) => all.has('−1') && all.has('0') && ['n', 'k', 'm', 'i', 'j', 't'].some((c) => all.has(`${c}+1`) && all.has(`${c}−1`)));
}
/** What the formulas of a paper tell of its letters. */
function factsOf(trees) {
  const facts = { spaces: 0, sizes: 0, stepped: new Set(), begun: new Set(), ofOne: new Set(), firsts: new Set(), reckoned: new Set(), negative: new Set(), sets: new Set(), others: new Set(), laws: new Set(), named: new Set(), indexed: new Set(), counted: new Set(), fifths: new Set(['γ']), vectors: new Set(), components: new Set(), pairs: new Set(), isInSpacetime: false, above: new Set(), summed: new Set(), raised: new Set(), barred: new Set(), families: new Set(), interiors: new Set(), starred: new Set(), goesBack: hasStepsBack(trees), wedges: 0, ands: 0, places: new Set(), equivalences: new Set(), hasFrame: false, hasSignBelow: false, hasTMatrix: false, hasMeasures: false, hasWeakLimits: false, isOnCategories: false, isRandom: false };
  const add = (set, name) => { if (name) set.add(name); };
  each(trees, (x) => {
    // 𝔼, Pr and Var; an E may be an energy
    if (/^(𝔼|Pr|Prob|Var|Cov)$/u.test(x.text) || x.said === 'is distributed as') facts.isRandom = true;
    if (hasPlaces(x) && isLetter(stem(x.base))) { for (const c of [x.high.text, ...lettersOf(x.low)]) facts.places.add(c); if (x.base.text?.normalize('NFKC') === 'e') facts.hasFrame = true; }
    if (namesNoPower(x)) { facts.named.add(stem(x).text); if (lowOf(x)) facts.indexed.add(stem(x).text); }
    const high = highOf(x);
    // β^{*1} and β^{*2}: the first and the second best
    if (high?.kids?.length === 2 && isSign(high.kids[0], '∗*⋆★') && high.kids[1].text === '1' && isLetter(stem(x))) facts.starred.add(stem(x).text);
    if (high?.type === 'mrow' && stepOf(x)) facts.stepped.add(`${stem(x).text} ${stepOf(x)}`);
    if (high?.text === '0' && isLetter(stem(x))) facts.begun.add(stem(x).text);
    (x.kids || []).forEach((k, i) => { if (highOf(k)?.text === '0' && isSign(x.kids[i + 1], '=') && x.kids[i + 2]?.text === '1' && isLetter(stem(k))) facts.ofOne.add(stem(k).text); });
    const [below, places] = [lowOf(x), [high, lowOf(x)].filter((y) => isLetter(y) && PLACES.test(y.text))];
    if (places.length && isLetter(stem(x))) facts.vectors.add(stem(x).text);
    if (isLetter(below) && PLACES.test(below.text) && high?.type === 'mn' && high.text === '5' && isLetter(stem(x))) facts.fifths.add(stem(x).text);
    if (below?.type === 'mrow' && below.kids.length === 2 && below.kids.every((y) => PLACES.test(y.text || ''))) facts.isInSpacetime = true;
    if (below?.type === 'mrow' && below.kids.length === 2 && below.kids.every(isLetter) && isLetter(stem(x))) facts.pairs.add(pairIn(x, below));
    // A² = A³
    (x.kids || []).forEach((k, i) => {
      const [one, other] = [k, x.kids[i + 2]];
      if (isSign(x.kids[i + 1], '=,') && [one, other].every((y) => y?.type === 'msup' && isLetter(y.base) && /^[0-3]$/.test(y.script.text || '')) && one.base.text === other.base.text && one.script.text !== other.script.text) facts.components.add(one.base.text);
    });
    if (high && isLetter(stem(x))) { if (isLetter(high) && high.upper) facts.above.add(pairOf(x)); else if (high.type === 'mn' && !high.upper && stem(x).text !== 'π') facts.raised.add(stem(x).text); }
    // π_i^1: nobody writes the first power, so π_i^2 is the second
    if (x.type === 'msubsup' && high.type === 'mn' && high.text === '1' && isLetter(x.base) && x.base.text !== 'e' && isLetter(stem(x.low))) facts.firsts.add(x.base.text);
    // c_δ^2 = −1: no square of a number is below zero
    (x.kids || []).forEach((k, i) => { if (k.type === 'msubsup' && k.high.type === 'mn' && isLetter(stem(k)) && isSign(x.kids[i + 1], '=') && isSign(x.kids[i + 2], '−-') && x.kids[i + 3]?.type === 'mn') facts.negative.add(`${stem(k).text}_${wordsIn(k.low)}`); });
    // β^{\bar a}: what is above β is a place
    if (high?.type === 'mover' && high.accent && isLetter(high.base) && isLetter(stem(x)) && stem(x).text !== 'e') facts.barred.add(stem(x).text);
    // ∏_{λ^i}: the λ are counted
    if (/^[∑∏]$/.test(x.base?.text || '') && x.script?.type === 'msup' && isLetter(x.script.base) && isLetter(x.script.script)) facts.above.add(pairOf(x.script));
    // ω_E^p and Gr_F^p: a 2 in the place of the p is none of a square
    if (/^[pq]$/.test(high?.text || '') && high.upper && lowOf(x) && !/^\p{Script=Latin}$/u.test(stem(x)?.text || '')) facts.families.add(`${stem(x).text}_${wordsIn(lowOf(x))}`);
    if (high?.isInterior && isLetter(stem(x))) facts.interiors.add(stem(x).text);
    // the ∧ of M^∧ joins nothing
    for (const k of x.kids || []) if (k.type === 'mo' && /^[∧∨]$/.test(k.text)) { if (/^(wedge|vee)$/.test(k.said)) facts.wedges++; else if (!k.said) facts.ands++; }
    // x¹, x² in a row or as the places of a vector, but k¹ alone may be a power of a law
    const list = x.kids || (x.rows || []).flat().flatMap((y) => { const held = (y?.type === 'mrow' ? y.kids : [y]).filter((k) => k && k.type !== 'mspace' && (k.type !== 'mtext' || k.text.trim())); return held.length === 1 ? held : []; });
    const firsts = new Set(list.filter((k) => highOf(k)?.text === '1' && isLetter(stem(k))).map((k) => stem(k).text));
    for (const name of firsts) {
      const all = list.filter((k) => stem(k)?.text === name);
      // r^{−4} + r¹ is reckoned
      if (!all.some((k) => highOf(k) && highOf(k).text !== '1') || all.some((k) => isSign(highOf(k)?.kids?.[0], '−'))) continue;
      facts.named.add(name);
      if (all.some(lowOf)) facts.indexed.add(name);
    }
    if (x.base?.text === '∼' && isIid(x)) facts.isRandom = true;
    if (isSign(lowOf(x), '+−') && isLetter(stem(x))) facts.hasSignBelow = true;
  });
  // Λ³H is an exterior power where no Λ of the paper stands for itself
  const lambdas = trees.flatMap(rowsOf).flatMap(({ kids }) => kids.flatMap((k, i) => (stem(k)?.text === 'Λ' ? [highOf(k) && !lowOf(k) && isLetter(stem(kids[i + 1])) && /^\p{Lu}$/u.test(stem(kids[i + 1]).text.normalize('NFKC'))] : [])));
  if (lambdas.length && lambdas.every(Boolean)) facts.named.add('Λ');
  facts.numbers = numbersIn(trees);
  for (const c of trees.flatMap(summedIn)) facts.summed.add(c);
  for (const { kids, of } of trees.flatMap(rowsOf)) {
    let to = 0; // the next arrow
    const colon = kids.findIndex((y) => isSign(y, ':∶')) >>> 0; // none is behind all
    kids.forEach((k, i) => {
      const [last, next] = [kids[i - 1], kids[i + 1]];
      if (isSign(k, '≃')) { const own = sidesOfEquivalence(kids, i); add(facts.equivalences, own); if (own === 'spaces') facts.spaces++; else if (own === 'numbers') facts.sizes++; }
      if (highOf(k) && isLetter(k.base) && /^\p{Lu}$/u.test(k.base.text.normalize('NFKC')) && isSign(highOf(k), '⊤')) add(facts.others, partName(k));
      if (isSpaceAt(kids, i)) facts.named.add(k.base.text);
      // H^i(X) and H^{2n−1}(X, ℂ): the H³ of the paper is a degree too, also without a space behind it
      if (/^m(sup|subsup)$/.test(k.type) && highOf(k).upper && highOf(k).type !== 'mn' && isLetter(stem(k)) && stem(k).text.normalize('NFKC') === 'H' && !/^[ℋ𝓗]$/u.test(stem(k).text) && isSign(next, '(') && isOfSpace(kids, i + 1)) facts.named.add(stem(k).text);
      // τ¹(n, T): nobody writes the first power of a function
      if (highOf(k)?.text === '1' && isLetter(k.base) && k.base.text !== 'e' && isSign(next, '(') && outside(kids.slice(i + 2, closing(kids, i + 1)), (y) => isSign(y, ',')).length) facts.counted.add(k.base.text);
      // a norm of L²
      if (/^[‖∥⦀⟩)]$/.test(signOf(k) || '') && isSpaceLike(lowOf(k))) facts.named.add(lowOf(k).base.text);
      if (k.type !== 'mo' || !last || !next) return;
      if (isSign(k, '∈∉')) {
        add(facts.sets, nameAt(kids, i + 1));
        add(facts.sets, spaceAt(next));
        add(facts.sets, familyAt(next));
        // x, y ∈ ℝⁿ
        if (holdsNoNumbers(kids, i + 1)) for (let n = i - 1; n >= 0; n -= 2) { if (isLetter(stem(kids[n]))) add(facts.others, partName(kids[n])); if (!isSign(kids[n - 1], ',')) break; }
      } else if (isSign(k, SETS)) {
        add(facts.sets, nameAt(kids, i + 1));
        add(facts.sets, nameBefore(kids, i - 1));
        for (const y of [last, next]) { add(facts.sets, spaceAt(y)); add(facts.sets, familyAt(y)); }
      } else if (isSign(k, '×') && [last, next].every(spaceAt)) for (const y of [last, next]) add(facts.sets, spaceAt(y));
      // u: Σ → D²
      else if (isSign(k, '→⟶') && colon < i) for (const y of [last, next]) add(facts.sets, spaceAt(y));
      else if (isSign(k, '=≔') && isSign(next, '{') && closing(kids, i + 1) === kids.length - 1) add(facts.sets, nameBefore(kids, i - 1));
      else if (isSign(k, ':∶') && isLetter(stem(last))) {
        // a path γ: [0,1] → M and a map into ℝⁿ
        to = Math.max(to, i + 1);
        while (to < kids.length && !isSign(kids[to], '→⟶')) to++;
        const target = kids[to + 1];
        if (target && (holdsNoNumbers(kids, to + 1) || (isSign(next, '[') && isLetter(stem(target)) && !/^[ℝℂℚℤℕ]$/.test(stem(target).text)))) add(facts.others, partName(last));
      } else if (isSign(k, '∼') && isLetter(stem(next)) && ((of && isDrawn(of.base, next) && !isSign(kids[i + 2], '(')) || isKernelAt(kids, i + 1))) facts.laws.add(stem(next).text);
    });
  }
  return facts;
}

/** Whether what bars hold is surely no number. */
function isNoNumber(held, { sets, others }) {
  if (!held.length) return false;
  // S ∩ T, ⋂ₙ Aₙ and the index of a subgroup, G : H
  if (outside(held, (k) => isSign(k, '∪∩∖:∶') || /^[⋃⋂]$/.test((k.base || k).text)).length) return true;
  if (isSign(held[0], '{') && closing(held, 0) === held.length - 1) return true;
  const name = nameAt(held, 0);
  // 𝒯ⱼ, as a capital alone
  if (held.length === 1 && (sets.has(name) || (lowOf(held[0]) && !highOf(held[0]) && SCRIPT_CAPITAL.test(stem(held[0]).text)))) return true;
  if (name?.endsWith('(') && sets.has(name) && closing(held, 1) === held.length - 1) return true;
  // x − y of vectors, ∇u
  return partsBetween(held, '+−').some((part) => (part[0]?.text === '∇' && part.length === 2 && isLetter(stem(part[1])))
    || (part.length === 1 && !highOf(part[0]) && (others.has(partName(part[0])) || isBold(stem(part[0])) || (part[0].type === 'mover' && /^[→⃗\u20d7]$/.test(part[0].script?.text)))));
}

/** X/∼ and [x]_∼. */
function hasOwnTilde(tree) {
  let is = false;
  each([tree], (y) => { if (isSign(lowOf(y), '∼') || y.kids?.some((k, i, kids) => isSign(k, '∼') && isSign(kids[i - 1], '/') && (!kids[i + 1] || isSign(kids[i + 1], ')]},;=')))) is = true; });
  return is;
}
/** ∼ with "i.i.d." above it. */
const isIid = (x) => /^m(over|under|underover)$/.test(x.type) && /\bi\.?\s?i\.?\s?d\b/i.test([x.script, x.low, x.high].map(wordsIn).join(' '));
/** P(· | s): a law of what the dot stands for. */
const isKernelAt = (kids, i) => isLetter(stem(kids[i])) && isSign(kids[i + 1], '(') && /^[·⋅∙]$/.test(kids[i + 2]?.text || '');
/** UA(n), αCUA(n): a law named by capitals, also with a letter before them. */
function isNamedLaw(kids, i) {
  let at = isLetter(stem(kids[i])) && /^[a-zα-ω]$/u.test(stem(kids[i]).text.normalize('NFKC')) ? i + 1 : i;
  if (/^[-\u2010]$/.test(kids[at]?.text?.trim() || '')) at++;
  const name = /^m(i|text)$/.test(kids[at]?.type) ? kids[at].text.trim().replace(/^[-\u2010]/, '') : '';
  return /^\p{Lu}{2,}$/u.test(name) && !/^(GL|SL|SO|SU|PSL|PGL|SP|GO|PU)$/.test(name) && isSign(kids[at + 1], '(');
}
/** Whether a table, or the cases behind a brace, begins at `i` with such laws: m ∼ q(· | a) in one case and r(· | a) in another. */
const areKernelsAt = (kids, i) => { const table = [kids[i], kids[i + 1]].find((k, n) => k?.type === 'mtable' && (!n || isSign(kids[i], '{'))); return !!table && table.rows.every((r) => !!r[0] && isKernelAt(flat(r[0].kids || [r[0]]), 0)); };
/** Whether ∼ at `i` stands before a law, as far as formulas tell. A 𝒟 is one where the paper has means or laws at all; a Q may be an energy. */
function isBeforeLaw(kids, i, of, facts) {
  const next = kids[i + 1];
  return !!next && ((of && isDrawn(of.base, next)) || (isLetter(stem(next)) && facts.laws.has(stem(next).text)) || isKernelAt(kids, i + 1) || areKernelsAt(kids, i + 1)
    || (facts.isRandom && !facts.hasOwnTilde && isLetter(stem(next)) && SCRIPT_CAPITAL.test(stem(next).text)) || (facts.isRandom && isNamedLaw(kids, i + 1)) || isLawAt(kids, i + 1, facts));
}

/** K^{*2}, read as the square of K^*. */
const isSquareOfStar = (x) => /^star (squared|cubed|to the \d)$/.test(highOf(x)?.mark || '');

/** Whether a row says after what number it counts anew, 7 ≡ 1 (mod 3); a mod in an index does not count. */
/** "f = O(g) or f ≪ g if there is a constant C". */
const BOUNDS = /\b(?:writes?|denotes?|notations?|symbols?|means?|say|synonymous\w*)\b[^.]{0,60}≪[^.]{0,120}\bconstants?\b|≪[^.]{0,50}\b(?:up to|for some|there (?:is|exists?))\s+(?:\w+\s+){0,4}constants?\b/i;
/** n ≡ 1 (4), as number theorists leave out the mod. */
const hasBareModulus = (kids) => { const all = kids.filter((k) => k.type !== 'mspace' && !/^[.,;]$/.test(k.text || '')); const [open, modulus, close] = all.slice(-3); return all.length > 3 && isSign(open, '(') && isSign(close, ')') && modulus?.type === 'mn' && /^\d+$/.test(modulus.text) && Number(modulus.text) > 1 && isLetterOrNumber(all.at(-4)); };
/** Whether the place `n` behind `i` is in a bracket that opens behind `i`. */
const isInside = (kids, i, n) => { for (let at = i + 1; at < n; at++) { const to = closing(kids, at); if (to >= n) return true; if (to > at) at = to; } return false; };
const isLetterOrNumber = (k) => k?.type === 'mn' || isLetter(stem(k)) || k?.text === '1';
const hasModulus = (kids, isOutside = false) => (isOutside ? outsideSets(kids) : kids).some((k) => k?.text === 'mod' || (k?.type === 'mtext' && /^\s*(?:\(\s*)?mod\b/.test(k.text)) || (k?.type === 'mrow' && hasModulus(k.kids, isOutside)) || (k?.rows || []).some((row) => hasModulus(row.filter(Boolean), isOutside)));

/** A row without its sets: the mod of G ≃ {6ᵏ mod 47} is that of their elements. */
const outsideSets = (kids) => { let depth = 0; return kids.filter((k) => { if (isSign(k, '{')) depth++; const isIn = depth > 0; if (depth && isSign(k, '}')) depth--; return !isIn && !(k?.type === 'mrow' && isSign(k.kids[0], '{')); }); };

const isCapital = (x) => isLetter(stem(x)) && /^\p{Lu}$/u.test(stem(x).text.normalize('NFKC'));
/** What stands on both sides of the relation at `i`, up to the next relations and commas or the brackets around. */
function sidesOf(kids, i) {
  const isEnd = (k) => ['mspace', 'mtext'].includes(k.type) || (k.type === 'mo' && /^[,;:∶=<>≤≥≠≈≃∼≅≡∝≪≫→↦⇒⇔∈≔]$/.test(k.text)) || /^[=≃→≅]$/.test(k.base?.text || '');
  const { to, from } = brackets(kids);
  let [first, last] = [i, i + 1];
  while (first > 0 && !isEnd(kids[first - 1]) && !(from[first - 1] < 0 && /^[([{⟨]$/.test(kids[first - 1].text || ''))) first = from[first - 1] >= 0 ? from[first - 1] : first - 1;
  while (last < kids.length && !isEnd(kids[last]) && !(from[last] >= 0 && from[last] < i) && !(from[last] < 0 && to[last] < 0 && /^[)\]}⟩]$/.test(signOf(kids[last]) || ''))) last = Math.max(to[last], last) + 1;
  return [kids.slice(first, i), kids.slice(i + 1, last)];
}

/**
 * What the ≃ at `i` stands between: "spaces" (ℤ/2ℤ, H²(X), 𝔸¹ × Y, SO(3)),
 * "numbers" (0.8, 1/x, a sum of small letters), or null where the formula does
 * not tell: G ≃ H and K_P ≃ A_P x^ℓ look alike to the letter.
 */
function sidesOfEquivalence(kids, i) {
  const sides = sidesOf(kids, i);
  // 𝔼 and ℙ alone are a mean and a chance
  const isSpace = (k) => (/^[𝒪𝓞]$/u.test(stem(k)?.text || '') && !!lowOf(k)) || /^[𝔸ℂ𝔻𝔽𝔾ℍ𝕂ℕℚℝ𝕊𝕋ℤ]$/u.test(stem(k)?.text || '') || (stem(k)?.text === 'ℙ' && !!highOf(k)) || (stem(k)?.type === 'mi' && stem(k).upright && /^(Hom|End|Aut|Isom|Mod|Im|Ker|Coker|Gal|Pic|Ext|Tor|Spec|Proj|P?[SG]L|P?S?[OU]|Sp|Spin)$/.test(stem(k).text));
  const holds = (list, is) => list.some((k) => is(k) || partsOf(k).some((y) => holds([y], is)));
  const joins = (list) => list.some((k, n) => (isSign(k, '×⊕⊗⋊⋉∗') || isSign(k.base, '∗×⊕⊗')) && isCapital(list[n - 1]) && isCapital(list[n + 1]));
  // π₁(K), H^j(U, 𝒪)
  const isGroupOf = (list) => !outside(list, (y) => isSign(y, '+−')).length && list.some((k, n) => ((stem(k)?.text === 'π' && lowOf(k)?.type === 'mn') || (stem(k)?.text === 'H' && (highOf(k) || lowOf(k)))) && signOf(list[n + 1]) === '(' && holds(list.slice(n + 2, n + 5), isCapital));
  // 𝒮 ≃ {±1}: the elements are numbers, the set is none
  const isSet = (list) => /^\{$/.test(signOf(list[0]) || signOf(list[0]?.kids?.[0]) || '') && list.length > 0;
  // P ≃ {e^{−t}, t > 1: a number for each case
  if (sides[1].some((k) => k.type === 'mtable' || k.kids?.some((y) => y.type === 'mtable'))) return 'numbers';
  if (sides.some((list) => isSet(list) || holds(list, isSpace) || joins(list) || isGroupOf(list))) return 'spaces';
  const isReckoned = (list) => list.some((k, n) => ['mn', 'mfrac', 'msqrt', 'mroot'].includes(stem(k)?.type) || (isSign(k, '+−±∑∫∏/') && !(isCapital(list[n - 1]) && isCapital(list[n + 1]))) || k.type === 'mrow' && isReckoned(k.kids) || stem(k)?.text === 'e');
  return sides.some(isReckoned) ? 'numbers' : null;
}
/** 1.96, −0.5, 10³ or 3 × 10⁴ and nothing else but its unit; or 36.65M, for what is rounded is no limit. */
const isUnit = (k) => k.type === 'mtext' || (stem(k)?.type === 'mi' && stem(k).upright);
const isTen = (k) => k?.type === 'msup' && k.base.text === '10';
const isOneNumber = (list) => {
  const [first, ...rest] = list.filter((k, i) => k.type !== 'mspace' && (i || !isSign(k, '+−±')));
  if (isTen(first) && rest.every(isUnit)) return true;
  const [times, ten, ...more] = rest;
  return first?.type === 'mn' && (/\.\d/.test(first.text) || rest.every(isUnit) || (isSign(times, '×·⋅') && isTen(ten) && more.every(isUnit)));
};
/** The words of ≃: between spaces it is an equivalence, between numbers it tells how large something is; where nothing shows which, the name of the sign is true of both. */
const EQUIVALENCES = { spaces: 'is equivalent or isomorphic to', numbers: 'is asymptotically equal to', none: 'is similar or equal to' };

/** ν ≪ μ or λ|_I of two measures. A number is never among them, and what has a number, a power or a sum beside it is one. */
const isOfMeasures = (sides, names = null) => (!names || sides.some((list) => list.some((k) => names.has(stem(k)?.text) || /^[μνπρσλγηκΠPQ]$/.test(stem(k)?.text?.normalize('NFKC') || '') || (stem(k)?.upright && /^\p{L}{2,}$/u.test(stem(k).text))))) && sides.every((list) => {
  const [one, ...others] = list.filter((k, i) => !isSign(k, '()') && !(i === list.length - 1 && i && isSign(k.base, '|∣') && lowOf(k)) && !/^∑$/.test(k.base?.text || k.text || ''));
  const name = stem(one)?.text?.normalize('NFKC') || '';
  return !!one && !others.length && (/^[μνπρσλγηκΠ]$/.test(name) || /^\p{Lu}$/u.test(name) || stem(one).type === 'mtext' || (stem(one).upright && /^\p{L}{2,}$/u.test(name))) && !(highOf(one) && /\d/.test(wordsIn(highOf(one)).replace(/^−1$/, '')));
});
const MEASURES = String.raw`(?:(?:sub-?)?probabilit(?:y|ies)|measures?|laws?|distributions?|kernels?)`;
/** The letters a paper calls measures: "a measure K", "two laws K and M", "K is the law of X", and those it says are absolutely continuous. */
function namedMeasures(doc, words = MEASURES) {
  const names = new Set();
  const [isBefore, isBehind] = [new RegExp(String.raw`\b${words}\s*$|\babsolutely\s+continuous\s+(?:with\s+respect\s+to|w\.\s?r\.\s?t\.)\s*$`, 'i'), new RegExp(String.raw`^\s*(?:is|are|be)\s+(?:(?:an?|the|two|both|some)\s+)?(?:[\p{L}-]+\s+){0,2}(?:${words}\b|absolutely\s+continuous)`, 'iu')];
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    const nameOf = (y) => (y?.tree ? stem(rowsOf(y.tree)[0]?.kids[0] || y.tree) : null);
    const one = nameOf(x);
    if (!isLetter(one)) return;
    const isJoined = (n) => /^\s*(?:,|and|or|, and)\s*$/.test(siblings[n - 1] && siblings[n - 1].role !== 'Formula' ? textOf(siblings[n - 1]) : '') && isLetter(nameOf(siblings[n - 2]));
    if (isBefore.test(before) || isBehind.test(after) || (isJoined(at) && names.has(nameOf(siblings[at - 2]).text))) names.add(one.text);
    // "let K and M be measures" names both
    if (isBehind.test(after)) for (let n = at; isJoined(n); n -= 2) names.add(nameOf(siblings[n - 2]).text);
  });
  return names;
}
/** P(x, ·): what a place is left free in, a measure for each x. */
const isKernel = (list) => list.length > 2 && isLetter(stem(list[0])) && isSign(list[1], '(') && isSign(list.at(-1), ')') && list.at(-2).said === 'dot';
/** p ≪ q, γ(s) ≪ γ(t) or the sign alone. |a| ≪ 1 and d(p, q) ≪ R in the same paper are sizes. */
const isOfEvents = (sides) => {
  const kinds = sides.map((list) => (!list.length ? 'none' : list.some((k) => k.type === 'mn' || isSign(k, '|∣‖/+−')) || stem(list[0])?.type !== 'mi' || highOf(list[0]) ? 'size' : list.length === 1 ? 'point' : 'call'));
  return !kinds.includes('size') && (kinds[0] === kinds[1] || kinds.includes('none'));
};
/** P ≪ Q in a paper that never says what it means. R_T ≪ R_a and λ⁻¹ ≪ π stand in such papers too, and are sizes. */
const isOfLaws = (sides) => sides.every((list) => list.length === 1 && !highOf(list[0]) && /^[μνPQ]$/.test(stem(list[0])?.text?.normalize('NFKC') || ''));
/** P_{M | X} ≪ P_{M | T}, whatever stands above them: laws of M. */
const areConditional = (sides) => sides.every((list) => list.length === 1 && /^[PQpqℙℚ]$/.test(stem(list[0])?.text?.normalize('NFKC') || '') && !!lowOf(list[0]) && holds(lowOf(list[0]), (y) => isSign(y, '|∣')));
/** x ≤ y ∧ y ≤ x: the same relation on both sides makes two statements. */
const joinsSame = (kids, i) => { const [one, other] = sidesOfArrow(kids, i).map((part) => (part.find((k) => isSign(k, '<>≤≥⩽⩾≠∈∉⊂⊆≺⪯')) || {}).text); return !!one && one === other; };
/** Whether what stands beside the ∧ at `i` can be a form: no relation and no negation is in it. */
function isMeetOfForms(kids, i) {
  const [one, other] = sidesOfArrow(kids, i).map((part, n) => { const signs = n ? part : [...part].reverse(); const end = signs.findIndex((k) => isSign(k, '=≔+−∧,')); return end < 0 ? signs : signs.slice(0, end); });
  return [one, other].every((part) => part.length > 0 && isLetter(stem(part.find((k) => stem(k)?.type === 'mi'))) && !part.some((k) => isSign(k, '<>≤≥≠∈∉⊂⊆¬∀∃⊢⊨→∨')));
}
/** Whether letters or dots alone stand beside the ∧ at `i`, no part of a relation. */
const isFactorOfWedge = (kids, i) => [1, -1].every((step) => { const y = kids[i + step]; return (isLetter(stem(y)) || /^[⋯…]$/.test(y?.text || '')) && !isSign(kids[i + 2 * step], '=<>≤≥⩽⩾≠∈∉⊂⊆⊢⊨¬'); });
/** What an arrow ⇒ at `i` stands between: up to the next one, a comma, a space, a word like "as" or the bracket around. */
function sidesOfArrow(kids, i) {
  const isEnd = (k) => isSign(k.base || k, '⇒⟹⇔⟺⇐⟸') || isSign(k, ',;') || !!k.number || (k.type === 'mtext' && /^\s*(as|on|in|for|with|where|when|and|or|weakly)\b/.test(k.text));
  const { to, from } = brackets(kids);
  const side = (step) => {
    const part = [];
    for (let n = i + step; kids[n] && part.length < WIDEST; n += step) {
      const mate = step > 0 ? to[n] : from[n];
      if (kids[n].type === 'mspace') { if (part.length) break; continue; }
      if (isEnd(kids[n]) || (!(mate >= 0) && /^[([{⟨)\]}⟩]$/.test(signOf(kids[n]) || ''))) break;
      const last = mate >= 0 ? mate : n;
      const held = step > 0 ? kids.slice(n, last + 1) : kids.slice(last, n + 1);
      if (step > 0) part.push(...held); else part.unshift(...held);
      n = last;
    }
    return part;
  };
  return [side(-1), side(1)];
}
const STATES = '=<>≤≥⩽⩾≠∈∉∋⊂⊆⊃⊇≺≻⪯⪰≼≽≈≡≅≃∼∣∤∀∃¬⊢⊨⊧→⟶↔∧∨⊥∥⫝⫫⋔';
/** Whether that is a statement: a relation, words, (ii), a relation by itself or its own sign between letters, the bar of p | n, or what stands for one, p, A and P(x). */
const isStatement = (part) => (part.length === 3 && ((isSign(part[1], '|') && !part[1].pair) || isSign(part[1], '▷◁⊳⊲▹◃'))) || part.some((k) => isSign(k, STATES) || isSign(k.base, STATES) || k.type === 'mtext' || (k.type === 'mrow' && isStatement(k.kids)) || (k.type === 'mtable') || ((k.base || k).type === 'mo' && (k.base || k).role === 'rel'))
  || (part.length === 1 && ((part[0].base || part[0]).type === 'mo' || /^[\p{Lu}pqrφϕψχ]$/u.test((part[0].text || '').normalize('NFKC'))))
  || (part.length > 3 && /^\p{Lu}$/u.test((part[0].text || '').normalize('NFKC')) && isSign(part[1], '(') && closing(part, 1) === part.length - 1)
  || (isSign(part[0], '(') && isSign(part.at(-1), ')') && part.length < 7 && !part.some((k) => isSign(k, ',')) && /^\((\d+|[ivx]+|[a-zA-Z]\d*)['′]?\)$/.test(wordsIn({ type: 'mrow', kids: part })));
/** P_n ⇒ P: what runs with an index has no statement in it, and neither has its limit. */
const isOfSequence = ([before, after]) => before.length > 0 && after.length > 0
  && ![...before, ...after].some((k) => isSign(k, '=<>≤≥≠∈∉⊂⊆≺≻:∶∀∃¬∧∨→⟶') || isSign(k.base, '=<>≤≥≺≻→⟶') || k.type === 'mtext')
  && before.some((k) => { const visit = (y) => /^[nmkNTjtε]$/.test((y.text || '').normalize('NFKC')) || partsOf(y).some(visit); return visit(k); });

/** x ∘ y = (x₁y₁, …): what the paper has the ring for is a product of entries, and no map behind another. */
function isOfEntries(kids, i) {
  const [x, y, sign] = [kids[i - 1], kids[i + 1], kids[i + 2]].map((k) => stem(k)?.text);
  if (!x || !y || !isSign(kids[i], '∘') || !/^[=≔]$/.test(sign || '') || !isSign(kids[i + 3], '([')) return false;
  const [one, other, end] = kids.slice(i + 4, i + 7);
  return !!lowOf(one) && !!lowOf(other) && stem(one).text === x && stem(other).text === y && wordsIn(lowOf(one)) === wordsIn(lowOf(other)) && isSign(end, ',');
}

/** A small letter, also with an index. */
const isPart = (x) => isLetter(stem(x)) && !highOf(x) && /^\p{Ll}$/u.test(stem(x).text.normalize('NFKC'));

/** The X⁴ of 𝔼[X⁴], in a paper on moments. */
function momentsIn(tree) {
  const found = [];
  for (const { kids } of rowsOf(tree)) kids.forEach((k, i) => {
    if (/^[𝔼E]$/u.test((stem(k)?.text || '').normalize('NFKC')) && isSign(kids[i + 1], '[(') && highOf(kids[i + 2])?.type === 'mn' && !lowOf(kids[i + 2]) && isSign(kids[i + 3], '])')) found.push(kids[i + 2]);
  });
  return found;
}

/** Whether the ∧ at `i` stands among statements, as a sign of logic or, between two of implication, the want of a relation tells. */
function isStated(kids, i) {
  if (kids.some((k) => isSign(k, '∀∃¬'))) return true;
  const isArrow = (k) => isSign(k, '⇒⇔⟹⟺');
  if (!kids.some(isArrow)) return false;
  const from = kids.slice(0, i).findLastIndex(isArrow) + 1;
  const to = kids.findIndex((k, n) => n > i && isArrow(k));
  return !kids.slice(from, to < 0 ? undefined : to).some((k) => isSign(k, '=≤≥⊑⊒⊆⊇≼≽⩽⩾'));
}
/** Whether the ∧ at `i` has things of one kind on both sides, A ∧ B or ⟨X⟩ ∧ ⟨Y⟩, in x ∈ E ∧ x ≠ 0 and (x > 0) ∧ (y > 0) it joins statements. */
function areMet(kids, i, facts) {
  const [a, b] = [kids[i - 1], kids[i + 1]];
  if (isSign(a, '⟩') && isSign(b, '⟨')) return true;
  if (facts.wedges <= 3 * facts.ands) return false;
  const relates = (k) => isSign(k, '=<>≤≥⩽⩾≠≮≯∈∉');
  if (relates(kids[i - 2]) && (a?.type === 'mn' || (relates(kids[i + 2]) && isCapital(a) !== isCapital(b)))) return false;
  return !(isSign(b, '(') && outside(kids.slice(i + 2, closing(kids, i + 1)), relates).length);
}

/** [s_p\ s_q] of a paper with matrices or vectors: a row of entries, which a blank parts, and no product; whether there was one. */
function partEntries(kids) {
  let isParted = false;
  for (let i = 0; i < kids.length - 2; i++) {
    const close = isSign(kids[i], '[') ? kids.findIndex((k, n) => n > i && (k.base || k).text === ']') : -1;
    if (close < 0) continue;
    const entries = [[]];
    kids.slice(i + 1, close).forEach((k, n, all) => { if (k.type !== 'mspace') entries.at(-1).push(k); if (k.blankBehind && n < all.length - 1) entries.push([]); });
    const isEntry = (part) => part.length > 0 && part.every((k, n) => k.type !== 'mspace' && (!isSign(k, ',;:|∣=<>≤≥∈+−-±·⋅×') || (!n && part.length > 1 && isSign(k, '−-'))));
    if (entries.length < 2 || !entries.every(isEntry)) continue;
    kids[i].fence = true;
    (kids[close].base || kids[close]).fence = true;
    kids.splice(i + 1, close - i - 1, { type: 'mtable', rows: [entries.map((part) => (part.length === 1 ? part[0] : { type: 'mrow', kids: part }))] });
    isParted = true;
  }
  return isParted;
}

/** Gives the signs of a formula the words the paper has for them; whether there were any. */
function tell(tree, facts) {
  let isTold = !!facts.scriptNames && nameScripts(tree, facts.scriptNames);
  if (facts.hasMatrices) each([tree], (x) => { if (x.kids && partEntries(x.kids)) isTold = true; });
  const powers = new Set([...powersIn(tree), ...squaresIn(tree, facts), ...(facts.hasMoments ? momentsIn(tree) : [])]);
  each([tree], (x) => {
    if ((isNumbered(x, facts) && !powers.has(x)) || (highOf(x)?.type === 'mn' && !highOf(x).upper && lowOf(x) && facts.families.has(`${stem(x)?.text}_${wordsIn(lowOf(x))}`)) || isPlaced(x, facts)) { Object.assign(highOf(x), { upper: true, isByPaper: !isPlaced(x, facts) }); isTold = true; }
    if (isStepBack(x, facts)) { highOf(x).upper = true; isTold = true; }
    if ((facts.convolves || facts.starred.has(stem(x)?.text)) && isSquareOfStar(x)) { delete highOf(x).mark; highOf(x).upper = true; isTold = true; }
    // P_⊥ is P with a least element
    if (isSign(lowOf(x), '⊥') && facts.hasBottom && isCapital(x)) { lowOf(x).said = 'bottom'; isTold = true; }
    if (isSign(highOf(x), '⊥') && facts.hasBottom) { Object.assign(highOf(x), { said: 'bottom', upper: true }); delete highOf(x).mark; isTold = true; }
    // λ° beside λ° ∈ H, and a letter nobody calls an angle or a temperature
    if (facts.items?.has(x) && !highOf(x).isInterior) { Object.assign(highOf(x), { text: '∘', isInterior: true }); isTold = true; }
    if (highOf(x)?.text === '∘' && !highOf(x).isInterior && (facts.interiors.has(stem(x)?.text) || (isLetter(stem(x)) && !facts.angles.has(stem(x).text)))) { highOf(x).isInterior = true; isTold = true; }
    // where one πⁿ is the n-th of its kind, all are, unless the paper has squares of that letter too; those of π are of the number
    if (isOneOfRow(x, facts) || isStep(x, facts)) { highOf(x).upper = true; isTold = true; }
    if (isComponent(x, facts) || isSummed(x, facts)) { highOf(x).upper = true; isTold = true; }
    if (facts.hasTMatrix && highOf(x)?.mark === 'transpose' && highOf(x).upright) { delete highOf(x).mark; highOf(x).upper = true; isTold = true; }
    if (facts.hasSignBelow && isSignedLetter(lowOf(x))) { lowOf(x).isLong = true; isTold = true; }
    // v ∼_1 v′: one of several relations
    // D ∼_ℚ L
    if (facts.isOnDivisors && x.type === 'msub' && x.base.text === '∼' && /^[ℚℝℤ]$/.test(x.script.text || '')) { x.said = `is ${speech(x.script)}-linearly equivalent to`; isTold = true; return; }
    if (x.type === 'msub' && x.base.text === '∼' && /^[ℚℝℤ]$/.test(x.script.text || '')) { x.base.said = 'tilde sign'; isTold = true; return; }
    if (x.type === 'msub' && x.base.text === '∼' && (x.script.type === 'mn' || isLetter(x.script))) { x.base.said = 'is similar to'; isTold = true; }
    if (x.base?.text !== '∼' || !isIid(x)) return;
    x.base.said = 'is distributed as';
    isTold = true;
  });
  // a^i b^i of one sum: the i of both is a place
  const placed = new Set();
  each([tree], (x) => { if (isLetter(highOf(x)) && /^[ij]$/.test(highOf(x).text) && highOf(x).upper && isLetter(stem(x))) placed.add(highOf(x).text); });
  if (placed.size) each([tree], (x) => { if (isLetter(highOf(x)) && placed.has(highOf(x).text) && !highOf(x).upper && isLetter(x.base) && x.base.text !== 'e') { highOf(x).upper = true; isTold = true; } });
  for (const { kids, of } of rowsOf(tree)) {
    const ends = endsOfPairs(kids);
    kids.forEach((k, i) => {
      if (isSumPlaced(kids, i, facts)) { highOf(k).upper = true; isTold = true; }
      // τ²(n, T) beside τ¹(n, T) is the second of two; the τ² of 𝔼[τ²] stays a square, and so does that of τ²(1 − n)
      if (highOf(k)?.type === 'mn' && !highOf(k).upper && isLetter(k.base) && facts.counted.has(k.base.text) && isSign(kids[i + 1], '(') && outside(kids.slice(i + 2, closing(kids, i + 1)), (y) => isSign(y, ',')).length) { highOf(k).upper = true; isTold = true; }
      if (k.type === 'mo' && /^[|∣]$/.test(k.text) && k.pair && !k.said) {
        const to = ends.get(k.pair);
        const held = to - i > WIDEST ? [] : kids.slice(i + 1, to);
        // |A|² of a capital alone would be a determinant
        if (to > i && (isNoNumber(held, facts) || (held.length === 1 && kids[to].type !== 'mo' && isLetter(held[0]) && /^\p{Lu}$/u.test(held[0].text.normalize('NFKC'))))) { k.plainly = true; isTold = true; }
      }
      // F^1_{μν} F^2_{αβ} A^3_λ: the first, the second and the third
      if (highOf(k)?.text === '1' && [1, 2].every((n) => kids[i + n]?.type === 'msubsup' && highOf(kids[i + n])?.text === String(n + 1))) for (const y of kids.slice(i, i + 3)) if (!highOf(y).upper) { highOf(y).upper = true; isTold = true; }
      // λ ∼ 2 Beta(a, b) − 1
      if (k.type === 'mo' && k.text === '∼' && k.said === 'is about' && isLetter(stem(kids[i - 1]))) { const [n, law, open] = kids.slice(i + 1).filter((y) => y.type !== 'mspace'); if (n?.type === 'mn' && ['mi', 'mtext'].includes(law?.type) && LAWS.test(law.text.trim()) && isSign(open, '(')) { k.said = 'is distributed as'; isTold = true; } }
      if (k.type === 'mo' && k.text === '∼' && (/or similar/.test(k.said || '') || (k.said === 'is similar to' && of && isLetter(stem(kids[i + 1])) && isDrawn(of.base, kids[i + 1])) || (facts.isRandom && isNamedLaw(kids, i + 1))) && isBeforeLaw(kids, i, of, facts)) { k.said = 'is distributed as'; isTold = true; }
      // G/N and W/Z are no fractions, E/E₀ is one, and a field L stands over K, but K/N ≅ H is a group
      else if (k.isOfCapitals && !k.said && !(facts.isOnFields && ![kids[i - 2], kids[i + 2]].some((y) => isSign(y, '≅≃')) && [kids[i - 1], kids[i + 1]].every((y) => /^[A-Z\u{1d434}-\u{1d44d}]$/u.test(stem(y)?.text || ''))) && ![kids[i - 1], kids[i + 1]].every((y) => facts.numbers.has(stem(y).text) && !facts.sets.has(stem(y).text))) { k.said = 'slash'; isTold = true; }
      // e(P | Q) where nothing is random: what the bar means only the paper says
      else if (isSign(k, '|∣') && k.said === 'given' && k.isUsual && !facts.foresees && !facts.speaksOfAnyChance && !kids.slice(i).some((y) => y.text === 'do')) { k.said = 'vertical bar'; isTold = true; }
      else if (isSign(k, '|∣') && k.said === 'given' && k.isGuess && !facts.foresees && (!facts.speaksOfChance || (facts.countsChanges && kids.some((y) => stem(y)?.text === 'var')))) { k.said = 'vertical bar'; isTold = true; }
      // nothing is random in this paper
      else if (k.type === 'mo' && k.text === '∼' && (/or similar|^is similar to$/.test(k.said || '') || (k.said === 'is about' && facts.isOnDivisors && kids.slice(0, i).some((y) => isLetter(stem(y))))) && !facts.isAboutChance) { k.said = facts.isOnDivisors ? 'is linearly equivalent to' : facts.isOwnEquivalence ? 'is equivalent to' : facts.isOfTwoBounds ? 'tilde sign' : 'is similar to'; isTold = true; }
      // 7 ≡ 1 leaves the same remainder; u ≡ 0 is identical to it
      if (isSign(k, '≡≢') && (hasModulus(kids.slice(i, i + WIDEST)) || (facts.isOfNumbers && hasBareModulus(kids.slice(i, i + WIDEST))) || facts.isModular || k.isCongruence)) { k.said = k.text === '≢' ? 'is not congruent to' : 'is congruent to'; isTold = true; }
      else if (isSign(k, '≡') && !facts.isModular && kids.length === 3 && facts.countsAnew && isPart(kids[0]) && (isPart(kids[2]) || (kids[2].type === 'mn' && kids[2].text !== '0'))) { k.said = 'is equivalent to'; isTold = true; }
      // a ≅ b (mod n): with a ≡ in the formula the mod may be that one's
      if (k?.type === 'mo' && /^(?:[≅≃]\u0338?|≇)$/.test(k.text) && (hasModulus(kids.slice(i, i + WIDEST), true) || (!holds(tree, (y) => isSign(y, '≡≢')) && hasModulus([tree], true)))) { k.said = /[≇\u0338]/.test(k.text) ? 'is not congruent to' : 'is congruent to'; isTold = true; return; }
      // p ≃ 0.96 is near it, and so is p ≅ 0.96: no limit is taken
      // ΠΩ ≅ 1: a whole number by itself may be an object
      const isObject = k.text === '≅' && ((side) => side.length === 1 && side[0].type === 'mn' && /^\d+$/.test(side[0].text))(sidesOf(kids, i)[1].filter((y) => y.type !== 'mspace'));
      if (k.type === 'mo' && ((k.text === '≃' && !k.said) || (k.text === '≅' && !isObject)) && isOneNumber(sidesOf(kids, i)[1]) && !(facts.isOnComplexes && k.text === '≃' && /^\d$/.test(sidesOf(kids, i)[1].map(wordsIn).join('').replace(/[.,;]$/, '')))) { k.said = 'is approximately equal to'; isTold = true; }
      if (k.type === 'mo' && k.text === '≃' && !k.said) {
        const own = sidesOfEquivalence(kids, i) || (facts.equivalences.size === 1 && !(facts.equivalences.has('numbers') && isCapital(kids[i - 1]) && isCapital(kids[i + 1])) ? [...facts.equivalences][0] : facts.isOnCategories || (facts.isOnComplexes && facts.spaces) ? 'spaces' : 'none');
        // K[1] and ∏ 𝒬(n)[1 − n] are complexes, and 0 is one
        if (own === 'numbers' && facts.isOnComplexes) { k.said = facts.spaces ? (facts.isOnCategories ? 'is equivalent to' : EQUIVALENCES.spaces) : 'similar-or-equal sign'; isTold = true; } else if (own === 'numbers' && facts.spaces > facts.sizes) { k.said = 'similar-or-equal sign'; isTold = true; }
        if (own !== 'numbers') { k.said = own === 'spaces' && facts.isOnCategories ? 'is equivalent to' : EQUIVALENCES[own]; isTold = true; }
      }
      if (isSign(k, '≺') && !k.said && facts.hasSubmodels && isCapital(kids[i - 1]) && isCapital(kids[i + 1])) { k.said = 'is an elementary submodel of'; isTold = true; }
      if (isSign(k, '∘') && !k.said && facts.hasProductOfEntries) { k.said = 'circle sign'; isTold = true; }
      // x ∘ e^{−jr} joins the entries of two vectors, and w^{(1)} ∘ ⋯ ∘ w^{(r)} may be one word
      if (isSign(k, '∘') && !k.said && !facts.concatenates && ([kids[i - 1], kids[i + 1]].some((y) => y?.type === 'msup' && y.base.text === 'e' && y.script.type !== 'mo' && holds(y.script, (z) => isSign(z, '+−-'))) || (facts.hasWords && [kids[i - 1], kids[i + 1]].some((y) => /^[⋯…]$/.test(y?.text || ''))))) { k.said = 'circle sign'; isTold = true; }
      if (isSign(k, '∘') && !k.said && facts.concatenates && kids[i - 1] && kids[i + 1]) { k.said = 'concatenated with'; isTold = true; }
      // ε ≪ 1 is small there as well
      if (k.type === 'mo' && /^≪\u0338?$/.test(k.text.normalize('NFD')) && !k.said && facts.isWayBelow && ![kids[i - 1], kids[i + 1]].some((y) => stem(y)?.type === 'mn')) { k.said = k.text === '≪' ? 'is way below' : 'is not way below'; isTold = true; }
      if (k.type === 'mo' && k.text === '≪' && !k.said && facts.hasMeasures && (isOfMeasures(sidesOf(kids, i), facts.measures) || sidesOf(kids, i).every(isKernel))) { k.said = 'is absolutely continuous with respect to'; isTold = true; }
      // P ≪ Q between two laws is no size, and what it is the paper leaves to its readers
      // B ≪ D there, of which nobody knows whether they are numbers
      if (isSign(k, '≪') && !k.said && facts.hasMeasures && isOfMeasures(sidesOf(kids, i))) { k.said = 'much-less-than sign'; isTold = true; }
      if (isSign(k, '≪≫') && !k.said && areConditional(sidesOf(kids, i).map((part) => part.filter((y) => !isSign(y, '.,;'))))) { k.said = k.text === '≪' ? 'much-less-than sign' : 'much-greater-than sign'; isTold = true; }
      if (k.type === 'mo' && /^[≪≫]$/.test(k.text) && !k.said && facts.hasLaws && (isOfLaws(sidesOf(kids, i)) || (isOfMeasures(sidesOf(kids, i)) && sidesOf(kids, i).some((part) => part.some((y) => facts.measures.has(stem(y)?.text)))))) { k.said = k.text === '≪' ? 'much-less-than sign' : 'much-greater-than sign'; isTold = true; }
      // ν ≪ dx: a measure is not small beside a differential, as the step of a grid is
      if (isSign(k, '≪≫') && !k.said && facts.speaksOfMeasures && sidesOf(kids, i).some((list) => list.length > 1 && stem(list[0])?.text?.normalize('NFKC') === 'd' && isLetter(stem(list[1])))) { k.said = k.text === '≪' ? 'much-less-than sign' : 'much-greater-than sign'; isTold = true; }
      const arrow = [k, k.type === 'msub' ? k.base : null].find((y) => isSign(y, '⇒⟹') && !y.said);
      if (arrow) {
        const sides = sidesOfArrow(kids, i);
        // a path v ⇒ w or a sequence E ⇒ H of groups implies nothing
        if (arrow === k && facts.hasWeakLimits && isOfSequence(sides)) { k.said = 'converges weakly to'; isTold = true; }
        else if (sides.every((part) => part.length) && (!sides.every(isStatement) || (facts.hasCells && !kids.some((y) => isSign(y, '=<>≤≥∈⊂⊆≠≅≃∼∀∃¬⇔⟺'))))) { arrow.said = 'double arrow'; isTold = true; }
      }
      // S ⊇ A ∧ B = T in a paper on lattices, where hardly any other ∧ joins statements
      // a paper that names conjunctions and negations joins statements by them
      // K(−) stands for a functor in this paper: so does (−)^c, and ⟦−⟧
      if (facts.hasDashes && k.type === 'mo' && k.text === '−' && k.said !== 'dash' && isSign(kids[i - 1], '([⟦') && /^[)\]⟧]$/.test((kids[i + 1]?.base || kids[i + 1])?.text || '')) { k.said = 'dash'; isTold = true; }
      // G ≤ SL(2, ℂ); but K ≤ O(log n) is a bound, and O and U name a group only when they stand upright
      if (isSign(k, '≤⩽') && !k.said && isCapital(kids[i - 1]) && /^m(i|text)$/.test(stem(kids[i + 1])?.type) && GROUPS.test(stem(kids[i + 1]).text) && (stem(kids[i + 1]).text.length > 1 || stem(kids[i + 1]).upright) && isSign(kids[i + 2], '(')) { k.said = 'is a subgroup of'; isTold = true; }
      // ω ∧ η, dx ∧ dy in a paper on forms
      if (isSign(k, '∧') && facts.isOnForms && !/wedge/.test(k.said || '') && isMeetOfForms(kids, i)) { k.said = 'wedge'; isTold = true; }
      // x_1 ∧ ⋯ ∧ x_k and ∧ by itself where the paper speaks of the wedge product
      if (isSign(k, '∧') && (facts.hasWedgeProducts || facts.hasNoLogic) && !/wedge/.test(k.said || '') && ((kids.length === 1 && facts.hasWedgeProducts) || isFactorOfWedge(kids, i))) { k.said = 'wedge'; isTold = true; }
      // x ∧ x = x is reckoned, and no statement
      const isTerm = (y) => isLetter(stem(y));
      // of a very wide row what is around it
      const isWide = kids.length > 2 * WIDEST && isSign(stem(k), '∧∨⋀⋁');
      const [row, at] = isWide ? [kids.slice(Math.max(0, i - WIDEST), i + WIDEST), Math.min(i, WIDEST)] : [kids, i];
      const isReckoned = isSign(k, '∧∨') && isTerm(kids[i - 1]) && isTerm(kids[i + 1]) && outside(row, (y) => isSign(y, '=')).length === 1 && !row.some((y) => isSign(y, '<>≤≥∈≠⊢⊨⇒⇔∀∃¬'));
      if (isSign(k, '∧∨') && facts.isOfLogic && !isReckoned && /^(wedge|vee)$/.test(k.said || '')) { delete k.said; delete k.called; isTold = true; }
      if (isSign(k, '∧∨') && !k.said && !facts.isOfLogic && facts.wedges > facts.ands && ((areMet(row, at, facts) && !joinsSame(row, at) && !isStated(row, at)) || ([kids[i - 1], kids[i + 1]].some((y) => y?.type === 'mn') && (!kids[i - 2] || isSign(kids[i - 2], '([{,'))))) { k.said = k.text === '∧' ? 'wedge' : 'vee'; isTold = true; }
      const big = /^[⋀⋁]$/.test(stem(k)?.text || '') && !stem(k).said && !facts.isOfLogic && ((facts.wedges > facts.ands && !isSign(kids[i + 1], '(') && !isStated(row, at)) || (k.type === 'mo' && !i && isSign(kids[i + 1], '('))) ? stem(k) : null;
      if (big) { big.said = big.called = big.text === '⋀' ? 'big wedge' : 'big vee'; isTold = true; }
      const event = facts.isOnEvents && isSign(k.type === 'msub' ? k.base : k, '≪≫') && (k.type === 'msub' || isOfEvents(sidesOf(kids, i))) ? (k.type === 'msub' ? k.base : k) : null;
      if (event && !event.said) { event.said = event.text === '≪' ? 'much-less-than sign' : 'much-greater-than sign'; isTold = true; }
      // 0 < h ≪ 1 and h ≪ ε are of what is small, in a paper that has f ≪ g up to a constant as well
      const isSize = (part, isIt) => part.length === 1 && isIt(part[0]);
      const sizes = facts.isVinogradov && isSign(k, '≪≫') ? sidesOf(kids, i).map((part) => part.filter((y) => y.type !== 'mspace')) : null;
      const isOfSizes = !!sizes && ((sizes.some((part) => isSize(part, (y) => y.type === 'mn')) && sizes.every((part) => isSize(part, isLetterOrNumber))) || sizes.every((part) => isSize(part, (y) => /^[hεϵδηκ]$/.test(stem(y).text?.normalize('NFKC') || ''))));
      const bound = facts.isVinogradov && !isOfSizes && /^[≪≫]$/.test((k.base || k).text || '') && (k.type === 'mo' || k.type === 'msub') ? k : null;
      if (bound && !bound.said) { bound.said = `${/≪/.test((k.base || k).text) ? 'is at most' : 'is at least'} a constant ${k.type === 'msub' ? `depending on ${speech(k.script)} ` : ''}times`; isTold = true; }
      // the quotients X/∼, X/≈ and X/∼_R
      const quotient = k.type === 'msub' ? k.base : k;
      if (isSign(quotient, '∼≈≡≃≅') && isSign(kids[i - 1], '/') && (!kids[i + 1] || /^[,;:.=)\]}|∣→∈⊂⊆≅≃]$/.test(signOf(kids[i + 1]) || ''))) { quotient.said = 'equivalence'; kids[i - 1].said = 'modulo'; isTold = true; let depth = 0; for (const y of kids) { if (isSign(y, '([{')) depth++; else if (/^[)\]}]$/.test(signOf(y) || '')) depth--; else if (!depth && isSign(y, '/') && y.isOfCapitals) y.said = 'modulo'; } }
    });
  }
  // θ | Y ∼ N(0, 1)
  for (const { kids } of rowsOf(tree)) {
    const law = outside(kids, (k) => (k.base || k).text === '∼' && (k.base || k).said === 'is distributed as').at(-1);
    if (law) for (const n of outside(kids, (k) => isSign(k, '|∣') && !k.pair && !k.fence && k.said !== 'given')) if (n && n < law) { kids[n].said = 'given'; isTold = true; }
  }
  return isTold;
}

/** Has the > of an arrow typed of dashes and a formula, zeta ---$>$ 0 as databases write titles, told as an arrow. */
function tellArrow(x, siblings) {
  const sign = x.tree.type === 'mrow' && x.tree.kids.length === 1 ? x.tree.kids[0] : x.tree;
  if (!isSign(sign, '>')) return;
  const before = siblings[siblings.indexOf(x) - 1];
  if (!before?.pieces || firstText(x)?.space || !/(?:[–—]|(?:^|\s)-)$/.test(textOf(before))) return;
  sign.said = 'to';
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, x.display);
}

/** A noun behind $y-$ is of y, "$y-$ direction"; "from $E-$ the heat is taken" is no such. */
const ONE_WORD_WITH = /^\s*(?!(?:that|this|these|those|with|from|when|where|which|while|have|been|were|will|then|than|they|there|their|into|over|under|because|since|until|after|before|does|must|should|would|could|also|only)\b)\p{Ll}{4}/u;

/** The $x-$, $y-$ and $z-$ directions: a noun stands behind the last of them. */
const ONE_OF_ROW = /^\s*(?:[,)]|and\b|or\b)/;
const DIRECTION = /^(?:[\s,()]|and\b|or\b|\p{L}\s*[-−‐])*(?:directions?|ax[ei]s|planes?|components?|coordinates?)\b/u;
const isBeforeDirection = (x, siblings) => { const at = siblings.indexOf(x) + 1; return ONE_OF_ROW.test(textOf(siblings[at])) && DIRECTION.test(siblings.slice(at, at + 5).map(textOf).join(' ')); };

/** The hyphen of $k-$th, $1-$Lipschitz and $q-$difference, typed in the formula: nothing is taken from k. */
function tellHyphen(x, siblings) {
  const { kids } = x.tree;
  const next = siblings[siblings.indexOf(x) + 1];
  if (!next || next.role === 'Formula' || x.display || x.tree.type !== 'mrow' || kids.length < 2 || !isSign(kids.at(-1), '−') || kids.at(-1).said || (signOf(kids.at(-2)) && !/^[)\]}|∣′!]$/.test(signOf(kids.at(-2))))) return;
  if (!COUNTED.test(textOf(next).trimStart()) && !ONE_WORD_WITH.test(textOf(next)) && !/^\s*\p{Ll}{2,4}[-‐]\p{Ll}{3}/u.test(textOf(next)) && !isBeforeDirection(x, siblings) && (firstText(next)?.space || !/^\p{L}{2}/u.test(textOf(next)))) return;
  x.tree = { ...x.tree, kids: [...kids.slice(0, -1), { type: 'mtext', text: '-' }] };
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, false);
}

/** \texttt{abcd}$-$\texttt{efg}: two names of data in a face the text around them has not; one is taken from the other, and no word goes on. */
function areOfOneFace(siblings, at) {
  const [last, next] = [siblings[at - 1] && textPieces(siblings[at - 1]).at(-1), siblings[at + 1] && textPieces(siblings[at + 1])[0]];
  if (!last || !next || last.font !== next.font) return false;
  const others = siblings.flatMap((x, i) => (x.role === 'Formula' ? [] : textPieces(x))).filter((p) => /\p{L}/u.test(p.text));
  return others.filter((p) => p.font === last.font).length < 0.5 * others.length;
}

/** The number of a plain one, else NaN. */
const numberOf = (k) => (k?.type === 'mn' && /^\d+(\.\d+)?$/.test(k.text) ? Number(k.text) : NaN);
const BEGINS_WITH_UNIT = /^\s*(?:%|[kMGTcmµμnp]?(?:K|eV|m|s|g|Hz|Pa|pc|W|J|T|V|A|G|l|L)|AU|h|min|yr|hours?|days?|years?|minutes?|seconds?|degrees?)(?![\p{L}\d])/u;
/** Whether two numbers with a minus between them stand at `i`, the smaller one first. */
const isSpanAt = (kids, i) => isSign(kids[i + 1], '−-') && numberOf(kids[i]) < numberOf(kids[i + 2]);
/**
 * The minus of s = 0-1, t = (1-100)τ and T = 1-2 told as "to", in a paper that
 * has such a range where nothing else is possible, s = 0.3-1.2: nobody leaves a
 * smaller number less a larger one as a result. The letter has another range,
 * or a unit follows. So too of 1%$-$5%.
 */
function tellRanges(doc, formulas) {
  const rowOf = (x) => (x.tree.type === 'mrow' ? x.tree.kids : [x.tree]).filter((k) => k.type !== 'mspace');
  // the letters that have a range somewhere, and '' for one that stands by itself
  const ranged = new Set(formulas.flatMap((x) => { const kids = rowOf(x); return kids.some((k, i) => k.said === 'to' && isSpanAt(kids, i - 1)) ? [isSign(kids[1], '=') ? wordsIn(kids[0]) : ''] : []; }));
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || x.display || !/[−-]/.test(x.mathml || '')) return;
    const kids = rowOf(x);
    const [before, after] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    let sign = null;
    if (kids.length === 1 && isSign(kids[0], '−-')) {
      const [, from] = /(\d+(?:\.\d+)?)\s*%\s*$/.exec(before) || [];
      const [, to] = /^\s*(\d+(?:\.\d+)?)\s*%/.exec(after) || [];
      if (Number(from) < Number(to)) [sign] = kids;
    }
    // \sqrt{s_{NN}} = 3-200 GeV
    if ((isLetter(stem(kids[0])) || (kids[0].type === 'msqrt' && isLetter(stem(kids[0].base || kids[0].kids?.[0])))) && isSign(kids[1], '=')) {
      if (kids.length === 5 && isSpanAt(kids, 2) && (ranged.has(wordsIn(kids[0])) || BEGINS_WITH_UNIT.test(after))) sign = kids[3];
      const held = kids[2]?.fenced ? kids[2].kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' ? k.kids : [k])) : isSign(kids[2], '(') && isSign(kids[6], ')') ? kids.slice(3, 6) : [];
      const last = kids.slice(kids[2]?.fenced ? 3 : 7);
      if (held.length === 3 && isSpanAt(held, 0) && last.length === 1 && isLetter(stem(last[0]))) [, sign] = held;
    }
    if (sign && !sign.said) sayAnew(x, () => { sign.said = 'to'; });
  });
}

/** The B/ψ of B/ψ mesons is one particle with two names and no quotient, wherever it stands in the paper. */
function tellParticles(doc, formulas) {
  const rowOf = (x) => (x.tree?.type === 'mrow' ? x.tree.kids.filter((k) => k.type !== 'mspace') : []);
  const nameIn = (kids, i) => (isLetter(kids[i - 1]) && isSign(kids[i], '/') && isLetter(stem(kids[i + 1])) ? `${kids[i - 1].text}/${stem(kids[i + 1]).text}` : '');
  const particles = new Set();
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || rowOf(x).length !== 3) return;
    const after = siblings[siblings.indexOf(x) + 1];
    if (after && after.role !== 'Formula' && /^[\s-‐–]*(?:mesons?|particles?|bosons?|hyperons?|baryons?|resonances?|quarkoni(?:a|um))\b/i.test(textOf(after))) particles.add(nameIn(rowOf(x), 1));
  });
  particles.delete('');
  if (particles.size) tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => !k.said && particles.has(nameIn(kids, i)))), { said: 'slash' });
}

/** The 10 of a_{10} is 1 and 0 in a paper that has a_{ij} and no a_i: the places of two indices. */
function tellDoubleIndices(formulas) {
  const [pairs, singles, numbers, digits] = [new Set(), new Set(), new Map(), new Set()];
  const isPlace = (y) => isLetter(y) && /^[i-nr-t]$/.test(y.text.normalize('NFKC'));
  for (const x of formulas) each([x.tree], (y) => {
    const [name, low] = [stem(y)?.text, lowOf(y)];
    // \epsilon^{01} told by its digits: then \epsilon_{01} too
    if (isLetter(stem(y)) && highOf(y)?.upper === 'digits') { pairs.add(name); digits.add(name); }
    if (!low || !isLetter(stem(y))) return;
    const held = low.type === 'mrow' ? low.kids.filter((k) => k.type !== 'mspace') : [];
    if ((held.length === 2 && held.every(isPlace)) || (held.length === 3 && isSign(held[1], ',') && isLetter(held[0]) && isLetter(held[2]) && held[0].text !== held[2].text)) pairs.add(name);
    else if (isLetter(low) || (low.type === 'mn' && low.text.length === 1)) singles.add(name);
    else if (low.type === 'mn' && /^\d\d$/.test(low.text)) numbers.set(name, (numbers.get(name) || new Set()).add(low.text));
  });
  const isDouble = (y) => { const low = lowOf(y); return low?.type === 'mn' && /^\d\d$/.test(low.text) && !low.said && isLetter(stem(y)) && pairs.has(stem(y).text) && !singles.has(stem(y).text) && (numbers.get(stem(y).text).size > 1 || digits.has(stem(y).text) || /^(\d)\1$/.test(low.text)); };
  for (const x of formulas) if (holds(x.tree, isDouble)) sayAnew(x, () => each([x.tree], (y) => { if (isDouble(y)) y[y.low ? 'low' : 'script'] = { type: 'mrow', kids: [...lowOf(y).text].map((text) => ({ type: 'mn', text })) }; }));
}

/** Words that no reckoning has on one of its sides, and a sentence has around a dash. */
const OF_SENTENCES = '(?:and|but|or|the|an?|that|which|where|when|with|without|for|in|of|on|to|as|at|by|from|is|are|was|were|be|it|its|we|this|these|those|though|even|not|such|namely|so|if|also|because|while|then|than|both|has|have|can|may)';
const BEFORE_DASH = new RegExp(`(?:^|[\\s(])${OF_SENTENCES}\\s*$`, 'i');
const BEHIND_DASH = new RegExp(`^\\s*${OF_SENTENCES}(?![\\p{L}-])`, 'iu');
/** The $-$ typed for a dash, "one kiln $-$ and that is the old one $-$ is cold", in a paper that has it so again and again; max $-$ min is reckoned. */
function tellTypedDashes(doc) {
  const all = [];
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || x.display) return;
    const sign = x.tree.type === 'mrow' && x.tree.kids.length === 1 ? x.tree.kids[0] : x.tree;
    if (!isSign(sign, '−-') || sign.said) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]];
    if (!before || !after || !firstText(x)?.space || !firstText(after)?.space) return;
    const isOfSentence = (before.role !== 'Formula' && BEFORE_DASH.test(textOf(before))) || (after.role !== 'Formula' && BEHIND_DASH.test(textOf(after)));
    const areShortNames = /(?:^|[\s(])\p{Lu}[\p{Lu}\d]{2,}\s*$/u.test(before.role !== 'Formula' ? textOf(before) : '') && /^\s*[\p{L}]?\p{Lu}{3,}/u.test(after.role !== 'Formula' ? textOf(after) : '');
    all.push({ x, sign, isOfSentence, areShortNames });
  });
  const clear = all.filter((d) => d.isOfSentence).length;
  // WALLS − BRICKS: nobody takes one short name of the text from another by a formula that is the sign alone
  for (const d of all) if (d.areShortNames) sayAnew(d.x, () => { d.sign.said = 'dash'; });
  if (clear > 2 && 2 * clear > all.length) for (const { x, sign } of all) sayAnew(x, () => { sign.said = 'dash'; });
}

/** 248′ and 0.15″ of a paper about the sky are angles. A stroke behind a number is nothing else there. */
function tellAngles(formulas, text) {
  if (!/\b(?:galax(?:y|ies)|telescopes?|arc ?sec(?:onds?)?|arc ?min(?:utes?)?|redshifts?|sky)\b/i.test(text)) return;
  const ANGLES = { '′': 'arcminutes', '″': 'arcseconds', '′′': 'arcseconds' };
  const strokesOf = (y) => (y.script?.type === 'mrow' ? y.script.kids : [y.script]).map((k) => (k?.type === 'mo' ? k.text : '?')).join('');
  const isAngle = (y) => y.type === 'msup' && y.base?.type === 'mn' && !y.script?.mark && ANGLES[strokesOf(y)];
  for (const x of formulas) if (/[′″]/.test(x.mathml || '') && holds(x.tree, isAngle)) sayAnew(x, () => each([x.tree], (y) => { if (isAngle(y)) y.script = { type: 'mo', text: strokesOf(y).length > 1 ? '″' : strokesOf(y), mark: ANGLES[strokesOf(y)] }; }));
  // 0.25" typed with the sign of a quotation
  const typed = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '”"') && k.said === 'double prime' && kids[i - 1]?.type === 'mn'));
  for (const x of formulas) if (/[”"]</.test(x.mathml || '') && typed(x.tree).length) sayAnew(x, () => { for (const k of typed(x.tree)) k.said = k.called = 'arcseconds'; return true; });
}

/** max_t ≔ max(t, 1): where the paper gives it a value, max_t is that quantity in all formulas, also before a bracket. */
function tellQuantities(formulas) {
  const isMaximum = (y) => /^msub(sup)?$/.test(y.type) && y.base?.type === 'mi' && /^(max|min|sup|inf)$/.test(y.base.text);
  const nameOf = (y) => `${y.base.text} ${speech(y.low || y.script)}`;
  const given = new Set();
  for (const x of formulas) for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => { if (isMaximum(k) && k.base.isQuantity && isSign(kids[i + 1], '≡≔')) given.add(nameOf(k)); });
  if (!given.size) return;
  const isOne = (y) => isMaximum(y) && !y.base.isQuantity && given.has(nameOf(y));
  for (const x of formulas) if (holds(x.tree, isOne)) sayAnew(x, () => each([x.tree], (y) => { if (isOne(y)) y.base.isQuantity = true; }));
}

/** Whether anything in a tree is so. */
const holds = (x, is) => !!x && (is(x) || partsOf(x).some((y) => holds(y, is)));
/** 1 ↦ 2, 2 ↦ 31^k over the letters 1, 2 and 3: the word is the letter 3 and k times the letter 1, no thirty-one. */
function tellWords(formulas) {
  const isLetterOf = (k) => k?.type === 'mn' && /^\d$/.test(k.text);
  const letters = new Set();
  const inside = (x) => (x?.type === 'mrow' ? x.kids.flatMap(inside) : x && x.type !== 'mspace' ? [x] : []);
  const lines = (x) => [inside(x), ...(x.rows || []).map((r) => r.flatMap(inside)), ...partsOf(x).flatMap((y) => (y.rows || (y.type === 'mrow' && holds(y, (z) => !!z.rows)) ? lines(y) : []))];
  for (const x of formulas) if (/↦/.test(x.mathml || '')) for (const line of lines(x.tree)) line.forEach((k, i) => { if (isSign(k, '↦') && isLetterOf(line[i - 1])) letters.add(line[i - 1].text); });
  if (letters.size < 2) return;
  const isWord = (x) => /^msup$/.test(x?.type) && x.base?.type === 'mn' && /^\d{2,}$/.test(x.base.text) && [...x.base.text].every((d) => letters.has(d)) && !x.script.mark;
  for (const x of formulas) {
    if (!holds(x.tree, isWord)) continue;
    sayAnew(x, () => each([x.tree], (y) => {
      if (!isWord(y)) return;
      const [front, last] = [y.base.text.slice(0, -1), y.base.text.slice(-1)];
      const power = { ...y, base: { ...y.base, text: last } };
      for (const key of Object.keys(y)) delete y[key];
      Object.assign(y, { type: 'mrow', kids: [...[...front].map((text) => ({ type: 'mn', text })), power] });
    }));
  }
}

/** What is named by the two things it goes between or sets against each other: a $\theta - 2\theta$ scan, the $I-V$ curve. */
const OF_CAPITALS = /^\s*(?:curves?|characteristics?|traces?|loops?|hysteresis|measurements?|scans?|plots?|diagrams?|relations?|relationships?|planes?|directions?|lines?|cuts?|paths?)\b/;
/** What is between two: an $A-A$ bimodule, the $Z(X)-Z(Y)$ domain wall. */
const OF_PAIRS = /^\s*(?:distributions?|relations?|relationships?|correlations?|planes?|diagrams?|spaces?|plots?|curves?)\b/;
const OF_NORMS = /^\s*(?:-\s*)?(?:errors?|norms?|changes?|distances?|projections?|convergence|loss(?:es)?|inner\s+products?|functions?|spaces?|bounds?|estimates?)\b/;
const OF_TWO = /^\s*(?:bi-?(?:co)?modules?|correspondences?|domain\s+walls?|interfaces?|dualit(?:y|ies)|junctions?)\b/;
const OF_ONE = /^\s*(?:algebras?|coalgebras?|(?:bi)?modules?|rings?|spaces?|categor(?:y|ies)|functors?|(?:in|equi)variant|linear|graded|torsion|adic|perfect|regular|connected|manifolds?|bundles?|graphs?)\b/;
/** One thing named by two: the p-q model, α-β mixing, the P/Q-S/T relation, a 4-1 flip. Of counts, the n - k pairs, many are spoken of. */
const OF_NAMED = /^\s*(?:models?|schemes?|mixing|(?:anti[-‐ ]?)?correlation|hybridi[sz]ation|interaction|coupling|competition|duality|degeneracy|trade-?off|relation|relationship|diagram|plane|plot|curve|interface|boundary|junction|coexistence|conversion)\b/;
const OF_MOVES = /^\s*(?:flips?|moves?|transitions?|switch(?:es)?)\b/;
const OF_KIND = /^\s*(?:(?:co)?algebras?|(?:bi)?modules?|categor(?:y|ies)|functors?|bundles?)\b/;
const OF_AXES = /^\s*(?:planes?|scans?|axes|cuts?|coordinates?|positions?)\b/;
/** What a formula with a dash at its end is the first half of: the $z-$ spin. */
const OF_HALVES = /^\s*(?:spins?|axis|components?|directions?|polari[sz]ations?|measurements?|coordinates?|values?|scores?|tests?|statistics?|planes?|rays?)\b/;
/**
 * The dash of a formula that is a name of two parts, or stands by itself in a
 * word or between two numbers: $\theta - 2\theta$ scan, S$-$doped, 10\%$\sim$40\%.
 * Nothing is taken away there, and no number is about another.
 */
function tellDashes(doc) {
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || x.display || !/[−∼-]|<msup/.test(x.mathml || '')) return;
    const kids = (x.tree.type === 'mrow' ? x.tree.kids : [x.tree]).filter((k) => k.type !== 'mspace');
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    const signs = kids.filter((k) => isSign(k, '−-'));
    if (signs.length === 1 && kids.length > 2 && !signs[0].said && !kids.some((k) => isSign(k, '=<>≤≥∈→≅≃+'))) {
      const next = kids[kids.indexOf(signs[0]) + 1];
      // a nice E_1-\text{algebra}
      if (kids.indexOf(signs[0]) > 0 && (OF_TWO.test(after) || (/^m(?:text|i)$/.test(next?.type) && OF_ONE.test(next.text || '')))) { sayAnew(x, () => { signs[0].said = 'dash'; }); return; }
    }
    // the p-q model, α-β mixing, the P/Q - Ṡ/T relation
    if (signs.length === 1 && !signs[0].said && kids.every((k) => k === signs[0] || isLetter(stem(k)) || isSign(k, '/') || k.type === 'mn')) {
      const n = kids.indexOf(signs[0]);
      const [one, other] = [kids.slice(0, n), kids.slice(n + 1)];
      const isName = (part) => part.length > 0 && isLetter(stem(part[0])) && (part.length === 1 || (part.length === 3 && isSign(part[1], '/') && isLetter(stem(part[2]))));
      const areNumbers = one.length === 1 && other.length === 1 && one[0].type === 'mn' && other[0].type === 'mn';
      if ((isName(one) && isName(other) && !/\b(?:value|difference|distance|number|sum)\s*$/i.test(before) && OF_NAMED.test(after)) || (areNumbers && OF_MOVES.test(after))) { sayAnew(x, () => { signs[0].said = 'dash'; }); return; }
    }
    // the h-w/D_3 plot with its quotient typed as a fraction
    if (signs.length === 1 && !signs[0].said && kids.length === 3 && isSign(kids[1], '−-') && /^\s*(?:plots?|diagrams?|planes?|curves?|charts?|graphs?)\b/.test(after)
      && [kids[0], kids[2]].every((k) => isLetter(stem(k)) || (k.type === 'mfrac' && k.bar !== false && [k.top, k.bottom].every((y) => isLetter(stem(y)))))) { sayAnew(x, () => { kids[1].said = 'dash'; }); return; }
    // along Λ-Q: the way from one named point to another
    if (kids.length === 3 && isSign(kids[1], '−-') && !kids[1].said && [kids[0], kids[2]].every((k) => isCapital(k) && !SCRIPTED.test(k.type)) && stem(kids[0]).text !== stem(kids[2]).text && /\b(?:along|(?:on|in) the (?:lines?|paths?|directions?|cuts?)|(?:lines?|paths?|directions?|cuts?)\s+(?:along|from))\s*$/i.test(siblings[at - 2]?.role === 'Formula' && /^\s*(?:and|or|,)\s*$/.test(before) ? textOf(siblings[at - 3] || { kids: [] }) : before)) { sayAnew(x, () => { kids[1].said = 'dash'; }); return; }
    // assumptions 2)-5)
    if (kids.length >= 4 && kids.length < 6 && isSign(kids[1], ')') && isSign(kids[2], '−-') && !kids[2].said && kids[0].type === 'mn' && kids[3].type === 'mn' && Number(kids[0].text) < Number(kids[3].text) && (kids.length === 4 || isSign(kids[4], ')'))) { sayAnew(x, () => { kids[2].said = 'to'; }); return; }
    // the mass relation (N_reed - N_pond), and a depth of ≥ 7-9 m
    if (kids.length === 3 && isSign(kids[1], '−-') && !kids[1].said && [kids[0], kids[2]].every((k) => isLetter(stem(k))) && /\b(?:relation|correlation|relationship|plane|diagram)\s*\(\s*$/.test(before) && /^\s*\)/.test(after)) { sayAnew(x, () => { kids[1].said = 'dash'; }); return; }
    if (kids.length === 5 && isSign(kids[0], '≥≤⩾⩽><∼≈') && isSign(kids[2], '−-') && !kids[2].said && kids[1].type === 'mn' && kids[3].type === 'mn' && Number(kids[1].text) < Number(kids[3].text) && kids[4].type !== 'mo') { sayAnew(x, () => { kids[2].said = 'to'; }); return; }
    // the 6N-dimensional space, the z- spin: the formula holds the hyphen of the word behind it
    if (isSign(kids.at(-1), '−-') && !kids.at(-1).said && kids.length > 1 && kids.length < 5 && kids.slice(0, -1).every((k) => isLetter(stem(k)) || k.type === 'mn') && ((/^\p{Ll}{3}/u.test(after) && !firstText(siblings[at + 1])?.space) || (kids.length === 2 && OF_HALVES.test(after)))) { sayAnew(x, () => { kids.at(-1).said = 'hyphen'; }); return; }
    if ((kids.length === 3 || (kids.length === 4 && kids[3].text === '%')) && isSign(kids[1], '−-') && !kids[1].said && kids[0].type === 'mn' && kids[0].text === kids[2].text && (kids[3] || /^(?:\s*%|\s+(?:splits?|chances?|probabilit|mix|odds|correspondence|shares?)\b)/.test(after))) { sayAnew(x, () => { kids[1].said = 'dash'; }); return; }
    // the V1-V6 leads
    if (kids.length === 5 && isSign(kids[2], '−-') && !kids[2].said && isCapital(kids[0]) && kids[0].text === kids[3].text && kids[1].type === 'mn' && kids[4].type === 'mn' && Number(kids[1].text) < Number(kids[4].text) && /^\s*\p{Ll}{2,}s\b/u.test(after)) { sayAnew(x, () => { kids[2].said = 'to'; }); return; }
    // a redshift z = 1-2
    if (kids.length === 5 && isSign(kids[1], '=≈∼') && isSign(kids[3], '−-') && !kids[3].said && kids[0].text?.normalize('NFKC') === 'z' && Number(kids[2].text) < Number(kids[4].text) && doc.some((y) => /\bredshifts?\b/i.test(textOf(y)))) { sayAnew(x, () => { kids[3].said = 'to'; }); return; }
    // heats from 2 × 10^{−14} − 1 × 10^{−11}
    const minus = kids.findIndex((k) => isSign(k, '−-'));
    const sizeOf = (l) => (l.length === 3 && l[0].type === 'mn' && isSign(l[1], '×·⋅') && l[2].type === 'msup' && l[2].base?.text === '10' ? Number(l[0].text) * 10 ** Number((l[2].script.type === 'mrow' ? l[2].script.kids : [l[2].script]).map((k) => k.text).join('').replace('−', '-')) : NaN);
    if (kids.length === 7 && minus === 3 && !kids[3].said && /\b(?:from|ranges?|ranging|within|of|about)\s*$/i.test(before) && sizeOf(kids.slice(0, 3)) < sizeOf(kids.slice(4))) { sayAnew(x, () => { kids[3].said = 'to'; }); return; }
    // the L_X − L_R distribution: one letter with two indices, and what is drawn of such a pair
    if (kids.length === 3 && minus === 1 && !kids[1].said && [kids[0], kids[2]].every((k) => k.type === 'msub' && isLetter(k.base)) && kids[0].base.text === kids[2].base.text && OF_PAIRS.test(after)) { sayAnew(x, () => { kids[1].said = 'dash'; }); return; }
    // the relative L^2 error
    if (kids.length === 1 && kids[0].type === 'msup' && /^L$/.test(kids[0].base?.text?.normalize('NFKC') || '') && kids[0].script.text === '2' && !kids[0].script.upper && OF_NORMS.test(after)) { sayAnew(x, () => { kids[0].script.upper = true; }); return; }
    if (kids.length > 4) return;
    if (kids.length === 1) {
      const [sign] = kids;
      const [from, to] = [/(\d+(?:\.\d+)?)\s*(?:%\s*)?$/.exec(before), /^\s*(\d+(?:\.\d+)?)/.exec(after)];
      // 1k ∼ 2k as all of a cell
      const isWhole = [before, after].every((t) => /^\s*\d[\d.,]*\s*\p{L}{0,3}\s*$/u.test(t)) && siblings.length === 3;
      if (isSign(sign, '∼') && isWhole && parseFloat(before) < parseFloat(after)) { if (sign.said !== 'to') sayAnew(x, () => { sign.said = 'to'; }); return; }
      if (isSign(sign, '∼')) { if (from && to && Number(from[1]) < Number(to[1]) && sign.said !== 'to') sayAnew(x, () => { sign.said = 'to'; }); return; }
      if (isSign(sign, '−-') && !sign.said && /\p{L}$/u.test(before) && /^\p{Ll}{3}/u.test(after) && !firstText(x)?.space && !firstText(siblings[at + 1])?.space && !areOfOneFace(siblings, at)) sayAnew(x, () => { sign.said = 'hyphen'; });
      return;
    }
    const n = kids.findIndex((k) => isSign(k, '−-'));
    if (n !== 1 || kids[n].said) return;
    const [one, other] = [kids.slice(0, 1), kids.slice(2)];
    const name = (l) => (l.every((k, i) => isLetter(k) || (!i && l.length === 2 && k.type === 'mn')) && l.length ? l.at(-1).text.normalize('NFKC') : '');
    const [a, b] = [name(one), name(other)];
    if (!a || !b) return;
    const isTwice = a === b && other.length === 2 && /^[θωφϕ]$/.test(a);
    const areCapitals = [a, b].every((c) => /^\p{Lu}$/u.test(c)) && a !== b && other.length === 1;
    const areAxes = /^[xyzkq]$/.test(a) && /^[xyzkq]$/.test(b) && a !== b && other.length === 1;
    if ((isTwice && /^\s*(?:scans?|curves?|geometry|diffraction|patterns?|measurements?|mode)\b/.test(after)) || (areCapitals && OF_CAPITALS.test(after)) || (areAxes && OF_AXES.test(after))) sayAnew(x, () => { kids[n].said = 'dash'; });
  });
}

/**
 * "A bridge s-t", "the edge u_1-v_1": what goes from one point to another is named by
 * the two. Where the noun stands right before such a pair twice, the same two letters
 * are a name elsewhere too, by themselves or as what a name is called with, W(s-t).
 */
const OF_ENDS = /\b(?:bridges?|edges?|arcs?|links?|paths?|walks?|trails?|routes?|segments?|bonds?|connections?|geodesics?)\s*$/i;
function tellEnds(doc, formulas) {
  const isOpen = (k) => isSign(k, '−-') && !k.said;
  const keyOf = (kids, i) => [kids[i - 1], kids[i + 1]].map((k) => (isLetter(stem(k)) ? stem(k).text : '')).sort().join(' ');
  const pairIn = (x) => { const kids = flat([x.tree]).filter((k) => k.type !== 'mspace'); return kids.length === 3 && isOpen(kids[1]) && [kids[0], kids[2]].every((k) => isLetter(stem(k))) ? kids : null; };
  const named = [];
  eachElement(doc, (x, siblings) => {
    const kids = x.role === 'Formula' && x.tree && !x.display ? pairIn(x) : null;
    const before = kids && siblings[siblings.indexOf(x) - 1];
    if (before && before.role !== 'Formula' && OF_ENDS.test(textOf(before))) named.push(keyOf(kids, 1));
  });
  if (named.length < 2) return;
  const names = new Set(named);
  const isEnd = (k) => !k || isSign(k, '(),');
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => isOpen(k) && i && kids[i + 1] && isEnd(kids[i - 2]) && isEnd(kids[i + 2]) && names.has(keyOf(kids, i))); }), { said: 'dash' });
}

/**
 * The dash of the text between two values of one unit, $18^\circ$--$25^\circ$
 * and 18$^\circ$C--25$^\circ$C, told as "to" as in $18^\circ-25^\circ$. Only
 * where a formula tells the unit: 18--25 stands as it is typed, and so do the
 * lengths of a pair of lenses, 75 mm--200 mm.
 */
function tellSpansOfText(doc) {
  const VALUE = /^(minus )?(?:(\d[\d.,]*) ?)?(degrees?(?: \p{L}+)?|percent)$/u;
  const numberIn = (minus, digits) => Number(`${minus ? '-' : ''}${digits.replace(/,(?=\d{3})/g, '')}`);
  // the value of a formula, whose number may be typed before it
  const valueOf = (x, before) => {
    if (x?.role !== 'Formula' || x.display || holds(x.tree, (y) => y.type === 'mi' && !y.upright)) return null;
    const [, minus, own, unit] = VALUE.exec(x.alt || '') || [];
    if (!unit) return null;
    const [, sign, typed] = (!own && !minus && /(?:^|[^\p{L}\d.,])([−-]?)(\d+(?:[.,]\d+)?)\s*$/u.exec(before)) || [];
    const number = own ? numberIn(minus, own) : typed ? numberIn(sign, typed) : NaN;
    return { number, unit: unit.replace(/^degree(?!s)/, 'degrees') };
  };
  const visit = (x) => {
    for (let i = 1; i < x.kids.length - 1; i++) {
      const k = x.kids[i];
      const text = k.pieces ? textOf(k) : '';
      const [, letter, , number] = /^\s*([CF]?)(\s*)[–-]\2(\d+(?:[.,]\d+)?)?\s*$/.exec(text) || [];
      if (letter === undefined) continue;
      const from = valueOf(x.kids[i - 1], x.kids[i - 2]?.pieces ? textOf(x.kids[i - 2]) : '');
      // \ang{25} sets its number apart from the dash
      const next = !number && x.kids[i + 1].pieces ? i + 2 : i + 1;
      const to = valueOf(x.kids[next], number || (next > i + 1 ? textOf(x.kids[i + 1]) : ''));
      const after = x.kids[next + 1]?.pieces ? textOf(x.kids[next + 1]) : '';
      if (!from || !to || from.unit !== to.unit || !(from.number < to.number) || (/^\s*([CF])(?!\p{L})/u.exec(after)?.[1] || '') !== letter) continue;
      const at = k.pieces.findIndex((p) => /^[–-]$/.test(p.text || ''));
      if (at < 0) continue;
      const tree = { type: 'mo', text: '–', said: 'to' };
      const parts = [k.pieces.slice(0, at), k.pieces.slice(at, at + 1), k.pieces.slice(at + 1)];
      x.kids.splice(i, 1, ...(parts[0].some(isText) ? [leaf(parts[0])] : []), element('Formula', [leaf(parts[0].some(isText) ? parts[1] : [...parts[0], ...parts[1]])], { alt: speech(tree), mathml: mathml(tree, false), tex: '', tree, display: false }), ...(parts[2].length ? [leaf(parts[2])] : []));
      i++;
    }
    for (const k of x.kids) if (k.kids && k.role !== 'Formula') visit(k);
  };
  for (const x of doc) if (x.kids && !/^(?:Code|Formula|Figure)$/.test(x.role)) visit(x);
}

/** A lone − in the cells of a table that has no + beside it: nothing is there. */
function tellEmptyCells(doc) {
  eachElement(doc, (table) => {
    if (table.role !== 'Table') return;
    const alone = [];
    let hasPlus = false;
    eachElement(table.kids, (cell) => {
      if (!/^T[DH]$/.test(cell.role)) return;
      const formulas = [];
      eachElement(cell.kids, (y) => { if (y.role === 'Formula' && y.tree) formulas.push(y); });
      const kids = formulas.length === 1 ? (formulas[0].tree.type === 'mrow' ? formulas[0].tree.kids : [formulas[0].tree]).filter((k) => k.type !== 'mspace') : [];
      if (kids.length !== 1 || textOf(cell).trim().length > 1) return;
      if (isSign(kids[0], '+±')) hasPlus = true;
      if (isSign(kids[0], '−-') && !kids[0].said) alone.push([formulas[0], kids[0]]);
    });
    if (!hasPlus) for (const [x, sign] of alone) sayAnew(x, () => { sign.said = 'dash'; });
  });
}

/** « and » typed as $\ll$ and $\gg$, or as \guillemotleft of a font without them, around words of a text in a language that has them. */
function readQuotes(doc) {
  const isLone = (x, sign) => x?.role === 'Formula' && !x.display && !!x.tree && (x.tree.kids?.length === 1 ? x.tree.kids[0] : x.tree).text === sign;
  const found = [];
  eachElement(doc, (x, siblings) => {
    if (!isLone(x, '≪')) return;
    const at = siblings.indexOf(x);
    const end = siblings.findIndex((y, i) => i > at && (isLone(y, '≪') || isLone(y, '≫')));
    const within = siblings.slice(at + 1, Math.max(at + 1, end));
    // «k»: a letter or a formula by itself behind a word, which no comparison has on either side
    const isAlone = within.length === 1 && !siblings[at - 1]?.role && /\p{L}{2}[^\p{L}\p{N}]*$/u.test(textOf(siblings[at - 1] || { kids: [] })) && siblings[end + 1]?.role !== 'Formula';
    if (within.length && isLone(siblings[end], '≫') && (isAlone || [within[0], within.at(-1)].every((y) => y.role !== 'Formula' && /\p{L}{2}/u.test(textOf(y))))) found.push([siblings, x, '«'], [siblings, siblings[end], '»']);
  });
  if (!found.length || !/^(?:fr|it|es|pt|de)/.test(languageByWords(withoutSources(doc).map(textOf).join(' '))?.tag || '')) return;
  for (const [siblings, x, sign] of found) {
    const pieces = piecesOf(x);
    for (const p of pieces) Object.assign(p, { text: sign, reads: { text: sign } });
    siblings.splice(siblings.indexOf(x), 1, leaf(pieces));
  }
}

/** A sentence that ends a proof, of whose begin nobody may have spoken. */
const PROVEN = /\b(?:complet|conclud|finish|end|establish)(?:e?s|ed|ing)?\s+(?:the|our|this|its)\s+(?:\p{L}+\s+)?proof\b|\bproof\s+(?:is\s+(?:now\s+|thus\s+)?(?:complete|finished)|(?:now\s+)?follows)|\b(?:as\s+(?:claimed|desired|required|was\s+to\s+be\s+(?:shown|proved|proven))|Q\.?E\.?D)\b|(?<!\p{L})(?:achève|termine|conclut|completa|concluye|termina|conclude|conclui)\s+(?:la|a|notre|nuestra|nossa|nostra)\s+(?:preuve|démonstration|demostración|prueba|dimostrazione|demonstração|prova)(?!\p{L})|(?<!\p{L})(?:zu\s+(?:beweisen|zeigen)\s+war|(?:ist|sind)\s+[^.]{0,60}bewiesen)(?!\p{L})/iu;
/** A section of proofs, and none on proof systems. */
const OF_PROOFS = /(?<!\p{L})(?:Proofs?|Beweise?|Preuves?|Démonstrations?|Demostraci(?:ón|ones)|Dimostrazion[ei]|Demonstraç(?:ão|ões))(?=\s*$|\s*[.:(]|\s+(?:of|for|to|in|von|vom|der|des|zu|du|de|des|del|dell[ao]|d[aeo]s?)(?!\p{L}))/iu;
/**
 * A square by itself behind what begins with "Proof" ends it, in a paper
 * without an environment for proofs. One that ends a statement says
 * nothing (`standsIn`: what a piece stands in, for a proof may stand in what it
 * proves). Any other is a square.
 */
function tellEndsOfProofs(doc, standsIn) {
  const ended = [];
  let isOpen = false;
  let stated = null;
  /** The kids of the statement at hand, also of a remark. */
  let statement = null;
  let isSectionOfProofs = false;
  // amsart and acmart type it as a letter behind the last word
  eachElement(doc, (x) => {
    const last = x.role === 'P' && x.kids.at(-1);
    if (!last?.pieces || !/[□■∎◻◼]\s*$/.test(textOf(last))) return;
    const at = last.pieces.findLastIndex((p) => isText(p) && p.text?.trim());
    if (at < 0 || !/^[□■∎◻◼]$/.test(last.pieces[at].text.trim()) || last.pieces[at].link) return;
    x.kids.splice(-1, 1, ...(at ? [leaf(last.pieces.slice(0, at))] : []), element('Span', [leaf(last.pieces.slice(at))], { alt: 'square', language: 'en-US' }));
  });
  const isSquare = (x) => (x.role === 'Formula' ? !x.display && x.tree && /^[□■∎◻◼]$/.test((x.tree.kids?.length === 1 ? x.tree.kids[0] : x.tree).text || '') : x.role === 'Span' && x.alt === 'square');
  eachElement(doc, (x, siblings) => {
    if (x.role === 'P' || /^H\d?$/.test(x.role)) {
      const text = textOf(x).trim();
      if (x.role !== 'P') { isSectionOfProofs = OF_PROOFS.test(text); isOpen = isSectionOfProofs; stated = statement = null; return; }
      if (/^(Sketch of (the )?)?(Proof|Proofs|Beweis|Preuve|Démonstration|Demostración|Dimostrazione)\b/i.test(text)) { isOpen = true; statement = stated = null; } else if (/^(Theorem|Lemma|Proposition|Corollary|Definition|Remark|Example|Claim|Conjecture|Fact|Satz|Hilfssatz|Korollar|Bemerkung|Beispiel|Théorème|Lemme|Corollaire|Définition|Remarque|Exemple|Teorema|Lema|Proposición|Corolario|Definición|Observación|Ejemplo|Proposição|Corolário|Definição|Observação|Exemplo|Proposizione|Corollario|Definizione|Osservazione|Esempio|Solution|Answer|Lösung|Solución|Soluzione|Solução)(?:\s+[\dA-Z(]|\s*[.:])/.test(text)) {
        // "Lemma 2. …" and behind it "This follows from (3). □": a proof without the word; a square in the statement ends that
        statement = x.kids;
        stated = /^(Theorem|Lemma|Proposition|Corollary|Claim|Fact|Satz|Hilfssatz|Korollar|Théorème|Lemme|Corollaire|Teorema|Lema|Proposición|Corolario|Proposição|Corolário|Proposizione|Corollario)/.test(text) ? x.kids : null;
        isOpen = !!stated;
      }
      return;
    }
    // the last thing of its paragraph
    if (!isSquare(x) || siblings.slice(siblings.indexOf(x) + 1).some((y) => textOf(y).trim())) return;
    const above = siblings.slice(0, siblings.indexOf(x));
    const before = above.findLast((y) => textOf(y).trim());
    const isProven = PROVEN.test(above.map(textOf).join('').trim().split(/(?<=[.!?])\s+(?=\p{Lu})/u).at(-1));
    const place = standsIn(piecesOf(x)[0]);
    const isOfStatement = !isProven && place !== 'proof' && (siblings === statement || place === 'statement');
    if (isOfStatement || !(isOpen || isSectionOfProofs || isProven || place === 'proof')) {
      // behind a remark or a statement it only shows on the page where that ends; "denoted by □" goes on to it
      if (isOfStatement && before && (before.display || /[.!?][)\]”"']*$/.test(textOf(before).trim()))) ended.push([siblings, x]);
      return;
    }
    x.alt = 'end of proof';
    if (x.mathml) { x.tree.said = 'end of proof'; x.mathml = mathml(x.tree, false); }
    isOpen = false;
  });
  for (const [siblings, x] of ended) {
    for (const p of piecesOf(x)) Object.assign(p, { running: true, isDecoration: true });
    siblings.splice(siblings.indexOf(x), 1);
  }
}

/** An arrow by itself between words, "trivial → mend it", is told as one: "trivial to mend it" says something else. */
function tellLoneArrow(x, siblings) {
  const sign = x.tree.type === 'mrow' && x.tree.kids.length === 1 ? x.tree.kids[0] : x.tree;
  if (!isSign(sign, '→⟶⇒⟹') || sign.said) return;
  // all that a cell of a table holds
  if (!x.display && siblings.every((y) => y === x || (y.pieces && !textOf(y).trim()))) {
    sign.said = isSign(sign, '→⟶') ? 'right arrow' : 'right double arrow';
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
    return;
  }
  const at = siblings.indexOf(x);
  const [before, after] = [siblings[at - 1], siblings[at + 1]];
  if (isSign(sign, '⇒⟹')) {
    // the line (2,3) ⇒ (1,3) is laid anew: two lists of numbers state nothing
    if (!before?.pieces || !after?.pieces || !/\(\d+(, ?\d+)+\)$/.test(textOf(before).trim()) || !/^\(\d+(, ?\d+)+\)/.test(textOf(after).trim())) return;
    sign.said = 'right double arrow';
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
    return;
  }
  // 60% → 67%: "60% to 67%" is a range
  if (before && after && /\d\s?[%‰]?\s*$/.test(textOf(before)) && /^\s*[−-]?\d/.test(textOf(after)) && !/\b(?:from|between)\s+\S+\s*$/i.test(textOf(before)) && isSign(sign, '→⟶')) {
    sign.said = 'goes to';
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
    return;
  }
  // Sequence (→): the sign itself
  const isShown = !!before?.pieces && !!after?.pieces && /[([“‘]\s*$/.test(textOf(before)) && /^\s*[)\]”’]/.test(textOf(after));
  // "→ positive association", the first thing of a cell or a paragraph
  const isFirst = !x.display && siblings.slice(0, at).every((y) => y.pieces && !textOf(y).trim());
  if (!after?.pieces || (!isShown && (!(isFirst || (before?.pieces && /(?:\p{L}{2}|\p{P})$/u.test(textOf(before)))) || !(isFirst ? /^["“”‘'«]?\p{L}{2}/u.test(textOf(after).trimStart()) : /^\p{L}{2}/u.test(textOf(after)))))) return;
  sign.said = 'right arrow';
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, x.display);
}

/** Where the cells of a table hold crosses, the text that explains them, "× means no wheel", names a cross too; "3 × faster" does not. */
function tellLoneCross(x, siblings, hasCrosses) {
  if (x.alt !== 'times') return;
  const at = siblings.indexOf(x);
  const [before, after] = [siblings[at - 1], siblings[at + 1]];
  if ([before, after].some((y) => y && !y.pieces) || /[\p{N}%]\s*$/u.test(before ? textOf(before) : '') || /^\s*(?:\p{N}|(?:faster|slower|more|less|fewer|larger|smaller|higher|lower|as)\b)/u.test(after ? textOf(after) : '')) return;
  // rows × sacks/row is reckoned
  if (/^\s*\p{L}+(?:\s*\/\s*|\s+per\s+)\p{L}/u.test(after ? textOf(after) : '')) return;
  // planes × satellites are crossed, whether the paper has crosses in cells or not
  const isBetween = /\p{L}{2}\s*$/u.test(before ? textOf(before) : '') && /^\s*\p{L}{2}/u.test(after ? textOf(after) : '') && !/^\s*(?:means?|marks?|denotes?|indicates?|represents?|stands?|shows?|signifies|is|are|for|if|when|where|and|or|no|not|in|on)\b/u.test(textOf(after));
  if (!hasCrosses && !isBetween) return;
  x.alt = 'cross';
  x.mathml = mathml({ type: 'mo', text: '×', said: 'cross' }, x.display);
}

/** A root over nothing, in a paper that has it alone in cells, is their check mark. */
function tellLoneRoot(x) {
  if (x.alt !== 'root') return;
  x.alt = 'check mark';
  x.mathml = mathml({ type: 'mo', text: '√', said: 'check mark' }, x.display);
}

/** ∗ by itself, "∗ is the convolution", has the word it has between two functions. */
function tellLoneStar(x) {
  const sign = x.tree.type === 'mrow' && x.tree.kids.length === 1 ? x.tree.kids[0] : x.tree;
  if (!isSign(sign, '∗') || sign.said) return;
  sign.said = 'asterisk';
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, x.display);
}

/**
 * Whether the paper takes \binom{a}{b} for a column of two: it stands behind a
 * matrix that is given in the paper, is the value of a bold letter or holds two
 * points. Then all
 * are, but for those of numbers.
 */
function readColumns(formulas) {
  const rows = [];
  each(formulas.map((x) => x.tree), (y) => { if (y.kids) rows.push({ kids: y.kids.filter((k) => k.type !== 'mspace') }); });
  if (!rows.some(({ kids }) => kids.some(isBinomial))) return;
  const holdsTable = (x) => x?.type === 'mtable' || (x?.type === 'mrow' && x.kids.some((k) => k.type === 'mtable'));
  const isBold = (x) => { const { text } = stem(x) || {}; return /^\p{L}$/u.test(text || '') && /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d6a8}-\u{1d6e1}]$/u.test(text); };
  const matrices = new Set();
  for (const { kids } of rows) kids.forEach((k, i) => { if (isSign(k, '=') && isLetter(kids[i - 1]) && (holdsTable(kids[i + 1]) || (/^[([]$/.test(signOf(kids[i + 1]) || '') && holdsTable(kids[i + 2])))) matrices.add(kids[i - 1].text); });
  // {\binom{x}{y} : x ∈ V, y ∈ W}: two points, where n and k would be numbers
  const isOfPoints = (kids, i) => [kids[i].kids[1].top, kids[i].kids[1].bottom].every((y) => isLetter(y) && /^[a-hs-z]$/.test(y.text.normalize('NFKC')) && kids.slice(i + 1, i + WIDEST).some((k, n, rest) => k.text === y.text && isSign(rest[n + 1], '∈') && !isSign(rest[n + 2], 'ℕℤ') && !/^[ℕℤ]$/.test(stem(rest[n + 2])?.text || '')));
  const ofPoints = new Set(rows.flatMap(({ kids }) => kids.filter((k, i) => isBinomial(k) && isOfPoints(kids, i))));
  const isColumn = (kids, i) => matrices.has(kids[i - 1]?.text) || holdsTable(kids[i - 1]) || (isSign(kids[i - 1], '=') && isBold(kids[i - 2])) || (isSign(kids[i + 1], '=') && isBold(kids[i + 2]));
  const areAll = rows.some(({ kids }) => kids.some((k, i) => isBinomial(k) && isColumn(kids, i)));
  if (!areAll && !ofPoints.size) return;
  for (const x of formulas) {
    let isTold = false;
    each([x.tree], (y) => {
      if (!isBinomial(y) || !(areAll || ofPoints.has(y)) || [y.kids[1].top, y.kids[1].bottom].some((k) => k.type === 'mn')) return;
      y.kids[1] = { type: 'mtable', rows: [[y.kids[1].top], [y.kids[1].bottom]] };
      isTold = true;
    });
    if (!isTold) continue;
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
}

/** A line of cases that has no value goes on with the condition above it: "if x > 0 and" over "x < 5". */
function joinCases(formulas) {
  const holdsCases = (x) => !!x && (x.type === 'mtable' || partsOf(x).some(holdsCases));
  for (const x of formulas) {
    if (!/\bcases;/.test(x.alt) || !holdsCases(x.tree)) continue;
    const found = new Set();
    for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => { if (k?.type === 'mtable' && isSign(kids[i - 1]?.type === 'mspace' ? kids[i - 2] : kids[i - 1], '{')) found.add(k); });
    const isFree = (cell) => !cell || !wordsIn(cell).trim();
    const goesOn = (table) => {
      const columns = [...new Set(table.rows.flatMap((r) => r.flatMap((c, n) => (isFree(c) ? [] : [n]))))].sort((a, b) => a - b);
      return columns.length === 2 && !isFree(table.rows[0][columns[0]]) && table.rows.some((r) => isFree(r[columns[0]]) && !isFree(r[columns[1]])) ? columns : null;
    };
    const edge = (x, last) => (x?.type === 'mrow' && x.kids.length ? edge((last ? x.kids.findLast((k) => !isFree(k)) : x.kids.find((k) => !isFree(k))) || x.kids[0], last) : x);
    // "if 0 ≤ a ≤ 1" over "a_1 ≤ a_2" are two conditions; after "and", a comma or a sign the first goes on
    const isOpenAt = (x) => (x?.type === 'mtext' ? /\p{L}|[,;–-]\s*$/u.test(x.text) : x?.type === 'mo' && !/^[)\]}⟩!|∣‖…⋯∞([{⟨]$/.test(x.text));
    const runsOn = (above, below) => isOpenAt(edge(above, true)) || isOpenAt(edge(below, false));
    const cut = [...found].filter(goesOn);
    if (cut.length) sayAnew(x, () => {
      for (const table of cut) {
        const [value, condition] = goesOn(table);
        const rows = [];
        for (const r of table.rows) if (rows.length && isFree(r[value]) && !isFree(r[condition])) { const above = rows.at(-1); above[condition] = isFree(above[condition]) ? r[condition] : { type: 'mrow', kids: [above[condition], ...(runsOn(above[condition], r[condition]) ? [] : [{ type: 'mspace' }]), r[condition]] }; } else rows.push(r);
        table.rows = rows;
      }
    });
  }
}

const OF_MATRIX = /\b(?:matri(?:x|ces)|(?:column|row|full)[- ]rank|rank|minors?|unimodular|invertible|nonsingular|block (?:column|row)s?)\b/i;
const OF_CHOICE = /\b(?:binomial|choices?|choose|chosen|subsets?|ways|combinations?|number of|elements?)\b/i;
/**
 * \binom{P}{S} for the matrix P above the matrix S, where the words beside it
 * speak of matrices: nobody chooses S from P. \binom{I_6}{0} is one by itself.
 */
function readStacked(doc, formulas) {
  const having = new Set(formulas.filter((x) => allIn(x.tree, isColumn).length));
  if (!having.size) return;
  const nameOf = (part) => (isCapital(part) ? stem(part).text.normalize('NFKC') : '');
  const isZero = (part) => part?.type === 'mn' && part.text === '0';
  const isUnitMatrix = (part) => /^m(sub|i)$/.test(part?.type) && nameOf(part) === 'I' && (part.type === 'msub' || !!part.upright);
  const isMatrix = (y) => { const parts = [y.kids[1].top, y.kids[1].bottom]; return parts.some(isUnitMatrix) && parts.every((p) => isZero(p) || nameOf(p)); };
  const stacked = new Set();
  const tops = new Set();
  eachElement(doc, (x, siblings) => {
    if (!having.has(x)) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings.slice(Math.max(0, at - 4), at), siblings.slice(at + 1, at + 5)].map((list) => list.map((y) => (y.role === 'Formula' ? ' ' : textOf(y))).join(' '));
    const near = `${before.slice(-90).split(/[.;]\s/).at(-1)} ${after.slice(0, 70).split(/[.;](?:\s|$)/)[0]}`;
    for (const y of allIn(x.tree, isColumn)) {
      const [top, bottom] = [y.kids[1].top, y.kids[1].bottom];
      const areNames = [top, bottom].every((p) => nameOf(p) || isZero(p)) && !(isZero(top) && isZero(bottom));
      // x = \binom{u}{v}, a vector, and no count: that has an n or a k
      const areParts = /\bvectors?\b/i.test(near) && [top, bottom].every((p) => isLetter(stem(p)) && !/^[nkmrNKMR]$/.test(stem(p).text.normalize('NFKC')));
      // 1/3 (1 b)^T: nobody chooses b of one thing; \binom{1}{x} p^x q^{1−x} is the one way to do so
      const isOverOne = top?.type === 'mn' && /^[01]$/.test(top.text) && isLetter(bottom) && /^[a-fuvwα-ω]$/.test(bottom.text.normalize('NFKC'));
      if (isMatrix(y) || (isOverOne && !OF_CHOICE.test(near)) || (((areNames && OF_MATRIX.test(near)) || areParts) && !OF_CHOICE.test(near))) { stacked.add(y); if (nameOf(top) && !isUnitMatrix(top)) tops.add(nameOf(top)); }
    }
  });
  // P is a matrix elsewhere too
  const isOne = (y) => stacked.has(y) || (tops.has(nameOf(y.kids[1].top)) && (!!nameOf(y.kids[1].bottom) || isZero(y.kids[1].bottom)));
  for (const x of having) if (allIn(x.tree, isColumn).some(isOne)) sayAnew(x, () => { for (const y of allIn(x.tree, isColumn).filter(isOne)) { y.kids[1] = { type: 'mtable', rows: [[y.kids[1].top], [y.kids[1].bottom]] }; delete y.isRaised; } });
}

/** ⌀ 5 mm and the head WER (∅) over numbers: typed as the empty set, it is a diameter or an average. */
const AVERAGE = 'diameter or average';
function tellAverages(doc) {
  const isLone = (x) => x?.role === 'Formula' && !!x.tree && !!x.mathml && (x.tree.kids?.length === 1 ? x.tree.kids[0] : x.tree).text === '∅';
  const tellOne = (x, sign) => {
    if (!sign || sign.said) return;
    sign.said = AVERAGE;
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  };
  const signOfLone = (x) => (x.tree.kids?.length === 1 ? x.tree.kids[0] : x.tree);
  eachElement(doc, (x, siblings) => {
    if (x.role === 'Formula' && x.tree?.kids?.length > 1 && x.mathml && x.tree.kids[0].text === '∅' && x.tree.kids.slice(1).find((k) => k.type !== 'mspace')?.type === 'mn') tellOne(x, x.tree.kids[0]);
    if (isLone(x)) {
      const next = siblings[siblings.indexOf(x) + 1];
      if (next && /^\s*[\d.,]*\d/.test(textOf(next))) tellOne(x, signOfLone(x));
    }
    if (x.role !== 'Table') return;
    const [heads, bodies] = [[], []];
    eachElement(x.kids, (y) => { if (y.role === 'TH' && y.scope === 'Column') heads.push(y); else if (y.role === 'TD' && textOf(y).trim()) bodies.push(y); });
    if (bodies.filter((y) => /^\s*[−–-]?[\d.,]*\d\s*(?:%\s*)?$/.test(textOf(y))).length < 0.5 * bodies.length) return;
    eachElement(heads, (y) => { if (isLone(y)) tellOne(y, signOfLone(y)); });
  });
}

/** "of degree ≤ 4" and "whose radius is ≥ R" have no "is" in the formula; what goes on another one, α < β typed in two pieces, has. */
function tellHalfRelation(x, siblings) {
  if (x.role !== 'Formula' || !x.tree || !x.mathml || x.display) return;
  const first = x.tree.type === 'mrow' && !x.tree.fenced ? x.tree.kids[0] : x.tree;
  const sign = first?.type === 'mo' ? first : /^m(sub|sup)$/.test(first?.type) && first.base?.type === 'mo' ? first.base : null;
  // ↪ before a line of a table or a list: nothing is embedded
  const isMark = sign?.text === '↪' && !sign.said && (first === x.tree || x.tree.kids.length === 1);
  const word = isMark ? 'is right arrow with hook' : sign && (sign.said || wordOf(sign.text));
  const before = siblings[siblings.indexOf(x) - 1];
  if (!/^is \S/.test(word || '') || before?.role === 'Formula' || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, false)) return;
  // "a relation ∼ on L" is no law
  sign.said = first === x.tree || x.tree.kids.length === 1 || /^(=|[⊂⊆∈≠])$/.test(x.tree.kids[1]?.text || '') ? word.slice(3).replace(/^(distributed as, or similar to,|similar to)$/, 'tilde') : word.slice(3);
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, false);
}

const isLoneBottom = (x) => x.tree.type === 'mo' && x.tree.text === '⊥';

/** u(k+i | k), what is foreseen for k+i at k: given in such a paper, whatever it speaks of. */
const isForecast = (kids, i) => isLetter(kids[i + 1]) && isSign(kids[i + 2], ')') && isSign(kids[i - 2], '+') && isLetter(kids[i - 3]) && kids[i - 3].text === kids[i + 1].text && isSign(kids[i - 4], '(');
/** "or ⊥" of a paper that has ⊥ among the values of its formulas or speaks of a bottom, and has nothing that is perpendicular. */
function tellLoneBottom(formulas, doc, facts) {
  const others = formulas.filter((x) => x.mathml.includes('⊥') && !isLoneBottom(x));
  const isNamed = doc.some((x) => /\bbottom( element)?,? ?⊥/i.test(textOf(x)));
  if (!facts.hasBottom && !isNamed && (!others.length || others.some((x) => !/\bbottom\b/.test(x.alt) || /\bperp(?:endicular)?\b/.test(x.alt)) || doc.some((x) => /\b(perpendicular|orthogonal|transverse)/i.test(textOf(x))))) return;
  for (const x of formulas.filter(isLoneBottom)) sayAnew(x, () => { x.tree.said = 'bottom'; });
}

/** 5^{a} in a table that has a note ^{a} below it: the mark of the note, and no power. */
function tellMarksInTables(doc) {
  // 0.7/10^{−4} that is all of a cell: two values of one thing more often than what one is over the other
  const isPair = (tree) => tree?.kids?.length === 3 && tree.kids[0].type === 'mn' && /\./.test(tree.kids[0].text) && isSign(tree.kids[1], '/') && !tree.kids[1].said && tree.kids[2].type === 'msup' && tree.kids[2].base.text === '10';
  eachElement(doc, (cell) => { if (cell.role === 'TD') for (const x of cell.kids || []) if (x.role === 'Formula' && isPair(x.tree) && cell.kids.every((y) => y === x || !textOf(y).trim())) sayAnew(x, () => { x.tree.kids[1].said = 'slash'; }); });
  const lone = (tree) => (tree?.type === 'msup' && tree.base.type === 'mrow' && !tree.base.kids.length && tree.script.type === 'mi' ? tree.script.text : '');
  eachElement(doc, (float) => {
    const tables = (float.kids || []).filter((k) => k.role === 'Table');
    if (!tables.length || float.role !== 'Sect') return;
    const marks = new Set();
    eachElement(float.kids.filter((k) => k.role !== 'Table'), (x) => { if (x.role === 'Formula' && lone(x.tree)) marks.add(lone(x.tree)); });
    if (marks.size) eachElement(tables, (x) => { if (x.role === 'Formula' && x.tree?.type === 'msup' && x.tree.base.type === 'mn' && marks.has(x.tree.script.text)) sayAnew(x, () => { x.tree.script.upper = true; }); });
  });
}

/**
 * What stands above and is a name by the look the paper gives it: the 3 of the
 * logic QL^3, where nobody reckons with QL, the T of the tropical ℚ^T, and the
 * r of |v|^{\rm r}, where no upright r stands for a number.
 */
function tellNamesAbove(formulas, own) {
  const isUpright = (y) => isLetter(y) && !!y.upright && y.face === 'rm';
  const isWord = (y) => y?.type === 'mi' && y.upright && !y.operator && /^\p{Lu}{2,}$/u.test(y.text);
  const [words, letters] = [new Set(), new Set()];
  const reckons = (k) => k?.type === 'mn' || k?.type === 'mfrac' || isSign(k, '=≈<>≤≥+−-±/×·⋅∝');
  each(formulas.map((x) => x.tree), (x) => {
    if (x.type === 'mfrac' || x.type === 'msqrt') for (const y of [x.top, x.bottom, ...(x.kids || [])]) if (isWord(stem(y))) words.add(stem(y).text);
    (x.kids || []).forEach((k, i) => {
      if (isWord(stem(k)) && [x.kids[i - 1], x.kids[i + 1]].some(reckons)) words.add(stem(k).text);
      if (isUpright(stem(k))) letters.add(stem(k).text);
    });
  });
  const isOnes = (base) => /^[𝟏𝟙]$/u.test(base?.text || '');
  const isOfSpaces = own.some((x) => /\bspaces?\b/i.test(textOf(x)));
  const isTropical = own.some((x) => /\btropical/i.test(textOf(x)));
  const isName = (x) => {
    const [base, high] = [stem(x), highOf(x)];
    if (!high || high.mark || high.upper || high.said) return false;
    // 𝟏^m, a column of so many ones
    if (isOnes(base) && isLetter(high)) return true;
    // the space BVO^{−1}
    if (isOfSpaces && isWord(base) && !words.has(base.text) && wordsIn(high) === '−1') return true;
    if (high.type === 'mn') return isWord(base) && /^[3-9]$/.test(high.text) && !words.has(base.text);
    if (isTropical && /^[𝔹ℕℚℝℤ]$/u.test(base?.text || '') && isLetter(high) && high.text.normalize('NFKC') === 'T') return true;
    return isUpright(high) && /^[a-z]$/.test(high.text) && !letters.has(high.text) && base?.type !== 'mn' && !(isLetter(base) && (isUpright(base) || base.text.normalize('NFKC') === 'e'));
  };
  for (const x of formulas) if (holds(x.tree, isName)) sayAnew(x, () => each([x.tree], (y) => { if (isName(y)) highOf(y).upper = true; }));
}

/** Each formula of a paper with the words around it, other formulas among them between two $. */
function wordsAround(doc) {
  const around = [];
  const said = (list) => list.map((y) => (y.role === 'Formula' && y.tree ? ` $${wordsIn(y.tree)}$ ` : textOf(y))).join('').replace(/\s+/g, ' ');
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree) return;
    const at = siblings.indexOf(x);
    around.push({ tree: x.tree, before: said(siblings.slice(Math.max(0, at - 12), at)), behind: said(siblings.slice(at + 1, at + 9)) });
  });
  return around;
}
/** Tells what stands above for a power where nothing else has spoken and enough speaks for it, each notation one way in all of the paper. */
function tellRaised(doc, formulas) {
  const powers = new Set();
  for (const { points, isPower, places } of gathered('weighRaised', () => weighRaised(wordsAround(doc)), () => [])) for (const x of places) { highOf(x).points = points; if (isPower) powers.add(x); }
  if (powers.size) for (const x of formulas) if (holds(x.tree, (y) => powers.has(y))) sayAnew(x, () => each([x.tree], (y) => { if (powers.has(y)) highOf(y).upper = false; }));
}

/** |a⟩ is a ket only where a paper speaks of physics: in one on Petri nets a transition. */
const HAS_STATES = /quantum|\bqu[bd]its?\b|\bkets?\b|\bDirac\b|\bHilbert|\bHamiltonian|eigen|superpos|\bspins?\b|photon|fermion|boson|wave.?function|\bBloch\b|\bFock\b|particle/i;
function tellNoKets(formulas, doc) {
  const own = formulas.filter((x) => /\bket\b/.test(x.alt));
  // |0⟩ and |ψ⟩ are states without a word on it
  if (!own.length || formulas.some((x) => /\b(bra|ket ([\d+]|plus|minus|psi|phi|up))\b/.test(x.alt)) || doc.some((x) => HAS_STATES.test(textOf(x)))) return;
  for (const x of own) sayAnew(x, () => each([x.tree], (y) => { if (y.named === 'ket') delete y.named; }));
}

/** Changes the tree of a formula by `change` and says it anew, where its words are still those of its tree. A `change` that finds nothing to change returns false. */
function sayAnew(x, change) {
  const display = !!x.display;
  if (x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, display)) return;
  if (change() === false) return;
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, display);
}

/** Groups of matrices and maps by their names. */
const GROUPS = /^(P?[GS]L|P?S?[OU]|Sp|Aut|Out|Sym|Isom|Diff|Homeo)$/;
/** What the words beside a formula say of its sign: Γ ≤ G "is a discrete subgroup", ⊕ "denotes addition mod 2". */
function tellByWords(x, siblings) {
  if (x.role !== 'Formula' || !x.tree || !x.mathml || x.display) return;
  const kids = x.tree.type === 'mrow' ? x.tree.kids : [x.tree];
  const at = siblings.indexOf(x);
  const beside = (n) => (siblings[n] && siblings[n].role !== 'Formula' ? textOf(siblings[n]) : '');
  const isCapital = (y) => isLetter(stem(y)) && /^\p{Lu}$/u.test(stem(y).text.normalize('NFKC'));
  let sign = null;
  let word = '';
  if (kids.length === 3 && isSign(kids[1], '≤⩽<') && [kids[0], kids[2]].every(isCapital) && (/\bsubgroups?\s*$/i.test(beside(at - 1)) || /^[^.]{0,40}\bsubgroup/i.test(beside(at + 1)))) [sign, word] = [kids[1], 'is a subgroup of'];
  else if (kids.length === 1 && isSign(kids[0], '⊕') && /^\s*\w+\s+(the\s+)?(bitwise\s+)?(addition|sum\s+mod|xor|exclusive)/i.test(beside(at + 1))) [sign, word] = [kids[0], 'circled plus'];
  if (!sign || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, false)) return;
  sign.said = word;
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, false);
}

/** The ⊕ of M_⊕ is the Earth's in a paper that names it. */
function tellEarth(formulas, doc) {
  const below = (x) => { const found = []; each([x.tree], (y) => { if (isSign(lowOf(y), '⊕')) found.push(lowOf(y)); }); return found; };
  const having = formulas.filter((x) => x.mathml.includes('⊕') && below(x).length);
  if (!having.length || !doc.some((x) => /\bEarth\b|\b(?:exo)?planet|\bterrestrial\b/i.test(textOf(x)))) return;
  for (const x of having) {
    if (x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, x.display)) continue;
    for (const sign of below(x)) sign.said = 'Earth';
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
}

/**
 * 1 ^3S_1 is the state of an atom or a nucleus and no cube: the raised number
 * belongs to the letter behind it. So in a paper that has such a letter with
 * nothing before the number, the pattern ^{2S+1}L_J, or a 1 with a power and a
 * J that fits it, as 1 is raised to none.
 */
const ORBITS = 'SPDFGHI';
function tellStates(formulas) {
  const partsAt = (kids, i) => {
    const [k, next] = [kids[i], kids[i + 1]];
    return k?.type === 'msup' && next?.type === 'msub' && next.base.type === 'mi' && next.base.text.length === 1 && (ORBITS + 'L').includes(next.base.text) ? { number: k.base, raised: k.script, letter: next.base.text, low: next.script } : null;
  };
  const isDigits = (x) => x?.type === 'mn' && /^\d{1,2}$/.test(x.text);
  const isSure = (kids, i) => {
    const { number, raised, letter, low } = partsAt(kids, i) || {};
    if (!number) return false;
    const isBare = number.type === 'mrow' && !number.kids.length;
    if (isBare && raised.type === 'mrow') return raised.kids.map((k) => k.text).join('') === '2S+1';
    if (raised.type !== 'mn' || letter === 'L' || [kids[i - 1], kids[i + 2]].some((k) => isSign(k, '+−'))) return false;
    if (isBare) return low.type === 'mn' && /^[1-9]$/.test(raised.text);
    const l = ORBITS.indexOf(letter);
    return number.text === '1' && /^[13]$/.test(raised.text) && isDigits(low) && Math.abs(low.text - l) <= (raised.text - 1) / 2 && (raised.text === '1' || l > 0 || low.text === '1');
  };
  const rows = (x) => { const found = []; each([x.tree], (y) => { if (y.kids) found.push(y.kids); }); return found; };
  if (!formulas.some((x) => rows(x).some((kids) => kids.some((_, i) => isSure(kids, i))))) return;
  for (const x of formulas) {
    const at = rows(x).flatMap((kids) => kids.map((_, i) => ({ kids, i, parts: partsAt(kids, i) }))).filter(({ parts }) => parts && isDigits(parts.number) && parts.letter !== 'L' && parts.raised.type === 'mn' && /^[1-9]$/.test(parts.raised.text));
    if (!at.length || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, x.display)) continue;
    for (const { kids, i } of at.reverse()) kids.splice(i, 1, kids[i].base, { ...kids[i], base: { type: 'mrow', kids: [] }, script: { ...kids[i].script, upper: true } });
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
}

/** Tells the signs or letters `which` finds in a formula as `told` has them, { said } or { mark }. */
function tellEach(formulas, which, told) {
  for (const x of formulas) {
    const all = which(x.tree);
    if (!all.length || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, x.display)) continue;
    for (const y of all) Object.assign(y, told);
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
}
const allIn = (tree, is) => { const found = []; each([tree], (y) => { const z = is(y); if (z) found.push(z); }); return found; };

const RESIDUES = { Legendre: 'the Legendre symbol of', Jacobi: 'the Jacobi symbol of', Kronecker: 'the Kronecker symbol of' };
/** (a/p) of a paper that writes "where (·/p) denotes the Legendre symbol": no fraction, wherever that p stands below. (1/p) alone stays one. */
function tellResidues(formulas, doc) {
  const rowOf = (y) => y.kids.flatMap((k) => (k.type === 'mspace' ? [] : k.type === 'mrow' ? rowOf(k) : [k]));
  /** The brackets of a formula that hold one fraction and nothing else. O(x/p), f(x/p) and (x/p)² are the plain fraction. */
  const symbolsIn = (tree) => {
    const inner = new Set(allIn(tree, (y) => (y.kids || []).filter((k) => k.type === 'mrow')).flat());
    const raised = new Set(allIn(tree, (y) => (SCRIPTED.test(y.type) && y.base?.type === 'mrow' && rowOf(y.base).length === 3 && y.base)));
    return allIn(tree, (y) => (!y.kids || inner.has(y) || raised.has(y) ? [] : rowOf(y).flatMap((open, i, row) => {
      const [before, fraction, close] = [stem(row[i - 1]), row[i + 1], row[i + 2]];
      const isSymbol = isSign(open, '(') && fraction?.type === 'mfrac' && fraction.bar && isSign(close, ')') && before?.type !== 'mi' && !/\p{L}/u.test(before?.text || '') && wordsIn(fraction.top) !== '1';
      return isSymbol ? [{ open, fraction, close }] : [];
    }))).flat();
  };
  const names = new Map();
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    const name = /\b(Legendre|Jacobi|Kronecker)(?:['’]s)?\s+symbol\s*$/.exec(before)?.[1] || /^\s*(?:,?\s*(?:is|be|denotes?|means?|stands? for|for)\s+)?(?:the\s+)?(?:usual\s+)?(Legendre|Jacobi|Kronecker)\s+symbol\b/.exec(after)?.[1];
    if (!name) return;
    const rows = symbolsIn(x.tree);
    if (rows.length === 1 && wordsIn(x.tree).length <= 60) names.set(wordsIn(rows[0].fraction.bottom), name);
  });
  if (!names.size) return;
  for (const x of formulas) {
    const all = symbolsIn(x.tree).filter(({ open, fraction }) => !open.said && names.has(wordsIn(fraction.bottom)));
    if (!all.length || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, x.display)) continue;
    for (const { open, fraction, close } of all) {
      open.said = RESIDUES[names.get(wordsIn(fraction.bottom))];
      fraction.said = `${speech(fraction.top)} over ${speech(fraction.bottom)}`;
      close.said = 'end symbol';
    }
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
}

/** sin⁻¹ x: the inverse sine where the paper speaks of an inverse or an angle and has no arcsin; a cosecant in no paper. */
function tellInverses(formulas, doc) {
  const NAMES = { sin: 'sine', cos: 'cosine', tan: 'tangent', cot: 'cotangent', sinh: 'hyperbolic sine', cosh: 'hyperbolic cosine', tanh: 'hyperbolic tangent' };
  const isInverse = (y) => y.type === 'msup' && !y.said && !!NAMES[y.base?.text] && /^[−-]1$/.test(wordsIn(y.script));
  if (!formulas.some((x) => allIn(x.tree, isInverse).length) || formulas.some((x) => allIn(x.tree, (y) => /^arc(sin|cos|tan|cot)/.test(y.text || '')).length)) return;
  // nobody writes a cotangent as tan⁻¹
  const isSpokenOf = doc.some((x) => /\binver(?:se|ses|t|ts|ted|ting|sion)\b|\bangles?\b/i.test(textOf(x)));
  for (const [name, word] of Object.entries(NAMES)) if (isSpokenOf || /^tanh?$/.test(name)) tellEach(formulas, (tree) => allIn(tree, (y) => isInverse(y) && y.base.text === name && y), { said: `inverse ${word}` });
}

/** Dev_F beside dev_F, Max-ord(I) and max-ord(I): two names that differ in their first letter alone sound the same, so the capital is told; not of a trace, a kernel and their like, which mean the same in either spelling. Im and im are two things, Supp and supp two supports, Arg and arg two arguments. */
function tellCapitals(formulas) {
  // the alg of μ_{alg} is only a label and no other Alg
  const labels = new Set();
  for (const x of formulas) each([x.tree], (y) => { const own = [lowOf(y), highOf(y)].filter(Boolean); if (own.length) each(own, (z) => labels.add(z)); });
  const isName = (y) => y.type === 'mi' && !y.said && !labels.has(y) && /^[A-Za-z][a-z]+(?:-[a-z]+)*$/.test(y.text || '');
  const names = new Set();
  for (const x of formulas) each([x.tree], (y) => { if (isName(y)) names.add(y.text); });
  for (const name of names) if (/^[A-Z]/.test(name) && !/^(Tr|Trace|Ker|Coker|Re|Div|Dim|Codim|Det|Rank|Rk|Span|Id|Deg|Sgn|Sign|Diag|Vol|Max|Min|Sup|Inf|Pr)$/.test(name) && names.has(name.toLowerCase())) tellEach(formulas, (tree) => allIn(tree, (y) => isName(y) && y.text === name && y), { said: `capital ${name}` });
}

/** W^⋆ is no W^∗, the turned one, where a paper has both marks: the rarer one is told by its look. */
function tellStars(formulas) {
  const raised = (signs) => (tree) => allIn(tree, (y) => isSign(highOf(y), signs) && highOf(y));
  const count = (signs) => formulas.reduce((n, x) => n + raised(signs)(x.tree).length, 0);
  const [stars, asterisks] = [count('⋆'), count('∗*')];
  if (!stars || !asterisks) return;
  if (stars < asterisks) tellEach(formulas, raised('⋆'), { mark: 'superscript five-pointed star' });
  else tellEach(formulas, raised('∗*'), { mark: 'superscript asterisk' });
}

/** 3d⁵ 4s², sp² and d⁸ in a paper of orbitals: how many electrons there are in one, and which are mixed. */
function tellOrbitals(formulas, own) {
  if (!own.some((x) => /\borbitals?\b|\bhybridi[sz]|\belectron(?:ic)?\s+configuration|\b(?:valence|open|closed)[-‐\s]shell/i.test(textOf(x)))) return;
  const isShell = (k) => k?.type === 'msup' && k.script.type === 'mn' && /^[spdf]$/.test((k.base.text || '').normalize('NFKC'));
  const rowOf = (y) => (y.kids || [y]).flatMap((k) => (k.type === 'mspace' ? [] : k.type === 'mrow' ? rowOf(k) : [k]));
  tellEach(formulas, (tree) => {
    const row = rowOf(tree);
    const isMixed = row.length < 3 && row.map((k) => (k.base || k).text || '').join('').normalize('NFKC') === 'sp' && /^[23]$/.test(row.at(-1).script?.text || '');
    return row.filter((k, i) => isShell(k) && (row.length === 1 || /^[1-7]$/.test(row[i - 1]?.text || ''))).concat(isMixed ? [row.at(-1)] : []).map(highOf);
  }, { upper: true, mark: undefined });
}

/** Where the bracket that closes at a place of a row begins, or -1. */
function openerOf(row, i) {
  for (let n = i - 1, depth = 0; n >= 0 && i - n < 300; n--) { if (isSign(stem(row[n]), ')')) depth++; else if (isSign(row[n], '(') && !depth--) return n; }
  return -1;
}

/** Text that says what the bars around a letter count: the letters of a word, the sum of a multi-index or a partition, the elements of a set. */
const SIZED = /(?:\bthe\s+orders?|\b(?:lengths?|sizes?|cardinalit(?:y|ies)|weights?|number\s+of\s+(?:elements|letters|symbols|boxes|parts|vertices|nodes)))\s*(?:of\s*|is\s*|be\s*|by\s*|,\s*|\(\s*)?$/i;
const firstLeaf = (y) => (y?.kids?.length ? firstLeaf(y.kids.find((k) => k.type !== 'mspace')) : y?.base ? firstLeaf(y.base) : y);
const HAS_WORDS = /\b(?:alphabets?|free\s+(?:monoid|group)s?|(?:finite|infinite|empty|binary)\s+(?:words?|strings?)|strings?\s+(?:over|of\s+length))\b/i;
/**
 * |α| of a multi-index, |w| of a word, |λ| of a partition and |g| of an element
 * are no absolute values, which MathCAT makes of every small letter between bars.
 */
function tellSizes(formulas, doc) {
  const text = doc.map(textOf).join('\n');
  const isIndexed = /\bmulti[-‐ ]?(?:index|indices|indexes)\b/i.test(text);
  const [hasWords, hasParts] = [HAS_WORDS.test(text), /\bpartitions?\s+of\b|\bYoung\s+(?:diagram|tableau)/i.test(text) && /\bpartitions?\b/i.test(text)];
  /** Each pair of bars that holds letters alone: { bars, held }. */
  const pairsIn = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.flatMap((k, i) => {
    const row = kids.slice(i + 1);
    const to = isSign(k, '|∣') && k.pair && !k.said ? row.findIndex((y) => stem(y)?.pair === k.pair || y.pair === k.pair) : -1;
    const held = to > 0 ? row.slice(0, to).filter((y) => y.type !== 'mspace').flatMap((y) => (y.type === 'mrow' ? y.kids : [y])) : [];
    return held.length && held.every((y) => isLetter(y) && /^\p{Ll}$/u.test(y.text.normalize('NFKC'))) ? [{ bars: [k, stem(row[to])], held: held.map((y) => y.text.normalize('NFKC')) }] : [];
  }));
  const counted = new Set();
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree) return;
    const first = pairsIn(x.tree)[0];
    if (first?.held.length !== 1 || first.bars[0] !== firstLeaf(x.tree)) return;
    const at = siblings.indexOf(x);
    const words = (n) => (siblings[at + n] && siblings[at + n].role !== 'Formula' ? textOf(siblings[at + n]) : '');
    // the length |w|; the order of g is |g|; |s|, the number of its elements
    if (SIZED.test(words(-1)) || (/^\s*(?:is|be|by|as)\s*$/.test(words(-1)) && SIZED.test(words(-3))) || /^\s*(?:,|is|be|denotes?|for)\s+(?:the|its)\s+(?:length|size|order|cardinality|weight|number\s+of)\b/i.test(words(1))) counted.add(first.held[0]);
  });
  if (!isIndexed && !hasWords && !hasParts && !counted.size) return;
  const isGreek = (c) => /^\p{Script=Greek}$/u.test(c);
  const isSize = ({ held }) => held.every((c) => counted.has(c) || (isGreek(c) ? isIndexed || hasParts : hasWords));
  tellEach(formulas, (tree) => pairsIn(tree).filter(isSize).flatMap(({ bars }) => bars), { said: 'vertical bar' });
}

/** h(k − 1) of a width h > 0 that is called nowhere is a product: MathCAT takes every f, g and h for a function. */
function tellFactors(formulas) {
  const [numbers, called] = [new Set(), new Set()];
  const isOne = (k) => isLetter(k) && /^[fgh]$/.test(k.text.normalize('NFKC'));
  /** The bracket behind a letter, and what it holds. */
  const callAt = (row, i) => {
    const next = row[i + 1];
    if (next?.type === 'mrow' && isSign(next.kids[0], '(')) return { open: next.kids[0], held: next.kids.slice(1, -1).flatMap((y) => (y.type === 'mrow' ? y.kids : [y])) };
    const to = isSign(next, '(') ? row.findIndex((y, n) => n > i && isSign(stem(y), ')')) : -1;
    return to > 0 ? { open: next, held: row.slice(i + 2, to).flatMap((y) => (y.type === 'mrow' ? y.kids : [y])) } : null;
  };
  const rows = (tree) => rowsOf(tree).map(({ kids }) => kids.filter((k) => k.type !== 'mspace'));
  for (const x of formulas) for (const row of rows(x.tree)) row.forEach((k, i) => {
    if (!isOne(stem(k))) return;
    const [name, next, after] = [stem(k).text, row[i + 1], row[i + 2]];
    if (isSign(next, '→⟶≈') || (isSign(next, '<>≤≥⩽⩾=≪≫') && after?.type === 'mn' && !row[i + 3])) numbers.add(name);
    const call = callAt(row, i);
    if (k !== stem(k) || isSign(next, ':∶∘') || isSign(row[i - 1], '∘') || (call && !call.held.some((y) => isSign(y, '+−-')))) called.add(name);
  });
  const products = [...numbers].filter((name) => !called.has(name));
  if (products.length) tellEach(formulas, (tree) => rows(tree).flatMap((row) => row.flatMap((k, i) => (isOne(k) && products.includes(k.text) ? [callAt(row, i)?.open].filter(Boolean) : []))), { isCutOff: true });
}

/**
 * (f_1 + f_2)(x_0), (Df)(a + b), (f^{−1})(y) and (u · ∇)u are called, where
 * MathCAT says "times" between two brackets: the first holds a function, whose
 * letter is f, g, h or one the paper calls with a single letter.
 */
function tellPairsOfBrackets(formulas) {
  const rows = (tree) => rowsOf(tree).map(({ kids }) => kids.filter((k) => k.type !== 'mspace'));
  const called = new Set();
  for (const x of formulas) for (const row of rows(x.tree)) row.forEach((k, i) => { if (isLetter(stem(k)) && isSign(row[i + 1], '(') && isLetter(stem(row[i + 2])) && isSign(stem(row[i + 3]), ')')) called.add(stem(k).text); });
  const isFunction = (k) => isLetter(stem(k)) && (called.has(stem(k).text) || /^[fghφϕψ]$/.test(stem(k).text.normalize('NFKC')));
  tellEach(formulas, (tree) => rows(tree).flatMap((row) => row.flatMap((k, i) => {
    const next = row[i + 1];
    const from = isSign(k, ')') && next && !next.isCutOff ? openerOf(row, i) : -1;
    if (from < 0) return [];
    const held = row.slice(from + 1, i);
    // (u · ∇)u: what is done to the u
    if (/^[∇∂]$/.test(held.at(-1)?.text || '') && isLetter(stem(next))) return [next];
    // (1 + f(x))(a + b): a value is a number
    const isCalled = held.length < 8 && held.some(isFunction) && !held.some((y) => y.type === 'mn' || isSign(y, '(|∣/'));
    const to = isCalled && isSign(next, '(') ? row.findIndex((y, n) => n > i && isSign(stem(y), ')')) : -1;
    const inner = to < 0 ? [] : row.slice(i + 2, to);
    // (12)(34), one cycle behind the other
    if (isSign(next, '(') && held.length && [...held, row[i + 2]].every((y) => y?.type === 'mn') && isSign(stem(row[i + 3]), ')')) return [next];
    // one letter is "of" that letter for MathCAT too, but not behind a power
    return !inner.length || (inner.length === 1 && isLetter(inner[0]) && !(held.length === 1 && highOf(held[0]))) ? [] : [next];
  // around one thing MathCAT would leave the brackets out
  })), { isCutOff: true, plainly: true });
}

/** 𝒟: a set of data, which nobody turns. */
const SCRIPT_LETTER = /^[\u{1d49c}-\u{1d4b5}\u{1d4d0}-\u{1d4e9}ℬℰℱℋℐℒℳℛ]$/u;
/**
 * x^T beside x^S is that of the teacher, the treated or the target, and x^T beside
 * x^{T−1} the last of T: a name or a number, and nothing turned. With a real ⊤ in
 * the paper, W_Q^T beside W_K^C and W_K^H, no T of it turns anything.
 */
function tellBranches(formulas) {
  const raised = (tree, is) => allIn(tree, (y) => isLetter(stem(y)) && is(highOf(y), y) && y);
  const isTurn = (high) => high?.mark === 'transpose' && /^T$/.test((high.text || '').normalize('NFKC'));
  if (!formulas.some((x) => raised(x.tree, isTurn).length)) return;
  const names = new Map();
  const labelled = new Set();
  for (const x of formulas) for (const y of raised(x.tree, (high) => !!high)) {
    const [name, above] = [stem(y).text, wordsIn(highOf(y)).normalize('NFKC')];
    if (isLetter(highOf(y)) && /^[A-Z]$/.test(above)) names.set(name, (names.get(name) || new Set()).add(above));
    if (/^T[+−-]1$|^[01][:∶]T$/.test(above)) labelled.add(name);
  }
  const hasTurn = formulas.some((x) => allIn(x.tree, (y) => isSign(highOf(y), '⊤⊺') && y).length);
  const isBranch = [...names.values()].some((above) => above.has('T') && above.size > 2) && hasTurn;
  // A^H is turned as A^T is
  for (const [name, above] of names) if (above.has('T') && [...above].some((c) => !/^[TH]$/.test(c))) labelled.add(name);
  if (isBranch || labelled.size) tellEach(formulas, (tree) => raised(tree, (high, y) => isTurn(high) && (isBranch || labelled.has(stem(y).text) || SCRIPT_LETTER.test(stem(y).text))).map(highOf), { mark: undefined, upper: true });
}

/** (Δu)^⊤ is the tangential part of a vector, where a paper speaks of tangents, and of no transpose and no matrix. */
function tellTangents(formulas, doc) {
  const raised = (tree) => allIn(tree, (y) => isSign(highOf(y), '⊤') && highOf(y));
  // UΣV^⊤, [x, y]^⊤, J_F^⊤ v
  const turns = (tree) => allIn(tree, (y) => (y.kids || []).filter((k) => k.type !== 'mspace').some((k, i, all) => isSign(highOf(k), '⊤') && (isSign(all[i - 1], ']') || isSign(k.base, ']') || /^\p{Lu}$/u.test((stem(k)?.text || '').normalize('NFKC')) && [all[i - 1], all[i + 1]].some((z) => isLetter(stem(z))))) && y).length;
  if (!formulas.some((x) => raised(x.tree).length)) return;
  const text = doc.map(textOf).join('\n');
  // X = X^⊤ + X^⊥: the two parts of a vector, and so is every ⊤ of the paper
  const isSplit = (tree) => allIn(tree, (y) => (y.kids || []).filter((k) => k.type !== 'mspace').some((k, i, all) => /^[⊤⊥]$/.test(highOf(k)?.text || '') && isSign(all[i + 1], '+') && /^[⊤⊥]$/.test(highOf(all[i + 2])?.text || '') && highOf(k).text !== highOf(all[i + 2]).text && speech(k.base) === speech(all[i + 2].base)) && y).length;
  if (formulas.some((x) => isSplit(x.tree))) { tellEach(formulas, raised, { mark: /\btangent/i.test(text) ? 'tangential' : 'superscript top' }); return; }
  if (formulas.some((x) => turns(x.tree))) return;
  if (/\btangential|\btangent (?:parts?|components?|projections?)\b/i.test(text) && !/\btranspos|\bmatri(?:x|ces)\b|\bJacobian|\blinear map/i.test(text)) tellEach(formulas, raised, { mark: 'tangential' });
}

/** ᵗA is the transpose of A in a paper that has the word; elsewhere, as in ᵗ∇, a connection for each time t, it stands where it stands. */
function tellTimes(formulas, own) {
  const isLeft = (y) => y?.type === 'msup' && y.base?.type === 'mrow' && !y.base.kids.length;
  const ofTime = (tree) => allIn(tree, (y) => isLeft(y) && /^[tT]$/.test(y.script.text?.normalize('NFKC') || '') && !y.isPlaced && y);
  const having = formulas.filter((x) => ofTime(x.tree).length);
  const isTold = own.some((x) => /\b(?:the|its|their|matrix|conjugate|a)\s+transpose\b|\btransposes?\s+(?:of|matri|map|operator)|\btransposed\b|\btranspos(?:ée?s?|ition of|ta|ierte)|\btransponiert/i.test(textOf(x)));
  if (isTold) tellTransposes(formulas, having.length > 0);
  if (!having.length || isTold) return;
  tellEach(having, ofTime, { isPlaced: true });
}
/** ∇ {}_A F in a paper that has {}_A F also by itself: the index is that of the F there too. */
function tellLeftIndices(formulas) {
  const isOne = (y) => /^msu[bp]$/.test(y?.type);
  const isLeft = (y) => isOne(y) && y.base?.type === 'mrow' && !y.base.kids.length;
  const named = (y, next) => (isLetter(stem(next)) ? `${y.type} ${wordsIn(y.script)} ${stem(next).text}` : '');
  // cos(t) {}_3G_2(u; v; t): a number below a bracket belongs to the function behind it, whose arguments have a semicolon
  const isOfSeries = (k, i, kids) => k.type === 'msub' && (isSign(k.base, ')') || (!!k.script.isApart && isLetter(stem(k.base)))) && k.script.type === 'mn' && kids[i + 1]?.type === 'msub' && isCapital(kids[i + 1].base) && kids[i + 1].script.type === 'mn' && (isSign(kids[i + 2], '(') || !!kids[i + 2]?.fenced) && flat(kids.slice(i + 2)).some((y) => isSign(y, ';'));
  for (const x of formulas) if (/<msub>.*;<\/mo>/.test(x.mathml || '')) {
    const found = allIn(x.tree, (row) => row.kids?.some(isOfSeries) && row);
    if (found.length) sayAnew(x, () => { for (const row of found) row.kids = row.kids.flatMap((k, i, kids) => (isOfSeries(k, i, kids) ? [k.base, { ...k, base: { type: 'mrow', kids: [] }, isPlaced: true }] : [k])); });
  }
  const known = new Set(formulas.flatMap((x) => rowsOf(x.tree).flatMap(({ kids }) => kids.map((k, i) => (isLeft(k) ? named(k, kids[i + 1]) : '')))));
  known.delete('');
  if (!known.size) return;
  // d{}^{2n}x goes over 2n variables, also where a ^{2n}x stands
  const isOfNext = (k, i, kids) => isOne(k) && !!k.script.isApart && !(k.base.text?.normalize('NFKC') === 'd' && !/^[tT]$/.test(wordsIn(k.script).normalize('NFKC'))) && known.has(named(k, kids[i + 1]));
  for (const x of formulas) {
    const found = allIn(x.tree, (row) => row.kids?.some(isOfNext) && row);
    if (found.length) sayAnew(x, () => { for (const row of found) row.kids = row.kids.flatMap((k, i, kids) => (isOfNext(k, i, kids) ? [k.base, { ...k, base: { type: 'mrow', kids: [] }, isPlaced: !/^[tT]$/.test(wordsIn(k.script).normalize('NFKC')) }] : [k])); });
  }
}
/** F^T F and F F^T, also where T is the end of time: of a matrix beside itself one is transposed. */
function tellTransposedBesideItself(formulas) {
  const isCapital = (y) => isLetter(y) && (/^\p{Lu}$/u.test(y.text.normalize('NFKC')) || /^[\u{1d41a}-\u{1d433}\u{1d482}-\u{1d49b}]$/u.test(y.text));
  const isOf = (y) => /^msu(p|bsup)$/.test(y?.type) && isCapital(y.base) && highOf(y)?.type === 'mi' && highOf(y).text.normalize('NFKC') === 'T' && !highOf(y).mark;
  const isSame = (y, x) => !!y && !highOf(y) && isCapital(stem(y)) && stem(y).text === x.base.text && wordsIn(lowOf(y)) === wordsIn(lowOf(x));
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => {
    const row = kids.filter((k) => k.type !== 'mspace' && !/^[\u2061-\u2064]$/.test(k.text || ''));
    return row.filter((k, i) => isOf(k) && (isSame(row[i + 1], k) || isSame(row[i - 1], k))).map(highOf);
  }), { mark: 'transpose', upper: undefined });
}
/** (2, 0)^t and f^t in a paper with ᵗh: the column, and no power of t as e^t is. */
function tellTransposes(formulas, isLeftToo) {
  const isT = (y) => /^[tT]$/.test(highOf(y)?.text?.normalize('NFKC') || '') && !highOf(y).mark;
  const isBracket = (k) => isSign(k.base, ')]') || (!!k.base?.fenced && isSign(k.base.kids.at(-1), ')]'));
  /** Whether the brackets that end at `i` hold the entries of a row, (2, 0). */
  const isRow = (kids, i) => {
    if (kids[i].base.fenced) return kids[i].base.kids.some((k) => isSign(k, ','));
    let depth = 0;
    for (let n = i - 1; n >= 0 && i - n < WIDEST; n--) {
      if (isSign(kids[n], ')]') || isSign(kids[n].base, ')]')) depth++;
      else if (isSign(kids[n], '([') && --depth < 0) return false;
      else if (!depth && isSign(kids[n], ',')) return true;
    }
    return false;
  };
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => {
    const turned = kids.filter((k, i) => isBracket(k) && isT(k) && isRow(kids, i));
    // (a, b)^t = (∑ …)^t
    return (turned.length ? kids.filter((k) => isBracket(k) && isT(k)) : []).map(highOf);
  }), { mark: 'transpose', upper: undefined });
  if (isLeftToo) tellEach(formulas, (tree) => allIn(tree, (y) => isLetter(stem(y)) && !/^[eℝℂℤℚℕ]$/.test(stem(y).text.normalize('NFKC') === 'e' ? 'e' : stem(y).text) && isT(y) && highOf(y).upper !== true && highOf(y)), { upper: true });
}

/** 𝒫ic typed as a script capital and letters: the name of a functor and no product. */
function tellScriptNames(formulas) {
  const NAMED = /^(Pic|Hom|Ext|Tor|End|Aut|Iso|Isom|Spec|Proj|Div|Der|Sym|Map|Fun|Coh|Mod|Bun|Hilb|Quot|Gr|Top|Set|Cat|Grp|Vect|Rep|Obj|Mor|Nat|Alg|Sch|Sh)$/;
  const letter = (k) => (k?.type === 'mi' && !k.said && /^\p{L}$/u.test(k.text) ? k.text.normalize('NFKC') : '');
  const runs = (tree) => {
    const found = [];
    each([tree], (y) => (y.kids || []).forEach((k, i) => {
      if (!/^[\u{1d49c}-\u{1d4cf}\u{1d4d0}-\u{1d503}ℬℰℱℋℐℒℳℛ]$/u.test(k.text || '') || !/^\p{Lu}$/u.test(letter(k))) return;
      let name = letter(k);
      for (let n = i + 1; n < y.kids.length; n++) {
        const [next, isLast] = SCRIPTED.test(y.kids[n].type) ? [y.kids[n].base, true] : [y.kids[n], false];
        if (!/^[a-z]$/.test(letter(next)) || !/^[a-z]$/.test(next.text)) return;
        name += letter(next);
        if (NAMED.test(name) && (isLast || !/^[a-z]$/.test(letter(SCRIPTED.test(y.kids[n + 1]?.type) ? y.kids[n + 1].base : y.kids[n + 1])))) { found.push({ row: y, from: i, to: n, name }); return; }
        if (isLast) return;
      }
    }));
    return found;
  };
  // \mathcal{H}om, the sheaf, in a paper that has Hom, the group, too
  const plainNames = new Set(formulas.flatMap((x) => allIn(x.tree, (y) => y.type === 'mi' && NAMED.test(y.text) && y).map((y) => y.text)));
  for (const x of formulas) {
    if (!runs(x.tree).length) continue;
    sayAnew(x, () => { for (const { row, from, to, name } of runs(x.tree).reverse()) { const last = row.kids[to]; const whole = { type: 'mi', text: plainNames.has(name) ? row.kids[from].text + name.slice(1) : name, upright: true }; if (SCRIPTED.test(last.type)) last.base = whole; row.kids.splice(from, to - from + 1, SCRIPTED.test(last.type) ? last : whole); } });
  }
}

/** ((n k)) in a paper on multisets: how often k things are taken of n where each may be taken again. */
function tellMultisets(formulas, own) {
  const pressed = (tree) => allIn(tree, (y) => isBinomial(y) && y.kids[0].text === '((' && y);
  const having = formulas.filter((x) => pressed(x.tree).length);
  const isOnMultisets = () => own.some((x) => /\bmulti-?\s?(?:sets?|choose)\b|\bwith repetitions?\b/i.test(textOf(x)));
  if (having.length && isOnMultisets()) tellEach(having, pressed, { chooses: 'multichoose' });
  // (\kern-0.4em\binom{n}{k}\kern-0.4em): the outer brackets are the second ones of the sign, and hold nothing else
  const isHeld = (kids, i) => isBinomial(kids[i]) && kids[i].kids[0].text === '(' && isSign(kids[i - 1], '(') && isSign(kids[i + 1], ')');
  // f(\binom{n}{k}) is what f makes of a number
  const isOfOne = (k) => !!k && (isLetter(stem(k)) || stem(k)?.type === 'mi' || isSign(stem(k), ')]}'));
  const doubles = (tree) => {
    const found = [];
    const visit = (y, last) => {
      const kids = y.kids || [];
      kids.forEach((k, i) => { if (isHeld(kids, i) && !isOfOne(kids[i - 2] || last)) found.push({ y, k }); });
      for (const part of partsOf(y)) visit(part, kids.includes(part) ? kids[kids.indexOf(part) - 1] || last : null);
    };
    visit(tree, null);
    return found;
  };
  const doubled = formulas.filter((x) => doubles(x.tree).length);
  if (doubled.length && isOnMultisets()) for (const x of doubled) sayAnew(x, () => { for (const { y, k } of doubles(x.tree)) { const [open, ratio, close] = k.kids; y.kids.splice(y.kids.indexOf(k) - 1, 3, { ...k, chooses: 'multichoose', kids: [{ ...open, text: '((' }, ratio, { ...close, text: '))' }] }); if (y.kids.length === 1) y.fenced = false; } return true; });
}

/** (x α) typed as a binomial for the pair of a vector and a form: nobody chooses anything from [x, y], and no number of choices is in a set but one of numbers. */
function tellColumns(formulas) {
  const having = formulas.filter((x) => allIn(x.tree, isColumn).length);
  if (!having.length || !havePairs(having)) return false;
  for (const x of having) sayAnew(x, () => setColumns(x.tree));
  return true;
}
const isColumn = (y) => isBinomial(y) && y.kids[0].text === '(' && y;
function havePairs(having) {
  const isBracket = (part) => (part?.kids || []).some((k, i, kids) => isSign(k, '[') && kids.slice(i + 1).some((y) => isSign(y, ',')));
  const isInSet = (kids, i) => isSign(kids[i + 1], '∈') && !/^[ℕℤℚℝℂ𝔽]$/u.test(stem(kids[i + 2])?.text || '');
  return having.some((x) => allIn(x.tree, isColumn).some((y) => [y.kids[1].top, y.kids[1].bottom].some(isBracket)) || allIn(x.tree, (y) => !!y.kids?.some((k, i) => isColumn(k) && isInSet(y.kids, i))).length > 0);
}
/** Makes tables of the pairs of a formula; whether there were any. */
function setColumns(tree) {
  const found = allIn(tree, (y) => isColumn(y) && ![y.kids[1].top, y.kids[1].bottom].some((part) => part?.type === 'mn') && y);
  for (const y of found) { const { top, bottom } = y.kids[1]; y.kids[1] = { type: 'mtable', rows: [[top], [bottom]] }; delete y.isRaised; }
  return found.length > 0;
}

/** A ∥ B has one word in a paper: "is parallel to" where it speaks of parallels, and between brackets, in a divergence D(p ∥ q) or [a ∥ b], always the name of the sign. */
function tellParallels(formulas, says) {
  const ones = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.flatMap((k, i) => (isSign(k, '∥‖') && !k.pair && !k.fence && kids[i - 1] && kids[i + 1] && /^(is parallel to|parallel sign|double vertical bar)$/.test(k.said || '') ? [{ k, isHeld: isHeld(kids, i) }] : [])));
  const isHeld = (kids, i) => { for (let n = i - 1, depth = 0; n >= 0 && i - n < WIDEST; n--) { if (/^[)\]}]$/.test(signOf(kids[n]) || '')) depth++; else if (isSign(kids[n], '([{') && depth-- === 0) return true; } return false; };
  const having = formulas.filter((x) => /[∥‖]/.test(x.mathml || '') && ones(x.tree).length);
  const words = new Set(having.flatMap((x) => ones(x.tree).map(({ k }) => k.said)));
  if (words.size < 2) return;
  const word = says('isParallel') ? 'is parallel to' : 'double vertical bar';
  for (const x of having) sayAnew(x, () => { let isTold = false; for (const { k, isHeld: held } of ones(x.tree)) if (k.said !== word && !(held && word === 'is parallel to')) { k.said = word; isTold = true; } return isTold; });
}

/** χ(−) beside χ(+), and (0, +, −) or {1, −} in a paper that has + as a name and puts nothing for the −: the minus sign. −⊗M, F(−, X) and [−, −] have places. */
function tellSigns(formulas) {
  const isAlone = (kids, i) => [kids[i - 1], kids[i + 1]].every((k, n) => !k || isSign(k, n ? ')]},;' : '([{,;') || (n && /^[)\]}]$/.test(signOf(k) || '')));
  const called = new Set();
  let [isName, isPlace] = [false, false];
  // (e, +) and (e, −): the ends of one and the same thing
  const isEnd = (kids, i) => isSign(kids[i - 1], ',') && isSign(kids[i + 1], ')') && isLetter(stem(kids[i - 2])) && isSign(kids[i - 3], '(') && !isLetter(stem(kids[i - 4]));
  const ends = new Set();
  const having = formulas.filter((x) => /[+−-]/.test(x.mathml || ''));
  for (const x of having) for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => {
    // (ℤ, +) has an addition, {+, −} two names
    if (isSign(k, '+') && kids.length > 1 && isAlone(kids, i)) { const isCalled = isSign(kids[i - 1], '(') && isLetter(stem(kids[i - 2])); if (isCalled) called.add(stem(kids[i - 2]).text); if (isCalled || [i - 2, i + 2].some((n) => isSign(kids[n], '−-') && isAlone(kids, n))) isName = true; }
    if (isSign(k, '+') && isEnd(kids, i)) ends.add(stem(kids[i - 2]).text);
    if (isSign(k, '−-') && k.said === 'dash' && !isEnd(kids, i) && (!isAlone(kids, i) || [kids[i - 2], kids[i + 2]].some((y, n) => isSign(kids[i - 1 + 2 * n], ',') && isLetter(stem(y))))) isPlace = true;
  });
  if (!isName && !ends.size) return;
  const dashes = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '−-') && k.said === 'dash' && isAlone(kids, i) && ((isEnd(kids, i) && ends.has(stem(kids[i - 2]).text)) || isName) && (!isPlace || (isEnd(kids, i) && ends.has(stem(kids[i - 2]).text)) || (isSign(kids[i - 1], '(') && called.has(stem(kids[i - 2])?.text)))));
  for (const x of having) if (dashes(x.tree).length) sayAnew(x, () => { for (const k of dashes(x.tree)) delete k.said; return true; });
}

/** a ≤ ∫ α∧β ≤ b: of two forms, whatever is compared around them. A letter is a form where it has its d, stands in Λ^k or is met by another elsewhere. */
function tellWedges(formulas, facts) {
  if (facts.isOfLogic) return;
  const having = formulas.filter((x) => (x.mathml || '').includes('∧'));
  if (!having.length) return;
  const forms = new Set();
  const add = (k) => { if (isLetter(stem(k))) forms.add(stem(k).text); };
  for (const x of formulas) for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => {
    if (isLetter(k) && k.text.normalize('NFKC') === 'd' && !highOf(k) && /^[α-ω]$/.test(stem(kids[i + 1])?.text?.normalize('NFKC') || '') && !isSign(kids[i - 1], '/') && facts.isOnForms) add(kids[i + 1]);
    if (isSign(k, '∈') && /^[ΛΩ]$/.test(stem(kids[i + 1])?.text?.normalize('NFKC') || '') && highOf(kids[i + 1])) add(kids[i - 1]);
    if (facts.isOnForms && isSign(k, '∧') && k.said === 'wedge') for (const y of [kids[i - 1], kids[i + 1]]) add(y);
  });
  const wedges = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '∧') && !k.said && [[-1, 0], [1, 1]].every(([step, n]) => { const y = isLetter(kids[i + step]) && n && kids[i + 1].text.normalize('NFKC') === 'd' ? kids[i + 2] : kids[i + step]; return isLetter(stem(y)) && (forms.has(stem(y).text) || isUnderIntegral(kids, i)); })));
  for (const x of having) if (wedges(x.tree).length) sayAnew(x, () => { for (const k of wedges(x.tree)) k.said = 'wedge'; return true; });
}
/** Whether an ∫ stands before the place `i` with no relation between. */
function isUnderIntegral(kids, i) {
  for (let n = i - 1; n >= 0 && i - n < WIDEST; n--) { if (/^[∫∬∭∮]$/.test(signOf(kids[n]) || kids[n].text || '')) return true; if (isSign(kids[n], '=<>≤≥⩽⩾≠≔')) return false; }
  return false;
}

/** Hom_{∞-hotop} is a name with a hyphen, and the − of ι_− the place for what the paper puts there: ι_x is there too, no ι_+, and [−, −] has places. */
function tellHyphens(formulas, facts) {
  const lone = (x) => { const low = lowOf(x); return low && (low.type === 'mrow' && low.kids.length === 1 ? low.kids[0] : low); };
  const isBetweenTwo = (low) => { const kids = (low?.kids || []).filter((k) => k.type !== 'mspace'); return kids.length === 3 && isSign(kids[1], '−-') && !kids[1].said && [kids[0], kids[2]].every((k) => isLetter(stem(k)) && /^\p{Lu}$/u.test(stem(k).text.normalize('NFKC'))) && kids[1]; };
  const minus = (tree) => [
    ...rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '−-') && !k.said && kids[i - 1]?.text === '∞' && kids[i + 1]?.type === 'mi' && kids[i + 1].upright && !kids[i + 1].operator && kids[i + 1].text.length > 2)),
    // Hom_{X−X}: nobody takes a thing from itself
    ...rowsOf(tree).flatMap(({ kids }) => (kids.length === 3 && isSign(kids[1], '−-') && !kids[1].said && isLetter(kids[0]) && isLetter(kids[2]) && kids[0].text === kids[2].text && /^\p{Lu}$/u.test(kids[0].text.normalize('NFKC')) ? [kids[1]] : [])),
    // Hom_{X−Y_A}, of what X works on from the left and Y from the right
    ...allIn(tree, (y) => /^(?:Hom|End|Fun|Aut|Ext|Bim|Mod|BMod)$/.test(stem(y)?.text || '') && isBetweenTwo(lowOf(y))),
    // {nice E_1−algebras in 𝒞}
    ...rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '−-') && !k.said && i && /^m(?:text|i)$/.test(kids[i + 1]?.type) && OF_KIND.test(kids[i + 1].text || ''))),
    ...allIn(tree, (y) => facts.hasDashes && isLetter(stem(y)) && isSign(lone(y), '−-') && !lone(y).said && isFilled(stem(y).text) && lone(y)),
  ];
  const lows = new Map();
  if (facts.hasDashes) for (const x of formulas) each([x.tree], (y) => { if (lone(y) && isLetter(stem(y))) { const name = stem(y).text; if (!lows.has(name)) lows.set(name, new Set()); lows.get(name).add(isLetter(stem(lone(y))) ? 'letter' : lone(y).text || ''); } if (highOf(y) && isLetter(stem(y)) && isSign(highOf(y), '+−-±')) lows.set(stem(y).text, new Set(['+'])); });
  const isFilled = (name) => { const all = lows.get(name); return !!all && all.has('letter') && !['+', '±', '0'].some((c) => all.has(c)); };
  for (const x of formulas) if (/[−-]/.test(x.mathml || '') && minus(x.tree).length) sayAnew(x, () => { for (const k of minus(x.tree)) k.said = 'dash'; return true; });
}

/** Re(z), Im(z) and σ = id with their letters left in italics: names where the paper speaks of the parts of complex numbers and of what leaves all as it is, or shows it. */
function tellTypedNames(formulas, own) {
  const isPlain = (k, text) => k?.type === 'mi' && k.text === text && !k.upright && !k.said;
  const says = (is) => own.some((x) => is.test(textOf(x)));
  const pairs = (name, isEnd) => (tree) => rowsOf(tree).flatMap(({ kids }) => kids.flatMap((k, i) => (isPlain(k, name[0]) && isPlain(kids[i + 1], name[1]) && isEnd(kids, i) ? [{ kids, i }] : [])));
  const join = (name, isEnd) => {
    const found = pairs(name, isEnd);
    for (const x of formulas) if (found(x.tree).length) sayAnew(x, () => { for (const { kids, i } of found(x.tree)) { const second = kids[i + 1]; const without = (y) => { if (y.kids) y.kids = y.kids.filter((k) => k !== second); partsOf(y).forEach(without); }; without(x.tree); Object.assign(kids[i], { text: name, upright: true, operator: name !== 'id' }); delete kids[i].face; } });
  };
  const opens = (kids, i) => isSign(kids[i + 2], '([{');
  if (formulas.some((x) => ['Re', 'Im'].some((name) => pairs(name, opens)(x.tree).length))) {
    const isTyped = formulas.some((x) => allIn(x.tree, (y) => (y.type === 'mi' && y.upright && /^(Re|Im)$/.test(y.text)) || /^the (real|imaginary) part of$/.test(y.isPartOf || '')).length);
    if ((isTyped || says(/\b(?:real|imaginary)\s+(?:and\s+imaginary\s+)?parts?\b/i)) && !says(/\bReynolds\b/)) {
      // R e(t): the paper has e(t) without an R too
      const isApart = ([first, second]) => formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isPlain(k, second) && isSign(kids[i + 1], '(') && !isPlain(kids[i - 1], first))));
      for (const name of ['Re', 'Im']) if (!isApart(name)) join(name, opens);
    }
  }
  // σ = id, but not the place n = id
  const isMap = (k) => isSign(k, ')') || /^[α-ωΑ-ΩfghstuFGHST]$/u.test((stem(k)?.text || '').normalize('NFKC'));
  const isWhole = (kids, i) => isSign(kids[i - 1], '=≔≠') && isMap(kids[i - 2]) && (!kids[i + 2] || isSign(kids[i + 2], ',.;)|∣'));
  if (formulas.some((x) => pairs('id', isWhole)(x.tree).length) && (says(/\bidentit(?:y|ies)\b/i) || formulas.some((x) => rowsOf(x.tree).some(({ kids }) => isSign(kids[1], '=') && isSign(kids[2], '(') && [3, 5].every((n) => kids[n]?.type === 'mn') && isSign(kids[4], ',') && lowOf(kids[0]))))) join('id', isWhole);
  // Id_X, M_n = Id and π × id: in a row that begins or goes on from a sign of maps, and ends or goes on so
  const isEdge = (k) => !k || isSign(k, '=≔≠≃≅∘×⊗⊕,;()[]{}|∣+−-.');
  const identities = (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.flatMap((k, i) => {
      const last = stem(kids[i + 1]);
      const isName = (isPlain(k, 'I') || (isPlain(k, 'i') && [kids[i - 1], kids[i + 2]].some((y) => isSign(y, '∘×⊗')))) && isPlain(last, 'd') && !(highOf(kids[i + 1])?.type === 'mn');
      return isName && isEdge(kids[i - 1]) && isEdge(stem(kids[i + 2])) ? [{ first: k, last }] : [];
    });
  });
  if (formulas.some((x) => identities(x.tree).length) && says(/\bidentit(?:y|ies)\b/i)) {
    for (const x of formulas) if (identities(x.tree).length) sayAnew(x, () => {
      for (const { first, last } of identities(x.tree)) {
        const without = (y) => { if (y.kids) y.kids = y.kids.filter((k) => k !== first); partsOf(y).forEach(without); };
        without(x.tree);
        Object.assign(last, { text: `${first.text}d`, upright: true });
        delete last.face;
      }
    });
  }
}

/**
 * r = ηr with an upright r and a slanted one: two quantities, of which the
 * first is told "upright" wherever it stands. An upright letter that stands
 * for itself somewhere, in [T, 2T], is no unit behind a number either.
 */
function tellUprights(formulas) {
  const isUpright = (y) => isLetter(y) && y.upright && !y.said && /^[A-Za-z]$/.test(y.text);
  const isSlanted = (y) => isLetter(y) && !y.upright && /^[A-Za-z]$/.test(y.text.normalize('NFKC'));
  const [defined, free] = [new Set(), new Set()];
  for (const x of formulas) {
    if (!x.mathml.includes('mathvariant="normal"')) continue;
    for (const { kids } of rowsOf(x.tree)) {
      const row = kids.filter((k) => k.type !== 'mspace');
      row.forEach((k, i) => {
        const letter = stem(k);
        if (!isUpright(letter)) return;
        if ((!i || isSign(row[i - 1], ',;')) && isSign(row[i + 1], '=') && !/^[deij]$/.test(letter.text)) {
          for (let n = i + 2; n < row.length && !isSign(row[n], ',;='); n++) if (allIn(row[n], (y) => isSlanted(y) && y.text.normalize('NFKC') === letter.text).length) defined.add(letter.text);
        }
        if (row.length > 2 && k === letter && (!i || isSign(row[i - 1], '([,=+−')) && isSign(row[i + 1], ')],=+−∈<>≤≥')) free.add(letter.text);
      });
    }
  }
  const nameOf = (letter) => `${/[A-Z]/.test(letter) ? 'capital ' : ''}${letter}`;
  for (const letter of defined) tellEach(formulas, (tree) => allIn(tree, (y) => isUpright(y) && y.text === letter && y), { said: `upright ${nameOf(letter)}`, isUnit: false });
  // without a word of its own MathCAT hears 2T as teslas and 2t as tons
  const counted = (letter) => (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => k.text === letter && isUpright(k) && !k.parted && kids[i - 1]?.type === 'mn'));
  for (const letter of free) if (!defined.has(letter)) tellEach(formulas, counted(letter), { said: nameOf(letter), isUnit: false });
}

/**
 * y_j^T of the teacher T, in a paper with D_T and λ_T: what stands above is
 * told for what it is where the letter is multiplied with nothing anywhere, as
 * a transposed vector would be.
 */
function tellRaisedLabels(formulas) {
  const isT = (y) => isLetter(y) && y.text.normalize('NFKC') === 'T';
  const below = new Set(formulas.flatMap((x) => allIn(x.tree, (y) => /^m(sub|subsup)$/.test(y.type) && isT(lowOf(y)) && isLetter(stem(y)) && y).map((y) => stem(y).text)));
  if (below.size < 2) return;
  const isRaised = (y) => y?.type === 'msubsup' && isLetter(y.low) && isLetter(y.base) && isT(y.high) && y.high.mark === 'transpose';
  const [free, multiplied] = [new Set(), new Set()];
  const isApart = (k) => !k || k.type === 'mtext' || (stem(k)?.type === 'mo' && !/^[·⋅×∗*⊗(⟨[]$/.test(stem(k).text));
  for (const x of formulas) for (const { kids } of rowsOf(x.tree)) {
    const row = kids.filter((k) => k.type !== 'mspace');
    row.forEach((k, i) => { if (isRaised(k)) (isApart(row[i + 1]) && (isApart(row[i - 1]) || isSign(row[i - 1], '([{⟨')) ? free : multiplied).add(k.base.text); });
  }
  for (const letter of free) if (!multiplied.has(letter)) tellEach(formulas, (tree) => allIn(tree, (y) => isRaised(y) && y.base.text === letter && y.high), { mark: undefined, upper: true });
}


/** ι_{−}σ in a paper with [−, −], where the same letter has no + below it anywhere: the place of an argument, which ends before the σ. */
function tellSlotsBelow(formulas) {
  const low = (y) => { const z = lowOf(y); const one = z?.type === 'mrow' && z.kids.length === 1 ? z.kids[0] : z; return one?.type === 'mo' && isLetter(y.base) ? one : null; };
  const signed = new Set();
  for (const x of formulas) for (const y of allIn(x.tree, (z) => isSign(low(z), '+±') && z)) signed.add(y.base.text);
  tellEach(formulas, (tree) => allIn(tree, (y) => isSign(low(y), '−') && !low(y).said && !signed.has(y.base.text) && low(y)), { isLong: true });
}

const isBoldSign = (x) => !!x.isBold || /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}\u{1d7ce}-\u{1d7d7}]/u.test(x.text || '');
/** A formula that is bold from end to end, as its heading or the abstract is, W = V^{1−ρ}: the type is that of the words around it and says nothing of W. */
function tellBoldAround(doc, formulas, isBoldPiece) {
  // ℝ and 𝒪 have no bold: they say nothing of the T beside them
  const isOwnAlphabet = (y) => /^(?:bb|cal|frak)$/.test(y.face || '') || /^[\u{1d49c}-\u{1d56b}ℂℍℕℙℚℝℤℬℰℱℋℐℒℳℛℯℊℴℭℌℑℜℨ]$/u.test(y.text);
  const signsIn = (tree) => allIn(tree, (y) => ((y.type === 'mi' && /^\p{L}$/u.test(y.text.normalize('NFKC')) && !isOwnAlphabet(y)) || y.type === 'mn') && y);
  const isWhole = (tree) => { const all = signsIn(tree); return all.length > 0 && all.every((y) => isBoldSign(y)); };
  const whole = formulas.filter((x) => /[\u{1d400}-\u{1d7ff}]|mathvariant="bold"|_bold-/u.test(x.mathml) && isWhole(x.tree));
  if (!whole.length) return;
  const [plain, meant] = [new Set(), new Set()];
  for (const x of formulas) if (!whole.includes(x)) for (const y of signsIn(x.tree)) if (y.type === 'mi') (isBoldSign(y) ? meant : plain).add(y.text.normalize('NFKC'));
  const letters = (x) => signsIn(x.tree).filter((y) => y.type === 'mi').map((y) => y.text.normalize('NFKC'));
  const isUsual = (x) => letters(x).every((c) => plain.has(c) && !meant.has(c));
  const [around, beside, apart] = [new Set(), new Set(), new Set()];
  const visit = (x, isInHeading) => {
    const own = (x.kids || []).filter((k) => whole.includes(k) && isUsual(k));
    // a bold digit beside letters: letters alone may be vectors, and a number by itself the best of a table
    const isAll = isInHeading || own.some((k) => letters(k).length > 0 && signsIn(k.tree).some((y) => y.type === 'mn' && (letters(k).length > 1 || !/^[01]$/.test(y.text.normalize('NFKC')))));
    if (isAll) for (const k of own) around.add(k);
    // \textbf{to a $\bm{d}$}, \textbf{where}: a comma in plain type between bold words parts nothing
    const behind = (list) => { const first = list.map(firstText).find(Boolean); return first && /^[,;:]$/.test(first.text) && !isBoldPiece(first) ? list.flatMap(piecesOf).find((p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text)) || first : first; };
    // \textbf{The role of $\boldsymbol{\alpha}$.} between words, and not where only one side of it is bold
    for (const k of (x.kids || []).filter((y) => whole.includes(y))) {
      const at = x.kids.indexOf(k);
      const outside = (list) => list.filter((y) => y.role !== 'Formula');
      const sides = [lastText(outside(x.kids.slice(0, at))), behind(outside(x.kids.slice(at + 1)))].filter(Boolean);
      if (sides.length && sides.every(isBoldPiece) && /\p{L}{2}/u.test(outside(x.kids).map(textOf).join(' '))) beside.add(k);
      else if (sides.some(isBoldPiece)) apart.add(k);
    }
    // the name of a column in bold, "Room (m²)"
    const lettersIn = (k) => (k.role === 'TH' ? k.kids.flatMap((y) => (y.pieces ? [y] : y.role === 'P' ? y.kids.filter((z) => z.pieces) : [])).flatMap((y) => y.pieces).filter((p) => isText(p) && /[\p{L}\p{N}]/u.test(p.text)) : []);
    const isBoldHead = (k) => lettersIn(k).length > 0 && lettersIn(k).every(isBoldPiece);
    // or in a row of such names
    const heads = x.role === 'TR' && x.kids.length > 1 && x.kids.every((k) => k.role === 'TH') ? x.kids.filter((k) => lettersIn(k).length) : [];
    const isBoldRow = heads.length > 0 && heads.every(isBoldHead);
    for (const k of x.kids || []) visit(k, isInHeading || isBoldRow || /^(H\d?|Title)$/.test(k.role) || isBoldHead(k));
  };
  visit({ kids: doc }, false);
  // what is bold by itself elsewhere is meant to be
  const alone = new Set(whole.filter((x) => ![around, beside, apart].some((all) => all.has(x))).flatMap(letters));
  const isMeant = (x) => letters(x).some((c) => alone.has(c) || meant.has(c));
  const found = [...new Set([...around, ...beside])].filter((x) => !isMeant(x));
  // and so is a word below a letter, \beta_{\text{Effort}}
  const wordsAndSigns = (tree) => [...signsIn(tree), ...allIn(tree, (y) => /^m(?:i|text)$/.test(y.type) && (isBoldSign(y) || y.isInBold) && y)];
  for (const x of found) sayAnew(x, () => { for (const y of wordsAndSigns(x.tree)) { y.text = y.text.normalize('NFKC'); delete y.isBold; delete y.isInBold; if (y.said === `bold ${y.text}`) delete y.said; if (y.face === 'bi' || y.face === 'bf') y.face = 'it'; } });
}

/**
 * A number set bold as words in a table, \textbf{0.21}, is told as any other,
 * so \mathbf{1.59} beside it is told without its look as well: "bold" for one
 * half of a row says that the other half is not.
 */
function tellBoldCells(doc, isBoldPiece) {
  const numbersIn = (tree) => allIn(tree, (y) => (y.type === 'mi' || y.type === 'mn') && y);
  eachElement(doc, (table) => {
    if (table.role !== 'Table') return;
    const make = (x, own) => sayAnew(x, () => { for (const y of own) { y.text = y.text.normalize('NFKC'); delete y.isBold; if (y.face === 'bf') delete y.face; } });
    // there bold means something (advice.js): said once for a row, and once for 1.0 ± 0.2
    if (table.tells?.has('bold')) {
      eachElement([table], (x) => {
        const own = x.role === 'Formula' && x.tree ? numbersIn(x.tree).filter((y) => y.type === 'mn') : [];
        if (own.length && own.every(isBoldSign)) make(x, x.isInBoldRow ? own : own.slice(1));
      });
      return;
    }
    const [formulas, look] = [[], { isWords: false }];
    eachElement([table], (x) => {
      if (x.role === 'Formula') { if (x.tree) formulas.push(x); return; }
      if (look.isWords || !/^T[DH]$/.test(x.role)) return;
      const words = x.kids.flatMap((k) => (k.pieces ? [k] : k.role === 'P' ? k.kids.filter((y) => y.pieces) : [])).flatMap((k) => k.pieces.filter(isText));
      look.isWords = /^[-+−–]?\d+(?:[.,]\d+)*\s*[%MKBk]?$/.test(wordsOf(words).trim()) && words.every((p) => isBoldPiece(p));
    });
    if (!look.isWords) return;
    for (const x of formulas) {
      const own = numbersIn(x.tree);
      if (own.length && own.every((y) => y.type === 'mn' && isBoldSign(y))) make(x, own);
    }
  });
}

/** An upright i in a paper with an i that counts is another letter: the imaginary unit, where the words say so or one stands in an exponent or before a ket. In an index, in (i) and in 10.1140/epja/i2018 it is none. */
function tellImaginary(formulas, doc, isNamed) {
  const isUpright = (x) => (x?.type === 'mtext' || (x?.type === 'mi' && x.upright)) && x.text.trim() === 'i' && !x.said;
  if (!formulas.some((x) => allIn(x.tree, (y) => y.type === 'mi' && y.text === 'i' && !y.upright).length)) return;
  let isUnit = false;
  const found = (tree) => {
    const all = [];
    const visit = (x, isIndex) => {
      const kids = x.kids || [];
      kids.forEach((k, i) => {
        // \qquad\mbox{i}\qquad: "and" in Ukrainian and Polish
        if (k.type === 'mtext' && kids[i - 1]?.type === 'mspace' && kids[i + 1]?.type === 'mspace') return;
        if (!isUpright(k) || isIndex || kids.length < 2 || (/^[([]$/.test(kids[i - 1]?.text || '') && /^[)\].]$/.test(kids[i + 1]?.text || '')) || (isSign(kids[i - 1], '/') && kids[i + 1]?.type === 'mn')) return;
        all.push(k);
      });
      const inside = (y) => { if (y) visit(y, isIndex); };
      if (x.type === 'mfrac' && !isIndex && isUpright(x.top)) all.push(x.top);
      inside(x.base); inside(x.top); inside(x.bottom);
      for (const k of kids) inside(k);
      for (const r of x.rows || []) r.forEach(inside);
      const [low, high] = [lowOf(x), highOf(x)];
      if (low) visit(low, true);
      if (high) { const before = all.length; visit(high, isIndex || !/^(e|exp)$/.test((stem(x)?.text || '').normalize('NFKC'))); if (all.length > before) isUnit = true; }
    };
    visit(tree, false);
    return all;
  };
  const isTurn = (tree) => allIn(tree, (y) => (y.kids || []).some((k, i) => isUpright(k) && (y.kids[i + 1]?.named === 'ket' || /^exp$/.test(y.kids[i - 2]?.text?.trim() || '') || /^exp$/.test(y.kids[i - 3]?.text?.trim() || '') || y.kids[i + 1]?.text === 'ℏ')) && y).length;
  const having = formulas.filter((x) => found(x.tree).length);
  if (having.some((x) => isTurn(x.tree))) isUnit = true;
  tellEach(having, found, { type: 'mi', text: 'i', upright: true, said: isUnit || isNamed() || doc.some((x) => /\bimaginary unit\b/i.test(textOf(x))) ? 'imaginary i' : 'upright i' });
}

/** u → v between the points of a graph, or a relation the paper sets up with "write u → v if", is told by its look: "from u to v" is said of a way as well. */
function tellWays(formulas, doc) {
  const isPoint = (x) => { const letter = isLetter(x) ? x : /^m(sub|sup|subsup)$/.test(x?.type) && isLetter(x.base) ? x.base : null; return letter && /^\p{Ll}$/u.test(letter.text.normalize('NFKC')) ? letter.text : null; };
  const arrows = (tree) => {
    const found = [];
    each([tree], (y) => {
      const kids = (y.kids || []).filter((k) => k.type !== 'mspace');
      if (kids.some((k) => isSign(k, ':∶'))) return;
      kids.forEach((k, i) => { const [from, to] = [kids[i - 1], kids[i + 1]].map(isPoint); if (isSign(k, '→⟶') && !k.said && from && to && from + wordsIn(kids[i - 1]) !== to + wordsIn(kids[i + 1]) && (from !== to || lowOf(kids[i - 1]))) found.push(k); });
    });
    return found;
  };
  if (!formulas.some((x) => arrows(x.tree).length)) return;
  let isRelation = doc.some((x) => /\b(?:oriented|directed|outgoing|incoming)\s+edges?\b|\bdigraphs?\b|\bdirected\s+(?:acyclic\s+)?graphs?\b/i.test(textOf(x)));
  if (!isRelation) eachElement(doc, (x, siblings) => {
    if (isRelation || x.role !== 'Formula' || !x.tree || !arrows(x.tree).length) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    isRelation = /\b(?:write|denote(?:\s+by)?|say(?:\s+that)?)\s*$/i.test(before) && /^\s*(?:if|when|whenever|to mean)\b/i.test(after);
  });
  if (isRelation) tellEach(formulas, arrows, { said: 'right arrow' });
}

/** The small ▵ beside the large △ of the same paper is another thing. */
function tellTriangles(formulas) {
  const all = (sign) => (tree) => allIn(tree, (y) => isSign(y, sign) && !y.said && y);
  const has = (sign) => formulas.some((x) => all(sign)(x.tree).length);
  if (has('▵') && has('△')) tellEach(formulas, all('▵'), { said: 'small triangle' });
}

/** Fe$_3X$: the 3 is an index of the element the text ends with, and nothing on the left of X. */
function tellHanging(doc) {
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || x.tree?.type !== 'mrow' || !x.mathml) return;
    const [first] = x.tree.kids;
    const last = siblings[siblings.indexOf(x) - 1];
    if (first?.type !== 'msub' || first.said || !(first.base?.type === 'mrow' && !first.base.kids.length) || !last || last.role === 'Formula' || !/(?:^|[\s(\[,;–-])(?:\p{Lu}\p{Ll}?|[)\]])+$/u.test(textOf(last))) return;
    sayAnew(x, () => { first.hangs = true; });
  });
}

/**
 * UP + VQ in a paper that sets its capitals upright, as the French do: two
 * letters side by side are no name there, when each stands by itself elsewhere
 * and the text has no such word.
 */
function partCapitals(formulas, own) {
  const isLone = (y) => y.type === 'mi' && /^\p{Lu}$/u.test(y.text) && !y.said;
  const lone = formulas.flatMap((x) => allIn(x.tree, (y) => isLone(y) && y));
  const upright = lone.filter((y) => y.upright && /^[A-Z]$/.test(y.text));
  if (upright.length < 5 || upright.length < 0.8 * lone.filter((y) => /^\p{L}$/u.test(y.text.normalize('NFKC')) && y.face !== 'cal' && y.face !== 'bb').length) return;
  const letters = new Set(upright.map((y) => y.text));
  const isPair = (y) => y?.type === 'mi' && y.upright && !y.said && !y.operator && /^[A-Z]{2,3}$/.test(y.text) && !GROUPS.test(y.text) && [...y.text].every((c) => letters.has(c));
  const words = new Set(formulas.flatMap((x) => allIn(x.tree, (y) => isPair(y) && y.text)));
  const withoutFormulas = (x) => (x.role === 'Formula' ? ' ' : `${x.pieces ? textOf({ pieces: x.pieces, kids: [] }) : ''}${(x.kids || []).map(withoutFormulas).join('')}`);
  for (const word of [...words]) if (own.some((x) => new RegExp(`(?<![\\p{L}\\d])${word}(?![\\p{L}\\d])`, 'u').test(withoutFormulas(x)))) words.delete(word);
  if (!words.size) return;
  const part = (list) => list.flatMap((k) => {
    const whole = isPair(k) ? k : SCRIPTED.test(k.type) && isPair(k.base) ? k.base : null;
    if (!whole || !words.has(whole.text)) return [k];
    const each = [...whole.text].map((c) => ({ ...whole, text: c }));
    return whole === k ? each : [...each.slice(0, -1), { ...k, base: each.at(-1) }];
  });
  for (const x of formulas) if (allIn(x.tree, (y) => isPair(y) && words.has(y.text) && y).length) sayAnew(x, () => {
    each([x.tree], (y) => { if (y.kids && !y.isWord) y.kids = part(y.kids); });
    if (!x.tree.kids && part([x.tree]).length > 1) x.tree = { type: 'mrow', kids: part([x.tree]) };
  });
}

/** One word for ⪯ in a paper: where matrices show that it is no preference, 0 ⪯ C, none of them is. */
function tellOrders(formulas) {
  for (const [signs, isSaid, said] of [['⪯≼', /^is at most as preferred as$/, 'curly less than or equal to'], ['⪰≽', /^is at least as preferred as$/, 'curly greater than or equal to'], ['≺', /^is less preferred than$/, 'curly less than'], ['≻', /^is preferred to$/, 'curly greater than']]) {
    const all = (which) => (tree) => allIn(tree, (y) => isSign(y, signs) && which(y.said || '') && y);
    if (formulas.some((x) => all((w) => w === said)(x.tree).length)) tellEach(formulas, all((w) => isSaid.test(w)), { said });
  }
}

/**
 * One word for ≃ in a paper: where some of them stand beside numbers and are
 * told as "is approximately equal to", and the paper has nothing that two
 * things could be alike in, J_ab ≃ J_ba is no other sign. G ≃ H and x ≃ x′, two
 * letters and no more, may be: they keep the name of the sign.
 */
function tellNear(formulas, own, says) {
  // F(X) and X × Y: nothing in it is a number by its look
  const isOfThings = (part) => part.length > 1 && isCapital(part[0]) && part.every((y) => isCapital(y) || isSign(y, '(),;×') || (y.type === 'mrow' && isOfThings(y.kids.slice(1, -1).concat(y.kids.slice(1, 2)))));
  const all = (is) => (tree) => allIn(tree, (y) => y.type === 'mo' && isSign(y, '≃') && is(y.said || '') && y);
  const count = (is) => formulas.reduce((n, x) => n + all(is)(x.tree).length, 0);
  const [isNear, isNamed] = [(w) => w === 'is approximately equal to', (w) => w === 'similar-or-equal sign'];
  // beside an ≲ up to constants it is equal up to them, also at 1/x; with a 0.96 in the paper nobody knows, unless the paper defines it
  if (count(() => true) && (says('equalsUpToConstant') || says('boundsUpToConstant'))) {
    // up to a constant 2.4 says nothing: beside a number other than 0 and 1 the sign keeps its word
    const isNumber = (part) => { const own = part.filter((y) => !isSign(y, '.,;')); return isOneNumber(own) && !/^[01]$/.test(own.map(wordsIn).join('')); };
    const ofNumbers = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '≃') && sidesOf(kids, i).some(isNumber)));
    const isOpen = (w) => !/isomorphic|equivalent/.test(w);
    const isKnown = says('equalsUpToConstant') || says('boundsBothWays') || (!count((w) => !isOpen(w)) && !formulas.some((x) => ofNumbers(x.tree).length));
    tellEach(formulas, (tree) => { const kept = ofNumbers(tree); return all(isOpen)(tree).filter((k) => !kept.includes(k)); }, { said: isKnown ? 'is up to constants equal to' : 'similar-or-equal sign' });
    return;
  }
  if (!count(isNamed) || !count(isNear) || count((w) => /isomorphic|equivalent/.test(w))) return;
  if (own.some((x) => /\b(?:(?:iso|homeo|diffeo|homo)morph|homotop|equivalence relation|equivalences? (?:of|between)|categor(?:y|ies|ical)\b|functor)/i.test(textOf(x)))) return;
  const ofLetters = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '≃') && sidesOf(kids, i).every((part) => isOfThings(part) || part.filter((y) => !isSign(y, '.,;')).length === 1 && isLetter(part[0]?.type === 'msup' && /^[′″]$/.test(wordsIn(highOf(part[0]))) ? part[0].base : part[0]))));
  tellEach(formulas, (tree) => { const kept = ofLetters(tree); return all(isNamed)(tree).filter((k) => !kept.includes(k)); }, { said: 'is approximately equal to' });
}

/** G − v ≃ K₄ of graphs, which are alike and nothing near one another: what begins with a capital there and is no number keeps the name of the sign. Of groups and complexes only what is one letter, G₁ ≃ H₁, for E ≃ K + V may stand beside them. */
function tellGraphs(formulas, says) {
  const isOnGraphs = says('isOnGraphs');
  if (!isOnGraphs && !says('isOnStructures')) return;
  const isGraph = (part) => isCapital(part[0]) && (isOnGraphs ? !part.some((k) => k.type === 'mn' && /\./.test(k.text)) : part.slice(1).every((k) => isSign(k, '.,;')));
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '≃') && /^is (?:approximately|asymptotically) equal to$/.test(k.said || '') && sidesOf(kids, i).every(isGraph))), { said: 'similar-or-equal sign' });
}

/** The small 𝒪 of a \smallo and the large one sound alike. */
function tellAlike(formulas) {
  const isSmall = (y) => y.type === 'mi' && y.isSmall && !y.said && /^\p{L}$/u.test(y.text);
  for (const text of new Set(formulas.flatMap((x) => allIn(x.tree, (y) => isSmall(y) && y.text)))) if (formulas.some((x) => allIn(x.tree, (y) => y.type === 'mi' && y.text === text && !y.isSmall).length)) tellEach(formulas, (tree) => allIn(tree, (y) => isSmall(y) && y.text === text && y), { said: `small ${speech({ type: 'mi', text, face: 'cal' })}` });
}

/** p prime below a product, a word and no mark: "p is prime". In q | d prime it is the q that is. */
function tellPrimes(formulas) {
  const isWord = (y) => /^m(i|text)$/.test(y?.type) && /^\s*prime\s*$/.test(y.text || '') && !y.said;
  const wordsOfPrimes = (tree, isDivisor) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => {
    if (!isWord(k) || kids.slice(i + 1).some((y) => y.type !== 'mspace' && !isSign(y, ',;'))) return false;
    const before = kids.slice(0, i);
    const bar = before.findLast((y) => isSign(y, '|∣,;'));
    // q ≤ T prime: the q is
    const isBounded = before.slice(before.findLastIndex((y) => isSign(y, ',;')) + 1).some((y) => isSign(y, '<>≤≥⩽⩾≠∈'));
    if (isBounded && !isSign(bar, '|∣')) return isDivisor;
    return isLetter(stem(before.findLast((y) => y.type !== 'mspace'))) && (isSign(bar, '|∣') ? isDivisor && bar.said === 'divides' : !isDivisor);
  }));
  tellEach(formulas, (tree) => wordsOfPrimes(tree, false), { said: 'is prime', meant: 'is prime' });
  tellEach(formulas, (tree) => wordsOfPrimes(tree, true), { said: 'and is prime', meant: 'and is prime' });
}

/** log₂ 97: "log sub 2 97" would be one number. */
function tellLogarithms(formulas) {
  const next = (kids, i) => { let n = i + 1; while (kids[n]?.type === 'mspace') n++; return n; };
  const isBefore = (kids, i) => kids[i].type === 'msub' && /^(?:log|lg)$/.test(kids[i].base?.text || '') && kids[i].script.type === 'mn' && kids[next(kids, i)]?.type === 'mn';
  const isRow = (y) => y.type === 'mrow' && y.kids.some((k, i) => isBefore(y.kids, i));
  for (const x of formulas) if (/log|lg/.test(x.alt || '') && holds(x.tree, isRow)) sayAnew(x, () => { each([x.tree], (y) => { if (isRow(y)) for (let i = y.kids.length - 2; i >= 0; i--) if (isBefore(y.kids, i)) y.kids.splice(next(y.kids, i), 0, { type: 'mo', text: '\u2061', said: 'of' }); }); return true; });
}

/** ψ^{μ*} and ψ^{μ_1} of a paper whose ψ^μ has an index above: a star or a number at the index makes it no exponent. And ψ^k is a power as ψ^{k−1} is, where k stands above nothing else. */
function tellRaisedAlike(formulas) {
  const nameOf = (y) => stem(y.base)?.text?.normalize('NFKC');
  const kidsOf = (y) => (y?.type === 'mrow' ? y.kids : y ? [y] : []).filter((k) => k.type !== 'mspace');
  const isRaised = (y) => !!highOf(y) && !highOf(y).mark && isLetter(stem(y.base)) && stem(y.base).text !== 'e';
  const lone = (y) => { const kids = kidsOf(highOf(y)); return kids.length === 1 && isLetter(kids[0]) ? kids[0].text : ''; };
  const [indices, powers] = [new Map(), new Map()];
  const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const x of formulas) each([x.tree], (y) => { if (!isRaised(y) || !lone(y)) return; count(highOf(y).upper ? indices : powers, `${nameOf(y)} ${lone(y)}`); });
  const isMarked = (y) => {
    if (!isRaised(y) || highOf(y).upper) return false;
    const kids = kidsOf(highOf(y));
    const letter = stem(kids[0]);
    if (!isLetter(letter) || !(kids.slice(1).every((k) => isSign(k, '∗*⋆')) && (kids.length > 1 || (SCRIPTED.test(kids[0].type) && (!highOf(kids[0]) || isSign(highOf(kids[0]), '∗*⋆')) && (!lowOf(kids[0]) || lowOf(kids[0]).type === 'mn' || isLetter(lowOf(kids[0]))))))) return false;
    const key = `${nameOf(y)} ${letter.text}`;
    return indices.get(key) > 2 && !powers.has(key);
  };
  const stepped = new Map();
  for (const x of formulas) each([x.tree], (y) => { const kids = isRaised(y) && !highOf(y).upper ? kidsOf(highOf(y)) : []; if (kids.length === 3 && isLetter(kids[0]) && isSign(kids[1], '−-+') && kids[2].type === 'mn') count(stepped, `${nameOf(y)} ${kids[0].text}`); });
  const isPower = (y) => isRaised(y) && !!highOf(y).upper && !lowOf(y) && !!lone(y) && powers.has(`${nameOf(y)} ${lone(y)}`) && stepped.get(`${nameOf(y)} ${lone(y)}`) > 1;
  for (const x of formulas) if (holds(x.tree, isPower)) sayAnew(x, () => { each([x.tree], (y) => { if (isPower(y)) delete highOf(y).upper; }); return true; });
  for (const x of formulas) if (holds(x.tree, isMarked)) sayAnew(x, () => { each([x.tree], (y) => { if (isMarked(y)) highOf(y).upper = true; }); return true; });
}

/**
 * \sum \mu^j beside \mu^{k+1}: a letter that is a number with powers in two places or more has them
 * everywhere, unless something else stands above it too that is none: s^0, b^*, u^{(k)}, a^\mathbf{t}, u^μ, x^i beside x_i.
 */
function tellPowersAlike(formulas) {
  const kidsOf = (y) => (y?.type === 'mrow' ? y.kids : y ? [y] : []).filter((k) => k.type !== 'mspace');
  const isPlain = (k) => isLetter(k) && !k.upright && /^[a-z]$/.test(k.text.normalize('NFKC')) && (!k.face || k.face === 'it');
  const isBare = (y) => y.type === 'msup' && isLetter(y.base) && !y.base.upright && /^[a-df-zα-ωϵϱ]$/.test(y.base.text.normalize('NFKC')) && !/^(?:bf|bb|cal|frak|sf|tt)$/.test(y.base.face || '');
  // j, j + 1, −j and n_i
  const isCount = (kids) => (kids.length === 1 && (isPlain(kids[0]) || (kids[0].type === 'msub' && isPlain(kids[0].base) && (isPlain(kids[0].script) || kids[0].script?.type === 'mn')))) || (kids.length === 2 && isSign(kids[0], '−-') && (isPlain(kids[1]) || kids[1].type === 'mn')) || (kids.length === 3 && isPlain(kids[0]) && isSign(kids[1], '+−-') && (isPlain(kids[2]) || kids[2].type === 'mn'));
  const [powers, others, indexed] = [new Map(), new Set(), new Set()];
  const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const x of formulas) each([x.tree], (y) => {
    if (isPlain(lowOf(y)) && isLetter(stem(y.base)) && isPlain(highOf(y))) indexed.add(stem(y.base).text);
    if (!isBare(y)) return;
    const [kids, high] = [kidsOf(y.script), y.script];
    if (high.mark || (high.upper && (/^[01μνρσκ]$/.test(high.text || '') || kids.some((k) => isSign(k, '∗*⋆†′()') || /^(?:bf|bb|cal|frak|sf|tt)$/.test(k.face || '') || k.type === 'mtext' || (k.upright && k.type === 'mi'))))) others.add(y.base.text);
    else if (!high.upper && isCount(kids) && !(kids.length === 2 && kids[1].text === '1')) count(powers, y.base.text);
  });
  // \frac1M \sum_{m=1}^M z^m, a mean of what there is of each
  for (const x of formulas) for (const { kids: all } of rowsOf(x.tree)) {
    const kids = all.filter((k) => k.type !== 'mspace');
    kids.forEach((k, i) => { const over = highOf(k); if (over && isSign(k.base, '∑') && isLetter(over) && kids[i - 1]?.type === 'mfrac' && kids[i - 1].top?.text === '1' && stem(kids[i - 1].bottom)?.text === over.text) for (const y of kids.slice(i + 1)) each([y], (z) => { if (isBare(z) && isPlain(z.script) && kidsOf(lowOf(k))[0]?.text === z.script.text) others.add(z.base.text); }); });
  }
  const isToo = (y) => isBare(y) && !!y.script.upper && !y.script.mark && isCount(kidsOf(y.script)) && powers.get(y.base.text) > 1 && !others.has(y.base.text) && !indexed.has(y.base.text);
  for (const x of formulas) if (holds(x.tree, isToo)) sayAnew(x, () => { each([x.tree], (y) => { if (isToo(y)) delete y.script.upper; }); return true; });
}

/** Arrows of one kind told in one way: a way there and back, T^{0→L} and T^{L→0}, has no limit; what decays into charged ones decays into the others; and s = 1 → U = 0 leads from one statement to another. */
function tellArrows(formulas, text) {
  const rows = (tree) => rowsOf(tree).map(({ kids }) => kids.filter((k) => k.type !== 'mspace'));
  const isArrow = (k) => isSign(k, '→⟶');
  // the rows that are a script and nothing but one thing, an arrow and another
  const waysIn = (tree) => allIn(tree, (y) => [lowOf(y), highOf(y)].filter((z) => z?.type === 'mrow').map((z) => z.kids.filter((k) => k.type !== 'mspace')).find((kids) => kids.length === 3 && isArrow(kids[1]) && [kids[0], kids[2]].every((k) => k.type === 'mn' || isLetter(k))));
  const ways = new Set(formulas.flatMap((x) => waysIn(x.tree).map(([a, , b]) => `${a.text} ${b.text}`)));
  tellEach(formulas, (tree) => waysIn(tree).filter(([a, arrow, b]) => !arrow.said && a.text !== b.text && ways.has(`${b.text} ${a.text}`)).map(([, arrow]) => arrow), { said: 'to' });
  const equals = (part) => part.length === 3 && isLetter(stem(part[0])) && isSign(part[1], '=') && part[2].type === 'mn';
  tellEach(formulas, (tree) => rows(tree).flatMap((kids) => {
    const own = kids.length > 2 && isSign(kids[0], '([') && isSign(kids.at(-1), ')]') ? kids.slice(1, -1) : kids;
    return own.length === 7 && isArrow(own[3]) && !own[3].said && equals(own.slice(0, 3)) && equals(own.slice(4)) && stem(own[0]).text !== stem(own[4]).text ? [own[3]] : [];
  }), { said: 'right arrow' });
  if (!/\b(?:decays?|branching|cross[- ]sections?|channels?)\b/i.test(text)) return;
  // ω → e⁺e⁻ and ω → 3π
  const nameOf = (kids, i) => (i > 0 && isLetter(stem(kids[i - 1])) && !kids.slice(i + 1).some(isArrow) ? stem(kids[i - 1]).text : '');
  const isCharged = (k) => isLetter(stem(k)) && isSign(highOf(k), '+−');
  const parents = new Set(formulas.flatMap((x) => rows(x.tree).flatMap((kids) => kids.flatMap((k, i) => (isArrow(k) && nameOf(kids, i) && kids.slice(i + 1).filter(isCharged).length > 1 ? [nameOf(kids, i)] : [])))));
  if (parents.size) tellEach(formulas, (tree) => rows(tree).flatMap((kids) => kids.filter((k, i) => isArrow(k) && !k.said && parents.has(nameOf(kids, i)))), { said: 'to' });
}

/** ψ_k^1 and ψ_k^2 are the first and the second of a family, and γ̄^l is a power where γ^l stands beside it as one. */
function tellFamiliesAlike(formulas) {
  const familyOf = (y) => (y.type === 'msubsup' && isLetter(stem(y.base)) && y.low?.type === 'msub' && isLetter(y.low.base) && y.high?.type === 'mn' && !y.high.mark ? `${shapeOf(y.base)} ${shapeOf(y.low)}` : '');
  const firsts = new Set();
  for (const x of formulas) each([x.tree], (y) => { if (familyOf(y) && y.high.text === '1') firsts.add(familyOf(y)); });
  const isNext = (y) => /^[23]$/.test(y.high?.text || '') && !y.high.upper && firsts.has(familyOf(y));
  if (firsts.size) for (const x of formulas) if (holds(x.tree, isNext)) sayAnew(x, () => { each([x.tree], (y) => { if (isNext(y)) y.high.upper = true; }); return true; });
  const isLone = (y) => y.type === 'msup' && isLetter(y.script) && !y.script.mark;
  for (const x of formulas) {
    // γ^{−l} beside \bar{γ}^l counts too
    const turned = (y) => { const kids = y.type === 'msup' && y.script?.type === 'mrow' ? y.script.kids.filter((k) => k.type !== 'mspace') : []; return kids.length === 2 && isSign(kids[0], '−-') && isLetter(kids[1]) ? kids[1].text : ''; };
    const powers = new Set(allIn(x.tree, (y) => (isLone(y) || turned(y)) && isLetter(y.base) && !y.script.upper && `${y.base.text} ${turned(y) || y.script.text}`));
    const isToo = (y) => isLone(y) && y.base.type === 'mover' && !!y.base.accent && isLetter(y.base.base) && !!y.script.upper && powers.has(`${y.base.base.text} ${y.script.text}`);
    if (powers.size && holds(x.tree, isToo)) sayAnew(x, () => { each([x.tree], (y) => { if (isToo(y)) delete y.script.upper; }); return true; });
  }
}

/** 2 ∣ x, told as "divides" once, is so in the other formulas that begin alike. */
function tellDivisorsAlike(formulas) {
  const isBar = (k) => k?.type === 'mo' && /^[∣|]$/.test(k.text || '');
  const beginning = (kids) => (kids.length > 2 && kids[0].type === 'mn' && isBar(kids[1]) && !kids.slice(2).some(isBar) ? kids[0].text : '');
  const rows = (tree) => (tree?.type === 'mrow' ? [tree.kids.filter((k) => k.type !== 'mspace')] : []);
  const divisors = new Set(formulas.flatMap((x) => rows(x.tree).filter((kids) => kids[1]?.said === 'divides').map(beginning).filter(Boolean)));
  if (divisors.size) tellEach(formulas, (tree) => rows(tree).filter((kids) => (!kids[1]?.said || kids[1].said === 'vertical bar') && divisors.has(beginning(kids))).map((kids) => kids[1]), { said: 'divides' });
}

/** What a formula is made of, whatever is said of it. */
const shapeOf = (x) => (Array.isArray(x) ? `[${x.map(shapeOf).join(' ')}]` : !x || typeof x !== 'object' ? '' : x.type === 'mspace' ? '' : `${x.type}:${x.text ?? ''}(${['kids', 'base', 'script', 'low', 'high', 'top', 'bottom', 'rows'].map((k) => (x[k] ? shapeOf(x[k]) : '')).join(',')})`);

/** K ≤ W, a subgroup where one sentence says so, is one in the whole paper. */
function tellSubgroupsAlike(formulas, doc) {
  const signOf = (x) => { const kids = x.tree?.type === 'mrow' ? x.tree.kids.filter((k) => k.type !== 'mspace') : []; return kids.length === 3 && isSign(kids[1], '≤⩽<') ? kids[1] : null; };
  const sides = (x) => { const kids = x.tree.kids.filter((k) => k.type !== 'mspace'); return [kids[0], kids[2]]; };
  const isCapital = (y) => isLetter(stem(y)) && /^\p{Lu}$/u.test(stem(y).text.normalize('NFKC'));
  // the whole that has a subgroup is a group, S_k as well as S_n, and so is what else is in it or holds the same subgroup
  const nameOf = (y) => (y.type === 'msub' && isLetter(y.base) ? `${y.base.text}_` : shapeOf(y));
  const told = formulas.filter((x) => signOf(x)?.said === 'is a subgroup of').map(sides);
  const [groups, parts] = [new Set(told.map(([, whole]) => nameOf(whole))), new Set(told.map(([part]) => shapeOf(part)))];
  // "let H be a subgroup of G"
  eachElement(doc, (x, siblings) => {
    const only = (y) => { const kids = y?.role === 'Formula' && y.tree ? flat([y.tree]).filter((k) => k.type !== 'mspace') : []; return kids.length === 1 && isCapital(kids[0]) ? kids[0] : null; };
    const at = siblings.indexOf(x);
    if (only(x) && only(siblings[at + 2]) && siblings[at + 1].role !== 'Formula' && /^\s*(?:is|be|are)\s+an?\s+(?:\p{L}+\s+){0,3}subgroup\s+(?:of|in)(?:\s+(?:the|a)\s+(?:\p{L}+\s+){0,2}group)?\s*$/iu.test(textOf(siblings[at + 1]))) { groups.add(nameOf(only(siblings[at + 2]))); parts.add(shapeOf(only(x))); }
  });
  if (groups.size) for (const x of formulas) { const sign = signOf(x); if (sign && !sign.said && sides(x).every(isCapital) && (groups.has(nameOf(sides(x)[1])) || parts.has(shapeOf(sides(x)[0])))) sayAnew(x, () => { sign.said = 'is a subgroup of'; }); }
}

/** What the sentence around a sign has to say for a meaning that the rest of the paper does not give it. */
const SAID_BY = { 'direct sum': /\bdirect\b|\bsummands?\b|\bdecompos/i, 'exclusive or': /\bxor\b|\bexclusive\b|\bmod(?:ulo)?\b|\bbits?\b/i, tensor: /\btensor/i, 'elementwise times': /[-‐ ]?wise\b|\bhadamard\b|\bschur\b/i, 'composed with': /\bcompos/i, and: /\b(?:conjuncti|logic|clauses?\b|formulas?\b)/i, or: /\b(?:disjuncti|logic|clauses?\b|formulas?\b)/i, 'is asymptotically equal to': /\basymptot/i, 'is distributed as': /\b(?:distribut(?!iv)|draws?\b|drawn\b|sampl|random|priors?\b|posteriors?\b)/i, 'scales as': /\bscal(?:e|es|ing)\b|\bgrow|\bdecay|\bproportional/i, 'is equivalent to': /\bequivalen/i, implies: /\bimpli/i };

/** What a sentence says of a letter that is a chance, a density or a kernel, and of one that is drawn. */
const CHANCE = /\b(?:densit|distribut(?!iv)|probab|likelihood|posterior|priors?\b|laws?\b|polic(?:y|ies)\b|kernels?\b|condition(?:al|ed|ing)|given\b|random|draws?\b|drawn\b|sampl|i\.?\s?i\.?\s?d\b|expectation)/i;

/**
 * "given", "such that" and "is distributed as" only where the place or the paper
 * bears them out. One P(A | B) makes no chance of W(y_1, y_2 | y_3), which may part
 * the one list from the other: a name that is no P, p, E is one where a sentence
 * beside it says so, or the paper has three sure ones. {F(a, b) | Q} tells nothing
 * of its F, and β² ∼ μ and g ∼ K h draw nothing.
 */
function tellUnsure(formulas, sentences) {
  const rows = (x) => rowsOf(x.tree).map(({ kids }) => kids.filter((k) => k.type !== 'mspace'));
  const isBarOf = (k, word) => isSign(k, '|∣') && k.said === word && !k.pair && !k.fence;
  const openAt = (kids, i) => { const { to } = brackets(kids); for (let n = i - 1; n >= 0; n--) if (/^[([{]$/.test(signOf(kids[n]) || '') && !(to[n] >= 0 && to[n] < i)) return n; return -1; };
  const nameAt = (kids, i) => { const k = stem(kids[openAt(kids, i) - 1]); return k?.type === 'mi' || k?.type === 'mtext' ? k.text : ''; };
  /** What stands at the bar itself: Q(τ | X = x), a ∼ π(a | s), K(· | x), u(k + i | k) as foreseen at k, and the F_{Y|X} of F_{Y|X}(y | x). */
  const isBorne = (kids, i) => {
    const open = openAt(kids, i);
    if (open < 1) return false;
    const end = closing(kids, open);
    const [before, behind] = [kids.slice(open + 1, i), kids.slice(i + 1, end < 0 ? undefined : end)];
    const [only] = behind;
    return behind.some((y) => isSign(y, '=')) || isSign(before.at(-1), '·⋅∙') || isSign(kids[open - 2], '∼') || holds(lowOf(kids[open - 1]) || { type: 'mrow', kids: [] }, (y) => isSign(y, '|∣'))
      || (behind.length === 1 && isLetter(only) && before.length > 1 && before.some((y) => y.text === only.text));
  };
  const guesses = [];
  let sure = 0;
  const named = new Set();
  for (const x of formulas) if (/[|∣]/.test(x.mathml || '')) for (const kids of rows(x)) kids.forEach((k, i) => {
    if (!isBarOf(k, 'given')) return;
    const name = nameAt(kids, i);
    if (!k.isGuess) { if (name) sure++; return; }
    guesses.push({ x, k, name });
    if (CHANCE.test(sentences(x)) || isBorne(kids, i)) named.add(name);
  });
  if (sure < 3) for (const x of new Set(guesses.map((g) => g.x))) tellEach([x], () => guesses.filter((g) => g.x === x && !named.has(g.name)).map((g) => g.k), { said: 'vertical bar' });

  // the bar in the index of F_{Y|X}(y | x) says what the one behind it does
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.flatMap((k, i) => {
      const open = isBarOf(k, 'given') ? openAt(kids, i) : -1;
      const index = open > 0 ? (lowOf(kids[open - 1])?.kids || []).filter((y) => y.type !== 'mspace') : [];
      return index.length === 3 && isSign(index[1], '|∣') && !index[1].pair && /^(?:vertical bar)?$/.test(index[1].said || '') && [index[0], index[2]].every((y) => isLetter(stem(y))) ? [index[1]] : [];
    });
  }), { said: 'given' });

  // |f|_{C^k} and c |u v|²: two bars of one level, the second with a script, are a pair
  const isSpace = (y) => { const k = y?.type === 'mrow' ? y.kids[0] : y; return !!highOf(k) && /^[BCHLWℓ]$/.test((stem(k)?.text || '').normalize('NFKC')); };
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.flatMap((k, i) => {
    const [bar, low, high] = SCRIPTED.test(k.type) && isSign(k.base, '|∣') ? [k.base, lowOf(k), highOf(k)] : [];
    if (!bar || !(isSpace(low) || (high?.type === 'mn' && high.text === '2'))) return [];
    const open = openAt(kids, i);
    const before = outside(kids.slice(open + 1, i), (y) => /^[|∣]$/.test(signOf(y) || '')).map((n) => kids[open + 1 + n]);
    const first = before.at(-1);
    return before.length % 2 && first.type === 'mo' && (first.said === 'given' || /^(?:restricted to|given)$/.test(bar.said || '')) ? [first, bar] : [];
  })), { said: 'vertical bar' });

  // f |_{x = a}: the value there
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.flatMap((k, i) => {
      if (k.type !== 'msub' || !isSign(k.base, '|∣') || k.base.pair || k.pair || (k.base.fence && kids.slice(0, i).some((y) => /^[|∣]$/.test(signOf(y) || ''))) || !/^(?:vertical bar)?$/.test(k.base.said || '') || i < 1 || (kids[i - 1].type === 'mo' && !/^[)\]}]$/.test(kids[i - 1].text))) return [];
      const [name, sign, value] = (k.script.kids || []).filter((y) => y.type !== 'mspace');
      return isLetter(stem(name)) && isSign(sign, '=') && value ? [k.base] : [];
    });
  }), { said: 'evaluated at' });

  // E → E/E_0; g → gQ in one list put one thing for another: what stands before the arrow is there again behind it
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all, of }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    const put = of ? [] : kids.filter((k, i) => {
      if (!isSign(k, '→⟶') || !/^(?:goes to|to|right arrow)?$/.test(k.said || '') || i < 1) return false;
      const start = kids.slice(0, i).findLastIndex((y) => isSign(y, ',;')) + 1;
      const end = kids.findIndex((y, n) => n > i && isSign(y, ',;'));
      const [before, behind] = [kids.slice(start, i), kids.slice(i + 1, end < 0 ? undefined : end)];
      const own = before.length === 1 && isLetter(stem(before[0])) ? shapeOf(before[0]) : '';
      return !!own && behind.length > 0 && behind.some((y) => shapeOf(y) === own || allIn(y, (z) => shapeOf(z) === own).length) && !behind.some((y) => isSign(y, '→⟶∞'));
    });
    return put.length > 1 ? put : [];
  }), { said: 'to' });

  // ℋ_{n-d} in upright letters: the initials of two words
  const isUprightOne = (k) => k?.type === 'mi' && k.upright && !k.operator && /^\p{L}$/u.test(k.text);
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all, of }) => { const kids = all.filter((k) => k.type !== 'mspace'); return of && kids.length === 3 && isSign(kids[1], '−-') && !kids[1].said && isUprightOne(kids[0]) && isUprightOne(kids[2]) ? [kids[1]] : []; }), { said: 'dash' });

  // {D_w : {w ∈ W}}
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.filter((k, i) => {
      const open = isSign(k, ':∶') && k.said === 'colon' ? openAt(kids, i) : -1;
      if (open < 0 || !isSign(kids[open], '{') || i < open + 2 || !isLetter(stem(kids[i + 1])) || !isSign(kids[i + 2], '∈')) return false;
      return kids.slice(open + 1, i).some((y) => allIn(y, (z) => isLetter(z) && z.text === stem(kids[i + 1]).text).length);
    });
  }), { said: 'such that' });

  const isBareOf = (kids, i) => {
    const open = openAt(kids, i);
    const close = closing(kids, open);
    if (open < 0 || close < 0 || !isSign(kids[open], '{')) return false;
    const [before, behind] = [kids.slice(open + 1, i), kids.slice(i + 1, close)];
    const names = new Set(before.flatMap((y) => allIn(y, (z) => isLetter(z) && z.text)));
    return before.length > 1 && behind.length > 0 && behind.every((y) => isLetter(stem(y)) && !allIn(y, (z) => (isLetter(z) && names.has(z.text)) || isSign(z, '=<>≤≥≠∈')).length);
  };
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => isBarOf(k, 'such that') && isBareOf(kids, i)); }), { said: 'vertical bar' });

  const hasPi = formulas.some((x) => rows(x).some((kids) => kids.some((k, i) => /^[π𝜋]$/u.test(k.text || '') && (kids[i - 1]?.type === 'mn' || (isSign(kids[i + 1], '/') && kids[i + 2]?.type === 'mn') || isSign(kids[i + 1], '±')))) || holds(x.tree, (y) => y.type === 'mfrac' && /[π𝜋]/u.test(wordsIn(y.top)) && y.bottom.type === 'mn'));
  // a law π stands before a bracket, has an index or is drawn from
  const isLawOfPi = formulas.some((x) => rows(x).some((kids) => kids.some((k, i) => (/^[π𝜋𝛑𝝅]$/u.test(k.text || '') && (isSign(kids[i + 1], '(∼') || (isSign(kids[i - 1], '∼') && CHANCE.test(sentences(x))))) || (SCRIPTED.test(k.type) && /^[π𝜋𝛑𝝅]$/u.test(k.base?.text || '') && !!lowOf(k)))));
  for (const x of formulas) if (/[∼≈]/.test(x.mathml || '')) {
    const near = sentences(x);
    const at = (word, is, said) => tellEach([x], (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => k.type === 'mo' && (k.said || wordOf(k.text)) === word && i > 0 && is(k, ...sidesOf(kids, i).map((part) => part.filter((y) => !isSign(y, '.,;')))))), { said });
    // θ ∼ π of an angle, and ψ ∼ π ± 0.3
    if (hasPi && !isLawOfPi && !CHANCE.test(near)) for (const word of ['is distributed as', 'tilde sign', 'is asymptotically equal to', 'is asymptotically equivalent to']) at(word, (k, before, after) => isSign(k, '∼') && before.length === 1 && /^[\p{Ll}]$/u.test((stem(before[0])?.text || '').normalize('NFKC')) && !isBold(stem(before[0])) && /^[π𝜋]$/u.test(after[0]?.text || '') && (after.length === 1 || (isSign(after[1], '±+−') && after[2]?.type === 'mn' && after.length === 3)), 'is about');
    // w ∼ +412
    at('tilde sign', (k, before, after) => isSign(k, '∼') && after.length === 2 && isSign(after[0], '+') && after[1].type === 'mn', 'is about');
    // G(s) ∼ 3 + ∑ b_k s^{-k} goes on for large s
    at('is about', (k, before, after) => { const own = new Set(before.slice(1).flatMap((y) => allIn(y, (z) => isLetter(z) && z.text))); return isSign(k, '∼') && before.some((y) => isSign(y, '(')) && after.length > 1 && after[0].type === 'mn' && after.slice(1).some((y) => allIn(y, (z) => isLetter(z) && own.has(z.text)).length); }, 'tilde sign');
    // a typical size tends to nothing
    if (/\b(?:typical(?:ly)?|roughly|of (?:the )?order|characteristic|order of magnitude)\b/i.test(near) && !/\basymptot|\blimit\b|\blarge\b|→/i.test(near)) for (const word of ['is asymptotically equal to', 'is asymptotically equivalent to']) at(word, (k) => isSign(k, '∼'), 'is of the order of');
    // H_1(T) ≈ ℤ²
    if (/\b(?:iso|homeo|homo)morph/i.test(near)) at('is approximately', (k, before, after) => isSign(k, '≈') && after.length === 1 && /^[ℤℚℝℂ𝐙𝐐𝐑𝐂ZQRC]$/u.test(stem(after[0])?.text || '') && isCapital(before[0]), 'is isomorphic to');
  }

  const edge = (k) => !k || isSign(k, '=,;([{)]}');
  for (const x of formulas) {
    // λ = ∥, ⊥: two directions
    if (/∥|‖/.test(x.mathml || '') && /⊥/.test(x.mathml)) {
      const lone = (signs) => rows(x).flatMap((kids) => kids.filter((k, i) => isSign(k, signs) && edge(kids[i - 1]) && edge(kids[i + 1])));
      if (lone('∥‖').length && lone('⊥').length) { const [one, other] = [lone('∥‖'), lone('⊥')]; tellEach([x], () => one, { said: 'parallel' }); tellEach([x], () => other, { said: 'perp' }); }
    }
    // the leptons e/μ: one or the other, and nothing divided
    const kids = x.tree?.type === 'mrow' ? x.tree.kids.filter((k) => k.type !== 'mspace') : [];
    if (kids.length === 3 && isSign(kids[1], '/') && !kids[1].said && [kids[0], kids[2]].every((k) => isLetter(k) && /^[eμτπKνpnq]$/u.test(k.text.normalize('NFKC'))) && /\b(?:leptons?|mesons?|electrons?|muons?|hadrons?|quarks?|pions?|kaons?)\b/i.test(sentences(x)) && !/\b(?:ratios?|fractions?|quotients?)\b/i.test(sentences(x))) tellEach([x], () => [kids[1]], { said: 'slash' });
    // 3% ⊕ 0.5% are added as squares
    if (/[⊕⨁]/.test(x.mathml || '') && /%/.test(x.mathml)) tellEach([x], (tree) => allIn(tree, (y) => isSign(y, '⊕⨁') && y.said !== 'circled plus' && y), { said: 'circled plus' });
  }

  // W ∼ ρP and S ∼ σ² χ²: a law with a factor before it
  const laws = new Set(formulas.flatMap((x) => (/∼/.test(x.mathml || '') ? rows(x).flatMap((kids) => kids.flatMap((k, i) => (isSign(k, '∼') && k.said === 'is distributed as' && isLetter(stem(kids[i + 1])) && (!kids[i + 2] || isSign(kids[i + 2], '(,;.')) ? [stem(kids[i + 1]).text] : []))) : [])));
  for (const x of formulas) if (/∼/.test(x.mathml || '') && !CHANCE.test(sentences(x))) tellEach([x], (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => {
    if (!isSign(k, '∼') || k.said !== 'is distributed as') return false;
    const [before, after] = sidesOf(kids, i).map((part) => part.filter((y) => !isSign(y, '.,;')));
    const isLone = (y) => isLetter(stem(y));
    const isPower = before.length === 1 && before[0].type === 'msup' && highOf(before[0]).type === 'mn' && !highOf(before[0]).upper;
    return (isPower && after.length === 1 && isLone(after[0])) || (after.length === 2 && after.every(isLone) && !/^[χ𝜒]$/u.test(stem(after[1]).text) && !laws.has(stem(after[1]).text) && before.length === 1 && isLetter(stem(before[0])) && !isCapital(before[0]));
  })), { said: 'tilde sign' });
}

/** Signs whose word one look at the place settles, where no rule before had one. */
function tellSettled(doc, formulas) {
  const isBar = (k) => isSign(k, '|∣') && !k.pair && !k.fence;
  const rows = (tree) => rowsOf(tree).map(({ kids }) => kids.filter((k) => k.type !== 'mspace'));
  const isOpen = (k) => /^(?:|circle(?: sign)?)$/.test(k.said || '');
  // "the composition U ∘ F", and ω ∘ logit(q), a function with a name of its own
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || !/∘/.test(x.mathml || '')) return;
    const before = siblings[siblings.indexOf(x) - 1];
    const isCalled = before && before.role !== 'Formula' && /\bcomposi(?:tions?|te)(?:\s+(?:maps?|functions?|operators?))?\s*$/i.test(textOf(before));
    tellEach([x], (tree) => rows(tree).flatMap((kids) => kids.filter((k, i) => isSign(k, '∘') && isOpen(k) && i && kids[i + 1] && (isCalled || (kids[i + 1].type === 'mi' && /^\p{L}{3,}$/u.test(kids[i + 1].text) && isSign(kids[i + 2], '(') && isLetter(stem(kids[i - 1])))))), { said: 'composed with' });
  });
  // ≫_K: the constant depends on K
  for (const [sign, word] of [['≪', 'is at most a constant times'], ['≫', 'is at least a constant times']]) tellEach(formulas, (tree) => allIn(tree, (y) => y.type === 'msub' && isSign(y.base, sign) && /^(?:$|is much |much-)/.test(y.base.said || '') && y.base), { said: word });
  // diag(κ_B | B ∈ ℬ) has nothing to divide
  tellEach(formulas, (tree) => rows(tree).flatMap((kids) => kids.filter((k, i) => isBar(k) && /^(?:divides|vertical bar)?$/.test(k.said || '') && isLetter(kids[i + 1]) && isSign(kids[i + 2], '∈') && holds({ type: 'mrow', kids: kids.slice(Math.max(0, i - 6), i) }, (y) => y.text === kids[i + 1].text))), { said: 'such that' });
  // O(K d |X| log |X|): the bars of an order come in pairs
  tellEach(formulas, (tree) => rows(tree).flatMap((kids) => kids.flatMap((k, i) => {
    const end = isSign(k, '(') && /^[O𝒪ΘoΩ]$/.test((stem(kids[i - 1])?.text || '').normalize('NFKC')) ? closing(kids, i) : -1;
    const bars = end < 0 ? [] : outside(kids.slice(i + 1, end), isBar).map((n) => kids[i + 1 + n]);
    return bars.length > 1 && bars.length % 2 === 0 && bars.some((y) => y.said === 'given') ? bars : [];
  })), { said: 'vertical bar' });
  // of two things in an order of preference ∼ says that nobody prefers the one
  const isOfChoice = (k) => isSign(k, '≻≿≽≺≾≼');
  if (formulas.some((x) => allIn(x.tree, (y) => isSign(y, '∼') && y.said === 'is indifferent to' && y).length) && formulas.filter((x) => allIn(x.tree, (y) => isOfChoice(y) && y).length).length > 2) tellEach(formulas, (tree) => rowsOf(tree).filter(({ of }) => !of).map(({ kids }) => kids.filter((k) => k.type !== 'mspace')).flatMap((kids) => kids.filter((k, i) => isSign(k, '∼') && /^tilde(?: sign)?$/.test(k.said || '') && i && kids[i + 1] && kids[i + 1].type !== 'mn')), { said: 'is indifferent to' });
}

/**
 * One sign, one telling. What the rules before found out place by place may
 * leave a sign between the same two letters told in two ways: p(x | y) is
 * "given" and the x | y of the next line a bar. The word of the one place holds
 * for the other, if it has it at least as often as the name of the sign, and
 * else the name for both. Where a paper names a sign mostly by its name, a
 * meaning that no sentence gives is taken back. Unlike neighbours may well be
 * told in two ways: 2 | n and {x | x > 0}.
 */
function tellOneWay(formulas, sentences) {
  const isBar = (k) => isSign(k, '|∣') && !k.pair && !k.fence;
  const isNamed = (k) => !k.said || k.said === 'vertical bar';
  /** What stands beside a sign, indices left aside: the letter of x_i and \hat{x}, the f of f(x), the · of f(·). */
  const sideOf = (kids, i, step, isBarred) => {
    const k = kids[i + step];
    const letter = stem(step < 0 && signOf(k) === ')' ? kids[brackets(kids).from[i + step] - 1] : k);
    if (isLetter(letter)) return letter.text + (signOf(k) === ')' ? '()' : '') + (step > 0 && isSign(kids[i + 2], '(') ? '(' : '');
    if (isBarred && step < 0 && k) { if (k.type === 'mn') return k.text; if (/^[)\]}]$/.test(signOf(k) || '')) return ')'; }
    return !k ? '' : isSign(k, '·⋅') ? '·' : step > 0 && !isBarred ? (k.type === 'mfrac' ? 'fraction' : isSign(k, '{|∣√') ? k.text : '') : '';
  };
  const keyOf = (kids, i) => { const [one, other] = [-1, 1].map((step) => sideOf(kids, i, step, isSign(kids[i], '|∣'))); return !one || !other ? '' : /^(?:fraction|[{|∣√])$/.test(other) ? `${shapeOf(signOf(kids[i - 1]) === ')' ? kids[brackets(kids).from[i - 1] - 1] : kids[i - 1])} ${other}` : `${one} ${other}`; };
  const rows = (x) => rowsOf(x.tree).map(({ kids, of }) => ({ kids: kids.filter((k) => k.type !== 'mspace'), of }));
  /** The signs of `is` in all formulas: { x, k, key, kids, i }. */
  const placesOf = (signs, is = (k) => isSign(k, signs)) => formulas.filter((x) => [...signs].some((c) => x.mathml?.includes(c))).flatMap((x) => rows(x).flatMap(({ kids, of }) => kids.flatMap((k, i) => (is(k) ? [{ x, k, kids, i, of, key: keyOf(kids, i) }] : []))));
  const groups = (places) => { const all = new Map(); for (const p of places) if (p.key) all.set(p.key, [...(all.get(p.key) || []), p]); return [...all.values()]; };
  const say = (places, said) => { for (const x of new Set(places.map((p) => p.x))) tellEach([x], () => places.filter((p) => p.x === x).map((p) => p.k), { said }); };

  // the only bar between its brackets: |x| log |x| has more, and h(a | b) is no division though 2 | b may be one
  const isOnly = ({ kids, i }, isInside) => {
    const { to } = brackets(kids);
    let [from, end] = [-1, kids.length];
    for (let n = i - 1; n >= 0; n--) if (to[n] > i) { [from, end] = [n, to[n]]; break; }
    // "q − 1 | D for every q | r" has one in each of its parts
    const isEnd = (k) => k.type === 'mtext' || isSign(k, ',;');
    const inner = kids.slice(from + 1, end);
    const ends = isInside ? [] : outside(inner, isEnd).map((n) => n + from + 1);
    const part = kids.slice((ends.findLast((n) => n < i) ?? from) + 1, ends.find((n) => n > i) ?? end);
    return (isInside || from < 0) && outside(part, (k) => isSign(k.type === 'mo' ? k : k.base, '|∣')).length === 1;
  };
  for (const group of groups(placesOf('|∣', isBar))) {
    const words = new Set(group.map((p) => p.k.said).filter((word) => word && word !== 'vertical bar'));
    const [word] = words;
    if (words.size === 1 && /^(?:given|divides)$/.test(word)) say(group.filter((p) => isNamed(p.k) && isOnly(p, word === 'given')), word);
  }

  const NAMES = { '∼': 'tilde sign', '≃': 'similar-or-equal sign', '⊕': 'circled plus', '⊗': 'circled times', '∘': 'circle sign', '⇒': 'double arrow', '⟹': 'double arrow', '≲': 'is less than or similar to', '≳': 'is greater than or similar to' };
  for (const [sign, name] of Object.entries(NAMES)) for (const group of groups(placesOf(sign))) {
    const count = new Map();
    for (const { k } of group) count.set(k.said || wordOf(k.text), (count.get(k.said || wordOf(k.text)) || 0) + 1);
    if (count.size < 2) continue;
    const words = [...count.keys()].filter((word) => word !== name);
    const isMeant = words.length === 1 && count.get(words[0]) >= (count.get(name) || 0);
    say(group.filter((p) => p.k.said !== (isMeant ? words[0] : name) && !(SAID_BY[p.k.said]?.test(sentences(p.x)))), isMeant ? words[0] : name);
  }

  // (X, Y) ∼ P: two things at once have no scale
  const drawn = placesOf('∼');
  const isTuple = ({ kids, i }) => { const from = signOf(kids[i - 1]) === ')' ? brackets(kids).from[i - 1] : -1; return from >= 0 && !isLetter(stem(kids[from - 1])) && outside(kids.slice(from + 1, i - 1), (k) => isSign(k, ',')).length > 0; };
  const hasLaws = drawn.filter(({ k }) => k.said === 'is distributed as').length > 2;
  say(drawn.filter((p) => p.k.said === 'scales as' && isTuple(p)), hasLaws ? 'is distributed as' : 'tilde sign');

  // 1 ≲ x ≲ 50: one word in a chain, the one for numbers where it ends in one
  for (const [sign, about] of [['≲', 'is less than or about'], ['≳', 'is greater than or about']]) {
    for (const { kids } of new Set(placesOf(sign).map(({ x, kids }) => ({ x, kids })))) {
      const chain = kids.filter((k) => isSign(k, sign));
      if (chain.length > 1 && new Set(chain.map((k) => k.said || wordOf(k.text))).size > 1 && chain.some((k) => (k.said || wordOf(k.text)) === about)) for (const x of formulas) if (rowsOf(x.tree).some((row) => row.kids.includes(chain[0]))) tellEach([x], () => chain, { said: about });
    }
  }

  // ∥h∥ ≲ 1 of a paper whose bounds are up to constants is no "about"
  for (const [sign, bound] of [['≲', 'is up to constants at most'], ['≳', 'is up to constants at least']]) {
    const all = placesOf(sign).filter(({ kids, i }) => i > 0 && kids[i + 1]);
    const others = all.filter(({ k }) => k.said !== bound);
    if (others.length && all.length - others.length >= 3 * others.length) say(others.filter(({ kids, i }) => sidesOf(kids, i)[1].some((y) => y.text === '1' || holds(y, isLetter))), bound);
  }

  for (const [sign, name] of [['⊕', 'circled plus'], ['⨁', 'circled plus'], ['⊗', 'circled times'], ['∘', 'circle sign'], ['⋀', 'big wedge'], ['⋁', 'big vee']]) {
    const all = placesOf(sign, (k) => isSign(k.type === 'mo' ? k : k.base, sign)).map((p) => ({ ...p, k: p.k.type === 'mo' ? p.k : p.k.base }));
    const wordsAt = ({ k }) => k.said || wordOf(k.text) || '';
    // ⋀ over what is equal or larger joins statements
    const isStated = ({ kids, i }) => /[⋀⋁]/.test(sign) && kids.slice(i + 1).some((y) => holds(y, (z) => isSign(z, '=≠<>≤≥∈∉⊨⊢¬∀∃→')));
    const meant = all.filter((p) => Object.keys(SAID_BY).some((word) => new RegExp(`\\b${word}\\b`).test(wordsAt(p))) && !isStated(p));
    if (meant.length && 2 * meant.length <= all.filter((p) => wordsAt(p) === name).length) say(meant.filter((p) => !Object.entries(SAID_BY).some(([word, by]) => wordsAt(p).includes(word) && by.test(sentences(p.x)))), name);
  }

  // τ_n → τ of the same two is a limit in all places, as long as it is no type
  const ways = placesOf('→⟶').filter(({ kids, i, of }) => !of && kids[i - 1] && kids[i + 1] && !kids.slice(0, i).some((k) => isSign(k, ':∶')) && !/^[()]$/.test(kids[i - 1].text || '') && !/^[()]$/.test(kids[i + 1].text || ''));
  const shape = ({ kids, i }) => `${shapeOf(kids[i - 1])} ${shapeOf(kids[i + 1])}`;
  const limits = new Set(ways.filter(({ k }) => k.said === 'goes to').map(shape));
  say(ways.filter((p) => !p.k.said && limits.has(shape(p))), 'goes to');

  // (A 𝐮) × (B 𝐰) and ∇f × ∇g of a paper that has the cross product elsewhere
  const crossed = placesOf('×');
  if (crossed.some(({ k }) => k.said === 'cross')) {
    const factorAt = (kids, i, step) => {
      const { to, from } = brackets(kids);
      const held = signOf(kids[i + step]) === (step < 0 ? ')' : '(') ? (step < 0 ? kids.slice(from[i - 1] + 1, i - 1) : kids.slice(i + 2, to[i + 1])) : sidesOf(kids, i)[step < 0 ? 0 : 1];
      return held.filter((y) => y.type !== 'mspace');
    };
    const isVectorial = (part) => part.length > 0 && part.length < 8 && !part.some((y) => isSign(y, '×,=')) && (stem(part[0])?.text === '∇' || part.some((y) => isBold(stem(y)) && /^\p{Ll}$/u.test(stem(y).text.normalize('NFKC'))));
    say(crossed.filter(({ k, kids, i, of }) => !k.said && !of && i > 0 && !!kids[i + 1] && [-1, 1].every((step) => isVectorial(factorAt(kids, i, step)))), 'cross');
  }

  // ½ □ + a beside □ = ∂^a ∂_a
  const boxes = placesOf('□');
  if (boxes.some(({ k }) => k.said === 'box')) say(boxes.filter(({ k, kids }) => !k.said && kids.length > 1), 'box');

  // σ_k² is a square in all places where it is one in many; what is a power in few may be one by what stands beside it
  const raised = new Map();
  for (const x of formulas) if (/<msu(?:p|bsup)/.test(x.mathml || '')) each([x.tree], (y) => {
    const high = highOf(y);
    if (!high || !isLetter(stem(y.base)) || high.mark || high.type === 'mo') return;
    const key = shapeOf(y);
    raised.set(key, [...(raised.get(key) || []), { x, y, high }]);
  });
  // F^{-1}(t) undoes F, H^{-1}(a + b) of a matrix is a power
  const called = new Set(placesOf('(').flatMap(({ kids, i }) => (SCRIPTED.test(kids[i - 1]?.type) && (!isBold(stem(kids[i - 1])) || !outside(kids.slice(i + 1, Math.max(i, closing(kids, i))), (k) => isSign(k, '+−-')).length) ? [shapeOf(kids[i - 1])] : [])));
  const isListed = (y) => ['0', '1', '3'].some((n) => raised.get(shapeOf({ ...y, [y.type === 'msup' ? 'script' : 'high']: { type: 'mn', text: n } }))?.some(({ high }) => high.upper));
  for (const [key, group] of raised) {
    const names = group.filter(({ high }) => high.upper).length;
    const powers = group.length - names;
    // d²(x) may be the second of some d, and x² beside x¹ or dx³ a place
    const isSquare = group[0].high.text === '2' && /^\p{Ll}$/u.test(stem(group[0].y).text.normalize('NFKC')) && !isListed(group[0].y);
    const isCounted = (isSquare || /^[−-]/.test(wordsIn(group[0].high))) && !called.has(key);
    if (names && powers > 2 && powers >= (isCounted ? names / 2 : 2 * names)) for (const { x, high } of group) if (high.upper) sayAnew(x, () => { delete high.upper; });
  }
}

/**
 * K_1-K_4; K_5-K_9: groups of one letter, each from the next on, and K_1-K_4 by itself
 * in the same paper. K_1 - K_4 of a paper without such a list is a difference.
 */
function tellNamedSpans(formulas) {
  const numberOf = (y) => (y?.type === 'msub' && isLetter(y.base) && y.script.type === 'mn' && /^\d+$/.test(y.script.text) ? Number(y.script.text) : NaN);
  const spansIn = (x) => {
    const kids = (x.tree?.type === 'mrow' ? flat(x.tree.kids) : []).filter((k) => k.type !== 'mspace' && !isSign(k, '()'));
    const parts = partsBetween(kids, ',;').filter((part) => part.length);
    const all = parts.map(([from, sign, to, ...more]) => (isSign(sign, '−-') && !more.length && !!to && from.base?.text === to.base?.text && numberOf(from) < numberOf(to) ? { sign, from: numberOf(from), to: numberOf(to), key: `${from.base.text} ${from.script.text} ${to.script.text}` } : null));
    return all.length && all.every(Boolean) ? all : [];
  };
  const having = formulas.filter((x) => /<msub>.*[−-]<\/mo>.*<msub>/.test(x.mathml || ''));
  const known = new Set(having.flatMap((x) => { const all = spansIn(x); return all.length > 1 && all.slice(1).every((span, n) => span.from === all[n].to + 1) ? all.map(({ key }) => key) : []; }));
  if (known.size) tellEach(having, (tree) => spansIn({ tree }).filter(({ key, sign }) => known.has(key) && !sign.said).map(({ sign }) => sign), { said: 'to' });
}

/**
 * {& (u, v) ∈ E | m ≥ 2, \\ & …}: the brace stands in the cell before, or is closed in a later
 * line, and the first bar behind an ∈ says "such that" as in one line. And f & ∘ g joins
 * what stands in two cells as any other ∘ of the paper.
 */
function tellAcrossCells(formulas) {
  const lines = (tree) => allIn(tree, (y) => y.type === 'mtable' && y.rows.map((row) => row.map((cell) => (cell ? flat([cell]).filter((k) => k.type !== 'mspace') : [])))).flat();
  const having = formulas.filter((x) => x.mathml?.includes('<mtable'));
  tellEach(having, (tree) => lines(tree).flatMap((cells) => {
    const kids = cells.flat();
    const open = kids.findIndex((k, i) => isSign(k, '{') && closing(kids, i) < 0);
    if (open < 0) return [];
    const inner = kids.slice(open + 1);
    const at = outside(inner, (k) => isSign(k, '|∣'))[0] ?? -1;
    const member = outside(inner, (k) => isSign(k, '∈'))[0] ?? -1;
    const bar = inner[at];
    return at > 0 && member > 0 && member < at && inner.length > at + 2 && !bar.pair && !bar.fence && (!bar.said || bar.said === 'vertical bar') && inner.slice(at + 1).some((k) => isSign(k, '=<>≤≥⩽⩾≠∈∉')) ? [bar] : [];
  }), { said: 'such that' });
  // a &∼& b: a relation in a cell of its own is no accent
  tellEach(having, (tree) => lines(tree).flatMap((cells) => cells.flatMap((kids, n) => (kids.length === 1 && isSign(kids[0], '∼') && /^(?:tilde)?$/.test(kids[0].said || '') && cells[n - 1]?.length && cells[n + 1]?.length ? [kids[0]] : []))), { said: 'tilde sign' });
  const isJoined = formulas.some((x) => allIn(x.tree, (y) => isSign(y, '∘') && y.said === 'composed with' && y).length);
  tellEach(having, (tree) => lines(tree).flatMap((cells) => cells.flatMap((kids, n) => (isSign(kids[0], '∘') && /^(?:circle)?$/.test(kids[0].said || '') && kids.length > 1 && cells[n - 1]?.length && cells[n - 1].at(-1).type !== 'mo' ? [kids[0]] : []))), { said: isJoined ? 'composed with' : 'circle sign' });
}

/**
 * \Re e(W) and \Im m(W), typed with the second letter of the name behind the sign: no
 * real part of an e, where every \Re of the paper has its e and every \Im its m. And
 * \Im m_{<0} is a set of such numbers.
 */
function tellRealParts(formulas) {
  const LETTERS = { 'ℜ': 'e', 'ℑ': 'm' };
  const places = formulas.flatMap((x) => allIn(x.tree, (y) => (y.kids || []).flatMap((k, i) => (k.type === 'mi' && LETTERS[k.text] && k.isPartOf ? [{ x, kids: y.kids, i }] : []))).flat());
  const isSecond = ({ kids, i }) => { const next = kids[i + 1]; const letter = next?.type === 'msub' ? next.base : next; return letter?.type === 'mi' && letter.text.normalize('NFKC') === LETTERS[kids[i].text]; };
  // e(W) by itself is a function of number theory: one \Re alone is no habit
  if (places.length < 2 || !places.every(isSecond) || !places.some((p) => isSign(p.kids[p.i + 2], '(') || p.kids[p.i + 2]?.fenced)) return;
  for (const x of new Set(places.map((p) => p.x))) sayAnew(x, () => {
    for (const { kids, i } of places.filter((p) => p.x === x).sort((a, b) => b.i - a.i)) {
      const [k, next] = [kids[i], kids[i + 1]];
      const isCalled = isSign(kids[i + 2], '(') || !!kids[i + 2]?.fenced;
      Object.assign(k, { text: k.text === 'ℜ' ? 'ℜ𝔢' : 'ℑ𝔪', isCalled });
      if (next.type === 'msub' || !kids[i + 2] || (kids[i + 2].type === 'mo' && !isCalled && !isSign(kids[i + 2], '[{|∣‖√'))) k.said = k.isPartOf.replace(/ of$/, '');
      kids.splice(i, 2, next.type === 'msub' ? { ...next, base: k } : k);
    }
  });
}

const OF_MAP_BEFORE = /\b(?:(?:an?|the|this|each|every|no) (?:[\p{L}-]+ ){0,3}?(?:maps?|mapping|\p{L}*morphism|functor|embedding|projection|inclusion|surjection|injection|bijection|correspondence)|(?:an?|the) \p{L}*morphism of (?:\p{L}+[\s-]){1,3})\s*$/iu;
const OF_MAP_BEHIND = /^\s*,?\s*(?:(?:that|which)\s+)?(?:is|be|becomes|are)\s+(?:an?|the)\s+(?:[\p{L}-]+ ){0,2}?(?:map|\p{L}*morphism|functor|embedding|projection|inclusion|surjection|injection|bijection)\b/iu;
/** γ_k → Γ is a limit where the words beside it say so or go on with the space it is one in. */
function tellLimits(doc) {
  const OTHERS = '=<>≤≥⩽⩾∈⊂⊆:∶↦⇒⟹⇔∀∃¬∧∨';
  /** The one arrow of a formula that has no other relation, and what stands on its sides. */
  const partsOfArrow = (tree) => {
    const kids = (tree.type === 'mrow' && !tree.fenced ? tree.kids : []).flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])).filter((k) => k.type !== 'mspace' && !isSign(k, '.,;'));
    const at = kids.findIndex((k) => isSign(k, '→⟶'));
    if (at < 1 || at === kids.length - 1 || kids[at].said || kids.some((k, n) => n !== at && (isSign(k, `→⟶${OTHERS}`) || k.type === 'mtext' || k.type === 'mtable'))) return null;
    return { kids, arrow: kids[at], before: kids.slice(0, at), after: kids.slice(at + 1) };
  };
  const isSmall = (k) => isLetter(stem(k)) && /^\p{Ll}$/u.test(stem(k).text.normalize('NFKC'));
  const isCounted = (k) => SCRIPTED.test(k.type) && [lowOf(k), highOf(k)].some((y) => /^[i-nN]$/.test(y?.text?.normalize('NFKC') || ''));
  // x → x₀, S₁ → S₂, u_k → u and f(x_n) → f(x); a space 𝒳 → 𝒴 is none of these
  const isStep = ({ before, after }) => (before.length === 1 && after.length === 1 && ((isSmall(before[0]) && isSmall(after[0])) || (isLetter(stem(before[0])) && stem(before[0]).text === stem(after[0])?.text))) || before.some((k) => isCounted(k)) || (before.length > 1 && !areObjects(before, after) && isSmall(before[0]) && isSmall(after[0]));
  const isIndexedAt = (k) => (SCRIPTED.test(k.type) && [lowOf(k), highOf(k)].some((y) => y?.type === 'mi' && [...y.text].length === 1)) || partsOf(k).some(isIndexedAt);
  const isTime = (text) => /\b(?:as|when|whenever)\s*$/i.test(text) && !/\b(?:such|same|written|known|seen|shown|given|acts?|serves?|them|(?:regard|view|defin|denot|interpret|represent|treat|express|consider|describ)ed)\s+as\s*$/iu.test(text);
  const [tending, open] = [new Set(), []];
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || !x.mathml || !/[→⟶]/.test(x.mathml)) return;
    const parts = partsOfArrow(x.tree);
    if (!parts) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    // "the map id: G → G"
    if (/[:∶]\s*$/.test(before)) return;
    const near = `${before.slice(-60).split(/[.;]\s/).at(-1)} ${after.slice(0, 40).split(/[.;](?:\s|$)/)[0]}`;
    // "invariant under x → −1": what is put for another tends nowhere
    if (/\b(?:transformations?|transforms|symmetr(?:y|ies|ic)|replac(?:e|es|ing|ement)|substitut(?:e|es|ing|ions?)|invarian(?:t|ce)|exchang(?:e|es|ing)|inversions?|dualit(?:y|ies))(?: (?:under|by|with|the|to|for|map|of))*\s*$/i.test(before)) { if (tends(parts.kids, parts.kids.indexOf(parts.arrow))) tellEach([x], () => [parts.arrow], { said: speech(parts.after[0]).startsWith('the ') ? 'right arrow' : 'to' }); return; }
    // "there is a map" R(U) → ∫ f, and H(M) → G/K "is an isomorphism": a quotient and an integral are no values there
    if (isCapital(parts.before[0]) && !isIndexedAt(parts.before[0]) && (OF_MAP_BEFORE.test(before) || OF_MAP_BEHIND.test(after))) { if (tends(parts.kids, parts.kids.indexOf(parts.arrow))) tellEach([x], () => [parts.arrow], { said: speech(parts.after[0]).startsWith('the ') ? 'right arrow' : 'to' }); return; }
    // f(x_n) → f(x) as n → ∞
    if (/^\s*(?:,\s*)?(?:as|when|whenever)\s*$/i.test(after) && /\b(?:goes to|down arrow|up arrow)\b/.test(siblings[at + 2]?.alt || '')) { tellEach([x], () => [parts.arrow], { said: 'goes to' }); return; }
    // F_c → E_t (and H_c → E_u) weakly, ℓ(F_n) → ℓ(E) in the weak operator topology
    if (/^\s*(?:weakly|strongly|uniformly|pointwise|almost (?:surely|everywhere)|a\.\s?[es]\.|in (?:the |an? )?(?:[\w*-]+ ){0,3}(?:metric|norm|topology|sense|distribution|probability|law|measure|mean)\b)/i.test(/^\s*(?:,|(?:, )?and)\s*$/.test(after) && /→|⟶/.test(siblings[at + 2]?.mathml || '') && siblings[at + 3]?.role !== 'Formula' ? textOf(siblings[at + 3] || { kids: [] }) : after) && parts.before.some(isIndexedAt)) { tellEach([x], () => [parts.arrow], { said: 'goes to' }); return; }
    // "we come near it as r → R_{warm}": one small letter after a word of time
    if (isTime(before) && parts.before.length === 1 && parts.after.length === 1 && isSmall(parts.before[0]) && isLetter(stem(parts.after[0]))) { tellEach([x], () => [parts.arrow], { said: 'goes to' }); return; }
    if (!isStep(parts)) return;
    // no word of a map there: "the limit functor X_n → X"
    const isLimit = /\bconverg|\btends?\b|\basymptotic|^\s*at (?:\p{L}+ )?infinity\b|\ba\.s\./.test(near) || (/\b(?:strongly|weakly|uniformly|pointwise|almost surely)(?![\s-]+(?!(?:in|to|on|as|and|or|for|by|if|when|with|where)\b)\p{L})/u.test(near)) || (/\blimit\b/.test(near) && !/\b(?:maps?|morphisms?|functors?|projections?)\b/.test(near)) || (/^\s*in\s*$/.test(after) && /^(?:script )?capital [CHLW] (?:sub|superscript)\b/.test(siblings[at + 2]?.alt || ''));
    // "for T → T_0", "we have D_m(t) → D_X(t)": to a value of the same letter, where nothing is changed or replaced
    const [from, to] = [parts.before[0], parts.after[0]];
    const isToOwn = isLetter(stem(from)) && stem(from).text === stem(to)?.text && !(isCounted(from) && (!(isSmall(from) || parts.before.length > 1) || [lowOf(to), highOf(to)].some((y) => /[i-nN]/.test(wordsIn(y).normalize('NFKC'))))) && (isCounted(from) || (/^[0∞∗*⋆c]$/.test(lowOf(to)?.text || '') && !lowOf(from)) || (isSmall(from) && !lowOf(from) && !highOf(from) && isLetter(lowOf(to)) && /^[a-hp-zα-ω]$/.test(lowOf(to).text.normalize('NFKC'))) || /^[∞∗*⋆]$/.test(highOf(to)?.text || '')) && !(highOf(from)?.type === 'mrow' || highOf(from)?.type === 'mn')
      && (/\b(?:let(?:ting)?|for|with|if|where|have|get|obtain|since|because|that|then|so|limit|case)\s*(?:,\s*)?$/i.test(before) || (/^\s*(?:,|(?:, )?(?:and|or))\s*$/.test(before) && /\bgoes to\b/.test(siblings[at - 2]?.alt || ''))) && !/\b(?:maps?|morphisms?|functors?|projections?|shift\w*|substitut\w+|replac\w+|rescal\w+|scaling|transform\w*|symmetr\w+|steps?|updat\w+|chang\w+|transitions?|exchang\w+|invarian\w+|rules?|reactions?|decays?)\b/i.test(near);
    // "since b_n → M": a small letter counted by n loses its index
    const isOfTerms = parts.before.length === 1 && parts.after.length === 1 && isSmall(from) && /^[ijkmntN]$/.test(lowOf(from)?.text?.normalize('NFKC') || '') && isLetter(to)
      && /\b(?:let(?:ting)?|for|with|if|where|have|get|obtain|since|because|that|then|so|case)\s*(?:,\s*)?$/i.test(before) && !/\b(?:maps?|morphisms?|edges?|arrows?|transitions?|steps?|moves?|reactions?|decays?|replac\w+|substitut\w+|states?|graphs?|nodes?|vertex|vertices)\b/i.test(near);
    if (isTime(before) || isLimit || isToOwn || isOfTerms) { tellEach([x], () => [parts.arrow], { said: 'goes to' }); if (parts.before.some(isIndexedAt)) tending.add(shapeOf(x.tree)); }
    else if (!/\b(?:maps?|mapping|morphisms?|homomorphisms?|functors?|projections?|arrows?|edges?|embeddings?|inclusions?|transitions?|steps?|decays?|replac\w+|substitut\w+)\b/i.test(near)) open.push({ x, arrow: parts.arrow });
  });
  // P_ε → P of laws that converge, said so in one sentence and only named in the next
  for (const { x, arrow } of open) if (tending.has(shapeOf(x.tree))) tellEach([x], () => [arrow], { said: 'goes to' });
}

/**
 * c → a⁻ is a limit from below and x → 0⁺ one from above: under a limit, where
 * the arrow is told to tend, and where words ask for it. A charge, π → μ⁺, the
 * parity of a state, 1⁻ → 0⁺, the next state x → x⁺, the part s → (4 − s)⁺ and
 * a map f : c → a⁺ are none.
 */
function tellSides(doc) {
  const isRaised = (y) => SCRIPTED.test(y?.type) && isSign(highOf(y), '+−-') && !highOf(y).mark;
  const isSmall = (k) => isLetter(stem(k)) && !stem(k).upright && /^\p{Ll}$/u.test(stem(k).text.normalize('NFKC'));
  const isEnd = (k) => !k || k.type === 'mtext' || isSign(k, ',;.)]}') || (k.type === 'mo' && k.role === 'rel');
  // w⁺ that stands somewhere without an arrow before it is a name, and no side of w
  const names = new Set();
  eachElement(doc, (x) => { if (x.role === 'Formula' && x.tree && /[+−-]<\/mo>/.test(x.mathml || '')) for (const kids of [[x.tree], ...rowsOf(x.tree).map((y) => y.kids)]) kids.forEach((k, i) => { if (isRaised(k) && !isSign(kids[i - 1], '→⟶') && isLetter(stem(k))) names.add(wordsIn(k)); }); });
  /** The sign that says from which side, and whether the arrow has yet to be told as a limit. */
  const sideAt = (kids, i, isUnder, isAsked) => {
    if (!isSign(kids[i], '→⟶') || i < 1) return null;
    const end = isSign(kids[i + 1], '([') ? closing(kids, i + 1) : i + 1;
    const goal = kids[end];
    if (end <= i || !isRaised(goal) || !isEnd(kids[end + 1])) return null;
    const side = highOf(goal);
    if (names.has(wordsIn(goal))) return null;
    if (isUnder) return { side };
    const start = kids.slice(0, i).findLastIndex((k) => isSign(k, ',;:∶') || (k.type === 'mo' && k.role === 'rel') || k.type === 'mtext') + 1;
    const from = kids.slice(start, i);
    if (isSign(kids[start - 1], ':∶') && kids[start - 1].said !== 'such that') return null;
    if (from.some((k) => isRaised(k)) || !from.length || stem(from[0]).type === 'mn') return null;
    const isTold = kids[i].said === 'goes to' || (!kids[i].said && tends(kids, i));
    const isOwn = !(end === i + 1 && lowOf(goal)) && from.some((k) => isLetter(stem(k)) && kids.slice(i + 1, end + 1).some((y) => holds(y, (z) => z.text === stem(k).text)));
    if (stem(goal).type === 'mn') return isTold ? { side } : null;
    if (isTold && kids[i].said) return { side };
    return isAsked && !isOwn && from.length === 1 && isSmall(from[0]) && (end > i + 1 || isSmall(goal)) ? { side, arrow: kids[i] } : null;
  };
  // y → a⁺ is from above where the limit for y → a⁺ is
  const goals = new Set();
  const tellAll = (isAgain) => eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || !x.mathml || !/[→⟶]/.test(x.mathml)) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    const near = `${before.slice(-60).split(/[.;]\s/).at(-1)} ${after.slice(0, 40).split(/[.;](?:\s|$)/)[0]}`;
    const isAsked = (isAgain || /\b(?:let(?:ting)?|for|as|when|whenever|if|limit|case)\s*(?:,\s*)?$/i.test(before) || (/^\s*(?:,|(?:, )?(?:and|or))\s*$/.test(before) && /\bgoes to\b/.test(siblings[at - 2]?.alt || ''))) && !/\b(?:maps?|morphisms?|functors?|transitions?|reactions?|decays?|scattering|processe?s?|channels?)\b/i.test(near);
    const found = rowsOf(x.tree).flatMap(({ kids, of }) => kids.map((_, i) => (isAgain && !goals.has(wordsIn(kids[i + 1])) ? null : sideAt(kids, i, /^(?:lim|sup|inf|max|min)/.test(of?.base?.text || ''), isAsked)))).filter((one) => one && !one.side.mark);
    if (/[:∶]\s*$/.test(before) || !found.length) return;
    sayAnew(x, () => { for (const { side, arrow } of found) { side.mark = side.text === '+' ? 'from above' : 'from below'; if (arrow) arrow.said = 'goes to'; } });
    for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => { if (isSign(kids[i - 1], '→⟶') && /^from (?:above|below)$/.test(highOf(k)?.mark || '')) goals.add(wordsIn(k)); });
  });
  tellAll(false);
  if (goals.size) tellAll(true);
}

/**
 * ∀j ∈ J : b_j > 0 has a pause at its colon, and ∃j ∈ J : b_j > 0 a "such that";
 * ∀f : A → B is of maps. Of ∃h : Y and ∀x : A. P(x) the colon says what h and x are
 * of, and where a paper types one so, each x : A of it may be a type, x : y = z too.
 */
function tellQuantified(all) {
  const formulas = all.filter((x) => /[:∶]/.test(x.mathml));
  let hasTypes = false;
  const colonsIn = (tree, sign, isOfType = false) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => {
    if (!isSign(k, ':∶') || (k.said && !/^(?:such that|colon)$/.test(k.said)) || isSign(kids[i + 1], '=')) return false;
    const { from } = brackets(kids);
    let at = i - 1;
    const isStop = (k) => isSign(k, ':∶;|∣') || (k.type === 'mo' && /^[∀∃∄]/.test(k.text));
    while (at >= 0 && !isStop(kids[at]) && !(from[at] < 0 && isSign(kids[at], '([{⟨'))) at = from[at] >= 0 ? from[at] - 1 : at - 1;
    const end = kids.findIndex((y, n) => n > i && isSign(y, '.,;:∶') && !isInside(kids, i, n));
    const behind = kids.slice(i + 1, end < 0 ? undefined : end);
    const isStated = (part) => part.some((y) => (y.type === 'mo' && (y.role === 'rel' || /^[=<>≤≥⩽⩾≠∈∉⊂⊆∀∃¬]/.test(y.text))) || holds(y, (z) => isSign(z, '=<>≤≥⩽⩾≠∈∉')));
    if (kids[at]?.type !== 'mo' || !sign.includes(kids[at].text[0]) || at > i - 2 || !behind.length || kids[at + 1].type === 'mtext' || isSign(kids[at + 1], '−-')) return false;
    const isIn = isStated(kids.slice(at + 1, i));
    if (isOfType) return !isIn && !isStated(behind) && isSign(kids[end], '.,') && end < kids.length - 1;
    return (isIn || (isStated(behind) && !hasTypes)) && !behind.some((y) => isSign(y, '→⟶↦↪↠'));
  }));
  hasTypes = formulas.some((x) => colonsIn(x.tree, '∀∃∄', true).length);
  tellEach(formulas, (tree) => colonsIn(tree, '∀'), { said: ',' });
  tellEach(formulas, (tree) => colonsIn(tree, '∃∄'), { said: 'such that' });
}

/** What the field calls a sign where the paper says the word: weak convergence, a number of things, a map behind another. */
function tellByField(doc, formulas, own, facts) {
  const speaks = (is) => own.some((x) => is.test(textOf(x)));
  const at = (sign, isIt) => (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => k.type === 'mo' && !k.said && sign.test(k.text) && isIt(kids, i)));
  const isIn = (sign) => formulas.some((x) => sign.test(x.mathml));
  if (isIn(/[⇀]/) && speaks(/\bweak(?:ly)?(?:[-*∗⋆ ]|(?![-*∗⋆ ])\W+star|star)*\s*(?:converg|limit|sequential|compact|in\b)|\bconverg\w*\s+(?:\w+\s+)?weakly\b|\bweakly(?:[-*∗⋆ ]|star)*\s*(?:[.,;)]|$)/i)) {
    const isBetween = (kids, i) => i > 0 && !!kids[i + 1] && isOfSequence(sidesOf(kids, i));
    tellEach(formulas, at(/^⇀$/, isBetween), { said: 'converges weakly to' });
    tellEach(formulas, at(/^⇀\u0338$/, isBetween), { said: 'does not converge weakly to' });
  }
  // ρ(x_t) ↛ 0: a number is a limit, and no end of an edge
  const isNumber = (kids, i) => i > 0 && (kids[i + 1]?.type === 'mn' || kids[i + 1]?.text === '∞' || (isSign(kids[i + 1], '+−-') && (kids[i + 2]?.type === 'mn' || kids[i + 2]?.text === '∞')));
  if (isIn(/↛|[→⟶]\u0338/)) tellEach(formulas, at(/^(?:↛|[→⟶]\u0338)$/, isNumber), { said: 'does not go to' });
  // T_M → 0 with M → ∞ below the arrow
  for (const x of formulas) if (/<munder[^>]*><mo[^>]*>[→⟶]<\/mo>/.test(x.mathml)) sayAnew(x, () => { let isTold = false; for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => { const goal = i && kids[i + 1] && k.type === 'munder' && !k.accent && !k.said && isSign(k.base, '→⟶') && tending({ base: { type: 'mi', text: 'lim' }, script: k.script.type === 'mrow' ? k.script : { type: 'mrow', kids: [k.script] } }); if (goal) { k.said = `goes to, as ${speech(goal)},`; isTold = true; } }); return isTold; });
  if (isIn(/[#♯]/)) {
    const counts = at(/^[#♯]$/, (kids, i) => isSign(kids[i + 1], '{'));
    // ♯A, where ♯{…} counts too; M ♯ N is a sum of two
    const isCounting = new Set(formulas.flatMap((x) => counts(x.tree).map((k) => k.text)));
    tellEach(formulas, at(/^[#♯]$/, (kids, i) => isSign(kids[i + 1], '{') || (isCounting.has(kids[i].text) && !kids[i].said && isCapital(kids[i + 1]) && (!kids[i - 1] || (kids[i - 1].type === 'mo' && !isSign(kids[i - 1], ')]}'))))), { said: 'the number of' });
  }
  // x^{(i → 1)} is x with a 1 for its i, as x^{(i → b)} is: nothing tends there; f^{(n → ∞)} does
  const isPut = (kids, i) => i === 2 && isSign(kids[0], '([') && closing(kids, 0) === kids.length - 1 && isLetter(stem(kids[1])) && /^[i-m]$/.test(stem(kids[1]).text.normalize('NFKC')) && !kids.some((k) => k.text === '∞');
  if (isIn(/[→⟶]/)) tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids, of }) => (of && isLetter(stem(of)) ? kids.filter((k, i) => isSign(k, '→⟶') && (!k.said || k.said === 'goes to') && isPut(kids, i)) : [])), { said: 'to' });
  // the map ♯ typed \# in one place and \sharp in another
  if (isIn(/<mo[^>]*>♯<\/mo>/)) tellEach(formulas, at(/^#$/, (kids, i) => isSign(kids[i + 1], '∘(:') || isSign(kids[i - 1], '∘')), { said: 'sharp' });
  if (isIn(/∘/)) {
    const maps = new Set(formulas.flatMap((x) => rowsOf(x.tree).flatMap(({ kids }) => (isLetter(stem(kids[0])) && isSign(kids[1], ':∶') && kids.some((k) => /^[→⟶↪↠]$/.test(k.text || '')) ? [stem(kids[0]).text] : []))));
    const isMap = (k) => isLetter(stem(k)) && maps.has(stem(k).text);
    // g_t ∘ s_t is a product where the paper multiplies entry by entry; (v ∘ Φ)(x) is applied to x
    const multiplies = speaks(/\b(?:hadamard|schur)\b|\b(?:element|entry|component|coordinate|point)[-‐ ]?wise\b/i);
    const isApplied = (kids, i) => isSign(kids[i - 2], '(') && isSign(kids[i + 2], ')') && isSign(kids[i + 3], '(');
    if (maps.size && !multiplies) tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => { const [one, other] = [isMap(kids[i - 1]), isMap(kids[i + 1])]; return isSign(k, '∘') && k.said === 'circle sign' && ((one && other) || ((one || other) && isApplied(kids, i))); })), { said: 'composed with' });
    const isSure = (k) => isSign(k, '∘') && (k.said || 'composed with') === 'composed with';
    const nameAt = (k) => (isLetter(stem(k)) ? stem(k).text.normalize('NFKC') : '');
    // S_i ∘ S_{i−1} ∘ ⋯ ∘ S_0 has one word
    const chained = (tree) => rowsOf(tree).flatMap(({ kids }) => {
      const at = kids.flatMap((k, i) => (isSign(k, '∘') ? [i] : []));
      const chains = [];
      for (const i of at) { const last = chains.at(-1)?.at(-1); if (last !== undefined && !kids.slice(last + 1, i).some((k) => k.type === 'mtext' || k.role === 'rel' || isSign(k, ',;:=+−-'))) chains.at(-1).push(i); else chains.push([i]); }
      return chains.filter((chain) => chain.some((i) => isSure(kids[i]))).flatMap((chain) => chain.map((i) => kids[i]).filter((k) => k.said === 'circle sign'));
    });
    // and what is composed once is so in the next formula, S_2 ∘ S_1 ∘ R and R ∘ S_1
    for (let more = 3; more > 0; more--) {
      tellEach(formulas, chained, { said: 'composed with' });
      if (multiplies || facts.hasProductOfEntries) break;
      const composed = new Set(formulas.flatMap((x) => rowsOf(x.tree).flatMap(({ kids }) => kids.flatMap((k, i) => { const pair = [nameAt(kids[i - 1]), nameAt(kids[i + 1])]; return isSure(k) && (pair.every(Boolean) || pair.some((name, n) => name && /^[⋯…]$/.test(kids[i - 1 + 2 * (1 - n)]?.text || ''))) ? pair.filter(Boolean) : []; }))));
      tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '∘') && k.said === 'circle sign' && composed.has(nameAt(kids[i - 1])) && composed.has(nameAt(kids[i + 1])))), { said: 'composed with' });
    }
  }
  // the v × B of vectors is told so wherever the two stand
  const pairAt = (kids, i) => [kids[i - 1], kids[i + 1]].map((k) => (isLetter(stem(k)) ? stem(k).text.normalize('NFKC') : '')).join('×');
  const crossed = new Set(formulas.flatMap((x) => rowsOf(x.tree).flatMap(({ kids }) => kids.flatMap((k, i) => (isSign(k, '×') && k.said === 'cross' ? [pairAt(kids, i)] : [])))));
  if (crossed.size) tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '×') && !k.said && /^.×.$/u.test(pairAt(kids, i)) && crossed.has(pairAt(kids, i)))), { said: 'cross' });
  // the ℘ of a momentum is no function ℘(z) of Weierstrass
  const isCalled = (x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => stem(k)?.text === '℘' && isSign(kids[i + 1], '(') && isLetter(stem(kids[i + 2])) && !isCapital(kids[i + 2])));
  if (isIn(/℘/) && !formulas.some(isCalled) && !speaks(/\bweierstra|\belliptic\b|\blattices?\b|\bdoubly[- ]periodic\b|\bmodular\b|\btorus\b/i)) tellEach(formulas, (tree) => allIn(tree, (y) => y.text === '℘' && !y.said && y), { said: 'script p' });
  // "converges weakly$^*$"
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || !/^superscript (?:star|asterisk)$/.test(x.alt || '')) return;
    const before = siblings[siblings.indexOf(x) - 1];
    if (before && before.role !== 'Formula' && /\bweak(?:ly)?-?$/i.test(textOf(before))) sayAnew(x, () => { x.tree.said = 'star'; });
  });
}

/**
 * Signs whose name in the paper's own words leaves one meaning: #S beside "the
 * cardinality", KL(P ‖ Q) beside "divergence", μ_{Y|X} beside "conditional",
 * f ∗ g beside "convolution", ⟨S | R⟩ beside "presentation", x ∨ y beside "join".
 */
function tellNamed(formulas, own, facts) {
  const isIn = (sign) => formulas.some((x) => sign.test(x.mathml));
  const speaks = (is) => own.some((x) => is.test(textOf(x)));
  const isUntold = (k) => !k.said || /^(?:vertical bar|double vertical bar|parallel sign|hash)$/.test(k.said);
  const at = (sign, isIt) => (tree) => rowsOf(tree).flatMap((row) => { const kids = row.kids.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => k.type === 'mo' && !k.pair && (!k.fence || (i > 0 && i < kids.length - 1)) && isUntold(k) && sign.test(k.text) && isIt(kids, i, row)); });
  const isClosed = (k) => isSign(stem(k) || k, ')]}');
  /** The bracket that holds the place `i`, or -1. */
  const holding = (kids, i) => { const { from } = brackets(kids); let n = i - 1; while (n >= 0 && !isSign(kids[n], '([{⟨')) n = from[n] >= 0 ? from[n] - 1 : n - 1; return n; };
  // M # N, and not the second of #S #T
  const isBetween = (kids, i) => i > 0 && isCapital(kids[i - 1]) && !isSign(kids[i - 2], '#');
  // #S and #(S ∩ T), where no # joins two knots and none is the class of problems #P
  if (isIn(/#/) && speaks(/\bcardinalit(?:y|ies)\b|\bnumber\s+of\b|\b(?:finite\s+)?order\s+of\b/i) && !speaks(/\bconnected\s+sums?\b|#\s?P(?:-|\s+(?:hard|complete|problem))|\bcounting\s+complexity\b/i) && (speaks(/\bcardinalit(?:y|ies)\b/i) || !formulas.some((x) => at(/^#$/, (kids, i) => isBetween(kids, i) && isCapital(kids[i + 1]))(x.tree).length))) {
    // 2 #S and λ #S as well, and no M # N
    tellEach(formulas, at(/^#$/, (kids, i) => !isBetween(kids, i) && !isClosed(kids[i - 1] || {}) && (isCapital(kids[i + 1]) || isSign(kids[i + 1], '(') || (isLetter(stem(kids[i + 1])) && isSign(kids[i + 2], '(')))), { said: 'the number of' });
  }
  // D_{KL}(P ‖ Q); the one of Jensen and Shannon has no side that the other is measured from
  if (isIn(/[‖∥|∣]<\/mo>/)) {
    const isMeasured = speaks(/\bKullback\b|\bKL\b|\brelative[- ]entrop(?:y|ies)\b|\bR[eé]nyi\b|\b[fα]-?\s?divergences?\b|\bBregman\b/i);
    const isRelative = speaks(/\brelative[- ]entrop(?:y|ies)\b/i);
    const nameOf = (k) => `${stem(k)?.text?.normalize('NFKC') || ''}${lowOf(k) ? `_${wordsIn(lowOf(k)).normalize('NFKC')}` : ''}`;
    const isOne = (kids, i) => { const open = holding(kids, i); const close = closing(kids, open); return open > 0 && close > i + 1 && i > open + 1 && !kids.some((k, n) => n !== i && n > open && n < close && k.text === kids[i].text && holding(kids, n) === open) ? nameOf(kids[open - 1]) : ''; };
    if (isMeasured) {
      tellEach(formulas, at(/^[‖∥]$/, (kids, i) => /^(?:[DdHRKI]|D?KL|Ent)(?:_(?!.*J).*)?$/.test(isOne(kids, i))), { said: 'relative to' });
      tellEach(formulas, at(/^[|∣]$/, (kids, i) => (isRelative ? /^(?:[DHS]|D?KL|Ent)(?:_(?!.*J).*)?$/ : /^(?:D?KL|D_KL)$/).test(isOne(kids, i))), { said: 'relative to' });
    }
    // μ_{Y|X}, whatever it is of Y
    if (facts.speaksOfChance && speaks(/\bconditional(?:ly)?\b/i)) tellEach(formulas, at(/^[|∣]$/, (kids, i, { of }) => !!of && i > 0 && i < kids.length - 1 && kids.every((k, n) => n === i || isCapital(k) || isSign(k, ','))), { said: 'given' });
    // ⟨S | R⟩: generators and relations
    if (isIn(/⟨/) && speaks(/\bpresentations?\b/i) && speaks(/\b(?:groups?|monoids?|semigroups?)\b/i) && !speaks(/\b(?:quantum|Hilbert|Dirac|bra-?ket)\b/i)) {
      tellEach(formulas, at(/^[|∣]$/, (kids, i) => { const open = holding(kids, i); return isSign(kids[open], '⟨') && kids.findIndex((k) => isSign(k, '⟩')) > i + 1 && i > open + 1 && kids.slice(open + 1, i).every((k) => isLetter(stem(k)) || isSign(k, ',…⋯')) && !(i === open + 2 && isSign(kids[i + 2], '⟩') && !isCapital(kids[i - 1])); }), { said: 'subject to' });
    }
  }
  // f ∗ g, where nothing else is joined so: no free product, no number
  if (isIn(/[∗*]<\/mo>/) && speaks(/\bconvol(?:ution|ve)/i) && !speaks(/\bconvolutional\b|\bfree\s+products?\b|\bamalgam|\bMoyal\b|\bstar[- ]products?\b/i)) {
    const isBetween = (kids, i) => i > 0 && !!kids[i + 1] && !isSign(kids[i - 1], '([{,;=') && !isSign(kids[i + 1], ')]},;=');
    const isOfNumbers = formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '∗*') && (kids[i - 1]?.type === 'mn' || kids[i + 1]?.type === 'mn'))));
    // ln L ∗ (1 − ε): a bracket with a number beside it is a factor
    const isNumberAt = (kids, i) => { const { from, to } = brackets(kids); return [[i + 1, to[i + 1]], [from[i - 1], i - 1]].some(([a, b]) => a >= 0 && b > a && !isLetter(stem(kids[a - 1])) && kids.slice(a + 1, b).some((k) => k.type === 'mn')); };
    // 𝒥 ∗ α(x) is 𝒥_α(x) mistyped: a parameter is not convolved
    const isFunction = (k) => (isLetter(stem(k)) && !/^[αβγελτω]$/.test(stem(k).text.normalize('NFKC'))) || isSign(stem(k) || k, '()');
    if (!isOfNumbers) tellEach(formulas, (tree) => rowsOf(tree).flatMap((row) => { const kids = row.kids.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => isSign(k, '∗*') && (!k.said || /^(?:asterisk|star)/.test(k.said)) && isBetween(kids, i) && !isNumberAt(kids, i) && isFunction(kids[i - 1]) && isFunction(kids[i + 1])); }), { said: 'convolved with' });
  }
}

/** π(· | s) says "given" as p(a | s) does, and C e^{−λT} or what a root comes to is the size of something and no law. */
function tellChances(formulas, facts) {
  const at = (sign, isIt) => (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, sign) && isIt(k, kids, i)));
  const isCondition = (k, kids, i) => !k.pair && !k.fence && (!k.said || k.said === 'vertical bar') && isSign(kids[i - 1], '·⋅•∙') && isSign(kids[i - 2], '([') && isLetter(stem(kids[i - 3])) && !!kids[i + 1] && closing(kids, i - 2) > i + 1;
  if (facts.speaksOfChance || formulas.some((x) => allIn(x.tree, (y) => isSign(y, '|∣') && y.said === 'given' && !y.isGuess && y).length)) tellEach(formulas, at('|∣', isCondition), { said: 'given' });
  const isWave = (y) => y.text === 'exp' || (y.type === 'msup' && y.base.text === 'e' && y.script.type !== 'mo');
  const isNoLaw = (k, kids, i) => {
    if (k.said !== 'is distributed as') return false;
    const [before, after] = sidesOf(kids, i).map((part) => part.filter((y) => y.type !== 'mspace'));
    return (before.length === 1 && /^m(?:sqrt|root)$/.test(before[0].type)) || outside(after, isWave).some((n) => n > 0);
  };
  tellEach(formulas, at('∼', isNoLaw), { said: 'tilde sign' });
}

/** ⊙, ∘ or ⊗ by itself and "denotes the element-wise product" beside it: then it says so between two things, and by itself what it looks like. */
function tellEntrywise(doc, formulas, own) {
  const PRODUCT = String.raw`(?:(?:element|entry|component|coordinate|point)[-‐ ]?wise|hadamard|schur)(?:\s*\([^()]{1,30}\))?\s+(?:\p{L}+\s+)?(?:multiplications?|products?)`;
  const NAMES = { '⊙': 'circled dot', '∘': 'circle sign', '⊗': 'circled times' };
  const OTHERS = { '∘': /\b(?:compositions?|compos(?:es?|ing)|composed\s+(?:with|maps?|functions?)|\p{L}*morphisms?|functors?)\b|\b(?:is|be|are)\s+(?:an?|the|two)\s+(?:\p{L}+\s+)?maps?\b(?!\s+of\b)/iu, '⊗': /\btensor(?:s|ed|ing)?\b|\bKronecker\b|\bouter\s+products?\b/i };
  const found = new Map(); // sign -> the letters that stand at it near the place that says so
  const rowsWith = (tree, sign) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.flatMap((k, i) => (isSign(k, sign) ? [[kids[i - 1], kids[i + 1]]] : [])); });
  eachElement(doc, (x, siblings) => {
    const sign = x.role === 'Formula' && x.tree ? (x.tree.type === 'mrow' && x.tree.kids.length === 1 ? x.tree.kids[0] : x.tree) : null;
    if (sign?.type !== 'mo' || !NAMES[sign.text]) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    if (new RegExp(String.raw`^\s*\(?(?:is|are|denotes?|means?|represents?|stands? for|indicates?|refers? to|as|for|the|being|:|,)(?:\s+(?:the|an?|used|for|to|denote|usual))*\s+${PRODUCT}`, 'iu').test(after) || new RegExp(String.raw`${PRODUCT}\s*(?:\(|,|by|as|operator|is (?:denoted|written|indicated) (?:by|as|with))?\s*$`, 'iu').test(before)) {
      const at = formulas.indexOf(x);
      const letters = found.get(sign.text) || new Set();
      const beside = (list) => list.find((y) => rowsWith(y.tree, sign.text).length);
      for (const near of [beside(formulas.slice(Math.max(0, at - 12), at).reverse()), beside(formulas.slice(at + 1, at + 13))]) for (const k of near ? rowsWith(near.tree, sign.text).flat() : []) if (isLetter(stem(k))) letters.add(stem(k).text);
      found.set(sign.text, letters);
    }
  });
  // f ∘ g may be two functions there as well
  const areFunctions = (kids, i) => [kids[i - 1], kids[i + 1]].every((k) => /^[fgh]$/.test(k?.text?.normalize('NFKC') || ''));
  for (const [sign, letters] of found) {
    // ρ ∘ τ of two maps in the same paper: only what has a letter of those places is multiplied so
    const isOther = !!OTHERS[sign] && own.some((x) => OTHERS[sign].test(textOf(x)));
    // R ∘ Z + (1 − R) ∘ C: one product, though a bracket hides the letter at the second
    const isSame = (kids) => !isOther || kids.some((k, i) => isSign(k, sign) && [kids[i - 1], kids[i + 1]].some((x) => letters.has(stem(x)?.text)));
    tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, sign) && i > 0 && kids[i + 1] && !isSign(kids[i - 1], '([,') && !(sign === '∘' && areFunctions(kids, i)) && isSame(kids))), { said: 'elementwise times' });
    tellEach(formulas, (tree) => { const only = tree.type === 'mrow' && tree.kids.length === 1 ? tree.kids[0] : tree; return [...(isSign(only, sign) ? [only] : []), ...allIn(tree, (k) => isOther && isSign(k, sign) && !/^(?:elementwise times|composed with)$/.test(k.said || '') && k)]; }, { said: NAMES[sign] });
  }
}

/** What do(V := v) does to V; r ⊥ u that is independent in one place is so in all, and what follows a bar there is given; X ↷ of an action. */
function tellActs(formulas, own) {
  const at = (sign, isIt) => (tree) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => isSign(k, sign) && isIt(k, kids, i)); });
  const isDo = (k) => /^do$/.test(k?.text || '');
  tellEach(formulas, at('≔', (k, kids, i) => { const open = kids.slice(0, i).findLastIndex((y) => isSign(y, '([{')); return open > 0 && (isDo(kids[open - 1]) || (kids[open - 1].text === 'o' && kids[open - 2]?.text === 'd')); }), { said: 'is set to' });
  const pairAt = (kids, i) => [kids[i - 1], kids[i + 1]].map((k) => (isLetter(stem(k)) ? stem(k).text : ' ')).join('');
  const isAlone = (k) => isLetter(stem(k));
  const independent = new Set(formulas.flatMap((x) => rowsOf(x.tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.flatMap((k, i) => (isSign(k, '⊥') && k.said === 'is independent of' ? [pairAt(kids, i)] : [])); })));
  if (independent.size) {
    tellEach(formulas, at('⊥', (k, kids, i) => i > 0 && !!kids[i + 1] && /^(?:perpendicular sign|is perpendicular to)$/.test(k.said || '') && isAlone(kids[i - 1]) && isAlone(kids[i + 1]) && independent.has(pairAt(kids, i))), { said: 'is independent of' });
    tellEach(formulas, at('|∣', (k, kids, i) => !k.pair && !k.fence && (!k.said || k.said === 'vertical bar') && isSign(kids[i - 2], '⊥') && kids[i - 2].said === 'is independent of' && isAlone(kids[i + 1])), { said: 'given' });
  }
  if (own.some((x) => /\bacts?\s+on\b|\bgroups?\s+acts?\b|\b(?:group|left|right)\s+actions?\b|\bactions?\s+of\b/i.test(textOf(x)))) for (const [sign, said] of [['↷', 'acts on'], ['↶', 'is acted on by']]) tellEach(formulas, at(sign, (k, kids, i) => i > 0 && !!kids[i + 1] && !k.said && [kids[i - 1], kids[i + 1]].every((y) => y.type !== 'mo' || isSign(y, '()'))), { said });
  // a ∅ b: what joins two things is no set
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => k.text === '∅' && !k.said && i > 0 && [kids[i - 1], kids[i + 1]].every((y) => isLetter(stem(y)) && !stem(y).operator)); }), { said: 'empty-set sign' });
  // f ≈ g beside M/≈ or [f]_≈ is no nearness
  const isOpen = (y) => !y.said || /^(?:is )?approximately$/.test(y.said);
  const isRelation = formulas.some((x) => allIn(x.tree, (y) => (isSign(y, '≈') && y.said === 'equivalence') || (SCRIPTED.test(y.type) && isSign(lowOf(y), '≈'))).length);
  if (isRelation) tellEach(formulas, at('≈', (k, kids, i) => i > 0 && !!kids[i + 1] && isOpen(k) && !sidesOf(kids, i).some((part) => part.some((y) => allIn(y, (z) => z.type === 'mn' && z.text !== '0').length))), { said: own.some((x) => /\bequivalen(?:ce\s+(?:relation|class)|t\b)/i.test(textOf(x))) ? 'is equivalent to' : 'double tilde' });
  // [f]_≈ and the relation by itself
  const lone = (tree) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.length === 1 && isSign(kids[0], '≈') && isOpen(kids[0]) ? kids : []; });
  // "≈ 5 hours" stays
  if (isRelation) tellEach(formulas, (tree) => (isSign(tree, '≈') && isOpen(tree) ? [tree] : [...lone(tree), ...allIn(tree, (y) => SCRIPTED.test(y.type) && isSign(lowOf(y), '≈') && isOpen(lowOf(y)) && lowOf(y))]), { said: 'double tilde' });
}

/** :φ²: of a paper that has things in normal order, each between two colons; f : X → Y has one, and an arrow behind it. */
function tellOrdered(formulas) {
  const ordered = (tree) => rowsOf(tree).flatMap(({ kids }) => {
    if (kids.filter((k) => isSign(k, ':∶')).length < 2 || kids.some((k) => isSign(k, '→⟶↦'))) return [];
    const found = [];
    for (let i = 0; i < kids.length; i++) {
      if (!isSign(kids[i], ':∶')) continue;
      let to = i + 1;
      while (to < kids.length && !isSign(kids[to], ':∶,;=≔')) to = isSign(kids[to], '([{⟨') ? Math.max(closing(kids, to), to) + 1 : to + 1;
      if (to < i + 2 || !isSign(kids[to], ':∶')) return [];
      found.push([kids[i], kids[to]]);
      i = to;
    }
    return found;
  });
  tellEach(formulas, (tree) => ordered(tree).map(([begin]) => begin), { said: 'normal order of' });
  tellEach(formulas, (tree) => ordered(tree).map(([, end]) => end), { said: 'end normal order' });
}

const OPTIMUM = /^(?:arg\s*)?(?:min|max|inf|sup)(?:imi[sz]e)?$/i;
/** "s.t." is "subject to" under a minimum and behind one, and "such that" in a set, behind ∃ and wherever nothing is made least; "w.r.t." is always the same. */
function tellConditions(formulas) {
  const isOptimum = (y) => allIn(y, (z) => /^m(?:i|text)$/.test(z.type) && OPTIMUM.test(z.text.trim()) && z).length > 0;
  let isBehind = false; // the formula before is a problem, whose conditions may stand in one of their own
  for (const x of formulas) {
    const found = [];
    let isProblem = false;
    for (const { kids, of } of rowsOf(x.tree)) {
      const isUnder = !!of && isOptimum(of.base || { type: 'mrow', kids: [] });
      kids.forEach((k, i) => {
        if (k.type !== 'mtext') return;
        if (/^\s*w\.\s?r\.\s?t\.?\s*$/i.test(k.text)) found.push([k, 'with respect to']);
        if (!/^\s*s\.\s?t\.?\s*:?\s*$/i.test(k.text)) return;
        const before = kids.slice(0, i);
        const own = before.slice(before.findLastIndex((y) => isSign(y, '{∃∀')) + 1);
        const isFirst = !before.some((y) => y.type !== 'mspace');
        found.push([k, isUnder || own.some(isOptimum) || (isFirst && (isBehind || isOptimum(x.tree))) ? 'subject to' : 'such that']);
      });
    }
    isProblem = isOptimum(x.tree);
    isBehind = isProblem;
    if (found.length) sayAnew(x, () => { for (const [k, word] of found) k.meant = word; });
  }
}

/**
 * f|_S and f|S are f on S where the paper has f as a map and S as a set: f|_T of
 * an energy at a temperature stays. In {f|S : f ∈ F} the bar behind the map then
 * parts nothing, and the sign that does is "such that".
 */
function tellRestrictions(formulas, saysRestricted) {
  const rows = formulas.filter((x) => /[|∣]/.test(x.mathml || '') || /[→⟶↪↠∈⊂⊆⊃⊇∩∪]/.test(x.mathml || '')).flatMap((x) => rowsOf(x.tree).map(({ kids }) => kids.filter((k) => k.type !== 'mspace')));
  const nameOf = (k) => (isLetter(stem(k)) ? stem(k).text : '');
  const [maps, sets] = [new Set(), new Set()];
  for (const kids of rows) {
    if (nameOf(kids[0]) && isSign(kids[1], ':∶') && kids.some((k) => isSign(k, '→⟶↪↠'))) { maps.add(nameOf(kids[0])); sets.add(nameOf(kids[2])); }
    kids.forEach((k, i) => {
      if (isSign(k, '∈∉⊂⊆⊊⊃⊇∩∪')) sets.add(nameOf(kids[i + 1]));
      if (isSign(k, '⊂⊆⊊⊃⊇∩∪')) sets.add(nameOf(kids[i - 1]));
    });
  }
  // f|_S = g|_S: a map too
  for (const kids of rows) kids.forEach((k, i) => { if (isSign(k, '=') && [kids[i - 1], kids[i + 2]].every((y) => y?.type === 'msub' && isSign(y.base, '|∣')) && maps.has(nameOf(kids[i - 2])) && nameOf(kids[i + 1])) maps.add(nameOf(kids[i + 1])); });
  const isSet = (parts, isAnySet) => parts.length > 0 && !parts.some((k) => k.type === 'mo' && !isSign(k, '∩∪∖\\×∂()¯')) && parts.some((k) => isCapital(k)) && parts.every((k) => k.type === 'mo' || (isCapital(k) && stem(k).type === 'mi' && (isAnySet || sets.has(nameOf(k)))));
  const isBar = (k) => isSign(k, '|∣') && !k.pair;
  const barsIn = (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.flatMap((k, i) => (k.type === 'msub' && isBar(k.base) && nameOf(kids[i - 1]) && (saysRestricted || maps.has(nameOf(kids[i - 1]))) && isSet(k.script.type === 'mrow' ? k.script.kids : [k.script], saysRestricted && maps.has(nameOf(kids[i - 1]))) ? [k.base] : []));
  });
  // {f | f|S = 0} was taken for the value |f|
  const crossed = (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const [brace, f, first, g, bar, set, sign] = all.filter((k) => k.type !== 'mspace');
    return isSign(brace, '{') && first?.pair && first.pair === bar?.pair && maps.has(nameOf(f)) && nameOf(f) === nameOf(g) && isCapital(set) && sets.has(nameOf(set)) && isSign(sign, '=≠≤≥<>∈') ? [first, bar] : [];
  });
  tellEach(formulas, crossed, { said: 'such that', pair: undefined });
  tellEach(formulas, barsIn, { said: 'restricted to' });
  // {g ∈ M, g|C = h} and {g : A → B, g|C = h}: the condition has begun, and the bar stands behind the letter the set is of
  const begunIn = (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.flatMap((k, i) => {
      const from = isBar(k) ? kids.slice(0, i).findLastIndex((y) => isSign(y, '{')) : -1;
      return from >= 0 && i > from + 4 && nameOf(kids[from + 1]) && isSign(kids[from + 2], ':∶∈') && isSign(kids[i - 2], ',|∣') && nameOf(kids[i - 1]) === nameOf(kids[from + 1]) && nameOf(kids[i - 1]) !== nameOf(kids[i + 1]) && isCapital(kids[i + 1]) && isSign(kids[i + 2], '=≠≡≤≥<>∈') ? [k] : [];
    });
  });
  tellEach(formulas, begunIn, { said: 'restricted to' });
  // f|_N(n) is no N(n)
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => k.type === 'msub' && k.base.said === 'restricted to' && isSign(kids[i + 1], '('))), { isCalled: true });
  // without an index only of what is typed as a map, and of a set by its letter: p(f | S) and {A | B} are not told
  const looseIn = (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    /** Whether the bar stands in a call, ℙ[P = M | Q = N], or tells what a set is of: {K | K : 𝒪(Y)}; {f|S : f ∈ F} tells it behind its colon. */
    const isCondition = (i) => {
      let depth = 0;
      for (let n = i - 1; n >= 0; n--) { if (isSign(kids[n], ')]}')) depth++; else if (isSign(kids[n], '([{') && --depth < 0) { if (n && kids[n - 1].type !== 'mo') return true; break; } }
      return nameOf(kids[i - 1]) === nameOf(kids[i + 1]) || (isSign(kids[i - 2], '{') && isSign(kids[i + 2], ':∶|∣') && !kids.slice(i + 3).some((y) => nameOf(y) === nameOf(kids[i - 1])));
    };
    return kids.flatMap((k, i) => (isBar(k) && !isCondition(i) && maps.has(nameOf(kids[i - 1])) && kids[i - 1].type === 'mi' && isCapital(kids[i + 1]) && sets.has(nameOf(kids[i + 1])) && (i === 1 || isSign(kids[i - 2], '{=,(|∣')) && (!kids[i + 2] || isSign(kids[i + 2], '=,:∶|∣})')) && !(isSign(kids[i - 2], '(') && kids[i - 3] && kids[i - 3].type !== 'mo') ? [{ k, kids, i }] : []));
  });
  tellEach(formulas, (tree) => looseIn(tree).map(({ k }) => k), { said: 'restricted to' });
}

const UNITS = /^(?:[kMGTm]?eV|[kMGT]?Hz|[kcmnfµμ]m|[mnpfµμ]s|[kMG]?pc|[kMG]?yr|[mµμ]?Jy|[npfa]b|[mµμn]?K|k?g|k?J|[kM]?W|erg|dex|dB|days?|hours?|years?)$/;
/** What the signs of a paper that measures say beside a unit, a number and an error, and □ before a field. */
function tellMeasured(formulas, own) {
  const speaks = (is) => own.some((x) => is.test(textOf(x)));
  const at = (sign, isIt) => (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, sign) && isIt(k, kids, i)));
  const behind = (kids, i) => sidesOf(kids, i)[1].filter((y) => y.type !== 'mspace' && !isSign(y, '.,;'));
  const isUnit = (y) => (y?.type === 'mtext' || (y?.type === 'mi' && y.upright)) && y.text.trim().length > 1 && UNITS.test(y.text.trim());
  // κ ∼ keV and M ∼ 𝒪(10⁴) have a size, and no law
  const isSize = (part) => (part.length === 1 && isUnit(part[0])) || (/^O$/.test(stem(part[0])?.text?.normalize('NFKC') || '') && isSign(part[1], '(') && part.length > 3 && part.slice(2, -1).every((y) => y.type === 'mn' || (y.type === 'msup' && y.base.type === 'mn' && y.script.type !== 'mi') || isSign(y, '×·⋅−')));
  tellEach(formulas, at('∼', (k, kids, i) => i > 0 && /^(?:is distributed as|scales as|tilde sign)$/.test(k.said || '') && isSize(behind(kids, i))), { said: 'is of the order of' });
  // ε(k) ∼ O(k³)
  tellEach(formulas, at('∼', (k, kids, i) => i > 0 && k.said === 'scales as' && /^[O𝒪]$/u.test(stem(kids[i + 1])?.text?.normalize('NFKC') || '') && isSign(kids[i + 2], '(')), { said: 'is of the order of' });
  // r ≃ {1.7, 4.2}; Ker f ≃ {±1} is a group
  const isOfNumbers = (part) => part.length > 2 && isSign(part[0], '{([') && part.slice(1, -1).every((y) => y.type === 'mn' || isSign(y, ',−-±') || /^[…⋯]$/.test(y.text || '')) && part.some((y) => y.type === 'mn' && !/^[01]$/.test(y.text));
  tellEach(formulas, at('≃', (k, kids, i) => i > 0 && !isCapital(kids[i - 1]) && k.said !== 'is approximately equal to' && isOfNumbers(kids.slice(i + 1).filter((y) => y.type !== 'mspace' && !isSign(y, '.;')))), { said: 'is approximately equal to' });
  // stat ⊕ sys, 10 %/√E ⊕ 1 %: errors, added by their squares
  if (speaks(/\b(?:uncertaint(?:y|ies)|systematics?|quadrature|resolution)\b/i)) {
    const isError = (y) => !!y && (/^m(?:n|text|frac)$/.test(y.type) || isSign(y, '%') || (SCRIPTED.test(y.type) && /^\p{L}{3,}$/u.test(wordsIn(lowOf(y)).trim())));
    tellEach(formulas, at('⊕', (k, kids, i) => k.said !== 'circled plus' && isError(kids[i - 1]) && isError(kids[i + 1])), { said: 'circled plus' });
  }
  // □φ and □_g φ, of a field; the □p of logic is for others to tell, and □ABCD is a figure
  const hasFields = speaks(/\b(?:waves?|(?:scalar|tensor|gauge|massless|massive|field) (?:fields?|equations?)|metrics?|space-?times?|curvature|gravit\w+|klein|d['’]?alembert\w*)\b/i);
  const isField = (y) => isLetter(stem(y)) && !isCapital(y);
  const isBox = (y) => isSign(y, '□') && !y.said;
  const boxes = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.flatMap((k, i) => (isField(kids[i + 1]) && (isBox(k) || (/^m(?:sub|sup|subsup)$/.test(k.type) && isBox(k.base))) ? [isBox(k) ? k : k.base] : [])));
  if (hasFields && formulas.some((x) => boxes(x.tree).length)) tellEach(formulas, (tree) => [...new Set([...boxes(tree), ...allIn(tree, (y) => /^m(?:sub|subsup)$/.test(y.type) && isBox(y.base) && y.base)])], { said: 'box' });
}

/** One sign has one name in a paper: what one place left open is told as the others are, unless the paper has the sign for two things. */
function tellOneName(formulas, isMeasured, hasEstimates = false, isOfClasses = false) {
  const wordAt = (k) => k.said || wordOf(k.text);
  /** The places of a sign between two things, none of them a number, that has the word of `is`. */
  const places = (tree, sign, is) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => k.type === 'mo' && k.text === sign && is(wordAt(k)) && kids[i + 1] && i > 0 && (kids[i - 1].type !== 'mo' || /^[)\]}⟩|∣‖∥]$/.test(kids[i - 1].text))
    && sidesOf(kids, i).every((part) => part[0]?.type !== 'mn' && part.some((y) => holds(y, isLetter)))));
  const wordsAt = (sign) => { const all = new Map(); for (const x of formulas) if (x.mathml.includes(sign)) for (const k of places(x.tree, sign, () => true)) all.set(wordAt(k), (all.get(wordAt(k)) || 0) + 1); return all; };
  // f ≲ g; T ≲ 5 is about so much
  for (const [sign, ...both] of [['≲', 'is less than or about', 'is less than or similar to'], ['≳', 'is greater than or about', 'is greater than or similar to']]) {
    const all = wordsAt(sign);
    const [about, similar] = both.map((word) => all.get(word) || 0);
    if (about && similar) tellEach(formulas, (tree) => places(tree, sign, (word) => both.includes(word)), { said: both[about > similar ? 0 : 1] });
  }
  // J ≃ θD of a paper whose other ≃ are near: "asymptotically" was a word beside it; with a limit in the formula, or of a law, it stays
  // L(t) ≃ −√(2Dt log t) is a law in t
  const isLawIn = (kids, k) => {
    const [before, after] = sidesOf(kids, kids.indexOf(k));
    const at = before.findIndex((y) => isSign(y, '('));
    return at > 0 && isSign(before[at + 2], ')') && isLetter(before[at + 1]) && after.some((y) => holds(y, (z) => isLetter(z) && z.text === before[at + 1].text));
  };
  const nears = (word) => (tree) => rowsOf(tree).flatMap(({ kids }) => (kids.some((k) => isSign(k, '→⟶')) ? [] : kids.filter((k) => isSign(k, '≃') && k.said === word && !isLawIn(kids, k))));
  const [asymptotic, near] = ['is asymptotically equal to', 'is approximately equal to'].map((word) => formulas.reduce((n, x) => n + nears(word)(x.tree).length, 0));
  if (asymptotic && near > 9 && near > 9 * asymptotic) tellEach(formulas, nears('is asymptotically equal to'), { said: 'is approximately equal to' });
  // a law is told by what stands behind the sign, and G ≃ H is not about H: only one kind of scale or likeness is carried on
  for (const [sign, open, isKind] of [['∼', 'tilde sign', /^(?:scales as|is equivalent to)$/], ['≃', 'similar-or-equal sign', /^is (?:(?:homotopy )?equivalent|isomorphic) to$/]]) {
    const all = wordsAt(sign);
    const known = [...all.keys()].filter((word) => word !== open && !/^(?:is )?about$/.test(word));
    // that M has the size of 10⁴ takes nothing from a law of scale, and says nothing of y ∼ y₀ + ε y₁
    const others = known.filter((word) => word !== 'is of the order of');
    // Γ ≃ g² m of a paper that measures is near; of G ≃ H and f ≃ g nobody knows
    const isMeasuredPart = (part) => part.length > 1 || (!!part[0] && !isCapital(part[0]) && (SCRIPTED.test(part[0].type) || !/^[f-h]$/.test(part[0].text?.normalize('NFKC') || '')));
    if (sign === '≃' && isMeasured && others.every((word) => word === 'is approximately equal to')) tellEach(formulas, (tree) => { const free = places(tree, sign, (word) => word === open); return rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => free.includes(k) && sidesOf(kids, i).every(isMeasuredPart))); }, { said: 'is approximately equal to' });
    // "a loss of ∼ΔH"
    const isScale = others[0] === 'scales as';
    if (sign === '∼' && (isScale ? others.length === 1 : known.length === 1 && !others.length)) tellEach(formulas, (tree) => (tree.type === 'mrow' && tree.kids.length > 1 && isSign(tree.kids[0], sign) && wordAt(tree.kids[0]) === open && isLetter(stem(tree.kids[1])) ? [tree.kids[0]] : []), { said: 'about' });
    if (others.length !== 1 || !isKind.test(others[0])) continue;
    // x ∼ y of a class says nothing of a reach d ∼ k: only two of one kind are equivalent, too, and (g, φ) ∼ (e^λ g, φ + dλ), which has all its letters again
    const areAlike = (kids, k) => {
      const sides = sidesOf(kids, kids.indexOf(k)).map((part) => part.filter((y) => !isSign(y, '.,;')));
      const [one, other] = sides.map((part) => new Set(part.flatMap((y) => allIn(y, (z) => isLetter(z) && z.text.normalize('NFKC')))));
      if (areOfOneKind(...sides) || (one.size > 0 && [...one].every((name) => other.has(name)))) return true;
      if (!isOfClasses) return false;
      // φ(τ) ∼ τ, and A ⊗ B ∼ C ⊗ D or s;π ∼ t;π, built alike
      const at = kids.indexOf(k);
      const shapeOf = (part) => part.filter((y) => y.type !== 'mspace' && !isSign(y, '.')).map((y) => (y.type === 'mo' ? y.text : isLetter(stem(y)) ? `${y.type}${isCapital(y) ? 'A' : 'a'}` : ' ')).join();
      const [left, right] = kids.length < 24 && kids.filter((y) => y.type === 'mo' && y.role === 'rel' && !isSign(y, ';,')).length === 1 ? [kids.slice(0, at), kids.slice(at + 1)].map(shapeOf) : [];
      return (other.size > 0 && [...other].every((name) => one.has(name))) || (!!left && left.includes(',') && left === right && !left.includes(' '));
    };
    // h ∼ L² and E ∼ a k^{−5/3} are laws of scale; n + O(ε²), N/2 and (1 + 0.3) L are only near
    const isLaw = (kids, k) => {
      const [before, after] = sidesOf(kids, kids.indexOf(k)).map((part) => part.filter((y) => !isSign(y, '.,;')));
      const allLetters = (part) => part.flatMap((y) => allIn(y, (z) => isLetter(z) && z.text.normalize('NFKC')));
      // the k of E_k ∼ k^{−5/3} says which E
      const names = new Set(before.map(stem).filter(isLetter).map((y) => y.text.normalize('NFKC')));
      const isPower = (y) => SCRIPTED.test(y.type) && highOf(y) && highOf(y).type !== 'mo' && !highOf(y).upper;
      const isBareOrder = /^[OΘ]$/.test(stem(after[0])?.text?.normalize('NFKC') || '') && isSign(after[1], '(');
      // t ∼ L²/D sets two times equal in a paper of such estimates
      if (hasEstimates && new Set(allLetters(after)).size > 1) return false;
      return !isBareOrder && after.some((y) => holds(y, isPower)) && !outside(after, (y) => isSign(y, '+−-±')).some((n) => n > 0) && !allLetters(after).some((name) => names.has(name));
    };
    tellEach(formulas, (tree) => { const open0 = places(tree, sign, (word) => word === open); return isScale || sign === '∼' ? rowsOf(tree).flatMap(({ kids }) => kids.filter((k) => open0.includes(k) && (isScale ? isLaw(kids, k) : areAlike(kids, k)))) : open0; }, { said: others[0] });
  }
}

/**
 * δ | N below a product and ℓ | (e − 1): once a bar of the paper divides, so
 * does each that stands between a number and an integer reckoned from others.
 * f | U may be a map on U, and (a | b) anything.
 */
function tellDivisors(formulas, says) {
  // ∏_{δ | N}, a bar between two letters and nothing else below a product
  const isProduct = (x) => {
    const kids = /^m(?:under|sub)/.test(x.type) && isSign(x.base, '∏∑') ? (lowOf(x) || x.low || x.script)?.kids : null;
    return kids?.length === 3 && /^[dδ]$/.test(stem(kids[0])?.text?.normalize('NFKC') || '') && isSign(kids[1], '|∣') && isLetter(kids[2]);
  };
  if (says.isOfChance || !formulas.some((x) => /\bdivides\b/.test(x.alt) || (/[|∣]<\/mo>/.test(x.mathml) && holds(x.tree, isProduct)))) return;
  const isLetterOf = (k, isIt) => isLetter(stem(k)) && isIt.test(stem(k).text.normalize('NFKC'));
  const isEnd = (k) => isSign(k, ',;.=<>≤≥⩽⩾≠≡∈') || k.type === 'mtext';
  // a_{i|j} is a at i, given j
  const isOfIndices = (kids, i, of) => !!of && isLetter(stem(of)) && !isSign(of, '∏∑') && [kids[i - 1], kids[i + 1]].every((k) => isLetterOf(k, /^[i-n]$/));
  const isInteger = (k) => k.type === 'mn' || isLetter(stem(k)) || isSign(k, '+−-·⋅()') || /^(?:gcd|lcm)$/.test(k.text || '') || (SCRIPTED.test(k.type) && isSign(k.base, ')'));
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids, of }) => kids.filter((k, i) => {
    if (!isSign(k, '|∣') || k.pair || k.fence || (k.said && k.said !== 'vertical bar') || i < 1 || isOfIndices(kids, i, of) || (i > 1 && !isEnd(kids[i - 2]))) return false;
    const end = kids.findIndex((y, n) => n > i && isEnd(y) && !isInside(kids, i, n));
    const behind = kids.slice(i + 1, end < 0 ? undefined : end);
    if (!behind.length || !behind.every((y, n) => isInteger(y) || isInside(kids, i, i + 1 + n)) || kids.some((y, n) => n > 1 && n !== i && signOf(y) === k.text && !isEnd(kids[n - 2]))) return false;
    const isNumber = kids[i - 1].type === 'mn' || isLetterOf(kids[i - 1], /^[a-dk-nqpvwπλℓδ𝔭𝔮𝔞𝔡eitjrsz]$/u);
    return isNumber || (isLetterOf(kids[i - 1], /^\p{Ll}$/u) && !!lowOf(kids[i - 1]) && !isCapital(behind[0]));
  })), { said: 'divides' });
}

/** What else ∧ and ∨ join in a paper that speaks of it: the elements of a lattice, forms, spaces, the earlier of two times, the lesser of two numbers. */
const JOINS_OTHERS = /\b(?:(?:semi-?)?lattices?|exterior|wedge|smash|stopping times?|(?:vector|cross) products?|Grassmann\w*|multivectors?|Clifford|differential (?:\w+-)?forms?|[k2]-forms?|(?:Heyting|quantale|residuated)\w*)\b|[∧∨][^.;]{0,40}\b(?:min|max|inf|sup|join|meet)|\b(?:min|max|inf|sup|join|meet)[^.;]{0,40}[∧∨]/i;
/** The same in the sentence of a formula. */
const ARE_COMPARED = /\b(?:joins?|meets?|min|max|minim\w+|maxim\w+|infim\w+|suprem\w+|sup|inf|smaller|larger|lesser|greater|least|largest|smallest|stopping|truncat\w+)\b/i;

/**
 * "and" and "or" are said of a ∧ and a ∨ by its place: with a relation, a
 * negation or a named predicate on both sides, x > 0 ∧ y > 0, beside a ⊢, behind a
 * ∀, in a rule of inference, and in a sentence about clauses and conditions.
 * Elsewhere it is told by its look, which is true of statements too: \land is
 * typed for the lesser of two as well, and ⇒ is a sign of lattices. A paper
 * that shows one of them to join numbers, norms, times or elements has "and"
 * between two relations alone; in one with several places that are certain and
 * none that speaks against it the others follow.
 */
function tellJoins(formulas, own, doc) {
  const isJoin = (y) => y.type === 'mo' && !y.mark && ((y.text === '∧' && (!y.said || y.said === 'wedge')) || (y.text === '∨' && (!y.said || y.said === 'vee')));
  const joining = formulas.filter((x) => /[∧∨]/.test(x.mathml || '') && allIn(x.tree, (y) => isJoin(y) && y).length);
  if (!joining.length) return;
  /** The rows with a ∧ or ∨, and whether each stands in an index or in a rule of inference, whose name, ∧I, is beside it. */
  /** Two lines of a display between which a ∧ or ∨ stands, at the end of the one or the beginning of the other: they go on as one. */
  const goingOn = (x) => {
    // \left[ … \right. ends in the next line
    const isOpen = (y) => !y.fenced || !(y.kids[0]?.fence && y.kids.at(-1)?.fence);
    const flat = (y) => (!y ? [] : y.type === 'mrow' && isOpen(y) && !y.named ? y.kids.flatMap(flat) : [y]);
    const isSpace = (k) => k.type === 'mspace';
    const lines = (x.type === 'mtable' && x.lines ? x.rows : []).map((row) => { const kids = row.flatMap(flat).filter((k) => !k.number); return kids.slice(Math.max(0, kids.findIndex((k) => !isSpace(k))), kids.findLastIndex((k) => !isSpace(k)) + 1); }).filter((line) => line.length);
    return lines.slice(1).map((line, n) => ({ kids: [...lines[n], ...line], between: [lines[n].at(-1), line[0]].filter(isJoin) })).filter(({ between }) => between.length);
  };
  const rowsIn = (tree) => { const found = []; const visit = (x, isIndex, isInRule) => { for (const two of goingOn(x)) found.push({ ...two, isIndex, isInRule }); const kids = x.kids || (x.type === 'mo' ? [x] : []); if (kids.some(isJoin)) found.push({ kids, isIndex, isInRule }); for (const y of partsOf(x)) if (y.type !== 'mo') visit(y, isIndex || (SCRIPTED.test(x.type) && y !== x.base), isInRule || (x.type === 'mfrac' && isRule(x)) || (y.type === 'mrow' && kids.some((k) => k.type === 'mfrac' && isRule(k)))); }; visit(tree, false, false); return found; };
  const rows = new Map(joining.map((x) => [x, rowsIn(x.tree)]));
  const besideOf = new Map();
  const asked = new Set(joining);
  eachElement(doc, (x, siblings) => {
    if (!asked.has(x)) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    besideOf.set(x, `${before.slice(-90).split(/[.;]\s/).at(-1)} ${after.slice(0, 70).split(/[.;](?:\s|$)/)[0]}`);
  });
  // the lesser of 1 and t, of two norms, of τ and T
  const isMeasure = (part) => part.length > 0 && !part.some(isRelated) && (isSign(stem(part[0]) || part[0], '‖∥⦀|∣') || part.some((k) => k.type === 'mn' && k.text !== '𝟏') || /^[τσ]$/.test(stem(part[0])?.text?.normalize('NFKC') || ''));
  // π ∧ π = [F, F]/[F, R] and α ∧ β = 0 are things, and so are dx ∧ dy, dα = β ∧ γ and what an integral holds
  const isThing = ({ kids }) => kids.some((k, i) => isJoin(k) && isLetter(kids[i - 1]) && ((kids[i + 1]?.type === 'mi' && isSign(kids[i + 2], '=') && kids[i + 3]?.text === '0' && !isSign(kids[i - 2], '∧∨')) || (kids[i - 1].text === kids[i + 1]?.text && (i === 1 ? isSign(kids[3], '=') && kids[4]?.text !== kids[0].text : !kids[i + 2] && isSign(kids[i - 2], '=') && kids[i - 3]?.text !== kids[i - 1].text))))
    || (kids.some((k, i) => k.text === 'd' && isLetter(stem(kids[i + 1]))) && kids.some((k, i) => isJoin(k) && !statesBoth(kids, i))) || kids.some((k) => isSign(stem(k) || k, '∫∮'));
  // ω = ∑_σ (−1)^σ x_σ(1) ∧ … ∧ x_σ(k): a sum is made of things
  const isOfSum = ({ kids }) => kids.some((k, i) => isJoin(k) && !statesBoth(kids, i) && [-1, 1].some((step) => { const part = partBeside(kids, i, step); return part.slice(part.findLastIndex(isRelated) + 1).some((y) => isSign(stem(y) || y, '∑')); }));
  const joinsOthers = own.some((x) => JOINS_OTHERS.test(textOf(x))) || joining.some((x) => ARE_COMPARED.test(besideOf.get(x) || '') || rows.get(x).some((row) => isThing(row) || isOfSum(row) || row.kids.some((k, i) => isJoin(k) && [-1, 1].some((step) => isMeasure(partBeside(row.kids, i, step))))));
  /** The signs of a formula that are certain by their place, and whether one is so by its form alone. */
  const certain = new Map(joining.map((x) => {
    const isStated = !joinsOthers && STATEMENTS.test(besideOf.get(x) || '');
    const and = new Set();
    let isByForm = false;
    for (const row of rows.get(x)) {
      const { kids, isIndex, isInRule } = row;
      if (isThing(row)) continue;
      // ∀x (P(x) ∧ Q(x)) and Γ ⊢ A ∧ B; a ∀ behind it only says for which
      const [from, turnstile] = isIndex ? [-1, -1] : ['∀∃∄', '⊢⊨⊬⊭⊩'].map((signs) => kids.findIndex((k) => isSign(k, signs)));
      kids.forEach((k, i) => {
        if (!isJoin(k)) return;
        const shows = statesBoth(kids, i, joinsOthers) || isInRule || turnstile >= 0 || (!isIndex && !joinsOthers && ((from >= 0 && from < i) || [-1, 1].some((step) => isSign(partBeside(kids, i, step)[0], '¬'))));
        if (shows || (isStated && !isIndex)) and.add(k);
        isByForm ||= shows && !isIndex;
      });
    }
    // φ ∧ ψ ∧ ¬χ: beside one statement stand others
    if (!joinsOthers) for (const { kids } of rows.get(x)) if (kids.some((k) => and.has(k))) for (const k of kids) if (isJoin(k)) and.add(k);
    // and what goes on in the next line goes on with statements
    if (and.size) for (const row of rows.get(x)) if (row.between && !isThing(row) && !isOfSum(row)) row.between.forEach((k) => and.add(k));
    return [x, { and, isByForm }];
  }));
  // where three places and half of all are statements, one of them by its form, and nothing speaks against it, a X_{t ∧ T} or an a ∧ b + 1, the others are of the same logic
  const all = [...certain.values()].filter(({ and }) => and.size);
  const isReckoned = ({ kids }) => kids.some((k, i) => isJoin(k) && [-1, 1].some((step) => { const part = partBeside(kids, i, step); return !part.some(isRelated) && part.some((y) => isSign(y, '+−') || isSign(stem(y) || y, '∑∏')); }));
  const isOfLogic = !joinsOthers && all.length > 2 && all.length >= joining.length / 2 && all.some(({ isByForm }) => isByForm)
    && !joining.some((x) => rows.get(x).some((row) => isReckoned(row) || (row.isIndex && row.kids.length > 2 && row.kids.some((k) => isJoin(k) && !certain.get(x).and.has(k)))));
  // "the join x ∨ y" and a ∨ b := max{a, b}: one is not told without the other, and neither where a formula joins forms or statements
  const isOfForms = own.some((x) => /\b(?:exterior|wedge|smash)\s+(?:products?|powers?|algebras?|derivatives?)\b|\bdifferential\s+(?:\w+-)?forms?\b|\b(?:\d|[a-zA-Z])-forms?\b|\bsymplectic\s+forms?\b/i.test(textOf(x)));
  const defines = (words, sign) => own.some((x) => new RegExp(`\\b(?:${words})\\b[^.;:=]{0,40}${sign}|${sign}[^.;]{0,30}(?:=|\\b(?:denotes?|is|be|for)\\b)[^.;]{0,25}\\b(?:${words})\\b`, 'i').test(textOf(x)));
  const isOfOrder = !isOfForms && !joining.some((x) => rows.get(x).some((row) => isThing(row) || isOfSum(row))) && (defines('joins?|maximum|max|supremum', '∨') || defines('meets?|minimum|min|infimum', '∧'));
  // the larger of two numbers, in a paper that knows no lattice
  const isOfNumbers = isOfOrder && !own.some((x) => /\b(?:joins?|meets?)\b|\b(?:semi-?)?lattices?\b/i.test(textOf(x)));
  const isOfElements = (tree) => new Set(!isOfOrder ? [] : rowsOf(tree).flatMap(({ kids }) => (kids.some((k) => isSign(k, '⇒⟹⇔⟺¬⊢⊨∀∃')) ? [] : kids.filter((k, i) => isJoin(k) && i > 0 && !!kids[i + 1] && !isSign(kids[i - 1], '([{,;') && !isSign(kids[i + 1], ')]},;') && ![-1, 1].every((step) => partBeside(kids, i, step).some(isRelated))))));
  for (const x of joining) {
    const { and } = certain.get(x);
    if (isOfLogic) for (const { kids, isIndex } of rows.get(x)) if (!isIndex) for (const k of kids) if (isJoin(k)) and.add(k);
    const [told, by] = [[...and].filter((k) => k.said), allIn(x.tree, (y) => isJoin(y) && !y.said && !and.has(y) && y)];
    const ofOrder = [...isOfElements(x.tree)].filter((k) => !and.has(k));
    for (const [sign, said] of isOfNumbers ? [['∧', 'min'], ['∨', 'max']] : [['∧', 'meet'], ['∨', 'join']]) { const these = ofOrder.filter((k) => k.text === sign); if (these.length) tellEach([x], () => these, { said, called: said }); }
    // forms and spaces: what ∧ is there has this name
    if (isOfForms) for (const y of allIn(x.tree, (z) => isSign(z, '∧') && !and.has(z) && z)) y.isNamed = true;
    if (told.length) tellEach([x], () => told, { said: undefined, called: undefined });
    for (const [sign, said] of [['∧', 'wedge'], ['∨', 'vee']]) { const these = by.filter((k) => k.text === sign && !k.said); if (these.length) tellEach([x], () => these, { said, called: said }); }
    // ψ ∧ ⋀_k φ_k: the large one as the small
    if (!and.size) for (const [sign, said] of [['⋀', 'big wedge'], ['⋁', 'big vee']]) { const these = allIn(x.tree, (y) => isSign(y, sign) && !y.said && y); if (these.length) tellEach([x], () => these, { said, called: said }); }
  }
}

/** Whether a sign relates two things. */
const isRelated = (k) => (k.role === 'rel' ? !isSign(k, '|∣:∶→⟶') : /^[=<>≤≥⩽⩾≠∈∉⊂⊆∼≡≈]\u0338?$/.test(stem(k)?.text || k.text || ''));
/** What stands on one side of the sign at `i`, up to a comma, a gap, words, another ∧ or the bracket around it, in the order it is written; what brackets right beside the sign hold instead of these. */
function partBeside(kids, i, step) {
  const part = [];
  let depth = 0;
  for (let n = i + step; kids[n] && part.length < WIDEST; n += step) {
    // {0, 1}^n: its last bracket has the script
    const bracket = stem(kids[n]) || kids[n];
    if (isSign(bracket, step < 0 ? ')]}' : '([{')) depth++;
    else if (isSign(bracket, step < 0 ? '([{' : ')]}') && --depth < 0) break;
    else if (!depth && (isSign(kids[n], ',;∧∨') || (kids[n].type === 'mspace' && part.length > 0) || (kids[n].type === 'mtext' && (/[\s,]/.test(kids[n].text.trim()) || /^\s*(?:and|or|if|iff|for|with|where|when|then|but|as|so|hence|thus|while|und|oder|et|ou|y|o|e)\s*$/i.test(kids[n].text))))) break;
    if (kids[n].type !== 'mspace') part.push(kids[n]);
  }
  if (step < 0) part.reverse();
  return isSign(part[0], '([{') && isSign(part.at(-1), ')]}') ? part.slice(1, -1) : part.length === 1 && part[0].fenced ? part[0].kids.slice(1, -1) : part;
}
/** Whether the relations nearest to the ∧ at `i` are of two kinds, a ≤ b ∧ c = d; ∈ and ≠ stand in no chain, nor do a ≥ and a ≤. */
const isMixed = (kids, i) => { const [last, next] = [partBeside(kids, i, -1).findLast(isRelated), partBeside(kids, i, 1).find(isRelated)]; return !!last && !!next && last.text !== next.text && ![last, next].some((k) => isSign(k, '∈∉≠')) && !['<≤⩽', '>≥⩾'].some((up, n, all) => isSign(last, up) && isSign(next, all[1 - n])); };
/** What brackets of their own right beside the ∧ at `i` hold, (f(x) = y) ∧, and nothing where they hold an argument, g(x = y) ∧. A relation in these is a statement in any paper; one behind them is none, (a + b) ∧ c = d. */
function heldBeside(kids, i, step) {
  let from = i + step;
  while (kids[from]?.type === 'mspace') from += step;
  if (kids[from]?.fenced) return kids[from].kids.slice(1, -1);
  let depth = 0;
  for (let n = from; kids[n] && Math.abs(n - from) < WIDEST; n += step) {
    if (isSign(kids[n], step < 0 ? ')]' : '([')) depth++;
    else if (isSign(kids[n], step < 0 ? '([' : ')]')) depth--;
    if (depth) continue;
    const behind = kids[n + step];
    return n !== from && (step > 0 || !behind || behind.type === 'mspace' || isSign(behind, '([{,;∧∨¬')) ? kids.slice(Math.min(from, n) + 1, Math.max(from, n)) : [];
  }
  return [];
}
/** Whether both sides of the ∧ at `i` are statements: with a relation, denied, or a predicate by its name. a ≤ b ∧ c = d may be one chain, and so may a ≤ b ∧ c ≤ d among elements and numbers; behind a number, x ≥ 0 ∧ y ≥ 0, neither is. */
const statesBoth = (kids, i, isAmongOthers = false) => !(kids[i - 1]?.type !== 'mn' && isMixed(kids, i)) && [-1, 1].every((step) => {
  const part = partBeside(kids, i, step);
  const isDoubted = isAmongOthers && kids[i - 1]?.type !== 'mn';
  // f(x = a ∧ b) = c: what relates in other brackets counts for nothing here
  const relates = (all, is) => { let depth = 0; return all.some((k) => { if (isSign(k, '([{')) depth++; else if (isSign(stem(k) || k, ')]}')) depth--; return !depth && is(k); }); };
  const has = relates(part, (k) => (isDoubted ? isSign(k, '∈∉≠<>') : isRelated(k))) || (isDoubted && relates(heldBeside(kids, i, step), isRelated));
  return has || isSign(part[0], '∀∃∄') || (!isAmongOthers && (isSign(part[0], '¬') || (/^m(i|text)$/.test(part[0]?.type) && /^\s*\p{L}{3,}\s*$/u.test(part[0].text) && !/^(?:max|min|sup|inf|log|exp|sin|cos|tan|det|dim|deg|lim|vol|dist|sgn|diag)$/.test(part[0].text.trim()) && isSign(part[1], '('))));
});

/** Words of what is true or false; "see Statement 11.4" and "Conditions (3)" only say where. */
const STATEMENTS = /\b(?:clauses?|conditions?|propositions?|propositional|formulas?|predicates?|satisf(?:y|ies|ied|iable|iability)|literals?|conjunctions?|disjunctions?|Boolean|logical(?:ly)?|statements?|assertions?|premises?|axioms?|guards?)\b(?!\s*\(?(?:\d|[A-Z]?\.?\d|[IVX]+\b))/i;

/** What else a sentence calls ⊕: an operation of its own, a sum of bits. */
const OTHER_SUM = /\bconcatenat|\bXOR|\bexclusive[- ]?or|\bbit-?wise\b|\bmod(?:ulo)?[- ]\s*(?:2|two)\b|\bbinary\s+operat|(?<!\ba )\bbits?\b|\b(?:is|denotes?|means|as)\s+(?:the\s+)?(?:max|min)imum\b/i;

/**
 * One word for ⊕ and ⨁ in all of a paper. Where it names another meaning, bits
 * that are added, the greater of two, an operation of its own, none of them is
 * a direct sum; else all are as soon as one of them is.
 */
function tellSums(formulas, own, says, wordsBeside) {
  const having = formulas.filter((x) => /[⊕⨁]/.test(x.mathml));
  if (!having.length) return;
  const isSum = (k) => isSign(k, '⊕⨁');
  // M_⊕ and λ^⊕ are names, and {⊥} ⊕ ℕ puts one order behind the other
  const signsIn = (tree) => { const found = []; const visit = (x) => { const kids = x.kids || []; kids.forEach((k, i) => { if (isSum(k) && !(isSign(kids[i - 1], '}') && isSign(kids[i - 2], '⊥⊤')) && !(isSign(kids[i + 1], '{') && isSign(kids[i + 2], '⊥⊤'))) found.push({ k, last: kids[i - 1], next: kids[i + 1] }); }); if (isSum(x.base)) found.push({ k: x.base, last: true, next: true }); partsOf(x).forEach(visit); }; visit(tree); return isSum(tree) ? [{ k: tree }] : found; };
  const isOperation = ({ tree }) => tree.kids?.length > 3 && isSum(tree.kids[0]) && isSign(tree.kids[1], ':∶') && tree.kids.some((k) => isSign(k, '→⟶'));
  const isAnother = says.isAnotherSum() || having.some((x) => OTHER_SUM.test(wordsBeside.get(x) || '') || (!says('sumsSurely') && /\b(?:binary|parity)\b/i.test(wordsBeside.get(x) || '')) || isOperation(x) || /\b(?:circled plus|exclusive or|direct sum) \S+(?: sub \S+)? (?:colon |is defined as )?equals (?:the )?(?:min|max|log)\b/.test(x.alt));
  const isOfBits = having.some((x) => /\bXOR|\bexclusive[- ]?or|\bbit-?wise\b|\bmod(?:ulo)?[- ]\s*(?:2|two)\b/i.test(wordsBeside.get(x) || '')) || says.isXor();
  // the module of a network is none over a ring
  const areNeutral = !says('sumsSurely') && ((says('flips') && !says('sums')) || says('adds'));
  says.sum = isAnother ? (isOfBits && !says('sumsSurely') ? 'exclusive or' : 'circled plus') : areNeutral ? 'circled plus' : having.some((x) => signsIn(x.tree).some(({ k, last, next }) => last && next && !k.said)) ? 'direct sum' : undefined;
  if (!says.sum) return;
  for (const x of having) { const these = signsIn(x.tree).map(({ k }) => k).filter((k) => speech(k) !== says.sum && (!k.said || /^(?:circled plus|exclusive or)$/.test(k.said))); if (these.length) tellEach([x], () => these, { said: says.sum === 'direct sum' ? undefined : says.sum }); }
}

/** ⊕ or ⊗ by itself is the one the paper joins things with, when it has one word for it; ⊗ beside a ⊕ that sums no spaces multiplies none. */
function tellLoneSums(formulas) {
  const signIn = (x) => (x.tree.type === 'mo' ? x.tree : x.tree.type === 'mrow' && x.tree.kids.length === 1 && x.tree.kids[0].type === 'mo' ? x.tree.kids[0] : null);
  const lone = formulas.filter((x) => isSign(signIn(x), '⊕⊗'));
  if (!lone.length) return;
  const words = { '⊕': new Set(), '⊗': new Set() };
  for (const x of formulas) if (!signIn(x)) each([x.tree], (y) => (y.kids || []).forEach((k, i) => { if (isSign(k, '⊕⊗') && i && y.kids[i + 1]) words[k.text].add(speech(k)); }));
  const [sums, products] = [[...words['⊕']], [...words['⊗']]];
  const own = { '⊕': sums.length === 1 ? sums[0] : null, '⊗': products.length === 1 ? products[0] : !products.length && sums.length && !words['⊕'].has('direct sum') ? 'circled times' : null };
  for (const x of lone) {
    const sign = signIn(x);
    // "elementwise times is the element-wise product" says nothing of the sign
    if (!own[sign.text] || own[sign.text] === 'elementwise times' || speech(sign) === own[sign.text] || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, x.display)) continue;
    sign.said = own[sign.text];
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
}

/** l and ℓ in one paper are two things, and both are "ell" to the ear. The l of a word, as in col, is none. */
function tellTwoEls(formulas) {
  const isPlain = (y) => isLetter(y) && !y.upright && !y.said && y.text.normalize('NFKC') === 'l' && y.text !== 'ℓ';
  if (formulas.some((x) => x.tree && /(?:^| )l(?=$|[ ,.;])/.test(x.alt) && allIn(x.tree, (y) => isPlain(y) && y).length)) for (const [text, said] of [['ℓ', 'script l'], [BOLD_ELL, 'bold script l']]) tellEach(formulas, (tree) => allIn(tree, (y) => isLetter(y) && !y.said && y.text === text && y), { said });
}

/** b^{1−a} where b^a has a for one of two groups, a ∈ {0,1}: the other one, and no power either. */
function tellOthers(formulas, known) {
  const names = new Set();
  const ofTwo = new Set();
  for (const x of formulas) if (x.mathml.includes('∈')) for (const [, name] of wordsIn(x.tree).replace(/\s/g, '').matchAll(/(\p{L})∈\{0,1\}/gu)) ofTwo.add(name);
  if (!ofTwo.size) return;
  const nameOf = (x, high) => `${stem(x).text}^${high.text}`;
  each(formulas.map((x) => x.tree), (y) => { const high = highOf(y); if (high?.upper && isLetter(high) && ofTwo.has(high.text) && isLetter(stem(y)) && !known.squares.has(stem(y).text)) names.add(nameOf(y, high)); });
  if (!names.size) return;
  const isOther = (y) => { const { type, kids, upper } = highOf(y) || {}; return type === 'mrow' && !upper && kids.length === 3 && kids[0].text === '1' && isSign(kids[1], '−-') && isLetter(kids[2]) && isLetter(stem(y)) && names.has(nameOf(y, kids[2])); };
  tellEach(formulas, (tree) => allIn(tree, (y) => isOther(y) && highOf(y)), { upper: true });
}

/** The ∨ above letters and brackets that have no name yet. */
const dualsIn = (tree) => allIn(tree, (y) => SCRIPTED.test(y.type) && isSign(highOf(y), '∨') && !highOf(y).mark && highOf(y));
function markDuals(tree) {
  const found = dualsIn(tree);
  for (const sign of found) sign.mark = 'dual';
  return found.length > 0;
}

/** Has the cells of diagrams said anew as the formulas of the paper are: a diagram is told in words alone. `cells`: the tree of each by its words. */
function tellDiagrams(doc, cells, facts, says, known, highs, answers) {
  const anew = [...cells].filter(([, tree]) => [facts.hasPairs && setColumns(tree), tell(tree, facts), weigh(tree, says), weighPowers(tree, known), agree(tree, highs), facts.hasDuals && markDuals(tree), answers.size > 0 && answer(tree, answers)].some(Boolean)).map(([words, tree]) => [words, speech(tree)].map((said) => said.replace(/[.,;:]$/, ''))).filter(([words, now]) => words !== now).sort(([a], [b]) => b.length - a.length);
  if (!anew.length) return;
  eachElement(doc, (x) => {
    if (!x.alt?.includes('a diagram of ')) return;
    for (const [words, now] of anew) {
      x.alt = x.alt.split(words).reduce((said, rest) => (/(?:^|\b(?:from|to|between|and|labelled)|[,:]) $/.test(said) && /^(?:$|[,;:]| (?:to|and|in row)\b)/.test(rest) ? said + now : said + words) + rest);
    }
  });
}

/** "a ≡ 4 and d ≡ 4n (mod q)": the number is told once, behind the last. */
function markCongruences(x, siblings) {
  const isIt = (y) => y?.role === 'Formula' && y.tree && y.mathml && !y.display;
  if (!isIt(x) || !x.mathml.includes('≡') || hasModulus([x.tree])) return;
  let at = siblings.indexOf(x);
  for (let n = 0; n < 3; n++, at += 2) {
    if (!/^\s*(,|,?\s*(and|or))\s*$/.test(siblings[at + 1] && !isIt(siblings[at + 1]) ? textOf(siblings[at + 1]) : '') || !isIt(siblings[at + 2])) return;
    if (!hasModulus([siblings[at + 2].tree])) continue;
    each([x.tree], (k) => { if (isSign(k, '≡')) k.isCongruence = true; });
    return;
  }
}

/** The letter of a space that only the words show to be one: the L² norm, L²-convergence, of class C², in the space H². */
function spaceInWords(x, siblings) {
  if (x.role !== 'Formula' || !x.tree || x.display) return null;
  const kids = (x.tree.type === 'mrow' ? x.tree.kids : [x.tree]).filter((k) => k.type !== 'mspace' && !isSign(k, '-−'));
  if (kids.length !== 1 || !isSpaceLike(kids[0])) return null;
  const at = siblings.indexOf(x);
  const beside = (n) => (siblings[n] && siblings[n].role !== 'Formula' ? textOf(siblings[n]) : '');
  const [before, after] = [beside(at - 1).slice(-60), beside(at + 1).slice(0, 60)];
  // the ℓ² of a multipole is a square
  if (kids[0].base.text === 'ℓ') return /\bspaces?\s*$/i.test(before) || /^\s*(?:[-‐‑–]\s*)?(?:norms?|spaces?|summab\w*)\b/i.test(after) ? 'ℓ' : null;
  const isSpace = /\b(?:class|spaces?|(?:converg\w*|bounded|dense|compact|embed\w*|continuous|integrable) in(?:to)?)\s*$/i.test(before) || /^\s*(?:[-‐‑–]\s*)?(?:(?:semi)?norms?|spaces?|functions?|convergen(?:t|ce)|regular\w*|smooth|class|manifolds?|diffeo\w*|topolog\w*)\b/i.test(after)
    // C³ may be the cube of a tensor: "the C³ contraction"
    || (/^[LHW]$/.test(kids[0].base.text.normalize('NFKC')) && /^\s*(?:[-‐‑–]\s*)?(?:inner products?|scalar products?|integrab\w*|cohomolog\w*|stability|contraction|gradient flow|projections?|cocycles?)\b|^\s*[-‐‑–]\s*(?!terms?\b|depend)\p{L}{3}/iu.test(after));
  return isSpace ? kids[0].base.text : null;
}

/** The word before a letter that names one of several things. */
const NAMED_BY = /\b(measures?|laws?|distributions?|process(es)?|famil(y|ies)|sequences?|iterates?|functors?|sheaf|sheaves|groups?|topolog(y|ies)|labels?|types?|operators?|maps?|metrics?|cocycles?|classes|class)\s*$/i;
/** A paper without the list of what it cites: a title on preferences is no reason to hear one. */
function withoutSources(doc) {
  let isListed = false;
  return doc.filter((x) => {
    if (/^H/.test(x.role)) isListed = /^[\d.\s]*(?:references|bibliography|literature(?: cited)?|works cited|références(?: bibliographiques)?|bibliographie|bibliografía|referencias(?: bibliográficas)?|referências(?: bibliográficas)?|bibliografia|riferimenti(?: bibliografici)?|literatur(?:verzeichnis|angaben)?|quellen(?:verzeichnis)?)[.:]?$/i.test(textOf(x).trim().normalize('NFC'));
    return !isListed || !/^(L|LI|BibEntry)$/.test(x.role);
  });
}

/** An address or a word in typewriter type, $\mathtt{doi:10...}$: the type of each of its letters says nothing. */
function tellTyped(x) {
  if (!x.alt.includes('typewriter ')) return;
  const isTyped = (k) => k.type === 'mi' && /^[\u{1d670}-\u{1d6a3}]$/u.test(k.text);
  sayAnew(x, () => {
    for (const { kids } of rowsOf(x.tree)) {
      const isAddress = /:\/\/|doi|10\.\d+\/|www\./i.test(kids.map((k) => k.text || ' ').join('').normalize('NFKC'));
      for (let i = 0; i < kids.length; i++) {
        let to = i;
        while (kids[to] && isTyped(kids[to])) to++;
        if (to > i && (isAddress || to - i > 2)) for (const k of kids.slice(i, to)) k.said = wordOf(k.text.normalize('NFKC'));
        i = Math.max(i, to);
      }
    }
  });
}

/** The hyphen typed before a formula in a cell of a table, -$\sqrt{2}$, is its minus: nobody hears a hyphen by itself. */
function tellMinusInCells(doc) {
  eachElement(doc, (cell) => {
    if (cell.role !== 'TD' && cell.role !== 'TH') return;
    for (const { kids } of [cell, ...cell.kids.filter((k) => k.role === 'P')]) {
      const [first, x] = kids;
      if (!first?.pieces || !/^\s*[-−–]$/.test(wordsOf(first.pieces)) || x?.role !== 'Formula' || !x.tree || !x.mathml || x.kids.length !== 1 || !x.kids[0].pieces) continue;
      const inside = x.tree.type === 'mrow' && !x.tree.fenced && !x.tree.named ? x.tree.kids : [x.tree];
      if (inside[0]?.type === 'mo') continue;
      sayAnew(x, () => { x.tree = { type: 'mrow', kids: [{ type: 'mo', text: '−' }, ...inside] }; });
      x.kids[0].pieces.unshift(...first.pieces);
      kids.shift();
    }
  });
}

/** The numbers with a number above in brackets that hold nothing but numbers, (4^2, 1^3), from kid `at` of a row on. */
function powersInPartition(kids, at) {
  const end = kids.findIndex((k, i) => i > at && k.text === ')');
  const inside = kids[at]?.text === '(' && end > 0 ? kids.slice(at + 1, end) : kids[at]?.fenced ? kids[at].kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' ? k.kids : [k])) : [];
  const isPower = (k) => k.type === 'msup' && k.base?.type === 'mn';
  return inside.every((k) => k.type === 'mn' || k.type === 'mspace' || k.text === ',' || isPower(k)) ? inside.filter(isPower) : [];
}
/** λ = (3^6) in a paper on partitions of numbers: six parts of three, and no power. */
function tellPartitions(formulas) {
  for (const x of formulas) {
    const found = rowsOf(x.tree).flatMap(({ kids }) => kids.flatMap((k, i) => (isSign(k, '=') && /^[λμνρ]$/u.test(stem(kids[i - 1])?.text?.normalize('NFKC') || '') ? powersInPartition(kids, i + 1) : [])));
    if (found.length) sayAnew(x, () => { for (const y of found) y.script.upper = true; });
  }
}

/** Keywords $\\cdot$ parted $\\cdot$ by dots: they join no two things, and stay the dots of the text. */
function keepSeparators(doc) {
  const isText = (k, end) => !!k && k.role !== 'Formula' && end.test(textOf(k));
  const [dots, parting] = [new Set(), new Set()];
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || x.display || !x.tree || !/^[·⋅•∙◦⋄◇]$/.test(flat([x.tree]).map((k) => k.text || '?').join(''))) return;
    dots.add(x);
    const at = siblings.indexOf(x);
    if (isText(siblings[at - 1], /[\p{L}\p{N})]\s*$/u) && isText(siblings[at + 1], /^\s*[\p{L}\p{N}(]/u)) parting.add(x);
  });
  if (dots.size > 1) eachElement(doc, (x) => {
    const all = x.role === 'Formula' ? [] : (x.kids || []).filter((k) => dots.has(k));
    // "the maps · and ∘ are": a list has three of them, or says that it is one of keywords
    if (all.length < 2 || !all.every((k) => parting.has(k)) || !(all.length > 2 || /^\s*(?:key\s?words|index\s+terms|mots[- ]cl|schl[uü](?:ss|ag)|palabras|palavras|parole)/i.test(textOf(x)))) return;
    x.kids = x.kids.flatMap((k) => (dots.has(k) ? k.kids : [k]));
  });
}

/** Reads all formulas of a document, and has those said anew of whose signs the others tell. */
function readPaper(doc, cells = new Map(), isBoldPiece = () => false, standsIn = () => '', answers = []) {
  readQuotes(doc);
  tellMinusInCells(doc);
  tellEndsOfProofs(doc, standsIn);
  const formulas = [];
  eachElement(doc, (x) => { if (x.role === 'Formula') formulas.push(x); });
  return readingPaper(formulas, (isBare) => (isBare ? () => {} : reading(() => readFormulas(doc, cells, isBoldPiece, byKey(answers)))));
}
/** What an e with a letter above may be where it is no number. */
const THINGS_OF_E = String.raw`(?:errors?|embeddings?|emotions?|events?|edges?|entit(?:y|ies)|experts?|evidence|emissions?|efforts?|environments?|items?|users?|(?:co)?frames?|bas[ie]s|(?:\p{L}*vector|vecteur)s?|Fehler|\p{L}*vektor(?:en)?|erreurs?|vettor[ei])`;
/** Whether the words beside a formula call it so: "the basis $e^i$", "where $e^i$ denotes the $i$-th unit vector". Nothing else makes of e^i another thing than a power. */
function isCalledThing(before, siblings, at) {
  if (new RegExp(`(?<!\\p{L})${THINGS_OF_E}\\s*$`, 'iu').test(before)) return true;
  let after = '';
  for (let n = at + 1; n < siblings.length && n < at + 6 && after.length < 90 && !/[.;:]/.test(after); n++) after += siblings[n].role === 'Formula' ? ' x ' : ` ${textOf(siblings[n])} `;
  return new RegExp(`^\\s*,?\\s*(?:(?:is|are|be|being|as|for|denotes?|denoting|represents?|stands?\\s+for)\\s+)(?:(?:the|an?|our|its)\\s+)?(?:[^\\s.,;:]+\\s+){0,5}?${THINGS_OF_E}(?!\\p{L})`, 'iu').test(after);
}
/** Whether the line says of the formula at `at` that r numbers it: "$x^r$ is the output of the $r$-th layer", "the $r$th sample $x^r$"; but not the $r$-th power or term. */
function isNumberedBy(letter, siblings, at) {
  const textAt = (n) => (siblings[n] && siblings[n].role !== 'Formula' ? textOf(siblings[n]) : '');
  /** The text behind the r-th at `n`. */
  const behind = (n) => {
    const words = siblings[n]?.role === 'Formula' && siblings[n].tree ? wordsIn(siblings[n].tree) : '';
    if (words === letter) return /^\s*[-‐−–]?\s*(?:th|st|nd|rd)(\s.*)$/su.exec(textAt(n + 1))?.[1] || '';
    return /^(?:th|st|nd|rd)$/.test(words.slice(letter.length)) && words.startsWith(letter) ? textAt(n + 1) : '';
  };
  const isThing = (text) => /^\s*(?!\s|(?:\p{L}+\s+)?(?:powers?|terms?|roots?|orders?|degrees?|moments?|coins?|cumulants?|derivatives?|harmonics?|iterat\p{L}+|steps?|moduli|modulus|monomials?|coefficients?)\b)\p{L}/u.test(text);
  return (/^\s*,?\s*(?:(?:is|be|for|as|denotes?|represents?|means|stands|gives)\s+(?:\p{L}+\s+){0,6})?the\s*$/u.test(textAt(at + 1)) && isThing(behind(at + 2)))
    || (/\bthe\s*$/i.test(textAt(at - 3)) && isThing(behind(at - 2)) && /^\s*\p{L}+(?:\s+\p{L}+){0,2}\s*$/u.test(behind(at - 2)));
}

function readFormulas(doc, cells, isBoldPiece, answers) {
  keepSeparators(doc);
  const own = withoutSources(doc);
  const formulas = new Watched();
  eachElement(doc, (x, siblings) => { if (x.role === 'Formula' && x.tree && x.mathml) { tellArrow(x, siblings); tellLoneArrow(x, siblings); tellHyphen(x, siblings); } });
  eachElement(doc, (x) => { if (x.role === 'Formula' && x.tree && x.mathml) formulas.push(x); });
  partCapitals(formulas, own);
  const hasCrosses = formulas.some((x) => x.alt === 'cross');
  if (formulas.some((x) => x.alt === 'times')) eachElement(doc, (x, siblings) => { if (x.role === 'Formula' && x.tree && x.mathml) tellLoneCross(x, siblings, hasCrosses); });
  if (formulas.some((x) => x.isCheck)) formulas.forEach(tellLoneRoot);
  formulas.forEach(tellTyped);
  tellItalicUnits(formulas, own, sayAnew);
  joinAngles(formulas, sayAnew);
  if (own.some((x) => /\binteger\s+partitions?\b|\bpartitions?\s+of\s+(?:an?\s+|the\s+)?(?:positive\s+|natural\s+)?(?:integers?|numbers?)\b|\bYoung\s+(?:diagrams?|tableaux?)\b/i.test(textOf(x)) || speaksOf('partitions', textOf(x)))) tellPartitions(formulas);
  tellRules(doc, sayAnew);
  readColumns(formulas);
  readStacked(doc, formulas);
  joinCases(formulas);
  const facts = gathered('factsOf', () => factsOf(formulas.map((x) => x.tree)), () => factsOf([]));
  // ω¹ and ω²: of a letter that is a number in the paper, and has no third one, the second is a square
  const thirds = new Set();
  each(formulas.map((x) => x.tree), (y) => { if (highOf(y)?.text === '3' && isLetter(stem(y))) thirds.add(stem(y).text); });
  for (const name of gathered('knownFrom', () => knownFrom(formulas.map((x) => x.tree)), () => knownFrom([])).numbers) if (!thirds.has(name)) facts.reckoned.add(name);
  eachElement(doc, (x, siblings) => { const name = spaceInWords(x, siblings); if (name) facts.named.add(name); });
  if (formulas.some((x) => x.mathml.includes('≡'))) eachElement(doc, markCongruences);
  const isForeign = formulas.length > 0 && !isEnglish(own.map(textOf).join(' '));
  // the rules below ask for English words
  if (isForeign) for (const gloss of own.map((x) => glossOf(textOf(x)))) if (gloss) own.push(element('P', [leaf([{ kind: 'G', text: gloss }])], { block: true }));
  /** Whether a paper in another language than English speaks of that. */
  const speaksAbroad = (name) => isForeign && own.some((x) => speaksOf(name, textOf(x)));
  const speaksOfChance = () => own.some((x) => /\b(distribut(?!iv)|random|probab|stochast|sampl)/i.test(textOf(x))) || speaksAbroad('isRandom');
  const isIn = (sign) => formulas.some((x) => x.mathml.includes(sign));
  // θ^∘ is so many degrees only where words beside the letter speak of an angle or a temperature
  facts.angles = new Set();
  /** The 2° of "by property 2°", the number of one of several things. */
  facts.items = new Set();
  if (isIn('∘') || isIn('°')) {
    const ANGLE = String.raw`\b(?:degrees?|angles?|temperatures?|latitudes?|longitudes?|azimuths?|inclin\w+|tilt\w*|rotat\w+|orientations?|declinations?|elevations?|headings?|celsius)\b`;
    const [behind, ahead] = [new RegExp(`${ANGLE}[^.;]{0,40}$`, 'i'), new RegExp(`^[^.;]{0,30}${ANGLE}`, 'i')];
    const digits = [];
    let isItem = false;
    eachElement(doc, (x, siblings) => {
      if (x.role !== 'Formula' || !x.tree) return;
      const at = siblings.indexOf(x);
      // the angle is 30°, θ° or θ₁°
      const before = siblings.slice(Math.max(0, at - 6), at).map((y) => (y.role === 'Formula' ? '' : textOf(y))).join('').slice(-90);
      const after = siblings[at + 1] && siblings[at + 1].role !== 'Formula' ? textOf(siblings[at + 1]).slice(0, 60) : '';
      if (behind.test(before) || ahead.test(after)) { each([x.tree], (y) => { if (isLetter(y)) facts.angles.add(y.text); }); return; }
      const whole = x.tree.type === 'mrow' && x.tree.kids.length === 1 ? x.tree.kids[0] : x.tree;
      if (whole.type !== 'msup' || !/^[1-9]$/.test(whole.base?.text || '') || !isSign(whole.script, '∘°')) return;
      digits.push(whole);
      isItem ||= /\b(?:propert(?:y|ies)|conditions?|steps?|parts?|cases?|items?|statements?|assertions?|claims?|assumptions?|rules?|axioms?)\s*$/i.test(before) || (!before.trim() && /^\s*(?:[.)]\s*)?\p{Lu}/u.test(after));
    });
    if (isItem) facts.items = new Set(digits);
  }
  facts.isOnForms = isIn('∧') && own.some((x) => /\b(?:differential|symplectic|holomorphic|harmonic|volume|contact)\s+forms?\b|(?:\b\d|\b[pkqnr])[-‐]forms?\b|\bwedge\s+products?\b|\bexterior\s+(?:derivative|algebra|power|product)/i.test(textOf(x)));
  facts.hasWedgeProducts = facts.isOnForms && own.some((x) => /\bwedge\s+products?\b|\bexterior\s+(?:algebra|power|product)/i.test(textOf(x)));
  facts.hasNoLogic = isIn('∧') && !['¬', '∀', '∃', '∨', '⊢', '⊨', '⟹', '⇒', '⇔', '⟺'].some(isIn) && !own.some((x) => /\blogic|\bbool|\b(?:con|dis)junct|\bpredicates?\b|\bpropositional\b|\bevents?\b/i.test(textOf(x)));
  facts.isOfLogic = (isIn('∧') || isIn('∨')) && own.some((x) => /\b((dis|con)junctions?|negations?|propositional)\b/i.test(textOf(x))) && !own.some((x) => /\b(wedge products?|exterior|differential forms?|lattices?|semilattices?)\b/i.test(textOf(x)));
  // p ∼ q beside p ≿ q: one is liked as well as the other
  facts.hasOwnTilde = formulas.some((x) => x.mathml.includes('∼') && hasOwnTilde(x.tree));
  facts.isOfTwoBounds = isIn('∼') && gathered('definesByTwoBounds', () => own.some((x) => definesByTwoBounds(textOf(x))), () => false);
  // "the equivalence relation ∼", also where two bounds make it
  facts.isOwnEquivalence = facts.isOfTwoBounds && own.some((x) => /\bequivalence\s+relation\b[^.;]{0,40}∼|∼[^.;]{0,60}\bequivalence\s+relation\b/i.test(textOf(x)));
  facts.isAboutChance = (facts.isRandom || (isIn('∼') && speaksOfChance())) && !isIn('≿') && !facts.isOfTwoBounds;
  // P ≪ Q, where the paper says that it stands for supp(P) ⊆ supp(Q)
  // a paper that says it once means it of all kernels, K(x, ·) ≪ K₀(x, ·)
  facts.hasMeasures = isIn('≪') && own.some((x) => /\babsolutely\s+continuous|\bRadon.Nikod|(?:≪|<\s*<)[^.]{1,60}\bsupp\s*\([^()]*\)\s*[⊆⊂]\s*supp\b/i.test(textOf(x)));
  // a paper without the word "absolutely continuous" has S ≪ N of sizes too: there only what it calls a measure is one
  facts.measures = isIn('≪') || isIn('≫') ? namedMeasures(doc, facts.hasMeasures ? MEASURES : 'measures?') : new Set();
  facts.speaksOfMeasures = (isIn('≪') || isIn('≫')) && own.filter((x) => /\bmeasures\b|\b(?:borel|probability|lebesgue|positive|finite|signed|radon)\s+measure\b/i.test(textOf(x))).length > 1;
  facts.hasLaws = (isIn('≪') || isIn('≫')) && !facts.hasMeasures && (facts.measures.size > 0 || own.some((x) => /\b(?:probability|two)\s+(?:distributions?|measures?|laws?)\b/i.test(textOf(x))));
  facts.isWayBelow = isIn('≪') && own.some((x) => /\bway[-‐ ]below\b/i.test(textOf(x)));
  // V^⊥ is what is orthogonal to V; in a paper with A ∪ {⊥}, which speaks of nothing orthogonal, α^⊥ is α with a value for the bottom
  const [hasRaised, isValue] = [formulas.some((x) => { let isRaised = false; each([x.tree], (y) => { if (isSign(highOf(y), '⊥')) isRaised = true; }); return isRaised; }), formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '⊥') && isSign(kids[i - 1], '{') && isSign(kids[i + 1], '}'))))];
  facts.hasBottom = isIn('⊥') && !own.some((x) => /\b(orthogonal|perpendicular|transverse)/i.test(textOf(x))) && !speaksAbroad('isOrthogonal') && (isValue || (!hasRaised && own.some((x) => /\b(bottom|least)\s+element\b/i.test(textOf(x)))));
  facts.isOnComplexes = isIn('≃') && own.some((x) => /\bquasi-?isomorph|\b(?:co)?chain complex|\bcotangent complex|\bderived (?:categor|functor)|\bcomplexes of\b|\bhomotopy\b|\bfunctors?\b/i.test(textOf(x)));
  facts.isOnCategories = isIn('≃') && (own.some((x) => /\b(categor(y|ies|ical)|functors?|homotopy)\b/i.test(textOf(x))) || speaksAbroad('isOnCategories'));
  facts.hasWeakLimits = (isIn('⇒') || isIn('⟹')) && own.some((x) => /\bconverge\w*\s+(weakly|in\s+(distribution|law))\b|\bweak(ly)?\s+(converge\w*|limits?)\b/i.test(textOf(x)));
  facts.foresees = formulas.some((x) => /[|∣]<\/mo>/.test(x.mathml) && rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '|∣') && isForecast(kids, i))));
  facts.speaksOfAnyChance = !isIn('_given') || facts.isRandom || speaksOfChance() || isForeign || own.some((x) => /\b(?:likel(?:y|ihood)|entrop|bayes|condition(?:al|ed|ing)|uncertain|expect(?:ation|ed)|inferen|posterior|prior\b|noise|noisy|channel|markov|statistical|predict|estimator|estimation|chances?\b|outcome|transition|densit|decod|latent|training|causal|intervention|treatment|confound)/i.test(textOf(x)));
  facts.speaksOfChance = facts.isRandom || !isIn('_given') || speaksOfChance();
  // Vinogradov's sign: f ≪_k g is |f| ≤ C_k g
  facts.hasCells = (isIn('⇒') || isIn('⟹')) && own.some((x) => /\b(2-(morphism|cell|categor)|bicategor|lax functor)/i.test(textOf(x)));
  // var(x), the changes of sign in x, and no variance
  facts.countsChanges = own.some((x) => /\bsign (changes?|variations?|flips?)\b|\bchanges? (its |of )?signs?\b/i.test(textOf(x))) && !own.some((x) => /\bvariances?\b/i.test(textOf(x)));
  facts.hasDashes = formulas.some((x) => { let has = false; each([x.tree], (y) => { if (y.text === '−' && y.said === 'dash') has = true; }); return has; });
  facts.hasSubmodels = isIn('≺') && own.some((x) => /\belementary\s+(sub(model|structure)|extension)/i.test(textOf(x)));
  facts.hasMoments = own.some((x) => /\bmoments?\b|\bvariances?\b/i.test(textOf(x)));
  facts.hasMatrices = own.some((x) => /\b(?:matri(?:x|ces)|vectors?)\b/i.test(textOf(x)));
  facts.scriptNames = scriptNames([...formulas.map((x) => x.tree), ...cells.values()], (words) => own.some((x) => words.test(textOf(x))));
  // the T of Σ^T is that of the T-matrix
  facts.hasTMatrix = formulas.some((x) => x.alt.includes('transpose')) && own.some((x) => /\bT\s?[-‐‑–]\s?matri(x|ces)\b/.test(textOf(x)));
  // p ≪ q of two events: what has happened before the other, and no size
  facts.isOnEvents = isIn('≪') && own.some((x) => /\b(?:timelike|chronological(?:ly)?|causal (?:past|future|relation|space))\b/i.test(textOf(x)));
  facts.isOfNumbers = own.some((x) => /\b(?:primes?|congruen\w*|modulo|divisors?)\b/i.test(textOf(x)));
  facts.isVinogradov = !facts.isOnEvents && (isIn('≪') || isIn('≫')) && (own.some((x) => /\bimplied\s+constants?\b|\bVinogradov/i.test(textOf(x)) || BOUNDS.test(textOf(x))) || formulas.some((x) => { let has = false; each([x.tree], (y) => { if (y.type === 'msub' && /^[≪≫]$/.test(y.base?.text || '')) has = true; }); return has; }));
  // where ≡ defines, one "mod 2" elsewhere tells nothing: most of them have their number beside them, here or in the words behind
  const congruences = formulas.filter((x) => x.mathml.includes('≡'));
  let [told, inWords] = [congruences.filter((x) => hasModulus([x.tree])).length, 0];
  if (congruences.length) eachElement(doc, (x) => { if (x.role === 'P') inWords += (textOf(x).match(/≡[^≡]{0,60}\(mod\b/g) || []).length; });
  facts.isModular = Math.max(told, inWords) > 0.8 * congruences.length;
  // half of them: θ ≡ β may be one too
  facts.countsAnew = Math.max(told, inWords) >= 0.5 * congruences.length;
  // K^{*2} beside K^{*n} is K ∗ K; w^{*T} is a transpose
  each(formulas.map((x) => x.tree), (y) => { const [star, n] = highOf(y)?.kids || []; if (/^[∗*⋆★]$/.test(star?.text || '') && isLetter(n) && /^\p{Ll}$/u.test(n.text.normalize('NFKC'))) facts.convolves = true; });
  if (formulas.some((x) => / asterisk /.test(x.alt))) formulas.forEach(tellLoneStar);
  // (2, 3) ∘ (2, …) is one sequence behind the other where the paper says so and composes nothing
  facts.concatenates = isIn('∘') && doc.some((x) => /\bconcatenat\w*[^.;∘◦]{0,60}[∘◦]|[∘◦][^.;]{0,40}\bconcatenat/i.test(textOf(x))) && !doc.some((x) => /\bcomposi(?:tions?|tes?)\b(?! series)|\bcomposed\b/i.test(textOf(x)));
  facts.hasWords = isIn('∘') && own.some((x) => /\bwords?\b[^.]{0,80}\bletters?\b|\bletters?\b[^.]{0,80}\bwords?\b|\bconcatenat/i.test(textOf(x)));
  // where ∘ ∈ {+, −}: it stands for any of them
  facts.hasProductOfEntries = isIn('∘') && (formulas.some((x) => { const kids = x.tree.kids?.filter((k) => k.type !== 'mspace') || []; return isSign(kids[0], '∘') && isSign(kids[1], '∈') && kids.slice(2).some((k) => isSign(k, '+−×·⋅')); }) || formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isOfEntries(kids, i))))
    || own.some((x) => /[∘◦][^∘◦.]{0,40}\b(Hadamard|Schur product|(element|entry|component|coordinate)[-‐]?\s?wise)\b|\bHadamard\b[^∘◦.]{0,40}[∘◦]/i.test(textOf(x)))
    // the words may stand far from it; a paper with ⊙ has that for it
    || (!isIn('⊙') && own.some((x) => /\b(?:Hadamard|Schur)[- ](?:product|power|multiplication)|\b(?:element|entry|component|coordinate)[-‐ ]?wise\s+(?:product|multipl)|\bmultipl\w+\s+(?:element|entry|component|coordinate)[-‐ ]?wise/i.test(textOf(x)))) || speaksAbroad('hasProductOfEntries'));
  // σ|_i^j, the rows i to j of a filling, where nothing in the paper is integrated
  const barred = formulas.some((x) => /[∫∬∭∮]/.test(x.mathml)) ? [] : formulas.filter((x) => /[|∣]<\/mo>/.test(x.mathml));
  const barsIn = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.flatMap((y, n) => (n && y.type === 'msubsup' && isSign(y.base, '|∣') ? [{ y, before: kids[n - 1] }] : [])));
  const isPlace = (k) => k?.type === 'mn' || isLetter(stem(k));
  // one that stands at a letter shows it for all of them; F|_0^1 may be a function
  if (barred.some((x) => barsIn(x.tree).some(({ y, before }) => isPlace(y.low) && isPlace(y.high) && isLetter(before) && !/^[fguvFGUV]$/.test(before.text.normalize('NFKC'))))) for (const x of barred) if (barsIn(x.tree).length) sayAnew(x, () => { for (const { y } of barsIn(x.tree)) y.base.isRestriction = true; });
  facts.isOnFields = own.some((x) => /\b(?:fields?|Galois|algebraic|separable|elementary|transcendental) extensions?\b|\bextensions? (?:of|by) (?:\w+ ){0,2}fields?\b/i.test(textOf(x)));
  facts.isOnDivisors = isIn('∼') && own.some((x) => /\blinearly equivalent\b/i.test(textOf(x)));
  const wordsBeside = new Map();
  /** The letters the text calls a density, a distribution or a law. */
  const densities = new Set();
  eachElement(doc, (x, siblings) => {
    const [name, open] = x.role === 'Formula' && x.tree ? (x.tree.type === 'mrow' ? x.tree.kids : [x.tree]) : [];
    if (isLetter(stem(name)) && (!open || isSign(open, '('))) {
      const [before, after] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
      if (/\b(?:densit(?:y|ies)|distributions?|laws?)(?:\s+functions?)?\s*$/i.test(before) || /^\s*(?:is|be|denotes?|are)\s+(?:an?\s+|the\s+|its\s+)?(?:\p{L}+\s+)?(?:density|distribution|law)\b/iu.test(after)) densities.add(stem(name).text);
    }
    const isLonePower = (x.tree?.kids?.length === 1 ? x.tree.kids[0] : x.tree)?.type === 'msup';
    // "X is independent of Y, that is X ⊥ Y": its whole sentence, over the formulas in it
    if (x.role === 'Formula' && /⊥/.test(x.mathml || '')) {
      const at = siblings.indexOf(x);
      const said = (from, to) => siblings.slice(Math.max(0, from), to).map((y) => (y.role !== 'Formula' ? textOf(y) : ' ')).join('');
      wordsBeside.set(x, `${said(at - 8, at).slice(-200).split(/[.;]\s/).at(-1)} ${said(at + 1, at + 6).slice(0, 120).split(/[.;](?:\s|$)/)[0]}`);
      return;
    }
    if (x.role !== 'Formula' || !x.mathml || !(isLonePower || /[∼⊩≁⊮≃≄⇒⟹⊕⨁]/.test(x.mathml))) return;
    const [before, next] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    // x ∼ π (or arg max)
    const after = /^\s*\(?or\s*$/.test(next) ? `${next} ${textOf(siblings[siblings.indexOf(x) + 2] || { kids: [] })}` : next;
    // "a random variable X such that X ∼ f"
    const [chance] = x.mathml.includes('∼') && /^\s*(?:such that|so that|with|where|satisfying|and)\s*$/i.test(before) ? /\brandom\s+\p{L}+\s*$/iu.exec(textOf(siblings[siblings.indexOf(x) - 3] || { kids: [] })) || [] : [];
    // up to the end of the sentence; two blanks at the end where nothing follows (LIMIT in evidence.js)
    wordsBeside.set(x, `${chance ? `${chance} ` : ''}${before.slice(-90).split(/[.;]\s/).at(-1)} ${after.slice(0, 70).split(/[.;](?:\s|$)/)[0] || ' '}`);
  });
  const joined = new Set();
  gathered('joinedWithOthers', () => { for (const x of formulas) if (x.mathml.includes('∘')) joinedWithOthers(x.tree, joined); }, () => joined.clear());
  const says = gathered('reasonsIn', () => reasonsIn(own.map(textOf), [...wordsBeside].filter(([x]) => x.mathml.includes('∼')).map(([, near]) => near), facts.hasOwnTilde, facts.isAboutChance, joined, isForeign), () => reasonsIn([]));
  says.densities = densities;
  // "we draw Y ∼ ρ"
  says.laws = new Set([...wordsBeside].flatMap(([x, near]) => {
    const [name, sign, law, ...rest] = (x.tree.kids || []).filter((k) => k.type !== 'mspace');
    const isDrawn = isSign(sign, '∼') && isLetter(stem(name)) && isLetter(stem(law)) && /^[\p{Ll}\u{1d6a8}-\u{1d7c9}]$/u.test(stem(law).text) && rest.every((k) => isSign(k, '.,')) && /\b(?:distribut(?!iv)\w*|draws?|drawn|sampled?|samples|random(?:ly)?|i\.?\s?i\.?\s?d)\b/i.test(near);
    return isDrawn ? [stem(law).text] : [];
  }));
  // ⊤ beside ⊥: the largest and the least
  says.hasTop = formulas.some((x) => x.mathml.includes('⊤') && /\btop\b/.test(x.alt));
  says.implies = [...wordsBeside].some(([x, near]) => /[⇒⟹]/.test(x.mathml) && x.tree.kids?.length === 3 && IMPLIES.test(near));
  // p ≃ 0.96 and nothing like ℤ/2 ≃ H: the sign is that of numbers in this paper
  says.estimates = isIn('∼') && formulas.some((x) => rowsOf(x.tree).some(({ kids }) => estimates(kids)));
  says.nearsNumbers = facts.sizes > 0 && !facts.spaces;
  says.deniesDivision = formulas.some((x) => /\bdoes not divide\b/.test(x.alt));
  says.hasShrieks = formulas.some((x) => /\blower shriek\b/.test(x.alt));
  says.hasFactorials = gathered('hasFactorial', () => formulas.some((x) => x.mathml.includes('!') && hasFactorial(x.tree)), () => false);
  // w · (r, s), and not the place left free in f(·)
  says.hasProducts = /[·⋅]<\/mo>/.test(formulas.map((x) => x.mathml).join('')) && formulas.some((x) => { let found = false; each([x.tree], (y) => (y.kids || []).forEach((k, i) => { if (isSign(k, '·⋅') && y.kids[i - 1] && y.kids[i + 1] && !isSign(y.kids[i - 1], '([{,;|∣=') && !isSign(y.kids[i + 1], ')]},;|∣=')) found = true; })); return found; });
  for (const x of formulas) {
    let isNumberedIn = false;
    each([x.tree], (y) => { if (isNumbered(y, facts) || isOneOfRow(y, facts) || isStep(y, facts) || isPlaced(y, facts) || isComponent(y, facts) || isSummed(y, facts) || (facts.hasTMatrix && highOf(y)?.mark === 'transpose') || (facts.hasSignBelow && isSignedLetter(lowOf(y))) || ((facts.convolves || facts.starred.has(stem(y)?.text)) && isSquareOfStar(y)) || isStepBack(y, facts) || (highOf(y)?.text === '∘' && isLetter(stem(y))) || (facts.isInSpacetime && PLACES.test(highOf(y)?.text || '')) || facts.counted.has(y.base?.text)) isNumberedIn = true; });
    if (facts.families.size && /<mn>/.test(x.mathml) && /<msubsup/.test(x.mathml)) isNumberedIn = true;
    if (facts.hasMatrices && /<mo[^>]*>\[</.test(x.mathml)) isNumberedIn = true;
    if (mayHoldName(x.alt, facts.scriptNames)) isNumberedIn = true;
    if (facts.items?.size && x.mathml.includes('°')) isNumberedIn = true;
    // φ_# η and X =^d Y
    if (/[#♯]|<mo[^>]*>=<\/mo><mi[^>]*>[d𝑑]</u.test(x.mathml)) isNumberedIn = true;
    if (facts.hasDashes && /[([⟦]<\/mo>(<mrow>)?<mo[^>]*>−/.test(x.mathml)) isNumberedIn = true;
    if (!isNumberedIn && !/[|∣≤⩽∼≡≢≃≅≇≪≫⇒⟹∧∨⋀⋁∘≺⊥]|>\/</.test(x.mathml) && !WEIGHED.test(x.mathml) && !(/ to the (?:power )?[ij]\b/.test(x.alt) && / superscript [ij]\b/.test(x.alt))) continue;
    const isWhole = { alt: x.alt === speech(x.tree), mathml: x.mathml === mathml(x.tree, x.display) };
    if (!isWhole.alt || !isWhole.mathml || ![tell(x.tree, facts), weigh(x.tree, says, wordsBeside.get(x))].some(Boolean)) continue;
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
  tellDivisors(formulas, says);
  tellQuantified(formulas);
  tellByField(doc, formulas, own, facts);
  tellNamed(formulas, own, facts);
  tellChances(formulas, facts);
  tellEntrywise(doc, formulas, own);
  if (own.some((x) => /\b(?:normal|wick)[- ]?order/i.test(textOf(x)))) tellOrdered(formulas);
  tellConditions(formulas);
  tellActs(formulas, own);
  tellRestrictions(formulas, own.some((x) => /\brestricted\s+to\b|\brestrictions?\s+(?:of|to)\b/i.test(textOf(x))));
  tellMeasured(formulas, own);
  // numbers are near one another there, and nothing is alike in form
  const isNearNumbers = formulas.filter((x) => allIn(x.tree, (y) => isSign(y, '≃') && y.said === 'is approximately equal to' && y).length).length > 1 && !own.some((x) => /\b(?:isomorph|homotop|homolog|cohomolog|bundle|categor(?:y|ies|ical)\b|equivalence)/i.test(textOf(x)));
  // d ∼ Θ(N) and d(N) ∼ o(N) have a size, and are no two things of one class
  const isOfOrder = (part) => part.some((y, i) => /^[ΘOΩo]$/.test(stem(y)?.text?.normalize('NFKC') || '') && isSign(part[i + 1], '('));
  // a paper that makes ∼ an equivalence relation, and has it for no size
  const isOfClasses = isIn('∼') && own.some((x) => /\bequivalence\s+relation\b/i.test(textOf(x))) && !own.some((x) => /\basymptotic|\bscal(?:es?|ing)\s+(?:as|like)\b|\border[- ]of[- ]magnitude\b/i.test(textOf(x)))
    && !formulas.some((x) => x.mathml.includes('∼') && rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '∼') && (kids.some((y) => isSign(y, '→⟶')) || sidesOf(kids, i).some(isOfOrder)))));
  tellOneName(formulas, isNearNumbers, says.estimates, isOfClasses);
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '∼') && k.said === 'is equivalent to' && sidesOf(kids, i).some(isOfOrder))), { said: 'tilde sign' });
  if (own.some((x) => /\bcovers?\b|\bcovered by\b|\bcovering (?:relations?|pairs?)\b|\bnothing (?:lies )?(?:strictly )?between\b/i.test(textOf(x)))) for (const [sign, said] of [['≺·', 'is covered by'], ['≻·', 'covers']]) tellEach(formulas, (tree) => allIn(tree, (y) => y.type === 'mo' && y.text === sign && y), { said });
  tellOrders(formulas);
  tellNear(formulas, own, says);
  tellGraphs(formulas, says);
  tellLoneBottom(formulas, own, facts);
  tellRanges(doc, formulas);
  tellTypedDashes(doc);
  tellDoubleIndices(formulas);
  tellParticles(doc, formulas);
  tellAngles(formulas, doc.map(textOf).join(' '));
  tellDashes(doc);
  tellEnds(doc, formulas);
  // the r-th pond, typed below a brace
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '−-') && !k.said && isLetter(kids[i - 1]) && /^m(?:i|text)$/.test(kids[i + 1]?.type) && /^th(?:\s|$)/.test(kids[i + 1].text))), { said: 'hyphen' });
  tellSpansOfText(doc);
  tellEmptyCells(doc);
  tellQuantities(formulas);
  if (own.some((x) => /\b(?:alphabets?|substitutions?|free monoid)\b/i.test(textOf(x)))) tellWords(formulas);
  tellNoKets(formulas, own);
  tellAverages(doc);
  eachElement(doc, tellByWords);
  tellSums(formulas, own, says, wordsBeside);
  tellLoneSums(formulas);
  tellEarth(formulas, own);
  tellStates(formulas);
  tellResidues(formulas, doc);
  tellStars(formulas);
  tellCapitals(formulas);
  tellInverses(formulas, own);
  tellTangents(formulas, own);
  tellBranches(formulas);
  tellSizes(formulas, own);
  tellFactors(formulas);
  tellPairsOfBrackets(formulas);
  tellOrbitals(formulas, own);
  tellAcrossCells(formulas);
  tellNamedSpans(formulas);
  tellRealParts(formulas);
  tellImaginary(formulas, own, () => speaksAbroad('hasImaginaryUnit'));
  tellMultisets(formulas, own);
  facts.hasPairs = tellColumns(formulas);
  tellSigns(formulas);
  tellWedges(formulas, facts);
  tellParallels(formulas, says);
  tellHyphens(formulas, facts);
  tellTimes(formulas, own);
  if (!facts.hasTMatrix) tellTransposedBesideItself(formulas);
  tellLeftIndices(formulas);
  tellScriptNames(formulas);
  tellTypedNames(formulas, own);
  if (facts.hasWedgeProducts) tellEach(formulas.filter((x) => /^(and|or)$/.test(x.alt)), (tree) => allIn(tree, (y) => isSign(y, '∧') && y), { said: 'wedge' });
  tellUprights(formulas);
  tellTwoEls(formulas);
  if (facts.hasDashes) tellSlotsBelow(formulas);
  tellBoldAround(doc, formulas, isBoldPiece);
  tellBoldCells(doc, isBoldPiece);
  tellLimits(doc);
  tellArrows(formulas, doc.map(textOf).join(' '));
  tellSides(doc);
  // (s → X) → X is a type, in which nothing goes anywhere; f(x → 0) → a has a name before the bracket
  const inTypes = (tree) => rowsOf(tree).flatMap(({ kids: all }) => {
    const kids = all.filter((k) => k.type !== 'mspace');
    return kids.flatMap((k, i) => {
      const end = isSign(k, '(') && (!i || isSign(kids[i - 1], '(→⟶:∶')) ? closing(kids, i) : -1;
      return end > i && kids.slice(i, end).some((y) => isSign(y, '→⟶')) && (isSign(kids[end + 1], '→⟶') || isSign(kids[i - 1], '→⟶')) ? kids.filter((y) => isSign(y, '→⟶') && y.said === 'goes to') : [];
    });
  });
  tellEach(formulas, inTypes, { said: 'to' });
  // V^∨ is the dual where the paper has the word
  facts.hasDuals = (formulas.some((x) => x.mathml?.includes('∨')) || [...cells.keys()].some((words) => / vee\b/.test(words))) && own.some((x) => /\b(?:bi|co|self-?|pre)?dual|\bcontragredient|\bcoroots?\b/i.test(textOf(x)));
  if (facts.hasDuals) tellEach(formulas, dualsIn, { mark: 'dual' });
  tellJoins(formulas, own, doc);
  tellHanging(doc);
  tellAlike(formulas);
  tellPrimes(formulas);
  tellWays(formulas, doc);
  tellTriangles(formulas);
  tellRaisedLabels(formulas);
  eachElement(doc, tellHalfRelation);
  // "the measures λ^γ": what stands above λ is a part of their name
  const named = new Set();
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || !/<msu(p|bsup)/.test(x.mathml || '')) return;
    const before = siblings[siblings.indexOf(x) - 1];
    const first = x.tree.type === 'mrow' ? x.tree.kids[0] : x.tree;
    if (before && before.role !== 'Formula' && highOf(first) && isLetter(stem(first)) && NAMED_BY.test(textOf(before))) named.add(stem(first).text);
  });
  // R² of a fit
  if (own.some((x) => /\bregress(ion|ed)\b|\bcoefficients? of determination\b|\b(explained variance|variance explained)\b|\bR-squared\b|\bgoodness[- ]of[- ]fit\b/i.test(textOf(x)))) facts.numbers.add('R').add('𝑅');
  const trees = formulas.map((x) => x.tree);
  // "a prime p", "p is a prime": what stands above p is its power
  const primes = new Set();
  eachElement(doc, (x, siblings) => {
    const [of] = x.role === 'Formula' && x.tree ? flat([x.tree]) : [];
    const first = of?.type === 'msup' ? of.base : of;
    if (!isLetter(first) || !/^[pqrℓl]$/.test(first.text.normalize('NFKC'))) return;
    const [before, after] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    if (/\b(?:primes?(?:\s+(?:numbers?|integers?|powers?))?|power of(?: a| the)? prime|powers? of)\s*$/i.test(before) || (flat([x.tree]).length === 1 && /^\s*(?:is|be|are|denotes?)\s+(?:always\s+)?(?:an?\s+|the\s+)?(?:fixed\s+|odd\s+|rational\s+|positive\s+)*prime\b/i.test(after))) primes.add(first.text);
  });
  // "a constant C", "the Lipschitz constant L": what is one number has squares
  const constants = new Set();
  eachElement(doc, (x, siblings) => {
    const all = x.role === 'Formula' && x.tree ? flat([x.tree]) : [];
    if (!isLetter(all[0]) || !(all.length === 1 || isSign(all[1], '=>≥<≤⩾⩽'))) return;
    const [before, after] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    if (/\bconstants?\s*$/i.test(before) || (all.length === 1 && /^\s*(?:is|be|denotes?)\s+(?:an?\s+|the\s+|some\s+)?(?:\w+\s+){0,2}constant\b/i.test(after))) constants.add(all[0].text);
  });
  // the powers of a Kähler form are volumes
  const volumes = new Set();
  if (own.some((x) => /\bK[äa]hler\b|\bsymplectic\s+(?:form|structure|manifold)|\bMonge\s*[-‐–]\s*Amp/i.test(textOf(x)))) for (const c of ['ω', '𝜔']) if (formulas.some((x) => allIn(x.tree, (y) => y.type === 'msup' && isLetter(y.base) && y.base.text === c && /^[nmdk]([−-]\d)?$/.test(wordsIn(y.script))).length)) volumes.add(c);
  // $p^1$, $p^2$, …, $p^4$: what stands above p tells one from another where three stand in one list
  const listed = new Set();
  const markAt = (y) => { const kids = y?.role === 'Formula' && y.tree ? flat([y.tree]) : []; return kids.length === 1 && kids[0].type === 'msup' && isLetter(kids[0].base) && kids[0].script.type === 'mn' ? kids[0] : null; };
  eachElement(doc, (x, siblings) => {
    // x², x³ and x⁴ may be powers: the row begins with 1 or 0
    const first = markAt(x);
    if (!first || !/^[01]$/.test(first.script.text)) return;
    const name = first.base.text;
    let at = siblings.indexOf(x);
    let marks = 1;
    while (/^[\s,.…⋯]*(?:and|or|to)?\s*$/.test(siblings[at + 1] && siblings[at + 1].role !== 'Formula' ? textOf(siblings[at + 1]) : '?') && markAt(siblings[at + 2])?.base.text === name) { at += 2; marks++; }
    if (marks > 2) listed.add(name);
  });
  // "the third component $s^3$", "the components $j^0$ and $j^3$", and "the error $e^t$"
  const components = new Set();
  const calledE = new Set();
  eachElement(doc, (x, siblings) => {
    const first = x.role === 'Formula' && x.tree ? flat([x.tree])[0] : null;
    if (!SCRIPTED.test(first?.type) || !highOf(first) || !isLetter(first.base)) return;
    if (isLetter(highOf(first)) && isNumberedBy(wordsIn(highOf(first)), siblings, siblings.indexOf(x))) for (const name of [first.base.text, `${first.base.text}^${wordsIn(highOf(first))}`]) components.add(name);
    let at = siblings.indexOf(x) - 1;
    while (/^[\s,]*(?:and|or)?\s*$/.test(siblings[at] && siblings[at].role !== 'Formula' ? textOf(siblings[at]) : '?') && siblings[at - 1]?.role === 'Formula') at -= 2;
    const before = siblings[at] && siblings[at].role !== 'Formula' ? textOf(siblings[at]) : '';
    if (/\bcomponents?\s*$/i.test(before)) for (const name of [first.base.text, `${first.base.text}^${wordsIn(highOf(first))}`]) components.add(name);
    else if (first.base.text.normalize('NFKC') === 'e' && !lowOf(first) && isLetter(highOf(first)) && isCalledThing(before, siblings, siblings.indexOf(x))) {
      const letter = wordsIn(highOf(first)).normalize('NFKC');
      for (const k of /^[ijk]$/.test(letter) ? ['i', 'j', 'k', 'l'] : [letter]) calledE.add(k);
    }
  });
  // "with the exponent $β$" and "to the power $γ$"
  const exponents = new Set();
  eachElement(doc, (x, siblings) => {
    const row = x.role === 'Formula' && x.tree ? flat([x.tree]) : [];
    if (!isLetter(row[0]) || (row.length > 1 && !isSign(row[1], '=≈∼≃<>≤≥∈'))) return;
    const before = siblings[siblings.indexOf(x) - 1];
    if (before && before.role !== 'Formula' && /\b(?:exponents?|power[- ]?law\s+(?:index|slope)|to\s+the\s+power)\s*$/i.test(textOf(before))) exponents.add(row[0].text);
  });
  const hasThird = own.some((x) => /\bthird\s+(?:component|isospin|axis)\b|\bisospin\b|\bPauli\s+matri|\b[z3][-‐ ]component\b/i.test(textOf(x)));
  const isPlastic = own.some((x) => { const words = textOf(x); return /plastic/i.test(words) && /\b(?:\p{L}+[-‐–]?)?plastic(?:ity)?\b/iu.test(words); });
  // the 𝔪 of a Lie algebra 𝔨 ⊕ 𝔪 has parts and no powers
  const hasIdeals = own.some((x) => /\b(?:maximal|prime|primary)\s+ideals?\b/i.test(textOf(x))) && !own.some((x) => /\bLie\s+(?:sub|super)?-?\s?algebra|\bCartan\b|\bparabolic\b/i.test(textOf(x)));
  const hasSimplices = own.some((x) => /\bsimplex(?:es)?\b|\bsimplic(?:es|ial)\b/i.test(textOf(x)));
  const hasMasses = own.some((x) => /\bmass(?:es|ive)?\b/i.test(textOf(x))) && own.some((x) => /\b(?:[kMGT]?eV|particles?|pions?|quarks?|nucleons?|mesons?|bosons?|fermions?)\b/.test(textOf(x)));
  const isOfPauli = own.some((x) => /\bPauli(?:['’]s)?[-‐\s]+(?:spin\s+)?matri/i.test(textOf(x)));
  const isOfGellMann = own.some((x) => /\bGell\s*[-‐–]?\s*Mann(?:['’]s)?\s+(?:\S+\s+){0,3}matri/i.test(textOf(x)));
  const hasReplicas = own.some((x) => /\breplicas?\b/i.test(textOf(x)));
  // "a superscript is the result of the original paper": what stands above a number in the cells of such a table
  const results = new Set();
  eachElement(doc, (x) => {
    if (!x.kids?.some((k) => k.role === 'Caption' && /\bsuperscripts?\b|\braised\s+(?:numbers?|values?|figures?)\b/i.test(textOf(k)))) return;
    eachElement(x.kids, (y) => { if (y.role === 'TD') eachElement(y.kids, (f) => { if (f.role === 'Formula' && f.tree) for (const k of allIn(f.tree, (z) => z.type === 'msup' && z)) results.add(k); }); });
  });
  const known = gathered('findProven', () => findProven(trees, knownFrom(trees, { results, listed, primes, components, calledE, calledExponents: exponents, hasThird, hasReplicas, isPlastic, hasIdeals, hasMasses, hasSimplices, hasPartitions: own.some((x) => /\bpartitions? of (?:an? |the )?(?:integers?|numbers?|weight|size|\$?[a-z]\b|\d)|\bYoung (?:diagram|tableau)/.test(textOf(x))), isOfPauli, isOfGellMann, constants, volumes, hasMultiIndices: own.some((x) => /\bmulti[-‐ ]?(?:index|indices|indexes)\b/i.test(textOf(x))), hasComponentsAbove: own.some((x) => /\b(?:components?|coordinates?|entr(?:y|ies))\b[^.]{0,80}\b(?:superscripts?|upper\s+ind(?:ex|ices))\b|\b(?:superscripts?|upper\s+ind(?:ex|ices))\b[^.]{0,80}\b(?:components?|coordinates?|entr(?:y|ies))\b/i.test(textOf(x))), capitals: facts.numbers, named, isOnGenera: [/\bgen(?:us|era)\b/i, /\bsymbols?\b/i, /\blattices?\b|\bquadratic\s+(?:forms?|spaces?|modules?)\b/i].every((is) => own.some((x) => is.test(textOf(x)))) })), () => knownFrom([]));
  for (const x of formulas) if (/<m(?:su(?:p|bsup)|multiscripts)/.test(x.mathml)) sayAnew(x, () => { known.isNearSpace = /\b(?:spaces?|norms?|bounds?|bounded|bounding|estimates?|integrab\w+|regularity|convergence)\b/i.test(wordsBeside.get(x) || ''); known.isNearLength = !known.isNearSpace && /\b(?:lattices?|lengths?|sizes?|widths?|sides?|chains?|scal(?:e|es|ing))\b/i.test(wordsBeside.get(x) || ''); return weighPowers(x.tree, known); });
  known.isNearSpace = known.isNearLength = false;
  tellOthers(formulas, known);
  const highs = gathered('highsIn', () => highsIn(trees), () => highsIn([]));
  highs.hasEulerClass = own.some((x) => /\bEuler\s+class/i.test(textOf(x)));
  for (const x of formulas) if (/<m(?:su(?:p|bsup)|multiscripts)/.test(x.mathml)) sayAnew(x, () => agree(x.tree, highs, wordsBeside.get(x)));
  tellRaisedAlike(formulas); tellPowersAlike(formulas);
  tellSubgroupsAlike(formulas, doc);
  tellFamiliesAlike(formulas);
  tellDivisorsAlike(formulas);
  tellNamesAbove(formulas, own);
  const sentences = new Map();
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !/[|∣∼≃≈⊕⨁⊗∘⋀⋁⇒⟹]|>\/</.test(x.mathml || '')) return;
    const at = siblings.indexOf(x);
    const said = (from, to) => siblings.slice(Math.max(0, from), to).map((y) => (y.role !== 'Formula' ? textOf(y) : ' ')).join('');
    sentences.set(x, `${said(at - 8, at).slice(-200).split(/[.;]\s/).at(-1)} ${said(at + 1, at + 6).slice(0, 120).split(/[.;](?:\s|$)/)[0]}`);
  });
  // the product of quaternions, or any other, of a paper without tensors
  // ⊗_ℂ is one of spaces
  if (formulas.some((x) => x.mathml?.includes('⊗')) && !formulas.some((x) => allIn(x.tree, (y) => SCRIPTED.test(y.type) && isSign(y.base, '⊗') && y).length) && own.some((x) => /\bquaternions?\b|\bmatrix multiplication\b|\bt-norms?\b/i.test(textOf(x))) && !own.some((x) => /\btensor|\bKronecker|\bentangle|\bouter product/i.test(textOf(x)))) tellEach(formulas, (tree) => allIn(tree, (y) => isSign(y, '⊗') && !y.said && y), { said: 'circled times' });
  // P < GL_4(𝔽_5)
  tellEach(formulas.filter((x) => /<mo[^>]*>&lt;<\/mo>/.test(x.mathml || '')), (tree) => rowsOf(tree).flatMap(({ kids: all }) => { const kids = all.filter((k) => k.type !== 'mspace'); return kids.filter((k, i) => isSign(k, '<') && !k.said && isCapital(kids[i - 1]) && (!kids[i - 2] || isSign(kids[i - 2], ',;(→:')) && /^m(?:i|text)$/.test(stem(kids[i + 1])?.type || '') && stem(kids[i + 1]).text.length > 1 && GROUPS.test(stem(kids[i + 1]).text) && isSign(kids[i + 2], '(')); }), { said: 'is a subgroup of' });
  // D ≅ 5 · 10⁸ and A/B ≅ C u/v of a paper that has no structures to be isomorphic
  if (formulas.some((x) => x.mathml?.includes('≅') && rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '≅') && kids.slice(i + 1).find((y) => y.type !== 'mspace')?.type === 'mn'))) && !own.some((x) => /\bisomorph|\bhomeomorph|\bdiffeomorph|\bcongruen|\bgroups?\b|\balgebras?\b|\bmanifolds?\b|\bmodules?\b|\bcategor(?:y|ies)\b|\bbundles?\b|\bgraphs?\b|\bvector spaces?\b/i.test(textOf(x)))) tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '≅') && /^(?:is isomorphic to)?$/.test(k.said || '') && sidesOf(kids, i).some((part) => part.some((y) => y.type === 'mfrac')) && !sidesOf(kids, i).some((part) => part.some((y) => /[ℤℚℝℂℕ]/u.test(wordsIn(y)))))), { said: 'is approximately equal to' });
  // s ∨ t where the text calls it a maximum
  if (own.some((x) => /\b(?:max(?:imum)?|min(?:imum)?)\s+operators?\b|\bpointwise\s+(?:max|min)imum\b/i.test(textOf(x)))) for (const [sign, word, said] of [['∨', 'join', 'vee'], ['∧', 'meet', 'wedge']]) tellEach(formulas, (tree) => allIn(tree, (y) => isSign(y, sign) && y.said === word && y), { said, called: said });
  tellSettled(doc, formulas);
  tellUnsure(formulas, (x) => sentences.get(x) || '');
  tellOneWay(formulas, (x) => sentences.get(x) || '');
  tellLogarithms(formulas);
  tellRaised(doc, formulas);
  tellSureLabels(formulas, () => doc.map(textOf).join('\n'), sayAnew);
  gathered('doubtSigns', () => doubtSigns(doc), () => null);
  if (answers.size) findOpen([...formulas.map((x) => x.tree), ...cells.values()], answers);
  if (cells.size) tellDiagrams(doc, cells, facts, says, known, highs, answers);
  tellMarksInTables(doc);
  gathered('noteReasons', () => noteReasons(formulas, known), () => null);
  // what the author says beats all of it
  if (answers.size) for (const x of formulas) sayAnew(x, () => answer(x.tree, answers));
  return (tree) => { tell(tree, facts); weigh(tree, says); weighPowers(tree, known); agree(tree, highs); if (answers.size) answer(tree, answers); };
}

module.exports = { readPaper, factsOf, tell, tellOneWay, tellUnsure };
