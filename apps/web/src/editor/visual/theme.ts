import { EditorView } from '@codemirror/view';

/**
 * Visual-mode presentation: prose in the serif stack, rendered headings and
 * styles, editor chrome (gutters) tucked away. Colors ride the app CSS vars so
 * light/dark just work.
 */
export const visualTheme = EditorView.theme({
  // &.cm-editor beats app.css's .code-pane .cm-scroller mono rule on specificity
  '&.cm-editor .cm-scroller': { fontFamily: 'var(--font-serif)', fontSize: '16px', lineHeight: '1.65' },
  // &.cm-editor: these line and column rules must beat CodeMirror's base .cm-line and .cm-content and app.css
  // on specificity, or the prose loses its margins, the headings their spacing and the items their indent
  // min-width 0: a wide table scrolls inside its own box instead of widening the column (and the pane)
  '&.cm-editor .cm-content': { maxWidth: '46em', minWidth: '0', margin: '0 auto', padding: '24px clamp(16px, 6%, 32px) 40vh' },
  '.cm-gutters': { display: 'none' },
  // Find's fields take the text's face: mono in Source, the UI font here (prose, not commands)
  '.find__input': { fontFamily: 'var(--font-ui)' },
  '&.cm-editor .cm-activeLine': { backgroundColor: 'transparent' },
  // a typeset problem's bar sits in the margin beside its line, the gutter's job in Source

  // Headings bind to the paragraph below them: more room above than under.
  // Sizes are the type scale's 22/18/16px over the 16px text.
  '&.cm-editor .cm-line.cm-vis-h': { fontFamily: 'var(--font-ui)', fontWeight: '600', lineHeight: '1.25', letterSpacing: '-0.01em', paddingBottom: '0.25em' },
  '&.cm-editor .cm-line.cm-vis-h1': { fontSize: '1.375em', paddingTop: '1.4em' },
  '&.cm-editor .cm-line.cm-vis-h2': { fontSize: '1.125em', paddingTop: '1.1em' },
  '&.cm-editor .cm-line.cm-vis-h3': { fontSize: '1em', paddingTop: '0.9em' },
  '&.cm-editor .cm-line.cm-vis-h4': { fontSize: '1em', paddingTop: '0.6em' },
  '.cm-vis-hrun': { fontFamily: 'var(--font-ui)', fontWeight: '600' },
  // a revealed heading's markup: small, quiet, on the title's baseline, so the title does not move
  '.cm-vis-hmark': { fontFamily: 'var(--font-mono)', fontSize: 'max(11px, 0.58em)', fontWeight: '400', letterSpacing: '0', color: 'var(--text-3)' },
  '.cm-vis-hmark *': { color: 'inherit' },
  // a blank source line is a paragraph break, half a line tall; right under a heading, less
  '&.cm-editor .cm-line.cm-vis-gap': { lineHeight: '0.9' },
  // still tall enough for a caret to show and a click to land
  '&.cm-editor .cm-line.cm-vis-gap--tight': { lineHeight: '0.65' },

  '.cm-vis-b': { fontWeight: '700' },
  '.cm-vis-i': { fontStyle: 'italic' },
  '.cm-vis-u': { textDecoration: 'underline' },
  '.cm-vis-sc': { fontVariant: 'small-caps' },
  // what a table cell draws of \texttt, \textsuperscript and \textsubscript
  '.cm-vis-tt': { fontFamily: 'var(--font-mono)', fontSize: '0.9em' },
  '.cm-vis-sup': { verticalAlign: 'super', fontSize: '0.75em' },
  '.cm-vis-sub': { verticalAlign: 'sub', fontSize: '0.75em' },
  '.cm-vis-url': { color: 'var(--accent)', textDecoration: 'underline', textDecorationThickness: '1px', overflowWrap: 'anywhere' },

  '.cm-vis-math': { cursor: 'pointer', borderRadius: '4px', padding: '0 1px', position: 'relative' },
  // KaTeX's visually hidden MathML copy (for screen readers) sits inside the formula's box
  '.cm-vis-math .katex-mathml': { top: '0', left: '0' },
  '.cm-vis-math--display': { display: 'block', textAlign: 'center', padding: '8px 0' },
  '.cm-vis-cellmath': { position: 'relative' },
  '.cm-vis-cellmath .katex-mathml': { top: '0', left: '0' },
  '.cm-vis-math--raw': { fontFamily: 'var(--font-mono)', fontSize: '0.85em', color: 'var(--syn-command)' },

  // Citations and references read as part of the sentence: accent text, no box.
  // A box is kept for what needs attention (a key the bibliography lacks).
  // one box (inline-block): a pointer anywhere on it is on it, never on the hidden spoken text
  '.cm-vis-chip': { display: 'inline-block', position: 'relative', cursor: 'pointer', borderRadius: 'var(--radius-xs)', padding: '0 2px', color: 'var(--accent-text)', textIndent: '0' },
  '.cm-vis-chip--cite::before': { content: '"[" / ""' },
  '.cm-vis-chip--cite::after': { content: '"]" / ""' },
  '.cm-vis-chip--result': { color: 'inherit', fontVariantNumeric: 'tabular-nums', textDecoration: 'underline dotted var(--text-3)', textUnderlineOffset: '3px' },
  '.cm-vis-chip--missing': { color: 'var(--warn-text)', border: '1px dashed currentColor', padding: '0 4px', textDecoration: 'none' },
  // a table the grid cannot draw: a quiet card that says what it is
  '.cm-vis-chip--table': {
    display: 'inline-block', color: 'var(--text-3)', fontFamily: 'var(--font-ui)', fontSize: 'var(--text-s)', lineHeight: 'var(--lh-s)',
    border: '1px solid var(--hairline)', borderRadius: 'var(--radius-m)', background: 'var(--bg-inset)', padding: '4px 8px',
  },
  // the ~ before a \ref or \cite is a tie: drawn as the space it typesets
  '.cm-vis-tie': { color: 'transparent', fontSize: '0.5em' },
  '.cm-vis-sr': {
    position: 'absolute', width: '1px', height: '1px', padding: '0', margin: '-1px',
    overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: '0',
  },
  '.cm-vis-item': { color: 'var(--text-2)', paddingRight: '2px' },
  '&.cm-editor .cm-line.cm-vis-li': { paddingLeft: '1.4em' },

  // A suggested edit: the old text struck in the quiet ink, the new text on a
  // green tint that wraps with the sentence. Red stays for errors; the
  // accept and dismiss buttons are on the card over it (commentTips.ts).
  '.cm-vis-strike': { color: 'var(--text-3)', textDecorationLine: 'line-through', textDecorationThickness: '1px', textDecorationColor: 'currentColor' },
  '.cm-vis-suggest': { display: 'inline' },
  '.cm-vis-suggest__ins': {
    color: 'color-mix(in srgb, var(--ok) 70%, var(--text))', background: 'color-mix(in srgb, var(--ok) 14%, transparent)',
    textDecoration: 'none', borderRadius: '3px', padding: '0 1px', marginLeft: '2px', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
  },

  // a figure is a card at the column's width: what it is, then its caption
  '.cm-vis-figure': {
    display: 'block', boxSizing: 'border-box', width: '100%', margin: '8px 0', padding: '16px', color: 'var(--text)',
    border: '1px solid var(--hairline)', borderRadius: 'var(--radius-m)', background: 'var(--bg-inset)',
  },
  '.cm-vis-figure__img': { display: 'block', maxHeight: '160px', maxWidth: '100%', margin: '0 auto 12px', borderRadius: 'var(--radius-xs)' },
  '.cm-vis-figure__ph': {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', margin: '0 0 12px',
    color: 'var(--text-3)', fontFamily: 'var(--font-ui)', fontSize: 'var(--text-s)', lineHeight: 'var(--lh-s)',
  },
  '.cm-vis-figure__cap': { display: 'block', whiteSpace: 'normal', fontSize: '0.9em', lineHeight: '1.45', color: 'var(--text-2)' },
  '.cm-vis-figure__tag': { fontFamily: 'var(--font-ui)', fontWeight: '600', color: 'var(--text)' },
  '.cm-vis-cap': { fontStyle: 'italic', color: 'var(--text-2)' },

  // a construct a selection covers whole, and one a collaborator's caret is in
  '.cm-vis-picked .cm-vis-chip, .cm-vis-picked .cm-vis-math, .cm-vis-picked .cm-vis-table': {
    outline: '2px solid var(--accent)', outlineOffset: '1px', borderRadius: '4px', background: 'var(--selection)',
  },
  '.cm-vis-peer': { outline: '2px solid var(--vis-peer)', outlineOffset: '1px', borderRadius: '4px', pointerEvents: 'none' },

  // a wide table scrolls sideways; its cells break between words, never inside one
  '.cm-vis-table': { display: 'inline-block', margin: '4px 0', maxWidth: '100%', overflowX: 'auto', verticalAlign: 'top' },
  '.cm-vis-table__grid': { borderCollapse: 'collapse', fontFamily: 'var(--font-serif)', fontSize: '0.95em' },
  '.cm-vis-table__grid td': {
    border: '1px solid var(--hairline)', padding: '4px 12px', cursor: 'text', minWidth: '40px',
    overflowWrap: 'normal', wordBreak: 'normal', hyphens: 'manual',
  },
  // booktabs: three horizontal rules, no verticals, as the PDF draws it
  '.cm-vis-table--booktabs td': { border: '0' },
  '.cm-vis-table--booktabs tr:first-child td': { borderTop: '1.5px solid var(--text-2)', borderBottom: '1px solid var(--hairline-strong)' },
  '.cm-vis-table--booktabs tr:last-child td': { borderBottom: '1.5px solid var(--text-2)' },
  '.cm-vis-table__grid td:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '-2px' },
  // an empty cell (a new row's) keeps a line's height, so it can still be hit
  '.cm-vis-table__grid td:empty::before': { content: '"\\200b"' },
  // The table's tools show while the pointer or the caret is in the table;
  // hidden they keep their room, so nothing moves when they come.
  // Hidden, it takes no taps either: a tap in its blank band must not land on a button.
  '.cm-vis-table__bar': {
    // one row as wide as its buttons: past a narrow table it scrolls with it rather than stacking
    display: 'flex', flexWrap: 'nowrap', width: 'max-content', alignItems: 'center', gap: '4px', marginTop: '4px',
    opacity: '0', pointerEvents: 'none', transition: 'opacity 120ms var(--ease-out)',
  },
  '.cm-vis-table:focus-within .cm-vis-table__bar, .cm-vis-picked .cm-vis-table__bar': { opacity: '1', pointerEvents: 'auto' },
  '.cm-vis-table__btn': {
    border: '0', background: 'var(--bg-hover)', color: 'var(--text-2)', borderRadius: 'var(--radius-s)',
    font: '500 var(--text-s)/var(--lh-s) var(--font-ui)', padding: '0 8px', minHeight: 'var(--control-s)', cursor: 'pointer', whiteSpace: 'nowrap',
  },
  '.cm-vis-table__btn:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '2px' },
  '.cm-vis-table__btn[aria-disabled="true"]': { opacity: '0.5', cursor: 'default', color: 'var(--text-2)' },
  '.cm-vis-table__note': { fontFamily: 'var(--font-ui)', fontSize: 'var(--text-xs)', lineHeight: 'var(--lh-xs)', color: 'var(--text-3)' },
  '.cm-vis-table__notice': { display: 'block', maxWidth: '40em', fontFamily: 'var(--font-ui)', fontSize: '0.8em', color: 'var(--text-2)', whiteSpace: 'normal' },
  '.cm-vis-table__notice:not(:empty)': { marginTop: '3px' },
  '.cm-vis-table__input': {
    font: 'inherit', color: 'inherit', background: 'var(--bg-panel)', border: '1px solid var(--accent)',
    borderRadius: '3px', padding: '1px 4px', width: '100%', boxSizing: 'border-box',
  },
  // a tap leaves :hover stuck on touch screens, so hover styles need a real pointer
  '@media (hover: hover) and (pointer: fine)': {
    '.cm-vis-math:hover': { background: 'var(--accent-soft)' },
    '.cm-vis-chip:hover': { background: 'var(--accent-soft)' },
    '.cm-vis-chip--result:hover, .cm-vis-chip--missing:hover': { background: 'var(--bg-hover)' },
    '.cm-vis-figure:hover': { background: 'var(--bg-inset)', borderColor: 'var(--hairline-strong)' },
    '.cm-vis-chip--table:hover': { background: 'var(--bg-inset)', borderColor: 'var(--hairline-strong)' },
    '.cm-vis-table__grid td:hover': { background: 'var(--bg-hover)' },
    '.cm-vis-table:hover .cm-vis-table__bar': { opacity: '1', pointerEvents: 'auto' },
    '.cm-vis-table__btn:not([aria-disabled="true"]):hover': { color: 'var(--text)', background: 'var(--bg-active)' },
  },
  // thumbs: the desktop sizes above are too small to hit reliably
  // No pointer to bring the tools: they come with a tapped cell and take no room before
  '@media (hover: none)': {
    '.cm-vis-table__bar': { display: 'none' },
    '.cm-vis-table:focus-within .cm-vis-table__bar, .cm-vis-picked .cm-vis-table__bar': { display: 'flex' },
  },
  '@media (pointer: coarse)': {
    '.cm-vis-table__btn': { minHeight: '36px', padding: '0 12px', fontSize: 'var(--text-m)' },
    '.cm-vis-table__note': { fontSize: 'var(--text-s)' },
  },
  '@media (prefers-reduced-motion: reduce)': {
    '.cm-vis-table__bar': { transition: 'none' },
  },
});
