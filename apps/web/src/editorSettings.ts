import { useSyncExternalStore } from 'react';
import { safeStorage } from './util/safeStorage';

/**
 * The editor's look in this browser: a colour theme, the text size and the
 * line spacing. Themes come from the server (GET /api/themes, docs/THEMES.md);
 * "default" is Aldine's own colours, which follow the app's light or dark
 * appearance.
 */
export const EDITOR_THEME_KEY = 'aldine.editor.theme';
export const EDITOR_FONT_SIZE_KEY = 'aldine.editor.fontSize';
export const EDITOR_SPACING_KEY = 'aldine.editor.lineSpacing';
/** The chosen theme's colours from the last visit, so a reload paints them before the list arrives. */
export const EDITOR_THEME_CACHE_KEY = 'aldine.editor.themeCache';

export const DEFAULT_THEME = 'default';

export type EditorKey = 'background' | 'foreground' | 'cursor' | 'selection' | 'gutter-background' | 'gutter-foreground'
  | 'active-line' | 'matching-bracket' | 'search-match';
export type TokenKey = 'command' | 'comment' | 'string' | 'number' | 'label' | 'heading' | 'link' | 'punctuation';

export interface EditorTheme {
  id: string;
  name: string;
  kind: 'light' | 'dark';
  editor: Partial<Record<EditorKey, string>> & { background: string; foreground: string };
  tokens: Partial<Record<TokenKey, string>>;
}

/** Text sizes in px; 13.5 is --text-code in theme.css. */
export const FONT_SIZES = [12, 13, 13.5, 14, 15, 16, 18, 20] as const;
export const DEFAULT_FONT_SIZE = 13.5;

export type Spacing = 'compact' | 'normal' | 'relaxed' | 'loose';
/** `factor` scales the default line height: 21px source lines (--lh-code), 1.65 in Visual. */
export const SPACINGS: readonly { id: Spacing; label: string; factor: number }[] = [
  { id: 'compact', label: 'Compact', factor: 0.87 },
  { id: 'normal', label: 'Normal', factor: 1 },
  { id: 'relaxed', label: 'Relaxed', factor: 1.15 },
  { id: 'loose', label: 'Loose', factor: 1.3 },
];
export const DEFAULT_SPACING: Spacing = 'normal';

const SOURCE_LINE = 21 / 13.5;
const VISUAL_SIZE = 16;
const VISUAL_LINE = 1.65;

export function parseFontSize(raw: string | null | undefined): number {
  const n = Number(raw);
  return raw != null && (FONT_SIZES as readonly number[]).includes(n) ? n : DEFAULT_FONT_SIZE;
}

export function parseSpacing(raw: string | null | undefined): Spacing {
  return SPACINGS.some((s) => s.id === raw) ? raw as Spacing : DEFAULT_SPACING;
}

export function parseThemeId(raw: string | null | undefined): string {
  return raw && /^[a-z0-9][a-z0-9-]{0,47}$/.test(raw) ? raw : DEFAULT_THEME;
}

const NUM = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)`;
const SEP = String.raw`\s*,\s*`;
const COLOR = [
  /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
  new RegExp(String.raw`^(?:rgba?|hsla?)\(\s*${NUM}(?:%|deg)?(?:${SEP}|\s+)${NUM}%?(?:${SEP}|\s+)${NUM}%?(?:(?:${SEP}|\s*/\s*)${NUM}%?)?\s*\)$`, 'i'),
];

/** The server checks themes strictly; this repeats the gist, as the values become CSS. */
export function isColor(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 64 && COLOR.some((re) => re.test(v));
}

/** A theme from the server or the cache, with anything that is not a colour dropped. */
export function sanitizeTheme(raw: unknown): EditorTheme | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.id !== 'string' || parseThemeId(t.id) !== t.id || t.id === DEFAULT_THEME) return null;
  if (typeof t.name !== 'string' || (t.kind !== 'light' && t.kind !== 'dark')) return null;
  const pick = (o: unknown) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([, v]) => isColor(v)));
  const editor = pick(t.editor);
  if (!editor.background || !editor.foreground) return null;
  return { id: t.id, name: t.name, kind: t.kind, editor: editor as EditorTheme['editor'], tokens: pick(t.tokens) };
}

const mix = (a: string, pct: number, b: string) => `color-mix(in srgb, ${a} ${pct}%, ${b})`;

/**
 * The custom properties a theme sets on the editor pane. app.css maps them
 * onto the app's own variables inside the text area, so the syntax colours,
 * Visual's widgets and the find matches all take the theme. Every key is
 * filled: a colour the theme leaves out is derived from its two required ones.
 */
export function themeVars(theme: EditorTheme): Record<string, string> {
  const { editor: e, tokens: k } = theme;
  const bg = e.background, fg = e.foreground;
  const fg2 = mix(fg, 78, bg);
  const fg3 = e['gutter-foreground'] ?? mix(fg, 55, bg);
  const activeLine = e['active-line'] ?? mix(fg, 6, 'transparent');
  const bracket = e['matching-bracket'] ?? mix(fg, 18, 'transparent');
  const accent = k.link ?? e.cursor ?? fg;
  return {
    '--et-background': bg,
    '--et-foreground': fg,
    '--et-foreground-2': fg2,
    '--et-foreground-3': fg3,
    '--et-cursor': e.cursor ?? fg,
    '--et-selection': e.selection ?? mix(fg, 20, 'transparent'),
    '--et-gutter-background': e['gutter-background'] ?? bg,
    '--et-gutter-foreground': fg3,
    '--et-active-line': activeLine,
    '--et-active': mix(fg, 11, 'transparent'),
    '--et-inset': mix(fg, 5, bg),
    '--et-hairline': mix(fg, 14, 'transparent'),
    '--et-hairline-strong': mix(fg, 24, 'transparent'),
    '--et-matching-bracket': bracket,
    '--et-search-match': e['search-match'] ?? 'rgba(255, 214, 10, 0.3)',
    '--et-accent': accent,
    '--et-command': k.command ?? fg,
    '--et-comment': k.comment ?? fg3,
    '--et-string': k.string ?? fg,
    '--et-number': k.number ?? fg,
    '--et-label': k.label ?? fg,
    '--et-heading': k.heading ?? fg,
    '--et-link': k.link ?? accent,
    '--et-punctuation': k.punctuation ?? fg2,
  };
}

/** Text size and line spacing as the editor's custom properties; nothing at the defaults. */
export function sizeVars(fontSize: number, spacing: Spacing): Record<string, string> {
  if (fontSize === DEFAULT_FONT_SIZE && spacing === DEFAULT_SPACING) return {};
  const factor = SPACINGS.find((s) => s.id === spacing)!.factor;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    '--text-code': `${fontSize}px`,
    '--lh-code': `${round(fontSize * SOURCE_LINE * factor)}px`,
    '--vis-font-size': `${round(VISUAL_SIZE * fontSize / DEFAULT_FONT_SIZE)}px`,
    '--vis-line-height': `${round(VISUAL_LINE * factor)}`,
  };
}

// ---- the store

interface State { themeId: string; fontSize: number; spacing: Spacing; themes: EditorTheme[] | null; cached: EditorTheme | null }

function readCache(): EditorTheme | null {
  return sanitizeTheme(safeStorage.getJSON<unknown>(EDITOR_THEME_CACHE_KEY, null));
}

let state: State = {
  themeId: parseThemeId(safeStorage.get(EDITOR_THEME_KEY)),
  fontSize: parseFontSize(safeStorage.get(EDITOR_FONT_SIZE_KEY)),
  spacing: parseSpacing(safeStorage.get(EDITOR_SPACING_KEY)),
  themes: null,
  cached: readCache(),
};
const listeners = new Set<() => void>();
const update = (next: Partial<State>) => { state = { ...state, ...next }; listeners.forEach((l) => l()); };

/** The theme to paint: from the list once it is here, else last visit's copy of the same one. */
export function resolveEditorTheme(themeId: string, themes: EditorTheme[] | null, cached: EditorTheme | null): EditorTheme | null {
  if (themeId === DEFAULT_THEME) return null;
  if (themes) return themes.find((t) => t.id === themeId) ?? null;
  return cached?.id === themeId ? cached : null;
}

function remember(theme: EditorTheme | null) {
  if (theme) safeStorage.setJSON(EDITOR_THEME_CACHE_KEY, theme);
  else safeStorage.remove(EDITOR_THEME_CACHE_KEY);
}

let loading: Promise<void> | null = null;

/** Fetches the server's themes once per page. A failure leaves Aldine's colours and is retried on the next call. */
export function loadEditorThemes(fetchThemes: () => Promise<{ themes: unknown[] }>): Promise<void> {
  if (state.themes) return Promise.resolve();
  loading ??= fetchThemes().then((r) => {
    const themes = (Array.isArray(r?.themes) ? r.themes : []).map(sanitizeTheme).filter((t): t is EditorTheme => !!t);
    update({ themes });
    const current = resolveEditorTheme(state.themeId, themes, null);
    if (state.themeId !== DEFAULT_THEME) remember(current);
  }).catch(() => { loading = null; });
  return loading;
}

export function setEditorTheme(id: string): void {
  const themeId = parseThemeId(id);
  safeStorage.set(EDITOR_THEME_KEY, themeId);
  const theme = resolveEditorTheme(themeId, state.themes, state.cached);
  remember(theme);
  update({ themeId, cached: theme });
}

export function setEditorFontSize(px: number): void {
  const fontSize = parseFontSize(String(px));
  safeStorage.set(EDITOR_FONT_SIZE_KEY, String(fontSize));
  update({ fontSize });
}

export function setEditorSpacing(s: Spacing): void {
  const spacing = parseSpacing(s);
  safeStorage.set(EDITOR_SPACING_KEY, spacing);
  update({ spacing });
}

let syncing = false;
/** A choice made in another tab applies here too. */
function startSync() {
  if (syncing || typeof window === 'undefined') return;
  syncing = true;
  window.addEventListener('storage', (e) => {
    if (e.key === EDITOR_THEME_KEY) update({ themeId: parseThemeId(e.newValue), cached: readCache() });
    else if (e.key === EDITOR_FONT_SIZE_KEY) update({ fontSize: parseFontSize(e.newValue) });
    else if (e.key === EDITOR_SPACING_KEY) update({ spacing: parseSpacing(e.newValue) });
    else if (e.key === EDITOR_THEME_CACHE_KEY) update({ cached: readCache() });
  });
}

function subscribe(l: () => void) { startSync(); listeners.add(l); return () => { listeners.delete(l); }; }
const snapshot = () => state;

export interface EditorLook { themeId: string; theme: EditorTheme | null; themes: EditorTheme[] | null; fontSize: number; spacing: Spacing }

/** The editor settings, live across changes from anywhere. */
export function useEditorLook(): EditorLook {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { themeId: s.themeId, theme: resolveEditorTheme(s.themeId, s.themes, s.cached), themes: s.themes, fontSize: s.fontSize, spacing: s.spacing };
}
