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
}

export interface CleanedFiles {
  cleaned: Record<string, Buffer>;
  stats: { comments: number; blocks: number; notes: number; notesLeft: Array<{ file: string; line: number; command: string }>; uncleaned: string[] };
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
/** Commands that take two branches as their last arguments, and how many arguments come first. */
const BRANCHES: Record<string, number> = { ifthenelse: 1, ifbool: 1, iftoggle: 1, ifdef: 1, ifundef: 1, ifdraft: 0 };
const NOTE_ENVS = ['todo', 'todos', 'TODO', 'todoenv', 'todonote', 'todonotes', 'todolist', 'draftnote', 'draftnotes'];

/** Nothing but commands and brackets: `\item \stub{}{}`. */
const NO_WORDS = /^(?:\\(?:begin|end)\{[^{}]*\}|\\[A-Za-z@]+\*?|[\s{}[\]%])*$/;

interface Places {
  /** Commands, and how many arguments each takes. */
  uses: Map<string, number>;
  /** Those that plainly print nothing of them. */
  drops: Set<string>;
  switches: ReadonlySet<string>;
  /** The switches the source sets in a way that leaves no doubt. What they print is in the PDF for all to see. */
  values: ReadonlyMap<string, boolean>;
  envs: Set<string>;
}

/** The \newif switches whose value is plain: what the last text that sets it says, when nothing sets it in a group, a conditional, the document itself or by name. */
function plainValues(codes: string[], switches: ReadonlySet<string>): Map<string, boolean> {
  const values = new Map([...switches].map((s) => [s, false]));
  const unsure = new Set<string>();
  for (const code of codes) {
    let depth = 0;
    let body = false;
    for (const m of code.matchAll(/\\newif\s*\\if[A-Za-z@]+|\\begin\{document\}|[{=]([A-Za-z@]+)(?=[}=])|\\([A-Za-z@]+)|\\[^]|[{}]/g)) {
      if (m[1]) unsure.add(`if${m[1]}`);
      const set = m[2] ? /^(.+)(true|false)$/.exec(m[2]) : null;
      if (set && switches.has(`if${set[1]}`)) { if (depth || body) unsure.add(`if${set[1]}`); else values.set(`if${set[1]}`, set[2] === 'true'); }
      else if (m[0].startsWith('\\begin{document')) body = true;
      else if (m[0][0] === '{' || (m[2] && conditionalKind(m[2], switches) !== 'no')) depth++;
      else if (m[0] === '}' || m[2] === 'fi') depth = Math.max(0, depth - 1);
    }
  }
  for (const s of unsure) values.delete(s);
  return values;
}

/** Which commands, switches and environments of the paper may hold such text. */
function placesOf(texts: string[], switches: ReadonlySet<string>, verbatimEnvs: ReadonlySet<string>): Places {
  const envs = new Set(NOTE_ENVS);
  const uses: Places['uses'] = new Map();
  const dropping = new Set<string>();
  const callers = new Map<string, string[]>();
  const reached: string[] = [];
  const add = (name: string, args: number) => uses.set(name, Math.max(args, uses.get(name) ?? 1));
  const codes = texts.map((t) => codeOnly(t.replace(/\r\n?/g, '\n'), verbatimEnvs));
  const values = plainValues(codes, switches);
  for (const code of codes) {
    for (const m of code.matchAll(/\\(?:ex|in)cludecomment\s*\{([^{}]+)\}|\\(?:(?:re)?newenvironment|[A-Z][a-z]+DocumentEnvironment|(?:Re)?[nN]ewEnviron)\*?\s*\{([^{}]+)\}([^]{0,1000})/g)) {
      if (m[1] || canHide(m[3]) || !/\\BODY/.test(m[3]) && /Environ\*?\s*\{/.test(m[0].slice(0, 40)) ) envs.add((m[1] ?? m[2]).trim());
    }
    // a published class or package has conditionals for its own reasons: of its commands only those that look switched off
    const published = /\\Provides(?:Class|Package|Expl)/.test(code);
    const defs = new Map<string, MacroDef[]>();
    macroDefs(code, defs);
    for (const [name, all] of defs) {
      for (const d of all) {
        const cond = [...d.body.matchAll(/\\(if[A-Za-z@]+)/g)].find((m) => switches.has(m[1]));
        const value = cond && values.get(cond[1]);
        const [yes, no = ''] = d.body.split('\\else');
        const drops = /\\@gobble/.test(d.body) || (d.args > 0 && !/#\d/.test(d.body)) || (value !== undefined && !d.body.slice(0, cond!.index).includes('#') && !(value ? yes : no).includes('#'));
        if (drops) { reached.push(name); dropping.add(name); }
        if (drops || (!published && value === undefined && canHide(d.body))) add(name, d.args);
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

/** The texts in one cleaned file; `marks` as cleanTex fills it. Offsets are in `text`. */
function hiddenIn(text: string, marks: number[], places: Places, isFile: (name: string) => boolean): Array<Omit<HiddenText, 'file' | 'line'> & { from: number }> {
  const found: ReturnType<typeof hiddenIn> = [];
  const close = new Map<number, number>();
  /** Places of `#1` … `#9`: text that holds one is a definition's plumbing. */
  const parameters: number[] = [];
  const holdsParameter = (start: number, end: number) => {
    let lo = 0;
    let hi = parameters.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (parameters[mid] < start) lo = mid + 1; else hi = mid; }
    return parameters[lo] < end;
  };
  const add = (group: string, command: string, start: number, end: number, from: number) => { if (end > start) found.push({ group, command, start, end, from }); };

  const open: number[] = [];
  const ifs: Array<{ name: string; from: number; start: number; other: number }> = [];
  const envs: Array<{ name: string; from: number; start: number }> = [];
  let at = 0;
  let skip = 0;
  for (let k = 0; k <= marks.length; k += 3) {
    const start = marks[k] ?? text.length;
    for (let j = at; j < start; j++) {
      const c = text[j];
      if (c === '{') open.push(j);
      else if (c === '}') { const o = open.pop(); if (o !== undefined) close.set(o, j + 1); }
      else if (c === '#' && text[j + 1] >= '1' && text[j + 1] <= '9') parameters.push(j);
    }
    at = marks[k + 1];
    const from = marks[k + 2];
    if (at === undefined || skip-- > 0) continue;
    skip = 0;
    const name = text.slice(start + 1, Math.min(at, start + 60));
    if (name === 'newif') skip = 1;
    else if (name === 'let') skip = 2;
    else if (name === 'begin' || name === 'end') {
      const env = /^\{([^{}\n]{1,60})\}/.exec(text.slice(at, at + 64))?.[1];
      if (!env || !places.envs.has(env)) continue;
      const body = at + env.length + 2;
      if (name === 'begin') envs.push({ name: env, from, start: text[body] === '\n' ? body + 1 : body });
      else if (envs.at(-1)?.name === env) { const e = envs.pop()!; add(`\\begin{${env}}`, `\\begin{${env}}`, e.start, start, e.from); }
    } else if (name === 'else') { const top = ifs.at(-1); if (top && top.other < 0) { top.other = at; branch(top, top.start, start, true); } }
    else if (name === 'fi') { const top = ifs.pop(); if (top) branch(top, top.other < 0 ? top.start : top.other, start, top.other < 0); }
    else if (conditionalKind(name, places.switches) !== 'no' && !Object.hasOwn(BRANCHES, name)) {
      if (name === 'ifdefined') skip = 1;
      ifs.push({ name: name === 'if' && text[at] === '0' ? 'if0' : name, from, start: name === 'if' ? at + 1 : name === 'ifdefined' ? marks[k + 4] ?? at : at, other: -1 });
    }
  }
  function branch(c: { name: string; from: number }, start: number, end: number, first: boolean): void {
    if (!places.switches.has(c.name) && !['iftrue', 'iffalse', 'if0', 'ifdefined'].includes(c.name)) return;
    const value = c.name === 'ifdefined' ? undefined : places.values.get(c.name) ?? (places.switches.has(c.name) ? undefined : c.name === 'iftrue');
    if (value !== first) add(`${value === undefined ? '' : '-'}\\${c.name} ${first}`, `\\${c.name}`, start, end, c.from);
  }

  for (let k = 0; k < marks.length; k += 3) {
    const [start, end, from] = [marks[k], marks[k + 1], marks[k + 2]];
    const name = text.slice(start + 1, Math.min(end, start + 60));
    const use = places.uses.get(name);
    const before = Object.hasOwn(BRANCHES, name) ? BRANCHES[name] : -1;
    if (use === undefined && before < 0) continue;
    const ahead = text.slice(Math.max(0, start - 80), start);
    if (DEFINERS.test(ahead) || LET_TARGET.test(ahead)) continue;
    let j = text[end] === '*' ? end + 1 : end;
    let condition = '';
    const plain = places.drops.has(name) ? '-' : '';
    for (let n = 0; n < (use ?? before + 2); n++) {
      let p = skipArgumentSpace(text, j);
      if (use && text[p] === '[') {
        let to = p + 1;
        while (to < text.length && to < p + 500 && text[to] !== ']') to = (text[to] === '{' && close.get(to)) || to + 1;
        if (text[to] === ']') {
          if (/\s/.test(text.slice(p + 1, to).trim())) add(`${plain}\\${name}[]`, `\\${name}`, p + 1, to, from);
          p = skipArgumentSpace(text, to + 1);
        }
      }
      const to = close.get(p);
      if (to === undefined) break;
      if (use) add(`${plain}\\${name}`, `\\${name}`, p + 1, to - 1, from);
      else if (n < before) condition = text.slice(p + 1, Math.min(to - 1, p + 80));
      else add(`\\${name}{${condition}} ${n - before}`, `\\${name}`, p + 1, to - 1, from);
      j = to;
    }
  }
  return found.filter((t) => !holdsParameter(t.start, t.end) && !NO_WORDS.test(text.slice(t.start, t.end)) && !(t.end - t.start < 200 && isFile(text.slice(t.start, t.end).trim())));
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
  // the main document last: what it switches on or off is what holds
  const order = [...defining, ...tex.filter((f) => !text.get(f)!.includes('\\begin{document}')), ...tex.filter((f) => text.get(f)!.includes('\\begin{document}'))];
  const places = placesOf(order.map((f) => text.get(f)!), info.conditionals, new Set([...info.verbatimEnvs, 'comment']));
  const at = (a: string) => [path.posix.normalize(path.posix.join(rootDir, a)), path.posix.normalize(a)];
  const printed = new Set(info.verbatimInputs.flatMap(at));
  const known = new Set(names.flatMap((f) => [f, f.replace(/\.[^./]+$/, '')]));
  const isFile = (name: string) => at(name).some((f) => known.has(f));
  const out: CleanedFiles = { cleaned: {}, stats: { comments: 0, blocks: 0, notes: 0, notesLeft: [], uncleaned: [] }, hidden: [] };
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
    for (const { from, ...h } of hiddenIn(lf, marks, places, isFile)) out.hidden.push({ file: f, line: sourceLine(from), ...h, start: byte(h.start), end: byte(h.end) });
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

export const CLEAN_LIMITS = { ms: Number(process.env.ALDINE_CLEAN_MS || '') || 20_000, startMs: 30_000, heapMb: 512 };

/** cleanFiles off the event loop, within a time and a memory limit; rejects when it takes more. */
export function cleanInWorker(files: Record<string, Buffer>, keep: string[], rootDir: string): Promise<CleanedFiles> {
  const text = keep.filter((f) => isText(f, files[f]));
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
      finish(() => resolve({ ...r, cleaned }));
    });
    worker.once('error', (err) => finish(() => reject(err)));
    worker.once('exit', (code) => finish(() => reject(new Error(`cleaning ended with code ${code}`))));
  });
}

if (!isMainThread && workerData?.kind === 'aldine-clean') {
  parentPort?.postMessage('ready');
  parentPort?.postMessage(cleanFiles(workerData.files, workerData.keep, workerData.rootDir, workerData.names));
}
