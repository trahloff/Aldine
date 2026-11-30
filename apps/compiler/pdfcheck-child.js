/**
 * One typeset-PDF check, in a process of its own (pdfcheck.js starts it
 * with a heap limit and kills its process group at the deadline). Reads
 * the copy of the PDF named in its argument, never the project, and writes
 * one JSON object per line to stdout as it goes, so whatever it found
 * before a limit stopped it reaches the parent:
 *
 *   {t:'doc', pages}                       page count
 *   {t:'page', n, w, h, words, order, rendered, capped}
 *                                          words: [[text, x0, y0, x1, y1]] in pt from the
 *                                          page's top left, content-stream order, uncropped;
 *                                          order: indices of the words inside the page in
 *                                          reading order
 *   {t:'item', ...}                        a flagged run of words (pdfcheck-engine groupItems)
 *   {t:'strings', list}                    annotations, metadata, outlines, attachments, /ActualText, /Alt
 *   {t:'note', text}                       a limit or a missing renderer, said in the panel
 *   {t:'exempt', ids}                      items dropped at the end (overlays seen on another page)
 *   {t:'done'}
 *
 * pdf.js runs with eval off, without font loading and with its CMaps and
 * standard fonts read from the vendored copy; Ghostscript runs under
 * -dSAFER. The process has no network to use either way (the compiler's
 * network is internal).
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const engine = require('./pdfcheck-engine.js');

// stdout carries the results; pdf.js and its polyfills log with console.log
console.log = console.info = console.warn = console.error = () => {};

const opts = JSON.parse(process.argv[2] || '{}');
const deadline = Date.now() + Math.max(1000, Number(opts.budgetMs) || 50_000);
const DPI = Number(opts.dpi) || 100;
const MAX_PAGES = Math.max(1, Number(opts.maxPages) || 300);
const MAX_PIXELS = Number(opts.maxPixels) || 12_000_000;
const MAX_STRINGS = 3000;
const MAX_TEXT = 4000;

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

/** One Ghostscript render of `pages` to a PPM stream, with or without text. */
function render(file, pages, withoutText) {
  const args = [
    '-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dNOPROMPT', '-dUseCropBox', '-dShowAnnots=false',
    '-dTextAlphaBits=1', '-dGraphicsAlphaBits=1', '-dNOINTERPOLATE', `-r${DPI}`,
    ...(withoutText ? ['-dFILTERTEXT'] : []),
    '-sDEVICE=ppmraw', `-sPageList=${pageRanges(pages)}`, '-sstdout=%stderr', '-sOutputFile=-', file,
  ];
  const child = spawn(opts.gs || 'gs', args, { stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: '/tmp' } });
  child.on('error', () => {});
  return { child, frames: engine.ppmFrames(child.stdout, MAX_PIXELS) };
}

async function main() {
  const pdfjs = await import(pathToFileURL(path.join(opts.pdfjs, 'legacy/build/pdf.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(opts.pdfjs, 'legacy/build/pdf.worker.mjs')).href;
  const data = fs.readFileSync(opts.file);
  let doc;
  try {
    doc = await pdfjs.getDocument({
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
      stopAtErrors: false,
      verbosity: 0,
    }).promise;
  } catch (err) {
    out({ t: 'fatal', reason: err && err.name === 'PasswordException' ? 'The PDF is encrypted, so it was not checked.' : `pdf.js could not read the PDF (${String(err && err.message || err).slice(0, 200)}).` });
    return;
  }
  out({ t: 'doc', pages: doc.numPages });
  const limit = Math.min(doc.numPages, MAX_PAGES);
  if (doc.numPages > limit) out({ t: 'note', text: `Only the first ${limit} of ${doc.numPages} pages were checked (the page limit).` });

  let oc = null;
  try { oc = await doc.getOptionalContentConfig(); } catch { oc = null; }
  const ocVisible = (d) => (oc ? oc.isVisible(d) : true);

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
  const tooLarge = sizes.filter((s) => s.w > 0 && s.h > 0 && px(s) > MAX_PIXELS).length;
  if (tooLarge) out({ t: 'note', text: `${tooLarge} page${tooLarge === 1 ? ' is' : 's are'} too large to render at ${DPI} dpi; only their drawing attributes were checked.` });

  let a = null, b = null;
  if (opts.gs && renderable.length) {
    a = render(opts.file, renderable, false);
    b = render(opts.file, renderable, true);
  } else if (!opts.gs) {
    out({ t: 'note', text: 'Ghostscript is not available, so no page was rendered: only render mode and opacity were checked.' });
  }
  const killRenders = () => { for (const r of [a, b]) if (r) { try { r.child.kill('SIGKILL'); } catch { /* gone */ } } };
  let rendering = !!a;
  let rendered = 0;
  let nextRenderable = 0;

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
        if (fa && fb && fa.w === fb.w && fa.h === fb.h) frames = [fa, fb];
        else {
          rendering = false;
          killRenders();
          out({ t: 'note', text: `Ghostscript stopped before page ${p}; the pages from there on were checked by their drawing attributes only.` });
        }
      } catch {
        rendering = false;
        killRenders();
        out({ t: 'note', text: `Ghostscript's output could not be read from page ${p} on; those pages were checked by their drawing attributes only.` });
      }
    }
    let page, vp, ol;
    try {
      page = await doc.getPage(p);
      vp = page.getViewport({ scale: 1 });
      ol = await page.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
    } catch (err) {
      out({ t: 'note', text: `Page ${p} could not be read (${String(err && err.message || err).slice(0, 120)}), so it was not checked.` });
      continue;
    }
    const toTop = (box) => engine.boxUnder(vp.transform, box[0], box[1], box[2], box[3]);
    const fontOf = (name) => { try { return page.commonObjs.has(name) ? page.commonObjs.get(name) : null; } catch { return null; } };
    const { words, paints, capped } = engine.pageWords(pdfjs.OPS, ol, fontOf, ocVisible);
    engine.paintContext(words, paints);
    const view = page.view;
    const top = words.map((w) => toTop(w.box));

    let cmps = null;
    if (frames) {
      const [fa, fb] = frames;
      const sx = fa.w / vp.width, sy = fa.h / vp.height;
      cmps = engine.compareBoxes(fa, fb, top.map((t) => [t[0] * sx, t[1] * sy, t[2] * sx, t[3] * sy]), words.map((w) => engine.diffLevel(w.size)));
      rendered++;
      const skipped = cmps.filter((c) => !c).length;
      if (skipped) out({ t: 'note', text: `Page ${p}: ${skipped} of the largest words were judged by their drawing attributes only (more text area than the comparison reads per page).` });
    }

    const verdicts = engine.classify(words, view, view, cmps);
    seen.add(p, words.filter((w, i) => !verdicts[i] && (!cmps || !cmps[i] || cmps[i].seen)).map((w) => w.text));
    for (const item of engine.groupItems(p, words, verdicts)) {
      const id = ++itemSeq;
      const box = toTop(item.box).map(r1);
      out({ t: 'item', id, page: p, kind: item.kind, reason: item.reason, box, words: item.words, count: item.count, ...(item.drawn ? { drawn: item.drawn } : {}) });
      if ((item.kind === 'invisible' || item.kind === 'offpage') && !/^invisible text over/.test(item.reason) && item.count <= 400) hiddenItems.push({ id, page: p, words: item.words.split(' ') });
    }

    // reading order: the words inside the page, by line band then left to right
    const inside = [];
    top.forEach((t, i) => { if (t[2] > 0 && t[0] < vp.width && t[3] > 0 && t[1] < vp.height) inside.push(i); });
    const band = (i) => Math.round(((top[i][1] + top[i][3]) / 2) / Math.max(2, Math.min(12, words[i].size * 0.6)));
    inside.sort((x, y) => band(x) - band(y) || top[x][0] - top[y][0]);
    out({ t: 'page', n: p, w: r1(vp.width), h: r1(vp.height), words: words.map((w, i) => [w.text, ...top[i].map(r1)]), order: inside, rendered: !!cmps, capped });
    if (capped) out({ t: 'note', text: `Page ${p} has more than ${engine.MAX_WORDS_PER_PAGE} words; the rest of that page was not checked.` });

    try {
      const annots = await page.getAnnotations({ intent: 'display' });
      for (const an of annots.slice(0, 500)) {
        // 16: a Popup shows its parent's text, listed with the parent
        if (an.annotationType === 16) continue;
        const flags = Number(an.annotationFlags) || 0;
        const rect = Array.isArray(an.rect) && an.rect.length === 4 ? an.rect : null;
        const box = rect ? toTop(rect).map(r1) : null;
        const outside = rect ? !engine.overlap([Math.min(rect[0], rect[2]), Math.min(rect[1], rect[3]), Math.max(rect[0], rect[2]), Math.max(rect[1], rect[3])], view) : false;
        const value = Array.isArray(an.fieldValue) ? an.fieldValue.join(' ') : an.fieldValue;
        const text = [an.contentsObj && an.contentsObj.str, an.titleObj && an.titleObj.str, typeof value === 'string' ? value : '', an.alternativeText].filter((s) => typeof s === 'string' && s.trim()).join(' — ');
        if (an.file && an.file.filename) attachment(an.file, p);
        if (!text) continue;
        pushString({ where: 'annotation', page: p, box, subtype: clip(an.subtype, 40), hidden: !!(flags & 2) || !!(flags & 32), outside, text: clip(text) });
      }
    } catch { /* an annotation pdf.js cannot read is not text it shows */ }
    page.cleanup();
  }
  killRenders();
  if (stoppedAt) out({ t: 'note', text: `The check reached its time limit at page ${stoppedAt}; the pages from there on were not checked.`, stoppedAt });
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
    let seen = 0;
    const walk = (items, depth) => {
      if (!Array.isArray(items) || depth > 64) return;
      for (const it of items) {
        if (++seen > 5000) return;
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
  if (Date.now() < deadline) {
    const raw = engine.rawStrings(data, { deadline });
    for (const s of raw.strings) pushString(s);
    if (!raw.complete) out({ t: 'note', text: '/ActualText and /Alt were read only partly: the file has more of them, or more compressed data, than the check reads.' });
  }
  out({ t: 'strings', list: strings });

  const exempt = hiddenItems.filter((it) => seen.has(it.page, it.words)).map((it) => it.id);
  if (exempt.length) out({ t: 'exempt', ids: exempt });
  out({ t: 'done' });
  await doc.destroy();
}

// exit only once stdout is flushed: a pipe may be written asynchronously
const exit = (code) => process.stdout.write('', () => process.exit(code));
main().then(() => exit(0), (err) => {
  out({ t: 'fatal', reason: err instanceof RangeError || /call stack/i.test(String(err && err.message)) ? 'The PDF nests its objects too deeply to be read, so it was not checked.' : `The check failed: ${String(err && err.message || err).slice(0, 200)}` });
  exit(1);
});
