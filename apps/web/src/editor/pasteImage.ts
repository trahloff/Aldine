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
export function imageSnippet(graphicsPath: string, projectPath: string, figure: boolean, indent = ''): string {
  const include = `\\includegraphics[width=0.8\\linewidth]{${graphicsPath}}`;
  if (!figure) return include;
  const i = `${indent}  `;
  return [
    '\\begin{figure}[htbp]',
    `${i}\\centering`,
    `${i}${include}`,
    `${i}\\caption{}`,
    `${i}\\label{${figureLabel(projectPath)}}`,
    `${indent}\\end{figure}`,
  ].join('\n');
}

/**
 * The text a pasted image puts at the caret, given its line on either side:
 * a figure gets a line of its own, indented as the line it lands on.
 */
export function placeSnippet(graphicsPath: string, projectPath: string, figure: boolean, lineBefore: string, lineAfter: string): string {
  if (!figure) return imageSnippet(graphicsPath, projectPath, false);
  const indent = /^[ \t]*/.exec(lineBefore)![0];
  const block = imageSnippet(graphicsPath, projectPath, true, indent);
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
