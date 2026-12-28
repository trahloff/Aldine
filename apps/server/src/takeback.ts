import { matchLines, splitLines } from './textdiff.js';

/**
 * Taking a change back out of a text that was edited since.
 *
 * `after` is the text the change left, `before` the one it found, `now` what
 * the text says today. git answers per line, and a paragraph is one line in
 * most papers, so one word typed anywhere in it blocks the whole undo.
 *
 * Plain words in running text are compared one by one. Anything else is a
 * unit (an environment, a formula, a command with its arguments, a comment, a
 * paragraph) that goes whole or stays whole: it is cut only where all three
 * texts are between such units, so no half of one is ever left behind. In
 * doubt a passage stays. What was typed since is never part of a replaced
 * range, so it cannot be lost.
 */

/** `after`[from, to) was `insert` before the change. */
export interface Part { from: number; to: number; insert: string; /** Only words of running text. */ plain?: boolean }

/** Token edit distance past which a run of changed lines is one part. */
const MAX_TOKEN_EDITS = 1000;
const MAX_LINE_EDITS = 1000;

const TOKEN = /\\[\p{L}@]+\*?|\\[^\n]|[\p{L}\p{N}\p{M}_]+(?:(?:[-'’]|\.(?=\p{N}))[\p{L}\p{N}\p{M}_]+)*|\r?\n|[^\S\r\n]+|[^]/gu;
const tokens = (s: string): string[] => s.match(TOKEN) ?? [];
const WORD = /[\p{L}\p{N}\p{M}_]/u;
/** The words of a text, commands included. */
export const wordsOf = (s: string): string[] => tokens(s).filter((t) => WORD.test(t));

type Match = (a: string[], b: string[]) => Array<[number, number]> | null;
const matcher = (cap: number): Match => (a, b) => {
  const ids = new Map<string, number>();
  const id = (t: string) => { let v = ids.get(t); if (v === undefined) ids.set(t, v = ids.size); return v; };
  return matchLines(a.map(id), b.map(id), cap);
};

/** The runs of pieces that differ, as parts at `base` + their offset; one for all of it past the cap. */
function runs(a: string[], b: string[], base: number, match: Match): Part[] {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const x = a.slice(p, a.length - s), y = b.slice(p, b.length - s);
  if (!x.length && !y.length) return [];
  const out: Part[] = [];
  let i = 0, j = 0, at = base + a.slice(0, p).reduce((n, t) => n + t.length, 0);
  const flush = (toI: number, toJ: number) => {
    const len = x.slice(i, toI).reduce((n, t) => n + t.length, 0);
    if (toI > i || toJ > j) out.push({ from: at, to: at + len, insert: y.slice(j, toJ).join('') });
    at += len;
  };
  for (const [mi, mj] of (x.length && y.length && match(x, y)) || []) {
    flush(mi, mj);
    at += x[mi].length;
    i = mi + 1;
    j = mj + 1;
  }
  flush(x.length, y.length);
  return out;
}

const size = (a: string, h: Part) => Math.max(wordsOf(a.slice(h.from, h.to)).length, wordsOf(h.insert).length);

/** Changed words past which a sentence that keeps no more than it changes counts as rewritten. */
const REWRITTEN = 4;

/**
 * A rewritten sentence keeps an "of" or a "the" by chance. Undoing the words
 * around it one by one would leave a sentence nobody wrote. So parts with no
 * word between them, or few words between long parts, are one passage, and so
 * are all those of a sentence in which more words changed than stayed.
 */
function joined(a: string, parts: Part[]): Part[] {
  const paragraphEnds = (x: Part, y: Part) => /\n[^\S\n]*\n/.test(a.slice(Math.max(0, x.to - 1), y.from));
  const one = (group: Part[]): Part => group.reduce((x, y) => ({ from: x.from, to: y.to, insert: x.insert + a.slice(x.to, y.from) + y.insert }));
  let list: Part[] = [];
  let group: Part[] = [];
  const close = () => {
    const changed = group.reduce((n, h) => n + size(a, h), 0);
    const kept = group.slice(1).reduce((n, h, i) => n + wordsOf(a.slice(group[i].to, h.from)).length, 0);
    if (group.length > 1 && changed >= REWRITTEN && changed >= kept) list.push(one(group));
    else list.push(...group);
  };
  for (const h of parts) {
    const last = group[group.length - 1];
    if (last && (paragraphEnds(last, h) || /[.!?]\s/.test(a.slice(last.to, h.from)))) { close(); group = []; }
    group.push(h);
  }
  close();
  for (;;) {
    const out: Part[] = [];
    for (const h of list) {
      const last = out[out.length - 1];
      const words = !last || paragraphEnds(last, h) ? Infinity : wordsOf(a.slice(last.to, h.from)).length;
      if (words === 0 || (words <= 3 && words * 2 <= Math.min(size(a, last), size(a, h)))) out[out.length - 1] = one([last, h]);
      else out.push(h);
    }
    if (out.length === list.length) return out;
    list = out;
  }
}

const tokenAt = (s: string, at: number): string => { TOKEN.lastIndex = at; const m = TOKEN.exec(s); return m && m.index === at ? m[0] : ''; };

/** An addition or a removal often fits at several offsets; the last one is taken, for both sides alike. */
function settled(a: string, parts: Part[]): Part[] {
  const out = [...parts];
  for (let i = out.length - 1; i >= 0; i--) {
    let h = out[i];
    const end = out[i + 1]?.from ?? a.length;
    if (h.insert && h.to > h.from) continue;
    for (;;) {
      const next = tokenAt(a, h.to);
      if (!next || h.to + next.length > end || next !== tokenAt(h.insert || a, h.insert ? 0 : h.from)) break;
      h = { from: h.from + next.length, to: h.to + next.length, insert: h.insert && h.insert.slice(next.length) + next };
    }
    out[i] = h;
  }
  return out;
}

/** What turns `a` into `b`, by words, ascending and disjoint, in `a`'s offsets. */
export function partsBetween(a: string, b: string): Part[] {
  if (a === b) return [];
  const byWord = runs(splitLines(a), splitLines(b), 0, matcher(MAX_LINE_EDITS))
    .flatMap((r) => runs(tokens(a.slice(r.from, r.to)), tokens(r.insert), r.from, matcher(MAX_TOKEN_EDITS)));
  return settled(a, joined(a, settled(a, byWord)));
}

/** Environments that hold running text and nothing that depends on their shape. */
const PROSE_ENVS = new Set(['document', 'abstract', 'quote', 'quotation']);
const RAW_ENVS = /^(?:[bB]?[vV]erbatim|lstlisting|minted|comment|filecontents)\*?$/;
/** Commands whose argument may hold a bare %. */
const RAW_ARGUMENT = /^\\(?:url|href|path|nolinkurl)$/;
const FREE = /[\s.,;:!?()'"`’‘“”–—-]/;

const FREE_ASCII = Uint8Array.from({ length: 128 }, (_, c) => (FREE.test(String.fromCharCode(c)) ? 1 : 0));
const isFree = (s: string, at: number): boolean => { const c = s.charCodeAt(at); return c < 128 ? FREE_ASCII[c] === 1 : FREE.test(s[at]); };
const isAlnum = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57);

export interface Scan {
  /** Per offset: which running text it is in, 0 inside anything else. */
  prose: Int32Array;
  /** Per offset: 1 where a unit may start or end. */
  cut: Uint8Array;
  /** Per offset: how many paragraphs came before. */
  para: Int32Array;
}

/** Neighbouring commits share their texts, and a scan is nine bytes per character: the last few are kept. */
const SCANS = 4;
const scans = new Map<string, Scan | null>();

/** Where the running text of a LaTeX file is; null when what it opens and closes does not add up. */
export function scan(s: string): Scan | null {
  let r = scans.get(s);
  if (r === undefined) {
    r = scanned(s);
    if (scans.size >= SCANS) scans.delete(scans.keys().next().value!);
  } else scans.delete(s);
  scans.set(s, r);
  return r;
}

function scanned(s: string): Scan | null {
  const n = s.length;
  const prose = new Int32Array(n + 1), cut = new Uint8Array(n + 1), para = new Int32Array(n + 1);
  const stack: string[] = [];
  const texts: Array<{ env: string; id: number }> = [{ env: '', id: 1 }];
  let ids = 1, paragraphs = 0, i = 0, lineStart = 0, command = false;
  const token = new RegExp(TOKEN.source, 'uy');
  while (i < n) {
    const inText = !stack.length;
    // most of a text is words and spaces: read without the token pattern where the two agree
    const first = s.charCodeAt(i);
    let stop = i;
    if (first === 32 && !command) do stop++; while (s.charCodeAt(stop) === 32);
    else if (isAlnum(first)) do stop++; while (isAlnum(s.charCodeAt(stop)));
    const beyond = s.charCodeAt(stop);
    if (stop > i && !(first === 32 ? beyond === 9 || beyond === 13 || beyond > 127 : beyond === 95 || beyond === 45 || beyond === 39 || beyond === 46 || beyond > 127)) {
      if (inText) {
        prose[i] = texts[texts.length - 1].id;
        if (first === 32 || i === 0 || isFree(s, i - 1)) cut[i] = 1;
      }
      for (; i < stop; i++) para[i] = paragraphs;
      if (first !== 32) command = false;
      continue;
    }
    token.lastIndex = i;
    const t = token.exec(s)?.[0] ?? s[i];
    let end = i + t.length;
    let opened = '', closed = '', isCommand = false, turn = false;
    if (t === '%') {
      const nl = s.indexOf('\n', i);
      end = nl < 0 ? n : nl + 1;
    } else if (t === '\\begin' || t === '\\end') {
      const m = /^\s*\{([^{}\n]*)\}/.exec(s.slice(end, end + 200));
      if (!m) return null;
      end += m[0].length;
      const env = m[1].trim();
      if (t === '\\end') closed = env;
      else if (RAW_ENVS.test(env)) {
        const stop = s.indexOf(`\\end{${env}}`, end);
        if (stop < 0) return null;
        end = stop + env.length + 6;
      } else opened = env;
    } else if (t === '\\verb' || t === '\\verb*') {
      const stop = s.indexOf(s[end], end + 1), nl = s.indexOf('\n', end);
      if (stop < 0 || (nl >= 0 && nl < stop)) return null;
      end = stop + 1;
    } else if (RAW_ARGUMENT.test(t)) {
      const m = /^\s*\{[^{}\n]*\}/.exec(s.slice(end, end + 4000));
      if (m) end += m[0].length;
      isCommand = true;
    } else if (t === '\\newif') {
      const m = /^\s*\\[A-Za-z@]+/.exec(s.slice(end, end + 200));
      if (m) end += m[0].length;
    } else if (t === '{') opened = '}';
    else if (t === '[' && command && inText) opened = ']';
    else if (t === ']' && stack[stack.length - 1] === ']') closed = ']';
    else if (t === '}') closed = '}';
    else if (t === '\\[') opened = '\\]';
    else if (t === '\\(') opened = '\\)';
    else if (t === '\\begingroup') opened = '\\endgroup';
    else if (/^\\if(?!f$|thenelse$)/.test(t)) opened = '\\fi';
    else if (t === '\\]' || t === '\\)' || t === '\\fi' || t === '\\endgroup') closed = t;
    else if (t === '$') {
      const top = stack[stack.length - 1];
      const mark = top === '$' ? '$' : s[i + 1] === '$' ? '$$' : '$';
      end = i + mark.length;
      if (top === mark) closed = mark; else opened = mark;
    } else isCommand = t[0] === '\\';

    const blank = (t === '\n' || t === '\r\n') && !s.slice(lineStart, i).trim();
    if (blank && stack[stack.length - 1]?.[0] === '$') return null;
    prose[i] = inText ? texts[texts.length - 1].id : 0;
    para[i] = paragraphs;
    // an argument belongs to the command in front of it, over a space as well
    const argument = inText && command && /^\s*[[{*]/.test(s.slice(i, i + 200));
    cut[i] = inText && !argument && (i === 0 || isFree(s, i - 1) || isFree(s, i)) ? 1 : 0;

    if (closed) {
      const text = texts[texts.length - 1];
      if (stack.length) { if (stack.pop() !== closed) return null; }
      else if (text.env && text.env === closed) { texts.pop(); turn = true; }
      else return null;
    } else if (opened) {
      if (inText && t === '\\begin' && PROSE_ENVS.has(opened)) { texts.push({ env: opened, id: ++ids }); turn = true; }
      else stack.push(opened);
    }
    if (turn) para[i] = ++paragraphs;
    para.fill(paragraphs, i + 1, end);
    if (inText && (blank || turn)) paragraphs++;
    if (s[end - 1] === '\n') lineStart = end;
    if (isCommand || (closed && (closed === ']' || closed === '}'))) command = true;
    else if (command && !/^[^\S\n]+$/.test(t)) command = false;
    i = end;
  }
  if (stack.length || texts.length > 1) return null;
  prose[n] = 1; cut[n] = 1; para[n] = paragraphs;
  return { prose, cut, para };
}

const STRUCTURE = /[\\{}$&%#^_~]/;
const BLANK_LINE = /\n[^\S\n]*\n/;
/** Whether one paragraph ends and another starts at an offset. */
const between = (s: string, { para }: Scan, at: number): boolean => {
  let l = at - 1, r = at;
  while (l >= 0 && /\s/.test(s[l])) l--;
  while (r < s.length && /\s/.test(s[r])) r++;
  return l < 0 || r >= s.length || para[l] !== para[r];
};
/** The text around [from, to) with the white space it stands in. */
const withSpace = (s: string, from: number, to: number): string => {
  while (from > 0 && /\s/.test(s[from - 1])) from--;
  while (to < s.length && /\s/.test(s[to])) to++;
  return s.slice(from, to);
};

/**
 * What turns `after` back into `before`: plain words one by one, all else as
 * whole units. null when one of them cannot be read as LaTeX: then the file
 * is one unit itself.
 */
export function undoParts(after: string, before: string): Part[] | null {
  const a = scan(after), b = scan(before);
  if (!a || !b) return null;
  let shift = 0;
  const raw = partsBetween(after, before).map((p) => {
    const bFrom = p.from + shift, bTo = bFrom + p.insert.length;
    shift += p.insert.length - (p.to - p.from);
    const lines = /\n/.test(after.slice(p.from, p.to) + p.insert);
    const plain = !STRUCTURE.test(after.slice(p.from, p.to) + p.insert)
      && !(lines && (BLANK_LINE.test(withSpace(after, p.from, p.to)) || BLANK_LINE.test(withSpace(before, bFrom, bTo))))
      && !!a.prose[p.from] && a.prose[p.from] === a.prose[p.to] && !!b.prose[bFrom] && b.prose[bFrom] === b.prose[bTo];
    return { from: p.from, to: p.to, bFrom, bTo, plain };
  });
  // a paragraph of which nothing but small words stayed is another paragraph: what was typed in it belongs to it
  for (let i = 0, next; i < raw.length; i = next) {
    next = i + 1;
    if (!raw[i].plain) continue;
    const paragraph = a.para[raw[i].from];
    while (raw[next]?.plain && a.para[raw[next].from] === paragraph) next++;
    const first = raw[i], last = raw[next - 1];
    const min = raw[i - 1]?.to ?? 0, max = raw[next]?.from ?? after.length;
    let { from } = first, { to } = last;
    while (from > min && a.para[from - 1] === paragraph) from--;
    while (to < max && a.para[to] === paragraph) to++;
    // another change in the same paragraph is a unit already
    if ((i && from === min && a.para[from - 1] === paragraph) || (next < raw.length && to === max && a.para[to] === paragraph)) continue;
    let kept = after.slice(from, first.from), gone = '', back = '';
    for (let k = i; k < next; k++) {
      kept += ` ${after.slice(raw[k].to, raw[k + 1] && k + 1 < next ? raw[k + 1].from : to)}`;
      gone += ` ${after.slice(raw[k].from, raw[k].to)}`;
      back += ` ${before.slice(raw[k].bFrom, raw[k].bTo)}`;
    }
    if (meaningOf(kept).size || !meaningOf(gone).size || !meaningOf(back).size) continue;
    raw.splice(i, next - i, { from, to, bFrom: first.bFrom - (first.from - from), bTo: last.bTo + (to - last.to), plain: false });
    next = i + 1;
  }
  const out: typeof raw = [];
  for (let i = 0; i < raw.length; i++) {
    const u = { ...raw[i] };
    if (u.plain) { out.push(u); continue; }
    const left = () => {
      const prev = out[out.length - 1];
      if (prev && prev.to === u.from) { out.pop(); u.from = prev.from; u.bFrom = prev.bFrom; } else { u.from--; u.bFrom--; }
    };
    const right = () => {
      const next = raw[i + 1];
      if (next && next.from === u.to) { i++; u.to = next.to; u.bTo = next.bTo; } else { u.to++; u.bTo++; }
    };
    const atStart = () => u.from === 0 && u.bFrom === 0, atEnd = () => u.to === after.length && u.bTo === before.length;
    let across = false;
    for (;;) {
      if (!atStart() && !(a.cut[u.from] && b.cut[u.bFrom])) { left(); continue; }
      if (!atEnd() && !(a.cut[u.to] && b.cut[u.bTo])) { right(); continue; }
      // more than one paragraph: whole ones
      across ||= BLANK_LINE.test(after.slice(u.from, u.to)) || BLANK_LINE.test(before.slice(u.bFrom, u.bTo));
      if (across && !atStart() && !(between(after, a, u.from) && between(before, b, u.bFrom))) { left(); continue; }
      if (across && !atEnd() && !(between(after, a, u.to) && between(before, b, u.bTo))) { right(); continue; }
      if (a.prose[u.from] === a.prose[u.to] && b.prose[u.bFrom] === b.prose[u.bTo]) break;
      if (atStart() && atEnd()) break;
      // one end is in an environment the other is not in
      if (!atStart()) left();
      if (!atEnd()) right();
    }
    out.push(u);
  }
  return out.map((u) => ({ from: u.from, to: u.to, insert: before.slice(u.bFrom, u.bTo), plain: u.plain }));
}

export interface TakenBack {
  text: string;
  /** What was replaced, in `now`'s offsets. */
  edits: Part[];
  /** Parts that stay, by index, with their place in `text`. */
  left: Array<{ part: number; from: number; to: number; /** The edit is not on it but in its paragraph or beside it. */ near?: true }>;
  /** Parts taken back here; one that was undone already is in `cut`. */
  done: number[];
  /** Parts somebody undid already. The words they had added may stand somewhere else now, or be meant to be gone. */
  cut: number[];
}

/** A citation or a reference: one closed piece that nothing around it depends on. */
const CITES = /~?\\[A-Za-z]{0,40}(?:cite|ref)[A-Za-z]{0,40}\*?(?:\[[^[\]{}\\$%&#]*\])*\{[^{}\\$%&#]*\}/gi;

/** Whether typed text and a change that meet are two things: white space between them, or the end of a sentence or clause. */
const apartAfter = (change: string, typed: string, next: string) => /\s$/.test(change) || /^(?:\s|[.,;:!?](?:\s|$))/.test(typed + next);
const apartBefore = (typed: string, change: string) => /\s$/.test(typed) || /^\s/.test(change);

const spaceBefore = (s: string) => s.slice(0, s.length - s.trimStart().length);
const spaceAfter = (s: string) => s.slice(s.trimEnd().length);

/** `now` with `parts` (undoing a change that left `after`) taken back where nobody edited them since. `keep`: parts to leave. */
export function takeBack(after: string, parts: Part[], now: string, keep: (part: number) => boolean = () => false): TakenBack {
  let shift = 0;
  const since = partsBetween(after, now).map((o) => {
    const at = o.from + shift;
    shift += o.insert.length - (o.to - o.from);
    return { ...o, at, end: at + o.insert.length };
  });
  const n = since.length ? scan(now) : null, a = since.length ? scan(after) : null;
  /** Where after[at] is in `now`; an addition right at `at` comes before it when `past`. */
  const place = (at: number, past: boolean): number => {
    let moved = 0;
    for (const o of since) {
      if (o.to > at || (o.to === at && o.from === at && !past)) break;
      moved += o.insert.length - (o.to - o.from);
    }
    return at + moved;
  };
  const spans = since.map((o) => {
    const typed = o.insert.trim() ? { from: o.at + o.insert.length - o.insert.trimStart().length, to: o.at + o.insert.trimEnd().length } : { from: o.at, to: o.at };
    const inText = !!n && !!a && !!n.prose[o.at] && !!n.prose[o.end] && !!a.prose[o.from] && !!a.prose[o.to];
    // paragraphs taken out whole were in none of those beside them
    const paragraphs = !o.insert && /(?:^|\n[^\S\n]{0,99}\n)$/.test(after.slice(Math.max(0, o.from - 102), o.from)) && /\n[^\S\n]{0,99}\n$/.test(after.slice(Math.max(o.from, o.to - 102), o.to));
    return { ...typed, paragraphs, structure: !inText || STRUCTURE.test(after.slice(o.from, o.to)) };
  });

  /** Whether an edit made since is on the part, or too near to tell them apart. */
  const isTouched = (u: Part, start: number, end: number): boolean | 'near' => {
    const { from, to } = u;
    const gone = after.slice(from, to);
    let near = false;
    for (const [k, o] of since.entries()) {
      if (o.from === o.to ? from < o.from && o.from < to : from === to ? o.from < from && from < o.to : Math.max(from, o.from) < Math.min(to, o.to)) return true;
      if (from === to && o.from === from && o.to === from) return true;
      const before = o.to <= from, meets = before ? o.to === from : o.from === to;
      if (meets && o.insert) {
        if (u.plain ? !(before ? apartBefore(o.insert, gone) : apartAfter(gone, o.insert, now.slice(o.end, o.end + 1)))
          : !BLANK_LINE.test(before ? spaceAfter(o.insert) + spaceBefore(gone) : spaceAfter(gone) + spaceBefore(o.insert))) return true;
      }
      // a word that was kept, at this end: what was cut beside it may belong on either side of the typed text
      if (o.insert && !(before ? after.slice(o.to, from) : after.slice(to, o.from)).trim()) {
        const end = before ? 0 : -1, kept = wordsOf(gone).at(end), old = wordsOf(u.insert);
        if (kept !== undefined && old.at(end) !== kept && old.includes(kept)) return true;
      }
      const s = spans[k];
      if (s.paragraphs) continue;
      if (n && (n.para[s.to] < n.para[start] || n.para[s.from] > n.para[end])) continue;
      // of what was typed, only what stands in the same paragraph
      let l = s.from, r = s.to;
      if (n) { while (l < r && n.para[l] < n.para[start]) l++; while (r > l && n.para[r - 1] > n.para[end]) r--; }
      const here = now.slice(l, r), prose = here.replace(CITES, '');
      if (s.structure || STRUCTURE.test(prose)) { near = true; continue; }
      if (prose !== here && !wordsOf(before ? after.slice(o.to, from) : after.slice(to, o.from)).length) near = true;
    }
    if (near) return 'near';
    if (!since.length) return false;
    if (!n || !n.prose[start] || n.prose[start] !== n.prose[end]) return true;
    if (!u.plain && !(n.cut[start] && n.cut[end])) return true;
    // what stands on both sides of it now, once it is gone
    const l = now.slice(Math.max(0, start - 200), start), r = now.slice(end, end + 200);
    if (l.slice(-1) === after.slice(Math.max(0, from - 1), from) && r.slice(0, 1) === after.slice(to, to + 1)) return false;
    const fuses = (x: string, y: string) => (WORD.test(x.slice(-1)) && WORD.test(y.slice(0, 1))) || (/(?:\\(?:[A-Za-z@]+\*?|\\)|[\]}])\s*$/.test(x) && /^\s*[[{*]/.test(y));
    return u.insert.trim() ? fuses(l, u.insert) || fuses(u.insert, r) : fuses(l + u.insert, r);
  };

  const edits: Part[] = [];
  const left: TakenBack['left'] = [];
  const done: number[] = [], cut: number[] = [];
  parts.forEach((u, part) => {
    const all = { from: place(u.from, false), to: place(u.to, true) };
    const undone = u.from < u.to && since.some((o) => o.from <= u.to && o.to >= u.from) && since.every((o) => o.to < u.from || o.from > u.to || (o.from >= u.from && o.to <= u.to)) && now.slice(all.from, all.to) === u.insert;
    const undoneHere = u.from === u.to && since.some((o) => o.from === u.from && o.to === u.to && o.insert === u.insert);
    const cutOut = !u.insert && since.some((o) => !o.insert && o.from <= u.from && o.to >= u.to);
    if (undone || undoneHere || cutOut) { cut.push(part); return; }
    const start = place(u.from, true), end = start + (u.to - u.from);
    const touched = keep(part) || isTouched(u, start, end);
    if (!touched) { edits.push({ from: start, to: end, insert: u.insert }); done.push(part); return; }
    const on = since.filter((o) => (o.from === o.to || u.from === u.to ? o.from <= u.to && o.to >= u.from : Math.max(u.from, o.from) < Math.min(u.to, o.to)));
    const at = place(Math.min(u.from, ...on.map((o) => o.from)), !on.length);
    left.push({ part, from: at, to: Math.max(at, place(Math.max(u.to, ...on.map((o) => o.to)), !!on.length || u.from === u.to)), ...(touched === 'near' || !on.length ? { near: true as const } : {}) });
  });
  // the two ends of a move with nothing but space between them now: what it went past has moved as well
  for (let i = edits.length - 1; i > 0; i--) {
    const [x, y] = [edits[i - 1], edits[i]], [goneX, goneY] = [x, y].map((e) => now.slice(e.from, e.to).trim());
    if (now.slice(x.to, y.from).trim() || !after.slice(parts[done[i - 1]].to, parts[done[i]].from).trim() || !(goneX ? !x.insert.trim() && !goneY && y.insert.trim() === goneX : goneY && !y.insert.trim() && x.insert.trim() === goneY)) continue;
    for (const [e, part] of [[x, done[i - 1]], [y, done[i]]] as const) left.push({ part, from: e.from, to: e.to, near: true });
    edits.splice(i - 1, 2);
    done.splice(i - 1, 2);
    i--;
  }
  return { text: applied(now, edits), edits, left: left.map((l) => ({ ...l, from: movedBy(edits, l.from), to: movedBy(edits, l.to) })), done, cut };
}

export function applied(text: string, edits: Part[]): string {
  let out = '', at = 0;
  for (const e of edits) { out += text.slice(at, e.from) + e.insert; at = e.to; }
  return out + text.slice(at);
}

/** Where an offset is once `edits` are made. */
export function movedBy(edits: Part[], at: number): number {
  let shift = 0;
  for (const e of edits) {
    if (e.from >= at) break;
    if (e.to > at) return e.from + shift;
    shift += e.insert.length - (e.to - e.from);
  }
  return at + shift;
}

/** Words that can move without a change of meaning. "not", "only" or "must" cannot. */
const LINK_WORDS = new Set('a an the of in on at to by for from with into onto as'.split(' '));
/** Words any two texts share by chance. */
const SMALL_WORDS = new Set([...LINK_WORDS, ...('and or but nor so yet if then than that this these those there here it its he she they them their we us our you your i me my his her '
  + 'without over under about is are was were be been being am do does did done has have had having not no '
  + 'can could may might must shall should will would which who whom whose what when where while how why all any both each few more most other some such only own same too very also just').split(' ')]);

const counted = (s: string, without: Set<string>): Map<string, number> => {
  const out = new Map<string, number>();
  for (const w of wordsOf(s)) {
    const t = w.toLowerCase();
    if (t[0] === '\\' || without.has(t)) continue;
    out.set(t, (out.get(t) ?? 0) + 1);
  }
  return out;
};

/** The words and numbers of a text that say something, each with how often it stands there. */
export const contentOf = (s: string): Map<string, number> => counted(s, LINK_WORDS);
/** The ones that tell which text it is. */
export const meaningOf = (s: string): Map<string, number> => counted(s, SMALL_WORDS);

const beyond = (a: Map<string, number>, b: Map<string, number>) => new Set([...a].filter(([w, n]) => n > (b.get(w) ?? 0)).map(([w]) => w));
/** The content words `a` has more often than `b`. */
export const contentBeyond = (a: string, b: string): Set<string> => beyond(contentOf(a), contentOf(b));

/** A sentence, heading, list item or table row, and its words in order. */
export interface Sentence { from: number; to: number; words: string[] }

/** The sentences of a text; a comment and the text around it are split apart. */
export function sentencesOf(s: string): Sentence[] {
  const out: Sentence[] = [];
  let from = 0;
  const push = (to: number) => {
    const words = wordsOf(s.slice(from, to)).filter((w) => w[0] !== '\\').map((w) => w.toLowerCase());
    if (words.length) out.push({ from: from + (to - from - s.slice(from, to).trimStart().length), to, words });
    from = to;
  };
  for (const m of s.matchAll(/[.!?](?=\s)|\n(?=[^\S\n]{0,99}\n)|\\\\|\}(?=[^\S\n]{0,99}\n)|(?=\\(?:item|begin|end|section)\b)|(?<!\\)(?=%)/g)) push(m.index + m[0].length);
  push(s.length);
  return out;
}

const NUMBER = /^\d|^(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)$/;
/** Whether two sentences may be one with a few words changed. Two that say the like of two things ("the first … 40", "the second … 60") are not. */
export function isSame(a: Iterable<string>, b: Iterable<string>): boolean {
  const x = new Set(a), y = new Set(b);
  const alike = (p: string[], q: string[]) => { const both = p.filter((w) => y.has(w)).length; return both > 0 && both * 2 >= 0.7 * (p.length + q.length); };
  if (!alike([...x], [...y])) return false;
  const telling = (s: Set<string>) => [...s].filter((w) => !SMALL_WORDS.has(w));
  const p = telling(x), q = telling(y);
  const [mine, theirs] = [p.filter((w) => !y.has(w)), q.filter((w) => !x.has(w))];
  const other = mine.length > 1 && theirs.length > 1 && mine.some((w) => NUMBER.test(w)) && theirs.some((w) => NUMBER.test(w));
  return !other || alike(p, q);
}

const ABBREVIATED = /(?:^|\s)(?:dr|mr|mrs|ms|st|prof|figs?|eqs?|secs?|refs?|tab|no|vs|al|cf)\.$/i;
/** Whether a sentence of few words is one of its own, and not what a full stop in "see Fig. 3" cuts off. */
export function isShortSentence(text: string, s: Sentence): boolean {
  const own = text.slice(s.from, s.to).trim();
  if (/^\\(?:chapter|(?:sub){0,2}section|paragraph)\b/.test(own)) return true;
  return /^\p{Lu}[^]*[.!?]$/u.test(own) && !ABBREVIATED.test(own) && /^\s*(?:$|\p{Lu}|\\(?:item|begin|end|section)\b)|^[^\S\n]*\n[^\S\n]*\n/u.test(text.slice(s.to, s.to + 200));
}

export interface Names { defines: Map<string, number>; uses: Map<string, number>; /** The arguments that name files. */ loads: string }

/** Every repeat is bounded: these run over anyone's text, and an open bracket must not be searched to the end of it from each command. */
const S = '\\s{0,8}', OPTION = `(?:\\[[^\\]]{0,300}\\]${S})`, AZ = '[A-Za-z]{0,40}', ARG = '\\{([^{}]*)\\}';
const DEFINE_LABEL = new RegExp(`\\\\label${S}${OPTION}?${ARG}|\\blabel${S}=${S}\\{?([^{},\\]\\s]+)`, 'g');
const DEFINE_ITEM = new RegExp(`\\\\bibitem${S}${OPTION}?${ARG}`, 'g');
const DEFINE_ENTRY = /^[^\S\n]{0,8}@\w{1,40}\s{0,8}[{(]\s{0,8}([^\s,{}()]+)\s{0,8},/gm;
const DEFINE_COMMAND = /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|(?:New|Renew|Provide|Declare)DocumentCommand|DeclarePairedDelimiter|newlength|newcounter|[gex]?def|let)\s{0,8}\*?\s{0,8}\{?\s{0,8}(\\[A-Za-z@]+)/g;
const DEFINE_ENVIRONMENT = new RegExp(`\\\\(?:(?:re)?newenvironment|newtheorem|(?:New|Renew|Provide|Declare)DocumentEnvironment|newtcolorbox)${S}\\*?${S}${OPTION}?${ARG}`, 'g');
const USE_LABEL = new RegExp(`\\\\${AZ}ref${AZ}\\*?${S}${OPTION}{0,3}${ARG}(?:${ARG})?`, 'gi');
const USE_KEY = new RegExp(`\\\\${AZ}cite${AZ}\\*?${S}${OPTION}{0,3}${ARG}`, 'gi');
const USE_ENVIRONMENT = new RegExp(`\\\\begin${S}${ARG}`, 'g');
const LOADS = new RegExp(`\\\\(?:input|include\\w{0,20}|subfile|(?:sub)?import|bibliography|addbibresource|lstinputlisting|verbatiminput)${S}${OPTION}{0,3}((?:${S}\\{[^{}]*\\}){1,3})`, 'g');

/** The labels, citation keys, macros and environments a text defines, and those it uses, each with how often. */
export function namesIn(s: string): Names {
  const defines = new Map<string, number>(), uses = new Map<string, number>();
  const text = s.replace(/(?<!\\)((?:\\\\)*)%.*/g, '$1');
  const each = (re: RegExp, add: (m: RegExpMatchArray) => void) => { for (const m of text.matchAll(re)) add(m); };
  const count = (to: Map<string, number>, name: string) => to.set(name, (to.get(name) ?? 0) + 1);
  const keys = (list: string) => list.split(',').map((k) => k.trim()).filter(Boolean);
  each(DEFINE_LABEL, (m) => count(defines, `label ${(m[1] ?? m[2]).trim()}`));
  each(DEFINE_ITEM, (m) => count(defines, `cite ${m[1].trim()}`));
  each(DEFINE_ENTRY, (m) => count(defines, `cite ${m[1]}`));
  each(DEFINE_COMMAND, (m) => count(defines, m[1]));
  each(DEFINE_ENVIRONMENT, (m) => count(defines, `begin ${m[1].trim()}`));
  each(USE_LABEL, (m) => { for (const k of [...keys(m[1]), ...keys(m[2] ?? '')]) count(uses, `label ${k}`); });
  each(USE_KEY, (m) => { for (const k of keys(m[1])) count(uses, `cite ${k}`); });
  each(USE_ENVIRONMENT, (m) => count(uses, `begin ${m[1].trim()}`));
  each(/\\[A-Za-z@]+/g, (m) => count(uses, m[0]));
  let files = '';
  each(LOADS, (m) => { files += m[1]; });
  return { defines, uses, loads: files };
}

/** Whether a text loads or sets up something whose names it does not give. */
export const setsUp = (s: string): boolean => /\\(?:usepackage|RequirePackage|documentclass|LoadClass|PassOptionsTo\w{1,20}|newcolumntype|use\w{0,20}library|tcbuselibrary|theoremstyle|addbibresource|bibliography)\b/.test(s);

/** Whether `text` loads the file at `path`: \input{ch/intro}, \includegraphics{plot.pdf}. */
export function loads(text: string, path: string): boolean {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const stem = name.lastIndexOf('.') > 0 ? name.slice(0, name.lastIndexOf('.')) : name;
  if (!text.includes(stem)) return false;
  const quoted = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`[{,/]\\s*${quoted}(\\.\\w+)?\\s*[},]`).test(text);
}
