/**
 * Names above or below a letter that are typed as letters in italics: the
 * analytic space X^{an} and the parts 0^{I} and 0^{II}. A listener takes
 * "to the power a n" for a product. Where the paper has no word for such a
 * name, the letters stay letters.
 */
const { partsOf } = require('./nodes.js');

const SCRIPTED = /^m(?:sub|sup|subsup)$/;
/** What the paper has to speak of for a name of two or three letters to be one. */
const NAMES = {
  an: /\banalytif|\b(?:complex|rigid|real)[- ]analytic|\banalytic\s+(?:space|variet|stack|manifold|geometry|topology|GAGA)|\bGAGA\b/i,
  top: /\btopological/i, et: /\b[ée]tale/i, ab: /\babelian/i, ac: /\babsolutely[- ]continuous/i, op: /\bopposite/i, sep: /\bseparab/i, sm: /\bsmooth\s+(?:locus|part|points?)/i,
  sh: /\bstrict(?:ly)?\s+hensel/i, nr: /\bunramified/i, ur: /\bunramified/i, cl: /\bclosure|\bclass(?:ical|\s+group)/i, tor: /\btorsion/i, alg: /\balgebraic/i, al: /\balgebraic/i,
  perf: /\bperfect/i, rig: /\brigid/i, cris: /\bcrystalline/i, ss: /\bsemi-?(?:simple|stable)/i, hol: /\bholomorphic/i,
};
const ROMAN = /^(?:II|III|IV|VI{1,3}|IX)$/;
const MAPS = /^[fghφϕψπ]$/u;

const each = (x, visit) => { visit(x); partsOf(x).forEach((y) => each(y, visit)); };
const scriptsOf = (x) => (x.type === 'msup' || x.type === 'msub' ? ['script'] : x.type === 'msubsup' ? ['low', 'high'] : []);
const isAbove = (x, key) => key === 'high' || x.type === 'msup';
const plain = (x) => (x?.text || '').normalize('NFKC');
/** The letters of a script of nothing but single ones: "an"; '' for any other. */
const wordOf = (x) => (x?.type === 'mrow' && !x.said && x.kids.length > 1 && x.kids.every((k) => k.type === 'mi' && /^\p{L}$/u.test(plain(k))) ? x.kids.map(plain).join('') : '');
const stem = (x) => (SCRIPTED.test(x?.type) || (x?.type === 'mover' && x.accent) ? stem(x.base) : x);
const isCapital = (x) => x?.type === 'mi' && /^\p{Lu}$/u.test(plain(x));

const holdsCapital = (x) => { let has = false; each(x, (y) => { has ||= isCapital(y); }); return has; };
/** The scripts of closing brackets, which TeX hangs on the bracket alone, whose pair holds a capital: (X × Y)^{an}. */
function onBrackets(tree) {
  const found = new Set();
  each(tree, (x) => (x.kids || []).forEach((k, i) => {
    if (!SCRIPTED.test(k.type) || k.base?.text !== ')') return;
    let depth = 1;
    let from = i - 1;
    while (from >= 0 && (depth += x.kids[from].text === ')' || x.kids[from].base?.text === ')' ? 1 : x.kids[from].text === '(' ? -1 : 0)) from--;
    if (from >= 0 && x.kids.slice(from, i).some(holdsCapital)) found.add(k);
  }));
  return found;
}

/** What may carry such a name: a capital, ∇, or a bracket that holds capitals. */
function isOwner(x, isMap) {
  const base = stem(x);
  // SL_2^{an} and Rat_d^{an}
  if (base?.type === 'mi' && base.upright && /^[A-Z][A-Za-z]+$/.test(plain(base))) return true;
  if (isCapital(base) || base?.text === '∇' || (isMap && base?.type === 'mi' && MAPS.test(plain(base)))) return true;
  return base?.type === 'mrow' && holdsCapital(base);
}

/** The names a paper has: { names, romans }; `speaks(regex)`: whether its words do. romans: the letters and numbers that have a II. */
function scriptNames(trees, speaks) {
  const [names, romans, below, above] = [new Set(), new Set(), new Set(), new Set()];
  for (const tree of trees) {
    each(tree, (x) => {
      for (const key of scriptsOf(x)) {
        (isAbove(x, key) ? above : below).add(wordOf(x[key]) || plain(x[key]));
        const last = x[key]?.type === 'mrow' ? x[key].kids.findLastIndex((k) => k.type === 'mo' && k.text === ',') : -1;
        const word = wordOf(last < 0 ? x[key] : { type: 'mrow', kids: x[key].kids.slice(last + 1).filter((k) => k.type !== 'mspace') });
        if (!word) continue;
        if (isAbove(x, key) && NAMES[word] && !names.has(word) && isOwner(x.base) && speaks(NAMES[word])) names.add(word);
        const roman = last < 0 && ROMAN.test(word) && stem(x.base);
        if (roman && isAbove(x, key) && /^m[in]$/.test(roman.type)) romans.add(plain(roman));
      }
    });
  }
  // X^{al} beside X^{an}; alone it may be a product
  if (!names.has('an')) names.delete('al');
  // M^{ab} beside M^a and M^b, or beside L_{ab}: two places, whatever group is abelian
  if (below.has('ab') || (above.has('a') && above.has('b')) || ['ba', 'bc', 'ac', 'cd'].some((pair) => above.has(pair) || below.has(pair))) names.delete('ab');
  return { names, romans };
}

/** Makes names of the parts of a script between commas that are one: the an of n,an; whether there were any. */
function nameBehindComma(script, names) {
  const parts = [[]];
  for (const k of script.kids) if (k.type === 'mo' && k.text === ',') parts.push(k, []); else parts.at(-1).push(k);
  if (parts.length < 2) return false;
  let isNamed = false;
  script.kids = parts.flatMap((part) => {
    if (!Array.isArray(part)) return [part];
    const word = wordOf({ type: 'mrow', kids: part.filter((k) => k.type !== 'mspace') });
    if (!names.has(word)) return part;
    isNamed = true;
    return [{ type: 'mi', text: word, upright: true }];
  });
  return isNamed;
}

/** Makes names of the scripts of a formula; whether there were any. */
function nameScripts(tree, { names, romans }) {
  let isNamed = false;
  const brackets = names.size ? onBrackets(tree) : new Set();
  each(tree, (x) => {
    for (const key of scriptsOf(x)) {
      const word = wordOf(x[key]);
      const isName = isAbove(x, key) && names.has(word) && (isOwner(x.base, true) || brackets.has(x));
      // A^{n,an}: a name behind the comma of a script
      if (isAbove(x, key) && x[key]?.type === 'mrow' && names.size && (isOwner(x.base, true) || brackets.has(x)) && nameBehindComma(x[key], names)) { isNamed = true; continue; }
      const isFirst = isAbove(x, key) && plain(x[key]) === 'I' && x[key].type === 'mi' && romans.has(plain(stem(x.base)));
      if (!isName && !isFirst && !ROMAN.test(word)) continue;
      if (isFirst && x[key].upper) continue;
      x[key] = isFirst ? { ...x[key], upper: true } : { type: 'mi', text: word, upright: true, ...(isAbove(x, key) && { upper: true }) };
      isNamed = true;
    }
  });
  return isNamed;
}

/** Whether the words of a formula may be those of one with such a name, before its parts are looked at. */
const mayHoldName = (words, { names, romans }) => ((names.size > 0 || romans.size > 0) && / (?:superscript|to the) /.test(words)) || /\bcapital [IVX] capital [IVX]\b/.test(words);

module.exports = { mayHoldName, nameScripts, scriptNames };
