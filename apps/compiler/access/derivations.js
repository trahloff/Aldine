/**
 * Derivations that a package puts together from boxes and lines, as bussproofs
 * does: TeX tells only the formulas, one after the other. What stands above a
 * line and what below it is read from the page.
 */
const { maxOf, minOf } = require('./lists.js');

/** The signs of a tree, one after the other. */
const textIn = (x) => (!x ? '' : x.kids ? x.kids.map(textIn).join('') : x.text || '');
/** Farther above or below its line than this many heights of a letter, words are of no rule of it. */
const [ABOVE, BELOW] = [1.05, 1.7];

/**
 * The rules that lines draw among `units`, { x0, x1, y0, y1, size, tree } by
 * their place: [{ tree, units, lines }], each with all that stands above it.
 */
function derivationsOf(all, lines) {
  // a name stands beside a line, at its height: it is neither given nor follows, although it may be near the next line too
  const isBeside = (u, line) => { const gap = Math.max(u.x0 - line.x1, line.x0 - u.x1); return Math.abs(u.y0 + 0.3 * u.size - line.y) < 0.35 * u.size && gap > -1 && gap < 1.5 * u.size; };
  const names = new Set(all.filter((u) => lines.some((line) => isBeside(u, line))));
  const units = all.filter((u) => !names.has(u));
  const isWithin = (u, line) => (u.x0 + u.x1) / 2 > line.x0 - 2 && (u.x0 + u.x1) / 2 < line.x1 + 2;
  const next = (line, isAbove) => {
    const own = units.filter((u) => isWithin(u, line) && (isAbove ? u.y0 > line.y - 1 && u.y0 - line.y < ABOVE * u.size : u.y0 < line.y && line.y - u.y0 < BELOW * u.size));
    return own.sort((a, b) => a.x0 - b.x0);
  };
  const rules = lines.map((line) => ({ line, below: next(line, false), above: next(line, true) })).filter((r) => r.below.length);
  // a line further up that holds the conclusion of another rule is that rule's; what stands higher is read with it
  const ruleOf = (u) => rules.find((r) => r.below.includes(u));
  // a name stands beside the line of its rule, the nearest one
  const gapTo = (u, { line }) => { const gap = Math.max(u.x0 - line.x1, line.x0 - u.x1); return Math.abs(u.y0 + 0.3 * u.size - line.y) < 0.7 * u.size && gap > -1 && gap < 4 * u.size ? gap : Infinity; };
  const nameOf = (rule) => all.filter((u) => gapTo(u, rule) < Infinity && rules.every((r) => gapTo(u, r) >= gapTo(u, rule) && !r.below.includes(u) && !r.above.includes(u)));
  // A, dots and B below each other: from A comes B, and no line stands between
  const isDots = (u) => /^[⋮︙]$/.test(textIn(u.tree));
  const over = (u) => units.filter((v) => v !== u && v.y0 > u.y1 && v.y0 - u.y1 < 1.6 * Math.max(u.size, v.size) && ((v.x0 + v.x1 > 2 * u.x0 - 4 && v.x0 + v.x1 < 2 * u.x1 + 4) || (u.x0 + u.x1 > 2 * v.x0 && u.x0 + u.x1 < 2 * v.x1)) && !lines.some((l) => l.y > u.y1 && l.y < v.y0 && isWithin(u, l))).sort((a, b) => a.y0 - b.y0)[0];
  const used = new Set();
  const named = new Set();
  const build = (rule) => {
    used.add(rule);
    const taken = [...rule.below];
    const kids = [];
    const own = [rule.line];
    const seen = new Set();
    for (const u of rule.above) {
      const inner = ruleOf(u);
      if (inner && used.has(inner) && !seen.has(inner)) continue;
      if (kids.length && !seen.has(inner)) kids.push({ type: 'mspace' });
      if (!inner) {
        const made = reached(u);
        kids.push(made.tree);
        taken.push(...made.units);
        own.push(...made.lines);
        continue;
      }
      if (seen.has(inner)) continue;
      seen.add(inner);
      const made = build(inner);
      kids.push(made.tree);
      taken.push(...made.units);
      own.push(...made.lines);
    }
    const names = nameOf(rule).filter((u) => !named.has(u));
    names.forEach((u) => named.add(u));
    taken.push(...names);
    const row = (list) => (list.length === 1 ? list[0] : { type: 'mrow', kids: list });
    const fraction = { type: 'mfrac', top: row(kids), bottom: row(rule.below.map((u) => u.tree)), bar: true, isInference: true };
    return { tree: names.length ? { type: 'mrow', kids: [fraction, { type: 'mspace' }, ...names.map((u) => u.tree)] } : fraction, units: taken, lines: own };
  };
  /** What a premise is reached from by dots, with it. */
  function reached(u) {
    const dots = over(u);
    const from = dots && isDots(dots) ? over(dots) : null;
    // dots above it and nothing over them: some derivation of it
    if (dots && isDots(dots) && !from) return { tree: { type: 'mrow', kids: [dots.tree, u.tree] }, units: [dots, u], lines: [] };
    if (!from) return { tree: u.tree, units: [u], lines: [] };
    const inner = ruleOf(from);
    const made = inner && inner.below.length === 1 && !used.has(inner) ? build(inner) : inner ? null : reached(from);
    if (!made) return { tree: u.tree, units: [u], lines: [] };
    return { tree: { type: 'mrow', kids: [made.tree, dots.tree, u.tree] }, units: [...made.units, dots, u], lines: made.lines };
  }
  const isUnder = (rule) => rules.some((r) => r !== rule && r.above.some((u) => rule.below.includes(u)));
  const found = [];
  // from below, so that a rule above dots is told where they lead
  for (const rule of rules.filter((r) => !isUnder(r)).sort((a, b) => a.line.y - b.line.y)) if (!used.has(rule)) found.push(build(rule));
  return found.sort((a, b) => lines.indexOf(a.lines[0]) - lines.indexOf(b.lines[0]));
}

/** Where pieces of text stand together. */
const boxOf = (pieces) => { const own = pieces.filter((p) => p.py !== undefined && p.px !== undefined); return own.length ? { stream: own[0].stream, x0: minOf(own.map((p) => p.px)), x1: maxOf(own.map((p) => p.px2 ?? p.px)), y0: minOf(own.map((p) => p.py)), y1: maxOf(own.map((p) => p.py)), size: maxOf(own.map((p) => p.size)) } : null; };

module.exports = { boxOf, derivationsOf };
