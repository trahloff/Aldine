import { WidgetType } from '@codemirror/view';
import { citeLabel, figureFile, fileUrl, fileVersion, resultValue } from '../context';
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

/** A compact pill standing in for a construct; click puts the caret inside. */
class Chip extends WidgetType {
  constructor(readonly kind: string, readonly label: string) {
    super();
  }

  eq(other: Chip): boolean {
    return other.kind === this.kind && other.label === this.label;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = `cm-vis-chip cm-vis-chip--${this.kind}`;
    el.setAttribute('data-testid', `vis-chip-${this.kind}`);
    el.appendChild(spoken(`${SPOKEN[this.kind] ?? this.kind}: `));
    const tag = document.createElement('span');
    tag.className = 'cm-vis-chip__kind';
    tag.textContent = this.kind;
    tag.setAttribute('aria-hidden', 'true');
    el.appendChild(tag);
    if (this.label) el.appendChild(document.createTextNode(this.label));
    return el;
  }

  ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown';
  }
}

/** Figure with an inline preview when the included graphic exists in the project. */
class FigureWidget extends WidgetType {
  /** `file`: the project path the graphic resolved to, or null; `version`: its mtime, so a replaced file draws anew. */
  constructor(readonly caption: string, readonly file: string | null, readonly version?: number) {
    super();
  }

  eq(other: FigureWidget): boolean {
    return other.caption === this.caption && other.file === this.file && other.version === this.version;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-vis-chip cm-vis-figure';
    el.setAttribute('data-testid', 'vis-chip-figure');
    const url = this.file ? fileUrl(this.file, this.version) : null;
    if (this.file && url) {
      const img = document.createElement('img');
      // the caption shown beside the image is its text alternative
      img.alt = this.caption ? '' : this.file;
      img.className = 'cm-vis-figure__img';
      img.setAttribute('data-testid', 'vis-figure-img');
      if (/\.pdf$/i.test(this.file)) {
        // an <img> can't show a PDF: page 1 is drawn by pdf.js
        img.hidden = true;
        pdfThumbnail(url).then((src) => {
          if (!src) return img.remove();
          img.src = src;
          img.hidden = false;
        });
      } else {
        img.src = url;
        img.onerror = () => img.remove();
      }
      el.appendChild(img);
    }
    const cap = document.createElement('span');
    cap.className = 'cm-vis-figure__cap';
    cap.textContent = this.caption ? `Figure: ${this.caption}` : 'Figure';
    el.appendChild(cap);
    return el;
  }

  ignoreEvent(event: Event): boolean {
    return event.type !== 'mousedown';
  }
}

export function figureChip(caption: string, image: string | null = null): FigureWidget {
  const file = image ? figureFile(image) : null;
  return new FigureWidget(caption, file, file ? fileVersion(file) : undefined);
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
  return new Chip('cite', post ? `${label}, ${post}` : label);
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
