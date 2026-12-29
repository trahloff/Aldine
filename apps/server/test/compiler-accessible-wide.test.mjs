/**
 * The writer's work on a WIDE formula — many things in one row, not deeply
 * nested — must stay linear: a long but honest formula is not refused, it is
 * written quickly. These rows made apart(), grouped() and the run-of-letters
 * test quadratic (minutes at 1e5); they are linear now. Time is CPU, not the
 * clock, so a busy machine does not make the test flaky.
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

// Comfortably above the linear cost (~0.25s for 1e5 here) and far below the
// quadratic one (minutes), so it catches a regression without flaking on CI.
const BUDGET = 4000;
const N = 100_000;

const letters = { type: 'mrow', kids: Array.from({ length: N }, () => ({ type: 'mi', text: 'x' })) };
check(cpu(() => mathml(letters)) < BUDGET, `a row of ${N} letters is written in linear time`);

const gaps = [];
for (let i = 0; i < N; i++) { gaps.push({ type: 'mi', text: 'x' }, { type: 'mspace' }); }
check(cpu(() => apart(gaps)) < BUDGET, `a row of ${N} gaps is parted in linear time`);

const pairs = [];
const M = N >> 2;
for (let i = 0; i < M; i++) pairs.push({ type: 'mo', text: '(', pair: i }, { type: 'mi', text: 'x' }, { type: 'mo', text: ')', pair: i });
check(cpu(() => mathml({ type: 'mrow', kids: pairs })) < BUDGET, `${M} marked bracket pairs in a row are grouped in linear time`);

// every step a formula goes through, over rows in which some step once looked again and again at all the rest
const { interpret, joinThousands } = require(path.join(access, 'meaning.js'));
const { clarify } = require(path.join(access, 'clarify.js'));
const { speech } = require(path.join(access, 'speech.js'));
const { factsOf, tell } = require(path.join(access, 'paper.js'));
const mi = (text) => ({ type: 'mi', text });
const mo = (text) => ({ type: 'mo', text });
const mn = (text) => ({ type: 'mn', text });
const above = (base, script) => ({ type: 'msup', base, script });
const half = { type: 'mfrac', bar: true, top: mi('a'), bottom: mi('b') };
const WIDE = 40_000;
const wide = {
  'open brackets': [mo('(')], 'open brackets of all kinds': [mo('['), mo('('), mo('{')], bars: [mo('|')], 'bars of a relation': [mo('∣')], 'double bars': [mo('‖')], 'bars and letters': [mi('a'), mo('|')], 'fractions between bars': [half, mo('|')],
  'closing angles': [mo('|'), mo('⟩')], 'calls with a power': [above(mi('F'), mn('0')), mo('(')], colons: [mo('{'), mi('a'), mo(':')], thousands: [mn('1'), mo(','), mn('000'), mi('a')], definitions: [mi('a'), mo(':'), mo('=')], quantifiers: [mo('∃'), mo('!')],
  'first ones': [above(mi('x'), mn('1')), mo('+')], arrows: [mo(':'), mo('→')], 'pairs in brackets': [mo('('), mi('a'), mo(','), mi('a'), mo(')'), mo('⊆')],
  'minus signs': [mi('a'), mo('−')], maps: [mi('f'), mo(':')], relations: [mo('∼'), mo('|')], ordinals: [mi('n'), above(mo(')'), { type: 'mtext', text: 'th' })],
};
for (const [name, unit] of Object.entries(wide)) {
  const formula = { type: 'mrow', kids: Array.from({ length: WIDE }, (_, i) => structuredClone(unit[i % unit.length])) };
  const ms = cpu(() => { joinThousands(formula); const tree = clarify(interpret(formula)); speech(tree); mathml(tree, true); tell(tree, factsOf([tree])); });
  check(ms < BUDGET, `a row of ${WIDE} ${name} took ${ms | 0} ms`);
}
// a flat row may still nest as deep as it is wide
const nested = { type: 'mrow', kids: Array.from({ length: WIDE }, (_, i) => mo(i < WIDE / 2 ? '(' : ')')) };
check(cpu(() => mathml(clarify(interpret(nested)))) < BUDGET, 'brackets in brackets are written in linear time');

console.log('compiler-accessible-wide: ok');
