/**
 * What only the whole paper tells of a sign: |F| is no absolute value where
 * another formula has x ∈ F, and in x ∼ P the P is a law where another one
 * has the mean over x ∼ P. Runs over the finished document. Where the paper
 * does not say it clearly, the words stay as they are; bars that hold no
 * number are named as signs, since a set may have a size, a measure or a
 * length.
 */
const { isBinomial, speech, wordOf } = require('./speech.js');
const { mathml } = require('./mathml.js');
const { each: eachElement, firstText, textOf } = require('./elements.js');
const { WIDEST, bracketsIn, endsOfPairs, kept } = require('./brackets.js');
const { isOfSpace } = require('./meaning.js');
const { reasonsIn, weigh, WEIGHED } = require('./evidence.js');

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
const partsOf = (x) => [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k])].filter((y) => y && typeof y === 'object');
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
    && (named.has(letter.text) || /[ℙ\u{1d538}-\u{1d550}]/u.test(letter.text) || (/^\p{Lu}$/u.test(letter.text) && sets.has(`${letter.text}${lowOf(x) ? '_' : ''}^`)) || (isLetter(lowOf(x)) && firsts.has(letter.text)));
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
  const facts = { spaces: 0, sizes: 0, stepped: new Set(), begun: new Set(), ofOne: new Set(), firsts: new Set(), sets: new Set(), others: new Set(), laws: new Set(), named: new Set(), indexed: new Set(), counted: new Set(), fifths: new Set(['γ']), vectors: new Set(), components: new Set(), pairs: new Set(), isInSpacetime: false, above: new Set(), summed: new Set(), raised: new Set(), barred: new Set(), families: new Set(), interiors: new Set(), goesBack: hasStepsBack(trees), wedges: 0, ands: 0, places: new Set(), equivalences: new Set(), hasFrame: false, hasSignBelow: false, hasTMatrix: false, hasMeasures: false, hasWeakLimits: false, isOnCategories: false, isRandom: false };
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
    if (x.type === 'msubsup' && high.type === 'mn' && high.text === '1' && isLetter(x.base) && x.base.text !== 'e' && isLetter(x.low)) facts.firsts.add(x.base.text);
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
      if (/^[‖∥⟩)]$/.test(signOf(k) || '') && isSpaceLike(lowOf(k))) facts.named.add(lowOf(k).base.text);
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
/** x ≤ y ∧ y ≤ x: the same relation on both sides makes two statements. */
const joinsSame = (kids, i) => { const [one, other] = sidesOfArrow(kids, i).map((part) => (part.find((k) => isSign(k, '<>≤≥⩽⩾≠∈∉⊂⊆≺⪯')) || {}).text); return !!one && one === other; };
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
/** Whether that is a statement: a relation, words, (ii), a relation by itself or its own sign between letters, or what stands for one, p, A and P(x). */
const isStatement = (part) => part.some((k) => isSign(k, STATES) || isSign(k.base, STATES) || k.type === 'mtext' || (k.type === 'mrow' && isStatement(k.kids)) || (k.type === 'mtable') || ((k.base || k).type === 'mo' && (k.base || k).role === 'rel'))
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

/** Gives the signs of a formula the words the paper has for them; whether there were any. */
function tell(tree, facts) {
  let isTold = false;
  const powers = new Set([...powersIn(tree), ...squaresIn(tree, facts), ...(facts.hasMoments ? momentsIn(tree) : [])]);
  each([tree], (x) => {
    if ((isNumbered(x, facts) && !powers.has(x)) || (highOf(x)?.type === 'mn' && !highOf(x).upper && lowOf(x) && facts.families.has(`${stem(x)?.text}_${wordsIn(lowOf(x))}`)) || isPlaced(x, facts)) { highOf(x).upper = true; isTold = true; }
    if (isStepBack(x, facts)) { highOf(x).upper = true; isTold = true; }
    if (facts.convolves && isSquareOfStar(x)) { delete highOf(x).mark; highOf(x).upper = true; isTold = true; }
    // P_⊥ is P with a least element
    if (isSign(lowOf(x), '⊥') && facts.hasBottom && isCapital(x)) { lowOf(x).said = 'bottom'; isTold = true; }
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
    if (x.type === 'msub' && x.base.text === '∼' && /^[ℚℝℤ]$/.test(x.script.text || '')) { x.base.said = 'tilde'; isTold = true; return; }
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
      if (k.type === 'mo' && k.text === '∼' && (/or similar/.test(k.said || '') || (k.said === 'is similar to' && of && isLetter(stem(kids[i + 1])) && isDrawn(of.base, kids[i + 1])) || (facts.isRandom && isNamedLaw(kids, i + 1))) && isBeforeLaw(kids, i, of, facts)) { k.said = 'is distributed as'; isTold = true; }
      // G/N and W/Z are no fractions, E/E₀ is one, and a field L stands over K
      else if (k.isOfCapitals && !k.said && !(facts.isOnFields && [kids[i - 1], kids[i + 1]].every((y) => /^[A-Z\u{1d434}-\u{1d44d}]$/u.test(stem(y)?.text || ''))) && ![kids[i - 1], kids[i + 1]].every((y) => facts.numbers.has(stem(y).text) && !facts.sets.has(stem(y).text))) { k.said = 'slash'; isTold = true; }
      // e(P | Q) where nothing is random: what the bar means only the paper says
      else if (isSign(k, '|∣') && k.said === 'given' && k.isGuess && (!facts.speaksOfChance || (facts.countsChanges && kids.some((y) => stem(y)?.text === 'var')))) { k.said = 'vertical bar'; isTold = true; }
      // nothing is random in this paper
      else if (k.type === 'mo' && k.text === '∼' && (/or similar|^is similar to$/.test(k.said || '') || (k.said === 'is about' && facts.isOnDivisors && kids.slice(0, i).some((y) => isLetter(stem(y))))) && !facts.isAboutChance) { k.said = facts.isOnDivisors ? 'is linearly equivalent to' : 'is similar to'; isTold = true; }
      // 7 ≡ 1 leaves the same remainder; u ≡ 0 is identical to it
      if (isSign(k, '≡≢') && (hasModulus(kids.slice(i, i + WIDEST)) || facts.isModular || k.isCongruence)) { k.said = k.text === '≢' ? 'is not congruent to' : 'is congruent to'; isTold = true; }
      else if (isSign(k, '≡') && !facts.isModular && kids.length === 3 && facts.countsAnew && isPart(kids[0]) && (isPart(kids[2]) || (kids[2].type === 'mn' && kids[2].text !== '0'))) { k.said = 'is equivalent to'; isTold = true; }
      // p ≃ 0.96 is near it, and so is p ≅ 0.96: no limit is taken
      // ΠΩ ≅ 1: a whole number by itself may be an object
      const isObject = k.text === '≅' && ((side) => side.length === 1 && side[0].type === 'mn' && /^\d+$/.test(side[0].text))(sidesOf(kids, i)[1].filter((y) => y.type !== 'mspace'));
      if (k.type === 'mo' && ((k.text === '≃' && !k.said) || (k.text === '≅' && !isObject)) && isOneNumber(sidesOf(kids, i)[1])) { k.said = 'is approximately equal to'; isTold = true; }
      if (k.type === 'mo' && k.text === '≃' && !k.said) {
        const own = sidesOfEquivalence(kids, i) || (facts.equivalences.size === 1 && !(facts.equivalences.has('numbers') && isCapital(kids[i - 1]) && isCapital(kids[i + 1])) ? [...facts.equivalences][0] : facts.isOnCategories ? 'spaces' : 'none');
        if (own === 'numbers' && facts.spaces > facts.sizes) { k.said = 'tilde equals'; isTold = true; }
        if (own !== 'numbers') { k.said = own === 'spaces' && facts.isOnCategories ? 'is equivalent to' : EQUIVALENCES[own]; isTold = true; }
      }
      if (isSign(k, '≺') && !k.said && facts.hasSubmodels && isCapital(kids[i - 1]) && isCapital(kids[i + 1])) { k.said = 'is an elementary submodel of'; isTold = true; }
      if (isSign(k, '∘') && !k.said && facts.hasProductOfEntries) { k.said = 'circle'; isTold = true; }
      if (k.type === 'mo' && k.text === '≪' && !k.said && facts.isWayBelow) { k.said = 'is way below'; isTold = true; }
      if (k.type === 'mo' && k.text === '≪' && !k.said && facts.hasMeasures && isOfMeasures(sidesOf(kids, i))) { k.said = 'is absolutely continuous with respect to'; isTold = true; }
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
      // x ∧ x = x is reckoned, and no statement
      const isTerm = (y) => isLetter(stem(y));
      // of a very wide row what is around it
      const isWide = kids.length > 2 * WIDEST && isSign(stem(k), '∧∨⋀⋁');
      const [row, at] = isWide ? [kids.slice(Math.max(0, i - WIDEST), i + WIDEST), Math.min(i, WIDEST)] : [kids, i];
      const isReckoned = isSign(k, '∧∨') && isTerm(kids[i - 1]) && isTerm(kids[i + 1]) && outside(row, (y) => isSign(y, '=')).length === 1 && !row.some((y) => isSign(y, '<>≤≥∈≠⊢⊨⇒⇔∀∃¬'));
      if (isSign(k, '∧∨') && facts.isOfLogic && !isReckoned && /^(wedge|vee)$/.test(k.said || '')) { delete k.said; delete k.called; isTold = true; }
      if (isSign(k, '∧∨') && !k.said && !facts.isOfLogic && facts.wedges > facts.ands && areMet(row, at, facts) && !joinsSame(row, at) && !isStated(row, at)) { k.said = k.text === '∧' ? 'wedge' : 'vee'; isTold = true; }
      const big = /^[⋀⋁]$/.test(stem(k)?.text || '') && !stem(k).said && !facts.isOfLogic && facts.wedges > facts.ands && !isSign(kids[i + 1], '(') && !isStated(row, at) ? stem(k) : null;
      if (big) { big.said = big.called = big.text === '⋀' ? 'big wedge' : 'big vee'; isTold = true; }
      const bound = facts.isVinogradov && /^[≪≫]$/.test((k.base || k).text || '') && (k.type === 'mo' || k.type === 'msub') ? k : null;
      if (bound && !bound.said) { bound.said = `${/≪/.test((k.base || k).text) ? 'is at most' : 'is at least'} a constant ${k.type === 'msub' ? `depending on ${speech(k.script)} ` : ''}times`; isTold = true; }
      // the quotient X/∼
      if (k.type === 'mo' && k.text === '∼' && isSign(kids[i - 1], '/') && (!kids[i + 1] || /^[,;.=)\]}]$/.test(signOf(kids[i + 1]) || ''))) { k.said = 'tilde'; isTold = true; }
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

/** The hyphen of $k-$th, typed in the formula: nothing is taken from k. */
function tellHyphen(x, siblings) {
  const { kids } = x.tree;
  const next = siblings[siblings.indexOf(x) + 1];
  if (!next || x.display || x.tree.type !== 'mrow' || kids.length < 2 || !isSign(kids.at(-1), '−') || !/^(th|st|nd|rd)\b/.test(textOf(next).trimStart())) return;
  x.tree = { ...x.tree, kids: [...kids.slice(0, -1), { type: 'mtext', text: '-' }] };
  x.alt = speech(x.tree);
  x.mathml = mathml(x.tree, false);
}

/** A square by itself behind what begins with "Proof" ends it, in a paper without an environment for proofs. */
function tellEndsOfProofs(doc) {
  let isOpen = false;
  const isSquare = (x) => (x.role === 'Formula' ? !x.display && x.tree && /^[□■∎◻◼]$/.test((x.tree.kids?.length === 1 ? x.tree.kids[0] : x.tree).text || '') : x.role === 'Span' && x.alt === 'square');
  eachElement(doc, (x, siblings) => {
    if (x.role === 'P' || /^H\d?$/.test(x.role)) {
      const text = textOf(x).trim();
      if (/^(Sketch of (the )?)?(Proof|Proofs|Beweis|Preuve|Démonstration|Demostración|Dimostrazione)\b/i.test(text)) isOpen = true;
      else if (/^(H\d?|Title)$/.test(x.role) || /^(Theorem|Lemma|Proposition|Corollary|Definition|Remark|Example)\s+[\dA-Z]/.test(text)) isOpen = false;
      return;
    }
    // the last thing of its paragraph
    if (!isOpen || !isSquare(x) || siblings.slice(siblings.indexOf(x) + 1).some((y) => textOf(y).trim())) return;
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
  if (!before?.pieces || !after?.pieces || !/(?:\p{L}{2}|\p{P})$/u.test(textOf(before)) || !/^\p{L}{2}/u.test(textOf(after))) return;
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
 * matrix that is given in the paper, or is the value of a bold letter. Then all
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
  const isColumn = (kids, i) => matrices.has(kids[i - 1]?.text) || holdsTable(kids[i - 1]) || (isSign(kids[i - 1], '=') && isBold(kids[i - 2])) || (isSign(kids[i + 1], '=') && isBold(kids[i + 2]));
  if (!rows.some(({ kids }) => kids.some((k, i) => isBinomial(k) && isColumn(kids, i)))) return;
  for (const x of formulas) {
    let isTold = false;
    each([x.tree], (y) => {
      if (!isBinomial(y) || [y.kids[1].top, y.kids[1].bottom].some((k) => k.type === 'mn')) return;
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
  if (!facts.hasBottom && !isNamed && (!others.length || others.some((x) => !/\bbottom\b/.test(x.alt) || /\bperpendicular\b/.test(x.alt)) || doc.some((x) => /\b(perpendicular|orthogonal|transverse)/i.test(textOf(x))))) return;
  for (const x of formulas.filter(isLoneBottom)) sayAnew(x, () => { x.tree.said = 'bottom'; });
}

/** |a⟩ is a ket only where a paper speaks of physics: in one on Petri nets a transition. */
const HAS_STATES = /quantum|\bqu[bd]its?\b|\bkets?\b|\bDirac\b|\bHilbert|\bHamiltonian|eigen|superpos|\bspins?\b|photon|fermion|boson|wave.?function|\bBloch\b|\bFock\b|particle/i;
function tellNoKets(formulas, doc) {
  const own = formulas.filter((x) => /\bket\b/.test(x.alt));
  // |0⟩ and |ψ⟩ are states without a word on it
  if (!own.length || formulas.some((x) => /\b(bra|ket ([\d+]|plus|minus|psi|phi|up))\b/.test(x.alt)) || doc.some((x) => HAS_STATES.test(textOf(x)))) return;
  for (const x of own) sayAnew(x, () => each([x.tree], (y) => { if (y.named === 'ket') delete y.named; }));
}

/** Changes the tree of a formula by `change` and says it anew, where its words are still those of its tree. */
function sayAnew(x, change) {
  const display = !!x.display;
  if (x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, display)) return;
  change();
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

/** Has the cells of diagrams said anew as the formulas of the paper are: a diagram is told in words alone. `cells`: the tree of each by its words. */
function tellDiagrams(doc, cells, facts, says) {
  const anew = [...cells].filter(([, tree]) => [tell(tree, facts), weigh(tree, says)].some(Boolean)).map(([words, tree]) => [words, speech(tree)].map((said) => said.replace(/[.,]$/, ''))).filter(([words, now]) => words !== now).sort(([a], [b]) => b.length - a.length);
  if (!anew.length) return;
  eachElement(doc, (x) => {
    if (!x.alt?.includes('a diagram of ')) return;
    for (const [words, now] of anew) {
      x.alt = x.alt.split(words).reduce((said, rest) => (/(?:^|\b(?:row \d+:|from|to|between|and)|,) $/.test(said) && /^(?:$|[,;]| (?:to|and|in row)\b)/.test(rest) ? said + now : said + words) + rest);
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

/** Reads all formulas of a document, and has those said anew of whose signs the others tell. */
function readPaper(doc, cells = new Map()) {
  tellEndsOfProofs(doc);
  const formulas = [];
  eachElement(doc, (x, siblings) => { if (x.role === 'Formula' && x.tree && x.mathml) { tellArrow(x, siblings); tellLoneArrow(x, siblings); tellHyphen(x, siblings); } });
  eachElement(doc, (x) => { if (x.role === 'Formula' && x.tree && x.mathml) formulas.push(x); });
  const hasCrosses = formulas.some((x) => x.alt === 'cross');
  if (formulas.some((x) => x.alt === 'times')) eachElement(doc, (x, siblings) => { if (x.role === 'Formula' && x.tree && x.mathml) tellLoneCross(x, siblings, hasCrosses); });
  if (formulas.some((x) => x.isCheck)) formulas.forEach(tellLoneRoot);
  readColumns(formulas);
  const facts = factsOf(formulas.map((x) => x.tree));
  eachElement(doc, (x, siblings) => { const name = spaceInWords(x, siblings); if (name) facts.named.add(name); });
  if (formulas.some((x) => x.mathml.includes('≡'))) eachElement(doc, markCongruences);
  const speaksOfChance = () => doc.some((x) => /\b(distribut(?!iv)|random|probab|stochast|sampl)/i.test(textOf(x)));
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
  facts.isOfLogic = (isIn('∧') || isIn('∨')) && doc.some((x) => /\b((dis|con)junctions?|negations?|propositional)\b/i.test(textOf(x))) && !doc.some((x) => /\b(wedge products?|exterior|differential forms?|lattices?|semilattices?)\b/i.test(textOf(x)));
  // p ∼ q beside p ≿ q: one is liked as well as the other
  facts.hasOwnTilde = formulas.some((x) => x.mathml.includes('∼') && hasOwnTilde(x.tree));
  facts.isAboutChance = (facts.isRandom || (isIn('∼') && speaksOfChance())) && !isIn('≿');
  facts.hasMeasures = isIn('≪') && doc.some((x) => /\babsolutely\s+continuous|\bRadon.Nikod/i.test(textOf(x)));
  facts.isWayBelow = isIn('≪') && doc.some((x) => /\bway[-‐ ]below\b/i.test(textOf(x)));
  facts.hasBottom = isIn('⊥') && !formulas.some((x) => { let isRaised = false; each([x.tree], (y) => { if (isSign(highOf(y), '⊥')) isRaised = true; }); return isRaised; }) && !doc.some((x) => /\b(orthogonal|perpendicular|transverse)/i.test(textOf(x))) && (doc.some((x) => /\b(bottom|least)\s+element\b/i.test(textOf(x))) || formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isSign(k, '⊥') && isSign(kids[i - 1], '{') && isSign(kids[i + 1], '}')))));
  facts.isOnCategories = isIn('≃') && doc.some((x) => /\b(categor(y|ies|ical)|functors?|homotopy)\b/i.test(textOf(x)));
  facts.hasWeakLimits = (isIn('⇒') || isIn('⟹')) && doc.some((x) => /\bconverge\w*\s+(weakly|in\s+(distribution|law))\b|\bweak(ly)?\s+(converge\w*|limits?)\b/i.test(textOf(x)));
  facts.speaksOfChance = facts.isRandom || !isIn('_given') || speaksOfChance();
  // Vinogradov's sign: f ≪_k g is |f| ≤ C_k g
  facts.hasCells = (isIn('⇒') || isIn('⟹')) && doc.some((x) => /\b(2-(morphism|cell|categor)|bicategor|lax functor)/i.test(textOf(x)));
  // var(x), the changes of sign in x, and no variance
  facts.countsChanges = doc.some((x) => /\bsign (changes?|variations?|flips?)\b|\bchanges? (its |of )?signs?\b/i.test(textOf(x))) && !doc.some((x) => /\bvariances?\b/i.test(textOf(x)));
  facts.hasDashes = formulas.some((x) => { let has = false; each([x.tree], (y) => { if (y.text === '−' && y.said === 'dash') has = true; }); return has; });
  facts.hasSubmodels = isIn('≺') && doc.some((x) => /\belementary\s+(sub(model|structure)|extension)/i.test(textOf(x)));
  facts.hasMoments = doc.some((x) => /\bmoments?\b|\bvariances?\b/i.test(textOf(x)));
  // the T of Σ^T is that of the T-matrix
  facts.hasTMatrix = formulas.some((x) => x.alt.includes('transpose')) && doc.some((x) => /\bT\s?[-‐‑–]\s?matri(x|ces)\b/.test(textOf(x)));
  facts.isVinogradov = (isIn('≪') || isIn('≫')) && (doc.some((x) => /\bimplied\s+constants?\b|\bVinogradov/i.test(textOf(x))) || formulas.some((x) => { let has = false; each([x.tree], (y) => { if (y.type === 'msub' && /^[≪≫]$/.test(y.base?.text || '')) has = true; }); return has; }));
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
  // where ∘ ∈ {+, −}: it stands for any of them
  facts.hasProductOfEntries = isIn('∘') && (formulas.some((x) => { const kids = x.tree.kids?.filter((k) => k.type !== 'mspace') || []; return isSign(kids[0], '∘') && isSign(kids[1], '∈') && kids.slice(2).some((k) => isSign(k, '+−×·⋅')); }) || formulas.some((x) => rowsOf(x.tree).some(({ kids }) => kids.some((k, i) => isOfEntries(kids, i))))
    || doc.some((x) => /∘[^∘.]{0,40}\b(Hadamard|Schur product|(element|entry|component|coordinate)-?\s?wise)\b|\bHadamard\b[^∘.]{0,40}∘/i.test(textOf(x)))
    // the words may stand far from it; a paper with ⊙ has that for it
    || (!isIn('⊙') && doc.some((x) => /\b(?:Hadamard|Schur)[- ](?:product|power|multiplication)|\b(?:element|entry|component|coordinate)[-‐ ]?wise\s+(?:product|multipl)|\bmultipl\w+\s+(?:element|entry|component|coordinate)[-‐ ]?wise/i.test(textOf(x)))));
  facts.isOnFields = doc.some((x) => /\b(?:fields?|Galois|algebraic|separable|elementary|transcendental) extensions?\b|\bextensions? (?:of|by) (?:\w+ ){0,2}fields?\b/i.test(textOf(x)));
  facts.isOnDivisors = isIn('∼') && doc.some((x) => /\blinearly equivalent\b/i.test(textOf(x)));
  const wordsBeside = new Map();
  eachElement(doc, (x, siblings) => {
    if (x.role !== 'Formula' || !x.mathml || !/[∼⊩]/.test(x.mathml)) return;
    const [before, after] = [-1, 1].map((n) => siblings[siblings.indexOf(x) + n]).map((y) => (y && y.role !== 'Formula' ? textOf(y) : ''));
    // up to the end of the sentence
    wordsBeside.set(x, `${before.slice(-90).split(/[.;]\s/).at(-1)} ${after.slice(0, 70).split(/[.;](?:\s|$)/)[0]}`);
  });
  const says = reasonsIn(doc.map(textOf), [...wordsBeside].filter(([x]) => x.mathml.includes('∼')).map(([, near]) => near), facts.hasOwnTilde, facts.isAboutChance);
  for (const x of formulas) {
    let isNumberedIn = false;
    each([x.tree], (y) => { if (isNumbered(y, facts) || isOneOfRow(y, facts) || isStep(y, facts) || isPlaced(y, facts) || isComponent(y, facts) || isSummed(y, facts) || (facts.hasTMatrix && highOf(y)?.mark === 'transpose') || (facts.hasSignBelow && isSignedLetter(lowOf(y))) || (facts.convolves && isSquareOfStar(y)) || isStepBack(y, facts) || (highOf(y)?.text === '∘' && isLetter(stem(y))) || (facts.isInSpacetime && PLACES.test(highOf(y)?.text || '')) || facts.counted.has(y.base?.text)) isNumberedIn = true; });
    if (facts.families.size && /<mn>/.test(x.mathml) && /<msubsup/.test(x.mathml)) isNumberedIn = true;
    if (facts.hasDashes && /[([⟦]<\/mo>(<mrow>)?<mo[^>]*>−/.test(x.mathml)) isNumberedIn = true;
    if (!isNumberedIn && !/[|∣≤⩽∼≡≢≃≅≪≫⇒⟹∧∨⋀⋁∘≺⊥]|>\/</.test(x.mathml) && !WEIGHED.test(x.mathml) && !(/ to the [ij]\b/.test(x.alt) && / superscript [ij]\b/.test(x.alt))) continue;
    const isWhole = { alt: x.alt === speech(x.tree), mathml: x.mathml === mathml(x.tree, x.display) };
    if (!isWhole.alt || !isWhole.mathml || ![tell(x.tree, facts), weigh(x.tree, says, wordsBeside.get(x))].some(Boolean)) continue;
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, x.display);
  }
  tellLoneBottom(formulas, doc, facts);
  tellNoKets(formulas, doc);
  tellAverages(doc);
  eachElement(doc, tellByWords);
  tellLoneSums(formulas);
  tellEarth(formulas, doc);
  eachElement(doc, tellHalfRelation);
  if (cells.size) tellDiagrams(doc, cells, facts, says);
}

module.exports = { readPaper, factsOf, tell };
