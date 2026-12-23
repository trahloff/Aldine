/** A piece of LaTeX source as one line to read outside the editor: escapes and commands gone, their arguments kept. */
export function excerpt(src: string, max: number): string {
  const s = src
    .replace(/(^|[^\\])%.*$/gm, '$1')
    .replace(/\\\\(?:\s*\[[^\]]*\])?/g, ' ')
    .replace(/\\([%&$#_{}])/g, '\uE000$1')
    .replace(/\\[,;:! ]|~/g, ' ')
    .replace(/\\(?:begin|end)\s*\{[^}]*\}/g, ' ')
    .replace(/\\[A-Za-z@]+\*?\s*(?:\[[^\]]*\])?/g, '')
    .replace(/(^|[^\uE000])[{}]+/g, '$1')
    .replace(/\uE000/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // a passage that is nothing but commands is better raw than empty
  const text = s || src.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
