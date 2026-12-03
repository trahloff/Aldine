import { WidgetType } from '@codemirror/view';
import { citeLabel, citeMissing, figureFile, fileUrl, fileVersion, resultValue } from '../context';
import { pdfThumbnail } from './pdfThumb';

/** What a screen reader says for each chip kind, before the label. */
const SPOKEN: Record<string, string> = { cite: 'Citation', ref: 'Reference', table: 'Table' };

/** Text only assistive technology reads (the visual tag is styled, not spoken). */
function spoken(text: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'cm-vis-sr';
  el.textContent = text;
  return el;
}

/**
 * A citation, reference or table standing in for its construct; click puts
 * the caret inside. What kind it is is spoken, not drawn: a citation reads
 * as part of its sentence. `missing`: a key the bibliography does not have.
 */
class Chip extends WidgetType {
  constructor(readonly kind: string, readonly label: string, readonly missing = false) {
    super();
  }

  eq(other: Chip): boolean {
    return other.kind === this.kind && other.label === this.label && other.missing === this.missing;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = `cm-vis-chip cm-vis-chip--${this.kind}${this.missing ? ' cm-vis-chip--missing' : ''}`;
    el.setAttribute('data-testid', `vis-chip-${this.kind}`);
    if (this.missing) el.title = 'Not in the bibliography';
    el.appendChild(spoken(`${SPOKEN[this.kind] ?? this.kind}${this.missing ? ', not in the bibliography' : ''}: `));
    if (this.label) el.appendChild(document.createTextNode(this.label));
    else if (this.kind === 'table') el.appendChild(document.createTextNode('Table, shown in the PDF'));
    return el;
  }

  ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown';
  }
}

const SVG = 'http://www.w3.org/2000/svg';

/** A 20px picture glyph, drawn where a figure has no image to show. */
function pictureGlyph(): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M2.5 3.5h11v9h-11z', 'm2.5 11 3.5-3.5 2.5 2.5 1.5-1.5 3.5 3.5']) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  const sun = document.createElementNS(SVG, 'circle');
  sun.setAttribute('cx', '10.5');
  sun.setAttribute('cy', '6');
  sun.setAttribute('r', '1');
  svg.appendChild(sun);
  return svg;
}

/** What a figure holds when there is no picture of it to show. */
export type FigureKind = 'tikz' | 'graphic' | 'other';

const FIGURE_PLACEHOLDER: Record<FigureKind, string> = {
  tikz: 'TikZ figure, shown in the PDF',
  graphic: 'Figure, shown in the PDF',
  other: 'Figure, shown in the PDF',
};

/** Figure as a card at the column's width: its image when the project has it, else what it is, then the caption. */
class FigureWidget extends WidgetType {
  /** `file`: the project path the graphic resolved to, or null; `version`: its mtime, so a replaced file draws anew. */
  constructor(readonly caption: string, readonly file: string | null, readonly version?: number, readonly kind: FigureKind = 'other') {
    super();
  }

  eq(other: FigureWidget): boolean {
    return other.caption === this.caption && other.file === this.file && other.version === this.version && other.kind === this.kind;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-vis-chip cm-vis-figure';
    el.setAttribute('data-testid', 'vis-chip-figure');
    const url = this.file ? fileUrl(this.file, this.version) : null;
    const placeholder = document.createElement('span');
    placeholder.className = 'cm-vis-figure__ph';
    placeholder.append(pictureGlyph(), FIGURE_PLACEHOLDER[this.kind]);
    if (this.file && url) {
      const img = document.createElement('img');
      // the caption shown under the image is its text alternative
      img.alt = this.caption ? '' : this.file;
      img.className = 'cm-vis-figure__img';
      img.setAttribute('data-testid', 'vis-figure-img');
      const fallBack = () => { img.replaceWith(placeholder); };
      if (/\.pdf$/i.test(this.file)) {
        // an <img> can't show a PDF: page 1 is drawn by pdf.js
        img.hidden = true;
        pdfThumbnail(url).then((src) => {
          if (!src) return fallBack();
          img.src = src;
          img.hidden = false;
        });
      } else {
        img.src = url;
        img.onerror = fallBack;
      }
      el.appendChild(img);
    } else {
      el.appendChild(placeholder);
    }
    const cap = document.createElement('span');
    cap.className = 'cm-vis-figure__cap';
    const tag = document.createElement('span');
    tag.className = 'cm-vis-figure__tag';
    tag.textContent = this.caption ? 'Figure.' : 'Figure';
    cap.appendChild(tag);
    if (this.caption) cap.appendChild(document.createTextNode(` ${this.caption}`));
    el.appendChild(cap);
    return el;
  }

  ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown';
  }
}

export function figureChip(caption: string, image: string | null = null, kind: FigureKind = image ? 'graphic' : 'other'): FigureWidget {
  const file = image ? figureFile(image) : null;
  return new FigureWidget(caption, file, file ? fileVersion(file) : undefined, kind);
}
export function tableChip(caption: string): Chip {
  return new Chip('table', caption);
}

/**
 * `notes` are the optional arguments as written: one is a postnote
 * (\cite[p.~12]{k}), two are prenote and postnote (\cite[see][ch.~3]{k}).
 */
export function citeChip(keys: string, notes: string[] = []): Chip {
  const tidy = (s: string) => s.replace(/~/g, ' ').replace(/\s+/g, ' ').trim();
  const [pre, post] = notes.length >= 2 ? [tidy(notes[0]), tidy(notes[1])] : ['', tidy(notes[0] ?? '')];
  const label = [pre, citeLabel(keys) ?? keys].filter(Boolean).join(' ');
  return new Chip('cite', post ? `${label}, ${post}` : label, citeMissing(keys));
}
export function refChip(target: string): Chip {
  return new Chip('ref', target);
}

/** Commands a result value commonly holds, as the characters they typeset. */
const VALUE_SYMBOLS: Record<string, string> = {
  '\\pm': '±', '\\times': '×', '\\le': '≤', '\\leq': '≤', '\\ge': '≥', '\\geq': '≥', '\\approx': '≈',
  '\\%': '%', '\\&': '&', '\\#': '#', '\\_': '_', '\\$': '$', '\\,': '\u2009', '\\;': ' ', '\\ ': ' ',
  '\\textendash': '–', '\\mu': 'µ', '\\degree': '°', '\\textdegree': '°',
};

/** A result value's LaTeX as plain text for the chip: escapes and common symbols as characters, other markup dropped. */
export function resultText(value: string): string {
  const text = value
    .replace(/\s+/g, ' ')
    .replace(/\\[A-Za-z]+|\\[^A-Za-z]/g, (cmd) => VALUE_SYMBOLS[cmd] ?? '')
    .replace(/--/g, '–')
    .replace(/~/g, '\u00a0')
    .replace(/[{}$^]/g, '')
    .trim();
  return text || value.trim();
}

/** \result{key} with the value results/values.tex gives it, or ??key when it gives none (as the package typesets it). */
class ResultChip extends WidgetType {
  constructor(readonly key: string, readonly label: string, readonly state: string, readonly title: string) {
    super();
  }

  eq(other: ResultChip): boolean {
    return other.key === this.key && other.label === this.label && other.state === this.state && other.title === this.title;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = `cm-vis-chip cm-vis-chip--result${this.state === 'missing' ? ' cm-vis-chip--missing' : ''}`;
    el.setAttribute('data-testid', 'vis-chip-result');
    el.setAttribute('data-state', this.state);
    el.title = this.title;
    el.appendChild(spoken('Result: '));
    el.appendChild(document.createTextNode(this.label));
    return el;
  }

  ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown';
  }
}

export function resultChip(key: string): ResultChip {
  const r = resultValue(key);
  if (r.state === 'value') return new ResultChip(key, resultText(r.value), r.state, `${key}, from ${r.file}`);
  if (r.state === 'missing') return new ResultChip(key, `??${key}`, r.state, `No value for ${key} in ${r.file}: run the script that writes it`);
  return new ResultChip(key, key, r.state, key);
}
