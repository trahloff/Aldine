import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { NotStoredError } from './diskerror.js';
import { cloneWithinLimits, ImportTooLargeError, ImportTimeoutError } from './repoimport.js';
import * as zotero from './zotero.js';
import * as zoteroOAuth from './zotero-oauth.js';
import { countsFromTop, pathInSource } from './topfolder.js';
import { bibLoadState, addBibLoad, referenceTarget, paperBibFormat } from './bibload.js';
import { runnerConfigured, runnerAllowed, mayRunIn, commandProblem, enqueue, queueProblem, jobView, lastJob, stopJob } from './runner.js';
import { compileProject, compileStatus, lastPdfOnDisk, documentPathProblem, synctexLookup, formatText, type FormatRefusal, forgetPdfUrls, compilerInfo, typesetsSettled, withBranchTypesetsClosed, isBranchClosed, stopTypeset, CompilerUnavailableError } from './compile.js';
import * as usage from './usage.js';
import { EDIT_ALLOWANCE_BYTES, storageRefusal, storageUsageFor, type StorageAction } from './storage.js';
import * as remotes from './remotes.js';
import * as remotesync from './remotesync.js';
import * as gitlab from './gitlab.js';
import { provisioningEnabled, provisionProject, deprovisionProject, rootGroup, withinRoot, type DeprovisionResult } from './provision.js';
import { scheduleAutopush, cancelAutopush, lastPushedHead } from './autopush.js';
import { autopullStatus, closedMs, resetAutopull, retryFailedAutopulls } from './autopull.js';
import { latePush, pullIntoEditors, resetEditorsToRemote, switchEditorsTo, underDocs } from './pull.js';
import { pruneImages, restoreImage, saveImage } from './undoImages.js';
import { plainFailure, explainGitFailure, explainCreateRepoFailure, explainChangeRequestFailure, explainRepoReadFailure, noAnswer } from './sync-errors.js';
import { betweenRewrites, mayGiveUp, outlivedRewrite, ProjectShutError, settledOrShut, unlessShutError } from './rewriting.js';
import { flushBranchDocs, refreshBranchDocsFromDisk, signalCommitted, bumpFilesSignal, evictDoc, evictTree, holdForDeletion, placeDocs, docHasClient, scheduleCommit, closeProjectConnections, markPathsChanged, markTreeChanged, contentVersion, fileVersion, versionConflict, applySuggestionToDoc, protectedProjects, agentSessionActive, docView, withCrlf, commentText, anchorsAt, bumpCommentsSignal, signalThread } from './collab.js';
import { publishProjectEvent } from './events.js';
import { trashProject, restorableUntil } from './trash.js';
import { noteEdit, editorOf, forgetBranch, activitySnapshot, backfillLastEdits } from './activity.js';
import type { ProjectActivity } from './db/types.js';
import { noteMoved, trailsOf, type MovedBy } from './movedFiles.js';
import { db } from './db/index.js';
import { listPlugins, pluginAssetPath } from './plugins.js';
import { listThemes } from './themes.js';
import { listAllTemplates, resolveTemplateSeed, type TemplateSeed } from './templates.js';
import { warmVenueCache } from './catalog.js';
import { PersonalRepoError, addPersonalRepo, loadPersonalRepos, personalLimit, personalStates, personalView, removePersonalRepo, startTemplateRepoRefresh, syncAllTemplateRepos, syncPersonalRepos, templateRepoStates, templateVisibleTo } from './templaterepos.js';
import { addReference, fetchBibEntry, searchWorks } from './references.js';
import { OutsideOffError, outsideOff } from './outside.js';
import { registerReferenceCheckRoutes } from './refcheck-routes.js';
import { registerPresubmissionRoutes } from './presubmission-routes.js';
import { settings as pdfCheckSettings } from './pdfcheck.js';
import { isMarksPath, MARKS_FILE } from './presubmission-marks.js';
import { lintWarnings } from './results-lint.js';
import { isVerifiedPath, VERIFIED_FILE } from './refcheck.js';
import { bibIndex, labelIndex, wordCount } from './indexes.js';
import { unzip, zipEntryCount, ZipError } from './unzip.js';
import { IMPORT_LIMIT } from './importlimit.js';
import { archiveFolderName, branchArchive } from './archive.js';
import { currentSubmission, jobView as submissionView, startSubmission, submissionJob, SUBMISSION_FILE_RE } from './submission.js';
import { ACCESSIBLE_FILE_RE, ACCESSIBLE_OFF, ACCESSIBLE_WAITS, ACCESSIBLE_WAITS_HERE, accessibleJob, accessibleOff, accessibleOffer, accessibleView, currentAccessible, followAccessible, joinAccessible, latestAccessible, leaveAccessible, olderThanSource, startAccessible, waitsForAccessible } from './accessible.js';
import { ADDED_STYLES, CHANGES_FILE_RE, changesJob, changesView, currentChanges, DELETED_STYLES, startChanges, type AddedStyle, type DeletedStyle } from './changes.js';
import { guessRoot, detectRoot, adoptRootIfUnset, detectBranchEngine } from './root.js';
import { config } from './config.js';
import { detectEngine, decodeText } from './detect.js';
import { multipartBoundary, parseMultipart } from './multipart.js';
import { aiAutoFix, aiConfigured, aiModel, diagnose } from './ai.js';
import * as comments from './comments.js';
import { ALREADY_RESOLVED, ALREADY_UNDONE, madeForOtherWords, anchorFrom, appliedAt, isCertain, notApplied, onItsWords, placeOf, shownAt, touched, whyNot, withPlaces } from './commentPlaces.js';
import { excerpt } from './excerpt.js';
import { askDecision, byBlocking, decide, DecisionError, isOpen as isOpenDecision, keepDecisions, readDecision, type Choice } from './decisions.js';
import { attesterOf } from './attestation-read.js';
import { canDecide, earlierNamesHere, projectPeople, mentionedIn, collaboratorAccounts } from './people.js';
import { notifyComment } from './commentmail.js';
import * as auth from './auth.js';
import { isSealed } from './db/vault.js';
import * as oauth from './oauth.js';
import { issuerIsLoopback, oidcLogoutRedirect } from './oidc.js';
import { LdapRefused, LdapTooMany, LdapUnavailable, ldapSignIn } from './ldap.js';
import { SamlFailed, acceptResponse, isSamlHint, samlLogoutRedirect, samlServiceProvider, serviceProviderMetadata } from './saml.js';
import { SAML_RESPONSE_MAX } from './saml-shape.js';
import { readAvatar, syncAvatar } from './avatars.js';
import { instance } from './instance.js';
import { logRefusal, logSignIn } from './signinlog.js';
import * as email from './email.js';
import { assistantsMayAccept, canAccess, canEdit, isAdmin, isMember, isOwner, listingAccess, ownerName, PERSON_ACCEPTS, roleOf, type ListAccess } from './authz.js';
import { ADDRESS_LINK_ID, LINK_ID_RE, isGuestId, LINK_TOKEN_RE, MAX_ACTIVE_LINKS, MAX_LINK_LABEL, MAX_LINK_MEMBERS, anyActiveLink, isShareRole, linkActive, linkByToken, linkExpired, linksOf, newLinkId, newLinkToken, ownerLinkView, pruneLinks, rolesOf, type ShareLink, type ShareRole } from './sharelinks.js';
import { noteActivity, registerAdminRoutes } from './admin.js';
import { registerAccountRoutes, endSockets } from './account.js';
import { cleanGuestName, clearGuestCookie, guestCookie, guestCookieWithout, guestDisplayName, guestEntry, guestFromRequest, guestRenewal, newGuestId } from './guest.js';
import { commentNews, fileDiff, forgetBranchMarks, keepMark, markLooked, markReviewed, pruneMarks, sinceVisit } from './since.js';
import { loginLimiter, registerLimiter, signInBackoff, ldapBackoff, ldapStrangerBackoff, samlLimiter, samlTotalLimiter, samlCost, confirmResendLimiter, addressLimiter, aiLimiter, refLimiter, visitLimiter, guestJoinLimiter, guestLinkLimiter, compileGate, compileLimiter, formatLimiter, runnerLimiter, templateRepoLimiter, searchLimiter, replaceLimiter, copyLimiter, inviteLimiter, shareLimiter, shareBurst, clientKey } from './ratelimit.js';
import { invitationMail, newInvitationId, inviteExpiry, stateOf, recipientKeys, isOrcidId, isEmailAddress, normalizeEntry, INVITE_ID_RE, type InviteReport } from './invites.js';
import { searchProject, replaceInProject, SearchError, type ReplaceBody } from './search.js';
import { below, nameKey, safeJoin, isTextFile, rawFileType, RAW_FILE_CSP, importPath, wrapperFolder, isHiddenPath, optionLikePath, cleanCommitMessage, overlongPath, pathConflict, seedError, newId, rootSiblingPath, BRANCH_RE, PROJECT_ID_RE, invalidRootFile, invalidBranchName, publicBase } from './util.js';
import { registerOAuth } from './oauth/routes.js';
import { registerRequestGuards } from './requestguard.js';
import { verifyOutputSignature, isOutputPath } from './output-signing.js';
import { projectThumb, readThumbImage, etagMatches } from './thumbnail.js';
import { readTemplatePreview, withPreviews } from './templatepreviews.js';
import { cleanTag, normalizeTags, renameIn, tagsOf } from './projecttags.js';

type Q = { branch?: string; path?: string; name?: string; force?: string };

/** Whether a file route's path names a file or folder inside the project.
 *  '.', './' and an absolute path name none: the first two resolve to the
 *  branch directory, which on main is the repository with its .git. */
const namesEntry = (rel: unknown) => typeof rel === 'string' && importPath(rel) !== null;
const NOT_AN_ENTRY = 'Path must name a file or folder in the project';
const NAME_TOO_LONG = 'The name is too long for the server’s disk';
const nameTooLong = (err: unknown) => (err as NodeJS.ErrnoException)?.code === 'ENAMETOOLONG';

/**
 * The /api/projects/:id routes an access token may use besides reads: the
 * project's content and settings (files, typesetting, commits and reverts, a
 * new branch, references, comments, restoring from the trash). Sharing,
 * ownership, trash and purge, the remote and Zotero links, merging, deleting
 * a branch and the AI fix take a browser session (docs/AGENT_API.md, "What it
 * cannot do"); so does every route not listed here. Reads exclude remote/*
 * and github/*: those call the provider with the stored connection. Keyed
 * by method and registered route pattern, never by the raw URL.
 */
const TOKEN_PROJECT_WRITES = new Set([
  'PATCH /api/projects/:id',
  'POST /api/projects/:id/restore',
  'PUT /api/projects/:id/file',
  'POST /api/projects/:id/file/rename',
  'DELETE /api/projects/:id/file',
  'POST /api/projects/:id/compile',
  'POST /api/projects/:id/synctex',
  'POST /api/projects/:id/branches',
  'POST /api/projects/:id/commit',
  'POST /api/projects/:id/revert',
  'POST /api/projects/:id/references/add',
  'POST /api/projects/:id/zotero/sync',
  'POST /api/projects/:id/comments',
  'POST /api/projects/:id/comments/:cid/reply',
  'POST /api/projects/:id/comments/:cid/resolve',
  'POST /api/projects/:id/comments/:cid/accept',
  'DELETE /api/projects/:id/comments/:cid',
]);
/** The person-marks file a write names, if any: references.verified (refcheck.ts) or submission.checked (presubmission.ts). A mark must be a person's own, so no token writes either, not even its owner's. */
/** Commits one revert may name. */
const MAX_REVERT_HASHES = 200;
const marksFileOf = (rel: unknown): string | null => (isVerifiedPath(rel) ? VERIFIED_FILE : isMarksPath(rel) ? MARKS_FILE : null);
async function touchesPersonMarks(req: any, projectId: string): Promise<string | null> {
  const b = req.body ?? {};
  const q = req.query ?? {};
  for (const p of [b.path, b.from, b.to, b.file, q.path]) { const f = marksFileOf(p); if (f) return f; }
  if (req.routeOptions.url === '/api/projects/:id/comments/:cid/accept') {
    const c = await comments.getComment(projectId, req.params.cid).catch(() => null);
    return c ? marksFileOf(c.file) : null;
  }
  // a revert writes what the reverted commits touched: a removed mark brought back, an attested one taken away
  if (req.routeOptions.url === '/api/projects/:id/revert' && Array.isArray(b.hashes)) {
    for (const h of b.hashes.slice(0, MAX_REVERT_HASHES)) {
      if (typeof h !== 'string') continue;
      for (const f of await gitops.pathsOfCommit(projectId, h)) { const m = marksFileOf(f); if (m) return m; }
    }
  }
  return null;
}

function tokenMayUseProjectRoute(method: string, route: string | undefined): boolean {
  if (!route) return false;
  if (method === 'GET' || method === 'HEAD') return !/^\/api\/projects\/:id\/(remote|github)\//.test(route);
  return TOKEN_PROJECT_WRITES.has(`${method} ${route}`);
}

/**
 * Current user for a request. Resolved once per request by an onRequest hook
 * (which awaits the async datastore) and cached on the request, so the many
 * call sites stay synchronous.
 */
function reqUser(req: any): auth.PublicUser | null {
  return req._user ?? null;
}

/** A commit identity under `name`, with the account's own commit email when
 *  it set one. Never looked up by name: names are not unique. */
function accountAuthor(u: auth.PublicUser, name: string): gitops.CommitAuthor {
  const safe = gitops.commitSafeName(name);
  return u.commitEmail ? { name: safe, email: u.commitEmail } : safe;
}

/** Whom "since you last looked" is kept for: a signed-in person, not a token or a guest. */
const looker = (req: any): auth.PublicUser | null => (auth.AUTH_ENABLED && !req._tokenScope && !reqUser(req)?.guest ? reqUser(req) : null);

/** The save that takes `paths` names the signed-in person. To be called in the
 *  tick of the write, or a save in between takes the bytes without the name. */
function signNextSave(req: any, branch: string, paths: string[]): void {
  const u = reqUser(req);
  if (u?.name) gitops.noteWriters(req.params.id, branch, paths, { id: u.id, name: u.name, ...(u.commitEmail ? { email: u.commitEmail } : {}) });
}

/** Files one question about a moved file reads the document of, latest first. */
const MOVED_LOOKS = 20;
/** Who renames or deletes, for the tabs that have the file open. Without accounts, the name the browser goes by. */
function movedBy(req: any, author: unknown): { by?: MovedBy } {
  const u = reqUser(req);
  if (u) return { by: { id: u.id, ...(u.guest ? { name: u.name } : {}), ...(req._tokenScope ? { token: true as const } : {}) } };
  const name = !auth.AUTH_ENABLED && typeof author === 'string' ? gitops.commitSafeName(author).slice(0, 100) : '';
  return name ? { by: { name } } : {};
}

/** The signed-in person as the author of a commit their request makes. */
function reqAuthor(req: any): gitops.CommitAuthor | undefined {
  const u = reqUser(req);
  return u?.name ? accountAuthor(u, u.name) : undefined;
}

/** Validate an email/password body before it reaches auth (avoids leaking
 *  internal TypeErrors on malformed requests, and caps lengths). Returns an
 *  error message, or null when the shape is acceptable. */
function badCredentials(body: { email?: unknown; password?: unknown } | undefined): string | null {
  const email = body?.email, password = body?.password;
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return 'Email and password are required';
  }
  if (email.length > 254) return 'Email is too long';
  if (password.length > 1024) return 'Password is too long';
  return null;
}

function oauthProviders(): Array<{ id: string; label: string; form?: { placeholder: string } }> {
  return oauth.configuredProviders().map((p) => ({ id: p.id, label: p.label, ...(p.form ? { form: p.form } : {}) }));
}
/** Last HEAD we successfully pushed per project — lets auto-sync skip a no-op
 *  network push. In-memory (single-node); cleared on restart → push-when-unsure. */

/** Raw ZIP size the import route accepts (importlimit.ts); the web import dialog reads it from /api/auth/me. */
export const IMPORT_MAX_ZIP_BYTES = IMPORT_LIMIT.zipBytes;
const mb = (bytes: number) => Math.round(bytes / (1024 * 1024));

/** Collaborators and open invitations a project holds at most, together. */
const MAX_SHARE_ENTRIES = 50;

/** Engines the compiler distinguishes; anything else silently became pdflatex. */
export const ENGINES = ['pdf', 'xelatex', 'lualatex'] as const;

async function publicMeta(meta: store.ProjectMeta, user?: auth.PublicUser | null) {
  const { zotero: z, ownerId, share, github: _legacy, remote: _remote, autopushFailure: _autopushFailure, ...rest } = meta;
  // Older web bundles read `github`; emit it alongside `remote` for github links
  // until the next release, then it goes.
  const link = store.remoteLink(meta);
  // The collaborator roster is the owner's private list of invitee email
  // addresses — never hand it to the other people who can open the project
  // (link visitors most of all). Everyone else sees the mode only.
  const owner = user !== undefined && isOwner(meta, user);
  return {
    ...rest,
    agentAccept: assistantsMayAccept(meta),
    share: share && shareView(meta, owner),
    ownerId,
    ownerName: await ownerName(meta),
    remote: link,
    /** The server's ALDINE_PDF_CHECK, what `pdfCheck` absent means (off hides the project setting). */
    pdfCheckDefault: pdfCheckSettings().mode,
    github: link?.provider === 'github' ? link : undefined,
    isOwner: user !== undefined ? isOwner(meta, user) : undefined,
    isMember: user !== undefined ? isMember(meta, user) : undefined,
    // False for "Can review" and "Can view": the editor opens read-only.
    canEdit: user !== undefined ? canEdit(meta, user) : undefined,
    role: user !== undefined ? roleOf(meta, user) ?? undefined : undefined,
    guest: user?.guest,
    zotero: z ? {
      libraryPrefix: z.libraryPrefix,
      collectionKey: z.collectionKey,
      bibFile: z.bibFile,
      lastSyncedAt: z.lastSyncedAt,
      username: z.username,
      libraryName: z.libraryName,
      collectionName: z.collectionName,
    } : null,
    thumb: await projectThumb(meta),
  };
}

/** The share as a response carries it. `mode` says whether some link lets
 *  people in, as before 1.17. Only the owner sees the roster, the roles and
 *  the links with their tokens; revoked links are not shown at all. */
function shareView(meta: store.ProjectMeta, owner: boolean) {
  const mode = anyActiveLink(meta) ? 'link' as const : 'private' as const;
  if (!owner) return { mode, collaborators: [] as string[] };
  const roles = rolesOf(meta);
  const links = linksOf(meta).filter((l) => !l.revokedAt).map(ownerLinkView);
  return { mode, collaborators: meta.share?.collaborators ?? [], ...(Object.keys(roles).length ? { roles } : {}), ...(links.length ? { links } : {}) };
}

/** Whose project list a request reads and writes: the account, or with
 *  accounts off the one implicit user. */
const listUserId = (user: auth.PublicUser | null) => user?.id ?? 'local';

/** A project list row: the project, plus what the list says about the
 *  caller's relation to it and its work. The typeset shown is the one of the
 *  branch the caller last had open. */
async function projectRow(meta: store.ProjectMeta, user: auth.PublicUser | null, open: store.ProjectOpen | null, activity: ProjectActivity | undefined, access: ListAccess) {
  const opened = open?.at ? { at: open.at, branch: open.branch || 'main' } : null;
  const branch = opened?.branch ?? 'main';
  const mark = activity?.compile[branch];
  return {
    ...(await publicMeta(meta, user)),
    lastEdit: activity?.lastEdit ?? null,
    opened,
    compile: mark ? { ...mark, branch } : null,
    thumb: await projectThumb(meta, branch),
    access,
    tags: open?.tags ?? [],
  };
}

/**
 * Guards for routes the global preHandler's canAccess is too weak for. Link
 * mode says "anyone signed in with the link can edit" — the document, not the
 * project. Reconfiguring it, or reaching through it into the owner's linked
 * Zotero/GitHub accounts, needs membership or ownership. Both return null
 * after replying 403, so callers do: `const meta = await requireX(...); if
 * (!meta) return;`
 */
async function requireMember(req: any, reply: any, action: string): Promise<store.ProjectMeta | null> {
  const meta = await store.readMeta(req.params.id);
  if (!isMember(meta, reqUser(req))) {
    reply.code(403).send({ error: `Only the owner and collaborators can ${action}` });
    return null;
  }
  return meta;
}

/** What a person who may not edit (authz.roleOf) may still send: building
 *  the document, their own project list and copy (like downloading it),
 *  and, with "review", review comments. Every other write answers
 *  VIEW_ONLY, so a route added later is closed to them until it is listed here. */
const VIEWER_WRITES = new Set([
  '/api/projects/:id/compile', '/api/projects/:id/synctex', '/api/projects/:id/submission', '/api/projects/:id/changes-pdf', '/api/projects/:id/accessible', '/api/projects/:id/accessible/:job/leave',
  '/api/projects/:id/opened', '/api/projects/:id/listing', '/api/projects/:id/copy', '/api/projects/:id/tags',
  '/api/projects/:id/agent-activity/seen', '/api/projects/:id/since-visit/seen',
]);
/** Not held back by a pull: a typeset waits for it itself, where a stop
 *  reaches it, and the other two read and write no file. */
const TYPESET_ROUTES = new Set(['/api/projects/:id/compile', '/api/projects/:id/compile/stop', '/api/projects/:id/compile-status']);
const REVIEWER_WRITES = new Set([
  ...VIEWER_WRITES,
  '/api/projects/:id/comments', '/api/projects/:id/comments/:cid/reply', '/api/projects/:id/comments/:cid/resolve', '/api/projects/:id/comments/:cid',
  '/api/projects/:id/comments/:cid/assign', '/api/projects/:id/comments/:cid/attach',
]);
/** Reads closed to viewers: they reach the owner's linked accounts only to
 *  change the document (a citation search inserts what it finds). */
const VIEWER_READS_REFUSED = new Set(['/api/projects/:id/zotero/search']);
const roleMay = (role: ShareRole, method: string, route: string | undefined) => role === 'edit' || (method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
  ? !VIEWER_READS_REFUSED.has(route ?? '')
  : (role === 'review' ? REVIEWER_WRITES : VIEWER_WRITES).has(route ?? ''));
/** What a guest (guest.ts) may reach at all, before their link's role
 *  narrows it further (roleMay): their project's text, comments, history
 *  and latest PDF, the accessible one too. Never a typeset or another use of the compiler, nor
 *  anything an account has (lists, copies, settings, branches, remotes,
 *  linked accounts, sharing), so a route added later is closed to guests
 *  until it is listed here. */
const GUEST_ROUTES = new Set([
  ...['', '/files', '/file', '/file/moved', '/comments', '/output', '/output/exists', '/accessible', '/compile-status', '/labels', '/bib', '/search', '/wordcount',
    '/branches', '/branches/unmerged', '/log', '/git-tags', '/changes', '/commit/:hash/diff', '/diff-baseline', '/baseline-changes', '/memory/warnings', '/thumbnail', '/archive',
  ].map((r) => `GET /api/projects/:id${r}`),
  ...['/synctex', '/comments', '/comments/:cid/reply', '/comments/:cid/resolve', '/comments/:cid/accept', '/comments/:cid/accept/undo', '/comments/:cid/attach', '/file/rename', '/replace', '/commit'].map((r) => `POST /api/projects/:id${r}`),
  'DELETE /api/projects/:id/comments/:cid', 'PUT /api/projects/:id/file', 'DELETE /api/projects/:id/file',
]);
const guestMay = (method: string, route: string | undefined) => GUEST_ROUTES.has(`${method === 'HEAD' ? 'GET' : method} ${route ?? ''}`);
const GUEST_NO_TYPESET = 'Guests see the PDF the others typeset and cannot typeset it themselves. Sign in to typeset.';
const GUEST_REFUSED = 'Guests cannot do this. Sign in or create an account to do it.';
const GUEST_ENDED = 'Your guest access to this project has ended: the owner turned the link off, it expired, or it no longer admits guests. Ask the owner for a new link.';
const VIEW_ONLY = 'You can view this project, not change it. Ask its owner for edit access.';
const REVIEW_ONLY = 'You can review this project: comment and suggest changes, not change it. Ask its owner for edit access.';

/** The Zotero link runs on the owner's own API key: an account an
 *  administrator disabled lends it to nobody. */
async function ownerDisabled(meta: store.ProjectMeta): Promise<boolean> {
  return !!meta.ownerId && !!(await auth.getUser(meta.ownerId).catch(() => null))?.disabledAt;
}
const ZOTERO_OWNER_DISABLED = 'The owner\'s account is disabled, so the project\'s Zotero library cannot be used.';

async function requireOwner(req: any, reply: any, action: string): Promise<store.ProjectMeta | null> {
  const meta = await store.readMeta(req.params.id);
  if (!isOwner(meta, reqUser(req))) {
    reply.code(403).send({ error: `Only the owner can ${action}` });
    return null;
  }
  return meta;
}

/** Answers 402 and returns true when `ownerId` has no room for `incoming`
 *  more bytes (storage.ts); `user` is who asks. */
async function storageFull(reply: any, ownerId: string | undefined, user: auth.PublicUser | null, incoming: number, action: StorageAction): Promise<boolean> {
  const refusal = await storageRefusal(ownerId, user?.id, incoming, action);
  if (refusal) reply.code(402).send(refusal);
  return !!refusal;
}
const seedBytes = (files: Record<string, string | Buffer> | undefined) =>
  files ? Object.values(files).reduce((n, c) => n + Buffer.byteLength(c), 0) : 0;

/** `url` when it is an http(s) address, else ''. */
export const webUrlOrEmpty = (url: unknown): string => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : '');

/** A repository as typed or pasted into the import search: `owner/repo`, a
 *  name, or the repository's web or clone URL, reduced to its path (a
 *  GitHub /tree/… or GitLab /-/… suffix dropped). */
export function repoQuery(raw: unknown): string {
  let q = String(raw ?? '').trim().slice(0, 200);
  const url = q.match(/^https?:\/\/[^/]+\/(.+)$/) || q.match(/^(?:ssh:\/\/)?git@[^:/]+[:/](.+)$/);
  if (url) q = url[1].replace(/\/-\/.*$/, '').replace(/\/(tree|blob|pulls?|issues|merge_requests)(\/.*)?$/, '');
  return q.replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
}
export async function registerRoutes(app: FastifyInstance): Promise<void> {
  registerRequestGuards(app);
  app.get('/api/health', async (req, reply) => {
    try {
      await db().check?.();
    } catch (err) {
      req.log.error({ err }, 'datastore unreadable');
      return reply.code(503).send({ ok: false, name: 'aldine', error: 'The datastore cannot be read; the server log names the file' });
    }
    return { ok: true, name: 'aldine' };
  });

  // Showcase projects (ALDINE_PROTECTED_PROJECTS): every visitor may read and
  // typeset them, nobody may change them — a public demo's sample paper must
  // survive launch-day traffic. The collab websocket enforces the same rule
  // via read-only connections (collab.ts onConnect). Decided on the decoded
  // :id and the matched route pattern, which are what the handler acts on.
  if (protectedProjects.size) {
    app.addHook('preHandler', async (req, reply) => {
      if (req.method === 'GET' || req.method === 'HEAD') return;
      const id = (req.params as { id?: string } | undefined)?.id;
      const route = req.routeOptions.url;
      if (id === undefined || !route?.startsWith('/api/projects/:id') || !protectedProjects.has(id)) return;
      if (route === '/api/projects/:id/compile' || route === '/api/projects/:id/synctex') return; // reading the doc includes building it
      // The caller's own list and a copy of their own leave the showcase as it is.
      if (route === '/api/projects/:id/opened' || route === '/api/projects/:id/listing' || route === '/api/projects/:id/tags' || route === '/api/projects/:id/copy') return;
      return reply.code(403).send({ error: 'This is a read-only showcase project — create your own to try editing.' });
    });
  }

  // ---------- auth (env-gated) ----------
  // mcpEnabled/publicUrl let the Agent access card say whether the connector
  // URL it shows is served at all, and whether claude.ai could reach it.
  // sendsEmail: confirmation and reset links go out by mail; without it they
  // are in the server log for the operator to pass on. signup: ALDINE_SIGNUP,
  // so the sign-up form can say up front that new accounts wait for approval.
  app.get('/api/auth/me', async (req) => {
    const user = reqUser(req);
    return {
      authEnabled: auth.AUTH_ENABLED, passwordAuth: !auth.SSO_ONLY, user, providers: oauthProviders(), admin: !!user && isAdmin(user),
      runner: runnerAllowed(user),
      mcpEnabled: process.env.ALDINE_MCP === '1', mcpSync: process.env.ALDINE_MCP === '1' && process.env.ALDINE_MCP_SYNC === '1', publicUrl: config.publicUrl || null, sendsEmail: sendsEmail(), signup: auth.SIGNUP_MODE,
      importMaxMb: IMPORT_LIMIT.mb,
      // ALDINE_OUTSIDE_SERVICES=off: no literature search, no Zotero
      outside: !outsideOff(),
      // ALDINE_TOUR=0: no onboarding tour, no offer and no way to start it
      tour: process.env.ALDINE_TOUR !== '0',
      accessible: accessibleOffer(),
    };
  });

  // The guest this browser is in project `?project=` without an account
  // (guest.ts), or null.
  app.get<{ Querystring: { project?: string } }>('/api/auth/guest', async (req, reply) => {
    const project = req.query.project;
    if (reqUser(req) || !auth.AUTH_ENABLED || typeof project !== 'string' || !PROJECT_ID_RE.test(project)) return { guest: null };
    const g = await guestFromRequest(req.headers.cookie, project);
    if (!g || g === 'ended') return { guest: null };
    const renew = guestRenewal(req.headers.cookie);
    if (renew) reply.header('set-cookie', renew);
    return { guest: { projectId: project, id: g.id, name: g.name } };
  });

  // A signed-in person's profile picture, the server's own copy (avatars.ts).
  // Any account may load any other's: ids are random, and co-authors on a
  // project see each other's pictures through presence.
  app.get<{ Params: { userId: string } }>('/api/users/:userId/avatar', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'not found' });
    if (!reqUser(req)) return reply.code(401).send({ error: 'Sign in required' });
    const a = readAvatar(req.params.userId);
    if (!a) return reply.code(404).send({ error: 'No picture' });
    return reply
      .header('content-type', a.type)
      .header('cache-control', 'private, max-age=86400')
      .header('etag', `"${a.v}"`)
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .send(a.bytes);
  });

  // The operator's logo (instance.ts), for the sign-in page too: no sign-in needed.
  app.get<{ Params: { theme?: string } }>('/api/instance/logo/:theme?', async (req, reply) => {
    if (req.params.theme !== undefined && req.params.theme !== 'dark') return reply.code(404).send({ error: 'not found' });
    const logo = (req.params.theme === 'dark' && instance.logoDark) || instance.logo;
    if (!logo) return reply.code(404).send({ error: 'No logo' });
    return reply
      .header('content-type', logo.type)
      .header('cache-control', 'public, max-age=86400')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .send(logo.bytes);
  });

  // The account's display name and commit email. Session only: an access
  // token is the agent's, not the person.
  app.patch<{ Body: { name?: unknown; commitEmail?: unknown; commentMail?: unknown } }>('/api/auth/me', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if ((req as any)._tokenScope) return reply.code(403).send({ error: 'Access tokens cannot change the account — sign in to do this' });
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    try {
      const body = req.body || {};
      // Validated before either write, so a bad address cannot leave a renamed account behind.
      if ('commitEmail' in body) auth.cleanCommitEmail(body.commitEmail);
      if ('commentMail' in body && typeof body.commentMail !== 'boolean') return reply.code(400).send({ error: 'commentMail is true or false' });
      let out: auth.PublicUser | null = null;
      if ('name' in body || !('commitEmail' in body || 'commentMail' in body)) out = await auth.setName(user.id, body.name);
      if ('commitEmail' in body) out = await auth.setCommitEmail(user.id, body.commitEmail);
      if ('commentMail' in body) out = await auth.setCommentMail(user.id, body.commentMail as boolean);
      return { user: out };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // How far the person got through the onboarding tour. Session only, like
  // the rest of the account; without accounts the browser keeps it.
  app.patch<{ Body: { tour?: unknown } }>('/api/account/tour', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if ((req as any)._tokenScope) return reply.code(403).send({ error: 'Access tokens cannot change the account — sign in to do this' });
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    try {
      return { user: await auth.setTour(user.id, req.body?.tour) };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  /** Author for a human commit (checkpoint, merge, revert): the account name
   *  whenever there is one — the browser's anonymous "Writer N" identity is
   *  only right without accounts, and the audit trail must name the person
   *  who undid Claude's work. */
  const commitAuthor = (req: any, fallback?: string): gitops.CommitAuthor | undefined => {
    const u = reqUser(req);
    const name = auth.AUTH_ENABLED && u && (u.name || u.email);
    return name ? accountAuthor(u!, name) : fallback;
  };

  /** 403 when password sign-in is disabled (SSO-only mode). */
  const passwordDisabled = (reply: any) => reply.code(403).send({ error: 'Password sign-in is disabled — use single sign-on.' });

  // Links are built from the CONFIGURED public URL only, never from the
  // request's Host, which an attacker controls (see reset-request).
  const sendsEmail = () => email.emailConfigured() && !!config.publicUrl;
  /** Last confirmation link logged per address; read by the test hook only. */
  const loggedConfirmations = new Map<string, string>();
  /** Mail the confirmation link, or log it for the operator. True when mailed.
   *  `waiting`: the account waits for an administrator's approval.
   *  `returnTo`: the invitation page the link leads back to (inviteReturn).
   *  `further`: the address was added to an account that has another. */
  const deliverConfirmation = (to: string, token: string, signUp: boolean, waiting = false, returnTo: string | null = null, further = false): boolean => {
    const link = `${config.publicUrl || config.basePath}${returnTo ?? '/'}?confirm_email=${encodeURIComponent(token)}`;
    if (sendsEmail()) {
      // Nothing but the address comes from the request: the address is
      // unconfirmed, so a name would put the signer's own text and links in
      // a mail this instance sends to anyone.
      const intro = further
        ? `Someone, probably you, asked to add this address to their Aldine account at ${config.publicUrl}.`
        : signUp
          ? `Welcome to Aldine — write LaTeX together, fast, versioned, and yours. Someone, probably you, just created an account at ${config.publicUrl} with this address.`
          : `Here is a new link to confirm the address of your Aldine account at ${config.publicUrl}.`;
      const why = further
        ? 'Confirm the address to sign in with it and to see the projects people share with it. If you are not signed in, Aldine asks you to sign in first, to the account that added it.'
        : waiting
        ? 'Confirm the address, then an administrator of this server approves the account. Aldine asks you to sign in to confirm it, and emails you once the account is approved.'
        : returnTo
          ? 'Confirm the address to accept the invitation you signed up from: the link brings you back to it. If you are not signed in, Aldine asks you to sign in first.'
          : 'Confirm the address to see the projects people share with you by email. If you are not signed in, Aldine asks you to sign in first.';
      const ignore = further
        ? 'If you did not ask for this, ignore this email: the address stays off that account.'
        : 'If you did not create this account, ignore this email: the address stays unconfirmed.';
      email.sendMail({
        to,
        subject: 'Confirm your email address for Aldine',
        text: `Hi there,\n\n${intro}\n\n${why}\n\nConfirm your email address (the link expires in ${auth.CONFIRM_TTL_DAYS} days):\n${link}\n\n${ignore}`,
        html: `<p>Hi there,</p><p>${intro}</p><p>${why}</p><p><a href="${link}">Confirm your email address</a> (the link expires in ${auth.CONFIRM_TTL_DAYS} days).</p><p>${ignore}</p>`,
      }).catch((err) => console.error('[aldine] confirmation email failed:', err?.message || err));
      return true;
    }
    const where = config.publicUrl ? '' : ", after this instance's address";
    console.log(`[aldine] email confirmation for ${to}: ${link} (relay it to them${where}; expires in ${auth.CONFIRM_TTL_DAYS} days. Set ALDINE_PUBLIC_URL + an email transport to mail links instead)`);
    if (process.env.ALDINE_TEST_HOOKS === '1') loggedConfirmations.set(to, link);
    return false;
  };
  /** The invitation page a confirmation link leads back to: only one that
   *  was sent to that very address, so the mail links nowhere its reader was
   *  not already invited to. */
  const inviteReturn = async (invite: unknown, to: string | null): Promise<string | null> => {
    if (!to || typeof invite !== 'string' || !INVITE_ID_RE.test(invite)) return null;
    const inv = await store.getInvitation(invite).catch(() => null);
    return inv && inv.to === to.toLowerCase() ? `/invite/${inv.id}` : null;
  };
  /** The per-account backoff key: this browser's device entry for the typed
   *  email when it has one, else the account's primary address when the typed
   *  one belongs to an account (one budget across all its addresses), else
   *  the typed email (hashed; an unknown address is keyed exactly as a known
   *  primary, so the key reveals nothing). */
  const accountKey = async (typed: string) => {
    const typedLower = typed.trim().toLowerCase();
    const holder = await auth.findAccountByAddress(typedLower);
    return `a:${auth.secretDigest(holder?.email ?? typedLower)}`;
  };
  const tooManyForAccount = (reply: any, ms: number) => {
    const s = Math.max(1, Math.ceil(ms / 1000));
    return reply.code(429).header('retry-after', String(s)).send({ error: `Too many failed sign-ins to this account. Try again in ${s >= 120 ? `${Math.ceil(s / 60)} minutes` : `${s} ${s === 1 ? 'second' : 'seconds'}`}.` });
  };

  // `invite`: signed up on that invitation's page, where the confirmation link returns.
  // `note`: what the person will use Aldine for, kept only while the account waits for approval.
  app.post<{ Body: { email: string; password: string; name?: string; invite?: unknown; note?: unknown } }>('/api/auth/register', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if (auth.SSO_ONLY) return passwordDisabled(reply);
    if (!(await registerLimiter.take(clientKey(req)))) return reply.code(429).send({ error: 'Too many accounts created — try again later' });
    const bad = badCredentials(req.body);
    if (bad) return reply.code(400).send({ error: bad });
    try {
      const { user, confirmToken, awaiting, hash } = await auth.signUp(req.body.email, req.body.password, req.body.name, req.body.note);
      // An account waiting for approval gets no session: it could not use one.
      if (!awaiting) reply.header('set-cookie', auth.sessionCookie(await auth.createSession(user.id, undefined, undefined, hash)));
      logSignIn(req, { event: 'signed-up', account: user.id, method: 'password' });
      const returnTo = await inviteReturn(req.body.invite, user.email);
      // Told only to someone holding the invitation's link: whether an
      // invitation exists for a typed address is not the typist's to learn.
      // The waiting account has no session for the invitation page to
      // confirm with, so its link goes to the sign-in form (see auth.passwordSignIn).
      const invited = awaiting && !!returnTo && !!user.email && await auth.admittedByInvitation([user.email]);
      // In the background: a mail failure never fails the sign-up.
      const mailed = !!user.email && deliverConfirmation(user.email, confirmToken, true, awaiting && !invited, awaiting ? null : returnTo);
      if (invited) {
        const confirm = mailed ? `Confirm your email address with the link we sent to ${user.email}, then sign in to answer the invitation.` : 'The administrator of this server has the link that confirms your email address. Once it is confirmed, sign in to answer the invitation.';
        return { user, awaitingApproval: true, message: `Your account is created. ${confirm}` };
      }
      if (awaiting) {
        const confirm = mailed ? `Confirm your email address with the link we sent to ${user.email}. ` : '';
        return { user, awaitingApproval: true, message: `Your account is created. ${confirm}${auth.AWAITING_APPROVAL}` };
      }
      return { user };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // `confirmToken`: the confirmation link the sign-in page was opened with
  // (see auth.passwordSignIn).
  app.post<{ Body: { email: string; password: string; confirmToken?: string } }>('/api/auth/login', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if (auth.SSO_ONLY) return passwordDisabled(reply);
    if (!(await loginLimiter.take(clientKey(req)))) {
      logSignIn(req, { event: 'refused', reason: 'too-many-tries', method: 'password' });
      return reply.code(429).send({ error: 'Too many attempts — wait a moment and try again' });
    }
    if (badCredentials(req.body)) return reply.code(400).send({ error: 'Email and password are required' });
    const account = await accountKey(req.body.email);
    const device = await auth.trustedDevice(req.headers.cookie, req.body.email);
    const key = device ? `d:${device}` : account;
    const wait = await signInBackoff.attempt(key);
    if (wait > 0) {
      logSignIn(req, { event: 'refused', reason: 'too-many-tries', account: (await auth.findAccountByAddress(req.body.email.trim().toLowerCase()))?.id, method: 'password' });
      return tooManyForAccount(reply, wait);
    }
    try {
      const confirmToken = typeof req.body.confirmToken === 'string' && req.body.confirmToken.length <= 256 ? req.body.confirmToken : undefined;
      const { user, emailConfirmed, hash } = await auth.passwordSignIn(req.body.email, req.body.password, confirmToken);
      const sid = await auth.createSession(user.id, undefined, undefined, hash);
      await signInBackoff.clear(key);
      if (key !== account) await signInBackoff.clear(account);
      const trust = await auth.deviceCookie(req.headers.cookie, user.id);
      reply.header('set-cookie', [auth.sessionCookie(sid), ...(trust ? [trust] : [])]);
      logSignIn(req, { event: 'signed-in', account: user.id, method: 'password' });
      return emailConfirmed ? { user, emailConfirmed } : { user };
    } catch (err: any) {
      logRefusal(req, 'password', err, 'wrong-password');
      if (err instanceof auth.AwaitingApprovalError) {
        // Thrown only after the password matched: a person who keeps asking
        // whether they are approved yet is not guessing it.
        await signInBackoff.clear(key);
        if (key !== account) await signInBackoff.clear(account);
        return reply.code(403).send({ error: err.message, code: err.code });
      }
      return reply.code(401).send({ error: err.message });
    }
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const left = await auth.userFromRequest(req.headers.cookie);
    const idToken = await auth.destroySession(auth.sidFromRequest(req.headers.cookie)); // revoke this session server-side
    if (left) logSignIn(req, { event: 'signed-out', account: left.id });
    // A shared computer's next person is no guest of this one's projects either.
    reply.header('set-cookie', [auth.clearCookie(), clearGuestCookie()]);
    // Only a session that began with an OpenID Connect or SAML sign-in holds one.
    const redirect = !idToken ? null : isSamlHint(idToken) ? await samlLogoutRedirect(idToken) : await oidcLogoutRedirect(idToken, `${publicBase(req)}/`);
    return redirect ? { ok: true, redirect } : { ok: true };
  });

  /**
   * The profile of a name and password typed for the directory. The failure
   * counter is the directory entry's, not the typed name's: an entry with
   * several names (uid, address) has one number of tries. A browser that
   * signed in to the account before is not held up by a stranger's guesses.
   */
  const directoryProfile = (req: FastifyRequest, username: unknown, password: unknown) => ldapSignIn(username, password, async (key, subject) => {
    const known = !!subject && await auth.trustedForSubject(req.headers.cookie, subject);
    const strangerWait = known ? 0 : await ldapStrangerBackoff.attempt(key);
    if (strangerWait > 0) throw new LdapTooMany(strangerWait);
    const wait = await ldapBackoff.attempt(key);
    if (wait > 0) {
      if (!known) await ldapStrangerBackoff.forgive(key);
      throw new LdapTooMany(wait);
    }
    return {
      clear: async () => { await ldapBackoff.clear(key); await ldapStrangerBackoff.clear(key); },
      forgive: async () => { await ldapBackoff.forgive(key); if (!known) await ldapStrangerBackoff.forgive(key); },
    };
  });
  const directoryFailed = (reply: FastifyReply, err: any) => {
    if (err instanceof LdapTooMany) return tooManyForAccount(reply, err.waitMs);
    // 401 would read as "signed out" to a client that is connecting its account.
    return reply.code(err instanceof LdapUnavailable ? 503 : 401).send({ error: err.message });
  };

  app.post<{ Body: { username?: unknown; password?: unknown } }>('/api/auth/ldap', async (req, reply) => {
    if (!auth.AUTH_ENABLED || !oauth.getProvider('ldap')) return reply.code(404).send({ error: 'This sign-in provider is not configured' });
    if (!(await loginLimiter.take(clientKey(req)))) {
      logSignIn(req, { event: 'refused', reason: 'too-many-tries', method: 'ldap' });
      return reply.code(429).send({ error: 'Too many attempts — wait a moment and try again' });
    }
    let profile: oauth.OAuthProfile;
    try { profile = await directoryProfile(req, req.body?.username, req.body?.password); } catch (err: any) {
      logRefusal(req, 'ldap', err, err instanceof LdapTooMany ? 'too-many-tries' : err instanceof LdapRefused && err.counted ? 'wrong-password' : 'provider-answer');
      return directoryFailed(reply, err);
    }
    try {
      const user = await auth.findOrCreateOAuth(profile, 'ldap');
      const trust = await auth.deviceCookie(req.headers.cookie, user.id);
      reply.header('set-cookie', [auth.sessionCookie(await auth.createSession(user.id)), ...(trust ? [trust] : [])]);
      logSignIn(req, { event: 'signed-in', account: user.id, method: 'ldap' });
      return { user };
    } catch (err: any) {
      logRefusal(req, 'ldap', err, 'provider-answer');
      if (err instanceof auth.AwaitingApprovalError) return reply.code(403).send({ error: err.message, code: err.code, ...(err.noteToken ? { noteToken: err.noteToken } : {}) });
      return reply.code(403).send({ error: err.message });
    }
  });

  // change password (logged in): revokes all sessions and agent credentials,
  // then re-issues the current session
  app.post<{ Body: { currentPassword: string; newPassword: string } }>('/api/auth/password', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if (auth.SSO_ONLY) return passwordDisabled(reply);
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    if (!(await loginLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Too many attempts — wait a moment and try again' });
    try {
      const { revokedTokens, hash } = await auth.changePassword(user.id, req.body?.currentPassword || '', req.body?.newPassword || '');
      const trust = await auth.deviceCookie(req.headers.cookie, user.id);
      reply.header('set-cookie', [auth.sessionCookie(await auth.createSession(user.id, undefined, undefined, hash)), ...(trust ? [trust] : [])]);
      logSignIn(req, { event: 'password-changed', account: user.id });
      return { ok: true, revokedTokens };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // forgot-password: issue a reset token. Emailed if SMTP is configured; otherwise
  // logged server-side and (when ALDINE_RESET_ECHO=1) returned for self-host relay.
  app.post<{ Body: { email: string } }>('/api/auth/reset-request', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if (auth.SSO_ONLY) return passwordDisabled(reply);
    if (!(await loginLimiter.take(clientKey(req)))) return reply.code(429).send({ error: 'Too many attempts — wait a moment' });
    const r = await auth.requestReset(req.body?.email || '');
    if (r) {
      // Build the reset link from the CONFIGURED public URL only — never the
      // request Host/X-Forwarded-Host, which an attacker controls and could use
      // to redirect the victim's valid token to their own domain (takeover).
      const base = config.publicUrl;
      const link = `${base}/?reset_token=${encodeURIComponent(r.token)}`;
      if (email.emailConfigured() && base) {
        // send in the background so the response time doesn't leak whether the
        // address exists, and a slow SMTP/SES call can't hang the request
        email.sendMail(email.resetMail(r.to, link, r.token))
          .catch((err) => console.error('[aldine] reset email failed:', err?.message || err));
      } else {
        // no transport, or no ALDINE_PUBLIC_URL to build a trusted link → don't
        // email a host-derived (poisonable) link; log the token for manual relay
        console.log(`[aldine] password reset for ${r.to}: token=${r.token} (set ALDINE_PUBLIC_URL + an email transport to send links; relay manually, expires in 1h)`);
      }
    }
    // never reveal whether the email exists
    return process.env.ALDINE_RESET_ECHO === '1' && r ? { ok: true, token: r.token } : { ok: true };
  });

  // Confirming takes the session of the account the link was sent for: a
  // person who follows the link for an account someone else created with
  // their address confirms nothing (they reset the password instead, which
  // proves the address and ends the other sessions).
  app.post<{ Body: { token?: string } }>('/api/auth/confirm-email', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in to confirm your email address' });
    try {
      // `address`: the one this link confirmed; null when the account had
      // nothing waiting for a link.
      return await auth.confirmAddress(user.id, typeof req.body?.token === 'string' ? req.body.token : '');
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // ---------- further email addresses (Account settings) ----------
  // Session-only, like every account surface (the bearer guard below).
  const addressesUser = (req: any, reply: any): auth.PublicUser | null => {
    if (!auth.AUTH_ENABLED) { reply.code(404).send({ error: 'not found' }); return null; }
    const user = reqUser(req);
    if (!user || user.guest) { reply.code(401).send({ error: 'Sign in required' }); return null; }
    return user;
  };
  const addressList = async (userId: string) => ({ addresses: await auth.listAddresses(userId), max: auth.MAX_EXTRA_EMAILS });

  app.get('/api/auth/emails', async (req, reply) => {
    const user = addressesUser(req, reply);
    if (!user) return;
    return addressList(user.id);
  });

  // Adding asks who is at the keyboard (auth.confirmIdentity): a confirmed
  // further address signs in and gets password reset links, so a session
  // left open must not be enough to add one's own.
  app.post<{ Body: { email?: unknown; password?: unknown } }>('/api/auth/emails', async (req, reply) => {
    const user = addressesUser(req, reply);
    if (!user) return;
    if (auth.SSO_ONLY) return reply.code(400).send({ error: auth.FURTHER_SSO_ONLY });
    const account = await auth.getUser(user.id);
    if (!account) return reply.code(401).send({ error: 'Sign in required' });
    if (req.body?.password !== undefined && !(await loginLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Too many attempts — wait a moment and try again' });
    try {
      await auth.confirmIdentity(account, auth.sidFromRequest(req.headers.cookie), req.body?.password);
    } catch (err: any) {
      if (err instanceof auth.ReauthRequiredError) return reply.code(403).send({ error: err.message, code: err.code });
      return reply.code(400).send({ error: err.message });
    }
    if (!(await addressLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'You added several addresses already. Try again in 10 minutes.' });
    try {
      const added = await auth.addAddress(user.id, req.body?.email);
      const sent = deliverConfirmation(added.email, added.token, false, false, null, true);
      return { ...(await addressList(user.id)), added: added.email, sent };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  app.post<{ Body: { email?: unknown } }>('/api/auth/emails/resend', async (req, reply) => {
    const user = addressesUser(req, reply);
    if (!user) return;
    if (typeof req.body?.email !== 'string') return reply.code(400).send({ error: 'Name the address' });
    if (!(await confirmResendLimiter.take(clientKey(req, user.id)))) {
      return reply.code(429).send({ error: 'You asked for several links already. Use the newest one, or ask again in 10 minutes.' });
    }
    try {
      // Without email the operator may be relaying an older link right now.
      const r = await auth.reissueAddressConfirmation(user.id, req.body.email, !sendsEmail());
      if (!r) return { ok: true, confirmed: true };
      return { ok: true, sent: deliverConfirmation(r.email, r.token, false, false, null, true) };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  app.post<{ Body: { email?: unknown } }>('/api/auth/emails/primary', async (req, reply) => {
    const user = addressesUser(req, reply);
    if (!user) return;
    if (typeof req.body?.email !== 'string') return reply.code(400).send({ error: 'Name the address' });
    try {
      const next = await auth.makePrimaryAddress(user.id, req.body.email);
      return { user: next, ...(await addressList(user.id)) };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  app.delete<{ Params: { email: string } }>('/api/auth/emails/:email', async (req, reply) => {
    const user = addressesUser(req, reply);
    if (!user) return;
    try {
      // Projects shared with the address stop being the account's; open
      // sockets reconnect, and the reconnect checks access afresh.
      if (await auth.removeAddress(user.id, req.params.email)) endSockets(user.id);
      return { user: await auth.pubFull((await auth.getUser(user.id))!), ...(await addressList(user.id)) };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  app.post<{ Body: { invite?: unknown } }>('/api/auth/confirm-email/resend', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    if (!user.emailPending) return { ok: true, confirmed: true };
    if (!(await confirmResendLimiter.take(clientKey(req, user.id)))) {
      return reply.code(429).send({ error: 'You asked for several links already. Use the newest one, or ask again in 10 minutes.' });
    }
    // Without email the operator may be relaying an older link right now, so
    // asking again must not cancel it.
    const r = await auth.reissueConfirmation(user.id, !sendsEmail());
    if (!r?.user.email) return { ok: true, confirmed: true };
    return { ok: true, sent: deliverConfirmation(r.user.email, r.token, false, false, await inviteReturn(req.body?.invite, r.user.email)) };
  });

  // Test hook (never in production): the link the server would have the
  // operator relay, so the e2e suite can follow it.
  if (process.env.ALDINE_TEST_HOOKS === '1') {
    app.get<{ Querystring: { email?: string } }>('/api/test/confirmation-link', async (req, reply) => {
      const link = loggedConfirmations.get(String(req.query.email || '').trim().toLowerCase());
      return link ? { link } : reply.code(404).send({ error: 'No confirmation link was logged for that address' });
    });
    // The mails logged for an address for want of a transport, oldest first.
    app.get<{ Querystring: { to?: string } }>('/api/test/mails', async (req) => ({ mails: email.loggedMailsTo(String(req.query.to || '')) }));
    // The caller's session and its cookie as if signed in `days` (or
    // `minutes`) earlier: what only an older session sees (renewals, the
    // Sign-in methods password check).
    app.post<{ Body: { days?: number; minutes?: number } }>('/api/test/age-session', async (req, reply) => {
      const sid = auth.sidFromRequest(req.headers.cookie);
      const s = sid ? await db().getSession(sid) : null;
      const shift = req.body?.minutes != null ? Number(req.body.minutes) * 60_000 : Number(req.body?.days) * 864e5;
      if (!sid || !s || !(shift > 0)) return reply.code(400).send({ error: 'Send a session cookie and a number of days or minutes' });
      await db().deleteSession(sid);
      await db().createSession(sid, s.userId, s.exp - shift, s.createdAt - shift, s.idToken);
      reply.header('set-cookie', auth.sessionCookie(sid, Math.floor((s.exp - shift - Date.now()) / 1000)));
      return { ok: true };
    });
  }

  app.post<{ Body: { token: string; newPassword: string } }>('/api/auth/reset', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Auth is not enabled' });
    if (auth.SSO_ONLY) return passwordDisabled(reply);
    try {
      const { userId, revokedTokens } = await auth.resetPassword(req.body?.token || '', req.body?.newPassword || '');
      logSignIn(req, { event: 'password-reset', account: userId });
      return { ok: true, revokedTokens };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // ---------- SSO / OAuth (each provider gated on its client id/secret) ----------
  // The state cookie carries `<state>.<attempt secret>`: the secret derives
  // the PKCE verifier and OIDC nonce, so they are bound to this state, never
  // leave the browser except to us, and expire with the cookie.
  const STATE_COOKIE = 'aldine_oauth_state';
  const clearState = `${STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=${auth.COOKIE_PATH}; Max-Age=0${auth.SECURE_COOKIES ? '; Secure' : ''}`;
  const callbackUrl = (req: FastifyRequest, id: string) => `${publicBase(req)}/api/auth/oauth/${id}/callback`;
  // "Google sign-in failed", but "Single sign-on failed" rather than "Single sign-on sign-in failed".
  const signInName = (label: string) => (/sign[- ]?(on|in)|log[- ]?in/i.test(label) ? label : `${label} sign-in`);
  const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // These routes are browser navigations: a person who lands here from the
  // IdP gets a page with a way back, API clients keep the JSON body. No free
  // text from the request URL reaches the page (only an RFC 6749 error code).
  // `noteToken`: the page also takes the waiting account's sign-up note
  // (auth.addSignupNote); its form posts to this origin only.
  const signInFailed = (req: FastifyRequest, reply: FastifyReply, code: number, error: string, title = 'Sign-in failed', backTo = { href: '/', label: 'Back to sign-in' }, noteToken?: string) => {
    if (!/\btext\/html\b/.test(String(req.headers.accept || ''))) return reply.code(code).send({ error });
    const back = `${config.basePath}${backTo.href}`;
    const form = noteToken ? `<form method="post" action="${escapeHtml(`${config.basePath}/api/auth/signup-note`)}" data-testid="signup-note-form">
<label for="note">What will you use Aldine for? <span>(optional)</span></label>
<p class="hint" id="note-hint">For example your research group and institution. The administrators of this server read it before they approve your account. You can send one note.</p>
<textarea id="note" name="note" rows="3" maxlength="${auth.NOTE_MAX}" aria-describedby="note-hint" data-testid="signup-note"></textarea>
<input type="hidden" name="token" value="${escapeHtml(noteToken)}">
<button type="submit" data-testid="signup-note-submit">Send note</button>
</form>` : '';
    return reply.code(code)
      .type('text/html; charset=utf-8')
      .header('cache-control', 'no-store')
      .header('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action ${noteToken ? "'self'" : "'none'"}; frame-ancestors 'none'`)
      .send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)} · Aldine</title><style>
:root{color-scheme:light dark;--bg:#f7f6f3;--fg:#1d1c1a;--muted:#6b6862;--card:#fff;--line:#e3e0da;--accent:#2f5d8a}
@media (prefers-color-scheme:dark){:root{--bg:#161614;--fg:#ecebe8;--muted:#a3a09a;--card:#1f1f1c;--line:#34332f;--accent:#8fb5dc}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;padding:0 16px}
main{max-width:30rem;width:100%;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:24px 28px}
h1{font-size:1.1rem;margin:0 0 .5rem}p{margin:0 0 1.25rem;color:var(--muted);overflow-wrap:anywhere}a{color:var(--accent);font-weight:600}
form{margin:0 0 1.25rem;padding-top:1rem;border-top:1px solid var(--line)}label{display:block;font-weight:600;margin-bottom:.25rem}label span{font-weight:400;color:var(--muted)}
.hint{font-size:.9em;margin-bottom:.5rem}textarea{box-sizing:border-box;width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:6px 8px;margin-bottom:.75rem;resize:vertical}
button{font:inherit;font-weight:600;color:#fff;background:var(--accent);border:0;border-radius:6px;padding:6px 14px;cursor:pointer}
</style></head><body><main><h1>${escapeHtml(title)}</h1><p data-testid="sign-in-error">${escapeHtml(error)}</p>${form}<a data-testid="sign-in-error-back" href="${escapeHtml(back)}">${escapeHtml(backTo.label)}</a></main></body></html>`);
  };

  // The waiting page's note form (signInFailed), or a client sending JSON.
  // The form parser exists only inside this plugin: a global one would let a
  // cross-site <form> reach the JSON /api routes. The token, not a cookie,
  // proves the account, so a cross-site post without it changes nothing.
  await app.register(async (sub) => {
    sub.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: 16 * 1024 }, (_req, body, done) => {
      try { done(null, Object.fromEntries(new URLSearchParams(String(body)))); } catch (err) { done(err as Error); }
    });
    sub.post<{ Body: { token?: unknown; note?: unknown } }>('/api/auth/signup-note', { bodyLimit: 16 * 1024 }, async (req, reply) => {
      if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'not found' });
      if (!(await loginLimiter.take(clientKey(req)))) return signInFailed(req, reply, 429, 'Too many attempts. Wait a moment and try again.', 'Note not sent');
      try {
        await auth.addSignupNote(req.body?.token, req.body?.note);
      } catch (err: any) {
        return signInFailed(req, reply, 400, err.message, 'Note not sent');
      }
      if (!/\btext\/html\b/.test(String(req.headers.accept || ''))) return { ok: true };
      return signInFailed(req, reply, 200, `Thanks. The administrators of this server read your note before they approve your account. ${auth.AWAITING_APPROVAL}`, 'Note sent');
    });
  });

  // ---------- SAML 2.0 (saml.ts) ----------
  // The addresses Overleaf Server Pro uses, so an identity provider that knows
  // the host already needs no change.
  app.get('/saml/meta', async (_req, reply) => {
    const c = auth.AUTH_ENABLED ? samlServiceProvider() : null;
    if (!c) return reply.code(404).send({ error: 'not found' });
    return reply.type('application/samlmetadata+xml').header('cache-control', 'no-store').send(await serviceProviderMetadata(c));
  });
  // Where the identity provider returns people after sign-out: the session ended before they left.
  app.get('/saml/logout/callback', async (_req, reply) => reply.redirect(`${config.basePath}/`));
  await app.register(async (sub) => {
    sub.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string', bodyLimit: SAML_RESPONSE_MAX * 2 }, (_req, body, done) => {
      try { done(null, Object.fromEntries(new URLSearchParams(String(body)))); } catch (err) { done(err as Error); }
    });
    sub.post('/saml/logout/callback', async (_req, reply) => reply.redirect(`${config.basePath}/`, 303));
    // A cross-site POST carries no SameSite=Lax cookie, so what came is only
    // checked here; the callback it redirects to knows the browser.
    sub.post<{ Body: { SAMLResponse?: unknown; RelayState?: unknown } }>('/saml/callback', { bodyLimit: SAML_RESPONSE_MAX * 2 }, async (req, reply) => {
      const provider = auth.AUTH_ENABLED ? oauth.getRedirectProvider('saml') : undefined;
      if (!provider) return signInFailed(req, reply, 404, 'This sign-in provider is not configured');
      // Both limits and the RelayState come before the message is parsed: that is what they save.
      const cost = samlCost(req.body?.SAMLResponse);
      if (!(await samlLimiter.take(clientKey(req), Date.now(), cost))) {
        logSignIn(req, { event: 'refused', reason: 'too-many-tries', method: 'saml' });
        return signInFailed(req, reply, 429, 'Too many attempts. Wait a moment and try again.');
      }
      const state = req.body?.RelayState;
      if (typeof state !== 'string' || !/^[0-9a-f]{24}$/.test(state)) {
        logSignIn(req, { event: 'refused', reason: 'state', method: 'saml' });
        return signInFailed(req, reply, 400, 'Start the sign-in on this page: a sign-in that begins at the identity provider is not accepted.');
      }
      if (!(await samlTotalLimiter.take('all', Date.now(), cost))) {
        req.log.warn('SAML sign-in: more answers from everybody together than RL_SAML_TOTAL_BURST allows');
        logSignIn(req, { event: 'refused', reason: 'too-many-tries', method: 'saml' });
        return signInFailed(req, reply, 429, 'Many people are signing in right now. Wait a moment and try again.');
      }
      let code: string;
      try { code = await acceptResponse(req.body?.SAMLResponse); } catch (err: any) {
        logRefusal(req, 'saml', err, 'provider-answer');
        if (!(err instanceof SamlFailed)) req.log.error({ err: err?.message }, 'SAML response could not be processed');
        return signInFailed(req, reply, 400, `${signInName(provider.label)} failed: ${err instanceof SamlFailed ? err.message : 'something went wrong on this server — please try again'}`);
      }
      return reply.header('cache-control', 'no-store').redirect(`${config.basePath}/api/auth/oauth/saml/callback?${new URLSearchParams({ state, code })}`, 303);
    });
  });

  app.get<{ Params: { provider: string } }>('/api/auth/oauth/:provider', async (req, reply) => {
    const provider = auth.AUTH_ENABLED ? oauth.getRedirectProvider(req.params.provider) : undefined;
    if (!provider) return signInFailed(req, reply, 404, 'This sign-in provider is not configured');
    const state = crypto.randomBytes(12).toString('hex');
    const secret = oauth.newAttemptSecret();
    let url: string;
    try {
      url = await provider.authorizeUrl(state, callbackUrl(req, provider.id), oauth.attemptFrom(secret));
    } catch (err: any) {
      req.log.warn({ provider: provider.id, err: err?.message }, 'sign-in provider unavailable');
      return signInFailed(req, reply, 502, `${signInName(provider.label)} is unavailable: ${err.message}`);
    }
    reply.header('set-cookie', `${STATE_COOKIE}=${provider.id}.${state}.${secret}; HttpOnly; SameSite=Lax; Path=${auth.COOKIE_PATH}; Max-Age=600${auth.SECURE_COOKIES ? '; Secure' : ''}`);
    return reply.redirect(url);
  });

  app.get<{ Params: { provider: string }; Querystring: Record<string, string | undefined> }>(
    '/api/auth/oauth/:provider/callback', async (req, reply) => {
      const provider = auth.AUTH_ENABLED ? oauth.getRedirectProvider(req.params.provider) : undefined;
      if (!provider) return signInFailed(req, reply, 404, 'This sign-in provider is not configured');
      // The attempt names its provider, so a state minted for one provider's
      // sign-in cannot carry another provider's code through this callback.
      // A connect (see /api/auth/sign-in-methods) adds `link` and the
      // binding to the session that started it.
      const [cookieProvider, cookieState, secret, purpose, binding, extra] = (auth.parseCookies(req.headers.cookie)[STATE_COOKIE] || '').split('.');
      const q = req.query;
      if (typeof q.state !== 'string' || !q.state || !cookieState || !secret || q.state !== cookieState || cookieProvider !== provider.id
        || extra !== undefined || (purpose !== undefined && purpose !== 'link')) {
        logSignIn(req, { event: 'refused', reason: 'state', method: provider.id });
        return signInFailed(req, reply, 400, 'OAuth state mismatch — please try again');
      }
      const linking = purpose === 'link';
      const connectFailed = (code: number, error: string) => signInFailed(req, reply, code, error, `Couldn’t connect ${provider.label}`, { href: '/?account=sign-in', label: 'Back to account settings' });
      const sid = auth.sidFromRequest(req.headers.cookie);
      // The session's own account, not a bearer token's: the binding is to the session.
      const linkUser = linking && sid ? await auth.verifyToken(sid) : null;
      if (linking && (!linkUser || !sid || !auth.linkBindingMatches(binding, sid, provider.id, cookieState))) {
        reply.header('set-cookie', clearState);
        return connectFailed(400, `You were signed out, or signed in to another account, while connecting ${provider.label}. Sign in again and connect it from Account settings.`);
      }
      // One callback per attempt: a replayed or second callback finds no cookie.
      reply.header('set-cookie', clearState);
      if (typeof q.error === 'string' && q.error) {
        const why = /^[a-z_]{1,40}$/.test(q.error) ? q.error : 'error';
        if (linking) return connectFailed(400, `${signInName(provider.label)} was cancelled or refused (${why}). Nothing was connected.`);
        logSignIn(req, { event: 'refused', reason: 'provider-refused', method: provider.id });
        return signInFailed(req, reply, 400, `${signInName(provider.label)} was cancelled or refused (${why}) — please try again`);
      }
      if (typeof q.code !== 'string' || !q.code) return signInFailed(req, reply, 400, 'OAuth state mismatch — please try again');
      if (linkUser) {
        let profile: oauth.OAuthProfile;
        try {
          const callback = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string'));
          profile = await provider.exchange(q.code, callbackUrl(req, provider.id), oauth.attemptFrom(secret), callback);
        } catch (err: any) {
          return connectFailed(400, `${signInName(provider.label)} failed: ${err.message}`);
        }
        try {
          await auth.linkSignIn(linkUser.id, provider.id, profile, sid!);
        } catch (err: any) {
          return connectFailed(409, err.message);
        }
        return reply.redirect(`${config.basePath}/?account=sign-in&connected=${encodeURIComponent(provider.id)}`);
      }
      try {
        const callback = new URLSearchParams(Object.entries(q).filter((e): e is [string, string] => typeof e[1] === 'string'));
        const profile = await provider.exchange(q.code, callbackUrl(req, provider.id), oauth.attemptFrom(secret), callback);
        const user = await auth.findOrCreateOAuth(profile, provider.id);
        syncAvatar(user.id, provider.id, profile.picture, { allowLoopbackHttp: provider.id === 'oidc' && issuerIsLoopback() }).catch(() => {});
        reply.header('set-cookie', auth.sessionCookie(await auth.createSession(user.id, Date.now(), profile.idToken)));
        logSignIn(req, { event: 'signed-in', account: user.id, method: provider.id });
        return reply.redirect(`${config.basePath}/`);
      } catch (err: any) {
        logRefusal(req, provider.id, err, 'provider-answer');
        if (err instanceof auth.AwaitingApprovalError) return signInFailed(req, reply, 403, err.message, 'Waiting for approval', undefined, err.noteToken);
        return signInFailed(req, reply, 400, `${signInName(provider.label)} failed: ${err.message}`);
      }
    });

  // ---------- sign-in methods: connect single sign-on to a password account ----------
  // Session-cookie only: the /api/auth guard below refuses bearer tokens here.
  const methodsUser = (req: any, reply: any): auth.PublicUser | null => {
    if (!auth.AUTH_ENABLED) { reply.code(404).send({ error: 'not found' }); return null; }
    const user = reqUser(req);
    if (!user) { reply.code(401).send({ error: 'Sign in required' }); return null; }
    return user;
  };

  app.get('/api/auth/sign-in-methods', async (req, reply) => {
    const user = methodsUser(req, reply);
    if (!user) return;
    return { ...(await auth.signInMethods(user.id, auth.sidFromRequest(req.headers.cookie))), providers: oauthProviders() };
  });

  // Starts the provider's flow for the signed-in account. The answer is the
  // URL to go to; the state cookie it sets names the purpose and is bound to
  // this session, so nothing in the callback's query decides that it links.
  // A provider with a form (LDAP) is connected at once with the name and
  // password of the directory account.
  app.post<{ Params: { provider: string }; Body: { password?: string; username?: unknown; directoryPassword?: unknown } }>('/api/auth/sign-in-methods/:provider', async (req, reply) => {
    const user = methodsUser(req, reply);
    if (!user) return;
    const provider = oauth.getProvider(req.params.provider);
    if (!provider) return reply.code(404).send({ error: 'This sign-in provider is not configured' });
    if (!(await loginLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Too many attempts — wait a moment and try again' });
    const sid = auth.sidFromRequest(req.headers.cookie)!;
    try {
      await auth.confirmForLink(user.id, sid, req.body?.password);
    } catch (err: any) {
      if (err instanceof auth.ReauthRequiredError) return reply.code(403).send({ error: err.message, code: err.code });
      return reply.code(400).send({ error: err.message });
    }
    if (provider.form) {
      let profile: oauth.OAuthProfile;
      try { profile = await directoryProfile(req, req.body?.username, req.body?.directoryPassword); } catch (err: any) {
        return err instanceof LdapRefused ? reply.code(400).send({ error: err.message }) : directoryFailed(reply, err);
      }
      try { await auth.linkSignIn(user.id, provider.id, profile, sid); } catch (err: any) { return reply.code(409).send({ error: err.message }); }
      return { ok: true };
    }
    const state = crypto.randomBytes(12).toString('hex');
    const secret = oauth.newAttemptSecret();
    let url: string;
    try {
      url = await provider.authorizeUrl(state, callbackUrl(req, provider.id), oauth.attemptFrom(secret));
    } catch (err: any) {
      req.log.warn({ provider: provider.id, err: err?.message }, 'sign-in provider unavailable');
      return reply.code(502).send({ error: `${signInName(provider.label)} is unavailable: ${err.message}` });
    }
    const value = `${provider.id}.${state}.${secret}.link.${auth.linkBinding(sid, provider.id, state)}`;
    reply.header('set-cookie', `${STATE_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=${auth.COOKIE_PATH}; Max-Age=600${auth.SECURE_COOKIES ? '; Secure' : ''}`);
    return { url };
  });

  app.delete<{ Params: { provider: string } }>('/api/auth/sign-in-methods/:provider', async (req, reply) => {
    const user = methodsUser(req, reply);
    if (!user) return;
    try {
      await auth.unlinkSignIn(user.id, req.params.provider);
      return { ok: true };
    } catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // Resolve the request's user once (awaiting the async datastore) and cache it,
  // so reqUser() is a synchronous read everywhere downstream.
  app.addHook('onRequest', async (req, reply) => {
    const header = req.headers.authorization;
    if (auth.AUTH_ENABLED && typeof header === 'string' && header.startsWith(`Bearer ${auth.TOKEN_PREFIX}`)) {
      // A presented bearer token is authoritative: when it doesn't resolve the
      // request stays anonymous — an invalid token must not silently borrow
      // the browser session's identity from the cookie.
      const t = await auth.userFromToken(header);
      (req as any)._user = t?.user ?? null;
      (req as any)._tokenScope = t?.tokenScope ?? null;
      if (t?.user) noteActivity(t.user.id);
      return;
    }
    // Renewed on API requests only: a shared cache may store the public
    // response of a static file, Set-Cookie and all.
    const session = auth.AUTH_ENABLED ? await auth.resumeSession(req.headers.cookie, req.url.startsWith('/api/')) : null;
    let user = session?.user ?? null;
    // A guest is someone only on their own project's routes: everywhere
    // else the request is anonymous, so no account surface can see one.
    const projectId = (req.params as { id?: string } | undefined)?.id;
    if (!user && auth.AUTH_ENABLED && projectId !== undefined && req.routeOptions.url?.startsWith('/api/projects/:id')) {
      const guest = await guestFromRequest(req.headers.cookie, projectId);
      if (guest === 'ended') (req as any)._guestEnded = true;
      else if (guest) {
        user = guest;
        const renew = guestRenewal(req.headers.cookie);
        if (renew) reply.header('set-cookie', renew);
      }
    }
    (req as any)._user = user;
    // A route that sets the session cookie itself (sign-in, sign-out, a
    // password change) sets it after this, and the browser keeps the last.
    if (session?.cookie) reply.header('set-cookie', session.cookie);
    if (user && !user.guest) noteActivity(user.id);
  });
  // A pull rewrites files under open documents for a moment (collab.rewriteUnderDocs);
  // what a request flushes, reads or typesets then would be half of each version.
  const readsFiles = (req: FastifyRequest): string | null => {
    const id = (req.params as { id?: string } | undefined)?.id;
    return id && req.routeOptions.url?.startsWith('/api/projects/:id') && !TYPESET_ROUTES.has(req.routeOptions.url) ? id : null;
  };
  app.addHook('preHandler', async (req) => {
    const id = readsFiles(req);
    if (id) {
      // The trash marks the project and moves none of its files; deleting it for good
      // does, which a git still at work would undo.
      if (outlivedRewrite(id) && req.method === 'DELETE' && req.routeOptions.url === '/api/projects/:id' && ((req.query as { permanent?: string }).permanent !== '1' || mayGiveUp(id))) return;
      // Said only after the guard below: not to someone the project is not open to.
      try { await settledOrShut(id); } catch (err) { if (!(err instanceof ProjectShutError)) throw err; (req as any)._shut = err; }
    }
  });
  await registerAdminRoutes(app, reqUser);
  await registerAccountRoutes(app, reqUser);

  // Global guard: enforce project access when auth is on. Runs after routing,
  // so it uses the DECODED :id param and the matched route pattern — never a
  // regex over the raw (still percent-encoded) URL, which `%61bc…` or
  // `/api/pr%6Fjects` would slip past while the router still matches.
  app.addHook('preHandler', async (req, reply) => {
    const reqId = (req.params as { id?: string } | undefined)?.id;
    const route = req.routeOptions.url;
    // Trashed projects behave as gone for every route except restore and
    // delete (purge) — works with or without auth.
    if (reqId !== undefined) {
      let m: store.ProjectMeta | null = null;
      try { m = await store.readMeta(reqId); } catch { /* handled below / by the route */ }
      // The trash shows its owner each project's thumbnail.
      const trashView = (meta: store.ProjectMeta) => route === '/api/projects/:id/thumbnail' && isOwner(meta, reqUser(req));
      if (m?.deletedAt && !(route === '/api/projects/:id/restore' || (req.method === 'DELETE' && route === '/api/projects/:id') || trashView(m))) {
        // Someone the project was open to learns why it went; anyone else
        // learns nothing about it.
        const user = reqUser(req);
        if (canAccess(m, user)) {
          return reply.code(404).send({ error: isOwner(m, user) ? 'This project is in the trash' : 'The owner moved this project to the trash', code: 'trashed' });
        }
        return reply.code(404).send({ error: 'project not found' });
      }
    }
    // A signed /output link authorized itself in the route's onRequest hook
    // (output-signing.ts) — the only route where the cookie guard yields.
    if ((req as any)._signedOutput) return;
    if (!auth.AUTH_ENABLED) return;
    const id = reqId;
    if (id !== undefined) {
      let meta: store.ProjectMeta;
      try { meta = await store.readMeta(id); } catch { return reply.code(404).send({ error: 'project not found' }); }
      const user = reqUser(req);
      if (!user) return (req as any)._guestEnded ? reply.code(403).send({ error: GUEST_ENDED, code: 'guest-ended' }) : reply.code(401).send({ error: 'Sign in required' });
      const role = roleOf(meta, user);
      if (!role) return reply.code(403).send({ error: 'You do not have access to this project' });
      // Project-scoped tokens: enforce the scope here, in the one shared guard,
      // so no per-route copy can drift.
      const scope = (req as any)._tokenScope as auth.TokenScope | null;
      if (scope?.projectIds && !scope.projectIds.includes(id)) {
        return reply.code(403).send({ error: 'This token does not have access to this project' });
      }
      if (scope && !tokenMayUseProjectRoute(req.method, req.routeOptions.url)) {
        return reply.code(403).send({ error: 'Access tokens cannot use this route — sign in to do this' });
      }
      const marks = scope && req.method !== 'GET' && req.method !== 'HEAD' ? await touchesPersonMarks(req, id) : null;
      if (marks) {
        return reply.code(403).send({ error: marks === VERIFIED_FILE
          ? `Access tokens cannot change ${VERIFIED_FILE}: a person marks an entry as verified by hand in the References panel`
          : `Access tokens cannot change ${MARKS_FILE}: a person marks or dismisses an item in Check before submission` });
      }
      if (user.guest && !guestMay(req.method, route)) {
        return reply.code(403).send({ error: route === '/api/projects/:id/compile' ? GUEST_NO_TYPESET : GUEST_REFUSED, code: 'guest' });
      }
      if (!roleMay(role, req.method, route)) return reply.code(403).send({ error: role === 'review' ? REVIEW_ONLY : VIEW_ONLY });
      return;
    }
    // non-id routes: require sign-in for the project list / create / import
    const projectsRoute = route === '/api/projects' || route === '/api/projects/import' || route === '/api/projects/trash';
    if (projectsRoute && !reqUser(req)) {
      return reply.code(401).send({ error: 'Sign in required' });
    }
    // Bearer tokens are project credentials, not the account. Off the
    // /api/projects/:id surface (scope-checked above) they reach only
    // project-neutral read routes. Account surfaces stay session-only:
    // /api/auth mutations (an OAuth account's empty password hash lets
    // changePassword skip current-password verification, so a leaked token
    // could set a password and mint itself a session), the GitHub connection
    // (stored PAT), and token CRUD. A project-scoped token must not enumerate
    // projects beyond its scope either (db/types.ts: projectIds restricts the
    // token to exactly those ids).
    const scope = (req as any)._tokenScope as auth.TokenScope | null;
    if (scope && route?.startsWith('/api/')) {
      const neutral = ['/api/health', '/api/auth/me', '/api/templates', '/api/templates/preview', '/api/plugins', '/api/ai/status', '/api/usage', '/api/references/search'].includes(route);
      const allProjects = !scope.projectIds && projectsRoute;
      if (!neutral && !allProjects) {
        return reply.code(403).send({ error: 'Access tokens cannot use this route — sign in to do this' });
      }
    }
  });

  app.addHook('preHandler', async (req, reply) => {
    const shut = (req as any)._shut as ProjectShutError | undefined;
    if (shut) return reply.code(shut.statusCode).header('retry-after', '5').send({ error: shut.message, code: shut.code });
    // The guard above read the project's record, and the database may take its
    // time: a pull that began meanwhile is waited for as well.
    const id = readsFiles(req);
    if (id && !outlivedRewrite(id)) await settledOrShut(id);
  });

  // OAuth 2.1 authorization server for the MCP connector (src/oauth/). Wired
  // here, after the hooks above, so /api/oauth/* sees the resolved user and the
  // bearer-scope guard like every other /api route.
  await registerOAuth(app);

  // ---------- personal access tokens (agent credentials) ----------
  // Session-cookie auth ONLY: a leaked token must not be able to mint, list,
  // or revoke tokens, so bearer-authenticated requests are refused outright.
  const tokenRouteUser = (req: any, reply: any): auth.PublicUser | null => {
    if (!auth.AUTH_ENABLED) { reply.code(404).send({ error: 'not found' }); return null; }
    if ((req as any)._tokenScope) { reply.code(403).send({ error: 'Access tokens cannot manage tokens — sign in to do this' }); return null; }
    const user = reqUser(req);
    if (!user) { reply.code(401).send({ error: 'Sign in required' }); return null; }
    return user;
  };

  app.get('/api/tokens', async (req, reply) => {
    const user = tokenRouteUser(req, reply);
    if (!user) return;
    return auth.listAccessTokens(user.id);
  });

  app.post<{ Body: { name?: string; projectIds?: string[]; expiresAt?: string } }>('/api/tokens', async (req, reply) => {
    const user = tokenRouteUser(req, reply);
    if (!user) return;
    const name = (req.body?.name || '').trim();
    if (!name) return reply.code(400).send({ error: 'Token name is required' });
    if (name.length > 100) return reply.code(400).send({ error: 'Token name is too long (max 100 characters)' });
    let projectIds: string[] | null = null;
    if (req.body?.projectIds !== undefined) {
      const ids = req.body.projectIds;
      if (!Array.isArray(ids) || ids.length === 0 || ids.length > 100 || ids.some((p) => typeof p !== 'string' || !PROJECT_ID_RE.test(p))) {
        return reply.code(400).send({ error: 'projectIds must be a list of project ids' });
      }
      projectIds = ids;
    }
    let expiresAt: string | null = null;
    if (req.body?.expiresAt !== undefined) {
      const exp = Date.parse(String(req.body.expiresAt));
      if (Number.isNaN(exp)) return reply.code(400).send({ error: 'expiresAt must be an ISO 8601 date' });
      if (exp <= Date.now()) return reply.code(400).send({ error: 'Expiry must be in the future' });
      expiresAt = new Date(exp).toISOString();
    }
    const { token, record } = await auth.createAccessToken(user.id, name, projectIds, expiresAt);
    // Signed out since the request began, by a password change for one: its
    // revocation may have come before this token.
    if (!(await auth.verifyToken(auth.sidFromRequest(req.headers.cookie)))) {
      await auth.revokeAccessToken(user.id, record.id);
      return reply.code(401).send({ error: 'Sign in required' });
    }
    // Success-metric line (deploy/README.md): a connection exists from here on.
    console.log(`[metric] agent_connect user=${user.id} via=pat scope=${projectIds ? projectIds.length : 'all'}`);
    // the plaintext token appears in this response and never again
    return { token, ...record };
  });

  app.delete<{ Params: { tokenId: string } }>('/api/tokens/:tokenId', async (req, reply) => {
    const user = tokenRouteUser(req, reply);
    if (!user) return;
    if (!(await auth.revokeAccessToken(user.id, req.params.tokenId))) {
      return reply.code(404).send({ error: 'Token not found' });
    }
    return { ok: true };
  });

  // ---------- projects ----------
  // Most recently edited first. Four store reads for the whole list, the
  // comments of the caller's papers from a cache (comments.ts), and no
  // git call: a project with no recorded edit is backfilled from its history
  // in the background and sorts by its creation until then.
  // ?archived=1: the rows taken off the list instead, an owner's archive and
  // the shared projects a member removed (a link visitor's row is deleted).
  app.get<{ Querystring: { archived?: string } }>('/api/projects', async (req) => {
    const user = reqUser(req);
    const archived = req.query.archived === '1';
    const [metas, opens, activity] = await Promise.all([store.listProjects(), store.listProjectOpens(listUserId(user)), activitySnapshot()]);
    const openOf = new Map(opens.map((o) => [o.projectId, o]));
    const rows = await Promise.all(metas.filter((m) => !m.deletedAt).flatMap((m) => {
      const open = openOf.get(m.id) ?? null;
      const access = archived
        ? (open?.hidden ? (isOwner(m, user) ? 'owner' : isMember(m, user) ? 'member' : null) : null)
        : listingAccess(m, user, open);
      return access ? [projectRow(m, user, open, activity.get(m.id), access)] : [];
    }));
    const unknown = rows.filter((r) => !r.lastEdit).map((r) => r.id);
    if (unknown.length) backfillLastEdits(unknown);
    // The line over the editor, of the branch the paper opens on; it stays off on a showcase.
    const me = looker(req);
    const news = me ? await commentNews(me.id, rows.filter((r) => !protectedProjects.has(r.id)).map((r) => ({ id: r.id, branch: r.opened?.branch ?? 'main' }))) : null;
    const recency = (r: { lastEdit: { at: string } | null; createdAt: string }) => r.lastEdit?.at ?? r.createdAt;
    return rows.map((r) => ({ ...r, news: news?.get(r.id) ?? null })).sort((a, b) => recency(b).localeCompare(recency(a)) || b.createdAt.localeCompare(a.createdAt));
  });

  // Trash: soft-deleted projects the user owns, newest first. Restorable until
  // purgeAt; the daily sweep removes them on its first run after it.
  app.get('/api/projects/trash', async (req) => {
    const user = reqUser(req);
    const mine = (await store.listProjects()).filter((m) => !!m.deletedAt && !store.beingPurged(m) && (auth.AUTH_ENABLED ? isOwner(m, user) : true));
    mine.sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
    return Promise.all(mine.map(async (m) => {
      const at = Date.parse(m.deletedAt!);
      return { id: m.id, name: m.name, deletedAt: m.deletedAt, purgeAt: Number.isNaN(at) ? null : restorableUntil(new Date(at)), thumb: await projectThumb(m) };
    }));
  });

  // Auto-provisioning (GITLAB_TOKEN + GITLAB_DEFAULT_GROUP): a new project is
  // also created on GitLab. Failure never fails the request: the project
  // exists locally, `remotePending` marks it, and the error rides along.
  const provisionNew = async (meta: store.ProjectMeta, req: any, namespace?: string): Promise<string | undefined> => {
    if (!provisioningEnabled()) return undefined;
    try {
      const r = await provisionProject(meta, { userId: reqUser(req)?.id || 'local', namespace });
      return r.ok ? undefined : r.error;
    } catch (err: any) {
      // provisionProject is written not to throw; if it ever does, the local
      // project must still be answered, never deleted or 500ed over GitLab.
      req.log.error({ err }, 'provisioning threw');
      return `GitLab provisioning failed: ${err?.message || err}`;
    }
  };

  // No `files` and no `template` seeds the default article; `files: {}` or
  // `template: "blank"` creates a project with no files at all.
  app.post<{ Body: { name?: string; files?: Record<string, string> | null; template?: string; namespace?: string } }>('/api/projects', async (req, reply) => {
    // With accounts on, an ownerless project would be every user's (isMember).
    if (auth.AUTH_ENABLED && !reqUser(req)) return reply.code(401).send({ error: 'Sign in required' });
    const { name = 'Untitled project', files, template, namespace } = req.body || {};
    let seed: Record<string, string | Buffer> | undefined;
    let resolved: TemplateSeed | undefined;
    if (files !== undefined && files !== null) {
      const bad = seedError(files);
      if (bad) return reply.code(400).send({ error: bad });
      seed = files;
    }    if (template) {
      try {
        resolved = await resolveTemplateSeed(template, { projectName: name, author: reqUser(req)?.name, viewer: reqUser(req)?.id });
        seed = resolved.files;
      } catch (err: any) {
        return reply.code(400).send({ error: err.message });
      }
    }
    if (await storageFull(reply, reqUser(req)?.id, reqUser(req), seedBytes(seed), 'create')) return;
    // Every path shape the caller controls is screened by seedError and
    // kitSeedProblem, so a write that still fails here is this server's fault
    // (a full disk, a read-only data directory) and answers 5xx. The errno
    // text names DATA_DIR, so it is logged and not returned.
    let meta: Awaited<ReturnType<typeof store.createProject>>;
    try {
      meta = await store.createProject(name, seed, reqUser(req)?.id);
    } catch (err: any) {
      req.log.error({ err }, 'createProject failed');
      return reply.code(500).send({ error: 'Could not create the project' });
    }
    noteEdit(meta.id, 'main', editorOf(reqUser(req)));
    const remoteError = await provisionNew(meta, req, namespace);
    const body = await publicMeta(meta, reqUser(req));
    // A venue kit that could not be downloaded still creates the project (from
    // a skeleton); the client says so rather than the request failing.
    return { ...body, ...(resolved?.venueKit ? { venueKit: resolved.venueKit } : {}), ...(remoteError ? { remoteError } : {}) };
  });

  const isListedInvitation = (i: store.Invitation) => ['pending', 'declined', 'expired'].includes(stateOf(i));
  /** A share as stored: roles only where they differ from "Can edit". */
  const shareOf = (collaborators: string[], roles: Record<string, 'review' | 'view'>, links: ShareLink[]): NonNullable<store.ProjectMeta['share']> => ({
    collaborators, ...(Object.keys(roles).length ? { roles } : {}), links: pruneLinks(links),
  });
  /** `roles` kept to the entries in `keep`, with each of `set` given `role`. */
  const withRoles = (roles: Record<string, 'review' | 'view'>, keep: string[], set: string[], role: ShareRole): Record<string, 'review' | 'view'> => {
    const next: Record<string, 'review' | 'view'> = {};
    for (const [c, r] of Object.entries(roles)) if (keep.includes(normalizeEntry(c))) next[normalizeEntry(c)] = r;
    for (const c of set) { if (role === 'edit') delete next[c]; else next[c] = role; }
    return next;
  };
  const allEntries = (roles: Record<string, 'review' | 'view'>) => Object.keys(roles).map(normalizeEntry);
  /** Sockets close and reconnect, which re-runs the access check: the
   *  still-allowed resume under their role now, the rest are refused. The
   *  event reaches peer nodes (multi-node deploys) with the same effect. */
  const recheckSessions = (projectId: string) => {
    closeProjectConnections(projectId);
    publishProjectEvent({ type: 'access-changed', projectId });
    void store.readMeta(projectId).then(pruneMarks).catch((err) => console.error(`[aldine] removing the marks of people without access to ${projectId} failed`, err?.message || err));
  };
  /** `links` with every active one revoked at `at`. */
  const revokeAll = (links: ShareLink[], at: string) => links.map((l) => (l.revokedAt ? l : { ...l, revokedAt: at }));
  /** `mode` as clients before 1.17 send it: 'link' puts back the link at the
   *  project's address if no active link lets people in, 'private' revokes
   *  every link. `linkRole` is that address link's role. */
  const applyMode = (links: ShareLink[], mode: unknown, linkRole: unknown): ShareLink[] => {
    const at = new Date().toISOString();
    if (mode === 'private') return revokeAll(links, at);
    if (mode !== 'link') return links;
    const role: ShareRole = linkRole === 'view' ? 'review' : isShareRole(linkRole) ? linkRole : 'edit';
    const address = links.find((l) => !l.token && linkActive(l));
    if (address) return isShareRole(linkRole) ? links.map((l) => (l === address ? { ...l, role } : l)) : links;
    if (links.some((l) => linkActive(l))) return links;
    return [...links.filter((l) => l.id !== ADDRESS_LINK_ID), { id: ADDRESS_LINK_ID, role, createdAt: at }];
  };
  /** Does some link let fewer people in, or with a narrower role, than before? */
  const linksNarrowed = (before: ShareLink[], after: ShareLink[]) => before.some((l) => {
    if (!linkActive(l)) return false;
    const now = after.find((x) => x.id === l.id);
    return !now || !linkActive(now) || now.role !== l.role || (!!l.guests && !now.guests);
  });

  // ---------- sharing (owner only) ----------
  // The share list and the share links are the only sources of access. With
  // accounts on, an address or ORCID iD added to the list becomes an
  // invitation instead, and joins the list when its person accepts
  // (POST /api/invitations/:invite/accept). `role` is the role of the entries
  // this save adds (edit when absent); `mode` and `linkRole` are read as
  // applyMode says.
  app.post<{ Params: { id: string }; Body: { mode?: 'private' | 'link'; collaborators?: string[]; previous?: string[]; linkRole?: ShareRole; role?: ShareRole } }>(
    '/api/projects/:id/share', async (req, reply) => {
      const meta = await store.readMeta(req.params.id);
      const user = reqUser(req);
      if (!isOwner(meta, user)) return reply.code(403).send({ error: 'Only the owner can change sharing' });
      const role: ShareRole = isShareRole(req.body?.role) ? req.body!.role! : 'edit';
      const prev = (meta.share?.collaborators || []).map(normalizeEntry);
      // An entry is an email address or an ORCID iD (the only way to invite a
      // researcher whose ORCID account shares no email).
      const named = Array.isArray(req.body?.collaborators)
        ? [...new Set(req.body!.collaborators.map((c) => normalizeEntry(String(c).trim())).filter((c) => isOrcidId(c) || isEmailAddress(c)))].slice(0, MAX_SHARE_ENTRIES)
        : null;
      const requested = named ?? prev;
      const added = requested.filter((c) => !prev.includes(c));
      const links = applyMode(linksOf(meta), req.body?.mode, req.body?.linkRole);
      // Gaining access needs no socket to reconnect: only a share that lets
      // fewer people in drops them (below).
      const narrows = (list: string[]) => linksNarrowed(linksOf(meta), links) || prev.some((c) => !list.includes(c));
      if (!auth.AUTH_ENABLED || !user) {
        // Nobody signs in to accept anything: the list is the share.
        const revoke = narrows(requested);
        const saved = await store.updateMeta(meta.id, (m) => {
          const list = named ?? (m.share?.collaborators || []).map(normalizeEntry);
          return { ...m, share: shareOf(list, withRoles(rolesOf(m), list, added, role), applyMode(linksOf(m), req.body?.mode, req.body?.linkRole)) };
        });
        if (revoke) recheckSessions(meta.id);
        return { ...(await publicMeta(saved, user)), invited: 0, notEmailed: added.filter((c) => !isOrcidId(c)), reason: 'accounts-off' };
      }
      const own = new Set([...recipientKeys(user), ...(user.email ? [user.email.toLowerCase()] : [])]);
      // `previous` is the list the owner's dialog started from: only what they
      // took off it goes, so someone who accepted while it was open stays.
      const previous = Array.isArray(req.body?.previous) ? new Set(req.body!.previous.map((c) => normalizeEntry(String(c).trim()))) : null;
      // Without `collaborators` the save is about something else: everyone stays.
      const keptOf = (list: string[]) => (!named ? list : previous ? list.filter((c) => requested.includes(c) || !previous.has(c)) : requested.filter((c) => list.includes(c)));
      const kept = keptOf(prev);
      const invitations = await store.listProjectInvitations(meta.id);
      const open = invitations.filter((i) => stateOf(i) === 'pending');
      const fresh = added.filter((c) => !own.has(c) && !open.some((i) => i.to === c));
      if (kept.length + open.length + fresh.length > MAX_SHARE_ENTRIES) {
        return reply.code(400).send({ error: `A project has room for ${MAX_SHARE_ENTRIES} collaborators and open invitations together; this would make ${kept.length + open.length + fresh.length}` });
      }
      // The whole change or none of it: a list cut short at the limit would
      // drop people the owner typed without them noticing.
      if (fresh.length && !(await shareLimiter.take(`u:${user.id}`, Date.now(), fresh.length))) {
        return reply.code(429).send({ error: `You can invite at most ${shareBurst} people an hour, so nothing was saved. Invite fewer people at once, or try again later.` });
      }
      const revoke = narrows(kept);
      // A role stays with its entry while the entry is shared, or invited on
      // the dialog's list (Invite again keeps it).
      const invited = invitations.filter((i) => isListedInvitation(i)).map((i) => i.to);
      // The list, the roles and the links as they are when this writes: a
      // removal, a new role, a revoke or a visitor coming in meanwhile stays.
      const saved = await store.updateMeta(meta.id, (m) => {
        const now = keptOf((m.share?.collaborators || []).map(normalizeEntry));
        return { ...m, share: shareOf(now, withRoles(rolesOf(m), [...now, ...invited], fresh, role), applyMode(linksOf(m), req.body?.mode, req.body?.linkRole)) };
      });
      if (revoke) recheckSessions(meta.id);
      const staged = await stageInvitations(saved, user, fresh);
      const report = await sendInvitations(staged, saved, user);
      return { ...(await publicMeta(saved, user)), ...report, invitations: await ownerInvitations(req, meta.id) };
    });

  // Take one person off the share list, and nothing else: unlike a save of
  // the whole list, a dialog holding an older list cannot re-invite someone
  // removed elsewhere. A share link they came in through still lets them in.
  app.delete<{ Params: { id: string; entry: string } }>('/api/projects/:id/collaborators/:entry', async (req, reply) => {
    const meta = await store.readMeta(req.params.id);
    const user = reqUser(req);
    if (!isOwner(meta, user)) return reply.code(403).send({ error: 'Only the owner can change sharing' });
    const entry = normalizeEntry(req.params.entry.trim());
    if (!(meta.share?.collaborators || []).some((c) => normalizeEntry(c) === entry)) return reply.code(404).send({ error: `${entry} has no access to remove` });
    const saved = await store.updateMeta(meta.id, (m) => {
      const list = (m.share?.collaborators || []).filter((c) => normalizeEntry(c) !== entry);
      return { ...m, share: shareOf(list, withRoles(rolesOf(m), allEntries(rolesOf(m)).filter((c) => c !== entry), [], 'edit'), linksOf(m)) };
    });
    recheckSessions(meta.id);
    return publicMeta(saved, user);
  });

  // The names and pictures of the accounts on the share list: the roster is
  // the owner's, so only the owner sees whom its entries belong to.
  app.get<{ Params: { id: string } }>('/api/projects/:id/collaborators', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'see who has access');
    if (!meta) return;
    return collaboratorAccounts(meta);
  });

  // "Can edit", "Can review" or "Can view" for one person with access or
  // with an open invitation. Their sockets reconnect under the new role at once.
  app.put<{ Params: { id: string; entry: string }; Body: { role?: unknown } }>('/api/projects/:id/collaborators/:entry', async (req, reply) => {
    const meta = await store.readMeta(req.params.id);
    const user = reqUser(req);
    if (!isOwner(meta, user)) return reply.code(403).send({ error: 'Only the owner can change sharing' });
    const role = req.body?.role;
    if (!isShareRole(role)) return reply.code(400).send({ error: 'role must be "edit", "review" or "view"' });
    const entry = normalizeEntry(req.params.entry.trim());
    const shared = (meta.share?.collaborators || []).some((c) => normalizeEntry(c) === entry);
    const invited = !shared && (await store.listProjectInvitations(meta.id)).some((i) => i.to === entry && isListedInvitation(i));
    if (!shared && !invited) return reply.code(404).send({ error: `${entry} has no access or open invitation` });
    const changed = (rolesOf(meta)[entry] ?? 'edit') !== role;
    const saved = await store.updateMeta(meta.id, (m) => ({ ...m, share: shareOf(m.share?.collaborators || [], withRoles(rolesOf(m), allEntries(rolesOf(m)), [entry], role), linksOf(m)) }));
    if (changed && shared) recheckSessions(meta.id);
    return publicMeta(saved, user);
  });

  // ---------- share links (owner only) ----------
  // Each link has its own token and role; the owner names it, may give it an
  // expiry, and revokes it. Revoking or expiring ends the access of everyone
  // who came in through it, open sessions included, and no one else's.
  const linkError = (body: { role?: unknown; label?: unknown; expiresAt?: unknown; guests?: unknown }, partial: boolean): string | null => {
    if (!(partial && body.role === undefined) && !isShareRole(body.role)) return 'role must be "edit", "review" or "view"';
    if (body.guests !== undefined && typeof body.guests !== 'boolean') return 'guests must be true or false';
    if (body.label !== undefined && body.label !== null && (typeof body.label !== 'string' || body.label.length > MAX_LINK_LABEL)) return `A link's name is at most ${MAX_LINK_LABEL} characters`;
    if (body.expiresAt !== undefined && body.expiresAt !== null) {
      const at = typeof body.expiresAt === 'string' ? Date.parse(body.expiresAt) : NaN;
      if (Number.isNaN(at)) return 'expiresAt must be an ISO 8601 date';
      if (at <= Date.now()) return 'Choose an expiry date in the future';
    }
    return null;
  };
  const cleanLabel = (label: unknown) => (typeof label === 'string' ? label.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() : '');

  app.post<{ Params: { id: string }; Body: { role?: unknown; label?: unknown; expiresAt?: unknown; guests?: unknown } }>('/api/projects/:id/links', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'create share links');
    if (!meta) return;
    if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'Share links need accounts' });
    const body = req.body ?? {};
    const bad = linkError(body, false);
    if (bad) return reply.code(400).send({ error: bad });
    if (linksOf(meta).filter((l) => linkActive(l)).length >= MAX_ACTIVE_LINKS) return reply.code(400).send({ error: `A project can have ${MAX_ACTIVE_LINKS} share links at once. Revoke one first.` });
    const label = cleanLabel(body.label);
    const link: ShareLink = {
      id: newLinkId(), token: newLinkToken(), role: body.role as ShareRole, createdAt: new Date().toISOString(),
      ...(label ? { label } : {}),
      ...(typeof body.expiresAt === 'string' ? { expiresAt: new Date(Date.parse(body.expiresAt)).toISOString() } : {}),
      ...(body.guests === true ? { guests: true } : {}),
    };
    const saved = await store.updateMeta(meta.id, (m) => ({ ...m, share: shareOf(m.share?.collaborators ?? [], rolesOf(m), [...linksOf(m), link]) }));
    return { ...(await publicMeta(saved, reqUser(req))), link: ownerLinkView(link) };
  });

  // A new name, role, expiry (null clears the name or the expiry) or guest
  // setting. A narrower role applies to open sessions at once; closing a
  // link to guests also forgets its guests, so opening it again later
  // brings none of them back.
  app.patch<{ Params: { id: string; link: string }; Body: { role?: unknown; label?: unknown; expiresAt?: unknown; guests?: unknown } }>('/api/projects/:id/links/:link', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'change share links');
    if (!meta) return;
    const body = req.body ?? {};
    const bad = linkError(body, true);
    if (bad) return reply.code(400).send({ error: bad });
    const before = linksOf(meta).find((l) => l.id === req.params.link && !l.revokedAt);
    if (!before) return reply.code(404).send({ error: 'No such share link on this project' });
    if (body.guests === true && !before.token) return reply.code(400).send({ error: 'The project\'s address admits accounts only. Make a new link for guests.' });
    const saved = await store.updateMeta(meta.id, (m) => ({
      ...m,
      share: shareOf(m.share?.collaborators ?? [], rolesOf(m), linksOf(m).map((l) => {
        if (l.id !== before.id) return l;
        const { label: _l, expiresAt: _e, guests: _g, members, ...rest } = l;
        const label = body.label === undefined ? l.label : cleanLabel(body.label);
        const expiresAt = body.expiresAt === undefined ? l.expiresAt : typeof body.expiresAt === 'string' ? new Date(Date.parse(body.expiresAt)).toISOString() : undefined;
        const guests = body.guests === undefined ? !!l.guests : body.guests === true;
        const kept = guests ? members : members?.filter((x) => !isGuestId(x.id));
        return {
          ...rest, role: isShareRole(body.role) ? body.role : l.role, ...(label ? { label } : {}), ...(expiresAt ? { expiresAt } : {}),
          ...(guests ? { guests: true } : {}), ...(kept?.length ? { members: kept } : {}),
        };
      })),
    }));
    if (linksNarrowed([before], linksOf(saved))) recheckSessions(meta.id);
    return publicMeta(saved, reqUser(req));
  });

  app.delete<{ Params: { id: string; link: string } }>('/api/projects/:id/links/:link', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'revoke share links');
    if (!meta) return;
    if (!linksOf(meta).some((l) => l.id === req.params.link && !l.revokedAt)) return reply.code(404).send({ error: 'No such share link on this project' });
    const at = new Date().toISOString();
    const saved = await store.updateMeta(meta.id, (m) => ({ ...m, share: shareOf(m.share?.collaborators ?? [], rolesOf(m), linksOf(m).map((l) => (l.id === req.params.link && !l.revokedAt ? { ...l, revokedAt: at } : l))) }));
    recheckSessions(meta.id);
    return publicMeta(saved, reqUser(req));
  });

  // Come in through a share link: the link's token is the only credential,
  // and the account is recorded on the link so that access ends with it.
  // Off the /api/projects/:id surface because the caller has no access yet.
  app.post<{ Body: { project?: unknown; token?: unknown } }>('/api/share-links/join', async (req, reply) => {
    const user = reqUser(req);
    if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'Share links need accounts' });
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    const projectId = typeof req.body?.project === 'string' ? req.body.project : '';
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const unknown = () => reply.code(404).send({ error: 'This share link does not work. Check that you copied all of it, or ask the project owner for a new one.', code: 'unknown' });
    if (!PROJECT_ID_RE.test(projectId) || !LINK_TOKEN_RE.test(token)) return unknown();
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(projectId); } catch { return unknown(); }
    if (meta.deletedAt) return unknown();
    const link = linkByToken(meta, token);
    if (!link) return unknown();
    if (link.revokedAt) return reply.code(410).send({ error: 'The owner turned this share link off. Ask them for a new one.', code: 'revoked' });
    if (linkExpired(link)) return reply.code(410).send({ error: `This share link expired on ${link.expiresAt!.slice(0, 10)}. Ask the project owner for a new one.`, code: 'expired' });
    if (!link.members?.some((m) => m.id === user.id)) {
      if ((link.members?.length ?? 0) >= MAX_LINK_MEMBERS) return reply.code(409).send({ error: `${MAX_LINK_MEMBERS} people have joined through this link already. Ask the project owner for a new one.`, code: 'full' });
      const at = new Date().toISOString();
      let refused = false;
      const saved = await store.updateMeta(meta.id, (m) => {
        const now = linksOf(m).find((l) => l.id === link.id);
        // Revoked or expired since the read above: no one comes in.
        if (!now || !linkActive(now)) { refused = true; return null; }
        if (now.members?.some((x) => x.id === user.id)) return null;
        return { ...m, share: shareOf(m.share?.collaborators ?? [], rolesOf(m), linksOf(m).map((l) => (l.id === link.id ? { ...l, members: [...(l.members ?? []), { id: user.id, at }] } : l))) };
      });
      if (refused) return reply.code(410).send({ error: 'The owner turned this share link off. Ask them for a new one.', code: 'revoked' });
      meta = saved;
    }
    return { ok: true, projectId: meta.id, role: roleOf(meta, user) };
  });

  /** The active link `token` opens on project `projectId`, or the reply
   *  that says why there is none (sent). */
  const activeLinkFor = async (reply: FastifyReply, projectId: string, token: string): Promise<{ meta: store.ProjectMeta; link: ShareLink } | null> => {
    const unknown = () => { reply.code(404).send({ error: 'This share link does not work. Check that you copied all of it, or ask the project owner for a new one.', code: 'unknown' }); return null; };
    if (!PROJECT_ID_RE.test(projectId) || !LINK_TOKEN_RE.test(token)) return unknown();
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(projectId); } catch { return unknown(); }
    if (meta.deletedAt) return unknown();
    const link = linkByToken(meta, token);
    if (!link) return unknown();
    if (link.revokedAt) { reply.code(410).send({ error: 'The owner turned this share link off. Ask them for a new one.', code: 'revoked' }); return null; }
    if (linkExpired(link)) { reply.code(410).send({ error: `This share link expired on ${link.expiresAt!.slice(0, 10)}. Ask the project owner for a new one.`, code: 'expired' }); return null; }
    return { meta, link };
  };
  const bodyString = (v: unknown) => (typeof v === 'string' ? v : '');

  // What a link offers someone who is not signed in, before they choose
  // between joining as a guest and signing in: the token is the credential,
  // so this says no more than the link itself would.
  app.post<{ Body: { project?: unknown; token?: unknown } }>('/api/share-links/peek', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'Share links need accounts' });
    if (!(await visitLimiter.take(clientKey(req, reqUser(req)?.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    const found = await activeLinkFor(reply, bodyString(req.body?.project), bodyString(req.body?.token));
    if (!found) return;
    const { meta, link } = found;
    return { project: meta.name, role: link.role, guests: !!link.guests, ...(link.label ? { label: link.label } : {}) };
  });

  // Come in as a guest: no account, a name, and the link's token. The guest
  // is recorded on the link like an account (and counts toward its member
  // places), and this browser gets a guest cookie for the project
  // (guest.ts). A browser that is already a guest through the same link
  // keeps its guest and only changes the name.
  app.post<{ Body: { project?: unknown; token?: unknown; name?: unknown } }>('/api/share-links/guest', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'Share links need accounts' });
    if (reqUser(req)) {
      return reply.code(409).send({ error: 'You are signed in. Open the link again to join with your account.', code: 'signed-in' });
    }
    if (!(await guestJoinLimiter.take(clientKey(req)))) return reply.code(429).send({ error: 'Too many guests joined from this network just now. Try again in a minute.' });
    const name = cleanGuestName(req.body?.name);
    if (!name) return reply.code(400).send({ error: 'Enter the name the others see you by, up to 60 characters.', code: 'name' });
    const found = await activeLinkFor(reply, bodyString(req.body?.project), bodyString(req.body?.token));
    if (!found) return;
    const { meta, link } = found;
    if (!link.guests) return reply.code(403).send({ error: 'This link opens the project for accounts only. Sign in or create an account to open it.', code: 'account-only' });
    const prev = guestEntry(req.headers.cookie, meta.id);
    const kept = prev && prev.linkId === link.id && link.members?.some((m) => m.id === prev.guestId) ? prev.guestId : null;
    const full = () => reply.code(409).send({ error: `${MAX_LINK_MEMBERS} people have joined through this link already. Ask the project owner for a new one.`, code: 'full' });
    if (!kept) {
      if ((link.members?.length ?? 0) >= MAX_LINK_MEMBERS) return full();
      if (!(await guestLinkLimiter.take(`${meta.id}:${link.id}`))) return reply.code(429).send({ error: 'Many guests joined through this link just now. Try again in a minute.' });
    }
    const guestId = kept ?? newGuestId();
    const at = new Date().toISOString();
    let refused: 'revoked' | 'account-only' | 'full' | null = null;
    await store.updateMeta(meta.id, (m) => {
      const now = linksOf(m).find((l) => l.id === link.id);
      // Changed since the read above: revoked, expired, closed to guests or full.
      if (!now || !linkActive(now)) { refused = 'revoked'; return null; }
      if (!now.guests) { refused = 'account-only'; return null; }
      const members = now.members ?? [];
      const mine = members.find((x) => x.id === guestId);
      if (!mine && members.length >= MAX_LINK_MEMBERS) { refused = 'full'; return null; }
      if (!mine && kept) { refused = 'revoked'; return null; }
      const next = mine ? members.map((x) => (x.id === guestId ? { ...x, name } : x)) : [...members, { id: guestId, at, name }];
      return { ...m, share: shareOf(m.share?.collaborators ?? [], rolesOf(m), linksOf(m).map((l) => (l.id === link.id ? { ...l, members: next } : l))) };
    });
    if (refused === 'full') return full();
    if (refused === 'account-only') return reply.code(403).send({ error: 'This link opens the project for accounts only. Sign in or create an account to open it.', code: 'account-only' });
    if (refused) return reply.code(410).send({ error: 'The owner turned this share link off. Ask them for a new one.', code: 'revoked' });
    reply.header('set-cookie', guestCookie(req.headers.cookie, meta.id, link.id, guestId));
    return { ok: true, projectId: meta.id, role: link.role, guest: { projectId: meta.id, id: guestId, name: guestDisplayName(name) } };
  });

  // A guest leaves project `project`: off the link they came in through
  // (a place on it again) and out of this browser's guest cookie, which
  // goes when it was the last project in it.
  app.post<{ Body: { project?: unknown } }>('/api/auth/guest/leave', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'Guests need accounts on the server' });
    const project = bodyString(req.body?.project);
    if (!PROJECT_ID_RE.test(project)) return reply.code(400).send({ error: 'project must be a project id' });
    const entry = guestEntry(req.headers.cookie, project);
    if (!entry) return { ok: true, left: false };
    await store.updateMeta(project, (m) => {
      const link = linksOf(m).find((l) => l.id === entry.linkId);
      if (!link?.members?.some((x) => x.id === entry.guestId)) return null;
      const { members: all, ...rest } = link;
      const members = all.filter((x) => x.id !== entry.guestId);
      return { ...m, share: shareOf(m.share?.collaborators ?? [], rolesOf(m), linksOf(m).map((l) => (l.id === link.id ? { ...rest, ...(members.length ? { members } : {}) } : l))) };
    }).catch(() => { /* a project gone leaves nothing to leave */ });
    reply.header('set-cookie', guestCookieWithout(req.headers.cookie, project));
    return { ok: true, left: true };
  });

  /** The address an invitation link is copied with: the configured public
   *  URL, else this request's origin, base path included either way. */
  const inviteLink = (req: FastifyRequest, id: string) => `${publicBase(req)}/invite/${id}`;
  /** What the share dialog lists: open, declined and expired invitations.
   *  An accepted one is a share entry by now; a withdrawn one is gone. */
  const ownerInvitations = async (req: FastifyRequest, projectId: string) => (await store.listProjectInvitations(projectId))
    .filter((i) => isListedInvitation(i))
    .map((i) => ({ id: i.id, to: i.to, state: stateOf(i), createdAt: i.createdAt, expiresAt: i.expiresAt, emailedAt: i.emailedAt, respondedAt: i.respondedAt, link: inviteLink(req, i.id) }));

  /** A new invitation for each entry. An earlier one to the same entry that
   *  is no longer open is replaced, and its link stops working. */
  const stageInvitations = async (meta: store.ProjectMeta, owner: auth.PublicUser, to: string[]): Promise<store.Invitation[]> => {
    if (!to.length) return [];
    const existing = await store.listProjectInvitations(meta.id);
    const now = Date.now();
    const staged: store.Invitation[] = [];
    for (const entry of to) {
      for (const old of existing) if (old.to === entry) await store.deleteInvitation(old.id);
      const inv: store.Invitation = {
        id: newInvitationId(), projectId: meta.id, to: entry, invitedBy: owner.id, createdAt: new Date(now).toISOString(),
        expiresAt: inviteExpiry(now), status: 'pending', respondedAt: null, emailedAt: null,
      };
      await store.setInvitation(inv);
      staged.push(inv);
    }
    return staged;
  };

  /** One invitation from the owner's hourly budget, for inviting one person
   *  (again or for the first time); false after replying. */
  const takeInvite = async (owner: auth.PublicUser, reply: any): Promise<boolean> => {
    if (await shareLimiter.take(`u:${owner.id}`)) return true;
    reply.code(429).send({ error: `You can invite at most ${shareBurst} people an hour. Try again later.` });
    return false;
  };

  /** Mail each invitation to an address once, within the owner's mail
   *  budget. Never throws: the invitation is saved before this runs, and one
   *  that cannot be mailed is reported for the owner to send the link
   *  themselves. ORCID iDs have no address to mail and are not reported. */
  const sendInvitations = async (invs: store.Invitation[], meta: store.ProjectMeta, owner: auth.PublicUser): Promise<InviteReport> => {
    const to = invs.filter((i) => !isOrcidId(i.to));
    if (to.length === 0) return { invited: 0, notEmailed: [] };
    const skip = (reason: InviteReport['reason'], addrs = to.map((i) => i.to)): InviteReport => ({ invited: 0, notEmailed: addrs, reason });
    if (!sendsEmail()) return skip('no-mail');
    // An unconfirmed address is whatever the person typed at sign-up: a
    // throwaway account must not get this instance to mail strangers.
    if (owner.emailPending) return skip('unconfirmed');
    const ownerLabel = owner.name || owner.email || '';
    const allowed: store.Invitation[] = [];
    const limited: string[] = [];
    for (const inv of to) {
      if (limited.length === 0 && await inviteLimiter.take(`u:${owner.id}`)) allowed.push(inv);
      else limited.push(inv.to);
    }
    // SMTP/SES can hang; past the wait the mail still goes out, it is just
    // not reported as failed.
    const results = await Promise.all(allowed.map((inv) => {
      const sent = email.sendMail(invitationMail(inv.to, ownerLabel, meta.name, `${config.publicUrl}/invite/${inv.id}`)).then(() => true, (err) => {
        console.error(`[aldine] invitation email to ${inv.to} failed:`, err?.message || err);
        return false;
      });
      return Promise.race([sent, new Promise<boolean>((r) => setTimeout(() => r(true), 10_000).unref?.())]);
    }));
    const at = new Date().toISOString();
    for (const [i, inv] of allowed.entries()) if (results[i]) await store.updatePendingInvitation(inv.id, { emailedAt: at });
    const failed = allowed.filter((_, i) => !results[i]).map((i) => i.to);
    const invited = allowed.length - failed.length;
    if (limited.length) return { invited, notEmailed: [...failed, ...limited], reason: 'limit' };
    if (failed.length) return { invited, notEmailed: failed, reason: 'failed' };
    return { invited, notEmailed: [] };
  };

  /** The owner's own invitation of this project, or null after replying. */
  const ownedInvitation = async (req: any, reply: any): Promise<{ meta: store.ProjectMeta; inv: store.Invitation } | null> => {
    const meta = await requireOwner(req, reply, 'manage invitations');
    if (!meta) return null;
    if (!auth.AUTH_ENABLED) { reply.code(404).send({ error: 'Invitations need accounts' }); return null; }
    const inv = await store.getInvitation(String(req.params.invite));
    if (!inv || inv.projectId !== meta.id) { reply.code(404).send({ error: 'No such invitation on this project' }); return null; }
    return { meta, inv };
  };

  app.get<{ Params: { id: string } }>('/api/projects/:id/invitations', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'see its invitations');
    if (!meta) return;
    return auth.AUTH_ENABLED ? ownerInvitations(req, meta.id) : [];
  });

  // Invite one address or iD: a new person, or again after a decline or expiry.
  // `role` sets the invited entry's role; absent keeps the one it had (Invite again).
  app.post<{ Params: { id: string }; Body: { to?: string; role?: ShareRole } }>('/api/projects/:id/invitations', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'invite people');
    if (!meta) return;
    const user = reqUser(req);
    if (!auth.AUTH_ENABLED || !user) return reply.code(404).send({ error: 'Invitations need accounts' });
    const entry = normalizeEntry(String(req.body?.to ?? '').trim());
    if (!isOrcidId(entry) && !isEmailAddress(entry)) return reply.code(400).send({ error: 'Not an email address or ORCID iD' });
    if (recipientKeys(user).includes(entry) || entry === user.email?.toLowerCase()) return reply.code(400).send({ error: 'That is you: you own this project' });
    const kept = meta.share?.collaborators || [];
    if (kept.includes(entry)) return reply.code(409).send({ error: `${entry} already has access` });
    const open = (await store.listProjectInvitations(meta.id)).filter((i) => stateOf(i) === 'pending');
    if (open.some((i) => i.to === entry)) return reply.code(409).send({ error: `${entry} already has an open invitation` });
    if (kept.length + open.length + 1 > MAX_SHARE_ENTRIES) return reply.code(400).send({ error: `A project has room for ${MAX_SHARE_ENTRIES} collaborators and open invitations together` });
    if (!(await takeInvite(user, reply))) return;
    const role = req.body?.role;
    if (isShareRole(role)) {
      await store.updateMeta(meta.id, (m) => ({ ...m, share: shareOf(m.share?.collaborators ?? [], withRoles(rolesOf(m), allEntries(rolesOf(m)), [entry], role), linksOf(m)) }));
    }
    const staged = await stageInvitations(meta, user, [entry]);
    const report = await sendInvitations(staged, meta, user);
    return { ...report, invitations: await ownerInvitations(req, meta.id) };
  });

  // Mail an open invitation again, and give it a fresh 14 days. An expired
  // one opens again under the same link.
  app.post<{ Params: { id: string; invite: string } }>('/api/projects/:id/invitations/:invite/resend', async (req, reply) => {
    const found = await ownedInvitation(req, reply);
    if (!found) return;
    const { meta, inv } = found;
    if (inv.status !== 'pending') return reply.code(409).send({ error: inv.status === 'declined' ? `${inv.to} declined this invitation: invite them again instead` : 'This invitation is no longer open' });
    if (stateOf(inv) === 'expired') {
      const open = (await store.listProjectInvitations(meta.id)).filter((i) => stateOf(i) === 'pending');
      if ((meta.share?.collaborators.length ?? 0) + open.length + 1 > MAX_SHARE_ENTRIES) return reply.code(400).send({ error: `A project has room for ${MAX_SHARE_ENTRIES} collaborators and open invitations together` });
    }
    if (!(await store.updatePendingInvitation(inv.id, { expiresAt: inviteExpiry() }))) return reply.code(409).send({ error: 'This invitation was answered a moment ago' });
    const report = await sendInvitations([inv], meta, reqUser(req)!);
    return { ...report, invitations: await ownerInvitations(req, meta.id) };
  });

  // Withdraw an open invitation (its link then says so), or clear a declined
  // or expired one from the list.
  app.delete<{ Params: { id: string; invite: string } }>('/api/projects/:id/invitations/:invite', async (req, reply) => {
    const found = await ownedInvitation(req, reply);
    if (!found) return;
    const { meta, inv } = found;
    if (inv.status === 'accepted') return reply.code(409).send({ error: `${inv.to} accepted already: remove them from the people with access instead` });
    if (inv.status === 'pending') {
      if (!(await store.settleInvitation(inv.id, 'withdrawn', new Date().toISOString()))) return reply.code(409).send({ error: `${inv.to} answered this invitation a moment ago` });
    } else await store.deleteInvitation(inv.id);
    return { invitations: await ownerInvitations(req, meta.id) };
  });

  // ---------- invitations (the invitee's side) ----------
  // The link is not a credential: each of these takes a signed-in account
  // whose confirmed address, or ORCID iD, is the one invited. A bearer token
  // never reaches them (the guard above refuses tokens off the project
  // surface): accepting is the person's decision, not an agent's.
  /** The invitation behind a link, with its project, or null after replying.
   *  A trashed project's invitations behave as gone, like the project. */
  const linkedInvitation = async (req: any, reply: any): Promise<{ inv: store.Invitation; meta: store.ProjectMeta } | null> => {
    const id = String(req.params.invite);
    const inv = auth.AUTH_ENABLED && INVITE_ID_RE.test(id) ? await store.getInvitation(id) : null;
    const meta = inv ? await store.readMeta(inv.projectId).catch(() => null) : null;
    if (!inv || !meta || meta.deletedAt) {
      reply.code(404).send({ error: 'This invitation does not exist. The owner may have sent a newer one, or deleted the project.' });
      return null;
    }
    return { inv, meta };
  };
  /** How the signed-in account relates to an invitation. */
  const relation = (inv: store.Invitation, user: auth.PublicUser | null): 'signed-out' | 'match' | 'unconfirmed' | 'other' => {
    if (!user) return 'signed-out';
    if (recipientKeys(user).includes(inv.to)) return 'match';
    if (user.emailPending && user.email?.toLowerCase() === inv.to) return 'unconfirmed';
    return 'other';
  };
  const mismatch = (reply: any, inv: store.Invitation, rel: string, user: auth.PublicUser | null) => {
    if (rel === 'signed-out') return reply.code(401).send({ error: 'Sign in to answer this invitation' });
    if (rel === 'unconfirmed') return reply.code(403).send({ error: `Confirm your email address (${inv.to}) first, then answer the invitation` });
    return reply.code(403).send({ error: `This invitation is for ${inv.to}, and you are signed in as ${user?.email || user?.orcid || user?.name}` });
  };
  const closed = (reply: any, state: string) => reply.code(410).send({
    error: state === 'expired' ? 'This invitation expired. Ask the owner to send a new one.'
      : state === 'withdrawn' ? 'The owner withdrew this invitation.'
      : state === 'declined' ? 'You declined this invitation. Ask the owner to invite you again.'
      : 'This invitation was used already. Ask the owner to invite you again.',
    state,
  });

  // Pending invitations to the signed-in account, for its Home page.
  app.get('/api/invitations', async (req, reply) => {
    const user = reqUser(req);
    if (!auth.AUTH_ENABLED) return [];
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    const keys = recipientKeys(user);
    const now = Date.now();
    const rows = await Promise.all((keys.length ? await store.listInvitationsTo(keys) : []).filter((i) => stateOf(i, now) === 'pending').map(async (inv) => {
      const meta = await store.readMeta(inv.projectId).catch(() => null);
      if (!meta || meta.deletedAt) return null;
      return { id: inv.id, to: inv.to, state: 'pending' as const, createdAt: inv.createdAt, expiresAt: inv.expiresAt, project: { id: meta.id, name: meta.name }, ownerName: (await ownerName(meta)) ?? null };
    }));
    return rows.filter((r) => r !== null);
  });

  // Open review threads that wait on the signed-in account, across its
  // projects: open decisions it may take, unless it asked itself or someone
  // else was assigned who can take it, the most blocking first, then threads assigned to it, or @mentioning it with no answer from it since.
  app.get('/api/for-me', async (req, reply) => {
    const user = reqUser(req);
    if (!auth.AUTH_ENABLED) return [];
    if (!user || user.guest) return reply.code(401).send({ error: 'Sign in required' });
    const metas = await store.listProjects();
    const rows: Array<{ project: { id: string; name: string }; reason: 'decision' | 'assigned' | 'mentioned'; at: string; mentionedBy?: string; decision?: { question: string; waiting: string[] }; comment: { id: string; branch: string; file: string; quote: string; excerpt: string; body: string; author: string; createdAt: string; assignee?: comments.Comment['assignee'] } }> = [];
    // A link member assigned a thread sees it before opening the project once.
    const mine = metas.filter((m) => !m.deletedAt && canAccess(m, user));
    const threads = new Map<string, comments.Comment[]>();
    // A few datastore reads at a time: a cold cache must not open one per project at once.
    for (let i = 0; i < mine.length; i += 8) {
      await Promise.all(mine.slice(i, i + 8).map(async (m) => { threads.set(m.id, await comments.waitingThreads(m.id)); }));
    }
    const opens = new Map((await store.listProjectOpens(user.id)).map((o) => [o.projectId, o]));
    const decisions: comments.Comment[] = [];
    for (const m of mine) {
      // an address link lets every account in: its project's decisions wait only on those who have it on their list
      const decides = canEdit(m, user) && !protectedProjects.has(m.id) && listingAccess(m, user, opens.get(m.id) ?? null) !== null;
      for (const c of threads.get(m.id) ?? []) {
        const assigned = c.assignee?.id === user.id;
        const decision = isOpenDecision(c) && canEdit(m, user) && !protectedProjects.has(m.id)
          && (assigned || (decides && c.authorId !== user.id && (!c.assignee || !(await canDecide(m, c.assignee.id)))));
        if (decision) decisions.push(c);
        const mention = comments.openMention(c, user.id);
        if (!decision && !assigned && !mention) continue;
        rows.push({
          project: { id: m.id, name: m.name },
          reason: decision ? 'decision' : assigned ? 'assigned' : 'mentioned',
          at: decision ? c.createdAt : assigned ? c.assignee!.at : mention!.at,
          ...(!decision && !assigned ? { mentionedBy: mention!.by } : {}),
          ...(c.decision ? { decision: { question: c.decision.question, waiting: c.decision.waiting ?? [] } } : {}),
          comment: { id: c.id, branch: c.branch, file: c.file, quote: (c.anchor.quote ?? '').slice(0, 200), excerpt: excerpt(c.anchor.quote ?? '').slice(0, 200), body: c.body.slice(0, 300), author: c.author, createdAt: c.createdAt, ...(c.assignee ? { assignee: c.assignee } : {}) },
        });
      }
    }
    const rank = new Map(decisions.sort(byBlocking).map((c, i) => [c.id, i]));
    const place = (r: { reason: string; comment: { id: string } }) => (r.reason === 'decision' ? rank.get(r.comment.id)! : Infinity);
    rows.sort((a, b) => (place(a) === place(b) ? b.at.localeCompare(a.at) : place(a) - place(b)));
    // each kind has its own cap: decisions come first and would push out the rest
    return [...rows.filter((r) => r.reason === 'decision').slice(0, 100), ...rows.filter((r) => r.reason !== 'decision').slice(0, 100)];
  });

  // What the invitation page shows. The project's name only to the person
  // invited: a link that reached someone else names the owner, never the work.
  app.get<{ Params: { invite: string } }>('/api/invitations/:invite', async (req, reply) => {
    const found = await linkedInvitation(req, reply);
    if (!found) return;
    const { inv, meta } = found;
    const user = reqUser(req);
    const rel = relation(inv, user);
    return {
      id: inv.id,
      to: inv.to,
      state: stateOf(inv),
      expiresAt: inv.expiresAt,
      ownerName: (await ownerName(meta)) ?? null,
      relation: rel,
      signedInAs: user ? (user.email || user.orcid || user.name) : null,
      ...(rel === 'match' ? { project: { id: meta.id, name: meta.name }, role: rolesOf(meta)[inv.to] ?? 'edit', member: isMember(meta, user) } : {}),
    };
  });

  app.post<{ Params: { invite: string } }>('/api/invitations/:invite/accept', async (req, reply) => {
    const found = await linkedInvitation(req, reply);
    if (!found) return;
    const { inv } = found;
    const user = reqUser(req);
    const rel = relation(inv, user);
    if (rel !== 'match') return mismatch(reply, inv, rel, user);
    const state = stateOf(inv);
    const settled = state === 'pending' && await store.settleInvitation(inv.id, 'accepted', new Date().toISOString());
    if (settled) {
      // Gaining access needs no socket to reconnect, so no access-changed event.
      try {
        if (!(await store.addShareEntry(inv.projectId, inv.to))) return reply.code(404).send({ error: 'The project of this invitation was deleted' });
      } catch (err) {
        await store.setInvitation(inv);
        throw err;
      }
      // Taken off the list earlier: accepting puts it back.
      const open = await store.getProjectOpen(user!.id, inv.projectId);
      if (open?.hidden) await store.setProjectOpen({ ...open, hidden: false });
      return { ok: true, projectId: inv.projectId };
    }
    if (state === 'pending') {
      // Lost the race to an accept from another tab (only this identity can
      // accept), or to a decline or withdrawal.
      if ((await store.getInvitation(inv.id))?.status === 'accepted' && await store.addShareEntry(inv.projectId, inv.to)) return { ok: true, projectId: inv.projectId, already: true };
      return reply.code(409).send({ error: 'This invitation was answered or withdrawn a moment ago. Reload the page.' });
    }
    if (state === 'accepted' && isMember(await store.readMeta(inv.projectId), user)) return { ok: true, projectId: inv.projectId, already: true };
    return closed(reply, state);
  });

  app.post<{ Params: { invite: string } }>('/api/invitations/:invite/decline', async (req, reply) => {
    const found = await linkedInvitation(req, reply);
    if (!found) return;
    const { inv } = found;
    const user = reqUser(req);
    const rel = relation(inv, user);
    if (rel !== 'match') return mismatch(reply, inv, rel, user);
    const state = stateOf(inv);
    if (state === 'declined') return { ok: true };
    if (state === 'accepted') return reply.code(409).send({ error: 'You accepted this invitation already. To leave the project, ask its owner to remove you.' });
    if (state !== 'pending') return closed(reply, state);
    if (!(await store.settleInvitation(inv.id, 'declined', new Date().toISOString()))) {
      return reply.code(409).send({ error: 'This invitation was answered or withdrawn a moment ago. Reload the page.' });
    }
    return { ok: true };
  });

  // Claim an ownerless legacy project (created before auth was enabled).
  // First successful claim wins: the claimer becomes owner, sharing resets to
  // private (any pre-existing share config was authorless), and everyone
  // else's access ends — live sessions included, on every node.
  const claiming = new Set<string>(); // in-process mutex: one node resolves races deterministically
  app.post<{ Params: { id: string } }>('/api/projects/:id/claim', async (req, reply) => {
    if (!auth.AUTH_ENABLED) return reply.code(400).send({ error: 'Claiming applies only when accounts are enabled' });
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    if (claiming.has(req.params.id)) return reply.code(409).send({ error: 'Someone else is claiming this project' });
    claiming.add(req.params.id);
    try {
      let owned = false;
      const meta = await store.updateMeta(req.params.id, (m) => {
        owned = !!m.ownerId;
        return owned ? null : { ...m, ownerId: user.id, share: { collaborators: [], links: [] } };
      });
      if (owned) return reply.code(409).send({ error: 'This project already has an owner' });
      recheckSessions(meta.id);
      return publicMeta(meta, user);
    } finally {
      claiming.delete(req.params.id);
    }
  });

  // Test hook (never in production): strip ownership so the e2e suite can
  // fabricate the pre-auth legacy state against a fully materialized project.
  // Same env-gating idiom as ALDINE_RESET_ECHO.
  if (process.env.ALDINE_TEST_HOOKS === '1') {
    app.post<{ Params: { id: string } }>('/api/projects/:id/disown', async (req) => {
      await store.updateMeta(req.params.id, ({ ownerId: _o, share: _s, ...m }) => m);
      return { ok: true };
    });
  }

  // Test hook (never in production): make a project a showcase at runtime.
  // The collab sockets and GET project follow the set as it is; the REST
  // write guard above exists only when the set was non-empty at boot.
  if (process.env.ALDINE_TEST_HOOKS === '1') {
    app.post<{ Params: { id: string } }>('/api/test/showcase/:id', async (req) => {
      protectedProjects.add(req.params.id);
      return { ok: true };
    });
    app.delete<{ Params: { id: string } }>('/api/test/showcase/:id', async (req) => {
      protectedProjects.delete(req.params.id);
      return { ok: true };
    });
  }

  // Asked for at boot so the first gallery request is served from the cache
  // instead of waiting on the compiler.
  warmVenueCache();
  startTemplateRepoRefresh();
  app.get('/api/templates', async (req) => withPreviews(await listAllTemplates(reqUser(req)?.id)));
  /**
   * Page 1 of a template, as the chooser shows it (templatepreviews.ts). With
   * accounts on it is for signed-in users, like creating a project from it: a
   * template repository can be private to the operator's group. A `v` that is
   * not the current version is answered uncacheable, so a year-long cache
   * entry always holds the image its `v` names.
   */
  app.get<{ Querystring: { id?: string; v?: string } }>('/api/templates/preview', async (req, reply) => {
    if (auth.AUTH_ENABLED && !reqUser(req)) return reply.code(401).send({ error: 'Sign in required' });
    const id = typeof req.query.id === 'string' ? req.query.id : null;
    const img = id && templateVisibleTo(id, reqUser(req)?.id) ? readTemplatePreview(id) : null;
    if (!img) return reply.code(404).send({ error: 'No preview: this template has not been typeset yet' });
    const etag = `"${img.v}"`;
    const scope = auth.AUTH_ENABLED ? 'private' : 'public';
    reply
      .header('etag', etag)
      .header('cache-control', req.query.v === img.v ? `${scope}, max-age=31536000, immutable` : `${scope}, no-cache`)
      .header('x-content-type-options', 'nosniff');
    if (etagMatches(req.headers['if-none-match'], etag)) return reply.code(304).send();
    return reply.type('image/jpeg').send(img.bytes);
  });
  // Template repositories: their sync state, and a forced refresh. With auth
  // on, refreshing is for signed-in users; one sync per repository runs at a
  // time, so a burst of clicks costs one fetch.
  app.get('/api/templates/repos', async (req) => {
    const viewer = reqUser(req)?.id;
    if (viewer) await loadPersonalRepos(viewer);
    return { repos: [...templateRepoStates(), ...(viewer ? personalStates(viewer) : [])] };
  });
  app.post('/api/templates/repos/refresh', async (req, reply) => {
    const viewer = reqUser(req)?.id;
    if (auth.AUTH_ENABLED && !viewer) return reply.code(401).send({ error: 'Sign in required' });
    if (viewer) await loadPersonalRepos(viewer);
    const [shared, mine] = await Promise.all([syncAllTemplateRepos(), viewer ? syncPersonalRepos(viewer) : Promise.resolve([])]);
    return { repos: [...shared, ...mine] };
  });

  // Personal template repositories (Account settings). Session-only, like
  // the git host connections whose tokens they may be read with.
  app.get('/api/templates/personal', async (req, reply) => {
    if (requireSignIn(req, reply)) return;
    const user = reqUser(req);
    if (!user) return reply.code(404).send({ error: 'Personal template repositories need accounts (AUTH_ENABLED)' });
    const list = await loadPersonalRepos(user.id);
    return { max: personalLimit(), repos: list.map(personalView) };
  });
  app.post<{ Body: { label?: unknown; url?: unknown; ref?: unknown; path?: unknown } }>('/api/templates/personal', async (req, reply) => {
    if (requireSignIn(req, reply)) return;
    const user = reqUser(req);
    if (!user) return reply.code(404).send({ error: 'Personal template repositories need accounts (AUTH_ENABLED)' });
    if (personalLimit() === 0) return reply.code(404).send({ error: 'Personal template repositories are turned off on this server' });
    if (!(await templateRepoLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Too many repositories added in a short time. Try again in a minute.' });
    try {
      return { repo: await addPersonalRepo(user.id, req.body || {}) };
    } catch (err) {
      if (err instanceof PersonalRepoError) return reply.code(400).send({ error: err.message });
      throw err;
    }
  });
  app.delete<{ Params: { repoId: string } }>('/api/templates/personal/:repoId', async (req, reply) => {
    if (requireSignIn(req, reply)) return;
    const user = reqUser(req);
    if (!user) return reply.code(404).send({ error: 'Personal template repositories need accounts (AUTH_ENABLED)' });
    if (!(await removePersonalRepo(user.id, req.params.repoId))) return reply.code(404).send({ error: 'No such template repository' });
    return { ok: true };
  });

  // What the connected compiler runs. Not project-scoped, so it is not behind
  // the project auth hook; it discloses nothing beyond a TeX Live release.
  app.get('/api/compiler', async () => {
    // `unconfined` is for administrators (/api/admin/stats): it tells whoever reads it that other projects lie open.
    const { ok, texlive } = await compilerInfo();
    return { ok, texlive };
  });

  // Import an Overleaf/project ZIP as a new project. Two body shapes: JSON
  // { name, zipBase64 } for API clients, and multipart/form-data with a `zip`
  // file part (what the web client sends, so the browser holds one copy of
  // the archive instead of file + base64 + JSON string + request body).
  // Base64 is 4/3 of the raw size, so the route needs its own body limit: the
  // global 32 MB one would cap imports at ~24 MB while the UI promises
  // IMPORT_MAX_ZIP_BYTES. deploy/nginx.conf's client_max_body_size must stay
  // >= this figure.
  const importBodyLimit = IMPORT_LIMIT.bodyBytes;
  // Multipart is parsed for the import route only: a plain HTML <form> can
  // send it cross-site without a preflight, so no other route may accept it.
  app.addContentTypeParser('multipart/form-data', { parseAs: 'buffer' }, (req, body: Buffer, done) => {
    if (req.routeOptions.url !== '/api/projects/import' || req.method !== 'POST') {
      done(Object.assign(new Error('This route takes a JSON body, not multipart/form-data'), { statusCode: 415 }), undefined);
      return;
    }
    try {
      const boundary = multipartBoundary(req.headers['content-type']);
      if (!boundary) throw new Error('multipart/form-data without a boundary');
      const parsed: ImportBody = {};
      for (const part of parseMultipart(body, boundary)) {
        if (part.filename !== undefined || part.name === 'zip') { parsed.zip = part.data; parsed.zipName = part.filename; }
        else if (part.name === 'name') parsed.name = part.data.toString('utf8');
        else if (part.name === 'namespace') parsed.namespace = part.data.toString('utf8');
      }
      done(null, parsed);
    } catch (err: any) {
      done(Object.assign(err, { statusCode: 400 }), undefined);
    }
  });
  type ImportBody = { name?: string; zipBase64?: string; zip?: Buffer; zipName?: string; namespace?: string };
  // With accounts on, an ownerless project would be every user's (isMember).
  // Refused in onRequest, before the body is read: a preHandler sees an
  // anonymous upload only after all of it (up to importBodyLimit) is in memory.
  const signedInFirst = async (req: any, reply: any) => {
    if (auth.AUTH_ENABLED && !reqUser(req)) return reply.code(401).send({ error: 'Sign in required' });
  };
  app.post<{ Body: ImportBody }>('/api/projects/import', { bodyLimit: importBodyLimit, onRequest: signedInFirst }, async (req, reply) => {
    const body = req.body || {};
    let buf: Buffer;
    if (Buffer.isBuffer(body.zip)) buf = body.zip;
    else if (typeof body.zipBase64 === 'string' && body.zipBase64) buf = Buffer.from(body.zipBase64, 'base64');
    else return reply.code(400).send({ error: 'zipBase64 (JSON) or a zip file part (multipart/form-data) required' });
    const name = body.name || (body.zipName ? body.zipName.replace(/\.zip$/i, '') : '') || 'Imported project';
    // Every failure is one info line with what a self-hoster needs to debug an
    // import without the archive: the reason, its size and entry count. Never
    // an entry's contents.
    let entryCount: number | null | undefined;
    const fail = (status: number, error: string) => {
      if (entryCount === undefined) entryCount = zipEntryCount(buf);
      req.log.info({ import: { reason: error, zipBytes: buf.length, entries: entryCount, multipart: Buffer.isBuffer(body.zip) } }, 'ZIP import failed');
      return reply.code(status).send({ error });
    };
    if (buf.length > IMPORT_MAX_ZIP_BYTES) {
      return fail(413, `ZIP is ${mb(buf.length)} MB; the limit is ${mb(IMPORT_MAX_ZIP_BYTES)} MB`);
    }
    let created: store.ProjectMeta | null = null;
    try {
      const entries = unzip(buf, { maxTotalBytes: IMPORT_LIMIT.unpackedBytes });
      entryCount = Object.keys(entries).length;
      // Every entry is placed (or rejected) before the project exists, so a bad
      // path can never leave a half-imported project behind.
      const files: Record<string, Buffer> = {};
      for (const [entry, data] of Object.entries(entries)) {
        const p = importPath(entry);
        if (p === null) return fail(400, `ZIP entry "${entry}" points outside the project`);
        if (p.startsWith('__MACOSX/') || isHiddenPath(p)) continue;
        // Screened here, not at the write: fs would answer ENAMETOOLONG with
        // the server's absolute path in the message, and the catch below
        // would hand that to the caller.
        const tooLong = overlongPath(p);
        if (tooLong) return fail(400, `ZIP entry "${entry}" has ${tooLong}`);
        files[p] = data;
      }
      if (!Object.keys(files).length) return fail(400, 'ZIP had no usable files');
      const wrapper = wrapperFolder(Object.keys(files));
      if (wrapper) {
        const inside = Object.entries(files).map(([p, data]) => [p.slice(wrapper.length + 1), data] as const);
        for (const p of Object.keys(files)) delete files[p];
        for (const [p, data] of inside) files[p] = data;
      }
      const clash = pathConflict(Object.keys(files));
      if (clash) return fail(400, `The archive uses "${clash}" as both a file and a directory`);
      if (await storageFull(reply, reqUser(req)?.id, reqUser(req), seedBytes(files), 'import')) return;
      const seed: Record<string, string | Buffer> = {};
      const transcoded: string[] = [];
      for (const [p, data] of Object.entries(files)) {
        // treat as text only if the extension says so AND there's no NUL byte in the head
        const looksBinary = data.subarray(0, 8000).includes(0);
        if (isTextFile(p) && !looksBinary) {
          const decoded = decodeText(data);
          seed[p] = decoded.text;
          if (decoded.transcoded) transcoded.push(p);
        } else seed[p] = data;
      }
      let meta = await store.createProject(name, seed, reqUser(req)?.id);
      created = meta;
      const root = guessRoot(files);
      // Detection reads the archive bytes, not the transcoded text: the package
      // names it looks for are ASCII either way, and the latexmkrc is never transcoded.
      const detected = detectEngine(files, root);
      meta = await store.updateMeta(meta.id, (m) => ({ ...m, ...(root ? { rootFile: root } : {}), engine: detected.engine }));
      noteEdit(meta.id, 'main', editorOf(reqUser(req)));
      const remoteError = await provisionNew(meta, req, body.namespace);
      return { ...(await publicMeta(meta, reqUser(req))), import: { engine: detected.engine, engineReason: detected.reason, transcoded }, ...(remoteError ? { remoteError } : {}) };
    } catch (err: any) {
      if (created) await store.deleteProject(created.id).catch(() => {});
      if (err instanceof ZipError && err.entryCount !== undefined) entryCount = err.entryCount;
      // A ZipError names the entry and the reason and is the caller's to fix;
      // anything else is a server fault whose message may carry on-disk paths.
      if (err instanceof ZipError) return fail(400, `Could not import ZIP: ${err.message}`);
      req.log.error({ err }, 'ZIP import failed unexpectedly');
      return fail(500, 'Could not import the ZIP. Try again, or send the archive to the instance operator.');
    }
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (req, reply) => {
    try {
      const meta = await store.readMeta(req.params.id);
      const branches = await gitops.listBranches(meta.id);
      // readOnly: a showcase, whose collab sockets drop every edit.
      return { ...(await publicMeta(meta, reqUser(req))), branches, readOnly: protectedProjects.has(meta.id) };
    } catch {
      return reply.code(404).send({ error: 'project not found' });
    }
  });

  app.patch<{ Params: { id: string }; Body: Partial<Pick<store.ProjectMeta, 'name' | 'rootFile' | 'engine' | 'stopOnFirstError' | 'manualCommits' | 'agentSync' | 'agentAccept'>> & { pdfCheck?: 'auto' | 'on-demand' | null } }>(
    '/api/projects/:id', async (req, reply) => {
      const meta = await requireMember(req, reply, 'rename or reconfigure this project');
      if (!meta) return;
      const { name, rootFile, engine, stopOnFirstError, manualCommits, agentSync, agentAccept, pdfCheck } = req.body || {};
      const set: Partial<store.ProjectMeta> = {};
      // What reaches the owner's linked repository is the owner's call.
      if (agentSync !== undefined && !isOwner(meta, reqUser(req))) return reply.code(403).send({ error: 'Only the owner can let assistants push and pull this project' });
      // ...and made in person: a token must not grant itself push and pull.
      if (agentSync !== undefined && (req as any)._tokenScope) return reply.code(403).send({ error: 'An access token cannot change whether assistants push and pull this project. Sign in to change it in Project settings.' });
      if (agentAccept !== undefined && !isOwner(meta, reqUser(req))) return reply.code(403).send({ error: 'Only the owner can let assistants accept suggestions in this project' });
      if (agentAccept !== undefined && (req as any)._tokenScope) return reply.code(403).send({ error: 'An access token cannot change whether assistants accept suggestions in this project. Sign in to change it in Project settings.' });
      if (name !== undefined) {
        const trimmed = String(name).trim();
        if (!trimmed) return reply.code(400).send({ error: 'Project name cannot be empty' });
        if (trimmed.length > 200) return reply.code(400).send({ error: 'Project name is too long (max 200 characters)' });
        set.name = trimmed;
      }
      if (rootFile) {
        const bad = invalidRootFile(rootFile);
        if (bad) return reply.code(400).send({ error: bad });
        set.rootFile = rootFile;
      }
      if (engine !== undefined) {
        if (!(ENGINES as readonly string[]).includes(engine as string)) {
          return reply.code(400).send({ error: `Unknown engine "${String(engine)}" — use one of ${ENGINES.join(', ')}` });
        }
        set.engine = engine;
      }
      if (stopOnFirstError !== undefined) {
        if (typeof stopOnFirstError !== 'boolean') return reply.code(400).send({ error: 'stopOnFirstError must be true or false' });
        set.stopOnFirstError = stopOnFirstError;
      }
      if (manualCommits !== undefined) {
        if (typeof manualCommits !== 'boolean') return reply.code(400).send({ error: 'manualCommits must be true or false' });
        set.manualCommits = manualCommits;
      }
      if (agentSync !== undefined) {
        if (typeof agentSync !== 'boolean') return reply.code(400).send({ error: 'agentSync must be true or false' });
        set.agentSync = agentSync;
      }
      if (agentAccept !== undefined) {
        if (typeof agentAccept !== 'boolean') return reply.code(400).send({ error: 'agentAccept must be true or false' });
        set.agentAccept = agentAccept;
      }
      if (pdfCheck !== undefined) {
        // whether the PDF is checked is the owner's call, made in person: an assistant's token could otherwise turn it off
        if ((req as any)._tokenScope) return reply.code(403).send({ error: 'An access token cannot change when the typeset PDF is checked' });
        if (!isOwner(meta, reqUser(req))) return reply.code(403).send({ error: 'Only the owner can change when the typeset PDF is checked' });
        if (pdfCheck !== null && pdfCheck !== 'auto' && pdfCheck !== 'on-demand') return reply.code(400).send({ error: 'pdfCheck must be auto, on-demand or null' });
        set.pdfCheck = pdfCheck ?? undefined;
      }
      return publicMeta(await store.updateMeta(meta.id, (m) => ({ ...m, ...set })), reqUser(req));
    });

  // Delete = move to trash (restorable ~30 days). ?permanent=1 skips the trash
  // — used by "Delete forever" in the trash UI and by tests that must clean up.
  app.delete<{ Params: { id: string }; Querystring: { permanent?: string } }>('/api/projects/:id', async (req, reply) => {
    const meta = await store.readMeta(req.params.id);
    if (!isOwner(meta, reqUser(req))) return reply.code(403).send({ error: 'Only the owner can delete this project' });
    const forever = req.query.permanent === '1';
    // Deleted by someone else, or the sweep, at the same moment: what was asked for.
    const gone = () => store.readMeta(meta.id).then(() => false, (err) => { if (err?.message === 'project not found') return true; throw err; });
    const notClaimed = async () => (await gone() ? { ok: true } : reply.code(409).send({ error: 'This project was restored meanwhile, so it was not deleted.' }));
    // One in the trash already is not put there again: it may have been restored since.
    if (forever && meta.deletedAt && !(await store.claimForPurge(meta.id))) return notClaimed();
    const trashed = await trashProject(meta).catch(async (err) => { if (forever && await gone()) return null; throw err; });
    if (!trashed) return { ok: true };
    const { remote } = trashed;
    let purgeAt: string | undefined;
    if (forever) {
      if (!(await store.claimForPurge(meta.id))) return notClaimed();
      // Opening the editor starts a typeset; one still writing .aldine-out
      // makes the removal fail. The trash above already refuses new ones.
      await typesetsSettled(req.params.id);
      await store.deleteProject(req.params.id);
    } else {
      const at = Date.parse((await store.readMeta(req.params.id).catch(() => null))?.deletedAt || '');
      if (!Number.isNaN(at)) purgeAt = restorableUntil(new Date(at));
    }
    return { ok: true, ...(purgeAt ? { purgeAt } : {}), ...(remote.scheduledFor ? { remoteScheduledFor: remote.scheduledFor } : {}), ...(remote.error ? { remoteError: remote.error } : {}) };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/restore', async (req, reply) => {
    const meta = await store.readMeta(req.params.id);
    if (!isOwner(meta, reqUser(req))) return reply.code(403).send({ error: 'Only the owner can restore this project' });
    if (!meta.deletedAt) return reply.code(400).send({ error: 'Project is not in the trash' });
    let restored: store.ProjectMeta;
    try {
      restored = await store.restoreProject(req.params.id);
    } catch (err: any) {
      if (err?.message === 'project not found') return reply.code(404).send({ error: err.message });
      throw err;
    }
    // A provisioned project that was deleted on GitLab with the trash comes back there too.
    const remoteError = restored.remotePending && provisioningEnabled()
      ? await provisionNew(restored, req, restored.remotePending.namespace)
      : undefined;
    return { ok: true, ...(remoteError ? { remoteError } : {}) };
  });

  // ---------- the caller's project list ----------
  // Session only (not in TOKEN_PROJECT_WRITES): the list is the person's, an
  // agent's token neither puts projects on it nor takes them off.

  // The editor reports each open and each branch switch. For someone who is
  // here through a share link this is what puts the project on their list,
  // and for a member it undoes an earlier "Remove from my list". An owner's
  // archive stays until they unarchive: opening a finished paper to look at
  // it does not put it back on the list.
  app.post<{ Params: { id: string }; Body: { branch?: unknown } }>('/api/projects/:id/opened', async (req, reply) => {
    const branch = typeof req.body?.branch === 'string' && req.body.branch ? req.body.branch : 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    const user = reqUser(req);
    if (!(await visitLimiter.take(clientKey(req, user?.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    // Only a branch that exists: the list opens the project on it.
    if (!(await gitops.branchHead(req.params.id, branch))) return reply.code(404).send({ error: 'Project or branch not found' });
    const at = new Date().toISOString();
    const userId = listUserId(user);
    const archived = isOwner(await store.readMeta(req.params.id), user) && !!(await store.getProjectOpen(userId, req.params.id))?.hidden;
    await store.setProjectOpen({ userId, projectId: req.params.id, at, branch, hidden: archived });
    return { ok: true, opened: { at, branch } };
  });

  // "Remove from my list", or "Archive" for the owner. A link visitor's row
  // goes; an invited member keeps access and the project stays off their list
  // until they open it again; the owner's stays off until they unarchive it.
  // Nobody else's list changes.
  app.delete<{ Params: { id: string } }>('/api/projects/:id/listing', async (req, reply) => {
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(req.params.id); } catch { return reply.code(404).send({ error: 'project not found' }); }
    const user = reqUser(req);
    const userId = listUserId(user);
    if (isOwner(meta, user) || isMember(meta, user)) {
      const prev = await store.getProjectOpen(userId, meta.id);
      await store.setProjectOpen({ userId, projectId: meta.id, at: prev?.at ?? null, branch: prev?.branch ?? null, hidden: true });
    } else {
      await store.deleteProjectOpen(userId, meta.id);
    }
    return { ok: true };
  });

  // Undo of "Remove from my list", and "Unarchive": puts the row back as it was, without
  // counting as an open, so what changed since the last open stays unread.
  // A link visitor's row was deleted, so the client hands back its open;
  // it can only name a time already past and a branch that exists.
  app.put<{ Params: { id: string }; Body: { opened?: { at?: unknown; branch?: unknown } | null } }>('/api/projects/:id/listing', async (req, reply) => {
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(req.params.id); } catch { return reply.code(404).send({ error: 'project not found' }); }
    const user = reqUser(req);
    if (isOwner(meta, user)) {
      const prev = await store.getProjectOpen(listUserId(user), meta.id);
      if (prev?.hidden) await store.setProjectOpen({ ...prev, hidden: false });
      return { ok: true };
    }
    // Each call may look up a branch in git and writes the datastore: the same budget as an open.
    if (!(await visitLimiter.take(clientKey(req, user?.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    const userId = listUserId(user);
    const prev = await store.getProjectOpen(userId, meta.id);
    let at = prev?.at ?? null;
    let branch = prev?.branch ?? null;
    const given = req.body?.opened;
    if (!prev && given) {
      const t = typeof given.at === 'string' ? Date.parse(given.at) : NaN;
      if (!Number.isNaN(t) && t <= Date.now()) at = new Date(t).toISOString();
      const b = typeof given.branch === 'string' ? given.branch : '';
      if (b && BRANCH_RE.test(b) && !b.includes('..') && (await gitops.branchHead(meta.id, b))) branch = b;
      else if (at) branch = 'main';
    }
    await store.setProjectOpen({ userId, projectId: meta.id, at, branch, hidden: false });
    return { ok: true };
  });

  // The caller's own tags on a project of their list or archive, which
  // nobody else sees. A spelling the person uses on another project wins
  // over a new one in another case (projecttags.ts).
  app.put<{ Params: { id: string }; Body: { tags?: unknown } }>('/api/projects/:id/tags', async (req, reply) => {
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(req.params.id); } catch { return reply.code(404).send({ error: 'project not found' }); }
    const user = reqUser(req);
    if (!(await visitLimiter.take(clientKey(req, user?.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    const userId = listUserId(user);
    const rows = await store.listProjectOpens(userId);
    const open = rows.find((o) => o.projectId === meta.id) ?? null;
    const listed = !!listingAccess(meta, user, open) || (!!open?.hidden && (isOwner(meta, user) || isMember(meta, user)));
    if (!listed) return reply.code(403).send({ error: 'Only the projects on your list can have your tags. Open the project first.' });
    const r = normalizeTags(req.body?.tags, tagsOf(rows.filter((o) => o.projectId !== meta.id)));
    if ('error' in r) return reply.code(400).send({ error: r.error });
    await store.setProjectTags(userId, meta.id, r.tags);
    return { tags: r.tags };
  });

  // Renames one of the caller's tags on every project that has it; an empty
  // `to` takes it off them all. Session only, like the tags themselves.
  app.post<{ Body: { from?: unknown; to?: unknown } }>('/api/project-tags/rename', async (req, reply) => {
    const user = reqUser(req);
    if (auth.AUTH_ENABLED && !user) return reply.code(401).send({ error: 'Sign in required' });
    if (user?.guest) return reply.code(403).send({ error: GUEST_REFUSED, code: 'guest' });
    if (!(await visitLimiter.take(clientKey(req, user?.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    const from = typeof req.body?.from === 'string' ? cleanTag(req.body.from) : '';
    if (!from || typeof req.body?.to !== 'string') return reply.code(400).send({ error: 'from and to must be text' });
    const checked = normalizeTags([req.body.to]);
    if ('error' in checked) return reply.code(400).send({ error: checked.error });
    const to = checked.tags[0] ?? '';
    const userId = listUserId(user);
    let changed = 0;
    for (const o of await store.listProjectOpens(userId)) {
      const next = renameIn(o.tags ?? [], from, to);
      if (!next) continue;
      await store.setProjectTags(userId, o.projectId, next);
      changed++;
    }
    return { ok: true, changed };
  });

  // Duplicate: anyone who may download the source may copy it, and owns the
  // copy. The source's main working tree, no history (store.copyProject).
  app.post<{ Params: { id: string }; Body: { name?: unknown } }>('/api/projects/:id/copy', async (req, reply) => {
    let source: store.ProjectMeta;
    try { source = await store.readMeta(req.params.id); } catch { return reply.code(404).send({ error: 'project not found' }); }
    const raw = req.body?.name;
    if (raw !== undefined && raw !== null && typeof raw !== 'string') return reply.code(400).send({ error: 'Project name must be text' });
    const name = (typeof raw === 'string' && raw.trim()) || `${source.name.trim().slice(0, 195)} copy`;
    if (name.length > 200) return reply.code(400).send({ error: 'Project name is too long (max 200 characters)' });
    const user = reqUser(req);
    if (!(await copyLimiter.take(clientKey(req, user?.id)))) return reply.code(429).send({ error: 'Duplicate rate limit reached — please slow down' });
    if (await storageFull(reply, user?.id, user, 0, 'copy')) return;
    let meta: store.ProjectMeta;
    try {
      meta = await gitops.withRepoLock(source.id, () => {
        flushBranchDocs(source.id, 'main');
        return store.copyProject(source, name, user?.id);
      });
    } catch (err: any) {
      if (err instanceof store.CopyTooLargeError) {
        return reply.code(413).send({ error: `This project is larger than ${Math.round(store.COPY_MAX_BYTES / (1024 * 1024))} MB, too large to duplicate. Download it as a ZIP instead.` });
      }
      req.log.error({ err }, 'copyProject failed');
      return reply.code(500).send({ error: 'Could not copy the project' });
    }
    noteEdit(meta.id, 'main', editorOf(user));
    const remoteError = await provisionNew(meta, req);
    const row = await projectRow(meta, user, null, (await activitySnapshot()).get(meta.id), 'owner');
    return { ...row, ...(remoteError ? { remoteError } : {}) };
  });

  // ---------- files ----------
  app.get<{ Params: { id: string }; Querystring: Q & { names?: string } }>('/api/projects/:id/files', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..') || !fs.existsSync(store.repoDir(req.params.id))) return reply.code(404).send({ error: 'Project or branch not found' });
    try {
      await gitops.ensureWorktree(req.params.id, branch);
      // Which files there are is known also while an open one cannot be stored;
      // without a content version nobody writes on the strength of it.
      if (req.query.names === '1') return { files: store.listFiles(req.params.id, branch) };
      // Flush before reading the version so it matches what a subsequent
      // GET /file (which also flushes) will serve — otherwise a pending edit
      // would bump the version between the two calls and fake a conflict.
      flushBranchDocs(req.params.id, branch);
      return { files: store.listFiles(req.params.id, branch), contentVersion: contentVersion(req.params.id, branch) };
    } catch (err) {
      if (err instanceof store.BranchGoneError || !fs.existsSync(store.repoDir(req.params.id))) return reply.code(404).send({ error: 'Project or branch not found' });
      throw err;
    }
  });

  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/file', async (req, reply) => {
    const { branch = 'main', path: rel } = req.query;
    if (!rel) return reply.code(400).send({ error: 'path required' });
    if (isHiddenPath(rel)) return reply.code(403).send({ error: 'forbidden path' });
    // Flush open docs first: the disk copy is up to ~8 s (maxDebounce) behind
    // the live editor, and REST read-modify-write is racy on a stale read.
    flushBranchDocs(req.params.id, branch);
    try {
      const buf = store.readFile(req.params.id, branch, rel);
      // A committed .svg (or sniffed .html) served on our own origin would run its
      // scripts on top-level navigation, acting as the viewer. nosniff pins the
      // type and the sandbox CSP neutralizes any script while <img> embeds still render.
      // content-version is the branch version a caller passes back as
      // baseVersion; file-version is when this file itself last changed (PUT
      // refuses only when that moved past baseVersion).
      return reply
        .header('x-aldine-content-version', String(contentVersion(req.params.id, branch)))
        .header('x-aldine-file-version', String(fileVersion(req.params.id, branch, rel)))
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', RAW_FILE_CSP)
        .type(rawFileType(rel)).send(buf);
    } catch {
      return reply.code(404).send({ error: 'file not found' });
    }
  });

  // What became of a file that a tab has open and that is no longer listed.
  // `doc`: some of the Yjs clients in the tab's copy of its document, by which
  // it is told from another file that had the path before or has it now.
  // `now` is null when it was deleted (known: true), or when nothing is known,
  // as after a rename made outside Aldine.
  app.get<{ Params: { id: string }; Querystring: Q & { doc?: string } }>('/api/projects/:id/file/moved', async (req, reply) => {
    const { branch = 'main', path: rel } = req.query;
    const norm = typeof rel === 'string' ? importPath(rel) : null;
    if (!norm) return reply.code(400).send({ error: 'path required' });
    if (typeof branch !== 'string' || !BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    if (isHiddenPath(norm)) return reply.code(403).send({ error: 'forbidden path' });
    const clients = String(req.query.doc ?? '').split(',').slice(0, 100).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0);
    // A file renamed back and forth has a trail for each time, all to one path.
    const looked = new Map<string, boolean>();
    const isThere = (p: string) => {
      let there = looked.get(p);
      if (there === undefined) {
        there = looked.size < MOVED_LOOKS && importPath(p) === p && !isHiddenPath(p) && store.fileExists(req.params.id, branch, p)
          && (!clients.length || docHasClient(req.params.id, branch, p, clients));
        looked.set(p, there);
      }
      return there;
    };
    const all = trailsOf(req.params.id, branch, norm);
    // Without a document, as from a link, only the last file of that name can be meant.
    const last = clients.length ? -1 : all.findIndex((t) => t.itself);
    const trails = last < 0 ? all : all.slice(0, last + 1);
    const listed = store.listedName(req.params.id, branch, norm);
    if (isThere(listed)) return { known: true, now: listed };
    const found = trails.find((t) => t.path !== null && isThere(t.path)) ?? trails.find((t) => t.path === null);
    if (!found) return { known: false, now: null };
    const { by } = found;
    const account = by?.id && !by.name ? await db().getUser(by.id).catch(() => null) : null;
    const name = by?.name ?? account?.name;
    return { known: true, now: found.path && store.listedName(req.params.id, branch, found.path), ...(name ? { by: name } : {}), ...(by?.id && by.id === reqUser(req)?.id ? { mine: true } : {}), ...(by?.token ? { token: true } : {}) };
  });

  // The project's source as a ZIP a person can keep, send to a journal or
  // import again (archive.ts).
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/archive', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(req.params.id); await gitops.ensureWorktree(req.params.id, branch); }
    catch { return reply.code(404).send({ error: 'Project or branch not found' }); }
    const folder = archiveFolderName(meta.name);
    const zip = await branchArchive(meta, branch, reqAuthor(req));
    return reply
      .header('content-type', 'application/zip')
      .header('content-disposition', `attachment; filename="${folder}.zip"; filename*=UTF-8''${encodeURIComponent(`${meta.name.trim() || 'project'}.zip`)}`)
      .header('cache-control', 'no-store')
      .send(zip);
  });

  app.put<{ Params: { id: string }; Body: { branch?: string; path: string; content?: string; encoding?: 'utf8' | 'base64'; createOnly?: boolean; baseVersion?: number } }>(
    '/api/projects/:id/file', async (req, reply) => {
      const { branch = 'main', path: asked, content = '', encoding = 'utf8', createOnly = false, baseVersion } = req.body || {};
      if (!asked) return reply.code(400).send({ error: 'path required' });
      if (!namesEntry(asked)) return reply.code(400).send({ error: NOT_AN_ENTRY });
      if (isHiddenPath(asked) || asked.includes('..')) return reply.code(403).send({ error: 'Invalid file path' });
      if (optionLikePath(asked)) return reply.code(400).send({ error: 'File name cannot start with "-"' });
      await gitops.ensureWorktree(req.params.id, branch);
      const rel = store.listedName(req.params.id, branch, asked);
      const ignored = await gitops.isIgnored(req.params.id, branch, importPath(rel) ?? rel).catch(() => null);
      // Flush open docs BEFORE writing: the store debounce means up to ~8 s of
      // a live collaborator's typing exists only in memory, and writing over
      // the stale disk copy would refresh those keystrokes away.
      flushBranchDocs(req.params.id, branch);
      // Optimistic concurrency: a caller that read at baseVersion writes only
      // if THIS file did not change since. Checked after the flush so pending
      // typing in this file counts as a change, not a silent overwrite; a
      // change to any other file on the branch does not (per-file by design).
      // A base newer than the branch knows is refused as unknowable.
      if (baseVersion !== undefined) {
        const conflict = versionConflict(req.params.id, branch, rel, baseVersion);
        if (conflict) return reply.code(409).send(conflict);
      }
      // createOnly (new-file flow): never clobber an existing file with empty content
      if (createOnly && store.fileExists(req.params.id, branch, rel)) {
        return reply.code(409).send({ error: 'A file with that name already exists' });
      }
      const data = encoding === 'base64' ? Buffer.from(content, 'base64') : content;
      // An upload is always checked; a text save only when it adds more
      // than typing does, so editing never stops at the limit.
      const growth = Buffer.byteLength(data) - store.fileSize(req.params.id, branch, rel);
      if (encoding === 'base64' || growth > EDIT_ALLOWANCE_BYTES) {
        const meta = await store.readMeta(req.params.id);
        if (await storageFull(reply, meta.ownerId, reqUser(req), growth, encoding === 'base64' ? 'upload' : 'write')) return;
      }
      // Checked again in the tick that writes: the file may have changed while
      // the storage was counted or a pull ran.
      let isNew = false;
      const refused = await betweenRewrites(req.params.id, () => {
        flushBranchDocs(req.params.id, branch);
        const conflict = baseVersion === undefined ? null : versionConflict(req.params.id, branch, rel, baseVersion);
        if (conflict) return { code: 409, body: conflict as object };
        if (createOnly && store.fileExists(req.params.id, branch, rel)) return { code: 409, body: { error: 'A file with that name already exists' } };
        isNew = !store.fileExists(req.params.id, branch, rel);
        let changed = true;
        try { changed = !store.readFile(req.params.id, branch, rel).equals(Buffer.from(data as string)); } catch { /* a new file */ }
        try {
          store.writeFile(req.params.id, branch, rel, data);
        } catch (err) {
          if ((err as { statusCode?: number }).statusCode) throw err; // the branch is gone, or new commits are coming in
          return { code: 400, body: { error: nameTooLong(err) ? NAME_TOO_LONG : 'Could not write that file path' } };
        }
        refreshBranchDocsFromDisk(req.params.id, branch, [rel]);
        // An upload, an AI fix someone applied: the autosave that takes these
        // bytes names them, as it does for typing: with the account's name, and
        // an address only if the person set a commit email. Nobody for a write
        // that changed nothing.
        if (changed && !ignored) signNextSave(req, branch, [importPath(rel) ?? rel]);
        return null;
      });
      if (refused) return reply.code(refused.code).send(refused.body);
      scheduleCommit(req.params.id, branch); // non-collab write → still reach git history
      noteEdit(req.params.id, branch, editorOf(reqUser(req)));
      const newRoot = await adoptRootIfUnset(req.params.id, branch, rel);
      // A new file a .gitignore names stays out of git, as the project asks;
      // the client says so once, or nobody would know.
      return { ok: true, ...(newRoot ? { newRoot } : {}), ...(isNew && ignored ? { ignored: [importPath(rel) ?? rel] } : {}) };
    });

  app.post<{ Params: { id: string }; Body: { branch?: string; from: string; to: string; author?: string } }>(
    '/api/projects/:id/file/rename', async (req, reply) => {
      const { branch = 'main', from: asked, to, author } = req.body || {};
      if (!asked || !to) return reply.code(400).send({ error: 'from/to required' });
      if (!namesEntry(asked) || !namesEntry(to)) return reply.code(400).send({ error: NOT_AN_ENTRY });
      if (isHiddenPath(asked) || isHiddenPath(to)) return reply.code(403).send({ error: 'forbidden path' });
      if (optionLikePath(to)) return reply.code(400).send({ error: 'File name cannot start with "-"' });
      if (asked === to) return { ok: true };
      await gitops.ensureWorktree(req.params.id, branch);
      const from = store.listedName(req.params.id, branch, asked);
      // never overwrite an existing file — that would destroy both it and the source
      if (store.fileExists(req.params.id, branch, to)) {
        return reply.code(409).send({ error: `A file named "${to}" already exists` });
      }
      if (!store.fileExists(req.params.id, branch, from)) {
        return reply.code(404).send({ error: `No file named "${from}"` });
      }
      const wasDir = store.isDirectory(req.params.id, branch, from);
      const normFrom = importPath(from);
      const normTo = importPath(to);
      if (wasDir && normFrom && normTo?.startsWith(`${normFrom}/`)) {
        return reply.code(400).send({ error: `"${from}" cannot move into a folder inside itself` });
      }
      const noPlace = store.noPlaceFor(req.params.id, branch, from, to);
      if (noPlace) return reply.code(noPlace.code).send({ error: noPlace.error });
      // Under the repo lock: a save between the move and keepTrackedHeld would
      // record the old path as deleted and the new one, if a .gitignore names
      // it, not at all.
      const moved = await gitops.withRepoLock(req.params.id, async () => {
        const src = normFrom ?? from, dst = normTo ?? to;
        const under = (list: Promise<string[]>) => list.then((ps) => new Set(ps.map((p) => nameKey(dst) + nameKey(p).slice(nameKey(src).length))), () => new Set<string>());
        const tracked = await under(gitops.trackedPaths(req.params.id, branch, src));
        const already = await under(gitops.ignoredPaths(req.params.id, branch, src));
        const threads = await comments.listComments(req.params.id, branch);
        // someone else may have moved either one while this waited
        if (store.fileExists(req.params.id, branch, to) || !store.fileExists(req.params.id, branch, from) || store.noPlaceFor(req.params.id, branch, from, to)) return null;
        // Flush pending edits BEFORE evicting: eviction tombstones the doc and a
        // tombstoned doc is never written, so anything typed inside the autosave
        // debounce window would be renamed away and lost. Nothing is awaited from
        // here to the rename, or what is typed meanwhile would be lost the same way.
        const sources = wasDir ? store.listFiles(req.params.id, branch).map((f) => f.path).filter((p) => p.startsWith(`${src}/`)) : [src];
        flushBranchDocs(req.params.id, branch, sources);
        // The document can fail to move along (placeDocs), and one never opened
        // has none: comments are placed before the rename, anchored anew after it.
        const read = new Map<string, ReturnType<typeof commentText>>();
        const placed = threads.flatMap((c) => {
          const file = importPath(c.file);
          const next = !file || !normFrom || !normTo ? null : file === normFrom ? normTo : wasDir && file.startsWith(`${normFrom}/`) ? normTo + file.slice(normFrom.length) : null;
          if (!next) return [];
          if (!read.has(c.file)) read.set(c.file, commentText(req.params.id, branch, c.file));
          const at = shownAt(c, read.get(c.file)!);
          return at && isCertain(at) ? [{ id: c.id, next, ...at }] : [];
        });
        // evict the source doc so its final store can't recreate the old file
        const listed = wasDir ? store.listFiles(req.params.id, branch).map((f) => f.path) : [];
        const docs = wasDir && normFrom ? evictTree(req.params.id, branch, normFrom, listed) : evictDoc(req.params.id, branch, src);
        try { store.renameFile(req.params.id, branch, from, to); } catch (err) { placeDocs(req.params.id, branch, docs); if (nameTooLong(err)) return { refused: NAME_TOO_LONG }; throw err; }
        const now = (p: string) => dst + p.slice(src.length);
        placeDocs(req.params.id, branch, new Map([...docs].map(([p, state]) => [now(p), state])), (wasDir ? listed.filter((p) => p.startsWith(`${src}/`)) : [src]).map(now));
        noteMoved(req.params.id, { branch, from: src, to: dst, ...(wasDir ? { dir: true } : {}), ...movedBy(req, author) });
        signNextSave(req, branch, (wasDir ? listed.filter((p) => p.startsWith(`${src}/`)) : [src]).flatMap((p) => [p, dst + p.slice(src.length)]));
        const anchors = new Map([...new Set(placed.map((p) => p.next))].flatMap((next) => {
          const here = placed.filter((p) => p.next === next);
          return anchorsAt(req.params.id, branch, next, here).map((anchor, i) => [here[i].id, anchor] as const);
        }));
        const ignored = await gitops.ignoredPaths(req.params.id, branch, dst).catch(() => []);
        const keep = ignored.filter((p) => tracked.has(nameKey(p)));
        const kept = await gitops.keepTrackedHeld(req.params.id, branch, keep).then(() => true, (err) => { req.log.error({ err }, 'keeping renamed files in git failed'); return false; });
        return { anchors, ignored: ignored.filter((p) => !already.has(nameKey(p)) && !(kept && tracked.has(nameKey(p)))) };
      });
      if (!moved) return reply.code(409).send({ error: 'The files changed meanwhile. Try again.' });
      if ('refused' in moved) return reply.code(400).send({ error: moved.refused });
      // bib/label indexes carry file paths; a directory rename moves every child
      if (wasDir) markTreeChanged(req.params.id, branch);
      else markPathsChanged(req.params.id, branch, [from, to]);
      scheduleCommit(req.params.id, branch);
      noteEdit(req.params.id, branch, editorOf(reqUser(req)));
      // The typeset root keeps its designation through a rename (deletion
      // already re-derives it; a rename must not orphan it). A rename that
      // produces the project's first .tex adopts it, as creation would. The
      // stored path is the normalised one: "./a.tex" must match the tree. A
      // root inside a renamed folder moves with it.
      let newRoot: string | undefined;
      try {
        let movedRoot: string | null = null;
        const meta = await store.updateMeta(req.params.id, (m) => {
          const rest = !m.rootFile || !normFrom ? null : nameKey(m.rootFile) === nameKey(normFrom) ? '' : wasDir ? below(m.rootFile, normFrom) : null;
          movedRoot = normTo && rest !== null ? normTo + rest : null;
          return movedRoot ? { ...m, rootFile: movedRoot } : null;
        });
        if (movedRoot) {
          newRoot = movedRoot;
        } else if (!meta.rootFile) {
          newRoot = await adoptRootIfUnset(req.params.id, branch, to);
        }
        // Whoever read the project between the rename and here has the old one.
        if (newRoot) bumpFilesSignal(req.params.id, branch);
      } catch { /* meta unreadable — leave as-is */ }
      // Review threads name their file; left on the old path they lose their
      // highlights and Accept edits a file that no longer exists.
      if (normFrom && normTo) {
        try {
          if (await comments.movePath(req.params.id, branch, normFrom, normTo, wasDir, moved.anchors)) bumpCommentsSignal(req.params.id, branch);
        } catch (err) { req.log.warn({ err }, 'moving review comments with a rename failed'); }
      }
      return { ok: true, ...(newRoot ? { newRoot } : {}), ...(moved.ignored.length ? { ignored: moved.ignored } : {}) };
    });

  // `undoable=1`: delete only if the deletion can be undone (its commit
  // reverted, or with manual commits its contents kept); else 409 no-undo and
  // nothing changes, so the client can ask first. `undoable=saved`: refuse
  // only while open files cannot be stored or the latest edits cannot be
  // committed. `reason` then says whether the latest edits to what is deleted
  // are stored nowhere (unsaved) or not (disk). Without `undoable` the
  // deletion goes on, and the answer has `reason` and `warning` for text the
  // history lacks.
  app.delete<{ Params: { id: string }; Querystring: Q & { author?: string; undoable?: string } }>('/api/projects/:id/file', async (req, reply) => {
    const { branch = 'main', path: asked } = req.query;
    if (!asked) return reply.code(400).send({ error: 'path required' });
    if (!namesEntry(asked)) return reply.code(400).send({ error: NOT_AN_ENTRY });
    if (isHiddenPath(asked)) return reply.code(403).send({ error: 'forbidden path' });
    await gitops.ensureWorktree(req.params.id, branch);
    const rel = store.listedName(req.params.id, branch, asked);
    const wasDir = store.isDirectory(req.params.id, branch, rel);
    const existed = store.fileExists(req.params.id, branch, rel);
    const norm = importPath(rel);
    const listed = store.listFiles(req.params.id, branch).map((f) => f.path);
    // The deletion lands as its own commit, so reverting it is the undo. With
    // manual commits it waits for the person's commit like any other edit.
    const manual = await store.readMeta(req.params.id).then((m) => m.manualCommits === true, () => false);
    const own = existed && !!norm && !manual;
    // prevent resurrection via pending store
    const evict = () => {
      if (wasDir && norm) evictTree(req.params.id, branch, norm, listed);
      else evictDoc(req.params.id, branch, rel);
    };
    const remove = () => {
      evict();
      store.deleteFile(req.params.id, branch, rel);
      if (existed && norm) noteMoved(req.params.id, { branch, from: norm, to: null, ...(wasDir ? { dir: true } : {}), ...movedBy(req, req.query.author) });
    };
    // Files are deleted to make room, so unsaved text on a full disk must not
    // stop it. What the undo would bring back is not on the disk then: only
    // someone who was told that it cannot be undone goes on.
    const inside = !norm ? [] : wasDir ? listed.filter((p) => p.startsWith(`${norm}/`)) : [norm];
    const flush = (): 'unsaved' | 'disk' | null => {
      try { flushBranchDocs(req.params.id, branch, inside); return null; } catch (err) {
        if (!(err instanceof NotStoredError)) throw err;
        return err.files.some((f) => nameKey(f) === nameKey(norm!) || (wasDir && nameKey(f).startsWith(`${nameKey(norm!)}/`))) ? 'unsaved' : 'disk';
      }
    };
    const noUndo = (reason?: string | null) => reply.code(409).send({ error: `Deleting ${norm} cannot be undone`, code: 'no-undo', ...(reason ? { reason } : {}) });
    const undoable = req.query.undoable === '1';
    const asksFirst = undoable || req.query.undoable === 'saved';
    const sign = () => { if (existed && norm) signNextSave(req, branch, wasDir ? listed.filter((p) => p.startsWith(`${norm}/`)) : [norm]); };
    let commit: string | null = null;
    let undo: string | null = null;
    let lost: 'unsaved' | 'disk' | null = null;
    const contents = () => (wasDir ? listed.filter((p) => p.startsWith(`${norm}/`) && !store.isDirectory(req.params.id, branch, p)) : [norm!])
      .filter((p) => store.fileExists(req.params.id, branch, p))
      .map((p) => ({ path: p, before: store.readFile(req.params.id, branch, p), after: null }));
    let image: ReturnType<typeof contents> = [];
    if (existed && norm && manual) {
      // No commit to revert: what the files held is kept for the undo instead.
      const lacking = flush();
      if (lacking && asksFirst) return noUndo(lacking);
      image = contents();
      undo = await saveImage(req.params.id, branch, image).catch(() => null);
    }
    if (undoable && existed && norm) {
      const canUndo = manual ? undo !== null : !(await gitops.isIgnored(req.params.id, branch, norm).catch(() => true));
      if (!canUndo) return noUndo();
    }
    if (own) {
      // the last typing in these files must be on disk for the checkpoint below
      const lacking = flush();
      if (lacking && asksFirst) return noUndo(lacking);
      const full = await gitops.withRepoLock(req.params.id, async () => {
        const checkpoint = () => gitops.checkpointPathsHeld(req.params.id, branch, inside).then(() => true, (err) => {
          req.log.warn({ err }, 'committing the latest edits before a deletion failed');
          return false;
        });
        // Tried while the documents are open: a refusal after they were
        // closed would leave the tabs that have them disconnected.
        if (asksFirst && !(await checkpoint())) return 'disk' as const;
        // The disk can have filled up while this waited.
        const lacks = flush();
        if (lacks && asksFirst) return lacks;
        if (lacks === 'unsaved') lost = lacks;
        // What the files hold is committed first, so the undo brings back their
        // latest text, not the last autosave's. Their documents close before
        // that: a word typed during the commit would be in the document only,
        // and the undo would take it out of every tab that has it.
        evict();
        const release = holdForDeletion(req.params.id, branch, norm!, inside);
        try {
          if (!(await checkpoint())) {
            if (asksFirst) return 'disk' as const;
            lost ??= 'disk';
          }
          remove();
          const r = await gitops.commitRemovalHeld(req.params.id, branch, norm!, `Delete ${wasDir ? `folder ${norm}` : norm}`, commitAuthor(req, req.query.author)).catch(() => null);
          if (r?.committed && r.hash) commit = r.hash.slice(0, 7);
          else sign();
        } finally { release(); }
        return null;
      });
      if (full) return noUndo(full);
    } else {
      let latest = image;
      const full = await betweenRewrites(req.params.id, () => {
        if (existed && norm) {
          const lacks = flush();
          if (lacks && asksFirst) return lacks;
          if (lacks === 'unsaved') lost = lacks;
          if (undo) latest = contents();
        }
        remove();
        sign();
        return null;
      });
      if (full) return noUndo(full);
      // typed since the image was made
      if (latest.some((f, i) => f.path !== image[i]?.path || !f.before.equals(image[i].before))) undo = await saveImage(req.params.id, branch, latest).catch(() => undo);
    }
    // a directory delete removes every child, which a single path mark would miss
    if (wasDir) markTreeChanged(req.params.id, branch);
    else markPathsChanged(req.params.id, branch, [rel]);
    // what an autosave of the deletion would have set off
    if (commit) {
      signalCommitted(req.params.id, branch);
      if (branch === 'main') scheduleAutopush(req.params.id);
    } else {
      scheduleCommit(req.params.id, branch);
    }
    if (existed) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
    // If the typeset root was deleted, re-point it at the best remaining .tex
    // so the next compile doesn't fail with "root file not found". With no
    // .tex left the root is unset, so the next .tex created becomes it.
    let newRoot: string | undefined;
    try {
      const gone = (m: store.ProjectMeta) => !!m.rootFile && !!norm && (nameKey(m.rootFile) === nameKey(norm) || (wasDir && below(m.rootFile, norm) !== null));
      if (gone(await store.readMeta(req.params.id))) {
        const root = detectRoot(req.params.id, branch);
        await store.updateMeta(req.params.id, (m) => {
          if (!gone(m)) return null;
          newRoot = root || undefined;
          return { ...m, rootFile: root };
        });
        bumpFilesSignal(req.params.id, branch);
      }
    } catch { /* meta unreadable — leave as-is */ }
    const edits = `The latest edits to ${wasDir ? `files in ${norm}` : norm}`;
    const warning = lost === 'unsaved' ? `${edits} were not saved and are lost. The history may have an earlier version.`
      : `${edits} could not be saved to the project history before it was deleted. The history may have an earlier version.`;
    return { ok: true, ...(newRoot ? { newRoot } : {}), commit, pending: existed && manual, ...(manual ? { undo } : {}), ...(lost ? { reason: lost, warning } : {}) };
  });

  // ---------- search and replace across the branch ----------
  type SearchQ = { branch?: string; q?: string; case?: string; word?: string; regex?: string };
  const flag = (v: unknown) => v === '1' || v === 'true';
  const branchReady = async (id: string, branch: string): Promise<boolean> => {
    try { await store.readMeta(id); await gitops.ensureWorktree(id, branch); return true; } catch { return false; }
  };

  // A GET, so a showcase project can be searched: its guard refuses every
  // other method. Reads the live documents and never flushes.
  app.get<{ Params: { id: string }; Querystring: SearchQ }>('/api/projects/:id/search', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    if (!(await branchReady(req.params.id, branch))) return reply.code(404).send({ error: 'Project or branch not found' });
    const key = clientKey(req, reqUser(req)?.id);
    if (!(await searchLimiter.take(key))) return reply.code(429).send({ error: 'Search rate limit reached — please slow down' });
    const { q, case: matchCase, word, regex } = req.query;
    try {
      return await searchProject(req.params.id, branch, { q, caseSensitive: flag(matchCase), wholeWord: flag(word), regex: flag(regex) }, key);
    } catch (err) {
      if (err instanceof SearchError) return reply.code(err.status).send(err.body);
      throw err;
    }
  });

  // Write access is the same as PUT /file's: the showcase guard and the
  // view-only guard (VIEWER_WRITES) already refuse this POST.
  app.post<{ Params: { id: string }; Body: ReplaceBody }>('/api/projects/:id/replace', async (req, reply) => {
    const body: ReplaceBody = req.body && typeof req.body === 'object' ? req.body : {};
    const branch = typeof body.branch === 'string' && body.branch ? body.branch : 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    if (!(await branchReady(req.params.id, branch))) return reply.code(404).send({ error: 'Project or branch not found' });
    const key = clientKey(req, reqUser(req)?.id);
    if (!(await replaceLimiter.take(key))) return reply.code(429).send({ error: 'Replace rate limit reached — please slow down' });
    const author = commitAuthor(req, typeof body.author === 'string' ? body.author : undefined);
    try {
      const result = await replaceInProject(req.params.id, branch, body, author, key, (paths) => signNextSave(req, branch, paths));
      if (result.replaced > 0) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
      return result;
    } catch (err) {
      if (err instanceof SearchError) return reply.code(err.status).send(err.body);
      throw err;
    }
  });

  /**
   * Signed-link authorization for /output ONLY (SECURITY.md risk #5). Runs in
   * onRequest, before the global preHandler's cookie/token guard, and only
   * when the link carries a signature: a valid one marks the request so the
   * guard yields; a bad or expired one is refused here rather than falling
   * through to cookie auth, so a tampered link never quietly succeeds on a
   * signed-in browser. Links without a signature take the cookie path as
   * before. The MCP App viewer fetches from a sandboxed origin, so signed
   * responses also answer CORS — the link is the credential, `*` adds no
   * exposure a curl of the same URL would not have.
   */
  type OutputQ = Q & { exp?: string; sig?: string };
  const verifySignedOutput = async (req: FastifyRequest<{ Params: { id: string }; Querystring: OutputQ }>, reply: FastifyReply) => {
    const { branch = 'main', path: rel = '', exp, sig } = req.query;
    if (exp === undefined && sig === undefined) return;
    const status = verifyOutputSignature(req.params.id, branch, rel, exp, sig);
    // The refusals answer CORS as well: without the header a cross-origin
    // fetch rejects opaquely and the viewer cannot tell "expired" from "down".
    reply.header('access-control-allow-origin', '*');
    if (status === 'expired') return reply.code(403).send({ error: 'This PDF link has expired — typeset again or ask for a fresh link' });
    if (status !== 'ok') return reply.code(403).send({ error: 'invalid signature' });
    (req as any)._signedOutput = true;
  };

  /** Serve compile artifacts (PDF, synctex) from the branch's .aldine-out. */
  app.get<{ Params: { id: string }; Querystring: OutputQ }>('/api/projects/:id/output', { onRequest: verifySignedOutput }, async (req, reply) => {
    const { branch = 'main', path: rel } = req.query;
    if (!rel || !isOutputPath(rel)) return reply.code(400).send({ error: 'bad output path' });
    try {
      const abs = safeJoin(store.branchDir(req.params.id, branch), rel);
      fs.accessSync(abs); // throws → 404 below if the artifact is missing
      const accessible = ACCESSIBLE_FILE_RE.exec(rel.slice(rel.lastIndexOf('/') + 1))?.[3];
      const type = accessible === 'html' ? 'text/html; charset=utf-8' : rel.endsWith('.pdf') ? 'application/pdf' : rel.endsWith('.zip') ? 'application/zip' : 'application/octet-stream';
      // The export for submission saves under the project's name.
      if (SUBMISSION_FILE_RE.test(rel.slice(rel.lastIndexOf('/') + 1))) {
        const name = (await store.readMeta(req.params.id).then((m) => m.name, () => '')).trim() || 'project';
        reply.header('content-disposition', `attachment; filename="${archiveFolderName(name)}-submission.zip"; filename*=UTF-8''${encodeURIComponent(`${name} (submission).zip`)}`);
      }
      // A PDF of the changes since a version opens in the browser under the project's name.
      if (CHANGES_FILE_RE.test(rel.slice(rel.lastIndexOf('/') + 1))) {
        const name = (await store.readMeta(req.params.id).then((m) => m.name, () => '')).trim() || 'project';
        reply.header('content-disposition', `inline; filename="${archiveFolderName(name)}-changes.pdf"; filename*=UTF-8''${encodeURIComponent(`${name} (changes).pdf`)}`);
      }
      if (accessible) {
        const name = (await store.readMeta(req.params.id).then((m) => m.name, () => '')).trim() || 'project';
        reply.header('content-disposition', `attachment; filename="${archiveFolderName(name)}-accessible.${accessible}"; filename*=UTF-8''${encodeURIComponent(`${name} (accessible).${accessible}`)}`);
        // made from a document nobody vouches for: a browser that shows it all the same gives it no origin
        if (accessible === 'html') reply.header('content-security-policy', 'sandbox');
      }
      // Stream from disk (constant memory) instead of buffering the whole PDF per
      // fetch. No Content-Length: a concurrent recompile can change the file size
      // between stat and read, and a fixed length would then hang/truncate the
      // client — chunked transfer sends exactly what's read and ends cleanly.
      // TeX writes whatever names the document asks for here (\openout), so
      // the type is pinned against sniffing as on the project files' route.
      return reply.type(type).header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').send(fs.createReadStream(abs));
    } catch {
      return reply.code(404).send({ error: 'artifact not found' });
    }
  });

  /** Whether the branch's typeset wrote `path`, so Share links only the
   *  outputs that are there: a 404 per missing file would read as an error. */
  app.get<{ Params: { id: string }; Querystring: OutputQ }>('/api/projects/:id/output/exists', async (req, reply) => {
    const { branch = 'main', path: rel } = req.query;
    if (!rel || !isOutputPath(rel)) return reply.code(400).send({ error: 'bad output path' });
    try {
      fs.accessSync(safeJoin(store.branchDir(req.params.id, branch), rel));
      return { exists: true };
    } catch {
      return { exists: false };
    }
  });

  /**
   * Page 1 of the branch's last successful typeset (thumbnail.ts). Authorized
   * like an unsigned /output link, by the global guard alone: no signed link
   * reaches this route. A `v` that is not the version of the bytes on disk
   * (a render landed after the list was read) is answered uncacheable, so a
   * year-long cache entry always holds the image its `v` names.
   */
  app.get<{ Params: { id: string }; Querystring: { branch?: string; v?: string } }>('/api/projects/:id/thumbnail', async (req, reply) => {
    let img: Awaited<ReturnType<typeof readThumbImage>> = null;
    try {
      const meta = await store.readMeta(req.params.id);
      img = await readThumbImage(meta.id, req.query.branch || 'main', meta.rootFile);
    } catch { /* an unknown project or branch has no thumbnail */ }
    if (!img) return reply.code(404).send({ error: 'No thumbnail: this branch has no successful typeset yet' });
    const etag = `"${img.v}"`;
    reply
      .header('etag', etag)
      .header('cache-control', req.query.v === img.v ? 'private, max-age=31536000, immutable' : 'private, no-cache')
      .header('x-content-type-options', 'nosniff');
    if (etagMatches(req.headers['if-none-match'], etag)) return reply.code(304).send();
    return reply.type('image/jpeg').send(img.bytes);
  });

  // CORS preflight for signed links only: pdf.js probes with a Range header,
  // which is not a safelisted header and so triggers one. An unsigned
  // preflight has nothing to allow.
  app.options<{ Params: { id: string }; Querystring: OutputQ }>('/api/projects/:id/output', { onRequest: verifySignedOutput }, async (req, reply) => {
    if (!(req as any)._signedOutput) return reply.code(403).send({ error: 'invalid signature' });
    return reply.code(204)
      .header('access-control-allow-methods', 'GET')
      .header('access-control-allow-headers', 'range')
      .header('access-control-max-age', '600')
      .send();
  });

  // ---------- compile ----------
  // `reason` only decides whether the branch's other clients are told about
  // this run; it grants nothing and is not trusted for anything else.
  // `clean` (Typeset from scratch) deletes only generated files, so whoever
  // may typeset may ask for it, under the same budget and gates. So may they
  // for `rootFile`, a document to typeset instead of the main one.
  app.post<{ Params: { id: string }; Body: { branch?: string; reason?: string; mode?: string; clean?: boolean; rootFile?: unknown } }>('/api/projects/:id/compile', async (req, reply) => {
    const branch = req.body?.branch || 'main';
    const agent = req.body?.reason === 'agent';
    const user = reqUser(req);
    const key = clientKey(req, user?.id);
    // plan metering: block once a signed-in user is over their monthly compile budget
    if (user && await usage.overQuota(user.id)) {
      return reply.code(402).send({ ok: false, pdf: null, pdfUrl: null, log: '', errors: [], durationMs: 0, error: 'Monthly typeset limit reached — upgrade your plan for more compile time.', quotaExceeded: true });
    }
    // Refused before the budget so a typeset that cannot run spends none of it.
    const rootFile = req.body?.rootFile ?? undefined;
    const refused = isBranchClosed(req.params.id, branch) ? 'This branch is being deleted' : rootFile === undefined ? null : documentPathProblem(rootFile);
    if (refused) {
      return reply.code(400).send({ ok: false, pdf: null, pdfUrl: null, log: '', errors: [], durationMs: 0, error: refused });
    }
    // optional per-client budget (public demo hardening) — checked before the
    // concurrency gate so a rejected request never holds a slot
    if (compileLimiter && !(await compileLimiter.take(key))) {
      return reply.code(429).send({ ok: false, pdf: null, pdfUrl: null, log: '', errors: [], durationMs: 0, error: 'Typeset budget reached for this minute — try again shortly' });
    }
    if (!compileGate.tryAcquire(key)) {
      return reply.code(429).send({ ok: false, pdf: null, pdfUrl: null, log: '', errors: [], durationMs: 0, error: 'Too many typesets in flight — let the current ones finish' });
    }
    try {
      const result = await compileProject(req.params.id, branch, { agent, draft: req.body?.mode === 'draft', clean: req.body?.clean === true, rootFile: rootFile as string | undefined });
      if (user) await usage.recordCompile(user.id, result.durationMs || 0);
      return result;
    } catch (err: any) {
      return reply.code(err instanceof CompilerUnavailableError ? 503 : err.statusCode ?? 400).send({ ok: false, pdf: null, pdfUrl: null, log: '', errors: [], durationMs: 0, error: err.message });
    } finally {
      compileGate.release(key);
    }
  });

  // Download for submission (submission.ts): two typesets of a copy, at
  // most twelve more that look for text the PDF does not show, and at most two
  // for a ZIP without folders, so the same
  // budget and gates as a typeset, held until the export ends; whoever may
  // typeset may ask for it. POST starts it (or answers with the one already
  // running for the same person, branch and options), GET follows it.
  const submissionUrl = (id: string, branch: string) => (rel: string) =>
    `${config.basePath}/api/projects/${id}/output?branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(rel)}&t=${Date.now()}`;
  app.post<{ Params: { id: string }; Body: { branch?: string; shrinkImages?: boolean; flat?: boolean } }>('/api/projects/:id/submission', async (req, reply) => {
    const branch = req.body?.branch || 'main';
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
    const opts = { shrinkImages: req.body?.shrinkImages === true, flat: req.body?.flat === true };
    const user = reqUser(req);
    const key = clientKey(req, user?.id);
    const running = currentSubmission(key, req.params.id, branch, opts);
    if (running) return reply.code(202).send(submissionView(running, submissionUrl(req.params.id, branch)));
    if (user && await usage.overQuota(user.id)) return reply.code(402).send({ error: 'Monthly typeset limit reached — upgrade your plan for more compile time.' });
    if (isBranchClosed(req.params.id, branch)) return reply.code(400).send({ error: 'This branch is being deleted' });
    if (compileLimiter && !(await compileLimiter.take(key))) return reply.code(429).send({ error: 'Typeset budget reached for this minute — try again shortly' });
    if (!compileGate.tryAcquire(key)) return reply.code(429).send({ error: 'Too many typesets in flight — let the current ones finish' });
    const started = Date.now();
    const job = startSubmission(req.params.id, branch, opts, key, reqAuthor(req), () => {
      compileGate.release(key);
      if (user) usage.recordCompile(user.id, Date.now() - started).catch(() => {});
    });
    return reply.code(202).send(submissionView(job, submissionUrl(req.params.id, branch)));
  });

  app.get<{ Params: { id: string; job: string } }>('/api/projects/:id/submission/:job', async (req, reply) => {
    const job = submissionJob(req.params.id, req.params.job, clientKey(req, reqUser(req)?.id));
    if (!job) return reply.code(404).send({ error: 'This export is no longer known — start it again' });
    const view = submissionView(job, submissionUrl(req.params.id, job.branch));
    return job.state === 'failed' ? reply.code(job.status ?? 500).send(view) : view;
  });

  // Typeset changes since a version (changes.ts): a comparison and a typeset
  // of a copy, under the same budget and gates as a typeset, held until it
  // ends; whoever may typeset may ask for it. POST starts it (or answers with
  // the one already running for the same person, branch, version and
  // styles), GET follows it.
  app.post<{ Params: { id: string }; Body: { branch?: string; since?: string; added?: string; deleted?: string } }>('/api/projects/:id/changes-pdf', async (req, reply) => {
    const branch = req.body?.branch || 'main';
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
    const since = String(req.body?.since ?? '');
    if (!/^[0-9a-f]{40}$/.test(since)) return reply.code(400).send({ error: 'since must be a full commit hash' });
    const added = (req.body?.added ?? 'underline') as AddedStyle;
    const deleted = (req.body?.deleted ?? 'struck') as DeletedStyle;
    if (!ADDED_STYLES.includes(added) || !DELETED_STYLES.includes(deleted)) return reply.code(400).send({ error: 'added must be underline or bold, deleted struck or hidden' });
    const opts = { added, deleted };
    const user = reqUser(req);
    const key = clientKey(req, user?.id);
    const url = submissionUrl(req.params.id, branch);
    const running = currentChanges(key, req.params.id, branch, since, opts);
    if (running) return reply.code(202).send(changesView(running, url));
    if (user && await usage.overQuota(user.id)) return reply.code(402).send({ error: 'Monthly typeset limit reached — upgrade your plan for more compile time.' });
    if (isBranchClosed(req.params.id, branch)) return reply.code(400).send({ error: 'This branch is being deleted' });
    if (compileLimiter && !(await compileLimiter.take(key))) return reply.code(429).send({ error: 'Typeset budget reached for this minute — try again shortly' });
    if (!compileGate.tryAcquire(key)) return reply.code(429).send({ error: 'Too many typesets in flight — let the current ones finish' });
    const started = Date.now();
    const job = startChanges(req.params.id, branch, since, opts, key, reqAuthor(req), () => {
      compileGate.release(key);
      if (user) usage.recordCompile(user.id, Date.now() - started).catch(() => {});
    });
    return reply.code(202).send(changesView(job, url));
  });

  app.get<{ Params: { id: string; job: string } }>('/api/projects/:id/changes-pdf/:job', async (req, reply) => {
    const job = changesJob(req.params.id, req.params.job, clientKey(req, reqUser(req)?.id));
    if (!job) return reply.code(404).send({ error: 'This PDF is no longer known — typeset it again' });
    const view = changesView(job, submissionUrl(req.params.id, job.branch));
    return job.state === 'failed' ? reply.code(job.status ?? 500).send(view) : view;
  });

  // Accessible PDF (accessible.ts): up to several typesets' worth of work on a
  // copy, under the same budget and gates as a typeset, held from its turn in
  // line until it ends; whoever may typeset may ask for it. POST starts it or
  // puts it in line (or answers with the one the same person has on the branch,
  // or refuses while another of theirs waits: one place each),
  // GET /:job follows it, POST /:job/leave gives up a place in line. GET without a job is the PDF made last on the branch and its web page, for
  // whoever may read the project's PDF, guests among them.
  app.post<{ Params: { id: string }; Body: { branch?: string; asker?: string } }>('/api/projects/:id/accessible', async (req, reply) => {
    if (accessibleOff()) return reply.code(409).send({ error: ACCESSIBLE_OFF });
    const branch = req.body?.branch || 'main';
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
    const user = reqUser(req);
    const key = clientKey(req, user?.id);
    const url = submissionUrl(req.params.id, branch);
    /** Answers with the one there is for the same branch, or refuses while another waits; false when there is neither. */
    const answered = (): boolean => {
      const own = currentAccessible(key, req.params.id, branch);
      if (own) reply.code(202).send(accessibleView(joinAccessible(own, req.body?.asker), url));
      // not 429: the dialog asks again by itself after one
      else if (waitsForAccessible(key)) reply.code(409).send({ error: user ? ACCESSIBLE_WAITS : ACCESSIBLE_WAITS_HERE });
      else return false;
      return true;
    };
    if (answered()) return reply;
    if (user && await usage.overQuota(user.id)) return reply.code(402).send({ error: 'Monthly typeset limit reached — upgrade your plan for more compile time.' });
    if (isBranchClosed(req.params.id, branch)) return reply.code(400).send({ error: 'This branch is being deleted' });
    if (compileLimiter && !(await compileLimiter.take(key))) return reply.code(429).send({ error: 'Typeset budget reached for this minute — try again shortly' });
    // another request of the same person may have come in between
    if (answered()) return reply;
    const job = startAccessible(req.params.id, branch, key, reqAuthor(req), () => compileGate.tryAcquire(key), () => {
      compileGate.release(key);
      if (user) usage.recordCompile(user.id, Date.now() - job.startedAt).catch(() => {});
    }, req.body?.asker);
    return reply.code(202).send(accessibleView(job, url));
  });

  app.post<{ Params: { id: string; job: string }; Body: { asker?: string } | null }>('/api/projects/:id/accessible/:job/leave', async (req) => {
    const job = accessibleJob(req.params.id, req.params.job, clientKey(req, reqUser(req)?.id));
    if (job) leaveAccessible(job, req.body?.asker);
    return { ok: true };
  });

  app.get<{ Params: { id: string; job: string }; Querystring: { asker?: string } }>('/api/projects/:id/accessible/:job', async (req, reply) => {
    const job = accessibleJob(req.params.id, req.params.job, clientKey(req, reqUser(req)?.id));
    if (!job) return reply.code(404).send({ error: 'This PDF is no longer known — make it again' });
    followAccessible(job, req.query.asker);
    const view = accessibleView(job, submissionUrl(req.params.id, job.branch));
    if (job.state === 'failed') return reply.code(job.status ?? 500).send(view);
    return job.rel ? { ...view, older: await olderThanSource(job.projectId, job.branch, job.rel).catch(() => false) } : view;
  });

  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/accessible', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
    try {
      const made = await latestAccessible(req.params.id, branch);
      const url = submissionUrl(req.params.id, branch);
      return made ? { url: url(made.rel), web: made.web && url(made.web), madeAt: made.madeAt, older: await olderThanSource(req.params.id, branch, made.rel).catch(() => false) } : { url: null };
    } catch { return reply.code(404).send({ error: 'Project or branch not found' }); }
  });

  // Ends the branch's typeset, running or queued, and nothing else. Whoever
  // may open the branch in the editor may stop it: the shared preHandler
  // checks project access as for the compile route, an access token is
  // refused (it is no route of the Agent API), and so is a showcase visitor.
  app.post<{ Params: { id: string }; Body: { branch?: string } }>('/api/projects/:id/compile/stop', async (req, reply) => {
    try {
      await stopTypeset(req.params.id, req.body?.branch || 'main');
      return { ok: true };
    } catch (err: any) {
      return reply.code(err instanceof CompilerUnavailableError ? 503 : 400).send({ error: err.message });
    }
  });

  // What the branch's last typeset was, so a client can adopt a run somebody
  // else's browser or the agent made instead of rebuilding the same PDF. The
  // shared preHandler above already enforces project access and token scope
  // for every /api/projects/:id/* route, as it does for the PDF itself, and a
  // remembered run is an in-memory map read — it must stay one (no disk stat,
  // no compiler call, no git call), so it cannot become a cheap amplification
  // target. Without one (this server restarted since) two small files beside
  // the PDF are looked at, never the compiler or git.
  app.get<{ Params: { id: string }; Querystring: Q & { rootFile?: string } }>('/api/projects/:id/compile-status', async (req) => {
    const of = [req.params.id, req.query.branch || 'main', typeof req.query.rootFile === 'string' ? req.query.rootFile : undefined] as const;
    const status = compileStatus(...of);
    const lastPdf = status.result ? null : await lastPdfOnDisk(...of);
    // Who may not have an accessible PDF made is shown the way to one only where there is one (GET /accessible).
    const onlyFetches = (reqUser(req) as { guest?: boolean } | null)?.guest || protectedProjects.has(req.params.id);
    const accessibleMade = onlyFetches && !accessibleOff() && !!(await latestAccessible(of[0], of[1]).catch(() => null));
    return { ...status, ...(lastPdf ? { lastPdf } : {}), ...(accessibleMade ? { accessibleMade } : {}) };
  });

  // per-user plan usage (compile-minutes this month) — for a billing/plan UI
  app.get('/api/usage', async (req, reply) => {
    const user = reqUser(req);
    if (!user) return reply.code(401).send({ error: 'Sign in required' });
    return { metering: usage.meteringEnabled(), ...(await usage.usageFor(user.id)), storage: await storageUsageFor(user.id) };
  });

  app.post<{ Params: { id: string }; Body: Record<string, unknown> & { branch?: string } }>(
    '/api/projects/:id/synctex', async (req, reply) => {
      const { branch = 'main', ...payload } = req.body || {};
      const refused = payload.rootFile === undefined ? null : documentPathProblem(payload.rootFile);
      if (refused) return reply.code(400).send({ error: refused });
      const res = await synctexLookup(req.params.id, branch, payload);
      if (res.stale) return reply.code(409).send({ error: res.error });
      return res;
    });

  // Format document: latexindent over the editor's text, on the compile
  // service. Not in VIEWER_WRITES (a viewer cannot change the file, so has
  // nothing to format) and not in TOKEN_PROJECT_WRITES; a showcase refuses
  // it with every other write. The text is the editor's, newer than the file
  // on disk; the answer goes back to that editor and nowhere else.
  const FORMAT_STATUS: Record<FormatRefusal, number> = { unavailable: 503, 'too-large': 413, timeout: 422, busy: 429, failed: 422, 'changed-text': 422, invalid: 400 };
  app.post<{ Params: { id: string }; Body: { path?: unknown; text?: unknown; indent?: unknown } }>('/api/projects/:id/format', async (req, reply) => {
    const { path: rel, text, indent } = req.body || {};
    if (typeof text !== 'string') return reply.code(400).send({ error: 'text must be a string', reason: 'invalid' });
    const ext = typeof rel === 'string' ? /\.(tex|sty|cls|bib)$/i.exec(rel)?.[1]?.toLowerCase() : undefined;
    if (!ext) return reply.code(400).send({ error: 'Format document works on .tex, .sty, .cls and .bib files', reason: 'invalid' });
    if (typeof indent !== 'string' || !/^(?:\t| {1,8})$/.test(indent)) return reply.code(400).send({ error: 'indent must be a tab or 1 to 8 spaces', reason: 'invalid' });
    if (!(await formatLimiter.take(clientKey(req, reqUser(req)?.id)))) return reply.code(429).send({ error: 'Too many formatting requests. Try again in a moment.', reason: 'busy' });
    try {
      const res = await formatText(text, indent, ext);
      if (!res.ok) return reply.code(FORMAT_STATUS[res.reason]).send({ error: res.error, reason: res.reason });
      return { ok: true, text: res.text };
    } catch (err: any) {
      return reply.code(err instanceof CompilerUnavailableError ? 503 : 400).send({ error: err.message, reason: 'compiler' });
    }
  });

  // ---------- bib + label indexes (for \cite / \ref autocomplete), word count ----------
  // Implementations live in indexes.ts, shared with the MCP tools.
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/bib', async (req) =>
    bibIndex(req.params.id, req.query.branch || 'main'));

  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/labels', async (req) =>
    labelIndex(req.params.id, req.query.branch || 'main'));

  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/wordcount', async (req) =>
    wordCount(req.params.id, req.query.branch || 'main'));

  // ---------- git ----------
  app.get<{ Params: { id: string } }>('/api/projects/:id/branches', async (req) => gitops.listBranches(req.params.id));

  // `checkpoint`: the person's message for the edits still waiting on `from`
  // (manual commits), which the new branch starts from.
  app.post<{ Params: { id: string }; Body: { name: string; from?: string; checkpoint?: string; author?: string } }>(
    '/api/projects/:id/branches', async (req, reply) => {
      const { name, from = 'main', checkpoint, author: claimed } = req.body || {};
      if (!name) return reply.code(400).send({ error: 'name required' });
      // The sentence names the rule git would refuse the name on, so the
      // toast explains it instead of passing git's stderr through.
      const invalid = invalidBranchName(name);
      if (invalid) return reply.code(400).send({ error: invalid });
      if (!BRANCH_RE.test(name) || /^(refs|heads|remotes)\//.test(name) || /^-/.test(name)) {
        return reply.code(400).send({ error: 'Invalid branch name' });
      }
      if (await storageFull(reply, (await store.readMeta(req.params.id)).ownerId, reqUser(req), 0, 'branch')) return;
      if (typeof from !== 'string' || !(await gitops.isBranch(req.params.id, from))) return reply.code(400).send({ error: `No branch named ${String(from).slice(0, 80)} to start from` });
      // capture latest edits so the new branch starts from what the user sees
      flushBranchDocs(req.params.id, from);
      await gitops.autoCommit(req.params.id, from, cleanCommitMessage(String(checkpoint ?? ''), 'aldine: checkpoint before branching'), checkpoint ? commitAuthor(req, claimed) : undefined).catch(() => {});
      try {
        await gitops.createBranch(req.params.id, name, from);
      } catch (err) {
        // Bare message: the client prefixes "Could not create branch".
        return reply.code(409).send({ error: (err as Error).message });
      }
      // A recreated name must not inherit the deleted branch's version log:
      // a base_version read before the delete would otherwise pass the
      // per-file conflict check against a tree it never saw.
      markTreeChanged(req.params.id, name);
      // The branch starts at `from`'s head, so the Claude work this person
      // reviewed there is reviewed here too; with no row the first open would
      // prompt for every Claude commit in the history. The browser copies its
      // own mark without accounts (agentSeen.ts).
      const user = reqUser(req);
      if (auth.AUTH_ENABLED && user) {
        const mark = await store.getProjectVisit(user.id, req.params.id, from).catch(() => null);
        if (mark) await store.setProjectVisit({ ...mark, branch: name }).catch(() => {});
      }
      return { ok: true };
    });

  // What deleting a branch would discard, so the client can ask properly.
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/branches/unmerged', async (req, reply) => {
    const { name } = req.query;
    if (!name) return reply.code(400).send({ error: 'name required' });
    if (name === 'main') return { count: 0, newest: null };
    if (!BRANCH_RE.test(name) || name.includes('..')) return reply.code(400).send({ error: 'Invalid branch name' });
    try {
      return await gitops.unmergedCommits(req.params.id, name);
    } catch (err) {
      if (!(err instanceof store.BranchGoneError)) throw err;
      return reply.code(404).send({ error: err.message });
    }
  });

  app.delete<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/branches', async (req, reply) => {
    const { name } = req.query;
    if (!name) return reply.code(400).send({ error: 'name required' });
    if (name === 'main') return reply.code(400).send({ error: 'Cannot delete the main branch' });
    // A name git would refuse cannot exist, so it is a 400 with the reason,
    // not a 409 carrying git's complaint about it.
    const invalid = invalidBranchName(name);
    if (invalid) return reply.code(400).send({ error: invalid });
    if (!BRANCH_RE.test(name)) return reply.code(400).send({ error: 'Invalid branch name' });
    try {
      await withBranchTypesetsClosed(req.params.id, name, () => gitops.deleteBranch(req.params.id, name));
    } catch (err) {
      // Bare message: the client prefixes "Could not delete branch".
      return reply.code(409).send({ error: (err as Error).message });
    }
    markTreeChanged(req.params.id, name); // see the create route
    forgetPdfUrls(req.params.id, name);
    forgetBranch(req.params.id, name);
    await keepDecisions(req.params.id, name);
    await forgetBranchMarks(req.params.id, name);
    await store.resetProjectOpenBranch(req.params.id, name);
    return { ok: true };
  });

  app.post<{ Params: { id: string }; Body: { branch?: string; message?: string; author?: string } }>(
    '/api/projects/:id/commit', async (req) => {
      const { branch = 'main', message, author: claimed } = req.body || {};
      const author = commitAuthor(req, claimed);
      flushBranchDocs(req.params.id, branch);
      // checkpoint (an autoCommit), not commitAll: a person's checkpoint inside
      // the agent's debounce window must not sign Claude's pending delta with
      // their name.
      const r = await gitops.checkpoint(req.params.id, branch, cleanCommitMessage(message, 'aldine: manual commit'), author);
      if (r.committed) signalCommitted(req.params.id, branch);
      if (r.committed && branch === 'main') scheduleAutopush(req.params.id);
      if (r.committed) void pruneImages(req.params.id).catch(() => {});
      return r;
    });

  // Revert a set of commits (newest-first) as one new commit — the session
  // toast's "Revert these changes". Additive history only, never a rewrite.
  // `checkpoint` titles the commit of edits still waiting (manual commits).
  // Where words were edited since: 409 with `left`, the places, and nothing
  // changed; with `partial`, everything else is reverted and `left` comes with
  // the answer (409 only when nothing could be).
  app.post<{ Params: { id: string }; Body: { branch?: string; hashes?: string[]; message?: string; author?: string; checkpoint?: string; partial?: boolean } }>(
    '/api/projects/:id/revert', async (req, reply) => {
      const { branch = 'main', hashes, message: rawMessage, author: claimed, checkpoint, partial } = req.body || {};
      const author = commitAuthor(req, claimed);
      const message = cleanCommitMessage(rawMessage, 'Revert agent changes');
      if (!Array.isArray(hashes) || hashes.length === 0) return reply.code(400).send({ error: 'hashes required' });
      if (hashes.length > MAX_REVERT_HASHES) return reply.code(400).send({ error: `Revert at most ${MAX_REVERT_HASHES} commits at once` });
      // capture pending edits first so the revert never collides with a dirty tree
      flushBranchDocs(req.params.id, branch);
      const pending = { message: cleanCommitMessage(String(checkpoint ?? ''), 'aldine: checkpoint before revert'), author };
      await gitops.autoCommit(req.params.id, branch, pending.message, author).catch(() => {});
      const gone = new AbortController();
      reply.raw.once('close', () => { if (!reply.raw.writableFinished) gone.abort(); });
      if (req.raw.socket?.destroyed) gone.abort();
      try {
        // a token's revert may not change a marks file, whichever commits it names (the route guard reads them too)
        const refuse = (req as any)._tokenScope ? (paths: string[]) => paths.map(marksFileOf).find(Boolean) ?? null : undefined;
        const stillMay = async () => {
          const meta = await store.readMeta(req.params.id).catch(() => null);
          if (!meta || meta.deletedAt) throw new gitops.RevertDeniedError(404, 'Not reverted: this project is in the trash or was deleted meanwhile');
          const role = roleOf(meta, reqUser(req));
          if (auth.AUTH_ENABLED && !(role && roleMay(role, req.method, req.routeOptions.url))) throw new gitops.RevertDeniedError(403, 'Not reverted: your rights in this project were changed meanwhile');
        };
        const result = await gitops.revertCommits(req.params.id, branch, hashes, message, author, {
          stillMay, client: clientKey(req, reqUser(req)?.id), gone: gone.signal, refuse, around: underDocs(req.params.id, branch, pending), partial: partial === true, whole: (p) => marksFileOf(p) !== null,
        });
        if (result.ok) {
          noteEdit(req.params.id, branch, editorOf(reqUser(req)));
          // Success-metric line (docs/plans/agent-api/00-overview.md, "% of
          // agent commits reverted"): only reverts that undo Claude's work.
          const agentCommits = (await gitops.commitAuthors(req.params.id, hashes).catch(() => [])).filter((a) => gitops.isAgentAuthor(a)).length;
          if (agentCommits) console.log(`[metric] agent_revert user=${reqUser(req)?.id ?? 'operator'} project=${req.params.id} commits=${agentCommits}`);
        }
        return { ...result, author: gitops.authorName(author) ?? null };
      } catch (err) {
        if (err instanceof gitops.RevertTouchesError) return reply.code(403).send({ error: `Access tokens cannot change ${err.message}: a person marks or dismisses it` });
        if (err instanceof gitops.RevertDeniedError) return reply.code(err.status).send({ error: err.message });
        if (err instanceof gitops.RevertBusyError) return reply.code(429).send({ error: err.message });
        if (err instanceof gitops.RevertOverlapError) return reply.code(409).send({ error: err.message, ...(err.left.length ? { left: err.left } : {}) });
        return reply.code(err instanceof gitops.RevertRefusedError ? 400 : 409).send({ error: (err as Error).message });
      }
    });

  // Newest first, `limit` (at most 250) entries after the first `skip`, each
  // with its parent count and changed paths.
  // The undo of a Replace all or a delete that made no commit (manual
  // commits): puts back the files that still hold what the action left.
  app.post<{ Params: { id: string }; Body: { branch?: string; token?: string } }>('/api/projects/:id/undo', async (req, reply) => {
    const branch = typeof req.body?.branch === 'string' && req.body.branch ? req.body.branch : 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    const r = await restoreImage(req.params.id, branch, String(req.body?.token ?? ''), undefined, (paths) => signNextSave(req, branch, paths));
    if ('gone' in r) {
      return reply.code(410).send({
        error: r.gone === 'committed' ? 'This can no longer be undone: a commit landed since'
          : r.gone === 'expired' ? 'This can no longer be undone: it was more than a day ago'
            : 'This can no longer be undone',
      });
    }
    if (r.restored.length) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
    return { ok: true, ...r };
  });

  app.get<{ Params: { id: string }; Querystring: Q & { skip?: string; limit?: string } }>('/api/projects/:id/log', async (req) => {
    const int = (v: string | undefined, fallback: number, max: number) => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 ? Math.min(n, max) : fallback;
    };
    return gitops.log(req.params.id, req.query.branch || 'main', Math.max(1, int(req.query.limit, 50, 250)), { skip: int(req.query.skip, 0, 1_000_000), details: true });
  });

  // Not /tags: those are the labels a person sorts their project list with.
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/git-tags', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    return gitops.listTags(req.params.id, branch);
  });

  // What the next commit would take. Flushes open docs first, or a change
  // typed in the last second would be missing from the list.
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/changes', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
    flushBranchDocs(req.params.id, branch);
    try { return { paths: await gitops.uncommittedPaths(req.params.id, branch) }; }
    catch { return reply.code(404).send({ error: 'Project or branch not found' }); }
  });

  // What the editor's change marks compare a file against (gitops
  // diffBaselineCommit). `since`: the commit the caller already holds, which
  // comes back without the content when it is still the baseline.
  app.get<{ Params: { id: string }; Querystring: Q & { since?: string } }>('/api/projects/:id/diff-baseline', async (req, reply) => {
    const { branch = 'main', path: rel, since } = req.query;
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    if (!namesEntry(rel)) return reply.code(400).send({ error: NOT_AN_ENTRY });
    if (isHiddenPath(rel!)) return reply.code(403).send({ error: 'forbidden path' });
    try {
      const manual = await store.readMeta(req.params.id).then((m) => m.manualCommits === true, () => false);
      const commit = await gitops.diffBaselineCommit(req.params.id, branch, manual);
      if (!commit) return { commit: null, content: null };
      if (since === commit) return { commit, unchanged: true };
      return { commit, ...(await gitops.fileAtCommit(req.params.id, commit, importPath(rel!)!)) };
    } catch {
      return reply.code(404).send({ error: 'Project or branch not found' });
    }
  });

  // The file tree's change marks: which files differ from the same baseline.
  // Flushes open docs first, so typing not yet autosaved counts too.
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/baseline-changes', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    try {
      const manual = await store.readMeta(req.params.id).then((m) => m.manualCommits === true, () => false);
      flushBranchDocs(req.params.id, branch);
      return await gitops.changedSinceBaseline(req.params.id, branch, manual);
    } catch {
      return reply.code(404).send({ error: 'Project or branch not found' });
    }
  });

  // The memory files' warnings (memory-lint.ts) and the results checks
  // (results-lint.ts): read-only, from the text, the files and their history.
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/memory/warnings', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    try {
      await gitops.ensureWorktree(req.params.id, branch);
      return { warnings: await lintWarnings(req.params.id, branch) };
    } catch {
      return reply.code(404).send({ error: 'Project or branch not found' });
    }
  });

  app.get<{ Params: { id: string; hash: string } }>('/api/projects/:id/commit/:hash/diff', async (req, reply) => {
    try { return await gitops.commitDiff(req.params.id, req.params.hash); }
    catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  /** `all=1`: every Claude commit the scan reaches, whatever the mark says —
   *  it can only show more than the prompt would, never less. */
  type AgentActivityQ = { branch?: string; sinceHead?: string; sinceAt?: string; all?: string };

  // What Claude changed on this branch since the caller last acknowledged it.
  // Read-only: no flush, no commit, no repo lock (see gitops.agentActivitySince).
  app.get<{ Params: { id: string }; Querystring: AgentActivityQ }>('/api/projects/:id/agent-activity', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'bad branch name' });
    const user = reqUser(req);
    // With accounts the mark is the server's, per user: honouring a
    // client-supplied one would let anything holding a session — or the
    // agent's own token — hide the audit prompt.
    let mark: { head: string; at: string } | null = null;
    if (req.query.all === '1') {
      mark = null;
    } else if (auth.AUTH_ENABLED && user) {
      const row = await store.getProjectVisit(user.id, req.params.id, branch);
      mark = row ? { head: row.head, at: row.at } : null;
      // Someone else's project opened for the first time (an invitation, a
      // link) starts its review here: what Claude did before they came is
      // not theirs to review, nor to revert. The owner's first open keeps the
      // whole branch, so a project Claude made is reviewed when it is first
      // opened. A token never sets a person's mark (see /seen below).
      if (!row && !(req as any)._tokenScope && !isOwner(await store.readMeta(req.params.id), user)) {
        const head = await gitops.branchHead(req.params.id, branch);
        if (head) {
          mark = { head, at: new Date().toISOString() };
          await store.setProjectVisit({ userId: user.id, projectId: req.params.id, branch, head, at: mark.at, promptedHead: null });
        }
      }
    } else {
      const h = req.query.sinceHead;
      const a = req.query.sinceAt;
      if (typeof h === 'string' && /^[0-9a-f]{4,40}$/.test(h) && typeof a === 'string' && !Number.isNaN(Date.parse(a))) mark = { head: h, at: a };
    }
    // sessionActive rides along so a page that just (re)loaded can tell a
    // session still running — the live prompt's to report when it ends — from
    // one that ended while nobody watched, before any awareness has reached it.
    let me: Parameters<typeof gitops.agentActivitySince>[3];
    if (auth.AUTH_ENABLED && user) {
      me = { name: user.name || user.email || '', email: user.commitEmail, had: await earlierNamesHere(() => store.readMeta(req.params.id), user.id) };
    }
    try { return { ...(await gitops.agentActivitySince(req.params.id, branch, mark, me)), sessionActive: agentSessionActive(req.params.id, branch) }; }
    catch (err: any) { return reply.code(400).send({ error: err.message }); }
  });

  // Records the visit. Session-cookie only (not in TOKEN_PROJECT_WRITES): an
  // agent's own token must never be able to clear the human's review prompt
  // (plan SECURITY.md §1).
  app.post<{ Params: { id: string }; Body: { branch?: string; head?: string; kind?: 'prompted' | 'acknowledged' } }>(
    '/api/projects/:id/agent-activity/seen', async (req, reply) => {
      const branch = req.body?.branch || 'main';
      if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'bad branch name' });
      const head = String(req.body?.head || '');
      if (!/^[0-9a-f]{4,40}$/.test(head)) return reply.code(400).send({ error: 'head required' });
      const user = reqUser(req);
      // Without accounts there is no user to key a mark on; the browser keeps
      // its own (apps/web/src/util/agentSeen.ts) and `stored` says so.
      if (!auth.AUTH_ENABLED || !user) return { ok: true, stored: false };
      if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
      // A row is only ever keyed on a branch that exists: a made-up branch
      // name must not grow the visit table.
      if (!(await gitops.branchHead(req.params.id, branch))) return reply.code(404).send({ error: 'branch not found' });
      const kind = req.body?.kind === 'acknowledged' ? 'acknowledged' : 'prompted';
      const prev = await store.getProjectVisit(user.id, req.params.id, branch);
      // A second sighting of the identical batch acknowledges it: an ignored
      // prompt is raised twice and then never again.
      const acknowledge = kind === 'acknowledged' || prev?.promptedHead === head;
      await store.setProjectVisit({
        userId: user.id,
        projectId: req.params.id,
        branch,
        head: acknowledge ? head : (prev?.head ?? ''),
        // A first sighting records no time: a fresh mark stamped "now" would
        // bound the next answer to commits newer than the prompt, hiding the
        // very batch it was raised for.
        at: acknowledge ? new Date().toISOString() : (prev?.at ?? ''),
        promptedHead: head,
      });
      return { ok: true, stored: true, acknowledged: acknowledge };
    });

  // What others changed since this person last looked (since.ts,
  // docs/SINCE_LAST_VISIT.md). The mark is theirs alone: no route tells anyone
  // else about it, and an access token, which others may hold, gets nothing.
  // A GET never moves it.
  const NO_LOOKER = 'Aldine keeps when you last looked for signed-in people only';
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/since-visit', async (req, reply) => {
    const branch = req.query.branch || 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    const user = looker(req);
    if (!user) return reply.code(403).send({ error: NO_LOOKER });
    if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    if (!(await gitops.branchHead(req.params.id, branch))) return reply.code(404).send({ error: 'Project or branch not found' });
    const { changes: _, ...seen } = await sinceVisit(req.params.id, branch, user);
    return seen;
  });

  // One file of that answer, compared between its two commits.
  app.get<{ Params: { id: string }; Querystring: Q & { base?: string; head?: string; from?: string } }>('/api/projects/:id/since-visit/file', async (req, reply) => {
    const { path: rel, from, base, head } = req.query;
    const user = looker(req);
    if (!user) return reply.code(403).send({ error: NO_LOOKER });
    if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    if ([base, head].some((h) => typeof h !== 'string' || !/^[0-9a-f]{40}$/.test(h))) return reply.code(400).send({ error: 'base and head are full commit ids' });
    if (typeof rel !== 'string' || !rel || (from !== undefined && typeof from !== 'string')) return reply.code(400).send({ error: NOT_AN_ENTRY });
    if (isHiddenPath(rel) || (from && isHiddenPath(from))) return reply.code(403).send({ error: 'forbidden path' });
    try { return await fileDiff(req.params.id, base!, head!, rel, from); }
    catch { return reply.code(404).send({ error: 'That version is no longer in this project' }); }
  });

  // `head` and `asOf` as the answer gave them: what came later stays unseen.
  // Without them the person has watched the branch until now. `reviewed`: the
  // assistant's commits they have read, which count only when nothing else is new.
  app.post<{ Params: { id: string }; Body: { branch?: unknown; head?: unknown; asOf?: unknown; reviewed?: unknown } }>('/api/projects/:id/since-visit/seen', async (req, reply) => {
    const { branch = 'main', head, asOf, reviewed } = req.body || {};
    if (typeof branch !== 'string' || !BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    const user = looker(req);
    if (!user) return reply.code(403).send({ error: NO_LOOKER });
    if (!(await visitLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
    if (reviewed !== undefined) {
      if (!Array.isArray(reviewed) || !reviewed.length || reviewed.length > MAX_REVERT_HASHES || reviewed.some((h) => typeof h !== 'string' || !/^[0-9a-f]{40}$/.test(h))) {
        return reply.code(400).send({ error: `reviewed is a list of up to ${MAX_REVERT_HASHES} full commit ids` });
      }
      if (!(await gitops.branchHead(req.params.id, branch))) return reply.code(404).send({ error: 'Project or branch not found' });
      return { ok: true, stored: await markReviewed(req.params.id, branch, user, reviewed) };
    }
    const given = head !== undefined || asOf !== undefined;
    if (given && (typeof head !== 'string' || !/^[0-9a-f]{40}$/.test(head) || typeof asOf !== 'string' || Number.isNaN(Date.parse(asOf)))) {
      return reply.code(400).send({ error: 'head and asOf come together, as since-visit returned them' });
    }
    return { ok: true, stored: await markLooked(req.params.id, branch, user.id, given ? { head: head as string, asOf: asOf as string } : null) };
  });

  // `keepConflicts`: a conflicted merge commits with both versions marked in
  // each file instead of stopping — only into a branch other than main, where
  // the person settles them before merging back. `checkpoint` titles the
  // commit of edits still waiting on either branch (manual commits).
  app.post<{ Params: { id: string }; Body: { from: string; into: string; author?: string; keepConflicts?: boolean; checkpoint?: string } }>(
    '/api/projects/:id/merge', async (req, reply) => {
      const { from, into, author: claimed, keepConflicts, checkpoint } = req.body || {};
      const author = commitAuthor(req, claimed);
      if (!from || !into) return reply.code(400).send({ error: 'from/into required' });
      if ([from, into].some((b) => typeof b !== 'string' || !BRANCH_RE.test(b) || b.includes('..'))) {
        return reply.code(400).send({ error: 'Invalid branch name' });
      }
      if (keepConflicts === true && into === 'main') return reply.code(400).send({ error: 'Conflicts can only be kept on a branch other than main' });
      flushBranchDocs(req.params.id, from);
      flushBranchDocs(req.params.id, into);
      const { changed, ...result } = await gitops.merge(req.params.id, from, into, author, {
        keepConflicts: keepConflicts === true,
        checkpoint: cleanCommitMessage(String(checkpoint ?? ''), 'aldine: checkpoint before merge'),
        around: underDocs(req.params.id, into),
      });
      if (result.ok && changed) noteEdit(req.params.id, into, editorOf(reqUser(req)));
      return result;
    });

  // ---------- zotero ----------
  // The key is the account's (zotero.savedKey): pasted once, used for every
  // project it links, and never sent back. With accounts on, only a
  // signed-in person has one; without, the one implicit user does.
  const zoteroAccount = (req: any, reply: any): string | null => {
    if (auth.AUTH_ENABLED && !reqUser(req)) { reply.code(401).send({ error: 'Sign in required' }); return null; }
    return reqUser(req)?.id || 'local';
  };
  const NO_ZOTERO_KEY = 'Paste a Zotero API key first';
  /** A key pasted with the request, else the account's saved key, else — for
   *  the project's owner — the key its link holds. */
  const zoteroKey = async (req: any, account: string, apiKey: unknown, projectId: unknown): Promise<string | null> => {
    if (typeof apiKey === 'string' && apiKey.trim()) return apiKey.trim();
    const saved = await zotero.savedKey(account);
    if (saved) return saved.apiKey;
    if (typeof projectId !== 'string' || !PROJECT_ID_RE.test(projectId)) return null;
    const meta = await store.readMeta(projectId).catch(() => null);
    return meta?.zotero && !meta.deletedAt && isOwner(meta, reqUser(req)) ? meta.zotero.apiKey : null;
  };

  // `oauth`: this server can connect through Zotero's sign-in; `viaOAuth`:
  // the saved key came from it. `?linked=1` adds the projects that sync on it.
  app.get<{ Querystring: { linked?: string } }>('/api/zotero/key', async (req, reply) => {
    const account = zoteroAccount(req, reply);
    if (!account) return;
    const saved = await zotero.savedKey(account);
    const oauth = zoteroOAuth.configured();
    if (!saved) return { saved: false, oauth };
    // The count reads every project's meta: limited like a search.
    if (req.query?.linked === '1' && !(await searchLimiter.take(clientKey(req, account)))) return reply.code(429).send({ error: 'Too many requests. Wait a moment and try again.' });
    return {
      saved: true, userID: saved.userID, username: saved.username ?? null, oauth, viaOAuth: saved.oauth === true, ...(isSealed(saved.apiKey) ? { unreadable: true } : {}),
      ...(req.query?.linked === '1' ? { linkedProjects: await zotero.projectsOnKey(saved.apiKey, (meta) => isOwner(meta, reqUser(req))) } : {}),
    };
  });
  app.put<{ Body: { apiKey?: unknown } }>('/api/zotero/key', async (req, reply) => {
    const account = zoteroAccount(req, reply);
    if (!account) return;
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 200) return reply.code(400).send({ error: NO_ZOTERO_KEY });
    try {
      const info = await zotero.validateKey(apiKey);
      const previous = await zotero.savedKey(account);
      await zotero.saveKey(account, { apiKey, userID: info.userID, username: info.username });
      await zotero.retireKey(previous, apiKey);
      const groups = await zotero.listGroups(apiKey, info.userID);
      return { saved: true, userID: info.userID, username: info.username ?? null, groups, groupAccess: zotero.readsGroups(info.access) };
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });
  // `?revoke=1` also deletes the key at Zotero, for a key Aldine created
  // through OAuth only: a pasted key may be in use elsewhere.
  app.delete<{ Querystring: { revoke?: string } }>('/api/zotero/key', async (req, reply) => {
    const account = zoteroAccount(req, reply);
    if (!account) return;
    const saved = req.query?.revoke === '1' ? await zotero.savedKey(account) : null;
    const revoked = saved?.oauth ? await zotero.revokeKey(saved.apiKey) : undefined;
    await zotero.forgetKey(account);
    return revoked === undefined ? { ok: true } : { ok: true, revoked };
  });

  // ---- "Connect to Zotero": OAuth 1.0a key exchange (zotero-oauth.ts) ----
  // The request token's secret rides in this HttpOnly cookie only, so any
  // replica can finish the callback. With accounts on, the cookie is also
  // bound to the session that started it: a callback in another session, or
  // a token planted by another site, saves nothing.
  // __Host- (Secure, Path=/, no Domain) whenever the cookie qualifies for it.
  const ZOTERO_STATE = auth.SECURE_COOKIES && auth.COOKIE_PATH === '/' ? '__Host-aldine_zotero_oauth' : 'aldine_zotero_oauth';
  const zoteroStateCookie = (value: string, maxAge: number) =>
    `${ZOTERO_STATE}=${value}; HttpOnly; SameSite=Lax; Path=${auth.COOKIE_PATH}; Max-Age=${maxAge}${auth.SECURE_COOKIES ? '; Secure' : ''}`;
  const zoteroCallbackUrl = () => `${zoteroOAuth.publicOrigin()}/api/zotero/oauth/callback`;
  /** Where the callback returns: the project the connect started in, else account settings (or Home without accounts). */
  const zoteroReturn = (projectId: unknown) => typeof projectId === 'string' && PROJECT_ID_RE.test(projectId)
    ? `/p/${projectId}?zotero=connected`
    : auth.AUTH_ENABLED ? '/?account=zotero&zotero=connected' : '/';

  app.post<{ Body: { projectId?: unknown } }>('/api/zotero/oauth/start', async (req, reply) => {
    if (!zoteroOAuth.configured()) return reply.code(404).send({ error: 'Connecting through Zotero is not set up on this server (it needs a Zotero application and ALDINE_PUBLIC_URL). Paste a Zotero API key instead.' });
    const account = zoteroAccount(req, reply);
    if (!account) return;
    const sid = auth.AUTH_ENABLED ? auth.sidFromRequest(req.headers.cookie) : undefined;
    if (auth.AUTH_ENABLED && (!sid || (req as any)._tokenScope)) return reply.code(403).send({ error: 'Connect Zotero from the browser you are signed in with.' });
    if (!(await loginLimiter.take(clientKey(req, account)))) return reply.code(429).send({ error: 'Too many attempts. Wait a moment and try again.' });
    let host = 'Aldine';
    try { host = new URL(zoteroOAuth.publicOrigin()).host || host; } catch { /* the name is cosmetic */ }
    try {
      const { token, secret } = await zoteroOAuth.requestToken(zoteroCallbackUrl());
      const state = { t: token, s: secret, r: zoteroReturn(req.body?.projectId), ...(sid ? { b: auth.linkBinding(sid, 'zotero', token) } : {}) };
      reply.header('set-cookie', zoteroStateCookie(Buffer.from(JSON.stringify(state)).toString('base64url'), 600));
      return { url: zoteroOAuth.authorizeUrl(token, `Aldine (${host})`) };
    } catch (err: any) {
      req.log.warn({ err: err?.message }, 'Zotero OAuth request token failed');
      return reply.code(502).send({ error: err instanceof zoteroOAuth.ZoteroOAuthError ? err.message : 'Zotero could not be reached. Try again in a moment.' });
    }
  });

  app.get<{ Querystring: Record<string, string | undefined> }>('/api/zotero/oauth/callback', async (req, reply) => {
    const failed = (code: number, error: string, back = auth.AUTH_ENABLED ? '/?account=zotero' : '/') =>
      signInFailed(req, reply, code, error, 'Zotero not connected', { href: back.replace(/[?&]zotero=connected$/, ''), label: back.startsWith('/p/') ? 'Back to the project' : 'Back to Aldine' });
    if (!zoteroOAuth.configured()) return failed(404, 'Connecting through Zotero is not set up on this server.');
    let state: { t?: unknown; s?: unknown; r?: unknown; b?: unknown } = {};
    try { state = JSON.parse(Buffer.from(auth.parseCookies(req.headers.cookie)[ZOTERO_STATE] || '', 'base64url').toString('utf8')); } catch { /* no attempt */ }
    // One callback per attempt: a replayed one finds no cookie.
    reply.header('set-cookie', zoteroStateCookie('', 0));
    const back = typeof state.r === 'string' && (/^\/p\/[a-z0-9]{4,20}\?zotero=connected$/.test(state.r) || state.r === '/?account=zotero&zotero=connected' || state.r === '/') ? state.r : '/';
    const q = req.query;
    if (typeof state.t !== 'string' || typeof state.s !== 'string' || typeof q.oauth_token !== 'string' || q.oauth_token !== state.t) {
      return failed(400, 'This Zotero connection expired or was started elsewhere. Start it again from the Zotero panel.', back);
    }
    let account = 'local';
    if (auth.AUTH_ENABLED) {
      const sid = auth.sidFromRequest(req.headers.cookie);
      const user = sid ? await auth.verifyToken(sid) : null;
      if (!user || !sid || !auth.linkBindingMatches(typeof state.b === 'string' ? state.b : undefined, sid, 'zotero', state.t)) {
        return failed(400, 'You were signed out, or signed in to another account, while connecting Zotero. Sign in again and connect it once more.', back);
      }
      account = user.id;
    }
    if (typeof q.oauth_verifier !== 'string' || !q.oauth_verifier) {
      return failed(400, 'Zotero did not approve the connection, so nothing was connected.', back);
    }
    try {
      const { key } = await zoteroOAuth.accessToken(state.t, state.s, q.oauth_verifier);
      const info = await zotero.validateKey(key);
      const previous = await zotero.savedKey(account);
      await zotero.saveKey(account, { apiKey: key, userID: info.userID, username: info.username, oauth: true });
      await zotero.retireKey(previous, key);
    } catch (err: any) {
      req.log.warn({ err: err?.message }, 'Zotero OAuth exchange failed');
      return failed(502, err instanceof zoteroOAuth.ZoteroOAuthError ? err.message : 'Zotero did not hand over a working key. Try again in a moment.', back);
    }
    return reply.redirect(`${config.basePath}${back}`);
  });

  app.post<{ Body: { apiKey?: string; projectId?: string } }>('/api/zotero/validate', async (req, reply) => {
    const account = zoteroAccount(req, reply);
    if (!account) return;
    const apiKey = await zoteroKey(req, account, req.body?.apiKey, req.body?.projectId);
    if (!apiKey) return reply.code(400).send({ error: NO_ZOTERO_KEY });
    try {
      const info = await zotero.validateKey(apiKey);
      const groups = await zotero.listGroups(apiKey, info.userID);
      // Not `...info`: Zotero's /keys/current answer carries the key itself.
      return { userID: info.userID, username: info.username ?? null, groups, groupAccess: zotero.readsGroups(info.access) };
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // `path`: the collection under the ones it sits in ("CRDT Research / Sync").
  app.post<{ Body: { apiKey?: string; libraryPrefix: string; projectId?: string } }>('/api/zotero/collections', async (req, reply) => {
    const account = zoteroAccount(req, reply);
    if (!account) return;
    const { libraryPrefix } = req.body || {};
    if (!libraryPrefix) return reply.code(400).send({ error: 'libraryPrefix required' });
    if (!zotero.isLibraryPrefix(libraryPrefix)) return reply.code(400).send({ error: 'libraryPrefix must be users/<id> or groups/<id>' });
    const apiKey = await zoteroKey(req, account, req.body?.apiKey, req.body?.projectId);
    if (!apiKey) return reply.code(400).send({ error: NO_ZOTERO_KEY });
    try {
      const list = await zotero.listCollections(apiKey, libraryPrefix);
      return list.map((c) => ({ ...c, path: zotero.collectionPath(list, c.key) ?? c.name }));
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  const syncedBy = (req: any, branch: string) => ({ author: reqAuthor(req), sign: (paths: string[]) => signNextSave(req, branch, paths) });

  // Without `apiKey`, the link runs on the owner's saved key, or on the key
  // the link already holds (a change of library or collection).
  app.post<{ Params: { id: string }; Body: { apiKey?: string; libraryPrefix: string; collectionKey?: string; bibFile?: string; branch?: string } }>(
    '/api/projects/:id/zotero/link', async (req, reply) => {
      const { libraryPrefix, collectionKey, branch = 'main' } = req.body || {};
      const owned = await requireOwner(req, reply, 'link a Zotero library');
      if (!owned) return;
      if (!libraryPrefix) return reply.code(400).send({ error: 'libraryPrefix required' });
      if (!zotero.isLibraryPrefix(libraryPrefix)) return reply.code(400).send({ error: 'libraryPrefix must be users/<id> or groups/<id>' });
      if (collectionKey !== undefined && collectionKey !== null && collectionKey !== '' && !zotero.isCollectionKey(collectionKey)) return reply.code(400).send({ error: 'invalid collectionKey' });
      const apiKey = await zoteroKey(req, reqUser(req)?.id || 'local', req.body?.apiKey, req.params.id);
      if (!apiKey) return reply.code(400).send({ error: NO_ZOTERO_KEY });
      try {
        const info = await zotero.validateKey(apiKey);
        const meta = await store.readMeta(req.params.id);
        // default next to the root file — \addbibresource{zotero.bib} resolves
        // relative to its dir, so a project-root default would write a file the
        // document never reads when the root lives in a subdirectory
        const bibFile = req.body?.bibFile || meta.zotero?.bibFile || rootSiblingPath(meta.rootFile, 'zotero.bib');
        if (isHiddenPath(bibFile)) return reply.code(403).send({ error: 'forbidden path' });
        const names = await zotero.linkNames(apiKey, info.userID, libraryPrefix, collectionKey);
        const link = { apiKey, userId: info.userID, username: info.username, libraryPrefix, collectionKey, ...names, bibFile };
        // sync into the branch the user linked from (the plugin refreshes that branch), not always main
        const sync = await zotero.syncProject(req.params.id, branch, true, link, undefined, syncedBy(req, branch));
        if (sync.synced) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
        return { ok: true, ...sync };
      } catch (err: any) {
        if (err instanceof zotero.ZoteroAccessError) req.log.warn({ status: err.status, libraryPrefix }, 'Zotero refused the export');
        return reply.code(400).send({ error: err.message });
      }
    });

  // `olderThan` (seconds): sync only when the last one is older, or its
  // export no longer fits the paper (`fresh` when it skipped). With it, or
  // with `auto`, the page asked and no person did: the commit names nobody.
  app.post<{ Params: { id: string }; Body: { branch?: string; force?: boolean; olderThan?: unknown; auto?: boolean } }>(
    '/api/projects/:id/zotero/sync', async (req, reply) => {
      const meta = await requireMember(req, reply, 'sync this Zotero library');
      if (!meta) return;
      if (await ownerDisabled(meta)) return reply.code(403).send({ error: ZOTERO_OWNER_DISABLED });
      const branch = req.body?.branch || 'main';
      const olderThan = typeof req.body?.olderThan === 'number' && req.body.olderThan > 0 ? req.body.olderThan : undefined;
      try {
        // one the page starts by itself is nobody's edit
        const auto = olderThan !== undefined || req.body?.auto === true;
        const sync = await zotero.syncProject(req.params.id, branch, !!req.body?.force, undefined, olderThan, auto ? {} : syncedBy(req, branch));
        if (sync.synced && !auto) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
        return sync;
      } catch (err: any) {
        if (err instanceof zotero.ZoteroAccessError) {
          req.log.warn({ status: err.status, libraryPrefix: meta.zotero?.libraryPrefix }, 'Zotero refused the export');
          return reply.code(400).send({ error: 'This Zotero key can\'t read the linked library any more. In Zotero, give the key read access to it, then sync again.' });
        }
        return reply.code(400).send({ error: err.message });
      }
    });

  // Whether the paper reads the linked .bib (bibload.ts): without the line,
  // every citation from it is undefined. POST adds the line where one edit
  // clearly does; it is an edit to the paper like any other, so anyone who
  // may edit the paper may make it.
  const bibLoadTarget = async (req: any, reply: any, branch: string) => {
    if (!BRANCH_RE.test(branch)) { reply.code(400).send({ error: 'invalid branch name' }); return null; }
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(req.params.id); } catch { reply.code(404).send({ error: 'project not found' }); return null; }
    if (!meta.zotero) { reply.code(400).send({ error: 'no Zotero link' }); return null; }
    try { await gitops.ensureWorktree(req.params.id, branch); } catch { reply.code(404).send({ error: 'Branch not found' }); return null; }
    return { rootFile: meta.rootFile, bibFile: meta.zotero.bibFile, syncedFormat: meta.zotero.format ?? 'biblatex' };
  };
  // `format`: the export the paper reads (BibTeX or biblatex fields);
  // `syncedFormat`: the one the .bib holds. They differ until the next sync.
  app.get<{ Params: { id: string }; Querystring: { branch?: string } }>('/api/projects/:id/zotero/bib-load', async (req, reply) => {
    const branch = req.query.branch || 'main';
    const t = await bibLoadTarget(req, reply, branch);
    if (!t) return;
    return { ...bibLoadState(req.params.id, branch, t.rootFile, t.bibFile), format: paperBibFormat(req.params.id, branch), syncedFormat: t.syncedFormat };
  });
  app.post<{ Params: { id: string }; Body: { branch?: string } }>('/api/projects/:id/zotero/bib-load', async (req, reply) => {
    const branch = req.body?.branch || 'main';
    const t = await bibLoadTarget(req, reply, branch);
    if (!t) return;
    const { added, state } = await betweenRewrites(req.params.id, () => {
      const done = addBibLoad(req.params.id, branch, t.rootFile, t.bibFile);
      if (done.added) signNextSave(req, branch, [done.added.file]);
      return done;
    });
    if (added) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
    return { ok: true, added, ...state };
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id/zotero', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'unlink the Zotero library');
    if (!meta) return;
    await store.updateMeta(meta.id, ({ zotero: _, ...m }) => m);
    return { ok: true };
  });

  // Searches run on the OWNER's stored API key and reach their whole personal
  // library, so this is members-only — a link visitor may edit the paper, not
  // read the owner's Zotero account.
  app.get<{ Params: { id: string }; Querystring: { q?: string } }>('/api/projects/:id/zotero/search', async (req, reply) => {
    const meta = await requireMember(req, reply, 'search this Zotero library');
    if (!meta) return;
    if (!meta.zotero) return reply.code(400).send({ error: 'no Zotero link' });
    if (await ownerDisabled(meta)) return reply.code(403).send({ error: ZOTERO_OWNER_DISABLED });
    try {
      return await zotero.searchItems(meta.zotero.apiKey, meta.zotero.libraryPrefix, req.query.q || '');
    } catch (err: any) {
      return reply.code(400).send({ error: err.message });
    }
  });

  // ---------- reference lookup (DOI / arXiv → BibTeX) ----------
  // Implementation in references.ts (addReference), shared with the MCP tool.
  app.post<{ Params: { id: string }; Body: { query: string; branch?: string; bibFile?: string } }>(
    '/api/projects/:id/references/add', async (req, reply) => {
      const { query, branch = 'main' } = req.body || {};
      if (!query) return reply.code(400).send({ error: 'query required' });
      if (!(await refLimiter.take(clientKey(req, reqUser(req)?.id)))) return reply.code(429).send({ error: 'Rate limit reached — please slow down' });
      try {
        // Without a file named: a .bib the paper reads (not the Zotero one,
        // which every sync rewrites), else references.bib beside the root
        // file; `loaded` says whether the paper reads it.
        const meta = await store.readMeta(req.params.id);
        const fallback = rootSiblingPath(meta.rootFile, 'references.bib');
        let bibFile = req.body?.bibFile;
        let chosen: ReturnType<typeof referenceTarget> | null = null;
        if (!bibFile) {
          if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'invalid branch name' });
          await gitops.ensureWorktree(req.params.id, branch);
          chosen = referenceTarget(req.params.id, branch, meta.rootFile, meta.zotero?.bibFile ?? null, fallback, (p) => !isHiddenPath(p));
          bibFile = chosen.bibFile;
        }
        if (isHiddenPath(bibFile)) return reply.code(403).send({ error: 'forbidden path' });
        const added = await addReference(req.params.id, branch, query, bibFile, undefined, () => signNextSave(req, branch, [importPath(bibFile!) ?? bibFile!]), chosen?.others ?? []);
        if (!added) return reply.code(404).send({ error: 'No reference found for that DOI/arXiv id' });
        if (!added.duplicate) noteEdit(req.params.id, branch, editorOf(reqUser(req)));
        if (!chosen) return { ok: true, ...added };
        const loaded = chosen.loaded || added.bibFile !== bibFile;
        const entry = pathInSource(meta.rootFile, added.bibFile, countsFromTop(store.branchDir(req.params.id, branch), meta.rootFile));
        const loadLine = chosen.format === 'bibtex' ? `\\bibliography{${entry.replace(/\.bib$/i, '')}}` : `\\addbibresource{${entry}}`;
        return { ok: true, ...added, loaded, rootFile: meta.rootFile, ...(loaded ? {} : { loadLine }) };
      } catch (err: any) {
        if (err instanceof OutsideOffError) return reply.code(403).send({ error: err.message, code: err.code });
        return reply.code(502).send({ error: err.message });
      }
    });

  // ---------- reference search (OpenAlex) ----------
  // Whether the References panel offers the search and the look-up at all.
  app.get('/api/references/status', async () => ({ outside: !outsideOff() }));
  app.get<{ Querystring: { q?: string } }>('/api/references/search', async (req, reply) => {
    const q = (req.query.q || '').trim();
    if (q.length < 3) return [];
    if (!(await refLimiter.take(clientKey(req, reqUser(req)?.id)))) return reply.code(429).send({ error: 'Search rate limit reached — please slow down' });
    try {
      return await searchWorks(q);
    } catch (err: any) {
      if (err instanceof OutsideOffError) return reply.code(403).send({ error: err.message, code: err.code });
      return reply.code(502).send({ error: err.message });
    }
  });

  // ---------- reference check (refcheck-routes.ts) ----------
  registerReferenceCheckRoutes(app, { reqUser, commitAuthor: (req) => commitAuthor(req) });
  registerPresubmissionRoutes(app, { reqUser, commitAuthor: (req) => commitAuthor(req) });

  // ---------- review comments ----------
  /** Someone who can only view has a read-only socket, so their client's bump
   *  of the comments signal never reaches the others, and no client reaches
   *  the other branches a decision shows on: the server bumps it. */
  const signalViewerComment = async (req: any, c: Pick<comments.Comment, 'branch' | 'decision'>) => {
    if (c.decision || !canEdit(await store.readMeta(req.params.id), reqUser(req))) signalThread(req.params.id, c);
  };
  app.get<{ Params: { id: string }; Querystring: Q }>('/api/projects/:id/comments', async (req) => {
    const branch = req.query.branch || 'main';
    const list = await comments.threadsOn(req.params.id, branch);
    // the places are read from the branch's files, which a branch not opened since a restore has yet to get
    for (const b of new Set(list.map((c) => c.branch))) await gitops.ensureWorktree(req.params.id, b).catch(() => {});
    const placed = await withPlaces(req.params.id, list);
    if (!auth.AUTH_ENABLED || !placed.some((c) => isOpenDecision(c) && c.assignee)) return placed;
    const meta = await store.readMeta(req.params.id);
    return Promise.all(placed.map(async (c) => (isOpenDecision(c) && c.assignee && !(await canDecide(meta, c.assignee.id)) ? { ...c, assigneeCannotDecide: true } : c)));
  });

  // Who a comment can @mention or be assigned to (people.ts): names, never addresses.
  app.get<{ Params: { id: string } }>('/api/projects/:id/people', async (req) =>
    projectPeople(await store.readMeta(req.params.id)));

  /** The accounts `text` @mentions out of the ids the client sent. */
  const mentionsOf = async (projectId: string, text: string, requested: unknown) =>
    Array.isArray(requested) && requested.length ? mentionedIn(text, requested, await projectPeople(await store.readMeta(projectId))) : [];
  const actorOf = (req: any) => ({ id: reqUser(req)?.id, name: reqUser(req)?.name || 'Someone' });

  const decisionRefused = (reply: any, err: unknown) => {
    if (err instanceof DecisionError) return reply.code(err.status).send({ error: err.message, ...(err.code ? { code: err.code } : {}) });
    throw err;
  };
  const TOKEN_DECISION = 'An access token cannot do this to a decision: an assistant uses the MCP tools, a person signs in';
  /** Closing, reopening or removing a decision without answering it is for those
   *  who could answer it, and for who asked while it is open; never for a token. */
  const decisionGuard = async (req: any, act: 'close' | 'reopen' | 'delete') => {
    const user = reqUser(req);
    const editor = !user?.guest && canEdit(await store.readMeta(req.params.id), user);
    return (c: comments.Comment) => {
      if (!c.decision) return;
      if (req._tokenScope) throw new DecisionError(403, TOKEN_DECISION);
      if (act === 'reopen' && c.decision.answer) throw new DecisionError(409, 'This is decided. Change the decision instead.', 'decided');
      const own = !c.decision.answer && act !== 'reopen' && !!user && c.authorId === user.id;
      if (!editor && !own) throw new DecisionError(403, 'Only someone with edit access can close, reopen or delete this decision');
    };
  };
  /** A person asks for a decision, on a passage or (without `file`) on the whole project. */
  const askedByPerson = async (req: any, reply: any, b: any) => {
    const user = reqUser(req);
    if (req._tokenScope) return reply.code(403).send({ error: TOKEN_DECISION });
    if (user?.guest) return reply.code(403).send({ error: 'Guests cannot ask for a decision. Sign in, or write a comment.', code: 'guest' });
    const meta = await store.readMeta(req.params.id);
    const branch = typeof b.branch === 'string' && b.branch ? b.branch : 'main';
    let decision;
    try { decision = readDecision(b.decision); } catch (err) { return decisionRefused(reply, err); }
    let where: { file: string; anchor: comments.Comment['anchor'] };
    if (b.file) {
      const { from, to } = b.anchor ?? {};
      if (!namesEntry(b.file)) return reply.code(400).send({ error: NOT_AN_ENTRY });
      if (isHiddenPath(b.file)) return reply.code(403).send({ error: 'forbidden path' });
      if (!store.fileExists(meta.id, branch, b.file)) return reply.code(404).send({ error: 'File not found' });
      if (typeof from !== 'number' || typeof to !== 'number' || from < 0 || to <= from) return reply.code(400).send({ error: 'Invalid comment anchor' });
      try { where = { file: b.file, anchor: anchorFrom(meta.id, branch, b.file, b.anchor) }; } catch (err: any) {
        if (err?.statusCode !== 409) throw err;
        return reply.code(409).send({ error: err.message, reason: 'text_changed' });
      }
    } else {
      if (!(await gitops.isBranch(meta.id, branch))) return reply.code(404).send({ error: 'Branch not found' });
      where = { file: meta.rootFile, anchor: { from: 0, to: 0, quote: '' } };
      decision.project = true;
    }
    const added = await askDecision(meta.id, { branch, ...where, author: user?.name || (typeof b.author === 'string' && b.author) || 'Anonymous', ...(user ? { authorId: user.id } : {}) }, decision);
    await signalViewerComment(req, added);
    return added;
  };

  // The one way a decision is answered. Closed to access tokens, guests and
  // reviewers by the lists above (it is on none of them), and here again to
  // whatever is no signed-in person.
  app.post<{ Params: { id: string; cid: string }; Body: Choice & { author?: string } }>(
    '/api/projects/:id/comments/:cid/decide', async (req, reply) => {
      if (!attesterOf(req, reqUser)) return reply.code(403).send({ error: 'Only a person signed in to Aldine can decide' });
      const { option, text, reason, replaces, author } = req.body ?? {};
      const name = reqUser(req)?.name || reqUser(req)?.email || (!auth.AUTH_ENABLED && typeof author === 'string' && author.replace(/[\s<>]+/g, ' ').trim().slice(0, 80)) || 'Someone';
      try {
        const c = await decide(req.params.id, req.params.cid, { option, text, reason, replaces }, { name, author: commitAuthor(req) ?? name, ...(reqUser(req) ? { id: reqUser(req)!.id } : {}) });
        if (!c) return reply.code(404).send({ error: 'This decision was deleted' });
        signalThread(req.params.id, c);
        return c;
      } catch (err) { return decisionRefused(reply, err); }
    });

  app.post<{ Params: { id: string }; Body: { branch?: string; file: string; anchor: { from: number; to: number; quote: string }; body: string; suggestion?: string; author?: string; mentions?: unknown; decision?: unknown } }>(
    '/api/projects/:id/comments', async (req, reply) => {
      const b = req.body || ({} as any);
      if (b.decision !== undefined) return askedByPerson(req, reply, b);
      if (!b.file || !b.anchor) return reply.code(400).send({ error: 'file and anchor required' });
      const branch = b.branch || 'main';
      // the anchor must point at a real span in a real file; accepting a
      // suggestion writes that file
      if (!namesEntry(b.file)) return reply.code(400).send({ error: NOT_AN_ENTRY });
      if (isHiddenPath(b.file)) return reply.code(403).send({ error: 'forbidden path' });
      await gitops.ensureWorktree(req.params.id, branch);
      if (!store.fileExists(req.params.id, branch, b.file)) return reply.code(404).send({ error: 'File not found' });
      const { from, to } = b.anchor;
      if (typeof from !== 'number' || typeof to !== 'number' || from < 0 || to <= from) {
        return reply.code(400).send({ error: 'Invalid comment anchor' });
      }
      if (typeof b.body === 'string' && b.body.length > comments.MAX_COMMENT_TEXT) return reply.code(400).send({ error: `Comment is too long (max ${comments.MAX_COMMENT_TEXT.toLocaleString('en-US')} characters)` });
      if (typeof b.suggestion === 'string' && b.suggestion.length > comments.MAX_COMMENT_TEXT) return reply.code(400).send({ error: `Suggestion is too long (max ${comments.MAX_COMMENT_TEXT.toLocaleString('en-US')} characters)` });
      const mentions = reqUser(req) && !reqUser(req)!.guest ? await mentionsOf(req.params.id, b.body || '', b.mentions) : [];
      let anchor;
      try { anchor = anchorFrom(req.params.id, branch, b.file, b.anchor); } catch (err: any) {
        if (err?.statusCode !== 409) throw err;
        return reply.code(409).send({ error: err.message, reason: 'text_changed' });
      }
      const added = await comments.addComment(req.params.id, {
        branch,
        file: b.file,
        anchor,
        author: reqUser(req)?.name || b.author || 'Anonymous',
        ...(reqUser(req) ? { authorId: reqUser(req)!.id } : {}),
        body: b.body || '',
        suggestion: b.suggestion,
        ...(mentions.length ? { mentions } : {}),
      });
      await signalViewerComment(req, added);
      if (mentions.length) notifyComment(await store.readMeta(req.params.id), added, 'mention', mentions, actorOf(req), added.body);
      return added;
    });

  app.post<{ Params: { id: string; cid: string }; Body: { body: string; author?: string; mentions?: unknown } }>(
    '/api/projects/:id/comments/:cid/reply', async (req, reply) => {
      if (typeof req.body?.body === 'string' && req.body.body.length > comments.MAX_COMMENT_TEXT) return reply.code(400).send({ error: `Reply is too long (max ${comments.MAX_COMMENT_TEXT.toLocaleString('en-US')} characters)` });
      const body = req.body?.body || '';
      // a token's reply carries the person's own name, which here could read as their answer
      if ((req as any)._tokenScope && (await comments.getComment(req.params.id, req.params.cid))?.decision) return reply.code(403).send({ error: TOKEN_DECISION });
      const mentions = reqUser(req) && !reqUser(req)!.guest ? await mentionsOf(req.params.id, body, req.body?.mentions) : [];
      const c = await comments.replyComment(req.params.id, req.params.cid, reqUser(req)?.name || req.body?.author || 'Anonymous', body, reqUser(req)?.id, mentions, undefined, !!(req as any)._tokenScope);
      if (c) await signalViewerComment(req, c);
      if (c && mentions.length) notifyComment(await store.readMeta(req.params.id), c, 'mention', mentions, actorOf(req), body);
      return c || reply.code(404).send({ error: 'comment not found' });
    });

  // One assignee per thread; null takes it off whoever has it.
  app.post<{ Params: { id: string; cid: string }; Body: { to?: unknown } }>(
    '/api/projects/:id/comments/:cid/assign', async (req, reply) => {
      const to = req.body?.to;
      if (to !== null && typeof to !== 'string') return reply.code(400).send({ error: 'to is an account id or null' });
      const meta = await store.readMeta(req.params.id);
      const person = to === null ? null : (await projectPeople(meta)).find((p) => p.id === to);
      if (to !== null && !person) return reply.code(400).send({ error: 'Only someone who can open this project can be assigned' });
      const r = await comments.assignComment(req.params.id, req.params.cid, person ?? null, reqUser(req)?.id);
      if (!r) return reply.code(404).send({ error: 'comment not found' });
      await signalViewerComment(req, r.comment);
      if (person && person.id !== r.previous) notifyComment(meta, r.comment, 'assign', [person.id], actorOf(req), r.comment.body);
      return r.comment;
    });

  app.post<{ Params: { id: string; cid: string }; Body: { resolved?: boolean } }>(
    '/api/projects/:id/comments/:cid/resolve', async (req, reply) => {
      const resolved = req.body?.resolved !== false;
      let c: comments.Comment | null;
      try { c = await comments.resolveComment(req.params.id, req.params.cid, resolved, await decisionGuard(req, resolved ? 'close' : 'reopen')); } catch (err) { return decisionRefused(reply, err); }
      if (c) await signalViewerComment(req, c);
      return c || reply.code(404).send({ error: 'comment not found' });
    });

  // A comment whose text is gone, put on words a person chose: it is theirs
  // to say where it belongs, never the server's to guess.
  app.post<{ Params: { id: string; cid: string }; Body: { file?: string; anchor?: { from: number; to: number; quote?: string } } }>(
    '/api/projects/:id/comments/:cid/attach', async (req, reply) => {
      const { file, anchor: sent } = req.body || {};
      if (!file || !sent) return reply.code(400).send({ error: 'file and anchor required' });
      if (!namesEntry(file)) return reply.code(400).send({ error: NOT_AN_ENTRY });
      if (isHiddenPath(file)) return reply.code(403).send({ error: 'forbidden path' });
      const c = await comments.getComment(req.params.id, req.params.cid);
      if (!c) return reply.code(404).send({ error: 'comment not found' });
      if (c.decision) return reply.code(400).send({ error: 'A decision cannot be attached to other words. Ask for it again on the text.' });
      const { from, to } = sent;
      if (typeof from !== 'number' || typeof to !== 'number' || from < 0 || to <= from) return reply.code(400).send({ error: 'Invalid comment anchor' });
      await gitops.ensureWorktree(req.params.id, c.branch);
      if (!store.fileExists(req.params.id, c.branch, file)) return reply.code(404).send({ error: 'File not found' });
      const refused = (error: string, reason: string) => Object.assign(new Error(error), { statusCode: 409, reason });
      const RESOLVED = refused('This thread is resolved. Reopen it, then attach it.', 'resolved');
      const HAS_PLACE = refused('This comment has a place in the text already. Nothing was changed.', 'attached');
      try {
        if (c.resolved) throw RESOLVED;
        if (!('lost' in placeOf(c, commentText(req.params.id, c.branch, c.file)))) throw HAS_PLACE;
        let anchor;
        try { anchor = anchorFrom(req.params.id, c.branch, file, sent); } catch (err: any) {
          throw err?.statusCode === 409 ? refused('The selected text is not in the file as it is now. Select it again, then attach the comment.', 'text_changed') : err;
        }
        const next = await comments.attachComment(req.params.id, c.id, file, anchor, (now) => {
          if (now.resolved) throw RESOLVED;
          if (JSON.stringify(now.anchor) !== JSON.stringify(c.anchor)) throw HAS_PLACE; // attached by someone else meanwhile
        });
        if (!next) return reply.code(404).send({ error: 'comment not found' });
        await signalViewerComment(req, next);
        return next;
      } catch (err: any) {
        if (!err?.reason) throw err;
        return reply.code(409).send({ error: err.message, reason: err.reason });
      }
    });

  /** Puts `text` in the place of `at`, in the open document or, with nobody in the file, on disk; `done` once it holds. */
  const replacePassage = (req: any, branch: string, file: string, now: NonNullable<ReturnType<typeof commentText>>, at: { from: number; to: number }, text: string, done: () => void) => {
    store.assertUtf8(req.params.id, branch, file);
    if (now.live) done(); // the open document takes the change even if its file cannot be written
    signNextSave(req, branch, [importPath(file) ?? file]);
    if (applySuggestionToDoc(req.params.id, branch, file, { ...at, quote: now.text.slice(at.from, at.to) }, text) !== 'no-doc') return;
    // nobody has the file open — the disk copy is authoritative, edit it directly
    const { crlf } = docView(store.readFile(req.params.id, branch, file).toString('utf8'));
    const next = now.text.slice(0, at.from) + text + now.text.slice(at.to);
    store.writeFile(req.params.id, branch, file, crlf ? withCrlf(next) : next);
    done();
    refreshBranchDocsFromDisk(req.params.id, branch, [file]);
  };
  const passageReplaced = (req: any, branch: string, file: string) => {
    markPathsChanged(req.params.id, branch, [file]);
    scheduleCommit(req.params.id, branch);
    noteEdit(req.params.id, branch, editorOf(reqUser(req)));
  };

  // Accept a suggestion server-side. The client used to read the disk copy,
  // string-replace, and write it back — which rebuilt the live doc from a
  // stale snapshot and destroyed every collaborator's unflushed edits, and
  // failed spuriously whenever the commented text hadn't autosaved yet.
  app.post<{ Params: { id: string; cid: string }; Body: { branch?: string; undo?: boolean; /** What the person was shown: nothing else is accepted. */ suggestion?: string } }>(
    '/api/projects/:id/comments/:cid/accept', (req, reply) => comments.oneAccept(req.params.cid, async () => {
      // An access token is an assistant's credential here as on /mcp.
      if ((req as any)._tokenScope && !assistantsMayAccept(await store.readMeta(req.params.id))) return reply.code(403).send({ error: PERSON_ACCEPTS, code: 'person_accepts' });
      const branch = req.body?.branch || 'main';
      const all = await comments.listComments(req.params.id, branch);
      const c = all.find((x) => x.id === req.params.cid);
      if (!c) return reply.code(404).send({ error: 'comment not found' });
      if (c.suggestion === undefined) return reply.code(400).send({ error: 'This comment has no suggestion to apply' });
      const undo = req.body?.undo === true;
      if (undo && !c.tracked) return reply.code(400).send({ error: 'This comment is not a tracked change' });
      if (undo && c.tracked!.undone) return reply.code(409).send({ error: ALREADY_UNDONE, reason: 'undone' });
      if (c.resolved) return reply.code(409).send({ error: ALREADY_RESOLVED, reason: 'resolved' });
      // A tracked change is in the text already: accepting it keeps it, and only `undo` applies its suggestion.
      if (c.tracked && !undo) {
        const kept = await comments.resolveComment(req.params.id, c.id, true);
        if (kept) await signalViewerComment(req, kept);
        return kept ? { ok: true, undo: null } : reply.code(404).send({ error: 'comment not found' });
      }
      if (!namesEntry(c.file) || isHiddenPath(c.file)) return reply.code(403).send({ error: 'forbidden path' });
      const byHand = undo ? 'Change it by hand, then press Keep.' : 'Make the change by hand, then resolve the comment.';
      const look = (stored = c) => {
        const now = commentText(req.params.id, branch, c.file);
        const { anchor, madeOn } = onItsWords(stored, now);
        return { now, at: now?.place(anchor) ?? { lost: 'gone' as const }, other: madeOn !== undefined };
      };
      const first = look();
      if (!first.now) return reply.code(404).send({ error: 'File not found' });
      let kept: ReturnType<typeof appliedAt> = null;
      const lost = first.other ? new comments.NothingToAcceptError('other-words') : !isCertain(first.at) ? first.at : await comments.resolvedByApplying(req.params.id, c.id, (applied, thread) => betweenRewrites(req.params.id, () => {
        flushBranchDocs(req.params.id, branch);
        if (typeof req.body?.suggestion === 'string' && req.body.suggestion !== thread.suggestion) throw new comments.NothingToAcceptError('rewritten');
        const suggestion = thread.suggestion!.replace(/\r\n?/g, '\n');
        const { now, at, other } = look({ ...thread, resolved: false }); // the text may have changed while the thread was saved
        if (other) throw new comments.NothingToAcceptError('other-words');
        if (!now || !isCertain(at)) return at;
        replacePassage(req, branch, c.file, now, at, suggestion, applied);
        try { kept = appliedAt(req.params.id, branch, c.file, at.from, suggestion, now.text.slice(at.from, at.to)); } catch (err) { req.log.warn({ err }, 'an accepted suggestion cannot be undone'); }
        return null;
      })).catch((err) => { if (err instanceof comments.NothingToAcceptError) return err; throw err; });
      if (lost instanceof comments.NothingToAcceptError) {
        if (lost.why === 'gone') return reply.code(404).send({ error: 'comment not found' });
        if (lost.why === 'other-words') return reply.code(409).send({ error: `${madeForOtherWords(undo)} ${byHand}`, reason: 'other-words' });
        if (lost.why === 'rewritten') return reply.code(409).send({ error: 'The suggestion was rewritten since you saw it, so it was not accepted. Read the new one first.', reason: 'rewritten' });
        if (lost.why === 'no-suggestion') return reply.code(400).send({ error: 'This comment has no suggestion to apply' });
        if (lost.why === 'undone') return reply.code(409).send({ error: ALREADY_UNDONE, reason: 'undone' });
        return reply.code(409).send({ error: ALREADY_RESOLVED, reason: 'resolved' });
      }
      if (lost) return reply.code(409).send({ error: `${notApplied(lost, undo)} ${byHand}`, reason: whyNot(lost) });
      passageReplaced(req, branch, c.file);
      // the suggestion is applied: without this there is only no undo
      const back = kept && await comments.keepApplied(req.params.id, c.id, kept, reqUser(req)?.id).catch((err) => { req.log.warn({ err }, 'an accepted suggestion cannot be undone'); return null; });
      return { ok: true, undo: back };
    }));

  // The undo of an Accept: the text it put in goes, if it still stands there
  // as it was put in, and the thread is an open suggestion again. Anything
  // typed into it since stays, and nothing is undone.
  app.post<{ Params: { id: string; cid: string }; Body: { token?: string } }>(
    '/api/projects/:id/comments/:cid/accept/undo', (req, reply) => comments.oneAccept(req.params.cid, async () => {
      const token = req.body?.token;
      if (typeof token !== 'string') return reply.code(400).send({ error: 'token required' });
      // for a tracked change what is taken back is its Undo
      const tracked = !!(await comments.getComment(req.params.id, req.params.cid))?.tracked;
      const no = (code: number, reason: string, suggestion: string, change = suggestion) => reply.code(code).send({ error: tracked ? change : suggestion, reason });
      let where: { branch: string; file: string } | null = null;
      let refused;
      try {
        refused = await comments.reopenedByTakingBack(req.params.id, req.params.cid, token, reqUser(req)?.id, ({ anchor, gap, was }, thread, restored) => betweenRewrites(req.params.id, () => {
          const { branch, file } = thread;
          flushBranchDocs(req.params.id, branch);
          const now = commentText(req.params.id, branch, file);
          if (!now) return 'file' as const;
          const at = now.place(anchor);
          if (!isCertain(at)) return 'changed' as const;
          const spot = gap === undefined ? at : { from: at.from + gap, to: at.from + gap };
          if (touched(now.text, spot, { anchor, gap })) return 'changed' as const;
          replacePassage(req, branch, file, now, spot, was, () => restored(null));
          try { restored(anchorsAt(req.params.id, branch, file, [{ from: spot.from, to: spot.from + was.length }])[0]); } catch (err) { req.log.warn({ err }, 'a suggestion taken back keeps its old anchor'); }
          where = { branch, file };
          return 'done' as const;
        }));
      } catch (err) {
        if (err instanceof comments.NothingToTakeBackError) return err.why === 'not-yours'
          ? no(403, err.why, 'Only the person who accepted this suggestion can undo it. Nothing was changed.', 'Only the person who undid this change can put it back. Nothing was changed.')
          : no(409, err.why, 'This suggestion was taken back, accepted again or attached to other words since. Nothing was changed.', 'This change was put back, undone again or attached to other words since. Nothing was changed.');
        throw err;
      }
      if (refused === null) return no(404, 'deleted', 'The comment thread was deleted, so its suggestion can no longer be undone. Change the text by hand.');
      if (refused === 'file') return no(409, 'file', 'The file was deleted or renamed, so the suggestion can no longer be undone.', 'The file was deleted or renamed, so the change can no longer be put back.');
      if (refused === 'changed') return no(409, 'changed', 'The text was changed since the suggestion was accepted, so it can no longer be undone. Nothing was changed: edit the text by hand.', 'The text was edited since the change was undone, so it can no longer be put back. Nothing was changed: edit the text by hand.');
      const { branch, file } = where!;
      passageReplaced(req, branch, file);
      return { ok: true };
    }));

  // Anyone in the document may comment and reply, but clearing someone else's
  // review thread is for the team's editors — a link visitor, and a person
  // who can only view, can only delete their own, by account id (a comment
  // without one is no visitor's).
  app.delete<{ Params: { id: string; cid: string }; Querystring: Q }>('/api/projects/:id/comments/:cid', async (req, reply) => {
    const meta = await store.readMeta(req.params.id);
    if (!isMember(meta, reqUser(req)) || !canEdit(meta, reqUser(req))) {
      const authorId = (await comments.getComment(req.params.id, req.params.cid))?.authorId;
      const mine = !!authorId && authorId === reqUser(req)?.id;
      if (!mine) return reply.code(403).send({ error: 'Only the owner and collaborators can delete this comment' });
    }
    const thread = await comments.getComment(req.params.id, req.params.cid);
    try { await comments.deleteComment(req.params.id, req.params.cid, await decisionGuard(req, 'delete')); } catch (err) { return decisionRefused(reply, err); }
    await signalViewerComment(req, thread ?? { branch: req.query.branch || 'main' });
    return { ok: true };
  });

  // ---------- remote providers (GitHub, GitLab, Gitea/Forgejo): per-user connection ----------
  // In no-auth (single-tenant) mode there's no user, so connections hang off a
  // fixed 'local' id. The provider comes from the URL for account-level routes
  // (`/api/remotes/:provider/*`) and from the stored link for project routes
  // (`/api/projects/:id/remote/*`): a request can never point a project at a
  // different host than the one it was linked to.
  //
  // Compatibility: `/api/github/*` and `/api/projects/:id/github/*` keep
  // answering as aliases with provider fixed to GitHub. Operators registered
  // `/api/github/oauth/callback` in their GitHub OAuth app, so that URL stays
  // the redirect target for GitHub; other providers use the generic path.
  const remoteUserId = (req: any) => reqUser(req)?.id || 'local';
  // When auth is on, connections are per signed-in user; without this the
  // anonymous fallback ('local') would let unauthenticated callers share one
  // connection bucket — one user's PAT readable by the next.
  const requireSignIn = (req: any, reply: any): boolean => {
    if (auth.AUTH_ENABLED && !reqUser(req)) { reply.code(401).send({ error: 'Sign in required' }); return true; }
    return false;
  };
  type Provider = remotes.RemoteProvider;
  type ProviderReq = FastifyRequest<{ Params: { provider?: string; id?: string }; Body?: any; Querystring?: any }>;
  /** Resolve `:provider`, or the fixed alias provider; replies 404 (and returns null) for unknown or disabled ids. */
  const providerOf = (req: ProviderReq, reply: any, fixed?: remotes.RemoteProviderId): Provider | null => {
    const p = remotes.getProvider(fixed ?? req.params.provider);
    if (!p) { reply.code(404).send({ error: 'Unknown remote provider' }); return null; }
    return p;
  };
  const oauthCallbackPath = (p: Provider) => p.id === 'github' ? '/api/github/oauth/callback' : `/api/remotes/${p.id}/oauth/callback`;
  /** A connect started in a project's editor returns there, and only there:
   *  anything but `/p/<id>` is dropped, so the state cookie can never carry
   *  another origin or path the callback would redirect to. */
  const oauthReturnPath = (raw: unknown): string | null => typeof raw === 'string' && /^\/p\/[A-Za-z0-9_-]{1,64}$/.test(raw) ? raw : null;
  /** The editor dialog the connect started from, reopened on the way back:
   *  one of these names or nothing, never text from the request. */
  const OAUTH_REOPEN = ['publish', 'access'];
  const oauthReopen = (raw: unknown): string | null => typeof raw === 'string' && OAUTH_REOPEN.includes(raw) ? raw : null;
  /** Upstream failures: an expired or revoked token gets a reason the UI can act on (reconnect), the rest is a 502. */
  const upstreamError = (reply: any, err: any, label: string) => {
    if (err instanceof remotes.RemoteApiError && err.status === 401) {
      return reply.code(401).send({ error: `${label} rejected the stored token. Reconnect to continue.`, reason: 'token-invalid' });
    }
    if (err instanceof remotes.BlockedHostError) return reply.code(400).send({ error: err.message });
    return reply.code(502).send({ error: err?.message || String(err) });
  };
  /** Register `handler` under the generic provider path and, for GitHub, the pre-GitLab alias. */
  const providerRoute = (method: 'get' | 'post', tail: string, handler: (p: Provider, req: any, reply: any) => Promise<unknown>) => {
    app[method](`/api/remotes/:provider/${tail}`, async (req: any, reply) => { const p = providerOf(req, reply); if (!p) return; return handler(p, req, reply); });
    app[method](`/api/github/${tail}`, async (req: any, reply) => { const p = providerOf(req, reply, 'github'); if (!p) return; return handler(p, req, reply); });
  };

  // `provisioning` tells the new-project dialog whether to ask for a group at
  // all, so an instance without a service token never requests namespaces.
  app.get('/api/remotes', async () => remotes.providers().map((p) => ({
    id: p.id, label: p.label, oauth: p.oauthEnabled(), selfHosted: p.selfHosted, baseUrlRequired: !!p.baseUrlRequired, changeRequestLabel: p.changeRequestLabel,
    provisioning: p.id === 'gitlab' && provisioningEnabled(),
  })));

  providerRoute('get', 'status', async (p, req, reply) => {
    if (requireSignIn(req, reply)) return;
    const conn = await remotes.getConnection(remoteUserId(req), p.id);
    return { connected: !!conn, login: conn?.login, baseUrl: conn?.baseUrl, instanceUrl: p.defaultInstanceUrl?.(), oauth: p.oauthEnabled(), selfHosted: p.selfHosted, baseUrlRequired: !!p.baseUrlRequired };
  });

  providerRoute('post', 'connect', async (p, req, reply) => {
    if (requireSignIn(req, reply)) return;
    const token = String(req.body?.token || '').trim();
    if (!token) return reply.code(400).send({ error: `A ${p.label} token is required` });
    let baseUrl: string | undefined;
    if (req.body?.baseUrl !== undefined && req.body?.baseUrl !== '') {
      if (!p.normalizeBaseUrl) return reply.code(400).send({ error: `${p.label} has no configurable URL` });
      try { baseUrl = p.normalizeBaseUrl(String(req.body.baseUrl)); }
      catch (err: any) { return reply.code(400).send({ error: err.message }); }
    }
    if (p.baseUrlRequired && !baseUrl) baseUrl = p.defaultInstanceUrl?.();
    if (p.baseUrlRequired && !baseUrl) return reply.code(400).send({ error: `The ${p.label} instance URL is required${p.baseUrlExample ? `, ${p.baseUrlExample} for example` : ''}` });
    try {
      const me = await p.whoami({ token, login: '', baseUrl });
      await remotes.setConnection(remoteUserId(req), p.id, { token, login: me.login, name: me.name, ...(baseUrl ? { baseUrl } : {}) });
      retryFailedAutopulls();
      return { connected: true, login: me.login, baseUrl };
    } catch (err) {
      if (err instanceof remotes.BlockedHostError) return reply.code(400).send({ error: err.message });
      return reply.code(400).send({ error: `That token was rejected by ${p.label}. Check it has ${p.tokenScopeHint}${baseUrl ? ` and that ${baseUrl} is the right instance` : ''}.` });
    }
  });

  providerRoute('post', 'disconnect', async (p, req, reply) => {
    if (requireSignIn(req, reply)) return;
    await remotes.disconnect(remoteUserId(req), p.id);
    return { ok: true };
  });

  // What a Disconnect stops: the projects this account linked. They sync
  // through its token for everyone without a connection of their own, and
  // autopush through it alone. A project with its own token is unaffected.
  providerRoute('get', 'linked', async (p, req, reply) => {
    if (requireSignIn(req, reply)) return;
    const me = remoteUserId(req);
    const out: Array<{ id: string; name: string; autopush: boolean; createdAt: string }> = [];
    for (const meta of await store.listProjects()) {
      const link = store.remoteLink(meta);
      if (meta.deletedAt || link?.provider !== p.id || link.connectedBy !== me || !isMember(meta, reqUser(req))) continue;
      if (await remotes.getProjectConnection(meta.id, p.id)) continue;
      out.push({ id: meta.id, name: meta.name, autopush: meta.autopush === true, createdAt: meta.createdAt });
    }
    // Newest first: the warning names the first few.
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(({ createdAt: _c, ...row }) => row);
  });

  // Where Publish may create the repository: the account, then its
  // organisations or groups, or only the owner a fine-grained GitHub token is
  // bound to. A host that will not list them (a Gitea token without
  // read:organization) leaves the account alone.
  providerRoute('get', 'owners', async (p, req, reply) => {
    if (requireSignIn(req, reply)) return;
    const conn = await remotes.getConnection(remoteUserId(req), p.id);
    if (!conn) return reply.code(400).send({ error: await remotes.notConnected(remoteUserId(req), p, `${p.label} is not connected`) });
    try {
      const { owners, hint } = await p.listOwners(conn);
      return { owners, ...(hint ? { hint } : {}) };
    }
    catch (err: any) {
      if (err instanceof remotes.RemoteApiError && err.status === 401) return upstreamError(reply, err, p.label);
      return { owners: [{ path: conn.login, kind: 'user' }] };
    }
  });

  // OAuth "Connect with <provider>" — links the signed-in user's account.
  /** What binds a connect's state to the session that started it, so the
   *  callback stores the token for that account only: a callback in another
   *  session, or after signing out, stores nothing. With accounts off there
   *  is no session to bind to. */
  const remoteStateBinding = (req: any, p: Provider, state: string): string => {
    const sid = auth.AUTH_ENABLED ? auth.sidFromRequest(req.headers.cookie) : undefined;
    return sid ? auth.linkBinding(sid, `remote:${p.id}`, state) : 'open';
  };
  const remoteStateMatches = (req: any, p: Provider, state: string, binding: string): boolean => {
    if (!auth.AUTH_ENABLED) return binding === 'open';
    const sid = auth.sidFromRequest(req.headers.cookie);
    return !!sid && auth.linkBindingMatches(binding, sid, `remote:${p.id}`, state);
  };

  providerRoute('get', 'oauth', async (p, req, reply) => {
    if (!p.oauthEnabled()) return reply.code(404).send({ error: `${p.label} OAuth is not configured` });
    if (auth.AUTH_ENABLED && !reqUser(req)) return reply.code(401).send({ error: 'Sign in required' });
    const state = crypto.randomBytes(12).toString('hex');
    const back = oauthReturnPath(req.query?.return);
    const reopen = back ? oauthReopen(req.query?.reopen) : null;
    const binding = remoteStateBinding(req, p, state);
    reply.header('set-cookie', `aldine_remote_state=${p.id}.${state}.${binding}${back ? `.${encodeURIComponent(back)}${reopen ? `.${reopen}` : ''}` : ''}; HttpOnly; SameSite=Lax; Path=${auth.COOKIE_PATH}; Max-Age=600${auth.SECURE_COOKIES ? '; Secure' : ''}`);
    return reply.redirect(p.connectUrl(state, `${publicBase(req)}${oauthCallbackPath(p)}`));
  });

  providerRoute('get', 'oauth/callback', async (p, req, reply) => {
    if (!p.oauthEnabled()) return reply.code(404).send({ error: `${p.label} OAuth is not configured` });
    const cookies = auth.parseCookies(req.headers.cookie);
    const q = req.query as { code?: string; state?: string };
    // A valid return path has no dot, so a cookie with more parts than these five is not ours.
    const [cookieProvider, cookieState, cookieBinding = '', cookieBack = '', cookieReopen, ...extra] = (cookies.aldine_remote_state || '').split('.');
    if (auth.AUTH_ENABLED && !reqUser(req)) return reply.code(401).send({ error: `Sign in, then connect ${p.label} again` });
    if (!q.code || !q.state || cookieProvider !== p.id || cookieState !== q.state || !remoteStateMatches(req, p, cookieState, cookieBinding)) {
      return reply.code(400).send({ error: 'OAuth state mismatch — please try again' });
    }
    const back = extra.length ? null : oauthReturnPath(cookieBack);
    const reopen = back ? oauthReopen(cookieReopen) : null;
    try {
      const token = await p.exchangeCode(q.code, `${publicBase(req)}${oauthCallbackPath(p)}`);
      const me = await p.whoami({ token, login: '' });
      await remotes.setConnection(remoteUserId(req), p.id, { token, login: me.login, name: me.name });
      retryFailedAutopulls();
      reply.header('set-cookie', `aldine_remote_state=; Path=${auth.COOKIE_PATH}; Max-Age=0`);
      return reply.redirect(back ? `${config.basePath}${back}${reopen ? `?remote=${p.id}&reopen=${reopen}` : ''}` : `${config.basePath}/?remote=${p.id}`);
    } catch (err: any) {
      return reply.code(400).send({ error: `${p.label} connect failed: ${err.message}` });
    }
  });

  // Without `q`, the first page of the user's repositories. With it, the
  // host is asked: an exact path (or a pasted URL) is looked up directly,
  // whoever owns it, and the rest is a name search, so a repository outside
  // the first page can always be found without listing them all.
  providerRoute('get', 'repos', async (p, req, reply) => {
    if (requireSignIn(req, reply)) return;
    const conn = await remotes.getConnection(remoteUserId(req), p.id);
    if (!conn) return reply.code(400).send({ error: await remotes.notConnected(remoteUserId(req), p, `${p.label} is not connected`) });
    const q = repoQuery(req.query?.q);
    try {
      if (!q) return await p.listRepos(conn);
      const found = new Map<string, remotes.RemoteRepo>();
      if (q.includes('/')) {
        // Not found or no access is an ordinary miss here; the search may still match.
        const exact = await p.getRepo(conn, q).catch(() => null);
        if (exact) found.set(exact.fullName, exact);
      }
      const needle = q.toLowerCase();
      const more = p.searchRepos
        ? await p.searchRepos(conn, q.split('/').pop() || q)
        : (await p.listRepos(conn)).filter((r) => r.fullName.toLowerCase().includes(needle));
      for (const r of more) if (!found.has(r.fullName)) found.set(r.fullName, r);
      return [...found.values()];
    } catch (err: any) { return upstreamError(reply, err, p.label); }
  });

  /** The instance an import talks to, as its host name; the label when that is unknown. */
  const importHost = (p: Provider, conn: remotes.RemoteConnection) => {
    try { return new URL(p.instanceOrigin(conn)).host; } catch { return p.label; }
  };

  // Import a repository as a new project (the primary create-project flow).
  // With `token` in the body the repository is cloned with that token instead
  // of the account's connection, and the token stays with the new project
  // only: a repository of another account, or a token scoped to one repository.
  providerRoute('post', 'import', async (p, req, reply) => {
    if (auth.AUTH_ENABLED && !reqUser(req)) return reply.code(401).send({ error: 'Sign in required' });
    const ownToken = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    let conn: remotes.RemoteConnection | null;
    if (ownToken) {
      let baseUrl: string | undefined;
      if (req.body?.baseUrl) {
        if (!p.normalizeBaseUrl) return reply.code(400).send({ error: `${p.label} has no configurable URL` });
        try { baseUrl = p.normalizeBaseUrl(String(req.body.baseUrl)); }
        catch (err: any) { return reply.code(400).send({ error: err.message }); }
      }
      if (p.baseUrlRequired && !baseUrl) baseUrl = p.defaultInstanceUrl?.();
      if (p.baseUrlRequired && !baseUrl) return reply.code(400).send({ error: `The ${p.label} instance URL is required${p.baseUrlExample ? `, ${p.baseUrlExample} for example` : ''}` });
      conn = { token: ownToken, login: '', ...(baseUrl ? { baseUrl } : {}) };
      try { const me = await p.whoami(conn); conn.login = me.login; conn.name = me.name; }
      catch (err) {
        if (err instanceof remotes.BlockedHostError) return reply.code(400).send({ error: err.message });
        if (noAnswer(err)) return reply.code(502).send({ error: `Could not reach ${baseUrl ? importHost(p, conn) : p.label} just now. Try again in a moment.`, code: 'unreachable' });
        return reply.code(400).send({ error: `That token was rejected by ${p.label}. Check it has ${p.tokenScopeHint}${baseUrl ? ` and that ${baseUrl} is the right instance` : ''}.` });
      }
    } else {
      conn = await remotes.getConnection(remoteUserId(req), p.id);
      if (!conn) return reply.code(400).send({ error: await remotes.notConnected(remoteUserId(req), p, `Connect ${p.label} first`) });
    }
    const fullName = (ownToken ? repoQuery(req.body?.fullName) : String(req.body?.fullName || '').trim()).replace(/^\/+|\/+$/g, '');
    if (!fullName.includes('/') || fullName.includes('..')) return reply.code(400).send({ error: p.pathHint });
    let info: remotes.RemoteRepo;
    try { info = await p.getRepo(conn, fullName); }
    catch (err: any) {
      const known = explainRepoReadFailure(err, { label: p.label, host: conn.baseUrl ? importHost(p, conn) : undefined, fullName });
      if (known) return reply.code(known.status).send({ error: known.error, code: known.code, ...(known.code === 'token-invalid' ? { reason: 'token-invalid' } : {}) });
      return reply.code(400).send({ error: `Repository not found or no access: ${err.message}` });
    }
    try { remotes.checkCloneUrl(p, conn, info.cloneUrl); }
    catch (err: any) { return reply.code(502).send({ error: err.message }); }
    if (await storageFull(reply, reqUser(req)?.id, reqUser(req), 0, 'import')) return;
    const id = newId();
    try {
      const { remoteBranch, bytes } = await cloneWithinLimits(id, p.tokenUrl(info.cloneUrl, conn.token, conn.login));
      // Its size is known only now; the project has no metadata yet, so it is not counted in the owner's usage.
      if (await storageFull(reply, reqUser(req)?.id, reqUser(req), bytes, 'import')) {
        fs.rmSync(store.repoDir(id), { recursive: true, force: true });
        return;
      }
      const rootFile = detectRoot(id, 'main');
      const meta: store.ProjectMeta = {
        ...store.newProjectMeta({ id, name: info.name, rootFile, engine: detectBranchEngine(id, 'main', rootFile) }, reqUser(req)?.id),
        remote: { provider: p.id, fullName: info.fullName, owner: info.owner, repo: info.name, remoteBranch, cloneUrl: info.cloneUrl, ...(conn.baseUrl ? { baseUrl: conn.baseUrl } : {}), connectedBy: remoteUserId(req) },
      };
      await store.writeMeta(meta);
      if (ownToken) await remotes.setProjectConnection(id, p.id, conn);
      noteEdit(meta.id, 'main', editorOf(reqUser(req)));
      return publicMeta(meta, reqUser(req));
    } catch (err: any) {
      fs.rmSync(store.repoDir(id), { recursive: true, force: true });
      if (err instanceof ImportTooLargeError) return reply.code(413).send({ error: `${info.fullName} is too large to import: ${err.message}.`, code: 'too-large' });
      if (err instanceof ImportTimeoutError) return reply.code(504).send({ error: `Importing ${info.fullName} stopped: ${err.message}. Try again later.`, code: 'timeout' });
      if (err instanceof gitops.EmptyRepositoryError) return reply.code(400).send({ error: `${info.fullName} has no commits yet. Push a first commit to it on ${p.label}, then import it again.`, code: 'empty-repository' });
      const known = explainGitFailure(String(err?.message || err), { label: p.label, host: conn.baseUrl ? importHost(p, conn) : undefined, fullName: info.fullName, branch: info.defaultBranch, op: 'clone' });
      if (known) return reply.code(known.status).send({ error: known.error, code: known.code });
      return reply.code(400).send({ error: `Import failed: ${err.message}` });
    }
  });

  // ---------- per-project remote sync (provider from the stored link) ----------
  // Syncing pushes the project into the OWNER's repo and can pull remote state
  // over everyone's work, so every remote operation is members-only: link mode
  // grants editing, not control of where the project is mirrored.
  type Linked = remotesync.Linked;
  const linkedRemote = async (req: any, reply: any, action = 'sync this project'): Promise<Linked | null> => {
    const meta = await requireMember(req, reply, action);
    if (!meta) return null;
    const l = await remotesync.linkedRemote(meta, remoteUserId(req));
    if (remotesync.isLinked(l)) return l;
    reply.code(400).send({ error: l.error, ...(l.code && l.code !== 'not-linked' ? { code: l.code } : {}) });
    return null;
  };
  const tokenOwnerPhrase = remotesync.tokenOwnerPhrase;
  const syncFailed = async (reply: any, l: Linked, err: any, fallback: () => unknown) => {
    if (!(await remotes.tokenRefused(l.provider, l.conn, err))) return fallback();
    const fix = l.source === 'service' ? 'Ask your administrator to replace it.'
      : l.source === 'project' ? 'Replace it to keep syncing.'
      : l.source === 'linker' ? `Connect your own ${l.provider.label} account to keep syncing.`
      : 'Reconnect to keep syncing.';
    return reply.code(401).send({ error: `${l.provider.label} rejected ${tokenOwnerPhrase(l)}. ${fix}`, reason: 'token-invalid', code: 'token-invalid', source: l.source });
  };
  const gitContext = (l: Linked, op: 'push' | 'fetch', branch = l.remoteBranch) => {
    const at = l.provider.selfHosted ? remotes.linkInstance(l.link) : null;
    let host: string | undefined;
    try { host = at ? new URL(at).host : undefined; } catch { /* the label alone */ }
    return { label: l.provider.label, host, fullName: l.link.fullName, branch, op };
  };
  /** A failed git operation of a linked project: a refused token, else a
   *  known failure as a sentence with its code, else `fallback`. */
  const gitFailed = (reply: any, l: Linked, err: any, op: 'push' | 'fetch', fallback: () => unknown, branch?: string, extra: Record<string, unknown> = {}) =>
    syncFailed(reply, l, err, () => {
      const known = explainGitFailure(String(err?.message || err), gitContext(l, op, branch));
      return known ? reply.code(known.status).send({ error: known.error, code: known.code, ...(known.detail ? { detail: known.detail } : {}), ...(known.hook ? { hook: true } : {}), ...extra }) : fallback();
    });
  const projectRoute = (method: 'get' | 'post', tail: string, handler: (req: any, reply: any) => Promise<unknown>, legacyTail = tail) => {
    app[method](`/api/projects/:id/remote/${tail}`, handler);
    app[method](`/api/projects/:id/github/${legacyTail}`, handler);
  };
  /** What a reset to the remote saves main as first, by the server's date. */
  const keepName = () => {
    const d = new Date();
    return `my-version-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  /** Response shape of a link: `remote`, plus `github` for web bundles from before GitLab. */
  const linkBody = (link: store.RemoteLink) => ({ remote: link, ...(link.provider === 'github' ? { github: link } : {}) });

  // Publish a locally-created project to a fresh repository. This is the only
  // way an unlinked project gains an off-server copy, so the editor nudges
  // toward it. Creates the repo under the connected account (or the given
  // namespace), commits the current state, pushes main, and stores the link
  // (same shape as an import).
  projectRoute('post', 'link', async (req, reply) => {
    const meta = await store.readMeta(req.params.id);
    if (auth.AUTH_ENABLED && !isOwner(meta, reqUser(req))) return reply.code(403).send({ error: 'Only the owner can publish this project' });
    if (store.remoteLink(meta)) return reply.code(400).send({ error: 'This project is already linked to a remote repository' });
    if (!req.body?.provider && !req.url.includes('/github/') && meta.remotePending) {
      // Retry of a provisioning that failed at create time: same namespace, service token.
      const r = await provisionProject(meta, { userId: remoteUserId(req), namespace: meta.remotePending.namespace });
      if (!r.ok) return reply.code(502).send({ error: r.error, remotePending: meta.remotePending });
      return { ok: true, ...linkBody(r.link) };
    }
    const providerId = req.body?.provider ?? (req.url.includes('/github/') ? 'github' : undefined);
    const p = remotes.getProvider(providerId);
    if (!p) return reply.code(400).send({ error: 'Choose a remote provider' });
    const conn = await remotes.getConnection(remoteUserId(req), p.id);
    if (!conn) return reply.code(400).send({ error: `Connect ${p.label} first` });
    const name = String(req.body?.name || meta.name).trim()
      .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
    if (!name) return reply.code(400).send({ error: 'Repository name required' });
    const namespace = typeof req.body?.namespace === 'string' && req.body.namespace.trim() ? req.body.namespace.trim() : undefined;
    let info: remotes.RemoteRepo;
    try { info = await p.createRepo(conn, name, { private: req.body?.private !== false, namespace }); }
    catch (err: any) {
      const known = explainCreateRepoFailure(err, { label: p.label, owner: namespace ?? conn.login, ownerChosen: !!namespace, name, scopeHint: p.tokenScopeHint });
      if (known) return reply.code(known.status).send({ error: known.error, code: known.code });
      return reply.code(400).send({ error: `Could not create the repository: ${err.message}` });
    }
    try { remotes.checkCloneUrl(p, conn, info.cloneUrl); }
    catch (err: any) { return reply.code(502).send({ error: err.message }); }
    flushBranchDocs(req.params.id, 'main');
    await gitops.autoCommit(req.params.id, 'main', `aldine: publish to ${p.label}`, reqAuthor(req)).catch(() => {});
    const link: store.RemoteLink = { provider: p.id, fullName: info.fullName, owner: info.owner, repo: info.name, remoteBranch: 'main', cloneUrl: info.cloneUrl, ...(conn.baseUrl ? { baseUrl: conn.baseUrl } : {}), connectedBy: remoteUserId(req) };
    let linked = false;
    await store.updateMeta(meta.id, (m) => {
      if (store.remoteLink(m)) { linked = true; return null; }
      store.setRemoteLink(m, link);
      return m;
    });
    if (linked) return reply.code(400).send({ error: `This project was linked to a remote repository meanwhile. ${info.fullName} was created but is not used.` });
    try { await gitops.pushToRemote(req.params.id, 'main', p.tokenUrl(info.cloneUrl, conn.token, conn.login)); }
    catch (err: any) {
      // repo exists and the link is stored — the user can retry the push from the sync UI
      const why = explainGitFailure(String(err?.message || err), { label: p.label, fullName: info.fullName, branch: 'main', op: 'push' })?.error ?? `${err.message}.`;
      return reply.code(502).send({ error: `Repository created but the first push failed: ${why} Use Push to retry.`, code: 'linked-push-failed', ...linkBody(link) });
    }
    return { ok: true, ...linkBody(link) };
  });

  // `autopushPaused`: why the last server-side pushes failed, until one lands.
  // `autopull`: with it on, what it last brought in and why it is not bringing more.
  // `autopullClosed`: this server also looks while nobody has the project open.
  projectRoute('get', 'status', async (req, reply) => {
    const l = await linkedRemote(req, reply); if (!l) return;
    const autopushPaused = l.meta.autopush === true ? l.meta.autopushFailure ?? null : null;
    const { sharedMs, ...autopull } = l.meta.autopull === true ? autopullStatus(req.params.id) : { sharedMs: 0, pulled: null, paused: null };
    try {
      const counts = await gitops.remoteStatus(req.params.id, l.remoteBranch, l.url, { sharedMs });
      return { linked: true, ...l.link, ...counts, autopushPaused, autopullClosed: closedMs() > 0, ...(l.meta.autopull === true ? { autopull } : {}) };
    }
    catch (err: any) { return gitFailed(reply, l, err, 'fetch', () => reply.code(502).send({ error: plainFailure(err, `${l.provider.label} gave an answer this server does not understand. Try again in a moment.`) })); }
  });

  projectRoute('post', 'push', async (req, reply) => {
    const l = await linkedRemote(req, reply); if (!l) return;
    flushBranchDocs(req.params.id, 'main'); // capture unsaved editor content before committing
    const message = cleanCommitMessage(req.body?.message, 'Update from Aldine');
    const commit = await gitops.autoCommit(req.params.id, 'main', message, reqAuthor(req)).catch((err) => { unlessShutError(err); return { committed: false, hash: undefined as string | undefined }; });
    // HEAD is the commit hash we just made (when we committed), else look it up.
    const head = commit.committed ? commit.hash ?? null : await gitops.headCommit(req.params.id).catch(() => null);
    // Auto-sync (client sends auto:true, fires ~every 20s) skips the full git-push
    // round-trip when nothing was committed and HEAD is unchanged since our last
    // successful push. A MANUAL push always pushes — so a user pushing to restore
    // content after a remote-side rollback isn't wrongly skipped. In-memory,
    // single-node (see docs/SCALING); defaults to pushing whenever unsure.
    if (req.body?.auto && !commit.committed && head && lastPushedHead.get(req.params.id) === head) {
      return { ok: true, skipped: true };
    }
    try {
      await gitops.pushToRemote(req.params.id, l.remoteBranch, l.url);
      if (head) lastPushedHead.set(req.params.id, head);
      return { ok: true };
    } catch (err: any) { return gitFailed(reply, l, err, 'push', () => reply.code(400).send({ error: plainFailure(err, `${l.provider.label} did not take the push. Your commits are safe here; try again in a moment.`) })); }
  });

  projectRoute('post', 'pull', async (req, reply) => {
    const l = await linkedRemote(req, reply); if (!l) return;
    if (await storageFull(reply, l.meta.ownerId, reqUser(req), 0, 'pull')) return;
    try {
      gitops.forgetRemoteStatus(req.params.id);
      const result = await pullIntoEditors(req.params.id, {
        remoteBranch: l.remoteBranch,
        url: l.url,
        commit: { message: cleanCommitMessage(String(req.body?.checkpoint ?? ''), 'Local changes before pull'), author: reqAuthor(req) },
      });
      // `keepAs`: the branch "Keep both" would save main as, for the dialog to name.
      if (result.kind === 'conflict') return reply.code(409).send({ error: 'Merge conflict', conflicts: result.conflicts, keepAs: await gitops.freeBranchName(req.params.id, keepName()).catch(() => null) });
      if (result.kind === 'uncommitted') return reply.code(400).send({ error: `${l.provider.label} has ${result.files.join(', ')}, which this project has as a file git ignores. Rename or delete it here, then pull.` });
      if (result.kind === 'pulled') {
        noteEdit(req.params.id, 'main', editorOf(reqUser(req)));
        if (result.merged && l.meta.autopull === true) scheduleAutopush(req.params.id);
      }
      resetAutopull(req.params.id);
      return { ok: true };
    } catch (err: any) { return gitFailed(reply, l, err, 'fetch', () => reply.code(400).send({ error: plainFailure(err, `The new commits on ${l.provider.label} could not be brought in, so nothing changed. Try again in a moment.`) })); }
  });

  // A push a host hook refused stays refused while any unpushed commit holds
  // the refused file, deleted since or not: this folds those commits into one
  // with the files as they are now, keeps the old history on a branch only
  // this server has (my-version-<date>), and pushes. The files do not change.
  // Everyone's commits on main become one, like a reset to the remote: the owner's call.
  projectRoute('post', 'combine-unpushed', async (req, reply) => {
    if (!(await requireOwner(req, reply, 'combine the commits not yet pushed'))) return;
    const l = await linkedRemote(req, reply); if (!l) return;
    flushBranchDocs(req.params.id, 'main');
    await gitops.autoCommit(req.params.id, 'main', 'Local changes before combining', reqAuthor(req)).catch(unlessShutError);
    const message = cleanCommitMessage(req.body?.message, 'Update from Aldine');
    const moveMark = await keepMark(req.params.id, looker(req));
    let r: Awaited<ReturnType<typeof gitops.combineUnpushed>>;
    try { r = await gitops.combineUnpushed(req.params.id, l.remoteBranch, l.url, keepName(), message, reqAuthor(req)); }
    catch (err: any) { return gitFailed(reply, l, err, 'fetch', () => reply.code(400).send({ error: plainFailure(err, 'The commits could not be combined, so nothing changed. Try again in a moment.') })); }
    if (r.diverged) return reply.code(409).send({ error: `${l.provider.label} has newer commits on ${l.remoteBranch}. Pull first, then combine.`, code: 'pull-first' });
    if (r.kept) { markTreeChanged(req.params.id, r.kept); await moveMark('same files'); signalCommitted(req.params.id, 'main'); }
    const done = { combined: r.combined, kept: r.kept, forked: r.forked };
    if (!r.hash) return { ok: true, ...done, pushed: false }; // nothing left that the host lacks
    try {
      await gitops.pushToRemote(req.params.id, l.remoteBranch, l.url);
      lastPushedHead.set(req.params.id, r.hash);
      return { ok: true, ...done, pushed: true };
    } catch (err: any) { return gitFailed(reply, l, err, 'push', () => reply.code(400).send({ error: plainFailure(err, `${l.provider.label} did not take the push. Your commits are safe here; try again in a moment.`), ...done }), undefined, done); }
  });

  // Conflict escape hatch: main takes the remote version. Everyone's work the
  // host lacks is kept first, on a branch `kept` that only this server has
  // (my-version-<date>), but main changes for everyone: the owner's call alone.
  projectRoute('post', 'reset-to-remote', async (req, reply) => {
    if (!(await requireOwner(req, reply, 'discard local changes'))) return;
    const l = await linkedRemote(req, reply); if (!l) return;
    try {
      const moveMark = await keepMark(req.params.id, looker(req));
      const { changed, kept } = await resetEditorsToRemote(req.params.id, {
        remoteBranch: l.remoteBranch, url: l.url, keepAs: keepName(), message: `Local changes before taking ${l.provider.label}'s version`, author: reqAuthor(req),
      });
      if (kept) markTreeChanged(req.params.id, kept);
      await moveMark('other files');
      signalCommitted(req.params.id, 'main');
      resetAutopull(req.params.id);
      if (changed) noteEdit(req.params.id, 'main', editorOf(reqUser(req)));
      return { ok: true, kept };
    } catch (err: any) { return gitFailed(reply, l, err, 'fetch', () => reply.code(400).send({ error: plainFailure(err, `${l.provider.label}'s version could not be brought in, so nothing changed. Try again in a moment.`) })); }
  });

  // ---------- remote branches + change requests ----------
  projectRoute('get', 'branches', async (req, reply) => {
    const l = await linkedRemote(req, reply); if (!l) return;
    try {
      const [branches, repo] = await Promise.all([
        l.provider.listBranches(l.conn, l.link.fullName),
        l.provider.getRepo(l.conn, l.link.fullName),
      ]);
      return { branches, current: l.remoteBranch, default: repo.defaultBranch };
    } catch (err: any) { return syncFailed(reply, l, err, () => upstreamError(reply, err, l.provider.label)); }
  });

  /** Store which remote branch the link tracks, on the link as it is now. */
  const trackBranch = (l: Linked, remoteBranch: string) => store.updateMeta(l.meta.id, (m) => {
    const now = store.remoteLink(m);
    if (now?.fullName !== l.link.fullName) throw new Error('the project is not linked to this repository any more');
    store.setRemoteLink(m, { ...now, remoteBranch });
    return m;
  });

  // Switch which remote branch this project tracks. Saves current work (commit +
  // push) first, then checks out the target branch.
  projectRoute('post', 'switch-branch', async (req, reply) => {
    // Persists the link's remoteBranch — repoints the project for everyone.
    if (!(await requireOwner(req, reply, 'change the tracked remote branch'))) return;
    const l = await linkedRemote(req, reply); if (!l) return;
    const target = String(req.body?.branch || '').trim();
    if (!target) return reply.code(400).send({ error: 'branch required' });
    if (target === l.remoteBranch) return { ok: true };
    flushBranchDocs(req.params.id, 'main');
    try {
      // The hard reset below drops uncommitted edits and every commit of main
      // the host lacks, so a save that does not land stops the switch, unless
      // main has nothing the host lacks.
      try { await gitops.autoCommit(req.params.id, 'main', cleanCommitMessage(String(req.body?.checkpoint ?? ''), 'Save before switching branch'), reqAuthor(req)); }
      catch { return reply.code(409).send({ error: 'Could not save the latest edits before switching, so nothing changed. Try again in a moment.', code: 'save-failed' }); }
      const pushed = await gitops.branchHead(req.params.id, 'main');
      try { await gitops.pushToRemote(req.params.id, l.remoteBranch, l.url); }
      catch (err: any) {
        gitops.forgetRemoteStatus(req.params.id);
        const s = await gitops.remoteStatus(req.params.id, l.remoteBranch, l.url).catch(() => null);
        if (!s || s.ahead > 0) {
          return syncFailed(reply, l, err, () => reply.code(409).send(s?.behind
            ? { error: `${l.provider.label} has newer commits on ${l.remoteBranch}. Pull first, then switch.`, code: 'pull-first' }
            : { error: `Could not push to ${l.provider.label} before switching, so nothing changed: ${explainGitFailure(String(err?.message || err), gitContext(l, 'push'))?.error ?? plainFailure(err, 'try again in a moment.')}`, code: 'push-failed' }));
        }
      }
      const moveMark = await keepMark(req.params.id, looker(req));
      const { changed, late } = await switchEditorsTo(req.params.id, {
        from: l.remoteBranch, to: target, url: l.url, pushed, keepAs: keepName(),
        message: cleanCommitMessage(String(req.body?.checkpoint ?? ''), 'Save before switching branch'), author: reqAuthor(req),
        record: async () => { await trackBranch(l, target); },
      });
      await moveMark('other files');
      signalCommitted(req.params.id, 'main');
      resetAutopull(req.params.id);
      if (changed) noteEdit(req.params.id, 'main', editorOf(reqUser(req)));
      return { ok: true, branch: target, late };
    } catch (err: any) { return gitFailed(reply, l, err, 'fetch', () => reply.code(400).send({ error: plainFailure(err, `The branch could not be switched, so nothing changed. Try again in a moment.`) }), target); }
  });

  /** How the push of what was typed during a switch went (`late` of its answer). */
  projectRoute('get', 'late-push', async (req, reply) => {
    const branch = String(req.query?.branch ?? '');
    if (!BRANCH_RE.test(branch)) return reply.code(400).send({ error: 'branch required' });
    return { state: await latePush(req.params.id, branch) };
  });

  // Create a new remote branch from the current content and switch to it.
  projectRoute('post', 'create-branch', async (req, reply) => {
    // Repoints the link's remoteBranch like switch-branch, so the same rule.
    if (!(await requireOwner(req, reply, 'start a branch on the git host'))) return;
    const l = await linkedRemote(req, reply); if (!l) return;
    const name = String(req.body?.name || '').trim();
    const invalid = invalidBranchName(name);
    if (invalid) return reply.code(400).send({ error: invalid });
    // Use the same BRANCH_RE gitops enforces on push/pull, so a name the UI
    // accepts can't later be rejected by git after a stray commit is written.
    if (!BRANCH_RE.test(name) || name.includes('..')) return reply.code(400).send({ error: 'Invalid branch name' });
    flushBranchDocs(req.params.id, 'main');
    try {
      await gitops.autoCommit(req.params.id, 'main', cleanCommitMessage(String(req.body?.checkpoint ?? ''), `Start branch ${name}`), reqAuthor(req)).catch(unlessShutError);
      await gitops.pushToRemote(req.params.id, name, l.url); // push creates the remote branch
      await trackBranch(l, name);
      return { ok: true, branch: name };
    } catch (err: any) { return gitFailed(reply, l, err, 'push', () => reply.code(400).send({ error: plainFailure(err, `The branch could not be created on ${l.provider.label}. Try again in a moment.`) }), name); }
  });

  // Open a pull/merge request from the current branch into the repo's default branch.
  // A request already open for the branch is answered with its link (409
  // `change-request-open`, `url`, `number`), not as an error of the host.
  projectRoute('post', 'change-request', async (req, reply) => {
    const l = await linkedRemote(req, reply); if (!l) return;
    const noun = l.provider.changeRequestLabel;
    let base = '';
    try {
      flushBranchDocs(req.params.id, 'main'); // capture unsaved editor content before committing (parity with push/pull/switch/create)
      await gitops.autoCommit(req.params.id, 'main', cleanCommitMessage(String(req.body?.checkpoint ?? ''), `Update before ${noun}`), reqAuthor(req)).catch(unlessShutError);
      await gitops.pushToRemote(req.params.id, l.remoteBranch, l.url);
      const repo = await l.provider.getRepo(l.conn, l.link.fullName);
      base = repo.defaultBranch;
      if (l.remoteBranch === repo.defaultBranch) return reply.code(400).send({ error: `You're on the default branch (${repo.defaultBranch}). Create a branch first.` });
      const cr = await l.provider.createChangeRequest(l.conn, l.link.fullName, {
        title: String(req.body?.title || '').trim() || `Update ${l.remoteBranch}`,
        head: l.remoteBranch,
        base: repo.defaultBranch,
      });
      // The host's answer is opened in the browser: nothing but a web address.
      return { ...cr, url: webUrlOrEmpty(cr.url) };
    } catch (err: any) {
      const known = base ? explainChangeRequestFailure(err, { label: l.provider.label, noun, head: l.remoteBranch, base }) : null;
      if (known?.code === 'change-request-open') {
        const open = await l.provider.findChangeRequest(l.conn, l.link.fullName, { head: l.remoteBranch, base }).catch(() => null);
        return reply.code(known.status).send(open
          ? { error: `A ${noun} from ${l.remoteBranch} into ${base} is already open: #${open.number}.`, code: known.code, url: webUrlOrEmpty(open.url), number: open.number }
          : { error: known.error, code: known.code });
      }
      if (known) return reply.code(known.status).send({ error: known.error, code: known.code });
      return syncFailed(reply, l, err, () => {
        if (err instanceof remotes.RemoteApiError) return upstreamError(reply, err, l.provider.label);
        const pushed = explainGitFailure(String(err?.message || err), gitContext(l, 'push'));
        return pushed ? reply.code(pushed.status).send({ error: pushed.error, code: pushed.code }) : reply.code(400).send({ error: `Could not open the ${noun}: ${err.message}` });
      });
    }
  }, 'pr');

  // Server-side autopush is the owner's call: it decides what leaves the server and when.
  projectRoute('post', 'autopush', async (req, reply) => {
    if (!(await requireOwner(req, reply, 'change autopush'))) return;
    const meta = await store.readMeta(req.params.id);
    if (!store.remoteLink(meta)) return reply.code(400).send({ error: 'This project is not linked to a remote repository' });
    if (typeof req.body?.enabled !== 'boolean') return reply.code(400).send({ error: 'enabled must be true or false' });
    const autopush: boolean = req.body.enabled;
    await store.updateMeta(meta.id, ({ autopushFailure: _, ...m }) => ({ ...m, autopush }));
    if (autopush) scheduleAutopush(req.params.id); else cancelAutopush(req.params.id);
    return { ok: true, autopush };
  });

  // The owner's call as well: it decides what comes into everyone's editors.
  app.post<{ Params: { id: string }; Body: { enabled?: unknown } }>('/api/projects/:id/remote/autopull', async (req, reply) => {
    const meta = await requireOwner(req, reply, 'change autopull'); if (!meta) return;
    if (!store.remoteLink(meta)) return reply.code(400).send({ error: 'This project is not linked to a remote repository' });
    if (typeof req.body?.enabled !== 'boolean') return reply.code(400).send({ error: 'enabled must be true or false' });
    const autopull: boolean = req.body.enabled;
    await store.updateMeta(meta.id, (m) => ({ ...m, autopull }));
    resetAutopull(req.params.id);
    return { ok: true, autopull };
  });

  // ---------- the token a linked project syncs with ----------
  // The owner may store a token on the project itself: one scoped to this
  // repository, or one of an account other than their own. The ladder tries it
  // before anyone's account connection. Members learn whose token syncs, never
  // the token.
  app.get<{ Params: { id: string } }>('/api/projects/:id/remote/access', async (req, reply) => {
    const meta = await requireMember(req, reply, 'see how this project syncs'); if (!meta) return;
    const link = store.remoteLink(meta);
    if (!link) return reply.code(400).send({ error: 'This project is not linked to a remote repository' });
    const resolved = await remotes.resolveConnectionSource(await remotesync.lendingLink(meta, link), remoteUserId(req), { allowService: true, projectId: meta.id });
    const project = await remotes.getProjectConnection(meta.id, link.provider);
    return {
      provider: link.provider,
      source: resolved?.source ?? null,
      login: resolved?.conn.login ?? null,
      projectToken: project ? { login: project.login } : null,
    };
  });

  app.post<{ Params: { id: string }; Body: { token?: string } }>('/api/projects/:id/remote/access/token', async (req, reply) => {
    const meta = await requireOwner(req, reply, "change the token this project syncs with"); if (!meta) return;
    const link = store.remoteLink(meta);
    if (!link) return reply.code(400).send({ error: 'This project is not linked to a remote repository' });
    const p = remotes.getProvider(link.provider);
    if (!p) return reply.code(400).send({ error: `This project is linked to ${link.provider}, which is disabled on this server` });
    const token = String(req.body?.token || '').trim();
    if (!token) return reply.code(400).send({ error: `A ${p.label} token is required` });
    // The link's instance, so the token is checked where the repository lives.
    const conn: remotes.RemoteConnection = { token, login: '', ...(link.baseUrl ? { baseUrl: link.baseUrl } : {}) };
    try { const me = await p.whoami(conn); conn.login = me.login; conn.name = me.name; }
    catch { return reply.code(400).send({ error: `That token was rejected by ${p.label}. Check it has ${p.tokenScopeHint}.` }); }
    try { await p.getRepo(conn, link.fullName); }
    catch { return reply.code(400).send({ error: `That token belongs to ${conn.login}, who cannot see ${link.fullName}. Give it access to that repository.` }); }
    await remotes.setProjectConnection(meta.id, p.id, conn);
    resetAutopull(meta.id);
    return { ok: true, login: conn.login };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/remote/access/token/remove', async (req, reply) => {
    const meta = await requireOwner(req, reply, "change the token this project syncs with"); if (!meta) return;
    await remotes.clearProjectConnections(meta.id);
    resetAutopull(meta.id);
    return { ok: true };
  });

  // Account connections, for the account dialog's list of git hosts.
  app.get('/api/remotes/connections', async (req, reply) => {
    if (requireSignIn(req, reply)) return;
    const out = [];
    for (const p of remotes.providers()) {
      const conn = await remotes.getConnection(remoteUserId(req), p.id);
      const lost = conn ? null : await remotes.unreadableConnection(remoteUserId(req), p.id);
      const c = conn ?? lost;
      if (c) out.push({ provider: p.id, login: c.login, ...(c.baseUrl ? { baseUrl: c.baseUrl } : {}), ...(lost ? { unreadable: true } : {}) });
    }
    return out;
  });

  // ---------- GitLab group provisioning (GITLAB_TOKEN + GITLAB_DEFAULT_GROUP) ----------
  // Namespaces come from the service account and are limited to the root
  // group's subtree; nothing here lists what a user's own token could see.
  app.get('/api/remotes/gitlab/namespaces', async (req, reply) => {
    if (!provisioningEnabled()) return reply.code(404).send({ error: 'GitLab provisioning is not configured' });
    if (requireSignIn(req, reply)) return;
    try {
      const groups = await gitlab.listDescendantGroups(remotes.serviceConnection()!, rootGroup());
      return { root: rootGroup(), namespaces: groups.map((g) => ({ fullPath: g.fullPath, name: g.name })) };
    } catch (err: any) { return reply.code(502).send({ error: err.message }); }
  });

  app.post<{ Body: { parentPath?: string; name?: string } }>('/api/remotes/gitlab/subgroups', async (req, reply) => {
    if (!provisioningEnabled()) return reply.code(404).send({ error: 'GitLab provisioning is not configured' });
    if (requireSignIn(req, reply)) return;
    const parent = String(req.body?.parentPath || rootGroup()).trim().replace(/^\/+|\/+$/g, '');
    const name = String(req.body?.name || '').trim();
    if (!name) return reply.code(400).send({ error: 'Group name required' });
    if (!withinRoot(parent, rootGroup())) return reply.code(400).send({ error: `"${parent}" is outside the configured group "${rootGroup()}"` });
    try {
      const g = await gitlab.createSubgroup(remotes.serviceConnection()!, parent, name);
      return { fullPath: g.fullPath, name: g.name };
    } catch (err: any) { return reply.code(400).send({ error: `Could not create the group: ${err.message}` }); }
  });

  // ---------- AI error fix ----------
  app.get('/api/ai/status', async () => ({ configured: aiConfigured(), model: aiModel(), autoFix: aiAutoFix() }));

  app.post<{ Params: { id: string }; Body: { branch?: string; errors?: Array<{ type: string; line: number | null; message: string; file?: string }>; log?: string; rootFile?: string } }>(
    '/api/projects/:id/ai/fix', async (req, reply) => {
      if (!aiConfigured()) return reply.code(400).send({ error: 'AI is not configured. Set an ANTHROPIC_API_KEY or OPENROUTER_API_KEY on the server to enable it.' });
      if (!(await aiLimiter.take(clientKey(req, reqUser(req)?.id)))) return reply.code(429).send({ error: 'AI rate limit reached — please slow down' });
      const { branch = 'main', errors = [], log = '' } = req.body || {};
      const meta = await store.readMeta(req.params.id);
      const files = await betweenRewrites(req.params.id, () => {
        flushBranchDocs(req.params.id, branch);
        const files: Array<{ path: string; content: string }> = [];
        for (const f of store.listFiles(req.params.id, branch)) {
          if (f.type === 'file' && f.path.endsWith('.tex')) {
            try { files.push({ path: f.path, content: store.readFile(req.params.id, branch, f.path).toString('utf8') }); } catch { /* skip */ }
          }
        }
        return files;
      });
      try {
        const result = await diagnose({ rootFile: files.find((f) => f.path === req.body?.rootFile)?.path ?? meta.rootFile, files, errors, log });
        return { ok: true, ...result };
      } catch (err: any) {
        return reply.code(502).send({ error: `AI request failed: ${err.message}` });
      }
    });

  // ---------- runner (experimental preview, docs/RUNNER.md) ----------
  // D10: a listed person's own browser session, in a project they own or are
  // named in with edit rights; never a token, a guest or a share link.
  const runnerRefusal = async (req: any): Promise<{ code: number; error: string } | null> => {
    const user = reqUser(req);
    if (!runnerConfigured()) return { code: 404, error: 'The runner is not turned on for this instance' };
    if (req.headers.authorization !== undefined) return { code: 403, error: 'Runs start from the Run panel in Aldine, not with an access token' };
    if (user && !user.guest && user.emailPending) return { code: 403, error: 'Confirm your email address first; the runner is only for confirmed addresses.' };
    if (!user || !runnerAllowed(user)) return { code: 403, error: 'Your account may not use the runner. The administrator can add your address to ALDINE_RUNNER_USERS.' };
    const origin = req.headers.origin;
    if (typeof origin === 'string') {
      let host: string | null = null;
      try { host = new URL(origin).host; } catch { /* not a URL */ }
      if (host !== req.headers.host) return { code: 403, error: 'This request came from another site' };
    }
    let meta: store.ProjectMeta;
    try { meta = await store.readMeta(req.params.id); } catch { return { code: 404, error: 'Project not found' }; }
    if (!mayRunIn(meta, user)) return { code: 403, error: 'Only the project\'s owner and collaborators with edit rights may run commands in it' };
    return null;
  };

  app.post<{ Params: { id: string }; Body: { branch?: unknown; command?: unknown } }>('/api/projects/:id/runner/run', async (req, reply) => {
    if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return reply.code(415).send({ error: 'Send the run as JSON' });
    const refused = await runnerRefusal(req);
    if (refused) return reply.code(refused.code).send({ error: refused.error });
    const branch = typeof req.body?.branch === 'string' ? req.body.branch : 'main';
    if (!BRANCH_RE.test(branch) || branch.includes('..')) return reply.code(400).send({ error: 'invalid branch name' });
    if (isBranchClosed(req.params.id, branch)) return reply.code(409).send({ error: 'This branch is being deleted' });
    if (!(await gitops.branchHead(req.params.id, branch))) return reply.code(404).send({ error: `No branch named ${branch}` });
    const problem = commandProblem(req.body?.command);
    if (problem) return reply.code(400).send({ error: problem });
    const user = reqUser(req)!;
    // A run that cannot be queued costs no token: pressing Run again while one waits must not lock the person out.
    const busy = queueProblem(req.params.id);
    if (busy) return reply.code(409).send({ error: busy });
    if (!(await runnerLimiter.take(user.id))) return reply.code(429).send({ error: 'Too many runs in a row; wait a minute and try again' });
    const job = enqueue(req.params.id, branch, user, req.body!.command as string);
    if (typeof job === 'string') return reply.code(409).send({ error: job });
    return { job: jobView(job.id, user.id) };
  });

  // The panel opened after a reload, in another tab or later finds its run again.
  app.get<{ Params: { id: string } }>('/api/projects/:id/runner/jobs', async (req, reply) => {
    const refused = await runnerRefusal(req);
    if (refused) return reply.code(refused.code).send({ error: refused.error });
    reply.header('cache-control', 'no-store');
    return { job: lastJob(req.params.id, reqUser(req)!.id) };
  });

  app.post<{ Params: { id: string; job: string } }>('/api/projects/:id/runner/jobs/:job/stop', async (req, reply) => {
    if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) return reply.code(415).send({ error: 'Send the stop as JSON' });
    const refused = await runnerRefusal(req);
    if (refused) return reply.code(refused.code).send({ error: refused.error });
    const user = reqUser(req)!;
    const job = jobView(req.params.job, user.id);
    if (!job || job.projectId !== req.params.id) return reply.code(404).send({ error: 'This run is gone; the server may have restarted. Run it again.' });
    if (!stopJob(job.id, user.id)) return reply.code(409).send({ error: 'This run has already ended' });
    return { job: jobView(job.id, user.id) };
  });

  app.get<{ Params: { id: string; job: string } }>('/api/projects/:id/runner/jobs/:job', async (req, reply) => {
    const refused = await runnerRefusal(req);
    if (refused) return reply.code(refused.code).send({ error: refused.error });
    const job = jobView(req.params.job, reqUser(req)!.id);
    if (!job || job.projectId !== req.params.id) return reply.code(404).send({ error: 'This run is gone; the server may have restarted. Run it again.' });
    reply.header('cache-control', 'no-store');
    return { job };
  });

  // ---------- editor themes ----------
  app.get('/api/themes', async () => ({ themes: listThemes() }));

  // ---------- plugins ----------
  // The AI fix runs on the server's key: without one its tab would only say
  // so to people who cannot set it.
  app.get('/api/plugins', async () => listPlugins().map((p) => ((p.id === 'aifix' && !aiConfigured()) || (p.id === 'zotero' && outsideOff()) ? { ...p, enabled: false } : p)));

  app.get<{ Params: { pluginId: string; '*': string } }>('/plugins/:pluginId/*', async (req, reply) => {
    const abs = pluginAssetPath(req.params.pluginId, req.params['*']);
    if (!abs) return reply.code(404).send({ error: 'not found' });
    const ext = path.extname(abs);
    const type = ext === '.js' || ext === '.mjs' ? 'text/javascript'
      : ext === '.css' ? 'text/css'
      : ext === '.json' ? 'application/json'
      : 'application/octet-stream';
    return reply.type(type).send(fs.readFileSync(abs));
  });
}
