/**
 * Picture metadata and shrinking for the submission export (imageclean.ts):
 * what is taken out, what a typeset still needs, and that a shrunk PNG keeps
 * its printed size.
 */
import zlib from 'node:zlib';
import { eq, check } from './assert.mjs';
import { stripPng, stripJpeg, stripImageMetadata, shrinkPng, shrinkPngInWorker, minimalExif, pngSize, SHRINK_MAX_PIXELS } from '../src/imageclean.ts';

const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}
function ihdr(w, h, depth, type, interlace = 0) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0); b.writeUInt32BE(h, 4); b[8] = depth; b[9] = type; b[12] = interlace;
  return chunk('IHDR', b);
}
/** A PNG of `w`×`h` whose every pixel is `px` (bytes per pixel as given), filter 0. */
function png(w, h, type, px, extra = [], depth = 8, interlace = 0) {
  const row = Buffer.concat([Buffer.from([0]), ...Array.from({ length: w }, () => Buffer.from(px))]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([SIG, ihdr(w, h, depth, type, interlace), ...extra, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const chunkTypes = (buf) => {
  const out = [];
  for (let p = 8; p < buf.length;) { const len = buf.readUInt32BE(p); out.push(buf.toString('latin1', p + 4, p + 8)); p += 12 + len; }
  return out;
};
const phys = (ppm) => { const b = Buffer.alloc(9); b.writeUInt32BE(ppm, 0); b.writeUInt32BE(ppm, 4); b[8] = 1; return chunk('pHYs', b); };
const physOf = (buf) => {
  for (let p = 8; p < buf.length;) { const len = buf.readUInt32BE(p); if (buf.toString('latin1', p + 4, p + 8) === 'pHYs') return buf.readUInt32BE(p + 8); p += 12 + len; }
  return null;
};
const sizeOf = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

// ---- PNG metadata ----
const tagged = png(4, 4, 2, [10, 20, 30], [chunk('tEXt', Buffer.from('Author\0Jane Doe')), chunk('iTXt', Buffer.from('XML:com.adobe.xmp\0\0\0\0\0<x/>')), phys(3780), chunk('tIME', Buffer.alloc(7)), chunk('eXIf', Buffer.from('MM\0*'))]);
const strippedPng = stripPng(tagged);
eq(chunkTypes(strippedPng), ['IHDR', 'pHYs', 'IDAT', 'IEND'], 'text, XMP, time and EXIF chunks go; pHYs (the printed size) stays');
check(!strippedPng.includes(Buffer.from('Jane Doe')), 'the author name is gone');
check(stripPng(Buffer.from('not a png')) === null, 'not a PNG: nothing to do');
check(stripPng(tagged.subarray(0, 40)) === null, 'a truncated PNG is left to the caller as it is');

// ---- JPEG metadata ----
const seg = (marker, body) => { const b = Buffer.alloc(4); b[0] = 0xff; b[1] = marker; b.writeUInt16BE(body.length + 2, 2); return Buffer.concat([b, body]); };
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0', 'latin1')),
  seg(0xe1, Buffer.from('Exif\0\0GPS 52.5N 13.4E', 'latin1')),
  seg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<creator>Jane</creator>', 'latin1')),
  seg(0xe2, Buffer.from('ICC_PROFILE\0\x01\x01profile', 'latin1')),
  seg(0xed, Buffer.from('Photoshop 3.0\0IPTC', 'latin1')),
  seg(0xee, Buffer.from('Adobe\0d\0\0\0\0\x01', 'latin1')),
  seg(0xfe, Buffer.from('a comment', 'latin1')),
  seg(0xdb, Buffer.alloc(65, 1)),
  Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]),
]);
const strippedJpeg = stripJpeg(jpeg);
for (const gone of ['Exif', 'GPS', 'Jane', 'IPTC', 'a comment']) check(!strippedJpeg.includes(Buffer.from(gone, 'latin1')), `${gone} is gone`);
for (const kept of ['JFIF', 'ICC_PROFILE', 'Adobe']) check(strippedJpeg.includes(Buffer.from(kept, 'latin1')), `${kept} stays: it changes how the picture is drawn`);
check(strippedJpeg.subarray(-12).equals(jpeg.subarray(-12)), 'the scan data is copied byte for byte');
check(stripJpeg(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00])) === null, 'a truncated JPEG is left as it is');

eq(stripImageMetadata(png(2, 2, 0, [5])).changed, false, 'a PNG with nothing to strip is not changed');
eq(stripImageMetadata(Buffer.from('%PDF-1.5')).changed, false, 'other files pass through');

// ---- shrinking ----
const wide = png(3000, 12, 2, [200, 100, 50], [phys(11811)]); // 300 dpi
const small = shrinkPng(wide, 2000);
check(small, 'a 3000 px wide picture is shrunk');
eq(sizeOf(small), [2000, 8], 'longer side 2000, aspect kept');
eq(physOf(small), Math.round(11811 * 2000 / 3000), 'the resolution scales along, so the printed width stays');
const pixels = zlib.inflateSync(Buffer.concat(chunkTypes(small).includes('IDAT') ? [(() => { for (let p = 8; p < small.length;) { const len = small.readUInt32BE(p); if (small.toString('latin1', p + 4, p + 8) === 'IDAT') return small.subarray(p + 8, p + 8 + len); p += 12 + len; } })()] : []));
eq([...pixels.subarray(1, 4)], [200, 100, 50], 'a flat colour stays that colour');

const noPhys = shrinkPng(png(2400, 2400, 0, [128]), 1200);
eq(physOf(noPhys), Math.round((72 / 0.0254) / 2), 'without pHYs the picture was 72 dpi: half the pixels, 36 dpi');

const palette = png(2100, 2, 3, [1], [chunk('PLTE', Buffer.from([0, 0, 0, 9, 8, 7])), chunk('tRNS', Buffer.from([255, 128]))]);
const pal = shrinkPng(palette, 1050);
eq(pal[25], 6, 'a palette picture with transparency becomes RGBA');

check(shrinkPng(png(100, 100, 2, [1, 2, 3]), 2000) === null, 'a small picture is left alone');
check(shrinkPng(png(3000, 4, 2, [1, 2, 3], [], 8, 1), 2000) === null, 'an interlaced picture is left alone');
check(shrinkPng(Buffer.from('nope'), 10) === null, 'not a PNG');

// ---- a camera JPEG: no JFIF header, so EXIF says how large it prints ----
/** An EXIF body: IFD0 with Make, Orientation, X/YResolution, ResolutionUnit and a GPS pointer, in either byte order. */
function exifBody(le) {
  const tags = [[0x010f, 2, 6, 'Camera'], [0x0112, 3, 1, 6], [0x011a, 5, 1, [300, 1]], [0x011b, 5, 1, [300, 1]], [0x0128, 3, 1, 2], [0x8825, 4, 1, 0]];
  const ifdLen = 2 + 12 * tags.length + 4;
  const t = Buffer.alloc(8 + ifdLen + 64);
  const w16 = (v, o) => (le ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o));
  const w32 = (v, o) => (le ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  t.write(le ? 'II' : 'MM', 0, 'latin1'); w16(42, 2); w32(8, 4); w16(tags.length, 8);
  let data = 8 + ifdLen;
  tags.forEach(([tag, type, count, v], i) => {
    const e = 10 + 12 * i;
    w16(tag, e); w16(type, e + 2); w32(count, e + 4);
    if (type === 2) { w32(data, e + 8); t.write(`${v}\0`, data, 'latin1'); data += 8; }
    else if (type === 5) { w32(data, e + 8); w32(v[0], data); w32(v[1], data + 4); data += 8; }
    else if (type === 3) w16(v, e + 8);
    else w32(v, e + 8);
  });
  return Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), t.subarray(0, data), Buffer.from('GPS 52.5N', 'latin1')]);
}
/** The kept EXIF tags as {tag: value}. */
function exifTags(body) {
  const t = body.subarray(6);
  const le = t.toString('latin1', 0, 2) === 'II';
  const r16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const r32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  const ifd = r32(4);
  const out = {};
  for (let k = 0; k < r16(ifd); k++) {
    const e = ifd + 2 + 12 * k;
    const type = r16(e + 2);
    out[r16(e).toString(16)] = type === 5 ? [r32(r32(e + 8)), r32(r32(e + 8) + 4)] : r16(e + 8);
  }
  return out;
}
for (const le of [true, false]) {
  const camera = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe1, exifBody(le)), seg(0xdb, Buffer.alloc(65, 1)), Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9])]);
  const out = stripJpeg(camera);
  const order = le ? 'little-endian' : 'big-endian';
  for (const gone of ['Camera', 'GPS']) check(!out.includes(Buffer.from(gone, 'latin1')), `${order}: ${gone} is gone`);
  const at = out.indexOf(Buffer.from('Exif\0\0', 'latin1'));
  check(at > 0, `${order}: an EXIF block stays, as pdfTeX sizes a JPEG without JFIF by it`);
  const body = out.subarray(at, at + out.readUInt16BE(at - 2) - 2);
  eq(exifTags(body), { 112: 6, '11a': [300, 1], '11b': [300, 1], 128: 2 }, `${order}: only orientation and resolution remain, with their values`);
}
check(minimalExif(Buffer.from('Exif\0\0MM\0*\0\0\0\x08\0\0', 'latin1')) === null, 'EXIF without placement tags goes entirely');
check(minimalExif(Buffer.from('Exif\0\0junk', 'latin1')) === null, 'unreadable EXIF goes entirely');

// ---- size limits: a large picture is not decoded on the main thread, a huge one not at all ----
eq(pngSize(png(3000, 12, 2, [1, 2, 3])), { width: 3000, height: 12 }, 'the size comes from the header');
check(SHRINK_MAX_PIXELS <= 30_000_000, 'the decode cap is about 30 megapixels');
const huge = Buffer.from(png(2, 2, 2, [1, 2, 3]));
huge.writeUInt32BE(8000, 16); huge.writeUInt32BE(8000, 20);
check(shrinkPng(huge, 2000) === null, 'a 64-megapixel picture is not decoded');
// a header that promises 3000×12 with data that inflates to far more is refused, not decoded
const bomb = Buffer.concat([SIG, chunk('IHDR', ihdr(3000, 12, 8, 2)), chunk('IDAT', zlib.deflateSync(Buffer.alloc(50_000_000))), chunk('IEND', Buffer.alloc(0))]);
check(shrinkPng(bomb, 2000) === null, 'image data larger than the header promises is refused');
const viaWorker = await shrinkPngInWorker(wide, 2000);
check(viaWorker && viaWorker.equals(small), 'the worker returns what shrinkPng returns');
check(await shrinkPngInWorker(Buffer.from('nope'), 10) === null, 'and null for what it cannot shrink');

console.log('imageclean: ok');
