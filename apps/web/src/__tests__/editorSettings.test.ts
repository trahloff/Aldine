import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FONT_SIZE, DEFAULT_SPACING, DEFAULT_THEME, isColor, parseFontSize, parseSpacing, parseThemeId,
  resolveEditorTheme, sanitizeTheme, sizeVars, themeVars, type EditorTheme,
} from '../editorSettings';

const MONO: EditorTheme = { id: 'mono', name: 'Mono', kind: 'dark', editor: { background: '#000000', foreground: '#ffffff' }, tokens: {} };

describe('stored editor settings', () => {
  it('fall back to the defaults when missing or unknown', () => {
    expect(parseFontSize(null)).toBe(DEFAULT_FONT_SIZE);
    expect(parseFontSize('99')).toBe(DEFAULT_FONT_SIZE);
    expect(parseFontSize('abc')).toBe(DEFAULT_FONT_SIZE);
    expect(parseFontSize('16')).toBe(16);
    expect(parseSpacing('relaxed')).toBe('relaxed');
    expect(parseSpacing('wide')).toBe(DEFAULT_SPACING);
    expect(parseThemeId('solarized-dark')).toBe('solarized-dark');
    expect(parseThemeId('../x')).toBe(DEFAULT_THEME);
    expect(parseThemeId(null)).toBe(DEFAULT_THEME);
  });
});

describe('theme colours', () => {
  it('accept hex, rgb() and hsl() only', () => {
    for (const ok of ['#fff', '#a1b2c3d4', 'rgb(1, 2, 3)', 'rgba(1 2 3 / 50%)', 'hsl(120deg 50% 50%)']) expect(isColor(ok), ok).toBe(true);
    for (const bad of ['red', 'url(x)', 'var(--text)', '#fff; color: red', 'rgb(1,2,3) !important', 1]) expect(isColor(bad), String(bad)).toBe(false);
  });

  it('drop whatever is not a colour from a served theme', () => {
    const t = sanitizeTheme({ ...MONO, editor: { background: '#000', foreground: '#fff', cursor: 'url(https://x)' }, tokens: { command: 'expression(1)', comment: '#888' } });
    expect(t?.editor).toEqual({ background: '#000', foreground: '#fff' });
    expect(t?.tokens).toEqual({ comment: '#888' });
    expect(sanitizeTheme({ ...MONO, editor: { foreground: '#fff' } })).toBeNull();
    expect(sanitizeTheme({ ...MONO, id: 'default' })).toBeNull();
    expect(sanitizeTheme({ ...MONO, kind: 'sepia' })).toBeNull();
    expect(sanitizeTheme('nope')).toBeNull();
  });

  it('fill every variable, deriving what a theme leaves out', () => {
    const vars = themeVars(MONO);
    for (const v of Object.values(vars)) expect(v).toBeTruthy();
    expect(vars['--et-background']).toBe('#000000');
    expect(vars['--et-cursor']).toBe('#ffffff');
    expect(vars['--et-command']).toBe('#ffffff');
    expect(vars['--et-comment']).toBe(vars['--et-gutter-foreground']);
    const full = themeVars({ ...MONO, editor: { ...MONO.editor, cursor: '#f00', 'gutter-foreground': '#777' }, tokens: { command: '#0f0', link: '#00f' } });
    expect(full['--et-cursor']).toBe('#f00');
    expect(full['--et-command']).toBe('#0f0');
    expect(full['--et-accent']).toBe('#00f');
    expect(full['--et-comment']).toBe('#777');
  });

  it('paint the chosen theme, last visit’s copy until the list arrives', () => {
    expect(resolveEditorTheme(DEFAULT_THEME, [MONO], MONO)).toBeNull();
    expect(resolveEditorTheme('mono', null, MONO)).toBe(MONO);
    expect(resolveEditorTheme('other', null, MONO)).toBeNull();
    expect(resolveEditorTheme('mono', [MONO], null)).toBe(MONO);
    expect(resolveEditorTheme('mono', [], MONO)).toBeNull();
  });
});

describe('text size and spacing', () => {
  it('set nothing at the defaults', () => {
    expect(sizeVars(DEFAULT_FONT_SIZE, DEFAULT_SPACING)).toEqual({});
  });

  it('scale source and visual lines together', () => {
    expect(sizeVars(18, 'normal')).toEqual({ '--text-code': '18px', '--lh-code': '28px', '--vis-font-size': '21.33px', '--vis-line-height': '1.65' });
    const loose = sizeVars(DEFAULT_FONT_SIZE, 'loose');
    expect(loose['--lh-code']).toBe('27.3px');
    expect(loose['--vis-line-height']).toBe('2.15');
  });
});
