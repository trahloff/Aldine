/**
 * What MathCAT leaves out of a formula, or says where the page has nothing: it
 * drops the brackets around one letter or a product, so that (nm)! is "n m
 * factorial", 1/(2y) "1 divided by 2 y" and = (π) "is equal to pi", and says
 * "times" between a name it does not take for one and what the name is applied
 * to, 1_A(x). An intent that names the three parts of a pair of brackets has it
 * say all three. f(x) is well told, "f of x", and stays as it is.
 *
 * No sign goes into the brackets, seen or not: in Nemeth braille MathCAT shows
 * an invisible separator within a script as a comma, and the engine of MathJax
 * and ChromeVox reads every one as "comma" and an invisible product there as
 * "times". The sign of application is silent for all of them.
 */
const SEPARATOR = '<mo>\u2063</mo>';
const APPLICATION = '<mo>\u2061</mo>';
const NAMED = ' intent="_($open,$held,$shut)"';
/** Elements that take any number of others. In a script a sign more would be one part too many. */
const TAKES_MORE = /^(?:|math|mrow|mtd|msqrt|mstyle|mpadded|menclose)$/;
const HAS_BASE = /^m(?:sub|sup|subsup|over|under|underover)$/;
const SCRIPTED = /^m(?:sub|sup|subsup|multiscripts)$/;
const MATES = { '(': ')', '[': ']', '{': '}' };
/** E[X], Var[X]: "of" is what is meant. */
const EXPECTS = /^(?:[EPV]|Pr|Prob|Var|Cov)$/;
/** What a {…} may stand before without being a factor. */
const NO_FACTOR = /^[=≠<>≤≥∈∉⊂⊆,;:.)\]}|∣\u2061-\u2064]$/;

/** The elements of a formula, each with its place, its parent and what it holds. */
function treeOf(xml) {
  const TAG = /<(\/)?([a-z]+)((?:\s[^>]*?)?)(\/)?>/g;
  const root = { tag: '', kids: [], from: 0 };
  let open = root;
  for (let m; (m = TAG.exec(xml));) {
    if (m[1]) { open.end = m.index; open.to = TAG.lastIndex; open = open.parent || root; continue; }
    const x = { tag: m[2], marks: m[3], from: m.index, start: TAG.lastIndex, kids: [], parent: open, at: open.kids.length };
    x.isInScript = (SCRIPTED.test(open.tag) && x.at > 0) || (/^m(?:row|sub|sup|subsup)$/.test(open.tag) && !!open.isInScript);
    open.kids.push(x);
    if (m[4]) x.end = x.to = x.start; else open = x;
  }
  const tell = (x) => { if (!x.kids.length) x.text = xml.slice(x.start, x.end).replace(/&lt;/g, '<').replace(/&gt;/g, '>'); };
  const all = [];
  for (let next = root.kids; next.length; next = next.flatMap((x) => x.kids)) for (const x of next) { tell(x); all.push(x); }
  return all;
}

const signIn = (x) => (x?.tag === 'mo' ? x.text : '');
const behindTag = (x) => x.from + 1 + x.tag.length;
const isLeaf = (x) => /^m[in]$/.test(x?.tag);
const innermost = (x) => (HAS_BASE.test(x?.tag) && x.kids.length ? innermost(x.kids[0]) : x);
const isPair = (x) => x?.tag === 'mrow' && x.kids.length > 2 && !!MATES[signIn(x.kids[0])] && signIn(x.kids.at(-1)) === MATES[signIn(x.kids[0])];
/** The kids of what a pair of brackets holds. */
const heldBy = (pair) => { const inside = pair.kids.slice(1, -1); return inside.length === 1 && inside[0].tag === 'mrow' ? inside[0].kids : inside; };

/**
 * The formula with those signs. `isForeign`: for a MathCAT that speaks another
 * language than English. Those lose brackets in more places, and say "times"
 * before every power of a bracket. `dropsNested`: it leaves the brackets of A(ρ(k)) out.
 */
function forTheEar(xml, isForeign, dropsNested = false) {
  if (!/>[([{]</.test(xml)) return xml;
  const signs = [];
  const put = (sign, at, to = at) => signs.push([at, sign, to]);
  for (const pair of treeOf(xml)) {
    // before brackets that have words nothing else is said in a script
    if (pair.isInScript && signIn(pair) === '\u2063' && / intent=/.test(pair.parent.kids[pair.at + 1]?.marks || '') && MATES[signIn(pair.parent.kids[pair.at + 1].kids[0])]) { put('', pair.from, pair.to); continue; }
    // mathml.js names the parts of (V, E)
    const isKept = pair.marks.includes(NAMED);
    if (!isPair(pair) || (!isKept && (/ intent=/.test(pair.marks) || [pair.kids[0], pair.kids.at(-1)].some((x) => / arg=/.test(x.marks)))) || /^[\u2061-\u2063]$/.test(signIn(pair.kids[1]))) continue;
    const open = signIn(pair.kids[0]);
    const held = heldBy(pair);
    const keep = () => {
      if (isKept) return;
      const [first, last] = [pair.kids[0], pair.kids.at(-1)];
      put(NAMED, behindTag(pair));
      put(' arg="open"', behindTag(first));
      if (pair.kids.length === 3 && !/ arg=/.test(pair.kids[1].marks)) put(' arg="held"', behindTag(pair.kids[1]));
      else { put('<mrow arg="held">', first.to); put('</mrow>', last.from); }
      put(' arg="shut"', behindTag(last));
    };
    // matrices and binomials have words of their own
    if (held.some((x) => x.tag === 'mtable') || (held.length === 1 && held[0].tag === 'mfrac' && /linethickness="0"/.test(held[0].marks))) continue;
    const hasPower = HAS_BASE.test(pair.parent.tag) && pair.at === 0;
    const site = hasPower ? pair.parent : pair;
    const isInRow = TAKES_MORE.test(site.parent.tag);
    const [last, next] = isInRow ? [site.parent.kids[site.at - 1], site.parent.kids[site.at + 1]] : [];
    const isList = held.some((x) => signIn(x) === ',');
    const isOne = held.length === 1 && isLeaf(held[0]);
    const isProduct = held.length > 1 && held.every(isLeaf);
    if (open === '{') {
      if (isForeign && next && !NO_FACTOR.test(signIn(next))) keep();
      continue;
    }
    if (dropsNested && open === '(' && !isList && xml.slice(pair.kids[0].to, pair.to).includes('>(</mo>')) { keep(); continue; }
    // x^{(k)}: with words of ours for the script MathCAT says "superscript k", without them "raised to the (k) power"
    if (!isInRow) { if ((isOne || isProduct) && !hasPower && (isForeign || / intent=/.test(pair.parent.marks))) keep(); continue; }
    // mathml.js has set one before i ∈ [n]
    if (!isForeign && signIn(last) === '\u2063') continue;
    const base = innermost(last);
    const isNamed = /^m(?:i|n|text)$/.test(base?.tag) && (base.tag !== 'mn' || last.tag === 'msub');
    const isBehindPair = isPair(base);
    if (open === '[') {
      if (isList) continue;
      // W(R)[1/p]
      if (isForeign && isBehindPair && !pair.isInScript) put(SEPARATOR, site.from);
      if (isForeign || ((isOne || isProduct) && !EXPECTS.test(base?.text?.normalize('NFKC') || ''))) keep();
      continue;
    }
    if (isNamed) {
      const isUnknown = base.tag === 'mn' || last.tag === 'mover' || (last !== base && innermost(last.kids[0]) === base && last.kids[0].tag === 'mover');
      const own = xml.slice(base.from, base.to);
      const holdsItself = held.some((x) => innermost(x)?.text === base.text && xml.slice(innermost(x).from, innermost(x).to) === own);
      // γ_n(γ_m(x)); x_n(x_n − 1) is a product
      const isOfItself = held.length > 1 && isPair(held[1]) && innermost(held[0])?.text === base.text && !held.some((x) => /^[+−±-]$/.test(signIn(x)));
      const isOfSpace = !isList && last.tag === 'msup' && last.kids[1]?.text === '∞' && /^\p{Lu}$/u.test(base.text.normalize('NFKC'));
      // a list that begins with an index is none to MathCAT: P(a_1, b)
      const isMissed = isForeign && (last !== base || (held[0].tag === 'msub' && /^\p{Lu}$/u.test(base.text)));
      const isApplied = isList ? isMissed || isUnknown || holdsItself : isOne || (base.tag === 'mn' && held.length === 1) ? last.tag !== 'msup' && (isForeign ? last !== base : isUnknown && last.tag !== 'mover') : false;
      // c(x, t)²: no "times" is said before brackets that have an intent
      if (hasPower) { if (isForeign || isList) keep(); }
      // of a power it would say "the k-th power of f of x"
      else if (isApplied && last.tag === 'msup' && isUnknown) keep();
      else if (isApplied || isOfItself || isOfSpace) put(APPLICATION, site.from);
      else if (isProduct && (isForeign || isLeaf(next) || HAS_BASE.test(next?.tag))) {
        if (isUnknown) put(APPLICATION, site.from);
        keep();
      }
      // ℂ_K(−j)
      else if (isForeign && last.tag === 'msub' && held.length === 2 && /^[−-]$/.test(signIn(held[0])) && isLeaf(held[1])) keep();
      continue;
    }
    // an operator put together, (KU)(x, t); (1, 2)(1, 3) and (a + b)²(c, d) are products
    if (isBehindPair && last === base && isList && !hasPower && !heldBy(base).some((x) => signIn(x) === ',')) put(APPLICATION, site.from);
    if (/^[\u2061\u2062]$/.test(signIn(last)) || isList) continue;
    // the digit of (2n)² keeps its bracket by itself
    if (hasPower ? isProduct && pair.parent.kids[1]?.tag !== 'mn' : isOne || isProduct || signIn(next) === '!') keep();
    else if (isForeign && !hasPower && /^[=≠≡⊂⊆∈]$/.test(signIn(last))) keep();
  }
  signs.sort((a, b) => a[0] - b[0]);
  let [out, done] = ['', 0];
  for (const [at, sign, to] of signs) { out += xml.slice(done, at) + sign; done = to; }
  return out + xml.slice(done);
}

module.exports = { forTheEar };
