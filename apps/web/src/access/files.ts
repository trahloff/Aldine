import type { TreeEntry } from '../api';

const EXTENSIONS = ['', '.pdf', '.png', '.jpg', '.jpeg', '.PDF', '.PNG', '.JPG', '.JPEG'];

/** The project file an \includegraphics names, for a preview: beside the main document, from the project's top, or below any \graphicspath folder. */
export function graphicFile(files: TreeEntry[], rootFile: string, graphic: string): TreeEntry | null {
  const clean = graphic.replace(/^\{(.*)\}$/, '$1').replace(/^(?:\.\/)+/, '').trim();
  if (!clean || clean.includes('\\') || clean.includes('#')) return null;
  const dir = rootFile.includes('/') ? rootFile.slice(0, rootFile.lastIndexOf('/') + 1) : '';
  const all = files.filter((f) => f.type === 'file');
  for (const ext of EXTENSIONS) for (const at of new Set([dir + clean + ext, clean + ext])) { const hit = all.find((f) => f.path === at); if (hit) return hit; }
  const tail = clean.replace(/^(?:\.\.\/)+/, '');
  for (const ext of EXTENSIONS) { const hit = all.find((f) => `/${f.path}`.endsWith(`/${tail}${ext}`)); if (hit) return hit; }
  return null;
}
