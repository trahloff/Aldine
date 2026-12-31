/**
 * What was said of a formula is kept as long as nothing in its tree changes
 * (remember.js). A change that goes unnoticed would leave old words in the PDF:
 * here is one of each kind, at the top and deep below, and each is heard.
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { remembered, forget } = require(path.join(access, 'remember.js'));
const { speech } = require(path.join(access, 'speech.js'));
const { mathml } = require(path.join(access, 'mathml.js'));

const mi = (text, more) => ({ type: 'mi', text, ...more });
const tree = () => ({ type: 'mrow', kids: [mi('x'), { type: 'mo', text: '=' }, { type: 'mfrac', bar: true, top: { type: 'msup', base: mi('a'), script: { type: 'mn', text: '2' } }, bottom: { type: 'mtable', rows: [[mi('b'), null], [mi('c')]] } }] });

let asked = 0;
const say = remembered((x, how) => { asked++; return `${JSON.stringify(x)}${how ? ' how' : ''}`; });
const x = tree();
eq([say(x), say(x), asked], [JSON.stringify(x), JSON.stringify(x), 1], 'the same tree is told once');
eq([say(x, true), asked], [`${JSON.stringify(x)} how`, 2], 'told in another way it is told anew');
say(x);
const { top, bottom } = x.kids[2];
const CHANGES = {
  'a word for a sign': () => { x.kids[1].said = 'is'; },
  'another word': () => { x.kids[1].said = 'equals'; },
  'no word': () => { delete x.kids[1].said; },
  'an empty word': () => { x.kids[1].said = ''; },
  'a mark that holds': () => { top.script.upper = true; },
  'a mark that does not': () => { top.script.upper = false; },
  'a mark that is not known': () => { top.script.upper = undefined; },
  'another letter below a table': () => { bottom.rows[1][0].text = 'd'; },
  'a cell where none was': () => { bottom.rows[0][1] = mi('e'); },
  'a cell taken away': () => { bottom.rows[0][1] = null; },
  'a cell in the next row': () => { bottom.rows[1].push(bottom.rows[0].pop()); },
  'one more in a row': () => { x.kids.push(mi('y')); },
  'two that change places': () => { x.kids.reverse(); },
  'a number': () => { x.lines = 2; },
  'a number with a part': () => { x.lines = 2.5; },
  'the number as text': () => { x.lines = '2.5'; },
  'a row of nothing': () => { x.kids.push({ type: 'mrow', kids: [] }); },
};
for (const [what, change] of Object.entries(CHANGES)) {
  const before = asked;
  change();
  eq([say(x), asked, say(x), asked], [JSON.stringify(x), before + 1, JSON.stringify(x), before + 1], what);
}
let before = asked;
forget();
say(x);
eq(asked, before + 1, 'all is forgotten');
// of what no print can be taken nothing is kept
x.kids[0].seen = new Set();
before = asked;
say(x);
say(x);
eq(asked, before + 2, 'a set is looked into by nobody');

// nor of a tree that goes on and on, which is no reason to fail
let deep = mi('z');
for (let i = 0; i < 50_000; i++) deep = { type: 'mrow', kids: [deep] };
const count = remembered(() => ++asked);
before = asked;
eq([count(deep), count(deep)], [before + 1, before + 2], 'a tree too deep is told each time');

const ring = tree();
ring.kids[2].top.of = ring;
before = asked;
eq([count(ring), count(ring)], [before + 1, before + 2], 'nor is there a print of a tree that holds itself');

const formula = tree();
const [words, xml] = [speech(formula), mathml(formula, false)];
eq([speech(formula), mathml(formula, false)], [words, xml], 'the same words again');
check(mathml(formula, true) !== xml, 'a display is written as one');
formula.kids[1].said = 'is said to be';
check(speech(formula).includes('is said to be') && mathml(formula, false) !== xml, 'a word given later is heard');
