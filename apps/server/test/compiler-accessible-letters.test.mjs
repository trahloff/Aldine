/**
 * The columns the pieces of a record live in (apps/compiler/access/letters.js):
 * to the writer a piece is an object as any other, whatever holds its fields.
 */
import { createRequire } from 'node:module';
import { eq, throws } from './assert.mjs';

const { columns } = createRequire(import.meta.url)('../../compiler/access/letters.js');

const all = columns(1);
const letter = (n, language) => all.letter(n * 10, n, 1, 7, 7 * 1048576 + n, 21, 65 + n % 26, n % 3 === 0, language);
// more than were expected
const letters = Array.from({ length: 5000 }, (_, n) => letter(n, n === 4999 ? 'german' : undefined));
const [a, b, last] = [letters[0], letters[1], letters[4999]];
eq([last.kind, last.offset, last.moment, last.file, last.line, last.place, last.font, last.code, last.soft, last.language], ['G', 49990, 4999, 1, 7, 7345031, 21, 72, false, 'german'], 'a character is what the record says of it, also after the columns grew');
eq([a.soft, a.language, a.stream, a.order, a.text, a.space, a.newline, a.x, a.y, a.x2, a.size, a.turned, a.pdfFont, a.pdfCode, a.follows, a.reads], [true, ...Array(15).fill(undefined)], 'and nothing else is known of it');

const image = all.other('W', 3, 4, 14);
eq([image.kind, image.offset, image.moment, image.arg, image.file, image.place, image.code, a.arg], ['W', 3, 4, 14, undefined, undefined, undefined, undefined], 'what is no character has a number of its own and no place in a file');
image.box = [1, 2, 3, 4];
eq([image.box, b.box], [[1, 2, 3, 4], undefined], 'what few pieces have is theirs alone');

a.space = false; b.space = true; b.newline = true; b.space ||= false; b.newline = false;
eq([a.space, b.space, b.newline, b.cell], [false, true, false, undefined], 'yes, no and unknown are three things');
const font = {}, stream = {};
Object.assign(b, { stream, pdfFont: font, pdfCode: null, follows: a, order: 0, text: 'ß' });
b.text += '!';
eq([b.stream === stream, b.pdfFont === font, b.pdfCode, b.follows === a, b.order, b.text, a.pdfFont], [true, true, null, true, 0, 'ß!', undefined], 'fields hold objects, and null is not unknown');
b.follows = null; b.pdfFont = null; b.pdfCode = 0;
eq([b.follows, b.pdfFont, b.pdfCode], [null, null, 0], 'and may be set again');
eq([new Set([a, b, a]).size, letters.indexOf(b), letters.includes(image)], [2, 1, false], 'a piece is itself');

const set = (p, turned, x, y) => { p.px = 100.1; p.py = 200.2; p.turned = turned; p.x = x; p.y = y; p.size = 9.9626; p.px2 = 105.5; p.x2 = turned ? 33.3 : p.px2; };
set(a, null, 100.1, 200.2);
eq([a.x, a.y, a.x2, a.size, a.turned], [100.1, 200.2, 105.5, 9.9626, null], 'a place, to the last bit');
set(b, [0, 1], 11.1, 22.2);
eq([b.px, b.x, b.y, b.px2, b.x2, b.turned], [100.1, 11.1, 22.2, 105.5, 33.3, [0, 1]], 'turned text has another along its own line');
b.turned = null;
eq([b.x, b.x2, b.turned], [100.1, 105.5, null], 'until it is not turned');

// a record is written by a program an untrusted document runs in
for (const n of [2 ** 32, 1.5, NaN]) {
  await throws(async () => all.letter(1, n, 1, 1, 1, 1, 1, false, undefined), 'damaged record', `moment ${n}`);
  await throws(async () => all.letter(1, 1, 1, 1, 1, 1, n, false, undefined), 'damaged record', `character ${n}`);
  await throws(async () => all.other('R', n, 1, 0), 'damaged record', `offset ${n}`);
  await throws(async () => all.other('W', 1, 1, n), 'damaged record', `kind of drawing ${n}`);
}
for (const n of [NaN, Infinity, -Infinity, undefined]) {
  await throws(async () => all.letter(1, 1, 1, 1, n, 1, 1, false, undefined), 'damaged record', `place in the source ${n}`);
  for (const field of ['px', 'py', 'size', 'px2', 'place']) await throws(async () => { a[field] = n; }, 'damaged record', `${field} ${n}`);
}
eq([a.x, a.y, a.x2, a.size], [100.1, 200.2, 105.5, 9.9626], 'and what was refused changed nothing');
const other = columns(10).letter(1, 2, 3, 4, 5, 6, 7, false, undefined);
eq([other.moment, letters[0].moment], [2, 0], 'every record has columns of its own');
console.log('compiler-accessible-letters: ok');
