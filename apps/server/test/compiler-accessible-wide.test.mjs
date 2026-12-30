/**
 * The writer's work on a WIDE formula — many things in one row, not deeply
 * nested — must stay linear: a long but honest formula is not refused, it is
 * written quickly. Each step works on a row and on one TIMES as long, and what
 * counts is how much longer it takes: that is the same on a slow machine. Time
 * is CPU, not the clock, so a busy machine does not make the test flaky.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { check } from './assert.mjs';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { mathml, apart } = require(path.join(access, 'mathml.js'));

/** CPU milliseconds `fn` burns. */
const cpu = (fn) => { const a = process.cpuUsage(); fn(); const d = process.cpuUsage(a); return (d.user + d.system) / 1000; };

const SHORT = 3_500;
const TIMES = 8;
/**
 * Linear work takes TIMES as long, quadratic TIMES² = 64. Measured beside load
 * on Node 22 and 24: linear steps up to 13 times, a quick quadratic one 28.
 */
const MOST = 20;
/** Below this, in milliseconds, the garbage collector decides how long a step takes. */
const SMALL = 200;
/**
 * A row twice as long again takes a linear step twice as long and a quadratic
 * one four times. The collector alone can make 8 ms into 212 over TIMES the
 * length, where only the longer row outgrows the space for new objects.
 */
const GROWS = 3;
/** No step may take this long on any machine. */
const NET = 30_000;

/** `steps`: name to function, one after the other over what `make(n)` gives. */
function isLinear(name, make, steps) {
  const least = {};
  let slow = [];
  // The long row first: then the short one finds compiled code; that several times, as one collection of garbage
  // in it hides a slow step. And only a step that is slow in every round is slow.
  for (let round = 0; round < 6; round++) {
    for (const n of [SHORT * TIMES, SHORT, SHORT, SHORT]) {
      const row = make(n);
      for (const [step, work] of Object.entries(steps)) {
        const ms = cpu(() => work(row));
        check(ms < NET, `${name}: ${step} took ${ms | 0} ms for ${n}`);
        (least[step] ??= {})[n] = Math.min(ms, least[step][n] ?? Infinity);
      }
    }
    slow = Object.entries(least).filter(([, ms]) => ms[SHORT * TIMES] > SMALL && ms[SHORT * TIMES] > MOST * ms[SHORT]);
    if (!slow.length) return;
  }
  const twice = {};
  for (let round = 0; round < 3; round++) {
    const row = make(SHORT * TIMES * 2);
    for (const [step, work] of Object.entries(steps)) {
      const ms = cpu(() => work(row));
      check(ms < NET, `${name}: ${step} took ${ms | 0} ms for ${SHORT * TIMES * 2}`);
      twice[step] = Math.min(ms, twice[step] ?? Infinity);
    }
  }
  // more than the square of TIMES is no collector's doing
  slow = slow.filter(([step, ms]) => ms[SHORT * TIMES] > TIMES ** 2 * ms[SHORT] || twice[step] > GROWS * ms[SHORT * TIMES]);
  if (!slow.length) return;
  check(false, `${name}: not linear, ${slow.map(([step, ms]) => `${step} took ${ms[SHORT] | 0} ms for ${SHORT} and ${ms[SHORT * TIMES] | 0} ms for ${SHORT * TIMES}`).join(', ')}`);
}

/** structuredClone takes longer than what is measured. */
const copy = (x) => (Array.isArray(x) ? x.map(copy) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, copy(v)])) : x);
const rowOf = (unit) => (n) => ({ type: 'mrow', kids: Array.from({ length: n }, (_, i) => copy(unit[i % unit.length])) });

isLinear('letters', rowOf([{ type: 'mi', text: 'x' }]), { mathml });
isLinear('gaps', rowOf([{ type: 'mi', text: 'x' }, { type: 'mspace' }]), { apart: (row) => apart(row.kids) });
isLinear('marked bracket pairs', (n) => ({ type: 'mrow', kids: Array.from({ length: n / 4 }, (_, pair) => [{ type: 'mo', text: '(', pair }, { type: 'mi', text: 'x' }, { type: 'mo', text: ')', pair }]).flat() }), { mathml });

// every step a formula goes through, over rows in which some step once looked again and again at all the rest
const { interpret, joinThousands } = require(path.join(access, 'meaning.js'));
const { clarify } = require(path.join(access, 'clarify.js'));
const { speech } = require(path.join(access, 'speech.js'));
const { factsOf, tell } = require(path.join(access, 'paper.js'));
const { reasonsIn, weigh } = require(path.join(access, 'evidence.js'));
const { knownFrom, weighPowers } = require(path.join(access, 'powers.js'));
const mi = (text) => ({ type: 'mi', text });
const mo = (text) => ({ type: 'mo', text });
const mn = (text) => ({ type: 'mn', text });
const above = (base, script) => ({ type: 'msup', base, script });
const half = { type: 'mfrac', bar: true, top: mi('a'), bottom: mi('b') };
const wide = {
  'open brackets': [mo('(')], 'open brackets of all kinds': [mo('['), mo('('), mo('{')], bars: [mo('|')], 'bars of a relation': [mo('∣')], 'double bars': [mo('‖')], 'bars and letters': [mi('a'), mo('|')], 'fractions between bars': [half, mo('|')],
  'closing angles': [mo('|'), mo('⟩')], 'calls with a power': [above(mi('F'), mn('0')), mo('(')], colons: [mo('{'), mi('a'), mo(':')], thousands: [mn('1'), mo(','), mn('000'), mi('a')], definitions: [mi('a'), mo(':'), mo('=')], quantifiers: [mo('∃'), mo('!')],
  'squares of capitals': [above(mi('A'), mn('2')), mo('+')], 'powers of brackets': [mo('('), mi('A'), above(mo(')'), mn('2')), mo('+')], 'brackets with a power each': [mo('('), above(mo(')'), mi('k'))], sums: [mo('∑'), above(mi('x'), mi('k'))], 'members with a power': [above(mi('A'), mi('n')), mo('∈')],
  'first ones': [above(mi('x'), mn('1')), mo('+')], arrows: [mo(':'), mo('→')], 'pairs in brackets': [mo('('), mi('a'), mo(','), mi('a'), mo(')'), mo('⊆')],
  'minus signs': [mi('a'), mo('−')], maps: [mi('f'), mo(':')], relations: [mo('∼'), mo('|')], lattices: [mi('a'), mo('∧')], signatures: [mo('+'), mo(','), mo('−'), mo(',')], 'signs of three bars': [mi('a'), mo('≡')], tildes: [mi('a'), mo('∼')], ordinals: [mi('n'), above(mo(')'), { type: 'mtext', text: 'th' })],
};
const steps = {
  joinThousands: (row) => { joinThousands(row); },
  interpret: (row) => { row.tree = interpret(row); },
  clarify: (row) => { row.tree = clarify(row.tree); },
  speech: (row) => { speech(row.tree); },
  mathml: (row) => { mathml(row.tree, true); },
  factsOf: (row) => { row.facts = factsOf([row.tree]); },
  tell: (row) => { tell(row.tree, row.facts); },
  weigh: (row) => { weigh(row.tree, reasonsIn(['nothing'])); },
  weighPowers: (row) => { weighPowers(row.tree, knownFrom([row.tree])); },
};
for (const [name, unit] of Object.entries(wide)) isLinear(name, rowOf(unit), steps);
// a flat row may still nest as deep as it is wide
// and so may what stands above a letter
isLinear('bars and quotients above a letter', (n) => ({ type: 'mrow', kids: [above(mi('x'), { type: 'mrow', kids: Array.from({ length: n }, (_, i) => [mo('|'), mi('a'), mo('|'), mo('/')][i % 4]) }), mi('y')] }), { weighPowers: (row) => { weighPowers(row, knownFrom([row])); } });
isLinear('powers in brackets in brackets', (n) => ({ type: 'mrow', kids: Array.from({ length: n }, (_, i) => (i < n / 2 ? mo('(') : above(mo(')'), mn('2')))) }), { weighPowers: (row) => { weighPowers(row, knownFrom([row])); } });
isLinear('brackets in brackets', (n) => ({ type: 'mrow', kids: Array.from({ length: n }, (_, i) => mo(i < n / 2 ? '(' : ')')) }), { interpret: steps.interpret, clarify: steps.clarify, mathml: (row) => { mathml(row.tree); } });

// and a long paper: a page for each hundred letters
const { checkPages } = require(path.join(access, 'audit.js'));
const book = (n) => {
  const pages = Array.from({ length: n / 100 }, () => ({}));
  const streams = pages.map((page) => ({ page }));
  return { pages, pieces: Array.from({ length: n * 5 }, (_, i) => ({ kind: 'G', text: 'x', px: 0, stream: streams[Math.floor(i / 500)] })) };
};
isLinear('letters of a book', book, { checkPages: (placed) => checkPages(placed, new Set(placed.pieces), new Set(), () => {}) });

// and a long paragraph, behind which a note may stand, without a raised mark and with one at its end
const { block, leaf } = require(path.join(access, 'elements.js'));
const { findTypedNotes } = require(path.join(access, 'tablenotes.js'));
const stream = {};
const paragraph = (n, more = []) => block('P', [leaf([...Array.from({ length: n }, (_, i) => ({ kind: 'G', text: 'x', size: 10, y: 0, stream, space: i % 6 === 5 })), ...more])]);
const mark = { kind: 'G', text: '1', size: 7, y: 4, stream };
isLinear('letters of a paragraph', (n) => [block('H', [], { heading: true }), paragraph(n * 2), paragraph(6)], { findTypedNotes });
isLinear('letters before a mark', (n) => [block('H', [], { heading: true }), paragraph(n * 2, [mark]), paragraph(6)], { findTypedNotes });

console.log('compiler-accessible-wide: ok');
