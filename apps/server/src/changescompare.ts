import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { codeOnly, endInputLine, projectTex } from './texclean.js';
import { endsEarly, leftOut, placeholder, printedAfterAll, readSwitches, withBlocks, withoutSwitchedOff, type Undecided } from './switchedoff.js';
import { unknownWords, type UnknownWords } from './printedwords.js';

/**
 * The main document with every \\input and \\include it reaches inlined, from
 * the version's own files only. latexdiff then compares two single files and
 * opens nothing else: its own --flatten would follow paths the document
 * names to anything the compiler can read, and TeX's read restrictions do
 * not bind it. Names resolve against the main file's folder, then the top
 * folder, as TeX's do, with .tex added when the bare name is no file; one the version lacks, a
 * commented-out one, and a file that includes itself stay as written. As in
 * TeX, an included file ends at an \\endinput on a line of its own, unless it
 * stands in a conditional or a verbatim environment, where it may not run: it
 * then stays as written. A comment on the file's last line must not swallow
 * what follows the \\input, and the line end after an \\input adds no blank
 * line to the file's own. `edit` changes a file's part of the document's body
 * (from line `above` + 1 of the file) before the files it inputs are read;
 * `command` is what inputs the file.
 */
export function flatten(files: Record<string, Buffer>, root: string, edit?: (text: string, file: string, above: number, expand: (text: string) => string, command: string) => string, used: Set<string> = new Set(), maxDepth = 20): string {
  const rootDir = path.posix.dirname(root);
  const resolve = (name: string): string | null => {
    for (const dir of new Set([rootDir, '.'])) {
      const rel = path.posix.normalize(path.posix.join(dir, name.trim()));
      if (rel.startsWith('..')) continue;
      if (!/\.tex$/i.test(rel) && files[`${rel}.tex`]) return `${rel}.tex`;
      if (files[rel]) return rel;
    }
    return null;
  };
  const { verbatimEnvs } = projectTex(Object.keys(files).filter((f) => /\.(tex|sty|cls)$/i.test(f)).map((f) => files[f].toString('latin1')), { notes: false });
  const read = (rel: string): string => {
    const text = files[rel].toString('utf8').replace(/\r\n/g, '\n');
    if (rel === root) return text;
    const lines = text.split('\n');
    const stop = endInputLine(lines, verbatimEnvs);
    return stop < 0 ? text : lines.slice(0, stop).join('\n');
  };
  // \include of a file \includeonly does not name prints nothing
  const main = codeOnly(files[root].toString('utf8').replace(/\r\n/g, '\n'), verbatimEnvs);
  const only = /\\includeonly\s*\{([^{}]*)\}/.exec(main.slice(0, Math.max(0, documentStart(main))));
  const included = only && new Set(only[1].split(',').map((n) => n.trim().replace(/\.tex$/i, '')));
  const bodyAt = Math.max(0, documentStart(files[root].toString('utf8').replace(/\r\n/g, '\n')));
  const expand = (rel: string, seen: string[], inBody: boolean, command: string): string => {
    const text = read(rel);
    if (!edit) return inputs(text, seen, inBody);
    const at = rel === root ? bodyAt : inBody ? 0 : text.length;
    const head = text.slice(0, at);
    const body = text.slice(at);
    return inputs(head, seen, false) + (body ? inputs(edit(body, rel, head.split('\n').length - 1, (t) => inputs(t, seen, true, false), command), seen, true) : '');
  };
  const inputs = (text: string, seen: string[], inBody: boolean, edited = true): string => text.split('\n').map((line) => {
    const pct = /(^|[^\\])(\\\\)*%/.exec(line);
    const code = pct ? line.slice(0, pct.index + pct[0].length - 1) : line;
    const rest = line.slice(code.length);
    return code.replace(/\\(input|include)\s*\{([^{}]+)\}/g, (cmd: string, kind: string, name: string, at: number) => {
      const target = resolve(name);
      if (!target || seen.includes(target) || seen.length >= maxDepth) return cmd;
      // it would end the preamble of the one document, not its own file
      if (edit && !inBody && /\\endinput(?![A-Za-z@])/.test(codeOnly(read(target), verbatimEnvs))) return cmd;
      used.add(target);
      if (kind === 'include' && included && !included.has(name.trim().replace(/\.tex$/i, ''))) return '';
      const body = edited ? expand(target, [...seen, target], inBody, `\\input{${name}}`) : inputs(read(target), [...seen, target], inBody, false);
      if (kind === 'input') {
        const last = !(code.slice(at + cmd.length) + rest).trim();
        if (last) return body.replace(/\n$/, '');
        return /(^|[^\\])(\\\\)*%[^\n]*$/.test(body) ? `${body}\n` : body;
      }
      return `\\clearpage\n${body}\n\\clearpage `;
    }) + rest;
  }).join('\n');
  return expand(root, [root], false, '');
}

/** Where the main document's body begins, or -1. */
const documentStart = (text: string) => text.search(/^[^%\n]*\\begin\s*\{document\}/m);

/** The @string definitions and entries of a .bib file, as written; one whose braces never close ends the list. */
function bibBlocks(source: string): Array<{ kind: 'string' | 'entry'; name: string; text: string }> {
  const out: Array<{ kind: 'string' | 'entry'; name: string; text: string }> = [];
  const re = /@([a-zA-Z]+)\s*([{(])\s*([^\s,={}()"]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    // @article(…) ends at the first ) outside braces
    const paren = m[2] === '(';
    let depth = paren ? 1 : 0;
    let i = source.indexOf(m[2], m.index) + (paren ? 1 : 0);
    for (; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (paren ? source[i] === ')' && depth === 1 : source[i] === '}' && depth === 1) { depth = 0; break; }
      else if (source[i] === '}' && depth > (paren ? 1 : 0)) depth--;
    }
    if (depth > 0) break;
    re.lastIndex = i + 1;
    const type = m[1].toLowerCase();
    if (type === 'comment' || type === 'preamble' || !m[3]) continue;
    out.push({ kind: type === 'string' ? 'string' : 'entry', name: m[3].toLowerCase(), text: source.slice(m.index, i + 1) });
  }
  return out;
}

/**
 * The .bib files of the current version with the entries only the earlier
 * one had added at the end: a citation that was removed is still printed,
 * struck out, and without its entry it would read [?]. Entries both have are
 * the current ones. A .bib that is gone gives its entries to the only one
 * there is now.
 */
export function withEarlierReferences(current: Record<string, Buffer>, earlier: Record<string, Buffer>): Record<string, Buffer> {
  const bibs = (files: Record<string, Buffer>) => Object.keys(files).filter((f) => /\.bib$/i.test(f)).sort();
  const now = bibs(current);
  const have = new Set(now.flatMap((f) => bibBlocks(current[f].toString('latin1'))).map((b) => `${b.kind} ${b.name}`));
  const out: Record<string, Buffer> = {};
  for (const f of bibs(earlier)) {
    const to = current[f] ? f : now.length === 1 ? now[0] : null;
    if (!to || current[f]?.equals(earlier[f])) continue;
    const add = bibBlocks(earlier[f].toString('latin1')).filter((b) => !have.has(`${b.kind} ${b.name}`));
    if (!add.some((b) => b.kind === 'entry')) continue;
    for (const b of add) have.add(`${b.kind} ${b.name}`);
    out[to] = Buffer.concat([out[to] ?? current[to], Buffer.from(`\n${add.map((b) => b.text).join('\n')}\n`, 'latin1')]);
  }
  return out;
}

/** Stands for the % of a URL while latexdiff, which takes every % for a comment, compares. */
export const URL_PERCENT = 'zzAldinePercentzz';
const hideUrlPercents = (text: string) => text.replace(/\\(?:url|href|nolinkurl|path)\s*\{[^{}\n]*\}/g, (m) => m.replace(/(?<!\\)%/g, URL_PERCENT));

export const NOCITE_ALL = /\\nocite\s*\{\s*\*\s*\}/g;

/** A place of which the source does not say what is printed, and the version it is in. */
export interface UnmarkedPlace { file: string; line: number; command: string; version: 'now' | 'earlier' }

interface Unprinted { file: string; line: number; text: string }

/**
 * Both versions' main document as latexdiff gets them, without what is not
 * printed (switchedoff.ts). `blocks` go back into its answer (withBlocks).
 */
export function comparable(current: Record<string, Buffer>, earlier: Record<string, Buffer>, root: string): { old: string; new: string; blocks: string[]; unmarked: UnmarkedPlace[]; unprinted: Unprinted[] } {
  type Block = Undecided & { file: string; key: string };
  const version = (files: Record<string, Buffer>, stands: (b: Block) => string) => {
    const used = new Set([root]);
    const plain = flatten(files, root, undefined, used);
    const at = Math.max(0, documentStart(plain));
    // files read some other way (\input name, \InputIfFileExists) may set a switch too
    const named = codeOnly(plain, new Set());
    const reads = (f: string) => new RegExp(String.raw`(?:[{/,]|\\input\s+)\s*${path.posix.basename(f).replace(/\.[^.]*$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\.\w+)?(?=[\s},\\]|$)`).test(named);
    const packages = Object.keys(files).filter((f) => /\.(sty|cls)$/i.test(f)
      || (/\.(tex|cfg|def|clo|ltx)$/i.test(f) && !used.has(f) && reads(f))).map((f) => files[f].toString('latin1'));
    const switches = readSwitches(plain.slice(0, at), plain.slice(at), packages);
    const unprinted: Unprinted[] = [];
    const key = (t: string) => t.replace(/\s+/g, ' ').trim();
    const text = flatten(files, root, (part, file, above, expand, command) => {
      // inlined, an \endinput would end the whole document: the file is typeset as TeX reads it, as one block
      const stop = file === root ? -1 : endsEarly(part, switches);
      if (stop >= 0) return stands({ command: '\\endinput', file, line: part.slice(0, stop).split('\n').length + above, text: command, key: `${command} ${key(expand(part))}` });
      return withoutSwitchedOff(
        part,
        switches,
        // the same block in both versions is the same with the files it inputs
        (b) => stands({ ...b, file, line: b.line + above, key: key(expand(b.text)) }),
        (t, line) => unprinted.push({ file, line: line + above, text: t }),
      );
    });
    // what may decide an uncertain conditional: the preamble, the packages, and what the text itself sets
    const settings = [plain.slice(0, at), ...packages, ...(plain.slice(at).match(/\\(?!if(?:true|false)(?![A-Za-z@]))[A-Za-z@]+(?:true|false)(?![A-Za-z@])(?:\s*\{[^{}]*\})?|\\set(?:toggle|bool|boolean)\s*\{[^{}]*\}\s*\{[^{}]*\}/g) ?? [])]
      .map((t) => codeOnly(t, switches.verbatimEnvs).replace(/\\(?:title|author|date|affiliation|thanks|keywords)\s*(?:\[[^\]]*\]\s*)?\{[^{}]*\}/g, '').replace(/\s+/g, ' ')).join('\n');
    return { text, unprinted, settings };
  };
  const place = (b: Block, v: UnmarkedPlace['version']): UnmarkedPlace => ({ file: b.file, line: b.line, command: b.command, version: v });

  const before: Block[] = [];
  const { settings: settingsBefore } = version(earlier, (b) => { before.push(b); return ''; });
  const had = new Set(before.map((b) => b.key));
  const blocks: string[] = [];
  const numbers = new Map<string, number>();
  const unmarked: UnmarkedPlace[] = [];
  const both: Block[] = [];
  const now = version(current, (b) => {
    if (!had.has(b.key)) unmarked.push(place(b, 'now'));
    else both.push(b);
    if (leftOut(b)) return b.text; // a placeholder would leave latexdiff an open brace
    let n = numbers.get(b.key);
    if (n === undefined) { n = blocks.push(b.text) - 1; numbers.set(b.key, n); }
    return placeholder(n);
  });
  // the same block may print something else when its switch was set another way
  if (now.settings !== settingsBefore) unmarked.push(...both.map((b) => place(b, 'now')));
  const uncertain: Unprinted[] = [];
  const old = version(earlier, (b) => {
    const n = numbers.get(b.key);
    if (n !== undefined) return placeholder(n);
    unmarked.push(place(b, 'earlier'));
    uncertain.push({ file: b.file, line: b.line, text: b.command === '\\endinput' ? b.key : b.text });
    return leftOut(b);
  });

  // \nocite{*} that is gone would list every entry of today's .bib as well
  if (!now.text.match(NOCITE_ALL)) old.text = old.text.replace(NOCITE_ALL, '');
  return {
    old: hideUrlPercents(withPlainUrls(old.text, now.text)),
    new: hideUrlPercents(now.text),
    blocks,
    unmarked,
    unprinted: [...old.unprinted, ...uncertain],
  };
}

const URL_COMMAND = /\\(?:url|nolinkurl)\s*\{([^{}\n]*)\}/g;
/**
 * The earlier version with the URLs the current one no longer has as plain
 * text: latexdiff takes \url{…} for a command, and leaves a deleted one out.
 */
export function withPlainUrls(earlier: string, current: string): string {
  const kept = new Set([...current.matchAll(URL_COMMAND)].map((m) => m[1]));
  const at = Math.max(0, documentStart(earlier));
  return earlier.slice(0, at) + earlier.slice(at).replace(URL_COMMAND, (all, url: string) => (kept.has(url) ? all
    : url.replace(/\\([%#&_~])|[\\%#&_$~^]/g, (c, escaped?: string) => {
      const ch = escaped ?? c;
      return ch === '\\' ? '\\textbackslash{}' : ch === '~' ? '\\textasciitilde{}' : ch === '^' ? '\\textasciicircum{}' : `\\${ch}`;
    })));
}


/** One step of the comparison, as inWorker runs it. */
interface Tasks {
  versions: { in: { current: Record<string, Buffer>; earlier: Record<string, Buffer>; root: string }; out: ReturnType<typeof comparable> & { references: Record<string, Buffer> } };
  marks: { in: { marked: string; blocks: string[]; unprinted: Unprinted[]; printed: string }; out: { marked: string; maybeNotes: Array<{ file: string; line: number }> } };
  words: { in: { marked: string[]; others: string[][] }; out: { unknown: UnknownWords[] | null } };
}
const RUN: { [K in keyof Tasks]: (input: Tasks[K]['in']) => Tasks[K]['out'] } = {
  versions: ({ current, earlier, root }) => {
    const buffers = (files: Record<string, Uint8Array>) => Object.fromEntries(Object.entries(files).map(([f, b]) => [f, Buffer.from(b.buffer, b.byteOffset, b.byteLength)]));
    const [now, before] = [buffers(current), buffers(earlier)];
    const flat = comparable(now, before, root);
    // \nocite{*} lists every entry of the .bib: one that is gone would come back into the list
    return { ...flat, references: codeOnly(flat.new, new Set()).match(NOCITE_ALL) ? {} : withEarlierReferences(now, before) };
  },
  marks: ({ marked, blocks, unprinted, printed }) => {
    const text = withBlocks(marked, blocks);
    // the % of a URL comes back last: until then it would read as a comment
    return { marked: text.replaceAll(URL_PERCENT, '%'), maybeNotes: printedAfterAll(text, unprinted, printed).map(({ file, line }) => ({ file, line })) };
  },
  words: ({ marked, others }) => ({ unknown: unknownWords(marked, others) }),
};

export const COMPARE_LIMITS = { ms: Number(process.env.ALDINE_CHANGES_COMPARE_MS || 20_000), startMs: 30_000, heapMb: 512 };
/** The text of the two versions takes too long, or too much memory, to read. */
export class CompareLimitError extends Error {}

/** Runs a step off the main thread, within COMPARE_LIMITS: a file can be written to take far longer than its size suggests. */
export function inWorker<K extends keyof Tasks>(task: K, input: Tasks[K]['in']): Promise<Tasks[K]['out']> {
  return new Promise((resolve, reject) => {
    // run from source, a worker finds the other modules only with tsx's loader, which it does not inherit
    const start = import.meta.url.endsWith('.ts')
      ? { code: `import(${JSON.stringify(import.meta.resolve('tsx/esm/api'))}).then((t) => { t.register(); return import(${JSON.stringify(import.meta.url)}); })`, eval: true }
      : { code: new URL('./changescompare.js', import.meta.url), eval: false };
    const worker = new Worker(start.code, { eval: start.eval, workerData: { kind: 'aldine-changes', task, input }, resourceLimits: { maxOldGenerationSizeMb: COMPARE_LIMITS.heapMb } });
    const finish = (settle: () => void) => { clearTimeout(timer); void worker.terminate(); settle(); };
    const tooLong = () => finish(() => reject(new CompareLimitError('comparing took too long')));
    let timer = setTimeout(tooLong, COMPARE_LIMITS.startMs);
    worker.on('message', (r: { ready: true } | { result: Tasks[K]['out'] }) => {
      if ('ready' in r) { clearTimeout(timer); timer = setTimeout(tooLong, COMPARE_LIMITS.ms); return; }
      finish(() => resolve(r.result));
    });
    worker.once('error', (err: NodeJS.ErrnoException) => finish(() => reject(err.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new CompareLimitError('comparing ran out of memory') : err)));
    worker.once('exit', (code) => finish(() => reject(new Error(`comparing ended with code ${code}`))));
  });
}

if (!isMainThread && workerData?.kind === 'aldine-changes') {
  parentPort?.postMessage({ ready: true });
  parentPort?.postMessage({ result: RUN[workerData.task as keyof Tasks](workerData.input) });
}
