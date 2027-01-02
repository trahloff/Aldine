import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { type LeftPlace, api, type SinceVisit, type SinceComment, ApiError, lastShown, CompileResult, ImportedProject, ProjectDetail, TreeEntry, Comment, type DecisionChoice, type DecisionDraft, ReplaceResult, SearchMatch, localUser, accountIdentity, onSignedOut, setLocalName, type AuthUser, type Whereabouts } from '../api';
import { normalizeDeepLinkPath, resolveDeepLinkFile } from '../util/deepLink';
import { lastInputWasPointer } from '../util/modality';
import { useToast, useToastDismiss } from '../components/Toast';
import { useDialogs } from '../components/Dialogs';
import { useAuth } from '../components/Auth';
import ShareModal from '../components/ShareModal';
import { downloadEntries, offersSubmission, startDownload, useOutputFiles } from '../components/DownloadMenu';
import ProjectUnavailable, { type ProjectLoadError } from '../components/ProjectUnavailable';
import { forgetProjectResume } from '../util/projectResume';
import About from '../components/About';
import FileTree from '../components/FileTree';
import { KEEP_FILE, ignoredNotice, within } from '../util/fileTree';
import CodePane, { CodePaneHandle, type DocEndReason, EditorMode, type LineTarget, type AgentWaitNotice } from '../components/CodePane';
import type { SuggestionAction } from '../editor/commentTips';
import type { Diagnostic } from '../editor/diagnostics';
import type { FormatState } from '../editor/visual/commands';
import { setVisualEngine, setVisualFiles } from '../editor/visual/context';
import { abandonDoc, closeParkedDocs, followDoc, forgetUnsent, hasUnsentDocs, perhapsSaved, serverHasFileOf, setDocAccount, shownDoc, unsavedTexts } from '../editor/docCache';
import { goneSentence, movedSentence, whereIs } from '../editor/movedFiles';
import { dialogIsOpen } from '../util/dialogs';
import { download, useUnsentDocs } from '../editor/unsentDocs';
import PdfPane, { PdfPaneHandle, type PdfFit, type PdfSelection } from '../components/PdfPane';
import FilePreview from '../components/FilePreview';
import { nextZoom, PDF_ZOOM_RANGE, PDF_ZOOM_STEPS, previewKind, unsavedEditsFile, zoomKeys } from '../util/filePreview';
import PdfPageNav from '../components/PdfPageNav';
import { createPdfPagesStore } from '../util/pdfPages';
import { useProjectPeople } from '../util/projectPeople';
import { findPassage, placePassage, type Placed, type Spot } from '../util/pdfPassage';
import BranchMenu from '../components/BranchMenu';
import HistoryPanel from '../components/HistoryPanel';
import ReviewPanel, { LOST, partOnScreen } from '../components/ReviewPanel';
import SearchPanel, { SearchFocus } from '../components/SearchPanel';
import RunnerPanel, { RUNNER_FLAG } from '../components/RunnerPanel';
import LiveStatus from '../live/LiveStatus';
import { LIVE_FLAG, livePagesOn, useLivePages } from '../live/useLivePages';
import { JOIN_FLAG } from '../editor/visual/structure';
import Presence, { PresenceUser } from '../components/Presence';
import FileTabs, { TabLabel } from '../components/FileTabs';
import { PluginHost, PluginPanel, type PluginErrorsAction, type PluginCommand, type PluginConfirm } from '../plugins/host';
import { adviceFor, dropsCharacters, offersUnicodeEngine, STOPPED } from '../editor/errorHints';
import { pdfNote } from '../util/pdfNote';
import { unicodeFontPlan, type UnicodeFontPlan } from '../editor/unicodeFont';
import { IconHelp, IconReply, IconBranch, IconChevronDown, IconChevronLeft, IconChevronRight, IconComment, IconFile, IconPersonPlus, IconDownload, IconEllipsis, IconGear, IconMoon, IconFiles, IconBook, IconHistory, IconQuote, IconRun, IconSpark, IconLayoutBoth, IconLayoutEditor, IconLayoutPdf, IconSearch, IconSidebar, IconToSource, IconToPdf, IconMinus, IconPlus, IconRefresh, IconReplace, IconCopy, IconPeople, IconShield, IconInfo, IconPencil, IconBookmark, IconUpload, IconFolderPlus, IconFilePlus, IconFolderUpload, IconTrash, IconSignOut } from '../components/Icons';
import CommandPalette, { Command, PaletteTrigger } from '../components/CommandPalette';
import ConnectClaudeModal from '../components/ClaudeConnect';
import { invalidateBibCache, invalidateLabelCache } from '../editor/latexExtras';
import { useCommentSignal } from '../editor/commentSignal';
import type { CommentPlaces } from '../editor/commentsEffect';
import { accepts, type AcceptStep, type Direction } from '../editor/acceptSteps';
import type { Anchor } from '../util/anchors';
import { editorIn, presenceRows, type PresenceRow } from '../util/presence';
import { loadTabs, saveTabs, withTab, closeTab as closeTabIn, renameTabs } from '../util/openTabs';
import { useBranchSignal, type BranchPeer, type BranchSignalHandle, type BranchAgent } from '../editor/branchSignal';
import { autoTypesetDelay, mayShowOnOpen, shouldAdoptRun, AGENT_RUN_WATCHDOG_MS, FULL_AFTER_DRAFT_MS, cancelsArmedTypeset, type TypesetSource } from '../editor/autoTypeset';
import RemoteSync from '../components/RemoteSync';
import RemotePublish from '../components/RemotePublish';
import { SinceDialog, SinceLine } from '../components/SinceVisit';
import { useSinceVisit } from '../editor/useSinceVisit';
import { hasNews, placeInText } from '../util/sinceVisit';
import { findLeft, isWholeFile, places } from '../util/revertLeft';
import { useReverts, type RevertJob } from '../editor/useReverts';
import RevertLeftDialog from '../components/RevertLeftDialog';
import RemotePendingBanner from '../components/RemotePendingBanner';
import { isRemoteProviderId, remoteDescriptor, type RemoteProviderId } from '../remotes';
import CommentComposer, { type CommentDraft } from '../components/CommentComposer';
import DecisionComposer from '../components/DecisionComposer';
import { isOpenDecision, waitsOn } from '../util/decisions';
import Modal from '../components/Modal';
import Switch from '../components/Switch';
import Segmented from '../components/Segmented';
import { tip, tipIfCut } from '../components/Tooltip';
import DiffView from '../components/DiffView';
import { filesInPatch } from '../util/patch';
import { replyDraft } from '../util/replyDrafts';
import { readSeen, markPrompted, markAcknowledged } from '../util/agentSeen';
import { mergeAgentBatches, revertSummary, agentName, type AgentBatch, peopleToo } from '../util/agentReview';
import { askWaitingCommit } from '../util/waitingCommit';
import { useAgentUnseen } from '../editor/agentUnseen';
import type { AgentTreeMark, ChangeTreeMark } from '../components/FileTree';
import FormatToolbar from '../components/FormatToolbar';
import Splitter from '../components/Splitter';
import { PluginPanelFrame } from '../components/Panel';
import { useAppearance } from '../theme';
import { appearanceCommands } from '../components/Appearance';
import { useDocumentTitle } from '../util/documentTitle';
import { FORMAT_DOCUMENT_KEYS, matchesChord, NEXT_PANE, NEXT_PROBLEM, PREVIOUS_PANE, PREVIOUS_PROBLEM, chordFor, formatChord, isFindKey, sameChord, isTypesetEnter, matchesShortcut, TYPESET_ENTER, useShortcutLabel } from '../util/shortcuts';
import { shortcut } from '../platform';
import { MenuButton, type MenuEntry } from '../components/Menu';
import ProjectSettings from '../components/ProjectSettings';
import AccountSettings from '../components/AccountSettings';
import { ENGINES } from '../util/engines';
import { loadIgnored, saveIgnored, warningKey } from '../util/warnings';
import { safeSession, safeStorage } from '../util/safeStorage';
import { HOME_OPENED_KEY, HOME_RETURN_KEY, homeReturn } from '../util/homeList';
import { lastOpenFile, rememberOpenFile } from '../util/openFile';
import { otherTargets, rememberPreviewDocument, storedPreviewDocument } from '../util/previewDocument';
import SyncStatus from '../components/SyncStatus';
import type { SyncState } from '../editor/syncStatus';
import { hasAtRiskDocs, hasUnstoredDocs, useAtRiskDocs, useUnstoredDocs } from '../editor/stored';
import { documentTitle } from '../util/documentTitle';
import { useLeaveGuard } from '../editor/leaveGuard';
import { errorsFoldAfter, fileLabel, NO_ERRORS, projectFileFor, runErrorKeys, strongerTrigger, toggleErrors, type ErrorsFold, type TypesetTrigger } from '../util/problems';
import ActionSheet from '../components/ActionSheet';
import Outline from '../components/Outline';
import MemoryWarnings, { hasLintWarnings } from '../components/MemoryWarnings';
import PresubmissionPanel from '../components/PresubmissionPanel';
import { isLetter, isLineLabel, lettersPoints, parseLetter, placeOf } from '../revision/letter';
import { hasLineNumbers, NOT_HERE, readAs, TWICE, referHere, type Refer } from '../revision/refer';
import RevisionPanel, { hasRevision } from '../components/RevisionPanel';
import ChangesPdfDialog from '../components/ChangesPdfDialog';
import TourHost from '../tour/TourHost';
import { useDialogOpen } from '../util/dialogs';
import { startTour, type TourActions } from '../tour/state';
import type { OutlineEntry } from '../editor/visual/outline';
import { mainDocuments, relativePath, setCompletionFiles } from '../editor/completions';
import { asPng, droppedImagePath, freePath, KEPT_TYPES, labelsIn, lacksGraphicx, pastedImagePath, placeSnippet, uniqueLabel, figureLabel } from '../editor/pasteImage';
import PasteImageDialog from '../components/PasteImageDialog';
import SubmissionDialog from '../components/SubmissionDialog';
import AccessibleDialog, { LatestAccessibleDialog } from '../components/AccessibleDialog';
import { ACCESSIBLE_FLAG, ACCESSIBLE_NO_TEX, accessibleOn, offersAccessible } from '../access/report';
import { lineNow, type TextChange } from '../access/describe';
import { toBase64 } from '../util/upload';
import { SPELLCHECK, SPELLCHECK_LANG, spellLangKnown } from '../editor/spellcheck';
import { BOTH_MIN_WIDTH, COMPACT_MAX_WIDTH, LAYOUTS, readLayout, readPhonePane, rememberLayout, rememberPhonePane, revealLayout, shownLayout, startPanes, type Layout, type PhonePane } from '../util/layout';
import { OPEN_BRANCH_MENU } from '../util/usePopover';

const RevisionDialog = lazy(() => import('../components/RevisionDialog'));

type CompileStatus = 'idle' | 'compiling' | 'ok' | 'error';
/** `outdated`: the branch's last run, shown on open until a typeset brings
 *  it up to date. `requestError`: the typeset request itself failed, so
 *  `result` is that of an earlier run whose PDF stays, or null. */
type CompileState = { status: CompileStatus; result: CompileResult | null; wallMs?: number; startedAt?: number; trigger?: TypesetTrigger; outdated?: boolean | 'numbers'; requestError?: string };
/** A typeset this long gets a Stop button; a quicker one would only flash it. */
const STOP_AFTER_MS = 1000;
/** A thread in front of the person for this long is read. */
const READ_MS = 1000;
const [ZOOM_MIN, ZOOM_MAX] = PDF_ZOOM_RANGE;
/** Why the jumps, the zoom (buttons, keys, the phone's menu) and Download do
 *  nothing yet: their tooltip, and the one note a press gets. */
const NO_PDF = 'There is no PDF yet: typeset first';
/** Why Typeset does nothing in a project without a .tex file. */
const NO_TEX = 'Nothing to typeset: create a .tex file first';
/** One key, so pressing several of them shows the note once. */
const NO_PDF_TOAST = { key: 'no-pdf' };
/** The notice whose Undo takes an accepted suggestion back; one at a time. */
const ACCEPT_UNDO = 'accept-undo';
const ACCEPT_BUSY = 'accept-busy';
/** What is said when a suggestion was accepted or a tracked change settled, and when that is taken back (`where`: in which other file). */
const SETTLED = {
  accept: {
    done: 'Suggestion applied', stays: 'It was not undone, because you typed after that.', back: (where: string) => `Suggestion${where} undone.`, open: 'It is open again.', notAgain: 'It was not applied again, because you typed after that.',
    undo: 'Undo', failed: 'Could not accept the suggestion', noAnswer: 'No answer from the server. The suggestion may still have been applied: look at the text before you accept it again.',
    noWay: 'This suggestion cannot be undone here. Nothing was changed: edit the text by hand.', notBack: 'Could not undo the suggestion', gone: 'The suggestion was changed or deleted since, so it was not applied again.',
  },
  undo: {
    done: 'Change undone', stays: 'It was not put back, because you typed after that.', back: (where: string) => `Change${where} put back.`, open: 'It is open again.', notAgain: 'It was not undone again, because you typed after that.',
    undo: 'Put back', failed: 'Could not undo the change', noAnswer: 'No answer from the server. The change may still have been undone: look at the text before you undo it again.',
    noWay: 'This change cannot be put back here. Nothing was changed: edit the text by hand.', notBack: 'Could not put the change back', gone: 'The thread of this change was deleted since, so it was not undone again.',
  },
  keep: {
    done: 'Change kept', stays: 'It was not opened again, because you typed after that.', back: (where: string) => `Change${where} no longer kept.`, open: 'It is open again.', notAgain: 'It was not kept again, because you typed after that.',
    undo: 'Undo', failed: 'Could not keep the change', noAnswer: 'No answer from the server. The change may still have been kept.',
    noWay: '', notBack: 'Could not open the change again', gone: 'The thread of this change was deleted since, so it was not kept again.',
  },
};

/** Commits the review dialog will render: one diff request each, so a branch
 *  Claude wrote hundreds of commits into shows a count, not a wall. */
const AGENT_REVIEW_MAX_COMMITS = 20;

/** The plugin panels whose tab sits among the built-in ones, before Review;
 *  every other panel follows Review and is the first to move into the More
 *  menu when the row runs out of room. */
const PINNED_PANELS = ['plugin:references'];
/** Plugin panel tabs are icons, like every tab in the row; a panel without one
 *  here shows its title's first letter. */
const PANEL_ICONS: Record<string, typeof IconQuote> = { 'plugin:references': IconQuote, 'plugin:zotero': IconBook, 'plugin:aifix': IconSpark };
const SIDEBAR_HIDDEN = 'aldine.sidebarHidden';
/** The sidebar's width in px, once someone has dragged it. */
const SIDEBAR_WIDTH = 'aldine.sidebarWidth';
/** The problems list's height in px, once someone has dragged its divider. */
const PROBLEMS_HEIGHT = 'aldine.problemsHeight';
const PROBLEMS_DEFAULT = 200;
const PROBLEMS_MIN = 96;
/** The problems list's height kept between 96px and 60% of the window, whatever was stored. */
const problemsMax = () => Math.max(PROBLEMS_MIN, Math.round(window.innerHeight * 0.6));
const problemsClamp = (h: number) => Math.min(problemsMax(), Math.max(PROBLEMS_MIN, Math.round(h)));
const SIDEBAR_DEFAULT = 230;
const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 520;
/** What the two dividers always leave the code editor between them: about
 *  60 columns of code, or a third of a narrower window, so a tablet's
 *  dividers still have room to move. */
const editorMin = () => Math.min(400, Math.round(window.innerWidth * 0.35));
/** The room the preview leaves for the sidebar: its width, and never less than
 *  the default, so a narrow or hidden sidebar doesn't let the preview take
 *  space that showing or widening it again would need. */
const sidebarRoom = (w: number) => Math.max(SIDEBAR_DEFAULT, w);
/** The preview's width in px, once someone has dragged its divider. */
const PDF_WIDTH = 'aldine.pdfWidth';
/** The preview's width until someone drags it: a third of the window or a
 *  little more, so the code beside it keeps about 80 columns at 1440px. */
const pdfDefault = () => Math.min(640, Math.max(420, Math.round(window.innerWidth * 0.36)));
/** The editor width from which Visual's formatting buttons fit in its header beside a few tabs. */
const FORMAT_IN_HEADER_MIN = 640;
/** Source or Visual, the last one this browser chose; Source until then. */
const EDITOR_MODE = 'aldine.editorMode';
/** Vim keybindings in the code editor, '1' when on. */
const VIM = 'aldine.vim';
/** After a pause this long in anyone's typing the file tree's change marks
 *  are refetched. */
const TREE_CHANGES_DELAY_MS = 1500;
/** Change marks in the editor's gutter; on unless turned off. */
const CHANGE_MARKS = 'aldine.changeMarks';
/** The outline under the file tree, '0' when folded. */
const OUTLINE_OPEN = 'aldine.outlineOpen';
/** One pane at a time, the sidebar over it: a phone held either way. A phone
 *  on its side is wider than 640px but too short for two rows of chrome and
 *  two panes; a short desktop window (a fine pointer) keeps its panes. */
const PHONE = '(max-width: 640px), (max-height: 500px) and (max-width: 960px) and (pointer: coarse)';
/** Up to this width the sidebar starts folded until someone opens it: three
 *  panes would leave the editor about 380px at 1024. */
const SIDEBAR_FOLDED_MAX = 1100;
/** The file name a downloaded PDF gets: the project's name without the characters file systems refuse. */
/** "letters/response.tex" → "response" */
const docTitle = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.tex$/i, '');
const pdfFileName = (name: string) => `${(name || 'document').replace(/[\\/:*?"<>|]/g, '-')}.pdf`;
const LAYOUT_ICONS = { editor: IconLayoutEditor, both: IconLayoutBoth, pdf: IconLayoutPdf };
/** The layouts as rows of the compact toolbar's … sheet. */
/** The … menu's row that starts a comment; the notices name it. */
const COMMENT_ROW = 'Comment on the selection';
/** How long the first view of someone who cannot edit waits to hear whether there is a PDF. */
const PDF_THERE_MS = 3000;
const LAYOUT_ROWS = { editor: 'Editor only', both: 'Editor and PDF', pdf: 'PDF only' };

/** A text field that is not the code editor. */
function inTextField(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.closest('.cm-editor')) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

/** Palette commands a read-only showcase would refuse (with the engine and remote ones). */
/** Tells this browser's other windows which file a deletion here removed. */
const DELETES_CHANNEL = 'aldine.deletes';
const SHOWCASE_REFUSES = new Set(['revision', 'refer-place', 'changes-pdf', 'format-document', 'comment', 'ask-decision', 'stop-on-error', 'manual-commits', 'commit', 'newbranch', 'rename-file', 'delete-file', 'new-file', 'new-folder', 'upload-files', 'upload-folder', 'replace-in-file']);
/** Palette commands someone who can only view would see refused (with the engine and remote ones): what the showcase refuses, less commenting. */
const VIEWER_REFUSES = new Set([...SHOWCASE_REFUSES].filter((c) => c !== 'comment' && c !== 'ask-decision'));
/** The files latexindent formats. */
const FORMATTABLE = /\.(tex|sty|cls|bib)$/i;
/** Palette commands that reconfigure the project, which a link visitor may not (with the engine ones). */
const VISITOR_REFUSES = new Set(['stop-on-error', 'manual-commits']);
/** Palette commands a guest (no account) is refused, with the engine and remote ones: no typesetting, nothing an account has. */
const GUEST_REFUSES = new Set([...VISITOR_REFUSES, 'ask-decision', 'typeset', 'typeset-clean', 'typeset-open-document', 'typeset-main-document', 'make-copy', 'connect-claude', 'format-document', 'newbranch']);

/** The server's code for a project it is not done with after a hard stop, and how often it is asked again. */
const PROJECT_SHUT = 'project-shut';
const SHUT_RETRY_MS = 5000;
/** How often a file list that could not be loaded is asked for again. */
const LIST_RETRY_MS = 5000;
const NO_FILES: TreeEntry[] = [];
/** How long the open file may take to load before the server is asked whether it is there, and for it again. */
const REFUSED_RETRY_MS = 15_000;
/** Files left meanwhile are not on the server's disk, and no editor is on screen to say so. */
const UNSTORED: SyncState = { loaded: true, connected: true, unsynced: false, stale: false, unstored: true, pending: true, atRisk: false, refused: false, online: true };
/** What an error says beyond that the server had one. */
const reasonOf = (err: unknown) => (err instanceof ApiError && (err.status === 0 || typeof err.body?.error === 'string') && err.message !== 'Internal server error' ? err.message : '');
/** The card over the editor when the session ends while it is open. */
const SESSION_ENDED: ProjectLoadError = { reason: 'signed-out', message: 'Sign in required', status: 401 };

/** A dialog is open; the command palette is one too. The copy a closing
 *  dialog leaves for its exit animation has no role. */
const dialogOpen = () => !!document.querySelector('[role="dialog"][aria-modal="true"]');

/** The editor's panes, in the order F6 visits them. */
type PaneId = 'toolbar' | 'sidebar' | 'editor' | 'pdf' | 'tour';
const PANES: readonly PaneId[] = ['toolbar', 'sidebar', 'editor', 'pdf'];
const PANE_NAMES: Record<PaneId, string> = { toolbar: 'Toolbar', sidebar: 'Sidebar', editor: 'Editor', pdf: 'PDF', tour: 'Tour' };
const paneEl = (p: PaneId): HTMLElement | null => {
  // the tour's card is drawn over the page, outside the shell
  if (p === 'tour') return document.querySelector<HTMLElement>('[data-tour-card]:not([hidden])');
  const shell = document.querySelector('[data-testid="editor-shell"]');
  if (!shell) return null;
  if (p === 'toolbar') return shell.querySelector<HTMLElement>(':scope > .toolbar');
  if (p === 'sidebar') return shell.querySelector<HTMLElement>('#editor-sidebar');
  if (p === 'editor') return shell.querySelector<HTMLElement>('.pane--editor');
  return shell.querySelector<HTMLElement>('.pane--preview');
};
const paneShown = (el: HTMLElement | null): el is HTMLElement =>
  !!el && !el.classList.contains('pane--away') && !el.classList.contains('sidebar--hidden') && el.getClientRects().length > 0;
const tabbable = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex], [contenteditable="true"]')]
  .filter((el) => !el.hasAttribute('disabled') && el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[inert], [aria-hidden="true"], [hidden]'));

/** The project memory files, at the project's top (docs/PROJECT_MEMORY.md). */
const MEMORY_FILES = ['FINDINGS.md', 'DECISIONS.md', 'TASKS.md', 'RESULTS.md'];

/** The upload limit the file tree has too. */
const MAX_PASTED_IMAGE = 10 * 1024 * 1024;

/** `linkProblem`: why the share link the page was opened with let nobody in. */

/** An open file that is no longer listed. `own`: renamed in this tab. */
type Went = Whereabouts & { path: string; own?: true; /** The question got no answer; it is asked again. */ unanswered?: true };

export default function Editor({ linkProblem }: { linkProblem?: string } = {}) {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const branch = params.get('branch') || 'main';
  const navigate = useNavigate();
  // Home hands the import result over in history state so the settings
  // panel can say where the compiler choice came from.
  const imported = (useLocation().state as { import?: ImportedProject['import'] } | null)?.import;
  const toast = useToast();
  const dismissToast = useToastDismiss();
  const dialogs = useDialogs();

  useEffect(() => { if (id) safeSession.set(HOME_OPENED_KEY, id); }, [id]);

  const [project, setProject] = useState<ProjectDetail | null>(null);
  useDocumentTitle(project?.name);
  const appearance = useAppearance();
  const [files, setFiles] = useState<TreeEntry[]>([]);
  // The on-open typeset waits for the first file listing: before it, every
  // project looks empty and a blank one must not compile at all.
  const [filesLoaded, setFilesLoaded] = useState(false);
  /** Whose listing `files` is (`id::branch`): the preview opens a branch on
   *  that branch's files, not on the ones of the branch it came from. */
  const [filesFor, setFilesFor] = useState('');
  const filesForRef = useRef(filesFor);
  filesForRef.current = filesFor;
  /** The listing the project or branch opens with failed: an empty list in its
   *  place would read as a project without files. */
  const [listError, setListError] = useState<{ key: string; reason: string; retry: boolean } | null>(null);
  const listErrorRef = useRef(listError);
  listErrorRef.current = listError;
  const [listing, setListing] = useState(false);
  /** The project and branch the opening listing was last asked for, and the
   *  file that was on screen then: it belongs to the branch before. */
  const opening = useRef<{ key: string; left: string | null }>({ key: '', left: null });
  const listRetryRef = useRef<HTMLButtonElement>(null);
  const [newFileRequest, setNewFileRequest] = useState(0);
  /** The palette's Rename: the tree renames that file in its row. */
  const [renameRequest, setRenameRequest] = useState<{ path: string; n: number } | null>(null);
  const [newEntryKind, setNewEntryKind] = useState<'file' | 'folder' | 'upload' | 'upload-folder'>('file');
  const [commitFocusRequest, setCommitFocusRequest] = useState(0);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const activeFileRef = useRef(activeFile);
  activeFileRef.current = activeFile;
  const openTabsRef = useRef<string[]>([]);
  const [tab, setTab] = useState<'files' | 'history' | string>('files');
  const [compile, setCompile] = useState<CompileState>({ status: 'idle', result: null });
  /** The paper's paths count from the project's top folder, as its last typeset found. */
  const pathsFromTop = !!compile.result?.fromTop;
  const outputs = useOutputFiles(compile.result?.pdfUrl || null);
  /** Whether there are pages to zoom and jump in (hasPdf below), for
   *  callbacks that outlive a render. */
  const pdfOnHand = useRef(false);
  /** What the screen reader last heard about a run's outcome (see the status region). */
  const [announce, setAnnounce] = useState('');
  /** What a key or a command just did. A region of its own: a run that ends in
   *  the same moment would replace it before it is read out. */
  const [said, setSaid] = useState('');
  /** Says `text` there, again even when it is what was said last. */
  const say = useCallback((text: string) => setSaid((a) => (a === text ? `${text}\u00a0` : text)), []);
  const paneCycle = useRef<(dir: 1 | -1) => void>(() => {});
  /** A pane asked for on a phone while the other one showed: focused once it is drawn. */
  const paneAfterSwitch = useRef<PaneId | null>(null);
  const enterPaneRef = useRef<(p: PaneId) => void>(() => {});
  /** Where focus last was in each pane, for F6 to come back to. */
  const paneFocus = useRef<Partial<Record<PaneId, HTMLElement>>>({});
  useEffect(() => {
    const on = (e: FocusEvent) => {
      const t = e.target as HTMLElement;
      const p = PANES.find((id) => paneEl(id)?.contains(t));
      if (p) paneFocus.current[p] = t;
    };
    document.addEventListener('focusin', on);
    return () => document.removeEventListener('focusin', on);
  }, []);
  const [pdfWidth, setPdfWidth] = useState(() => {
    const w = Number(safeStorage.get(PDF_WIDTH));
    return w >= 280 ? w : pdfDefault();
  });
  /** The width last chosen with the preview's divider, kept like the sidebar's. */
  const pdfChosen = useRef(pdfWidth);
  const resizePdf = (w: number, done: boolean) => {
    setPdfWidth(w);
    if (!done) return;
    pdfChosen.current = w;
    safeStorage.set(PDF_WIDTH, String(w));
  };
  /** null until someone sets a height with the divider: the list is then as tall as what it holds, up to the default. */
  const [problemsHeight, setProblemsHeight] = useState<number | null>(() => {
    const kept = Number(safeStorage.get(PROBLEMS_HEIGHT));
    return safeStorage.get(PROBLEMS_HEIGHT) != null && Number.isFinite(kept) && kept > 0 ? problemsClamp(kept) : null;
  });
  /** The height the list is drawn at while it sizes itself: where a resize starts from. */
  const [problemsDrawn, setProblemsDrawn] = useState<number | null>(null);
  const problemsObserver = useRef<ResizeObserver | null>(null);
  const problemsRef = useCallback((el: HTMLDivElement | null) => {
    problemsObserver.current?.disconnect();
    problemsObserver.current = null;
    const root = document.documentElement;
    if (!el || typeof ResizeObserver === 'undefined') { root.style.removeProperty('--problems-h'); return; }
    const ro = new ResizeObserver(() => {
      const h = Math.round(el.getBoundingClientRect().height);
      setProblemsDrawn(h);
      root.style.setProperty('--problems-h', `${h}px`); // the notices stay above it (app.css)
    });
    ro.observe(el);
    problemsObserver.current = ro;
  }, []);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const w = Number(safeStorage.get(SIDEBAR_WIDTH));
    return w >= SIDEBAR_MIN && w <= SIDEBAR_MAX ? w : SIDEBAR_DEFAULT;
  });
  /** The width last chosen with the divider: a window too narrow for it
   *  narrows the sidebar for now, and the sidebar returns to it with the room. */
  const sidebarChosen = useRef(sidebarWidth);
  const resizeSidebar = (w: number, done: boolean) => {
    setSidebarWidth(w);
    if (!done) return;
    sidebarChosen.current = w;
    safeStorage.set(SIDEBAR_WIDTH, String(w));
  };
  const [resizing, setResizing] = useState(false);
  // Floor the upper bound so a narrow window can't push it below the 280
  // minimum (which would invert the clamp and collapse the pane).
  const pdfMax = Math.max(360, window.innerWidth - sidebarRoom(sidebarWidth) - editorMin());
  const clampPdfWidth = (w: number) => Math.min(Math.max(280, w), pdfMax);
  const sidebarMax = Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, window.innerWidth - pdfWidth - editorMin()));
  // Both panes keep an absolute width, so shrinking the window would otherwise
  // leave them wider than the room for them and squeeze the editor away. The
  // preview gives way first, then the sidebar; a remembered sidebar width
  // from a wider window is fitted the same way on open.
  useEffect(() => {
    const fit = () => {
      const chosen = sidebarChosen.current;
      const pdf = Math.min(pdfChosen.current, Math.max(280, window.innerWidth - sidebarRoom(chosen) - editorMin()));
      setPdfWidth(pdf);
      setSidebarWidth(Math.min(chosen, Math.max(SIDEBAR_MIN, window.innerWidth - pdf - editorMin())));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const [users, setUsers] = useState<PresenceUser[]>([]);
  // Everyone else on the branch and the file they have open (the branch signal).
  const [peers, setPeers] = useState<BranchPeer[]>([]);
  const [pluginPanels, setPluginPanels] = useState<PluginPanel[]>([]);
  // The plugins' panels are in (or never coming): the tour decides its stops after that.
  const [pluginsSettled, setPluginsSettled] = useState(false);
  useEffect(() => { const t = setTimeout(() => setPluginsSettled(true), 4000); return () => clearTimeout(t); }, []);
  const tabRowRef = useRef<HTMLDivElement>(null);
  /** How many of the unpinned plugin panels get a tab of their own; the rest
   *  sit in the More menu, which only shows when one is left over. */
  const [extraTabs, setExtraTabs] = useState(0);
  const [pluginActions, setPluginActions] = useState<PluginErrorsAction[]>([]);
  const [pluginCommands, setPluginCommands] = useState<PluginCommand[]>([]);
  const [auto, setAuto] = useState(() => safeStorage.get('aldine.autoTypeset') !== '0');
  // Auto-typeset runs one engine pass while you type; Typeset and Mod-s run the full cycle.
  const [draftTypeset, setDraftTypeset] = useState(() => safeStorage.get('aldine.draftTypeset') !== '0');
  const draftRef = useRef(draftTypeset);
  draftRef.current = draftTypeset;
  const [stats, setStats] = useState<{ words: number; selWords: number | null; file?: string; document?: boolean }>({ words: 0, selWords: null });
  const [zoom, setZoomState] = useState(() => {
    const z = Number(safeStorage.get('aldine.pdfZoom'));
    return z >= ZOOM_MIN && z <= ZOOM_MAX ? z : 1;
  });
  const setZoom = useCallback((v: number | ((z: number) => number)) => {
    setZoomState((prev) => {
      const next = typeof v === 'function' ? v(prev) : v;
      safeStorage.set('aldine.pdfZoom', String(next));
      return next;
    });
  }, []);
  const [darkPage, setDarkPage] = useState(() => safeStorage.get('aldine.pdfDarkPage') === '1');
  const toggleDarkPage = () => {
    const next = !darkPage;
    setDarkPage(next);
    safeStorage.set('aldine.pdfDarkPage', next ? '1' : '0');
  };
  const [pastedImage, setPastedImage] = useState<{ image: File; path: string } | null>(null);
  const [submissionOpen, setSubmissionOpen] = useState(false);
  const [accessibleOpen, setAccessibleOpen] = useState(false);
  const [showLog, setShowLog] = useState(false);
  // Warnings alone fold to the panel's header line; errors open it (see errorsFoldAfter).
  const [problemsOpen, setProblemsOpen] = useState(() => safeStorage.get('aldine.problemsOpen') === '1');
  const toggleProblems = useCallback(() => setProblemsOpen((o) => {
    safeStorage.set('aldine.problemsOpen', o ? '0' : '1');
    return !o;
  }), []);
  // Overfull and underfull boxes, folded to one line until opened.
  const [layoutOpen, setLayoutOpen] = useState(() => safeStorage.get('aldine.layoutOpen') === '1');
  const toggleLayout = useCallback(() => setLayoutOpen((o) => {
    safeStorage.set('aldine.layoutOpen', o ? '0' : '1');
    return !o;
  }), []);
  const [ignored, setIgnoredState] = useState<string[]>(() => loadIgnored(id));
  useEffect(() => { setIgnoredState(loadIgnored(id)); }, [id]);
  const setIgnored = useCallback((keys: string[]) => { saveIgnored(id, keys); setIgnoredState(keys); }, [id]);
  // Scroll the log to its first error once the dialog has rendered.
  const logHit = useRef<HTMLElement>(null);
  // the log opens with focus on its text, for the arrow keys to scroll; the switch below it
  // changes a project setting with one Space
  const logView = useRef<HTMLPreElement>(null);
  /** The status button goes while a typeset runs and comes back as another one: focus after
   *  the log is on the one there now, else on the pages. */
  const logOpener = () => document.querySelector<HTMLElement>('[data-testid="pdf-status-log"]') ?? document.querySelector<HTMLElement>('[data-testid="pdf-pane"]');
  useEffect(() => {
    if (showLog) logHit.current?.scrollIntoView({ block: 'center' });
  }, [showLog]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  /** The phone toolbar's "…" sheet; opened from the keyboard, its first row takes the focus. */
  const [moreOpen, setMoreOpen] = useState<{ keyboard: boolean } | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  /** The host Publish selects first, and whether Git access opens once: a connect started there came back. */
  const [publishProvider, setPublishProvider] = useState<RemoteProviderId | undefined>();
  const [reopenAccess, setReopenAccess] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean | 'shortcuts'>(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const keys = { typeset: useShortcutLabel('typeset'), comment: useShortcutLabel('comment'), jump: useShortcutLabel('jump'), search: useShortcutLabel('search') };
  const [searchFocus, setSearchFocus] = useState<SearchFocus | null>(null);
  /** Bumped when an Undo puts back text the project search found matches in. */
  const [searchVersion, setSearchVersion] = useState(0);
  const [connectOpen, setConnectOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [presubOpen, setPresubOpen] = useState(false);
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  /** The response letter just written: the Revision panel opens on it. */
  const [newLetter, setNewLetter] = useState<string | null>(null);
  const { authEnabled, user, admin, setUser, guest, setGuest, mcpSync, mcpEnabled, runner, tourOn, accessible: accessibleEngines, sendsEmail, publicUrl } = useAuth();
  // A guest (no account, here on a share link) never typesets: they see
  // the PDF the others typeset. A ref, for the typeset callbacks.
  const asGuest = authEnabled && !user && guest?.projectId === id;
  const guestRef = useRef(asGuest);
  guestRef.current = asGuest;
  // Who collaborators and comment threads see: the account when there is one;
  // the browser's anonymous "Writer N" is only right without accounts (the
  // server applies the same rule to commits).
  const [localName, setLocalNameState] = useState(() => localUser().name);
  const identity = useMemo(() => (authEnabled && user ? accountIdentity(user) : asGuest && guest ? accountIdentity({ id: guest.id, name: guest.name }) : { ...localUser(), name: localName }), [authEnabled, user, asGuest, guest, localName]);
  // Bumped whenever the branch's history may have moved (files signal, a
  // revert, an agent session ending) so an open History panel refetches.
  const [historyVersion, setHistoryVersion] = useState(0);
  const bumpHistory = useCallback(() => setHistoryVersion((v) => v + 1), []);
  // Phones show the sidebar as an overlay over the code: it starts folded
  // unless there is no file to show, opening a file or a deep link to a line
  // folds it, and the toolbar button restores it.
  // Wider screens fold it away by choice, with the toolbar's toggle,
  // remembered per browser; until someone chooses, a window up to
  // SIDEBAR_FOLDED_MAX wide starts with it folded.
  const [sidebarHidden, setSidebarHidden] = useState(() => {
    try {
      if (window.matchMedia(PHONE).matches) return true;
      const chosen = safeStorage.get(SIDEBAR_HIDDEN);
      return chosen ? chosen === '1' : window.innerWidth <= SIDEBAR_FOLDED_MAX;
    } catch { return false; }
  });
  // The tour shows the sidebar on a tab for a stop and puts both back after;
  // the saved preference is not touched.
  const sidebarNow = useRef({ hidden: sidebarHidden, tab });
  sidebarNow.current = { hidden: sidebarHidden, tab };
  const phoneViewNow = useRef<PhonePane>('editor');
  /** While the tour holds the sidebar open: the tab it showed last, and what
   *  to put back. A tab the person chose since is the one to come back to. */
  const tourSidebar = useRef<{ shows: string; tab: string; hidden: boolean } | null>(null);
  const tourActions = useMemo<TourActions>(() => ({
    showSidebar: (t) => {
      const { hidden, tab: at } = sidebarNow.current;
      const held = tourSidebar.current;
      tourSidebar.current = { shows: t, tab: held?.shows === at ? held.tab : at, hidden: held?.hidden ?? hidden };
      setSidebarHidden(false);
      setTab(t);
      return () => {
        const back = tourSidebar.current;
        tourSidebar.current = null;
        if (!back) return;
        if (sidebarNow.current.tab === back.shows) setTab(back.tab);
        if (back.hidden) setSidebarHidden(true);
      };
    },
    showPane: (p) => {
      const back = phoneViewNow.current;
      setPhoneView(p);
      return () => { if (phoneViewNow.current === p) setPhoneView(back); };
    },
  }), []);
  // until someone chooses, the fold follows the window across SIDEBAR_FOLDED_MAX
  useEffect(() => {
    let mq: MediaQueryList;
    try { mq = window.matchMedia(`(max-width: ${SIDEBAR_FOLDED_MAX}px)`); } catch { return; }
    const on = () => {
      if (window.matchMedia(PHONE).matches || safeStorage.get(SIDEBAR_HIDDEN)) return;
      // a stop of the tour is in the sidebar: it folds once the tour lets go of it
      if (tourSidebar.current) tourSidebar.current.hidden = mq.matches;
      else setSidebarHidden(mq.matches);
    };
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const setSidebar = useCallback((hidden: boolean) => {
    setSidebarHidden(hidden);
    try { if (!window.matchMedia(PHONE).matches) safeStorage.set(SIDEBAR_HIDDEN, hidden ? '1' : '0'); } catch { /* no matchMedia: this visit only */ }
  }, []);
  // The editor, the PDF or both: chosen with the toolbar's toggle and
  // remembered; until then a narrow window opens on the editor alone. A
  // phone has room for one, chosen with the Editor/PDF switch and remembered
  // too. Someone who cannot edit starts on the PDF until they choose:
  // loadProject knows who that is.
  const linkTo = useRef(params.has('file') || params.has('line') ? 'text' as const : params.has('comment') ? 'comment' as const : null).current;
  const [start] = useState(() => startPanes({ reader: false, pdf: true, link: linkTo, layout: readLayout(), pane: readPhonePane() }));
  const [chosenLayout, setLayout] = useState<Layout | null>(start.layout);
  const [winWidth, setWinWidth] = useState(() => window.innerWidth);
  const [phone, setPhone] = useState(() => { try { return window.matchMedia(PHONE).matches; } catch { return false; } });
  // A phone's drawer is modal: Tab stays inside it, Escape closes it and
  // focus goes back to the file name that opened it.
  const drawerShown = phone && !sidebarHidden;
  const drawerWas = useRef(drawerShown);
  useEffect(() => {
    const was = drawerWas.current;
    drawerWas.current = drawerShown;
    if (!drawerShown || was) return;
    const aside = document.getElementById('editor-sidebar');
    if (aside && !aside.contains(document.activeElement)) aside.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true });
  }, [drawerShown]);
  const [phoneView, setPhoneView] = useState<PhonePane>(start.pane);
  phoneViewNow.current = phoneView;
  useEffect(() => {
    const p = paneAfterSwitch.current;
    if (!p || p !== phoneView) return;
    paneAfterSwitch.current = null;
    enterPaneRef.current(p);
  }, [phoneView]);
  useEffect(() => {
    const onResize = () => {
      setWinWidth(window.innerWidth);
      try { setPhone(window.matchMedia(PHONE).matches); } catch { /* no matchMedia: as it was */ }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const shown: Layout = phone ? phoneView : shownLayout(chosenLayout, winWidth);
  const chooseLayout = (l: Layout) => { setLayout(l); rememberLayout(l); };
  const choosePhoneView = (p: PhonePane) => { setPhoneView(p); rememberPhonePane(p); };
  /** Here the toolbar has no Comment button: it is a row of the … menu. */
  const commentInMenu = phone || winWidth <= COMPACT_MAX_WIDTH;
  const commentLabel = commentInMenu ? COMMENT_ROW : 'Comment';
  /** Shows the pane a jump lands in when it is hidden: for now, not as the remembered choice. */
  const revealRef = useRef<(want: 'editor' | 'pdf') => void>(() => {});
  revealRef.current = (want) => {
    if (phone) setPhoneView(want);
    else if (revealLayout(shown, want) !== shown) setLayout(revealLayout(shown, want));
  };
  const openReplacement = useRef(() => {});
  const openFile = useCallback((path: string) => {
    if (goneRef.current?.replaced && goneRef.current.path === path) openReplacement.current();
    setActiveFile(path);
    if (window.matchMedia(PHONE).matches) setSidebarHidden(true);
    revealRef.current('editor');
  }, []);
  const runnerScripts = useMemo(() => files.filter((f) => f.type === 'file' && /\.py$/i.test(f.path)).map((f) => f.path), [files]);
  const [spellcheck, setSpellcheck] = useState(() => safeStorage.get(SPELLCHECK) !== '0');
  const toggleSpellcheck = useCallback(() => setSpellcheck((s) => { safeStorage.set(SPELLCHECK, s ? '0' : '1'); return !s; }), []);
  const [spellLang, setSpellLangState] = useState(() => { const l = safeStorage.get(SPELLCHECK_LANG); return spellLangKnown(l) ? l : ''; });
  const setSpellLang = useCallback((l: string) => {
    setSpellLangState(l);
    if (l) safeStorage.set(SPELLCHECK_LANG, l); else safeStorage.remove(SPELLCHECK_LANG);
  }, []);
  const [vim, setVim] = useState(() => safeStorage.get(VIM) === '1');
  const toggleVim = useCallback(() => setVim((v) => { safeStorage.set(VIM, v ? '0' : '1'); return !v; }), []);
  const [changeMarks, setChangeMarks] = useState(() => safeStorage.get(CHANGE_MARKS) !== '0');
  const toggleChangeMarks = useCallback(() => setChangeMarks((v) => { safeStorage.set(CHANGE_MARKS, v ? '0' : '1'); return !v; }), []);
  // Agent-edit fade highlights are behind an experimental flag (presence chip is not).
  const agentPresenceEnabled = safeStorage.get('aldine.experimental.agentPresence') === '1';
  // The runner (docs/RUNNER.md): the server says this account may use it, and
  // this browser turned the experimental panel on.
  const runnerEnabled = runner && safeStorage.get(RUNNER_FLAG) === '1';
  useLayoutEffect(() => {
    const row = tabRowRef.current;
    if (!row) return;
    const measure = () => {
      const extra = pluginPanels.filter((p) => !PINNED_PANELS.includes(p.id)).length;
      const first = row.querySelector<HTMLElement>('.sidebar__tab--icon');
      const collapse = row.querySelector<HTMLElement>('.sidebar__collapse');
      if (!extra || !first) { setExtraTabs(0); return; }
      const style = getComputedStyle(row);
      // a slot is a tab's basis plus the gap; a shrunk tab's width would overcount
      const slot = (parseFloat(getComputedStyle(first).flexBasis) || first.offsetWidth) + (parseFloat(style.columnGap) || 0);
      const room = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - (collapse?.offsetWidth ?? 0);
      const fixed = row.querySelectorAll('.sidebar__tab--icon:not([data-overflow])').length;
      const free = Math.floor(room / slot) - fixed;
      // the More button takes a slot itself, so it only pays off for two or more
      setExtraTabs(free >= extra ? extra : Math.max(0, free - 1));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [pluginPanels, runnerEnabled, phone]);
  const [mode, setMode] = useState<EditorMode>(() => {
    return safeStorage.get(EDITOR_MODE) === 'visual' ? 'visual' : 'source';
  });
  /** The text beside the PDF, or alone where there is no room for both: from now on. */
  const chooseText = () => {
    if (phone) choosePhoneView('editor');
    else chooseLayout(shown === 'pdf' ? shownLayout(null, winWidth) : shown);
  };
  const switchMode = (m: EditorMode, keepFocus = false) => {
    setMode(m);
    safeStorage.set(EDITOR_MODE, m);
    // someone who reads the PDF alone asks for the text with it
    if (viewOnly) chooseText();
    // after the palette that ran it has closed, or off the button that was
    // clicked; the arrow keys on the toolbar's control leave focus there. Not
    // for a reader: Visual shows the LaTeX of the line the caret is on
    if (!keepFocus && !viewOnly) requestAnimationFrame(() => codeRef.current?.focus());
  };
  // Visual renders LaTeX documents: a .bib, .sty or .cls opens as source, and
  // the remembered choice applies again at the next .tex
  const visualFile = !!activeFile && /\.tex$/i.test(activeFile);
  const paneMode: EditorMode = visualFile ? mode : 'source';
  const activeEntry = activeFile ? files.find((f) => f.path === activeFile) : undefined;
  // Images, PDFs and other binary files open as a preview, never a collab doc.
  const previewing = !!activeFile && previewKind(activeFile, activeEntry) !== null;
  /** The open file's sync state, under the pane it came from (`paneKey`). */
  const [sync, setSync] = useState<{ key: string; state: SyncState } | null>(null);
  const paneKey = `${id}::${branch}::${activeFile}`;
  /** The open file was deleted elsewhere: its text stays on screen, read-only, until the person leaves it. */
  const [deletedFile, setDeletedFile] = useState<{ key: string; path: string; text: string; unanswered?: true; /** Another file has its name now. */ replaced?: true } | null>(null);
  const deletedOpen = deletedFile?.key === paneKey ? deletedFile : null;
  const goneRef = useRef(deletedOpen);
  goneRef.current = deletedOpen;
  /** Keys were pressed in a deleted file's text. */
  const typedWhileGone = useRef(false);
  // A renamed file keeps its pane, and with it the caret, the scroll position
  // and the keyboard: the pane goes by a number, not by the file's name.
  const pane = useRef<{ path: string | null; n: number }>({ path: null, n: 0 });
  const paneGoesOnAs = useRef<string | null>(null);
  if (pane.current.path !== activeFile) {
    pane.current = { path: activeFile, n: pane.current.n + (activeFile && paneGoesOnAs.current === activeFile ? 0 : 1) };
    paneGoesOnAs.current = null;
  }
  // Switching files or branches stays in the editor and is not asked about.
  const leaving = useLeaveGuard(() => !!(sync?.key === paneKey && sync.state.unsynced && !deletedOpen) || hasUnsentDocs() || hasUnstoredDocs(), hasAtRiskDocs);
  const unstored = useUnstoredDocs();
  const atRisk = useAtRiskDocs();
  const explainUnsaved = useCallback((text: string | null) => {
    if (text === null) dismissToast('unsaved');
    else toast(text, 'info', { key: 'unsaved', sticky: true });
  }, [toast, dismissToast]);
  // The Zotero sync rewrites its .bib whole: a hand edit there would be lost.
  const zoteroBib = !!activeFile && project?.zotero?.bibFile === activeFile;
  const notUtf8 = !!activeEntry?.notUtf8;
  /** The open .tex file's headings and the one the caret is under, from the pane `key`. */
  const [outline, setOutline] = useState<{ key: string; entries: OutlineEntry[]; current: number } | null>(null);
  const [outlineOpen, setOutlineOpen] = useState(() => safeStorage.get(OUTLINE_OPEN) !== '0');
  const toggleOutline = () => setOutlineOpen((o) => { safeStorage.set(OUTLINE_OPEN, o ? '0' : '1'); return !o; });
  const [comments, setComments] = useState<Comment[]>([]);
  // The thread Review marks: the caret is in its text, or "Open in Review" asked for it.
  const [activeComment, setActiveComment] = useState<{ id: string; n: number } | null>(null);
  const markComment = useCallback((cid: string | null) => setActiveComment((a) => (cid ? { id: cid, n: (a?.n ?? 0) + 1 } : null)), []);
  /** The thread a ?comment= link opened. */
  const [linkedComment, setLinkedComment] = useState<string | null>(null);
  /** A thread was opened by its link or from what changed: where the caret was left, or put by the page, does not mark another. */
  const linkHolds = useRef<string | null>(null);
  const markCaretComment = useCallback((cid: string | null, byHand: boolean) => {
    if (linkHolds.current && !byHand) return cid === linkHolds.current;
    linkHolds.current = null;
    markComment(cid);
    return true;
  }, [markComment]);
  const [commentsLoad, setCommentsLoad] = useState<'loading' | 'ok' | 'error'>('loading');
  const [composing, setComposing] = useState<Anchor | null>(null);
  const codeRef = useRef<CodePaneHandle>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const pdfRef = useRef<PdfPaneHandle>(null);
  const [pdfPages] = useState(createPdfPagesStore);
  // Whether the preview shows pages: also the last good ones after a run that
  // left no PDF. Only the flip re-renders, not every page scrolled past.
  const [pagesShown, setPagesShown] = useState(false);
  useEffect(() => pdfPages.subscribe(() => setPagesShown(pdfPages.get() !== null)), [pdfPages]);
  const [pdfOutlineAvailable, setPdfOutlineAvailable] = useState(false);
  const [pdfOutlineOpen, setPdfOutlineOpen] = useState(false);
  const pdfOutlineToggle = useRef<HTMLButtonElement>(null);
  const closePdfOutline = useCallback(() => {
    setPdfOutlineOpen(false);
    pdfOutlineToggle.current?.focus({ preventScroll: true });
  }, []);
  const onPdfOutlineAvailable = useCallback((available: boolean) => {
    setPdfOutlineAvailable(available);
    if (!available) setPdfOutlineOpen(false);
  }, []);
  const compilingRef = useRef(false);
  const pendingRef = useRef(false);
  /** A queued typeset owes a full run (someone asked for one while a draft ran). */
  const pendingFullRef = useRef(false);
  /** A Typeset from scratch asked for while another typeset ran. */
  const pendingCleanRef = useRef(false);
  /** Who the queued typeset is for. */
  const pendingTriggerRef = useRef<TypesetTrigger | null>(null);
  /** A capacity retry waiting to run. */
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** The full typeset a draft owes, armed when it reports needsFullRun. */
  const fullTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastLocalEditAt = useRef(0);
  /** The branch on screen, for a typeset that finishes after a switch. */
  const branchRef = useRef(branch);
  const autoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoRef = useRef(auto);
  autoRef.current = auto;
  /** What armed autoTimer: only an agent-armed timer may be cancelled by the
   *  branch's typeset-started signal. */
  const pendingSource = useRef<TypesetSource | null>(null);
  /** The run the preview shows, so a run reported by the branch is adopted
   *  only when it is newer than what is on screen. */
  const shownRunIdRef = useRef<number | undefined>(undefined);
  const agentWatchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** This client issued the agent-caused run the branch is reporting on. A run
   *  that threw records nothing, so without this the "no run recorded"
   *  fallback would re-arm the typeset that just failed, forever. */
  const ownAgentRun = useRef(false);
  const [agentTypesetting, setAgentTypesetting] = useState(false);
  /** Set below by useBranchSignal; the agent timer re-reads the election
   *  through it when it fires. */
  const signal = useRef<BranchSignalHandle | null>(null);
  // Every project carries a .gitignore; dotfiles are not what the user wrote,
  // so they neither open on load nor count against the empty state.
  const isUserFile = (f: TreeEntry) => f.type === 'file' && !f.path.split('/').pop()!.startsWith('.');
  const hasFiles = files.some(isUserFile);
  const texFiles = files.filter((f) => f.type === 'file' && /\.tex$/i.test(f.path));
  const hasTex = texFiles.length > 0;

  // The preview shows one document, and Typeset, auto-typeset and the jumps
  // are about that one. It is the main document unless this person turned to
  // another; nobody else's preview follows.
  const docKey = `${id}::${branch}`;
  const [docChoice, setDocChoice] = useState<{ key: string; path: string | null } | null>(null);
  const storedDoc = useMemo(() => storedPreviewDocument(id, branch), [id, branch]);
  const chosenDoc = docChoice?.key === docKey ? docChoice.path : storedDoc;
  /** Its new path while a rename here is on its way into the listing. */
  const renamedDoc = useRef<string | null>(null);
  /** The document the preview shows when it is not the main one. */
  const otherDoc = !asGuest && chosenDoc && chosenDoc !== project?.rootFile
    && (filesFor !== docKey || renamedDoc.current === chosenDoc || texFiles.some((f) => f.path === chosenDoc)) ? chosenDoc : null;
  const live = useLivePages({ projectId: id, branch, document: otherDoc, mainDocument: project?.rootFile, engine: project?.engine, ready: !!compile.result?.pdfUrl });
  const docRef = useRef(otherDoc);
  docRef.current = otherDoc;
  const mainRef = useRef(project?.rootFile);
  mainRef.current = project?.rootFile;
  const chooseDocument = useCallback((path: string | null) => {
    rememberPreviewDocument(id, branch, path);
    setDocChoice({ key: `${id}::${branch}`, path });
  }, [id, branch]);
  /** The main document is being changed: its typeset waits for the server to know. */
  const changingRoot = useRef(false);
  const hasTexRef = useRef(hasTex);
  hasTexRef.current = hasTex;
  /** The files are listed and none of them can be typeset. */
  const noTex = filesLoaded && filesFor === `${id}::${branch}` && !hasTex;
  const noTexRef = useRef(noTex);
  noTexRef.current = noTex;
  /** The preview is on screen and says itself that there is nothing to typeset. */
  const noTexShown = useRef(false);
  /** The branch that has an accessible PDF to fetch, as the server tells a guest or a showcase's visitor. */
  const [accessibleMade, setAccessibleMade] = useState<string | null>(null);
  const withAccessible = offersAccessible(accessibleEngines, project, asGuest || !!project?.readOnly, accessibleMade === `${id}::${branch}`);
  const accessibleNot = noTex ? ACCESSIBLE_NO_TEX : undefined;

  // Before the project first opens, a refusal or a failed request is shown in
  // place (ProjectUnavailable); once open, a reload that fails keeps the
  // editor. An ended session is shown in place either way.
  const [loadError, setLoadError] = useState<ProjectLoadError | null>(null);
  // The frame stands in for the project after a moment (a fast load shows
  // nothing in between), and the editor fades in over it when it had.
  const [waited, setWaited] = useState(false);
  // Visual's formatting buttons stay in the header beside the tabs while the
  // editor is wide enough for both, and take a row of their own below that,
  // so switching modes moves the code only in a narrow editor.
  const [editorWide, setEditorWide] = useState(true);
  const [formatState, setFormatState] = useState<FormatState | null>(null);
  const editorObserver = useRef<ResizeObserver | null>(null);
  const editorPaneRef = useCallback((el: HTMLElement | null) => {
    editorObserver.current?.disconnect();
    editorObserver.current = null;
    if (!el) return;
    editorObserver.current = new ResizeObserver(() => setEditorWide(el.clientWidth >= FORMAT_IN_HEADER_MIN));
    editorObserver.current.observe(el);
  }, []);
  const loaded = !!project;
  useEffect(() => {
    // once loaded, the fade is over: files opened later appear at once
    const t = loaded ? setTimeout(() => setWaited(false), 200) : setTimeout(() => setWaited(true), 150);
    return () => clearTimeout(t);
  }, [loaded]);
  const [loadTry, setLoadTry] = useState(0);
  const openedRef = useRef<string | null>(null);
  // The session ended while the project was open: the sign-in comes up over
  // the editor, which keeps the edits it holds until it can send them.
  // 'other': another tab signed in to another account, which this tab's
  // requests use from then on.
  const [sessionEnded, setSessionEnded] = useState<false | 'ended' | 'other'>(false);
  useDialogOpen(!!sessionEnded);
  /** Who types in this tab, whatever account the browser is signed in to by now. */
  const account = useRef(user?.id);
  account.current ??= user?.id;
  setDocAccount(account.current);
  /** Bumped when someone else takes over the tab: the open file starts afresh. */
  const [person, setPerson] = useState(0);
  const otherAccount = useCallback(async (): Promise<boolean | null> => {
    if (!account.current) return false;
    const me = await api.me().catch(() => null);
    if (!me) return null;
    // Signed out, but perhaps here as a guest: no request says so then.
    if (me.authEnabled && !me.user) { setSessionEnded('ended'); return true; }
    if (!me.user || me.user.id === account.current) return false;
    setSessionEnded('other');
    return true;
  }, []);
  // A request answered as if nobody were signed in. It can have been sent
  // before a sign-in and answered after it: the session is asked first, or the
  // card would come back over someone signed in, and stay.
  const askingSession = useRef(false);
  const signedOut = useCallback(async () => {
    if (askingSession.current) return;
    askingSession.current = true;
    try { if (!account.current || await otherAccount() === null) setSessionEnded('ended'); } finally { askingSession.current = false; }
  }, [otherAccount]);
  /** Bumped to put a new document in the place of the one on screen. */
  const [reopened, setReopened] = useState(0);
  const unsent = useUnsentDocs(id, !!sessionEnded, !!project && !project.readOnly && !(authEnabled && project.canEdit === false), otherAccount, () => {
    // the dialog came up by itself: a field it interrupted has the focus again, and what is typed next is meant for it
    try { if (!window.matchMedia('(pointer: fine)').matches) return; } catch { return; }
    requestAnimationFrame(() => {
      const at = document.activeElement;
      if (!dialogIsOpen() && (!at || at === document.body)) codeRef.current?.focus();
    });
  }, () => setReopened((n) => n + 1));
  const { giveUp, retry: retryUnsent } = unsent;
  const connected = !!sync?.state.connected;
  const refused = !!sync?.state.refused;
  useEffect(() => { if (connected) retryUnsent(); }, [connected, refused, retryUnsent]);
  // Focus goes back to the text only once the render that drops `inert` and
  // the sign-in overlay is committed: a frame scheduled at sign-in can run
  // first, and the overlay's removal then leaves focus on <body>.
  const refocusAfterSignIn = useRef(false);
  useEffect(() => {
    if (sessionEnded || !refocusAfterSignIn.current) return;
    refocusAfterSignIn.current = false;
    codeRef.current?.focus();
  }, [sessionEnded]);
  /** Bumped by a sign-in over the editor: the branch's sockets open again. */
  const [session, setSession] = useState(0);
  /** `onRefreshFailed`: told instead of the person, when the project on screen could not be refreshed. */
  /** Whether the branch has a PDF to show, asked for as the page opens. */
  const pdfThere = useRef<Promise<boolean>>(Promise.resolve(false));
  const started = useRef(false);
  const loadProject = useCallback(async (onRefreshFailed?: (err: unknown) => void) => {
    // A sign-in that started here has come back: Home must not bring it here again.
    forgetProjectResume();
    try {
      const p = await api.getProject(id);
      // Settled before the first pane is drawn, and once: a role that changes
      // later moves nothing under the person.
      if (!started.current) {
        const reader = authEnabled && p.canEdit === false && !p.readOnly;
        if (reader || (readPhonePane() === 'pdf' && window.matchMedia(PHONE).matches)) {
          // unanswered in time, a pane someone who can edit chose stands
          const pdf = await Promise.race([pdfThere.current, new Promise<boolean>((ok) => { setTimeout(() => ok(!reader), PDF_THERE_MS); })]);
          if (!started.current) {
            const at = startPanes({ reader, pdf, link: linkTo, layout: readLayout(), pane: readPhonePane() });
            setLayout(at.layout);
            setPhoneView(at.pane);
            if (reader && !safeStorage.get(EDITOR_MODE)) setMode('visual');
          }
        }
        started.current = true;
      }
      setProject(p);
      setLoadError(null);
      openedRef.current = id;
      return p;
    } catch (err: any) {
      const status = err instanceof ApiError ? err.status : 0;
      const open = openedRef.current === id;
      // A project still on screen is one this page showed before, or this one
      // after its session ended.
      const showInPlace = (reason: ProjectLoadError['reason']) => { setProject(null); setLoadError({ reason, message: err.message, status, ...(linkProblem ? { linkProblem } : {}) }); };
      if (err.code === PROJECT_SHUT && !open) {
        showInPlace('shut');
      } else if (status === 0 || status >= 500) {
        if (open && onRefreshFailed) onRefreshFailed(err);
        else if (open) toast(`Could not refresh the project: ${err.message}`, 'error');
        else showInPlace('unreachable');
      } else if (status === 403 && !open) {
        showInPlace('denied');
      } else if (status === 401 && !(open && guestRef.current)) {
        if (open) void signedOut();
        else showInPlace('signed-out');
      } else {
        if (await otherAccount()) return null;
        const why = err.code === 'guest-ended' || err.code === 'trashed' ? err.message : status === 403 || status === 401 ? 'You no longer have access to this project' : 'Project not found';
        if (!(await giveUp(`${why}.`))) return null;
        toast(why, 'error');
        navigate('/');
      }
      return null;
    }
  }, [id, linkProblem, giveUp, otherAccount, signedOut, authEnabled, linkTo]);

  useEffect(() => {
    if (loadError?.reason !== 'shut') return;
    const t = setTimeout(() => setLoadTry((n) => n + 1), SHUT_RETRY_MS);
    return () => clearTimeout(t);
  }, [loadError]);
  // The same in a tab that was open when the server stopped: its document
  // stays unconnected, and only the project route says why. One whose document
  // is still connected hears that it cannot be stored, and asks the same way.
  const waiting = !!sync && (unstored || !sync.state.connected) && !sessionEnded;
  useEffect(() => {
    if (!waiting) return;
    let over = false;
    const ask = () => {
      api.getProject(id).catch((err) => {
        if (over || !(err instanceof ApiError) || err.code !== PROJECT_SHUT) return;
        clearInterval(t);
        toast(err.message, 'info', { key: PROJECT_SHUT, sticky: true });
      });
    };
    const t = setInterval(ask, SHUT_RETRY_MS);
    if (unstored) ask();
    return () => { over = true; clearInterval(t); dismissToast(PROJECT_SHUT); };
  }, [waiting, unstored, id, toast, dismissToast]);

  // The collab server refused the open document. The project route says
  // why: access taken away, or the project gone. Anything else (a network
  // blip) leaves the editor to reconnect.
  const onAccessDenied = useCallback(async () => {
    if (await otherAccount()) return;
    try {
      await api.getProject(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && !guestRef.current) { void signedOut(); return; }
      if (!(err instanceof ApiError) || (err.status !== 401 && err.status !== 403 && err.status !== 404)) return;
      const why = err.code === 'guest-ended' || err.code === 'trashed' ? err.message : err.status === 404 ? 'Project not found' : `You no longer have access to “${project?.name ?? 'this project'}”`;
      if (!(await giveUp(`${why}.`))) return;
      toast(why, 'error');
      navigate('/');
    }
  }, [id, project?.name, giveUp, otherAccount, signedOut]);

  // The open document is over: its branch was deleted, and may have been made
  // again since. What was typed and not saved is offered, and nothing moves
  // until the person says so.
  const goneElsewhere = useRef<(file: string) => Promise<boolean>>(async () => false);
  const onDocEnded = useCallback(async (reason: DocEndReason, file: string) => {
    if (reason === 'doc-replaced' && await goneElsewhere.current(file)) return;
    // whoever deleted it here is on their way to main
    await new Promise((r) => setTimeout(r, 1000));
    if (branchRef.current !== branch) return;
    const gone = reason === 'branch-gone';
    const why = gone ? `The branch ${branch} no longer exists.` : `The server now has another copy of this file: ${branch} was deleted and made again, the file was replaced, or the server restarted before it had saved everything.`;
    await giveUp(why, (name) => name.startsWith(`${id}::${branch}::`));
    if (branchRef.current !== branch) return;
    const kept = gone ? null : unsavedEditsFile(await api.listFiles(id, branch).catch(() => []), file);
    if (branchRef.current !== branch) return;
    toast(`${why} What you see is the old text, and changes to it are not saved.${kept ? ` What was typed but not yet saved is in ${kept}.` : ''}`, 'error', {
      label: gone ? 'Open main' : 'Open the new version', testId: 'doc-ended-open', key: 'doc-ended', sticky: true,
      onClick: () => { if (gone) setParams({}); else setReopened((n) => n + 1); },
    });
  }, [id, branch, giveUp, toast, setParams]);

  // A guest has no session to end: their access ending is the project's 403.
  useEffect(() => onSignedOut(() => { if (openedRef.current === id && !guestRef.current) void signedOut(); }), [id, signedOut]);

  // The project list's "opened" and, for a share-link visitor, its listing.
  useEffect(() => { if (!asGuest) api.markOpened(id, branch).catch(() => { /* the list is a convenience */ }); }, [id, branch, asGuest]);

  // Whole-document word count (the include graph from the root file). The
  // status bar swaps the active file's server count for the live editor count,
  // so the total stays current while typing without refetching.
  const [docWords, setDocWords] = useState<{ total: number; files: Record<string, number> } | null>(null);
  const docWordsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const treeChangesTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [treeChangesTick, setTreeChangesTick] = useState(0);
  const refreshDocWords = useCallback(() => {
    api.wordcount(id, branch).then(setDocWords).catch(() => { /* keep the last total */ });
  }, [id, branch]);
  useEffect(() => { refreshDocWords(); }, [refreshDocWords]);

  /** What this tab is deleting: it says so itself, and moves off it. */
  const localRemovals = useRef(new Set<string>());
  const listings = useRef({ asked: 0, shown: 0 });
  /** The renames made here, until the listing has them. */
  const renamingHere = useRef(new Set<{ from: string; to: string }>());
  /** The open files a new listing lacks, and what became of them. */
  const whereOpenFilesWent = useCallback(async (f: TreeEntry[]): Promise<Went[]> => {
    if (filesForRef.current !== `${id}::${branch}`) return [];
    const there = new Set(f.map((e) => e.path));
    const open = new Set([activeFileRef.current, ...openTabsRef.current, docRef.current]);
    const lost = [...open].filter((p): p is string => !!p && !there.has(p) && !(p === goneRef.current?.path && !goneRef.current.unanswered) && ![...localRemovals.current].some((r) => within(p, r)));
    return Promise.all(lost.map(async (path) => {
      const own = [...renamingHere.current].find((r) => within(path, r.from));
      if (own) return { path, known: true, now: own.to + path.slice(own.from.length), own: true };
      // The new list is shown all the same: a file it lacks takes no more text.
      return whereIs(id, branch, path, shownDoc(`${id}::${branch}::${path}`)?.ydoc)
        .then((w): Went => ({ path, ...w }), (): Went => ({ path, known: false, now: null, unanswered: true }));
    }));
  }, [id, branch]);
  /** Set below, with the open tabs. */
  const applyWent = useRef<(went: Went[], f: TreeEntry[]) => void>(() => {});

  /** `pending`: a listing already asked for (the open asks for it beside the project). */
  const loadFiles = useCallback(async (pending?: Promise<TreeEntry[]>) => {
    // Several call sites invoke this fire-and-forget (onChanged, tree callbacks);
    // swallow transient failures with a toast instead of an unhandled rejection.
    const n = ++listings.current.asked;
    try {
      let f = await (pending ?? api.listFiles(id, branch));
      let went = await whereOpenFilesWent(f);
      // renamed once more after the list was read
      for (let i = 0; i < 3 && went.some((w) => w.now !== null && !f.some((e) => e.path === w.now)); i++) {
        f = await api.listFiles(id, branch);
        went = await whereOpenFilesWent(f);
      }
      if (n < listings.current.shown) return f; // a later one is on screen
      listings.current.shown = n;
      applyWent.current(went, f);
      setFiles(f);
      setFilesFor(`${id}::${branch}`);
      // files changed (rename/delete/upload/Zotero import) → bib & label indexes are stale
      invalidateBibCache();
      invalidateLabelCache();
      refreshDocWords();
      return f;
    } catch {
      toast('Could not refresh the file list', 'error');
      return [];
    }
  }, [id, branch, toast, refreshDocWords, whereOpenFilesWent]);

  // The Revision tab goes with the letter's style file.
  const revisionGone = tab === 'revision' && filesFor === `${id}::${branch}` && !hasRevision(files);
  useEffect(() => { if (revisionGone) setTab('files'); }, [revisionGone]);

  // Deep link (/p/:id?file=<path>&line=<n>, the PDF viewer's click-throughs):
  // open the file at that line and flash it, then drop the two params so a
  // reload or a shared URL does not replay the jump. Read once at mount; the
  // pane defers the jump until its collab doc has synced.
  const deepLinkRef = useRef(params.has('file') || params.has('line')
    ? { file: params.get('file') || '', line: Math.floor(Number(params.get('line'))) || null }
    : null);
  // Opening a project puts the caret in the code once the document is there,
  // unless a link asked for a place, a finger is the pointer, or something
  // else already has the keyboard.
  const landedRef = useRef(deepLinkRef.current != null || params.has('comment') || params.has('reopen'));
  useEffect(() => {
    if (landedRef.current || !sync?.state.loaded) return;
    landedRef.current = true;
    if (viewOnly) return; // Visual shows the LaTeX of the line the caret is on
    try { if (!window.matchMedia('(pointer: fine)').matches) return; } catch { return; }
    const at = document.activeElement;
    if (at && at !== document.body) return;
    codeRef.current?.focus({ tabLeaves: true });
  }, [sync]);
  // A file opened from the palette: the text, or a preview's image or pages, takes focus once
  // it is there, unless focus has moved from where the palette left it.
  const focusOnOpen = useRef<{ path: string; from: Element | null } | null>(null);
  const openToEdit = (path: string) => {
    openFile(path);
    try { if (!window.matchMedia('(pointer: fine)').matches) return; } catch { return; }
    if (path === activeFile) (previewing ? previewRef : codeRef).current?.focus();
    else focusOnOpen.current = { path, from: document.activeElement };
  };
  useEffect(() => {
    const want = focusOnOpen.current;
    if (!want) return;
    if (want.path !== activeFile) { focusOnOpen.current = null; return; }
    if (!previewing && (sync?.key !== paneKey || !sync.state.loaded)) return;
    focusOnOpen.current = null;
    const at = document.activeElement;
    if (at && at !== document.body && at !== want.from) return;
    if (previewing) { previewRef.current?.focus({ preventScroll: true }); return; }
    codeRef.current?.focus({ tabLeaves: !lastInputWasPointer() });
  }, [sync, activeFile, paneKey]);
  // Back from a host's OAuth connect (?remote=<host>&reopen=publish|access):
  // the dialog it started from opens again once the project has loaded.
  const reopenRef = useRef((() => {
    const dialog = params.get('reopen');
    const provider = params.get('remote');
    return (dialog === 'publish' || dialog === 'access') && isRemoteProviderId(provider) ? { dialog, provider } : null;
  })());
  useEffect(() => {
    if (!params.has('reopen') && !params.has('remote')) return;
    const next = new URLSearchParams(params);
    next.delete('reopen');
    next.delete('remote');
    setParams(next, { replace: true });
  }, []);
  const applyReopen = (p: ProjectDetail) => {
    const r = reopenRef.current;
    reopenRef.current = null;
    if (!r) return;
    if (r.dialog === 'publish' && !p.remote && (!authEnabled || p.isOwner)) { setPublishProvider(r.provider); setPublishOpen(true); }
    else if (r.dialog === 'access' && p.remote?.provider === r.provider) setReopenAccess(true);
    else return;
    toast(`Connected your ${remoteDescriptor(r.provider).label} account`, 'ok');
  };
  /** What became of a linked file that is not listed; null when it is, or nobody knows. */
  const whereLinked = async (f: TreeEntry[]): Promise<Whereabouts | null> => {
    const norm = normalizeDeepLinkPath(deepLinkRef.current?.file ?? '');
    if (!norm || f.some((e) => e.type === 'file' && e.path === norm)) return null;
    return whereIs(id, branch, norm).then((w) => (w.known ? w : null), () => null);
  };
  const applyDeepLink = (p: ProjectDetail, f: TreeEntry[], went: Whereabouts | null) => {
    const dl = deepLinkRef.current;
    if (!dl) return;
    deepLinkRef.current = null;
    const norm = normalizeDeepLinkPath(dl.file);
    // a deleted file is not another one whose path ends the same
    const deleted = went !== null && went.now === null;
    const match = deleted ? null : resolveDeepLinkFile(f, norm, went?.now);
    const target = match && 'path' in match ? match.path : null;
    if (norm && !target) {
      toast(match && 'ambiguous' in match
        ? `"${norm}" matches ${match.ambiguous.length} files (${match.ambiguous.join(', ')}) — pick one in the file tree`
        : deleted ? (isMine(went) ? `${norm} was deleted` : goneSentence(norm, branch, went).replace(/\.$/, ''))
          : `"${norm}" is not in this project`, 'error');
    }
    const open = target ?? (dl.line != null ? p.rootFile : null);
    if (open && f.some((e) => e.type === 'file' && e.path === open)) setActiveFile(open);
    // A line without a file means the root file; a line for a file that is
    // not here means nothing (line 12 of a missing chapter is not line 12 of main).
    const line = target || !norm ? dl.line : null;
    if (line != null && line > 0) {
      if (window.matchMedia(PHONE).matches) setSidebarHidden(true);
      // The pane for `open` mounts on the next render; poll briefly for it.
      const jump = (tries: number) => {
        const code = codeRef.current;
        if (code) {
          code.gotoLine(line, {
            flash: true,
            onClamped: (lines) => toast(`"${open}" has only ${lines} line${lines === 1 ? '' : 's'} — the link may be from an older typeset`),
          });
        } else if (tries < 40) setTimeout(() => jump(tries + 1), 50);
      };
      requestAnimationFrame(() => jump(0));
    }
    const next = new URLSearchParams(params);
    next.delete('file');
    next.delete('line');
    next.delete('reopen');
    next.delete('remote');
    setParams(next, { replace: true });
  };

  /** The project and branch whose open file the loader below has chosen:
   *  until it has, the file on screen belongs to the branch before. */
  const [openFor, setOpenFor] = useState('');
  useEffect(() => {
    // The branch's last PDF goes on screen as soon as the pane is there, marked
    // out of date: reading it is often why someone opens the project. The
    // listing is asked for beside the project, and used once the project
    // has opened.
    const doc = docRef.current;
    const lastRun = api.compileStatus(id, branch, doc);
    pdfThere.current = lastRun.then((s) => !!lastShown(s)?.pdfUrl, () => false);
    lastRun.then((s) => {
      if (s.accessibleMade) setAccessibleMade(`${id}::${branch}`);
      const run = lastShown(s);
      if (branchRef.current !== branch || docRef.current !== doc || !run?.pdfUrl || !mayShowOnOpen(shownRunIdRef.current, run.runId)) return;
      shownRunIdRef.current = run.runId;
      setCompile((c) => (c.result ? c : { ...c, result: run, trigger: 'adopted', outdated: true }));
    }).catch(() => { /* the on-open typeset, or ⌘S, brings the PDF instead */ });
    let over = false;
    const key = `${id}::${branch}`;
    if (opening.current.key !== key) opening.current = { key, left: activeFileRef.current };
    const again = listErrorRef.current?.key === key;
    const listed = api.listFiles(id, branch);
    listed.catch(() => { /* told below */ });
    (async () => {
      let refreshError: unknown;
      const p = await loadProject(again ? (err) => { refreshError = err; } : undefined);
      if (!p) {
        if (!over) { setListing(false); setListError((e) => e && { ...e, ...(refreshError ? { reason: reasonOf(refreshError) } : {}) }); }
        return;
      }
      try { await listed; } catch (err) {
        if (over) return;
        const { left } = opening.current;
        opening.current.left = null;
        // Not one opened since, from a comment or the PDF: someone may be typing in it.
        if (left && filesForRef.current !== key) setActiveFile((cur) => (cur === left ? null : cur));
        setListing(false);
        setListError({ key, reason: reasonOf(err), retry: !(err instanceof ApiError && err.status === 404) });
        return;
      }
      if (over) return;
      const heldFocus = !!listRetryRef.current && document.activeElement === listRetryRef.current;
      setListing(false);
      setListError(null);
      const f = await loadFiles(listed);
      const linkWent = await whereLinked(f);
      if (over) return;
      const last = lastOpenFile(id, branch);
      const first = (last && f.find((e) => e.type === 'file' && e.path === last)) || f.find((e) => e.path === p.rootFile) || f.find((e) => e.type === 'file' && e.path.endsWith('.tex')) || f.find((e) => isUserFile(e) && !e.binary);
      setActiveFile((cur) => (cur && f.some((e) => e.path === cur) ? cur : first?.path || null));
      setOpenFor(`${id}::${branch}`);
      // "Try again" is gone, and the focus with it; on a phone it would open the keyboard.
      if (heldFocus && !window.matchMedia(PHONE).matches) {
        const focus = (tries: number) => { if (codeRef.current) codeRef.current.focus(); else if (tries) setTimeout(() => focus(tries - 1), 50); };
        requestAnimationFrame(() => focus(40));
      }
      if (!first && window.matchMedia(PHONE).matches) setSidebarHidden(false);
      applyDeepLink(p, f, linkWent);
      applyReopen(p);
      setFilesLoaded(true);
      // One nudge per browser, on the first unlinked project opened: work on
      // it exists only on this server until it's published to a git host.
      // Per project, it sat over the Problems bar and the References panel's button
      // on every new project. Only the owner can publish, so only the owner
      // is nudged. (aldine.remoteNudged.<id> is what earlier versions set.)
      const owner = !authEnabled || !!p.isOwner;
      if (owner && !p.remote && !safeStorage.get('aldine.remoteNudged') && !safeStorage.get(`aldine.remoteNudged.${id}`)) {
        safeStorage.set('aldine.remoteNudged', '1');
        toast('This project is only on this server. Publish it to keep a synced copy.', 'info', { label: 'Publish…', testId: 'remote-nudge-publish', onClick: () => setPublishOpen(true) });
      }
    })();
    return () => { over = true; };
  }, [id, branch, loadTry]);
  const listFailed = listError?.key === `${id}::${branch}` ? listError : null;
  useEffect(() => {
    if (!listFailed?.retry) return;
    const t = setTimeout(() => setLoadTry((n) => n + 1), LIST_RETRY_MS);
    return () => clearTimeout(t);
  }, [listFailed]);
  useEffect(() => {
    if (activeFile && openFor === `${id}::${branch}`) rememberOpenFile(id, branch, activeFile);
  }, [id, branch, activeFile, openFor]);

  const doCompile = useCallback(async (attempt = 0, opts?: { reason?: 'agent'; draft?: boolean; clean?: boolean; trigger?: TypesetTrigger }) => {
    const clean = !!opts?.clean;
    const draft = !clean && !!opts?.draft;
    const trigger = opts?.trigger ?? 'user';
    if (guestRef.current) {
      try {
        const { result: run } = await api.compileStatus(id, branch, docRef.current);
        if (branchRef.current !== branch || docRef.current !== null || !run || !shouldAdoptRun(shownRunIdRef.current, run.runId, false)) return;
        shownRunIdRef.current = run.runId;
        setCompile({ status: run.ok ? 'ok' : 'error', result: run, trigger: 'adopted' });
      } catch { /* the PDF on screen stays */ }
      return;
    }
    if (noTexRef.current) {
      if (trigger === 'user' && !noTexShown.current) toast(NO_TEX, 'info', { key: 'no-tex' });
      return;
    }
    if (compilingRef.current) {
      pendingRef.current = true;
      if (!draft) pendingFullRef.current = true;
      if (clean) pendingCleanRef.current = true;
      pendingTriggerRef.current = strongerTrigger(pendingTriggerRef.current, trigger);
      return;
    }
    retryTimer.current = null;
    compilingRef.current = true;
    // The server flushes every edit it has when this run starts, so a local
    // auto-typeset still armed for them would only queue a second, no-op run.
    if (autoTimer.current && pendingSource.current === 'local' && cancelsArmedTypeset(lastLocalEditAt.current, Date.now())) {
      clearTimeout(autoTimer.current);
      autoTimer.current = null;
      pendingSource.current = null;
    }
    if (fullTimer.current) { clearTimeout(fullTimer.current); fullTimer.current = null; }
    // A typeset is where freshly typed \label/\cite content becomes relevant —
    // drop the client index caches so the next autocomplete/hover refetches
    // (cheap now: the server caches per content version).
    invalidateBibCache();
    invalidateLabelCache();
    setCompile((c) => ({ ...c, status: 'compiling' }));
    // A run someone asked for is read out when it ends, even with the outcome
    // before; an auto-typeset is read only when its outcome changes.
    if (trigger === 'user') setAnnounce('');
    const t0 = Date.now();
    const doc = docRef.current;
    try {
      const result = await api.compile(id, branch, opts?.reason, draft ? 'draft' : undefined, clean, doc);
      // The user may have switched branch or document while this ran: the
      // result belongs to the one it was asked for, not to whatever is on
      // screen now.
      if (branchRef.current !== branch || docRef.current !== doc) return;
      shownRunIdRef.current = result.runId;
      setCompile({ status: result.ok ? 'ok' : 'error', result, wallMs: Date.now() - t0, startedAt: t0, trigger });
      dismissToast('typeset-failed');
      if (result.needsFullRun) {
        fullTimer.current = setTimeout(() => { fullTimer.current = null; doCompile(0, { trigger: 'auto' }); }, FULL_AFTER_DRAFT_MS);
      }
    } catch (err: any) {
      if (branchRef.current !== branch || docRef.current !== doc) return;
      // A capacity rejection is the server being busy, not a broken document —
      // keep the busy state and retry with backoff instead of showing "Failed".
      if (/too many typesets/i.test(err?.message || '') && attempt < 3) {
        pendingRef.current = false; // the retry below also serves any queued request
        const retryOpts = pendingCleanRef.current ? { ...opts, clean: true } : opts;
        pendingCleanRef.current = false;
        retryTimer.current = setTimeout(() => doCompile(attempt + 1, retryOpts), 1500 * (attempt + 1));
        return;
      }
      // The server words "the compiler is down" itself (503); anything else
      // gets said what it was about.
      const message = err instanceof ApiError && err.status === 503 ? err.message : `Typesetting failed: ${err.message}`;
      // The document is not at fault: its last PDF stays, out of date.
      setCompile((c) => (c.result?.pdfUrl ? { ...c, status: 'error', outdated: true, requestError: message } : { status: 'error', result: null, requestError: message }));
      // One at a time: every pause while typing would add another.
      toast(message, 'error', { label: 'Try again', testId: 'typeset-retry', key: 'typeset-failed', onClick: () => doCompileRef.current() });
    } finally {
      compilingRef.current = false;
      if (pendingRef.current) {
        pendingRef.current = false;
        const full = pendingFullRef.current;
        pendingFullRef.current = false;
        const queuedClean = pendingCleanRef.current;
        pendingCleanRef.current = false;
        const queued = pendingTriggerRef.current ?? 'auto';
        pendingTriggerRef.current = null;
        // Through the ref: after a branch switch the queued request (often the
        // new branch's on-open typeset) belongs to the branch now on screen.
        setTimeout(() => doCompileRef.current(0, queuedClean ? { clean: true, trigger: queued } : full ? { trigger: queued } : { draft: draftRef.current, trigger: queued }), 400);
      }
    }
  }, [id, branch]);
  const doCompileRef = useRef(doCompile);
  doCompileRef.current = doCompile;

  /** Stop the branch's typeset, and the ones this tab has waiting behind it:
   *  a runaway macro would otherwise come straight back. */
  const stopTypeset = useCallback(async () => {
    pendingRef.current = false;
    pendingFullRef.current = false;
    pendingCleanRef.current = false;
    pendingTriggerRef.current = null;
    if (autoTimer.current) { clearTimeout(autoTimer.current); autoTimer.current = null; pendingSource.current = null; }
    if (fullTimer.current) { clearTimeout(fullTimer.current); fullTimer.current = null; }
    if (retryTimer.current) {
      // Waiting for a free slot, nothing running yet: the wait is the typeset.
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
      setCompile((c) => ({ ...c, status: c.result ? (c.result.ok ? 'ok' : 'error') : 'idle' }));
      return;
    }
    try {
      await api.stopCompile(id, branch);
    } catch (err: any) {
      toast(`Could not stop the typeset: ${err.message}`, 'error');
    }
  }, [id, branch, toast]);
  const [stoppable, setStoppable] = useState(false);
  useEffect(() => {
    if (compile.status !== 'compiling') { setStoppable(false); return; }
    const t = setTimeout(() => setStoppable(true), STOP_AFTER_MS);
    return () => clearTimeout(t);
  }, [compile.status]);

  /** The typeset a branch opens with, which brings the last run that the
   *  open put on screen up to date. */
  const openTypeset = useCallback(() => {
    doCompile(0, { trigger: 'open' });
  }, [doCompile]);

  const clearAgentWatchdog = useCallback(() => {
    if (agentWatchdog.current) { clearTimeout(agentWatchdog.current); agentWatchdog.current = null; }
  }, []);

  /** Arm the auto-typeset debounce. An agent write gets a longer delay so a
   *  typeset Claude issues itself (one model round trip) arrives first, and
   *  only the branch's elected client actually compiles — every tab arms, one
   *  runs, the rest adopt its result. */
  const armAutoTypeset = useCallback((source: TypesetSource) => {
    const delay = autoTypesetDelay({ source, auto: autoRef.current, hasTex: hasTexRef.current });
    if (delay == null) return;
    if (autoTimer.current) clearTimeout(autoTimer.current);
    clearAgentWatchdog();
    // Still typing: the full run waits until the next draft says it is owed.
    if (source === 'local' && fullTimer.current) { clearTimeout(fullTimer.current); fullTimer.current = null; }
    pendingSource.current = source;
    autoTimer.current = setTimeout(() => {
      autoTimer.current = null;
      const src = pendingSource.current;
      pendingSource.current = null;
      // Re-read the election here, not at arm time: a tab that closed since
      // the edit must not keep the branch's typeset to itself.
      if (src === 'agent' && signal.current && !signal.current.electedTypesetter()) return;
      if (src === 'agent' && !docRef.current) ownAgentRun.current = true;
      doCompile(0, src === 'agent' ? { reason: 'agent', trigger: 'auto' } : { draft: draftRef.current, trigger: 'auto' });
    }, delay);
  }, [doCompile, clearAgentWatchdog]);

  /** Auto-typeset ~2s after this client's own edits settle. Remote edits
   *  refresh the word count but never trigger a compile (the editing client
   *  compiles; N passive collaborators racing to rebuild the same PDF only
   *  starve the compile gate). An agent's edits are not a remote transaction
   *  anyone can attribute — they arrive as a branch-wide signal instead, on
   *  which exactly one client typesets. */
  const onDocChanged = useCallback((local: boolean) => {
    if (docWordsTimer.current) clearTimeout(docWordsTimer.current);
    docWordsTimer.current = setTimeout(refreshDocWords, 3000);
    if (treeChangesTimer.current) clearTimeout(treeChangesTimer.current);
    treeChangesTimer.current = setTimeout(() => setTreeChangesTick((v) => v + 1), TREE_CHANGES_DELAY_MS);
    if (!local) return;
    lastLocalEditAt.current = Date.now();
    armAutoTypeset('local');
  }, [armAutoTypeset, refreshDocWords]);

  useEffect(() => () => {
    if (autoTimer.current) clearTimeout(autoTimer.current);
    if (fullTimer.current) clearTimeout(fullTimer.current);
    if (agentWatchdog.current) clearTimeout(agentWatchdog.current);
    if (docWordsTimer.current) clearTimeout(docWordsTimer.current);
    if (treeChangesTimer.current) clearTimeout(treeChangesTimer.current);
  }, []);

  // The file tree's change marks, against the gutter's baseline: refetched
  // after a pause in anyone's typing, on a commit or checkpoint
  // (historyVersion), and when the file list changes.
  const [treeChanges, setTreeChanges] = useState<{ key: string; marks: Map<string, ChangeTreeMark> } | null>(null);
  useEffect(() => {
    if (!changeMarks) return;
    let live = true;
    const key = `${id}::${branch}`;
    api.baselineChanges(id, branch).then((r) => {
      if (!live) return;
      const marks = new Map<string, ChangeTreeMark>();
      for (const f of r.files) if (f.status !== 'deleted') marks.set(f.path, f.status);
      setTreeChanges({ key, marks });
    }, () => { /* the marks stay as they were */ });
    return () => { live = false; };
  }, [id, branch, changeMarks, historyVersion, files, treeChangesTick, project?.manualCommits]);
  const changeTreeMarks = changeMarks && treeChanges?.key === `${id}::${branch}` ? treeChanges.marks : undefined;

  // ---- agent session review (UX.md "Audit and undo") ----
  /** The agent's session on the branch, whichever file is open (the branch signal's awareness). */
  const [branchAgent, setBranchAgent] = useState<{ key: string; agent: BranchAgent } | null>(null);
  const liveAgent = branchAgent?.key === `${id}::${branch}` ? branchAgent.agent : null;
  const agentPresent = !!liveAgent || users.some((u) => u.isAgent);
  const unseen = useAgentUnseen(id, branch, authEnabled);
  const refreshUnseen = unseen.refresh;
  const agentTreeMarks = useMemo(() => {
    const marks = new Map<string, AgentTreeMark>();
    for (const p of unseen.paths) marks.set(p, 'changed');
    for (const f of liveAgent?.files ?? []) marks.set(f, 'live');
    return marks;
  }, [unseen.paths, liveAgent]);
  const agentPresentRef = useRef(agentPresent);
  agentPresentRef.current = agentPresent;
  const agentSessionStart = useRef<number | null>(null);
  const agentEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [agentReview, setAgentReview] = useState<{
    branch: string;
    files: string[];
    hashes: string[];
    commits: Array<{ hash: string; message: string; patch: string }>;
    /** When the commits being reviewed were made (the revert confirmation says so). */
    dates: string[];
    total: number;
    truncated: boolean;
  } | null>(null);
  /** The batch behind the review prompt on screen: a newer prompt replaces it
   *  (one key) and must take it along. */
  const reviewShown = useRef<AgentBatch | null>(null);
  const sinceVisit = useSinceVisit(id, branch, authEnabled && user ? (project ? !project.readOnly : null) : false);
  const { firstLook, committed: sinceCommitted, tellsOfAssistant, reviewed: sinceReviewed } = sinceVisit;
  /** Bumped when the page or the branch goes: a prompt still in flight for it is dropped. */
  const reviewGen = useRef(0);

  /** Records that this person has been shown Claude's work up to `head`.
   *  Without accounts there is no user to key a server row on, so the mark
   *  is the browser's. */
  const recordSeen = useCallback(async (head: string, kind: 'prompted' | 'acknowledged') => {
    if (!head) return;
    if (!authEnabled) {
      if (kind === 'acknowledged') markAcknowledged(id, branch, head); else markPrompted(id, branch, head);
      refreshUnseen();
      return;
    }
    // A failed write just means the prompt returns on the next open — the
    // audit surface fails open, never closed.
    await api.markAgentActivitySeen(id, branch, head, kind).catch(() => {});
    refreshUnseen();
  }, [id, branch, authEnabled, refreshUnseen]);

  /** One dialog for both prompts: the live session and the away check. */
  const openAgentReview = useCallback(async (entries: Array<{ hash: string; message: string; date?: string }>, total: number, onBranch: string): Promise<boolean> => {
    const shown = entries.slice(0, AGENT_REVIEW_MAX_COMMITS); // newest first
    try {
      const diffs = await Promise.all(shown.map((c) => api.commitDiff(id, c.hash)));
      // Read oldest first (the log is newest first): the story of the session.
      const commits = shown.map((c, i) => ({ hash: c.hash, message: c.message, patch: diffs[i].patch })).reverse();
      const files = [...new Set(commits.flatMap((c) => filesInPatch(c.patch)))];
      if (onBranch === branch) void sinceReviewed(shown.map((c) => c.hash));
      setAgentReview({ branch: onBranch, files, hashes: shown.map((c) => c.hash), commits, dates: shown.flatMap((c) => (c.date ? [c.date] : [])), total, truncated: total > shown.length });
      return true;
    } catch (err: any) {
      toast(`Could not load the assistant’s changes: ${err.message}`, 'error');
      return false;
    }
  }, [id, branch, toast, sinceReviewed]);

  // The server's start time, when awareness carries one: after a reload
  // mid-session the toast must still cover the commits made before it.
  const agentStartedAt = liveAgent?.startedAt ?? users.find((u) => u.isAgent)?.startedAt;
  useEffect(() => {
    if (agentPresent) {
      if (agentEndTimer.current) { clearTimeout(agentEndTimer.current); agentEndTimer.current = null; }
      if (agentSessionStart.current == null) agentSessionStart.current = agentStartedAt ?? Date.now();
      return;
    }
    if (agentSessionStart.current == null) return;
    // The session rides the branch's channel, whichever file is open; a
    // reconnect blips it out momentarily — only a sustained absence ends it.
    agentEndTimer.current = setTimeout(async () => {
      agentEndTimer.current = null;
      if (agentPresentRef.current || agentSessionStart.current == null) return;
      agentSessionStart.current = null;
      const gen = reviewGen.current;
      try {
        // The line over the editor tells of these edits: one notice, not two.
        if (await tellsOfAssistant()) { if (gen === reviewGen.current) bumpHistory(); return; }
        if (gen !== reviewGen.current) return;
        // From the person's mark, not the session start: acknowledging this
        // prompt moves the mark past everything before it, so Claude work they
        // have not reviewed yet must be in it too.
        const mark = authEnabled ? null : readSeen(id, branch);
        const res = await api.agentActivity(id, branch, mark && mark.head ? { head: mark.head, at: mark.at } : null);
        if (gen !== reviewGen.current || !res.commitCount) return;
        bumpHistory();
        const batch = reviewShown.current ? mergeAgentBatches(reviewShown.current, res, AGENT_REVIEW_MAX_COMMITS) : res;
        const n = batch.fileCount;
        const scope = batch.commitCount > batch.commits.length ? ` in ${batch.commitCount}${batch.truncated ? '+' : ''} commits` : '';
        reviewShown.current = batch;
        toast(`${agentName(batch.commits)} edited ${n} file${n === 1 ? '' : 's'}${scope}`, 'info', {
          label: 'Review',
          testId: 'agent-session-review',
          key: 'agent-review',
          // Arrives a minute after the last edit, when the person has usually
          // looked away — it must wait for them.
          sticky: true,
          onClick: () => { void (async () => { if (await openAgentReview(batch.commits, batch.commitCount, branch)) await recordSeen(batch.head, 'acknowledged'); })(); },
          onDismiss: () => { void recordSeen(batch.head, 'acknowledged'); },
          onExpire: () => { if (reviewShown.current === batch) reviewShown.current = null; },
        });
      } catch { /* history unavailable — nothing to review */ }
    }, 4000);
  }, [agentPresent, agentStartedAt, id, branch, authEnabled, toast, bumpHistory, openAgentReview, recordSeen, tellsOfAssistant]);
  // The prompt and the dialog describe one branch's commits: neither may
  // outlive the page or the branch, or Review and Revert act on another.
  useEffect(() => () => {
    reviewGen.current++;
    if (agentEndTimer.current) { clearTimeout(agentEndTimer.current); agentEndTimer.current = null; }
    agentSessionStart.current = null;
    dismissToast('agent-review');
    setAgentReview(null);
  }, [id, branch, dismissToast]);

  // ---- what others changed since this person last looked (docs/SINCE_LAST_VISIT.md) ----
  const [sinceOpen, setSinceOpen] = useState<SinceVisit | null>(null);
  const [sinceComments, setSinceComments] = useState(false);
  useEffect(() => () => setSinceOpen(null), [id, branch]);
  // The line came up while the assistant's notice waited: the line has its edits too.
  const lineHasAssistant = !!sinceVisit.since?.assistants.length;
  useEffect(() => { if (lineHasAssistant) dismissToast('agent-review'); }, [lineHasAssistant, dismissToast]);
  const showSince = useCallback(async (commentsFirst = false) => {
    setSinceComments(commentsFirst);
    // a link asks while the page has its first look, which may take over once
    const s = await sinceVisit.refresh() ?? (commentsFirst ? await sinceVisit.refresh() : undefined);
    if (s === undefined) return; // the branch was switched, or the page looked again meanwhile
    if (s && (hasNews(s) || s.count)) setSinceOpen(s);
    else toast(s ? 'Nobody else has changed anything since you last looked' : 'Could not load what changed. Try again.', s ? 'info' : 'error');
  }, [sinceVisit.refresh, toast]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Without `of`: what the line says. */
  const markSinceSeen = useCallback(async (of?: SinceVisit) => {
    setSinceOpen(null);
    let s: SinceVisit | null;
    try {
      s = of ?? await sinceVisit.markLine();
      if (of) await sinceVisit.markSeen(of);
    } catch (err) {
      toast(`Could not mark the changes as seen: ${err instanceof Error ? err.message : String(err)}`, 'error');
      return;
    }
    // the assistant's edits in it need no second notice
    if (s?.assistants.length) { dismissToast('agent-review'); void recordSeen(s.head, 'acknowledged'); }
  }, [sinceVisit.markSeen, sinceVisit.markLine, recordSeen, toast, dismissToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // The same prompt for whoever was not watching: Claude commits newer than
  // this person's last acknowledged visit, asked once per project+branch open.
  const awayCheckedRef = useRef('');
  const authorName = useRef(identity.name);
  authorName.current = identity.name;
  useEffect(() => {
    const key = `${id}::${branch}`;
    if (awayCheckedRef.current === key) return; // StrictMode double-mount, and re-entry on re-render
    awayCheckedRef.current = key;
    let cancelled = false;
    (async () => {
      try {
        const mark = authEnabled ? null : readSeen(id, branch);
        const res = await api.agentActivity(id, branch, mark && mark.head ? { head: mark.head, at: mark.at } : null);
        if (cancelled) return;
        if (!res.commitCount) {
          // Nothing to show, but the visit is what the next prompt's wording
          // ("while you were away") and the scan's lower bound key on.
          void recordSeen(res.head, 'acknowledged');
          return;
        }
        // A session still running is the live prompt's to report when it ends;
        // nothing is recorded, so the next open asks again. The server's
        // answer, not awareness: at mount no awareness has arrived yet.
        if (res.sessionActive || agentPresentRef.current) return;
        // The line over the editor tells of the assistant's edits beside
        // everyone else's: one notice, not two.
        if (authEnabled && (await firstLook())?.assistants.length) return;
        if (cancelled) return;
        const n = res.fileCount;
        // The dialog opens the newest commits only; a batch larger than that
        // says so here, and a scan that hit its ceiling reports a floor.
        const scope = res.commitCount > res.commits.length ? ` in ${res.commitCount}${res.truncated ? '+' : ''} commits` : '';
        const when = res.since ? 'while you were away' : 'in this project';
        reviewShown.current = res;
        toast(`${agentName(res.commits)} edited ${n} file${n === 1 ? '' : 's'}${scope} ${when}${peopleToo(res.people, authEnabled ? undefined : authorName.current)}`, 'info', {
          label: 'Review',
          testId: 'agent-away-review',
          // One review prompt at a time: a session ending replaces this one.
          key: 'agent-review',
          sticky: true,
          onClick: () => { void (async () => { if (await openAgentReview(res.commits, res.commitCount, branch)) await recordSeen(res.head, 'acknowledged'); })(); },
          onDismiss: () => { void recordSeen(res.head, 'acknowledged'); },
          onExpire: () => { if (reviewShown.current === res) reviewShown.current = null; },
        });
        // The mark advances to the head the answer was computed against, never
        // to a fresh HEAD: commits landing while the toast sits on screen stay unseen.
        void recordSeen(res.head, 'prompted');
      } catch { /* history unavailable — no prompt */ }
    })();
    return () => { cancelled = true; };
  }, [id, branch, authEnabled, toast, openAgentReview, recordSeen, firstLook]);

  const reverts = useReverts(id, branch);
  /** Places of a revert's list opened so far. */
  const [leftJumps, setLeftJumps] = useState(0);

  /** A revert reached the files: the history, the tree and the preview follow. */
  const afterRevert = useCallback(async () => {
    bumpHistory();
    // The preview followed Claude's edits (an agent write arms auto-typeset);
    // the revert reaches the editor as a remote transaction, which arms
    // nothing, so the PDF on screen would keep showing what was just undone.
    if (compile.result) {
      if (autoRef.current) doCompile();
      else setCompile((c) => (c.result ? { ...c, result: { ...c.result, pdfStale: true } } : c));
    }
    await loadFiles();
  }, [compile.result, doCompile, loadFiles, bumpHistory]);
  // a revert may run for half a minute: what follows it is what holds then
  const afterRevertRef = useRef(afterRevert);
  afterRevertRef.current = afterRevert;

  const leaveAsGuest = useCallback(async () => {
    const ok = await dialogs.confirm({
      title: `Leave “${project?.name ?? 'this project'}”?`,
      body: 'You stop being a guest here. To come back, open the share link again.',
      confirmLabel: 'Leave project',
    });
    if (!ok) return;
    try {
      await api.leaveAsGuest(id);
    } catch (err) {
      toast(`Could not leave the project: ${err instanceof Error ? err.message : String(err)}`, 'error');
      return;
    }
    navigate('/');
    setGuest(null);
  }, [id, project?.name]);

  const revertAgent = useCallback(async () => {
    if (!agentReview || reverts.reverting) return;
    const review = agentReview;
    const confirmed = await dialogs.confirm({
      title: 'Revert the assistant’s changes?',
      body: revertSummary({ commits: review.hashes.length, files: review.files.length, branch: review.branch, dates: review.dates, author: authEnabled ? identity.name : null }),
      confirmLabel: 'Revert the assistant’s changes',
      danger: true,
    });
    if (!confirmed) return;
    const of = { branch: review.branch, author: identity.name, after: (changed: boolean) => { if (changed) void afterRevertRef.current(); else bumpHistory(); } };
    const job: RevertJob = {
      ...of,
      // log order is newest-first — exactly what the revert endpoint expects.
      hashes: review.hashes,
      message: 'Revert the assistant’s edits',
      ask: project?.manualCommits ? () => askWaitingCommit(dialogs, id, [review.branch], { before: 'reverting the assistant’s edits', confirmLabel: 'Commit and revert' }) : undefined,
      key: 'agent-reverted',
      testId: 'agent-reverted',
      say: {
        did: 'The assistant’s edits are reverted',
        failed: 'Could not revert the assistant’s edits',
        done: (r) => `Reverted the assistant’s edits${r.author ? ` as ${r.author}` : ''}${r.left ? `, except in ${places(r.left.length)}` : ''}`,
        nothing: 'Nothing to revert — these changes were already undone',
      },
      // The revert is one commit; reverting it brings Claude's edits back.
      undo: {
        label: 'Undo',
        job: (hash) => ({
          ...of,
          hashes: [hash],
          message: 'Bring back the assistant’s edits',
          back: true,
          key: 'agent-revert',
          testId: 'agent-revert-undo',
          say: {
            did: 'The assistant’s edits are back',
            failed: 'Could not undo the revert',
            done: () => 'The assistant’s edits are back',
            nothing: 'Nothing to undo — the assistant’s edits are already back',
          },
        }),
      },
    };
    if (await reverts.run(job)) setAgentReview((r) => (r === review ? null : r));
  }, [agentReview, id, identity, authEnabled, dialogs, bumpHistory, project?.manualCommits, reverts.reverting, reverts.run]);

  /** Claude's commits on this branch whatever the review mark says: the way
   *  back to a session whose prompt is long gone. */
  const reviewClaudeEdits = useCallback(async () => {
    try {
      const res = await api.agentActivity(id, branch, null, true);
      if (!res.commitCount) { toast(`No assistant has edited ${branch}`, 'info'); return; }
      if (await openAgentReview(res.commits, res.commitCount, branch)) await recordSeen(res.head, 'acknowledged');
    } catch (err: any) {
      toast(`Could not load the assistant’s edits: ${err.message}`, 'error');
    }
  }, [id, branch, toast, openAgentReview, recordSeen]);

  const toggleAuto = () => {
    const next = !auto;
    setAuto(next);
    safeStorage.set('aldine.autoTypeset', next ? '1' : '0');
  };

  const switchBranch = (name: string) => {
    setParams(name === 'main' ? {} : { branch: name });
    say(`Switched to ${name}`);
  };
  // The branch can also change through the URL (Back/Forward), not only
  // through switchBranch, and the preview belongs to the old one either way.
  useEffect(() => {
    branchRef.current = branch;
    setCompile({ status: 'idle', result: null });
    shownRunIdRef.current = undefined;
    setAgentTypesetting(false);
    clearAgentWatchdog();
    pendingSource.current = null;
    ownAgentRun.current = false;
  }, [id, branch, clearAgentWatchdog]);

  // The preview turned to another document: its last PDF at once, marked out of
  // date, then a typeset. A branch switch has the reset above.
  const previewed = useRef({ key: docKey, doc: otherDoc });
  useEffect(() => {
    const was = previewed.current;
    previewed.current = { key: docKey, doc: otherDoc };
    if (was.key !== docKey || was.doc === otherDoc) return;
    if (fullTimer.current) { clearTimeout(fullTimer.current); fullTimer.current = null; }
    if (retryTimer.current) { clearTimeout(retryTimer.current); retryTimer.current = null; }
    shownRunIdRef.current = undefined;
    setAgentTypesetting(false);
    clearAgentWatchdog();
    setCompile({ status: compilingRef.current ? 'compiling' : 'idle', result: null });
    if (changingRoot.current) return;
    api.compileStatus(id, branch, otherDoc).then((s) => {
      const run = lastShown(s);
      if (branchRef.current !== branch || docRef.current !== otherDoc || !run?.pdfUrl || !mayShowOnOpen(shownRunIdRef.current, run.runId)) return;
      shownRunIdRef.current = run.runId;
      setCompile((c) => (c.result ? c : { ...c, result: run, trigger: 'adopted', outdated: true }));
    }).catch(() => { /* the typeset below brings the PDF */ });
    doCompileRef.current();
  }, [id, branch, docKey, otherDoc, clearAgentWatchdog]);

  const saveName = useCallback(async (name: string) => {
    try {
      const p = await api.patchProject(id, { name: name.trim() });
      setProject((prev) => (prev ? { ...prev, name: p.name } : prev));
    } catch (err: any) {
      toast(`Could not rename: ${err.message}`, 'error');
      throw err;
    }
  }, [id, toast]);

  const renameProject = async (el: HTMLElement, name: string) => {
    if (!project || !name.trim() || name === project.name) return;
    // The name lives in a contentEditable React doesn't control, so a
    // rejected rename would otherwise leave the refused text on screen.
    await saveName(name).catch(() => { el.textContent = project.name; });
  };

  /** `typeset`: run one now, not only when a PDF is on screen. */
  const setRootFile = useCallback(async (path: string, opts?: { typeset?: boolean }) => {
    if (!project) return;
    if (path === project.rootFile) { if (opts?.typeset) doCompile(); return; }
    const before = project.rootFile;
    const otherShown = docRef.current !== null;
    changingRoot.current = true;
    // The select is controlled: follow the choice now, roll back if refused.
    setProject((prev) => (prev ? { ...prev, rootFile: path } : prev));
    try {
      await api.patchProject(id, { rootFile: path });
      toast(`Main document is now ${path}`, 'ok');
      // A PDF on screen was typeset from the old main document.
      changingRoot.current = false;
      chooseDocument(null);
      if (opts?.typeset || compile.result || otherShown) doCompile();
      loadProject();
    } catch (err: any) {
      changingRoot.current = false;
      setProject((prev) => (prev ? { ...prev, rootFile: before } : prev));
      toast(`Could not change the main document: ${err.message}`, 'error');
    }
  }, [id, project, compile.result, loadProject, doCompile, toast, chooseDocument]);

  const setStopOnFirstError = useCallback(async (on: boolean) => {
    if (!project || on === !!project.stopOnFirstError) return;
    // The switch is controlled: flip it now so it follows the click, and
    // roll back if the server refuses.
    setProject((prev) => (prev ? { ...prev, stopOnFirstError: on } : prev));
    try {
      await api.patchProject(id, { stopOnFirstError: on });
      toast(on ? 'Typesetting now stops at the first error' : 'Typesetting now runs to the end and lists the errors', 'ok');
    } catch (err: any) {
      setProject((prev) => (prev ? { ...prev, stopOnFirstError: !on } : prev));
      toast(`Could not change the setting: ${err.message}`, 'error');
    }
  }, [id, project, toast]);

  const setAgentSync = useCallback(async (on: boolean) => {
    if (!project || on === !!project.agentSync) return;
    setProject((prev) => (prev ? { ...prev, agentSync: on } : prev));
    try {
      await api.patchProject(id, { agentSync: on });
      toast(on ? 'Assistants can now push and pull this project when asked' : 'Assistants can no longer push or pull this project', 'ok');
    } catch (err: any) {
      setProject((prev) => (prev ? { ...prev, agentSync: !on } : prev));
      toast(`Could not change it: ${err.message}`, 'error');
    }
  }, [id, project, toast]);
  const setAgentAccept = useCallback(async (on: boolean) => {
    if (!project || on === !!project.agentAccept) return;
    setProject((prev) => (prev ? { ...prev, agentAccept: on } : prev));
    try {
      await api.patchProject(id, { agentAccept: on });
      toast(on ? 'Assistants can now accept suggestions in this project when asked' : 'Only people can now accept suggestions in this project', 'ok');
    } catch (err: any) {
      setProject((prev) => (prev ? { ...prev, agentAccept: !on } : prev));
      toast(`Could not change it: ${err.message}`, 'error');
    }
  }, [id, project, toast]);
  const setPdfCheck = useCallback(async (mode: 'auto' | 'on-demand' | null) => {
    if (!project || mode === (project.pdfCheck ?? null)) return;
    const before = project.pdfCheck;
    setProject((prev) => (prev ? { ...prev, pdfCheck: mode ?? undefined } : prev));
    try {
      await api.patchProject(id, { pdfCheck: mode });
      const now = mode ?? project.pdfCheckDefault;
      toast(now === 'auto' ? 'The typeset PDF is now checked after every typeset' : 'The typeset PDF is now checked only when you ask', 'ok');
    } catch (err: any) {
      setProject((prev) => (prev ? { ...prev, pdfCheck: before } : prev));
      toast(`Could not change the setting: ${err.message}`, 'error');
    }
  }, [id, project, toast]);

  const setManualCommits = useCallback(async (on: boolean) => {
    if (!project || on === !!project.manualCommits) return;
    setProject((prev) => (prev ? { ...prev, manualCommits: on } : prev));
    try {
      await api.patchProject(id, { manualCommits: on });
      toast(on ? 'Edits now wait for your commit in History' : 'Edits now commit automatically', 'ok');
    } catch (err: any) {
      setProject((prev) => (prev ? { ...prev, manualCommits: !on } : prev));
      toast(`Could not change the setting: ${err.message}`, 'error');
    }
  }, [id, project, toast]);

  const setEngine = useCallback(async (engine: string) => {
    if (!project || engine === project.engine) return;
    const before = project.engine;
    setProject((prev) => (prev ? { ...prev, engine } : prev));
    try {
      await api.patchProject(id, { engine });
      // A PDF on screen was typeset with the old engine — rebuild it.
      if (compile.result) doCompile();
      loadProject();
    } catch (err: any) {
      setProject((prev) => (prev ? { ...prev, engine: before } : prev));
      toast(`Could not change the engine: ${err.message}`, 'error');
    }
  }, [id, project, compile.result, loadProject, doCompile, toast]);

  const jumpToLine = (line: LineTarget | null, file?: string) => {
    if (line == null || !project) return;
    const target = projectFileFor(files, file) || otherDoc || project.rootFile;
    if (activeFile !== target) setActiveFile(target);
    requestAnimationFrame(() => setTimeout(() => codeRef.current?.gotoLine(line), 60));
  };

  /** Opens `file` and changes it as `edit` says; false when it was not ready in time (then nothing changes later either) or takes no change. */
  const editInFile = (file: string, edit: (text: string) => TextChange[] | null): Promise<boolean> => new Promise((resolve) => {
    let given = false;
    const giveUp = setTimeout(() => { given = true; resolve(false); }, 15_000);
    let asked = false;
    const run = () => codeRef.current?.editDocument((text) => { const changes = given ? null : edit(text); asked = !!changes?.length; return changes; }, (changed) => { if (!given) { clearTimeout(giveUp); resolve(changed || !asked); } });
    if (activeFile === file && !previewing) { run(); return; }
    setActiveFile(file);
    requestAnimationFrame(() => setTimeout(run, 60));
  });

  const goToLeft = (p: LeftPlace) => {
    if (phone) setSidebarHidden(true);
    revealRef.current('editor');
    if (isWholeFile(p)) openFile(p.file);
    else jumpToLine((text) => findLeft(text, p), p.file);
  };

  /**
   * XeLaTeX with a font that has Greek and math symbols: the root file's
   * preamble gets it through its open document (one undo step), then the
   * engine changes and the PDF is typeset again.
   */
  const typesetWithUnicodeFont = () => {
    if (!project) return;
    const root = otherDoc ?? project.rootFile;
    let plan: UnicodeFontPlan | null = null;
    const edit = () => codeRef.current?.editDocument((text) => {
      plan = unicodeFontPlan(text);
      return plan.kind === 'edit' ? plan.changes : null;
    }, () => {
      const done = plan as UnicodeFontPlan | null;
      if (done?.kind === 'manual') toast(`To print these characters with XeLaTeX, change line ${done.line} of ${root}, ${done.text}: load it only for pdfLaTeX, with \\usepackage{iftex} before it and \\ifPDFTeX … \\fi around it.`, 'error');
      else if (done?.kind === 'keep') toast('This document sets its own main font, so only the engine changed. A warning names each character the font lacks.');
      void setEngine('xelatex');
    });
    if (activeFile !== root) {
      setActiveFile(root);
      requestAnimationFrame(() => setTimeout(edit, 60));
    } else edit();
  };

  const insertAtCursor = useCallback((text: string) => codeRef.current?.insertAtCursor(text), []);
  // A citation belongs in a TeX source: not in a .bib, a preview, or nothing.
  const insertCitation = useCallback((key: string) => (activeFile && /\.(tex|ltx)$/i.test(activeFile) && codeRef.current?.insertCitation(key)) || false, [activeFile]);

  /** A label at the cursor in the paper, and the \changedat that prints its page and line on the clipboard. */
  const referToPlace = async () => {
    const file = activeFile;
    if (!project || !file || !/\.(tex|ltx)$/i.test(file)) { toast('Open the paper and put the cursor where the change is.'); return; }
    try {
      const [labels, root] = await Promise.all([api.labels(id, branch), api.readFile(id, branch, project.rootFile)]);
      let done: Refer | null = null;
      const could = codeRef.current?.insertFor((doc, caret) => {
        if (isLetter(doc)) { done = { refused: 'This is the letter. Open the paper and put the cursor where the change is.' }; return null; }
        const taken = new Set([...labels.map((l) => l.label), ...[...doc.matchAll(/\\(?:line)?label\s*\{([^{}]*)\}/g)].map((m) => m[1])]);
        const as = file === project.rootFile ? 'text' : readAs(root, file);
        done = as === 'other' || as === 'twice' ? { refused: as === 'twice' ? TWICE : NOT_HERE } : referHere(doc, caret, as === 'text' && hasLineNumbers(root, doc), taken, root);
        return 'refused' in done ? null : done;
      });
      const r = done as Refer | null;
      if (!could || !r) { toast('This file cannot be changed here right now.', 'error'); return; }
      if ('refused' in r) { toast(r.refused); return; }
      const text = `\\changedat{${r.label}}`;
      const what = isLineLabel(r.label) ? 'page and line' : 'the page';
      const copied = await navigator.clipboard.writeText(text).then(() => true, () => false).catch(() => false);
      toast(`${copied ? `Copied ${text}. Paste it` : `Write ${text}`} into your answer: it prints ${what} of this place.`, 'ok', { label: 'Show the points', testId: 'refer-show', onClick: () => { setSidebar(false); setTab('revision'); } });
    } catch (err: any) {
      toast(`Could not set a label here: ${err.message}`, 'error');
    }
  };

  // ---- Format document (latexindent on the compile service) ----
  const formatting = useRef(false);
  const formatDocument = useCallback(async () => {
    const file = activeFile;
    if (!file || formatting.current) return;
    if (!FORMATTABLE.test(file)) {
      toast(`Format document works on .tex, .sty, .cls and .bib files; latexindent can’t format ${file.split('/').pop()}`);
      return;
    }
    if (project?.readOnly || (authEnabled && project?.canEdit === false)) {
      toast('You can view this project, not change it, so it can’t be formatted here');
      return;
    }
    formatting.current = true;
    try {
      const result = await codeRef.current?.formatDocument((text, indent) => api.formatDocument(id, branch, file, text, indent).then((r) => r.text));
      if (result === 'formatted') toast(`Formatted ${file.split('/').pop()} with latexindent`, 'ok');
      else if (result === 'unchanged') toast('Already formatted');
      else if (result === 'stale') toast('The document changed while it was being formatted, so nothing was applied. Run Format document again.', 'error');
      else if (result === null && codeRef.current) toast('The document isn’t ready to format yet. Try again once it has opened.');
    } catch (err: any) {
      toast(err?.message || 'Could not format the document', 'error');
    } finally {
      formatting.current = false;
    }
  }, [activeFile, id, branch, toast, project?.readOnly, project?.canEdit, authEnabled]);

  // ---- review comments ----
  const commentsKey = useRef('');
  commentsKey.current = `${id}::${branch}`;
  /** The branch `comments` are of: until its own arrive, those of the one before stand. */
  const [commentsFor, setCommentsFor] = useState('');
  const branchNames = useMemo(() => project?.branches.map((b) => b.name), [project?.branches]);
  const loadComments = useCallback(async () => {
    const got = await api.comments(id, branch).catch(() => null);
    // the branch may have changed meanwhile: its own list is on the way
    if (commentsKey.current !== `${id}::${branch}`) return;
    setComments(got ?? []);
    setCommentsFor(`${id}::${branch}`);
    setCommentsLoad(got ? 'ok' : 'error');
  }, [id, branch]);
  useEffect(() => { setCommentsLoad('loading'); loadComments(); }, [id, branch]);
  // live-sync: re-fetch when any collaborator changes comments
  const bumpComments = useCommentSignal(id, branch, loadComments, session);
  const hasComments = useRef(false);
  hasComments.current = comments.length > 0;
  // The file list is a REST snapshot. The server bumps this signal whenever
  // the branch's files change on disk (another tab, a collaborator, the agent
  // API, a pull), and a tab coming back to the foreground refetches anyway.
  const onFilesChanged = useCallback(() => { loadFiles(); bumpHistory(); if (hasComments.current) void loadComments(); }, [loadFiles, bumpHistory, loadComments]);
  // The branch reports the agent's run instead of every tab rebuilding it:
  // fetched once when the run finishes, never polled.
  const adoptLatestRun = useCallback(async () => {
    // Read once per finished run, so the flag never outlives the run it names.
    const mine = ownAgentRun.current;
    ownAgentRun.current = false;
    if (compilingRef.current) return; // our own newer run is coming
    let st;
    try { st = await api.compileStatus(id, branch, docRef.current); } catch { return; }
    if (branchRef.current !== branch || docRef.current) return;
    // This node remembers no run (a restart between start and finish, or a
    // sibling node served it) — take it ourselves, unless the run it forgot
    // is the one we just made.
    if (!st.result) { if (!mine) armAutoTypeset('agent'); return; }
    if (!shouldAdoptRun(shownRunIdRef.current, st.result.runId, compilingRef.current)) return;
    shownRunIdRef.current = st.result.runId;
    // No wallMs: the status line falls back to the run's own durationMs.
    setCompile({ status: st.result.ok ? 'ok' : 'error', result: st.result, trigger: 'adopted' });
  }, [id, branch, armAutoTypeset]);
  /** A co-author's typeset finished: with auto-typeset on, the preview follows
   *  the text this tab already shows them typing, without a run of its own. */
  const onTypesetFinished = useCallback(async () => {
    if (compilingRef.current) return; // our own run is the newer one
    let st;
    const doc = docRef.current;
    try { st = await api.compileStatus(id, branch, doc); } catch { return; }
    if (branchRef.current !== branch || docRef.current !== doc || !st.result || compilingRef.current) return;
    if (st.mainDocument && st.mainDocument !== mainRef.current) void loadProject();
    const follows = autoRef.current || guestRef.current;
    if (follows && shouldAdoptRun(shownRunIdRef.current, st.result.runId, false)) {
      shownRunIdRef.current = st.result.runId;
      setCompile({ status: st.result.ok ? 'ok' : 'error', result: st.result, trigger: 'adopted' });
    }
    // Only said, never typeset for: a typeset that another document's typeset
    // starts could start that one again, in another tab, without end.
    if (st.numbersOld) setCompile((c) => (c.result ? { ...c, outdated: 'numbers' } : c));
  }, [id, branch, loadProject]);
  // Someone else made another document the main one: its typeset says so.
  useEffect(() => {
    const typeset = compile.result?.rootFile;
    if (typeset && !docRef.current && mainRef.current && typeset !== mainRef.current && !changingRoot.current) void loadProject();
  }, [compile.result, loadProject]);
  const onAgentWrite = useCallback(() => armAutoTypeset('agent'), [armAutoTypeset]);
  const onCommitted = useCallback(() => { bumpHistory(); refreshUnseen(); sinceCommitted(); }, [bumpHistory, refreshUnseen, sinceCommitted]);
  const onAgent = useCallback((agent: BranchAgent | null) => setBranchAgent(agent ? { key: `${id}::${branch}`, agent } : null), [id, branch]);
  const onAgentTypesetStarted = useCallback(() => {
    // Auto-typeset off means the preview moves only when this person asks:
    // no status line, no adoption of Claude's run.
    // The run is one of the main document: a preview of another one keeps its own timer.
    if (!autoRef.current || docRef.current) return;
    setAgentTypesetting(true);
    // The run flushed the branch's docs when it started, so it covers every
    // edit this client has seen; a second run would only rebuild the same PDF.
    // A timer this person's own typing armed is left alone — their keystrokes
    // may still be in flight and their compile is theirs.
    if (pendingSource.current === 'agent') {
      if (autoTimer.current) clearTimeout(autoTimer.current);
      autoTimer.current = null;
      pendingSource.current = null;
    }
    clearAgentWatchdog();
    agentWatchdog.current = setTimeout(() => {
      agentWatchdog.current = null;
      setAgentTypesetting(false); // the run it announced is not coming
      armAutoTypeset('agent');
    }, AGENT_RUN_WATCHDOG_MS);
  }, [armAutoTypeset, clearAgentWatchdog]);
  const onAgentTypesetFinished = useCallback(() => {
    setAgentTypesetting(false);
    clearAgentWatchdog();
    if (docRef.current) { void onTypesetFinished(); return; }
    if (!autoRef.current) return;
    void adoptLatestRun();
  }, [adoptLatestRun, onTypesetFinished, clearAgentWatchdog]);
  const [remoteTick, setRemoteTick] = useState(0);
  const onRemoteChanged = useCallback(() => setRemoteTick((n) => n + 1), []);
  const [typesetWaiting, setTypesetWaiting] = useState(false);
  const signalHandle = useBranchSignal(
    id, branch,
    { onFilesChanged, onAgentWrite, onAgentTypesetStarted, onAgentTypesetFinished, onTypesetFinished, onCommitted, onRemoteChanged, onTypesetWaiting: setTypesetWaiting, onRoster: setPeers, onAgent },
    auto && hasTex,
    session,
    { name: identity.name, color: identity.color, avatar: 'avatar' in identity ? identity.avatar : undefined, file: activeFile },
    otherDoc,
  );
  signal.current = signalHandle;
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') loadFiles(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadFiles]);
  /** Paths this browser's other windows deleted a moment ago: their removal is no one else's. */
  const removedNearby = useRef(new Map<string, number>());
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(DELETES_CHANNEL);
    ch.onmessage = (e: MessageEvent<{ project?: string; branch?: string; path?: string }>) => {
      if (e.data?.project === id && e.data.branch === branch && typeof e.data.path === 'string') removedNearby.current.set(e.data.path, Date.now());
    };
    return () => ch.close();
  }, [id, branch]);

  // figure previews in Visual mode ask only for files that exist
  useEffect(() => {
    setVisualFiles(id, branch, files.filter((f) => f.type === 'file'));
  }, [id, branch, files]);
  // a paste in Visual writes Unicode math as commands for pdfLaTeX
  useEffect(() => { setVisualEngine(project?.engine ?? null); }, [project?.engine]);
  // \includegraphics{ and \input{ complete these paths, and the macros come from these files
  useEffect(() => {
    if (filesFor === `${id}::${branch}`) setCompletionFiles(id, branch, project?.rootFile, files, pathsFromTop);
  }, [id, branch, files, filesFor, project?.rootFile, pathsFromTop]);
  /** The .tex files that typeset on their own, for the main-document setting. */
  const [mainDocs, setMainDocs] = useState<{ key: string; paths: string[] } | null>(null);
  useEffect(() => {
    const key = `${id}::${branch}`;
    if (filesFor !== key) return;
    let live = true;
    mainDocuments(id, branch).then((paths) => { if (live) setMainDocs({ key, paths }); }, () => {});
    return () => { live = false; };
  }, [id, branch, files, filesFor]);

  // The docs kept for files left earlier (editor/docCache) are this branch's
  // files only: a kept doc of a file the branch no longer has goes to disk
  // again with the next flush, and another branch's deletions never reach
  // this tab. One holding edits the server lacks
  // stays until it has them (editor/unsentDocs).
  useEffect(() => {
    if (filesFor !== `${id}::${branch}`) return;
    const here = new Set(files.filter((f) => f.type === 'file').map((f) => `${id}::${branch}::${f.path}`));
    closeParkedDocs((name) => here.has(name));
  }, [id, branch, files, filesFor, activeFile]);
  useEffect(() => () => closeParkedDocs(() => false, true), []);

  // "Can view": the files are as read-only as a showcase's, comments are not.
  const viewOnly = authEnabled && project?.canEdit === false && !project.readOnly;
  const locked = !!project?.readOnly || viewOnly;
  // Without accounts no sign-in answer says that the project became read-only.
  useEffect(() => { if (refused && !locked) void loadProject(); }, [refused, locked, loadProject]);
  // "Can view" reads and typesets; it neither comments nor replies.
  const noComments = !!project?.readOnly || (viewOnly && project?.role === 'view');
  /** What a suggestion's card in the text offers: what its card in the Comments panel does. */
  const canAccept = !!project && !locked;
  const canDismiss = !!project && !noComments;

  // The server refuses a document while its file is deleted, and nothing asks
  // again on a socket that stays up. Asked for only when the file is there:
  // this tab's copy would write a deleted one back.
  const unopened = !!activeFile && sync?.key === paneKey && !sync.state.connected && sync.state.online;
  useEffect(() => {
    if (!unopened || !activeFile || deletedOpen) return;
    let live = true;
    const t = setInterval(() => {
      api.listFiles(id, branch).then((fs) => { if (!live) return; if (fs.some((f) => f.path === activeFile)) codeRef.current?.reconnectRefused(); else void loadFiles(); }, () => { /* no answer: next time */ });
    }, REFUSED_RETRY_MS);
    return () => { live = false; clearInterval(t); };
  }, [unopened, id, branch, activeFile, deletedOpen, loadFiles]);
  const askAgain = !!deletedOpen?.unanswered;
  useEffect(() => {
    if (!askAgain) return;
    const t = setInterval(() => void loadFiles(), REFUSED_RETRY_MS);
    return () => clearInterval(t);
  }, [askAgain, loadFiles]);

  // push this file's comment ranges into the editor as highlight decorations
  useEffect(() => {
    if (!activeFile) return;
    const ranges = comments
      .filter((c) => c.file === activeFile && c.branch === branch && !c.decision?.project)
      .map((c) => ({ id: c.id, anchor: c.anchor, resolved: c.resolved, ...(c.madeOn === undefined ? { suggestion: c.suggestion, tracked: c.tracked } : {}), author: c.author, body: c.body, replies: c.replies.length, at: c.createdAt, canAccept, canDismiss }));
    requestAnimationFrame(() => codeRef.current?.setCommentRanges(ranges));
  }, [comments, activeFile, branch, canAccept, canDismiss]);
  useEffect(() => setActiveComment(null), [activeFile]);
  // The open file's comments are placed by the editor as the text changes,
  // the others' by the server when the list is read.
  const [livePlaces, setLivePlaces] = useState<{ file: string; places: CommentPlaces } | null>(null);
  const onCommentPlaces = useCallback((places: CommentPlaces) => { if (activeFile) setLivePlaces({ file: activeFile, places }); }, [activeFile]);
  const placedComments = useMemo(() => comments.map((c) => {
    const p = livePlaces && livePlaces.file === c.file && c.file === activeFile && c.branch === branch ? livePlaces.places.get(c.id) : undefined;
    if (!p) return c;
    return 'lost' in p ? { ...c, at: undefined, lost: p.lost, guess: undefined, changed: undefined } : { ...c, at: { from: p.from, to: p.to, line: c.at?.line ?? 0 }, lost: undefined, guess: p.guess, changed: p.changed };
  }), [comments, livePlaces, activeFile, branch]);
  useEffect(() => { if (tab === 'review') void loadComments(); }, [tab, loadComments]);

  const commentOnPdfRef = useRef<(sel: PdfSelection) => Promise<void>>(async () => {});
  const startComment = useCallback(() => {
    if (!activeFile || project?.readOnly) return;
    if (authEnabled && project?.role === 'view') { toast('You can view this project, not comment on it. Ask its owner for review access.', 'info'); return; }
    const inPdf = pdfRef.current?.selected();
    if (inPdf) { void commentOnPdfRef.current(inPdf); return; }
    const sel = codeRef.current?.getSelection();
    if (!sel) { toast(`Select the words you want to comment on, in the text or in the PDF. Then choose ${commentLabel} again.`, 'info'); return; }
    setComposing(sel);
  }, [activeFile, project?.readOnly, project?.role, authEnabled, toast, commentLabel]);

  const openCommentInReview = useCallback((cid: string) => {
    linkHolds.current = null;
    setTab('review');
    setSidebar(false);
    markComment(cid);
  }, [setSidebar, markComment]);

  // The composer closes only once the server has the comment: a refusal
  // leaves it open with the text, and Comment tries again.
  // One that can never succeed, as the selected text has changed, closes it and
  // keeps what was written for the next comment in this file.
  const commentDrafts = useRef(new Map<string, CommentDraft>());
  const draftKey = `${id}::${branch}::${activeFile}`;
  const submitComment = useCallback(async (body: string, suggestion?: string, mentions?: string[]) => {
    if (!composing || !activeFile) return;
    let made: Comment;
    try {
      made = await api.addComment(id, { branch, file: activeFile, anchor: composing, body, suggestion, author: identity.name, ...(mentions?.length ? { mentions } : {}) });
    } catch (err: any) {
      if (err instanceof ApiError && err.body?.reason === 'text_changed') {
        commentDrafts.current.set(draftKey, { body, suggestion });
        setComposing(null);
        toast('The text you selected has changed, so the comment was not added. What you wrote is kept: select the text again and add the comment.', 'error');
        return;
      }
      toast(`Could not save the comment: ${err.message}. It is still in the box: press Comment to try again.`, 'error');
      throw err;
    }
    commentDrafts.current.delete(draftKey);
    setComposing(null);
    setTab('review');
    // Without the list on screen nothing else shows that the comment was taken.
    if (sidebarNow.current.hidden) toast('Comment added. Everyone in this project can see it.', 'ok', { label: 'Show', testId: 'comment-added-show', onClick: () => { setLinkedComment(made.id); openCommentInReview(made.id); } });
    await loadComments();
    bumpComments();
  }, [composing, id, branch, activeFile, draftKey, identity, loadComments, bumpComments, toast, openCommentInReview]);

  /** A question for the project's people being written; `on` is its passage, null for the whole project. */
  const [asking, setAsking] = useState<{ on: { file: string; anchor: Anchor } | null } | null>(null);
  const startDecision = useCallback(() => {
    const sel = codeRef.current?.getSelection();
    setAsking({ on: sel && activeFile ? { file: activeFile, anchor: sel } : null });
  }, [activeFile]);
  const submitDecision = useCallback(async (decision: DecisionDraft) => {
    if (!asking) return;
    try {
      await api.askDecision(id, { branch, ...(asking.on ?? {}), decision, author: identity.name });
    } catch (err: any) {
      if (err instanceof ApiError && err.body?.reason === 'text_changed') {
        // the passage cannot be asked about any more; the question can
        setAsking({ on: null });
        toast('The text you selected has changed. Your question is now about the whole project: press Ask to send it that way.', 'error');
        throw err;
      }
      toast(`Could not ask for the decision: ${err.message}. It is still in the form.`, 'error');
      throw err;
    }
    setAsking(null);
    setTab('review');
    await loadComments();
    bumpComments();
  }, [asking, id, branch, identity, loadComments, bumpComments, toast]);
  const decideComment = useCallback(async (c: Comment, choice: DecisionChoice) => {
    try {
      await api.decide(id, c.id, choice, identity.name);
    } catch (err: any) {
      toast(err.code === 'decided' ? `${err.message} Yours was not saved.` : `Could not save the decision: ${err.message}`, 'error');
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) void loadComments();
      throw err;
    }
    await loadComments();
    bumpComments();
  }, [id, identity, loadComments, bumpComments, toast]);

  const replyToComment = useCallback(async (c: Comment, body: string, mentions?: string[]) => {
    try {
      await api.replyComment(id, c.id, body, identity.name, mentions);
    } catch (err: any) {
      toast(`Could not save the reply: ${err.message}. It is still in the box: press Reply to try again.`, 'error');
      throw err;
    }
    await loadComments();
    bumpComments();
  }, [id, identity, loadComments, bumpComments, toast]);
  // Who a comment can @mention or be assigned to: accounts only, never a guest's view.
  const people = useProjectPeople(id, authEnabled ? user?.id : undefined, comments, users, [...peers, { name: identity.name }]);
  const assignComment = useCallback(async (c: Comment, to: string | null) => {
    try {
      await api.assignComment(id, c.id, to);
    } catch (err: any) {
      toast(`Could not assign the comment: ${err.message}`, 'error');
      return;
    }
    await loadComments();
    bumpComments();
  }, [id, loadComments, bumpComments, toast]);
  /** Who answers a reviewer's point: a comment on it, so they are told and it is on their Home. */
  const assignPoint = useCallback(async (file: string, anchor: Anchor, point: string, thread: Comment | null, to: string | null) => {
    if (thread) { await assignComment(thread, to); return; }
    if (!to) return;
    let made: Comment;
    try {
      made = await api.addComment(id, { branch, file, anchor, body: 'Please answer this point of the reviewer.', author: identity.name });
    } catch (err: any) {
      toast(`Could not assign ${point}: ${err.message}`, 'error');
      return;
    }
    await assignComment(made, to);
  }, [id, branch, identity, assignComment, toast]);
  const resolveComment = useCallback(async (c: Comment, resolved: boolean) => {
    try {
      await api.resolveComment(id, c.id, resolved);
    } catch (err: any) {
      toast(`Could not ${resolved ? 'resolve' : 'reopen'} the comment: ${err.message}`, 'error');
      return false;
    }
    await loadComments();
    bumpComments();
    return true;
  }, [id, loadComments, bumpComments, toast]);
  const deleteComment = useCallback(async (c: Comment) => {
    if (!(await dialogs.confirm({ title: 'Delete this comment thread?', confirmLabel: 'Delete thread', danger: true }))) return;
    try {
      await api.deleteComment(id, c.id);
    } catch (err: any) {
      toast(`Could not delete the comment: ${err.message}`, 'error');
      return;
    }
    await loadComments();
    bumpComments();
  }, [id, dialogs, loadComments, bumpComments, toast]);

  const attachComment = useCallback(async (c: Comment) => {
    const sel = codeRef.current?.getSelection();
    if (!sel || !activeFile) { toast('Select the words this comment is about in the text. Then press Attach to the selected words again.', 'info'); return; }
    try {
      await api.attachComment(id, c.id, { file: activeFile, anchor: sel });
    } catch (err: any) {
      toast(err instanceof ApiError && err.status === 409 ? err.message : `Could not attach the comment: ${err.message}`, 'error');
      void loadComments();
      return;
    }
    await loadComments();
    bumpComments();
    toast('Comment attached to the selected words', 'ok');
  }, [id, activeFile, loadComments, bumpComments, toast]);

  // The commented text in the preview, next to the jump in the editor. The
  // editor is where the click leads: the preview scrolls only if it is
  // there to scroll, no pane changes hands and nothing is said when the PDF
  // has no such place (a file the paper does not include). The latest jump
  // wins; `awaitPages` keeps one for the pages a project just opened is
  // still typesetting.
  const pdfJumpSeq = useRef(0);
  const pdfJumpWaiting = useRef<{ file: string; line: number } | null>(null);
  const showLineInPdf = useCallback(async (file: string, line: number, awaitPages = false) => {
    const seq = ++pdfJumpSeq.current;
    const pages = pdfPages.get() !== null;
    pdfJumpWaiting.current = awaitPages && !pages ? { file, line } : null;
    if (!pages) return;
    try {
      const res = await api.synctex(id, branch, { direction: 'forward', file, line, column: 0, rootFile: docRef.current ?? undefined });
      const rec = res.records?.find((r) => r.page != null && (r.y != null || r.v != null));
      if (rec && seq === pdfJumpSeq.current) pdfRef.current?.showForward(Number(rec.page), Number(rec.y ?? rec.v));
    } catch { /* no SyncTeX for this run: the editor jumped, the preview stays */ }
  }, [id, branch, pdfPages]);
  const boxWaiting = useRef<(() => void) | null>(null);
  useEffect(() => pdfPages.subscribe(() => {
    if (boxWaiting.current && docRef.current === null && pdfPages.get() !== null) {
      const show = boxWaiting.current;
      boxWaiting.current = null;
      requestAnimationFrame(show);
    }
    const w = pdfJumpWaiting.current;
    if (w && pdfPages.get() !== null) void showLineInPdf(w.file, w.line);
  }), [pdfPages, showLineInPdf]);

  /** The thread a ?comment= link, or a decision's card on another branch, asks for. */
  const commentLinkRef = useRef(params.get('comment'));
  const revealComment = useCallback((c: Comment, linked = false) => {
    if (!linked) linkHolds.current = null;
    if (c.decision?.project) return; // on no passage: the card is all there is
    if (c.branch !== branch) {
      commentLinkRef.current = c.id;
      setLinkedComment(null);
      setParams(c.branch === 'main' ? {} : { branch: c.branch });
      say(`Switched to ${c.branch}`);
      return;
    }
    openFile(c.file);
    // selectComment waits for a freshly opened file's doc to sync. The delay
    // lets codeRef reach the new pane.
    requestAnimationFrame(() => setTimeout(() => codeRef.current?.selectComment(c.anchor, {
      keepFocus: linked && !!c.decision,
      // a link opens the project: its PDF may still be on the way
      onPlaced: (line) => { void showLineInPdf(c.file, line, linked); },
      onLost: (why) => toast(LOST[why], 'info'),
    }), 80));
  }, [branch, setParams, say, openFile, showLineInPdf, toast]);

  /** Opens a thread the person was led to: its card, and its text beside it. */
  const showThread = (c: Comment) => {
    setLinkedComment(c.id);
    openCommentInReview(c.id);
    linkHolds.current = c.id;
    // On a phone the text would cover the card, which is what was asked for.
    if (window.matchMedia(PHONE).matches) return;
    revealComment(c, true);
  };

  const openSinceComment = (x: SinceComment) => {
    setSinceOpen(null);
    const c = comments.find((k) => k.id === x.id);
    if (!c) { toast('That comment was deleted', 'info'); return; }
    showThread(c);
  };

  // Deep link (/p/:id?comment=<id>, the mention and assignment emails, Home's
  // For you): the thread opens in Review once this branch's comments load,
  // then the param goes so a reload does not replay it.
  useEffect(() => {
    const cid = commentLinkRef.current;
    if (!cid || commentsLoad !== 'ok' || !files.length || filesFor !== `${id}::${branch}`) return;
    commentLinkRef.current = null;
    const next = new URLSearchParams(params);
    next.delete('comment');
    setParams(next, { replace: true });
    const c = comments.find((x) => x.id === cid);
    if (!c) { toast('That comment is no longer on this branch: it was deleted, or its branch is gone.', 'info'); return; }
    showThread(c);
  }, [commentsLoad, comments, files.length, filesFor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Home's "2 new comments" (/p/:id?since=comments): what changed, comments
  // first, once a press on one can find its thread. Then the param goes.
  const sinceLinkRef = useRef(params.get('since') === 'comments');
  useEffect(() => {
    if (!sinceLinkRef.current || commentsLoad !== 'ok' || !files.length || filesFor !== `${id}::${branch}`) return;
    sinceLinkRef.current = false;
    const next = new URLSearchParams(params);
    next.delete('since');
    setParams(next, { replace: true });
    if (authEnabled && user && !project?.readOnly) void showSince(true);
  }, [commentsLoad, files.length, filesFor]); // eslint-disable-line react-hooks/exhaustive-deps

  // A thread the person opened, its card in front of them for a moment, is
  // read: a caret on its way through the text opens none. A reply that
  // arrives in it later is not, until they turn to it again.
  const { readThread } = sinceVisit;
  const cardsShown = tab === 'review' && !sidebarHidden;
  useEffect(() => {
    const c = activeComment && cardsShown ? comments.find((x) => x.id === activeComment.id) : undefined;
    if (!c) return;
    const t = setTimeout(() => {
      const seen = document.visibilityState === 'visible' ? partOnScreen(c) : null;
      if (seen) void readThread(seen);
    }, READ_MS);
    return () => clearTimeout(t);
  }, [activeComment, cardsShown, readThread]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- an agent edit waiting on this person's typing ----
  const [agentWait, setAgentWait] = useState<{ key: string; notice: AgentWaitNotice } | null>(null);
  const [agentWaitDismissed, setAgentWaitDismissed] = useState<string | null>(null);

  // ---- a collaborator's cursor ----
  const peerJump = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (peerJump.current) clearTimeout(peerJump.current); }, []);
  /** Scrolls to a collaborator's caret, opening their file first: its pane
   *  mounts and syncs, then their awareness reports the caret, so poll. */
  const jumpToPeer = useCallback((r: PresenceRow) => {
    if (peerJump.current) clearTimeout(peerJump.current);
    if (!r.here && r.file) openFile(r.file);
    else revealRef.current('editor');
    const who = { name: r.name, color: r.color };
    const attempt = (tries: number) => {
      peerJump.current = null;
      if (codeRef.current?.revealPeer(who)) return;
      if (tries < 40) peerJump.current = setTimeout(() => attempt(tries + 1), 100);
      else toast(`${r.name} has no cursor in ${r.file ?? 'this file'} right now`);
    };
    attempt(0);
  }, [openFile, toast]);

  // ---- open-file tabs ----
  const [tabState, setTabState] = useState<{ key: string; tabs: string[] }>({ key: '', tabs: [] });
  const tabsKey = `${id}::${branch}`;
  const tabs = tabState.key === tabsKey ? tabState.tabs : [];
  openTabsRef.current = tabs;
  const prevActive = useRef<{ key: string; path: string | null }>({ key: '', path: null });
  useEffect(() => {
    // Until the loader has chosen the branch's file, the one on screen is the branch before's.
    if (openFor !== tabsKey) return;
    const after = prevActive.current.key === tabsKey ? prevActive.current.path : null;
    setTabState((st) => {
      const base = st.key === tabsKey ? st.tabs : loadTabs(id, branch);
      return { key: tabsKey, tabs: activeFile ? withTab(base, activeFile, after) : base };
    });
    prevActive.current = { key: tabsKey, path: activeFile };
  }, [id, branch, tabsKey, openFor, activeFile]);
  useEffect(() => {
    if (tabState.key === tabsKey) saveTabs(id, branch, tabState.tabs);
  }, [tabState]); // eslint-disable-line react-hooks/exhaustive-deps
  // A file deleted or renamed, here or elsewhere, leaves the strip.
  useEffect(() => {
    if (!filesLoaded || openFor !== tabsKey) return;
    setTabState((st) => {
      if (st.key !== tabsKey) return st;
      const kept = st.tabs.filter((p) => p === goneRef.current?.path || files.some((f) => f.type === 'file' && f.path === p));
      return kept.length === st.tabs.length ? st : { ...st, tabs: kept };
    });
  }, [files, filesLoaded]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Open files go on under their new paths: the pane with its document, the tabs, the preview, a comment not sent yet. */
  const followRenames = (moves: Array<{ from: string; to: string }>) => {
    if (!moves.length) return;
    const to = (p: string) => moves.find((m) => m.from === p)?.to ?? p;
    for (const m of moves) {
      const [was, is] = [`${id}::${branch}::${m.from}`, `${id}::${branch}::${m.to}`];
      followDoc(was, is);
      const draft = commentDrafts.current.get(was);
      if (draft) { commentDrafts.current.delete(was); commentDrafts.current.set(is, draft); }
    }
    setTabState((st) => (st.key === tabsKey ? { ...st, tabs: renameTabs(st.tabs, to) } : st));
    if (prevActive.current.key === tabsKey && prevActive.current.path) prevActive.current.path = to(prevActive.current.path);
    if (docRef.current && to(docRef.current) !== docRef.current) {
      renamedDoc.current = to(docRef.current);
      chooseDocument(renamedDoc.current);
    }
    const open = activeFileRef.current;
    if (open && to(open) !== open) {
      paneGoesOnAs.current = to(open);
      setActiveFile((cur) => cur && to(cur));
    }
  };
  /** Also for a listing that comes before this is drawn. */
  const setGone = (gone: typeof deletedFile) => {
    goneRef.current = gone;
    setDeletedFile(gone);
  };
  const lookingBack = useRef(false);
  /** The deleted file's name is listed again: its text goes on if the file is
   *  that one, and stays as it is if it is a new one. */
  const nameIsBack = async (back: NonNullable<typeof deletedFile>) => {
    const doc = shownDoc(back.key);
    if (!doc || lookingBack.current) return;
    lookingBack.current = true;
    const same = await serverHasFileOf(doc).finally(() => { lookingBack.current = false; });
    const now = goneRef.current;
    if (now?.key !== back.key || shownDoc(back.key) !== doc) return;
    if (!same) { setGone({ ...now, unanswered: same === null ? true : undefined, replaced: same === null ? now.replaced : true }); return; }
    setGone(null);
    doc.resume();
    if (typedWhileGone.current) toast(`${back.path} is back. What you typed while it was deleted was not added.`, 'info', { key: 'file-moved' });
  };
  openReplacement.current = () => {
    const path = goneRef.current?.path;
    if (!path) return;
    setGone(null);
    focusOnOpen.current = { path, from: document.activeElement };
    setReopened((n) => n + 1);
  };
  applyWent.current = (went, f) => {
    if (branchRef.current !== branch) return;
    const open = activeFileRef.current;
    const back = goneRef.current;
    if (back && f.some((e) => e.path === back.path)) void nameIsBack(back);
    else if (back?.replaced) setGone({ ...back, replaced: undefined });
    const moves = went.flatMap((w) => (w.now !== null && w.now !== w.path ? [{ from: w.path, to: w.now, w }] : []));
    followRenames(moves);
    // An accent written another way (a server on macOS) looks like the same name.
    const told = moves.filter((m) => !m.w.own && m.from.normalize('NFC') !== m.to.normalize('NFC'));
    const first = told.find((m) => m.from === open) ?? told[0];
    if (first) toast(`${movedSentence(first.from, first.to, first.w, isMine(first.w))}${told.length > 1 ? `, and ${told.length - 1} more open ${told.length === 2 ? 'file' : 'files'}` : ''}`, 'info', { key: 'file-moved' });
    // The main document moves with its file or folder, and is another one after a deletion.
    if (went.length && mainRef.current && !f.some((e) => e.path === mainRef.current)) void loadProject();
    const goneText = (w: Went) => {
      const nearby = [...removedNearby.current].some(([p, at]) => Date.now() - at < 30_000 && within(w.path, p));
      return goneSentence(w.path, branch, w, nearby || isMine(w));
    };
    // Their tabs close; the open file's text stays, with a line of its own.
    const closed = went.filter((w) => w.now === null && w.path !== open && openTabsRef.current.includes(w.path));
    if (closed.length) toast(`${goneText(closed[0]).replace(/\.$/, '')}${closed.length > 1 ? `, and ${closed.length - 1} more open ${closed.length === 2 ? 'file is' : 'files are'} gone` : ''}`, 'info', { key: 'tabs-closed' });
    const lost = went.find((w) => w.path === open && w.now === null);
    if (!lost || !open) return;
    const text = goneText(lost);
    const doc = shownDoc(`${id}::${branch}::${open}`);
    if (doc) {
      doc.pause();
      if (back?.path !== open) typedWhileGone.current = false;
      setGone({ key: `${id}::${branch}::${open}`, path: open, text, ...(lost.unanswered ? { unanswered: true } : {}) });
      return;
    }
    // A preview has nothing left to show.
    const next = f.find((e) => e.path === project?.rootFile)
      || f.find((e) => e.type === 'file' && /\.tex$/i.test(e.path))
      || f.find((e) => isUserFile(e) && !e.binary);
    setActiveFile(next?.path || null);
    toast(text.replace(/\.$/, ''));
  };
  /** Whether the person at this browser did it; without accounts, by the name it goes by. */
  const isMine = (w: Whereabouts) => !!w.mine || (!authEnabled && !!w.by && w.by === identity.name);
  // The server has another document at the path: the file was renamed or
  // deleted while this tab was offline, and perhaps its name used again.
  goneElsewhere.current = async (file) => {
    const here = () => branchRef.current === branch && activeFileRef.current === file;
    if (goneRef.current?.path === file) return true;
    const went = await whereIs(id, branch, file, shownDoc(`${id}::${branch}::${file}`)?.ydoc).catch(() => null);
    if (!here()) return true;
    if (went?.now && went.now !== file) {
      applyWent.current([{ path: file, ...went }], files);
      await loadFiles();
      return true;
    }
    // The name can be listed all the same: it is a new file's.
    if (went?.known && !went.now) applyWent.current([{ path: file, ...went }], files);
    await loadFiles();
    return !here() || goneRef.current?.path === file;
  };
  const downloadDeleted = () => {
    const doc = deletedOpen && shownDoc(deletedOpen.key);
    if (!doc) return;
    download(deletedOpen.path.slice(deletedOpen.path.lastIndexOf('/') + 1), doc.ytext.toString());
    forgetUnsent(doc.ytext);
    setDeletedFile({ ...deletedOpen }); // drawn again without the word on unsaved edits
  };
  // Left by the person: nothing brings it back but its edits, which are offered (editor/unsentDocs).
  useEffect(() => {
    if (!deletedFile || deletedFile.key === paneKey) return;
    setDeletedFile(null);
    if (deletedFile.key !== `${tabsKey}::${deletedFile.path}`) return;
    setTabState((st) => (st.key === tabsKey ? { ...st, tabs: st.tabs.filter((p) => p !== deletedFile.path || files.some((f) => f.path === p)) } : st));
  }, [deletedFile, paneKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeTab = useCallback((path: string) => {
    const next = closeTabIn(tabs, path, activeFile);
    setTabState({ key: tabsKey, tabs: next.tabs });
    if (next.active !== activeFile) {
      prevActive.current = { key: tabsKey, path: null };
      setActiveFile(next.active);
    }
  }, [tabs, tabsKey, activeFile]);

  /** Leaves a deleted file's text for the next tab, or the main document. */
  const closeDeleted = (path: string) => {
    const there = (p: string | null | undefined) => (p && files.some((e) => e.type === 'file' && e.path === p) ? p : null);
    const next = closeTabIn(tabs, path, path);
    const open = there(next.active) ?? there(project?.rootFile) ?? files.find((e) => e.type === 'file' && /\.tex$/i.test(e.path))?.path ?? null;
    if (open === path) { openReplacement.current(); return; }
    setTabState({ key: tabsKey, tabs: next.tabs });
    prevActive.current = { key: tabsKey, path: null };
    if (open) openToEdit(open); else setActiveFile(null);
  };

  // ---- project search ----
  /** The Search tab, with its query (or replace) field focused and selected;
   *  a one-line selection in the editor becomes the query. The field has the
   *  focus when this returns: on a slow computer the next key would otherwise
   *  still go into the document. */
  const openSearch = useCallback((seed?: string, field: SearchFocus['field'] = 'query') => {
    flushSync(() => {
      setTab('search');
      setSidebar(false);
      setSearchFocus((f) => ({ n: (f?.n ?? 0) + 1, seed, field }));
    });
  }, [setSidebar]);

  const openMatch = useCallback((path: string, m: SearchMatch, focusEditor: boolean) => {
    if (activeFile !== path) setActiveFile(path);
    revealRef.current('editor');
    // The phone's sidebar is an overlay over the code the match is in. Enter
    // in the list keeps focus on the row, so the sidebar stays.
    if (focusEditor && window.matchMedia(PHONE).matches) setSidebarHidden(true);
    // The preview's text around the match tells two occurrences apart once
    // edits have moved the offsets.
    const { text, start, end } = m.preview;
    const context = { before: text.slice(0, start).replace(/^…/, ''), after: text.slice(end).replace(/…$/, '') };
    requestAnimationFrame(() => setTimeout(() => codeRef.current?.selectRange(m.from, m.to, { quote: m.text, focus: focusEditor, context }), 60));
  }, [activeFile]);

  const onReplaced = useCallback((res: ReplaceResult, deleted: boolean) => {
    bumpHistory();
    if (!res.replaced) { toast(`Nothing to ${deleted ? 'delete' : 'replace'} — the text changed since the search`); return; }
    // Arms auto-typeset the way the person's own typing would.
    onDocChanged(true);
    const changed = res.files.filter((f) => f.replaced > 0);
    const n = (k: number, one: string, many: string) => `${k.toLocaleString('en-US')} ${k === 1 ? one : many}`;
    const where = changed.length === 1 ? changed[0].path : n(changed.length, 'file', 'files');
    const pending = res.pending ? ` — commit ${res.replaced === 1 ? 'it' : 'them'} from History` : '';
    const skipped = res.skipped ? `; ${res.skipped.toLocaleString('en-US')} changed while replacing and ${res.skipped === 1 ? 'was' : 'were'} left alone` : '';
    // The replace is one commit; reverting it is the undo. With manual commits
    // there is none: the server kept what the files held instead. Typing cannot
    // undo it: the edits reached the editor from the server, not as keystrokes.
    const commit = res.commit;
    const image = res.undo;
    const undone = () => `Undid the ${deleted ? 'delete' : 'replace'} of ${n(res.replaced, 'match', 'matches')}`;
    const undo = commit ? {
      label: 'Undo',
      testId: 'replace-undo',
      onClick: async () => {
        try {
          const r = await api.revertCommits(id, branch, [commit], deleted ? 'Undo the project-wide delete' : 'Undo the project-wide replace', identity.name);
          bumpHistory();
          setSearchVersion((v) => v + 1);
          if (!r.ok) { toast('Nothing to undo — the text is already back', 'info'); return; }
          onDocChanged(true);
          toast(undone(), 'ok');
        } catch (err: any) {
          toast(/^Could not revert/.test(err.message) ? err.message : `Could not undo: ${err.message}`, 'error');
        }
      },
    } : image ? {
      label: 'Undo',
      testId: 'replace-undo',
      onClick: async () => {
        try {
          const r = await api.undoEdit(id, branch, image);
          bumpHistory();
          setSearchVersion((v) => v + 1);
          if (r.restored.length) onDocChanged(true);
          toast(r.skipped.length ? `${r.restored.length ? `${undone()}; ` : ''}left ${r.skipped.join(', ')} alone: changed since` : undone(), r.restored.length ? 'ok' : 'info');
        } catch (err: any) {
          toast(`Could not undo: ${err.message}`, 'error');
        }
      },
    } : undefined;
    toast(`${deleted ? 'Deleted' : 'Replaced'} ${n(res.replaced, 'match', 'matches')} in ${where}${pending}${skipped}`, 'ok', undo);
  }, [id, branch, identity, bumpHistory, onDocChanged, toast]);

  /** Deletes a file at once when the server can undo it, else only after
   *  asking: a gitignored file, one too large to keep with manual commits, or
   *  anything while the server cannot save. Null when the person kept it. A
   *  folder has been asked about already, but not that its latest edits go. */
  const deleteWithUndo = useCallback(async (path: string, isDir: boolean) => {
    const announce = <T,>(res: T) => {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(DELETES_CHANNEL);
        ch.postMessage({ project: id, branch, path });
        ch.close();
      }
      return res;
    };
    // the main document asks even with Undo: typesetting moves to another file
    const asked = !isDir && path === project?.rootFile;
    if (asked && !(await dialogs.confirm({
      title: `Delete ${path}?`,
      body: 'It is the main document: the next typeset starts from another .tex file.',
      confirmLabel: 'Delete',
      danger: true,
    }))) return null;
    let reason: unknown;
    try {
      return announce(await api.deleteFile(id, branch, path, identity.name, { undoable: isDir ? 'saved' : true }));
    } catch (err) {
      if (!(err instanceof ApiError && err.code === 'no-undo')) throw err;
      reason = err.body?.reason;
    }
    // asked already as the main document, but not that there is no way back
    const ok = await dialogs.confirm({
      title: `Delete ${path}?`,
      body: reason === 'unsaved' ? `The server cannot save at the moment, so the latest edits to ${isDir ? 'the files in it' : 'this file'} will be lost. The project history may still have ${isDir ? 'earlier versions' : 'an earlier version'}.`
        : reason === 'disk' ? `The server cannot save at the moment, so this deletion cannot be undone here. The project history may still have ${isDir ? 'earlier versions' : 'an earlier version'}.`
        : 'This deletion cannot be undone: the file is not kept in the project history.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return null;
    const res = announce(await api.deleteFile(id, branch, path, identity.name));
    abandonDoc(`${id}::${branch}::${path}`);
    // its commit has the text from before the edits that are lost: no Undo that looks complete
    return reason === undefined ? res : { ...res, commit: null, undo: null };
  }, [id, branch, identity, dialogs, project?.rootFile]);

  // With automatic commits a deletion is one commit; reverting it is the
  // undo. The tree follows the files signal the revert sends.
  const onDeleted = useCallback((path: string, res: { commit?: string | null; pending?: boolean; undo?: string | null }, rootBefore?: string) => {
    bumpHistory();
    const putRootBack = async () => {
      if (rootBefore && within(rootBefore, path)) await api.patchProject(id, { rootFile: rootBefore }).catch(() => {});
      await loadFiles();
      loadProject();
      onDocChanged(true);
    };
    const image = res.undo;
    if (res.pending) {
      // No commit to revert with manual commits: the server kept the files instead.
      toast(`Deleted ${path} — commit it from History`, 'ok', image ? {
        label: 'Undo',
        testId: 'delete-undo',
        onClick: async () => {
          try {
            const r = await api.undoEdit(id, branch, image);
            bumpHistory();
            if (r.restored.length) await putRootBack();
            toast(r.skipped.length ? `${r.restored.length ? `Restored ${path}; ` : ''}left ${r.skipped.join(', ')} alone: made again since` : `Restored ${path}`, r.restored.length ? 'ok' : 'info');
          } catch (err: any) {
            toast(`Could not undo: ${err.message}`, 'error');
          }
        },
      } : undefined);
      return;
    }
    const commit = res.commit;
    toast(`Deleted ${path}`, 'ok', commit ? {
      label: 'Undo',
      testId: 'delete-undo',
      onClick: async () => {
        try {
          const r = await api.revertCommits(id, branch, [commit], `Undo the deletion of ${path}`, identity.name);
          bumpHistory();
          if (!r.ok) { toast(`Nothing to undo — ${path} is already back`, 'info'); return; }
          // the deletion moved the main document elsewhere; its undo moves it back
          await putRootBack();
          toast(`Restored ${path}`, 'ok');
        } catch (err: any) {
          toast(/^Could not revert/.test(err.message) ? err.message : `Could not undo: ${err.message}`, 'error');
        }
      },
    } : undefined);
  }, [id, branch, identity, bumpHistory, loadFiles, loadProject, onDocChanged, toast]);

  // The undo of an Accept is one step in the order of the person's own edits
  // (editor/acceptSteps): by the notice's Undo, or the undo key when it is its turn.
  const scope = `${id}::${branch}`;
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const inFile = (s: AcceptStep) => (s.file() === activeFileRef.current ? '' : ` in ${s.file()}`);
  const takeBackRef = useRef<(s: AcceptStep) => Promise<void>>(async () => {});
  const acceptAgainRef = useRef<(s: AcceptStep) => void>(() => {});
  const takeBack = useCallback(async (s: AcceptStep) => {
    const say = SETTLED[s.tracked ?? 'accept'];
    dismissToast(ACCEPT_UNDO);
    if (!s.token) {
      accepts.failed(s);
      toast(say.noWay, 'error');
      return;
    }
    accepts.ask(s, 'undoing');
    try {
      if (s.tracked === 'keep') await api.resolveComment(id, s.thread, false);
      else await api.undoAccept(id, s.thread, s.token);
    } catch (err: any) {
      accepts.failed(s);
      if (err instanceof ApiError && err.body?.reason) toast(err.message, 'error');
      else toast(`${say.notBack}: ${err.message} The undo key now undoes your own last edit.`, 'error', { label: 'Try again', testId: 'accept-undo-again', key: ACCEPT_UNDO, onClick: () => void takeBackRef.current(s) });
      void loadComments();
      return;
    }
    const pressed = accepts.takenBack(s);
    if (branchRef.current === branch && s.tracked !== 'keep') onDocChanged(true);
    toast(`${say.back(inFile(s))} ${pressed === 'typed' ? say.notAgain : say.open}`, 'ok');
    if (pressed === 'turn') acceptAgainRef.current(s);
    await loadComments();
    bumpComments();
  }, [id, branch, loadComments, bumpComments, onDocChanged, toast, dismissToast]);
  // Accept happens server-side against the LIVE collab doc — a client-side
  // read-replace-write of the disk copy silently reverted every collaborator's
  // unflushed edits and failed on freshly typed (not yet autosaved) text.
  // A tracked change is undone the same way; keeping one only settles its thread.
  const settleSuggestion = useCallback(async (c: Comment, tracked?: AcceptStep['tracked'], again?: AcceptStep): Promise<boolean> => {
    if (c.suggestion === undefined) return false;
    const say = SETTLED[tracked ?? 'accept'];
    const step = again ?? accepts.begin({
      scope, thread: c.id, suggestion: c.suggestion, ...(tracked ? { tracked } : {}), pane: codeRef.current?.undoHistory() ?? null,
      file: () => commentsRef.current.find((x) => x.id === c.id)?.file ?? c.file,
    });
    if (again) accepts.ask(again, 'accepting');
    try {
      const { undo } = tracked === 'keep' ? await api.resolveComment(id, c.id, true).then(() => ({ undo: tracked })) : await api.acceptSuggestion(id, c.id, branch, c.suggestion, tracked === 'undo');
      const pressed = accepts.accepted(step, undo ?? null, !!again);
      if (pressed === 'turn') void takeBack(step);
      // The change comes back from the server like someone else's edit, but it is this person's.
      if (branchRef.current === branch && tracked !== 'keep') onDocChanged(true);
      await loadComments();
      bumpComments();
      if (step.state !== 'done') return true; // undone by a press that waited for it, which has its own notice
      toast(pressed === 'typed' ? `${say.done}. ${say.stays}` : say.done, 'ok', undo ? { label: say.undo, testId: 'accept-undo', key: ACCEPT_UNDO, onClick: () => { if (step.state === 'done') void takeBack(step); } } : undefined);
      return true;
    } catch (err: any) {
      if (step.state === 'accepting') accepts.failed(step);
      toast(err instanceof ApiError && err.status === 0 ? say.noAnswer : err.message || say.failed, 'error');
      void loadComments(); // someone else may have accepted it first
      return false;
    }
  }, [id, branch, scope, loadComments, bumpComments, onDocChanged, toast, takeBack]);
  takeBackRef.current = takeBack;
  acceptAgainRef.current = (s) => {
    const c = commentsRef.current.find((x) => x.id === s.thread);
    if (c && c.suggestion === s.suggestion) { void settleSuggestion(c, s.tracked, s); return; }
    accepts.failed(s);
    toast(SETTLED[s.tracked ?? 'accept'].gone, 'info');
  };
  const undoStep = useCallback((dir: Direction, history: AcceptStep['pane']): boolean => {
    const s = accepts.turn(scope, dir, history);
    if (!s) return false;
    if (s === 'busy') toast('Aldine is still busy with the suggestion. Press the key again when it is done.', 'info', { key: ACCEPT_BUSY });
    if (s === 'waits' || s === 'busy') return true;
    if (dir === 'undo') void takeBack(s);
    else acceptAgainRef.current(s);
    return true;
  }, [scope, takeBack, toast]);
  // Accept takes the focus out of the text: undo pressed right after it is meant for it all the same.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (e.defaultPrevented || e.altKey || !(e.metaKey || e.ctrlKey) || (key !== 'z' && !(key === 'y' && e.ctrlKey)) || dialogIsOpen()) return;
      const at = document.activeElement;
      if (at instanceof HTMLElement && (at.isContentEditable || at.closest('input, textarea, select, .cm-editor'))) return;
      const dir = key === 'y' || e.shiftKey ? 'redo' : 'undo';
      if (undoStep(dir, null)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoStep]);

  // visual-mode suggestion widgets dispatch accept/dismiss as window events
  useEffect(() => {
    const onAction = (e: Event) => {
      const { id: cid, action } = (e as CustomEvent<{ id: string; action: SuggestionAction }>).detail;
      const c = comments.find((x) => x.id === cid);
      if (!c || !(action === 'resolve' ? canDismiss : canAccept)) return;
      if (replyDraft({ projectId: id, person: user?.id ?? '', id: c.id })?.text.trim()) {
        openCommentInReview(c.id);
        toast(`Your reply to this ${c.tracked ? 'change' : 'suggestion'} is not sent. Send it or clear the box, then ${action === 'resolve' ? 'dismiss' : action} the ${c.tracked ? 'change' : 'suggestion'}.`, 'info');
      } else if (action === 'resolve') void resolveComment(c, true);
      else void settleSuggestion(c, action === 'accept' ? undefined : action);
    };
    window.addEventListener('aldine:suggestion', onAction);
    return () => window.removeEventListener('aldine:suggestion', onAction);
  }, [comments, settleSuggestion, resolveComment, canAccept, canDismiss, id, user?.id, openCommentInReview, toast]);


  // The preview is stale when the last run produced no PDF: the server keeps
  // the previous pdfUrl and flags it, or the run never produced a result and
  // the pane still shows the old canvases. A run that logged errors but wrote
  // a PDF is current — the errors sit in the list beside it. Refs so the
  // inverse callback reads the live values.
  const pdfStale = (compile.status === 'error' && !compile.result) || !!compile.result?.pdfStale;
  const pdfStaleRef = useRef(pdfStale);
  pdfStaleRef.current = pdfStale;
  // A run without a result leaves the pages, and what is known of them.
  const pdfErrorsRef = useRef<boolean | null>(false);
  if (compile.result) pdfErrorsRef.current = compile.result.pdfErrors === undefined ? false : compile.result.pdfErrors;
  const compileIdRef = useRef<number | undefined>(undefined);
  compileIdRef.current = compile.result?.compileId;

  /** The source file and line a spot of the PDF was typeset from; null when
   *  SyncTeX names none, `file` null when it names one outside the project
   *  (the .bbl of a bibliography, a package). */
  const sourceAt = useCallback(async (page: number, x: number, y: number) => {
    const res = await api.synctex(id, branch, { direction: 'inverse', page, x, y, compileId: compileIdRef.current, rootFile: docRef.current ?? undefined });
    const rec = res.records?.find((r) => r.input || r.line != null);
    if (!rec?.input) return null;
    // Older compilers return the path as TeX opened it (…/paper/./ch1.tex);
    // collapse "/./" segments or the suffix match below never fires and the
    // jump lands in the wrong (still-open) file.
    const file = String(rec.input || '').replace(/\/(?:\.\/)+/g, '/');
    // Exact project path first — a suffix match must never beat it, or the
    // template's stub main.tex hijacks every jump meant for paper/main.tex.
    const line = Number(rec.line);
    if (files.some((f) => f.path === file)) return { file, line };
    // Renamed since the typeset: another file can end in the old name.
    const went = file.startsWith('/') ? null : await whereIs(id, branch, file).catch(() => null);
    if (went?.known) return { file: files.find((f) => f.path === went.now)?.path ?? null, line, gone: file };
    const match = files.find((f) => file.startsWith('/') && file.endsWith('/' + f.path))
      ?? files.find((f) => f.path.endsWith('/' + file));
    return { file: match?.path ?? null, line, gone: file };
  }, [id, branch, files]);

  // A comment on words selected in the PDF is one on the text they were
  // typeset from. The panes stay as they are: whoever reads the PDF alone
  // goes on reading it.
  const placeNow = useRef({ file: activeFile, branch });
  placeNow.current = { file: activeFile, branch };
  const findingPassage = useRef(false);
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
  commentOnPdfRef.current = async (sel) => {
    if (findingPassage.current) return;
    findingPassage.current = true;
    let expected = activeFile;
    const moved = () => placeNow.current.file !== expected || placeNow.current.branch !== branch;
    const slow = setTimeout(() => toast('Looking for these words in the text…', 'info', { key: 'pdf-comment', sticky: true }), 700);
    const over = () => { findingPassage.current = false; clearTimeout(slow); dismissToast('pdf-comment'); };
    const left = () => { over(); if (!gone.current) toast(`You opened another file before Aldine had found these words, so no comment was started. Select them again and choose ${commentLabel}.`, 'info'); };
    const lost = (near: Spot | null, hidden = false) => {
      over();
      if (gone.current) return;
      toast(hidden
        ? 'A note or command beside these words is not in the PDF, so Aldine is not sure of the place. Select the words in the text.'
        : 'Aldine is not sure where these words stand in the text. Typeset again if the text has changed, select a few more words, or select them in the text.', 'info', { key: 'pdf-passage' });
      if (!near?.file) return;
      openFile(near.file);
      requestAnimationFrame(() => setTimeout(() => codeRef.current?.gotoLine(near.line, { flash: true }), 80));
    };
    // null: SyncTeX does not know this spot, or the PDF has no SyncTeX at all
    const ask = (at: { page: number; x: number; y: number }) => sourceAt(at.page, at.x, at.y).catch((err: unknown) => {
      if (err instanceof ApiError && err.status === 409) throw err;
      return null;
    });
    let placed: Placed;
    try {
      const [start, ...inside] = await Promise.all([sel, ...sel.inside].map(ask));
      if (moved()) { left(); return; }
      placed = await placePassage(sel, start, inside, activeFile, async (path) => (path === activeFile ? codeRef.current?.getText() : null) ?? await api.readFile(id, branch, path).catch(() => null));
    } catch (err: any) { over(); toast(err.message); return; }
    if (moved()) { left(); return; }
    if (placed.file === null) { lost(placed.near, placed.hidden); return; }
    const { file, lines } = placed;
    const select = () => {
      if (moved()) { left(); return; }
      if (!codeRef.current) { lost(null); return; }
      codeRef.current.selectPassage(
        // the open text decides: it may be newer than the file that was read
        (text) => (moved() ? null : findPassage(text, sel, lines)),
        (anchor) => {
          if (moved()) left();
          else if (!anchor) lost(null);
          else { over(); pdfRef.current?.clearSelected(); setComposing(anchor); }
        },
      );
    };
    if (file === activeFile) { select(); return; }
    expected = file;
    setActiveFile(file);
    requestAnimationFrame(() => setTimeout(select, 80));
  };

  // Inverse SyncTeX: double-click in the PDF → open the source file at that line.
  const onPdfInverse = useCallback(async (page: number, x: number, y: number, text?: string) => {
    if (pdfStaleRef.current) toast(`This preview is from ${pdfErrorsRef.current === false ? 'the last successful' : 'an earlier'} typeset — fix the errors and typeset again to jump accurately`);
    try {
      const at = await sourceAt(page, x, y);
      if (!at) { toast('No source location for that spot', 'error'); return; }
      const { file, line } = at;
      if (!file) { toast(`This spot comes from ${at.gone?.slice(at.gone.lastIndexOf('/') + 1)}, which is not among the project’s files now. If a file was renamed or deleted, typeset again.`); return; }
      revealRef.current('editor');
      setActiveFile(file);
      const onTitleBlock = () => toast('This part of the title block is typeset by \\maketitle, so the jump lands there');
      if (!Number.isNaN(line)) requestAnimationFrame(() => setTimeout(() => codeRef.current?.gotoLine(line, { clicked: text ?? '', onTitleBlock }), 80));
    } catch (err: any) {
      // 409: the preview on screen and the SyncTeX on disk are different runs.
      if (err instanceof ApiError && err.status === 409) { toast(err.message); return; }
      toast('Jump to source unavailable — typeset first', 'error');
    }
  }, [sourceAt, toast]);

  // Forward SyncTeX: from the editor, jump the PDF to the current line.
  const jumpToPdf = useCallback(async () => {
    if (!activeFile) return;
    if (!pdfOnHand.current) { toast(NO_PDF, 'info', NO_PDF_TOAST); return; }
    const line = codeRef.current?.currentLine();
    if (line == null) return;
    try {
      const res = await api.synctex(id, branch, { direction: 'forward', file: activeFile, line, column: 0, rootFile: docRef.current ?? undefined });
      const rec = res.records?.find((r) => r.page != null && (r.y != null || r.v != null));
      if (!rec) { toast(docRef.current && docRef.current !== activeFile ? `This line is not in the PDF of ${docRef.current}` : 'No PDF location for this line — typeset first', 'error'); return; }
      // A hidden preview keeps its width, so its pages are where they will show.
      revealRef.current('pdf');
      pdfRef.current?.showForward(Number(rec.page), Number(rec.y ?? rec.v));
    } catch {
      toast('Jump unavailable for this file', 'error');
    }
  }, [id, branch, activeFile, toast]);

  // Inverse SyncTeX without a mouse: the text in the middle of the preview.
  const jumpToSource = useCallback(() => {
    if (pdfRef.current?.sourceAtView()) return;
    toast(pdfOnHand.current ? 'The PDF is still opening: try again in a moment' : NO_PDF, 'info', NO_PDF_TOAST);
  }, [toast]);

  /** A zoom step in or out, or back to fit width (0), which refits the pages
   *  when they already are at fit width. */
  const zoomPdf = (dir: 1 | -1 | 0) => {
    if (!pdfOnHand.current) { toast(NO_PDF, 'info', NO_PDF_TOAST); return; }
    if (dir !== 0) setZoom((z) => nextZoom(z, dir, PDF_ZOOM_STEPS));
    else if (zoom === 1) pdfRef.current?.refit();
    else setZoom(1);
  };
  /** What fit width means for the PDF on screen; the zoom label shows the
   *  pages' true size from it, 100% being actual size. */
  const [pdfFit, setPdfFit] = useState<PdfFit | null>(null);
  const onPdfFit = useCallback((f: PdfFit) => {
    setPdfFit((p) => (p && Math.abs(p.scale - f.scale) < 1e-4 && Math.abs(p.page - f.page) < 1e-4 ? p : f));
  }, []);
  /** A size the range holds, or null: the menu offers only what it can show. */
  const inRange = (z: number) => (z >= ZOOM_MIN - 1e-6 && z <= ZOOM_MAX + 1e-6 ? z : null);
  const zoomPct = pdfFit ? Math.round(zoom * pdfFit.scale * 100) : null;
  const zoomItems = (): MenuEntry[] => {
    const fitPage = pdfFit != null && zoom !== 1 && Math.abs(zoom - pdfFit.page) < 0.005;
    const sized = zoom !== 1 && !fitPage;
    return [
      { id: 'fit-width', label: 'Fit width', role: 'radio', checked: zoom === 1, shortcut: '0', onSelect: () => zoomPdf(0), testId: 'zoom-fit-width' },
      { id: 'fit-page', label: 'Fit page', role: 'radio', checked: fitPage, disabled: !pdfFit || inRange(pdfFit.page) == null, onSelect: () => pdfFit && setZoom(pdfFit.page), testId: 'zoom-fit-page' },
      { kind: 'separator' },
      ...[50, 75, 100, 150, 200].map((pct): MenuEntry => {
        const z = pdfFit ? inRange(pct / 100 / pdfFit.scale) : null;
        return {
          id: `zoom-${pct}`,
          label: `${pct}%`,
          shortcut: pct === 100 ? 'Actual size' : undefined,
          role: 'radio',
          checked: sized && zoomPct === pct,
          disabled: z == null,
          onSelect: () => { if (z != null) setZoom(z); },
          testId: pct === 100 ? 'zoom-actual' : `zoom-${pct}`,
        };
      }),
    ];
  };

  // Typeset, command palette, jump to PDF and comment, on the keys this
  // browser chose in settings (util/shortcuts.ts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A key the editor or a dialog already acted on is theirs. Over an open
      // dialog the composer and the palette would open on top of it, and
      // Escape would then close the dialog underneath instead.
      if (matchesShortcut(e, 'typeset')) {
        e.preventDefault();
        doCompile();
      } else if (matchesShortcut(e, 'palette')) {
        if (e.defaultPrevented) return;
        e.preventDefault();
        const overDialog = dialogOpen();
        setPaletteOpen((o) => !o && !overDialog);
      } else if (matchesShortcut(e, 'search')) {
        // An open dialog keeps the keys: the panel's field would take focus
        // behind its backdrop.
        if (dialogOpen()) return;
        e.preventDefault();
        // The editor's selection becomes the query only when the keys were
        // pressed there; from the results it would replace what was typed.
        const fromEditor = e.target instanceof Element && !!e.target.closest('.cm-editor');
        openSearch(fromEditor ? codeRef.current?.getSelection()?.quote : undefined);
      } else if (matchesShortcut(e, 'jump') && !e.defaultPrevented && !inTextField(e.target) && !dialogOpen()) {
        // Text fields other than the code editor (comment composer, dialogs,
        // palette) keep the keystroke: a jump against the editor's cursor
        // from there is noise.
        e.preventDefault();
        jumpToPdf();
      } else if (isTypesetEnter(e) && !e.defaultPrevented && !inTextField(e.target) && !dialogOpen()
        && !(e.target instanceof Element && e.target.closest('math-field, .vis-math-popover'))) {
        // After the editor's own Mod-Enter (Visual's formula and table
        // editors), which takes the key where it opens one.
        e.preventDefault();
        doCompile();
      } else if (isFindKey(e) && !e.defaultPrevented && !inTextField(e.target) && !dialogOpen()) {
        // Pressed in the text, the editor opened Find itself. Anywhere else
        // the browser's find would search only the lines drawn on screen.
        if (codeRef.current?.openFind()) {
          e.preventDefault();
          revealRef.current('editor');
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doCompile, jumpToPdf, openSearch]);
  // F6 and Shift+F6 move between the panes, from anywhere but a dialog.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || dialogOpen()) return;
      const dir = matchesChord(e, NEXT_PANE) ? 1 : matchesChord(e, PREVIOUS_PANE) ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      paneCycle.current(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // The comment chord is taken before the editor sees it: CodeMirror reads
  // Ctrl+Shift+M as its Ctrl+M (Tab focus mode) on Linux and Windows and
  // claims the key. An open dialog keeps it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, 'comment') || e.defaultPrevented || dialogOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      startComment();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [startComment]);

  const pluginCtx = useMemo(() => ({
    projectId: id,
    branch,
    getActiveFile: () => activeFile,
    getCompileResult: () => (compile.result ? { ok: compile.result.ok, errors: compile.result.errors || [], log: compile.result.log || '', explicit: compile.trigger === 'user', startedAt: compile.startedAt, rootFile: compile.result.rootFile } : null),
    insertAtCursor,
    insertCitation,
    refreshFiles: loadFiles,
    refreshProject: loadProject,
    compile: doCompile,
    toast,
    // unfolded for this visit only
    showPanel: (panelId: string, reveal = true) => {
      setTab(panelId);
      if (reveal) setSidebarHidden(false);
    },
    confirm: (o: PluginConfirm) => dialogs.confirm(o),
  }), [id, branch, activeFile, compile.result, compile.trigger, compile.startedAt, insertAtCursor, insertCitation, loadFiles, loadProject, doCompile, toast, dialogs]);
  // A plugin panel coming into view: its tab chosen, or the sidebar shown again.
  useEffect(() => {
    if (sidebarHidden) return;
    pluginPanels.find((p) => p.id === tab)?.onShow?.();
  }, [tab, sidebarHidden, pluginPanels]);

  const typesetTargetsKey = asGuest || !project ? '' : otherTargets({
    shown: otherDoc, main: project.rootFile, open: activeFile, openIsDocument: stats.file === activeFile && !!stats.document,
  }).join('\n');
  const typesetTargets = useMemo(() => (typesetTargetsKey ? typesetTargetsKey.split('\n') : []), [typesetTargetsKey]);

  const commands: Command[] = useMemo(() => {
    const cmds: Command[] = [
      { id: 'typeset', group: 'Actions', title: 'Typeset document', hint: keys.typeset, icon: <IconRun />, keywords: 'compile recompile build pdf', run: doCompile },
      { id: 'typeset-clean', group: 'Actions', title: 'Typeset from scratch', icon: <IconRefresh />, keywords: 'recompile clean clear cache aux build files stale rebuild compile', run: () => doCompile(0, { clean: true }) },
      ...typesetTargets.map((path): Command => (path === project?.rootFile
        ? { id: 'typeset-main-document', group: 'Actions', title: `Typeset ${path}`, icon: <IconRun />, keywords: 'compile back main document pdf preview', run: () => chooseDocument(null) }
        : { id: 'typeset-open-document', group: 'Actions', title: `Typeset ${path}`, icon: <IconRun />, keywords: 'compile this file document response letter supplement cover pdf preview', run: () => chooseDocument(path) })),
      { id: 'auto', group: 'Actions', title: auto ? 'Turn off Typeset as you type' : 'Turn on Typeset as you type', keywords: 'auto-typeset automatic', setting: true, run: toggleAuto },
      {
        id: 'draft-typeset', group: 'Actions',
        title: draftTypeset ? 'Typeset as you type: full cycle' : 'Typeset as you type: quick draft',
        detail: draftTypeset ? 'Every run, slower' : 'While typing', keywords: 'auto-typeset draft', setting: true,
        run: () => setDraftTypeset((d) => { safeStorage.set('aldine.draftTypeset', d ? '0' : '1'); return !d; }),
      },
      { id: 'jump-pdf', group: 'Actions', title: 'Jump PDF to cursor', hint: keys.jump, icon: <IconToPdf />, run: () => jumpToPdf() },
      { id: 'jump-source', group: 'Actions', title: 'Jump to source', detail: 'From the middle of the PDF', icon: <IconToSource />, run: jumpToSource },
      { id: 'find-in-pdf', group: 'Actions', title: 'Find in the PDF…', keywords: 'search preview text', icon: <IconSearch />, run: () => pdfRef.current?.openFind() },
      { id: 'comment', group: 'Actions', title: 'Comment on the selected text', hint: keys.comment, icon: <IconComment />, run: startComment },
      { id: 'ask-decision', group: 'Actions', title: 'Ask for a decision…', keywords: 'question choose options judgement', icon: <IconComment />, run: startDecision },
      { id: 'search', group: 'Actions', title: 'Search the project…', hint: keys.search, icon: <IconSearch />, run: () => openSearch() },
      { id: 'replace', group: 'Actions', title: 'Replace in the project…', icon: <IconReplace />, run: () => openSearch(undefined, 'replace') },
      ...(activeFile && !previewing ? [
        { id: 'find-in-file', group: 'Actions', title: 'Find in this file…', icon: <IconSearch />, hint: formatChord({ mod: true, shift: false, alt: false, key: 'f' }), keywords: 'search', run: () => { if (codeRef.current?.openFind()) revealRef.current('editor'); } },
        { id: 'replace-in-file', group: 'Actions', title: 'Replace in this file…', icon: <IconReplace />, hint: formatChord({ mod: true, shift: false, alt: true, key: 'f' }), keywords: 'find', run: () => { if (codeRef.current?.openFind('replace')) revealRef.current('editor'); } },
        { id: 'select-all-matches', group: 'Actions', title: 'Select all matches', hint: formatChord({ mod: true, shift: true, alt: false, key: 'l' }), keywords: 'find multiple cursors', run: () => { if (codeRef.current?.selectAllMatches()) revealRef.current('editor'); } },
        {
          id: 'format-document', group: 'Actions', title: 'Format document', hint: formatChord(FORMAT_DOCUMENT_KEYS),
          keywords: 'latexindent indent indentation tidy beautify prettify', run: () => { revealRef.current('editor'); void formatDocument(); },
        },
        { id: 'goto-line', group: 'Actions', title: 'Go to line…', hint: formatChord({ mod: true, shift: false, alt: true, key: 'g' }), keywords: 'jump line number', run: () => { revealRef.current('editor'); codeRef.current?.gotoLinePrompt(); } },
        { id: 'next-problem', group: 'Actions', title: 'Next problem', hint: formatChord(NEXT_PROBLEM), keywords: 'error warning typeset diagnostics', run: () => { revealRef.current('editor'); if (!codeRef.current?.stepProblem(1)) toast('No problems from the last typeset in this file', 'info'); } },
        { id: 'previous-problem', group: 'Actions', title: 'Previous problem', hint: formatChord(PREVIOUS_PROBLEM), keywords: 'error warning typeset diagnostics', run: () => { revealRef.current('editor'); if (!codeRef.current?.stepProblem(-1)) toast('No problems from the last typeset in this file', 'info'); } },
      ] : []),
      ...ENGINES.map((e) => ({ id: `engine-${e.id}`, group: 'Actions', title: `Typeset with ${e.label}`, setting: true, run: () => setEngine(e.id) })),
      { id: 'stop-on-error', group: 'Actions', title: project?.stopOnFirstError ? 'Stop on first error: on' : 'Stop on first error: off', setting: true, run: () => setStopOnFirstError(!project?.stopOnFirstError) },
      { id: 'manual-commits', group: 'Actions', title: project?.manualCommits ? 'Commit changes: when I commit' : 'Commit changes: automatically', setting: true, run: () => setManualCommits(!project?.manualCommits) },
      { id: 'spell', group: 'Actions', title: spellcheck ? 'Turn spellcheck off' : 'Turn spellcheck on', setting: true, run: toggleSpellcheck },
      { id: 'change-marks', group: 'Actions', title: `${changeMarks ? 'Hide' : 'Show'} change marks`, detail: `Lines and files changed since the last ${project?.manualCommits ? 'commit' : 'checkpoint'}`, keywords: 'diff gutter changes file tree', setting: true, run: toggleChangeMarks },
      { id: 'vim', group: 'Actions', title: vim ? 'Turn Vim keybindings off' : 'Turn Vim keybindings on', setting: true, run: () => { toggleVim(); requestAnimationFrame(() => codeRef.current?.focus()); } },
      ...appearanceCommands(appearance),
      { id: 'settings', group: 'View', title: 'Project settings…', detail: 'Compiler, main document, TeX Live', icon: <IconGear />, run: () => setSettingsOpen(true) },
      { id: 'shortcuts', group: 'View', title: 'Change keyboard shortcuts…', icon: <IconGear />, run: () => setSettingsOpen('shortcuts') },
      { id: 'sidebar', group: 'View', title: sidebarHidden ? 'Show the sidebar' : 'Hide the sidebar', setting: true, run: () => setSidebar(!sidebarHidden) },
      { id: 'next-pane', group: 'View', title: 'Move to the next pane', detail: 'Toolbar, sidebar, editor, PDF', hint: formatChord(NEXT_PANE), keywords: 'focus keyboard f6 region', run: () => requestAnimationFrame(() => paneCycle.current(1)) },
      { id: 'previous-pane', group: 'View', title: 'Move to the previous pane', hint: formatChord(PREVIOUS_PANE), keywords: 'focus keyboard f6 region', run: () => requestAnimationFrame(() => paneCycle.current(-1)) },
      ...(phone
        ? [shown === 'pdf'
          ? { id: 'layout-editor', group: 'View', title: 'Show the editor', keywords: 'layout code source', run: () => choosePhoneView('editor') }
          : { id: 'layout-pdf', group: 'View', title: 'Show the PDF', keywords: 'layout preview', run: () => choosePhoneView('pdf') }]
        : LAYOUTS.filter((l) => l.id !== shown).map((l) => ({ id: `layout-${l.id}`, group: 'View', title: l.title, keywords: 'layout preview pane split', icon: l.id === 'editor' ? <IconLayoutEditor /> : l.id === 'pdf' ? <IconLayoutPdf /> : <IconLayoutBoth />, run: () => chooseLayout(l.id) }))),
      {
        id: 'download-pdf', group: 'Project', title: 'Download PDF', keywords: 'save export', icon: <IconDownload />,
        run: () => { const url = compile.result?.pdfUrl; if (url) startDownload(url, pdfFileName(otherDoc ? docTitle(otherDoc) : project?.name ?? '')); else toast(NO_PDF, 'info', NO_PDF_TOAST); },
      },
      ...(withAccessible && !noTex ? [{ id: 'download-accessible', group: 'Project', title: 'Accessible PDF…', detail: 'Beta', keywords: 'download save export html web page screen reader read aloud listen speak tagged pdf/ua wcag ada blind alt text description figure accessibility', icon: <IconDownload />, run: () => setAccessibleOpen(true) }] : []),
      { id: 'download-zip', group: 'Project', title: 'Download source', detail: `.zip, ${branch}`, keywords: 'save export archive overleaf zip', icon: <IconDownload />, run: () => startDownload(api.archiveUrl(id, branch)) },
      ...outputs.map((f) => ({
        id: `download-${f.name}`, group: 'Project', title: `Download ${f.name}`, icon: <IconDownload />,
        keywords: f.name.endsWith('.bbl') ? 'bibliography arxiv submission output' : 'typesetting log output', run: () => startDownload(f.url, f.name),
      })),
      {
        id: 'make-copy', noRecent: true, group: 'Project', title: 'Make a copy of this project', keywords: 'duplicate copy fork', icon: <IconCopy />, run: async () => {
          try {
            // The copy is of the main branch, whichever branch is open here.
            const c = await api.copyProject(id);
            if (c.remoteError) toast(c.remoteError, 'error');
            toast(branch === 'main' ? `Made a copy: “${c.name}”` : `Made a copy of the main branch: “${c.name}”`, 'ok', { label: 'Open', testId: 'copy-open', onClick: () => leaving(() => navigate(`/p/${c.id}`)) });
          } catch (err: any) {
            toast(`Could not make a copy: ${err.message}`, 'error');
          }
        },
      },
      { id: 'share', group: 'Project', title: 'Share…', keywords: 'invite collaborators people link access', icon: <IconPeople />, run: () => setShareOpen(true) },
      ...(!asGuest ? [{ id: 'presubmission', group: 'Project', title: 'Check before submission…', keywords: 'submit submission hidden text white invisible prompt injection sign off venue', icon: <IconShield />, run: () => setPresubOpen(true) }] : []),
      ...(!asGuest ? [
        { id: 'revision', group: 'Project', title: 'Start a revision round…', keywords: 'reviewers referee reviews response letter reply rebuttal decision major minor resubmit', icon: <IconReply />, run: () => setRevisionOpen(true) },
        ...(hasRevision(files) && !previewing ? [{ id: 'refer-place', group: 'Project', title: 'Refer to this place in the letter', detail: 'Copies \\changedat for your answer', keywords: 'response reviewers changedat linelabel line page revision', icon: <IconReply />, run: () => { void referToPlace(); } }] : []),
        { id: 'changes-pdf', group: 'Project', title: 'Typeset changes since a version…', keywords: 'latexdiff tracked marked diff tag submitted resubmit', icon: <IconHistory />, run: () => setChangesOpen(true) },
      ] : []),
      { id: 'about', group: 'View', title: 'About Aldine', detail: 'Version and source code', icon: <IconInfo />, run: () => setAboutOpen(true) },
      ...(tourOn ? [{ id: 'tour', group: 'Help', title: 'Show the tour', keywords: 'tour onboarding help getting started what is this', icon: <IconHelp />, run: startTour }] : []),
      { id: 'connect-claude', group: 'View', title: 'Connect Claude or ChatGPT…', detail: 'MCP connector', keywords: 'mcp connector assistant agent', icon: <IconSpark />, run: () => setConnectOpen(true) },
      ...(visualFile
        ? [{ id: 'mode', group: 'View', title: mode === 'visual' ? 'Switch to Source editing' : 'Switch to Visual editing', run: () => switchMode(mode === 'visual' ? 'source' : 'visual') }]
        : []),
      ...(paneMode === 'visual'
        ? [{
          id: 'edit-at-cursor', group: 'Actions', title: 'Edit at the cursor', detail: 'Formula, table, citation or figure', keywords: 'formula table citation figure', hint: shortcut('Enter'), icon: <IconPencil />,
          run: () => {
            const opened = codeRef.current?.editAtCursor();
            if (opened === 'source') toast('This formula opens as source: the formula editor would rewrite its alignment, comments, line breaks or a \\label inside it');
            else if (!opened) toast('Put the cursor in or beside a formula, table, citation or figure first');
            if (opened !== 'opened') requestAnimationFrame(() => codeRef.current?.focus());
          },
        }]
        : []),
      ...(runner
        ? [runnerEnabled
          ? { id: 'experimental-runner-off', group: 'View', title: 'Disable experimental runner', setting: true, keywords: 'run python script figure', run: () => { safeStorage.set(RUNNER_FLAG, '0'); location.reload(); } }
          : { id: 'experimental-runner', group: 'View', title: 'Enable experimental runner', setting: true, keywords: 'run python script figure', run: () => { safeStorage.set(RUNNER_FLAG, '1'); location.reload(); } }]
        : []),
      ...(runnerEnabled ? [{ id: 'show-runner', group: 'Actions', title: 'Run a command…', keywords: 'runner python script figure', run: () => { setTab('runner'); setSidebar(false); } }] : []),
      ...(safeStorage.get(JOIN_FLAG) === '1'
        ? [{ id: 'experimental-visual-join-off', group: 'View', title: 'Disable experimental paragraph joining in Visual', setting: true, keywords: 'visual line breaks wrap prose', run: () => { safeStorage.set(JOIN_FLAG, '0'); location.reload(); } }]
        : [{ id: 'experimental-visual-join', group: 'View', title: 'Enable experimental paragraph joining in Visual', setting: true, keywords: 'visual line breaks wrap prose', run: () => { safeStorage.set(JOIN_FLAG, '1'); location.reload(); } }]),
      ...(agentPresenceEnabled
        ? [{ id: 'experimental-agent-off', group: 'View', title: 'Disable experimental agent edit highlights', setting: true, run: () => { safeStorage.set('aldine.experimental.agentPresence', '0'); location.reload(); } }]
        : [{ id: 'experimental-agent', group: 'View', title: 'Enable experimental agent edit highlights', setting: true, run: () => { safeStorage.set('aldine.experimental.agentPresence', '1'); location.reload(); } }]),
      livePagesOn()
        ? { id: 'experimental-live-pages-off', group: 'View', title: 'Disable experimental live pages', setting: true, keywords: 'pdf preview typing instant fast', run: () => { safeStorage.set(LIVE_FLAG, '0'); location.reload(); } }
        : { id: 'experimental-live-pages', group: 'View', title: 'Enable experimental live pages: draw the page you edit as you type', setting: true, keywords: 'pdf preview typing instant fast', run: () => { safeStorage.set(LIVE_FLAG, '1'); location.reload(); } },
      ...(!accessibleEngines ? [] : [accessibleOn()
        ? { id: 'beta-accessible-pdf-off', group: 'View', title: 'Disable accessible PDF (beta)', setting: true, keywords: 'screen reader tagged accessibility', run: () => { safeStorage.set(ACCESSIBLE_FLAG, '0'); location.reload(); } }
        : { id: 'beta-accessible-pdf', group: 'View', title: 'Enable accessible PDF (beta): a download for screen readers', setting: true, keywords: 'tagged ua alt text accessibility', run: () => { safeStorage.set(ACCESSIBLE_FLAG, '1'); location.reload(); } }]),
      { id: 'show-history', group: 'Git', title: 'Show history', keywords: 'versions checkpoints commits', icon: <IconHistory />, run: () => { setTab('history'); setSidebar(false); } },
      ...(authEnabled && user ? [{ id: 'since-visit', group: 'Git', title: 'Show what others changed since you last looked', keywords: 'new changes away visit seen unread co-authors diff', icon: <IconHistory />, run: () => { void showSince(); } }] : []),
      { id: 'review-claude', group: 'Git', title: 'Review the assistant’s recent edits', keywords: 'agent ai assistant claude chatgpt session revert undo', icon: <IconSpark />, run: () => { void reviewClaudeEdits(); } },
      { id: 'commit', group: 'Git', title: 'Save a checkpoint…', keywords: 'history versions commit', icon: <IconBookmark />, run: () => { setTab('history'); setSidebar(false); setCommitFocusRequest((n) => n + 1); } },
      {
        id: 'newbranch', group: 'Git', title: 'New branch…', run: () => {
          setTab('files');
          const click = (testid: string) => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.click();
          const pill = document.querySelector<HTMLElement>('[data-testid="branch-menu"]');
          if (pill?.getAttribute('aria-expanded') !== 'true') pill?.click();
          // The menu renders on the next tick; its name field takes the focus.
          setTimeout(() => click('new-branch'), 0);
        },
      },
      { id: 'show-review', group: 'View', title: 'Show comments', keywords: 'review comments threads suggestions', icon: <IconComment />, run: () => { setTab('review'); setSidebar(false); } },
      ...(['file', 'folder', 'upload'] as const).map((kind) => ({
        id: kind === 'upload' ? 'upload-files' : `new-${kind}`,
        group: 'Project',
        title: kind === 'upload' ? 'Upload files…' : `New ${kind}…`,
        keywords: kind === 'upload' ? 'add import images' : `create add${kind === 'folder' ? ' directory' : ''}`,
        icon: kind === 'upload' ? <IconUpload /> : kind === 'folder' ? <IconFolderPlus /> : <IconFilePlus />,
        run: () => { setTab('files'); setSidebar(false); setNewEntryKind(kind); setNewFileRequest((n) => n + 1); },
      })),
      { id: 'upload-folder', group: 'Project', title: 'Upload a folder…', keywords: 'add import directory', icon: <IconFolderUpload />, run: () => { setTab('files'); setSidebar(false); setNewEntryKind('upload-folder'); setNewFileRequest((n) => n + 1); } },
    ];
    if (compile.result != null) {
      cmds.push({ id: 'view-log', group: 'View', title: 'View the typesetting log', run: () => setShowLog(true) });
    }
    if (ignored.length > 0) {
      cmds.push({ id: 'unignore-warnings', group: 'View', title: `Show ignored warnings again (${ignored.length} kind${ignored.length === 1 ? '' : 's'})`, run: () => setIgnored([]) });
    }
    if (project?.remote) {
      const d = remoteDescriptor(project.remote.provider);
      const click = (testid: string) => document.querySelector<HTMLElement>(`[data-testid="${testid}"]`)?.click();
      // These live in the branch menu, so open that first and let it render
      // before clicking through.
      const viaMenu = (testid: string) => { click('branch-menu'); setTimeout(() => click(testid), 0); };
      cmds.push(
        { id: 'remote-push', group: 'Git', title: `Push to ${d.label}`, run: () => viaMenu(`${d.id}-push-btn`) },
        { id: 'remote-pull', group: 'Git', title: `Pull from ${d.label}`, run: () => viaMenu(`${d.id}-pull-btn`) },
        { id: 'remote-change-request', group: 'Git', title: `Open ${d.changeRequest}`, run: () => viaMenu(`${d.id}-open-pr`) },
      );
    } else if (project && (!authEnabled || project.isOwner)) {
      cmds.push({ id: 'remote-publish', group: 'Git', title: 'Publish to a git host…', keywords: 'github gitlab gitea forgejo codeberg repository remote backup sync', run: () => setPublishOpen(true) });
    }
    if (activeFile) {
      cmds.push({
        id: 'rename-file', noRecent: true, group: 'Project', title: `Rename ${activeFile}`, icon: <IconPencil />,
        // renamed in its row of the file tree, as the tree's own Rename does
        run: () => { setTab('files'); setSidebar(false); setRenameRequest({ path: activeFile, n: Date.now() }); },
      });
      cmds.push({
        id: 'delete-file', noRecent: true, group: 'Project', title: `Delete ${activeFile}`, icon: <IconTrash />, run: async () => {
          // no question when the toast's Undo can take it back
          const rootBefore = project?.rootFile;
          // this window's own deletion: the listing that follows is no news from someone else
          localRemovals.current.add(activeFile);
          let res: Awaited<ReturnType<typeof api.deleteFile>> | null;
          try {
            res = await deleteWithUndo(activeFile, false);
            if (!res) return;
            await loadFiles();
            setActiveFile(null);
            onDeleted(activeFile, res, rootBefore);
          } catch (err: any) {
            toast(`Could not delete ${activeFile}: ${err.message}`, 'error');
          } finally {
            setTimeout(() => { localRemovals.current.delete(activeFile); }, 0);
          }
        },
      });
    }
    for (const s of [
      { id: 'fig', title: 'Insert figure', text: '\\begin{figure}[htbp]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{}\n  \\caption{}\n  \\label{fig:}\n\\end{figure}\n' },
      { id: 'tab', title: 'Insert table', text: '\\begin{table}[htbp]\n  \\centering\n  \\begin{tabular}{ll}\n    \\hline\n    A & B \\\\\n    \\hline\n  \\end{tabular}\n  \\caption{}\n  \\label{tab:}\n\\end{table}\n' },
      { id: 'eq', title: 'Insert equation', text: '\\begin{equation}\n  \\label{eq:}\n\\end{equation}\n' },
    ]) {
      cmds.push({ id: `snippet-${s.id}`, group: 'Insert', title: s.title, run: () => insertAtCursor(s.text) });
    }
    for (const f of files.filter(isUserFile)) {
      cmds.push({ id: `open-${f.path}`, group: 'Files', title: f.path, path: true, run: () => openToEdit(f.path) });
    }
    for (const c of pluginCommands) cmds.push({ id: `plugin-${c.id}`, group: c.group || 'Plugins', title: c.title, keywords: c.keywords, run: () => c.run() });
    // A showcase refuses every write; these commands would only fail or open nothing.
    if (project?.readOnly) return cmds.filter((c) => !SHOWCASE_REFUSES.has(c.id) && !c.id.startsWith('engine-') && !c.id.startsWith('remote-'));
    if (asGuest) {
      return cmds.filter((c) => !GUEST_REFUSES.has(c.id) && !c.id.startsWith('engine-') && !c.id.startsWith('remote-')
        && !(project?.canEdit === false && VIEWER_REFUSES.has(c.id)) && !(c.id === 'comment' && project?.role === 'view'));
    }
    if (authEnabled && project?.canEdit === false) return cmds.filter((c) => !VIEWER_REFUSES.has(c.id) && !((c.id === 'comment' || c.id === 'ask-decision') && project.role === 'view') && !c.id.startsWith('engine-') && !c.id.startsWith('remote-'));
    // Someone here on a share link may not reconfigure the project: these would only be refused.
    if (authEnabled && project && !project.isMember) return cmds.filter((c) => !VISITOR_REFUSES.has(c.id) && !c.id.startsWith('engine-'));
    return cmds;
  }, [withAccessible, noTex, accessibleEngines, pluginCommands, deleteWithUndo, files, activeFile, id, branch, auto, spellcheck, vim, toggleVim, changeMarks, toggleChangeMarks, doCompile, toggleAuto, jumpToPdf, jumpToSource, compile.result != null, compile.result?.pdfUrl, outputs, setEngine, setStopOnFirstError, project?.stopOnFirstError, setManualCommits, project?.manualCommits, project?.remote, project?.readOnly, project?.isOwner, project?.isMember, authEnabled, insertAtCursor, loadFiles, loadProject, toast, ignored, setIgnored, draftTypeset, startComment, keys.typeset, keys.jump, keys.comment, keys.search, openSearch, sidebarHidden, setSidebar, mode, paneMode, appearance, reviewClaudeEdits, showSince, user, onDeleted, identity, project?.rootFile, project?.canEdit, project?.role, previewing, phone, shown, formatDocument, asGuest, tourOn, typesetTargets, chooseDocument, otherDoc]);

  // Before anything is typed: what was chosen here last, else the other open
  // files, then a few verbs. The open file is already on screen.
  const paletteIdle = useMemo(() => ({
    storageKey: `aldine.paletteRecent.${id}`,
    suggested: ['typeset', 'search', 'new-file', 'show-history', 'share', 'download-pdf'],
    fill: tabs.filter((p) => p !== activeFile).map((p) => `open-${p}`),
    skip: activeFile ? [`open-${activeFile}`] : [],
  }), [id, tabs, activeFile]);

  const allProblems = useMemo(() => compile.result?.errors?.filter((e) => e.type !== 'typesetting') || [], [compile.result]);
  const errors = allProblems.filter((e) => e.type !== 'warning' || !ignored.includes(warningKey(e.message)));
  /** The project file a problem's row goes to: the file it names, the only .tex, or (an error without a file) the root file. */
  const problemTarget = (e: { type: string; file?: string }) =>
    e.file ? projectFileFor(files, e.file) ?? undefined : texFiles.length === 1 ? texFiles[0].path : e.type === 'error' ? otherDoc ?? project?.rootFile : undefined;
  // The open file's problems at their lines, where the Problems list's rows go;
  // ignored warnings are left out in the editor (hiddenDiagnostics), so ignoring
  // one never puts the others back where the typeset first placed them.
  const diagnosticsHere = useMemo(() => {
    const out: Diagnostic[] = [];
    if (!activeFile || compile.result?.stopped) return out;
    for (const e of allProblems) {
      if (e.line == null) continue;
      if (problemTarget(e) === activeFile) out.push({ line: e.line, severity: e.type === 'error' ? 'error' : 'warning', message: e.message });
    }
    return out;
  }, [allProblems, activeFile, files, project?.rootFile, otherDoc, compile.result?.stopped]); // eslint-disable-line react-hooks/exhaustive-deps
  const hiddenDiagnostics = useMemo(
    () => allProblems.filter((e) => e.type === 'warning' && ignored.includes(warningKey(e.message))).map((e) => e.message),
    [allProblems, ignored],
  );
  const ignoredHere = allProblems.length - errors.length;
  const errCount = errors.filter((e) => e.type === 'error').length;
  const lostCharacters = dropsCharacters(errors);
  // The run's outcome for the status region; an adopted, out-of-date PDF on
  // opening is not news.
  useEffect(() => {
    const r = compile.result;
    if (!r || compile.outdated || (compile.status !== 'ok' && compile.status !== 'error')) return;
    setAnnounce(r.stopped ? 'Typesetting stopped'
      : r.ok ? (lostCharacters ? 'Typeset, but characters are missing in the PDF: the problems list names them' : 'Typeset: the PDF is up to date')
      : errCount > 0 ? `Typesetting stopped on ${errCount} error${errCount === 1 ? '' : 's'}`
      : 'Typesetting failed: the log has the details');
  }, [compile.result, compile.outdated, compile.status, errCount, lostCharacters]);
  /** The first error with a line to go to, where the Problems list's row would go. */
  const firstError = (() => {
    for (const e of errors) {
      if (e.type !== 'error' || e.line == null) continue;
      const target = e.file ? projectFileFor(files, e.file) ?? undefined : texFiles.length === 1 ? texFiles[0].path : undefined;
      if (target != null || !e.file) return { line: e.line, target };
    }
    return null;
  })();
  const warnCount = errors.length - errCount;
  /** Overfull and underfull boxes: text in the margin, or spread too thin. */
  const layout = compile.result?.errors?.filter((e) => e.type === 'typesetting') || [];
  // A stopped run has nothing to fix; the status line says it stopped.
  const showErrors = compile.result != null && !compile.result.stopped && (errors.length > 0 || !compile.result.ok || layout.length > 0);
  const problemsFoldable = errCount === 0 && compile.result?.ok === true;
  // Bad boxes and nothing else: the panel's header is the Layout group's.
  const layoutOnly = problemsFoldable && warnCount === 0 && layout.length > 0;
  // Errors from a run auto-typeset made while you type fold to the header.
  const [fold, setFold] = useState<ErrorsFold & { result: CompileResult | null }>({ ...NO_ERRORS, result: null });
  if (fold.result !== compile.result) setFold({ ...errorsFoldAfter(fold, compile.trigger ?? 'user', runErrorKeys(compile.result)), result: compile.result });
  /** A phone on its side: the switch fits in the toolbar's middle. */
  const phoneWide = phone && winWidth > 640;
  // Held sideways a phone has room for the text or the list, not both: there
  // the list starts as its header. Opened, it stays open from run to run,
  // until the person closes it or a run leaves no problems.
  const [wideOpen, setWideOpen] = useState(false);
  if (wideOpen && compile.result && !compile.result.stopped && !showErrors) setWideOpen(false);
  // A warning that the PDF may be wrong opens the list, until the person closes it on that warning.
  const opener = problemsFoldable ? errors.find((e) => e.open)?.message : undefined;
  const [closedOn, setClosedOn] = useState<string | null>(null);
  const warningsOpen = problemsOpen || (opener !== undefined && opener !== closedOn);
  const toggleWarnings = () => {
    if (warningsOpen && opener !== undefined) setClosedOn(opener);
    if (warningsOpen === problemsOpen) toggleProblems();
  };
  const problemsExpanded = phoneWide ? wideOpen : problemsFoldable ? (layoutOnly ? layoutOpen : warningsOpen) : fold.open;
  const toggleWide = () => setWideOpen((o) => !o);
  /** The sidebar shows the open file's Outline, which Visual's Contents menu would repeat. */
  const outlineShown = !phone && !sidebarHidden && tab === 'files' && outlineOpen && !!outline?.entries.length;
  /** A problem's card in the text asked for the list: it opens, at that line's row. */
  const showProblems = (line: number) => {
    if (phoneWide) setWideOpen(true);
    else if (problemsFoldable) { if (!layoutOnly && !warningsOpen) toggleWarnings(); }
    else setFold((f) => ({ ...f, open: true }));
    requestAnimationFrame(() => {
      const panel = document.querySelector<HTMLElement>('[data-testid="errors-panel"]');
      const row = panel?.querySelector<HTMLElement>(`[data-problem-line="${line}"][data-problem-file="${CSS.escape(activeFile ?? '')}"]`);
      const target = row ? (row.matches('button') ? row : row.querySelector<HTMLElement>('button')) : panel?.querySelector<HTMLElement>('.errors__toggle');
      target?.scrollIntoView({ block: 'nearest' });
      target?.focus({ preventScroll: true });
    });
  };
  const ignoreWarning = (message: string) => {
    const key = warningKey(message);
    const before = ignored;
    setIgnored([...before.filter((k) => k !== key), key]);
    toast('Warnings like this are hidden in this project', 'ok', { label: 'Undo', testId: 'undo-ignore-warning', onClick: () => setIgnored(before) });
  };
  // a PDF is already on screen when the last compile produced one (recompiles keep it visible)
  const hasPdf = compile.result?.pdfUrl != null || pagesShown;
  pdfOnHand.current = hasPdf;
  noTexShown.current = noTex && shown !== 'editor' && !hasPdf && compile.status === 'idle';
  // Without pages there is no true size to show.
  const zoomText = hasPdf && zoomPct != null ? `${zoomPct}%` : zoom === 1 ? 'Fit' : '–';

  // A showcase visitor edits their own copy, opened in its place.
  const [copying, setCopying] = useState(false);
  const copyShowcase = async () => {
    setCopying(true);
    try {
      const c = await api.copyProject(id);
      if (c.remoteError) toast(c.remoteError, 'error');
      navigate(`/p/${c.id}`);
    } catch (err: any) {
      toast(`Could not make a copy: ${err.message}`, 'error');
    } finally {
      setCopying(false);
    }
  };
  if (!project) {
    if (loadError) return <ProjectUnavailable projectId={id} error={loadError} onRetry={() => setLoadTry((n) => n + 1)} />;
    return waited ? <EditorFrame phone={phone} sidebar={!sidebarHidden && !phone} preview={shown !== 'editor'} editor={shown !== 'pdf'} pdfWidth={pdfWidth} sidebarWidth={sidebarWidth} onBack={() => navigate(homeReturn(safeSession.get(HOME_RETURN_KEY)))} /> : <div className="editor-shell" />;
  }

  /** Signed in again over the editor: everything that was refused asks again. */
  const resumeSession = (u: AuthUser) => {
    // One person's waiting edits are not sent under another's name.
    if (user && account.current && account.current !== u.id) {
      if (hasUnsentDocs()) toast(`Edits ${user.name || user.email} had not saved were discarded, because someone else signed in`, 'error');
      else if (hasAtRiskDocs()) toast(`The last edits of ${user.name || user.email} may not be saved, because someone else signed in`, 'error');
      for (const { ytext } of unsavedTexts()) forgetUnsent(ytext);
      closeParkedDocs(() => false, true);
      setPerson((n) => n + 1);
    }
    account.current = u.id;
    setDocAccount(u.id);
    setUser(u);
    setSessionEnded(false);
    setSession((n) => n + 1);
    codeRef.current?.reconnect();
    loadProject();
    loadFiles();
    loadComments();
    document.title = documentTitle(project.name);
    refocusAfterSignIn.current = true;
  };

  /** Editor or PDF on a phone, which has room for one. It has one place that
   *  neither pane owns, so it stays put when tapped and its thumb slides: the
   *  toolbar's middle on a phone held sideways, a bar under the panes when
   *  held upright (the toolbar has no room beside the name and Typeset). */
  const phoneSwitch = (
    <Segmented
      className="phone-switch"
      label="Show"
      testId="phone-switch"
      value={shown === 'pdf' ? 'pdf' : 'editor'}
      onChange={(v) => choosePhoneView(v)}
      options={[
        { value: 'editor', label: 'Editor', testId: 'phone-show-editor' },
        { value: 'pdf', label: 'PDF', testId: 'phone-show-pdf' },
      ]}
    />
  );
  const openThreads = comments.filter((c) => !c.resolved).length;
  const openDecisions = comments.filter(isOpenDecision).length;
  const mayDecide = !locked && !asGuest;
  /** Open threads that wait on this person: with accounts the badge counts these alone, and a dot stands for the others. */
  const forYou = user ? comments.filter((c) => !c.resolved && waitsOn(c, user.id, mayDecide)).length : 0;
  const badge = authEnabled ? forYou : openThreads;
  const threadsWait = forYou > 0 || (!authEnabled && openDecisions > 0);
  /** "1 for you, 2 open decisions, 5 open threads", each only when there are any. */
  const threadsText = [
    ...(forYou ? [`${forYou} for you`] : []),
    ...(openDecisions ? [`${openDecisions} open decision${openDecisions === 1 ? '' : 's'}`] : []),
    ...(openThreads > openDecisions ? [`${openThreads - openDecisions} open thread${openThreads - openDecisions === 1 ? '' : 's'}`] : []),
  ].join(', ');
  /** The pill is not drawn on a phone; its menu still hangs under the toolbar. */
  const drawerKeys = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      setSidebarHidden(true);
      document.querySelector<HTMLElement>('[data-testid="phone-files"]')?.focus({ preventScroll: true });
      return;
    }
    if (e.key !== 'Tab') return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.hasAttribute('disabled') && el.tabIndex >= 0 && el.getClientRects().length > 0);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  /** Focus into a pane, where it was last or on the pane's own stop, and say which pane it is. */
  const enterPane = (p: PaneId) => {
    if (phone && (p === 'editor' || p === 'pdf') && phoneView !== p) {
      // the pane is drawn by the next render: the effect on phoneView focuses it
      paneAfterSwitch.current = p;
      setPhoneView(p);
      return;
    }
    const el = paneEl(p);
    if (!el) return;
    if (p === 'tour') {
      el.querySelector<HTMLElement>('[data-testid="tour-title"]')?.focus({ preventScroll: true });
      say(PANE_NAMES[p]);
      return;
    }
    const last = paneFocus.current[p];
    const text = el.querySelector<HTMLElement>('.cm-content');
    if (p === 'editor' && text) codeRef.current?.focus();
    else if (last?.isConnected && el.contains(last) && last.getClientRects().length > 0 && last.tabIndex >= -1) last.focus({ preventScroll: true });
    else if (p === 'sidebar') (el.querySelector<HTMLElement>('[role="tab"][tabindex="0"]') ?? tabbable(el)[0])?.focus({ preventScroll: true });
    else if (p === 'pdf') (el.querySelector<HTMLElement>('[data-testid="pdf-pane"]') ?? tabbable(el)[0])?.focus({ preventScroll: true });
    else tabbable(el)[0]?.focus({ preventScroll: true });
    say(PANE_NAMES[p]);
  };
  enterPaneRef.current = enterPane;
  /** F6 and Shift+F6: the next or previous pane on screen, wrapping around. */
  paneCycle.current = (dir: 1 | -1) => {
    // a phone's open drawer is modal: Escape closes it first
    if (drawerShown) return;
    // an open tour card is the last stop of the cycle
    const order = [...PANES, 'tour' as const].filter((p) => paneShown(paneEl(p)));
    if (!order.length) return;
    const at = order.findIndex((p) => paneEl(p)?.contains(document.activeElement));
    enterPane(order[at < 0 ? (dir > 0 ? 0 : order.length - 1) : (at + dir + order.length) % order.length]);
  };
  const revision = hasRevision(files);
  /** The sidebar's tabs are one Tab stop: the shown panel's tab (or More,
   *  when it holds the shown panel). Left and Right, Home and End move between
   *  tabs; Enter or Space shows one. */
  const tabStrip = [
    'files', 'search', 'history', ...(revision ? ['revision'] : []), ...(runnerEnabled ? ['runner'] : []),
    ...pluginPanels.filter((p) => PINNED_PANELS.includes(p.id)).map((p) => p.id), 'review',
    ...pluginPanels.filter((p) => !PINNED_PANELS.includes(p.id)).slice(0, extraTabs).map((p) => p.id),
  ];
  const inMore = !tabStrip.includes(tab) && pluginPanels.some((p) => p.id === tab);
  const tabStopId = tabStrip.includes(tab) ? tab : inMore ? null : 'files';
  const sidebarTabId = tabStrip.includes(tab) ? `sidebar-tab-${tab}` : inMore ? 'sidebar-tab-more' : undefined;
  const tabProps = (t: string) => ({ id: `sidebar-tab-${t}`, tabIndex: t === tabStopId ? 0 : -1, 'aria-controls': 'sidebar-panel' });
  const sidebarTabKeys = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')].filter((el) => el.getClientRects().length > 0);
    const at = tabs.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[to]?.focus();
  };
  const openBranchMenu = () => window.dispatchEvent(new CustomEvent(OPEN_BRANCH_MENU, { detail: document.querySelector<HTMLElement>('[data-testid="toolbar-more"]') }));
  /** The toolbar's … sheet: what the bar has no room for. A compact window
   *  keeps the sidebar toggle, the branch, the editing mode and the split
   *  Typeset in the bar; a phone keeps the name and Typeset only. */
  const typesetTip = otherDoc ? `Typeset ${otherDoc}` : 'Typeset';
  /** The response letter in the preview. The server typesets the paper before it, for its page numbers. */
  const typesetLetter = (path: string) => {
    revealRef.current('pdf');
    if (path === (otherDoc ?? project.rootFile)) doCompile();
    else chooseDocument(path === project.rootFile ? null : path);
  };
  /** Typeset another document than the one the preview shows. */
  const documentItems = (testId: string, icon?: React.ReactNode): MenuEntry[] => typesetTargets.map((path) => ({
    id: `doc-${path}`, label: `Typeset ${path}`, icon,
    detail: path === project.rootFile ? 'Back to the main document.' : 'Shows its PDF. The main document stays the same.',
    onSelect: () => { chooseDocument(path === project.rootFile ? null : path); revealRef.current('pdf'); },
    testId: path === project.rootFile ? `${testId}-main-document` : `${testId}-open-document`,
  } as MenuEntry));

  const moreItems = (): MenuEntry[] => [
    { id: 'palette', label: 'Search files and commands', icon: <IconSearch />, onSelect: () => setPaletteOpen(true), testId: 'more-palette' },
    ...(phone ? [{ id: 'files', label: sidebarHidden ? 'Show files' : 'Hide files', icon: <IconSidebar />, onSelect: () => setSidebarHidden((h) => !h), testId: 'sidebar-toggle' } as MenuEntry] : []),
    { id: 'comments', label: 'Comments', shortcut: forYou ? `${forYou} for you` : openDecisions ? `${openDecisions} to decide` : openThreads ? `${openThreads} open` : undefined, icon: <IconComment />, onSelect: () => { setTab('review'); setSidebar(false); }, testId: 'more-comments' },
    ...(phone && visualFile ? [{ id: 'mode', label: 'Visual editing', role: 'checkbox', checked: mode === 'visual', icon: <IconPencil />, onSelect: () => switchMode(mode === 'visual' ? 'source' : 'visual'), testId: 'more-mode' } as MenuEntry] : []),
    // a phone has the Editor/PDF switch on screen; a compact window chooses the layout here
    ...(phone ? [] : [
      { kind: 'separator' } as MenuEntry,
      ...LAYOUTS.map((l) => ({
        id: `layout-${l.id}`, label: LAYOUT_ROWS[l.id], role: 'radio', checked: shown === l.id, icon: (() => { const Icon = LAYOUT_ICONS[l.id]; return <Icon />; })(),
        onSelect: () => chooseLayout(l.id), testId: `more-layout-${l.id}`,
      } as MenuEntry)),
    ]),
    { kind: 'separator' },
    ...(!noComments ? [{ id: 'comment', label: COMMENT_ROW, icon: <IconQuote />, onSelect: startComment, testId: 'more-comment' } as MenuEntry] : []),
    { id: 'share', label: 'Share…', icon: <IconPersonPlus />, onSelect: () => setShareOpen(true), testId: 'more-share' },
    ...(phone ? [{ id: 'branches', label: 'Branches…', shortcut: branch, icon: <IconBranch />, onSelect: openBranchMenu, testId: 'more-branches' } as MenuEntry] : []),
    // a phone's Typeset has no menu of its own: its options are here
    ...(phone && !asGuest ? [
      { kind: 'separator' } as MenuEntry,
      { id: 'auto', label: 'Typeset as you type', role: 'checkbox', checked: auto, icon: <IconRun />, onSelect: toggleAuto, testId: 'more-auto' } as MenuEntry,
      ...documentItems('more-typeset', <IconRun />),
      { id: 'clean', label: 'Typeset from scratch', detail: 'Clears build files, keeps your sources.', icon: <IconRefresh />, disabled: noTex, onSelect: () => doCompile(0, { clean: true }), testId: 'more-typeset-clean' } as MenuEntry,
    ] : []),
    ...(!asGuest ? [{ id: 'presubmission', label: 'Check before submission…', icon: <IconShield />, onSelect: () => setPresubOpen(true), testId: 'more-presubmission' } as MenuEntry] : []),
    ...(!asGuest && !locked ? [{ id: 'revision', label: 'Start a revision round…', icon: <IconReply />, onSelect: () => setRevisionOpen(true), testId: 'more-revision' } as MenuEntry] : []),
    { id: 'settings', label: 'Settings…', icon: <IconGear />, onSelect: () => setSettingsOpen(true), testId: 'more-settings' },
    ...(tourOn ? [{ id: 'tour', label: 'Show the tour', icon: <IconHelp />, onSelect: startTour, testId: 'menu-tour' } as MenuEntry] : []),
    ...(asGuest ? [{ id: 'leave', label: 'Leave project…', icon: <IconSignOut />, onSelect: leaveAsGuest, testId: 'more-guest-leave' } as MenuEntry] : []),
    ...(users.length > 1 ? [{ kind: 'hint', label: `Here now: ${users.map((u) => u.name).join(', ')}`, testId: 'more-presence', standalone: true } as MenuEntry] : []),
  ];
  /** The typeset's state where the preview is not on screen; a click shows it. */
  const busy = compile.status === 'compiling' || agentTypesetting;
  const retry = { label: 'Try again', onClick: () => { void doCompile(); }, testId: 'pdf-retry' };
  const shortKind = busy ? 'busy' : compile.status === 'ok' && compile.result ? 'ok' : compile.status === 'error' ? 'error' : null;
  const waitingForPull = typesetWaiting && compile.status === 'compiling';
  const shortText = shortKind === 'busy' ? (waitingForPull ? 'Waiting for new commits…' : 'Typesetting…')
    : shortKind === 'ok' && lostCharacters ? 'Characters missing'
    : shortKind === 'ok' ? `Typeset in ${((compile.wallMs ?? compile.result!.durationMs) / 1000).toFixed(1)}s`
      : errCount > 0 && !compile.requestError ? `${errCount} error${errCount === 1 ? '' : 's'}` : 'Failed';
  const typesetShort = shortKind ? (
    <button className={`typeset-short typeset-short--${shortKind}`} onClick={() => { if (phone) choosePhoneView('pdf'); else revealRef.current('pdf'); }} data-tip="Show the PDF" aria-label={`${shortText}. Show the PDF`} data-testid="typeset-status-short">
      <span className={`dot dot--${shortKind === 'ok' && lostCharacters ? 'warn' : shortKind}`} /> <span className="typeset-short__text">{shortText}</span>
    </button>
  ) : null;

  // Without auth everyone is owner and member; with it, trust the server's word.
  const isProjectOwner = !authEnabled || !!project.isOwner;
  const canSync = !authEnabled || !!project.isMember;
  // Access exists only with sign-in, and only the owner may change it.
  const canManageSharing = authEnabled && !!project.isOwner;
  const downloads = { projectId: id, branch, pdfUrl: compile.result?.pdfUrl || null, pdfName: pdfFileName(otherDoc ? docTitle(otherDoc) : project.name), outputs, ...(offersSubmission(project, asGuest) ? { onSubmission: () => setSubmissionOpen(true) } : {}), ...(withAccessible ? { onAccessible: () => setAccessibleOpen(true), accessibleNot, ...(otherDoc ? { accessibleOf: project.rootFile } : {}) } : {}) };

  // The documents a typeset can start from: the ones with \documentclass, and the main one.

  // A pasted image goes into the project; only an editor that may write a TeX source takes it.
  const onPasteImage = (image: File, dropped?: { x: number; y: number }) => {
    if (locked || zoteroBib || notUtf8 || !activeFile || !/\.tex$/i.test(activeFile)) return false;
    if (dropped && !codeRef.current?.placeCaretAt(dropped.x, dropped.y)) return false;
    if (image.size > MAX_PASTED_IMAGE) { toast(`The ${dropped ? 'dropped' : 'pasted'} image is larger than 10 MB`, 'error'); return true; }
    const taken = new Set(files.map((f) => f.path));
    const wanted = dropped ? droppedImagePath(image.name, image.type, new Date()) : pastedImagePath(image.type, new Date());
    setPastedImage({ image, path: freePath(wanted, (p) => taken.has(p)) });
    return true;
  };
  const noteIgnored = (paths?: string[]) => {
    const notice = ignoredNotice(paths);
    if (notice) toast(notice, 'info');
  };
  const insertPastedImage = async (image: File, path: string, figure: boolean): Promise<string | null> => {
    const kept = KEPT_TYPES[image.type];
    const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase().replace('jpeg', 'jpg');
    if (kept && ext !== kept) return `This image is a ${kept === 'png' ? 'PNG' : 'JPEG'}: end the name in .${kept}.`;
    if (!kept && ext !== 'png') return 'This image is saved as a PNG: end the name in .png.';
    let content: string;
    let ignored: string[] | undefined;
    try {
      content = toBase64(await (kept ? image : await asPng(image)).arrayBuffer());
    } catch {
      return 'The image could not be read.';
    }
    try {
      ({ ignored } = await api.writeFile(id, branch, path, content, 'base64', { createOnly: true }));
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) return `${path} already exists. Choose another name.`;
      return `Could not save the image: ${(err as Error).message}`;
    }
    const root = project.rootFile ?? '';
    const graphicsPath = relativePath(!pathsFromTop && root.includes('/') ? root.slice(0, root.lastIndexOf('/')) : '', path);
    const projectLabels = figure ? await api.labels(id, branch).catch(() => []) : [];
    setPastedImage(null);
    const inserted = codeRef.current?.insertBesideCaret((before, after, doc) => {
      const label = uniqueLabel(figureLabel(path), new Set([...projectLabels.map((l) => l.label), ...labelsIn(doc)]));
      return placeSnippet(graphicsPath, path, figure, before, after, label);
    });
    if (!inserted) toast(`Saved ${path}, but this file cannot be changed here`, 'error');
    else toast(`Saved ${path}`, 'ok');
    noteIgnored(ignored);
    void loadFiles();
    if (inserted && root) {
      const rootText = root === activeFile ? null : await api.readFile(id, branch, root).catch(() => null);
      if (lacksGraphicx(rootText ?? codeRef.current?.getText() ?? '')) {
        toast(`${root} does not load graphicx, which \\includegraphics needs: add \\usepackage{graphicx} to its preamble`, 'info');
      }
    }
    return null;
  };

  /** For someone who may comment and not edit: where a comment starts, by the name it has on this screen. */
  const howToComment = commentInMenu
    ? `Select words in the text or in the PDF, then open the … menu and choose ${COMMENT_ROW}.`
    : 'Select words in the text or in the PDF, then choose Comment.';
  const showText = viewOnly && !phone && shown === 'pdf' && (
    <button className="btn btn--small" onClick={() => {
      chooseText();
      // the button goes: focus on to what says the text is shown now
      requestAnimationFrame(() => [...document.querySelectorAll<HTMLElement>('[data-testid="pane-layout"] [aria-checked="true"], [data-testid="toolbar-more"]')].find((el) => el.getClientRects().length > 0)?.focus());
    }} data-testid="show-text">Show the text</button>
  );

  return (<>
    <div className={`editor-shell${waited ? ' editor-shell--arrived' : ''}${phone ? ' editor-shell--phone' : ''}`} data-testid="editor-shell" inert={!!sessionEnded || undefined}>
      <PluginHost ctx={pluginCtx} onPanels={(p) => { setPluginPanels(p); setPluginsSettled(true); }} onErrorsActions={setPluginActions} onCommands={setPluginCommands} files={files} />
      {/* the first Tab stops: past the toolbar and the sidebar, straight to the text or the pages */}
      {(phone || shown !== 'pdf') && <a className="skip-link" href="#editor-pane" onClick={(e) => { e.preventDefault(); enterPane('editor'); }} data-testid="skip-to-editor">Skip to editor</a>}
      {(phone || shown !== 'editor') && <a className="skip-link" href="#pdf-pane" onClick={(e) => { e.preventDefault(); enterPane('pdf'); }} data-testid="skip-to-pdf">Skip to PDF</a>}
      <header className="toolbar" aria-label="Project toolbar">
        <div className="toolbar__lead">
          <button className="btn btn--ghost btn--icon" onClick={() => leaving(() => navigate(homeReturn(safeSession.get(HOME_RETURN_KEY))))} data-tip="Back to projects" aria-label="Back to projects" data-testid="back-to-projects"><IconChevronLeft /></button>
          {/* One toggle in one place for both states, so focus stays on it; a
              phone's sidebar is an overlay with its own close button. */}
          {!phone && (
            <button
              className="btn btn--ghost btn--icon"
              onClick={() => setSidebar(!sidebarHidden)}
              aria-label="Sidebar"
              aria-expanded={!sidebarHidden}
              aria-controls="editor-sidebar"
              data-tip-disclosure=""
              data-tip={sidebarHidden ? 'Show the sidebar' : 'Hide the sidebar'}
              data-testid={sidebarHidden ? 'sidebar-expand' : 'sidebar-collapse'}
            >
              <IconSidebar />
            </button>
          )}
          <h1 className="toolbar__title">
            <span
              className="toolbar__name"
              contentEditable={(canSync && !locked) || undefined}
              role={canSync && !locked ? 'textbox' : undefined}
              aria-label={canSync && !locked ? 'Project name' : undefined}
              data-tip={viewOnly ? 'You can view this project, not rename it' : canSync ? undefined : 'Only the owner and collaborators can rename this project'}
              {...tipIfCut(project.name)}
              // read-only, the name still takes focus, so the keyboard reaches why
              tabIndex={viewOnly || !canSync ? 0 : undefined}
              suppressContentEditableWarning
              data-testid="project-name"
              onBlur={(e) => renameProject(e.currentTarget, e.currentTarget.textContent || '')}
              onKeyDown={(e) => {
                // saved where it is: the keyboard stays on the name, as it does for Escape
              if (e.key === 'Enter') { e.preventDefault(); void renameProject(e.currentTarget, e.currentTarget.textContent || ''); }
                // the name as it was, and the keyboard stays on it
                if (e.key === 'Escape') { e.preventDefault(); e.currentTarget.textContent = project.name; }
              }}
            >
              {project.name}
            </span>
          </h1>
          {/* a phone's bar has no room for the branch control (it is in the
              … sheet): a branch other than main is named under the title */}
          {phone && branch !== 'main' && <span className="toolbar__branch-line" data-testid="toolbar-branch-line">{branch}</span>}
          {/* Syncing is members-only and publishing is owner-only server-side —
              don't offer either to someone here on a share link. */}
          {project.remote && canSync && !locked ? (
            <RemoteSync
              projectId={id}
              link={project.remote}
              autopush={!!project.autopush}
              autopull={!!project.autopull}
              remoteTick={remoteTick}
              isOwner={isProjectOwner}
              current={branch}
              manual={!!project.manualCommits}
              reopenAccess={reopenAccess}
              onSwitch={switchBranch}
              onChanged={() => { loadProject(); loadFiles(); }}
              onPulled={() => { loadFiles(); loadProject(); }}
              onAutosyncChange={() => loadProject()}
              onOpenSettings={() => setSettingsOpen(true)}
              onReopened={() => setReopenAccess(false)}
            />
          ) : (
            <BranchMenu
              projectId={id}
              initial={project.branches}
              current={branch}
              onSwitch={switchBranch}
              onChanged={() => { loadProject(); loadFiles(); }}
              onPublish={!project.remote && isProjectOwner && !locked ? () => setPublishOpen(true) : undefined}
              readOnly={locked || asGuest}
              manual={!!project.manualCommits}
            />
          )}
        </div>
        <div className="toolbar__mid">
          {phone && phoneWide ? phoneSwitch : visualFile && (
            <Segmented
              className="toolbar__mode"
              label="Editing mode"
              testId="mode-toggle"
              value={mode}
              onChange={(m, keyboard) => switchMode(m, keyboard)}
              options={[
                { value: 'source', label: 'Source', testId: 'mode-source' },
                { value: 'visual', label: 'Visual', testId: 'mode-visual' },
              ]}
            />
          )}
        </div>
        <div className="toolbar__trail">
          <PaletteTrigger label="Search files and commands" onOpen={() => setPaletteOpen(true)} />
          <div className="toolbar__group">
            {/* the people here keep a slot of their own, so one arriving moves nothing to its right */}
            <div className="toolbar__presence">
              <Presence rows={presenceRows(users, peers, activeFile, identity)} onJump={jumpToPeer} />
            </div>
            <button className="btn toolbar__wide" onClick={() => setShareOpen(true)} data-testid="share-project" data-tip={canManageSharing ? 'Invite people and share links' : 'Who can share this project'}>Share</button>
            <button className="btn btn--ghost btn--icon toolbar__wide" onClick={() => setSettingsOpen(true)} aria-label="Project settings" data-testid="project-settings-open" data-tip="Project settings: compiler, main document, TeX Live"><IconGear /></button>
            {!noComments && (
              <button className={`btn toolbar__wide${viewOnly ? '' : ' btn--ghost btn--icon'}`} onClick={startComment} aria-label="Comment" data-testid="add-comment" {...tip('Comment on the words selected in the text or the PDF', chordFor('comment'))}>
                <IconComment />{viewOnly && 'Comment'}
              </button>
            )}
          </div>
          <div className="toolbar__group">
            <Segmented
              className="layout-toggle toolbar__wide"
              label="Layout"
              testId="pane-layout"
              value={shown}
              onChange={(l) => chooseLayout(l)}
              options={LAYOUTS.map((l) => {
                const Icon = LAYOUT_ICONS[l.id];
                return { value: l.id, label: <Icon />, ariaLabel: l.label, testId: `layout-${l.id}`, extra: tip(l.title) };
              })}
            />
            {!asGuest && <div className="split" role="group" aria-label="Typeset" data-testid="typeset-split">
              <button
                type="button"
                className="split__main"
                // aria-disabled, not disabled: a disabled button would drop the keyboard's focus onto the page
                onClick={() => { if (compile.status !== 'compiling') doCompile(); }}
                aria-disabled={compile.status === 'compiling' || noTex || undefined}
                aria-busy={compile.status === 'compiling' || undefined}
                aria-label="Typeset"
                data-testid="typeset-button"
                {...(noTex ? tip(NO_TEX) : sameChord(chordFor('typeset'), TYPESET_ENTER) ? tip(typesetTip, TYPESET_ENTER) : tip(typesetTip, chordFor('typeset'), TYPESET_ENTER))}
              >
                {compile.status === 'compiling' ? <span className="spinner typeset-spinner" /> : null}
                <span className="typeset-label">Typeset</span>
              </button>
              <MenuButton
                className="split__more"
                label="Typeset options"
                ariaLabel="Typeset options"
                tip="Typeset options"
                placement="bottom-end"
                testId="typeset-options"
                menuTestId="typeset-options-menu"
                sheetTitle="Typeset"
                items={() => [
                  ...documentItems('typeset'),
                  ...(typesetTargets.length ? [{ kind: 'separator' } as MenuEntry] : []),
                  { id: 'auto', label: 'Typeset as you type', detail: 'Shortly after you stop typing.', role: 'checkbox', checked: auto, onSelect: toggleAuto, testId: 'auto-toggle' },
                  { kind: 'separator' },
                  { id: 'clean', label: 'Typeset from scratch', detail: 'Clears build files, keeps your sources.', disabled: noTex, onSelect: () => doCompile(0, { clean: true }), testId: 'typeset-clean' },
                  { kind: 'separator' },
                  { id: 'presubmission', label: 'Check before submission…', onSelect: () => setPresubOpen(true), testId: 'typeset-presubmission' },
                  ...(!locked ? [{ id: 'revision', label: 'Start a revision round…', detail: 'Turn the reviewers’ comments into a response letter.', onSelect: () => setRevisionOpen(true), testId: 'typeset-revision' }] : []),
                ]}
              >
                <IconChevronDown />
              </MenuButton>
            </div>}
            {asGuest && <button className="btn toolbar__wide" onClick={leaveAsGuest} data-testid="guest-leave" data-tip="Stop being a guest in this project">Leave project</button>}
            <button
              className="btn btn--ghost btn--icon toolbar__more"
              onClick={(e) => setMoreOpen({ keyboard: e.detail === 0 })}
              aria-label={openThreads ? `More, ${forYou ? `${forYou} for you, ` : ''}${openDecisions ? `${openDecisions} open decision${openDecisions === 1 ? '' : 's'}${openThreads > openDecisions ? ', ' : ''}` : ''}${openThreads > openDecisions ? `${openThreads - openDecisions} open comment thread${openThreads - openDecisions === 1 ? '' : 's'}` : ''}` : 'More'}
              aria-haspopup="dialog"
              data-tip="More"
              data-testid="toolbar-more"
            >
              <IconEllipsis />
              {openThreads > 0 && <span className="toolbar__more-dot" aria-hidden="true" data-testid="toolbar-more-dot" />}
            </button>
          </div>
        </div>
      </header>
      {moreOpen && (
        <ActionSheet
          label="More"
          testId="toolbar-more-sheet"
          keyboard={moreOpen.keyboard}
          onClose={() => setMoreOpen(null)}
          details
          items={moreItems()}
        />
      )}

      {/* Only the owner can retry (the route is owner-only); once a link
          exists the banner has nothing left to say. */}
      {isProjectOwner && project.remotePending && !project.remote && (
        <RemotePendingBanner key={id} projectId={id} namespace={project.remotePending.namespace} onProvisioned={loadProject} />
      )}
      {project.readOnly && (
        <div className="showcase-note" role="status" data-testid="showcase-note">
          <span className="showcase-note__text">This showcase project is read-only. Make a copy to edit it.</span>
          <button className="btn btn--small btn--primary" onClick={copyShowcase} disabled={copying} data-testid="showcase-copy">{copying ? 'Copying…' : 'Make a copy'}</button>
        </div>
      )}
      {asGuest && (
        <div className="showcase-note" role="status" data-testid="guest-note">
          <span className="showcase-note__text">You’re a guest here, as {guest?.name}. {project.role === 'edit'
            ? 'You can edit the text with the others.'
            : project.role === 'review' ? `You can comment and suggest changes. ${howToComment}` : 'You can read the project.'} The PDF is the one the others typeset last; sign in to typeset it yourself.</span>
          {showText}
        </div>
      )}
      {viewOnly && !asGuest && (
        <div className="showcase-note" role="status" data-testid="view-only-note">
          <span className="showcase-note__text">{project.role === 'view'
            ? <>You can view this project. To comment or edit, ask {project.ownerName || 'its owner'} for access.</>
            : <>You can review this project: comment on it and suggest changes.{` ${howToComment}`} To edit the text, ask {project.ownerName || 'its owner'} for edit access.</>}</span>
          {showText}
        </div>
      )}
      {sinceVisit.since && <SinceLine since={sinceVisit.since} branch={branch} onShow={() => { void showSince(); }} onSeen={() => { void markSinceSeen(); }} />}

      <div className={`workspace${resizing ? ' workspace--resizing' : ''}`}>
        {!sidebarHidden && <div className="sidebar-scrim" onClick={() => setSidebarHidden(true)} aria-hidden="true" data-testid="sidebar-scrim" />}
        <aside
          id="editor-sidebar"
          className={`pane sidebar${sidebarHidden ? ' sidebar--hidden' : ''}`}
          aria-label="Sidebar"
          data-testid="sidebar"
          style={{ '--sidebar-w': `${sidebarWidth}px` } as CSSProperties}
          onKeyDown={phone && !sidebarHidden ? drawerKeys : undefined}
          // one Escape closes the drawer, a tooltip with it
          data-escape-through={drawerShown || undefined}
        >
          <div className="sidebar__tabs" role="tablist" aria-label="Sidebar panels" ref={tabRowRef} onKeyDown={sidebarTabKeys}>
            <button
              className={`sidebar__tab sidebar__tab--icon ${tab === 'files' ? 'sidebar__tab--active' : ''}`}
              onClick={() => setTab('files')}
              role="tab"
              aria-selected={tab === 'files'}
              {...tabProps('files')}
              aria-label="Files"
              data-tip="Files"
              data-testid="tab-files"
            >
              <IconFiles />
            </button>
            <button
              className={`sidebar__tab sidebar__tab--icon ${tab === 'search' ? 'sidebar__tab--active' : ''}`}
              onClick={() => openSearch()}
              role="tab"
              aria-selected={tab === 'search'}
              {...tabProps('search')}
              aria-label="Search"
              {...tip('Search the project', chordFor('search'))}
              data-testid="tab-search"
            >
              <IconSearch />
            </button>
            <button
              className={`sidebar__tab sidebar__tab--icon ${tab === 'history' ? 'sidebar__tab--active' : ''}`}
              onClick={() => setTab('history')}
              role="tab"
              aria-selected={tab === 'history'}
              {...tabProps('history')}
              aria-label="History"
              data-tip="History: every change, and the way back"
              data-testid="tab-history"
            >
              <IconHistory />
            </button>
            {revision && (
              <button
                className={`sidebar__tab sidebar__tab--icon ${tab === 'revision' ? 'sidebar__tab--active' : ''}`}
                onClick={() => setTab('revision')}
                role="tab"
                aria-selected={tab === 'revision'}
                {...tabProps('revision')}
                aria-label="Revision"
                data-tip="Revision: the reviewers’ points and what is open"
                data-testid="tab-revision"
              >
                <IconReply />
              </button>
            )}
            {runnerEnabled && (
              <button
                className={`sidebar__tab sidebar__tab--icon ${tab === 'runner' ? 'sidebar__tab--active' : ''}`}
                onClick={() => setTab('runner')}
                role="tab"
                aria-selected={tab === 'runner'}
                {...tabProps('runner')}
                aria-label="Run (experimental)"
                data-tip="Run (experimental): a command on a copy of the project"
                data-testid="tab-runner"
              >
                <IconRun />
              </button>
            )}
            {pluginPanels.filter((p) => PINNED_PANELS.includes(p.id)).map((p) => {
              const Icon = PANEL_ICONS[p.id];
              return (
                <button key={p.id} className={`sidebar__tab sidebar__tab--icon ${tab === p.id ? 'sidebar__tab--active' : ''}`} onClick={() => setTab(p.id)} role="tab" aria-selected={tab === p.id} {...tabProps(p.id)} aria-label={p.title} data-tip={p.title} data-testid={`tab-${p.id}`}>
                  {Icon ? <Icon /> : p.title.slice(0, 1)}
                </button>
              );
            })}
            {(() => {
              const label = openThreads ? `Comments, ${threadsText}` : 'Comments';
              return (
                <button className={`sidebar__tab sidebar__tab--icon ${tab === 'review' ? 'sidebar__tab--active' : ''}`} onClick={() => setTab('review')} role="tab" aria-selected={tab === 'review'} {...tabProps('review')} aria-label={label} data-tip={label} data-testid="tab-review">
                  <IconComment />
                  {badge > 0 ? <span className={`sidebar__badge${threadsWait ? ' sidebar__badge--waiting' : ''}`} aria-hidden="true" data-testid="tab-review-count">{badge > 99 ? '99+' : badge}</span>
                    : openThreads > 0 && <span className="sidebar__badge sidebar__badge--dot" aria-hidden="true" data-testid="tab-review-dot" />}
                </button>
              );
            })()}
            {pluginPanels.filter((p) => !PINNED_PANELS.includes(p.id)).slice(0, extraTabs).map((p) => {
              const Icon = PANEL_ICONS[p.id];
              return (
                <button key={p.id} className={`sidebar__tab sidebar__tab--icon ${tab === p.id ? 'sidebar__tab--active' : ''}`} onClick={() => setTab(p.id)} role="tab" aria-selected={tab === p.id} {...tabProps(p.id)} aria-label={p.title} data-tip={p.title} data-testid={`tab-${p.id}`} data-overflow="">
                  {Icon ? <Icon /> : p.title.slice(0, 1)}
                </button>
              );
            })}
            {(() => {
              const more = pluginPanels.filter((p) => !PINNED_PANELS.includes(p.id)).slice(extraTabs);
              const shown = more.find((p) => p.id === tab);
              if (!more.length) return null;
              return (
                <div className="sidebar__more sidebar__more--icon">
                  <MenuButton
                    className={`sidebar__tab ${shown ? 'sidebar__tab--active' : ''}`}
                    role="tab"
                    selected={!!shown}
                    tabIndex={shown ? 0 : -1}
                    id="sidebar-tab-more"
                    label="More panels"
                    ariaLabel={shown ? `More panels: ${shown.title}` : 'More panels'}
                    tip={shown ? `More panels: ${shown.title}` : 'More panels'}
                    placement="bottom-end"
                    testId="tab-more"
                    menuTestId="tab-more-menu"
                    items={more.map((p) => {
                      const Icon = PANEL_ICONS[p.id];
                      return { id: p.id, label: p.title, icon: Icon ? <Icon /> : undefined, checked: tab === p.id, role: 'radio' as const, testId: `tab-${p.id}`, onSelect: () => setTab(p.id) };
                    })}
                  >
                    <IconEllipsis />
                  </MenuButton>
                </div>
              );
            })()}
            {phone && <button className="sidebar__collapse" onClick={() => { setSidebar(true); document.querySelector<HTMLElement>('[data-testid="toolbar-more"]')?.focus(); }} data-tip="Hide the sidebar" aria-label="Hide the sidebar" data-testid="sidebar-collapse"><IconSidebar /></button>}
          </div>
          <div className="sidebar__body" role="tabpanel" id="sidebar-panel" aria-labelledby={sidebarTabId}>
            {/* Files, History and Review stay mounted too, like Search below:
                the tree's view, a half-typed reply or commit message and each
                panel's scroll survive a trip to another tab. */}
            <div className="sidebar__panel" style={{ display: tab === 'files' ? 'block' : 'none' }}>
              {listFailed && activeFile && <p className="files-failed" data-testid="files-failed">The file list could not be loaded.{listFailed.retry && ' It is tried again every few seconds.'}</p>}
              <FileTree
                files={listFailed && filesFor !== `${id}::${branch}` ? NO_FILES : files}
                active={activeFile}
                rootFile={project.rootFile}
                projectId={id}
                branch={branch}
                onOpen={(path) => { if (phone) rememberPhonePane('editor'); openFile(path); }}
                newFileRequest={newFileRequest}
                newFileKind={newEntryKind}
                onNewFileHandled={() => { setNewFileRequest(0); setNewEntryKind('file'); }}
                renameRequest={renameRequest}
                hidden={tab !== 'files'}
                readOnly={locked}
                agentMarks={agentTreeMarks}
                changeMarks={changeTreeMarks}
                changeNoun={project.manualCommits ? 'commit' : 'checkpoint'}
                onCreate={async (path) => {
                  try {
                    const { ignored } = await api.createFile(id, branch, path);
                    await loadFiles();
                    noteIgnored(ignored);
                    loadProject(); // the first .tex of a rootless project becomes its root
                    setActiveFile(path);
                  } catch (err: any) {
                    if (/already exists/i.test(err?.message)) { toast(`"${path}" already exists`, 'error'); setActiveFile(path); }
                    else toast(`Could not create file: ${err.message}`, 'error');
                  }
                }}
                onCreateFolder={async (path) => {
                  try {
                    const { ignored } = await api.createFile(id, branch, `${path}/${KEEP_FILE}`);
                    await loadFiles();
                    noteIgnored(ignored);
                  } catch (err: any) {
                    toast(/already exists/i.test(err?.message) ? `"${path}" already exists` : `Could not create folder: ${err.message}`, 'error');
                  }
                }}
                onDropImage={(image, at) => onPasteImage(image, at)}
                onUploaded={async (paths, ignored) => {
                  await loadFiles();
                  toast(paths.length === 1 ? `Uploaded ${paths[0]}` : `Uploaded ${paths.length} files`, 'ok');
                  noteIgnored(ignored);
                }}
                onDelete={async (path) => {
                  localRemovals.current.add(path);
                  const rootBefore = project.rootFile;
                  try {
                    const res = await deleteWithUndo(path, files.some((f) => f.type === 'dir' && f.path === path) || files.some((f) => within(f.path, path) && f.path !== path));
                    if (!res) return;
                    await loadFiles();
                    loadProject(); // deleting the root re-derives (or unsets) it
                    // the open file's neighbour in the strip takes its place, when one survives
                    if (activeFile && within(activeFile, path)) setActiveFile(closeTabIn(tabs.filter((p) => p === activeFile || !within(p, path)), activeFile, activeFile).active);
                    onDeleted(path, res, rootBefore);
                  } catch (err: any) {
                    toast(`Could not delete ${path}: ${err.message}`, 'error');
                  } finally {
                    setTimeout(() => { localRemovals.current.delete(path); }, 0);
                  }
                }}
                onRename={async (from, to) => {
                  const own = { from, to };
                  renamingHere.current.add(own);
                  try {
                    const { ignored } = await api.renameFile(id, branch, from, to, identity.name);
                    noteIgnored(ignored);
                    // before the listing changes, which would drop the old paths from the strip
                    followRenames([...new Set([activeFileRef.current, ...openTabsRef.current, docRef.current])]
                      .flatMap((p) => (p && within(p, from) ? [{ from: p, to: to + p.slice(from.length) }] : [])));
                    await loadFiles();
                    renamedDoc.current = null;
                    loadProject(); // the root designation may have moved with the rename
                    return true;
                  } catch (err: any) {
                    return /already exists/i.test(err?.message) ? `"${to}" already exists` : `Could not rename: ${err.message}`;
                  } finally {
                    renamingHere.current.delete(own);
                  }
                }}
                onSetRoot={canSync && !locked ? setRootFile : undefined}
                after={activeFile && !previewing && /\.tex$/i.test(activeFile) && (
                  <Outline
                    entries={outline?.key === paneKey ? outline.entries : null}
                    current={outline?.key === paneKey ? outline.current : -1}
                    open={outlineOpen}
                    onToggle={toggleOutline}
                    onPick={(h) => {
                      revealRef.current('editor');
                      if (phone) setSidebarHidden(true);
                      codeRef.current?.revealPos(h.pos);
                    }}
                  />
                )}
              />
            </div>
            <div className="sidebar__panel" style={{ display: tab === 'history' ? 'block' : 'none' }}><HistoryPanel projectId={id} branch={branch} version={historyVersion} live={agentPresent} manual={!!project?.manualCommits} focusRequest={commitFocusRequest} onFocusHandled={() => setCommitFocusRequest(0)} readOnly={locked} onRevert={reverts.run} reverting={reverts.reverting} jumps={leftJumps} onReverted={() => onDocChanged(true)} hidden={tab !== 'history'} /></div>
            <div className="sidebar__panel" style={{ display: tab === 'review' ? 'block' : 'none' }}>
              <ReviewPanel
                projectId={id}
                comments={placedComments}
                branch={branch}
                branches={branchNames}
                shown={tab === 'review'}
                load={commentsFor === `${id}::${branch}` ? commentsLoad : 'loading'}
                onRetry={loadComments}
                activeFile={activeFile}
                onReveal={revealComment}
                onResolve={(c, resolved) => (c.tracked && resolved ? settleSuggestion(c, 'keep') : resolveComment(c, resolved))}
                onDelete={deleteComment}
                onReply={replyToComment}
                onAccept={async (c) => { await settleSuggestion(c); }}
                onUndo={async (c) => { await settleSuggestion(c, 'undo'); }}
                onAttach={attachComment}
                canDelete={(c) => !authEnabled || (!!project.isMember && !viewOnly) || (!!c.authorId && c.authorId === (user?.id ?? (asGuest ? guest?.id : undefined)))}
                canAccept={!locked}
                fileOrder={Object.keys(docWords?.files ?? {})}
                active={activeComment}
                linked={linkedComment}
                people={people}
                meId={user?.id}
                authorId={user?.id ?? (asGuest ? guest?.id : undefined)}
                onAssign={assignComment}
                canDecide={mayDecide}
                onDecide={decideComment}
                readOnly={noComments}
                {...(!project.readOnly ? { readOnlyNote: 'No comments yet. You can view this project, not comment on it.' } : {})}
              />
            </div>
            {/* Always mounted, like the plugin panels: the query, the toggles
                and the results survive a trip to another tab. */}
            <div className="sidebar__panel" style={{ display: tab === 'search' ? 'block' : 'none' }}>
              <SearchPanel
                projectId={id}
                branch={branch}
                rootFile={project.rootFile}
                manual={!!project.manualCommits}
                author={identity.name}
                focus={searchFocus}
                version={searchVersion}
                onOpenMatch={openMatch}
                onReplaced={onReplaced}
                readOnly={locked}
              />
            </div>
            {revision && (
              <div className="sidebar__panel" style={{ display: tab === 'revision' ? 'block' : 'none' }}>
                <RevisionPanel
                  projectId={id}
                  branch={branch}
                  files={files}
                  version={`${historyVersion}:${treeChangesTick}`}
                  hidden={tab !== 'revision'}
                  comments={placedComments}
                  people={people}
                  meId={user?.id}
                  prefer={newLetter}
                  onJump={(file, target) => { if (phone) setSidebarHidden(true); revealRef.current('editor'); jumpToLine((text) => placeOf(text, target), file); }}
                  onAssign={assignPoint}
                  canAssign={!noComments}
                  onTypeset={asGuest ? undefined : typesetLetter}
                  onNewRound={locked || asGuest ? undefined : () => setRevisionOpen(true)}
                  onReferHere={locked || asGuest || previewing || !/\.(tex|ltx)$/i.test(activeFile ?? '') || activeFile === newLetter ? undefined : () => void referToPlace()}
                  onChangesPdf={locked || asGuest ? undefined : () => setChangesOpen(true)}
                />
              </div>
            )}
            {runnerEnabled && (
              <div className="sidebar__panel" style={{ display: tab === 'runner' ? 'block' : 'none' }}>
                <RunnerPanel projectId={id} branch={branch} readOnly={locked} onChanged={() => onDocChanged(true)} onOpenFile={openFile} scripts={runnerScripts} />
              </div>
            )}
            {pluginPanels.map((p) => (
              <div key={p.id} className="sidebar__panel" style={{ display: tab === p.id ? 'block' : 'none' }}>
                <PluginPanelFrame title={p.title} mount={p.mount} />
              </div>
            ))}
          </div>
        </aside>
        {!sidebarHidden && (
          <Splitter
            className="resizer--sidebar"
            value={sidebarWidth}
            min={SIDEBAR_MIN}
            max={sidebarMax}
            side={1}
            label="Resize sidebar"
            testId="sidebar-resizer"
            onResize={resizeSidebar}
            onReset={() => { sidebarChosen.current = SIDEBAR_DEFAULT; setSidebarWidth(Math.min(SIDEBAR_DEFAULT, sidebarMax)); safeStorage.remove(SIDEBAR_WIDTH); }}
            onDragging={setResizing}
          />
        )}

        <main
          ref={editorPaneRef}
          id="editor-pane"
          className={`pane pane--editor${shown === 'pdf' ? ' pane--away' : ''}`}
          aria-label="Editor"
          style={{ flex: 1 }}
        >
          {/* The open files are the header, beside the sidebar's tabs and the
              preview's header: one band, one rule across the window. */}
          <div className="pane__header editor-head">
            {phone ? (
              // a phone has no room for tabs: the open file's name is the way to the others
              <button
                type="button"
                className="phone-file"
                onClick={() => { setTab('files'); setSidebar(false); }}
                aria-label={activeFile ? `${activeFile}. Show the files` : 'Show the files'}
                aria-expanded={!sidebarHidden}
                aria-controls="editor-sidebar"
                data-testid="phone-files"
              >
                <IconFile />
                {activeFile ? <TabLabel path={activeFile} testId="active-file" /> : <span className="file-tab__label">Files</span>}
                <IconChevronDown size="s" />
              </button>
            ) : <FileTabs tabs={tabs} active={activeFile} onSelect={openFile} onClose={closeTab} />}
            {activeFile && !previewing && paneMode === 'visual' && editorWide && <FormatToolbar target={codeRef} state={formatState} outlineShown={outlineShown} />}
            {unsent.stuck && <button type="button" className="sync-status sync-status--offline sync-status--ask" onClick={() => { unsent.ask(); void onAccessDenied(); }} data-testid="unsent-edits"><span className="dot dot--warn" aria-hidden="true" />Edits not saved…</button>}
            {activeFile && !previewing && !deletedOpen && sync?.key === paneKey && (unstored || !(unsent.stuck && sync.state.connected))
              ? <SyncStatus state={{ ...sync.state, unsynced: sync.state.unsynced || hasUnsentDocs(), unstored, atRisk: atRisk || sync.state.atRisk }} readOnly={locked || notUtf8} onExplain={explainUnsaved} />
              : unstored ? <SyncStatus state={UNSTORED} onExplain={explainUnsaved} />
                : atRisk && !unsent.stuck && !deletedOpen && <SyncStatus state={{ ...UNSTORED, unstored: false, atRisk, online: navigator.onLine }} onExplain={explainUnsaved} />}
            {activeFile && !previewing && shown === 'editor' && typesetShort}
            {activeFile && !previewing && (
              <button
                className="btn btn--ghost btn--small pane__find"
                onClick={() => codeRef.current?.openFind()}
                {...tip('Find in this file', { mod: true, shift: false, alt: false, key: 'f' })}
                aria-label="Find in this file"
                data-testid="find-open"
              >
                <IconSearch />
              </button>
            )}
          </div>
          {activeFile && previewing ? (
            <FilePreview key={`${id}::${branch}::${activeFile}`} projectId={id} branch={branch} path={activeFile} entry={activeEntry} stageRef={previewRef} />
          ) : activeFile ? (
            <>
              {paneMode === 'visual' && !editorWide && <div className="pane__header pane__toolrow"><FormatToolbar target={codeRef} state={formatState} outlineShown={outlineShown} /></div>}
              {agentWait?.key === paneKey && agentWait.notice.id !== agentWaitDismissed && (
                <div className="remote-pending" role="status" data-testid="agent-wait-banner">
                  <span className="remote-pending__text">{agentWait.notice.agent} wants to edit this paragraph and is waiting until you pause typing.</span>
                  <button className="btn btn--small btn--primary" data-testid="agent-wait-allow" onClick={() => { codeRef.current?.allowAgentWait(agentWait.notice.id); setAgentWaitDismissed(agentWait.notice.id); codeRef.current?.focus(); }}>Allow now</button>
                  <button className="btn btn--small" data-testid="agent-wait-dismiss" onClick={() => { setAgentWaitDismissed(agentWait.notice.id); codeRef.current?.focus(); }}>Not now</button>
                </div>
              )}
              {deletedOpen && (
                <div className="remote-pending remote-pending--wrap" role="status" data-testid="deleted-file-banner">
                  <span className="remote-pending__text">{deletedOpen.text}{deletedOpen.replaced ? ' There is a new file with this name now. This is the deleted text' : ' This is its text'} as this tab had it, read-only.{shownDoc(paneKey)?.hasUnsent() ? ` ${perhapsSaved(shownDoc(paneKey)!.ytext) ? 'Its last edits may be' : 'It has edits that are'} saved nowhere else.` : ''}</span>
                  <button className="btn btn--small btn--primary" data-testid="deleted-file-download" onClick={downloadDeleted}>Download</button>
                  {deletedOpen.replaced && <button className="btn btn--small" data-testid="deleted-file-open-new" onClick={() => openReplacement.current()}>Open the new file</button>}
                  {!locked && !project.manualCommits && <button className="btn btn--small" data-testid="deleted-file-history" onClick={() => { setTab('history'); setSidebar(false); }}>Open History</button>}
                  <button className="btn btn--small" data-testid="deleted-file-close" onClick={() => closeDeleted(deletedOpen.path)}>Close</button>
                </div>
              )}
              {zoteroBib && (
                <div className="remote-pending" role="status" data-testid="zotero-bib-banner">
                  <span className="remote-pending__text">Synced from Zotero, so it opens read-only: each sync replaces this file. Change entries in Zotero, then sync.</span>
                  <button className="btn btn--small" onClick={() => pluginCtx.showPanel('plugin:zotero')} data-testid="zotero-bib-banner-open">Open Zotero</button>
                </div>
              )}
              {notUtf8 && (
                <div className="remote-pending" role="status" data-testid="not-utf8-banner">
                  <span className="remote-pending__text">This file is not saved as UTF-8, so it opens read-only: saving it here would lose the characters shown as �. To edit it, save it as UTF-8 in an editor on your computer, then upload it again.</span>
                </div>
              )}
              <CodePane
                key={`${id}::${branch}::${pane.current.n}::${person}::${reopened}`}
                ref={codeRef}
                onTabLeaves={() => say('Tab now leaves the editor')}
                projectId={id}
                branch={branch}
                filePath={activeFile}
                rootFile={project?.rootFile}
                onUsers={setUsers}
                onDocChanged={onDocChanged}
                live={live}
                onStats={setStats}
                spellcheck={spellcheck}
                spellLang={spellLang}
                onOutline={(o) => setOutline({ key: paneKey, ...o })}
                vim={vim}
                onRefusedInput={() => { typedWhileGone.current = true; }}
                onWrite={doCompile}
                onAccessDenied={onAccessDenied}
                onDocEnded={(reason) => void onDocEnded(reason, activeFile)}
                onScope={(ro) => { if ((ro && !locked && !notUtf8) || (!ro && viewOnly)) { loadProject(); void loadFiles(); } }}
                onOpenComment={openCommentInReview}
                onCommentCaret={markCaretComment}
                onCommentPlaces={onCommentPlaces}
                onUndoStep={undoStep}
                mode={paneMode}
                identity={identity}
                readOnly={locked || zoteroBib || notUtf8 || !!deletedOpen}
                onSync={(state) => setSync({ key: paneKey, state })}
                agentSeenAt={unseen.seenAt}
                changeMarks={changeMarks}
                baselineVersion={historyVersion}
                manualCommits={!!project?.manualCommits}
                onFormat={formatDocument}
                onAgentWait={(notice) => setAgentWait(notice ? { key: paneKey, notice } : null)}
                onPasteImage={onPasteImage}
                onFormatState={setFormatState}
                diagnostics={diagnosticsHere}
                diagnosticsRun={compile.result?.errors}
                hiddenDiagnostics={hiddenDiagnostics}
                onShowProblems={showProblems}
              />
            </>
          ) : listFailed ? (
            <div className="pdf-empty" data-testid="files-error">
              <p role="alert">The file list could not be loaded.{listFailed.reason && ` ${listFailed.reason}`}</p>
              <button className="btn btn--primary" ref={listRetryRef} aria-disabled={listing || undefined} data-testid="files-error-retry" onClick={() => { if (listing) return; setListing(true); setLoadTry((n) => n + 1); }}>{listing ? 'Trying…' : 'Try again'}</button>
            </div>
          ) : filesLoaded && !hasFiles ? (
            <div className="pdf-empty" data-testid="empty-project">
              {project.readOnly ? (
                <p data-testid="empty-showcase">This showcase project is read-only. Make a copy to edit it.</p>
              ) : viewOnly ? (
                <p>This project has no files yet.</p>
              ) : (
                <>
                  <p>Create a file to start writing.</p>
                  <button className="btn btn--primary" data-testid="empty-new-file" onClick={() => { setTab('files'); setNewFileRequest((n) => n + 1); }}>New file</button>
                </>
              )}
            </div>
          ) : (
            <div className="pdf-empty"><p>Select a file to start writing.</p></div>
          )}
          {activeFile && hasLintWarnings(activeFile, files.some((f) => f.path === 'RESULTS.md' && f.type === 'file')) && (
            <MemoryWarnings project={id} branch={branch} file={activeFile} version={`${historyVersion}:${treeChangesTick}`} onJump={(line) => jumpToLine(line, activeFile)} />
          )}
          {showErrors && (() => {
            const failed = !compile.result!.ok;
            const errorFiles = new Set(errors.flatMap((e) => (e.type === 'error' && e.file ? [projectFileFor(files, e.file) ?? e.file] : [])));
            const openThere = errorFiles.size > 0 ? editorIn(errorFiles, presenceRows(users, peers, activeFile, identity), authEnabled ? people : null) : undefined;
            const counts = [
              errCount > 0 ? `${errCount} error${errCount === 1 ? '' : 's'}` : '',
              warnCount > 0 ? `${warnCount} warning${warnCount === 1 ? '' : 's'}` : '',
              layoutOnly ? `${layout.length} layout note${layout.length === 1 ? '' : 's'}` : '',
            ].filter(Boolean).join(', ') || (failed ? 'Failed' : '');
            const label = <><span className="errors__title">Problems</span>{counts && <><span className="visually-hidden">, </span><span className="errors__count">{counts}</span></>}</>;
            const chev = (open: boolean) => <span className={`errors__chev${open ? ' errors__chev--open' : ''}`} aria-hidden><IconChevronRight /></span>;
            // A row links to its line in the file it names, in the only .tex
            // there is, or (for an error TeX gave no file) in the main document.
            // A file that is not the project's (an installed .sty) has no line
            // here to go to.
            const unicodeOffer = [...errors].sort((a, b) => (a.type === 'error' ? 0 : 1) - (b.type === 'error' ? 0 : 1)).find((x) => offersUnicodeEngine(x.message));
            // the warning the list opens for stands above the others
            const weight = (e: (typeof errors)[number]) => (e.type === 'error' ? 0 : e.open ? 1 : 2);
            const row = (e: (typeof errors)[number], i: number, testId?: string) => {
              const hint = adviceFor(e, !authEnabled || admin);
              const stop = e.stopped && STOPPED[e.stopped];
              const file = e.file;
              const target = file ? projectFileFor(files, file) ?? undefined : texFiles.length === 1 ? texFiles[0].path : undefined;
              const clickable = e.line != null && (target != null || (e.type === 'error' && !file));
              const kind = e.type === 'typesetting' ? 'layout' : e.type;
              // where the editor's "Show in Problems" finds this row
              const at = { 'data-problem-line': e.line ?? undefined, 'data-problem-file': problemTarget(e) };
              const severity = e.type === 'error' ? 'Error' : e.type === 'warning' ? 'Warning' : 'Layout';
              // three fixed columns: the severity's glyph, the message, where
              const body = (
                <>
                  <span className={`errors__sev errors__sev--${kind}`} aria-hidden="true" />
                  <span className="errors__msgwrap">
                    <span className="errors__msg" title={e.message}><span className="visually-hidden">{severity}: </span>{e.message}</span>
                    {hint && <span className={`errors__hint${hint.startsWith('Ask ') ? ' errors__hint--ask' : ''}`}>{hint}</span>}
                    {stop && <span className="errors__stopped" data-testid="problem-stopped">{stop}</span>}
                  </span>
                  <span className="errors__line">{e.line != null ? (file ? `${fileLabel(file)}:${e.line}` : `line ${e.line}`) : ''}</span>
                </>
              );
              if (e.type === 'warning') {
                return (
                  <div key={i} className="errors__row errors__row--warning" data-testid="problem-warning" {...at}>
                    {clickable
                      ? <button className="errors__jump" onClick={() => jumpToLine(e.line, target)}>{body}</button>
                      : <span className="errors__jump errors__jump--still">{body}</span>}
                    <button className="btn btn--text btn--small errors__ignore" onClick={() => ignoreWarning(e.message)} data-tip="Hide warnings like this one in this project" data-testid="problem-ignore">Ignore</button>
                  </div>
                );
              }
              // once, on the first such error: each character the engine stops at is a row of its own
              if (e === unicodeOffer && project?.engine === 'pdf' && !project.readOnly && !(authEnabled && !project.isMember)) {
                return (
                  <div key={i} className="errors__row errors__row--offer" data-testid="problem-unicode" {...at}>
                    {clickable
                      ? <button className="errors__jump" onClick={() => jumpToLine(e.line, target)}>{body}</button>
                      : <span className="errors__jump errors__jump--still">{body}</span>}
                    <button className="btn btn--small errors__offer" onClick={typesetWithUnicodeFont} data-testid="problem-engine-font">Typeset with XeLaTeX and a font that has these characters</button>
                    {ENGINES.filter((x) => x.id !== 'pdf').map((x) => (
                      <button key={x.id} className="btn btn--text btn--small errors__offer" onClick={() => setEngine(x.id)} data-testid={`problem-engine-${x.id}`}>Typeset with {x.label}</button>
                    ))}
                  </div>
                );
              }
              return clickable ? (
                <button key={i} className="errors__row" onClick={() => jumpToLine(e.line, target)} data-testid={testId} {...at}>{body}</button>
              ) : (
                <div key={i} className="errors__row errors__row--plain" data-testid={testId} {...at}>{body}</div>
              );
            };
            const capped = (list: typeof errors, testId?: string) => {
              // the error TeX stopped at stays in view past the cap: it says there is no PDF
              const stop = list.findIndex((e) => e.stopped);
              const shown = stop >= 50 ? [...list.slice(0, 49), list[stop]] : list.slice(0, 50);
              return (
                <>
                  {shown.map((e, i) => row(e, i, testId))}
                  {list.length > shown.length && (
                    <div className="errors__row errors__row--plain">
                      <span className="errors__sev" aria-hidden="true" />
                      <span className="errors__msg">… {list.length - shown.length} more — open the log for the full list.</span>
                    </div>
                  )}
                </>
              );
            };
            return (
              <>
              {problemsExpanded && !phone && (
                <Splitter
                  orientation="horizontal"
                  value={problemsClamp(problemsHeight ?? problemsDrawn ?? PROBLEMS_DEFAULT)}
                  min={PROBLEMS_MIN}
                  max={problemsMax()}
                  side={-1}
                  label="Resize the problems list"
                  testId="problems-resizer"
                  onResize={(h, done) => { setProblemsHeight(h); if (done) safeStorage.set(PROBLEMS_HEIGHT, String(Math.round(h))); }}
                  onReset={() => { setProblemsHeight(null); safeStorage.remove(PROBLEMS_HEIGHT); }}
                />
              )}
              <div ref={problemsRef} className={`errors${problemsExpanded ? '' : ' errors--folded'}${problemsHeight != null ? ' errors--sized' : ''}`} data-testid="errors-panel" data-open={problemsExpanded ? 'true' : 'false'} style={problemsHeight != null ? { '--errors-h': `${problemsClamp(problemsHeight)}px` } as CSSProperties : undefined}>
                <div className="errors__head">
                  {problemsFoldable ? (warnCount > 0 || layoutOnly ? (
                    <button className="errors__toggle" onClick={phoneWide ? toggleWide : layoutOnly ? toggleLayout : toggleWarnings} aria-expanded={problemsExpanded} data-testid="problems-toggle">
                      {chev(problemsExpanded)}{label}
                    </button>
                  ) : <span>{label}</span>) : (
                    <button className="errors__toggle" onClick={phoneWide ? toggleWide : () => setFold((f) => ({ ...toggleErrors(f), result: f.result }))} aria-expanded={problemsExpanded} data-testid="errors-toggle">
                      {chev(problemsExpanded)}{label}
                    </button>
                  )}
                  {phone ? (
                    // a phone keeps the head on one row: its actions are a menu
                    <MenuButton
                      className="btn btn--ghost btn--icon errors__more"
                      label="Problems"
                      ariaLabel="More for the problems list"
                      placement="bottom-end"
                      sheetTitle="Problems"
                      testId="problems-more"
                      menuTestId="problems-more-menu"
                      items={[
                        ...(failed ? pluginActions.map((a) => ({ id: a.id, label: a.label, testId: `errors-action-${a.id}`, onSelect: a.run })) : []),
                        ...(ignoredHere > 0 ? [{ id: 'unignore', label: `Show ${ignoredHere} ignored`, testId: 'problems-unignore', onSelect: () => setIgnored([]) }] : []),
                        { id: 'log', label: 'View log', testId: 'view-log', onSelect: () => setShowLog(true) },
                      ]}
                    >
                      <IconEllipsis />
                    </MenuButton>
                  ) : (
                  <span className="errors__actions">
                    {ignoredHere > 0 && (
                      <button className="btn btn--text btn--small" onClick={() => setIgnored([])} data-tip="Show the warnings you ignored in this project again" data-testid="problems-unignore">
                        {ignoredHere} ignored · Show
                      </button>
                    )}
                    {failed && pluginActions.map((a) => (
                      <button key={a.id} className="btn btn--text btn--small" onClick={a.run} data-tip={a.title} data-testid={`errors-action-${a.id}`}>{a.label}</button>
                    ))}
                    <button className="btn btn--text btn--small" onClick={() => setShowLog(true)} data-testid="view-log">View log</button>
                  </span>
                  )}
                </div>
                {problemsExpanded && (layoutOnly ? capped(layout, 'problem-layout') : (
                  <>
                    {openThere && (
                      <div className="errors__row errors__row--plain" data-testid="errors-peer">
                        <span className="errors__sev" aria-hidden="true" />
                        <span className="errors__msg errors__msg--wrap">{openThere.file} has an error, and {openThere.name} has that file open too.</span>
                      </div>
                    )}
                    {/* Errors render before warnings: a failing biblatex run emits
                        100+ citation warnings and the one actionable error must
                        never sit past the row cap. */}
                    {capped([...errors].sort((a, b) => weight(a) - weight(b)))}
                    {layout.length > 0 && (
                      <>
                        <button className="errors__group" onClick={toggleLayout} aria-expanded={layoutOpen} data-testid="layout-toggle">
                          {chev(layoutOpen)}Layout ({layout.length})
                        </button>
                        {layoutOpen && capped(layout, 'problem-layout')}
                      </>
                    )}
                    {failed && errors.length === 0 && (
                      <div className="errors__row errors__row--plain">
                        <span className="errors__sev errors__sev--error" aria-hidden="true" />
                        <span className="errors__msg errors__msg--wrap">
                          {compile.result?.timedOut
                            ? 'Typesetting timed out — the document took too long (a possible infinite loop, or it needs a bigger compile budget). Open the log for details.'
                            : 'Typesetting failed — open the log for details.'}
                        </span>
                      </div>
                    )}
                  </>
                ))}
              </div>
              </>
            );
          })()}
        </main>

        {shown === 'both' && (
          <Splitter
            value={pdfWidth}
            min={280}
            max={pdfMax}
            side={-1}
            label="Resize preview"
            testId="pane-resizer"
            onResize={resizePdf}
            onReset={() => { pdfChosen.current = pdfDefault(); setPdfWidth(clampPdfWidth(pdfDefault())); safeStorage.remove(PDF_WIDTH); }}
            onDragging={setResizing}
          />
        )}

        {/* data-pdf: the run on screen, for tests that follow it across typesets */}
        {/* Out of the layout it keeps its width, so it shows again at once, where it was. */}
        <section
          id="pdf-pane"
          className={`pane pane--preview${shown === 'editor' ? ' pane--away' : ''}`}
          aria-label="PDF preview"
          style={phone || shown === 'pdf' ? { flex: 1, minWidth: 0 } : { width: pdfWidth, flex: 'none' }}
          data-testid="preview"
          data-pdf={compile.result?.pdfUrl || undefined}
          onKeyDown={zoomKeys(zoomPdf)}
        >
          <div className="pane__header pdf-head">
            {(() => {
              const run = compile.result;
              const secs = run ? `${((compile.wallMs ?? run.durationMs) / 1000).toFixed(1)}s` : '';
              const failedLabel = <><span className="dot dot--error" /> {errCount > 0 && !compile.requestError ? `${errCount} error${errCount === 1 ? '' : 's'}` : 'Failed'}</>;
              const state = agentTypesetting && compile.status !== 'compiling' ? (
                <span data-testid="agent-typesetting"><span className="dot dot--busy" /> Typesetting the assistant’s edits…</span>
              ) : compile.status === 'compiling' && hasPdf ? (
                // The spinner takes the dot's place; short of room it stands alone.
                <span className="pdf-status__busy">
                  <span className="spinner pdf-status__spinner" aria-hidden="true" />
                  {/* the row has no room for the wait's words: the note over the pages has them */}
                  {!waitingForPull && <span className="pdf-status__verb">Typesetting…</span>}
                </span>
              ) : (compile.status === 'ok' || compile.status === 'error' || (compile.status === 'idle' && compile.outdated)) && run && !compile.requestError ? (
                // The run's outcome opens its log: after a clean run there is no
                // problems panel to hold the button.
                <button className="pdf-status__log" onClick={() => setShowLog(true)} data-tip="View the typesetting log" data-testid="pdf-status-log">
                  {compile.status === 'idle' && <><span className="dot dot--warn" /> Out of date</>}
                  {compile.status === 'ok' && lostCharacters && <><span className="dot dot--warn" /> <span data-testid="pdf-characters-missing">Characters missing</span></>}
                  {compile.status === 'ok' && !lostCharacters && <><span className="dot dot--ok" /> <span className="pdf-status__verb">Typeset in </span>{secs}{run.needsFullRun && (
                    <span className="pdf-status__draft" data-testid="draft-pending"> · draft, references next</span>
                  )}</>}
                  {compile.status === 'error' && (run.stopped ? <><span className="dot dot--warn" /> Stopped</> : failedLabel)}
                </button>
              ) : compile.status === 'error' ? failedLabel : null;
              const stop = compile.status === 'compiling' && stoppable && !project.readOnly;
              // One slot for the run, wide enough for each of its states, so
              // nothing after it moves twice a typeset; Stop takes Auto's place.
              return (
                <span className={`pdf-status${stop ? ' pdf-status--stop' : ''}`} data-testid="pdf-status">
                  {/* held from the start, so the first result moves nothing either */}
                  <span className="pdf-status__slot">
                    {state}
                    {stop ? (
                      <button className="btn btn--text btn--small" onClick={stopTypeset} data-tip="Stop this typeset" data-testid="typeset-stop">Stop</button>
                    ) : auto && !asGuest && state && (
                      <span className="pdf-status__auto" data-testid="pdf-auto-on" data-tip="Typesets as you type: turn it off in Typeset options">Auto</span>
                    )}
                  </span>
                </span>
              );
            })()}
            {activeFile && !previewing && (() => {
              // document total with the open file's count kept live; a file
              // outside the include graph falls back to its own count
              const inDoc = !!(docWords && docWords.files[activeFile] != null);
              const total = inDoc ? docWords!.total - docWords!.files[activeFile] + stats.words : stats.words;
              return (
                <span
                  className="pdf-status pdf-words"
                  data-testid="word-count"
                  data-tip={inDoc ? 'Words in the whole document (root file plus everything it includes)' : 'Words in this file (it is not included from the root file)'}
                >
                  {stats.selWords != null
                    ? <span>{`${stats.selWords.toLocaleString()} of ${total.toLocaleString()}`}<span className="pdf-words__unit"> words</span></span>
                    : `${total.toLocaleString()} words`}
                </span>
              );
            })()}
            {live && <LiveStatus client={live} />}
            {unstored && shown === 'pdf' && <SyncStatus state={UNSTORED} onExplain={explainUnsaved} testId="sync-status-pdf" />}
            <span className="toolbar__spacer" />
            {/* the two directions of SyncTeX, one pair */}
            <div className="pdf-head__group pdf-head__sync">
              {activeFile && !previewing && (
                <button
                  className="btn btn--ghost btn--small btn--icon"
                  onClick={() => jumpToPdf()}
                  aria-label="Jump to PDF"
                  aria-disabled={!hasPdf || undefined}
                  {...(hasPdf ? tip('Show this line in the PDF', chordFor('jump')) : tip(NO_PDF))}
                  data-testid="jump-to-pdf"
                >
                  <IconToPdf />
                </button>
              )}
              <button
                className="btn btn--ghost btn--small btn--icon jump__source"
                onClick={jumpToSource}
                aria-label="Jump to source"
                aria-disabled={!hasPdf || undefined}
                data-tip={hasPdf ? 'Jump to source: the text in the middle of the preview' : NO_PDF}
                data-testid="jump-to-source"
              >
                <IconToSource />
              </button>
            </div>
            <div className="pdf-head__group pdf-head__view">
              <PdfPageNav store={pdfPages} onGo={(page) => pdfRef.current?.goToPage(page)} placeholder />
              {/* without a PDF the three wait alike: aria-disabled, focusable, saying why */}
              <div className="zoom" data-testid="zoom-controls" data-zoom={zoom}>
                <button className="btn btn--ghost btn--small btn--icon" onClick={() => zoomPdf(-1)} aria-disabled={!hasPdf || undefined} {...(hasPdf ? tip('Zoom out', '-') : tip(NO_PDF))} aria-label="Zoom out"><IconMinus size="s" /></button>
                {hasPdf ? (
                  <MenuButton
                    className="zoom__label"
                    label="Zoom"
                    ariaLabel={`Zoom ${zoomText}${zoom === 1 ? ', fit width' : ''}`}
                    tip="Fit width, fit page or a size"
                    placement="bottom-end"
                    testId="zoom-menu"
                    menuTestId="zoom-menu-list"
                    sheetTitle="Zoom"
                    items={zoomItems}
                  >
                    {zoomText}
                  </MenuButton>
                ) : (
                  <button type="button" className="zoom__label" aria-disabled="true" onClick={() => zoomPdf(0)} aria-label={`Zoom ${zoomText}`} {...tip(NO_PDF)} data-testid="zoom-menu">{zoomText}</button>
                )}
                <button className="btn btn--ghost btn--small btn--icon" onClick={() => zoomPdf(1)} aria-disabled={!hasPdf || undefined} {...(hasPdf ? tip('Zoom in', '+') : tip(NO_PDF))} aria-label="Zoom in"><IconPlus size="s" /></button>
              </div>
              {pdfOutlineAvailable && (
                <button
                  type="button"
                  className="btn btn--ghost btn--small btn--icon pdf-outline-toggle"
                  ref={pdfOutlineToggle}
                  onClick={() => pdfOutlineOpen ? closePdfOutline() : setPdfOutlineOpen(true)}
                  aria-label="PDF bookmarks"
                  aria-expanded={pdfOutlineOpen}
                  aria-controls="pdf-outline"
                  data-tip={pdfOutlineOpen ? 'Hide PDF bookmarks' : 'Show PDF bookmarks'}
                  data-testid="pdf-outline-toggle"
                >
                  <IconBookmark />
                </button>
              )}
            </div>
            <div className="pdf-head__group pdf-head__file">
              <button
                className={`btn btn--ghost btn--small btn--icon pdf-dark-toggle${darkPage ? ' pdf-dark-toggle--on' : ''}`}
                onClick={toggleDarkPage}
                data-tip="Show the pages dark: inverts the preview only, never the PDF file"
                aria-label="Dark pages"
                aria-pressed={darkPage}
                data-testid="pdf-dark-toggle"
              >
                <IconMoon />
              </button>
              <MenuButton
                className="btn btn--ghost btn--small btn--icon pdf-download"
                label="Download"
                ariaLabel="Download"
                tip="Download the PDF, the source or the files arXiv asks for"
                placement="bottom-end"
                testId="pdf-download"
                menuTestId="pdf-download-menu"
                sheetTitle="Download"
                items={() => downloadEntries(downloads)}
              >
                <IconDownload />
              </MenuButton>
            </div>
            {phone && (
              // a phone's row holds the status and the page: the other controls are in here
              <MenuButton
                className="btn btn--ghost btn--small pdf-more"
                label="PDF options"
                ariaLabel="More PDF options"
                tip="More PDF options"
                placement="bottom-end"
                testId="pdf-more"
                menuTestId="pdf-more-menu"
                sheetTitle="PDF"
                items={() => {
                  const jumps: MenuEntry[] = [
                    ...(hasPdf ? [{ id: 'source', label: 'Jump to source', onSelect: jumpToSource, testId: 'pdf-more-source' } as MenuEntry] : []),
                    ...(activeFile && !previewing ? [{ id: 'jump', label: 'Show this line in the PDF', onSelect: () => jumpToPdf(), testId: 'pdf-more-jump' } as MenuEntry] : []),
                  ];
                  return [
                    // the notice names the … menu, and here a phone shows two
                    ...(!noComments ? [{ id: 'comment', label: COMMENT_ROW, onSelect: startComment, testId: 'pdf-more-comment' } as MenuEntry, { kind: 'separator' } as MenuEntry] : []),
                    ...(jumps.length ? [...jumps, { kind: 'separator' } as MenuEntry] : []),
                    { id: 'zoom-in', label: 'Zoom in', onSelect: () => zoomPdf(1), testId: 'pdf-more-zoom-in' },
                    { id: 'zoom-out', label: 'Zoom out', onSelect: () => zoomPdf(-1), testId: 'pdf-more-zoom-out' },
                    { id: 'zoom-fit', label: `Fit width (now ${zoomText})`, onSelect: () => zoomPdf(0), testId: 'pdf-more-zoom-fit' },
                    { id: 'dark', label: 'Dark pages', role: 'checkbox', checked: darkPage, onSelect: toggleDarkPage, testId: 'pdf-more-dark' },
                    { kind: 'separator' },
                    ...downloadEntries(downloads).map((e) => (e.kind === 'hint' || e.kind === 'separator' ? e : { ...e, testId: `pdf-more-${'testId' in e ? e.testId : e.id}` } as MenuEntry)),
                    { kind: 'separator' },
                    { id: 'auto', label: 'Typeset as you type', role: 'checkbox', checked: auto, onSelect: toggleAuto, testId: 'pdf-more-auto' },
                  ];
                }}
              >
                <IconEllipsis />
              </MenuButton>
            )}
          </div>
          {otherDoc && (
            <div className="pdf-document" data-testid="pdf-document">
              <span className="pdf-document__name">Showing <strong>{otherDoc}</strong></span>
              <button type="button" className="btn btn--text btn--small" onClick={() => chooseDocument(null)} data-testid="pdf-document-main">
                Back to {project.rootFile || 'the main document'}
              </button>
            </div>
          )}
          <PdfPane
            ref={pdfRef}
            pdfUrl={compile.result?.pdfUrl || null}
            branch={branch}
            document={otherDoc}
            status={compile.status}
            waiting={waitingForPull}
            zoom={zoom}
            hasErrors={errCount > 0}
            errorCount={errCount}
            onTypeset={asGuest ? undefined : () => doCompile()}
            onFirstError={firstError ? () => jumpToLine(firstError.line, firstError.target) : undefined}
            onShowLog={() => setShowLog(true)}
            onFit={onPdfFit}
            stale={pdfStale || !!compile.outdated}
            staleNote={pdfNote({ stale: pdfStale, errors: pdfErrorsRef.current, outdated: compile.outdated, compiling: compile.status === 'compiling', auto, keys: keys.typeset, phone, guest: asGuest, failed: !!compile.requestError })}
            staleAction={compile.requestError && compile.status !== 'compiling' ? retry : undefined}
            notice={compile.requestError
              ? { title: 'Could not typeset', text: compile.requestError, action: retry }
              : compile.result?.stopped
                ? { title: 'Typesetting stopped', text: 'It was stopped before it made a PDF.', action: { label: 'Typeset again', onClick: () => doCompile(), testId: 'pdf-retry' } }
                : compile.result ? { title: 'Typesetting didn’t finish', text: 'TeX named no error: open the log for details.', action: { label: 'View log', onClick: () => setShowLog(true), testId: 'pdf-view-log' } } : undefined}
            // The on-open typeset is auto-typeset's job — a user who turned it
            // off gets the "No PDF yet" empty state, not a surprise compile.
            // A project without a .tex has nothing to typeset.
            ready={filesLoaded && filesFor === `${id}::${branch}`}
            hasTex={hasTex}
            onFirstOpen={() => { if (autoRef.current && hasTexRef.current) openTypeset(); }}
            onInverse={onPdfInverse}
            onShowErrors={shown === 'pdf' ? () => revealRef.current('editor') : undefined}
            pages={pdfPages}
            live={live}
            liveRev={compile.result?.liveRev}
            onZoom={setZoom}
            darkPage={darkPage}
            outlineOpen={pdfOutlineOpen}
            closeOutlineOnNavigate={winWidth < BOTH_MIN_WIDTH}
            onOutlineClose={closePdfOutline}
            onOutlineAvailable={onPdfOutlineAvailable}
          />
        </section>
      </div>
      {phone && !phoneWide && <nav className="phone-bar" aria-label="View" data-testid="phone-bar">{phoneSwitch}</nav>}

      {/* The run's outcome, for a screen reader: never "Typesetting…"; an
          auto-typeset only when its outcome changes, a run someone asked for
          every time (doCompile empties it first). */}
      <p className="visually-hidden" role="status" data-testid="typeset-announce">{announce}</p>
      <p className="visually-hidden" role="status" data-testid="said">{said}</p>
      <CommandPalette open={paletteOpen} commands={commands} onClose={() => setPaletteOpen(false)} idle={paletteIdle} />
      <TourHost
        part="editor"
        ready={pluginsSettled && filesLoaded && filesFor === `${id}::${branch}`}
        actions={tourActions}
        ctx={{
          layout: phone ? 'phone' : 'desktop',
          guest: asGuest,
          authEnabled,
          canComment: !noComments,
          canEdit: !locked,
          canManageSharing,
          memoryFiles: MEMORY_FILES.filter((f) => files.some((x) => x.path === f)),
          references: pluginPanels.some((p) => p.id === 'plugin:references') && files.some((f) => /\.bib$/i.test(f.path)),
          runner: runnerEnabled,
          assistant: mcpEnabled,
        }}
      />

      {composing && (
        <CommentComposer quote={composing.quote} draft={commentDrafts.current.get(draftKey)} onSubmit={submitComment} onClose={() => setComposing(null)}
          onCancel={() => { commentDrafts.current.delete(draftKey); setComposing(null); }} people={people} mails={sendsEmail && !!publicUrl}
          {...(asGuest ? {} : { onAskDecision: () => { setAsking({ on: activeFile ? { file: activeFile, anchor: composing } : null }); setComposing(null); } })} />
      )}
      {asking && <DecisionComposer quote={asking.on?.anchor.quote ?? null} onSubmit={submitDecision} onClose={() => setAsking(null)} />}

      {publishOpen && project && (
        <RemotePublish
          projectId={id} projectName={project.name} initialProvider={publishProvider} onClose={() => { setPublishOpen(false); setPublishProvider(undefined); }} onLinked={() => loadProject()}
          // Push lives in the branch menu of the linked project's pill: open it, then let it render.
          onPush={(p) => { document.querySelector<HTMLElement>('[data-testid="branch-menu"]')?.click(); setTimeout(() => document.querySelector<HTMLElement>(`[data-testid="${p}-push-btn"]`)?.click(), 0); }}
        />
      )}

      {aboutOpen && <About onClose={() => setAboutOpen(false)} />}
      {submissionOpen && <SubmissionDialog projectId={id} branch={branch} onClose={() => setSubmissionOpen(false)} />}
      {accessibleOpen && (asGuest || project.readOnly) && <LatestAccessibleDialog projectId={id} branch={branch} isShowcase={!!project.readOnly && !asGuest} onClose={() => setAccessibleOpen(false)} />}
      {accessibleOpen && !asGuest && !project.readOnly && (
        <AccessibleDialog
          projectId={id} branch={branch} rootFile={project.rootFile} files={files} canEdit={!locked}
          onClose={() => setAccessibleOpen(false)}
          onJump={(file, line, figure) => {
            setAccessibleOpen(false);
            if (phone) setSidebarHidden(true);
            revealRef.current('editor');
            jumpToLine(figure ? (text) => ({ line: lineNow(text, { ...figure, line }) }) : line, file);
            toast('The list of what is open is kept until you are back.', 'info', { label: 'Back to the list', testId: 'accessible-back', key: 'accessible-back', onClick: () => setAccessibleOpen(true) });
          }}
          onEdit={editInFile}
        />
      )}
      {pastedImage && (
        <PasteImageDialog
          image={pastedImage.image}
          defaultPath={pastedImage.path}
          folders={files.filter((f) => f.type === 'dir').map((f) => f.path)}
          onInsert={(path, figure) => insertPastedImage(pastedImage.image, path, figure)}
          onClose={() => setPastedImage(null)}
        />
      )}
      {changesOpen && <ChangesPdfDialog projectId={id} branch={branch} onClose={() => setChangesOpen(false)} />}
      {revisionOpen && (
        <Suspense fallback={null}>
          <RevisionDialog
            projectId={id}
            projectName={project.name}
            branch={branch}
            rootFile={noTex ? null : project.rootFile}
            files={files}
            userId={user?.id}
            onClose={() => setRevisionOpen(false)}
            onWritten={(path) => {
              setRevisionOpen(false);
              setNewLetter(path);
              toast(`Wrote ${path}. Your answers go between \\begin{answer} and \\end{answer}.`, 'ok');
              void loadFiles().then(() => {
                openFile(path);
                setTab('revision');
                if (phone) return;
                setSidebar(false);
                // On to the first answer: what held focus went with the dialog.
                requestAnimationFrame(() => setTimeout(() => codeRef.current?.gotoLine((text) => {
                  const first = lettersPoints(parseLetter(text))[0];
                  return { line: first ? first.writeLine ?? first.line : 1 };
                }), 60));
              });
            }}
          />
        </Suspense>
      )}
      {presubOpen && (
        <PresubmissionPanel
          project={id}
          branch={branch}
          readOnly={locked}
          onClose={() => setPresubOpen(false)}
          onJump={(file, line) => { setPresubOpen(false); revealRef.current('editor'); jumpToLine(line, file); }}
          onShowInPdf={(page, box) => {
            setPresubOpen(false);
            revealRef.current('pdf');
            // the checks read the main document's PDF
            if (otherDoc) { boxWaiting.current = () => pdfRef.current?.showBox(page, box); chooseDocument(null); return; }
            requestAnimationFrame(() => pdfRef.current?.showBox(page, box));
          }}
          onRunReferenceCheck={pluginCommands.some((c) => c.id === 'check-references') ? () => pluginCommands.find((c) => c.id === 'check-references')?.run() : undefined}
        />
      )}
      {connectOpen && <ConnectClaudeModal onClose={() => setConnectOpen(false)} />}

      {sinceOpen && (
        <SinceDialog
          projectId={id}
          branch={branch}
          since={sinceOpen}
          commentsFirst={sinceComments}
          manual={!!project.manualCommits}
          onClose={() => setSinceOpen(null)}
          onSeen={() => { void markSinceSeen(sinceOpen); }}
          onJump={(file, at) => { setSinceOpen(null); if (phone) setSidebarHidden(true); revealRef.current('editor'); jumpToLine((text) => placeInText(text, at), file); }}
          onOpen={(file) => { setSinceOpen(null); if (phone) setSidebarHidden(true); revealRef.current('editor'); openFile(file); }}
          onComment={openSinceComment}
          onHistory={() => { setSinceOpen(null); setTab('history'); setSidebar(false); }}
          fallbackFocus={() => document.querySelector<HTMLElement>('.cm-content')}
          onReviewAssistant={() => { setSinceOpen(null); void reviewClaudeEdits(); }}
        />
      )}
      {agentReview && (
        <Modal onClose={() => setAgentReview(null)} label="Review the assistant’s edits" size="l" testId="agent-review-modal">
          <div>
            <h2>The assistant’s edits</h2>
            <p className="modal__sub">
              {agentReview.files.length} file{agentReview.files.length === 1 ? '' : 's'} · {agentReview.hashes.length} commit{agentReview.hashes.length === 1 ? '' : 's'} on {agentReview.branch}
            </p>
            {agentReview.truncated && (
              <p className="modal__sub" data-testid="agent-review-truncated">
                Showing the newest {agentReview.hashes.length} of {agentReview.total} commits — reverting undoes only these.
              </p>
            )}
            {agentReview.commits.map((c) => (
              <div key={c.hash} data-testid="agent-review-commit">
                <div className="review__commit" title={c.hash}>{c.message}</div>
                <DiffView patch={c.patch} />
              </div>
            ))}
            <div className="modal__row">
              <button className="btn" onClick={() => setAgentReview(null)}>Close</button>
              {!locked && (
                <button className="btn" onClick={revertAgent} aria-disabled={!!reverts.reverting} data-testid="agent-revert" data-tip="Creates a new commit that undoes these changes — history is kept">
                  {reverts.reverting ?? 'Revert these changes'}
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {reverts.left && (
        <RevertLeftDialog
          left={reverts.left}
          action={reverts.action ? { label: reverts.action.label, run: () => { void reverts.run(reverts.action!.job); } } : undefined}
          busy={reverts.reverting}
          onClose={reverts.close}
          // on a phone the text may be behind another view
          fallbackFocus={() => [...document.querySelectorAll<HTMLElement>('.cm-content, [data-testid="phone-files"], [data-testid="toolbar-more"]')].find((el) => el.getClientRects().length > 0) ?? null}
          onJump={(p) => { reverts.close(); setAgentReview(null); setLeftJumps((n) => n + 1); goToLeft(p); }}
        />
      )}

      {settingsOpen && (
        <ProjectSettings
          project={project}
          files={files}
          autoTypeset={auto}
          vim={vim}
          spellcheck={spellcheck}
          spellLang={spellLang}
          onToggleSpellcheck={toggleSpellcheck}
          onSetSpellLang={setSpellLang}
          importNote={imported && imported.engineReason && imported.engine === project.engine ? `Set on import because of ${imported.engineReason}` : undefined}
          canConfigure={canSync && !viewOnly}
          viewOnly={viewOnly}
          onClose={() => setSettingsOpen(false)}
          onShowTour={tourOn ? () => { setSettingsOpen(false); startTour(); } : undefined}
          onRename={saveName}
          onSetRoot={(path: string) => setRootFile(path, { typeset: true })}
          mainDocs={mainDocs?.key === `${id}::${branch}` ? mainDocs.paths : undefined}
          onSetEngine={setEngine}
          onSetStopOnFirstError={setStopOnFirstError}
          onSetManualCommits={setManualCommits}
          onSetPdfCheck={setPdfCheck}
          onSetAgentSync={setAgentSync}
          agentSyncOffered={mcpSync}
          onSetAgentAccept={setAgentAccept}
          accounts={authEnabled}
          connector={mcpEnabled}
          onToggleAutoTypeset={toggleAuto}
          onToggleVim={toggleVim}
          onOpenAccount={authEnabled && user ? () => setAccountOpen(true) : undefined}
          focus={settingsOpen === 'shortcuts' ? 'shortcuts' : undefined}
          readOnly={!!project.readOnly}
          yourName={authEnabled ? undefined : localName}
          onSetYourName={authEnabled ? undefined : (n) => setLocalNameState(setLocalName(n))}
        />
      )}

      {accountOpen && user && <AccountSettings user={user} onClose={() => setAccountOpen(false)} />}

      {shareOpen && (
        <ShareModal
          project={project}
          canManage={canManageSharing}
          onClose={() => setShareOpen(false)}
          onAccessible={withAccessible ? () => setAccessibleOpen(true) : undefined}
          accessibleNot={accessibleNot}
          onSaved={(updated) => { setShareOpen(false); setProject((prev) => (prev ? { ...prev, share: updated.share } : prev)); }}
        />
      )}

      {showLog && compile.result && (
        <Modal onClose={() => setShowLog(false)} label="Typesetting log" size="l" initialFocus={logView} fallbackFocus={logOpener} testId="log-dialog">
          <div>
            <h2>Typesetting log</h2>
            <pre ref={logView} className="logview" tabIndex={0} aria-label="Log text" data-testid="log-view">{(() => {
              const log = compile.result.log || '(no log)';
              // Open at the first error, not at the pdfTeX banner: the reason
              // for opening the log is 300 lines below the top.
              const at = log.search(/^(?:! |[^\n]*:\d+: )/m);
              if (at < 0) return log;
              const end = log.indexOf('\n', at);
              return (<>
                {log.slice(0, at)}
                <mark className="logview__hit" ref={logHit} data-testid="log-first-error">{log.slice(at, end < 0 ? undefined : end)}</mark>
                {end < 0 ? '' : log.slice(end)}
              </>);
            })()}</pre>
            <div className="modal__row">
              <span className="logview__stop">
                <Switch
                  checked={!!project?.stopOnFirstError}
                  onChange={setStopOnFirstError}
                  disabled={!!project?.readOnly || (authEnabled && project?.canEdit === false)}
                  describedBy="logview-stop-hint"
                  testId="stop-on-error-toggle"
                >
                  Stop on first error
                </Switch>
                <span className="logview__hint" id="logview-stop-hint">
                  {project?.readOnly || (authEnabled && project?.canEdit === false)
                    ? 'Only collaborators who can edit change this'
                    : 'On, the preview keeps the last good PDF; off, the full PDF shows beside the errors'}
                </span>
              </span>
              <button className="btn" onClick={() => setShowLog(false)}>Close</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
    {sessionEnded && (
      <div className="session-ended" role="dialog" aria-modal="true" aria-label="Your session has ended" data-testid="session-ended">
        <ProjectUnavailable
          projectId={id}
          error={SESSION_ENDED}
          onRetry={() => loadProject()}
          inPlace={{ unsynced: !!(sync?.key === paneKey && sync.state.unsynced) || hasUnsentDocs() || atRisk, otherAccount: sessionEnded === 'other', onSignedIn: resumeSession }}
        />
      </div>
    )}
  </>);
}

/** The editor's frame while the project loads: the toolbar with Back, the
 *  sidebar, both pane headers and their rules, with grey bars where the
 *  name, the files and the lines will be. Nothing moves or shimmers. */
function EditorFrame({ phone, sidebar, preview, editor, pdfWidth, sidebarWidth, onBack }: { phone: boolean; sidebar: boolean; preview: boolean; editor: boolean; pdfWidth: number; sidebarWidth: number; onBack(): void }) {
  const bars = (n: number, cls: string) => Array.from({ length: n }, (_, i) => <span key={i} className={`skeleton ${cls}`} />);
  return (
    <div className={`editor-shell editor-frame${phone ? ' editor-shell--phone' : ''}`} aria-busy="true" data-testid="editor-loading">
      <p className="visually-hidden" role="status">Opening project…</p>
      <header className="toolbar" aria-label="Project toolbar">
        <div className="toolbar__lead">
          <button className="btn btn--ghost btn--icon" onClick={onBack} data-tip="Back to projects" aria-label="Back to projects"><IconChevronLeft /></button>
          <span className="skeleton editor-frame__title" />
        </div>
        <div className="toolbar__mid" />
        <div className="toolbar__trail" />
      </header>
      <div className="workspace">
        {sidebar && (
          <aside className="pane sidebar" style={{ '--sidebar-w': `${sidebarWidth}px` } as CSSProperties} aria-hidden="true">
            <div className="sidebar__tabs" />
            <div className="sidebar__body editor-frame__rows">{bars(6, 'editor-frame__row')}</div>
          </aside>
        )}
        {editor && (
          <div className="pane pane--editor" style={{ flex: 1 }} aria-hidden="true">
            <div className="pane__header" />
            <div className="editor-frame__lines">{bars(12, 'editor-frame__line')}</div>
          </div>
        )}
        {preview && (
          <div className="pane pane--preview" style={editor ? { width: pdfWidth, flex: 'none' } : { flex: 1 }} aria-hidden="true">
            <div className="pane__header" />
            <div className="editor-frame__well"><div className="editor-frame__paper" /></div>
          </div>
        )}
      </div>
    </div>
  );
}
