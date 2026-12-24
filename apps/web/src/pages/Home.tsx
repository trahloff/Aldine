import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, ProjectSummary, RemoteInfo, RemoteProviderId, TemplateInfo, TrashedProject } from '../api';
import { withBase } from '../basePath';
import { useToast, useToastDismiss } from '../components/Toast';
import { useDialogs } from '../components/Dialogs';
import { useAuth } from '../components/Auth';
import EmailConfirmBanner from '../components/EmailConfirmBanner';
import NeedsAttention from '../components/home/NeedsAttention';
import ShareModal from '../components/ShareModal';
import { appearanceCommands } from '../components/Appearance';
import AccountSettings from '../components/AccountSettings';
import { MenuButton, useContextMenu, type MenuEntry } from '../components/Menu';
import ActionSheet from '../components/ActionSheet';
import { IconArchive, IconBranch, IconGear, IconHelp, IconInfo, IconShield, IconSpark, IconUpload, IconChevronDown, IconCopy, IconDoc, IconDownload, IconEllipsis, IconExternal, IconFileDown, IconPencil, IconPeople, IconPersonPlus, IconPlus, IconTag, IconTrash, IconX } from '../components/Icons';
import TagsDialog from '../components/home/TagsDialog';
import HomeToolbar, { HomeSearch, startItems, type AccountActions, type StartActions } from '../components/home/HomeToolbar';
import {
  BlankSheet, commonRatio, ImportSheet, pageRatio, ProjectSheet, SkeletonSheet, stageRatio, TemplateSheet, TrashSheet, type SheetActions, type TemplateKind,
} from '../components/home/ProjectSheet';
import NewProjectSheet from '../components/NewProjectSheet';
import { useAppearance } from '../theme';
import { useDocumentTitle } from '../util/documentTitle';
import RemoteImport from '../components/RemoteImport';
import { isRemoteProviderId } from '../remotes';
import { rememberedNamespace } from '../components/NamespacePicker';
import About from '../components/About';
import { useSegThumb } from '../components/Segmented';
import CommandPalette, { Command, usePaletteHotkey } from '../components/CommandPalette';
import ConnectClaudeModal from '../components/ClaudeConnect';
import TourHost from '../tour/TourHost';
import { startTour } from '../tour/state';
import { shortDate, useMinuteTick } from '../util/dates';
import { takeOAuthResume } from '../util/oauthParams';
import { takeInviteResume } from '../util/invites';
import { takeProjectResume } from '../util/projectResume';
import { importSummary } from '../util/engines';
import { safeSession, safeStorage } from '../util/safeStorage';
import { gridMove, isGridKey } from '../util/rovingGrid';
import { useMediaQuery, prefersReducedMotion } from '../util/useMediaQuery';
import { useFlip } from '../util/useFlip';
import { isMac } from '../platform';
import {
  allTags, cleanTag, hasTag, sameTag, HOME_OPENED_KEY, HOME_RETURN_KEY, homeHref, isSharedWithMe, trashLosses, matchSentence, matchesQuery, parseShow, parseSort, pdfBranch, pdfOutputPath, projectHref, sectionsOf, SORT_KEY, SORTS,
  sortProjects, type ShelfSection, type Show, type SortKey,
} from '../util/homeList';
import { listAsked, marksUnderWay, withoutSeen } from '../util/homeNews';

declare const __ALDINE_VERSION__: string;

/** AGPL section 13: the source of the version running here (About.tsx says the same). */
const SOURCE_URL = 'https://github.com/trahloff/Aldine';

/** The palette's sections before anything is typed: projects first. */
const PALETTE_GROUPS = ['Projects', 'New', 'Appearance', 'More', 'Help'];

/** Matches .sheet.is-leaving in app.css. */
const EXIT_MS = 150;
/** A list that answers quicker than this never shows its skeleton. */
const SKELETON_DELAY_MS = 300;
/** Coming back to the tab reloads the list at most this often. */
const REFRESH_MIN_MS = 30_000;
/** With this few projects a blank "New project" page ends the shelf. */
const BLANK_SHEET_MAX = 3;

const PHONE = '(max-width: 640px)';
/** The shelf's column track and gap (.shelf__grid in home.css): the columns are counted from the width, not read back. */
const COL_MIN = 168;
const COL_GAP = 32;
const columnsFor = (width: number, phone: boolean) => (phone ? 2 : Math.max(1, Math.floor((width + COL_GAP) / (COL_MIN + COL_GAP))));

/** The starting points the empty list offers, in this order, when the server has them. */
const STARTERS: { match: (t: TemplateInfo) => boolean; name: (t: TemplateInfo) => string; title: string; detail: string; kind: TemplateKind }[] = [
  { match: (t) => t.id === 'article', name: () => 'Article', title: 'Title of Your Article', detail: 'One column, biblatex', kind: 'article' },
  { match: (t) => t.id === 'report', name: () => 'Thesis', title: 'Title of Your Thesis', detail: 'Chapters in their own files', kind: 'thesis' },
  { match: (t) => t.id === 'beamer', name: () => 'Presentation', title: 'Title of Your Talk', detail: 'Beamer, 16:9', kind: 'slides' },
  { match: (t) => /(^|[:/])neurips/i.test(t.id), name: (t) => withYear('NeurIPS', t), title: 'Paper Title', detail: 'Official kit, fetched on create', kind: 'two-column' },
];

/** "NeurIPS 2026": the year of the call the venue kit points at, when its address names one. */
function withYear(name: string, t: TemplateInfo): string {
  const year = /\b(20\d\d)\b/.exec(t.kit?.homepage ?? t.kit?.url ?? '')?.[1];
  return year ? `${name} ${year}` : name;
}

/** What the tab keeps of the list for an instant return: what the shelf draws, nothing it does not (no invite
 *  addresses, no Zotero account, no repository names). The fetch that follows replaces it. */
function forCache(p: ProjectSummary): ProjectSummary {
  return {
    ...p,
    share: p.share ? { mode: p.share.mode, collaborators: p.share.collaborators.map(() => '') } : p.share,
    zotero: null,
    remote: p.remote ? ({ provider: p.remote.provider, fullName: '', ...(p.remote.createdByAldine ? { createdByAldine: true } : {}) } as ProjectSummary['remote']) : p.remote,
  };
}
/** A row from that cache, before the fetch answered: its sharing details are not known. */
const fromCache = (p: ProjectSummary) => !!p.share?.collaborators.some((c) => !c);

interface ImportJob {
  key: string;
  name: string;
  state: 'uploading' | 'importing' | 'failed';
  progress: number | null;
  error?: string;
  ctrl: AbortController;
}


const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
/** A dialog or menu is open: page shortcuts stand aside. */
const overlayOpen = () => !!document.querySelector('.modal-backdrop:not(.is-leaving), .menu--floating:not(.is-leaving)');

function download(href: string, filename?: string) {
  const a = document.createElement('a');
  a.href = href;
  a.download = filename ?? '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/** Why the list did not load, in words; what the server said, if anything, goes under Details. */
interface LoadError { text: string; detail?: string }
function failureReason(err: unknown): LoadError {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { text: 'You are offline. The list loads again once you are back online.' };
  if (err instanceof ApiError && err.status !== 0) return { text: 'The server couldn’t send the list.', detail: `The server answered: ${err.message}.` };
  return { text: 'The server didn’t answer.' };
}

/** The filter's segments and counts as last loaded: loading and a failed load draw the same control. */
interface FilterCounts { shared: number; archived: number; trash: number }
const isFilterCounts = (v: unknown): v is FilterCounts => !!v && typeof v === 'object' && ['shared', 'archived', 'trash'].every((k) => typeof (v as Record<string, unknown>)[k] === 'number');

export default function Home() {
  const navigate = useNavigate();
  const toast = useToast();
  const dismissToast = useToastDismiss();
  const dialogs = useDialogs();
  const appearance = useAppearance();
  const { authEnabled, user, admin, setUser, providers, importMaxMb, tourOn } = useAuth();
  const myId = user?.id ?? null;
  const compact = useMediaQuery(PHONE);
  const now = useMinuteTick();
  const [params, setParams] = useSearchParams();
  const show: Show = parseShow(params.get('show'), authEnabled);
  // In the address, so Back and the editor's back button return to the same search.
  // The field keeps its own text and the address follows it: typing outruns
  // the router, whose updates start from the last render's address and would
  // drop keystrokes typed in between.
  const urlQuery = params.get('q') ?? '';
  const [query, setQueryText] = useState(urlQuery);
  // Values the field sent that the address has not shown yet. The address
  // catches up one keystroke at a time; only a value the field never sent
  // (Back, a link) replaces what is typed.
  const sentQueries = useRef<string[]>([]);
  useEffect(() => {
    const i = sentQueries.current.indexOf(urlQuery);
    if (i >= 0) { sentQueries.current = sentQueries.current.slice(i + 1); return; }
    sentQueries.current = [];
    setQueryText(urlQuery);
  }, [urlQuery]);
  const setQuery = useCallback((q: string) => {
    setQueryText(q);
    sentQueries.current.push(q);
    setParams((cur) => {
      const next = new URLSearchParams(cur);
      if (q) next.set('q', q); else next.delete('q');
      return next;
    }, { replace: true });
  }, [setParams]);
  // One tag at a time narrows the list; in the address like the search.
  const tag = show === 'trash' ? null : cleanTag(params.get('tag') ?? '') || null;
  useEffect(() => { safeSession.set(HOME_RETURN_KEY, homeHref(show, query, tag)); }, [show, query, tag]);
  useDocumentTitle('Projects');

  const cacheKey = `aldine.home.list:${myId ?? 'local'}`;
  const [projects, setProjects] = useState<ProjectSummary[] | null>(() => {
    const kept = safeSession.getJSON<ProjectSummary[] | null>(cacheKey, null, (v): v is ProjectSummary[] => Array.isArray(v));
    return kept && withoutSeen(kept);
  });
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  /** The server has answered: `projects` is no longer only this tab's cached list. */
  const [answered, setAnswered] = useState(false);
  const [trash, setTrash] = useState<TrashedProject[] | null>(null);
  const [archived, setArchived] = useState<ProjectSummary[] | null>(null);
  const [remotes, setRemotes] = useState<RemoteInfo[]>([]);
  const [logins, setLogins] = useState<Partial<Record<RemoteProviderId, string>>>({});
  const [sort, setSortState] = useState<SortKey>(() => parseSort(safeStorage.get(SORT_KEY)));
  const [skeleton, setSkeleton] = useState(false);
  const [starters, setStarters] = useState<TemplateInfo[] | null>(null);
  const [imports, setImports] = useState<ImportJob[]>([]);
  const [leaving, setLeaving] = useState<Set<string>>(() => new Set());
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [titleUnder, setTitleUnder] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);

  const [creating, setCreating] = useState<{ template?: string } | null>(null);
  const [sharing, setSharing] = useState<ProjectSummary | null>(null);
  const [tagging, setTagging] = useState<ProjectSummary | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [accountFocus, setAccountFocus] = useState<'sign-in' | 'zotero' | 'agents' | undefined>();
  // Back from connecting a sign-in method: …/?account=sign-in&connected=<provider>.
  useEffect(() => {
    if (params.get('account') !== 'sign-in' || !user) return;
    const connected = params.get('connected');
    const next = new URLSearchParams(params);
    next.delete('account');
    next.delete('connected');
    setParams(next, { replace: true });
    setAccountFocus('sign-in');
    setShowAccount(true);
    const label = connected ? providers.find((p) => p.id === connected)?.label : undefined;
    if (label) toast(`${label} is connected. You can sign in with it from now on.`, 'ok');
  }, [params, user]);
  // Back from Connect to Zotero in account settings: …/?account=zotero&zotero=connected,
  // or without `zotero` from the page that says it failed.
  useEffect(() => {
    if (params.get('account') !== 'zotero' || !user) return;
    const connected = params.get('zotero') === 'connected';
    const next = new URLSearchParams(params);
    next.delete('account');
    next.delete('zotero');
    setParams(next, { replace: true });
    setAccountFocus('zotero');
    setShowAccount(true);
    if (connected) toast('Zotero is connected. Link a library from any project’s Zotero panel.', 'ok');
  }, [params, user]);
  const [importFrom, setImportFrom] = useState<RemoteProviderId | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [addSheet, setAddSheet] = useState<{ keyboard: boolean } | null>(null);
  const [emptying, setEmptying] = useState(false);
  const [startKey, setStartKey] = useState<string | null>(null);
  const [invitesAsked, setInvitesAsked] = useState(0);
  usePaletteHotkey(useCallback(() => setPaletteOpen((o) => !o), []));

  const zipInput = useRef<HTMLInputElement>(null);
  const startRef = useRef<HTMLUListElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const shelfRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null | 'title'>(null);
  /** Mod+Z: each notice that can be undone, by its key, newest last. */
  const undos = useRef(new Map<string, () => void>());
  /** Items on their way out: a second Delete on one is not a second request. */
  const busy = useRef(new Set<string>());
  /** Bumped by every change made here, so a list fetched before it does not undo it. */
  const edits = useRef(0);
  const loads = useRef(0);
  const loadedAt = useRef(0);
  const flip = useFlip(shelfRef);
  const mainRef = useRef<HTMLElement>(null);
  /** The shelf's width; its columns are the rows each sheet's stage is sized by. Measured before the first paint. */
  const [shelfWidth, setShelfWidth] = useState(() => (typeof window === 'undefined' ? 1168 : Math.min(1168, window.innerWidth - 48)));
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      setShelfWidth(el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cols = columnsFor(shelfWidth, compact);
  const dragDepth = useRef(0);

  const setSort = (s: SortKey) => { setSortState(s); safeStorage.set(SORT_KEY, s); };

  const loadTrash = useCallback(() => api.listTrash().then(setTrash).catch(() => setTrash((t) => t ?? [])), []);
  const loadArchived = useCallback(() => api.listArchived().then(setArchived).catch(() => setArchived((a) => a ?? [])), []);
  const load = useCallback((): Promise<void> => {
    loadTrash();
    loadArchived();
    loadedAt.current = Date.now();
    const seq = ++loads.current;
    const at = edits.current;
    return api.listProjects()
      .then((p) => {
        if (seq !== loads.current) return;
        // Changed here while the answer was on its way: it is already out of date.
        if (at !== edits.current) return load();
        setProjects(p);
        setLoadError(null);
        setAnswered(true);
      })
      .catch((err) => {
        if (seq !== loads.current) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) safeSession.remove(cacheKey);
        // The session ended while the page was open: Try again cannot help, signing in can.
        if (authEnabled && err instanceof ApiError && err.status === 401) { setUser(null); return; }
        setLoadError(failureReason(err));
        setAnswered(true);
      });
  }, [cacheKey, loadTrash, loadArchived, authEnabled]);
  useEffect(() => {
    let live = true;
    listAsked();
    load();
    // "Mark as seen" pressed right before leaving the paper: the list may have been asked first
    void marksUnderWay()?.then(() => { if (live) load(); });
    return () => { live = false; };
  }, [load]);
  useEffect(() => { if (projects) safeSession.setJSON(cacheKey, projects.map(forCache)); }, [projects, cacheKey]);
  /** Every local change to the list goes through here. */
  const change = (fn: (cur: ProjectSummary[] | null) => ProjectSummary[] | null) => { edits.current += 1; setProjects(fn); };
  // Confirming the address brings in the projects shared with it.
  const wasPending = useRef(!!user?.emailPending);
  useEffect(() => {
    if (wasPending.current && !user?.emailPending) load();
    wasPending.current = !!user?.emailPending;
  }, [user?.emailPending]);
  // A tab left open goes stale: coming back to it brings in new invitations,
  // shares and edits. Not under an open menu or dialog, which a re-sort would move.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - loadedAt.current < REFRESH_MIN_MS || overlayOpen()) return;
      load();
      setInvitesAsked((n) => n + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);
  // Back online: the list that failed to load tries again by itself.
  useEffect(() => {
    if (!loadError) return;
    const retry = () => { load(); };
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [loadError, load]);
  useEffect(() => {
    if (projects !== null) { setSkeleton(false); return; }
    const t = setTimeout(() => setSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(t);
  }, [projects]);

  // Signed in through an SSO provider while an app was waiting on
  // /oauth/authorize, from an invitation's page or from a project's: the
  // provider callback lands here, so go back to where the sign-in started.
  useEffect(() => {
    if (!authEnabled || !user) return;
    const resume = takeOAuthResume();
    const invite = takeInviteResume();
    const project = takeProjectResume();
    if (resume) navigate(resume, { replace: true });
    else if (invite) navigate(invite, { replace: true });
    else if (project) navigate(project, { replace: true });
  }, []);
  useEffect(() => {
    api.remotes().then((list) => {
      setRemotes(list);
      // Which account each host is connected as, for the Clone items.
      for (const r of list) {
        api.remoteStatus(r.id).then((s) => { if (s.connected && s.login) setLogins((cur) => ({ ...cur, [r.id]: s.login })); }).catch(() => {});
      }
    }).catch(() => setRemotes([]));
  }, []);
  // returning from a host's OAuth connect → reopen the import flow (now
  // connected). `?github=connected` is the pre-GitLab callback and stays.
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const back = q.get('remote') ?? (q.get('github') === 'connected' ? 'github' : null);
    if (back) {
      if (isRemoteProviderId(back)) setImportFrom(back);
      window.history.replaceState({}, '', location.pathname);
    }
  }, []);
  const empty = projects !== null && projects.length === 0 && show === 'all';
  useEffect(() => {
    if (!empty || starters) return;
    api.templates().then(setStarters).catch(() => setStarters([]));
  }, [empty, starters]);

  // The toolbar takes its material once anything has scrolled under it.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(el);
    // The large title has gone under the bar: the phone's bar shows it instead.
    const t = titleRef.current;
    const titleIo = t ? new IntersectionObserver(([e]) => setTitleUnder(!e.isIntersecting && e.boundingClientRect.top < 60), { rootMargin: '-44px 0px 0px 0px' }) : null;
    if (t) titleIo!.observe(t);
    return () => { io.disconnect(); titleIo?.disconnect(); };
  }, []);

  // ---------- what is shown ----------
  const sharedCount = useMemo(() => (projects ?? []).filter(isSharedWithMe).length, [projects]);
  const base = useMemo(
    () => (show === 'archived' ? (archived ?? []) : (projects ?? []).filter((p) => (show === 'shared' ? isSharedWithMe(p) : true))),
    [projects, archived, show],
  );
  const visible = useMemo(() => {
    const q = query.trim();
    return sortProjects(base.filter((p) => (!tag || hasTag(p, tag)) && (!q || matchesQuery(p, q))), sort);
  }, [base, tag, query, sort]);
  /** Every tag of the person's, listed or archived: what the tags dialog offers. */
  const knownTags = useMemo(() => allTags([...(projects ?? []), ...(archived ?? [])]), [projects, archived]);
  /** The chips over the shelf: the tags of what this filter shows, and the one in use even when nothing has it any more. */
  const tagChips = useMemo(() => {
    const list = allTags(base);
    return tag && !list.some((t) => sameTag(t, tag)) ? [...list, tag] : list;
  }, [base, tag]);
  const trashVisible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return [...(trash ?? [])]
      .filter((t) => !q || t.name.toLocaleLowerCase().includes(q))
      .sort((a, b) => new Date(b.deletedAt).getTime() - new Date(a.deletedAt).getTime());
  }, [trash, query]);
  const sections: ShelfSection[] = useMemo(() => (query.trim() || tag
    ? [{ key: 'all', label: null, items: visible }]
    : sectionsOf(visible, sort, now)), [visible, sort, now, query, tag]);
  const blankSheet = show === 'all' && !query.trim() && !tag && projects !== null && projects.length > 0 && projects.length <= BLANK_SHEET_MAX;

  /** The roving items in reading order. */
  const keys: string[] = useMemo(() => {
    if (show === 'trash') return trashVisible.map((t) => t.id);
    return [...visible.map((p) => p.id), ...(blankSheet ? ['new'] : [])];
  }, [show, trashVisible, visible, blankSheet]);
  const tabKey = activeKey && keys.includes(activeKey) ? activeKey : keys[0] ?? null;
  const tabIndexOf = (key: string) => (key === tabKey ? 0 : -1);

  /** The focusable part of a roving item: a project's link, or the blank "New project" page. */
  const linkFor = (key: string) => (key === 'new'
    ? shelfRef.current?.querySelector<HTMLElement>('[data-testid="new-project-tile"]')
    : shelfRef.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(key)}"] .sheet__link`)) ?? null;

  // Focus that has to wait for the list to re-render (after a trash, a duplicate).
  useEffect(() => {
    const want = pendingFocus.current;
    if (want === null) return;
    pendingFocus.current = null;
    if (want === 'title') { titleRef.current?.focus(); return; }
    const el = linkFor(want);
    if (el) { setActiveKey(want); el.focus(); } else titleRef.current?.focus();
  });

  // ---------- actions ----------
  const byId = (id: string) => (show === 'archived' ? archived : projects)?.find((p) => p.id === id) ?? null;

  /** Where focus goes when the item `id` leaves the list: the next, else the previous, else the title. */
  const focusAfter = (id: string): string | 'title' => {
    const i = keys.indexOf(id);
    return keys[i + 1] ?? keys[i - 1] ?? 'title';
  };

  /** Fades the item out, then takes it off the list while its neighbours close the gap. */
  const exit = async (id: string, work: Promise<unknown>, hadFocus: boolean): Promise<boolean> => {
    const next = focusAfter(id);
    // From its menu, focus is on the item's "…" button, which leaves with it.
    hadFocus ||= !!(document.activeElement instanceof Element && document.activeElement.closest(`[data-id="${CSS.escape(id)}"]`));
    setLeaving((s) => new Set(s).add(id));
    try {
      await Promise.all([work, wait(prefersReducedMotion() ? 0 : EXIT_MS)]);
    } catch (err) {
      setLeaving((s) => { const n = new Set(s); n.delete(id); return n; });
      throw err;
    }
    flip();
    if (hadFocus) pendingFocus.current = next;
    change((cur) => cur?.filter((p) => p.id !== id) ?? cur);
    setArchived((cur) => cur?.filter((p) => p.id !== id) ?? cur);
    setTrash((cur) => (show === 'trash' ? cur?.filter((t) => t.id !== id) ?? cur : cur));
    setLeaving((s) => { const n = new Set(s); n.delete(id); return n; });
    return true;
  };

  /** Puts a project back where the sort says, growing in. Focus left nowhere (the Undo that was clicked went with its notice) lands on it. */
  const reinsert = (p: ProjectSummary) => {
    flip([p.id]);
    const a = document.activeElement;
    if (!a || a === document.body || a.closest('.toasts')) pendingFocus.current = p.id;
    change((cur) => (cur ? [p, ...cur.filter((x) => x.id !== p.id)] : [p]));
  };

  /** Mod+Z does `run` for as long as the notice with `key` is up. */
  const armUndo = (key: string, run: () => void) => {
    undos.current.delete(key);
    undos.current.set(key, run);
  };
  const disarm = (key: string) => { undos.current.delete(key); };
  const expireUndo = (key: string) => () => disarm(key);

  /** Runs `work` for `id` unless it is already under way for it. */
  const once = async (id: string, work: () => Promise<void>) => {
    if (busy.current.has(id)) return;
    busy.current.add(id);
    try { await work(); } finally { busy.current.delete(id); }
  };

  const restoreFromTrash = async (id: string, name: string, original?: ProjectSummary) => {
    disarm(`undo-trash-${id}`);
    try {
      if (show === 'trash') {
        // From its own menu in the trash: the item leaves like any other, and focus moves on.
        await exit(id, api.restoreProject(id), false);
        toast(`Restored ${name}`, 'ok');
        load();
        return;
      }
      await api.restoreProject(id);
      toast(`Restored ${name}`, 'ok');
      // A reload here would re-sort under an open menu and close it; the row is known.
      if (original) { reinsert(original); loadTrash(); } else load();
    } catch (err: any) { toast(err.message, 'error'); }
  };

  const moveToTrash = (p: ProjectSummary, hadFocus = false) => once(p.id, async () => {
    // A private project goes without a question: the trash keeps it, and the
    // notification carries the way back. Trashing locks out everyone it is
    // shared with and deletes a repository Aldine created, so that is asked.
    const losses = trashLosses(p);
    if (losses.length && !(await dialogs.confirm({ title: `Move “${p.name}” to the trash?`, body: losses.join(' '), confirmLabel: 'Move to Trash', danger: true }))) return;
    const trashed = api.deleteProject(p.id);
    let answer: Awaited<typeof trashed>;
    try {
      await exit(p.id, trashed, hadFocus);
      answer = await trashed;
    } catch (err: any) {
      toast(`Could not move ${p.name} to the trash: ${err.message}`, 'error');
      return;
    }
    const { purgeAt, remoteError, remoteScheduledFor } = answer;
    if (remoteError) {
      const repo = p.remote?.fullName ? `the GitLab repository ${p.remote.fullName}` : 'its GitLab repository';
      toast(remoteScheduledFor
        ? `GitLab keeps ${repo} until ${shortDate(remoteScheduledFor)}: deleting it now failed (${remoteError})`
        : `Could not delete ${repo}: ${remoteError}`, 'error');
    }
    // Restored from the Archived list, it goes back there: a reload puts it where it belongs.
    const original = show === 'archived' ? undefined : p;
    const key = `undo-trash-${p.id}`;
    const run = () => { dismissToast(key); restoreFromTrash(p.id, p.name, original); };
    toast(purgeAt ? `Moved ${p.name} to the trash · restorable until ${shortDate(purgeAt)}` : `Moved ${p.name} to the trash`, 'info', { label: 'Undo', testId: 'undo-trash', key, onExpire: expireUndo(key), onClick: () => restoreFromTrash(p.id, p.name, original) });
    armUndo(key, run);
    loadTrash();
  });

  /** Off the list for its owner only; everyone it is shared with keeps it. */
  const archive = (p: ProjectSummary, hadFocus = false) => once(p.id, async () => {
    try {
      await exit(p.id, api.removeFromList(p.id), hadFocus);
    } catch (err: any) {
      toast(`Could not archive ${p.name}: ${err.message}`, 'error');
      return;
    }
    setArchived((cur) => (cur ? [p, ...cur.filter((x) => x.id !== p.id)] : cur));
    const key = `undo-archive-${p.id}`;
    const back = async () => {
      disarm(key);
      try {
        await api.restoreListing(p.id, p.opened);
        setArchived((cur) => cur?.filter((x) => x.id !== p.id) ?? cur);
        reinsert(p);
      } catch (err: any) { toast(err.message, 'error'); }
    };
    toast(`Archived ${p.name}`, 'info', { label: 'Undo', testId: 'undo-archive', key, onExpire: expireUndo(key), onClick: back });
    armUndo(key, () => { dismissToast(key); back(); });
  });

  const unarchive = (p: ProjectSummary, hadFocus = false) => once(p.id, async () => {
    try {
      await exit(p.id, api.restoreListing(p.id, p.opened), hadFocus);
    } catch (err: any) {
      toast(`Could not unarchive ${p.name}: ${err.message}`, 'error');
      return;
    }
    change((cur) => (cur ? [p, ...cur.filter((x) => x.id !== p.id)] : cur));
    toast(`Unarchived ${p.name}: it is back in All projects`, 'ok');
  });

  const removeFromList = (p: ProjectSummary, hadFocus = false) => once(p.id, async () => {
    try {
      await exit(p.id, api.removeFromList(p.id), hadFocus);
    } catch (err: any) {
      toast(`Could not remove ${p.name} from your list: ${err.message}`, 'error');
      return;
    }
    const key = `undo-remove-${p.id}`;
    const back = async () => {
      disarm(key);
      // Back as it was: the same open, so a change not seen yet stays marked.
      try { await api.restoreListing(p.id, p.opened); reinsert(p); } catch (err: any) { toast(err.message, 'error'); }
    };
    toast(`Removed ${p.name} from your list`, 'info', { label: 'Undo', testId: 'undo-remove', key, onExpire: expireUndo(key), onClick: back });
    armUndo(key, () => { dismissToast(key); back(); });
  });

  const purge = (t: TrashedProject, hadFocus = false) => once(t.id, async () => {
    if (!(await dialogs.confirm({ title: `Delete “${t.name}” forever?`, body: 'This cannot be undone.', confirmLabel: 'Delete forever', danger: true }))) return;
    try {
      await exit(t.id, api.deleteProject(t.id, true), hadFocus);
      toast(`Deleted ${t.name} forever`, 'ok');
    } catch (err: any) { toast(err.message, 'error'); }
  });

  const emptying$ = useRef(false);
  const emptyTrash = async () => {
    const list = trash ?? [];
    if (!list.length || emptying$.current) return;
    emptying$.current = true;
    setEmptying(true);
    try {
      const n = list.length;
      if (!(await dialogs.confirm({
        title: `Delete ${n === 1 ? `“${list[0].name}”` : `all ${n} projects in the trash`} forever?`,
        body: 'This cannot be undone.',
        confirmLabel: 'Empty trash',
        danger: true,
      }))) return;
      let failed = 0;
      for (const t of list) {
        // Gone already (deleted from another tab): not a failure.
        try { await api.deleteProject(t.id, true); } catch (err) { if (!(err instanceof ApiError && err.status === 404)) failed += 1; }
      }
      flip();
      // Its own button goes with the last project in the trash.
      pendingFocus.current = 'title';
      await loadTrash();
      toast(failed ? `Emptied the trash · ${failed} could not be deleted` : 'Emptied the trash', failed ? 'error' : 'ok');
    } finally {
      emptying$.current = false;
      setEmptying(false);
    }
  };

  const claim = async (p: ProjectSummary) => {
    if (!(await dialogs.confirm({ title: `Claim “${p.name}”?`, body: 'You become its owner and other users lose access.', confirmLabel: 'Claim project', danger: true }))) return;
    try { await api.claimProject(p.id); toast(`You now own ${p.name}`, 'ok'); }
    catch (err: any) { toast(err.message, 'error'); } // e.g. someone claimed it first
    load(); // winner sees owner controls; a loser sees the project disappear
  };

  const rename = async (p: ProjectSummary) => {
    const name = await dialogs.prompt({ title: 'Rename project', value: p.name, confirmLabel: 'Rename' });
    if (name === null || !name.trim() || name.trim() === p.name) return;
    try {
      const updated = await api.patchProject(p.id, { name: name.trim() });
      change((cur) => cur?.map((x) => (x.id === p.id ? { ...x, name: updated.name } : x)) ?? cur);
    } catch (err: any) { toast(`Could not rename ${p.name}: ${err.message}`, 'error'); }
  };

  const duplicate = async (p: ProjectSummary) => {
    try {
      const c = await api.copyProject(p.id);
      if (c.remoteError) toast(c.remoteError, 'error');
      flip([c.id]);
      pendingFocus.current = c.id;
      change((cur) => (cur ? [c, ...cur] : [c]));
      toast(`Duplicated ${p.name} as “${c.name}”`, 'ok');
    } catch (err: any) { toast(`Could not duplicate ${p.name}: ${err.message}`, 'error'); }
  };

  const downloadPdf = (p: ProjectSummary) => {
    download(api.pdfUrl(p.id, pdfBranch(p), pdfOutputPath(p.rootFile)), `${p.name.replace(/[\\/:*?"<>|]/g, '-')}.pdf`);
  };

  /** Puts the stored tags on the project wherever the page holds it. */
  const showTags = (id: string, tags: string[]) => {
    change((cur) => cur?.map((x) => (x.id === id ? { ...x, tags } : x)) ?? cur);
    setArchived((cur) => cur?.map((x) => (x.id === id ? { ...x, tags } : x)) ?? cur);
  };
  const saveTags = async (p: ProjectSummary, tags: string[]) => {
    const stored = await api.setProjectTags(p.id, tags);
    showTags(p.id, stored.tags);
    setTagging(null);
  };
  const tagHref = (t: string | null) => homeHref(show, query, t);
  /** Renames the tag on every project of the person's (an empty name takes it off them all) and follows it in the address. */
  const renameTagEverywhere = async (from: string, to: string) => {
    try {
      await api.renameProjectTag(from, to);
    } catch (err: any) { toast(`Could not ${to ? 'rename' : 'delete'} the tag ${from}: ${err.message}`, 'error'); return; }
    const relabel = (x: ProjectSummary) => {
      if (!x.tags?.some((t) => sameTag(t, from) || (to && sameTag(t, to)))) return x;
      const next: string[] = [];
      for (const t of x.tags) {
        const n = sameTag(t, from) || (to && sameTag(t, to)) ? to : t;
        if (n && !next.some((o) => sameTag(o, n))) next.push(n);
      }
      return { ...x, tags: next };
    };
    change((cur) => cur?.map(relabel) ?? cur);
    setArchived((cur) => cur?.map(relabel) ?? cur);
    navigate(tagHref(to || null), { replace: true });
    toast(to ? `Renamed the tag ${from} to ${to}` : `Deleted the tag ${from} from your projects`, 'ok');
  };
  const renameTag = async (from: string) => {
    const name = await dialogs.prompt({ title: 'Rename tag', body: 'The new name replaces it on all your projects.', value: from, confirmLabel: 'Rename tag' });
    const to = cleanTag(name ?? '');
    if (!to || to === from) return;
    await renameTagEverywhere(from, to);
  };
  const deleteTag = async (t: string) => {
    if (!(await dialogs.confirm({ title: `Delete the tag “${t}”?`, body: 'It comes off all your projects. The projects stay as they are.', confirmLabel: 'Delete tag', danger: true }))) return;
    await renameTagEverywhere(t, '');
  };

  const canManage = (p: ProjectSummary) => !authEnabled || !!p.isOwner;
  const trashKeys = isMac ? '⌘⌫' : 'Del';

  const projectMenu = (p: ProjectSummary): MenuEntry[] => {
    const href = projectHref(p);
    const open: MenuEntry[] = [
      { id: 'open', label: 'Open', icon: <IconDoc />, shortcut: '↩', onSelect: () => navigate(href), testId: 'menu-open' },
      { id: 'open-tab', label: 'Open in new tab', icon: <IconExternal />, shortcut: isMac ? '⌘↩' : 'Ctrl+↩', onSelect: () => window.open(withBase(href), '_blank', 'noopener'), testId: 'menu-open-tab' },
    ];
    const downloads: MenuEntry[] = [
      // A thumbnail is optional (the compiler may render none); a finished typeset is what makes the PDF.
      { id: 'pdf', label: 'Download PDF', icon: <IconFileDown />, disabled: !p.thumb && p.compile?.status !== 'ok', onSelect: () => downloadPdf(p), testId: 'menu-download-pdf' },
      { id: 'zip', label: 'Download source (.zip)', icon: <IconDownload />, onSelect: () => download(api.archiveUrl(p.id, p.opened?.branch ?? 'main')), testId: 'menu-download-zip' },
    ];
    const tagsItem: MenuEntry = { id: 'tags', label: 'Edit tags…', icon: <IconTag />, onSelect: () => setTagging(p), testId: 'menu-tags' };
    if (show === 'archived') {
      return [
        ...open,
        { kind: 'separator' },
        { id: 'unarchive', label: 'Unarchive', icon: <IconArchive />, onSelect: () => unarchive(p), testId: 'menu-unarchive' },
        tagsItem,
        { kind: 'separator' },
        ...downloads,
        ...(canManage(p) ? [{ kind: 'separator' } as MenuEntry, { id: 'trash', label: 'Move to Trash', icon: <IconTrash />, shortcut: trashKeys, onSelect: () => moveToTrash(p), testId: 'menu-trash' } as MenuEntry] : []),
      ];
    }
    const claimItem: MenuEntry[] = authEnabled && !p.ownerId
      ? [{ kind: 'separator' }, { id: 'claim', label: 'Claim project…', icon: <IconPeople />, onSelect: () => claim(p), testId: `claim-${p.id}` }]
      : [];
    if (!canManage(p)) {
      return [
        ...open,
        { kind: 'separator' },
        // The server lets anyone who may download the source copy it, and own the copy.
        { id: 'duplicate', label: 'Make a copy', icon: <IconCopy />, onSelect: () => duplicate(p), testId: 'menu-duplicate' },
        tagsItem,
        { kind: 'separator' },
        ...downloads,
        ...claimItem,
        ...(p.ownerId ? [{ kind: 'separator' } as MenuEntry, { id: 'remove', label: 'Remove from my list', icon: <IconX size="m" />, onSelect: () => removeFromList(p), testId: 'menu-remove' } as MenuEntry] : []),
      ];
    }
    return [
      ...open,
      { kind: 'separator' },
      { id: 'rename', label: 'Rename…', icon: <IconPencil />, onSelect: () => rename(p), testId: 'menu-rename' },
      { id: 'duplicate', label: 'Duplicate', icon: <IconCopy />, onSelect: () => duplicate(p), testId: 'menu-duplicate' },
      tagsItem,
      ...(authEnabled ? [{ id: 'share', label: 'Share…', icon: <IconPersonPlus />, disabled: fromCache(p), onSelect: () => setSharing(p), testId: `share-${p.id}` } as MenuEntry] : []),
      { kind: 'separator' },
      ...downloads,
      ...claimItem,
      { kind: 'separator' },
      { id: 'archive', label: 'Archive', icon: <IconArchive />, onSelect: () => archive(p), testId: 'menu-archive' },
      { id: 'trash', label: 'Move to Trash', icon: <IconTrash />, shortcut: trashKeys, onSelect: () => moveToTrash(p), testId: 'menu-trash' },
    ];
  };

  const trashMenu = (t: TrashedProject): MenuEntry[] => [
    { id: 'restore', label: 'Restore', onSelect: () => restoreFromTrash(t.id, t.name), testId: `restore-${t.id}` },
    { kind: 'separator' },
    { id: 'purge', label: 'Delete forever…', danger: true, onSelect: () => purge(t), testId: `purge-${t.id}` },
  ];

  const ctx = useContextMenu({ label: 'Project actions', testId: 'project-menu', markTrigger: true });

  // ---------- importing ----------
  const importFiles = async (files: File[]) => {
    const zips = files.filter((f) => /\.zip$/i.test(f.name));
    if (!zips.length) { toast(files.length > 1 ? 'Those are not .zip files' : 'Please drop a .zip file', 'error'); return; }
    const single = zips.length === 1 && files.length === 1;
    const jobs: (ImportJob & { file: File })[] = zips.map((file, i) => ({
      key: `import-${Date.now()}-${i}`, name: file.name.replace(/\.zip$/i, ''), file, state: 'uploading', progress: 0, ctrl: new AbortController(),
    }));
    // The server enforces its limit; this only spares the upload.
    const tooBig = jobs.filter((j) => j.file.size > importMaxMb * 1024 * 1024);
    for (const j of tooBig) {
      j.state = 'failed';
      j.error = `the ZIP is ${(j.file.size / (1024 * 1024)).toFixed(1)} MB; the limit is ${importMaxMb} MB`;
    }
    if (single && tooBig.length) { toast(`ZIP is ${(zips[0].size / (1024 * 1024)).toFixed(1)} MB; the limit is ${importMaxMb} MB`, 'error'); return; }
    // The placeholders and the new projects are drawn in the list of all projects.
    if (!single && show !== 'all') navigate('/');
    setImports((cur) => [...jobs.map(({ file: _f, ...j }) => j), ...cur]);
    // Progress arrives many times a second: one state update per frame.
    const pending = new Map<string, Partial<ImportJob>>();
    let frame = 0;
    const flush = () => {
      frame = 0;
      const batch = new Map(pending);
      pending.clear();
      setImports((cur) => cur.map((j) => (batch.has(j.key) ? { ...j, ...batch.get(j.key) } : j)));
    };
    const patch = (key: string, p: Partial<ImportJob>) => {
      pending.set(key, { ...pending.get(key), ...p });
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const drop = (key: string) => { pending.delete(key); setImports((cur) => cur.filter((j) => j.key !== key)); };
    let ok = 0;
    let failed = tooBig.length;
    for (const j of jobs) {
      if (j.state === 'failed' || j.ctrl.signal.aborted) continue;
      try {
        // One-click import: the group is the last one picked in the new-project
        // dialog (none until the picker has been shown once).
        const p = await api.importZipWithProgress(j.name, j.file, {
          namespace: rememberedNamespace(),
          signal: j.ctrl.signal,
          onProgress: (fr) => patch(j.key, fr !== null && fr >= 1 ? { state: 'importing', progress: 1 } : { progress: fr }),
        });
        ok += 1;
        if (p.remoteError) toast(p.remoteError, 'error');
        else if (p.remote) toast(`Also created on GitLab in ${p.remote.owner}`, 'ok');
        if (single) {
          toast(importSummary(p), 'ok');
          drop(j.key);
          navigate(`/p/${p.id}`, { state: { import: p.import } });
          return;
        }
        flip([p.id]);
        drop(j.key);
        change((cur) => (cur ? [p, ...cur.filter((x) => x.id !== p.id)] : [p]));
      } catch (err: any) {
        if (err?.name === 'AbortError') { drop(j.key); continue; }
        failed += 1;
        // A 413 without the route's own text comes from a proxy or body limit
        // below what the app allows — the size is the only number worth stating.
        const mb = (j.file.size / (1024 * 1024)).toFixed(1);
        const msg = err instanceof ApiError && err.status === 413 && !/limit is/.test(err.message)
          ? `${mb} MB was refused before it reached the app, which allows ${importMaxMb} MB`
          : err.message;
        if (single) { drop(j.key); toast(`Import failed: ${msg}`, 'error'); return; }
        pending.delete(j.key);
        setImports((cur) => cur.map((x) => (x.key === j.key ? { ...x, state: 'failed', error: msg } : x)));
      }
    }
    if (!single && (ok || failed)) {
      const head = `Imported ${ok} ${ok === 1 ? 'project' : 'projects'}`;
      toast(failed ? `${head} · ${failed} failed` : head, failed ? 'error' : 'ok');
    }
    if (ok) load();
  };

  // ---------- keyboard ----------
  const focusKey = (key: string) => {
    const el = linkFor(key);
    if (el) { setActiveKey(key); el.focus(); el.scrollIntoView({ block: 'nearest' }); }
  };

  // Back from a project (its own button or the browser's): focus its card, where the
  // person left the list, instead of letting it fall to the page. Only as the list first
  // shows: a card that a filter, a search or a later load brings in takes no focus.
  const openedRef = useRef(safeSession.get(HOME_OPENED_KEY));
  const openedView = useRef(homeHref(show, query, tag));
  useEffect(() => { safeSession.remove(HOME_OPENED_KEY); }, []);
  useEffect(() => {
    const opened = openedRef.current;
    if (!opened) return;
    const sameView = openedView.current === homeHref(show, query, tag);
    const here = sameView && keys.includes(opened);
    const listed = show === 'trash' ? trash !== null : show === 'archived' ? archived !== null : answered;
    if (sameView && !here && !listed) return;
    openedRef.current = null;
    const a = document.activeElement;
    if (here && (!a || a === document.body)) focusKey(opened);
  });

  const onItemKeyDown = (key: string) => (e: ReactKeyboardEvent<HTMLElement>) => {
    if (isGridKey(e.key) && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
      const links = [...(shelfRef.current?.querySelectorAll<HTMLElement>('.sheet__link') ?? [])].filter((l) => l.closest('.sheet:not(.sheet--import)'));
      const boxes = links.map((l) => { const r = (l.closest('.sheet') as HTMLElement).getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width }; });
      const from = links.indexOf(e.currentTarget);
      const to = gridMove(boxes, from, e.key);
      e.preventDefault();
      if (to >= 0 && to !== from) focusKey(keys[to]);
      return;
    }
    const del = e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey));
    if (!del) return;
    e.preventDefault();
    if (e.repeat || busy.current.has(key)) return;
    if (show === 'trash') {
      const t = trash?.find((x) => x.id === key);
      if (t) purge(t, true);
      return;
    }
    const p = byId(key);
    if (p && canManage(p)) moveToTrash(p, true);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') {
        const last = [...undos.current].pop();
        if (!last || isTyping(e.target) || overlayOpen()) return;
        e.preventDefault();
        undos.current.delete(last[0]);
        last[1]();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || overlayOpen()) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      else if (e.key === 'n' && !e.shiftKey) { e.preventDefault(); setCreating({}); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- drop to import ----------
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes('Files');
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDrag(e.dataTransfer.items?.length || 1);
    },
    onDragOver: (e: React.DragEvent) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (!dragDepth.current) setDrag(null);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDrag(null);
      const files = Array.from(e.dataTransfer.files);
      if (files.length) importFiles(files);
    },
  };

  // ---------- chrome ----------
  const start: StartActions = {
    remotes,
    logins,
    onNew: () => setCreating({}),
    onImportZip: () => zipInput.current?.click(),
    onClone: (id) => setImportFrom(id),
  };
  const account: AccountActions = {
    accounts: authEnabled,
    user,
    admin: admin && authEnabled,
    onAccount: () => setShowAccount(true),
    onConnect: () => setConnectOpen(true),
    onAbout: () => setAboutOpen(true),
    onAdmin: () => navigate('/admin'),
    onTour: tourOn ? startTour : undefined,
    onSignOut: async () => {
      const res = await api.logout();
      safeSession.remove(cacheKey);
      if (res.redirect) { window.location.assign(res.redirect); return; }
      setUser(null);
    },
  };

  const paletteCommands: Command[] = useMemo(() => [
    ...(projects || []).map((p) => ({ id: `open-${p.id}`, group: 'Projects', title: p.name, icon: <IconDoc />, run: () => navigate(projectHref(p)) })),
    { id: 'new-project', group: 'New', title: 'New project…', icon: <IconPlus />, run: () => setCreating({}) },
    { id: 'import-zip', group: 'New', title: 'Import a ZIP…', keywords: 'overleaf upload', icon: <IconUpload />, run: () => zipInput.current?.click() },
    ...remotes.map((r) => ({ id: `new-from-${r.id}`, group: 'New', title: `Clone from ${r.label}…`, keywords: 'import git repository', icon: <IconBranch />, run: () => setImportFrom(r.id) })),
    ...appearanceCommands(appearance),
    ...(authEnabled ? [{ id: 'shared', group: 'More', title: 'Show projects shared with me', icon: <IconPeople />, run: () => navigate('/?show=shared') }] : []),
    ...(archived?.length ? [{ id: 'archived', group: 'More', title: 'Show archived projects', detail: String(archived.length), icon: <IconArchive />, run: () => navigate('/?show=archived') }] : []),
    { id: 'trash', group: 'More', title: 'Show the trash', detail: trash?.length ? String(trash.length) : undefined, icon: <IconTrash />, run: () => navigate('/?show=trash') },
    ...(authEnabled && user ? [{ id: 'account', group: 'More', title: 'Account settings…', icon: <IconGear />, run: () => setShowAccount(true) }] : []),
    ...(admin && authEnabled ? [{ id: 'admin', group: 'More', title: 'Server admin', detail: 'Accounts and usage', icon: <IconShield />, run: () => navigate('/admin') }] : []),
    { id: 'about', group: 'More', title: 'About Aldine', detail: 'Version and source code', icon: <IconInfo />, run: () => setAboutOpen(true) },
    { id: 'connect-claude', group: 'More', title: 'Connect Claude or ChatGPT…', detail: 'MCP connector', keywords: 'mcp connector assistant agent', icon: <IconSpark />, run: () => setConnectOpen(true) },
    ...(tourOn ? [{ id: 'tour', group: 'Help', title: 'Show the tour', keywords: 'tour onboarding help getting started what is this', icon: <IconHelp />, run: startTour }] : []),
  ], [remotes, authEnabled, user, admin, trash, archived, projects, navigate, appearance, tourOn]);

  const search = (
    <HomeSearch
      ref={searchRef}
      value={query}
      onChange={setQuery}
      onExit={() => { if (tabKey) focusKey(tabKey); }}
    />
  );

  // One object for every sheet, so a sheet re-renders only when its own project does.
  const latest = useRef({ projectMenu, trashMenu, onItemKeyDown, byId, trash, show });
  latest.current = { projectMenu, trashMenu, onItemKeyDown, byId, trash, show };
  const actions: SheetActions = useMemo(() => ({
    menu: (id) => {
      const l = latest.current;
      if (l.show === 'trash') { const t = l.trash?.find((x) => x.id === id); return t ? l.trashMenu(t) : []; }
      const p = l.byId(id);
      return p ? l.projectMenu(p) : [];
    },
    bind: ctx.bind,
    onKeyDown: (id, e) => latest.current.onItemKeyDown(id)(e),
    onFocus: (id) => setActiveKey(id),
  }), [ctx.bind]);

  // The counts arrive together: one answering before the other would push the segments sideways twice.
  const counted = projects !== null && trash !== null && archived !== null;
  const filterKey = `aldine.home.filters:${myId ?? 'local'}`;
  const [lastCounts] = useState(() => safeSession.getJSON<FilterCounts | null>(filterKey, null, (v): v is FilterCounts | null => isFilterCounts(v)));
  const liveCounts: FilterCounts | null = counted ? { shared: sharedCount, archived: archived!.length, trash: trash!.length } : null;
  useEffect(() => { if (liveCounts) safeSession.setJSON(filterKey, liveCounts); }, [filterKey, liveCounts?.shared, liveCounts?.archived, liveCounts?.trash]);
  // Until all three lists answer, the counts last seen: the control keeps its width while the shelf loads or fails.
  const counts = liveCounts ?? (loadError || projects === null ? lastCounts : null);
  const filters: { show: Show; label: string; count?: number; testId: string; to: string }[] = [
    { show: 'all', label: 'All', testId: 'filter-all', to: homeHref('all', query, tag) },
    ...(authEnabled ? [{ show: 'shared' as Show, label: compact ? 'Shared' : 'Shared with me', count: counts?.shared || undefined, testId: 'filter-shared', to: homeHref('shared', query, tag) }] : []),
    // Appears once something is archived: until then it would only ever be empty.
    ...((archived?.length ?? counts?.archived) || show === 'archived' ? [{ show: 'archived' as Show, label: 'Archived', count: counts?.archived || undefined, testId: 'filter-archived', to: homeHref('archived', query, tag) }] : []),
    { show: 'trash', label: 'Trash', count: counts?.trash || undefined, testId: 'open-trash', to: homeHref('trash', query) },
  ];
  // A first visit has nothing to filter: no projects, nothing shared, archived or in the trash.
  // Trash and archive still loading count as not a first visit: the filter stays rather than popping in late.
  const firstRun = empty && !imports.length && trash !== null && archived !== null && !trash.length && !archived.length;
  const filterRef = useRef<HTMLElement>(null);
  // On a phone the chips scroll sideways: the one in use is brought into view.
  const tagsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = tagsRef.current?.querySelector<HTMLElement>('.home-tag.is-active');
    const list = tagsRef.current;
    if (el && list && list.scrollWidth > list.clientWidth) list.scrollLeft = el.offsetLeft - list.offsetLeft - 16;
  }, [tag, tagChips.length]);
  useSegThumb(filterRef, filters.map((f) => `${f.show === show ? '>' : ''}${f.label}${f.count ?? ''}`).join('|'));
  const sortLabel = SORTS.find((s) => s.id === sort)!.label;
  const searching = !!query.trim();
  const listed = show === 'trash' ? trashVisible.length : visible.length;
  /** What happens to what is in the trash, in the days the server keeps it (ALDINE_TRASH_DAYS). */
  const trashNote = (() => {
    const t = trash?.find((x) => x.purgeAt);
    if (!t) return null;
    const days = Math.round((Date.parse(t.purgeAt!) - Date.parse(t.deletedAt)) / 86_400_000);
    return days > 0 ? `Projects in the trash are deleted ${days === 1 ? '1 day' : `${days} days`} after you move them there.` : null;
  })();

  // ---------- the shelf ----------
  /** Each sheet's stage, per section, recomputed only when the rows can change. A project never typeset (and an
   *  import still on its way) has no paper size of its own: it takes the one most of its section is typeset on. */
  const stages = useMemo(() => ({
    trash: rowStages(trashVisible.map((t) => pageRatio(t.thumb)), cols),
    sections: sections.map((s, si) => {
      const plain = commonRatio(s.items);
      const ratios = s.items.map((p) => (p.thumb ? pageRatio(p.thumb) : plain));
      const lead = si === 0 ? imports.length : 0;
      const blank = ratios.length ? ratios[ratios.length - 1] : plain;
      const withBlank = si === sections.length - 1 && blankSheet;
      return { plain, blank, rows: rowStages([...Array.from({ length: lead }, () => plain), ...ratios, ...(withBlank ? [blank] : [])], cols) };
    }),
  }), [trashVisible, sections, imports.length, blankSheet, cols]);

  const renderShelf = () => {
    if (projects === null) {
      if (loadError) return null;
      return (
        <div role="status" aria-live="polite" data-testid="projects-loading">
          <span className="visually-hidden">Loading projects…</span>
          {skeleton && (
            <div className="shelf__section" aria-hidden="true">
              <span className="shelf__heading--placeholder" />
              <ul role="list" className="shelf__grid shelf__grid--skeleton">{Array.from({ length: cols * 2 }, (_, i) => <SkeletonSheet key={i} />)}</ul>
            </div>
          )}
        </div>
      );
    }
    if (show === 'trash') {
      if (trash === null) return null;
      if (!trashVisible.length) {
        return searching ? <NoMatches query={query} onClear={() => setQuery('')} /> : (
          <div className="shelf-empty" data-testid="trash-empty">
            <h2 className="shelf-empty__title">The trash is empty</h2>
            <p className="shelf-empty__text">Projects you move to the trash stay here for a while, then are deleted for good.</p>
          </div>
        );
      }
      return (
        <section aria-labelledby="sec-trash" className="shelf__section">
          <h2 id="sec-trash" className="visually-hidden">Trash</h2>
          {trashNote && <p className="shelf-note shelf-note--trash" data-testid="trash-note">{trashNote}</p>}
          <ul role="list" className="shelf__grid" data-testid="trash-grid">
            {trashVisible.map((t, i) => <TrashSheet key={t.id} t={t} now={now} tabIndex={tabIndexOf(t.id)} actions={actions} stage={stages.trash[i]} />)}
          </ul>
        </section>
      );
    }
    if (show === 'archived' && archived === null) return null;
    if (empty && !imports.length) return null;
    if (!visible.length && !imports.length) {
      if (searching) return <NoMatches query={query} onClear={() => setQuery('')} />;
      if (tag) {
        return (
          <div className="shelf-empty" data-testid="tag-empty">
            <h2 className="shelf-empty__title">No projects tagged “{tag}”</h2>
            <p className="shelf-empty__text">Add the tag to a project from its menu, with Edit tags.</p>
            <Link to={tagHref(null)} className="btn" data-testid="tag-clear">Show all projects</Link>
          </div>
        );
      }
      if (show === 'archived') {
        return (
          <div className="shelf-empty" data-testid="archived-empty">
            <h2 className="shelf-empty__title">No archived projects</h2>
            <p className="shelf-empty__text">Archive a finished project from its menu to take it off your list. Everyone it is shared with keeps it.</p>
          </div>
        );
      }
      return (
        <div className="shelf-empty" data-testid="shared-empty">
          <h2 className="shelf-empty__title">Nothing shared with you yet</h2>
          <p className="shelf-empty__text">Projects others invite you to, and projects you open through a share link, appear here.</p>
        </div>
      );
    }
    return sections.map((s, si) => {
      const lead = si === 0 ? imports : [];
      const withBlank = si === sections.length - 1 && blankSheet;
      const { rows: stage, plain, blank } = stages.sections[si];
      return (
      <section key={s.key} aria-labelledby={`sec-${s.key}`} className="shelf__section">
        <h2 id={`sec-${s.key}`} className={s.label ? 'shelf__heading' : 'visually-hidden'}>{s.label ?? (show === 'shared' ? 'Shared with me' : show === 'archived' ? 'Archived' : 'All projects')}</h2>
        <ul role="list" className="shelf__grid" data-testid={si === 0 ? 'project-grid' : undefined}>
          {lead.map((j, i) => (
            <ImportSheet key={j.key} testId={j.key} name={j.name} state={j.state} progress={j.progress} error={j.error} stage={stage[i]} ratio={plain}
              onCancel={() => { j.ctrl.abort(); setImports((cur) => cur.filter((x) => x.key !== j.key)); }} />
          ))}
          {s.items.map((p, i) => (
              <ProjectSheet key={p.id} leaving={leaving.has(p.id)} p={p} accounts={authEnabled} myId={myId} now={now} compact={compact} tabIndex={tabIndexOf(p.id)} actions={actions} stage={stage[lead.length + i]} plainRatio={plain} />
          ))}
          {withBlank && (
            <BlankSheet
              stage={stage[stage.length - 1]}
              testId="new-project-tile"
              title="New project"
              detail="Blank or from a template"
              ratio={blank}
              tabIndex={tabIndexOf('new')}
              onActivate={() => setCreating({})}
              onKeyDown={onItemKeyDown('new')}
              onFocus={() => setActiveKey('new')}
            />
          )}
        </ul>
      </section>
      );
    });
  };


  const starterSheets = (() => {
    const list = starters ?? [];
    const picked = STARTERS.map((s) => ({ s, t: list.find(s.match) })).filter((x) => x.t);
    return picked as { s: (typeof STARTERS)[number]; t: TemplateInfo }[];
  })();
  /** The starting points are one Tab stop too, with arrows by position. */
  const startKeys = ['start-blank', ...starterSheets.map(({ t }) => startTestId(t)), 'start-more'];
  const startTab = startKey && startKeys.includes(startKey) ? startKey : startKeys[0];
  const startRoving = (key: string) => ({
    tabIndex: key === startTab ? 0 : -1,
    onFocus: () => setStartKey(key),
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (!isGridKey(e.key) || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const links = [...(startRef.current?.querySelectorAll<HTMLElement>('.sheet__link') ?? [])];
      const boxes = links.map((l) => { const r = (l.closest('.sheet') as HTMLElement).getBoundingClientRect(); return { top: r.top, left: r.left, width: r.width }; });
      const to = gridMove(boxes, links.indexOf(e.currentTarget), e.key);
      e.preventDefault();
      const el = links[to];
      if (el && el !== e.currentTarget) { setStartKey(startKeys[to]); el.focus(); }
    },
  });

  return (
    <div className="shelf-page" {...dropHandlers}>
      <a className="skip-link" href="#projects">Skip to projects</a>
      <div ref={sentinel} className="shelf-page__sentinel" aria-hidden="true" />
      <HomeToolbar compact={compact} scrolled={scrolled} titleInBar={titleUnder} start={start} account={account} onOpenAddSheet={(keyboard) => setAddSheet({ keyboard })} onOpenPalette={() => setPaletteOpen(true)} search={search} />
      <input ref={zipInput} type="file" accept=".zip,application/zip" multiple hidden data-testid="import-input" aria-hidden="true" tabIndex={-1}
        onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ''; if (files.length) importFiles(files); }} />

      <main className="shelf-page__main" id="projects" tabIndex={-1} ref={mainRef}>
        <div className="shelf-page__title-row">
          <h1 className="shelf-page__title" ref={titleRef} tabIndex={-1}>Projects</h1>
          {show !== 'trash' && !empty && (
            <MenuButton
              items={() => SORTS.map((s) => ({ id: s.id, label: s.label, checked: sort === s.id, onSelect: () => setSort(s.id), testId: `sort-${s.id}` }))}
              label="Sort by"
              className="home-sort"
              testId="sort-menu"
              menuTestId="sort-menu-list"
              placement="bottom-end"
              tip="Sort by"
            >
              <span className="visually-hidden">Sort by </span>{sortLabel}<IconChevronDown />
            </MenuButton>
          )}
          {show === 'trash' && !!trash?.length && (
            <button type="button" className="home-sort" onClick={emptyTrash} disabled={emptying} aria-busy={emptying || undefined} data-testid="empty-trash">Empty trash…</button>
          )}
        </div>
        {compact && search}
        <nav ref={filterRef} className="seg home-filter" aria-label="Show" data-testid="home-filter" hidden={firstRun}>
          {filters.map((f) => (
            <Link key={f.show} to={f.to} className={`seg__btn${show === f.show ? ' seg__btn--active' : ''}`} aria-current={show === f.show ? 'page' : undefined} data-testid={f.testId}>
              {f.label}{f.count ? <span className="home-filter__count">{f.count}</span> : null}
            </Link>
          ))}
        </nav>
        {show !== 'trash' && tagChips.length > 0 && (
          <div className="home-tags" data-testid="home-tags">
            <nav ref={tagsRef} className="home-tags__list" aria-label="Tags">
              {tagChips.map((t) => {
                const on = !!tag && sameTag(t, tag);
                return (
                  <Link key={t} to={tagHref(on ? null : t)} className={`home-tag${on ? ' is-active' : ''}`} aria-current={on ? 'true' : undefined}
                    title={on ? `Show all projects, not only those tagged ${t}` : `Show only the projects tagged ${t}`} data-testid={`tag-chip-${t}`}>
                    <IconTag size="s" />{t}
                  </Link>
                );
              })}
            </nav>
            {tag && (
              <MenuButton
                items={() => [
                  { id: 'rename-tag', label: 'Rename tag…', icon: <IconPencil />, onSelect: () => renameTag(tag), testId: 'tag-rename' },
                  { id: 'delete-tag', label: 'Delete tag…', icon: <IconTrash />, danger: true, onSelect: () => deleteTag(tag), testId: 'tag-delete' },
                ]}
                label={`Actions for the tag ${tag}`}
                ariaLabel={`Actions for the tag ${tag}`}
                tip="Rename or delete the tag"
                className="home-tags__more"
                testId="tag-menu"
                menuTestId="tag-menu-list"
                placement="bottom-end"
              >
                <IconEllipsis />
              </MenuButton>
            )}
          </div>
        )}
        <p className="visually-hidden" aria-live="polite" data-testid="search-status">{searching && projects !== null ? matchSentence(listed, query) : ''}</p>
        {authEnabled && <EmailConfirmBanner />}
        {authEnabled && show !== 'trash' && <NeedsAttention refresh={invitesAsked} onAccepted={() => { load(); }} />}

        {loadError && projects && (
          <div className="home-error home-error--inline" role="alert" data-testid="projects-error">
            <p className="home-error__text"><strong>Couldn’t refresh your projects.</strong> {loadError.text}{loadError.detail ? ` ${loadError.detail}` : ''}</p>
            <button type="button" className="btn" onClick={() => load()} data-testid="projects-retry">Try again</button>
          </div>
        )}
        {loadError && !projects && (
          <div className="shelf-state" role="alert" data-testid="projects-error">
            <h2 className="shelf-state__title">Couldn’t load your projects</h2>
            <p className="shelf-state__text">{loadError.text}</p>
            <button type="button" className="btn shelf-state__action" onClick={() => load()} data-testid="projects-retry">Try again</button>
            {loadError.detail && (
              <details className="shelf-state__details">
                <summary>Details</summary>
                <p>{loadError.detail}</p>
              </details>
            )}
          </div>
        )}

        {empty && !imports.length && (
          <div className="shelf-start" data-testid="projects-empty">
            <h2 className="shelf-start__title">Start your first project</h2>
            <p className="shelf-start__text">Pick a starting point. You can change everything later.</p>
            <ul role="list" className="shelf__grid shelf__grid--start" ref={startRef}>
              <BlankSheet testId="start-blank" title="Blank project" detail="No files yet" {...startRoving('start-blank')} onActivate={() => setCreating({ template: starters?.some((t) => t.id === 'blank') ? 'blank' : undefined })} />
              {starterSheets.map(({ s, t }) => {
                const testId = startTestId(t);
                return <TemplateSheet key={t.id} testId={testId} title={s.title} name={s.name(t)} detail={s.detail} kind={s.kind} {...startRoving(testId)} onActivate={() => setCreating({ template: t.id })} />;
              })}
              <BlankSheet testId="start-more" glyph="more" title="More templates…" detail={(() => { const n = (starters?.length ?? 0) - starterSheets.length - 1; return n > 0 ? `${n} more: journals, theses` : 'Journals, conferences, theses'; })()} {...startRoving('start-more')} onActivate={() => setCreating({})} />
            </ul>
            <div className="shelf-start__import">
              <h3 className="shelf-start__label">Bring a project over</h3>
              <div className="shelf-start__buttons">
                <button type="button" className="btn shelf-start__btn" onClick={() => zipInput.current?.click()} data-testid="empty-import-zip">Import a ZIP from Overleaf</button>
                {remotes.map((r) => (
                  <button key={r.id} type="button" className="btn shelf-start__btn" onClick={() => setImportFrom(r.id)} data-testid={`empty-clone-${r.id}`}>{`Clone from ${r.label}`}</button>
                ))}
              </div>
              <p className="shelf-start__hint">You can also drop .zip files anywhere on this page.</p>
            </div>
          </div>
        )}

        <div ref={shelfRef} className="shelf" key={show} data-testid="shelf">
          {renderShelf()}
        </div>
      </main>

      {/* AGPL section 13: a network instance must offer its users the source. */}
      <footer className="shelf-page__colophon" data-testid="colophon">
        Aldine {__ALDINE_VERSION__} · AGPL-3.0 · <a href={SOURCE_URL} target="_blank" rel="noreferrer" data-testid="colophon-source">Source code</a>
      </footer>

      {drag !== null && (
        <div className="home-drop" aria-hidden="true" data-testid="drop-overlay">
          <span className="home-drop__label">{drag > 1 ? `Drop to import ${drag} projects` : 'Drop to import as a new project'}</span>
        </div>
      )}

      {ctx.element}
      {aboutOpen && <About onClose={() => setAboutOpen(false)} />}
      {connectOpen && <ConnectClaudeModal onClose={() => setConnectOpen(false)} onManage={authEnabled && user ? () => { setAccountFocus('agents'); setShowAccount(true); } : undefined} />}
      <CommandPalette open={paletteOpen} commands={paletteCommands} onClose={() => setPaletteOpen(false)} placeholder="Type a command or project…" groupOrder={PALETTE_GROUPS} idleSectionLimit={8} />

      <TourHost
        part="home"
        ready={counted && show === 'all'}
        ctx={{ layout: compact ? 'phone' : 'desktop', guest: false, authEnabled, remotes: remotes.map((r) => r.label) }}
      />

      {addSheet && (
        <ActionSheet
          label="Start a project"
          testId="home-add-sheet"
          primaryId="new"
          details
          keyboard={addSheet.keyboard}
          onClose={() => setAddSheet(null)}
          items={[
            { id: 'new', label: 'New project…', icon: <IconPlus />, onSelect: () => setCreating({}), testId: 'new-project' },
            { kind: 'separator' },
            ...startItems(start).filter((m) => m.kind === undefined || m.kind === 'item'),
          ]}
        />
      )}

      {sharing && (
        <ShareModal
          project={sharing}
          onClose={() => setSharing(null)}
          onSaved={(updated) => {
            setSharing(null);
            change((cur) => cur?.map((p) => (p.id === updated.id ? { ...p, share: updated.share } : p)) ?? cur);
          }}
        />
      )}
      {tagging && (
        <TagsDialog
          name={tagging.name}
          tags={tagging.tags ?? []}
          known={knownTags}
          onSave={(tags) => saveTags(tagging, tags)}
          onClose={() => setTagging(null)}
        />
      )}
      {showAccount && user && <AccountSettings user={user} focus={accountFocus} onClose={() => { setShowAccount(false); setAccountFocus(undefined); }} />}
      {importFrom && (
        <RemoteImport key={importFrom} provider={importFrom} onClose={() => setImportFrom(null)} onImported={(id) => navigate(`/p/${id}`)} />
      )}
      {creating && (
        <NewProjectSheet
          template={creating.template}
          provisioning={remotes.some((r) => r.provisioning)}
          onClose={() => setCreating(null)}
          onImportZip={() => zipInput.current?.click()}
        />
      )}
    </div>
  );
}

/** Each sheet's stage: as tall as the tallest page in its row of `cols`. */
function rowStages(ratios: number[], cols: number): number[] {
  const n = Math.max(1, cols);
  return ratios.map((_, i) => { const start = i - (i % n); return stageRatio(ratios.slice(start, start + n)); });
}

const startTestId = (t: TemplateInfo) => `start-${t.id.replace(/[^a-z0-9-]/gi, '-')}`;

function NoMatches({ query, onClear }: { query: string; onClear(): void }) {
  return (
    <div className="shelf-empty" data-testid="search-empty">
      <h2 className="shelf-empty__title">No projects match “{query.trim()}”</h2>
      <p className="shelf-empty__text">Check the spelling, or search for part of a name.</p>
      <button type="button" className="btn" onClick={onClear} data-testid="search-clear">Clear search</button>
    </div>
  );
}
