// Runs in a worker as well as in the main thread (shrinkPngInWorker), so this
// file stays worker-safe: no relative imports and erasable TypeScript only.
import zlib from 'node:zlib';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';

/**
 * Pictures as a submission should carry them: without the metadata cameras
 * and editors write (EXIF with GPS position and device, XMP with author and
 * software, comments, IPTC), and on request no larger than a paper needs.
 * Only what the typeset ignores is taken out: a JPEG keeps its JFIF header,
 * its ICC profile, the Adobe marker that says how CMYK is stored, and of its
 * EXIF block the resolution and orientation (pdfTeX and dvipdfmx size a
 * camera JPEG without a JFIF header by its EXIF resolution); a PNG
 * keeps every chunk that affects how it is drawn (pHYs sets its size in the
 * PDF, gAMA/cHRM/sRGB/iCCP its colours).
 */

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** Text, the EXIF block and the modification time: none of them is drawn. */
const PNG_DROP = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

export const isPng = (b: Buffer) => b.length > 8 && b.subarray(0, 8).equals(PNG_SIG);
export const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

interface Chunk { type: string; data: Buffer; raw: Buffer }

function pngChunks(buf: Buffer): Chunk[] | null {
  const chunks: Chunk[] = [];
  let p = 8;
  while (p + 12 <= buf.length) {
    const len = buf.readUInt32BE(p);
    if (p + 12 + len > buf.length) return null;
    const type = buf.toString('latin1', p + 4, p + 8);
    chunks.push({ type, data: buf.subarray(p + 8, p + 8 + len), raw: buf.subarray(p, p + 12 + len) });
    p += 12 + len;
    if (type === 'IEND') return chunks;
  }
  return null;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

/** The PNG without its metadata chunks; null when it is not a PNG this can read. */
export function stripPng(buf: Buffer): Buffer | null {
  if (!isPng(buf)) return null;
  const chunks = pngChunks(buf);
  if (!chunks) return null;
  return Buffer.concat([PNG_SIG, ...chunks.filter((c) => !PNG_DROP.has(c.type)).map((c) => c.raw)]);
}

/** EXIF tags that change how a picture is placed: orientation, X and Y resolution, resolution unit. */
const EXIF_KEEP = [0x0112, 0x011a, 0x011b, 0x0128];

/**
 * An EXIF APP1 body (`Exif\0\0` and a TIFF structure) cut down to EXIF_KEEP
 * of its first IFD: no camera, no GPS, no thumbnail. Null when it holds none
 * of them or cannot be read; the segment then goes entirely.
 */
export function minimalExif(body: Buffer): Buffer | null {
  if (body.length < 14 || body.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
  const tiff = body.subarray(6);
  const le = tiff.toString('latin1', 0, 2) === 'II';
  if (!le && tiff.toString('latin1', 0, 2) !== 'MM') return null;
  const r16 = (o: number) => (le ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const r32 = (o: number) => (le ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  try {
    const ifd = r32(4);
    const n = r16(ifd);
    const kept: Array<{ tag: number; type: number; short?: number; rational?: [number, number] }> = [];
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + 12 * k;
      const tag = r16(e), type = r16(e + 2), count = r32(e + 4);
      if (!EXIF_KEEP.includes(tag) || count !== 1) continue;
      if (type === 3) kept.push({ tag, type, short: r16(e + 8) });
      else if (type === 5) { const at = r32(e + 8); kept.push({ tag, type, rational: [r32(at), r32(at + 4)] }); }
    }
    if (!kept.length) return null;
    kept.sort((a, b) => a.tag - b.tag);
    const dataAt = 8 + 2 + 12 * kept.length + 4;
    const out = Buffer.alloc(dataAt + 8 * kept.filter((k) => k.rational).length);
    const w16 = (v: number, o: number) => (le ? out.writeUInt16LE(v, o) : out.writeUInt16BE(v, o));
    const w32 = (v: number, o: number) => (le ? out.writeUInt32LE(v >>> 0, o) : out.writeUInt32BE(v >>> 0, o));
    out.write(le ? 'II' : 'MM', 0, 'latin1');
    w16(42, 2); w32(8, 4); w16(kept.length, 8);
    let data = dataAt;
    kept.forEach((k, idx) => {
      const e = 10 + 12 * idx;
      w16(k.tag, e); w16(k.type, e + 2); w32(1, e + 4);
      if (k.short !== undefined) w16(k.short, e + 8);
      else { w32(data, e + 8); w32(k.rational![0], data); w32(k.rational![1], data + 4); data += 8; }
    });
    // next IFD: none (the zeros Buffer.alloc left)
    return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), out]);
  } catch { return null; }
}

/** The JPEG without EXIF (but its placement tags), XMP, IPTC and comments; null when it is not a JPEG this can read. */
export function stripJpeg(buf: Buffer): Buffer | null {
  if (!isJpeg(buf)) return null;
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) return null;
    const marker = buf[p + 1];
    if (marker === 0xff) { p++; continue; } // fill byte
    // start of scan: the entropy-coded data and everything after are image
    if (marker === 0xda) { parts.push(buf.subarray(p)); return Buffer.concat(parts); }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { parts.push(buf.subarray(p, p + 2)); p += 2; continue; }
    const len = buf.readUInt16BE(p + 2);
    if (len < 2 || p + 2 + len > buf.length) return null;
    const seg = buf.subarray(p, p + 2 + len);
    const body = buf.subarray(p + 4, p + 2 + len);
    const ident = (s: string) => body.subarray(0, s.length).toString('latin1') === s;
    const keep =
      marker === 0xe0 ? ident('JFIF') || ident('JFXX')
        : marker === 0xe2 ? ident('ICC_PROFILE')
          : marker === 0xee ? ident('Adobe')
            : marker === 0xfe ? false
              : !(marker >= 0xe1 && marker <= 0xef);
    if (keep) parts.push(seg);
    else if (marker === 0xe1 && ident('Exif\0\0')) {
      const small = minimalExif(body);
      if (small) { const head = Buffer.from([0xff, 0xe1, 0, 0]); head.writeUInt16BE(small.length + 2, 2); parts.push(head, small); }
    }
    p += 2 + len;
  }
  return null;
}

/** The picture without metadata, or as it was when it is neither format (or unreadable). */
export function stripImageMetadata(buf: Buffer): { data: Buffer; changed: boolean } {
  const out = isPng(buf) ? stripPng(buf) : isJpeg(buf) ? stripJpeg(buf) : null;
  return out && out.length !== buf.length ? { data: out, changed: true } : { data: buf, changed: false };
}

// ---------------------------------------------------------------------------
// Shrinking a PNG
// ---------------------------------------------------------------------------

/** pdfTeX's resolution for a picture that names none: 72 dpi, in pixels per metre. */
const DEFAULT_PPM = 72 / 0.0254;

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Undo the per-row filters of a non-interlaced image: raw bytes per row. */
function unfilter(data: Buffer, width: number, height: number, bpp: number, rowBytes: number): Buffer | null {
  const out = Buffer.alloc(rowBytes * height);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const type = data[p++];
    const row = y * rowBytes;
    const prev = row - rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const raw = data[p++];
      if (raw === undefined) return null;
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const b = y > 0 ? out[prev + x] : 0;
      const c = x >= bpp && y > 0 ? out[prev + x - bpp] : 0;
      let v: number;
      switch (type) {
        case 0: v = raw; break;
        case 1: v = raw + a; break;
        case 2: v = raw + b; break;
        case 3: v = raw + ((a + b) >> 1); break;
        case 4: v = raw + paeth(a, b, c); break;
        default: return null;
      }
      out[row + x] = v & 0xff;
    }
  }
  return out;
}

/**
 * The PNG scaled down so its longer side is at most `maxSide` pixels, with
 * its pHYs resolution scaled along so the typeset draws it at the same size
 * (an \includegraphics without a width takes the size from the resolution).
 * Area-averaged, which is what downscaling a figure wants. Null when it is
 * already small enough, interlaced, or in a form this does not read; the
 * caller then keeps the original.
 */
/** Width and height of a PNG, from its header; null when it is not one. */
export function pngSize(buf: Buffer): { width: number; height: number } | null {
  if (!isPng(buf) || buf.length < 24 || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Pictures above this many pixels are not shrunk (decoding one takes seconds and gigabytes). */
export const SHRINK_MAX_PIXELS = 30_000_000;

export function shrinkPng(buf: Buffer, maxSide: number): Buffer | null {
  const chunks = isPng(buf) ? pngChunks(buf) : null;
  const ihdr = chunks?.[0];
  if (!chunks || !ihdr || ihdr.type !== 'IHDR' || ihdr.data.length !== 13) return null;
  const width = ihdr.data.readUInt32BE(0), height = ihdr.data.readUInt32BE(4);
  const depth = ihdr.data[8], colorType = ihdr.data[9], interlace = ihdr.data[12];
  if (Math.max(width, height) <= maxSide || interlace !== 0) return null;
  const channelsOf: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const channels = channelsOf[colorType];
  if (!channels || ![1, 2, 4, 8, 16].includes(depth) || (depth < 8 && colorType !== 0 && colorType !== 3) || (depth === 16 && colorType === 3)) return null;
  if (width * height > SHRINK_MAX_PIXELS) return null;

  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
  let inflated: Buffer;
  // no more than the header promises: a small file must not inflate into gigabytes
  try { inflated = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)), { maxOutputLength: height * (rowBytes + 1) }); } catch { return null; }
  const raw = unfilter(inflated, width, height, bpp, rowBytes);
  if (!raw) return null;

  // Every pixel to 8-bit samples; a palette picture becomes RGB(A) through PLTE and tRNS.
  const plte = chunks.find((c) => c.type === 'PLTE')?.data;
  const trns = chunks.find((c) => c.type === 'tRNS')?.data;
  if (colorType === 3 && !plte) return null;
  const outChannels = colorType === 3 ? (trns ? 4 : 3) : channels;
  const sample = (y: number, x: number, ch: number): number => {
    const row = y * rowBytes;
    if (depth === 8) return raw[row + x * channels + ch];
    if (depth === 16) return raw[row + (x * channels + ch) * 2]; // high byte
    const perByte = 8 / depth;
    const byte = raw[row + Math.floor(x / perByte)];
    const shift = 8 - depth * ((x % perByte) + 1);
    return (byte >> shift) & ((1 << depth) - 1);
  };
  const pixel = (y: number, x: number, ch: number): number => {
    if (colorType === 3) {
      const idx = sample(y, x, 0);
      if (ch === 3) return trns && idx < trns.length ? trns[idx] : 255;
      return plte![idx * 3 + ch] ?? 0;
    }
    const v = sample(y, x, ch);
    return depth < 8 ? Math.round((v * 255) / ((1 << depth) - 1)) : v;
  };

  const scale = maxSide / Math.max(width, height);
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
  const outRow = w * outChannels + 1;
  const outRaw = Buffer.alloc(outRow * h);
  const sums = new Float64Array(outChannels);
  for (let oy = 0; oy < h; oy++) {
    const y0 = Math.floor((oy * height) / h), y1 = Math.max(y0 + 1, Math.floor(((oy + 1) * height) / h));
    outRaw[oy * outRow] = 0; // filter: none
    for (let ox = 0; ox < w; ox++) {
      const x0 = Math.floor((ox * width) / w), x1 = Math.max(x0 + 1, Math.floor(((ox + 1) * width) / w));
      sums.fill(0);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (let ch = 0; ch < outChannels; ch++) sums[ch] += pixel(y, x, ch);
      const n = (y1 - y0) * (x1 - x0);
      for (let ch = 0; ch < outChannels; ch++) outRaw[oy * outRow + 1 + ox * outChannels + ch] = Math.round(sums[ch] / n);
    }
  }

  const outType = colorType === 3 ? (trns ? 6 : 2) : colorType;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4);
  head[8] = 8; head[9] = outType; head[10] = 0; head[11] = 0; head[12] = 0;
  // The same physical size: pixels per metre scaled with the pixels.
  const phys = chunks.find((c) => c.type === 'pHYs')?.data;
  const unitMetre = phys && phys.length === 9 && phys[8] === 1;
  const ppmX = unitMetre ? phys!.readUInt32BE(0) : DEFAULT_PPM, ppmY = unitMetre ? phys!.readUInt32BE(4) : DEFAULT_PPM;
  const physOut = Buffer.alloc(9);
  physOut.writeUInt32BE(Math.max(1, Math.round((ppmX * w) / width)), 0);
  physOut.writeUInt32BE(Math.max(1, Math.round((ppmY * h) / height)), 4);
  physOut[8] = 1;
  // Colour chunks stay; the palette and its transparency went into the pixels.
  const keepBefore = chunks.filter((c) => ['gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT'].includes(c.type) && !(c.type === 'sBIT' && (outType !== colorType || depth !== 8)));
  const keepTrns = colorType !== 3 && trns && depth === 8 ? [chunk('tRNS', trns)] : [];
  if (colorType !== 3 && trns && depth !== 8) return null; // a colour key at another depth would no longer match
  return Buffer.concat([
    PNG_SIG, chunk('IHDR', head), ...keepBefore.map((c) => c.raw), chunk('pHYs', physOut), ...keepTrns,
    chunk('IDAT', zlib.deflateSync(outRaw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** shrinkPng off the event loop: a worker per picture, ended after `timeoutMs`. Null as shrinkPng, or when the worker failed. */
export function shrinkPngInWorker(buf: Buffer, maxSide: number, timeoutMs = 60_000): Promise<Buffer | null> {
  return import('node:worker_threads').then(({ Worker }) => new Promise((resolve) => {
    const url = new URL(import.meta.url.endsWith('.ts') ? './imageclean.ts' : './imageclean.js', import.meta.url);
    const worker = new Worker(url, { workerData: { kind: 'aldine-png-shrink', png: buf, maxSide } });
    let settled = false;
    const finish = (r: Buffer | null) => { if (settled) return; settled = true; clearTimeout(timer); void worker.terminate(); resolve(r); };
    const timer = setTimeout(() => finish(null), timeoutMs);
    worker.once('message', (r: Uint8Array | null) => finish(r ? Buffer.from(r) : null));
    worker.once('error', () => finish(null));
    worker.once('exit', () => finish(null));
  }));
}

if (!isMainThread && workerData?.kind === 'aldine-png-shrink') {
  const out = shrinkPng(Buffer.from(workerData.png), workerData.maxSide);
  parentPort?.postMessage(out);
}
