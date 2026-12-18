import zlib from 'node:zlib';

/**
 * Pictures as a submission should carry them: without the metadata cameras
 * and editors write (EXIF with GPS position and device, XMP with author and
 * software, comments, IPTC), and on request no larger than a paper needs.
 * Only what the typeset ignores is taken out: a JPEG keeps its JFIF header,
 * its ICC profile and the Adobe marker that says how CMYK is stored; a PNG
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

/** The JPEG without EXIF, XMP, IPTC and comments; null when it is not a JPEG this can read. */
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
  if (width * height > 100_000_000) return null;

  let inflated: Buffer;
  try { inflated = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data))); } catch { return null; }
  const bitsPerPixel = channels * depth;
  const bpp = Math.max(1, bitsPerPixel >> 3);
  const rowBytes = Math.ceil((width * bitsPerPixel) / 8);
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
