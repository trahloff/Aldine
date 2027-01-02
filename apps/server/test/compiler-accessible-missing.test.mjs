/**
 * A font that lacks a character: the engine draws nothing and logs "Missing
 * character", so the record carries no glyph there and the words run together
 * on the page. The writer must not guess the character back into the told text;
 * it tells the author, one note a font (as lackedBy gives), with the words
 * beside the first place and the cause when the source is not read as UTF-8 —
 * the characters taken from the engine's log (index.js lostCharacters), as the
 * ordinary compile reads them too. Needs no TeX: the fixture holds the PDF, the
 * record and the log of the recording run.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { tag } = require(path.join(access, 'tag.js'));
const { lostCharacters } = require(path.join(access, 'index.js'));

const dir = path.join(here, 'fixtures/accessible/characters-a-font-lacks');
const read = (file) => fs.readFileSync(path.join(dir, file));

// The log is the only record of the dropped characters: the recorder writes no
// glyph for them. pdfTeX names a multibyte character by each of its bytes.
const missing = lostCharacters(read('main.log.txt').toString('latin1'));
const kinds = new Map(missing.map((m) => [m.char, m]));
check(kinds.has('\u2013'), 'the log names the en dash as missing');
check(kinds.has('\u2014'), 'the log names the em dash as missing');
eq(kinds.get('\u2014').font, 'cmr10', 'the em dash is missing from cmr10');
eq(kinds.get('\u2014').times, 2, 'the em dash is missing twice');

{
  const log = `${' '.repeat(9990)}x\n`.repeat(100) + 'Missing character: There is no Q in font cmr10!  \n';
  const from = process.cpuUsage();
  eq(lostCharacters(log), [{ char: 'Q', font: 'cmr10', times: 1 }], 'a missing character behind long blank lines');
  const { user, system } = process.cpuUsage(from);
  check((user + system) / 1000 < 1500, `a log full of blanks is read quickly (${Math.round((user + system) / 1000)} ms)`);
}

const result = tag({ pdf: read('main.pdf'), record: read('main.record'), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null, missing });

// No guess in the told text: the page drew nothing, so the words run together.
check(/band 4050 is wide/.test(result.outline), 'the lost en dash is not guessed back: "40–50" is read "4050"');
check(/studyits designwas careful/.test(result.outline), 'the lost em dashes are not guessed back: the words run together');
// A dash the page does draw is still told: "40--60" prints an en dash and is read as one.
check(/range 40\u201360 keeps/.test(result.outline), 'a dash the page draws is told, not dropped');

// One note a font (lackedBy), with the characters in straight quotes (so the app adds
// "write dashes as -- or ---"), the count, the words beside the first place, and the cause.
const glyph = result.report.notes.filter((n) => n.kind === 'glyph');
eq(glyph.length, 1, 'one note for the font, not one a character');
const t = glyph[0].text;
check(t.includes('does not have "\u2013"') && t.includes('"\u2014"'), 'the note names the characters in straight quotes');
check(t.includes('missing from the page (3 times)'), 'the note gives the number of places');
check(t.includes('first between "40" and "50"'), 'the note names the words beside the first place');
check(t.includes('because of \\UseRawInputEncoding in main.tex'), 'the note names the cause: the source is not read as UTF-8');
check(!/fontenc|setmainfont|type --/.test(t), 'no font advice in the note (the app adds the dash advice)');

// The page is otherwise sound: nothing outside a tag, no character without a meaning.
eq(result.report.untagged, [], 'no words outside the tags');
eq(result.report.symbols, [], 'every character that is drawn has a meaning');

console.log('compiler-accessible-missing: ok');
