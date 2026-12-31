/**
 * One paper tells it in one way: where ξ^t is "superscript t" again and again,
 * the one ξ^t that looked like a power beside a 2 is none. Runs last, when
 * every rule has spoken, and only ever takes the claim of a power away:
 * "superscript" is never false.
 */
const { claimsPower, countOf } = require('./speech.js');
const { flatRow, partsOf } = require('./nodes.js');

const SCRIPTED = /^m(sub|sup|subsup)$/;
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const stem = (x) => (SCRIPTED.test(x?.type) || (x?.type === 'mover' && x.accent) ? stem(x.base) : x?.type === 'mrow' && x.kids.length === 1 ? stem(x.kids[0]) : x);
const isLetter = (x) => x?.type === 'mi' && !x.operator && /^\p{L}$/u.test(x.text);
const flat = (kids) => flatRow(kids, () => true);
const kidsOf = (x) => (!x ? [] : flat([x]));
const signOf = (x) => (x?.type === 'mo' ? x.text : SCRIPTED.test(x?.type) ? signOf(x.base) : '') || '';
const plain = (x) => (x?.text || '').normalize('NFKC');
const wordsOf = (x) => (!x ? '' : `${x.text ?? ''}${partsOf(x).map(wordsOf).join(' ')}`);
const familyOf = (x) => `${stem(x).text}|${wordsOf(lowOf(x))}`;
/** Spaces, whose number above is their order, below 0 as well: not L², nor C^k, whose C^{−1} is that of a constant. */
const SPACES = /^[HWB]$/;
const isInBrackets = (above) => above.length > 1 && signOf(above[0]) === '(' && signOf(above.at(-1)) === ')' && !above.slice(1, -1).some((k) => /^[()]$/.test(signOf(k)) && signOf(k) === ')' && above.indexOf(k) < 2);

/** Each sign with something above it, and the row it stands in. */
function eachRaised(tree, see) {
  const visit = (x) => {
    const kids = x.kids ? flat(x.kids) : SCRIPTED.test(x.type) ? [x] : [];
    kids.forEach((k, i) => { if (SCRIPTED.test(k.type) && highOf(k) && !highOf(k).mark && !k.isRange && !countOf(k)) see(k, kids, i); });
    for (const y of partsOf(x)) visit(y);
  };
  const seen = new Set();
  const once = see;
  see = (k, kids, i) => { if (!seen.has(k)) { seen.add(k); once(k, kids, i); } };
  visit({ type: 'mrow', kids: [tree] });
}

/** Letters that count components, steps and places. */
const INDICES = /^[tijabcμνλρστα]$/;
const FUNCTIONS = /^(?:a?(?:sin|cos|tan|cot|sec|csc)h?|log|ln|lg|exp|det|dim|gcd|max|min|sup|inf|lim|erf|Tr|tr)$/;
/** Words of what is raised to a power. */
const RECKONED = /\b(?:polynomials?|monomials?|power\s+(?:series|laws?)|decay\w*|gr(?:ows?|owth|owing)|primes?|divisors?|divi(?:des?|sible)|elements|cardinality|(?:of|the|has)\s+order|degrees?|exponents?)\b/i;
/** Whether the place `i` is in the brackets of O(…) or o(…). */
function isInOrder(kids, i) {
  for (let n = i - 1, depth = 0; n > 0; n--) {
    const sign = signOf(kids[n]);
    if (/^[)\]]$/.test(sign)) depth++;
    else if (/^[([]$/.test(sign) && depth-- === 0) return /^[OoΩΘ]$/.test(plain(stem(kids[n - 1])));
  }
  return false;
}

/** Letters that count the fields of a frame. */
const FRAMES = /^[a-dijkμν]$/;
/** What stands alone in a cell of a matrix. */
function cellsAlone(tree) {
  const found = new Set();
  const visit = (x) => { if (isMatrix(x) && x.rows) for (const cell of x.rows.flat()) { const [only, ...more] = kidsOf(cell); if (only && !more.length) found.add(only); } for (const y of partsOf(x)) visit(y); };
  if (tree) visit(tree);
  return found;
}
/** α^k = (α_1^k, …, α_m^k), where the same stands above what the brackets hold. */
function isTupleOf(x, kids, i) {
  if (!/^[=≔]$/.test(signOf(kids[i + 1])) || !/^[([]$/.test(signOf(kids[i + 2]))) return false;
  const first = kids[i + 3];
  return !!highOf(first) && !!lowOf(first) && isLetter(stem(first)) && wordsOf(highOf(first)) === wordsOf(highOf(x)) && kids.slice(i + 4, i + 12).some((k) => signOf(k) === ',');
}
/** What the paper has above its letters: how often as a power, and how often not. */
function highsIn(trees) {
  const exact = new Map();
  const above = new Map();
  const inBrackets = new Set();
  const bases = new Map();
  const held = new Map();
  let hasFrame = false;
  /** The letters v of a v^t that one place shows to be v turned. */
  const turned = new Set();
  /** α^k of an α^k = (α_1^k, …, α_m^k): the vector of a step. */
  const tuples = new Set();
  /** The letters whose first and second stand side by side, (p^1, p^2). */
  const counted = new Set();
  const numbered = new Set();
  const listed = new Set();
  /** T of T_j^i. */
  const mixed = new Set();
  for (const tree of trees) { const cells = cellsAlone(tree); const [ofDelta, ofFrame] = [new Set(), new Set()]; eachRaised(tree, (x, kids, i) => {
    const [base, high] = [stem(x.base), highOf(x)];
    if (base?.type === 'mi' && x.type === 'msup' && !signOf(x) && plain(base) !== 'e' && kidsOf(high).length === 1 && plain(kidsOf(high)[0]) === 't' && ([kids[i + 1], kids[i + 2]].some(isMatrix) || isTurned(base, kids, i) || cells.has(x))) turned.add(plain(base));
    // e^a(X_b) = δ^a_b
    if (kidsOf(high).length === 1 && FRAMES.test(plain(kidsOf(high)[0]))) {
      if (plain(base) === 'δ' && kidsOf(lowOf(x)).length === 1 && isLetter(kidsOf(lowOf(x))[0])) ofDelta.add(plain(kidsOf(high)[0]));
      if (plain(base) === 'e' && signOf(kids[i + 1]) === '(') ofFrame.add(plain(kidsOf(high)[0]));
    }
    const isPower = !high.upper && claimsPower(x);
    if (isLetter(base) && kidsOf(high).length === 1 && isLetter(kidsOf(high)[0]) && isTupleOf(x, kids, i)) tuples.add(`${familyOf(x)}^${wordsOf(high)}`);
    // (XY)^t
    if (/^[\])]$/.test(signOf(x)) && kidsOf(high).length === 1 && isLetter(kidsOf(high)[0])) {
      const many = held.get(plain(kidsOf(high)[0])) || { up: 0, power: 0 };
      many[isPower ? 'power' : 'up']++;
      held.set(plain(kidsOf(high)[0]), many);
    }
    // Eis^2_{mot,4}: the names that have a number of their kind above them
    if (base?.type === 'mi' && [...base.text].length > 1 && high.type === 'mn' && high.upper === true) numbered.add(base.text);
    // N^{e,p}, and then N^p and N^e; ℝ^{n,r} is the size of a matrix, and ℝ^n has n places
    if (isLetter(base) && !/^[ℂℍℕℙℚℝℤ\u{1d538}-\u{1d551}]$/u.test(base.text) && isList(kidsOf(high)) && kidsOf(high).every((k) => isLetter(k) || signOf(k) === ',')) listed.add(base.text);
    if (!isLetter(base)) return;
    const key = `${familyOf(x)}^${wordsOf(high)}`;
    const count = exact.get(key) || { up: 0, power: 0 };
    count[isPower ? 'power' : 'up']++;
    if (isPower && high.isSure) count.isSure = true;
    exact.set(key, count);
    // (p^1, p^2): the second of several is no square
    const other = signOf(kids[i + 1]) === ',' ? kids[i + 2] : null;
    if (high.type === 'mn' && highOf(other)?.type === 'mn' && familyOf(other) === familyOf(x) && +plain(highOf(other)) === +plain(high) + 1 && /^[01]$/.test(plain(high))) counted.add(familyOf(x));
    if (isPower) return;
    const signs = kidsOf(high);
    if (signs.length === 1 && /^[ijklabcdμνρσ]$/.test(plain(signs[0])) && /^[ijklabcdμνρσ]$/.test(plain(lowOf(x)))) mixed.add(base.text);
    if (isInBrackets(signs)) inBrackets.add(familyOf(x));
    if (signs.length !== 1 || !(isLetter(signs[0]) || signs[0].type === 'mn')) return;
    const own = above.get(base.text) || new Map();
    own.set(plain(signs[0]), (own.get(plain(signs[0])) || 0) + 1);
    above.set(base.text, own);
    if (isLetter(signs[0])) bases.set(plain(signs[0]), (bases.get(plain(signs[0])) || new Set()).add(base.text));
  }); hasFrame ||= [...ofFrame].some((text) => ofDelta.has(text)); }
  return { exact, above, inBrackets, bases, held, hasFrame, turned, tuples, counted, numbered, listed, mixed };
}

/** What the bracket that closes at `i` holds. */
function heldBefore(kids, i) {
  let from = i - 1;
  for (let depth = 1; from >= 0; from--) { const sign = signOf(kids[from]); if (/^[)\]]$/.test(sign)) depth++; else if (/^[([]$/.test(sign) && !--depth) break; }
  return kids.slice(from + 1, i);
}
/** (−1)^i, whatever i does above other brackets. */
const isNumber = (held) => held.at(-1)?.type === 'mn' && held.slice(0, -1).every((k) => /^[−-]$/.test(signOf(k)));
/** (1 + r)^t, (p/q)^N and (2πN)^s: numbers, as far as anyone sees; Z(n − 1) is what Z makes of one. */
function isReckoned(held) {
  let depth = 0;
  return held[0]?.type === 'mn' || held.some((k) => {
    const sign = signOf(k);
    if (/^[([]$/.test(sign)) depth++; else if (/^[)\]]$/.test(sign)) depth--;
    return !depth && (k.type === 'mfrac' || /^[+−/-]$/.test(sign));
  });
}

/** v^t M v, v^t adj(M) v, and v^t = (1, 0, 0). */
function isTurned(base, kids, i) {
  if (signOf(kids[i + 1]) === '=' && signOf(kids[i + 2]) === '(') {
    let depth = 1;
    for (const k of kids.slice(i + 3, i + 40)) { const sign = signOf(k); if (sign === ',' && depth === 1) return true; if (/^[([]$/.test(sign)) depth++; else if (/^[)\]]$/.test(sign) && !--depth) return false; }
    return false;
  }
  let depth = 0;
  let holdsMatrix = false;
  for (const k of kids.slice(i + 1, i + 12)) {
    const sign = signOf(k);
    if (/^[([]$/.test(sign)) depth++; else if (/^[)\]]$/.test(sign)) { if (--depth < 0) return false; } else if (k.type === 'mo' && !depth && !/^[·⋅]$/.test(sign)) return false;
    const name = plain(stem(k));
    if (!depth && holdsMatrix && name === plain(base) && k.type !== 'msup') return true;
    if (/^\p{Lu}$/u.test(name)) holdsMatrix = true;
  }
  return false;
}
/** v^t before a matrix or as a cell of one: v is a column. */
const isMatrix = (k) => (k?.type === 'mtable' && !k.lines) || (k?.fenced && k.kids.some(isMatrix));
/** e^{e,p}, the charges of e and p: a list outside of brackets is no exponent. */
function isList(signs) {
  let depth = 0;
  return signs.some((k) => { const sign = signOf(k); if (/^[([{⟨]$/.test(sign)) depth++; else if (/^[)\]}⟩]$/.test(sign)) depth--; return !depth && sign === ','; });
}
/** Whether what stands above is an index, by what the paper has elsewhere. */
function isIndexElsewhere(x, kids, i, { exact, above, inBrackets, bases, held: ofBrackets, hasFrame, hasEulerClass, turned, tuples, counted, numbered, listed, mixed }, beside) {
  const [base, high] = [stem(x.base), highOf(x)];
  const signs = kidsOf(high);
  const text = plain(signs[0]);
  const isOne = signs.length === 1 && (isLetter(signs[0]) || signs[0].type === 'mn');
  // ℝ^{n_h} has as many places as it says, whatever numbers n
  if (/^[ℂℚℝℤℕ\u{1d53d}]$/u.test(base?.text || '') && isLetter(stem(signs[0])) && /^[dkmnpqrMNK]$/.test(plain(stem(signs[0])))) return false;
  const next = kids[i + 1];
  if (base?.type === 'mi' && isList(signs)) return true;
  // v^t where the paper has v^t M v somewhere, and v^{\rm t}: turned
  if (isOne && text === 't' && signs[0].upright && (/^[\])]$/.test(signOf(x)) || (base?.type === 'mi' && plain(base) !== 'e'))) return true;
  if (isOne && text === 't' && !signOf(x) && base?.type === 'mi' && plain(base) !== 'e' && turned.has(plain(base))) return true;
  // Λ̄(1520)^μ, a particle by its mass
  if (isOne && /^[μνρσλαβ]$/.test(text) && signOf(x) === ')') { const own = heldBefore(kids, i); if (own.length === 1 && own[0].type === 'mn' && /^\d{3,4}$/.test(own[0].text) && isLetter(stem(kids[i - 3]))) return true; }
  // e^a(X_b) = δ^a_b, and e^u(E) of an Euler class
  if (isOne && hasFrame && plain(base) === 'e' && FRAMES.test(text)) return true;
  if (isOne && isLetter(signs[0]) && plain(base) === 'e' && signOf(next) === '(' && ([...beside].some((key) => !key.startsWith('e^') && key.endsWith(`^${text}`) && /^[a-dijkμν]$/.test(text)) || (hasEulerClass && /^\p{Lu}$/u.test(plain(stem(kids[i + 2])))))) return true;
  // [ξ, η]^t of two fields: a component of what the bracket makes
  if (isOne && isLetter(signs[0]) && /^[\])]$/.test(signOf(x))) {
    // [X Y Z]^t beside (X Y)^t, whatever t does there
    const many = ofBrackets.get(text);
    const own = heldBefore(kids, i);
    if (many && many.up && many.up >= many.power && !isNumber(own) && !isReckoned(own)) return true;
    if (signOf(x) !== ']') return false;
    let from = i - 1;
    for (let depth = 1; from >= 0; from--) { const sign = signOf(kids[from]); if (sign === ']') depth++; else if (sign === '[' && !--depth) break; }
    const held = kids.slice(from + 1, i);
    return from >= 0 && held.some((k) => signOf(k) === ',') && held.some((k) => isLetter(stem(k)) && [...(above.get(stem(k).text)?.keys() || [])].some((t) => /^\p{L}$/u.test(t))) && (bases.get(text)?.size || 0) > 0;
  }
  // sgn_k^σ beside s_i^σ
  if (isOne && signs[0].type === 'mn' && base?.type === 'mi' && numbered.has(base.text) && !FUNCTIONS.test(base.text)) return true;
  if (base?.type === 'mi' && [...base.text].length > 1) return !FUNCTIONS.test(base.text) && signs.length === 1 && isLetter(stem(signs[0])) && (bases.get(plain(stem(signs[0])))?.size || 0) > 0;
  if (!isLetter(base) || plain(base) === 'e' || signOf(x)) return false;
  if (tuples.has(`${familyOf(x)}^${wordsOf(high)}`)) return true;
  // 2k^ℓ and O(N^n): only what is an index everywhere is one here
  if (!(isOne && INDICES.test(text)) && (kids[i - 1]?.type === 'mn' || isInOrder(kids, i))) return false;
  const own = above.get(base.text) || new Map();
  const { up = 0, power = 0, isSure = false } = exact.get(`${familyOf(x)}^${wordsOf(high)}`) || {};
  if (isOne && /^[1-9]$/.test(text) && counted.has(familyOf(x))) return true;
  // σ^{ε_k} is one thing in all of a paper, and no place shows that it is a power; of r^α most places decide
  if (up && !isSure && (signs.some((k) => isLetter(stem(k)) && lowOf(k)) || (isOne && isLetter(signs[0]) && up > power))) return true;
  // a square stays one: dx² beside the x² of x¹ and x²
  if (up > 2 && up > 3 * power && !/^[2-9]$/.test(wordsOf(high))) return true;
  // Λ_n^{(r − 1)} beside Λ_n^{(r)}
  if (isInBrackets(signs)) return inBrackets.has(familyOf(x));
  if (isOne && isLetter(signs[0])) {
    if (listed.has(base.text)) return true;
    // p^r beside p^θ and p^φ, or beside p^μ
    const others = [...own].filter(([t]) => t !== text && /^\p{L}$/u.test(t));
    if (own.has('μ') || own.has('ν')) return true;
    return power < 3 && others.length > 1 && others.reduce((n, [, many]) => n + many, 0) > 3 && others.length > up + power - 1;
  }
  // T_4^4 and T_3^3 beside T_j^i
  if (isOne && /^\d$/.test(text) && lowOf(x)?.type === 'mn' && plain(lowOf(x)) === text && mixed.has(base.text)) return true;
  // y^1 and y^0 beside y^i or y^2
  if (isOne && /^[01]$/.test(text)) return [...own.keys()].some((t) => /^(?:[ijkabμνλ]|\d)$/.test(t));
  // δ^{−l}_a beside δ^l_a, and a^i b a^{−i} in one formula; k^{−β} is a decay
  if (signs.length === 2 && /^[−-]$/.test(signOf(signs[0])) && isLetter(signs[1])) return beside.has(`${plain(base)}^${plain(signs[1])}`) || (!!lowOf(x) && (own.get(plain(signs[1])) || 0) > 1);
  // H^{−1} and H^{−3/2−ε} beside H^1
  return SPACES.test(plain(base)) && /^[−-]$/.test(signOf(signs[0])) && [...own].some(([t, many]) => many > 1 && /^(?:\d|[sk])$/.test(t));
}

/** Whether two raised signs of one formula must be told alike: y^n and y^k, x^q and (x + y)^q, (…)^M and (…)^N. */
function goTogether(x, y) {
  const [one, other] = [stem(x.base), stem(y.base)];
  // of (k^i)² the square is that of a component, and says nothing of the 0 of k^0
  if (highOf(y.base)) return false;
  if (isLetter(one) && isLetter(other) && plain(one) === plain(other)) return true;
  // (Γ(s))^M and (Γ(1 − s))^{N − M}; the −1 of (…)^{−1} is an inverse beside everything
  if ([x, y].every((k) => /^[\])]$/.test(signOf(k))) && /\p{L}/u.test(wordsOf(highOf(y)))) return true;
  return plain(other) !== 'e' && wordsOf(highOf(x)) === wordsOf(highOf(y));
}

/**
 * Takes the claim of a power from what is an index elsewhere; whether any
 * changed. `near`: the words beside the formula. What stays a power keeps all
 * that goes with it: one formula tells it in one way, too.
 */
function agree(tree, highs, near = '') {
  const [taken, powers] = [[], []];
  const areReckoned = RECKONED.test(near);
  const beside = new Set();
  eachRaised(tree, (x) => { if (highOf(x).upper || !claimsPower(x)) beside.add(`${plain(stem(x.base))}^${wordsOf(highOf(x)).normalize('NFKC')}`); });
  eachRaised(tree, (x, kids, i) => {
    const high = highOf(x);
    if (high.upper || !claimsPower(x)) return;
    const isSure = !areReckoned || INDICES.test(wordsOf(high).normalize('NFKC')) || beside.has(`${plain(stem(x.base))}^${wordsOf(high).normalize('NFKC').replace(/^\s*[−-]\s*/, '')}`);
    (isSure && isIndexElsewhere(x, kids, i, highs, beside) ? taken : powers).push(x);
  });
  for (let at; (at = taken.findIndex((x) => powers.some((y) => goTogether(x, y)))) >= 0;) powers.push(...taken.splice(at, 1));
  for (const x of taken) highOf(x).upper = true;
  return taken.length > 0;
}

module.exports = { agree, highsIn };
