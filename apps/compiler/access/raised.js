/**
 * Whether what stands above is a power, where no rule can say: one score over
 * all that is seen of a notation in the paper. powers.js and the rules before
 * it have the first word; what they prove, or have for an index, is left alone.
 * What is left, x^k with nothing to show for it, is told "superscript", which is
 * never false and often clumsy. Here it becomes a power when enough speaks for
 * it, and what falls short by little is worth a question to the author (open.js).
 */
const { partsOf, flatRow } = require('./nodes.js');
const { SCRIPTED, highOf, lowOf, alone, letterOf, isLetter, lookOf } = require('./notation.js');
const { claimsPower } = require('./speech.js');
const { WIDEST } = require('./brackets.js');

/**
 * The points for what is seen, by what it is seen of. Fitted to 1659 marked
 * places of 172 papers, a tenth of a point of log-odds each: LINE is three to one.
 */
const START = 1;
const LINE = 11;
/** Four to one for what stands once in a paper: there is little to see of it, and a listener loses little by "superscript". */
const LINE_OF_ONE = 14;
/** From here on it is a question to the author: as many of these are powers as are labels. */
const WORTH_ASKING = 0;
const POINTS = {
  above: {
    'a square or cube': 8, 'a fraction': 3, 'begins with a minus': 3, 'a product, or a sum with one': 2, 'p, q, s': 2, 'a fraction of numbers': 1, 'a letter with an index': 1,
    'a place of a tensor': -1, 'a small letter': -1, t: -1, 'a capital': -2, 'a multiple': -2, 'a to h': -2,
  },
  base: {
    'this is told a power elsewhere': 9, 'another power elsewhere': 6, 'a round bracket': 4, 'two other powers': 3, 'has 2 above as well': 2, 'a bar': 2, 'the letter of a field': 2, 'has many things above': 2, 'has −1 above as well': 2, 'a set': 1,
    bold: -1, 'small Greek': -1, 'has 0 above as well': -2, 'called a vector, tensor or state': -2, 'has a place of a tensor above': -2, 'names a space': -2, 'of no letter': -2, 'a plain capital': -2, 'has 1 above as well': -3, 'has an index elsewhere': -3,
    'two labels elsewhere': -3, 'never stands bare': -4, 'this is told a label elsewhere': -5, 'a label elsewhere': -6, 'has an index here': -7,
  },
  bracket: { 'holds a fraction': 2, 'holds a number': 2 },
  index: { 'the same below the base and above': 2, 'below the base and above': 1, 'a word': -1, 'a letter': -2 },
  letter: {
    'compared with a number': 3, 'only ever in a power': 3, 'in powers of three bases': 3, 'in a power elsewhere': 3, 'called an exponent': 2, 'equals a number': 2, 'a factor': 1, 'called a number': 1, 'of ℕ, ℤ or a list': 1,
    'never below': -1, 'never on the line': -1, 'below something': -3, 'in labels of three bases': -3, 'in a label elsewhere': -3, 'only ever in a label': -5,
  },
  paper: { 'has mostly powers': 6, 'has tensors': -2, 'has mostly labels': -3 },
  place: {
    'in a fraction': 4, 'in a product': 3, 'with about, or much more': 2, 'added to something': 2, 'beside a number': 2, last: 2, 'in an integral': 1,
    defined: -2, 'in a list': -2, 'in a list of its own letter': -2, alone: -3, 'before a bracket': -4, first: -5,
  },
  row: {
    'the same above another is a power': 4, 'has a power': 2, 'has a sum sign': 2, 'has the base without it': 2,
    'has a label': -2, 'has the base with another above': -2, 'the same above another is a label': -2,
  },
  // by hand: u^j ∼ p and ζ^{n+1} = ζ^n + 1 set one for each j, and a power may be set so too, τ^{r−1}
  // Q³ = q³ + q^{G,3}, (U_p)^h = V^h and W⁰ ⊕ W¹ ⊕ W²: of one formula all are powers or none; R(T)^W is what W
  // leaves as it is, and ℱ^M a class that belongs to M; in (Y²)² Y³ the inner 2 counts the Y, and so does 3
  rule: { 'has it set for each letter above': -10, 'has the same above another for a label': -20, 'counts from 0 or 1 here': -20, 'has a group above': -20, 'has several below': -20, 'is raised with its number elsewhere': -20 },
  // seen at one place these hold for all of a notation
  bar: { 'names a manifold': 0, 'names a space': 0, 'stands where a space does': 0, 'has a set above': 0, 'ω above a capital': 0, 't above a capital': 0, 'is a set of sets': 0, 'is a list': 0 },
  times: { once: 3 },
  words: { 'power or exponent': 2, 'index or component': -1, 'set or space': -2 },
};

const plain = (x) => (x?.text || '').normalize('NFKC');
const isSign = (x, signs) => x?.type === 'mo' && !!x.text && signs.includes(x.text);
const flat = (x) => (!x ? [] : flatRow([x], () => true).filter((k) => !/^[\u2061-\u2064]$/.test(k.text || '')));
const isScripted = (x) => SCRIPTED.test(x?.type);
const stem = (x) => { const only = alone(x); return isScripted(x) || (x?.type === 'mover' && x.accent) ? stem(x.base) : only === x ? x : stem(only); };
const signOf = (x) => (x?.type === 'mo' ? x.text : isScripted(x) && alone(x.base)?.type === 'mo' ? alone(x.base).text : '') || '';
const isBig = (x) => /^[∑∏∐∫-∳⋃⋂⨁⨂⋁⋀]$/u.test(x?.text || '') || (!!x?.base && isBig(x.base));
const textOf = (x) => (!x || x.type === 'mspace' ? '' : typeof x.text === 'string' ? plain(x) : partsOf(x).map(textOf).join(x.type === 'mfrac' ? '/' : ''));
/** What stands below a sign of a sum. */
const startOf = (x) => x?.low || (/^(?:msub|munder)$/.test(x?.type) ? x.script : null);
const isFraction = (k) => k?.type === 'mfrac' && [k.top, k.bottom].every((y) => alone(y)?.type === 'mn');
const isReal = (k) => (k?.type === 'mn' && /[.,]\d/.test(k.text)) || isFraction(k);
const isNumber = (k) => k?.type === 'mn' || isFraction(k);
/** The letters of a script that are not themselves below or above another. */
const lettersIn = (x) => flat(x).flatMap((k) => (isLetter(stem(k)) ? [stem(k)] : k.type === 'mfrac' ? [...lettersIn(k.top), ...lettersIn(k.bottom)] : []));
const baseLook = (x) => lookOf(x.base) || (isScripted(alone(x.base)) ? lookOf(alone(x.base).base) : '');
const endOf = (x) => { const base = alone(x.base); return signOf(x) || (base?.type === 'mrow' ? flat(base).at(-1)?.text || '' : ''); };
/** x^k and x_i^k are one notation, and so is all that ends in a bracket with k above it. */
const keyOf = (x) => `${baseLook(x) || endOf(x) || textOf(x.base).slice(-8)} ^ ${textOf(highOf(x))}`;
const isToldPower = (x) => { const high = highOf(x); return !!high && !high.mark && !x.isRange && high.upper !== true && high.upper !== 'digits' && claimsPower(x); };
const isToldLabel = (x) => { const high = highOf(x); return !!high && !high.mark && high.upper === true && !high.isOpen; };

/** What stands above and is no exponent by its look: (k), a word, a list, a letter with a mark of its own, and 0 and 1, to which nothing is raised. */
const isLabelByLook = (high) => { const text = textOf(high); return /^[([{∘⊗×]|[=≠≤≥<>⩽⩾∈∼≈→⊂⊆]|^[01]$|[,;]|′|[∗*⋆]|\p{L}{2,}/u.test(text) || high.type === 'mtext' || (high.type === 'mi' && !!high.upright); };
/** And C² or L², the space; what has one above, ‖x‖^{L²}, is named by it. */
const isSpaceWithNumber = (x) => !lowOf(x) && /^(?:it [CLHWBSℓ]|cal [CLHW])$/.test(lookOf(x?.base)) && highOf(x)?.type === 'mn';
/** And the e^i of a basis, what Euler's e is raised to never comes here; and Sym^k, one of several functors. */
const isOfBasis = (x) => (/^[eê]$/.test(plain(stem(x.base))) && isLetter(stem(highOf(x)))) || /^(?:Sym|Alt|TSym|Hom|Ext|Tor|Ind|Res|Gr)$/.test(plain(alone(x.base)).trim());
/** And the connection ∇^E; only ∇^k may be one of an order. The j of (σ⃗)^j is one of its components. */
const isOfConnection = (x) => /^[∇𝛁𝜵]$/u.test(stem(x.base)?.text || '') && highOf(x).type !== 'mn' && !/^[a-z]$/.test(textOf(highOf(x)));
const isOfVector = (x, row, i) => { const held = endOf(x) === ')' ? heldBefore(x, row, i) : []; return held.length === 1 && alone(held[0])?.type === 'mover' && /^[→⃗⇀]$/u.test(textOf(alone(held[0]).script)) && isLetter(stem(highOf(x))); };
/** Whether the score may speak: nothing else has said what this is. */
const isOpen = (x) => isScripted(x) && !!highOf(x)?.isOpen && !!highOf(x).upper && !highOf(x).mark && !isLabelByLook(highOf(x)) && !isSpaceWithNumber(x) && !isOfBasis(x) && !isOfConnection(x) && !flat(highOf(x)).some((k) => isScripted(k) && (isSpaceWithNumber(k) || (highOf(k) && isLabelByLook(highOf(k)) && !/^[01]$/.test(textOf(highOf(k))))));

/** Calls visit(x, { row, i, isIn, inScript, isBase }) for each thing of a tree, with the row it stands in. */
function walk(tree, visit) {
  const go = (x, at) => {
    visit(x, at);
    const row = x.kids ? flat(x) : null;
    if (row?.length && !(row.length === 1 && row[0] === x)) { row.forEach((k, i) => go(k, { ...at, row, i })); return; }
    for (const y of partsOf(x)) {
      const isScript = y === highOf(x) || y === lowOf(x);
      const isBase = isScripted(x) && y === x.base;
      const isIn = isScript ? 'script' : x.type === 'mfrac' || x.type === 'msqrt' ? 'fraction' : at.isIn;
      go(y, { row: isBase ? at.row : [y], i: isBase ? at.i : 0, isIn, inScript: at.inScript || isScript, isBase });
    }
  };
  go({ type: 'mrow', kids: [tree] }, { row: [tree], i: 0, isIn: '', inScript: false });
}

/** What the words right before a formula call its first letter. */
const CALLED = {
  exponent: /\b(?:exponents?|powers?|(?:spectral|power[- ]law|polytropic|S[ée]rsic) ind(?:ex|ices)|slopes?)\s*$/i,
  number: /\b(?:numbers?|integers?|reals?|constants?|parameters?|degrees?|orders?|dimensions?|primes?|for (?:some|any|all|every|each)|let|where|with|if|sizes?|lengths?|probabilit(?:y|ies))\s*$/i,
  vector: /\b(?:vectors?|tensors?|metrics?|forms?|states?|fields?|polic(?:y|ies)|distributions?|measures?|currents?|connections?)\s*$/i,
};
/** And what stands first beside these, a manifold (M^n, g), or: let M^n be a closed manifold. The n is its dimension. */
const SPACES = '(?:manifolds?|(?:hyper)?surfaces?|variétés?|variedad(?:es?)?|varietà|mannigfaltigkeit(?:en)?|(?:hyper)?flächen?)';
const [BEHIND_MANIFOLD, IS_MANIFOLD] = [new RegExp(`${SPACES}[\\s(]*$`, 'i'), new RegExp(`^\\s*(?:be|is|are|sei|seien|ist|soit|est|sea|es|seja|é|sia|è)\\s[^.,;:$]{0,60}${SPACES}(?!\\p{L})`, 'iu')];
const WORDS = {
  'power or exponent': /\b(?:powers?|exponents?|raised|exponentiat\w*)\b/i,
  'index or component': /\b(?:index|indices|components?|superscripts?|entr(?:y|ies)|coordinates?|label\w*|iterat\w*|steps?|layers?|samples?|copy|copies)\b/i,
  'set or space': /\b(?:spaces?|sets?|manifolds?|categor\w+|bundles?|sheaf|sheaves|cohomology|complex|modules?|functors?)\b/i,
};

/** ℙ^2, ℝℙ^n and Δ^2, whose numbers are dimensions, each where the paper speaks of them or shows it. */
const IS_PROJECTIVE = /\bpro(?:jecti[vf]|jekti[vf]|yectiv|jetiv|iettiv)/i;
const IS_SIMPLEX = /\bsimplex|\bsimplic|\bs[ií]mplice|\bsempless/i;

/** What the paper shows of its letters, once for all places. `formulas`: [{ tree, before }], `before` the words that stand before it. */
function factsOf(formulas) {
  const sets = () => new Map();
  const add = (map, key, one) => { const own = map.get(key) || new Set(); own.add(one); map.set(key, own); };
  const facts = {
    // by the look of a base: what stands above it, all of it, as a power and as a label
    highs: sets(), power: sets(), label: sets(), times: new Map(), bare: new Set(), sets: new Set(), indexed: new Set(), places: new Set(), counted: new Set(),
    // by a letter: the bases it stands above in a power and in a label, and what it stands below
    inPower: sets(), inLabel: sets(), below: new Set(), onLine: new Set(), compared: new Set(), equal: new Set(), listed: new Set(), factors: new Set(),
    called: sets(), manifolds: new Set(), isProjective: false, hasSimplices: false, powers: 0, labels: 0, tensors: 0,
  };
  for (const { tree, before, behind } of formulas) {
    const first = stem(flat(tree)[0]);
    if (isLetter(first)) for (const [kind, is] of Object.entries(CALLED)) if (is.test(before.slice(-60))) { add(facts.called, kind, letterOf(first)); add(facts.called, kind, lookOf(first)); }
    facts.isProjective ||= IS_PROJECTIVE.test(before) || IS_PROJECTIVE.test(behind);
    facts.hasSimplices ||= IS_SIMPLEX.test(before) || IS_SIMPLEX.test(behind);
    const space = flat(tree).find((k) => signOf(k) !== '(' || highOf(k));
    if (isScripted(space) && isLetter(stem(highOf(space))) && (BEHIND_MANIFOLD.test(before.slice(-60)) || IS_MANIFOLD.test(behind))) facts.manifolds.add(keyOf(space));
    walk(tree, (x, at) => {
      if (isLetter(x) && !at.inScript) onLine(x, at);
      if (isScripted(x) && !at.isBase) scripted(x);
      const held = isScripted(x) && highOf(x)?.type === 'mn' && endOf(x) === ')' ? heldBefore(x, at.row, at.i) : [];
      if (held.length === 1 && isScripted(held[0]) && highOf(held[0])?.type === 'mn' && baseLook(held[0])) facts.counted.add(baseLook(held[0]));
    });
  }
  function onLine(x, { row, i, isBase, isIn }) {
    const letter = letterOf(x);
    facts.onLine.add(letter);
    if (isBase) return;
    facts.bare.add(lookOf(x));
    const [before, next, after] = [row[i - 1], row[i + 1], row[i + 2]];
    if ((isSign(next, '<>≤≥⩽⩾') && after?.type === 'mn') || (isSign(before, '<>≤≥⩽⩾') && row[i - 2]?.type === 'mn')) facts.compared.add(letter);
    if (isSign(next, '=') && after?.type === 'mn') facts.equal.add(letter);
    if (isSign(next, '∈') && /^[ℕℤ{]$/.test(stem(after)?.text || '')) facts.listed.add(letter);
    if (isSign(next, '⊂⊆⊃⊇∪∩∖') || isSign(before, '∈⊂⊆⊃⊇∪∩∖')) facts.sets.add(lookOf(x));
    if (before?.type === 'mn' || isSign(next, '!/') || isSign(before, '/') || isIn === 'fraction') facts.factors.add(letter);
  }
  function scripted(x) {
    const look = baseLook(x);
    const high = highOf(x);
    if (lowOf(x)) { for (const k of lettersIn(lowOf(x))) facts.below.add(letterOf(k)); if (look) facts.indexed.add(look); }
    if (!high || high.mark) return;
    const text = textOf(high);
    facts.times.set(keyOf(x), (facts.times.get(keyOf(x)) || 0) + 1);
    if (look) add(facts.highs, look, text);
    if (high.upper === true && flat(high).length < 4 && flat(high).every((k) => /^[μνρσλαβ]$/u.test(plain(k)))) facts.tensors++;
    if (look && isLetter(alone(high)) && /^[μνρσλκ]$/u.test(plain(alone(high)))) facts.places.add(look);
    const [isPower, isLabel] = [isToldPower(x), isToldLabel(x)];
    if (isPower) facts.powers++; else if (isLabel) facts.labels++; else return;
    if (look) add(isPower ? facts.power : facts.label, look, text);
    for (const k of lettersIn(high)) add(isPower ? facts.inPower : facts.inLabel, letterOf(k), look || ')');
  }
  return facts;
}

/** What is seen of one place: [[of, what], …], by the names of POINTS. */
function evidenceOf(x, { row, i, isIn, inScript }, facts, { near, sums }) {
  const seen = [];
  const say = (of, what, is) => { if (is) seen.push([of, what]); };
  const [high, low, base, look, end] = [highOf(x), lowOf(x), alone(x.base), baseLook(x), endOf(x)];
  const [kids, below, text] = [flat(high), flat(low), textOf(high)];
  const letters = [...new Set(lettersIn(high).map(letterOf))];

  // ---- what stands above
  const isOne = kids.length === 1 && isLetter(kids[0]);
  const one = isOne ? plain(kids[0]) : '';
  const isOver = (k) => isSign(k, '/');
  say('above', 'a square or cube', /^[23]$/.test(text));
  say('above', 'a fraction', kids.some((k) => k.type === 'mfrac' || isOver(k)));
  say('above', 'a fraction of numbers', kids.some((k) => isReal(k) || isOver(k)) && kids.every((k) => k.type === 'mn' || isReal(k) || isSign(k, '+−-/')));
  say('above', 'begins with a minus', kids.length > 1 && isSign(kids[0], '−-'));
  say('above', 'a product, or a sum with one', kids.length > 2 && !kids.some((k) => isSign(k, ',;:()[]')) && (kids.some(isOver) || kids.some((k, n) => isLetter(stem(k)) && isLetter(stem(kids[n + 1])))));
  say('above', 'a letter with an index', kids.length === 1 && !!lowOf(kids[0]));
  say('above', 'a multiple', (kids[0]?.type === 'mn' && isLetter(stem(kids[1]))) || (kids.length === 2 && kids.every((k) => isLetter(stem(k)))));
  say('above', 'p, q, s', /^[pqs]$/.test(one));
  say('above', 'a to h', /^[a-h]$/.test(one));
  say('above', 't', /^[tT]$/.test(one));
  say('above', 'a small letter', /^[a-z]$/.test(one));
  say('above', 'a capital', /^\p{Lu}$/u.test(one));
  say('above', 'a place of a tensor', /^[μνρσλτ]$/u.test(one));

  // ---- the base, here and in the paper
  say('base', 'a round bracket', end === ')');
  say('base', 'a bar', /^[|∣‖∥⟩]$/.test(end));
  say('base', 'small Greek', isLetter(base) && /^it [α-ωϵϑϕϱϖ]$/.test(look));
  say('base', 'a plain capital', /^it \p{Lu}$/u.test(look));
  say('base', 'bold', /^bf/.test(look));
  say('base', 'of no letter', !base || (base.type !== 'mi' && !end && !look));
  say('base', 'names a space', !low && /^it [LℓCHWBS]$/.test(look));
  say('base', 'the letter of a field', /^(?:bf|bb) [FRCQZNK]$/.test(look));
  say('base', 'has an index here', !!low);
  if (look) {
    const others = (map) => [...(map.get(look) || [])].filter((t) => t !== text).length;
    const highs = facts.highs.get(look) || new Set();
    say('base', 'another power elsewhere', others(facts.power) > 0);
    say('base', 'two other powers', others(facts.power) > 1);
    say('base', 'a label elsewhere', others(facts.label) > 0);
    say('base', 'two labels elsewhere', others(facts.label) > 1);
    say('base', 'this is told a power elsewhere', facts.power.get(look)?.has(text));
    say('base', 'this is told a label elsewhere', facts.label.get(look)?.has(text));
    say('base', 'never stands bare', !facts.bare.has(look));
    say('base', 'a set', facts.sets.has(look));
    say('base', 'has many things above', highs.size > 5);
    say('base', 'has 2 above as well', text !== '2' && highs.has('2'));
    say('base', 'has 1 above as well', highs.has('1'));
    say('base', 'has 0 above as well', highs.has('0'));
    say('base', 'has −1 above as well', highs.has('−1'));
    say('base', 'has an index elsewhere', !low && facts.indexed.has(look));
    say('base', 'has a place of a tensor above', facts.places.has(look));
    say('base', 'called a vector, tensor or state', facts.called.get('vector')?.has(look));
  }
  if (/^[)\]}]$/.test(end)) {
    const held = heldBefore(x, row, i);
    say('bracket', 'holds a fraction', held.some((k) => k.type === 'mfrac' || isOver(k)));
    say('bracket', 'holds a number', held.some((k) => k.type === 'mn'));
  }

  // ---- the letter above, in the paper
  if (letters.length) {
    const any = (is) => letters.some(is);
    const [inPower, inLabel] = [facts.inPower, facts.inLabel].map((map) => (l) => map.get(l) || new Set());
    const isElsewhere = (bases) => isElsewhereIn(bases, look);
    say('letter', 'in a power elsewhere', any((l) => isElsewhere(inPower(l))));
    say('letter', 'in powers of three bases', any((l) => inPower(l).size > 2));
    say('letter', 'only ever in a power', any((l) => inPower(l).size > 0 && !inLabel(l).size));
    say('letter', 'in a label elsewhere', any((l) => isElsewhere(inLabel(l))));
    say('letter', 'in labels of three bases', any((l) => inLabel(l).size > 2));
    say('letter', 'only ever in a label', any((l) => inLabel(l).size > 0 && !inPower(l).size));
    say('letter', 'below something', any((l) => facts.below.has(l)));
    say('letter', 'never below', !any((l) => facts.below.has(l)));
    say('letter', 'never on the line', !any((l) => facts.onLine.has(l)));
    say('letter', 'compared with a number', any((l) => facts.compared.has(l)));
    say('letter', 'equals a number', any((l) => facts.equal.has(l)));
    say('letter', 'of ℕ, ℤ or a list', any((l) => facts.listed.has(l)));
    say('letter', 'a factor', any((l) => facts.factors.has(l)));
    say('letter', 'called an exponent', any((l) => facts.called.get('exponent')?.has(l)));
    say('letter', 'called a number', any((l) => facts.called.get('number')?.has(l)));
  }
  // ---- the index below
  const lowTexts = below.map(textOf);
  const lowsAbove = kids.flatMap((k) => flat(lowOf(k)).map(textOf));
  say('index', 'below the base and above', lowsAbove.length > 0 && below.length > 0);
  say('index', 'the same below the base and above', lowsAbove.length > 0 && below.length > 0 && (lowsAbove.join() === lowTexts.join() || lowsAbove.some((t) => /\p{L}/u.test(t) && lowTexts.includes(t))));
  say('index', 'a letter', below.length === 1 && isLetter(below[0]));
  say('index', 'a word', below.some((k) => k.type === 'mtext' || (k.type === 'mi' && [...k.text].length > 1)) || (below.length > 1 && below.every((k) => /^[a-z]$/.test(plain(k)))));

  // ---- where it stands
  const [before, next] = [row[i - 1], row[i + 1]];
  const beside = [before, next];
  const isList = (k) => isSign(k, ',;');
  // of a row without end nobody hears what stands at its other end
  const heard = row.length > WIDEST ? row.slice(Math.max(0, i - 2), i + 3) : row;
  const scripted = heard.filter((k) => k !== x && highOf(k) && !highOf(k).mark);
  const same = scripted.filter((k) => textOf(highOf(k)) === text);
  const isOwn = (k) => baseLook(k) === look;
  say('place', 'alone', row.length === 1 && !inScript && !isIn);
  say('place', 'first', !before);
  say('place', 'last', !next);
  say('place', 'in a fraction', isIn === 'fraction');
  say('place', 'in an integral', sums.some((k) => /^[∫-∳]$/u.test(k.text || k.base?.text || '')));
  say('place', 'in a product', beside.some((k) => isLetter(stem(k))));
  say('place', 'beside a number', beside.some(isNumber));
  say('place', 'added to something', beside.some((k) => isSign(k, '+−-')));
  say('place', 'with about, or much more', heard.some((k) => isSign(k, '∝≲≳≪≫⪅⪆≈∼')));
  say('place', 'before a bracket', isSign(next, '('));
  say('place', 'defined', isSign(next, '=≔') && (!before || isList(before)));
  say('place', 'in a list', beside.some(isList));
  say('place', 'in a list of its own letter', !!look && beside.some(isList) && isInOwnList(row, i, (k) => isScripted(k) && !!highOf(k) && isOwn(k) && textOf(highOf(k)) !== text));
  say('row', 'the same above another is a power', same.some(isToldPower));
  say('row', 'the same above another is a label', same.some(isToldLabel));
  say('row', 'has a power', scripted.some((k) => isToldPower(k) && !same.includes(k)));
  say('row', 'has a label', scripted.some((k) => isToldLabel(k) && !same.includes(k)));
  say('row', 'has a sum sign', sums.some(startOf));
  say('row', 'has the base without it', !!look && heard.some((k) => k !== x && !highOf(k) && (lookOf(k) === look || (isScripted(k) && isOwn(k)))));
  say('row', 'has the base with another above', !!look && scripted.some((k) => isOwn(k) && textOf(highOf(k)) !== text));

  // ---- the paper and its words
  const share = (facts.powers + 2) / (facts.powers + facts.labels + 4);
  say('paper', 'has mostly powers', share > 0.8);
  say('paper', 'has mostly labels', share < 0.3);
  say('paper', 'has tensors', facts.tensors > 2);
  say('rule', 'has it set for each letter above', high.isOpen === 'defined');
  const isBracket = /^[)\]}]$/.test(end);
  say('rule', 'has the same above another for a label', same.some((k) => isToldLabel(k) && (high.type === 'mn' || isBracket)));
  say('rule', 'counts from 0 or 1 here', high.type === 'mn' && (isBracket || !!look) && scripted.some((k) => (isBracket ? signOf(k) === end : isOwn(k)) && /^[01]$/.test(textOf(highOf(k)))));
  // 𝔽^n and ℝ^n are what they are made of so many times, ℙ^n and 𝔹^n are not
  say('bar', 'names a space', /^bb [^FRCQZNK]$/.test(look || lookOf(flat(x.base).at(-1))) || (facts.isProjective && /^(?:bf|rm|it) P$/.test(look)) || (/ Δ$/.test(look) && (facts.hasSimplices || isSign(before, '∈⊂⊆→×'))));
  // a map from H_i^1 to L_i^2, whatever number L is elsewhere
  say('bar', 'stands where a space does', high.type === 'mn' && !!low && /^(?:it [CLHWBSℓ]|cal [CLHW])$/.test(look) && [before, next].some((k) => isSign(k, '→⟶↦⟼↪↠∈⊂⊆∩⊕')));
  // W^𝒦 is W without the 𝒦, though K is a number
  say('bar', 'has a set above', isOne && /^cal \p{Lu}$/u.test(lookOf(kids[0])));
  say('bar', 'ω above a capital', one === 'ω' && /\p{Lu}$/u.test(look) && !isElsewhereIn(facts.inPower.get(letters[0]), look));
  // as often the transpose of a matrix as its power, but for that beside M^{t+1}
  say('bar', 't above a capital', one === 't' && /^(?:it|bf|rm) [A-Z]$/.test(look) && ![...(facts.power.get(look) || [])].some((other) => /^t[+−-]/.test(other)));
  // [W]^2 holds the pairs of W, and L_p^2 = [k, m] is the second list
  const held = end === ']' ? heldBefore(x, row, i) : [];
  say('bar', 'is a set of sets', held.length === 1 && isLetter(stem(held[0])) && (/^[אωκ]/u.test(text) || isSign(row[i - 3], '∈⊂⊆|∣')));
  say('bar', 'is a list', high.type === 'mn' && !!low && isSign(next, '=≔') && isSign(row[i + 2], '[({') && closesOverComma(row, i + 2));
  say('rule', 'has several below', below.length > 1 && below.some((k) => isSign(k, ',;')) && below.filter((k) => isLetter(stem(k))).length > 1);
  say('rule', 'has a group above', /^\p{Lu}$/u.test(one) && (/^cal \p{Lu}$/u.test(look) || (end === ')' && /^\p{Lu}$/u.test(plain(stem(nameBefore(x, row, i)))))));
  say('bar', 'names a manifold', facts.manifolds.has(keyOf(x)));
  say('rule', 'is raised with its number elsewhere', high.type === 'mn' && !!look && facts.counted.has(look));
  say('times', 'once', (facts.times.get(keyOf(x)) || 1) === 1);
  for (const [what, is] of Object.entries(WORDS)) say('words', what, is.test(near));
  return seen;
}
const isElsewhereIn = (bases, look) => [...(bases || [])].some((b) => b !== look);
/** What is added to it or taken from it and has the same above, g^δ of f^δ − g^δ. */
const beside = (x, row, i) => [-1, 1].filter((d) => isSign(row[i + d], '+−-')).map((d) => row[i + 2 * d]).filter((k) => isScripted(k) && highOf(k) && !highOf(k).mark && textOf(highOf(k)) === textOf(highOf(x)));
/** Whether the bracket that begins at `i` holds a comma of its own. */
function closesOverComma(row, i) {
  for (let n = i, depth = 0; row[n] && n - i < WIDEST; n++) {
    if (/^[([{]$/.test(signOf(row[n]))) depth++; else if (/^[)\]}]$/.test(signOf(row[n])) && !--depth) return false;
    if (depth === 1 && isSign(row[n], ',;')) return true;
  }
  return false;
}
/** What the bracket holds that ends at `i`, or in the base of what stands there. */
function heldBefore(x, row, i) {
  if (alone(x.base)?.type !== 'mo') return flat(x.base).slice(1, -1);
  for (let n = i, depth = 0; n >= 0 && i - n < WIDEST; n--) {
    if (/^[)\]}]$/.test(signOf(row[n]))) depth++;
    if (/^[([{]$/.test(signOf(row[n]))) depth--;
    if (!depth) return row.slice(n + 1, i);
  }
  return [];
}
/** The R of R(T)^W. */
const nameBefore = (x, row, i) => row[alone(x.base)?.type === 'mo' ? i - heldBefore(x, row, i).length - 2 : i - 1];
/** (τ^1, τ^2, τ^3): another of the same letter stands in the list around `i`. */
function isInOwnList(row, i, isOther) {
  for (const step of [-1, 1]) for (let n = i + step, far = 0; row[n] && far < 8 && !isSign(row[n], '=≔∈'); n += step, far++) if (isOther(row[n]) && [row[n - 1], row[n + 1]].some((k) => isSign(k, ',;'))) return true;
  return false;
}

/**
 * Weighs the notations that nothing has told of: [{ points, isPower, places }], the
 * places those that are open. The points are the mean over all places of a notation in
 * the paper, so that it is told one way throughout. `formulas`:
 * [{ tree, before, behind }], the last two the words around it, a formula among
 * them between two $.
 */
function weighRaised(formulas) {
  const notations = new Map();
  for (const { tree } of formulas) walk(tree, (x, { row, i }) => { if (isOpen(x) && !isOfVector(x, row, i) && !notations.has(keyOf(x))) notations.set(keyOf(x), { sum: 0, times: 0, places: [] }); });
  if (!notations.size) return [];
  const facts = factsOf(formulas);
  for (const { tree, before, behind } of formulas) {
    const near = `${before.slice(-160)} ${behind.slice(0, 100)}`.replace(/\$[^$]*\$/g, ' ');
    let sums = null;
    walk(tree, (x, at) => {
      const own = !at.isBase && isScripted(x) && highOf(x) ? notations.get(keyOf(x)) : null;
      if (!own) return;
      if (!sums) { sums = []; walk(tree, (y, { isBase }) => { if (isBig(y) && !isBase) sums.push(y); }); }
      const evidence = evidenceOf(x, at, facts, { near, sums });
      if (evidence.some(([of]) => of === 'bar')) own.isBarred = true;
      own.sum += evidence.reduce((sum, [of, what]) => sum + POINTS[of][what], START);
      own.times++;
      if (isOpen(x) && !isOfVector(x, at.row, at.i)) own.places.push(x);
      for (const k of beside(x, at.row, at.i)) {
        const other = notations.get(keyOf(k));
        if (other) (other.isBeside ||= new Set()).add(own); else if (!isToldPower(k)) own.isBarred = true;
      }
    });
  }
  for (const own of notations.values()) own.isPower = own.sum / own.times >= (own.times > 1 ? LINE : LINE_OF_ONE) && !own.isBarred;
  // of two in one sum both are told so or none
  const left = [...notations.values()].filter((own) => !own.isPower);
  while (left.length) for (const own of left.pop().isBeside || []) if (own.isPower) { own.isPower = false; left.push(own); }
  return [...notations.values()].map(({ sum, times, isPower, isBarred, places }) => ({ points: isBarred ? Math.min(sum / times, WORTH_ASKING - 1) : sum / times, isPower, places }));
}

module.exports = { LINE, WORTH_ASKING, isLabelByLook, weighRaised };
