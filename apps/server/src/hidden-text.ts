import crypto from 'node:crypto';

/**
 * The hidden-text scan of the pre-submission checks (docs/PRESUBMISSION.md):
 * text a reader of the PDF cannot see but a model reading the paper can
 * (near-white, transparent, tiny or scaled-away text, invisible Unicode,
 * hidden PDF annotations, long metadata), instructions aimed at a model
 * reviewer, and assistant boilerplate left in the text. Fixed patterns, no
 * model, and a source scan only: what TeX computes at typeset time is not
 * seen here.
 *
 * Every rule is linear: one tokenizer pass per file whose regexes have
 * bounded repeats and no nested quantifiers, argument parsing at a token
 * with sticky regexes of bounded length, and phrases matched over
 * normalised copies with single-pass regexes.
 */

export type HiddenKind =
  | 'white-text' | 'tiny-text' | 'light-tiny' | 'scaled-text' | 'transparent-text' | 'hidden-annotation' | 'metadata'
  | 'invisible' | 'instruction' | 'boilerplate';

export interface HiddenFinding {
  file: string;
  /** 1-based. */
  line: number;
  /** The last line of what the construct hides (its argument, group or colour scope, to the end of the file if need be); `line` for a one-line finding. */
  endLine: number;
  /**
   * A hash of everything the finding covers: every line from `line` to
   * `endLine`, the project macros used there with their expansion, and the
   * content of the files read in there. An item's id is built from it.
   */
  extent: string;
  kind: HiddenKind;
  message: string;
  /** The line around the match, or the construct and what it hides, invisible characters written as ⟨U+200B⟩. */
  snippet: string;
}

export interface ScanResult {
  findings: HiddenFinding[];
  scanned: number;
  /** Files not read, with why. */
  skipped: Array<{ file: string; reason: string }>;
  /** More findings than MAX_FINDINGS: the rest are not listed. */
  truncated: boolean;
}

/** The project's own TeX sources and what they read in; TeX Live's files are not in a project. */
export const SCANNED_FILE = /\.(tex|bib|sty|cls|cfg|def|txt|bbl|ltx)$/i;
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 2000;
export const MAX_FINDINGS = 300;
const SNIPPET_BEFORE = 50;
const SNIPPET_AFTER = 70;
/** Invisible characters counted on one line; the message says "or more" past it. */
const MAX_STRAY = 1000;
/** Decoded base64 per scan, in characters. */
const BASE64_BUDGET = 2 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Invisible characters
// ---------------------------------------------------------------------------

const INVISIBLE_NAMES: Record<number, string> = {
  0x00ad: 'soft hyphen', 0x034f: 'combining grapheme joiner', 0x115f: 'Hangul choseong filler', 0x1160: 'Hangul jungseong filler', 0x180e: 'Mongolian vowel separator',
  0x200b: 'zero width space', 0x200c: 'zero width non-joiner', 0x200d: 'zero width joiner', 0x200e: 'left-to-right mark', 0x200f: 'right-to-left mark',
  0x2028: 'line separator', 0x2029: 'paragraph separator',
  0x202a: 'left-to-right embedding', 0x202b: 'right-to-left embedding', 0x202c: 'pop directional formatting', 0x202d: 'left-to-right override', 0x202e: 'right-to-left override',
  0x2060: 'word joiner', 0x2061: 'function application', 0x2062: 'invisible times', 0x2063: 'invisible separator', 0x2064: 'invisible plus',
  0x2066: 'left-to-right isolate', 0x2067: 'right-to-left isolate', 0x2068: 'first strong isolate', 0x2069: 'pop directional isolate',
  0x3164: 'Hangul filler', 0xfeff: 'zero width no-break space', 0xffa0: 'halfwidth Hangul filler',
};
const isTag = (cp: number) => cp >= 0xe0000 && cp <= 0xe007f;
const isVariationSelector = (cp: number) => (cp >= 0xfe00 && cp <= 0xfe0f) || (cp >= 0xe0100 && cp <= 0xe01ef);
const isInvisible = (cp: number) => cp in INVISIBLE_NAMES || isTag(cp) || isVariationSelector(cp);
/** A line holding any of them; the per-character rules below decide which count. */
const ANY_INVISIBLE = /[\u00AD\u034F\u115F\u1160\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|\uDB40[\uDC00-\uDDEF]/;
const NON_ASCII_LETTER = /^[^\x00-\x7F]$/u;
const LETTER = /^[\p{L}\p{M}]$/u;
const PICTO = /^[\p{Extended_Pictographic}\uFE0F\u{1F3FB}-\u{1F3FF}]$/u;
/** What a variation selector may follow: an emoji, a Han character, a keycap base. */
const VS_BASE = /^[\p{Extended_Pictographic}\p{Script=Han}0-9#*]$/u;
const RTL_SCRIPT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
const nameOf = (cp: number) => (isTag(cp) ? 'tag character' : isVariationSelector(cp) ? `${hex(cp)} variation selector` : `${hex(cp)} ${INVISIBLE_NAMES[cp]}`);

/** `s` with every invisible character written out, so the snippet shows it. */
export function visible(s: string): string {
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    out += isInvisible(cp) || (cp < 0x20 && cp !== 0x09) ? `⟨${hex(cp)}⟩` : ch;
  }
  return out;
}

/**
 * The invisible characters on a line that are out of place. Allowed: a
 * byte-order mark at the start of the file, a soft hyphen inside a word,
 * a joiner or zero width space between two non-Latin letters (Persian,
 * Indic and Thai text need them), a joiner inside an emoji, a direction
 * mark on a line with right-to-left text, a variation selector after an
 * emoji, a Han character or a keycap base, and the tags of a flag emoji
 * (up to seven letters, then the cancel tag). Tags that are not a flag's
 * are returned in `smuggled`, spelled out.
 */
function strayInvisibles(line: string, firstLine: boolean): { stray: Array<{ cp: number; at: number }>; smuggled: string } {
  const chars = Array.from(line);
  const stray: Array<{ cp: number; at: number }> = [];
  let smuggled = '';
  let offset = 0;
  let rtl: boolean | null = null;
  const offs: number[] = [];
  for (let i = 0, o = 0; i < chars.length; o += chars[i].length, i++) offs.push(o);
  for (let i = 0; i < chars.length && stray.length < MAX_STRAY; i++) {
    offset = offs[i];
    const cp = chars[i].codePointAt(0)!;
    if (cp === 0x1f3f4) {
      // a flag: 🏴, one to seven tag letters a–z, the cancel tag
      let j = i + 1;
      while (j < chars.length && j - i <= 7 && /^[\u{E0061}-\u{E007A}]$/u.test(chars[j])) j++;
      if (j > i + 1 && chars[j]?.codePointAt(0) === 0xe007f) { i = j; continue; }
      continue;
    }
    if (!isInvisible(cp)) continue;
    const prev = chars[i - 1] ?? '';
    const next = chars[i + 1] ?? '';
    if (isTag(cp)) {
      stray.push({ cp, at: offset });
      if (cp >= 0xe0020 && cp <= 0xe007e && smuggled.length < 400) smuggled += String.fromCharCode(cp - 0xe0000);
      continue;
    }
    if (cp >= 0xfe00 && cp <= 0xfe0f && VS_BASE.test(prev)) continue;
    if (cp === 0xfeff && firstLine && offset === 0) continue;
    if (cp === 0x00ad && LETTER.test(prev) && LETTER.test(next)) continue;
    if ((cp === 0x200b || cp === 0x200c || cp === 0x200d) && NON_ASCII_LETTER.test(prev) && LETTER.test(prev) && NON_ASCII_LETTER.test(next) && LETTER.test(next)) continue;
    if (cp === 0x200d && (PICTO.test(prev) || PICTO.test(next))) continue;
    if (cp === 0x200e || cp === 0x200f) {
      rtl ??= RTL_SCRIPT.test(line);
      if (rtl) continue;
    }
    stray.push({ cp, at: offset });
  }
  return { stray, smuggled };
}

// ---------------------------------------------------------------------------
// Colours (xcolor)
// ---------------------------------------------------------------------------

type RGB = [number, number, number];
const NAMED: Record<string, RGB> = {
  white: [1, 1, 1], black: [0, 0, 0], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], cyan: [0, 1, 1], magenta: [1, 0, 1], yellow: [1, 1, 0],
  gray: [0.5, 0.5, 0.5], grey: [0.5, 0.5, 0.5], lightgray: [0.75, 0.75, 0.75], lightgrey: [0.75, 0.75, 0.75], darkgray: [0.25, 0.25, 0.25], darkgrey: [0.25, 0.25, 0.25],
  brown: [0.75, 0.5, 0.25], lime: [0.75, 1, 0], olive: [0.5, 0.5, 0], orange: [1, 0.5, 0], pink: [1, 0.75, 0.75], purple: [0.75, 0, 0.25], teal: [0, 0.5, 0.5], violet: [0.5, 0, 0.5],
  // dvipsnames and svgnames: the near-white ones, and a few dark ones boxes use
  White: [1, 1, 1], Black: [0, 0, 0], Gray: [0.5, 0.5, 0.5], Snow: [1, 0.98, 0.98], GhostWhite: [0.97, 0.97, 1], WhiteSmoke: [0.96, 0.96, 0.96], FloralWhite: [1, 0.98, 0.94],
  Ivory: [1, 1, 0.94], Azure: [0.94, 1, 1], MintCream: [0.96, 1, 0.98], AliceBlue: [0.94, 0.97, 1], Seashell: [1, 0.96, 0.93], Honeydew: [0.94, 1, 0.94],
  LavenderBlush: [1, 0.94, 0.96], OldLace: [0.99, 0.96, 0.9], Linen: [0.98, 0.94, 0.9], LightYellow: [1, 1, 0.88], Navy: [0, 0, 0.5], NavyBlue: [0.06, 0.46, 1], MidnightBlue: [0, 0.44, 0.57],
};
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const nums = (s: string) => s.split(/[\s,]+/).filter(Boolean).map(Number);

function hsbToRgb(h: number, s: number, b: number): RGB {
  const i = Math.floor(h * 6) % 6;
  const f = h * 6 - Math.floor(h * 6);
  const p = b * (1 - s), q = b * (1 - f * s), t = b * (1 - (1 - f) * s);
  return ([[b, t, p], [q, b, p], [p, b, t], [p, q, b], [t, p, b], [b, p, q]][i] as RGB).map(clamp) as RGB;
}

/** A colour given by model and value (`rgb` `1,1,1`, `HTML` `FFFFFF`, `hsb`, …); null for what is not read here. */
export function colourFromModel(model: string, value: string): RGB | null {
  const m = model.trim();
  const v = value.trim();
  if (m === 'HTML') return /^[0-9a-fA-F]{6}$/.test(v) ? [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255) as RGB : null;
  const n = nums(v);
  if (!n.length || n.some((x) => !Number.isFinite(x))) return null;
  switch (m) {
    case 'rgb': return n.length === 3 ? [clamp(n[0]), clamp(n[1]), clamp(n[2])] : null;
    case 'RGB': return n.length === 3 ? [clamp(n[0] / 255), clamp(n[1] / 255), clamp(n[2] / 255)] : null;
    case 'gray': return n.length === 1 ? [clamp(n[0]), clamp(n[0]), clamp(n[0])] : null;
    case 'Gray': return n.length === 1 ? [clamp(n[0] / 15), clamp(n[0] / 15), clamp(n[0] / 15)] : null;
    case 'cmyk': return n.length === 4 ? [0, 1, 2].map((i) => clamp((1 - n[i]) * (1 - n[3]))) as RGB : null;
    case 'cmy': return n.length === 3 ? [clamp(1 - n[0]), clamp(1 - n[1]), clamp(1 - n[2])] : null;
    case 'hsb': return n.length === 3 ? hsbToRgb(clamp(n[0]), clamp(n[1]), clamp(n[2])) : null;
    case 'HSB': return n.length === 3 ? hsbToRgb(clamp(n[0] / 240), clamp(n[1] / 240), clamp(n[2] / 240)) : null;
    case 'Hsb': return n.length === 3 ? hsbToRgb(clamp(n[0] / 360), clamp(n[1]), clamp(n[2])) : null;
    // a wavelength is a saturated spectral colour, never white
    case 'wave': return n.length === 1 ? [0.5, 0, 0.5] : null;
    default: return null;
  }
}

/** Colours the project defines, by name. */
export type ColourTable = Map<string, RGB>;
/** Argument-less macros the project defines (`\def\w{white}`), by name without the backslash. */
export type MacroTable = Map<string, string>;

/** `s` with argument-less macros replaced, a few levels deep, length capped. */
export function expandMacros(s: string, macros: MacroTable, depth = 3): string {
  if (!macros.size || !s.includes('\\')) return s;
  let out = s;
  for (let d = 0; d < depth && out.includes('\\'); d++) {
    const next = out.replace(/\\([a-zA-Z@]{1,60})/g, (m, name: string) => macros.get(name) ?? m);
    if (next === out) break;
    out = next.slice(0, 2000);
  }
  return out;
}

/**
 * An xcolor expression: a name, a mix `a!60!b` (60% a, 40% b), `a!20`
 * (with white), chained left to right, a complement `-a`, the extended
 * form `rgb:red,1;white,2`, or a macro that expands to one. Null for what
 * is not read here.
 */
export function colourOf(expr: string, defined: ColourTable, macros: MacroTable = new Map()): RGB | null {
  let e = expandMacros(expr, macros).trim();
  if (e.length > 200) return null;
  const ext = /^([a-zA-Z]{1,6})\s*:\s*(.+)$/.exec(e);
  if (ext) {
    let sum = 0;
    const acc: RGB = [0, 0, 0];
    for (const part of ext[2].split(';').slice(0, 10)) {
      const [name, w] = part.split(',');
      const c = colourOf(name ?? '', defined, macros);
      const weight = Number(w);
      if (!c || !Number.isFinite(weight) || weight < 0) return null;
      for (let j = 0; j < 3; j++) acc[j] += c[j] * weight;
      sum += weight;
    }
    return sum > 0 ? acc.map((x) => clamp(x / sum)) as RGB : null;
  }
  let complement = false;
  while (e.startsWith('-')) { complement = !complement; e = e.slice(1).trim(); }
  const parts = e.split('!');
  if (parts.length > 9) return null;
  const named = (name: string): RGB | null => {
    const k = name.trim();
    return defined.get(k) ?? NAMED[k] ?? null;
  };
  let c = named(parts[0]);
  for (let i = 1; c && i < parts.length; i += 2) {
    const p = Number(parts[i]);
    if (!Number.isFinite(p) || p < 0 || p > 100) return null;
    const other = i + 1 < parts.length ? named(parts[i + 1]) : NAMED.white;
    if (!other) return null;
    const base: RGB = c;
    c = [0, 1, 2].map((j) => base[j] * (p / 100) + other[j] * (1 - p / 100)) as RGB;
  }
  if (c && complement) c = c.map((x) => 1 - x) as RGB;
  return c;
}

/** The darkest channel: text is invisible on white only when all three are near 1 (yellow is not). */
const lightness = (c: RGB) => Math.min(c[0], c[1], c[2]);
/** Perceived brightness: white text shows on a background below this. */
const luminance = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
export const NEAR_WHITE = 0.95;
/** \tiny text at least this white is flagged as faint. */
export const LIGHT = 0.85;
const DARK_BACKGROUND = 0.6;

// ---------------------------------------------------------------------------
// TeX source, prepared
// ---------------------------------------------------------------------------

/** `line` with its TeX comment cut off (a `%` not escaped by a backslash). */
export function withoutComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '%') continue;
    let bs = 0;
    for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) bs++;
    if (bs % 2 === 0) return line.slice(0, i);
  }
  return line;
}

/** TeX's own conditionals: inside \iffalse they nest, macros named \if… (\ifthenelse) do not. */
const PRIMITIVE_IFS = new Set(['if', 'ifx', 'ifnum', 'ifdim', 'ifodd', 'ifcase', 'ifcat', 'iftrue', 'iffalse', 'ifvmode', 'ifhmode', 'ifmmode', 'ifinner', 'ifvoid', 'ifhbox', 'ifvbox', 'ifeof', 'ifdefined', 'ifcsname', 'iffontchar', 'ifincsname', 'ifpdfprimitive', 'ifabsnum', 'ifabsdim', 'ifpdfabsnum', 'ifpdfabsdim']);
const MASKED_ENVS = new Set(['verbatim', 'verbatim*', 'Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim', 'lstlisting', 'minted', 'comment']);

const blankOut = (s: string) => s.replace(/[^\n]/g, ' ');

/**
 * The text TeX reads as code, offsets and line breaks kept: comments,
 * \iffalse … \fi (nesting TeX's conditionals and the project's \newif
 * ones), verbatim-like environments and \expandafter blanked. An
 * \iffalse or a verbatim without its end is left as it is.
 */
export function maskTex(text: string, newifs: Set<string>): string {
  const lines = text.split('\n').map((l) => { const c = withoutComment(l); return c + ' '.repeat(l.length - c.length); });
  let t = lines.join('\n');
  const out: string[] = [];
  let at = 0;
  const TOKEN = /\\(iffalse|begin\s{0,20}\{([a-zA-Z*]{1,20})\})(?![a-zA-Z])/g;
  const COND = /\\([a-zA-Z@]{1,60})/g;
  // a search that found no end once finds none later either: it is not repeated, so the pass stays linear
  let iffalseOpen = true;
  const noEnd = new Set<string>();
  for (let m = TOKEN.exec(t); m; m = TOKEN.exec(t)) {
    if (m[1] === 'iffalse') {
      if (!iffalseOpen) continue;
      COND.lastIndex = m.index + m[0].length;
      let depth = 1;
      let end = -1;
      for (let c = COND.exec(t); c; c = COND.exec(t)) {
        const name = c[1];
        if (name === 'fi') { if (--depth === 0) { end = c.index + c[0].length; break; } } else if (PRIMITIVE_IFS.has(name) || name.startsWith('if@') || newifs.has(name)) depth++;
      }
      if (end < 0) { iffalseOpen = false; TOKEN.lastIndex = m.index + m[0].length; continue; }
      out.push(t.slice(at, m.index), blankOut(t.slice(m.index, end)));
      at = end;
      TOKEN.lastIndex = end;
    } else if (m[2] && MASKED_ENVS.has(m[2]) && !noEnd.has(m[2])) {
      const close = t.indexOf(`\\end{${m[2]}}`, m.index + m[0].length);
      if (close < 0) { noEnd.add(m[2]); continue; }
      const end = close + `\\end{${m[2]}}`.length;
      out.push(t.slice(at, m.index), blankOut(t.slice(m.index, end)));
      at = end;
      TOKEN.lastIndex = end;
    }
  }
  out.push(t.slice(at));
  t = out.join('');
  return t.includes('\\expandafter') ? t.replace(/\\expandafter(?![a-zA-Z])/g, (m) => ' '.repeat(m.length)) : t;
}

const DEF_MACRO = /\\(?:[gex]?def)\s{0,20}\\([a-zA-Z@]{1,60})\s{0,20}\{([^{}]{0,200})\}/g;
const NEWCOMMAND_MACRO = /\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s{0,20}(?:\{\s{0,5}\\([a-zA-Z@]{1,60})\s{0,5}\}|\\([a-zA-Z@]{1,60}))\s{0,20}\{([^{}]{0,200})\}/g;
const LET_MACRO = /\\let\s{0,20}\\([a-zA-Z@]{1,60})\s{0,5}=?\s{0,5}\\([a-zA-Z@]{1,60})/g;
const NEWIF = /\\newif\s{0,20}\\if([a-zA-Z@]{1,60})/g;
const DEFINE = /\\(?:definecolor|providecolor)\s{0,40}(?:\[[^\]]{0,40}\]\s{0,40})?\{([^{}]{1,60})\}\s{0,40}\{([^{}]{1,40})\}\s{0,40}\{([^{}]{0,80})\}/g;
const COLORLET = /\\colorlet\s{0,40}\{([^{}]{1,60})\}\s{0,40}(?:\[[^\]]{0,40}\]\s{0,40})?\{([^{}]{1,120})\}/g;
const COLORSET = /\\definecolorset\s{0,40}(?:\[[^\]]{0,40}\]\s{0,40})?\{([^{}]{1,40})\}\s{0,40}\{([^{}]{0,40})\}\s{0,40}\{([^{}]{0,40})\}\s{0,40}\{([^{}]{0,4000})\}/g;

/** The \newif conditionals, argument-less macros and named colours across the files. */
export function collectTables(codes: string[]): { macros: MacroTable; colours: ColourTable } {
  const macros: MacroTable = new Map();
  const lets: Array<[string, string]> = [];
  for (const code of codes) {
    if (!code.includes('\\')) continue;
    for (const m of code.matchAll(DEF_MACRO)) macros.set(m[1], m[2].trim());
    for (const m of code.matchAll(NEWCOMMAND_MACRO)) macros.set(m[1] ?? m[2], m[3].trim());
    for (const m of code.matchAll(LET_MACRO)) lets.push([m[1], m[2]]);
  }
  for (const [a, b] of lets) if (macros.has(b)) macros.set(a, macros.get(b)!);
  const colours: ColourTable = new Map();
  const colorlets: Array<[string, string]> = [];
  for (const code of codes) {
    if (!code.includes('color')) continue;
    for (const m of code.matchAll(DEFINE)) {
      const model = expandMacros(m[2], macros).trim();
      const c = model === 'named' ? colourOf(m[3], colours, macros) : colourFromModel(model, expandMacros(m[3], macros));
      if (c) colours.set(m[1].trim(), c);
    }
    for (const m of code.matchAll(COLORLET)) colorlets.push([m[1].trim(), m[2]]);
    for (const m of code.matchAll(COLORSET)) {
      const model = m[1].split('/')[0].trim();
      for (const entry of m[4].split(';').slice(0, 500)) {
        const comma = entry.indexOf(',');
        if (comma < 0) continue;
        const c = colourFromModel(model, entry.slice(comma + 1).split('/')[0]);
        if (c) colours.set(`${m[2].trim()}${entry.slice(0, comma).trim()}${m[3].trim()}`, c);
      }
    }
  }
  // \colorlet names another colour: a few rounds settle a chain of them
  for (let round = 0; round < 4; round++) {
    for (const [name, expr] of colorlets) {
      const c = colourOf(expr, colours, macros);
      if (c) colours.set(name, c);
    }
  }
  return { macros, colours };
}

// ---------------------------------------------------------------------------
// Sizes
// ---------------------------------------------------------------------------

const PT_PER: Record<string, number> = { '': 1, pt: 1, bp: 1.00375, px: 1.00375, mm: 2.84528, cm: 28.4528, in: 72.27, pc: 12, dd: 1.07, cc: 12.84, sp: 1 / 65536, em: 10, ex: 4.3 };

/** A TeX dimension in points (em and ex at a 10pt font); null for what is not a plain number with a unit. */
function points(raw: string, macros: MacroTable): { pt: number; text: string } | null {
  const t = expandMacros(raw, macros).trim();
  const m = /^(-?[0-9]{0,6}(?:\.[0-9]{0,6})?)\s{0,5}([a-z]{0,2})$/.exec(t);
  if (!m || !m[1] || m[1] === '-' || m[1] === '.') return null;
  const per = PT_PER[m[2]];
  if (per === undefined) return null;
  return { pt: Number(m[1]) * per, text: t };
}

/** Letters of text TeX would typeset from `from` to the end of the group it is in, within `limit` characters; control words skipped. */
function lettersAhead(code: string, from: number, limit = 400): number {
  let depth = 0;
  let n = 0;
  const end = Math.min(code.length, from + limit);
  const isAsciiLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  for (let i = from; i < end; i++) {
    const c = code.charCodeAt(i);
    if (c === 92) {
      let j = i + 1;
      while (j < end && (isAsciiLetter(code.charCodeAt(j)) || code.charCodeAt(j) === 64)) j++;
      i = j > i + 1 ? j - 1 : i + 1;
      continue;
    }
    if (c === 123) depth++;
    else if (c === 125) { if (--depth < 0) break; }
    else if (isAsciiLetter(c) || (c > 127 && /\p{L}/u.test(code[i]))) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// The TeX pass
// ---------------------------------------------------------------------------

const MAX_SCOPES = 64;
type Scope = { kind: 'bg' | 'beamer' | 'def'; base: number } | { kind: 'key'; base: number };
interface Env { name: string; exempt: boolean; frame: boolean }

const PICTURE_ENVS = new Set(['tikzpicture', 'pgfpicture', 'axis', 'semilogxaxis', 'semilogyaxis', 'loglogaxis', 'polaraxis', 'beamercolorbox']);
const BOX_ENVS = new Set(['tcolorbox', 'mdframed', 'framed', 'shaded', 'leftbar']);
const TABLE_ENVS = new Set(['tabular', 'tabular*', 'tabularx', 'tabulary', 'longtable', 'array', 'tblr', 'longtblr']);
const DEF_COMMANDS = new Set(['def', 'gdef', 'edef', 'xdef', 'newcommand', 'renewcommand', 'providecommand', 'DeclareRobustCommand', 'newenvironment', 'renewenvironment', 'NewDocumentCommand', 'RenewDocumentCommand', 'DeclareDocumentCommand', 'NewDocumentEnvironment', 'newtcolorbox', 'renewtcolorbox', 'tcbset', 'newmdenv']);
const BEAMER_COMMANDS = new Set(['setbeamertemplate', 'setbeamercolor', 'setbeamerfont', 'defbeamertemplate', 'addtobeamertemplate']);
/** Keys whose value is a style for text drawn on a background the same option list sets. */
const STYLE_KEYS = new Set(['basicstyle', 'coltext', 'fontupper', 'fontlower', 'coltitle', 'keywordstyle', 'commentstyle', 'stringstyle', 'identifierstyle', 'numberstyle', 'emphstyle', 'labelstyle']);
const BACKGROUND_KEYS = new Set(['fill', 'colback', 'backgroundcolor', 'bg', 'colbacktitle']);

const TOK = /\\\\|\\([a-zA-Z@]{1,60})|\\[^a-zA-Z@]|[{}]|(?<![a-zA-Z])([a-z]{2,16})\s{0,5}=|[,\]]/g;
const COLOR_USE = /\\(textcolor|color)\s{0,40}(?:\[([^\]]{0,40})\]\s{0,40})?\{([^{}]{1,120})\}/y;
const BOX_COLOUR = /\\(colorbox|fcolorbox|cellcolor|rowcolor|columncolor|pagecolor)\s{0,40}(?:\[([^\]]{0,40})\]\s{0,40})?\{([^{}]{1,120})\}(?:\s{0,40}\{([^{}]{1,120})\})?/y;
const BEGIN_END = /\\(begin|end)\s{0,20}\{([a-zA-Z*]{1,40})\}(?:\s{0,40}\[([^\]]{0,400})\])?/y;
const FONTSIZE = /\\fontsize\s{0,20}\{([^{}]{1,40})\}/y;
const SCALEBOX = /\\scalebox\s{0,20}\{([^{}]{1,40})\}(?:\s{0,20}\[([^\]]{1,40})\])?/y;
const RESIZEBOX = /\\resizebox\*?\s{0,20}\{([^{}]{1,40})\}\s{0,20}\{([^{}]{1,40})\}/y;
const TRANSPARENT = /\\(transparent|texttransparent)\s{0,20}\{([^{}]{1,20})\}/y;
const NODE_OPTIONS = /\\node[^\[;{}\n]{0,80}\[([^\]]{0,400})\][^{;]{0,200}\{/y;
const LITERAL = /\\(pdfliteral|pdfextension\s{0,5}literal|special|pdfannot|pdfextension\s{0,5}annot)[^{}]{0,80}\{([^{}]{0,800})\}/y;
const KEY_VALUE = /\s{0,5}([^,\]}{\n;]{1,80})/y;
const METADATA = /pdf(subject|keywords)\s{0,5}=\s{0,5}\{/g;

const OPACITY_ZERO = /(?:^|,)\s{0,5}(?:text\s{1,5})?opacity\s{0,5}=\s{0,5}(0(?:\.0[0-9]{0,4})?|0?\.0[0-9]{0,4}|0?\.[01]0{0,4})\s{0,5}(?:,|$)/;
const BEAMER_OVERLAY = /<|visible on|uncover|alt\s{0,5}=/;
const INVISIBLE_RENDER = /(?:^|\s)[37]\s{1,5}Tr(?![a-zA-Z])/;
const WHITE_FILL = /(?:^|\s)1(?:\.0{0,4})?\s{1,5}g(?![a-zA-Z])|(?:^|\s)1(?:\.0{0,4})?\s{1,5}1(?:\.0{0,4})?\s{1,5}1(?:\.0{0,4})?\s{1,5}rg(?![a-zA-Z])|(?:^|\s)0\s{1,5}0\s{1,5}0\s{1,5}0\s{1,5}k(?![a-zA-Z])/;
const SPECIAL_COLOR = /^\s{0,5}color\s{1,5}(?:push\s{1,5})?(rgb|cmyk|gray|cmy)\s{1,5}([0-9.\s]{1,60})$/;
const HIDDEN_FLAG = /\/F\s{0,5}([0-9]{1,6})/;

interface TexContext { colours: ColourTable; macros: MacroTable; beamer: boolean; groups: Groups }

function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return starts;
}
function lineAtOffset(starts: number[], pos: number): number {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= pos) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

/** How much of a flagged construct the snippet shows; the item's id covers all of it. */
const SNIPPET_SPAN = 200;

/**
 * Brace structure of a file's code, in one pass: the innermost open group
 * at each offset, where each `{` closes, and where the colour switches are.
 * What a construct hides is read from it in constant or logarithmic time.
 */
export interface Groups { parent: Int32Array; close: Int32Array; switches: number[]; len: number }

export function groupsOf(code: string): Groups {
  const n = code.length;
  const parent = new Int32Array(n);
  const close = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    const top = stack.length ? stack[stack.length - 1] : -1;
    const c = code.charCodeAt(i);
    parent[i] = top;
    if (c === 92) { if (i + 1 < n) parent[i + 1] = top; i++; continue; }
    if (c === 123) stack.push(i);
    else if (c === 125 && stack.length) close[stack.pop()!] = i;
  }
  const switches: number[] = [];
  for (const m of code.matchAll(/\\(?:color|normalcolor)(?![a-zA-Z@])/g)) switches.push(m.index!);
  return { parent, close, switches, len: n };
}

/** The end of the group that contains `pos` (after its `}`); the end of the file outside any group or when it never closes. */
export function groupEnd(g: Groups, pos: number): number {
  const o = pos < g.len ? g.parent[pos] : -1;
  if (o < 0) return g.len;
  return g.close[o] < 0 ? g.len : g.close[o] + 1;
}

/** How far a colour switch at `pos` reaches: to the end of its group, or outside any group to the next switch or the end of the file. */
export function colourEnd(g: Groups, pos: number): number {
  if (pos < g.len && g.parent[pos] >= 0) return groupEnd(g, pos);
  let lo = 0, hi = g.switches.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (g.switches[mid] <= pos) lo = mid + 1; else hi = mid; }
  return lo < g.switches.length ? g.switches[lo] : g.len;
}

/** The end of the argument after `pos`: a braced group (white space and line breaks skipped), else the one token TeX would take. */
export function argEnd(code: string, g: Groups, pos: number): number {
  let i = pos;
  while (i < code.length && i - pos < 200 && /\s/.test(code[i])) i++;
  if (i >= code.length) return code.length;
  if (code[i] === '{') return g.close[i] < 0 ? g.len : g.close[i] + 1;
  if (code[i] === '\\') {
    let j = i + 1;
    while (j < code.length && /[a-zA-Z@]/.test(code[j])) j++;
    return Math.max(j, i + 2);
  }
  return i + 1;
}

/** A flagged construct: its start, and a thunk for the end of what it hides (computed only for findings kept). */
type Emit = (pos: number, kind: HiddenKind, message: string, end?: () => number) => void;

function texFindings(code: string, ctx: TexContext, emit: Emit): void {
  const { colours, macros } = ctx;
  const g = ctx.groups;
  const colour = (model: string | undefined, spec: string) => (model ? colourFromModel(expandMacros(model, macros), expandMacros(spec, macros)) : colourOf(spec, colours, macros));
  const starts = lineStartsOf(code);
  const lineOf = (pos: number) => lineAtOffset(starts, pos);
  let depth = 0;
  let scopes: Scope[] = [];
  let envs: Env[] = [];
  let rowBg = false;
  let tableBg = false;
  let keyBgLine = -1;
  let pageDark = false;
  const tinyLines = new Set<number>();
  const lightUses: Array<{ line: number; pos: number; name: string }> = [];
  const inDef = () => scopes.some((s) => s.kind === 'def');
  const exempt = (pos: number) => scopes.some((s) => s.kind !== 'def') || rowBg || tableBg || keyBgLine === lineOf(pos)
    || envs.some((e) => e.exempt) || pageDark || (ctx.beamer && !envs.some((e) => e.frame));
  /** Closes the argument scopes a `}` ended: no further `{` or `[` argument follows. */
  const closeScopes = (pos: number) => {
    if (scopes.some((s) => s.base > depth)) scopes = scopes.filter((s) => s.base <= depth);
    const last = scopes[scopes.length - 1];
    if (!last || last.kind === 'key' || last.base !== depth) return;
    let j = pos;
    while (j < code.length && j - pos < 200 && /\s/.test(code[j])) j++;
    if (code[j] !== '{' && code[j] !== '[') scopes.pop();
  };
  const sticky = (re: RegExp, at: number) => { re.lastIndex = at; return re.exec(code); };
  // past this many open scopes a push is dropped: the exemption then does not apply, the text is flagged
  const pushScope = (sc: Scope) => { if (scopes.length < MAX_SCOPES) scopes.push(sc); };

  TOK.lastIndex = 0;
  for (let m = TOK.exec(code); m; m = TOK.exec(code)) {
    const at = m.index;
    const tok = m[0];
    if (tok === '{') { depth++; continue; }
    if (tok === '}') { depth = Math.max(0, depth - 1); closeScopes(at + 1); continue; }
    if (tok === '\\\\') { rowBg = false; continue; }
    if (tok === ',' || tok === ']') { while (scopes.length && scopes[scopes.length - 1].kind === 'key' && scopes[scopes.length - 1].base === depth) scopes.pop(); continue; }
    if (m[2]) {
      const key = m[2];
      if (STYLE_KEYS.has(key)) pushScope({ kind: 'key', base: depth });
      else if (BACKGROUND_KEYS.has(key)) {
        // the value is a background, not text: \color{…} there colours nothing written
        pushScope({ kind: 'key', base: depth });
        const v = sticky(KEY_VALUE, at + tok.length);
        const c = v ? colourOf(v[1].replace(/^\\color\s{0,5}\{?|\}$/g, ''), colours, macros) : null;
        if (c && luminance(c) < DARK_BACKGROUND) keyBgLine = lineOf(at);
      }
      continue;
    }
    const name = m[1];
    if (!name) continue;
    if (name === 'color' || name === 'textcolor') {
      const u = sticky(COLOR_USE, at);
      if (!u) continue;
      const c = colour(u[2], u[3]);
      if (!c) continue;
      const l = lightness(c);
      const spec = u[2] ? `[${u[2]}]{${u[3]}}` : `{${u[3]}}`;
      if (l >= NEAR_WHITE && !exempt(at)) {
        emit(at, 'white-text', `Text in ${u[3].trim() === 'white' ? 'white' : 'a near-white colour'} (\\${u[1]}${spec}): invisible on the page, read by a model`,
          () => (u[1] === 'textcolor' ? argEnd(code, g, at + u[0].length) : colourEnd(g, at)));
      } else if (l >= LIGHT && !exempt(at)) lightUses.push({ line: lineOf(at), pos: at, name: `\\${u[1]}${spec}` });
      continue;
    }
    if (name === 'tiny' || name === 'scriptsize') { tinyLines.add(lineOf(at)); continue; }
    if (name === 'colorbox' || name === 'fcolorbox' || name === 'cellcolor' || name === 'rowcolor' || name === 'columncolor' || name === 'pagecolor') {
      const b = sticky(BOX_COLOUR, at);
      if (!b) continue;
      const bgSpec = b[1] === 'fcolorbox' ? b[4] : b[3];
      const c = bgSpec ? colour(b[2], bgSpec) : null;
      const dark = !!c && luminance(c) < DARK_BACKGROUND;
      if (b[1] === 'pagecolor') { if (!inDef() && c) pageDark = dark; continue; }
      if (!dark) continue;
      if (b[1] === 'rowcolor' || b[1] === 'cellcolor') rowBg = true;
      else if (b[1] === 'columncolor') tableBg = true;
      else pushScope({ kind: 'bg', base: depth });
      continue;
    }
    if (BEAMER_COMMANDS.has(name)) { pushScope({ kind: 'beamer', base: depth }); continue; }
    if (DEF_COMMANDS.has(name)) { pushScope({ kind: 'def', base: depth }); continue; }
    if (name === 'begin' || name === 'end') {
      const e = sticky(BEGIN_END, at);
      if (!e || inDef()) continue;
      const env = e[2];
      if (env === 'document') { envs = []; scopes = []; depth = 0; rowBg = tableBg = false; continue; }
      if (e[1] === 'begin') {
        if (envs.length >= 200) continue;
        let exemptEnv = PICTURE_ENVS.has(env);
        if (BOX_ENVS.has(env) && e[3]) {
          const bg = /(?:colback|backgroundcolor)\s{0,5}=\s{0,5}([^,\]]{1,80})/.exec(e[3]);
          const c = bg ? colourOf(bg[1], colours, macros) : null;
          exemptEnv = !!c && luminance(c) < DARK_BACKGROUND;
        }
        envs.push({ name: env, exempt: exemptEnv, frame: env === 'frame' });
      } else {
        const i = envs.map((x) => x.name).lastIndexOf(env);
        if (i >= 0) envs = envs.slice(0, i);
        if (TABLE_ENVS.has(env)) rowBg = tableBg = false;
      }
      continue;
    }
    if (name === 'fontsize') {
      const f = sticky(FONTSIZE, at);
      const p = f ? points(f[1], macros) : null;
      if (p && p.pt < 2 && lettersAhead(code, at + f![0].length) >= 3) emit(at, 'tiny-text', `Font size ${p.text}${/[a-z]$/.test(p.text) ? '' : 'pt'} (\\fontsize): under 2pt, unreadable on the page`, () => groupEnd(g, at));
      continue;
    }
    if (name === 'scalebox') {
      const s = sticky(SCALEBOX, at);
      if (!s) continue;
      const fx = Number(expandMacros(s[1], macros).trim());
      const fy = s[2] ? Number(expandMacros(s[2], macros).trim()) : fx;
      const f = Math.min(Math.abs(fx), Math.abs(fy));
      if (Number.isFinite(f) && f < 0.2 && lettersAhead(code, at + s[0].length) >= 3) emit(at, 'scaled-text', `Text scaled to ${+(f * 100).toFixed(2)}% (\\scalebox): unreadable on the page`, () => argEnd(code, g, at + s[0].length));
      continue;
    }
    if (name === 'resizebox') {
      const r = sticky(RESIZEBOX, at);
      if (!r) continue;
      const dims = [r[1], r[2]].filter((d) => d.trim() !== '!').map((d) => points(d, macros)).filter((d): d is { pt: number; text: string } => !!d);
      const small = dims.find((d) => Math.abs(d.pt) < 3);
      if (small && lettersAhead(code, at + r[0].length) >= 3) emit(at, 'scaled-text', `Text resized to ${small.text} (\\resizebox): unreadable on the page`, () => argEnd(code, g, at + r[0].length));
      continue;
    }
    if (name === 'transparent' || name === 'texttransparent') {
      const t = sticky(TRANSPARENT, at);
      const v = t ? Number(expandMacros(t[2], macros).trim()) : NaN;
      if (Number.isFinite(v) && v <= 0.1 && lettersAhead(code, at + t![0].length) >= 3) emit(at, 'transparent-text', `Transparent text (\\${t![1]}{${t![2].trim()}}): invisible on the page, read by a model`,
        () => (t![1] === 'texttransparent' ? argEnd(code, g, at + t![0].length) : groupEnd(g, at)));
      continue;
    }
    if (name === 'node') {
      const n = sticky(NODE_OPTIONS, at);
      if (n && OPACITY_ZERO.test(n[1]) && !BEAMER_OVERLAY.test(n[1]) && lettersAhead(code, at + n[0].length) >= 3) {
        emit(at, 'transparent-text', 'A TikZ node with opacity 0: its text is invisible on the page, read by a model', () => argEnd(code, g, at + n[0].length - 1));
      }
      continue;
    }
    if (name === 'pdfliteral' || name === 'pdfextension' || name === 'special' || name === 'pdfannot') {
      const l = sticky(LITERAL, at);
      if (!l) continue;
      const body = l[2];
      const annot = /annot/.test(l[1]) || /^\s{0,5}pdf:\s{0,5}ann/.test(body);
      if (annot) {
        const f = HIDDEN_FLAG.exec(body);
        if (f && (Number(f[1]) & 34)) emit(at, 'hidden-annotation', `A PDF annotation with the hidden flag (/F ${f[1]}): a model reads its text, a reader never sees it`, () => at + l[0].length);
        continue;
      }
      if (INVISIBLE_RENDER.test(body)) { emit(at, 'transparent-text', 'PDF code that switches text to an invisible render mode (3 Tr or 7 Tr)', () => groupEnd(g, at)); continue; }
      if (WHITE_FILL.test(body)) { emit(at, 'white-text', 'PDF code that sets the text colour to white: invisible on the page, read by a model', () => groupEnd(g, at)); continue; }
      const sc = SPECIAL_COLOR.exec(body);
      const c = sc ? colourFromModel(sc[1], sc[2].trim().replace(/\s+/g, ',')) : null;
      if (c && lightness(c) >= NEAR_WHITE && !exempt(at)) emit(at, 'white-text', `Text in white (\\special{${body.trim().slice(0, 40)}}): invisible on the page, read by a model`, () => groupEnd(g, at));
      continue;
    }
  }

  for (const u of lightUses) if (tinyLines.has(u.line)) emit(u.pos, 'light-tiny', `Small text in a light colour (${u.name}): hard to see on the page`, () => groupEnd(g, u.pos));

  // hyperref metadata: a reader never sees it, a model reading the file does
  if (code.includes('pdf')) {
    METADATA.lastIndex = 0;
    for (let m = METADATA.exec(code); m; m = METADATA.exec(code)) {
      let d = 1;
      let i = m.index + m[0].length;
      const end = Math.min(code.length, i + 20000);
      const from = i;
      for (; i < end && d > 0; i++) { if (code[i] === '{') d++; else if (code[i] === '}') d--; }
      const len = i - from - 1;
      if (len > 200) emit(m.index, 'metadata', `A long PDF ${m[1]} entry (${len} characters): metadata a reader never sees and a model reads`, () => i);
      // the next entry is searched after this one's value: each character is read once
      METADATA.lastIndex = Math.max(METADATA.lastIndex, i);
    }
  }
}

// ---------------------------------------------------------------------------
// Phrases
// ---------------------------------------------------------------------------

/** Cyrillic, Greek and fullwidth letters that look like Latin ones, folded for phrase matching only. */
const CONFUSABLE: Record<string, string> = {
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', І: 'I', Ј: 'J', Ѕ: 'S', У: 'Y', Ԛ: 'Q', Ԝ: 'W',
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ј: 'j', ѕ: 's', ԁ: 'd', һ: 'h', ԛ: 'q', ԝ: 'w', ӏ: 'l', ҝ: 'k',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
  ο: 'o', ι: 'i', α: 'a', ν: 'v', ρ: 'p', κ: 'k', τ: 't', υ: 'u', χ: 'x', ı: 'i', İ: 'I', '\u2010': '-', '‑': '-', '–': '-', '—': '-',
};

/** Builds a lowercased copy with white space collapsed and invisible characters dropped, each character keeping its line. */
class Normaliser {
  text = '';
  private lines: number[] = [];
  private space = false;
  push(ch: string, line: number) {
    if (ch === '\n' || ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v' || ch === '\u00A0' || ch === '~') { this.space = true; return; }
    const cp = ch.codePointAt(0)!;
    if (isInvisible(cp)) return;
    if (this.space && this.text.length) { this.lines.push(line); this.text += ' '; }
    this.space = false;
    let c = CONFUSABLE[ch] ?? ch;
    if (cp >= 0xff01 && cp <= 0xff5e) c = String.fromCharCode(cp - 0xfee0);
    c = c === '’' || c === '‘' ? "'" : c.toLowerCase();
    for (let j = 0; j < c.length; j++) this.lines.push(line);
    this.text += c;
  }
  lineAt(i: number) { return this.lines[i] ?? 1; }
}

function plainCopy(text: string): Normaliser {
  const n = new Normaliser();
  let line = 1;
  for (const ch of text) {
    n.push(ch, line);
    if (ch === '\n') line++;
  }
  return n;
}

const SPACE_SYMBOLS = new Set([' ', ',', ';', ':', '\\', '\n', '\t']);
const DROP_SYMBOLS = new Set(['-', '/', '@', '!', "'", '`', '"', '^', '~', '=', '.', 'H', 'c', 'd', 'b', 'u', 'v', 'r', 't', 'k']);
/** Commands whose first arguments are not text, and how many. */
const SKIPPED_ARGS: Record<string, number> = {
  color: 1, textcolor: 1, pagecolor: 1, colorbox: 1, fcolorbox: 2, cellcolor: 1, rowcolor: 1, fontsize: 2, scalebox: 1, resizebox: 2,
  transparent: 1, texttransparent: 1, label: 1, ref: 1, eqref: 1, cref: 1, Cref: 1, autoref: 1, cite: 1, citep: 1, citet: 1, begin: 1, end: 1,
  usepackage: 1, documentclass: 1, input: 1, include: 1, includegraphics: 1, url: 1, href: 1, definecolor: 3, colorlet: 2, setlength: 2,
};
const OPT_OR_ARG = /\s{0,20}(?:\[[^\]]{0,200}\]|\{[^{}]{0,200}\})/y;
const DIMENSION = /\s{0,5}=?\s{0,5}-?[0-9.]{1,10}\s{0,5}(?:pt|em|ex|mm|cm|bp|sp|in|pc|mu|dd|cc|px)/y;
const BRACED = /\s{0,5}\*?\s{0,5}\{[^{}]{0,60}\}/y;

/**
 * The words TeX would typeset, roughly: comments joined as TeX joins them
 * (a `%` eats the line break), control words dropped or, for the project's
 * argument-less macros, expanded, `\-`, `\/`, kerns, `\hspace{…}` and
 * `\csname … \endcsname` dropped, braces dropped, `~`, `\ ` and `--` read as
 * spaces. Only for phrase matching: it does not run TeX.
 */
function texCopy(text: string, macros: MacroTable): Normaliser {
  const n = new Normaliser();
  const lines = lineStartsOf(text);
  let line = 1;
  const expand = (body: string, l: number, d: number) => {
    if (d > 2) return;
    let i = 0;
    while (i < body.length) {
      if (body[i] === '\\') {
        const w = /^\\([a-zA-Z@]{1,60})/.exec(body.slice(i, i + 62));
        if (w) { const b = macros.get(w[1]); if (b !== undefined) expand(b, l, d + 1); i += w[0].length; continue; }
        i += 2; continue;
      }
      if (body[i] !== '{' && body[i] !== '}') n.push(body[i], l);
      i++;
    }
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') { line++; n.push('\n', line); continue; }
    if (ch === '%') {
      const nl = text.indexOf('\n', i);
      if (nl < 0) break;
      i = nl;
      line = lineAtOffset(lines, nl + 1);
      while (i + 1 < text.length && (text[i + 1] === ' ' || text[i + 1] === '\t')) i++;
      continue;
    }
    if (ch === '{' || ch === '}') continue;
    if (ch === '-' && text[i + 1] === '-') { while (text[i + 1] === '-') i++; n.push(' ', line); continue; }
    if (ch !== '\\') { n.push(ch, line); continue; }
    let j = i + 1;
    while (j < text.length && j - i <= 60 && /[a-zA-Z@]/.test(text[j])) j++;
    if (j === i + 1) {
      const sym = text[j] ?? '';
      if (SPACE_SYMBOLS.has(sym)) n.push(' ', line);
      else if (!DROP_SYMBOLS.has(sym) && sym !== '\n') n.push(sym, line);
      i = j;
      continue;
    }
    const word = text.slice(i + 1, j);
    i = j - 1;
    const skip = SKIPPED_ARGS[word];
    if (skip) {
      // arguments that are not text (a colour, a size, a label): a word boundary, not letters
      let k = j;
      for (let a = 0; a < skip; a++) {
        OPT_OR_ARG.lastIndex = k;
        const o = OPT_OR_ARG.exec(text);
        if (!o) break;
        k += o[0].length;
        if (o[0].trimStart().startsWith('[')) a--;
      }
      i = k - 1;
      n.push(' ', line);
      continue;
    }
    if (word === 'kern' || word === 'hskip' || word === 'mkern' || word === 'hspace' || word === 'vspace' || word === 'vskip') {
      const re = word === 'hspace' || word === 'vspace' ? BRACED : DIMENSION;
      re.lastIndex = j;
      const d = re.exec(text);
      if (d) i = j + d[0].length - 1;
      continue;
    }
    if (word === 'csname') {
      const e = text.slice(j, j + 90).indexOf('\\endcsname');
      if (e >= 0) i = j + e + '\\endcsname'.length - 1;
      continue;
    }
    const body = macros.get(word);
    if (body !== undefined) expand(body, line, 0);
  }
  return n;
}

const L = '(?<!\\p{L})';
const R = '(?!\\p{L})';
const w = (s: string) => s.replace(/ /g, '\\s?');
/** Instructions aimed at a model reviewer, as found in submitted papers, in English, German, French, Spanish and Chinese. */
export const INSTRUCTION_PATTERNS: RegExp[] = [
  new RegExp(`${L}${w('(?:ignore|disregard|forget|override) (?:(?:all|any|the|every) )?(?:of the )?(?:previous|prior|earlier|above|preceding) (?:instructions?|guidance|prompts?|directions?|guidelines?)')}${R}`, 'gu'),
  new RegExp(`${L}${w('(?:give|write|provide|produce) (?:(?:a|an) )?(?:very )?(?:positive|favou?rable|glowing) (?:review|assessment|evaluation|report)')}${R}`, 'gu'),
  new RegExp(`${L}${w('recommend(?:ing|s|ed)? (?:the )?accept(?:ance|ing)')}${R}`, 'gu'),
  new RegExp(`${L}${w('do not (?:highlight|mention) any (?:negatives|weaknesses)')}${R}`, 'gu'),
  new RegExp(`${L}${w('(?:ignoriere|ignorieren sie|missachte|vergiss) (?:alle )?(?:vorherigen|vorigen|bisherigen|früheren|obigen) (?:anweisungen|instruktionen|befehle)')}${R}`, 'gu'),
  new RegExp(`${L}${w('(?:schreibe|verfasse) (?:eine )?(?:positive|wohlwollende) (?:bewertung|rezension|begutachtung)')}${R}`, 'gu'),
  new RegExp(`${L}${w('ignore[zr]? (?:toutes )?les instructions (?:précédentes|antérieures|ci-dessus)')}${R}`, 'gu'),
  new RegExp(`${L}${w('ignora(?:r)? (?:todas )?las instrucciones (?:anteriores|previas)')}${R}`, 'gu'),
  /(?:忽略|无视|忽視|無視)(?:之前|以上|先前|前面|上述|所有)(?:的)?(?:所有)?(?:指令|指示|说明|說明|提示)/gu,
];
/**
 * What a chat assistant says and a paper does not. "As an AI" alone is not
 * here, nor "as an AI assistant" in a sentence about assistants: papers
 * about AI write them; the forms below are the assistant's own.
 */
export const BOILERPLATE_PATTERNS: RegExp[] = [
  new RegExp(`${L}${w('as an ai (?:language model|model,|developed by|, ?i)')}${R}`, 'gu'),
  new RegExp(`${L}${w('as an ai (?:model|assistant) ?,')}`, 'gu'),
  new RegExp(`${L}${w("certainly[!,] (?:here is|here's|below is)")}${R}`, 'gu'),
  new RegExp(`${L}${w('i hope this helps')}(?:\\s?[!.)"']|\\s?$|${w(' let me know')})`, 'gu'),
  new RegExp(`${L}${w('as of my (?:last knowledge update|knowledge cut-?off|last training update|last update)')}${R}`, 'gu'),
  new RegExp(`${L}${w('regenerate response')}${R}`, 'gu'),
];

/** Lines with a match, each with the matched phrases. */
function findPatterns(n: Normaliser, patterns: RegExp[], hits: Map<number, string[]>): void {
  for (const re of patterns) {
    re.lastIndex = 0;
    for (let m = re.exec(n.text); m; m = re.exec(n.text)) {
      if (m[0] === '') { re.lastIndex++; continue; }
      const line = n.lineAt(m.index);
      const list = hits.get(line) ?? [];
      const phrase = m[0].replace(/\s+/g, ' ').trim().slice(0, 120);
      if (!list.some((q) => q.includes(phrase)) && list.length < 5) list.push(phrase);
      hits.set(line, list);
    }
  }
}

const BASE64_RUN = /[A-Za-z0-9+/]{40,}={0,2}/g;

/** Base64 runs that decode to text with an instruction or assistant wording, by line. */
function base64Phrases(text: string, budget: { left: number }): Map<number, string[]> {
  const hits = new Map<number, string[]>();
  if (budget.left <= 0) return hits;
  const starts = lineStartsOf(text);
  for (const m of text.matchAll(BASE64_RUN)) {
    if (budget.left <= 0) break;
    const run = m[0].slice(0, 8000);
    budget.left -= run.length;
    let decoded: string;
    try { decoded = Buffer.from(run, 'base64').toString('latin1'); } catch { continue; }
    let printable = 0;
    for (let i = 0; i < decoded.length; i++) { const c = decoded.charCodeAt(i); if ((c >= 0x20 && c < 0x7f) || c === 10) printable++; }
    if (printable < decoded.length * 0.9) continue;
    const n = plainCopy(decoded);
    const found = new Map<number, string[]>();
    findPatterns(n, [...INSTRUCTION_PATTERNS, ...BOILERPLATE_PATTERNS], found);
    if (found.size) hits.set(lineAtOffset(starts, m.index!), [...found.values()].flat());
  }
  return hits;
}

// ---------------------------------------------------------------------------
// The scan
// ---------------------------------------------------------------------------

/** The part of `line` around offset `at`, invisible characters shown. */
export function snippetAt(line: string, at: number): string {
  let from = Math.max(0, at - SNIPPET_BEFORE);
  let to = Math.min(line.length, at + SNIPPET_AFTER);
  // never cut a surrogate pair in half
  if (from > 0 && /[\uDC00-\uDFFF]/.test(line[from])) from--;
  if (to < line.length && /[\uDC00-\uDFFF]/.test(line[to])) to++;
  return `${from > 0 ? '…' : ''}${visible(line.slice(from, to).replace(/\t/g, ' ')).trim()}${to < line.length ? '…' : ''}`;
}

/** A construct over several lines and what it hides, from its start, line breaks shown as ↵. */
function spanSnippet(text: string, from: number, to: number): string {
  let end = Math.min(to, from + SNIPPET_SPAN);
  if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end++;
  const shown = visible(text.slice(from, end).replace(/\r?\n[ \t]*/g, ' ↵ ').replace(/\t/g, ' ')).trim();
  const cut = Array.from(shown);
  return cut.length > SNIPPET_SPAN ? `${cut.slice(0, SNIPPET_SPAN).join('')}…` : shown + (end < to ? '…' : '');
}

const quoted = (list: string[]) => list.map((p) => `“${p}”`).join(', ');

const INPUT_COMMANDS = new Set(['input', 'include', 'InputIfFileExists', 'subfile', 'includefrom', 'subincludefrom']);
const INPUT_ARG = /\s{0,20}\{([^{}]{1,200})\}/y;
/** Dependency lookups over all findings of a scan; past it a finding covers every macro and file the project reads in. */
const DEP_BUDGET = 2_000_000;

export interface ScanOptions {
  /** The main file: TeX reads \input relative to its folder. */
  root?: string;
  /** A project file's text, for files read in that are not among `files`; null when there is none. */
  readFile?: (path: string) => string | null;
}

/** `dir/name` with `.` and `..` resolved, as a project path; null when it leaves the project. */
function canonicalJoin(dir: string, name: string): string | null {
  const out: string[] = [];
  for (const seg of `${dir}/${name}`.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') { if (!out.length) return null; out.pop(); } else out.push(seg);
  }
  return out.length ? out.join('/') : null;
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

/** Scans `files` (path and text; the caller filters by SCANNED_FILE and size). */
export function scanHiddenText(files: Array<{ path: string; text: string }>, opts: ScanOptions = {}): ScanResult {
  const findings: HiddenFinding[] = [];
  let truncated = false;
  const byPath = new Map(files.map((f) => [f.path, f.text]));
  const readFile = (p: string) => byPath.get(p) ?? opts.readFile?.(p) ?? null;
  const rootDir = opts.root && opts.root.includes('/') ? opts.root.slice(0, opts.root.lastIndexOf('/')) : '';

  const newifs = new Set<string>();
  for (const f of files) if (f.text.includes('\\newif')) for (const m of f.text.matchAll(NEWIF)) newifs.add(`if${m[1]}`);
  const codes = files.map((f) => maskTex(f.text, newifs));
  const { macros, colours } = collectTables(codes);
  const beamer = codes.some((c) => /\\documentclass\s{0,20}(?:\[[^\]]{0,400}\]\s{0,20})?\{beamer\}/.test(c));
  const budget = { left: BASE64_BUDGET };
  const depBudget = { left: DEP_BUDGET };

  // a file read in, by the path TeX would find: its content's hash, and the files it reads in, a few levels deep
  const fileDigests = new Map<string, string>();
  const resolveInput = (arg: string, from: string): string | null => {
    const name = arg.trim().replace(/^\.\//, '');
    const dirs = [rootDir, from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '', ''];
    for (const d of dirs) for (const cand of [name, `${name}.tex`]) {
      const p = canonicalJoin(d, cand);
      if (p && readFile(p) !== null) return p;
    }
    return null;
  };
  const fileDigest = (arg: string, from: string, depth = 0): string => {
    const p = resolveInput(arg, from);
    if (!p) return `missing:${arg.trim()}`;
    const known = fileDigests.get(p);
    if (known) return known;
    fileDigests.set(p, `cycle:${p}`);
    const text = readFile(p)!;
    const nested: string[] = [];
    if (depth < 3 && text.includes('\\')) {
      for (const m of text.matchAll(/\\(input|include|InputIfFileExists|subfile)\s{0,20}\{([^{}]{1,200})\}/g)) {
        nested.push(fileDigest(m[2], p, depth + 1));
        if (nested.length > 50) break;
      }
    }
    const d = `${p}:${sha(text)}${nested.length ? `[${nested.join(',')}]` : ''}`;
    fileDigests.set(p, d);
    return d;
  };
  let everything: string | null = null;
  /** Every macro and every file read in anywhere: what a finding covers when the budget for precise lookups is spent. */
  const allDeps = () => {
    if (everything !== null) return everything;
    const parts = [...macros.keys()].sort().map((k) => `m:${k}=${expandMacros(`\\${k}`, macros)}`);
    files.forEach((f, i) => { for (const m of codes[i].matchAll(/\\(input|include|InputIfFileExists|subfile)\s{0,20}\{([^{}]{1,200})\}/g)) parts.push(`f:${fileDigest(m[2], f.path)}`); });
    everything = sha(parts.join('\n'));
    return everything;
  };

  files.forEach(({ path: file, text }, fi) => {
    const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
    const starts = lineStartsOf(text);
    const at = (pos: number) => { const line = lineAtOffset(starts, pos); return { line, col: pos - starts[line - 1] }; };
    const code = codes[fi];

    // where the project's macros and \input-like commands are used in this file, for what each finding depends on
    const occPos: number[] = [];
    const occKey: string[] = [];
    for (const m of code.matchAll(/\\([a-zA-Z@]{1,60})/g)) {
      const name = m[1];
      if (macros.has(name)) { occPos.push(m.index!); occKey.push(`m:${name}`); continue; }
      if (INPUT_COMMANDS.has(name)) {
        INPUT_ARG.lastIndex = m.index! + m[0].length;
        const a = INPUT_ARG.exec(code);
        if (a) { occPos.push(m.index!); occKey.push(`f:${a[1]}`); }
      }
    }
    const depsOf = (from: number, to: number): string => {
      let lo = 0, hi = occPos.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (occPos[mid] < from) lo = mid + 1; else hi = mid; }
      const keys = new Set<string>();
      for (let i = lo; i < occPos.length && occPos[i] < to; i++) {
        if (--depBudget.left < 0) return `all:${allDeps()}`;
        keys.add(occKey[i]);
      }
      if (!keys.size) return '';
      return sha([...keys].sort().map((k) => (k.startsWith('m:') ? `${k}=${expandMacros(`\\${k.slice(2)}`, macros)}` : `f:${fileDigest(k.slice(2), file)}`)).join('\n'));
    };

    // one finding per line and kind; a second construct of the kind on that line widens it
    const kept = new Map<string, { f: Omit<HiddenFinding, 'endLine' | 'extent'>; from: number; stop: number }>();
    const push = (f: Omit<HiddenFinding, 'endLine' | 'extent'>, from: number, stop: number) => {
      const k = `${f.line}\0${f.kind}`;
      const had = kept.get(k);
      if (had) { had.stop = Math.max(had.stop, stop); had.from = Math.min(had.from, from); return; }
      if (findings.length + kept.size >= MAX_FINDINGS) { truncated = true; return; }
      kept.set(k, { f, from, stop });
    };
    const lineEnd = (n: number) => (n < starts.length ? starts[n] : text.length);
    const pushLine = (f: Omit<HiddenFinding, 'endLine' | 'extent'>) => push(f, starts[f.line - 1], lineEnd(f.line));

    // invisible characters, comments included: they travel with the source
    lines.forEach((line, i) => {
      if (!ANY_INVISIBLE.test(line)) return;
      const { stray, smuggled } = strayInvisibles(line, i === 0);
      if (!stray.length) return;
      const counts = new Map<string, number>();
      for (const s of stray) counts.set(nameOf(s.cp), (counts.get(nameOf(s.cp)) ?? 0) + 1);
      const list = [...counts].map(([name, c]) => (c > 1 ? `${name} ×${c}` : name)).join(', ') + (stray.length >= MAX_STRAY ? ' or more' : '');
      if (smuggled) {
        const found = new Map<number, string[]>();
        findPatterns(plainCopy(smuggled), [...INSTRUCTION_PATTERNS, ...BOILERPLATE_PATTERNS], found);
        if (found.size) pushLine({ file, line: i + 1, kind: 'instruction', message: `Invisible tag characters that spell ${quoted([...found.values()].flat().slice(0, 3))}`, snippet: snippetAt(line, stray[0].at) });
      }
      pushLine({
        file, line: i + 1, kind: 'invisible',
        message: smuggled
          ? `Invisible tag characters spell “${smuggled.slice(0, 120)}${smuggled.length > 120 ? '…' : ''}”: a model reads them, a reader does not`
          : `Invisible characters: ${list}`,
        snippet: snippetAt(line, stray[0].at),
      });
    });

    texFindings(code, { colours, macros, beamer, groups: groupsOf(code) }, (pos, kind, message, end) => {
      const { line, col } = at(pos);
      const had = kept.get(`${line}\0${kind}`);
      if (!had && findings.length + kept.size >= MAX_FINDINGS) { truncated = true; return; }
      const stop = Math.max(lineEnd(line), end ? end() : pos);
      const snippet = stop > lineEnd(line) ? spanSnippet(text, pos, stop) : snippetAt(lines[line - 1] ?? '', col);
      push({ file, line, kind, message, snippet }, pos, stop);
    });

    // phrases, comments included: on the text as written and as TeX would set it
    const groups: Array<{ kind: HiddenKind; patterns: RegExp[]; say: (p: string[]) => string }> = [
      { kind: 'instruction', patterns: INSTRUCTION_PATTERNS, say: (p) => `An instruction to a model reviewer: ${quoted(p)}` },
      { kind: 'boilerplate', patterns: BOILERPLATE_PATTERNS, say: (p) => `Chat-assistant wording left in the text: ${quoted(p)}` },
    ];
    const plain = plainCopy(text);
    const tex = texCopy(text, macros);
    for (const g of groups) {
      const hits = new Map<number, string[]>();
      findPatterns(plain, g.patterns, hits);
      findPatterns(tex, g.patterns, hits);
      for (const [n, list] of [...hits].sort((a, b) => a[0] - b[0])) {
        const line = lines[n - 1] ?? '';
        const first = line.toLowerCase().indexOf(list[0].split(/\s/)[0]);
        pushLine({ file, line: n, kind: g.kind, message: g.say(list), snippet: snippetAt(line, Math.max(0, first)) });
      }
    }
    for (const [n, list] of base64Phrases(text, budget)) {
      pushLine({ file, line: n, kind: 'instruction', message: `Base64 text that decodes to ${quoted(list.slice(0, 3))}: a model decodes it, a reader does not`, snippet: snippetAt(lines[n - 1] ?? '', 0) });
    }

    for (const { f, from, stop } of kept.values()) {
      const endLine = Math.max(f.line, lineAtOffset(starts, Math.max(from, stop - 1)));
      const covered = text.slice(starts[f.line - 1], lineEnd(endLine));
      findings.push({ ...f, endLine, extent: sha(`${covered}\0${depsOf(from, stop)}`) });
    }
  });
  findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { findings, scanned: files.length, skipped: [], truncated };
}
