/**
 * From a passage selected in the PDF to its place in the source, or to
 * nothing: a comment on the wrong sentence is worse than none. SyncTeX names
 * a line at best, and the PDF may be older than the text, so the words decide.
 * Every selected word has to stand in the source, in order and with no other
 * word between, except where the source holds something that prints as other
 * text: a formula, a citation, a reference, a macro. And the words around the
 * selection have to be there as well, on both sides: beside a sentence that was
 * deleted since, its twin in the same paragraph matches on one.
 */

/** Ends a page in a Passage: no character a font of the PDF can stand for. */
export const PAGE_END = '\u2029';

/** Selected text of the PDF, with what stands around it: lines end with "\n", pages with PAGE_END. */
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
/** The same where the selected words stand more than once, or not where SyncTeX
 *  says. A copy of the passage with as many equal words on both sides is still
 *  taken for it when its own place was edited since the PDF was made. */
const AROUND_TWIN = 40;
/** Steps to prove that notes beside a passage are switched off; the place is refused when they run out. */
const PROOF_STEPS = 60_000;
/** A selection longer than this is no passage to comment on. */
const MAX_WORDS = 2000;

/** Ligatures of a font that names none of its characters: their places in TeX's T1 encoding. */
const LIGATURES: Record<string, string> = { '\x1b': 'ff', '\x1c': 'fi', '\x1d': 'fl', '\x1e': 'ffi', '\x1f': 'ffl' };
const plain = (s: string) => s.replace(/[\x1b-\x1f]/g, (c) => LIGATURES[c]).normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').replace(/ı/g, 'i').replace(/ȷ/g, 'j').toLowerCase();
const digits = (s: string) => [...s.normalize('NFKD').replace(/[^\p{Nd}]/gu, '')].sort();
const isNumber = (w: string) => /^\p{N}+$/u.test(w);
/** A word that turns a claim round: it is never explained away. */
const NEGATION = /^(not|no|non|never|none|nor|neither|without|cannot|cant|dont|doesnt|didnt|isnt|arent|wasnt|werent|isn|aren|wasn|weren|don|doesn|didn|hardly|nicht|kein\p{L}{0,2}|nie|niemals|ohne|weder|noch|pas|ne|jamais|sans)$/u;

const ACCENT = '[\\u00a8\\u00b4\\u0060\\u02c6\\u02dc\\u02da\\u00b8\\u02c7\\u02d8\\u02d9\\u02db\\u02dd\\u00af]';
// a footnote's mark stands right before its first word
const PDF_WORD = new RegExp(`(?:^\\p{N}{1,2}(?=\\p{Lu}))|([\\p{L}\\p{N}\\p{M}\\x1b-\\x1f]+)(?:(?:[-\\u00ad\\u2010]\\s*\\n\\s*(?=[\\p{Ll}\\x1b-\\x1f])|\\n?${ACCENT}\\s*(?=\\p{L}))([\\p{L}\\p{N}\\p{M}\\x1b-\\x1f]+))?`, 'gmu');
/** Commands that print a letter, as `plain` reads it in the PDF. */
const LETTERS: Record<string, string> = { ss: 'ß', ae: 'æ', AE: 'Æ', oe: 'œ', OE: 'Œ', o: 'ø', O: 'Ø', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'i', j: 'j', dh: 'ð', DH: 'Ð', dj: 'đ', DJ: 'Đ', th: 'þ', TH: 'Þ', ng: 'ŋ', NG: 'Ŋ' };
const LETTER = `(?:${Object.keys(LETTERS).join('|')})(?![A-Za-z@])`;
/** What TeX skips behind a command: blanks and one line's end, no empty line. */
const SKIPPED = '[ \\t]*(?:\\n(?![ \\t]*\\n)[ \\t]*)?';
/** An accent named by a letter over one of its own: \c{c}, \v s, \H{\i}. */
const NAMED_ACCENT = `\\\\[cvHukdbrt](?![A-Za-z@])${SKIPPED}(?:\\{\\\\?\\p{L}\\}|\\\\[ij](?![A-Za-z@])|\\p{L})`;
const TEX_WORD = new RegExp(`(?:\\{${NAMED_ACCENT}\\}|${NAMED_ACCENT}|\\{\\\\${LETTER}${SKIPPED}\\}|\\\\${LETTER}(?:\\{\\}|${SKIPPED})|\\{?\\\\["'\`^~=.]\\{?\\\\?\\p{L}\\}?\\}?|\\\\-|[\\p{L}\\p{N}\\p{M}])+`, 'uy');
/** A word of the source without the commands in it. */
const texWord = (s: string) => plain(s.replace(/\\[cvHukdbrt](?![A-Za-z@])/g, '').replace(/\\([A-Za-z]+)/g, (all, name: string) => LETTERS[name] ?? all));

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
const TEXT = set('emph textbf textit texttt textsc textsf textrm textup textsl textnormal textmd text underline uline mbox hbox fbox date affiliation affil institute address keywords abstract enquote');
/** The same after a first argument that does not print. */
const TEXT_AFTER_FIRST = set('href textcolor colorbox parbox scalebox');
/** Headings and the like: a number or a name is printed before the text. */
const LABELLED = set('part chapter section subsection subsubsection paragraph subparagraph caption captionof item bibitem');
/** Commands that print nothing here, their arguments included. */
const SILENT = set('label nocite includegraphics index vspace hspace usepackage documentclass pagestyle thispagestyle setcounter addtocounter setlength addtolength graphicspath hypersetup phantomsection bibliographystyle color linelabel hypertarget cline cmidrule selectlanguage newtheorem captionsetup definecolor markboth markright addcontentsline pagenumbering');
/** Switches without an argument that print nothing. */
const SWITCH = set('centering raggedright raggedleft noindent indent par newline linebreak newpage clearpage cleardoublepage pagebreak small footnotesize scriptsize tiny normalsize large Large LARGE huge Huge bfseries itshape ttfamily sffamily rmfamily scshape slshape upshape mdseries normalfont em bf it tt sc rm quad qquad hfill vfill bigskip medskip smallskip hline toprule midrule bottomrule appendix sloppy fussy protect relax xspace allowbreak nobreak leavevmode begingroup endgroup displaystyle');
/** Text of another file stands here. */
const ELSEWHERE = set('maketitle input include subfile import bibliography printbibliography tableofcontents listoffigures listoftables');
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
      const w = m && texWord(m[0]);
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
      if (cmd === 'iffalse') {
        const branch = /\\(if(?!f(?![A-Za-z@]))[A-Za-z@]*|else|fi)(?![A-Za-z@])/g;
        branch.lastIndex = next;
        let depth = 0, m: RegExpExecArray | null;
        while ((m = branch.exec(source)) && m.index < end) {
          if (m[1] === 'fi' && depth-- === 0) break;
          if (m[1] === 'else' && depth === 0) break;
          if (m[1].startsWith('if') && m[1] !== 'ifthenelse') depth++;
        }
        i = m && m.index < end ? m.index + m[0].length : end;
        continue;
      }
      // only TeX knows which branch is printed
      if (/^(?:if(?!f$|thenelse$)[A-Za-z@]*|else|fi)$/.test(cmd)) { out.push({ t: 'wall', from: i, to: next }); i = next; continue; }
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
      const o: Open = { t: 'open', kind: /^(?:foot|side|margin)note(?:text)?$|^marginpar$|^thanks$/.test(cmd) ? 'note' : /^(?:sub)?title$|^author$/.test(cmd) ? 'float' : 'macro', at: 0, from: i, to, source: source.slice(i, to) };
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
      const args = groups(m.index + m[0].length, start);
      scan(m.index, after(m.index + m[0].length, args));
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
const GREEK = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma sigma tau upsilon phi chi psi omega'.split(' ');
/** A word of a formula as its source spells it. */
const spelled = (w: string) => w.replace(/[α-ω]/g, (c) => GREEK[c.charCodeAt(0) - 0x3b1]);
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
  // what follows a citation or a number that ends a sentence is not part of it
  if ((o.kind === 'cite' || o.kind === 'ref') && /[\])]?\.\s*\n|[\])]\.\s|\](?!\s*[[,;])/.test(text)) return false;
  switch (o.kind) {
    case 'float': return said.length === 0;
    case 'note': return said.every((x) => isNumber(x.w) || x.w.length === 1);
    // the box that ends a theorem may be read before the "Proof" beside it
    case 'label': return PRINTED_LABEL.test(o.source.startsWith('\\begin{proof') ? text.replace(/^\p{N}\s+(?=\p{L})/u, '') : text);
    case 'ref': return said.every((x) => isNumber(x.w) || x.w.length <= 2 || REFERENCE_WORDS.has(x.w));
    case 'cite': return said.every((x) => isNumber(x.w) || CITATION_WORDS.has(x.w) || capital(x) || /^\d{4}[a-z]$/.test(x.w));
    // Unknown to Aldine: its words show only as what it prints, never unseen.
    case 'macro': return inner.length === 0 || (said.length > 0 && !inner.some((w) => NEGATION.test(w)));
    default: {
      const letters = plain(o.source);
      if (!said.every((x) => /\p{N}/u.test(x.w) || x.w.length <= 2 || letters.includes(spelled(x.w)))) return false;
      const want = digits(o.source.replace(/\\(?:label|tag)\s*\{[^}]*\}/g, '')), got = digits(said.map((x) => x.raw).join(' '));
      if (o.kind === 'math') return want.join('') === got.join('');
      // a displayed formula has its number beside it
      for (const d of want) { const i = got.indexOf(d); if (i === -1) return false; got.splice(i, 1); }
      return true;
    }
  }
}

/** What stands elsewhere on the page than in the source: words on the two sides of its edge are no neighbours. */
const apart = (kind: Kind) => kind === 'float' || kind === 'note';

/**
 * The range of `source` that `p` was typeset from; null when the words, or
 * those around them, are not there, or fit more than one place. `lines`
 * (1-based) are those SyncTeX names, none when it named none: then the words
 * around the selection alone tell the place. Whole words only.
 */
export function findPassage(source: string, p: Passage, lines: readonly number[]): { from: number; to: number } | null {
  return search(source, p, lines);
}
function search(source: string, p: Passage, lines: readonly number[], trusting = false): { from: number; to: number } | null {
  const src = read(source);
  const at = find(source, src, p, lines, trusting);
  if (at) return at;
  const ends = (x: Passage) => [x.text.search(/\S/), x.text.trimEnd().length].join();
  for (const notes of [false, true]) {
    const bare = withoutFurniture(p, src, notes);
    const found = ends(bare) === ends(p) ? find(source, src, bare, lines, trusting) : null;
    if (found) return found;
  }
  return null;
}

/** `p` with blanks for the lines that interrupt the text on a page: its
 *  number, a header or footer other pages have too, and what `src` holds as
 *  footnotes and floats. `notes`: also what looks like a footnote of another
 *  file, to the end of the page. */
function withoutFurniture(p: Passage, src: Token[], notes: boolean): Passage {
  const text = p.before + p.text + p.after;
  const lines: { from: number; text: string; page: number; off: boolean }[] = [];
  let at = 0;
  text.split(PAGE_END).forEach((page, i) => { for (const l of page.split('\n')) { lines.push({ from: at, text: l, page: i, off: false }); at += l.length + 1; } });

  const bare = (l: string) => l.replace(/[\p{N}\s]/gu, '');
  const pages = Array.from({ length: lines[lines.length - 1].page + 1 }, (_, i) => lines.filter((l) => l.page === i && l.text.trim()));
  const edges = pages.map((page) => [...new Set([page[0], page[page.length - 1]])].filter(Boolean)), seen = new Map<string, number>();
  for (const e of edges) for (const l of new Set(e.map((x) => bare(x.text)))) seen.set(l, (seen.get(l) ?? 0) + 1);
  for (const l of edges.flat()) if (/^\s*(?:\p{N}{1,4}|[ivxl]{1,6})\s*$/u.test(l.text) || (bare(l.text) && seen.get(bare(l.text))! > 1)) l.off = true;

  const words = pdfWords(text), places = new Map<string, number[]>(), theirs = new Set<number>();
  words.forEach((x, i) => { const list = places.get(x.w); if (list) list.push(i); else places.set(x.w, [i]); });
  src.forEach((o, i) => {
    if (o.t !== 'open' || !apart(o.kind)) return;
    for (let s = i + 1; s < o.at; s++) {
      if (src[s].t !== 'word' || src[s - 1].t === 'word') continue;
      // the longest run of the page that reads like what stands here
      let run = 0, start = -1;
      for (const k of places.get((src[s] as { w: string }).w) ?? []) {
        let n = 0;
        while (s + n < o.at && k + n < words.length && src[s + n].t === 'word' && (src[s + n] as { w: string }).w === words[k + n].w) n++;
        if (n > run) { run = n; start = k; }
      }
      if (run >= 3 || (run === 2 && s + run === o.at)) for (let n = 0; n < run; n++) theirs.add(start + n);
    }
  });
  // a word divided at a line's end counts for both lines
  for (let i = 0, k = 0; i < lines.length; i++) {
    const { from } = lines[i], end = from + lines[i].text.length;
    while (k < words.length && words[k].to <= from) k++;
    let all = 0, own = 0;
    for (let j = k; j < words.length && words[j].from < end; j++) { all++; if (theirs.has(j)) own++; }
    if (own * 2 > all) lines[i].off = true;
  }
  if (notes) {
    for (const page of pages) {
      const first = page.findIndex((l) => /^(?:\p{N}{1,2}|[*†‡§¶])\p{L}/u.test(l.text));
      if (first > 0) for (const l of page.slice(first)) l.off = true;
    }
  }
  let out = '';
  for (const l of lines) out += (l.off ? ' '.repeat(l.text.length) : l.text) + text.slice(l.from + l.text.length, l.from + l.text.length + 1);
  const a = p.before.length, b = a + p.text.length;
  return { before: out.slice(0, a), text: out.slice(a, b), after: out.slice(b) };
}

/** `trusting`: any command that is given words may have printed none of them. Tells why a place was refused, never a place. */
function find(source: string, src: Token[], p: Passage, lines: readonly number[], trusting = false): { from: number; to: number } | null {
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
  const beside = (n: number) => ({ before: all.slice(Math.max(0, first - n), first).reverse(), after: all.slice(last + 1, last + 1 + n) });
  const close = beside(AROUND), wide = beside(AROUND_TWIN + MOST.display);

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
  const proofs = new Map<string, boolean>();
  /** Steps left for all proofs: each reads past the notes beside it, so a long run of commands would take seconds. */
  let proving = PROOF_STEPS;
  /** Whether the command from `i` to `j` printed nothing of the words it is
   *  given (a note that is switched off), `g` being the word of the PDF behind
   *  the place: what stands on its two sides follows each other in the PDF, and
   *  its words are not between. Other notes there may be off as well. */
  const silent = (i: number, j: number, g: number, held: string[]): boolean => {
    if (trusting) return true;
    if (held.some((w) => NEGATION.test(w))) return false;
    const key = `${i} ${g}`, known = proofs.get(key);
    if (known !== undefined) return known;
    if (proving <= 0) return false;
    const l = around(all.slice(Math.max(0, g - AROUND), g).reverse(), i - 1, -1, g, undefined, true), r = around(all.slice(g, g + AROUND), j + 1, 1, g, undefined, true);
    const proven = proving > 0 && l >= 3 && r >= 3 && l + r >= 8 && !held.every((w, n) => all[g + n]?.w === w);
    proofs.set(key, proven);
    return proven;
  };
  /** The ways past what stands at `s`: into it, or over it as `n` words of `words` from `k`.
   *  `g`: see silent; `off`: notes with words are taken to be switched off. */
  const over = (words: PdfWord[], k: number, s: number, dir: 1 | -1, g: number, off = false): { n: number; s: number }[] => {
    const x = src[s];
    if (x.t === 'word' || x.t === 'wall') return [];
    if (x.t !== (dir === 1 ? 'open' : 'close')) return apart(x.kind) ? [] : [{ n: 0, s: s + dir }];
    const o = (dir === 1 ? x : src[x.at]) as Open;
    const held = inner(Math.min(s, x.at), Math.max(s, x.at)), ways = held.length && !apart(o.kind) ? [{ n: 0, s: s + dir }] : [];
    for (let n = 0; n <= MOST[o.kind] && k + n <= words.length; n++) {
      const said = words.slice(k, k + n);
      if (printed(o, dir === 1 ? said : said.reverse(), held)) ways.push({ n, s: x.at + dir });
    }
    if (o.kind === 'macro' && held.length && (off ? !held.some((w) => NEGATION.test(w)) : silent(Math.min(s, x.at), Math.max(s, x.at), g, held))) ways.push({ n: 0, s: x.at + dir });
    return ways;
  };

  /** How many of `words` stand from `s` on until `enough` of them are read, or
   *  they or the text there end; -1 when one speaks against the place before that.
   *  `gap`: the word of the PDF behind the place they are read from. */
  const around = (words: PdfWord[], s: number, dir: 1 | -1, gap: number, enough?: number, off = false): number => {
    const end = Math.min(words.length, enough ?? words.length);
    const seen = new Set<string>();
    let best = -1;
    const go = (k: number, at: number, n: number): void => {
      if (off && proving-- <= 0) return;
      for (;;) {
        const x = src[at];
        if (k >= end || !x || x.t === 'wall') { best = Math.max(best, n); return; }
        if (x.t !== 'word') break;
        const step = same(words[k], at, dir);
        if (!step) return;
        k++; n++; at += dir * step;
      }
      const x = src[at] as Edge & { t: 'open' | 'close' };
      if (apart(x.kind) && x.t === (dir === 1 ? 'close' : 'open')) { best = Math.max(best, n); return; }
      // the few words compared end inside what stands here; the wide check has to read on behind it
      if (enough === undefined && n >= 6 && x.t === (dir === 1 ? 'open' : 'close') && k + MOST[x.kind] >= words.length) { best = Math.max(best, n); return; }
      const key = `${k} ${at} ${n}`;
      if (seen.has(key)) return;
      seen.add(key);
      for (const w of over(words, k, at, dir, gap + dir * k, off)) go(k + w.n, w.s, n);
    };
    go(0, s, 0);
    return best;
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
      for (const w of over(want, k, at, 1, first + k)) {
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

  // the paragraphs SyncTeX names; it gives one the line of its end, the empty one behind it
  const text = source.split('\n'), starts = [0];
  for (const l of text) starts.push(starts[starts.length - 1] + l.length + 1);
  const named = lines.map((line) => {
    let a = Math.min(Math.max(line, 1), text.length) - 1;
    while (a > 0 && !text[a].trim()) a--;
    let b = a;
    while (a > 0 && text[a - 1].trim()) a--;
    while (b + 1 < text.length && text[b + 1].trim()) b++;
    return { lo: starts[a], hi: starts[b + 1], title: text.slice(a, b + 1).some((l) => l.includes('\\maketitle')) };
  });
  const body = source.indexOf('\\begin{document}');
  const inTitle = (h: Found) => h.to <= body && named.some((n) => n.title);
  const hinted = (h: Found) => inTitle(h) || named.some((n) => h.from >= n.lo && h.to <= n.hi);

  /** Whether the words around say that this is the place: none of them speaks against it, and enough for it. */
  const confirmed = (h: Found, near: boolean) => {
    const l = around(close.before, h.a - 1, -1, first), r = around(close.after, h.b, 1, last + 1);
    return l >= 0 && r >= 0 && (l + r >= 8 || (near && (h.words > 3 || l + r >= 2 || inTitle(h))));
  };

  const hits: { h: Found; near: boolean }[] = [], places = new Set<string>();
  const longest = 4 * p.text.length + 200;
  for (let s = 0; s < src.length; s++) {
    const x = src[s];
    if (x.t === 'word' ? !same(want[0], s, 1) : x.t !== 'open' || !(exact(x.kind) || (x.kind === 'label' && PRINTED_LABEL.test(want[0].raw)))) continue;
    const h = whole(s);
    if (!h || h.to - h.from > longest) continue;
    places.add(`${h.from} ${h.to}`);
    const near = hinted(h);
    if (confirmed(h, near) && !hits.some((o) => o.h.from === h.from && o.h.to === h.to)) hits.push({ h, near });
  }
  const fit = hits.length > 1 ? hits.filter((x) => x.near) : hits;
  if (fit.length !== 1) return null;
  const { from, to, a, b } = fit[0].h;
  // a copy of the sentence, or of all its neighbours too: words that differ stand further away
  const doubtful = places.size > 1 || (lines.length > 0 && !fit[0].near);
  if (doubtful && (around(wide.before, a - 1, -1, first, AROUND_TWIN) < 0 || around(wide.after, b, 1, last + 1, AROUND_TWIN) < 0)) return null;
  const stop = /[.,;:!?]$/.exec(p.text.trimEnd())?.[0];
  return { from, to: to + (stop && source[to] === stop ? 1 : 0) };
}

/** A line of a file SyncTeX names for a spot of the PDF; `file` null when that is none of the project's. */
export interface Spot { file: string | null; line: number }

/** Where a passage stands; or, when that is not certain, the file and line to look at, if any. */
export type Placed = { file: string; from: number; to: number; lines: number[] } | { file: null; near: Spot | null; /** Only a note or a command whose words are not in the PDF speaks against a place. */ hidden?: true };

/**
 * The place of `p` in the project. `start` is what SyncTeX names for the
 * selection's first spot, `inside` for spots in the middle of its lines. At a
 * line's start SyncTeX names what TeX read when the paragraph ended: the next
 * file, when the paragraph was the last of its own. So the lines' middles
 * decide, and where they disagree the text has to fit in one file only.
 * `open` is searched when SyncTeX names nothing at all.
 */
export async function placePassage(p: Passage, start: Spot | null, inside: readonly (Spot | null)[], open: string | null, textOf: (file: string) => Promise<string | null>): Promise<Placed> {
  const told = inside.filter((x) => x !== null), spots = told.length ? told : start ? [start] : [];
  const files = [...new Set(spots.map((x) => x.file))];
  const tex = (spots.length ? files : [open]).filter((f): f is string => !!f && /\.(tex|ltx)$/i.test(f));
  const found: Placed[] = [];
  let hidden = false;
  for (const file of tex) {
    const text = await textOf(file), lines = spots.filter((x) => x.file === file && x.line > 0).map((x) => x.line);
    const at = text === null ? null : findPassage(text, p, lines);
    if (at) found.push({ file, ...at, lines });
    else if (text !== null && search(text, p, lines, true)) hidden = true;
  }
  if (found.length === 1) return found[0];
  return { file: null, near: files.length === 1 && files[0] && spots[0].line > 0 ? spots[0] : null, ...(hidden && !found.length ? { hidden } : {}) };
}
