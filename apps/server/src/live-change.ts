const BLOCK = 4096;
/** What the compiler is sent of a text: all of it, or the bytes that differ from what it has. */
export function textChange(had: Buffer | undefined, now: Buffer): { text: string } | { was: number; from: number; to: number; put: string } {
  if (!had || now.length < BLOCK) return { text: now.toString() };
  const n = Math.min(had.length, now.length);
  let from = 0;
  while (from + BLOCK <= n && had.compare(now, from, from + BLOCK, from, from + BLOCK) === 0) from += BLOCK;
  while (from < n && had[from] === now[from]) from++;
  let same = 0;
  const [a, b] = [had.length, now.length];
  while (same + BLOCK <= n - from && had.compare(now, b - same - BLOCK, b - same, a - same - BLOCK, a - same) === 0) same += BLOCK;
  while (same < n - from && had[a - same - 1] === now[b - same - 1]) same++;
  // whole characters
  const inside = (buf: Buffer, at: number) => at < buf.length && (buf[at] & 0xc0) === 0x80;
  while (from > 0 && (inside(had, from) || inside(now, from))) from--;
  while (same > 0 && (inside(had, a - same) || inside(now, b - same))) same--;
  return { was: a, from, to: a - same, put: now.toString('utf8', from, b - same) };
}
