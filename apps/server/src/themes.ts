import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { config } from './config.js';

/** Editor colours a theme may set. docs/THEMES.md lists what each one paints. */
export const EDITOR_KEYS = [
  'background', 'foreground', 'cursor', 'selection', 'gutter-background', 'gutter-foreground',
  'active-line', 'matching-bracket', 'search-match',
] as const;
/** Syntax token colours a theme may set. */
export const TOKEN_KEYS = ['command', 'comment', 'string', 'number', 'label', 'heading', 'link', 'punctuation'] as const;
const REQUIRED_EDITOR = ['background', 'foreground'] as const;

export type EditorKey = (typeof EDITOR_KEYS)[number];
export type TokenKey = (typeof TOKEN_KEYS)[number];

export interface EditorTheme {
  id: string;
  name: string;
  kind: 'light' | 'dark';
  editor: Partial<Record<EditorKey, string>> & { background: string; foreground: string };
  tokens: Partial<Record<TokenKey, string>>;
}

export const MAX_THEME_BYTES = 16 * 1024;
export const MAX_THEMES = 100;
const ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const NAME_MAX = 48;

const NUM = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)`;
const PCT = `${NUM}%`;
const ALPHA = `(?:${NUM}%?)`;
const HUE = `${NUM}(?:deg)?`;
const SEP = String.raw`\s*,\s*`;
const COLOR_PATTERNS = [
  /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
  new RegExp(String.raw`^rgba?\(\s*${NUM}%?${SEP}${NUM}%?${SEP}${NUM}%?(?:${SEP}${ALPHA})?\s*\)$`, 'i'),
  new RegExp(String.raw`^rgba?\(\s*${NUM}%?\s+${NUM}%?\s+${NUM}%?(?:\s*/\s*${ALPHA})?\s*\)$`, 'i'),
  new RegExp(String.raw`^hsla?\(\s*${HUE}${SEP}${PCT}${SEP}${PCT}(?:${SEP}${ALPHA})?\s*\)$`, 'i'),
  new RegExp(String.raw`^hsla?\(\s*${HUE}\s+${PCT}\s+${PCT}(?:\s*/\s*${ALPHA})?\s*\)$`, 'i'),
];

/** A hex, rgb() or hsl() colour, nothing else: the value lands in a CSS custom property. */
export function isColor(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 64 && COLOR_PATTERNS.some((re) => re.test(v.trim()));
}

const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function colours<K extends string>(raw: unknown, section: string, keys: readonly K[]): Partial<Record<K, string>> {
  if (raw === undefined) return {};
  if (!isMap(raw)) throw new Error(`${section} must be a map of colours`);
  const out: Partial<Record<K, string>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!(keys as readonly string[]).includes(k)) throw new Error(`unknown key ${section}.${k}`);
    if (!isColor(v)) throw new Error(`${section}.${k} is not a hex, rgb() or hsl() colour`);
    out[k as K] = v.trim();
  }
  return out;
}

/** One theme from its YAML text. Throws with a message naming the first problem. */
export function parseTheme(id: string, text: string): EditorTheme {
  if (!ID.test(id) || id === 'default') throw new Error('the file name must be lowercase letters, digits and dashes, and not "default"');
  if (Buffer.byteLength(text) > MAX_THEME_BYTES) throw new Error(`larger than ${MAX_THEME_BYTES} bytes`);
  // failsafe: every scalar stays a string, so nothing is coerced or tagged into an object.
  const doc: unknown = parse(text, { schema: 'failsafe', uniqueKeys: true, maxAliasCount: 0, logLevel: 'error' });
  if (!isMap(doc)) throw new Error('the file must be a map with name, kind, editor and tokens');
  for (const k of Object.keys(doc)) {
    if (!['name', 'kind', 'editor', 'tokens'].includes(k)) throw new Error(`unknown key ${k}`);
  }
  const name = typeof doc.name === 'string' ? doc.name.trim() : '';
  if (!name || name.length > NAME_MAX || /[\p{Cc}]/u.test(name)) throw new Error(`name must be text of 1 to ${NAME_MAX} characters`);
  if (doc.kind !== 'light' && doc.kind !== 'dark') throw new Error('kind must be light or dark');
  const editor = colours(doc.editor, 'editor', EDITOR_KEYS);
  for (const k of REQUIRED_EDITOR) if (!editor[k]) throw new Error(`editor.${k} is required`);
  const tokens = colours(doc.tokens, 'tokens', TOKEN_KEYS);
  return { id, name, kind: doc.kind, editor: editor as EditorTheme['editor'], tokens };
}

export interface LoadedThemes { themes: EditorTheme[]; errors: { file: string; error: string }[] }

/** Every valid theme in `dir`. A bad file is reported in `errors` and skipped. */
export function loadThemes(dir: string): LoadedThemes {
  const out: LoadedThemes = { themes: [], errors: [] };
  let names: string[];
  try { names = fs.readdirSync(dir).filter((n) => /\.ya?ml$/i.test(n)).sort(); } catch { return out; }
  const seen = new Set<string>();
  for (const file of names) {
    if (out.themes.length >= MAX_THEMES) { out.errors.push({ file, error: `more than ${MAX_THEMES} themes; the rest are skipped` }); break; }
    const id = file.replace(/\.ya?ml$/i, '');
    try {
      if (seen.has(id)) throw new Error(`a theme named ${id} is already loaded`);
      const abs = path.join(dir, file);
      const st = fs.statSync(abs);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size > MAX_THEME_BYTES) throw new Error(`larger than ${MAX_THEME_BYTES} bytes`);
      out.themes.push(parseTheme(id, fs.readFileSync(abs, 'utf8')));
      seen.add(id);
    } catch (err) {
      out.errors.push({ file, error: (err as Error).message.split('\n')[0] });
    }
  }
  out.themes.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

let cached: EditorTheme[] | null = null;

/** THEMES_DIR's themes, read once per process; problems are logged once. */
export function listThemes(): EditorTheme[] {
  if (cached) return cached;
  const { themes, errors } = loadThemes(config.themesDir);
  for (const e of errors) console.warn(`[themes] skipped ${e.file}: ${e.error}`);
  cached = themes;
  return cached;
}
