import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { cleanTex, codeOnly, conditionalKind, DEFINERS, LET_TARGET, lineFinder, macroDefs, NOTE_COMMANDS, projectTex, skipArgumentSpace, type MacroDef } from './texclean.js';

/**
 * Text in the source that the PDF may not show: notes behind a switch, given
 * to a command that drops them, or in an environment that does. What is
 * found here is a guess and decides nothing: submission.ts typesets the
 * paper without the text and takes it out only when the PDF stays the same
 * byte for byte, in each engine the paper asks for. So the rules are rough,
 * and each is one pass over the text.
 */

export interface HiddenText {
  file: string;
  /** Its line in the project's file. */
  line: number;
  /** The command, conditional or environment that holds it. */
  command: string;
  /** What is tried together: the uses of one command, one branch of one conditional.
   *  A leading `-` where the source plainly says that the text is not printed. */
  group: string;
  /** Where it is in the cleaned file, in bytes. */
  start: number;
  end: number;
  /** Named, never tried: it loads, defines or sets something, or no PDF made here can prove that it is not needed. */
  fixed?: boolean;
}

/** Per cleaned file, from which byte on its lines are how many lines further down in the project's file; ordered. */
export type LineShifts = Record<string, Array<[at: number, lines: number]>>;

export interface CleanedFiles {
  cleaned: Record<string, Buffer>;
  stats: { comments: number; blocks: number; notes: number; notesLeft: Array<{ file: string; line: number; command: string }>; uncleaned: string[]; tooLarge: string[] };
  hidden: HiddenText[];
  shifts: LineShifts;
  /** The paper asks which engine typesets it: a PDF from one says nothing about another. */
  engines: boolean;
}

/** Files TeX reads as TeX, which are cleaned: .tex and its kin, and names without an extension. */
const TEX_SOURCE = /(^|\/)[^./]+$|\.(tex|ltx|latex|tikz|pgf|inc)$/i;
/** Pictures and other formats that are not text. */
const NOT_TEXT = /\.(png|jpe?g|pdf|eps|ps|gif|bmp|tiff?|svg|webp|zip|gz)$/i;
/** Binary: a NUL byte in the first 8 KB. */
const isBinary = (buf: Uint8Array) => buf.subarray(0, 8192).includes(0);
const isText = (f: string, buf: Uint8Array) => !NOT_TEXT.test(f) && !isBinary(buf);

/** Conditionals and commands in a definition that can keep an argument off the page. */
const CAN_HIDE = /\\(?:if(?!dim|[vhm]mode|inner|void|[hv]box|case|vmode)[A-Za-z@]*|unless|@gobble[a-z]*|h?v?phantom|[gex]?def|comment|iffalse)(?![A-Za-z@])/;
/** Or text put in a box that the definition does not print. */
const canHide = (body: string) => CAN_HIDE.test(body) || (/\\(?:sbox|savebox|setbox)(?![A-Za-z@])/.test(body) && !/\\(?:usebox|(?:un[hv])?(?:box|copy))(?![A-Za-z@])/.test(body));
/** Commands that take a condition and two branches. */
const BRANCHES = new Set(['ifthenelse', 'ifbool', 'iftoggle']);
const NOTE_ENVS = ['todo', 'todos', 'TODO', 'todoenv', 'todonote', 'todonotes', 'todolist', 'draftnote', 'draftnotes'];
/** A test on the engine, by the names it goes by: iftex and its kin, the engines' own commands, expl3. */
const ENGINE = /(?:\\|csname\s*)(?:if|Require)(?:pdf|xe|lua|luahb|e|u?p|v|aleph|tu|texpad)tex(?:ng)?(?![A-Za-z@])|\\ifpdf(?![A-Za-z@])|[{,]\s*(?:iftex|ifpdf|ifplatform)\s*[,}]|(?:XeTeX|luatex|pdftex)(?:version|revision|banner)|directlua|pdfoutput|outputmode|strcmp|sys_(?:if_)?engine|\\(?:Uchar|Umath|luafunction)|f@encoding|encodingdefault|\\(?:fmt|format)name|(?:ifdefined|ifx|ifcsname|ifdef|ifundef|ifcsdef|ifcsundef|isundefined|@ifundefined)\s*\{?\s*\\?(?:pdf|XeTeX|lua)[A-Za-z]+|IfPackageLoaded(?:TF|T|F)?\s*\{\s*(?:fontspec|unicode-math|polyglossia|luatexja|xeCJK)\s*\}/i;
/** A test on another output, HTML or DVI, which is not typeset here. */
const OUTPUT = /\\(?:iflatexml|HCode|if(?:html|dvi|dvips|warp)|(?:begin\{)?warp(?:HTML|print|ing)[a-z]*)(?![A-Za-z@])|[{,]\s*(?:latexml|tex4ht|lwarp|ifdvi|hyperlatex|hevea)\s*[,}]|(?:ifdefined|ifcsname|ifdef|ifundef|ifcsdef|ifcsundef|isundefined|@ifundefined)\s*\{?\s*\\?(?:HCode|lx@|LWR)|sys_if_output_dvi/;
/** A class or package with this licence is a published one: what it asks is its own business. */
const PUBLISHED = /Project Public Licen[cs]e|\bLPPL\b|latex-project\.org/i;
/** Conditionals of others that tell a draft from the paper. */
const DRAFT_BRANCHES = new Set(['ifdraft', 'ifoptiondraft', 'ifoptionfinal', 'ifdef', 'ifundef', 'ifcsdef', 'ifcsundef']);
/** Code that loads, defines or sets something: what it does may show only at the publisher. */
const SETS = /\\(?:[A-Za-z@]*(?:[Nn]ew(?!line|page|block)|[Pp]rovide|[Dd]eclare|PassOptions|Require|usepackage|library|LoadClass|AtBegin|AtEnd|addto|patch)[A-Za-z@]*|[gex]?def|let|futurelet|csname|cs[gex]?def|csg?let|@namedef|set(?!minus)[A-Za-z@]*|[A-Za-z@]*setup|input|include|import|subfile|global|catcode|[A-Za-z@]+(?:true|false))(?![A-Za-z@])/;

/** Nothing but commands and brackets: `\item \stub{}{}`. No text matches two of the alternatives. */
const NO_WORDS = /^(?:\\(?:begin|end)\{[^{}]*\}|\\(?!(?:begin|end)\{)[A-Za-z@]+\*?|[\s{}[\]%])*$/;

interface Places {
  /** Commands, and how many arguments each takes. */
  uses: Map<string, number>;
  /** Those that plainly print nothing of them. */
  drops: Set<string>;
  /** The paper's \newif switches, and its toggles and booleans as `if` and their name. */
  switches: ReadonlySet<string>;
  /** The switches the source sets in one way only. What they print is in the PDF for all to see. */
  values: ReadonlyMap<string, boolean>;
  envs: Set<string>;
}

interface Scan {
  /** Where the group that opens at an offset ends. */
  close: Map<number, number>;
  /** Places of `#1` … `#9`. */
  parameters: number[];
  /** Closed conditionals: their text, and their \else if they have one. */
  ifs: Array<{ name: string; from: number; start: number; otherwise: number; other: number; end: number }>;
  /** `\xtrue` and `\xfalse`; `sure`: in no group, no conditional and not in the document itself. */
  sets: Array<{ name: string; on: boolean; sure: boolean }>;
  /** Where the commands before \begin{document} start that are in no group. */
  outside: Set<number>;
}

/** One pass over a text; `marks` are its commands as cleanTex lists them, [start, end, source]. */
function scan(text: string, marks: number[], switches: ReadonlySet<string>): Scan {
  const s: Scan = { close: new Map(), parameters: [], ifs: [], sets: [], outside: new Set() };
  const open: number[] = [];
  const ifs: Scan['ifs'] = [];
  let body = false;
  let at = 0;
  let skip = 0;
  for (let k = 0; k <= marks.length; k += 3) {
    const start = marks[k] ?? text.length;
    for (let j = at; j < start; j++) {
      const c = text[j];
      if (c === '{') open.push(j);
      else if (c === '}') { const o = open.pop(); if (o !== undefined) s.close.set(o, j + 1); }
      else if (c === '#' && text[j + 1] >= '1' && text[j + 1] <= '9') s.parameters.push(j);
    }
    at = marks[k + 1];
    if (at === undefined || skip-- > 0) continue;
    skip = 0;
    if (!body && !open.length) s.outside.add(start);
    const name = text.slice(start + 1, Math.min(at, start + 60));
    const set = /^(.+)(true|false)$/.exec(name);
    if (name === 'newif') skip = 1;
    else if (name === 'let') skip = 2;
    else if (name === 'begin') body ||= text.startsWith('{document}', at);
    else if (set && switches.has(`if${set[1]}`)) s.sets.push({ name: `if${set[1]}`, on: set[2] === 'true', sure: !open.length && !ifs.length && !body });
    else if (name === 'else') { const top = ifs.at(-1); if (top && top.other < 0) { top.otherwise = start; top.other = at; } }
    else if (name === 'fi') { const top = ifs.pop(); if (top) { top.end = start; s.ifs.push(top); } }
    else if (conditionalKind(name, switches) !== 'no' && (switches.has(name) || !DRAFT_BRANCHES.has(name))) {
      if (name === 'ifdefined') skip = 1;
      ifs.push({ name: name === 'if' && text[at] === '0' ? 'if0' : name, from: marks[k + 2], start: name === 'if' ? at + 1 : name === 'ifdefined' ? marks[k + 4] ?? at : at, otherwise: -1, other: -1, end: -1 });
    }
  }
  return s;
}

const marksOf = (code: string) => [...code.matchAll(/\\(?:[A-Za-z@]+|[^])/g)].flatMap((m) => [m.index, m.index + m[0].length, m.index]);
/** A file's name without folder and extension: files are matched by it alone, which finds too many rather than too few. */
const stem = (f: string) => path.posix.basename(f.trim()).replace(/\.[^.]+$/, '');
/** The paper's own packages and classes: not cleaned, but what they define counts. */
const isPackage = (f: string) => /\.(sty|cls|clo|def|cfg)$/i.test(f);
/** The files a piece of source reads. */
const reads = (code: string) => [...code.matchAll(/\\(?:input|include|subfile|(?:sub)?import\*?\s*\{[^{}]*\}|InputIfFileExists|usepackage|RequirePackage|documentclass|LoadClass)(?![A-Za-z@])\s*(?:\[[^\]]*\])?\s*\{?\s*([^\s{}\\]+)/g)].flatMap((m) => m[1].split(',').map(stem));

/** Which commands, switches and environments of the paper may hold such text. */
function placesOf(texts: string[], conditionals: ReadonlySet<string>, verbatimEnvs: ReadonlySet<string>): Places {
  const envs = new Set(NOTE_ENVS);
  const uses: Places['uses'] = new Map();
  const dropping = new Set<string>();
  const callers = new Map<string, string[]>();
  const reached: string[] = [];
  const add = (name: string, args: number) => uses.set(name, Math.max(args, uses.get(name) ?? 1));
  const files = texts.map((t) => { const code = codeOnly(t.replace(/\r\n?/g, '\n'), verbatimEnvs); const defs = new Map<string, MacroDef[]>(); macroDefs(code, defs); return { code, marks: marksOf(code), defs }; });
  const switches = new Set([...conditionals, ...files.flatMap(({ code }) => [...code.matchAll(/\\(?:new|provide)(?:toggle|bool(?:ean)?)\s*\{([^{}]+)\}/g)].map((m) => `if${m[1].trim()}`))]);

  const said = new Map<string, Set<boolean | null>>();
  const say = (name: string, value: boolean | null) => { const all = said.get(name); if (all) all.add(value); else said.set(name, new Set([value])); };
  for (const { code, marks } of files) {
    for (const { name, on, sure } of scan(code, marks, switches).sets) say(name, sure ? on : null);
    for (const m of code.matchAll(/[{=]([A-Za-z@]+)(?=[}=])|\\(?:let|[gex]?def)\s*\\(if[A-Za-z@]+)/g)) say(m[2] ?? `if${m[1]}`, null);
  }
  const values = new Map([...switches].filter((s) => (said.get(s)?.size ?? 0) < 2 && !said.get(s)?.has(null)).map((s) => [s, said.get(s)?.has(true) ?? false]));

  for (const { code, defs } of files) {
    for (const m of code.matchAll(/\\(?:ex|in)cludecomment\s*\{([^{}]+)\}|\\(?:(?:re)?newenvironment|[A-Z][a-z]+DocumentEnvironment|(?:Re)?[nN]ewEnviron)\*?\s*\{([^{}]+)\}([^]{0,1000})/g)) {
      if (m[1] || canHide(m[3]) || !/\\BODY/.test(m[3]) && /Environ\*?\s*\{/.test(m[0].slice(0, 40)) ) envs.add((m[1] ?? m[2]).trim());
    }
    // a published class or package has conditionals for its own reasons: of its commands only those that a switch may turn off as a whole
    const published = /\\Provides(?:Class|Package|Expl)/.test(code);
    for (const [name, all] of defs) {
      for (const d of all) {
        const tested = [...d.body.matchAll(/\\(if[A-Za-z@]+)/g)].filter((m) => switches.has(m[1]));
        const value = new Set(tested.map((m) => m[1])).size === 1 ? values.get(tested[0][1]) : undefined;
        const [yes, no = ''] = d.body.split('\\else');
        const drops = /\\@gobble/.test(d.body) || (d.args > 0 && !/#\d/.test(d.body)) || (value !== undefined && !d.body.slice(0, tested[0].index).includes('#') && !(value ? yes : no).includes('#'));
        if (drops) { reached.push(name); dropping.add(name); }
        if (drops || (value === undefined && (published ? tested.length > 0 && /^\s*\\if[^]*\\fi\s*$/.test(d.body) : canHide(d.body)))) add(name, d.args);
        for (const m of d.body.matchAll(/\\([A-Za-z@]+)/g)) { const list = callers.get(m[1]); if (list) list.push(name); else callers.set(m[1], [name]); }
      }
    }
    for (const [name, all] of defs) if (uses.has(name)) add(name, Math.max(...all.map((d) => d.args)));
  }
  // a command that calls a note command, or one that drops what it is given, is one
  for (const name of NOTE_COMMANDS) reached.push(name);
  for (let name = reached.pop(); name !== undefined; name = reached.pop()) {
    for (const caller of callers.get(name) ?? []) { add(caller, 1); reached.push(caller); dropping.add(caller); }
    callers.delete(name);
  }
  for (const name of NOTE_COMMANDS) uses.delete(name);
  return { uses, drops: dropping, switches, values, envs };
}

/** The texts in one cleaned file; `marks` as cleanTex fills it. Offsets are in `text`. `preamble`: the file is read before \begin{document}. */
function hiddenIn(text: string, marks: number[], places: Places, isFile: (name: string) => boolean, preamble: boolean): Array<Omit<HiddenText, 'file' | 'line'> & { from: number }> {
  const found: ReturnType<typeof hiddenIn> = [];
  const { close, parameters, ifs, outside } = scan(text, marks, places.switches);
  /** Text that holds a `#1` is a definition's plumbing. */
  const holdsParameter = (start: number, end: number) => {
    let lo = 0;
    let hi = parameters.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (parameters[mid] < start) lo = mid + 1; else hi = mid; }
    return parameters[lo] < end;
  };
  const add = (group: string, command: string, start: number, end: number, from: number, fixed = false) => {
    if (end <= start || holdsParameter(start, end)) return;
    const what = text.slice(start, end);
    if (NO_WORDS.test(what) || (what.length < 200 && isFile(what.trim()))) return;
    found.push({ group, command, start, end, from, fixed: fixed || SETS.test(what) });
  };

  // before \begin{document} a branch is code, not text
  let body = preamble ? Infinity : 0;
  for (let k = 0; k < marks.length && !preamble; k += 3) if (text.startsWith('\\begin{document}', marks[k])) { body = marks[k]; break; }
  for (const c of ifs) {
    const constant = ['iftrue', 'iffalse', 'if0'].includes(c.name);
    if (c.start < body || !(constant || c.name === 'ifdefined' || places.switches.has(c.name))) continue;
    const value = constant ? c.name === 'iftrue' : places.values.get(c.name);
    const side = (first: boolean, start: number, end: number) => { if (value !== first) add(`${value === undefined ? '' : '-'}\\${c.name} ${first}`, `\\${c.name}`, start, end, c.from, c.name === 'ifdefined'); };
    side(true, c.start, c.other < 0 ? c.end : c.otherwise);
    if (c.other >= 0) side(false, c.other, c.end);
  }
  /** A condition that asks for a toggle or boolean of the paper's own. */
  const ownTest = (condition: string) => (condition.match(/[A-Za-z@]+/g) ?? []).some((n) => places.switches.has(`if${n}`));

  const envs: Array<{ name: string; from: number; start: number }> = [];
  for (let k = 0; k < marks.length; k += 3) {
    const [start, end, from] = [marks[k], marks[k + 1], marks[k + 2]];
    const name = text.slice(start + 1, Math.min(end, start + 60));
    if (name === 'begin' || name === 'end') {
      const env = /^\{([^{}\n]{1,60})\}/.exec(text.slice(end, end + 64))?.[1];
      if (!env || !places.envs.has(env)) continue;
      const inside = end + env.length + 2;
      if (name === 'begin') envs.push({ name: env, from, start: text[inside] === '\n' ? inside + 1 : inside });
      else if (envs.at(-1)?.name === env) { const e = envs.pop()!; add(`\\begin{${env}}`, `\\begin{${env}}`, e.start, start, e.from); }
      continue;
    }
    const use = places.uses.get(name);
    const draft = DRAFT_BRANCHES.has(name) && !places.switches.has(name);
    if (use === undefined && (start < body || !(draft || BRANCHES.has(name)))) continue;
    const ahead = text.slice(Math.max(0, start - 80), start);
    if (DEFINERS.test(ahead) || LET_TARGET.test(ahead)) continue;
    let j = text[end] === '*' ? end + 1 : end;
    let condition = '';
    const plain = places.drops.has(name) ? '-' : '';
    // before the document and in no group, it is a call that sets something up, whatever this paper's definition of it does
    const setting = start < body && outside.has(start);
    for (let n = draft && /^if(?:draft|option)/.test(name) ? 1 : 0; n < (use ?? 3); n++) {
      let p = skipArgumentSpace(text, j);
      if (use && text[p] === '[') {
        let to = p + 1;
        while (to < text.length && to < p + 500 && text[to] !== ']') to = (text[to] === '{' && close.get(to)) || to + 1;
        if (text[to] === ']') {
          if (/\s/.test(text.slice(p + 1, to).trim())) add(`${plain}\\${name}[]`, `\\${name}`, p + 1, to, from, setting);
          p = skipArgumentSpace(text, to + 1);
        }
      }
      const to = close.get(p);
      if (to === undefined) break;
      if (use) add(`${plain}\\${name}`, `\\${name}`, p + 1, to - 1, from, setting);
      else if (n) add(`\\${name}{${condition}} ${n}`, `\\${name}`, p + 1, to - 1, from, draft);
      else { condition = text.slice(p + 1, to - 1); if (condition.length > 200 || !(draft || ownTest(condition))) break; }
      j = to;
    }
  }
  return found;
}

/**
 * Cleans the kept TeX sources (exported for tests). Bytes go through
 * latin1, which maps each byte to one character and back: what the cleaner
 * acts on is ASCII, and no byte of a UTF-8 sequence or of a Latin-1 or
 * Windows-1252 character is, so every other byte stays as it was, whatever
 * the file's encoding. Packages, bibliographies, code and data keep their
 * bytes: % is not a comment in all of them. A file the paper prints
 * verbatim (\lstinputlisting and the like) is never cleaned.
 */
export function cleanFiles(files: Record<string, Uint8Array>, keep: string[], rootDir: string, names: string[] = Object.keys(files)): CleanedFiles {
  const text = new Map(keep.filter((f) => isText(f, files[f])).map((f) => [f, Buffer.from(files[f]).toString('latin1')]));
  const tex = [...text.keys()].filter((f) => TEX_SOURCE.test(f));
  const defining = [...text.keys()].filter(isPackage);
  const info = projectTex([...tex, ...defining].map((f) => text.get(f)!));
  const places = placesOf([...tex, ...defining].map((f) => text.get(f)!), info.conditionals, new Set([...info.verbatimEnvs, 'comment']));
  const own = [...tex, ...defining.filter((f) => !PUBLISHED.test(text.get(f)!))].map((f) => codeOnly(text.get(f)!, info.verbatimEnvs));
  const elsewhere = own.some((code) => OUTPUT.test(code));
  // the files read before \begin{document}, and what those read
  const preamble = new Set<string>();
  const queue = tex.map((f) => text.get(f)!).filter((t) => t.includes('\\begin{document}')).map((t) => t.slice(0, t.indexOf('\\begin{document}')));
  for (let t = queue.pop(); t !== undefined; t = queue.pop()) {
    for (const s of reads(t)) if (!preamble.has(s)) { preamble.add(s); queue.push(...tex.filter((f) => stem(f) === s).map((f) => text.get(f)!)); }
  }
  const at = (a: string) => [path.posix.normalize(path.posix.join(rootDir, a)), path.posix.normalize(a)];
  const printed = new Set(info.verbatimInputs.flatMap(at));
  const known = new Set(names.flatMap((f) => [f, f.replace(/\.[^./]+$/, '')]));
  const isFile = (name: string) => at(name).some((f) => known.has(f));
  const out: CleanedFiles = { cleaned: {}, stats: { comments: 0, blocks: 0, notes: 0, notesLeft: [], uncleaned: [], tooLarge: [] }, hidden: [], shifts: {}, engines: own.some((code) => ENGINE.test(code)) };
  for (const f of keep) {
    const source = text.get(f);
    out.cleaned[f] = Buffer.from(files[f]);
    if (source === undefined) continue;
    if (!tex.includes(f) || printed.has(f)) { out.stats.uncleaned.push(f); continue; }
    const marks: number[] = [];
    const r = cleanTex(source, { commentEnv: info.commentEnv, notes: true, verbatimEnvs: info.verbatimEnvs, conditionals: info.conditionals, noteArgs: info.noteArgs, marks });
    out.stats.comments += r.stats.comments; out.stats.blocks += r.stats.blocks; out.stats.notes += r.stats.notes;
    for (const n of r.stats.notesLeft) out.stats.notesLeft.push({ file: f, ...n });
    out.cleaned[f] = Buffer.from(r.text, 'latin1');
    // the marks count a line end as one character
    const lf = r.text.replace(/\r\n/g, '\n');
    const sourceLine = lineFinder(source.replace(/\r\n?/g, '\n'));
    const cleanLine = lineFinder(lf);
    const byte = (o: number) => (lf.length === r.text.length ? o : o + cleanLine(o) - 1);
    const shifts: LineShifts[string] = [];
    const commands = Array.from({ length: marks.length / 3 }, (_, k) => [marks[k * 3], marks[k * 3 + 2]] as const).filter(([start]) => start >= 0).sort((a, b) => a[0] - b[0]);
    for (const [start, from] of commands) {
      const lines = sourceLine(from) - cleanLine(start);
      if (lines !== (shifts.at(-1)?.[1] ?? 0)) shifts.push([byte(start), lines]);
    }
    out.shifts[f] = shifts;
    for (const { from, ...h } of hiddenIn(lf, marks, places, isFile, preamble.has(stem(f)) && !source.includes('\\begin{document}'))) out.hidden.push({ file: f, line: sourceLine(from), ...h, start: byte(h.start), end: byte(h.end), fixed: h.fixed || elsewhere });
  }
  // a published one counts when the text hangs on a command or switch of its own
  const asked = new Set(out.hidden.filter((h) => !h.fixed).map((h) => h.command.slice(1)));
  out.engines ||= defining.filter((f) => PUBLISHED.test(text.get(f)!)).map((f) => codeOnly(text.get(f)!, info.verbatimEnvs))
    .some((code) => ENGINE.test(code) && [...code.matchAll(/\\([A-Za-z@]+)/g)].some((m) => asked.has(m[1])));
  return out;
}

/** The files without the given texts; the braces, the conditional or the environment around each stay. */
export function withoutTexts(files: Record<string, Buffer>, hidden: HiddenText[]): Record<string, Buffer> {
  const out = { ...files };
  for (const file of new Set(hidden.map((h) => h.file))) {
    const parts: Buffer[] = [];
    let at = 0;
    for (const h of hidden.filter((x) => x.file === file).sort((a, b) => a.start - b.start)) {
      if (h.start > at) parts.push(files[file].subarray(at, h.start));
      at = Math.max(at, h.end);
    }
    out[file] = Buffer.concat([...parts, files[file].subarray(at)]);
  }
  return out;
}

/** `shifts` for the files `withoutTexts` gives: `files` and `hidden` are what it was given. */
export function shiftsWithout(shifts: LineShifts, files: Record<string, Buffer>, hidden: HiddenText[]): LineShifts {
  const out = { ...shifts };
  for (const file of new Set(hidden.map((h) => h.file))) {
    const cuts: Array<[number, number]> = [];
    for (const h of hidden.filter((x) => x.file === file).sort((a, b) => a.start - b.start)) {
      const last = cuts.at(-1);
      if (last && h.start <= last[1]) last[1] = Math.max(last[1], h.end); else cuts.push([h.start, h.end]);
    }
    const old = shifts[file] ?? [];
    const next: LineShifts[string] = [];
    let k = 0;
    let lines = 0;
    let bytes = 0;
    let cutLines = 0;
    const upTo = (end: number) => { for (; k < old.length && old[k][0] < end; k++) { lines = old[k][1]; next.push([old[k][0] - bytes, lines + cutLines]); } };
    for (const [start, end] of cuts) {
      upTo(start);
      for (; k < old.length && old[k][0] <= end; k++) lines = old[k][1];
      for (let nl = files[file].indexOf(10, start); nl >= 0 && nl < end; nl = files[file].indexOf(10, nl + 1)) cutLines++;
      bytes += end - start;
      next.push([end - bytes, lines + cutLines]);
    }
    upTo(Infinity);
    out[file] = next;
  }
  return out;
}

export const CLEAN_LIMITS = { ms: Number(process.env.ALDINE_CLEAN_MS || '') || 20_000, startMs: 30_000, heapMb: 512, bytes: 4_000_000 };

/** cleanFiles off the event loop, within a time and a memory limit; rejects when it takes more.
 *  Only files that are cleaned or define commands go there, the documents first, then from the smallest; what is
 *  past CLEAN_LIMITS.bytes is data rather than writing: it stays as it is and is named in `tooLarge`. */
export function cleanInWorker(files: Record<string, Buffer>, keep: string[], rootDir: string): Promise<CleanedFiles> {
  const all = keep.filter((f) => isText(f, files[f]));
  const read = all.filter((f) => TEX_SOURCE.test(f) || isPackage(f));
  const later = new Map(read.map((f) => [f, files[f].includes('\\begin{document}') ? 0 : files[f].length]));
  let bytes = 0;
  const small = new Set([...read].sort((a, b) => later.get(a)! - later.get(b)!).filter((f) => (bytes += files[f].length) <= CLEAN_LIMITS.bytes));
  const text = read.filter((f) => small.has(f));
  return inWorker<CleanedFiles>(import.meta.url, { kind: 'aldine-clean', files: Object.fromEntries(text.map((f) => [f, files[f]])), keep: text, rootDir, names: Object.keys(files) }).then((r) => ({
    ...r,
    cleaned: Object.fromEntries(keep.map((f) => [f, r.cleaned[f] ? Buffer.from(r.cleaned[f]) : files[f]])),
    stats: { ...r.stats, uncleaned: all.filter((f) => !read.includes(f) || r.stats.uncleaned.includes(f)), tooLarge: read.filter((f) => !small.has(f)) },
  }));
}

/** Runs the module at `url` in a worker with `data` (its workerData), within CLEAN_LIMITS; the module posts 'ready', then its answer. */
export function inWorker<T>(url: string, data: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    // run from source, a worker finds the modules beside it only with tsx's loader, which it does not inherit
    const start = url.endsWith('.ts')
      ? { code: `import(${JSON.stringify(import.meta.resolve('tsx/esm/api'))}).then((t) => { t.register(); return import(${JSON.stringify(url)}); })`, eval: true }
      : { code: new URL(url), eval: false };
    const worker = new Worker(start.code, { eval: start.eval, workerData: data, resourceLimits: { maxOldGenerationSizeMb: CLEAN_LIMITS.heapMb } });
    const finish = (settle: () => void) => { clearTimeout(timer); void worker.terminate(); settle(); };
    const tooLong = () => finish(() => reject(new Error('cleaning took too long')));
    let timer = setTimeout(tooLong, CLEAN_LIMITS.startMs);
    worker.on('message', (r: T | 'ready') => {
      if (r === 'ready') { clearTimeout(timer); timer = setTimeout(tooLong, CLEAN_LIMITS.ms); return; }
      finish(() => resolve(r));
    });
    worker.once('error', (err) => finish(() => reject(err)));
    worker.once('exit', (code) => finish(() => reject(new Error(`cleaning ended with code ${code}`))));
  });
}

if (!isMainThread && workerData?.kind === 'aldine-clean') {
  parentPort?.postMessage('ready');
  parentPort?.postMessage(cleanFiles(workerData.files, workerData.keep, workerData.rootDir, workerData.names));
}
