const SVG = 'http://www.w3.org/2000/svg';

/**
 * The fold gutter's marker: a 10px chevron, down where the block is open and
 * right where it is folded. The CSS keeps an open one out of sight until the
 * gutter is under the pointer, so only folded blocks show at rest.
 */
export function foldMarker(open: boolean): HTMLElement {
  const el = document.createElement('span');
  el.className = `cm-fold-marker cm-fold-marker--${open ? 'open' : 'folded'}`;
  el.title = open ? 'Fold' : 'Unfold';
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of [['width', '10'], ['height', '10'], ['viewBox', '0 0 12 12'], ['fill', 'none'], ['stroke', 'currentColor'],
    ['stroke-width', '1.5'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) svg.setAttribute(k, v);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', open ? 'M2.5 4.25 6 7.75l3.5-3.5' : 'M4.25 2.5 7.75 6l-3.5 3.5');
  svg.appendChild(path);
  el.appendChild(svg);
  return el;
}
