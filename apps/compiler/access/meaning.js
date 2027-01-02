/**
 * What a sign of a formula (mathlist.js) means where it stands, for signs
 * that speech engines take for something else: the bar of P(t | S) is read
 * "divides". `said` holds the words, for speech.js and mathml.js; two bars that
 * belong together have the same `pair`; `apart` marks a comma that parts no
 * ends of an interval, `noSet` a brace behind what it is an argument of.
 */
const { WIDEST, DEEPEST, before: beforeIn, behind: behindIn, lastBefore, bracketsIn } = require('./brackets.js');
const { isLeaf, partsOf: nodesBelow } = require('./nodes.js');

/** Units as they stand upright behind a number. */
const UNIT_NAMES = /^(?:[fpnμµmckMG]?m|[mkMGTPEZ]?eV|[kmnμµ]?g|[munpfμµ]?s|[kMGT]?Hz|[kMG]?pc|[kMG]?yr|[hkMG]?Pa|[kmMGTμµ]?[WVAKJNTF]|erg|dyn|Jy|sr|rad|deg|min|hr?|[mk]?mol|bar|Å|L|cd)$/;

const isSign = (x, text) => x.type === 'mo' && x.text === text;
const isBar = (x) => x.type === 'mo' && /^[|∣]$/.test(x.text);
const isDoubleBar = (x) => x.type === 'mo' && /^[‖∥⦀]$/.test(x.text);
const OPEN = /^[([{⟨]$/;
const CLOSE = /^[)\]}⟩]$/;
const RELATION = /^[=<>≤≥⩽⩾≠∈∉∋⊂⊆⊃⊇∼≈≡≅∀∃]$/;
/** What takes the probability or the mean of what stands in its braces; the braces of others hold a set. */
const TAKES_CONDITIONS = /^([PEHI𝑃𝐸𝐻𝐼𝔼ℙ𝐄𝐏𝖤𝖯]|Pr|Prob|Ave?|Avg|Var|Cov|Corr|var|cov|corr)$/u;
/** Signs that are no operation when nothing stands beside them. */
/** What authors type in italics as a script, m a x, and mean as a name. */
const NAMES_BY_LETTERS = /^(top|alg|sep|tor|cris|perf|rig|hol|max|min|sup|inf|opt|eff|crit|tot|ext|red|reg|sym|diag|loc|new|old|rel)$/;
/** A dummy index; a run of only these is ij or ijk, not a word. */
const SUB_INDEX = /^[ijklmnpqrs]$/;
/** A short subscript that is a word of the text, not a run of indices: B_in beside B_out. */
const SUB_SHORT_WORD = /^(in|on|up|lo|hi|id|re|ex)$/;
/** Whether a two-letter subscript is a pair of indices, ij or mn, not the word in. */
const isSubIndexPair = (w) => w.length === 2 && [...w].every((c) => SUB_INDEX.test(c)) && !SUB_SHORT_WORD.test(w);
const ALONE = { '·': 'dot', '⋅': 'dot', '∙': 'bullet', '⊥': 'perp' };
/** Signs between two that stand before one with its limits. */
const LARGE = { '∩': '⋂', '∪': '⋃', '⊕': '⨁', '⊗': '⨂', '⊎': '⨄' };
/** Signs of a language that a paper speaks about: behind nothing, ! is no factorial. */
const PUNCTUATION = { '!': 'exclamation mark', '?': 'question mark' };
/** \binom{j}{2}: a number, whatever its parentheses. */
const isChoice = (x) => x.kids?.length === 3 && x.kids[1].type === 'mfrac' && !x.kids[1].bar;
/** A word, or something in parentheses that is no sum: no power. */
const isIndex = (x) => (x.type === 'msup' && /^[′″‴]+$/.test(x.script.text || '') && x.base.type !== 'mrow' && isIndex(x.base)) || (x.type === 'mi' && /^[\p{L} .-]{2,}$/u.test(x.text)) || (x.type === 'mtext' && /\p{L}/u.test(x.text)) || (x.type === 'mrow' && x.kids.length > 2 && x.kids[0].text === '(' && x.kids.at(-1).text === ')' && !x.kids.some((k) => /^[+−/]$/.test(k.text)) && !isChoice(x));
/** A letter, or several things with commas, above nothing: a, b or 1, 2. */
const isMark = (x) => (x.type === 'mi' && /^\p{L}$/u.test(x.text)) || (x.type === 'mrow' && x.kids.some((k) => k.text === ','));
/** The indices of a tensor. */
const isPair = (x) => x?.type === 'mrow' && x.kids.length > 1 && x.kids.every((k) => k.type === 'mi' && /^[α-ωϵϕϑϱ]$/u.test(k.text));
/** x^{(t+1)} and W^{[l−1]} are one of many, as x^{(t)} is. */
const isStep = (x) => x.type === 'mrow' && x.kids.length > 2 && !isChoice(x) && /^(\([^()]*\)|\[[^[\]]*\])$/.test(x.kids.map((k) => k.text ?? 'x').join(''));
/** σ^{2 \; (m−1)}: the variance of the step before; the room the author leaves parts the two. */
const isSquareOfStep = (x) => x.type === 'mrow' && x.kids[0]?.type === 'mn' && !!x.kids[0].blankBehind && isStep({ type: 'mrow', kids: x.kids.slice(1) });
/** A number, e or what stands in brackets: what is raised at it is a power, (1−p)^n(…). */
const takesPowers = (x) => x?.type === 'mn' || x?.text === 'e' || /[)\]}|]$/.test((x?.type === 'mrow' ? x.kids.at(-1) : x)?.text || '');
/** What begins with a counter in brackets, (1)j or (2)(ℓ+2p), is an index: nobody multiplies by a bare (1). */
const isCounted = (x) => x.type === 'mrow' && x.kids.length > 3 && x.kids[0].text === '(' && /^m[in]$/.test(x.kids[1].type) && /^(\d+|\p{L})$/u.test(x.kids[1].text) && x.kids[2].text === ')' && !/^[+−·×/=]$/.test(x.kids[3].text || '');
/** Words and what stands beside them without an operation: the QLS of ρ^{QLS}, equil,SIS. A number before them tells of a power. */
const isLabel = (x) => x.type === 'mrow' && x.kids[0]?.type !== 'mn' && x.kids.some((k) => (k.type === 'mtext' && /\p{L}{2}/u.test(k.text)) || (k.type === 'mi' && k.upright && !k.operator && /^\p{L}{2,}$/u.test(k.text))) && x.kids.every((k) => k.type !== 'mo' || k.text === ',');
/** Ca with 2+: a charge is no power. */
const isIon = (base, high) => /^(mi|mtext)$/.test(base?.type) && /^[A-Z][a-z]$/.test(base.text) && /^\d?[+−]$/.test((high.type === 'mrow' ? high.kids : [high]).map((k) => k.text).join(''));
const BASES = ['base', 'script', 'low', 'high', 'top', 'bottom', 'to'];

/** The letter or name something with scripts and accents stands on. */
const stem = (x) => (/^m(sub|sup|subsup|over|under|underover)$/.test(x?.type) ? stem(x.base) : x);
const isOperand = (x) => !!x && x.type !== 'mspace' && (x.type !== 'mo' || CLOSE.test(x.text) || x.said === 'bottom' || /^[!∅∞′]$/.test(x.text));
/** The name of a function that waits for what follows: the bar of log |x| opens. */
const isFunction = (x) => { const name = stem(x); return name?.type === 'mi' && /^(log|ln|lg|exp|a?(sin|cos|tan)|arg ?(min|max)|min|max|sup|inf|lim(sup|inf)?|det|sign|sgn)$/.test(name.text); };
const startsOperand = (x) => !!x && x.type !== 'mspace' && (x.type !== 'mo' || OPEN.test(x.text) || /^[-−¬∅∞∇∂∑∏∫]$/.test(x.text));

/** Whether something is part of a statement: a relation, or a sign of logic. */
const saysLogic = (x) => !!x && ((x.type === 'mo' && (/^[¬⋁∀∃⊢⊨⊤∣]$/.test(x.text) || RELATION.test(x.text) || /^[≮≯≰≱]$/u.test(x.text))) || (x.type === 'mtext' && /[=<>≤≥≠]/.test(x.text)) || (x.kids || []).some(saysLogic));

const JOINS = /^[∧∨]$/;
/**
 * Whether ∧ and ∨ in a row join statements: a sign of logic says so, or a
 * relation in every part, or that something without one implies or is implied,
 * p ∧ q ⇒ p. a = u ∧ v and u ∧ v ≠ 0 have a relation in some. `held`: the part
 * of the row in the same brackets, a = b(u ∧ v) = c.
 */
function joinsStatements(kids, held = kids) {
  if (!kids.some((k) => JOINS.test(k.text || ''))) return false;
  if (kids.some((k) => k.type === 'mo' && /^[¬∀∃⊢⊨⊤]$/.test(k.text))) return true;
  const sides = [[]];
  for (const k of kids) if (/^[⇒⇔⇐⟹⟸⟺]$/.test(k.text || '')) sides.push([]); else sides.at(-1).push(k);
  if (sides.length > 1 && sides.some((side) => side.some((k) => JOINS.test(k.text || '')) && !side.some(saysLogic))) return true;
  const parts = [[]];
  for (const k of held) if (JOINS.test(k.text || '')) parts.push([]); else if (!/^[⋯…]$/.test(k.text || '') && k.type !== 'mspace') parts.at(-1).push(k);
  // dα = β ∧ γ = 0 is one chain; x = 1 ∧ y = 2 is none
  const isChain = parts.every((part, i) => part.every((k) => k.text === '=' || !saysLogic(k)) && (i === parts.length - 1 || part.at(-1)?.type !== 'mn'));
  return !isChain && parts.every((part) => !part.length || part.some(saysLogic)) && parts.some((part) => part.length);
}
/**
 * Whether the ∧ or ∨ at `i` joins statements in a paper that speaks of logic:
 * such papers have lattices too, x ∧ y ≤ z and h ∧ k = 0, and s ∧ (1 − u) is
 * the smaller of two numbers. φ, A, p or something with a relation beside it
 * is a statement; x, h and a number are none.
 */
function joinsInLogic(kids, i) {
  if (/^m(sub|sup|subsup)$/.test(kids[i].type)) return false;
  const isEnd = (k) => k.type === 'mspace' || (k.type === 'mo' && /^[∧∨,;:∣|⇒⇔⇐⟹⟸⟺→↔⊢⊨≔]$/.test(k.text));
  /** What stands beside it on one side, up to the next such sign or the bracket around. */
  const side = (step) => {
    const part = [];
    let depth = 0;
    for (let k = i + step; kids[k] && part.length < WIDEST; k += step) {
      const sign = signOf(kids[k])?.text;
      if (OPEN.test(sign)) depth += step; else if (CLOSE.test(sign)) depth -= step;
      if (depth < 0 || (!depth && isEnd(kids[k]))) break;
      if (step < 0) part.unshift(kids[k]); else part.push(kids[k]);
    }
    return part;
  };
  const row = [side(-1), side(1)];
  const holds = (x, is) => is(x) || partsOf(x).some((y) => holds(y, is));
  const isRelation = ({ base: { type, text } = {}, ...k }) => (k.type === 'mo' || type === 'mo') && RELATION.test(k.text || text) && !/^[∀∃]$/.test(k.text);
  if (row.some((part) => part.some((k) => k.type === 'mo' && /^[¬∀∃⊤⊥□◇]$/.test(k.text)))) return true;
  // x = y ∧ z = w has a relation on both sides, u = x ∧ y on one; so has T ≠ O ∧ A, which has nothing else around it
  const [before, after] = row.map((part) => part.some(isRelation));
  if (before && after) return true;
  const isStatement = (part) => { const first = part.map(stem).find((x) => x?.type === 'mi'); return !part.some((k) => k.type === 'mn' || (k.type === 'mo' && /^[+−±]$/.test(k.text))) && !!first && /^([\p{Lu}φϕψχθσηpqr]|\p{L}{2,})$/u.test(first.text.normalize('NFKC')); };
  if (before !== after) { const [other] = row.filter((_, n) => ![before, after][n]); return isStatement(other) && !row.some((part) => part.some((k) => k.type === 'mo' && /^[=≤≥⩽⩾]$/.test(k.text))); }
  return row.some((part) => part.length) && row.every((part) => isStatement(part) || part.every((k) => /^[⋯…]$/.test(k.text || '') || holds(k, (y) => y.type === 'mo' && /^[¬∀∃⊢⊨]$/.test(y.text))));
}
/** Whether a large ⋀ before `at` runs over statements in such a paper: ⋀ᵢ φᵢ and ⋀ xᵢ ≠ xⱼ, not ⋀ F ≤ x and ⋀{x : x ≤ a}. */
function isOfStatements(kids, at) {
  const [next, ...more] = kids.slice(at).filter((k) => k.type !== 'mspace');
  const has = (is) => [next, ...more].some((k) => k?.type === 'mo' && is.test(k.text));
  return next?.text !== '{' && (has(/^[≠∈∉]$/) || (/^[φϕψχθσpqrA-H]$/.test((stem(next)?.text || '').normalize('NFKC')) && !has(RELATION)));
}
/** The parts of a row in which they do: a display may hold several formulas, parted by commas. */
function joiningStatements(kids) {
  if (!kids.some((k) => JOINS.test(k.text || ''))) return new Set();
  if (kids.some((k) => k.type === 'mo' && /^[¬∀∃⊢⊨⊤]$/.test(k.text))) return new Set(kids);
  const parts = [[]];
  // a wide space parts the condition behind a formula from it: α ∧ β   (1 ≤ i ≤ n)
  for (const k of kids) if (k.type === 'mspace' || (k.type === 'mo' && /^[,;]$/.test(k.text))) parts.push([]); else parts.at(-1).push(k);
  return new Set(parts.filter((part) => joinsStatements(part)).flat());
}

/** More signs than any signature has. */
const LONGEST = 60;
/** Whether the brackets around `i` hold signs with a + among them, (+, +, −) or (1, −, +): nothing keeps a place free there. */
function isInSignature(kids, i, isOther = false) {
  let [from, to] = [i, i];
  // (0, +, −, ◆) and (ℤ, +, −) as well
  const isPart = (k) => /^[+−±∓,;]$/.test(k?.text || '') || /^m(n|i|space)$/.test(k?.type || '') || (k?.type === 'mo' && /^[^\p{L}()[\]{}⟨⟩|∣=<>]$/u.test(k.text || ''));
  while (to - from < LONGEST && isPart(kids[from - 1])) from--;
  while (to - from < LONGEST && isPart(kids[to + 1])) to++;
  if (to - from >= LONGEST) return false;
  const isAlone = (k, n, list) => [list[n - 1], list[n + 1]].every((y) => !y || /^[,;]$/.test(y.text || ''));
  if (!(/^([([{⟨]?)$/.test(kids[from - 1]?.text || '') && (to + 1 >= kids.length || /^[)\]}⟩]$/.test(signOf(kids[to + 1])?.text || '')))) return false;
  if (kids.slice(from, to + 1).some((k, n, list) => /^[+±∓]$/.test(k.text || '') && isAlone(k, n, list))) return true;
  // the (−, −) of {(+, −), (−, −)}
  if (isOther || kids[from - 1]?.text !== '(' || !kids.slice(from, to + 1).every((k) => /^[−,;]$/.test(k.text || ''))) return false;
  const near = kids.slice(Math.max(0, i - LONGEST), i + LONGEST);
  return near.some((k, n) => /^[+±∓]$/.test(k.text || '') && isInSignature(near, n, true));
}

/** The signs that join two things; the star may be Hodge's, −⋆ω. */
const TIES = /^[⊗⊠©×∘⊕⊞⊙∧∨∩∪⊸◦]$/;
/** Whether the − at `i` keeps the place of an argument free, as in K(−), S(A, −) and L(− | −); |V| − |W| and (−|x|) are reckoned. */
function isPlace(kids, i) {
  const [last, next] = [kids[i - 1], kids[i + 1]].map((k) => stem(k)?.text || '');
  // (− ⊗ −), a ⊗ −: what a sign that joins two things has on its side
  if (TIES.test(next) && (!last || /^[([,;:=→⟶]$/.test(last) || TIES.test(last))) return true;
  if (TIES.test(last) && (!next || /^[)\],;=:→⟶]$/.test(next))) return true;
  // − · x, the map that multiplies on the right: nothing is taken from nothing times x
  if (/^[·⋅]$/.test(next) && (!last || /^[([,;:=→⟶]$/.test(last)) && startsOperand(kids[i + 2])) return true;
  if (/^[|∣]$/.test(next)) return /^[(,]$/.test(last) && kids[i + 2]?.text === '−' && /^[),]$/.test(kids[i + 3]?.text || '');
  if (/^[|∣]$/.test(last)) return /^[),]$/.test(next) && kids[i - 2]?.text === '−' && /^[(,]$/.test(kids[i - 3]?.text || '');
  // Hom(− → C), and ⟨⟨−⟩⟩ of whatever stands there
  if (/^[→⟶↦]$/.test(next) && (!last || /^[([{,;]$/.test(last)) && startsOperand(kids[i + 2])) return true;
  if (last === '⟨' && next === '⟩') return true;
  // o ⋆ (−), an action on whatever stands there
  if (last === '(' && next === ')' && (TIES.test(kids[i - 2]?.text || '') || /^[⋆∗·⋅]$/.test(kids[i - 2]?.text || '')) && isOperand(kids[i - 3])) return true;
  // p · −, the map that takes something p times
  if (/^[·⋅]$/.test(last) && (!next || next === ')') && isOperand(kids[i - 2])) return true;
  return /^[([{,;]$/.test(last) && /^[)\]},;]$/.test(next) && (/^[,;]$/.test(last) || /^[,;]$/.test(next) || isOperand(kids[i - 2]) || kids[i + 2]?.text === '(' || kids[i + 1].type === 'msub' || /^[△▵▴▲▽▿▾▼↑↓⇑⇓]$/.test(stem(kids[i - 2])?.text || ''));
}

const endOf = (x) => (x?.type === 'mrow' ? endOf(x.kids.at(-1)) : x);
const isBoldCapital = (x) => isLetter(x) && /^[\u{1d400}-\u{1d419}\u{1d468}-\u{1d481}\u{1d5d4}-\u{1d5ed}\u{1d63c}-\u{1d655}]$/u.test(x.text);
/** Whether the brackets that end before `at` hold nothing but letters with what stands at them. */
function holdsLetters(row, at) {
  const from = lastBefore(row, at - 1, (k) => k.text === '(');
  return from >= 0 && at - 1 > from + 1 && row.slice(from + 1, at - 1).every((k) => isLetter(stem(k)));
}
/** Whether the brackets at `at` hold a space by itself, (X), or with its coefficients, (X, ℂ). */
function isOfSpace(row, at) {
  const [first, sign, second, end] = row.slice(at + 1, at + 5);
  const isName = (x) => isLetter(stem(x)) && /^\p{Lu}$/u.test(stem(x).text.normalize('NFKC'));
  return isName(first) && (sign?.text === ')' || (sign?.text === ',' && isLetter(stem(second)) && /^[\p{Lu}]$/u.test(stem(second).text.normalize('NFKC')) && end?.text === ')'));
}

/**
 * What is no power for its base or its own form, whatever the paper has besides:
 * Inc_n^m and Meas^λ, a name of several letters; ⊗^L, a sign; 𝒮ℋ^{≤0} and
 * (M_x)^{>p}, a relation; (−)^x, a functor whose argument is left open; and
 * H^{−i}(X), a cohomology.
 */
function isNoPower(x, high, { row, at } = {}) {
  const kids = high.type === 'mrow' ? high.kids.filter((k) => k.type !== 'mspace') : [high];
  // B_{0,0}^{+−}: two signs are a label
  if (kids.length > 1 && kids.every((k) => k.type === 'mo' && /^[+−±∓-]$/.test(k.text))) return true;
  // O_z^▴
  if (kids.length === 1 && /^[△▵▴▲▽▿▾▼◁▷◀▶□■◇◆○●]$/.test(kids[0].text || '')) return true;
  if (!kids.length || (kids.length === 1 && kids[0].type === 'mo' && !RELATION.test(kids[0].text))) return false;
  // T^{++}
  if (kids.length > 1 && kids.every((k) => k.type === 'mo' && /^[+−±∓]$/.test(k.text))) return true;
  // M^{SO(3)}: what a group leaves as it is; a product F·G(3) begins with one letter
  const isOfName = (k) => k.type === 'mi' && /^\p{Lu}+$/u.test(k.text.normalize('NFKC'));
  const open = kids.findIndex((k) => k.text === '(');
  if (open > 0 && kids.at(-1).text === ')' && kids.slice(0, open).every(isOfName) && /^(P?[SG]L|P?S?[OU]|Sp|SU|GSp|Spin|E|F|G)$/.test(kids.slice(0, open).map((k) => k.text.normalize('NFKC')).join('')) && (open > 1 || kids[0].text.length > 1) && !/^(mn)$/.test(stem(x.base)?.type) && stem(x.base)?.text !== 'e') return true;
  if (/^[<>≤≥⩽⩾]$/.test(kids[0].text || '') && kids.length > 1) return true;
  // λ^{+Mat}: a word with a sign is a label
  if (kids.length === 2 && /^[+−±]$/.test(kids[0].text || '') && ((kids[1].type === 'mtext' && /\p{L}{2}/u.test(kids[1].text)) || (kids[1].type === 'mi' && kids[1].upright && !kids[1].operator && [...kids[1].text].length > 2))) return true;
  // L^{•+1} of a complex
  if (/^[•∙]$/.test(kids[0].text || '')) return true;
  // the c of ^c\,_d behind other places
  if (isNothing(x.base) && x.low && isLetter(high)) return true;
  const base = stem(x.base);
  // the half-space ℍ^n, 𝔸^r and the sphere 𝕊^{2n−1} are named by their dimension, and 𝔸^2 is one of them
  if (/^[ℙ𝔸𝔹𝔻ℍ𝕊]$/u.test(base?.text || '')) return !/^[−-]$/.test(kids[0].text || '') && kids[0].type !== 'mo';
  // (x : X)^{[1]}, E^{[2]} and N^{(n)}: what has brackets of its own there is a number of something
  if (kids.length === 3 && /^(\(\)|\[\])$/.test(kids[0].text + kids[2].text) && (isLetter(kids[1]) || kids[1].type === 'mn') && (base?.type !== 'mn' || (kids[0].text === '[' && isLetter(row?.[at - 2])))) return true;
  // ∂^m f / ∂x^m and ∂^{|α|+1}
  if (base?.text === '∂' || row?.[at - 2]?.text === '∂') return isLetter(high) || (base?.text === '∂' && kids.length > 1);
  // f ∈ ℓ^2, ℓ^p(ℤ)
  if (base?.text === 'ℓ' && kids.length === 1 && (row?.[at - 2]?.text === '∈' || (row?.[at]?.text === '(' && /^[\p{Lu}ℕℤ]$/u.test(row[at + 1]?.text || '')))) return true;
  const isLettersOnly = kids.every((k) => k.type !== 'mn' && k.type !== 'mfrac' && !/^[+−/*·×-]$/.test(k.text || ''));
  if (base?.type === 'mo' && /^[⊗⊠⊕⊞⊙∘⋆∗×∧∨⋊⋉]$/.test(base.text)) return isLettersOnly;
  const name = base?.type === 'mi' && base.upright ? base.text.normalize('NFKC') : '';
  // SVT^2(λ)
  if (name === 'Gr') return true;
  if (/^\p{Lu}{3,}$/u.test(name) && row?.[at]?.text === '(') return true;
  if (/^\p{Lu}\p{Ll}\p{L}*$/u.test(name) && !/^(Re|Im|Ai|Bi|Li|Ei|Si|Ci)$/.test(name)) return isLettersOnly || (kids.length === 1 && kids[0].text === '1');
  if (base?.text === ')' && row && isLettersOnly && /^\([−·⋅•∙-]\)$/.test(row.slice(Math.max(0, at - 3), at).map((k) => (k === row[at - 1] ? ')' : k.text || '?')).join(''))) return true;
  const isLast = base?.type === 'mi' ? isLetter(base) && base.text !== 'e' : /^[)\]}|]$/.test(endOf(base)?.text || '');
  const isPair = base?.type === 'mrow' ? endOf(base)?.text === ')' && base.kids.some((k) => k.text === ',') : base?.text === ')' && row && endsPair(row, at - 1);
  // d^Λ, an operator of its own, and what the capital Greek letter above a letter names
  if (base?.type === 'mi' && base.upright && /^[dδ∂]$/.test(base.text) && isLetter(high)) return true;
  if ((base?.type === 'mi' ? isLast : isPair) && isLetter(high) && /^[ΓΔΘΛΞΠΣΥΦΨΩ]$/.test(high.text.normalize('NFKC'))) return true;
  // W^{𝐌^{-1}} and V(G)^𝐀: a matrix is the exponent of e and of numbers only
  if ((isLast || base?.text === 'ℵ') && isBoldCapital(kids[0].type === 'msup' ? kids[0].base : kids[0])) return true;
  // β^{\bar a}, a place with a bar
  if (isLast && high.type === 'mover' && high.accent && isLetter(high.base)) return true;
  // ∃^Q, a quantifier of its own
  if (/^[∃∀]$/.test(base?.text || '')) return true;
  // B_i^{0a}
  if (isLast && kids.length > 1 && kids[0].text === '0' && isLetter(kids[1])) return true;
  // the complement (I ∪ {1})^c
  if (base?.type !== 'mi' && isLast && high.text === 'c' && isLetter(high)) return true;
  // U^{T_n^i}, what has two indices itself, and M^{π^m}
  if (isLast && base.type === 'mi' && isLetter(high.base) && (high.type === 'msubsup' || (high.type === 'msup' && ((isLetter(high.script) && (x.low || /^[\p{Lu}α-ω]$/u.test(base.text.normalize('NFKC')))) || /^[+∗*]$/.test(high.script.text || ''))))) return true;
  // ψ^{L/R} of modes from the left or the right
  if (isLast && isLetter(base) && kids.length === 3 && kids[1].text === '/' && [kids[0], kids[2]].every((k) => isLetter(k) && /^\p{Lu}$/u.test(k.text.normalize('NFKC')))) return true;
  const isCapital = isLetter(base) && /^\p{Lu}$/u.test(base.text.normalize('NFKC')) && !/^[ℂℕℚℝℤ𝔽]$/u.test(base.text);
  // D_H^{ε−n}
  if (isCapital && x.low && kids.length > 1 && isLetter(stem(kids[0])) && kids[0].type === 'mi' && /^[−-]$/.test(kids[1].text || '')) return true;
  // W_j^2(Ω)
  if (isCapital && x.low && high.type === 'mn' && row?.[at]?.text === '(' && isOfSpace(row, at)) return true;
  // (Δα)^μ
  if (base?.text === ')' && isLetter(high) && /^[μνρσω]$/.test(high.text) && row && holdsLetters(row, at)) return true;
  // the invariants ⟨α, β⟩_γ^Y of a space Y
  if (endOf(base)?.text === '⟩' && x.low && isLetter(stem(kids[0])) && /^\p{Lu}$/u.test(stem(kids[0]).text.normalize('NFKC'))) return true;
  // X^{[1]×[1]} and S^{[1]∗b}: shapes, and no numbers
  if (isLetter(base) && kids.length > 3 && kids[0].text === '[' && kids[2]?.text === ']' && /^[×∗*⊗]$/.test(kids[3].text || '')) return true;
  // the order of the norm of H^{|α|}
  if (isCapital && kids.length > 2 && [kids[0], kids.at(-1)].every((k) => /^[|∣]$/.test(k.text || ''))) return true;
  // X^{2×3}, of six dimensions
  if (isCapital && kids.length === 3 && kids[1].text === '×' && kids[0].type === 'mn' && kids[2].type === 'mn') return true;
  // H^{2n−k}(X) and Ω^{2k}(X, ℂ): of a space
  if (isCapital && kids.length > 1 && row?.[at]?.text === '(' && isOfSpace(row, at) && kids.every((k) => isLetter(k) || k.type === 'mn' || k.text === 'dim' || /^[+−\u2061-]$/.test(k.text))) return true;
  // C_ℓ^{(d−3)/2}(x), a polynomial with what it depends on above
  if (isCapital && x.low && row?.[at]?.text === '(' && kids.some((k) => k.type === 'mfrac' || k.text === '/') && /\p{L}/u.test(textOf(high))) return true;
  const isStep = kids.length > 1 && /^[−-]$/.test(kids[0].text || '') && kids.some((k) => isLetter(k)) && kids.every((k) => isLetter(k) || k.type === 'mn' || /^[+−-]$/.test(k.text));
  return isStep && base?.type === 'mi' && /^H$/.test(base.text.normalize('NFKC')) && row?.[at]?.text === '(';
}

/** {x : X, u : Y | A(x, u)}: a capital right behind the colon, and then a comma or a bar, is what x is of; the bar says "such that". */
function isTyping(list, i, from, to) {
  const plain = list.slice(from, to).filter((k) => k.type !== 'mspace');
  const at = plain.indexOf(list[i]);
  const [before, thing, after] = [plain[at - 2], plain[at + 1], plain[at + 2]];
  return (at === 1 || before?.text === ',') && isLetter(stem(thing)) && /^\p{Lu}$/u.test(stem(thing).text.normalize('NFKC')) && !!after && (after.text === ',' || isBar(after)) && plain.slice(at + 2).some((k) => isBar(k));
}

/** {u ∈ X | u|_{∂Ω} = 0}: of two bars the second is a restriction, and the first says "such that". */
function beginsRestriction(list, at, from, to, braces) {
  if (!braces || !isBar(list[at])) return false;
  const held = list.slice(at + 1, to).filter((x) => x.type !== 'mspace');
  const isBarOf = (x) => signOf(x) && isBar(signOf(x));
  const end = held.findIndex(isBarOf);
  return end > 0 && end < 4 && held[end].type === 'msub' && /^[=≡≥≤>]$/.test(held[end + 1]?.text || '') && !held.slice(end + 1).some(isBarOf)
    && !list.slice(from, at).some(isBarOf) && list.slice(from, at).some((x) => /^[∈⊂⊆]$/.test(x.text || ''));
}

/**
 * P{x | x > 0} is the measure of a set and P{X > 1 | Y} a chance: the small
 * letters before the bar of a set say nothing yet, and one of them has its
 * relation behind it. So it is in what σ(X_s | s ≤ t) is made of.
 */
function namesSet(name, before, after) {
  const isRelation = (x) => x.type === 'mo' && RELATION.test(x.text);
  const lettersIn = (x) => (isLetter(x) ? [x.text] : partsOf(x).flatMap(lettersIn));
  const letter = name.text.normalize('NFKC');
  if (!after.some(isRelation)) return false;
  if (letter === 'σ') { const run = before.flatMap((x) => (x.type === 'msub' ? lettersIn(x.script) : [])); return isLetter(after[0]) && run.includes(after[0].text) && isRelation(after[1] || {}); }
  const [first, sign] = before;
  const known = sign?.text === '∈' && /^ω$/.test(first.text?.normalize('NFKC') || '') ? [first] : before;
  const names = known.filter((x) => x.type !== 'mo');
  if (!/^[Pℙ]$|^Pr/u.test(letter) || !names.every((x) => isLetter(stem(x)) && /^\p{Ll}$/u.test(stem(x).text.normalize('NFKC'))) || known.some((x) => x.type === 'mo' && !/^[(),]$/.test(x.text))) return false;
  const told = new Set(names.map(textOf));
  const holds = (x) => told.has(textOf(x)) || partsOf(x).some(holds);
  return after.some(holds);
}

/** One letter or several, no number and no sign. */
const namesOnly = (x) => isLetter(x) || (x?.type === 'mrow' && x.kids.length > 0 && x.kids.every(isLetter));
/** Whether the brackets that begin at `from` hold one, (a_i = b_i). */
function holdsStatement(kids, from) {
  let depth = 0;
  for (const k of kids.slice(from, from + WIDEST)) {
    if (k.type === 'mspace' && !depth) continue;
    if (!depth && (k.text === '{' || (k.type === 'mrow' && k.kids[0]?.text === '{'))) return false; // ⋀{x : x ≤ a} is taken of a set
    if (/^[([{]$/.test(signOf(k)?.text || k.text || '') && k.type === 'mo') depth++; else if (/^[)\]}]$/.test(k.text || '')) depth--;
    if (depth ? saysLogic(k) : k.type === 'mrow' && k.kids.some(saysLogic)) return true;
    if (!depth) return false;
  }
  return false;
}

let logic = false;
/** Whether a document, whose characters are `letters`, speaks of logic: ∧ is "and" there, and ∨ "or". ∀ is in papers of every field, so it only counts in the formula it stands in; ∨ is also the maximum of two numbers and the sign of a dual. */
const lookForLogic = (letters) => { logic = ['¬', '⊢', '⊨'].some((c) => letters.has(c)); };

const SIMILAR = 'is distributed as, or similar to,';
const isPoint = (x) => x?.text === '.';
const isNothing = (x) => !x || (x.type === 'mrow' && !x.kids.length);
/** The unit astronomers set over a decimal point (28.″1 is 28.1″), or undefined. */
function unitOverPoint(x) {
  if (x?.type === 'msup' || (x?.type === 'mover' && !x.accent)) return isPoint(x.base) ? x.script : undefined;
  const [point, sup] = x?.type === 'mrow' && x.kids.length === 2 ? x.kids : [];
  return isPoint(point) && sup.type === 'msup' && isNothing(sup.base) ? sup.script : undefined;
}
/** \operatorname{c-Ind}: the hyphen of a name, which TeX sets with it, takes nothing away. */
function withHyphens(list) {
  const isName = (x) => x?.type === 'mi' && x.upright && /^\p{L}+$/u.test(x.text);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const [last, next] = [out.at(-1), list[i + 1]];
    if (list[i].type === 'mo' && list[i].text === '-' && isName(last) && isName(next) && last.text.length + next.text.length > 2) { out[out.length - 1] = { ...last, text: `${last.text}-${next.text}` }; i++; } else out.push(list[i]);
  }
  return out;
}
function pointsWithUnits(list) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const [last, next] = [out.at(-1), list[i + 1]];
    const script = last?.type === 'mn' && next?.type === 'mn' ? unitOverPoint(list[i]) : undefined;
    if (script) { out[out.length - 1] = { type: 'msup', base: { type: 'mn', text: `${last.text}.${next.text}` }, script }; i++; } else out.push(list[i]);
  }
  return out;
}
const isNumber = (x) => x?.type === 'mn' || (/^m(sup|sub|subsup)$/.test(x?.type) && x.base?.type === 'mn');
const LAWS = /^(unif(orm)?|(log|half)?norm(al)?|gauss(ian)?|bern(oulli)?|(neg(ative)?)?bin(om(ial)?)?|poi(s(son)?)?|(inv(erse)?)?gamma|(inv(erse)?)?wish(art)?|beta|dir(ichlet)?|cat(egorical)?|mult(i(nomial)?)?|geom(etric)?|laplace|cauchy|weibull|pareto|student|chisq|rademacher|discrete|zipf|exponential|gp|dp|crp|mvn|(n|g)?ig|n?iw|nb)$/i;
const SCRIPT_CAPITAL = /[\u{1d49c}-\u{1d4b5}ℬℰℱℋℐℒℳℛ]/u;
const wordsIn = (x) => (x ? (x.text || '') + (x.kids || [x.base, x.script, x.low, x.high]).map(wordsIn).join('') : '');
const firstIn = (x) => (x?.type === 'mrow' ? firstIn(x.kids.find((k) => k.type !== 'mspace')) : x);
/** The name that begins at `i`: IG is typed as a product by some, and \mathcal{GP} is a group of its own. */
function nameAt(kids, i) {
  const held = kids[i]?.type === 'mrow' && !kids[i].fenced ? kids[i].kids : kids.slice(i);
  const end = held.findIndex((k) => !(isLetter(k) && /^\p{Lu}$/u.test(k.text.normalize('NFKC'))));
  const letters = held.slice(0, end < 0 ? undefined : end);
  return letters.length > 1 && (end < 0 || held[end].text === '(' || held[end].fenced) ? letters.map((k) => k.text.normalize('NFKC')).join('') : stem(kids[i])?.text || '';
}
/** Whether what stands behind ∼ is one of the distributions with a name: Uniform, Exp(1), 𝒩(μ, σ²), χ². */
function isDistribution(kids, i) {
  const name = stem(kids[i]);
  const text = (name?.text || '').trim();
  // \mathcal{CN}, the complex normal one
  if (name?.type === 'mrow' && wordsIn(name) === '𝒞𝒩') return true;
  if (!['mi', 'mtext'].includes(name?.type)) return false;
  return LAWS.test(text) || (text === 'χ' && (kids[i].script || kids[i].high)?.text === '2') || /^(Exp|HalfCauchy)$/.test(text) || (/^[𝒩𝒰]$/u.test(text) && kids[i + 1]?.text === '(') || (text === 'CN' && ((kids[i + 1]?.fenced && kids[i + 1].kids[0]) || kids[i + 1])?.text === '(') || (text === '𝒞' && /^[𝒩𝑁N]$/u.test(kids[i + 1]?.text || '') && kids[i + 2]?.text === '(');
}
/** Whether what stands behind ∼ is surely no distribution: 𝒪(ε), a constant, log s, |x|, n², e^{−x}. A root or a fraction may be the factor of one. */
function isNoDistribution(kids, i) {
  const name = stem(kids[i]);
  const text = (name?.text || '').trim();
  const [open, first] = kids.slice(i + 1, i + 3);
  if (/^[O𝒪oΘΩ]$/u.test(text)) return (open?.type === 'mrow' ? open.kids[0] : open)?.text === '(';
  if (text === 'e' || text === 'exp') return /^[−-]/.test(wordsIn(kids[i].script || { kids: open?.text === '(' ? [first] : [] }));
  return ['mi', 'mtext'].includes(name?.type) && /^(const(ant)?\.?|a?(sin|cos|tan)h?|log|ln|lg|max|min)$/.test(text);
}
/** The letters a law is called by, beside capitals: a density or a measure; δ is one with its point, δ(y) or δ₀. */
const LAW_LETTER = /^[fgpqμνπρ]$/;
/**
 * Whether what stands behind ∼ may be a law at all, by its build: one name,
 * maybe with what it is a law of in brackets, or several with a known law or a
 * script capital among them. r^{-3}, (1+z)^{0.6}, T²/M, |k| and a sum are none.
 */
function mayBeLaw(kids, i) {
  let to = i;
  let depth = 0;
  for (; to < kids.length; to++) {
    const sign = kids[to].type === 'mo' ? kids[to].text : '';
    if (OPEN.test(sign)) depth++; else if (CLOSE.test(sign) && --depth < 0) break;
    if (!depth && (RELATION.test(sign) || /^[,;.≪≫≲≳→]$/.test(sign))) break;
  }
  const list = kids.slice(i, to).filter((k) => k.type !== 'mspace');
  if (LAWS.test(nameAt(list, 0))) return true;
  // a law for each case
  const parts = list[0]?.type === 'mrow' ? list[0].kids : list;
  const table = parts[0]?.text === '{' && parts.slice(1, 3).find((k) => k.type === 'mtable');
  const flat = (x) => (x?.type === 'mrow' && x.kids.length === 1 ? flat(x.kids[0]) : x);
  if (table) return table.rows.some(([cell]) => cell && mayBeLaw(flat(cell).type === 'mrow' ? flat(cell).kids : [flat(cell)], 0));
  // how often a policy visits a state: d_h^π
  if (list.length === 1 && isLetter(stem(list[0])) && stem(list[0]?.script || list[0]?.high)?.text?.normalize('NFKC') === 'π' && list[0].type !== 'msub') return true;
  // where a chain with the kernel P goes from the law μ, μP
  if (/^[μνπρ]$/.test(stem(list[0])?.text) && list.length === 2 && isLetter(stem(list[1])) && /^[KPQ]$/.test(stem(list[1]).text.normalize('NFKC'))) return true;
  const nameOf = (k) => { const n = stem(k); return /^m(i|text)$/.test(n?.type) ? n.text.trim() : ''; };
  if (list.some((k) => LAWS.test(nameOf(k)) || (nameOf(k) === 'χ' && (k.script || k.high)?.text === '2') || (SCRIPT_CAPITAL.test(nameOf(k)) && nameOf(k) !== '𝒪'))) return true;
  const [first, ...others] = list;
  const name = nameOf(first);
  const high = first?.type === 'msup' ? first.script : first?.high;
  // Exp(λ), but not exp(iωt)
  if (name === 'exp') return others.length === 3 && others[0].text === '(' && isLetter(stem(others[1]));
  if (!name || stem(first).operator || (high && /^[−+-]?[\d.]|\/|[−+-]\d+$/.test(textOf(high)))) return false;
  const inBrackets = !others.length || (others.length === 1 && others[0].type === 'mrow' && others[0].fenced) || (OPEN.test(others[0].text || '') && CLOSE.test(others.at(-1).text || '') && isBalanced(others.slice(1, -1)));
  const plain = name.normalize('NFKC');
  return inBrackets && ((plain === 'δ' && (others.length > 0 || /^[01xyzθ]/.test(textOf(first.script || first.low)))) || [...plain].length > 1 || /^\p{Lu}$/u.test(plain) || LAW_LETTER.test(plain));
}
const isUnit = (x) => x?.type === 'mspace' || x?.text === '%' || (['mi', 'mtext'].includes(stem(x)?.type) && (stem(x).upright || stem(x).type === 'mtext') && !stem(x).operator) || (stem(x)?.type === 'mrow' && stem(x).kids.length > 0 && stem(x).kids.every(isUnit));
/** Where the number at `i` ends that stands with its unit, or without one, for itself: 3 × 10⁵ km/s, 1/2, but not the 1 of 1/r². 0 for none. */
function endOfNumber(kids, i) {
  let k = i;
  if (/^[±−-]$/.test(kids[k]?.text || '')) k++;
  if (!isNumber(kids[k])) return 0;
  k++;
  while (/^[×·⋅±/–−-]$/.test(kids[k]?.text || '') && isNumber(kids[k + 1])) k += 2;
  while (isUnit(kids[k]) || (kids[k]?.text === '/' && isUnit(kids[k + 1]))) k++;
  return !kids[k] || (kids[k].type === 'mo' && !/^[/([{×·⋅√∑∏∫]$/.test(kids[k].text)) ? k : 0;
}
/** The value of the number at `i`: 0.02, −5, 10⁻³ or 3 × 10⁵; NaN for others. */
function valueAt(kids, i) {
  if (/^[−-]$/.test(kids[i]?.text || '')) return -valueAt(kids, i + 1);
  const one = (x) => (x?.type === 'mn' ? Number(x.text.replace(/,/g, '')) : x?.type === 'msup' && x.base.text === '10' ? 10 ** Number(wordsIn(x.script).replace('−', '-')) : NaN);
  return /^[×·⋅]$/.test(kids[i + 1]?.text || '') ? one(kids[i]) * one(kids[i + 2]) : one(kids[i]);
}
/** What stands in the brackets behind the letter at `i`, or in those that begin there; null for none. */
function heldAt(kids, i, isAlone) {
  const at = isAlone ? i : i + 1;
  const open = kids[at];
  if (open?.type === 'mrow' && open.fenced && open.kids[0]?.text === '(') return open.kids.length === 3 && open.kids[1].type === 'mrow' ? open.kids[1].kids : open.kids.slice(1, -1);
  if (open?.text !== '(') return null;
  let depth = 0;
  for (let k = at; k < kids.length; k++) {
    const sign = kids[k].type === 'mo' ? kids[k].text : '';
    if (OPEN.test(sign)) depth++; else if (CLOSE.test(sign) && !--depth) {
      const held = kids.slice(at + 1, k);
      if (isAlone && kids[k + 1] && !/^[,;.]$/.test(kids[k + 1].text || '') && !RELATION.test(kids[k + 1].text || '')) return null;
      return held.length === 1 && held[0].type === 'mrow' && !held[0].fenced ? held[0].kids : held;
    }
  }
  return null;
}
/** π(· | s), whatever stands on the letter: a law of what the dot stands for. */
function isLawOfDot(kids, i) {
  if (!['mi', 'mtext'].includes(stem(kids[i])?.type)) return false;
  const held = heldAt(kids, i) || [];
  return /^[·⋅∙]$/.test(held[0]?.text || '') && /^[|∣]$/.test(held[1]?.text || '');
}
/** (0, σ²I): a mean and a variance, or a pair. */
const isPairAt = (kids, i) => (heldAt(kids, i, true) || []).filter((k) => k.text === ',').length === 1;
/** (x, y) ∼ (x + 1, y): two points told to be one, which share a letter. */
function isSamePair(kids, i) {
  let from = i - 1;
  if (from < 0) return false; // in a cell of its own, x & ∼ (0, 1)
  if (signOf(kids[from])?.text === ')') while (from > 0 && kids[from].text !== '(') from--;
  const before = heldAt(kids, from, true) || [];
  const letters = new Set(before.map(stem).filter(isLetter).map((k) => k.text));
  return before.some((k) => k.text === ',') && heldAt(kids, i + 1, true).some((k) => isLetter(stem(k)) && letters.has(stem(k).text));
}
/** What ∼ at `i` is behind something. */
function similar(kids, i) {
  // two numbers may be the ends of a range
  let from = i - 1;
  while (from > 0 && !isNumber(kids[from]) && isUnit(kids[from])) from--;
  const first = /^[±−-]$/.test(kids[i + 1]?.text || '') ? i + 2 : i + 1;
  const end = endOfNumber(kids, i + 1);
  // 16K ∼ 20K: thousands, told of twice
  const [size, other] = [kids[i - 1], kids[first + 1]];
  if (isLetter(size) && isLetter(other) && size.text === other.text && /^[KMGBTk]$/.test(size.text.normalize('NFKC')) && isNumber(kids[i - 2]) && isNumber(kids[first]) && first === i + 1 && (!kids[first + 2] || (kids[first + 2].type === 'mo' && !/^[/([{×·⋅]$/.test(kids[first + 2].text))) && valueAt(kids, i - 2) < valueAt(kids, first)) return 'to';
  // 5 km, 15R and 2n, but 1/r² is a law
  if (isNumber(kids[first]) && (!end || !isNumber(kids[from]) || endOfNumber(kids, from) !== i)) return end || kids[first + 1]?.text !== '/' ? 'is about' : 'is similar to';
  if (end) {
    if (/^[−-]$/.test(kids[from - 1]?.text || '') && !isOperand(kids[from - 2])) from--;
    // 1 ∼ 2 may be two neighbours in a graph
    const isMeasured = [...kids.slice(from, i), ...kids.slice(i + 1, end)].some((x) => x.type !== 'mn' || x.text.includes('.'));
    return isMeasured && valueAt(kids, from) < valueAt(kids, i + 1) ? 'to' : 'is similar to';
  }
  if (/^[|∣‖∥⦀…⋯]$/.test(kids[i + 1]?.text || '')) return 'is similar to';
  // (0.5 - 1.1) × 10⁻³³ eV
  const [open, one, sign, two, close] = kids.slice(i + 1, i + 6);
  if (open?.text === '(' && isNumber(one) && /^\s*[−–-]\s*$/.test(sign?.text || '') && isNumber(two) && close?.text === ')' && valueAt(kids, i + 2) < valueAt(kids, i + 4)) { sign.said = 'to'; return 'is about'; }
  if (!startsOperand(kids[i + 1])) return null;
  if (isLawOfDot(kids, i + 1)) return 'is distributed as';
  if ((i || kids[i].isBehind) && isPairAt(kids, i + 1)) return isSamePair(kids, i) ? 'is similar to' : SIMILAR;
  return isDistribution(kids, i + 1) ? 'is distributed as' : isNoDistribution(kids, i + 1) || !(i || kids[i].isBehind) || !mayBeLaw(kids, i + 1) ? 'is similar to' : SIMILAR;
}

/** |ψ⟩ and ⟨ψ| of quantum mechanics as one thing with its name; the parts of ⟨φ|ψ⟩ are none. */
function withKets(kids) {
  const out = [];
  const nextEnd = []; // for each place that of the next bar or ⟨⟩ behind it
  for (let i = kids.length - 1, at = -1; i >= 0; i--) { nextEnd[i] = at; if (/^[|∣‖⟨⟩]$/.test(signOf(kids[i])?.text)) at = i; }
  let lastAngle = '';
  /** Whether what begins with the ⟨ before kids[from] goes on to a ⟩: it is no bra then. */
  const goesOn = (from) => {
    let depth = 0;
    let [isEqual, isBarred] = [false, false];
    for (let k = from; k < kids.length; k++) {
      const sign = signOf(kids[k])?.text;
      // ⟨a, b | a² = 1⟩ is a group, ⟨ψ|A = |φ⟩ has two of their own
      if (/^[⟨⟩]$/.test(sign)) return sign === '⟩' && !(isEqual && isBarred);
      if (/^[|∣]$/.test(sign)) isBarred = true; else if (sign === '=') isEqual = true;
      if (OPEN.test(sign)) depth++;
      else if (CLOSE.test(sign) && --depth < 0) return false;
    }
    return false;
  };
  for (let i = 0; i < kids.length; i++) {
    const [close, named] = isBar(kids[i]) ? [/^⟩$/, 'ket'] : kids[i].type === 'mo' && kids[i].text === '⟨' ? [/^[|∣]$/, 'bra'] : [];
    const j = named ? nextEnd[i] : -1;
    // ⟨v, |k|=1⟩: a bar behind a comma opens a value
    const end = named === 'bra' ? kids.slice(i + 1, Math.max(j, i + 1)).findLast((x) => x.type !== 'mspace') : null;
    // in T | (N, M)[t⟩ the bar opens nothing
    // ⟨a, |b|c⟩ has two sides, and in ⟨4|x|², y⟩ the bars are those of a size
    const isSize = named === 'bra' && j > i && nextEnd[j] > j && isBar(signOf(kids[nextEnd[j]]) || {}) && /^msu(p|bsup)$/.test(kids[nextEnd[j]].type);
    const isProduct = named === 'bra' && kids.slice(i + 1, j).some((x, k, inner) => x.type === 'mo' && x.text === ',' && isBalanced(inner.slice(0, k)) && inner.slice(0, k).concat(inner.slice(k + 1)).some((y) => !/^m[in]$/.test(y.type) && y.type !== 'mspace'));
    const isPair = j > i + 1 && !isProduct && !isSize && !(end?.type === 'mo' && /^[,;:=<>≤≥+−]$/.test(end.text)) && close.test(signOf(kids[j]).text) && isBalanced(kids.slice(i + 1, j)) && (named === 'bra'
      ? (kids[j + 1] && isBar(kids[j + 1])) || !goesOn(j + 1)
        // |1⟩⟨2| + a|2⟩⟨3|
        || (/^[+−-]$/.test(kids[j + 1]?.text || '') && out.at(-1)?.named === 'ket')
      : lastAngle !== '⟨');
    if (!isPair) { out.push(kids[i]); if (kids[i].type === 'mo' && /^[⟨⟩]$/.test(kids[i].text)) lastAngle = kids[i].text; continue; }
    const row = { type: 'mrow', named, kids: [...kids.slice(i, j), signOf(kids[j])] };
    out.push(kids[j].type === 'mo' ? row : { ...kids[j], base: row });
    i = j;
  }
  return out;
}

/** What < may stand behind and open a bracket: nothing it could compare. */
const opensHere = (x) => !x || (x.type === 'mo' && !CLOSE.test(x.text) && !/^[,;:!∅∞′]$/.test(x.text)) || (/^m(sub|sup|subsup|under|over|underover)$/.test(x.type) && stem(x)?.type === 'mo' && !CLOSE.test(stem(x).text));
/**
 * <v> and <a, b> as many type a mean, a product or a bracket of quantum
 * mechanics: a < with nothing before it to compare, and a > behind something
 * and not before a number, with no word and no other relation between them.
 * ½<a, b> is one too where the > has nothing behind it to compare.
 */
function withAngles(kids) {
  const list = kids.filter((x) => x.type !== 'mspace');
  // |a>, typed by hand: behind that > stands nothing it could be greater than, and the bar before it has no mate
  list.forEach((x, j) => {
    if (!isSign(x, '>') || (list[j + 1] && !(list[j + 1].type === 'mo' && /^[+−=,;.)\]}<∈⊗-]$/.test(list[j + 1].text)))) return;
    const at = list.slice(0, j).findLastIndex((y) => isBar(y));
    const held = list.slice(at + 1, j);
    const from = list.slice(0, j).findLastIndex((y) => /^[⟩>]$/.test(y.text || '')) + 1;
    if (at < 0 || !held.length || !isOperand(held.at(-1)) || !isBalanced(held) || held.some((y) => y.type === 'mtext' || (y.type === 'mo' && RELATION.test(y.text))) || list.slice(from, at + 1).filter((y) => isBar(signOf(y) || {})).length !== 1 || list.slice(from, at).some((y) => isSign(y, '<'))) return;
    x.text = '⟩';
  });
  for (let i = 0; i < list.length; i++) {
    if (!isSign(list[i], '<')) continue;
    const j = list.findIndex((x, n) => n > i && signOf(x)?.text === '>');
    const held = list.slice(i + 1, j);
    // <.,.>, the product itself with places for what it takes
    const isOfPlaces = j > i && held.length > 0 && held.every((x) => /^[.,·⋅∙…]$/.test(x.text || '')) && held.some((x) => x.text !== ',');
    if (isOfPlaces) { list[i].text = '⟨'; signOf(list[j]).text = '⟩'; i = j; continue; }
    // (−A² − A⁻²)<D>: behind that > stands nothing it could be greater than
    const isShut = j > i && (!list[j + 1] || /^[)\]},;.]$/.test(list[j + 1].text || ''));
    const isPair = isShut || (held.some((x) => x.text === ',') && /^[+=]$/.test(list[j + 1]?.text || ''));
    if (!isPair && !opensHere(list[i - 1])) continue;
    // i_1 < … < i_m, i_m > a
    if (/^[⋯…]$/.test(list[i - 1]?.text || '') && list.slice(0, i).some((x) => isSign(x, '<'))) continue;
    if (j < i + 2 || !isOperand(held.at(-1)) || isNumber(list[j + 1]) || !isBalanced(held) || held.some((x) => x.type === 'mtext' || (x.type === 'mo' && RELATION.test(x.text)))) continue;
    list[i].text = '⟨';
    signOf(list[j]).text = '⟩';
    i = j;
  }
  return kids;
}

/** Whether all brackets that open or close among some signs do both there. */
function isBalanced(kids) {
  let depth = 0;
  for (const x of kids) {
    const sign = signOf(x)?.text;
    if (OPEN.test(sign)) depth++;
    else if (CLOSE.test(sign) && --depth < 0) return false;
  }
  return !depth;
}

/** A sign, also one that carries a script: the ) of (x)² stands with its 2. */
const signOf = (x) => (x.type === 'mo' ? x : /^m(sub|sup|subsup)$/.test(x.type) && x.base?.type === 'mo' ? x.base : null);

/** Whether a bar behind `x` may end or part something; words of the sentence are not of the formula: |a| < 1 whenever |b| < 1; a sum, a max or a mean goes on. */
const MEANS = /^[𝔼ℙ𝐄𝐏𝖤𝖯]$/u;
const endsValue = (x) => isOperand(x) && isOperand(stem(x)) && !stem(x).operator && !MEANS.test(stem(x).text) && !(x.type === 'mtext' && /[\s.]$/.test(x.text));

/**
 * Whether digits between commas are the thousands of one number: 12,000 or
 * 1,250 or 10,040. What may as well be a list is none, 100,200 or 50,100,
 * unless the author has typed 100{,}200 (`isSure`).
 */
function areThousands([first, ...groups], isSure) {
  if (!/^[1-9]\d{0,2}$/.test(first) || !groups.length || !groups.every((g, i) => (i < groups.length - 1 ? /^\d{3}$/ : /^\d{3}(?:\.\d+)?$/).test(g))) return false;
  return isSure || first.length === 1 || groups.some((g) => g.startsWith('0'));
}

/** Makes one letter of the ç that \\ooalign puts together, as in \\text{ção}, and one word of what it stands in. */
function joinCedillas(x) {
  if (!x || typeof x !== 'object') return x;
  for (const key of BASES) if (x[key]) x[key] = joinCedillas(x[key]);
  if (x.rows) x.rows = x.rows.map((r) => r.map(joinCedillas));
  if (x.kids) {
    const was = x.kids;
    x.kids = was.map(joinCedillas);
    if (x.kids.some((k, i) => k !== was[i])) x.kids = x.kids.reduce((all, k) => { const last = all.at(-1); if (last?.type === 'mtext' && k.type === 'mtext' && !last.number && !k.number) all[all.length - 1] = { ...last, text: last.text + k.text }; else all.push(k); return all; }, []);
    if (x.type === 'mrow' && x.kids.length === 1 && was.length > 1) return x.kids[0];
  }
  if (x.type !== 'mtable' || x.rows.length !== 2 || x.rows.some((r) => r.length !== 1)) return x;
  const parts = x.rows.map(([cell]) => cell?.text || '');
  const letter = parts.find((p) => /^[A-Za-z]$/.test(p));
  const below = parts.map((p) => ({ '¸': '\u0327', '˛': '\u0328' })[p]).find(Boolean);
  return letter && below ? { type: 'mtext', text: (letter + below).normalize('NFC') } : x;
}

/** Whether the two digits at `i`, typed 0,1, are a list where they stand and no decimal: {0,1}, [0,5], (1,2), i = 1,2. */
function isPairListed(kids, i, measured) {
  const [open, close] = [kids[i - 1]?.text, kids[i + 3]?.text];
  if (/^[{[]$/.test(open || '') && close) return true;
  const [first, last] = [kids[i].text, kids[i + 2].text];
  if (open === '(' && close === ')') return last?.length === 1 && +last === +first + 1;
  return last?.length === 1 && /^[=≠]$/.test(open || '') && /^[i-nrs]$/.test(kids[i - 2]?.text || '') && !measured.has(`${kids[i - 2].text} ${first},${last}`);
}

/** Makes one number of 16{,}384, wherever it stands; `hasDecimals`: this paper has a comma for the decimal point; `decimals`: the numbers it types so without braces; `measured`: "i 0,1" where a unit stands behind it. */
function joinTyped(x, hasDecimals, decimals = new Set(), measured = new Set()) {
  if (!x || isLeaf(x.type)) return;
  const kids = x.kids || [];
  for (const y of [...BASES.map((key) => x[key]), ...(x.rows || []).flat(), ...kids]) joinTyped(y, hasDecimals, decimals, measured);
  for (let i = 0; i < kids.length; i++) {
    // 14,2135 and the 0{,}254 of 0{,}254^{***}; but (3.12^2) is a tiling, also where babel prints it with a comma
    const [comma, next] = [kids[i + 1], kids[i + 2]];
    const decimal = next?.type === 'msup' ? next.base : next;
    if (kids[i]?.type === 'mn' && comma?.text === ',' && decimal?.type === 'mn' && (kids[i + 3]?.text !== ',' || kids[i + 4]?.type !== 'mn') && kids[i - 1]?.text !== ',' && /^\d+$/.test(kids[i].text + decimal.text) && ((decimals.has(`${kids[i].text},${decimal.text}`) && !isPairListed(kids, i, measured)) || (comma.isInNumber && next.type === 'msup' && hasDecimals && !(kids[i - 1]?.text === '(' && kids[i + 3]?.text === ')' && kids[i].text !== '0')))) {
      const whole = { ...decimal, text: `${kids[i].text},${decimal.text}`, said: `${kids[i].text} comma ${decimal.text}` };
      kids.splice(i, 3, next === decimal ? whole : { ...next, base: whole });
      continue;
    }
    let end = i + 1;
    while (kids[i]?.type === 'mn' && kids[end]?.isInNumber && kids[end + 1]?.type === 'mn') end += 2;
    const own = kids.slice(i, end).filter((k) => k?.type === 'mn').map((k) => k.text);
    // in bold they are signs of their own
    const digits = own.map((d) => d.normalize('NFKC'));
    // (3.6.3.6) and (3^2.4.3.4), whose points babel has made commas, are lists
    if (kids[i]?.type === 'mn' && kids[i - 1]?.isInNumber && kids[i - 2]) { i = end - 1; continue; }
    if (areThousands(digits, true) && !(hasDecimals && digits.length === 2)) kids.splice(i, end - i, { ...kids[i], text: own.join(',') });
    // 0{,}2 is 0.2 where a comma parts the decimals: one number, whose comma is said
    else if (digits.length === 2 && digits.every((d) => /^\d+$/.test(d))) kids.splice(i, end - i, { ...kids[i], text: digits.join(','), said: digits.join(' comma ') });
  }
}

/**
 * Makes one number of thousands behind a comma: TeX takes the comma of
 * $12,000$ for the sign of a list. In brackets and in an index it is one.
 * `hasDecimals` as in joinTyped.
 */
function joinThousands(x, hasDecimals) {
  if (!x || isLeaf(x.type)) return;
  const kids = x.kids || [];
  const isBracketed = (i) => kids[i].type === 'mrow' && kids[i - 1]?.type === 'mo' && OPEN.test(kids[i - 1].text);
  for (const y of [x.base, x.top, x.bottom, ...(x.rows || []).flat(), ...kids.filter((_, i) => !isBracketed(i))]) joinThousands(y, hasDecimals);
  const isComma = (k) => k?.type === 'mo' && k.text === ',';
  let depth = 0;
  if (kids.some((k) => k.type === 'mn')) x.kids = joined(kids, (k, i) => {
    const sign = k.type === 'mo' ? k.text : '';
    if (OPEN.test(sign)) depth++; else if (CLOSE.test(sign)) depth--;
    if (depth || k.type !== 'mn' || isComma(kids[i - 1])) return null;
    let end = i + 1;
    while (isComma(kids[end]) && kids[end + 1]?.type === 'mn') end += 2;
    const isListed = isComma(kids[end]) && end < kids.length - 1;
    const digits = kids.slice(i, end).filter((k) => k.type === 'mn').map((k) => k.text);
    return !isListed && areThousands(digits) && !(hasDecimals && digits.length === 2) ? [end - i, { ...k, text: digits.join(',') }] : null;
  });
}

/** A light nucleus whose number stands before it, and what a power stands on in words. */
const NUCLEUS = /^(?:H|He|Li|Be|B|C|N|O|F|Ne)(?!\p{L})/u;
const ENDS_AS_UNIT = /(?:\d|(?:^|[^\p{L}])(?:[kcm]?m|[kMG]?pc|s|K|g|kg))$/u;
/** A row of signs of elements. */
const ELEMENTS = /^(?:A[cglmrstu]|B[aeir]?|C[adelmorsu]?|D[y]|E[ru]|F[er]?|G[ade]|H[efgo]?|I[nr]?|Kr?|L[airu]|M[gno]|N[abdeip]?|Os?|P[abdmortu]?|R[abehnu]|S[bcegimnr]?|T[abcehilm]|U|V|W|Xe|Yb?|Z[nr]){2,}$/;
/** GHz and its like, which MathCAT knows. */
const UNIT = /^[a-zA-Z](Hz|Pa|eV|Bq|Sv|Gy|Da)$/;
/** What MathCAT takes for ronna-amps or mega-coulombs behind a number, 0.4 RA and 2 MC; MW, GV and TJ are units. */
const RARE_UNIT = /^(?:[RQYZ][A-Z]|[EPTGM][ACFHKST])$/;
/**
 * Keeps names with several capitals whole, KPI, CNN and InPP: MathCAT reads
 * those that can be spelled with the signs of elements as such, one by one.
 * `hasChemistry`: those that can be spelled so may be formulas in this paper;
 * `hasUnits`: it loads a package for units, which may write any.
 */
/** The marks over a letter that make another letter of it. A hat and a tilde may be those of a variable. */
const ON_LETTERS = { '´': '\u0301', '\u0301': '\u0301', '`': '\u0300', '\u0300': '\u0300', '¨': '\u0308', '\u0308': '\u0308' };
const HATS = { '^': '\u0302', ˆ: '\u0302', '\u0302': '\u0302', '~': '\u0303', '˜': '\u0303', '\u0303': '\u0303' };
/** The letter á of \acute{a}, or of a box in a formula: { text, upright } or null. */
function accentedLetter(x, hasHats) {
  if (x?.type === 'mi') { const letter = x.upright && x.face === 'rm' && !x.said ? x.text.normalize('NFC') : ''; return /^\p{L}$/u.test(letter) && /\p{M}/u.test(letter.normalize('NFD')) ? letter : null; }
  if (x?.type === 'mtext') return /^\p{L}$/u.test(x.text) && /\p{M}/u.test(x.text.normalize('NFD')) ? x.text : null;
  const mark = x?.type === 'mover' && x.accent && x.base?.type === 'mi' && x.base.upright && x.base.face === 'rm' && /^[a-zıȷ]$/i.test(x.base.text) && (ON_LETTERS[x.script?.text] || (hasHats && HATS[x.script?.text]));
  const letter = mark && (x.base.text.replace('ı', 'i').replace('ȷ', 'j') + mark).normalize('NFC');
  return letter?.length === 1 ? letter : null;
}
/**
 * Makes one word of the upright letters around one with an accent, "gr á fica":
 * TeX has \acute{a} for a sign of its own. `hasHats`: the paper's language
 * writes words with a hat or a tilde.
 */
function joinAccentedWords(x, hasHats) {
  if (!x || typeof x !== 'object' || isLeaf(x.type)) return;
  for (const y of [...BASES.map((key) => x[key]), ...(x.rows || []).flat(), ...(x.kids || [])]) joinAccentedWords(y, hasHats);
  const kids = x.kids || [];
  if (!kids.some((k) => accentedLetter(k, hasHats))) return;
  const partOf = (k) => (k?.type === 'mi' && k.upright && k.face === 'rm' && !k.said && /^\p{L}+$/u.test(k.text.normalize('NFC')) ? k.text.normalize('NFC') : accentedLetter(k, hasHats));
  for (let i = 0; i < kids.length; i++) {
    if (!partOf(kids[i])) continue;
    let end = i + 1;
    while (partOf(kids[end]) && !kids[end - 1].blankBehind && !kids[end].parted) end++;
    const word = kids.slice(i, end).map(partOf).join('');
    const [first, last] = [kids[i], kids[end - 1]];
    if (end - i > 1 && word.length > 2 && /^\p{L}\p{Ll}+$/u.test(word) && kids.slice(i, end).some((k) => accentedLetter(k, hasHats))) {
      const whole = { type: 'mi', text: word, upright: true, face: 'rm', ...(first.parted && { parted: true }), ...(last.blankBehind && { blankBehind: true }) };
      kids.splice(i, end - i, whole);
      if (kids.length === 1 && x.type === 'mrow' && !x.fenced) { delete x.kids; Object.assign(x, whole); return; }
    } else i = end - 1;
  }
}

/** i.i.d. typed as letters: no product. */
function joinIid(x) {
  const kids = x.kids || [];
  const text = (k) => (k?.type === 'mi' || k?.type === 'mo' ? k.text.normalize('NFKC') : '');
  for (let i = 0; i + 4 < kids.length; i++) {
    const n = kids[i + 5] && text(kids[i + 5]) === '.' ? 6 : 5;
    if (kids.slice(i, i + 5).map(text).join('') === 'i.i.d' && kids.slice(i, i + 5).length === 5 && !/^m(i|n)$/.test(kids[i - 1]?.type || '')) kids.splice(i, n, { type: 'mtext', text: 'i.i.d.' });
  }
  if (!isLeaf(x.type)) for (const y of [...BASES.map((key) => x[key]), ...(x.rows || []).flat(), ...kids]) if (y) joinIid(y);
}

/** Joins the letters and digits of `names`, F1 and P@5, which TeX sets one by one; an index or exponent of the last digit is that of the name. */
function joinNumbered(x, names) {
  if (!x || !names.size) return;
  const kids = x.kids || [];
  const isPart = (k) => (k?.type === 'mi' && k.upright && !k.said) || (k?.type === 'mn' && !k.said) || (k?.type === 'mo' && k.text === '@');
  for (let i = 0; i < kids.length; i++) {
    if (kids[i].type !== 'mi' || !isPart(kids[i])) continue;
    let text = '';
    for (let k = i; k < kids.length && k < i + 12; k++) {
      const last = /^m(sub|sup|subsup)$/.test(kids[k].type) && !kids[k].said ? kids[k].base : kids[k];
      if (!isPart(last)) break;
      text += last.text;
      if (k > i && names.has(text) && !(last === kids[k] && isPart(kids[k + 1]) && [...names].some((name) => name.startsWith(text + kids[k + 1].text)))) {
        const name = { type: 'mi', text, upright: true, whole: true, isNumbered: true };
        kids.splice(i, k - i + 1, last === kids[k] ? name : { ...kids[k], base: name });
        break;
      }
      if (last !== kids[k]) break;
    }
  }
  for (const y of [...BASES.map((key) => x[key]), ...(x.rows || []).flat(), ...kids]) joinNumbered(y, names);
  // the group it was typed in holds nothing else
  const only = (y) => (y?.type === 'mrow' && !y.fenced && !y.said && y.kids.length === 1 && y.kids[0].isNumbered ? y.kids[0] : y);
  for (const key of BASES) if (x[key]) x[key] = only(x[key]);
  if (x.kids) x.kids.forEach((y, i) => { kids[i] = only(y); });
}
function keepNamesWhole(x, hasChemistry, hasUnits) {
  if (!x) return;
  if ((x.type === 'mtext' || (x.type === 'mi' && x.upright)) && /^(?=.*[A-Z].*[A-Z])[A-Za-z]{3,}$/.test(x.text) && !UNIT.test(x.text) && !(hasChemistry && ELEMENTS.test(x.text))) x.whole = true;
  if (!hasUnits) x.kids?.forEach((k, i) => { if (x.kids[i - 1]?.type === 'mn' && (k.type === 'mtext' || (k.type === 'mi' && k.upright)) && RARE_UNIT.test(k.text)) k.whole = true; });
  if (!isLeaf(x.type)) for (const y of [...BASES.map((key) => x[key]), ...(x.rows || []).flat(), ...(x.kids || [])]) keepNamesWhole(y, hasChemistry, hasUnits);
}

/** What stands before the T of an inverse, a primed or a conjugate transpose, with its word. */
const BEFORE_T = { '−': 'inverse', '-': 'inverse', '′': 'prime', '∗': 'star', '*': 'star' };
const isT = (x) => x?.type === 'mi' && x.text.normalize('NFKC') === 'T' && !/[𝒯𝓣𝔗𝕋𝕿]/u.test(x.text);
/** A bold letter, or square brackets with more than one entry: a vector or a matrix. */
const isVector = (x) => (x?.type === 'mi' ? /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d5d4}-\u{1d607}\u{1d63c}-\u{1d66f}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d7c9}]$/u.test(x.text) : x?.type === 'mrow' && /^[[(]$/.test(x.kids[0]?.text || '') && x.kids.some((k) => k.type === 'mtable' || (x.kids[0].text === '[' && k.text === ',')));
const counts = (x) => x?.type === 'mrow' && x.kids.some((k) => k.type === 'mo' && RELATION.test(k.text));

/** Functors and groups that come in families, counted above. */
const FAMILIES = /^(Ext|Tor|Hom|Sq|Symm|gr|Fil|THH|TC|Der|Obs|T?Sym|Alt|Aut|End|Pic|CH|HH|HC|Map|Gal|Div|Conf)$/;
/**
 * Tells what a letter or sign above something means where the paper leaves no doubt
 * (`letters`, see lettersIn() in mathlist.js): a T is a transpose when the paper
 * has no other T of that type, or above a vector, and when no small t stands above the
 * same letter. Where it may be the power T as well, it is told as what stands
 * above, which is true of both. ∧ is a wedge, and ∨ in a paper with a wedge the
 * vee of a Lie algebra, by itself the dual. S² beside S¹ is no square.
 */
function readScripts(x, letters, inTensor = isTensor(x)) {
  if (!x) return;
  const high = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
  const base = stem(x.base);
  // B_in reads "sub in", not "sub i n", where the paper shows it is the word: a base that carries a word below it (B_out, B_eff) and none that is a pair of indices (A_ij).
  const low = x.type === 'msub' ? x.script : x.type === 'msubsup' ? x.low : null;
  if (low?.type === 'mrow' && !low.said && low.kids.length >= 2 && low.kids.every((k) => k.type === 'mi' && /^\p{L}$/u.test(k.text || ''))) {
    const w = low.kids.map((k) => k.text).join('').normalize('NFKC');
    const name = (base?.text || '').normalize('NFKC');
    // a word by itself, B_in, or below a letter that has two others and no index: S_BH beside S_tot and S_eff
    const labels = (letters.worded.get(name)?.size || 0) >= 2 && !letters.loneIndex.has(name);
    const isLabelRun = /^[A-Za-z]{2,}$/.test(w) && (/^\p{Lu}{2,}$/u.test(w) || SUB_SHORT_WORD.test(w) || letters.wordsBelow.has(w));
    // q_{id} of the unit i and the day d
    const areBoth = w === 'id' && [...w].every((c) => letters.counting?.has(c));
    if (/^\p{L}$/u.test(name) && !areBoth && !letters.indexed.has(name) && !isSubIndexPair(w)
      && ((letters.labelled.has(name) && letters.wordsBelow.has(w)) || (labels && isLabelRun))) low.said = w;
  }
  const isMatrix = base && !base.large && !base.operator && (base.type === 'mi' ? !/[\u{1d538}-\u{1d56b}ℂℍℕℙℚℝℤ]/u.test(base.text) : (base.type === 'mtext' && /^\s*\p{L}\s*$/u.test(base.text)) || (base.type === 'mn' && (/^[01]$/.test(base.text.normalize('NFKC')) || base.text === '𝟏𝟏')) || base.type === 'mrow' || base.type === 'mover' || CLOSE.test(base.text || ''));
  const before = high?.type === 'mrow' && high.kids.length === 2 && isT(high.kids[1]) ? BEFORE_T[high.kids[0].text] : '';
  const raised = before ? high.kids[1] : high;
  if (isT(raised) && isMatrix && !counts(x.low)) {
    const type = raised.face === 'ti' ? 'it' : raised.face;
    const isStep = type === 'it' && letters.steps.has(base.text?.normalize('NFKC'));
    if (!isStep && (!letters.own.has(type) || (isVector(base) && !/^[01]$/.test(x.low?.text || '')))) high.mark = before ? `${before} transpose` : 'transpose';
    else if (!before && !(x.low && /^[)\]}⟩|∣]$/.test((base.kids?.at(-1) || base).text || ''))) high.upper = !x.low && /^[|∣]$/.test((base.kids?.at(-1) || base).text || '') ? 'unproven' : true; // |X|^T is a number, and T may count
  } else if (isT(high) && isMatrix) high.upper = true; // P_{e=(u,v)}^T: a capital or bold letter raised to T is read "superscript capital T", right whether it is a transpose or a power, never "to the capital T"
  // x^\mu beside g_{\mu\nu}
  if (high?.type === 'mi' && (letters.tensor.has(high.text.normalize('NFKC')) || (inTensor && /^[α-ω]$/u.test(high.text.normalize('NFKC')))) && !takesPowers(x.base)) high.upper = true;
  if (high?.type === 'mo' && high.text === '∧') high.mark = 'superscript wedge';
  // Ext^i, Sym^d: the i-th of its kind, as a 2 is there; and the sphere S^7
  if (high && (FAMILIES.test(base?.type === 'mi' ? base.text.normalize('NFKC') : '') || (letters.hasSpheres && high.type !== 'mo' && base?.text?.normalize('NFKC') === 'S' && !/^\d{2,}$/.test(textOf(x.low).normalize('NFKC')))) && (!['mo', 'mrow'].includes(high.type) || (letters.hasSpheres && base?.text?.normalize('NFKC') === 'S' && high.type === 'mrow' && high.kids.every((k) => isLetter(k) || k.type === 'mn' || /^[+−-]$/.test(k.text)) && !/^[+−-]/.test(textOf(high))))) high.upper = true;
  // Eis^2_{mot,4,8}: one of a kind too, where a name has several things below it; a bias, a distance and an error are squared
  if (high?.type === 'mn' && /^\d$/.test(high.text) && base?.type === 'mi' && base.upright && /^[A-Z]?[a-z]{2,}$/.test(base.text) && !/^(?:bias|var|cov|std|err(?:or)?|dist|diam|rad|loss|cost|risk|log|ln|exp|sin|cos|tan|sinh|cosh|tanh|cot|sec|csc|max|min|sup|inf|det|tr|vol|sgn|sign|diag|norm|deg|dim)$/i.test(base.text) && x.low?.kids?.some((k) => k.text === ',')) high.upper = true;
  if (high?.type === 'mo' && high.text === '∨' && letters.wedge) high.mark = 'superscript vee';
  if (isLeaf(x.type)) return;
  readScripts(x.base, letters, inTensor || isTensor(x.base));
  for (const y of [...BASES.slice(1).map((key) => x[key]), ...(x.rows || []).flat(), ...(x.kids || [])]) readScripts(y, letters);
}

/** √Hz with H and z left in italics is the unit hertz, not the root of H times z, where a number or a unit stands over the root: V/√Hz, 10^{-23}/√Hz. */
const isItalicHz = (b) => b?.type === 'mrow' && b.kids?.length === 2 && b.kids.every((k) => k.type === 'mi' && !k.upright) && b.kids[0].text === 'H' && b.kids[1].text === 'z';
const isUnitOrNumber = (x) => isNumber(x) || (['mi', 'mtext'].includes(stem(x)?.type) && (stem(x).upright || stem(x).type === 'mtext') && /^\p{L}{1,3}$/u.test(stem(x).text || ''));
function readRootUnits(x) {
  if (!x || typeof x !== 'object') return;
  if (x.type === 'mfrac' && x.bottom?.type === 'msqrt' && isItalicHz(x.bottom.base) && isUnitOrNumber(x.top)) x.bottom.base.said = 'Hz';
  for (let i = 2; i < (x.kids || []).length; i++) {
    const root = x.kids[i];
    if (root.type === 'msqrt' && isItalicHz(root.base) && /^[/∕⁄]$/.test(x.kids[i - 1]?.text || '') && isUnitOrNumber(x.kids[i - 2])) root.base.said = 'Hz';
  }
  for (const y of partsOf(x)) readRootUnits(y);
}

/** Whether two or more Greek letters stand below something, or below what it stands on: the four places of R^\rho{}_{\sigma\mu\nu} are scripts of scripts. */
const isTensor = (x) => /^m(sub|sup|subsup)$/.test(x?.type) && (isPair(x.type === 'msub' ? x.script : x.low) || isTensor(x.base));

/** The value of a number, 10^{-1} among them. */
const valueOf = (x) => {
  if (x?.type === 'mn') return Number(x.text.replace(/(?<=\d),(?=\d{3})/g, ''));
  const power = x?.type === 'msup' && x.base?.text === '10' ? x.script : null;
  if (power?.type === 'mrow' && power.kids.length === 2 && /^[−-]$/.test(power.kids[0].text)) return 10 ** -valueOf(power.kids[1]);
  return power ? 10 ** valueOf(power) : NaN;
};
/** 18° – 25° and 10% – 20%, a smaller amount and a larger one with the same unit. */
function isSpanOfUnit(kids, i) {
  const ofDegrees = (x) => (x?.type === 'msup' && /^[∘°◦]$/.test(x.script?.text || '') ? valueOf(x.base) : NaN);
  return ofDegrees(kids[i - 1]) < ofDegrees(kids[i + 1]) || (kids[i - 1]?.text === '%' && kids[i + 2]?.text === '%' && valueOf(kids[i - 2]) < valueOf(kids[i + 1]));
}

const isEmptyNode = (x) => !x || (x.type === 'mrow' && !x.kids.length);
/** What the prefixes of units stand for, and what a unit is so many of. */
const PREFIXES = { f: 1e-15, p: 1e-12, n: 1e-9, μ: 1e-6, m: 1e-3, c: 1e-2, d: 1e-1, '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15 };
const [MINUTE, HOUR, DAY, YEAR] = [60, 3600, 86400, 31557600];
const SIZES = {
  min: [MINUTE, 's'], minute: [MINUTE, 's'], h: [HOUR, 's'], hr: [HOUR, 's'], hour: [HOUR, 's'], d: [DAY, 's'], day: [DAY, 's'], week: [7 * DAY, 's'], month: [YEAR / 12, 's'], year: [YEAR, 's'], sec: [1, 's'], second: [1, 's'],
  Å: [1e-10, 'm'], fm: [1e-15, 'm'],
};
/** The size of a unit and what it is one of: km is 1000 of m. Null where that is not known. */
function unitOf(words) {
  const text = words.normalize('NFKC').replace(/\s|\.$/g, '').replace(/µ/g, 'μ');
  const known = SIZES[text] || SIZES[text.replace(/s$/, '')];
  if (known) return known;
  const [, prefix, of] = /^([fpnμmcdkMGTP]?)(m|g|s|yr|pc|eV|Hz|Pa|W|J|K|V|A|T|N|L|l|B|mol|M|F|C|lm|lx|Gy|Sv|Bq)$/.exec(text) || [];
  if (!of) return null;
  return of === 'yr' ? [PREFIXES[prefix] * YEAR, 's'] : [PREFIXES[prefix], of];
}
/** Whether what two amounts say may be a span from the first to the second, 10 kpc - 10 Mpc: neither 50 mm - 3 μm nor 2 kg - 5 s is one. */
function maySpan([low, ...unit], [high, ...other]) {
  const [one, two] = [unit, other].map((x) => x.map(wordsIn).join(''));
  if (one === two) return valueOf(low) < valueOf(high);
  const [from, to] = [unitOf(one), unitOf(two)];
  return !from || !to || (from[1] === to[1] && valueOf(low) * from[0] < valueOf(high) * to[0]);
}

/** Couplings of 𝒪(0.01-1), values of 𝒪(10^{-1}-1), r ∼ 𝒪(60-70): from one order to the other. */
function readOrders(tree) {
  const kids = tree?.kids || [];
  kids.forEach((k, i) => {
    if (!/^[O𝒪𝓞]$/u.test(k.text || '')) return;
    const inside = kids[i + 1]?.fenced ? kids[i + 1].kids.slice(1, -1) : kids[i + 1]?.text === '(' ? kids.slice(i + 2, kids.findIndex((y, at) => at > i && y.text === ')')) : [];
    const held = (inside.length === 1 && inside[0].type === 'mrow' ? inside[0].kids : inside).filter((y) => y.type !== 'mspace');
    if (held.length === 3 && /^[−-]$/.test(held[1].text || '') && valueOf(held[0]) < valueOf(held[2])) held[1].said = 'to';
  });
}

/** Whether a quantity is measured by one of the same letter with a label in words, r and R_{eff}. */
function isOwnScale(x, scale) {
  const letter = (y) => ((y?.type === 'msub' ? y.base : y)?.type === 'mi' ? (y.base || y).text.normalize('NFKC') : '');
  const label = scale?.type === 'msub' ? scale.script : null;
  const isWord = !!label && (label.type === 'mrow' ? label.kids : [label]).every((y) => /^m(i|text)$/.test(y.type) && (y.upright || y.type === 'mtext')) && /^\p{L}{2,}$/u.test(wordsIn(label).replace(/\s/g, ''));
  return isWord && letter(x) !== '' && letter(x).toLowerCase() === letter(scale).toLowerCase();
}

/**
 * The ranges of numbers that stand beside something else: ≥ 3-4, > (20-35),
 * 5-7 × 10³, 2-20 μs with a gap before its unit, 35-40 %, [2-9; 0-15], 10^{3.5-7},
 * 10^{-6} - 10^{-8} alone, 10³ ∼ 10⁴ and T_1 = 5 ∼ T_2 = 40. Of 3 - 4 with its
 * result, 1 - 2 × 10^{-5} and x = 3 - 4 none is told.
 */
function readSpansBeside(tree) {
  const all = tree?.type === 'mrow' ? tree.kids.flatMap((k) => (k.fenced && k.type === 'mrow' ? k.kids.flatMap((y, n) => (n && n < k.kids.length - 1 && y.type === 'mrow' && !y.fenced ? y.kids : [y])) : [k])) : [];
  const kids = all.filter((k) => k.type !== 'mspace' && k.text?.trim() !== '');
  const hasGap = (k) => { const last = all[all.indexOf(k) - 1]; return last?.type === 'mspace' || !!last?.blankBehind; };
  const isSign = (k, signs) => k?.type === 'mo' && signs.test(k.text);
  const BOUND = /^[<>≤≥⩽⩾≲≳⪅⪆]$/;
  const isEnd = (k) => !k || isSign(k, /^[,;)\]]$/);
  const isTen = (k) => k?.type === 'msup' && k.base?.text === '10' && !Number.isNaN(valueOf(k));
  // 2^7 - 2^9
  const powerOf = (k) => (k?.type === 'msup' && k.base?.type === 'mn' && k.base.text !== '10' && k.script.type === 'mn' ? Number(k.base.text) ** Number(k.script.text) : NaN);
  /** The amount that begins or ends at `i`, 7 or 7 × 10³ or 10³: { value, from, to, isMany }. */
  const amountAt = (i, step) => {
    const [a, b, c] = [kids[i], kids[i + step], kids[i + 2 * step]];
    const [count, sign, ten] = step > 0 ? [a, b, c] : [c, b, a];
    if (count?.type === 'mn' && isSign(sign, /^[×·⋅]$/) && isTen(ten)) return { value: valueOf(count) * valueOf(ten), count: valueOf(count), ten: valueOf(ten), end: i + 2 * step };
    if (isTen(a)) return { value: valueOf(a), count: 1, ten: valueOf(a), end: i, isPower: true };
    if (powerOf(a) > 0) return { value: powerOf(a), end: i };
    return a?.type === 'mn' ? { value: valueOf(a), end: i } : null;
  };
  const isUnitAt = (from, isFirst) => {
    const end = kids.findIndex((k, n) => n >= from && isEnd(k));
    const unit = kids.slice(from, end < 0 ? undefined : end);
    return unit.length > 0 && unit.length < 4 && (unit[0].text === '%' ? unit.length === 1 : hasGap(unit[0]) && unit.every((k) => k.type === 'mi') && (isFirst || !!unitOf(unit.map(wordsIn).join(''))));
  };
  const spans = kids.flatMap((k, i) => {
    if (!isSign(k, /^[−-]$/) || k.said) return [];
    const [low, high] = [amountAt(i - 1, -1), amountAt(i + 1, 1)];
    return low && high ? [{ k, low, high, before: kids[low.end - 1], from: low.end, next: high.end + 1 }] : [];
  });
  const isAlone = ({ before, next }) => isEnd(kids[next]) && (!before || isSign(before, /^[[;]$/));
  for (const span of spans) {
    const { low, high, before, from, next } = span;
    if (before && !isSign(before, /^[=<>≤≥⩽⩾∼≈≃≲≳⪅⪆,;([]$/)) continue;
    const isInBound = isSign(before, /^\($/) && isSign(kids[from - 2], BOUND) && isSign(kids[next], /^\)$/);
    // 0.98 - 10^{-9} is a little less than 0.98
    if (!high.ten ? !(low.value < high.value) : !(low.ten || high.isPower ? low.value < high.value : low.value < high.count)) {
      // 10^{-6} - 10^{-8} m, from the larger to the smaller
      if (low.isPower && high.isPower && high.ten < low.ten && low.ten < 1 && !from && (next === kids.length || isUnitAt(next, true))) span.k.said = 'to';
      continue;
    }
    const isBehind = isEnd(kids[next]) || hasGap(kids[next]);
    const isMany = !!high.ten && isBehind && (!!low.ten || low.value > 1 || high.ten > 1);
    const isBound = isEnd(kids[next]) && isSign(before, BOUND);
    // ∼ 200 - 400 K, and 5 × (1.2 - 38)
    const isNear = isSign(before, /^[∼<>≤≥⩽⩾≲≳]$/) && kids[next]?.type === 'mi' && isEnd(kids[next + 1]) && !!unitOf(wordsIn(kids[next]));
    const isFactor = isSign(before, /^\($/) && isSign(kids[from - 2], /^[×]$/) && kids[from - 3]?.type === 'mn' && isSign(kids[next], /^\)$/);
    const isListed = isAlone(span) && spans.some((other) => other !== span && isAlone(other)) && kids.some((y) => isSign(y, /^;$/));
    if ((isMany && (!!low.ten || high.ten > 1 || low.value > 1)) || (isBound && (!high.ten || !!low.ten || high.ten > 1)) || isInBound || isNear || isFactor || isListed || isUnitAt(next, !from)) span.k.said = 'to';
  }
  // the pictures e)-g)
  if (kids.length === 5 && isSign(kids[1], /^\)$/) && isSign(kids[4], /^\)$/) && isSign(kids[2], /^[−-]$/) && [kids[0], kids[3]].every((k) => /^[a-z]$/.test((k.text || '').normalize('NFKC'))) && kids[0].text.normalize('NFKC') < kids[3].text.normalize('NFKC')) kids[2].said = 'to';
  // 10^{3.5-7}: the number itself would have been typed for the difference
  for (const k of kids) {
    const inner = k.type === 'msup' && k.base?.text === '10' && k.script?.type === 'mrow' ? k.script.kids.filter((y) => y.type !== 'mspace') : [];
    if (inner.length === 3 && inner[0].type === 'mn' && isSign(inner[1], /^[−-]$/) && inner[2].type === 'mn' && valueOf(inner[0]) < valueOf(inner[2])) inner[1].said = 'to';
  }
  // L = 10³ ∼ 10⁴, T_1 = 5 ∼ T_2 = 40, 0 ∼ τ = 3, 4 ∼ 6 and (1 ∼ M): what is equal to one of them is not about the other
  kids.forEach((k, i) => {
    if (k.text !== '∼' || (k.said && !/^(?:is (?:about|similar to|distributed as(?:, or similar to,)?)|tilde sign)$/.test(k.said))) return;
    const [low, high] = [kids[i - 1], kids[i + 1]].map((y) => (y ? valueOf(y) : NaN));
    const isName = (y) => (y?.type === 'msub' ? y.base : y)?.type === 'mi';
    const isNamedEnd = isName(kids[i + 1]) && isSign(kids[i + 2], /^=$/) && kids[i + 3]?.type === 'mn' && isEnd(kids[i + 4]);
    const isFar = low >= 0 && high >= 0 && (Math.max(low, high) >= 2 * Math.min(low, high) || (Number.isInteger(low) && Number.isInteger(high) && low < high));
    const isWhole = (i === 1 || isSign(kids[i - 2], /^[([]$/)) && isEnd(kids[i + 2]);
    if ((isSign(kids[i - 2], /^=$/) && isFar && Math.max(low, high) >= 2 * Math.min(low, high)) || (isWhole && isFar && kids.length > 2) || (low >= 0 && isNamedEnd && (i === 1 || (isSign(kids[i - 2], /^=$/) && isName(kids[i - 3])))) || (isWhole && /^[01]$/.test(kids[i - 1]?.text || '') && kids[i + 1]?.type === 'mi' && isSign(kids[i - 2], /^\($/))) k.said = 'to';
  });
}

/**
 * Says "to" in a formula that is only a range of numbers, 300-306, ∼10^2-10^4
 * or 10-100 Mpc: a difference of a smaller number and a larger one stands with
 * its result, and nobody says of one that it is about so much. 0.02 ∼ 1 is a
 * range too.
 */
function readRange(tree) {
  readOrders(tree);
  readSpansBeside(tree);
  let kids = tree?.type === 'mrow' ? tree.kids.filter((x) => x.type !== 'mspace' && x.text?.trim() !== '') : [];
  // [0.1 - 1000] GeV; (1 - 2) of whole numbers may be reckoned
  if (kids.length === 1 && kids[0].fenced) kids = kids[0].kids;
  if (kids.length === 5 && /^(\(.*\)|\[.*\])$/.test(kids.map((k) => k.text).join('')) && kids.some((k) => k.type === 'mn' && /\./.test(k.text))) kids = kids.slice(1, -1);
  // \mathrm{km~s^{-1}}
  const isLine = (x) => x?.type === 'mrow' && x.kids.length > 0 && x.kids.every((k) => k.type === 'mspace' || isUnit(k) || /^[/·⋅]$/.test(k.text || ''));
  const isUnit = (x) => isLine(x) || x?.type === 'mtext' || x?.text === '%' || (x?.type === 'mi' && (x.upright || /^[μµ]$/.test(x.text))) || (/^m(sup|sub)$/.test(x?.type) && (isUnit(x.base) || /[⊙⊕☉]/.test(x.script?.text || '')));
  const isLess = ([low, sign, high]) => /^[−-]$/.test(sign?.text || '') && valueOf(low) < valueOf(high);
  // 3-630×, ×3-630
  const cross = [kids[3], kids[0]].find((x) => x?.text === '×');
  if (cross && kids.length === 4 && isLess(kids.filter((x) => x !== cross))) { kids[cross === kids[0] ? 2 : 1].said = 'to'; return; }
  // (0-250) μs
  if (kids.length > 5 && /^[([]$/.test(kids[0].text) && /^[)\]]$/.test(kids[4].text) && isLess(kids.slice(1, 4)) && kids.slice(5).every((x) => isUnit(x) && x.text !== '%')) { kids[2].said = 'to'; return; }
  // 10 kpc - 10 Mpc
  const sign = kids.findIndex((x) => x.type === 'mo');
  if (sign > 1 && /^[−-]$/.test(kids[sign].text) && [kids.slice(0, sign), kids.slice(sign + 1)].every(([n, ...unit]) => valueOf(n) >= 0 && unit.length && unit.every(isUnit))) { if (maySpan(kids.slice(0, sign), kids.slice(sign + 1))) kids[sign].said = 'to'; return; }
  const near = kids.findLastIndex((x) => x.type === 'mo' && /^[=<>≤≥∼≈≃≲≳⪅⪆]$/.test(x.text));
  // r ≈ 1-3 R_{eff}: so much of a length of its own kind, where x ≈ 1 - 3ε is a sum
  if (near === 1 && kids.length === 6 && /^[∼≈≃]$/.test(kids[1].text) && isLess(kids.slice(2, 5)) && kids[2].type === 'mn' && kids[4].type === 'mn' && isOwnScale(kids[0], kids[5])) { kids[3].said = 'to'; return; }
  // ∼×0.5-0.7
  if (near >= 0 && kids[near + 1]?.text === '×' && kids.length === near + 5) kids = kids.filter((x, i) => i !== near + 1);
  // 35° − 50°, 1 − 2°: nobody reckons so with angles
  const degrees = (x) => (x?.type === 'msup' && /^[∘°◦]$/.test(x.script?.text || '') ? x.base : null);
  const isScale = (x) => /^[CF]$/.test(x.text || '');
  // 20 °C − 25 °C
  const [low, dash, high, ...more] = kids.slice(near + 1).flatMap((x, i, all) => (degrees(x) && isEmptyNode(x.base) ? [] : isScale(x) && degrees(all[i - 1]) ? [] : [degrees(all[i + 1]) && isEmptyNode(all[i + 1].base) ? { ...all[i + 1], base: x } : x]));
  if (!more.length && degrees(high) && isLess([degrees(low) || low, dash, degrees(high)])) { dash.said = 'to'; return; }
  const isSpan = (some) => some[1]?.type === 'mo' && valueOf(some[0]) < valueOf(some[2]);
  if (near === 1 && kids.length === 3 && kids[1].text === '∼' && isSpan(kids) && valueOf(kids[2]) >= 2 * valueOf(kids[0])) { kids[1].said = 'to'; return; }
  // α = 1.60 - 3.00 has its two numbers written alike; 1 - 3 may be a result
  // T = 5-10 steps: a difference would have its result
  const isOfUnits = near >= 0 && kids[near].text === '=' && kids.length > near + 4 && kids.slice(near + 4).every(isUnit) && kids.slice(near + 4).some((x) => /\p{L}/u.test(wordsIn(x)));
  if (near >= 0 && !isOfUnits && !/^[∼≈≃≲≳⪅⪆]$/.test(kids[near].text) && !(kids[near].text === '=' && [1, 3].every((i) => /\.\d/.test(kids[near + i]?.text || '')) && /\.\d+/.exec(kids[near + 1].text)[0].length === /\.\d+/.exec(kids[near + 3].text)[0].length)) return;
  if (near >= 0) kids = kids.slice(near + 1);
  if (near >= 0 && kids.length === 1 && kids[0].fenced) kids = (kids[0].kids[1]?.type === 'mrow' ? kids[0].kids[1].kids : kids[0].kids.slice(1, -1)).filter((x) => x.type !== 'mspace');
  if (!isSpan(kids) || !/^[−-]$/.test(kids[1].text)) return;
  if (kids.slice(3).every(isUnit)) kids[1].said = 'to';
}

/** Whether a second colon closes what the one before opened: V = :e^φ:(z) is in normal order, a =: b names b. */
function isOrdered(rest) {
  const isColon = (x) => x?.type === 'mo' && x.text === ':';
  let depth = 0;
  return rest.some((x, k) => {
    if (OPEN.test(signOf(x)?.text)) depth++; else if (CLOSE.test(signOf(x)?.text)) depth--;
    return k > 0 && !depth && isColon(x) && !(rest[k + 1]?.type === 'mo' && rest[k + 1].text === '=') && !(rest[k - 1]?.type === 'mo' && rest[k - 1].text === '=');
  });
}

/** H(ρ | ρ̄) of two densities and H(Q | ℙ) of two laws compare them, and H(X | Y) is what is left of X when Y is known. */
const isEntropyOf = (name, one, other) => /^(H|Ent)$/.test((name.text || '').normalize('NFKC')) && [one, other].every((x) => isLetter(stem(x)) && /^[\p{Ll}PQ]$/u.test(stem(x).text.normalize('NFKC')));
/** A distance D(p | q) or ℬ(u | v), the maps Aut(M | K) that leave K alone, a degree tr.deg(M | K): nothing is known there. Beta(x | a, b) is a law. */
const takesNothingAsGiven = (name) => /^[BD]$/.test((name.text || '').normalize('NFKC')) || ((name.upright || [...name.text].length > 1) && /^\p{L}{2,}$/u.test(name.text) && !TAKES_CONDITIONS.test(name.text) && !LAWS.test(name.text) && !/^(law|corr|exp|halfcauchy|prob|(log)?lik(elihood)?|post(erior)?|prior)$/i.test(name.text));

/**
 * Whether the colon at `i` in a set is that of a map, {f : X → Y : f(0) = 0} and
 * {ℒ, σ : A ≅ B}, and not the one of {n : a_n → 0} or {G : G ≅ H}: what comes
 * before the arrow knows nothing of the letter.
 */
function isOfMap(list, i, from, to) {
  const isSign = (x, signs) => x?.type === 'mo' && signs.test(x.text);
  const all = list.slice(from, i).filter((x) => x.type !== 'mspace');
  // of "isomorphisms σ" and of the pair ℒ, σ the last one is the map
  const before = all.slice(all.findLastIndex((x, k) => k < all.length - 1 && (x.type === 'mtext' || isSign(x, /^,$/)) && isBalanced(all.slice(k + 1))) + 1);
  // φ_n(t) : 𝒪 → F
  const isApplied = before.length > 3 && before[1].text === '(' && before.at(-1).text === ')' && !before.slice(2, -1).some((x) => isSign(x, /^[()=<>≤≥]$/));
  const letter = before.length === 1 || isApplied ? stem(before[0]) : null;
  if (letter?.type !== 'mi') return false;
  let depth = 0;
  let end = -1;
  for (let k = i + 1; k < to && end < 0; k++) {
    const sign = signOf(list[k])?.text;
    if (OPEN.test(sign)) depth++; else if (CLOSE.test(sign)) depth--;
    else if (!depth && (isSign(list[k], /^[:∶|∣=<>≤≥⩽⩾∈→⟶↦⟼↠↪≅≃]$/) || (/^m(over|under|underover)$/.test(list[k].type) && isSign(list[k].base, /^[→⟶]$/)))) end = k;
  }
  const holds = (x) => x.text === letter.text || partsOf(x).some(holds);
  const isOwn = (x) => (x.type === 'mi' && before.slice(2, -1).some((y) => stem(y)?.text === x.text)) || partsOf(x).some(isOwn);
  if (end < 0 || !(isSign(list[end], /^[→⟶↦⟼↠↪≅≃]$/) || list[end].base)) return false;
  // of two sides of ≅ neither has it
  const last = isSign(list[end], /^[≅≃]$/) ? to : end;
  const bar = list.findIndex((x, k) => k > end && k < to && isSign(x, /^[:∶|∣]$/));
  return !list.slice(i + 1, last === to && bar > 0 ? bar : last).some((x) => holds(x) || (isApplied && isOwn(x)));
}

/** H¹_c(U, ℒ | U) is a cohomology of what is restricted, and no entropy. */
const isDegreeOf = (x) => /^msu(p|bsup)$/.test(x?.type) && /^H$/.test((stem(x)?.text || '').normalize('NFKC')) && /^([\p{Ll}\d∗*•]|\p{Ll}[+−]\d)$/u.test(textOf(x.high || x.script).replace(/\s/g, ''));

/** The places of \Biggl| and \Biggr|, and of \lvert and \rvert, in a part of a row: they have a side of their own, and are a pair whatever stands between them. */
function sidedBars(list, from, to) {
  const [begin, end] = [new Map(), new Set()];
  const open = [];
  for (let i = from; i < to; i++) {
    const sign = signOf(list[i]);
    if (!sign || !(isBar(sign) || isDoubleBar(sign))) continue;
    if (sign.role === 'open' && list[i] === sign) open.push(i);
    else if (sign.role === 'close' && open.length && isBar(list[open.at(-1)]) === isBar(sign)) { const at = open.pop(); if (i > at + 1) { begin.set(at, i); end.add(i); } }
  }
  return [begin, end];
}

/** Between two bars a capital alone, or a name of capitals, is taken for a matrix, and they for its determinant. */
function nameBars(list, at, end) {
  const [held] = end === at + 2 ? [list[at + 1]] : [];
  if (held?.type === 'mi' && /^\p{Lu}+$/u.test(held.text) && [list[at], list[end]].every((x) => isBar(x))) list[at].said = list[end].said = 'vertical bar';
}

const haveDivisor = (a, b) => (b ? haveDivisor(b, a % b) : a > 1);
const isBoldLetter = (x) => x?.type === 'mi' && (/^b[fi]$/.test(x.face || '') || /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d755}]$/u.test(x.text));

/** The words for the bars directly in one pair of brackets, `list[from]` to `list[to - 1]`. */
function readBars(list, from, to, { open, before }) {
  const braces = open === '{';
  const typed = stem(before);
  // \text{Pr}\{A | B\} is that of \Pr
  const name = typed?.type === 'mtext' && TAKES_CONDITIONS.test(typed.text.trim()) ? { ...typed, type: 'mi', text: typed.text.trim(), upright: true } : typed;
  // Q_α{g(x) | D} is that of g(x) given D; what tells a set of its elements has a relation or words behind the bar
  const isQuantity = braces && isLetter(name) && !list.slice(from, to).some((y) => y.type === 'mtext' || (y.type === 'mo' && RELATION.test(y.text)));
  const isCall = name?.type === 'mi' && !/^(det|per|rank|rk|span)$/.test(name.text) && (!braces || isQuantity || TAKES_CONDITIONS.test(name.text));
  // [a ∥ b] may be two vectors put together; with a comma or a relation beside it lines are parallel
  const inside = list.slice(from, to);
  const isJoined = /^[[(]$/.test(open || '') && inside.filter(isDoubleBar).length === 1 && !inside.some((x) => x.type === 'mo' && (RELATION.test(x.text) || x.text === ','));
  const [sided, sidedEnds] = sidedBars(list, from, to);
  const deeper = (i, sign) => (sided.has(i) || OPEN.test(sign?.text) ? 1 : sidedEnds.has(i) || CLOSE.test(sign?.text) ? -1 : 0);
  let within = 0;
  for (const [at, end] of [...sided].sort(([a], [b]) => a - b)) {
    list[at].pair = list[end].pair = {};
    nameBars(list, at, end);
    if (at < within) continue;
    readBars(list, at + 1, end, { open: '|' });
    within = end;
  }
  let [opened, openedAt] = [null, 0];
  let last = null;
  let parted = false;
  let depth = 0;
  // two bars and no third: an absolute value, also behind a factor, as in a|x|; more of them side by side, as in |a||b|, when the first has nothing before it. Double ones are norms.
  const [begins, ends] = [new Set(), new Set()];
  const leftOf = (at) => { const k = lastBefore(list, at, (x) => x.type !== 'mspace'); return k < from ? undefined : list[k]; };
  for (const isKind of [isBar, (x) => isDoubleBar(x) && x.role !== 'rel']) {
    const isSingle = isKind === isBar;
    const bars = [];
    depth = 0;
    for (let i = from; i < to; i++) {
      const sign = signOf(list[i]);
      if (deeper(i, sign)) depth += deeper(i, sign); else if (!depth && sign && isKind(sign)) bars.push(i);
    }
    // V | {T = t} ≤ W | {T = t}: what has a relation in it is no value
    const tellsOfTwo = (at, inside) => at > from && endsValue(leftOf(at)) && inside.some((x) => x.type === 'mo' && RELATION.test(x.text));
    const isValue = (from, k) => { const inside = list.slice(from + 1, bars[2 * k + 1]).filter((x) => x.type !== 'mspace'); return list[from].type === 'mo' && inside.some((x) => isOperand(x)) && !(isSingle && tellsOfTwo(from, inside)) && (bars.length === 2 || (startsOperand(inside[0]) && isOperand(inside.at(-1)))); };
    // m|A| × m|B|, 2|a| − |b|: behind each second one stands no value
    const closes = (i) => {
      const next = behindIn(list, i, to);
      if (!startsOperand(next) || (/^[-−]$/.test(next.text) && /^[|∣]$/.test(behindIn(list, list.indexOf(next, i), to)?.text))) return true;
      // a|b| − c|d| has a factor before each of two values
      return bars.length === 4 && i === bars[1] && /^[-−]$/.test(next.text) && bars[2] - i > 2;
    };
    if (open === '⟨' || (braces && isSingle) || !bars.length || bars.length % 2 || !bars.filter((_, k) => k % 2 === 0).every(isValue)) continue;
    if (isSingle && bars.length > 2 && endsValue(leftOf(bars[0])) && !bars.every((i, k) => k % 2 === 0 || closes(i))) continue;
    bars.forEach((i, k) => (k % 2 ? ends : begins).add(i));
  }
  depth = 0;
  const next = (i) => behindIn(list, i, to);
  const firstMember = braces ? list.findIndex((y, n) => n >= from && n < to && y.text === '∈') : -1;
  const lastTelling = braces ? list.slice(from, to).findLastIndex((y) => y.type === 'mtext' || (y.type === 'mo' && RELATION.test(y.text))) + from : -1;
  // {η|R : η ∈ S}, each on the part R, and {η|R}, where nothing is told of η: a capital alone before the next sign of a set, or behind a function alone
  const isOnPart = (i) => {
    const [held, behind] = list.slice(i + 1, to).filter((y) => y.type !== 'mspace');
    return held?.type === 'mi' && /^\p{Lu}$/u.test(held.text.normalize('NFKC')) && (behind ? /^[:∶|∣]$/.test(behind.type === 'mo' ? behind.text : '') && i === from + 1 && held.text !== list[from].text && list.slice(i + 1, to).some((y) => stem(y)?.text === stem(list[from])?.text) : i === from + 1 && /^\p{Script=Greek}$/u.test((list[from].type === 'mi' ? list[from].text : '').normalize('NFKC')));
  };
  // {R|𝐭} and {C₄|½ ½ 0} of a space group: a turn and a shift, where a condition would tell something of the R
  const isOperation = (i) => {
    const [turn, shift] = [list.slice(from, i), list.slice(i + 1, to)].map((side) => side.filter((y) => y.type !== 'mspace'));
    const isShift = (y) => y.type === 'mn' || (y.type === 'mfrac' && y.top?.type === 'mn') || (y.type === 'mo' && /^[-−,]$/.test(y.text));
    return turn.length === 1 && /^m(i|n)$/.test(stem(turn[0])?.type) && shift.length > 0 && ((shift.length === 1 && isBoldLetter(stem(shift[0]))) || shift.every(isShift));
  };
  // {ξ : B → R, ξ|S = 0}: the ξ has been named, and its colon has said what the bar would
  const isOfMember = (i) => {
    const [member, colon] = list.slice(from, to).filter((y) => y.type !== 'mspace');
    return isLetter(member) && /^[:∶]$/.test(colon?.type === 'mo' ? colon.text : '') && list.indexOf(colon) < i - 1 && lastBefore(list, i, (y) => y.type !== 'mspace') >= from && list[lastBefore(list, i, (y) => y.type !== 'mspace')].text === member.text;
  };
  // {a|b|, c}: behind a "such that" the bars come in pairs, so one with a single bar behind it opens a value
  const late = new Set();
  if (braces) {
    let isOdd = false;
    let inner = 0;
    for (let i = to - 1; i >= from; i--) {
      const sign = signOf(list[i]);
      if (deeper(i, sign)) inner -= deeper(i, sign); else if (!inner && sign && isBar(sign)) { if (isOdd && list[i].role !== 'rel') late.add(i); isOdd = !isOdd; }
    }
  }
  for (let i = from; i < to; i++) {
    const x = list[i];
    if (x.type === 'mspace') continue;
    if (sided.has(i)) { depth++; continue; }
    if (sidedEnds.has(i)) { depth--; last = 'closed'; continue; }
    if (x.type === 'mo' && OPEN.test(x.text)) depth++;
    if (signOf(x) && CLOSE.test(signOf(x).text)) depth--;
    // {n ∈ A; p | n ⟹ p ≤ y}: the semicolon has said what the bar would
    if (braces && !depth && !opened && !parted && x.type === 'mo' && x.text === ';' && firstMember >= 0 && i > firstMember && i < lastTelling) parted = true;
    const scripted = x.type !== 'mo' && signOf(x);
    if (!depth && scripted && (isBar(scripted) || isDoubleBar(scripted))) {
      // |x|² ends what the first bar began, f|₀ nothing
      if (opened && isBar(opened) === isBar(scripted)) opened.pair = x.pair = {};
      opened = null;
      last = 'closed';
      continue;
    }
    const colon = braces && x.type === 'mo' && /^[:∶]$/.test(x.text);
    if (depth || !(isBar(x) || isDoubleBar(x) || colon)) { last = x; continue; }
    const left = !begins.has(i) && (last === 'closed' || endsValue(last) || (last?.type === 'mtext' && /\p{L}\s*$/u.test(last.text)));
    const right = startsOperand(next(i)) || /^[∃∀∄]$/.test(next(i)?.text || '');
    if (colon) {
      // {∀t ∈ T : P(t)}: the event that it holds for all of them
      const isOfAll = list.slice(from, i).find((y) => y.type !== 'mspace')?.text === '∀';
      if (!isOfAll && left && (right || isBar(next(i) || {}) || isDoubleBar(next(i) || {})) && !parted && !opened && (lastTelling > i || (list.slice(from, i).some((y) => y.text === '∈') && list.slice(i + 1, to).some((y) => isBar(y) && y.role === 'rel'))) && !isOfMap(list, i, from, to) && !isTyping(list, i, from, to)) { x.said = 'such that'; parted = true; }
      // MathCAT says "such that" for every colon in braces
      else x.said = 'colon';
      last = x;
    } else if (braces && !isCall && isBar(x) && left && !parted && !opened && (isOnPart(i) || isOfMember(i) || isOperation(i))) {
      x.said = 'vertical bar';
      last = x;
    } else if (left && right && !parted && !opened && beginsRestriction(list, i, from, to, braces)) {
      x.said = 'such that';
      parted = true;
      last = x;
    } else if (open === '⟨') {
      x.said = isBar(x) ? 'vertical bar' : 'double vertical bar';
      last = x;
    } else if (ends.has(i) || (left && (opened || !(right || isBar(next(i) || {}))))) {
      if (opened && isBar(opened) === isBar(x)) { opened.pair = x.pair = {}; nameBars(list, openedAt, i); }
      opened = null;
      last = 'closed';
    } else if (!left || (late.has(i) && !opened && !parted && !isCall)) {
      opened = x;
      openedAt = i;
      last = x;
    } else {
      if (isDoubleBar(x)) x.said = isCall || x.role !== 'rel' || isJoined ? 'double vertical bar' : 'is parallel to'; else x.said = isCall && namesSet(name, list.slice(from, i).filter((y) => y.type !== 'mspace'), list.slice(i + 1, to).filter((y) => y.type !== 'mspace')) ? 'such that' : isCall && !isDegreeOf(before) && !takesNothingAsGiven(name) && !isEntropyOf(name, list.slice(from, i).find((y) => y.type !== 'mspace'), next(i)) ? 'given' : braces && !parted ? 'such that' : 'vertical bar';
      // e(P | Q) may have nothing to do with chance (paper.js), E[X | Y] and p(x | y) always have
      if (x.said === 'given' && (!TAKES_CONDITIONS.test(name.text) || /^var$/i.test(name.text)) && !/^[pq]$/.test(name.text.normalize('NFKC')) && !LAWS.test(name.text)) x.isGuess = true;
      // P(r, s | t) is a chance in all papers but those that speak of nothing like it
      else if (x.said === 'given' && /^[pqP]$/.test(name.text.normalize('NFKC'))) x.isUsual = true;
      parted = true;
      last = x;
    }
  }
  // h ≤ | |A|^c − g | + 1: two that are left, the first with nothing before it that it could end, the last with nothing behind it that it could begin
  const left = [];
  depth = 0;
  for (let i = from; i < to; i++) {
    const sign = signOf(list[i]);
    if (deeper(i, sign)) depth += deeper(i, sign); else if (!depth && sign && isBar(sign) && !list[i].pair && !sign.said && !sign.fence) left.push(i);
  }
  if (left.length === 2 && list[left[0]].type === 'mo' && left[1] > left[0] + 2) {
    const [before, behind] = [leftOf(left[0]), behindIn(list, left[1], to)];
    const isApart = (x) => !x || (x.type === 'mo' && !/^[([{⟨)\]}⟩!′]$/.test(x.text));
    if (isApart(before) && isApart(behind)) list[left[0]].pair = list[left[1]].pair = {};
  }
  // a bar that is none of a pair, [a | … | b]: MathCAT looks for its mate and says "the absolute value of", or "divides"
  depth = 0;
  for (const x of list.slice(from, to)) {
    const sign = signOf(x)?.text;
    if (OPEN.test(sign)) depth++; else if (CLOSE.test(sign)) depth--;
    else if (!depth && x.type === 'mo' && isBar(x) && !x.pair && !x.said && !x.fence) x.said = 'vertical bar';
  }
}

const isNumeral = (list) => list.length > 0 && list.at(-1).type === 'mn' && list.slice(0, -1).every((x) => x.type === 'mo' && /^[-−+]$/.test(x.text));
const NUMBERS = /^[ℕℤℚℝℂℍ𝔽]$/u;
/** Whether what stands in `list` before `end` is a pair of round brackets with a comma in them, and nothing else. */
function holdsPair(list, end) {
  if (end > WIDEST) return false;
  const kids = list.slice(0, end).filter((x) => x.type !== 'mspace');
  const to = kids.length - 1;
  let depth = 0;
  for (let i = to; i >= 0; i--) {
    const sign = signOf(kids[i])?.text;
    if (CLOSE.test(sign)) depth++; else if (OPEN.test(sign)) depth--;
    if (!depth) return kids[to].text === ')' && kids[i].text === '(' && !i && kids.some((x) => x.text === ',' || (x.type === 'mrow' && x.kids.some((y) => y.text === ',')));
  }
  return false;
}
/** Marks the comma of two things in brackets, `list[from]` to `list[to - 1]`, that are a point, a vector or what a function takes: some readers take every pair for an interval. */
function readPair(list, from, to, before) {
  // ({\bf u, v}): the comma stands in the group
  const inner = list.slice(from, to).filter((x) => x.type !== 'mspace');
  if (inner.length === 1 && inner[0].type === 'mrow' && !inner[0].fenced) {
    const { kids } = inner[0];
    const grouped = [list[from - 1], ...kids];
    readPair(grouped, 1, grouped.length, beforeIn(list, from - 1) || before);
    return;
  }
  let depth = 0;
  const commas = [];
  for (let i = from; i < to; i++) {
    const sign = signOf(list[i])?.text;
    if (OPEN.test(sign)) depth++; else if (CLOSE.test(sign)) depth--; else if (!depth && sign === ',') commas.push(i);
  }
  if (commas.length !== 1) return;
  const [first, last] = [list.slice(from, commas[0]), list.slice(commas[0] + 1, to)].map((part) => part.filter((x) => x.type !== 'mspace'));
  const behind = beforeIn(list, from - 1) || before;
  const isArgument = isOperand(behind) && behind.type !== 'mtext';
  // (Γ, ψ) ⊆ (Γ*, ψ*)
  const isBesidePair = /^[⊂⊆⊊⊃⊇]$/.test(behind?.text || '') && list[from - 1].text === '(' && list[to]?.text === ')' && holdsPair(list, list.lastIndexOf(behind, from - 1));
  const isInterval = !isArgument && !isBesidePair && (/^[∈∉⊂⊆⊊⊃⊇∪∩∖]$/.test(behind?.text || '') || [first, last].some((part) => part.at(-1)?.text === '∞' || (list[from - 1].text === '[' && isNumeral(part))));
  // no interval ends at a set, (ℝ, d), nor at what has a type, (x : A, y : B)
  const isNoEnd = (part) => (part.length === 1 && NUMBERS.test(part[0].text || '')) || part.some((x) => x.type === 'mo' && x.text === ':');
  if (!isInterval || [first, last].some(isNoEnd)) list[commas[0]].apart = true;
}

/** The formula of a substance: upright letters. */
const isSubstance = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) ? isSubstance(x.base) : (x?.type === 'mtext' || (x?.type === 'mi' && x.upright)) && /^\s*[A-Z]/.test(x.text));
/** The isotopes that are measured by how much of them there is, of elements of one letter. */
const ISOTOPES = /^(?:13C|15N|1[78]O|3[346]S|11B)$/;
/** Whether a formula is one of substances: Exact(0, d) is a function, NaCl(aq) none. */
const holdsSubstance = (list) => list.some((x, i) => isSubstance(x) && (list[i + 1]?.text !== '(' || (/^(aq|s|l|g|gas|liq|solid)$/.test(list[i + 2]?.text?.trim() || '') && list[i + 3]?.text === ')')));

const MARKS = { '∼': 'tilde', '≅': 'isomorphism sign', '≃': 'equivalence sign' };
/** A row in which one thing stands for several: `join` gives how many and that one, or null. */
function joined(kids, join) {
  const out = [];
  for (let i = 0; i < kids.length;) { const [length, one] = join(kids[i], i) || [1, kids[i]]; out.push(one); i += length; }
  return out;
}

/** Joins ∃ and ! among the parts of `x` into the one sign they are. */
function joinUnique(x) {
  const said = 'there exists a unique';
  if (x.kids?.some((k) => k.text === '∃')) x.kids = joined(x.kids, (k, i) => (k.text === '∃' && x.kids[i + 1]?.text === '!' ? [2, { ...k, text: '∃!', said, called: said }] : null));
}

/** A relation that stands alone at an arrow relates nothing: it is a mark, and called by its name. */
function asMark(x) {
  if (x) joinUnique(x);
  if (x?.type === 'mo' && MARKS[x.text]) x.said = MARKS[x.text];
  return x;
}

/** Whether letters of an index are a word: N_{elite}, but not C_{ijkl}. Indices are seldom e to h, o or t to w. */
function isTypedWord(x) {
  const word = x?.type === 'mrow' && x.kids.length > 3 && x.kids.every((k) => k.type === 'mi' && /^[A-Za-z]$/.test(k.text)) ? x.kids.map((k) => k.text).join('').toLowerCase() : '';
  return /[aeiouy]/.test(word) && /[efghotuvw]/.test(word) && !/[^aeiouy]{3}|[aeiouy]{3}/.test(word);
}

/** Whether the base of `kids[i]` closes a pair of brackets with a comma in it. */
function endsPair(kids, i) {
  const { base } = kids[i];
  const from = base?.text === ')' ? lastBefore(kids, i, (x) => x.text === '(') : -1;
  const inner = base?.type === 'mrow' ? base.kids : from < 0 ? [] : kids.slice(from, i);
  return inner[0]?.text === '(' && inner.some((x) => x.text === ',');
}

/** What is right below one, its scripts first. */
function partsOf(x) {
  if (isLeaf(x.type)) return [];
  const parts = [];
  const { base, script, low, high, top, bottom, kids, rows } = x;
  if (base) parts.push(base);
  if (script) parts.push(script);
  if (low) parts.push(low);
  if (high) parts.push(high);
  if (top) parts.push(top);
  if (bottom) parts.push(bottom);
  if (kids) for (const y of kids) if (y) parts.push(y);
  if (rows) for (const row of rows) for (const y of row) if (y) parts.push(y);
  return parts;
}

/** Two numbers of two digits or more with a stroke between them, the smaller one first: from one year to the other. */
const isYears = (x) => { const [, from, to] = /^(\d{2,})\s*[−–-]\s*(\d{2,})$/.exec(textOf(x)) || []; return Number(from) < Number(to); };
/** L_{14-195 keV}: from one energy or wavelength to a larger one, with its unit. */
const isBand = (x) => { const [, from, to] = /^([\d.]+)[−–-]([\d.]+)\s*(?:[kMGT]?eV|[kMGT]?Hz|[µμnmc]m|Å)$/.exec(textOf(x).replace(/[\s\u00a0]/g, '')) || []; return Number(from) < Number(to); };
/** Says "to" where such years stand above or below something, I^{2020-2024}. */
function readSpans(x) {
  if (!x) return;
  // and in 10$^{8-10}$, whose 10 stands in the text: nobody writes 8 − 10 for −2
  const isSpan = (y) => isYears(y) || (x.type === 'msup' && isNothing(x.base) && /^\d+[−–-]\d+$/.test(textOf(y)) && Number(textOf(y).split(/\D/)[0]) < Number(textOf(y).split(/\D/)[1]));
  if (x.base?.type !== 'mn') for (const y of [x.script, x.low, x.high]) if (y?.kids?.length === 3 && isSpan(y)) y.kids[1] = { type: 'mo', text: y.kids[1].text, said: 'to' };
  for (const y of [x.script, x.low]) if (y && isBand(y)) y.kids.find((k) => k.type === 'mo').said = 'to';
  partsOf(x).forEach(readSpans);
}

/** What the source shows to be one of many, as "Y n" for {Y^n}_n (indexed() of source.js); of the document being made. */
let known = new Set();
/** Whether the paper marks a note at a number with a raised 1. */
let hasNotedNumbers = false;
const isLetter = (x) => x?.type === 'mi' && [...x.text].length === 1;
/**
 * Whether what stands above a letter is a power for sure: "superscript" is
 * right for a power and for a name alike, "to the" for a power only. A number
 * from 2 on is one, and so is what is reckoned, 2n, n/2 or −n. A letter above,
 * and the one before or after it, x^t and x^{t+1}, are a power only where the
 * paper raises that same letter to numbers as well, and not beside an index:
 * σ_e^r is none for all its σ². x^{i,j}, x^{1:t}, x^{t|s}, x^{i→j}, x^↑, K^×,
 * x^{(2)′}, the brackets of T^{(a}S^{b)} and the step t of σ^{2[t]} never are.
 */
function showsPower({ base, low }, high) {
  const kids = high.type === 'mrow' ? high.kids.filter((k) => k.type !== 'mspace') : [high];
  // a letter, also with an index or a prime
  const isPrime = (k) => /^[′″‴]+$/.test(textOf(k));
  const isName = (k) => (k?.type === 'msup' && /^[∗*⋆★†]$/.test(k.script?.text || '') && isName(k.base)) || (/^m(i|text)$/.test(k?.type) && /[\p{L}∞∅]/u.test(k.text)) || ((/^m(sub|over)$/.test(k?.type) || (k?.type === 'msup' && isPrime(k.script))) && isName(k.base));
  const isStep = (k) => isName(k) || k.type === 'mn' || /^[+−]$/.test(k.text);
  if (high.type === 'mn') return !/^[01]$/.test(high.text);
  // x^{U(z)} are the tokens at U(z), and x^{R^{(b)}} those at the b-th R: a call is a name, and over e, a number or a bracket all of it is a power
  // q^{D(D−1)} is raised to a product
  const isCall = kids.length > 3 && /^\p{Lu}$/u.test((kids[0].type === 'msub' ? kids[0].base : kids[0]).text?.normalize('NFKC') || '') && kids[1].text === '(' && kids.at(-1).text === ')' && kids.slice(2, -1).every((k) => k.text !== '(' && (isStep(k) || k.text === ',')) && !kids.slice(2, -1).some((k) => k.text === kids[0].text);
  const isNumbered = high.type === 'msup' && isName(high.base) && /^\(.*\)$/.test(textOf(high.script));
  if ((isCall || isNumbered) && isLetter(base) && !takesPowers(base) && base.text !== 'i') return false;
  if (high.type === 'mo') return !/^[\u2190-\u21ff×]$/.test(high.text);
  // F^{i\bar j} and u^{1\bar 1} are entries of a matrix
  if (kids.length > 1 && kids.some((k) => k.type === 'mover' && k.accent) && kids.every((k) => isStep(k) || k.type === 'mover')) return false;
  const isTorn = ['()', '[]'].some(([open, close]) => kids.filter((k) => k.text === open).length !== kids.filter((k) => k.text === close).length);
  if (isYears(high) && base?.type !== 'mn') return false;
  // W^{aμν}, also where W² is a square
  if (kids.length > 1 && base?.text !== 'e' && kids.every(isLetter) && kids.some((k) => /^[μν]$/.test(k.text)) && kids.every((k) => /^[a-dijA-Dμνρσλκ]$/.test(k.text))) return false;
  if (/^\d+(\[[^[\]]+\]|\(\p{L}\))$|^[\p{L}\d]\(\d\)$/u.test(textOf(high))) return false;
  // Y^{*(d)}, a^{s†}, W^{μ+*}; the star between two factors is none; the 0 of D^{*0} is a charge
  if (high.mark) return true;
  const isStar = (k) => /^[∗*⋆★†‡]$/.test(k?.text || '');
  if (kids.length > 1 && !kids.every(isStar) && kids.some((k, i) => isStar(k) && !(isOperand(kids[i - 1]) && isOperand(kids[i + 1])))) return false;
  // Z^{3l} of three loops, with its l upright, and F^{2-loop}; an upright i is a number
  if (kids[0]?.type === 'mn' && /^\d$/.test(kids[0].text) && base?.text !== 'e' && kids.length < 4 && kids.at(-1).upright && !kids.at(-1).operator && (kids.length === 2 ? /^[a-hj-zA-Z]$/.test(kids[1].text) : /^[−-]$/.test(kids[1].text) && /^\p{L}{3,}$/u.test(kids[2].text))) return false;
  if (kids.length > 1 && (isTorn || kids.filter(isBar).length % 2 || kids.some((k) => k.type === 'mo' && !/^[+−±∓·⋅×∗*⋆/()[\]|∣!′″‴†‡]$/.test(k.text)) || /^\(.*\)[′″‴]+$/.test(textOf(high)))) return false;
  return !(isName(kids[0]) && kids.every(isStep)) || (high.raises === 'number' && !low && base?.type !== 'msub');
}

/** Whether a space stands above the bar of a closure, that of a set in L²(Ω) or H^s(Ω). */
const isClosedIn = (base, high) => base?.type === 'mover' && /^[¯‾―−]$/.test(base.script?.text || '') && high.type === 'mrow' && high.kids.length > 3
  && high.kids[0].type === 'msup' && /^[CHLW]$/.test(high.kids[0].base.text?.normalize('NFKC') || '') && high.kids[1].text === '(' && high.kids.at(-1).text === ')';

/**
 * A letter above that is an index, no power, as the formula itself shows: it
 * stands below in a tensor of the same product and no sum runs over it,
 * g_{jk}y^j, but not in a_j y^j or X_{jk} = y^j z^k; the letter has an index
 * below as well, x_i^j with a k_j in the product; the
 * paper has the row {Y^n}_n; or a capital with it is applied to something,
 * H^i(X) and H^0(X), where 0 and 1 are never powers. A letter above that
 * nothing shows to be a power is one too (showsPower).
 */
function tellIndices(root) {
  const bound = new Set();
  // the k of p^k is above, also when all of it stands below
  const lettersIn = (x) => (isLetter(x) ? [x.text] : (/^m(sub|sup|subsup)$/.test(x.type) ? [x.base] : partsOf(x)).flatMap((y) => (y ? lettersIn(y) : [])));
  const isSum = (x) => x?.type === 'mo' && /^[∑∏∐⋃⋂⨁⨂⋁⋀∫]$/.test(x.text);
  const collect = (x, { below, inTensors }) => {
    const low = /^m(sub|under)$/.test(x.type) ? x.script : /^m(subsup|underover)$/.test(x.type) ? x.low : null;
    if (low) for (const l of lettersIn(low)) (isSum(x.base) || x.type === 'munder' || x.type === 'munderover' ? bound : below).add(l);
    if (low?.type === 'mrow' && low.kids.length > 1 && low.kids.length < 5 && low.kids.every(isLetter)) for (const l of lettersIn(low)) inTensors.add(l);
    for (const part of partsOf(x)) collect(part, { below, inTensors });
  };
  /** What stands below in the product that some parts of a row are. */
  const productOf = (parts) => { const product = { below: new Set(), inTensors: new Set() }; for (const x of parts) collect(x, product); return product; };
  const isBetween = (x) => x.type === 'mo' && /^[=≠<>≤≥⩽⩾≪≫∼≈≡≅≃∝→↦⟼⇒⇔∈⊂⊆+−±∓,;:≔≕]$/.test(x.text);
  /** Whether brackets with an argument begin here: with a relation, a binomial or a sum that is all of it they are a factor. */
  const isArgument = ({ row, at }) => {
    const first = row?.[at];
    const kids = first?.text === '(' ? row.slice(at, at + WIDEST) : first?.kids?.[0]?.text === '(' ? first.kids : null;
    if (!kids) return false;
    const end = kids.findIndex((y) => y.text === ')');
    const inside = kids.slice(1, end < 0 ? undefined : end);
    const list = inside.length === 1 && inside[0].kids ? inside[0].kids : inside;
    const isAny = (signs) => list.some((y) => y.type === 'mo' && signs.test(y.text));
    return !isAny(/^[=≠<>≤≥⩽⩾]$/) && (isAny(/^,$/) || !isAny(/^[+−±∓]$/)) && !(list.length === 1 && list[0].type === 'mfrac' && !list[0].bar);
  };
  /** Whether the brackets that end here, a part of their own or the end of the row so far, hold a sum. */
  const holdsSum = (base, { row, at }) => {
    let depth = 0;
    // the −1 above a letter is no part of the sum
    const onLine = (x) => (/^msu(b|p|bsup)$/.test(x?.type) ? onLine(x.base) : (x?.text || '') + partsOf(x || {}).map(onLine).join(''));
    const signs = (textOf(base) === ')' && row ? row.slice(0, at - 1).map(onLine).join(' ') + ')' : onLine(base)).normalize('NFKC');
    for (const c of [...signs].reverse()) {
      if (c === ')') depth++; else if (c === '(' && !--depth) return false; else if (depth === 1 && /[+−±]/.test(c)) return true;
    }
    return false;
  };
  /** Whether a bar over it or the brackets that end here hold capitals and no sum, or square brackets stand behind one, ℂ[x]: no number then. */
  const isOfSpaces = (base, { row, at }) => {
    const isCapital = (y) => isLetter(stem(y)) && /^\p{Lu}$/u.test(stem(y).text.normalize('NFKC'));
    const isOne = (held) => held.length > 0 && held.some(isCapital) && held.every((y) => isCapital(y) || /^[∩∪∖×⊗⊕,()]$/.test(y.text || ''));
    if (base.type === 'mover') return /^[¯‾―]$|^¯/.test(base.script?.text || '') && isOne((base.base.kids || [base.base]).filter((y) => y.type !== 'mspace'));
    const all = [...(base.kids || (row ? [...row.slice(Math.max(0, at - WIDEST), at - 1), base] : [base]))].filter((y) => y.type !== 'mspace');
    const close = (all.at(-1)?.type === 'msup' ? all.at(-1).base : all.at(-1))?.text;
    if (!/^[)\]]$/.test(close || '')) return false;
    let from = all.length - 1;
    for (let depth = 0; from >= 0; from--) { if (/^[)\]]$/.test(textOf(all[from]).at(-1) || '')) depth++; else if (/^[([]$/.test(all[from].text || '') && !--depth) break; }
    if (from < 0) return false;
    const before = all[from - 1];
    if ((close === ')' ? /^(E|P|𝔼|ℙ|Pr|Var|[f-hp-z])$/u : /^(E|𝔼|Var)$/u).test(stem(before)?.text?.normalize('NFKC') || '')) return false;
    const held = all.slice(from + 1, -1);
    return isOne(held) || (held.some((y) => y.text === '⊗') && held.every((y) => y.text === '⊗' || isLetter(stem(y)))) || (close === ']' && isCapital(before));
  };
  /** What the brackets hold that end with this base, a part of its own or the end of the row so far; null where they do not begin here. */
  const heldBefore = (base, { row, at }) => {
    const all = (base?.kids || [...(row || []).slice(Math.max(0, at - WIDEST), at - 1), base]).filter((y) => y && y.type !== 'mspace');
    if (!/^[)\]}]$/.test(all.at(-1)?.text || '')) return null;
    for (let from = all.length - 1, depth = 0; from >= 0; from--) {
      const text = all[from].text || (all[from].base && textOf(all[from].base)) || '';
      if (/^[)\]}]$/.test(text)) depth++; else if (/^[([{]$/.test(text) && !--depth) return all.slice(from + 1, -1);
    }
    return null;
  };
  const isPair = (held) => !!held?.some((k) => isSign(k, ',')) && held.some((k) => isLetter(stem(k)) || /^[·⋅∙]$/.test(k.text || ''));
  /** Whether what brackets held stands in brackets again further on in the product, as in a quadratic form. */
  const standsAgain = (held, { row, at }) => {
    const text = (held || []).map(textOf).join('');
    const behind = (row || []).slice(at).filter((y) => y.type !== 'mspace');
    const end = behind.findIndex((y) => y.type === 'mo' && /^[=<>≤≥,;]$/.test(y.text || ''));
    return [...text].length > 2 && behind.slice(0, end < 0 ? undefined : end).map(textOf).join('').includes(`(${text})`);
  };
  /** Whether the bar before `at` has another one before it on its side of a relation, |A|²|B|^N. */
  const isClosing = ({ row, at } = {}) => {
    const before = (row || []).slice(0, at - 1);
    return before.slice(before.findLastIndex((k) => /^[=<>≤≥:,]$/.test(k?.text || '')) + 1).filter((k) => /^[|∣]$/.test(k?.text || k?.base?.text || '')).length % 2 === 1;
  };
  /** Whether the brackets that end before `at` hold letters with what stands at them, (Φ^{−1}), and nothing reckoned. */
  const holdsLettersOnly = ({ row, at } = {}) => !!row && holdsLetters(row, at);
  /** Formulas and cells: the parts of a row are products of their own, anything else is one. */
  const begin = (x) => visit(x, {}, x.kids || x.rows ? null : productOf([x]));
  const visit = (x, rest, product) => {
    const high = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
    const letter = stem(x.base);
    // ℝ^d is a power, and so is e^i, though not e_j^i, but ℙ^x and 𝔼^x say where a walk begins, and the sphere 𝕊^{d−1} and the ball 𝔹^n are named by their dimension
    const isSpace = /^[\u{1d538}-\u{1d56b}ℂℍℕℙℚℝℤ]$/u.test(letter?.text || '') && (high?.type === 'mn' || !/^[ℙ𝔼𝕊𝔹𝔻]$/u.test(letter.text));
    // a word, net^⟨p⟩, but not log^k
    const isWord = /^m(i|text)$/.test(letter?.type) && !letter.operator && /^\p{L}{2,}$/u.test(letter.text.trim());
    if (high && !high.upper && !high.mark && (isLetter(letter) || isWord) && (letter.text !== 'e' || x.low || x.base.type === 'msub') && !isSpace && high.text !== 'T') {
      const name = letter.text.normalize('NFKC');
      // L^{p∗}(Ω) and W^{1/p′}(Ω) are spaces as L^p(Ω) is; L^{p′} is one also where nothing says of what
      const isMarkedOne = high.type === 'msup' && (isLetter(high.base) || high.base?.type === 'mn') && /^([∗*⋆]|[′″]+)$/.test(textOf(high.script));
      // and L^{S_f}(s, π) has the factors at S_f left out
      const isAtOne = high.type === 'msub' && isLetter(high.base) && /^\p{Lu}$/u.test(high.base.text.normalize('NFKC'));
      const isApplied = /^\p{Lu}$/u.test(name) && !(name === 'W' && x.low && textOf(x.low) === textOf(high)) && ((isArgument(rest) && (/^[01]$/.test(high.text) || isLetter(high) || isMarkedOne || isAtOne)) || (name === 'L' && isMarkedOne));
      const isTensor = isLetter(high) && /^[abci-lℓα-δκ-νρστ]$/.test(high.text) && (x.low ? product.below : product.inTensors).has(high.text) && !bound.has(high.text);
      // the polynomials C_ℓ^{(d−3)/2}(x)
      const isDegree = high.type === 'mfrac' && /^[CGLPJ]$/.test(name) && isLetter(x.low) && isArgument(rest);
      // ∂_a φ ∂^a φ, but ∂^n is the n-th derivative
      const isDerived = isLetter(high) && /^[∂∇D]$/.test(name) && /^[^kmnpqMN]$/u.test(high.text) && product.below.has(high.text) && !bound.has(high.text);
      if (isApplied || isTensor || isDegree || isDerived || (isLetter(high) && known.has(`${name} ${high.text}`))) high.upper = true;
      // the paper may yet show it, powers.js
      else if (!showsPower(x, high)) high.upper = 'unproven';
      // T^{1(5)}: MathCAT would say "1 times 5"
      if (high.upper && high.kids?.length > 1 && /^\d\(\d\)$/.test(textOf(high))) high.kids[1].plainly = high.kids[1].isCutOff = true;
    }
    // C^• is a complex, and what G, Γ or a subgroup H leaves as it is, C(X)^G, is no power of it; {0, 1}^H is one, and a sum goes to H
    if (high && !high.mark && (/^[•∙]$/.test(high.text || '') || (/^m(i|sub)$/.test(high.type) && !isSpace && !/^[∑∏∐⋃⋂⨁⨂⋁⋀∫∮]$|[}\d]$/.test(textOf(x.base)) && /^[GΓH]$/.test((stem(high).text || '').normalize('NFKC'))))) high.upper = true;
    // S(V)^W, R[X]^{W_1}, (AB)^𝒟, A(R)^0 and the closure of F ∩ K in K: what stays the same under a group, or where something is done, is no power either
    if (high && !high.mark && high.raises !== 'number' && (high.text === '0' || (isLetter(high.type === 'msub' ? high.base : high) && /^\p{Lu}$/u.test(stem(high).text.normalize('NFKC')) && high.text !== 'T')) && isOfSpaces(x.base, rest)) high.upper = true;
    // T^i_i, the trace of a tensor: no power has its own index above, but for the p-th of the distance W_p
    if (high && !high.mark && isLetter(high) && !/^[pqrs]$/.test(high.text.normalize('NFKC')) && isLetter(x.low) && high.text === x.low.text && isLetter(letter)) high.upper = true;
    // 𝕄^∞, a space of sequences; of a limit of powers it is true too
    if (high?.text === '∞' && !high.mark && letter?.type === 'mi') high.upper = true;
    // f|^{V_k} is f with fewer values, and no power of a bar; |A|^{N−1} has another bar before it
    if (high && !high.mark && /^[|∣]$/.test(x.base?.text || '') && !x.pair && !x.base.pair && !isClosing(rest) && /^\p{Lu}$/u.test((stem(high.type === 'mrow' ? high.kids[0] : high)?.text || '').normalize('NFKC'))) high.upper = true;
    // 2^{\rm e}, 1^{\text{ère}}, 3^{\text{o}}: the second, the first, the third
    const ending = high && !high.mark && x.type === 'msup' && x.base?.type === 'mn' && /^\d+$/.test(x.base.text) && (high.type === 'mtext' || (high.type === 'mi' && high.upright && high.face === 'rm')) ? high.text.trim() : '';
    if (/^(?:ers?|res?|i?[èe]mes?|ères?|nde?|es?|os?|as?)$/.test(ending)) high.upper = true;
    // 2.59^{+0.08} is how far a value may be off
    if (high?.type === 'mrow' && !high.mark && x.base?.type === 'mn' && high.kids.length === 2 && high.kids[0].text === '+' && high.kids[1].type === 'mn' && /^\d+[.,]\d+$/.test(high.kids[1].text)) high.upper = true;
    if (high && !high.upper && !high.mark && isNoPower(x, high, rest)) high.upper = true;
    // ℝ^{b,d} and ℝ^{1,3}: a list is no number
    if (high?.type === 'mrow' && !high.upper && !high.mark && isListed(high.kids) && isLetter(letter) && letter.text !== 'e') high.upper = true;
    // R^♯ and k^× are names, and so is what stands beside an index of letters, (Ω_i)_{ns}^b, (K_n)_{uv}^0 or II_θ^S
    if (high && !high.mark && (/^[♯♭♮×]$/.test(high.text || '') || ((isLetter(high) ? high.raises !== 'number' : high.type === 'mn' && /^[01]$/.test(high.text)) && /\p{L}/u.test(textOf(x.low)) && !/=/.test(textOf(x.low)) && !isSpace && (textOf(x.base).endsWith(')') || (letter?.type === 'mi' && letter.upright && /^\p{Lu}{2,}$/u.test(letter.text)) || letter?.type === 'mtext')))) high.upper = true;
    // the 2-forms Ω²(M) and Ω_b²(M)
    if (high?.type === 'mn' && /^[ΩΛ]$/.test((letter?.text || '').normalize('NFKC')) && isArgument(rest) && /^[\p{Lu}∂]/u.test(textOf(stem(rest.row[rest.at].kids?.[1] || rest.row[rest.at + 1])).normalize('NFKC'))) high.upper = true;
    if (high && !high.mark && isClosedIn(x.base, high)) high.upper = true;
    // C^{⊥_0} and i^{*_n}: a sign with an index is no power
    if (high?.type === 'msub' && !high.mark && /^[⊥⊤∗*⋆†‡]$/.test(high.base?.text || '')) high.upper = true;
    // {f, g}^{(m−2)}: of a pair nobody takes a power, and least one in brackets; [0, 1]^{n choose 2} is of a set
    if (high?.kids?.length > 2 && !high.mark && isSign(high.kids[0], '(') && isSign(high.kids.at(-1), ')') && !high.kids.some((k) => k.isBinomial) && isPair(heldBefore(x.base, rest))) high.upper = true;
    // (y − Aθ)^t V (y − Aθ)
    if (high?.text === 't' && !high.mark && standsAgain(heldBefore(x.base, rest), rest)) high.upper = true;
    // (AB)^t and E(p)^t, no sum as (1+r)^t: a small t is a time or a transpose more often than a number
    if (high?.text === 't' && !high.mark && (high.raises !== 'number' || (textOf(x.base) === ')' && holdsLettersOnly(rest))) && textOf(x.base).endsWith(')') && !holdsSum(x.base, rest)) high.upper = true;
    for (const row of x.rows || []) for (const cell of row) if (cell) begin(cell);
    const kids = x.kids || [];
    const inRow = new Set(kids);
    for (const part of partsOf(x)) if (!inRow.has(part) && !x.rows) visit(part, {}, product || productOf([x]));
    for (let from = 0; from < kids.length;) {
      let to = from;
      while (to < kids.length && !isBetween(kids[to])) to++;
      const own = product || productOf(kids.slice(from, to));
      for (let i = from; i < to; i++) visit(kids[i], { row: kids, at: i + 1 + (kids[i + 1]?.text === '\u2061') }, own);
      from = to + 1;
    }
  };
  begin(root);
  // π^n beside μ_0^n, which is the n-th of its kind
  const named = new Set();
  const each = (x, look) => { look(x); for (const y of partsOf(x)) each(y, look); };
  each(root, (x) => { if (x.type === 'msubsup' && x.high.upper && isLetter(x.high) && !isSum(x.base)) named.add(x.high.text); });
  if (named.size) each(root, (x) => { if (x.type === 'msup' && isLetter(x.script) && !x.script.mark && isLetter(stem(x.base)) && x.base.text !== 'e' && named.has(x.script.text) && !/^[\u{1d538}-\u{1d56b}ℂℍℕℚℝℤ]$/u.test(x.base.text)) x.script.upper = true; });
}

/** A number or ∞, also with a sign. */
const isBound = (x) => /^[+−]?([\d.,]+|∞)$/.test(textOf(x));
/** An integral with its sign, which alone says that what stands behind has two ends: [x]_0^1 may be cut off at 0 and 1. */
const holdsIntegral = (x) => !!x && (/^[∫-∳⨋-⨜]/.test(x.text || '') || partsOf(x).some(holdsIntegral));
/** [u]_s^2, [A]_{ii}^p and |_V^{-1}: a power or a place, and no end. */
const isScript = ({ low, high }) => (/^(?:[−-]1|2|p|k)$/.test(textOf(high)) && !isBound(low)) || (low.type === 'mrow' && low.kids.length === 2 && isLetter(low.kids[0]) && low.kids[0].text === low.kids[1].text);
/**
 * Marks what brackets and bars are taken between, [x²]₀¹, where something is
 * integrated in the formula (`isSolved`). The list
 * [h_k]_{k=1}^K and the entry [G]_{m,k}^† have none there either, and the j of
 * the entry [A]_i^j is no power.
 */
function readBounds(x, isSolved = true, isIntegrand = false, before = []) {
  if (!x) return;
  const closing = x.type === 'msubsup' && (x.base?.type === 'mrow' ? x.base.kids.at(-1) : x.base)?.text;
  // (d_l)_i^M; up to where a list is counted is another matter
  if (/^[)}]$/.test(closing) && !counts(x.low) && !x.high.mark && !showsPower(x, x.high)) x.high.upper = true;
  // {x_t}_1^{W(i)}: the last of a list whose first is below
  if (closing === '}' && x.low.type === 'mn' && x.high.type === 'mrow' && !x.high.mark) x.high.upper = true;
  if (/^[|∣]$/.test(closing || '')) x.isUnsolved = !isSolved || isScript(x);
  if (closing === ']') {
    const isEquation = (end) => !!end.kids?.some((k) => k.text === '=');
    // the square of a seminorm that is integrated, ∫[u]_s², goes nowhere from s to 2
    const isSquare = isIntegrand && x.high.text === '2' && /\p{L}/u.test(textOf(x.low));
    // b [σ_n]_k², an entry or a coefficient, but not = [u]_c²: from k to 2 nothing goes but an integral that does
    const held = x.base?.type === 'mrow' ? x.base.kids.slice(1, -1) : before.at(-2)?.text === '[' ? before.slice(-1) : [];
    const front = before.at(x.base?.type === 'mrow' ? -1 : -3);
    const isPlain = held.length === 1 && !!front && front.text !== '=' && /^m(i|sub)$/.test(held[0].type) && x.high.text === '2' && x.low.type === 'mi';
    // from x = 0 to x = 1 says it itself
    x.isRange = ((isSolved && !isPlain && !isScript(x) && !isSquare && isEquation(x.low) === isEquation(x.high)) || (isEquation(x.low) && isEquation(x.high))) && !x.low.kids?.some((k) => k.text === ',') && (x.high.type !== 'mo' || x.high.text === '∞');
    if (x.isRange) x.high.upper = false;
    else if (!isEquation(x.low) && !x.high.mark && !showsPower(x, x.high)) x.high.upper = true;
  }
  let isInside = isIntegrand;
  let last = [];
  const inRow = new Set(x.kids);
  for (const y of partsOf(x)) {
    readBounds(y, isSolved, isInside, inRow.has(y) ? last : []);
    last = [...last.slice(-2), y];
    if (inRow.has(y)) isInside = /^[∫-∳⨋-⨜]/.test(stem(y)?.text || '') || (isInside && !(y.type === 'mo' && RELATION.test(y.text)));
  }
}

/** Whether a digit marks a note at a number of a table: nobody raises 0.0088 to 1, and beside such a mark the 2 at 0.0036 is one too. */
const isNoteAtNumber = (base, high) => base?.type === 'mn' && /\.\d/.test(base.text) && high.type === 'mn' && (high.text === '1' || (hasNotedNumbers && /^[2-9]$/.test(high.text)));
/** Whether what stands above is the end of what is counted below, {O_t}_{t=2002}^{2018}. */
const isLastOf = ({ base, low, high }) => /^[})]$/.test((base?.type === 'mrow' ? base.kids.at(-1) : base)?.text) && high?.type === 'mn' && low?.type === 'mrow' && low.kids.some((k) => k.text === '=');

const textOf = (x) => (x ? (x.text || '') + partsOf(x).map(textOf).join('') : '').normalize('NFKC');
/** The th behind a bracket, (n-1)^{th}; in italics it could be t times h, and is one only behind a step such as i+1, or where (2+ε)^{th} is all there is. */
function tellOrdinals(x) {
  x.kids?.forEach((k, i) => {
    if (k?.type !== 'msup' || k.base?.text !== ')' || textOf(k.script) !== 'th') return;
    const from = lastBefore(x.kids, i, (y) => y?.text === '(') + 1;
    const inner = i - from > WIDEST ? '' : x.kids.slice(from, i).map(textOf).join('');
    const isUpright = k.script.type === 'mi' ? k.script.upright : (k.script.kids || []).length > 0 && k.script.kids.every((y) => y.upright);
    if (k.script.type === 'mtext' || (isUpright && /^[\p{L}\d]+(?:[+−-][\p{L}\d]+)+$/u.test(inner)) || /^\d{0,2}[a-z][+−-]\d+$/i.test(inner) || (from === 1 && i === x.kids.length - 1 && /^[2-9][+−-]\p{Ll}$/u.test(inner))) k.script.ordinal = true;
  });
  partsOf(x).forEach(tellOrdinals);
}

/** The square of a† and the cube of t∗ typed with one script, a^{\dagger 2}: nothing has the power "dagger 2". The script stays one, as it is typed. */
function partMark(x) {
  const key = { msup: 'script', msubsup: 'high' }[x.type];
  // C^{⊥•}, and U^{⊥⊥}, where no two things are independent
  if (key && x[key]?.type === 'mo' && x[key].text === '⫫') x[key] = { type: 'mrow', kids: [{ type: 'mo', text: '⊥' }, { type: 'mo', text: '⊥' }] };
  for (const k of x[key]?.kids || []) if (k.text === '⊥') k.called = 'perp';
  const [mark, number, ...more] = x[key]?.type === 'mrow' ? x[key].kids.filter((k) => k.type !== 'mspace') : [];
  if (more.length || mark?.type !== 'mo' || !/^[∗*⋆★†]$/.test(mark.text) || number?.type !== 'mn' || !/^[2-9]$/.test(number.text) || !['mi', 'mover'].includes(x.base?.type) || x.base.isWord) return;
  const word = /[†]/.test(mark.text) ? 'dagger' : 'star';
  x[key].mark = `${word} ${{ 2: 'squared', 3: 'cubed' }[number.text] || `to the ${number.text}`}`;
}

/** Accents over nothing that stand as a script behind what they are meant for. */
const RAISED_ACCENTS = { '^': 'hat', ˆ: 'hat', '~': 'tilde', '˜': 'tilde', ˇ: 'check' };

/** Whether a comma stands in a row outside its brackets: b, d, but not r(b, d). */
function isListed(kids) {
  let depth = 0;
  for (const k of kids) { if (/^[([{]$/.test(k.text || '')) depth++; else if (/^[)\]}]$/.test(k.text || '')) depth--; else if (k.text === ',' && !depth) return true; }
  return false;
}

/** Quotation marks typed in a formula, p ⊩ ``α ∈ Q'': the two strokes behind it are no double prime of the last letter. */
function readQuotes(x) {
  const { kids } = x;
  const from = kids.findIndex((k, i) => k.text === '‘' && kids[i + 1]?.text === '‘');
  if (from < 0) return;
  const to = kids.findLastIndex((k, i) => i > from + 1 && (/^[”"]$/.test(k.text || '') || (k.type === 'msup' && /^(′′|″)$/.test((k.script.text || '') + (k.script.kids || []).map((y) => y.text).join('')))));
  if (to < 0) return;
  const close = { type: 'mo', text: '”', said: 'close quote', called: 'close quote' };
  kids.splice(to, 1, ...(kids[to].type === 'msup' ? [kids[to].base, close] : [close]));
  kids.splice(from, 2, { type: 'mo', text: '“', said: 'open quote', called: 'open quote' });
}

/** X" typed for X″ is a double prime. */
function readTyped(x) {
  const { kids } = x;
  // $" big"$: two marks of one kind around a word
  const marks = kids.filter((k) => k.text === '”');
  if (marks.length === 2 && kids[0] === marks[0] && kids.at(-1) === marks[1] && kids.length > 2) { Object.assign(marks[0], { said: 'open quote', called: 'open quote' }); Object.assign(marks[1], { said: 'close quote', called: 'close quote' }); return; }
  if (!kids.some((k) => k.text === '“')) kids.forEach((k, i) => { if (k.text === '”' && isOperand(kids[i - 1])) k.said = k.called = 'double prime'; });
  // E_i is f−exceptional
  const at = kids.findIndex((k, i) => k.text === '−' && isLetter(kids[i - 1]) && kids[i + 1]?.type === 'mtext' && /^\p{Ll}{4,}$/u.test(kids[i + 1].text.trim()) && kids[i - 2]?.type === 'mtext' && /\b(is|are|be)\s*$/.test(kids[i - 2].text));
  if (at > 0) kids.splice(at, 2, { ...kids[at + 1], text: `-${kids[at + 1].text.trim()}` });
}

/** √a ⇔ √b, also in two cells of a line: two amounts that go with each other. Only what is said of something can hold if and only if another does. */
function readAmounts(kids) {
  const flat = kids.flatMap((k) => (k?.type === 'mrow' && !k.fenced ? k.kids.flatMap((y) => (y.type === 'mrow' && !y.fenced ? y.kids : [y])) : k ? [k] : [])).filter((k) => k.type !== 'mspace' && !k.number);
  const at = flat.findIndex((k) => k.type === 'mo' && /^[⇔⟺]$/.test(k.text));
  if (at < 1 || flat[at].said || flat.length > WIDEST) return;
  const isAmount = (side) => /^m(sqrt|frac|n)$/.test(stem(side[0])?.type) && side.every((y) => y.type !== 'mtext' && (y.type !== 'mo' || /^[()+−\-·⋅/,.\u2061\u2062]$/.test(y.text)));
  // (1 ⇔ 2): the numbers of two statements
  const isNumbered = (side) => side.length === 1 && side[0].type === 'mn' && /^\d+$/.test(side[0].text);
  if (!(isNumbered(flat.slice(0, at)) && isNumbered(flat.slice(at + 1))) && isAmount(flat.slice(0, at)) && isAmount(flat.slice(at + 1))) flat[at].said = 'double arrow';
}

/** Whether something is a rule of a calculus: what is given above what follows. */
const isRule = (x) => x?.type === 'mtable' && !x.lines && x.rows.length > 1 && x.rows.every((r) => r.length === 1 && r[0]);
/** Marks signs below `x`, which stands behind `before`; `open`: the bracket around it, when it holds nothing else. */
function interpret(x, before, open = null) {
  if (!x) return x;
  if (x.kids) { readQuotes(x); readTyped(x); readAmounts(x.kids); }
  for (const row of x.rows || []) readAmounts(row);
  // n!! is no (n!)!
  x.kids?.forEach((k, i) => { if (k?.text === '!' && k.type === 'mo' && x.kids[i + 1]?.type === 'mo' && x.kids[i + 1].text === '!' && x.kids[i + 2]?.text !== '!' && isOperand(x.kids[i - 1]) && x.kids[i - 1].text !== '!') { x.kids.splice(i, 2, { ...k, text: '!!', said: 'double factorial', called: 'double factorial' }); } });
  for (const key of BASES) interpret(x[key], key === 'base' ? before : undefined);
  // the map a· multiplies by a: no "a dot"
  if (/^m(?:over|under|underover)$/.test(x.type) && /^[→⟶←⟵↪↠]$/.test(x.base?.text || '')) for (const label of [x.script, x.high, x.low]) {
    const own = (label?.kids || []).filter((k) => k.type !== 'mspace');
    if (own.length > 1) for (const k of [own[0], own.at(-1)]) if (/^[·⋅]$/.test(k.text || '') && (!k.said || k.said === 'dot')) k.said = 'times';
  }
  // 54.7^o
  if (x.type === 'msup' && x.base?.type === 'mn' && x.script?.type === 'mi' && x.script.text === 'o') x.script.mark = 'degrees';
  // (Pu)^{\hat{}}, a hat too wide to stand over what it is meant for
  const raised = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
  if (raised?.type === 'mover' && raised.accent && isNothing(raised.base) && RAISED_ACCENTS[raised.script?.text]) raised.mark = RAISED_ACCENTS[raised.script.text];
  // χ^∥ is the part of χ along something, λ^⊕ another λ: a sign alone above is a name there, no power
  if (raised?.type === 'mo' && /^[⊕⊗⊖⊘⊙⊞⊠∥‖]$/.test(raised.text)) Object.assign(raised, { upper: true }, raised.text === '⊕' && { said: 'circled plus' });
  for (const sign of [x.script, x.low, x.high]) {
    if (sign?.type === 'mo' && /^[∥‖]$/.test(sign.text)) sign.said = 'parallel';
    if (sign?.type === 'mo' && ALONE[sign.text]) sign.said = ALONE[sign.text];
    if (sign?.text === '⊙') sign.said = 'sun';
    // M_⊕ sums nothing; whether it is the Earth's, the paper tells
    if (sign?.text === '⊕' && sign !== x.high && x.type !== 'msup') sign.said = 'circled plus';
    if (sign?.text === '∘' && sign !== x.high && x.type !== 'msup') sign.said = 'circle';
    // the ⊥ of an index ⊥, 0 or 1⊥ is a direction
    sign?.kids?.forEach((k, i) => { if (k.text === '⊥' && !sign.kids.some((y) => y.text === '⊤') && [sign.kids[i - 1], sign.kids[i + 1]].every((y) => !y || y.text === ',' || y.type === 'mn' || y.type === 'mi')) k.said = ALONE['⊥']; });
    // m_{a/b} is that of a or of b, no quotient
    if (sign && sign !== x.high && x.type !== 'msup' && sign.kids?.length === 3 && isLetter(sign.kids[0]) && sign.kids[1].text === '/' && isLetter(sign.kids[2])) sign.kids[1].said = 'slash';
    // P_{in, a/b} too, and P_{in, ∘, b} has a circle among its places
    if (sign?.kids && sign !== x.high && x.type !== 'msup') {
      const parts = sign.kids.filter((k) => k.type !== 'mspace');
      const isEnd = (k, isBehind) => !k || k.text === ',' || (k.type === 'mtext' && (isBehind ? /^\s*,/ : /,\s*$/).test(k.text));
      parts.forEach((k, i) => {
        if (k.type !== 'mo' || k.said || !/^[/∘]$/.test(k.text)) return;
        if (k.text === '∘' ? isEnd(parts[i - 1]) && isEnd(parts[i + 1], true) : isLetter(parts[i - 1]) && isLetter(parts[i + 1]) && isEnd(parts[i - 2]) && isEnd(parts[i + 2], true)) k.said = k.text === '/' ? 'slash' : 'circle';
      });
    }
    asMark(sign);
    if (isTypedWord(sign)) sign.isWord = true;
    // 1PN is an order, no "1 peta-newton"
    sign?.kids?.forEach((k, i) => { if (k.type === 'mi' && k.upright && /^\p{Lu}{2,}$/u.test(k.text) && sign.kids[i - 1]?.type === 'mn') k.said = k.text; });
  }
  const high = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
  // a vector has no 4th: y^{th}(θ) is that of theory
  if (high && x.type === 'msup' && textOf(high) === 'th' && isVector(stem(x.base))) { high.upper = true; high.isNoOrdinal = true; }
  // the frame of •^ℬ, where • is any vector
  const isOfAny = /^[∙•·⋅]$/.test(x.base?.text || '') && high?.type === 'mi' && /^\p{L}$/u.test(high.text);
  if (high && (isOfAny || isIndex(high) || ((isStep(high) || isSquareOfStep(high) || isLabel(high) || isCounted(high)) && (!takesPowers(x.base) || (x.base?.text === 'e' && !!x.low))) || isIon(x.base, high) || (isPair(high) && stem(x.base)?.text !== 'e') || (isNothing(x.base) && isMark(high)) || isLastOf(x) || /^[$€£#@&?]$/.test(high.text || '') || isNoteAtNumber(x.base, high))) high.upper = true;
  // w_{i_2=1}^2 belongs to the second index, whose value stands below: nothing runs from 1 to 2
  const [counter, sign] = x.type === 'msubsup' && isLetter(stem(x.base)) ? x.low.kids || [] : [];
  if (counter?.type === 'msub' && sign?.text === '=' && high.type === 'mn' && textOf(counter.script) === high.text) high.upper = high.isOfIndex = true;
  // the e with an index below is a frame or an error, not Euler's number
  if (x.type === 'msubsup' && x.base?.text?.normalize('NFKC') === 'e' && high?.type === 'mi' && isLetter(high)) high.upper = true;
  // the flow F from t₀ to θ(τ)
  if (x.type === 'msubsup' && isLetter(x.base) && /^\p{Lu}$/u.test(x.base.text.normalize('NFKC')) && high.type === 'mrow' && isLetter(high.kids[0]) && high.kids[1]?.text === '(' && high.kids.findIndex((k) => k.text === ')') === high.kids.length - 1) high.upper = true;
  // 0.054^{.}: the dot R sets behind what is nearly significant
  if (/^msu(p|bsup)$/.test(x.type) && (x.script || x.high)?.type === 'mo' && (x.script || x.high).text === '.') Object.assign(x.script || x.high, { said: 'dot', upper: true });
  // DCPO with ⊥! below
  for (const s of [x.script, x.low]) s?.kids?.forEach((k, i) => { if (k.text === '!' && s.kids[i - 1]?.text === '⊥') k.said = 'exclamation mark'; });
  // T^{00} is no zeroth power
  if (high?.type === 'mn' && /^0\d/.test(high.text)) high.upper = 'digits';
  // 12^h 30^m 15^s: the time of day, and no power of 12
  if (x.type === 'msup' && x.base?.type === 'mn' && (high.upright || high.type === 'mtext') && /^\s*[dhms]\s*$/.test(high.text || '')) high.upper = true;
  // a matrix typed without &, its columns parted by blanks: D\ \ C is no product
  const inner = (cell) => { const kids = cell?.type === 'mrow' && !cell.fenced ? cell.kids.filter((k) => k.type !== 'mtext' || k.text.trim()) : []; return kids.length === 1 ? inner(kids[0]) : kids; };
  const cellsOf = (r) => (r.length === 1 ? inner(r[0]).reduce((all, k, i, kids) => { if (i && kids[i - 1].partedBehind) all.push([]); all.at(-1).push(k); return all; }, [[]]) : []);
  if (x.rows?.length > 1 && x.rows.every((r) => cellsOf(r).length > 1 && cellsOf(r).length === cellsOf(x.rows[0]).length)) x.rows = x.rows.map((r) => cellsOf(r).map((kids) => (kids.length === 1 ? kids[0] : { type: 'mrow', kids })));
  // a line that begins with ≲ goes on from the one above, whatever cell is empty before it
  (x.rows || []).forEach((row, line) => row.forEach((cell, n) => { const first = firstIn(cell); if ((n && row[n - 1] && /^[∼≈≲≳]$/.test(first?.text || '')) || ((n || line) && /^[≲≳]$/.test(first?.text || ''))) first.isBehind = true; interpret(cell); }));
  // ∑'_n, whose prime package amsmath's \sideset sets before the n
  if (x.type === 'msub' && x.base?.type === 'msup' && x.base.base?.large && x.base.script.text === '′') { Object.assign(x, { type: 'msubsup', base: x.base.base, low: x.script, high: x.base.script }); delete x.script; }
  if (x.type === 'mo') x.said = x.called || ALONE[x.text] || PUNCTUATION[x.text] || (x.text === '∼' ? SIMILAR : undefined);
  if (x.type === 'mo' && x.text === '∘') x.said = 'circle';
  // g^{∨!}, the shriek of g^!
  { const high = x.type === 'msup' ? x.script : x.high; if (high?.type === 'mrow' && high.kids.length > 1 && high.kids.at(-1).text === '!' && high.kids.slice(0, -1).every((k) => k.type === 'mo' && /^[∨∗*′†⋆]$/.test(k.text))) high.kids.at(-1).said = 'upper shriek'; }
  // f(., y): the point stands for what may come there
  (x.kids || []).forEach((k, i, kids) => { if (k?.text === '.' && ((/^[([,;]$/.test(kids[i - 1]?.text || '') && /^[)\],;]$/.test(kids[i + 1]?.text || '')) || (kids[i - 1]?.text === '⟨' && stem(kids[i + 1])?.text === '⟩'))) k.called = k.said = 'dot'; });
  // ℓ^{sub}: "superscript sub" would open an index that never comes
  if ((x.type === 'mi' || x.type === 'mtext') && /^(sub|end|over)$/.test(x.text.trim())) x.said = `the word ${x.text.trim()}`;
  // Z_{1-loop}: nobody takes a word from a number in an index
  for (const s of [x.script, x.low, x.high]) if (s?.type === 'mrow' && s.kids.length === 3 && s.kids[0].type === 'mn' && /^[−-]$/.test(s.kids[1].text || '') && ((s.kids[2].type === 'mi' && s.kids[2].upright && !s.kids[2].operator) || s.kids[2].type === 'mtext') && /^\p{L}{3,}$/u.test(s.kids[2].text.trim())) s.kids.splice(1, 2, { ...s.kids[2], text: `-${s.kids[2].text.trim()}` });
  // +− is no "positive minus"
  for (const s of [x.script, x.low, x.high]) if (s?.type === 'mrow' && s.kids.length > 1 && s.kids.every((k) => k.type === 'mo' && /^[+−-]$/.test(k.text))) s.said = s.kids.map((k) => (k.text === '+' ? 'plus' : 'minus')).join(' ');
  // □_{i=1}^n P_i, a product of graphs
  if (x.type === 'msubsup' && x.base?.type === 'mo' && /^[□⊠⊡⊞]$/.test(x.base.text) && x.low.kids?.some((k) => k.text === '=')) x.type = 'munderover';
  // rows of a matrix with nothing in them are the space of \\ \\
  if (x.type === 'mtable' && x.rows.length > 2) { const holds = (c) => !!c && textOf(c).trim() !== ''; const full = x.rows.filter((r) => r.some(holds)); if (full.length < x.rows.length && full.length > 1 && full.every((r) => r.every(holds))) keepRows(x, full); }
  // {- \atop 0,…,0}, the two rows of a Meijer G-function, and a rule with nothing above its line: a dash for the empty one, no minus whose number is missing
  const column = x.type === 'mfrac' ? [x.top, x.bottom] : x.type === 'mtable' && x.rows.length === 2 && x.rows.every((r) => r.length === 1) ? x.rows.map(([c]) => c) : [];
  const alone = column.map((y) => { while (y?.type === 'mrow') { const kids = y.kids.filter((k) => k.type !== 'mspace' && (k.type !== 'mtext' || k.text.trim())); if (kids.length !== 1) break; [y] = kids; } return y; });
  if (alone.length && !alone.some((y) => y?.text === '+')) for (const y of alone) if (y?.type === 'mo' && y.text === '−' && !y.said) y.said = 'dash';
  // Σ_{i=1}^n typed as a letter
  if (/^msu(b|bsup)$/.test(x.type) && x.base?.type === 'mi' && x.base.text === 'Σ' && (x.script || x.low).kids?.some((k) => /^[=≤<∈⩽]$/.test(k.text || ''))) x.base.said = 'the sum';
  // 2-silt: the hyphen of a name is no minus
  if (x.kids) x.kids = joined(x.kids, (hyphen, i) => {
    const name = x.kids[i + 1];
    return i && hyphen.type === 'mtext' && /^[-\u2010]$/.test(hyphen.text) && name?.type === 'mi' && name.upright && /^\p{L}{2,}$/u.test(name.text) ? [2, { ...name, text: `-${name.text}` }] : null;
  });
  for (const [i, k] of (x.kids || []).entries()) {
    const name = k.type === 'mrow' && k.kids.length === 2 && k.kids[0].text === '−' ? k.kids[1] : null;
    if (i && name?.type === 'mi' && name.upright && !name.operator && /^\p{L}{3,}$/u.test(name.text) && isOperand(x.kids[i - 1])) x.kids[i] = { ...name, text: `-${name.text}` };
  }
  if (x.type === 'mi' && /^-\p{L}{2,}$/u.test(x.text)) x.said = x.text.slice(1);
  for (const script of [x.script, x.low, x.high]) if (script?.type === 'mrow' && script.kids.every((k) => k.type === 'mi') && NAMES_BY_LETTERS.test(script.kids.map((k) => k.text).join(''))) script.said = script.kids.map((k) => k.text).join('');
  if (x.type === 'mi' && /^ess ?(sup|inf)$/.test(x.text)) x.said = `essential ${x.text.endsWith('sup') ? 'supremum' : 'infimum'}`;
  if (!x.kids) return x;
  if (x.named) {
    const inner = interpret({ type: 'mrow', kids: x.kids.slice(1, -1) });
    x.kids = [x.kids[0], ...inner.kids, x.kids.at(-1)];
    return x;
  }
  joinUnique(x);
  // (AB){}_{jk}: the index is that of the brackets, not of what follows; {}_2F_1 behind them keeps its 2
  for (let i = x.kids.length - 1; i > 0; i--) {
    const [last, k, next] = [x.kids[i - 1], x.kids[i], x.kids[i + 1]];
    if (k.type === 'msub' && isNothing(k.base) && last.type === 'mo' && CLOSE.test(last.text) && !(k.script.type === 'mn' && isLetter(stem(next)))) x.kids.splice(i - 1, 2, { ...k, base: last });
  }
  // := and =:, which TeX has as two signs; the second colon of :X: = Y ends what stands in normal order
  const isOrderEnd = (i) => {
    let from = i - 1;
    while (from >= 0 && !(x.kids[from].type === 'mo' && /^(:|=|→|⟶|≔|,|;|<|>|≤|≥)$/.test(x.kids[from].text))) from--;
    let last = from - 1;
    while (x.kids[last]?.type === 'mspace') last--;
    const before = x.kids[last];
    // c :A B:\\ = E, with a blank before its =, which no := has
    const isParted = !!x.kids[i].blankBehind || x.kids[i + 1]?.type === 'mspace';
    return i - from > 1 && x.kids[from]?.text === ':' && (!before || (isParted && i - from > 2) || before.type === 'mtext' || (before.type === 'mo' && !/^[)\]}⟩|∣!]$/.test(before.text)));
  };
  x.kids = joined(x.kids, (k, i) => {
    const [one, two, three] = [k, x.kids[i + 1], x.kids[i + 2]].map((y) => (y?.type === 'mo' ? y.text : ''));
    const sign = one === ':' && two === ':' && three === '=' ? '⩴' : one === ':' && two === '=' && !isOrderEnd(i) ? '≔' : one === '=' && two === ':' && !(x.kids[i - 1]?.text === ':' && isOrderEnd(i - 1)) && !isOrdered(x.kids.slice(i + 2)) ? '≕' : '';
    // two dots in a box, one above the other, and =: a := made by hand
    if (i && two === '=' && k.type === 'mrow' && k.kids.length === 2 && k.kids.every((y) => y.type === 'mo' && /^[·⋅.]$/.test(y.text))) return [2, { ...x.kids[i + 1], text: '≔' }];
    // t[x := s] puts s in the place of x
    const isPut = sign === '≔' && x.kids[i - 2]?.text === '[' && isOperand(x.kids[i - 3]) && x.kids.slice(i + 2).some((k) => (k.base || k).text === ']');
    if (sign) return [sign === '⩴' ? 3 : 2, { ...x.kids[i + 1], text: sign, ...(isPut && { said: 'colon equals', called: 'colon equals' }) }];
    // [1..n], and no 1…n
    if (one === '.' && two === '.' && three !== '.' && x.kids[i - 1]?.text !== '.' && isOperand(x.kids[i - 1]) && isOperand(x.kids[i + 2])) return [2, { type: 'mo', text: '‥', said: [x.kids[i - 1], x.kids[i + 2]].every((k) => k.type === 'msub') ? 'dot dot' : 'to' }];
    // \mathtt{0x1F}: one number, and no product
    if (k.type === 'mn' && k.text === '0' && x.kids[i + 1]?.face === 'tt' && /^[xbo]$/i.test(x.kids[i + 1].text.normalize('NFKC'))) {
      let to = i + 2;
      while ((x.kids[to]?.type === 'mn' && /^\d+$/.test(x.kids[to].text)) || (x.kids[to]?.type === 'mi' && x.kids[to].face === 'tt' && /^[0-9a-f]+$/i.test(x.kids[to].text.normalize('NFKC')))) to++;
      if (to > i + 2) return [to - i, { type: 'mtext', text: x.kids.slice(i, to).map((y) => y.text.normalize('NFKC')).join('') }];
    }
    // a << b
    return /^[<>]$/.test(one) && one === two && one !== three ? [2, { ...k, text: one === '<' ? '≪' : '≫' }] : null;
  });
  x.kids = withKets(withAngles(pointsWithUnits(withHyphens(x.kids))));
  // p+$^3$He in words: the 3 is that of helium
  const isNucleus = (k, next) => k.type === 'msup' && k.base?.type === 'mtext' && k.script.type === 'mn' && next?.type === 'mtext' && NUCLEUS.test(next.text) && !ENDS_AS_UNIT.test(k.base.text);
  if (x.kids.some((k, i) => isNucleus(k, x.kids[i + 1]))) x.kids = x.kids.flatMap((k, i) => (isNucleus(k, x.kids[i + 1]) ? [k.base, { ...k, base: { type: 'mrow', kids: [] } }] : [k]));
  const { kids } = x;
  // \mathbf{1}\mathbf{1}^T: nobody transposes the number 11
  const ones = kids.findIndex((k) => k.type === 'msup' && k.base?.text === '𝟏𝟏' && /^[T⊤⊺′]$/.test(k.script.text || ''));
  const one = { type: 'mn', text: '𝟏' };
  if (ones >= 0) kids.splice(ones, 1, one, { ...kids[ones], base: { ...one } });
  let hasSubstance;
  const joining = joiningStatements(kids);
  const pairs = !logic && joining.size > 0 && bracketsIn(kids, (k) => signOf(k)?.text, (k) => signOf(k)?.text);
  const isLogic = (i) => {
    if (logic) return joinsInLogic(kids, i);
    if (!pairs || !joining.has(kids[i])) return false;
    let open = i - 1;
    while (open >= 0 && i - open <= WIDEST && pairs.to[open] < i) open--;
    return open < 0 || i - open > WIDEST || joinsStatements(kids, kids.slice(open + 1, Math.min(pairs.to[open], open + WIDEST)));
  };
  kids.forEach((k, i) => {
    // 13 before C: no power of what stands before it
    if (k.type === 'msup' && isNothing(k.base) && kids[i + 1]?.type === 'mi' && k.script.type === 'mn') k.script.upper = true;
    // ³D_5^{2/0}, a level of an atom
    if (k.type === 'msup' && isNothing(k.base) && k.script.type === 'mn' && kids[i + 1]?.type === 'msubsup' && /^[SPDFGHI]$/.test((kids[i + 1].base?.text || '').normalize('NFKC')) && /^\d+(?:\/\d+)?$/.test(textOf(kids[i + 1].low)) && /^\d\/\d$/.test(textOf(kids[i + 1].high))) kids[i + 1].high.upper = true;
    // δ^{18}O, how much of an isotope there is
    if (k.type === 'msup' && /^[δΔε]$/u.test((k.base?.text || '').normalize('NFKC')) && k.script.type === 'mn' && /^\d{1,3}$/.test(k.script.text) && Number(k.script.text) > 3 && (isSubstance(kids[i + 1]) || (isLetter(kids[i + 1]) && ISOTOPES.test(k.script.text + kids[i + 1].text.normalize('NFKC'))))) k.script.upper = true;
    // \mathfrak{Re} z, a word or two letters
    if (kids[i + 1]?.type === 'mi' && /^(ℜ𝔢|ℑ𝔪)$/u.test(k.text + kids[i + 1].text)) k.text += kids.splice(i + 1, 1)[0].text;
    if (k.type === 'mrow' && k.kids.length < 3 && k.kids.every((y) => y.type === 'mi') && /^(ℜ𝔢|ℑ𝔪)$/u.test(k.kids.map((y) => y.text).join(''))) kids[i] = k = { ...k.kids[0], text: k.kids.map((y) => y.text).join('') };
    if (/^(ℜ𝔢|ℑ𝔪)$/u.test(k.text || '')) Object.assign(k, { isPartOf: k.text === 'ℜ𝔢' ? 'the real part of' : 'the imaginary part of', isCalled: kids[i + 1]?.text === '(' });
    // \Re λ and \Im (z), but not a set ℜ by itself
    if (k.isPartOf && (/^(mi|mn|mfrac|msub|msup|msubsup|mover|munder|munderover|mrow|msqrt)$/.test(kids[i + 1]?.type || '') || /^[([{|∣‖∥⦀⟨∑∏∫-∳]$/.test(kids[i + 1]?.text || ''))) k.said = k.isPartOf;
    // "equals sign (" would be the sign =
    else if (/^(mi|mtext)$/.test(k.type) && /^(?:sign|sgn)$/.test(k.text.trim()) && (k.type === 'mtext' || k.upright) && /^[([{|]$/.test(kids[i + 1]?.text || '')) k.said = 'the signum of';
    else if (/^[ℜℑ]$/.test(k.text || '') && !k.isPartOf && !k.said) k.said = `fraktur capital ${k.text.normalize('NFKC')}`;
    // 20 2^{j−4}: two numbers side by side are one to the ear
    if (k.type === 'mn' && !k.said && kids[i + 1]?.type === 'msup' && [k, kids[i + 1].base].every((y) => y?.type === 'mn' && /^[\d.,]+$/.test(y.text)) && /\p{L}/u.test(textOf(kids[i + 1].script))) kids.splice(i + 1, 0, { type: 'mspace', said: 'times' });
    // 2\frac12 by itself is 2 and a half; before more it may be a product
    if (k.type === 'mn' && !k.said && /^[1-9]\d*$/.test(k.text) && kids[i + 1]?.type === 'mfrac' && kids[i + 1].bar && [kids[i + 1].top, kids[i + 1].bottom].every((y) => y?.type === 'mn' && /^\d+$/.test(y.text)) && Number(kids[i + 1].top.text) < Number(kids[i + 1].bottom.text)
      && (!kids[i - 1] || /^[,;([{=<>≤≥∼≈]$/.test(kids[i - 1].text || '') || kids[i - 1].type === 'mspace') && (!kids[i + 2] || /^[,;)\]}]$/.test(kids[i + 2].text || '') || kids[i + 2].type === 'mtext')) kids.splice(i + 1, 0, { type: 'mspace', said: 'and' });
    // two rules of a calculus side by side: what they state is no list
    if (k.type === 'mspace' && [kids[i - 1], kids[i + 1]].every(isRule)) k.said = '; next,';
    // ℙ-a.s. and dt-a.e. typed as a formula
    const [, short] = k.text === '−' && k.type === 'mo' && isOperand(kids[i - 1]) ? /^(a\.[es]\.?)$/.exec(kids.slice(i + 1, i + 5).map((y) => y.text || '?').join('').normalize('NFKC')) || [] : [];
    if (short) kids.splice(i, short.length + 1, k = { type: 'mtext', text: '-' }, { type: 'mtext', text: short });
    // (0-\text{dimensional faces}): the hyphen is typed as a minus
    if (k.text === '−' && k.type === 'mo' && isOperand(kids[i - 1]) && kids[i + 1]?.type === 'mtext' && COUNTED.test(kids[i + 1].text)) kids[i] = k = { type: 'mtext', text: '-' };
    // the knots 3_1/3_1^m: two names, and no quotient
    if (k.text === '/' && !k.said && [kids[i - 1], kids[i + 1]].every((y) => /^msub(sup)?$/.test(y?.type) && y.base?.type === 'mn' && (y.low || y.script).type === 'mn')) k.said = 'slash';
    // S(A, −) and L(− | −): the place of an argument
    if (k.text === '−' && k.type === 'mo' && isPlace(kids, i) && !isInSignature(kids, i)) k.said = 'dash';
    // |−| of what stands in the place, and the hyphen of 𝒱-Cat
    if (k.text === '−' && k.type === 'mo' && !k.said && [1, -1].every((step) => /^[|∣]$/.test(kids[i + step]?.text || '') && !isOperand(kids[i + 2 * step]) && !CLOSE.test(kids[i + 2 * step]?.text || '') && !(step > 0 && OPEN.test(kids[i + 2]?.text || '')))) k.said = 'dash';
    if (k.text === '−' && k.role === 'ord' && !k.said && [kids[i - 1], kids[i + 1]].every((y) => stem(y)?.type === 'mi') && [kids[i - 1], kids[i + 1]].some((y) => stem(y).upright && !stem(y).operator && /^\p{L}{3,}$/u.test(stem(y).text))) k.said = 'dash';
    // fit/record in the words at an arrow is no quotient
    if (k.text === '/' && [kids[i - 1], kids[i + 1]].every((y) => (y?.type === 'mtext' || (y?.type === 'mi' && y.upright && !y.operator)) && /\p{Ll}{3}$/u.test(y.text.trim())) && !kids.some((y) => /^[=≤≥<>]$/.test(y.text || ''))) k.said = 'slash';
    // \text{F1}/\text{EM} and \texttt{dev}/\texttt{test}: words set as text, but for units and in an equation
    if (k.text === '/' && !k.said && [kids[i - 1], kids[i + 1]].every((y, _, both) => (y?.type === 'mtext' || (y?.type === 'mi' && y.upright && !y.operator && both.some((k) => k?.isNumbered))) && /\p{L}[\p{L}\d@]/u.test(y.text) && !UNIT_NAMES.test(y.text.trim())) && kids[i - 2]?.type !== 'mn' && !kids.some((y) => /^[=≤≥<>≈∼]$/.test(y.text || ''))) k.said = 'slash';
    // \text{AUC}/\text{AUG} by itself names two things
    if (k.text === '/' && !k.said && kids.length === 3 && [kids[0], kids[2]].every((y) => (y.type === 'mtext' || (y.type === 'mi' && y.upright && !y.operator)) && /^\p{Lu}[\p{Lu}\d]+$/u.test(y.text.trim()))) k.said = 'slash';
    // kb/ks, two bands: one or the other
    if (k.text === '/' && !k.said && [kids[i - 1], kids[i + 1]].every((y) => y?.type === 'mi' && y.upright && !y.operator && /^[a-z]{2}$/.test(y.text)) && kids[i - 1].text !== kids[i + 1].text && [0, 1].some((n) => kids[i - 1].text[n] === kids[i + 1].text[n])) k.said = 'slash';
    // {λ_n}_{n∈ℕ} ⊂ X: "for n in N is a subset of X" would be said of N
    // Concat_{n=1}^4 x_n: what it is taken of begins behind the 4
    if (k.type === 'msubsup' && /^\p{L}{3,}$/u.test(k.base?.text || '') && k.low.kids?.some((y) => y.text === '=') && kids.slice(i + 1).find((y) => y.type !== 'mspace' && !/^[\u2061-\u2064]$/.test(y.text || '')) && !/^[.,;)\]}]$/.test(kids[i + 1].text || '')) k.isRelated = true;
    // ‖_{n=1}^4 h_n: all set behind each other, where no norm was opened
    if (k.type === 'msubsup' && /^[‖∥]$/.test(k.base?.text || '') && k.low.kids?.some((y) => y.text === '=') && !kids.slice(0, i).some((y) => /^[‖∥]$/.test(y.text || y.base?.text || '')) && kids[i + 1]) k.isRelated = k.isCounted = true;
    // a/b is told without its ends, and not where it is divided again
    if (k.type === 'mo' && k.text === '/') for (const y of [kids[i - 1], kids[i + 1]]) if (y?.type === 'mfrac' && y.bar) y.hasEnd = true;
    if (/^msub(sup)?$/.test(k.type) && kids[i + 1]?.type === 'mo' && (RELATION.test(kids[i + 1].text) || /^[→⟶⊊⊄←⟵≔]$/.test(kids[i + 1].text))) k.isRelated = true;
    // P ∈ e°: the interior of an edge
    if (/^msu(p|bsup)$/.test(k.type) && (k.script || k.high).text === '∘' && (/^[∈∉⊂⊆]$/.test(kids[i - 1]?.text || '') || /^[∈∉⊂⊆(]$/.test(kids[i + 1]?.text || ''))) (k.script || k.high).isInterior = true;
    // dd^c, where a c is no number
    if (k.type === 'msup' && k.base?.upright && /^dd?$/.test(k.base.text) && k.script.text === 'c') k.script.upper = true;
    // (∂α)^a{}_b: what a lower index follows, set apart, is an index itself
    if (k.type === 'msup' && namesOnly(k.script) && kids[i + 1]?.type === 'msub' && isNothing(kids[i + 1].base) && namesOnly(kids[i + 1].script)) k.script.upper = true;
    // nor 16 in 12C(α,γ)16O
    if (k.type === 'msup' && k.script.type === 'mn' && kids[i + 1]?.upright && isSubstance(kids[i + 1]) && endsPair(kids, i)) k.script.upper = true;
    // a product of its own, α ∧^{BV} β
    // 22–25, a dash typed as text: nobody reckons with one
    if (k.type === 'mtext' && /^\s*[–-]\s*$/.test(k.text) && (valueOf(kids[i - 1]) < valueOf(kids[i + 1]) || isSpanOfUnit(kids, i))) kids[i] = k = { type: 'mo', text: '–', said: 'to', called: 'to' };
    // a\text{-}b: no voice says a bare hyphen
    else if (k.type === 'mtext' && /^\s*[–-]\s*$/.test(k.text) && !k.said && [kids[i - 1], kids[i + 1]].every((y) => y && y.type !== 'mtext' && y.type !== 'mspace' && (y.type !== 'mo' || /^[()]$/.test(y.text)))) k.said = 'dash';
    // −^♭ and −_+ for what they are given: a minus has no index
    if (/^m(sub|sup|subsup)$/.test(k.type) && k.base?.type === 'mo' && /^[−-]$/.test(k.base.text) && !k.base.said && !(isOperand(kids[i - 1]) && startsOperand(kids[i + 1]))) k.base.said = k.base.called = 'dash';
    if (/^m(sub|sup|subsup)$/.test(k.type) && i && JOINS.test(k.base?.text) && !isLogic(i)) { k.base.said = k.base.called = k.base.text === '∧' ? 'wedge' : 'vee'; if (k.type === 'msup') k.script.upper = true; }
    // ⋀ of forms or of the parts of a lattice joins no statements
    const big = /^m(sub|sup|subsup|under|over|underover)$/.test(k.type) ? k.base : k;
    if (/^[⋀⋁]$/.test(big?.text || '') && ((k.type === 'msup' && k.script.type !== 'mrow') || (!kids.some((y) => y.type === 'mo' && /^[¬∀∃⊢⊨⊤⇒⇔⇐⟹⟸⟺]$/.test(y.text)) && !holdsStatement(kids, i + 1) && !(logic && k !== big && isOfStatements(kids, i + 1))))) { big.said = big.called = big.text === '⋀' ? 'big wedge' : 'big vee'; if (k.type === 'msup') k.script.upper = true; }
    // \cap_{j=2}^m D_j typed small, with nothing before it: over all j, as the large one; the first − of − ⊗_X − is the place of something
    if (/^m(sub|subsup)$/.test(k.type) && LARGE[k.base?.text] && !isOperand(kids[i - 1]) && !/^[−·⋅-]$/.test(kids[i - 1]?.text || '') && startsOperand(kids[i + 1])) k.base = { ...k.base, text: LARGE[k.base.text], said: undefined };
    // m_1 · … · m_n: "dot dot dot dot dot" is no product
    if (/^[·⋅]$/.test(k.text || '') && [kids[i - 1], kids[i + 1]].some((y) => /^[⋯…]$/.test(y?.text || ''))) k.said = 'times';
    // 3 · 4^{k−1}: "3 dot 4" would be a decimal; of 3 · 4 nobody can tell whether it is one
    if (/^[·⋅]$/.test(k.text || '') && kids[i - 1]?.type === 'mn' && kids[i + 1]?.type === 'msup' && kids[i + 1].base?.type === 'mn') k.said = 'times';
    // n!^{10} and (2n)!²: what has a script behind an operand is a factorial all the same
    if (/^m(sub|sup|subsup)$/.test(k.type) && k.base?.text === '!' && isOperand(kids[i - 1])) k.base.called = 'factorial';
    if (k.type !== 'mo') return;
    const between = isOperand(kids[i - 1]) && startsOperand(kids[i + 1]);
    if (k.text === '⊥' && !between && kids.length > 1) k.said = k.called || 'bottom';
    // an object of a small category, a knot of a diagram
    else if (k.text === '∘' && kids[i - 1]?.said === 'dash' && startsOperand(kids[i + 1])) k.said = 'composed with';
    else if (k.text === '∘' && ![kids[i - 1], kids[i + 1]].every((y, n) => /^[⋯…]$/.test(y?.text || '') || (n ? startsOperand(y) : isOperand(y)))) k.said = 'circle';
    // k = 1/2/3 and δ = +2/−2 name what there is to choose from
    // a split of 80/20 is no quotient
    else if (k.text === '/' && kids[i - 1]?.type === 'mn' && kids[i + 1]?.type === 'mn' && Number(kids[i - 1].text) + Number(kids[i + 1].text) === 100) k.said = 'slash';
    // 5/10 by itself, two settings: a fraction would be 1/2
    else if (k.text === '/' && !k.said && kids.length === 3 && [kids[0], kids[2]].every((y) => y.type === 'mn' && /^[1-9]\d{0,3}$/.test(y.text)) && haveDivisor(Number(kids[0].text), Number(kids[2].text))) k.said = 'slash';
    // t[s/x] puts s in the place of x
    else if (k.text === '/' && kids[i - 2]?.text === '[' && (kids[i + 2]?.base || kids[i + 2])?.text === ']' && isLetter(kids[i - 1]) && isLetter(kids[i + 1]) && isOperand(kids[i - 3]) && kids[i - 3].type !== 'mtext') k.said = 'slash';
    // 4.25/3.75 and 64/512 may be two values as well as a quotient, and [010]/[001] are two directions
    else if (k.text === '/' && [kids[i - 1], kids[i + 1]].every((y) => y?.type === 'mn' && /^\d{2,}$|\./.test(y.text))) k.said = 'slash';
    else if (k.text === '/' && !k.said && kids[i - 1]?.text === ']' && kids[i + 1]?.text === '[') k.said = 'slash';
    else if (k.text === '/' && (!isOperand(kids[i - 1]) || [i - 2, i + 2].some((n) => kids[n]?.text === '/') || /^[−+±]$/.test(kids[i + 1]?.text || ''))) k.said = 'slash';
    else if (k.text === '⇌' && (hasSubstance ??= holdsSubstance(kids))) k.said = 'in equilibrium with';
    // f ∈ [5−25]: nothing is in a bracket of one number
    else if (/^[−-]$/.test(k.text) && !k.said && kids[i - 3]?.text === '∈' && kids[i - 2].text === '[' && (kids[i + 2]?.base || kids[i + 2])?.text === ']' && valueOf(kids[i - 1]) < valueOf(kids[i + 1])) k.said = 'to';
    // the place of an argument
    else if (/^[·⋅∙]$/.test(k.text) && !between && k.said !== 'times') k.said = ALONE[k.text];
    // A | !ψ of a grammar, but |G|!
    else if (k.text === '!' && !k.said && !isOperand(kids[i - 1]) && (!/^[!|∣‖⌋⌉]$/.test(kids[i - 1]?.text || '') || (/^[|∣]$/.test(kids[i - 1].text) && startsOperand(kids[i + 1]) && kids.slice(0, i).filter((y) => /^[|∣]$/.test(y.text || '')).length % 2))) k.said = PUNCTUATION[k.text];
    // f ∗ g, and z^∗ g: only the second has a star
    // and in f ∗ g ∗ … ∗ h all are the same
    else if (k.text === '∗' && (between || (isOperand(kids[i - 1]) && /^[|∣‖∥⦀]$/.test(kids[i + 1]?.text || '') && kids.slice(Math.max(0, i - WIDEST), i).filter((y) => signOf(y)?.text === kids[i + 1].text).length % 2 === 0) || [[i - 1, i + 1], [i + 1, i - 1]].some(([dots, other]) => /^[⋯…]$/.test(kids[dots]?.text || '') && (other < i ? isOperand(kids[other]) : startsOperand(kids[other]))))) k.said = 'asterisk';
    // a ≈ 19% reduction
    else if (k.text === '≈' && !i && !before && !k.isBehind && isNumber(kids[/^[±−-]$/.test(kids[1]?.text) ? 2 : 1])) k.said = 'approximately';
    else if (k.text === '∼') k.said = ((!i || RELATION.test(kids[i - 1].text)) && isNumber(kids[/^[±−×-]$/.test(kids[i + 1]?.text) ? i + 2 : i + 1]) && !(k.isBehind && kids[i + 1].text === '0') ? 'about' : similar(kids, i)) || k.said; // nothing is about 0: φψ &∼ 0 leaves out what is regular
    // F ∧ F and a ∧ b are no statements, nor is the maximum u ∨ v
    else if (JOINS.test(k.text) && !isLogic(i)) k.said = k.text === '∧' ? 'wedge' : 'vee';
  });
  // 3 μm is no product of a length and a number, nor are 40 μW/μm² and 3 W/μm
  // 10 min^{-1}
  kids.forEach((k, i) => {
    if (k.type !== 'msup' || k.said || !/^min$/.test(k.base?.text || '') || !k.base.upright || !/^[−-]1$/.test(textOf(k.script))) return;
    const last = kids[i - 1]?.type === 'mspace' ? kids[i - 2] : kids[i - 1];
    if (!last || isNumber(last) || last.type === 'mtext' || (stem(last)?.type === 'mi' && stem(last).upright && !stem(last).operator)) k.said = 'per minute';
  });
  // {\rm{\mu s}}, a group of its own
  kids.forEach((k, i) => {
    if (k.type !== 'mrow' || k.fenced) return;
    const [mu, unit, more] = k.kids.filter((y) => y.type !== 'mspace');
    if (!more && mu?.type === 'mi' && /^[μµ]$/.test(mu.text) && unit?.type === 'mi' && unit.upright && /^(m|s|g|A|V|W|L|l|J|F|Pa|Hz)$/.test(unit.text)) kids[i] = { type: 'mi', text: `µ${unit.text}`, upright: true };
  });
  for (let i = 1; i < kids.length - 1; i++) {
    if (kids[i].type !== 'mi' || !/^[μµ]$/.test(kids[i].text)) continue;
    const before = (k) => lastBefore(kids, k, (y) => y.type !== 'mspace');
    const [number, unit] = [before(i), kids.slice(i + 1, i + 3).find((k) => k.type !== 'mspace')];
    const letter = /^m(sub|sup|subsup)$/.test(unit?.type) ? unit.base : unit;
    // √(2μgΔd): friction times gravity times a length
    const next = unit && kids.slice(kids.indexOf(unit, i) + 1, i + 6).find((k) => k.type !== 'mspace');
    const isFactor = /^m(i|sub|sup|subsup)$/.test(next?.type) && !/^(m|s|g|A|V|W|K|L|l|cm|mm|kg|mol|h|min|d|yr|Hz|Pa)$/.test(stem(next)?.text || '') && !((stem(next)?.upright || stem(next)?.type === 'mtext') && /^\s*(?:[kMG]?pc|beam|sr|arcmin|arcsec|deg|bar|[kMGTm]?eV|[kMG]Hz|[numk]m)\s*$/.test(stem(next)?.text || ''));
    if (isFactor) continue;
    const isBehindUnit = /^[/·⋅]$/.test(kids[number]?.text || '') && isUnit(kids[before(number)]) && kids[before(number)].text !== '%';
    // (0-250) μs
    const isBehindSpan = kids[number]?.text === ')' && kids[number - 1]?.type === 'mn' && kids.slice(0, number).findLast((k) => /^[([]$/.test(k.text || '') || !(k.type === 'mn' || k.type === 'mspace' || /^[−–-]$/.test(k.text || '')))?.text === '(';
    if ((isNumber(kids[number]) || isBehindUnit || isBehindSpan) && ((letter?.type === 'mi' && letter.upright) || letter?.type === 'mtext') && /^\s*(m|s|g|A|V|W|K|G|T|J|F|L|Jy|Pa|Hz|rad|as|mol|eV)\s*$/.test(letter.text)) {
      const whole = { type: 'mi', text: `µ${letter.text.trim()}`, upright: true };
      kids.splice(i, kids.indexOf(unit) - i + 1, letter === unit ? whole : { ...unit, base: whole });
    }
  }
  // nothing else than a jansky is called so, whatever number stands before the formula: μ\text{Jy beam}^{−1}
  for (let i = 0; i + 1 < kids.length; i++) {
    if (kids[i].type !== 'mi' || !/^[μµ]$/.test(kids[i].text)) continue;
    const letter = stem(kids[i + 1]);
    if (!(letter?.type === 'mtext' || (letter?.type === 'mi' && letter.upright)) || !/^\s*Jy(?:\s+[a-z]+)?\s*$/.test(letter.text)) continue;
    const more = letter.text.trim().slice(2).trim();
    if (more) { letter.text = more; kids.splice(i, 1, { type: 'mi', text: 'µJy', upright: true }); } else { letter.text = 'µJy'; kids.splice(i, 1); }
  }
  // 300 K, 2 × 10² K and 3 μG: the letter of a unit is no quantity
  kids.forEach((k, i) => {
    if (!(k.type === 'mtext' || (k.type === 'mi' && k.upright)) || !/^\s*[ABFGHJKMNTVW]\s*$/.test(k.text)) return;
    // 16.8M parameters and 7B tokens, but no 2M x of an upright matrix
    if (/[BM]/.test(k.text) && startsOperand(kids.slice(i + 1).find((y) => y.type !== 'mspace' && y.type !== 'mtext'))) return;
    let at = i - 1;
    while (at >= 0 && (kids[at].type === 'mspace' || /^[μµ]$/.test(kids[at].text || ''))) at--;
    // 2 J(𝐅) is a function twice
    // 2 N𝔟, the norm of an ideal
    if (isNumber(kids[at]) && !(kids[i + 1]?.text === '(' && k.isNoUnit) && !/^[\u{1d504}-\u{1d537}ℭℌℑℜℨ]$/u.test(stem(kids[i + 1])?.text || '')) k.isUnit = true;
  });
  // 2.6 \mathrm{N/mm}
  kids.forEach((k, i) => {
    if (k.type !== 'mrow' || k.kids.length < 3 || !k.kids.some((y) => /^[/·⋅]$/.test(y.text || '')) || !k.kids.every((y) => y.type === 'mspace' || /^[/·⋅]$/.test(y.text || '') || (stem(y)?.type === 'mi' && stem(y).upright && !stem(y).operator)) || !isNumber(kids.slice(0, i).findLast((y) => y.type !== 'mspace'))) return;
    for (const y of k.kids) if (/^[ACFGHJKNTVW]$/.test(stem(y)?.text || '')) stem(y).isUnit = true;
  });
  const groups = [{ open, from: 0, before: open ? before : undefined }];
  let isIndependent = false;
  let lastBar = -1;
  kids.forEach((k, i) => {
    if (isBar(k)) lastBar = i;
    const behind = i ? kids[i - 1] : before;
    const isInside = k.type === 'mrow' && !k.fenced && behind?.type === 'mo' && ['()', '[]', '{}'].includes(behind.text + signOf(kids[i + 1] || {})?.text);
    if (k.type !== 'mo') interpret(k, isInside ? kids[i - 2] : behind, isInside ? behind.text : null);
    const sign = signOf(k)?.text;
    if (!sign) return;
    if (/^⫫\u0338?$/.test(sign)) isIndependent = true;
    if (OPEN.test(sign)) groups.push({ open: sign, from: i + 1, before: behind });
    else if (CLOSE.test(sign)) {
      // a ket begins with a bar, not with its bracket
      if (sign === '⟩' && groups.at(-1).open !== '⟨') {
        if (lastBar >= groups.at(-1).from) { kids[lastBar].said = 'vertical bar'; return; }
      }
      const group = groups.length > 1 ? groups.pop() : null;
      if (groups.length > DEEPEST) return;
      if (group) readBars(kids, group.from, i, group);
      if (group && ['()', '[]'].includes(group.open + sign)) readPair(kids, group.from, i, group.before);
      if (group?.open + sign === '{}' && isOperand(group.before) && group.before.type !== 'mtext') kids[group.from - 1].noSet = true;
      // d/ds{…}: what is differentiated
      if (group?.open + sign === '{}' && group.before?.type === 'mfrac' && /^[d∂]$/.test((stem(group.before.top?.type === 'mrow' ? group.before.top.kids[0] : group.before.top)?.text || '').normalize('NFKC'))) kids[group.from - 1].plainly = true;
    }
  });
  // what no bracket closes: ⟨x|
  for (const group of groups.slice(0, DEEPEST)) readBars(kids, group.from, kids.length, group);
  // X ⫫ Y | Z
  if (isIndependent) for (const k of kids) if (isBar(k) && !k.pair && !k.fence) k.said = 'given';
  return x;
}

/** \left.\frac{a}{b}\right|_0^1: what stands at the bar belongs to it, and is no power of the fraction. */
function freeBars(x) {
  if (!x) return;
  const kids = /^msub(sup)?$/.test(x.type) && x.base?.type === 'mrow' ? x.base.kids : [];
  const bars = kids.filter((k) => k?.type === 'mo' && /^[|∣]$/.test(k.text));
  if (kids.length > 1 && bars.length === 1 && bars[0] === kids.at(-1)) {
    const { type, script, low, high } = x;
    for (const key of ['base', 'script', 'low', 'high']) delete x[key];
    Object.assign(x, { type: 'mrow', kids: [...kids.slice(0, -1), { type, base: { type: 'mo', text: bars[0].text }, ...(type === 'msub' ? { script } : { low, high }) }] });
  }
  partsOf(x).forEach(freeBars);
}

/** Ω^{log r} and Ω^{μ(z)} beside each other: where one script of a letter is a name, what looks like the value of a function is one as well. */
function tellSisters(root) {
  const byLetter = new Map();
  const visit = (x) => {
    const high = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
    if (high?.type === 'mrow' && isLetter(stem(x.base))) {
      const name = `${stem(x.base).text} ${textOf(x.low || x.base.script)}`;
      if (!byLetter.has(name)) byLetter.set(name, []);
      byLetter.get(name).push(high);
    }
    partsOf(x).forEach(visit);
  };
  visit(root);
  const isValue = (x) => x.kids.length === 4 && isLetter(x.kids[0]) && x.kids[1].text === '(' && isLetter(x.kids[2]) && x.kids[3].text === ')';
  for (const scripts of byLetter.values()) if (scripts.some((x) => x.upper && x.kids.some((k) => isFunction(k) || k.type === 'mtext'))) for (const x of scripts) if (isValue(x)) x.upper = true;
}

/** Gives primes to the letter they follow: r'^2 is the square of r′, and r'^{ℓ+1} its power; and tells a mark and a power in one script. */
function partPrimes(x) {
  if (!x) return;
  partMark(x);
  const above = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
  const primes = above?.type === 'mrow' ? above.kids.findIndex((k) => !/^[′″‴]+$/.test(k.text || '')) : 0;
  if (primes > 0 && !isNothing(x.base)) {
    const prime = primes > 1 ? { ...above, kids: above.kids.slice(0, primes) } : above.kids[0];
    const rest = above.kids.slice(primes);
    // readScripts() has told the T of K'^T together with the prime
    if (rest.length === 1 && /transpose$/.test(above.mark || '')) rest[0].mark = 'transpose';
    x.base = x.type === 'msup' ? { type: 'msup', base: x.base, script: prime } : { type: 'msubsup', base: x.base, low: x.low, high: prime };
    Object.assign(x, { type: 'msup', script: rest.length > 1 ? { ...above, kids: rest } : rest[0], low: undefined, high: undefined });
  }
  partTranspose(x);
  partInverse(x);
  partsOf(x).forEach(partPrimes);
}

/** Tells the ⊤ beside another sign in one script: A^{-⊤} is the inverse transpose, and W^{*⊤} and x^{(t)⊤} are what stands before it, transposed. */
function partTranspose(x) {
  const above = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
  const isTop = (k) => k?.type === 'mo' && /^[⊤⊺]$/.test(k.text);
  if (above?.type !== 'mrow' || above.kids.length < 2 || isNothing(x.base) || above.kids.filter(isTop).length !== 1 || above.kids.some((k) => k.text === ',')) return;
  const { kids } = above;
  if (kids.length === 2 && isTop(kids[1]) && /^[−-]$/.test(kids[0].text || '')) { above.mark = 'inverse transpose'; return; }
  const parts = isTop(kids.at(-1)) ? [kids.slice(0, -1), kids.slice(-1)] : isTop(kids[0]) ? [kids.slice(0, 1), kids.slice(1)] : null;
  if (!parts) return;
  const [inner, outer] = parts.map((l) => (l.length > 1 ? { ...above, kids: l } : l[0]));
  x.base = x.type === 'msup' ? { type: 'msup', base: x.base, script: inner } : { type: 'msubsup', base: x.base, low: x.low, high: inner };
  Object.assign(x, { type: 'msup', script: outer, low: undefined, high: undefined });
}

/** Σ^{(s)-1}: the inverse of the s-th Σ, and no power s − 1. */
function partInverse(x) {
  const above = x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null;
  if (above?.type !== 'mrow' || above.kids.length !== 5 || isNothing(x.base)) return;
  const [open, name, close, minus, one] = above.kids;
  if (open.text !== '(' || close.text !== ')' || !/^[−-]$/.test(minus.text || '') || one.text !== '1' || !(name.type === 'mi' && /^\p{L}$/u.test(name.text))) return;
  const [inner, outer] = [[open, name, close], [minus, one]].map((kids) => ({ ...above, kids }));
  x.base = x.type === 'msup' ? { type: 'msup', base: x.base, script: inner } : { type: 'msubsup', base: x.base, low: x.low, high: inner };
  Object.assign(x, { type: 'msup', script: outer, low: undefined, high: undefined });
}

const IN_BOLD = /^[\u{1d400}-\u{1d433}\u{1d468}-\u{1d49b}\u{1d5d4}-\u{1d607}\u{1d63c}-\u{1d66f}\u{1d6a8}-\u{1d6e1}\u{1d71c}-\u{1d7c9}\u{1d7ce}-\u{1d7d7}\u{1d7ec}-\u{1d7f5}]/u;
/** The number at a bold letter or number is bold with it, as in \mathbf{R^2} or \bm{a_1}: no other than R² and a₁, so its face is only a look. */
function takeBoldAsLook(x) {
  if (!x) return;
  if (/^m(sub|sup|subsup)$/.test(x.type) && IN_BOLD.test(stem(x.base)?.text || '')) {
    for (const k of [x.script, x.low, x.high]) if (k?.type === 'mn' && IN_BOLD.test(k.text)) Object.assign(k, { text: k.text.normalize('NFKC'), isBold: true });
  }
  partsOf(x).forEach(takeBoldAsLook);
}

/** What a number and a hyphen go before: 4th, 0-dimensional, 1-Lipschitz. */
const COUNTED = /^(?:th|st|nd|rd|dimensional|codimensional|Lipschitz|fold|valued|ary|tuples?|forms?|cells?|chains?|cycles?|cochains?|cocycles?|skeleton|simplex|simplices|manifolds?|spheres?|connected|regular|colou?rable|partite|uniform|sparse|sided|torsion|adic|linear|homogeneous|categor(?:y|ies)|morphisms?|functors?|faces?|planes?|steps?|norms?|prog|progressively|measurable|adapted|predictable|optional|complete|almost|integrable|fractional|stable|invariant|equivariant|martingales?|a\.\s?[es]\.)(?![\p{L}])/u;

const isFree = (cell) => !cell || cell.type === 'mspace' || (cell.type === 'mtext' && !cell.text.trim()) || (cell.type === 'mrow' && cell.kids.every(isFree));

/** \mathbb{C}\mathrm{ov}: a name with its first letter in another face, which MathCAT takes for the set. */
const NAME_ENDS = { ℂ: /^(ov|orr)$/, '𝕍': /^ar$/, ℙ: /^(r|rob)$/, '𝔼': /^(xp|nt)$/ };
function joinInitials(kids) {
  for (let i = 1; i < kids.length; i++) {
    const [first, rest] = [kids[i - 1], kids[i]];
    if (first.type !== 'mi' || !NAME_ENDS[first.text]?.test(rest.text || '') || !(rest.type === 'mtext' || (rest.type === 'mi' && rest.upright))) continue;
    kids.splice(i - 1, 2, { type: 'mi', text: first.text + rest.text, upright: true, said: `blackboard ${first.text.normalize('NFKC')}${rest.text}` });
  }
}

/** \overset{q}{Q \longrightarrow} P: typed over both, q belongs to the arrow. */
const arrowIn = (x) => {
  const held = /^m(over|under|underover)$/.test(x.type) && !x.accent && x.base?.type === 'mrow' && !x.base.fenced && x.base.kids.length > 1 ? x.base.kids : null;
  return held?.at(-1).type === 'mo' && /^[→←↔⟶⟵⟷⇒⟹↦⟼↪↠]$/.test(held.at(-1).text) ? held : null;
};

/** \\begin{array}{c} lim \\\\ \\longrightarrow \\\\ n>0 \\end{array}: a limit set by hand is the one of \\varinjlim. */
function asLimit({ rows }) {
  if (rows.length < 2 || rows.length > 3 || rows.some((r) => r.length !== 1)) return null;
  const inCell = (x) => { const kids = x?.type === 'mrow' ? x.kids.filter((k) => !isFree(k)) : [x]; return kids.length === 1 ? kids[0] : { type: 'mrow', kids }; };
  const [name, ...more] = rows.map(([x]) => inCell(x));
  const arrow = more.length > 1 || /^[→⟶←⟵]$/.test(more[0]?.text || '') ? more.shift() : null;
  if (!/^(ho)?(co)?lim$/.test(name?.text?.trim() || '') || (arrow && !/^[→⟶←⟵]$/.test(arrow.text || ''))) return null;
  const limit = { ...name, type: 'mi', text: name.text.trim(), upright: true };
  // the arrow at a colim says what its name does
  const base = arrow && limit.text === 'lim' ? { type: 'munder', base: limit, script: { ...arrow, accent: true } } : limit;
  return more.length ? { type: 'munder', base, script: more[0] } : base;
}

/** {\\sum_a}' has its prime at the sum, as \\sum_a' has; behind "over a" it would be that of a or of what is summed. */
function primeSums(kids) {
  const isPrime = (x) => x?.type === 'mo' && /^[′″]$/.test(x.text);
  const sumIn = (x) => (x?.type === 'mrow' && !x.fenced && x.kids.length === 1 ? sumIn(x.kids[0]) : /^m(sub|under)$/.test(x?.type) && /^[∑∏]$/.test(x.base?.text || '') ? x : null);
  const primed = (x, high) => ({ type: x.type === 'munder' ? 'munderover' : 'msubsup', base: x.base, low: x.script, high });
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i];
    if (k?.type !== 'msup' || !isPrime(k.script)) continue;
    if (sumIn(k.base)) kids[i] = primed(sumIn(k.base), k.script);
    else if (k.base?.type === 'mrow' && !k.base.kids.length && sumIn(kids[i - 1])) kids.splice(--i, 2, primed(sumIn(kids[i]), k.script));
  }
}

/**
 * L_0{_y}: the index hangs on what stands before it. With a base of nothing it
 * is heard as one before what follows, as the 2 of {}_2F is.
 */
function joinEmptyScripts(kids) {
  for (let i = 1; i < kids.length; i++) {
    const [before, x] = [kids[i - 1], kids[i]];
    if (x?.type !== 'msub' || !isNothing(x.base) || x.said || before?.type !== 'msub' || isNothing(before.base) || before.said || before.base.type !== 'mi') continue;
    const next = kids[i + 1]?.type === 'mspace' ? kids[i + 2] : kids[i + 1];
    if (next && next.type !== 'mo') continue;
    kids.splice(--i, 2, { ...x, base: before });
  }
}

/** 15cm \\times 15cm: a size, and no product of 15, c and m. */
function joinSizes(kids) {
  const isLength = (i) => kids[i]?.type === 'mn' && kids[i + 1]?.type === 'mi' && kids[i + 2]?.text === 'm' && kids[i + 2].type === 'mi' && /^[cmkn]$/.test(kids[i + 1].text);
  for (let i = 0; i < kids.length; i++) {
    if (!isLength(i) || kids[i + 3]?.text !== '×' || !isLength(i + 4) || kids[i + 5].text !== kids[i + 1].text || (kids[i + 7] && kids[i + 7].type !== 'mspace' && !/^[,.;×)]$/.test(kids[i + 7].text || ''))) continue;
    for (const at of [i + 5, i + 1]) kids.splice(at, 2, { type: 'mi', text: `${kids[at].text}m`, upright: true });
  }
}

/** (III'): the prime hangs on the last I alone, and II with an I′ behind it is no number. */
function joinRoman(kids) {
  // $(ii)$, the number of an item, and no i times i
  const typed = kids.length > 3 && kids[0]?.text === '(' && kids.at(-1)?.text === ')' ? kids.slice(1, -1) : [];
  // I(ξ) + II(ξ) + III(ξ), the parts of a sum: nobody writes the square of an I so
  for (let i = 0; i + 1 < kids.length; i++) {
    if (kids[i]?.type !== 'mi' || kids[i].text.normalize('NFKC') !== 'I') continue;
    let to = i + 1;
    while (kids[to]?.type === 'mi' && kids[to].text.normalize('NFKC') === 'I') to++;
    if (to - i > 1 && to - i < 4 && kids[to]?.text === '(' && (!i || kids[i - 1]?.type === 'mo' || kids[i - 1]?.type === 'mspace')) kids.splice(i, to - i, { type: 'mi', text: 'I'.repeat(to - i), upright: true });
  }
  const number = typed.map((k) => (k.type === 'mi' ? k.text.normalize('NFKC') : ' ')).join('');
  if (typed.length > 1 && /^(?:i{2,3}|iv|vi{2,3})$/.test(number)) kids.splice(1, typed.length, { type: 'mi', text: number, upright: true });
  for (let i = 0; i + 1 < kids.length; i++) {
    const [one, other] = [kids[i], kids[i + 1]];
    if (one?.type === 'mi' && one.upright && /^[IVX]+$/.test(one.text) && other?.type === 'msup' && other.base?.type === 'mi' && other.base.upright && /^[IVX]$/.test(other.base.text) && /^[′″]$/.test(other.script?.text || '')) kids.splice(i, 2, { ...other, base: { ...one, text: one.text + other.base.text } });
  }
}

/** Boxes a_1 over b_1 and a_2 over b_2 side by side, each an array of its own: they are the columns of one. */
function joinColumns(kids) {
  // rules of inference side by side hold statements, and are told one after the other
  const isEntry = (c) => { const own = c?.type === 'mrow' ? c.kids.filter((k) => k.type !== 'mspace') : [c]; return own.length === 1 && (/^(mi|mn)$/.test(stem(own[0])?.type) || /^[⋯…]$/.test(own[0]?.text || '')); };
  const isColumn = (x) => x?.type === 'mtable' && !x.lines && x.rows.length > 1 && x.rows.every((r) => r.length === 1 && isEntry(r[0]));
  for (let i = 0; i < kids.length; i++) {
    if (!isColumn(kids[i])) continue;
    let end = i;
    for (let n = i + 1; n < kids.length && (kids[n]?.type === 'mspace' || (isColumn(kids[n]) && kids[n].rows.length === kids[i].rows.length)); n++) if (isColumn(kids[n])) end = n;
    if (end === i) continue;
    const all = kids.slice(i, end + 1).filter(isColumn);
    kids.splice(i, end - i + 1, { ...kids[i], rows: kids[i].rows.map((_, r) => all.map((x) => x.rows[r][0])) });
  }
}

/** (B~~C): the blocks of a row, set apart by hand, are no factors; neither a sign nor a comma stands among them. */
function partBlocks(kids) {
  for (let i = 1; i < kids.length - 1; i++) {
    if (!/^[([]$/.test(kids[i - 1].text || '') || !kids[i].partedBehind) continue;
    let to = i;
    while (/^(mi|mn|msub|msup|msubsup|mover)$/.test(kids[to]?.type || '') && kids[to].base?.type !== 'mo') to++;
    if (to - i < 2 || !/^[)\]]$/.test(kids[to]?.text || kids[to]?.base?.text || '') || !kids.slice(i, to - 1).every((k) => k.partedBehind) || isLetter(kids[i - 2])) continue;
    Object.assign(kids[i - 1], { fence: true });
    Object.assign(kids[to].base || kids[to], { fence: true });
    kids.splice(i, to - i, { type: 'mtable', rows: [kids.slice(i, to)] });
  }
}

/** Leaves the `kept` rows in a table, with the lines between them. */
function keepRows(table, kept) {
  const lines = table.rowLines?.map((n) => table.rows.slice(0, n + 1).filter((r) => kept.includes(r)).length - 1);
  if (lines) table.rowLines = [...new Set(lines)].filter((n) => n >= 0 && n < kept.length - 1);
  if (!table.rowLines?.length) delete table.rowLines;
  table.rows = kept;
}

/**
 * Mends what is typed otherwise than meant, wherever it stands. Rows of a table
 * in which nothing stands go, as authors type \\ & \\ for more room between
 * two; a matrix keeps them.
 */
function mendTyped(x, isMatrix = false) {
  // d\,{}^{2n}x: the number of variables belongs to the d, and to no letter behind it; ^{3}H is an isotope, and d ᵗx a transpose
  (x.kids || []).forEach((k, i) => {
    if (k.type !== 'msup' || !isNothing(k.base) || k.script?.type === 'mo' || /^(?:[tT]|\d{2,})$/.test(textOf(k.script).normalize('NFKC'))) return;
    let at = i - 1;
    while (x.kids[at]?.type === 'mspace') at--;
    if (x.kids[at]?.type !== 'mi' || x.kids[at].text.normalize('NFKC') !== 'd' || !isLetter(stem(x.kids.slice(i + 1).find((y) => y.type !== 'mspace')))) return;
    // 5d\,^2D_{5/2}, the term of an electron: of two states it has the number
    const term = x.kids.slice(i + 1).find((y) => y.type !== 'mspace');
    if (x.kids[at - 1]?.type === 'mn' && /^m(?:sub|subsup)$/.test(term.type) && /^[SPDFGH]$/.test(term.base?.text?.normalize('NFKC') || '') && /^\d+\/2$/.test(textOf(term.script || term.low))) return;
    k.base = x.kids[at];
    x.kids[at] = { type: 'mrow', kids: [] };
  });
  // \textbf{[}A, B\textbf{]}: brackets typed as text, which no voice says
  const typedIn = (is) => (x.kids || []).filter((k) => k.type === 'mtext' && !k.said && is.test(k.text));
  const [opening, closing] = [typedIn(/^\s*[([{⟨]\s*$/), typedIn(/^\s*[)\]}⟩]\s*$/)];
  // (1) and (R) are names, whose brackets are a pause
  const isName = opening.length === 1 && opening[0].text.trim() === '(' && x.kids.slice(x.kids.indexOf(opening[0]) + 1, x.kids.indexOf(closing[0])).filter((k) => k.type !== 'mspace').length < 2;
  if (opening.length && opening.length === closing.length && !isName) for (const k of [...opening, ...closing]) Object.assign(k, { type: 'mo', text: k.text.trim(), role: opening.includes(k) ? 'open' : 'close' });
  // the (h) of Ψ_{e(h)}(z): with its brackets said, one hears where the index ends
  const index = x.type === 'msub' ? x.script : x.type === 'msubsup' ? x.low : null;
  const [letter, open, , close] = index?.type === 'mrow' ? index.kids : [];
  if (index?.kids?.length === 4 && isLetter(letter) && open.text === '(' && close.text === ')') open.plainly = true;
  if (x.type === 'mtable' && !isMatrix && x.rows.length > 1) {
    const rows = x.rows.filter((r) => !r.every(isFree));
    if (rows.length && rows.length < x.rows.length) keepRows(x, rows);
    // an "if" of the cases typed without \text: letters, no product
    for (const r of x.rows) for (const cell of r.slice(1)) {
      const kids = cell?.type === 'mrow' ? cell.kids : [];
      const [word] = /^(otherwise|else|if)/.exec(kids.slice(0, 9).map((k) => (k.type === 'mi' && [...k.text].length === 1 ? k.text.normalize('NFKC') : ' ')).join('')) || [];
      if (word) kids.splice(0, word.length, { type: 'mtext', text: `${word} ` });
    }
  }
  for (const key of BASES) if (x[key]) mendTyped(x[key]);
  if (x.rows) for (const row of x.rows) for (const cell of row) if (cell) mendTyped(cell);
  const { kids } = x;
  if (!kids) return;
  for (let i = 0; i < kids.length; i++) if (kids[i] && kids[i].type !== 'mo') mendTyped(kids[i], !!kids[i - 1]?.fence && !!kids[i + 1]?.fence);
  joinInitials(kids);
  partBlocks(kids);
  joinSizes(kids);
  joinRoman(kids);
  joinColumns(kids);
  primeSums(kids);
  joinEmptyScripts(kids);
  // \\le‑0.15 with the hyphen that never breaks: a screen reader keeps a hyphen to itself
  kids.forEach((k, i) => { if (/^(mtext|mo)$/.test(k?.type) && /^[-\u2010\u2011]$/.test((k.text || '').trim()) && kids[i + 1]?.type === 'mn' && /^[=<>≤≥⩽⩾≈∼([,]$/.test(kids[i - 1]?.text || '')) kids[i] = { type: 'mo', text: '−', role: 'ord' }; });
  kids.forEach((k, i) => { if (k?.type === 'mtable') kids[i] = asLimit(k) || k; });
  if (kids.some(arrowIn)) x.kids = kids.flatMap((k) => { const held = arrowIn(k); return held ? [...held.slice(0, -1), { ...k, base: held.at(-1) }] : [k]; });
}

/** 0.1\overline{6} is no 0.1 and a class of 6: the digits under the bar come again and again. */
function tellRepeating(x) {
  if (!x) return;
  (x.kids || []).forEach((k, i, kids) => {
    if (k.type !== 'mover' || !k.accent || k.base?.type !== 'mn' || !/^\d+$/.test(k.base.text) || !/^[¯\u0304\u0305‾]$/.test(k.script?.text || '')) return;
    const [number, point] = kids[i - 1]?.text === '.' ? [kids[i - 2], kids[i - 1]] : [kids[i - 1], null];
    if (number?.type !== 'mn' || !(point ? /^\d+$/ : /^\d*\.\d*$/).test(number.text)) return;
    if (point) point.said = 'point';
    k.said = `with repeating digit${k.base.text.length > 1 ? 's' : ''} ${[...k.base.text].join(' ')}`;
  });
  partsOf(x).forEach(tellRepeating);
}

/** Says of a formula's signs what they mean; `before` and `open` as interpret() has them. */
/** \operatorname{C}^2(Ω): the letter of a space of functions is no operator, which would be squared. */
function freeSpaces(x) {
  const base = /^msu(b|p|bsup)$/.test(x.type) && x.base;
  if (base?.type === 'mi' && base.operator && /^[BCHLW]$/.test(base.text)) delete base.operator;
  nodesBelow(x).forEach(freeSpaces);
}

function interpretWhole(x, before, open) {
  // <a list of primes>: brackets around what is to be put in
  const own = x?.type === 'mrow' ? x.kids.filter((k) => k.type !== 'mspace') : [];
  if (own.length > 2 && isSign(own[0], '<') && isSign(own.at(-1), '>') && own.slice(1, -1).every((k) => k.type === 'mtext')) { own[0].text = '⟨'; own.at(-1).text = '⟩'; }
  if (!x) return x;
  // \mathbf{1}\mathbf{1}^T by itself: in a row it is parted below
  if (x.type === 'msup' && x.base?.text === '𝟏𝟏' && /^[T⊤⊺′]$/.test(x.script.text || '')) { const { script } = x; delete x.base; delete x.script; Object.assign(x, { type: 'mrow', kids: [{ type: 'mn', text: '𝟏' }, { type: 'msup', base: { type: 'mn', text: '𝟏' }, script }] }); }
  mendTyped(x);
  // \shortmin, a short minus declared from the dashes of arrows: between two things it is one
  const asMinus = (y) => { (y.kids || []).forEach((k, i) => { if (k?.type === 'mo' && k.text === '╌' && isOperand(y.kids[i - 1]) && startsOperand(y.kids[i + 1])) Object.assign(k, { text: '−', role: 'bin' }); }); partsOf(y).forEach(asMinus); };
  asMinus(x);
  freeSpaces(x);
  takeBoldAsLook(x);
  tellRepeating(x);
  partPrimes(x);
  tellIndices(x);
  tellOrdinals(x);
  freeBars(x);
  readBounds(x, holdsIntegral(x));
  interpret(x, before, open);
  // \texttt{dev}$/$\texttt{test}: a formula of nothing else divides nothing
  if (isSign(x, '/')) x.said = 'slash';
  // of an exponent, x^{17/30}, there is no second value
  const ofExponents = (y) => { const own = (y.type === 'msup' ? y.script : y.high)?.kids; if (own?.length === 3 && own[1].text === '/' && own[1].said === 'slash' && own[0].type === 'mn' && own[2].type === 'mn') delete own[1].said; partsOf(y).forEach(ofExponents); };
  ofExponents(x);
  tellSisters(x);
  // (2 · 8)/(4 · 4^6): one sign, one word
  const products = [];
  const ofNumbers = (y) => { (y.kids || []).forEach((k, i) => { if (k?.type === 'mo' && /^[·⋅]$/.test(k.text) && y.kids[i - 1]?.type === 'mn' && /^m(n|sup)$/.test(y.kids[i + 1]?.type) && stem(y.kids[i + 1]).type === 'mn') products.push(k); }); partsOf(y).forEach(ofNumbers); };
  ofNumbers(x);
  if (products.some((k) => k.said === 'times')) for (const k of products) k.said = 'times';
  return x;
}

module.exports = { joinNumbered, joinAccentedWords, UNIT_NAMES, joinIid, joinCedillas, COUNTED, holdsSubstance, ELEMENTS, takesPowers, isOfSpace, interpret: interpretWhole, knowIndices: (set) => { known = set; }, knowNotedNumbers: (is) => { hasNotedNumbers = is; }, lookForLogic, asMark, joinTyped, joinThousands, keepNamesWhole, readRange, readScripts, readRootUnits, readSpans, unitOverPoint };
