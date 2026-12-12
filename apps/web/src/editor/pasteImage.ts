import { Prec, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/**
 * The image a paste carries, or null when it pastes as text. An image wins
 * only when the clipboard has no plain text: a screenshot or a browser's
 * "Copy image" (whose HTML is just the `<img>`) comes as an image, while a
 * copied web page or a cell range from an office program, which carries a
 * picture of itself next to its text, pastes as the text.
 */
export function clipboardImage(data: Pick<DataTransfer, 'items' | 'getData'>): File | null {
  if (data.getData('text/plain').trim()) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

/** Image types pdfLaTeX and LuaLaTeX read as they are; any other is stored as PNG. */
export const KEPT_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

const two = (n: number) => String(n).padStart(2, '0');

/** `figures/pasted-20261129-213005.png`: where a pasted image goes unless the dialog says otherwise. */
export function pastedImagePath(type: string, at: Date, folder = 'figures'): string {
  const stamp = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  return `${folder ? `${folder}/` : ''}pasted-${stamp}.${KEPT_TYPES[type] ?? 'png'}`;
}

/** `figures/plot-1.png` for a dropped `plot 1.png`: the file's own name, in
 *  characters every TeX engine reads in a path, with the extension it is
 *  stored as. A name with none of those falls back to the pasted-image name. */
export function droppedImagePath(name: string, type: string, at: Date, folder = 'figures'): string {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!base) return pastedImagePath(type, at, folder);
  return `${folder ? `${folder}/` : ''}${base}.${KEPT_TYPES[type] ?? 'png'}`;
}

/**
 * Why `path` cannot take a pasted image, or null when it can: a project path
 * with a name, no `..` or hidden parts, and an extension \includegraphics reads.
 */
export function imagePathProblem(path: string): string | null {
  const p = path.trim();
  if (!p) return 'Enter a file name.';
  if (p.startsWith('/') || p.split('/').some((part) => !part || part === '.' || part === '..' || part.startsWith('.'))) {
    return 'Use a path inside the project, such as figures/plot.png.';
  }
  if (!/\.(png|jpe?g)$/i.test(p)) return 'End the name in .png or .jpg.';
  if (/[\s%#{}\\$&~^]/.test(p)) return 'Leave spaces and the characters % # { } \\ $ & ~ ^ out of the name: LaTeX cannot read them in a path.';
  return null;
}

/** The label a figure of `path` gets: its file name without extension, kept to letters, digits and dashes. */
export function figureLabel(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  return `fig:${base.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'pasted'}`;
}

/**
 * What a pasted image inserts: `\includegraphics` of `graphicsPath` (the path
 * as written from the main document's folder), or a figure around it with an
 * empty caption and a label.
 */
export function imageSnippet(graphicsPath: string, projectPath: string, figure: boolean, indent = '', label = figureLabel(projectPath)): string {
  const include = `\\includegraphics[width=0.8\\linewidth]{${graphicsPath}}`;
  if (!figure) return include;
  const i = `${indent}  `;
  return [
    '\\begin{figure}[htbp]',
    `${i}\\centering`,
    `${i}${include}`,
    `${i}\\caption{}`,
    `${i}\\label{${label}}`,
    `${indent}\\end{figure}`,
  ].join('\n');
}

/**
 * The text a pasted image puts at the caret, given its line on either side:
 * a figure gets a line of its own, indented as the line it lands on.
 */
export function placeSnippet(graphicsPath: string, projectPath: string, figure: boolean, lineBefore: string, lineAfter: string, label?: string): string {
  if (!figure) return imageSnippet(graphicsPath, projectPath, false);
  const indent = /^[ \t]*/.exec(lineBefore)![0];
  const block = imageSnippet(graphicsPath, projectPath, true, indent, label);
  const head = lineBefore.trim() ? `\n${indent}` : '';
  const tail = lineAfter.trim() ? `\n${indent}` : '';
  return head + block + tail;
}

/**
 * A paste that carries only an image goes to `onImage` instead of the text.
 * Ahead of Visual mode's paste, which would drop the image; a read-only
 * editor is left to refuse the paste itself.
 */
export function pasteImageHandler(onImage: (file: File, view: EditorView) => boolean): Extension {
  return Prec.highest(EditorView.domEventHandlers({
    paste(e, view) {
      if (!e.clipboardData || view.state.readOnly) return false;
      const file = clipboardImage(e.clipboardData);
      if (!file || !onImage(file, view)) return false;
      e.preventDefault();
      return true;
    },
  }));
}

/** The image as PNG, for a type TeX cannot read (GIF, WebP, BMP). */
export async function asPng(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be converted to PNG'))), 'image/png'));
}

/** `path`, or `name-2.png`, `name-3.png`… when a file of that name exists. */
export function freePath(path: string, exists: (p: string) => boolean): string {
  if (!exists(path)) return path;
  const dot = path.lastIndexOf('.');
  for (let n = 2; ; n++) {
    const next = `${path.slice(0, dot)}-${n}${path.slice(dot)}`;
    if (!exists(next)) return next;
  }
}

/** `label`, or `label-2`, `label-3`… when the project has it already. */
export function uniqueLabel(label: string, taken: ReadonlySet<string>): string {
  if (!taken.has(label)) return label;
  let n = 2;
  while (taken.has(`${label}-${n}`)) n++;
  return `${label}-${n}`;
}

/** The labels a LaTeX source defines outside comments. */
export function labelsIn(text: string): string[] {
  return [...text.replace(/(^|[^\\])%.*$/gm, '$1').matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]);
}

/** Classes known not to load graphicx themselves; with any other class the check stays quiet. */
const BARE_CLASSES = /^(?:article|report|book|letter|scrartcl|scrreprt|scrbook|scrlttr2|amsart|amsbook|amsproc|memoir)$/;

/**
 * Whether a main document plainly lacks graphicx, so \includegraphics would
 * stop the typeset: a class known not to load it, and no package or input
 * that could. Anything unclear (another class, a local package, a preamble
 * from \input) counts as loading it, so the warning never cries wolf.
 */
export function lacksGraphicx(root: string): boolean {
  const code = root.replace(/(^|[^\\])%.*$/gm, '$1');
  const end = code.search(/\\begin\s*\{document\}/);
  const preamble = end < 0 ? code : code.slice(0, end);
  const cls = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{\s*([^}\s]+)\s*\}/.exec(preamble);
  if (!cls || !BARE_CLASSES.test(cls[1])) return false;
  if (/\\(?:input|include|subfile|import|RequirePackage)\b/.test(preamble)) return false;
  for (const m of preamble.matchAll(/\\usepackage\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g)) {
    const names = m[1].split(',').map((n) => n.trim());
    if (names.some((n) => !KNOWN_WITHOUT_GRAPHICX.has(n))) return false;
  }
  return true;
}

/** Common packages that do not load graphicx; any package not listed might. */
const KNOWN_WITHOUT_GRAPHICX = new Set([
  'amsmath', 'amssymb', 'amsthm', 'amsfonts', 'mathtools', 'inputenc', 'fontenc', 'babel', 'lmodern', 'geometry',
  'hyperref', 'url', 'booktabs', 'array', 'tabularx', 'longtable', 'multirow', 'enumitem', 'xcolor', 'color',
  'natbib', 'biblatex', 'cite', 'microtype', 'csquotes', 'cleveref', 'siunitx', 'listings', 'fancyhdr', 'setspace',
  'caption', 'subcaption', 'float', 'lipsum', 'textcomp', 'parskip', 'titlesec', 'xspace', 'bm', 'algorithm',
  'algorithmic', 'algpseudocode', 'amsbsy', 'times', 'mathptmx', 'helvet', 'courier', 'ragged2e', 'authblk',
]);
