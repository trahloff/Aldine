import { describe, it, expect } from 'vitest';
import { Annotation, EditorSelection, EditorState } from '@codemirror/state';
import { ySyncFacet, type YSyncConfig } from 'y-codemirror.next';
import { latex } from 'codemirror-lang-latex';
import { atomicField } from '../atomicField';
import { composeSnapshot, edgeInput, preambleCaret, structGuard, structInvariant, structProtect, structStop, structWhole } from '../guard';
import { halfGuard, headingGuard } from '../halves';
import { looseBraces } from '../headingEnds';
import { revealField, setPreambleOpen } from '../reveal';
import { parsedState } from './parsedState';

const HEAD = '\\documentclass{article}\n\\begin{document}\n';
const TAIL = '\\end{document}\n';
const conf = {} as YSyncConfig;
const fromPeer = Annotation.define<unknown>();

/** A state from `body` with its selection between two `|`, `back` with the head first. */
function open(body: string, { back = false, guarded = true, visual = true } = {}): EditorState {
  const [a, b, c] = body.split('|');
  const [from, to] = [HEAD.length + a.length, HEAD.length + a.length + b.length];
  return parsedState({
    doc: HEAD + a + b + c + TAIL,
    selection: back ? EditorSelection.single(to, from) : EditorSelection.single(from, to),
    extensions: [latex(), EditorState.allowMultipleSelections.of(true), ySyncFacet.of(conf), revealField, visual ? atomicField : [], composeSnapshot,
      halfGuard, guarded ? headingGuard : [], structProtect, structWhole, structInvariant, preambleCaret, structStop, structGuard, edgeInput],
  });
}

const replaced = (s: EditorState, insert: string, userEvent: string) => s.update({ ...s.replaceSelection(insert), userEvent });
/** The body after an edit over the selection, with the caret as `|`. */
function edit(body: string, insert = '', userEvent = insert ? 'input.type' : 'delete.selection', back = false): string {
  const s = replaced(open(body, { back }), insert, userEvent).state;
  const head = s.selection.main.head;
  expect(s.selection.main.empty).toBe(true);
  return `${s.sliceDoc(HEAD.length, head)}|${s.sliceDoc(head, s.doc.length - TAIL.length)}`;
}

const COMMANDS = ['\\part', '\\chapter', '\\section', '\\subsection', '\\subsubsection', '\\paragraph', '\\subparagraph', '\\section*', '\\section[Short]', '\\title', '\\author', '\\date'];

describe('a selection across one end of a heading', () => {
  it('from inside it into the text below: the heading keeps its brace and its line', () => {
    for (const c of COMMANDS) {
      for (const back of [false, true]) {
        for (const event of ['delete.selection', 'delete.backward', 'delete.selection.inner.key']) {
          expect(edit(`${c}{Hea|ding}\n\nAlpha te|xt.\n`, '', event, back), `${event} ${c}`).toBe(`${c}{Hea|}\nxt.\n`);
        }
        expect(edit(`${c}{Hea|ding}\nAlpha te|xt.\n`, 'x', 'input.type', back)).toBe(`${c}{Heax|}\nxt.\n`);
        expect(edit(`${c}{Hea|ding}\nAlpha te|xt.\n`, 'some words', 'input.paste', back)).toBe(`${c}{Heasome words|}\nxt.\n`);
      }
    }
  });

  it('from the text above into it: the heading keeps its command and its line', () => {
    for (const c of COMMANDS) {
      expect(edit(`Above te|xt.\n\n${c}{Hea|ding}\nAlpha.\n`), c).toBe(`Above te|\n${c}{ding}\nAlpha.\n`);
      expect(edit(`Above te|xt.\n\n${c}{Hea|ding}\nAlpha.\n`, 'x'), c).toBe(`Above tex|\n${c}{ding}\nAlpha.\n`);
    }
    expect(edit('|Above.\n\\section{Hea|ding}\n')).toBe('|\\section{ding}\n');
    expect(edit('|Above.\n\\section{Hea|ding}\n', 'x')).toBe('x|\n\\section{ding}\n');
  });

  it('to its line end or over its line break', () => {
    expect(edit('\\section{Hea|ding}|\nAlpha.\n')).toBe('\\section{Hea|}\nAlpha.\n');
    expect(edit('\\section{Hea|ding}\n|Alpha.\n')).toBe('\\section{Hea|}\nAlpha.\n');
    expect(edit('\\section{Hea|ding}\nAlpha.|\nBeta.\n')).toBe('\\section{Hea|}\nBeta.\n');
    expect(edit('\\section{Heading|}\n|Alpha.\n')).toBe('\\section{Heading|}\nAlpha.\n');
    expect(edit('\\paragraph{Hea|ding} Alpha te|xt.\n')).toBe('\\paragraph{Hea|}xt.\n');
  });

  it('with a \\label after the brace or on the next line', () => {
    for (const label of ['\\label{s}', ' \\label{s}', '\n\\label{s}']) {
      expect(edit(`\\section{Hea|ding}${label}\nAlpha te|xt.\n`), label).toBe(`\\section{Hea|}${label}\nxt.\n`);
      expect(edit(`Above te|xt.\n\\section{Hea|ding}${label}\nAlpha.\n`), label).toBe(`Above te|\n\\section{ding}${label}\nAlpha.\n`);
    }
  });

  it('with the whole title in it: over the title alone it stays, with text beside it the heading goes', () => {
    expect(edit('\\section{|Heading}|\nAlpha.\n', 'New')).toBe('\\section{New|}\nAlpha.\n');
    expect(edit('|\\section{Heading|}\nAlpha.\n', 'New')).toBe('\\section{New|}\nAlpha.\n');
    expect(edit('\\section{|Heading}\\label{s}\nAl|pha.\n')).toBe('|pha.\n');
    expect(edit('Abo|ve.\n\\section{Heading|}\\label{s}\nAlpha.\n')).toBe('Abo|\nAlpha.\n');
  });

  it('with other headings or a list whole in it', () => {
    expect(edit('\\section{He|ad}\nAl.\n\\section{Next}\nB|e.\n')).toBe('\\section{He|}\ne.\n');
    expect(edit('\\section{He|ad}\n\\begin{itemize}\n  \\item Aaa.\n\\end{itemize}\nB|e.\n')).toBe('\\section{He|}\ne.\n');
  });

  it('with an end in styled text: that stays styled, and out of the heading', () => {
    expect(edit('\\section{A \\emph{bo|ld} he}\nAl|pha.\n')).toBe('\\section{A \\emph{bo|}}\npha.\n');
    expect(edit('\\section{He|ad}\nsee \\textbf{wo|rd} x\n')).toBe('\\section{He|}\n\\textbf{rd} x\n');
    expect(edit('see \\emph{wo|rd} x\n\\section{He|ad}\n')).toBe('see \\emph{wo|}\n\\section{ad}\n');
  });

  it('in a Beamer frame', () => {
    expect(edit('\\begin{frame}\n\\frametitle{Hea|ding}\nAl|pha.\n\\end{frame}\n')).toBe('\\begin{frame}\n\\frametitle{Hea|}\npha.\n\\end{frame}\n');
    expect(edit('\\begin{frame}{Hea|ding}\nAl|pha.\n\\end{frame}\n')).toBe('\\begin{frame}{Hea|}\npha.\n\\end{frame}\n');
    expect(edit('\\begin{frame}{|Heading}\nAl|pha.\n\\end{frame}\n')).toBe('\\begin{frame}{|}\npha.\n\\end{frame}\n');
    expect(edit('Abo|ve.\n\\begin{frame}{Hea|ding}\nAlpha.\n\\end{frame}\n')).toBe('Abo|\n\\begin{frame}{ding}\nAlpha.\n\\end{frame}\n');
  });

  it('Enter and pasted lines go below the heading, never into its braces', () => {
    expect(edit('\\section{Hea|ding}\nAl|pha.\n', '\n', 'input')).toBe('\\section{Hea}\n|pha.\n');
    expect(edit('\\section{Hea|ding}\nAl|pha.\n', 'one\n\ntwo', 'input.paste')).toBe('\\section{Hea}\none\n\ntwo|pha.\n');
  });

  it('in a document with an escaped link', () => {
    expect(edit('\\section{Hea|ding}\nAl|pha \\url{http://a.b/c%20d} and \\href{http://a.b/%7Ee}{text}.\n')).toBe('\\section{Hea|}\npha \\url{http://a.b/c%20d} and \\href{http://a.b/%7Ee}{text}.\n');
  });

  it('is one change that inverts to the exact bytes', () => {
    const s = open('\\section{Hea|ding}\nAl|pha.\n');
    const tr = replaced(s, 'x', 'input.type');
    expect(tr.changes.invert(s.doc).apply(tr.newDoc).toString()).toBe(s.doc.toString());
    expect(tr.isUserEvent('input.type')).toBe(true);
  });
});

describe('every other edit is as it was', () => {
  const same = (body: string, insert: string, userEvent: string | undefined, options = {}) => {
    const spec = (guarded: boolean) => { const s = open(body, { ...options, guarded }); return s.update({ ...s.replaceSelection(insert), ...(userEvent ? { userEvent } : {}) }).state; };
    const [got, want] = [spec(true), spec(false)];
    expect(got.doc.toString(), body).toBe(want.doc.toString());
    expect(got.selection.eq(want.selection), body).toBe(true);
  };
  const CROSSING = '\\section{Hea|ding}\nAl|pha.\n';

  it('the whole heading, text inside it, two headings halved, a caret', () => {
    for (const body of ['|\\section{Heading}|\nAlpha.\n', '|\\section{Heading}\n|Alpha.\n', 'Abo|ve.\n\\section{Heading}\nAl|pha.\n', '\\section{H|eadin|g}\n', '\\section{A \\emph{b|c}\\emph{d|e}}\n',
      '\\section{He|ad}\nAl.\n\\section{Ne|xt}\n', '\\section{Hea||ding}\n', 'Alpha \\emph{wo|rd} an|d.\n']) {
      for (const [insert, event] of [['', 'delete.selection'], ['x', 'input.type'], ['}', 'input.type'], ['words', 'input.paste']]) same(body, insert, event);
    }
    expect(replaced(open('|\\section{Heading}\n|Alpha.\n'), '', 'delete.selection').newDoc.toString()).toBe(`${HEAD}Alpha.\n${TAIL}`);
  });

  it('text that brings the brace it replaces', () => {
    for (const text of ['}', 'ding}\nAl', 'new}\ntext']) same(CROSSING, text, 'input.paste');
  });

  it('a cut, or d in Vim, and its paste in place: the exact bytes come back', () => {
    for (const body of [CROSSING, '\\section{Intro|duction}\n\nFirst para|graph.\n', 'Above te|xt.\n\n\\section{Intro|duction}\n', '\\section{|Heading}\\label{s}\nAl|pha.\n', 'Abo|ve.\n\\section{Heading|}\n', '\\section{A \\emph{b|c} d}\nAl|pha.\n', '\\section{Hea|ding}\\label{s}\nAlpha.\n|\nBeta.\n']) {
      for (const [take, put] of [['delete.cut', 'input.paste'], ['input.type.compose', 'input.type.compose']]) {
        const s = open(body);
        const { from, to } = s.selection.main;
        const cut = s.update({ ...s.replaceSelection(''), userEvent: take }).state;
        expect(replaced(cut, s.sliceDoc(from, to), put).newDoc.toString(), `${take} ${body}`).toBe(s.doc.toString());
      }
    }
  });

  it('source whose braces are not balanced: a repair goes through', () => {
    for (const body of ['\\section{Hea|ding}}\nAl|pha.\n', `${CROSSING}and { here\n`, '\\section{Hea|d\nsee \\emph{x} y|\n', 'x } y\n\\section{Hea|ding}\nAl|pha.\n']) {
      for (const [insert, event] of [['', 'delete.selection'], ['x', 'input.type']]) same(body, insert, event);
    }
  });

  it('Source mode, undo, Replace, a composition\'s text, several selections, a remote change', () => {
    same(CROSSING, '', 'delete.selection', { visual: false });
    for (const event of ['undo', 'redo', 'input.replace', 'input.type.compose', undefined]) same(CROSSING, 'x', event);
    for (const event of ['undo', 'redo']) same(CROSSING, '', event);
    // a composition that has begun replaces the browser's selection: its text stays where the browser puts it
    for (const body of ['\\section{|Heading}\nAl|pha.\n', 'Abo|ve.\n\\section{Hea|ding}\n']) for (const event of ['input.type.compose', 'delete.selection.inner']) same(body, event === 'input.type.compose' ? 'x' : '', event);
    const s = open(CROSSING);
    const { from, to } = s.selection.main;
    const cut = s.sliceDoc(0, from) + s.sliceDoc(to);
    expect(s.update({ changes: { from, to }, userEvent: 'delete', annotations: fromPeer.of(conf) }).newDoc.toString()).toBe(cut);
    const two = s.update({ selection: EditorSelection.create([EditorSelection.range(from, to), EditorSelection.cursor(to + 2)]) }).state;
    expect(two.update({ changes: { from, to }, userEvent: 'delete.selection' }).newDoc.toString()).toBe(cut);
    // a deletion that is not of the selection
    expect(s.update({ changes: { from, to: from + 2 }, userEvent: 'delete.dedent' }).newDoc.toString()).toBe(s.sliceDoc(0, from) + s.sliceDoc(from + 2));
  });

  it('Select all, and the open preamble\'s own \\title', () => {
    const s = open(CROSSING);
    const all = s.update({ selection: { anchor: 0, head: s.doc.length } }).state;
    expect(replaced(all, '', 'delete.selection').newDoc.toString()).toBe('');
    const doc = `\\documentclass{article}\n\\title{A Title}\n\\usepackage{x}\n\\begin{document}\nText.\n${TAIL}`;
    const base = parsedState({ doc, extensions: [latex(), revealField, atomicField, headingGuard, structProtect, structInvariant, structGuard] });
    const [from, to] = [doc.indexOf('Title}'), doc.indexOf('package{x}')];
    const pre = base.update({ effects: setPreambleOpen.of(true), selection: { anchor: from, head: to } }).state;
    expect(replaced(pre, '', 'delete.selection').newDoc.toString()).toBe(doc.slice(0, from) + doc.slice(to));
  });
});

it('looseBraces counts only braces TeX reads as such', () => {
  for (const text of ['{a}{b{c}}', '\\{ \\} \\}', '% { \n', '\\verb|{| x', '\\begin{verbatim}\n{\n\\end{verbatim}', '\\lstinline!}!', '\\\\{x}', '\\url{a%20b}', '\\href{a%20b}{c}', '\\path{a%b}']) expect(looseBraces(text), text).toBe('');
  expect(looseBraces('a} {b {c}')).toBe('}{');
});
