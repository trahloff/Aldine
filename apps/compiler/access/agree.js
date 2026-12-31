/**
 * One paper tells it in one way: where ξ^t is "superscript t" again and again,
 * the one ξ^t that looked like a power beside a 2 is none. Runs last, when
 * every rule has spoken, and only ever takes the claim of a power away:
 * "superscript" is never false.
 */
const { claimsPower, countOf } = require('./speech.js');

const SCRIPTED = /^m(sub|sup|subsup)$/;
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const stem = (x) => (SCRIPTED.test(x?.type) || (x?.type === 'mover' && x.accent) ? stem(x.base) : x?.type === 'mrow' && x.kids.length === 1 ? stem(x.kids[0]) : x);
const isLetter = (x) => x?.type === 'mi' && !x.operator && /^\p{L}$/u.test(x.text);
const partsOf = (x) => [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k])].filter((y) => y && typeof y === 'object');
const flat = (kids) => kids.flatMap((k) => (k.type === 'mspace' ? [] : k.type === 'mrow' ? flat(k.kids) : [k]));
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

/** What the paper has above its letters: how often as a power, and how often not. */
function highsIn(trees) {
  const exact = new Map();
  const above = new Map();
  const inBrackets = new Set();
  const bases = new Map();
  const held = new Map();
  for (const tree of trees) eachRaised(tree, (x) => {
    const [base, high] = [stem(x.base), highOf(x)];
    const isPower = !high.upper && claimsPower(x);
    // (XY)^t
    if (/^[\])]$/.test(signOf(x)) && kidsOf(high).length === 1 && isLetter(kidsOf(high)[0])) {
      const many = held.get(plain(kidsOf(high)[0])) || { up: 0, power: 0 };
      many[isPower ? 'power' : 'up']++;
      held.set(plain(kidsOf(high)[0]), many);
    }
    if (!isLetter(base)) return;
    const key = `${familyOf(x)}^${wordsOf(high)}`;
    const count = exact.get(key) || { up: 0, power: 0 };
    count[isPower ? 'power' : 'up']++;
    exact.set(key, count);
    if (isPower) return;
    const signs = kidsOf(high);
    if (isInBrackets(signs)) inBrackets.add(familyOf(x));
    if (signs.length !== 1 || !(isLetter(signs[0]) || signs[0].type === 'mn')) return;
    const own = above.get(base.text) || new Map();
    own.set(plain(signs[0]), (own.get(plain(signs[0])) || 0) + 1);
    above.set(base.text, own);
    if (isLetter(signs[0])) bases.set(plain(signs[0]), (bases.get(plain(signs[0])) || new Set()).add(base.text));
  });
  return { exact, above, inBrackets, bases, held };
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

/** Whether what stands above is an index, by what the paper has elsewhere. */
function isIndexElsewhere(x, kids, i, { exact, above, inBrackets, bases, held: ofBrackets }, beside) {
  const [base, high] = [stem(x.base), highOf(x)];
  const signs = kidsOf(high);
  const text = plain(signs[0]);
  const isOne = signs.length === 1 && (isLetter(signs[0]) || signs[0].type === 'mn');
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
  if (base?.type === 'mi' && [...base.text].length > 1) return !FUNCTIONS.test(base.text) && signs.length === 1 && isLetter(stem(signs[0])) && (bases.get(plain(stem(signs[0])))?.size || 0) > 0;
  if (!isLetter(base) || plain(base) === 'e' || signOf(x)) return false;
  // 2k^ℓ and O(N^n): only what is an index everywhere is one here
  if (!(isOne && INDICES.test(text)) && (kids[i - 1]?.type === 'mn' || isInOrder(kids, i))) return false;
  const own = above.get(base.text) || new Map();
  const { up = 0, power = 0 } = exact.get(`${familyOf(x)}^${wordsOf(high)}`) || {};
  // a square stays one: dx² beside the x² of x¹ and x²
  if (up > 2 && up > 3 * power && !/^[2-9]$/.test(wordsOf(high))) return true;
  // Λ_n^{(r − 1)} beside Λ_n^{(r)}
  if (isInBrackets(signs)) return inBrackets.has(familyOf(x));
  if (isOne && isLetter(signs[0])) {
    // p^r beside p^θ and p^φ, or beside p^μ
    const others = [...own].filter(([t]) => t !== text && /^\p{L}$/u.test(t));
    if (own.has('μ') || own.has('ν')) return true;
    return power < 3 && others.length > 1 && others.reduce((n, [, many]) => n + many, 0) > 3 && others.length > up + power - 1;
  }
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
