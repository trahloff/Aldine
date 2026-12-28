import type { FastifyInstance, FastifyRequest } from 'fastify';
import { db } from './db/index.js';
import type { Invitation, ProjectMeta, User } from './db/types.js';
import crypto from 'node:crypto';
import * as auth from './auth.js';
import * as email from './email.js';
import * as store from './store.js';
import * as gitops from './gitops.js';
import * as remotes from './remotes.js';
import * as zotero from './zotero.js';
import { config } from './config.js';
import { isMember, roleOf } from './authz.js';
import { closeUserConnections } from './collab.js';
import { publishProjectEvent } from './events.js';
import { trashProject } from './trash.js';
import { typesetsSettled } from './compile.js';
import { deprovisionProject } from './provision.js';
import { readAvatar } from './avatars.js';
import { loadPersonalRepos, personalView } from './templaterepos.js';
import { isOrcidId, normalizeEntry, recipientKeys } from './invites.js';
import { editableByAddress, isGuestId, linkActive, linksOf, normalizeMeta, rolesOf } from './sharelinks.js';
import { storageUsageFor } from './storage.js';
import { branchArchive } from './archive.js';
import { ZipStream } from './zipstream.js';
import { clientKey, exportGate, exportLimiter, loginLimiter } from './ratelimit.js';

/**
 * The account's own data and its end: everything an account takes with it
 * when it goes (removeAccount, for the administrator's Delete and the
 * person's own), the export a person downloads from Account settings, and
 * deleting one's own account there.
 */

// ---------- removing an account ----------

/** Collab sockets of the account, here and on every other node. */
export function endSockets(userId: string): void {
  closeUserConnections(userId);
  publishProjectEvent({ type: 'account-ended', userId });
}

/** Does this share-list entry name the account: one of its confirmed
 *  addresses or its ORCID iD? An invite to an address nobody confirmed is
 *  for whoever owns the address, and stays. */
function namesAccount(u: User, orcid: string | undefined, entry: string): boolean {
  return auth.addressesOf(u).includes(entry.toLowerCase()) || (!!orcid && entry.toUpperCase() === orcid.toUpperCase());
}

/** The account a share-list entry names, when it may take a project over: enabled, and the address confirmed. */
async function accountOf(entry: string): Promise<User | null> {
  if (!isOrcidId(entry)) {
    const u = await auth.findAccountByAddress(entry.toLowerCase());
    return u && !u.disabledAt && auth.addressesOf(u).includes(entry.toLowerCase()) ? u : null;
  }
  const subject = `orcid:${entry.toUpperCase()}`;
  const link = await db().findSignInLink(subject);
  const u = (await db().findUserBySubject(subject)) ?? (link ? await db().getUser(link.userId) : null);
  return u && !u.disabledAt ? u : null;
}

/**
 * Who a project goes on with when its owner's account is deleted: the first
 * person on the share list who can edit (the list is in the order people
 * joined), else the account that has been in longest through a share link
 * that still gives edit rights. Null when nobody but the owner can edit it.
 * The same rule stands in deploy/README.md, and the person deleting sees its
 * answer first.
 */
export async function successorOf(meta: ProjectMeta, not: ReadonlySet<string> = new Set()): Promise<User | null> {
  const free = (u: User | null) => (u && u.id !== meta.ownerId && !not.has(u.id) ? u : null);
  const roles = rolesOf(meta);
  for (const entry of meta.share?.collaborators ?? []) {
    if (roles[normalizeEntry(entry)]) continue; // "Can comment" and "Can view"
    const u = free(await accountOf(entry));
    if (u) return u;
  }
  const joined = linksOf(meta).filter((l) => l.role === 'edit' && linkActive(l)).flatMap((l) => l.members ?? [])
    .filter((m) => !isGuestId(m.id)).sort((a, b) => a.at.localeCompare(b.at));
  for (const m of joined) {
    const u = free(await db().getUser(m.id));
    if (u && !u.disabledAt) return u;
  }
  return null;
}

/** Can people edit the project by its address alone, and nobody takes it over?
 *  Its removal takes it from people Aldine cannot name, so the summaries say so. */
export async function lostByAddress(meta: ProjectMeta): Promise<boolean> {
  return !meta.deletedAt && editableByAddress(meta) && !(await successorOf(meta));
}

/** What handOn did with a project: `to` owns it now; `nobody` can take it over
 *  and it is in the trash, so nobody joins it any more; or it was `settled`
 *  by the removal of a co-author who left in the same moment. */
type HandedOn = { to: User } | 'nobody' | 'settled';

/** Hands the project of `ownerId` to its successor. Each step is taken only
 *  while the project still has the owner and the people it was decided for:
 *  someone may accept an invitation meanwhile, and a co-author whose own
 *  account ends in the same moment is passed over by both removals. */
async function handOn(id: string, ownerId: string): Promise<HandedOn> {
  const gone = new Set<string>();
  // The other removal may delete it between the read and the write.
  const missing = async (err: unknown) => { if (await db().readMeta(id)) throw err; return false; };
  for (let holder = ownerId; ;) {
    const stored = await db().readMeta(id);
    if (stored?.ownerId !== holder) return 'settled';
    const meta = normalizeMeta(stored);
    if (meta.deletedAt) return 'nobody';
    const unchanged = (m: ProjectMeta) => m.ownerId === holder && JSON.stringify(m.share) === JSON.stringify(meta.share);
    gone.add(holder);
    const next = await successorOf(meta, gone);
    if (!next) {
      let shut = false;
      await store.updateMeta(id, (m) => ((shut = unchanged(m)) ? { ...m, deletedAt: new Date().toISOString() } : null)).catch(missing);
      if (shut) return 'nobody';
      continue;
    }
    if (!(await transferProject(meta, next, unchanged).catch(missing))) continue;
    const still = await db().getUser(next.id);
    if (still && !still.disabledAt) return { to: still };
    holder = next.id;
  }
}

/** Withdraw the open ones: an invitation nobody may accept any more. */
async function withdrawOpen(invitations: Invitation[]): Promise<void> {
  const at = new Date().toISOString();
  for (const inv of invitations) if (inv.status === 'pending') await store.settleInvitation(inv.id, 'withdrawn', at);
}

/** Makes `to` the owner, unless `when` says no to the project as it is now. */
async function transferProject(meta: ProjectMeta, to: User, when: (m: ProjectMeta) => boolean = () => true): Promise<boolean> {
  const orcid = await auth.orcidFor(to);
  // The new owner invited nobody, and the token in Git access is the previous
  // owner's own. Both first, because a removal cut short is repeated only for
  // the projects the account still owns.
  await remotes.clearProjectConnections(meta.id);
  await withdrawOpen(await store.listProjectInvitations(meta.id));
  let done = false;
  await store.updateMeta(meta.id, (m) => {
    if (!(done = when(m))) return null;
    const share = m.share ?? { collaborators: [], links: [] };
    const roles = share.roles && Object.fromEntries(Object.entries(share.roles).filter(([k]) => !namesAccount(to, orcid, k)));
    const next: ProjectMeta = { ...m, ownerId: to.id, share: { ...share, collaborators: share.collaborators.filter((c) => !namesAccount(to, orcid, c)), ...(roles ? { roles } : {}) } };
    // The link carries the previous owner's Zotero key, and searching it reads
    // their whole personal library.
    delete next.zotero;
    return next;
  });
  return done;
}

/** Take the account off every project it was let into: share-list entries
 *  naming it (with their roles), the share links it came in through, and open
 *  invitations to it. Returns how many projects' sharing changed. */
async function removeFromShares(u: User): Promise<number> {
  let changed = 0;
  const orcid = await auth.orcidFor(u);
  const names = (entry: string) => namesAccount(u, orcid, entry);
  for (const meta of await store.listProjects()) {
    const share = meta.share;
    const named = !!share?.collaborators.some(names) || Object.keys(share?.roles ?? {}).some(names);
    const joined = linksOf(meta).some((l) => l.members?.some((m) => m.id === u.id));
    if (!share || (!named && !joined)) continue;
    await store.updateMeta(meta.id, (m) => {
      const s = m.share;
      if (!s) return null;
      const roles = s.roles && Object.fromEntries(Object.entries(s.roles).filter(([k]) => !names(k)));
      return {
        ...m,
        share: {
          ...s,
          collaborators: s.collaborators.filter((c) => !names(c)),
          ...(roles ? { roles } : {}),
          ...(s.links ? { links: s.links.map((l) => (l.members?.some((x) => x.id === u.id) ? { ...l, members: l.members.filter((x) => x.id !== u.id) } : l)) } : {}),
        },
      };
    }).catch(() => {}); // a project deleted meanwhile has no sharing left to change
    changed++;
  }
  // Answered ones too: they would go on naming the address.
  const keys = [...auth.addressesOf(u), ...recipientKeys({ email: null, orcid })];
  for (const inv of keys.length ? await store.listInvitationsTo(keys) : []) await store.deleteInvitation(inv.id);
  return changed;
}

/**
 * Drops answered and withdrawn invitations to an address or ORCID iD that no
 * account has: those of accounts deleted by a release that kept them, and of
 * addresses people took off their account. A withdrawn one stays until it
 * would have expired, so that its link says why it does not work.
 */
export async function sweepAnsweredInvitations(now = Date.now()): Promise<number> {
  let dropped = 0;
  const known = new Map<string, boolean>();
  for (const meta of await store.listProjects()) {
    for (const inv of await store.listProjectInvitations(meta.id)) {
      if (inv.status === 'pending' || (inv.status === 'withdrawn' && Date.parse(inv.expiresAt) > now)) continue;
      let has = known.get(inv.to);
      if (has === undefined) known.set(inv.to, has = await hasAccount(inv.to));
      if (has) continue;
      await store.deleteInvitation(inv.id);
      dropped++;
    }
  }
  return dropped;
}
async function hasAccount(to: string): Promise<boolean> {
  if (!isOrcidId(to)) return !!(await auth.findAccountByAddress(to));
  return !!(await db().findUserBySubject(`orcid:${to}`)) || !!(await db().findSignInLink(`orcid:${to}`));
}

/** What happens to the projects the account owns, the trashed ones included:
 *  another account takes them over, they go to the trash (purged on
 *  schedule), or they are deleted now with their history. */
export type ProjectFate = { transferTo: User } | 'trash' | 'delete';
/** `transferred`: to the account `fate` names, or to co-authors. */
export interface Removal { transferred: number; trashed: number; deleted: number; sharesRemoved: number }

/**
 * Remove an account and what exists only for it. Its credentials stop
 * working first, so nothing it holds acts while the rest runs; then its
 * projects meet `fate` (with `coauthors`, only those successorOf finds nobody
 * for, and the trashed ones), it comes off every project it was let into, and the
 * account row and its personal files go (auth.deleteAccount). Comments and
 * commits keep the name they were written under, and compile seconds stay
 * in the instance totals. Who may do this to which account is the caller's.
 */
export async function removeAccount(user: User, fate: ProjectFate, coauthors = false): Promise<Removal> {
  await auth.disableAccount(user.id, true);
  endSockets(user.id);
  const out: Removal = { transferred: 0, trashed: 0, deleted: 0, sharesRemoved: 0 };
  const handed = new Map<string, { to: User; projects: string[] }>();
  for (const meta of (await store.listProjects()).filter((m) => m.ownerId === user.id)) {
    if (typeof fate === 'object') {
      await transferProject(meta, fate.transferTo);
      out.transferred++;
      continue;
    }
    const next = coauthors && !meta.deletedAt ? await handOn(meta.id, user.id) : 'nobody';
    if (next === 'settled') continue;
    if (next !== 'nobody') {
      out.transferred++;
      const h = handed.get(next.to.id) ?? { to: next.to, projects: [] };
      h.projects.push(meta.name);
      handed.set(next.to.id, h);
      continue;
    }
    if (!meta.deletedAt) await trashProject(meta).catch(async (err) => { if (await db().readMeta(meta.id)) throw err; });
    else if (fate === 'delete') await deprovisionProject(meta).catch((err) => console.error(`[aldine] remote clean-up of ${meta.id} failed`, err?.message || err));
    if (fate === 'delete') {
      // The trash above refuses new typesets; one still running writes into
      // the directory being removed.
      await typesetsSettled(meta.id);
      try {
        await store.claimForPurge(meta.id);
        await store.deleteProject(meta.id);
      } catch (err: any) {
        // Claimed, so the next daily sweep purges what is left; the
        // account must still go, its owner can no longer sign in to retry.
        console.error(`[aldine] deleting project ${meta.id} of a deleted account failed, the trash sweep purges it`, err?.message || err);
      }
      out.deleted++;
    } else {
      if (!meta.deletedAt) out.trashed++;
      // Nobody is left to answer for them.
      await withdrawOpen(await store.listProjectInvitations(meta.id));
    }
  }
  out.sharesRemoved = await removeFromShares(user);
  // A Zotero key Aldine made for the account is Aldine's to delete; a pasted one is not.
  const zoteroKey = await zotero.savedKey(user.id).catch(() => null);
  if (zoteroKey?.oauth) await zotero.revokeKey(zoteroKey.apiKey);
  await auth.deleteAccount(user.id);
  if (email.emailConfigured() && config.publicUrl) {
    for (const { to, projects } of handed.values()) {
      if (!to.email || to.emailPending) continue;
      const address = to.email;
      storageUsageFor(to.id)
        .then((s) => email.sendMail(email.handedOnMail(address, user.name, projects, `${config.publicUrl}/`, s.limitBytes && s.usedBytes >= s.limitBytes ? s : undefined)))
        .catch((err) => console.error('[aldine] mail about projects handed on failed:', err?.message || err));
    }
  }
  return out;
}

// ---------- what deleting one's own account involves ----------

/** What the person deleting an account types to confirm it. */
export const deleteConfirmation = (u: { email: string | null; name: string }) => u.email ?? u.name;

/** Why this account may not delete itself, or null. */
export function selfDeleteRefusal(u: auth.PublicUser): string | null {
  if (auth.adminByAddress(u)) return `${u.email} is on ALDINE_ADMIN_EMAILS, so this account administers the server. Ask whoever runs it to remove the address from that list and restart, then delete the account here.`;
  return null;
}

/** People besides the owner a project is open to: share-list entries, open
 *  invitations and whoever came in through a share link. */
async function othersIn(meta: ProjectMeta, now = Date.now()): Promise<number> {
  const people = new Set<string>(meta.share?.collaborators.map((c) => c.toLowerCase()) ?? []);
  for (const inv of await store.listProjectInvitations(meta.id)) if (inv.status === 'pending' && Date.parse(inv.expiresAt) > now) people.add(inv.to.toLowerCase());
  for (const l of linksOf(meta)) for (const m of l.members ?? []) if (m.id !== meta.ownerId) people.add(`id:${m.id}`);
  return people.size;
}

export interface DeletionPreview {
  /** Typed to confirm. */
  confirm: string;
  /** Why the account cannot delete itself, or null. */
  refused: string | null;
  /** What confirming it is you takes now: nothing (a recent sign-in), the
   *  password, or signing in again. */
  reauth: 'none' | 'password' | 'sign-in';
  /** `goesTo`: the co-author who becomes the owner; null when the project is deleted.
   *  `byAddress`: it is deleted although anyone signed in who has its address can edit it (`others` cannot count them). */
  projects: Array<{ id: string; name: string; trashed: boolean; others: number; goesTo: { name: string } | null; byAddress: boolean }>;
  /** Names this outcome. Sent back with the deletion, which is refused when it is not the outcome any more. */
  plan: string;
}

/** What becomes of each project the account owns, and a digest of it. */
async function deletionPlan(userId: string): Promise<{ plan: string; projects: Array<{ meta: ProjectMeta; next: User | null }> }> {
  const owned = (await store.listProjects()).filter((m) => m.ownerId === userId);
  const projects = await Promise.all(owned.map(async (meta) => ({ meta, next: meta.deletedAt ? null : await successorOf(meta) })));
  const plan = crypto.createHash('sha256').update(JSON.stringify(projects.map((p) => [p.meta.id, !!p.meta.deletedAt, p.next?.id ?? null]).sort())).digest('hex').slice(0, 32);
  return { plan, projects };
}

export async function deletionPreview(u: auth.PublicUser, sid: string | undefined): Promise<DeletionPreview> {
  const user = await db().getUser(u.id);
  if (!user) throw new Error('User not found');
  const { plan, projects: planned } = await deletionPlan(u.id);
  const projects = await Promise.all(planned.map(async ({ meta: m, next }) => ({ id: m.id, name: m.name, trashed: !!m.deletedAt, others: await othersIn(m), goesTo: next ? { name: next.name } : null, byAddress: !next && await lostByAddress(m) })));
  const reauth = (await auth.sessionIsRecent(sid)) ? 'none' : auth.hasPassword(user) && !auth.SSO_ONLY ? 'password' : 'sign-in';
  return { confirm: deleteConfirmation(user), refused: selfDeleteRefusal(u), reauth, projects, plan };
}

// ---------- export ----------

/** A path segment from free text: no slashes, control or reserved characters. */
function segment(name: string, fallback: string): string {
  const s = name.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, '-').replace(/^[\s.-]+|[\s.]+$/g, '').slice(0, 80).replace(/[\ud800-\udbff]$/, '');
  return s || fallback;
}

/** Where a project's branches go in the export. */
const projectFolder = (m: ProjectMeta) => `projects/${segment(m.name, 'project')} (${m.id})`;

const AVATAR_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

/**
 * Write the account's export into `zip`: account.json, the profile picture,
 * and every branch of every project the account owns (trashed ones too), each
 * as the ZIP the Share dialog downloads. One branch is in memory at a time.
 * A branch that cannot be archived is named in account.json under
 * `incomplete`, which is written last for that reason.
 */
export async function writeExport(u: auth.PublicUser, zip: ZipStream, author?: gitops.CommitAuthor): Promise<void> {
  const user = await db().getUser(u.id);
  if (!user) throw new Error('User not found');
  const now = new Date();
  const metas = await store.listProjects();
  const opens = new Map((await db().listProjectOpens(u.id)).map((o) => [o.projectId, o]));
  const incomplete: Array<{ projectId: string; branch?: string; error: string }> = [];

  const owned = [];
  for (const meta of metas.filter((m) => m.ownerId === u.id)) {
    const folder = projectFolder(meta);
    let branches: string[] = [];
    try { branches = (await gitops.listBranches(meta.id)).map((b) => b.name).sort((a, b) => (a === 'main' ? -1 : b === 'main' ? 1 : a.localeCompare(b))); }
    catch (err: any) { incomplete.push({ projectId: meta.id, error: String(err?.message || err) }); }
    const files: Record<string, string> = {};
    for (const branch of branches) {
      if (zip.closed) return;
      try {
        const data = await branchArchive(meta, branch, author);
        const name = `${folder}/${branch}.zip`;
        await zip.add(name, data, now);
        files[branch] = name;
      } catch (err: any) {
        if (zip.closed) return;
        incomplete.push({ projectId: meta.id, branch, error: String(err?.message || err) });
      }
    }
    const roles = rolesOf(meta);
    const remote = store.remoteLink(meta);
    owned.push({
      id: meta.id,
      name: meta.name,
      createdAt: meta.createdAt,
      ...(meta.deletedAt ? { trashedAt: meta.deletedAt } : {}),
      rootFile: meta.rootFile,
      engine: meta.engine,
      branches: files,
      sharedWith: (meta.share?.collaborators ?? []).map((c) => ({ entry: c, role: roles[normalizeEntry(c)] ?? 'edit' })),
      shareLinks: linksOf(meta).map((l) => ({ label: l.label ?? null, role: l.role, createdAt: l.createdAt, expiresAt: l.expiresAt ?? null, revokedAt: l.revokedAt ?? null, guests: !!l.guests, joined: l.members?.length ?? 0 })),
      invitations: (await store.listProjectInvitations(meta.id)).map((i) => ({ to: i.to, status: i.status, createdAt: i.createdAt, expiresAt: i.expiresAt })),
      ...(remote ? { remote: { provider: remote.provider, repository: remote.fullName, ...(remote.baseUrl ? { host: remote.baseUrl } : {}) } } : {}),
      ...(meta.zotero ? { zotero: { library: meta.zotero.libraryName ?? meta.zotero.libraryPrefix, ...(meta.zotero.collectionName ? { collection: meta.zotero.collectionName } : {}), bibFile: meta.zotero.bibFile } } : {}),
    });
  }

  const shared = [];
  const reachable: ProjectMeta[] = metas.filter((m) => m.ownerId === u.id);
  for (const meta of metas) {
    if (meta.ownerId === u.id || meta.deletedAt) continue;
    const role = roleOf(meta, u);
    if (!role) continue;
    const named = isMember(meta, u);
    const viaLink = linksOf(meta).some((l) => l.members?.some((m) => m.id === u.id)) || opens.has(meta.id);
    if (!named && !viaLink) continue;
    reachable.push(meta);
    const owner = meta.ownerId ? await db().getUser(meta.ownerId) : null;
    shared.push({ id: meta.id, name: meta.name, role, via: named ? 'share list' : 'share link', owner: owner ? owner.name : null, lastOpenedAt: opens.get(meta.id)?.at ?? null });
  }

  const comments = [];
  for (const meta of reachable) {
    for (const c of await db().loadComments(meta.id)) {
      if (c.authorId === u.id) {
        comments.push({ projectId: meta.id, branch: c.branch, file: c.file, createdAt: c.createdAt, body: c.body, ...(c.suggestion !== undefined ? { suggestion: c.suggestion } : {}), ...(c.tracked ? { tracked: c.tracked } : {}), resolved: c.resolved });
      }
      for (const r of c.replies) {
        if (r.authorId === u.id) comments.push({ projectId: meta.id, branch: c.branch, file: c.file, createdAt: r.createdAt, body: r.body, replyTo: c.id });
      }
    }
  }

  const keys = recipientKeys(u);
  const invitations = keys.length ? (await store.listInvitationsTo(keys)).filter((i) => i.status === 'pending') : [];
  const invitedTo = await Promise.all(invitations.map(async (i) => ({ projectId: i.projectId, project: (await db().readMeta(i.projectId))?.name ?? null, to: i.to, createdAt: i.createdAt, expiresAt: i.expiresAt })));

  const connections = [];
  for (const p of remotes.providers()) {
    const conn = await remotes.getConnection(u.id, p.id);
    if (conn) connections.push({ provider: p.id, login: conn.login, ...(conn.baseUrl ? { host: conn.baseUrl } : {}) });
  }
  const zoteroKey = await db().getConnection(u.id, 'zotero');
  if (zoteroKey) connections.push({ provider: 'zotero', login: typeof zoteroKey.username === 'string' ? zoteroKey.username : null });

  const methods = await auth.signInMethods(u.id, undefined);
  const tokens = await db().listTokensForUser(u.id);

  const lastSignInAt = await auth.lastSignIn(u.id);
  const avatar = readAvatar(u.id);
  let avatarFile: string | null = null;
  if (avatar) {
    avatarFile = `avatar.${AVATAR_EXT[avatar.type] ?? 'img'}`;
    await zip.add(avatarFile, avatar.bytes, now);
  }

  const account = {
    format: 'aldine-account-export',
    version: 1,
    exportedAt: now.toISOString(),
    server: config.publicUrl || null,
    account: {
      id: user.id,
      email: user.email,
      emailConfirmed: !!user.email && !user.emailPending,
      furtherEmails: (user.emails ?? []).map((e) => ({ email: e.email, confirmed: !e.pending, addedAt: e.addedAt })),
      name: user.name,
      orcid: u.orcid ?? null,
      commitEmail: user.commitEmail ?? null,
      createdAt: user.createdAt,
      lastSeenAt: user.lastSeenAt ?? null,
      ...(lastSignInAt ? { lastSignInAt } : {}),
      signupNote: user.signupNote ?? null,
      commentEmails: user.commentMail !== 'off',
      tour: user.tour ?? null,
      picture: avatarFile,
    },
    signIn: {
      password: methods.password,
      provider: user.provider ?? null,
      connected: methods.links.map((l) => ({ provider: l.provider, name: l.label, connectedAt: l.createdAt })),
    },
    accessTokens: tokens.map((t) => ({ name: t.name, connection: t.clientName ?? null, projects: t.projectIds, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, expiresAt: t.expiresAt, revokedAt: t.revokedAt })),
    connections,
    personalTemplates: (await loadPersonalRepos(u.id)).map(personalView).map((r) => ({ name: r.label, url: r.url, ref: r.ref, path: r.path })),
    ownedProjects: owned,
    sharedWithYou: shared,
    invitationsToYou: invitedTo,
    comments,
    incomplete,
  };
  await zip.add('account.json', Buffer.from(`${JSON.stringify(account, null, 2)}\n`), now);
  await zip.finish();
}

// ---------- routes ----------

const who = (u: { id: string; email: string | null; orcid?: string }) => `${u.email ?? u.orcid ?? 'no address'} [${u.id}]`;
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export async function registerAccountRoutes(app: FastifyInstance, reqUser: (req: FastifyRequest) => auth.PublicUser | null): Promise<void> {
  await app.register(async (acc) => {
    // The account's own surface: a browser session only. An access token is
    // an agent's project credential, never the person.
    acc.addHook('preHandler', async (req, reply) => {
      if (!auth.AUTH_ENABLED) return reply.code(404).send({ error: 'Accounts are off on this server' });
      if ((req as any)._tokenScope) return reply.code(403).send({ error: 'Access tokens cannot use your account settings — sign in to do this' });
      const user = reqUser(req);
      if (!user || user.guest) return reply.code(401).send({ error: 'Sign in required' });
      if (req.method === 'GET' || req.method === 'HEAD') return;
      // A cross-site form cannot send JSON, and a cross-site fetch that does
      // needs a CORS preflight this server never answers.
      if (!/^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] || ''))) {
        return reply.code(415).send({ error: 'Send the request as JSON' });
      }
    });

    acc.get('/api/account/export', async (req, reply) => {
      const user = reqUser(req)!;
      const key = clientKey(req, user.id);
      if (!exportGate.tryAcquire(key)) return reply.code(429).send({ error: 'Your export is still being prepared. Wait for that download to finish.' });
      if (!(await exportLimiter.take(key))) {
        exportGate.release(key);
        return reply.code(429).header('retry-after', '600').send({ error: 'You exported your data a few times in a row. Try again in 10 minutes.' });
      }
      const zip = new ZipStream();
      let released = false;
      const release = () => { if (!released) { released = true; exportGate.release(key); } };
      zip.stream.once('close', release);
      const author = user.name ? (user.commitEmail ? { name: user.name, email: user.commitEmail } : user.name) : undefined;
      writeExport(user, zip, author).catch((err) => {
        if (!zip.closed) req.log.error({ err }, 'account export failed');
        zip.stream.destroy(err);
      }).finally(release);
      const day = new Date().toISOString().slice(0, 10);
      return reply
        .header('content-type', 'application/zip')
        .header('content-disposition', `attachment; filename="aldine-export-${day}.zip"`)
        .header('cache-control', 'no-store')
        .send(zip.stream);
    });

    acc.get('/api/account/deletion', async (req) => {
      const user = reqUser(req)!;
      return deletionPreview(user, auth.sidFromRequest(req.headers.cookie));
    });

    acc.post<{ Body: { confirm?: unknown; password?: unknown; plan?: unknown } | undefined }>('/api/account/delete', async (req, reply) => {
      const user = reqUser(req)!;
      if (!(await loginLimiter.take(clientKey(req, user.id)))) return reply.code(429).send({ error: 'Too many attempts — wait a moment and try again' });
      const refused = selfDeleteRefusal(user);
      if (refused) return reply.code(403).send({ error: refused });
      const record = await db().getUser(user.id);
      if (!record) return reply.code(404).send({ error: 'There is no such account' });
      const expected = deleteConfirmation(record);
      const typed = req.body?.confirm;
      if (typeof typed !== 'string' || typed.trim().toLowerCase() !== expected.trim().toLowerCase()) {
        return reply.code(400).send({ error: `Type ${expected} to confirm.` });
      }
      try {
        await auth.confirmIdentity(record, auth.sidFromRequest(req.headers.cookie), req.body?.password);
      } catch (err: any) {
        if (err instanceof auth.ReauthRequiredError) return reply.code(403).send({ error: err.message, code: err.code });
        throw err;
      }
      if (req.body?.plan !== undefined && req.body.plan !== (await deletionPlan(record.id)).plan) {
        return reply.code(409).send({ error: 'Your projects or the people in them changed since this page was opened. Look at what happens to them again, then confirm.', code: 'plan-changed' });
      }
      const r = await removeAccount(record, 'delete', true);
      console.log(`[aldine] account ${who(user)} deleted itself (${count(r.deleted, 'project')} deleted${r.transferred ? `, ${r.transferred} handed on to co-authors` : ''}, taken off ${count(r.sharesRemoved, 'share list')})`);
      reply.header('set-cookie', auth.clearCookie());
      return { ok: true, deleted: r.deleted, transferred: r.transferred, sharesRemoved: r.sharesRemoved };
    });
  });
}
