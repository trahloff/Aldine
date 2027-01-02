import { clearDecisionDrafts } from './util/decisionDrafts';
import { clearReplyDrafts } from './util/replyDrafts';
import { clearRevisionDrafts } from './revision/draft';
import { clearAccessibleSessions } from './access/session';
import { withBase } from './basePath';
import type { Anchor } from './util/anchors';
import { safeStorage } from './util/safeStorage';
import type { InviteReport, InvitationView, MyInvitation, OwnerInvitation } from './util/invites';

/** email is null for accounts whose provider shared none (ORCID); orcid is the iD when signed in that way. */
/** `emailPending`: a password sign-up whose address is not confirmed yet;
 *  projects shared with that address stay hidden until it is. */
/** `avatar`: version of the profile picture the server keeps for the account, absent without one. */
/** `commitEmail`: author address on the commits Aldine makes for this account; only ever the person's own. */
/** `emails`: the account's confirmed further addresses; shares and invitations to them are its own. */
/** How far someone got through the onboarding tour (tour/state.ts). */
export interface TourRecord { version: number; home: 'done' | 'skipped' | null; editor: 'done' | 'skipped' | null; at: string }
export interface AuthUser { id: string; email: string | null; name: string; provider?: string; orcid?: string; emailPending?: true; emails?: string[]; avatar?: string; commitEmail?: string; commentMail?: 'off'; tour?: TourRecord }
/** One address of the account in Account settings; `primary` is the one mail goes to. */
export interface EmailAddress { email: string; primary: boolean; confirmed: boolean; addedAt?: string }
export interface EmailAddresses { addresses: EmailAddress[]; max: number }
/** `form`: signs in with a name and password typed in Aldine (LDAP) instead of a link to the provider. */
export interface OAuthProviderInfo { id: string; label: string; form?: { placeholder: string } }
/** The support contact on /admin: `source` says whether it was set there or comes from ALDINE_SUPPORT (`env`). */
export interface SupportSetting {
  support: { kind: 'email' | 'url'; value: string } | null;
  source: 'admin' | 'env' | null;
  env: { kind: 'email' | 'url'; value: string } | null;
  updatedAt: string | null;
  updatedBy: string | null;
}
/** Account settings, Sign-in methods. `password`: the password signs in
 *  here; `provider`: the provider a single sign-on account belongs to;
 *  `links`: providers connected to a password account; `canConnect`: it is
 *  one; `recent`: connecting needs no password now. */
export interface SignInMethods {
  password: boolean;
  provider: string | null;
  links: Array<{ provider: string; label: string; createdAt: string; configured: boolean }>;
  canConnect: boolean;
  recent: boolean;
  providers: OAuthProviderInfo[];
}
/** Page 1 of the last successful typeset on `branch`. `w`/`h` are the image's
 *  pixel size (the page's aspect ratio); `v` changes whenever the image does. */
export interface ProjectThumb { branch: string; w: number; h: number; v: string }
export type ShareRole = 'edit' | 'review' | 'view';
/** A share link as its owner sees it. No `token`: the link that link
 *  sharing before 1.17 became, whose URL is the project's own address. */
export interface ShareLinkInfo {
  id: string;
  token?: string;
  role: ShareRole;
  label?: string;
  createdAt: string;
  expiresAt?: string;
  /** People who came in through it, guests included. */
  joined: number;
  /** People without an account may come in through it as guests. Absent from servers before guests. */
  guests?: boolean;
  /** Guests among `joined`. */
  joinedGuests?: number;
}
/** An entry of the share list that belongs to an account (`avatar` as avatarSrc takes it). */
export interface ShareCollaborator { entry: string; name: string; avatar?: string }
/** Someone without an account, here on one project's share link: `name` is
 *  how the others see them (with "(guest)"). */
export interface GuestInfo { projectId: string; id: string; name: string }
export interface ProjectSummary {
  id: string;
  name: string;
  rootFile: string;
  engine: string;
  stopOnFirstError?: boolean;
  createdAt: string;
  ownerId?: string;
  ownerName?: string;
  isOwner?: boolean;
  /** Owner or invited collaborator — false for someone here via a share link.
   *  Gates the affordances the server restricts to members. */
  isMember?: boolean;
  /** `mode`: whether some share link lets people in. `collaborators`,
   *  `roles` and `links` are the owner's alone (the server does not disclose
   *  other people's invite list). `roles`: the entries, people with access or
   *  invitations, that cannot edit. */
  share?: { mode: 'private' | 'link'; collaborators: string[]; roles?: Record<string, 'review' | 'view'>; links?: ShareLinkInfo[] } | null;
  /** False for someone who can review or view: the editor opens read-only.
   *  Absent from older servers, which have no roles. */
  canEdit?: boolean;
  /** What you may do here. Absent from servers before 1.17. */
  role?: ShareRole;
  /** You are a guest here (no account): no typesetting, nothing an account has. */
  guest?: boolean;
  zotero: { libraryPrefix: string; collectionKey?: string; bibFile: string; lastSyncedAt?: string; username?: string } | null;
  remote?: RemoteLink | null;
  /** Server-side push after every autosave commit on main (owner-only toggle). */
  autopush?: boolean;
  autopull?: boolean;
  /** Edits wait in the working tree for a commit with the person's own message. */
  manualCommits?: boolean;
  /** The owner lets Claude push and pull this project (instances with agent sync on). */
  agentSync?: boolean;
  /** Assistants may accept suggestions here. Absent from servers before the setting, where they always may. */
  agentAccept?: boolean;
  /** The typeset-PDF check: after every typeset or only when asked; absent: the server's default. */
  pdfCheck?: 'auto' | 'on-demand';
  /** The server's default for `pdfCheck`; 'off' hides the setting. Absent from servers before the check. */
  pdfCheckDefault?: 'auto' | 'on-demand' | 'off';
  /** Set when GitLab provisioning was configured but failed at create time:
   *  the project exists locally only until a retry succeeds. */
  remotePending?: { provider: 'gitlab'; namespace: string } | null;
  /** Project list rows only (GET /api/projects and a copy's answer). The
   *  list comes sorted by `lastEdit.at`, else `createdAt`, newest first. */
  lastEdit?: LastEdit | null;
  /** The caller's own last open of this project, and the branch it was on. Null if never opened. */
  opened?: { at: string; branch: string } | null;
  /** Last finished typeset on `branch`, which is `opened?.branch ?? 'main'`. Survives a server restart. */
  compile?: { status: 'ok' | 'error'; errors: number; at: string; branch: string } | null;
  /** Why the caller sees it: owner, invited member, or listed because they opened it through a share link. */
  access?: 'owner' | 'member' | 'link';
  /** The caller's last-opened branch's thumbnail, falling back to main's when
   *  that branch has none. Absent from servers that predate thumbnails. */
  thumb?: ProjectThumb | null;
  /** What is new in its comments since the caller last looked, on the branch it opens on: the counts of the line over the
   *  editor. Null for nothing new and for a paper never looked at. Project list rows only. */
  news?: CommentCounts | null;
  /** The caller's own tags on it, which nobody else sees. Project list rows only; absent from servers before tags. */
  tags?: string[];
}

/** Last change to a project's files on any branch, by anyone: a collab edit,
 *  upload, rename, delete, replace, agent write, import or pull. `byId` is the
 *  account; an agent write has `byName` "Assistant" (before 1.25, "Claude") and a null `byId`; both are
 *  null when nobody is known (from git history, or a write without accounts). */
export interface LastEdit { at: string; byId: string | null; byName: string | null; branch: string }

/** A project in the trash. `purgeAt` is when it stops being restorable. */
export interface TrashedProject { id: string; name: string; deletedAt: string; purgeAt: string | null; thumb?: ProjectThumb | null }

export type RemoteProviderId = 'github' | 'gitlab' | 'gitea';
/** A provider the server offers (honours its REMOTE_PROVIDERS allowlist). */
/** `provisioning`: new projects are also created on this host (GitLab with a service token). */
export interface RemoteInfo { id: RemoteProviderId; label: string; oauth: boolean; selfHosted: boolean; baseUrlRequired?: boolean; changeRequestLabel: 'pull request' | 'merge request'; provisioning: boolean }
/** `fullName` is an opaque host path: `owner/repo` on GitHub, `group/sub/project` on GitLab. */
export interface RemoteRepo { fullName: string; name: string; owner: string; private: boolean; defaultBranch: string; cloneUrl: string; updatedAt: string }
/** `baseUrl` is set for a self-hosted instance connected with a token; `baseUrlRequired` when the host has no canonical instance. */
/** Whose token a linked project syncs with: the project's own, the viewer's account, the account that linked it, or the server's service account. */
export type RemoteSource = 'project' | 'own' | 'linker' | 'service';
export interface RemoteAccess { provider: RemoteProviderId; source: RemoteSource | null; login: string | null; projectToken: { login: string } | null }
/** `unreadable`: the server's ALDINE_SECRETS_KEY changed or is missing, so the stored token is of no use. */
export interface RemoteConnectionRow { provider: RemoteProviderId; login: string; baseUrl?: string; unreadable?: true }
/** The code a sync route answers with when the host refused the token it used. */
export const TOKEN_REJECTED = 'token-invalid';
/** A push or a branch switch was refused: the host has commits main lacks. */
export const PULL_FIRST = 'pull-first';
/** Publishing created and linked the repository, but its first push failed. */
export const LINKED_PUSH_FAILED = 'linked-push-failed';
/** No connection reaches the linked repository: nobody's token can sync it for this viewer. */
export const NO_CONNECTION = 'no-connection';
/** Codes whose remedy is in Git access: a token that may not push or read, or a repository it cannot see. */
export const GIT_ACCESS_CODES = ['no-access', 'repo-missing'];
/** Opening a pull or merge request found one already open; the error carries its `url` and `number`. */
export const CHANGE_REQUEST_OPEN = 'change-request-open';
/** A host hook refused the push; `detail` carries everything it printed. */
export const REMOTE_REJECTED = 'remote-rejected';
/** Publish: the owner already has a repository with that name. */
export const NAME_TAKEN = 'name-taken';
/** Somewhere Publish can create the repository; `path` is what it sends as `namespace`. */
export interface RemoteOwner { path: string; kind: 'user' | 'org' | 'group' }
/** `instanceUrl`: the instance a token connect without a URL reaches (GitLab's configured one). */
/** With autopull on: what it last brought in, and why nothing more comes in. `id` names the occasion, to say it once. */
export interface AutopullState {
  pulled: { at: string; commits: number } | null;
  paused: { id: string; since: string; reason: 'conflict' | 'uncommitted' | 'failed'; message: string; code?: string } | null;
}
export interface RemoteStatus { connected: boolean; login?: string; baseUrl?: string; instanceUrl?: string; oauth: boolean; selfHosted: boolean; baseUrlRequired?: boolean }
/** `createdByAldine` marks a repository Aldine provisioned (deleted with the
 *  project); an imported one is never deleted by the server. */
/** `baseUrl` is the instance the link was made on (self-hosted GitLab, every Gitea/Forgejo instance). */
export interface RemoteLink { provider: RemoteProviderId; fullName: string; owner: string; repo: string; remoteBranch: string; cloneUrl: string; baseUrl?: string; connectedBy?: string; createdByAldine?: boolean }
/** A group under the configured GitLab root; `fullPath` is what create/import send as `namespace`. */
export interface GitlabNamespace { fullPath: string; name: string }
/** Server-wide counts for the admin page. Metadata only: no project content. */
export interface AdminStats {
  /** `awaitingApproval`: accounts created under ALDINE_SIGNUP=approval that nobody approved yet (absent from older servers). */
  users: { total: number; active7d: number; active30d: number; onlineNow: number; awaitingApproval?: number };
  projects: { total: number; trashed: number };
  collab: { documents: number; connections: number };
  compile: { month: string; seconds: number; quotaSeconds: number; metering: boolean };
  /** What every owner's projects occupy; `quotaBytes` is the per-owner limit, 0 for none. Absent from older servers. */
  storage?: { bytes: number; quotaBytes: number };
  admins: string[];
  /** Why typesets are not kept inside their project; null when they are. Absent from older servers. */
  unconfined?: string | null;
  /** Nothing is typeset for that reason. Absent from older servers. */
  typesetsNothing?: boolean;
  /** Keys for Zotero and git hosts: `readable` in the datastore and in backups (no ALDINE_SECRETS_KEY), and `unreadable` for this server. Absent from older servers. */
  storedKeys?: { keySet: boolean; readable: number; unreadable: number };
}
/** One assistant client on the admin page. `registered`: stored on this
 *  server. `metadata`: named by its metadata document URL. `removed`: its
 *  registration is gone while consents given to it are still live. */
export interface AdminClientRow {
  id: string;
  name: string;
  kind: 'registered' | 'metadata' | 'removed';
  hosts: string[];
  createdAt: string | null;
  lastUsedAt: string | null;
  /** Consents live right now, over all accounts. */
  connections: number;
}
export interface AdminClients { registration: 'open' | 'closed'; clients: AdminClientRow[] }

export interface AdminUserRow {
  id: string;
  email: string | null;
  name: string;
  provider?: string;
  /** How the account signs in: "Password", or the provider's name. */
  signIn: string;
  /** signIn, then the providers a password account connected (Sign-in methods). */
  signInMethods?: string[];
  /** A password account: the only kind a reset link serves. */
  password: boolean;
  createdAt: string;
  lastSeenAt?: string;
  emailPending?: boolean;
  /** Further addresses, oldest first; an unconfirmed one counts for nothing. */
  emails?: Array<{ email: string; confirmed: boolean }>;
  /** Since when an administrator has had the account disabled. */
  disabledAt?: string;
  /** Created under ALDINE_SIGNUP=approval and not approved yet; disabledAt is
   *  set too, and Enable approves it. */
  awaitingApproval?: boolean;
  /** What the person wrote at sign-up under ALDINE_SIGNUP=approval: their own text. */
  signupNote?: string;
  /** On ALDINE_ADMIN_EMAILS with a confirmed address: the page cannot disable or delete it. */
  admin: boolean;
  projects: number;
  trashedProjects: number;
  /** Of `projects`, those anyone signed in who has the address can edit and no co-author would take over. Absent from older servers. */
  projectsByAddress?: number;
  compileSecondsThisMonth: number;
  /** What the account's projects occupy, trashed ones included, and its limit (0: none). Absent from older servers. */
  storageBytes?: number;
  storageLimitBytes?: number;
}
/** The signed-in person's metered resources. `storage.limitBytes` 0: no storage limit. */
export interface Usage {
  metering: boolean;
  month: string;
  seconds: number;
  quotaSeconds: number;
  storage?: { usedBytes: number; limitBytes: number };
}
/** `link` is the reset link to pass on (relative when the server has no public URL); `to` the address mailed instead. */
export interface AdminResetResult { sent: boolean; to?: string; link?: string }
export interface AdminDeleteResult { ok: true; transferred: number; trashed: number; sharesRemoved: number }

export interface BranchInfo { name: string; head: string; message: string; date: string }
/** `readOnly`: a showcase (ALDINE_PROTECTED_PROJECTS) that drops every edit; absent from older servers. */
export interface ProjectDetail extends ProjectSummary { branches: BranchInfo[]; readOnly?: boolean }
/** `mtime` (ms) changes whenever the file's bytes are replaced. */
export interface TreeEntry { path: string; type: 'file' | 'dir'; size?: number; mtime?: number; binary?: boolean;
  /** A text file in another encoding: it opens read-only, as the server stores no text over it. */
  notUtf8?: true }
/** `file`: the project file the row is about, as the compiler named it (an
 *  installed .sty keeps its absolute path); absent when TeX did not say.
 *  `stopped`: TeX gave up at this error, `no-pdf` when it said it made none. */
export interface CompileError { type: 'error' | 'warning' | 'typesetting'; line: number | null; message: string; file?: string; stopped?: 'here' | 'no-pdf';
  /** A warning the Problems list opens for; absent from older servers. */
  open?: true;
  /** What to do, read from the sources; it takes the place of the hint for the message (errorHints.ts). */
  hint?: string }
export interface CompileResult {
  ok: boolean;
  /** The document this run typeset; absent from older servers. */
  rootFile?: string;
  timedOut?: boolean;
  /** Someone stopped the run before it finished. */
  stopped?: boolean;
  pdf: string | null;
  pdfUrl: string | null;
  /** The last PDF, where the run has none (pdfUrl is null): what the editor shows then, marked as old. */
  earlierPdfUrl?: string;
  /** The run made no PDF and pdfUrl is that of an earlier one, unchanged. */
  pdfStale?: boolean;
  /** The run pdfUrl is of reported errors; null when that is not known, absent from older servers. */
  pdfErrors?: boolean | null;
  /** The run whose PDF pdfUrl serves; sent back with SyncTeX lookups. */
  compileId?: number;
  /** This run; never reused, so it orders runs. */
  runId?: number;
  synctex?: string | null;
  log: string;
  errors: CompileError[];
  durationMs: number;
  error?: string;
  /** Paths in the source count from the project's top folder, not from the main document's. */
  fromTop?: boolean;
  /** One engine pass without the bibliography step. */
  draft?: boolean;
  /** That draft left references or the bibliography behind the source. */
  needsFullRun?: boolean;
  /** The revision of the text the PDF holds, for live pages (live/); absent when the run made no PDF. */
  liveRev?: number;
}
/** The editor shows the last PDF, marked as old, where a run has none of its own. */
export const withShownPdf = (r: CompileResult): CompileResult => (r.pdfUrl || !r.earlierPdfUrl ? r : { ...r, pdfUrl: r.earlierPdfUrl });
export interface CompileStatus {
  /** A typeset for this branch is in flight on the server. */
  running: boolean;
  /** The branch's last completed run, or null (restart, or another node). */
  result: CompileResult | null;
  finishedAt: number | null;
  /** That run followed agent edits. */
  agent: boolean;
  /** A document it reads page and line numbers from has other ones since. */
  numbersOld?: boolean;
  /** The main document as of its last run. */
  mainDocument?: string;
  /** An accessible PDF of the branch is there to fetch. Said only to those who cannot have one made: guests, and everyone in a showcase. */
  accessibleMade?: true;
  /** Without a `result`: the PDF an earlier run left, which the server no longer remembers. */
  lastPdf?: Required<Pick<CompileResult, 'rootFile' | 'pdf' | 'pdfUrl' | 'pdfStale' | 'pdfErrors' | 'compileId'>>;
}
/** What to show of a branch that was just opened. A PDF without its run has no
 *  runId, so any run that is known replaces it, and no log or problems. */
export const lastShown = ({ result, lastPdf }: CompileStatus): CompileResult | null =>
  result ?? (lastPdf ? { ok: true, log: '', errors: [], durationMs: 0, ...lastPdf } : null);
/** `line`: a \linelabel, whose reference is a line number. */
export interface LabelEntry { label: string; file: string; line?: true }
export interface GitTag { name: string; hash: string; date: string }

export interface BibEntry { key: string; type: string; author?: string; authorLabel?: string; title?: string; year?: string; journal?: string; file: string }
/** One warning on a project memory file; `line` is 1-based. */
export interface MemoryWarning { path: string; line: number; message: string }
/** Check before submission (apps/server/src/presubmission.ts). */
export interface PresubmissionMark { action: 'checked' | 'dismissed'; person: string; date: string; reason: string }
export interface PresubmissionItem {
  id: string;
  section: 'references' | 'memory' | 'hidden' | 'pdf';
  kind: string;
  file: string;
  line: number;
  message: string;
  snippet?: string;
  refKey?: string;
  mark?: PresubmissionMark;
  markIgnored?: string;
  projectChanged?: true;
  /** Typeset PDF: page (1-based) and box in pt from the page's top left; file and line are SyncTeX's ('' and 0 without). */
  page?: number;
  box?: [number, number, number, number];
  noSource?: true;
  /** The id of the item in the other section on the same source line. */
  alsoFlagged?: string;
}
export type PdfCheckMode = 'auto' | 'on-demand' | 'off';
export interface PdfCheckView {
  mode: PdfCheckMode; serverMode: PdfCheckMode; projectMode: 'auto' | 'on-demand' | null;
  state: 'off' | 'no-pdf' | 'running' | 'checked' | 'partial' | 'not-checked' | 'failed';
  pdf: { path: string; sha256: string; bytes: number; typesetAt: string } | null;
  checked: {
    sha256: string; bytes: number; checkedAt: string; durationMs: number; pages: number | null; checkedPages: number; renderedPages: number;
    dpi: number; renderer: string | null; stopped: { reason: string; afterPage: number } | null; notes: string[]; notChecked?: string; truncated: boolean;
    complete: boolean; partial: Array<{ page?: number; reason: string }>; transient: boolean;
  } | null;
  earlierPdf: boolean;
  projectChanged: boolean;
  failure: { at: string; message: string } | null;
}
export interface PresubmissionView {
  branch: string;
  items: PresubmissionItem[];
  references: {
    enabled: boolean; consented: boolean; off: boolean; pending: number; running: boolean;
    ran: { at: string; by: string; message?: string; checked: number; ok: number; cannotCheck: number; notChecked: number; verified: number; changedSince: boolean } | null;
  };
  hidden: { scanned: number; skipped: Array<{ file: string; reason: string }>; truncated: boolean };
  /** Absent from servers before the typeset-PDF check. */
  pdf?: PdfCheckView;
  signOff: {
    latest: { venue: string; line: number; text: string; by: string; hash: string; at: string; since?: { commits: number; files: number } } | null;
    ignored: Array<{ venue: string; line: number; reason: string }>;
    removed: Array<{ venue: string; by: string; at: string; hash: string }>;
  };
  notChecked: string[];
}

export interface LogEntry {
  hash: string;
  date: string;
  message: string;
  author: string;
  /** 0 for the first commit, 2 for a merge. */
  parents?: number;
  /** The paths it changed (a merge's against its first parent), at most 20; `fileCount` is the full count. */
  files?: string[];
  fileCount?: number;
  /** On an agent commit, the person whose token it was made with. */
  onBehalfOf?: string;
  /** On an agent commit, the connected client that made it ("ChatGPT"). Absent
   *  on older commits and on ones made with a personal access token. */
  client?: string;
  /** Everyone else named on the commit (Co-authored-by), by name. */
  coAuthors?: string[];
}
/** Claude's commits on a branch past the caller's review mark. `commitCount`
 *  and `fileCount` are a floor when `truncated`; `commits` is capped. */
export interface AgentActivity {
  since: { head: string; at: string } | null;
  head: string;
  commits: Array<{ hash: string; date: string; message: string; files: string[]; onBehalfOf?: string; client?: string }>;
  commitCount: number;
  fileCount: number;
  /** Every path those commits touched, over the whole scan (an older server leaves it out). */
  paths?: string[];
  truncated: boolean;
  /** Who else changed files since the mark, by name (an older server leaves it out). */
  people?: string[];
  /** An agent session is live on the branch right now (server-side, so a fresh page knows before awareness syncs). */
  sessionActive: boolean;
}
/** What others changed since this person last looked (server since.ts). */
export interface SinceFile { path: string; from?: string; status: 'added' | 'modified' | 'deleted' | 'renamed'; people: string[]; assistants: string[]; more?: number; unnamed?: true; date?: string; mixed?: true; /** Written by Aldine itself. */ generated?: true }
export interface SinceComment { id: string; kind: 'comment' | 'reply' | 'question' | 'decision'; author: string; at: string; text: string; file?: string; branch: string }
/** `decisions`: threads that ask for one; `open` of them wait for an answer (an older server leaves it out). */
export interface CommentCounts { comments: number; decisions: number; open?: number }
export interface SinceVisit {
  first: boolean;
  since: string | null;
  asOf: string;
  state: 'ok' | 'rewritten' | 'gone';
  base: string;
  head: string;
  count: number;
  capped: boolean;
  people: string[];
  assistants: string[];
  /** Names beyond those listed, at least. */
  more?: number;
  /** Some of it names nobody. */
  unnamed?: true;
  /** All of it names nobody, and may be the person's own. */
  maybeYours?: true;
  files: SinceFile[];
  fileCount: number;
  comments: SinceComment[];
  commentCounts: CommentCounts;
}
export interface PluginManifest { id: string; name: string; description?: string; version: string; entry: string; icon?: string; enabled?: boolean }
/** Token metadata only — the `aldn_…` value itself is returned once, on create. */
export interface AccessToken {
  id: string;
  name: string;
  projectIds: string[] | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  /** Set when the token was minted through the OAuth Connect flow — the
   *  connector's display name; null for hand-made tokens. */
  clientName: string | null;
}
/** What the consent page shows about the app asking for access. */
export interface OAuthClientInfo {
  name: string;
  /** Where the client's identity comes from: the metadata document's host
   *  (CIMD) or the redirect host (dynamic registration). */
  host: string;
  redirectHost: string;
  /** Every registered redirect is a loopback address — the request could
   *  have been started by anything running on the user's machine. */
  loopbackOnly: boolean;
  kind: 'cimd' | 'dcr';
}
/** `mentions`: the accounts the text @mentions (Person ids). */
export interface CommentReply { author: string; authorId?: string; body: string; createdAt: string; mentions?: string[]; editedAt?: string; /** A decision's answer in words; the card shows the answer itself. */ answer?: true }
/** What a person decided; `at` names it when it is replaced. */
export interface DecisionAnswer { option?: number; text: string; reason?: string; by: string; byId?: string; at: string; record?: 'pending' | 'added' | 'failed' }
export interface DecisionDraft { question: string; why?: string; options: Array<{ label: string; consequence?: string }>; recommended?: number; waiting?: string[] }
/** A question a comment puts to the project's people (docs/AGENT_API.md, ask_decision). */
export interface Decision extends DecisionDraft { project?: true; assistant?: true; answer?: DecisionAnswer; earlier?: DecisionAnswer[] }
export interface DecisionChoice { option?: number; text?: string; reason?: string; replaces?: string }
/** Someone a comment can @mention or be assigned to: an account that can open the project. */
export interface Person { id: string; name: string; /** Set for someone who can open the project but not change its files. */ canEdit?: false }
export interface Assignee { id: string; name: string; at: string; by?: string }
/** An open thread that waits on the signed-in account (Home's For you); decisions come first. */
export interface ForMeRow {
  project: { id: string; name: string };
  reason: 'decision' | 'assigned' | 'mentioned';
  at: string;
  /** Who wrote the mention, for the reason 'mentioned'. */
  mentionedBy?: string;
  decision?: { question: string; waiting: string[] };
  /** `excerpt`: the quote as it reads outside the editor. */
  comment: { id: string; branch: string; file: string; quote: string; excerpt: string; body: string; author: string; createdAt: string; assignee?: Assignee };
}
export interface Tracked { kind: 'insert' | 'delete' | 'replace'; undone?: true }
export interface Comment {
  id: string;
  branch: string;
  file: string;
  anchor: Anchor;
  /** Where its text was when the list was read; `lost` when no place can be named (util/anchors). */
  at?: { from: number; to: number; line: number };
  lost?: 'gone' | 'unclear';
  /** `at` is only the likely place: a comment from an older version whose text has moved. */
  guess?: true;
  /** Words of its text were changed since; `at` is where that text is now. */
  changed?: true;
  /** The text it was made on, once somebody attached it to other words. */
  madeOn?: string;
  author: string;
  /** The account that wrote it; absent without accounts. */
  authorId?: string;
  body: string;
  suggestion?: string;
  /** A change that is in the text already; `suggestion` takes it back. */
  tracked?: Tracked;
  resolved: boolean;
  createdAt: string;
  replies: CommentReply[];
  mentions?: string[];
  assignee?: Assignee;
  /** An open decision given to someone who cannot take it: it waits on everyone who can. */
  assigneeCannotDecide?: true;
  /** A decision is listed on every branch of the project; `branch` is the one it was asked on. */
  decision?: Decision;
  editedAt?: string;
}

/** What the Search panel asks for; the toggles go along with every replace too. */
export interface SearchQuery { q: string; caseSensitive: boolean; wholeWord: boolean; regex: boolean }
/** Offsets are UTF-16 units into the file's text when the search ran (the
 *  live document for an open file); `preview.start..end` highlights it in
 *  `preview.text`, an excerpt of its line. */
export interface SearchMatch {
  from: number;
  to: number;
  line: number;
  column: number;
  text: string;
  preview: { text: string; start: number; end: number };
}
export interface SearchFile { path: string; open: boolean; matches: SearchMatch[] }
export interface SearchResult {
  files: SearchFile[];
  total: number;
  /** The search stopped at 2,000 matches, or at 8 MB of text. */
  truncated: null | 'matches' | 'bytes';
  /** `largeCount` files over 1 MB, the first 20 named in `large`; `longMatches`: matches over 1,000 characters, not shown. */
  skipped: { large: string[]; largeCount: number; longMatches: number };
}
/** The one match a Replace (one) means: its text and preview as the search
 *  showed them, its place among its file's matches of the same text, and how
 *  many of those had the same preview (itself included). Offsets are not
 *  sent: an edit above it moves them onto another occurrence. */
export interface ReplaceTarget {
  path: string;
  text: string;
  preview: SearchMatch['preview'];
  ordinal: number;
  count: number;
  alike: number;
}
/** `skipped`: matches a collaborator changed while the replace ran, left as they are. */
export interface ReplaceResult {
  replaced: number;
  skipped: number;
  files: Array<{ path: string; replaced: number; skipped: number }>;
  /** Short hash of the one commit; null when nothing changed or the project commits by hand. */
  commit: string | null;
  /** The edits wait in History for a commit (manual commits). */
  pending: boolean;
  /** With manual commits: what undoes it through api.undoEdit, null when nothing was kept. */
  undo?: string | null;
}

/** Carries the HTTP status so callers can tell a body-limit 413 (proxy or
 *  framework, no JSON `error` text worth quoting) from a route's own message. */
/** `retryAfter`: seconds from a 429's Retry-After header, when it sent one. */
/** `code` names a refusal a client handles apart from the rest
 *  (`awaiting-approval`: the account waits for an administrator). */
/** `body`: the rest of the JSON answer, for refusals that carry more than a sentence (a link, a number). */
/** What deleting the signed-in account involves (GET /api/account/deletion).
 *  `confirm`: typed to confirm; `refused`: why it cannot, or null; `reauth`:
 *  nothing more (a recent sign-in), the password, or signing in again;
 *  `projects`: the ones it owns, trashed ones included, with how many other
 *  people are in each and the co-author it goes on with (`goesTo`; null:
 *  deleted), and whether it is deleted although anyone who has its address can
 *  edit it (`byAddress`); `plan` names that outcome and goes back with the deletion. */
export interface AccountDeletion {
  confirm: string;
  refused: string | null;
  reauth: 'none' | 'password' | 'sign-in';
  projects: Array<{ id: string; name: string; trashed: boolean; others: number; goesTo: { name: string } | null; byAddress: boolean }>;
  plan: string;
}

/** Where a file is now: its new path, or null when it was deleted (`known`)
 *  or when the server cannot tell, as after a rename in a git pull. */
export interface Whereabouts {
  known: boolean;
  now: string | null;
  /** Who renamed or deleted it. */
  by?: string;
  /** That was this account. */
  mine?: true;
  /** Through an access token. */
  token?: true;
}

/** A place a revert left as it is (server gitops.ts LeftPlace). `text` stands there now; `back` was not put back. */
export interface LeftPlace {
  file: string;
  line: number;
  text: string;
  back: string;
  /** `text` or `back` goes on past what is shown. */
  cut?: { text?: true; back?: true };
  /** The project has no such file: it was deleted and is not put back. */
  missing?: true;
  why: 'edited' | 'near' | 'together' | 'needed' | 'moved' | 'not-back' | 'file-changed' | 'file-gone' | 'file-taken' | 'file-moved';
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly retryAfter?: number, public readonly code?: string, public readonly body?: Record<string, unknown>) { super(message); }
}

/** OAuth routes answer in RFC 6749 shape (`error` is a code such as
 *  `invalid_client`, `error_description` the sentence); the description is
 *  the message and the code stays available for branching. */
export class OAuthApiError extends ApiError {
  constructor(message: string, status: number, public readonly code: string) { super(message, status); }
}

async function oauthReq<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
    ...init,
  });
  if (!res.ok) {
    let code = `http_${res.status}`;
    let msg = `HTTP ${res.status}`;
    try {
      const body = (await res.json()) as { error?: string; error_description?: string };
      if (body.error_description) { msg = body.error_description; code = body.error || code; }
      else if (body.error) msg = body.error;
    } catch { /* keep */ }
    throw new OAuthApiError(msg, res.status, code);
  }
  return res.json() as Promise<T>;
}

/** The host refused the stored token (expired or revoked): the dialogs show
 *  the connect form again instead of a generic error. */
export class RemoteTokenError extends ApiError {
  constructor(message: string, public readonly provider: RemoteProviderId) { super(message, 401); }
}

const signedOutListeners = new Set<() => void>();
/** `fn` runs whenever the server answers a request as if nobody were signed
 *  in: the session ended while a page that needs it was open. */
export function onSignedOut(fn: () => void): () => void {
  signedOutListeners.add(fn);
  return () => { signedOutListeners.delete(fn); };
}

/** A run of the experimental runner (docs/RUNNER.md), as its server keeps it. */
export interface RunnerJob {
  id: string;
  command: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  branch: string;
  position?: number;
  /** Server time the command started; with timeoutS, the panel's "of at most". */
  startedAt?: number;
  timeoutS: number;
  stopped?: boolean;
  error?: string;
  result?: {
    exitCode: number | null;
    signal: string | null;
    timedOut: boolean;
    durationMs: number;
    log: string;
    written: string[];
    skipped: Array<{ path: string; reason: string }>;
    deleted: number;
  };
}

/** What POST /submission answers: where the cleaned ZIP is and what went into it (server submission.ts). */
/** An export for submission as the server reports it: running, then done (with the ZIP's link and what went into it) or failed. */
export interface SubmissionJob {
  job: string;
  state: 'running' | 'done' | 'failed';
  step: string;
  elapsedMs: number;
  error?: string;
}

/** With which engines the server can make an accessible PDF. */
export interface AccessibleEngines { pdf: boolean; lualatex: boolean; xelatex: boolean }
export interface AccessiblePlace { file: string | null; line: number | null; page: number | null }
/** A figure without a description. */
export interface OpenFigure extends AccessiblePlace {
  kind: 'includegraphics' | 'drawing' | 'other';
  /** The argument of \includegraphics as written. */
  graphic: string | null;
  label: string | null;
  caption: string | null;
  part: number;
  parts: number;
  /** Which picture of its line in the source, from 1. */
  nth: number;
  /** That line as it was typeset. */
  source: string | null;
  /** Which of the lines that read the same it is. */
  twin?: { nth: number; of: number } | null;
  /** The author's command that makes the same drawing at each of `times` places; the place is its definition. */
  command?: string | null;
  times?: number;
  /** Some of them stand in formulas, where a sign is no decoration. */
  inFormula?: boolean;
  /** The number of its FigureGroup. */
  group?: number | null;
}
/** Several pictures of one figure without a description: one for all of them will do, above the line where the figure begins. */
export interface FigureGroup extends AccessiblePlace {
  group: number;
  label: string | null;
  caption: string | null;
  parts: number;
  source: string | null;
  twin?: OpenFigure['twin'];
}
/** A line about a table, as it was typeset (server accessible.ts). */
export interface TableLine { file: string; line: number; source: string | null; twin?: OpenFigure['twin'] }
/** Something a formula or a table alone does not tell, and its author can (server accessible.ts). */
export interface OpenQuestion extends AccessiblePlace {
  kind: 'script' | 'sign' | 'name' | 'table';
  notation: string;
  /** As typed in the source, to the letter; '' for a table. */
  tex: string;
  /** `answer` goes into the source, `told` is how it would be read. */
  options: Array<{ answer: string; told: string }>;
  /** How it is read now; '' when unknown. */
  now: string;
  times: number;
  /** What the source said already when the PDF was made; null: the question is open. */
  answer: string | null;
  /** The comment line of that answer, `tex` as typed there, '' for a table; null when open or not known. Absent from older servers. */
  said?: { file: string; line: number; tex: string; also?: TableLine[] } | null;
  /** The other tables one answer stands for; `said.also`: their comment lines. Absent for other kinds, and from older compilers. */
  also?: TableLine[];
  source: string | null;
  twin?: OpenFigure['twin'];
}
/** A table as the PDF tells it, by its first rows (server accessible.ts). */
export interface AccessibleTable extends AccessiblePlace {
  /** How its caption begins, or "Table on page 4". */
  name: string;
  /** At most 8 rows of 12 columns; '' an empty cell, null a place another cell covers. */
  cells: Array<Array<string | null>>;
  /** The cells over more than one place, [row, column, rows, columns], counted from 1. Absent from older compilers. */
  spans?: Array<[number, number, number, number]>;
  /** How many it has in all. */
  rows: number;
  columns: number;
  /** From 1. `rows`: how many at the top name the columns, or which; `columns`: those that name the rows. */
  head: { rows: number | number[]; columns: number[] };
  /** A comment of the author decides it. */
  said: boolean;
  /** That comment; null or absent without one or when not known. */
  saidAt?: TableLine | null;
  /** The same for tables built alike; '' when not known. */
  build: string;
  source: string | null;
  twin?: OpenFigure['twin'];
}
/** What the server's readReport makes of the compiler's report (server accessible.ts). */
export interface AccessibleReport {
  passed: boolean;
  title: { text: string; from: string } | null;
  language: { tag: string; from: string } | null;
  pages: { total: number; equal: number; standIn: number[]; different: number[] };
  figures: OpenFigure[];
  groups?: FigureGroup[];
  described: number;
  decorative: number;
  /** Small pictures that say what they are without a description. */
  named: Array<{ text: string; times: number }>;
  fonts: Array<{ name: string; standIn: string | null; pages: number[]; graphic: string | null }>;
  symbols: Array<AccessiblePlace & { font: string }>;
  untagged: Array<{ page: number | null; text: string }>;
  /** `mend`: what to do about it; `open`: whether something is left to do; `places`: all of them, when there is more than one. */
  notes: Array<AccessiblePlace & { kind: string; text: string; mend: string; open: boolean; places: AccessiblePlace[] }>;
  /** Options that would stop this paper from typesetting. */
  avoid: Array<'graphicx' | 'tikz'>;
  /** Why there is no web page; null when there is one, or the server makes none. */
  webError: 'limit' | 'failed' | null;
  /** Questions to its authors: the open ones, the most important first, then those with an answer; `more`: how many open ones are not listed. Absent from older servers. */
  open?: { ask: OpenQuestion[]; more: number };
  /** Every table, in reading order. Absent from older compilers. */
  tables?: AccessibleTable[];
  /** How many more there are. */
  tablesMore?: number;
}
/** An accessible PDF being made: in line or running, then done (`url` null when its pages did not look the same) or failed. */
export interface AccessiblePdfJob {
  job: string;
  state: 'running' | 'done' | 'failed';
  /** Still in line: it has not begun. */
  waiting?: boolean;
  step: string;
  elapsedMs: number;
  url?: string | null;
  /** The same paper as one HTML file; null without one. */
  web?: string | null;
  report?: AccessibleReport;
  /** done: the project has changed since the PDF was made. */
  older?: boolean;
  error?: string;
}

export type ChangesAdded = 'underline' | 'bold';
export type ChangesDeleted = 'struck' | 'hidden';
/** A PDF of the changes since a version (server changes.ts): running, then done (with its link) or failed. */
export interface ChangesJob {
  job: string;
  state: 'running' | 'done' | 'failed';
  step: string;
  elapsedMs: number;
  url?: string;
  /** done: TeX's first error, when the marked-up version typeset with one. */
  typesetError?: string | null;
  /** done: places whose changes the PDF does not mark, because the source does not say what is printed there. Absent from older servers. */
  unmarked?: Array<SourcePlace & { version: 'now' | 'earlier' }>;
  /** done: text the earlier version did not print, of which words are marked as deleted all the same. */
  maybeNotes?: Array<{ file: string; line: number }>;
  /** done: whether the PDF has words that neither version's own PDF has. `why`: which of the PDFs there is none of, or that a text could not be read. */
  check?:
    | { state: 'clean' }
    | { state: 'unknown-words'; pages: Array<{ page: number; words: string[]; more: number }> }
    | { state: 'not-made'; why: 'earlier' | 'current' | 'text' };
  error?: string;
}

export interface SourcePlace { file: string; line: number; command: string }

export interface SubmissionExport extends SubmissionJob {
  state: 'done';
  url: string;
  files: string[];
  omitted: string[];
  uncleaned: string[];
  imagesTooLarge: string[];
  comments: number;
  blocks: number;
  notes: number;
  /** Absent from older servers. */
  notesLeft?: SourcePlace[];
  /** Text taken out because the PDF is the same without it, and text still in the ZIP that the PDF may not show. */
  unprinted?: SourcePlace[];
  maybeUnprinted?: SourcePlace[];
  /** Text files too large to be looked at, in the ZIP as they were. */
  tooLarge?: string[];
  imagesStripped: number;
  imagesShrunk: number;
  bbl: string | null;
  pagesBefore: number | null;
  pagesAfter: number | null;
  /** Only when asked for a ZIP without folders. Not made: the ZIP has the project's folders. */
  flat?: { made: boolean; renamed: Array<{ from: string; to: string }>; reason?: string; places?: Array<SourcePlace & { path: string }>; mentions?: Array<SourcePlace & { path: string }> };
}

/** Undo waits for the answer to an Accept no longer than this. */
const ACCEPT_WAIT_MS = 15_000;

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(withBase(url), {
      headers: init?.body && !(init.body instanceof FormData) ? { 'content-type': 'application/json' } : undefined,
      ...init,
    });
  } catch {
    // A rejected fetch means the server was never reached: the browser's own
    // wording ("Failed to fetch") names no remedy, so say what happened and
    // what to try. Status 0 is "no HTTP answer", as the XHR upload paths use.
    throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let code: string | undefined;
    let reason: unknown;
    let body: Record<string, unknown> | undefined;
    try {
      body = (await res.json()) as { error?: string; code?: unknown; reason?: unknown };
      msg = (typeof body.error === 'string' && body.error) || msg;
      if (typeof body.code === 'string') code = body.code;
      reason = body.reason;
    } catch { /* keep */ }
    // A gateway answering 502/503/504 with an HTML page carries no JSON
    // `error`: name the outage instead of the bare status. A JSON error
    // from the server itself still wins.
    if ((res.status === 502 || res.status === 503 || res.status === 504) && msg === `HTTP ${res.status}`) {
      msg = 'The server is not responding.';
    }
    // The sign-in routes answer 401 for a wrong password, and a git host's
    // refused token comes back as 401 too: neither is about this session.
    if (res.status === 401 && !url.startsWith('/api/auth/') && code !== TOKEN_REJECTED && reason !== TOKEN_REJECTED) {
      for (const fn of signedOutListeners) fn();
    }
    const retryAfter = Number(res.headers.get('retry-after'));
    throw new ApiError(msg, res.status, retryAfter > 0 ? retryAfter : undefined, code, body);
  }
  return res.json() as Promise<T>;
}

export type TemplateCategory = 'Journals' | 'Conferences' | 'Theses' | 'Slides' | 'General';
export interface TemplateInfo {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  category?: TemplateCategory;
  documentClass?: string;
  license?: string;
  licenseUrl?: string;
  /** Upstream the template's files were taken from (`source` in template.json). */
  origin?: { url: string; version?: string };
  /** Which listing the template comes from; `label` is the repository label for `repo`. */
  source?: { kind: 'builtin' | 'repo' | 'venue' | 'kit'; label?: string; /** A repository only this account added (Account settings). */ personal?: true };
  /** Fetched-kit venues: where the official kit is downloaded from at create time. */
  kit?: { host: string; url: string; homepage?: string; termsUrl?: string; manual?: boolean };
  /** Page 1 of the template, typeset once per version by the server. Absent until rendered, and for venues. */
  preview?: { w: number; h: number; v: string };
}

/** One configured template repository (TEMPLATE_REPOS). `ok: false` with
 *  `available: true` is stale: the previous checkout is still listed. */
export interface TemplateRepoState {
  id: string;
  label: string;
  ok: boolean;
  available: boolean;
  head?: string;
  syncedAt?: string;
  error?: string;
  /** One of this account's personal repositories. */
  personal?: true;
}

/** A template repository this account added in Account settings. `id` is
 *  the account's own; template ids use `repoId`. */
export interface PersonalTemplateRepo {
  id: string;
  repoId: string;
  label: string;
  url: string;
  ref: string;
  path: string;
  ok: boolean;
  available: boolean;
  syncedAt?: string;
  error?: string;
  templates: number;
}

/** How the venue kit went while the project was being created. */
export interface VenueKitStatus {
  id: string;
  name: string;
  host: string;
  url: string;
  homepage: string;
  ok: boolean;
  reason?: string;
}

/** POST /api/projects: a fetched-venue project also reports its kit.
 *  `remoteError` is set when GitLab provisioning was on but failed; the
 *  project was still created (see `remotePending`). */
export interface CreatedProject extends ProjectSummary {
  venueKit?: VenueKitStatus;
  remoteError?: string;
}

/** What /api/projects/import decided while placing the archive. */
export interface ImportedProject extends ProjectSummary {
  import: { engine: string; engineReason: string | null; transcoded: string[] };
  remoteError?: string;
}
export interface CompilerInfo { ok: boolean; texlive: { release: string; scheme: string } }

export const api = {
  listProjects: () => req<ProjectSummary[]>('/api/projects'),
  /** `namespace` is the GitLab group to provision into; only meaningful when
   *  the server has provisioning configured (it ignores it otherwise). */
  createProject: (name: string, files?: Record<string, string>, template?: string, namespace?: string) =>
    req<CreatedProject>('/api/projects', { method: 'POST', body: JSON.stringify({ name, files, template, namespace }) }),
  templates: () => req<TemplateInfo[]>('/api/templates'),
  templateRepos: () => req<{ repos: TemplateRepoState[] }>('/api/templates/repos'),
  /** The image for a template's `preview`; with `v` in it the browser keeps it for good. */
  templatePreviewUrl: (id: string, v: string) => withBase(`/api/templates/preview?id=${encodeURIComponent(id)}&v=${encodeURIComponent(v)}`),
  refreshTemplateRepos: () => req<{ repos: TemplateRepoState[] }>('/api/templates/repos/refresh', { method: 'POST' }),
  personalTemplateRepos: () => req<{ max: number; repos: PersonalTemplateRepo[] }>('/api/templates/personal'),
  addPersonalTemplateRepo: (body: { label?: string; url: string; ref?: string; path?: string }) =>
    req<{ repo: PersonalTemplateRepo }>('/api/templates/personal', { method: 'POST', body: JSON.stringify(body) }),
  removePersonalTemplateRepo: (id: string) => req<{ ok: true }>(`/api/templates/personal/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** Multipart so the browser streams the File itself; the JSON + base64
   *  shape stays on the server for API clients. */
  /** Direct link (not a fetch): the browser saves the branch's source as a ZIP. */
  archiveUrl: (id: string, branch: string) => withBase(`/api/projects/${id}/archive?branch=${encodeURIComponent(branch)}`),
  /** Typesets a cleaned copy of the branch for a journal or arXiv; the answer links its ZIP. */
  startSubmission: (id: string, branch: string, shrinkImages: boolean, flat: boolean) =>
    req<SubmissionJob | SubmissionExport>(`/api/projects/${id}/submission`, { method: 'POST', body: JSON.stringify({ branch, shrinkImages, flat }) }),
  submissionStatus: (id: string, job: string) =>
    req<SubmissionJob | SubmissionExport>(`/api/projects/${id}/submission/${encodeURIComponent(job)}`),
  /** Typesets the branch with what changed since `since` marked (latexdiff); the answer links the PDF. */
  startChangesPdf: (id: string, branch: string, since: string, added: ChangesAdded, deleted: ChangesDeleted) =>
    req<ChangesJob>(`/api/projects/${id}/changes-pdf`, { method: 'POST', body: JSON.stringify({ branch, since, added, deleted }) }),
  changesPdfStatus: (id: string, job: string) =>
    req<ChangesJob>(`/api/projects/${id}/changes-pdf/${encodeURIComponent(job)}`),
  /** Has an accessible PDF made of a copy of the branch; the answer links it and says what is still open. `asker`: a name for whoever follows it, so that leaving gives up only their place. */
  startAccessiblePdf: (id: string, branch: string, asker: string) =>
    req<AccessiblePdfJob>(`/api/projects/${id}/accessible`, { method: 'POST', body: JSON.stringify({ branch, asker }) }),
  accessiblePdfStatus: (id: string, job: string, asker?: string) =>
    req<AccessiblePdfJob>(`/api/projects/${id}/accessible/${encodeURIComponent(job)}${asker ? `?asker=${asker}` : ''}`),
  /** Gives up its place in line; one that has begun goes on. Sent even while the page closes. */
  leaveAccessiblePdf: (id: string, job: string, asker: string) =>
    req<{ ok: boolean }>(`/api/projects/${id}/accessible/${encodeURIComponent(job)}/leave`, { method: 'POST', body: JSON.stringify({ asker }), keepalive: true }),
  /** The one made last on the branch, by anyone; url null when there is none. */
  latestAccessiblePdf: (id: string, branch: string) =>
    req<{ url: string | null; web?: string | null; madeAt?: number; older?: boolean }>(`/api/projects/${id}/accessible?branch=${encodeURIComponent(branch)}`),
  importZip: (name: string, zip: File, namespace?: string) => {
    const form = new FormData();
    form.append('name', name);
    if (namespace) form.append('namespace', namespace);
    form.append('zip', zip, zip.name);
    return req<ImportedProject>('/api/projects/import', { method: 'POST', body: form });
  },
  /** importZip with upload progress (0..1, or null while the size is unknown)
   *  and a way to stop it: aborting rejects with an AbortError. */
  importZipWithProgress: (name: string, zip: File, opts: { namespace?: string; signal?: AbortSignal; onProgress?(fraction: number | null): void } = {}) =>
    new Promise<ImportedProject>((resolve, reject) => {
      const form = new FormData();
      form.append('name', name);
      if (opts.namespace) form.append('namespace', opts.namespace);
      form.append('zip', zip, zip.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', withBase('/api/projects/import'));
      xhr.responseType = 'text';
      xhr.upload.onprogress = (e) => opts.onProgress?.(e.lengthComputable ? e.loaded / e.total : null);
      xhr.onload = () => {
        let body: any = null;
        try { body = JSON.parse(xhr.responseText); } catch { /* not JSON: a proxy's page */ }
        if (xhr.status >= 200 && xhr.status < 300 && body) resolve(body as ImportedProject);
        else reject(new ApiError(body?.error || `HTTP ${xhr.status}`, xhr.status));
      };
      xhr.onerror = () => reject(new ApiError('The server could not be reached', 0));
      xhr.onabort = () => reject(new DOMException('Import cancelled', 'AbortError'));
      if (opts.signal?.aborted) { reject(new DOMException('Import cancelled', 'AbortError')); return; }
      opts.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
      xhr.send(form);
    }),
  /** Direct link to the last PDF typeset on `branch`. */
  pdfUrl: (id: string, branch: string, outputPath: string) =>
    withBase(`/api/projects/${id}/output?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(outputPath)}`),
  compilerInfo: () => req<CompilerInfo>('/api/compiler'),
  getProject: (id: string) => req<ProjectDetail>(`/api/projects/${id}`),
  patchProject: (id: string, patch: Partial<Pick<ProjectSummary, 'name' | 'rootFile' | 'engine' | 'stopOnFirstError' | 'manualCommits' | 'agentSync' | 'agentAccept'>> & { pdfCheck?: 'auto' | 'on-demand' | null }) =>
    req<ProjectSummary>(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  /** `purgeAt`: when a project moved to the trash stops being restorable (not sent for a permanent delete).
   *  `remoteError`: the GitLab repository Aldine created could not be deleted; `remoteScheduledFor`: GitLab
   *  holds it until then. */
  deleteProject: (id: string, permanent = false) => req<{ ok: boolean; purgeAt?: string; remoteError?: string; remoteScheduledFor?: string }>(`/api/projects/${id}${permanent ? '?permanent=1' : ''}`, { method: 'DELETE' }),
  restoreProject: (id: string) => req<{ ok: boolean }>(`/api/projects/${id}/restore`, { method: 'POST' }),
  claimProject: (id: string) => req<ProjectSummary>(`/api/projects/${id}/claim`, { method: 'POST' }),
  listTrash: () => req<TrashedProject[]>('/api/projects/trash'),
  /** The caller's archived rows: projects they own and archived, and shared ones they removed from their list. */
  listArchived: () => req<ProjectSummary[]>('/api/projects?archived=1'),
  /** Tell the server this project is open on `branch` (on open and on each
   *  branch switch). Lists a link-shared project for the caller and undoes an
   *  earlier removeFromList. */
  markOpened: (id: string, branch: string) =>
    req<{ ok: boolean; opened: { at: string; branch: string } }>(`/api/projects/${id}/opened`, { method: 'POST', body: JSON.stringify({ branch }) }),
  /** "Remove from my list" (a member keeps access), or "Archive" for the owner: off the caller's list only. */
  removeFromList: (id: string) => req<{ ok: boolean }>(`/api/projects/${id}/listing`, { method: 'DELETE' }),
  /** Undoes removeFromList without counting as an open; `opened` is the row as it was. */
  restoreListing: (id: string, opened: { at: string; branch: string } | null | undefined) =>
    req<{ ok: boolean }>(`/api/projects/${id}/listing`, { method: 'PUT', body: JSON.stringify({ opened: opened ?? null }) }),
  /** The caller's own tags on a project of their list; answers what was stored after the server cleaned them. */
  setProjectTags: (id: string, tags: string[]) =>
    req<{ tags: string[] }>(`/api/projects/${id}/tags`, { method: 'PUT', body: JSON.stringify({ tags }) }),
  /** Renames one of the caller's tags on all their projects; an empty `to` removes it from them all. */
  renameProjectTag: (from: string, to: string) =>
    req<{ ok: boolean; changed: number }>('/api/project-tags/rename', { method: 'POST', body: JSON.stringify({ from, to }) }),
  /** Duplicate: the caller owns the copy of the source's main branch files. Name defaults to "<name> copy". */
  copyProject: (id: string, name?: string) =>
    req<CreatedProject>(`/api/projects/${id}/copy`, { method: 'POST', body: JSON.stringify(name === undefined ? {} : { name }) }),
  /** The image for a row's `thumb`; with `v` in it the browser keeps it for good. */
  thumbnailUrl: (id: string, thumb: ProjectThumb) =>
    withBase(`/api/projects/${id}/thumbnail?branch=${encodeURIComponent(thumb.branch)}&v=${encodeURIComponent(thumb.v)}`),

  /** `names`: also while the server cannot save; the open files' latest text may be missing on its disk. */
  listFiles: (id: string, branch: string, opts: { names?: boolean } = {}) =>
    req<{ files: TreeEntry[] }>(`/api/projects/${id}/files?branch=${encodeURIComponent(branch)}${opts.names ? '&names=1' : ''}`).then((r) => r.files),
  // GET /file answers with `x-aldine-content-version` (the branch version —
  // pass it back as `baseVersion`) and `x-aldine-file-version` (when this
  // file last changed). PUT with `baseVersion` is refused with
  // `409 { error: 'version_conflict', currentVersion, fileVersion }` only when
  // THIS file changed after that version, or when the version is newer than
  // the branch knows; writes to other files never conflict.
  /** The file's bytes for an <img>, pdf.js or a download link. `v` (the
   *  listing's mtime) makes a replaced file a new URL: an <img> otherwise
   *  keeps showing the bytes it loaded first. */
  fileUrl: (id: string, branch: string, path: string, v?: number) =>
    withBase(`/api/projects/${id}/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}${v != null ? `&v=${v}` : ''}`),
  readFile: async (id: string, branch: string, path: string) => {
    const res = await fetch(withBase(`/api/projects/${id}/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}`));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  },
  /** `ignored` (here, in createFile and renameFile): new files a .gitignore keeps out of git. */
  writeFile: (id: string, branch: string, path: string, content: string, encoding: 'utf8' | 'base64' = 'utf8', opts: { createOnly?: boolean; baseVersion?: number } = {}) =>
    req<{ ok: boolean; ignored?: string[] }>(`/api/projects/${id}/file`, { method: 'PUT', body: JSON.stringify({ branch, path, content, encoding, ...(opts.createOnly ? { createOnly: true } : {}), ...(opts.baseVersion !== undefined ? { baseVersion: opts.baseVersion } : {}) }) }),
  /** writeFile of base64 content with upload progress: the bytes of the
   *  request sent so far, of how many. */
  writeFileWithProgress: (id: string, branch: string, path: string, base64: string, opts: { createOnly?: boolean; onProgress?(sent: number, total: number): void } = {}) =>
    new Promise<{ ok: boolean; ignored?: string[] }>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', withBase(`/api/projects/${id}/file`));
      xhr.setRequestHeader('content-type', 'application/json');
      xhr.responseType = 'text';
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) opts.onProgress?.(e.loaded, e.total); };
      xhr.onload = () => {
        let body: any = null;
        try { body = JSON.parse(xhr.responseText); } catch { /* not JSON: a proxy's page */ }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body ?? { ok: true });
        else reject(new ApiError(body?.error || `HTTP ${xhr.status}`, xhr.status, undefined, typeof body?.code === 'string' ? body.code : undefined));
      };
      xhr.onerror = () => reject(new ApiError('The server could not be reached', 0));
      xhr.send(JSON.stringify({ branch, path, content: base64, encoding: 'base64', ...(opts.createOnly ? { createOnly: true } : {}) }));
    }),
  createFile: (id: string, branch: string, path: string) =>
    req<{ ok: boolean; ignored?: string[] }>(`/api/projects/${id}/file`, { method: 'PUT', body: JSON.stringify({ branch, path, content: '', createOnly: true }) }),
  /** `commit`: the deletion's own commit, whose revert undoes it; `pending`: it waits for a hand-made commit.
   *  `undoable`: refuse (ApiError code `no-undo`, nothing deleted) unless the deletion can be undone;
   *  'saved': only while the server cannot save. The error's `reason` is then `unsaved` when
   *  edits to what is deleted are not saved, `disk` when only other files' are. */
  deleteFile: (id: string, branch: string, path: string, author?: string, opts: { undoable?: boolean | 'saved' } = {}) =>
    req<{ ok: boolean; newRoot?: string; commit?: string | null; pending?: boolean; undo?: string | null }>(`/api/projects/${id}/file?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}${author ? `&author=${encodeURIComponent(author)}` : ''}${opts.undoable ? `&undoable=${opts.undoable === 'saved' ? 'saved' : '1'}` : ''}`, { method: 'DELETE' }),
  renameFile: (id: string, branch: string, from: string, to: string, author?: string) =>
    req<{ ok: boolean; ignored?: string[] }>(`/api/projects/${id}/file/rename`, { method: 'POST', body: JSON.stringify({ branch, from, to, ...(author ? { author } : {}) }) }),
  /** What became of a file that is no longer listed; see editor/movedFiles. */
  fileMoved: (id: string, branch: string, path: string, clients: number[]) =>
    req<Whereabouts>(`/api/projects/${id}/file/moved?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}${clients.length ? `&doc=${clients.join(',')}` : ''}`),

  /** `clean`: delete the generated build files first and typeset from nothing (Typeset from scratch). */
  /** `rootFile`: a document to typeset instead of the main one. */
  compile: (id: string, branch: string, reason?: 'agent', mode?: 'draft', clean?: boolean, rootFile?: string | null) =>
    req<CompileResult>(`/api/projects/${id}/compile`, { method: 'POST', body: JSON.stringify({ branch, ...(reason ? { reason } : {}), ...(mode ? { mode } : {}), ...(clean ? { clean: true } : {}), ...(rootFile ? { rootFile } : {}) }) }).then(withShownPdf),
  compileStatus: (id: string, branch: string, rootFile?: string | null) =>
    req<CompileStatus>(`/api/projects/${id}/compile-status?branch=${encodeURIComponent(branch)}${rootFile ? `&rootFile=${encodeURIComponent(rootFile)}` : ''}`)
      .then((s) => (s.result ? { ...s, result: withShownPdf(s.result) } : s)),
  stopCompile: (id: string, branch: string) =>
    req<{ ok: true }>(`/api/projects/${id}/compile/stop`, { method: 'POST', body: JSON.stringify({ branch }) }),
  /** The text as the server's latexindent indents it; the error names the cause when it cannot. */
  formatDocument: (id: string, branch: string, path: string, text: string, indent: string) =>
    req<{ ok: true; text: string }>(`/api/projects/${id}/format`, { method: 'POST', body: JSON.stringify({ branch, path, text, indent }) }),
  synctex: (id: string, branch: string, payload: Record<string, unknown>) =>
    req<{ ok: boolean; records: Array<Record<string, number | string>> }>(`/api/projects/${id}/synctex`, { method: 'POST', body: JSON.stringify({ branch, ...payload }) }),
  bib: (id: string, branch: string) => req<BibEntry[]>(`/api/projects/${id}/bib?branch=${encodeURIComponent(branch)}`),
  wordcount: (id: string, branch: string) =>
    req<{ rootFile: string; total: number; files: Record<string, number> }>(`/api/projects/${id}/wordcount?branch=${encodeURIComponent(branch)}`),
  labels: (id: string, branch: string) => req<LabelEntry[]>(`/api/projects/${id}/labels?branch=${encodeURIComponent(branch)}`),

  branches: (id: string) => req<BranchInfo[]>(`/api/projects/${id}/branches`),
  /** `checkpoint`: the message for the edits still waiting on `from` (manual commits). */
  createBranch: (id: string, name: string, from: string, checkpoint?: { message: string; author?: string }) =>
    req<{ ok: boolean }>(`/api/projects/${id}/branches`, { method: 'POST', body: JSON.stringify({ name, from, ...(checkpoint ? { checkpoint: checkpoint.message, author: checkpoint.author } : {}) }) }),
  deleteBranch: (id: string, name: string) =>
    req<{ ok: boolean }>(`/api/projects/${id}/branches?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  unmergedCommits: (id: string, name: string) =>
    req<{ count: number; newest: string | null }>(`/api/projects/${id}/branches/unmerged?name=${encodeURIComponent(name)}`),
  commit: (id: string, branch: string, message: string, author?: string) =>
    req<{ committed: boolean; hash?: string }>(`/api/projects/${id}/commit`, { method: 'POST', body: JSON.stringify({ branch, message, author }) }),
  log: (id: string, branch: string, page?: { skip?: number; limit?: number }) =>
    req<LogEntry[]>(`/api/projects/${id}/log?branch=${encodeURIComponent(branch)}${page?.skip ? `&skip=${page.skip}` : ''}${page?.limit ? `&limit=${page.limit}` : ''}`),
  /** The repository's tags in this branch's history, newest first. */
  gitTags: (id: string, branch: string) => req<GitTag[]>(`/api/projects/${id}/git-tags?branch=${encodeURIComponent(branch)}`),
  changes: (id: string, branch: string) => req<{ paths: string[] }>(`/api/projects/${id}/changes?branch=${encodeURIComponent(branch)}`),
  /** What the editor's change marks compare `path` against. `since`: the
   *  baseline commit already held, answered `unchanged` while it stands. */
  diffBaseline: (id: string, branch: string, path: string, since?: string) =>
    req<{ commit: string | null; content?: string | null; large?: boolean; unchanged?: boolean }>(
      `/api/projects/${id}/diff-baseline?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}${since ? `&since=${since}` : ''}`,
    ),
  /** The files that differ from that same baseline, for the file tree. */
  baselineChanges: (id: string, branch: string) =>
    req<{ commit: string | null; files: { path: string; status: 'added' | 'modified' | 'deleted' }[] }>(`/api/projects/${id}/baseline-changes?branch=${encodeURIComponent(branch)}`),
  /** The project memory files' warnings (docs/PROJECT_MEMORY.md), read-only. */
  presubmission: (id: string, branch: string) =>
    req<PresubmissionView>(`/api/projects/${id}/presubmission?branch=${encodeURIComponent(branch)}`),
  presubmissionMark: (id: string, branch: string, item: string, action: 'checked' | 'dismissed' | 'reopen', reason = '') =>
    req<PresubmissionView>(`/api/projects/${id}/presubmission/mark`, { method: 'POST', body: JSON.stringify({ branch, id: item, action, reason }) }),
  presubmissionPdfCheck: (id: string, branch: string) =>
    req<PresubmissionView>(`/api/projects/${id}/presubmission/pdf-check`, { method: 'POST', body: JSON.stringify({ branch }) }),
  presubmissionSignOff: (id: string, branch: string, venue: string) =>
    req<PresubmissionView>(`/api/projects/${id}/presubmission/signoff`, { method: 'POST', body: JSON.stringify({ branch, venue }) }),
  referenceVerify: (id: string, branch: string, key: string) =>
    req<{ key: string; hash: string; commit: string | null }>(`/api/projects/${id}/references/check/verify`, { method: 'POST', body: JSON.stringify({ branch, key }) }),
  memoryWarnings: (id: string, branch: string) =>
    req<{ warnings: MemoryWarning[] }>(`/api/projects/${id}/memory/warnings?branch=${encodeURIComponent(branch)}`),
  runnerRun: (id: string, branch: string, command: string) =>
    req<{ job: RunnerJob }>(`/api/projects/${id}/runner/run`, { method: 'POST', body: JSON.stringify({ branch, command }) }),
  runnerJob: (id: string, job: string) => req<{ job: RunnerJob }>(`/api/projects/${id}/runner/jobs/${job}`),
  runnerLast: (id: string) => req<{ job: RunnerJob | null }>(`/api/projects/${id}/runner/jobs`),
  runnerStop: (id: string, job: string) =>
    req<{ job: RunnerJob }>(`/api/projects/${id}/runner/jobs/${job}/stop`, { method: 'POST', body: JSON.stringify({}) }),
  commitDiff: (id: string, hash: string) => req<{ patch: string; stat: string }>(`/api/projects/${id}/commit/${hash}/diff`),
  search: (id: string, branch: string, query: SearchQuery, signal?: AbortSignal) => {
    const qs = new URLSearchParams({ branch, q: query.q });
    if (query.caseSensitive) qs.set('case', '1');
    if (query.wholeWord) qs.set('word', '1');
    if (query.regex) qs.set('regex', '1');
    return req<SearchResult>(`/api/projects/${id}/search?${qs}`, { signal });
  },
  /** `match` replaces that one match; `paths` every match in those files. */
  replace: (id: string, branch: string, query: SearchQuery, replace: string, target: { match: ReplaceTarget } | { paths: string[] }, author?: string) =>
    req<ReplaceResult>(`/api/projects/${id}/replace`, {
      method: 'POST',
      body: JSON.stringify({ branch, q: query.q, case: query.caseSensitive, word: query.wholeWord, regex: query.regex, replace, ...target, author }),
    }),
  /** The undo of a Replace all or a delete that made no commit: `skipped`
   *  names the files changed since, left as they are. */
  undoEdit: (id: string, branch: string, token: string) =>
    req<{ ok: boolean; restored: string[]; skipped: string[] }>(`/api/projects/${id}/undo`, { method: 'POST', body: JSON.stringify({ branch, token }) }),
  /** `checkpoint`: the message for the edits still waiting (manual commits).
   *  `partial`: take back what nobody edited since and name the rest in
   *  `left`; without it a revert that would leave anything is refused. */
  revertCommits: (id: string, branch: string, hashes: string[], message?: string, author?: string, checkpoint?: string, partial = false) =>
    req<{ ok: boolean; hash?: string; author?: string | null; left?: LeftPlace[] }>(`/api/projects/${id}/revert`, { method: 'POST', body: JSON.stringify({ branch, hashes, message, author, ...(checkpoint ? { checkpoint } : {}), ...(partial ? { partial } : {}) }) }),
  // The mark travels in the query only without accounts; with a signed-in
  // user the server uses its own row and ignores these.
  // `all`: every Claude commit the scan reaches, the mark ignored.
  agentActivity: (id: string, branch: string, mark?: { head: string; at: string } | null, all = false) =>
    req<AgentActivity>(`/api/projects/${id}/agent-activity?branch=${encodeURIComponent(branch)}`
      + (all ? '&all=1' : mark ? `&sinceHead=${encodeURIComponent(mark.head)}&sinceAt=${encodeURIComponent(mark.at)}` : '')),
  markAgentActivitySeen: (id: string, branch: string, head: string, kind: 'prompted' | 'acknowledged') =>
    req<{ ok: boolean; stored: boolean; acknowledged?: boolean }>(`/api/projects/${id}/agent-activity/seen`,
      { method: 'POST', body: JSON.stringify({ branch, head, kind }) }),

  sinceVisit: (id: string, branch: string) => req<SinceVisit>(`/api/projects/${id}/since-visit?branch=${encodeURIComponent(branch)}`),
  sinceVisitFile: (id: string, base: string, head: string, f: { path: string; from?: string }) =>
    req<{ patch: string; large?: true; binary?: true; unnamed?: true }>(`/api/projects/${id}/since-visit/file?base=${base}&head=${head}&path=${encodeURIComponent(f.path)}${f.from ? `&from=${encodeURIComponent(f.from)}` : ''}`),
  markSinceVisit: (id: string, branch: string, seen: { head: string; asOf: string }) =>
    req<{ ok: boolean; stored: boolean }>(`/api/projects/${id}/since-visit/seen`, { method: 'POST', body: JSON.stringify({ branch, head: seen.head, asOf: seen.asOf }), keepalive: true }),

  /** Counts the assistant's commits as seen, unless anything else is new (`stored` false). */
  markSinceReviewed: (id: string, branch: string, reviewed: string[]) =>
    req<{ ok: boolean; stored: boolean }>(`/api/projects/${id}/since-visit/seen`, { method: 'POST', body: JSON.stringify({ branch, reviewed }) }),

  // Remote git hosts (GitHub, GitLab). Account routes name the provider; project
  // routes take it from the stored link, so the web never sends it for sync.
  remotes: () => req<RemoteInfo[]>('/api/remotes'),
  remoteStatus: (p: RemoteProviderId) => req<RemoteStatus>(`/api/remotes/${p}/status`),
  remoteConnect: (p: RemoteProviderId, token: string, baseUrl?: string) =>
    req<{ connected: boolean; login: string; baseUrl?: string }>(`/api/remotes/${p}/connect`, { method: 'POST', body: JSON.stringify({ token, baseUrl }) }),
  remoteDisconnect: (p: RemoteProviderId) => req<{ ok: boolean }>(`/api/remotes/${p}/disconnect`, { method: 'POST' }),
  /** The projects this account linked to `p`, which a Disconnect stops syncing for people without their own connection. */
  remoteLinkedProjects: (p: RemoteProviderId) => req<Array<{ id: string; name: string; autopush: boolean }>>(`/api/remotes/${p}/linked`),
  remoteOwners: (p: RemoteProviderId) => req<{ owners: RemoteOwner[]; hint?: string }>(`/api/remotes/${p}/owners`),
  /** Without `q` the first page of the user's repositories; with it, the host's own search (an exact owner/repo is looked up directly). */
  remoteRepos: async (p: RemoteProviderId, q?: string): Promise<RemoteRepo[]> => {
    const res = await fetch(withBase(`/api/remotes/${p}/repos${q ? `?q=${encodeURIComponent(q)}` : ''}`));
    if (res.ok) return res.json() as Promise<RemoteRepo[]>;
    const body = await res.json().catch(() => ({})) as { error?: string; reason?: string };
    if (res.status === 401 && body.reason === 'token-invalid') throw new RemoteTokenError(body.error || 'The stored token was rejected', p);
    throw new ApiError(body.error || `HTTP ${res.status}`, res.status);
  },
  /** With `own`, the repository is cloned with that token, which then stays with the new project only. */
  remoteImport: (p: RemoteProviderId, fullName: string, own?: { token: string; baseUrl?: string }) =>
    req<ProjectSummary>(`/api/remotes/${p}/import`, { method: 'POST', body: JSON.stringify({ fullName, ...own }) }),
  remoteConnections: () => req<RemoteConnectionRow[]>('/api/remotes/connections'),
  projectRemoteAccess: (id: string) => req<RemoteAccess>(`/api/projects/${id}/remote/access`),
  setProjectRemoteToken: (id: string, token: string) =>
    req<{ ok: boolean; login: string }>(`/api/projects/${id}/remote/access/token`, { method: 'POST', body: JSON.stringify({ token }) }),
  removeProjectRemoteToken: (id: string) => req<{ ok: boolean }>(`/api/projects/${id}/remote/access/token/remove`, { method: 'POST' }),
  projectRemoteStatus: (id: string) => req<RemoteLink & { linked: boolean; ahead: number; behind: number; stale?: boolean; autopushPaused?: { since: string; message: string } | null; autopull?: AutopullState; autopullClosed?: boolean }>(`/api/projects/${id}/remote/status`),
  remoteLink: (id: string, provider: RemoteProviderId, name?: string, priv?: boolean, namespace?: string) =>
    req<{ ok: boolean; remote: RemoteLink }>(`/api/projects/${id}/remote/link`, { method: 'POST', body: JSON.stringify({ provider, name, private: priv, namespace }) }),
  remotePush: (id: string, message?: string, auto?: boolean) => req<{ ok: boolean; skipped?: boolean }>(`/api/projects/${id}/remote/push`, { method: 'POST', body: JSON.stringify({ message, auto }) }),
  // conflict-aware: returns { conflict, conflicts } on a 409 instead of throwing.
  // `checkpoint` on these four: the message for the edits waiting on main (manual commits).
  /** On a conflict, `keepAs` names the branch "Keep both" would save main as. */
  remotePull: async (id: string, checkpoint?: string): Promise<{ ok?: boolean; conflict?: boolean; conflicts?: string[]; keepAs?: string | null }> => {
    const res = await fetch(withBase(`/api/projects/${id}/remote/pull`), checkpoint
      ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ checkpoint }) }
      : { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (res.status === 409) return { conflict: true, conflicts: body.conflicts || [], keepAs: typeof body.keepAs === 'string' ? body.keepAs : null };
    if (!res.ok) throw new ApiError(body.error || `HTTP ${res.status}`, res.status, undefined, typeof body.code === 'string' ? body.code : undefined, body);
    return { ok: true };
  },
  /** Folds the commits the host lacks into one and pushes it; `pushed: false` when nothing was left to push.
   *  `forked`: local branches that still carry the old commits. */
  remoteCombineUnpushed: (id: string, message?: string) => req<{ ok: boolean; combined: number; kept: string | null; pushed: boolean; forked: string[] }>(`/api/projects/${id}/remote/combine-unpushed`, { method: 'POST', body: JSON.stringify({ message }) }),
  /** `kept`: the branch, only on this server, that main was saved as first (null when main had nothing the host lacks). */
  remoteResetToRemote: (id: string) => req<{ ok: boolean; kept: string | null }>(`/api/projects/${id}/remote/reset-to-remote`, { method: 'POST' }),
  remoteBranches: (id: string) => req<{ branches: string[]; current: string; default: string }>(`/api/projects/${id}/remote/branches`),
  remoteSwitchBranch: (id: string, branch: string, checkpoint?: string) => req<{ ok: boolean; branch: string; late?: string | null }>(`/api/projects/${id}/remote/switch-branch`, { method: 'POST', body: JSON.stringify({ branch, checkpoint }) }),
  remoteLatePush: (id: string, branch: string) => req<{ state: 'pushing' | 'pushed' | 'stays' | 'failed' }>(`/api/projects/${id}/remote/late-push?branch=${encodeURIComponent(branch)}`),
  remoteCreateBranch: (id: string, name: string, checkpoint?: string) => req<{ ok: boolean; branch: string }>(`/api/projects/${id}/remote/create-branch`, { method: 'POST', body: JSON.stringify({ name, checkpoint }) }),
  remoteChangeRequest: (id: string, title?: string, checkpoint?: string) => req<{ url: string; number: number }>(`/api/projects/${id}/remote/change-request`, { method: 'POST', body: JSON.stringify({ title, checkpoint }) }),
  remoteAutopush: (id: string, enabled: boolean) => req<{ ok: boolean; autopush: boolean }>(`/api/projects/${id}/remote/autopush`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  remoteAutopull: (id: string, enabled: boolean) => req<{ ok: boolean; autopull: boolean }>(`/api/projects/${id}/remote/autopull`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  /** Re-runs the provisioning that failed at create time (no provider in the
   *  body: the server takes the namespace from `remotePending`). */
  remoteRetryProvision: (id: string) => req<{ ok: boolean; remote: RemoteLink }>(`/api/projects/${id}/remote/link`, { method: 'POST', body: JSON.stringify({}) }),

  // GitLab group provisioning. 404 means the server has none configured;
  // callers hide the picker rather than report it.
  gitlabNamespaces: () => req<{ root: string; namespaces: GitlabNamespace[] }>('/api/remotes/gitlab/namespaces'),
  gitlabCreateSubgroup: (parentPath: string | undefined, name: string) =>
    req<GitlabNamespace>('/api/remotes/gitlab/subgroups', { method: 'POST', body: JSON.stringify({ parentPath, name }) }),
  /** `keepConflicts` (never into main): a conflicted merge commits with both
   *  versions marked in each file, which `conflicts` then names. */
  merge: (id: string, from: string, into: string, author?: string, opts?: { keepConflicts?: boolean; checkpoint?: string }) =>
    req<{ ok: boolean; conflicts?: string[]; message?: string }>(`/api/projects/${id}/merge`, { method: 'POST', body: JSON.stringify({ from, into, author, ...opts }) }),

  zoteroValidate: (apiKey: string) =>
    req<{ userID: number; username?: string; groups: Array<{ id: number; name: string }> }>('/api/zotero/validate', { method: 'POST', body: JSON.stringify({ apiKey }) }),
  zoteroCollections: (apiKey: string, libraryPrefix: string) =>
    req<Array<{ key: string; name: string; parent: string | false }>>('/api/zotero/collections', { method: 'POST', body: JSON.stringify({ apiKey, libraryPrefix }) }),
  zoteroLink: (id: string, body: { apiKey: string; libraryPrefix: string; collectionKey?: string; bibFile?: string }) =>
    req<{ ok: boolean; itemCount?: number; bibFile?: string }>(`/api/projects/${id}/zotero/link`, { method: 'POST', body: JSON.stringify(body) }),
  zoteroSync: (id: string, branch: string, force = false) =>
    req<{ synced: boolean; unchanged?: boolean; itemCount?: number; bibFile?: string }>(`/api/projects/${id}/zotero/sync`, { method: 'POST', body: JSON.stringify({ branch, force }) }),
  zoteroUnlink: (id: string) => req<{ ok: boolean }>(`/api/projects/${id}/zotero`, { method: 'DELETE' }),

  plugins: () => req<PluginManifest[]>('/api/plugins'),
  /** Editor colour themes from the server's THEMES_DIR (docs/THEMES.md). */
  themes: () => req<{ themes: unknown[] }>('/api/themes'),

  comments: (id: string, branch: string) => req<Comment[]>(`/api/projects/${id}/comments?branch=${encodeURIComponent(branch)}`),
  addComment: (id: string, body: { branch: string; file: string; anchor: Anchor; body: string; suggestion?: string; author?: string; mentions?: string[] }) =>
    req<Comment>(`/api/projects/${id}/comments`, { method: 'POST', body: JSON.stringify(body) }),
  /** Without `file`, about the project as a whole. */
  askDecision: (id: string, body: { branch: string; file?: string; anchor?: Anchor; decision: DecisionDraft; author?: string }) =>
    req<Comment>(`/api/projects/${id}/comments`, { method: 'POST', body: JSON.stringify(body) }),
  decide: (id: string, cid: string, choice: DecisionChoice, author?: string) =>
    req<Comment>(`/api/projects/${id}/comments/${cid}/decide`, { method: 'POST', body: JSON.stringify({ ...choice, author }) }),
  replyComment: (id: string, cid: string, body: string, author?: string, mentions?: string[]) =>
    req<Comment>(`/api/projects/${id}/comments/${cid}/reply`, { method: 'POST', body: JSON.stringify({ body, author, ...(mentions?.length ? { mentions } : {}) }) }),
  assignComment: (id: string, cid: string, to: string | null) =>
    req<Comment>(`/api/projects/${id}/comments/${cid}/assign`, { method: 'POST', body: JSON.stringify({ to }) }),
  people: (id: string) => req<Person[]>(`/api/projects/${id}/people`),
  forMe: () => req<ForMeRow[]>('/api/for-me'),
  resolveComment: (id: string, cid: string, resolved: boolean) =>
    req<Comment>(`/api/projects/${id}/comments/${cid}/resolve`, { method: 'POST', body: JSON.stringify({ resolved }) }),
  /** `suggestion`: the one on screen; another is refused. `undo` takes a tracked change out of the text again; without it accepting one keeps it. */
  acceptSuggestion: (id: string, cid: string, branch: string, suggestion: string, undo = false) =>
    req<{ ok: boolean; /** Takes it back (undoAccept); null when nothing can. */ undo?: string | null }>(`/api/projects/${id}/comments/${cid}/accept`, { method: 'POST', signal: AbortSignal.timeout(ACCEPT_WAIT_MS), body: JSON.stringify({ branch, suggestion, ...(undo ? { undo } : {}) }) }),
  undoAccept: (id: string, cid: string, token: string) =>
    req<{ ok: boolean }>(`/api/projects/${id}/comments/${cid}/accept/undo`, { method: 'POST', signal: AbortSignal.timeout(ACCEPT_WAIT_MS), body: JSON.stringify({ token }) }),
  /** Puts a comment that lost its text on other words. */
  attachComment: (id: string, cid: string, to: { file: string; anchor: Anchor }) =>
    req<Comment>(`/api/projects/${id}/comments/${cid}/attach`, { method: 'POST', body: JSON.stringify(to) }),
  deleteComment: (id: string, cid: string) =>
    req<{ ok: boolean }>(`/api/projects/${id}/comments/${cid}`, { method: 'DELETE' }),

  me: () => req<{ authEnabled: boolean; passwordAuth: boolean; user: AuthUser | null; providers: OAuthProviderInfo[]; admin: boolean; mcpEnabled?: boolean; mcpSync?: boolean; runner?: boolean; publicUrl?: string | null; sendsEmail?: boolean; signup?: 'open' | 'approval'; importMaxMb?: number; outside?: boolean; tour?: boolean; accessible?: AccessibleEngines | null }>('/api/auth/me'),
  /** The guest this browser is in `project` without an account, if any. */
  guestMe: (project: string) => req<{ guest: GuestInfo | null }>(`/api/auth/guest?project=${encodeURIComponent(project)}`),
  /** Stop being a guest in `project`: off its link, and out of this browser. */
  leaveAsGuest: (project: string) => req<{ ok: true; left: boolean }>('/api/auth/guest/leave', { method: 'POST', body: JSON.stringify({ project }) }),
  /** Whether the account keeps a Zotero key for its next link; the key itself never comes back. */
  /** `oauth`: the server connects through Zotero's sign-in; `viaOAuth`: the saved key came from it.
   *  `linked` adds how many of the account's projects sync through the key. */
  zoteroKey: (linked = false) => req<{ saved: boolean; oauth?: boolean; viaOAuth?: boolean; userID?: number; username?: string | null; linkedProjects?: number; unreadable?: true }>(`/api/zotero/key${linked ? '?linked=1' : ''}`),
  /** Checks a pasted key with Zotero and keeps it for the account's next link. */
  saveZoteroKey: (apiKey: string) => req<{ saved: boolean; userID: number; username: string | null }>('/api/zotero/key', { method: 'PUT', body: JSON.stringify({ apiKey }) }),
  /** `revoke`: also delete the key at Zotero (only a key Aldine made through OAuth). */
  forgetZoteroKey: (revoke = false) => req<{ ok: boolean; revoked?: boolean }>(`/api/zotero/key${revoke ? '?revoke=1' : ''}`, { method: 'DELETE' }),
  /** Where to send the browser to approve a key at Zotero; the callback comes back to the project, else account settings. */
  zoteroOAuthStart: (projectId?: string) => req<{ url: string }>('/api/zotero/oauth/start', { method: 'POST', body: JSON.stringify(projectId ? { projectId } : {}) }),
  /** The account's display name: what co-authors see on avatars, comments and commits. */
  usage: () => req<Usage>('/api/usage'),
  saveTour: (tour: TourRecord) => req<{ user: AuthUser }>('/api/account/tour', { method: 'PATCH', body: JSON.stringify({ tour }) }),
  updateMe: (patch: { name?: string; commitEmail?: string; commentMail?: boolean }) => req<{ user: AuthUser }>('/api/auth/me', { method: 'PATCH', body: JSON.stringify(patch) }),
  /** `address`: the one the link confirmed, the account's own or a further
   *  one; null when nothing on the account waited for a link. */
  confirmEmail: (token: string) =>
    req<{ user: AuthUser; address?: string | null }>('/api/auth/confirm-email', { method: 'POST', body: JSON.stringify({ token }) }),
  emailAddresses: () => req<EmailAddresses>('/api/auth/emails'),
  /** `sent`: the link was mailed (else the operator has it). A 403 with code `reauth-required` asks for the password. */
  addEmailAddress: (email: string, password?: string) =>
    req<EmailAddresses & { added: string; sent: boolean }>('/api/auth/emails', { method: 'POST', body: JSON.stringify(password ? { email, password } : { email }) }),
  resendEmailAddress: (email: string) =>
    req<{ ok: boolean; sent?: boolean; confirmed?: boolean }>('/api/auth/emails/resend', { method: 'POST', body: JSON.stringify({ email }) }),
  makePrimaryEmailAddress: (email: string) =>
    req<EmailAddresses & { user: AuthUser }>('/api/auth/emails/primary', { method: 'POST', body: JSON.stringify({ email }) }),
  removeEmailAddress: (email: string) =>
    req<EmailAddresses & { user: AuthUser }>(`/api/auth/emails/${encodeURIComponent(email)}`, { method: 'DELETE' }),
  /** `invite`: asked from that invitation's page, whose link the mail then leads back to. */
  resendConfirmation: (invite?: string) =>
    req<{ ok: boolean; sent?: boolean; confirmed?: boolean }>('/api/auth/confirm-email/resend', invite ? { method: 'POST', body: JSON.stringify({ invite }) } : { method: 'POST' }),
  adminStats: () => req<AdminStats>('/api/admin/stats'),
  adminUsers: () => req<AdminUserRow[]>('/api/admin/users'),
  adminClients: () => req<AdminClients>('/api/admin/clients'),
  removeAdminClient: (id: string) => req<{ ok: true; removed: boolean; connections: number }>('/api/admin/clients/remove', { method: 'POST', body: JSON.stringify({ id }) }),
  adminSupport: () => req<SupportSetting>('/api/admin/instance'),
  setAdminSupport: (support: string) => req<SupportSetting>('/api/admin/instance', { method: 'PUT', body: JSON.stringify({ support }) }),
  // Every account action sends a JSON body: the server refuses any other.
  adminDisable: (id: string, revokeAgentAccess: boolean) =>
    req<AdminUserRow>(`/api/admin/users/${encodeURIComponent(id)}/disable`, { method: 'POST', body: JSON.stringify({ revokeAgentAccess }) }),
  /** Ends every session, and with `revokeAgentAccess` every access token and agent connection. */
  adminSignOut: (id: string, revokeAgentAccess: boolean) =>
    req<AdminUserRow>(`/api/admin/users/${encodeURIComponent(id)}/sign-out`, { method: 'POST', body: JSON.stringify({ revokeAgentAccess }) }),
  adminEnable: (id: string) => req<AdminUserRow>(`/api/admin/users/${encodeURIComponent(id)}/enable`, { method: 'POST', body: '{}' }),
  adminConfirmEmail: (id: string) => req<AdminUserRow>(`/api/admin/users/${encodeURIComponent(id)}/confirm-email`, { method: 'POST', body: '{}' }),
  adminResetLink: (id: string) => req<AdminResetResult>(`/api/admin/users/${encodeURIComponent(id)}/reset-link`, { method: 'POST', body: '{}' }),
  adminDeleteUser: (id: string, body: { projects: 'transfer' | 'coauthors' | 'trash'; transferTo?: string; confirm: string }) =>
    req<AdminDeleteResult>(`/api/admin/users/${encodeURIComponent(id)}/delete`, { method: 'POST', body: JSON.stringify(body) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    req<{ ok: boolean; revokedTokens?: number }>('/api/auth/password', { method: 'POST', body: JSON.stringify({ currentPassword, newPassword }) }),
  resetRequest: (email: string) =>
    req<{ ok: boolean; token?: string }>('/api/auth/reset-request', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (token: string, newPassword: string) =>
    req<{ ok: boolean; revokedTokens?: number }>('/api/auth/reset', { method: 'POST', body: JSON.stringify({ token, newPassword }) }),
  /** `confirmToken`: the confirmation link the page was opened with; an
   *  account waiting for approval confirms its address with it here
   *  (`emailConfirmed` when the server used it). */
  login: (email: string, password: string, confirmToken?: string) =>
    req<{ user: AuthUser; emailConfirmed?: boolean }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password, ...(confirmToken ? { confirmToken } : {}) }) }),
  /** The name and password of the institution's directory (LDAP). */
  directorySignIn: (username: string, password: string) =>
    req<{ user: AuthUser }>('/api/auth/ldap', { method: 'POST', body: JSON.stringify({ username, password }) }),
  /** The note of an account that waits for approval; `token` came with the refusal. */
  signupNote: (token: string, note: string) => req<{ ok: boolean }>('/api/auth/signup-note', { method: 'POST', body: JSON.stringify({ token, note }) }),
  /** `awaitingApproval`: no session; `message` says what happens next. */
  /** `invite`: signing up from that invitation's page; the confirmation link leads back to it.
   *  `note`: what the person will use Aldine for, kept while the account waits for approval. */
  register: (email: string, password: string, name?: string, invite?: string, note?: string) =>
    req<{ user: AuthUser; awaitingApproval?: boolean; message?: string }>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password, name, ...(invite ? { invite } : {}), ...(note ? { note } : {}) }) }),
  /** `redirect`: the identity provider's sign-out page, after a single sign-on session when OIDC_LOGOUT=idp. */
  logout: async () => {
    const res = await req<{ ok: boolean; redirect?: string }>('/api/auth/logout', { method: 'POST' });
    clearDecisionDrafts();
    clearReplyDrafts();
    clearRevisionDrafts();
    clearAccessibleSessions();
    return res;
  },
  /** The account's export as a download: account.json and every owned project's branches. */
  accountExportUrl: () => withBase('/api/account/export'),
  accountDeletion: () => req<AccountDeletion>('/api/account/deletion'),
  /** A 403 with code `reauth-required` asks for the password or a sign-in again, a 409 with `plan-changed` for another look at `accountDeletion`. */
  deleteAccount: (confirm: string, plan: string, password?: string) =>
    req<{ ok: boolean; deleted: number; transferred: number; sharesRemoved: number }>('/api/account/delete', { method: 'POST', body: JSON.stringify({ confirm, plan, ...(password ? { password } : {}) }) }),
  signInMethods: () => req<SignInMethods>('/api/auth/sign-in-methods'),
  /** The provider's sign-in page to go to; a 403 with code `reauth-required` asks for the password. */
  connectSignIn: (provider: string, password?: string) =>
    req<{ url: string }>(`/api/auth/sign-in-methods/${encodeURIComponent(provider)}`, { method: 'POST', body: JSON.stringify(password ? { password } : {}) }),
  /** Connects a directory account (LDAP), whose name and password prove it; asks for the Aldine password as `connectSignIn` does. */
  connectDirectory: (provider: string, username: string, directoryPassword: string, password?: string) =>
    req<{ ok: boolean }>(`/api/auth/sign-in-methods/${encodeURIComponent(provider)}`, { method: 'POST', body: JSON.stringify({ username, directoryPassword, ...(password ? { password } : {}) }) }),
  disconnectSignIn: (provider: string) =>
    req<{ ok: boolean }>(`/api/auth/sign-in-methods/${encodeURIComponent(provider)}`, { method: 'DELETE' }),
  listTokens: () => req<AccessToken[]>('/api/tokens'),
  createToken: (name: string, projectIds?: string[], expiresAt?: string) =>
    req<AccessToken & { token: string }>('/api/tokens', { method: 'POST', body: JSON.stringify({ name, projectIds, expiresAt }) }),
  revokeToken: (tokenId: string) => req<{ ok: boolean }>(`/api/tokens/${tokenId}`, { method: 'DELETE' }),
  // OAuth consent (cookie session only — access tokens are refused here)
  // The whole authorize request goes along, so a defect the consent POST
  // would refuse (no PKCE challenge) is refused before the card renders.
  getOAuthClient: (authorizeParams: Record<string, string>) =>
    oauthReq<OAuthClientInfo>(`/api/oauth/client?${new URLSearchParams(authorizeParams)}`),
  postOAuthConsent: (body: { [param: string]: string | string[] | null | undefined; decision: 'allow' | 'deny'; projectIds: string[] | null }) =>
    oauthReq<{ redirectTo: string }>('/api/oauth/consent', { method: 'POST', body: JSON.stringify(body) }),
  /** `previous`: the list the dialog started from, so that only what the
   *  owner took off it is removed (someone may have accepted meanwhile). */
  /** `role`: what the people this save adds may do once they accept. */
  share: (id: string, collaborators: string[], previous?: string[], role?: ShareRole) =>
    req<ProjectSummary & InviteReport>(`/api/projects/${id}/share`, { method: 'POST', body: JSON.stringify({ collaborators, previous, role }) }),
  /** A new share link; `expiresAt` is an ISO time. The answer carries it as `link`. */
  createShareLink: (id: string, link: { role: ShareRole; label?: string; expiresAt?: string; guests?: boolean }) =>
    req<ProjectSummary & { link: ShareLinkInfo }>(`/api/projects/${id}/links`, { method: 'POST', body: JSON.stringify(link) }),
  /** Ends the link's access at once, for everyone who came in through it. */
  revokeShareLink: (id: string, link: string) =>
    req<ProjectSummary>(`/api/projects/${id}/links/${link}`, { method: 'DELETE' }),
  /** Let guests in through a link, or no longer (which ends the guests it let in). */
  setShareLinkGuests: (id: string, link: string, guests: boolean) =>
    req<ProjectSummary>(`/api/projects/${id}/links/${link}`, { method: 'PATCH', body: JSON.stringify({ guests }) }),
  /** A new name, role or expiry for a link; null clears the name or the expiry. */
  updateShareLink: (id: string, link: string, patch: { role?: ShareRole; label?: string | null; expiresAt?: string | null }) =>
    req<ProjectSummary>(`/api/projects/${id}/links/${link}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  /** What a link offers someone not signed in. */
  peekShareLink: (project: string, token: string) =>
    req<{ project: string; role: ShareRole; guests: boolean; label?: string }>('/api/share-links/peek', { method: 'POST', body: JSON.stringify({ project, token }) }),
  /** Come in through a share link as a guest, under `name`. */
  joinAsGuest: (project: string, token: string, name: string) =>
    req<{ ok: true; projectId: string; role: ShareRole; guest: GuestInfo }>('/api/share-links/guest', { method: 'POST', body: JSON.stringify({ project, token, name }) }),
  /** Come in through a share link's token. */
  joinShareLink: (project: string, token: string) =>
    req<{ ok: true; projectId: string; role: ShareRole }>('/api/share-links/join', { method: 'POST', body: JSON.stringify({ project, token }) }),
  /** "Can edit", "Can review" or "Can view" for a person with access or an invitation. */
  setRole: (id: string, entry: string, role: ShareRole) =>
    req<ProjectSummary>(`/api/projects/${id}/collaborators/${encodeURIComponent(entry)}`, { method: 'PUT', body: JSON.stringify({ role }) }),
  /** The owner's view: the accounts behind the entries with access, named. */
  collaborators: (id: string) => req<ShareCollaborator[]>(`/api/projects/${id}/collaborators`),
  /** Takes one address or ORCID iD off the people with access. */
  removeCollaborator: (id: string, entry: string) =>
    req<ProjectSummary>(`/api/projects/${id}/collaborators/${encodeURIComponent(entry)}`, { method: 'DELETE' }),
  /** The owner's view: open, declined and expired invitations of a project. */
  projectInvitations: (id: string) => req<OwnerInvitation[]>(`/api/projects/${id}/invitations`),
  /** Invite one address or ORCID iD: someone new, or again after a decline or expiry. */
  invite: (id: string, to: string, role?: ShareRole) =>
    req<InviteReport & { invitations: OwnerInvitation[] }>(`/api/projects/${id}/invitations`, { method: 'POST', body: JSON.stringify({ to, role }) }),
  resendInvitation: (id: string, invite: string) =>
    req<InviteReport & { invitations: OwnerInvitation[] }>(`/api/projects/${id}/invitations/${invite}/resend`, { method: 'POST' }),
  /** Withdraws an open invitation, or clears a declined or expired one. */
  withdrawInvitation: (id: string, invite: string) =>
    req<{ invitations: OwnerInvitation[] }>(`/api/projects/${id}/invitations/${invite}`, { method: 'DELETE' }),
  myInvitations: () => req<MyInvitation[]>('/api/invitations'),
  invitation: (invite: string) => req<InvitationView>(`/api/invitations/${encodeURIComponent(invite)}`),
  acceptInvitation: (invite: string) =>
    req<{ ok: true; projectId: string; already?: boolean }>(`/api/invitations/${encodeURIComponent(invite)}/accept`, { method: 'POST' }),
  declineInvitation: (invite: string) => req<{ ok: true }>(`/api/invitations/${encodeURIComponent(invite)}/decline`, { method: 'POST' }),
};

// No violet: #a78bfa (and the violet family generally) is reserved for the
// agent presence identity — a human with agent-violet breaks the semantics.
// Black text, the name at a cursor, is 4.5:1 or more on each.
const PRESENCE_PALETTE = ['#e8554d', '#f0a202', '#2e933c', '#3b6dea', '#d63384', '#0aa2c0'];

/** Local identity for presence + commit attribution — the fallback without
 *  accounts; a signed-in person is `accountIdentity(user)`. */
export function localUser(): { name: string; color: string } {
  let name = safeStorage.get('aldine.name');
  if (!name) {
    name = `Writer ${Math.floor(100 + Math.random() * 900)}`;
    safeStorage.set('aldine.name', name);
  }
  let color = safeStorage.get('aldine.color');
  // the blue as browsers stored it before it took black text
  if (color === '#2e62e9') safeStorage.set('aldine.color', (color = '#3b6dea'));
  if (!color || !PRESENCE_PALETTE.includes(color)) {
    // re-roll colors picked before the violet reservation (e.g. legacy #8f3ec9)
    color = PRESENCE_PALETTE[Math.floor(Math.random() * PRESENCE_PALETTE.length)];
    safeStorage.set('aldine.color', color);
  }
  return { name, color };
}

/** Without accounts: the name this browser writes under from now on. Blank
 *  keeps the one it has; returns the name in use. */
export function setLocalName(name: string): string {
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
  if (clean) safeStorage.set('aldine.name', clean);
  return localUser().name;
}

/** Presence identity of a signed-in person: the account name, with a colour
 *  that is the same in every browser they open the project from. */
export function accountIdentity(user: { id: string; name: string; email?: string | null; avatar?: string }): { name: string; color: string; avatar?: string } {
  let h = 0;
  for (const ch of user.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return {
    name: user.name || user.email || 'Signed in',
    color: PRESENCE_PALETTE[h % PRESENCE_PALETTE.length],
    ...(user.avatar ? { avatar: `${user.id}/${user.avatar}` } : {}),
  };
}

const AVATAR_REF = /^([\w-]{1,64})\/([0-9a-f]{1,16})$/;
/** The image URL for an identity's `avatar` ("<account id>/<version>"), or
 *  null. Peers set it in their own awareness state, so only this server's
 *  avatar route is ever built from it: never a URL a peer chose. */
export function avatarSrc(ref: unknown): string | null {
  const m = typeof ref === 'string' ? AVATAR_REF.exec(ref) : null;
  return m ? withBase(`/api/users/${m[1]}/avatar?v=${m[2]}`) : null;
}
