/**
 * What the packages for chemistry set and draw: chemformula makes each index
 * a small formula of its own, moved up or down by its box, and draws its
 * arrows and bonds with TikZ, so that TeX knows of no sign there. mhchem's
 * arrows are signs, which only among substances say what they do.
 */
const { isText } = require('./elements.js');
const { holdsSubstance } = require('./meaning.js');
const { SPACING } = require('./mathlist.js');

const nothing = () => ({ type: 'mrow', kids: [] });
const isBlank = (x) => SPACING.has(x.t) || x.t === '$' || x.t === 'style';
/** The characters of a list that is nothing but boxes around one text: [2, –]. */
function textIn(list) {
  const inner = (list || []).filter((x) => !isBlank(x));
  if (inner.length && inner.every((x) => x.c !== undefined)) return inner;
  return inner.length === 1 && /^[hv]b$/.test(inner[0].t) ? textIn(inner[0].l) : null;
}
/** The text of a formula that chemformula makes for an index: \scriptstyle\text{2}. */
function indexIn(list) {
  if (!(list?.length > 1) || list.slice(0, -1).some((x) => x.t !== 'style') || list.at(-2).s < 2) return null;
  const all = list.at(-1);
  const [box] = all.n?.m || [];
  const inner = all.t === 'ord' && !all.u && !all.b && all.n?.m?.length === 1 && box.t === 'ch' && box.l.length === 1 && box.l[0];
  return inner?.t === 'ord' && inner.n?.x ? textIn(inner.n.x) : null;
}

const CHARGE = /^(\d*)([+−–-])$/;
/** An index as a tree: 2, 2−, II, n. */
function treeOf(text) {
  const [, count, sign] = CHARGE.exec(text) || [];
  if (sign) { const mark = { type: 'mo', text: sign === '+' ? '+' : '−', role: 'ord' }; return count ? { type: 'mrow', kids: [{ type: 'mn', text: count }, mark] } : mark; }
  return { type: /^\d+$/.test(text) ? 'mn' : 'mtext', text };
}
/** An index that `pieces` set, with nothing it stands at; `line`: the pieces before and behind it, the nearest first. Null where nobody can tell whether it is raised. */
function indexOf(pieces, line) {
  const text = pieces.filter(isText);
  const [first] = text;
  // the line before it may end right above
  const isNear = (p) => Math.abs(p.y - first.y) < 0.7 * p.size && Math.min(Math.abs(p.px2 - first.px), Math.abs(p.px - first.px2)) < 2 * p.size;
  const beside = first && line.find((p) => isText(p) && p.text?.trim() && p.stream === first.stream && p.size > 1.15 * first.size && isNear(p));
  // the n of \min_{A \boldsymbol{\textsf{n}} = f} is such a formula too, and stands in the line of its neighbours
  const last = text.at(-1);
  const isInLine = first && line.some((p) => !pieces.includes(p) && isText(p) && p.text?.trim() && p.stream === first.stream && Math.abs(p.y - first.y) < 0.05 * first.size && Math.min(Math.abs(p.px2 - first.px), Math.abs(p.px - last.px2)) < 0.5 * first.size);
  if (!beside || isInLine || Math.abs(beside.y - first.y) < 0.05 * beside.size) return null;
  const script = treeOf(text.map((p) => p.text).join('').trim());
  return { type: first.y > beside.y ? 'msup' : 'msub', base: nothing(), script, isIndex: true };
}

const PARTS = /\d+(?:[.,/]\d+)*|\p{L}+|\s+|[^\p{L}\d\s]/gu;
const isIndex = (x) => !!x?.isIndex && !x.base.kids?.length;
/** The text of a reaction as the parts of a formula, 2 H + SO, each index at its letters. */
function joinReactions(x) {
  if (!x || typeof x !== 'object') return;
  for (const y of [x.base, x.script, x.low, x.high, x.top, x.bottom, ...(x.rows || []).flat(), ...(x.kids || [])]) joinReactions(y);
  if (!x.kids?.some((k) => k.isIndex || k.isReaction)) return;
  const out = [];
  const parts = x.kids.flatMap((k) => (k.type !== 'mtext' || k.said ? [k] : [...k.text.matchAll(PARTS)].map(([s]) => (/^\s/.test(s) ? null : /^\d/.test(s) ? { type: 'mn', text: s } : /^\p{L}$/u.test(s) ? { type: 'mi', text: s, upright: true } : /^\p{L}/u.test(s) ? { type: 'mtext', text: s } : { type: 'mo', text: s, role: s === '+' ? 'bin' : 'ord' }))));
  const isGap = (k) => !k || k.type === 'mspace';
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i];
    if (isGap(k)) continue;
    if (!isIndex(k)) { out.push(k); continue; }
    // a small gap may stand before the indices of what is before them, and none behind those of a nucleus
    let to = i;
    while (parts[to + 1] && isIndex(parts[to + 1])) to++;
    const run = parts.slice(i, to + 1);
    const last = out.at(-1);
    const of = (type) => run.find((y) => y.type === type)?.script;
    const [low, high] = [of('msub'), of('msup')];
    const holds = last && !last.isReaction && (last.type !== 'mo' || /^[)\]]$/.test(last.text));
    const next = parts[to + 1];
    if (/^m(i|text)$/.test(next?.type) && !next.said && (!holds || isGap(parts[i - 1]))) out.push(low && high ? { type: 'msubsup', base: nothing(), low, high } : run[0]);
    else if (holds && run.length === (low ? 1 : 0) + (high ? 1 : 0)) out[out.length - 1] = low && high ? { type: 'msubsup', base: last, low, high } : { type: low ? 'msub' : 'msup', base: last, script: low || high };
    else out.push(...run);
    i = to;
  }
  x.kids = out;
}

/** A path that is one straight line from left to right or back: [x0, x1, y]. */
const shaftOf = ({ path, op }) => { const p = path.flatMap((s) => s.points); return /^[Ss]$/.test(op) && p.length === 2 && path[1].op === 'l' && Math.abs(p[0][1] - p[1][1]) < 0.05 && Math.abs(p[0][0] - p[1][0]) > 2 ? [Math.min(p[0][0], p[1][0]), Math.max(p[0][0], p[1][0]), p[0][1]] : null; };
/** The round or square end of a line, thicker than nothing and wider than it is long. */
const isCap = ({ path, op }) => { const p = path.flatMap((s) => s.points); const wide = (i) => Math.max(...p.map((q) => q[i])) - Math.min(...p.map((q) => q[i])); return /^f\*?$/i.test(op) && !path.some((s) => s.op === 'c') && wide(0) < 0.9 && wide(1) < 0.9; };
const isSlash = ({ path, op }) => { const p = path.flatMap((s) => s.points); return /^[Ss]$/.test(op) && p.length === 2 && Math.abs(p[0][1] - p[1][1]) > 1; };
const BONDS = [null, 'single bond', 'double bond', 'triple bond'];

/**
 * What the strokes of a drawing are among substances: { sign } an arrow,
 * { said } a bond or a dot, with the height `y` it lies at. Null for anything else.
 */
function strokesOf(pieces) {
  const all = pieces.flatMap((p) => p.shapes || []).map((s) => ({ ...s, path: s.path.slice(Math.max(0, s.path.findIndex((q) => q.op !== 'm') - 1)) })).filter((s) => s.path.some((q) => q.op !== 'm') && !isCap(s));
  const shafts = all.map(shaftOf).filter(Boolean);
  const rest = all.filter((s) => !shaftOf(s));
  const slashes = rest.filter(isSlash);
  const heads = rest.filter((s) => !isSlash(s));
  if (!all.length) return null;
  if (!shafts.length) {
    const p = heads.length === 1 && /^f\*?$/i.test(heads[0].op) && heads[0].path.filter((q) => q.op === 'c').length === 4 && heads[0].path.flatMap((q) => q.points);
    const width = p ? Math.max(...p.map(([x]) => x)) - Math.min(...p.map(([x]) => x)) : Infinity;
    return width < 3 ? { said: 'dot', y: p[0][1] } : null;
  }
  const y = shafts.reduce((sum, s) => sum + s[2], 0) / shafts.length;
  const isDotted = all.some((s) => s.dashes?.length);
  if (!heads.length) return slashes.length || shafts.length > 3 ? null : isDotted ? (shafts.length === 1 ? { said: 'dotted bond', y } : null) : { said: BONDS[shafts.length], y };
  // a head: at which end of its line, and on which side of it
  const ends = heads.map((s) => {
    const p = s.path.flatMap((q) => q.points);
    if (!/^[bf]\*?$/i.test(s.op) || s.path.length < 4) return null;
    const [low, high] = [Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))];
    const shaft = shafts.find((l) => l[2] > low - 0.1 && l[2] < high + 0.1 && Math.min(Math.abs(p[0][0] - l[0]), Math.abs(p[0][0] - l[1])) < 0.6);
    if (!shaft) return null;
    return `${Math.abs(p[0][0] - shaft[0]) < 0.6 ? '<' : '>'}${high > shaft[2] + 0.4 && low < shaft[2] - 0.4 ? '' : high > shaft[2] + 0.4 ? '^' : '_'}`;
  });
  const [ways, upper] = [ends.slice().sort().join(' '), Math.max(...shafts.map((s) => s[2]))];
  const sign = { 1: { '>': '⟶', '<': '⟵', '< >': '⟷' }, 2: { '< >': '⇄', '<_ >^': '⇌', '<^ >_': '⇋' } }[shafts.length]?.[ways];
  if (!sign || (slashes.length && (shafts.length > 1 || slashes.length > 2))) return null;
  return { sign: slashes.length ? { '⟶': '↛', '⟵': '↚', '⟷': '↮' }[sign] : sign, y: shafts.length > 1 ? (upper + Math.min(...shafts.map((s) => s[2]))) / 2 : y };
}

const isLone = (tree) => (tree?.type === 'mrow' && tree.kids.length === 1 ? tree.kids[0] : tree);
/** Says what an arrow does among substances. `isMade`: the package has made this formula of it alone. */
function tellReactions(tree, isMade) {
  const visit = (kids) => {
    for (const k of kids) {
      if (k.text === '⇌' && !k.said) k.said = 'in equilibrium with';
      else if (k.text === '⟶' && !k.said) k.said = 'yields';
      else if (k.text === '↛' && !k.said) k.said = 'does not yield';
    }
  };
  const one = isLone(tree);
  if (one?.type === 'mo' && isMade) visit([one]);
  else if (tree?.kids && (holdsSubstance(tree.kids) || tree.kids.some((k) => k.isReaction))) visit(tree.kids);
  for (const y of tree?.rows?.flat() || tree?.kids || []) if (y?.kids || y?.rows) tellReactions(y, false);
}

module.exports = { indexIn, indexOf, joinReactions, strokesOf, tellReactions };
