/**
 * Whether the last thing the person did was a key press or a pointer press.
 * Something opened from the keyboard appears without animation: it is
 * repeated many times a day, and motion there reads as lag.
 */
let last: 'key' | 'pointer' | null = null;
let count = 0;

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => { last = 'key'; if (!e.repeat) count += 1; }, true);
  document.addEventListener('pointerdown', () => { last = 'pointer'; count += 1; }, true);
}

export function lastInputWasKeyboard(): boolean {
  return last === 'key';
}

/** False also before any input: what a page load does by itself is nobody's pointer. */
export function lastInputWasPointer(): boolean {
  return last === 'pointer';
}

/** Which press this is: the same number while what one press set off is still going on. */
export function inputCount(): number {
  return count;
}
