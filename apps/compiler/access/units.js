'use strict';
/**
 * Units whose signs are also something else in a formula: Ω, a letter, and the strokes of 12° 30′ 5″, which are primes elsewhere.
 * What a command of the source names, and what nothing but a unit can be (5 kΩ), is told as the unit.
 */

const OHMS = { k: 'kilohms', M: 'megohms', G: 'gigaohms', T: 'teraohms', m: 'milliohms', n: 'nanoohms', p: 'picoohms', µ: 'microohms', μ: 'microohms' };
/** An upright d or D before Ω is a differential or a name; T and G before it count behind a number only. */
const ALONE = /^[kMmnµμ]$/;
const STROKES = { '′': 'arcminutes', '″': 'arcseconds', '′′': 'arcseconds' };
const SIGNS = { arcminutes: '′', arcseconds: '″' };
/** 16^h 10^m 30^s: a time, and the place of a star. */
const TIMES = { h: 'hours', m: 'minutes', s: 'seconds' };
const timeOf = (k) => (k?.type === 'msup' && k.base?.type === 'mn' ? k.script : null);
/** The s over the point of 14.52, as astronomers set it. */
const overPoint = (k) => (k?.type === 'mrow' && k.kids.length === 2 && k.kids[0].text === '.' && k.kids[1].type === 'msup' && k.kids[1].base.type === 'mrow' && !k.kids[1].base.kids.length && k.kids[1].script.text === 's' ? k.kids[1].script : null);
const isOfTime = (k, letter) => timeOf(k)?.type === 'mi' && !timeOf(k).mark && timeOf(k).text === letter;
/** A unit of several letters, upright: nobody writes a list "8.3, kpc". */
const LONG = /^(?:[fpnµμmck]m|[kMGTP]?eV|[kMG]?pc|[kMGT]?Hz|[mnµμ]s|k?Pa|kg|yr|[kMG]yr)$/;
const RESISTS = /^(?:resistances?|resistors?|resistivity|resistive|impedances?|ohms?|ohmic|widerstand|widerstande|impedanz|resistencias?|impedancias?|impedances|resistenza|resistenze|impedenza)$/;

/** What the source says of its units: whether it has Ω and the strokes by the commands of a package, and whether it is about resistance. */
function unitsNamed(source) {
  const named = { ohms: false, strokes: false, resists: false };
  for (const file of source.own()) {
    const text = source.bare(file);
    if (/\\(?:text)?ohm(?![A-Za-z])/.test(text)) named.ohms = true;
    if (/\\(?:ang\s*(?:\[[^\]]*\]\s*)?\{\s*;|arc(?:minute|second)(?![A-Za-z]))/.test(text)) named.strokes = true;
  }
  if (!source.uses('siunitx')) { named.strokes = false; if (!source.uses('gensymb') && !source.uses('textcomp')) named.ohms = false; }
  named.resists = [...source.words().keys()].some((word) => RESISTS.test(word));
  return named;
}

const stemOf = (x) => (/^m(sub|sup|subsup)$/.test(x?.type) ? x.base : x);
const isNumber = (x) => stemOf(x)?.type === 'mn';
const isUnit = (x) => { const y = stemOf(x); return (y?.type === 'mi' || y?.type === 'mtext') && (!!y.upright || y.type === 'mtext') && /^\s*[a-zA-Zµμ°ÅΩ]{1,4}\s*$/u.test(y.text || ''); };
const textOfStrokes = (script) => (script?.type === 'mrow' ? script.kids : [script]).map((k) => (k?.type === 'mo' ? k.text : '?')).join('');

/**
 * Names the units of a formula. `named`: unitsNamed(). `isBehindNumber`: whether a number of the text stands right before it.
 * `typed`: what is typed on its line.
 */
function nameUnits(tree, named, { isBehindNumber, typed }) {
  const isTyped = named.ohms && /\\(?:text)?ohm(?![A-Za-z])/.test(typed) && !/\\Omega(?![A-Za-z])/.test(typed);
  const hasStrokes = named.strokes || /\\(?:ang|arcminute|arcsecond)(?![A-Za-z])/.test(typed);
  const visit = (x) => {
    if (!x || typeof x !== 'object') return;
    // \qty{3}{\arcminute\per\kelvin}: the stroke of the unit stands on nothing
    const bare = hasStrokes && x.type === 'msup' && x.base?.type === 'mrow' && !x.base.kids.length && STROKES[textOfStrokes(x.script)];
    if (bare) { for (const key of ['base', 'script']) delete x[key]; Object.assign(x, { type: 'mi', text: SIGNS[bare], upright: true, said: bare }); return; }
    for (const key of ['base', 'script', 'low', 'high', 'top', 'bottom']) { visit(x[key]); if (x[key]?.type === 'mi') read([x[key]], false); }
    (x.rows || []).flat().forEach(visit);
    (x.kids || []).forEach(visit);
    if (x.type === 'mrow' || x === tree) read(x.type === 'mrow' ? x.kids : [x], x === tree);
  };
  /** 4 k Ω, whose k is set by itself: one unit, in the list itself. */
  const join = (all, isWhole) => {
    for (let i = 0; i + 1 < all.length; i++) {
      const [prefix, next] = [all[i], all[i + 1]];
      const letter = prefix.type === 'mtext' || (prefix.type === 'mi' && !prefix.said) ? (prefix.text || '').trim().normalize('NFKC') : '';
      const unit = stemOf(next);
      if (!OHMS[letter] || (!prefix.upright && prefix.type !== 'mtext' && letter !== 'μ') || unit?.type !== 'mi' || unit.text !== 'Ω' || next.parted || unit.parted) continue;
      if (!isTyped && !((i ? isNumber(all[i - 1]) || all[i - 1].type === 'mspace' : isWhole && isBehindNumber) && (named.ohms || named.resists))) continue;
      Object.assign(unit, { text: `${letter}Ω`, upright: true, said: OHMS[letter] });
      if (prefix.parted) next.parted = true;
      all.splice(i, 1);
    }
  };
  /** 5 \mathrm{\mu b}, a microbarn. */
  const joinBarns = (all) => all.forEach((k, i) => {
    const own = k.type === 'mrow' ? k.kids : all;
    const at = k.type === 'mrow' ? 0 : i;
    const [mu, b] = [own[at], own[at + 1]];
    const last = all.slice(0, i).findLast((y) => y.type !== 'mspace');
    if (!isNumber(last) || mu?.type !== 'mi' || !/^[μµ]$/.test(mu.text) || stemOf(b)?.type !== 'mi' || stemOf(b).text !== 'b' || !stemOf(b).upright) return;
    stemOf(b).text = 'µb';
    own.splice(at, 1);
  });
  const read = (all, isWhole) => {
    join(all, isWhole);
    joinBarns(all);
    const kids = all.filter((k) => k.type !== 'mspace');
    kids.forEach((k, i) => {
      if (isOfTime(k, 'h') && isOfTime(kids[i + 1], 'm') && ((timeOf(k).upright && timeOf(kids[i + 1]).upright) || isOfTime(kids[i + 2], 's'))) {
        const scripts = [timeOf(k), timeOf(kids[i + 1]), isOfTime(kids[i + 2], 's') ? timeOf(kids[i + 2]) : kids[i + 2]?.type === 'mn' && overPoint(kids[i + 3])].filter(Boolean);
        for (const script of scripts) Object.assign(script, { upright: true, said: TIMES[script.text], mark: TIMES[script.text], isOfTime: true });
      }
      if (kids[i - 1]?.type === 'mn' && stemOf(k)?.upright && LONG.test(stemOf(k).text || '')) { delete k.parted; delete kids[i - 1].blankBehind; }
    });
    let isInUnit = isWhole && isBehindNumber;
    let isInAngle = false;
    kids.forEach((k, i) => {
      const unit = stemOf(k);
      const [, prefix] = (unit?.type === 'mi' && unit.upright && /^([a-zA-Zµμ]?)Ω$/u.exec(unit.text || '')) || [];
      if (prefix !== undefined && !unit.said) {
        const isOhm = prefix ? (OHMS[prefix] && (isInUnit || isTyped || ALONE.test(prefix))) : isTyped || (isInUnit && (named.ohms || named.resists) && !(kids[i - 1]?.text === '/' && isNumber(kids[i - 2])) && (!i || k.parted || unit.parted || !isNumber(kids[i - 1])));
        if (isOhm) unit.said = prefix ? OHMS[prefix] : 'ohms';
      }
      const strokes = k.type === 'msup' && !k.script.mark && isNumber(k.base) && (hasStrokes || isInAngle) && STROKES[textOfStrokes(k.script)];
      if (strokes) k.script = { type: 'mo', text: SIGNS[strokes], mark: strokes };
      isInUnit = !!strokes || isNumber(k) || (isInUnit && (isUnit(k) || (k.type === 'mo' && /^[/⋅·()]$/.test(k.text))));
      isInAngle = unit?.text === '°' || (isInAngle && (isNumber(k) || k.type === 'msup'));
    });
  };
  visit(tree);
}

module.exports = { nameUnits, unitsNamed };
