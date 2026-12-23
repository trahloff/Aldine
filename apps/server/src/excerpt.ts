import { clean } from './bib.js';

/** A piece of LaTeX source as one line to read outside the editor: accents as letters, commands gone, their arguments kept. */
export function excerpt(src: string): string {
  const text = clean(src
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\\\\s*\[[^\]]*\]/g, ' ')
    .replace(/\\(?:begin|end)\s*\{[^}]*\}/g, ' ')
    .replace(/(\\[A-Za-z@]+)\*?\s*\[[^\]]*\]/g, '$1'));
  // a passage that is nothing but commands is better raw than empty
  return text || src.replace(/\s+/g, ' ').trim();
}
