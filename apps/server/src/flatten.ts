import path from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { CLEAN_LIMITS, inWorker, type LineShifts } from './hiddentext.js';
import { codeOnly, DEFINERS, groupEnd, INLINE_VERBATIM, lineFinder, macroDefs, optionEnd, projectTex, rawGroupEnd, skipArgumentSpace, URL_COMMANDS, VERBATIM_ENVS, type MacroDef } from './texclean.js';

/**
 * A copy of the paper with every file at the top level, for submission
 * systems that cannot read folders in a ZIP (Editorial Manager), and the
 * paths in its source rewritten to match. It reads the source as text: a path
 * that a macro builds is not rewritten but listed in `places`. What comes out
 * is a guess until submission.ts has typeset it and found the same PDF.
 *
 * Names follow Editorial Manager's rules as well: no two files that differ
 * in case or extension only, letters, digits, `-` and `_`, one period. A file
 * that no rewritten path names (a package, a font, data a macro reads) keeps
 * its name, because what asks for it cannot be changed here.
 */

export interface FlatPlace { file: string; /** In the project's file. */ line: number; command: string; path: string }

/** How many places of each kind are named. */
export const MAX_PLACES = 20;

export interface FlatFiles {
  files: Record<string, Buffer>;
  root: string;
  /** Every file of the copy: its name in the project, and at the top level. */
  names: Record<string, string>;
  /** Paths a macro builds, which stay as they are. */
  places: FlatPlace[];
  /** Other places that still name a file by its folder. Most only talk about it. */
  mentions: FlatPlace[];
}

type Kind = 'tex' | 'include' | 'image' | 'bib' | 'bst' | 'sty' | 'cls' | 'any' | 'prefix';
interface PathCommand { kind: Kind; /** Which braced argument. */ arg: number; list?: boolean }

const IMAGE = ['', ...['.pdf', '.png', '.jpg', '.mps', '.jpeg', '.jbig2', '.jb2', '.PDF', '.PNG', '.JPG', '.JPEG', '.JBIG2', '.JB2', '.eps', '.ps', '.EPS', '.bmp', '.svg']];
/** What TeX adds to a name, in the order it tries. */
const EXTENSIONS: Record<Kind, string[]> = {
  tex: ['.tex', ''], include: ['.tex'], image: IMAGE, bib: ['.bib', ''], bst: ['.bst', ''], sty: ['.sty'], cls: ['.cls'], any: ['', '.tex', ...IMAGE.slice(1)], prefix: [],
};

const COMMANDS = new Map<string, PathCommand>();
const command = (names: string, kind: Kind, arg = 1, list = false) => { for (const n of names.split(' ')) COMMANDS.set(n, { kind, arg, list }); };
command('input @input @@input InputIfFileExists loadglsentries subfile subfileinclude', 'tex');
command('include', 'include');
command('includeonly', 'include', 1, true);
command('includegraphics includepdf epsfbox epsffile pgfimage includesvg tcbincludegraphics adjincludegraphics XeTeXpicfile XeTeXpdffile', 'image');
command('includepdfmerge', 'image', 1, true);
command('pgfdeclareimage adjustimage', 'image', 2);
command('bibliography', 'bib', 1, true);
command('addbibresource addglobalbib addsectionbib', 'bib');
command('bibliographystyle', 'bst');
command('usepackage RequirePackage RequirePackageWithOptions', 'sty', 1, true);
command('documentclass LoadClass LoadClassWithOptions', 'cls');
command('lstinputlisting verbatiminput VerbatimInput BVerbatimInput LVerbatimInput IfFileExists includestandalone subfix pgfplotstableread pgfplotstabletypeset csvreader csvautotabular csvautolongtable csvautobooktabular tcbinputlisting', 'any');
command('inputminted DTLloaddb DTLloadrawdb', 'any', 2);
command('animategraphics', 'prefix', 2);

/** \import{folder}{file} and its kin; `sub`: the folder counts from the one of the file that says so. */
const IMPORTS = new Map([['import', false], ['includefrom', false], ['inputfrom', false], ['subimport', true], ['subincludefrom', true], ['subinputfrom', true]]);
/** Commands that name folders to search; with every file at the top level there is only that. */
const SEARCH_PATHS = new Set(['graphicspath', 'svgpath', 'input@path']);
const PATH_ENVS = new Set(['overpic', 'Overpic']);

/** Files whose text is TeX, or defines some. */
const READ_AS_TEX = /(^|\/)[^./]+$|\.(tex|ltx|latex|tikz|pgf|inc|sty|cls|clo|def|cfg|bbl|pdf_tex|pdf_t|ps_tex|eps_tex|pstex_t)$/i;
/** Files TeX or a package looks up by a name of its own. */
const KEEPS_NAME = /\.(sty|cls|clo|def|cfg|bst|bbx|cbx|dbx|lbx|ldf|fd|tfm|vf|pfb|pfm|afm|enc|map|otf|ttf|ttc|lua|ist|gst)$/i;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
/** The longest call looked at: options, folders and names. */
const WINDOW = 3000;

/** File names are UTF-8; the text is handled byte by byte. */
const bytes = (name: string) => Buffer.from(name, 'utf8').toString('latin1');
const stemOf = (f: string) => f.replace(/\.[^./]*$/, '');
const parent = (f: string) => { const d = path.posix.dirname(f); return d === '.' ? '' : d; };

interface Edit { start: number; end: number; /** The new text; null: it has to stay. */ text(names: ReadonlyMap<string, string>): string | null; place?: Omit<FlatPlace, 'file' | 'line'> }
interface Read { edits: Edit[]; places: Array<Omit<FlatPlace, 'file' | 'line'> & { at: number; built: boolean }>; targets: Set<string>; children: Array<{ file: string; folders: string[] }> }

/** The arguments after a command: options, <overlays> and braced groups, offsets of their contents. */
function argumentsAt(text: string, from: number, most: number): Array<{ open: string; start: number; end: number }> {
  const win = text.slice(from, from + WINDOW);
  const out: Array<{ open: string; start: number; end: number }> = [];
  let i = win[0] === '*' ? 1 : 0;
  for (let braced = 0; braced < most && out.length < 12;) {
    const k = skipArgumentSpace(win, i);
    const open = win[k];
    const end = open === '{' ? groupEnd(win, k) : open === '[' ? optionEnd(win, k) : open === '<' ? win.indexOf('>', k) + 1 || -1 : -1;
    if (end < 0) break;
    out.push({ open, start: from + k + 1, end: from + end - 1 });
    if (open === '{') braced++;
    i = end;
  }
  return out;
}

export function flattenFiles(files: Record<string, Uint8Array>, root: string, sources: Record<string, Uint8Array> = files, shifts: LineShifts = {}): FlatFiles {
  const rootDir = parent(root);
  /** By their names as the source spells them. */
  const all = new Map(Object.keys(files).map((f) => [bytes(f), f]));
  const folders = new Map<string, string[]>();
  for (const f of all.keys()) { const d = parent(f); folders.set(d, [...(folders.get(d) ?? []), f]); }
  const byName = new Map<string, string[]>();
  for (const f of all.keys()) { const b = path.posix.basename(f); byName.set(b, [...(byName.get(b) ?? []), f]); }

  let budget = CLEAN_LIMITS.bytes;
  const text = new Map<string, string>();
  for (const f of [...all.keys()].sort((a, b) => files[all.get(a)!].length - files[all.get(b)!].length)) {
    const data = files[all.get(f)!];
    if (READ_AS_TEX.test(f) && !data.subarray(0, 8192).includes(0) && (budget -= data.length) >= 0) text.set(f, Buffer.from(data).toString('latin1'));
  }
  const info = projectTex([...text.values()], { notes: false });
  const join = (dir: string, p: string) => path.posix.normalize(path.posix.join(dir || '.', p)).replace(/\/$/, '').replace(/^\.$/, '');
  // a file the paper prints is its text
  for (const p of info.verbatimInputs) for (const f of [join(rootDir, p), join('', p)]) if (f !== bytes(root)) text.delete(f);

  // the folders searched for pictures, and for everything else; `onTop`: the
  // same names counted from the project's top folder (topfolder.ts)
  const pictures = new Set<string>();
  const inputs = new Set<string>();
  const onTop = { pictures: new Set<string>(), inputs: new Set<string>() };
  for (const t of text.values()) {
    for (const m of t.matchAll(/\\(graphicspath|svgpath|input@path)\s*(?=\{)/g)) {
      const arg = argumentsAt(t, m.index + m[0].length, 1)[0];
      for (const d of arg ? t.slice(arg.start, arg.end).matchAll(/\{([^{}\\#]*)\}/g) : []) {
        (m[1] === 'input@path' ? inputs : pictures).add(join(rootDir, d[1].trim()));
        if (rootDir) (m[1] === 'input@path' ? onTop.inputs : onTop.pictures).add(join('', d[1].trim()));
      }
    }
  }

  /** The paper's own commands that hand an argument to a path command. */
  const wrappers = new Map<string, { kind: Kind; /** Which of its braced arguments, 0 for the option. */ at: Set<number> }>();
  const defs = new Map<string, MacroDef[]>();
  for (const t of text.values()) macroDefs(codeOnly(t.replace(/\r\n?/g, '\n'), info.verbatimEnvs), defs);
  for (let more = true, round = 0; more && round < 4; round++) {
    more = false;
    for (const [name, list] of defs) {
      if (wrappers.has(name) || COMMANDS.has(name)) continue;
      const at = new Set<number>();
      let found: Kind | undefined;
      for (const { body, options } of list) {
        for (const m of body.matchAll(/\\([A-Za-z@]+)/g)) {
          const known = COMMANDS.get(m[1]);
          const inner = wrappers.get(m[1]);
          const kind = known?.kind ?? inner?.kind;
          if (!kind) continue;
          const args = argumentsAt(body, m.index + m[0].length, known?.arg ?? 9).filter((a) => a.open === '{');
          for (const a of known ? args.slice(known.arg - 1) : args.filter((_, i) => inner!.at.has(i + 1))) {
            const n = /^\s*#(\d)\s*$/.exec(body.slice(a.start, a.end));
            if (n) { found = kind; at.add(Number(n[1]) - (options ? 1 : 0)); }
          }
        }
      }
      if (found) { wrappers.set(name, { kind: found, at }); more = true; }
    }
  }

  const find = (p: string, kind: Kind, own: string, imported: ReadonlySet<string>): { file: string; ext: string } | null => {
    if (!p || p.startsWith('/')) return null;
    const image = kind === 'image' || kind === 'any';
    const dirs = [...imported, rootDir, ...(image ? pictures : []), ...inputs, parent(own)];
    const top = rootDir ? ['', ...(image ? onTop.pictures : []), ...onTop.inputs] : [];
    for (const at of [dirs, top]) for (const ext of EXTENSIONS[kind]) for (const d of at) { const f = join(d, p + ext); if (all.has(f)) return { file: f, ext }; }
    // the folder may come from a search path that a macro builds
    if (!p.includes('/')) for (const ext of EXTENSIONS[kind]) { const same = byName.get(p + ext); if (same?.length === 1) return { file: same[0], ext }; }
    return null;
  };

  const read = (own: string, imported: ReadonlySet<string>): Read => {
    const t = text.get(own)!;
    const out: Read = { edits: [], places: [], targets: new Set(), children: [] };
    const covered: Array<[number, number]> = [];
    const without = (f: string, ext: string, names: ReadonlyMap<string, string>) => { const n = names.get(f)!; return ext && n.endsWith(ext) ? n.slice(0, -ext.length) : n; };

    /** One path, or a list of them. `quiet`: a word that is no file's name is not a path. */
    const paths = (start: number, end: number, kind: Kind, name: string, list = false, quiet = false): string[] => {
      const found: string[] = [];
      for (let at = start; at <= end;) {
        const comma = list ? t.indexOf(',', at) : -1;
        const stop = comma < 0 || comma > end ? end : comma;
        const raw = t.slice(at, stop);
        // `\input{%` and the path on the next line
        const before = /^(?:[\s"]|%[^\n]*\n)*/.exec(raw)![0];
        const p = raw.slice(before.length).replace(/%[^%\n]*\n\s*$/, '').replace(/[\s"]+$/, '');
        const from = at + before.length;
        const quoted = t[from - 1] === '"' && t[from + p.length] === '"';
        const [a, b] = quoted ? [from - 1, from + p.length + 1] : [from, from + p.length];
        at = stop + 1;
        const place = { command: `\\${name}`, path: p };
        const target = /[\\#]/.test(p) || kind === 'prefix' ? null : find(p, kind, own, imported);
        if (target) {
          found.push(target.file);
          out.targets.add(target.file);
          covered.push([a, b]);
          out.edits.push({ start: a, end: b, text: (names) => { const n = without(target.file, target.ext, names); return n.includes(' ') ? `"${n}"` : n; } });
        } else if (quiet || /^#\d$/.test(p)) {
          continue;
        } else if (/[\\#]/.test(p) || kind === 'prefix') {
          // figures/#1: the folder is plain, so it can go when no file in it is renamed
          const cut = /^([^\\#]*\/)([^/]*)$/.exec(p);
          const dir = cut && [...imported, rootDir, ...pictures, ...inputs, parent(own), '', ...onTop.pictures, ...onTop.inputs].map((d) => join(d, cut[1])).find((d) => folders.has(d));
          covered.push([a, b]);
          if (cut && dir !== undefined && dir !== null) {
            out.edits.push({ start: a, end: b, place, text: (names) => (folders.get(dir)!.every((f) => names.get(f) === path.posix.basename(f)) ? cut[2] : null) });
          } else out.places.push({ at: a, built: true, ...place });
        }
      }
      return found;
    };
    const replace = (start: number, end: number, to: string) => { covered.push([start, end]); if (t.slice(start, end) !== to) out.edits.push({ start, end, text: () => to }); };

    const re = /%[^\n]*|\\begin\s*\{([^{}]{0,80})\}|\\([A-Za-z@]+)|\\[^]|(?<![\\A-Za-z])(table|file|graphics)\s*(?=[[{])|(?<![A-Za-z])(Path|inputpath)\s*=\s*\{?([^,\]{}\\#\n]{1,300})/g;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const [whole, env, name, word, key, folder] = m;
      const end = m.index + whole.length;
      if (whole[0] === '%') { covered.push([m.index, end]); continue; }
      if (env !== undefined) {
        if (VERBATIM_ENVS.has(env) || info.verbatimEnvs.has(env)) { const stop = t.indexOf(`\\end{${env}}`, end); re.lastIndex = stop < 0 ? t.length : stop; covered.push([m.index, re.lastIndex]); }
        else if (PATH_ENVS.has(env)) for (const a of argumentsAt(t, end, 1)) if (a.open === '{') paths(a.start, a.end, 'image', `begin{${env}}`);
        continue;
      }
      if (key) {
        const dir = [rootDir, ''].map((d) => join(d, folder.trim())).find((d) => folders.has(d));
        if (dir !== undefined) { const at = end - folder.length; replace(at, at + folder.trimEnd().length, './'); }
        continue;
      }
      if (word) {
        // pgfplots: `table [x=a] {data/run.csv}`
        const a = argumentsAt(t, end, 1).at(-1);
        if (a?.open === '{') paths(a.start, a.end, 'any', word, false, true);
        continue;
      }
      if (name === undefined) continue;
      if (INLINE_VERBATIM.has(name)) {
        const a = argumentsAt(t, end, name.startsWith('mint') ? 1 : 0).at(-1);
        let j = a ? a.end + 1 : t[end] === '*' ? end + 1 : end;
        if (t[j] === '[') { const o = optionEnd(t.slice(j, j + WINDOW), 0); if (o > 0) j += o; }
        const line = t.indexOf('\n', j);
        const stop = t[j] && !/[\sA-Za-z]/.test(t[j]) ? t.indexOf(t[j] === '{' ? '}' : t[j], j + 1) : -1;
        if (stop > 0 && (line < 0 || stop < line)) { re.lastIndex = stop + 1; covered.push([m.index, stop + 1]); }
        continue;
      }
      if (URL_COMMANDS.has(name)) {
        const k = skipArgumentSpace(t.slice(end, end + 200), 0);
        const stop = t[end + k] === '{' ? rawGroupEnd(t.slice(end + k, end + k + WINDOW), 0) : -1;
        if (stop > 0) { re.lastIndex = end + k + stop; covered.push([m.index, end + k + stop]); }
        continue;
      }
      const known = COMMANDS.get(name);
      if (SEARCH_PATHS.has(name)) {
        const a = argumentsAt(t, end, 1)[0];
        if (a?.open === '{' && !t.slice(a.start, a.end).includes('#')) replace(a.start, a.end, '{./}');
        continue;
      }
      if (!known && !IMPORTS.has(name) && !wrappers.has(name) && !/^(?:eps|ps)fig$/.test(name)) continue;
      if (DEFINERS.test(t.slice(Math.max(0, m.index - 60), m.index))) continue;

      if (IMPORTS.has(name)) {
        const [d, f] = argumentsAt(t, end, 2).filter((a) => a.open === '{');
        if (!d || !f) continue;
        const dir = t.slice(d.start, d.end).trim();
        if (/[\\#]/.test(dir)) { out.places.push({ at: d.start, built: true, command: `\\${name}`, path: `${dir}${t.slice(f.start, f.end)}` }); covered.push([d.start, f.end]); continue; }
        const bases = IMPORTS.get(name) ? [...(imported.size ? imported : [rootDir, ''])] : [rootDir, ''];
        const into = bases.map((b) => join(b, dir));
        const p = t.slice(f.start, f.end).trim();
        const target = into.flatMap((b) => ['.tex', ''].map((ext) => ({ file: join(b, p + ext), ext }))).find((x) => all.has(x.file));
        if (!target) { out.places.push({ at: d.start, built: /[\\#]/.test(p), command: `\\${name}`, path: `${dir}${p}` }); covered.push([d.start, f.end]); continue; }
        out.targets.add(target.file);
        out.children.push({ file: target.file, folders: into });
        replace(d.start, d.end, './');
        covered.push([f.start, f.end]);
        out.edits.push({ start: f.start, end: f.end, text: (names) => without(target.file, target.ext, names) });
        continue;
      }
      if (/^(?:eps|ps)fig$/.test(name)) {
        for (const a of argumentsAt(t, end, 1)) for (const k of t.slice(a.start, a.end).matchAll(/((?:^|,)\s*(?:figure|file)\s*=\s*)([^,{}]+)/g)) paths(a.start + k.index + k[1].length, a.start + k.index + k[0].length, 'image', name);
        continue;
      }
      const args = argumentsAt(t, end, known?.arg ?? 9);
      const braced = args.filter((a) => a.open === '{');
      if (known) {
        const a = braced[known.arg - 1];
        if (a) {
          const found = paths(a.start, a.end, known.kind, name, known.list);
          for (const f of found) out.children.push({ file: f, folders: name.startsWith('subfile') ? [parent(f)] : [...imported] });
          // \documentclass[../main]{subfiles}: the option is the main file
          const o = name === 'documentclass' && t.slice(a.start, a.end).trim() === 'subfiles' ? args.find((x) => x.open === '[') : undefined;
          if (o) paths(o.start, o.end, 'tex', name, false, true);
        } else if (known.kind === 'tex' && !braced.length) {
          // \input chapter
          const plain = /^[ \t]*("[^"\n]+"|[^\s{}\\%"]+)/.exec(t.slice(end, end + 500));
          if (plain) for (const f of paths(end + plain[0].length - plain[1].length, end + plain[0].length, 'tex', name)) out.children.push({ file: f, folders: [...imported] });
        }
        continue;
      }
      // where the count of its arguments leads to no file, any argument that is one
      const { kind, at } = wrappers.get(name)!;
      const isPath = (a: { start: number; end: number }) => !!find(t.slice(a.start, a.end).trim(), kind, own, imported);
      const said = [...at].flatMap((n) => (n ? braced[n - 1] : args.find((a) => a.open === '[')) ?? []).filter(isPath);
      for (const a of said.length ? said : args) for (const f of paths(a.start, a.end, kind, name, false, true)) out.children.push({ file: f, folders: [...imported] });
    }

    // a path of a file that nothing above looked at, such as the text of \newcommand{\logo}{figures/logo}
    covered.sort((a, b) => a[0] - b[0]);
    let c = 0;
    for (const m of t.matchAll(/(?<![\w.\-/])[\w.-]{1,100}(?:\/[\w.-]{1,100}){1,12}/g)) {
      while (c < covered.length && covered[c][1] <= m.index) c++;
      if (covered[c] && covered[c][0] < m.index + m[0].length) continue;
      if (!find(m[0], 'any', own, imported)) continue;
      const near = [...t.slice(Math.max(0, m.index - 200), m.index).matchAll(/\\[A-Za-z@]+/g)].at(-1)?.[0] ?? '';
      out.places.push({ at: m.index, built: false, command: near, path: m[0] });
    }
    return out;
  };

  // from the main file on, so that a file \import reads is looked at with its folder
  const main = bytes(root);
  const imported = new Map<string, Set<string>>();
  const results = new Map<string, Read>();
  const rounds = new Map<string, number>();
  const visit = (first: string) => {
    for (const queue = [first]; queue.length;) {
      const f = queue.shift()!;
      if ((rounds.get(f) ?? 0) > 4) continue;
      rounds.set(f, (rounds.get(f) ?? 0) + 1);
      const r = read(f, imported.get(f) ?? new Set());
      results.set(f, r);
      for (const child of r.children) {
        if (!text.has(child.file)) continue;
        const have = imported.get(child.file) ?? new Set<string>();
        const before = have.size;
        for (const d of child.folders) have.add(d);
        imported.set(child.file, have);
        if (!results.has(child.file) || have.size > before) queue.push(child.file);
      }
    }
  };
  if (text.has(main)) visit(main);
  for (const f of text.keys()) if (!results.has(f)) visit(f);

  const targets = new Set([...results.values()].flatMap((r) => [...r.targets]));
  const names = flatNames([...all.keys()], main, targets);

  const inZip = (f: string) => Buffer.from(names.get(f)!, 'latin1').toString('utf8');
  const out: FlatFiles = { files: {}, root: inZip(main), names: {}, places: [], mentions: [] };
  const built: Array<() => FlatPlace> = [];
  const other: Array<() => FlatPlace> = [];
  for (const [f, project] of all) {
    out.names[project] = inZip(f);
    const r = results.get(f);
    let data: Buffer = Buffer.from(files[project]);
    if (r) {
      const t = text.get(f)!;
      let lineAt: ((at: number) => number) | undefined;
      const where = (at: number, p: Omit<FlatPlace, 'file' | 'line'>): FlatPlace => ({ file: project, line: sourceLine((lineAt ??= lineFinder(t))(at) + (shifts[project]?.filter(([from]) => from <= at).at(-1)?.[1] ?? 0), Buffer.from(sources[project] ?? files[project]).toString('latin1'), p.path), command: p.command, path: Buffer.from(p.path, 'latin1').toString('utf8') });
      for (const p of r.places) (p.built ? built : other).push(() => where(p.at, p));
      const parts: string[] = [];
      let at = 0;
      for (const e of r.edits.sort((a, b) => a.start - b.start || a.end - b.end)) {
        if (e.start < at) continue;
        const to = e.text(names);
        if (to === null) { built.push(() => where(e.start, e.place!)); continue; }
        parts.push(t.slice(at, e.start), to);
        at = e.end;
      }
      data = Buffer.from(parts.join('') + t.slice(at), 'latin1');
    }
    out.files[inZip(f)] = data;
  }
  // the line of each is looked up in the whole file
  out.places = built.slice(0, MAX_PLACES).map((place) => place());
  out.mentions = other.slice(0, MAX_PLACES).map((place) => place());
  return out;
}

/** The line of `words` in `source`, outside comments, that is nearest to `near`: after a removed comment the count is only sure from the next command on. */
function sourceLine(near: number, source: string, words: string): number {
  const first = words.split('\n')[0];
  let best = near;
  let off = Infinity;
  source.split('\n').forEach((l, i) => {
    const d = Math.abs(i + 1 - near);
    if (d >= off || !l.includes(first)) return;
    if (/(^|[^\\])(\\\\)*%/.test(l.slice(0, l.indexOf(first)))) return;
    best = i + 1;
    off = d;
  });
  return best;
}

/** A name for each file at the top level. `targets`: files whose every known mention can be rewritten. */
export function flatNames(files: string[], root: string, targets: ReadonlySet<string>): Map<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  const stems = new Set<string>();
  const plain = (s: string) => Buffer.from(s, 'latin1').toString('utf8').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'file';
  const give = (f: string, name: string) => { names.set(f, name); taken.add(name.toLowerCase()); stems.add(stemOf(name).toLowerCase()); };
  const extOf = (f: string) => /\.[^./]*$/.exec(path.posix.basename(f))?.[0] ?? '';
  const safe = (stem: string) => (RESERVED.test(stem) ? `${stem}-file` : stem);

  give(root, safe(plain(stemOf(path.posix.basename(root)))) + extOf(root));
  // the bibliography TeX generates goes by the main file's name
  const bbl = `${stemOf(root)}.bbl`;
  if (files.includes(bbl)) give(bbl, `${stemOf(names.get(root)!)}.bbl`);
  const depth = (f: string) => f.split('/').length;
  const free = (f: string) => targets.has(f) && !KEEPS_NAME.test(f);
  const order = files.filter((f) => !names.has(f)).sort((a, b) => Number(free(a)) - Number(free(b)) || depth(a) - depth(b) || (a < b ? -1 : 1));
  for (const f of order) {
    const base = path.posix.basename(f);
    const ext = extOf(f);
    if (!free(f) && !taken.has(base.toLowerCase())) { give(f, base); continue; }
    const stem = plain(stemOf(base));
    const dirs = parent(f).split('/').filter((d) => d && d !== '..').map(plain);
    const tries = [safe(stem), ...(dirs.length ? [`${dirs.at(-1)}-${stem}`, `${dirs.join('-')}-${stem}`] : []), ...(ext ? [`${stem}-${plain(ext)}`] : [])];
    let pick = tries.find((s) => !stems.has(s.toLowerCase()));
    for (let n = 2; pick === undefined; n++) if (!stems.has(`${stem}-${n}`.toLowerCase())) pick = `${stem}-${n}`;
    give(f, pick + ext);
  }
  return names;
}

/** flattenFiles off the event loop, within the limits of cleaning. */
export async function flattenInWorker(files: Record<string, Buffer>, root: string, sources: Record<string, Buffer>, shifts: LineShifts = {}): Promise<FlatFiles> {
  const r = await inWorker<FlatFiles>(import.meta.url, { kind: 'aldine-flatten', files, root, shifts, sources: Object.fromEntries(Object.keys(files).filter((f) => sources[f] && READ_AS_TEX.test(f)).map((f) => [f, sources[f]])) });
  return { ...r, files: Object.fromEntries(Object.entries(r.files).map(([f, b]) => [f, Buffer.from(b)])) };
}

/**
 * A PDF without what depends on the names and places of the files it was made
 * from, and on nothing a reader sees: pdfTeX's note of an included PDF's file
 * name, the /ID (made from the folder), and the table of byte offsets both
 * of them shift. Two typesets of the same paper compare equal after it.
 */
export function pdfWithoutPaths(pdf: Buffer): string {
  const text = pdf.toString('latin1');
  // the first `endstream` at or after a place, looked up once: the document can put many `/Type /XRef` before one
  let next = -1;
  const parts: string[] = [];
  let at = 0;
  for (const m of text.matchAll(/\n\d+ 0 obj\s*<<(?:(?!obj)[^]){0,400}?\/Type ?\/XRef/g)) {
    if (m.index < at) continue;
    const from = m.index + m[0].length;
    if (next < from) next = text.indexOf('endstream', from);
    if (next < 0) break;
    const end = /^endstream\s{0,10}endobj/.exec(text.slice(next, next + 30));
    if (!end) continue;
    parts.push(text.slice(at, m.index));
    at = next + end[0].length;
  }
  return (parts.join('') + text.slice(at))
    .replace(/\/PTEX\.FileName ?\((?:[^\\()]|\\[^]){0,4096}\)\n?/g, '')
    .replace(/\nxref\n[\d nf\s]*(?=trailer)/g, '\n')
    .replace(/\/ID ?\[ ?<[0-9A-Fa-f]*> ?<[0-9A-Fa-f]*> ?\]/g, '')
    .replace(/startxref\s+\d+/g, '');
}

if (!isMainThread && workerData?.kind === 'aldine-flatten') {
  parentPort?.postMessage('ready');
  parentPort?.postMessage(flattenFiles(workerData.files, workerData.root, workerData.sources, workerData.shifts));
}
