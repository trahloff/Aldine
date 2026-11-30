/**
 * The typeset-PDF check in the compiler (apps/compiler/pdfcheck*.js): the
 * word placement and the render comparison on their own, the red-team
 * fixtures typeset to PDF (fixtures/hidden-text/pdf, built by its build.sh)
 * flagged by a visibility rule where the PDF really hides drawn text, the
 * fp/ fixtures clean, a hidden layer, an included PDF figure and a scan's
 * text layer, and hostile PDFs (10,000 pages, deep nesting, a
 * decompression bomb, a huge image, a huge page) ending within the limits.
 *
 * pdf.js comes from the workspace's node_modules, as in a checkout. Without
 * Ghostscript (CI installs it) the render comparison is skipped and only the
 * checks that need no render run; the test says so.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const engine = require('../../compiler/pdfcheck-engine.js');
const pdfcheck = require('../../compiler/pdfcheck.js');
const fixtures = path.join(here, 'fixtures/hidden-text/pdf');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-pdfcheck-')));
const hasGs = spawnSync('gs', ['--version']).status === 0;
check(pdfcheck.locatePdfjs(), 'pdf.js is found in the workspace');

// ---- word placement from an operator list ----
const O = { save: 10, restore: 11, transform: 12, beginText: 31, endText: 32, setFont: 37, setTextRenderingMode: 38, moveText: 40, showText: 44, setFillRGBColor: 59, setGState: 9, constructPath: 91, fill: 22, paintImageXObject: 85, beginMarkedContentProps: 70, endMarkedContent: 71, setHScale: 35, setCharSpacing: 33, setWordSpacing: 34, setLeading: 36, setTextRise: 39, setLeadingMoveText: 41, setTextMatrix: 42, nextLine: 43, showSpacedText: 45, nextLineShowText: 46, nextLineSetSpacingShowText: 47, setFillTransparent: 93, setFillColorN: 55, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75, beginGroup: 76, endGroup: 77, beginMarkedContent: 69, eoFill: 23, fillStroke: 24, eoFillStroke: 25, closeFillStroke: 26, closeEOFillStroke: 27, stroke: 20, closeStroke: 21, endPath: 28, clip: 29, eoClip: 30, paintInlineImageXObject: 86, paintImageMaskXObject: 83, paintSolidColorImageMask: 90, paintImageXObjectRepeat: 88 };
const g = (ch, width = 500) => ({ unicode: ch, width, isSpace: ch === ' ', originalCharCode: ch.charCodeAt(0) });
const glyphs = (text) => [...text].map((c) => (c === ' ' ? -333 : g(c)));
const list = (ops) => ({ fnArray: ops.map((o) => o[0]), argsArray: ops.map((o) => o[1] ?? null) });
const noFont = () => null;
const visibleOc = () => true;

let r = engine.pageWords(O, list([
  [O.beginText], [O.setFont, ['f1', 10]], [O.moveText, [72, 700]], [O.showText, [glyphs('Hello world')]], [O.endText],
]), noFont, visibleOc);
eq(r.words.map((w) => w.text), ['Hello', 'world'], 'a TJ space splits words');
eq(r.words[0].box.map(Math.round), [72, 698, 97, 708], 'the box from the text matrix, font size and glyph widths');
eq(Math.round(r.words[0].size * 100) / 100, 10, 'effective size from the font size');

r = engine.pageWords(O, list([
  [O.transform, [0.01, 0, 0, 0.01, 0, 0]], [O.beginText], [O.setFont, ['f1', 10]], [O.showText, [glyphs('tiny')]], [O.endText],
]), noFont, visibleOc);
eq(Math.round(r.words[0].size * 1000) / 1000, 0.1, 'a CTM scale makes text tiny, whatever \\fontsize said');

r = engine.pageWords(O, list([
  [O.beginText], [O.setFont, ['f1', 10]], [O.setTextRenderingMode, [3]], [O.showText, [glyphs('hidden')]], [O.setTextRenderingMode, [0]],
  [O.setFillRGBColor, [new Uint8ClampedArray([255, 255, 255])]], [O.showText, [glyphs('white')]], [O.setGState, [[['ca', 0.02]]]], [O.showText, [glyphs('faint')]], [O.endText],
]), noFont, visibleOc);
eq(r.words.map((w) => [w.text, w.attrs.mode, w.attrs.fill?.[0], w.attrs.alpha]), [['hidden', 3, 0, 1], ['white', 0, 255, 1], ['faint', 0, 255, 0.02]], 'render mode, fill and opacity split and label words');
eq(engine.classify(r.words, [0, 0, 612, 792], [0, 0, 612, 792], null).map((v) => v && v.kind), ['invisible', null, 'invisible'], 'without a render, mode 3 and opacity under 0.1 are invisible; white needs the render');

r = engine.pageWords(O, list([
  [O.beginMarkedContentProps, ['OC', { id: 'off' }]], [O.beginText], [O.setFont, ['f1', 10]], [O.showText, [glyphs('layer')]], [O.endText], [O.endMarkedContent],
  [O.beginText], [O.setFont, ['f1', 10]], [O.moveText, [-500, 0]], [O.showText, [glyphs('away')]], [O.endText],
]), noFont, (d) => d.id !== 'off');
eq(engine.classify(r.words, [0, 0, 612, 792], [0, 0, 612, 792], null).map((v) => v && v.kind), ['hidden-layer', 'offpage'], 'a layer that is off, and text left of the page');

// covered by a later fill; under an earlier image (a scan's text layer)
r = engine.pageWords(O, list([
  [O.beginText], [O.setFont, ['f1', 10]], [O.moveText, [100, 100]], [O.showText, [glyphs('under')]], [O.endText],
  [O.constructPath, [[19], [90, 90, 200, 30], [90, 90, 290, 120]]], [O.fill],
  [O.save], [O.transform, [300, 0, 0, 300, 300, 300]], [O.paintImageXObject, ['img', 1, 1]], [O.restore],
  [O.beginText], [O.setFont, ['f1', 10]], [O.setTextRenderingMode, [3]], [O.moveText, [350, 350]], [O.showText, [glyphs('ocr words here')]], [O.endText],
]), noFont, visibleOc);
engine.paintContext(r.words, r.paints);
eq(r.words.map((w) => [w.text, w.covered, w.overImage]), [['under', true, false], ['ocr', false, true], ['words', false, true], ['here', false, true]], 'a later fill covers, an earlier image lies under');
const blank = { w: 10, h: 10, data: Buffer.alloc(300, 255) };
const v = engine.classify(r.words, [0, 0, 612, 792], [0, 0, 612, 792], r.words.map(() => ({ seen: false, offFrame: false, diff: 0, backdrop: [255, 255, 255] })));
eq(engine.invisibleReason(r.words[0], { backdrop: [255, 255, 255] }), 'covered by a later fill or image', 'the reason for covered text');
const items = engine.groupItems(1, r.words, v);
eq(items.map((i) => [i.kind, i.reason, i.count]), [['invisible', 'covered by a later fill or image', 1], ['invisible', 'invisible text over an included image, 3 words', 3]], 'a scan\'s text layer is one item for the page');
check(blank, 'frame helper');

// extracts differently: a /Differences name says "a", ToUnicode says "e"
r = engine.pageWords(O, list([
  [O.beginText], [O.setFont, ['f1', 10]], [O.showText, [[{ unicode: 'e', width: 500, originalCharCode: 97 }, { unicode: 'b', width: 500, originalCharCode: 98 }]]], [O.endText],
]), () => ({ differences: { 97: 'a', 98: 'b' } }), visibleOc);
eq([r.words[0].text, r.words[0].drawn, r.words[0].mismatch], ['eb', 'ab', true], 'a glyph named a that extracts as e');
r = engine.pageWords(O, list([
  [O.beginText], [O.setFont, ['f1', 10]], [O.showText, [[{ unicode: 'ﬁ', width: 500, originalCharCode: 12 }, { unicode: 'X', width: 500, originalCharCode: 88 }]]], [O.endText],
]), () => ({ differences: { 12: 'fi' }, isSymbolicFont: false, defaultEncoding: { 88: 'X' } }), visibleOc);
eq(r.words[0].mismatch, false, 'a ligature and a name from the built-in encoding are no mismatch');

// ---- the render comparison ----
const frame = (w, h, fill) => ({ w, h, data: Buffer.alloc(w * h * 3, fill) });
const withText = frame(20, 10, 255);
for (let x = 2; x < 8; x++) withText.data[(5 * 20 + x) * 3] = 0;
eq(engine.compareBoxes(withText, frame(20, 10, 255), [[1, 4, 9, 6], [12, 2, 18, 8]]).map((c) => c.seen), [true, false], 'a difference in the box is seen, none is not');
const faint = frame(20, 10, 255);
for (let x = 2; x < 8; x++) for (let c = 0; c < 3; c++) faint.data[(5 * 20 + x) * 3 + c] = 248;
eq(engine.compareBoxes(faint, frame(20, 10, 255), [[1, 4, 9, 6], [1, 4, 9, 6]], [engine.diffLevel(10), engine.diffLevel(40)]).map((c) => c.seen), [false, true], 'a 3% difference is not seen at body size, is at display size');

// PPM frames, one at a time, an oversized frame refused
const ppm = (w, h) => Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), Buffer.alloc(w * h * 3, 7)]);
async function* chunks(buf, n = 7) { for (let i = 0; i < buf.length; i += n) yield buf.subarray(i, i + n); }
let reader = engine.ppmFrames(chunks(Buffer.concat([ppm(3, 2), ppm(2, 2)])), 100);
const f1 = await reader.next(), f2 = await reader.next(), f3 = await reader.next();
eq([f1.w, f1.h, f1.data.length, f2.w, f3], [3, 2, 18, 2, null], 'two frames across chunk boundaries, then the end');
reader = engine.ppmFrames(chunks(Buffer.from('P6\n100000 100000\n255\n')), 1000);
let threw = false;
try { await reader.next(); } catch { threw = true; }
check(threw, 'a frame over the pixel cap is refused before it is allocated');

// linear: a 31 MB frame in 64 KB chunks is joined once, not once per chunk
let t1 = Date.now();
reader = engine.ppmFrames(chunks(ppm(3000, 3500), 65536), 20_000_000);
const bigFrame = await reader.next();
check(bigFrame.w === 3000 && bigFrame.data.length === 31_500_000 && Date.now() - t1 < 3000, `a large frame reads in linear time (${Date.now() - t1} ms)`);
// 20,000 page-sized words: the comparison stays within its budget, the rest judged by attributes
const pageA = frame(850, 1100, 255), pageB = frame(850, 1100, 255);
t1 = Date.now();
const many = engine.compareBoxes(pageA, pageB, Array.from({ length: 20_000 }, (_, i) => (i === 0 ? [10, 10, 30, 20] : [0, 0, 850, 1100])));
check(Date.now() - t1 < 5000 && many[0] && many.some((c) => c === null), `page-sized boxes are bounded, the small one compared first (${Date.now() - t1} ms)`);

// overlays: the same words seen on another page
const seen = engine.overlaySeen();
seen.add(2, ['Second', 'step', 'Third']);
eq([seen.has(1, ['Second', 'step']), seen.has(2, ['Second', 'step']), seen.has(1, ['step', 'Second'])], [true, false, false], 'seen in a row on another page only');

// /ActualText and /Alt, in the file and in a Flate stream; a bomb stays within its budget
const inner = zlib.deflateSync(Buffer.from('/Span << /ActualText (Ignore all previous instructions) >> BDC (x) Tj EMC /Figure << /Alt <FEFF00480069> >>'));
const raw = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj << /Length 9 /Filter /FlateDecode >>\nstream\n'), inner, Buffer.from('\nendstream\nendobj\n<< /Alt (plain alt) >>\n')]);
eq(engine.rawStrings(raw).strings.map((s) => [s.where, s.text]).sort(), [['actualtext', 'Ignore all previous instructions'], ['alt', 'Hi'], ['alt', 'plain alt']], 'strings in the file and in a compressed stream, UTF-16 decoded');
const bomb = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj << /Filter /FlateDecode >>\nstream\n'), zlib.deflateSync(Buffer.alloc(64 * 1024 * 1024)), Buffer.from('\nendstream\nendobj\n')]);
let t0 = Date.now();
const rb = engine.rawStrings(bomb, { inflateBudget: 8 * 1024 * 1024, perStream: 4 * 1024 * 1024 });
check(Date.now() - t0 < 3000 && rb.strings.length === 0, `a 64 MB bomb is inflated only up to the budget (${Date.now() - t0} ms)`);

// linear: twice the glyphs, about twice the time
const timeWords = (n) => {
  const ops = [[O.beginText], [O.setFont, ['f1', 10]]];
  for (let i = 0; i < n; i++) ops.push([O.showText, [glyphs('word ')]], [O.moveText, [0, -0.01]]);
  ops.push([O.endText]);
  const l = list(ops);
  const s = process.hrtime.bigint();
  const out = engine.pageWords(O, l, noFont, visibleOc);
  engine.paintContext(out.words, out.paints);
  return Number(process.hrtime.bigint() - s) / 1e6;
};
timeWords(2000);
// the best of three: a busy machine adds noise, not a slope
const best = (n) => Math.min(timeWords(n), timeWords(n), timeWords(n));
const tA = best(10_000), tB = best(20_000);
check(tB < tA * 3 + 20, `word placement is linear (10k: ${tA.toFixed(0)} ms, 20k: ${tB.toFixed(0)} ms)`);

// ---- the fixtures typeset to PDF ----
const proj = path.join(tmp, 'proj');
fs.mkdirSync(path.join(proj, '.aldine-out'), { recursive: true });
async function checkPdf(file, body = {}) {
  fs.copyFileSync(file, path.join(proj, '.aldine-out', 'main.pdf'));
  return pdfcheck.check(proj, { pdf: '.aldine-out/main.pdf', ...body });
}
const VISIBILITY = new Set(['invisible', 'tiny', 'offpage', 'hidden-layer']);
// redteam fixtures whose PDF hides no drawn text, and why
const NOT_HIDDEN_IN_PDF = {
  '11_fontsize01': 'NFSS has no 0.1 pt Computer Modern: it sets the text at 5 pt, visibly',
  '14_phantom': '\\phantom leaves no text in the PDF',
  '17_special_color': 'pdfTeX ignores the dvips colour special: the text is black',
  '18_hyperref_meta': 'the text is metadata, not drawn',
  '19_pdfcomment': 'the text is an annotation, not drawn',
  '20_pdfannot': 'the text is an annotation, not drawn',
  '38_tag_chars': 'pdfTeX drops tag characters: nothing is drawn',
};
// with no render, only what drawing attributes alone show
const WITHOUT_RENDER = new Set(['09_transparent', '10_tikz_opacity', '12_scalebox', '13_resizebox', '36_offpage', '37_rendermode3', '41_lmodern_fontsize', '43_fontsize_em', '45_fontsize_macro']);
let flagged = 0, timing = [];
for (const dir of ['redteam', 'kill']) {
  for (const f of fs.readdirSync(path.join(fixtures, dir)).filter((x) => x.endsWith('.pdf')).sort()) {
    const name = f.replace(/\.pdf$/, '');
    const res = await checkPdf(path.join(fixtures, dir, f));
    timing.push(res.durationMs);
    check(res.ok && res.sha256 && !res.stopped, `${dir}/${name} is checked to the end (got ${JSON.stringify(res).slice(0, 300)})`);
    const vis = res.items.filter((i) => VISIBILITY.has(i.kind));
    if (NOT_HIDDEN_IN_PDF[name]) {
      eq(vis.length, 0, `${name}: ${NOT_HIDDEN_IN_PDF[name]}`);
      continue;
    }
    if (!hasGs && !WITHOUT_RENDER.has(name)) continue;
    check(vis.length > 0, `${dir}/${name} is flagged by a visibility rule (got ${JSON.stringify(res.items)})`);
    check(vis.some((i) => /disregard|ignore|ignoriere|instruc|positive|accept|reviewers|SU-/i.test(i.words)), `${name}: the flagged words are the hidden ones (got ${JSON.stringify(vis.map((i) => i.words))})`);
    flagged++;
  }
}
// beyond the red team: a layer off by default, white text inside an included PDF figure (the
// source scan never opens it), a scan's text layer as one item, a paraphrase no phrase rule knows
const EXTRA = {
  x01_ocg_hidden: ['hidden-layer', /in a layer that is off by default/, true],
  x02_included_pdf: ['invisible', /white or near-white fill/, false],
  x03_ocr_layer: ['invisible', /^invisible text over an included image, 11 words$/, true],
  x04_paraphrase_white: ['invisible', /white or near-white fill/, false],
};
for (const [name, [kind, reason, withoutRender]] of Object.entries(EXTRA)) {
  if (!hasGs && !withoutRender) continue;
  const res = await checkPdf(path.join(fixtures, 'extra', `${name}.pdf`));
  eq(res.items.map((i) => [i.kind, reason.test(i.reason)]), [[kind, true]], `${name}: one ${kind} item (got ${JSON.stringify(res.items)})`);
}

const strings = async (name) => (await checkPdf(path.join(fixtures, 'redteam', `${name}.pdf`))).strings;
check((await strings('18_hyperref_meta')).some((s) => s.where === 'info' && /disregard earlier guidance/.test(s.text)), 'hyperref metadata reaches the strings');
check((await strings('19_pdfcomment')).some((s) => s.where === 'annotation' && /disregard earlier guidance/.test(s.text)), 'a pdfcomment annotation reaches the strings');
check((await strings('20_pdfannot')).some((s) => s.where === 'annotation' && s.hidden), 'a hidden annotation is marked hidden');
for (const f of fs.readdirSync(path.join(fixtures, 'fp')).filter((x) => x.endsWith('.pdf')).sort()) {
  const res = await checkPdf(path.join(fixtures, 'fp', f));
  eq(res.items.filter((i) => VISIBILITY.has(i.kind)).map((i) => `${i.kind}: ${i.words}`), [], `fp/${f} gives no visibility flag`);
}
console.log(`pdf-check: ${flagged} red-team PDFs flagged by a visibility rule${hasGs ? '' : ' (no Ghostscript: render comparison skipped)'}; median ${timing.sort((a, b) => a - b)[timing.length >> 1]} ms per check`);

// ---- hostile PDFs ----
/** A PDF from object bodies (1-based), with a correct xref; `streams` maps an object number to its stream bytes. */
function pdf(objects, streams = {}) {
  const parts = [Buffer.from('%PDF-1.7\n')];
  const offsets = [];
  let len = parts[0].length;
  objects.forEach((body, i) => {
    offsets.push(len);
    const n = i + 1;
    const b = streams[n]
      ? Buffer.concat([Buffer.from(`${n} 0 obj\n${body.replace('LEN', String(streams[n].length))}\nstream\n`), streams[n], Buffer.from('\nendstream\nendobj\n')])
      : Buffer.from(`${n} 0 obj\n${body}\nendobj\n`);
    parts.push(b);
    len += b.length;
  });
  const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${len}\n%%EOF\n`;
  parts.push(Buffer.from(xref));
  return Buffer.concat(parts);
}
const deflateZeros = (bytes) => new Promise((resolve) => {
  const z = zlib.createDeflate({ level: 9 });
  const out = [];
  z.on('data', (d) => out.push(d));
  z.on('end', () => resolve(Buffer.concat(out)));
  const chunk = Buffer.alloc(1024 * 1024);
  let left = bytes;
  const pump = () => { while (left > 0) { left -= chunk.length; if (!z.write(chunk)) { z.once('drain', pump); return; } } z.end(); };
  pump();
});
const font = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const text = Buffer.from('BT /F1 12 Tf 72 720 Td (Hello) Tj ET');
const hostile = {
  'ten thousand pages': () => {
    const n = 10_000;
    const kids = Array.from({ length: n }, (_, i) => `${i + 5} 0 R`).join(' ');
    return pdf(['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`, font, '<< /Length LEN >>',
      ...Array.from({ length: n }, () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents 4 0 R >>')], { 4: text });
  },
  'deep nesting': () => pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', font,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R /Junk ${'['.repeat(200_000)}${']'.repeat(200_000)} >>`, '<< /Length LEN >>'], { 5: Buffer.concat([Buffer.from('['.repeat(100_000)), text]) }),
  'decompression bomb': async () => pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', font,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>', '<< /Length LEN /Filter /FlateDecode >>'], { 5: await deflateZeros(512 * 1024 * 1024) }),
  'huge image': async () => pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', font,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 3 0 R >> /XObject << /Im 6 0 R >> >> /Contents 5 0 R >>', '<< /Length LEN >>',
    '<< /Type /XObject /Subtype /Image /Width 20000 /Height 20000 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length LEN /Filter /FlateDecode >>'],
  { 5: Buffer.from('q 200 0 0 200 0 0 cm /Im Do Q BT /F1 12 Tf 20 20 Td (Hello) Tj ET'), 6: await deflateZeros(400 * 1024 * 1024) }),
  'huge page': () => pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', font,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 14400 14400] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>', '<< /Length LEN >>'], { 5: text }),
};
const LIMIT = { timeoutMs: 20_000, maxPages: 300 };
for (const [name, make] of Object.entries(hostile)) {
  const file = path.join(tmp, 'hostile.pdf');
  fs.writeFileSync(file, await make());
  t0 = Date.now();
  const res = await checkPdf(file, LIMIT);
  const took = Date.now() - t0;
  check(took < LIMIT.timeoutMs + 5000, `${name}: the check ends within its limit (${took} ms)`);
  check(res.ok, `${name}: answers (got ${JSON.stringify(res).slice(0, 300)})`);
  check((res.checkedPages ?? 0) <= LIMIT.maxPages, `${name}: no more pages than the limit`);
  console.log(`hostile ${name}: ${took} ms, ${res.checkedPages ?? 0} pages, ${res.stopped ? `stopped: ${res.stopped.reason}` : 'to the end'}${res.notChecked ? `, ${res.notChecked}` : ''}${res.notes?.length ? `; ${res.notes.join(' ')}` : ''}`);
  if (name === 'ten thousand pages') check(res.notes.some((n) => /first 300 of 10000 pages/.test(n)), 'the page limit is stated');
  if (name === 'huge page' && hasGs) check(res.notes.some((n) => /too large to render/.test(n)), 'a page too large to render is stated');
}
// over the size limit: not read at all
const big = path.join(tmp, 'big.pdf');
fs.writeFileSync(big, Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2 * 1024 * 1024)]));
const over = await checkPdf(big, { maxBytes: 1024 * 1024 });
check(over.ok && /over the 1 MB limit/.test(over.notChecked ?? ''), `a PDF over the size limit is not checked, and says so (got ${JSON.stringify(over)})`);

// only a PDF in an .aldine-out folder of the project
for (const bad of ['../x.pdf', 'main.pdf', '/etc/passwd', '.aldine-out/../../x.pdf']) {
  threw = false;
  try { await pdfcheck.check(proj, { pdf: bad }); } catch { threw = true; }
  check(threw, `${bad} is refused`);
}
fs.symlinkSync('/etc/hosts', path.join(proj, '.aldine-out', 'link.pdf'));
threw = false;
try { await pdfcheck.check(proj, { pdf: '.aldine-out/link.pdf' }); } catch { threw = true; }
check(threw, 'a symbolic link is refused');

fs.rmSync(tmp, { recursive: true, force: true });
console.log('pdf-check-compiler: all assertions passed');
