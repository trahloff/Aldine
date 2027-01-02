/**
 * What a sign means that only the whole formula tells: whether μ above is an
 * index or a power, [A] an amount or an argument. For each, some reader would
 * say something else than the author means. `said` holds words and `aloud`
 * those for readers of the MathML alone; `upper` makes a script an index;
 * `plainly` has a bracket said as it stands; `isCutOff` parts something from
 * what stands before it, whose factor or argument it is not, and `isApplied`
 * makes it the argument.
 */

const { WIDEST, bracketsIn, endsOfPairs, kept } = require('./brackets.js');
const { closeBinomials, wordOf } = require('./speech.js');
const { partsOf } = require('./nodes.js');

const SCRIPTED = /^m(sub|sup|subsup)$/;
const lowOf = (x) => (x.type === 'msub' ? x.script : x.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null);
const bodyOf = (x) => (SCRIPTED.test(x?.type) || (x?.type === 'mover' && x.accent) ? bodyOf(x.base) : x);
const isNothing = (x) => !x || (x.type === 'mrow' && !x.kids.length);
const each = (x, visit) => { visit(x); for (const y of partsOf(x)) each(y, visit); };

const plain = (x) => (x?.text || '').normalize('NFKC');
const isLetter = (x) => x?.type === 'mi' && !x.operator && /^\p{L}$/u.test(x.text);
const isGreek = (x) => isLetter(x) && /^[α-ω]$/u.test(plain(x));
const isCapital = (x) => isLetter(x) && /^\p{Lu}$/u.test(plain(x));
/** ℂ, 𝒪, 𝔭: the letters of structures. */
const isStructure = (x) => isLetter(x) && /[ℂℋℌℍℐℑℒℕℙℚℛℜℝℤℨℬℭℰℱℳ\u{1d49c}-\u{1d56b}]/u.test(x.text);
const isSign = (x, signs) => x?.type === 'mo' && signs.includes(x.text);
const signOf = (k) => (k.type === 'mo' ? k.text : SCRIPTED.test(k.type) && k.base?.type === 'mo' ? k.base.text : '');
/** Of the formula at hand: the brackets of a row, and the ends of its pairs. */
let [brackets, ends] = [null, null];
/** The number of the bracket that closes the one at `i`, or -1, also when it holds too much. */
const closing = (kids, i) => { const to = brackets(kids).to[i]; return to - i > WIDEST ? -1 : to; };
/** What tells whether two brackets hold the same. */
const keyOf = (kids) => JSON.stringify(kids, (k, v) => (['said', 'pair', 'role', 'apart'].includes(k) ? undefined : v));

/** A relation as an index is its name: Γ^≠ is no "Γ to the is not equal to". */
function nameRelation(x) {
  const high = highOf(x);
  for (const sign of [high, lowOf(x)]) {
    if (sign?.type !== 'mo' || sign.said || !RELATES.test(sign.text)) continue;
    const words = wordOf(sign.text).replace(/^is (an? )?/, '');
    if (words === wordOf(sign.text) && sign !== high) continue;
    sign.said = words;
    if (sign === high) high.upper = true;
  }
}

/** What a formula tells of itself. */
function factsOf(tree) {
  // the letters it sums over, Greek ones that are an index alone, and those of exponents like 1 − α
  const [summed, greek, counted] = [new Set(), new Set(), new Set()];
  // what stands in square brackets by itself
  const amounts = new Set();
  let [isGeometry, isModular] = [false, false];
  each(tree, (x) => {
    // triangles, angles and segments
    if (/^[△▵]$/.test(x.text) || (x.kids || []).some((k, i) => isSign(k, '∠∡') && isLetter(x.kids[i + 1])) || (x.type === 'mover' && x.accent && x.base?.type === 'mrow' && x.base.kids.length === 2 && x.base.kids.every(isCapital))) isGeometry = true;
    if (x.text === 'mod') isModular = true;
    const above = highOf(x)?.kids || [];
    if (above.some((y) => y.type === 'mn')) for (const y of above) if (isLetter(y)) counted.add(y.text);
    const low = lowOf(x) || (/^m(under|underover)$/.test(x.type) ? x.low || x.script : null);
    if (low && x.base?.type === 'mo') each(low, (y) => { if (isLetter(y)) summed.add(y.text); });
    if (isGreek(low)) greek.add(low.text);
    (x.kids || []).forEach((k, i) => {
      if (!isSign(k, '[')) return;
      const to = closing(x.kids, i);
      const last = x.kids[i - 1];
      if (to > i + 1 && (!last || (last.type === 'mo' && !/^[)\]}]$/.test(last.text)))) amounts.add(keyOf(x.kids.slice(i + 1, to)));
    });
  });
  return { summed, greek, counted, amounts, isGeometry, isModular };
}

/** Relations and arrows: nothing above one is a power. */
const RELATES = /^[=<>←-⇿∈-∍∝∼-⊋⊏-⊒⊢⊣⊦-⊯⊰-⊷⋍⋐⋑⋖-⋡⟵-⟿⩽-⫌⫝]\u0338?$/u;
/** Whether what stands above is one of many or a name, and no power; meaning.js knows the indices of tensors. */
function isIndexAbove(x, { summed, greek, counted }) {
  const [low, high] = [lowOf(x), highOf(x)];
  const { base } = x;
  if (base.type === 'mo') return RELATES.test(base.text) && (isLetter(high) || high.type === 'mrow');
  if (base.text === 'e' || !['mi', 'mover', 'mo'].includes(base.type)) return false;
  // H¹, Σ⁰₁: nobody writes the first power
  if (high.type === 'mn') return isCapital(base) && (high.text === '1' || (high.text === '0' && !!low));
  // an interpretation φ^𝓜, ω₁^{CK}
  if (isCapital(high) && isStructure(high)) return true;
  if (low && high.type === 'mrow') return high.kids.length > 1 && high.kids.every(isCapital);
  if (!isLetter(high) || summed.has(high.text) || /^[ℝℂℚℤℕ]$/.test(base.text)) return false;
  // the expected πᵉ at a time, the levels Σ₂ᵖ of a hierarchy
  if (low && ((high.text === 'e' && !high.upright) || (/^[ΣΠΔ]$/.test(plain(base)) && low.type === 'mn'))) return true;
  return isGreek(high) && greek.has(high.text) && !counted.has(high.text);
}

/** A number before a letter: in ²³⁸₉₂U and ²P₁ nothing has a power. */
function readBefore(k) {
  if (!SCRIPTED.test(k.type) || !isNothing(k.base) || highOf(k)?.type !== 'mn') return;
  highOf(k).upper = true;
}

/** The lines of what is typed over each other without a line, {a \\atop b} or an array of one column; null for all else. */
function linesOf(x) {
  const own = (y) => (y?.type === 'mrow' && !y.fenced && y.kids.filter((k) => !isBlank(k)).length === 1 ? own(y.kids.find((k) => !isBlank(k))) : y);
  if (x.type === 'mfrac') return x.bar || x.isChosen ? null : [x.top, x.bottom].map(own);
  if (x.type !== 'mtable' || x.lines) return null;
  const rows = x.rows.map((row) => row.map(own).filter((cell) => cell && !isBlank(cell)));
  return rows.length > 1 && rows.every((row) => row.length === 1) ? rows.map(([cell]) => cell) : null;
}
const isBlank = (k) => k.type === 'mspace' || (k.type === 'mtext' && !k.text.trim()) || (k.type === 'mrow' && k.kids.every(isBlank));
/** Cases set by hand, behind a brace that nothing closes: the values over each other, and beside them the conditions, are read line by line. */
function joinCases(x) {
  const at = x.kids.findIndex((k) => isSign(k, '{') && k.fence);
  if (at < 0) return;
  const rest = x.kids.slice(at + 1).filter((k) => !isBlank(k) && !(k.type === 'mo' && !k.text) && !(k.type === 'mspace'));
  const stacks = rest.map(linesOf);
  if (!stacks.length || stacks.length > 2 || stacks.some((lines) => !lines || lines.length !== stacks[0].length) || (stacks.length === 1 && rest[0].type === 'mtable')) return;
  x.kids = [...x.kids.slice(0, at + 1), { type: 'mtable', rows: stacks[0].map((_, n) => stacks.map((lines) => lines[n])) }, ...x.kids.slice(at + 1).filter((k) => k.type === 'mo' && !k.text)];
}
const isGroupWithFraction = (k) => k.type === 'mrow' && !k.fenced && !k.named && !k.said && !k.isWord && k.kids.length === 2 && isSign(k.kids[0], '+−-±') && k.kids[1].type === 'mfrac' && !!k.kids[1].bar;
/** What the bracket that ends at `i`, or begins there, holds; null for none. */
function heldAt(kids, i, step) {
  if (kids[i]?.type === 'mrow' && isSign(kids[i].kids[0], '(')) return kids[i].kids.slice(1, -1).flatMap((k) => (k.type === 'mrow' ? k.kids : [k]));
  if (!isSign(bodyOf(kids[i]), step < 0 ? ')' : '(')) return null;
  for (let [k, depth] = [i, 0]; k >= 0 && k < kids.length && Math.abs(k - i) < 60; k += step) {
    if (isSign(bodyOf(kids[k]), step < 0 ? ')' : '(')) depth++; else if (isSign(bodyOf(kids[k]), step < 0 ? '(' : ')') && !--depth) return kids.slice(Math.min(i, k) + 1, Math.max(i, k));
  }
  return null;
}
/**
 * ℤ/2, 𝒪/ϖ², 𝔤/𝔥, k[x]/(f), M/xM and (J + K)/K divide nothing by anything, and "over"
 * would be the word of a fraction; where all are numbers after all the name of
 * the sign is true as well.
 */
function isQuotient(kids, i) {
  const [last, next] = [kids[i - 1], kids[i + 1]];
  const [before, after] = [bodyOf(last), bodyOf(next)];
  if (!before || !after) return false;
  const isFraktur = (x) => isLetter(x) && /^[ℭℌℑℜℨ\u{1d504}-\u{1d537}\u{1d56c}-\u{1d59f}]$/u.test(x.text);
  if ((isStructure(before) && isCapital(before)) || isFraktur(before) || isFraktur(after)) return true;
  const held = heldAt(kids, i + 1, 1);
  if (isSign(before, ']') && (held || isCapital(after))) return true;
  if (isCapital(before) && isLetter(next) && !isCapital(next) && isLetter(kids[i + 2]) && kids[i + 2].text === before.text) return true;
  if (isCapital(before) && held && (held.length === 1 || held.some((k) => isSign(k, ',')))) return true;
  // the torsion of a group
  if (after.upright && /^tors?$/i.test(after.text)) return true;
  const isOfStructures = (held) => !!held?.length && held.every((k) => isSign(k, '+×⊕⊗∩∪⨯') || isCapital(bodyOf(k)) || isStructure(bodyOf(k)));
  return isCapital(after) && isOfStructures(heldAt(kids, i - 1, -1));
}

/** Words for a sign between `last` and `next`. */
function readBetween(k, last, next, known) {
  if (k.type !== 'mo' || k.said || !last || !next) return;
  const [before, after] = [bodyOf(last), bodyOf(next)];
  if (!before || !after) return;
  // p·x and CuSO₄·5H₂O are no product of numbers, as one with a fraction is, and ∇· is a divergence
  if (/^[·⋅]$/.test(k.text) && before.text !== '∇' && before.type !== 'mn' && (after.type !== 'mn' || before.upright) && ![before, after].some((y) => y.type === 'mfrac' || isSign(y, '∑∏∫'))) k.said = 'dot';
  // L/K and ℤ/nℤ divide nothing
  if (k.text === '/' && (isStructure(last) || isStructure(next) || [last, next].every((y) => isCapital(y) && !y.upright))) k.aloud = 'over';
  // G/N, S³/Γ and W/Z: only the paper tells whether these are numbers (paper.js)
  if (k.text === '/' && [before, after].every((y) => (isCapital(y) && (!y.upright || /^[Α-Ω]$/.test(y.text))) || isStructure(y))) k.isOfCapitals = true;
  // what works on a matrix, 𝒪 ∘ 𝐀, is no map behind another
  if (k.text === '∘' && isStructure(last) && /^[\u{1d400}-\u{1d419}\u{1d468}-\u{1d481}]$/u.test(after.text || '')) k.said = 'circle';
  if (k.text === '≅') k.said = known.isGeometry ? 'is congruent to' : 'is isomorphic to';
  // a definition and f ≡ c have both sides the same; two structures, 𝒜 ≡ ℬ, are not
  if (k.text === '≡' && (known.isModular || [last, next].every((y) => isLetter(y) && /^[\p{Lu}]$/u.test(y.text.normalize('NFKC')) && !/^[\p{Script=Latin}\p{Script=Greek}]$/u.test(y.text)))) k.said = 'is equivalent to';
  // bits are added, spaces summed
  const isBit = (y) => y.type === 'mn' || (isLetter(y) && !isCapital(y) && !isStructure(y));
  const isDots = (y) => /^[…⋯]$/.test(y.text || '');
  if (k.text === '⊕' && [before, after].some(isBit) && [before, after].every((y) => isBit(y) || isDots(y))) k.said = 'circled plus';
}

/** Whether [A] is an amount, as in k[A], and no argument. */
const isAmount = (held, { amounts }) => {
  const [one] = held.map(bodyOf);
  return amounts.has(keyOf(held)) || (held.length === 1 && one.type === 'mi' && one.upright && !one.operator && /^\p{Lu}/u.test(one.text));
};
const MEANS = /^(E|P|Pr|Var|Cov|var|cov)$/;
/** Whether what braces hold is shown to be a set: {x, y} = 0 may be a bracket, {x} a fractional part. MathCAT does not say where a set ends: before ∪ and × its braces are named. */
const isSet = (held, last, next) => held.filter((y) => isSign(y, ',')).length > 1
  || held.some((y) => y.type === 'mn' || y.type === 'mtext' || isSign(y, '|∣:…⋯'))
  || isSign(last, '∈∉∋⊂⊆⊊⊃⊇=∪∩∖×\\≔') || isSign(next, '⊂⊆∈∉')
  // {X ∈ A} and {S < a} are events
  || held.some((y) => isSign(y, '=<>≤≥≠∈∉⊂⊆'));
/** Whether braces with the power `high` hold a number: a set has no root and no inverse, and {0, 1}ⁿ no sum in it. */
const isRaised = (held, high) => !!high && !held.some((y) => isSign(y, ',;:…⋯=<>≤≥≠∈∉⊂⊆') || (isSign(y, '|∣') && !y.pair))
  && (high.type === 'mfrac' || !!high.kids?.some((y, i) => y.type === 'mfrac' || y.text === '/' || (!i && isSign(y, '−-'))) || held.some((y) => isSign(y, '+−')));
/** Whether what brackets behind `last`, a letter behind `quantifier`, hold is neither a factor of it nor its argument. */
const standsAlone = (held, last, quantifier) => held[0]?.text === 'mod'
  || (/^[∃∀]$/.test(quantifier?.text) && isLetter(last) && held.some((y) => isSign(y, '=<>≤≥≠∈∼≈≡∧∨→⇒↔')))
  // g^{λσ}(a + b)
  || (!!last && highOf(last)?.type === 'mrow' && highOf(last).kids.every(isGreek) && held.some((y) => isSign(y, '+−')));
/** What the bracket at `i` holds, and what it is to its neighbours. */
function readBracket(kids, i, known) {
  const k = kids[i];
  const to = isSign(k, '([{') ? closing(kids, i) : -1;
  if (to < 0) return;
  const [last, next, held] = [kids[i - 1], kids[to + 1], kids.slice(i + 1, to)];
  const isScripted = SCRIPTED.test(kids[to].type);
  if (k.text === '[' && isLetter(bodyOf(last))) {
    // E[X]² is no product
    if (MEANS.test(plain(last))) k.isApplied = isScripted;
    else if (!isScripted && isAmount(held, known)) k.plainly = k.isCutOff = true;
  }
  if (k.text === '{' && held.length && !k.noSet && (isRaised(held, highOf(kids[to])) || !isSet(held, last, next))) k.plainly = true;
  if (k.text !== '(') return;
  if (standsAlone(held, last, kids[i - 2])) k.isCutOff = true;
  // (λx.M)N and R(X,Y)Z are applied, not multiplied
  if (!isScripted && isLetter(bodyOf(next)) && (held[0]?.text === 'λ' || ([last, ...held.filter((y) => !isSign(y, ',')), next].every((y) => isCapital(bodyOf(y))) && held.some((y) => isSign(y, ','))))) next.isCutOff = true;
}

/** The bars of ‖x‖₂: "the magnitude of x sub 2" is one of x₂. */
function readNorm(kids, k) {
  if (!/^[‖∥]$/.test(k.text) || !k.pair) return;
  const mate = kids[ends(kids).get(k.pair)];
  if (mate !== k && lowOf(mate)) k.plainly = true;
}

/** Signs with a name some readers do not know: ◇p, ℂℙⁿ. */
function readName(k, next) {
  if (/^[♢◇]$/.test(k.text)) k.said = 'diamond';
  if (/^[ℂℝℍℚ]$/.test(k.text) && bodyOf(next)?.text === 'ℙ') k.said = `blackboard capital ${plain(k)}`;
}

const TO = ['right', 'up', 'left', 'down'];
/** What a turned sign is called: the open right arrow turned to the left by a quarter is an open up arrow, an = by an eighth is slanted. */
function turnedWord({ text, turned }) {
  const word = wordOf(text).replace(/^is (an? )?/, '');
  if (turned % 90) return `slanted ${word}`;
  const other = word.replace(/\b(right|up|left|down)\b/g, (side) => TO[(TO.indexOf(side) + turned / 90) % 4]);
  return other === word || /\bleft right\b/.test(word) ? `turned ${word}` : other;
}

/** Says of the signs in a formula's tree, where meaning.js has been, what they mean by all the rest of it. */
/** Whether the rows are lines of one derivation, a = b + c set in columns: one of the columns holds nothing but the = of some of them. */
const areLines = (rows) => {
  const inCell = (c) => (c?.type === 'mrow' ? c.kids.flatMap(inCell) : c && c.type !== 'mspace' ? [c] : []);
  const cells = rows.map((r) => r.map(inCell));
  const isRelation = (all) => all.length === 1 && isSign(all[0], '=≤≥<>≡≔⩽⩾≈∼⇒⇔');
  return rows.length > 1 && cells[0].some((_, n) => n < cells[0].length - 1 && cells.some((r) => isRelation(r[n] || [])) && cells.every((r) => !r[n]?.length || isRelation(r[n])));
};

function clarify(tree) {
  if (!tree) return tree;
  brackets = kept((kids) => bracketsIn(kids, signOf, signOf));
  ends = kept(endsOfPairs);
  const known = factsOf(tree);
  let hasQuotient = false;
  const visit = (x) => {
    if (x.kids) joinCases(x);
    // {−1/g} ν typed as a group of its own: what follows it follows its fraction
    if (x.kids?.some((k, i) => i < x.kids.length - 1 && isGroupWithFraction(k))) x.kids = x.kids.flatMap((k) => (isGroupWithFraction(k) ? k.kids : [k]));
    if (x.type === 'mtable' && !x.lines && areLines(x.rows)) x.lines = true;
    // \pi_{_F}: an index set lower is the index
    if (/^msub(sup)?$/.test(x.type)) {
      const key = x.type === 'msub' ? 'script' : 'low';
      const alone = (y) => (y?.type === 'mrow' && y.kids.length === 1 ? y.kids[0] : y);
      let inner = alone(x[key]);
      while (inner?.type === 'msub' && isNothing(inner.base)) { x[key] = alone(inner.script); inner = alone(x[key]); }
    }
    const states = (y) => y?.type === 'mrow' && y.kids.some((k) => k.type === 'mo' && /^[=≠<>≤≥⩽⩾∈∉⊂⊆∣|]$/.test(k.text));
    // \sum_{\underset{g ≥ b}{u ∈ S}} and \prod_{\stackrel{j ≥ 1}{j ≠ a}}: two lines below a sum, as \substack sets them
    if (/^(?:msub|msubsup|munder|munderover)$/.test(x.type) && x.base?.large) for (const key of ['script', 'low']) {
      const y = x[key];
      if (/^m(?:under|over)$/.test(y?.type) && !y.accent && states(y.base) && states(y.script)) x[key] = { type: 'mtable', rows: (y.type === 'munder' ? [y.base, y.script] : [y.script, y.base]).map((k) => [k]) };
      // readers would count the rows and the one column of each
      if (x[key]?.type === 'mtable' && x[key].rows.every((row) => row.length === 1)) x[key].lines = true;
    }
    // a ^<_∼ b, which was typed before there was an ≲; and |ρ|_∼^> 3
    const isBuilt = (y) => y.type === 'msubsup' && isSign(y.low, '∼') && isSign(y.high, '<>') && (isNothing(y.base) || isSign(y.base, '|∣)'));
    if (x.kids?.some(isBuilt)) x.kids = x.kids.flatMap((k) => (isBuilt(k) ? [...(isNothing(k.base) ? [] : [k.base]), { type: 'mo', text: k.high.text === '<' ? '≲' : '≳', role: 'rel' }] : [k]));
    // \not\hookrightarrow: the stroke went to the hook alone
    if (x.kids) for (let i = x.kids.length - 2; i >= 0; i--) if (isSign(x.kids[i + 1], '→⟶') && x.kids[i].type === 'mo' && /^[↩↪]\u0338$/.test(x.kids[i].text)) x.kids.splice(i, 2, { ...x.kids[i], text: '↪\u0338', said: 'does not embed into', role: 'rel' });
    // F \xrightarrow{\cdot\cdot} G: dots that stand for a name, with nothing to multiply
    if (/^m(?:over|under)$/.test(x.type) && isSign(x.base, '→⟶←⟵') && x.script?.kids?.length > 1 && x.script.kids.every((k) => isSign(k, '·⋅'))) for (const k of x.script.kids) k.said = 'dot';
    // a \stackrel{0}{→} b
    if (x.kids) for (let i = x.kids.length - 2; i >= 0; i--) if (isSign(x.kids[i], '→⟶') && x.kids[i].large && x.kids[i + 1].type === 'msup' && isNothing(x.kids[i + 1].base)) { const { upper, ...script } = x.kids[i + 1].script; x.kids.splice(i, 2, { type: 'mover', base: { ...x.kids[i], said: 'right arrow' }, script }); }
    // 𝐰.𝐦 is their product, and the . of ‖.‖ the place of what it takes
    x.kids?.forEach((k, i) => {
      if (!isSign(k, '.') || k.said) return;
      const [last, next] = [x.kids[i - 1], x.kids[i + 1]];
      const isBoldLetter = (y) => isLetter(y) && (/^(?:bf|bi)$/.test(y.face || '') || /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}]$/u.test(y.text));
      if ((isBoldLetter(bodyOf(last)) && isBoldLetter(bodyOf(next)) && !k.blankBehind) || ([last, next].every((y) => /^[‖∥|∣]$/.test(signOf(y || {}))))) k.said = 'dot';
    });
    const high = highOf(x);
    if (x.turned) x.said = turnedWord(x);
    // \overset{{}_{def}}{=}: a word set smaller is no index of nothing
    if (x.type === 'mover' && !x.accent) { const above = x.script?.type === 'mrow' && x.script.kids.length === 1 ? x.script.kids[0] : x.script; if (above?.type === 'msub' && isNothing(above.base)) x.script = above.script; }
    // \overset{\hat{}}{G}: the accent over nothing is that of G
    if (x.type === 'mover' && !x.accent) {
      const above = x.script?.type === 'mrow' && x.script.kids.length === 1 ? x.script.kids[0] : x.script;
      if (above?.type === 'mover' && above.accent && isNothing(above.base) && !isNothing(x.base) && !x.base.accent) Object.assign(x, { script: above.script, accent: true });
    }
    // \rlap{$\sqcap$}\sqcup: an open square, the one over the other
    // V ⊂⊂ U, typed as two signs
    if (x.kids) for (let i = x.kids.length - 2; i > 0; i--) if (isSign(x.kids[i], '⊂') && isSign(x.kids[i + 1], '⊂') && !x.kids[i].said && !x.kids[i + 1].said) x.kids.splice(i, 2, { ...x.kids[i], text: '⊂⊂', said: 'is compactly contained in' });
    if (x.kids?.length === 2 && isSign(x.kids[0], '⊓') && isSign(x.kids[1], '⊔')) x.kids.splice(0, 2, { type: 'mo', text: '□' });
    if (SCRIPTED.test(x.type) && !isNothing(x.base)) nameRelation(x);
    // ≡_T is one of several relations
    if (/^msub(sup)?$/.test(x.type) && isSign(x.base, '≡≢') && !x.base.said) x.base.said = x.base.text === '≢' ? 'is not equivalent to' : 'is equivalent to';
    if (high && !high.upper && !high.said && !isNothing(x.base) && isIndexAbove(x, known)) high.upper = true;
    // K_{N_τ + b}: the end behind the b would be heard as that of the N
    const low = x.type === 'msub' ? x.script : x.type === 'msubsup' ? x.low : null;
    (low?.kids || []).filter((k) => k.type !== 'mspace').forEach((k, i, row) => { if (k.type === 'msub' && !k.said && isSign(row[i + 1], '+−±') && row[i + 2]) k.isInIndex = true; });
    (x.kids || []).forEach((k, i) => {
      readBefore(k);
      if (isSign(k, '/') && !k.said && isQuotient(x.kids, i)) { k.said = 'slash'; hasQuotient = true; }
      readBetween(k, x.kids[i - 1], x.kids[i + 1], known);
      // {⊥} ⊕ ℕ puts one order behind the other, {0} ⊕ ℝ² is a sum
      if (isSign(k, '⊕') && ((isSign(x.kids[i - 1], '}') && isSign(x.kids[i - 2], '⊥⊤') && isSign(x.kids[i - 3], '{')) || (isSign(x.kids[i + 1], '{') && isSign(x.kids[i + 2], '⊥⊤') && isSign(x.kids[i + 3], '}')))) k.said = 'circled plus';
      readBracket(x.kids, i, known);
      readNorm(x.kids, k);
      readName(k, x.kids[i + 1]);
      // MathCAT calls both a "triple vertical bar", and what they do "delimiter" and "binary relation"
      if (isSign(k, '⫴') && !k.said) k.said = 'interleaved with';
      if (isSign(k, '⦀') && !k.said) k.said = 'triple vertical bar';
      // X \stackrel{\longrightarrow}{f} Y draws the arrow over its label
      if (k.type === 'mover' && !k.accent && isSign(k.script, '⟶⟵⟷⟹⟸') && /^\p{Ll}$/u.test(k.base.text?.normalize('NFKC') || '') && [x.kids[i - 1], x.kids[i + 1]].every((y) => /^m(i|sub|sup|subsup)$/.test(y?.type) && /^\p{Lu}$/u.test((y.base || y).text?.normalize('NFKC') || ''))) k.isLabelBelow = true;
      // μ ⌞ A, a measure restricted to a set: with nothing that closes it, and no brace of corners
      if (isSign(k, '⌞') && !k.said && i && x.kids[i + 1] && !x.kids.slice(i).some((y) => isSign(y, '⌟'))) k.said = 'restricted to';
    });
    // ∫_{max_t}^∞, 1/max_t^{2s} and max_t ≔ max(t, 1): there is nothing to take the maximum of, it is a quantity called so
    const lastOf = (y) => (y?.kids && y.type === 'mrow' ? lastOf(y.kids.findLast((k) => k.type !== 'mspace')) : y);
    const isMaximum = (y) => /^msub(sup)?$/.test(y?.type) && y.base.type === 'mi' && /^(max|min|sup|inf)$/.test(y.base.text);
    for (const y of x.type === 'mfrac' ? [x.top, x.bottom] : SCRIPTED.test(x.type) ? [lowOf(x), high] : []) if (isMaximum(lastOf(y))) lastOf(y).base.isQuantity = true;
    (x.kids || []).forEach((k, i) => { if (isMaximum(k) && isSign(x.kids.slice(i + 1).find((y) => y.type !== 'mspace'), '≡≔')) k.base.isQuantity = true; });
    for (const y of partsOf(x)) visit(y);
  };
  visit(tree);
  // (ℤ/qℤ)^×/H: one of them tells what the others are
  if (hasQuotient) each(tree, (k) => { if (isSign(k, '/') && !k.said) k.said = 'slash'; });
  closeBinomials(tree);
  return tree;
}

module.exports = { clarify };
