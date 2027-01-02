'use strict';
/**
 * What stands above and is surely no power, whatever else the paper shows of its letter: the signs of ℝ^{+∗}, the second harmonic
 * E^{+2} beside E^+ and E^−, the scheme of m^{1S}, the zeros of 0^m11 and of the vector 0^d, the number (1^0) of a formula, the
 * dimension in δ³(x), and the mass of ³He, which TeX hangs on the letter before it.
 */
const { flatRow } = require('./nodes.js');
const { SCRIPTED, highOf, alone, isLetter, lookOf } = require('./notation.js');
const { claimsPower } = require('./speech.js');

/** The light nuclei of experiments, with the numbers they have there. δ¹⁸O is a share of one and no letter before it. */
const NUCLEI = { H: [1, 2, 3], He: [3, 4, 6, 8], Li: [6, 7, 8, 9, 11], Be: [7, 8, 9, 10, 11], B: [8, 10, 11], C: [11, 12, 13, 14], N: [13, 14, 15], O: [15, 16, 17, 18], Ne: [20, 21, 22], Al: [26, 27], Si: [28, 29, 30] };
const DELTA = /\bDirac\b|\bdelta[-‐ ]?(?:functions?|funktion|distributions?)\b|\b(?:fonctions?|funci[óo]n|funzione|função)\s+delta\b/i;

const plain = (x) => (x?.text || '').normalize('NFKC');
const isSign = (x, signs) => x?.type === 'mo' && !!x.text && signs.includes(x.text);
const kidsOf = (x) => (!x ? [] : flatRow([x], () => true).filter((k) => k.type !== 'mspace' && !/^[\u2061-\u2064]$/.test(k.text || '')));
const isScripted = (x) => SCRIPTED.test(x?.type) && !!highOf(x) && !highOf(x).mark;
const isToldPower = (x) => isScripted(x) && highOf(x).upper !== true && claimsPower(x);
const holdsLetter = (x) => isLetter(x) || [x?.base, x?.script, x?.low, x?.high, x?.top, x?.bottom, ...(x?.kids || [])].some((y) => y && holdsLetter(y));
/** The digits of a base of zeros and ones, '' for others. */
const bitsOf = (x) => { const base = alone(SCRIPTED.test(x?.type) ? x.base : x); return base?.type === 'mn' && /^[01]+$/.test(plain(base)) ? plain(base) : ''; };

/** `formulas`: those of the paper; `words`: its text, asked for once; `sayAnew(formula, change)` changes one and tells it again. */
function tellSureLabels(formulas, words, sayAnew) {
  // the letters with a plus or a minus alone above them
  const signed = new Set();
  const each = (x, visit) => { if (!x || typeof x !== 'object') return; visit(x); for (const y of [x.base, x.script, x.low, x.high, x.top, x.bottom, ...(x.kids || []), ...(x.rows || []).flat()]) each(y, visit); };
  for (const { tree } of formulas) each(tree, (x) => { if (isScripted(x) && isSign(alone(highOf(x)), '+−') && lookOf(x.base)) signed.add(lookOf(x.base)); });
  let text = null;
  const says = (is) => is.test(text ??= words());
  const isLabel = (x, row, i) => {
    const above = kidsOf(highOf(x));
    const base = alone(x.base);
    if (above.length > 1 && above.every((k) => isSign(k, '+−*∗⋆×'))) return true;
    if (isLetter(base) && above.length === 2 && isSign(above[0], '+') && above[1].type === 'mn' && signed.has(lookOf(x.base))) return true;
    if (isLetter(base) && above.length === 2 && above[0].type === 'mn' && /^\d$/.test(above[0].text) && /^[SPDF]$/.test(plain(above[1]))) return says(new RegExp(`(?<![\\p{L}\\d])${above[0].text}${plain(above[1])}(?![\\p{L}\\d])`, 'u'));
    if (/^[01]$/.test(bitsOf(x)) && holdsLetter(highOf(x))) return true;
    if (isSign(row[i - 1], '(') && isSign(row[i + 1], ')') && (!row[i - 2] || row[i - 2].type === 'mo') && base?.type === 'mn' && /^0+$/.test(plain(alone(highOf(x))))) return true;
    if (plain(base) === 'δ' && /^[234]$/.test(plain(alone(highOf(x)))) && isSign(kidsOf(row[i + 1])[0], '(')) return says(DELTA);
    // 110^m01: a word of bits; powers of ten side by side are none
    if (!bitsOf(x)) return false;
    let [from, to] = [i, i];
    while (bitsOf(row[from - 1])) from--;
    while (bitsOf(row[to + 1])) to++;
    return to > from && row.slice(from, to + 1).some((k) => bitsOf(k) !== '10');
  };
  for (const x of formulas) {
    const found = [];
    const nuclei = new Set();
    each(x.tree, (y) => {
      const row = y.kids ? kidsOf(y) : [y];
      row.forEach((k, i) => {
        const element = row[i + 1]?.type === 'mi' && row[i + 1].upright ? row[i + 1] : SCRIPTED.test(row[i + 1]?.type) && row[i + 1].base?.upright ? row[i + 1].base : null;
        const number = k.type === 'msup' && k.script.type === 'mn' ? Number(k.script.text) : 0;
        if (number && element && NUCLEI[element.text]?.includes(number) && ((isLetter(alone(k.base)) && !/^[δΔεϵ]$/.test(plain(alone(k.base)))) || (k.base.type === 'mtext' && /^\s*[-‐–]\s*$/.test(k.base.text)))) nuclei.add(k);
        else if (isToldPower(k) && isLabel(k, row, i)) found.push(k);
      });
    });
    if (!found.length && !nuclei.size) continue;
    sayAnew(x, () => {
      for (const k of found) Object.assign(highOf(k), { upper: true, isOpen: false });
      for (const k of nuclei) { const own = { type: 'msup', base: { type: 'mrow', kids: [] }, script: k.script }; const { base } = k; for (const key of Object.keys(k)) delete k[key]; Object.assign(k, { type: 'mrow', kids: [base, own] }); }
    });
  }
}

module.exports = { tellSureLabels };
