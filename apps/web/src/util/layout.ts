import { safeStorage } from './safeStorage';

/** What the editor page shows beside the sidebar: the code, the PDF, or both side by side. */
export type Layout = 'editor' | 'both' | 'pdf';

/** The layout last chosen with the toggle or the palette; unset, the window's width decides. */
export const LAYOUT = 'aldine.layout';

/** Narrower than this a window opens on the editor alone: side by side, the code gets about 20 characters a line. 840 so an upright iPad (810–834) opens on the editor. */
export const BOTH_MIN_WIDTH = 840;

/** Up to here the toolbar keeps its secondary buttons in the … menu (app.css has the same width). */
export const COMPACT_MAX_WIDTH = 900;

/** The one pane a phone shows. */
export type PhonePane = 'editor' | 'pdf';

/** The pane last chosen on a phone. */
export const PHONE_PANE = 'aldine.phonePane';

/** At and below this width the editor switches to its phone layout. */
export const PHONE_MAX_WIDTH = 640;

export const LAYOUTS: ReadonlyArray<{ id: Layout; label: string; title: string }> = [
  { id: 'editor', label: 'Editor', title: 'Show the editor only' },
  { id: 'both', label: 'Both', title: 'Show the editor and the PDF side by side' },
  { id: 'pdf', label: 'PDF', title: 'Show the PDF only' },
];

export function readLayout(): Layout | null {
  const v = safeStorage.get(LAYOUT);
  return v === 'editor' || v === 'both' || v === 'pdf' ? v : null;
}

export function rememberLayout(layout: Layout): void {
  safeStorage.set(LAYOUT, layout);
}

/** The layout on screen: the one chosen, or the editor alone in a narrow window and both otherwise. */
export function shownLayout(chosen: Layout | null, width: number): Layout {
  return chosen ?? (width < BOTH_MIN_WIDTH ? 'editor' : 'both');
}

/**
 * The layout a jump into the hidden pane switches to (Jump to PDF from the
 * editor alone, a double-click in the PDF alone): both panes, so the place
 * jumped from stays on screen. A pane already showing needs no switch.
 */
export function revealLayout(shown: Layout, want: 'editor' | 'pdf'): Layout {
  return shown === 'both' || shown === want ? shown : 'both';
}

export function readPhonePane(): PhonePane | null {
  const v = safeStorage.get(PHONE_PANE);
  return v === 'editor' || v === 'pdf' ? v : null;
}

export function rememberPhonePane(pane: PhonePane): void {
  safeStorage.set(PHONE_PANE, pane);
}

/**
 * What a project opens on, for a wide window (`layout`, null: by its width)
 * and for a phone (`pane`). What the person chose before counts. Without a
 * choice, someone who cannot edit (`reader`) starts on the PDF. They never
 * start on a PDF pane with nothing in it, and on a phone nobody does. A link to a place in the text shows the text;
 * one to a comment shows it beside the card where there is room, and on a
 * phone the card covers either pane.
 */
export function startPanes({ reader, pdf, link, layout, pane }: {
  reader: boolean; pdf: boolean; link: 'text' | 'comment' | null; layout: Layout | null; pane: PhonePane | null;
}): { layout: Layout | null; pane: PhonePane } {
  if (link === 'text') return { layout: layout && revealLayout(layout, 'editor'), pane: 'editor' };
  if (!reader) return { layout, pane: pdf ? pane ?? 'editor' : 'editor' };
  if (!pdf) return { layout: layout === 'pdf' ? null : layout, pane: 'editor' };
  return { layout: layout ?? (link === 'comment' ? null : 'pdf'), pane: pane ?? 'pdf' };
}
