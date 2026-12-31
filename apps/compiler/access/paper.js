/**
 * What only the whole paper tells of a sign: |F| is no absolute value where
 * another formula has x ∈ F, and in x ∼ P the P is a law where another one
 * has the mean over x ∼ P. Runs over the finished document. Where the paper
 * does not say it clearly, the words stay as they are; bars that hold no
 * number are named as signs, since a set may have a size, a measure or a
 * length.
 */
const { areObjects, isBinomial, isRule, speech, wordOf } = require('./speech.js');
const { mathml } = require('./mathml.js');
const { each: eachElement, firstText, isText, lastText, leaf, piecesOf, reading, textOf, wordsOf } = require('./elements.js');
const { WIDEST, bracketsIn, endsOfPairs, kept } = require('./brackets.js');
const { COUNTED, isOfSpace } = require('./meaning.js');
const { definesByTwoBounds, hasFactorial, IMPLIES, joinedWithOthers, reasonsIn, weigh, WEIGHED } = require('./evidence.js');
const { speaksOf } = require('./foreign.js');
const { mayHoldName, nameScripts, scriptNames } = require('./scriptnames.js');
const { tellRules } = require('./inference.js');
const { tellItalicUnits } = require('./italicunits.js');
const { isEnglish, languageByWords } = require('./languages.js');
const { agree, highsIn } = require('./agree.js');
const { findProven, knownFrom, weighPowers } = require('./powers.js');
const { partsOf } = require('./nodes.js');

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
const each = (list, visit) => { for (const x of list) { visit(x); each(partsOf(x), visit); } };
const wordsIn = (x) => (x ? (x.text || '') + partsOf(x).map(wordsIn).join('') : '');
/** Signs side by side, also those in groups of their own, as \left( and \right) make them, without gaps. */
const flat = (kids) => kids.flatMap((k) => (k.type === 'mspace' ? [] : k.type === 'mrow' && !k.named && !k.said ? flat(k.kids) : [k]));
/** The rows of a formula, and what each is a script of. */
function rowsOf(tree) {
  const rows = [];
  const visit = (x, of) => {
    if (x.kids) rows.push({ kids: flat(x.kids), of });
    const scripts = [x.script, x.low, x.high];
    for (const y of partsOf(x)) visit(y, scripts.includes(y) ? x : null);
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
  const facts = { spaces: 0, sizes: 0, stepped: new Set(), begun: new Set(), ofOne: new Set(), firsts: new Set(), reckoned: new Set(), negative: new Set(), sets: new Set(), others: new Set(), laws: new Set(), named: new Set(), indexed: new Set(), counted: new Set(), fifths: new Set(['γ']), vectors: new Set(), components: new Set(), pairs: new Set(), isInSpacetime: false, above: new Set(), summed: new Set(), raised: new Set(), barred: new Set(), families: new Set(), interiors: new Set(), goesBack: hasStepsBack(trees), wedges: 0, ands: 0, places: new Set(), equivalences: new Set(), hasFrame: false, hasSignBelow: false, hasTMatrix: false, hasMeasures: false, hasWeakLimits: false, isOnCategories: false, isRandom: false };
  const add = (set, name) => { if (name) set.add(name); };
  each(trees, (x) => {
    // 𝔼, Pr and Var; an E may be an energy
    if (/^(𝔼|Pr|Prob|Var|Cov)$/u.test(x.text) || x.said === 'is distributed as') facts.isRandom = true;
    if (hasPlaces(x) && isLetter(stem(x.base))) { for (const c of [x.high.text, ...lettersOf(x.low)]) facts.places.add(c); if (x.base.text?.normalize('NFKC') === 'e') facts.hasFrame = true; }
    if (namesNoPower(x)) { facts.named.add(stem(x).text); if (lowOf(x)) facts.indexed.add(stem(x).text); }
    const high = highOf(x);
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
const isLetterOrNumber = (k) => k?.type === 'mn' || isLetter(stem(k)) || k?.text === '1';
const hasModulus = (kids) => kids.some((k) => k?.text === 'mod' || (k?.type === 'mrow' && hasModulus(k.kids)) || (k?.rows || []).some((row) => hasModulus(row.filter(Boolean))));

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
const isOfMeasures = (sides) => sides.every((list) => {
  const [one, ...others] = list.filter((k, i) => !isSign(k, '()') && !(i === list.length - 1 && i && isSign(k.base, '|∣') && lowOf(k)) && !/^∑$/.test(k.base?.text || k.text || ''));
  const name = stem(one)?.text?.normalize('NFKC') || '';
  return !!one && !others.length && (/^[μνπρσλγηκΠ]$/.test(name) || /^\p{Lu}$/u.test(name) || stem(one).type === 'mtext' || (stem(one).upright && /^\p{L}{2,}$/u.test(name))) && !(highOf(one) && /\d/.test(wordsIn(highOf(one)).replace(/^−1$/, '')));
});
/** P(x, ·): what a place is left free in, a measure for each x. */
const isKernel = (list) => list.length > 2 && isLetter(stem(list[0])) && isSign(list[1], '(') && isSign(list.at(-1), ')') && list.at(-2).said === 'dot';
/** p ≪ q, γ(s) ≪ γ(t) or the sign alone. |a| ≪ 1 and d(p, q) ≪ R in the same paper are sizes. */
const isOfEvents = (sides) => {
  const kinds = sides.map((list) => (!list.length ? 'none' : list.some((k) => k.type === 'mn' || isSign(k, '|∣‖/+−')) || stem(list[0])?.type !== 'mi' || highOf(list[0]) ? 'size' : list.length === 1 ? 'point' : 'call'));
  return !kinds.includes('size') && (kinds[0] === kinds[1] || kinds.includes('none'));
};
/** P ≪ Q in a paper that never says what it means. R_T ≪ R_a and λ⁻¹ ≪ π stand in such papers too, and are sizes. */
const isOfLaws = (sides) => sides.every((list) => list.length === 1 && !highOf(list[0]) && /^[μνPQ]$/.test(stem(list[0])?.text?.normalize('NFKC') || ''));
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
    if ((isNumbered(x, facts) && !powers.has(x)) || (highOf(x)?.type === 'mn' && !highOf(x).upper && lowOf(x) && facts.families.has(`${stem(x)?.text}_${wordsIn(lowOf(x))}`)) || isPlaced(x, facts)) { highOf(x).upper = true; isTold = true; }
    if (isStepBack(x, facts)) { highOf(x).upper = true; isTold = true; }
    if (facts.convolves && isSquareOfStar(x)) { delete highOf(x).mark; highOf(x).upper = true; isTold = true; }
    // P_⊥ is P with a least element
    if (isSign(lowOf(x), '⊥') && facts.hasBottom && isCapital(x)) { lowOf(x).said = 'bottom'; isTold = true; }
    if (isSign(highOf(x), '⊥') && facts.hasBottom) { Object.assign(highOf(x), { said: 'bottom', upper: true }); delete highOf(x).mark; isTold = true; }
    // λ° beside λ° ∈ H, and a letter nobody calls an angle or a temperature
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
      // G/N and W/Z are no fractions, E/E₀ is one, and a field L stands over K
      else if (k.isOfCapitals && !k.said && !(facts.isOnFields && [kids[i - 1], kids[i + 1]].every((y) => /^[A-Z\u{1d434}-\u{1d44d}]$/u.test(stem(y)?.text || ''))) && ![kids[i - 1], kids[i + 1]].every((y) => facts.numbers.has(stem(y).text) && !facts.sets.has(stem(y).text))) { k.said = 'slash'; isTold = true; }
      // e(P | Q) where nothing is random: what the bar means only the paper says
      else if (isSign(k, '|∣') && k.said === 'given' && k.isGuess && (!facts.speaksOfChance || (facts.countsChanges && kids.some((y) => stem(y)?.text === 'var')))) { k.said = 'vertical bar'; isTold = true; }
      // nothing is random in this paper
      else if (k.type === 'mo' && k.text === '∼' && (/or similar|^is similar to$/.test(k.said || '') || (k.said === 'is about' && facts.isOnDivisors && kids.slice(0, i).some((y) => isLetter(stem(y))))) && !facts.isAboutChance) { k.said = facts.isOnDivisors ? 'is linearly equivalent to' : facts.isOwnEquivalence ? 'is equivalent to' : facts.isOfTwoBounds ? 'tilde sign' : 'is similar to'; isTold = true; }
      // 7 ≡ 1 leaves the same remainder; u ≡ 0 is identical to it
      if (isSign(k, '≡≢') && (hasModulus(kids.slice(i, i + WIDEST)) || (facts.isOfNumbers && hasBareModulus(kids.slice(i, i + WIDEST))) || facts.isModular || k.isCongruence)) { k.said = k.text === '≢' ? 'is not congruent to' : 'is congruent to'; isTold = true; }
      else if (isSign(k, '≡') && !facts.isModular && kids.length === 3 && facts.countsAnew && isPart(kids[0]) && (isPart(kids[2]) || (kids[2].type === 'mn' && kids[2].text !== '0'))) { k.said = 'is equivalent to'; isTold = true; }
      // p ≃ 0.96 is near it, and so is p ≅ 0.96: no limit is taken
      // ΠΩ ≅ 1: a whole number by itself may be an object
      const isObject = k.text === '≅' && ((side) => side.length === 1 && side[0].type === 'mn' && /^\d+$/.test(side[0].text))(sidesOf(kids, i)[1].filter((y) => y.type !== 'mspace'));
      if (k.type === 'mo' && ((k.text === '≃' && !k.said) || (k.text === '≅' && !isObject)) && isOneNumber(sidesOf(kids, i)[1])) { k.said = 'is approximately equal to'; isTold = true; }
      if (k.type === 'mo' && k.text === '≃' && !k.said) {
        const own = sidesOfEquivalence(kids, i) || (facts.equivalences.size === 1 && !(facts.equivalences.has('numbers') && isCapital(kids[i - 1]) && isCapital(kids[i + 1])) ? [...facts.equivalences][0] : facts.isOnCategories ? 'spaces' : 'none');
        if (own === 'numbers' && facts.spaces > facts.sizes) { k.said = 'similar-or-equal sign'; isTold = true; }
        if (own !== 'numbers') { k.said = own === 'spaces' && facts.isOnCategories ? 'is equivalent to' : EQUIVALENCES[own]; isTold = true; }
      }
      if (isSign(k, '≺') && !k.said && facts.hasSubmodels && isCapital(kids[i - 1]) && isCapital(kids[i + 1])) { k.said = 'is an elementary submodel of'; isTold = true; }
      if (isSign(k, '∘') && !k.said && facts.hasProductOfEntries) { k.said = 'circle sign'; isTold = true; }
      if (isSign(k, '∘') && !k.said && facts.concatenates && kids[i - 1] && kids[i + 1]) { k.said = 'concatenated with'; isTold = true; }
      // ε ≪ 1 is small there as well
      if (k.type === 'mo' && /^≪\u0338?$/.test(k.text.normalize('NFD')) && !k.said && facts.isWayBelow && ![kids[i - 1], kids[i + 1]].some((y) => stem(y)?.type === 'mn')) { k.said = k.text === '≪' ? 'is way below' : 'is not way below'; isTold = true; }
      if (k.type === 'mo' && k.text === '≪' && !k.said && facts.hasMeasures && (isOfMeasures(sidesOf(kids, i)) || sidesOf(kids, i).every(isKernel))) { k.said = 'is absolutely continuous with respect to'; isTold = true; }
      // P ≪ Q between two laws is no size, and what it is the paper leaves to its readers
      if (k.type === 'mo' && /^[≪≫]$/.test(k.text) && !k.said && facts.hasLaws && isOfLaws(sidesOf(kids, i))) { k.said = k.text === '≪' ? 'much-less-than sign' : 'much-greater-than sign'; isTold = true; }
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
      if (isSign(k, '≤⩽') && !k.said && isCapital(kids[i - 1]) && /^m(i|text)$/.test(kids[i + 1]?.type) && GROUPS.test(kids[i + 1].text) && (kids[i + 1].text.length > 1 || kids[i + 1].upright) && isSign(kids[i + 2], '(')) { k.said = 'is a subgroup of'; isTold = true; }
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
      const big = /^[⋀⋁]$/.test(stem(k)?.text || '') && !stem(k).said && !facts.isOfLogic && facts.wedges > facts.ands && !isSign(kids[i + 1], '(') && !isStated(row, at) ? stem(k) : null;
      if (big) { big.said = big.called = big.text === '⋀' ? 'big wedge' : 'big vee'; isTold = true; }
      const event = facts.isOnEvents && isSign(k.type === 'msub' ? k.base : k, '≪≫') && (k.type === 'msub' || isOfEvents(sidesOf(kids, i))) ? (k.type === 'msub' ? k.base : k) : null;
      if (event && !event.said) { event.said = event.text === '≪' ? 'much-less-than sign' : 'much-greater-than sign'; isTold = true; }
      const bound = facts.isVinogradov && /^[≪≫]$/.test((k.base || k).text || '') && (k.type === 'mo' || k.type === 'msub') ? k : null;
      if (bound && !bound.said) { bound.said = `${/≪/.test((k.base || k).text) ? 'is at most' : 'is at least'} a constant ${k.type === 'msub' ? `depending on ${speech(k.script)} ` : ''}times`; isTold = true; }
      // the quotient X/∼
      if (k.type === 'mo' && k.text === '∼' && isSign(kids[i - 1], '/') && (!kids[i + 1] || /^[,;:.=)\]}|∣→∈⊂⊆≅≃]$/.test(signOf(kids[i + 1]) || ''))) { k.said = 'equivalence'; kids[i - 1].said = 'modulo'; isTold = true; let depth = 0; for (const y of kids) { if (isSign(y, '([{')) depth++; else if (/^[)\]}]$/.test(signOf(y) || '')) depth--; else if (!depth && isSign(y, '/') && y.isOfCapitals) y.said = 'modulo'; } }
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
  if (!ranged.size) return;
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
    if (isLetter(stem(kids[0])) && isSign(kids[1], '=')) {
      if (kids.length === 5 && isSpanAt(kids, 2) && (ranged.has(wordsIn(kids[0])) || BEGINS_WITH_UNIT.test(after))) sign = kids[3];
      const held = kids[2]?.fenced ? kids[2].kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' ? k.kids : [k])) : isSign(kids[2], '(') && isSign(kids[6], ')') ? kids.slice(3, 6) : [];
      const last = kids.slice(kids[2]?.fenced ? 3 : 7);
      if (held.length === 3 && isSpanAt(held, 0) && last.length === 1 && isLetter(stem(last[0]))) [, sign] = held;
    }
    if (sign && !sign.said) sayAnew(x, () => { sign.said = 'to'; });
  });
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
const OF_TWO = /^\s*(?:bi-?(?:co)?modules?|correspondences?|domain\s+walls?|interfaces?|dualit(?:y|ies)|junctions?)\b/;
const OF_ONE = /^\s*(?:algebras?|coalgebras?|(?:bi)?modules?|rings?|spaces?|categor(?:y|ies)|functors?|(?:in|equi)variant|linear|graded|torsion|adic|perfect|regular|connected|manifolds?|bundles?|graphs?)\b/;
const OF_KIND = /^\s*(?:(?:co)?algebras?|(?:bi)?modules?|categor(?:y|ies)|functors?|bundles?)\b/;
const OF_AXES = /^\s*(?:planes?|scans?|axes|cuts?)\b/;
/**
 * The dash of a formula that is a name of two parts, or stands by itself in a
 * word or between two numbers: $\theta - 2\theta$ scan, S$-$doped, 10\%$\sim$40\%.
 * Nothing is taken away there, and no number is about another.
 */
function tellDashes(doc) {
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || x.display || !/[−∼-]/.test(x.mathml || '')) return;
    const kids = (x.tree.type === 'mrow' ? x.tree.kids : [x.tree]).filter((k) => k.type !== 'mspace');
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    const signs = kids.filter((k) => isSign(k, '−-'));
    if (signs.length === 1 && kids.length > 2 && !signs[0].said && !kids.some((k) => isSign(k, '=<>≤≥∈→≅≃+'))) {
      const next = kids[kids.indexOf(signs[0]) + 1];
      // a nice E_1-\text{algebra}
      if (kids.indexOf(signs[0]) > 0 && (OF_TWO.test(after) || (/^m(?:text|i)$/.test(next?.type) && OF_ONE.test(next.text || '')))) { sayAnew(x, () => { signs[0].said = 'dash'; }); return; }
    }
    if (kids.length > 4) return;
    if (kids.length === 1) {
      const [sign] = kids;
      const [from, to] = [/(\d+(?:\.\d+)?)\s*%?\s*$/.exec(before), /^\s*(\d+(?:\.\d+)?)/.exec(after)];
      // 1k ∼ 2k as all of a cell
      const isWhole = [before, after].every((t) => /^\s*\d[\d.,]*\s*\p{L}{0,3}\s*$/u.test(t)) && siblings.length === 3;
      if (isSign(sign, '∼') && isWhole && parseFloat(before) < parseFloat(after)) { if (sign.said !== 'to') sayAnew(x, () => { sign.said = 'to'; }); return; }
      if (isSign(sign, '∼')) { if (from && to && Number(from[1]) < Number(to[1]) && sign.said !== 'to') sayAnew(x, () => { sign.said = 'to'; }); return; }
      if (isSign(sign, '−-') && !sign.said && /\p{L}$/u.test(before) && /^\p{Ll}{3}/u.test(after) && !firstText(x)?.space && !firstText(siblings[at + 1])?.space) sayAnew(x, () => { sign.said = 'hyphen'; });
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
    if (end > at + 1 && isLone(siblings[end], '≫') && [siblings[at + 1], siblings[end - 1]].every((y) => y.role !== 'Formula' && /\p{L}{2}/u.test(textOf(y)))) found.push([siblings, x, '«'], [siblings, siblings[end], '»']);
  });
  if (!found.length || !/^(?:fr|it|es|pt|de)/.test(languageByWords(withoutSources(doc).map(textOf).join(' '))?.tag || '')) return;
  for (const [siblings, x, sign] of found) {
    const pieces = piecesOf(x);
    for (const p of pieces) Object.assign(p, { text: sign, reads: { text: sign } });
    siblings.splice(siblings.indexOf(x), 1, leaf(pieces));
  }
}

/** A square by itself behind what begins with "Proof" ends it, in a paper without an environment for proofs. */
function tellEndsOfProofs(doc) {
  let isOpen = false;
  let stated = null;
  const isSquare = (x) => (x.role === 'Formula' ? !x.display && x.tree && /^[□■∎◻◼]$/.test((x.tree.kids?.length === 1 ? x.tree.kids[0] : x.tree).text || '') : x.role === 'Span' && x.alt === 'square');
  eachElement(doc, (x, siblings) => {
    if (x.role === 'P' || /^H\d?$/.test(x.role)) {
      const text = textOf(x).trim();
      if (/^(Sketch of (the )?)?(Proof|Proofs|Beweis|Preuve|Démonstration|Demostración|Dimostrazione)\b/i.test(text)) isOpen = true;
      else if (/^(H\d?|Title)$/.test(x.role) || /^(Theorem|Lemma|Proposition|Corollary|Definition|Remark|Example)\s+[\dA-Z]/.test(text)) {
        // "Lemma 2. …" and behind it "This follows from (3). □": a proof without the word; a square in the statement ends that
        stated = x.role === 'P' && /^(Theorem|Lemma|Proposition|Corollary)/.test(text) ? x.kids : null;
        isOpen = !!stated;
      }
      return;
    }
    // the last thing of its paragraph
    if (!isOpen || siblings === stated || !isSquare(x) || siblings.slice(siblings.indexOf(x) + 1).some((y) => textOf(y).trim())) return;
    x.alt = 'end of proof';
    if (x.mathml) { x.tree.said = 'end of proof'; x.mathml = mathml(x.tree, false); }
    isOpen = false;
  });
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
    if (bodies.filter((y) => /^\s*[−–-]?[\d.,]*\d\s*%?\s*$/.test(textOf(y))).length < 0.5 * bodies.length) return;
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

/** "or ⊥" of a paper that has ⊥ among the values of its formulas or speaks of a bottom, and has nothing that is perpendicular. */
function tellLoneBottom(formulas, doc, facts) {
  const others = formulas.filter((x) => x.mathml.includes('⊥') && !isLoneBottom(x));
  const isNamed = doc.some((x) => /\bbottom( element)?,? ?⊥/i.test(textOf(x)));
  if (!facts.hasBottom && !isNamed && (!others.length || others.some((x) => !/\bbottom\b/.test(x.alt) || /\bperp(?:endicular)?\b/.test(x.alt)) || doc.some((x) => /\b(perpendicular|orthogonal|transverse)/i.test(textOf(x))))) return;
  for (const x of formulas.filter(isLoneBottom)) sayAnew(x, () => { x.tree.said = 'bottom'; });
}

/** 5^{a} in a table that has a note ^{a} below it: the mark of the note, and no power. */
function tellMarksInTables(doc) {
  const lone = (tree) => (tree?.type === 'msup' && tree.base.type === 'mrow' && !tree.base.kids.length && tree.script.type === 'mi' ? tree.script.text : '');
  eachElement(doc, (float) => {
    const tables = (float.kids || []).filter((k) => k.role === 'Table');
    if (!tables.length || float.role !== 'Sect') return;
    const marks = new Set();
    eachElement(float.kids.filter((k) => k.role !== 'Table'), (x) => { if (x.role === 'Formula' && lone(x.tree)) marks.add(lone(x.tree)); });
    if (marks.size) eachElement(tables, (x) => { if (x.role === 'Formula' && x.tree?.type === 'msup' && x.tree.base.type === 'mn' && marks.has(x.tree.script.text)) sayAnew(x, () => { x.tree.script.upper = true; }); });
  });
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
  if (kids.length === 3 && isSign(kids[1], '≤⩽') && [kids[0], kids[2]].every(isCapital) && (/\bsubgroups?\s*$/i.test(beside(at - 1)) || /^[^.]{0,40}\bsubgroup/i.test(beside(at + 1)))) [sign, word] = [kids[1], 'is a subgroup of'];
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

/** sin⁻¹ x: the inverse sine where the paper speaks of an inverse or an angle and has no arcsin; a cosecant in no paper. */
function tellInverses(formulas, doc) {
  const NAMES = { sin: 'sine', cos: 'cosine', tan: 'tangent', cot: 'cotangent', sinh: 'hyperbolic sine', cosh: 'hyperbolic cosine', tanh: 'hyperbolic tangent' };
  const isInverse = (y) => y.type === 'msup' && !y.said && !!NAMES[y.base?.text] && /^[−-]1$/.test(wordsIn(y.script));
  if (!formulas.some((x) => allIn(x.tree, isInverse).length) || formulas.some((x) => allIn(x.tree, (y) => /^arc(sin|cos|tan|cot)/.test(y.text || '')).length)) return;
  if (!doc.some((x) => /\binver(?:se|ses|t|ts|ted|ting|sion)\b|\bangles?\b/i.test(textOf(x)))) return;
  for (const [name, word] of Object.entries(NAMES)) tellEach(formulas, (tree) => allIn(tree, (y) => isInverse(y) && y.base.text === name && y), { said: `inverse ${word}` });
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

/** (Δu)^⊤ is the tangential part of a vector, where a paper speaks of tangents, and of no transpose and no matrix. */
function tellTangents(formulas, doc) {
  const raised = (tree) => allIn(tree, (y) => isSign(highOf(y), '⊤') && highOf(y));
  // UΣV^⊤, [x, y]^⊤, J_F^⊤ v
  const turns = (tree) => allIn(tree, (y) => (y.kids || []).filter((k) => k.type !== 'mspace').some((k, i, all) => isSign(highOf(k), '⊤') && (isSign(all[i - 1], ']') || isSign(k.base, ']') || /^\p{Lu}$/u.test((stem(k)?.text || '').normalize('NFKC')) && [all[i - 1], all[i + 1]].some((z) => isLetter(stem(z))))) && y).length;
  if (!formulas.some((x) => raised(x.tree).length) || formulas.some((x) => turns(x.tree))) return;
  const text = doc.map(textOf).join('\n');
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
  const known = new Set(formulas.flatMap((x) => rowsOf(x.tree).flatMap(({ kids }) => kids.map((k, i) => (isLeft(k) ? named(k, kids[i + 1]) : '')))));
  known.delete('');
  if (!known.size) return;
  const isOfNext = (k, i, kids) => isOne(k) && !!k.script.isApart && known.has(named(k, kids[i + 1]));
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
  tellEach(formulas, (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => { if (!isSign(k.base, ')]') || !isT(k)) return false; let depth = 0; for (let n = i - 1; n >= 0 && i - n < WIDEST; n--) { if (isSign(kids[n], ')]') || isSign(kids[n].base, ')]')) depth++; else if (isSign(kids[n], '([') && --depth < 0) return false; else if (!depth && isSign(kids[n], ',')) return true; } return false; }).map(highOf)), { mark: 'transpose', upper: undefined });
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
  const having = formulas.filter((x) => /[+−-]/.test(x.mathml || ''));
  for (const x of having) for (const { kids } of rowsOf(x.tree)) kids.forEach((k, i) => {
    // (ℤ, +) has an addition, {+, −} two names
    if (isSign(k, '+') && kids.length > 1 && isAlone(kids, i)) { const isCalled = isSign(kids[i - 1], '(') && isLetter(stem(kids[i - 2])); if (isCalled) called.add(stem(kids[i - 2]).text); if (isCalled || [i - 2, i + 2].some((n) => isSign(kids[n], '−-') && isAlone(kids, n))) isName = true; }
    if (isSign(k, '−-') && k.said === 'dash' && (!isAlone(kids, i) || [kids[i - 2], kids[i + 2]].some((y, n) => isSign(kids[i - 1 + 2 * n], ',') && isLetter(stem(y))))) isPlace = true;
  });
  if (!isName) return;
  const dashes = (tree) => rowsOf(tree).flatMap(({ kids }) => kids.filter((k, i) => isSign(k, '−-') && k.said === 'dash' && isAlone(kids, i) && (!isPlace || (isSign(kids[i - 1], '(') && called.has(stem(kids[i - 2])?.text)))));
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
    return isLetter(stem(before.findLast((y) => y.type !== 'mspace'))) && (isSign(bar, '|∣') ? isDivisor && bar.said === 'divides' : !isDivisor);
  }));
  tellEach(formulas, (tree) => wordsOfPrimes(tree, false), { said: 'is prime' });
  tellEach(formulas, (tree) => wordsOfPrimes(tree, true), { said: 'and is prime' });
}

/** γ_k → Γ is a limit where the words beside it say so or go on with the space it is one in. */
function tellLimits(doc) {
  const OTHERS = '=<>≤≥⩽⩾∈⊂⊆:∶↦⇒⟹⇔∀∃¬∧∨';
  /** The one arrow of a formula that has no other relation, and what stands on its sides. */
  const partsOfArrow = (tree) => {
    const kids = (tree.type === 'mrow' && !tree.fenced ? tree.kids : []).flatMap((k) => (k.type === 'mrow' && !k.fenced ? k.kids : [k])).filter((k) => k.type !== 'mspace' && !isSign(k, '.,;'));
    const at = kids.findIndex((k) => isSign(k, '→⟶'));
    if (at < 1 || at === kids.length - 1 || kids[at].said || kids.some((k, n) => n !== at && (isSign(k, `→⟶${OTHERS}`) || k.type === 'mtext' || k.type === 'mtable'))) return null;
    return { arrow: kids[at], before: kids.slice(0, at), after: kids.slice(at + 1) };
  };
  const isSmall = (k) => isLetter(stem(k)) && /^\p{Ll}$/u.test(stem(k).text.normalize('NFKC'));
  const isCounted = (k) => SCRIPTED.test(k.type) && [lowOf(k), highOf(k)].some((y) => /^[i-nN]$/.test(y?.text?.normalize('NFKC') || ''));
  // x → x₀, S₁ → S₂, u_k → u and f(x_n) → f(x); a space 𝒳 → 𝒴 is none of these
  const isStep = ({ before, after }) => (before.length === 1 && after.length === 1 && ((isSmall(before[0]) && isSmall(after[0])) || (isLetter(stem(before[0])) && stem(before[0]).text === stem(after[0])?.text))) || before.some((k) => isCounted(k)) || (before.length > 1 && !areObjects(before, after) && isSmall(before[0]) && isSmall(after[0]));
  const isIndexedAt = (k) => (SCRIPTED.test(k.type) && [lowOf(k), highOf(k)].some((y) => y?.type === 'mi' && [...y.text].length === 1)) || partsOf(k).some(isIndexedAt);
  const isTime = (text) => /\b(?:as|when|whenever)\s*$/i.test(text) && !/\b(?:such|same|written|known|seen|shown|given|acts?|serves?|them|(?:regard|view|defin|denot|interpret|represent|treat|express|consider|describ)ed)\s+as\s*$/iu.test(text);
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.tree || !x.mathml || !/[→⟶]/.test(x.mathml)) return;
    const parts = partsOfArrow(x.tree);
    if (!parts) return;
    const at = siblings.indexOf(x);
    const [before, after] = [siblings[at - 1], siblings[at + 1]].map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    // "the map id: G → G"
    if (/[:∶]\s*$/.test(before)) return;
    const near = `${before.slice(-60).split(/[.;]\s/).at(-1)} ${after.slice(0, 40).split(/[.;](?:\s|$)/)[0]}`;
    // f(x_n) → f(x) as n → ∞
    if (/^\s*,?\s*(?:as|when|whenever)\s*$/i.test(after) && /\b(?:goes to|down arrow|up arrow)\b/.test(siblings[at + 2]?.alt || '')) { tellEach([x], () => [parts.arrow], { said: 'goes to' }); return; }
    // F_c → E_t (and H_c → E_u) weakly, ℓ(F_n) → ℓ(E) in the weak operator topology
    if (/^\s*(?:weakly|strongly|uniformly|pointwise|almost (?:surely|everywhere)|a\.\s?[es]\.|in (?:the |an? )?(?:[\w*-]+ ){0,3}(?:metric|norm|topology|sense|distribution|probability|law|measure|mean)\b)/i.test(/^\s*(?:,|(?:, )?and)\s*$/.test(after) && /→|⟶/.test(siblings[at + 2]?.mathml || '') && siblings[at + 3]?.role !== 'Formula' ? textOf(siblings[at + 3] || { kids: [] }) : after) && parts.before.some(isIndexedAt)) { tellEach([x], () => [parts.arrow], { said: 'goes to' }); return; }
    if (!isStep(parts)) return;
    // no word of a map there: "the limit functor X_n → X"
    const isLimit = /\bconverg|\btends?\b|\b(?:strongly|weakly|uniformly|pointwise|almost surely)\b|\ba\.s\./.test(near) || (/\blimit\b/.test(near) && !/\b(?:maps?|morphisms?|functors?|projections?)\b/.test(near)) || (/^\s*in\s*$/.test(after) && /^(?:script )?capital [CHLW] (?:sub|superscript)\b/.test(siblings[at + 2]?.alt || ''));
    // "for T → T_0", "we have D_m(t) → D_X(t)": to a value of the same letter, where nothing is changed or replaced
    const [from, to] = [parts.before[0], parts.after[0]];
    const isToOwn = isLetter(stem(from)) && stem(from).text === stem(to)?.text && !(isCounted(from) && (!(isSmall(from) || parts.before.length > 1) || [lowOf(to), highOf(to)].some((y) => /[i-nN]/.test(wordsIn(y).normalize('NFKC'))))) && (isCounted(from) || (/^[0∞∗*⋆c]$/.test(lowOf(to)?.text || '') && !lowOf(from)) || (isSmall(from) && !lowOf(from) && !highOf(from) && isLetter(lowOf(to)) && /^[a-hp-zα-ω]$/.test(lowOf(to).text.normalize('NFKC'))) || /^[∞∗*⋆]$/.test(highOf(to)?.text || '')) && !(highOf(from)?.type === 'mrow' || highOf(from)?.type === 'mn')
      && (/\b(?:let(?:ting)?|for|with|if|where|have|get|obtain|since|because|that|then|so|limit|case)\s*,?\s*$/i.test(before) || (/^\s*(?:,|(?:, )?(?:and|or))\s*$/.test(before) && /\bgoes to\b/.test(siblings[at - 2]?.alt || ''))) && !/\b(?:maps?|morphisms?|functors?|projections?|shift\w*|substitut\w+|replac\w+|rescal\w+|scaling|transform\w*|symmetr\w+|steps?|updat\w+|chang\w+|transitions?|exchang\w+|invarian\w+|rules?|reactions?|decays?)\b/i.test(near);
    if (isTime(before) || isLimit || isToOwn) tellEach([x], () => [parts.arrow], { said: 'goes to' });
  });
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
  const rowsIn = (tree) => { const found = []; const visit = (x, isIndex, isInRule) => { const kids = x.kids || (x.type === 'mo' ? [x] : []); if (kids.some(isJoin)) found.push({ kids, isIndex, isInRule }); for (const y of partsOf(x)) if (y.type !== 'mo') visit(y, isIndex || (SCRIPTED.test(x.type) && y !== x.base), isInRule || (x.type === 'mfrac' && isRule(x)) || (y.type === 'mrow' && kids.some((k) => k.type === 'mfrac' && isRule(k)))); }; visit(tree, false, false); return found; };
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
  const joinsOthers = own.some((x) => JOINS_OTHERS.test(textOf(x))) || joining.some((x) => ARE_COMPARED.test(besideOf.get(x) || '') || rows.get(x).some((row) => isThing(row) || row.kids.some((k, i) => isJoin(k) && [-1, 1].some((step) => isMeasure(partBeside(row.kids, i, step))))));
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
    return [x, { and, isByForm }];
  }));
  // where three places and half of all are statements, one of them by its form, and nothing speaks against it, a X_{t ∧ T} or an a ∧ b + 1, the others are of the same logic
  const all = [...certain.values()].filter(({ and }) => and.size);
  const isReckoned = ({ kids }) => kids.some((k, i) => isJoin(k) && [-1, 1].some((step) => { const part = partBeside(kids, i, step); return !part.some(isRelated) && part.some((y) => isSign(y, '+−') || isSign(stem(y) || y, '∑∏')); }));
  const isOfLogic = !joinsOthers && all.length > 2 && all.length >= joining.length / 2 && all.some(({ isByForm }) => isByForm)
    && !joining.some((x) => rows.get(x).some((row) => isReckoned(row) || (row.isIndex && row.kids.length > 2 && row.kids.some((k) => isJoin(k) && !certain.get(x).and.has(k)))));
  for (const x of joining) {
    const { and } = certain.get(x);
    if (isOfLogic) for (const { kids, isIndex } of rows.get(x)) if (!isIndex) for (const k of kids) if (isJoin(k)) and.add(k);
    const [told, by] = [[...and].filter((k) => k.said), allIn(x.tree, (y) => isJoin(y) && !y.said && !and.has(y) && y)];
    if (told.length) tellEach([x], () => told, { said: undefined, called: undefined });
    for (const [sign, said] of [['∧', 'wedge'], ['∨', 'vee']]) { const these = by.filter((k) => k.text === sign); if (these.length) tellEach([x], () => these, { said, called: said }); }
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
    if (isSign(kids[n], step < 0 ? ')]}' : '([{')) depth++;
    else if (isSign(kids[n], step < 0 ? '([{' : ')]}') && --depth < 0) break;
    else if (!depth && (isSign(kids[n], ',;∧∨') || (kids[n].type === 'mspace' && part.length > 0) || (kids[n].type === 'mtext' && (/[\s,]/.test(kids[n].text.trim()) || /^\s*(?:and|or|if|iff|for|with|where|when|then|but|as|so|hence|thus|while|und|oder|et|ou|y|o|e)\s*$/i.test(kids[n].text))))) break;
    if (kids[n].type !== 'mspace') part.push(kids[n]);
  }
  if (step < 0) part.reverse();
  return isSign(part[0], '([{') && isSign(part.at(-1), ')]}') ? part.slice(1, -1) : part.length === 1 && part[0].fenced ? part[0].kids.slice(1, -1) : part;
}
/** Whether the relations nearest to the ∧ at `i` are of two kinds, a ≤ b ∧ c = d; ∈ and ≠ stand in no chain, nor do a ≥ and a ≤. */
const isMixed = (kids, i) => { const [last, next] = [partBeside(kids, i, -1).findLast(isRelated), partBeside(kids, i, 1).find(isRelated)]; return !!last && !!next && last.text !== next.text && ![last, next].some((k) => isSign(k, '∈∉≠')) && !['<≤⩽', '>≥⩾'].some((up, n, all) => isSign(last, up) && isSign(next, all[1 - n])); };
/** Whether both sides of the ∧ at `i` are statements: with a relation, denied, or a predicate by its name. a ≤ b ∧ c = d may be one chain, and so may a ≤ b ∧ c ≤ d among elements and numbers; behind a number, x ≥ 0 ∧ y ≥ 0, neither is. */
const statesBoth = (kids, i, isAmongOthers = false) => !(kids[i - 1]?.type !== 'mn' && isMixed(kids, i)) && [-1, 1].every((step) => {
  const part = partBeside(kids, i, step);
  // f(x = a ∧ b) = c: what relates in other brackets counts for nothing here
  let depth = 0;
  const has = part.some((k) => { if (isSign(k, '([{')) depth++; else if (isSign(k, ')]}')) depth--; return !depth && (isAmongOthers && kids[i - 1]?.type !== 'mn' ? isSign(k, '∈∉≠<>') : isRelated(k)); });
  return has || (!isAmongOthers && (isSign(part[0], '¬∀∃∄') || (/^m(i|text)$/.test(part[0]?.type) && /^\s*\p{L}{3,}\s*$/u.test(part[0].text) && !/^(?:max|min|sup|inf|log|exp|sin|cos|tan|det|dim|deg|lim|vol|dist|sgn|diag)$/.test(part[0].text.trim()) && isSign(part[1], '('))));
});

/** Words of what is true or false; "see Statement 11.4" and "Conditions (3)" only say where. */
const STATEMENTS = /\b(?:clauses?|conditions?|propositions?|propositional|formulas?|predicates?|satisf(?:y|ies|ied|iable|iability)|literals?|conjunctions?|disjunctions?|Boolean|logical(?:ly)?|statements?|assertions?|premises?|axioms?|guards?)\b(?!\s*\(?(?:\d|[A-Z]?\.?\d|[IVX]+\b))/i;

/** What else a sentence calls ⊕: an operation of its own, a sum of bits. */
const OTHER_SUM = /\bXOR|\bexclusive[- ]?or|\bbit-?wise\b|\bmod(?:ulo)?[- ]\s*(?:2|two)\b|\bbinary\s+operat|(?<!\ba )\bbits?\b|\b(?:is|denotes?|means|as)\s+(?:the\s+)?(?:max|min)imum\b/i;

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
    if (!own[sign.text] || speech(sign) === own[sign.text] || x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, x.display)) continue;
    sign.said = own[sign.text];
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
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

/** Has the cells of diagrams said anew as the formulas of the paper are: a diagram is told in words alone. `cells`: the tree of each by its words. */
function tellDiagrams(doc, cells, facts, says, known) {
  const anew = [...cells].filter(([, tree]) => [facts.hasPairs && setColumns(tree), tell(tree, facts), weigh(tree, says), weighPowers(tree, known)].some(Boolean)).map(([words, tree]) => [words, speech(tree)].map((said) => said.replace(/[.,]$/, ''))).filter(([words, now]) => words !== now).sort(([a], [b]) => b.length - a.length);
  if (!anew.length) return;
  eachElement(doc, (x) => {
    if (!x.alt?.includes('a diagram of ')) return;
    for (const [words, now] of anew) {
      x.alt = x.alt.split(words).reduce((said, rest) => (/(?:^|\b(?:row \d+:|from|to|between|and|labelled)|,) $/.test(said) && /^(?:$|[,;]| (?:to|and|in row)\b)/.test(rest) ? said + now : said + words) + rest);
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
  if (kids[0].base.text === 'ℓ') return /\bspaces?\s*$/i.test(before) || /^\s*[-‐‑–]?\s*(?:norms?|spaces?|summab\w*)\b/i.test(after) ? 'ℓ' : null;
  const isSpace = /\b(?:class|spaces?|(?:converg\w*|bounded|dense|compact|embed\w*|continuous|integrable) in(?:to)?)\s*$/i.test(before) || /^\s*[-‐‑–]?\s*(?:(?:semi)?norms?|spaces?|functions?|convergen(?:t|ce)|regular\w*|smooth|class|manifolds?|diffeo\w*|topolog\w*)\b/i.test(after)
    // C³ may be the cube of a tensor: "the C³ contraction"
    || (/^[LHW]$/.test(kids[0].base.text.normalize('NFKC')) && /^\s*[-‐‑–]?\s*(?:inner products?|scalar products?|integrab\w*|cohomolog\w*|stability|contraction|gradient flow|projections?|cocycles?)\b|^\s*[-‐‑–]\s*(?!terms?\b|depend)\p{L}{3}/iu.test(after));
  return isSpace ? kids[0].base.text : null;
}

/** The word before a letter that names one of several things. */
const NAMED_BY = /\b(measures?|laws?|distributions?|process(es)?|famil(y|ies)|sequences?|iterates?|functors?|sheaf|sheaves|groups?|topolog(y|ies)|labels?|types?|operators?|maps?|metrics?|cocycles?|classes|class)\s*$/i;
/** A paper without the list of what it cites: a title on preferences is no reason to hear one. */
function withoutSources(doc) {
  let isListed = false;
  return doc.filter((x) => {
    if (/^H/.test(x.role)) isListed = /^[\d.\s]*(?:references|bibliography|literature(?: cited)?|works cited)[.:]?$/i.test(textOf(x).trim());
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

/** Reads all formulas of a document, and has those said anew of whose signs the others tell. */
function readPaper(doc, cells = new Map(), isBoldPiece = () => false) {
  readQuotes(doc);
  tellMinusInCells(doc);
  tellEndsOfProofs(doc);
  return reading(() => readFormulas(doc, cells, isBoldPiece));
}
function readFormulas(doc, cells, isBoldPiece) {
  const own = withoutSources(doc);
  const formulas = [];
  eachElement(doc, (x, siblings) => { if (x.role === 'Formula' && x.tree && x.mathml) { tellArrow(x, siblings); tellLoneArrow(x, siblings); tellHyphen(x, siblings); } });
  eachElement(doc, (x) => { if (x.role === 'Formula' && x.tree && x.mathml) formulas.push(x); });
  partCapitals(formulas, own);
  const hasCrosses = formulas.some((x) => x.alt === 'cross');
  if (formulas.some((x) => x.alt === 'times')) eachElement(doc, (x, siblings) => { if (x.role === 'Formula' && x.tree && x.mathml) tellLoneCross(x, siblings, hasCrosses); });
  if (formulas.some((x) => x.isCheck)) formulas.forEach(tellLoneRoot);
  formulas.forEach(tellTyped);
  tellItalicUnits(formulas, own, sayAnew);
  if (own.some((x) => /\binteger\s+partitions?\b|\bpartitions?\s+of\s+(?:an?\s+|the\s+)?(?:positive\s+|natural\s+)?(?:integers?|numbers?)\b|\bYoung\s+(?:diagrams?|tableaux?)\b/i.test(textOf(x)) || speaksOf('partitions', textOf(x)))) tellPartitions(formulas);
  tellRules(doc, sayAnew);
  readColumns(formulas);
  const facts = factsOf(formulas.map((x) => x.tree));
  // ω¹ and ω²: of a letter that is a number in the paper, and has no third one, the second is a square
  const thirds = new Set();
  each(formulas.map((x) => x.tree), (y) => { if (highOf(y)?.text === '3' && isLetter(stem(y))) thirds.add(stem(y).text); });
  for (const name of knownFrom(formulas.map((x) => x.tree)).numbers) if (!thirds.has(name)) facts.reckoned.add(name);
  eachElement(doc, (x, siblings) => { const name = spaceInWords(x, siblings); if (name) facts.named.add(name); });
  if (formulas.some((x) => x.mathml.includes('≡'))) eachElement(doc, markCongruences);
  const isForeign = formulas.length > 0 && !isEnglish(own.map(textOf).join(' '));
  /** Whether a paper in another language than English speaks of that. */
  const speaksAbroad = (name) => isForeign && own.some((x) => speaksOf(name, textOf(x)));
  const speaksOfChance = () => own.some((x) => /\b(distribut(?!iv)|random|probab|stochast|sampl)/i.test(textOf(x))) || speaksAbroad('isRandom');
  const isIn = (sign) => formulas.some((x) => x.mathml.includes(sign));
  // θ^∘ is so many degrees only where words beside the letter speak of an angle or a temperature
  facts.angles = new Set();
  if (isIn('∘')) {
    const ANGLE = String.raw`\b(?:degrees?|angles?|temperatures?|latitudes?|longitudes?|azimuths?|inclin\w+|tilt\w*|rotat\w+|orientations?|declinations?|elevations?|headings?|celsius)\b`;
    const [behind, ahead] = [new RegExp(`${ANGLE}[^.;]{0,40}$`, 'i'), new RegExp(`^[^.;]{0,30}${ANGLE}`, 'i')];
    eachElement(doc, (x, siblings) => {
      if (x.role !== 'Formula' || !x.tree) return;
      const at = siblings.indexOf(x);
      // the angle is 30°, θ° or θ₁°
      const before = siblings.slice(Math.max(0, at - 6), at).map((y) => (y.role === 'Formula' ? '' : textOf(y))).join('').slice(-90);
      const after = siblings[at + 1] && siblings[at + 1].role !== 'Formula' ? textOf(siblings[at + 1]).slice(0, 60) : '';
      if (behind.test(before) || ahead.test(after)) each([x.tree], (y) => { if (isLetter(y)) facts.angles.add(y.text); });
    });
  }
  facts.isOnForms = isIn('∧') && own.some((x) => /\b(?:differential|symplectic|holomorphic|harmonic|volume|contact)\s+forms?\b|(?:\b\d|\b[pkqnr])[-‐]forms?\b|\bwedge\s+products?\b|\bexterior\s+(?:derivative|algebra|power|product)/i.test(textOf(x)));
  facts.hasWedgeProducts = facts.isOnForms && own.some((x) => /\bwedge\s+products?\b|\bexterior\s+(?:algebra|power|product)/i.test(textOf(x)));
  facts.hasNoLogic = isIn('∧') && !['¬', '∀', '∃', '∨', '⊢', '⊨', '⟹', '⇒', '⇔', '⟺'].some(isIn) && !own.some((x) => /\blogic|\bbool|\b(?:con|dis)junct|\bpredicates?\b|\bpropositional\b|\bevents?\b/i.test(textOf(x)));
  facts.isOfLogic = (isIn('∧') || isIn('∨')) && own.some((x) => /\b((dis|con)junctions?|negations?|propositional)\b/i.test(textOf(x))) && !own.some((x) => /\b(wedge products?|exterior|differential forms?|lattices?|semilattices?)\b/i.test(textOf(x)));
  // p ∼ q beside p ≿ q: one is liked as well as the other
  facts.hasOwnTilde = formulas.some((x) => x.mathml.includes('∼') && hasOwnTilde(x.tree));
  facts.isOfTwoBounds = isIn('∼') && own.some((x) => definesByTwoBounds(textOf(x)));
  // "the equivalence relation ∼", also where two bounds make it
  facts.isOwnEquivalence = facts.isOfTwoBounds && own.some((x) => /\bequivalence\s+relation\b[^.;]{0,40}∼|∼[^.;]{0,60}\bequivalence\s+relation\b/i.test(textOf(x)));
  facts.isAboutChance = (facts.isRandom || (isIn('∼') && speaksOfChance())) && !isIn('≿') && !facts.isOfTwoBounds;
  // P ≪ Q, where the paper says that it stands for supp(P) ⊆ supp(Q)
  // a paper that says it once means it of all kernels, K(x, ·) ≪ K₀(x, ·)
  facts.hasMeasures = isIn('≪') && own.some((x) => /\babsolutely\s+continuous|\bRadon.Nikod|(?:≪|<\s*<)[^.]{1,60}\bsupp\s*\([^()]*\)\s*[⊆⊂]\s*supp\b/i.test(textOf(x)));
  facts.hasLaws = (isIn('≪') || isIn('≫')) && !facts.hasMeasures && own.some((x) => /\b(?:probability|two)\s+(?:distributions?|measures?|laws?)\b/i.test(textOf(x)));
  facts.isWayBelow = isIn('≪') && own.some((x) => /\bway[-‐ ]below\b/i.test(textOf(x)));
  // V^⊥ is what is orthogonal to V; in a paper with A ∪ {⊥}, which speaks of nothing orthogonal, α^⊥ is α with a value for the bottom
  const [hasRaised, isValue] = [formulas.some((x) => { let isRaised = false; each([x.tree], (y) => { if (isSign(highOf(y), '⊥')) isRaised = true; }); return isRaised; }), formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '⊥') && isSign(kids[i - 1], '{') && isSign(kids[i + 1], '}'))))];
  facts.hasBottom = isIn('⊥') && !own.some((x) => /\b(orthogonal|perpendicular|transverse)/i.test(textOf(x))) && !speaksAbroad('isOrthogonal') && (isValue || (!hasRaised && own.some((x) => /\b(bottom|least)\s+element\b/i.test(textOf(x)))));
  facts.isOnCategories = isIn('≃') && (own.some((x) => /\b(categor(y|ies|ical)|functors?|homotopy)\b/i.test(textOf(x))) || speaksAbroad('isOnCategories'));
  facts.hasWeakLimits = (isIn('⇒') || isIn('⟹')) && own.some((x) => /\bconverge\w*\s+(weakly|in\s+(distribution|law))\b|\bweak(ly)?\s+(converge\w*|limits?)\b/i.test(textOf(x)));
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
    if (x.role !== 'Formula' || !x.mathml || !(isLonePower || /[∼⊩≁⊮≃≄⇒⟹⊕⨁]/.test(x.mathml))) return;
    const [before, next] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    // x ∼ π (or arg max)
    const after = /^\s*\(?or\s*$/.test(next) ? `${next} ${textOf(siblings[siblings.indexOf(x) + 2] || { kids: [] })}` : next;
    // "a random variable X such that X ∼ f"
    const [chance] = x.mathml.includes('∼') && /^\s*(?:such that|so that|with|where|satisfying|and)\s*$/i.test(before) ? /\brandom\s+\p{L}+\s*$/iu.exec(textOf(siblings[siblings.indexOf(x) - 3] || { kids: [] })) || [] : [];
    // up to the end of the sentence
    wordsBeside.set(x, `${chance ? `${chance} ` : ''}${before.slice(-90).split(/[.;]\s/).at(-1)} ${after.slice(0, 70).split(/[.;](?:\s|$)/)[0]}`);
  });
  const joined = new Set();
  for (const x of formulas) if (x.mathml.includes('∘')) joinedWithOthers(x.tree, joined);
  const says = reasonsIn(own.map(textOf), [...wordsBeside].filter(([x]) => x.mathml.includes('∼')).map(([, near]) => near), facts.hasOwnTilde, facts.isAboutChance, joined, isForeign);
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
  says.nearsNumbers = facts.sizes > 0 && !facts.spaces;
  says.deniesDivision = formulas.some((x) => /\bdoes not divide\b/.test(x.alt));
  says.hasShrieks = formulas.some((x) => /\blower shriek\b/.test(x.alt));
  says.hasFactorials = formulas.some((x) => x.mathml.includes('!') && hasFactorial(x.tree));
  // w · (r, s), and not the place left free in f(·)
  says.hasProducts = /[·⋅]<\/mo>/.test(formulas.map((x) => x.mathml).join('')) && formulas.some((x) => { let found = false; each([x.tree], (y) => (y.kids || []).forEach((k, i) => { if (isSign(k, '·⋅') && y.kids[i - 1] && y.kids[i + 1] && !isSign(y.kids[i - 1], '([{,;|∣=') && !isSign(y.kids[i + 1], ')]},;|∣=')) found = true; })); return found; });
  for (const x of formulas) {
    let isNumberedIn = false;
    each([x.tree], (y) => { if (isNumbered(y, facts) || isOneOfRow(y, facts) || isStep(y, facts) || isPlaced(y, facts) || isComponent(y, facts) || isSummed(y, facts) || (facts.hasTMatrix && highOf(y)?.mark === 'transpose') || (facts.hasSignBelow && isSignedLetter(lowOf(y))) || (facts.convolves && isSquareOfStar(y)) || isStepBack(y, facts) || (highOf(y)?.text === '∘' && isLetter(stem(y))) || (facts.isInSpacetime && PLACES.test(highOf(y)?.text || '')) || facts.counted.has(y.base?.text)) isNumberedIn = true; });
    if (facts.families.size && /<mn>/.test(x.mathml) && /<msubsup/.test(x.mathml)) isNumberedIn = true;
    if (facts.hasMatrices && /<mo[^>]*>\[</.test(x.mathml)) isNumberedIn = true;
    if (mayHoldName(x.alt, facts.scriptNames)) isNumberedIn = true;
    if (facts.hasDashes && /[([⟦]<\/mo>(<mrow>)?<mo[^>]*>−/.test(x.mathml)) isNumberedIn = true;
    if (!isNumberedIn && !/[|∣≤⩽∼≡≢≃≅≪≫⇒⟹∧∨⋀⋁∘≺⊥]|>\/</.test(x.mathml) && !WEIGHED.test(x.mathml) && !(/ to the [ij]\b/.test(x.alt) && / superscript [ij]\b/.test(x.alt))) continue;
    const isWhole = { alt: x.alt === speech(x.tree), mathml: x.mathml === mathml(x.tree, x.display) };
    if (!isWhole.alt || !isWhole.mathml || ![tell(x.tree, facts), weigh(x.tree, says, wordsBeside.get(x))].some(Boolean)) continue;
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
  tellOrders(formulas);
  tellLoneBottom(formulas, own, facts);
  tellRanges(doc, formulas);
  tellDashes(doc);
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
  tellStars(formulas);
  tellCapitals(formulas);
  tellInverses(formulas, own);
  tellTangents(formulas, own);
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
  if (facts.hasDashes) tellSlotsBelow(formulas);
  tellBoldAround(doc, formulas, isBoldPiece);
  tellBoldCells(doc, isBoldPiece);
  tellLimits(doc);
  // V^∨ is the dual where the paper has the word
  if (formulas.some((x) => x.mathml?.includes('∨')) && own.some((x) => /\b(?:bi|co|self-?|pre)?dual|\bcontragredient|\bcoroots?\b/i.test(textOf(x)))) tellEach(formulas, (tree) => allIn(tree, (y) => SCRIPTED.test(y.type) && isSign(highOf(y), '∨') && !highOf(y).mark && highOf(y)), { mark: 'dual' });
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
  // "a superscript is the result of the original paper": what stands above a number in the cells of such a table
  const results = new Set();
  eachElement(doc, (x) => {
    if (!x.kids?.some((k) => k.role === 'Caption' && /\bsuperscripts?\b|\braised\s+(?:numbers?|values?|figures?)\b/i.test(textOf(k)))) return;
    eachElement(x.kids, (y) => { if (y.role === 'TD') eachElement(y.kids, (f) => { if (f.role === 'Formula' && f.tree) for (const k of allIn(f.tree, (z) => z.type === 'msup' && z)) results.add(k); }); });
  });
  const known = findProven(trees, knownFrom(trees, { results, listed, primes, constants, volumes, hasComponentsAbove: own.some((x) => /\b(?:components?|coordinates?|entr(?:y|ies))\b[^.]{0,80}\b(?:superscripts?|upper\s+ind(?:ex|ices))\b|\b(?:superscripts?|upper\s+ind(?:ex|ices))\b[^.]{0,80}\b(?:components?|coordinates?|entr(?:y|ies))\b/i.test(textOf(x))), capitals: facts.numbers, named, isOnGenera: [/\bgen(?:us|era)\b/i, /\bsymbols?\b/i, /\blattices?\b|\bquadratic\s+(?:forms?|spaces?|modules?)\b/i].every((is) => own.some((x) => is.test(textOf(x)))) }));
  for (const x of formulas) if (/<m(?:su(?:p|bsup)|multiscripts)/.test(x.mathml)) sayAnew(x, () => { known.isNearSpace = /\b(?:spaces?|norms?|bounds?|bounded|bounding|estimates?|integrab\w+|regularity|convergence)\b/i.test(wordsBeside.get(x) || ''); known.isNearLength = !known.isNearSpace && /\b(?:lattices?|lengths?|sizes?|widths?|sides?|chains?|scal(?:e|es|ing))\b/i.test(wordsBeside.get(x) || ''); return weighPowers(x.tree, known); });
  known.isNearSpace = known.isNearLength = false;
  tellOthers(formulas, known);
  const highs = highsIn(trees);
  for (const x of formulas) if (/<m(?:su(?:p|bsup)|multiscripts)/.test(x.mathml)) sayAnew(x, () => agree(x.tree, highs, wordsBeside.get(x)));
  if (cells.size) tellDiagrams(doc, cells, facts, says, known);
  tellMarksInTables(doc);
  return (tree) => { tell(tree, facts); weigh(tree, says); weighPowers(tree, known); agree(tree, highs); };
}

module.exports = { readPaper, factsOf, tell };
