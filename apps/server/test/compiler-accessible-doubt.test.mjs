// How doubtful a sign is: the author is asked first about one that has a meaning nobody told, and last about one that is only a bar.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { doubtSigns } = require('../../compiler/access/signscore.js');
const { element, leaf } = require('../../compiler/access/elements.js');

const words = (text) => leaf([{ isText: true, text, space: false }]);
const node = (text) => (typeof text !== 'string' ? text : /^\d/.test(text) ? { type: 'mn', text } : /^\p{L}+$/u.test(text) ? { type: 'mi', text } : { type: 'mo', text });
const formula = (...row) => element('Formula', [], { tree: { type: 'mrow', kids: row.map(node) } });
const doubtOf = (sign, before, x, behind = '.') => { doubtSigns([element('P', [words(before), x, words(behind)])]); return x.tree.kids.find((k) => k.text === sign).doubt; };

const meant = doubtOf('|', 'Take the set', formula('{', 'x', '|', 'x', '>', '2', '}'));
const inRow = doubtOf('|', 'The plums weigh', formula('u', '|', 'v', '|', 'w', '|', 'u', '+', 'v', '|'));
assert.ok(meant > 0.8, `a bar in a set: ${meant}`);
assert.ok(inRow < meant, `bars in a row: ${inRow}`);

// a rule had its reason for the word it told
const told = formula('x', '∼', '5');
told.tree.kids[1].said = 'is about';
assert.ok(doubtOf('∼', 'The weight is about the same,', told) < 0.1);
const against = formula('x', '∼', 'N', '(', '0', ',', '1', ')');
against.tree.kids[1].said = 'scales as';
const doubt = doubtOf('∼', 'We draw from the normal distribution', against);
assert.ok(doubt > 0.2 && doubt <= 0.3, `a word against the evidence: ${doubt}`);

// ∥ and what stands in pairs is none of them
const pair = formula('|', 'x', '|');
for (const k of pair.tree.kids) if (k.text === '|') k.pair = 'bars';
assert.equal(doubtOf('|', 'The size', pair), undefined);
console.log('compiler-accessible-doubt: ok');
