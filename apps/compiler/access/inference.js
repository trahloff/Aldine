/**
 * Rules of inference: a line with what is given above it and what follows from
 * that below. One of them alone may look like a fraction, as "hay dry" over
 * "bale dry" does; beside others that cannot be one, it is a rule as they are.
 */
const { isRule } = require('./speech.js');
const { each } = require('./elements.js');

const isFraction = (x) => x?.type === 'mfrac' && !!x.bar;
/** What may stand beside a rule: blanks, its name, and what parts it from the next one. */
const isBeside = (x) => x.type === 'mspace' || x.type === 'mtext' || (x.type === 'mi' && [...x.text].length > 1) || (x.type === 'mo' && /^[,;.]$/.test(x.text)) || (x.type === 'mrow' && x.kids.every((k) => isBeside(k) || k.type === 'mo'));

/** The fractions of a formula that nothing is reckoned with: they stand by themselves, in a row, or in the cells of a table. */
function standing(x) {
  if (isFraction(x)) return [x];
  if (x?.type === 'mtable') return x.rows.flat().flatMap(standing);
  if (/^m(?:sub|sup|over|under)$/.test(x?.type)) return standing(x.base);
  if (x?.type !== 'mrow') return [];
  const found = [];
  let depth = 0;
  for (const k of x.kids) {
    const sign = k.type === 'mo' ? k.text : '';
    if (sign === '(' || sign === '[') { depth++; continue; }
    if (sign === ')' || sign === ']') { depth--; continue; }
    // the name of a rule in brackets
    if (depth > 0) continue;
    const own = standing(k);
    if (own.length) found.push(...own);
    else if (!isBeside(k)) return [];
  }
  return found;
}

/** The rules of a derivation: what is given for one may be another, down to the leaves. */
const derived = (list) => list.flatMap((x) => [x, ...derived(standing(x.top))]);

/** Tells all rules of a figure as such where one is known to be; `sayAnew(formula, change)` tells a formula again. */
function tellRules(doc, sayAnew) {
  const figures = new Map();
  const add = (key, x) => { if (!figures.has(key)) figures.set(key, []); figures.get(key).push(x); };
  for (const block of doc) each([block], (x) => { if (x.role === 'Formula' && x.tree && x.mathml && /<mfrac/.test(x.mathml)) add(block.role === 'Sect' ? block : x.figure || x, x); });
  for (const formulas of figures.values()) {
    const rules = new Map(formulas.map((x) => [x, derived(standing(x.tree))]));
    const all = [...rules.values()].flat();
    if (!all.some(isRule) || all.every(isRule)) continue;
    for (const [x, own] of rules) if (!own.every(isRule)) sayAnew(x, () => { for (const y of own) y.isInference = true; });
  }
}

/** Marks the fractions that a formula reckons with, q = x ∈ A over B: they are no rules, whatever stands in them. */
function markFractions(tree) {
  // a premise may be a rule beside statements: A → B over B, and B → C
  const premises = (x) => {
    if (x?.type !== 'mrow') return standing(x);
    const parts = [[]];
    for (const k of x.kids) if (k.type === 'mspace') parts.push([]); else parts.at(-1).push(k);
    return [...standing(x), ...parts.filter((p) => p.length === 1).flatMap(([k]) => (k.type === 'mrow' ? premises(k) : standing(k)))];
  };
  const given = (x) => [x, ...premises(x.top).flatMap(given)];
  const rules = new Set(standing(tree).flatMap(given));
  const visit = (x) => {
    if (!x || typeof x !== 'object') return;
    if (isFraction(x) && !rules.has(x)) x.isPart = true;
    for (const y of [...(x.kids || []), ...(x.rows || []).flat(), ...['base', 'script', 'low', 'high', 'top', 'bottom'].map((k) => x[k])]) visit(y);
  };
  visit(tree);
}

module.exports = { markFractions, standing, tellRules };
