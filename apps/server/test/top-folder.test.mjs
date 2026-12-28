/**
 * The app reads the paths of a paper as the compiler does: from the main
 * file's folder, then from the project's top folder (topfolder.ts). Each part
 * that follows a path in the source finds the same file, and one that writes
 * a path writes it the way that paper counts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from './assert.mjs';
import { countsFromTop, fromFolderOrTop, pathInSource, typesetFolder } from '../src/topfolder.ts';
import { documentFiles } from '../src/wordcount.ts';
import { flatten } from '../src/changescompare.ts';
import { flattenFiles } from '../src/flatten.ts';
import { loadedBibFiles, planBibLoad } from '../src/bibload.ts';
import { externalDocuments } from '../src/externaldocs.ts';
import { readRecords } from '../src/submission.ts';
import { documentsRead } from '../src/auxfiles.ts';

const has = (...files) => (p) => files.includes(p);
eq(fromFolderOrTop('paper', 'sec/a.tex', has('paper/sec/a.tex', 'sec/a.tex')), 'paper/sec/a.tex', 'the main file\'s folder first');
eq(fromFolderOrTop('paper', 'paper/sec/a.tex', has('paper/sec/a.tex')), 'paper/sec/a.tex', 'then the top');
eq(fromFolderOrTop('paper', './x.tex', has('x.tex')), 'x.tex', './ too');
eq(fromFolderOrTop('paper', '../x.tex', has('x.tex')), 'x.tex', '../ from the main file\'s folder');
eq(fromFolderOrTop('paper', 'gone.tex', has()), 'paper/gone.tex', 'a file that is nowhere belongs beside the main file');

const files = {
  'paper/main.tex': '\\documentclass{article}\n\\graphicspath{{paper/figs/}}\n\\begin{document}\n\\input{paper/sec/intro}\n\\input{both}\n\\includegraphics{a}\\includegraphics{paper/figs/b.png}\n\\bibliography{paper/refs,shared}\n\\end{document}\n',
  'paper/sec/intro.tex': 'Intro.\n', 'paper/both.tex': 'Own.\n', 'both.tex': 'Top.\n', 'paper/figs/a.png': 'a', 'paper/figs/b.png': 'b', 'paper/refs.bib': '', 'shared.bib': '',
};
const root = 'paper/main.tex';
const read = (p) => files[p] ?? null;
const buffers = Object.fromEntries(Object.entries(files).map(([f, t]) => [f, Buffer.from(t)]));
eq(documentFiles(root, read), ['paper/main.tex', 'paper/sec/intro.tex', 'paper/both.tex'], 'the word count follows them');
const one = flatten(buffers, root);
eq([one.includes('Intro.'), one.includes('Own.'), one.includes('Top.')], [true, true, false], 'so does the comparison of two versions');
const flat = flattenFiles(buffers, root);
eq(flat.files['main.tex'].toString().split('\n').slice(3, 7), ['\\input{intro}', `\\input{${flat.names['paper/both.tex'].replace('.tex', '')}}`, '\\includegraphics{a}\\includegraphics{b.png}', '\\bibliography{refs,shared}'], 'and the export with every file at the top level');
const pair = flattenFiles({ 'paper/main.tex': Buffer.from('\\includegraphics{f/b}'), 'paper/f/b.png': Buffer.from('x'), 'f/b.pdf': Buffer.from('x') }, root);
eq(pair.files['main.tex'].toString(), `\\includegraphics{${pair.names['paper/f/b.png'].replace('.png', '')}}`, 'which does not take a picture of another type on top');

const sources = [{ path: root, text: files[root], editable: true }];
eq(loadedBibFiles(sources, root, new Set(Object.keys(files))), ['paper/refs.bib', 'shared.bib'], 'the bibliography files');
eq(planBibLoad(sources, root, 'paper/refs.bib', true).loaded, true, 'a file named from the top is loaded');
eq(planBibLoad(sources, root, 'bib/new.bib', true).fix.insert, ',bib/new', 'a new one is named from the top there');
eq(planBibLoad(sources, root, 'bib/new.bib').fix.insert, ',../bib/new', 'and from the main file\'s folder elsewhere');
eq([pathInSource(root, 'paper/x.bib', true), pathInSource(root, 'paper/x.bib', false)], ['paper/x.bib', 'x.bib'], 'both ways to name a file');
eq(externalDocuments(root, (p) => ({ [root]: '\\externaldocument{paper/supp}\\externaldocument{other}', 'paper/supp.tex': 'x', 'paper/other.tex': 'x' })[p] ?? null), { here: ['paper/other.tex'], elsewhere: ['paper/supp.tex'] }, 'documents it reads labels from');

// ---- what the compiler notes, and its records of a run in the top folder ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-top-'));
try {
  const out = path.join(dir, 'paper', '.aldine-out');
  fs.mkdirSync(out, { recursive: true });
  eq([countsFromTop(dir, root), typesetFolder(dir, root), countsFromTop(dir, 'main.tex')], [false, 'paper', false], 'without a note a paper counts from the main file');
  fs.writeFileSync(path.join(out, '.main.top'), JSON.stringify({ tried: '[]' }));
  eq(countsFromTop(dir, root), false, 'nor with one that says it did not help');
  fs.writeFileSync(path.join(out, '.main.top'), JSON.stringify({ on: true, signs: [] }));
  eq([countsFromTop(dir, root), typesetFolder(dir, root)], [true, '.'], 'with it, from the top');
  const fls = 'PWD /data/p/main\nINPUT ./paper/main.tex\nINPUT ./paper/sec/intro.tex\nINPUT paper/both.tex\nINPUT /data/p/main/shared.tex\nINPUT paper/.aldine-out/main.aux\nINPUT /usr/share/x.sty\n';
  eq([...readRecords(fls, '["bibtex paper/.aldine-out/main"]\n  "paper/refs.bib" 1 2 3 ""\n', '.')].sort(), ['paper/both.tex', 'paper/main.tex', 'paper/refs.bib', 'paper/sec/intro.tex', 'shared.tex'], 'the files it read');
  fs.writeFileSync(path.join(out, 'main.fls'), `PWD ${dir}\nINPUT ./paper/main.tex\nINPUT paper/.aldine-out/main.aux\nINPUT paper/.aldine-out/supp.aux\nINPUT /tl/xr.sty\n`);
  for (const f of ['main', 'supp']) { fs.writeFileSync(path.join(out, `${f}.aux`), ''); fs.writeFileSync(path.join(dir, 'paper', `${f}.tex`), '\\documentclass{article}\\begin{document}x\\end{document}'); }
  eq((await documentsRead(dir, root)).reads.map((r) => r.doc), ['paper/supp.tex'], 'and the documents it read labels from');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log('top folder: ALL PASSED');
process.exit(0);
