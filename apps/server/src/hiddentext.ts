import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { cleanTex, codeOnly, conditionalKind, DEFINERS, LET_TARGET, lineFinder, macroDefs, NOTE_COMMANDS, projectTex, skipArgumentSpace, type MacroDef } from './texclean.js';

/**
 * Text in the source that the PDF may not show: notes behind a switch, given
 * to a command that drops them, or in an environment that does. What is
 * found here is a guess and decides nothing: submission.ts typesets the
 * paper without the text and takes it out only when the PDF stays the same
 * byte for byte. So the rules are rough, and each is one pass over the text.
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
  /** Named, never tried: it loads, defines or sets something, or hangs on a test on the engine. */
  fixed?: boolean;
}

export interface CleanedFiles {
  cleaned: Record<string, Buffer>;
  stats: { comments: number; blocks: number; notes: number; notesLeft: Array<{ file: string; line: number; command: string }>; uncleaned: string[]; tooLarge: string[] };
  hidden: HiddenText[];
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
/** What a test on the engine or the kind of output names. The same PDF from
 *  one engine says nothing about another, so nothing that hangs on such a
 *  test is ever tried. */
const ENGINE = /xetex|xelatex|luatex|lualatex|directlua|luahb|pdf|\\?hcode|html|latexml|tutex|(?:^|if|[^a-z])dvi|(?:^|if|\\)(?:u?p|v|e)tex|engine|outputmode|fontspec|unicode-?math|umath|tex4ht|lwarp/i;
/** Code that loads, defines or sets something: what it does may show only in another engine or at the publisher. */
const SETS = /\\(?:[A-Za-z@]*(?:[Nn]ew(?!line|page|block)|[Pp]rovide|[Dd]eclare|PassOptions|Require|usepackage|library|LoadClass|AtBegin|AtEnd|addto|patch)[A-Za-z@]*|[gex]?def|let|futurelet|csname|cs[gex]?def|csg?let|@namedef|set(?!minus)[A-Za-z@]*|[A-Za-z@]*setup|input|include|import|subfile|global|catcode|[A-Za-z@]+(?:true|false))(?![A-Za-z@])/;

/** Nothing but commands and brackets: `\item \stub{}{}`. No text matches two of the alternatives. */
const NO_WORDS = /^(?:\\(?:begin|end)\{[^{}]*\}|\\(?!(?:begin|end)\{)[A-Za-z@]+\*?|[\s{}[\]%])*$/;

interface Places {
  /** Commands, and how many arguments each takes. */
  uses: Map<string, number>;
  /** Those that plainly print nothing of them. */
  drops: Set<string>;
  /** The paper's \newif switches; its toggles and booleans, each as `if` and its name. */
  switches: ReadonlySet<string>;
  toggles: ReadonlySet<string>;
  /** Commands and switches that a test on the engine sets or uses. */
  engine: ReadonlySet<string>;
  /** The files such a test reads, by their stem. */
  engineFiles: ReadonlySet<string>;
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
  /** What hangs on a test on the engine, in order and without overlaps. */
  engine: Array<[number, number]>;
  /** `\xtrue` and `\xfalse`; `sure`: in no group, no conditional and not in the document itself. */
  sets: Array<{ name: string; on: boolean; sure: boolean }>;
  /** Where the commands before \begin{document} start that are in no group. */
  outside: Set<number>;
}

/** One pass over a text; `marks` are its commands as cleanTex lists them, [start, end, source]. */
function scan(text: string, marks: number[], switches: ReadonlySet<string>, engine: ReadonlySet<string>): Scan {
  const s: Scan = { close: new Map(), parameters: [], ifs: [], engine: [], sets: [], outside: new Set() };
  const tests = (what: string) => ENGINE.test(what) || [...what.matchAll(/[A-Za-z@]+/g)].some(([w]) => engine.has(w) || engine.has(`if${w}`));
  const open: number[] = [];
  const ifs: Array<Scan['ifs'][number] & { engine: boolean }> = [];
  const regions: Scan['engine'] = [];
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
    else if (name === 'fi') { const top = ifs.pop(); if (top) { top.end = start; s.ifs.push(top); if (top.engine) regions.push([top.start, start]); } }
    else if (conditionalKind(name, switches) !== 'no') {
      const one = name === 'ifdefined';
      if (one) skip = 1;
      const operand = switches.has(name) || conditionalKind(name, switches) === 'unknown' ? '' : one ? text.slice(at, marks[k + 4] ?? at) : text.slice(at, at + 60);
      ifs.push({ name: name === 'if' && text[at] === '0' ? 'if0' : name, from: marks[k + 2], start: name === 'if' ? at + 1 : at, otherwise: -1, other: -1, end: -1, engine: tests(`${name} ${operand}`) });
    }
  }
  for (const c of ifs) if (c.engine) regions.push([c.start, text.length]);
  // the kind that takes its branches as arguments: \ifdef{\XeTeXversion}{…}{…}, \sys_if_engine_luatex:TF {…}{…}
  for (let k = 0; k < marks.length; k += 3) {
    const [start, end] = [marks[k], marks[k + 1]];
    if (!/if|^sys$/i.test(text.slice(start + 1, Math.min(end, start + 60)))) continue;
    let p = end + /^[^{}]{0,60}/.exec(text.slice(end, end + 60))![0].length;
    const first = s.close.get(p);
    if (first === undefined || !tests(text.slice(start + 1, Math.min(first, p + 200)))) continue;
    for (let to = s.close.get(p); to !== undefined; to = s.close.get(p)) p = skipArgumentSpace(text, to);
    regions.push([start, p]);
  }
  for (const r of regions.sort((a, b) => a[0] - b[0])) {
    const last = s.engine.at(-1);
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]); else s.engine.push([...r]);
  }
  return s;
}

const marksOf = (code: string) => [...code.matchAll(/\\(?:[A-Za-z@]+|[^])/g)].flatMap((m) => [m.index, m.index + m[0].length, m.index]);
/** A file's name without folder and extension: files are matched by it alone, which finds too many rather than too few. */
const stem = (f: string) => path.posix.basename(f.trim()).replace(/\.[^.]+$/, '');
/** The files a piece of source reads. */
const reads = (code: string) => [...code.matchAll(/\\(?:input|include|subfile|(?:sub)?import\*?\s*\{[^{}]*\}|InputIfFileExists|usepackage|RequirePackage|documentclass|LoadClass)(?![A-Za-z@])\s*(?:\[[^\]]*\])?\s*\{?\s*([^\s{}\\]+)/g)].flatMap((m) => m[1].split(',').map(stem));

/** Which commands, switches and environments of the paper may hold such text. */
function placesOf(texts: Map<string, string>, switches: ReadonlySet<string>, verbatimEnvs: ReadonlySet<string>): Places {
  const envs = new Set(NOTE_ENVS);
  const uses: Places['uses'] = new Map();
  const dropping = new Set<string>();
  const callers = new Map<string, string[]>();
  const reached: string[] = [];
  const add = (name: string, args: number) => uses.set(name, Math.max(args, uses.get(name) ?? 1));
  const files = [...texts].map(([f, t]) => { const code = codeOnly(t.replace(/\r\n?/g, '\n'), verbatimEnvs); const defs = new Map<string, MacroDef[]>(); macroDefs(code, defs); return { name: stem(f), code, marks: marksOf(code), defs }; });
  const toggles = new Set(files.flatMap(({ code }) => [...code.matchAll(/\\(?:new|provide)(?:toggle|bool(?:ean)?)\s*\{([^{}]+)\}/g)].map((m) => `if${m[1].trim()}`)));

  const said = new Map<string, Set<boolean | null>>();
  const say = (name: string, value: boolean | null) => { const all = said.get(name); if (all) all.add(value); else said.set(name, new Set([value])); };
  for (const { code, marks } of files) {
    for (const { name, on, sure } of scan(code, marks, switches, new Set()).sets) say(name, sure ? on : null);
    for (const m of code.matchAll(/[{=]([A-Za-z@]+)(?=[}=])|\\(?:let|[gex]?def)\s*\\(if[A-Za-z@]+)/g)) say(m[2] ?? `if${m[1]}`, null);
  }
  const values = new Map([...switches].filter((s) => (said.get(s)?.size ?? 0) < 2 && !said.get(s)?.has(null)).map((s) => [s, said.get(s)?.has(true) ?? false]));

  // what a test on the engine sets, what that decides in turn, and the commands that ask for either
  const engine = new Set<string>();
  const whole = new Set<string>();
  const own = new Set([...switches, ...toggles, ...files.flatMap(({ defs }) => [...defs.keys()])]);
  const named = (code: string) => [...code.matchAll(/[{/]([A-Za-z@]+)(?=[}=])|\\([A-Za-z@]+)/g)].flatMap((m) => (m[1] ? [`if${m[1]}`] : [m[2], `if${m[2].replace(/(?:true|false)$/, '')}`]));
  for (let size = -1, pass = 0; size !== engine.size + whole.size; pass++) {
    size = engine.size + whole.size;
    // a chain this long is no paper's: nothing is offered then
    if (pass > 20) { for (const n of own) engine.add(n); break; }
    for (const { name, code, marks, defs } of files) {
      for (const [from, to] of whole.has(name) ? [[0, code.length]] : scan(code, marks, switches, engine).engine) {
        const part = code.slice(from, to);
        for (const n of named(part)) if (own.has(n)) engine.add(n);
        for (const f of reads(part)) whole.add(f);
      }
      for (const [command, all] of defs) {
        for (const { body } of all) {
          const names = named(body);
          if (engine.has(command)) { for (const n of names) if (switches.has(n) || toggles.has(n)) engine.add(n); }
          else if (names.some((n) => engine.has(n)) || (ENGINE.test(body) && scan(body, marksOf(body), switches, engine).engine.length)) engine.add(command);
        }
      }
    }
  }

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
  for (const name of [...NOTE_COMMANDS, ...engine]) uses.delete(name);
  return { uses, drops: dropping, switches, toggles, engine, engineFiles: whole, values, envs };
}

/** The texts in one cleaned file; `marks` as cleanTex fills it. Offsets are in `text`. `preamble`: the file is read before \begin{document}. */
function hiddenIn(text: string, marks: number[], places: Places, isFile: (name: string) => boolean, preamble: boolean, whole: boolean): Array<Omit<HiddenText, 'file' | 'line'> & { from: number }> {
  const found: ReturnType<typeof hiddenIn> = [];
  const { close, parameters, ifs, engine, outside } = scan(text, marks, places.switches, places.engine);
  /** Text that holds a `#1` is a definition's plumbing. */
  const holdsParameter = (start: number, end: number) => {
    let lo = 0;
    let hi = parameters.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (parameters[mid] < start) lo = mid + 1; else hi = mid; }
    return parameters[lo] < end;
  };
  const add = (group: string, command: string, start: number, end: number, from: number, setting = false) => {
    if (end <= start || holdsParameter(start, end)) return;
    const what = text.slice(start, end);
    if (NO_WORDS.test(what) || (what.length < 200 && isFile(what.trim()))) return;
    found.push({ group, command, start, end, from, fixed: whole || setting || SETS.test(what) || engine.some(([a, b]) => a < end && start < b) });
  };

  // before \begin{document} a branch is code, not text
  let body = preamble ? Infinity : 0;
  for (let k = 0; k < marks.length && !preamble; k += 3) if (text.startsWith('\\begin{document}', marks[k])) { body = marks[k]; break; }
  for (const c of ifs) {
    const constant = ['iftrue', 'iffalse', 'if0'].includes(c.name);
    if (c.start < body || places.engine.has(c.name) || !(constant || places.switches.has(c.name))) continue;
    const value = constant ? c.name === 'iftrue' : places.values.get(c.name);
    const side = (first: boolean, start: number, end: number) => { if (value !== first) add(`${value === undefined ? '' : '-'}\\${c.name} ${first}`, `\\${c.name}`, start, end, c.from); };
    side(true, c.start, c.other < 0 ? c.end : c.otherwise);
    if (c.other >= 0) side(false, c.other, c.end);
  }
  /** A condition on the paper's own toggles and booleans alone. */
  const ownTest = (condition: string) => (condition.match(/\\[A-Za-z@]+/g) ?? []).every((c) => /^\\(?:boolean|not|NOT|and|AND|or|OR)$/.test(c))
    && condition.replace(/\\(?:[A-Za-z@]+|[()])|[{}]/g, ' ').trim().split(/\s+/).every((n) => (places.toggles.has(`if${n}`) || places.switches.has(`if${n}`)) && !places.engine.has(`if${n}`));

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
    if (use === undefined && (start < body || !BRANCHES.has(name))) continue;
    const ahead = text.slice(Math.max(0, start - 80), start);
    if (DEFINERS.test(ahead) || LET_TARGET.test(ahead)) continue;
    let j = text[end] === '*' ? end + 1 : end;
    let condition = '';
    const plain = places.drops.has(name) ? '-' : '';
    // before the document and in no group, it is a call that sets something up, whatever this paper's definition of it does
    const setting = start < body && outside.has(start);
    for (let n = 0; n < (use ?? 3); n++) {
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
      else if (n) add(`\\${name}{${condition}} ${n}`, `\\${name}`, p + 1, to - 1, from);
      else { condition = text.slice(p + 1, to - 1); if (condition.length > 200 || !ownTest(condition)) break; }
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
  // The paper's own packages and classes are not cleaned, but what they define counts.
  const defining = [...text.keys()].filter((f) => /\.(sty|cls|clo|def|cfg)$/i.test(f));
  const info = projectTex([...tex, ...defining].map((f) => text.get(f)!));
  const places = placesOf(new Map([...tex, ...defining].map((f) => [f, text.get(f)!])), info.conditionals, new Set([...info.verbatimEnvs, 'comment']));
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
  const out: CleanedFiles = { cleaned: {}, stats: { comments: 0, blocks: 0, notes: 0, notesLeft: [], uncleaned: [], tooLarge: [] }, hidden: [] };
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
    for (const { from, ...h } of hiddenIn(lf, marks, places, isFile, preamble.has(stem(f)) && !source.includes('\\begin{document}'), places.engineFiles.has(stem(f)))) out.hidden.push({ file: f, line: sourceLine(from), ...h, start: byte(h.start), end: byte(h.end) });
  }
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

export const CLEAN_LIMITS = { ms: Number(process.env.ALDINE_CLEAN_MS || '') || 20_000, startMs: 30_000, heapMb: 512, bytes: 4_000_000 };

/** cleanFiles off the event loop, within a time and a memory limit; rejects when it takes more.
 *  Text files past CLEAN_LIMITS.bytes, counted from the smallest, are data rather than writing: they stay as they are and are named in `tooLarge`. */
export function cleanInWorker(files: Record<string, Buffer>, keep: string[], rootDir: string): Promise<CleanedFiles> {
  let bytes = 0;
  const all = keep.filter((f) => isText(f, files[f]));
  const small = new Set([...all].sort((a, b) => files[a].length - files[b].length).filter((f) => (bytes += files[f].length) <= CLEAN_LIMITS.bytes));
  const text = all.filter((f) => small.has(f));
  return new Promise((resolve, reject) => {
    // run from source, a worker finds ./texclean.js only with tsx's loader, which it does not inherit
    const start = import.meta.url.endsWith('.ts')
      ? { code: `import(${JSON.stringify(import.meta.resolve('tsx/esm/api'))}).then((t) => { t.register(); return import(${JSON.stringify(import.meta.url)}); })`, eval: true }
      : { code: new URL('./hiddentext.js', import.meta.url), eval: false };
    const worker = new Worker(start.code, {
      eval: start.eval,
      workerData: { kind: 'aldine-clean', files: Object.fromEntries(text.map((f) => [f, files[f]])), keep: text, rootDir, names: Object.keys(files) },
      resourceLimits: { maxOldGenerationSizeMb: CLEAN_LIMITS.heapMb },
    });
    const finish = (settle: () => void) => { clearTimeout(timer); void worker.terminate(); settle(); };
    const tooLong = () => finish(() => reject(new Error('cleaning took too long')));
    let timer = setTimeout(tooLong, CLEAN_LIMITS.startMs);
    worker.on('message', (r: CleanedFiles | 'ready') => {
      if (r === 'ready') { clearTimeout(timer); timer = setTimeout(tooLong, CLEAN_LIMITS.ms); return; }
      const cleaned = Object.fromEntries(keep.map((f) => [f, r.cleaned[f] ? Buffer.from(r.cleaned[f]) : files[f]]));
      finish(() => resolve({ ...r, cleaned, stats: { ...r.stats, tooLarge: all.filter((f) => !small.has(f)) } }));
    });
    worker.once('error', (err) => finish(() => reject(err)));
    worker.once('exit', (code) => finish(() => reject(new Error(`cleaning ended with code ${code}`))));
  });
}

if (!isMainThread && workerData?.kind === 'aldine-clean') {
  parentPort?.postMessage('ready');
  parentPort?.postMessage(cleanFiles(workerData.files, workerData.keep, workerData.rootDir, workerData.names));
}
