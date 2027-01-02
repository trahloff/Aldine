/**
 * Units behind a number in words (apps/compiler/access/unitwords.js): which are
 * named, which stay letters, and how the other languages say them.
 */
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { tellUnits, isOfUnits } = require(path.join(access, 'unitwords.js'));
const { speech } = require(path.join(access, 'speech.js'));
const { mathml } = require(path.join(access, 'mathml.js'));
const { LANGUAGES, tellInTongues } = require(path.join(access, 'tongue.js'));

const mn = (text) => ({ type: 'mn', text });
const mo = (text, more = {}) => ({ type: 'mo', text, ...more });
const up = (text, more = {}) => ({ type: 'mi', text, upright: true, face: 'rm', ...more });
const it = (text) => ({ type: 'mi', text, upright: false, face: 'it' });
const word = (text) => ({ type: 'mtext', text });
const row = (...kids) => ({ type: 'mrow', kids });
const to = (base, n) => ({ type: 'msup', base, script: n < 0 ? row(mo('−'), mn(String(-n))) : mn(String(n)) });
const gap = { parted: true };
const over = (top, bottom) => ({ type: 'mfrac', top, bottom });
const formula = (...kids) => { const tree = kids.length === 1 ? kids[0] : row(...kids); return { role: 'Formula', tree, alt: speech(tree), mathml: mathml(tree, false), kids: [{ role: 'Span', kids: [], pieces: [{ kind: 'G', text: 'm', size: 10 }] }] }; };
const text = (words) => ({ role: 'Span', pieces: [{ kind: 'G', text: words, size: 10 }], kids: [] });
const paper = (formulas, packages = []) => { tellUnits([{ role: 'P', kids: formulas }], (name) => packages.includes(name)); return formulas; };
const told = (...kids) => paper([formula(...kids)])[0].alt;
const eq = (got, wanted, what) => assert.deepEqual(got, wanted, what);

// behind a number, all in upright letters that are known
eq(told(mn('12'), up('m', gap), to(up('s', gap), -1)), '12 meters per second');
eq(told(mn('12'), row(up('m'), to(up('s', gap), -1))), '12 meters per second');
eq(told(mn('12'), word(' m/s')), '12 meters per second');
eq(told(mn('9.81'), up('m', gap), to(up('s', gap), -2)), '9.81 meters per second squared');
eq(told(mn('0.6'), up('W', gap), mo('/'), mo('('), up('m'), up('K', gap), mo(')')), '0.6 watts per meter per kelvin');
eq(told(mn('4'), over(up('m'), up('s'))), '4 meters per second');
eq(told(mn('1'), up('m', gap)), '1 meter');
eq(told(mn('50'), up('km', gap), mo('/'), up('h')), '50 kilometers per hour');
eq(told(mn('3'), to(up('cm', gap), 3)), '3 centimeters cubed');
eq(told(mn('5'), row(up('N'), up('m', gap))), '5 newton meters');
eq(told(mn('3'), mo('×'), to(mn('10'), 8), up('m', gap), mo('/'), up('s')), '3 times 10 to the power 8 end power meters per second');
eq(told(mo('('), mn('5.0'), mo('±'), mn('0.1'), mo(')'), up('cm', gap)).replace(/^.*paren /, ''), 'centimeters');

// the MathML says the same, and its letters stay
{
  const [x] = paper([formula(mn('12'), up('m', gap), to(up('s', gap), -1))]);
  assert.match(x.mathml, /<mn>12<\/mn><mrow intent="_meters-per-second"><mi mathvariant="normal">m<\/mi><msup>/);
  assert.ok(isOfUnits('_meters-per-second') && !isOfUnits('_end-power') && !isOfUnits('_capital-m'));
}

// letters stay letters where anything speaks against a unit
for (const [what, ...kids] of [
  ['no number', it('v'), mo('='), up('m', gap), to(up('s', gap), -1)],
  ['italic', mn('5'), it('m'), to(it('s'), -1)],
  ['an unknown sign among them', mn('5'), up('m', gap), up('Q', gap), to(up('s', gap), -1)],
  ['two readings of ms⁻¹', mn('5'), to(up('ms', gap), -1)],
  ['two readings of W/m K', mn('5'), up('W', gap), mo('/'), up('m'), up('K', gap)],
  ['two readings of W/mK', mn('5'), up('W', gap), mo('/'), up('mK')],
  ['no gap', mn('2'), up('A')],
  ['the constant of Hubble', mn('100'), to(up('h', gap), -1), up('Mpc', gap)],
  ['a unit beside one not known', mn('5'), up('m', gap), { type: 'mspace' }, up('Q')],
  ['a function', mn('2'), up('N', gap), mo('('), it('x'), mo(')')],
  ['a factor behind it', mn('2'), up('K', gap), it('x')],
  ['the day, and the differential', mn('3'), up('d', gap)],
  ['an element', mn('2'), up('H', gap)],
  ['minutes behind hours', mn('2'), up('h', gap), mn('30'), up('m', gap)],
]) {
  const was = formula(...kids).alt;
  const now = told(...kids);
  if (what === 'minutes behind hours') assert.ok(!/meter/.test(now), what); else eq(now, was, what);
}
// a letter the paper sets upright for something of its own
eq(paper([formula(up('K'), mo('='), it('k')), formula(mn('3'), up('K', gap))])[1].alt, '3 capital K');
eq(paper([formula(mn('3'), up('K', gap))])[0].alt, '3 kelvins');
// what siunitx has set can be a farad
eq(paper([formula(mn('3'), up('F', gap))], ['siunitx'])[0].alt, '3 farads');

// the number may stand in the text, as siunitx sets it
eq(paper([text('The train goes 12 '), formula(up('m'), to(up('s', gap), -1))])[1].alt, 'meters per second');
eq(paper([text('It is only 1 '), formula(up('km'))])[1].alt, 'kilometer');
eq(paper([text('the speed '), formula(up('m'), to(up('s', gap), -1))])[1].alt, 'm s to the minus 1');
eq(paper([text('of Table 3 '), formula(up('m'))])[1].alt, 'm');

// every language has every unit, with its prefixes
const inLanguage = (tag, ...kids) => { const doc = [{ role: 'P', kids: paper([formula(...kids)]) }]; tellInTongues(doc, tag, { speech, mathml }, (word, all) => assert.fail(`${tag}: ${word} in ${all}`)); return doc[0].kids[0]; };
const speed = [mn('12'), up('km', gap), to(up('s', gap), -1), to(up('Mpc', gap), -1)];
eq(Object.fromEntries(Object.keys(LANGUAGES).map((l) => [l, inLanguage(l, ...speed).alt])), {
  de: '12 Kilometer pro Sekunde pro Megaparsec',
  es: '12 kilómetros por segundo por megapársec',
  fr: '12 kilomètres par seconde par mégaparsec',
  it: '12 chilometri al secondo al megaparsec',
  pt: '12 quilômetros por segundo por megaparsec',
});
assert.match(inLanguage('de', ...speed).mathml, /intent="_Kilometer-pro-Sekunde-pro-Megaparsec"/);
eq(inLanguage('fr', mn('9.81'), up('m', gap), to(up('s', gap), -2)).alt, '9.81 mètres par seconde au carré');
eq(inLanguage('de', mn('1'), up('h', gap)).alt, '1 Stunde');
const units = Object.keys(LANGUAGES.de.units);
for (const l of Object.keys(LANGUAGES)) {
  eq(Object.keys(LANGUAGES[l].units), units, `${l}: the units of German`);
  for (const [unit, names] of Object.entries(LANGUAGES[l].units)) assert.ok(names.length === 2 && names.every((n) => n && n === n.normalize('NFC')), `${l}: ${unit}`);
}
console.log('units: ok');
