import { ARGUMENT_IFS, codeOnly, conditionalKind, controlWord, groupEnd, INLINE_VERBATIM, lineFinder, macroDefs, projectTex, rawGroupEnd, skipArgumentSpace, URL_COMMANDS, VERBATIM_ENVS, type MacroDef } from './texclean.js';

/**
 * What a paper does not print, for "Typeset changes" (changes.ts). latexdiff
 * compares words and drops the conditionals' own commands, so a note that
 * was switched off would be printed as deleted text once it is gone, moved
 * or rewritten. Text that was not printed must therefore never reach it:
 *
 * - a branch that is certainly skipped is left out of both versions;
 * - where the source does not say what is printed (a switch set in two
 *   places, a conditional of a package, an end that cannot be told), the
 *   whole block is left out of the earlier version, so nothing of it can be
 *   shown as deleted, and stands behind a placeholder in the current one,
 *   which typesets it as it is written, without marks. The person is told
 *   where, unless both versions have the same block.
 */

/** A block of which the source does not say what is printed. */
export interface Undecided { command: string; line: number; text: string }

/** What the source says about its switches. `null`: not certain. */
export interface Switches {
  verbatimEnvs: ReadonlySet<string>;
  conditionals: ReadonlySet<string>;
  /** By conditional (`ifnotes`) or `toggle:name`. */
  values: ReadonlyMap<string, boolean | null>;
  /** Environments whose body is not printed (false) or may not be (null). */
  envs: ReadonlyMap<string, false | null>;
  /** Commands of the paper that begin a conditional and do not end it. */
  openers: ReadonlySet<string>;
  /** Commands of the paper that print nothing of what they are given, and how many arguments they take. */
  silent: ReadonlyMap<string, number>;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isVerbatim = (env: string, sw: { verbatimEnvs: ReadonlySet<string> }) => VERBATIM_ENVS.has(env) || sw.verbatimEnvs.has(env);

/** Whether a conditional in skipped text nests; an undeclared one followed by two groups takes its branches as arguments. */
function nests(text: string, name: string, end: number, conditionals: ReadonlySet<string>): 'yes' | 'no' | 'unknown' {
  const kind = conditionalKind(name, conditionals);
  return kind === 'unknown' && argumentGroups(text, end, false).length > 1 ? 'no' : kind;
}

/** Positions in `code` (no comments) that no group and no conditional encloses. */
function topLevel(code: string, conditionals: ReadonlySet<string>): (at: number) => boolean {
  const inside: Array<[number, number]> = [];
  let depth = 0;
  let from = 0;
  const step = (d: number, at: number) => {
    if (depth === 0 && d > 0) from = at;
    depth = Math.max(0, depth + d);
    if (depth === 0 && d < 0) inside.push([from, at]);
  };
  for (const m of code.matchAll(/\\newif\s*\\[A-Za-z@]+|\\let\s*\\[A-Za-z@]+\s*=?\s*\\[A-Za-z@]+|\\([A-Za-z@]+)|\\[^]|[{}]/g)) {
    if (m[0] === '{' || m[1] === 'begingroup' || m[1] === 'bgroup') step(1, m.index);
    else if (m[0] === '}' || m[1] === 'fi' || m[1] === 'endgroup' || m[1] === 'egroup') step(-1, m.index);
    else if (m[1] && nests(code, m[1], m.index + m[0].length, conditionals) !== 'no') step(1, m.index);
  }
  if (depth > 0) inside.push([from, code.length]);
  return (at) => !inside.some(([a, b]) => a <= at && at < b);
}

/**
 * Reads the switches of one version. `preamble` and `body` are the flattened
 * main document, `packages` the project's own style and class files. A switch
 * is certain when nothing turns it on, or when all that sets it stands in the
 * preamble, outside groups and conditionals: then the last one counts.
 */
export function readSwitches(preamble: string, body: string, packages: string[]): Switches {
  const info = projectTex([preamble, body, ...packages], { notes: false });
  const code = [preamble, body, ...packages].map((t) => codeOnly(t, info.verbatimEnvs));
  const conditionals = new Set(info.conditionals);
  const toggles = new Set<string>();
  for (const c of code) {
    for (const m of c.matchAll(/\\let\s*\\(if[A-Za-z@]+)\s*=?\s*\\if(?:true|false)(?![A-Za-z@])/g)) conditionals.add(m[1]);
    for (const m of c.matchAll(/\\(?:newbool|providebool|newboolean|provideboolean)\s*\{\s*([^{}\s]+)\s*\}/g)) conditionals.add(`if${m[1]}`);
    for (const m of c.matchAll(/\\(?:newtoggle|providetoggle)\s*\{\s*([^{}\s]+)\s*\}/g)) toggles.add(m[1]);
  }
  const defs = new Map<string, MacroDef[]>();
  for (const c of code) macroDefs(c, defs);
  // \def\ifnotes{\iffalse}
  const defined = [...defs].filter(([name, all]) => name.startsWith('if') && !conditionals.has(name) && all.some((d) => netConditionals(d.body, conditionals) > 0)).map(([name]) => name);
  for (const name of defined) conditionals.add(name);
  const top = topLevel(code[0], conditionals);
  const decide = (setters: RegExp, valueOf: (m: RegExpMatchArray) => boolean | null): boolean | null => {
    const found = code.flatMap((c, n) => [...c.matchAll(setters)].map((m) => ({ value: valueOf(m), sure: n === 0 && top(m.index) })));
    if (found.every((s) => s.value === false)) return false;
    return found.every((s) => s.sure && s.value !== null) ? found[found.length - 1].value : null;
  };
  const word = (s: string | undefined) => (s === 'true' ? true : s === 'false' ? false : null);
  const values = new Map<string, boolean | null>([['iftrue', true], ['iffalse', false]]);
  for (const name of conditionals) {
    const f = esc(name.slice(2));
    values.set(name, decide(
      new RegExp(String.raw`\\${f}(true|false)(?![A-Za-z@])|\\bool(true|false)\s*\{\s*${f}\s*\}|\\setbool(?:ean)?\s*\{\s*${f}\s*\}\s*\{\s*([^{}]*?)\s*\}|\\let\s*\\if${f}\s*=?\s*\\(?:if(true|false)(?![A-Za-z@])|[A-Za-z@]+)|\\[gex]?def\s*\\if${f}(?![A-Za-z@])|\\csname\s+(?:if)?${f}(?:true|false)?\s*\\endcsname`, 'g'),
      (m) => word(m[1] ?? m[2] ?? m[3] ?? m[4]),
    ));
  }
  for (const name of defined) values.set(name, null);
  for (const t of toggles) {
    values.set(`toggle:${t}`, decide(new RegExp(String.raw`\\toggle(true|false)\s*\{\s*${esc(t)}\s*\}|\\settoggle\s*\{\s*${esc(t)}\s*\}\s*\{\s*([^{}]*?)\s*\}`, 'g'), (m) => word(m[1] ?? m[2])));
  }

  const envs = new Map<string, false | null>();
  if (info.commentEnv) envs.set('comment', false);
  envs.set('lrbox', null); // printed where its box is used
  for (const m of code.join('\n').matchAll(/\\(excludecomment|excludeversion|includecomment|includeversion|specialcomment)\s*\{\s*([^{}]+?)\s*\}/g)) {
    // asked for both ways, or as a special comment: which one holds is not looked into
    const out = m[1].startsWith('exclude');
    if (out) envs.set(m[2], envs.has(m[2]) ? envs.get(m[2])! : false);
    if (!out && envs.has(m[2])) envs.set(m[2], null);
  }
  for (const c of code) {
    for (const m of c.matchAll(/\\(?:(?:re)?newenvironment\*?|(?:Re)?[nN]ewEnviron|(?:New|Renew|Declare|Provide)DocumentEnvironment)\s*\{\s*([^{}]+?)\s*\}\s*(?:\[[^\]]*\]\s*)*/g)) {
      let i = m.index + m[0].length;
      let def = '';
      for (let n = 0; n < 3 && c[i] === '{'; n++) {
        const end = groupEnd(c, i);
        if (end < 0) break;
        def += c.slice(i, end);
        i = skipArgumentSpace(c, end);
      }
      const environ = /Environ$/.test(m[0].replace(/[\s{[].*$/s, ''));
      if (/\\comment(?![A-Za-z@])/.test(def) || (environ && !def.includes('\\BODY'))) envs.set(m[1], false);
      else if ((environ && /\\if/.test(def)) || (/\\(?:setbox|sbox|savebox|begin\s*\{lrbox\})/.test(def) && !/\\(?:usebox|(?:un[hv])?(?:box|copy))(?![A-Za-z@])/.test(def))) envs.set(m[1], null);
    }
  }

  const openers = new Set<string>();
  for (const [name, all] of defs) {
    if (!name.startsWith('if') && all.some((d) => netConditionals(d.body, conditionals) > 0)) openers.add(name);
  }
  // \newcommand{\note}[1]{}: the other version's preamble, which typesets the marked document, may print the argument
  const silent = new Map<string, number>();
  for (const [name, all] of defs) {
    if (all.every((d) => d.args > 0 && d.args === all[0].args && !d.options && !d.brackets.length && /^(?:\s|\\(?:ignorespaces|unskip|relax|@bsphack|@esphack)(?![A-Za-z@]))*$/.test(d.body))) silent.set(name, all[0].args);
  }
  return { verbatimEnvs: info.verbatimEnvs, conditionals, values, envs, openers, silent };
}

function netConditionals(body: string, conditionals: ReadonlySet<string>): number {
  let net = 0;
  for (const m of body.matchAll(/\\newif\s*\\[A-Za-z@]+|\\let\s*\\[A-Za-z@]+\s*=?\s*\\[A-Za-z@]+|\\(if[A-Za-z@]*|fi)(?![A-Za-z@])/g)) {
    if (m[1] === 'fi') net--;
    else if (m[1] && nests(body, m[1], m.index + m[0].length, conditionals) === 'yes') net++;
  }
  return net;
}

interface End { end: number; elseAt: number | null; fiAt: number }

/** The \fi of a conditional whose text starts at `from`, found as TeX skips text: verbatim environments do not count. */
function matchingFi(text: string, from: number, sw: Switches, unknownNests: boolean, overVerbatim: boolean): End | null {
  let depth = 0;
  let elseAt: number | null = null;
  for (let j = from; j < text.length; j++) {
    if (text[j] === '%') { const nl = text.indexOf('\n', j); if (nl < 0) return null; j = nl; continue; }
    if (text[j] !== '\\') continue;
    const { name, end } = controlWord(text, j);
    if (overVerbatim && name === 'begin' && text[end] === '{') {
      const env = text.slice(end + 1, text.indexOf('}', end));
      const stop = isVerbatim(env, sw) ? text.indexOf(`\\end{${env}}`, end) : -1;
      if (stop > 0) { j = stop; continue; }
    }
    const kind = nests(text, name, end, sw.conditionals);
    if (kind === 'yes' || (kind === 'unknown' && unknownNests)) depth++;
    else if (name === 'fi') { if (depth === 0) return { end, elseAt, fiAt: j }; depth--; }
    else if (name === 'else' && depth === 0 && elseAt === null) elseAt = j;
    j = end - 1;
  }
  return null;
}

/**
 * matchingFi for every declared conditional of a text, in one pass; by where
 * its text starts. One in a comment or verbatim text is not listed.
 */
function allFis(text: string, sw: Switches, unknownNests: boolean, overVerbatim: boolean): Map<number, End | null> {
  const found = new Map<number, End | null>();
  const open: Array<{ from: number; elseAt: number | null }> = [];
  for (let j = 0; j < text.length; j++) {
    if (text[j] === '%') { const nl = text.indexOf('\n', j); if (nl < 0) break; j = nl; continue; }
    if (text[j] !== '\\') continue;
    const { name, end } = controlWord(text, j);
    if (overVerbatim && name === 'begin' && text[end] === '{') {
      const env = text.slice(end + 1, text.indexOf('}', end));
      const stop = isVerbatim(env, sw) ? text.indexOf(`\\end{${env}}`, end) : -1;
      if (stop > 0) { j = stop; continue; }
    }
    const kind = nests(text, name, end, sw.conditionals);
    if (kind === 'yes' || (kind === 'unknown' && unknownNests)) open.push({ from: end, elseAt: null });
    else if (name === 'fi') { const c = open.pop(); if (c) found.set(c.from, { end, elseAt: c.elseAt, fiAt: j }); }
    else if (name === 'else' && open.length) open[open.length - 1].elseAt ??= j;
    j = end - 1;
  }
  for (const c of open) found.set(c.from, null);
  return found;
}

/** The braces of a text that it does not close or open itself, comments aside. */
function openBraces(text: string): string {
  let open = 0;
  let close = 0;
  for (const [m] of text.matchAll(/\\[^]|%[^\n]*|[{}]/g)) {
    if (m === '{') open++;
    else if (m === '}') { if (open) open--; else close++; }
  }
  return '}'.repeat(close) + '{'.repeat(open);
}

/** `{…}{…}` after a command, blanks and one line end between them, and one command before the first. */
function argumentGroups(text: string, i: number, bare: boolean): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let j = skipArgumentSpace(text, i);
  if (bare && text[j] === '\\') j = skipArgumentSpace(text, controlWord(text, j).end);
  while (text[j] === '{') {
    const end = groupEnd(text, j);
    if (end < 0) break;
    out.push([j, end]);
    j = skipArgumentSpace(text, end);
  }
  return out;
}

/** The end of a definition whose command ends at `i`: past its name, options and body. */
function definitionEnd(text: string, name: string, i: number): number {
  let j = text[i] === '*' ? i + 1 : i;
  const skip = (re: RegExp) => { const m = re.exec(text.slice(j, j + 500)); if (m) j += m[0].length; };
  if (name === 'newif') { skip(/^\s*\\[A-Za-z@]+/); return j; }
  if (name === 'let') { skip(/^\s*\\[A-Za-z@]+\s*=?\s*(?:\\(?:[A-Za-z@]+|[^]))?/); return j; }
  skip(/^\s*(?:\{[^{}]*\}|\\(?:[A-Za-z@]+|[^]))/);
  if (name.endsWith('def')) skip(/^[^{}]*/);
  let bodies = /nvironment$/.test(name) ? 2 : 1;
  if (name.includes('Document')) bodies++;
  for (; bodies > 0; bodies--) {
    skip(/^\s*(?:\[[^\]]*\]\s*)*/);
    const end = text[j] === '{' ? groupEnd(text, j) : -1;
    if (end < 0) return j;
    j = end;
  }
  return j;
}
const DEFINES = /^(?:newif|let|[gex]?def|(?:re)?newcommandx?|providecommandx?|DeclareRobustCommandx?|(?:re)?newrobustcmd|(?:re)?newenvironment|(?:New|Renew|Provide|Declare)(?:Expandable)?Document(?:Command|Environment))$/;

/**
 * One file's text without what is certainly not printed. `undecided` gives
 * what stands for a block of which that is not certain; `dropped` hears of
 * every text left out, with its line.
 */
export function withoutSwitchedOff(text: string, sw: Switches, undecided: (block: Undecided) => string, dropped: (text: string, line: number) => void = () => {}): string {
  let out = '';
  let i = 0;
  const lineAt = lineFinder(text);
  const lastFi = text.lastIndexOf('\\fi');
  const fis: Array<Map<number, End | null>> = [];
  const fiOf = (from: number, mode: number, u: boolean, v: boolean): End | null => {
    const known = (fis[mode] ??= allFis(text, sw, u, v)).get(from);
    return known !== undefined ? known : matchingFi(text, from, sw, u, v);
  };
  /** Where a kept branch ends, and where the text goes on. */
  const cuts: Array<{ from: number; to: number; command: boolean }> = [];
  // TeX skips blanks and the line end after a command; a letter must not join the command before the gap
  const goOn = (at: number) => {
    let to = at;
    while (text[to] === ' ' || text[to] === '\t') to++;
    if (text[to] === '\n') to++;
    if (/\\[A-Za-z@]+$/.test(out.slice(-80)) && /[A-Za-z@]/.test(text[to] ?? '')) out += ' ';
    i = to;
  };
  const drop = (from: number, to: number) => { if (to > from) dropped(text.slice(from, to), lineAt(from)); };
  const leaveOpen = (command: string, from: number, to: number) => {
    const stands = undecided({ command, line: lineAt(from), text: text.slice(from, to) });
    out += stands;
    if (stands) i = to; else goOn(to);
  };
  /** Nothing in this file ends it: up to the end of the document or of the file. */
  const documentEnd = (from: number) => { const at = text.slice(from).search(/^[^%\n]*\\end\s*\{document\}/m); return at < 0 ? text.length : from + at; };

  while (i < text.length) {
    const cut = cuts[cuts.length - 1];
    if (cut && i >= cut.from) { cuts.pop(); if (i < cut.to) { if (cut.command) goOn(cut.to); else i = cut.to; } continue; }
    const c = text[i];
    if (c === '%') { const nl = text.indexOf('\n', i); const to = nl < 0 ? text.length : nl; out += text.slice(i, to); i = to; continue; }
    if (c !== '\\') { out += c; i++; continue; }
    const start = i;
    const { name, end } = controlWord(text, i);
    const copy = (to: number) => { out += text.slice(start, to); i = to; };

    if (name === 'begin') {
      const open = skipArgumentSpace(text, end);
      const close = text[open] === '{' ? text.indexOf('}', open) : -1;
      const env = close > 0 ? text.slice(open + 1, close).trim() : '';
      const hides = sw.envs.get(env);
      if (hides !== undefined || (env && isVerbatim(env, sw))) {
        const tag = `\\end{${env}}`;
        const stop = text.indexOf(tag, close);
        const to = stop < 0 ? documentEnd(close) : stop + tag.length;
        if (hides === undefined) copy(to);
        else if (hides === null || stop < 0) leaveOpen(`\\begin{${env}}`, start, to);
        else { drop(start, to); goOn(to); }
        continue;
      }
      copy(end);
      continue;
    }
    if (DEFINES.test(name)) { copy(definitionEnd(text, name, end)); continue; }
    if (INLINE_VERBATIM.has(name)) {
      const m = /^\*?(?:\[[^\]\n]*\])?(?:\{[^{}\n]*\}(?:\{[^{}\n]*\})?|([^A-Za-z\s{*])(?:(?!\1)[^\n])*\1)/.exec(text.slice(end, end + 2000));
      copy(end + (m?.[0].length ?? 0));
      continue;
    }
    if (URL_COMMANDS.has(name)) {
      const open = skipArgumentSpace(text, end);
      const to = text[open] === '{' ? rawGroupEnd(text, open) : -1;
      copy(to > 0 ? to : end);
      continue;
    }

    const gone = sw.silent.get(name);
    if (gone !== undefined) {
      const groups = argumentGroups(text, end, false).slice(0, gone);
      if (groups.length === gone) { const to = groups[gone - 1][1]; drop(start, to); i = to; continue; }
    }
    // \csname iffalse\endcsname
    const built = name === 'csname' ? /^\s*if[A-Za-z@]*\s*\\endcsname/.exec(text.slice(end, end + 200)) : null;
    if (built) {
      const fi = matchingFi(text, end + built[0].length, sw, true, false);
      leaveOpen('\\csname', start, fi?.end ?? documentEnd(end));
      continue;
    }

    // branches as arguments: \iftoggle{notes}{…}{…}
    const undeclared = conditionalKind(name, sw.conditionals) === 'unknown' && argumentGroups(text, end, false).length > 1;
    if (ARGUMENT_IFS.has(name) || name === 'nottoggle' || name === 'notbool' || undeclared) {
      const groups = argumentGroups(text, end, !undeclared);
      if (groups.length < 2) { copy(end); continue; }
      const what = text.slice(groups[0][0] + 1, groups[0][1] - 1).trim();
      const key = /toggle$/.test(name) ? `toggle:${what}` : /bool$/.test(name) ? `if${what}` : name === 'ifthenelse' ? `if${/^\\boolean\s*\{\s*([^{}\s]+)\s*\}$/.exec(what)?.[1] ?? ''}` : '';
      const value = sw.values.get(key);
      if (typeof value === 'boolean' && groups.length >= 3) {
        const keep = value !== name.startsWith('not') ? groups[1] : groups[2];
        const other = keep === groups[1] ? groups[2] : groups[1];
        drop(other[0] + 1, other[1] - 1);
        cuts.push({ from: keep[1] - 1, to: groups[2][1], command: false });
        i = keep[0] + 1;
      } else leaveOpen(`\\${name}`, start, groups[groups.length - 1][1]);
      continue;
    }

    const zero = name === 'if' && /^0(?:[\s%]|$)/.test(text.slice(end, end + 2));
    const kind = conditionalKind(name, sw.conditionals);
    const opener = sw.openers.has(name);
    if (kind === 'no' && !opener) { copy(end); continue; }
    const from = zero ? end + 1 : end;
    const known = zero ? false : sw.values.get(name) ?? null;
    const unless = /\\unless\s*$/.exec(out.slice(-40))?.[0] ?? '';
    const value = unless && known !== null ? !known : known;
    if (unless) out = out.slice(0, -unless.length);
    const begin = unless ? text.lastIndexOf('\\unless', start) : start;
    const [first, ...rest] = from > lastFi ? [null] : [[false, false], [true, false], [false, true], [true, true]].map(([u, v], mode) => fiOf(end, mode, u, v));
    const ends = [first, ...rest].filter((e): e is End => e !== null);
    if (!ends.length) {
      // an undeclared \if… without a \fi is another package's command
      if (kind === 'unknown' || opener || value === true) { out += unless; copy(end); }
      else leaveOpen(`\\${name}`, begin, documentEnd(from));
      continue;
    }
    const to = Math.max(...ends.map((e) => e.end));
    const sure = first && ends.length === 4 && ends.every((e) => e.end === first.end);
    // each level looks for its own \fi: past this depth the block is taken as one
    if (value === null || !sure || cuts.length > 20 || openBraces(text.slice(from, to))) { leaveOpen(`\\${name}`, begin, to); continue; }
    const { elseAt, fiAt } = first;
    if (value) {
      drop(elseAt === null ? fiAt : elseAt, fiAt);
      cuts.push({ from: elseAt ?? fiAt, to, command: true });
      goOn(end);
    } else {
      drop(from, elseAt ?? fiAt);
      if (elseAt === null) goOn(to);
      else { cuts.push({ from: fiAt, to, command: true }); goOn(elseAt + '\\else'.length); }
    }
  }
  return out;
}

/**
 * Where the text (one file's) may stop being read before its end, as a
 * position, or -1: at an \\endinput that is not certainly skipped.
 */
export function endsEarly(text: string, sw: Switches): number {
  const stop = /\\endinput(?![A-Za-z@])/;
  if (!stop.test(text)) return -1;
  let hit = false;
  const kept = withoutSwitchedOff(text, sw, (b) => { hit ||= stop.test(codeOnly(b.text, sw.verbatimEnvs)); return ''; });
  return hit || stop.test(codeOnly(kept, sw.verbatimEnvs)) ? text.search(stop) : -1;
}

/** What stands for a block left out of the earlier version: the braces it does not close, so that the rest still pairs up. */
export const leftOut = (block: Undecided) => openBraces(block.text);

const PLACEHOLDER = 'zzAldineBlock';
const letters = (n: number): string => (n >= 26 ? letters(Math.floor(n / 26) - 1) : '') + String.fromCharCode(65 + (n % 26));
export const placeholder = (n: number) => `\\${PLACEHOLDER}${letters(n)}{}`;

/** Where the arguments of latexdiff's marks named `marks` are, comment lines aside. */
function markedRanges(marked: string, marks: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const re = new RegExp(String.raw`%[^\n]*|\\(?:${marks})(?:FL)?\{|\\[^]`, 'g');
  for (let m; (m = re.exec(marked));) {
    if (!/^\\DIF/.test(m[0])) continue;
    const end = groupEnd(marked, m.index + m[0].length - 1);
    if (end < 0) continue;
    out.push([m.index + m[0].length, end]);
    re.lastIndex = end;
  }
  return out;
}

/** The blocks back in their places; comments, where latexdiff keeps deleted commands, stay. */
export function withBlocks(marked: string, blocks: string[]): string {
  if (!marked.includes(PLACEHOLDER)) return marked;
  const names = new Map(blocks.map((b, n) => [letters(n), b]));
  const ranges = markedRanges(marked, 'DIFadd|DIFdel');
  let r = 0;
  return marked.replace(new RegExp(String.raw`%[^\n]*|\\${PLACEHOLDER}([A-Z]+)[ \t]*(?:\{\})?|\\[^]`, 'g'), (all, name: string | undefined, at: number) => {
    if (!name) return all;
    const block = names.get(name) ?? '';
    while (r < ranges.length && ranges[r][1] <= at) r++;
    const next = marked[at + all.length] ?? '';
    // a comment that ends the block must not take what follows; a letter must not join its last command
    const whole = /(?<!\\)(?:\\\\)*%[^\n]*$/.test(block) ? `${block}\n` : /\\[A-Za-z@]+$/.test(block) && /[A-Za-z@]/.test(next) ? `${block} ` : block;
    // ulem reads its argument word by word: braces keep a conditional in one piece
    return ranges[r] && ranges[r][0] <= at ? `{${whole}}` : whole;
  });
}

const words = (tex: string) => tex.replace(/\\[A-Za-z@]+\*?|\\[^]/g, ' ').match(/[\p{L}\p{N}]+/gu) ?? [];
const RUN = 3;
const runs = (list: string[]) => list.slice(0, Math.max(0, list.length - RUN + 1)).map((_, n) => list.slice(n, n + RUN).join(' '));

/**
 * Which of the texts that were not printed show up among the deleted words of
 * the marked-up document all the same: three words in a row that the printed
 * text of the earlier version does not have.
 */
export function printedAfterAll<T extends { text: string }>(marked: string, unprinted: T[], printed: string): T[] {
  if (!unprinted.length) return [];
  const deleted = markedRanges(marked, 'DIFdel').flatMap(([from, to]) => words(marked.slice(from, to)));
  const shown = new Set(runs(deleted));
  if (!shown.size) return [];
  const known = new Set(runs(words(printed)));
  return unprinted.filter((u) => runs(words(u.text)).some((r) => shown.has(r) && !known.has(r)));
}
