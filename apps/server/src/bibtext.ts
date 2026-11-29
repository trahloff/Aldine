/** Upstream metadata text made safe for a .bib field. Pure: no I/O. */

/** Decode the HTML entities upstream metadata (CrossRef, arXiv, OpenAlex) ships. */
export function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
}

/** Escape LaTeX specials that would break a compile, skipping already-escaped ones.
 *  Paired `$…$` is TeX math the author typed (arXiv titles carry it) and stays as
 *  it is, subscripts included; an odd stray `$` is escaped. */
export function latexEscape(s: string): string {
  const escape = (t: string) => t.replace(/(\\?)([&%$#_])/g, (_, bs, ch) => (bs ? bs + ch : `\\${ch}`));
  const dollars = s.match(/(?<!\\)\$/g)?.length ?? 0;
  if (dollars < 2 || dollars % 2) return escape(s);
  return s.split(/((?<!\\)\$(?:\\.|[^$\\])*\$)/).map((part, i) => (i % 2 ? part : escape(part))).join('');
}

/**
 * Characters pdflatex's utf8 inputenc has no macro for, with the macro that
 * typesets them under every engine. Latin-1 symbols (×, ±, °, ·) and the
 * typographic quotes and dashes are set up by inputenc and stay as they are;
 * so do Cyrillic and CJK, which compile under xelatex/lualatex.
 */
const TEX_FOR_CHAR: Record<string, string> = {
  '\u00a0': '~', '\u2009': ' ', '\u200a': ' ', '\u202f': ' ', '\u2002': ' ', '\u2003': ' ',
  '\u2212': '-', '\u2010': '-', '\u2011': '-',
  'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl',
  '≤': '$\\leq$', '≥': '$\\geq$', '≠': '$\\neq$', '≈': '$\\approx$', '≃': '$\\simeq$', '≡': '$\\equiv$',
  '∼': '$\\sim$', '∝': '$\\propto$', '∞': '$\\infty$', '→': '$\\rightarrow$', '←': '$\\leftarrow$',
  '↔': '$\\leftrightarrow$', '⇒': '$\\Rightarrow$', '∂': '$\\partial$', '∇': '$\\nabla$', '∑': '$\\sum$',
  '∏': '$\\prod$', '√': '$\\surd$', '∈': '$\\in$', '⋅': '$\\cdot$', '•': '$\\bullet$', '′': '$\\prime$',
  '″': '$\\prime\\prime$', '≪': '$\\ll$', '≫': '$\\gg$', '⊂': '$\\subset$', '∪': '$\\cup$', '∩': '$\\cap$', 'ℓ': '$\\ell$',
  'α': '$\\alpha$', 'β': '$\\beta$', 'γ': '$\\gamma$', 'δ': '$\\delta$', 'ε': '$\\varepsilon$', 'ϵ': '$\\epsilon$',
  'ζ': '$\\zeta$', 'η': '$\\eta$', 'θ': '$\\theta$', 'ι': '$\\iota$', 'κ': '$\\kappa$', 'λ': '$\\lambda$',
  'μ': '$\\mu$', 'ν': '$\\nu$', 'ξ': '$\\xi$', 'π': '$\\pi$', 'ρ': '$\\rho$', 'σ': '$\\sigma$', 'ς': '$\\varsigma$',
  'τ': '$\\tau$', 'υ': '$\\upsilon$', 'φ': '$\\varphi$', 'ϕ': '$\\phi$', 'χ': '$\\chi$', 'ψ': '$\\psi$', 'ω': '$\\omega$',
  'Γ': '$\\Gamma$', 'Δ': '$\\Delta$', 'Θ': '$\\Theta$', 'Λ': '$\\Lambda$', 'Ξ': '$\\Xi$', 'Π': '$\\Pi$',
  'Σ': '$\\Sigma$', 'Υ': '$\\Upsilon$', 'Φ': '$\\Phi$', 'Ψ': '$\\Psi$', 'Ω': '$\\Omega$',
};
const TEX_CHAR_RE = new RegExp(`[${Object.keys(TEX_FOR_CHAR).join('')}]`, 'g');

/**
 * Make upstream text typesettable with pdflatex, the default engine: emoji
 * and everything else outside the BMP go (no engine's default fonts have
 * them; a title's 🦜 broke the build at \printbibliography with an error
 * pointing at the .tex), so do zero-width and variation selectors, and
 * combining marks left after NFC composition, and the space a removal
 * leaves before punctuation; the symbols above become their macros.
 */
export function pdflatexSafe(s: string): string {
  return s.normalize('NFC')
    .replace(/[\u{10000}-\u{10FFFF}]|[\u200b-\u200d\u2060\ufe0e\ufe0f\ufeff]|[\u0300-\u036f]/gu, '')
    .replace(/ {2,}/g, ' ').replace(/ (?=[,.:;!?)}])/g, '')
    .replace(TEX_CHAR_RE, (ch) => TEX_FOR_CHAR[ch]);
}

/** A field value built from upstream metadata: HTML-decode, LaTeX-escape, then make it
 *  pdflatex-safe — the macros that step adds carry `$`, which the escape must not see. */
export function bibField(s: string): string {
  return pdflatexSafe(latexEscape(unescapeHtml(s))).trim();
}
