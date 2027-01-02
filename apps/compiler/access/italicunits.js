/**
 * Units that are typed as letters of a formula, $5 eV^2$ and $300 nm$: heard
 * one by one, e V and n m, they are a product. They are one behind a number,
 * where the paper uses their letters for nothing else, or where it has the
 * same unit in its words or upright.
 */
const { wordsOf } = require('./elements.js');

/** The words of the text, with ¤ for each formula. */
const prose = (x) => (x.pieces ? wordsOf(x.pieces) : x.role === 'Formula' ? '¤' : x.kids.map(prose).join(' '));

const SINGLE = /^[msgKVWJNATLCF]$/;
/** Of several letters. No kT and mN, which are products more often. */
const SEVERAL = /^(?:[fpnmckMG]m|[mkMGTPEZ]?eV|[kmn]g|[munpf]s|[kMGT]?Hz|[kMG]?pc|[kMG]?yr|[hkMG]?Pa|[mk]bar|bar|[mk]?mol|[mkMGT]W|[mk][VAJ]|mL|kN|mK|mT|nT|ha|hr|min|sec|rad|deg|arcsec|arcmin|erg|Jy|mJy|mas|dex|mag|dB|dBm|[kMGT]B|[kMG]bps|bits?|bytes?|ppm|rpm|fps|hours?|days?|years?|weeks?|months?|seconds?|minutes?|percent)$/;

const isNumeral = (x) => x?.type === 'mn' || (x?.type === 'mrow' && x.kids.length === 2 && /^[−-]$/.test(x.kids[0].text || '') && x.kids[1].type === 'mn');
const letterOf = (x) => (x?.type === 'mi' && !x.upright && !x.operator && !x.said && /^[A-Za-z]$/.test(x.text) ? x.text : null);
/** The letter a kid is, with its power; null for anything else. */
const partOf = (k) => { const text = k?.type === 'msup' && isNumeral(k.script) ? letterOf(k.base) : letterOf(k); return text && { k, text, hasPower: k.type === 'msup' }; };
const isNumber = (x) => x?.type === 'mn' || (x?.type === 'msup' && x.base?.type === 'mn' && isNumeral(x.script));

/** Parts letters, each { text, hasPower }, into units; `isJoined`: another unit stands before them or a slash beside them. Null where they are none. */
function unitsOf(parts, isJoined) {
  if (!parts.length) return [];
  for (let n = parts.length; n > 0; n--) {
    // a power ends a unit
    if (parts.slice(0, n - 1).some((p) => p.hasPower)) continue;
    const text = parts.slice(0, n).map((p) => p.text).join('');
    if (!(SEVERAL.test(text) || (isJoined && SINGLE.test(text)))) continue;
    const more = unitsOf(parts.slice(n), true);
    if (more) return [{ text, parts: parts.slice(0, n) }, ...more];
  }
  return null;
}

/** The units behind the number at `i` of a row: { units, singles, to }, `to` being the last kid of them; null for none. */
function unitsBehind(kids, i) {
  let k = i + 1;
  while (kids[k]?.type === 'mspace') k++;
  const groups = [[]];
  let to = i;
  for (; k < kids.length; k++) {
    if (kids[k].type === 'mspace') continue;
    const part = partOf(kids[k]);
    if (part) { groups.at(-1).push(part); to = k; } else if (/^[/∕]$/.test(kids[k].text || '') && groups.at(-1).length && partOf(kids[k + 1])) groups.push([]); else break;
  }
  // 2 kg(x) is a product, and so is 2 mc_1
  if (to === i || /^[([]$/.test(kids[to + 1]?.text || '') || /^m(?:sub|sup|subsup|i)$/.test(kids[to + 1]?.type)) return null;
  const all = groups.map((g, n) => unitsOf(g, n > 0 || groups.length > 1));
  return all.every(Boolean) ? { units: all.flat(), to } : null;
}

/** `formulas`: those of the paper; `own`: its text; `sayAnew(formula, change)` changes one and tells it again. */
function tellItalicUnits(formulas, own, sayAnew) {
  const found = [];
  const used = new Set();
  const [alone, upright] = [new Set(), new Set()];
  const visit = (x, see) => {
    if (!x || typeof x !== 'object') return;
    see(x);
    for (const y of [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'to'].map((key) => x[key])]) visit(y, see);
  };
  for (const x of formulas) {
    visit(x.tree, (y) => (y.kids || []).forEach((k, i) => {
      if (!isNumber(k)) return;
      const [next] = y.kids.slice(i + 1).filter((z) => z.type !== 'mspace');
      const unit = next?.type === 'msup' ? next.base : next;
      if (/^m(?:i|text)$/.test(unit?.type) && (unit.upright || unit.type === 'mtext')) upright.add(unit.text.trim());
      const behind = unitsBehind(y.kids, i);
      if (!behind) return;
      found.push({ x, row: y, number: k, ...behind });
      for (const { parts } of behind.units) for (const p of parts) used.add(p.k.type === 'msup' ? p.k.base : p.k);
    }));
  }
  if (!found.length) return;
  for (const x of formulas) visit(x.tree, (y) => { const letter = letterOf(y); if (letter && !used.has(y)) alone.add(letter); });
  let words = null;
  const isInWords = (unit) => (words ??= own.map(prose).join('\n')).search(new RegExp(`[\\d¤]\\s?${unit}(?![\\p{L}\\d])`, 'u')) >= 0;
  // 10^7 cm, where c and m are letters of the paper too: no product has such a factor
  const isUnit = ({ text }, number) => (text === 'cm' && number.type === 'msup' && number.base.text === '10') || (text.length > 1 ? [...text].some((c) => !alone.has(c)) || text.length > 3 || /^(?:[kMGTmh](?:Hz|Pa|eV)|Hz)$/.test(text) || upright.has(text) || isInWords(text) : !alone.has(text));
  const byFormula = Map.groupBy(found.filter(({ units, number }) => (units.some(({ text }) => text.length > 1) ? units.filter(({ text }) => text.length > 1) : units).every((unit) => isUnit(unit, number))), ({ x }) => x);
  for (const [x, list] of byFormula) sayAnew(x, () => {
    for (const { row, units } of list) for (const { text, parts } of units) {
      const last = parts.at(-1).k;
      const unit = { type: 'mi', text, upright: true };
      const from = row.kids.indexOf(parts[0].k);
      row.kids.splice(from, row.kids.indexOf(last) - from + 1, last.type === 'msup' ? { ...last, base: unit } : unit);
    }
  });
}

/** The sign of an angle as astronomers set it, over the point of a number: 3^\circ.40 and 0^\circ_\cdot4 are 3.40° and 0.4°. */
function joinAngles(formulas, sayAnew) {
  const signOf = (x) => (/^m(?:sup|subsup)$/.test(x?.type) && x.base?.type === 'mn' && /^\d+$/.test(x.base.text) ? x.script || x.high : null);
  const isAngle = (x) => /^[°∘′″]$/.test(signOf(x)?.text || '');
  const isPoint = (x) => x?.type === 'mo' && /^[.·⋅]$/.test(x.text);
  const change = (kids) => {
    let isChanged = false;
    for (let i = 0; i < kids.length; i++) {
      const x = kids[i];
      // the sign of gensymb stands on the line
      const point = x.type === 'mn' && /^\d+$/.test(x.text) && /^[°′″]$/.test(kids[i + 1]?.text || '') && kids[i + 2]?.type === 'mn' && /^\.(\d+)$/.exec(kids[i + 2].text);
      if (point) { kids.splice(i, 3, { ...x, text: `${x.text}.${point[1]}` }, kids[i + 1]); isChanged = true; continue; }
      if (!isAngle(x)) continue;
      const hasPoint = x.type === 'msubsup' && isPoint(x.low);
      if (x.type === 'msubsup' && !hasPoint) continue;
      let to = i + 1;
      if (!hasPoint && isPoint(kids[to])) to++;
      const next = kids[to];
      const digits = next?.type === 'mn' ? new RegExp(hasPoint || to > i + 1 ? '^(\\d+)$' : '^\\.(\\d+)$').exec(next.text)?.[1] : null;
      if (!digits) continue;
      kids.splice(i, to - i + 1, { type: 'msup', base: { ...x.base, text: `${x.base.text}.${digits}` }, script: signOf(x) });
      isChanged = true;
    }
    return isChanged;
  };
  const visit = (x) => {
    if (!x || typeof x !== 'object') return false;
    const own = x.type === 'mrow' ? change(x.kids) : false;
    return [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom'].map((key) => x[key])].map(visit).some(Boolean) || own;
  };
  for (const x of formulas) if (/[°∘′″]/.test(x.mathml || '') && /<mn>\.?\d+<\/mn>/.test(x.mathml)) sayAnew(x, () => visit(x.tree));
}

module.exports = { joinAngles, tellItalicUnits };
