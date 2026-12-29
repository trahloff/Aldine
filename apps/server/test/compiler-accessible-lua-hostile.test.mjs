/**
 * Hostile LuaLaTeX/XeLaTeX marked-run notes against the reader
 * (apps/compiler/access/lua/record.js). A LuaLaTeX document runs marks.lua in
 * its own Lua state and can, through \directlua, deny or forge the notes it
 * writes (aldine-marks.txt); this checks that such notes are refused in time or
 * read as faithfully as any PDF, never turned into a page whose text silently
 * differs from its glyphs. No TeX: real notes from fixtures/accessible-lua are
 * mutated in memory. See also tools/accessible/sanitize.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq, throws } from './assert.mjs';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const access = path.resolve(here, '../../compiler/access');
const { writeRecord } = require(path.join(access, 'lua/record.js'));

const papers = path.join(here, 'fixtures/accessible-lua');
const read = (name, file) => fs.readFileSync(path.join(papers, name, file));
const marks = read('lualatex', 'aldine-marks.txt');
const pdf = read('lualatex', 'main.pdf');
const otherPdf = read('xelatex', 'main.pdf');
const text = marks.latin1Slice(0, marks.length);
const events = text.match(/^E /gm).length + 1;
const buf = (s) => Buffer.from(s, 'latin1');
const write = (m, p = pdf, sameEngine = true) => writeRecord(m, p, { sameEngine });

// The honest baseline: the real notes make a record, every character placed.
eq([write(marks).exact, write(marks).placed], [true, 1], 'the real notes read as the same text, one character to one');

// 1. A document that overwrites aldine.event (or otherwise breaks its own
//    marking) leaves the notes short of their end: refused, not read.
await throws(async () => write(marks.subarray(0, 400)), 'not complete', 'notes cut off are refused');
await throws(async () => write(buf(text.replace(/\nZ\n?$/, '\n'))), 'not complete', 'notes without their end marker are refused');

// 2. A document that writes aldine-marks.txt itself with text that is not the
//    PDF's: the character match falls below the threshold and it is refused,
//    not guessed. (The XeLaTeX path, which matches the two typesets.)
await throws(async () => write(marks, otherPdf, false), 'characters', 'notes whose text is not the PDF are refused');

// 3. A truncated / corrupt replay: a \usebox event whose range is impossible
//    is refused before it can copy anything.
await throws(async () => write(buf(text.replace(/^Z$/m, `E ${events} U 0 999999 0\nZ`))), 'damaged notes', 'a \\usebox replay past the current moment is refused');
await throws(async () => write(buf(text.replace(/^Z$/m, `E ${events} U 5 3 0\nZ`))), 'damaged notes', 'a replay whose start is after its end is refused');

// 4. Forged, out-of-order notes (a glyph before any page) are refused with a
//    clean "damaged notes", not run into a null page.
await throws(async () => write(buf(text.replace(/^N 1 \.\/main\.tex$/m, 'N 1 x\ng 9 23 66 66 0'))), 'damaged notes', 'a glyph before any page is refused');

// 5. Control characters in a name/meaning stay inside their field: they cannot
//    inject a record line, and the notes still read without a crash.
const withCtrl = write(buf(text.replace(/^N 1 \.\/main\.tex$/m, 'N 1 ./ma\x01in.tex')));
eq(withCtrl.placed, 1, 'a control byte in a name does not break the read');
const escaped = write(buf(text.replace(/^(U 43 100) d$/m, '$1 d\\x0a\\x5cFAKE')));
check(!/\nFAKE/.test(escaped.record), 'an escaped newline in a meaning cannot forge a record line');

// 6. A lying tounicode / forged meaning (glyphs real, but the asserted Unicode
//    is wrong) is NOT refused — the recorder reports exactly what the notes
//    (and so the font's tounicode) assert, which is the same text any PDF
//    reader would extract. It never diverges silently beyond that.
const lied = write(buf(text.replace(/^U 43 100 d$/m, 'U 43 100 \\x5a'))); // claim the glyph means "Z"
eq(lied.placed, 1, 'a forged meaning is accepted as faithfully as the font tounicode (same as any PDF)');

console.log('compiler-accessible-lua-hostile: ok');
