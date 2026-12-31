/**
 * The signs of 26 packages for mathematics, each by its font and its place
 * there: what a voice says for it, and that it has words at all; $ and & every voice knows. signs.txt has a line for every sign: font,
 * code, family of TeX, what the PDF calls it, the commands, the words. After a
 * change on purpose, read the lines that differ and keep them: UPDATE=1.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.join(here, '../../compiler/access');
const require = createRequire(import.meta.url);
const { mathChar } = require(path.join(access, 'mathchars.js'));
const { speech } = require(path.join(access, 'speech.js'));

const file = path.join(here, 'fixtures/accessible-signs/signs.txt');
const lines = fs.readFileSync(file, 'utf8').trimEnd().split('\n').map((line) => line.split('\t'));
assert.ok(lines.length > 3000, 'the table is whole');

const told = lines.map(([font, code, family, known, commands]) => {
  const { text } = mathChar({ font, code: Number(code), family: Number(family) }, known);
  return [font, code, family, known, commands, speech({ type: 'mo', text: text || '\ufffd' })];
});
if (process.env.UPDATE) fs.writeFileSync(file, `${told.map((line) => line.join('\t')).join('\n')}\n`);
else assert.deepEqual(told.filter((line, i) => line[5] !== lines[i][5]).map((line) => line.join(' ')), [], 'the words of every sign are those that were read');

// pieces that packages lay over an integral, jokes, and the ends of hooks and bars that arrows are made of
const PIECES = /^(?:partialvar\w+|thething|[lr]hook|maps(?:to|from)char|(?:n?[lL]eftright|nrel|nRel)(?:line|bar)|varlrttriangle|(?:var)?not(?:sign)?|notchar|[aA]rrownot)$/;
const isNamed = ([, , , , commands, words]) => commands.split(' ').every((c) => PIECES.test(c)) || (words !== 'unknown symbol' && /^(?:[A-Za-z][A-Za-z\d ,'-]*|[$&])$/.test(words) && !/(?:^| )[a-z](?: [a-z]){3}/.test(words));
assert.deepEqual(told.filter((line) => !isNamed(line)).map((line) => line.join(' ')), [], 'every sign has words, and no voice spells them');
