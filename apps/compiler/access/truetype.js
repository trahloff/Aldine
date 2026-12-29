/** Changes to TrueType programs. */

const pad = (bytes) => Buffer.concat([bytes, Buffer.alloc(-bytes.length & 3)]);

function checksum(bytes) {
  let sum = 0;
  for (let i = 0; i + 3 < bytes.length; i += 4) sum = (sum + bytes.readUInt32BE(i)) >>> 0;
  return sum;
}

/** A program of `tables` (Map name -> bytes); `first`: the 12 bytes one of as many tables begins with. */
function program(first, tables) {
  const header = Buffer.alloc(12 + 16 * tables.size);
  first.copy(header);
  const out = [header];
  let at = header.length;
  let i = 0;
  for (const [name, bytes] of tables) {
    const whole = pad(bytes);
    header.write(name, 12 + 16 * i, 'latin1');
    header.writeUInt32BE(checksum(whole), 16 + 16 * i);
    header.writeUInt32BE(at, 20 + 16 * i);
    header.writeUInt32BE(bytes.length, 24 + 16 * i);
    out.push(whole);
    at += whole.length;
    i++;
  }
  return Buffer.concat(out);
}

/** A font has a few dozen tables, a collection a few dozen fonts; the tables of one font lie beside each other. */
const MOST = 200;

/** The tables of the font that begins at `at`: Map name -> { from, bytes }. */
function tablesAt(file, at) {
  const tables = new Map();
  if (file.readUInt16BE(at + 4) > MOST) throw new RangeError('too many tables');
  for (let i = 0; i < file.readUInt16BE(at + 4); i++) {
    const entry = at + 12 + 16 * i;
    const from = file.readUInt32BE(entry + 8);
    const bytes = file.subarray(from, from + file.readUInt32BE(entry + 12));
    tables.set(file.latin1Slice(entry, entry + 4), { from, bytes });
  }
  if ([...tables.values()].reduce((n, t) => n + t.bytes.length, 0) > 2 * file.length) throw new RangeError('tables in each other');
  return tables;
}

/** What the glyphs of a font are drawn and set by. */
const DRAWN_BY = ['glyf', 'loca', 'hmtx', 'maxp', 'cvt ', 'fpgm', 'prep'];

/**
 * The first font of a collection, which a PDF may not have for one, though
 * viewers draw it; null for any other program, and where the fonts of the
 * collection do not have all their glyphs in common.
 */
function firstOfCollection(file) {
  try {
    if (file.latin1Slice(0, 4) !== 'ttcf') return null;
    if (file.readUInt32BE(8) > MOST) return null;
    const begins = Array.from({ length: file.readUInt32BE(8) }, (_, i) => file.readUInt32BE(12 + 4 * i));
    const [own, ...others] = begins.map((at) => tablesAt(file, at));
    if (!own?.get('glyf') || !others.every((t) => DRAWN_BY.every((n) => t.get(n)?.from === own.get(n)?.from))) return null;
    return program(file.subarray(begins[0], begins[0] + 12), new Map([...own].map(([n, { bytes }]) => [n, bytes])));
  } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return null;
    throw e;
  }
}

/**
 * The program with its glyph 0 a second time, as the last glyph:
 * { bytes, glyph (its number), blank }; null when it cannot be read.
 */
function withFirstAgain(file) {
  try {
    const tables = new Map([...tablesAt(file, 0)].map(([name, { bytes }]) => [name, bytes]));
    const [maxp, head, hhea] = ['maxp', 'head', 'hhea'].map((t) => Buffer.from(tables.get(t)));
    const [loca, glyf, hmtx] = ['loca', 'glyf', 'hmtx'].map((t) => tables.get(t));
    const count = maxp.readUInt16BE(4);
    if (count > 0xfffe) return null;
    const isLong = head.readInt16BE(50) === 1;
    const place = (i) => (isLong ? loca.readUInt32BE(4 * i) : 2 * loca.readUInt16BE(2 * i));
    const places = Array.from({ length: count + 1 }, (_, i) => place(i));
    const shape = glyf.subarray(places[0], places[1]);
    const body = pad(glyf.subarray(0, places[count]));
    places[count] = body.length;
    places.push(body.length + shape.length);
    const newLoca = Buffer.alloc(4 * places.length);
    places.forEach((p, i) => newLoca.writeUInt32BE(p, 4 * i));
    head.writeInt16BE(1, 50);
    maxp.writeUInt16BE(count + 1, 4);

    const wide = hhea.readUInt16BE(34);
    const metrics = Buffer.alloc(4 * (count + 1));
    for (let i = 0; i <= count; i++) {
      const g = i === count ? 0 : i;
      metrics.writeUInt16BE(hmtx.readUInt16BE(4 * Math.min(g, wide - 1)), 4 * i);
      const bearing = g < wide ? 4 * g + 2 : 4 * wide + 2 * (g - wide);
      metrics.writeInt16BE(bearing + 1 < hmtx.length ? hmtx.readInt16BE(bearing) : 0, 4 * i + 2);
    }
    hhea.writeUInt16BE(count + 1, 34);
    for (const [name, bytes] of Object.entries({ maxp, head, hhea, loca: newLoca, glyf: Buffer.concat([body, shape]), hmtx: metrics })) tables.set(name, bytes);

    return { bytes: program(file.subarray(0, 12), tables), glyph: count, blank: !shape.length };
  } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return null;
    throw e;
  }
}

module.exports = { withFirstAgain, firstOfCollection };
