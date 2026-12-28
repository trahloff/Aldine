/**
 * Long work on one project lets the process breathe: a signal to stop is
 * heard, and the run's lock keeps its time (move.ts).
 */
const EVERY_MS = 200;
let last = 0;

/** Gives way when it is time; cheap enough for an inner loop. */
export function breathe(): Promise<void> | undefined {
  const now = performance.now();
  if (now - last < EVERY_MS) return undefined;
  return new Promise((done) => { setImmediate(() => { last = performance.now(); done(); }); });
}
