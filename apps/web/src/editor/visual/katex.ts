import { pokeViews } from './refresh';
import { NO_MACROS, MacroSet } from './preamble';

/**
 * Lazy KaTeX: loaded (with its CSS) only when visual mode first renders math,
 * as its own Vite chunk — the source-mode bundle is untouched. Until the
 * module arrives, math widgets show styled raw source; registered views get a
 * re-measure poke when rendering becomes available.
 */
type Katex = typeof import('katex').default;

let katex: Katex | null = null;
let loading: Promise<void> | null = null;

/** Settles when it has loaded, or could not be. */
export function ensureKatex(): Promise<void> {
  if (katex) return Promise.resolve();
  if (loading) return loading;
  // @ts-expect-error -- CSS import is handled by Vite, not TS
  loading = Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([mod]) => {
      katex = mod.default;
      pokeViews(); // the widgets drawn so far are raw source; this redraws them
    })
    .catch(() => { loading = null; });
  return loading;
}

/** False until the chunk has arrived: a math widget drawn before that shows raw source. */
export function katexReady(): boolean {
  return katex !== null;
}

/** What KaTeX draws it cannot typeset in: muted, not an alarm. The widget's title says why. */
export const UNDRAWN_COLOR = 'var(--text-2)';

const cache = new Map<string, string>();
const CACHE_MAX = 500;

/**
 * Each distinct macro set gets a short id, so cache keys stay short. Typing
 * a definition makes a new set per keystroke: past MACRO_SETS_MAX the ids
 * and the renderings made with them go, and ids are never reused.
 */
const macroIds = new Map<string, number>();
const MACRO_SETS_MAX = 16;
let nextMacroId = 1;
function macroId(macros: MacroSet): number {
  if (macros === NO_MACROS || !macros.key) return 0;
  let id = macroIds.get(macros.key);
  if (id !== undefined) return id;
  if (macroIds.size >= MACRO_SETS_MAX) {
    macroIds.clear();
    for (const k of [...cache.keys()]) if (!/^[DI]0:/.test(k)) cache.delete(k);
  }
  macroIds.set(macros.key, id = nextMacroId++);
  return id;
}

/** Rendered HTML for a math source, or null while KaTeX is still loading. */
export function renderMath(source: string, displayMode: boolean, macros: MacroSet = NO_MACROS): string | null {
  if (!katex) { void ensureKatex(); return null; }
  const key = `${displayMode ? 'D' : 'I'}${macroId(macros)}:${source}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let html: string;
  try {
    // \label{} and \tag-less refs are invisible in real typeset output; KaTeX
    // would render them as red fallback text, so strip them (rendering only —
    // the source is never touched).
    const cleaned = source.replace(/\\label\s*\{[^}]*\}/g, '');
    // MathML is what screen readers read; KaTeX hides its HTML copy from them
    // a fresh map each time: KaTeX writes \gdef definitions into the one it gets
    const katexMacros = Object.fromEntries(Object.entries(macros.defs).map(([name, m]) => [`\\${name}`, m.def]));
    html = katex.renderToString(cleaned, { displayMode, throwOnError: false, errorColor: UNDRAWN_COLOR, output: 'htmlAndMathml', macros: katexMacros });
  } catch {
    return ''; // signals render failure → widget falls back to raw source
  }
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  cache.set(key, html);
  return html;
}
