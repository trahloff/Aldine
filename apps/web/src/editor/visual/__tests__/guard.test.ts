import { describe, it, expect } from 'vitest';
import { EditorState, EditorSelection, Transaction } from '@codemirror/state';
import type { StateCommand } from '@codemirror/state';
import { copyLineDown, copyLineUp, deleteCharBackward, deleteCharForward, deleteGroupBackward, deleteGroupForward, deleteLine, deleteLineBoundaryBackward, deleteToLineEnd, indentLess, indentMore, indentSelection, insertBlankLine, insertNewlineAndIndent, insertTab, moveLineDown, moveLineUp, splitLine, toggleComment, transposeChars } from '@codemirror/commands';
import { setSectionLevel, toggleItemize, toggleStyle } from '../commands';
import type { DecorationSet } from '@codemirror/view';
import { ensureSyntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { latex } from 'codemirror-lang-latex';
import { buildAtomic } from '../decorations';
import { revealField } from '../reveal';
import { atomicChunking, atomicField, buildPending } from '../atomicField';
import { commentKeepingStructure, compositionRepair, composeSnapshot, edgeInput, hiddenDocEnd, holdsEvery, protectedPieces, settleCaret, structGuard, structInvariant, structProtect, structStop, structureAware, structureOf, structWhole, preambleCaret } from '../guard';
import { resetStructureCaches, visualJoin } from '../structure';
import { imeComposing, imeOpen } from '../composeHold';

const ARTICLE = [
  '\\documentclass[11pt,a4paper]{article}',
  '\\usepackage{amsmath,amsthm}',
  '\\newtheorem{theorem}{Theorem}[section]',
  '\\newtheorem{lemma}[theorem]{Lemma}',
  '\\title{A Method}',
  '\\author{Ada}',
  '\\begin{document}',
  '\\maketitle',
  '\\begin{abstract}',
  'We study things.',
  '\\end{abstract}',
  '\\section{Intro}',
  'Some prose here',
  'that wraps in the source.',
  '\\label{sec:prose}',
  '',
  '\\begin{theorem}[Convergence]\\label{thm:conv}',
  'Every sequence converges.',
  '\\end{theorem}',
  '\\begin{lemma}',
  'A lemma.',
  '\\end{lemma}',
  'plain end',
  '\\end{document}',
  '',
].join('\n');

function parsed(s: EditorState): EditorState {
  if (syntaxTreeAvailable(s, s.doc.length)) return s;
  ensureSyntaxTree(s, s.doc.length, 5_000);
  return s.update({}).state;
}

function start(doc: string, anchor = doc.indexOf('Some prose'), extra: unknown[] = []) {
  return parsed(EditorState.create({
    doc, selection: { anchor },
    extensions: [latex(), EditorState.allowMultipleSelections.of(true), revealField, atomicField, composeSnapshot, structProtect, structWhole, structInvariant, preambleCaret, structGuard, edgeInput, structStop, ...(extra as never[])],
  }));
}

const at = (doc: string, text: string) => doc.indexOf(text);

/** A user's edit as the keymap or the browser would send it. */
function userEdit(s: EditorState, from: number, to: number, insert: string, userEvent: string, select = true) {
  const withSel = select ? s.update({ selection: EditorSelection.single(from, to) }).state : s;
  return withSel.update({ changes: { from, to, insert }, userEvent }).state;
}

describe('the structure guard', () => {
  it('keeps \\end{document} when a selection from the last line to the end is deleted', () => {
    const s = start(ARTICLE);
    const from = at(ARTICLE, 'plain end');
    const t = userEdit(s, from, ARTICLE.length, '', 'delete.backward');
    expect(t.doc.toString()).toContain('\n\\end{document}');
    expect(t.doc.toString()).not.toContain('plain end');
  });

  it('keeps the hidden lines a selection crosses, deleting only the text that shows, and the lines stay whole', () => {
    const s = start(ARTICLE);
    const from = at(ARTICLE, 'sequence converges');
    const to = at(ARTICLE, 'lemma.');
    const t = userEdit(s, from, to, '', 'delete.backward').doc.toString();
    expect(t).toContain('Every \n\\end{theorem}\n\\begin{lemma}\nlemma.');
  });

  it('does not delete the invisible line break before a hidden line', () => {
    const s = start(ARTICLE);
    const nl = at(ARTICLE, 'converges.') + 'converges.'.length;
    expect(userEdit(s, nl, nl + 1, '', 'delete.forward').doc.toString()).toBe(ARTICLE);
  });

  it('lets a selection that covers a whole structure, or everything, go', () => {
    const s = start(ARTICLE);
    const a = at(ARTICLE, '\\begin{lemma}');
    const b = at(ARTICLE, '\\end{lemma}') + '\\end{lemma}'.length;
    expect(userEdit(s, a, b, '', 'delete.backward').doc.toString()).toBe(ARTICLE.slice(0, a) + ARTICLE.slice(b));
    expect(userEdit(s, 0, ARTICLE.length, '', 'delete.backward').doc.toString()).toBe('');
    expect(userEdit(s, 0, ARTICLE.length, 'x', 'input.type').doc.toString()).toBe('x');
  });

  it('types over exactly the selection, as Backspace would delete it, keeping hidden lines', () => {
    const s0 = start(ARTICLE);
    const from = at(ARTICLE, 'sequence converges');
    const to = at(ARTICLE, 'lemma.');
    const s = s0.update({ selection: EditorSelection.single(to, from) }).state;
    // the DOM reports a narrower range than the selection (it ended in a widget)
    const t = s.update({ changes: { from: to - 3, to, insert: 'Z' }, userEvent: 'input.type' }).state;
    expect(t.doc.toString()).toContain('Every Z\n\\end{theorem}\n\\begin{lemma}\nlemma.');
    const b = s.update({ changes: { from, to, insert: '' }, userEvent: 'delete.backward' }).state;
    expect(t.doc.toString().replace('Z', '')).toBe(b.doc.toString());
  });

  it('keeps hidden lines on a cut and refuses a drag that would move them', () => {
    const s = start(ARTICLE);
    const from = at(ARTICLE, 'converges.');
    const to = at(ARTICLE, 'A lemma');
    expect(userEdit(s, from, to, '', 'delete.cut').doc.toString()).toContain('\\end{theorem}\n\\begin{lemma}');
    const moved = s.update({ selection: EditorSelection.single(from, to) }).state
      .update({ changes: [{ from, to }, { from: at(ARTICLE, 'plain end'), insert: ARTICLE.slice(from, to) }], userEvent: 'move.drop' }).state;
    expect(moved.doc.toString()).toBe(ARTICLE);
  });

  it('a paste that carries the hidden lines itself (a copy pasted back) replaces the selection whole', () => {
    const s = start(ARTICLE);
    const from = at(ARTICLE, 'prose here');
    const to = at(ARTICLE, 'lemma.');
    const copied = ARTICLE.slice(from, to);
    expect(userEdit(s, from, to, copied, 'input.paste').doc.toString()).toBe(ARTICLE);
    // without them, the lemma's \begin stays (the theorem, covered whole, goes)
    const t = userEdit(s, from, to, 'X', 'input.paste').doc.toString();
    expect(t).toContain('Some X\n\\begin{lemma}\nlemma.');
    expect(t).not.toContain('\\begin{theorem}');
  });

  it('leaves edits where nothing is hidden alone', () => {
    const s = start(ARTICLE);
    const from = at(ARTICLE, 'prose here');
    expect(userEdit(s, from, from + 5, '', 'delete.backward').doc.toString()).toBe(ARTICLE.replace('prose', ''));
  });
});

describe('the protection layer (changeFilter)', () => {
  const M = '\\documentclass{article}\n\\begin{document}\nLead.\n\\begin{theorem}\nBody.\n\\end{theorem}\nAfter.\n\\end{document}\n';

  it('a composition runs as the input method makes it, and what it took of hidden lines comes back once when it ends', () => {
    let s = start(M, at(M, 'Body.') + 2);
    const begin = at(M, '\\begin{theorem}');
    const edge = begin + '\\begin{theorem}'.length;
    s = s.update({ selection: EditorSelection.single(at(M, 'Body.') + 2, edge) }).state;
    // the input method replaces the selection, line break and all, then writes again inside the hidden line
    s = s.update({ changes: { from: edge, to: at(M, 'Body.') + 2, insert: 'é' }, userEvent: 'input.type.compose' }).state;
    s = s.update({ changes: { from: begin, to: begin + 1, insert: 'ö' }, userEvent: 'input.type.compose' }).state;
    expect(s.doc.toString()).not.toContain('\n\\begin{theorem}\n');
    s = s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state;
    const doc = s.doc.toString();
    expect(doc).toContain('\n\\begin{theorem}\n');
    expect(doc).toContain('\n\\end{theorem}\n');
    // the composed text stays, once each
    expect(doc.match(/é/g)?.length).toBe(1);
    expect(doc.match(/ö/g)?.length).toBe(1);
  });

  it('text a composition writes into the preamble comes back after it, never before \\documentclass (#479)', () => {
    const D = '\\documentclass{article}\n\\title{T}\n\\begin{document}\nLead.\n\\end{document}\n';
    let s = start(D, at(D, 'Lead.'));
    const word = at(D, 'document}\nLead');
    s = s.update({ changes: { from: word, to: word + 'document}'.length, insert: 'é' }, userEvent: 'input.type.compose' }).state;
    s = s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state;
    expect(s.doc.toString()).toBe('\\documentclass{article}\n\\title{T}\n\\begin{document}\né\nLead.\n\\end{document}\n');
  });

  it('a composition at the very start of the file, or across the line break after the preamble, ends up on a body line of its own (#479)', () => {
    const D = '\\documentclass{article}\n\\title{T}\n\\begin{document}\nLead.\n\\end{document}\n';
    const settle = (s: EditorState) => s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state.doc.toString();
    let s = start(D, at(D, 'Lead.'));
    s = s.update({ changes: { from: 0, insert: 'é' }, userEvent: 'input.type.compose' }).state;
    expect(settle(s)).toBe(D.replace('{document}\n', '{document}\né\n'));
    // the repair says it carried text out, so the caret can follow it
    expect(compositionRepair(s).some((c) => (c as { moved?: boolean }).moved)).toBe(true);
    s = start(D, at(D, 'Lead.'));
    const brk = at(D, '\nLead');
    s = s.update({ changes: { from: brk, to: brk + 3, insert: 'é' }, userEvent: 'input.type.compose' }).state;
    expect(settle(s)).toBe(D.replace('{document}\nLe', '{document}\né'));
    s = start(D, at(D, 'Lead.'));
    s = s.update({ changes: { from: brk - 1, to: brk + 2, insert: 'é' }, userEvent: 'input.type.compose' }).state;
    expect(settle(s)).toBe(D.replace('{document}\nLe', '{document}\né\ne'));
  });

  describe('a composition keeps the markup of drawn elements (#493)', () => {
    const D = '\\documentclass{article}\n\\begin{document}\n\\section{Intro}\nSome prose \\cite{key} and \\emph{bold} text.\n\\end{document}\n';
    const compose = (from: number, to: number, insert: string, anchor = to) => {
      let s = start(D, anchor);
      s = s.update({ changes: { from, to, insert }, userEvent: 'input.type.compose' }).state;
      return s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state.doc.toString();
    };

    it('an input method that replaces a heading\'s opening markup with its text writes over the title only', () => {
      const f = at(D, '\\section{Intro');
      expect(compose(f, f + '\\section{Intro'.length, 'é')).toBe(D.replace('\\section{Intro}', '\\section{é}'));
      // a word that starts inside the markup
      expect(compose(f + 4, f + '\\section{Intro'.length, 'é')).toBe(D.replace('\\section{Intro}', '\\section{é}'));
    });

    it('over the title and its closing brace, the brace stays after the composed text', () => {
      const f = at(D, 'Intro}');
      expect(compose(f, f + 'Intro}'.length, 'é')).toBe(D.replace('\\section{Intro}', '\\section{é}'));
      const e = at(D, 'bold}');
      expect(compose(e, e + 'bold}'.length, 'é')).toBe(D.replace('\\emph{bold}', '\\emph{é}'));
    });

    it('a chip it replaces whole comes back, with the composed text after it', () => {
      const c = at(D, '\\cite{key}');
      expect(compose(c, c + '\\cite{key}'.length, 'é')).toBe(D.replace('\\cite{key}', '\\cite{key}é'));
    });

    it('rewriting the word as it is, plus a letter, changes nothing else', () => {
      const f = at(D, '\\section{Intro');
      expect(compose(f, f + '\\section{Intro'.length, '\\section{Introx')).toBe(D.replace('Intro}', 'Introx}'));
      const e = at(D, '\\emph{bold');
      expect(compose(e, e + '\\emph{bold'.length, '\\emph{bolder')).toBe(D.replace('bold}', 'bolder}'));
    });

    it('with the caret right after the heading, its body line joined on (Backspace at the line\'s start), the markup stays too', () => {
      const J = D.replace('\\section{Intro}\n', '\\section{Intro}');
      const f = at(J, '\\section{Intro');
      let s = start(J, at(J, 'Some prose'));
      s = s.update({ changes: { from: f, to: f + '\\section{Intro'.length, insert: 'é' }, userEvent: 'input.type.compose' }).state;
      s = s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state;
      expect(s.doc.toString()).toBe(J.replace('\\section{Intro}', '\\section{é}'));
    });

    it('inside a chip whose source shows, the composition edits that source as written', () => {
      const k = at(D, 'key}');
      expect(compose(k, k + 3, 'é', k + 1)).toBe(D.replace('\\cite{key}', '\\cite{é}'));
    });

    it('an edit inside a heading\'s or a style\'s markup whose source shows stays as the input method made it', () => {
      const f = at(D, '\\section{');
      expect(compose(f + 8, f + 8, '*')).toBe(D.replace('\\section{', '\\section*{'));
      expect(compose(f, f + '\\section'.length, '\\subsection', f + 3)).toBe(D.replace('\\section{', '\\subsection{'));
      const e = at(D, '\\emph{');
      expect(compose(e + 1, e + 2, 'E', e + 2)).toBe(D.replace('\\emph{', '\\Emph{'));
    });

    it('an edit inside a chip\'s hidden source, the caret right after it, is undone', () => {
      const c = at(D, '\\cite{key}');
      expect(compose(c + 1, c + '\\cite{key'.length, '', c + '\\cite{key}'.length)).toBe(D);
      const M = D.replace('\\cite{key}', '$xy$');
      const m = at(M, '$xy$');
      let s = start(M, m + 4);
      s = s.update({ changes: { from: m + 1, to: m + 2, insert: '' }, userEvent: 'input.type.compose' }).state;
      expect(s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state.doc.toString()).toBe(M);
    });

    it('inside a \\result chip whose source shows, the composition edits that source as written', () => {
      const R = D.replace('\\cite{key}', '\\result{abc}');
      const k = at(R, 'abc}');
      let s = start(R, k + 1);
      s = s.update({ changes: { from: k + 1, insert: 'x' }, userEvent: 'input.type.compose' }).state;
      expect(s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state.doc.toString()).toBe(R.replace('abc}', 'axbc}'));
      s = start(R, k + 2);
      s = s.update({ changes: { from: k + 2, to: k + 3, insert: 'd' }, userEvent: 'input.type.compose' }).state;
      expect(s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state.doc.toString()).toBe(R.replace('abc}', 'abd}'));
    });

    it('two chips it replaces whole come back in their order, the composed text after them', () => {
      const C = D.replace('\\cite{key}', '\\cite{a}\\ref{b}');
      const c = at(C, '\\cite{a}');
      let s = start(C, c + '\\cite{a}\\ref{b}'.length);
      s = s.update({ changes: { from: c, to: c + '\\cite{a}\\ref{b}'.length, insert: 'é' }, userEvent: 'input.type.compose' }).state;
      expect(s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state.doc.toString()).toBe(C.replace('\\cite{a}\\ref{b}', '\\cite{a}\\ref{b}é'));
    });

    it('a chip the person selected whole is replaced, as typing over it would', () => {
      const c = at(D, '\\cite{key}');
      let s = start(D, c);
      s = s.update({ selection: EditorSelection.single(c, c + '\\cite{key}'.length) }).state;
      s = s.update({ changes: { from: c, to: c + '\\cite{key}'.length, insert: 'é' }, userEvent: 'input.type.compose' }).state;
      s = s.update({ changes: compositionRepair(s), annotations: structureAware.of(true) }).state;
      expect(s.doc.toString()).toBe(D.replace('\\cite{key}', 'é'));
    });
  });

  it('protects changes with no user event (commands, the palette, plugins); remote, undo, widgets and marked edits pass', () => {
    const s = start(M, at(M, 'Lead.'));
    const begin = at(M, '\\begin{theorem}');
    expect(s.update({ changes: { from: begin, to: begin + 16 } }).state.doc.toString()).toBe(M);
    expect(s.update({ changes: { from: begin, to: begin + 16 }, userEvent: 'undo' }).state.doc.toString()).not.toContain('\\begin{theorem}');
    expect(s.update({ changes: { from: begin, to: begin + 16 }, userEvent: 'input.visual' }).state.doc.toString()).not.toContain('\\begin{theorem}');
    expect(s.update({ changes: { from: begin, to: begin + 16 }, annotations: structureAware.of(true) }).state.doc.toString()).not.toContain('\\begin{theorem}');
  });

  it('a command goes whole or not at all: a moved line never keeps its copy and loses its original', () => {
    const s = start(M, at(M, 'After.'));
    const line = at(M, 'After.');
    const end = at(M, '\\end{theorem}');
    // Alt+Up on "After.": swap it with the hidden \end{theorem} line
    const t = s.update({ changes: [{ from: end, to: line + 6, insert: 'After.\n\\end{theorem}' }], userEvent: 'move.line' }).state.doc.toString();
    expect(t).toBe(M);
    // a copied line, a list item, an indent at a hidden line's start
    expect(s.update({ changes: { from: end, insert: '\\item ' } }).state.doc.toString()).toBe(M);
    expect(s.update({ changes: { from: end, insert: '  ' }, userEvent: 'input.indent' }).state.doc.toString()).toBe(M);
  });

  it('Bold over a selection holding a hidden line does nothing; Insert over it replaces what Backspace would', () => {
    const s0 = start(M, at(M, 'Lead.'));
    const s = s0.update({ selection: EditorSelection.single(at(M, 'Lead.') + 2, at(M, 'Body.') + 2) }).state;
    const sel = s.selection.main;
    expect(s.update({ changes: [{ from: sel.from, insert: '\\textbf{' }, { from: sel.to, insert: '}' }] }).state.doc.toString()).toBe(M);
    const ins = s.update(s.replaceSelection('$$')).state.doc.toString();
    expect(ins).toContain('\n\\begin{theorem}\n');
    expect(ins).toContain('Le$$');
    expect(ins).toContain('dy.');
    expect(ins.match(/\$\$/g)?.length).toBe(1);
  });

  it('a completion accepted over a selection replaces its word and what Backspace would delete, never hidden lines', () => {
    const D = '\\documentclass{article}\n\\newtheorem{theorem}{Theorem}\n\\begin{document}\nLead.\n\\begin{theorem}[Note]\nBody \\al\n\\end{theorem}\nAfter \\be text.\n\\end{document}\n';
    const s0 = start(D, at(D, 'Lead.'));
    const word = at(D, '\\al');
    const s = s0.update({ selection: EditorSelection.single(word + 3, at(D, 'After') + 6) }).state;
    const t = s.update({ changes: { from: word, to: s.selection.main.to, insert: '\\alpha' }, userEvent: 'input.complete' }).state;
    const out = t.doc.toString();
    expect(out).toContain('Body \\alpha\n\\end{theorem}\n');
    expect(out).toContain('\\be text.');
    expect(out.match(/\\end\{theorem\}/g)?.length).toBe(1);
    // at a caret it completes as usual
    const c = s0.update({ selection: { anchor: word + 3 } }).state;
    expect(c.update({ changes: { from: word, to: word + 3, insert: '\\alpha' }, userEvent: 'input.complete' }).state.doc.toString()).toBe(D.replace('\\al', '\\alpha'));
  });

  it('text typed over a selection from the top never goes above \\documentclass; Backspace leaves the caret in the body', () => {
    const s0 = start(ARTICLE, at(ARTICLE, 'Some prose'));
    const s = s0.update({ selection: EditorSelection.single(at(ARTICLE, 'Some prose'), 0) }).state;
    const t = s.update({ changes: { from: 0, to: at(ARTICLE, 'Some prose') }, selection: { anchor: 0 }, userEvent: 'delete.selection' }).state;
    const body = t.doc.toString().indexOf('\\begin{document}\n') + '\\begin{document}\n'.length;
    expect(t.selection.main.head).toBeGreaterThanOrEqual(body);
    const u = t.update({ selection: EditorSelection.single(0, t.selection.main.head) }).state;
    const v = u.update({ changes: { from: 0, to: u.selection.main.head, insert: 'x' }, userEvent: 'input.type' }).state.doc.toString();
    expect(v.startsWith('\\documentclass')).toBe(true);
    expect(v.indexOf('x\n') === -1 || v.indexOf('x') > v.indexOf('\\begin{document}')).toBe(true);
    expect(v).toContain('x');
  });

  it('Mod-/ in a Beamer frame title comments neither the frame head nor its end', () => {
    const B = '\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Title one}\nText.\n\\end{frame}\n\\end{document}\n';
    const s = start(B, at(B, 'Title one') + 3);
    let out = B;
    commentKeepingStructure({ state: s, dispatch: (tr) => { out = tr.state.doc.toString(); } });
    expect(out).toBe(B);
    const sel = s.update({ selection: EditorSelection.single(at(B, 'Title one') + 3, at(B, 'Text.') + 2) }).state;
    commentKeepingStructure({ state: sel, dispatch: (tr) => { out = tr.state.doc.toString(); } });
    expect(out).toBe(B.replace('Text.', '% Text.'));
  });

  it('the invariant puts back a hidden line any other path removed', () => {
    const s = start(M, at(M, 'Lead.'));
    const begin = at(M, '\\begin{theorem}');
    // a typing-like edit the change filter is told nothing about: the paste of an unrelated text over the hidden line
    const t = s.update({ changes: { from: begin, to: begin + 16, insert: 'X' }, userEvent: 'input.paste', filter: true }).state.doc.toString();
    expect(t).toContain('\\begin{theorem}');
  });

  for (const [name, doc] of [
    ['no \\end{document}', '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nHello world.\nMore.\n'],
    ['two \\end{document}', '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nHello world.\n\\end{document}\nMore.\n\\end{document}\n'],
    ['notes after the end', '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nHello.\n\\end{document}\nMore world.\n'],
  ] as const) {
    it(`the folded preamble stays when a selection from the body reaches the top, with ${name}`, () => {
      const s = start(doc, at(doc, 'Hello'));
      const sel = s.update({ selection: EditorSelection.single(at(doc, 'world'), 0) }).state;
      const t = sel.update({ changes: { from: 0, to: at(doc, 'world') }, userEvent: 'delete.backward' }).state.doc.toString();
      expect(t).toContain('\\documentclass{article}\n\\usepackage{x}\n\\begin{document}');
      const u = sel.update({ changes: { from: 0, to: at(doc, 'world'), insert: 'x' }, userEvent: 'input.type' }).state.doc.toString();
      expect(u).toContain('\\begin{document}');
    });
  }

  it('a DOM replacement elsewhere is left where it is, never moved onto the selection (M4)', () => {
    let s = start(ARTICLE, at(ARTICLE, 'Some prose'));
    s = s.update({ selection: EditorSelection.single(at(ARTICLE, 'Some prose'), at(ARTICLE, 'wraps') + 5) }).state;
    const easy = at(ARTICLE, 'plain end');
    const t = s.update({ changes: { from: easy, to: easy + 5, insert: 'PLAIN' }, userEvent: 'input.type' }).state.doc.toString();
    expect(t).toBe(ARTICLE.replace('plain end', 'PLAIN end'));
  });
});

describe('round 3: compositions, drops, pastes, several carets, comments, the end', () => {
  it('a paste puts hidden lines back only when it holds every one of them, as many times (nested proofs)', () => {
    const doc = '\\documentclass{article}\n\\begin{document}\nA.\n\\begin{proof}\nOuter.\n\\begin{proof}\nInner.\n\\end{proof}\nTail.\n\\end{proof}\nplain end\n\\end{document}\n';
    const s = start(doc, at(doc, 'plain'));
    const from = at(doc, 'A.');
    const to = at(doc, 'Inner.');
    // the selection takes both \\begin{proof} lines but neither \\end: one \\begin in the paste is not both, so both stay
    const one = userEdit(s, from, to, 'X\n\\begin{proof}\nY', 'input.paste').doc.toString();
    expect(one.match(/\\begin\{proof\}/g)?.length).toBe(3);
    // the selection pasted back: exactly the document again
    expect(userEdit(s, from, to, doc.slice(from, to), 'input.paste').doc.toString()).toBe(doc);
    expect(holdsEvery('\\begin{proof}\nx', ['\\begin{proof}', '\\begin{proof}'])).toBe(false);
    expect(holdsEvery('\\begin{proof}\n\\begin{proof}', ['\\begin{proof}', '\\begin{proof}'])).toBe(true);
  });

  it('several carets settle each on its own, and typing at a hidden edge makes a line for each', () => {
    const doc = '\\documentclass{article}\n\\begin{document}\nOne.\n\\begin{theorem}\nT.\n\\end{theorem}\nTwo.\n\\end{document}\n';
    let s = start(doc, at(doc, 'One'));
    const endLine = at(doc, '\\end{document}');
    s = s.update({ selection: EditorSelection.create([EditorSelection.cursor(at(doc, 'One')), EditorSelection.cursor(doc.length)]) }).state;
    expect(s.selection.ranges.map((r) => r.head)).toEqual([at(doc, 'One'), endLine - 1]);
    // carets placed on hidden edges without the filter, then typing: each gets its own line
    s = s.update({ selection: EditorSelection.create([EditorSelection.cursor(at(doc, '\\begin{theorem}')), EditorSelection.cursor(endLine)]), filter: false }).state;
    s = s.update({ changes: [{ from: at(doc, '\\begin{theorem}'), insert: 'a' }, { from: doc.length, insert: 'b' }], userEvent: 'input.type' }).state;
    expect(s.doc.toString()).toBe(doc.replace('\\begin{theorem}', 'a\n\\begin{theorem}').replace('\\end{document}', 'b\n\\end{document}'));
  });

  it('several ranges deleted keep the hidden lines of each', () => {
    const doc = '\\documentclass{article}\n\\begin{document}\nOne.\n\\begin{theorem}\nT.\n\\end{theorem}\nTwo.\n\\end{document}\n';
    const s = start(doc, at(doc, 'One'));
    const r1 = EditorSelection.range(at(doc, 'One'), at(doc, 'T.'));
    const r2 = EditorSelection.range(at(doc, 'Two'), doc.length);
    const t = s.update({ selection: EditorSelection.create([r1, r2]) }).state
      .update({ changes: [{ from: r1.from, to: r1.to }, { from: r2.from, to: r2.to }], userEvent: 'delete.cut' }).state.doc.toString();
    expect(t).toContain('\\begin{theorem}\nT.\n\\end{theorem}');
    expect(t).toContain('\\end{document}');
  });

  it('only the last \\end{document} hides; one pasted earlier shows, and notes after the end stay reachable', () => {
    const pasted = '\\documentclass{article}\n\\begin{document}\nA.\n\\end{document}\nPASTED\n\\end{document}\n';
    const s = start(pasted, at(pasted, 'A.'));
    expect(hiddenDocEnd(s)).toBeNull();
    expect(settleCaret(s, pasted.length, false)).toBe(pasted.length);
    const notes = '\\documentclass{article}\n\\begin{document}\nA.\n\\end{document}\nNotes after.\n';
    const n = start(notes, at(notes, 'A.'));
    expect(hiddenDocEnd(n)).not.toBeNull();
    expect(settleCaret(n, notes.length - 1, false)).toBe(notes.length - 1);
  });

  it('a drop below the text or on the title block lands where a click would', () => {
    const s = start(ARTICLE);
    const last = at(ARTICLE, 'plain end') + 'plain end'.length;
    const t = s.update({ changes: { from: ARTICLE.length, insert: 'D' }, userEvent: 'input.drop' }).state.doc.toString();
    expect(t).toBe(ARTICLE.replace('plain end', 'plain endD'));
    const title = at(ARTICLE, '\\maketitle');
    const u = s.update({ changes: { from: title, insert: 'D' }, userEvent: 'input.drop' }).state.doc.toString();
    expect(u).not.toContain('D\\maketitle');
    expect(u).not.toContain('\\maketitleD');
    expect(last).toBeGreaterThan(0);
  });

  it('typing over the line break beside a hidden line keeps it, the text going on the side that shows', () => {
    const doc = '\\documentclass{article}\n\\title{T}\n\\begin{document}\n\\maketitle\nHello\n\\end{document}\n';
    const s = start(doc, at(doc, 'Hello'));
    const nl = at(doc, '\nHello');
    expect(userEdit(s, nl, nl + 1, 'A', 'input.type').doc.toString()).toBe(doc.replace('Hello', 'AHello'));
  });

  it('Mod-/ comments the lines that show and leaves hidden structure alone', () => {
    let s = start(ARTICLE);
    s = s.update({ selection: EditorSelection.single(at(ARTICLE, 'We study'), at(ARTICLE, 'Some prose')) }).state;
    let next = s;
    commentKeepingStructure({ state: s, dispatch: (tr) => { next = tr.state; } });
    const t = next.doc.toString();
    expect(t).toContain('\n\\end{abstract}');
    expect(t).toContain('% We study');
  });
});

describe('where a caret rests', () => {
  it('never after a hidden \\end{document}: clicks, End of document and arrows stop at the last text', () => {
    const s = start(ARTICLE);
    const last = at(ARTICLE, 'plain end') + 'plain end'.length;
    for (const p of [ARTICLE.length, ARTICLE.length - 1, at(ARTICLE, '\\end{document}'), at(ARTICLE, '\\end{document}') + 3]) {
      expect(settleCaret(s, Math.min(p, ARTICLE.length), false), String(p)).toBe(last);
    }
    // the transaction filter applies it to a plain selection change
    expect(s.update({ selection: { anchor: ARTICLE.length } }).state.selection.main.head).toBe(last);
  });

  it('in a document without text, on the edge of \\end{document}, where typing makes a line', () => {
    const doc = '\\documentclass{article}\n\\title{T}\n\\begin{document}\n\\maketitle\n\\end{document}\n';
    let s = start(doc, 0);
    const edge = at(doc, '\\end{document}');
    expect(settleCaret(s, 0, false)).toBe(edge);
    expect(settleCaret(s, doc.length, false)).toBe(edge);
    s = s.update({ selection: { anchor: edge } }).state;
    s = s.update({ changes: { from: edge, insert: 'X' }, userEvent: 'input.type' }).state;
    expect(s.doc.toString()).toBe(doc.replace('\\end{document}', 'X\n\\end{document}'));
    expect(s.selection.main.head).toBe(edge + 1);
  });

  it('typing into a preamble with no line after it makes one', () => {
    const doc = '\\documentclass{article}\n\\begin{document}';
    let s = start(doc, 0);
    s = s.update({ changes: { from: 0, insert: 'X' }, userEvent: 'input.type' }).state;
    expect(s.doc.toString()).toBe(`${doc}\nX`);
  });

  it('moving back from the first text past a title block and a hidden \\begin opens the preamble', () => {
    const s = start(ARTICLE);
    const first = at(ARTICLE, 'We study');
    const t = s.update({ selection: { anchor: first } }).state.update({ selection: { anchor: first - 1 }, userEvent: 'select' }).state;
    expect(t.selection.main.head).toBeLessThan(at(ARTICLE, '\\begin{document}'));
    expect(t.field(revealField).preambleOpen).toBe(true);
  });

  it('a caret an input method places on the folded preamble, before it writes, goes to the body and leaves it folded (#479)', () => {
    const pre = at(ARTICLE, '\\maketitle') - 1;
    for (const target of [pre, at(ARTICLE, '\\title'), 0]) {
      const s = start(ARTICLE, at(ARTICLE, 'We study'), [imeOpen]).update({ effects: imeComposing.of(true) }).state;
      const t = s.update({ selection: { anchor: target }, userEvent: 'select' }).state;
      expect(t.selection.main.head).toBeGreaterThan(pre);
      expect(t.field(revealField).preambleOpen).toBe(false);
      // once the composition is over, the keyboard opens it again
      const k = t.update({ effects: imeComposing.of(false) }).state.update({ selection: { anchor: at(ARTICLE, 'We study') } }).state;
      expect(k.update({ selection: { anchor: at(ARTICLE, 'We study') - 1 }, userEvent: 'select' }).state.field(revealField).preambleOpen).toBe(true);
    }
  });

  it('moving right out of a revealed \\begin line passes it once it hides, never resting on its edge', () => {
    const s = start(ARTICLE);
    const begin = at(ARTICLE, '\\begin{theorem}');
    const lineEnd = ARTICLE.indexOf('\n', begin);
    const inside = s.update({ selection: { anchor: lineEnd - 1 } }).state;
    const out = inside.update({ selection: { anchor: lineEnd }, userEvent: 'select' }).state;
    expect(out.selection.main.head).toBe(at(ARTICLE, 'Every'));
  });

  it('End on a line with a joined \\label stays on the text, and Right goes past the label line', () => {
    const doc = '\\documentclass{article}\n\\begin{document}\nTail.\n\\label{last}\n\\end{document}\n';
    const s = start(doc, at(doc, 'Tail'));
    const labelEnd = at(doc, '\\label{last}') + '\\label{last}'.length;
    const tailEnd = at(doc, 'Tail.') + 5;
    expect(s.update({ selection: { anchor: labelEnd }, userEvent: 'select' }).state.selection.main.head).toBe(tailEnd);
    const atTail = s.update({ selection: { anchor: tailEnd } }).state;
    // Right from the text, past the label and the hidden \end{document}: there is nowhere further
    expect(atTail.update({ selection: { anchor: labelEnd }, userEvent: 'select' }).state.selection.main.head).toBe(tailEnd);
  });
});

// ---------------------------------------------------------------- fuzz: no hidden byte lost by accident

function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

/** Each hidden piece in `s` the range [a,b] does not take whole with its structure: what must survive the edit. */
function mustSurvive(s: EditorState, a: number, b: number): string[] {
  const out: string[] = [];
  s.field(atomicField).deco.between(0, s.doc.length, (f, t, d) => {
    if (!d.spec.struct || !d.spec.block || f === t) return;
    if (!(Math.max(0, f - 1) < b && Math.min(s.doc.length, t + 1) > a)) return;
    const parts = structureOf(s, { from: f, to: t }, !!d.spec.preamble);
    if (parts.every((r) => r.from >= a && r.to <= b)) return;
    out.push(d.spec.preamble ? '\\begin{document}' : s.sliceDoc(f, t));
  });
  return out;
}

const OPS = ['delete.backward', 'delete.forward', 'delete.cut', 'input.type', 'input.paste'];

describe('random deletions and typing over selections', () => {
  for (const join of [false, true]) {
    it(`never lose a hidden line whose structure the selection did not cover whole (joining ${join ? 'on' : 'off'})`, () => {
      for (let run = 1; run <= 8; run++) {
        const rand = rng(run * 7907 + (join ? 3 : 0));
        let s = start(ARTICLE, at(ARTICLE, 'Some prose'), [visualJoin.of(join)]);
        for (let step = 0; step < 60; step++) {
          const len = s.doc.length;
          const a = Math.floor(rand() * (len + 1));
          const b = Math.min(len, a + Math.floor(rand() * 120));
          s = s.update({ selection: EditorSelection.single(a, b) }).state;
          const before = s;
          const need = mustSurvive(before, a, b);
          const op = OPS[Math.floor(rand() * OPS.length)];
          const insert = op.startsWith('input') ? ['x', 'Y z', '\n'][Math.floor(rand() * 3)] : '';
          s = parsed(s.update({ changes: { from: a, to: b, insert }, userEvent: op }).state);
          const lines = s.doc.toString().split('\n').map((l) => l.trim());
          const label = `run ${run} step ${step}: ${op} ${JSON.stringify(before.sliceDoc(a, b))}\n${before.doc.toString()}`;
          for (const line of need) {
            const want = need.filter((x) => x === line).length;
            expect(lines.filter((l) => l === line.trim()).length, label).toBeGreaterThanOrEqual(want);
          }
          // a caret move between edits, as a person would
          const p = Math.floor(rand() * (s.doc.length + 1));
          s = s.update({ selection: { anchor: p }, userEvent: 'select' }).state;
        }
      }
    }, 60_000);
  }
});

// ---------------------------------------------------------------- a long paper: the chunked path stays in step

function describeSet(set: DecorationSet, len: number): string[] {
  const out: string[] = [];
  set.between(0, len, (from, to, deco) => {
    const w = deco.spec.widget;
    out.push(`${from}-${to} ${w ? `${w.constructor.name}${JSON.stringify(w)}` : JSON.stringify(deco.spec)}`);
  });
  return out.sort();
}

describe('a paper over 60k characters', () => {
  const body = ARTICLE.slice(ARTICLE.indexOf('\\section{Intro}'), ARTICLE.indexOf('\\end{document}'));
  const LONG = ARTICLE.slice(0, ARTICLE.indexOf('\\section{Intro}')) + body.repeat(Math.ceil(64_000 / body.length)) + '\\end{document}\n';
  const TOK = ['\n', 'x', '\\begin{theorem}\n', '\\end{theorem}', '\\label{k}', '\n\\label{q}\n', '\\author{B}\n', '%', '}', '\\maketitle\n'];

  for (const join of [false, true]) {
    it(`equals a fresh full build after random edits once idle filling is done (joining ${join ? 'on' : 'off'})`, () => {
      expect(LONG.length).toBeGreaterThan(60_000);
      const rand = rng(join ? 17 : 29);
      let s = parsed(EditorState.create({ doc: LONG, selection: { anchor: LONG.indexOf('Some prose') }, extensions: [latex(), visualJoin.of(join), revealField, atomicField] }));
      const drain = (x: EditorState) => { for (let i = 0; i < 500 && x.field(atomicField).pending.length; i++) x = x.update({ effects: buildPending.of(null) }).state; return x; };
      expect(s.field(atomicField).pending.length).toBeGreaterThan(0);
      for (let step = 0; step < 25; step++) {
        const len = s.doc.length;
        const pos = Math.floor(rand() * (len + 1));
        if (rand() < 0.6) {
          const insert = TOK[Math.floor(rand() * TOK.length)];
          s = s.update({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length } }).state;
        } else {
          s = s.update({ changes: { from: pos, to: Math.min(len, pos + 1 + Math.floor(rand() * 30)) }, selection: { anchor: pos } }).state;
        }
        s = drain(parsed(s));
        const kept = describeSet(s.field(atomicField).deco, s.doc.length);
        resetStructureCaches();
        const fresh = describeSet(buildAtomic(s, s.field(revealField).ranges), s.doc.length);
        expect(kept, `step ${step}`).toEqual(fresh);
      }
    }, 120_000);
  }

  it('builds a chunk first with the default chunking', () => {
    const s = parsed(EditorState.create({ doc: LONG, extensions: [latex(), revealField, atomicChunking.of({ min: 60_000, chunk: 12_000 }), atomicField] }));
    expect(s.field(atomicField).pending.length).toBeGreaterThan(0);
  });
});

describe('the invariant under every command', () => {
  const M2 = '\\documentclass{article}\n\\newtheorem{theorem}{Theorem}\n\\begin{document}\n\\maketitle\nLead text here.\n\\begin{theorem}[Note]\\label{t}\nBody one.\nBody two.\n\\end{theorem}\n\\begin{proof}\nOuter.\n\\begin{proof}\nInner.\n\\end{proof}\nEasy.\n\\end{proof}\n\\begin{abstract}\nAbs.\n\\end{abstract}\nAfter.\n\\end{document}\n';
  type Cmd = (v: { state: EditorState; dispatch: (t: unknown) => void }) => boolean;
  const commands: Array<[string, Cmd]> = [
    ...([
      ['moveLineUp', moveLineUp], ['moveLineDown', moveLineDown], ['copyLineUp', copyLineUp], ['copyLineDown', copyLineDown],
      ['indentMore', indentMore], ['indentLess', indentLess], ['indentSelection', indentSelection], ['toggleComment', toggleComment],
      ['insertNewlineAndIndent', insertNewlineAndIndent], ['deleteLine', deleteLine], ['deleteCharBackward', deleteCharBackward],
      ['deleteCharForward', deleteCharForward], ['deleteGroupBackward', deleteGroupBackward], ['deleteGroupForward', deleteGroupForward],
      ['deleteToLineEnd', deleteToLineEnd], ['deleteLineBoundaryBackward', deleteLineBoundaryBackward], ['insertBlankLine', insertBlankLine],
      ['splitLine', splitLine], ['transposeChars', transposeChars], ['insertTab', insertTab],
      ['commentKeepingStructure', commentKeepingStructure],
    ] as Array<[string, StateCommand]>).map(([n, c]) => [n, (v) => c({ state: v.state, dispatch: v.dispatch as never })] as [string, Cmd]),
    ['completion', (v) => {
      const sel = v.state.selection.main;
      const before = v.state.sliceDoc(v.state.doc.lineAt(sel.from).from, sel.from);
      const from = sel.from - (/\\?[A-Za-z]*$/.exec(before)?.[0].length ?? 0);
      v.dispatch(v.state.update({ changes: { from, to: sel.to, insert: '\\alpha' }, selection: { anchor: from + 6 }, userEvent: 'input.complete' }));
      return true;
    }],
    ['replaceSelection (palette insert)', (v) => { v.dispatch(v.state.replaceSelection('\\[ x \\]')); return true; }],
    ['bold', (v) => toggleStyle('bold')(v as never)], ['italic', (v) => toggleStyle('italic')(v as never)],
    ['list', (v) => toggleItemize(v as never)], ['section', (v) => setSectionLevel(2)(v as never)],
  ];
  const lineCount = (doc: string, text: string) => doc.split('\n').filter((l) => l === text).length;
  const count = (doc: string, text: string) => doc.split(text).length - 1;

  for (const [name, doc] of [['article', ARTICLE], ['nested', M2]] as const) {
    it(`no hidden line is lost or split unless the selection held its structure whole (${name})`, () => {
      const rand = rng(name.length * 7919);
      const base = start(doc, at(doc, 'Lead') >= 0 ? at(doc, 'Lead') : at(doc, 'Some prose'));
      for (let step = 0; step < 400; step++) {
        const a = Math.floor(rand() * (doc.length + 1));
        const b = rand() < 0.4 ? a : Math.floor(rand() * (doc.length + 1));
        const s = parsed(base.update({ selection: EditorSelection.single(a, b) }).state);
        const kept = protectedPieces(s).filter((p) => p.text !== '\n');
        const [label, cmd] = commands[Math.floor(rand() * commands.length)];
        const v = { state: s, dispatch: (t: unknown) => { const tr = t instanceof Transaction ? t : v.state.update(t as never); v.state = tr.state; } };
        try { cmd(v); } catch (e) {
          // a command that needs a drawn view (line wrapping, coordinates) is not this test's
          if (e instanceof TypeError && /is not a function|undefined/.test(e.message)) continue;
          throw e;
        }
        const after = v.state.doc.toString();
        const before = s.doc.toString();
        for (const p of kept) {
          const k = kept.filter((q) => q.text === p.text).length;
          const why = `${label} over [${a},${b}] lost or split ${JSON.stringify(p.text)}\n${after}`;
          if (p.line) {
            for (const l of p.text.split('\n')) {
              const kl = kept.filter((q) => q.line && q.text.split('\n').includes(l)).length;
              expect(lineCount(after, l), why).toBeGreaterThanOrEqual(Math.min(kl, lineCount(before, l)));
              expect(lineCount(after, l), why).toBeLessThanOrEqual(2 * lineCount(before, l) - kl);
            }
          } else {
            expect(count(after, p.text), why).toBeGreaterThanOrEqual(Math.min(k, count(before, p.text)));
          }
        }
      }
    }, 120_000);
  }
});
