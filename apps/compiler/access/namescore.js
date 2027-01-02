'use strict';
/**
 * Whether letters typed side by side are a name or a product, by all that speaks for it and
 * against it in the paper, each with its weight. Only for runs that no single proof settled.
 */

/** The numbers and functions of a field, by the person or the word they are called after. */
const CALLED_AFTER = { Re: 'reynolds', Ra: 'rayleigh', Pr: 'prandtl', Nu: 'nusselt', Gr: 'grashof', Sc: 'schmidt', Sh: 'sherwood', Bi: 'biot', Pe: 'peclet', Fr: 'froude', Ro: 'rossby', We: 'weber', Ma: 'mach', Ca: 'capillary', Ek: 'ekman', Ta: 'taylor', Le: 'lewis', St: 'stokes|stanton|strouhal', Da: 'damk|darcy', Kn: 'knudsen', Bo: 'bond', Ha: 'hartmann', Rm: 'reynolds', De: 'deborah', Wi: 'weissenberg', Bm: 'bingham', Eu: 'euler', Ar: 'archimedes', Mo: 'morton', La: 'laplace', Oh: 'ohnesorge', Sr: 'strouhal', Ri: 'richardson', Al: 'alfv', Lu: 'lundquist', Br: 'brinkman' };
const NUMBER = /^(?:numbers?|nombres?|numeros?|numer[io]|zahl(?:en)?|ratios?|coefficients?|index|indices|parameters?|functions?|functors?|operators?|maps?|spaces?|categor(?:y|ies)|sets?|groups?|class(?:es)?|algebras?|modules?|problems?|rules?|test|error|score|model|term|energy|density|time|rate|factor)$/;
const COPULA = /^(?:is|are|be|being|denotes?|denoting|represents?|means?|stands?|for|the|an?|its|our|called|as|where|with|of|est|le|la|les|un|une|der|die|das|ist|es|el|los|las|il)$/;
const SMALL = /^(?:has|have|had|was|were|and|but|not|all|any|each|this|that|then|than|from|into|over|when|such|can|may|must|will|also|here|there|only|both|which|they|what|some|more|most|very|one|two)$/i;
/** Words that stand everywhere and speak for no name. */
const EVERYDAY = /^(?:times?|states?|backs?|background|measures?|measured|given|gives?|using|used|inside|defined?|definition|section|equation|figure|table|following|follows|obtained?|there(?:fore|by)?|these|those|first|second|third|other|under|above|below|where|which|while|their|since|small|large|value|values|point|points|result|results|assume[sd]?|consider(?:ed)?|corresponding|respectively|different|similar(?:ly)?|between|because|possible|important|example|general|particular|standard|total|order|using|cases?|being|every|after|again|about|along|among)$/i;
const fold = (w) => w.toLowerCase();

/** The places of each run in the text: the words before and behind its formula, and those of its sentence. */
function placesIn(proses) {
  const places = new Map();
  for (const { formulas, wordsBefore, wordsBehind, sentence } of proses) formulas.forEach((formula, i) => {
    if (formula.length > 2000) return;
    const own = new Set();
    for (const m of formula.matchAll(/(?<![A-Za-z\\])[A-Za-z]{2,}/g)) {
      if (own.has(m[0])) continue;
      own.add(m[0]);
      const front = formula.slice(Math.max(0, m.index - 80), m.index);
      const isBelow = /[_^]\s*(?:\{\s*)?\(?\s*(?:\\\w+\s*\{\s*)?$/.test(front);
      // the run begins the formula, or hangs on the one letter that does
      const isFirst = m.index <= 80 && (isBelow ? /^[$\\([\s{]*(?:\\?[A-Za-z]+\s*(?:\{\s*\\?[A-Za-z]+\s*\}\s*)?)(?:[_^]\s*(?:\{[^{}]*\}|\\?[A-Za-z0-9]+)\s*)?[_^]\s*(?:\{\s*)?\(?\s*(?:\\\w+\s*\{\s*)?$/.test(front) : /^[$\\([\s{]*(?:\\\w+\s*\{\s*)?$/.test(front));
      const all = places.get(m[0]) || [];
      if (all.length < 60) all.push({ isBelow, isFirst, before: wordsBefore[i], behind: wordsBehind[i], sentence });
      places.set(m[0], all);
    }
  });
  return places;
}

/** Whether a word begins with the letters and is one that tells something: "time" stands for no ti. */
const begins = (w, run) => !EVERYDAY.test(w) && w.length > run.length + 1 && fold(w).startsWith(fold(run));
const isInitials = (list, run) => list.length === run.length && list.every((w, i) => w.length > 2 && !SMALL.test(w) && !COPULA.test(fold(w)) && fold(w[0]) === fold(run[i]));

/** What the words beside a run say: the weight of the best place. */
function wordsBeside(run, places, isCalled) {
  let best = 0;
  let why = '';
  const take = (n, what) => { if (n > best) { best = n; why = what; } };
  for (const { isBelow, isFirst, before, behind, sentence } of places) {
    const near = before.filter((w) => !/^(?:the|a|an|of|by|and)$/i.test(w));
    // "the push on this mass is $ma$" gives the value and no name; "the drying time is $s_{dr}$" does
    const isValue = !isBelow && COPULA.test(fold(near.at(-1) || ''));
    while (near.length && COPULA.test(fold(near.at(-1)))) near.pop();
    const last = near.at(-1) || '';
    const after = behind.filter((w, i) => !(i < 4 && COPULA.test(fold(w))));
    const isTold = behind.length > 0 && COPULA.test(fold(behind[0]));
    if (isFirst && !(isValue && !NUMBER.test(fold(near.at(-1) || '')))) {
      // "the Root number $Ro$", "the roots $Ro$"
      if (near.slice(-3).some((w, i, all) => begins(w, run) && (i === all.length - 1 || NUMBER.test(fold(all.at(-1)))))) take(NUMBER.test(fold(last)) ? 4 : 3, 'beginning before');
      if (isInitials(near.slice(-run.length), run) || (NUMBER.test(fold(last)) && isInitials(near.slice(-run.length - 1, -1), run))) take(3, 'initials before');
      if (isTold && after.slice(0, 2).some((w) => begins(w, run))) take(3.5, 'beginning behind');
      if (isTold && isInitials(after.slice(0, run.length), run)) take(3, 'initials behind');
    }
    // "$\\kappa_{un}$ belongs to the unlit corner", "its level $w_{rb}$" of a rain barrel: close by, and the letters are the whole index
    if (isFirst && (isBelow || isCalled)) {
      const words = [...before, ...behind];
      if (isBelow && words.some((w) => w.length > 4 && begins(w, run) && !NUMBER.test(fold(w)))) take(2.5, 'beginning close by');
      if ([before, behind].some((list) => list.some((_, i) => isInitials(list.slice(i, i + run.length), run)))) take(2.5, 'initials close by');
    }
    if (sentence.some((w) => begins(w, run) && w.length > 4)) take(1.5, 'beginning in the sentence');
    if (sentence.some((_, i) => isInitials(sentence.slice(i, i + run.length), run))) take(1.5, 'initials in the sentence');
  }
  return [best, why];
}

/** Units that are two quantities as well: \frac{ns}{m} of n shelves with s jars each, in a paper that also waits 20~ns. */
const isUnit = (run) => /^(?:[munpckd]m|[munpk]?g|[munp]s|[mk]?pc|ml|dl|mol|rad|mV|kV|mA|kW|mW|kN)$/.test(run);

/** The sum of all evidence, and what it is made of. */
function weighName(run, c) {
  const reasons = [];
  let sum = 0;
  const add = (n, why) => { if (n) { sum += n; reasons.push(`${why} ${n > 0 ? '+' : ''}${n}`); } };
  const letters = [...run];
  const apart = letters.filter((x) => c.alone.has(x)).length;
  const n = c.runs.get(run);
  const isBelow = c.below.get(run) === n || (/^d[a-z]$/.test(run) && c.below.has(run));
  const places = c.places.get(run) || [];
  const isCalled = 2 * (c.called.get(run) || 0) >= n;
  const [beside, why] = wordsBeside(run, places, isCalled && /^[A-Z]+$/.test(run));
  // where the words close by say it, letters that count or stand alone elsewhere say nothing against it: true of more than nine in ten
  // "the relative heat $RH = 3w$": an equation of its own gives it its value
  const isNear = beside >= 2.5 && (isBelow || isCalled || (beside >= 3 && why.startsWith('initials') && /^[A-Z]{2,4}$/.test(run) && c.isGivenValue(run)));
  const weaker = (n) => (isNear ? 0 : n);
  add(beside, why);
  const isProduct = !isBelow && apart === letters.length && isUnit(run);
  const inText = isProduct ? 0 : c.inText.get(run) || 0;
  add(inText > 2 ? 2 : inText ? 1.5 : 0, 'in the text');
  if (/^[a-z]+$/.test(run) && c.inText.get(run.toUpperCase()) > 1) add(1, 'in capitals in the text');
  if (!isProduct && c.setAsWord.has(run)) add(3, 'set as a word');
  // \widetilde{cro} of a crowbar, and Env: more letters that begin a word are less a chance
  if (run.length > 2 && /^[A-Z]?[a-z]+$/.test(run) && run.length < 6 && beside === 1.5 && why.startsWith('beginning')) add(1, 'three letters of a word');
  if (/^[A-Z][a-z]{2,4}$/.test(run) && /[aeiouy]/i.test(run) && c.words && [...c.words.keys()].some((w) => w.length > run.length + 2 && w.startsWith(run.toLowerCase()))) add(4, 'a capital and the letters of a word');
  const known = CALLED_AFTER[run] && new RegExp(`^(?:${CALLED_AFTER[run]})`);
  if (known && [...c.words.keys()].some((w) => known.test(w))) add(3, 'a number of the field');
  add(!apart ? (n > 1 ? 1 : 0.5) : apart < letters.length ? 0 : weaker(isBelow ? -0.5 : -1), 'letters apart');
  if (isCalled && !isBelow) add(0.5, 'called');
  // against it
  if (!isBelow && c.isBesideItsLetters(run)) add(isNear ? -1 : -2.5, 'beside its letters');
  if (c.runs.has(letters.slice().reverse().join('')) && new Set(letters).size > 1) add(-2.5, 'turned');
  if (letters.every((x, i) => !i || x.charCodeAt() - run.charCodeAt(i - 1) === 1)) add(isNear ? -1 : -2, 'in the order of the alphabet');
  else if (new Set(letters).size === 1) add(weaker(-1), 'one letter twice');
  else if (c.PLACES.test(run)) add(weaker(-1), 'places');
  const counted = letters.filter((x) => c.counts.has(x)).length;
  if (isBelow) add(weaker(counted === letters.length ? -2 : counted ? -0.5 : 0), 'counted');
  if (/^[a-z]+[A-Z]/.test(run)) add(-2, 'a small letter and a capital');
  // "at the time $x_{ti}$"
  if (isBelow && apart === letters.length && /^(?:[ijkt][a-z]|[a-z][ijkt])$/.test(run)) add(weaker(-2.5), 'a letter that counts');
  // y_{sit} beside y_{it}
  if (isBelow && run.length > 2 && [run.slice(1), run.slice(0, -1)].some((o) => c.below.has(o) && !c.names.has(o))) add(-3, 'an index with a letter less');
  if (letters.some((x) => c.summed.has(x))) add(weaker(-1.5), 'summed');
  if (c.parted.has(run)) add(-2, 'parted');
  if (!isBelow && c.multiplied.has(run)) add(-0.5, 'a number before it');
  const mates = [...new Set(letters.flatMap((x, i) => c.byPlace.get(`${run.length} ${i} ${x}`) || []))].filter((o) => o !== run && !c.names.has(o));
  // T_{ide} and T_{idk}: places, of which one has another letter
  if (mates.some((o) => run.length > 2 && letters.filter((x, i) => o[i] !== x).length === 1)) add(isNear ? -1.5 : -3, 'another letter at one place');
  else if (mates.length) add(weaker(mates.length > 2 ? -1.5 : -1), 'mates');
  return { sum, reasons, beside };
}

/** The runs by their length and the letter at each place, no more of one kind than tell something. */
function byPlaceOf(runs) {
  const byPlace = new Map();
  for (const run of runs.keys()) if (run.length < 6) [...run].forEach((x, i) => { const key = `${run.length} ${i} ${x}`; const all = byPlace.get(key) || []; if (all.length < 40) all.push(run); byPlace.set(key, all); });
  return byPlace;
}

/** The points from which letters are told as a name. */
const LINE = 2;
/**
 * The runs of two to four letters an author should be asked about: near the line, on either side.
 * Below it only where a word close by begins with them or a row of words has them as first letters.
 * What the author sets upright anywhere is no question.
 * Name -> { points, doubt }, with 1 for what stands right at the line.
 */
function doubtsIn(scores, names, runs, never, hasPlace, isSet) {
  const doubts = new Map();
  for (const [run, { sum, beside, reasons }] of scores) {
    if (run.length > 4 || never.test(run) || isSet(run)) continue;
    // x_{ij}, whatever two words begin so
    if (/^[a-z]+$/.test(run) && reasons.some((why) => /^(?:places|in the order)/.test(why))) continue;
    const isName = names.get(run) === 'scored';
    if (names.has(run) && !isName) continue;
    // capitals with an index or an argument, "the Loaf-Tray group $LT_K(A)$", whatever L and T are besides
    const isMarked = /^[A-Z]{2,4}$/.test(run) && hasPlace(run);
    // w_{or}, of which neither letter is anything by itself: no reason for a product, and none for a name in the words. x_{ah} beside x_{bt} and x_{ab} is of four places
    const isFree = /^[a-z]{2,4}$/.test(run) && hasPlace(run) && sum > 0 && reasons.some((why) => /^letters apart \+/.test(why)) && ![...runs.keys()].some((o) => o !== run && o.length === run.length && !names.has(o) && hasPlace(o) && [...o].some((x) => run.includes(x)));
    if (isName ? sum > LINE + 1 : !isFree && (sum < LINE - (isMarked ? 5 : 2.5) || !(beside >= 1.5))) continue;
    doubts.set(run, { points: sum, times: runs.get(run), doubt: 1 - Math.abs(sum - LINE) / 6 });
  }
  return doubts;
}

module.exports = { byPlaceOf, doubtsIn, isUnit, placesIn, weighName };
