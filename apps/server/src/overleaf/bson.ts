/**
 * A reader for BSON, the format mongodump writes, for the Overleaf importer.
 * It reads and never writes. The bytes come from another system, so every
 * length is checked against its document before it is used.
 *
 * ObjectIds become their 24 hex digits, dates Date, binary data Buffer.
 */

export class BsonError extends Error {}

export type BsonDoc = { [key: string]: any };

const MAX_DEPTH = 120;
/** MongoDB's own limit is 16 MB, plus what its tools add around a document. */
export const MAX_DOC_BYTES = 17 * 1024 * 1024;

const bad = (what: string): never => { throw new BsonError(`the database dump is damaged: ${what}`); };

/** Where the value of type `type` at `at` ends; `end` is the end of its document. */
function valueEnd(b: Buffer, type: number, at: number, end: number): number {
  const need = (n: number) => { if (at + n > end) bad('a value runs past its document'); return at + n; };
  const sized = (extra: number) => {
    need(4);
    const n = b.readInt32LE(at);
    if (n < 0 || at + 4 + extra + n > end) bad('a length does not fit its document');
    return at + 4 + extra + n;
  };
  const cstring = (from: number) => {
    const z = b.indexOf(0, from);
    if (z < 0 || z >= end) bad('a name has no end');
    return z + 1;
  };
  switch (type) {
    case 0x01: case 0x09: case 0x11: case 0x12: return need(8);
    case 0x02: case 0x0d: case 0x0e: return sized(0);
    case 0x03: case 0x04: case 0x0f: {
      need(4);
      const n = b.readInt32LE(at);
      if (n < 5 || at + n > end) bad('a nested document does not fit');
      return at + n;
    }
    case 0x05: return sized(1);
    case 0x06: case 0x0a: case 0x7f: case 0xff: return at;
    case 0x07: return need(12);
    case 0x08: return need(1);
    case 0x0b: return cstring(cstring(at));
    case 0x0c: { const s = sized(0); if (s + 12 > end) bad('a value runs past its document'); return s + 12; }
    case 0x10: return need(4);
    case 0x13: return need(16);
    default: return bad(`unknown value type ${type}`);
  }
}

function readValue(b: Buffer, type: number, at: number, to: number, drop: ReadonlySet<string> | undefined, depth: number): any {
  switch (type) {
    case 0x01: return b.readDoubleLE(at);
    case 0x02: case 0x0d: case 0x0e: return b.toString('utf8', at + 4, Math.max(at + 4, to - 1));
    case 0x03: return readDoc(b, at, to, drop, depth + 1);
    case 0x04: return Object.values(readDoc(b, at, to, drop, depth + 1));
    case 0x05: return Buffer.from(b.subarray(at + 5, to));
    case 0x07: return b.toString('hex', at, to);
    case 0x08: return b[at] !== 0;
    case 0x09: return new Date(Number(b.readBigInt64LE(at)));
    case 0x0a: case 0x06: return null;
    case 0x10: return b.readInt32LE(at);
    case 0x11: case 0x12: return Number(b.readBigInt64LE(at));
    default: return undefined; // regular expressions, code, Decimal128: Overleaf stores none
  }
}

/** What every document inherits: nothing by name, so that a field called __proto__ is only a field.
 *  As text it is empty, where a hostile database has a document in place of a word. */
const BARE = Object.freeze(Object.assign(Object.create(null), { [Symbol.toPrimitive]: () => '' }));

function readDoc(b: Buffer, at: number, end: number, drop: ReadonlySet<string> | undefined, depth: number): BsonDoc {
  if (depth > MAX_DEPTH) bad('it is nested too deeply');
  const out: BsonDoc = Object.create(BARE);
  let p = at + 4;
  const last = end - 1;
  while (p < last) {
    const type = b[p++];
    const z = b.indexOf(0, p);
    if (z < 0 || z > last) bad('a name has no end');
    const name = b.toString('utf8', p, z);
    const from = z + 1;
    p = valueEnd(b, type, from, last);
    if (!drop?.has(name)) out[name] = readValue(b, type, from, p, drop, depth);
  }
  if (p !== last || b[last] !== 0) bad('a document does not end where it says');
  return out;
}

const checked = (b: Buffer): number => {
  if (b.length < 5 || b.readInt32LE(0) !== b.length) bad('a document has the wrong length');
  return b.length;
};

/** The whole document. Fields named in `drop`, at any depth, are passed over without being read. */
export function decode(b: Buffer, drop?: ReadonlySet<string>): BsonDoc {
  return readDoc(b, 0, checked(b), drop, 0);
}

/** Only the top-level fields `names`: an index over large documents needs no more. */
export function peek(b: Buffer, names: readonly string[]): BsonDoc {
  const last = checked(b) - 1;
  const out: BsonDoc = Object.create(BARE);
  let p = 4;
  let left = names.length;
  while (p < last && left) {
    const type = b[p++];
    const z = b.indexOf(0, p);
    if (z < 0 || z > last) bad('a name has no end');
    const name = b.toString('latin1', p, z);
    const from = z + 1;
    p = valueEnd(b, type, from, last);
    if (names.includes(name)) { out[name] = readValue(b, type, from, p, undefined, 0); left--; }
  }
  return out;
}
