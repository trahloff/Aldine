import type { KeyboardEvent } from 'react';
import type { TreeEntry } from '../api';

/** What the editor area shows for a file instead of the code editor. */
export type PreviewKind = 'image' | 'pdf' | 'file';

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;

/**
 * null: the file opens in the code editor. An SVG is text to the server but
 * opens as a picture; any other file the listing marks binary gets the
 * name-size-download panel, since the editor cannot show its bytes.
 */
export function previewKind(path: string, entry?: Pick<TreeEntry, 'binary'> | null): PreviewKind | null {
  if (IMAGE.test(path)) return 'image';
  if (/\.pdf$/i.test(path)) return 'pdf';
  return entry?.binary ? 'file' : null;
}

/** The file the server kept unsaved typing in when `path` was replaced by one
 *  that is not UTF-8 (collab.ts keepBeside): written after it, unlike one from an earlier time. */
export function unsavedEditsFile(files: TreeEntry[], path: string): string | null {
  const at = files.find((f) => f.path === path);
  if (!at?.notUtf8) return null;
  const dot = path.indexOf('.', path.lastIndexOf('/') + 2) < 0 ? path.length : path.lastIndexOf('.');
  const start = `${path.slice(0, dot)}-unsaved-edits`;
  const end = path.slice(dot);
  const kept = files.filter((f) => f.path.startsWith(start) && f.path.endsWith(end) && /^(-\d+)?$/.test(f.path.slice(start.length, f.path.length - end.length)) && (f.mtime ?? 0) >= (at.mtime ?? 0));
  return kept.sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))[0]?.path ?? null;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} ${n === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

/** Image scales: 1 is one image pixel per CSS pixel. */
export const IMAGE_ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
/** PDF scales: multiples of the fit-width size. */
export const PDF_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
/** The PDF zoom's range, in multiples of fit width: wider than the steps,
 *  where a true size (200%, Actual size) asks for it in a small pane. */
export const PDF_ZOOM_RANGE: [number, number] = [0.25, 4];

/** The next step up or down from `current`, which need not be a step itself
 *  (fit-to-pane lands between them). Past the last step in the direction
 *  asked, the zoom stays where it is: a step never moves the other way. */
export function nextZoom(current: number, dir: 1 | -1, steps: number[]): number {
  const eps = 1e-6;
  if (dir > 0) return steps.find((s) => s > current + eps) ?? Math.max(current, steps[steps.length - 1]);
  for (let i = steps.length - 1; i >= 0; i--) if (steps[i] < current - eps) return steps[i];
  return Math.min(current, steps[0]);
}

/** + and - zoom, 0 fits, wherever focus is inside the preview but in the
 *  page field, where 0 is a digit of the page number. */
export function zoomKeys(onZoom: (dir: 1 | -1 | 0) => void) {
  return (e: KeyboardEvent<HTMLElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
    const dir = e.key === '+' || e.key === '=' ? 1 : e.key === '-' ? -1 : e.key === '0' ? 0 : null;
    if (dir === null) return;
    e.preventDefault();
    onZoom(dir);
  };
}

/** `zoom` held to the ends of `steps`, or to `range` when given. */
export function clampZoom(zoom: number, steps: number[], range?: [number, number]): number {
  const [lo, hi] = range ?? [steps[0], steps[steps.length - 1]];
  return Math.min(Math.max(zoom, lo), hi);
}

/**
 * The zoom a Ctrl+wheel event asks for. A trackpad pinch arrives as a run of
 * them with small pixel deltas, and the scale follows the fingers at
 * exp(-deltaY / 100) an event, as in pdf.js; a mouse wheel's notch, in lines
 * or a large pixel delta, moves one step.
 */
export function wheelZoom(current: number, e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, steps: number[], range?: [number, number]): number {
  if (!e.deltaY) return current;
  if (e.deltaMode === 0 && Math.abs(e.deltaY) < 50) return clampZoom(current * Math.exp(-e.deltaY / 100), steps, range);
  return nextZoom(current, e.deltaY < 0 ? 1 : -1, steps);
}
