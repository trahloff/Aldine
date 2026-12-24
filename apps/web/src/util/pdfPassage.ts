/**
 * From a passage selected in the PDF to its place in the source, or to
 * nothing: a comment on the wrong sentence is worse than none. SyncTeX names
 * a line at best, and the PDF may be older than the text, so the words decide.
 * Every selected word has to stand in the source, in order and with no other
 * word between, except where the source holds something that prints as other
 * text: a formula, a citation, a reference, a macro. And the words around the
 * selection have to be there as well.
 */

/** Selected text of the PDF, with what stands around it on the page. */
export interface Passage { before: string; text: string; after: string }

/** A word of the PDF. One hyphenated at a line's end, or whose accent is a
 *  glyph of its own, may be one word or two: `parts` are the two. */
interface PdfWord { w: string; raw: string; from: number; to: number; parts?: [string, string] }

type Kind = 'math' | 'display' | 'cite' | 'ref' | 'label' | 'macro' | 'note' | 'float';
interface Edge { kind: Kind; at: number; from: number; to: number; source: string }
type Open = Edge & { t: 'open' };
/** The source as it reads: words; what prints as other text (`open` to
 *  `close`, with the words of its arguments between them); and a `wall` where
 *  text of another file comes in. `at` is the other end's index. */
type Token = { t: 'word'; w: string; from: number; to: number } | Open | (Edge & { t: 'close' }) | { t: 'wall'; from: number; to: number };

/** Words on each side that are compared. */
const AROUND = 12;
/** A selection longer than this is no passage to comment on. */
const MAX_WORDS = 2000;

const plain = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const digits = (s: string) => [...s.normalize('NFKD').replace(/[^\p{Nd}]/gu, '')].sort();
const isNumber = (w: string) => /^\p{N}+$/u.test(w);
/** A word that turns a claim round: it is never explained away. */
const NEGATION = /^(not|no|non|never|none|nor|neither|without|cannot|cant|dont|doesnt|didnt|isnt|arent|wasnt|werent|isn|aren|wasn|weren|don|doesn|didn|hardly|nicht|kein\p{L}{0,2}|nie|niemals|ohne|weder|noch|pas|ne|jamais|sans)$/u;

const ACCENT = '[\\u00a8\\u00b4\\u0060\\u02c6\\u02dc\\u02da\\u00b8\\u02c7\\u02d8\\u02d9\\u00af]';
const PDF_WORD = new RegExp(`([\\p{L}\\p{N}\\p{M}]+)(?:(?:[-\\u00ad\\u2010]\\s*\\n\\s*(?=\\p{Ll})|\\s*${ACCENT}\\s*(?=\\p{L}))([\\p{L}\\p{N}\\p{M}]+))?`, 'gu');
const TEX_WORD = /(?:\{?\\["'`^~=.]\{?\\?\p{L}\}?\}?|\\-|[\p{L}\p{N}\p{M}])+/uy;

function pdfWords(text: string): PdfWord[] {
  const out: PdfWord[] = [];
  for (const m of text.matchAll(PDF_WORD)) {
    const w = plain(m[0]);
    if (w) out.push({ w, raw: m[0], from: m.index, to: m.index + m[0].length, ...(m[2] ? { parts: [plain(m[1]), plain(m[2])] } : {}) });
  }
  return out;
}

const set = (s: string) => new Set(s.split(' '));
/** Commands whose arguments print where they stand. */
const TEXT = set('emph textbf textit texttt textsc textsf textrm textup textsl textnormal textmd text underline uline mbox hbox fbox title subtitle author date affiliation affil institute address keywords thanks abstract enquote');
/** The same after a first argument that does not print. */
const TEXT_AFTER_FIRST = set('href textcolor colorbox parbox scalebox');
/** Headings and the like: a number or a name is printed before the text. */
const LABELLED = set('part chapter section subsection subsubsection paragraph subparagraph caption captionof item bibitem');
/** Commands that print nothing here, their arguments included. */
const SILENT = set('label nocite includegraphics index vspace hspace usepackage documentclass pagestyle thispagestyle setcounter addtocounter setlength addtolength graphicspath hypersetup phantomsection bibliographystyle color linelabel hypertarget cline cmidrule selectlanguage newtheorem captionsetup definecolor markboth markright addcontentsline pagenumbering');
/** Switches without an argument that print nothing. */
const SWITCH = set('maketitle centering raggedright raggedleft noindent indent par newline linebreak newpage clearpage cleardoublepage pagebreak small footnotesize scriptsize tiny normalsize large Large LARGE huge Huge bfseries itshape ttfamily sffamily rmfamily scshape slshape upshape mdseries normalfont em bf it tt sc rm quad qquad hfill vfill bigskip medskip smallskip hline toprule midrule bottomrule appendix sloppy fussy protect relax xspace allowbreak nobreak leavevmode begingroup endgroup displaystyle');
/** Text of another file stands here. */
const ELSEWHERE = set('input include subfile import bibliography printbibliography tableofcontents listoffigures listoftables');
const DEFINES = set('newcommand renewcommand providecommand DeclareRobustCommand DeclareMathOperator newenvironment renewenvironment NewDocumentCommand RenewDocumentCommand def gdef edef xdef let newif');
const REFERS = set('ref eqref pageref autoref cref Cref vref nameref labelcref cpageref Cpageref');
/** What of the preamble is printed. */
const PRINTED_EARLY = /\\(title|subtitle|author|date|affiliation|affil|institute|address|keywords|thanks|abstract)(?![A-Za-z@])/g;
const HIDDEN_ENV = set('comment verbatim Verbatim lstlisting minted tikzpicture filecontents');
const MATH_ENV = set('math displaymath equation align gather multline eqnarray alignat flalign');
const FLOAT_ENV = set('figure table wrapfigure sidewaystable sidewaysfigure algorithm');
const PLAIN_ENV = /^(document|abstract|center|quote|quotation|itemize|enumerate|description)$/;
const ENV_WITH_ARGUMENTS = /^(tabular|tabularx|array|longtable|minipage|thebibliography|multicols|adjustbox)$/;

/** Reads `source` as it prints. */
function read(source: string): Token[] {
  const out: Token[] = [];
  const pair = (kind: Kind, from: number, to: number) => {
    const at = out.length, text = source.slice(from, to);
    out.push({ t: 'open', kind, at: at + 1, from, to, source: text }, { t: 'close', kind, at, from, to, source: text });
  };
  /** Past the group that opens at `i`; `end` when it is never closed. */
  const past = (i: number, end: number): number => {
    const [a, b] = source[i] === '[' ? '[]' : '{}';
    let depth = 0;
    for (let j = i; j < end; j++) {
      const c = source[j];
      if (c === '\\') j++;
      else if (c === '%') { while (j < end && source[j] !== '\n') j++; }
      else if (c === a) depth++;
      else if (c === b && --depth === 0) return j + 1;
      else if (a === '[' && c === '{') j = past(j, end) - 1;
    }
    return end;
  };
  const blanks = (i: number, end: number) => { while (i < end && /[ \t]/.test(source[i])) i++; return i; };
  /** The groups that follow a command, one after the other. */
  const groups = (i: number, end: number, max = 9): [number, number][] => {
    const list: [number, number][] = [];
    for (let j = blanks(i, end); list.length < max && j < end && (source[j] === '{' || source[j] === '['); j = blanks(j, end)) {
      const to = past(j, end);
      list.push([j, to]);
      j = to;
    }
    return list;
  };
  const after = (i: number, list: [number, number][]) => (list.length ? list[list.length - 1][1] : i);
  const floats: number[] = [];

  const scan = (i: number, end: number) => {
    while (i < end) {
      const c = source[i];
      if (c === '%') { while (i < end && source[i] !== '\n') i++; continue; }
      if (c === '$') {
        const two = source[i + 1] === '$' ? 2 : 1;
        let j = i + two;
        while (j < end && source[j] !== '$') j += source[j] === '\\' ? 2 : 1;
        const to = Math.min(end, j + two);
        pair(two === 2 ? 'display' : 'math', i, to);
        i = to;
        continue;
      }
      TEX_WORD.lastIndex = i;
      const m = TEX_WORD.exec(source);
      const w = m && plain(m[0]);
      if (m && w) {
        const last = out[out.length - 1];
        // \emph{word}s and {W}ord print as one word
        if (last?.t === 'word' && /^[{}]+$/.test(source.slice(last.to, i))) { last.w += w; last.to = i + m[0].length; }
        else out.push({ t: 'word', w, from: i, to: i + m[0].length });
        i += m[0].length;
        continue;
      }
      if (c !== '\\') { i++; continue; }
      const name = /^\\([A-Za-z@]+)\*?/.exec(source.slice(i, i + 64));
      if (!name) {
        const close = source[i + 1] === '(' ? '\\)' : source[i + 1] === '[' ? '\\]' : null;
        if (!close) { i += 2; continue; }
        const j = source.indexOf(close, i + 2), to = j === -1 || j + 2 > end ? end : j + 2;
        pair(close === '\\]' ? 'display' : 'math', i, to);
        i = to;
        continue;
      }
      const cmd = name[1], next = i + name[0].length;
      if (cmd === 'begin' || cmd === 'end') {
        const [g] = groups(next, end, 1);
        if (!g) { i = next; continue; }
        const env = source.slice(g[0] + 1, g[1] - 1), base = env.replace(/\*$/, '');
        if (cmd === 'end') {
          const open = FLOAT_ENV.has(base) ? floats.pop() : undefined, o = open === undefined ? undefined : out[open];
          if (o?.t === 'open') {
            o.at = out.length;
            o.source = source.slice(o.from, g[1]);
            out.push({ ...o, t: 'close', at: open!, to: g[1] });
          }
          i = g[1];
          continue;
        }
        if (HIDDEN_ENV.has(base) || MATH_ENV.has(base)) {
          const j = source.indexOf(`\\end{${env}}`, g[1]), to = j === -1 || j > end ? end : j + env.length + 6;
          if (MATH_ENV.has(base)) pair('display', i, to);
          else if (base !== 'comment') out.push({ t: 'wall', from: i, to });
          i = to;
          continue;
        }
        const args = groups(g[1], end, ENV_WITH_ARGUMENTS.test(base) ? 3 : 1).filter(([a]) => source[a] === '[' || !PLAIN_ENV.test(base));
        const to = after(g[1], args);
        if (FLOAT_ENV.has(base)) { floats.push(out.length); out.push({ t: 'open', kind: 'float', at: -1, from: i, to, source: '' }); }
        else pair('label', i, to);
        i = to;
        continue;
      }
      if (DEFINES.has(cmd)) {
        // \def\name#1{…} and \newcommand\name{…} name the command before any group
        let j = blanks(next, end);
        if (/^(def|gdef|edef|xdef|let|newif)$/.test(cmd)) while (j < end && source[j] !== '{' && source[j] !== '\n') j++;
        else if (source[j] === '\\') j += /^\\(?:[A-Za-z@]+|[^A-Za-z@])/.exec(source.slice(j, end))?.[0].length ?? 1;
        i = after(j, groups(j, end));
        continue;
      }
      if (SWITCH.has(cmd)) { i = next; continue; }
      if (SILENT.has(cmd)) { i = after(next, groups(next, end)); continue; }
      if (ELSEWHERE.has(cmd)) { const to = after(next, groups(next, end)); out.push({ t: 'wall', from: i, to }); i = to; continue; }
      if (REFERS.has(cmd) || /cite/i.test(cmd)) {
        const to = after(next, groups(next, end));
        pair(REFERS.has(cmd) ? 'ref' : 'cite', i, to);
        i = to;
        continue;
      }
      if (TEXT.has(cmd)) { const [g] = groups(next, end, 1); i = g && source[g[0]] === '[' ? g[1] : next; continue; }
      if (TEXT_AFTER_FIRST.has(cmd)) { i = after(next, groups(next, end, 1)); continue; }
      if (LABELLED.has(cmd)) {
        const [g] = groups(next, end, 1);
        const to = g && (source[g[0]] === '[' || cmd === 'captionof' || cmd === 'bibitem') ? g[1] : next;
        pair('label', i, to);
        i = to;
        continue;
      }
      const args = groups(next, end), to = after(next, args), open = out.length;
      const o: Open = { t: 'open', kind: /^(foot|side|margin)note(text)?$|^marginpar$/.test(cmd) ? 'note' : 'macro', at: 0, from: i, to, source: source.slice(i, to) };
      out.push(o);
      for (const [a, b] of args) if (source[a] === '{') scan(a + 1, b - 1);
      o.at = out.length;
      out.push({ ...o, t: 'close', at: open });
      i = to;
    }
  };

  const body = /^[^%\n]*?\\begin\s*\{document\}/m.exec(source);
  const start = body ? body.index + body[0].length : 0;
  if (body) {
    const preamble = source.slice(0, start).replace(/(^|[^\\])%[^\n]*/g, (all, lead: string) => lead + ' '.repeat(all.length - lead.length));
    for (const m of preamble.matchAll(PRINTED_EARLY)) {
      for (const [a, b] of groups(m.index + m[0].length, start)) if (source[a] === '{') scan(a + 1, b - 1);
    }
    out.push({ t: 'wall', from: start, to: start });
  }
  const stop = body ? source.indexOf('\\end{document}', start) : -1;
  scan(start, stop === -1 ? source.length : stop);
  // a float that is never closed is no float
  for (const f of floats) out[f] = { t: 'wall', from: out[f].from, to: out[f].to };
  return out;
}

const REFERENCE_WORDS = set('section sections figure figures table tables equation equations chapter chapters appendix theorem lemma eq eqs fig figs sec page pages and to line lines');
const CITATION_WORDS = set('et al and und p pp see e g cf');
/** The most words of the PDF each may have printed. */
const MOST: Record<Kind, number> = { math: 60, display: 120, cite: 24, ref: 8, label: 6, macro: 4, note: 2, float: 0 };
/** Printed as the source has it, so a selection may begin or end there. */
const exact = (kind: Kind) => kind === 'math' || kind === 'cite' || kind === 'ref';

/** What is printed before a heading, a theorem or an item: "2.1", "Figure 3", "Proof", "b", "iv". */
const PRINTED_LABEL = /^(?:(?:\p{Lu}\p{L}*)?\s*(?:(?:\p{Lu}\.)?\p{N}+(?:\.\p{N}+)*)?|\p{L}|[ivx]{1,4})$/u;

/** Whether what the source holds at `o` may have printed as `said`, `text` on
 *  the page. `inner` are the words of its arguments. */
function explains(o: Open, said: PdfWord[], text: string, inner: string[]): boolean {
  if (said.some((x) => NEGATION.test(x.w))) return false;
  const capital = (x: PdfWord) => /^\p{Lu}/u.test(x.raw);
  switch (o.kind) {
    case 'float': return said.length === 0;
    case 'note': return said.every((x) => isNumber(x.w) || x.w.length === 1);
    case 'label': return PRINTED_LABEL.test(text);
    case 'ref': return said.every((x) => isNumber(x.w) || x.w.length <= 2 || REFERENCE_WORDS.has(x.w));
    case 'cite': return said.every((x) => isNumber(x.w) || CITATION_WORDS.has(x.w) || capital(x) || /^\d{4}[a-z]$/.test(x.w));
    // Unknown to Aldine: its words show only as what it prints, never unseen.
    case 'macro': return inner.length === 0 || (said.length > 0 && !inner.some((w) => NEGATION.test(w)));
    default: {
      const letters = plain(o.source);
      if (!said.every((x) => /\p{N}/u.test(x.w) || x.w.length <= 2 || letters.includes(x.w))) return false;
      const want = digits(o.source.replace(/\\(?:label|tag)\s*\{[^}]*\}/g, '')), got = digits(said.map((x) => x.raw).join(' '));
      if (o.kind === 'math') return want.join('') === got.join('');
      // a displayed formula has its number beside it
      for (const d of want) { const i = got.indexOf(d); if (i === -1) return false; got.splice(i, 1); }
      return true;
    }
  }
}

/**
 * The range of `source` that `p` was typeset from; null when the words, or
 * those around them, are not there, or fit more than one place. `line`
 * (1-based) is the one SyncTeX names, null when it named none: then the words
 * around the selection alone tell the place. Whole words only.
 */
export function findPassage(source: string, p: Passage, line: number | null): { from: number; to: number } | null {
  const start = p.before.length, end = start + p.text.length;
  const page = p.before + p.text + p.after;
  const all = pdfWords(page);
  const printed = (o: Open, said: PdfWord[], inner: string[]) => explains(o, said, said.length ? page.slice(said[0].from, said[said.length - 1].to) : '', inner);
  const first = all.findIndex((x) => x.to > start && x.from < end);
  if (first === -1) return null;
  let last = first;
  while (last + 1 < all.length && all[last + 1].from < end) last++;
  const want = all.slice(first, last + 1);
  if (want.length > MAX_WORDS) return null;
  const before = all.slice(Math.max(0, first - AROUND), first).reverse(), after = all.slice(last + 1, last + 1 + AROUND);

  const src = read(source);
  const inner = (i: number, j: number) => src.slice(i + 1, j).flatMap((x) => (x.t === 'word' ? [x.w] : []));
  /** How many source words `x` is, read from `s` in direction `dir`: 0 when it is not there. */
  const same = (x: PdfWord, s: number, dir: 1 | -1) => {
    const a = src[s];
    if (a?.t !== 'word') return 0;
    if (a.w === x.w) return 1;
    const b = src[s + dir];
    if (!x.parts || b?.t !== 'word') return 0;
    const [l, r] = dir === 1 ? [a, b] : [b, a];
    return l.w === x.parts[0] && r.w === x.parts[1] ? 2 : 0;
  };
  /** The ways past what stands at `s`: into it, or over it as `n` words of `words` from `k`. */
  const over = (words: PdfWord[], k: number, s: number, dir: 1 | -1): { n: number; s: number }[] => {
    const x = src[s];
    if (x.t === 'word' || x.t === 'wall') return [];
    if (x.t !== (dir === 1 ? 'open' : 'close')) return [{ n: 0, s: s + dir }];
    const o = (dir === 1 ? x : src[x.at]) as Open;
    const held = inner(Math.min(s, x.at), Math.max(s, x.at)), ways = held.length ? [{ n: 0, s: s + dir }] : [];
    for (let n = 0; n <= MOST[o.kind] && k + n <= words.length; n++) {
      const said = words.slice(k, k + n);
      if (printed(o, dir === 1 ? said : said.reverse(), held)) ways.push({ n, s: x.at + dir });
    }
    return ways;
  };

  /** How many of `words` stand from `s` on, until one does not. */
  const around = (words: PdfWord[], s: number, dir: 1 | -1) => {
    const seen = new Set<string>();
    const go = (k: number, at: number, n: number): number => {
      for (;;) {
        const x = src[at];
        if (k >= words.length || !x || x.t === 'wall') return n;
        if (x.t !== 'word') break;
        const step = same(words[k], at, dir);
        if (!step) return n;
        k++; n++; at += dir * step;
      }
      const key = `${k} ${at} ${n}`;
      if (seen.has(key)) return n;
      seen.add(key);
      return over(words, k, at, dir).reduce((m, w) => Math.max(m, go(k + w.n, w.s, n)), n);
    };
    return go(0, s, 0);
  };

  interface Found { from: number; to: number; a: number; b: number; words: number }
  /** The selection read from `s` on, whole. */
  const whole = (s: number): Found | null => {
    const dead = new Set<string>();
    const go = (k: number, at: number, hit: Found): Found | null => {
      for (;;) {
        if (k === want.length) return hit.words > 0 ? { ...hit, b: at } : null;
        const x = src[at];
        if (!x || x.t === 'wall') return null;
        if (x.t !== 'word') break;
        const step = same(want[k], at, 1);
        if (!step) return null;
        hit = { ...hit, from: hit.from === -1 ? x.from : hit.from, to: src[at + step - 1].to, words: hit.words + 1 };
        k++; at += step;
      }
      const key = `${k} ${at}`;
      if (dead.has(key)) return null;
      dead.add(key);
      const x = src[at] as Edge;
      for (const w of over(want, k, at, 1)) {
        let next = hit;
        if (w.n > 0) {
          // a heading's number may be selected with it; nothing else may stand at an end unread
          if (k + w.n === want.length && !exact(x.kind)) continue;
          if (hit.from === -1 && !exact(x.kind) && x.kind !== 'label') continue;
          if (exact(x.kind)) next = { ...hit, from: hit.from === -1 ? x.from : hit.from, to: x.to };
        }
        const found = go(k + w.n, w.s, next);
        if (found) return found;
      }
      return null;
    };
    return go(0, s, { from: -1, to: -1, a: s, b: s, words: 0 });
  };

  /** Whether the words around say that this is the place. */
  const confirmed = (words: number, l: number, r: number) => {
    if (!before.length && !after.length) return line !== null && words > 3;
    const has = (n: number, side: PdfWord[]) => side.length > 0 && n >= Math.min(2, side.length);
    if (words > 3) return has(l, before) || has(r, after);
    return l >= 4 || r >= 4 || ((!before.length || has(l, before)) && (!after.length || has(r, after)));
  };

  let best: Found[] = [], score = -1;
  const longest = 4 * p.text.length + 200;
  for (let s = 0; s < src.length; s++) {
    const x = src[s];
    if (x.t === 'word' ? !same(want[0], s, 1) : x.t !== 'open' || !(exact(x.kind) || (x.kind === 'label' && PRINTED_LABEL.test(want[0].raw)))) continue;
    const hit = whole(s);
    if (!hit || hit.to - hit.from > longest) continue;
    const l = around(before, hit.a - 1, -1), r = around(after, hit.b, 1);
    if (!confirmed(hit.words, l, r)) continue;
    if (l + r > score) { best = []; score = l + r; }
    if (l + r === score && !best.some((b) => b.from === hit.from && b.to === hit.to)) best.push(hit);
  }
  if (best.length > 1 && line !== null) {
    // equal in every word around: the paragraph SyncTeX names tells them apart, if it does
    const lines = source.split('\n');
    let a = Math.min(Math.max(line, 1), lines.length) - 1, b = a;
    while (a > 0 && lines[a - 1].trim()) a--;
    while (b + 1 < lines.length && lines[b + 1].trim()) b++;
    const lo = lines.slice(0, a).reduce((n, x) => n + x.length + 1, 0), hi = lo + lines.slice(a, b + 1).join('\n').length;
    best = best.filter((h) => h.from >= lo && h.to <= hi);
  }
  if (best.length !== 1) return null;
  const { from, to } = best[0];
  const stop = /[.,;:!?]$/.exec(p.text.trimEnd())?.[0];
  return { from, to: to + (stop && source[to] === stop ? 1 : 0) };
}
