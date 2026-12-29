/**
 * "To the power", "squared" and "cubed" claim a meaning and need a reason in
 * the paper, as the words of ∼ do in evidence.js: what stands above a letter
 * may be the number of a sequence, the group it is restricted to or the name
 * of a measure. Without a reason it is told where it stands, "superscript",
 * which is never false. Runs where all other rules have spoken: what they
 * found to be an index stays one.
 */
const { claimsPower, countOf } = require('./speech.js');
const { WIDEST, bracketsIn, kept } = require('./brackets.js');

const SCRIPTED = /^m(sub|sup|subsup)$/;
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const isAccented = (x) => (x?.type === 'mover' && !!x.accent) || (x?.type === 'munder' && /^[_\u0332‾¯―−-]$/.test(x.script?.text || ''));
const stem = (x) => (SCRIPTED.test(x?.type) || isAccented(x) ? stem(x.base) : x?.type === 'mrow' && x.kids.length === 1 ? stem(x.kids[0]) : x);
const isLetter = (x) => x?.type === 'mi' && !x.operator && /^\p{L}$/u.test(x.text);
const isSign = (x, signs) => x?.type === 'mo' && !!x.text && signs.includes(x.text);
const signOf = (x) => (x?.type === 'mo' ? x : SCRIPTED.test(x?.type) && x.base?.type === 'mo' ? x.base : null)?.text;
const partsOf = (x) => [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k])].filter((y) => y && typeof y === 'object');
const holds = (x, is) => !!x && (is(x) || partsOf(x).some((y) => holds(y, is)));
/** The ∑ of a sum with what stands at, or over and under, it. */
const sumOf = (x) => (SCRIPTED.test(x?.type) || /^m(under|over|underover)$/.test(x?.type) ? sumOf(x.base) : isSign(x, '∑∏⋃⋂⨁⨂⋁⋀') ? x : null);
const startOf = (x) => (/^(msub|munder)$/.test(x?.type) ? x.script : /^(msubsup|munderover)$/.test(x?.type) ? x.low : null);
/** Signs side by side, also those in groups of their own, without gaps. */
const flat = (kids) => kids.flatMap((k) => (k.type === 'mspace' ? [] : k.type === 'mrow' ? flat(k.kids) : [k]));
const kidsOf = (x) => (!x ? [] : flat([x]));
const brackets = kept((kids) => bracketsIn(kids, (k) => k.text, signOf));
const plain = (x) => (x?.text || '').normalize('NFKC');

/** ℝ, ℤ and the like: their products with themselves are written as powers. */
const NUMBERS = /^[ℝℂℚℤℕ\u{1d53d}\u{1d542}\u{1d54b}]$/u;
const isSmall = (x) => isLetter(x) && /^[\p{Ll}\u{1d6a4}\u{1d6a5}]$/u.test(plain(x)) && !/^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d5d4}-\u{1d607}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}]$/u.test(x.text);
const isPlainCapital = (x) => isLetter(x) && /^\p{Lu}$/u.test(plain(x)) && (/^[A-Z\u{1d434}-\u{1d44d}Α-Ω\u{1d6e2}-\u{1d6fa}]$/u.test(x.text)) && !/^(bf|bi|sf|tt|cal|scr|frak|bb)$/.test(x.face || '');
/** Letters with a word on them for what they are as a base: spaces and degrees of these are no powers of a half. */
const SPACES = /^[BCFHKLW]$/;
const LOGS = /^(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|arcsin|arccos|arctan|log|ln|lg|exp|det|sinc|sech|csch|Re|Im|tr|Tr|sn|cn|dn|sgn|erf|deg|dim|rank|max|min)$/;
const UNITS = /^([kcmdμµnpMGTf]?(m|g|s|Hz|eV|V|W|J|N|K|A|T|Pa|C|F|H|Ω|M|L|l|b|bar|pc|yr|cd|mol|rad|sr|in|ft|h|min|deg|arcsec|arcmin|B|au|AU|ly|px))$/;
const isNumeral = (k) => k?.type === 'mn' || (k?.type === 'mfrac' && [k.top, k.bottom].every(isNumeral)) || (k?.type === 'mrow' && k.kids.length > 0 && k.kids.every((y) => y.type === 'mspace' || y.type === 'mn' || isSign(y, '+−-./') || isNumeral(y)) && k.kids.some((y) => y.type !== 'mo'));

/** "C ℓ" for C_ℓ with something above it. */
const familyOf = (x) => `${stem(x).text} ${kidsOf(lowOf(x)).map((k) => `${k.text ?? ''}${stem(k)?.text ?? ''}`).join(' ')}`;

/** What the formulas of a paper tell of its letters. */
function knownFrom(trees, { capitals = new Set(), named = new Set(), isOnGenera = false, listed = new Set() } = {}) {
  const known = { numbers: new Set(capitals), sets: new Set(), vectors: new Set(), squares: new Set(), families: new Set(), labels: new Set(), proven: new Set(), levels: new Set(), indices: new Set(), hasLevels: false, rows: listed, isOnGenera, shares: new Set(), derived: new Set(), acts: new Set(), named, hasBrackets: false };
  const { numbers, sets, vectors, squares, families, labels, shares, derived, acts } = known;
  const isNumber = (k) => k?.type === 'mn' || isSign(k, '∞');
  const raised = new Map();
  const zeroth = new Map();
  const ofOne = new Set();
  const add = (set, k) => { const letter = stem(k); if (isLetter(letter) && !highOf(k)) set.add(letter.text); };
  const visit = (x) => {
    const high = highOf(x);
    if (high && isLetter(stem(x))) {
      const name = stem(x).text;
      // C_ℓ^α: then C_ℓ^{1/2} is one of them
      if (lowOf(x) && high.upper && !high.mark && kidsOf(high).some(isLetter)) families.add(familyOf(x));
      if (!raised.has(name)) raised.set(name, new Set());
      raised.get(name).add(kidsOf(high).map((k) => k.text).join(''));
      if (high.text === '0' && !isSmall(stem(x))) zeroth.set(name, (zeroth.get(name) || 0) + 1);
      if (isLetter(high) && high.upper) labels.add(`${name} ${high.text}`);
      if (isNumeral(high) && !high.upper && high.text !== '1' && high.text !== '0') squares.add(name);
    }
    const index = kidsOf(lowOf(x));
    if (index.length === 1 && /^[01]$/.test(highOf(index[0])?.text || '') && isLetter(index[0].base)) known.indices.add(index[0].base.text);
    // ⟨ξ⟩^{−N}
    if (high && signOf(x) === '⟩' && (isNumeral(high) || isSign(kidsOf(high)[0], '−-'))) known.hasBrackets = true;
    // the exponent of a number, of e and of ℝ
    if (high && !high.mark && (stem(x)?.type === 'mn' || plain(stem(x)) === 'e' || NUMBERS.test(stem(x)?.text || ''))) kidsOf(high).forEach((k, i, all) => { if (isSmall(stem(k)) && !isSign(all[i + 1], '([')) add(numbers, k); });
    // the sum over n from 0, and up to N
    const [low, to] = [startOf(x), high || (x.type === 'munderover' ? x.high : null)];
    if (low && sumOf(x)) { const all = kidsOf(low); if (isSign(all[1], '=') && all[2]?.type === 'mn') { add(numbers, all[0]); if (to) kidsOf(to).forEach((k) => add(numbers, k)); } }
    if (x.type === 'mfrac' && !x.isBinomial && isSmall(stem(x.bottom))) add(numbers, x.bottom);
    if (x.type === 'mfrac' && !x.isBinomial && (x.top?.type === 'mn' || x.bottom?.type === 'mn')) for (const y of [x.top, x.bottom]) if (isSmall(stem(y))) add(numbers, y);
    if (x.type === 'mfrac' && x.isBinomial) for (const y of [x.top, x.bottom]) add(numbers, y);
    if (x.type === 'msqrt') { const all = kidsOf(x.base || { type: 'mrow', kids: x.kids || [] }); if (all.length === 1) add(numbers, all[0]); }
    if (x.kids) read(flat(x.kids));
    for (const y of partsOf(x)) visit(y);
  };
  const read = (kids) => kids.forEach((k, i) => {
    const [last, next] = [kids[i - 1], kids[i + 1]];
    if (isSign(k, '∈∉')) {
      const letters = [];
      for (let n = i - 1; n >= 0 && isLetter(stem(kids[n])); n -= 2) { letters.push(kids[n]); if (!isSign(kids[n - 1], ',')) break; }
      const isOfNumbers = (NUMBERS.test(stem(next)?.text || '') && (!highOf(next) || /^[+∗*×≥>−]/.test(plain(kidsOf(highOf(next))[0])))) || (isSign(next, '([{') && (isNumeral(kids[i + 2]) || (isSign(kids[i + 2], '−-') && kids[i + 3]?.type !== 'mo')));
      const isMany = NUMBERS.test(stem(next)?.text || '') && !!highOf(next) && !isOfNumbers;
      for (const y of letters) { if (isOfNumbers) add(numbers, y); else if (isMany) add(vectors, y); }
      if (!isOfNumbers && isLetter(stem(next)) && !isSmall(stem(next)) && !isSign(kids[i + 2], '(')) add(sets, next);
    }
    if (isSign(k, '∪∩∖⊂⊆⊊⊃⊇⊋⋊⋉◁⊲⊴')) for (const y of [last, next]) if (!isSmall(stem(y))) add(sets, y);
    if (isSign(k, '<>≤≥⩽⩾') && last && next) {
      if (isNumber(next) && (isSmall(stem(last)) || !/^0$/.test(next.text || ''))) add(numbers, last);
      if (isNumber(last)) add(numbers, next);
      // 0 < s < t
      if (isSmall(stem(next)) && isSign(kids[i - 2], '<>≤≥⩽⩾') && numbers.has(stem(last)?.text)) add(numbers, next);
    }
    if (isSign(k, '=') && next?.type === 'mn' && !/^0$/.test(next.text) && (i === 1 || isSign(kids[i - 2], ',;(')) && !isSign(kids[i + 2], '×')) { add(numbers, last); if (highOf(last) && isPlainCapital(stem(last))) numbers.add(stem(last).text); }
    if (isSign(k, '+−-±') && ((isNumber(next) && !isSign(kids[i + 2], '⋅·×(')) || (last?.type === 'mn' && !isSign(kids[i - 2], '⋅·×')))) for (const n of [i - 1, i + 1]) if (kids[n]?.type !== 'mn' && !isSign(kids[n + 1], '(')) add(numbers, kids[n]);
    // 1 − p, 0 < p < 1 and p ∈ (0, 1)
    if (last?.text === '1' && isSign(k, '−-') && isSmall(next) && !isSign(kids[i - 2], '+−-') && !isSign(kids[i + 2], '(')) shares.add(next.text);
    if (isSmall(k) && isSign(last, '<≤⩽') && isSign(next, '<≤⩽') && kids[i - 2]?.text === '0' && kids[i + 2]?.text === '1') shares.add(k.text);
    if (isSmall(k) && isSign(next, '∈') && kids.slice(i + 2, i + 7).map((y) => y.text).join('').match(/^[([]0,1[)\]]$/)) shares.add(k.text);
    if (isSign(k, '!') && isLetter(stem(last))) add(numbers, last);
    if (isSign(k, '⌊⌈') && isSign(kids[i + 2], '⌋⌉')) add(numbers, next);
    if (k.type === 'mi' && /^(log|ln)$/.test(k.text)) add(numbers, next);
    if (isSign(k, '⋯…') && isSign(last, ',') && isSign(next, ',') && kids.slice(Math.max(0, i - 5), i).some((y) => y.type === 'mn')) add(numbers, kids[i + 2]);
    if (isSign(k, '/') && isSmall(stem(next)) && last && !isSign(last, ')')) add(numbers, next);
    if (isSign(k, '/') && next?.type === 'mn' && isSmall(stem(last))) add(numbers, last);
    // n x^{n−1}
    const high = highOf(next);
    if (isLetter(k) && high && isLetter(next.base) && isSign(kidsOf(high)[1], '−-') && kidsOf(high)[0].text === k.text && kidsOf(high)[2]?.text === '1') derived.add(next.base.text);
    // A^0 = 1, A^0 = I
    if (isSign(k, '=≔') && highOf(last)?.text === '0' && isLetter(last.base) && /^(1|I|E|Id|id)$/.test(plain(stem(next)))) ofOne.add(last.base.text);
    // x^y = x^{−1}
    if (isSign(k, '=') && isLetter(highOf(last)) && isLetter(last.base) && next && highOf(next) && next.base?.text === last.base.text && /^[−-]/.test(plain(kidsOf(highOf(next))[0]))) acts.add(highOf(last).text);
    // δ^{−1} V δ: what stands above V too is what it is turned by
    if (highOf(k) && isLetter(stem(k)) && kidsOf(highOf(k)).map((y) => y.text).join('') === '−1') for (let n = i + 2; n < Math.min(kids.length, i + 5); n++) if (isLetter(stem(kids[n])) && stem(kids[n]).text === stem(k).text && !highOf(kids[n]) && !kids.slice(i + 1, n).some((y) => y.type === 'mo' && !isSign(y, '()'))) acts.add(stem(k).text);
  });
  trees.forEach(visit);
  // T^{−1}, T^0 and T^1 are levels, none the inverse of another
  for (const [name, all] of raised) {
    if (isSmall({ type: 'mi', text: name }) || !['−1', '0'].every((n) => all.has(n))) continue;
    // without a T^1 where T is no number, no space and T^0 is not said to be 1
    if (all.has('1') || (zeroth.get(name) > 1 && !numbers.has(name) && !ofOne.has(name) && !SPACES.test(name.normalize('NFKC')))) known.levels.add(name);
  }
  // T^{−1} and S^{−1} of a paper that has T^0 and S^0 again and again
  known.hasLevels = [...zeroth].filter(([name, n]) => n > 2 && raised.get(name).has('−1')).length > 1;
  // and with what is known the rest: 2n, n/2
  const more = (x) => { flat(x.kids || []).forEach((k, i, kids) => { if (k.type === 'mn' && isSmall(kids[i + 1]) && !isSign(kids[i + 2], '(')) add(numbers, kids[i + 1]); }); for (const y of partsOf(x)) { more(y); } };
  trees.forEach((tree) => { const visitHigh = (x) => { if (highOf(x)) more({ kids: [highOf(x)] }); for (const y of partsOf(x)) visitHigh(y); }; visitHigh(tree); });
  return known;
}

/** Whether a letter with a number or a letter above stands where a space does: w ∈ H^{1/2}, u: S³ → X, H^{2+α}(ℝ³), or below a norm, ‖f‖_{ℓ²}. */
function standsForSpace(x, { kids, i, isOfNorm }) {
  const [last, next] = [kids[i - 1], kids[i + 1]];
  if (isOfNorm && stem(x.base)?.text === 'ℓ') return true;
  if (!isPlainCapital(stem(x.base))) return false;
  if (isOfNorm) return true;
  // s → Q² is a limit, S³ → X a map
  if ([last, next].some((k) => isSign(k, '∈∉⊂⊆⊃⊇→⟶↦:∶⊗⊕∩∪∖≅≃⋊')) && !(isSign(last, '→⟶') && isSmall(kids[i - 2]) && i === 2)) return true;
  return SPACES.test(plain(stem(x.base))) && isSign(next, '(') && kids.slice(i + 2, Math.min(i + WIDEST, brackets(kids).to[i + 1])).some((k) => isLetter(stem(k)) && (NUMBERS.test(stem(k).text) || isPlainCapital(stem(k)) || plain(stem(k)) === 'Ω'));
}

/** Whether a row adds or compares something, and holds a number, a fraction, a root, the square of a small letter or of a size. Asked for each capital in it. */
const isReckoning = kept((kids) => kids.some((k) => isSign(k, '+−-=≤≥<>⩽⩾≈')) && kids.some((k) => (k.type === 'mn' && k.text !== '0') || k.type === 'mfrac' || k.type === 'msqrt' || (isSmall(stem(k)) && highOf(k)?.type === 'mn' && !highOf(k).upper) || (/^[|∣‖∥]$/.test(signOf(k) || '') && highOf(k)?.type === 'mn')));

/** Whether the place `i` is in square brackets that hold numbers with something above side by side and nothing else, [1^1 2^{−1}]: the symbol of a genus. */
function isInSymbol(kids, i, isOnGenera) {
  const isPart = (k) => (k?.type === 'mn' && !!k.text) || (/^msu(p|bsup)$/.test(k?.type) && (k.base?.type === 'mn' || (isOnGenera && isSmall(k.base) && isNumeral(highOf(k)))));
  let [from, to] = [i, i];
  while (isPart(kids[from - 1]) && i - from < WIDEST) from--;
  while (isPart(kids[to + 1]) && to - i < WIDEST) to++;
  return to > from && isSign(kids[from - 1], '[') && signOf(kids[to + 1]) === ']' && kids.slice(from, to + 1).some((k) => /^(1|[+−].*)$/.test(kidsOf(highOf(k)).map((y) => y.text).join('')));
}
/** Whether the place `i` stands without a break beside a sure part of a genus: 1_3^{−1}, q_1^1 or [1^1 2^{−1}]_2. In x_1^2 + x_2^2 nothing is one. */
function isInGenus(kids, i) {
  if (!kids) return false;
  const isPart = (k) => /^msu/.test(k?.type || '') || isSign(k, '[]');
  const isMark = (k, n) => (lowOf(k) && highOf(k) && (k.base.type === 'mn' || (isSmall(k.base) && isNumeral(lowOf(k)) && highOf(k).text === '1'))) || (signOf(k) === ']' && !!lowOf(k) && highOf(kids[n - 1])?.type && stem(kids[n - 1])?.type === 'mn');
  for (const step of [-1, 1]) for (let n = i + step; isPart(kids[n]) && Math.abs(n - i) < WIDEST; n += step) if (isMark(kids[n], n)) return true;
  return false;
}
/** Whether what stands from one place of a row to another is added to dots and more. */
const isSummand = (kids, from, to) => { const ends = [kids[from - 1], kids[to + 1]]; return ends.some((k) => isSign(k, '+')) && ends.every((k) => !k || isSign(k, '+−=()')) && [from - 2, to + 2].some((k) => isSign(kids[k], '⋯…') || kids[k]?.type === 'mn' || kids[k]?.type === 'msub'); };
/** Whether the place `i` is in O(…), o(…) or Ω(…). */
const isOfOrder = (kids, i) => /^[OoΩΘω𝒪]$/u.test(plain(nameAround(kids, i)));
/** Whether a number stands beside the place `i` of a row: 2C^{1/α}. */
const isBesideNumber = (kids, i) => [kids[i - 1], kids[i + 1]].some((k) => k?.type === 'mn' || (k?.type === 'mfrac' && isNumeral(k)));
/** Whether the square of a small letter does: n²D². */
const isBesidePower = (kids, i) => [kids[i - 1], kids[i + 1]].some((k) => isSmall(stem(k)) && !lowOf(k) && highOf(k)?.type === 'mn' && !highOf(k).upper);
/** Whether a number is added there: X^d + 1. */
const isAddedToNumber = (kids, i) => [[-1, -2], [1, 2]].some(([sign, other]) => isSign(kids[i + sign], '+−-') && kids[i + other]?.type === 'mn');

/** Whether the square of a capital is reckoned with: it stands in a fraction or under a root, or is added to numbers; not H²(X), X² → Y or S² × S². */
function isCountedWith(x, { kids, i, isInFraction, known }) {
  const [last, next] = [kids[i - 1], kids[i + 1]];
  if (isSign(next, '([') && SPACES.test(plain(stem(x.base)))) return false;
  if ([last, next].some((k) => isSign(k, '×∘'))) return false;
  // 4πR², H · L² and N / L²
  if (last?.type === 'mn' || (last?.type === 'mfrac' && isNumeral(last)) || isSign(last, '·⋅/') || isSign(next, '·⋅') || (isSign(next, '/') && kids[i + 2]?.type === 'mn')) return true;
  // ρR³ and x²R³
  if ([last, next].some((k) => isSmall(stem(k)) && !lowOf(k) && (highOf(k) ? highOf(k).type === 'mn' && !highOf(k).upper : k === last && known?.numbers.has(k.text)))) return true;
  if (isInFraction) return true;
  return isReckoning(kids);
}

/** The letter before the brackets around the place `i` of a row: the 𝔼 of 𝔼[X²]. */
function nameAround(kids, i) {
  const { from, to } = brackets(kids);
  for (let k = i - 1; k > 0 && i - k < WIDEST; k--) if (to[k] > i) return stem(kids[k - 1]); else if (from[k] > 0) k = from[k];
  return null;
}
const isMean = (k) => k?.type === 'mi' && /^(𝔼|E|Var|Cov)$/u.test(k.text.length > 2 ? k.text : plain(k) === 'E' ? 'E' : k.text);

/** Why what stands above x is a power, '', or null where another power of the same letter tells nothing. `kids`, `i`: the row x stands in. */
function reasonFor(x, place, known) {
  const { kids, i, sums, isInFraction } = place;
  const high = highOf(x);
  const above = kidsOf(high).filter((k) => !/^[\u2061-\u2064]$/.test(k.text || ''));
  if (!above.length) return '';
  const [base, first] = [stem(x.base), above[0]];
  const text = above.map((k) => plain(k)).join('');
  const isCounted = (k) => k.type === 'mn' || (isLetter(stem(k)) && known.numbers.has(stem(k).text) && !known.acts.has(stem(k).text));
  const isLoneLetter = above.length === 1 && isLetter(stem(first));
  // x^{2^k}
  if (above.length === 1 && stem(first)?.type === 'mn' && highOf(first) && base) return 'number above';
  // |V| is a number too, whatever V is
  let bars = 0;
  const before = above.map((k) => (isSign(k, '|∣') ? bars++ : bars));
  const isInBars = (n) => bars % 2 === 0 && before[n] % 2 === 1;
  const isReckoned = above.every((k, n) => isInBars(n) || isSign(k, '|∣') || isCounted(k) || k.type === 'mfrac' || isSign(k, '+−-±·⋅×/()[]!∗*') || (k.type === 'mi' && LOGS.test(k.text)) || k.type === 'msqrt') && (above.length > 1 || !bars);
  // q_3^{−1} beside 1_2^4, 4^1 8^1 and 2^{+3} in the symbol of a genus; the forms of such a paper have squares, x_1²
  if (known.isOnGenera && ((isSmall(base) && isNumeral(lowOf(x)) && isInGenus(kids, i)) || (base?.type === 'mn' && (isSign(first, '+') || [kids[i - 1], kids[i + 1]].some((k) => k?.type === 'msup' && k.base.type === 'mn' && k.base.text !== base.text))))) return '';
  // nobody raises a number to 1, but for a power of ten among others and the 2^1 of a^{2^1}
  if (text === '1' && base?.type === 'mn' && base.text !== '10' && !place.isAbove) return '';
  // nor a letter, but for q^1 t^1 among other powers; and in A_{ν^1}, A_{ν^2} a power is the name of an order
  if (isLetter(base) && ((text === '1' && !known.shares.has(base.text)) || (place.isIndex && isNumeral(high) && known.indices.has(base.text)))) return null;
  if (isLetter(base) && known.levels.has(base.text)) return '';
  if (known.hasLevels && text === '−1' && (isLetter(base) ? !isSmall(base) : holds({ kids: kids.slice(Math.max(0, (brackets(kids).from[i] ?? i) + 1), i) }, (y) => isLetter(stem(y)) && !isSmall(stem(y)) && /^−1$/.test(kidsOf(highOf(y)).map((k) => k.text).join(''))))) return '';
  // 1_3^{−1} t_5^{−1}: beside a number with an index t is one more part of the symbol
  if (isInSymbol(kids, i, known.isOnGenera) || (isSmall(base) && lowOf(x) && isNumeral(high) && [kids[i - 1], kids[i + 1]].some((k) => /^msub(sup)?$/.test(k?.type) && k.base.type === 'mn'))) return '';
  // L² behind "scales as" and ∝
  if (isLetter(base) && base.text !== 'ℓ' && kids.slice(Math.max(0, i - 6), i).some((k) => isSign(k, '∝') || k.said === 'scales as') && !(isLoneLetter && /^[ij]$/.test(plain(first)))) return 'scale';
  // divisors of degree 0, levels and initial values
  if (text === '0' && base?.type !== 'mn' && plain(base) !== 'e') return isLetter(base) && !NUMBERS.test(base.text) && (isPlainCapital(base) ? known.proven : known.squares).has(base.text) && !standsForSpace(x, place) ? 'zeroth' : '';
  // the 1_{−3}^{−1} of a genus, ⊢^0 and NC^{2+}
  if (base?.type === 'mn' && lowOf(x)) return '';
  if (base?.type === 'mo' && !/^[!)\]}|∣‖∥⌋⌉⟩]$/.test(base.text)) return '';
  // a name of several letters, typed as one; {Δχ}² and {dΩ}² are squares
  if (base?.type === 'mrow' && kidsOf(base).every(isLetter) && !(kidsOf(base).length === 2 && /^[Δ∆δd∂]$/.test(plain(kidsOf(base)[0])))) return '';
  if (above.length > 1 && isSign(above.at(-1), '+−-') && base?.type !== 'mn') return '';
  if (base?.type === 'mn') return 'number';
  if (plain(base) === 'e' && !lowOf(x)) return 'e';
  if (base?.type === 'mo' && base.text === '!') return 'factorial';
  // C^{[t−1]}, the step before, and φ^{𝟏}, a direction
  if (isSign(first, '[') && brackets(above).to[0] === above.length - 1) return '';
  if (above.some((k) => k.type === 'mn' && /[\u{1d7ce}-\u{1d7d7}]/u.test(k.text)) && isLetter(base) && /^[A-Za-zα-ωΑ-Ω]$/.test(plain(base)) && base.text === plain(base)) return '';
  // the inverse, of a number, a map or a set
  if (/^[−-]1$/.test(text)) return 'inverse';
  if (/^m(frac|sqrt)$/.test(base?.type) || base?.type === 'mroot') return 'fraction';
  const isWord = above.some((k) => k.type === 'mtext' || (k.type === 'mi' && k.text.length > 1 && !k.operator && !LOGS.test(k.text) && !isLetter(k)));
  // q^{maj(T)}
  if (first?.type === 'mi' && first.text.length > 1 && isSign(above[1], '(') && isSmall(base) && !lowOf(x) && (/^[qt]$/.test(plain(base)) || known.numbers.has(base.text) || known.squares.has(base.text))) return 'counted';
  // n^{O(1)}
  if (/^[OoΩΘω𝒪]$/u.test(plain(stem(first))) && isSign(above[1], '(') && brackets(above).to[1] === above.length - 1 && isLetter(base) && !SPACES.test(plain(base)) && !lowOf(x)) return 'order';
  // λ^{ml(π)}
  if (above.some((k, n) => k.type === 'mi' && k.text.length > 1 && k.upright && !LOGS.test(k.text) && isSign(above[n + 1], '(')) && isSmall(base) && !lowOf(x) && !known.named.has(base.text)) return 'function above';
  // f^∂ and [X]^◇: a sign is no number
  if (isWord || (first.type === 'mo' && (above.length === 1 || !isSign(first, '+−-±([|∣{⌊⌈')))) return '';
  if (/^[|∣‖∥⌋⌉⟩]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '')) return isSign(first, '(<>≤≥') || (first?.type === 'mi' && isPlainCapital(first) && !isCounted(first)) || (signOf(x) === '⟩' && !isNumeral(high) && !(known.hasBrackets && isReckoned)) ? '' : 'size';
  if (base?.type === 'mi' && base.text.length > 1 && LOGS.test(base.text)) return 'function';
  if ((base?.type === 'mi' || base?.type === 'mtext') && isNumeral(high) && ((base.upright && UNITS.test(base.text.trim()) && (kids?.[i - 1]?.type === 'mn' || kids?.[i - 1]?.upright || i === 0)) || (/^\p{L}{2,}$/u.test(base.text.trim())))) return 'unit';
  if (/^[∂∇∆Δd]$/.test(plain(base)) && isNumeral(high)) return 'derivative';
  // a_2X² + … + a_mX^m
  if (isLetter(base) && above.length === 1 && /^m(n|i)$/.test(first.type) && kids[i - 1]?.type === 'msub' && kids[i - 1].script.text === first.text && !/^[01ij]$/.test(plain(first)) && isSummand(kids, i - 1, i)) return 'coefficient';
  if (standsForSpace(x, place) || (isPlainCapital(base) && lowOf(x) && known.families.has(familyOf(x)))) return '';
  // A^{π(k)}
  if (isPlainCapital(base) && isLetter(stem(first)) && isSign(above[1], '(') && brackets(above).to[1] === above.length - 1) return '';
  const opens = above.findIndex((k) => isSign(k, '(['));
  const closes = above.findLastIndex((k) => isSign(k, ')]'));
  const isOutside = (n) => opens < 0 || n < opens || (closes >= 0 && n > closes);
  // q^{n²} and x^{p^k}
  const isTowerOf = (k, high) => (high.type === 'mn' ? !high.upper : /^[pqnkmdN]$/.test(plain(stem(k))) && (kidsOf(high).every((y) => isSmall(y) || y.type === 'mn' || isSign(y, '+−-')) || kidsOf(high).some((y) => isSign(y, '('))));
  const isTower = isLoneLetter && !lowOf(first) && isSmall(stem(first)) && !!highOf(first) && isTowerOf(first, highOf(first));
  const isBySum = isLoneLetter && sums?.has(stem(first).text);
  if (isLetter(base)) {
    if (/^\p{Ll}$/u.test(plain(base)) && above.length > 2 && above.every((_, n) => isInBars(n) || isSign(above[n], '|∣'))) return 'size above';
    if (plain(base) === 'i' && above.length > 1) return 'imaginary unit';
    if (NUMBERS.test(base.text)) return !/^[−-]/.test(text) && above.every((k, n) => isInBars(n) || !(isLetter(stem(k)) && known.sets.has(stem(k).text) && !known.numbers.has(stem(k).text))) && !(isLetter(first) && first.text === 'c') ? 'numbers' : '';
    if (isSmall(base)) {
      if (isNumeral(high)) return known.rows.has(base.text) && !known.shares.has(base.text) && !lowOf(x) && high.type === 'mn' && !isCountedWith(x, { kids, i, isInFraction, known }) && !isOfOrder(kids, i) ? '' : 'square';
      if (known.named.has(base.text)) return '';
      if (known.derived.has(base.text)) return 'derived';
      const isPlainNumber = (known.numbers.has(base.text) || known.squares.has(base.text)) && !known.vectors.has(base.text);
      if (isReckoned && isPlainNumber && !(isLoneLetter && /^[ij]$/.test(plain(first)))) return 'counted';
      // x^{−τ}, x^{a/b}, ζ^{d·v} and q^{n²}: nothing is numbered so
      if (above.length > 1 && (isSign(first, '−-') || above.some((k, n) => isSign(k, '/·⋅') && isOutside(n)))) return 'reckoned';
      if (isTower) return 'reckoned';
      // n^{r+o(1)}: whatever r is, it is reckoned with
      if (isPlainNumber && above.some((k, n) => k.type === 'mfrac' || isSign(k, '/·⋅') || (isSign(k, '+−-') && k !== above.at(-1))) && !above.some((k) => isLetter(stem(k)) && !isSmall(stem(k)) && known.sets.has(stem(k).text)) && !/^\p{L}[+−-]\d$/u.test(text)) return 'reckoned';
      if (isReckoned && above.length > 1 && !above.some((k) => isSign(k, '[(') || k.type === 'mi' && k.text.length > 1) && !/^\p{L}[+−-]\d$/u.test(text)) return 'reckoned';
      // ∑ a_k x^k and ∑ from 0 on; ∑ xⁱ yᵢ goes over places
      return isBySum && (isPlainNumber || sums.get(stem(first).text) || holds(lowOf(kids[i - 1]), (y) => y.text === stem(first).text && !/^[ij]$/.test(plain(y)))) ? 'series' : '';
    }
    // 𝐱²
    if (/^\p{Ll}$/u.test(plain(base)) && high.type === 'mn') return 'square';
    if (isPlainCapital(base)) {
      const isNumber = known.numbers.has(base.text) && !known.sets.has(base.text);
      if (isNumber && isReckoned) return 'counted';
      // N^{−α}, N^{−n/2}, X^{17/30} and M^{1/k}; of the letters of spaces only with a number beside them
      const isLabelled = known.labels.has(`${base.text} ${first.text}`) && !isNumber;
      const isOdd = above.length > 1 && isSign(first, '−-') || above.some((k, n) => k.type === 'mfrac' || (isSign(k, '/') && isOutside(n))) || (first.type === 'mn' && isSign(above[1], '+−-') && above.length > 2);
      const isQuotient = above.some((k, n) => k.type === 'mfrac' || (isSign(k, '/') && isOutside(n)));
      // the root B^{1/2} of a matrix
      const isRoot = /^[BFK]$/.test(plain(base)) && !lowOf(x) && /^[−-]?1\/2$/.test(text);
      if (isOdd && !isLabelled && (isQuotient || !known.sets.has(base.text)) && (!SPACES.test(plain(base)) || isBesideNumber(kids, i) || isRoot)) return 'odd';
      if (isNumeral(high) && isMean(nameAround(kids, i))) return 'moment';
      // D²f
      if (plain(base) === 'D' && high.type === 'mn' && isSmall(stem(kids[i + 1]))) return 'derivative';
      // M_{2k}^{1/k}
      if (!SPACES.test(plain(base)) && (/^1\/\p{L}$/u.test(text) || (high.type === 'mfrac' && high.top.text === '1') || (above.some((k) => k.type === 'mfrac' || isSign(k, '/')) && above.some((k) => k.type === 'mn'))) && !known.sets.has(base.text)) return 'root';
      // X^d + c
      if (isLoneLetter && isCounted(first) && !/^[ij]$/.test(plain(first)) && !isLabelled && !known.sets.has(base.text) && !SPACES.test(plain(base)) && isAddedToNumber(kids, i)) return 'in a sum';
      // D_y^{2n} beside D_y²
      if (known.proven.has(base.text) && !SPACES.test(plain(base)) && (isNumeral(high) || (above.length > 1 && isReckoned && !isLabelled))) return 'power elsewhere';
      // n²D², whatever D is besides
      if (high.type === 'mn' && (isBesideNumber(kids, i) || isBesidePower(kids, i) || isAddedToNumber(kids, i)) && !isSign(kids[i + 1], '([')) return 'beside numbers';
      if (!isNumeral(high) || known.sets.has(base.text)) return '';
      // the distance W₂ of two laws
      if (plain(base) === 'W' && lowOf(x)?.type === 'mn' && high.text === '2') return 'distance';
      if (high.type !== 'mn') return SPACES.test(plain(base)) ? '' : 'root';
      return isCountedWith(x, { kids, i, isInFraction, known }) ? 'in a sum' : '';
    }
    // 2𝓑², in whatever letters; those of spaces, 𝒞², where the paper counts with them, 2𝒞
    return high.type === 'mn' && (!/^[CHLW]$/.test(plain(base)) || known.numbers.has(base.text)) && (isBesideNumber(kids, i) || isBesidePower(kids, i)) && !isSign(kids[i + 1], '([') ? 'beside numbers' : '';
  }
  // what brackets hold
  const close = signOf(x) || kidsOf(x.base).at(-1)?.text;
  if (!/^[)\]}]$/.test(close || '')) return isNumeral(high) && base && !/[ℝℂℚℤℕ\u{1d538}-\u{1d550}\u2190-\u21ff]|^(\p{L}(?<![A-Za-z]))$/u.test(base.text || '') ? 'other' : '';
  let held = kidsOf(x.base).slice(1, -1);
  let name = kids?.[i - 1];
  if (signOf(x)) { const from = brackets(kids).from[i]; if (from < 0) return isNumeral(high) ? 'torn' : ''; held = kids.slice(from + 1, Math.min(i, from + WIDEST)); name = kids[from - 1]; }
  // {0, 1}^n and [0, 1]^d
  if (/^[\]}]$/.test(close) && held.some((k) => isSign(k, ',…⋯')) && !holds(high, (y) => isLetter(y) && known.sets.has(y.text))) return 'product';
  if (isTower && held.some((k) => isSign(k, '+−-'))) return 'reckoned bracket';
  if (known.sets.has(stem(first)?.text) && !isCounted(first)) return '';
  const isOfNumber = (k) => k.type === 'mn' || k.type === 'mfrac' || k.type === 'msqrt' || isSmall(stem(k)) || (isLetter(stem(k)) && known.numbers.has(stem(k).text)) || (k.type === 'mi' && LOGS.test(k.text)) || isSign(k, '|∣‖∥∑∫⟨⟩');
  const isSum = held.some((k) => k.type === 'mn' || k.type === 'mfrac' || isSign(k, '+−-±'));
  const isFunction = isSmall(stem(name)) || (name?.type === 'mi' && /^\p{L}{2,}$/u.test(name.text) && name.upright && !!signOf(x) && !held.every((k) => isPlainCapital(stem(k)) || isSign(k, ',')));
  if (held.length > 0 && held.every((k) => isNumeral(k) || isSign(k, '+−-./') || (SCRIPTED.test(k.type) && stem(k)?.type === 'mn' && !lowOf(k)))) return 'number';
  // (…)^{1/2}: half of a set there is not
  if (above.some((k, n) => k.type === 'mfrac' || (isSign(k, '/') && isOutside(n)))) return 'root';
  // 𝔼[X]^N, F(x)^N and N(u)^{−iτ}
  // (k + p)^μ has places
  if (isLoneLetter && /^[μνρσ]$/.test(plain(first)) && !isCounted(first) && !held.some((k) => /^m(n|frac)$/.test(k.type) || isSign(k, '/'))) return '';
  const isAnyNumber = (k) => isCounted(k) || isSign(k, '+−-') || ((isSmall(stem(k)) || isPlainCapital(stem(k))) && !known.acts.has(stem(k).text) && !known.sets.has(stem(k).text));
  if (signOf(x) && (isMean(stem(name)) || /^([PFℙ]|Pr)$/u.test(name?.text || '')) && above.every(isAnyNumber)) return 'reckoned bracket';
  if (signOf(x) && isLetter(name) && !SPACES.test(plain(name)) && above.length > 1 && isSign(first, '−-')) return 'reckoned bracket';
  // (AB)^n of matrices
  if (isLoneLetter && isCounted(first) && /^[nkmN]$/.test(plain(first)) && !(isLetter(stem(name)) && signOf(x)) && held.length > 1) return 'reckoned bracket';
  // (AB)², (X × Y)² and H(X)²
  if (!isSum && !isFunction && !held.some((k) => isOfNumber(k) || isSign(k, '∂∇'))) return isNumeral(high) && !(isLetter(stem(name)) && signOf(x)) && isCountedWith(x, { kids: kids || [x], i, isInFraction }) ? 'in a sum' : '';
  if (held.some((k) => isSign(k, '⊗⊕∩∪∖∘⋊')) || (held.length === 1 && /^[·⋅∙−-]$/.test(held[0].text || ''))) return '';
  if (isNumeral(high)) return 'bracket';
  // (1 + z)^m, whatever m is
  if ((isSum || held.some((k) => isSign(k, '/')) || isFunction) && above.every(isAnyNumber)) return 'reckoned bracket';
  if (!isReckoned) return '';
  return !isLoneLetter || isSum || isFunction || held.every((k) => !isLetter(stem(k)) || known.numbers.has(stem(k).text)) ? 'reckoned bracket' : '';
}

/** Tells the powers of a formula nothing speaks for by their place; whether any changed. With `find` that one only gets each with its reason. */
function weighPowers(tree, known, find) {
  let isTold = false;
  const visit = (x, sums, { isInFraction = false, isOfNorm = false, isAbove = false, isIndex = false } = {}) => {
    const kids = x.kids ? flat(x.kids) : null;
    let own = sums;
    for (const k of kids || []) if (sumOf(k)) { const of = kidsOf(startOf(k)); if (isLetter(of[0]) && (of.length === 1 || !isSign(of[1], ','))) own = new Map([...own, [of[0].text, of[2]?.text === '0' && isSign(of[1], '=≥')]]); }
    (kids || (SCRIPTED.test(x.type) ? [x] : [])).forEach((k, i) => weighOne(k, { kids: kids || [x], i, sums: own, isInFraction, isOfNorm, isAbove, isIndex: isIndex && kids?.length === 1 }));
    for (const y of partsOf(x)) {
      const within = kids ? {} : { isInFraction: isFraction(x), isAbove: y === highOf(x), isIndex: y === lowOf(x), isOfNorm: y === lowOf(x) && /^[|∣‖∥]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '') };
      if (!kids && !y.kids && SCRIPTED.test(y.type)) weighOne(y, { kids: [y], i: 0, sums: own, ...within });
      visit(y, own, within);
    }
  };
  const isFraction = (x) => x.type === 'msqrt' || (x.type === 'mfrac' && !x.isBinomial);
  const seen = new Set();
  const all = [];
  const weighOne = (x, place) => {
    if (seen.has(x) || !SCRIPTED.test(x.type)) return;
    seen.add(x);
    const high = highOf(x);
    if (!high || high.mark || x.isRange || countOf(x) || (high.upper && high.upper !== 'unproven')) return;
    if (high.upper || claimsPower(x)) all.push({ x, high, place, letter: isLetter(stem(x.base)) ? stem(x.base).text : '' });
  };
  visit({ type: 'mrow', kids: [tree] }, new Map());
  for (const p of all) p.reason = reasonFor(p.x, p.place, known);
  if (find) { all.forEach(find); return false; }
  // X^5 + 2X^4 + X²: where one is a power all are
  const proven = new Set(all.filter((p) => p.reason && p.reason !== 'inverse' && !p.high.upper).map((p) => p.letter));
  for (const { x, high, place, letter, reason } of all) {
    const isLikeOther = !!letter && proven.has(letter);
    if (high.upper) {
      // p^k beside 1 − p, x^{n−1} behind its n, and ρ^k beside ρ^{2k−1}: nothing in the letter's own look shows it, but the paper does
      if (reason !== 'coefficient' && (lowOf(x) || !isSmall(x.base) || !(known.shares.has(letter) || known.derived.has(letter) || reason === 'order' || isLikeOther) || known.vectors.has(letter) || kidsOf(high).some((k) => isLetter(k) && /^[ij]$/.test(plain(k))) || !reason)) continue;
      high.upper = false;
    } else if (reason || (isLikeOther && reason !== null && isNumeral(high) && !standsForSpace(x, place))) continue; else high.upper = true;
    isTold = true;
  }
  return isTold;
}

/** Finds the capitals of a paper one of whose numbers above is a power: then D² is one by itself too. */
function findProven(trees, known) {
  for (const tree of trees) weighPowers(tree, known, (p) => { if (p.reason && isPlainCapital(stem(p.x.base)) && isNumeral(p.high) && p.high.type === 'mn') known.proven.add(p.letter); });
  return known;
}

module.exports = { findProven, knownFrom, weighPowers };
