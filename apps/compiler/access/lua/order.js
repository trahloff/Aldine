/**
 * Reading order and drawing order. marks.lua notes a page in reading order,
 * with what runs from right to left between '<' and '>' and what runs from left
 * to right inside it between '(' and ')'. LuaTeX draws in reading order, XeTeX
 * always from left to right.
 */
const { replace } = require('../lists.js');

/** The pieces of a page as the engine draws them; each character knows its reading order, counted from `order`, and whether it is in a stretch from right to left. */
function asDrawn(page, leftToRight, order = 0) {
  const root = { items: [], reversed: false };
  const open = [root];
  let stretch = false;
  let spaced = false;
  for (const x of page) {
    if (x.kind === '<' || x.kind === '(') {
      const inner = { items: [], reversed: x.kind === '<', stretch };
      stretch ||= inner.reversed;
      open.at(-1).items.push(inner);
      open.push(inner);
    } else if (x.kind === '>' || x.kind === ')') {
      if (open.length > 1) stretch = open.pop().stretch;
    } else {
      if (x.kind === 'S') spaced = true;
      if (x.kind === 'G') { Object.assign(x, { order: order++, spaced, stretch }); spaced = false; }
      open.at(-1).items.push(x);
    }
  }
  const out = [];
  const draw = ({ items, reversed }) => {
    for (const x of reversed && leftToRight ? turned(items) : items) {
      if (x.items) draw(x); else out.push(x);
    }
  };
  draw(root);
  return out;
}

const NUMBER = /^\p{Nd}+$/u;
const LATIN = /^\p{Script=Latin}+$/u;
const IN_NUMBER = /^[.,:/\u066b\u066c]$/;

/** The items of a stretch from right to left as XeTeX draws them: a number and a Latin word in it run from left to right. */
function turned(items) {
  const out = [];
  const is = (x, kind) => x?.kind === 'G' && kind.test(x.text ?? x.meaning ?? '');
  for (let i = 0, end; i < items.length; i = end) {
    end = i + 1;
    const kind = [NUMBER, LATIN].find((k) => is(items[i], k));
    while (kind && (is(items[end], kind) || (kind === NUMBER && is(items[end], IN_NUMBER) && is(items[end + 1], kind)))) end++;
    replace(out, 0, 0, items.slice(i, end));
  }
  return out;
}

const LIGATURES = /[\ufb00-\ufb06]/g;
const ARABIC_SHAPE = /[\ufb50-\ufdff\ufe70-\ufefc]/;
const SPACING = /^[\u00a8\u00af\u00b4\u00b8\u02d8-\u02dd]$/; // accents by themselves
const plain = (t) => t.replace(LIGATURES, (c) => c.normalize('NFKC'));

/**
 * What characters of the PDF read together: Map of the first one's number to
 * { count, text }. glyphs: the run's characters as drawn; to: for each character
 * of the PDF its number there, or -1; pageOf: its page; own: the meaning the PDF
 * gives it. A right-to-left stretch is one group, and so are
 * neighbours that need it: some readers skip the second of two groups in a row.
 */
function readTogether(glyphs, to, pageOf, own) {
  const out = new Map();
  const text = (k) => {
    const g = glyphs[to[k]];
    let first = to[k];
    while (first && glyphs[first].goesOn) first--;
    if (g.goesOn && (glyphs[first].text ?? glyphs[first].meaning) !== undefined) return '';
    return g.text ?? g.meaning ?? (SPACING.test(own(k)) ? own(k) : own(k)?.normalize('NFKC'));
  };
  const inCluster = (j) => glyphs[j].goesOn || glyphs[j + 1]?.goesOn;
  const needs = (k) => inCluster(to[k]) || ARABIC_SHAPE.test(own(k)) || plain(text(k) ?? '') !== plain(glyphs[to[k]].meaning ?? own(k) ?? '');
  for (let i = 0; i < to.length; i++) {
    const g = glyphs[to[i]];
    if (!g || !(g.stretch || needs(i))) continue;
    let end = i + 1;                          // after the last one of the group
    let last = to[i];
    const group = [i];
    for (let k = i + 1; k < to.length && pageOf(k) === pageOf(i); k++) {
      if (to[k] < 0) continue;
      const next = glyphs[to[k]];
      if (next.moment !== g.moment || !next.stretch !== !g.stretch || !(g.stretch || (to[k] === last + 1 && needs(k)))) break;
      group.push(k);
      last = to[k];
      end = k + 1;
    }
    if (g.stretch) group.sort((a, b) => glyphs[to[a]].order - glyphs[to[b]].order);
    const known = group.every((k) => text(k) !== undefined);
    const whole = known && group.map((k, n) => (n && glyphs[to[k]].spaced ? ' ' : '') + text(k)).join('').trim();
    const says = group.map((k) => own(k) ?? '?').join('');
    if (whole && (g.stretch || plain(says) !== plain(whole))) out.set(i, { count: end - i, text: whole });
    i = end - 1;
  }
  return out;
}

module.exports = { asDrawn, readTogether, ARABIC_SHAPE };
