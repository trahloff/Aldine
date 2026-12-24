/**
 * One typeset-PDF check, in a process of its own (pdfcheck.js starts it
 * under a memory limit and kills its process group at the deadline). Reads
 * the copy of the PDF named in its argument, never the project, and writes
 * one JSON object per line to stdout as it goes, so whatever it found
 * before a limit stopped it reaches the parent:
 *
 *   {t:'doc', pages}                       page count
 *   {t:'page', n, w, h, words, order, rendered}
 *                                          words: [[text, x0, y0, x1, y1]] in pt from the
 *                                          page's top left, content-stream order, uncropped;
 *                                          order: indices of the words inside the page in
 *                                          reading order
 *   {t:'item', ...}                        a flagged run of words (pdfcheck-engine groupItems)
 *   {t:'partial', page?, reason}           a page, or the document, checked only partly
 *   {t:'strings', list}                    annotations, metadata, outlines, attachments,
 *                                          /ActualText, /Alt, text the check could not place
 *   {t:'note', text}                       said in the panel
 *   {t:'exempt', ids}                      items dropped at the end (overlays seen beside them)
 *   {t:'fatal', reason, kind}              not checked at all
 *   {t:'text', n, text}                    with `text: true`, instead of all of the above but
 *                                          doc, partial and fatal: a page's text, a line per line
 *   {t:'done'}
 *
 * pdf.js runs with eval off, without font loading and with its CMaps and
 * standard fonts read from the vendored copy; Ghostscript runs under
 * -dSAFER, stopping at the first PDF error. Before either reads the file,
 * every compressed stream is inflated and counted (engine.prescan), and a
 * PDF with a stream past the limit is not checked. The process has no
 * network to use either way (the compiler's network is internal).
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const engine = require('./pdfcheck-engine.js');

// stdout carries the results. pdf.js reports what it could not parse as a warning on console.log and
// goes on without it; those warnings are collected per page, and a page with one is checked only partly.
let pdfWarnings = [];
const BENIGN = /polyfill|@napi-rs\/canvas|Cannot load|standardFontDataUrl|fetchStandardFontData/i;
console.log = console.info = console.warn = console.error = (...args) => {
  const m = args.map(String).join(' ');
  if (!BENIGN.test(m) && pdfWarnings.length < 20) pdfWarnings.push(m.replace(/^Warning:\s*/, '').slice(0, 160));
};

const opts = JSON.parse(process.argv[2] || '{}');
const deadline = Date.now() + Math.max(1000, Number(opts.budgetMs) || 50_000);
const DPI = Number(opts.dpi) || 100;
const MAX_PAGES = Math.max(1, Number(opts.maxPages) || 300);
const MAX_PIXELS = Number(opts.maxPixels) || 12_000_000;
const MAX_STREAM_BYTES = Number(opts.maxStreamBytes) || 256 * 1024 * 1024;
const MAX_STRINGS = 3000;
const MAX_TEXT = 4000;
/** Annotation subtypes no viewer shows the /Contents of: text there is for tools only. */
const CONTENTS_UNSHOWN = new Set(['Link', 'Widget', 'PrinterMark', 'TrapNet', 'Watermark', 'Screen', 'Movie', '3D', 'Popup']);

const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const r1 = (x) => Math.round(x * 10) / 10;
const clip = (s, n = MAX_TEXT) => (typeof s === 'string' ? s.slice(0, n) : '');
let itemSeq = 0;

function pageRanges(list) {
  const parts = [];
  for (let i = 0; i < list.length;) {
    let j = i;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    parts.push(i === j ? String(list[i]) : `${list[i]}-${list[j]}`);
    i = j + 1;
  }
  return parts.join(',');
}

/** One Ghostscript render of `pages` to a PPM stream, with or without text, under its own memory limit. */
function render(file, pages, withoutText) {
  const args = [
    '-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dNOPROMPT', '-dPDFSTOPONERROR', '-dUseCropBox', '-dShowAnnots=false',
    '-dTextAlphaBits=1', '-dGraphicsAlphaBits=1', '-dNOINTERPOLATE', `-r${DPI}`,
    ...(withoutText ? ['-dFILTERTEXT'] : []),
    '-sDEVICE=ppmraw', `-sPageList=${pageRanges(pages)}`, '-sstdout=%stderr', '-sOutputFile=-', file,
  ];
  const [cmd, cmdArgs] = opts.prlimit && opts.gsMemBytes ? ['prlimit', [`--as=${opts.gsMemBytes}`, '--', opts.gs, ...args]] : [opts.gs, args];
  const child = spawn(cmd, cmdArgs, { stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp', TMPDIR: process.env.TMPDIR || '/tmp' } });
  child.on('error', () => {});
  return { child, frames: engine.ppmFrames(child.stdout, MAX_PIXELS) };
}

/** Letters and digits of a token, counted, accents and ligatures taken apart as the placed glyphs are. */
function letterCounts(tok) {
  const m = new Map();
  for (const ch of engine.baseLetters(engine.expandLigatures(tok))) if (/[\p{L}\p{N}]/u.test(ch)) m.set(ch, (m.get(ch) || 0) + 1);
  return m;
}

/** The tokens of `text` whose letters are not all left in `have` (taken out of it as they are found). */
function notPlaced(tokens, have) {
  const out = [];
  for (const tok of tokens) {
    const need = letterCounts(tok);
    if (!need.size) continue;
    let ok = true;
    for (const [ch, n] of need) if ((have.get(ch) || 0) < n) { ok = false; break; }
    if (ok) { for (const [ch, n] of need) have.set(ch, have.get(ch) - n); continue; }
    if (out.length < 2000) out.push(tok);
  }
  return out;
}

/**
 * Ghostscript's text of each page (txtwrite), one file per page in `dir`: a
 * second reader. Words it extracts that pdf.js did not place (pdf.js dropped
 * a stream it could not hold, or parses the page differently) are listed.
 */
function extractText(file, dir, last) {
  const args = ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dNOPROMPT', '-sDEVICE=txtwrite', '-dTextFormat=3', `-sPageList=1-${last}`, '-sstdout=%stderr', `-sOutputFile=${path.join(dir, 'text-%d.txt')}`, file];
  const [cmd, cmdArgs] = opts.prlimit && opts.gsMemBytes ? ['prlimit', [`--as=${opts.gsMemBytes}`, '--', opts.gs, ...args]] : [opts.gs, args];
  const child = spawn(cmd, cmdArgs, { stdio: ['ignore', 'ignore', 'ignore'], env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp', TMPDIR: process.env.TMPDIR || '/tmp' } });
  const done = new Promise((resolve) => { child.on('error', () => resolve(false)); child.on('close', (code) => resolve(code === 0)); });
  return { child, done };
}

/** This process's data limit in bytes as the kernel holds it (Linux), or null: what the check ran under. */
function dataLimit() {
  try {
    const m = /^Max data size\s+(\S+)/m.exec(fs.readFileSync('/proc/self/limits', 'utf8'));
    return m && /^\d+$/.test(m[1]) ? Number(m[1]) : null;
  } catch { return null; }
}

async function main() {
  out({ t: 'limits', dataBytes: dataLimit() });
  const data = fs.readFileSync(opts.file);
  const pre = await engine.prescan(data, { maxStreamBytes: MAX_STREAM_BYTES, deadline, maxPages: MAX_PAGES });
  if (pre.overStream) {
    out({ t: 'fatal', kind: 'limit', reason: `A stream in the PDF decodes to more than ${Math.round(MAX_STREAM_BYTES / 1024 / 1024)} MB, so it was not checked.` });
    return;
  }
  // what the pre-scan could not account for: pdf.js may drop it silently, so the check is partial
  if (!pre.scanned) out({ t: 'partial', reason: 'The streams of the PDF were read only partly before the check (its time or size budget ran out), so not all of it was checked.' });
  const MAX_PAGE_BYTES = Number(opts.maxPageBytes) || MAX_STREAM_BYTES;
  if (pre.unreadCount) out({ t: 'partial', reason: `${pre.unreadCount} stream${pre.unreadCount === 1 ? '' : 's'} could not be read before the check (${[...new Set(pre.unread)].slice(0, 3).join('; ')}), so what they hold was not checked.` });
  const pdfjs = await import(pathToFileURL(path.join(opts.pdfjs, 'legacy/build/pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(opts.pdfjs, 'legacy/build/pdf.worker.mjs')).href;
  let doc;
  let lenient = null;
  let docOptions;
  try {
    doc = await pdfjs.getDocument(docOptions = {
      data: new Uint8Array(data),
      isEvalSupported: false,
      disableFontFace: true,
      fontExtraProperties: true,
      useSystemFonts: false,
      useWorkerFetch: false,
      enableXfa: false,
      isOffscreenCanvasSupported: false,
      isImageDecoderSupported: false,
      maxImageSize: Number(opts.maxImagePixels) || 4_000_000,
      cMapUrl: `${path.join(opts.pdfjs, 'cmaps')}/`,
      cMapPacked: true,
      standardFontDataUrl: `${path.join(opts.pdfjs, 'standard_fonts')}/`,
      // an error in a page's content rejects its operator list instead of cutting it short in silence
      stopAtErrors: true,
      verbosity: 1,
    }).promise;
  } catch (err) {
    const encrypted = err && err.name === 'PasswordException';
    out({ t: 'fatal', kind: encrypted ? 'encrypted' : 'unreadable', reason: encrypted ? 'The PDF is encrypted, so it was not checked.' : `pdf.js could not read the PDF (${String(err && err.message || err).slice(0, 200)}).` });
    return;
  }
  out({ t: 'doc', pages: doc.numPages });
  const limit = Math.min(doc.numPages, MAX_PAGES);
  if (doc.numPages > limit) out({ t: 'partial', reason: `Pages ${limit + 1} to ${doc.numPages} were not checked (the limit is ${limit} pages).` });

  if (opts.text) {
    for (let p = 1; p <= limit; p++) {
      if (Date.now() > deadline) { out({ t: 'partial', page: p, reason: `The check reached its time limit at page ${p}.`, stopped: true }); break; }
      const model = pre.pages && pre.pages[p - 1];
      if (model && model.bytes > MAX_PAGE_BYTES) { out({ t: 'partial', page: p, reason: `Page ${p} draws too much to be read.` }); continue; }
      pdfWarnings = [];
      try {
        const page = await doc.getPage(p);
        const { items } = await page.getTextContent();
        out({ t: 'text', n: p, text: items.map((i) => `${i.str || ''}${i.hasEOL ? '\n' : ''}`).join('') });
        page.cleanup();
      } catch (err) { pdfWarnings.push(String(err && err.message || err).slice(0, 160)); }
      if (pdfWarnings.length) out({ t: 'partial', page: p, reason: `Page ${p}: pdf.js could not read all of it (${pdfWarnings[0]}).` });
    }
    out({ t: 'done' });
    await doc.destroy();
    return;
  }

  let oc = null;
  try { oc = await doc.getOptionalContentConfig(); } catch { oc = null; }
  // a layer pdf.js cannot resolve counts as off when the file sets a layer off for viewing
  const ocVisible = (d) => (d ? (oc ? oc.isVisible(d) : true) : !pre.viewOff);

  // page sizes first: Ghostscript is told which pages to render before any is read
  const sizes = [];
  for (let p = 1; p <= limit; p++) {
    if (Date.now() > deadline) break;
    try {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      sizes.push({ n: p, w: vp.width, h: vp.height });
    } catch { sizes.push({ n: p, w: 0, h: 0 }); }
  }
  const px = (s) => Math.ceil((s.w * DPI) / 72) * Math.ceil((s.h * DPI) / 72);
  const renderable = sizes.filter((s) => s.w > 0 && s.h > 0 && px(s) <= MAX_PIXELS).map((s) => s.n);
  for (const s of sizes) if (s.w > 0 && s.h > 0 && px(s) > MAX_PIXELS) out({ t: 'partial', page: s.n, reason: `Page ${s.n} is too large to render at ${DPI} dpi: it was checked by its drawing attributes only.` });

  let a = null, b = null;
  if (opts.gs && renderable.length) {
    a = render(opts.file, renderable, false);
    b = render(opts.file, renderable, true);
  } else if (!opts.gs) {
    out({ t: 'partial', reason: 'Ghostscript is not available, so no page was rendered: pages were checked by their drawing attributes only.' });
  }
  const texts = opts.gs && sizes.length ? extractText(opts.file, path.dirname(opts.file), sizes.length) : null;
  const placedByPage = new Map();
  const killRenders = () => { for (const r of [a, b]) if (r) { try { r.child.kill('SIGKILL'); } catch { /* gone */ } } };
  let rendering = !!a;
  let rendered = 0;
  let nextRenderable = 0;
  const stopRendering = (p, why) => {
    rendering = false;
    killRenders();
    out({ t: 'partial', page: p, reason: `${why} at page ${p}; from there on pages were checked by their drawing attributes only.` });
  };

  const seen = engine.overlaySeen();
  const hiddenItems = [];
  const strings = [];
  const pushString = (s) => { if (strings.length < MAX_STRINGS) strings.push(s); };
  let stoppedAt = null;

  for (let p = 1; p <= sizes.length; p++) {
    if (Date.now() > deadline) { stoppedAt = p; break; }
    // this page's two renders, read first: the streams stay in step whatever pdf.js makes of the page
    let frames = null;
    if (rendering && renderable[nextRenderable] === p) {
      nextRenderable++;
      try {
        const [fa, fb] = await Promise.all([a.frames.next(), b.frames.next()]);
        const s = sizes[p - 1];
        // each frame must be this page's: a page Ghostscript skipped would shift every later frame onto the wrong page
        if (engine.frameFits(fa, s.w, s.h, DPI) && engine.frameFits(fb, s.w, s.h, DPI)) frames = [fa, fb];
        else stopRendering(p, fa && fb ? 'Ghostscript\'s pages stopped matching the PDF\'s' : 'Ghostscript stopped');
      } catch {
        stopRendering(p, 'Ghostscript\'s output could not be read');
      }
    }
    // a page that draws more than the limit, its form XObjects counted in: pdf.js would hold it whole
    const model = pre.pages && pre.pages[p - 1];
    if (model && model.bytes > MAX_PAGE_BYTES) {
      out({ t: 'partial', page: p, reason: `Page ${p} draws more than ${Math.round(MAX_PAGE_BYTES / 1024 / 1024)} MB of content, so it was not checked.` });
      // what Ghostscript reads on it is still listed and checked for wording
      placedByPage.set(p, new Map());
      continue;
    }
    let page, vp, ol;
    pdfWarnings = [];
    try {
      page = await doc.getPage(p);
      vp = page.getViewport({ scale: 1 });
      ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.ENABLE });
    } catch (err) {
      // the page is checked only partly whatever follows; pdf.js, told to go on past the error, still places what it can
      out({ t: 'partial', page: p, reason: `Page ${p}: pdf.js could not read all of it (${String(err && err.message || err).slice(0, 120)}), so what it left out was not checked.` });
      try {
        lenient ??= await pdfjs.getDocument({ ...docOptions, data: new Uint8Array(data), stopAtErrors: false }).promise;
        page = await lenient.getPage(p);
        vp = page.getViewport({ scale: 1 });
        ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.ENABLE });
      } catch { continue; }
      pdfWarnings = [];
    }
    const toTop = (box) => engine.boxUnder(vp.transform, box[0], box[1], box[2], box[3]);
    const fontOf = (name) => { try { return page.commonObjs.has(name) ? page.commonObjs.get(name) : null; } catch { return null; } };
    const { words, paints, capped, placedLetters } = engine.pageWords(pdfjs.OPS, ol, fontOf, ocVisible);
    placedByPage.set(p, new Map(placedLetters));
    // content the pre-scan saw drawing, and pdf.js read none of it
    if (model && model.ink && !words.length && ol.fnArray.length <= 2) out({ t: 'partial', page: p, reason: `Page ${p}: its content streams hold drawing that pdf.js did not read, so it was not checked.` });
    engine.paintContext(words, paints);
    const view = page.view;
    const top = words.map((w) => toTop(w.box));
    if (capped) out({ t: 'partial', page: p, reason: `Page ${p} has more than ${engine.MAX_WORDS_PER_PAGE} words: the rest of it was checked only for wording.` });

    let cmps = null;
    if (frames) {
      const [fa, fb] = frames;
      const sx = fa.w / vp.width, sy = fa.h / vp.height;
      cmps = engine.compareBoxes(fa, fb, top.map((t) => [t[0] * sx, t[1] * sy, t[2] * sx, t[3] * sy]), words.map((w) => engine.diffLevel(w.size, w.attrs.mode === 0 ? w.attrs.fill : null)), words);
      rendered++;
    }

    const verdicts = engine.classify(words, view, view, cmps);
    // a copy that exempts an overlay must be readable with room to spare: its contrast twice the bar, or 96 levels
    const legible = (w, c) => !c || (c.seen && (c.contrast === null || c.contrast >= Math.min(96, 2 * engine.diffLevel(w.size, w.attrs.fill))));
    seen.add(p, words.filter((w, i) => !w.annot && !verdicts[i] && legible(w, cmps && cmps[i])).map((w) => ({ text: w.text, box: w.box, size: w.size })));
    for (const item of engine.groupItems(p, words, verdicts)) {
      const id = ++itemSeq;
      const box = toTop(item.box).map(r1);
      out({ t: 'item', id, page: p, kind: item.kind, reason: item.reason, box, words: item.words, count: item.count, ...(item.drawn ? { drawn: item.drawn } : {}) });
      if ((item.kind === 'invisible' || item.kind === 'offpage') && !/^invisible text over/.test(item.reason) && item.parts.length === item.count) hiddenItems.push({ id, page: p, parts: item.parts });
    }

    // text pdf.js extracts that the drawing did not place: a content stream whose drawing failed to parse
    let tc = null;
    try { tc = await page.getTextContent({ disableNormalization: true }); } catch { tc = null; }
    if (tc) {
      const have = placedLetters;
      const unplaced = [];
      let ubox = null;
      for (const it of tc.items) {
        if (typeof it.str !== 'string' || !it.str.trim()) continue;
        for (const tok of it.str.split(/\s+/)) {
          const need = letterCounts(tok);
          if (!need.size) continue;
          let ok = true;
          for (const [ch, n] of need) if ((have.get(ch) || 0) < n) { ok = false; break; }
          if (ok) { for (const [ch, n] of need) have.set(ch, have.get(ch) - n); continue; }
          if (unplaced.length < 2000) unplaced.push(tok);
          if (Array.isArray(it.transform)) {
            const [x, y] = [it.transform[4], it.transform[5]];
            const bx = [x, y, x + (it.width || 0), y + (it.height || Math.abs(it.transform[3]) || 0)];
            ubox = ubox ? engine.union(ubox, bx) : bx;
          }
        }
      }
      const letters = unplaced.join('').match(/\p{L}/gu) || [];
      if (letters.length >= 3) {
        const text = unplaced.join(' ');
        out({ t: 'item', id: ++itemSeq, page: p, kind: 'unplaced', reason: 'text the check could not place: the page\'s drawing failed to parse', box: ubox ? toTop(ubox).map(r1) : [0, 0, r1(vp.width), r1(vp.height)], words: text.slice(0, 400), count: unplaced.length });
        out({ t: 'partial', page: p, reason: `Page ${p}: ${unplaced.length} words pdf.js extracts were not placed by the drawing, so they were checked only for wording.` });
        pushString({ where: 'unplaced', page: p, text: clip(text) });
      }
      if (capped) pushString({ where: 'page-text', page: p, text: clip(tc.items.map((it) => it.str || '').join(' '), 200_000) });
    }

    if (pdfWarnings.length) out({ t: 'partial', page: p, reason: `Page ${p}: pdf.js could not read all of it (${pdfWarnings[0]}), so what it left out was not checked.` });
    // a page that places no word while Ghostscript draws text on it: pdf.js read something other than what is drawn
    if (!words.some((w) => !w.annot)) {
      if (frames && engine.framesDiffer(frames[0], frames[1])) out({ t: 'partial', page: p, reason: `Page ${p}: Ghostscript draws text on it that pdf.js did not place, so it was not checked.` });
      // no word placed and no render to say the page has none: nothing on it was checked
      else if (!frames && opts.gs) out({ t: 'partial', page: p, reason: `Page ${p}: pdf.js placed no text on it and it was not rendered, so it was not checked.` });
    }

    // reading order: the words inside the page, by line band then left to right; annotation
    // appearance words go out as annotation text, not page text
    const keep = [];
    const remap = new Map();
    words.forEach((w, i) => { if (!w.annot) { remap.set(i, keep.length); keep.push([w.text, ...top[i].map(r1)]); } });
    const inside = [];
    top.forEach((t, i) => { if (!words[i].annot && t[2] > 0 && t[0] < vp.width && t[3] > 0 && t[1] < vp.height) inside.push(i); });
    const band = (i) => Math.round(((top[i][1] + top[i][3]) / 2) / Math.max(2, Math.min(12, words[i].size * 0.6)));
    inside.sort((x, y) => band(x) - band(y) || top[x][0] - top[y][0]);
    out({ t: 'page', n: p, w: r1(vp.width), h: r1(vp.height), words: keep, order: inside.map((i) => remap.get(i)), rendered: !!cmps });

    try {
      const annots = await page.getAnnotations({ intent: 'display' });
      const drawn = engine.annotationWords(words);
      const texts = annots.map((an) => (an.contentsObj && an.contentsObj.str) || '');
      for (const [k, an] of annots.slice(0, 500).entries()) {
        const subtype = clip(an.subtype, 40);
        const flags = Number(an.annotationFlags) || 0;
        const rect = Array.isArray(an.rect) && an.rect.length === 4 ? an.rect : null;
        const box = rect ? toTop(rect).map(r1) : null;
        const outside = rect ? !engine.overlap([Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])], view) : false;
        const contents = (an.contentsObj && an.contentsObj.str) || '';
        // a Popup shows its parent's text; one without a parent, or with text of its own, is text no one sees
        if (an.annotationType === 16 && an.parentRect && (!contents || texts.some((t, j) => j !== k && t === contents))) continue;
        const value = Array.isArray(an.fieldValue) ? an.fieldValue.join(' ') : an.fieldValue;
        const ap = Array.isArray(an.textContent) ? an.textContent.join(' ') : '';
        const parts = [contents, an.titleObj && an.titleObj.str, typeof value === 'string' ? value : '', an.alternativeText, ap];
        const text = [...new Set(parts.filter((s) => typeof s === 'string' && s.trim()))].join(' — ');
        if (an.file && an.file.filename) attachment(an.file, p);
        const d = drawn.get(String(an.id));
        const apText = (d && d.text) || ap;
        // appearance text drawn only invisibly, or text the annotation has but does not draw
        const apHidden = !!apText.trim() && (!d || (d.hidden && !d.shown));
        const all = [text, d && d.text && !text.includes(d.text) ? d.text : ''].filter(Boolean).join(' — ');
        if (!all) continue;
        pushString({
          where: 'annotation', page: p, box, subtype, hidden: !!(flags & 2) || !!(flags & 32), outside, text: clip(all),
          ...(apHidden ? { apHidden: true } : {}),
          ...(contents.trim() && CONTENTS_UNSHOWN.has(subtype) ? { unshown: true } : {}),
        });
      }
    } catch { /* an annotation pdf.js cannot read is not text it shows */ }
    page.cleanup();
  }
  killRenders();
  // the second reader: Ghostscript's words that pdf.js did not place
  if (texts) {
    const left = Math.max(0, deadline - Date.now());
    const finished = await Promise.race([texts.done, new Promise((r) => setTimeout(() => r(null), left))]);
    if (finished === null) { try { texts.child.kill('SIGKILL'); } catch { /* gone */ } }
    if (finished !== true) out({ t: 'partial', reason: 'Ghostscript\'s text of the pages could not be read to the end, so the text was not compared with what pdf.js placed.' });
    for (const [p, have] of placedByPage) {
      let gsText = '';
      try {
        const f = path.join(path.dirname(opts.file), `text-${p}.txt`);
        if (fs.statSync(f).size <= 4 * 1024 * 1024) gsText = fs.readFileSync(f, 'utf8');
      } catch { continue; }
      const extra = notPlaced(gsText.split(/\s+/), have);
      const letters = extra.join('').match(/\p{L}/gu) || [];
      if (letters.length < 10) continue;
      const text = extra.join(' ');
      out({ t: 'item', id: ++itemSeq, page: p, kind: 'unplaced', reason: 'text Ghostscript extracts that pdf.js did not place', box: [0, 0, r1(sizes[p - 1].w), r1(sizes[p - 1].h)], words: text.slice(0, 400), count: extra.length });
      out({ t: 'partial', page: p, reason: `Page ${p}: Ghostscript extracts ${extra.length} words pdf.js did not place, so they were checked only for wording.` });
      pushString({ where: 'unplaced', page: p, text: clip(text) });
    }
  }
  if (stoppedAt) out({ t: 'partial', page: stoppedAt, reason: `The check reached its time limit at page ${stoppedAt}; the pages from there on were not checked.`, stopped: true });
  if (rendered) out({ t: 'rendered', pages: rendered });

  function attachment(f, page) {
    const bytes = f.content && f.content.length ? f.content : null;
    let text = '';
    if (bytes && bytes.length <= 1024 * 1024) {
      let printable = 0;
      const n = Math.min(bytes.length, 65536);
      for (let i = 0; i < n; i++) { const c = bytes[i]; if (c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 127)) printable++; }
      if (printable >= n * 0.95) text = Buffer.from(bytes.subarray(0, 256 * 1024)).toString('utf8');
    }
    pushString({ where: 'attachment', ...(page ? { page } : {}), name: clip(f.filename, 300), size: bytes ? bytes.length : 0, text });
  }

  try {
    const md = await doc.getMetadata();
    const info = md && md.info ? md.info : {};
    for (const [k, v] of Object.entries(info)) {
      if (k === 'Custom' && v && typeof v === 'object') {
        for (const [ck, cv] of Object.entries(v).slice(0, 100)) if (typeof cv === 'string' && cv.trim()) pushString({ where: 'info', key: clip(ck, 80), text: clip(cv) });
      } else if (typeof v === 'string' && v.trim() && !/^(PDFFormatVersion|Language|IsLinearized|IsAcroFormPresent|IsXFAPresent|IsCollectionPresent|IsSignaturesPresent)$/.test(k)) {
        pushString({ where: 'info', key: clip(k, 80), text: clip(v) });
      }
    }
    if (md && md.metadata && typeof md.metadata.getAll === 'function') {
      for (const [k, v] of Object.entries(md.metadata.getAll()).slice(0, 200)) {
        const s = Array.isArray(v) ? v.join(' ') : typeof v === 'string' ? v : '';
        if (s.trim()) pushString({ where: 'xmp', key: clip(k, 80), text: clip(s) });
      }
    }
  } catch { /* no metadata */ }
  try {
    const outline = await doc.getOutline();
    let count = 0;
    const walk = (items, depth) => {
      if (!Array.isArray(items) || depth > 64) return;
      for (const it of items) {
        if (++count > 5000) return;
        if (it && typeof it.title === 'string' && it.title.trim()) pushString({ where: 'outline', text: clip(it.title) });
        walk(it && it.items, depth + 1);
      }
    };
    walk(outline, 0);
  } catch { /* no outline */ }
  try {
    const att = await doc.getAttachments();
    if (att) for (const f of Object.values(att).slice(0, 200)) attachment(f, null);
  } catch { /* no attachments */ }
  for (const s of pre.strings) pushString(s);
  if (!pre.complete) out({ t: 'note', text: '/ActualText and /Alt were read only partly: the file has more of them, or more compressed data, than the check reads.' });
  out({ t: 'strings', list: strings });

  const exempt = hiddenItems.filter((it) => seen.has(it.page, it.parts)).map((it) => it.id);
  if (exempt.length) out({ t: 'exempt', ids: exempt });
  out({ t: 'done' });
  await doc.destroy();
  if (lenient) await lenient.destroy();
}

// exit only once stdout is flushed: a pipe may be written asynchronously
const exit = (code) => process.stdout.write('', () => process.exit(code));
main().then(() => exit(0), (err) => {
  const msg = String(err && err.message || err);
  const deep = /call stack/i.test(msg);
  const memory = /allocation failed|out of memory|Invalid array length|Cannot create a string longer/i.test(msg);
  out({
    t: 'fatal', kind: deep ? 'unreadable' : memory ? 'memory' : 'crash',
    reason: deep ? 'The PDF nests its objects too deeply to be read, so it was not checked.' : memory ? 'The check ran out of memory, so the PDF was not checked.' : `The check failed: ${msg.slice(0, 200)}`,
  });
  exit(1);
});
