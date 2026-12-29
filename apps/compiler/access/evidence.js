/**
 * Words that claim a meaning need a reason in the paper: x ∼ y "is distributed
 * as" where a law follows, a ≻ b "is preferred to" where preferences are
 * spoken of. Without one a sign has its name, "tilde" and "curly greater
 * than", which is dull and never false.
 */

const { WIDEST } = require('./brackets.js');

const isSign = (x, signs) => x?.type === 'mo' && signs.includes(x.text);
const stem = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) || (x?.type === 'mover' && x.accent) ? stem(x.base) : x);
const lowOf = (x) => (x?.type === 'msub' ? x.script : x?.type === 'msubsup' ? x.low : null);
const highOf = (x) => (x?.type === 'msup' ? x.script : x?.type === 'msubsup' ? x.high : null);
const plain = (x) => (stem(x)?.text || '').normalize('NFKC');
const partsOf = (x) => [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((k) => x[k])].filter((y) => y && typeof y === 'object');
const holds = (x, is) => is(x) || partsOf(x).some((y) => holds(y, is));

/** What a paper speaks of. Each is looked for once, and only when a sign asks for it. */
const REASONS = {
  scales: /\bscal(?:es?|ed|ing)\s+(?:\w+\s+)?(?:as|like|with)\b|\b(?:grows?|decays?|diverges?|vanish\w*|behaves?|goes|varies)\s+(?:as|like)\b|\bof (?:the )?order (?:of|unity)\b|\border[- ]of[- ]magnitude|\bpower[- ]law\b/i,
  // an "asymptotic observer" alone is no reason
  isAsymptotic: /\basymptotically\s+(?:equal|equivalent|as|for)\b|\basymptotics\b|\basymptotic\s+(?:expansions?|equalit\w+|formulas?|formulae|behaviou?rs?|relations?|equivalence|value|limits?|form|growth|estimates?)\b/i,
  isAsymptoticallyEquivalent: /\basymptotically\s+(?:equivalent|equal)|\basymptotic\s+equivalence|\bratio\b[^.]{0,60}\b(?:tends?|converges?|goes)\s+to\s+(?:1|one|unity)\b/i,
  hasLimits: /\bas\s+[^\s.]{1,12}\s*[→⟶↓↑]|\blim\b|\blimits?\b/i,
  // "A ∼ B if A ≲ B ≲ A"
  definesTilde: /\b(?:writes?|denotes?|notation|symbol|say|means?)\b[^.]{0,40}\S\s*∼\s*\S[^.]{0,90}(?:\bconstants?\b|\bcomparable\b|[≲≤⩽≪])|∼[^.]{0,60}\b(?:up to|equality|equivalen\w+)\b[^.]{0,30}\bconstants?\b/i,
  isEquivalence: /\bequivalence\s+(?:relations?|class(?:es)?)\b|\bcongruence\b/i,
  isInOrder: /\border(?:ing|ed)?\b[^.]{0,25}[≺≻⪯⪰≼≽]|[≺≻⪯⪰≼≽][^.]{0,40}\border(?:ing|ed)?\b/i,
  isSimilar: /\bsimilar\s+(?:triangles?|matri(?:x|ces)|operators?)\b|\b(?:matri(?:x|ces)|triangles?|operators?)\s+(?:are|is)\s+(?:unitarily\s+|orthogonally\s+)?similar\b|\bsimilarity\s+(?:transform\w*|class\w*|relation|invariant\w*)/i,
  prefers: /\bpreferences?\b|\bprefers\b|\bdispreferred\b|\bpreferred\s+(?:to|over)\b|\bprefer\b[^.]{0,30}\b(?:to|over)\b|\bchosen\b[^.]{0,40}\brejected\b/i,
  // an order of preferences
  ranks: /\bpreferences?\s+(?:relations?|orders?|orderings?|profiles?|lists?)\b|\bpreferred\s+(?:to|over)\b|\bprefer\w*\b[^.]{0,60}[≻≽⪰≺≼⪯]|[≻≽⪰≺≼⪯][^.]{0,60}\bprefer/i,
  orders: /\b(?:partial(?:ly)?|total(?:ly)?|linear(?:ly)?|well|monomial|term|dominance|Loewner|L\u00f6wner|Bruhat|lexicographic\w*|pre|quasi|stochastic|strict|weak|matrix|semidefinite|cone|product|natural|causal|happens-before)[- ]?(?:order|ordering|orders|ordered|preorder)\b|\bposets?\b|\bpreced(?:es?|ed|ing)\b(?! (?:section|paragraph|discussion|argument|lemma|theorem|proof|result|equation|chapter|sentence))|\bsucceeds?\b|\bmajori[sz]|\b(?:positive|negative)[- ](?:semi-?)?definite|\bsemidefinite\b/i,
  forces: /\bforc(?:es|ed|ing)\b/i,
  sums: /\bdirect\s+sums?\b|\bmodules?\b|\bvector\s+(?:spaces?|bundles?)|\bsubspaces?\b|\brepresentations?\b|\bbundles?\b|\bHilbert\s+spaces?\b|\bBanach\s+spaces?\b|\bdecompos\w+\b|\b(?:abelian|homology|cohomology)\s+groups?\b|\bsummands?\b|\bdirect\s+product|\bLie\s+algebras?\b|\bcomplex(?:es)?\b/i,
  flips: /\bXOR\b|\bexclusive[- ]?or\b|\bbit-?wise\b|\bbits?\b|\bmodulo\s+(?:2|two)\b|\bmod[- ]2\b|\bparity\b|\bbinary\b|\bBoolean\b/i,
  multipliesTensors: /\btensors?\b|\bKronecker\b|\bmodules?\b|\bHilbert\s+spaces?\b|\b(?:vector|line)\s+bundles?\b|\bsheaf|\bsheaves\b|\brepresentations?\b|\bproduct\s+(?:measure|space|\u03c3-algebra|state|sigma)|\bouter\s+product|\bqubits?\b|\bquantum\b|\bmeasures?\b|\bHopf\b|\bmonoidal\b|\balgebras?\b/i,
  hasVectors: /\bvector(?:s|ial|ed)?\b|\bvelocit|\bmomentum\b|\bmomenta\b|\bdisplacement|\bdirections?\b/i,
};
/** @param {string[]} texts what stands in the paper, block by block; `nears`: the words beside its ∼; `hasOwnTilde`: whether it writes X/∼ or [x]_∼ */
function reasonsIn(texts, nears = [], hasOwnTilde = false, isOfChance = false) {
  const known = {};
  const says = (name) => (known[name] ??= texts.some((t) => REASONS[name].test(t)));
  says.agreed = agreedOn(nears);
  says.hasOwnTilde = hasOwnTilde;
  says.isOfChance = isOfChance;
  return says;
}

/** What stands on both sides of the sign at `i`, up to a comma, a relation or the bracket around it. */
function sidesOf(kids, i) {
  const isEnd = (k) => k.type === 'mspace' || (k.type === 'mtext' && /\p{L}{2}|,/u.test(k.text)) || isSign(k, ',;:∶|∣=<>≤≥≠∼≃≈≅≡→⇒⇔∈');
  return [-1, 1].map((step) => {
    const part = [];
    let [depth, isInBars] = [0, false];
    for (let k = i + step; kids[k] && part.length < WIDEST; k += step) {
      const sign = stem(kids[k])?.type === 'mo' ? stem(kids[k]).text : '';
      if (/^[([{⟨]$/.test(sign)) depth += step; else if (/^[)\]}⟩]$/.test(sign)) depth -= step;
      // |T − T_c|^{−ν} right beside the sign is held by its bars
      const isBar = /^[|∣]$/.test(sign) && (isInBars || !part.length);
      if (depth < 0 || (!depth && !isInBars && !isBar && isEnd(kids[k]))) break;
      if (isBar) isInBars = !isInBars;
      if (step < 0) part.unshift(kids[k]); else part.push(kids[k]);
    }
    return part;
  });
}
const isReckoned = (part) => part.some((k) => holds(k, (y) => /^(log|ln|exp)$/.test(y.text || '') || y.type === 'msqrt' || y.type === 'mfrac' || (!!highOf(y) && !highOf(y).mark && highOf(y).type !== 'mo')));
/** 2^{−j}, and not 10^{−3}. */
const isPowerOfLetters = (k) => k?.type === 'msup' && k.base?.type === 'mn' && holds(k.script, (y) => y.type === 'mi');
const isCapital = (k) => /^\p{Lu}$/u.test(plain(k));

/** What the words beside a ∼ say of it, or null. */
function meantBy(near) {
  if (/\bsimilar\b/i.test(near)) return 'is similar to';
  if (/\b(?:distribut(?!iv)\w*|drawn|sampled?|samples|i\.?\s?i\.?\s?d|prior|posterior|random(?:ly)?)\b/i.test(near)) return 'is distributed as';
  if (/\basymptotic\w*\s+equivalen/i.test(near)) return 'is asymptotically equivalent to';
  if (/\bequivalence\s+(?:relation|class)|\b(?:are|is)\s+(?:\w+\s+)?equivalent\b|\bsame\s+(?:block|class|component|cluster|orbit|coset|part)\b/i.test(near)) return 'is equivalent to';
  if (/\bconjugate\b/i.test(near)) return 'is conjugate to';
  return /\bscal(?:es?|ing)\b|\b(?:grows?|decays?|behaves?|goes)\s+(?:as|like)\b|\bof (?:the )?order\b/i.test(near) ? 'scales as' : null;
}
/** What all the words beside the ∼ of a paper agree on, or null. `nears`: those beside each formula that has one. */
function agreedOn(nears) {
  const said = new Set(nears.map(meantBy).filter(Boolean));
  return said.size === 1 ? [...said][0] : null;
}
const wordsIn = (x) => (x ? (x.text || '') + partsOf(x).map(wordsIn).join('') : '');
/** i ∼ j, (x, 1) ∼ (y, 2) and x₁x₂ ∼ x₂x₁ are of one kind; r ∼ R_H and A_n ∼ c n² are not. */
function areOfOneKind(before, after) {
  const names = (part) => part.map(stem).filter((k) => k?.type === 'mi').map((k) => k.text.normalize('NFKC'));
  const [one, other] = [before, after].map(names);
  if (!one.length || !other.length || isReckoned([...before, ...after].filter((k) => !/^−?1$/.test(wordsIn(highOf(k)))))) return false;
  if ([before, after].every((part) => /^[([]$/.test(part[0]?.text || ''))) return true;
  if (one.length === 1 && other.length === 1) return [/^\p{Ll}$/u, /^\p{Lu}$/u].some((is) => is.test(one[0]) && is.test(other[0])) && /^[α-ω]$/.test(one[0]) === /^[α-ω]$/.test(other[0]) && !!lowOf(before[0]) === !!lowOf(after[0]);
  return one[0] === other[0] || (one.length > 1 && other.length > 1 && [...one, ...other].every((c) => /^\p{Ll}$/u.test(c)) && !lowOf(before[0]) && !lowOf(after[0]));
}
/** p(x | y), χ² and Σ w 𝒩(μ, 1) are laws by their own look. */
const isLaw = (part) => part.some((k) => holds(k, (y) => y.said === 'given' || y.text === '𝒩' || (stem(y)?.text === 'χ' && highOf(y)?.text === '2')));
const FUNCTION = /^(?:arc)?(?:exp|log|ln|lg|sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|sech|erfc?|erfi|sgn|sign|poly|polylog|max|min|sup|inf|dim|deg|rank|tr|Tr|det|vol|Li|Ai|Bi|Ei|Re|Im|id|Id|diam|dist|ord|gcd|lcm|card|area|length)$/;
const GROUP = /^(?:P?[GS]L|P?S?[OU]|Sp|Aut|Out|Sym|Spin|Hom|End|Iso|Ext|Tor|Gal|Pic|Mat|Diff|Map|Span|Spec|Ker|Coker|Alt|Stab|[iI]d)$/i;
/** The name in front of (…) where that is all of `part`: Ber(p), t_ν(μ, σ²), WN(μ, Σ); null where there is none, or a function. */
function nameWithArguments(part) {
  const at = part.findIndex((k) => isSign(stem(k), '([') || k.type === 'mo');
  if (at < 1 || !/^[([]$/.test(part[at].text || '') || !/^[)\]]$/.test(stem(part.at(-1))?.text || '')) return null;
  const names = part.slice(0, at);
  if (!names.every((k) => /^m(i|text)$/.test(stem(k)?.type || ''))) return null;
  let depth = 0;
  const isWhole = part.slice(at).every((k, n, list) => { const t = stem(k)?.text || ''; if (/^[([]$/.test(t)) depth++; else if (/^[)\]]$/.test(t)) depth--; return depth > 0 || n === list.length - 1; });
  const name = names.map(plain).join('');
  const hasComma = part.slice(at).some((k) => isSign(k, ',;'));
  return isWhole && !FUNCTION.test(name) && (!GROUP.test(name) || (name === 'U' && hasComma)) && name !== 'O' && name !== 'o' ? { name, hasComma, hasIndex: !!lowOf(names.at(-1)) } : null;
}
/** Whether that is a law where chance is spoken of: a word such as Ber, or a capital or a t_ν with two arguments. */
const isNamedWithArguments = (part) => { const it = nameWithArguments(part); return !!it && (/^\p{L}{2,}$/u.test(it.name) || (it.hasComma && (/^\p{Lu}$/u.test(it.name) || (/^[tχ]$/.test(it.name) && it.hasIndex)))); };
/** Whether the names in `part` are those of laws: P, μ₀, q(θ), U[0, 1], TW₁ and exp(λ), not g(x − 1) and exp(−t). */
function namesLaw(before, after) {
  const [first, ...more] = after;
  const name = plain(first);
  // (0, Σ): a mean and a variance
  if (first?.text === '(' && /^[0𝟎]$/u.test(more[0]?.text || '') && more[1]?.text === ',') return true;
  if (!first || before.some((k) => isSign(k, '∘')) || GROUP.test(name) || more.some((k) => holds(k, (y) => /^[−+-]$/.test(y.text || '')))) return false;
  // ρ_m ∼ g_m are two sequences
  if (lowOf(first) && before.length === 1 && wordsIn(lowOf(first)) === wordsIn(lowOf(before[0]))) return false;
  return !highOf(first) && (/^([PQFGUμνπρqp]|exp|\p{L}{2,})$/u.test(name) || /[\u{1d49c}-\u{1d4b5}ℬℰℱℋℐℒℳℛ]/u.test(stem(first)?.text || '')) && (!more.length || /^[([]$/.test(more[0].text || ''));
}
/** v ∼ u, x_i ∼ x_j, P_a ∼ P_b, R^f ∼ R^g: two of one kind, of which neither is the law of the other or scales as it. The p and f of x ∼ p may be laws. */
function areTwoPoints(before, after) {
  if (before.length !== 1 || after.length !== 1 || stem(before[0])?.type !== 'mi' || stem(after[0])?.type !== 'mi') return false;
  const [one, other] = [plain(before[0]), plain(after[0])];
  return one === other || (!highOf(before[0]) && !highOf(after[0]) && /^[a-z]$/.test(one) && /^[a-z]$/.test(other) && (!/^[fgpq]$/.test(other) || /^[fgpq]$/.test(one)));
}
/** ℤ_n, A ⊗ B and {a, b} have no size that something scales as. */
const isOfObjects = (part) => part.some((k) => isSign(k, '⊗⊕⋊⋉∪∩⊔⊎{}') || /^[ℝℂℚℤℍ𝔽𝕂]$/u.test(stem(k)?.text || ''));
const isLetterLike = (x) => stem(x)?.type === 'mi' && /^\p{L}$/u.test(plain(x));
/** The letters a part names, those in its brackets and indices too. */
const lettersIn = (part) => { const found = new Set(); part.forEach((k) => holds(k, (y) => { if (y.type === 'mi' && /^\p{L}$/u.test(plain(y)) && !/^[eiπ]$/.test(plain(y))) found.add(plain(y)); return false; })); return found; };
/** The factors of a product, of what stands above and below its lines too, or null where it is a sum or something else. */
function factorsOf(part) {
  const found = [];
  let depth = 0;
  let done = -1;
  for (const [i, k] of part.entries()) {
    if (i <= done) continue;
    // |T − T_c|^{−ν} and (1 − x)²
    if (!depth && isSign(k, '(|∣[')) {
      const end = part.findIndex((y, n) => n > i && /^[)|∣\]]$/.test(stem(y)?.text || ''));
      if (end > 0 && highOf(part[end])) { done = end; found.push({ x: part[end], isPower: true }); continue; }
    }
    // (2 − α)
    if (!depth && isSign(k, '([') && !/^(log|ln|exp)$/.test(plain(part[i - 1]))) {
      let [end, open] = [i, 0];
      while (end < part.length) { const t = stem(part[end])?.text || ''; if (/^[([]$/.test(t)) open++; else if (/^[)\]]$/.test(t) && --open === 0) break; end++; }
      const inner = part.slice(i + 1, end);
      if (end < part.length && inner.some((y) => isSign(y, '+−')) && !inner.some((y) => isSign(y, ',;'))) { done = end; found.push({ x: { type: 'mrow', kids: inner }, isPower: false }); continue; }
    }
    // what stands in exp(…) and log(…) belongs to it
    if (depth || (isSign(k, '([') && /^(log|ln|exp)$/.test(plain(part[i - 1])))) { const t = stem(k)?.text || ''; depth += /^[([]$/.test(t) ? 1 : /^[)\]]$/.test(t) ? -1 : 0; continue; }
    if (isSign(k, '()[]·⋅/×|∣') || k.type === 'mspace') continue;
    const inner = k.type === 'mfrac' ? [k.top, k.bottom] : k.type === 'msqrt' || k.type === 'mroot' ? [k.base] : k.type === 'mrow' ? k.kids : null;
    if (inner) { const more = factorsOf(inner.filter(Boolean)); if (!more) return null; found.push(...more.map((x) => (/^m(sqrt|root)$/.test(k.type) ? { ...x, isPower: true } : x))); continue; }
    if (k.type === 'mo') return null;
    found.push({ x: k, isPower: !!highOf(k) || /^(log|ln|exp)$/.test(plain(k)) });
  }
  return found;
}
/** (2/π) e^{−ρ}: a factor that is no power of ten and not one. It is no scale but the value itself. */
const isConstant = ({ x, isPower }) => (stem(x)?.type === 'mn' ? !/^[01]$/.test(stem(x).text) && !(isPower && (stem(x).text === '10' || holds(highOf(x) || {}, (y) => y.type === 'mi'))) : stem(x)?.text === 'π');
/** M(X) and a_n, and not c²/r³. */
const isFunction = (part) => (part.length === 1 ? !!lowOf(part[0]) : stem(part[0])?.type === 'mi' && isSign(part[1], '([') && /^[)\]]$/.test(stem(part.at(-1))?.text || '') && !part.slice(2, -1).some((k) => /^[)\]]$/.test(k.text || '')));
/** What such a side depends on: X, n; of v_rel nothing. */
const argumentsOf = (part) => lettersIn(part.length === 1 ? [lowOf(part[0])].filter(Boolean) : part.slice(2));
/** What a side is to one before it: 'scale' for ε^{−2}, t^{−d/2} and L²/D; 'value' for (2/π) z and, behind M(X), for γ X log X; null for the rest. */
function kindOfValue(before, after) {
  if (nameWithArguments(after)) return null;
  const isBig = /^[Oo𝒪Θ]$/u.test(plain(after[0])) && after[1]?.text === '(';
  const factors = factorsOf(isBig ? after.slice(1) : after);
  if (!factors?.length) return null;
  if (factors.some(isConstant)) return isBig ? 'scale' : 'value';
  if (after.some((k) => k.text === '∇')) return null;
  const names = argumentsOf(before);
  // in M(X) and a_n all but X and n stay as they are
  if (isFunction(before) && !isBig && factors.length > 1 && factors.some(({ x, isPower }) => !isPower && !highOf(x) && (x.type === 'mrow' ? ![...lettersIn([x])].some((c) => names.has(c)) : isLetterLike(x) && !names.has(plain(x)))) && factors.some(({ x }) => [...lettersIn([x])].some((c) => names.has(c)))) return 'value';
  return factors.some((f) => f.isPower) || after.some((k) => k.type === 'mfrac') ? 'scale' : null;
}
/** p(· | s) and π(a | s): one bar in the brackets behind a name. */
const isDensity = (part) => !!nameWithArguments(part) && part.filter((k) => isSign(stem(k), '|∣')).length === 1;
/** What stands above a brace with words below it, for that and its brace. */
function withoutBrace(part) {
  let [x] = part;
  if (part.length !== 1) return part;
  let isBraced = false;
  while (/^m(under|over)$/.test(x?.type || '')) { if (/^[⏟⏞]$/.test(x.script?.text || '')) isBraced = true; x = x.base; }
  return !isBraced || !x ? part : x.type === 'mrow' ? x.kids : [x];
}
/** The words of ∼, which `said` is undecided about. */
function wordOfTilde(kids, i, says, near) {
  const [before, after] = sidesOf(kids, i).map(withoutBrace);
  if (!before.length || !after.length) return 'tilde';
  if (isLaw(after) || isDensity(after)) return 'is distributed as';
  if ([...before, ...after].some((k) => isSign(k, '△▵▲∆'))) return 'is similar to';
  // meaning.js left it open: the paper speaks of chance, and what follows may be a law
  const mayBeLaw = /or similar/.test(kids[i].said || '');
  if ((mayBeLaw || says.isOfChance) && !says.hasOwnTilde && isNamedWithArguments(after)) return 'is distributed as';
  if (mayBeLaw && !says.hasOwnTilde && !areTwoPoints(before, after) && namesLaw(before, after)) return 'is distributed as';
  /** Whether the two sides bear that word: nobody draws from n^{−2}, and nothing scales as a number. */
  const fits = (word) => (word === 'is distributed as' ? !isReckoned(after) && !areTwoPoints(before, after) : /^is (?:equivalent|conjugate) to$/.test(word) ? areOfOneKind(before, after) : word === 'scales as' ? !isOfObjects(before) && !isOfObjects(after) && !areTwoPoints(before, after) && !nameWithArguments(after) && kindOfValue(before, after) !== 'value' && after.some((k) => holds(k, (y) => y.type === 'mi')) : true);
  const meant = meantBy(near);
  if (meant && fits(meant)) return meant;
  // a relation of the paper's own, by which it makes X/∼
  if (says.hasOwnTilde) return says('isEquivalence') && areOfOneKind(before, after) ? 'is equivalent to' : 'tilde';
  const kind = after.some((k) => isSign(k, ',')) || areOfOneKind(before, after) || isOfObjects(before) || isOfObjects(after) || areTwoPoints(before, after) ? null : kindOfValue(before, after);
  if (kind === 'value') {
    // f(ρ) ∼ 2e^{−ρ}/ρ
    const names = argumentsOf(before);
    const isOfSame = isFunction(before) && !(says.isOfChance && after.some((k) => isCapital(k) && !highOf(k) && !names.has(plain(k)))) && [...lettersIn(after)].some((c) => names.has(c));
    if (isOfSame && !says('definesTilde') && (says('isAsymptotic') || says('hasLimits'))) return 'is asymptotically equal to';
    return says('isAsymptoticallyEquivalent') ? 'is asymptotically equivalent to' : 'tilde';
  }
  if (kind === 'scale' && !says('definesTilde') && says('scales') && fits('scales as')) return 'scales as';
  if (says('isAsymptoticallyEquivalent')) return 'is asymptotically equivalent to';
  if (says.agreed && says.agreed !== 'scales as' && fits(says.agreed)) return says.agreed;
  if (says('isSimilar') && [...before, ...after].every((k) => isCapital(k) || k.type === 'mo')) return 'is similar to';
  return !mayBeLaw && says('isEquivalence') && areOfOneKind(before, after) ? 'is equivalent to' : 'tilde';
}

const CURLY = {
  '≻': ['curly greater than', 'is preferred to', 'succeeds'], '≺': ['curly less than', 'is less preferred than', 'precedes'],
  '⪰': ['curly greater than or equal to', 'is at least as preferred as', 'succeeds or equals'], '≽': ['curly greater than or equal to', 'is at least as preferred as', 'succeeds or equals'],
  '⪯': ['curly less than or equal to', 'is at most as preferred as', 'precedes or equals'], '≼': ['curly less than or equal to', 'is at most as preferred as', 'precedes or equals'],
};

/** ℝ², ℤ/2, 𝒪(1) and H²(X) are spaces and groups without a word on them. */
const isOfSpaces = (part) => part.some((k) => /^[ℝℂℚℤℍ𝔽𝕂𝒪]$/u.test(stem(k)?.text || '') || (isCapital(k) && !!highOf(k)?.upper));
const isVector = (k) => (k?.type === 'mover' && k.accent && /^[→⃗\u20d7⟶]$/.test(k.script?.text || '')) || (/^m(sub|sup|subsup)$/.test(k?.type) ? isVector(k.base) : k?.type === 'mi' && /^[\u{1d41a}-\u{1d433}\u{1d482}-\u{1d49b}]$/u.test(k.text));

/** Gives the signs of a formula the words the paper has a reason for, or their names; whether any changed. `near`: the words beside it. */
function weigh(tree, says, near = '') {
  let isTold = false;
  const tell = (k, word) => { if (k.said === word) return; k.said = word; isTold = true; };
  const curly = () => (says('ranks') ? 1 : says('isInOrder') ? 2 : says('prefers') ? 1 : says('orders') ? 2 : 0);
  const visit = (x) => {
    if (x.type === 'mover' && x.accent && /^[→⃗\u20d7⟶]$/.test(x.script?.text || '') && !says('hasVectors')) tell(x.script, 'with arrow above');
    // a relation with an index, a ≻_i b
    if (/^m(sub|sup|subsup)$/.test(x.type) && CURLY[x.base?.text] && !x.base.said) tell(x.base, CURLY[x.base.text][curly()]);
    if (x.type === 'msub' && isSign(x.base, '⊩') && !x.base.said) tell(x.base, says('forces') ? 'forces' : 'barred turnstile');
    if (/^m(sub|sup)$/.test(x.type) && isSign(x.base, '∼') && /or similar|^is similar to$/.test(x.base.said || '')) tell(x.base, says('isEquivalence') ? 'is equivalent to' : says('isSimilar') ? 'is similar to' : 'tilde');
    const kids = x.kids || [];
    kids.forEach((k, i) => {
      if (k.type !== 'mo') return;
      const [last, next] = [kids[i - 1], kids[i + 1]];
      // "is about 5" is said of numbers: not of 2^{−j}, nor where the paper defines a ∼ b
      if (k.text === '∼' && k.said === 'is about' && i && (says('definesTilde') || isPowerOfLetters(next))) tell(k, wordOfTilde(kids, i, says, near));
      else if (k.text === '∼' && (!k.said || /or similar|^is similar to$/.test(k.said))) tell(k, kids.length === 1 || isSign(last, '|∣=,(∪∩∧∨') ? 'tilde' : wordOfTilde(kids, i, says, near));
      else if (CURLY[k.text] && !k.said) tell(k, CURLY[k.text][curly()]);
      else if (k.text === '⊩' && !k.said) tell(k, says('forces') ? 'forces' : /\bsupports?\b/i.test(near) ? 'supports' : /\bsatisf/i.test(near) ? 'satisfies' : 'barred turnstile');
      else if (k.text === '⊕' && !k.said && last && next && !says('sums') && !sidesOf(kids, i).some(isOfSpaces)) tell(k, says('flips') ? 'exclusive or' : 'circled plus');
      else if (k.text === '⊕' && k.said === 'circled plus' && says('flips') && !says('sums') && last && next) tell(k, 'exclusive or');
      else if (k.text === '⊗' && !k.said && last && next && !says('multipliesTensors') && !sidesOf(kids, i).some(isOfSpaces)) tell(k, 'circled times');
      else if (k.text === '×' && !k.said && (last?.text === '∇' || (isVector(last) && isVector(next)))) tell(k, 'cross');
      else if (k.text === '≃' && k.said === 'is similar or equal to') tell(k, 'tilde equals');
      else if (k.text === '≃' && !k.said) tell(k, says('isAsymptotic') ? 'is asymptotically equal to' : 'is approximately equal to');
    });
    for (const y of partsOf(x)) visit(y);
  };
  visit(tree.type === 'mo' ? { type: 'mrow', kids: [tree] } : tree);
  return isTold;
}
/** The signs it looks at, as they stand in MathML. */
const WEIGHED = /[∼≻≺⪰⪯≽≼⊩⊕⊗×≃→⃗]/;

module.exports = { reasonsIn, weigh, WEIGHED };
