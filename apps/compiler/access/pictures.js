/**
 * The figures of a document as pictures for a page: each one cut out of its
 * page with its own content only, as SVG when it is made of lines and areas
 * (svg.js), else as a bitmap with two pixels for each of the page's. Runs
 * Ghostscript, which inherits the confinement and limits of the writer.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Pdf, Str, Stream, name, dict, number, serialise } = require('./pdf.js');
const { TextState, PATH, PAINT, DRAW } = require('./content.js');
const { boxOf } = require('./structure.js');
const { piecesOf } = require('./elements.js');
const { svgOf } = require('./svg.js');

/** Pixels of the page (CSS) for a point of the paper: 10 pt become 18 px, as the text around does. */
const SCALE = 1.8;
/** Wider pictures than the text is are bitmaps of this width at most, in the page's pixels. */
const MAX_WIDTH = 800;
const MAX_HEIGHT = 2000;
const MARGIN = 1;
const MAX_SVG = 500 * 1024;
/** From this size on a bitmap may be a JPEG, when that is less than half of it. */
const PHOTO = 200 * 1024;
/** All pictures together. */
const MAX_BYTES = 60 * 1024 * 1024;

const SHOWS = new Set(['Tj', 'TJ', "'", '"']);
const MARKS = new Set(['BDC', 'BMC', 'EMC', 'MP', 'DP']);

/** The operators of one stream with only what `owned` pieces draw; `state` goes through all streams of a page. */
function onlyOf(stream, state, owned) {
  const out = [];
  const width = (bytes) => {
    const step = state.font?.twoBytes ? 2 : 1;
    let sum = 0;
    for (let k = 0; k < bytes.length; k += step) sum += state.font ? state.font.width(step === 2 ? bytes[k] * 256 + (bytes[k + 1] || 0) : bytes[k]) * state.size + state.spacing : 0;
    return sum;
  };
  for (const o of stream.operators) {
    if (SHOWS.has(o.op)) {
      const parts = o.op === 'TJ' ? o.args[0] : [o.args[o.args.length - 1]];
      const mine = parts.map((x, i) => (x instanceof Str ? (o.owners?.[i] || []).some((p) => owned.has(p)) : null));
      if (mine.every((m) => m !== false)) { if (mine.includes(true)) out.push(stream.bytes.subarray(o.from, o.to)); continue; }
      // what is left out still moves on
      const list = parts.map((x, i) => (mine[i] === false ? (state.size ? -width(x.bytes) * 1000 / state.size : 0) : x));
      if (o.op === "'" || o.op === '"') out.push(Buffer.from('T*'));
      out.push(Buffer.concat([serialise(list), Buffer.from(' TJ')]));
    } else if (PAINT.has(o.op)) out.push(owned.has(o.owner) ? stream.bytes.subarray(o.from, o.to) : Buffer.from('n'));
    else if (DRAW.has(o.op) && !PATH.has(o.op)) { if (owned.has(o.owner)) out.push(stream.bytes.subarray(o.from, o.to)); } else if (!MARKS.has(o.op)) {
      state.apply(o);
      out.push(stream.bytes.subarray(o.from, o.to));
    }
  }
  return Buffer.concat(out.flatMap((b) => [b, Buffer.from('\n')]));
}

/** The direction in which a figure is to be read, as its caption is: 0, 90, 180 or 270 degrees. */
function turnOf(pdf, figure, page) {
  const text = (figure.float?.captions || []).flatMap(piecesOf).filter((p) => p.kind === 'G' && p.x !== undefined);
  if (!text.length) return (((pdf.get(page.dict.get('Rotate')) || 0) % 360) + 360) % 360;
  const turned = text.filter((p) => p.turned);
  if (turned.length < text.length / 2) return 0;
  const [x, y] = turned[0].turned;
  return Math.abs(y) > Math.abs(x) ? (y > 0 ? 90 : 270) : 180;
}

/** The matrix that puts `box` upright into a page from 0 0 on, `scale` times as large: { matrix, width, height }. */
function upright([x0, y0, x1, y1], turn, scale) {
  const [w, h] = [(x1 - x0) * scale, (y1 - y0) * scale];
  const k = scale;
  if (turn === 90) return { matrix: [0, -k, k, 0, -y0 * k, x1 * k], width: h, height: w };
  if (turn === 270) return { matrix: [0, k, -k, 0, y1 * k, -x0 * k], width: h, height: w };
  if (turn === 180) return { matrix: [-k, 0, 0, -k, x1 * k, y1 * k], width: w, height: h };
  return { matrix: [k, 0, 0, k, -x0 * k, -y0 * k], width: w, height: h };
}

/** A PDF of the pages in `list` ({ contents, resources, box, matrix }), with what they need of `pdf`. */
function fileOf(pdf, list) {
  const pages = pdf.add(null);
  const kids = list.map(({ contents, resources, box, matrix }) => pdf.add(dict({
    Type: name('Page'), Parent: pages, MediaBox: box, Resources: resources,
    Contents: matrix ? [pdf.addStream({}, Buffer.from(`${matrix.map(number).join(' ')} cm\n`)), contents] : contents,
  })));
  pdf.set(pages, dict({ Type: name('Pages'), Count: kids.length, Kids: kids }));
  const { trailer } = pdf;
  pdf.trailer = new Map([['Root', pdf.add(dict({ Type: name('Catalog'), Pages: pages }))]]);
  try { return pdf.save('1.7'); } finally { pdf.trailer = trailer; }
}

function ghostscript(args, left) {
  return new Promise((resolve, reject) => {
    const child = spawn('gs', ['-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dNOPROMPT', '-dShowAnnots=false', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let said = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), Math.max(left(), 1));
    child.stderr.on('data', (d) => { if (said.length < 1e6) said += d.toString('latin1'); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => { clearTimeout(timer); if (code === 0) resolve(said); else reject(new Error(`Ghostscript ended with ${code}`)); });
  });
}

/** Whether a picture is a bitmap already: its page's own content draws an image. */
function hasImage(pdf, figure) {
  return piecesOf(figure).some((p) => p.stream?.operators.some((o) => {
    if (o.op !== 'Do' || o.owner !== p) return false;
    const x = pdf.get(pdf.get(p.stream.resources.get('XObject'))?.get(o.args[0]?.name));
    return x instanceof Stream && pdf.get(x.dict.get('Subtype'))?.name === 'Image';
  }));
}

/**
 * Figure element -> { type, data, width, height }, `data` a Buffer or the text
 * of an SVG, the size in the page's pixels. One that nothing can be drawn of
 * is missing. `left()`: milliseconds until the deadline.
 */
async function pictures(pdf, placed, fonts, figures, left) {
  const out = new Map();
  const list = [];
  for (const figure of figures) {
    const page = piecesOf(figure).find((p) => p.stream?.page)?.stream.page;
    if (!page) continue;
    const owned = new Set(piecesOf(figure));
    const named = pdf.get(pdf.get(page.dict.get('Resources'))?.get('Font')) || new Map();
    const state = new TextState((n) => (named.has(n) ? fonts.info(named.get(n)) : null));
    const contents = pdf.addStream({}, Buffer.concat(placed.streams.filter((s) => s.page === page).map((s) => onlyOf(s, state, owned))));
    list.push({ figure, page, contents, resources: page.dict.get('Resources'), box: page.dict.get('MediaBox') });
  }
  if (!list.length) return out;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-web-'));
  const at = (file) => path.join(dir, file);
  try {
    fs.writeFileSync(at('cut.pdf'), fileOf(pdf, list));
    const inks = [...(await ghostscript(['-sDEVICE=bbox', at('cut.pdf')], left)).matchAll(/%%HiResBoundingBox: (\S+) (\S+) (\S+) (\S+)/g)].map((m) => m.slice(1).map(Number));
    const drawn = list.filter((x, i) => {
      const sheet = pdf.get(x.box).map((v) => pdf.get(v));
      const ink = inks[i] && inks[i][2] > inks[i][0] && inks[i][3] > inks[i][1] ? inks[i] : boxOf(pdf, x.figure);
      if (!ink || ink[2] - ink[0] <= 0 || ink[3] - ink[1] <= 0) return false;
      const box = ink.map((v, k) => (k < 2 ? Math.max(v - MARGIN, sheet[k]) : Math.min(v + MARGIN, sheet[k])));
      const turn = turnOf(pdf, x.figure, x.page);
      const size = upright(box, turn, 1);
      const scale = Math.min(SCALE, MAX_WIDTH / size.width, MAX_HEIGHT / size.height);
      const { matrix, width, height } = upright(box, turn, scale);
      Object.assign(x, { matrix, width, height, box: [0, 0, width, height] });
      return width > 0 && height > 0;
    });

    const lines = drawn.filter((x) => !hasImage(pdf, x.figure));
    if (lines.length) {
      try {
        fs.writeFileSync(at('lines.pdf'), fileOf(pdf, lines));
        await ghostscript(['-sDEVICE=pdfwrite', '-dNoOutputFonts', '-sColorConversionStrategy=RGB', '-dCompatibilityLevel=1.7', `-sOutputFile=${at('plain.pdf')}`, at('lines.pdf')], left);
        const plain = new Pdf(fs.readFileSync(at('plain.pdf')));
        plain.pages().forEach((page, i) => {
          const svg = svgOf(plain, page);
          if (svg && svg.length <= MAX_SVG) out.set(lines[i].figure, { type: 'image/svg+xml', data: svg, width: lines[i].width, height: lines[i].height });
        });
      } catch { /* all of them become bitmaps */ }
    }

    const rest = drawn.filter((x) => !out.has(x.figure));
    if (rest.length) {
      fs.writeFileSync(at('rest.pdf'), fileOf(pdf, rest));
      const bitmaps = (device, ending, more) => ghostscript([`-sDEVICE=${device}`, '-r144', '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4', '-dInterpolateControl=-1', ...more, `-sOutputFile=${at(`%d.${ending}`)}`, at('rest.pdf')], left);
      await bitmaps('png16m', 'png', []);
      const files = rest.map((_, i) => at(`${i + 1}.png`));
      if (files.some((f) => fs.statSync(f).size > PHOTO)) await bitmaps('jpeg', 'jpg', ['-dJPEGQ=88']);
      rest.forEach(({ figure, width, height }, i) => {
        const png = fs.readFileSync(files[i]);
        const jpeg = png.length > PHOTO ? fs.readFileSync(at(`${i + 1}.jpg`)) : null;
        const photo = jpeg && jpeg.length < png.length / 2;
        out.set(figure, { type: photo ? 'image/jpeg' : 'image/png', data: photo ? jpeg : png, width, height });
      });
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  let sum = 0;
  for (const { data } of out.values()) sum += data.length;
  if (sum > MAX_BYTES) throw new RangeError('the pictures are too large for one page');
  return out;
}

module.exports = { pictures };
