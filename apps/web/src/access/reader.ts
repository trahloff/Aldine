/**
 * What a screen reader gets of a paper, as text to show and to speak. All
 * words come from the web page that is made with the accessible PDF: a formula
 * has the same words there as in the PDF's tags (reader.test.ts compares
 * them), so nothing here puts a formula into words.
 *
 * The page is made from a document nobody vouches for. It is read as inert
 * data (DOMParser: no script runs, nothing loads), and only its text, known
 * elements of MathML and pictures inside the file leave this module.
 */
import type { AccessibleReport, SearchQuery } from '../api';
import { nearest, type Drawn } from './tables';

/** An element of a formula as it is printed: from a list of known ones, with attributes that only say how it looks. */
export interface Look { tag: string; attributes: Record<string, string>; kids: Array<Look | string> }
/**
 * A stretch of what is spoken. `text`: as on the page; `math`: a formula in
 * words; `words`: said and not printed so, such as "bold" or "Note 1";
 * `role`: what a screen reader says by itself, such as "Heading level 2";
 * `picture`: a small picture in the line.
 */
export interface Run {
  kind: 'text' | 'math' | 'words' | 'role' | 'picture';
  text: string;
  /** Where it is not that of the paper. */
  lang?: string;
  /** How it is printed: a formula has this or `src`. A long one is spoken in parts, and the first has it. */
  look?: Look | string;
  /** Stands in a line of its own. */
  display?: boolean;
  /** The address of the picture's data. */
  src?: string;
  /** Calls for a note. */
  isNote?: boolean;
}
/** What is spoken in one go. */
export interface Piece { runs: Run[]; lang: string; /** In a table: the cell, in reading order. */ cell?: number }
export interface Cell { runs: Run[]; isHead: boolean; row: number; column: number; rows: number; columns: number; /** Heard before it. */ names: string[]; piece: number | null }
export type PlaceKind = 'heading' | 'text' | 'caption' | 'note' | 'code' | 'figure' | 'table';
/** A paragraph, a heading, a table: what stands together. */
export interface Place {
  kind: PlaceKind;
  /** Of a heading, from 1. */
  level?: number;
  /** How deep it stands in lists. */
  depth: number;
  /** The first of its pieces in `Paper.pieces`, and how many it has. */
  from: number;
  count: number;
  /** The float it stands in, with the caption of that one. */
  float?: number;
  /** A figure's picture. */
  src?: string;
  /** A figure nobody described. */
  isUndescribed?: boolean;
  table?: { rows: Cell[][]; width: number };
}
export interface Paper { title: string; lang: string; places: Place[]; pieces: Piece[] }

// ---- reading the page

const BLOCKS = new Set(['p', 'div', 'ul', 'ol', 'li', 'figure', 'figcaption', 'table', 'pre', 'blockquote', 'section', 'nav', 'details', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
/** Never text of the paper: what cannot be seen on the page, and its own ways around. */
const LEFT_OUT = new Set(['script', 'style', 'template', 'noscript', 'iframe', 'object', 'embed', 'link', 'meta', 'title', 'head', 'nav', 'details', 'svg', 'form', 'input', 'button', 'textarea', 'select', 'video', 'audio', 'canvas', 'base']);
const MATHML = new Set(['math', 'mrow', 'mi', 'mn', 'mo', 'mtext', 'mspace', 'msub', 'msup', 'msubsup', 'mover', 'munder', 'munderover', 'mmultiscripts', 'mprescripts', 'msqrt', 'mroot', 'mfrac', 'mtable', 'mtr', 'mtd', 'mpadded', 'menclose']);
const LOOKS = new Set(['stretchy', 'lspace', 'rspace', 'mathvariant', 'display', 'accent', 'accentunder', 'linethickness', 'width', 'voffset', 'form', 'notation', 'rowlines', 'columnlines']);
const LOOK_CLASSES = new Set(['gap', 'thin', 'quad', 'lines', 'signs', 'bold']);
/** Longer or deeper than any formula a person reads: what goes on past it is not drawn. */
const MAX_LOOK = { nodes: 4000, depth: 120 };
const MAX_DEPTH = 400;
/** Places of a table in which names are looked for. Spans can make any number of them; a cell past them is still read, without names. */
const MAX_PLACES = 2_000_000;
/** How much of the names of one kind is said before a cell, as they come again with each cell they name: more than any listener follows. */
const MAX_NAMES = { count: 30, letters: 400 };
const PICTURE = /^data:image\/(?:png|jpeg|svg\+xml)[;,]/;
/** What the compiler says of a figure nobody described, in the languages it knows (apps/compiler/access/tongue-*.js). */
const UNDESCRIBED = /no description by the author yet|noch keine Beschreibung|aún sin descripción|pas encore de description|ancora senza descrizione|ainda sem descrição/;
/** In the contents of an element that turns the direction of words, or cannot be seen. */
// eslint-disable-next-line no-control-regex
const UNSEEN = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;

const nameOf = (x: Node) => (x.nodeType === 1 ? x.nodeName.toLowerCase() : '');
const attribute = (x: Node, name: string) => (x.nodeType === 1 ? (x as Element).getAttribute(name) ?? '' : '');
const kidsOf = (x: Node): Node[] => Array.from({ length: x.childNodes.length }, (_, i) => x.childNodes[i]);
const classesOf = (x: Node) => attribute(x, 'class').split(/\s+/);
const isHidden = (x: Node) => attribute(x, 'aria-hidden') === 'true';
const clean = (s: string) => s.replace(UNSEEN, '').replace(/\s+/g, ' ');
const primary = (lang: string) => lang.toLowerCase().split(/[-_]/)[0];
const isTag = (lang: string) => /^[a-z]{2,8}(?:-[a-z\d]{1,8}){0,6}$/i.test(lang);

/** A formula as it is printed, from elements this app knows. */
function lookOf(x: Node): Look | undefined {
  let left = MAX_LOOK.nodes;
  const visit = (node: Node, depth: number): Look | null => {
    const tag = nameOf(node);
    if (!MATHML.has(tag) || depth > MAX_LOOK.depth || --left < 0) return null;
    const attributes: Record<string, string> = {};
    for (const name of LOOKS) { const v = attribute(node, name); if (/^[\w.%#+ -]{1,40}$/.test(v)) attributes[name] = v; }
    const shown = classesOf(node).filter((c) => LOOK_CLASSES.has(c)).map((c) => `reader__m-${c}`).join(' ');
    if (shown) attributes.className = shown;
    const kids: Look['kids'] = [];
    for (const k of kidsOf(node)) {
      if (k.nodeType === 3) { const t = clean(k.nodeValue ?? ''); if (t.trim()) kids.push(t); continue; }
      const own = visit(k, depth + 1);
      if (own) kids.push(own);
    }
    return { tag, attributes, kids };
  };
  return visit(x, 0) ?? undefined;
}
/** How many letters, numbers and signs a formula shows. */
export function signsIn(look: Run['look']): number {
  if (!look) return 0;
  if (typeof look === 'string') return look.trim().length;
  return look.kids.reduce<number>((n, k) => n + (typeof k === 'string' ? (look.tag === 'mn' ? 1 : [...k.trim()].length) : signsIn(k)), 0);
}

/** What a screen reader says by itself, in the languages whose formulas are read in them; English, by an English voice, in all others. */
const SAID: Record<string, { heading(n: number): string; table(rows: number, columns: number): string; figure: string; note: string }> = {
  en: { heading: (n) => `Heading level ${n}`, table: (r, c) => `Table with ${r} ${r === 1 ? 'row' : 'rows'} and ${c} ${c === 1 ? 'column' : 'columns'}`, figure: 'Picture', note: 'Note' },
  de: { heading: (n) => `Überschrift Ebene ${n}`, table: (r, c) => `Tabelle mit ${r} ${r === 1 ? 'Zeile' : 'Zeilen'} und ${c} ${c === 1 ? 'Spalte' : 'Spalten'}`, figure: 'Bild', note: 'Anmerkung' },
  fr: { heading: (n) => `Titre niveau ${n}`, table: (r, c) => `Tableau avec ${r} ${r === 1 ? 'ligne' : 'lignes'} et ${c} ${c === 1 ? 'colonne' : 'colonnes'}`, figure: 'Image', note: 'Note' },
  es: { heading: (n) => `Encabezado nivel ${n}`, table: (r, c) => `Tabla con ${r} ${r === 1 ? 'fila' : 'filas'} y ${c} ${c === 1 ? 'columna' : 'columnas'}`, figure: 'Imagen', note: 'Nota' },
  pt: { heading: (n) => `Título nível ${n}`, table: (r, c) => `Tabela com ${r} ${r === 1 ? 'linha' : 'linhas'} e ${c} ${c === 1 ? 'coluna' : 'colunas'}`, figure: 'Imagem', note: 'Nota' },
  it: { heading: (n) => `Titolo livello ${n}`, table: (r, c) => `Tabella con ${r} ${r === 1 ? 'riga' : 'righe'} e ${c} ${c === 1 ? 'colonna' : 'colonne'}`, figure: 'Immagine', note: 'Nota' },
};

class Reading {
  places: Place[] = [];
  pieces: Piece[] = [];
  lang: string;
  title = '';
  private said: (typeof SAID)[string];
  private saidLang?: string;
  /** Notes by the id the links to them have. Each is read behind the paragraph, the title or the whole table that calls for it; the PDF may have one of a title page or of a cell elsewhere. */
  private notes = new Map<string, Node>();
  /** Called for in the place that is read now. */
  private called: string[] = [];
  private floats = 0;
  private float = 0;

  constructor(private doc: Document) {
    const own = doc.documentElement ? attribute(doc.documentElement, 'lang') : '';
    this.lang = isTag(own) ? own : 'en';
    this.said = SAID[primary(this.lang)] ?? SAID.en;
    if (!SAID[primary(this.lang)]) this.saidLang = 'en';
  }

  private find(x: Node, test: (y: Node) => boolean, depth = 0): Node | null {
    if (depth > MAX_DEPTH) return null;
    for (const k of kidsOf(x)) { if (k.nodeType !== 1) continue; if (test(k)) return k; const hit = this.find(k, test, depth + 1); if (hit) return hit; }
    return null;
  }

  /** Reads place by place, so that a long paper can be read in turns. */
  *read(): Generator<void> {
    const root = this.doc.documentElement;
    const main = root && this.find(root, (x) => nameOf(x) === 'main');
    if (!main) return;
    const title = this.find(root, (x) => nameOf(x) === 'title');
    this.title = clean(title?.textContent ?? '').trim();
    const ends = this.find(main, (x) => attribute(x, 'role') === 'doc-endnotes');
    const list = ends && this.find(ends, (x) => nameOf(x) === 'ol');
    if (list) for (const li of kidsOf(list)) if (attribute(li, 'id')) this.notes.set(attribute(li, 'id'), li);
    yield* this.blocks(main, 0, undefined, 0);
    while (this.notes.size) yield* this.note([...this.notes.keys()][0]);
  }

  private *blocks(x: Node, lists: number, lang: string | undefined, depth: number, kind: PlaceKind = 'text', lead: Run[] = []): Generator<void> {
    if (depth > MAX_DEPTH) return;
    let line: Run[] = lead;
    const flush = () => { const runs = line; line = []; this.add(kind, runs, { depth: lists }); };
    for (const k of kidsOf(x)) {
      if (BLOCKS.has(nameOf(k))) { flush(); yield* this.notesCalled(); yield* this.block(k, lists, languageOf(k, lang), depth + 1, kind); } else this.inline(k, lang, line, depth + 1);
    }
    flush();
    yield* this.notesCalled();
  }

  private *notesCalled(): Generator<void> { for (const id of this.called.splice(0)) yield* this.note(id); }
  private *note(id: string): Generator<void> {
    const note = this.notes.get(id);
    this.notes.delete(id);
    if (note) yield* this.blocks(note, 0, languageOf(note, undefined), 1, 'note', [this.role(this.said.note)]);
  }

  private role(text: string): Run { return { kind: 'role', text: `${text}. `, ...(this.saidLang && { lang: this.saidLang }) }; }

  private *block(x: Node, lists: number, lang: string | undefined, depth: number, around: PlaceKind): Generator<void> {
    const name = nameOf(x);
    if (name === 'nav' || name === 'details' || attribute(x, 'role') === 'doc-endnotes' || isHidden(x)) return;
    if (/^h\d$/.test(name)) {
      // one that the page made up because the paper has none leads nowhere
      if (!attribute(x, 'id')) return;
      const level = Math.min(99, Number(attribute(x, 'aria-level')) || Number(name[1]));
      const runs = this.line(x, lang, depth);
      if (runs.length) this.add('heading', [this.role(this.said.heading(level)), ...runs], { level, depth: 0 });
      yield* this.notesCalled();
      yield;
    } else if (name === 'table') {
      this.table(x, lang, lists, depth);
      yield* this.notesCalled();
      yield;
    } else if (name === 'pre') {
      this.code(x, lang, lists, depth);
      yield;
    } else if (classesOf(x).includes('pics')) {
      for (const k of kidsOf(x)) if (nameOf(k) === 'img') this.figure(k, lang, lists);
      yield;
    } else if (name === 'figcaption' || classesOf(x).includes('caption')) {
      yield* this.blocks(x, lists, lang, depth, 'caption');
      yield;
    } else if (attribute(x, 'role') === 'note') yield* this.blocks(x, lists, lang, depth, 'note', [this.role(this.said.note)]);
    else {
      const outer = this.float;
      if (name === 'figure' || classesOf(x).includes('float')) this.float = ++this.floats;
      yield* this.blocks(x, lists + (name === 'ul' || name === 'ol' ? 1 : 0), lang, depth, around);
      this.float = outer;
      if (name === 'p') yield;
    }
  }

  /** All that an element holds, in one line. */
  private line(x: Node, lang: string | undefined, depth: number): Run[] {
    const out: Run[] = [];
    for (const k of kidsOf(x)) this.inline(k, lang, out, depth + 1);
    return out;
  }

  private inline(x: Node, around: string | undefined, out: Run[], depth: number): void {
    const say = (kind: Run['kind'], text: string, more: Partial<Run> = {}) => {
      const words = clean(text);
      if (!words) return;
      const last = out.at(-1);
      if (kind === 'text' && last?.kind === 'text' && last.lang === more.lang) { last.text = (last.text + words).replace(/ {2,}/g, ' '); return; }
      out.push({ kind, text: words, ...more });
    };
    const tongue = (lang: string | undefined) => (lang && { lang });
    if (x.nodeType === 3) { say('text', x.nodeValue ?? '', { ...tongue(around) }); return; }
    const name = nameOf(x);
    if (!name || depth > MAX_DEPTH || LEFT_OUT.has(name)) return;
    const classes = classesOf(x);
    if (classes.includes('back') || classes.includes('skip')) return;
    const lang = languageOf(x, around);
    const label = attribute(x, 'aria-label');
    const role = attribute(x, 'role');
    if (name === 'math') {
      const words = attribute(x, 'alttext');
      // printed beside words that are said for it
      if (isHidden(x)) { const last = out.at(-1); if (last?.kind === 'words' && last.look === undefined) Object.assign(last, { kind: 'math', look: lookOf(x) ?? '' }); return; }
      if (clean(words).trim()) say('math', words, { look: lookOf(x) ?? '', ...(attribute(x, 'display') === 'block' && { display: true }), ...tongue(lang) });
      return;
    }
    // a formula's number, which its words have too
    if (classes.includes('no')) { const last = out.filter((r) => r.kind === 'math').at(-1); const number = clean(x.textContent ?? '').trim(); if (last && !last.text.includes(number)) say('text', ` ${number}`, { ...tongue(lang) }); return; }
    if (role === 'math' && label) { say('math', label, { look: clean(x.textContent ?? '').trim(), ...tongue(lang) }); return; }
    if (role === 'img' && label) { say('words', label, { look: clean(x.textContent ?? '').trim(), ...tongue(lang) }); return; }
    if (role === 'doc-noteref' && label) {
      say('words', label, { look: clean(x.textContent ?? '').trim(), isNote: true, ...tongue(lang) });
      const id = attribute(x, 'href').slice(1);
      if (this.notes.has(id) && !this.called.includes(id)) this.called.push(id);
      return;
    }
    if (isHidden(x)) return;
    if (name === 'img') {
      const src = attribute(x, 'src');
      const isFormula = classesOf(x.parentNode!).includes('eq');
      if (attribute(x, 'alt').trim()) say(isFormula ? 'math' : 'picture', attribute(x, 'alt'), { ...(PICTURE.test(src) ? { src } : isFormula && { look: '' }), ...(isFormula && { display: true }), ...tongue(lang) });
      return;
    }
    if (name === 'table') {
      const grid = this.grid(x, lang, depth + 1);
      if (!grid) return;
      say('text', ' ', { ...tongue(around) });
      out.push(this.role(this.said.table(grid.rows.length, grid.width)));
      grid.rows.forEach((row) => row.filter((c) => c.runs.some((r) => r.text.trim())).forEach((c, n, all) => { out.push(...this.names(c), ...c.runs); say('text', n < all.length - 1 ? ', ' : '; ', { ...tongue(lang) }); }));
      const last = out.at(-1);
      if (last?.kind === 'text') last.text = last.text.replace(/; $/, ' ');
      return;
    }
    if (classes.includes('words')) { say('words', x.textContent ?? '', { ...tongue(lang) }); return; }
    if (BLOCKS.has(name)) say('text', ' ', { ...tongue(around) });
    for (const k of kidsOf(x)) this.inline(k, lang, out, depth + 1);
    if (BLOCKS.has(name)) say('text', ' ', { ...tongue(around) });
  }

  private inFloat() { return this.float ? { float: this.float } : {}; }
  private add(kind: PlaceKind, runs: Run[], more: Partial<Place> & { depth: number }): void {
    const list = trimmed(runs);
    if (!list.some((r) => r.kind !== 'role')) return;
    const pieces = cut(list, this.lang);
    this.places.push({ kind, from: this.pieces.length, count: pieces.length, ...this.inFloat(), ...more });
    for (const p of pieces) this.pieces.push(p);
  }

  private figure(x: Node, lang: string | undefined, depth: number): void {
    const words = clean(attribute(x, 'alt')).trim();
    if (!words) return;
    const src = attribute(x, 'src');
    const own = languageOf(x, lang);
    this.add('figure', [this.role(this.said.figure), { kind: 'text', text: words, ...(own && { lang: own }) }], { depth, isUndescribed: UNDESCRIBED.test(words), ...(PICTURE.test(src) && { src }) });
  }

  private code(x: Node, lang: string | undefined, depth: number, level: number): void {
    const lines: Run[][] = [[]];
    const visit = (node: Node, by: number) => {
      if (by > MAX_DEPTH) return;
      if (node.nodeType === 3) {
        (node.nodeValue ?? '').replace(UNSEEN, '').split('\n').forEach((text, i) => { if (i) lines.push([]); if (text) lines.at(-1)!.push({ kind: 'text', text, ...(lang && { lang }) }); });
      } else if (classesOf(node).includes('words')) lines.at(-1)!.push({ kind: 'words', text: clean(node.textContent ?? ''), ...(lang && { lang }) });
      else if (!LEFT_OUT.has(nameOf(node))) for (const k of kidsOf(node)) visit(k, by + 1);
    };
    visit(x, level);
    const from = this.pieces.length;
    for (const runs of lines) if (runs.some((r) => r.text.trim())) this.pieces.push({ runs, lang: lang ?? this.lang });
    if (this.pieces.length > from) this.places.push({ kind: 'code', from, count: this.pieces.length - from, depth, ...this.inFloat() });
  }

  /** The cells of a table with the names each is heard with, or nothing for an empty one. */
  private grid(x: Node, lang: string | undefined, depth: number): { rows: Cell[][]; width: number } | null {
    const found: Node[] = [];
    const visit = (node: Node, by: number) => { for (const k of kidsOf(node)) { const n = nameOf(k); if (n === 'tr') found.push(k); else if (/^t(head|body|foot)$/.test(n) && by < 3) visit(k, by + 1); } };
    visit(x, 0);
    const at: Array<Array<Cell & Drawn>> = found.map(() => []);
    const most = Math.max(1, Math.floor(MAX_PLACES / Math.max(1, found.length)));
    const heads = new Map<Drawn, 'row' | 'column'>();
    const rows = found.map((tr, row) => {
      let column = 0;
      return kidsOf(tr).filter((k) => /^t[dh]$/.test(nameOf(k))).map((k) => {
        while (column < most && at[row][column]) column++;
        const span = (name: string, most: number) => Math.min(most, Math.max(1, Math.trunc(Number(attribute(k, name))) || 1));
        const runs = trimmed(this.line(k, languageOf(k, languageOf(tr, lang)), depth));
        const cell: Cell & Drawn = { runs, text: spokenRuns(runs), isHead: nameOf(k) === 'th', row, column, rows: span('rowspan', found.length - row), columns: span('colspan', 200), names: [], piece: null };
        if (column < most) for (let r = 0; r < cell.rows; r++) for (let c = 0; c < cell.columns && column + c < most; c++) at[row + r][column + c] ??= cell;
        if (cell.isHead) heads.set(cell, attribute(k, 'scope') === 'row' ? 'row' : 'column');
        column += cell.columns;
        return cell;
      });
    });
    const width = at.reduce((most, r) => Math.max(most, r.length), 0);
    const nothing: Cell & Drawn = { runs: [], text: '', isHead: false, row: -1, column: -1, rows: 1, columns: 1, names: [], piece: null };
    for (const row of at) for (let c = 0; c < width; c++) row[c] ??= nothing;
    if (!rows.some((r) => r.some((c) => c.text))) return null;
    const isNameRow = at.map((r) => r.some((c) => heads.get(c) === 'column'));
    const kindOf = (x: Drawn) => (x.text ? heads.get(x) ?? null : null);
    const isNamed = (row: number) => !!isNameRow[row];
    // names over a cell are those of the one above it, and names beside it those of the one on its left, unless that one is a name
    const over: Array<Known | undefined> = [];
    let beside: (Known & { row: number }) | undefined;
    for (const cell of rows.flat()) {
      const { row, column } = cell;
      if (cell.isHead || !cell.text || column >= width) continue;
      const ofColumn = over[column] = next(over[column], row, (i) => at[i][column], 'column', kindOf, isNamed);
      const ofRow = beside = { row, ...next(beside?.row === row ? beside : undefined, column, (i) => at[row][i], 'row', kindOf, isNamed) };
      cell.names = [...ofRow.names, ...ofColumn.names];
    }
    return { rows, width };
  }
  private names({ names, runs }: Cell): Run[] {
    const tongue = runs.find((r) => r.lang)?.lang;
    return names.length ? [{ kind: 'role', text: `${names.join(', ')}: `, ...(tongue && { lang: tongue }) }] : [];
  }
  private table(x: Node, lang: string | undefined, lists: number, depth: number): void {
    const grid = this.grid(x, lang, depth);
    if (!grid) return;
    const { rows, width } = grid;
    const from = this.pieces.length;
    const first = this.role(this.said.table(rows.length, width));
    this.pieces.push({ runs: [first], lang: first.lang ?? this.lang });
    rows.flat().forEach((cell, n) => {
      if (!cell.runs.some((r) => r.text.trim())) return;
      cell.piece = this.pieces.length;
      for (const p of cut([...this.names(cell), ...cell.runs], this.lang)) this.pieces.push({ ...p, cell: n });
    });
    this.places.push({ kind: 'table', from, count: this.pieces.length - from, depth: lists, ...this.inFloat(), table: { rows, width } });
  }
}
interface Known { place: number; names: string[] }
/** The names before a place of a row or column, from those known for an earlier place in it. */
function next(known: Known | undefined, place: number, at: (i: number) => Drawn, kind: 'row' | 'column', kindOf: (x: Drawn) => 'row' | 'column' | null, isNameRow: (row: number) => boolean): Known {
  let from = known ? known.place : place;
  while (from < place && kindOf(at(from)) !== kind) from++;
  return { place, names: known && from === place ? known.names : shortened(nearest(place, at, kind, kindOf, isNameRow)) };
}
function shortened(names: string[]): string[] {
  let left = MAX_NAMES.letters;
  const kept: string[] = [];
  for (const name of names) {
    if (name.length > left || kept.length === MAX_NAMES.count) return [...kept, `${name.slice(0, left)}…`];
    kept.push(name);
    left -= name.length + 2;
  }
  return kept;
}
const languageOf = (x: Node, around: string | undefined) => { const own = attribute(x, 'lang'); return isTag(own) ? own : around; };

/** Without blanks at both ends. */
function trimmed(runs: Run[]): Run[] {
  const list = runs.map((r) => ({ ...r }));
  while (list.length && list[0].kind === 'text' && !list[0].text.trim()) list.shift();
  while (list.length && list.at(-1)!.kind === 'text' && !list.at(-1)!.text.trim()) list.pop();
  const first = list.find((r) => r.kind !== 'role');
  if (first?.kind === 'text') first.text = first.text.trimStart();
  if (list.at(-1)?.kind === 'text') list.at(-1)!.text = list.at(-1)!.text.trimEnd();
  return list;
}

/** Reads a whole page at once. */
export function paperOf(doc: Document): Paper {
  const reading = new Reading(doc);
  for (const _ of reading.read()) { /* all of it */ }
  const { title, lang, places, pieces } = reading;
  return { title, lang, places, pieces };
}
const TURN_MS = 12;
/** The same in turns, so that the app answers meanwhile; null once `isOff()`. */
export async function paperInTurns(doc: Document, isOff: () => boolean): Promise<Paper | null> {
  const reading = new Reading(doc);
  let since = performance.now();
  for (const _ of reading.read()) {
    if (performance.now() - since < TURN_MS) continue;
    await new Promise((r) => setTimeout(r));
    if (isOff()) return null;
    since = performance.now();
  }
  const { title, lang, places, pieces } = reading;
  return { title, lang, places, pieces };
}

// ---- in pieces

/** The rest of a formula that began before it. */
export const isRest = (r: Run): boolean => r.kind === 'math' && r.look === undefined && !r.src;

/** About ten seconds: some browsers stop a voice after fifteen. */
const MAX_PIECE = 180;
const ENDS = /[.!?…]["”’»)\]]*\s*$/;
const PAUSES = /[,;:]\s*$/;
/** What a formula can be taken apart before, in the languages it is put in words in. */
const JOINS = /^(?:equals|is|plus|minus|ist|gleich|égale?|est|moins|es|igual|más|menos|é|mais|è|uguale|più|meno)\s*$/iu;
/** A word that says nothing without the next one. */
const OPEN_ENDED = /^(?:open|close|the|of|over|sub|end|capital|Klammer|groß|der|die|das|von|parenthèse|majuscule|la|le|de|paréntesis|mayúscula|parêntese|maiúscula|parentesi|maiuscola)\s*$/iu;
const OR = /^(?:or|oder|ou|o)\s*$/iu;
/** A stop that ends no sentence: that of an initial, a number and the usual short forms. */
const SHORT = /^[^\p{L}\p{N}]*(?:\p{L}|\d+|(?:\p{L}\.)+\p{L}|figs?|eqs?|secs?|refs?|tabs?|thm|prop|lem|def|cf|vs|al|resp|approx|ca|no|nos|vol|pp|dr|prof|st|abb|gl|bzw|vgl|usw)\.\s*$/iu;

/** A line in sentences, and longer ones at a comma or between words; a formula stays whole where it can. */
function cut(runs: Run[], lang: string): Piece[] {
  const out: Piece[] = [];
  let bits: Run[] = [];
  let long = 0;
  const put = (list: Run[]) => {
    const joined: Run[] = [];
    for (const b of list) {
      const last = joined.at(-1);
      // what was cut from one run goes together again
      if (last && last.kind === b.kind && last.lang === b.lang && (b.kind === 'text' || (b.kind === 'math' && isRest(b)))) last.text += b.text;
      else joined.push({ ...b });
    }
    if (joined.some((r) => r.text.trim())) out.push({ runs: joined, lang: joined.find((r) => r.text.trim())!.lang ?? lang });
  };
  const all = () => { put(bits); bits = []; long = 0; };
  for (const [n, run] of runs.entries()) {
    if (bits.length && (run.lang ?? lang) !== (bits[0].lang ?? lang)) { if (/^\s*[.,;:!?)\]]*\s*$/.test(run.text)) run.lang = bits[0].lang; else all(); }
    // the mark of a note behind a full stop belongs to the sentence that ended there
    if (run.isNote && out.length && bits.every((b) => b.kind === 'text' && /^[\s.,;]*$/.test(b.text)) && out.at(-1)!.lang === (run.lang ?? lang)) { out.at(-1)!.runs.push(...bits, { ...run }); bits = []; long = 0; continue; }
    const isWhole = run.kind !== 'text' && run.text.length <= MAX_PIECE;
    const words = isWhole ? [run.text] : run.text.split(/(?<=\s)(?=\S)/).flatMap((w) => (w.length > MAX_PIECE ? w.match(new RegExp(`.{1,${MAX_PIECE}}`, 'gsu')) ?? [] : [w]));
    words.forEach((text, i) => {
      if (run.display && i === 0 && bits.length) all();
      if (long && long + text.length > MAX_PIECE) {
        let at = bits.length;
        // a formula that is still whole begins the next one
        if (!isWhole) while (at > bits.length / 3 && !PAUSES.test(bits[at - 1].text)) at--;
        if (at <= bits.length / 3 && !isWhole && run.kind === 'math') {
          for (at = bits.length - 1; at > bits.length / 3 && (!JOINS.test(bits[at].text) || OR.test(bits[at - 1].text)); at--);
        }
        if (at <= bits.length / 3) {
          at = bits.length;
          if (!isWhole && run.kind === 'math') while (at > bits.length / 2 && OPEN_ENDED.test(bits[at - 1].text)) at--;
        }
        const rest = bits.slice(at);
        put(bits.slice(0, at));
        bits = rest;
        long = rest.reduce((n, b) => n + b.text.length, 0);
      }
      const isPart = !isWhole && run.kind !== 'text' && i > 0;
      bits.push(isPart ? { kind: run.kind, text, ...(run.lang && { lang: run.lang }), ...(run.display && { display: true }) } : { ...run, text });
      long += text.length;
      if (run.display && i === words.length - 1) { if (/^\s*[.,;:]\s*$/.test(runs[n + 1]?.text ?? '')) return; all(); } else if (run.kind === 'text' && ENDS.test(text) && !SHORT.test(text)) all();
    });
  }
  all();
  return out;
}

/** The words of some runs, with a blank where a formula stands against a word. */
function spokenRuns(runs: Run[]): string {
  let s = '';
  for (const r of runs) s += (r.isNote ? /[^\s([]$/u : /[\p{L}\p{N})]$/u).test(s) && /^[\p{L}\p{N}(]/u.test(r.text) ? ` ${r.text}` : r.text;
  return s.replace(/\s+/g, ' ').trim();
}
/** What a voice is given for a piece. */
export const spokenText = (p: Piece): string => spokenRuns(p.runs);
/** Which run of a piece the voice is in at a letter of its text. */
export function runAt(p: Piece, letter: number): number {
  for (let i = 0; i < p.runs.length; i++) if (spokenRuns(p.runs.slice(0, i + 1)).length > letter) return i;
  return p.runs.length - 1;
}
/** The place a piece belongs to. */
export function placeAt(paper: Paper, piece: number): number {
  let [low, high] = [0, paper.places.length - 1];
  while (low < high) { const mid = (low + high + 1) >> 1; if (paper.places[mid].from <= piece) low = mid; else high = mid - 1; }
  return low;
}

// ---- lists to jump by

export interface Entry { piece: number; place: number; text: string; level?: number; look?: Run['look']; src?: string; /** How often the formula stands in the paper. */ times?: number; isUndescribed?: boolean }
export interface Entries { headings: Entry[]; formulas: Entry[]; tables: Entry[]; figures: Entry[]; /** Formulas that are one letter or number, which the list leaves out. */ single: number }

const nameOfPlace = (paper: Paper, place: Place) => spokenRuns(paper.pieces.slice(place.from, place.from + place.count).flatMap((p) => p.runs.filter((r) => r.kind !== 'role')));
/** The caption of a table or a figure: the next one in its float, else the last before it. */
function captionOf(paper: Paper, at: number): string {
  const { float } = paper.places[at];
  const isIts = (i: number) => paper.places[i].kind === 'caption';
  let found = -1;
  if (float) for (let i = at + 1; paper.places[i]?.float === float && found < 0; i++) if (isIts(i)) found = i;
  if (float) for (let i = at - 1; paper.places[i]?.float === float && found < 0; i--) if (isIts(i)) found = i;
  return found < 0 ? '' : nameOfPlace(paper, paper.places[found]);
}
export function entriesOf(paper: Paper): Entries {
  const out: Entries = { headings: [], formulas: [], tables: [], figures: [], single: 0 };
  const seen = new Map<string, Entry>();
  const singles = new Set<string>();
  paper.places.forEach((p, place) => {
    if (p.kind === 'heading') out.headings.push({ piece: p.from, place, text: nameOfPlace(paper, p), level: p.level });
    if (p.kind === 'table') {
      const first = p.table!.rows.flat().map((c) => spokenRuns(c.runs)).find(Boolean);
      out.tables.push({ piece: p.from, place, text: captionOf(paper, place) || `Without a caption, begins with “${first}”` });
    }
    if (p.kind === 'figure') out.figures.push({ piece: p.from, place, text: nameOfPlace(paper, p), isUndescribed: p.isUndescribed });
    for (let i = p.from; i < p.from + p.count; i++) {
      paper.pieces[i].runs.forEach((r, k) => {
        if (r.kind !== 'math' || isRest(r)) return;
        // a long one goes on in the next pieces
        let text = r.text;
        for (let n = i + 1; k === paper.pieces[i].runs.length - 1 && paper.pieces[n] && isRest(paper.pieces[n].runs[0]); n++) { text += paper.pieces[n].runs[0].text; if (paper.pieces[n].runs.length > 1) break; }
        const key = text.trim();
        if (!r.src && signsIn(r.look) < 2) { singles.add(key); return; }
        const known = seen.get(key);
        if (known) { known.times!++; return; }
        const entry: Entry = { piece: i, place, text: key, look: r.look, src: r.src, times: 1 };
        seen.set(key, entry);
        out.formulas.push(entry);
      });
    }
  });
  out.single = singles.size;
  return out;
}

/** Without accents and capitals. */
const plain = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
export interface Found { piece: number; before: string; hit: string; after: string }
/** The places where something is heard, at most `most` of them, and how many there are. */
export function findHeard(paper: Paper, words: string, most = 200): { found: Found[]; total: number } {
  const query = plain(words.replace(/\s+/g, ' ').trim());
  const found: Found[] = [];
  let total = 0;
  if (query) {
    paper.pieces.forEach((p, piece) => {
      const text = spokenText(p);
      const at = plain(text).indexOf(query);
      if (at < 0 || total++ >= most) return;
      // accents taken off may have made it longer: then the excerpt begins with the piece
      const isSame = plain(text).length === text.length;
      const from = isSame ? Math.max(0, at - 30) : 0;
      const to = isSame ? at + query.length : 0;
      found.push({ piece, before: `${from ? '…' : ''}${text.slice(from, isSame ? at : 0)}`, hit: isSame ? text.slice(at, to) : '', after: text.slice(to, to + 90) });
    });
  }
  return { found, total };
}

// ---- where it stands in the source

/** The line of a table, or of a figure without a description, which the report of the same PDF has. */
export function lineOf(paper: Paper, at: number, report: AccessibleReport | null): { file: string; line: number } | null {
  const place = paper.places[at];
  if (!report || !place) return null;
  const nth = (test: (p: Place) => boolean) => ({ index: paper.places.slice(0, at).filter(test).length, all: paper.places.filter(test).length });
  const known = (x: { file: string | null; line: number | null } | undefined) => (x?.file && x.line ? { file: x.file, line: x.line } : null);
  if (place.kind === 'table') {
    const { index, all } = nth((p) => p.kind === 'table');
    const t = report.tables?.[index];
    return all === (report.tables?.length ?? 0) + (report.tablesMore ?? 0) && t?.rows === place.table!.rows.length ? known(t) : null;
  }
  if (place.kind === 'figure' && place.isUndescribed) {
    const { index, all } = nth((p) => p.kind === 'figure' && !!p.isUndescribed);
    return all === report.figures.length ? known(report.figures[index]) : null;
  }
  return null;
}
/** Searches that may find a piece in the source, the likeliest first: words that stand side by side in the text, those nearest to the formula in it before others. One that finds a single place has it. */
export function sourceQueries(paper: Paper, piece: number): SearchQuery[] {
  const place = paper.places[placeAt(paper, piece)];
  const near = [piece, ...Array.from({ length: Math.min(6, place.count) }, (_, i) => [piece - i - 1, piece + i + 1]).flat()].filter((i) => i >= place.from && i < place.from + place.count);
  const out: string[] = [];
  for (const i of near) {
    const { runs } = paper.pieces[i];
    const math = runs.findIndex((r) => r.kind === 'math');
    const order = runs.map((r, k) => ({ r, k })).filter(({ r }) => r.kind === 'text').sort((a, b) => Math.abs(a.k - math) - Math.abs(b.k - math));
    for (const { r, k } of order) {
      // letters alone: TeX writes signs, numbers of references and quotes in its own way
      const groups = r.text.split(/[^\p{L}\s]+|\S*[^\p{L}\s]\S*/u).map((g) => g.trim().split(/\s+/).filter(Boolean)).filter((g) => g.join('').length > 11);
      for (const g of k < math ? groups.reverse() : groups) for (const w of [k < math ? g.slice(-6) : g.slice(0, 6)]) out.push(w.join('[\\s~]+'));
    }
  }
  return [...new Set(out)].slice(0, 4).map((q) => ({ q, regex: true, caseSensitive: true, wholeWord: false }));
}
