import crypto from 'node:crypto';
import { clean } from './bib.js';
import { bibField, unescapeHtml } from './bibtext.js';

/**
 * The reference check's pure half (docs/REFERENCE_CHECK.md): the .bib
 * parser, the citation scan, normalisation, comparison against a found
 * record, classification, the local checks and the "verified by hand"
 * lines. No I/O; refcheck-lookup.ts asks the indexes, refcheck-run.ts reads
 * the project.
 */

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

export interface RefEntry {
  key: string;
  type: string;
  file: string;
  /** 1-based line of the `@type{key,` head. */
  line: number;
  /** Offsets of the whole entry, `@` to the closing brace, in the parsed text. */
  start: number;
  end: number;
  /** The entry's own fields, @string macros expanded, braces kept. */
  own: Record<string, string>;
  /** `own` plus what crossref/xdata parents give. */
  fields: Record<string, string>;
  /** Each own field's value as the source writes it (braces, quotes, macros, `#`). */
  raw: Record<string, string>;
}

export interface BibParseError { file: string; line: number; message: string; key?: string }

const MONTHS: Record<string, string> = {
  jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
  jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December',
};

/** @string macros, shared across the files of one bibliography in load order, as BibTeX reads them. */
export function newMacros(): Map<string, string> {
  return new Map(Object.entries(MONTHS));
}

/** 1-based line of an offset, by binary search over the text's newline offsets (built once per text). */
export function lineIndex(text: string): (pos: number) => number {
  const nl: number[] = [];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) nl.push(i);
  return (pos: number) => {
    let lo = 0, hi = nl.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (nl[mid] < pos) lo = mid + 1; else hi = mid; }
    return lo + 1;
  };
}

class ParseFailure extends Error {
  constructor(message: string, public at: number) { super(message); }
}

/** `@word{` or `@word(` at the start of a line: where a runaway field value has run into the next entry. */
const ENTRY_HEAD_AT_LINE = /\n[ \t]*@[a-zA-Z]+[ \t]*[{(]/y;

/**
 * BibTeX and biblatex as biber reads them: `@string` macros and `#`
 * concatenation, quoted and braced values, bare numbers, `{...}` or
 * `(...)` delimiters, text between entries ignored. An entry that cannot be
 * read is reported with its line and skipped up to the next entry; its key,
 * when it got that far, is in the error, so a citation of it is not also
 * reported as a missing key.
 */
export function parseBibliography(text: string, file: string, macros: Map<string, string> = newMacros()): { entries: RefEntry[]; errors: BibParseError[] } {
  const entries: RefEntry[] = [];
  const errors: BibParseError[] = [];
  const n = text.length;
  const lineAt = lineIndex(text);
  let i = 0;

  const ws = () => { while (i < n && /\s/.test(text[i])) i++; };
  const ident = () => {
    const m = /[^\s"#%'(),={}@]+/y;
    m.lastIndex = i;
    const r = m.exec(text);
    if (!r) return '';
    i = m.lastIndex;
    return r[0];
  };
  const braced = (): string => {
    const start = ++i;
    let depth = 1;
    while (i < n) {
      const c = text[i];
      // as biber: \{ and \} leave the depth alone, \\ is one character; nothing else, a newline least of all, is skipped
      if (c === '\\' && (text[i + 1] === '{' || text[i + 1] === '}' || text[i + 1] === '\\')) { i += 2; continue; }
      if (c === '{') depth++;
      else if (c === '}' && --depth === 0) return text.slice(start, i++);
      else if (c === '\n') {
        ENTRY_HEAD_AT_LINE.lastIndex = i;
        if (ENTRY_HEAD_AT_LINE.test(text)) throw new ParseFailure('a field value is not closed (a "}" is missing)', i);
      }
      i++;
    }
    throw new ParseFailure('a field value is not closed (a "}" is missing)', n);
  };
  const quoted = (): string => {
    const start = ++i;
    let depth = 0;
    while (i < n) {
      const c = text[i];
      if (c === '\\' && (text[i + 1] === '{' || text[i + 1] === '}' || text[i + 1] === '\\')) { i += 2; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (c === '"' && depth === 0) return text.slice(start, i++);
      else if (c === '\n') {
        ENTRY_HEAD_AT_LINE.lastIndex = i;
        if (ENTRY_HEAD_AT_LINE.test(text)) throw new ParseFailure('a quoted field value is not closed', i);
      }
      i++;
    }
    throw new ParseFailure('a quoted field value is not closed', n);
  };
  const value = (): string => {
    let out = '';
    for (;;) {
      ws();
      const c = text[i];
      if (c === '{') out += braced();
      else if (c === '"') out += quoted();
      else {
        const word = ident();
        if (!word) throw new ParseFailure('a field has no value', i);
        out += /^\d+$/.test(word) ? word : (macros.get(word.toLowerCase()) ?? word);
      }
      ws();
      if (text[i] !== '#') return out;
      i++;
    }
  };
  const skipBalanced = (close: string) => {
    let depth = 1;
    const open = close === '}' ? '{' : '(';
    while (i < n && depth > 0) {
      if (text[i] === open) depth++;
      else if (text[i] === close) depth--;
      i++;
    }
  };

  while (i < n) {
    const at = text.indexOf('@', i);
    if (at === -1) break;
    i = at + 1;
    const type = /^[a-zA-Z]+/.exec(text.slice(i, i + 40))?.[0]?.toLowerCase();
    if (!type) continue;
    i += type.length;
    ws();
    const open = text[i];
    if (open !== '{' && open !== '(') continue;
    const close = open === '{' ? '}' : ')';
    i++;
    if (type === 'comment' || type === 'preamble') { skipBalanced(close); continue; }
    let key: string | undefined;
    try {
      if (type === 'string') {
        ws();
        const name = ident();
        ws();
        if (!name || text[i] !== '=') throw new ParseFailure('an @string has no "name = value"', i);
        i++;
        const v = value();
        ws();
        if (text[i] !== close) throw new ParseFailure(`an @string is not closed with "${close}"`, i);
        i++;
        macros.set(name.toLowerCase(), v);
        continue;
      }
      ws();
      const keyRe = /[^\s,{}()"#%'=]+/y;
      keyRe.lastIndex = i;
      key = keyRe.exec(text)?.[0] ?? '';
      if (!key) throw new ParseFailure(`an @${type} entry has no key`, i);
      i += key.length;
      ws();
      const own: Record<string, string> = {};
      const raw: Record<string, string> = {};
      for (;;) {
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === close) { i++; break; }
        if (i >= n) throw new ParseFailure(`entry ${key} is not closed`, n);
        const name = ident().toLowerCase();
        if (!name) throw new ParseFailure(`entry ${key}: expected a field name`, i);
        ws();
        if (text[i] !== '=') throw new ParseFailure(`entry ${key}: field "${name}" has no "="`, i);
        i++;
        ws();
        const from = i;
        const v = value();
        if (!(name in own)) { own[name] = v.trim(); raw[name] = text.slice(from, i).trim(); }
        ws();
        if (text[i] !== ',' && text[i] !== close) throw new ParseFailure(`entry ${key}: a comma is missing after field "${name}"`, i);
      }
      entries.push({ key, type, file, line: lineAt(at), start: at, end: i, own, fields: { ...own }, raw });
    } catch (err) {
      if (!(err instanceof ParseFailure)) throw err;
      errors.push({ file, line: lineAt(Math.min(err.at, n)), message: err.message, ...(key ? { key } : {}) });
      const nextRe = /\n[ \t]*@[a-zA-Z]+[ \t]*[{(]/g;
      nextRe.lastIndex = Math.max(err.at, at + 1);
      const next = nextRe.exec(text);
      i = next ? next.index + 1 : n;
    }
  }
  return { entries, errors };
}

/** Fields a parent never passes on (biber's defaults for crossref and xdata). */
const NOT_INHERITED = new Set(['ids', 'crossref', 'xref', 'xdata', 'entryset', 'entrysubtype', 'execute', 'label', 'options', 'presort', 'related', 'relatedoptions', 'relatedstring', 'relatedtype', 'shorthand', 'shorthandintro', 'sortkey']);
const CONTAINER_TYPES = new Set(['proceedings', 'mvproceedings', 'book', 'mvbook', 'collection', 'mvcollection', 'reference', 'mvreference']);

/** Fill each entry's `fields` from its crossref and xdata parents; the first definition of a key wins, as in BibTeX. */
export function inheritFields(entries: RefEntry[]): void {
  const byKey = new Map<string, RefEntry>();
  for (const e of entries) if (!byKey.has(e.key)) byKey.set(e.key, e);
  const resolve = (e: RefEntry, seen: Set<string>): Record<string, string> => {
    const out = { ...e.own };
    const parents = [
      ...(e.own.xdata ? e.own.xdata.split(',').map((k) => k.trim()).filter(Boolean) : []),
      ...(e.own.crossref ? [e.own.crossref.trim()] : []),
    ];
    for (const pk of parents) {
      const p = byKey.get(pk);
      if (!p || seen.has(pk)) continue;
      const pf = resolve(p, new Set([...seen, pk]));
      for (const [name, v] of Object.entries(pf)) {
        if (name === 'title') {
          if (CONTAINER_TYPES.has(p.type) && !('booktitle' in out)) out.booktitle = v;
          continue;
        }
        if (NOT_INHERITED.has(name) || name in out) continue;
        out[name] = v;
      }
    }
    return out;
  };
  for (const e of entries) e.fields = resolve(e, new Set([e.key]));
}

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

/** natbib and biblatex citation commands, \nocite included; \citestyle and the like are not citations. */
const CITE_NAME = /^(?:(?:no|foot|full|footfull|paren|text|smart|auto|super|vol|pvol|fvol|tvol|avol|note|pnote|fnote)?cites?(?:p|t|alp|alt|num|author|year|yearpar|title|date|url)?|footcitetexts?)$/;

export interface CitationScan {
  /** Cited keys with where each is first cited. */
  cited: Map<string, { file: string; line: number }>;
  /** \nocite{*}: every entry is printed, so none is "never cited". */
  nociteAll: boolean;
  /** Keys \bibitem defines in a thebibliography environment. */
  bibitems: Set<string>;
}

/** `text` with every comment blanked to spaces, offsets kept. */
export function maskTexComments(text: string): string {
  return text.replace(/(^|[^\\])((?:\\\\)*)%[^\n]*/g, (m: string, pre: string, bs: string) => pre + bs + ' '.repeat(m.length - pre.length - bs.length));
}

const blank = (m: string) => m.replace(/[^\n]/g, ' ');
const VERBATIM_ENVS = 'verbatim\\*?|Verbatim\\*?|BVerbatim|LVerbatim|lstlisting|minted|comment|filecontents\\*?';

/**
 * `text` with what TeX does not read as commands blanked, offsets and line
 * breaks kept: comments, \verb|..|, verbatim-like environments (verbatim,
 * lstlisting, minted, comment, filecontents) and \iffalse … \fi.
 */
export function maskTexForCitations(text: string): string {
  let t = text.replace(/\\verb\*?([^a-zA-Z\s*])[^\n]*?\1/g, blank);
  t = maskTexComments(t);
  t = t.replace(new RegExp(`\\\\begin\\s*\\{(${VERBATIM_ENVS})\\}[\\s\\S]*?(?:\\\\end\\s*\\{\\1\\}|$)`, 'g'), blank);
  return t.replace(/\\iffalse\b[\s\S]*?(?:\\fi\b|$)/g, blank);
}

/**
 * Every citation command in `sources`: \cite, \citep, \citet, \parencite,
 * \textcite, \autocite, \footcite and their relatives, starred, with
 * optional [..] arguments, several keys per command, biblatex's multicite
 * forms (\cites[..]{a}[..]{b}), and \nocite. Comments are skipped.
 */
export function scanCitations(sources: Array<{ path: string; text: string }>): CitationScan {
  const cited = new Map<string, { file: string; line: number }>();
  const bibitems = new Set<string>();
  let nociteAll = false;
  for (const s of sources) {
    const t = maskTexForCitations(s.text);
    const lineAt = lineIndex(s.text);
    const re = /\\([a-zA-Z]+)\*?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(t))) {
      const name = m[1];
      if (name === 'bibitem') {
        let j = re.lastIndex;
        while (/\s/.test(t[j] ?? '')) j++;
        if (t[j] === '[') { const c = t.indexOf(']', j); if (c === -1) continue; j = c + 1; }
        while (/\s/.test(t[j] ?? '')) j++;
        if (t[j] !== '{') continue;
        const c = t.indexOf('}', j);
        if (c !== -1) bibitems.add(t.slice(j + 1, c).trim());
        continue;
      }
      if (!CITE_NAME.test(name.toLowerCase())) continue;
      const multi = /cites$/i.test(name);
      let j = re.lastIndex;
      let groups = 0;
      for (;;) {
        let k = j;
        while (k < t.length && /[ \t\n]/.test(t[k])) k++;
        const c = t[k];
        if (c === '[' || (multi && c === '(')) {
          const closer = c === '[' ? ']' : ')';
          let depth = 0;
          let q = k;
          for (; q < t.length; q++) {
            if (t[q] === '{') depth++;
            else if (t[q] === '}') depth--;
            else if (t[q] === closer && depth === 0) break;
          }
          if (q >= t.length) break;
          j = q + 1;
          continue;
        }
        if (c !== '{' || (groups > 0 && !multi)) break;
        const end = t.indexOf('}', k);
        if (end === -1) break;
        const line = lineAt(k);
        for (const raw of t.slice(k + 1, end).split(',')) {
          const key = raw.trim();
          if (!key) continue;
          if (key === '*' && name === 'nocite') { nociteAll = true; continue; }
          if (!cited.has(key)) cited.set(key, { file: s.path, line });
        }
        groups++;
        j = end + 1;
        if (!multi) break;
      }
      re.lastIndex = Math.max(re.lastIndex, j);
    }
  }
  return { cited, nociteAll, bibitems };
}

// ---------------------------------------------------------------------------
// Normalisation and comparison
// ---------------------------------------------------------------------------

const FOLD: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i', ȷ: 'j' };

/** Lowercase letters and digits, accents and punctuation off, one space between words. */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[ßæœøłđðþıȷ]/g, (c) => FOLD[c])
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** A .bib field (TeX markup, braces, accents) as comparable text. */
export const normTex = (s: string | undefined) => foldText(clean(s ?? ''));
/** An index's field (HTML entities, inline tags) as comparable text. */
export const normPlain = (s: string | undefined) => foldText(unescapeHtml(s ?? '').replace(/<[^>]+>/g, ' '));

function bigrams(s: string): Map<string, number> {
  const t = s.replace(/ /g, '');
  const out = new Map<string, number>();
  for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); out.set(g, (out.get(g) ?? 0) + 1); }
  return out;
}

/** Sørensen–Dice over character bigrams of two normalised strings, 0..1. */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return diceOf(bigrams(a), bigrams(b));
}

function diceOf(A: Map<string, number>, B: Map<string, number>): number {
  let inter = 0, total = 0;
  for (const [g, c] of A) { inter += Math.min(c, B.get(g) ?? 0); total += c; }
  for (const c of B.values()) total += c;
  return total ? (2 * inter) / total : 0;
}

/** Titles at or above this similarity are the same title. */
export const TITLE_SAME = 0.9;
/** A title search hit below this is not taken as the entry's record. */
export const TITLE_FOUND = 0.8;
/** Two entries of one bibliography with titles at or above this are duplicates. */
export const TITLE_DUPLICATE = 0.95;

/** Title similarity that forgives a subtitle one side leaves out ("Title" vs "Title: A Subtitle"). */
export function titleSimilarity(a: string, b: string, aRaw = a, bRaw = b): number {
  const main = (raw: string, norm: string, fold: (s: string) => string) => {
    const cut = raw.search(/[:?.!]\s/);
    return cut > 10 ? fold(raw.slice(0, cut)) : norm;
  };
  const am = main(aRaw, a, foldText), bm = main(bRaw, b, foldText);
  return Math.max(similarity(a, b), am !== a ? similarity(am, b) : 0, bm !== b ? similarity(a, bm) : 0);
}

/** A person's family name as comparable text: the part before the comma, else the last word; a braced literal name whole. */
export function familyName(raw: string): string {
  const r = raw.trim();
  if (!r) return '';
  if (/^\{[^{}]*\}$/.test(r)) return foldText(clean(r));
  const text = clean(r);
  if (text.includes(',')) return foldText(text.split(',')[0]);
  const words = text.split(/\s+/).filter(Boolean);
  return foldText(words[words.length - 1] ?? '');
}

/** The first name of a BibTeX name list (author or editor). */
export function firstName(list: string | undefined): string {
  if (!list) return '';
  let depth = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '{') depth++;
    else if (list[i] === '}') depth--;
    else if (depth === 0 && /^\s+and\s/i.test(list.slice(i, i + 6))) return list.slice(0, i).trim();
  }
  return list.trim();
}

/** Whether the entry's first-author family name and the record's first author agree (particles and compound names forgiven). */
export function surnameMatches(entryFamily: string, record: { family: string; given?: string } | undefined): boolean {
  if (!entryFamily || !record) return true;
  const fam = foldText(record.family);
  if (!fam) return true;
  const squash = (s: string) => s.replace(/ /g, '');
  if (squash(fam) === squash(entryFamily)) return true;
  const famWords = fam.split(' '), entryWords = entryFamily.split(' ');
  const last = (w: string[]) => w[w.length - 1];
  if (last(famWords) === last(entryWords)) return true;
  if (famWords.includes(last(entryWords)) || entryWords.includes(last(famWords))) return true;
  return foldText(`${record.given ?? ''} ${record.family}`).split(' ').includes(last(entryWords));
}

/** Every token of the shorter name a prefix of the matching token of the longer one: "Phys Rev Lett" and "Physical Review Letters". */
function abbreviates(short: string, long: string): boolean {
  const stop = new Set(['of', 'the', 'and', 'in', 'on', 'for', 'a', 'an', 'de', 'der', 'und', 'la', 'le']);
  const s = short.split(' ').filter((w) => !stop.has(w));
  const l = long.split(' ').filter((w) => !stop.has(w));
  if (!s.length || s.length > l.length) return false;
  let j = 0;
  for (const w of s) {
    while (j < l.length && !l[j].startsWith(w)) j++;
    if (j === l.length) return false;
    j++;
  }
  return true;
}

/** Venue names agree: equal, one inside the other, one abbreviating the other, or close. */
export function venueMatches(a: string, b: string): boolean {
  if (!a || !b) return true;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  if (abbreviates(a, b) || abbreviates(b, a)) return true;
  return similarity(a, b) >= 0.7;
}

// ---------------------------------------------------------------------------
// Entries as the check sees them
// ---------------------------------------------------------------------------

const ARXIV_NEW = /(\d{4}\.\d{4,5})(?:v\d+)?/;
const ARXIV_OLD = /([a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?/;
const DOI_IN = /\b(10\.\d{4,9}\/[^\s"'{}<>]+)/;

/** Entry types no index covers well: without an identifier they are "cannot be checked". */
export const NO_COVERAGE = new Set(['misc', 'online', 'electronic', 'www', 'webpage', 'techreport', 'report', 'standard', 'manual', 'unpublished', 'booklet', 'software', 'dataset', 'patent', 'legislation', 'legal', 'jurisdiction']);
/** Conference papers: searched by title, but "cannot be checked" rather than "not found" when no index has them. */
export const CONFERENCE = new Set(['inproceedings', 'conference']);

export interface EntryView {
  key: string;
  type: string;
  title: string;
  titleNorm: string;
  /** First author's (else editor's) family name, normalised. */
  family: string;
  authorText: string;
  year: number | null;
  venue: string;
  venueNorm: string;
  doi: string | null;
  arxiv: string | null;
  /** Translated or non-English: only identifiers are compared. */
  identifierOnly: boolean;
}

/** A DOI as the DOI system compares them: no resolver prefix, lowercase. */
export function normDoi(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = DOI_IN.exec(clean(raw.replace(/\\_/g, '_')).replace(/\s+/g, ''));
  return m ? m[1].replace(/[.,;]+$/, '').toLowerCase() : null;
}

/** An arXiv id, new style (2401.01234) or old style (hep-th/9901001), from wherever the entry carries one. */
export function arxivOf(f: Record<string, string>): string | null {
  const eprintType = `${f.eprinttype ?? ''} ${f.archiveprefix ?? ''}`.toLowerCase();
  if (f.eprint && (eprintType.includes('arxiv') || !eprintType.trim())) {
    const e = f.eprint.replace(/^arxiv:/i, '').trim();
    const m = ARXIV_NEW.exec(e) ?? ARXIV_OLD.exec(e);
    if (m && m.index === 0) return m[1];
  }
  for (const name of ['url', 'journal', 'journaltitle', 'note', 'howpublished', 'pubstate']) {
    const v = f[name];
    if (!v) continue;
    const m = /arxiv(?:\.org\/(?:abs|pdf)\/|:\s*|\s+preprint\s+(?:arxiv:)?\s*)([a-z-]+(?:\.[A-Z]{2})?\/\d{7}|\d{4}\.\d{4,5})/i.exec(v);
    if (m) return m[1];
  }
  return null;
}

/** Latin letters among the letters of a folded title, 0..1. */
function latinShare(s: string): number {
  const letters = s.replace(/[^\p{L}]/gu, '');
  if (!letters) return 1;
  return letters.replace(/[^a-z]/g, '').length / letters.length;
}

export function entryView(e: RefEntry): EntryView {
  const f = e.fields;
  const title = clean(f.title ?? '');
  const year = /\d{4}/.exec(f.year ?? '')?.[0] ?? /\d{4}/.exec(f.date ?? '')?.[0];
  const venue = clean(f.journal ?? f.journaltitle ?? f.booktitle ?? '');
  const lang = (f.langid ?? f.language ?? '').toLowerCase();
  const foreignLang = !!lang && !/^(en|eng|english|american|british|usenglish|ukenglish|australian|canadian|newzealand)\b/.test(lang);
  const titleNorm = foldText(title);
  return {
    key: e.key,
    type: e.type,
    title,
    titleNorm,
    family: familyName(firstName(f.author ?? f.editor)),
    authorText: clean(f.author ?? f.editor ?? ''),
    year: year ? Number(year) : null,
    venue,
    venueNorm: foldText(venue),
    doi: normDoi(f.doi) ?? (/doi\.org\//i.test(f.url ?? '') ? normDoi(f.url) : null),
    arxiv: arxivOf(f),
    identifierOnly: foreignLang || !!f.origtitle || !!f.origlanguage || latinShare(titleNorm) < 0.5,
  };
}

/**
 * Hash of the entry's own fields, normalised (names lowercased and sorted,
 * whitespace collapsed): an edit to any field changes it, re-indenting or
 * reordering does not. 16 hex digits.
 */
export function entryHash(e: Pick<RefEntry, 'type' | 'key' | 'own'>): string {
  const body = Object.keys(e.own).sort().map((k) => `${k}=${e.own[k].replace(/\s+/g, ' ').trim()}`).join('\n');
  return crypto.createHash('sha256').update(`${e.type}\n${e.key}\n${body}`).digest('hex').slice(0, 16);
}

// ---------------------------------------------------------------------------
// Records and classes
// ---------------------------------------------------------------------------

export type Service = 'Crossref' | 'arXiv' | 'OpenAlex' | 'DBLP' | 'doi.org';

export interface WorkRecord {
  source: Service;
  /** The record's own address: a doi.org link, an arXiv abstract, an OpenAlex or DBLP page. */
  url: string;
  title: string;
  authors: Array<{ family: string; given?: string }>;
  /** Every year the record gives (issued, print, online), first the main one. */
  years: number[];
  /** Container titles, full and short. */
  venues: string[];
  doi?: string;
  arxiv?: string;
  /** Crossref's type (journal-article, proceedings-article, posted-content…), or arXiv's "preprint". */
  type?: string;
  retracted?: boolean;
  volume?: string;
  number?: string;
  pages?: string;
  publisher?: string;
}

export interface TrailStep { service: Service; by: 'DOI' | 'arXiv id' | 'title'; outcome: 'found' | 'not registered' | 'registered' | 'no match' | 'failed' | 'skipped'; note?: string }

export type CheckClass = 'ok' | 'not found' | 'author mismatch' | 'title mismatch' | 'year or venue differs' | 'retracted' | 'cannot be checked';

/**
 * Compare an entry with the record its identifier or title led to.
 * Deterministic, in this order: title (normalised, similarity ≥ TITLE_SAME,
 * a missing subtitle forgiven), first-author family name, retraction, year
 * (equal to any year the record gives; within ±1 when either side is a
 * preprint), venue (only when both have one, abbreviations forgiven; not
 * for arXiv records). `identifierOnly` skips the title.
 */
export function compareEntry(e: EntryView, r: WorkRecord): { cls: CheckClass; reasons: string[] } {
  const reasons: string[] = [];
  let cls: CheckClass = 'ok';
  const rank: CheckClass[] = ['ok', 'year or venue differs', 'retracted', 'author mismatch', 'title mismatch'];
  const raise = (c: CheckClass) => { if (rank.indexOf(c) > rank.indexOf(cls)) cls = c; };

  if (!e.identifierOnly && e.titleNorm) {
    const sim = titleSimilarity(e.titleNorm, normPlain(r.title), e.title, unescapeHtml(r.title));
    if (sim < TITLE_SAME) { raise('title mismatch'); reasons.push(`The title differs: the record is titled “${unescapeHtml(r.title).replace(/<[^>]+>/g, '')}”.`); }
  }
  if (e.family && r.authors.length && !surnameMatches(e.family, r.authors[0])) {
    raise('author mismatch');
    reasons.push(`The first author differs: the record’s first author is ${[r.authors[0].given, r.authors[0].family].filter(Boolean).join(' ')}.`);
  }
  if (r.retracted) { raise('retracted'); reasons.push(`${r.source} marks this work as retracted.`); }
  if (e.year && r.years.length) {
    const preprint = !!e.arxiv || r.source === 'arXiv' || r.type === 'posted-content' || r.type === 'preprint';
    const close = r.years.some((y) => y === e.year || (preprint && Math.abs(y - e.year!) <= 1));
    if (!close) { raise('year or venue differs'); reasons.push(`The year differs: ${e.year} in the entry, ${r.years[0]} in the record.`); }
  }
  if (e.venueNorm && r.source !== 'arXiv' && r.venues.length && !/\barxiv\b/.test(e.venueNorm)) {
    if (!r.venues.some((v) => venueMatches(e.venueNorm, normPlain(v)))) {
      raise('year or venue differs');
      reasons.push(`The venue differs: “${e.venue}” in the entry, “${unescapeHtml(r.venues[0])}” in the record.`);
    }
  }
  return { cls, reasons };
}

/** The best title-search hit for the entry, when it is close enough to be the entry's record. */
export function bestHit(e: EntryView, hits: WorkRecord[]): WorkRecord | null {
  let best: WorkRecord | null = null;
  let score = 0;
  for (const h of hits) {
    let s = titleSimilarity(e.titleNorm, normPlain(h.title), e.title, unescapeHtml(h.title));
    if (e.family && h.authors.length && surnameMatches(e.family, h.authors[0])) s += 0.001;
    if (s > score) { score = s; best = h; }
  }
  return best && score >= TITLE_FOUND ? best : null;
}

/** Whether an entry gets no lookup at all, and why. */
export function cannotCheck(e: EntryView): string | null {
  if (e.doi || e.arxiv) return null;
  if (NO_COVERAGE.has(e.type)) return `@${e.type} entries without a DOI or arXiv id are not covered by the indexes.`;
  if (!e.titleNorm) return 'The entry has no title and no identifier.';
  if (e.identifierOnly) return 'The title is not in English or is translated; only identifiers are checked.';
  return null;
}

/** Whether DBLP (computer science) is asked for an entry without an identifier. */
export function looksLikeComputerScience(e: EntryView): boolean {
  if (CONFERENCE.has(e.type)) return true;
  return /\b(conference|proceedings|proc|symposium|workshop|acm|ieee|lncs|lecture notes in computer science|neurips|nips|icml|iclr|aaai|ijcai|cvpr|iccv|eccv|acl|emnlp|naacl|sigir|kdd|usenix|vldb|sigmod|computer|computing|software|informatics|machine learning)\b/.test(e.venueNorm);
}

// ---------------------------------------------------------------------------
// Local checks (no network)
// ---------------------------------------------------------------------------

export interface DuplicateGroup { keys: string[]; reason: 'same key' | 'same DOI' | 'near-identical title'; files: string[] }

export function findDuplicates(entries: RefEntry[]): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];
  const byKey = new Map<string, RefEntry[]>();
  for (const e of entries) byKey.set(e.key, [...(byKey.get(e.key) ?? []), e]);
  for (const [key, list] of byKey) if (list.length > 1) groups.push({ keys: [key], reason: 'same key', files: [...new Set(list.map((e) => e.file))] });

  const unique = [...byKey.values()].map((l) => l[0]);
  const parentsOf = (e: RefEntry) => new Set([e.own.crossref, ...(e.own.xdata ?? '').split(',')].map((k) => k?.trim()).filter(Boolean) as string[]);
  const views = unique.map((e) => ({ e, v: entryView(e), parents: parentsOf(e) }));
  const seen = new Set<string>();
  const byDoi = new Map<string, RefEntry[]>();
  for (const { e, v } of views) if (v.doi) byDoi.set(v.doi, [...(byDoi.get(v.doi) ?? []), e]);
  for (const list of byDoi.values()) {
    if (list.length < 2) continue;
    groups.push({ keys: list.map((e) => e.key), reason: 'same DOI', files: [...new Set(list.map((e) => e.file))] });
    for (const e of list) seen.add(e.key);
  }
  // Titles this close differ by an edit or two, so in the list sorted by
  // title, or by title read backwards, they sit within a few places of each
  // other: only neighbours are compared, O(n log n) for any bibliography.
  const squash = (t: string) => t.replace(/ /g, '');
  const grams = new Map<number, Map<string, number>>();
  const gramsOf = (i: number) => {
    let g = grams.get(i);
    if (!g) { g = bigrams(views[i].v.titleNorm); grams.set(i, g); }
    return g;
  };
  const candidates = views.map((x, i) => i).filter((i) => !seen.has(views[i].e.key) && views[i].v.titleNorm.length >= 12 && !CONTAINER_TYPES.has(views[i].e.type));
  const forward = candidates.map((i) => ({ i, k: squash(views[i].v.titleNorm) }));
  const backward = forward.map(({ i, k }) => ({ i, k: [...k].reverse().join('') }));
  const near = new Map<number, Set<number>>();
  const WINDOW = 8;
  for (const order of [forward, backward]) {
    order.sort((p, q) => (p.k < q.k ? -1 : p.k > q.k ? 1 : 0));
    for (let x = 0; x < order.length; x++) {
      for (let y = x + 1; y < Math.min(order.length, x + 1 + WINDOW); y++) {
        const a = Math.min(order[x].i, order[y].i), b = Math.max(order[x].i, order[y].i);
        const A = views[a], B = views[b];
        if (near.get(a)?.has(b) || A.parents.has(B.e.key) || B.parents.has(A.e.key)) continue;
        if (A.v.doi && B.v.doi && A.v.doi !== B.v.doi) continue;
        if (Math.abs(A.v.titleNorm.length - B.v.titleNorm.length) > 0.2 * Math.min(A.v.titleNorm.length, B.v.titleNorm.length)) continue;
        if (A.v.titleNorm !== B.v.titleNorm && diceOf(gramsOf(a), gramsOf(b)) < TITLE_DUPLICATE) continue;
        let set = near.get(a);
        if (!set) { set = new Set(); near.set(a, set); }
        set.add(b);
      }
    }
  }
  for (let a = 0; a < views.length; a++) {
    const A = views[a];
    if (seen.has(A.e.key) || !near.has(a)) continue;
    const keys = [A.e.key];
    for (const b of [...near.get(a)!].sort((p, q) => p - q)) {
      if (seen.has(views[b].e.key)) continue;
      keys.push(views[b].e.key);
      seen.add(views[b].e.key);
    }
    if (keys.length > 1) {
      seen.add(A.e.key);
      groups.push({ keys, reason: 'near-identical title', files: [...new Set(keys.map((k) => byKey.get(k)![0].file))] });
    }
  }
  return groups;
}

// ---------------------------------------------------------------------------
// "Verified by hand" lines (references.verified at the project root)
// ---------------------------------------------------------------------------

export const VERIFIED_FILE = 'references.verified';
export const VERIFIED_HEADER = [
  '# Bibliography entries a person checked by hand (Aldine reference check).',
  '# One per line: key, entry hash, person, date, separated by tabs.',
  '# Editing the entry changes its hash and voids the line.',
];

export interface VerifiedLine { key: string; hash: string; person: string; date: string; line: number }

export function parseVerified(text: string): VerifiedLine[] {
  const out: VerifiedLine[] = [];
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/\r$/, '');
    if (!l.trim() || l.trimStart().startsWith('#')) return;
    const [key, hash, person, date] = l.split('\t').map((s) => s.trim());
    if (key && hash && /^[0-9a-f]{16}$/.test(hash)) out.push({ key, hash, person: person ?? '', date: date ?? '', line: i + 1 });
  });
  return out;
}

/** Whether a project path is the marks file, as a case-insensitive file system would read it. */
export function isVerifiedPath(rel: unknown): boolean {
  if (typeof rel !== 'string') return false;
  return rel.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '').toLowerCase() === VERIFIED_FILE;
}

/**
 * `raw` (the file's bytes as text, CRLF and all) with the line for `key`
 * replaced, or added. Every other line keeps its bytes and its line ending,
 * so git blame keeps naming whoever wrote it: a last line without a final
 * newline stays untouched, and the new line goes in before it. A new file
 * starts with the header.
 */
/** The line a mark is written as: what its attestation covers. */
export function verifiedLineText(line: Omit<VerifiedLine, 'line'>): string {
  const safe = (x: string) => x.replace(/[\t\r\n]+/g, ' ').trim();
  return [line.key, line.hash, safe(line.person), line.date].join('\t');
}

export function withVerifiedLine(raw: string | null, line: Omit<VerifiedLine, 'line'>): string {
  const content = verifiedLineText(line);
  if (raw === null || raw === '') return [...VERIFIED_HEADER, content].join('\n') + '\n';
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const parts = raw.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const isKey = (p: string) => { const t = p.replace(/\r?\n$/, ''); return !t.trimStart().startsWith('#') && t.split('\t')[0].trim() === line.key; };
  const at = parts.findIndex(isKey);
  if (at !== -1) {
    const ending = /\r?\n$/.exec(parts[at])?.[0] ?? '';
    return parts.map((p, i) => (i === at ? content + ending : isKey(p) ? '' : p)).join('');
  }
  if (raw.endsWith('\n')) return raw + content + eol;
  return parts.slice(0, -1).join('') + content + eol + parts[parts.length - 1];
}

/** What git and the attestation trailer say about a line of the marks file (attestation-read.ts). */
export interface MarkAuthor { committed: boolean; agent: boolean; attester: { id: string; name: string } | null }

/**
 * The marks that count, each with the person who vouches for it: the
 * commit that last changed the line carries a valid attestation, which only
 * "Verified by hand" writes under a person's account, and the hash matches
 * the entry as it is now. The verifier shown is the attester, not the name
 * in the line. A later line for the same key wins.
 */
export function countingMarks(lines: VerifiedLine[], blame: (line: number) => MarkAuthor | undefined, currentHash: (key: string) => string | undefined): Map<string, VerifiedLine & { by: string }> {
  const out = new Map<string, VerifiedLine & { by: string }>();
  for (const l of lines) {
    const who = blame(l.line);
    if (!who || !who.committed || !who.attester) continue;
    if (currentHash(l.key) !== l.hash) continue;
    out.set(l.key, { ...l, by: who.attester.name });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Replacement with the matched record
// ---------------------------------------------------------------------------

const CROSSREF_TYPE: Record<string, string> = { 'journal-article': 'article', 'proceedings-article': 'inproceedings', 'book-chapter': 'incollection', book: 'book', monograph: 'book', 'edited-book': 'book' };

/**
 * The entry with what the record says in place of what differs: title,
 * authors, year, venue only when they differ, identifiers the record has
 * added. Everything else keeps the entry's own text (brace-protected
 * capitals, notes, keywords), under its key and its field names
 * (`date`/`year`, `journaltitle`/`journal`).
 */
export function replacementEntry(e: RefEntry, r: WorkRecord, format: 'biblatex' | 'bibtex', reasons: string[] = [], opts: { doiMissing?: boolean } = {}): string {
  const v = entryView(e);
  const own: Array<[string, string]> = Object.keys(e.own).map((k) => [k, e.raw[k] ?? `{${e.own[k]}}`]);
  const set = (name: string, value: string) => {
    const at = own.findIndex(([k]) => k === name);
    if (at === -1) own.push([name, value]);
    else own[at] = [name, value];
  };
  const drop = (name: string) => { const at = own.findIndex(([k]) => k === name); if (at !== -1) own.splice(at, 1); };
  const plain = (s: string) => `{${bibField(unescapeHtml(s).replace(/<[^>]+>/g, ''))}}`;
  const differs = (word: string) => reasons.some((x) => x.startsWith(`The ${word}`));

  if (differs('title') || !v.titleNorm) set('title', plain(r.title));
  if (differs('first author') || !e.own.author) {
    if (r.authors.length) set('author', plain(r.authors.map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join(' and ')));
  }
  if (differs('year') && r.years.length) {
    if ('date' in e.own && !('year' in e.own)) set('date', `{${r.years[0]}}`);
    else set('year', `{${r.years[0]}}`);
  }
  if (differs('venue') && r.venues.length) {
    const name = ['journaltitle', 'journal', 'booktitle'].find((n) => n in e.own) ?? (format === 'biblatex' ? 'journaltitle' : 'journal');
    set(name, plain(r.venues[0]));
  }
  if (r.doi && v.doi !== r.doi.toLowerCase() && (!v.doi || opts.doiMissing || r.source !== 'arXiv')) set('doi', `{${r.doi}}`);
  if (r.arxiv && !v.arxiv) {
    set('eprint', `{${r.arxiv}}`);
    if (format === 'biblatex') set('eprinttype', '{arxiv}'); else set('archiveprefix', '{arXiv}');
  }
  // a DOI goes only when the indexes said it is registered nowhere
  if (opts.doiMissing && v.doi && !r.doi) drop('doi');
  for (const [name, value] of [['volume', r.volume], ['number', r.number], ['pages', r.pages]] as const) {
    if (value && !(name in e.own) && !(name === 'number' && 'issue' in e.own)) set(name, plain(value));
  }
  const type = r.type && CROSSREF_TYPE[r.type] && NO_COVERAGE.has(e.type) ? CROSSREF_TYPE[r.type] : e.type;
  const width = Math.max(0, ...own.map(([k]) => k.length));
  const lines = own.map(([k, val]) => `  ${k.padEnd(width)} = ${val},`);
  return `@${type}{${e.key},\n${lines.join('\n')}\n}`;
}
