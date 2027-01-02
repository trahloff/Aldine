/// <reference types="node" />
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { DOMParser } from '@xmldom/xmldom';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AccessibleReport } from '../../api';
import { entriesOf, findHeard, isRest, lineOf, paperInTurns, paperOf, placeAt, runAt, sourceQueries, spokenText, type Look, type Paper, type Run } from '../reader';

/** The compiler's own code makes the PDF and its web page from papers of its fixtures; no TeX is needed. */
const ROOT = path.resolve(__dirname, '../../../../..');
const load = createRequire(path.join(ROOT, 'package.json'));
const access = (file: string) => load(path.join(ROOT, 'apps/compiler/access', file));
const quiet = { warning() {}, error() {}, fatalError() {} };
const parse = (html: string) => new DOMParser({ errorHandler: quiet }).parseFromString(html, 'text/html') as unknown as Document;
const body = (html: string, lang = 'en') => paperOf(parse(`<html lang="${lang}"><head><title>T</title></head><body><main>${html}</main></body></html>`));

interface Made { paper: Paper; /** The words of the formulas in the PDF's tags, in their order. */ inPdf: string[] }
function make(name: string): Made {
  const dir = path.join(ROOT, 'apps/server/test/fixtures/accessible', name);
  const { Pdf, Str } = access('pdf.js');
  const made = access('tag.js').tag({ pdf: fs.readFileSync(path.join(dir, 'main.pdf')), record: fs.readFileSync(path.join(dir, 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null });
  const pdf = new Pdf(made.pdf);
  const words = ({ bytes: b }: { bytes: Buffer }) => (b[0] === 0xfe && b[1] === 0xff ? Buffer.from(b.subarray(2)).swap16().toString('utf16le') : b.toString('latin1'));
  const inPdf: string[] = [];
  const walk = (ref: unknown) => {
    const x = pdf.get(ref);
    if (!(x instanceof Map) || !x.has('S')) return;
    const role = pdf.get(x.get('S')).name;
    if (role === 'TOC') return;
    const alt = pdf.get(x.get('Alt'));
    if (role === 'Formula' && alt instanceof Str) inPdf.push(words(alt));
    const kids = pdf.get(x.get('K'));
    for (const k of Array.isArray(kids) ? kids : [kids]) walk(k);
  };
  const pictures = new Map();
  access('elements.js').each(made.web.doc, (x: { role: string }) => { if (x.role === 'Figure') pictures.set(x, { type: 'image/png', data: Buffer.from('picture'), width: 160, height: 100 }); });
  const top = pdf.get(pdf.get(pdf.root().get('StructTreeRoot')).get('K'));
  for (const k of Array.isArray(top) ? top : [pdf.get(pdf.root().get('StructTreeRoot')).get('K')]) walk(k);
  return { paper: paperOf(parse(new (access('web.js').Page)(made.web, pictures).write(null))), inPdf };
}
const plain = (words: string) => words.replace(/\s+/g, ' ').trim();
const formulas = ({ pieces }: Paper) => {
  const all: string[] = [];
  for (const r of pieces.flatMap((p) => p.runs)) if (r.kind === 'math') { if (isRest(r)) all[all.length - 1] += r.text; else all.push(r.text); }
  return all.map(plain);
};
const heard = ({ pieces }: Paper) => pieces.map((p) => plain(spokenText(p)));
const looks = (paper: Paper): Look[] => {
  const all: Look[] = [];
  const walk = (l: Run['look']) => { if (l && typeof l !== 'string') { all.push(l); l.kids.forEach(walk); } };
  for (const r of [...paper.pieces.flatMap((p) => p.runs), ...paper.places.flatMap((p) => p.table?.rows.flat().flatMap((c) => c.runs) ?? [])]) walk(r.look);
  return all;
};

describe('a paper as the compiler makes it', () => {
  it.each(['elsarticle', 'details', 'conference', 'ieee', 'evidence-from-the-text', 'babel-left-in-english', 'front-in-acmart-2', 'figures-and-wide-heads', 'tabulars-that-are-none'])('%s: every formula has the words of the PDF, in its order', (name) => {
    const { paper, inPdf } = make(name);
    expect(inPdf.length).toBeGreaterThan(2);
    expect(formulas(paper)).toEqual(inPdf.map(plain));
    expect(Math.max(...paper.pieces.map((p) => spokenText(p).length))).toBeLessThan(200);
  }, 60_000);

  describe('elsarticle', () => {
    let paper: Paper;
    beforeAll(() => { paper = make('elsarticle').paper; }, 60_000);

    it('is in the order it is heard, each piece with its role', () => {
      const all = heard(paper);
      expect(all).toContain('Heading level 2. 1. Introduction');
      expect(all).toContain('Picture. Figure 1, part 1 of 2: no description by the author yet');
      const note = all.indexOf('Note. 1 Now at sea.');
      expect(all[note - 1]).toMatch(/^Ada Example Mark a/);
    });
    it('a cell comes with its names', () => {
      const all = heard(paper);
      const at = all.indexOf('Table with 6 rows and 3 columns.');
      expect(all.slice(at + 4, at + 8)).toEqual(['Small birds', 'Robin', 'Robin, What it does: sings in the morning and in the evening, and when it is warm at night', 'Robin, n: 3']);
      const table = paper.places[placeAt(paper, at)].table!;
      expect(table.rows.flat().find((c) => c.piece === at + 7)?.names.map(plain)).toEqual(['Robin', 'n']);
    });
    it('has lists of headings, formulas, tables and figures', () => {
      const e = entriesOf(paper);
      expect(e.headings.map((h) => h.text)).toEqual(['Loud Birds in Towns', 'Abstract', '1. Introduction', 'References']);
      expect(e.formulas.find((f) => f.text === 'n is greater than 0')?.times).toBe(2);
      expect(e.formulas.some((f) => f.text === 'n')).toBe(false);
      expect(e.single).toBeGreaterThan(0);
      expect(e.tables.map((t) => t.text)).toEqual(['Table 1: Tabularx.', 'Table 2: Regression.']);
      expect(e.figures.map((f) => f.isUndescribed)).toEqual([true, true, true]);
    });
    it('is searched in what is heard', () => {
      const { found, total } = findHeard(paper, '  GREATER   than ');
      expect([total, found.map((f) => f.hit)]).toEqual([2, ['greater than', 'greater than']]);
      expect(findHeard(paper, ' ').total).toBe(0);
      expect(findHeard(paper, 'e', 3)).toMatchObject({ found: { length: 3 } });
    });
    it('knows lines from the report, and asks the source for the others', () => {
      const row = (line: number, rows: number) => ({ file: 'main.tex', line, rows });
      const report = { tables: [row(20, 6), row(40, 9)], figures: [] } as unknown as AccessibleReport;
      const tables = paper.places.map((p, i) => ({ p, i })).filter(({ p }) => p.kind === 'table');
      expect(tables.map(({ i }) => lineOf(paper, i, report)?.line)).toEqual([20, 40]);
      expect(lineOf(paper, tables[0].i, null)).toBe(null);
      // a report of another run has other tables
      expect(lineOf(paper, tables[0].i, { ...report, tables: [row(20, 7)] } as unknown as AccessibleReport)).toBe(null);
      const at = heard(paper).findIndex((t) => t.startsWith('This takes two lines'));
      const queries = sourceQueries(paper, at);
      expect(queries.length).toBeGreaterThan(0);
      expect(queries.length).toBeLessThanOrEqual(4);
      expect('This takes two lines of text, so that there is a break\nsomewhere in it, and then it ends.').toMatch(new RegExp(queries[0].q));
    });
  });

  it('reads every cell of a table whose spans ask for more places than there can be', () => {
    const rows = 4000;
    const paper = body(`<table><tr><th scope="col">Loaf</th></tr>${Array.from({ length: rows }, (_, i) => `<tr><td colspan="200" rowspan="999999">bun ${i}</td></tr>`).join('')}</table>`);
    const { table } = paper.places.find((p) => p.kind === 'table')!;
    expect(table!.rows.flat().map((c) => c.runs.map((r) => r.text).join(''))).toEqual(['Loaf', ...Array.from({ length: rows }, (_, i) => `bun ${i}`)]);
    expect(table!.rows[1][0].names).toEqual(['Loaf']);
  }, 20_000);
  it('is done soon with a row of very many cells and names, and with a name as long as a page', () => {
    const wide = (names: string) => body(`<table><tr><th scope="row">${names}</th>${'<td>bun</td>'.repeat(20_000)}</tr></table>`).places.find((p) => p.kind === 'table')!.table!.rows[0];
    expect(wide('rye').at(-1)!.names).toEqual(['rye']);
    expect(wide('rye '.repeat(50_000)).at(-1)!.names.join('').length).toBeLessThan(420);
    expect(wide('rye</th><th scope="row">'.repeat(5000)).at(-1)!.names.join('').length).toBeLessThan(420);
  }, 20_000);
  it('names the cells of a long table by the heads over them, also where a head comes again', () => {
    const row = (i: number) => `<tr><th scope="row">day ${i}</th><td>${i} buns</td><td>${i} pies</td></tr>`;
    const head = (a: string, b: string) => `<tr><th scope="col">Day</th><th scope="col">${a}</th><th scope="col">${b}</th></tr>`;
    const days = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => row(from + i)).join('');
    const paper = body(`<table>${head('Sold', 'Left')}${days(0, 3000)}${head('Given', 'Burnt')}${days(3000, 6000)}</table>`);
    const { rows } = paper.places.find((p) => p.kind === 'table')!.table!;
    expect([rows[1], rows[3000], rows[3002], rows[6001]].map((r) => r.slice(1).map((c) => c.names))).toEqual([0, 2999, 3000, 5999].map((i) => (i < 3000 ? ['Sold', 'Left'] : ['Given', 'Burnt']).map((h) => [`day ${i}`, h])));
  }, 20_000);
  it.each([['cells-in-parts', 10], ['heads-said-over-boxes', 9]])('%s: a table in a cell is heard as a table too', (name, tables) => {
    const { paper } = make(name);
    expect(paper.pieces.flatMap((p) => p.runs).filter((r) => r.kind === 'role' && /^Table with \d/.test(r.text))).toHaveLength(tables);
    expect(heard(paper)).toContain(name === 'cells-in-parts' ? 'Lower, Parts: Table with 2 rows and 2 columns. rye, rye: 6; oats, oats: 7' : 'a, Turn: Table with 2 rows and 2 columns. 1, 0; 0, 1');
  });
  it('notes-in-cells-of-numbers: no formula is lost, though notes of cells come behind the table', () => {
    const { paper, inPdf } = make('notes-in-cells-of-numbers');
    expect(formulas(paper).sort()).toEqual(inPdf.map(plain).sort());
    const last = paper.places.findIndex((p) => p.kind === 'table');
    expect(paper.places.slice(last + 1).map((p) => p.kind)).toEqual(['note', 'note', 'note', 'note']);
  });

  it('is the same when it is read in turns, and stops when nobody waits for it', async () => {
    const html = `<html lang="en"><body><main>${'<p>A <math alttext="x squared"><mi>x</mi></math> here.</p>'.repeat(3000)}</main></body></html>`;
    expect(await paperInTurns(parse(html), () => false)).toEqual(paperOf(parse(html)));
    expect(await paperInTurns(parse(html), () => true)).toBe(null);
  });
});

describe('what the page may hold', () => {
  it('the role is said in the language of the paper', () => {
    expect(heard(body('<h2 id="a">Mühlen</h2>', 'de'))).toEqual(['Überschrift Ebene 2. Mühlen']);
    expect(body('<h2 id="a">Młyny</h2>', 'pl').pieces[0].runs[0]).toMatchObject({ kind: 'role', lang: 'en' });
  });
  it('the mark of a note behind a full stop is heard with the sentence before it', () => {
    const mark = (n: number) => `<a href="#note${n}" role="doc-noteref" aria-label="Note ${n}"><sup>${n}</sup></a>`;
    const notes = '<section role="doc-endnotes"><ol><li id="note1">One.</li><li id="note2">Two.</li></ol></section>';
    expect(heard(body(`<p>The mill is old.${mark(1)} It turns at night.</p>${notes}`)).slice(0, 2)).toEqual(['The mill is old. Note 1', 'It turns at night.']);
    expect(heard(body(`<p>The mill is old. ${mark(1)}<sup>,</sup>${mark(2)} It turns.</p>${notes}`)).slice(0, 2)).toEqual(['The mill is old. Note 1, Note 2', 'It turns.']);
    expect(heard(body(`<p>${mark(1)} It turns${mark(2)} at night.</p>${notes}`))[0]).toBe('Note 1 It turns Note 2 at night.');
  });
  it('a long formula is cut, and the voice still knows where it is', () => {
    const words = Array.from({ length: 90 }, (_, i) => `a sub ${i}`).join(' plus ');
    const paper = body(`<p>So <math alttext="${words}"><mi>a</mi></math> holds.</p>`);
    expect(paper.pieces.length).toBeGreaterThan(3);
    expect(formulas(paper)).toEqual([words]);
    const first = paper.pieces.find((p) => p.runs.some((r) => r.kind === 'math'))!;
    expect(first.runs[runAt(first, spokenText(first).indexOf('a sub 0') + 2)].kind).toBe('math');
  });
  it('and it is cut before a sign that joins two parts', () => {
    const side = 'the fraction a open paren t close paren over b end fraction';
    const paper = body(`<p><span class="eq"><math display="block" alttext="${[side, side, side, side].join(' plus or minus ')} equals 0"><mi>a</mi></math></span></p>`);
    const parts = heard(paper);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts.slice(1)) expect(p).toMatch(/^(plus|equals)/);
    expect(paper.pieces.at(-1)!.runs[0].display).toBe(true);
  });
  it('or else not between two words that belong together', () => {
    const paper = body(`<p><math alttext="${Array.from({ length: 40 }, (_, i) => `f open paren ${i} close paren`).join(' ')}"><mi>f</mi></math></p>`);
    for (const p of heard(paper)) expect(p).not.toMatch(/(open|close)$/);
  });
  it('a hostile page leaves nothing that runs or loads', () => {
    const paper = body(`<h1 id="a" onclick="x()">Loaves<script>evil()</script></h1><style>p{}</style>
      <p onclick="x()">Flour <img src="https://evil.example/a.png" alt="a picture" onerror="x()"/>
      <math alttext="x squared &lt;script&gt;"><mi href="javascript:x()" onclick="x()" style="background:url(https://evil.example)" class="thin evil">x</mi><maction actiontype="statusline"><mi>y</mi></maction><annotation-xml encoding="text/html"><script>evil()</script></annotation-xml><semantics><iframe src="https://evil.example"></iframe></semantics></math></p>
      <div class="pics"><img src="javascript:x()" alt="A wheel"/><img src="data:text/html,evil" alt="A mill"/><img src="data:image/png;base64,AAAA" alt="A river"/></div>
      <p><a href="javascript:x()">a link</a><object data="x"></object><svg><script>evil()</script></svg></p>`);
    expect(heard(paper).join(' ')).not.toMatch(/evil/);
    expect(heard(paper).join(' ')).toContain('x squared <script>');
    for (const l of looks(paper)) {
      expect(l.tag).toMatch(/^(math|m(row|i|n|o|text|sup|sub|subsup|under|over|underover|frac|sqrt|root|space|table|tr|td|enclose|multiscripts|prescripts|style|padded|phantom))$/);
      expect(Object.keys(l.attributes).filter((a) => /^on|href|src|style/i.test(a))).toEqual([]);
      expect(Object.values(l.attributes).join(' ')).not.toMatch(/evil|url|javascript/);
    }
    const sources = [...paper.places.map((p) => p.src), ...paper.pieces.flatMap((p) => p.runs.map((r) => r.src))].filter(Boolean);
    expect(sources).toEqual(['data:image/png;base64,AAAA']);
  });
  it('a page nested without end, or an empty one, does no harm', () => {
    expect(() => body(`${'<div>'.repeat(3000)}deep${'</div>'.repeat(3000)}`)).not.toThrow();
    expect(() => body(`<p><math alttext="m">${'<mrow>'.repeat(3000)}<mi>x</mi>${'</mrow>'.repeat(3000)}</math></p>`)).not.toThrow();
    expect(body('').pieces).toEqual([]);
    expect(paperOf(parse('<p>no main</p>')).pieces.length).toBeLessThanOrEqual(1);
  });
});
