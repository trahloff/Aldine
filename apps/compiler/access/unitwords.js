'use strict';
/**
 * Units behind a number in words: 12 m s⁻¹ is "12 meters per second". Letter by
 * letter they are heard as a product. A wrong name is worse than the letters,
 * so all signs behind a number are named or none: each has to be known, upright
 * and no name of something else in the paper, and the whole has to be read in
 * one way only.
 */
const { isText, wordsOf, piecesOf } = require('./elements.js');
const { mathml } = require('./mathml.js');
const { speech } = require('./speech.js');

/** What a unit is called, one and many, and the prefixes it is known with. */
const UNITS = {
  m: ['meter', 'meters', 'kcdmµnf'], s: ['second', 'seconds', 'mµnpf'], g: ['gram', 'grams', 'kmµnp'], K: ['kelvin', 'kelvins', 'mµn'],
  A: ['ampere', 'amperes', 'kmµnp'], V: ['volt', 'volts', 'kMmµn'], W: ['watt', 'watts', 'kMGTmµnp'], J: ['joule', 'joules', 'kMGmµn'],
  N: ['newton', 'newtons', 'kMmµnp'], T: ['tesla', 'teslas', 'mµn'], C: ['coulomb', 'coulombs', 'mµnp'], F: ['farad', 'farads', 'mµnpf'], H: ['henry', 'henries', 'mµ'],
  L: ['liter', 'liters', 'mµ'], l: ['liter', 'liters', 'mµ'], Hz: ['hertz', 'hertz', 'kMGTm'], Pa: ['pascal', 'pascals', 'hkMGTm'], eV: ['electronvolt', 'electronvolts', 'kMGTPmµ'],
  mol: ['mole', 'moles', 'kmµnp'], pc: ['parsec', 'parsecs', 'kMG'], yr: ['year', 'years', 'kMG'], rad: ['radian', 'radians', 'mµ'], sr: ['steradian', 'steradians', ''],
  Jy: ['jansky', 'janskys', 'mµ'], erg: ['erg', 'ergs', ''], h: ['hour', 'hours', ''], hr: ['hour', 'hours', ''], min: ['minute', 'minutes', ''], sec: ['second', 'seconds', ''],
  arcsec: ['arcsecond', 'arcseconds', ''], arcmin: ['arcminute', 'arcminutes', ''], Ω: ['ohm', 'ohms', 'kMGTmµnp'], b: ['barn', 'barns', 'npf'],
};
const PREFIXES = { k: 'kilo', M: 'mega', G: 'giga', T: 'tera', P: 'peta', h: 'hecto', d: 'deci', c: 'centi', m: 'milli', µ: 'micro', n: 'nano', p: 'pico', f: 'femto' };
/** What is a letter more often where it stands by itself: the barn. */
const ONLY_WITH_PREFIX = /^b$/;
const isVowelLost = (prefix, unit) => unit === 'Ω' && /^[kM]$/.test(prefix);
const named = (prefix, unit, n) => (isVowelLost(prefix, unit) ? PREFIXES[prefix].slice(0, -1) : PREFIXES[prefix] || '') + UNITS[unit][n];
/** sign -> [one, many] */
const BY_SIGN = new Map(Object.entries(UNITS).flatMap(([unit, [, , prefixes]]) => [...(ONLY_WITH_PREFIX.test(unit) ? [] : ['']), ...prefixes].map((p) => [p + unit, [0, 1].map((n) => named(p, unit, n))])));
/** word -> { prefix, unit (its one), isMany } */
const BY_WORD = new Map(Object.entries(UNITS).flatMap(([unit, [one, , prefixes]]) => ['', ...prefixes].flatMap((p) => [1, 0].map((n) => [named(p, unit, n), { prefix: PREFIXES[p] || '', unit: one, isMany: n > 0 }]))));
const signOf = (text) => text.trim().replace(/μ/g, 'µ').replace(/\u2126/g, 'Ω');

/** Below a stroke these are typed for m s⁻¹ and W/(m K) as often as for one over a millisecond and a millikelvin. */
const TWO_WAYS = /^m[sKVWJNATCFHL]$/;
/** Products of single letters that are units. */
const PRODUCTS = new Set(['N m', 'N s', 'W h', 'W s', 'A h', 'A s', 'V s', 'V A', 'J s', 'C m', 'T m']);
/** Elements too, and the T of tritium. */
const ELEMENT = /^[CNHFKT]$/;
const isMass = (f) => /^(?:.?g|.?mol)$/u.test(f.sign);
/** Whether such letters mean something else in one of the sciences, whatever packages are loaded; a name for only some of them would be wrong as well. */
function isSomethingElse(factors) {
  const above = factors.filter((f) => f.power > 0);
  // ms⁻¹ and W/mK
  if (factors.some((f) => f.power < 0 && TWO_WAYS.test(f.sign))) return true;
  // g C m⁻² is carbon, and mg W kg⁻¹ tungsten; J mol⁻¹ K⁻¹ is heat
  const isHeat = above.some((f) => /^(?:.?J|.?W|.?eV|erg)$/u.test(f.sign));
  if (factors.some(isMass) && factors.some((f) => ELEMENT.test(f.sign) && !(f.sign === 'K' && f.power < 0 && isHeat))) return true;
  // the ampere is below in the tesla, kg s⁻² A⁻¹
  const isOfField = factors.some((f) => f.sign === 's' && f.power < 0) && factors.some((f) => f.sign === 'kg') && !above.some((f) => f.sign === 'A');
  if (above.some(isMass) && factors.some((f) => /^[VW]$/.test(f.sign) || (f.sign === 'A' && !isOfField))) return true;
  // H cm⁻² counts atoms of hydrogen; H m⁻¹ is the permeability
  if (factors.length > 1 && factors.some((f) => f.sign === 'H') && !(factors.length === 2 && factors[0].sign === 'H' && factors[0].power === 1 && factors[1].sign === 'm' && factors[1].power === -1)) return true;
  // 158 A GeV, where A counts nucleons
  if (factors.some((f) => f.sign === 'A') && factors.some((f) => /eV$/.test(f.sign))) return true;
  // 100 h⁻¹ Mpc and 100 h km s⁻¹ Mpc⁻¹, where h is the constant of Hubble; only W h and A h are hours times something
  const hours = factors.find((f) => f.sign === 'h');
  return !!hours && (factors.some((f) => /pc$/.test(f.sign)) || (hours.power < 0 ? !above.length : above.length > 1 && !(above.length === 2 && above.some((f) => /^.?[WA]$/u.test(f.sign)))));
}
const PACKAGES = ['siunitx', 'SIunits', 'siunits', 'units', 'physunits', 'unitsdef'];

const isSign = (x, signs) => x?.type === 'mo' && !!x.text && signs.includes(x.text);
const isBlank = (x) => x?.type === 'mspace';
/** A row that only holds things together. */
const isPlainRow = (x) => x?.type === 'mrow' && !x.said && !x.fenced && !x.named && x.kids.length > 0;
const isUpright = (x) => x?.type === 'mtext' || (x?.type === 'mi' && !!x.upright && !x.operator);
/** The whole number a script is, with its sign; NaN for others. */
const numberOf = (x) => {
  const [sign, digit] = x?.type === 'mrow' && x.kids.length === 2 ? x.kids : [null, x];
  return digit?.type === 'mn' && /^[1-9]$/.test(digit.text) && (!sign || isSign(sign, '−-')) && !x.upper ? Number(digit.text) * (sign ? -1 : 1) : NaN;
};

/** What a kid is in a row of units: [{ sign, power } or { mark: '/' | '(' | ')' }], [] for what is only between them; null where it is none. */
function partsOf(x) {
  if (isBlank(x) || isSign(x, '·⋅') || (isSign(x, '.') && x.said === 'dot') || (x?.type === 'mo' && /^[\u2061-\u2064]$/.test(x.text))) return [];
  for (const mark of ['/', '(', ')']) if (isSign(x, mark)) return [{ mark }];
  if (isPlainRow(x)) { const all = x.kids.map(partsOf); return all.every(Boolean) ? all.flat() : null; }
  if (x?.type === 'mfrac' && x.bar !== false && !x.said) {
    const [top, bottom] = [x.top, x.bottom].map(partsOf);
    return top?.length && bottom?.length && ![...top, ...bottom].some((p) => p.mark) ? [...top, { mark: '/' }, { mark: '(' }, ...bottom, { mark: ')' }] : null;
  }
  if (x?.type === 'msup') {
    const [own, power] = [partsOf(x.base), numberOf(x.script)];
    return own?.length && !own.some((p) => p.mark === ')' || p.mark === '(') && power ? [...own.slice(0, -1), { ...own.at(-1), power }] : null;
  }
  if (!isUpright(x)) return null;
  const words = signOf(x.text).split(/([\s·⋅]+|\/)/).filter((w) => w && !/^[\s·⋅]+$/.test(w));
  return words.length && words.every((w) => w === '/' || BY_SIGN.has(w)) ? words.map((w) => (w === '/' ? { mark: '/' } : { sign: w, power: 1 })) : null;
}

/** The factors of such parts, { sign, power }, those below a stroke with a power below 0; null where they can be read in two ways. */
function factorsOf(parts) {
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p.mark) { out.push(p); continue; }
    if (p.mark !== '/' || !out.length) return null;
    const isHeld = parts[i + 1]?.mark === '(';
    const to = isHeld ? parts.findIndex((q, n) => n > i && q.mark === ')') : i + 2;
    const below = parts.slice(i + (isHeld ? 2 : 1), to < 0 ? undefined : to);
    if (to < 0 || !below.length || below.some((q) => q.mark || q.power < 0)) return null;
    out.push(...below.map((q) => ({ ...q, power: -q.power })));
    i = isHeld ? to : i + 1;
    // W/m K
    if (parts[i + 1] && parts[i + 1].mark !== '/') return null;
  }
  return out;
}

const POWERS = { 1: '', 2: ' squared', 3: ' cubed' };
const powerWords = (n) => POWERS[n] ?? ` to the ${n}`;
function wordsOfFactors(factors, isOne) {
  const above = factors.filter((f) => f.power > 0);
  const below = factors.filter((f) => f.power < 0);
  return [
    ...above.map((f, i) => BY_SIGN.get(f.sign)[i < above.length - 1 || isOne ? 0 : 1] + powerWords(f.power)),
    ...below.map((f) => `per ${BY_SIGN.get(f.sign)[0]}${powerWords(-f.power)}`),
  ].join(' ');
}

const isTen = (x) => x?.type === 'msup' && x.base?.type === 'mn' && x.base.text === '10' && !Number.isNaN(numberOf(x.script) || NaN);
const isLongTen = (x) => x?.type === 'msup' && x.base?.type === 'mn' && x.base.text === '10' && /^[−-]?\d+$/.test((x.script.type === 'mrow' ? x.script.kids : [x.script]).map((k) => (/^m[no]$/.test(k.type) ? k.text : '?')).join(''));
/** No unit is longer than this, and no number in brackets. */
const MOST = 24;
/** Whether a number ends right before `i` of a row: 5, 10³, (5.0 ± 0.1), 3.10(2). Gives { isOne }, or null. */
function numberBefore(kids, i) {
  let k = i - 1;
  while (isBlank(kids[k])) k--;
  const last = kids[k];
  if (last?.type === 'mn' && /\d$/.test(last.text)) {
    let n = k - 1;
    while (isBlank(kids[n])) n--;
    return { isOne: last.text === '1' && !isSign(kids[n], '×·⋅±∓/-−–+,'), last };
  }
  if (isTen(last) || isLongTen(last)) return { isOne: false, last };
  if (!isSign(last, ')')) return null;
  let from = k - 1;
  while (from >= 0 && k - from < MOST && !isSign(kids[from], '(')) from--;
  const held = kids.slice(from + 1, k).flatMap((y) => (isPlainRow(y) ? y.kids : [y]));
  const before = kids[from - 1];
  if (!isSign(kids[from], '(') || held[0]?.type !== 'mn' || !held.every((y) => y.type === 'mn' || isTen(y) || isLongTen(y) || isBlank(y) || isSign(y, '±×·⋅'))) return null;
  // f(2) m
  return !before || before.type === 'mn' || (before.type === 'mo' && !/^[)\]}]$/.test(before.text)) || isBlank(before) ? { isOne: false, last } : null;
}

/** The longest run of units from `i` on in a row: { to, factors }, or null. */
function runAt(kids, i) {
  let to = i;
  const all = [];
  for (let parts; to < kids.length && to - i < MOST && (parts = partsOf(kids[to])); to++) all.push({ parts, at: to });
  // what closes around the number, a stroke and a dot before something else are none of it
  while (all.length) {
    const parts = all.flatMap((p) => p.parts);
    const isOpen = parts.filter((p) => p.mark === '(').length < parts.filter((p) => p.mark === ')').length;
    if (!all.at(-1).parts.length || isOpen) { all.pop(); continue; }
    break;
  }
  if (!all.length || !all[0].parts.length || all[0].parts[0].mark) return null;
  const factors = factorsOf(all.flatMap((p) => p.parts));
  return factors && { to: all.at(-1).at, factors };
}

/** Whether what follows a run leaves it a unit: 2 N(x), 2 N x and 5 m/v are products. */
function endsHere(kids, to) {
  let n = to + 1;
  const isApart = isBlank(kids[n]);
  while (isBlank(kids[n])) n++;
  const next = kids[n];
  if (!next) return true;
  // another unit, which is not known here
  const own = /^m(?:sub|sup|subsup)$/.test(next.type) ? next.base : next;
  if (own?.type === 'mi' && isUpright(own)) return false;
  if (next.type === 'mo') return !/^[([{/·⋅!′|∣^]$/.test(next.text) && next.role !== 'open';
  return next.type === 'mn' || next.type === 'mtext' || next.type === 'mtable' || isApart;
}

const childrenOf = (x) => [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'top', 'bottom'].map((key) => x[key])].filter((y) => y && typeof y === 'object');
/** Each row of a formula, outside of what stands above and below, with its place in the one that holds it. `see` gives the kids it is done with. */
function rowsOf(tree, see, holder = null) {
  const row = tree.type === 'mrow' ? tree : null;
  const kids = row ? row.kids : [tree];
  const done = see(kids, row, holder);
  kids.forEach((y, at) => {
    if (done.has(y)) return;
    if (y.type === 'mrow') rowsOf(y, see, { kids, at }); else for (const z of childrenOf(y)) rowsOf(z, see);
  });
}

/** The number the text has right before a formula, and whether it counts something: "Table 3" does not, and behind another capital, "Mill 3 m", a single letter may be a part of the name. Null where there is none. */
function numberInText(siblings, at) {
  const [before, x] = [siblings[at - 1], siblings[at]];
  if (before?.role === 'Formula' && before.tree && !before.display) {
    const kids = before.tree.type === 'mrow' ? before.tree.kids : [before.tree];
    const found = numberBefore(kids, kids.length);
    return found && { isOne: found.isOne, isLabel: false, isHeading: false };
  }
  if (!before?.pieces) return null;
  const [last, first] = [before.pieces.findLast(isText), piecesOf(x).find(isText)];
  // the mark of a note
  if (!last || !first || last.size < 0.9 * first.size) return null;
  const [, word, number] = /(\S*)\s*(?<![\p{L}\d.,])([\d.,\u202f]*\d)\s*$/u.exec(wordsOf(before.pieces)) || [];
  return number ? { isOne: number === '1' && !/[×±–-]$/.test(word), isHeading: /^\(?\p{Lu}\p{L}*\.?$/u.test(word), isLabel: /^\(?(?:no|nos|sec|fig|eq|ref|table|figure|section|equation|step|case|line|page)s?\.?$/i.test(word) } : null;
}

/** `doc`: the paper; `uses(name)`: whether it loads a package. Names the units behind the numbers of its formulas. */
function tellUnits(doc, uses) {
  const hasPackage = PACKAGES.some(uses);
  const formulas = [];
  const visit = (x) => x.kids?.forEach((k, at) => {
    if (k.role === 'Formula' && k.tree && k.mathml) formulas.push({ x: k, text: () => numberInText(x.kids, at), before: () => (x.kids[at - 1]?.pieces ? wordsOf(x.kids[at - 1].pieces) : '') });
    if (!k.pieces) visit(k);
  });
  doc.forEach((x) => (x.role === 'Formula' ? visit({ kids: [x] }) : visit(x)));
  const found = [];
  /** Upright letters that stand by themselves somewhere, and are no unit there. */
  const alone = new Set();
  for (const { x, text, before } of formulas) {
    // most have nothing of the kind
    if (!/<mtext|mathvariant="normal"|<mi[^>]*>[^<]{2,}</.test(x.mathml)) continue;
    rowsOf(x.tree, (kids, row, holder) => {
      const first = kids.findIndex((k) => !isBlank(k));
      const done = new Set();
      for (let i = 0; i < kids.length; i++) {
        const isFirst = i === first && (row === x.tree || kids[0] === x.tree);
        const run = runAt(kids, i);
        if (run) for (const k of kids.slice(i, run.to + 1)) done.add(k);
        const inRow = run && (numberBefore(kids, i) || (i === first && holder && isPlainRow(row) && numberBefore(holder.kids, holder.at)));
        const number = inRow || (run && isFirst && text());
        if (number) { found.push({ x, kids, row, from: i, ...run, ...number, hasGap: isFirst && !inRow ? true : hasGap(kids, i, number) }); i = run.to; continue; }
        // s⁻¹ over a column and [m]
        if (run && (run.factors.length > 1 || run.factors[0].power < 0 || (isFirst && run.to === kids.length - 1 && /[([]\s*$|\b(?:in|per|units? of)\s*$/.test(before())))) { i = run.to; continue; }
        const own = kids[i]?.type === 'msup' || kids[i]?.type === 'msub' || kids[i]?.type === 'msubsup' ? kids[i].base : kids[i];
        // T/K heads a column of kelvins
        if (isSign(kids[i - 1], '/') && kids[i - 2]?.type === 'mi' && !isUpright(kids[i - 2]) && i === kids.length - 1) continue;
        if (isUpright(own) && /^\p{L}$/u.test(own.text.trim())) alone.add(own.text.trim());
      }
      return done;
    });
  }
  const byRow = Map.groupBy(found, (r) => r.kids);
  /** Signs that are units somewhere in the paper beyond doubt. */
  const meant = new Set();
  const isSure = (run) => {
    const { kids, from, to, factors, hasGap: isApart, isLabel, isHeading } = run;
    if (isLabel || !endsHere(kids, to) || isSomethingElse(factors)) return false;
    const isPlainLetter = (f) => [...f.sign].length === 1 && !/^[msgΩ]$/.test(f.sign);
    if (factors.length > 1) {
      if (factors.some((f) => isPlainLetter(f) && alone.has(f.sign))) return false;
      // 5 N m, and no 2 Hm
      const isSpaced = isApart || hasPackage || kids.slice(from, to + 1).some((k) => isPlainRow(k) && k.kids.some((y) => y.parted || isBlank(y)));
      if (!isSpaced && factors.some(isPlainLetter)) return false;
      // letters in a row are a unit where one is below a stroke, where one is no single letter, or where the product is a known one
      return factors.some((f) => f.power < 0 || [...f.sign].length > 1) || (isSpaced && PRODUCTS.has(factors.map((f) => f.sign).join(' ')));
    }
    const [{ sign }] = factors;
    if ([...sign].length > 1) return true;
    if (!isApart || isHeading || alone.has(sign)) return false;
    if (!/^[ms]$/.test(sign)) return hasPackage || meant.has(sign);
    // 2 h 30 m and 5 m 12 s are times
    const isTime = (o) => o && /^(?:hr?|s|min)$/.test(o.factors[0].sign) && !kids.slice(Math.min(o.to, to) + 1, Math.max(o.from, from)).some((k) => k.type === 'mo');
    const own = sign === 'm' ? byRow.get(kids) : [];
    return ![-1, 1].some((n) => isTime(own[own.indexOf(run) + n]));
  };
  for (const run of found) if (run.factors.length > 1 && isSure(run)) for (const { sign } of run.factors) meant.add(sign);
  for (const [x, runs] of Map.groupBy(found.filter(isSure), (r) => r.x)) {
    const display = !!x.display;
    // told in another way since, which is not undone
    if (x.alt !== speech(x.tree) || x.mathml !== mathml(x.tree, display)) continue;
    for (const { kids, row, from, to, factors, isOne } of runs.reverse()) {
      const unit = { type: 'mrow', kids: kids.slice(from, to + 1), said: wordsOfFactors(factors, isOne), isUnits: true };
      if (row) kids.splice(from, to - from + 1, unit); else if (kids[0] === x.tree) x.tree = unit;
    }
    x.alt = speech(x.tree);
    x.mathml = mathml(x.tree, display);
  }
}

/** Whether a blank stands between a number and the run at `i`. */
function hasGap(kids, i, { last }) {
  if (isBlank(kids[i - 1]) || last?.blankBehind) return true;
  // the blank is told at the first sign: W in the fraction that W/m² is
  for (let y = kids[i]; y; y = isPlainRow(y) ? y.kids[0] : y.top || y.base) if (y.parted || isBlank(y) || (y.type === 'mtext' && /^\s/.test(y.text))) return true;
  return false;
}

/** Whether an intent is that of units. */
const isOfUnits = (intent) => /^_/.test(intent) && intent.slice(1).split('-').every((w) => BY_WORD.has(w) || /^(?:per|squared|cubed|to|the|\d)$/.test(w)) && /\p{L}/u.test(intent) && intent.split('-').some((w) => BY_WORD.has(w.replace(/^_/, '')));

module.exports = { tellUnits, isOfUnits, unitOf: (word) => BY_WORD.get(word) || null };
