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
const { flatRow, isLeaf, partsOf } = require('./nodes.js');

const SCRIPTED = /^m(sub|sup|subsup)$/;
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const isAccented = (x) => (x?.type === 'mover' && !!x.accent) || (x?.type === 'munder' && /^[_\u0332‾¯―−-]$/.test(x.script?.text || ''));
const stem = (x) => (SCRIPTED.test(x?.type) || isAccented(x) ? stem(x.base) : x?.type === 'mrow' && x.kids.length === 1 ? stem(x.kids[0]) : x);
const isLetter = (x) => x?.type === 'mi' && !x.operator && /^\p{L}$/u.test(x.text);
const isSign = (x, signs) => x?.type === 'mo' && !!x.text && signs.includes(x.text);
const signOf = (x) => (x?.type === 'mo' ? x : SCRIPTED.test(x?.type) && x.base?.type === 'mo' ? x.base : null)?.text;
const holds = (x, is) => !!x && (is(x) || partsOf(x).some((y) => holds(y, is)));
/** The ∑ of a sum with what stands at, or over and under, it. */
const sumOf = (x) => (SCRIPTED.test(x?.type) || /^m(under|over|underover)$/.test(x?.type) ? sumOf(x.base) : isSign(x, '∑∏⋃⋂⨁⨂⋁⋀') ? x : null);
const startOf = (x) => (/^(msub|munder)$/.test(x?.type) ? x.script : /^(msubsup|munderover)$/.test(x?.type) ? x.low : null);
/** Signs side by side, also those in groups of their own, without gaps. */
const flat = (kids) => flatRow(kids, () => true);
const kidsOf = (x) => (!x ? [] : flat([x]));
const brackets = kept((kids) => bracketsIn(kids, (k) => k.text, signOf));
const plain = (x) => (x?.text || '').normalize('NFKC');

/** ℝ, ℤ and the like: their products with themselves are written as powers. */
const NUMBERS = /^[ℝℂℚℤℕ\u{1d53d}\u{1d542}\u{1d54b}]$/u;
const isSmall = (x) => isLetter(x) && /^[\p{Ll}\u{1d6a4}\u{1d6a5}]$/u.test(plain(x)) && !/^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d5d4}-\u{1d607}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}]$/u.test(x.text);
/** A G′ or X* above a norm is no number, also where G is one. */
const isPrimed = (x) => /^[′*∗⋆]$/.test(highOf(x)?.text || '');
/** The B′, X*, L² and H¹(Ω) above a norm say in which space it is taken. */
const isNameOfSpace = (x) => isLetter(stem(x)) && /^\p{Lu}$/u.test(plain(stem(x)));
const isPlainCapital = (x) => isLetter(x) && /^\p{Lu}$/u.test(plain(x)) && (/^[A-Z\u{1d434}-\u{1d44d}Α-Ω\u{1d6e2}-\u{1d6fa}]$/u.test(x.text)) && !/^(bf|bi|sf|tt|cal|scr|frak|bb)$/.test(x.face || '');
/** Letters with a word on them for what they are as a base: spaces and degrees of these are no powers of a half. */
const SPACES = /^[BCFHKLW]$/;
/** Reasons that hold for whatever letter it is, with an index below or without: the paper shows this very power. */
const SURE = new Set(['unit', 'by its nature', 'a square by its place', 'of an ideal', 'a relation', 'shares of a product', 'a term of a series', 'a fraction above', 'a logarithm above', 'in a fraction', 'in a sum of squares', 'applied twice', 'polynomial', 'a moment', 'in an order', 'beside the unit', 'distance', 'against itself', 'constant', 'volume', 'reckoned with an index', 'an indexed exponent', 'a letter over itself and more', 'in brackets', 'a colour factor', 'of a ring of polynomials', 'over both places', 'shown elsewhere', 'beside its variation', 'a number of things above', 'applied', 'an exponent elsewhere, with an index', 'beside the same power']);
/** Reasons that stand against all labels of the letter elsewhere. */
const OF_PLACE = new Set(['a square by its place', 'by its nature', 'in an order', 'shown elsewhere']);
/** Letters that are exponents more often than numbers of a row. */
const EXPONENTS = /^[pqrsαβγδεθκλξρσ]$/;
const LOGS = /^(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|arcsin|arccos|arctan|log|ln|lg|exp|det|sinc|sech|csch|Re|Im|tr|Tr|sn|cn|dn|sgn|erf|deg|dim|rank|max|min)$/;
const UNITS = /^([kcmdμµnpMGTf]?(m|g|s|Hz|eV|V|W|J|N|K|A|T|Pa|C|F|H|Ω|M|L|l|b|bar|pc|yr|cd|mol|rad|sr|in|ft|h|min|deg|arcsec|arcmin|B|au|AU|ly|px))$/;
const isNumeral = (k) => k?.type === 'mn' || (k?.type === 'mfrac' && [k.top, k.bottom].every(isNumeral)) || (k?.type === 'mrow' && k.kids.length > 0 && k.kids.every((y) => y.type === 'mspace' || y.type === 'mn' || isSign(y, '+−-./') || isNumeral(y)) && k.kids.some((y) => y.type !== 'mo'));

/** \hat Q, \hat Q_u and \hat q². */
const isHatted = (x) => (SCRIPTED.test(x?.type) ? isHatted(x.base) : x?.type === 'mrow' && x.kids.length === 1 ? isHatted(x.kids[0]) : x?.type === 'mover' && !!x.accent && /^[\^ˆ̂]$/.test(x.script?.text || '') && isLetter(stem(x)));
/** "θ 1" for θ_1. */
const indexedName = (x) => `${stem(x).text} ${kidsOf(lowOf(x)).map((k) => k.text ?? '').join('')}`;
/** "C ℓ" for C_ℓ with something above it. */
const familyOf = (x) => `${stem(x).text} ${kidsOf(lowOf(x)).map((k) => `${k.text ?? ''}${stem(k)?.text ?? ''}`).join(' ')}`;

/** The same with the accent of its letter: p̃_i^k may be of the round k where p_i is a number. */
const markOf = (x) => (SCRIPTED.test(x?.type) ? markOf(x.base) : x?.type === 'mover' && x.accent ? x.script?.text || '' : '');
const markedFamilyOf = (x) => `${markOf(x)}${familyOf(x)}`;

/** V^+_{ℤβ}, or such a one in brackets with a number above them: what a bracket holds that is no number. */
const isPartOfCapital = (held) => (held.length === 1 && SCRIPTED.test(held[0].type) && isPlainCapital(stem(held[0]))) || (held.length > 2 && isSign(held[0], '(') && signOf(held.at(-1)) === ')' && !!highOf(held.at(-1)) && isPartOfCapital(held.slice(1, -1)));
/** What stands in a tree, by its signs. */
const partName = (held) => held.map((k) => (k.text ?? '') + partsOf(k).map((y) => partName([y])).join('')).join(' ');

/** The two letters that stand on one side of a letter, with their own indices, where nothing stands on the other: a and b of g^{ab}. */
const placesOf = (x, side, other) => { const all = isLetter(stem(x)) && side(x) && !other(x) ? kidsOf(side(x)) : []; return all.length === 2 && all.every((k) => isLetter(stem(k)) && !highOf(k)) ? all.map(familyOf) : []; };
/** What the formulas of a paper tell of its letters. */
function knownFrom(trees, { capitals = new Set(), named = new Set(), isOnGenera = false, listed = new Set(), primes = new Set(), constants = new Set(), volumes = new Set(), hasComponentsAbove = false, hasMultiIndices = false, results = new Set(), components = new Set(), hasThird = false, hasReplicas = false, isPlastic = false, hasIdeals = false, hasMasses = false, hasSimplices = false, hasPartitions = false, isOfPauli = false, isOfGellMann = false, calledE = new Set(), calledExponents = new Set() } = {}) {
  const known = { numbers: new Set(capitals), sets: new Set(), vectors: new Set(), squares: new Set(), families: new Set(), labels: new Set(), proven: new Set(), aboveE: new Set(), components, hasThird, hasReplicas, hasIdeals, hasMasses, hasSimplices, hasPartitions, isOfPauli, isOfGellMann, calledE, calledExponents, doubled: new Set(), hasComponentsAbove, hasMultiIndices, results, levels: new Set(), indices: new Set(), hasLevels: false, rows: listed, isOnGenera, shares: new Set(), derived: new Set(), acts: new Set(), primes, raised: new Set(primes), exponents: new Set(), below: new Set(), firsts: new Set(), besideUnit: new Set(), placed: new Set(), wordsAbove: new Set(), alone: new Set(), shown: new Set(), polynomials: new Set(), sequences: new Set(), constants, volumes, indexedExponents: new Set(), named, firstOfName: new Set(), algebras: new Set(), halves: new Set(), lows: new Set(), hasBrackets: false };
  const { numbers, sets, vectors, squares, families, labels, shares, derived, acts } = known;
  // q^1, …, q^{3−m}; e^i beside e_i; F(a)^C beside ·^C
  known.counted = new Set();
  known.basis = new Set();
  known.marks = new Set();
  known.parts = new Set();
  known.parted = new Set();
  known.harmonics = new Set();
  known.isRate = false;
  known.firstIn = new Set();
  known.paired = new Set();
  /** The letters summed over with themselves, g^{ab} g_{bc}: what stands above them is a place. */
  known.contracted = new Set();
  known.pairsBelow = new Set();
  known.orders = new Set();
  known.hatted = new Set();
  known.firstOfFamily = new Set();
  known.mapped = new Set();
  known.counts = new Set();
  known.numbered = new Set();
  known.numberedBy = new Set();
  known.degrees = new Set();
  known.iterated = new Set();
  /** x of x = e^{iφ} and x = exp(…): a number. */
  known.rooted = new Set();
  known.signsAbove = new Set();
  known.drawn = new Set();
  known.enumerated = new Set();
  known.defined = new Set();
  known.composed = new Set();
  known.highsOfNames = new Map();
  /** n of (u^{n+1} − u^n)/Δt: the number of a step. */
  known.steppers = new Set();
  /** The letters with one letter below them, "f λ". */
  known.placed = new Set();
  /** The letters with a word above them, W^{enc}. */
  known.titled = new Set();
  /** The letters of a connection, ω^a_{bμ}. */
  known.connections = new Set();
  const highsOf = new Map();
  /** The same with a "?" for a fraction, a root or a letter with a script, which have no text of their own: i\frac{θ}{2} is no i alone. */
  const wholeHighs = new Map();
  const lawful = new Set();
  /** The letters that have 2η and the like below them. */
  const pairsBelowOf = new Map();
  /** The letters alone above each letter: without an index below it, and with one. */
  const above = { bare: new Map(), indexed: new Map() };
  /** The letters each letter stands above. */
  const carriers = new Map();
  // 4πr² and L/(πr⁴): a radius, whose r^1 is a power too
  const radii = new Set();
  /** ρ of 12ρ² + 26zρ³: two powers of it in one sum, one of them with a number before it. */
  const inSums = new Set();
  /** How each letter is called, d(X), d_1(X) and d^2(X). */
  const calls = new Map();
  const isNumber = (k) => k?.type === 'mn' || isSign(k, '∞');
  const raised = new Map();
  const zeroth = new Map();
  const ofOne = new Set();
  // how often a letter has an exponent that numbers nothing, x^{−a} or x^{1/2}, and how often one with something above that is no number
  const [reckoned, labelled] = [new Map(), new Map()];
  // what stands above a letter alone or as the next step, k and k + 1, and the letters below it
  const [steps, below] = [new Set(), known.below];
  const count = (map, name) => map.set(name, (map.get(name) || 0) + 1);
  const add = (set, k) => { const letter = stem(k); if (isLetter(letter) && !highOf(k)) set.add(letter.text); };
  /** θ_1 of x^{θ_1−1−ρ_1} and |x|^{θ_1}: an exponent of the paper with its index. */
  const isReckonedHigh = (above) => above.length > 1 && !above.some((k) => isSign(k, ',⊗∗*†∘•')) && (isSign(above[0], '−-') || above.some((k) => k.type === 'mfrac' || isSign(k, '/')) || above.filter((k) => isSign(k, '+−-')).length > 1);
  const weighHigh = (name, high) => {
    const above = kidsOf(high);
    const text = above.map((k) => plain(k)).join('');
    if (/^[′″‴]+$/.test(text)) return;
    if (/^\p{L}(\+1)?$/u.test(text)) steps.add(`${name} ${text}`);
    if (high.mark || high.upper === true || /^([01ij]|[a-zα-ω]{2,}|[([].*[)\]])$/u.test(text) || above.some((k) => isSign(k, ',⊗∗*†∘•⋄◇') || /^m(text|over)$/.test(k.type) || (k.type === 'mi' && k.text.length > 1 && !LOGS.test(k.text)))) count(labelled, name);
    else if (text !== '−1' && ((isSign(above[0], '−-') && above.length > 1) || (above[0]?.type === 'mn' && isSign(above[1], '−-') && above.length > 2) || above.some((k) => k.type === 'mfrac' || isSign(k, '/')) || (above.filter((k) => isSign(k, '+−-')).length > 1 && isSmall({ type: 'mi', text: name })))) count(reckoned, name);
  };
  const visit = (x) => {
    // a letter or sign alone shows nothing of itself
    if (isLeaf(x.type)) return;
    const high = highOf(x);
    const row = x.kids && flat(x.kids);
    if (x.type === 'mfrac' && !x.isBinomial && isOfStep(kidsOf(x.top)) && /^(?:[Δδ]\p{L}?|d?[tτhk])$/u.test(kidsOf(x.bottom).map((k) => plain(stem(k)) || k.text || '').join(''))) known.steppers.add(plain(kidsOf(highOf(kidsOf(x.top)[0]))[0]));
    // Q^{aa}: the same letter twice is a pair of places, and no product
    if (high && kidsOf(high).length === 2 && isTwice(kidsOf(high))) known.doubled.add(kidsOf(high)[0].text);
    // ω^a_{bμ}: one place above and two below, one of them Greek
    if (high && isLetter(high) && isLetter(stem(x)) && lowOf(x)) { const low = kidsOf(lowOf(x)); if (low.length === 2 && low.every(isLetter) && low.some((k) => /^[α-ω]$/u.test(plain(k))) && low.some((k) => /^[a-eijk]$/.test(plain(k)))) known.connections.add(stem(x).text); }
    if (high && isLetter(stem(x)) && kidsOf(high).length === 1 && /^\p{L}{3,}$/u.test((kidsOf(high)[0].text || '').trim())) known.titled.add(stem(x).text);
    if (isLetter(stem(x)) && isLetter(lowOf(x))) known.placed.add(`${stem(x).text} ${lowOf(x).text}`);
    // z^{ℓ+1} = σ(W^ℓ z^ℓ): the layer
    if (row && highOf(row[0]) && isSign(row[1], '=≔≜') && /^[ℓl]\+1$/.test(kidsOf(highOf(row[0])).map(plain).join('')) && holds({ type: 'mrow', kids: row.slice(2) }, (y) => SCRIPTED.test(y.type) && /^[ℓl]$/.test(plain(highOf(y))) && stem(y)?.text === stem(row[0])?.text)) known.hasLayers = true;
    if (row) for (const base of basesOfPowers(row)) { lawful.add(base); reckoned.set(base, (reckoned.get(base) || 0) + 10); known.raised.add(base); }
    if (high && stem(x)?.type === 'mi' && [...stem(x).text].length > 1) known.highsOfNames.set(stem(x).text, (known.highsOfNames.get(stem(x).text) || new Set()).add(high.upper === true || high.mark ? 'label' : kidsOf(high).map(plain).join('')));
    if (high && isLetter(stem(x))) {
      highsOf.set(familyOf(x), (highsOf.get(familyOf(x)) || new Set()).add(kidsOf(high).map(plain).join('')));
      wholeHighs.set(familyOf(x), (wholeHighs.get(familyOf(x)) || new Set()).add(kidsOf(high).map((k) => plain(k) || '?').join('')));
    }
    if (row) for (const k of row) if (placesOf(k, highOf, lowOf).length === 2 && row.some((y) => stem(y).text === stem(k).text && placesOf(y, lowOf, highOf).some((place) => placesOf(k, highOf, lowOf).includes(place)))) known.contracted.add(stem(k).text);
    if (row) row.forEach((k, i) => { if (highOf(k) && isLetter(stem(k)) && isSign(row[i + 1], ':∶') && row.slice(i + 2).some((y) => /^[→⟶↠↪↣]$/.test(signOf(y) || y.base?.text || ''))) known.mapped.add(`${stem(k).text} ${kidsOf(lowOf(k)).map((y) => plain(y)).join('')}`); });
    if (row) {
      // s ∈ {−, +} and s = ±: an index that stands for a sign
      row.forEach((k, i) => { const held = isSign(row[i + 1], '∈') && isSign(row[i + 2], '{') ? heldBy(row, i + 2) : isSign(row[i + 1], '=') && isSign(row[i + 2], '±∓') && (!row[i + 3] || isSign(row[i + 3], ',;)')) ? row.slice(i + 2, i + 3) : []; if (isLetter(k) && held.length && held.every((y) => isSign(y, '+−-±∓,'))) known.signsAbove.add(k.text); });
      // ε, ρ = ±: both
      row.forEach((k, i) => { if (isSign(k, ',') && isLetter(row[i - 1]) && isLetter(row[i + 1]) && known.signsAbove.has(row[i + 1].text)) known.signsAbove.add(row[i - 1].text); });
      // x = e^{iφ}
      row.forEach((k, i) => { const of = row[i + 2]; if (isLetter(stem(k)) && !highOf(k) && isSign(row[i + 1], '=≔') && ((plain(stem(of)) === 'e' && highOf(of) && !lowOf(of)) || of?.text === 'exp') && (!i || isSign(row[i - 1], ',;') || row[i - 1].type === 'mtext')) known.rooted.add(markedFamilyOf(k)); });
      const heights = new Map();
      row.forEach((k, i) => { if (k.type === 'msup' && isLetter(k.base) && /^[2-9]$/.test(k.script.text || '')) { const all = heights.get(familyOf(k)) || new Set(); all.add(k.script.text); if (row[i - 1]?.type === 'mn') all.isCounted = true; heights.set(familyOf(k), all); } });
      for (const [family, all] of heights) if (all.size > 1 && all.isCounted) inSums.add(family);
      // b^1, …, b^K: numbered from the first, and b^{k+1} and b^{j_t} with them
      row.forEach((k, i) => { if (highOf(k)?.text === '1' && isLetter(stem(k)) && isSign(row[i + 1], ',') && row.slice(i + 2, i + 7).some((y, n, all) => isSign(y, '…⋯') && isSign(all[n + 1], ',') && !!highOf(all[n + 2]) && familyOf(all[n + 2]) === familyOf(k))) known.enumerated.add(familyOf(k)); });
      row.forEach((k, i) => {
        const high = highOf(k);
        // R ∘ U: two maps, and w^{RU} is what they make of w
        if (isSign(k, '∘')) for (const y of [row[i - 1], row[i + 1]]) if (isPlainCapital(y)) known.composed.add(y.text);
        if (!high || !isLetter(stem(k)) || plain(stem(k)) === 'e') return;
        const own = stem(k).text;
        const isStart = !i || isSign(row[i - 1], ',;');
        const isIn = (y, letter) => (isLetter(y) && y.text === letter) || (SCRIPTED.test(y?.type) ? isIn(y.base, letter) || (!!lowOf(y) && isIn(lowOf(y), letter)) : partsOf(y || {}).some((z) => isIn(z, letter)));
        // b^j = (j − 1)/n tells the j-th of several: a power needs no such line; nor does b^1 = 0
        const rest = isStart && isSign(row[i + 1], '=≔≜') ? row.slice(i + 2, i + 2 + WIDEST) : [];
        if (rest.length && !rest.some((y) => isIn(y, own)) && ((isLetter(high) && rest.some((y) => isIn(y, high.text))) || (high.text === '1' && rest.length === 1 && rest[0].type === 'mn'))) known.defined.add(familyOf(k));
        // b^{t+1} = b^t − g(b^t): a step from the one to the next
        const steps = kidsOf(high);
        if (isStart && isSign(row[i + 1], '=≔≜←') && steps.length === 3 && isLetter(steps[0]) && isSign(steps[1], '+') && row.slice(i + 2, i + 2 + WIDEST).some((y) => familyOf(y) === familyOf(k) && highOf(y)?.text === steps[0].text)) known.defined.add(familyOf(k));
        // ∑_{s ∈ S} π_s b^s: one for each thing
        if (isLetter(high) && row.slice(Math.max(0, i - 3), i).some((y) => { const of = sumOf(y) ? kidsOf(startOf(y)) : []; return of.length > 2 && isLetter(of[0]) && of[0].text === high.text && isSign(of[1], '∈') && isPlainCapital(of[2]); })) known.defined.add(familyOf(k));
        // u(b^i, b^{−i}): what one does, and all the others
        if (highOf(row[i + 2]) && isSign(row[i + 1], ',') && familyOf(row[i + 2]) === familyOf(k) && [high, highOf(row[i + 2])].map((y) => kidsOf(y).map(plain).join('')).sort().join(' ') === 'i −i') known.defined.add(familyOf(k));
        // 1/M ∑_{m=1}^M b^m: the mean of M of them
        if (isLetter(high) && row.slice(Math.max(1, i - 3), i).some((y, n) => { const [share, of] = [row[Math.max(1, i - 3) + n - 1], sumOf(y) ? kidsOf(startOf(y)) : []]; return share?.type === 'mfrac' && share.top?.text === '1' && isLetter(share.bottom) && of[0]?.text === high.text && [y.high, highOf(y)].some((z) => z?.text === share.bottom.text); })) known.defined.add(familyOf(k));
        // max_k b^k and b^{k^*}: the best of several; b^{i_t}: the one that is taken at t
        if (isLetter(high) && row.slice(Math.max(0, i - 4), i).some((y) => /^(?:arg ?)?(?:max|min)$/.test(plain(stem(y))) && isLetter(kidsOf(startOf(y))[0]) && kidsOf(startOf(y))[0].text === high.text)) known.defined.add(familyOf(k));
        if (steps.length === 1 && SCRIPTED.test(steps[0].type) && /^[ijklm]$/.test(plain(stem(steps[0]))) && (isSign(highOf(steps[0]), '∗*⋆') || isSign(lowOf(steps[0]), '∗*⋆') || /^[tτ]$/.test(plain(lowOf(steps[0]))))) known.defined.add(familyOf(k));
        // Δb^p = …: how far it goes in the p-th step
        if (i === 1 && isLetter(high) && /^Δ$/.test(plain(row[0]) || row[0].text || '') && isSign(row[2], '=≔≜')) known.defined.add(familyOf(k));
        // d(b^s, b^t), b^u > b^d and b^s − b^t: two of one kind, but for those of numbers, x^p − x^q and q^n − q^i; b^p − b^d are primal and dual
        const isNumberLike = (y) => /^[i-npqα-ω]$/u.test(plain(y));
        const other = highOf(row[i + 2]);
        const isPair = isLetter(high) && isLetter(other) && other.text !== high.text && isSign(row[i + 1], ',+−-<>≤≥⩽⩾/') && familyOf(row[i + 2]) === familyOf(k);
        if (isPair && (/^(?:pd|dp)$/.test(plain(high) + plain(other)) || ![high, other].some(isNumberLike))) known.defined.add(familyOf(k));
        // {b^j : j ∈ [K]} and {b^j : j = 1, …, K}
        if (isSign(row[i - 1], '{') && isLetter(high) && isSign(row[i + 1], ':∶|∣') && isLetter(row[i + 2]) && row[i + 2].text === high.text && ((isSign(row[i + 3], '∈') && isSign(row[i + 4], '[')) || (isSign(row[i + 3], '=') && row[i + 4]?.text === '1' && isSign(row[i + 5], ',')))) known.defined.add(familyOf(k));
      });
      if (row.some((k, i) => isOfClock(row, i))) known.hasClock = true;
      // z^j ∼ q: the j-th that is drawn
      if (isLetter(stem(row[0])) && isLetter(highOf(row[0])) && row[1]?.said === 'is distributed as') known.drawn.add(`${stem(row[0]).text}^${highOf(row[0]).text}`);
    }
    if (row) row.forEach((k, i) => {
      if (k.type === 'msup' && /^[rRadDρ]$/.test(plain(k.base)) && /^[234]$/.test(k.script.text || '') && isLetter(row[i - 1]) && plain(row[i - 1]) === 'π') radii.add(familyOf(k));
      if (!isLetter(stem(k))) return;
      const name = stem(k).text;
      // f ∘ f and f(f(x)), whose brackets end together: r(r(A + B) − 4A) is a product
      const isAgain = !lowOf(k) && isLetter(stem(row[i + 2])) && !lowOf(row[i + 2]) && stem(row[i + 2]).text === name;
      const { to } = brackets(row);
      if (isAgain && (isSign(row[i + 1], '∘◦') || (isSign(row[i + 1], '(') && isSign(row[i + 3], '(') && to[i + 3] > 0 && to[i + 3] === to[i + 1] - 1))) known.iterated.add(name);
      if (!isSign(row[i + 1], '(')) return;
      const way = !highOf(k) && !lowOf(k) ? 'bare' : isNumeral(lowOf(k)) && !highOf(k) ? 'below' : isNumeral(highOf(k)) && !lowOf(k) ? 'above' : '';
      if (way) calls.set(name, (calls.get(name) || new Set()).add(`${way} ${partName(heldBy(row, i + 1))}`));
    });
    if (isLetter(high) && /^[ωΩ]$/.test(plain(high)) && isLetter(x.base)) known.harmonics.add(x.base.text);
    if (isLetter(stem(x)) && isHatted(high) && !SCRIPTED.test(high.type)) known.hatted.add(stem(x).text);
    // Conv^1_W is the first of several: then Conv^2_W is no square
    if (high?.text === '1' && /^m(i|text)$/.test(stem(x)?.type || '') && /^\p{L}{2,}$/u.test(stem(x).text.trim())) known.firstOfName.add(stem(x).text.trim());
    if (high && isLetter(stem(x))) {
      const name = stem(x).text;
      // C_ℓ^α: then C_ℓ^{1/2} is one of them
      if (lowOf(x) && high.upper && !high.mark && kidsOf(high).some(isLetter)) families.add(familyOf(x));
      if (isLetter(high)) { const map = lowOf(x) ? above.indexed : above.bare; map.set(name, (map.get(name) || new Set()).add(plain(high))); }
      if (isLetter(high)) carriers.set(high.text, (carriers.get(high.text) || new Set()).add(name));
      if (lowOf(x) && isLetter(high)) known.alone.add(`${familyOf(x)}^${high.text}`);
      if (!raised.has(name)) raised.set(name, new Set());
      raised.get(name).add(kidsOf(high).map((k) => k.text).join(''));
      if (plain(stem(x)) === 'e' && kidsOf(high).length === 1 && /^m(?:i|text)$/.test(kidsOf(high)[0].type) && /^[a-z]{3,}$/.test(plain(kidsOf(high)[0]).trim())) known.isOfWords = true;
      if (plain(stem(x)) === 'e') known.aboveE.add(kidsOf(high).map((k) => k.text).join(''));
      if ((isSmall(stem(x)) || (isPlainCapital(stem(x)) && !SPACES.test(plain(stem(x))))) && !lowOf(x)) weighHigh(name, high);
      if (high.text === '0' && !isSmall(stem(x))) zeroth.set(name, (zeroth.get(name) || 0) + 1);
      if (high.text === '1') known.firsts.add(name);
      if (high.text === '1' && lowOf(x)) known.firstOfFamily.add(familyOf(x));
      if (isLetter(high) && high.upper) labels.add(`${name} ${high.text}`);
      if (isNumeral(high) && !high.upper && high.text !== '1' && high.text !== '0') squares.add(name);
    }
    // f_T^1 and f_T^k: then f_T^2 is the second of them; σ^{μν}: then σ^{13} is one of its entries; T_{pq}: then (A)^{pq} is one
    const [over, under] = [kidsOf(high), kidsOf(lowOf(x))];
    if (high && lowOf(x) && isLetter(stem(x)) && over.length === 1 && /^[1kj]$/.test(plain(over[0]))) known.firstIn.add(familyOf(x));
    const isPair = (all) => all.length === 2 && all.every((k) => isLetter(k) && /^[a-dijpqμνρσαβγδκλ]$/.test(plain(k)));
    if (isPair(over) && isLetter(stem(x))) known.paired.add(stem(x).text);
    if (under.length === 2 && under[0].type === 'mn' && isLetter(under[1]) && isLetter(stem(x))) { const text = under.map(plain).join(''); pairsBelowOf.set(text, (pairsBelowOf.get(text) || new Set()).add(stem(x).text)); }
    if (isPair(under)) known.pairsBelow.add(under.map(plain).join(''));
    // Γ^{rel(ℓ)}: then λ^{rel(ℓ)} has the same mark
    if (high && !isSmall(stem(x))) for (const k of kidsOf(high)) if (k.type === 'mi' && k.text.length > 1) known.wordsAbove.add(k.text);
    const index = kidsOf(lowOf(x));
    if (!/^[|∣‖∥⦀]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '')) for (const k of index) if (isLetter(stem(k))) known.lows.add(stem(k).text);
    if (high && isLetter(stem(x)) && isNumeral(high) && !isSign(kidsOf(high)[0], '−-') && kidsOf(high).some((k) => k.type === 'mfrac' || isSign(k, '/'))) known.halves.add(stem(x).text);
    if (isLetter(stem(x))) for (const k of index) if (isLetter(k)) below.add(`${stem(x).text} ${k.text}`);
    if (index.length === 1 && isLetter(index[0]) && plain(stem(x)) === 'e') known.basis.add(plain(index[0]));
    if (x.type === 'msup' && isPlainCapital(high) && /^[·⋅∙]$/.test(x.base?.text || '')) known.marks.add(plain(high));
    if (index.length === 1 && /^[01]$/.test(highOf(index[0])?.text || '') && isLetter(index[0].base)) known.indices.add(index[0].base.text);
    // the field 𝔽_q
    if (index.length > 0 && /^[𝔽𝐅]$/u.test(stem(x)?.text || '') && /^[pqℓ]$/.test(plain(stem(index[0])))) { primes.add(stem(index[0]).text); known.raised.add(stem(index[0]).text); }
    // |x|^γ, 2^p: γ and p are exponents
    if (high && !high.mark && (/^[|∣‖∥⦀]$/.test(signOf(x) || '') || (stem(x)?.type === 'mn' && !lowOf(x)))) for (const k of kidsOf(high)) if (isLetter(k) && EXPONENTS.test(plain(k))) known.exponents.add(k.text);
    if (high && !high.mark && (isReckonedHigh(kidsOf(high)) || /^[|∣‖∥⦀]$/.test(signOf(x) || ''))) for (const k of kidsOf(high)) if (k.type === 'msub' && isSmall(k.base) && !/^[ijkmn]$/.test(plain(k.base))) known.indexedExponents.add(indexedName(k));
    // ⟨ξ⟩^{−N}
    if (high && signOf(x) === '⟩' && (isNumeral(high) || isSign(kidsOf(high)[0], '−-'))) known.hasBrackets = true;
    // (V^+)^0 and (V^+)^1
    if (high && !signOf(x) && /^[01]$/.test(high.text || '')) { const all = kidsOf(x.base); if (all.at(-1)?.text === ')' && isPartOfCapital(all.slice(1, -1))) known.parts.add(partName(all.slice(1, -1))); }
    // the exponent of a number, of e and of ℝ
    if (high && !high.mark && (stem(x)?.type === 'mn' || plain(stem(x)) === 'e' || NUMBERS.test(stem(x)?.text || ''))) kidsOf(high).forEach((k, i, all) => { if (isSmall(stem(k)) && !isSign(all[i + 1], '([')) add(numbers, k); });
    // the sum over n from 0, and up to N
    const [low, to] = [startOf(x), high || (x.type === 'munderover' ? x.high : null)];
    if (low && sumOf(x)) { const all = kidsOf(low); if (isSign(all[1], '=') && all[2]?.type === 'mn') { add(numbers, all[0]); if (to) kidsOf(to).forEach((k) => add(numbers, k)); } }
    // t^n/n! and g^{j−h}/(j−h)!
    if (x.type === 'mfrac' && !x.isBinomial && highOf(x.top) && !lowOf(x.top) && isSmall(x.top.base)) {
      const [exponent, bottom] = [x.top.script, x.bottom].map((y) => kidsOf(y).map((k) => k.text ?? '').join(''));
      if (exponent && [`${exponent}!`, `(${exponent})!`].includes(bottom)) { reckoned.set(x.top.base.text, (reckoned.get(x.top.base.text) || 0) + 10); known.raised.add(x.top.base.text); }
    }
    if (x.type === 'mfrac' && !x.isBinomial && isSmall(stem(x.bottom))) add(numbers, x.bottom);
    if (x.type === 'mfrac' && !x.isBinomial && (x.top?.type === 'mn' || x.bottom?.type === 'mn')) for (const y of [x.top, x.bottom]) if (isSmall(stem(y))) add(numbers, y);
    if (x.type === 'mfrac' && x.isBinomial) for (const y of [x.top, x.bottom]) add(numbers, y);
    if (x.type === 'msqrt') { const all = kidsOf(x.base || { type: 'mrow', kids: x.kids || [] }); if (all.length === 1) add(numbers, all[0]); }
    if (row) read(row);
    // the same in a row, whose bracket at the end carries the number
    if (row) {
      row.forEach((k, i) => {
        if (signOf(k) !== ')' || !/^[01]$/.test(highOf(k)?.text || '')) return;
        const from = brackets(row).from[i];
        const held = from < 0 ? [] : row.slice(from + 1, i);
        if (isPartOfCapital(held)) { known.parts.add(partName(held)); if (held.length === 1) known.parted.add(stem(held[0]).text); }
      });
    }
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
    // 𝔥 ⋉ V: a Lie algebra, with parts of a degree and no inverse
    if (isSign(k, '⋊⋉')) for (const y of [last, next]) if (stem(y)?.face === 'frak') known.algebras.add(stem(y).text);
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
    // O(n^ω) and ω < 2.38: no frequency
    if (/^[nmN]$/.test(plain(k.base)) && plain(highOf(k)) === 'ω' && isOfOrder(kids, i)) known.isRate = true;
    if (plain(last) === 'ω' && isSign(k, '<≤⩽') && next?.type === 'mn' && /^2\.\d/.test(next.text)) known.isRate = true;
    // k[X] and ℤ[ζ]
    if (isSign(k, '[') && last && !highOf(last) && (NUMBERS.test(stem(last)?.text || '') || /^[kK]$/.test(plain(last)))) for (let n = i + 1; isLetter(kids[n]) && isSign(kids[n + 1], ',]'); n += 2) { known.polynomials.add(kids[n].text); if (isSign(kids[n + 1], ']')) break; }
    if (isSign(k, '⌊⌈') && isSign(kids[i + 2], '⌋⌉')) add(numbers, next);
    if (k.type === 'mi' && /^(log|ln)$/.test(k.text)) add(numbers, next);
    if (isSign(k, '⋯…') && isSign(last, ',') && isSign(next, ',')) {
      const [one, other] = [kids[i - 2], kids[i + 2]];
      const first = highOf(one)?.text === '1' ? one : [kids[i - 4], kids[i - 6]].find((y) => highOf(y)?.text === '1' && stem(y)?.text === stem(one)?.text);
      if (first && highOf(other) && isLetter(stem(first)) && stem(first).text === stem(other)?.text && stem(one)?.text === stem(first).text) known.counted.add(stem(first).text);
    }
    if (isSign(k, '⋯…') && isSign(last, ',') && isSign(next, ',') && kids.slice(Math.max(0, i - 5), i).some((y) => y.type === 'mn')) add(numbers, kids[i + 2]);
    if (isSign(k, '/') && isSmall(stem(next)) && last && !isSign(last, ')')) add(numbers, next);
    if (isSign(k, '/') && next?.type === 'mn' && isSmall(stem(last))) add(numbers, last);
    // L^n → L: the n-th of a sequence
    if (i === 1 && isSign(k, '→⟶') && isLetter(highOf(last)) && isLetter(last?.base) && !NUMBERS.test(last.base.text) && !lowOf(last) && isLetter(next) && next.text === last.base.text) known.sequences.add(`${next.text} ${highOf(last).text}`);
    // I − X^s: X is a matrix or an operator, and what stands above it is reckoned; I − B may be the ill and the bacteria
    if (isSign(k, '−-') && isLetter(last) && /^[I𝐈𝟏𝟙]$/u.test(last.text) && isLetter(stem(next)) && !lowOf(next) && highOf(next)) known.besideUnit.add(stem(next).text);
    // n x^{n−1}
    const high = highOf(next);
    if (isLetter(k) && high && isLetter(next.base) && isSign(kidsOf(high)[1], '−-') && kidsOf(high)[0].text === k.text && kidsOf(high)[2]?.text === '1') derived.add(next.base.text);
    // A^0 = 1, A^0 = I
    if (isSign(k, '=≔') && highOf(last)?.text === '0' && isLetter(last.base) && /^(1|I|E|Id|id)$/.test(plain(stem(next)))) ofOne.add(last.base.text);
      // ε^k ≔ (ε_{1k}, …, ε_{nk}): the k-th of several
    if (isSign(k, '≔') && isLetter(highOf(last)) && isLetter(last.base) && i === 1 && isSign(next, '(') && kids.slice(i + 2, brackets(kids).to[i + 1]).some((y) => isSign(y, ','))) known.placed.add(last.base.text);
    // (a^n(x))_{x ∈ X, n ∈ ℕ}: the n-th
    if (signOf(k) === ')' && lowOf(k)) { const low = kidsOf(lowOf(k)); low.forEach((y, n) => { if (isLetter(y) && isSign(low[n + 1], '∈')) for (const z of kids.slice(Math.max(0, brackets(kids).from[i]), i)) if (highOf(z)?.text === y.text && isLetter(z.base)) known.sequences.add(`${z.base.text} ${y.text}`); }); }
    // x^y = x^{−1}
    if (isSign(k, '=') && isLetter(highOf(last)) && isLetter(last.base) && next && highOf(next) && next.base?.text === last.base.text && /^[−-]/.test(plain(kidsOf(highOf(next))[0]))) acts.add(highOf(last).text);
    // δ^{−1} V δ: what stands above V too is what it is turned by
    if (highOf(k) && isLetter(stem(k)) && kidsOf(highOf(k)).map((y) => y.text).join('') === '−1') for (let n = i + 2; n < Math.min(kids.length, i + 5); n++) if (isLetter(stem(kids[n])) && stem(kids[n]).text === stem(k).text && !highOf(kids[n]) && !kids.slice(i + 1, n).some((y) => y.type === 'mo' && !isSign(y, '()'))) acts.add(stem(k).text);
  });
  trees.forEach(visit);
  for (const [family, highs] of highsOf) if (!radii.has(family) && highs.has('1') && !highs.has('0')) { if ([...highs].some((text) => /^[a-z]$/.test(text))) known.counts.add(family); else if (!inSums.has(family) && ![...highs].some((text) => /^−/.test(text))) known.numbered.add(family); }
  // "g i" for g_t^i beside g_{t'}^1 and g_{t'}^i: the first and the i-th
  for (const family of known.counts) { const [letter, low] = family.split(' '); if (low && isSmall({ type: 'mi', text: letter })) for (const text of highsOf.get(family)) if (/^[a-z]$/.test(text)) known.numberedBy.add(`${letter} ${text}`); }
  known.isOfDirac = [...highsOf].some(([family, highs]) => /^γ ?$/.test(family.normalize('NFKC')) && ['0', '5', 'μ', 'ν'].some((text) => highs.has(text)));
  // T^{−1}, T^0 and T^1 are levels, none the inverse of another
  for (const [name, all] of raised) {
    if (isSmall({ type: 'mi', text: name }) || !['−1', '0'].every((n) => all.has(n))) continue;
    // without a T^1 where T is no number, no space and T^0 is not said to be 1
    if (all.has('1') || (zeroth.get(name) > 1 && !numbers.has(name) && !ofOne.has(name) && !SPACES.test(name.normalize('NFKC')))) known.levels.add(name);
  }
  // γ^0, γ^1, γ^2, γ^3 beside γ^μ: the matrices of space and time
  for (const [name, all] of raised) if (['0', '1'].every((n) => all.has(n)) && ['2', '3'].some((n) => all.has(n)) && ['μ', 'ν'].some((n) => all.has(n)) && !numbers.has(name) && !ofOne.has(name) && !reckoned.has(name)) known.levels.add(name);
  // T^{−1} and S^{−1} of a paper that has T^0 and S^0 again and again
  known.hasLevels = [...zeroth].filter(([name, n]) => n > 2 && raised.get(name).has('−1')).length > 1;
  for (const [name, n] of reckoned) if (n > 1 && (numbers.has(name) || squares.has(name)) && !vectors.has(name) && !(sets.has(name) && !isSmall({ type: 'mi', text: name }))) known.raised.add(name);
  known.ofOne = ofOne;
  known.highsOf = highsOf;
  /** The letters with an index below and one letter above, η_1^l of the layer l, and no small number: η_1^{11} is of the layer 11. */
  const [layered, squared] = [new Set(), new Set()];
  for (const [family, highs] of highsOf) { const [letter, low] = family.split(' '); if (low && [...highs].some((text) => /^[a-z]$/.test(text))) layered.add(letter); if ([...highs].some((text) => /^[2-9]$/.test(text))) squared.add(letter); }
  known.layered = new Set([...layered].filter((letter) => !squared.has(letter)));
  known.listedAbove = new Set([...highsOf].flatMap(([family, highs]) => [...highs].filter((text) => /,/.test(text)).flatMap((text) => text.split(',').filter((part) => /^[2-9]$/.test(part)).map((part) => `${family.split(' ')[0]} ${part}`))));
  known.inExponents = new Set([...wholeHighs.values()].flatMap((highs) => [...highs].flatMap((text) => /^(?:[+−-]?[\d/]*)\p{L}(?:[+−-]|$)/u.test(text) && !/^\p{L}$/u.test(text) ? [...text].filter((c) => /\p{L}/u.test(c)) : [])));
  // q^s and q^t beside k^s and k^t: of the source and the target, or of a student and a teacher
  const inPairs = [...wholeHighs].filter(([, highs]) => highs.has('s') && highs.has('t')).map(([family]) => family);
  known.inPairs = new Set(inPairs.length > 1 ? inPairs : []);
  // ε^e and ε^p, elastic and plastic; r^e and r^p are powers in other papers
  known.isParted = new Set(!isPlastic ? [] : [...wholeHighs].filter(([family, highs]) => highs.has('e') && highs.has('p') && !/^e /.test(family.normalize('NFKC'))).map(([family]) => family));
  known.followsSteps = (family, letter) => known.steppers.has(letter) && [letter, `${letter}+1`].every((text) => wholeHighs.get(family)?.has(text));
  known.wholeHighs = wholeHighs;
  known.hasOrbitals = [...highsOf.keys()].some((family) => /^t 22? ?gg?$/.test(family.normalize('NFKC')));
  known.fourVectors = new Set([...highsOf].filter(([family, highs]) => /^\S+ .*[μν]/.test(family.normalize('NFKC')) || highs.has('μ') || highs.has('ν')).map(([family]) => family.split(' ')[0]));
  for (const [name, highs] of above.bare) {
    // b^l beside b_j^l, a layer or a group; x_i^p beside x^p are the powers of a sample
    const isIndex = [...highs].some((c) => (/^[lg]$/.test(c) && above.indexed.get(name)?.has(c)));
    if (isIndex && plain({ text: name }) !== 'e') known.defined.add(`${name} `);
  }
  known.runsAbove = new Set([...highsOf.values()].flatMap((highs) => [...highs].filter((text) => /^\p{Lu}{2,}$/u.test(text))));
  // e^v and e^t beside h^v, h^t and x^v, x^t, and no other e^{…}: what an encoder makes of each
  // 3.4^1: the note 1 of a value, since nobody raises a number to 1
  known.hasNotes = trees.some((tree) => { const [only, more] = kidsOf(tree); return !more && only?.type === 'msup' && only.base?.type === 'mn' && only.base.text !== '10' && only.script?.text === '1'; });
  // M_{2η} and ξ_{2η}: then b_ν^{2η} has the name of the same pair above
  known.pairsBelowOf = pairsBelowOf;
  for (const name of lawful) { known.defined.delete(`${name} `); known.raised.add(name); }
  known.isEncoded = known.aboveE.size > 1 && [...known.aboveE].every((text) => carriers.get(text)?.size > 2);
  // d_1(X) and d^2(X) of the same X, where nothing calls it d(X): the distances in degree 1 and 2
  for (const [name, ways] of calls) if ([...ways].some((way) => way.startsWith('below ') && ways.has(way.replace('below', 'above')) && !ways.has(way.replace('below', 'bare')))) known.degrees.add(name);
  known.labelled = labelled;
  // the step sizes η^k and η^{k+1}, whatever η^{1/2} is; n^k and n^{k+1} are powers
  for (const step of steps) if (/^[^nNmqpd] [kntjsℓmν]\+1$/u.test(step.normalize('NFKC')) && steps.has(step.slice(0, -2)) && !((reckoned.get(step.split(' ')[0]) || 0) > 9)) labelled.set(step.split(' ')[0], Infinity);
  for (const [name, n] of labelled) if (!primes.has(name) && 3 * n > (reckoned.get(name) || 0)) known.raised.delete(name);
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
  // … S^{−1/2} ∈ V: what is an element is the product
  if ([last, kidsOf(highOf(x)).some((k) => k.type === 'mfrac' || isSign(k, '−-/')) && isSign(next, '∈') ? null : next].some((k) => isSign(k, '∈∉⊂⊆⊃⊇→⟶↦:∶⊗⊕∩∪∖≅≃⋊')) && !(isSign(last, '→⟶') && isSmall(kids[i - 2]) && i === 2)) return true;
  return SPACES.test(plain(stem(x.base))) && isSign(next, '(') && kids.slice(i + 2, Math.min(i + WIDEST, brackets(kids).to[i + 1])).some((k) => isLetter(stem(k)) && (NUMBERS.test(stem(k).text) || isPlainCapital(stem(k)) || plain(stem(k)) === 'Ω'));
}

/** Whether a row adds or compares something, and holds a number, a fraction, a root, the square of a small letter or of a size. Asked for each capital in it. */
const isReckoning = kept((kids) => kids.some((k) => isSign(k, '+−-=≤≥<>⩽⩾≈')) && kids.some((k) => (k.type === 'mn' && k.text !== '0') || k.type === 'mfrac' || k.type === 'msqrt' || (isSmall(stem(k)) && highOf(k)?.type === 'mn' && !highOf(k).upper) || (/^[|∣‖∥⦀]$/.test(signOf(k) || '') && highOf(k)?.type === 'mn')));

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
  const isMark = (k, n) => (lowOf(k) && highOf(k) && (k.base.type === 'mn' || (isSmall(k.base) && isNumeral(lowOf(k)) && highOf(k).text === '1'))) || (signOf(k) === ']' && !!lowOf(k) && highOf(kids[n - 1])?.type && stem(kids[n - 1])?.type === 'mn')
    // and {[1^1 2^{−1}]}_2 in a group
    || (lowOf(k) && kidsOf(k.base).at(-1)?.text === ']' && kidsOf(k.base).some((y) => highOf(y) && stem(y)?.type === 'mn'));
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

/** What the bracket at a place holds, up to so many signs; nothing when it is never closed. */
const heldBy = (kids, i) => { const to = brackets(kids).to[i] ?? -1; return to > i && to - i < WIDEST ? kids.slice(i + 1, to) : []; };
/** The letter before the brackets around the place `i` of a row: the 𝔼 of 𝔼[X²]. */
function nameAround(kids, i) {
  const { from, to } = brackets(kids);
  for (let k = i - 1; k > 0 && i - k < WIDEST; k--) if (to[k] > i) return stem(kids[k - 1]); else if (from[k] > 0) k = from[k];
  return null;
}
/** Whether a coefficient with two places stands there, c_{ij}, and the sum goes over i + j up to a bound: polynomials. */
const twoPlaces = kept((kids) => { const all = new Set(); for (const k of kids) { const of = kidsOf(startOf(k)); if (sumOf(k) && of.length > 3 && of[1].text === '+' && isSmall(of[0]) && isSmall(of[2]) && isSign(of[3], '≤⩽=<') && kids.some((y) => { const low = kidsOf(lowOf(y)).map((z) => z.text); return isLetter(stem(y)) && low.includes(of[0].text) && low.includes(of[2].text); })) all.add(of[0].text).add(of[2].text); } return all; });
const isMean = (k) => k?.type === 'mi' && /^(𝔼|E|Var|Cov)$/u.test(k.text.length > 2 ? k.text : plain(k) === 'E' ? 'E' : k.text);

/** Asked for each letter of a row, so each row is looked through once. */
const holdsProducts = kept((kids) => kids.some((k) => isSign(k, '×∘⊗⊕∩∪') || k.type === 'mtext'));
const firstEquals = kept((kids) => kids.findIndex((k) => isSign(k, '=≔')));
/** p/(p + 1): nothing is numbered so. */
const isOverItself = kept((above) => {
  const [top, bottom] = above.length === 1 && above[0].type === 'mfrac' ? [kidsOf(above[0].top), kidsOf(above[0].bottom)] : isSign(above[1], '/') && isSign(above[2], '(') && isSign(above.at(-1), ')') ? [above.slice(0, 1), above.slice(3, -1)] : [[], []];
  return top.length === 1 && isSmall(top[0]) && bottom.length === 3 && isSign(bottom[1], '+−-') && bottom.some((k) => k.text === top[0].text) && bottom.some((k) => k.type === 'mn');
});
/** Polynomials called by their degree and a parameter: P_n^{1/2}(x), of Legendre, Gegenbauer and Laguerre. */
const isOfDegree = (x, kids, i) => /^[CLPQ]$/.test(plain(stem(x.base))) && /^[nmlkrsjNλμνℓ]$/.test(stem(lowOf(x))?.text?.normalize('NFKC') || '') && isSign(kids[i + 1], '(') && ((isSign(kids[i + 3], ')') && !!kids[i + 2]) || /^\d\/2$/.test(partsOf({ kids: kidsOf(highOf(x)) }).map((k) => (k.type === 'mfrac' ? `${plain(k.top)}/${plain(k.bottom)}` : plain(k))).join('')));
/** What the form of a formula alone shows, whatever the letter: Λ^{3/7}, k^{2 log h}, ℒ²/2, 𝒟²f, f(X) = X^d + c, ⟨X^n⟩ and O(X^A). '' where it shows nothing. */
function reasonByForm(x, above, place, known) {
  const { kids, i, isInFraction } = place;
  const [base, high] = [stem(x.base), highOf(x)];
  if (!isLetter(base) || NUMBERS.test(base.text)) return '';
  const name = plain(base);
  const [last, next] = [kids[i - 1], kids[i + 1]];
  const isOfSpace = SPACES.test(name);
  // 𝑽_max^{1/(2r)}: no label is a part of one
  const [part] = above;
  if (above.length === 1 && part.type === 'mfrac' && part.top?.text === '1' && kidsOf(part.bottom).some((k) => k.type === 'mn') && !isOfSpace && !(isPlainCapital(base) && lowOf(x) && known.families.has(familyOf(x)))) return 'a fraction above';
  if (known.besideUnit.has(base.text) && !lowOf(x) && !/^[ijμν]$/.test(plain(above[0])) && above.every((k) => k.type === 'mn' || isSmall(k) || isSign(k, '+−-'))) return 'beside the unit';
  const isCalled = isSign(next, '([');
  if (isOverItself(above) && !isOfSpace) return 'a letter over itself and more';
  if (known.polynomials.has(base.text) && !lowOf(x) && !known.labelled.has(base.text) && above.every((k) => k.type === 'mn' || (isSmall(stem(k)) && !/^[ijμν]$/.test(plain(stem(k)))) || isSign(k, '+−-')) && (isSmall(base) || isAddedToNumber(kids, i))) return 'of a ring of polynomials';
  // C_F² beside C_A
  if (name === 'C' && high.type === 'mn' && known.below.has(`${base.text} F`) && known.below.has(`${base.text} A`) && /^[AF]$/.test(plain(lowOf(x)))) return 'a colour factor';
  // M² − [M] and M² − ⟨M⟩
  if (high.text === '2' && !lowOf(x) && isSign(next, '−-') && isSign(kids[i + 2], '[⟨') && kids[i + 3]?.text === base.text && isSign(kids[i + 4], ']⟩')) return 'beside its variation';
  // (T²f)(s)
  if (high.type === 'mn' && Number(high.text) > 1 && !isSmall(base) && !lowOf(x) && isSign(last, '(') && isSmall(next) && isSign(kids[i + 2], ')') && isSign(kids[i + 3], '(')) return 'applied twice';
  // ∑_{i+j≤n} c_{ij} x^i y^j
  if (above.length === 1 && isSmall(base) && !lowOf(x) && twoPlaces(kids).has(above[0].text)) return 'over both places';
  if (isNumeral(high) && !isSign(above[0], '−-') && above.some((k) => k.type === 'mfrac' || isSign(k, '/')) && !isOfSpace && !(isPlainCapital(base) && lowOf(x) && known.families.has(familyOf(x)))) return 'a fraction above';
  // τ^{log c} may be the time at which log c is reached, k^{2 log h} is reckoned
  if (above.some((k) => /^(log|ln|lg)$/.test(stem(k)?.text || '')) && !/^(log|ln|lg)$/.test(stem(above[0])?.text || '')) return 'a logarithm above';
  if (high.type === 'mn' && Number(high.text) > 1 && !isSmall(base) && !isCalled) {
    if (name === 'D' && !isPlainCapital(base) && isSmall(stem(next))) return 'applied twice';
    // of one letter with 1 and 2 above it the 2 is a number of its own
    const isOneOfTwo = known.firsts.has(base.text);
    if (!isOneOfTwo && isInFraction && !holdsProducts(kids) && (!isOfSpace || (kids.length < WIDEST && kids.every((k, n) => n === i || k.type === 'mn')))) return 'in a fraction';
    const over = isSign(next, '/') ? kids[i + 2] : isSign(last, '/') ? kids[i - 2] : null;
    if (!isOneOfTwo && over && !isOfSpace && (over.type === 'mn' || isSmall(stem(over)))) return 'in a fraction';
    if (!isOneOfTwo && !isPlainCapital(base) && !isOfSpace && [[last, kids[i - 2]], [next, kids[i + 2]]].some(([sign, k]) => isSign(sign, '+−-') && (k?.type === 'mn' || highOf(k)?.text === high.text))) return 'in a sum of squares';
  }
  const isLone = above.length === 1 && isLetter(above[0]) && !/^[ij]$/.test(plain(above[0]));
  if (isLone && !lowOf(x) && isPlainCapital(base) && [last, next].some((k) => isSign(k, '+−-'))) {
    // f(X) = X^d + c
    const to = firstEquals(kids);
    if (to > 3 && to < i && isSign(kids[to - 1], ')') && kids[to - 2].text === base.text && isSign(kids[to - 3], '(') && isSmall(stem(kids[to - 4]))) return 'polynomial';
  }
  // ⟨n^d_i⟩ and ∑_ν ⟨n^ν⟩ are of the d and of the ν
  // ⟨A_γ^k⟩, but not the ⟨n_i^k⟩ of an orbital
  const isOfOne = !lowOf(x) || (isLone && /^[nkm]$/.test(plain(above[0])) && isLetter(lowOf(x)) && !/^[ijkl]$/.test(plain(lowOf(x))));
  if (isOfOne && !place.sums?.has(above.at(-1).text) && (isLone || (above.length === 2 && above[0].type === 'mn' && isSmall(above[1]))) && isSign(last, '⟨') && isSign(next, '⟩') && !isSign(kids[i - 2], '⟨') && !isSign(kids[i + 2], '⟩')) return 'a moment';
  // O(X^A), and O(B^D log n), where a space would not be raised to a capital
  const isFactorOf = (k, bracket) => isSign(k, bracket) || k?.type === 'mn' || (k?.type === 'mi' && /^(log|ln|poly|polylog)$/.test(k.text)) || (isLetter(stem(k)) && !isSign(k, '([')) || isSign(k, '·⋅');
  if (isLone && !lowOf(x) && (!isOfSpace || isPlainCapital(above[0])) && (isPlainCapital(base) || (isSmall(base) && isPlainCapital(above[0]))) && isFactorOf(last, '(') && isFactorOf(next, ')') && isOfOrder(kids, i)) return 'in an order';
  // ∑_{n ≥ 0} a_n x^n and ∑_n (a)_n/n! x^n: the terms of a power series; ∑_i p_i q^i may be of coordinates
  // ∑_i a_i p^i from 0 on, or where p is a number elsewhere
  const isSummedNumber = name !== 'e' && !known.vectors.has(base.text) && (!!place.sums?.get(above[0]?.text) || known.numbers.has(base.text) || known.squares.has(base.text));
  if (above.length === 1 && isLetter(above[0]) && !lowOf(x) && isSmall(base) && /^[nkmij]$/.test(plain(above[0])) && (/^[qtuwxyz]$/.test(name) || isSummedNumber) && place.sums?.has(above[0].text) && (kids.slice(Math.max(0, i - 4), i).some((k) => kidsOf(lowOf(k)).some((y) => y.text === above[0].text) && isLetter(stem(k)) && !highOf(k) && (/^[nkm]$/.test(plain(above[0])) || /^[a-dfλαβγ]$/.test(plain(stem(k))))) || (/^[nkm]$/.test(plain(above[0])) && last?.type === 'mfrac' && holds(last.bottom, (y) => y.text === above[0].text)))) return 'a term of a series';
  // n^{2ω} of the exponent ω with which matrices are multiplied
  if (known.isRate && !lowOf(x) && !isOfSpace && above.some((k) => plain(k) === 'ω') && above.every((k) => plain(k) === 'ω' || k.type === 'mn' || isSign(k, '+−-/·⋅()'))) return 'in an order';
  return '';
}

/** The letters of three and more places side by side above one letter, f^{abc}, two of which stand alone above others there. */
const placesAbove = kept((kids) => { const lone = new Set(kids.map((k) => highOf(k)).filter(isSmall).map((k) => k.text)); const all = new Set(); for (const k of kids) { const above = kidsOf(highOf(k)).filter((y) => !/^[\u2061-\u2064]$/.test(y.text || '')); if (isLetter(stem(k)) && above.length > 2 && above.every(isSmall) && above.filter((y) => lone.has(y.text)).length > 1) for (const y of above) all.add(y.text); } return all; });
/** Whether the power is one whole side of an equation and the other one is a number, the unit or the letter itself. */
function isAgainstItself(kids, i, base, start = i) {
  const [to, step] = isSign(kids[i + 1], '=≡') && (!start || isSign(kids[start - 1], ',;')) ? [i + 2, 1] : isSign(kids[start - 1], '=≡') && (!kids[i + 1] || isSign(kids[i + 1], ',;.')) ? [start - 2, -1] : [-1, 0];
  if (!step) return false;
  const at = step > 0 && isSign(kids[to], '−-') ? to + 1 : to;
  const other = kids[at];
  if (!other || (kids[at + step] && !isSign(kids[at + step], step > 0 ? ',;.)' : ',;−-('))) return false;
  if (other.type === 'mn') return !(other.text === '0' && SPACES.test(plain(base)));
  return isLetter(other) && (other.text === base.text || /^[I𝐈𝟏E]$/u.test(plain(other)) || other.text === '𝟙') || (other.type === 'mi' && /^(id|Id)$/.test(other.text));
}

/** α^p and α^{p−1} where the paper has |x|^p or 2^p and α is a number that has nothing else above it. ℓ^q is a space. */
const hasExponent = (x, above, known) => (!lowOf(x) ? known.numbers.has(x.base.text) : above.every((k) => !isLetter(k) || (/^[pqr]$/.test(plain(k)) && !known.lows.has(k.text)))) && isLetter(stem(x.base)) && !known.vectors.has(stem(x.base).text) && !known.labelled.has(stem(x.base).text) && !(plain(stem(x.base)) === 'l' && above.length === 1 && /^[pqrs]$/.test(plain(above[0]))) && above.some((k) => isLetter(k) && known.exponents.has(k.text)) && !above.some((k) => known.below.has(`${stem(x.base).text} ${k.text}`)) && above.every((k) => k.type === 'mn' || k.type === 'mfrac' || isSign(k, '+−-/·') || (isLetter(k) && known.exponents.has(k.text)));

const isTwice = ([a, b]) => isLetter(a) && isLetter(b) && a.text === b.text;
/** Whether a cube stands where one is reckoned with, V/T³, 8L³ and O(p³), or beside a fourth power of its letter: it is no third component. */
const isAmongPowers = (x, { kids, i, isInFraction }, known) => isInFraction || (!!kids && (isOfOrder(kids, i) || (isPlainCapital(stem(x)) && (isBesideNumber(kids, i) || kids[i - 1]?.type === 'mfrac')))) || [...(known.highsOf?.get(familyOf(x)) || [])].some((text) => /^[4-9]$/.test(text));
/** The x = 0 of (f′)_{x=0}², where something is taken before it is squared: a family counts from i to n. */
const isRaisedValue = (low) => low.length === 3 && isSign(low[1], '=') && isLetter(low[0]) && !/^[i-n]$/.test(plain(low[0]));
/** Whether the bracket that ends at `i` holds one letter. */
const isOneIn = (kids, i) => { const from = kids ? brackets(kids).from[i] : undefined; return from !== undefined && i - from === 2 && isLetter(kids[from + 1]); };
/** Whether `letter` stands above others as an index: above one where the paper says that components have it there, else above many. */
const numbersComponents = (letter, known) => [...known.labels].filter((l) => l.endsWith(` ${letter}`)).length > (known.hasComponentsAbove ? 0 : 4);
/** Whether a letter stands in the brackets that end with x: (−1)^i is a power whatever i is. */
function holdsLetter(x, { kids, i }) {
  if (kidsOf(x.base).length > 1) return holds(x.base, (y) => isLetter(y));
  const from = kids ? brackets(kids).from[i] ?? -1 : -1;
  return from >= 0 && kids.slice(from + 1, i).some((k) => holds(k, (y) => isLetter(y)));
}

/** The x of x^a x^b = x^{a+b}, and the g of g^x mod p: letters with nothing but powers above. */
function basesOfPowers(row) {
  const own = (k) => (k?.type === 'msup' && isLetter(k.base) && !NUMBERS.test(k.base.text) ? kidsOf(k.script) : null);
  return row.flatMap((k, i) => {
    const high = own(k);
    if (!high || !high.every((y) => isLetter(y) || y.type === 'mn')) return [];
    if (row[i + 1]?.text === 'mod' && !/^[i-nt]$/.test(plain(high[0]))) return [k.base.text];
    const [next, sum] = [own(row[i + 1]), own(row[i + 3])];
    const isLaw = high.length === 1 && next?.length === 1 && isSign(row[i + 2], '=') && sum?.length === 3 && isSign(sum[1], '+') && row[i + 1].base.text === k.base.text && row[i + 3].base.text === k.base.text && [high[0], next[0]].map((y) => y.text).join() === [sum[0], sum[2]].map((y) => y.text).join();
    return isLaw ? [k.base.text] : [];
  });
}
/** The u^{n+1} − u^n of a difference quotient. */
function isOfStep(kids) {
  if (kids.length !== 3 || !isSign(kids[1], '−-') || !isLetter(stem(kids[0])) || stem(kids[2])?.text !== stem(kids[0]).text) return false;
  const [next, last] = [kids[0], kids[2]].map((k) => kidsOf(highOf(k)).map(plain).join(''));
  return /^\p{Ll}$/u.test(last) && next === `${last}+1`;
}
/** Names of constructions in mathematics, of which there is a second and a third one. */
const CONSTRUCTIONS = /^(?:Eis|Gr|Ind|Coind|Inf|Cl|Br|Bun|Sel|Ch|Nil|Rep|Vect|Loc|Coh|Perv|Mod|Spec|Proj|Hilb|Quot|Gal|Pic|Ext|Tor|Hom|Sym|Alt|Fil|Fun|Map|Out|Inn|Aut|End|Lie|Rad|Soc|Syz|Jac|Tr|Cor|Cat|Set|Top|Ab)$/;
/** Whether the number above a name of several letters may say which one it is: the paper has a first one, one with a letter or a mark there, or a second and a third; or it is taken of something. */
function isNumberedName(name, next, isInFraction, known) {
  const highs = known.highsOfNames.get(name) || new Set();
  return (CONSTRUCTIONS.test(name) && !isInFraction) || (highs.has('2') && highs.has('3')) || [...highs].some((text) => /^(?:[01]|label|.*\p{L}.*|[∗*†‡+−-])$/u.test(text)) || isSign(next, '([{') || isPlainCapital(stem(next));
}

/** Whether what stands above is a part of a name, whatever stands around it. */
function isNameWithNumber(x, base, above, known, { kids = [], i = 0 }) {
  const [name, below] = [plain(base), kidsOf(lowOf(x)).map((k) => plain(k)).join('')];
  // the functions 𝒞_c^{n+1} with so many derivatives; C_0 may be a constant
  if (name === 'C' && (/^(?:c|b|loc|comp|per)$/.test(below) || (below === '0' && !isPlainCapital(base)))) return true;
  // d^2_{2,0}, on the second page of a spectral sequence
  if (name === 'd' && highOf(x).type === 'mn' && below.includes(',')) return true;
  // λ^{ℤ/2}: with values in that group
  if (NUMBERS.test(above[0].text || '') && isSign(above[1], '/')) return true;
  // the space ℓ_1^2 of pairs
  if (base.text === 'ℓ' && /^[12pq∞]$/.test(below) && above.length === 1 && (highOf(x).type === 'mn' || isLetter(above[0]))) return true;
  // iσ^2, the second of Pauli's matrices, and Dirac's γ^5
  if (/^[στ]$/.test(name) && highOf(x).text === '2' && !lowOf(x) && plain(kids[i - 1]) === 'i' && !highOf(kids[i - 1])) return true;
  if (name === 'γ' && highOf(x).type === 'mn' && !lowOf(x) && (/^[05]$/.test(highOf(x).text) || (known.isOfDirac && /^[1-4]$/.test(highOf(x).text)))) return true;
  // dx^2 ∧ dx^3
  if (highOf(x).type === 'mn' && plain(kids[i - 1]) === 'd' && kids.slice(Math.max(0, i - 6), i + 6).some((k) => isSign(k, '∧'))) return true;
  // t_{2g}^3 e_g^2: so many electrons
  if (/^[abet]$/.test(name) && highOf(x).type === 'mn' && (/^[123][gu]$/.test(below) || (known.hasOrbitals && /^[gu]$/.test(below)))) return true;
  // Ω^2_X: the forms on X
  if (name === 'Ω' && /^(?:[XYZVSCP]|\p{Lu}\/.*)$/u.test(below)) return true;
  // π^3: 𝒫^3 → 𝒬^3
  return highOf(x).type === 'mn' && known.mapped.has(`${base.text} ${below}`);
}

/** Whether it stands in a list of parts and how often there is each, the largest first: T_{4^2,2^m}, and (3^2, 1^5) of 11. */
function isOfPartition(kids, i) {
  const isPart = (k) => k?.type === 'msup' && k.base.type === 'mn' && /^\d+$/.test(k.base.text);
  const all = [kids[i]];
  for (const step of [-1, 1]) for (let n = i + step; isSign(kids[n], ',') && isPart(kids[n + step]) && all.length < WIDEST; n += 2 * step) all[step < 0 ? 'unshift' : 'push'](kids[n + step]);
  return all.length > 1 && all.every((k, n) => isPart(k) && (!n || Number(k.base.text) < Number(all[n - 1].base.text)));
}
/** Whether a number with an h, an m or an s above has another such one beside it: 12^h 30^m, a time or a place in the sky. */
const isOfClock = (kids, i) => [[i, i + 1], [i - 1, i]].some((pair) => /^(?:hm|ms)$/.test(pair.map((n) => (kids?.[n]?.type === 'msup' && kids[n].base.type === 'mn' ? plain(highOf(kids[n])) : '?')).join('')));

/** α beside 1 − α, and α − 1 beside it. */
const areShares = (one, other) => [[one, other], [other, one]].some(([a, b]) => { const [p, q] = [a, b].map((all) => all.map((k) => k.text || '?').join('').replace(/−/g, '-')); return /^\p{L}$/u.test(q.slice(2)) && q === `1-${q.slice(2)}` && (p === q.slice(2) || p === `${q.slice(2)}-1`); });

/** What the bracket holds that x ends. */
function heldBefore(x, { kids, i }) {
  if (/^[)\]]$/.test(kidsOf(x.base).at(-1)?.text || '') && kidsOf(x.base).length > 1) return kidsOf(x.base).slice(1, -1);
  const from = kids && /^[)\]]$/.test(signOf(x) || '') ? brackets(kids).from[i] ?? -1 : -1;
  return from >= 0 ? kids.slice(from + 1, i) : [];
}
/** For each place behind the bar of ⟨a, b ∣ …⟩ the names before the bar. */
const generatorsAt = kept((kids) => {
  const all = [];
  let [open, bar] = [-1, -1];
  kids.forEach((k, n) => {
    if (isSign(k, '⟨<')) [open, bar] = [n, -1];
    else if (open >= 0 && isSign(k, '|∣:')) { if (bar < 0) bar = n; else open = -1; } else if (open >= 0 && signOf(k) === '⟩') {
      const own = bar > 0 ? kids.slice(open + 1, bar) : [];
      // ⟨ψ ∣ ψ^n⟩ is of states
      if (own.length && own.every((y) => (isLetter(stem(y)) && !highOf(y)) || isSign(y, ',…⋯')) && own.some((y) => /^[a-zA-Z]$/.test(plain(stem(y))))) all.push({ bar, end: n, names: new Set(own.filter((y) => isLetter(stem(y))).map((y) => familyOf(y))) });
      open = -1;
    }
  });
  const at = new Map();
  for (const { bar: from, end, names } of all) for (let n = from + 1; n < end; n++) at.set(n, names);
  return at;
});
/** (a_i a_j)^{m_{ij}} = 1, and the a^n and (ab)^m of ⟨a, b ∣ a^n, (ab)^m⟩: products in a group, as often as the number says. */
function isRelation(x, { kids, i }) {
  if (!kids || lowOf(x)) return false;
  const isOne = isSign(kids[i + 1], '=') && kids[i + 2]?.text === '1' && (!kids[i + 3] || isSign(kids[i + 3], ',.;'));
  const names = generatorsAt(kids).get(i);
  if (!isOne && !names) return false;
  const held = heldBefore(x, { kids, i });
  if (isOne && held.length > 0 && held.every((k) => isLetter(stem(k)))) return true;
  return !!names && (held.length ? held.every((k) => names.has(familyOf(k))) : isLetter(x.base) && names.has(familyOf(x)));
}
/** Why what stands above x is a power, '', or null where another power of the same letter tells nothing. `kids`, `i`: the row x stands in. */
const isRelating = (k) => isSign(k, '=≠≤≥<>⩽⩾≈≃∼≡≔≲≳⪅⪆∝,;:∶') || k?.type === 'mtext' || k?.role === 'rel' && !isSign(k, '|∣→⟶');
/** The sides of the relations in the bracket around the place `i`, each as its terms, [[places]], with the number of the side and of the term that hold it. */
function termsAround(kids, i) {
  const { from, to } = brackets(kids);
  let first = i;
  while (first > 0 && !(isSign(kids[first - 1], '([{⟨') && (to[first - 1] ?? -1) > i)) first = (from[first - 1] ?? -1) >= 0 ? from[first - 1] : first - 1;
  const sides = [[[]]];
  const at = [-1, -1];
  for (let n = first; n < kids.length && n - first < WIDEST; n++) {
    if (isSign(kids[n], ')]}⟩') && (from[n] ?? -1) < first) break;
    if (isRelating(kids[n])) { sides.push([[]]); continue; }
    if (isSign(kids[n], '+−±∓-')) { if (sides.at(-1).at(-1).length) sides.at(-1).push([]); continue; }
    const end = isSign(kids[n], '([{') && to[n] > n ? to[n] : n;
    // what a bracket holds is one thing with it
    sides.at(-1).at(-1).push(end);
    if (n <= i && i <= end) at.splice(0, 2, sides.length - 1, sides.at(-1).length - 1);
    n = end;
  }
  return { sides, side: at[0], term: at[1] };
}
/**
 * Whether the 2 or 3 above a letter is a power by its own place, whatever the
 * letter has above it elsewhere: a label of it, A^{(0)} or A^±, says nothing of
 * its squares. Where a 1 stands above the letter too, they may be two of a row.
 * 'own' where the letter shows it by itself, 'beside' where other squares do:
 * then it is none if one of these keeps its label.
 */
function isSquaredHere(x, { kids, i, sums, isInFraction }, known) {
  const [base, high] = [stem(x.base), highOf(x)];
  if (!isLetter(base) || NUMBERS.test(base.text) || /^[ℍℙ𝕊𝕋𝔸𝔻𝔹]$/u.test(base.text) || !kids || kids.length > WIDEST) return '';
  const [last, next] = [kids[i - 1], kids[i + 1]];
  // E : Y² = X³ + AX + B
  const opensEquation = isSign(last, ':∶') && isSign(next, '=');
  if ([last, next].some((k) => isSign(k, '∈∉⊂⊆⊃⊇→⟶↦↪×⊗⊕≅∩∪∖⋊⋉:∶;') && !(k === last && opensEquation))) return '';
  const isOwn = (k) => isLetter(stem(k)) && stem(k).text === base.text && familyOf(k) === familyOf(x);
  const isNumbered = known.firsts.has(base.text) || known.numbered.has(familyOf(x)) || known.counts.has(familyOf(x));
  const isCalled = isSign(next, '([');
  const isSpace = isPlainCapital(base) && SPACES.test(plain(base)) && !lowOf(x);
  const { sides, side, term } = termsAround(kids, i);
  if (side < 0) return '';
  const own = sides[side];
  const textOf = (k) => (highOf(k)?.type === 'mn' ? highOf(k).text : '');
  const holdsNumber = (t) => t.some((n) => kids[n].type === 'mn' || (kids[n].type === 'mfrac' && isNumeral(kids[n])));
  const others = own.filter((t, n) => n !== term);
  // x² − x + 1 and X⁴ − aX³ + bX²
  if (!isCalled && others.length) {
    const [bare, raised] = [others.some((t) => t.some((n) => isOwn(kids[n]) && !highOf(kids[n]))), others.some((t) => t.some((n) => isOwn(kids[n]) && /^[2-9]$/.test(textOf(kids[n])) && textOf(kids[n]) !== high.text))];
    const isOfNumbers = own.some(holdsNumber);
    if ((bare && (isOfNumbers || (!isNumbered && own.length > 2))) || (raised && (isNumbered ? isOfNumbers && !known.counts.has(familyOf(x)) : true))) return 'own';
  }
  if (isNumbered) return '';
  // j^{F,3} makes the 3 of j^3 one of a list, and J³ = j³ + … may be the third of three
  const isListed = (k) => isLetter(stem(k)) && known.listedAbove?.has(`${stem(k).text} ${textOf(k)}`);
  if (isListed(x)) return '';
  const isSquared = (k) => textOf(k) === high.text && !isOwn(k) && !isListed(k) && !(isLetter(stem(k)) && (known.firsts.has(stem(k).text) || NUMBERS.test(stem(k).text) || (isPlainCapital(stem(k)) && SPACES.test(plain(stem(k))) && !lowOf(k))));
  const isOfBracket = (k) => isSquared(k) && /^[)\]|∣‖∥]$/.test(signOf(k) || '');
  // N² = m² + M², and ℋ′ + ℋ² − β²
  if (!isCalled && high.text !== '3' && others.some((t) => t.some((n) => isSquared(kids[n])))) return 'beside';
  // what stands beside a small letter shows no more: ω_{34}² = −ω_{43}² are components, and λ_i^8 λ_j^8 matrices
  if (isSmall(base)) return '';
  // P² = P, S² = 1 and D² = 0, Q² = Q ∘ Q; H_ℓ² = 0 is a group that vanishes
  const isAlone = own.length === 1 && own[0].length === 1;
  const facing = sides.filter((_, n) => Math.abs(n - side) === 1);
  if (isAlone && !isSpace && facing.some((other) => other.length === 1 && other[0].length > 0 && (other[0].every((n) => isOwn(kids[n]) ? !highOf(kids[n]) : isSign(kids[n], '∘')) || (other[0].length === 1 && (SPACES.test(plain(base)) ? /^(?:[𝟏𝟙]|I|Id|id)$/u : /^(?:[01𝟏𝟙]|I|Id|id)$/u).test(kids[other[0][0]].text || ''))))) return 'own';
  // R² = E[(a − b)²] and E² = (dr/dt)² + U; D² = C²
  const isWhole = own.length === 1 && own[0][0] !== undefined && kids[own[0][0]] === x && (isAlone || (own[0].length === 2 && isCalled));
  const holdsSquare = (t) => t.some((n) => isOfBracket(kids[n])) || t.some((n) => isSign(kids[n], ')]') && kids.slice(brackets(kids).from[n] + 1, n).some(isOfBracket));
  if (isWhole && !isSpace && sides.some((other, n) => n !== side && other.some(holdsSquare))) return 'own';
  if (isAlone && !isSpace && high.text !== '3' && facing.some((other) => other.length === 1 && other[0].length === 1 && isSquared(kids[other[0][0]]) && (lowOf(x) || lowOf(kids[other[0][0]])))) return 'beside';
  // G² = η² + Γ², and V² = U³ + KU + L
  const isRaised = (k) => (high.text !== '3' && isSquared(k)) || (textOf(k) !== high.text && /^[2-9]$/.test(textOf(k)) && isLetter(stem(k)) && !isOwn(k) && !isListed(k) && !known.firsts.has(stem(k).text) && !NUMBERS.test(stem(k).text));
  if (isAlone && facing.some((other) => other.length > 1 && other.some((t) => t.some((n) => isRaised(kids[n]))))) return 'beside';
  // ∑_{i≠j} A_{ij}²
  const below = kidsOf(lowOf(x));
  if (high.text === '2' && below.length > 0 && below.every(isLetter) && below.some((k) => sums?.has(k.text)) && !isCalled) return 'own';
  // L_x² / N_x
  const isOver = isSign(next, '/') || isSign(last, '/') || isInFraction;
  if (isOver && !isCalled && (lowOf(x) ? !/^[HKE]$/.test(plain(base)) : !isPlainCapital(base))) return 'own';
  if (isSpace || /^[HKE]$/.test(plain(base)) && lowOf(x) && isCalled) return '';
  // C_U² C_V² N, and ½ ρ 𝐔²
  const beside = own[term].filter((n) => kids[n] !== x);
  if (!isCalled && /^[24]$/.test(high.text) && beside.some((n) => isSquared(kids[n])) && (lowOf(x) || !isPlainCapital(base))) return 'beside';
  if (!isCalled && holdsNumber(beside) && (sides.length > 1 || others.length) && !isSign(last, '∘')) return 'own';
  // tr(H² G)
  return high.text === '2' && !isCalled && isSign(kids[own[term][0] - 1], '([') && /^(?:tr|Tr|trace)$/.test(kids[own[term][0] - 2]?.text || '') ? 'own' : '';
}

/** Whether what stands above is none that anything is raised to, whatever it stands above: signs alone, E^{−/+}, a range, [a, ∞), and 4D. */
function isNoExponent(x, text, above, known) {
  const base = stem(x.base);
  if ((/^[+−±∓/-]+$/.test(text) && above.every((k) => k.type === 'mo')) || /^[1-6]D$/.test(text)) return true;
  if (above.length > 3 && /^[[(]/.test(text) && /[\])]$/.test(text) && above.filter((k) => isSign(k, ',;')).length === 1 && above.some((k) => k.text === '∞')) return true;
  // P^{−ερ} where ε, ρ = ±
  if (plain(base) !== 'e' && above.every((k) => isSign(k, '+−-') || isLetter(stem(k))) && above.some(isLetter) && above.every((k) => isSign(k, '+−-') || known.signsAbove.has(stem(k).text))) return true;
  // about 12^0, a zero for the ring of a degree: nobody raises 12 to 0
  if (x.base.type === 'mn' && text === '0' && Number(x.base.text) > 10 && !/^10*$/.test(x.base.text)) return true;
  // the order of a derivative, (t u)^{(M+1)} beside u^{(M)}
  const order = /^\((\p{L})[+−-]\d\)$/u.exec(text)?.[1];
  return !!order && plain(base) !== 'e' && x.base.type !== 'mn' && [...(known.highsOf || [])].some(([, highs]) => highs.has(`(${order})`));
}
/**
 * Whether mathematics leaves nothing but a power: s^i over i!, s^{t−1} where s
 * is integrated over, x^n where x = e^{iφ}, a^β beside (a + b)^β, x^β of "the
 * exponent β", [v] = L T^{−1}.
 */
function isRaisedByNature(x, { kids, i, sums, facts }, above, text, known) {
  const base = stem(x.base);
  const isReckonedWith = (k) => k.type === 'mn' || k.type === 'mfrac' || isLetter(stem(k)) || isSign(k, '+−-/·⋅()');
  if (!kids || !above.every(isReckonedWith)) return false;
  const own = isLetter(base) ? familyOf(x) : '';
  if (isLetter(base) && !NUMBERS.test(base.text) && !known.firsts.has(base.text) && !known.vectors.has(base.text)) {
    const isSpace = isPlainCapital(base) && SPACES.test(plain(base));
    if (!isSpace && above.some((k) => isLetter(k) && facts.factorials.has(k.text)) && !(lowOf(x) && !isSmall(base))) return true;
    if (!lowOf(x) && facts.bound.has(base.text) && isSmall(base)) return true;
    if (isLetter(base) && known.rooted.has(markedFamilyOf(x))) return true;
    if (above.every((k) => k.type === 'mn' || isSign(k, '+−-/·⋅') || isLetter(k)) && above.some((k) => isLetter(k) && known.calledExponents.has(k.text) && !known.lows.has(k.text)) && !isSpace && plain(base) !== 'ℓ' && base.text !== 'ℓ') return true;
    if (facts.spread.has(`${own}^${text}`)) return true;
    // s_0^{K δ²}: a square above is reckoned with; G_m^{w²−m}(c) is the name of what has all these numbers
    if (above.length > 1 && !(isPlainCapital(base) && lowOf(x) && isSign(kids[i + 1], '(')) && above.some((k) => highOf(k)?.type === 'mn' && /^[2-9]$/.test(highOf(k).text) && !highOf(k).upper)) return true;
    // W_k² beside W_k^{−1}
    const highs = known.highsOf?.get(own);
    if (/^[2-9]$/.test(text) && highs?.has('−1') && !highs.has('0') && !highs.has('1') && !/^[HKECΩ]$/.test(plain(base)) && (lowOf(x) || !isSpace)) return true;
    // ∑_{N ≥ 0} g(N) s^N and ∑_{k=0}^∞ λ^k
    const last = above.length === 1 && isLetter(above[0]) ? above[0].text : '';
    if (last && isSmall(base) && !lowOf(x) && sums?.get(last) && (!isSmall(above[0]) || (/^[∑]$/.test(stem(kids[i - 1])?.text || kids[i - 1]?.base?.text || '') && !kids[i + 1]))) return true;
  }
  // [φ] = L² T^{−1}
  if (isLetter(base) && /^[LMTEQ]$/.test(plain(base)) && !lowOf(x) && isNumeral(highOf(x)) && isSign(kids[0], '[')) {
    const to = brackets(kids).to[0] ?? -1;
    if (to > 0 && to < 8 && isSign(kids[to + 1], '=') && i > to + 1 && kids.slice(to + 2).every((k) => (isLetter(stem(k)) && /^[LMTEQ]$/.test(plain(stem(k)))) || isSign(k, '.,·⋅/'))) return true;
  }
  // (mass)², (2 + w)^c, (μ ∘ σ)³ = μ³ ∘ σ³ and (∑_j I_j)² / ∑_j I_j²
  if ((signOf(x) || kidsOf(x.base).at(-1)?.text) === ')' && highOf(x).type !== 'mtext') {
    const from = brackets(kids).from[i] ?? -1;
    const held = from >= 0 && i - from < WIDEST ? kids.slice(from + 1, i) : kidsOf(x.base).slice(1, -1);
    if (/^[2-9]$/.test(text) && held.length && held.every((k) => k.type === 'mtext' || (k.type === 'mi' && /^\p{L}{3,}$/u.test(k.text)))) return true;
    if (/^\p{Ll}$/u.test(text) && !isLetter(stem(kids[from - 1])) && held.some((k) => k.type === 'mn') && held.some((k) => isSign(k, '+−-')) && !held.some((k) => isSign(k, ','))) return true;
    if (/^[2-9]$/.test(text) && held.length && !isLetter(stem(kids[from - 1])) && held.some((y) => holds(y, (z) => isLetter(z) && facts.digits.has(`${z.text}^${text}`)))) return true;
  }
  return false;
}

function reasonFor(x, place, known) {
  const { kids, i, sums, isInFraction } = place;
  const high = highOf(x);
  const above = kidsOf(high).filter((k) => !/^[\u2061-\u2064]$/.test(k.text || ''));
  if (!above.length) return '';
  place.isLabelled = true;
  const [base, first] = [stem(x.base), above[0]];
  // OPT_T^{p/(p+1)}
  if (base?.type === 'mi' && /^\p{L}{2,}$/u.test(base.text) && isOverItself(above)) return 'a letter over itself and more';
  const text = above.map((k) => plain(k)).join('');
  // c_1^{c_1}
  if (isLetter(base) && above.length === 1 && lowOf(x) && !highOf(first) && lowOf(first) && familyOf(first) === familyOf(x)) return 'against itself';
  if (isRelation(x, place)) return 'a relation';
  if (isNoExponent(x, text, above, known)) return '';
  // g^{ab} and g^{a_1 b_1} beside g^{ab} g_{bc}, also where another g is e^X and has powers
  if (isLetter(base) && plain(base) !== 'e' && known.contracted.has(base.text) && placesOf(x, highOf, lowOf).length === 2) return '';
  if (isRaisedByNature(x, place, above, text, known)) return 'by its nature';
  // j^3 beside j^{F,3}: the third in a list
  if (high.type === 'mn' && isLetter(base) && known.listedAbove?.has(`${base.text} ${text}`) && !isBesideNumber(kids || [], i)) return '';
  if (high.type === 'mn' && /^\d{2,}$/.test(text) && isLetter(base) && lowOf(x) && !NUMBERS.test(base.text) && known.layered?.has(base.text) && !isInFraction) return '';
  // Δ^{m−1}, a simplex of so many dimensions, whatever Δ is besides
  if (known.hasSimplices && plain(base) === 'Δ' && !lowOf(x) && /^[a-zA-Z](?:[+−-]\d)?$/.test(text)) return '';
  if (high.type === 'mn' && /^[2-9]$/.test(high.text) && (place.shownBy = isSquaredHere(x, place, known))) return 'a square by its place';
  // J_a^3 beside J_a^±, and b_0^3 beside b_{−1}^+: one of three
  if (text === '3' && isLetter(base) && (lowOf(x) || /^[JSTLIKστ]$/.test(plain(base))) && [...(known.highsOf || [])].some(([family, highs]) => family.startsWith(`${base.text} `) && ['+', '−', '±'].some((sign) => highs.has(sign))) && !isAmongPowers(x, place, known)) return '';
  // {u^0, u^2, …, u^{2k}}: members of a list, one of them with 0
  const isMember = (n) => [kids[n - 1], kids[n + 1]].every((k) => !k || isSign(k, ',;{}()[]')) && [kids[n - 1], kids[n + 1]].some((k) => isSign(k, ','));
  if (kids && kids.length < WIDEST && isLetter(base) && !isInFraction && isMember(i) && kids.some((k, n) => n !== i && isLetter(stem(k)) && highOf(k)?.text === '0' && familyOf(k) === familyOf(x) && isMember(n))) return '';
  // v^{1−s} beside v^0, v^1 and v^s: the other of two
  if (isLetter(base) && above.length === 3 && first.text === '1' && isSign(above[1], '−-') && isLetter(above[2]) && ['0', '1', plain(above[2])].every((one) => known.highsOf?.get(familyOf(x))?.has(one))) return '';
  // d^{3/2}_{1/2,−1/2} of a turned spin
  if (/^[dD]$/.test(plain(base) || '') && lowOf(x) && isNumeral(high) && above.some((k) => k.type === 'mfrac' || isSign(k, '/')) && kidsOf(lowOf(x)).some((k) => k.type === 'mfrac' || isSign(k, '/'))) return '';
  // m_π² and M_H², in a paper that weighs things
  if (known.hasMasses && /^[24]$/.test(high.text || '') && isLetter(base) && /^[mM]$/.test(plain(base)) && !/[\u{1d400}-\u{1d433}]/u.test(base.text) && !known.firsts.has(base.text)) return 'a square by its place';
  // O(Q⁵)
  if (high.type === 'mn' && /^[2-9]$/.test(high.text) && isLetter(base) && isSign(kids?.[i - 1], '(') && isSign(kids?.[i + 1], ')') && isOfOrder(kids, i) && !lowOf(nameAround(kids, i)) && !known.firsts.has(base.text)) return 'in an order';
  // \hat e^{α'}: a unit vector, and not the number
  if (plain(base) === 'e' && /^m(?:over|under)$/.test(x.base.type) && above.some((k) => isLetter(stem(k)))) return '';
  // k^{+s} of a knot; e^{+x} is a power
  if (isLetter(base) && plain(base) !== 'e' && above.length === 2 && isSign(first, '+') && isLetter(above[1])) return '';
  // ι_{2m+1}^{2m+3}, from one place to another
  if (isLetter(base) && lowOf(x) && [above, kidsOf(lowOf(x))].every((all) => all.length > 2 && isSign(all.at(-2), '+−-') && all.at(-1).type === 'mn' && all.some((k) => isLetter(k) && above.some((y) => y.text === k.text))) && text !== kidsOf(lowOf(x)).map((k) => plain(k)).join('')) return '';
  // W_q^{e/d} beside W_q^{enc}
  if (isLetter(base) && known.titled.has(base.text) && ((above.length === 3 && isLetter(first) && isSign(above[1], '/') && isLetter(above[2])) || (above.length === 1 && first.type === 'mfrac' && isLetter(first.top) && isLetter(first.bottom)))) return '';
  // NS^2(X)
  if (base?.type === 'mi' && !lowOf(x) && high.type === 'mn' && /^(?:NS|CH|NK|KH|HF|HM)$/.test(base.text) && isSign(kids?.[i + 1], '(')) return '';
  const isCounted = (k) => k.type === 'mn' || (isLetter(stem(k)) && known.numbers.has(stem(k).text) && !known.acts.has(stem(k).text));
  const isLoneLetter = above.length === 1 && isLetter(stem(first));
  // D^α f of a multi-index α, one place for each variable
  if (known.hasMultiIndices && isLoneLetter && /^[αβγδν]$/.test(plain(stem(first))) && /^[D∂]$/.test(plain(base) || base?.text || '')) return '';
  // b^{\hat Q}, b^{\hat Q_u} and, beside a b^{\hat q}, b^{\hat q²}: a coefficient of what the hat makes an operator
  if (isLetter(base) && isLoneLetter && isHatted(first) && plain(base) !== 'e' && (!isSmall(stem(first)) || known.hatted.has(base.text))) return '';
  // λ_c^{φ²}: that of the field φ²
  if (isLetter(base) && isLoneLetter && lowOf(x) && highOf(first) && /^[φϕψσχϑ]$/.test(plain(stem(first)))) return '';
  // ℚ_p^{nr} and ℚ_p^{ab}: its largest unramified and abelian extension
  if (lowOf(x) && /^[ℚKLFk]$/u.test(base?.text || '') && above.every(isLetter) && /^(?:nr|ur|ab|sep|cyc|alg)$/.test(text)) return '';
  // a_1^{−1} beside a_1^1, the modes −1 and 1: nobody writes the first power
  if (isLetter(base) && lowOf(x) && /^[−-]1$/.test(text) && known.firstOfFamily.has(familyOf(x))) return '';
  if (isLetter(base) && !lowOf(x) && high.type === 'mn' && known.degrees.has(base.text) && isSign(kids?.[i + 1], '(') && !heldBy(kids, i + 1).some((k) => isSign(k, '+−-'))) return '';
  // f^2(x) and f^{n+1} of f(f(x)) and f ∘ f: applied so often, and no power of its values
  if (isLetter(base) && !lowOf(x) && known.iterated.has(base.text) && text !== '−1' && !above.some((k) => k.type === 'mfrac' || isSign(k, '/'))) return '';
  // [a, b]_0^3: the numbers that leave 0 when divided by 3, or what is taken from 0 to 3
  if (isNumeral(lowOf(x)) && isNumeral(high) && (signOf(x) || kidsOf(x.base).at(-1)?.text) === ']') return '';
  // K^α L^{1−α}: what each has a share of
  if (kids && isLetter(base) && [-1, 1].some((d) => { const k = kids[i + d]; return isLetter(stem(k)) && (stem(k).text !== base.text || (lowOf(x) && familyOf(k) !== familyOf(x) && !SPACES.test(plain(base)))) && !!highOf(k) && areShares(above, kidsOf(highOf(k))); })) return 'shares of a product';
  // f(w)^{RU} and (xy)^{RU} beside w^{RU}, whatever R and U count elsewhere; f(w)^R only behind an f
  if (signOf(x) === ')' && kids && above.every(isPlainCapital)) {
    const from = brackets(kids).from[i] ?? -1;
    const inside = from >= 0 && i - from < WIDEST ? kids.slice(from + 1, i) : [];
    if (inside.length && inside.every((k) => isLetter(stem(k)) || isSign(k, ',')) && (above.length > 1 ? known.runsAbove?.has(text) : isLetter(stem(kids[from - 1])) && inside.some((k) => known.highsOf?.get(familyOf(k))?.has(text)))) return '';
  }
  // 𝔼²[X] is that of the mean
  if (high.type === 'mn' && text === '2' && !lowOf(x) && isMean(base) && isSign(kids?.[i + 1], '[')) return 'reckoned bracket';
  // A^{−T} and A^{−H} of a matrix, in a paper whose T is a number too: the inverse, turned
  if (isLetter(base) && !isSmall(base) && above.length === 2 && isSign(first, '−-') && /^[TH]$/.test(plain(above[1]))) return '';
  if (known.isEncoded && plain(base) === 'e') return '';
  if (above.length === 2 && isTwice(above)) return '';
  if (isLoneLetter && isLetter(first) && isLetter(base) && plain(base) !== 'e' && !NUMBERS.test(base.text) && (known.hasReplicas || !known.numbers.has(base.text)) && known.doubled.has(first.text) && plain(first) !== 'd') return '';
  // m^a and Q^{ab} of replicas
  if (known.hasReplicas && isLetter(base) && plain(base) !== 'e' && !NUMBERS.test(base.text) && above.every((k) => isLetter(k) && /^[a-cαβγσρ]$/.test(plain(k)))) return '';
  // "the component s³" of a spin, but not the components ν_q² and ν_m² of a sum; j³ beside j⁰, and p³ beside p^μ
  if (isLetter(base) && plain(base) !== 'e' && ((known.components.has(base.text) && (/^[013]$/.test(text) || (known.components.has(`${base.text}^${text}`) && (text !== '2' || ['0', '1', '3'].some((n) => known.components.has(`${base.text}^${n}`)))))) || (text === '3' && !isAmongPowers(x, place, known) && ((known.hasThird && /^[sSTtJjLlIKσΣτλWAB]$/.test(plain(base))) || (!known.numbers.has(base.text) && (known.fourVectors?.has(base.text) || (!lowOf(x) && known.highsOf?.get(familyOf(x))?.has('0')))))))) return '';
  // "the error e^t" and "the basis e^i": only where the paper calls it so, as e is the number in all others
  if (plain(base) === 'e' && !lowOf(x) && isLoneLetter && isLetter(first) && known.calledE.has(plain(first))) return '';
  // 𝔪^i and 𝔭^{n+1}; 𝔞^e and 𝔞^c are what an ideal is extended and contracted to
  if (known.hasIdeals && isLetter(base) && base.face === 'frak' && /^[abmnpqP]$/.test(plain(base)) && !/^(?:[ech]|ec|ce)$/.test(text) && above.every((k) => k.type === 'mn' || (isLetter(stem(k)) && isSmall(stem(k)) && !highOf(k)) || isSign(k, '+−-'))) return 'of an ideal';
  // σ^m of Pauli, beside χ and ψ, and σ^2 beside them
  if (known.isOfPauli && plain(base) === 'σ' && (isLoneLetter ? isLetter(first) && /^[abci-nμν]$/.test(plain(first)) : !lowOf(x) && /^[123]$/.test(text) && ['i', 'j', 'k', 'a', 'b', 'm', 'μ'].some((k) => known.highsOf?.get(familyOf(x))?.has(k)))) return '';
  // λ_i^8 of Gell-Mann, beside λ_i^a
  if (known.isOfGellMann && /^[λTt]$/.test(plain(base)) && /^[1-8]$/.test(text) && ['a', 'b', 'c'].some((k) => known.highsOf?.get(familyOf(x))?.has(k))) return '';
  // ω_{34}^2 of a connection ω^a_{bμ}
  if (isLetter(base) && /^[0-4]$/.test(text) && known.connections.has(base.text) && /^[0-4]{2}$/.test(kidsOf(lowOf(x)).map(plain).join(''))) return '';
  // {(e_k, f_k)}_{k=1, k≠r}^{2n}: up to where a family goes
  if (/^[)\]}⟩]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '') && kidsOf(lowOf(x)).some((k) => isSign(k, '=≠≤≥<>∈⩽⩾')) && !(text === '2' && isRaisedValue(kidsOf(lowOf(x))))) return '';
  // ⟨x⟩_π^f and the row [m]^n
  if (isLoneLetter && isLetter(first) && !/^[pqd]$/.test(plain(first)) && ((signOf(x) === '⟩' && !!lowOf(x)) || (signOf(x) === ']' && isOneIn(kids, i)))) return '';
  if (isLetter(base) && !NUMBERS.test(base.text) && known.defined.has(familyOf(x)) && (!isSign(first, '−-') || text === '−i') && !(first.type === 'mn' && isLetter(above[1])) && above.some((k) => isLetter(stem(k))) && above.every((k) => isLetter(stem(k)) || k.type === 'mn' || isSign(k, '+−-∗*()'))) { place.isLabelled = false; place.isDefined = true; return ''; }
  if (above.length > 1 && above.every((k) => isLetter(k) && known.composed.has(k.text))) return '';
  if (isLetter(base) && known.enumerated.has(familyOf(x)) && !isSign(first, '−-') && above.every((k) => isLetter(stem(k)) || k.type === 'mn' || isSign(k, '+−-∗*'))) return '';
  if (isLetter(base) && lowOf(x) && above.length === 2 && first.type === 'mn' && isLetter(above[1]) && (known.pairsBelowOf.get(text)?.size || 0) > 1 && !known.pairsBelowOf.get(text).has(base.text)) return '';
  // e^{txt} beside e^{pos}: what an encoder makes of each, but not e^{ikx}
  if (known.isOfWords && plain(base) === 'e' && above.length > 1 && above.every((k) => isLetter(k) && /^[a-z]$/.test(plain(k))) && (text[0] !== 'i' || /^i(?:d|n|mg|np|nt|tem)$/.test(text))) return '';
  // z^{+0.1}_{−0.2}: how far a value may be off
  if (isSign(first, '+') && above[1]?.type === 'mn' && isSign(kidsOf(lowOf(x))[0], '−-')) return '';
  if (isLetter(base) && isLoneLetter && /^[st]$/.test(text) && known.inPairs.has(familyOf(x))) { place.isLabelled = false; return ''; }
  if (isLetter(base) && isLoneLetter && /^[ep]$/.test(text) && known.isParted.has(familyOf(x))) return '';
  if (isLetter(base) && isLetter(first) && /^\p{Ll}(?:\+1)?$/u.test(text) && known.followsSteps(familyOf(x), text[0])) return '';
  // π^i and π^2, the policies of players
  if (plain(base) === 'π' && !lowOf(x) && text === '2' && ['i', 'j'].some((k) => known.wholeHighs?.get(familyOf(x))?.has(k))) return '';
  if (isLetter(base) && isLoneLetter && known.hasLayers && /^[ℓl]$/.test(text)) return '';
  // f^λ beside f_λ, where no r^{λ+1} shows λ to be an exponent
  if (isLetter(base) && isLoneLetter && isLetter(first) && /^\p{Script=Greek}$/u.test(text) && known.placed.has(`${base.text} ${first.text}`) && !known.inExponents.has(text)) return '';
  // 12^h 30^m 45^s
  if (base?.type === 'mn' && isLoneLetter && /^[hms]$/.test(text) && (known.hasClock || isOfClock(kids, i))) return '';
  // ζ_A^s beside ζ_A^+ and ζ_A^−, and z^j ∼ q
  if (isLetter(base) && isLoneLetter && isLetter(first) && plain(base) !== 'e' && (known.signsAbove.has(first.text) || known.drawn.has(`${base.text}^${first.text}`) || (/^[sσεϵ]$/.test(plain(first)) && ['+', '−'].every((sign) => known.highsOf?.get(familyOf(x))?.has(sign))))) return '';
  // O(k^2) and k^2 log(3k), whatever k^1 and k^i are
  if (isSmall(base) && high.type === 'mn' && !lowOf(x) && !/^[01]$/.test(text) && kids && (isOfOrder(kids, i) || (/^(?:log|ln|lg)$/.test(plain(stem(kids[i + 1]))) && kids.slice(i + 2, i + 6).some((k) => stem(k)?.text === base.text)))) return 'in an order';
  // σ_{xy}^{2D}, that of a layer
  if (isLetter(base) && lowOf(x) && above.length === 2 && /^[23]D$/.test(text)) return '';
  if (isLetter(base) && isNameWithNumber(x, base, above, known, place)) return null;
  // the L^{18/7} of a norm, called by itself beside such a word: a length has its root there
  if (known.isNearSpace && !isInFraction && isPlainCapital(base) && /^[CHLW]$/.test(plain(base)) && kids?.length === 1 && isNumeral(high) && high.type !== 'mn' && !isSign(first, '−-')) return '';
  // L^{1/2} of a lattice
  if (known.isNearLength && !isInFraction && plain(base) === 'L' && isPlainCapital(base) && !lowOf(x) && kids?.length === 1 && isNumeral(high) && !isSign(first, '−-') && above.some((k) => k.type === 'mfrac' || isSign(k, '/'))) return 'root';
  // ε^{ABC}
  if (isSmall(base) && !lowOf(x) && above.length > 2 && (above.every(isPlainCapital) || (/^[εϵ]$/.test(plain(base)) && above.every(isLetter)))) return '';
  // m^{2ω} beside m^ω: what belongs to twice the frequency
  if (above.length === 2 && above[0].type === 'mn' && isLetter(above[1]) && /^[ωΩ]$/.test(plain(above[1])) && isLetter(x.base) && !known.isRate && known.harmonics.has(x.base.text)) return '';
  const isName = isLetter(base) && plain(base) !== 'e' && !NUMBERS.test(base.text);
  // θ^a ∧ θ^b: the index of a frame
  if (isName && isLoneLetter && isLetter(first) && [kids[i - 1], kids[i + 1]].some((k) => isSign(k, '∧'))) return null;
  // ‖u‖_{H^{−1}(D)}: the order of a space
  if (place.isOfNorm && isLetter(base) && SPACES.test(plain(base))) return null;
  // a^{−i}: what all but the i-th do
  if (isName && above.length === 2 && isSign(first, '−-') && isLetter(above[1]) && /^[ijuv]$/.test(plain(above[1])) && known.lows.has(above[1].text) && !known.numbers.has(above[1].text)) return null;
  // r^π(s, a): the reward under a policy
  if (isName && isLoneLetter && isLetter(first) && /^\p{Script=Greek}$/u.test(plain(first)) && isSign(kids[i + 1], '(')) {
    const inside = kids.slice(i + 2, brackets(kids).to[i + 1] ?? i + 2);
    if (inside.length && inside.every((k) => isLetter(stem(k)) || isSign(k, ',;|∣'))) return null;
  }
  // 0^{II}: a Roman number
  if (/^(?:II|III|IV|VI|VII|VIII|IX)$/.test(text) && above.every((k) => /^\p{Lu}+$/u.test(plain(k)))) return null;
  if (lowOf(x) && isLetter(base) && high.type === 'mn' && /^[2-9]$/.test(text) && known.firstIn.has(familyOf(x)) && !known.numbers.has(base.text) && !isBesideNumber(kids, i)) return null;
  if (isName && /^[0-4]{2}$/.test(text) && known.paired.has(base.text)) return null;
  if (/^[)\]]$/.test(signOf(x) || '') && known.pairsBelow.has(text)) return null;
  // MeV² and GeV⁴, units
  if (base?.type === 'mi' && /^[kMGTPm]?eV$/.test(plain(base)) && isNumeral(high)) return 'unit';
  // ModCat³
  if (base?.type === 'mi' && /^\p{Lu}\p{Ll}+\p{Lu}\p{L}*$/u.test(plain(base)) && high.type === 'mn' && text !== '2') return null;
  // the twisted algebra ℂ^{α_M}[G]
  if (NUMBERS.test(base?.text || '') && isSign(kids?.[i + 1], '[') && isLoneLetter && !/^[a-zN]$/.test(plain(stem(first)))) return '';
  // 2^{\binom{j}{2}}
  if (above.length === 3 && above[1].type === 'mfrac' && !above[1].bar && isSign(first, '(') && (base?.type === 'mn' || isSmall(base))) return 'number above';
  // {}^{38}_{19}K, whose letter may stand behind the formula
  if ((!x.base || (x.base.type === 'mrow' && !x.base.kids.length)) && [high, lowOf(x)].every(isNumeral)) return '';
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
  // ℓ^1, a space and a norm
  if (isLetter(base) && text === '1' && /^[ℓℒ]$/.test(base.text)) return null;
  if (isLetter(base) && ((text === '1' && !known.shares.has(base.text)) || (place.isIndex && isNumeral(high) && (known.indices.has(base.text) || (kids.length > 2 && /^[α-ωϵϑϕ]$/.test(plain(base))))))) return null;
  // f^{abc} A^b B^c: summed over, each a place
  if (isLetter(base) && isLoneLetter && isLetter(first) && placesAbove(kids).has(first.text)) return null;
  if (isLetter(base) && known.placed.has(base.text) && (isLoneLetter || high.type === 'mn')) return null;
  if (isLetter(base) && isLoneLetter && known.sequences.has(`${base.text} ${first.text}`)) return null;
  // λ^k and λ^{k+1} beside x^k in the pair (x^k, λ^k): the k-th of both
  if (isLetter(base) && isLetter(first) && known.steps?.has(`${base.text} ${first.text}`) && (isLoneLetter || (above.length === 3 && isSign(above[1], '+−-') && above[2].type === 'mn'))) return null;
  // R^q f_∗ and L^i f^∗: the q-th derived functor
  if (isLetter(base) && /^[RL]$/.test(plain(base)) && isLetter(first) && kids?.[i + 1] && [lowOf(kids[i + 1]), highOf(kids[i + 1])].some((y) => isSign(y, '∗*⋆!'))) return null;
  if (isLetter(base) && (known.levels.has(base.text) || (known.counted.has(base.text) && !isNumeral(high)))) return '';
  // O(e^{d−1} k^d), whatever e_i is
  if (plain(base) === 'e' && !lowOf(x) && above.length > 1 && isOfOrder(kids, i)) return 'e';
  if (isLoneLetter && plain(base) === 'e' && known.basis.has(plain(first))) return '';
  if (known.hasLevels && text === '−1' && (isLetter(base) ? !isSmall(base) : holds({ kids: kids.slice(Math.max(0, (brackets(kids).from[i] ?? i) + 1), i) }, (y) => isLetter(stem(y)) && !isSmall(stem(y)) && /^−1$/.test(kidsOf(highOf(y)).map((k) => k.text).join(''))))) return '';
  // 1_3^{−1} t_5^{−1}: beside a number with an index t is one more part of the symbol
  if (isInSymbol(kids, i, known.isOnGenera) || (isSmall(base) && lowOf(x) && isNumeral(high) && [kids[i - 1], kids[i + 1]].some((k) => /^msub(sup)?$/.test(k?.type) && k.base.type === 'mn'))) return '';
  // f ³Σ_u⁺, the state of a molecule with its multiplicity, and ₃Li⁶, an isotope with its number behind
  if (isNumeral(high) && !lowOf(x) && kids && /^[1-9]$/.test(text) && isLetter(base) && /^[ΣΠΔΦ]$/.test(plain(stem(kids[i + 1]))) && isSign(highOf(kids[i + 1]), '+−-') && lowOf(kids[i + 1])) return null;
  if (isNumeral(high) && base?.upright && kids && kids[i - 1]?.type === 'msub' && !plain(kids[i - 1].base) && lowOf(kids[i - 1])?.type === 'mn' && /^[A-Z][a-z]?$/.test(plain(base))) return null;
  if (isLetter(base) && isNumeral(high) && high.type !== 'mn' && isOfDegree(x, kids, i)) return '';
  if (isLetter(base) && isLoneLetter && !lowOf(x) && known.orders.has(`${base.text}^${text}`)) return 'in an order';
  // what the rules above have for a label stays one; what comes now only fails to show a power (raised.js)
  place.isLabelled = false;
  const byForm = kids && reasonByForm(x, above, place, known);
  if (byForm) return byForm;
  // ω_{ab} θ^b: the b stands below something in the same formula
  if (isName && isLoneLetter && isLetter(first) && /^[a-dijμνρσκλ]$/.test(plain(first)) && place.lows?.has(first.text) && !kidsOf(lowOf(x)).some((k) => k.text === first.text)) return null;
  // 188.4^{193}, a second result above the first: a table whose caption says so has no power of a number, and nobody raises a measured one so high
  const measured = base?.type === 'munder' && base.accent ? base.base : base;
  if (measured?.type === 'mn' && above.length === 1 && /^\d+(?:\.\d+)?$/.test(text) && (known.results.has(x) ? measured.text !== '10' : /^\d+\.\d+$/.test(measured.text) && Math.log10(Number(measured.text)) * Number(text) > 15)) return null;
  // (m_t)^i in a paper that numbers its components above, y^i and λ^i: that of a letter in brackets is one too
  if (isLoneLetter && /^[ijab]$/.test(plain(first)) && /^[)\]]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '') && numbersComponents(plain(first), known) && holdsLetter(x, place)) return null;
  // ε^{#{v ∈ D}}
  if (isSmall(base) && !lowOf(x) && above.length > 1 && first.text === '#') return 'a number of things above';
  // ad_x^k: applied k times
  if (stem(x.base)?.text === 'ad' && isReckoned) return 'applied';
  // w^{−1/2} beside w^{1/2}
  if (isLetter(base) && isNumeral(high) && isSign(first, '−-') && known.halves.has(base.text) && !SPACES.test(plain(base)) && above.some((k) => k.type === 'mfrac' || isSign(k, '/'))) return 'a fraction above';
  // L² behind "scales as", "is of the order of" and ∝
  if (isLetter(base) && base.text !== 'ℓ' && kids.slice(Math.max(0, i - 6), i).some((k) => isSign(k, '∝') || /^(?:scales as|is of the order of)$/.test(k.said || '')) && !(isLoneLetter && /^[ij]$/.test(plain(first)))) return 'scale';
  // divisors of degree 0, levels and initial values; w^0 may be one of w as well, whatever has squares, where no w^0 = 1 is written
  if (text === '0' && base?.type !== 'mn' && plain(base) !== 'e') return isLetter(base) && !NUMBERS.test(base.text) && known.ofOne.has(base.text) && !standsForSpace(x, place) ? 'zeroth' : '';
  // the 1_{−3}^{−1} of a genus, ⊢^0 and NC^{2+}
  if (base?.type === 'mn' && lowOf(x)) return '';
  if (base?.type === 'mo' && !/^[!)\]}|∣‖∥⦀⌋⌉⟩]$/.test(base.text)) return '';
  // d^c beside d
  if (isLetter(base) && plain(base) === 'd' && text === 'c') { place.isLabelled = true; return ''; }
  // A³ = −A, J² = −I and T² = 1: nothing else stands there; H² = 0 is a space
  if (isLetter(base) && high.type === 'mn' && high.text !== '1' && high.text !== '0' && (!lowOf(x) || (isLetter(lowOf(x)) && !SPACES.test(plain(base)))) && isAgainstItself(kids, i, base)) return 'against itself';
  if (isLetter(base) && isNumeral(high) && !lowOf(x) && known.constants.has(base.text) && !(isSign(kids[i + 1], '([') && !(kids[i - 1]?.type === 'mn' || kids[i + 2]?.type === 'mn'))) return 'constant';
  // ω^n of a Kähler form ω
  if (isLetter(base) && known.volumes.has(base.text) && !lowOf(x) && above.every((k) => isCounted(k) || isSmall(k) || isSign(k, '+−-'))) return 'volume';
  // m_0^{r+1−θ}, not a_i^{t+τ−1} beside a_i^t nor P_{n+1}^{n+m+1}, x_s^{−a} and x_s^{θ_1}, whose θ_1 is an exponent elsewhere
  if (isLetter(base) && lowOf(x) && above.every((k) => k.type === 'mn' || k.type === 'mfrac' || isSign(k, '+−-/·⋅') || isSmall(stem(k)))) {
    // a_i^{t+τ−1} is that of a time, ℙ_{n+1}^{n+m+1} a map from one place to another
    if (text !== '−1' && above.length > 2 && !/^[ℂℍℕℙℚℝℤ𝔸-𝕐]$/u.test(base.text) && base.face !== 'bb' && !above.some((k) => isLetter(k) && (known.alone.has(`${familyOf(x)}^${k.text}`) || kidsOf(lowOf(x)).some((y) => y.text === k.text))) && !/[μν]/.test(text) && !/^t[+−]τ/.test(text) && !isNumeral(high) && !(isPlainCapital(base) && (known.families.has(familyOf(x)) || (SPACES.test(plain(base)) && !known.numbers.has(base.text) && above.at(-1).type === 'mn' && isSign(above.at(-2), '/')))) && (above.filter((k) => isSign(k, '+−-')).length > 1 || above.some((k) => k.type === 'mfrac' || isSign(k, '/')))) return 'reckoned with an index';
    if (known.shown.has(`${familyOf(x)}^${text}`) && !standsForSpace(x, place)) return 'shown elsewhere';
  }
  if (isLetter(base) && above.length === 1 && first.type === 'msub' && known.indexedExponents.has(indexedName(first)) && !known.vectors.has(base.text) && !SPACES.test(plain(base)) && !standsForSpace(x, place)) return 'an indexed exponent';
  // and W_p(μ, ν)^p
  if (isLoneLetter && !lowOf(x) && signOf(x) === ')') { const of = kids[(brackets(kids).from[i] ?? 0) - 1]; if (/^W$/.test(plain(stem(of))) && !highOf(of) && text === 'p' && kidsOf(lowOf(of)).map((k) => plain(k)).join('') === text) return 'distance'; }
  // the distance 𝒜𝒲₂² of two laws, and 𝒲_p^p
  if (lowOf(x) && above.length === 1 && kidsOf(lowOf(x)).map((k) => plain(k)).join('') === text && /^(2|p)$/.test(text) && /W$/.test(kidsOf(base).map((k) => plain(k)).join(''))) return 'distance';
  // a name of several letters, typed as one; {Δχ}² and {dΩ}² are squares
  if (base?.type === 'mrow' && kidsOf(base).every(isLetter) && !(kidsOf(base).length === 2 && /^[Δ∆δd∂]$/.test(plain(kidsOf(base)[0])))) return '';
  if (above.length > 1 && isSign(above.at(-1), '+−-') && base?.type !== 'mn') return '';
  // BRCA1^{−/−}
  if (above.every((k) => isSign(k, '+−-±/'))) return '';
  // 12^a and 5^2 of a table, a value and the letter or number of its note: by itself, where another has a 1, or a letter behind two digits
  if (base?.type === 'mn' && kids?.length === 1 && !place.isAbove && !isInFraction && !/^(?:10|[1-9])$/.test(base.text) && above.every((k) => isLetter(k) && /^[a-e]$/.test(plain(k)))) return '';
  if (base?.type === 'mn' && base.text !== '10' && kids?.length === 1 && !place.isAbove && !isInFraction && known.hasNotes && /^[2-9]$/.test(text)) return '';
  // 0^k and 1^λ are words of so many zeros and ones: as powers they would be 0 and 1
  if (base?.type === 'mn' && /^[01]$/.test(base.text) && isLetter(stem(first)) && !(kids?.[i - 1]?.type === 'mn')) return '';
  if (base?.type === 'mn' && (place.isIndex || (known.hasPartitions && !place.isAbove)) && isOfPartition(kids, i)) return '';
  if (base?.type === 'mn') return 'number';
  // e^s beside A^s, T^s and C^s: the paper has e with nothing else above it, and s is a label
  if (plain(base) === 'e' && !lowOf(x) && isLoneLetter && known.aboveE.size === 1 && [...known.labels].filter((l) => l.endsWith(` ${first.text}`) && !l.startsWith(base.text)).length > 3) return null;
  // v_i e^i, a vector and its basis
  if (plain(base) === 'e' && !lowOf(x) && isLoneLetter && /^[ijkμν]$/.test(plain(first)) && kidsOf(lowOf(kids?.[i - 1])).some((k) => k.text === first.text)) return null;
  if (plain(base) === 'e' && !lowOf(x)) return 'e';
  if (base?.type === 'mo' && base.text === '!') return 'factorial';
  // C^{[t−1]}, the step before, and φ^{𝟏}, a direction
  if (isSign(first, '[') && brackets(above).to[0] === above.length - 1) return '';
  if (above.some((k) => k.type === 'mn' && /[\u{1d7ce}-\u{1d7d7}]/u.test(k.text)) && isLetter(base) && /^[A-Za-zα-ωΑ-Ω]$/.test(plain(base)) && base.text === plain(base)) return '';
  if (signOf(x) && brackets(kids).from[i] > 0 && /^(Hom|End|Der|Ext|Tor|Map|gr)$/.test(stem(kids[brackets(kids).from[i] - 1])?.text || '')) { place.isLabelled = true; return ''; }
  if (isLetter(base) && known.algebras.has(base.text)) { place.isLabelled = true; return ''; }
  // the inverse, of a number, a map or a set
  if (/^[−-]1$/.test(text)) return 'inverse';
  if (/^m(frac|sqrt)$/.test(base?.type) || base?.type === 'mroot') return 'fraction';
  const isWord = above.some((k) => k.type === 'mtext' || (k.type === 'mi' && k.text.length > 1 && !k.operator && !LOGS.test(k.text) && !isLetter(k)));
  // q^{maj(T)}
  if (first?.type === 'mi' && first.text.length > 1 && isSign(above[1], '(') && isSmall(base) && !lowOf(x) && (/^[qt]$/.test(plain(base)) || known.numbers.has(base.text) || known.squares.has(base.text))) return 'counted';
  // n^{O(1)}
  if (/^[OoΩΘω𝒪]$/u.test(plain(stem(first))) && isSign(above[1], '(') && brackets(above).to[1] === above.length - 1 && isLetter(base) && !SPACES.test(plain(base)) && !lowOf(x)) return 'order';
  // λ^{ml(π)}
  if (above.some((k, n) => k.type === 'mi' && k.text.length > 1 && k.upright && !LOGS.test(k.text) && !known.wordsAbove.has(k.text) && isSign(above[n + 1], '(')) && isSmall(base) && !lowOf(x) && !known.named.has(base.text)) return 'function above';
  // f^∂ and [X]^◇: a sign is no number
  if (isWord || (first.type === 'mo' && first.text !== '((' && (above.length === 1 || !isSign(first, '+−-±([|∣{⌊⌈')))) return '';
  // ⟨v⟩^s beside ⟨v⟩^{−2}
  // ⟨k_n⟩^n beside L^n and K^n, the n-th of a series of groups
  if (signOf(x) === '⟩' && isLoneLetter && [...known.labels].filter((l) => l.endsWith(` ${first.text}`)).length > 1) return '';
  if (signOf(x) === '⟩' && known.hasBrackets && isSmall(first) && !/^[ijkμν]$/.test(plain(first)) && above.every((k) => k.type === 'mn' || k.type === 'mfrac' || isSmall(k) || isSign(k, '+−-/'))) return 'size';
  // |G|^{O(1)}
  if (/^[|∣]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '') && /^[OoΩΘω𝒪]$/u.test(plain(stem(first))) && isSign(above[1], '(') && brackets(above).to[1] === above.length - 1) return 'order';
  if (/^[|∣‖∥⦀⌋⌉⟩]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '')) return isSign(first, '(<>≤≥') || (isNameOfSpace(first) && (!isCounted(first) || isPrimed(first))) || (signOf(x) === '⟩' && !isNumeral(high) && !(known.hasBrackets && isReckoned)) ? '' : 'size';
  if (base?.type === 'mi' && base.text.length > 1 && LOGS.test(base.text)) return 'function';
  if (/^m(i|text)$/.test(base?.type || '') && high.type === 'mn' && known.firstOfName.has(base.text.trim())) return '';
  if ((base?.type === 'mi' || base?.type === 'mtext') && isNumeral(high) && ((base.upright && UNITS.test(base.text.trim()) && (kids?.[i - 1]?.type === 'mn' || kids?.[i - 1]?.upright || i === 0)) || (!lowOf(x) && /^\p{L}{2,}$/u.test(base.text.trim())))) return 'unit';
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
    // u^2 beside u^1: nobody writes the first power, but for that of a share, p^1(1 − p)^2; s^2 + u^2 and 2p^2 + 1 are squares all the same
    const isOtherSquare = (y) => y?.type === 'msup' && isLetter(y.base) && highOf(y).text === high.text && !known.numbered.has(familyOf(y)) && !known.counts.has(familyOf(y));
    const isInPolynomial = kids[i - 1]?.type === 'mn' && [i - 2, i + 1].some((n) => isSign(kids[n], '+−-') && kids[n + (n < i ? -1 : 1)]?.type === 'mn');
    const isSecond = high.type === 'mn' && known.numbered.has(familyOf(x)) && !known.numbers.has(base.text) && !isInPolynomial && !known.shares.has(base.text) && !isOfOrder(kids, i) && ![-1, 1].some((d) => isSign(kids[i + d], '+−-') && isOtherSquare(kids[i + 2 * d]));
    // g_t^i beside g_{t'}^1, and g_{t'}^{|S|}, the last of them
    if (isSmall(base) && lowOf(x) && ((isLoneLetter && known.numberedBy.has(`${base.text} ${text}`)) || (above.length === 3 && known.counts.has(familyOf(x)) && isInBars(1)))) { place.isLabelled = true; return ''; }
    if (/^\p{Ll}$/u.test(plain(base)) && above.length > 2 && above.every((_, n) => isInBars(n) || isSign(above[n], '|∣'))) return 'size above';
    if (plain(base) === 'i' && above.length > 1) return 'imaginary unit';
    if (NUMBERS.test(base.text)) return !/^[−-]/.test(text) && above.every((k, n) => isInBars(n) || !(isLetter(stem(k)) && known.sets.has(stem(k).text) && !known.numbers.has(stem(k).text))) && !(isLetter(first) && first.text === 'c') ? 'numbers' : '';
    if (isSmall(base)) {
      // τ^2 beside τ^1 and τ^r
      if (high.type === 'mn' && (known.counts.has(familyOf(x)) || isSecond)) { place.isLabelled = true; return ''; }
      if (isNumeral(high)) return known.rows.has(base.text) && !known.shares.has(base.text) && !lowOf(x) && high.type === 'mn' && !isCountedWith(x, { kids, i, isInFraction, known }) && !isOfOrder(kids, i) ? '' : 'square';
      if (known.named.has(base.text)) return '';
      if (known.derived.has(base.text)) return 'derived';
      // v^κ(T) is a function with its parameter
      const isCall = isLetter(base) && above.length === 1 && isLetter(first) && isSign(kids[i + 1], '(') && isLetter(kids[i + 2]) && isSign(kids[i + 3], ')');
      if (!isCall && hasExponent(x, above, known)) return lowOf(x) ? 'an exponent elsewhere, with an index' : 'an exponent elsewhere';
      if (!isCall && known.raised.has(base.text) && !lowOf(x) && above.every((k) => (isCounted(k) || isSmall(stem(k)) || k.type === 'mfrac' || isSign(k, '+−-±·⋅×/()[]⟨⟩,|∣')) && !/^[μν]$/.test(plain(stem(k))))) return 'raised elsewhere';
      const isPlainNumber = (known.numbers.has(base.text) || known.squares.has(base.text)) && !known.vectors.has(base.text);
      // ∑_s π^s d^s: what each has, and no series
      if (isLoneLetter && sums.has(first.text) && !/^[i-r]$/.test(plain(first)) && kids.some((k) => k !== x && isLetter(k.base) && highOf(k)?.text === first.text && k.base.text !== base.text)) return '';
      if (isReckoned && isPlainNumber && !(isLoneLetter && /^[ij]$/.test(plain(first)))) return 'counted';
      // x^{−τ}, x^{a/b}, ζ^{d·v} and q^{n²}: nothing is numbered so
      if (above.length > 1 && (isSign(first, '−-') || above.some((k, n) => isSign(k, '/·⋅') && isOutside(n)))) return 'reckoned';
      if (isTower) return 'reckoned';
      // n^{r+o(1)}: whatever r is, it is reckoned with
      if (isPlainNumber && above.some((k, n) => k.type === 'mfrac' || isSign(k, '/·⋅') || (isSign(k, '+−-') && k !== above.at(-1))) && !above.some((k) => isLetter(stem(k)) && !isSmall(stem(k)) && known.sets.has(stem(k).text)) && !/^\p{L}[+−-]\d$/u.test(text)) return 'reckoned';
      if (isReckoned && above.length > 1 && !above.some((k) => isSign(k, '[(') || k.type === 'mi' && k.text.length > 1) && !/^\p{L}[+−-]\d$/u.test(text)) return 'reckoned';
      // ∑ a_k x^k and ∑ from 0 on; ∑ xⁱ yᵢ goes over places
      // β^t π_j^t, the discount and what player j gets in round t: the one with an index is counted
      if (lowOf(x) && /^[tτk]$/.test(plain(stem(first)))) return '';
      // ∑ n q^n: what counts and is reckoned with is a number
      return isBySum && (isPlainNumber || (isLetter(kids[i - 1]) && kids[i - 1].text === stem(first).text) || sums.get(stem(first).text) || holds(lowOf(kids[i - 1]), (y) => y.text === stem(first).text && !/^[ij]$/.test(plain(y)))) ? 'series' : '';
    }
    // 𝐱²
    if (/^\p{Ll}$/u.test(plain(base)) && high.type === 'mn') return known.counts.has(familyOf(x)) || isSecond ? '' : 'square';
    if (isPlainCapital(base)) {
      const isNumber = known.numbers.has(base.text) && !known.sets.has(base.text);
      if (isNumber && isReckoned) return 'counted';
      if (known.raised.has(base.text) && !lowOf(x) && !known.labels.has(`${base.text} ${first.text}`) && above.every((k) => isCounted(k) || k.type === 'mfrac' || isSign(k, '+−-±·⋅×/()'))) return 'raised elsewhere';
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
  // RMSE_x², but not Eis²_Br, whose 2 is its weight
  if (!/^[)\]}]$/.test(close || '')) return isNumeral(high) && base && !(lowOf(x) && /^\p{L}{2,}$/u.test(base.text || '') && !LOGS.test(base.text) && isNumberedName(base.text, kids?.[i + 1], isInFraction || [kids?.[i - 1], kids?.[i + 1]].some((k) => isSign(k, '/')), known)) && !/[ℝℂℚℤℕ\u{1d538}-\u{1d550}\u2190-\u21ff]|^(\p{L}(?<![A-Za-z]))$/u.test(base.text || '') ? 'other' : '';
  if (isLoneLetter && known.marks.has(plain(first))) return '';
  let held = kidsOf(x.base).slice(1, -1);
  let name = kids?.[i - 1];
  if (signOf(x)) { const from = brackets(kids).from[i]; if (from < 0) return isNumeral(high) ? 'torn' : ''; held = kids.slice(from + 1, Math.min(i, from + WIDEST)); name = kids[from - 1]; }
  // (V^+)^0, (V^+)^1 and (V^+)^2 are parts of V, and so are those of a part, ((V^+)^0)^i: nobody writes the first power of what a bracket holds
  if (close === ')' && isPartOfCapital(held) && (first.text === '1' || known.parts.has(partName(held)) || (isSmall(first) && known.parted.has(stem(held[0]).text)) || (signOf(held.at(-1)) === ')' && /^[01]$/.test(highOf(held.at(-1))?.text || ''))) && above.length === 1) return '';
  // {0, 1}^n and [0, 1]^d
  if (/^[\]}]$/.test(close) && held.some((k) => isSign(k, ',…⋯')) && !holds(high, (y) => isLetter(y) && known.sets.has(y.text))) return 'product';
  if (isTower && held.some((k) => isSign(k, '+−-'))) return 'reckoned bracket';
  if (known.sets.has(stem(first)?.text) && !isCounted(first)) return '';
  // a conjugate, and the determinant of a matrix
  if (isNumeral(high) && name?.type === 'mi' && (LOGS.test(name.text) || /^(Pf|pf|per|perm|disc|vol|Vol|area|length|card)$/.test(name.text))) return 'bracket';
  const isOfNumber = (k) => (k.type === 'mover' && isAccented(k) && kidsOf(k.base).length > 0 && kidsOf(k.base).every((y) => isSmall(stem(y)))) || k.type === 'mn' || k.type === 'mfrac' || k.type === 'msqrt' || isSmall(stem(k)) || (isLetter(stem(k)) && known.numbers.has(stem(k).text)) || (k.type === 'mi' && LOGS.test(k.text)) || isSign(k, '|∣‖∥⦀∑∫⟨⟩');
  // (𝔽_q^×)², (g ∘ h)² = 0 and (vv^*)^{j_1}
  if (high.type === 'mn' && held.length === 1 && NUMBERS.test(stem(held[0])?.text || '') && /^[×∗*]$/.test(plain(highOf(held[0])))) return 'product';
  if (signOf(x) && high.type === 'mn' && isAgainstItself(kids, i, base, brackets(kids).from[i])) return 'against itself';
  if (held.length === 2 && isSmall(stem(held[0])) && stem(held[1])?.text === stem(held[0]).text && held.filter((k) => /^[∗*]$/.test(plain(highOf(k)))).length === 1 && above.length === 1 && isSmall(stem(first)) && !/^[*∗]$/.test(plain(first))) return 'reckoned bracket';
  const isSum = held.some((k) => k.type === 'mn' || k.type === 'mfrac' || isSign(k, '+−-±'));
  const isFunction = isSmall(stem(name)) || (name?.type === 'mi' && /^\p{L}{2,}$/u.test(name.text) && name.upright && !!signOf(x) && !held.every((k) => isPlainCapital(stem(k)) || isSign(k, ',')));
  // V[k]^n, the degree n of what is shifted; Hom(V, W)^k and Der(A)^{−1}
  if (signOf(x) === ']' && isPlainCapital(stem(name)) && !/^[EPK]$/.test(plain(stem(name))) && held.length === 1 && (/^[nkpqm]$/.test(plain(held[0])) || held[0].type === 'mn') && !isNumeral(high)) return '';
  if (held.length > 0 && held.every((k) => isNumeral(k) || isSign(k, '+−-./') || (SCRIPTED.test(k.type) && stem(k)?.type === 'mn' && !lowOf(k)))) return 'number';
  // (…)^{1/2}: half of a set there is not
  if (above.some((k, n) => k.type === 'mfrac' || (isSign(k, '/') && isOutside(n)))) return 'root';
  // the part (f)^k: V → W
  if (isLoneLetter && close === ')' && isSign(kids?.[i + 1], ':') && (!kids[i + 2] || kids.slice(i + 2, i + WIDEST).some((k) => isSign(k, '→⟶'))) && !/^m(n|frac)$/.test(held[0]?.type)) return '';
  // R(T)^W, what a group leaves as it is
  if (signOf(x) && isLoneLetter && isPlainCapital(stem(first)) && isPlainCapital(stem(name)) && !/^[NMKLDTR]$/.test(plain(stem(first)))) return '';
  // 𝔼[X]^N, F(x)^N and N(u)^{−iτ}
  // (k + p)^μ has places
  if (isLoneLetter && /^[μνρσ]$/.test(plain(first)) && !isCounted(first) && !held.some((k) => /^m(n|frac)$/.test(k.type) || isSign(k, '/'))) return '';
  const isAnyNumber = (k) => isCounted(k) || isSign(k, '+−-') || ((isSmall(stem(k)) || isPlainCapital(stem(k))) && !known.acts.has(stem(k).text) && !known.sets.has(stem(k).text));
  if (signOf(x) && (isMean(stem(name)) || /^([PFℙ]|Pr)$/u.test(name?.text || '')) && above.every(isAnyNumber)) return 'reckoned bracket';
  if (signOf(x) && isLetter(name) && !SPACES.test(plain(name)) && above.length > 1 && isSign(first, '−-')) return 'reckoned bracket';
  // (AB)^n of matrices
  if (isLoneLetter && isCounted(first) && /^[nkmN]$/.test(plain(first)) && !(isLetter(stem(name)) && signOf(x)) && held.length > 1) return 'reckoned bracket';
  // (𝔼[X])²: a mean is a number
  if (isNumeral(high) && isMean(stem(held[0])) && (/^[([]/.test(signOf(held[1]) || '') || plain(stem(held[0])) !== 'E')) return 'reckoned bracket';
  // (AB)², (X × Y)² and H(X)²
  if (!isSum && !isFunction && !held.some((k) => isOfNumber(k) || isSign(k, '∂∇'))) return isNumeral(high) && !(isLetter(stem(name)) && signOf(x)) && isCountedWith(x, { kids: kids || [x], i, isInFraction }) ? 'in a sum' : '';
  // (∑_x a_x)^p beside |a|^p
  if (isLoneLetter && known.exponents.has(first.text) && /^[pqr]$/.test(plain(first)) && held.some(sumOf)) return 'reckoned bracket';
  if (held.some((k) => isSign(k, '⊗⊕∩∪∖∘⋊')) || (held.length === 1 && /^[·⋅∙−-]$/.test(held[0].text || ''))) return '';
  if (isNumeral(high)) return 'bracket';
  // (1 + z)^m, whatever m is
  if ((isSum || held.some((k) => isSign(k, '/')) || isFunction) && above.every(isAnyNumber)) return 'reckoned bracket';
  if (!isReckoned) return '';
  return !isLoneLetter || isSum || isFunction || held.every((k) => !isLetter(stem(k)) || known.numbers.has(stem(k).text)) ? 'reckoned bracket' : '';
}

/** A capital by itself above something, X^G: a group, a label or another set more often than a number. */
const isUnderCapital = ({ high }) => { const above = kidsOf(high); return above.length === 1 && isLetter(stem(above[0])) && /^\p{Lu}$/u.test(plain(stem(above[0]))); };
/** What is raised to such a one all the same: numbers, e, ℝ and its like, bars, {0, 1}, 1 − p, and brackets where the letter counts something elsewhere; and what its row alone shows to be a power. */
function mayTakeCapital({ x, high, place, reason }, known) {
  const base = stem(x.base);
  if (/^(?:in an order|polynomial)$/.test(reason || '')) return true;
  // 1^ℳ, the one of a model
  if (base?.type === 'mn' && /^[01]$/.test(base.text)) return false;
  if (base?.type === 'mn' || plain(base) === 'e' || NUMBERS.test(base?.text || '') || (/^[RZCQFN]$/.test(plain(base)) && /^(?:bf|bb)$/.test(base.face || ''))) return true;
  const end = signOf(x) || kidsOf(x.base).at(-1)?.text || '';
  if (/^[|∣‖∥⦀⌋⌉]$/.test(end)) return true;
  if (!/^[)\]}]$/.test(end)) return false;
  if (!holdsLetter(x, place)) return true;
  if (end !== ')') return false;
  // (1 − p)^N and (n/2)^N are of numbers
  const from = place.kids ? brackets(place.kids).from[place.i] ?? -1 : -1;
  const held = kidsOf(x.base).length > 1 ? kidsOf(x.base).slice(1, -1) : from >= 0 ? place.kids.slice(from + 1, place.i) : [];
  return known.numbers.has(stem(kidsOf(high)[0]).text) || (held.some((k) => k.type === 'mn') && held.some((k) => isSign(k, '+−-/')) && !held.some((k) => isSign(k, ',;'))) || ((held.some((k) => isSign(k, '/')) || held.some((k) => k.type === 'mfrac')) && !held.some((k) => holds(k, (y) => isLetter(y) && !isSmall(y)) || isSign(k, ',;')));
}

/** Tells the powers of a formula nothing speaks for by their place; whether any changed. With `find` that one only gets each with its reason. */
function weighPowers(tree, known, find) {
  let isTold = false;
  const visit = (x, sums, { isInFraction = false, isOfNorm = false, isAbove = false, isIndex = false } = {}) => {
    const kids = x.kids ? flat(x.kids) : null;
    let own = sums;
    // ∑ over ℓ ∈ 𝓛 of φ^ℓ goes over things, and each has its φ
    const isOfThings = (of) => isSign(of[1], '∈') && isLetter(stem(of[2])) && !isSmall(stem(of[2])) && !/^[ijkmnpqrsd]$/.test(plain(of[0]));
    for (const k of kids || []) if (sumOf(k)) { const of = kidsOf(startOf(k)); if (isLetter(of[0]) && (of.length === 1 || !isSign(of[1], ',')) && !isOfThings(of)) own = new Map([...own, [of[0].text, of[2]?.text === '0' && isSign(of[1], '=≥')]]); }
    (kids || (SCRIPTED.test(x.type) ? [x] : [])).forEach((k, i) => weighOne(k, { kids: kids || [x], i, sums: own, isInFraction, isOfNorm, isAbove, isIndex: isIndex && !!kids && [kids[i - 1], kids[i + 1]].every((y) => !y || isSign(y, ',')) }));
    for (const y of partsOf(x)) {
      const within = kids ? {} : { isInFraction: isFraction(x), isAbove: y === highOf(x), isIndex: y === lowOf(x), isOfNorm: y === lowOf(x) && /^[|∣‖∥⦀]$/.test(signOf(x) || kidsOf(x.base).at(-1)?.text || '') };
      if (!kids && !y.kids && SCRIPTED.test(y.type)) weighOne(y, { kids: [y], i: 0, sums: own, ...within });
      visit(y, own, within);
    }
  };
  const isFraction = (x) => x.type === 'msqrt' || (x.type === 'mfrac' && !x.isBinomial);
  const lows = new Set();
  holds(tree, (x) => { if (SCRIPTED.test(x.type) && lowOf(x)) for (const k of kidsOf(lowOf(x))) if (isLetter(k)) lows.add(k.text); return false; });
  // i of i!, s of ∫ … ds, and a^β beside (a + b)^β
  const facts = { factorials: new Set(), bound: new Set(), spread: new Set(), digits: new Set() };
  let hasIntegral = false;
  holds(tree, (x) => {
    if (/^[∫∬∭∮]$/.test(x.text || '')) hasIntegral = true;
    if (SCRIPTED.test(x.type) && isLetter(stem(x.base)) && /^[2-9]$/.test(highOf(x)?.text || '')) facts.digits.add(`${stem(x.base).text}^${highOf(x).text}`);
    const row = x.kids ? flat(x.kids) : [];
    row.forEach((k, n) => {
      if (isLetter(k) && isSign(row[n + 1], '!')) facts.factorials.add(k.text);
      if (plain(k) === 'd' && isLetter(row[n + 1])) facts.bound.add(row[n + 1].text);
      const from = signOf(k) === ')' && highOf(k) && !highOf(k).mark ? brackets(row).from[n] ?? -1 : -1;
      if (from < 0 || n - from > 12 || isLetter(stem(row[from - 1]))) return;
      const held = row.slice(from + 1, n);
      if (held.every((y) => isLetter(y) || isSign(y, '+−-')) && held.some((y) => isSign(y, '+−-'))) for (const y of held) if (isLetter(y)) facts.spread.add(`${familyOf(y)}^${kidsOf(highOf(k)).map(plain).join('')}`);
    });
    return false;
  });
  if (!hasIntegral) facts.bound.clear();
  const seen = new Set();
  const all = [];
  const weighOne = (x, at) => {
    const place = { ...at, lows, facts };
    if (seen.has(x) || !SCRIPTED.test(x.type)) return;
    seen.add(x);
    const high = highOf(x);
    if (!high || high.mark || x.isRange || countOf(x) || (high.upper && high.upper !== 'unproven' && !high.isByPaper)) return;
    if (high.upper || claimsPower(x)) all.push({ x, high, place, letter: isLetter(stem(x.base)) ? stem(x.base).text : '' });
  };
  visit({ type: 'mrow', kids: [tree] }, new Map());
  for (const p of all) { p.reason = reasonFor(p.x, p.place, known); if (p.reason !== 'by its nature' && isUnderCapital(p) && !mayTakeCapital(p, known)) p.reason = null; }
  // J³ = j³ + …: of an equation all are powers or none
  for (const p of all) if (((p.place.shownBy === 'beside' && p.reason === 'a square by its place') || (p.reason === 'in a sum' && !isSmall(stem(p.x.base)))) && all.some((q) => q !== p && q.place.kids === p.place.kids && /^[2-9]$/.test(plain(q.high)) && !q.high.isByPaper && (q.reason === '' || q.reason === null || (q.high.upper === true && !SURE.has(q.reason))))) p.reason = '';
  // k_1^2 + k_2^2: of one letter as well
  for (const p of all) if (p.reason === 'square' && p.high.type === 'mn' && lowOf(p.x) && all.some((q) => q !== p && q.letter === p.letter && lowOf(q.x) && q.place.kids === p.place.kids && q.high.text === p.high.text && (q.reason === null || q.reason === ''))) p.reason = '';
  // C^r z^r: of two letters side by side with the same above them both are powers or none; ∑ w^m h^m of modules shows neither
  const reasonOf = new Map(all.map((p) => [p.x, SURE.has(p.reason) || !p.high.upper ? p.reason : '']));
  for (const p of all) if (p.reason === '' && p.letter && isSmall(p.high) && /^[nkmrpq]$/.test(plain(p.high)) && !lowOf(p.x) && !(SPACES.test(plain(stem(p.x))) && !/[\u{1d504}-\u{1d537}\u{1d56c}-\u{1d59f}ℭℌℑℜℨ]/u.test(p.letter)) && !known.vectors.has(p.letter) && [-1, 1].some((step) => { const y = p.place.kids[p.place.i + step]; return !!reasonOf.get(y) && !lowOf(y) && highOf(y).text === p.high.text && isLetter(y.base); })) p.reason = 'beside the same power';
  // ∑ a_i p^i once: then p^i is a power everywhere, unless the paper numbers its p
  for (const p of all) if ((p.reason === '' || (p.high.upper && !SURE.has(p.reason))) && p.letter && known.same?.has(sameAs(p)) && !known.labelledSame.has(sameAs(p))) { p.reason = 'shown elsewhere'; p.isFromElsewhere = true; }
  // and so is the b^n of a^n + b^n
  if (all.some((p) => p.isFromElsewhere)) for (const p of all) if (p.reason !== null && !SURE.has(p.reason) && sameAs(p) && !known.labelledSame.has(sameAs(p)) && all.some((q) => q.isFromElsewhere && plain(q.high) === plain(p.high) && !lowOf(p.x))) p.reason = 'beside the same power';
  // ⟨d^X d^Y⟩ − ⟨d^X⟩⟨d^Y⟩: the X of one letter is the same in all of a formula
  const named = (x) => (isLetter(x.base) && isLetter(highOf(x)) && /^[A-Z]$/.test(plain(highOf(x))) ? `${x.base.text} ${highOf(x).text}` : '');
  const labels = new Set(all.filter((p) => p.reason === '').map((p) => named(p.x)));
  holds(tree, (x) => { if (SCRIPTED.test(x.type) && highOf(x)?.upper === true) labels.add(named(x)); return false; });
  labels.delete('');
  if (labels.size) for (const p of all) if (labels.has(named(p.x))) p.reason = '';
  if (find) { all.forEach(find); return false; }
  // for agree.js, which asks whether another reading of the same may outweigh this one
  for (const p of all) if (SURE.has(p.reason) || p.isFromElsewhere) p.high.isSure = true;
  // X^5 + 2X^4 + X²: where one is a power all are
  const proven = new Set(all.filter((p) => p.reason && p.reason !== 'inverse' && !p.high.upper).map((p) => p.letter));
  for (const { x, high, place, letter, reason } of all) {
    const isLikeOther = !!letter && proven.has(letter);
    // no rule has it for a label: raised.js may weigh it
    const isOpen = !!reason || !place.isLabelled ? (place.isDefined ? 'defined' : true) : false;
    // what other places of the paper say of the letter gives way to this one
    if (high.isByPaper) { if (!OF_PLACE.has(reason)) { high.isOpen = isOpen; continue; } high.upper = false; high.isByPaper = false; isTold = true; continue; }
    if (high.upper) {
      // p^k beside 1 − p, x^{n−1} behind its n, and ρ^k beside ρ^{2k−1}: nothing in the letter's own look shows it, but the paper does
      if (reason !== 'coefficient' && !SURE.has(reason) && (lowOf(x) || !(isSmall(x.base) || known.raised.has(letter)) || !(known.shares.has(letter) || known.derived.has(letter) || known.raised.has(letter) || reason === 'order' || reason === 'an exponent elsewhere' || isLikeOther) || known.vectors.has(letter) || (!known.primes.has(letter) && kidsOf(high).some((k) => isLetter(k) && /^[ij]$/.test(plain(k)))) || !reason)) { high.isOpen = isOpen; continue; }
      high.upper = false;
    } else if (reason || (isLikeOther && reason !== null && isNumeral(high) && !standsForSpace(x, place))) continue; else { high.upper = true; high.isOpen = isOpen; }
    isTold = true;
  }
  return isTold;
}

/**
 * Adds the letters that a method sets anew in each step k: β^k = q/(|y^k| + q)
 * in one system with y^k and y^{k+1}. What stands right of the sign is no
 * power k of a number, as in ρ^k = 2^{−k}.
 */
function addSteps(tree, steps) {
  const [set, above] = [[], new Map()];
  const highText = (x) => kidsOf(highOf(x)).map(plain).join('');
  const isStart = (k) => !k || k.type === 'mtext' || isSign(k, ',;{');
  const isPowerOfNumber = (k) => holds(k, (y) => SCRIPTED.test(y.type) && stem(y)?.type === 'mn' && kidsOf(highOf(y)).some(isLetter));
  holds({ type: 'mrow', kids: [tree] }, (x) => {
    if (SCRIPTED.test(x.type) && isLetter(x.base) && highOf(x)) above.set(x.base.text, (above.get(x.base.text) || new Set()).add(highText(x)));
    if (!x.kids && !x.rows) return false;
    for (const row of x.rows ? x.rows.map((cells) => flat(cells.filter(Boolean))) : [flat(x.kids)]) row.forEach((k, i) => {
      if (/^msup$/.test(k.type) && isLetter(k.base) && isLetter(k.script) && /^[ktj]$/.test(plain(k.script)) && isSign(row[i + 1], '=≔') && isStart(row[i - 1])) set.push([k, row.slice(i + 2)]);
    });
    return false;
  });
  for (const [k, behind] of set) {
    const step = plain(k.script);
    const isStepped = [...above].some(([letter, highs]) => letter !== k.base.text && highs.has(step) && highs.has(`${step}+1`));
    if (isStepped && !behind.some(isPowerOfNumber)) steps.add(`${k.base.text} ${k.script.text}`);
  }
}

/** "p^i" for p^i and for p^{2i}, of small letters; the a of a λ^a counts matrices wherever it stands. */
const sameAs = ({ x, high, letter }) => (letter && isSmall(stem(x.base)) && isSmall(kidsOf(high).at(-1)) && !/^[a-dμνρσ]$/.test(plain(kidsOf(high).at(-1))) && (kidsOf(high).length === 1 || (kidsOf(high).length === 2 && kidsOf(high)[0].type === 'mn')) ? `${familyOf(x)}^${plain(kidsOf(high).at(-1))}` : '');

/** Finds the capitals of a paper one of whose numbers above is a power: then D² is one by itself too. */
function findProven(trees, known) {
  known.steps = new Set();
  for (const tree of trees) addSteps(tree, known.steps);
  /** What shows each to be a power: the kinds of proof, and the formulas that hold one, a formula typed twice once. */
  const signs = new Map();
  /** η^t beside η^{t−1} and η^{0:T}, or in P(η^t ∣ …): t counts its steps, whatever one formula seems to show. */
  const isStepped = (p) => {
    const [family, last] = [familyOf(p.x), plain(kidsOf(p.high).at(-1))];
    const highs = known.highsOf?.get(family) || new Set();
    if ([...highs].some((text) => /[:∶]/.test(text))) return true;
    return conditional.has(family) || (/^[tτ]$/.test(last) && [`${last}−1`, `${last}+1`].some((text) => highs.has(text)) && !SURE.has(p.reason));
  };
  const conditional = new Set();
  for (const tree of trees) holds(tree, (x) => {
    const row = x.kids ? flat(x.kids) : [];
    const at = row.findIndex((k) => k.said === 'given');
    if (at > 0) for (const k of row) if (highOf(k) && isLetter(highOf(k)) && isLetter(stem(k)) && /^[tτkn]$/.test(plain(highOf(k)))) conditional.add(familyOf(k));
    return false;
  });
  const show = (p, tree) => { if (isStepped(p)) return; const own = signs.get(sameAs(p)) || { reasons: new Set(), formulas: new Set() }; own.reasons.add(p.reason); own.formulas.add(partName([tree])); signs.set(sameAs(p), own); };
  known.labelledSame = new Set();
  for (const tree of trees) weighPowers(tree, known, (p) => { if (SURE.has(p.reason) || /^(?:series|scale)$/.test(p.reason) || (p.reason === 'counted' && kidsOf(p.high).length === 2)) show(p, tree); if (p.high.upper === true || known.vectors.has(p.letter) || known.firsts.has(p.letter) || known.steps.has(`${p.letter} ${plain(p.high)}`)) known.labelledSame.add(sameAs(p)); if (p.reason && isPlainCapital(stem(p.x.base)) && isNumeral(p.high) && p.high.type === 'mn') known.proven.add(p.letter);
    // (x^k, λ^k), where the first is no power
    const beside = [-2, 2].map((n) => (isSign(p.place.kids[p.place.i + n / 2], ',') ? p.place.kids[p.place.i + n] : null));
    if (p.reason && p.letter && /^[kntj]$/.test(plain(p.high)) && beside.some((y) => isLetter(stem(y)) && stem(y).text !== p.letter && highOf(y)?.text === p.high.text && highOf(y).upper)) known.steps.add(`${p.letter} ${p.high.text}`);
    // B^D leaves, where the search takes O(B^D)
    if (p.reason === 'in an order' && !lowOf(p.x) && isPlainCapital(p.high) && p.letter) known.orders.add(`${p.letter}^${plain(p.high)}`);
    // M_2² in one fraction is M_2² everywhere
    if (SURE.has(p.reason) && p.high.type === 'mn' && (lowOf(p.x) || !isPlainCapital(stem(p.x.base))) && isLetter(stem(p.x.base))) known.shown.add(`${familyOf(p.x)}^${plain(p.high)}`);
  });
  signs.delete('');
  // one proof may be wrong, and must not run through a whole paper
  known.same = new Set([...signs].filter(([, { reasons, formulas }]) => reasons.size > 1 || formulas.size > 1).map(([key]) => key));
  return known;
}

module.exports = { SURE, findProven, knownFrom, weighPowers };
