import { WidgetType } from '@codemirror/view';

function el(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Text only a screen reader reads. */
function sr(text: string): HTMLElement {
  return el('span', 'cm-vis-sr', text);
}

/** A disclosure chevron: points right when folded, down (rotated by CSS) when open. */
function chevron(): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'cm-vis-preamble__chev');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M4.5 2.5L8 6l-3.5 3.5');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.25');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(p);
  return svg;
}

const MOD_ENTER = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? 'Command-Enter' : 'Ctrl+Enter';

/** The preamble's disclosure row: folded it stands for the preamble, open it sits above its source. */
export class PreambleWidget extends WidgetType {
  constructor(readonly summary: string, readonly open: boolean) {
    super();
  }

  eq(other: PreambleWidget): boolean {
    return other.summary === this.summary && other.open === this.open;
  }

  toDOM(): HTMLElement {
    const row = el('div', `cm-vis-preamble cm-vis-struct${this.open ? ' cm-vis-preamble--open' : ''}`);
    row.dataset.struct = 'preamble';
    row.setAttribute('data-testid', 'vis-preamble');
    row.setAttribute('role', 'button');
    row.setAttribute('aria-expanded', String(this.open));
    row.setAttribute('aria-label', `Preamble${this.summary ? `, ${this.summary}` : ''}. ${this.open ? 'Fold it' : 'Show the source'} (${MOD_ENTER} beside it)`);
    row.append(chevron(), el('span', 'cm-vis-preamble__name', 'Preamble'));
    if (this.summary) row.append(el('span', 'cm-vis-preamble__sum', `· ${this.summary}`));
    return row;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** \maketitle drawn as the title, the authors and the date. */
export class TitleBlockWidget extends WidgetType {
  constructor(readonly title: string, readonly author: string, readonly date: string, readonly inFrame = false) {
    super();
  }

  eq(other: TitleBlockWidget): boolean {
    return other.title === this.title && other.author === this.author && other.date === this.date && other.inFrame === this.inFrame;
  }

  toDOM(): HTMLElement {
    const block = el('div', `cm-vis-titleblock cm-vis-struct${this.inFrame ? ' cm-vis-titleblock--frame' : ''}`);
    block.dataset.struct = 'title';
    block.setAttribute('data-testid', 'vis-titleblock');
    block.setAttribute('role', 'group');
    block.setAttribute('aria-label', 'Title block');
    const part = (cls: string, text: string, name: string) => {
      if (!text) return;
      const p = el('div', cls);
      p.dataset.part = name;
      for (const [i, line] of text.split('\n').entries()) {
        if (i) p.append(document.createElement('br'));
        p.append(line);
      }
      block.append(p);
    };
    // a title never breaks at its own hyphens
    part('cm-vis-titleblock__title', this.title.replace(/-/g, '‑'), 'title');
    part('cm-vis-titleblock__author', this.author, 'author');
    part('cm-vis-titleblock__date', this.date, 'date');
    return block;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** A \label{key} as a quiet tag in the margin; `key` holds several keys, NUL-separated, for labels one after another. */
export class MarginTagWidget extends WidgetType {
  /** `space`: the label stood between two spaces and took one of them, which shows only where the tag runs inline. */
  constructor(readonly key: string, readonly space = false) {
    super();
  }

  eq(other: MarginTagWidget): boolean {
    return other.key === this.key && other.space === this.space;
  }

  toDOM(): HTMLElement {
    const wrap = el('span', 'cm-vis-label cm-vis-struct');
    wrap.dataset.struct = 'label';
    if (this.space) wrap.append(el('span', 'cm-vis-label__space', ' '));
    // labels one after another on a line come as one group, side by side
    const group = el('span', 'cm-vis-label__group');
    this.key.split('\u0000').forEach((key, i) => group.append(tag(key, i)));
    wrap.append(group);
    return wrap;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

function tag(key: string, index: number): HTMLElement {
  const t = el('span', 'cm-vis-label__tag');
  // which \label of a group a click opens
  t.dataset.part = String(index);
  t.setAttribute('data-testid', 'vis-label');
  t.title = `\\label{${key}}`;
  // the key is cut with an ellipsis inside; the tag itself keeps its hit area
  const shown = el('span', 'cm-vis-label__key', key);
  shown.setAttribute('aria-hidden', 'true');
  t.append(shown, sr(`Label ${key}`));
  return t;
}

/** The run-in label of a theorem, proof or abstract: 'Theorem 1 (Convergence).' */
export class EnvLabelWidget extends WidgetType {
  constructor(readonly kind: string, readonly head: string, readonly note: string, readonly label: string) {
    super();
  }

  eq(other: EnvLabelWidget): boolean {
    return other.kind === this.kind && other.head === this.head && other.note === this.note && other.label === this.label;
  }

  toDOM(): HTMLElement {
    const run = el('span', `cm-vis-envlabel cm-vis-envlabel--${this.kind} cm-vis-struct`);
    run.dataset.struct = 'env';
    run.setAttribute('data-testid', 'vis-envlabel');
    const shown = el('span', 'cm-vis-envlabel__shown');
    shown.setAttribute('aria-hidden', 'true');
    shown.append(el('span', 'cm-vis-envlabel__head', this.head));
    if (this.note) shown.append(el('span', 'cm-vis-envlabel__note', ` (${this.note})`));
    if (this.kind !== 'abstract') shown.append(el('span', this.note ? 'cm-vis-envlabel__note' : 'cm-vis-envlabel__head', '.'));
    shown.append(' ');
    run.append(shown, sr(`${this.head}${this.note ? `, ${this.note}` : ''}:`));
    if (this.label) run.append(tag(this.label, 0));
    return run;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** The end-of-proof mark, held to the last word by a no-break space. */
export class QedWidget extends WidgetType {
  /** `block`: after display math, where it sits flush right on a row of its own. */
  constructor(readonly block = false) {
    super();
  }

  eq(other: QedWidget): boolean {
    return other.block === this.block;
  }

  toDOM(): HTMLElement {
    const q = el('span', `cm-vis-qed${this.block ? ' cm-vis-qed--block' : ''}`);
    const mark = el('span', '', ' ∎');
    mark.setAttribute('aria-hidden', 'true');
    q.append(mark, sr('End of proof'));
    return q;
  }
}

/** The top or bottom edge of a Beamer frame's card, standing for its \begin or \end line. */
export class FrameEdgeWidget extends WidgetType {
  constructor(readonly edge: 'top' | 'bottom') {
    super();
  }

  eq(other: FrameEdgeWidget): boolean {
    return other.edge === this.edge;
  }

  toDOM(): HTMLElement {
    const e = el('div', `cm-vis-frameedge cm-vis-frameedge--${this.edge} cm-vis-struct`);
    e.dataset.struct = 'frame';
    e.setAttribute('aria-hidden', 'true');
    e.append(el('div', 'cm-vis-frameedge__box'));
    return e;
  }

  ignoreEvent(): boolean {
    return false;
  }
}

/** A line break inside a paragraph, drawn as the space it typesets as; its return mark has no width and shows beside the caret's line. */
export class JoinWidget extends WidgetType {
  constructor(readonly near = false) {
    super();
  }

  eq(other: JoinWidget): boolean {
    return other.near === this.near;
  }

  toDOM(): HTMLElement {
    const j = el('span', `cm-vis-join${this.near ? ' cm-vis-join--near' : ''}`);
    j.setAttribute('data-testid', 'vis-join');
    const mark = el('span', 'cm-vis-join__mark');
    mark.setAttribute('aria-hidden', 'true');
    j.append(mark, ' ');
    return j;
  }
}
