import { RangeSet, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, WidgetType, gutterLineClass, keymap, showTooltip, type TooltipView } from '@codemirror/view';

/**
 * The last typeset's problems at their lines: a tint on the line, a bar at
 * its line number (Source) or beside the text (Visual), and a card with the
 * messages, opened from the bar or with F8. Decoration only; the document is
 * never touched.
 */

export type DiagnosticSeverity = 'error' | 'warning';

/** One problem the typeset reported, at a 1-based line of this file. */
export interface Diagnostic { line: number; severity: DiagnosticSeverity; message: string }

/** A new typeset's problems: they replace the marks, at the lines it named. */
export const setDiagnostics = StateEffect.define<Diagnostic[]>();
/** Messages of warnings the project ignores: their marks are left out, wherever edits moved them. */
export const setHiddenDiagnostics = StateEffect.define<readonly string[]>();
/** Opens the card at a mark (its line's start), or closes it. `key`: opened from the keyboard, its button focused. */
export const openDiagnostic = StateEffect.define<{ pos: number; via: 'hover' | 'key' } | null>();

/** One line's problems. `pos` is its line's start now; `line` the line the typeset named. */
export interface DiagnosticMark { pos: number; line: number; severity: DiagnosticSeverity; problems: Array<{ severity: DiagnosticSeverity; message: string }> }

interface DiagState {
  marks: DiagnosticMark[];
  hidden: ReadonlySet<string>;
  open: { pos: number; via: 'hover' | 'key' } | null;
}

function seed(list: readonly Diagnostic[], doc: EditorState['doc']): DiagnosticMark[] {
  const byLine = new Map<number, DiagnosticMark>();
  for (const d of list) {
    if (!Number.isInteger(d.line) || d.line < 1 || d.line > doc.lines) continue;
    const at = byLine.get(d.line) ?? { pos: doc.line(d.line).from, line: d.line, severity: d.severity, problems: [] };
    if (d.severity === 'error') at.severity = 'error';
    if (!at.problems.some((p) => p.message === d.message)) at.problems.push({ severity: d.severity, message: d.message });
    byLine.set(d.line, at);
  }
  return [...byLine.values()].sort((a, b) => a.pos - b.pos);
}

/** The marks with ignored warnings left out, and a line left with none dropped. */
function visible(s: DiagState): DiagnosticMark[] {
  if (!s.hidden.size) return s.marks;
  const out: DiagnosticMark[] = [];
  for (const m of s.marks) {
    const problems = m.problems.filter((p) => p.severity === 'error' || !s.hidden.has(p.message));
    if (!problems.length) continue;
    out.push({ ...m, problems, severity: problems.some((p) => p.severity === 'error') ? 'error' : 'warning' });
  }
  return out;
}

export const diagnosticField = StateField.define<DiagState>({
  create: () => ({ marks: [], hidden: new Set(), open: null }),
  update(value, tr) {
    let { marks, hidden, open } = value;
    if (tr.docChanged) {
      // a mark goes with its line's text: lines inserted above push it down
      const moved: DiagnosticMark[] = [];
      for (const m of marks) {
        const pos = tr.state.doc.lineAt(tr.changes.mapPos(m.pos, 1)).from;
        const prev = moved[moved.length - 1];
        if (prev?.pos === pos) {
          // two marked lines joined into one: one mark holding both lines' problems
          const problems = [...prev.problems, ...m.problems.filter((p) => !prev.problems.some((q) => q.message === p.message))];
          moved[moved.length - 1] = { ...prev, problems, severity: prev.severity === 'error' || m.severity === 'error' ? 'error' : 'warning' };
          continue;
        }
        moved.push({ ...m, pos });
      }
      marks = moved;
      if (open) open = { ...open, pos: tr.state.doc.lineAt(tr.changes.mapPos(open.pos, 1)).from };
    }
    for (const e of tr.effects) {
      if (e.is(setDiagnostics)) { marks = seed(e.value, tr.state.doc); open = null; }
      else if (e.is(setHiddenDiagnostics)) hidden = new Set(e.value);
      else if (e.is(openDiagnostic)) open = e.value;
    }
    // a card the keyboard opened goes when the caret leaves its line
    if (open?.via === 'key' && tr.selection && tr.state.doc.lineAt(tr.state.selection.main.head).from !== open.pos) open = null;
    if (open && !visible({ marks, hidden, open }).some((m) => m.pos === open!.pos)) open = null;
    if (marks === value.marks && hidden === value.hidden && open === value.open) return value;
    return { marks, hidden, open };
  },
});

/** The marks on screen: ignored warnings left out. */
export function diagnosticMarks(state: EditorState): DiagnosticMark[] {
  const s = state.field(diagnosticField, false);
  return s ? visible(s) : [];
}

const tint: Record<DiagnosticSeverity, Decoration> = {
  error: Decoration.line({ class: 'cm-diag-line cm-diag-line--error' }),
  warning: Decoration.line({ class: 'cm-diag-line cm-diag-line--warning' }),
};

const lineTints = EditorView.decorations.compute([diagnosticField], (state) =>
  Decoration.set(diagnosticMarks(state).map((m) => tint[m.severity].range(m.pos))));

class LineNumberMark extends GutterMarker {
  constructor(readonly severity: DiagnosticSeverity) {
    super();
    this.elementClass = `cm-diag-gl cm-diag-gl--${severity}`;
  }

  eq(other: LineNumberMark): boolean {
    return other.severity === this.severity;
  }
}
const numberMarks: Record<DiagnosticSeverity, LineNumberMark> = { error: new LineNumberMark('error'), warning: new LineNumberMark('warning') };

/** What a mark is called: the severity, the line and the first message. */
function markLabel(m: DiagnosticMark): string {
  const kind = m.severity === 'error' ? 'Error' : 'Warning';
  const more = m.problems.length > 1 ? ` (and ${m.problems.length - 1} more)` : '';
  return `${kind} on line ${m.line}: ${m.problems[0].message}${more}`;
}

const HOVER_CLOSE_MS = 300;

/** Hover opening and closing: the card stays while the pointer is on the bar or on the card. */
const hoverPlugin = ViewPlugin.fromClass(class {
  timer: ReturnType<typeof setTimeout> | null = null;
  constructor(readonly view: EditorView) {}
  enter(pos: number) {
    this.cancel();
    const open = this.view.state.field(diagnosticField).open;
    if (open?.pos === pos || open?.via === 'key') return;
    this.view.dispatch({ effects: openDiagnostic.of({ pos, via: 'hover' }) });
  }
  leave() {
    this.cancel();
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.view.state.field(diagnosticField).open?.via === 'hover') this.view.dispatch({ effects: openDiagnostic.of(null) });
    }, HOVER_CLOSE_MS);
  }
  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  destroy() {
    this.cancel();
  }
});

/** The line-number cell's hover opens its line's card (Source); for lineNumbers({ domEventHandlers }). */
export const diagnosticNumberHandlers = {
  mouseover(view: EditorView, line: { from: number }) {
    const hover = view.plugin(hoverPlugin);
    if (!hover) return false;
    if (diagnosticMarks(view.state).some((m) => m.pos === line.from)) hover.enter(line.from);
    else hover.leave();
    return false;
  },
  mouseout(view: EditorView) {
    view.plugin(hoverPlugin)?.leave();
    return false;
  },
};

/** Visual's bar: there is no gutter, so the bar beside the line is the mark the pointer finds. */
class BarWidget extends WidgetType {
  /** `mark`: the start of the marked line, which may lie inside a construct drawn as one widget. */
  constructor(readonly severity: DiagnosticSeverity, readonly label: string, readonly mark: number) {
    super();
  }

  eq(other: BarWidget): boolean {
    return other.severity === this.severity && other.label === this.label && other.mark === this.mark;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement('span');
    el.className = `cm-diag-bar cm-diag-bar--${this.severity}`;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', this.label);
    el.dataset.testid = 'diag-bar';
    const at = () => this.mark;
    el.addEventListener('mouseenter', () => view.plugin(hoverPlugin)?.enter(at()));
    el.addEventListener('mouseleave', () => view.plugin(hoverPlugin)?.leave());
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.plugin(hoverPlugin)?.enter(at());
    });
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/**
 * Visual only (its mode compartment includes it): the bar beside each marked
 * line. `drawnFrom` gives the start of the construct drawn as one widget (a
 * table, a figure, a formula) that holds `pos`, or null: a problem inside one
 * is marked on the construct's first line, where it can be seen. One bar per
 * line, the first mark's.
 */
export function diagnosticBars(drawnFrom: (state: EditorState, pos: number) => number | null, deps: readonly StateField<unknown>[] = []): Extension {
  return EditorView.decorations.compute([diagnosticField, ...deps], (state) => {
    const seen = new Set<number>();
    const bars = [];
    for (const m of diagnosticMarks(state)) {
      const at = state.doc.lineAt(drawnFrom(state, m.pos) ?? m.pos).from;
      if (seen.has(at)) continue;
      seen.add(at);
      bars.push(Decoration.widget({ widget: new BarWidget(m.severity, markLabel(m), m.pos), side: -1 }).range(at));
    }
    return Decoration.set(bars, true);
  });
}

/** Source: the bar is drawn on the line-number cell, so a mark appearing moves no text. */
const numberLineClass = gutterLineClass.compute([diagnosticField], (state) =>
  RangeSet.of(diagnosticMarks(state).map((m) => numberMarks[m.severity].range(m.pos))));

function cardView(view: EditorView, m: DiagnosticMark, via: 'hover' | 'key', onShow: (line: number) => void): TooltipView {
  const dom = document.createElement('div');
  dom.className = `cm-diag-tip cm-diag-tip--${m.severity}`;
  dom.dataset.testid = 'diag-tip';
  dom.setAttribute('role', 'group');
  dom.setAttribute('aria-label', m.problems.length > 1 ? `${m.problems.length} problems on line ${m.line}` : `${m.severity === 'error' ? 'Error' : 'Warning'} on line ${m.line}`);
  for (const p of m.problems.slice(0, 3)) {
    const row = document.createElement('div');
    row.className = `cm-diag-tip__msg cm-diag-tip__msg--${p.severity}`;
    row.textContent = p.message;
    dom.append(row);
  }
  if (m.problems.length > 3) {
    const more = document.createElement('div');
    more.className = 'cm-diag-tip__more';
    more.textContent = `${m.problems.length - 3} more in Problems`;
    dom.append(more);
  }
  const show = document.createElement('button');
  show.type = 'button';
  show.className = 'cm-diag-tip__show';
  show.textContent = 'Show in Problems';
  show.dataset.testid = 'diag-tip-show';
  show.addEventListener('mousedown', (e) => e.preventDefault());
  show.addEventListener('click', () => {
    view.dispatch({ effects: openDiagnostic.of(null) });
    onShow(m.line);
  });
  dom.append(show);
  dom.addEventListener('mouseenter', () => view.plugin(hoverPlugin)?.cancel());
  dom.addEventListener('mouseleave', () => view.plugin(hoverPlugin)?.leave());
  dom.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    view.dispatch({ effects: openDiagnostic.of(null) });
    view.focus();
  });
  return { dom, mount: via === 'key' ? () => show.focus({ preventScroll: true }) : undefined };
}

/** F8 and Shift-F8: the caret to the next (previous) marked line, its card open and its button focused. */
export function stepDiagnostic(dir: 1 | -1) {
  return (view: EditorView): boolean => {
    const marks = diagnosticMarks(view.state);
    if (!marks.length) return false;
    const here = view.state.doc.lineAt(view.state.selection.main.head).from;
    const next = dir > 0 ? marks.find((m) => m.pos > here) ?? marks[0] : [...marks].reverse().find((m) => m.pos < here) ?? marks[marks.length - 1];
    view.dispatch({ selection: { anchor: next.pos }, scrollIntoView: true, effects: openDiagnostic.of({ pos: next.pos, via: 'key' }) });
    return true;
  };
}

export const diagnosticKeys = keymap.of([
  { key: 'F8', run: stepDiagnostic(1) },
  { key: 'Shift-F8', run: stepDiagnostic(-1) },
  {
    key: 'Escape',
    run: (view) => {
      if (!view.state.field(diagnosticField, false)?.open) return false;
      view.dispatch({ effects: openDiagnostic.of(null) });
      return true;
    },
  },
]);

/** `onShow`: "Show in Problems" on a card, with the line the typeset named. */
export function diagnostics(onShow: (line: number) => void): Extension {
  // The same create while the card says the same: the tooltip keeps its DOM
  // (and the focus in it) through edits elsewhere, a collaborator's among them.
  let made: { key: string; create: (view: EditorView) => TooltipView } | null = null;
  const createFor = (m: DiagnosticMark, via: 'hover' | 'key') => {
    const key = `${via}|${m.line}|${JSON.stringify(m.problems)}`;
    if (made?.key !== key) made = { key, create: (view) => cardView(view, m, via, onShow) };
    return made.create;
  };
  return [
    diagnosticField,
    lineTints,
    numberLineClass,
    hoverPlugin,
    diagnosticKeys,
    showTooltip.compute([diagnosticField], (state) => {
      const open = state.field(diagnosticField).open;
      const m = open && diagnosticMarks(state).find((x) => x.pos === open.pos);
      if (!open || !m) return null;
      // pos..end is the whole line: flipped below, the card sits under its line, never over it
      return { pos: m.pos, end: state.doc.lineAt(m.pos).to, above: true, create: createFor(m, open.via) };
    }),
  ];
}
