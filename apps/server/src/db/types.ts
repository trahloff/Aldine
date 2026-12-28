/**
 * Shared persistence types + the DataStore interface. This is the seam that
 * lets Aldine run on one SQLite file (the self-host default), flat JSON files
 * (ALDINE_DATASTORE=json) or Postgres (horizontally-scalable cloud) without
 * the rest of the code knowing which.
 *
 * Only relational/metadata state lives here. Project file contents stay in git
 * repos on disk (see store.ts) — that's a separate storage concern.
 */

import type { Anchor } from '../anchors.js';

export interface User {
  id: string;
  /** null for accounts whose identity provider shares no verified address
   *  (ORCID by default). Such accounts cannot use password sign-in, reset
   *  links or email invitations; they are reached by provider subject. */
  email: string | null;
  name: string;
  salt: string;
  hash: string;
  createdAt: string;
  /** Last authenticated request, coarse (touched at most every few minutes).
   *  The basis for "active users"; absent for accounts that never signed in
   *  since the field was introduced. */
  lastSeenAt?: string;
  provider?: string;
  /** Stable provider-scoped identity, `orcid:0000-0002-1825-0097`. Unique. */
  subject?: string;
  /** Set on a password sign-up until its address is confirmed. Absent means
   *  confirmed: every account from before the field and every single
   *  sign-on account. Invites by email and ALDINE_ADMIN_EMAILS skip an
   *  account while it is set. */
  emailPending?: EmailPending;
  /** When an administrator disabled the account; absent means enabled,
   *  which every account from before the field is. A disabled account has no
   *  session and no credential that works. Only setDisabled changes it. */
  disabledAt?: string;
  /** Author email on the commits this account's requests make; absent means
   *  the derived `…@aldine.local` address. Never shown to anyone else. */
  commitEmail?: string;
  /** What the person wrote at sign-up under ALDINE_SIGNUP=approval ("what
   *  will you use Aldine for?"), for the administrators who approve it.
   *  Their own text, at most 500 characters on one line. */
  signupNote?: string;
  /** 'off': no email when someone mentions this person in a review comment
   *  or assigns them one. Absent means the emails are on. */
  commentMail?: 'off';
  /** How far this person got through the onboarding tour (TourRecord).
   *  Absent: never offered or never answered. */
  tour?: TourRecord;
  /** When a sign-in through a directory (LDAP, SAML) last found the person in
   *  its administrators' group; removed by a sign-in that does not. */
  groupAdmin?: string;
  /** Further addresses besides `email`, oldest first; absent when there are
   *  none. Only the address methods (addUserEmail …) change them: createUser
   *  stores those given, updateUser leaves the stored ones as they are. */
  emails?: UserEmail[];
}

/** A further address of an account. One that is `pending` counts for
 *  nothing: no sign-in, no share entry, no invitation, and no other account
 *  is kept from it. A confirmed one belongs to this account alone: no other
 *  account has it as its address or as a confirmed further address. */
export interface UserEmail {
  /** Lowercased. */
  email: string;
  addedAt: string;
  /** The link that confirms it, until it is confirmed. */
  pending?: EmailPending;
}

/** confirmUserEmail's answer: `taken` when another account has the address
 *  (as its address, confirmed or not, or as a confirmed further address). */
export type ConfirmEmailResult = 'ok' | 'missing' | 'taken';

/** The onboarding tour's seen-state, the same shape the browser keeps in
 *  localStorage without accounts. `version` is the tour content version the
 *  answer was given for; `home` and `editor` are its two parts. */
export interface TourRecord {
  version: number;
  home: 'done' | 'skipped' | null;
  editor: 'done' | 'skipped' | null;
  at: string;
}

/** The one-time confirmation link of a pending address: `hash` is the
 *  SHA-256 digest of the link's secret, which is never stored. `earlier`
 *  holds links that still work after a new one was issued: only on an
 *  instance that sends no email, where the operator may already have passed
 *  an older link on. */
export interface EmailPending { hash: string; expiresAt: string; earlier?: Array<{ hash: string; expiresAt: string }> }

/** `author` is the display name shown with the text; `authorId` is the
 *  account that wrote it (absent without accounts and on older rows). Names
 *  are free text and not unique, so ownership is decided on the id only. */
export interface Reply {
  author: string; authorId?: string; body: string; createdAt: string; mentions?: string[];
  /** The account an agent wrote this for (MCP): theirs to edit and delete. */
  agentFor?: string;
  /** Written with a personal access token of `authorId`: by a program, not by them at the page. */
  viaToken?: true;
  editedAt?: string;
  /** This reply is a decision's answer in words, for releases that know no decisions. */
  answer?: true;
}
/** Who a thread is assigned to: one account, named as it was when assigned. */
export interface Assignee { id: string; name: string; at: string; by?: string }
/** What a person decided. `at` is unique within its decision. */
export interface DecisionAnswer {
  /** Index into the decision's options; absent when they answered in their own words. */
  option?: number;
  /** The option's label then, or their own words. */
  text: string;
  reason?: string;
  by: string;
  byId?: string;
  at: string;
  /** Its row in DECISIONS.md; absent when the project had no such file. */
  record?: 'pending' | 'added' | 'failed';
}
/**
 * A comment that asks for a decision (decisions.ts). `body` says the same in
 * words, and the answer is also a reply, so a release that does not know this
 * field shows an ordinary thread. Only a signed-in person's request writes `answer`.
 */
export interface Decision {
  question: string;
  why?: string;
  options: Array<{ label: string; consequence?: string }>;
  /** Index into `options`. */
  recommended?: number;
  /** What cannot go on before the answer, one thing each. */
  waiting?: string[];
  /** On the project as a whole: `file` is then the main document and `anchor` empty. */
  project?: true;
  /** An assistant asked. */
  assistant?: true;
  answer?: DecisionAnswer;
  /** Answers it replaced, oldest first. */
  earlier?: DecisionAnswer[];
}
/** A change that is in the text already, as Overleaf tracks them: its thread's `suggestion` takes it back. */
export interface Tracked {
  kind: 'insert' | 'delete' | 'replace';
  /** It was taken back: its suggestion is not to be applied a second time. */
  undone?: true;
}
export interface Comment {
  id: string;
  branch: string;
  file: string;
  /** What it is on (anchors.ts). Comments from before 1.29 have only the offsets and the quote. */
  anchor: Anchor;
  author: string;
  authorId?: string;
  body: string;
  suggestion?: string;
  tracked?: Tracked;
  resolved: boolean;
  createdAt: string;
  replies: Reply[];
  /** Account ids the body @mentions (people.ts). */
  mentions?: string[];
  assignee?: Assignee;
  decision?: Decision;
  /** The account an agent wrote this for (MCP): theirs to edit and delete. */
  agentFor?: string;
  editedAt?: string;
  /** The text it was made on, once somebody attached it to other words. Its
   *  suggestion was written for that text and is not applied to these. */
  madeOn?: string;
  /** Hash of all of that text, when `madeOn` holds only its start. */
  madeOnHash?: string;
  /** What takes its accepted suggestion back out of the text. Stays inside
   *  comments.ts: no thread read from there carries it. */
  applied?: Applied;
}

/** An accepted suggestion: where its text went and what it replaced. */
export interface Applied {
  /** Given to who accepted it, for this one Accept. */
  token: string;
  /** The account that accepted it, the only one that can take it back; without sign-in there is only the token. */
  by?: string;
  /** The new text; after a deletion, the characters that closed up around it. */
  anchor: Anchor;
  /** After a deletion: where in `anchor` the text was. */
  gap?: number;
  /** The text before. */
  was: string;
}

export type ShareRole = 'edit' | 'review' | 'view';

/** A link that lets people in with one role. */
export interface ShareLink {
  /** Public handle: the owner's routes name the link by it. */
  id: string;
  /** The secret its URL carries. Absent on the link carried over from link
   *  sharing before 1.17: its URL is the project's own address, and it lets
   *  in everyone signed in who has it. */
  token?: string;
  role: ShareRole;
  label?: string;
  createdAt: string;
  expiresAt?: string;
  revokedAt?: string;
  /** Who came in through it, so access ends with the link. `id` is an
   *  account id, or `guest:<random>` for a guest (guest.ts), who also has
   *  the `name` they gave. */
  members?: Array<{ id: string; at: string; name?: string }>;
  /** People without an account may come in through it as guests. Absent on
   *  links made before guests existed, which then admit accounts only. */
  guests?: boolean;
}

export interface ProjectMeta {
  id: string;
  name: string;
  rootFile: string;
  engine: 'pdf' | 'xelatex' | 'lualatex';
  /** Pass -halt-on-error: the run stops at the first error and the preview
   *  keeps the previous PDF. Off (default) runs to the end and shows the
   *  complete PDF beside the error list. */
  stopOnFirstError?: boolean;
  createdAt: string;
  /** Soft-delete marker: set when the project is moved to trash; purged after ~30 days. */
  deletedAt?: string;
  /** Created through the Agent API. The only projects its `trash_project` tool may trash: a person's own project is never within a tool's reach. */
  createdVia?: 'agent';
  ownerId?: string;
  share?: {
    /** Written before 1.17 only, read as `links` (sharelinks.ts): 'link'
     *  let everyone signed in open the project at its own address. */
    mode?: 'private' | 'link';
    collaborators: string[];
    /** Written before 1.17 only: the entries that could "view" then, which
     *  could comment, so they read as `roles` "review". */
    viewers?: string[];
    /** Written before 1.17 only: what the address link allowed. */
    linkRole?: 'edit' | 'view';
    /** The role of each entry (as `collaborators` stores it) that is not
     *  "Can edit". An entry here grants nothing by itself: it is the role an
     *  entry of `collaborators`, or an open invitation to it, has. */
    roles?: Record<string, 'review' | 'view'>;
    /** Share links, revoked ones included. Present on every share written
     *  from 1.17: its absence marks a share to read the legacy fields of. */
    links?: ShareLink[];
  };
  zotero?: {
    apiKey: string;
    userId: number;
    username?: string;
    libraryPrefix: string;
    collectionKey?: string;
    /** Display names, looked up when the link is made: a group's name and the collection's. */
    libraryName?: string;
    collectionName?: string;
    lastVersion?: number;
    bibFile: string;
    lastSyncedAt?: string;
    /** The export the .bib holds: biblatex fields (`date`, `journaltitle`) unless the paper uses BibTeX. Absent means biblatex. */
    format?: 'biblatex' | 'bibtex';
  };
  /** Remote repository this project syncs with (imported from, or published to). */
  remote?: RemoteLink;
  /** Server-side push after every autosave on main (default on for provisioned projects). */
  autopush?: boolean;
  /** Why autopush has not pushed since `since`: the latest failure, as a sentence. Cleared by a push that lands and by the toggle. */
  autopushFailure?: { since: string; message: string };
  /** New commits on the remote come into main and open editors (autopull.ts). Off unless set. */
  autopull?: boolean;
  /** People commit by hand, with their own message: the edit debounce leaves their changes in the working tree (agent work still commits under its own name). */
  manualCommits?: boolean;
  /** The owner lets the agent push to and pull from the linked repository (MCP sync tools, ALDINE_MCP_SYNC=1). Off unless set. */
  agentSync?: boolean;
  /** Whether assistants may accept suggestions. Written `false` with every new project (store.newProjectMeta); absent only on one made by a release before the setting, where they may. Read through authz.assistantsMayAccept. */
  agentAccept?: boolean;
  /** The typeset-PDF check (pdfcheck.ts): after every complete typeset, or only when someone asks in the panel. Absent: the server's ALDINE_PDF_CHECK. */
  pdfCheck?: 'auto' | 'on-demand';
  /** Reference check (refcheck-run.ts): when someone agreed to send the bibliography's titles and identifiers to the indexes, and whether lookups are off for this project. */
  referenceCheck?: { consentedAt?: string; consentedBy?: string; off?: boolean };
  /** Provisioning into a GitLab group was requested but has not happened yet (host down, or the project was deleted and may be restored). */
  remotePending?: { provider: 'gitlab'; namespace: string };
  /**
   * @deprecated Pre-GitLab shape of `remote` for provider 'github'. Read through
   * `store.remoteLink()`, which prefers `remote`; `store.setRemoteLink()` moves
   * a project over on its next write. Removed once no stored meta carries it.
   */
  github?: Omit<RemoteLink, 'provider'>;
}

export interface RemoteLink {
  provider: 'github' | 'gitlab' | 'gitea';
  /** Host path of the repository: `owner/repo`, or `group/sub/project` on GitLab. */
  fullName: string;
  owner: string;
  repo: string;
  remoteBranch: string; // the remote branch that local `main` maps to
  cloneUrl: string;     // credential-free https URL
  /** Instance the link was made on (self-hosted GitLab, every Gitea/Forgejo instance); absent on a provider's canonical host and on links from before the field. */
  baseUrl?: string;
  connectedBy?: string; // user id whose token created the link (for reference)
  /** Aldine created the repository (auto-provisioning); only then is it deleted with the project. */
  createdByAldine?: boolean;
}

export interface ResetRow { userId: string; exp: number }
/** `createdAt` (ms) is the sign-in the session began with; renewing it
 *  moves `exp` alone (sessions.ts). */
export interface SessionRow extends ResetRow {
  createdAt: number;
  /** The ID token of an OpenID Connect sign-in, sent back as id_token_hint at sign-out. */
  idToken?: string;
}
/** A session stored before `createdAt` existed began exactly this long
 *  before its `exp`: nothing renewed sessions then. */
export const PRE_RENEWAL_SESSION_MS = 30 * 864e5;

/**
 * A single sign-on identity connected to an account that signs in another
 * way (a password account): signing in with the provider opens `userId`.
 * `subject` is the provider-scoped stable id, as on User, never an address.
 * At most one link per subject and per (account, provider), and a subject is
 * never both linked and an account's own.
 */
export interface SignInLink { subject: string; userId: string; provider: string; createdAt: string }

/**
 * Personal access token (headless agent credential). `hash` is the SHA-256
 * digest of the secret — the plaintext token is never stored. `projectIds:
 * null` means all of the user's projects; a non-null list restricts the token
 * to exactly those ids.
 */
export interface TokenRecord {
  id: string;
  userId: string;
  name: string;
  hash: string;
  projectIds: string[] | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  /** OAuth-minted tokens carry the client's display name and a family id
   *  shared with their refresh tokens (refresh reuse revokes the family).
   *  Both null for hand-made tokens; absent on records written before the
   *  fields existed — readers treat undefined as null. */
  clientName: string | null;
  family: string | null;
}

/** Dynamically registered OAuth client (RFC 7591). Public client: no secret. */
export interface OAuthClient {
  id: string;
  name: string;
  redirectUris: string[];
  createdAt: string;
  lastUsedAt: string;
}

/** Live consents of one client id (DataStore.listOAuthConnections). */
export interface OAuthConnectionCount { clientId: string; clientName: string; connections: number }

/**
 * OAuth refresh token. `hash` is the SHA-256 digest of the `aldr_` secret.
 * One `family` per consent; rotation marks the old record `usedAt` and a used
 * token presented again revokes every token in the family. `clientId` binds
 * the token to the public client that obtained it.
 */
export interface RefreshTokenRecord {
  id: string;
  hash: string;
  tokenId: string;
  userId: string;
  clientId: string;
  family: string;
  projectIds: string[] | null;
  clientName: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
}

/**
 * How far one person has been shown Claude's work on one branch. `head` is
 * the branch commit they acknowledged; `at` bounds the answer when that
 * commit is no longer on the branch (a reset to a remote, a recreated
 * branch). `promptedHead` is the head of the last prompt raised for them:
 * a second sighting of the identical batch acknowledges it, so an ignored
 * prompt appears twice and never again.
 *
 * Under `since:<branch>` (no branch can be called that) the row is the
 * person's "last looked" mark instead (since.ts): everything up to `head`,
 * and every comment up to `at`, has been looked at. A release that does not
 * know these rows never reads them.
 */
export interface ProjectVisit {
  userId: string;
  projectId: string;
  branch: string;
  head: string;
  at: string;
  promptedHead: string | null;
}

/**
 * One person's own relation to a project on their project list: when they
 * last opened it and on which branch (both null when they never did), and
 * whether they took it off their list. A link visitor's project is listed
 * because this row exists; an invited member's is listed unless `hidden`.
 */
export interface ProjectOpen {
  userId: string;
  projectId: string;
  at: string | null;
  branch: string | null;
  hidden: boolean;
  /** The person's own tags for the project (projecttags.ts), present only
   *  when there are any. setProjectOpen leaves them as stored. */
  tags?: string[];
}

/**
 * An owner's invitation to one address or ORCID iD. It grants nothing: the
 * project's share list is the only source of access, and accepting adds
 * `to` there. `id` is the random secret in the invitation link (128 bits, so
 * links cannot be guessed), but it is not a credential: accepting takes a
 * session whose confirmed address, or ORCID iD, is `to`. A pending
 * invitation past `expiresAt` is expired; `respondedAt` is set with any
 * other status. `emailedAt` is the last mail sent for it, null when none.
 */
export interface Invitation {
  id: string;
  projectId: string;
  /** Lowercased email address, or an ORCID iD with an uppercase X. */
  to: string;
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  status: 'pending' | 'accepted' | 'declined' | 'withdrawn';
  respondedAt: string | null;
  emailedAt: string | null;
}

/** The last change to a project's files, on any branch. `byId` is the
 *  account; agent writes carry the agent's name with a null id; both are null
 *  when nobody is known (read from git history, or a write without accounts). */
export interface LastEdit { at: string; byId: string | null; byName: string | null; branch: string }

/** The last finished typeset of one branch. `errors` counts error rows only. */
export interface CompileMark { status: 'ok' | 'error'; errors: number; at: string }

/** What the project list shows about a project's work, kept apart from its
 *  metadata so a settings write holding an older copy of the metadata can
 *  never take it back. `compile` is keyed by branch. */
export interface ProjectActivity {
  projectId: string;
  lastEdit: LastEdit | null;
  compile: Record<string, CompileMark>;
}

/**
 * Every method is async so a network-backed implementation (Postgres) is a
 * drop-in for the file-backed ones. Implementations must be safe for concurrent
 * callers (the JSON backend writes atomically; SQLite and Postgres are
 * transactional).
 */
export interface DataStore {
  /** create tables / ensure directories. Called once at startup. */
  init(): Promise<void>;
  close(): Promise<void>;
  /** Throws when the store cannot serve reads (/api/health). Postgres has
   *  none: a lost connection fails the query that meets it and recovers. */
  check?(): Promise<void>;
  /** Of several servers on one database, only one holds a project's claim:
   *  true when this one has it, now or already. A claim ends with
   *  releaseProject or with the server. Absent where one server is all there is. */
  claimProject?(id: string): Promise<boolean>;
  releaseProject?(id: string): Promise<void>;

  // users
  createUser(u: User): Promise<void>;
  getUser(id: string): Promise<User | null>;
  findUserByEmail(emailLower: string): Promise<User | null>;
  findUserBySubject(subject: string): Promise<User | null>;
  /** Read, change and write one account with no other write in between, so
   *  saving a name never brings back an older password. `change` returns the
   *  account to store, or null to store nothing; when it throws, nothing is
   *  stored and the error is the caller's. It must not await. disabledAt and
   *  emails keep their stored values: they have methods of their own.
   *  Resolves to what is stored afterwards, null when the account does not
   *  exist (a deleted one is not brought back). */
  updateUser(id: string, change: (user: User) => User | null): Promise<User | null>;
  /** Every account, oldest first. Instance administration only. */
  listUsers(): Promise<User[]>;
  /** Record activity without a read-modify-write of the whole row, so a
   *  heartbeat racing a password change can never resurrect the old hash. */
  touchUser(id: string, lastSeenAt: string): Promise<void>;
  /** Set (a new link) or clear (confirmed) emailPending alone, for the same
   *  reason as touchUser. */
  setEmailPending(id: string, pending: EmailPending | null): Promise<void>;
  /** Add a further address, waiting for `pending`'s link. False when the
   *  account is gone or has the address already (as its address or a
   *  further one). */
  addUserEmail(userId: string, email: string, pending: EmailPending, addedAt: string): Promise<boolean>;
  /** A new link for a further address still pending; false when it is not. */
  setUserEmailPending(userId: string, email: string, pending: EmailPending): Promise<boolean>;
  /** Confirm a further address. Atomic with the uniqueness check, so two
   *  accounts confirming one address, or a sign-up racing a confirmation,
   *  leave it with one account at most. */
  confirmUserEmail(userId: string, email: string): Promise<ConfirmEmailResult>;
  /** Take a further address off the account; false when it had none such. */
  removeUserEmail(userId: string, email: string): Promise<boolean>;
  /** Swap the account's address with a confirmed further address, in one
   *  step: the old address stays as a confirmed further one. False (nothing
   *  changed) unless both are confirmed. */
  makePrimaryEmail(userId: string, email: string): Promise<boolean>;
  /** The account with this confirmed further address. Pending ones never match. */
  findUserByExtraEmail(emailLower: string): Promise<User | null>;
  /** Disable (the time it happened) or enable (null) the account, writing
   *  that field alone. */
  setDisabled(id: string, disabledAt: string | null): Promise<void>;
  /** Remove the account and every row that exists only for it: its further
   *  addresses, sessions, reset links, access and refresh tokens, linked
   *  connections, sign-in links, its project list rows and review marks. Usage seconds stay,
   *  they make up the instance totals. The projects it owns and the shares
   *  naming it are the caller's to settle first. The account row goes last,
   *  so a removal cut short can be run again. */
  deleteUser(id: string): Promise<void>;

  // sessions (revocable). Every method takes the session id itself and
  // stores and finds its digest (secrets.ts).
  createSession(sid: string, userId: string, exp: number, createdAt: number, idToken?: string): Promise<void>;
  getSession(sid: string): Promise<SessionRow | null>;
  /** Move the session's expiry to `exp`, writing that field alone, and
   *  report whether it did. A session deleted meanwhile (sign-out, a
   *  password change, an administrator's disable) stays deleted, and an
   *  `exp` no later than the stored one changes nothing. */
  renewSession(sid: string, exp: number): Promise<boolean>;
  deleteSession(sid: string): Promise<void>;
  deleteSessionsForUser(userId: string): Promise<void>;

  // password-reset tokens, stored as their digest like sessions
  createReset(token: string, userId: string, exp: number): Promise<void>;
  getReset(token: string): Promise<ResetRow | null>;
  /** True for the one call that removed it: a link works once. */
  deleteReset(token: string): Promise<boolean>;
  /** Every reset link of the account: a new password ends them all. */
  deleteResetsForUser(userId: string): Promise<void>;
  /** Rewrite session and reset rows that a release before digests stored
   *  under the secret itself; returns how many. Run once at start. */
  sealLegacySecrets(): Promise<number>;

  // personal access tokens (looked up by SHA-256 digest on every bearer request)
  /** Also prunes OAuth-minted records (family != null) revoked for over a
   *  week. Expired-but-unrevoked ones must stay — the family's refresh token
   *  may be live and the record is the user's revoke handle. Hand-made tokens
   *  keep their audit trail. */
  createToken(t: TokenRecord): Promise<void>;
  getToken(id: string): Promise<TokenRecord | null>;
  getTokenByHash(hash: string): Promise<TokenRecord | null>;
  listTokensForUser(userId: string): Promise<TokenRecord[]>;
  updateToken(t: TokenRecord): Promise<void>;
  /** Set lastUsedAt alone. Bearer-request bookkeeping must not write a whole
   *  (possibly stale) record back — that could erase a concurrent revocation. */
  touchToken(id: string, lastUsedAt: string): Promise<void>;
  /** Revoke every access token minted in an OAuth family (refresh-token reuse, user revoke). */
  revokeTokensInFamily(family: string, revokedAt: string): Promise<void>;

  // OAuth clients (dynamic registration; capped, least-recently-used eviction)
  createOAuthClient(c: OAuthClient): Promise<void>;
  getOAuthClient(id: string): Promise<OAuthClient | null>;
  touchOAuthClient(id: string, lastUsedAt: string): Promise<void>;
  countOAuthClients(): Promise<number>;
  /** Delete the `n` clients with the oldest lastUsedAt. Returns how many were removed. */
  evictOldestOAuthClients(n: number): Promise<number>;
  /** Every registered client, most recently used first, then by id; both in code-unit order. */
  listOAuthClients(): Promise<OAuthClient[]>;
  /** Remove one registration. Reports whether it existed. Its tokens are
   *  not touched: revokeCredentialsForClient does that. */
  deleteOAuthClient(id: string): Promise<boolean>;

  // OAuth refresh tokens (looked up by SHA-256 digest at the token endpoint)
  createRefresh(r: RefreshTokenRecord): Promise<void>;
  getRefreshByHash(hash: string): Promise<RefreshTokenRecord | null>;
  /** Compare-and-set: flips usedAt only while it is null and the record is
   *  not revoked, and reports whether this call won. Two concurrent
   *  rotations of one token must see exactly one true — the loser is reuse. */
  markRefreshUsed(id: string, usedAt: string): Promise<boolean>;
  revokeRefreshFamily(family: string, revokedAt: string): Promise<void>;
  /** Revoke every access token and refresh token the user holds, hand-made
   *  and OAuth-minted alike. A refresh token outlives the revocation of its
   *  access token alone (RFC 7009), so walking the token list is not enough.
   *  An earlier revokedAt is kept. */
  revokeCredentialsForUser(userId: string, revokedAt: string): Promise<void>;
  /** Per client id, how many consents are live at `now`: families with a
   *  refresh token that is neither revoked nor expired. Covers clients that
   *  are not stored (metadata-document ids), with the name they connected
   *  under (the greatest in code-unit order when consents differ). Sorted by
   *  client id in code-unit order. */
  listOAuthConnections(now: string): Promise<OAuthConnectionCount[]>;
  /** Revoke every refresh token issued to `clientId` and every access token
   *  in those families, for all users. Returns how many families it ended.
   *  An earlier revokedAt is kept. */
  revokeCredentialsForClient(clientId: string, revokedAt: string): Promise<number>;

  // project metadata
  readMeta(id: string): Promise<ProjectMeta | null>;
  /** Writes the whole record: for a project that is being created. A change
   *  to one that exists goes through updateMeta, or it undoes what was
   *  written since the record was read (a revoked link, a removed member). */
  writeMeta(meta: ProjectMeta): Promise<void>;
  listMeta(): Promise<ProjectMeta[]>;
  deleteMeta(id: string): Promise<void>;
  /** Add one entry to a project's share list in a single write that keeps
   *  the rest of the metadata, the rest of `share` included: two accepts
   *  landing together must both stay. False when the project does not exist. */
  addShareEntry(projectId: string, entry: string): Promise<boolean>;
  /** Read, change and write one project's metadata with no other write in
   *  between: `change` returns the metadata to store, or null to store
   *  nothing. Resolves to what is stored afterwards, null when the project
   *  does not exist. `change` must not await. */
  updateMeta(id: string, change: (meta: ProjectMeta) => ProjectMeta | null): Promise<ProjectMeta | null>;

  // review comments (stored per project)
  loadComments(projectId: string): Promise<Comment[]>;
  /** Replaces the whole list. Only for a list no one else writes (the copy from
   *  JSON files): a change to what is stored goes through updateComments. */
  saveComments(projectId: string, list: Comment[]): Promise<void>;
  /** Read, change and write a project's comments with no other write in
   *  between, on Postgres also none by another server. `change` gets the list
   *  ([] when there is none) and returns the one to store, or null to store
   *  nothing; when it throws, nothing is stored and the error is the
   *  caller's. `change` must not await. False, and `change` not called, when
   *  the project does not exist. */
  updateComments(projectId: string, change: (list: Comment[]) => Comment[] | null): Promise<boolean>;
  /** Purge; called when the project itself is deleted, after its metadata. */
  deleteComments(projectId: string): Promise<void>;

  // agent-review marks: how far each user has been shown Claude's commits
  getProjectVisit(userId: string, projectId: string, branch: string): Promise<ProjectVisit | null>;
  /** Every mark of one person, in all projects and under all keys. */
  listProjectVisitsOf(userId: string): Promise<ProjectVisit[]>;
  setProjectVisit(v: ProjectVisit): Promise<void>;
  /** Purge a project's marks; called when the project itself is deleted. */
  deleteProjectVisits(projectId: string): Promise<void>;
  /** The accounts with a mark in the project. */
  listProjectVisitors(projectId: string): Promise<string[]>;
  /** Remove one person's marks in the project: their access ended. */
  deleteProjectVisitsOf(userId: string, projectId: string): Promise<void>;
  /** Remove everyone's row under exactly this `branch` key. */
  deleteProjectVisitsAt(projectId: string, branch: string): Promise<void>;

  // project list: each person's opens and removals
  listProjectOpens(userId: string): Promise<ProjectOpen[]>;
  getProjectOpen(userId: string, projectId: string): Promise<ProjectOpen | null>;
  /** When each project was last opened, by whoever opened it last. */
  lastProjectOpens(): Promise<Map<string, string>>;
  /** Insert or update at, branch and hidden; the row's tags stay as stored. */
  setProjectOpen(o: ProjectOpen): Promise<void>;
  /** Set the row's tags alone, creating the row (never opened, not hidden)
   *  when there is none. An empty list stores none. */
  setProjectTags(userId: string, projectId: string, tags: string[]): Promise<void>;
  deleteProjectOpen(userId: string, projectId: string): Promise<void>;
  /** Point every open of `branch` at main; called when the branch is deleted. */
  resetProjectOpenBranch(projectId: string, branch: string): Promise<void>;
  /** Purge a project's opens; called when the project itself is deleted. */
  deleteProjectOpens(projectId: string): Promise<void>;

  // project list: last edit and last typeset per branch
  listProjectActivity(): Promise<ProjectActivity[]>;
  /** Keeps whichever of the stored and the given edit is newer (by `at`), so
   *  a late write of an older value (a history backfill) never wins. */
  setLastEdit(projectId: string, lastEdit: LastEdit): Promise<void>;
  /** setLastEdit for many projects at once (the history backfill), same rule per row. */
  setLastEdits(entries: Array<{ projectId: string; lastEdit: LastEdit }>): Promise<void>;
  /** Record a branch's last typeset; null forgets it (the branch was deleted). */
  setCompileMark(projectId: string, branch: string, mark: CompileMark | null): Promise<void>;
  /** Purge; called when the project itself is deleted. */
  deleteProjectActivity(projectId: string): Promise<void>;

  // invitations: staged shares, keyed by their link id
  /** Insert or replace by id. */
  setInvitation(inv: Invitation): Promise<void>;
  getInvitation(id: string): Promise<Invitation | null>;
  /** A project's invitations, oldest first. */
  listProjectInvitations(projectId: string): Promise<Invitation[]>;
  /** Invitations to any of `to` (addresses and iDs as stored), oldest first. */
  listInvitationsTo(to: string[]): Promise<Invitation[]>;
  /** Compare-and-set: moves a pending invitation to `status` and reports
   *  whether this call did. An accept racing a decline or a withdrawal must
   *  see exactly one winner. */
  settleInvitation(id: string, status: 'accepted' | 'declined' | 'withdrawn', at: string): Promise<boolean>;
  /** Set the given fields alone, and only while the invitation is pending,
   *  reporting whether it was: a resend or a mail racing an accept must not
   *  write a stale copy over the answer. */
  updatePendingInvitation(id: string, fields: { expiresAt?: string; emailedAt?: string }): Promise<boolean>;
  deleteInvitation(id: string): Promise<void>;
  /** Purge; called when the project itself is deleted. */
  deleteProjectInvitations(projectId: string): Promise<void>;

  // compile-time usage metering: seconds consumed per (user, month YYYY-MM)
  getUsageSeconds(userId: string, month: string): Promise<number>;
  addUsageSeconds(userId: string, month: string, seconds: number): Promise<void>;
  /** Instance-wide compile seconds for a month, across every user. */
  totalUsageSeconds(month: string): Promise<number>;

  // single sign-on identities connected to accounts (Sign-in methods)
  /** Insert; false, writing nothing, when the subject is linked already or
   *  the account has a link for that provider. */
  createSignInLink(l: SignInLink): Promise<boolean>;
  findSignInLink(subject: string): Promise<SignInLink | null>;
  /** The account's links, oldest first. */
  listSignInLinks(userId: string): Promise<SignInLink[]>;
  /** False when the account had no link for the provider. */
  deleteSignInLink(userId: string, provider: string): Promise<boolean>;

  // per-user external connections (e.g. a GitHub access token). Secrets — kept
  // in the secrets store, never in the compiler-visible projects dir.
  getConnection(userId: string, provider: string): Promise<Record<string, unknown> | null>;
  setConnection(userId: string, provider: string, data: Record<string, unknown>): Promise<void>;
  deleteConnection(userId: string, provider: string): Promise<void>;
  /** Every connection as stored, its keys still sealed where they are (vault.ts). */
  listConnections(): Promise<Array<{ userId: string; provider: string; data: Record<string, unknown> }>>;
  /** Rewrites what holds connections and project metadata, so that no earlier
   *  version of a row is left in the file. Best effort: a failure is logged. */
  dropFreed(): Promise<void>;
}
