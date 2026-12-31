/**
 * Compares two PDFs page by page as Ghostscript draws them. Runs in a process
 * the writer (child.js) starts, whose confinement and limits it and
 * Ghostscript inherit.
 */
const { spawn } = require('child_process');
const path = require('path');

const DPI = 100;
/** The pixels of a page of 2.5 m² at DPI. */
const MAX_PIXELS = 40_000_000;
/** A stand-in font's letters may reach over the figure's edge by this much, in points. */
const MARGIN = 3;

/** With more pages than this that differ, they do. */
const MOST_AGAIN = 20;

class TooLarge extends Error {}

/** The pages of `file`, one after the other, or only `page` at `dpi`: { width, height, pixels }, three bytes a pixel. */
async function* drawn(file, page, dpi = DPI) {
  const child = spawn('gs', [
    '-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dNOPROMPT', '-dUseCropBox', '-dPrinted=false',
    '-dTextAlphaBits=1', '-dGraphicsAlphaBits=1', '-dNOINTERPOLATE', `-r${dpi}`,
    '-sDEVICE=ppmraw', '-sstdout=%stderr', ...(page ? [`-dFirstPage=${page}`, `-dLastPage=${page}`] : []), '-sOutputFile=-', file,
  ], { stdio: ['ignore', 'pipe', 'ignore'] });
  let failed = null;
  const ended = new Promise((resolve) => {
    child.on('error', (err) => { failed = err; resolve(); });
    child.on('close', (code) => { if (code) failed = new Error(`Ghostscript ended with ${code}`); resolve(); });
  });
  try {
    let head = Buffer.alloc(0);
    let sheet = null;
    let filled = 0;
    for await (let chunk of child.stdout) {
      while (chunk.length) {
        if (!sheet) {
          head = Buffer.concat([head, chunk]);
          const m = /^P6\s+(?:#[^\n]*\n\s*)*(\d+)\s+(\d+)\s+255\s/.exec(head.latin1Slice(0, 200));
          if (!m) { if (head.length > 200) throw new Error('Ghostscript wrote no picture'); break; }
          const [width, height] = [+m[1], +m[2]];
          if (width * height > MAX_PIXELS) throw new TooLarge();
          sheet = { width, height, pixels: Buffer.allocUnsafe(width * height * 3) };
          chunk = head.subarray(m[0].length);
          head = Buffer.alloc(0);
          filled = 0;
        }
        const taken = Math.min(chunk.length, sheet.pixels.length - filled);
        chunk.copy(sheet.pixels, filled, 0, taken);
        filled += taken;
        chunk = chunk.subarray(taken);
        if (filled === sheet.pixels.length) { yield sheet; sheet = null; }
      }
    }
    await ended;
    if (failed) throw failed;
  } finally {
    child.kill('SIGKILL');
  }
}

/** Whether a pixel of `a` is found in `b` at its place or beside it. */
function near(a, b, x, y) {
  const i = (y * a.width + x) * 3;
  for (let v = Math.max(0, y - 1); v <= Math.min(a.height - 1, y + 1); v++) {
    for (let u = Math.max(0, x - 1); u <= Math.min(a.width - 1, x + 1); u++) {
      const j = (v * a.width + u) * 3;
      if (a.pixels[i] === b.pixels[j] && a.pixels[i + 1] === b.pixels[j + 1] && a.pixels[i + 2] === b.pixels[j + 2]) return true;
    }
  }
  return false;
}

/**
 * Whether `a` and `b` differ outside `boxes` ([left, top, right, bottom] in
 * pixels). A pixel may stand one beside its place: marks part a line of text,
 * and Ghostscript rounds the place of each part.
 */
function differ(a, b, boxes) {
  if (a.width !== b.width || a.height !== b.height) return true;
  if (a.pixels.equals(b.pixels)) return false;
  const row = a.width * 3;
  for (let y = 0; y < a.height; y++) {
    if (!a.pixels.compare(b.pixels, y * row, (y + 1) * row, y * row, (y + 1) * row)) continue;
    const across = boxes.filter((box) => y >= box[1] && y < box[3]);
    for (let x = 0; x < a.width; x++) {
      const i = y * row + x * 3;
      if (a.pixels[i] === b.pixels[i] && a.pixels[i + 1] === b.pixels[i + 1] && a.pixels[i + 2] === b.pixels[i + 2]) continue;
      if (across.some((box) => x >= box[0] && x < box[2])) continue;
      if (!near(a, b, x, y) || !near(b, a, x, y)) return true;
    }
  }
  return false;
}

/** A box of the page ([left, bottom, right, top] in points) in pixels; `crop`: the part of the page that is drawn. */
const inPixels = (box, crop, dpi = DPI) => {
  const scale = dpi / 72;
  return [Math.floor((box[0] - MARGIN - crop[0]) * scale), Math.floor((crop[3] - box[3] - MARGIN) * scale), Math.ceil((box[2] + MARGIN - crop[0]) * scale), Math.ceil((crop[3] - box[1] + MARGIN) * scale)];
};

/**
 * { total, equal, standIn: [page], different: [page] }. `standIns`: a list a
 * page ({ box, crop }) of the figures drawn with a stand-in font; there, and
 * nowhere else, the page may look different.
 */
async function compare(original, tagged, standIns) {
  const out = { total: 0, equal: 0, standIn: [], different: [] };
  /** Pixels of each page. */
  const sizes = [];
  const before = drawn(original);
  const after = drawn(tagged);
  try {
    for (;;) {
      const [a, b] = await Promise.all([before.next(), after.next()]);
      if (a.done && b.done) break;
      const n = ++out.total;
      sizes.push(a.done ? Infinity : a.value.width * a.value.height);
      if (a.done || b.done) { out.different.push(n); continue; }
      if (!differ(a.value, b.value, [])) out.equal++;
      else if (differ(a.value, b.value, (standIns[n - 1] || []).map(({ box, crop }) => inPixels(box, crop)))) out.different.push(n);
      else out.standIn.push(n);
    }
  } finally {
    await Promise.allSettled([before.return(), after.return()]);
  }
  // Ghostscript draws a letter once and uses it again at places that differ by less than a pixel: which
  // place it was drawn for depends on the pages before. By itself a page depends on nothing.
  if (out.different.length <= MOST_AGAIN) {
    const still = [];
    for (const n of out.different) {
      const alone = async (dpi) => {
        const pair = await Promise.all([original, tagged].map(async (file) => { for await (const page of drawn(file, n, dpi)) return page; return null; }));
        const boxes = (standIns[n - 1] || []).map(({ box, crop }) => inPixels(box, crop, dpi));
        return pair.every(Boolean) && !differ(...pair, boxes) && { boxes };
      };
      // the hole of a small letter may close by the rounding of its place: with twice as many pixels,
      // each still at most one beside its place, it cannot
      const same = (await alone(DPI)) || (4 * sizes[n - 1] <= MAX_PIXELS && (await alone(2 * DPI)));
      if (!same) still.push(n);
      else if (same.boxes.length) out.standIn.push(n);
      else out.equal++;
    }
    out.different = still;
    out.standIn.sort((a, b) => a - b);
  }
  return out;
}

/** Whether `pages` is what compare() returns: every page counted once, and none left out. */
function isWhole(pages) {
  const isList = (list) => Array.isArray(list) && list.every((n) => Number.isInteger(n) && n > 0 && n <= pages.total);
  return !!pages && [pages.total, pages.equal].every((n) => Number.isInteger(n) && n >= 0) && isList(pages.standIn) && isList(pages.different)
    && new Set([...pages.standIn, ...pages.different]).size === pages.standIn.length + pages.different.length
    && pages.equal + pages.standIn.length + pages.different.length === pages.total;
}

/**
 * compare() in a process of its own (compare-child.js). Rejects unless that
 * one ends well with a whole answer: a comparison that was cut short says
 * nothing, least of all that the pages look the same.
 */
function compareApart(original, tagged, standIns, program = path.join(__dirname, 'compare-child.js')) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--max-old-space-size=256', program], { stdio: ['pipe', 'pipe', 'pipe'] });
    let printed = '';
    let said = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { printed += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { if (said.length < 2000) said += d; });
    child.on('error', reject);
    // it may end before it has read everything: how it ended tells more
    child.stdin.on('error', () => {});
    child.on('close', (code, signal) => {
      let answer = null;
      try { answer = JSON.parse(printed); } catch { /* cut short */ }
      if (code === 0 && answer?.tooLarge === true) reject(new TooLarge());
      else if (code === 0 && isWhole(answer?.pages)) resolve(answer.pages);
      else reject(new Error(`the pages were not compared: it ended with ${signal || code} ${said.slice(0, 1000)}`));
    });
    child.stdin.end(JSON.stringify({ original, tagged, standIns }));
  });
}

module.exports = { compare, compareApart, differ, TooLarge, DPI };
