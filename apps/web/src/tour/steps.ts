import type { TourContext, TourPart } from './state';

/**
 * The tour's stops and every string it shows, in one place so a later i18n
 * pass can lift them. A text names a shortcut as a token ({palette},
 * {typeset}, {comment}, {jump}) that the card fills in from the person's own
 * keys; a list of git hosts is the {remotes} token. Sentences are never
 * pieced together from parts.
 */

/** One place a stop may point at: the first one on screen wins, and may say
 *  its own title and text (a phone points at the … menu instead). */
export interface TourTarget {
  testId: string;
  title?: string;
  text?: string;
  /** In the sidebar: the stop opens it on this tab, so what the text calls
   *  "here" is on screen, and puts the person's own tab back after. */
  tab?: string;
  /** In this pane of a phone: the stop shows it, and puts the person's own back after. */
  pane?: 'editor' | 'pdf';
}

export interface TourStop {
  id: string;
  part: TourPart;
  /** The tour content version that added the stop. */
  since: number;
  title: string;
  text: string;
  /** Where it points on a desktop or compact window; absent: not on one. */
  desktop?: (c: TourContext) => TourTarget[];
  /** Where it points on a phone; absent: not on a phone. */
  phone?: (c: TourContext) => TourTarget[];
  /** Whether this person, role and instance get the stop at all. */
  when?: (c: TourContext) => boolean;
  /** Shown to a guest on a share link (the guest version is these only). */
  guest?: boolean;
}

const one = (testId: string, more?: Omit<TourTarget, 'testId'>): TourTarget[] => [{ testId, ...more }];
const MEMORY = 'FINDINGS.md, DECISIONS.md, TASKS.md and RESULTS.md hold what the project established, what was decided and why, open work, and where each number came from. Connected assistants read them first.';

/** Whichever is on screen: the list may fill or empty while the tour runs. */
const projects = (c: TourContext): TourTarget[] => [
  {
    testId: 'projects-empty',
    title: 'Starting points',
    text: c.remotes?.length
      ? 'Start from a blank page or a template, import a ZIP from Overleaf, or clone from {remotes}.'
      : 'Start from a blank page or a template, or import a ZIP from Overleaf.',
  },
  { testId: 'shelf' },
];

const LEAVE_IN_MENU: TourTarget = { testId: 'toolbar-more', text: 'Leave the project from this menu when you are done. Show the tour again from here too.' };

export const STOPS: readonly TourStop[] = [
  // ---- Home ----
  {
    id: 'home-projects', part: 'home', since: 1,
    title: 'Projects',
    text: 'Each page here is the first page of a project. At the top, start a new one from a template or import a ZIP from Overleaf.',
    desktop: projects,
    phone: projects,
  },
  {
    id: 'home-commands', part: 'home', since: 1,
    title: 'Commands',
    text: 'Everything is a command: press {palette}, or this button, to open a project, start one or change the theme.',
    desktop: () => one('palette-open'),
    phone: (c) => [
      { testId: c.authEnabled ? 'account-menu' : 'home-more', title: 'The way back', text: 'Show the tour again from this menu, next to About & source.' },
    ],
  },

  // ---- Editor ----
  {
    id: 'files', part: 'editor', since: 1, guest: true,
    title: 'Files',
    text: 'The project’s files. The funnel at the top shows only your sources; turn it off to see every file, the PDF and images too.',
    desktop: (c) => one('tab-files', { tab: 'files', ...(c.memoryFiles?.length ? { title: 'Files and project memory', text: `The project’s files. ${MEMORY}` } : {}) }),
    phone: (c) => one('phone-files', {
      pane: 'editor',
      text: c.memoryFiles?.length
        ? `The files are behind the file name: tap it for the list. ${MEMORY}`
        : 'The files are behind the file name: tap it for the list, and tap a file to open it.',
    }),
  },
  {
    id: 'mode', part: 'editor', since: 1,
    title: 'Source and Visual',
    text: 'Source shows the LaTeX. Visual shows headings, math and citations as they will print. Both edit the same file.',
    when: (c) => !c.guest,
    desktop: () => one('mode-toggle'),
  },
  {
    id: 'typeset', part: 'editor', since: 1,
    title: 'Typeset',
    text: 'Press {typeset} to make the PDF. Errors are listed in Problems, under the text, and jump to their line. The arrow beside Typeset has Check before submission: it looks for hidden text, broken references and problems in the PDF.',
    when: (c) => !c.guest,
    desktop: () => [{ testId: 'typeset-split' }, { testId: 'typeset-button' }],
    phone: () => one('typeset-button', { text: 'Tap Typeset to make the PDF. Errors are listed in Problems, under the text, and jump to their line.' }),
  },
  {
    id: 'pdf', part: 'editor', since: 1, guest: true,
    title: 'PDF',
    text: 'Double-click a word in the PDF to jump to its source. {jump} jumps the other way.',
    // the text alone (a window under 840px, or by choice): where the PDF is switched on
    desktop: () => [
      { testId: 'preview' },
      { testId: 'pane-layout', text: 'Show the PDF from here. Double-click a word in the PDF to jump to its source. {jump} jumps the other way.' },
      { testId: 'toolbar-more', text: 'Choose “Editor and PDF” or “PDF only” in this menu to show the PDF. Double-click a word in the PDF to jump to its source. {jump} jumps the other way.' },
    ],
    phone: () => one('phone-switch', { title: 'Text and PDF', text: 'Switch between the text and the PDF here. Double-tap a word in the PDF to jump to its source.' }),
  },
  {
    id: 'comments', part: 'editor', since: 1, guest: true,
    title: 'Comments and suggestions',
    text: 'Select words in the text or the PDF and press {comment} to comment on them. Comments and suggested changes are listed in the Comments panel of the sidebar.',
    when: (c) => !!c.canComment,
    desktop: () => [{ testId: 'add-comment' }, { testId: 'tab-review', tab: 'review' }],
  },
  {
    id: 'references', part: 'editor', since: 1,
    title: 'Reference check',
    text: 'References inserts citations from your .bib file. Check references there flags entries that are missing, duplicated, or do not match a published record.',
    when: (c) => !!c.references && !c.guest,
    desktop: () => [{ testId: 'tab-plugin:references', tab: 'plugin:references' }, { testId: 'tab-more', tab: 'plugin:references', text: 'References, in this menu, inserts citations from your .bib file. Check references there flags entries that are missing, duplicated, or do not match a published record.' }],
  },
  {
    id: 'share', part: 'editor', since: 1,
    title: 'Share',
    text: 'See who else is in this project.',
    when: (c) => !c.guest,
    desktop: (c) => [{
      testId: 'share-project',
      text: !c.authEnabled
        ? 'Anyone who can reach this server can open this project. Copy its address here.'
        : c.canManageSharing
          ? 'Invite people by email, choose whether each can edit, review or view, and make links.'
          : undefined,
    }, { testId: 'toolbar-more', text: 'Share, in this menu, shows who can open this project and how to pass it on.' }],
  },
  {
    id: 'history', part: 'editor', since: 1,
    title: 'History',
    text: 'Every saved change is listed here. Open one to see what it changed.',
    when: (c) => !c.guest,
    // Undo is there only for someone who can edit; a viewer is shown an assistant's changes too, but has nothing to decide on them
    desktop: (c) => one('tab-history', {
      tab: 'history',
      title: c.assistant ? 'History and assistants' : undefined,
      text: c.assistant
        ? c.canEdit
          ? 'Every saved change is listed here. Open one to see what it changed, and undo it if you need to. Connect Claude or ChatGPT from Search: type “Connect”. What an assistant changes shows here, and you are asked to review it.'
          : 'Every saved change is listed here. Open one to see what it changed. Connect Claude or ChatGPT from Search: type “Connect”. What an assistant changes shows here, and you can look through it.'
        : c.canEdit ? 'Every saved change is listed here. Open one to see what it changed, and undo it if you need to.' : undefined,
    }),
  },
  {
    id: 'runner', part: 'editor', since: 1,
    title: 'Runner',
    text: 'Run a script or command on a copy of the project, and bring its figures and numbers back.',
    when: (c) => !!c.runner && !c.guest,
    desktop: () => one('tab-runner', { tab: 'runner' }),
  },
  {
    id: 'more', part: 'editor', since: 1,
    title: 'The … menu',
    text: 'Comments, Share, Check before submission and Settings are in this menu. Show the tour again from here.',
    when: (c) => !c.guest,
    phone: () => one('toolbar-more'),
  },
  {
    id: 'settings', part: 'editor', since: 1,
    title: 'Settings and the way back',
    text: 'Settings has the compiler, the main document and your preferences. Show the tour again from here, or from Search: type “tour”.',
    when: (c) => !c.guest,
    desktop: () => [{ testId: 'project-settings-open' }, { testId: 'toolbar-more', text: 'Share, Check before submission and Settings are in this menu. Show the tour again from here, or from Search: type “tour”.' }],
  },
  {
    id: 'leave', part: 'editor', since: 1, guest: true,
    title: 'Leave',
    text: 'Leave the project when you are done. Show the tour again from Search: type “tour”.',
    when: (c) => c.guest,
    desktop: () => [{ testId: 'guest-leave' }, LEAVE_IN_MENU],
    phone: () => [LEAVE_IN_MENU],
  },
];

export const TEXT = {
  offerTitle: 'Take a 2-minute tour',
  /** On Home the tour has two parts: this page now, the editor once a project opens. */
  offerText: 'Two short parts: this page now, and the editor when you open a project (typesetting, the PDF, comments, History). Skip it at any point.',
  offerTextPhone: 'Two short parts: this page now, and the editor when you open a project (your files, typesetting, the PDF). Skip it at any point.',
  /** Offered in a project, the tour is the editor part alone. */
  offerTextEditor: 'See where typesetting, the PDF, comments and History are. Skip it at any point.',
  /** For someone who may not comment. */
  offerTextView: 'See where typesetting, the PDF and History are. Skip it at any point.',
  offerStart: 'Start',
  offerDismiss: 'Not now',
  progress: '{n} of {total}',
  announce: 'Step {n} of {total}: {title}',
  next: 'Next',
  back: 'Back',
  skip: 'Skip tour',
  done: 'Done',
  homeEnd: 'The second part starts when you open a project.',
  paused: 'Tour hidden while you type. It comes back when you leave the text.',
} as const;

/** What the offer promises: only what this layout and role have a stop for. */
export function offerText(c: Pick<TourContext, 'layout' | 'canComment'>, part: TourPart): string {
  if (part === 'editor') return c.canComment ? TEXT.offerTextEditor : TEXT.offerTextView;
  return c.layout === 'phone' ? TEXT.offerTextPhone : TEXT.offerText;
}

/** The toast when the tour is hidden: where this layout shows it again. */
export function hiddenText(c: Pick<TourContext, 'layout' | 'authEnabled'>, part: TourPart): string {
  if (c.layout !== 'phone') return 'Tour hidden. Press {palette} and type “tour” to show it again.';
  return part === 'home' && c.authEnabled ? 'Tour hidden. Show it again from your account menu.' : 'Tour hidden. Show it again from the … menu.';
}

/** `text` with each {token} replaced; a token without a value stays as it is. */
export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (all, k: string) => values[k] ?? all);
}

/** "GitHub", "GitHub or GitLab", "GitHub, GitLab or Gitea". */
export function orList(items: string[]): string {
  return items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}
