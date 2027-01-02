'use strict';
/**
 * How doubtful ∼, | and ⊥ are at a place: the chance that one told by its bare name has a
 * meaning there, or that the meaning told is a wrong one. All that speaks for and against each
 * meaning, there and in the paper, has its points, the logarithms of odds in halves. They were
 * fitted on 938 places, read by two readers who did not know what is told.
 *
 * They only rank what the author is asked. They tell nothing: on 886 places of papers that no
 * point was fitted on, 9 of 28 words given by them were false. But of the bars by themselves
 * with a doubt below 0.1 they found 2 in 100 to have a meaning, and above 0.6 81 in 100.
 */
const { each: eachElement, textOf } = require('./elements.js');
const { isLeaf, partsOf } = require('./nodes.js');
const { WIDEST } = require('./brackets.js');

const SIGNS = { '∼': 'tilde', '|': 'bar', '∣': 'bar', '⊥': 'perp' };
const SCRIPTED = /^m(?:sub|sup|subsup)$/;
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const stem = (x) => (SCRIPTED.test(x?.type) || (/^m(?:over|under)$/.test(x?.type) && x.accent) ? stem(x.base) : x?.type === 'mrow' && x.kids.length === 1 ? stem(x.kids[0]) : x);
const plain = (x) => (x?.text || '').normalize('NFKC');
const signOf = (x) => (stem(x)?.type === 'mo' ? stem(x).text : '');
const isSign = (x, signs) => x?.type === 'mo' && !!x.text && signs.includes(x.text);
const isLetter = (x) => stem(x)?.type === 'mi' && /^\p{L}$/u.test(plain(stem(x)));
const isCapital = (x) => isLetter(x) && /^\p{Lu}$/u.test(plain(stem(x)));
const isNumber = (x) => x?.type === 'mn';
const isOpening = (x) => /^[([{⟨]$/.test(signOf(x));
const isClosing = (x) => /^[)\]}⟩]$/.test(signOf(x));
const flat = (kids) => kids.flatMap((k) => (k.type === 'mrow' && !k.named && !k.said ? flat(k.kids) : k.type === 'mspace' ? [] : [k]));
const holds = (x, is) => !!x && (is(x) || partsOf(x).some((y) => holds(y, is)));
const signsIn = (x) => (!x ? '' : isLeaf(x.type) ? x.text || '' : partsOf(x).map(signsIn).join(''));
const letters = (list) => new Set(list.flatMap((x) => [...signsIn(x).normalize('NFKC')].filter((c) => /\p{L}/u.test(c))));
const RELATIONS = '=<>≤≥⩽⩾≠≈≃∼≅≡∝≪≫→⟶↦⇒⟹⇔⟺∈∉∋⊂⊆⊃⊇≺≻≼≽⪯⪰≾≿';
const LAW = /^(?:[𝒩𝓝𝒰𝒫𝒟𝒢ℬℰℒ]|[NUPDFGQ]|𝒢𝒫|Beta|Gamma|Bern\w*|Pois\w*|Unif\w*|Dir\w*|Exp\w*|Bin\w*|Cat\w*|InvGamma|IG|GP|Geom\w*|Weibull|Lap\w*|Normal|Cauchy|Wishart|Multi\w*|Student\w*|LogNormal)$/u;
const CHANCE = /^(?:[pPqQfFEHIHℙ𝔼ππρ]|Pr|Prob|Var|Cov|KL|DKL|CATE|ATE)$/u;

/** Points for each meaning; `none`: there is nothing to tell but the name. */
const POINTS = {
  tilde: {
    distributed: { start: -1.5, 'mostly elsewhere: distributed': 3, 'near: law': 3, 'script letter right': 2.5, 'elsewhere: distributed': 2, 'name of a law right': 2, 'list left': 1.5, 'call right': 1, 'near: condition': 1, 'upright right': 1, 'its letters again right': 0.5 },
    about: { start: -1.5, 'elsewhere: about': 2.5, 'nothing left': 2.5, 'near: size': 2, 'number right': 2, 'paper, often: size': 1.5, 'mostly elsewhere: about': 1, 'whole row': 1 },
    scales: { start: -1.5, 'near: limit': 2, 'paper, often: growth': 2, 'equals in row': 1.5, 'grows before': 1.5, 'near: growth': 1.5, 'elsewhere: scales': 1, 'near: size': 1, 'nothing left': 1, 'power right': 1, 'exponential right': 0.5, 'index left': 0.5 },
    asymptotic: { start: -3.5, 'near: limit': 3.5, 'paper, often: limit': 2.5, 'call left': 2, 'fraction within right': 2, displayed: 1, 'exponential right': 1, 'power right': 1, 'elsewhere: asymptotic': 0.5, 'grows before': 0.5, 'long right': 0.5 },
    equivalent: { start: -2.5, 'near: classes': 3, 'paper, often: classes': 3, 'more of them in row': 1.5, 'its letters again right': 1, alone: 0.5, 'whole row': 0.5 },
    none: { start: -1, alone: 4, raised: 4 },
  },
  bar: {
    given: { start: -3, 'ℙ or 𝔼 before': 5, 'mostly elsewhere: given': 2.5, 'near: condition': 2.5, 'call of a chance': 2, 'in a call': 2, 'near: law': 1.5, 'paper, often: condition': 1.5, 'paper, often: law': 1.5, 'little before': 1, 'whole row': 1, 'no letter in common': 0.5 },
    such: { start: -4, 'in a brace': 3.5, 'statement behind': 3, 'letters again behind': 2, 'little before': 2, displayed: 1.5, 'elsewhere: such': 1, 'mostly elsewhere: such': 0.5 },
    divides: { start: -4.5, 'whole row': 5, 'number left': 4, 'paper, often: divisors': 2, 'one thing right': 1.5, 'small letter left': 1.5 },
    restricted: { start: 0, 'has an index': 6, 'script letter left': 4, 'elsewhere: restricted': 2, 'paper, often: restriction': 1.5, 'near: maps': 1, 'near: restriction': 0.5 },
    evaluated: { start: -0.5, 'has an index': 5.5, 'value in index': 4, 'fraction left': 3, 'derivative in row': 2, 'paper, often: value': 2, 'near: value': 1, 'elsewhere: evaluated': 0.5 },
    none: { start: 0, 'two bounds': 5.5, displayed: 2, 'more bars in row': 2, alone: 1.5, 'elsewhere: no word': 1.5, 'mostly elsewhere: no word': 1.5, 'index right': 1, 'near: cost': 1, 'nothing right': 1, 'upright right': 0.5 },
  },
  perp: {
    independent: { start: -2, 'paper, often: independent': 6.5 },
    orthogonal: { start: -1, 'near: orthogonal': 5, 'paper, often: orthogonal': 3, 'paper: orthogonal': 1, 'typed as relation': 0.5 },
    none: { start: -2, 'nothing left': 9, 'nothing right': 4.5, 'a name or mark': 1, alone: 1, raised: 0.5 },
  },
};

/** What the words beside a sign and those of the whole paper may speak of. */
const TOPICS = {
  law: /\b(?:densit|distribut(?!iv)|probab|likelihood|posterior|priors?\b|laws?\b|random|drawn?\b|draws\b|sampl|propos|i\.?\s?i\.?\s?d\b|nois[ey]|generate)/i,
  condition: /\b(?:condition(?:al|ed|ing)|given\b|posterior|likelihood|entrop|mutual information|expectation|predict)/i,
  size: /\b(?:about|approximately|roughly|around|near(?:ly)?|typical(?:ly)?|order of|magnitude|estimated?|of order)\b/i,
  growth: /\b(?:scal(?:e|es|ing)|proportional|grow(?:s|th)?|decay(?:s|ing)?|behav(?:e|es|ing|ior|iour)|power[- ]law|goes (?:as|like|down|up)|varies as)\b/i,
  limit: /\b(?:asymptot\w*|limit|tends? to|goes to|at infinity|leading[- ]order|near infinity|boundary condition|Weyl)\b|\b(?:as|for|when)\s[^.;]{0,40}→\s?[+-−]?\s?(?:∞|0)|\blarge\b/i,
  classes: /\b(?:equivalen\w*|class(?:es)?|relation|conjugate|homotop\w*|isotop\w*|cobordant|identif\w*|indifferen\w*|preferen\w*)\b/i,
  orthogonal: /\b(?:orthogonal\w*|perpendicular|normal|transverse|orthonormal|complement)\b/i,
  independent: /\b(?:in)?dependen(?:t|ce|cies)\b/i,
  maps: /\b(?:compos(?:ed?|ing|itions?)|maps?|morphisms?|functions?|functors?|operators?)\b/i,
  divisors: /\b(?:divid\w*|divisors?|divisible|primes?|multiples?|coprime)\b/i,
  restriction: /\b(?:restrict\w*|induced|subgraphs?|subspaces?|domain|trace)\b/i,
  value: /\b(?:evaluat\w*|derivatives?|differentiat\w*|horizon|boundary|fixed point|initial|at the point)\b/i,
  cost: /\b(?:cardinality|complexity|number of|size)\b/i,
};

/** The two sides of a sign in its row, each up to a relation, a comma or the bracket that holds it. */
function sidesOf(row, i) {
  const side = (step) => {
    const part = [];
    for (let n = i + step, depth = 0; row[n] && part.length < WIDEST; n += step) {
      if (isOpening(row[n])) depth += step;
      else if (isClosing(row[n])) depth -= step;
      if (depth < 0 || row[n].type === 'mtext' || (!depth && isSign(row[n], `${RELATIONS},;:`))) break;
      part.push(row[n]);
    }
    return step < 0 ? part.reverse() : part;
  };
  return [side(-1), side(1)];
}

/** The rows of a tree, and the signs that stand alone in an index or as the whole. */
function rowsOf(tree) {
  const rows = [];
  const below = (y, where) => { for (const z of partsOf(y)) if (z !== y.base || z.kids) visit(z, z === y.script || z === y.low || z === y.high ? 'raised' : where); };
  const visit = (x, where) => {
    // a sign in a cell of its own has its sides in the cells beside it
    const lines = x.type === 'mtable' ? x.rows.map((cells) => flat(cells.filter(Boolean))) : [x.kids ? flat(x.kids) : [x]];
    for (const row of lines) {
      rows.push({ row, where });
      for (const y of row) if (y.type === 'mtable') visit(y, where); else below(y, where);
    }
  };
  if (tree) visit(tree, 'line');
  return rows;
}

const NEUTRAL = /^(?:|tilde(?: sign)?|vertical bar|perp(?:endicular sign)?|circle(?: sign)?|much-(?:less|greater)-than sign)$/;

/** The names of what is seen at one sign. */
function seenAt({ kind, k, x, row, i, where, isDisplay, before, behind }) {
  const here = new Set();
  const see = (is, what) => { if (is) here.add(what); };
  const [last, next] = [row[i - 1], row[i + 1]];
  const [left, right] = sidesOf(row, i);
  const near = `${before.slice(-160).split(/[.;]\s/).at(-1)} ${behind.slice(0, 110).split(/[.;](?:\s|$)/)[0]}`;
  for (const [topic, is] of Object.entries(TOPICS)) see(is.test(near), `near: ${topic}`);
  see(where === 'raised', 'raised');
  see(row.length === 1, 'alone');
  see(isDisplay, 'displayed');
  see(!left.length, 'nothing left');
  see(!right.length, 'nothing right');
  see(right.length > 3, 'long right');
  see(row.length === left.length + right.length + 1, 'whole row');
  const [l, r] = [letters(left), letters(right)];
  see(l.size > 0 && r.size > 0 && ![...r].some((c) => l.has(c)), 'no letter in common');
  see(!!stem(next)?.upright && !!stem(next).text, 'upright right');
  if (kind === 'tilde') {
    const first = stem(right[0]);
    see(/\b(?:scales?|behaves?|decays?|grows?|goes|varies|falls?|drops?|asymptotics?|obeys?|satisfies)(?:\s+(?:as|like|down|up|roughly|then))*\s*$/i.test(before), 'grows before');
    see(LAW.test(plain(first)) || LAW.test(first?.text || ''), 'name of a law right');
    see(/[𝒜-𝓏𝓐-𝔃ℬℰℱℋℐℒℳℛ]/u.test(stem(next)?.text || ''), 'script letter right');
    see(left.some((y) => isSign(y, '…,')) || row.slice(0, i).some((y) => isSign(y, ',')), 'list left');
    see(l.size > 0 && [...l].every((c) => r.has(c)), 'its letters again right');
    see(!!lowOf(last), 'index left');
    see(isSign(left[1], '(['), 'call left');
    see(isSign(right[1], '(['), 'call right');
    see(isNumber(right[0]) || (isSign(right[0], '−+') && isNumber(right[1])), 'number right');
    see(right.some((y) => highOf(y) && !highOf(y).upper), 'power right');
    see(right.some((y) => /^(?:exp|log|ln)$/.test(stem(y)?.text || '') || (plain(stem(y)) === 'e' && highOf(y))), 'exponential right');
    see(right.some((y) => y.type === 'mfrac'), 'fraction within right');
    see(row.some((y) => isSign(y, '=')), 'equals in row');
    see(row.some((y, n) => n !== i && isSign(y, '∼')), 'more of them in row');
  }
  if (kind === 'bar') {
    let open = -1;
    for (let n = i - 1, depth = 0; n >= 0; n--) { if (isClosing(row[n])) depth++; else if (isOpening(row[n])) { if (!depth) { open = n; break; } depth--; } }
    const end = row.findIndex((y, n) => n > i && isClosing(y) && !row.slice(i + 1, n).some(isOpening));
    const inner = row.slice(open + 1, i);
    const beyond = row.slice(i + 1, open >= 0 && end > 0 ? end : undefined);
    see(open >= 0 && signOf(row[open]) === '{', 'in a brace');
    see(open > 0 && !isSign(row[open - 1], `${RELATIONS},+−·×/`) && signOf(row[open]) !== '{', 'in a call');
    see(open > 0 && CHANCE.test(plain(stem(row[open - 1]))), 'call of a chance');
    see(row.slice(0, i).some((y) => /^[ℙ𝔼]$|^Pr$/u.test(stem(y)?.text || '')), 'ℙ or 𝔼 before');
    see(beyond.some((y) => isSign(y, '=<>≤≥⩽⩾≠∈∉')), 'statement behind');
    see([...letters(inner)].some((c) => letters(beyond).has(c)), 'letters again behind');
    see(inner.length === 1 || (inner.length === 3 && isSign(inner[1], ',')), 'little before');
    see(row.some((y, n) => n !== i && /^[|∣]$/.test(signOf(y)) && !y.pair), 'more bars in row');
    see(right.length === 1, 'one thing right');
    see(isNumber(last), 'number left');
    see(isLetter(last) && !isCapital(last), 'small letter left');
    see(/[𝒜-𝓏𝓐-𝔃ℬℰℱℋℐℒℳℛ]/u.test(stem(last)?.text || ''), 'script letter left');
    see(stem(last)?.type === 'mfrac', 'fraction left');
    see(!!lowOf(next), 'index right');
    if (x.type !== 'mo') {
      see(true, 'has an index');
      see(/=|→/.test(signsIn(lowOf(x))), 'value in index');
      see(!!highOf(x), 'two bounds');
      see(row.slice(0, i).some((y) => (y.type === 'mfrac' && /^[d∂𝑑𝜕]/u.test(signsIn(y.bottom))) || isSign(stem(y), '∂∇') || plain(stem(y)) === '∂'), 'derivative in row');
    }
  }
  if (kind === 'perp') {
    see(!last && !next, 'a name or mark');
    see(k.role === 'rel', 'typed as relation');
  }
  if (NEUTRAL.test(k.said || '')) here.add('no word yet');
  return here;
}

/** All of these signs in a paper, each with what is seen there; `words` of the text count once for the paper. */
function placesOfSigns(doc) {
  const places = [];
  const all = [];
  eachElement(doc, (x) => {
    const kids = x.kids || [];
    if (!kids.some((k) => k.role === 'Formula' && k.tree)) return;
    const texts = kids.map((k) => (k.role === 'Formula' && k.tree ? ` ${signsIn(k.tree)} ` : textOf(k)));
    kids.forEach((f, n) => {
      if (f.role !== 'Formula' || !f.tree || !/[∼|∣⊥]/.test(signsIn(f.tree))) return;
      let [before, behind] = ['', ''];
      for (let m = n - 1; m >= 0 && before.length < 240; m--) before = texts[m] + before;
      for (let m = n + 1; m < texts.length && behind.length < 200; m++) behind += texts[m];
      for (const { row, where } of rowsOf(f.tree)) if (row[0]?.type !== 'mtable' || row.length > 1) row.forEach((y, i) => {
        const k = y.type === 'mo' ? y : SCRIPTED.test(y.type) && stem(y)?.type === 'mo' ? stem(y) : null;
        const kind = k && SIGNS[k.text];
        if (!kind || (kind === 'bar' && (k.pair || k.fence || y.pair))) return;
        // a row may be as long as a paper
        const from = Math.max(0, i - WIDEST);
        all.push({ kind, k, x: y, row: row.length > WIDEST ? row.slice(from, i + WIDEST) : row, i: row.length > WIDEST ? i - from : i, where, isDisplay: !!f.display, before, behind });
      });
    });
  });
  if (!all.length) return places;
  const text = doc.map(textOf).join('\n');
  const paper = new Set();
  for (const [topic, is] of Object.entries(TOPICS)) { const n = (text.match(new RegExp(is.source, 'gi')) || []).length; if (n) paper.add(`paper: ${topic}`); if (n > 5) paper.add(`paper, often: ${topic}`); }
  const words = {};
  for (const { kind, k } of all) { const w = NEUTRAL.test(k.said || '') ? 'no word' : k.said; (words[kind] ||= {})[w] = (words[kind][w] || 0) + 1; }
  for (const place of all) {
    const here = seenAt(place);
    for (const w of paper) here.add(w);
    const told = Object.entries(words[place.kind]);
    const count = told.reduce((n, [, m]) => n + m, 0);
    for (const [w, n] of told) { const own = (NEUTRAL.test(place.k.said || '') ? 'no word' : place.k.said) === w; if (n - own > 0) here.add(`elsewhere: ${w}`); if (count > 1 && (n - own) / (count - 1) > 0.5) here.add(`mostly elsewhere: ${w}`); }
    places.push({ ...place, here });
  }
  return places;
}

/** What the words of the rules before mean. */
const MEANINGS = new Map(Object.entries({
  distributed: ['is distributed as'], about: ['is about', 'about', 'is of the order of'], scales: ['scales as'], asymptotic: ['is asymptotically equal to'], equivalent: ['is equivalent to', 'is indifferent to', 'equivalence', 'is similar to'],
  given: ['given', 'relative to'], such: ['such that'], divides: ['divides'], restricted: ['restricted to'], evaluated: ['evaluated at'],
  orthogonal: ['is perpendicular to', 'is orthogonal to'], independent: ['is independent of'],
}).flatMap(([meaning, words]) => words.map((word) => [word, meaning])));
/** What is seen, with our words by their meaning. */
const named = (seen) => { const [, kind, word] = /^((?:mostly )?elsewhere: )(.*)$/.exec(seen) || []; return kind && MEANINGS.has(word) ? kind + MEANINGS.get(word) : seen; };

/** The share of each meaning. */
function sharesOf(kind, here) {
  const seen = new Set([...here].map(named));
  const odds = Object.entries(POINTS[kind]).map(([meaning, { start, ...of }]) => { let sum = start; for (const what of seen) sum += of[what] || 0; return [meaning, Math.exp(sum)]; });
  const all = odds.reduce((sum, [, n]) => sum + n, 0);
  return Object.fromEntries(odds.map(([meaning, n]) => [meaning, n / all]));
}

/** A word of the rules had its own reason, which has no points here: three in ten of what speaks against it are right. */
const AGAINST_A_WORD = 0.3;
/** Gives each of these signs its `doubt`, from 0 to 1. */
function doubtSigns(doc) {
  for (const { k, kind, here } of placesOfSigns(doc)) {
    const shares = sharesOf(kind, here);
    const own = MEANINGS.get(k.said);
    const doubt = here.has('no word yet') ? 1 - shares.none : own in shares ? AGAINST_A_WORD * (1 - shares[own]) : 0;
    k.doubt = Math.round(doubt * 100) / 100;
  }
}

module.exports = { doubtSigns };
