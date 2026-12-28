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
 * makes the input and returns the function to measure. One run at `size` is
 * compared with the eight runs in a row at an eighth of it just before: linear
 * work takes as long then, quadratic work 8 times as long. Both must last about
 * as long and lie side by side, since the speed of a shared processor changes
 * within a second: the luckiest moment of a short run, or of another round,
 * says nothing about a long one. One round that fits is enough. The first small
 * runs are not measured: slow ones would hide growth. Returns the CPU time of
 * the large input, in ms.
 */
export function checkLinear(prepare, size, what) {
  const [large, small] = [prepare(size), prepare(Math.floor(size / 8))];
  const eight = () => { for (let i = 0; i < 8; i++) small(); };
  for (let i = 0; i < 3; i++) small();
  let [most, growth] = [Infinity, Infinity];
  for (let round = 1; round <= 8; round++) {
    const before = cpuMs(eight);
    const ms = cpuMs(large);
    most = Math.min(most, ms);
    growth = Math.min(growth, ms / before);
    if (most < SMALL_MS || growth < 1.5) return most;
  }
  check(false, `${what}: 8 times the input takes ${(8 * growth).toFixed(1)} times the work (${most.toFixed(1)} ms)`);
}
