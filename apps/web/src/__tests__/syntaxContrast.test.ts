import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { matchTheme } from '../editor/findPanel';

// Contrast (WCAG 1.4.3) of the source editor's text in the two default
// themes, computed from the tokens as they are written in the stylesheets.
const read = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
const css = read('theme.css');
const declarations = (from: string): Record<string, string> => {
  const at = css.indexOf(from);
  expect(at, from).toBeGreaterThanOrEqual(0);
  const block = css.slice(at, css.indexOf('\n}', at)).replace(/\/\*[\s\S]*?\*\//g, '');
  return Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const light = declarations(':root {');
const themes = { light, dark: { ...light, ...declarations(':root[data-theme="dark"] {') } };

type Rgba = [number, number, number, number];
function color(value: string, tokens: Record<string, string>): Rgba {
  const ref = value.match(/^var\((--[\w-]+)(?:,\s*(.+))?\)$/);
  if (ref) return color(tokens[ref[1]] ?? ref[2], tokens);
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [...[0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)), 1] as Rgba;
  const rgba = value.match(/^rgba\(([\d.]+), ([\d.]+), ([\d.]+), ([\d.]+)\)$/);
  if (rgba) return rgba.slice(1).map(Number) as Rgba;
  throw new Error(`cannot read the colour ${value}`);
}
const over = (top: Rgba, under: Rgba): Rgba => [0, 1, 2].map((i) => top[3] * top[i] + (1 - top[3]) * under[i]).concat(1) as Rgba;
const luminance = (c: Rgba) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => {
  const v = c[i] / 255;
  return sum + k * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
}, 0);
const ratio = (a: Rgba, b: Rgba) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Every colour the highlighter gives a token, and plain text. */
const highlight = read('editor/latexHighlight.ts');
const syntax = ['var(--text)', ...new Set([...highlight.matchAll(/color: '(var\(.+?\))' ?[,}]/g)].map((m) => m[1]))];

describe.each(Object.entries(themes))('source text in the %s theme', (_, tokens) => {
  const page = color('var(--bg-panel)', tokens);
  const lines = { 'a line': page, 'the active line': over(color('var(--bg-hover)', tokens), page) };

  it('reads the tokens it is about', () => {
    expect(syntax).toContain('var(--syn-comment)');
    expect(syntax.length).toBeGreaterThanOrEqual(8);
    expect(ratio(color('#000000', tokens), color('#ffffff', tokens))).toBeCloseTo(21);
  });

  const again = over(color('var(--accent-soft)', tokens), page);
  it.each(Object.entries({ ...lines, 'the selected word elsewhere': again }))('comments reach 4.5:1 on %s', (_line, under) => {
    expect(ratio(color('var(--syn-comment)', tokens), under)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(Object.entries(lines))('every token reaches 4.5:1 on %s', (_line, under) => {
    const low = syntax.map((token) => [token, ratio(color(token, tokens), under)] as const).filter(([, r]) => r < 4.5);
    expect(low).toEqual([]);
  });

  // the selection is drawn behind the lines, so the active line's band lies over it
  it('comments reach 4.5:1 on one’s own selection, on the active line too', () => {
    const own = highlight.match(/color: 'var\(--syn-comment\)'.*'&::selection': \{ color: '(var\(.+?\))' \}/)?.[1] ?? 'var(--syn-comment)';
    const selected = over(color('var(--selection)', tokens), page);
    for (const under of [selected, over(color('var(--bg-hover)', tokens), selected)]) expect(ratio(color(own, tokens), under)).toBeGreaterThanOrEqual(4.5);
  });

  it('comments stay quieter than the text and the commands', () => {
    const comment = ratio(color('var(--syn-comment)', tokens), page);
    for (const louder of ['var(--text)', 'var(--text-2)', 'var(--syn-command)']) expect(ratio(color(louder, tokens), page), louder).toBeGreaterThan(comment * 1.2);
  });

  it.each(Object.entries(lines))('every token reaches 4.5:1 on a search match and on the current one, on %s', (_line, under) => {
    const rules: Record<string, { color?: string; backgroundColor?: string }> = matchTheme;
    const match = rules['.cm-searchMatch'];
    const current = { ...match, ...rules['.cm-searchMatch.cm-searchMatch-selected'] };
    // a token's span lies inside the match's: it keeps its own colour unless told to inherit
    const inherits = (sel: string) => rules[`${sel} *`]?.color === 'inherit';
    const all = inherits('.cm-searchMatch');
    const low: string[] = [];
    for (const [name, style, takesInk] of [['match', match, all], ['current', current, all || inherits('.cm-searchMatch.cm-searchMatch-selected')]] as const) {
      const bg = over(color(style.backgroundColor!, tokens), under);
      for (const token of syntax) {
        const r = ratio(color(takesInk && style.color ? style.color : token, tokens), bg);
        if (r < 4.5) low.push(`${token} on a ${name}: ${r.toFixed(2)}`);
      }
    }
    expect(low).toEqual([]);
  });

  // the tint of a line with a problem, as the stylesheet mixes it: links in Visual lie on it as well
  it.each([['warning', 'var(--warn-soft)'], ['error', 'var(--error-soft)']])('every token and link reaches 4.5:1 on the line of a typeset %s', (level, soft) => {
    const share = read('app.css').match(new RegExp(`\\.cm-diag-line--${level} \\{ background: color-mix\\(in srgb, ${soft.replace(/[()]/g, '\\$&')} (\\d+)%, transparent\\); \\}`))?.[1];
    expect(share, 'the rule in app.css').toBeDefined();
    const [r, g, b, a] = color(soft, tokens);
    const bg = over([r, g, b, (a * Number(share)) / 100], page);
    expect([...syntax, 'var(--accent-text)'].map((t) => [t, ratio(color(t, tokens), bg)] as const).filter(([, v]) => v < 4.5).map(([t, v]) => `${t}: ${v.toFixed(2)}`)).toEqual([]);
  });
});
