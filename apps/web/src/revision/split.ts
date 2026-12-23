/**
 * A first guess at the points in reviewers' text as it was pasted, and the
 * corrections a person makes to it. Pure: the dialog holds the state.
 *
 * Every letter and digit of the paste is in exactly one place of the result,
 * a block's text or a group's `raw`, in the order it was pasted; only line
 * ends, quote marks at every line (`> `) and ruled lines (`-----`) at a
 * block's start or end are not kept. A guess that is wrong is therefore visible, never a loss.
 */

import { asksAtAll, MAIL_HEAD, requests } from './asks';
import { isBlank, markerOf, normalizeNewlines, plain, splitSpots, wrapWidth, type Marker, type Style } from './text';

export { markerOf, normalizeNewlines, splitSpots, wrapWidth };

/** point: needs an answer. text: goes into the letter without one. heading:
 *  "Minor comments". skip: stays out of the letter, but on screen. */
export type BlockKind = 'point' | 'text' | 'heading' | 'skip';

export interface Block {
  key: number;
  kind: BlockKind;
  text: string;
  /** What stood between this block and the one before it, for merging them again. */
  sep: string;
  /** The number a person gave the point; without one, or while the field is empty, pointIds chooses. */
  id?: string;
  /** Where on its pasted line the block begins, when it was cut out of one: how much of the line was full. */
  col?: number;
  /** Cut off the block above, whose number it shares: R1.3b. */
  part?: true;
  /** A person said what this is, so nothing asks them again. */
  seen?: true;
}

export interface Group {
  key: number;
  /** "Reviewer 1", as the letter's heading. */
  name: string;
  /** The words of the paste the name was taken from ("Reviewer #1:"), '' when it was guessed. */
  raw: string;
  blocks: Block[];
}

let nextKey = 1;
const newKey = () => nextKey++;

// ---------------------------------------------------------------------------
// Reading lines
// ---------------------------------------------------------------------------

/** Without the Markdown and ruled decoration around a heading. */
const bare = (line: string) => plain(line).trim().replace(/^[*#=_~\-–—\s]+/, '').replace(/[*#=_~\-–—\s]+$/, '').trim();
const isRule = (line: string) => /^\s*[-=_*~#–—]{3,}\s*$/.test(line);

const REVIEWER_WORD = '(?:reviewer|referee)(?:\'s)?\\s+(?:report|comments)|reviewers?|referees?|review|report|gutachter(?:in)?|gutachten|rapporteur|relecteur|évaluateur|réviseur|revisore?|revisor|árbitro|evaluador|recensent|recenzent|granskare|рецензент|审稿人|审阅人|審稿人|審查人|评审|査読者|評価者|심사위원';
const EDITOR_WORD = "(?:(?:associate|assistant|handling|academic|senior|guest|managing|section|area|deciding|reviewing)\\s+)?editor(?:-in-chief| in chief)?|ae|meta-?review(?:er)?|area chair|herausgeber(?:in)?|éditeur|redakteur(?:in)?";
const COMMENTS_TO = "(?:'s)?\\s*(?:comments?|report|review|evaluation|remarks?|feedback)?(?:\\s*(?:to|for)\\s+(?:the\\s+)?authors?)?\\s*(?:\\([^()]{0,160}\\)|\\[[^\\[\\]]{0,160}\\])?";
const NUMBER = '\\d{1,2}|[A-Z]|one|two|three|four|five|I{1,3}|IV|V';
const LEAD = '^(?:(?:comments?|remarks?|report|review)\\s+(?:from|of|by)\\s+)?(?:the\\s+)?';
const NUMBERED_REVIEWER = new RegExp(`${LEAD}(${REVIEWER_WORD})\\s*(?:[#:№]|no\\.?|nr\\.?|number)?\\s*(${NUMBER})(?![\\p{L}\\p{N}])(${COMMENTS_TO})\\s*([:.\\-–—]*)\\s*(.*)$`, 'iu');
const PLAIN_HEADER = new RegExp(`${LEAD}(${REVIEWER_WORD}|${EDITOR_WORD})(${COMMENTS_TO})\\s*([:.\\-–—]*)$`, 'iu');
const EDITOR_INLINE = new RegExp(`${LEAD}(${EDITOR_WORD})(${COMMENTS_TO})\\s*[:]\\s*(\\S.*)$`, 'iu');
const ORDINALS = ['first|1st|erster?|premier|primer', 'second|2nd|zweiter?|deuxième|segundo', 'third|3rd|dritter?|troisième|tercer', 'fourth|4th|vierter?|quatrième|cuarto', 'fifth|5th|fünfter?|cinquième|quinto'];
const ORDINAL_REVIEWER = new RegExp(`${LEAD}(${ORDINALS.join('|')})\\s+(${REVIEWER_WORD})(${COMMENTS_TO})\\s*([:.\\-–—]*)\\s*(.*)$`, 'iu');
/** "(Comments to the Author)" is part of a heading. Anything else in those brackets a reviewer or editor wrote. */
const FORM_NOTE = /^[([]\s*(?:(?:comments?|remarks?|report|review|evaluation|feedback|required|optional)\s*)?(?:(?:to|for)\s+(?:the\s+)?(?:authors?|editors?))?\s*[)\]]$/i;
const SHORT_REVIEWER = /^(?:R|Rev\.?)\s?#?(\d{1,2})\s*[:.\-–—]*$/i;
const IS_TITLE = new RegExp(`^(?:the\\s+)?(?:${EDITOR_WORD})$`, 'iu');
const IS_REVIEWER_WORD = new RegExp(`^(?:${REVIEWER_WORD})$`, 'iu');

/** `raw`, `note` and `rest` are the line, in that order: its name, a remark in brackets, what follows. */
interface Header { name: string; raw: string; note: string; rest: string }
const cap = (s: string) => s[0].toUpperCase() + s.slice(1).toLowerCase();
const editorName = (word: string) => (/^ae$/i.test(word) ? 'Associate editor' : cap(word));

/** The line cut where `rest` (from its normalised form) starts, so the words kept are the pasted ones. */
function header(line: string, name: string, about: string, rest: string): Header {
  let raw = line.trim();
  let tail = '';
  if (rest) {
    const at = line.indexOf(rest.slice(0, 12), 1);
    if (at < 0) return { name, raw: '', note: '', rest: raw };
    raw = line.slice(0, at).trim();
    tail = line.slice(at).trim();
  }
  const bracket = /[([][^()[\]]*[)\]]\s*$/.exec(about)?.[0].trim();
  const at = bracket && !FORM_NOTE.test(bracket) ? raw.search(/[(（[［]/) : -1;
  if (at < 1) return { name, raw, note: '', rest: tail };
  // The colon after the brackets belongs to the name.
  const note = /^(.*[)）\]］])(.*)$/.exec(raw.slice(at));
  return note ? { name, raw: raw.slice(0, at).trim(), note: note[1], rest: tail } : { name, raw, note: '', rest: tail };
}

/** "Reviewer #2 (Comments to the Author): The paper…" → its name and what follows it on the line. */
function reviewerHeader(line: string): Header | null {
  const text = bare(line);
  if (!text) return null;
  let m = NUMBERED_REVIEWER.exec(text);
  if (m) {
    const [, word, n, about, mark, rest] = m;
    // Without a mark, words after the number make a sentence: "Reviewer 1 is right".
    if (rest && !mark) return null;
    if (/^(?:[a-z]|one)$/.test(n)) return null;
    // "review" and "report" name a reviewer only as "Review 2".
    if (/^(?:review|report)$/i.test(word) && !/^\d/.test(n)) return null;
    const latin = /^\p{Script=Latin}/u.test(word);
    const name = latin ? `${cap(word.replace(/^(reviewer|referee)(?:s$|(?:'s)?\s.*)/i, '$1'))} ${/^(?:one|two|three|four|five)$/i.test(n) ? cap(n) : n}` : `${word} ${n}`;
    return header(line, name, about, rest);
  }
  m = ORDINAL_REVIEWER.exec(text);
  if (m) {
    const [, which, word, about, mark, rest] = m;
    if ((rest && !mark) || /^(?:reviewers|referees)$/i.test(word)) return null;
    const n = ORDINALS.findIndex((o) => new RegExp(`^(?:${o})$`, 'iu').test(which)) + 1;
    return header(line, `${cap(word)} ${n}`, about, rest);
  }
  m = SHORT_REVIEWER.exec(text);
  if (m) return header(line, `Reviewer ${m[1]}`, '', '');
  m = PLAIN_HEADER.exec(text);
  if (m) {
    const word = m[1];
    if (/^(?:reviews?|reports?|reviewers|referees)$/i.test(word)) return null;
    return header(line, IS_REVIEWER_WORD.test(word) ? cap(word) : editorName(word), m[2], '');
  }
  m = EDITOR_INLINE.exec(text);
  return m ? header(line, editorName(m[1]), m[2], m[3]) : null;
}

const HEADING = new RegExp('^(?:(?:general|specific|major|minor|main|detailed|additional|other|further|technical|editorial|overall|essential|mandatory|optional|language|presentation|scientific|key)\\s+)?'
  + '(?:comments?|points?|issues?|concerns?|remarks?|questions?|suggestions?|corrections?|revisions?|changes|assessment|evaluation|recommendations?|strengths?(?:\\s+and\\s+weaknesses?)?|weaknesses?|typos?|typographical errors|summary|limitations?|major|minor|general|specific|overview|kommentare|anmerkungen|hauptpunkte|zusammenfassung)'
  + '(?:\\s+(?:to|for)\\s+(?:the\\s+)?(?:authors?|editors?))?\\s*(?:\\([^()]{0,60}\\))?\\s*[:.]?$', 'i');
/** Sections that describe the paper: nothing in them asks for an answer. */
const DESCRIPTIVE = /^(?:(?:paper|general|brief)\s+)?(?:summary|strengths?|overview|recommendation|overall (?:assessment|evaluation|recommendation)|zusammenfassung)\b(?!\s+and\s+weak)/i;
const COURTESY = /^(?:dear\b|sincerely|best regards|kind regards|with (?:best|kind) regards|yours\b|sehr geehrte|mit freundlichen|cher|chère|estimad)/i;

/** A letter's closing line. What follows it is a name, a title and the mail's footer. */
const CLOSING = /^(?:(?:yours\s+)?(?:sincerely|faithfully|truly)(?:\s+yours)?|(?:with\s+)?(?:(?:my|our)\s+)?(?:best|kind|kindest|warm)(?:\s+(?:and\s+)?(?:best|kind|warm))?\s+(?:regards|wishes)|regards|mit\s+(?:freundlichen|besten|herzlichen)\s+grüßen|(?:freundliche|beste|viele)\s+grüße|cordialement|bien\s+cordialement|atentamente|cordiali\s+saluti|distinti\s+saluti)\s*[,.!]?$/i;

/** Ends in the middle of a phrase: the number on the next line belongs to it ("see Fig." / "3."). */
const OPEN_ENDED = /(?:\b(?:(?:figs?|eqs?|eqn|tab|secs?|refs?|pp?|no|vol)\.?|figures?|equations?|tables?|sections?|references?|lines?|pages?|chapter|appendix|step|version|and|or|of|in|to|the|is|are|was|with|from|than|by|at|see|about)|[,(\-–—=<>])$/i;

/** `> ` before every line is the mail program's, not the reviewer's. */
function unquote(lines: string[]): string[] {
  const full = lines.filter((l) => l.trim());
  return full.length > 1 && full.every((l) => /^\s*>/.test(l)) ? lines.map((l) => l.replace(/^\s*>\s?/, '')) : lines;
}

// ---------------------------------------------------------------------------
// Splitting
// ---------------------------------------------------------------------------

const linesOf = (pasted: string) => unquote(normalizeNewlines(pasted).split('\n')).map((l) => l.trimEnd());
/** wrapWidth of the paste as the blocks hold it. */
export const pastedWidth = (pasted: string): number => wrapWidth(linesOf(pasted).join('\n'));

/** The mail program's or the journal system's own lines at the end of a part. */
const FOOTER = /\b(?:do not|don't|cannot|no) reply\b|\bunsubscribe\b|\bintended (?:recipient|only|solely)\b|\b(?:e-?mail|message) (?:was|is|has been) (?:sent|generated|created|confidential|automat\w+)|\bautomat(?:ed|ic|ically generated) (?:e-?mail|message|notification)|\bbefore printing\b|\bprivacy (?:policy|notice)\b|\ball rights reserved\b|\bdiese (?:e-?mail|nachricht) wurde\b/i;
/** Where the footer starts, or the number of lines. A paragraph that also asks for something is none. */
function footerStart(lines: string[], width: number): number {
  let end = lines.length;
  for (;;) {
    while (end > 0 && (isBlank(lines[end - 1]) || isRule(lines[end - 1]))) end--;
    let from = end;
    while (from > 0 && !isBlank(lines[from - 1]) && !isRule(lines[from - 1])) from--;
    const para = lines.slice(from, end);
    if (!para.length || markerOf(para[0]) || !FOOTER.test(para.join(' ')) || requests(para.join('\n'), width).some((r) => r.asks)) break;
    end = from;
  }
  return lines.slice(end).every((l) => isBlank(l) || isRule(l)) ? lines.length : end;
}

/** The pasted text as groups of blocks; an empty paste is []. */
export function splitReviews(pasted: string): Group[] {
  const lines = linesOf(pasted);
  const width = wrapWidth(lines.join('\n'));
  interface Part { name: string; raw: string; note: string; lines: string[]; closing: string[] | null }
  const part = (h: Header | null): Part => ({ name: h?.name ?? '', raw: h?.raw ?? '', note: h?.note ?? '', lines: h?.rest ? [h.rest] : [], closing: null });
  const parts: Part[] = [part(null)];
  lines.forEach((line, i) => {
    const now = parts[parts.length - 1];
    // A name in the middle of a wrapped sentence is no heading.
    const prev = lines[i - 1] ?? '';
    const inside = !!prev.trim() && !isRule(prev) && width > 0 && prev.length >= width * 0.8 && !/[.!?:;)"”]$/.test(prev);
    const h = inside ? null : reviewerHeader(line);
    // Under a closing line "Associate Editor" is the title of who signed, unless a list or a heading starts below it.
    const next = lines.slice(i + 1).find((l) => !isBlank(l) && !isRule(l)) ?? '';
    const title = !!now.closing && !!h && !h.rest && IS_TITLE.test(plain(line).trim()) && !(isBlank(prev) && (markerOf(next) || HEADING.test(bare(next))));
    if (h && !title) { parts.push(part(h)); return; }
    if (!now.closing && CLOSING.test(line.trim())) now.closing = [];
    (now.closing ?? now.lines).push(line);
  });
  for (const p of parts) {
    // Points under it: a sign-off in the middle of what was pasted.
    if (p.closing && (numberedStarts(p.closing, width, 0).starts.length || p.closing.some((_l, i) => isHeading(p.closing!, i)))) { p.lines.push(...p.closing); p.closing = null; }
  }
  const named = parts.length > 1;
  const groups: Group[] = [];
  for (const p of parts) {
    const foot = footerStart(p.lines, width);
    const blocks: Block[] = [];
    const push = pusher(blocks);
    if (p.note) push('text', [p.note]);
    splitPart(p.lines.slice(0, foot), width, named && !p.name, push);
    push('skip', p.lines.slice(foot));
    if (p.closing) pushText(p.closing, width, push);
    if (!blocks.length && !p.raw) continue;
    groups.push({ key: newKey(), name: p.name || (named ? 'Editor' : 'Reviewer 1'), raw: p.raw, blocks });
  }
  return groups;
}

/** Ruled lines around a block separate it from others; those inside it are its own. */
function trimRules(body: string[]): string {
  const own = (l: string) => !isBlank(l) && !isRule(l);
  const first = body.findIndex(own);
  if (first < 0) return '';
  let end = body.length;
  while (end > first && !own(body[end - 1])) end--;
  return body.slice(first, end).join('\n').trimEnd();
}

type Push = (kind: BlockKind, body: string[], more?: Pick<Block, 'sep' | 'col'>) => void;
const pusher = (blocks: Block[]): Push => (kind, body, more) => {
  const text = trimRules(body);
  if (text) blocks.push({ key: newKey(), kind, text, sep: '\n\n', ...more });
};

/** Column of `at` on its line in `text`, whose first line begins at `col`. */
const columnAt = (text: string, at: number, col = 0) => { const nl = text.lastIndexOf('\n', at - 1); return nl < 0 ? at + col : at - nl - 1; };

/**
 * Text that needs no answer, such as a greeting or an editor's letter, except
 * the requests in it: each is a point, with the sentence that leads to it.
 * One point too many is a click, one that was overlooked is a lost request.
 */
function pushText(lines: string[], width: number, push: Push): void {
  const paras: Array<[number, number]> = [];
  const whole = !width && !lines.slice(lines.findIndex((l) => !isBlank(l)), lines.length).join('\n').trimEnd().includes('\n\n');
  for (let i = 0; i < lines.length; i++) {
    if (isBlank(lines[i])) continue;
    const from = i;
    if (!whole) while (i + 1 < lines.length && !isBlank(lines[i + 1])) i++;
    paras.push([from, i + 1]);
  }
  let quiet = 0;
  for (const [from, to] of paras) {
    const text = lines.slice(from, to).join('\n');
    if (MAIL_HEAD.test(text)) continue;
    const found = requests(text, width, true);
    const first = found.findIndex((r) => r.asks);
    if (first < 0) continue;
    push('text', lines.slice(quiet, from));
    found.forEach((r, k) => {
      const piece = text.slice(r.from, found[k + 1]?.from);
      const before = text.slice(0, r.from);
      push(r.asks ? 'point' : 'text', piece.trimEnd().split('\n'), k ? { sep: /\s*$/.exec(before)![0], col: columnAt(text, r.from) } : undefined);
    });
    quiet = to;
  }
  push('text', lines.slice(quiet));
}

/** A reviewer's last words that wish and judge, and name nothing to change. */
const FAREWELL = /^(?:good luck\b|(?:my )?congratulations\b)|^(?:(?:overall|in (?:sum|short|conclusion)|to conclude|finally|otherwise|again)[,:]?\s+)?(?:i|we)\s+(?:(?:very much |really |sincerely )?(?:look forward to|am looking forward to|are looking forward to|congratulate|thank|wish)\b|(?:hope|trust|doubt)\b[^.]*\b(?:these comments|my comments|this review|helpful|useful|another round|next version|revised version|see (?:it|this|the paper) (?:published|in print))\b)/i;
/** A conference form's own fields, with their answer on the line. */
const FORM_FIELD = /^(?:(?:paper |brief )?summary|strengths?|rating|(?:overall )?score|confidence|soundness|presentation|recommendation|decision|overall (?:recommendation|evaluation|assessment))\s*:\s*\S/i;
const FAULT = /\b(?:not|no|never|un\w+|missing|lack\w*|wrong|error|but the|however|weak|fail\w*|too)\b|\?/i;

function splitPart(lines: string[], width: number, preamble: boolean, push: Push): void {
  const headings = new Set(lines.map((_l, i) => i).filter((i) => isHeading(lines, i)));
  // Where the points are numbered under headings, what stands above the first
  // heading introduces them.
  const firstHeading = Math.min(...headings, lines.length);
  const intro = headings.size > 0 && numberedStarts(lines.slice(firstHeading), width, 0).starts.length > 0;
  let section: string[] = [];
  let descriptive = false;
  /** Numbering may run on from "Major" into "Minor". */
  let last = 0;
  let seen = false;
  const flush = () => {
    last = splitSection(section, width, preamble || (intro && !seen), descriptive, last, push);
    section = [];
  };
  lines.forEach((line, i) => {
    if (!headings.has(i)) { section.push(line); return; }
    flush();
    seen = true;
    push('heading', [line]);
    descriptive = DESCRIPTIVE.test(bare(line));
  });
  flush();
}

function isHeading(lines: string[], i: number): boolean {
  const text = bare(lines[i]);
  if (!text || text.length > 70 || markerOf(lines[i])) return false;
  const prevBlank = i === 0 || isBlank(lines[i - 1]) || isRule(lines[i - 1]);
  if (HEADING.test(text)) return prevBlank || /:$/.test(text) || /^\s*[*#=]/.test(lines[i]);
  // In another language: a short line of its own before a list starts.
  if (!prevBlank || /[.!?,;。！？]$/.test(text) || COURTESY.test(text)) return false;
  if (i + 1 < lines.length && !isBlank(lines[i + 1]) && !isRule(lines[i + 1])) return false;
  const next = lines.slice(i + 1).find((l) => !isBlank(l) && !isRule(l));
  const m = next ? markerOf(next) : null;
  return !!m && m.style !== 'bullet' && m.n === 1;
}

function splitSection(lines: string[], width: number, preamble: boolean, descriptive: boolean, before: number, push: Push): number {
  if (lines.every(isBlank)) return before;
  if (!descriptive) {
    const numbered = numberedStarts(lines, width, before);
    if (numbered.starts.length) { cut(lines, numbered.starts, width, push); return numbered.last; }
  }
  if (descriptive) { push('text', lines); return before; }
  if (preamble) { pushText(lines, width, push); return before; }
  const bullets = bulletStarts(lines);
  if (bullets.length) { cut(lines, bullets, width, push); return before; }
  const paras = paragraphs(lines, width);
  const asks = (para: string[]) => requests(para.join('\n'), width).some((r) => r.asks);
  paras.forEach((para, i) => {
    const text = para.join(' ');
    if (COURTESY.test(text.trim())) pushText(para, width, push);
    else {
      const kind = FORM_FIELD.test(text.trim()) || (i === paras.length - 1 && i > 0 && FAREWELL.test(text.trim()));
      push(kind && !FAULT.test(text) && !asks(para) ? 'text' : 'point', para);
    }
  });
  return before;
}

/** Blocks from each start to the next; what is before the first is text without a number. */
function cut(lines: string[], starts: number[], width: number, push: Push): void {
  pushText(lines.slice(0, starts[0]), width, push);
  starts.forEach((s, k) => push('point', lines.slice(s, starts[k + 1])));
}

function numberedStarts(lines: string[], width: number, before: number): { starts: number[]; last: number } {
  const marks = lines.map((l) => markerOf(l));
  const continues = (i: number) => {
    const prev = lines[i - 1];
    if (i === 0 || isBlank(prev) || isRule(prev)) return false;
    if (OPEN_ENDED.test(prev.trim())) return true;
    return width > 0 && prev.length >= width * 0.8 && !/[.!?:;)\]"'”’»]$/.test(prev);
  };
  const run = (style: Style): { starts: number[]; last: number } => {
    const several = marks.filter((x) => x?.style === style).length > 1;
    const starts: number[] = [];
    let last = before;
    let indent = 0;
    let major = '';
    for (let i = 0; i < lines.length; i++) {
      const m = marks[i];
      if (!m || m.style !== style || continues(i)) continue;
      if (starts.length && m.indent > indent + 3) continue;
      const afterBlank = i === 0 || isBlank(lines[i - 1]) || isRule(lines[i - 1]);
      const group = m.label.includes('.') ? m.label.split('.')[0] : '';
      const first = !starts.length;
      const expected = m.n === last + 1 || (m.n === 1 && (afterBlank || first || group !== major)) || (afterBlank && m.n > last && m.n <= last + 5);
      if (!expected) continue;
      // A lone number that is not the first of a list is part of a sentence.
      if (first && m.n !== 1 && m.n !== before + 1 && !(afterBlank && several)) continue;
      if (first) indent = m.indent;
      starts.push(i);
      last = m.n;
      major = group;
    }
    return { starts, last };
  };
  const styles = [...new Set(marks.filter((m): m is Marker => !!m && m.style !== 'bullet').map((m) => m.style))];
  // The style that opens the section is the list; the others are lists inside its items.
  let best: { starts: number[]; last: number } = { starts: [], last: before };
  for (const style of styles) {
    const r = run(style);
    if (!r.starts.length || (style === 'letter' && r.starts.length < 2)) continue;
    if (!best.starts.length || r.starts[0] < best.starts[0]) best = r;
  }
  return best;
}

function bulletStarts(lines: string[]): number[] {
  const at = lines.map((l, i) => ({ i, m: markerOf(l) })).filter((x) => x.m?.style === 'bullet');
  if (!at.length) return [];
  const indent = Math.min(...at.map((x) => x.m!.indent));
  const starts = at.filter((x) => x.m!.indent <= indent + 1).map((x) => x.i);
  // Paragraphs of their own between or after the bullets: the bullets are lists inside those.
  let loose = 0;
  for (let i = starts[0] + 1; i < lines.length; i++) {
    if (!isBlank(lines[i]) && isBlank(lines[i - 1]) && markerOf(lines[i])?.style !== 'bullet' && !/^\s{2,}/.test(lines[i])) loose++;
  }
  return loose >= 2 ? [] : starts;
}

function paragraphs(lines: string[], width: number): string[][] {
  const first = lines.findIndex((l) => !isBlank(l));
  const lastFull = lines.length - 1 - [...lines].reverse().findIndex((l) => !isBlank(l));
  const hasBlank = lines.slice(first, lastFull).some(isBlank);
  const out: string[][] = [];
  let cur: string[] = [];
  const end = () => { if (cur.length) out.push(cur); cur = []; };
  for (const line of lines) {
    if (isBlank(line)) { end(); continue; }
    if (!hasBlank && !width) end();
    cur.push(line);
  }
  end();
  // A list belongs to the paragraph that introduces it.
  const joined: string[][] = [];
  for (const p of out) {
    const prev = joined[joined.length - 1];
    if (prev && markerOf(p[0])?.style === 'bullet') prev.push('', ...p);
    else joined.push(p);
  }
  return joined;
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

/** What a point's number may contain: it is an argument in the letter and part of a comment's anchor. */
export const cleanId = (s: string) => s.normalize('NFKC').replace(/[^A-Za-z0-9.-]/g, '').slice(0, 20);

function prefixes(groups: Group[]): string[] {
  const own = groups.map((g) => {
    const name = g.name.trim();
    const num = /(\d{1,2})\s*$/.exec(name)?.[1] ?? /\s([A-H]|I{1,3}|IV|V)$/.exec(name)?.[1] ?? '';
    if (/meta-?review|area chair/i.test(name)) return 'MR';
    if (/(?:associate|assistant|handling|academic|section|area)\s+editor/i.test(name)) return `AE${num}`;
    if (/editor|herausgeber|éditeur|redakteur/i.test(name)) return `E${num}`;
    return num ? `R${num}` : '';
  });
  let n = 1;
  return own.map((p) => {
    if (p) return p;
    while (own.includes(`R${n}`)) n++;
    return `R${n++}`;
  });
}

/** b, c, … for what was cut off point 3: the points after it keep the reviewer's numbers. */
const suffix = (n: number) => (n < 26 ? String.fromCharCode(97 + n) : `-${n + 1}`);

/**
 * The number of every point, by block key: the one a person typed, else the
 * reviewer's own (R1.3 for "3."), else counted. The reviewer's are used only
 * when all of that reviewer's points have one and no two are the same, so a
 * list that starts again under "Minor" is counted through instead. A typed
 * number that is also a reviewer's own gives two the same (duplicateIds): the
 * other point must not change its number unseen.
 */
export function pointIds(groups: Group[]): Map<number, string> {
  const ids = new Map<number, string>();
  const pre = prefixes(groups);
  const byPrefix = new Map<string, Block[]>();
  groups.forEach((g, i) => {
    byPrefix.set(pre[i], [...(byPrefix.get(pre[i]) ?? []), ...g.blocks.filter((b) => b.kind === 'point')]);
  });
  const taken = new Set([...byPrefix.values()].flat().map((b) => b.id).filter((id): id is string => !!id));
  for (const [prefix, points] of byPrefix) {
    const labels = points.map((b) => {
      const m = markerOf(b.text.split('\n')[0]);
      return m && m.style !== 'bullet' && m.style !== 'letter' ? m.label : '';
    });
    const whole = labels.filter((_l, i) => !points[i].part || labels[i]);
    const theirs = whole.length > 0 && whole.every(Boolean) && new Set(whole).size === whole.length && !!labels[0];
    let letter = 0;
    let n = 0;
    points.forEach((b, i) => {
      if (b.id) { ids.set(b.key, b.id); n++; return; }
      let id = '';
      if (theirs && labels[i]) { id = `${prefix}.${labels[i]}`; letter = 0; }
      else if (theirs) {
        const own = labels.slice(0, i).reverse().find(Boolean)!;
        do id = `${prefix}.${own}${suffix(++letter)}`; while (taken.has(id));
      }
      if (!id) do { id = `${prefix}.${++n}`; } while (taken.has(id));
      taken.add(id);
      ids.set(b.key, id);
    });
  }
  return ids;
}

/** Numbers two points share, which the letter could not tell apart. */
export function duplicateIds(ids: Map<number, string>): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const id of ids.values()) { if (seen.has(id)) twice.add(id); seen.add(id); }
  return twice;
}

// ---------------------------------------------------------------------------
// Corrections
// ---------------------------------------------------------------------------

const edit = (groups: Group[], g: number, change: (g: Group) => Group | Group[]): Group[] =>
  groups.flatMap((x, i) => (i === g ? change(x) : [x]));
const editBlock = (groups: Group[], g: number, b: number, change: Partial<Block>) =>
  edit(groups, g, (x) => ({ ...x, blocks: x.blocks.map((y, i) => (i === b ? { ...y, ...change } : y)) }));

export const renameGroup = (groups: Group[], g: number, name: string) => edit(groups, g, (x) => ({ ...x, name }));
export const setKind = (groups: Group[], g: number, b: number, kind: BlockKind) => editBlock(groups, g, b, { kind, seen: true });
export const setId = (groups: Group[], g: number, b: number, id: string | undefined) => editBlock(groups, g, b, { id });

/** Block `b` becomes part of the one above it. */
export function mergeUp(groups: Group[], g: number, b: number): Group[] {
  if (b < 1) return groups;
  return edit(groups, g, (x) => {
    const above = x.blocks[b - 1];
    const it = x.blocks[b];
    const kind = above.kind === 'point' || it.kind === 'point' ? 'point' : above.kind === 'heading' ? it.kind : above.kind;
    const one: Block = { ...above, kind, id: above.id ?? it.id, text: above.text + it.sep + it.text };
    return { ...x, blocks: [...x.blocks.slice(0, b - 1), one, ...x.blocks.slice(b + 1)] };
  });
}

/** Block `b` in two at `at`, one of splitSpots. */
export function splitAt(groups: Group[], g: number, b: number, at: number): Group[] {
  const it = groups[g]?.blocks[b];
  if (!it) return groups;
  const head = it.text.slice(0, at);
  const tail = it.text.slice(at);
  if (!head.trim() || !tail.trim()) return groups;
  const sep = /\s*$/.exec(head)![0] + /^\s*/.exec(tail)![0];
  const second: Block = { key: newKey(), kind: it.kind === 'heading' ? 'text' : it.kind, text: tail.trimStart(), sep, col: columnAt(it.text, at + /^\s*/.exec(tail)![0].length, it.col), part: true };
  return edit(groups, g, (x) => ({ ...x, blocks: [...x.blocks.slice(0, b), { ...it, text: head.trimEnd() }, second, ...x.blocks.slice(b + 1)] }));
}

/** Block `b` cut at every one of `at`. */
export const splitAtAll = (groups: Group[], g: number, b: number, at: number[]): Group[] => [...at].sort((x, y) => y - x).reduce((all, x) => splitAt(all, g, b, x), groups);

/** A new reviewer's part starts with block `b`. */
export function startReviewer(groups: Group[], g: number, b: number): Group[] {
  if (b < 1) return groups;
  const used = new Set(groups.map((x) => x.name.trim()));
  let n = 1;
  while (used.has(`Reviewer ${n}`)) n++;
  return edit(groups, g, (x) => [
    { ...x, blocks: x.blocks.slice(0, b) },
    { key: newKey(), name: `Reviewer ${n}`, raw: '', blocks: x.blocks.slice(b) },
  ]);
}

/** Group `g` was no reviewer of its own: its blocks, the words of its heading first, join the one above. */
export function joinUp(groups: Group[], g: number): Group[] {
  if (g < 1) return groups;
  const it = groups[g];
  const head: Block[] = it.raw ? [{ key: newKey(), kind: 'text', text: it.raw, sep: '\n\n' }] : [];
  return groups.flatMap((x, i) => (i === g ? [] : i === g - 1 ? [{ ...x, blocks: [...x.blocks, ...head, ...it.blocks] }] : [x]));
}

/** Whether a passage filed as text reads as if it wanted something. */
export const mayAsk = (b: Block, width = 0): boolean => b.kind === 'text' && !b.seen && asksAtAll(b.text, width, b.col);

/** `asking`: the texts of mayAsk. `people`: whose points there are. A person may have several parts, an editor's letter and comments. */
export function counts(groups: Group[], width = 0): { asking: number; points: number; texts: number; skipped: number; people: number } {
  const all = groups.flatMap((g) => g.blocks);
  const people = new Set(groups.filter((g) => g.blocks.some((b) => b.kind === 'point')).map((g) => g.name.trim().toLowerCase())).size;
  return { people, asking: all.filter((b) => mayAsk(b, width)).length, points: all.filter((b) => b.kind === 'point').length, texts: all.filter((b) => b.kind === 'text').length, skipped: all.filter((b) => b.kind === 'skip').length };
}

/** Groups read back from storage, or null when they are none. New keys: the old ones may be in use again. */
export function reviveGroups(v: unknown): Group[] | null {
  const kinds: unknown[] = ['point', 'text', 'heading', 'skip'];
  const str = (x: unknown): x is string => typeof x === 'string';
  if (!Array.isArray(v)) return null;
  const out: Group[] = [];
  for (const g of v as Array<Partial<Group> | null>) {
    if (!g || !str(g.name) || !str(g.raw) || !Array.isArray(g.blocks)) return null;
    const blocks: Block[] = [];
    for (const b of g.blocks as Array<Partial<Block> | null>) {
      if (!b || !str(b.text) || !str(b.sep) || !kinds.includes(b.kind)) return null;
      blocks.push({ key: newKey(), kind: b.kind!, text: b.text, sep: b.sep, ...(str(b.id) && b.id ? { id: b.id } : {}), ...(typeof b.col === 'number' ? { col: b.col } : {}), ...(b.part ? { part: true as const } : {}), ...(b.seen ? { seen: true as const } : {}) });
    }
    out.push({ key: newKey(), name: g.name, raw: g.raw, blocks });
  }
  return out;
}
