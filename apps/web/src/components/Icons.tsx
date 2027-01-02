/** Aldine icon set — inline SVG, 1.5px stroke, currentColor. Native-feel replacements for emoji. */
import { SVGProps } from 'react';

/** Two sizes: 'm' (16px, the native 16-unit grid, 1.5 stroke) for icon
 *  buttons, the tree, menus and tabs; 's' (12px, 1.25 stroke) for chevrons,
 *  chips, badges and inline status. The stroke is set for the size drawn, so a
 *  16-unit glyph at 12px keeps its weight. width/height are for display glyphs
 *  (an empty state, a placeholder page) only. */
export type IconSize = 's' | 'm';
export type IconProps = SVGProps<SVGSVGElement> & { size?: IconSize };

const PX: Record<IconSize, number> = { s: 12, m: 16 };
const STROKE: Record<IconSize, number> = { s: 1.25, m: 1.5 };

const base = ({ size, ...props }: IconProps, own: { size?: IconSize; grid?: number; filled?: boolean } = {}): SVGProps<SVGSVGElement> => {
  const s = size ?? own.size ?? 'm';
  const grid = own.grid ?? 16;
  return {
    width: PX[s],
    height: PX[s],
    viewBox: `0 0 ${grid} ${grid}`,
    fill: own.filled ? 'currentColor' : 'none',
    stroke: own.filled ? undefined : 'currentColor',
    strokeWidth: own.filled ? undefined : Math.round((STROKE[s] * grid / PX[s]) * 1000) / 1000,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  };
};

export const IconDoc = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 1.75h5.5L13 5.25v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
    <path d="M9.5 1.75v3.5H13" />
    <path d="M5.5 8.5h5M5.5 11h5" />
  </svg>
);

export const IconBook = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 2.75A1.25 1.25 0 0 1 3.75 1.5H13a.5.5 0 0 1 .5.5v11a.5.5 0 0 1-.5.5H3.75a1.25 1.25 0 0 1-1.25-1.25V2.75Z" />
    <path d="M2.5 11.5c0-.69.56-1.25 1.25-1.25H13.5" />
    <path d="M5.5 4.5h5" />
  </svg>
);

export const IconStar = (p: IconProps) => (
  <svg {...base(p, { filled: true })}>
    <path d="M8 1.6l1.9 3.9 4.3.6-3.1 3 0.7 4.3L8 11.4l-3.8 2 .7-4.3-3.1-3 4.3-.6L8 1.6Z" />
  </svg>
);

export const IconImage = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
    <circle cx="5.5" cy="6" r="1.1" fill="currentColor" strokeWidth={0} />
    <path d="M2.5 11.5 6 8l3 3 2-2 2.5 2.5" />
  </svg>
);

export const IconFile = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 1.75h5.5L13 5.25v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
    <path d="M9.5 1.75v3.5H13" />
  </svg>
);

export const IconSearch = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="7" cy="7" r="4.5" />
    <path d="m10.5 10.5 3.25 3.25" />
  </svg>
);

/** The command key: the palette's door. */
export const IconCommand = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M10 4v8a2 2 0 1 0 2-2H4a2 2 0 1 0 2 2V4a2 2 0 1 0-2 2h8a2 2 0 1 0-2-2Z" />
  </svg>
);

export const IconChevronLeft = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M10 2.5 4.8 8 10 13.5" />
  </svg>
);

/** An arrow back to the margin: from the PDF to the source beside it. */
export const IconToSource = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.75 3.5v9" />
    <path d="M13.25 8H5.5" />
    <path d="M8.75 4.75 5.5 8l3.25 3.25" />
  </svg>
);

/** The pair of IconToSource: from the line in the source to its place in the PDF. */
export const IconToPdf = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M13.25 3.5v9" />
    <path d="M2.75 8h7.75" />
    <path d="M7.25 4.75 10.5 8l-3.25 3.25" />
  </svg>
);

export const IconChevronRight = (p: IconProps) => (
  <svg {...base(p, { size: 's', grid: 12 })}>
    <path d="M4.75 2.5 8.25 6l-3.5 3.5" />
  </svg>
);

/** A window with its side panel: the sidebar's own show/hide control. */
export const IconSidebar = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <path d="M6.5 3v10" />
  </svg>
);

export const IconLink = (p: IconProps) => (
  <svg {...base(p, { size: 's' })}>
    <path d="M6.5 9.5 9.5 6.5" />
    <path d="M7.5 4 9 2.5a2.47 2.47 0 0 1 3.5 3.5L11 7.5" />
    <path d="M5 8.5 3.5 10A2.47 2.47 0 0 0 7 13.5L8.5 12" />
  </svg>
);

/** Spark/asterisk glyph — the agent avatar (an initial would collide with human names). */
export const IconSpark = (p: IconProps) => (
  <svg {...base(p, { size: 's' })}>
    <path d="M8 1.5v13" />
    <path d="M2.4 4.75l11.2 6.5" />
    <path d="M13.6 4.75l-11.2 6.5" />
  </svg>
);

/** Text in, text out: a search row's "Replace this match". */
export const IconReplace = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 5.5h9l-2.5-2.5" />
    <path d="M13.5 10.5h-9l2.5 2.5" />
  </svg>
);

/** A clock whose rim turns back: History, the earlier versions. */
export const IconFiles = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5.5 1.75H10L13 4.75v6.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1v-8.5a1 1 0 0 1 1-1Z" />
    <path d="M10 1.75v3h3" />
    <path d="M4.5 4.25H3.5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1H9a1 1 0 0 0 1-1v-1" />
  </svg>
);

export const IconQuote = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 9.5c0-3 1.25-5 3.5-6" />
    <path d="M2.5 9.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0Z" />
    <path d="M9 9.5c0-3 1.25-5 3.5-6" />
    <path d="M9 9.5a1.75 1.75 0 1 0 3.5 0 1.75 1.75 0 1 0-3.5 0Z" />
  </svg>
);

export const IconComment = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.25 3.25a1 1 0 0 1 1-1h9.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H7l-3 2.5v-2.5h-.75a1 1 0 0 1-1-1v-6.5Z" />
  </svg>
);

export const IconHistory = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.75 8a5.25 5.25 0 1 0 1.54-3.71" />
    <path d="M2.5 2.25v2.5H5" />
    <path d="M8 5.25V8l1.9 1.4" />
  </svg>
);

/** The runner: a play triangle in a box. */
export const IconPlay = (p: IconProps) => (
  <svg {...base(p, { filled: true })}>
    <path d="M4.5 2.9v10.2a.6.6 0 0 0 .9.5l8.3-5.1a.6.6 0 0 0 0-1L5.4 2.4a.6.6 0 0 0-.9.5Z" />
  </svg>
);

export const IconPause = (p: IconProps) => (
  <svg {...base(p, { filled: true })}>
    <rect x="3.75" y="2.75" width="3" height="10.5" rx="0.75" />
    <rect x="9.25" y="2.75" width="3" height="10.5" rx="0.75" />
  </svg>
);

export const IconRun = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.5" />
    <path d="M6.5 5.75v4.5L10.25 8Z" />
  </svg>
);

/** A bookmark: a version someone named. */
export const IconBookmark = (p: IconProps) => (
  <svg {...base(p, { size: 's' })}>
    <path d="M4.5 2h7v12L8 11.25 4.5 14Z" />
  </svg>
);

/** A circular arrow: run the same thing again. */
export const IconRefresh = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M13 8a5 5 0 1 1-1.46-3.54" />
    <path d="M13 2.5v3h-3" />
  </svg>
);

export const IconX = (p: IconProps) => (
  <svg {...base(p, { size: 's', grid: 12 })}>
    <path d="M3 3l6 6M9 3 3 9" />
  </svg>
);

export const IconCheck = (p: IconProps) => (
  <svg {...base(p, { size: 's', grid: 12 })}>
    <path d="M2.5 6.25 5 8.75l4.5-5.5" />
  </svg>
);

/** Send a reply: an arrow up, as messages apps draw it. */
export const IconSend = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 13V3M3.75 7.25 8 3l4.25 4.25" />
  </svg>
);

export const IconGrid = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
    <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
    <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
  </svg>
);

export const IconPlus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 3v10M3 8h10" />
  </svg>
);

export const IconMinus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 8h10" />
  </svg>
);

/** A page with an exclamation mark: a typeset that stopped. */
export const IconFileAlert = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 1.75h5.5L13 5.25v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
    <path d="M9.5 1.75v3.5H13" />
    <path d="M8 7.25v2.5M8 11.9v.1" />
  </svg>
);

/** A page with a plus: make a new file. */
export const IconFilePlus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 1.75h5.5L13 5.25v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
    <path d="M9.5 1.75v3.5H13" />
    <path d="M8 7.25v4.5M5.75 9.5h4.5" />
  </svg>
);

/** A folder, outlined like the files beside it. */
export const IconFolder = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.5l1.5 1.5h5.5c.83 0 1.5.67 1.5 1.5v6c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5v-7.5Z" />
  </svg>
);

/** A folder with a plus: make a new folder. */
export const IconFolderPlus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.5l1.5 1.5h5.5c.83 0 1.5.67 1.5 1.5v6c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5v-7.5Z" />
    <path d="M8 6.75v4M6 8.75h4" />
  </svg>
);

/** An arrow up out of a tray: upload. */
export const IconUpload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 10.25V2.5M4.75 5.75 8 2.5l3.25 3.25" />
    <path d="M2.5 10v2.25c0 .69.56 1.25 1.25 1.25h8.5c.69 0 1.25-.56 1.25-1.25V10" />
  </svg>
);

/** An arrow down into a tray: download. */
export const IconDownload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 2.5v7.75M4.75 7 8 10.25 11.25 7" />
    <path d="M2.5 10v2.25c0 .69.56 1.25 1.25 1.25h8.5c.69 0 1.25-.56 1.25-1.25V10" />
  </svg>
);

/** A folder with an arrow up out of it: upload a folder. */
export const IconFolderUpload = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M1.75 4.25c0-.83.67-1.5 1.5-1.5h2.5l1.5 1.5h5.5c.83 0 1.5.67 1.5 1.5v6c0 .83-.67 1.5-1.5 1.5H3.25c-.83 0-1.5-.67-1.5-1.5v-7.5Z" />
    <path d="M8 11.25v-4.5M6 8.75l2-2 2 2" />
  </svg>
);

/** A funnel: show only some of the list. */
export const IconFilter = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.25 3h11.5l-4.5 5.25v4.25l-2.5 1.25v-5.5L2.25 3Z" />
  </svg>
);

/** "More actions": three dots, filled so they read at the small size too. */
export const IconEllipsis = (p: IconProps) => (
  <svg {...base(p, { filled: true })}>
    <circle cx="3.25" cy="8" r="1.3" />
    <circle cx="8" cy="8" r="1.3" />
    <circle cx="12.75" cy="8" r="1.3" />
  </svg>
);

export const IconPeople = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="6" cy="5.25" r="2.25" />
    <path d="M1.75 13.5c0-2.35 1.9-4 4.25-4s4.25 1.65 4.25 4" />
    <path d="M10.5 3.25a2 2 0 0 1 0 4" />
    <path d="M12 9.75c1.35.45 2.25 1.75 2.25 3.5" />
  </svg>
);

export const IconTrash = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 4h11" />
    <path d="M6 4V2.75h4V4" />
    <path d="M3.75 4l.7 8.6a1.25 1.25 0 0 0 1.25 1.15h4.6a1.25 1.25 0 0 0 1.25-1.15L12.25 4" />
    <path d="M6.75 6.75v4.25M9.25 6.75v4.25" />
  </svg>
);

/** A page with an arrow down: download a document (the PDF). */
export const IconFileDown = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 1.75h5.5L13 5.25v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
    <path d="M9.5 1.75v3.5H13" />
    <path d="M8 7v4.75M6 9.75l2 2 2-2" />
  </svg>
);

/** A pencil: rename. */
export const IconPencil = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M10.75 2.75a1.77 1.77 0 0 1 2.5 2.5L5.5 13 2.5 13.5 3 10.5l7.75-7.75Z" />
    <path d="M9.5 4l2.5 2.5" />
  </svg>
);

/** Two overlapping pages: duplicate, make a copy. */
export const IconCopy = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.5" />
    <path d="M10.75 5.25V3.75a1.5 1.5 0 0 0-1.5-1.5h-5.5a1.5 1.5 0 0 0-1.5 1.5v5.5a1.5 1.5 0 0 0 1.5 1.5h1.5" />
  </svg>
);

/** A person with a plus: share, invite. */
export const IconPersonPlus = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="6.25" cy="5.25" r="2.5" />
    <path d="M1.75 13.75c0-2.5 2-4.25 4.5-4.25s4.5 1.75 4.5 4.25" />
    <path d="M12.75 4.5v4M10.75 6.5h4" />
  </svg>
);

/** An arrow back to who asked: the answers to a review. */
export const IconReply = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6.25 3.25 2.5 7l3.75 3.75" />
    <path d="M2.75 7h6.5a4.25 4.25 0 0 1 4.25 4.25v1.5" />
  </svg>
);

/** A luggage tag: a project's own tags. */
export const IconTag = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.25 3.25v3.6c0 .4.16.78.44 1.06l5.6 5.6a1.5 1.5 0 0 0 2.12 0l3.03-3.03a1.5 1.5 0 0 0 0-2.12l-5.6-5.6a1.5 1.5 0 0 0-1.06-.44h-3.53a1 1 0 0 0-1 .93Z" />
    <circle cx="5.25" cy="5.25" r="1" />
  </svg>
);

/** A box with a lid: archive. */
export const IconArchive = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.75" y="2.75" width="12.5" height="3" rx="1" />
    <path d="M2.75 5.75v6.5c0 .83.67 1.5 1.5 1.5h7.5c.83 0 1.5-.67 1.5-1.5v-6.5" />
    <path d="M6.5 8.75h3" />
  </svg>
);

/** An arrow out of a box: open elsewhere (a new tab). */
export const IconExternal = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M7 3.25H4.25c-.83 0-1.5.67-1.5 1.5v7c0 .83.67 1.5 1.5 1.5h7c.83 0 1.5-.67 1.5-1.5V9" />
    <path d="M9.5 2.75h3.75V6.5M13.25 2.75 7.75 8.25" />
  </svg>
);

/** A gear: settings. */
export const IconGear = (p: IconProps) => (
  <svg {...base(p)}>
    {/* a cog with eight teeth: read as settings at 16px, where spokes read as a sun */}
    <path d="M12.68 6.24 14.38 6.3 14.38 9.7 12.68 9.76 12.55 10.06 13.71 11.31 11.31 13.71 10.06 12.55 9.76 12.68 9.7 14.38 6.3 14.38 6.24 12.68 5.94 12.55 4.69 13.71 2.29 11.31 3.45 10.06 3.32 9.76 1.62 9.7 1.62 6.3 3.32 6.24 3.45 5.94 2.29 4.69 4.69 2.29 5.94 3.45 6.24 3.32 6.3 1.62 9.7 1.62 9.76 3.32 10.06 3.45 11.31 2.29 13.71 4.69 12.55 5.94Z" />
    <circle cx="8" cy="8" r="2" />
  </svg>
);

/** An i in a circle: about. */
export const IconInfo = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7.25v4" />
    <path d="M8 4.75v.01" />
  </svg>
);

/** A question mark in a circle: help. */
export const IconHelp = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="6.25" />
    <path d="M6.25 6.25a1.75 1.75 0 1 1 2.5 1.6c-.5.25-.75.6-.75 1.15v.25" />
    <path d="M8 11.25v.01" />
  </svg>
);

/** A shield: server administration. */
export const IconShield = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 1.75 2.75 3.75v4c0 3.1 2.2 5.3 5.25 6.5 3.05-1.2 5.25-3.4 5.25-6.5v-4L8 1.75Z" />
  </svg>
);

/** An arrow leaving a door: sign out. */
export const IconSignOut = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6.5 13.25H3.75c-.83 0-1.5-.67-1.5-1.5v-7.5c0-.83.67-1.5 1.5-1.5H6.5" />
    <path d="M10.5 5 13.5 8l-3 3M13.5 8H6.25" />
  </svg>
);

/** A git branch: a line that forks off and keeps going. */
export const IconBranch = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="4.5" cy="3.5" r="1.5" />
    <circle cx="4.5" cy="12.5" r="1.5" />
    <circle cx="11.5" cy="4.5" r="1.5" />
    <path d="M4.5 5v6" />
    <path d="M11.5 6c0 2.4-1.6 3.5-3.75 3.5H6.5c-1.1 0-2 .7-2 1.5" />
  </svg>
);

/** Merge: a branch's line curving back into the one it left. */
export const IconMerge = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="4.5" cy="3.5" r="1.5" />
    <circle cx="11.5" cy="11.5" r="1.5" />
    <path d="M4.5 5v8.5" />
    <path d="M11.5 10c0-2.9-2.2-4.5-5-4.5H4.5" />
  </svg>
);

/** Bold: a heavy B drawn on the 16-unit grid. */
export const IconBold = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.75 2.75h4a2.6 2.6 0 0 1 0 5.2h-4ZM4.75 7.95h4.75a2.65 2.65 0 0 1 0 5.3H4.75Z" strokeWidth="1.9" />
  </svg>
);

/** Italic: a slanted stem between two serifs. */
export const IconItalic = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M7 2.75h5M4 13.25h5M9.6 2.75 6.4 13.25" />
  </svg>
);

/** Bulleted list: three dots, three lines. */
export const IconListBullet = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6.25 4h7.25M6.25 8h7.25M6.25 12h7.25" />
    <circle cx="3" cy="4" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="3" cy="8" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="3" cy="12" r="0.9" fill="currentColor" stroke="none" />
  </svg>
);

export const IconChevronDown = (p: IconProps) => (
  <svg {...base(p, { size: 's', grid: 12 })}>
    <path d="M2.5 4.25 6 7.75l3.5-3.5" />
  </svg>
);

export const IconChevronUp = (p: IconProps) => (
  <svg {...base(p, { size: 's', grid: 12 })}>
    <path d="M2.5 7.75 6 4.25l3.5 3.5" />
  </svg>
);

export const IconSun = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="8" cy="8" r="2.75" />
    <path d="M8 1.25v1.5M8 13.25v1.5M1.25 8h1.5M13.25 8h1.5M3.23 3.23l1.06 1.06M11.71 11.71l1.06 1.06M3.23 12.77l1.06-1.06M11.71 4.29l1.06-1.06" />
  </svg>
);

export const IconMoon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M13.25 9.6A5.5 5.5 0 1 1 6.4 2.75a4.5 4.5 0 0 0 6.85 6.85Z" />
  </svg>
);

/** A display: the appearance that follows the operating system. */
export const IconMonitor = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.75" y="2.5" width="12.5" height="8.5" rx="1.5" />
    <path d="M5.5 13.75h5M8 11v2.75" />
  </svg>
);

/** The editor's layouts: the code alone, code and PDF side by side, the PDF alone. */
export const IconLayoutEditor = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 4.5 2.75 8 6 11.5M10 4.5 13.25 8 10 11.5" />
  </svg>
);

export const IconLayoutBoth = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
    <path d="M8 2.75v10.5M4 6h2M4 8.5h2M10 6h2M10 8.5h2" />
  </svg>
);

export const IconLayoutPdf = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 1.75h5.5L13 5.25v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10.5a1 1 0 0 1 1-1Z" />
    <path d="M9.5 1.75v3.5H13M5.5 8.5h5M5.5 11h3" />
  </svg>
);

/** Icon for a file path. */
export function fileIcon(path: string, isRoot: boolean) {
  if (isRoot) return <IconStar style={{ color: 'var(--warn-text)' }} />;
  if (path.endsWith('.tex')) return <IconDoc />;
  if (path.endsWith('.bib')) return <IconBook />;
  if (/\.(png|jpe?g|gif|svg|webp|pdf)$/i.test(path)) return <IconImage />;
  return <IconFile />;
}
