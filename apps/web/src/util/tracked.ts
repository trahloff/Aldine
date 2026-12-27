import type { Tracked } from '../api';

/**
 * What a tracked change took out of the text and put in, read from the text
 * it stands on and its suggestion, which is that text without the change.
 * `at`: how far into the text the part that went stood.
 */
export function trackedText(kind: Tracked['kind'], text: string, suggestion: string): { out: string; put: string; at: number } {
  if (kind !== 'delete') return { out: suggestion, put: text, at: 0 };
  let at = 0;
  while (at < text.length && text[at] === suggestion[at]) at++;
  let end = 0;
  while (end < text.length - at && text[text.length - 1 - end] === suggestion[suggestion.length - 1 - end]) end++;
  return { out: suggestion.slice(at, suggestion.length - end), put: '', at };
}
