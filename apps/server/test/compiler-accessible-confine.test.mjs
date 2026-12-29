/**
 * The accessible reader opens only the author's own source files inside the
 * throwaway copy. The record's file names are the engine's, so a name that
 * steps out with `..`, an absolute path, or a symbolic link inside the copy
 * that resolves out of it must be refused: the reader confines itself, so one
 * paper cannot read another project's or the container's files into its PDF
 * or web page even where the sandbox around the engine is weaker.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const { Source } = require(path.resolve(here, '../../compiler/access/source.js'));
const { readAux } = require(path.resolve(here, '../../compiler/access/audit.js'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-confine-'));
const work = path.join(root, 'work');
const outside = path.join(root, 'outside');
fs.mkdirSync(path.join(work, 'sub'), { recursive: true });
fs.mkdirSync(outside, { recursive: true });
fs.writeFileSync(path.join(outside, 'other.tex'), 'SECRET-FROM-ANOTHER-PROJECT\n');
fs.writeFileSync(path.join(work, 'sub', 'main.tex'), '\\documentclass{article}\n');
fs.writeFileSync(path.join(work, 'sub', 'real.tex'), 'OWN-SECTION\n');
fs.symlinkSync('real.tex', path.join(work, 'sub', 'alias.tex')); // a link that stays in the copy
fs.symlinkSync(path.join(outside, 'other.tex'), path.join(work, 'sub', 'leak.tex')); // a link that leads out

// index 0 is unused; the rest are the record's file names, as the engine wrote them.
const files = ['', 'main.tex', 'real.tex', 'alias.tex', 'leak.tex', '../../outside/other.tex', path.join(outside, 'other.tex')];
const s = new Source(work, 'sub/main.tex', files);
const text = (i) => s.lines(i).join('').trim();
const leaks = (i) => text(i).includes('SECRET-FROM-ANOTHER-PROJECT');

eq(text(2), 'OWN-SECTION', 'a file of the copy is read');
eq(text(3), 'OWN-SECTION', 'a link that stays inside the copy is read');
eq([s.pathOf(4), leaks(4)], [null, false], 'a link that leads out of the copy is refused');
eq([s.pathOf(5), leaks(5)], [null, false], 'a name that climbs out with .. is refused');
eq([s.pathOf(6), leaks(6)], [null, false], 'an absolute path out of the copy is refused');
check(s.own().includes(2) && s.own().includes(3) && !s.own().includes(4), 'own() lists the files of the copy, not the ones that lead out');

const label = (name) => `\\newlabel{${name}}{{1}{1}{Words}{${name}}{}}\n`;
fs.writeFileSync(path.join(outside, 'other.aux'), label('outside'));
fs.symlinkSync(path.join(outside, 'other.aux'), path.join(work, 'sub', 'leak.aux'));
fs.symlinkSync(outside, path.join(work, 'out'));
fs.writeFileSync(path.join(work, 'sub', 'part.aux'), label('part'));
const main = path.join(work, 'sub', 'main.aux');
fs.writeFileSync(main, `${label('main')}\\@input{part.aux}\n\\@input{leak.aux}\n\\@input{../../outside/other.aux}\n\\@input{${path.join(outside, 'other.aux')}}\n`);
eq([...readAux(main, work).labels.keys()], ['main', 'part'], 'of the .aux files only those of the copy are read');
eq(readAux(path.join(work, 'out', 'other.aux'), work).labels.size, 0, 'a folder that leads out of the copy is not followed');

fs.rmSync(root, { recursive: true, force: true });
console.log('compiler-accessible-confine: ALL PASSED');
process.exit(0);
