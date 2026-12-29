/**
 * Paths that count from the project's top folder. latexmk -cd runs TeX in the
 * main file's folder, and arXiv in the top one: a paper there may have
 * paper/main.tex and still say \input{paper/sections/intro}. Such a document
 * is typeset as arXiv does it, in the top folder, with the main file's own
 * folder first on the search path of every program: a file there still comes
 * before one of the same name on top.
 *
 * Only a document that needs it (wanted): in the top folder ./ and ../ mean
 * something else, for \includegraphics{b} TeX tries each extension along the
 * whole path, so a b.pdf on top would replace the b.png beside a main file
 * that never asked for it, and an optional file nobody has would be found.
 * `.NAME.top` in the output folder says which documents do.
 *
 * Nothing outside the project comes in: the folder TeX runs in is the
 * project's own, and so is the one on the search path.
 */
const fs = require('fs');
const path = require('path');

const VARS = ['TEXINPUTS', 'BIBINPUTS', 'BSTINPUTS', 'INDEXSTYLE', 'LUAINPUTS', 'OPENTYPEFONTS', 'TTFONTS'];
/** What the programs add to a name. */
const EXTENSIONS = ['', '.tex', '.bib', '.bst', '.sty', '.cls', '.ist', '.pdf', '.png', '.jpg', '.jpeg', '.eps', '.otf', '.ttf'];
const SOURCE = /\.(tex|ltx|sty|cls)$/i;
const SOURCE_FILES = 500;
const SOURCE_BYTES = 8 * 1024 * 1024;

/** How the programs word a file they did not find: TeX and packages in the log, latexmk, BibTeX, biber and makeindex. */
const MISSING = [
  /\b[Ff]ile [`'"]([^`'"\n]+)['"] not found/g,
  /I can't find file [`'"]([^`'"\n]+)['"]/g,
  /Unable to load picture or PDF file [`'"]([^`'"\n]+)['"]/g,
  /Could not read table file [^\n]*?["'`]([^"'`\n]+)["']/g,
  /The font "([^"\n]+)" cannot be found/g,
  /=\[([^\]\n]+)\][^\n]* not loadable/g,
  /^No file (\S[^\n]*)\.$/gm,
  /No verbatim file (\S[^\n]*?)\.?$/gm,
  /^I couldn't open (?:style|database) file ([^\n]+)$/gm,
  /Cannot find '([^'\n]+)'/g,
  /Index style file (\S[^\n]*?) not found/g,
];
/** latexmk's list of the .bib files for whose sake it runs no BibTeX or biber. */
const HELD = /only to use bibtex\/biber if all \.bib files exist,\s*but the following didn't:\n((?:[ \t]+\S.*\n?)+)/;

/** What goes first on the search paths of a document in `rootDir` that runs in the top folder. */
function env(rootDir) {
  // these mean something in a search path, so such a folder cannot be on one
  if (/[:;{},$~]|^!!|\/\//.test(rootDir)) return {};
  // an empty part stands for TeX Live's own path, which begins with the folder it runs in
  return { ALDINE_OWN_FOLDER: rootDir, ...Object.fromEntries(VARS.map((v) => [v, `${rootDir}:${process.env[v] || ''}`])) };
}

const markOf = (base) => `.${base}.top`;
function read(outAbs, base) {
  try { return JSON.parse(fs.readFileSync(path.join(outAbs, markOf(base)), 'utf8')) || {}; } catch { return {}; }
}
function write(outAbs, base, mark) {
  try { fs.writeFileSync(path.join(outAbs, markOf(base)), JSON.stringify(mark)); } catch { /* then the next run finds out again */ }
}
/** The folder the document's last typeset ran in, relative to the project. */
const runDir = (outAbs, base, rootDir) => (rootDir !== '.' && read(outAbs, base).on === true ? '.' : rootDir);

const textOf = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

/** The names a run did not find, from its logs and what it printed. latexmk
 *  repeats the messages of the run before: `out` is left out to judge a second one. */
function missing(outAbs, base, out = '') {
  const text = [out, ...['log', 'blg', 'ilg'].map((ext) => textOf(path.join(outAbs, `${base}.${ext}`)))].join('\n');
  const names = MISSING.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]));
  const held = HELD.exec(out);
  if (held) names.push(...held[1].split('\n'));
  // listings says `a(.py)'
  return [...new Set(names.map((n) => n.replace(/"/g, '').trim().replace(/\((\.\w+)\)$/, '$1')))]
    // main.bbl, main.toc: written by the run itself
    .filter((n) => n && !n.includes('\0') && !n.startsWith('/') && !n.startsWith(`${base}.`)).slice(0, 300);
}

/** The project's TeX sources, one text. */
function sources(absDir) {
  const out = [];
  let bytes = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.')) walk(abs); continue; }
      if (!e.isFile() || !SOURCE.test(e.name) || out.length >= SOURCE_FILES) continue;
      const { size } = fs.statSync(abs);
      if (bytes + size > SOURCE_BYTES) continue;
      bytes += size;
      out.push(fs.readFileSync(abs, 'utf8'));
    }
  };
  try { walk(absDir); } catch { /* what was read is enough to go on */ }
  return out.join('\n');
}

/** The folders `text` names for pictures and fonts. */
function searchFolders(text) {
  const out = new Set();
  for (const m of text.matchAll(/\\(?:graphicspath|svgpath)\s*\{((?:\s*\{[^{}\n]{0,300}\}){1,50})/g)) for (const d of m[1].matchAll(/\{([^{}]*)\}/g)) out.add(d[1].trim());
  for (const m of text.matchAll(/\bPath\s*=\s*\{?([^,\]{}\\#\n]{1,300})/g)) out.add(m[1].trim());
  return [...out].filter((d) => d && !d.startsWith('/'));
}

/** Whether `name`, with or without an extension, is a file of the project as seen from `dir`. */
const isThere = (absDir, dir, name) => EXTENSIONS.some((ext) => {
  const abs = path.resolve(absDir, dir, name + ext);
  return abs.startsWith(absDir + path.sep) && !!fs.statSync(abs, { throwIfNoEntry: false })?.isFile();
});

/**
 * Those of `names` that are files of the project when they count from its top
 * folder, with the words of the source that ask for them so (`signs`).
 */
function wanted(absDir, names) {
  const found = [];
  const signs = new Set();
  let text;
  let folders;
  for (const n of names) {
    let sign = isThere(absDir, '.', n) ? n.replace(/\.\w+$/, '') : null;
    if (sign === null) {
      folders ??= searchFolders((text ??= sources(absDir)));
      sign = folders.find((d) => isThere(absDir, d, n)) ?? null;
    }
    if (sign === null) continue;
    found.push(n);
    signs.add(sign);
  }
  if (!found.length) return { names: found, signs: [] };
  text ??= sources(absDir);
  return { names: found, signs: [...signs].filter((s) => text.includes(s)) };
}

/** Whether a document that lacked `before` is worse off in the top folder:
 *  it lacks as much, or files that count from the main file's folder. */
function worse(absDir, rootDir, names, after) {
  const still = new Set(after);
  return names.every((n) => still.has(n)) || after.some((n) => /^\.\.?\//.test(n) && isThere(absDir, rootDir, n));
}

/** Before a first run there: one that is cut short, or a service that dies,
 *  leaves this, and what the run wrote counts from the wrong folder. */
const noteTrying = (outAbs, base) => write(outAbs, base, { trying: true });
const wasCut = (outAbs, base) => read(outAbs, base).trying === true;
/** Notes that the document runs in the top folder, and why. */
const turnOn = (outAbs, base, signs) => write(outAbs, base, { on: true, signs });
/** Whether the source still asks for it. A path a macro builds has no words to look for: then it stays. */
function holds(outAbs, base, absDir) {
  const { on, signs = [] } = read(outAbs, base);
  if (on !== true) return false;
  if (!signs.length) return true;
  const text = sources(absDir);
  return signs.some((s) => text.includes(s));
}
const turnOff = (outAbs, base) => { try { fs.rmSync(path.join(outAbs, markOf(base)), { force: true }); } catch { /* the next run looks again */ } };
/** The names the top folder did not help with are not tried again. */
const tried = (outAbs, base, names) => read(outAbs, base).tried === JSON.stringify(names);
const noteTried = (outAbs, base, names) => write(outAbs, base, { tried: JSON.stringify(names) });

module.exports = { env, markOf, runDir, missing, wanted, worse, noteTrying, wasCut, turnOn, turnOff, holds, tried, noteTried };
