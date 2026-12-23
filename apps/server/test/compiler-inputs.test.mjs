/**
 * Inputs the compiler takes from the document's own output:
 *  - the log parser stays linear on long crafted lines and returns a bounded
 *    number of rows, whatever the log holds, and never drops an error for
 *    the warnings and bad boxes before it
 *  - the precompiled-preamble manifest never makes it read a file outside the
 *    project
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const require = createRequire(import.meta.url);
const { parseLog } = require('../../compiler/server.js');

const timed = (log) => { const t = Date.now(); const rows = parseLog(log); return { rows, ms: Date.now() - t }; };
const spaces = ' '.repeat(200_000);

let r = timed(`Missing character: There is no x (U+0078) in font ${spaces}a${spaces}b\n`);
check(r.ms < 1000, `a long "Missing character" line parses in linear time (${r.ms} ms)`);
eq(r.rows.length, 1, 'and still yields its row');
r = timed('Missing character: There is no é (U+00E9) in font [lmroman10-regular]:mapping=tex-text;!\n');
eq(r.rows[0].message, 'Missing character: There is no é (U+00E9) in font lmroman10-regular', 'the font name is read as before');

r = timed('Package xr Warning: \nNo file main.aux\nLABELS NOT IMPORTED.\n\nMore text\n');
eq(r.rows.map((x) => x.message), ['Package xr Warning: No file main.aux LABELS NOT IMPORTED.'], 'a warning whose text starts on the next line keeps it');

r = timed(`! Undefined control sequence.\nl.7 ${spaces}x${spaces}\\foo${spaces}\n             \n`);
check(r.ms < 1000, `a long l.<n> line parses in linear time (${r.ms} ms)`);
eq(r.rows[0].line, 7, 'and keeps its line number');
r = timed('! Undefined control sequence.\nl.3 Some text \\thisisnotacommand\n                  more\n');
eq(r.rows[0].message, 'Undefined control sequence. — \\thisisnotacommand', 'the offending token is still named');

r = timed(Array.from({ length: 5000 }, (_, i) => `LaTeX Warning: Reference \`r${i}' on page 1 undefined on input line ${i + 1}.`).join('\n'));
eq(r.rows.length, 2000, 'rows stop at 2000');

const underfull = Array.from({ length: 2500 }, (_, i) => `Underfull \\vbox (badness 10000) has occurred while \\output is active []\n`).join('\n');
r = timed(`${underfull}\n! LaTeX Error: Environment foo undefined.\nl.9 \\begin{foo}\n`);
eq(r.rows.filter((row) => row.type === 'error').length, 1, 'an error after 2,500 bad boxes is still reported');
eq(r.rows.filter((row) => row.type === 'typesetting').length, 2000, 'while the bad boxes stop at 2000');

const { hashInputs } = require('../../compiler/preamble.js');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-preamble-inputs-')));
const project = path.join(tmp, 'projects', 'p');
fs.mkdirSync(path.join(project, 'chapters'), { recursive: true });
fs.writeFileSync(path.join(project, 'macros.tex'), '\\newcommand\\x{}');
fs.writeFileSync(path.join(tmp, 'outside.txt'), 'secret');
const h = hashInputs(path.join(project, 'chapters'), ['../macros.tex', '../../../outside.txt', path.join(tmp, 'outside.txt')], project);
check(typeof h['../macros.tex'] === 'string', 'an input elsewhere in the project is hashed');
eq(h['../../../outside.txt'], null, 'a manifest entry outside the project is not read');
eq(h[path.join(tmp, 'outside.txt')], null, 'nor an absolute one');
fs.rmSync(tmp, { recursive: true, force: true });
console.log('compiler-inputs: ok');
