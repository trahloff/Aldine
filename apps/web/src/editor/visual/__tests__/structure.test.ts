import { describe, it, expect } from 'vitest';
import { EditorState, EditorSelection, Text } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { ensureSyntaxTree, syntaxTreeAvailable } from '@codemirror/language';
import { latex } from 'codemirror-lang-latex';
import { buildAtomic, buildMarks } from '../decorations';
import { revealField, setPreambleOpen } from '../reveal';
import { atomicField } from '../atomicField';
import {
  joinableBreak, plainText, preambleInfo, preambleSummary, resetStructureCaches, theoremDecls, theoremNumbers, titleInfo, visualJoin,
} from '../structure';
import { parsedState } from './parsedState';

const ARTICLE = [
  '\\documentclass[11pt,a4paper]{article}', // 0
  '\\usepackage{amsmath,amsthm}',
  '\\usepackage{hyperref}',
  '\\newtheorem{theorem}{Theorem}[section]',
  '\\newtheorem{lemma}[theorem]{Lemma}',
  '\\theoremstyle{definition}',
  '\\newtheorem{definition}{Definition}',
  '\\title{A \\emph{Fast} Method\\thanks{Funded.}}',
  '\\author{Ada Lovelace \\and Grace Hopper}',
  '\\date{2026}',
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
  '\\begin{proof}[Proof sketch]',
  'Easy.',
  '\\end{proof}',
  '\\begin{definition}',
  'A word.',
  '\\end{definition}',
  'See \\label{inline} here.',
  '\\end{document}',
  '',
].join('\n');

const BEAMER = [
  '\\documentclass{beamer}',
  '\\title{Talk}',
  '\\begin{document}',
  '\\begin{frame}{First slide}',
  'Hello',
  '\\end{frame}',
  '\\begin{frame}',
  '\\frametitle{Second}',
  'World',
  '\\end{frame}',
  '\\end{document}',
].join('\n');

function state(doc: string, anchor?: number, join = false) {
  return parsedState({
    doc,
    selection: anchor === undefined ? undefined : EditorSelection.cursor(anchor),
    extensions: [latex(), revealField, visualJoin.of(join)],
  });
}

function atomics(s: EditorState): Array<{ from: number; to: number; text: string; kind: string }> {
  const out: Array<{ from: number; to: number; text: string; kind: string }> = [];
  buildAtomic(s, s.field(revealField).ranges).between(0, s.doc.length, (from, to, d) => {
    const w = d.spec.widget;
    const kind = w ? w.constructor.name + (w.open ? ':open' : '') : d.spec.block ? 'line' : 'hide';
    out.push({ from, to, text: s.sliceDoc(from, to), kind });
  });
  return out;
}

function marks(s: EditorState) {
  const out: Array<{ at: number; cls: string; widget: string }> = [];
  buildMarks(s, s.field(revealField).ranges, [{ from: 0, to: s.doc.length }]).between(0, s.doc.length, (from, _to, d) => {
    out.push({ at: from, cls: (d.spec.class as string) ?? '', widget: d.spec.widget ? JSON.stringify(d.spec.widget) : '' });
  });
  return out;
}

const at = (doc: string, text: string) => doc.indexOf(text);
const bodyCaret = (doc: string) => at(doc, 'Some prose') + 2;

describe('the preamble row', () => {
  it('collapses everything through \\begin{document} into one atomic block, summarised', () => {
    const s = state(ARTICLE, bodyCaret(ARTICLE));
    const pre = preambleInfo(s)!;
    expect(pre.to).toBe(at(ARTICLE, '\\begin{document}') + '\\begin{document}'.length);
    expect(pre.summary).toBe('article, 11pt, a4paper · 3 packages');
    const first = atomics(s)[0];
    expect(first).toMatchObject({ from: 0, to: pre.to, kind: 'PreambleWidget' });
    // nothing inside it is decorated separately (the \emph in \title)
    expect(atomics(s).filter((r) => r.from > 0 && r.to <= pre.to)).toEqual([]);
  });

  it('opens only for a caret strictly inside, never at its edges', () => {
    const pre = preambleInfo(state(ARTICLE))!;
    for (const caret of [0, pre.to]) expect(atomics(state(ARTICLE, caret))[0].kind).toBe('PreambleWidget');
    const open = state(ARTICLE, 5);
    // open, the row stays above the source as a point, and the preamble is source through and through
    expect(atomics(open)[0]).toMatchObject({ from: 0, to: 0, kind: 'PreambleWidget:open' });
    expect(open.field(revealField).ranges).toContainEqual({ from: 0, to: pre.to });
    expect(atomics(open).some((r) => r.to <= pre.to && r.to > 0)).toBe(false);
  });

  it('stays open for the pointer anywhere, and folds when the keyboard takes the caret into the body or on its row', () => {
    let s = state(ARTICLE, 5);
    s = s.update({ selection: { anchor: 0 } }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget:open');
    s = s.update({ selection: { anchor: bodyCaret(ARTICLE) }, userEvent: 'select.pointer' }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget:open');
    // a key in the body, or typing there, leaves it open
    s = s.update({ selection: { anchor: bodyCaret(ARTICLE) + 1 }, userEvent: 'select' }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget:open');
    s = s.update({ changes: { from: bodyCaret(ARTICLE), insert: 'x' }, userEvent: 'input.type' }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget:open');
    // the keyboard taking the caret out of it folds it
    s = s.update({ selection: { anchor: 5 }, userEvent: 'select' }).state;
    s = s.update({ selection: { anchor: s.doc.toString().indexOf('We study') }, userEvent: 'select' }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget');
    s = s.update({ effects: setPreambleOpen.of(true) }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget:open');
    s = s.update({ effects: setPreambleOpen.of(false) }).state;
    expect(atomics(s)[0].kind).toBe('PreambleWidget');
  });

  it('is absent without \\begin{document} on a line of its own', () => {
    expect(preambleInfo(state('Just a chapter.\n\\section{A}\n'))).toBeNull();
    expect(preambleInfo(state('\\documentclass{article}\\begin{document}\nx\n\\end{document}'))).toBeNull();
    expect(preambleInfo(state('\\begin{document}\nx\n\\end{document}'))).toBeNull();
  });

  it('summarises a class without options and one package', () => {
    expect(preambleSummary('\\documentclass{report}\n\\usepackage{x}\n% \\usepackage{y}\n')).toBe('report · 1 package');
  });
});

describe('the title block', () => {
  it('reads the last \\title, \\author and \\date before \\maketitle, as text', () => {
    const info = titleInfo(Text.of(ARTICLE.split('\n')))!;
    expect(info.title).toBe('A Fast Method');
    expect(info.author).toBe('Ada Lovelace\u2003\u2003Grace Hopper');
    expect(info.date).toBe('2026');
    expect(ARTICLE[info.titleAt!]).toBe('}');
  });

  it('replaces the \\maketitle line with a block widget, and \\title lines in the body are hidden', () => {
    const doc = ARTICLE.replace('\\date{2026}\n\\begin{document}\n', '\\begin{document}\n\\date{2026}\n');
    const s = state(doc, bodyCaret(doc));
    const kinds = atomics(s).map((r) => `${r.kind}:${r.text.split('\n')[0]}`);
    expect(kinds).toContain('TitleBlockWidget:\\maketitle');
    expect(kinds).toContain('line:\\date{2026}');
  });

  it('turns line breaks and notes into plain text', () => {
    expect(plainText('One\\\\ Two~3 \\textbf{bold}\\footnote{x} \\%')).toBe('One\nTwo\u00a03 bold %');
  });

  it('is absent without \\maketitle, and \\maketitle without a title stays source', () => {
    expect(titleInfo(Text.of(['\\title{A}', 'x']))).toBeNull();
    const s = state('\\begin{document}\n\\maketitle\nx\n\\end{document}', 0);
    expect(atomics(s).some((r) => r.kind === 'TitleBlockWidget')).toBe(false);
  });
});

describe('structure environments', () => {
  it('hide their \\begin and \\end lines, rule their body and run a numbered label into the first line', () => {
    const s = state(ARTICLE, bodyCaret(ARTICLE));
    const lines = atomics(s).filter((r) => r.kind === 'line').map((r) => r.text);
    expect(lines).toEqual(expect.arrayContaining([
      '\\begin{abstract}', '\\end{abstract}', '\\begin{theorem}[Convergence]\\label{thm:conv}', '\\end{theorem}',
      '\\begin{lemma}', '\\end{lemma}', '\\begin{proof}[Proof sketch]', '\\end{proof}', '\\end{document}',
    ]));
    const m = marks(s);
    const label = (line: string) => m.find((x) => x.at === at(ARTICLE, line) && x.widget)?.widget;
    expect(label('Every sequence')).toBe(JSON.stringify({ kind: 'theorem', head: 'Theorem 1.1', note: 'Convergence', label: 'thm:conv' }));
    // a lemma shares the theorem's counter
    expect(label('A lemma.')).toContain('"head":"Lemma 1.2"');
    expect(label('Easy.')).toContain('"head":"Proof sketch"');
    expect(label('We study')).toContain('"head":"Abstract"');
    expect(m.find((x) => x.at === at(ARTICLE, 'Every sequence'))?.cls).toContain('cm-vis-env--plain');
    expect(m.find((x) => x.at === at(ARTICLE, 'A word.') && x.cls)?.cls).toContain('cm-vis-env--definition');
    // the proof ends with its mark
    expect(m.some((x) => x.at === at(ARTICLE, 'Easy.') && x.cls === 'cm-vis-qedmark')).toBe(true);
  });

  it('show a hidden line as source for a caret strictly inside it, not at its edges', () => {
    const line = at(ARTICLE, '\\begin{theorem}');
    const end = ARTICLE.indexOf('\n', line);
    for (const caret of [line, end]) {
      expect(atomics(state(ARTICLE, caret)).some((r) => r.from === line && r.kind === 'line')).toBe(true);
    }
    const inside = state(ARTICLE, line + 20);
    expect(atomics(inside).some((r) => r.from === line)).toBe(false);
    expect(marks(inside).some((x) => x.widget.includes('Theorem'))).toBe(false);
  });

  it('stay source when incomplete, sharing a line with text, empty, or opening on markup', () => {
    for (const doc of [
      'x\n\\begin{theorem}\nA\n',
      'x\n\\begin{theorem} A\n\\end{theorem}\n',
      'x\n\\begin{theorem}\n\\end{theorem}\n',
      'x\n\\begin{theorem}\n\\begin{itemize}\n\\item a\n\\end{itemize}\n\\end{theorem}\n',
    ]) {
      const s = state(doc, 0);
      expect(atomics(s).some((r) => r.text.startsWith('\\begin{theorem}')), doc).toBe(false);
    }
  });

  it('read \\newtheorem, shared counters, starred variants and styles', () => {
    const decls = theoremDecls('\\newtheorem{thm}{Theorem}[section]\\newtheorem{cor}[thm]{Corollary}\\theoremstyle{remark}\\newtheorem*{rem}{Remark}');
    expect(decls.map(([n, k]) => [n, k.label, k.counter, k.within, k.style])).toEqual([
      ['thm', 'Theorem', 'thm', 'section', 'plain'], ['cor', 'Corollary', 'thm', null, 'plain'], ['rem', 'Remark', null, null, 'remark'],
    ]);
    const doc = '\\newtheorem{thm}{Theorem}[section]\n\\newtheorem{cor}[thm]{Corollary}\n\\begin{document}\n\\section{A}\n\\begin{thm}\n\\end{thm}\n\\begin{cor}\n\\end{cor}\n% \\begin{thm}\n\\section{B}\n\\begin{thm}\n\\end{thm}\n\\begin{thm*}\n\\end{thm*}\n\\end{document}';
    const n = theoremNumbers(state(doc));
    expect([...n.values()]).toEqual(['1.1', '1.2', '2.1']);
  });

  it('draw a Beamer frame as a card titled in place', () => {
    const s = state(BEAMER, at(BEAMER, 'Hello'));
    const a = atomics(s);
    expect(a.find((r) => r.text === '\\begin{frame}{')).toBeTruthy();
    expect(a.find((r) => r.kind === 'FrameEdgeWidget' && r.text === '\\begin{frame}')).toBeTruthy();
    expect(a.filter((r) => r.kind === 'FrameEdgeWidget' && r.text === '\\end{frame}')).toHaveLength(2);
    expect(a.find((r) => r.text === '\\frametitle{')).toBeTruthy();
    const m = marks(s);
    expect(m.find((x) => x.at === at(BEAMER, '\\begin{frame}{First'))?.cls).toContain('cm-vis-frame--head');
    expect(m.find((x) => x.at === at(BEAMER, 'Hello'))?.cls).toContain('cm-vis-frame');
  });
});

describe('labels', () => {
  it('join a \\label alone on its line to the line above as a margin tag, and replace one inside a line', () => {
    const s = state(ARTICLE, bodyCaret(ARTICLE));
    const own = at(ARTICLE, '\\label{sec:prose}');
    const tags = atomics(s).filter((r) => r.kind === 'MarginTagWidget');
    // a label between two spaces takes the one after it
    expect(tags.map((r) => r.text)).toEqual(['\n\\label{sec:prose}', '\\label{inline} ']);
    expect(tags[0].from).toBe(own - 1);
    // the label on the theorem's \begin line goes with that line
    expect(tags.some((r) => r.text.includes('thm:conv'))).toBe(false);
  });

  it('show the source for a caret strictly inside the \\label', () => {
    const inside = at(ARTICLE, '\\label{inline}') + 3;
    expect(atomics(state(ARTICLE, inside)).some((r) => r.text === '\\label{inline}')).toBe(false);
  });
});

describe('paragraph joining (VIS-7, behind a flag)', () => {
  const PROSE = [
    '\\begin{document}',
    'First line of prose',
    'second line, \\emph{styled}',
    '\\textbf{bold} start and $x$ math',
    '',
    'New paragraph \\\\',
    'after a forced break.',
    '% a comment',
    'after the comment',
    '\\begin{itemize}',
    '\\item one',
    'continues',
    '\\item two',
    '\\end{itemize}',
    '\\section{Head}',
    'body',
    '\\[ x',
    'y \\]',
    'tail',
    '\\label{x}',
    '\\end{document}',
  ].join('\n');

  const breaks = (s: EditorState) => atomics(s).filter((r) => r.kind === 'JoinWidget').map((r) => s.doc.lineAt(r.from).text);

  it('draws only the breaks inside running text, and only with the flag on', () => {
    expect(breaks(state(PROSE, 0, false))).toEqual([]);
    const s = state(PROSE, 0, true);
    expect(breaks(s)).toEqual(['First line of prose', 'second line, \\emph{styled}', '\\item one']);
    expect(joinableBreak(s, PROSE.indexOf('\nafter a forced'))).toBe(false);
  });
});

// ---------------------------------------------------------------- incremental equality

function describeSet(set: DecorationSet, len: number): string[] {
  const out: string[] = [];
  set.between(0, len, (from, to, deco) => {
    const w = deco.spec.widget;
    out.push(`${from}-${to} ${w ? `${w.constructor.name}${JSON.stringify(w)}` : JSON.stringify(deco.spec)}`);
  });
  return out.sort();
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function parsed(s: EditorState): EditorState {
  if (syntaxTreeAvailable(s, s.doc.length)) return s;
  ensureSyntaxTree(s, s.doc.length, 5_000);
  return s.update({}).state;
}

const TOKENS = [
  '\n', '\n\n', 'x', ' ', '%', '}', '{', '\\label{k}', '\n\\label{q}\n', '\\begin{theorem}\n', '\\end{theorem}', '\\begin{proof}\na\n\\end{proof}\n',
  '\\maketitle', '\\title{T}', 'title', '\\begin{document}\n', '\\end{document}', '\\begin{frame}{F}\nz\n\\end{frame}\n', '\\frametitle{G}',
  '\\newtheorem{claim}{Claim}\n', '\\item ', '\\section{S}\n', '$', '\\\\', '[note]', '\\begin{abstract}\n',
  '\\author{A}\n', '\\date{D}\n', 'author', '  ', '\\begin{tikzpicture}\nx\ny\n\\end{tikzpicture}\n',
];

describe('structure decorations built incrementally', () => {
  it('renumber every theorem label when an edit far from them (a peer deleting \\begin{document}) changes the count', () => {
    let s = parsed(EditorState.create({ doc: ARTICLE, selection: { anchor: bodyCaret(ARTICLE) }, extensions: [latex(), revealField, atomicField] }));
    const at = ARTICLE.indexOf('\\begin{document}');
    for (const change of [{ from: at, to: at + '\\begin{document}\n'.length }, { from: ARTICLE.indexOf('\\section'), insert: '\\section{More}\n' }]) {
      s = parsed(s.update({ changes: change }).state);
      const kept = describeSet(s.field(atomicField).deco, s.doc.length);
      resetStructureCaches();
      expect(kept).toEqual(describeSet(buildAtomic(s, s.field(revealField).ranges), s.doc.length));
      s = parsed(EditorState.create({ doc: ARTICLE, selection: { anchor: bodyCaret(ARTICLE) }, extensions: [latex(), revealField, atomicField] }));
    }
  });

  for (const join of [false, true]) {
    it(`equal a full rebuild after every random edit and caret move (joining ${join ? 'on' : 'off'})`, () => {
      for (let run = 1; run <= 10; run++) {
        const rand = rng(run * 104729 + (join ? 7 : 0));
        const base = run % 2 ? ARTICLE : `${ARTICLE.replace('\\end{document}\n', '')}${BEAMER.slice(BEAMER.indexOf('\\begin{frame}'))}`;
        let s = parsed(EditorState.create({ doc: base, selection: { anchor: bodyCaret(base) }, extensions: [latex(), visualJoin.of(join), revealField, atomicField] }));
        for (let step = 0; step < 100; step++) {
          const len = s.doc.length;
          const pos = Math.floor(rand() * (len + 1));
          const kind = rand();
          let label: string;
          if (kind < 0.45) {
            const insert = TOKENS[Math.floor(rand() * TOKENS.length)];
            s = s.update({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length } }).state;
            label = `insert ${JSON.stringify(insert)} at ${pos}`;
          } else if (kind < 0.75) {
            const to = Math.min(len, pos + 1 + Math.floor(rand() * 25));
            label = `delete ${JSON.stringify(s.sliceDoc(pos, to))} at ${pos}`;
            s = s.update({ changes: { from: pos, to }, selection: { anchor: pos } }).state;
          } else if (kind < 0.9) {
            s = s.update({ selection: { anchor: pos } }).state;
            label = `caret to ${pos}`;
          } else {
            const head = Math.min(len, pos + Math.floor(rand() * 60));
            s = s.update({ selection: EditorSelection.single(pos, head) }).state;
            label = `select ${pos}-${head}`;
          }
          s = parsed(s);
          const kept = describeSet(s.field(atomicField).deco, s.doc.length);
          // nothing carried from earlier documents: the full build reads this one afresh
          resetStructureCaches();
          const fresh = describeSet(buildAtomic(s, s.field(revealField).ranges), s.doc.length);
          expect(kept, `run ${run} step ${step}: ${label}\n${s.doc.toString()}`).toEqual(fresh);
        }
      }
    }, 60_000);
  }
});
