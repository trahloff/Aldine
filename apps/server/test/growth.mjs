import { check } from './assert.mjs';

/** CPU time of this process while `fn` runs, in ms: waiting for a busy machine is not in it. */
export function cpuMs(fn) {
  const from = process.cpuUsage();
  fn();
  const { user, system } = process.cpuUsage(from);
  return (user + system) / 1000;
}

/** Work this small is no trouble whatever its growth, and too small to compare. */
const SMALL_MS = 15;

/**
 * Fails when the work grows clearly faster than its input. `prepare(size)`
 * makes the input and returns the function to measure; it is measured at
 * `size` and at an eighth of it: linear work takes 8 times as long then and
 * quadratic work 64 times. The least of several rounds counts: another
 * process can only make a round slower, and so can code not compiled yet.
 */
export function checkLinear(prepare, size, what) {
  const [large, small] = [prepare(size), prepare(Math.floor(size / 8))];
  let [most, least] = [Infinity, Infinity];
  for (let round = 1; round <= 8; round++) {
    least = Math.min(least, cpuMs(small));
    most = Math.min(most, cpuMs(large));
    if (most < SMALL_MS || (round >= 3 && most < least * 12)) return;
  }
  check(false, `${what}: 8 times the input takes ${(most / least).toFixed(1)} times the work (${least.toFixed(1)} ms, then ${most.toFixed(1)} ms)`);
}
